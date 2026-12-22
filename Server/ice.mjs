import "../Web/icecoast.js";
import "../Web/hours.js";

const userAgent = "KTTimes-Beta/1.0 (+https://github.com/grays6789/squaw-times)";
// Requests originate from the scheduler. Never forward request headers,
// locations, group tokens or board contents to any provider.
export async function fetchJSON(url, auth={}) {
  const headers = {"Accept":"application/json","User-Agent":userAgent,...auth};
  try {
    // Workers reject redirect:"error" before sending anything. With "manual" a
    // redirect is a non-2xx response, so the key is never forwarded.
    const res = await fetch(url, {
      method:"GET", headers, redirect:"manual",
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

// Icecoast can go hours between checks of the resort. Keep today's reports with
// their real times; the app labels older ones and alerts require recent ones.
function fresh(time,now) {
  return Number.isSafeInteger(time) && time<=now+30000 &&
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

// https://icecoast.us/docs/concepts/freshness
// A lift's last_observed_at is the resort's own report time, which can stay
// unchanged for hours while the report is still current. The mountain's
// last_successful_sync_at says when Icecoast last confirmed that report, so
// request both together. Never promote request or cache time to observation
// time, and never infer a wait from lift status.
export async function icecoast(env,source,now) {
  const mountain=icecoastSources.get(source);
  if (!mountain || !hasIcecoast(env)) return [];
  const auth={"X-API-Key":env.ICECOAST_API_KEY}, base="https://api.icecoast.us/api/v1/";
  const detail=mountainLifts(await fetchJSON(base+"mountains/"+mountain.slug+"?include=lifts",auth),source);
  if (detail) return parseIcecoast(detail,source,now);
  // Without the mountain record, only recent resort report times are usable.
  return parseIcecoast(await fetchJSON(base+"lifts?mountain="+mountain.slug+"&limit=50",auth),source,now);
}

// Reshape a mountain record with embedded lifts, or return null if unusable.
export function mountainLifts(raw,source) {
  const mountain=icecoastSources.get(source), record=raw?.data;
  if (!mountain || raw?.success!==true || !Array.isArray(record?.lifts) || !record.lifts.length) return null;
  if (record.id!==mountain.id && record.slug!==mountain.slug) return null;
  return {success:true,data:record.lifts,syncedAt:record.last_successful_sync_at};
}

// A sync confirms a report from the same Tahoe day. It never revives an
// earlier day's report.
function confirmedAt(reported,synced,now) {
  const day=ms=>globalThis.TahoeHours.windowAt(ms).date;
  if (!fresh(synced,now) || !Number.isSafeInteger(reported) || reported>=synced || day(reported)!==day(synced)) return reported;
  return synced;
}

export function parseIcecoast(raw,source,now) {
  const mountain=icecoastSources.get(source);
  if (!mountain) return [];
  if (raw?.success!==true || !Array.isArray(raw.data)) return [];
  const rows=[], synced=stampMs(raw.syncedAt);
  for (const row of raw.data.slice(0,50)) {
    if (typeof row?.name!=="string") continue;
    // The scoped endpoint can omit its parent. Never accept a contrary ID.
    if ([row.mountain,row.mountain_id,row.mountain_slug].some(parent=>
      parent!=null && parent!==mountain.id && parent!==mountain.slug)) continue;
    const detail=row.operating_status;
    const status=detail==null ? (row.open===true?"open":row.open===false?"closed":null)
      : detail==="on_hold" ? "hold" : detail;
    if (status==="open" && row.open===false) continue;
    rows.push({name:row.name.trim(),observedAt:confirmedAt(stampMs(row.last_observed_at),synced,now),status,side:mountain.side,
      opens:clockMinutes(row.open_time),closes:clockMinutes(row.close_time)});
  }
  return cleanIcecoast(rows,source,now);
}
