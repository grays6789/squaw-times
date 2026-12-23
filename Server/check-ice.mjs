// One deployment diagnostic, independent of the scheduled cache. Only counts,
// HTTP codes and names matched against our own map enter the Actions log.
import {icecoastSources,mountainLifts,parseIcecoast,clockMinutes} from './ice.mjs';
import {parseResort,parseResortPlan,resortFeed,resortState} from './resort.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const endpoint="https://kt-times-status.graysonflynn114.workers.dev/api/status";
const res=await fetch(endpoint,{redirect:"error",signal:AbortSignal.timeout(15000)});
assert.equal(res.status,200);
const publicFeed=await res.json();
assert(Array.isArray(publicFeed.icecoast));
assert(Array.isArray(publicFeed.resort));
console.log("Public status endpoint OK. Icecoast rows:",publicFeed.icecoast.length,"Resort rows:",publicFeed.resort.length);
const {lifts}=JSON.parse(readFileSync(new URL('../Web/mountain.json',import.meta.url)));
for(const lift of lifts) assert.equal(globalThis.IceLifts.find(lift.name,lift.side),lift.id);
const resort=await fetch(resortFeed,{headers:{"Accept":"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});
console.log("Resort feed HTTP",resort.status);
if(!resort.ok)process.exitCode=1;
else{
  const raw=await resort.json(),all=(raw.MountainAreas||[]).flatMap(a=>a.Lifts||[]);
  const known=all.filter(l=>globalThis.IceLifts.find(l.Name,"Palisades")||globalThis.IceLifts.find(l.Name,"Alpine"));
  const unread=[...new Set(all.map(l=>l.StatusEnglish).filter(s=>!resortState(s)))].slice(0,5);
  const usable=parseResort(raw,Date.now()).length;
  const plan=parseResortPlan(raw,Date.now());
  console.log("Next-day plan",plan?`for ${plan.date}: ${plan.lifts.filter(l=>l.status==="scheduled").length} scheduled, ${plan.lifts.filter(l=>l.status==="closed").length} closed`:"none now");
  console.log("Resort lifts",all.length,"mapped",known.length,"usable now",usable,"unreadable statuses",unread,"updated",raw.LastUpdate);
  if(!known.length || globalThis.TahoeHours.windowAt(Date.now()).active && !usable)process.exitCode=1;
}
for(const [source,{side,slug}] of icecoastSources){
  const resp=await fetch("https://api.icecoast.us/api/v1/mountains/"+slug+"?include=lifts",{
    headers:{"X-API-Key":process.env.ICECOAST_API_KEY,"Accept":"application/json"},
    redirect:"error",signal:AbortSignal.timeout(15000)
  });
  console.log(side,"upstream HTTP",resp.status);
  if(!resp.ok){process.exitCode=1;continue}
  const data=mountainLifts(await resp.json(),source);
  if(!data){console.log(side,"mountain record has no usable lifts");process.exitCode=1;continue}
  const all=data.data;
  const accepted=parseIcecoast(data,source,Date.now());
  // Exercise the real parser with a fixed clock for after-hours diagnostics.
  // Never publish the diagnostic or change a timestamp in the live cache.
  const mapped=all.filter(row=>{
    const stamp=Date.parse(row.last_observed_at);
    return Number.isFinite(stamp)&&parseIcecoast({success:true,data:[row]},source,stamp).length;
  });
  const ids=new Set(mapped.map(r=>globalThis.IceLifts.find(r.name,side)));
  // Log only the shape of reported times (digits masked), never the values.
  const shapes=new Set(all.flatMap(r=>[r.open_time,r.close_time]).filter(v=>v!=null&&clockMinutes(v)==null).map(v=>String(v).slice(0,40).replace(/\d/g,"9")));
  const counts={};
  for (const r of all) {const k=String(r.operating_status??(r.open===true?"open(flag)":r.open===false?"closed(flag)":"none")).slice(0,20);counts[k]=(counts[k]||0)+1}
  console.log(side,"operating_status counts",JSON.stringify(counts));
  console.log(side,"rows with a usable opening time",all.filter(r=>clockMinutes(r.open_time)!=null).length,"unreadable time formats",[...shapes].slice(0,5));
  console.log(side,"upstream rows",all.length,"validated",mapped.length,"distinct mapped lifts",ids.size,"fresh now",accepted.length);
  // Ages in minutes tell a quiet resort report apart from a stalled sync.
  const age=v=>v==null?null:Math.round((Date.now()-Date.parse(v))/60000);
  const reported=all.map(r=>age(r.last_observed_at)).filter(Number.isFinite);
  console.log(side,"minutes since sync",age(data.syncedAt),"since resort report",reported.length?Math.min(...reported)+" to "+Math.max(...reported):"none");
  if(globalThis.TahoeHours.windowAt(Date.now()).active && !accepted.length){
    console.log(side,"has no usable status during lift hours");
    process.exitCode=1;
  }
  if(!ids.size || mapped.length!==all.length){
    console.log("Rows with mountain, mountain_id and mountain_slug fields",["mountain","mountain_id","mountain_slug"].map(k=>all.filter(r=>r[k]!=null).length));
    process.exitCode=1;
  }
}
