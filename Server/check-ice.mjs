// One deployment diagnostic, independent of the scheduled cache. Only counts,
// HTTP codes and names matched against our own map enter the Actions log.
import {icecoastSources} from './ice.mjs';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
const endpoint="https://kt-times-status.graysonflynn114.workers.dev/api/status";
const res=await fetch(endpoint,{redirect:"error",signal:AbortSignal.timeout(15000)});
assert.equal(res.status,200);
const publicFeed=await res.json();
assert(Array.isArray(publicFeed.icecoast));
console.log("Public status endpoint OK. Fresh rows:",publicFeed.icecoast.length);
const {lifts}=JSON.parse(readFileSync(new URL('../Web/mountain.json',import.meta.url)));
const code=readFileSync(new URL('../Web/feeds.js',import.meta.url),'utf8').split('let remote=')[0];
const lookup=runInNewContext(code+'\n(name)=>liftIDs[normal(name)]',{mountain:{lifts}});
for(const {side,id} of icecoastSources.values()){
  const slug=side==="Alpine"?"palisades-tahoe-alpine-meadows":"palisades-tahoe-olympic-valley";
  const resp=await fetch("https://api.icecoast.us/api/v1/lifts?mountain="+slug+"&limit=50",{
    headers:{"X-API-Key":process.env.ICECOAST_API_KEY,"Accept":"application/json"},
    redirect:"error",signal:AbortSignal.timeout(15000)
  });
  console.log(side,"upstream HTTP",resp.status);
  if(!resp.ok){process.exitCode=1;continue}
  const data=await resp.json();
  assert(data.success===true&&Array.isArray(data.data));
  const rows=data.data.filter(x=>x.mountain===id);
  const all=data.data;
  const ids=new Set(all.map(r=>r.mountain).filter(x=>typeof x==="string"&&/^[0-9a-f-]{36}$/.test(x)));
  console.log(side,"total by slug",all.length,"mountain IDs",[...ids],"mountain type",typeof all[0]?.mountain);
  console.log("Timestamp count",all.filter(r=>Number.isFinite(Date.parse(r.last_observed_at))).length,
    "recognized lift count",all.filter(r=>lookup(r.name)).length,"state counts",
    ["open","closed","scheduled","on_hold","delayed",null].map(s=>all.filter(r=>r.operating_status===s).length));
  const unknown=all.filter(r=>typeof r.name==="string"&&!lookup(r.name)).map(r=>r.name.toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,40));
  console.log("Alias candidates",unknown.slice(0,12));
  const known=lifts.filter(l=>l.side===side);
  const missing=known.filter(l=>!rows.some(r=>lookup(r.name)===l.id));
  const timed=rows.filter(r=>Number.isFinite(Date.parse(r.last_observed_at))).length;
  console.log(side,"rows",rows.length,"timestamped",timed,"map matches",known.length-missing.length,"map IDs without a match",missing.map(l=>l.id));
  if(!rows.length||!timed||known.length===missing.length)process.exitCode=1;
}
