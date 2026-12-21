import "../Web/hours.js";
import {send} from "./board.mjs";
import {cleanIcecoast,hasIcecoast,icecoast,icecoastSources} from "./ice.mjs";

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
  const rows=await icecoast(env,source,now);
  if (!rows.length) return;
  const recent=new Map(cleanIcecoast(decode(row.payload),source,now).map(r=>[r.name,r]));
  const data=rows.map(r=>recent.get(r.name)?.observedAt>r.observedAt ? recent.get(r.name) : r);
  await env.DB.prepare(`
    UPDATE ski_status_feed SET last_success=?,payload=?
    WHERE provider=? AND attempted_slot=?
  `).bind(now,JSON.stringify(data),source,slot).run();
}

export async function refreshStatus(env,now=Date.now()) {
  const clock=globalThis.TahoeHours.windowAt(now);
  if (!clock.active || !env.DB) return;
  if (!hasIcecoast(env)) return;
  await Promise.all([...icecoastSources.keys()].map(source=>refreshProvider(env,source,clock.slot,now)));
}

// This path is read-only for provider data. Opening the board, refreshing it
// or sending many simultaneous requests never asks the providers for a report.
export async function addResortData(res,env,now,day) {
  if (!hasIcecoast(env) || !res.ok || !globalThis.TahoeHours.windowAt(now).active) return res;
  const data=await res.json();
  if (data.date!==day) return send(data);
  try {
    const {results}=await env.DB.prepare(`
      SELECT provider,payload FROM ski_status_feed WHERE last_success>?
    `).bind(now-16*60000).all();
    for (const {provider,payload} of results) {
      if (!icecoastSources.has(provider)) continue;
      const rows=cleanIcecoast(decode(payload),provider,now);
      if (rows.length) (data.icecoast??=[]).push(...rows);
    }
  } catch {
    // Community observations still work during a status-cache outage.
  }
  return send(data);
}
