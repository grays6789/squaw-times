import ids from "./ids.mjs";
import {activityWrites,readActivity,validActivityBody} from "./activity.mjs";

const trails = new Set(ids.trails);
const aliases ={'t-sunnyside-palisades':'t-sunnyside','t-alpine-bowl-alpine':'t-alpine-bowl','t-alpine-bowl-alpine-21bfa':'t-alpine-bowl','t-howards-hollow-alpine':'t-howards-hollow','t-wolverine-alpine':'t-wolverine'};
const lifts = new Set(ids.lifts);
const allowedCells = ids.cells;
const cells = allowedCells?.length ? new Set(allowedCells) : null;
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit",
  day: "2-digit", hour: "2-digit", hourCycle: "h23",
});
const flags = Array.from({length:24}, (_, hour) => hour);
const minCount = 3;
const maximumPayload = 256 * 1024;
const minute = 60000;

function stamp(ms) {
  const parts = {};
  for (const part of clock.formatToParts(ms)) parts[part.type] = part.value;
  return { day: [parts.year,parts.month,parts.day].join("-"), hour: +parts.hour };
}
function send(body, status=200) {
  return Response.json(body, {status, headers: {"Cache-Control":"private, no-store"}});
}
function isCell(id) {
  if (typeof id !== "string" || !/^\d{2,3}_\d{2}$/.test(id)) return false;
  const [col,row] = id.split("_").map(Number);
  return col>=51 && col<=112 && row>=20 && row<=88 &&
    id === col+"_"+row && (!cells || cells.has(id));
}

async function readBody(request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json") ||
      Number(request.headers.get("content-length") || 0) > maximumPayload || !request.body) return null;
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let length=0, text="";
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if(done) break;
      length+=value.byteLength;
      if (length > maximumPayload) {await reader.cancel(); return null;}
      text+=decoder.decode(value,{stream:true});
    }
    const body = JSON.parse(text+decoder.decode());
    if(!body || typeof body!=="object" || Array.isArray(body)) return null;
    if(body.hits!==undefined && (!Array.isArray(body.hits) || body.hits.length>3000)) return null;
    if(body.waits!==undefined && (!Array.isArray(body.waits) || body.waits.length>128)) return null;
    if (!validActivityBody(body)) return null;
    return body;
  } catch { return null; }
}

const hourly = flags.map(h => {
  const count="SUM((mask >> "+h+") & 1)";
  return "CASE WHEN "+count+">="+minCount+" THEN "+count+" ELSE 0 END";
}).join(",");
function countsSQL(when) {
  return "SELECT day,spot,COUNT(*) AS total,json_array("+hourly+") AS hours "+
      "FROM ski_visits WHERE day "+when+" ? GROUP BY day,spot HAVING COUNT(*) >= "+minCount;
}

// Roll over on first access after Tahoe midnight. Reads of older dates never
// join people, expose visit keys, or return counts smaller than the threshold.
async function rollOver(db, day) {
  const stale=await db.prepare("SELECT EXISTS(SELECT 1 FROM ski_visits WHERE day<?1) OR EXISTS(SELECT 1 FROM ski_waits WHERE day<?1) AS stale").bind(day).first();
  if (!stale?.stale) return;
  await db.batch([
    db.prepare("INSERT OR REPLACE INTO ski_totals(day,spot,total,hours) "+countsSQL("<")).bind(day),
    db.prepare("DELETE FROM ski_visits WHERE day<?").bind(day),
    db.prepare("DELETE FROM ski_waits WHERE day<?").bind(day),
  ]);
}

async function unlocked(db, day, key) {
  return !!key && !!(await db.prepare("SELECT 1 FROM ski_waits WHERE day=? AND person=? LIMIT 1").bind(day,key).first());
}

function estimate(rows, now, show) {
  if(rows.length < minCount) return null;
  const last = rows.reduce((n,row)=>Math.max(n,row.boarded),0);
  // Expire when the newest observation ages out or the first member
  // leaves the window. A fresh request recomputes the median and cohort.
  const oldest = rows.reduce((n,row)=>Math.min(n,row.boarded),now);
  const ttlMs = Math.min(last+5*minute,oldest+15*minute)-now;
  if(ttlMs<=0) return null;
  const times=rows.map(row=>row.seconds).sort((a,b)=>a-b);
  const mid=times.length>>1;
  const median = times.length%2 ? times[mid] : (times[mid-1]+times[mid])/2;
  const minutes=Math.round(median/60);
  const band=minutes<5 ? "0–4 min" : minutes<10 ? "5–9 min" : minutes<20 ? "10–19 min" : "20+ min";
  return {minutes: show ? minutes : null, band,ttlMs,n:rows.length, age:Math.max(0,Math.floor((now-last)/minute))};
}
function byMethod(rows,now,show) {
  const pooled=estimate(rows,now,show);
  if (!pooled) return null;
  const lanes ={};
  for (const lane of ["single","regular"]) {
    const group=estimate(rows.filter(row=>row.lane===lane),now,show);
    if (group) lanes[lane]=group;
  }
  return {...pooled,lanes};
}

async function readDay(db,request,now,today,key) {
  const date=new URL(request.url).searchParams.get("date") || today;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date) || date>today ||
     !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date) {
    return send({error:"Select a valid day up to today in Tahoe."},400);
  }
  const [hits, reports, open]=await Promise.all([
    db.prepare(date===today ? countsSQL("=") : "SELECT spot,total,hours FROM ski_totals WHERE day=?").bind(date).all(),
    date===today
      ? db.prepare("SELECT lift,method,lane,boarded,seconds FROM ski_waits WHERE day=? AND boarded > ? AND boarded <= ?").bind(today,now-15*minute,now).all()
      : Promise.resolve({results:[]            }),
    unlocked(db,today,key),
  ]);
  const counts ={};
  for (const row of hits.results) {
    const values=JSON.parse(row.hours);
    const hours ={};
    for (const i of flags) if(values[i]>=minCount) hours[i]=values[i];
    if(row.total>=minCount) counts[row.spot]={total:row.total,hours};
  }
  const groups = new Map();
  for (const row of reports.results) {
    if (!groups.has(row.lift)) groups.set(row.lift,[]);
    groups.get(row.lift) .push(row);
  }
  const board ={};
  for (const [lift,rows] of groups) {
    const gps=byMethod(rows.filter(r=>r.method==="gps"),now,open);
    const manual=byMethod(rows.filter(r=>r.method==="manual"),now,open);
    if (gps || manual) board[lift]={
      ...(gps || {minutes:null,band:"",n:0,age:null,lanes:{}}),
      ...(manual?{manual}:{}),
    };
  }
  const activity=date===today ? await readActivity(db,today,now,open) : {};
  return send({date,counts,lifts:board,unlocked:open,...(Object.keys(activity).length?{activity}:{})});
}

async function contribute(db, body, key, now, day, hour) {
  const masks=new Map();
  for (const hit of body.hits || []) {
    if (hit?.date!==day || !Number.isInteger(hit.hour) || hit.hour<0 || hit.hour>hour) continue;
    const spot=hit.trailId && trails.has(hit.trailId) ? (aliases[hit.trailId]||hit.trailId) :
      hit.cellId && isCell(hit.cellId) ? hit.cellId : "";
    if(!spot) continue;
    const bit=1<<hit.hour;
    masks.set(spot,(masks.get(spot)||0)|bit);
    masks.set("all",(masks.get("all")||0)|bit);
  }
  const samples =[];
  for (const w of body.waits || []) {
    if(!w || !lifts.has(w.liftId) || !Number.isFinite(w.end) || w.end>now+30000 ||
       w.end<now-26*3600000 || stamp(w.end).day!==day || !Number.isFinite(w.seconds) ||
       w.seconds<0 || w.seconds>10800 || w.accepted===false || w.verified===false || w.partial || stamp(w.end-w.seconds*1000).day!==day) continue;
    const method=w.method ?? "gps";
    if(!["manual","gps"].includes(method)) continue;
    if(method==="gps" && (typeof w.quality!=="number" || !Number.isFinite(w.quality) || w.quality < 0.65 || w.quality > 1)) continue;
    const lane=w.lane ?? "all";
    if (!["all","single","regular"].includes(lane)) continue;
    samples.push({lift:w.liftId,method,lane,boarded:Math.min(Math.round(w.end),now),seconds:Math.round(w.seconds)});
  }
  const writes=activityWrites(db,body,key,now,day,lifts,stamp);
  if(masks.size) {
    const entries=Array.from(masks,([spot,mask])=>[spot,mask]);
    writes.push(db.prepare(`
      INSERT INTO ski_visits(day,person,spot,mask)
      SELECT ?,?,json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?) WHERE 1
      ON CONFLICT(day,person,spot) DO UPDATE SET mask=ski_visits.mask | excluded.mask
      WHERE (ski_visits.mask | excluded.mask) != ski_visits.mask
    `).bind(day,key,JSON.stringify(entries)));
  }
  if(samples.length) {
    writes.push(db.prepare(`
      INSERT INTO ski_waits(day,person,lift,method,lane,boarded,seconds)
      SELECT ?,?,json_extract(value,'$.lift'),json_extract(value,'$.method'),json_extract(value,'$.lane'),
             json_extract(value,'$.boarded'),json_extract(value,'$.seconds') FROM json_each(?) WHERE 1
      ON CONFLICT(day,person,lift,method) DO UPDATE SET lane=excluded.lane,boarded=excluded.boarded,seconds=excluded.seconds
      WHERE excluded.boarded>ski_waits.boarded
         OR (excluded.method='gps' AND excluded.boarded=ski_waits.boarded
             AND excluded.seconds=ski_waits.seconds AND excluded.lane IN ('regular','single')
             AND ski_waits.lane!=excluded.lane)
    `).bind(day,key,JSON.stringify(samples)));
  }
  if(!writes.length) return send({error:"No valid reports for today in Tahoe."},422);
  await db.batch(writes);
  return send({ok:true,unlocked:!!samples.length || await unlocked(db,day,key),spots:Math.max(0,masks.size-1),waits:samples.length});
}


export { stamp,send,readBody,rollOver,readDay,contribute };
