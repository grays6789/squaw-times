// Reproducible diagnostic, not a field accuracy benchmark.
// Each synthetic rider glides toward a 38 m line, shuffles to the loader,
// then follows up to 600 m of the bundled route at 4 m/s. Cardinal approaches
// are stress cases, not assertions that there is skiable terrain on each side.
const assert = require('node:assert/strict');
const test = require('node:test');
global.window = global;
require('../Web/engine.js');
const mountain = require('../Web/mountain.json');
const lifts = mountain.lifts.filter(l => l.type !== 'magic_carpet');
const start = Date.parse('2026-12-13T10:00:00-08:00');
const directions = [[0,1],[1,0],[0,-1],[-1,0]];
function trace(lift, wait, direction, noise, limit=600) {
  const [x,y,z] = lift.path[0], [dx,dy] = directions[direction];
  let seed = 71 + wait * 11 + direction;
  const jitter = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return (2 * seed / 4294967296 - 1) * noise;
  };
  const points = [];
  function add(lng,lat,alt,speed) {
    points.push({lng:lng+jitter()/86200, lat:lat+jitter()/111195, alt:alt+jitter(),
      t:start+2000*points.length, accuracy:Math.max(4,noise*1.5), speed});
  }
  function approach(distance,speed) {
    add(x+distance*dx/86200,y+distance*dy/111195,z,speed);
  }
  for(let t=0;t<=30;t+=2) approach((30-t)*5+(wait?38:0),5);
  for(let t=2;t<=wait;t+=2) approach((1-t/wait)*38,38/wait);
  let meters = 0, d = 8;
  for(let i=1;i<lift.path.length && d<=limit;i++){
    const a=lift.path[i-1],b=lift.path[i];
    const size=Math.hypot((b[0]-a[0])*86200,(b[1]-a[1])*111195);
    for(;d<=meters+size && d<=limit;d+=8){
      const mix=k=>a[k]+(b[k]-a[k])*(d-meters)/size;
      add(mix(0),mix(1),mix(2),4);
    }
    meters+=size;
  }
  return points;
}
test('audit simulated boarding times across mapped non-carpet routes',()=>{
  for (const noise of [0,5]){
    let total=0,exact=0,within30=0,missed=0,wrong=0;
    const exceptions={};
    for(const lift of lifts)for(const wait of [0,120,600,1200])for(let i=0;i<directions.length;i++){
      const points=trace(lift,wait,i,noise);
      const rows=new SkiEngine(mountain,points).summary().waits.filter(w=>w.accepted&&w.verified);
      total++;
      if(rows.length===0)missed++;
      else if(rows.length!==1||rows[0].liftId!==lift.id)wrong++;
      else {
        const error=Math.abs(rows[0].seconds-wait);
        if(error===0)exact++;
        if(error<=30){within30++;continue}
      }
      exceptions[lift.name]=(exceptions[lift.name]||0)+1;
    }
    console.log('Synthetic timing audit', {noise,total,exact,within30,missed,wrong,exceptions});
    // Guard against a regression on these specific fixtures. Field validation
    // is still required, including real queues and stops near each terminal.
    assert.equal(wrong,0);
    assert.ok(within30>=total*0.85);
  }
});

// A stop 38 m from the loader right before shuffling is being stuck at the
// tail of a line as far as the phone's trajectory can tell, so it counts.
test('count a three-minute stop immediately before a two-minute KT-22 queue',()=>{
  const lift=lifts.find(l=>l.id==='l-kt-22');
  const points=trace(lift,120,0,0), arrival=points[15];
  const held=Array.from({length:90},(_,i)=>({...arrival,t:arrival.t+2000*(i+1),speed:0}));
  const traceWithStop=[...points.slice(0,16),...held,...points.slice(16).map(p=>({...p,t:p.t+180000}))];
  const verified=points=>new SkiEngine(mountain,points).summary().waits.find(w=>w.verified&&w.liftId===lift.id);
  assert.equal(verified(points)?.seconds,120);
  const seen=verified(traceWithStop);
  console.log('Pre-line stop diagnostic in seconds', {stop:180,wait:120,reported:seen?.seconds??null});
  assert.equal(seen?.seconds,300);
  assert.equal(seen.personal,false);
});

test('Alpine gondola waits for the actual climb and preserves the earlier boarding time',()=>{
 const lift=lifts.find(l=>l.id==='l-base-to-base-alpine');
 for(const noise of [0,5])for(const direction of [0,1,2,3])for(const wait of [0,120,600,1200]){
   const points=trace(lift,wait,direction,noise,1600);
   const short=new SkiEngine(mountain,points.filter(p=>p.t<=start+(30+wait+150)*1000)).summary();
   assert.ok(!short.waits.some(w=>w.verified));
   const q=new SkiEngine(mountain,points).summary();
   assert.equal(q.waits.length,1);
   const w=q.waits[0];
   assert.equal(w.liftId,lift.id);
   assert.ok(w.verified && w.accepted);
   assert.equal(w.seconds,wait);
   assert.ok(Math.abs(w.end-(start+(30+wait)*1000)) <= 2000); // one fix
   assert.equal(q.ascents.length,0);
 }
 // Locked-screen uploads must preserve the old boarding time too. The
 // 15-minute window and 5-minute freshness requirement remain server-side.
 const fs=require('node:fs'), vm=require('node:vm');
 const program=fs.readFileSync(__dirname+'/../SquawTimes/QueueSharing.swift','utf8')
   .match(/static let program = """([\s\S]*?)"""/)[1];
 const step=vm.runInNewContext(program,{SkiEngine})(JSON.stringify(mountain));
 const sent=[];
 for(const p of trace(lift,120,0,0,1600)){
   const s=step({t:p.t,coords:{longitude:p.lng,latitude:p.lat,altitude:p.alt,accuracy:p.accuracy,speed:p.speed}},p.t);
   if(s)sent.push(JSON.parse(s));
 }
 assert.ok(sent.some(r=>r.waits?.[0]?.seconds===120&&r.waits[0].end===start+150000));
 assert.ok(!sent.some(r=>r.ascents));
 const flat=trace(lift,120,0,0,1600).map(p=>({...p,alt:2107}));
 flat.at(-1).alt+=40;
 assert.ok(!new SkiEngine(mountain,flat).summary().waits.some(w=>w.verified));
});
