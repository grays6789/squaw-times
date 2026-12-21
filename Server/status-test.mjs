import assert from "node:assert/strict";
import worker,{MountainStatus} from "./status.mjs";
import {clockMinutes,icecoastSources,mountainLifts,parseIcecoast} from "./ice.mjs";
import {randomBytes} from "node:crypto";
const savedFetch=globalThis.fetch, savedNow=Date.now;
let now=Date.parse("2027-01-08T05:55:00-08:00");
Date.now=()=>now;
const storage=new Map();
storage.put=storage.set;
storage.get=k=>Array.isArray(k)?new Map(k.map(key=>[key,Map.prototype.get.call(storage,key)])):Map.prototype.get.call(storage,k);
let pending=Promise.resolve();
storage.transaction=f=>pending=pending.then(()=>f(storage));
const env={ICECOAST_API_KEY:"icecoast_sk_"+randomBytes(20).toString("hex")};
const service=new MountainStatus({storage},env);
env.STATUS={idFromName:s=>s,get:()=>({fetch:(url,opts)=>service.fetch(new Request(url,opts))})};
const read=async()=> (await worker.fetch(new Request("https://app.example/api/status"),env)).json();
const tick=(t=now)=>worker.scheduled({scheduledTime:t},env);
let calls=0;
globalThis.fetch=async (url,options)=>{
  assert.equal(new URL(url).hostname,"api.icecoast.us");
  assert.equal(options.headers["X-API-Key"],env.ICECOAST_API_KEY);
  // Cloudflare throws on redirect:"error", which Node accepts.
  assert.equal(options.redirect,"manual");
  calls++;
  if(calls>2) return new Response(null,{status:503});
  const {pathname,search}=new URL(url), slug=pathname.split("/").pop();
  assert.equal(pathname+search,"/api/v1/mountains/"+slug+"?include=lifts");
  // The resort last touched its report 90 minutes ago; Icecoast just confirmed it.
  return Response.json({success:true,data:{slug,last_successful_sync_at:new Date(now).toISOString(),lifts:[{name:slug.includes("olympic")?"Wa She Shu":"Summit Six",open:true,last_observed_at:now-90*60000,minutes:19}]}});
};
try {
  await tick();assert.equal(calls,0);
  now+=300000;
  await tick(now-300000);assert.equal(calls,0);
  await Promise.all([tick(),tick(),tick()]);assert.equal(calls,2);
  assert.equal((await worker.fetch(new Request("https://app.example/api/status",{method:"POST"}),env)).status,404);
  const initial=await read();
  assert.equal(initial.icecoast.length,2);
  assert.deepEqual(Object.keys(initial.icecoast[0]).sort(),["name","observedAt","side","status"]);
  assert.equal(calls,2);
  now+=300000;await tick();assert.deepEqual(await read(),initial);
  now+=600000;assert.deepEqual(await read(),initial);assert.equal(calls,6);
  for (const [input,minutes] of [["09:00",540],["9:00",540],["08:30:00",510],["9:00 AM",540],["4:00 pm",960],["12:15 a.m.",15],
    ["2027-01-08T09:00:00",540],["2027-01-08T17:30:00Z",570],["2027-01-08T09:00:00-08:00",540],
    ["25:00",null],["9:75",null],["13:00 PM",null],["soon",null],[540,null],[null,null]])
    assert.equal(clockMinutes(input),minutes,String(input));
  const scheduled=parseIcecoast({success:true,data:[
    {name:"KT-22",operating_status:"scheduled",open_time:"09:00",close_time:"16:00",last_observed_at:now},
    {name:"Siberia Express",operating_status:"scheduled",open_time:"later",last_observed_at:now},
    {name:"Headwall Express",operating_status:"scheduled",open_time:"10:00",close_time:"09:00",last_observed_at:now}
  ]},"icecoastOlympic",now);
  assert.deepEqual(scheduled.map(r=>[r.name,r.status,r.opens,r.closes]),
    [["KT-22","scheduled",540,960],["Siberia Express","scheduled",undefined,undefined],["Headwall Express","scheduled",undefined,undefined]]);
  assert.deepEqual(Object.keys(scheduled[1]).sort(),["name","observedAt","side","status"]);
  // A sync keeps today's resort report usable, but not yesterday's, and a stalled sync keeps its real time.
  const record=(reported,synced,extra={})=>mountainLifts({success:true,data:{id:icecoastSources.get("icecoastOlympic").id,
    last_successful_sync_at:synced,lifts:[{name:"KT-22",operating_status:"open",last_observed_at:reported}],...extra}},"icecoastOlympic");
  const seen=(...args)=>parseIcecoast(record(...args),"icecoastOlympic",now).map(r=>r.observedAt);
  const minutes=n=>now-n*60000;
  assert.deepEqual(seen(minutes(120),minutes(3)),[minutes(3)]);
  assert.deepEqual(seen(minutes(2),minutes(3)),[minutes(2)]);
  assert.deepEqual(seen(minutes(120),minutes(100)),[minutes(100)]);
  assert.deepEqual(seen(minutes(120),null),[minutes(120)]);
  assert.deepEqual(seen(minutes(5),null),[minutes(5)]);
  assert.deepEqual(seen(minutes(24*60),minutes(3)),[]);
  assert.deepEqual(seen(null,minutes(3)),[]);
  assert.equal(record(now,now,{id:"another-mountain"}),null);
  assert.equal(record(now,now,{lifts:undefined}),null);
  console.log("Status cache, call limits, public fields, failures, expiry and opening times passed.");
} finally {globalThis.fetch=savedFetch; Date.now=savedNow}
