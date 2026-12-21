import "../Web/snowy.js";
import ids from "./ids.mjs";
import {stamp} from "./board.mjs";

const lifts = new Set(ids.lifts);
const userAgent = "KTTimes-Beta/1.0 (+https://github.com/grays6789/squaw-times)";
const statuses = new Map([
  ["open","open"], ["closed","closed"], ["hold","hold"], ["onhold","hold"],
  ["windhold","hold"], ["scheduled","scheduled"], ["expected","scheduled"],
  ["delayed","delayed"], ["delay","delayed"],
]);

// Requests originate from the scheduler. Never forward request headers,
// locations, group tokens or board contents to any provider.
async function fetchJSON(url, auth={}) {
  const headers = {"Accept":"application/json","User-Agent":userAgent,...auth};
  try {
    const res = await fetch(url, {
      method:"GET", headers, redirect:"error", credentials:"omit",
      signal:AbortSignal.timeout(7500)
    });
    const limit = 512*1024;
    if (!res.ok || Number(res.headers.get("Content-Length")) > limit || !res.body) {
      await res.body?.cancel();
      return null;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let n=0, text="";
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      n+=value.byteLength;
      if (n>limit) {await reader.cancel();return null;}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  } catch { return null; }
}

function fresh(time,now) {
  return Number.isSafeInteger(time) && time>now-15*60000 && time<=now+30000 &&
    stamp(time).day===stamp(now).day;
}

const snowyStatus=new Set(["open","closed","hold","scheduled","delayed","partial","wind","unknown"]);
const snowyIDs=new Set(Object.values(globalThis.Snowy.ids));

export function cleanSnowy(input,now) {
  if (!Array.isArray(input)) return [];
  const items=new Map();
  for (const row of input.slice(0,100)) {
    if (!row || !lifts.has(row.id) || !snowyIDs.has(row.id) ||
        !snowyStatus.has(row.status) || !fresh(row.observedAt,now)) continue;
    const {id,status,observedAt}=row;
    if (!items.has(id) || items.get(id).observedAt<observedAt) items.set(id,{id,status,observedAt});
  }
  return [...items.values()];
}

// Use the same stable IDs and source observation clock on a phone and in the
// scheduler. Do not cache weather, markup, queue guesses or provider metadata.
export async function snowy(now) {
  const raw=await fetchJSON(globalThis.Snowy.endpoint,{"Cache-Control":"no-cache"});
  try {
    return cleanSnowy(globalThis.Snowy.report(raw,now)?.items,now);
  } catch {
    return [];
  }
}

export function licensedEndpoint(env) {
  try {
    const url=new URL(env.PALISADES_REPORT_URL);
    return url.protocol==="https:" && !url.username && !url.password && !url.hash ? url.href : null;
  } catch { return null; }
}

// Filter on both storage and retrieval. A cache read cannot renew an observation.
export function cleanReport(input,now) {
  if (!Array.isArray(input)) return [];
  const seen=new Map();
  for (const row of input.slice(0,100)) {
    if (!row || !lifts.has(row.id) || !fresh(row.observedAt,now) ||
        !["open","closed","hold","scheduled","delayed"].includes(row.status)) continue;
    const {id,status,observedAt,minutes}=row;
    const old=seen.get(id);
    if (old && old.observedAt>observedAt) continue;
    seen.set(id,{id,status,observedAt,...(row.source==="Ikon"?{source:"Ikon"}:{}),
      minutes:status==="open" && Number.isInteger(minutes) && minutes>=0 && minutes<=180 ? minutes : null
    });
  }
  return Array.from(seen.values());
}

export async function report(env,now) {
  const url=licensedEndpoint(env);
  if (!url) return [];
  const token=env.PALISADES_REPORT_TOKEN;
  const data=await fetchJSON(url,token?{Authorization:"Bearer "+token}:{});
  return cleanReport(data?.lifts,now);
}

function stampMs(value) {
  if (typeof value!=="string" && typeof value!=="number") return NaN;
  let time=Number(value);
  if (!Number.isFinite(time)) time=Date.parse(value);
  return time<1e11 ? time*1000 : time;
}

export function cleanLiftie(raw,now) {
  const list=raw?.lifts, items=list?.status;
  if (!items || Array.isArray(items) || typeof items!=="object") return null;
  const timestamp=stampMs(list.timestamp??list.updated??raw.timestamp?.lifts??raw.timestamp??raw.updated??raw.lastUpdated);
  if (!fresh(timestamp,now)) return null;
  const status=Object.create(null);
  for (const [name,value] of Object.entries(items).slice(0,100)) {
    if (typeof value!=="string" || !/^[A-Za-z0-9][\p{L}\p{N} .,&()'’+/#-]{0,95}$/u.test(name) ||
        Object.hasOwn(Object.prototype,name)) continue;
    const word=statuses.get(value.toLowerCase().replace(/[\s_-]/g,""));
    if (word) status[name]=word;
  }
  return Object.keys(status).length ? {lifts:{timestamp,status}} : null;
}

export async function liftie(side,now) {
  if (side!=="palisades" && side!=="alpine") return null;
  return cleanLiftie(await fetchJSON("https://liftie.info/api/resort/"+side),now);
}

// Fixed UUIDs from the Icecoast public mountain directory. Keep the two
// sources independent so a failure on one side cannot mask the other.
export const icecoastSources=new Map([
  ["icecoastOlympic",{side:"Palisades",id:"36469ceb-3e8e-48e0-b56f-217a373e84bc"}],
  ["icecoastAlpine",{side:"Alpine",id:"ab08d398-97be-454e-8f66-7624b83050d9"}]
]);

export function hasIcecoast(env) {
  return typeof env.ICECOAST_API_KEY==="string" && /^icecoast_sk_[\x21-\x7e]{1,1024}$/.test(env.ICECOAST_API_KEY);
}

export function cleanIcecoast(input,source,now) {
  const mountain=icecoastSources.get(source);
  if (!mountain || !Array.isArray(input)) return [];
  const rows=new Map();
  for (const item of input.slice(0,50)) {
    if (!item || item.side!==mountain.side || !fresh(item.observedAt,now)) continue;
    const {name,observedAt,status,side}=item;
    if (typeof name!=="string" || !/^[A-Za-z0-9][\p{L}\p{N} .,&()'’+/#-]{0,95}$/u.test(name) ||
        Object.hasOwn(Object.prototype,name) ||
        !["open","closed","hold","scheduled","delayed"].includes(status)) continue;
    if (!rows.has(name) || rows.get(name).observedAt<observedAt) {
      rows.set(name,{name,observedAt,status,side});
    }
  }
  return Array.from(rows.values());
}

// https://icecoast.us/docs/reference/lifts/list
// Only the original report timestamp is eligible. Never promote request or
// cache time to observation time, and never infer a wait from lift status.
export async function icecoast(env,source,now) {
  const mountain=icecoastSources.get(source);
  if (!mountain || !hasIcecoast(env)) return [];
  const url="https://api.icecoast.us/api/v1/lifts?mountain="+mountain.id+"&limit=50";
  const raw=await fetchJSON(url,{"X-API-Key":env.ICECOAST_API_KEY});
  if (raw?.success!==true || !Array.isArray(raw.data)) return [];
  const rows=[];
  for (const row of raw.data.slice(0,50)) {
    if (row?.mountain!==mountain.id || typeof row.name!=="string") continue;
    const detail=row.operating_status;
    const status=detail==null ? (row.open===true?"open":row.open===false?"closed":null)
      : detail==="on_hold" ? "hold" : detail;
    if (status==="open" && row.open===false) continue;
    rows.push({name:row.name.trim(),observedAt:stampMs(row.last_observed_at),status,side:mountain.side});
  }
  return cleanIcecoast(rows,source,now);
}
