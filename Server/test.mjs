import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import worker from './worker.mjs'
import ids from './ids.mjs'
Object.defineProperty(globalThis.crypto.subtle,'timingSafeEqual',{value:timingSafeEqual})
const tokens=Array.from({length:4},()=>randomBytes(32).toString('hex'))
import assert from 'node:assert/strict'

const sql = new DatabaseSync(':memory:')
sql.exec(readFileSync(new URL('./migrations/0001_ski.sql',import.meta.url),'utf8'))
sql.exec(readFileSync(new URL('./migrations/0002_status.sql',import.meta.url),'utf8'))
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
const wait=(minutes,type="gps",extra={})=>({liftId:lift,method:type,quality:1,lane:'regular',end:now-60000,seconds:minutes*60,...extra})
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

assert.deepEqual(await get(),{date:day,counts:{},lifts:{},unlocked:false})
await call('POST',null,{hits:[hit(10)]},'',401)
await call('POST','a',{hits:[hit(10)]},'',403,{origin:'https://bad.test'})
await call('POST','a',{hits:[hit(16),hit(-1),hit(7,'__proto__')], waits:[wait(2,'gps',{quality:0.5}),wait(4,'gps',{partial:true})]},'',422)
await call('POST','a',{hits:Array(3001).fill(hit(10))},'',400)
await call('GET','a',null,'?date=2026-02-30',400)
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
  if(p<3) assert.deepEqual(await get(p),{date:day,counts:{},lifts:{},unlocked:true})
}
let board=await get(1)
assert.deepEqual(board.counts.all,{total:3,hours:{11:3,12:3}})
assert.deepEqual(board.counts[trail],{total:3,hours:{11:3,12:3}})
assert.deepEqual(board.counts[cell],{total:3,hours:{12:3}})
assert.equal(board.lifts[lift].n,3)
assert.equal(board.lifts[lift].minutes,10)
assert.equal(board.lifts[lift].age,1)
assert.equal(board.lifts[lift].lanes.regular.minutes,10)
assert.equal((await get(4)).lifts[lift].minutes,null)
assert.equal((await get()).lifts[lift].band,'10–19 min')
assert.equal((await get()).lifts[lift].lanes.regular.minutes,null)
for (let p=1;p<=3;p++) await post(p,{waits:[wait(2,'manual')]})
assert.equal((await get(1)).lifts[lift].manual.minutes,2)
assert.equal((await get(1)).lifts[lift].minutes,10)
await post(3,{waits:[wait(8,'gps',{lane:'single',end:now})]})
assert.equal((await get(3)).lifts[lift].minutes,8)
assert.deepEqual((await get(1)).lifts[lift].lanes,{})
await call('DELETE',3)
assert.deepEqual(await get(3),{date:day,counts:{},lifts:{},unlocked:false})
await post(3,{hits:[hit(12),tile(12)],waits:[wait(12,'manual')]})
assert.equal((await get(2)).lifts[lift].minutes,null)
assert.equal((await get(2)).lifts[lift].manual.minutes,2)
now+=6*60*1000
assert.deepEqual((await get(1)).lifts,{})
now+=24*3600000
assert.deepEqual(await get(1),{date:'2026-12-21',counts:{},lifts:{},unlocked:false})
const previous=await call('GET',1,null,'?date='+day)
assert.deepEqual(previous.counts.all,{total:3,hours:{12:3}})
assert.deepEqual(previous.counts[trail],{total:3,hours:{12:3}})
assert.deepEqual(previous.lifts,{})
for (const table of ['ski_visits','ski_waits']) assert.equal(sql.prepare('select count(*) as n from '+table).get().n,0)
assert.equal(sql.prepare('select count(*) as n from ski_totals').get().n,3)
console.log('PASS: preflight, bearer auth, no cookie or identity fallback, origin, date, quality, idempotence, hourly and daily distinct totals, privacy, unlock, stale, rotating day aggregate, lane, manual, deletion')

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
  assert.equal(calls.length,3);
  assert.equal(new Set(calls.map(c=>c.url)).size,3);
  for (const {url,opts} of calls){
    assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');
    assert.equal(opts.redirect,'error');assert.equal(opts.body,undefined);
    assert.ok(opts.headers['User-Agent'].startsWith('SquawTimes'));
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
  assert.equal(calls.length,3);
  now+=5*60000;
  providerFailure=true;
  await tick();await tick();
  assert.equal(calls.length,6);
  live=await get(2);
  assert.equal(live.palisades.lifts.timestamp,am);
  assert.equal(live.palisadesReport[0].observedAt,am);
  now+=5*60000;
  providerFailure=false;testCase='malformed';
  await tick();assert.equal(calls.length,9);
  assert.equal((await get(2)).alpine.lifts.timestamp,am);
  now+=5*60000;
  await tick();assert.equal(calls.length,12);
  live=await get(2);
  assert.equal(live.palisadesReport,undefined);assert.equal(live.palisades,undefined);assert.equal(live.alpine,undefined);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ski_status_feed WHERE payload IS NOT NULL').get().n,3);
  now+=5*60000;
  await tick(am);assert.equal(calls.length,12);
  testCase='fresh';await tick();assert.equal(calls.length,15);
  assert.equal((await get(1)).palisades.lifts.timestamp,now);
  delete env.PALISADES_REPORT_URL;
  assert.equal((await get(1)).palisadesReport,undefined);
  now=Date.parse('2026-12-20T15:55:00-08:00');await tick();
  assert.equal(calls.length,17);
  now=Date.parse('2026-12-20T16:05:00-08:00');await tick();
  assert.equal(calls.length,17);assert.equal((await get(1)).palisades,undefined);
  now=Date.parse('2027-01-06T05:55:00-08:00');await tick();assert.equal(calls.length,17);
  now+=5*60000;await tick();assert.equal(calls.length,19);
  assert.equal((await get(1)).palisades.lifts.timestamp,now);
  now=Date.parse('2027-07-15T10:00:00-07:00');await tick();assert.equal(calls.length,19);
  console.log('PASS: five-minute Pacific schedule, pre-opening, deduplication, source isolation, independent checks, failure recovery, expiry, historical requests and closed season');
}finally{globalThis.fetch=realFetch;}

// Upgrade a populated, pre-Icecoast installation to prove the slot claims and
// payloads survive. No status provider is contacted by this test.
const existingCache=()=>sql.prepare("SELECT * FROM ski_status_feed ORDER BY provider").all();
const beforeUpgrade=existingCache();
sql.exec(readFileSync(new URL('./migrations/0003_icecoast.sql',import.meta.url),'utf8'));
assert.deepEqual(existingCache(),beforeUpgrade);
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
  assert.equal(apiRequests.length,5);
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
  assert.equal(apiRequests.length,5);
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
