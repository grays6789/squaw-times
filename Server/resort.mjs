// The resort's public lift feed, the one behind its Mountain Report. No key.
import {fetchJSON,clockMinutes} from "./ice.mjs";

export const resortFeed="https://mtnpowder.com/feed?resortId=61";
const statuses=["open","partial","closed","hold","scheduled","delayed","unknown"];
const weekday=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",weekday:"long"});
const planStatuses=["scheduled","delayed","hold","unknown","closed"];
// The resort's own words, for holds, delays and any status we don't know yet.
// Letters, digits and spaces only, in sentence case, so it is safe to show.
export function statusLabel(lift) {
  const raw=[lift?.Status,lift?.StatusEnglish].find(v=>typeof v==="string" && /[a-z]/i.test(v));
  if (!raw) return null;
  const text=raw.replace(/<[^>]*>/g," ").replace(/[_-]+/g," ").replace(/[^A-Za-z0-9 ]+/g,"").replace(/\s+/g," ").trim().slice(0,32).trim().toLowerCase();
  return text ? text[0].toUpperCase()+text.slice(1) : null;
}
// Every lift row says something. A status we can't read becomes "unknown"
// with the resort's wording, never a missing report.
function describe(lift,row) {
  // "Anticipated weather impact" reaches the app as the label, word for word.
  // Builds up to 1.2 (35) turn a weather flag into a shorter phrase, so none is sent.
  const label=statusLabel(lift);
  if (["hold","delayed","unknown"].includes(row.status) && label && !["Hold","On hold","Delayed"].includes(label)) row.label=label;
  // An open lift keeps its open status. Any extra wording travels separately.
  if (row.status==="open" && label && label!=="Open") row.note=label;
  return row;
}
const readState=lift=>resortState(lift?.StatusEnglish) ?? resortState(lift?.Status) ?? (statusLabel(lift) ? "unknown" : null);
const sideOf=name=>["Palisades","Alpine"].find(side=>globalThis.IceLifts.find(name,side));

export function resortState(value) {
  if (typeof value!=="string") return null;
  const text=value.toLowerCase().replace(/[^a-z]+/g," ").trim();
  if (/hold/.test(text)) return "hold";
  if (/delay|weather impact/.test(text)) return "delayed";
  if (/schedule|expected/.test(text)) return "scheduled";
  if (/^closed/.test(text)) return "closed";
  if (/^open.*mid station/.test(text)) return "partial";
  // "Windy conditions" is the resort's word for a lift running in the wind.
  // It loads skiers, so it is open, with the wording kept as a note.
  if (/^(open )?windy( conditions)?$/.test(text)) return "open";
  return text==="open" ? "open" : null;
}

// The resort leaves a lift marked "open" overnight, so "open" means running
// today, not loading now. Outside the posted hours, say what the hours say.
// "planned" marks a status that came from the clock. It must never raise a
// "has opened" alert. A closed lift keeps no hours, because the feed lists
// 9 to 4 even for lifts that have not opened this season.
function resortRow(lift,day,now) {
  const name=typeof lift?.Name==="string" ? lift.Name.trim() : "", side=sideOf(name);
  let status=readState(lift);
  if (!side || !status) return null;
  const minute=globalThis.TahoeHours.windowAt(now).minute;
  const opens=clockMinutes(lift.Hours?.[day]?.Open), closes=clockMinutes(lift.Hours?.[day]?.Close);
  const row=describe(lift,{name,side,status,observedAt:now});
  if (status==="open" || status==="partial") {
    if (opens==null || closes==null || closes<=opens) return null;
    if (minute<opens) Object.assign(row,{status:"scheduled",planned:true});
    else if (minute>=closes) row.status="closed";
    if (row.status!=="open") delete row.note;
  }
  if (row.status!=="closed" && opens!=null && closes>opens) Object.assign(row,{opens,closes});
  return row;
}

// The feed is the resort's current board, so a successful read confirms it as
// of now. A feed the resort has not touched since an earlier day is ignored.
export function parseResort(raw,now) {
  const {date}=globalThis.TahoeHours.windowAt(now), updated=Date.parse(raw?.LastUpdate);
  if (!Number.isFinite(updated) || updated>now+300000 || globalThis.TahoeHours.windowAt(updated).date!==date ||
      !Array.isArray(raw.MountainAreas)) return [];
  const rows=new Map(), day=weekday.format(now);
  for (const lift of raw.MountainAreas.flatMap(area=>Array.isArray(area?.Lifts)?area.Lifts:[]).slice(0,100)) {
    const row=resortRow(lift,day,now);
    if (row) rows.set(row.name,row);
  }
  return [...rows.values()];
}

// After closing, the board shows the next day's plan: lifts the resort has
// marked "scheduled", lifts it expects the weather to delay or hold, and
// lifts it has marked closed. A board last touched
// before late afternoon can still describe today, so it is not a plan.
export function parseResortPlan(raw,now) {
  const clock=globalThis.TahoeHours.windowAt(now), updated=Date.parse(raw?.LastUpdate);
  if (!clock.evening || !Number.isFinite(updated) || updated>now+300000 || !Array.isArray(raw.MountainAreas)) return null;
  const posted=globalThis.TahoeHours.windowAt(updated);
  if (posted.date!==clock.date || posted.minute<clock.close-30) return null;
  const day=weekday.format(Date.parse(clock.next+"T12:00:00Z")), lifts=new Map();
  for (const lift of raw.MountainAreas.flatMap(area=>Array.isArray(area?.Lifts)?area.Lifts:[]).slice(0,100)) {
    const name=typeof lift?.Name==="string" ? lift.Name.trim() : "", side=sideOf(name);
    const status=readState(lift);
    if (!side || !status) continue;
    // Still marked open after closing: the resort hasn't updated this lift yet.
    const row=["open","partial"].includes(status) ? {name,side,status:"unknown",label:"Not posted yet"} : describe(lift,{name,side,status});
    const opens=clockMinutes(lift.Hours?.[day]?.Open), closes=clockMinutes(lift.Hours?.[day]?.Close);
    if (status!=="closed" && opens!=null && closes>opens) Object.assign(row,{opens,closes});
    lifts.set(name,row);
  }
  const rows=[...lifts.values()];
  // A board with only closed lifts may not have been flipped for tomorrow yet.
  return rows.some(r=>r.status!=="closed") ? {date:clock.next,posted:updated,lifts:rows} : null;
}

// A stored plan is served only for the day it describes.
export function cleanPlan(plan,now) {
  const clock=globalThis.TahoeHours.windowAt(now);
  const day=clock.evening?clock.next:clock.overnight?clock.date:null;
  if (!day || plan?.date!==day || !Number.isSafeInteger(plan.posted) || plan.posted>now+30000 || !Array.isArray(plan.lifts)) return null;
  const lifts=plan.lifts.filter(r=>typeof r?.name==="string" && ["Palisades","Alpine"].includes(r.side) &&
    globalThis.IceLifts.find(r.name,r.side) && planStatuses.includes(r.status)).slice(0,100).map(r=>{
    const row={name:r.name,side:r.side,status:r.status};
    if (["hold","delayed","unknown"].includes(r.status) && typeof r.label==="string" && /^[A-Za-z0-9 ]{1,32}$/.test(r.label)) row.label=r.label;
    if (r.status!=="closed" && Number.isSafeInteger(r.opens) && Number.isSafeInteger(r.closes) && r.opens>=0 && r.closes<1440 && r.closes>r.opens)
      Object.assign(row,{opens:r.opens,closes:r.closes});
    return row;
  });
  return lifts.some(r=>r.status!=="closed") ? {date:plan.date,posted:plan.posted,lifts} : null;
}

export const resortPlan=async now=>parseResortPlan(await fetchJSON(resortFeed),now);

// Cached rows expire with the Tahoe day.
export function cleanResort(rows,now) {
  const {date}=globalThis.TahoeHours.windowAt(now);
  return (Array.isArray(rows)?rows:[]).filter(r=>statuses.includes(r?.status) && Number.isSafeInteger(r.observedAt) &&
    r.observedAt<=now+30000 && globalThis.TahoeHours.windowAt(r.observedAt).date===date);
}

export const resortStatus=async now=>parseResort(await fetchJSON(resortFeed),now);
