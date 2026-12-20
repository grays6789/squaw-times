const assert = require('node:assert/strict');
global.window = global;
require('../Web/engine.js');
require('../Web/sample.js');
const mountain = require('../Web/mountain.json');
const test = require('node:test');
const start = Date.parse('2026-12-13T10:59:45-08:00');
const origin = [-120.2587, 39.1805];
const pos = (x,y,z=2200)=>[origin[0]+x/86200, origin[1]+y/111195, z];
const f = { lifts:[{id:'lift',name:'Base',path:[pos(0,0),pos(0,600,2400)]}],trails:[{id:'trail',name:'Ridge',path:[pos(80,600,2400),pos(80,0)]}] };
function ride({line=120,pause=0,up=true,follow=false,speed=true,step=2}={}) {
  const arr=[];
  const add = (x,y,z,s)=>{const [lng,lat]=pos(x,y);arr.push({lng,lat,alt:z,t:start+arr.length*step*1000,accuracy:4,speed:speed?s:null})};
  for(let t=0;t<=30;t+=step)add(0,(t-30)*5-(line?38:0),2225-t/30*25,5);
  for(let t=step;t<=line;t+=step)add(0,(t/line-1)*38,2200,38/line);
  if(!up)return arr;
  for(let t=step;t<=150;t+=step){add(0,t*4,2200+t/150*200,4);if(t===60)for(let j=step;j<=pause;j+=step)add(0,t*4,2200+t/150*200,0)}
  if(follow){
    for(let t=step;t<=10;t+=step)add(8*t,600,2400,8);
    for(let t=step;t<=60;t+=step)add(80,600-t*10,2400-t/60*200,10);
  }
  return arr;
}
test('full map, streaming and restored records match',()=>{
  const points=samplePoints(mountain);
  const batch=new SkiEngine(mountain,points).summary();
  const e=new SkiEngine(mountain);
  for(const p of points){e.add(p);e.summary()}
  assert.deepEqual(e.summary(),batch);
  assert.deepEqual(batch.waits.map(w=>w.seconds),[660,360,480,300,420,240,840]);
  assert.ok(batch.waits.every(w=>w.accepted));
  assert.equal(batch.runs.length,7);
  assert.equal(batch.segments.filter(s=>s.type==='lift').length,7);
  assert.equal(batch.rejected,0);
  assert.ok(batch.verticalM>2000 && batch.verticalM<2500);
  assert.ok(batch.maxMph>20 && batch.maxMph<30);
  assert.equal(batch.elapsedSec,batch.skiSec+batch.liftSec+batch.waitSec+batch.restSec);
  assert.ok(batch.hits.length>80);
  assert.ok(batch.hits.some(h=>h.trailId==='t-mountain-run'));
  assert.equal(batch.hits.length,new Set(batch.hits.map(h=>JSON.stringify(h))).size);
});
test('queue duration excludes midride stop and actual skiing',()=>{
  for (const speed of [true,false]) for (const step of [1,2,5]) {
    const out=new SkiEngine(f,ride({pause:90,follow:true,speed,step})).summary();
    assert.equal(out.waits.length,1);
    assert.equal(out.waits[0].seconds,120);
    assert.equal(out.waits[0].accepted,true);
    assert.equal(out.waitSec,120);
    assert.ok(Math.abs(out.liftSec-240)<=step*2);
    assert.equal(out.runs.length,2);
    assert.deepEqual(out.runs[1].trailIds,['trail']);
  }
});
test('walk-on zero counts and abandoned line does not',()=>{
  assert.equal(new SkiEngine(f,ride({line:0})).summary().waits[0].seconds,0);
  assert.equal(new SkiEngine(f,ride({up:false})).summary().waits.length,0);
  const partial=new SkiEngine(f,ride().slice(22)).summary().waits[0];
  assert.equal(partial.partial,true);
  assert.equal(partial.accepted,false);
});
test('pause and signal gaps exclude missing time and movement',()=>{
  const e=new SkiEngine(f);
  const a=ride();
  for(const p of a.slice(0,6))e.add(p);
  e.pause();e.add(a[25]);e.add(a[26]);e.add(a[125]);e.add(a[126]);
  const out=e.summary();
  assert.equal(out.elapsedSec,14);
  assert.equal(out.points.filter(p=>p.break).length,2);
  assert.equal(out.waits.length,0);
  assert.ok(out.distanceM<100);
  assert.deepEqual(out,new SkiEngine(f,out.points).summary());
  assert.equal((SkiEngine.toGPX(out.points).match(/<trkseg>/g)||[]).length,3);
});
test('bad fixes are rejected and a location event with zero altitude works',()=>{
  const e=new SkiEngine(f);
  const p={timestamp:start,coords:{longitude:origin[0],latitude:origin[1],altitude:0,accuracy:3,speed:null}};
  assert.equal(e.add(p).alt,0);
  assert.equal(e.add(p),null);
  assert.equal(e.add({...p,timestamp:start+1000,coords:{...p.coords,longitude:151}}),null);
  assert.equal(e.add({...p,timestamp:start+1000,coords:{...p.coords,accuracy:500}}),null);
  assert.equal(e.summary().rejected,3);
});
test('Tahoe seasonal clock, hourly split and consistent grid keys',()=>{
  assert.deepEqual(SkiEngine.clock(start),{date:'2026-12-13',hour:10});
  assert.equal(SkiEngine.clock(Date.parse('2026-07-14T17:00:00Z')).hour,10);
  const c=SkiEngine.cell(...origin);
  assert.equal(SkiEngine.cell(...SkiEngine.center(c)),c);
  const points=Array.from({length:31},(_,i)=>{const [lng,lat]=pos(80,590-i*9);return {lng,lat,t:start+1000*i,speed:9,alt:2400-i*3}});
  const out=new SkiEngine(f,points).summary();
  assert.deepEqual(out.hits.filter(x=>x.trailId==='trail').map(x=>x.hour),[10,11]);
});
test('a stationary GPS trace with 7m noise cannot produce a run',()=>{
  let rng=56;
  const r=()=> ((rng=rng*48271%2147483647)/2147483647-.5)*17;
  const pts=Array.from({length:300},(_,i)=>{const [lng,lat]=pos(40+r(),200+r());return {lng,lat,t:start+1000*i,alt:2200+r(),accuracy:7}});
  const out=new SkiEngine(f,pts).summary();
  assert.equal(out.runs.length,0);
  assert.equal(out.waits.length,0);
  assert.equal(out.hits.length,0);
});
test('reverse gondola trips are private rides, never a second ski run or wait',()=>{
  const m={lifts:[{...f.lifts[0],type:'gondola'}],trails:[]};
  const pts=Array.from({length:61},(_,i)=>{const [lng,lat]=pos(0,600-i*10);return {lng,lat,t:start+2000*i,speed:5,alt:2400-i*(200/60)}});
  const out=new SkiEngine(m,pts).summary();
  assert.equal(out.runs.length,0);
  assert.equal(out.waitSec,0);
  assert.equal(out.liftSec,120);
  assert.equal(out.hits.length,0);
});
