import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import worker from './worker.mjs'
import ids from './ids.mjs'
import {liftBounds} from './activity.mjs'
Object.defineProperty(globalThis.crypto.subtle,'timingSafeEqual',{value:timingSafeEqual})
const tokens=Array.from({length:5},()=>randomBytes(32).toString('hex'))
import assert from 'node:assert/strict'

const sql = new DatabaseSync(':memory:')
const migrate=file=>sql.exec(readFileSync(new URL('./migrations/'+file,import.meta.url),'utf8'));
const existingCache=()=>sql.prepare("SELECT * FROM ski_status_feed ORDER BY provider").all();
migrate("0001_ski.sql");
migrate("0002_status.sql");
sql.exec("INSERT INTO ski_status_feed VALUES ('alpine',23,99,'{}')");
const legacyCache=existingCache();
migrate("0003_icecoast.sql");
assert.deepEqual(existingCache(),legacyCache);
migrate("0004_activity.sql");
migrate("0005_push.sql");
sql.exec("INSERT INTO ski_status_feed VALUES ('icecoastAlpine',64,801,'[]')");
const beforeUpgrade=existingCache();
migrate("0006_snowy.sql");
migrate("0007_passes.sql");
migrate("0008_queue.sql");
migrate("0009_resume.sql");
assert.deepEqual(existingCache(),beforeUpgrade);
sql.exec("DELETE FROM ski_status_feed");
const env={BETA_TOKENS:JSON.stringify(tokens), DB:{
  prepare(stmt){
    const q=sql.prepare(stmt); let params=[]
    return {
      bind(...values){params=values;return this},
      async first(){return q.get(...params)},
      async all(){return {results:q.all(...params)}},
      run(){return q.run(...params)},
    }
  },
  async batch(steps) {
    sql.exec('BEGIN')
    try{
      const results=steps.map(s=>s.run())
      sql.exec('COMMIT')
      return results
    } catch(e) {
      sql.exec('ROLLBACK'); throw e
    }
  },
}}
const day="2026-12-20", baseTime=Date.parse(day+'T21:22:30Z')
let now=baseTime
Date.now=()=>now
const lift=ids.lifts[4], trail=ids.trails[3], cell=ids.cells[3]
const hit=(hour,spot=trail)=>({date:day,hour,trailId:spot})
const tile=(hour)=>({date:day,hour,cellId:cell})
const wait=(minutes,type="gps",extra={})=>({liftId:lift,method:type,quality:1,end:now-60000,seconds:minutes*60,...extra})
async function call(method,person,body,query='',status=200,opts={}){
 const headers={'content-type':'application/json',origin:'null'}
 if (person) headers.authorization='Bearer '+tokens[typeof person==='number'?person-1:0]
 const req=new Request('https://app.example/api/board'+query,{headers:{...headers,...opts},method,body:body&&JSON.stringify(body)})
 const resp=await worker.fetch(req,env)
 assert.equal(resp.headers.get('access-control-allow-origin'),'null')
 assert.equal(resp.headers.get('access-control-allow-credentials'),null)
 assert.equal(resp.headers.get('set-cookie'),null)
 assert.equal(resp.headers.get('cache-control'),'private, no-store')
 const data=await resp.json()
 assert.equal(resp.status,status,JSON.stringify(data))
 return data
}
const post=(n,body)=>call('POST',n,body)
const get=(n=4)=>call('GET',n)
const server='https://app.example/api/board'
const preflight=new Request(server,{method:'OPTIONS',headers:{Origin:'null','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'}})
const pre=await worker.fetch(preflight,env)
assert.equal(pre.status,204)
assert.equal(pre.headers.get('access-control-allow-origin'),'null')
assert.equal(pre.headers.has('access-control-allow-credentials'),false)
const auth={Authorization:'Bearer '+tokens[0]}
assert.equal((await worker.fetch(new Request(server,{headers:auth}),env)).status,200)
assert.equal((await worker.fetch(new Request(server,{headers:auth}),{...env,BETA_TOKENS:'not json'})).status,401)
assert.equal((await worker.fetch(new Request(server,{headers:auth}),{...env,BETA_TOKENS:JSON.stringify([tokens[0],tokens[0]])})).status,401)
assert.equal((await worker.fetch(new Request(server,{headers:auth}),{...env,BETA_TOKENS:JSON.stringify(tokens.slice(1))})).status,401)
assert.equal((await worker.fetch(new Request(server+'/',{headers:auth}),env)).status,404)
await call('GET',null,null,'',401,{authorization:'Bearer '+randomBytes(32).toString('hex')})
await call('GET',null,null,'',401,{'oai-authenticated-user-id':'user','x-test-device':tokens[0],cookie:'secret='+tokens[0]})
await call('GET',null,null,'?token='+tokens[0],401)
await call('GET',1,null,'?other=unexpected',400)
await call('PUT',1,null,'',405)
await call('DELETE',null,null,'',401)

assert.deepEqual(await get(),{date:day,counts:{},passes:{},lifts:{},unlocked:true})
await call('POST',null,{hits:[hit(10)]},'',401)
await call('POST','a',{hits:[hit(10)]},'',403,{origin:'https://bad.test'})
await call('POST','a',{hits:[hit(16),hit(-1),hit(7,'__proto__')], waits:[wait(2,'gps',{quality:0.5}),wait(4,'gps',{partial:true})]},'',422)
await call('POST','a',{hits:Array(3001).fill(hit(10))},'',400)
await call('GET','a',null,'?date=2026-02-30',400)
// Separate day for pass totals, privacy, retries, withdrawals and rollover.
{
 const upload=(n,hour=10,recording='a'.repeat(32))=>({recording,hits:[hit(hour),tile(hour),{date:day,hour,whole:true}].map(h=>({...h,passes:n}))});
 await call('POST',1,upload(1,10,'invalid'),'',400);
 await call('POST',1,upload(121),'',422);
 await post(1,upload(2));await post(1,upload(2));await post(1,upload(1));
 await post(1,upload(1,10,'b'.repeat(32)));await post(2,upload(1));
 assert.deepEqual((await get()).passes,{});
 await post(3,upload(1));await post(1,upload(2,11));
 for(const spot of [trail,cell,'all'])assert.deepEqual((await get()).passes[spot],{total:7,hours:{10:5}});
 assert.equal((await get()).counts[trail].total,3);
 await call('DELETE',3);assert.deepEqual((await get()).passes,{});
 await post(3,upload(1));await post(2,upload(1,11));await post(3,upload(1,11));
 now+=24*3600000;
 assert.deepEqual((await get()).passes,{});
 const history=await call('GET',1,null,'?date='+day);
 assert.deepEqual(history.passes[trail],{total:9,hours:{10:5,11:4}});
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ski_passes').get().n,0);
 sql.exec('DELETE FROM ski_pass_totals;DELETE FROM ski_totals');
 now=baseTime;
 console.log('PASS: repeat laps, retransmission, stale uploads, multiple recordings, contributor privacy, withdrawal and rollover')
}
// Mix old tagged clients with a current one. A retry or relabel cannot
// create a second vote, move its timestamp, or change its duration.
const mixedLift=ids.lifts[6];
const vote=(minutes,extra={})=>wait(minutes,'gps',{liftId:mixedLift,...extra});
const obtain=async()=> (await get(1)).lifts[mixedLift];
await post(1,{waits:[vote(3,{lane:'single'})]});
await post(2,{waits:[vote(14,{lane:'regular'})]});
await post(3,{waits:[vote(8)]});
assert.equal((await obtain()).minutes,8);
assert.equal((await obtain()).n,3);
assert.equal((await obtain()).lanes,undefined);
assert.equal((await obtain()).ttlMs,240000);
assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM ski_waits WHERE lift=? AND lane!='all'").get(mixedLift).n,0);
await post(3,{waits:[vote(99,{lane:'single'}),vote(1,{end:now-120000})]});
assert.equal((await obtain()).minutes,8);
await post(3,{waits:[vote(6,{end:now})]});
assert.equal((await obtain()).minutes,6);
assert.equal((await obtain()).n,3);
await call('POST',2,{waits:[vote(6,{lane:'regular',verified:false})]},'',422);
const original=now;
now+=300000;
assert.equal(await obtain(),undefined);
now=original;
for(const p of [1,2,3])await call('DELETE',p);
console.log('PASS: one median per lift, legacy clients, duplicate and stale GPS uploads, expiration')
for (let p=1;p<=3;p++) {
  const obs={hits:[hit(11),hit(12),hit(12),tile(12),...(p<3?[hit(10)]:[])],waits:[wait(p===3 ? 20 : p*5)]}
  const result=await post(p,obs)
  if(p===1) {
    await call('POST',1,{...obs,deviceId:tokens[3]},'',200,{'oai-authenticated-user-id':'someone_else','x-test-device':tokens[3]})
    const active=sql.prepare("select * from ski_visits").all()
    assert.equal(active.length,3)
    assert.equal(active.some(row=>tokens.includes(row.person)),false)
  }
  assert.equal(result.unlocked,true)
  await post(p,obs)
  if(p<3) assert.deepEqual(await get(p),{date:day,counts:{},passes:{},lifts:{},unlocked:true})
}
let board=await get(1)
const publicURL="https://app.example/api/waits";
const view=(method="GET",q="",headers={})=>worker.fetch(new Request(publicURL+q,{method,headers}),{...env,PUBLIC_WAITS:"true"});
assert.equal((await worker.fetch(new Request(publicURL),env)).status,404);
for (const method of ["POST","DELETE"]) assert.equal((await view(method)).status,405);
assert.equal((await view("GET","?date="+day)).status,400);
assert.equal((await view("GET","",auth)).status,400);
assert.deepEqual(await (await view()).json(),{date:day,unlocked:true,counts:{},passes:{},lifts:board.lifts});
assert.deepEqual(board.counts.all,{total:3,hours:{11:3,12:3}})
assert.deepEqual(board.counts[trail],{total:3,hours:{11:3,12:3}})
assert.deepEqual(board.counts[cell],{total:3,hours:{12:3}})
assert.equal(board.lifts[lift].n,3)
assert.equal(board.lifts[lift].minutes,10)
assert.equal(board.lifts[lift].age,1)
assert.equal(board.lifts[lift].lanes,undefined)
assert.equal((await get(4)).lifts[lift].minutes,10)
assert.equal((await get()).lifts[lift].band,'10–19 min')
assert.equal((await get()).lifts[lift].lanes,undefined)
await call('POST',4,{waits:[wait(2,'manual')]},'',422)
assert.equal((await get(4)).unlocked,true)
assert.equal((await get(1)).lifts[lift].manual,undefined)
assert.equal((await get(1)).lifts[lift].minutes,10)
await post(3,{waits:[wait(8,'gps',{lane:'single',end:now})]})
assert.equal((await get(3)).lifts[lift].minutes,8)
assert.equal((await get(1)).lifts[lift].lanes,undefined)
await call('DELETE',3)
assert.deepEqual(await get(3),{date:day,counts:{},passes:{},lifts:{},unlocked:true})
await post(3,{hits:[hit(12),tile(12)],waits:[wait(12,'manual')]})
assert.equal((await get(2)).lifts[lift],undefined)
assert.equal((await get(3)).unlocked,true)
now+=6*60*1000
assert.deepEqual((await get(1)).lifts,{})
now+=24*3600000
assert.deepEqual(await get(1),{date:'2026-12-21',counts:{},passes:{},lifts:{},unlocked:true})
const previous=await call('GET',1,null,'?date='+day)
assert.deepEqual(previous.counts.all,{total:3,hours:{12:3}})
assert.deepEqual(previous.counts[trail],{total:3,hours:{12:3}})
assert.deepEqual(previous.lifts,{})
for (const table of ['ski_visits','ski_waits']) assert.equal(sql.prepare('select count(*) as n from '+table).get().n,0)
assert.equal(sql.prepare('select count(*) as n from ski_totals').get().n,3)
console.log('PASS: preflight, bearer auth, no cookie or identity fallback, origin, date, quality, idempotence, hourly and daily distinct totals, privacy, guest waits, stale, rotating day aggregate, lane, manual rejection, deletion')

// No live calls. All status responses, failures and clocks are controlled here.
const realFetch=globalThis.fetch;
const fixtureSecret=randomBytes(24).toString('hex');
env.PALISADES_REPORT_URL='https://adapter.invalid/allowed';
env.PALISADES_REPORT_TOKEN=fixtureSecret;
const calls=[];
let providerFailure=false;
let testCase='fresh';
const am=Date.parse("2026-12-20T05:30:00-08:00");
const tick=async (ms=now)=>worker.scheduled({scheduledTime:ms},env);
globalThis.fetch=async(url,opts)=>{
  calls.push({url,opts});
  if(providerFailure){
    if(url===env.PALISADES_REPORT_URL)throw new Error('timed out');
    return new Response('forbidden',{status:403});
  }
  if(testCase==='malformed')return new Response('<not-json>');
  if(url===globalThis.Snowy.endpoint)return new Response('unavailable',{status:503});
  if(url===env.PALISADES_REPORT_URL){
    return Response.json({lifts:[
      {id:'l-kt-22',minutes:8,status:'open',observedAt:now,extra:'should not be stored'},
      {id:'l-summit-six',minutes:12,status:'hold',observedAt:now},
      {id:'l-not-a-real-lift',status:'open',observedAt:now},
      {id:'l-emigrant',status:'open',minutes:77,observedAt:now-15*60000},
    ]});
  }
  if(url==='https://liftie.info/api/resort/alpine'){
    return Response.json({timestamp:{lifts:now/1000},lifts:{status:{'Summit Express':'open','<script>':'closed','Bad status':'<script>'}}});
  }
  if(url==='https://liftie.info/api/resort/palisades'){
    return Response.json({lifts:{timestamp:new Date(now).toISOString(),status:{'KT-22 Express':'open','Funitel':'wind hold'}},visitor:'private'});
  }
  throw Error('unexpected source');
};
try{
  now=am-5*60000;await tick();assert.equal(calls.length,0);
  now=am;
  assert.equal(globalThis.TahoeHours.windowAt(now).active,true);
  assert.equal((await get(2)).palisades,undefined);
  await Promise.all([tick(),tick(),tick()]);
  assert.equal(calls.length,4);
  assert.equal(new Set(calls.map(c=>c.url)).size,4);
  assert.equal(calls.filter(c=>c.url===globalThis.Snowy.endpoint).length,1);
  for (const {url,opts} of calls){
    assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');
    assert.equal(opts.redirect,'error');assert.equal(opts.body,undefined);
    assert.ok(opts.headers['User-Agent'].startsWith('KTTimes'));
    assert.equal(opts.headers.Authorization,url===env.PALISADES_REPORT_URL?'Bearer '+fixtureSecret:undefined);
    for (const secret of tokens)assert.equal(JSON.stringify({url,opts}).includes(secret),false);
  }
  let live=await get(1);
  assert.deepEqual(live.palisadesReport,[
    {id:'l-kt-22',status:'open',observedAt:am,minutes:8},
    {id:'l-summit-six',status:'hold',observedAt:am,minutes:null}
  ]);
  assert.deepEqual(live.palisades,{lifts:{timestamp:am,status:{'KT-22 Express':'open','Funitel':'hold'}}});
  assert.deepEqual(live.alpine,{lifts:{timestamp:am,status:{'Summit Express':'open'}}});
  const historic=await call('GET',3,null,'?date=2026-12-19');
  assert.equal(historic.alpine,undefined);assert.equal(historic.palisadesReport,undefined);
  await Promise.all([get(1),get(2),get(3),get(4)]);
  assert.equal(calls.length,4);
  now+=5*60000;
  providerFailure=true;
  await tick();await tick();
  assert.equal(calls.length,8);
  live=await get(2);
  assert.equal(live.palisades.lifts.timestamp,am);
  assert.equal(live.palisadesReport[0].observedAt,am);
  now+=5*60000;
  providerFailure=false;testCase='malformed';
  await tick();assert.equal(calls.length,12);
  assert.equal((await get(2)).alpine.lifts.timestamp,am);
  now+=5*60000;
  await tick();assert.equal(calls.length,16);
  live=await get(2);
  assert.equal(live.palisadesReport,undefined);assert.equal(live.palisades,undefined);assert.equal(live.alpine,undefined);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ski_status_feed WHERE payload IS NOT NULL').get().n,3);
  now+=5*60000;
  await tick(am);assert.equal(calls.length,16);
  testCase='fresh';await tick();assert.equal(calls.length,20);
  assert.equal((await get(1)).palisades.lifts.timestamp,now);
  delete env.PALISADES_REPORT_URL;
  assert.equal((await get(1)).palisadesReport,undefined);
  now=Date.parse('2026-12-20T15:55:00-08:00');await tick();
  assert.equal(calls.length,23);
  now=Date.parse('2026-12-20T16:05:00-08:00');await tick();
  assert.equal(calls.length,23);assert.equal((await get(1)).palisades,undefined);
  now=Date.parse('2027-01-06T05:55:00-08:00');await tick();assert.equal(calls.length,23);
  now+=5*60000;await tick();assert.equal(calls.length,26);
  assert.equal((await get(1)).palisades.lifts.timestamp,now);
  now=Date.parse('2027-07-15T10:00:00-07:00');await tick();assert.equal(calls.length,26);
  console.log('PASS: five-minute Pacific schedule, pre-opening, deduplication, source isolation, independent checks, failure recovery, expiry, historical requests and closed season');
}finally{globalThis.fetch=realFetch;}

const olympic="36469ceb-3e8e-48e0-b56f-217a373e84bc";
const alpine="ab08d398-97be-454e-8f66-7624b83050d9";
const thirdPartyKey="icecoast_sk_"+randomBytes(32).toString("hex");
const apiRequests=[];
let mode="initial";
globalThis.fetch=async(url,opts)=>{
  apiRequests.push({url,opts});
  const endpoint=new URL(url);
  if (endpoint.origin!=="https://api.icecoast.us") return new Response(null,{status:503});
  const mountain=endpoint.searchParams.get("mountain");
  if (mode==="failure") return new Response(null,{status:429});
  if (mode==="changed" && mountain===olympic) return Response.json({success:false,data:[]});
  const ts=new Date(now).toISOString();
  const base={mountain,last_observed_at:ts,open:true,name:"KT-22",operating_status:"open",metadata:"unused",minutes:14};
  const data=mountain===olympic ? [
    base,
    {...base,operating_status:"closed",open:false,last_observed_at:now-120000},
    {...base,name:"Outdated",last_observed_at:now-900000},
    {...base,name:"From tomorrow",last_observed_at:now+3600000},
    {...base,name:"No clock",last_observed_at:null},
    {...base,name:"Wrong resort",mountain:alpine},
    {...base,name:"Conflicting",open:false},
    {...base,name:"Unknown",operating_status:"unknown"},
    {...base,name:"<script>"},
    {...base,name:"Gold Coast",open:false,operating_status:"on_hold"}
  ] : [
    {...base,name:"Summit Six",open:false,operating_status:mode==="changed"?"closed":"delayed"},
    {...base,name:"Scott",open:false,operating_status:"scheduled"},
    {...base,name:"Roundhouse",open:false,operating_status:null},
    {...base,name:"Unknown",open:null,operating_status:null}
  ];
  return Response.json({success:true,data,meta:{version:"v1"}});
};
try {
  now=Date.parse("2027-01-07T09:00:00-08:00");
  env.ICECOAST_API_KEY=thirdPartyKey;
  env.PALISADES_REPORT_URL="https://adapter.invalid/allowed";
  assert.equal((await get(1)).icecoast,undefined);
  await Promise.all([tick(),tick(),tick()]);
  assert.equal(apiRequests.length,6);
  const keyed=apiRequests.filter(c=>c.opts.headers["X-API-Key"]);
  assert.deepEqual(keyed.map(c=>c.url).sort(),[olympic,alpine].map(id=>
    "https://api.icecoast.us/api/v1/lifts?mountain="+id+"&limit=50").sort());
  for (const {url,opts} of apiRequests) {
    if (url.startsWith("https://api.icecoast.us/")) {
      assert.equal(opts.headers["X-API-Key"],thirdPartyKey);
      assert.equal(opts.headers.Authorization,undefined);
      assert.equal(opts.redirect,"error");
      assert.equal(opts.credentials,"omit");
      assert.equal(opts.method,"GET");
      assert.equal(opts.body,undefined);
    } else assert.equal(JSON.stringify(opts).includes(thirdPartyKey),false);
    assert.equal(url.includes(thirdPartyKey),false);
    for (const secret of tokens) assert.equal(JSON.stringify({url,opts}).includes(secret),false);
  }
  const current=await get(1);
  assert.deepEqual(current.icecoast.sort((a,b)=>a.name.localeCompare(b.name)),[
    {name:"Gold Coast",side:"Palisades",status:"hold",observedAt:now},
    {name:"KT-22",side:"Palisades",status:"open",observedAt:now},
    {name:"Roundhouse",side:"Alpine",status:"closed",observedAt:now},
    {name:"Scott",side:"Alpine",status:"scheduled",observedAt:now},
    {name:"Summit Six",side:"Alpine",status:"delayed",observedAt:now}
  ]);
  for (const secret of [thirdPartyKey,"unused"]) {
    assert.equal(JSON.stringify(existingCache()).includes(secret),false);
    assert.equal(JSON.stringify(current).includes(secret),false);
  }
  assert.equal((await call("GET",1,null,"?date=2027-01-06")).icecoast,undefined);
  assert.equal(apiRequests.length,6);
  now+=300000; mode="changed"; await tick();
  const changed=(await get(2)).icecoast;
  assert.equal(changed.find(x=>x.name==="KT-22").observedAt,now-300000);
  assert.equal(changed.find(x=>x.name==="Summit Six").status,"closed");
  now+=600000; mode="failure"; await tick();
  assert.ok((await get(1)).icecoast.every(x=>x.side==="Alpine"));
  delete env.ICECOAST_API_KEY;
  assert.equal((await get(2)).icecoast,undefined);
  now+=300000; await tick();
  assert.equal(apiRequests.filter(c=>c.opts.headers["X-API-Key"]).length,6);
  env.ICECOAST_API_KEY=thirdPartyKey;
  assert.equal((await get(1)).icecoast,undefined);
  env.ICECOAST_API_KEY="icecoast_pk_"+randomBytes(16).toString("hex");
  now+=300000; await tick();
  assert.equal(apiRequests.filter(c=>c.opts.headers["X-API-Key"]).length,6);
  console.log("PASS: Icecoast migration, licensed requests, duplicate prevention, field filtering, side isolation, expiry and key removal");
} finally {
  globalThis.fetch=realFetch;
  delete env.ICECOAST_API_KEY;
}

// Test the whole Worker path with real SQL and four independent tester keys.
// A queue is evidence of waiting, never evidence of a lift opening.
const geometry=JSON.parse(readFileSync(new URL('../Web/mountain.json',import.meta.url),'utf8'));
assert.deepEqual(liftBounds,Object.fromEntries(geometry.lifts.filter(l=>l.type!=='magic_carpet')
  .map(l=>[l.id,[l.lengthM,Math.round(l.path.at(-1)[2]-l.path[0][2])]])));
now=baseTime;
const wa='l-wa-she-shu', summit='l-summit-six';
const queued=(seconds,extra={})=>({liftId:wa,start:now-seconds*1000,end:now,seconds,partial:false,quality:0.8,...extra});
const ascent=(at,extra={})=>({liftId:wa,boardedAt:at-40000,observedAt:at,queueSec:180,
  durationSec:40,riseM:27,progressM:140,quality:0.88,...extra});
const activity=async (person=4)=>(await get(person)).activity||{};
const countActive=()=>sql.prepare('SELECT count(*) n FROM ski_activity').get().n;
const noVote=body=>call('POST',1,body,'',422);
await call('POST',1,{queue:[]},'',400);
await call('POST',1,{ascents:Array(9).fill(ascent(now))},'',400);
for(const change of [{liftId:'l-nonexistent'},{method:'manual'},{quality:0.64},{quality:'0.8'},
  {partial:true},{start:now-900000},{end:now+10},{lat:39,lng:-120},{seconds:600}]){
  await noVote({queue:queued(300,change)});
}
await noVote({queue:queued(19)});
await noVote({queue:queued(89,{stalled:true})});
await noVote({queue:queued(125,{stalled:"true"})});
await noVote({queue:queued(5401)});
await noVote({queue:queued(300,{start:now-390000,end:now-90000})});
for(const change of [{method:'manual'},{partial:true},{lat:39,lng:-120},{quality:0.74},{liftId:'l-boone'},
  {queueSec:14},{queueSec:5401},{riseM:11},{riseM:450},{progressM:84},{progressM:550},{durationSec:50},
  {liftId:summit,riseM:31,progressM:'160'},{liftId:'l-first-venture',progressM:210},
  {liftId:'l-belmont',riseM:78},{durationSec:29,boardedAt:now-29000},{durationSec:181,boardedAt:now-181000},
  {durationSec:180,boardedAt:now-180000,progressM:180}]) {
  await noVote({ascents:[ascent(now,change)]});
}
await noVote({ascents:[ascent(now+2000),ascent(now-240000)]});
assert.equal(countActive(),0);
{
 const start=now;
 for(const person of [1,2,3,4]) await post(person,{queue:queued(120,{stalled:person<=2})});
 assert.equal((await activity())[wa].queued.stalled,undefined);
 now+=1000;await post(3,{queue:queued(121,{stalled:true})});
 const signal=(await (await view()).json()).activity[wa].queued;
 assert.deepEqual(signal,{n:4,minutes:2,age:0,ttlMs:59000,stalled:true});
 now+=60000;assert.equal((await activity())[wa].queued.stalled,undefined);
 for(const person of [1,2,3,4])await post(person,{queue:null});
 now=start;
}
{
 const start=now;
 for(const i of [1,2,3,4,5])await post(i,{queue:queued(120,{stalled:true})});
 now+=10000;
 await post(2,{queue:queued(130)}); // the first step was too small to classify
 now+=20000;
 for(const i of [1,2,3,4,4])await post(i,{queue:queued(150,{advancing:true})});
 assert.equal((await activity())[wa].restart,undefined);
 await post(5,{queue:queued(150,{advancing:true})});
 assert.deepEqual((await activity())[wa].restart,{n:5,at:now,since:now});
 now+=30000;
 for(const i of [1,2,3,4,5])await post(i,{queue:queued(180,{advancing:true})});
 assert.equal((await activity())[wa].restart.at,now-30000);
 now+=30000;
 assert.equal((await activity())[wa].restart,undefined);
 for(const i of [1,2,3,4,5])await post(i,{queue:null});
 now=start;
}
await post(1,{queue:queued(100)});
await post(2,{queue:queued(179)});
await post(3,{queue:queued(360,{liftId:summit})});
assert.deepEqual(await activity(),{}); // two people plus a different lift
now+=1000;
await post(3,{queue:queued(360)});
await post(3,{queue:queued(360),person:'pretending to be another contributor'});
assert.equal(countActive(),3);
assert.deepEqual(await activity(),{[wa]:{queued:{n:3,minutes:2,age:0,ttlMs:89000}}});
await post(1,{waits:[wait(8)]});
assert.deepEqual(await activity(1),{[wa]:{queued:{n:3,minutes:2,age:0,ttlMs:89000}}});
await post(4,{queue:queued(240)});
now+=7000;
assert.deepEqual(await activity(1),{[wa]:{queued:{n:4,minutes:3,age:7,ttlMs:82000}}});
await post(4,{queue:null});
assert.equal(countActive(),3);
now+=82000; // two oldest observations just reached 90 seconds
assert.deepEqual(await activity(1),{});
assert.equal(countActive(),1);
now+=1000;
assert.deepEqual(await activity(),{});
assert.equal(countActive(),0);

const oldQueue=queued(180,{start:now-225000,end:now-45000});
for(let p=1;p<=3;p++) await post(p,{queue:oldQueue,waits:[wait(4,'manual')]});
assert.equal((await activity(1))[wa].uphill,undefined);
const proofTime=now;
const proof=ascent(proofTime);
await post(1,{ascents:[proof,proof]});
await post(1,{ascents:[proof]});
await post(1,{queue:oldQueue});
await post(1,{queue:null}); // a delayed clear cannot erase an ascent
assert.deepEqual(await activity(),{});
await post(2,{ascents:[ascent(now-1000)]});
await post(3,{ascents:[ascent(now-2000,{liftId:summit})]});
assert.deepEqual(await activity(),{});
now+=1000;
await post(3,{ascents:[ascent(now)]});
assert.equal(countActive(),3);
assert.deepEqual(await activity(),{[wa]:{uphill:{n:3,at:now,since:proofTime-1000}}});
assert.equal((await get(1)).lifts[lift],undefined);
assert.equal((await call('GET',1,null,'?date=2026-12-19')).activity,undefined);
assert.equal((await (await view()).json()).activity,undefined);
assert.deepEqual(sql.prepare('PRAGMA table_info(ski_activity)').all().map(r=>r.name),
  ['day','person','lift','kind','observed','seconds','stalled','resumed','stopped_at']);
for(const row of sql.prepare('SELECT * FROM ski_activity').all()) {
  assert.ok(!tokens.includes(row.person));
  assert.equal(row.kind,'uphill');
  assert.equal(row.seconds,0);
}
await call('DELETE',2);
assert.equal(countActive(),2);
assert.deepEqual(await activity(),{});
await post(4,{ascents:[ascent(now)]});
assert.deepEqual(await activity(),{[wa]:{uphill:{n:3,at:now,since:proofTime}}});
now=proofTime+239999;
await post(1,{ascents:[proof]}); // late replay must not extend original time
assert.equal((await activity())[wa].uphill.n,3);
now+=1;
assert.deepEqual(await activity(),{});
assert.equal(countActive(),2);
now+=1000;
await get();
assert.equal(countActive(),0);
await post(1,{queue:queued(120)});
now+=86400000;
await get();
assert.equal(countActive(),0);
console.log('PASS: GPS activity validation, three distinct riders, lift isolation, partial waits, lower bounds, clear, replay, deletion, expiry, rollover and geometry limits');

// Synthetic Snowy Roads and Liftie responses. No live request is issued.
now=Date.parse("2027-01-08T09:00:00-08:00");
const providerURLs=[];
delete env.PALISADES_REPORT_URL;
delete env.PALISADES_REPORT_TOKEN;
const primaryURL="https://snowyroads.app/api/v2/resort?destination=palisades";
let sourceMode="unavailable";
globalThis.fetch=async(url,opts)=>{
  providerURLs.push(url);
  if (url!==primaryURL) {
    if (!/^https:\/\/liftie\.info\/api\/resort\/(alpine|palisades)$/.test(url)) throw Error("unexpected provider");
    const name=url.endsWith('/alpine')?"Summit Express":"Wa She Shu";
    return Response.json({lifts:{timestamp:now,status:{[name]:"open"}}});
  }
  if (opts.headers.Authorization || opts.headers["X-API-Key"] || opts.credentials!=="omit") throw Error("credentials must remain private");
  if (sourceMode==="unavailable") return new Response(null,{status:503});
  if (sourceMode==="empty") return Response.json({resorts:{}});
  const time=new Date(now-(sourceMode==="old"?900000:sourceMode==="older"?600000:60000)).toISOString();
  const freshness={state:"live",sourceStale:sourceMode==="stale",lastSuccessAt:time};
  const MountainAreas=[
    {Name:"Palisades Peak",Lifts:[
      {Id:595,Status:sourceMode==="older"?"Open":"Windy Conditions",WaitTime:0},
      {Id:589,Status:"Closed"},{Id:-1,Status:"Open"}],Trails:[]},
    {Name:"Summit Peak",Lifts:[
      {Id:988,Status:"On Hold"},{Id:990,Status:"Open To Mid Station Only"},
      {Id:996,Status:"Open"},{Id:989,Status:"Unrecognized"}],Trails:[]}
  ];
  return Response.json({resorts:{palisades:{destinationKey:"palisades",lifts:{freshness},
    mtnPowderFetchedAt:time,mtnPowder:{MountainAreas,Report:"other content"}}}});
};
try {
  await Promise.all([tick(),tick(),tick()]);
  assert.equal(providerURLs.length,3);
  assert.equal((await get()).alpine.lifts.status["Summit Express"],"open");
  const backupNames=["https://liftie.info/api/resort/alpine","https://liftie.info/api/resort/palisades"];
  assert.deepEqual(providerURLs.slice(1).sort(),backupNames);
  now+=300000;
  sourceMode="fresh";
  await Promise.all([tick(),tick(),tick()]);
  assert.deepEqual(providerURLs.slice(3),[primaryURL]);
  const expected=[
    [wa,"wind"],["l-kt-22","closed"],[summit,"hold"],["l-treeline-cirque","partial"],
    ["l-roundhouse","open"],["l-alpine-bowl","unknown"]
  ].map(([id,status])=>({id,status,observedAt:now-60000}));
  const active=await get();
  assert.deepEqual(active.snowyLifts,expected);
  assert.equal(active.palisades,undefined);
  assert.equal(active.alpine,undefined);
  const cache=JSON.parse(existingCache().find(r=>r.provider==="snowy").payload);
  assert.deepEqual(cache,expected);
  assert.equal((await call('GET',1,null,'?date=2027-01-07')).snowyLifts,undefined);
  assert.equal(providerURLs.length,4);

  // An older successful response may not move a lift back to an old status.
  now+=300000;
  sourceMode="older";
  await tick();
  assert.deepEqual((await get()).snowyLifts,expected);
  assert.equal(providerURLs.length,5);
  now+=300000;
  sourceMode="stale";
  await tick();
  assert.equal(providerURLs.length,8);
  assert.deepEqual((await get()).snowyLifts,expected);
  assert.equal((await get()).alpine,undefined);
  now+=300000;
  sourceMode="old";
  await tick();
  assert.equal(providerURLs.length,11);
  const backup=await get();
  assert.equal(backup.snowyLifts,undefined);
  assert.equal(backup.alpine.lifts.timestamp,now);
  assert.equal(backup.palisades.lifts.timestamp,now);
  now+=300000;
  sourceMode="empty";
  await tick();
  assert.equal(providerURLs.length,14);
  assert.equal((await get()).snowyLifts,undefined);
  console.log("PASS: Snowy Roads migration and slot claims, Alpine and Wa She Shu, fresh IDs, partial and wind states, fallback precedence, old reports and timestamp expiry");
} finally {
  globalThis.fetch=realFetch;
}

// Isolate the simulated Apple endpoint from the board test clock and network.
const {execFileSync}=await import('node:child_process');
const {fileURLToPath}=await import('node:url');
execFileSync(process.execPath,[fileURLToPath(new URL('./push-test.mjs',import.meta.url))],{stdio:'inherit'});
