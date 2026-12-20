import "../Web/hours.js";
import {send} from "./board.mjs";
import {cleanSnowy,snowy,cleanIcecoast,cleanLiftie,cleanReport,hasIcecoast,icecoast,icecoastSources,licensedEndpoint,liftie,report} from "./resort.mjs";

const official="palisadesReport";

function decode(value) {
  try { return JSON.parse(value); } catch { return null; }
}

// Claim a slot before making any network call. Parallel triggers and retries
// cannot make another call for that source during the same five-minute slot.
async function refreshProvider(env,source,slot,now) {
  const row=await env.DB.prepare(`
    INSERT INTO ski_status_feed(provider,attempted_slot) VALUES (?,?)
    ON CONFLICT(provider) DO UPDATE SET attempted_slot=excluded.attempted_slot
    WHERE ski_status_feed.attempted_slot < excluded.attempted_slot
    RETURNING payload
  `).bind(source,slot).first();
  if (!row) return;
  let data;
  const previous=decode(row.payload);
  if (source==="snowy" || source===official) {
    const primary=source==="snowy";
    const rows=primary ? await snowy(now) : await report(env,now);
    if (!rows.length) return false;
    // Keep a newer observation if an older response arrives for the same lift.
    const clean=primary ? cleanSnowy : cleanReport;
    const recent=new Map(clean(previous,now).map(r=>[r.id,r]));
    data=rows.map(r=>recent.get(r.id)?.observedAt>r.observedAt ? recent.get(r.id) : r);
  } else if (icecoastSources.has(source)) {
    const rows=await icecoast(env,source,now);
    if (!rows.length) return;
    const recent=new Map(cleanIcecoast(previous,source,now).map(r=>[r.name,r]));
    data=rows.map(r=>recent.get(r.name)?.observedAt>r.observedAt ? recent.get(r.name) : r);
  } else {
    data=await liftie(source,now);
    if (!data || cleanLiftie(previous,now)?.lifts.timestamp>data.lifts.timestamp) return;
  }
  await env.DB.prepare(`
    UPDATE ski_status_feed SET last_success=?,payload=?
    WHERE provider=? AND attempted_slot=?
  `).bind(now,JSON.stringify(data),source,slot).run();
}

export async function refreshStatus(env,now=Date.now()) {
  const clock=globalThis.TahoeHours.windowAt(now);
  if (!clock.active || !env.DB) return;
  // Only the owner of the primary claim may start the fallback. A concurrent
  // invocation that found a claimed slot must not assume the request failed.
  const primary=refreshProvider(env,"snowy",clock.slot,now).then(result=>{
    if (result===false) return Promise.all(["palisades","alpine"].map(side=>
      refreshProvider(env,side,clock.slot,now)));
  });
  const sources=[];
  if (licensedEndpoint(env)) sources.push(official);
  if (hasIcecoast(env)) sources.push(...icecoastSources.keys());
  await Promise.all([primary,...sources.map(source=>refreshProvider(env,source,clock.slot,now))]);
}

// This path is read-only for provider data. Opening the board, refreshing it
// or sending many simultaneous requests never asks the providers for a report.
export async function addResortData(res,env,now,day) {
  if (!res.ok || !globalThis.TahoeHours.windowAt(now).active) return res;
  const data=await res.json();
  if (data.date!==day) return send(data);
  try {
    const {results}=await env.DB.prepare(`
      SELECT provider,payload FROM ski_status_feed WHERE last_success>?
    `).bind(now-16*60000).all();
    const primary=cleanSnowy(decode(results.find(r=>r.provider==="snowy")?.payload),now);
    if (primary.length) data.snowyLifts=primary;
    for (const {provider,payload} of results) {
      const value=decode(payload);
      if (provider===official && licensedEndpoint(env)) {
        const rows=cleanReport(value,now);
        if (rows.length) data.palisadesReport=rows;
      } else if (icecoastSources.has(provider) && hasIcecoast(env)) {
        const rows=cleanIcecoast(value,provider,now);
        if (rows.length) (data.icecoast??=[]).push(...rows);
      } else if (!primary.length && (provider==="palisades" || provider==="alpine")) {
        const mapped=cleanLiftie(value,now);
        if (mapped) data[provider]=mapped;
      }
    }
  } catch {
    // Community observations still work during a status-cache outage.
  }
  return send(data);
}
