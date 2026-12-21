// One deployment diagnostic, independent of the scheduled cache. Only counts,
// HTTP codes and names matched against our own map enter the Actions log.
import {icecoastSources,parseIcecoast,clockMinutes} from './ice.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const endpoint="https://kt-times-status.graysonflynn114.workers.dev/api/status";
const res=await fetch(endpoint,{redirect:"error",signal:AbortSignal.timeout(15000)});
assert.equal(res.status,200);
const publicFeed=await res.json();
assert(Array.isArray(publicFeed.icecoast));
console.log("Public status endpoint OK. Fresh rows:",publicFeed.icecoast.length);
const {lifts}=JSON.parse(readFileSync(new URL('../Web/mountain.json',import.meta.url)));
for(const lift of lifts) assert.equal(globalThis.IceLifts.find(lift.name,lift.side),lift.id);
for(const [source,{side,slug}] of icecoastSources){
  const resp=await fetch("https://api.icecoast.us/api/v1/lifts?mountain="+slug+"&limit=50",{
    headers:{"X-API-Key":process.env.ICECOAST_API_KEY,"Accept":"application/json"},
    redirect:"error",signal:AbortSignal.timeout(15000)
  });
  console.log(side,"upstream HTTP",resp.status);
  if(!resp.ok){process.exitCode=1;continue}
  const data=await resp.json();
  assert(data.success===true&&Array.isArray(data.data));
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
  if(!ids.size || mapped.length!==all.length){
    console.log("Rows with mountain, mountain_id and mountain_slug fields",["mountain","mountain_id","mountain_slug"].map(k=>all.filter(r=>r[k]!=null).length));
    process.exitCode=1;
  }
}
