const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
function app(){
 const bag={},c=vm.createContext({window:{},location:{protocol:'file:'},localStorage:{getItem:k=>bag[k],setItem:(k,v)=>bag[k]=v},matchMedia:()=>({matches:true}),console});
 c.window=c;for(const file of ['data','icons','engine','hours','board','feeds','panels','lifts']){
  vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../Web/'+file+'.js'),'utf8'),c);
 }
 return src=>vm.runInContext(src,c);
}
test('Lifts opens on Today without simulated values',()=>{
 const run=app();
 assert.equal(run('state.tab'),'lifts');
 assert.equal(run('state.sample'),false);
 assert.ok(run('liftList()').includes('KT-22'));
 assert.ok(!run('liftList()').includes('14<i>min'));
 run('state.sample=true');
 assert.ok(run('liftList()').includes('Simulated waits'));
 assert.equal(run("reports('l-kt-22').minutes"),14);
 assert.equal(run("reportFor('l-kt-22').minutes"),15);
 assert.equal(run("reports('l-headwall-express').resort"),true);
 assert.equal(run("reports('l-siberia-express')"),null);
 run("state.side='Alpine'");
 assert.match(run('liftList()'),/Summit Six/);
 run("state.sample=false");assert.equal(run("reports('l-kt-22')"),null);
});
test('No inferred openings, stale or unmapped observations',()=>{
 const run=app();
 run("remote=parseStatus({palisades:{timestamp:{lifts:Date.now()},lifts:{status:{'KT-22 Express':'open',Funitel:'hold',Fake:'open'}}},alpine:{lifts:{timestamp:Date.now()-1000000,status:{'Summit Express':'open'}}}})");
 assert.equal(run("reportFor('l-kt-22').status"),'open');
 assert.equal(run("reportFor('l-gold-coast-funitel').status"),'hold');
 assert.equal(run("reportFor('l-summit-six')"),null);
 assert.equal(run("Object.keys(remote).length"),2);
 run("remote={};board.lifts['l-kt-22']={minutes:2,n:3,age:2};lastContact=Date.now()");
 assert.equal(run("reportFor('l-kt-22')"),null);
 assert.equal(run("reports('l-kt-22').minutes"),2);
});
test('Measured waits take priority. Holds suppress estimates. No mixing GPS, manual or notes',()=>{
 const run=app();
 run("remote=parseStatus({palisadesReport:[{id:'l-kt-22',observedAt:Date.now(),minutes:15,status:'open'}]});lastContact=Date.now()");
 assert.ok(run("reports('l-kt-22').resort"));
 run("board.lifts['l-kt-22']={minutes:7,n:3,age:0,manual:{minutes:10,n:4,age:1}}");
 assert.equal(run("reports('l-kt-22').minutes"),7);
 assert.equal(run("reportFor('l-kt-22').minutes"),15);
 run("board.lifts['l-kt-22'].age=6");
 assert.equal(run("reports('l-kt-22').minutes"),15);
 run("board.lifts={};write('manual',[{liftId:'l-kt-22',end:Date.now(),method:'manual',seconds:420}])");
 assert.ok(run("measured('l-kt-22').own"));
 run("remote['l-kt-22'].status='hold'");
 assert.equal(run("reports('l-kt-22')"),null);
});
test('Authorized server adapter strips extras and drops stale data',async()=>{
 const {report}=await import('../Server/resort.mjs'),now=Date.now(),prior=global.fetch;
 try{
  global.fetch=async()=>Response.json({lifts:[
   {id:'l-kt-22',status:'open',observedAt:now,minutes:14,other:'sensitive'},
   {id:'l-summit-six',status:'closed',observedAt:now,minutes:4},
   {id:'l-emigrant',status:'open',observedAt:now-1000000,minutes:30}
  ]});
  const rows=await report({PALISADES_REPORT_URL:'https://example.invalid/status'},now);
  assert.equal(rows.length,2);assert.equal(rows[0].minutes,14);
  assert.equal(rows[1].minutes,null);assert.equal(rows[0].other,undefined)
 }finally{global.fetch=prior}
});
test('All preloaded lifts belong to one foldable zone per mountain',()=>{
 const run=app();
 assert.equal(run('new Set(mountain.lifts.map(l=>l.id)).size'),44);
 assert.ok(run('mountain.lifts.every(l=>TahoeHours.zone(l.id))'));
 assert.equal(run('mountain.lifts.filter(l=>TahoeHours.schedule(l.id,TahoeHours.windowAt())).length'),37);
 run('globalThis.document={querySelector:()=>null}; globalThis.refreshInfo=()=>{}');
 for(const [side,up,down] of [['Palisades',17,13],['Alpine',5,9]]){
   run("state.side='"+side+"'");
   const count=()=>run("liftList()").match(/data-lift=/g)?.length||0;
   assert.equal(count(),up+down);
   run("toggleSection('upper')");
   assert.equal(count(),down);
   assert.match(run('liftList()'),/aria-expanded="false" aria-controls="zone-upper"/);
   run("toggleSection('lower')");
   assert.equal(count(),0);
   run("toggleSection('upper')");
   assert.equal(count(),up);
   assert.ok(run("read('folded-v1',{})[sectionKey('lower')]"));
 }
});
test('Status starts three hours early in Tahoe, including weekends, holiday and DST',()=>{
 const run=app(), active=d=>run("TahoeHours.windowAt(Date.parse('"+d+":00Z')).active");
 for(const [start,hour] of [['2027-01-12',14],['2027-03-16',13]]){
   assert.equal(active(start+'T'+(hour-1)+':59'),false);
   assert.equal(active(start+'T'+hour+':00'),true);
 }
 for(const day of ['2027-01-09','2026-12-25']){
   assert.equal(active(day+'T13:29'),false);
   assert.equal(active(day+'T13:30'),true);
 }
 assert.equal(active('2027-01-13T00:00'),true);
 assert.equal(active('2027-01-13T00:05'),false);
 assert.equal(active('2027-07-17T19:00'),false);
});
test('Warm launch, expired reports, partial updates and prevention of duplicate checks',async()=>{
 const run=app();
 run(`let fakeTime=Date.parse('2027-01-12T14:00:00Z');Date.now=()=>fakeTime;
 state.day=today();globalThis.refreshInfo=()=>{};
 const value={palisades:{timestamp:{lifts:fakeTime},lifts:{status:{'KT-22 Express':'open'}}}};
 updateOperations(value); remote={};restoreOperations();`);
 assert.equal(run("remote['l-kt-22'].status"),'open');
 await run('syncResort()');
 assert.equal(run('resortStarted===fakeTime'),true);
 run("fakeTime+=300000;updateOperations({});");
 assert.equal(run("remote['l-kt-22'].status"),'open');
 run("fakeTime+=600000;restoreOperations()");
 assert.equal(run("Object.keys(remote).length"),0);
});
