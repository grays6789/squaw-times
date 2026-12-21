// Shared by the private web board and iPhone Worker. All times are epoch ms.
// Allow only compact, current GPS summaries. Never accept a manual timer as
// evidence of uphill travel. The caller supplies the authenticated daily key.
const queueTTL=90_000, ascentTTL=240_000, quorum=3;
const queueFields=new Set(["liftId","start","end","seconds","quality","partial","stalled","advancing"]);
const ascentFields=new Set(["liftId","boardedAt","observedAt","queueSec","riseM","progressM","durationSec","quality"]);
const object=x=>!!x && typeof x==="object" && !Array.isArray(x);
const integer=(n,min,max)=>Number.isSafeInteger(n) && n>=min && n<=max;
const recent=(at,now,ttl)=>Number.isSafeInteger(at) && at<=now && now-at<ttl;
const quality=(q,min)=>Number.isFinite(q) && q>=min && q<=1;

// Conservative upper bounds [mapped length, vertical gain] in meters from
// Web/mountain.json. Carpets are too short for reliable uphill detection.
export const liftBounds=Object.freeze({
  "l-aerial-tram": [2179, 579],
  "l-baileys-beach": [242, 36],
  "l-base-to-base-palisades": [1476, 524],
  "l-belmont": [237, 35],
  "l-big-blue-express": [1070, 166],
  "l-broken-arrow": [486, 91],
  "l-emigrant": [825, 231],
  "l-exhibition": [725, 246],
  "l-far-east-express": [672, 292],
  "l-first-venture": [157, 27],
  "l-gold-coast-express": [925, 172],
  "l-gold-coast-funitel": [2647, 526],
  "l-granite-chief": [913, 304],
  "l-headwall-express": [1568, 533],
  "l-kt-22": [1422, 536],
  "l-mountain-meadow": [417, 51],
  "l-olympic-lady": [731, 339],
  "l-red-dog-express": [915, 397],
  "l-resort-chair": [1262, 399],
  "l-shirley-lake-express": [839, 218],
  "l-siberia-express": [1134, 279],
  "l-silverado": [1242, 419],
  "l-solitude": [664, 203],
  "l-wa-she-shu": [2235, 505],
  "l-alpine-bowl": [808, 281],
  "l-base-to-base-alpine": [2272, 318],
  "l-kangaroo": [527, 139],
  "l-lakeview": [764, 246],
  "l-meadow": [352, 52],
  "l-roundhouse": [1099, 291],
  "l-scott": [685, 321],
  "l-sherwood-express": [1031, 286],
  "l-subway": [347, 35],
  "l-summit-six": [1622, 475],
  "l-treeline-cirque": [1515, 317],
  "l-yellow": [556, 172],
});

export function validActivityBody(body) {
  return (body.queue==null || object(body.queue)) &&
    (body.ascents===undefined || (Array.isArray(body.ascents) && body.ascents.length<=8));
}

function validQueue(q,now,day,lifts,stamp) {
  return object(q) && Object.keys(q).every(field=>queueFields.has(field)) &&
    lifts.has(q.liftId) && q.partial===false && (q.stalled===undefined || q.stalled===false || (q.stalled===true && q.seconds>=90)) && quality(q.quality,0.65) &&
    (q.advancing===undefined || (q.advancing===true && !q.stalled && q.seconds>=90)) &&
    recent(q.end,now,queueTTL) && Number.isSafeInteger(q.start) &&
    integer(q.seconds,20,5400) && Math.round((q.end-q.start)/1000)===q.seconds &&
    stamp(q.start).day===day && stamp(q.end).day===day;
}

function validAscent(a,now,day,lifts,stamp) {
  if (!object(a) || !Object.keys(a).every(field=>ascentFields.has(field)) ||
      !lifts.has(a.liftId) || !Object.hasOwn(liftBounds,a.liftId) || !quality(a.quality,0.75) ||
      !recent(a.observedAt,now,ascentTTL) || !Number.isSafeInteger(a.boardedAt) ||
      !integer(a.queueSec,15,5400) || !integer(a.durationSec,30,180) ||
      Math.round((a.observedAt-a.boardedAt)/1000)!==a.durationSec ||
      stamp(a.boardedAt-a.queueSec*1000).day!==day || stamp(a.observedAt).day!==day) return false;
  const [length,rise]=liftBounds[a.liftId];
  const speed=a.progressM/a.durationSec;
  return integer(a.progressM,85,length+20) && speed>=1.7 && speed<=11.3 &&
    integer(a.riseM,12,rise+25) && a.riseM<=a.progressM*0.8+10;
}

export function activityObservation(body,now,day,lifts,stamp) {
  let latest=null;
  const q=body.queue;
  if (validQueue(q,now,day,lifts,stamp)) {
    latest={lift:q.liftId,kind:"queued",observed:q.end,seconds:q.seconds,stalled:q.stalled===true?1:0,advancing:q.advancing===true?1:0};
  }
  for (const a of body.ascents || []) {
    if (validAscent(a,now,day,lifts,stamp) && (!latest || a.observedAt>=latest.observed)) {
      latest={lift:a.liftId,kind:"uphill",observed:a.observedAt,seconds:0};
    }
  }
  return latest;
}

export function activityWrites(db,body,key,now,day,lifts,stamp) {
  const row=activityObservation(body,now,day,lifts,stamp);
  if (row) {
    // A retry cannot renew a report, create another vote or roll a rider
    // back into the line after a newer boarding reached the server.
    const sameLine=`ski_activity.kind='queued' AND excluded.kind='queued'
          AND ski_activity.lift=excluded.lift AND excluded.stalled=0
          AND excluded.observed-ski_activity.observed BETWEEN 1 AND 60000
          AND ABS(excluded.observed-1000*excluded.seconds-ski_activity.observed+1000*ski_activity.seconds)<=4000`;
    return [db.prepare(`
      INSERT INTO ski_activity(day,person,lift,kind,observed,seconds,stalled,stopped_at) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(day,person) DO UPDATE SET lift=excluded.lift,kind=excluded.kind,
        observed=excluded.observed,seconds=excluded.seconds,stalled=excluded.stalled,
        stopped_at=CASE WHEN ${sameLine} AND ?9=0 THEN ski_activity.stopped_at ELSE excluded.stopped_at END,
        resumed=CASE WHEN ${sameLine}
          THEN CASE WHEN ski_activity.stopped_at>0 AND excluded.observed-ski_activity.stopped_at<=60000 AND ?9=1 THEN excluded.observed
                    ELSE ski_activity.resumed END
          ELSE 0 END
      WHERE excluded.observed>ski_activity.observed OR
        (excluded.observed=ski_activity.observed AND excluded.kind='uphill' AND ski_activity.kind='queued')
    `).bind(day,key,row.lift,row.kind,row.observed,row.seconds,row.stalled||0,row.stalled?row.observed:0,row.advancing||0)];
  }
  if (body.queue===null) {
    return [db.prepare("DELETE FROM ski_activity WHERE day=? AND person=? AND kind='queued'").bind(day,key)];
  }
  return [];
}

export async function purgeActivity(db,day,now) {
  await db.prepare(`DELETE FROM ski_activity
    WHERE day<? OR (kind='queued' AND observed<=?) OR (kind='uphill' AND observed<=?)`)
    .bind(day,now-queueTTL,now-ascentTTL).run();
}

// Rows are already distinct by authenticated participant via the primary key.
// Keep queues and ascents separate, even if observed on the same lift.
export function summarizeActivity(rows,now,show) {
  const groups=new Map(), result={};
  for (const row of rows) {
    if (row.kind!=="queued" && row.kind!=="uphill") continue;
    if (!recent(row.observed,now,row.kind==="queued"?queueTTL:ascentTTL)) continue;
    if (!groups.has(row.lift)) groups.set(row.lift,{uphill:[],queued:[]});
    groups.get(row.lift)[row.kind].push(row);
  }
  for (const [lift,{queued,uphill}] of groups) {
    const item={};
    if (queued.length>=quorum) {
      // A person has one row per day. Preserve the first restart time
      // across later progress reports so retries cannot prolong the quorum.
      const moving=queued.map(r=>r.resumed).filter(t=>t>0 && recent(t,now,60000)).sort((a,b)=>b-a);
      if(moving.length>=5)item.restart={n:moving.length,at:moving[0],since:moving[4]};
      const times=queued.map(row=>row.seconds).sort((a,b)=>a-b);
      const n=times.length, median=(times[(n-1)>>1]+times[n>>1])/2;
      const newest=Math.max(...queued.map(row=>row.observed));
      // A lower bound on elapsed minutes, never a forecast of boarding time.
      const stopped=queued.filter(r=>r.stalled===1 && now-r.observed<60000);
      const stalled=stopped.length>=quorum && stopped.length*3>=2*n;
      // Refresh the whole cohort as soon as a qualifying observation expires.
      let ttlMs=Math.min(...queued.map(r=>r.observed+queueTTL-now));
      if(stalled)ttlMs=Math.min(ttlMs,...stopped.map(r=>r.observed+60000-now));
      item.queued={n,minutes:show?Math.floor(median/60):null,age:Math.floor((now-newest)/1000),ttlMs,...(stalled?{stalled}: {})};
    }
    if (uphill.length>=quorum) {
      const times=uphill.map(row=>row.observed).sort((a,b)=>b-a);
      item.uphill={n:uphill.length,at:times[0],since:times[quorum-1]};
    }
    if (item.queued || item.uphill) result[lift]=item;
  }
  return result;
}

export async function readActivity(db,day,now,show,lines) {
  const {results}=await db.prepare(
    "SELECT person,lift,kind,observed,seconds,stalled,resumed FROM ski_activity WHERE day=? AND observed>? AND observed<=?"
  ).bind(day,now-ascentTTL,now).all();
  if(lines) for(const row of results){
    if(row.kind!=="queued" || !recent(row.observed,now,queueTTL)) continue;
    if(!lines.has(row.lift)) lines.set(row.lift,[]);
    lines.get(row.lift).push(row);
  }
  return summarizeActivity(results,now,show);
}
