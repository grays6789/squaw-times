import "../Web/icecoast.js";
import "../Web/hours.js";

const userAgent = "KTTimes-Beta/1.0 (+https://github.com/grays6789/squaw-times)";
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
    TahoeHours.windowAt(time).date===TahoeHours.windowAt(now).date;
}

function stampMs(value) {
  if (typeof value!=="string" && typeof value!=="number") return NaN;
  let time=Number(value);
  if (!Number.isFinite(time)) time=Date.parse(value);
  return time<1e11 ? time*1000 : time;
}

// Fixed UUIDs from the Icecoast public mountain directory. Keep the two
// sources independent so a failure on one side cannot mask the other.
export const icecoastSources=new Map([
  ["icecoastOlympic",{side:"Palisades",slug:"palisades-tahoe-olympic-valley",id:"36469ceb-3e8e-48e0-b56f-217a373e84bc"}],
  ["icecoastAlpine",{side:"Alpine",slug:"palisades-tahoe-alpine-meadows",id:"ab08d398-97be-454e-8f66-7624b83050d9"}]
]);

export function hasIcecoast(env) {
  return typeof env.ICECOAST_API_KEY==="string" && /^icecoast_sk_[\x21-\x7e]{1,1024}$/.test(env.ICECOAST_API_KEY);
}

// Icecoast reports opening and closing times as resort wall-clock times.
// Accept "9:00", "09:00:00", "9:00 AM" or a full timestamp, and return
// minutes after midnight Pacific. Anything else is dropped, never guessed.
export function clockMinutes(value) {
  if (typeof value!=="string" || value.length>40) return null;
  const text=value.trim();
  const plain=/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*([AaPp]\.?[Mm]\.?)?$/.exec(text);
  if (plain) {
    let hour=Number(plain[1]);
    const minute=Number(plain[2]), period=plain[3]?.[0].toLowerCase();
    if (minute>59) return null;
    if (period) {
      if (hour<1 || hour>12) return null;
      hour=hour%12+(period==="p"?12:0);
    } else if (hour>23) return null;
    return hour*60+minute;
  }
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text)) return null;
  // A timestamp without a zone is already resort time.
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) return Number(text.slice(11,13))*60+Number(text.slice(14,16));
  const ms=Date.parse(text);
  return Number.isFinite(ms) ? globalThis.TahoeHours.windowAt(ms).minute : null;
}

const minuteOfDay=v=>Number.isSafeInteger(v) && v>=0 && v<1440;

export function cleanIcecoast(input,source,now) {
  const mountain=icecoastSources.get(source);
  if (!mountain || !Array.isArray(input)) return [];
  const rows=new Map();
  for (const item of input.slice(0,50)) {
    if (!item || item.side!==mountain.side || !fresh(item.observedAt,now)) continue;
    const {name,observedAt,status,side}=item;
    if (typeof name!=="string" || !/^[A-Za-z0-9][\p{L}\p{N} .,&()'’+/#-]{0,95}$/u.test(name) ||
        !globalThis.IceLifts.find(name,side) ||
        !["open","closed","hold","scheduled","delayed"].includes(status)) continue;
    if (!rows.has(name) || rows.get(name).observedAt<observedAt) {
      const row={name,observedAt,status,side};
      // Keep the reported schedule only when it is a sensible day window.
      if (minuteOfDay(item.opens) && (item.closes==null || minuteOfDay(item.closes) && item.closes>item.opens)) {
        row.opens=item.opens;
        if (item.closes!=null) row.closes=item.closes;
      }
      rows.set(name,row);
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
  const url="https://api.icecoast.us/api/v1/lifts?mountain="+mountain.slug+"&limit=50";
  const raw=await fetchJSON(url,{"X-API-Key":env.ICECOAST_API_KEY});
  return parseIcecoast(raw,source,now);
}

export function parseIcecoast(raw,source,now) {
  const mountain=icecoastSources.get(source);
  if (!mountain) return [];
  if (raw?.success!==true || !Array.isArray(raw.data)) return [];
  const rows=[];
  for (const row of raw.data.slice(0,50)) {
    if (typeof row?.name!=="string") continue;
    // The scoped endpoint can omit its parent. Never accept a contrary ID.
    if ([row.mountain,row.mountain_id,row.mountain_slug].some(parent=>
      parent!=null && parent!==mountain.id && parent!==mountain.slug)) continue;
    const detail=row.operating_status;
    const status=detail==null ? (row.open===true?"open":row.open===false?"closed":null)
      : detail==="on_hold" ? "hold" : detail;
    if (status==="open" && row.open===false) continue;
    rows.push({name:row.name.trim(),observedAt:stampMs(row.last_observed_at),status,side:mountain.side,
      opens:clockMinutes(row.open_time),closes:clockMinutes(row.close_time)});
  }
  return cleanIcecoast(rows,source,now);
}
