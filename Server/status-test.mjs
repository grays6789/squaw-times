import assert from "node:assert/strict";
import worker,{MountainStatus} from "./status.mjs";
import {clockMinutes,icecoastSources,mountainLifts,parseIcecoast} from "./ice.mjs";
import {parseResort,resortState,cleanResort,parseResortPlan,cleanPlan} from "./resort.mjs";
import {readFileSync} from "node:fs";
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
let calls=0,resortCalls=0,resortDown=true;
const snapshot=JSON.parse(readFileSync(new URL('../Tests/fixtures/resort-feed.json',import.meta.url)));
const feedAt=t=>({...snapshot,LastUpdate:new Date(t).toISOString()});
globalThis.fetch=async (url,options)=>{
  if(new URL(url).hostname==="mtnpowder.com"){
    resortCalls++;
    assert.equal(options.headers["X-API-Key"],undefined);
    assert.equal(options.redirect,"manual");
    return resortDown?new Response("<html>",{status:503}):Response.json(feedAt(now));
  }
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
  await Promise.all([tick(),tick(),tick()]);assert.equal(calls,2);assert.equal(resortCalls,1);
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
  // Every lift in a real copy of the feed maps to the app: 24 of 39 open, as the resort counted.
  const at=t=>Date.parse("2026-12-22T"+t+":00-08:00");
  const rowsAt=t=>parseResort(feedAt(at(t)),at(t)), pick=(rows,name)=>rows.find(r=>r.name===name);
  const noon=rowsAt("12:38"), count=(rows,...s)=>rows.filter(r=>s.includes(r.status)).length;
  assert.equal(noon.length,39);
  assert.equal(count(noon,"open","partial"),24);
  assert.equal(pick(noon,"Treeline Cirque").status,"partial");
  assert.deepEqual(pick(noon,"Red Dog"),{name:"Red Dog",side:"Palisades",status:"open",observedAt:at("12:38"),opens:540,closes:960});
  // Lifts closed for weeks still list 9 to 4. That must not read as an opening time.
  assert.deepEqual(pick(noon,"KT-22 Express"),{name:"KT-22 Express",side:"Palisades",status:"closed",observedAt:at("12:38")});
  // Left marked open overnight: scheduled before the posted hours, closed after them.
  const dawn=rowsAt("06:30");
  assert.equal(count(dawn,"open","partial"),0);
  assert.equal(count(dawn,"scheduled"),24);
  assert.deepEqual(pick(dawn,"High Camp Carpet"),{name:"High Camp Carpet",side:"Palisades",status:"scheduled",observedAt:at("06:30"),planned:true,opens:600,closes:930});
  assert.equal(pick(rowsAt("08:50"),"Base to Base Gondola to Alpine").status,"open");
  assert.equal(pick(rowsAt("15:35"),"Shirley Lake Express").status,"closed");
  assert.equal(pick(rowsAt("15:35"),"Red Dog").status,"open");
  // Yesterday's feed, a future one or junk is never used.
  assert.deepEqual(parseResort(feedAt(at("12:38")-86400000),at("12:38")),[]);
  assert.deepEqual(parseResort(feedAt(at("14:00")),at("12:38")),[]);
  for(const junk of [null,{},{LastUpdate:"--"},{LastUpdate:new Date(now).toISOString(),MountainAreas:[{Lifts:[null,{Name:"Fake",StatusEnglish:"open"},{Name:"Red Dog",StatusEnglish:"open"}]}]}])
    assert.deepEqual(parseResort(junk,now),[]);
  for(const [text,state] of [["wind_hold","hold"],["Delayed","delayed"],["anticipated_weather_impact","delayed"],["scheduled","scheduled"],["not_open",null],["--",null],[3,null]])
    assert.equal(resortState(text),state,String(text));
  assert.equal(cleanResort(noon,at("12:38")+86400000).length,0);
  // The resort feed works without an Icecoast key and survives an outage of its own.
  resortDown=false;delete env.ICECOAST_API_KEY;
  now=Date.parse("2027-01-08T10:00:00-08:00");await tick();
  const live=await read();
  assert.equal(live.resort.length,39);
  resortDown=true;now+=300000;await tick();
  assert.deepEqual((await read()).resort,live.resort);
  console.log("Resort feed mapping, posted hours, expiry and outages passed.");
  // After closing the resort flips the lifts it plans to run to "scheduled".
  // Friday Jan 8 2027 evening: the plan is for Saturday Jan 9.
  const evening=JSON.parse(JSON.stringify(snapshot));
  for (const lift of evening.MountainAreas.flatMap(a=>a.Lifts)) if (lift.StatusEnglish==="open") {lift.StatusEnglish="scheduled";lift.Status="Scheduled"}
  const statusOf=s=>evening.MountainAreas.flatMap(a=>a.Lifts).filter(l=>l.StatusEnglish===s).length;
  const planned=statusOf("scheduled"),shut=statusOf("closed");
  const snapshotAt=t=>({...snapshot,LastUpdate:new Date(t).toISOString()});
  const posting=t=>({...evening,LastUpdate:new Date(t).toISOString()});
  const t1623=Date.parse("2027-01-08T16:23:00-08:00");
  assert.equal(parseResortPlan(posting(t1623),Date.parse("2027-01-08T15:50:00-08:00")),null,"not while lifts run");
  assert.equal(parseResortPlan(posting(Date.parse("2027-01-08T12:30:00-08:00")),Date.parse("2027-01-08T17:00:00-08:00")),null,"a midday board is not a plan");
  assert.equal(parseResortPlan(snapshot,Date.parse("2027-01-08T17:00:00-08:00")),null,"a board with no scheduled lifts is not a plan");
  const plan=parseResortPlan(posting(t1623),Date.parse("2027-01-08T17:00:00-08:00"));
  assert.equal(plan.date,"2027-01-09");
  assert.equal(plan.posted,t1623);
  assert.equal(plan.lifts.filter(l=>l.status==="scheduled").length,planned);assert.ok(planned>20);
  assert.equal(plan.lifts.filter(l=>l.status==="closed").length,shut);
  const b2b=plan.lifts.find(l=>l.name==="Base to Base Gondola to Alpine");
  assert.deepEqual([b2b.opens,b2b.closes],[525,960]);
  assert.ok(plan.lifts.filter(l=>l.status==="closed").every(l=>l.opens==null));
  // Served for Saturday from Friday evening through the early hours, then not at all.
  // The one lift still marked "open mid station" was not flipped, so it says so.
  assert.equal(plan.lifts.length,39);
  assert.deepEqual(plan.lifts.filter(l=>l.status==="unknown").map(l=>l.label),["Not posted yet"]);
  assert.equal(cleanPlan(plan,Date.parse("2027-01-08T21:00:00-08:00")).lifts.length,39);
  assert.equal(cleanPlan(plan,Date.parse("2027-01-09T04:00:00-08:00")).date,"2027-01-09");
  assert.equal(cleanPlan(plan,Date.parse("2027-01-09T06:00:00-08:00")),null);
  assert.equal(cleanPlan(plan,Date.parse("2027-01-09T17:00:00-08:00")),null);
  assert.equal(cleanPlan({...plan,lifts:[{name:"Fake",side:"Palisades",status:"scheduled"}]},Date.parse("2027-01-08T21:00:00-08:00")),null);
  // The Worker checks every 15 minutes after closing and serves the plan with no live rows.
  let feedNow=snapshotAt(Date.parse("2027-01-08T12:38:00-08:00"));
  globalThis.fetch=async url=>{assert.equal(new URL(url).hostname,"mtnpowder.com");resortCalls++;return Response.json(feedNow)};
  storage.delete("plan");
  now=Date.parse("2027-01-08T16:05:00-08:00");resortCalls=0;
  await tick(now);assert.equal(resortCalls,0,"16:05 is not a 15 minute slot");
  now=Date.parse("2027-01-08T16:15:00-08:00");await tick(now);await tick(now);
  assert.equal(resortCalls,1);
  assert.equal((await read()).plan,null,"the 16:15 check found no posting");
  feedNow=posting(t1623);
  now=Date.parse("2027-01-08T16:30:00-08:00");await tick(now);
  const evening1=await read();
  assert.deepEqual([evening1.icecoast,evening1.resort],[[],[]]);
  assert.equal(evening1.plan.date,"2027-01-09");
  assert.equal(evening1.plan.lifts.filter(l=>l.status==="scheduled").length,planned);
  now=Date.parse("2027-01-09T03:00:00-08:00");assert.equal((await read()).plan.date,"2027-01-09");
  now=Date.parse("2027-01-09T09:00:00-08:00");assert.equal((await read()).plan,null);
  // A lift the resort expects weather to affect stays in the plan with its hours.
  const stormy=JSON.parse(JSON.stringify(posting(t1623)));
  const headwall=stormy.MountainAreas.flatMap(a=>a.Lifts).find(l=>l.Name==="Headwall Express");
  Object.assign(headwall,{StatusEnglish:"anticipated_weather_impact",Status:"Anticipated Weather Impact"});
  const tram=stormy.MountainAreas.flatMap(a=>a.Lifts).find(l=>l.Name==="Aerial Tram");
  Object.assign(tram,{StatusEnglish:"wind_hold",Status:"Wind Hold"});
  const stormPlan=parseResortPlan(stormy,Date.parse("2027-01-08T18:40:00-08:00"));
  const hw=stormPlan.lifts.find(l=>l.name==="Headwall Express"),tr=stormPlan.lifts.find(l=>l.name==="Aerial Tram");
  assert.deepEqual([hw.status,hw.label,hw.weather,hw.opens,hw.closes],["delayed","Anticipated weather impact",undefined,540,960]);
  assert.deepEqual([tr.status,tr.label],["hold","Wind hold"]);
  const kept=cleanPlan(stormPlan,Date.parse("2027-01-08T21:00:00-08:00"));
  assert.equal(kept.lifts.find(l=>l.name==="Headwall Express").label,"Anticipated weather impact");
  assert.equal(kept.lifts.find(l=>l.name==="Aerial Tram").status,"hold");
  // Any status the resort invents still shows, in its own words, day or evening.
  const odd=JSON.parse(JSON.stringify(stormy));
  const kt=odd.MountainAreas.flatMap(a=>a.Lifts).find(l=>l.Name==="KT-22 Express");
  Object.assign(kt,{StatusEnglish:"mechanical_review",Status:"Mechanical Review!<b>"});
  const oddPlan=parseResortPlan(odd,Date.parse("2027-01-08T18:40:00-08:00"));
  assert.deepEqual(["status","label"].map(k=>oddPlan.lifts.find(l=>l.name==="KT-22 Express")[k]),["unknown","Mechanical review"]);
  const day=parseResort({...odd,LastUpdate:new Date(Date.parse("2027-01-08T11:00:00-08:00")).toISOString()},Date.parse("2027-01-08T11:05:00-08:00"));
  assert.deepEqual(["status","label"].map(k=>day.find(l=>l.name==="KT-22 Express")[k]),["unknown","Mechanical review"]);
  assert.equal(day.find(l=>l.name==="Aerial Tram").label,"Wind hold");
  assert.equal(cleanResort(day,Date.parse("2027-01-08T11:06:00-08:00")).length,day.length);
  // A board where every lift is weather-affected is still a plan.
  const allStorm=JSON.parse(JSON.stringify(stormy));
  for (const l of allStorm.MountainAreas.flatMap(a=>a.Lifts)) Object.assign(l,{StatusEnglish:"anticipated_weather_impact",Status:"Anticipated Weather Impact"});
  assert.equal(parseResortPlan(allStorm,Date.parse("2027-01-08T18:40:00-08:00")).lifts.length,39);
  // "Windy conditions" lifts are running: open, with the wording as a note.
  for (const text of ["windy_conditions","Windy Conditions","open_windy_conditions"]) assert.equal(resortState(text),"open",text);
  const windy=JSON.parse(JSON.stringify(snapshot));
  const gc=windy.MountainAreas.flatMap(a=>a.Lifts).find(l=>l.Name==="Gold Coast Express");
  Object.assign(gc,{StatusEnglish:"windy_conditions",Status:"Windy Conditions"});
  const tenTen=Date.parse("2027-01-08T10:10:00-08:00");
  const windyRows=parseResort({...windy,LastUpdate:new Date(tenTen-60000).toISOString()},tenTen);
  const gcRow=windyRows.find(r=>r.name==="Gold Coast Express");
  assert.deepEqual([gcRow.status,gcRow.note,gcRow.label],["open","Windy conditions",undefined]);
  const early=parseResort({...windy,LastUpdate:new Date(tenTen-3*3600000).toISOString()},tenTen-3*3600000+60000).find(r=>r.name==="Gold Coast Express");
  assert.deepEqual([early.status,early.note],["scheduled",undefined]);
  console.log("Next-day plan after closing passed.");
  console.log("Status cache, call limits, public fields, failures, expiry and opening times passed.");
} finally {globalThis.fetch=savedFetch; Date.now=savedNow}
