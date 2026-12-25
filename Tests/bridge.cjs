/* Smoke test for the app's WK bridge and tracking logic. Node 18 or later, no packages. */
require('./locked.cjs');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '../SquawTimes/MapWebView.swift'), 'utf8');
const script = source.match(/static let script = """\n([\s\S]*?)\n\s*"""/)[1];
const web = process.argv[2] || path.join(__dirname, '../Web');
const listeners = {}, requests = [], local = {}, tracks = new Map();
const ctx = {
  console,
  window: null,
  webkit: {messageHandlers: {squaw: {postMessage: (m) => requests.push(m)}}},
  addEventListener: (type, action) => { listeners[type] = action },
  document: {querySelector: () => null, querySelectorAll: () => []},
  location: {protocol: 'file:'},
  setInterval: () => 1, setTimeout: () => {}, clearTimeout: () => {}, clearInterval: () => {},
  matchMedia: () => ({matches: true}),
  localStorage: {getItem: k => local[k], setItem: (k,v) => { local[k] = v }},
  toast: () => {}, atlas: {fit(){}, center(){}, refresh(){}}, render: () => {},
  dialogName: '', hideModal: () => { ctx.closed = (ctx.closed || 0) + 1 }, stopHour: () => {}, refreshInfo: () => {},
  fakeStore: async (method, key, val) => {
    if (method === 'put') tracks.set(key, structuredClone(val));
    if (method === 'get') return structuredClone(tracks.get(key));
    if (method === 'delete') tracks.delete(key);
  }
};
ctx.window = ctx;
vm.createContext(ctx);
const fire = (name, detail) => listeners['squaw-' + name]({detail});
const run = source => vm.runInContext(source, ctx);
run(script);
run(fs.readFileSync(path.join(__dirname,'../Web/day-preview.js'),'utf8'));
for (const file of ['data', 'engine', 'board', 'activity', 'beta', 'record', 'day']) {
  run(fs.readFileSync(path.join(web, file + '.js'), 'utf8'));
}
run('dbEntry = fakeStore; initNative()');
assert.equal(requests[0].action,'latest');

(async () => {
  assert.equal(tracks.size, 0);
  const pts = run('samplePoints(mountain)');
  const session = 'fixture-native-id';
  fire('state', {status: 'recording', session, samples: 0, start: pts[0].t});
  assert.equal(run('mode'), 'recording');
  assert.equal(run('state.dayMode'),'lifts');
  assert.equal(run('engine.points.length'), 0);
  for (const p of pts) {
    fire('gps',{...p,coords:{latitude:p.lat,longitude:p.lng,speed:p.speed,altitude:p.alt,accuracy:p.accuracy},timestamp:p.t});
  }
  run('snapshot(); downloadGPX()');
  assert.equal(requests.at(-1).action, 'share');
  assert.ok(requests.at(-1).text.includes('<trkpt'));
  assert.equal(run('state.track.runs.length'), 7);
  assert.equal(run('state.track.waits.length'), 7);
  assert.equal(run('state.track.waitSec'), 3300);
  assert.equal(run('offline'), true);
  const key = run('sessionKey');
  assert.equal(key, 'record-'+session);
  fire('state', {status: 'paused', session});
  assert.equal(run('mode'), 'paused');
  const lastCount = run('engine.points.length');
  fire('gps', {...pts.at(-1), t:pts.at(-1).t+3000, recovered:true});
  assert.equal(run('engine.points.length'), lastCount + 1);
  fire('state',{status:'recording',session});
  assert.equal(run('mode'), 'recording');
  run("state.dayMode='trails'");
  await run('endGPS(false)');
  assert.equal(run('state.dayMode'),'all');
  assert.equal(run('daySegments(state.track).length'),14);
  assert.equal(run('mode'), 'idle');
  assert.equal(tracks.size, 1);
  assert.equal(tracks.get(key).length, lastCount + 1);
  assert.equal(tracks.size, 1);
  ctx.recordKey = key;
  run("state.dayMode='lifts';state.focus=[3,7];state.cursor=5");
  await run('viewTrack(recordKey)');
  assert.equal(run('sessionKey'),key);
  assert.equal(run('state.dayMode'),'all');
  assert.equal(run('state.focus'),null);
  assert.equal(run('state.cursor'),null);
  assert.equal(run('daySegments(state.track).length'),14);
  run('runFocus(1)');
  assert.equal(run('state.focus[0]'),run('state.track.runs[0].startIndex'));
  run('runFocus(-1)');
  assert.equal(run('state.track.points.length'),lastCount+1);

  // Unlock and end at once. Fixes held back while locked still reach the day.
  fire('state', {status: 'idle', session: ''});
  fire('state', {status: 'recording', session: 'locked', samples: 0, start: pts[0].t});
  const half = pts.length >> 1;
  for (const p of pts.slice(0, half)) fire('gps', p);
  await run('finishGPS()');
  assert.equal(requests.at(-1).action, 'stop');
  assert.equal(run('mode'), 'finishing');
  run('pauseGPS()');
  assert.equal(run('mode'), 'finishing');
  for (const p of pts.slice(half)) fire('gps', p);
  fire('state', {status: 'idle', session: ''});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(run('mode'), 'idle');
  assert.equal(tracks.get('record-locked').length, pts.length);
  assert.equal(run('state.track.runs.length'), 7);
  // An automatic day the page never saw: fixes arrive paused, then it ends.
  const auto = {enabled: true, access: 'always', waits: true, passes: false}, sharing = {waits: true, passes: false};
  fire('state', {status: 'paused', session: 'unseen', auto: true, autoStart: auto, sharing});
  assert.equal(run('autoStatus()'), 'On');
  assert.equal(run('shareWaits'), true);
  assert.equal(run('shareHits'), false);
  for (const p of pts.slice(0, half)) fire('gps', {...p, recovered: true});
  // A new day starts before the old one finished loading. They must not mix.
  fire('state', {status: 'recording', session: 'morning', auto: true, autoStart: auto});
  assert.equal(run('engine.points.length'), 0);
  assert.equal(run('sessionKey'), 'record-morning');
  assert.equal(run('shareWaits'), false, 'a day without sharing never inherits it');
  // The page counts passes under the code the background upload uses.
  const recording = 'cd'.repeat(16);
  fire('state', {status: 'recording', session: 'morning', recording, autoStart: auto});
  assert.equal(run("read('passKeys',{})[today()+'/record-morning']"), recording);
  for (const p of pts) fire('gps', p);
  // Same session again keeps the recording.
  fire('state', {status: 'recording', session: 'morning', auto: true, autoStart: auto});
  assert.equal(run('engine.points.length'), pts.length);
  fire('state', {status: 'idle', session: '', discarded: 'other', autoStart: auto});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(tracks.get('record-morning').length, pts.length);
  fire('state', {status: 'paused', session: 'unseen', auto: true, autoStart: auto});
  for (const p of pts) fire('gps', {...p, recovered: true});
  fire('state', {status: 'idle', session: '', autoStart: auto});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(tracks.get('record-unseen').length, pts.length);
  assert.equal(run('state.track.runs.length'), 7);
  // Before 9 AM the day exists but holds nothing until the first fix.
  fire('state', {status: 'recording', session: 'early', start: Date.now() + 3600000, autoStart: auto});
  assert.ok(run('startsAt>Date.now()'));
  fire('gps', pts[0]);
  assert.equal(run('startsAt'), 0);
  fire('state', {status: 'idle', session: '', autoStart: auto});
  await new Promise(resolve => setImmediate(resolve));
  // Opening the app during an automatic day lands on the recording screen.
  run("state.tab='map'"); ctx.closed = 0;
  fire('state', {status: 'recording', session: 'itself', auto: true, autoStart: auto});
  assert.equal(run('state.tab'), 'day');
  assert.ok(ctx.closed, 'a menu left open must not cover it');
  // A quick look at another app keeps the page. A long time away does not.
  run("state.tab='lifts';appVisible(false);leftAt-=60000;appVisible(true)");
  assert.equal(run('state.tab'), 'lifts');
  run('appVisible(false);leftAt-=LONG_AWAY;appVisible(true)');
  assert.equal(run('state.tab'), 'day');
  fire('state', {status: 'idle', session: '', autoStart: auto});
  await new Promise(resolve => setImmediate(resolve));
  run("state.tab='lifts';appVisible(false);leftAt-=LONG_AWAY;appVisible(true)");
  assert.equal(run('state.tab'), 'lifts', 'nothing is recording');
  // A village stop without skiing leaves nothing behind.
  fire('state', {status: 'recording', session: 'coffee', auto: true, autoStart: auto});
  for (const p of pts.slice(0, 5)) fire('gps', p);
  await run('saveRecord(false)');
  assert.ok(tracks.has('record-coffee'));
  fire('state', {status: 'idle', session: '', discarded: 'coffee', autoStart: auto});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(run('mode'), 'idle');
  assert.equal(tracks.has('record-coffee'), false);
  assert.equal(run("read('days',[]).some(d=>d.id==='record-coffee')"), false);
  run('setAuto(false)');
  assert.deepEqual({...requests.at(-1)}, {action: 'setAutoStart', enabled: false, host: '', waits: false, passes: false});
  console.log('Bridge checks passed. 7 descents, 7 waits, GPX export, paused recovery and reopening saved days.');
})().catch(error => { console.error(error); process.exitCode = 1 });
