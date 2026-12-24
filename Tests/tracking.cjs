const assert = require('node:assert/strict');
global.window = global;
require('../Web/engine.js');
require('../Web/day-preview.js');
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
    // The glide into the line is not a run. The descent after the ride is.
    assert.equal(out.runs.length,1);
    assert.deepEqual(out.runs[0].trailIds,['trail']);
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
  e.pause();e.add(a[25]);e.add(a[26]);e.pause();e.add(a[125]);e.add(a[126]);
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
  assert.deepEqual(out.hits.filter(x=>x.trailId==='trail').map(x=>x.hour),[10]);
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

test('live queue is provisional, expires on departure or pause, and never counts as an ascent',()=>{
  const pts=ride({up:false}), e=new SkiEngine(f,pts);
  const before=e.summary();
  assert.equal(before.queue.liftId,'lift');
  assert.equal(before.queue.partial,false);
  assert.equal(before.queue.seconds,120);
  assert.deepEqual(before.waits,[]);
  assert.deepEqual(before.ascents,[]);
  e.add({...pts.at(-1),speed:5,t:pts.at(-1).t+2000,lng:pos(10,0)[0]});
  assert.equal(e.summary().queue,null);
  const paused=new SkiEngine(f,pts);
  assert.ok(paused.summary().queue);
  paused.pause();
  assert.equal(paused.summary().queue,null);
  const stationary=pts.map(p=>({...p,lat:origin[1],speed:0}));
  const standing=new SkiEngine(f,stationary).summary().queue;
  assert.equal(standing.liftId,'lift');
  assert.equal(standing.personal,true,'standing alone is shown to the skier, never shared');
  const away=stationary.map(p=>({...p,lat:pos(0,-75)[1]}));
  assert.equal(new SkiEngine(f,away).summary().queue,null);
});

test('uphill evidence arrives once, after sustained movement from a measured queue',()=>{
  const e=new SkiEngine(f);
  const pts=ride({pause:90});
  const boarding=start+150000;
  for(const p of pts) {
    e.add(p);
    if(p.t<boarding+30000)assert.equal(e.summary().ascents.length,0);
  }
  const q=e.summary();
  assert.equal(q.queue,null);
  assert.equal(q.ascents.length,1);
  const [a]=q.ascents;
  assert.equal(a.liftId,'lift');
  assert.equal(a.boardedAt,boarding);
  assert.equal(a.queueSec,120);
  assert.ok(a.riseM>=12 && a.progressM>=85 && a.quality>=.75);
  assert.equal(q.waits[0].verified,true);
  assert.deepEqual(q,new SkiEngine(f,pts).summary());
});

test('incomplete waits, walk-ons, missing altitude, jumps, bad precision and flat trips cannot announce a lift',()=>{
  const points=ride();
  const traces=[
    points.slice(29),ride({line:0}),
    points.map(p=>({...p,alt:null})),
    points.map(p=>({...p,alt:2200})),
    points.map((p,i)=>({...p,alt:i===92?2290:2200})),
    points.map(p=>({...p,accuracy:35})),
    points.map(p=>({...p,speed:p.t>start+150000?0:p.speed})),
    points.map((p,i)=>({...p,break:i===80})),
    points.map((p,i)=>({...p,alt:2200-i*.5}))
  ];
  for(const trace of traces)assert.deepEqual(new SkiEngine(f,trace).summary().ascents,[]);
});

test('indistinguishable lift terminals and parallel paths stay ambiguous',()=>{
  const near={...f.lifts[0],id:'other',path:[pos(4,0),pos(4,600,2400)]};
  const overlapping={lifts:[...f.lifts,near],trails:[]};
  assert.equal(new SkiEngine(overlapping,ride({up:false})).summary().queue,null);
  assert.deepEqual(new SkiEngine(overlapping,ride()).summary().ascents,[]);
});

test('synthetic traces follow the actual Wa She Shu and Alpine station paths',()=>{
  for(const id of ['l-wa-she-shu','l-summit-six','l-roundhouse','l-alpine-bowl','l-treeline-cirque']){
    const {path}=mountain.lifts.find(l=>l.id===id);
    const [x,y,z]=path[0], pts=[];
    let meters=0;
    const stations=path.map(([a,b,c],i)=>{
      if(i)meters+=Math.hypot((a-path[i-1][0])*86200,(b-path[i-1][1])*111195);
      return {a,b,c,meters};
    });
    for(const p of ride()) {
      const d=(p.lat-origin[1])*111195;
      if(d<0)pts.push({...p,lng:x,lat:y-d/111195,alt:z});
      else {
        const j=stations.findIndex((s,i)=>i>0&&s.meters>=d);
        if(j<0)break;
        const a=stations[j-1],b=stations[j],mix=(key)=>a[key]+(b[key]-a[key])*(d-a.meters)/(b.meters-a.meters);
        pts.push({...p,lng:mix('a'),lat:mix('b'),alt:mix('c')});
      }
    }
    const result=new SkiEngine(mountain,pts).summary();
    assert.deepEqual(result.ascents.map(a=>a.liftId),[id],id);
    assert.equal(result.ascents[0].queueSec,120);
  }
});

test('a standing start counts in full, and a long one stays off the shared board',()=>{
  for (const speed of [true,false]) for(const step of [1,2,5]) for(const hold of [30,180,1800]){
    const p=ride({speed,step}), j=30/step, at=p[j], e=new SkiEngine(f,p.slice(0,j+1));
    for(let t=step;t<=hold;t+=step){
      e.add({...at,speed:speed?0:null,t:at.t+t*1000,lng:at.lng+Math.sin(t)*2/86200});
    }
    if(hold>=180)assert.equal(e.summary().queue.liftId,'lift');
    if(hold===1800)assert.equal(e.summary().queue.personal,true);
    for (const fix of p.slice(j+1)) e.add({...fix,t:fix.t+hold*1000});
    const q=e.summary();
    assert.equal(q.waits.length,1);
    assert.ok(Math.abs(q.waits[0].seconds-hold-120)<=10,q.waits[0].seconds+' '+hold);
    assert.equal(q.waits[0].verified,true);
    assert.equal(q.waits[0].personal,hold===1800);
    assert.equal(q.waitSec,q.waits[0].seconds);
    assert.deepEqual(q,new SkiEngine(f,e.points).summary());
  }
});
test('lunch away from the loader is not part of the line',()=>{
  const p=ride(),e=new SkiEngine(f),lunch=pos(0,-110);
  for(let t=0;t<2400;t+=5)e.add({lng:lunch[0],lat:lunch[1],alt:2200,accuracy:5,speed:0,t:start+t*1000});
  let t=2400;
  for(let y=-110;y<-38;y+=2.4,t+=2){const [lng,lat]=pos(0,y);e.add({lng,lat,alt:2200,accuracy:5,speed:1.2,t:start+t*1000})}
  for(const fix of p.slice(16))e.add({...fix,t:fix.t-p[16].t+start+t*1000});
  const [w]=e.summary().waits;
  // The walk over from lunch is not waiting either, only the two minutes in line.
  assert.ok(w.accepted && w.seconds>=115 && w.seconds<=125,String(w.seconds));
});
// Walk up at a steady pace, wait in a line that starts `corral` metres out and
// moves in bursts, then ride.
function arrival({from,speed,line,corral=30,noise=0,burst=5}){
  const pts=[];let t=0,seed=9,ex=0,ey=0;
  const rnd=()=>(seed=seed*48271%2147483647)/2147483647-.5;
  const add=(y,z,v)=>{ex=ex*.9+rnd()*noise;ey=ey*.9+rnd()*noise;const [lng,lat]=pos(ex,y+ey);pts.push({lng,lat,alt:z,accuracy:6,speed:v,t:start+t++*1000})};
  for(let y=-from;y<-corral;y+=speed)add(y,2200,speed);
  let y=-corral;const step=corral/Math.ceil(line/20)/burst;
  for(let i=0;i<line;i++){const moving=i%20<burst;if(moving)y=Math.min(0,y+step);add(y,2200,moving?step:0)}
  for(y=0;y<=600;y+=4)add(y,2200+y/3,4);
  return pts;
}
test('walking up slowly is not waiting, however far away it began',()=>{
  for(const from of [80,130,250])for(const speed of [1,1.4,2,3.5])for(const noise of [0,2]){
    const label=JSON.stringify({from,speed,noise}),pts=arrival({from,speed,line:420,noise});
    // Arriving on skis first must not hide the walk that follows.
    const glide=[];for(let y=-from-300,i=0;y<-from;y+=8,i++){const [lng,lat]=pos(0,y);glide.push({lng,lat,alt:2200,accuracy:6,speed:8,t:start-40000+i*1000})}
    for(const track of [pts,[...glide,...pts]]){
      const e=new SkiEngine(f);for(const p of track)e.add(p);
      const [w]=e.summary().waits;
      assert.ok(w.accepted&&!w.partial&&!w.personal,label);
      assert.ok(Math.abs(w.seconds-420)<=15,label+' '+w.seconds);
      assert.deepEqual(e.summary(),new SkiEngine(f,e.points).summary(),label);
    }
  }
});
test('walking straight onto a lift is a walk-on, and a long line keeps its full time',()=>{
  const walkOn=new SkiEngine(f,arrival({from:250,speed:1.4,line:0,corral:1})).summary().waits;
  assert.ok(walkOn.length===1&&walkOn[0].accepted&&walkOn[0].seconds<=10,JSON.stringify(walkOn));
  // Moving up ten metres at a time from 120 m away is still a line.
  const long=new SkiEngine(f,arrival({from:250,speed:3.5,line:240,corral:120,burst:8})).summary().waits;
  assert.ok(Math.abs(long[0].seconds-240)<=15,JSON.stringify(long));
});
test('waiting for Big Blue to open is timed as its line',()=>{
  const [x,y,z]=mountain.lifts.find(l=>l.id==='l-big-blue-express').path[0],e=new SkiEngine(mountain);
  for(let i=0;i<900;i++)e.add({lng:x+(15+2*Math.sin(i))/86200,lat:y-(20+2*Math.cos(i*.7))/111195,alt:z,accuracy:6,speed:i%9?0:.2,t:start+i*2000});
  const q=e.summary();
  assert.equal(q.queue.liftId,'l-big-blue-express');
  assert.ok(q.queue.seconds>1700);
  assert.equal(q.queue.personal,true);
});
// The Funitel cable passes 15 m from the Wa She Shu loader.
function funitelPath(speed,rises,hold){
  const path=mountain.lifts.find(l=>l.id==='l-gold-coast-funitel').path,points=[];
  const shu=mountain.lifts.find(l=>l.id==='l-wa-she-shu').path[0];
  const stop=rises?198:Math.hypot((shu[0]-path[0][0])*86200,(shu[1]-path[0][1])*111195);
  let t=0;const add=(lng,lat,alt,v)=>{points.push({lng,lat,alt,speed:v,accuracy:6,t:start+t*1000});t+=2};
  const at=d=>{
    if(!rises)return [path[0][0]+(shu[0]-path[0][0])*d/stop,path[0][1]+(shu[1]-path[0][1])*d/stop,1899];
    let from=0;
    for(let j=1;j<path.length;j++){
      const a=path[j-1],b=path[j],len=Math.hypot((b[0]-a[0])*86200,(b[1]-a[1])*111195);
      if(d<=from+len)return a.map((v,k)=>v+(b[k]-v)*(d-from)/len);
      from+=len;
    }
  };
  for(let i=0;i<30;i++)add(path[0][0],path[0][1],1899,0);
  for(let d=0;d<=stop;d+=speed*2)add(...at(d),speed);
  const last=points.at(-1);
  for(let i=0;i<hold;i+=2)add(last.lng,last.lat,last.alt,0);
  if(rises)for(let d=stop;d<=900;d+=speed*2)add(...at(d),speed);
  return points;
}
test('reaching and standing at Wa She Shu is its line, never a stopped Funitel ride',()=>{
  for(const speed of [1.4,2,3,5,8])for(const alt of [true,false]){
    const pts=funitelPath(speed,false,240).map(p=>alt?p:{...p,alt:null}),e=new SkiEngine(mountain);
    for(const p of pts){e.add(p);e.summary()}
    const q=e.summary(),label=speed+' '+alt;
    assert.notEqual(q.state,'lift',label);
    assert.equal(q.liftSec,0,label);
    assert.deepEqual(q.waits,[],label);
    assert.equal(q.queue?.liftId,'l-wa-she-shu',label);
    assert.deepEqual(q,new SkiEngine(mountain,pts).summary());
  }
});
test('forty minutes at a closed Wa She Shu, then riding it, is one Wa She Shu wait',()=>{
  const {path}=mountain.lifts.find(l=>l.id==='l-wa-she-shu');
  for(const speed of [1.4,3,8]){
    const pts=funitelPath(speed,false,2400),e=new SkiEngine(mountain);
    for(const p of pts)e.add(p);
    assert.equal(e.summary().queue.liftId,'l-wa-she-shu');
    assert.ok(e.summary().queue.seconds>=2390);
    let t=pts.at(-1).t,from=0;
    for(let j=1;from<900;j++){
      const a=path[j-1],b=path[j],len=Math.hypot((b[0]-a[0])*86200,(b[1]-a[1])*111195);
      for(let d=0;d<len;d+=10){const [lng,lat,alt]=a.map((v,k)=>v+(b[k]-v)*d/len);e.add({lng,lat,alt,speed:5,accuracy:6,t:t+=2000})}
      from+=len;
    }
    const q=e.summary();
    assert.deepEqual(q.waits.map(w=>w.liftId),['l-wa-she-shu']);
    assert.ok(q.waits[0].seconds>=2390 && q.waits[0].personal);
    assert.deepEqual([...new Set(q.segments.filter(s=>s.type==='lift').map(s=>s.liftId))],['l-wa-she-shu']);
  }
});
test('a Funitel cabin that stops above Wa She Shu is still one ride',()=>{
  const q=new SkiEngine(mountain,funitelPath(5,true,120)).summary();
  assert.equal(q.state,'lift');
  assert.deepEqual(q.segments.filter(s=>s.type==='lift').map(s=>s.liftId),['l-gold-coast-funitel']);
  assert.ok(q.liftSec>=290,String(q.liftSec));
});
test('a stop after joining a moving line still counts in full',()=>{
  for(const speed of [true,false]){
    const p=ride({speed}),at=p[45],e=new SkiEngine(f,p.slice(0,46));
    for(let t=2;t<=180;t+=2)e.add({...at,speed:speed?0:null,t:at.t+t*1000});
    for(const fix of p.slice(46))e.add({...fix,t:fix.t+180000});
    const q=e.summary();
    assert.equal(q.waits[0].verified,true);
    assert.equal(q.waits[0].seconds,300);
    assert.equal(q.waitSec,300);
  }
});

test('a stop after progress warns while waiting and remains in the boarded time',()=>{
 for(const speed of [true,false]){
  const p=ride({speed}), at=p[45], e=new SkiEngine(f,p.slice(0,46));
  for(let j=1;j<=40;j++)e.add({...at,t:at.t+j*2000,speed:speed?0:null});
  assert.equal(e.summary().queue.stalled,true);
  assert.equal(e.summary().queue.advancing,false);
  assert.equal(e.summary().waits.length,0);
  for(const pt of p.slice(46,76))e.add({...pt,t:pt.t+80000});
  assert.equal(e.summary().queue.stalled,false);
  assert.equal(e.summary().queue.advancing,true);
  for(const pt of p.slice(76))e.add({...pt,t:pt.t+80000});
  assert.equal(e.summary().waits[0].seconds,200);
 }
 const p=ride(), e=new SkiEngine(f,p.slice(0,46));
 for(const sec of [2,4,6,8,10,22,36,48,60,70])e.add({...p[45],t:p[45].t+sec*1000,speed:0});
 assert.ok(!e.summary().queue?.stalled);
});

// Replay each approach at 8 m/s with irregular position error and 1–5 s samples.
function trailTrack(coords,step,offset,phase){
 const points=[];let d=0;
 for(let j=1;j<coords.length;j++){
  const a=coords[j-1],b=coords[j],len=Math.hypot((b[0]-a[0])*86200,(b[1]-a[1])*111195);
  while(d<len){
   let i=points.length,[lng,lat,alt]=a.map((v,k)=>v+(b[k]-v)*d/len);
   points.push({lng:lng+offset*Math.sin(i*.68+phase)/86200,lat:lat+offset*Math.cos(i*.51+phase)/111195,alt,t:start+i*step*1000,speed:8,accuracy:8});d+=8*step;
  }d-=len;
 }return points;
}

test('Easy Slider and Mountain Run only count together on a connected descent',()=>{
 const easy='t-easy-slider',mr='t-mountain-run';
 const path=id=>mountain.trails.find(r=>r.id===id).path;
 const end=path(easy).at(-1);
 const junction=path(mr).findIndex(p=>p[0]===end[0]&&p[1]===end[1]);
 assert.ok(junction>0);
 const routes=[
  [path(easy),[easy]],
  [path(mr),[mr]],
  [[...path(easy),...path(mr).slice(junction+1)],[easy,mr]]
 ];
 for(const [coords,expected] of routes){
  for(const step of [1,2,3,4,5])for(const offset of [0,5,10,15])for(const phase of [0,1,2,3,4,5]){
   const q=new SkiEngine(mountain,trailTrack(coords,step,offset,phase)).summary();
   const ids=q.hits.map(h=>h.trailId).filter(id=>id===easy||id===mr);
   assert.deepEqual(ids,expected,JSON.stringify({step,offset,phase,expected}));
   assert.equal(q.runs[0].primaryTrailId,expected.at(-1));
  }
 }
});

// Ski a mapped run while staying a fixed distance to one side of its line.
function beside(path,offset){
 const P=path.map(([a,b,c])=>[(a+120.4)*86200,(b-39.1)*111195,c]),out=[];
 for(let j=1;j<P.length;j++){
  const a=P[j-1],b=P[j],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
  for(let d=0;d<len;d+=8){
   const [x,y,alt]=a.map((v,k)=>v+(b[k]-v)*d/len),ux=(b[0]-a[0])/len,uy=(b[1]-a[1])/len;
   out.push({lng:(x-uy*offset)/86200-120.4,lat:(y+ux*offset)/111195+39.1,alt,speed:8,accuracy:6,t:start+out.length*1000});
  }
 }
 return out;
}
test('skiing the side of a face counts for its run, far away does not',()=>{
 const hits=(offset,alt=0)=>new SkiEngine(f,beside(f.trails[0].path,offset).map(p=>({...p,alt:p.alt+alt}))).summary().hits.filter(h=>h.trailId).length;
 for(const offset of [0,35,-60,80])assert.equal(hits(offset),1,String(offset));
 assert.equal(hits(120),0);
 assert.equal(hits(70,90),0,'a run at another height is not the one being skied');
 for(const offset of [0,60]){
  let named=0,total=0;
  for(const t of mountain.trails.filter(t=>t.lengthM>=200)){
   total++;if(new SkiEngine(mountain,beside(t.path,offset)).summary().hits.some(h=>h.trailId))named++;
  }
  assert.ok(named>=.97*total,offset+' '+named+'/'+total);
 }
});
function climb({x=0,speed=4,lost=null,rise=200/600}={}){
 const pts=[];let t=0;
 const add=(px,py,z,v)=>{const [lng,lat]=pos(px,py);pts.push({lng,lat,alt:z,speed:v,accuracy:8,t:start+t*1000});t++};
 for(let d=0;d<600;d+=8)add(80,600-d,2400-d/3,8);
 for(let i=0;i<30;i++)add(x,0,2200,0);
 for(let y=0;y<=600;y+=speed)if(lost&&y>lost[0]&&y<lost[1])t++;else add(x,y,2200+y*rise,speed);
 for(let d=0;d<600;d+=8)add(80,600-d,2400-d/3,8);
 return pts;
}
// Lunch, a photo stop, a long line and a glide from the car, all in one day.
test('one lift ride makes one run, whatever happens on the way down',()=>{
 for(const noise of [0,4]){
  const pts=[];let t=0,seed=7;
  const rnd=()=>noise*((seed=seed*48271%2147483647)/2147483647-.5);
  const add=(x,y,z,v)=>{const [lng,lat]=pos(x+rnd(),y+rnd());pts.push({lng,lat,alt:z,speed:v,accuracy:6,t:start+t++*1000})};
  const still=(x,y,z,s)=>{for(let i=0;i<s;i++)add(x,y,z,0)};
  const up=()=>{for(let y=0;y<=600;y+=4)add(0,y,2200+y/3,4);for(let x=0;x<80;x+=8)add(x,600,2400,8)};
  const down=(from,to)=>{for(let y=from;y>to;y-=8)add(80,y,2200+y/3,8)};
  for(let y=-200;y<0;y+=4)add(0,y,2203+y/70,4);
  still(0,0,2200,60);up();
  down(600,400);still(80,400,2333,1500);down(400,200);still(80,200,2267,240);down(200,0);
  for(let x=80;x>0;x-=4)add(x,0,2200,4);
  still(0,0,2200,300);up();down(600,0);
  for(let x=80;x>0;x-=4)add(x,0,2200,4);
  still(0,0,2200,60);up();down(600,300);
  const q=new SkiEngine(f,pts).summary();
  assert.equal(q.segments.filter(s=>s.type==='lift').length,3);
  assert.equal(q.runs.length,3);
  assert.ok(q.runs[0].distanceM>550&&q.runs[0].durationSec<300,'time stopped is not time skiing');
  const e=new SkiEngine(f);for(const p of pts){e.add(p);e.summary()}
  assert.deepEqual(e.summary(),q);
 }
 // Two descents with the ride between them never recorded are still two runs.
 const pts=[],leg=(t0)=>{for(let y=600,i=0;y>0;y-=8,i++){const [lng,lat]=pos(80,y);pts.push({lng,lat,alt:2200+y/3,speed:8,accuracy:6,t:start+(t0+i)*1000})}};
 leg(0);leg(6000);
 assert.equal(new SkiEngine(f,pts).summary().runs.length,2);
});
test('a ride recorded off its cable, or lost by GPS part way, is still one lift between two runs',()=>{
 for(const options of [{},{x:-45},{lost:[80,500]},{lost:[250,330]}]){
  const pts=climb(options),q=new SkiEngine(f,pts).summary(),label=JSON.stringify(options);
  assert.deepEqual(q.segments.filter(s=>s.type==='lift').map(s=>s.liftId),['lift'],label);
  assert.ok(q.liftSec>110&&q.liftSec<165,label+' '+q.liftSec);
  assert.equal(q.runs.length,2,label);
  assert.equal(new Set(q.hits.filter(h=>h.trailId).map(h=>h.lap)).size,2,label);
  const e=new SkiEngine(f);for(const p of pts){e.add(p);e.summary()}
  assert.deepEqual(e.summary(),q,label);
  assert.deepEqual({...q,rejected:0},new SkiEngine(f,q.points).summary(),label);
 }
});
test('hiking up beside a lift and pausing during a ride are not rides',()=>{
 assert.equal(new SkiEngine(f,climb({x:-45,speed:.7})).summary().liftSec,0);
 const pts=climb({lost:[80,500]}),k=pts.findIndex((p,i)=>i&&p.t-pts[i-1].t>45000);
 const paused=pts.map((p,i)=>i===k?{...p,break:true}:p);
 assert.ok(new SkiEngine(f,paused).summary().liftSec<60);
});
test('a break near a lift is never its line',()=>{
 const noon=Date.parse('2026-12-13T13:00:00-08:00');
 for(const [y,minutes] of [[-45,20],[-80,3],[-110,8]])for(const speed of [true,false]){
  const e=new SkiEngine(f);let t=0;
  const add=(d,v)=>{const [lng,lat]=pos(1.5*Math.sin(t*1.3),d+1.5*Math.cos(t*.9));return e.add({lng,lat,alt:2200,accuracy:5,speed:speed?v:null,t:noon+(t+=2)*1000})};
  for(let d=y-60;d<y;d+=10)add(d,5);
  for(let i=0;i<minutes*30;i++)add(y,0);
  if(minutes>5)assert.equal(e.summary().queue,null,y+' while stopped');
  for(let d=y;d<0;d+=2.4)add(d,1.2);
  for(let i=0;i<20;i++)add(0,0);
  for(let d=0;d<=600;d+=8){const [lng,lat]=pos(0,d);e.add({lng,lat,alt:2200+d/3,accuracy:5,speed:speed?4:null,t:noon+(t+=2)*1000})}
  const [w]=e.summary().waits;
  assert.ok(w.seconds<=-y/1.2+60,y+' '+w.seconds);
 }
});
test('a long line that creeps forward counts in full from its tail',()=>{
 const e=new SkiEngine(f);let t=0;
 const add=(d,v,z=2200)=>{const [lng,lat]=pos(1.5*Math.sin(t*1.3),d+1.5*Math.cos(t*.9));e.add({lng,lat,alt:z,accuracy:5,speed:v,t:start+(t+=2)*1000})};
 for(let d=-180;d<-120;d+=10)add(d,5);
 for(let s=0;s<1800;s+=2)add(-120+Math.floor(s/20)*20/15,s%20<2?.6:0);
 for(let d=0;d<=600;d+=8)add(d,4,2200+d/3);
 const [w]=e.summary().waits;
 assert.ok(Math.abs(w.seconds-1800)<=40,String(w.seconds));
});
test('one reflected fix does not bend a run',()=>{
 const pts=beside(f.trails[0].path,0),clean=new SkiEngine(f,pts).summary();
 const [lng]=pos(80+38,0);
 const q=new SkiEngine(f,pts.map((p,i)=>i===30?{...p,lng}:p)).summary();
 assert.equal(q.rejected,1);
 assert.ok(Math.abs(q.distanceM-clean.distanceM)<3);
});
// The level ground between the village lifts lies along the last metres of
// Mountain Run and Sunnyside, and under the Funitel cable.
function village(){
 const pts=[];let t=0,seed=5,ex=0,ey=0,at;
 const lift=id=>mountain.lifts.find(l=>l.id===id).path,far=(a,b)=>Math.hypot((a[0]-b[0])*86200,(a[1]-b[1])*111195);
 const rnd=()=>((seed=seed*48271%2147483647)/2147483647-.5)*3;
 const add=(p,v)=>{at=p;ex=ex*.93+rnd();ey=ey*.93+rnd();pts.push({lng:p[0]+ex/86200,lat:p[1]+ey/111195,alt:p[2],speed:v,accuracy:6,t:start+t++*1000})};
 const day={pts,at:p=>{add(p,0);return day},still:s=>{for(let i=0;i<s;i++)add(at,0);return day},
  go(path,v){for(let i=1;i<path.length;i++){const a=path[i-1],b=path[i],n=Math.max(1,Math.ceil(far(a,b)/v));for(let j=1;j<=n;j++)add(a.map((q,k)=>q+(b[k]-q)*j/n),v)}return day},
  skate(id,v=2.5,bow=0){const a=at,b=lift(id)[0],mid=a.map((q,j)=>(q+b[j])/2);mid[1]+=bow/111195;return day.go([a,mid,b],v)},
  ride:id=>day.still(90).go(lift(id),4.5),
  run(id){const p=mountain.trails.find(t=>t.id===id).path;return day.go([at,p[0]],8).go(p,9)},
  read(){const e=new SkiEngine(mountain);for(const p of pts){e.add(p);e.summary()}
   const q=e.summary();assert.deepEqual(q,new SkiEngine(mountain,e.points).summary());
   return {q,rides:q.segments.filter(s=>s.type==='lift').map(s=>s.liftId),passes:q.hits.filter(h=>h.trailId)}}};
 return day;
}
const funitel='l-gold-coast-funitel',shu='l-wa-she-shu',base=id=>mountain.lifts.find(l=>l.id===id).path;
test('skating from the Funitel to Wa She Shu is never a run or a pass',()=>{
 for(const bow of [-30,0,30])for(const speed of [2,2.5,3.5]){
  const label=bow+' '+speed,walk=village().at(base(funitel)[0]).still(20).skate(shu,speed,bow).read();
  assert.equal(walk.q.runs.length,0,label);
  assert.equal(walk.q.hits.length,0,label);
  const first=village().at(base(funitel)[0]).still(20).skate(shu,speed,bow).ride(shu).read();
  assert.deepEqual(first.rides,[shu],label);
  assert.equal(first.q.runs.length,0,label);
  assert.equal(first.q.hits.length,0,label);
 }
 // After a real run, the way across belongs to it and adds no pass of its own.
 const end=mountain.trails.find(t=>t.id==='t-mountain-run').path.at(-1);
 for(const bow of [-30,0,30]){
  const {q,rides,passes}=village().at(base('l-kt-22')[0]).ride('l-kt-22').run('t-mountain-run').go([end,base(funitel)[0]],4)
   .still(300).skate(shu,2.5,bow).ride(shu).run('t-julias-gold').read();
  assert.deepEqual(rides,['l-kt-22',shu]);
  assert.equal(q.runs.length,2);
  assert.equal(passes.filter(h=>h.trailId==='t-mountain-run'&&h.lap===passes[0].lap).length,1);
  assert.ok(passes.every(h=>h.trailId!=='t-sunnyside'));
 }
});
test('riding a gondola down and skating to the next lift is no run, and keeps the ride',()=>{
 for(const id of [funitel,'l-aerial-tram','l-base-to-base-palisades']){
  const {q,rides,passes}=village().at(base(id)[0]).ride(id).still(60).go(base(id).slice().reverse(),5).still(20).skate(shu).ride(shu).read();
  assert.deepEqual(rides,[id,id,shu]);
  assert.equal(q.runs.length,0,id);
  assert.equal(passes.length,0,id);
 }
});
test('short laps on beginner lifts still count',()=>{
 for(const id of ['l-belmont','l-first-venture','l-subway','l-meadow','l-tucker','l-sun-daddy']){
  const path=base(id),day=village().at(path[0]),slow=mountain.lifts.find(l=>l.id===id).type==='magic_carpet';
  const mid=path[0].map((q,j)=>(q+path.at(-1)[j])/2);mid[0]+=35/86200;mid[1]+=35/111195;
  for(let k=0;k<3;k++)day.still(90).go(path,slow?.8:2.3).still(15).go([path.at(-1),mid,path[0]],slow?3:6);
  assert.equal(day.read().q.runs.length,3,id);
 }
});
// Neighbouring runs merge, cross and sit side by side. Ski one with ordinary
// turns and GPS drift, and no other run may gain a pass.
test('a descent is not credited to the runs beside it',()=>{
 let seed=9;const drift=()=>((seed=seed*48271%2147483647)/2147483647-.5)*5;
 const ski=(path,offset)=>{
  let a=0,b=0;
  const pts=beside(path,offset).map((p,i)=>{a=a*.9+drift();b=b*.9+drift();return {...p,lng:p.lng+(a+8*Math.sin(i*.9))/86200,lat:p.lat+(b+8*Math.cos(i*.7))/111195}});
  return new Set(new SkiEngine(mountain,pts).summary().hits.filter(h=>h.trailId).map(h=>h.trailId));
 };
 const path=id=>mountain.trails.find(t=>t.id===id).path;
 for(const [id,starts] of [['t-mountain-run',[0,10,20]],['t-sunnyside',[0,4,8]]])for(const from of starts)for(const offset of [-25,0,25])
  assert.deepEqual([...ski(path(id).slice(from),offset)],[id],id+' '+from+' '+offset);
 // Locals start Sunnyside where it leaves Mountain Run for the last time, not
 // near the top of Wa She Shu as OpenStreetMap does. Joining Mountain Run from
 // up there is no Sunnyside pass, and turning off lower down is.
 const upper=[[-120.26021,39.185209,2401.8],[-120.25991,39.185109,2390.6],[-120.259655,39.185128,2382.1],[-120.259474,39.185049,2375.7],[-120.258548,39.184794,2339.1],[-120.257851,39.184941,2318.1],[-120.256884,39.185674,2284.2],[-120.256697,39.185749,2278.3]],
  mr=path('t-mountain-run'),sun=path('t-sunnyside');
 assert.ok(!mountain.trails.some(t=>t.name==='Sunnyside'&&t.path[0][2]>2100));
 const near=p=>mr.reduce((best,q,i)=>Math.hypot(q[0]-p[0],(q[1]-p[1])*1.29)<Math.hypot(mr[best][0]-p[0],(mr[best][1]-p[1])*1.29)?i:best,0);
 for(const offset of [-25,0,25]){
  assert.ok(!ski([...upper,...mr.slice(near(upper.at(-1))+1)],offset).has('t-sunnyside'),'from the top '+offset);
  const both=ski([...mr.slice(0,near(sun[0])),...sun],offset);
  assert.ok(both.has('t-sunnyside')&&both.has('t-mountain-run'),'turning off '+offset);
 }
 let others=0,missed=0;
 for(const t of mountain.trails.filter(t=>t.lengthM>=150))for(const offset of [0,15]){
  const ids=ski(t.path,offset);
  if(!ids.has(t.id)){missed++;continue}
  others+=ids.size-1;
 }
 assert.ok(others<=2&&missed<=2,others+' '+missed);
});
