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
  setTimeout: () => {}, clearTimeout: () => {}, clearInterval: () => {},
  matchMedia: () => ({matches: true}),
  localStorage: {getItem: k => local[k], setItem: (k,v) => { local[k] = v }},
  toast: () => {}, atlas: {fit(){}, center(){}, refresh(){}}, render: () => {},
  hideModal: () => {}, refreshInfo: () => {},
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
for (const file of ['data', 'engine', 'sample', 'board', 'activity', 'beta', 'record', 'day']) {
  run(fs.readFileSync(path.join(web, file + '.js'), 'utf8'));
}
run('dbEntry = fakeStore; initNative()');
assert.equal(requests[0].action,'latest');

(async () => {
  await run("viewTrack('sample')");
  assert.equal(run('state.sample'), true);
  assert.equal(tracks.size, 0);
  const pts = run('samplePoints(mountain)');
  const session = 'fixture-native-id';
  fire('state', {status: 'recording', session, samples: 0, start: pts[0].t});
  assert.equal(run('mode'), 'recording');
  assert.equal(run('state.sample'), false);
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
  assert.notEqual(key, 'sample');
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
  assert.equal(tracks.has('sample'), false);
  assert.equal(tracks.get(key).length, lastCount + 1);
  await run("viewTrack('sample')");
  assert.equal(run('state.sample'), true);
  assert.equal(tracks.size, 1);
  ctx.recordKey = key;
  run("state.dayMode='lifts';state.focus=[3,7];state.cursor=5");
  await run('viewTrack(recordKey)');
  assert.equal(run('state.sample'), false);
  assert.equal(run('sessionKey'),key);
  assert.equal(run('state.dayMode'),'all');
  assert.equal(run('state.focus'),null);
  assert.equal(run('state.cursor'),null);
  assert.equal(run('daySegments(state.track).length'),14);
  run('runFocus(1)');
  assert.equal(run('state.focus[0]'),run('state.track.runs[0].startIndex'));
  run('runFocus(-1)');
  assert.equal(run('state.track.points.length'),lastCount+1);
  console.log('Bridge checks passed. 7 descents, 7 waits, GPX export, paused recovery and separate sample and recorded data.');
})().catch(error => { console.error(error); process.exitCode = 1 });
