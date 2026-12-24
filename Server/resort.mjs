// The resort's public lift feed, the one behind its Mountain Report. No key.
import {fetchJSON,clockMinutes} from "./ice.mjs";

export const resortFeed="https://mtnpowder.com/feed?resortId=61";
const statuses=["open","partial","closed","hold","scheduled","delayed"];
const weekday=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",weekday:"long"});
// The resort's "anticipated weather impact": planned, but the weather may delay it.
const weatherNote=lift=>[lift?.StatusEnglish,lift?.Status].some(v=>typeof v==="string" && /weather impact/i.test(v.replace(/[^a-z]+/gi," ")));
const planStatuses=["scheduled","delayed","hold","closed"];
const sideOf=name=>["Palisades","Alpine"].find(side=>globalThis.IceLifts.find(name,side));

export function resortState(value) {
  if (typeof value!=="string") return null;
  const text=value.toLowerCase().replace(/[^a-z]+/g," ").trim();
  if (/hold/.test(text)) return "hold";
  if (/delay|weather impact/.test(text)) return "delayed";
  if (/schedule|expected/.test(text)) return "scheduled";
  if (/^closed/.test(text)) return "closed";
  if (/^open.*mid station/.test(text)) return "partial";
  return text==="open" ? "open" : null;
}

// The resort leaves a lift marked "open" overnight, so "open" means running
// today, not loading now. Outside the posted hours, say what the hours say.
// "planned" marks a status that came from the clock. It must never raise a
// "has opened" alert. A closed lift keeps no hours, because the feed lists
// 9 to 4 even for lifts that have not opened this season.
function resortRow(lift,day,now) {
  const name=typeof lift?.Name==="string" ? lift.Name.trim() : "", side=sideOf(name);
  let status=resortState(lift?.StatusEnglish) ?? resortState(lift?.Status);
  if (!side || !status) return null;
  const minute=globalThis.TahoeHours.windowAt(now).minute;
  const opens=clockMinutes(lift.Hours?.[day]?.Open), closes=clockMinutes(lift.Hours?.[day]?.Close);
  const row={name,side,status,observedAt:now};
  if (status==="delayed" && weatherNote(lift)) row.weather=true;
  if (status==="open" || status==="partial") {
    if (opens==null || closes==null || closes<=opens) return null;
    if (minute<opens) Object.assign(row,{status:"scheduled",planned:true});
    else if (minute>=closes) row.status="closed";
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
    const status=resortState(lift?.StatusEnglish) ?? resortState(lift?.Status);
    if (!side || !planStatuses.includes(status)) continue;
    const row={name,side,status};
    if (status==="delayed" && weatherNote(lift)) row.weather=true;
    const opens=clockMinutes(lift.Hours?.[day]?.Open), closes=clockMinutes(lift.Hours?.[day]?.Close);
    if (status!=="closed" && opens!=null && closes>opens) Object.assign(row,{opens,closes});
    lifts.set(name,row);
  }
  const rows=[...lifts.values()];
  return rows.some(r=>r.status==="scheduled") ? {date:clock.next,posted:updated,lifts:rows} : null;
}

// A stored plan is served only for the day it describes.
export function cleanPlan(plan,now) {
  const clock=globalThis.TahoeHours.windowAt(now);
  const day=clock.evening?clock.next:clock.overnight?clock.date:null;
  if (!day || plan?.date!==day || !Number.isSafeInteger(plan.posted) || plan.posted>now+30000 || !Array.isArray(plan.lifts)) return null;
  const lifts=plan.lifts.filter(r=>typeof r?.name==="string" && ["Palisades","Alpine"].includes(r.side) &&
    globalThis.IceLifts.find(r.name,r.side) && planStatuses.includes(r.status)).slice(0,100).map(r=>{
    const row={name:r.name,side:r.side,status:r.status};
    if (r.status==="delayed" && r.weather===true) row.weather=true;
    if (r.status!=="closed" && Number.isSafeInteger(r.opens) && Number.isSafeInteger(r.closes) && r.opens>=0 && r.closes<1440 && r.closes>r.opens)
      Object.assign(row,{opens:r.opens,closes:r.closes});
    return row;
  });
  return lifts.some(r=>r.status==="scheduled") ? {date:plan.date,posted:plan.posted,lifts} : null;
}

export const resortPlan=async now=>parseResortPlan(await fetchJSON(resortFeed),now);

// Cached rows expire with the Tahoe day.
export function cleanResort(rows,now) {
  const {date}=globalThis.TahoeHours.windowAt(now);
  return (Array.isArray(rows)?rows:[]).filter(r=>statuses.includes(r?.status) && Number.isSafeInteger(r.observedAt) &&
    r.observedAt<=now+30000 && globalThis.TahoeHours.windowAt(r.observedAt).date===date);
}

export const resortStatus=async now=>parseResort(await fetchJSON(resortFeed),now);
