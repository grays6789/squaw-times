/* Exercise the exact JS loaded by native JavaScriptCore, using synthetic GPS only. */
'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const read = path => fs.readFileSync(__dirname + '/../' + path, 'utf8');
const context = vm.createContext({});
vm.runInContext(read('Web/engine.js'), context);
const script = read('SquawTimes/QueueSharing.swift').match(/static let program = """([\s\S]*?)"""/)[1];
const factory = vm.runInContext(script, context);
const json = read('Web/mountain.json');
const mountain = JSON.parse(json);
context.window = context;
vm.runInContext(read('Web/day-preview.js'), context);
const points = context.samplePoints(mountain);
const step = factory(json);
const reports = [], silent = factory(json), noisy = factory(json), stale = factory(json);
for (const point of points) {
  const fix = {t:point.t, coords:{latitude:point.lat,longitude:point.lng,altitude:point.alt,
    speed:point.speed,accuracy:point.accuracy}};
  assert.equal(silent(fix,0),'','no uploads in the foreground');
  assert.equal(stale(fix,point.t + 50000),'','old fixes do not trigger an upload');
  const noHeight = noisy({...fix,coords:{...fix.coords,altitude:null}},point.t);
  if (noHeight) assert.equal(JSON.parse(noHeight).ascents, undefined);
  const text = step(fix, point.t);
  if (!text) continue;
  const report = JSON.parse(text);
  assert.ok(text.length < 4096);
  assert.doesNotMatch(text,/"(latitude|longitude|lat|lng|alt|altitude|speed|accuracy|name|points|trailId|hits|userId|token|device)"/);
  assert.ok(Object.keys(report).every(k=>['ascents','queue','waits'].includes(k)));
  if (report.waits) assert.ok(report.waits.every(w=>!("lane" in w)));
  if (report.queue) assert.equal(report.queue.partial,false);
  if (report.ascents) assert.ok(report.ascents.every(a => a.queueSec >= 15 && a.durationSec >= 30 && a.riseM >= 12));
  reports.push(report);
}
const expected = new context.SkiEngine(mountain, points).summary();
const motions = new Set(reports.flatMap(r=>r.ascents || []).map(r=>r.observedAt));
assert.ok(motions.size>0);
assert.deepEqual([...motions], Array.from(expected.ascents, a=>a.observedAt));
assert.ok(reports.some(r=>r.queue));
assert.ok(reports.some(r=>r.waits));
assert.ok(reports.some(r=>r.queue===null));
// Feed the exact background detector a stop in the middle of a real mapped queue.
const parked = factory(json);
let pausedReport=false;
for(const point of points) {
  const fix={t:point.t,coords:{latitude:point.lat,longitude:point.lng,altitude:point.alt,speed:point.speed,accuracy:point.accuracy}};
  const raw=parked(fix,fix.t);
  if(!raw||!(JSON.parse(raw).queue?.seconds>=45))continue;
  for(let t=2000;t<=100000;t+=2000){
    const sample=parked({t:fix.t+t,coords:{...fix.coords,speed:0}},fix.t+t);
    if(sample&&JSON.parse(sample).queue?.stalled){pausedReport=true;break}
  }
  break;
}
assert.equal(pausedReport,true);
const requests=[];
const bridge=read('SquawTimes/MapWebView.swift').match(/static let script = """([\s\S]*?)"""/)[1];
context.webkit={messageHandlers:{squaw:{postMessage:msg=>requests.push(msg)}}};
vm.runInContext(bridge,context);
const host='group.example.workers.dev';
context.SquawNative.getLiftAlerts(host);
context.SquawNative.setLiftAlerts(host,true);
context.SquawNative.setQueueSharing(host,true,false);
context.SquawNative.setQueueSharing(host,false,false);
context.SquawNative.setLiftAlerts(host,false);
assert.deepEqual(JSON.parse(JSON.stringify(requests)), [
  {action:'getLiftAlerts',host},{action:'setLiftAlerts',host,enabled:true},
  {action:'setQueueSharing',host,waits:true,passes:false},{action:'setQueueSharing',host,waits:false,passes:false},
  {action:'setLiftAlerts',host,enabled:false}
]);

// Locked iPhones must hold back the same long standing start as the foreground.
{
  const start=points[1], shifted=points.slice(2).map(p=>({...p,t:p.t+600000}));
  const meet=Array.from({length:120},(_,i)=>({...start,speed:0,t:start.t+(i+1)*5000}));
  const first=expected.waits[0];
  const testPoints=[...points.slice(0,2),...meet,...shifted.filter(p=>p.t<first.end+600000+120000)];
  const replay=new context.SkiEngine(mountain,testPoints).summary();
  assert.equal(replay.waits[0]?.personal,true);
  assert.ok(replay.waits[0].verified && replay.waits[0].seconds>600);
  const track=factory(json);
  for(const p of testPoints){
    const payload=track(p,p.t);
    if(payload){
      const body=JSON.parse(payload);
      assert.ok(!body.queue && !body.waits);
    }
  }
}
// Pass counts from the pocket match the page's own, under one recording code.
{
  const recording='ab'.repeat(16), fixes=points.map(p=>({t:p.t,coords:{latitude:p.lat,longitude:p.lng,altitude:p.alt,speed:p.speed,accuracy:p.accuracy}}));
  const first=new Map(mountain.trails.map(f=>[f.id,mountain.trails.find(v=>v.name===f.name&&v.side===f.side).id]));
  const wanted=JSON.parse(JSON.stringify(context.SkiEngine.passes(expected,id=>first.get(id)||id)));
  const sort=hits=>hits.map(h=>JSON.stringify(h)).sort();
  const track=factory(json,{waits:false,passes:true,recording}), sent=[];
  for(const fix of fixes){
    const text=track(fix,fix.t);
    if(!text)continue;
    const body=JSON.parse(text);
    assert.deepEqual(Object.keys(body).sort(),['hits','recording'],'waits stay private when only passes are shared');
    assert.equal(body.recording,recording);
    assert.doesNotMatch(text,/"(lat|lng|latitude|longitude|t|lap|speed|altitude|points)"/);
    sent.push([fix.t,body.hits]);track.confirm(text);
  }
  assert.ok(sent.length>=6,'each run goes out during the day');
  assert.ok(sent.every(([t],i)=>!i||t-sent[i-1][0]>=120000));
  assert.ok(sent.every(([,h],i)=>!i||JSON.stringify(h)!==JSON.stringify(sent[i-1][1])),'nothing is repeated once delivered');
  const last=track.finish(fixes.at(-1).t);
  assert.deepEqual(sort(last?JSON.parse(last).hits:sent.at(-1)[1]),sort(wanted));
  // iOS restarted the app at midday. Earlier fixes are loaded back first.
  const later=factory(json,{waits:false,passes:true,recording}),half=fixes.length>>1;
  later.load(fixes.slice(0,half));
  for(const fix of fixes.slice(half))later(fix,0);
  assert.deepEqual(sort(JSON.parse(later.finish(fixes.at(-1).t)).hits),sort(wanted));
  // Sharing waits only never sends passes.
  const waitsOnly=factory(json,{waits:true,passes:false,recording});
  for(const fix of fixes)assert.doesNotMatch(waitsOnly(fix,fix.t)||'',/hits/);
  assert.doesNotMatch(waitsOnly.finish(fixes.at(-1).t)||'',/hits/);
}
console.log('Passed background report and alert bridge checks, including',motions.size,'matching climbs.');
