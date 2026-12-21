import { readActivity, liftBounds } from "./activity.mjs";
import { addResortData } from "./schedule.mjs";
import { send } from "./board.mjs";

const minute = 60_000, lifetime = 30*24*60*minute;
const encoder = new TextEncoder();
const hex = /^[a-f0-9]{64}$/;
const validDevice = value => typeof value === "string" && /^(?:[0-9a-f]{2}){16,256}$/.test(value);
const normalize = name => name.toLowerCase().replace(/[^a-z0-9]/g,"");
const liftIDs = new Map(Object.keys(liftBounds).map(id => [normalize(id.slice(2)), id]));
for (const [aliases,id] of [
  [["kt22express"],"l-kt-22"], [["reddog"],"l-red-dog-express"],
  [["funitel"],"l-gold-coast-funitel"], [["alpinebowlchair"],"l-alpine-bowl"],
  [["summit","summit6","summitexpress","summitsixexpress"],"l-summit-six"],
  [["basetobasegondolatoalpine"],"l-base-to-base-palisades"],
  [["basetobasegondolatopalisades"],"l-base-to-base-alpine"],
  [["fareast"],"l-far-east-express"], [["sherwood"],"l-sherwood-express"],
  [["goldcoast"],"l-gold-coast-express"], [["shirleylake"],"l-shirley-lake-express"],
  [["headwall"],"l-headwall-express"], [["siberia"],"l-siberia-express"],
  [["bigblue"],"l-big-blue-express"]
]) for (const name of aliases) liftIDs.set(name,id);

function liftName(id) {
  return ({
    "l-kt-22":"KT-22", "l-summit-six":"Summit Express", "l-baileys-beach":"Bailey’s Beach",
    "l-base-to-base-alpine":"Gondola to Palisades", "l-base-to-base-palisades":"Gondola to Alpine"
  })[id] || id.slice(2).replaceAll("-"," ").replace(/\b[a-z]/g,c=>c.toUpperCase());
}
function configuration(env) {
  const { APNS_TEAM_ID:team, APNS_KEY_ID:key, APNS_TOPIC:topic,
    APNS_PRIVATE_KEY:pem, APNS_ENVIRONMENT:mode } = env;
  if (!["production","sandbox"].includes(mode) || !/^[A-Z0-9]{10}$/.test(team||"") ||
      !/^[A-Z0-9]{10}$/.test(key||"") || !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(topic||"") ||
      typeof pem!=="string" || !pem.includes("-----BEGIN PRIVATE KEY-----")) return null;
  const origin=mode==="production"?"https://api.push.apple.com":"https://api.sandbox.push.apple.com";
  return {key,team,topic,pem,origin,scope:[team,topic,mode].join("/")};
}
async function memberID(token) {
  const digest=await crypto.subtle.digest("SHA-256",encoder.encode("squaw-alerts/v1/"+token));
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
}
function invitations(raw) {
  try {
    const list=JSON.parse(raw);
    if (Array.isArray(list) && list.length && list.length<=64 &&
        list.every(x=>typeof x==="string" && hex.test(x)) && new Set(list).size===list.length) return list;
  } catch {}
  return [];
}

// Worker authenticates the bearer against the entire list before entering here.
export async function subscribe(request,env,token,now) {
  if (request.method!=="POST") return send({error:"Use POST."},405);
  if (!invitations(env.BETA_TOKENS).includes(token)) return send({error:"Check your invitation."},401);
  let input;
  try {
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||"") ||
        Number(request.headers.get("content-length"))>1024) throw new Error();
    const reader=request.body.getReader(), decoder=new TextDecoder();
    let length=0, text="";
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      length+=value.length;
      if (length>1024) { await reader.cancel(); throw new Error(); }
      text+=decoder.decode(value,{stream:true});
    }
    input=JSON.parse(text+decoder.decode());
    if (typeof input?.enabled!=="boolean" ||
        Object.keys(input).some(k=>k!=="enabled" && k!=="device") ||
        (input.enabled && !validDevice(input.device))) throw new Error();
  } catch { return send({error:"Invalid alert preferences."},400); }
  const member=await memberID(token);
  if (input.enabled) {
    const cfg=configuration(env);
    if (!cfg) return send({error:"Push alerts are not configured for this group."},503);
    try { await authorization(cfg,now); }
    catch { return send({error:"Check the server’s push configuration."},503); }
    await env.DB.prepare("INSERT OR REPLACE INTO ski_push_members(member,device,scope,renewed) VALUES (?,?,?,?)")
      .bind(member,input.device,cfg.scope,now).run();
  } else {
    await env.DB.prepare("DELETE FROM ski_push_members WHERE member=?").bind(member).run();
  }
  return send({ok:true,enabled:input.enabled});
}

const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const encodePart = part => base64url(encoder.encode(JSON.stringify(part)));
let cached;
async function authorization(cfg,now) {
  if (cached && cached.key===cfg.key && cached.scope===cfg.scope && cached.pem===cfg.pem &&
      now>=cached.at && now-cached.at<40*minute) return cached.jwt;
  const der=atob(cfg.pem.replace(/-----[\w ]+-----|\s/g,""));
  const key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(der,c=>c.charCodeAt(0)),
    {name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const claims=encodePart({alg:"ES256",kid:cfg.key})+"."+encodePart({iss:cfg.team,iat:Math.floor(now/1000)});
  const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,encoder.encode(claims));
  const jwt=claims+"."+base64url(new Uint8Array(signature));
  cached={key:cfg.key,scope:cfg.scope,pem:cfg.pem,at:now,jwt};
  return jwt;
}

// Reuse the server's time and license checks. No push is based on client status,
// operating hours alone, manual timers, or the personal status.live feed.
export async function openingSnapshot(env,day,now) {
  const board=await (await addResortData(send({date:day}),env,now,day)).json();
  const reports=new Map();
  function record(id,status,at) {
    if (!Object.hasOwn(liftBounds,id) || !Number.isFinite(at) || at<=now-15*minute || at>now) return;
    const prev=reports.get(id);
    const open=status==="open" || status==="partial" || !!prev?.open;
    const waiting=["closed","scheduled","hold","delayed"].includes(status);
    const stopAt=Math.max(prev?.stopAt||0,waiting?at:0);
    reports.set(id,{status,at,waiting,open,stopAt});
  }
  for (const side of ["palisades","alpine"]) {
    const list=board[side]?.lifts;
    for (const [name,status] of Object.entries(list?.status||{}))
      record(liftIDs.get(normalize(name)),status,list.timestamp);
  }
  for (const row of board.icecoast||[]) record(liftIDs.get(normalize(row.name)),row.status,row.observedAt);
  for (const row of board.snowyLifts||[]) record(row.id,row.status,row.observedAt);
  for (const row of board.palisadesReport||[]) record(row.id,row.status,row.observedAt);
  return reports;
}

async function qualifying(env,day,now,before) {
  const activity=await readActivity(env.DB,day,now,false);
  if (!before?.size && !Object.values(activity).some(v=>v.uphill||v.restart)) return [];
  const reports=await openingSnapshot(env,day,now), events=[];
  for(const [lift,row] of reports){
    const previous=before?.get(lift);
    if(row.status==="open" && previous?.waiting && !previous.open &&
        row.at>Math.max(previous.at,row.stopAt)){
      events.push({lift,at:row.at,confirmed:1,key:"open:"+lift});
    }else if(row.waiting && !row.open && (activity[lift]?.uphill || activity[lift]?.restart)){
      events.push({lift,at:row.stopAt,confirmed:0,key:lift});
    }
  }
  return events;
}

// Recheck quorum at claim time. Opening reports use a separate key so
// a likely-open notification never suppresses a confirmed update.
async function claimLifts(db,reports,day,now) {
  const nonce=crypto.randomUUID();
  const {results}=await db.prepare(`
    INSERT INTO ski_push_events(lift,seen,claim)
    SELECT json_extract(r.value,'$.key'),?1,?2 FROM json_each(?3) r
    WHERE json_extract(r.value,'$.confirmed')=1 OR
      (SELECT COUNT(*) FROM ski_activity a
        WHERE a.day=?4 AND a.kind='queued' AND a.lift=json_extract(r.value,'$.lift')
          AND a.resumed>MAX(?1-60000,json_extract(r.value,'$.at')) AND a.resumed<=?1)>=5
      OR (SELECT COUNT(*) FROM ski_activity a
      WHERE a.day=?4 AND a.kind='uphill' AND a.lift=json_extract(r.value,'$.lift')
        AND a.observed>MAX(?5,json_extract(r.value,'$.at')) AND a.observed<=?1)>=3
    ON CONFLICT(lift) DO UPDATE SET
      claim=CASE WHEN ski_push_events.seen<=?6 THEN excluded.claim ELSE ski_push_events.claim END,
      seen=MAX(ski_push_events.seen,excluded.seen)
    RETURNING lift,claim
  `).bind(now,nonce,JSON.stringify(reports),day,now-4*minute,now-15*minute).all();
  return results.filter(row=>row.claim===nonce).map(row=>row.lift);
}

async function deliver(cfg,jwt,lifts,member,now) {
  const body=lifts.map(key=>{
    const confirmed=key.startsWith("open:"),id=key.replace(/^open:/,"");
    const name=liftName(id).replace(/ Express$/,"");
    return name+(confirmed?" has opened!":" likely open");
  }).join(" · ");
  const payload={aps:{alert:{title:"KT Times",body},sound:"default"}};
  if (lifts.length===1) payload.liftId=lifts[0].replace(/^open:/,"");
  const res=await fetch(cfg.origin+"/3/device/"+member.device,{
    method:"POST",redirect:"error",credentials:"omit",signal:AbortSignal.timeout(4500),
    headers:{"content-type":"application/json",authorization:"bearer "+jwt,
      "apns-topic":cfg.topic,"apns-push-type":"alert","apns-priority":"10",
      "apns-expiration":String(Math.floor(now/1000)+60),
      "apns-collapse-id":lifts.length===1 ? payload.liftId : "ski-lift-movement"},
    body:JSON.stringify(payload)
  });
  if (res.status===400) {
    const info=await res.json().catch(()=>null);
    if (["BadDeviceToken","DeviceTokenNotForTopic"].includes(info?.reason)) return "remove";
  } else await res.body?.cancel();
  if (res.status===410) return "remove";
  return res.status===200?"sent":"failed";
}

// Must run after a committed report. Any delivery failure is isolated from
// recording. A post-response waitUntil never passes device tokens to clients.
export async function notify(env,day,now,before=null) {
  const cfg=configuration(env), db=env.DB;
  if (!cfg || !db) return;
  const ids=await Promise.all(invitations(env.BETA_TOKENS).map(memberID));
  if (!ids.length) return;
  await db.prepare(`DELETE FROM ski_push_members
    WHERE renewed<=? OR member NOT IN (SELECT value FROM json_each(?))`)
    .bind(now-lifetime,JSON.stringify(ids)).run();
  const reports=await qualifying(env,day,now,before);
  if (!reports.length) return;
  const {results}=await db.prepare("SELECT member,device,renewed FROM ski_push_members WHERE scope=?")
    .bind(cfg.scope).all();
  const targets=results.filter(x=>ids.includes(x.member) && validDevice(x.device));
  if (!targets.length) return;
  const jwt=await authorization(cfg,now);
  const lifts=await claimLifts(db,reports,day,now);
  if (!lifts.length) return;
  let sent=0, failed=0;
  const stale=[];
  // Workers have a six-connection limit. Keep one slot for D1.
  for (let i=0; i<targets.length; i+=5) {
    await Promise.all(targets.slice(i,i+5).map(async member=>{
      const outcome=await deliver(cfg,jwt,lifts,member,now).catch(()=>"failed");
      if (outcome==="remove") stale.push(member);
      else if (outcome==="sent") sent++;
      else failed++;
    }));
  }
  if (stale.length) await db.batch(stale.map(m=>db.prepare(
    "DELETE FROM ski_push_members WHERE member=? AND device=? AND renewed=?"
  ).bind(m.member,m.device,m.renewed)));
  return {sent,failed,removed:stale.length};
}
