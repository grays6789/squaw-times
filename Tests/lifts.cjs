const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
function app(){
 const bag={},c=vm.createContext({window:{},location:{protocol:'file:'},localStorage:{getItem:k=>bag[k],setItem:(k,v)=>bag[k]=v},matchMedia:()=>({matches:true}),console});
 c.window=c;for(const file of ['data','icons','engine','board','feeds','panels','lifts']){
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
