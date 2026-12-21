import assert from "node:assert/strict";
import worker,{MountainStatus} from "./status.mjs";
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
  calls++;
  if(calls>2) return new Response(null,{status:503});
  const mountain=new URL(url).searchParams.get("mountain");
  return Response.json({success:true,data:[{name:mountain.startsWith("3646")?"Wa She Shu":"Summit Six",mountain,open:true,last_observed_at:now,minutes:19}]});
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
  now+=600000;assert.deepEqual(await read(),{icecoast:[]});assert.equal(calls,4);
  console.log("Status cache, call limits, public fields, failures and expiry passed.");
} finally {globalThis.fetch=savedFetch; Date.now=savedNow}
