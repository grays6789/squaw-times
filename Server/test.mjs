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
