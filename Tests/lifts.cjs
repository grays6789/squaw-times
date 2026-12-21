const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const winterNoon=Date.parse('2027-01-12T20:00:00Z');
function app(bag={},now=winterNoon){
 const c=vm.createContext({crypto:require('node:crypto').webcrypto,window:{},location:{protocol:'file:'},localStorage:{getItem:k=>bag[k],setItem:(k,v)=>bag[k]=v},matchMedia:()=>({matches:true}),console});
 vm.runInContext('Date.now=()=>'+now,c);
 c.window=c;for(const file of ['data','icons','engine','hours','board','feeds','snowy','operations','activity','beta','panels','lifts']){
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
test('Measured waits take priority. Holds suppress estimates. Legacy timers are ignored',()=>{
 const run=app();
 run("remote=parseStatus({palisadesReport:[{id:'l-kt-22',observedAt:Date.now(),minutes:15,status:'open'}]});lastContact=Date.now()");
 assert.ok(run("reports('l-kt-22').resort"));
 run("board.lifts['l-kt-22']={minutes:7,n:3,age:0,manual:{minutes:10,n:4,age:1}}");
 assert.equal(run("reports('l-kt-22').minutes"),7);
 assert.equal(run("reportFor('l-kt-22').minutes"),15);
 run("board.lifts['l-kt-22'].age=6");
 assert.equal(run("reports('l-kt-22').minutes"),15);
 run("board.lifts={};write('manual',[{liftId:'l-kt-22',end:Date.now(),method:'manual',seconds:420}])");
 assert.equal(run("measured('l-kt-22')"),null);
 run("ownRides['l-kt-22']={end:Date.now(),seconds:420}");
 assert.ok(run("measured('l-kt-22').own"));
 run("remote['l-kt-22'].status='hold'");
 assert.equal(run("reports('l-kt-22')"),null);
});
test('Authorized server adapter strips extras and drops stale data',async()=>{
 const {report}=await import('../Server/resort.mjs'),now=winterNoon,prior=global.fetch;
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

// Handwritten response shapes only. No network, wall clock or live skier data.
function snapshot(changes={}){
 return {resort:{id:'palisades'},lifts:{
  state:'reported',as_of:new Date(winterNoon).toISOString(),age_s:0,stale:false,
  items:[
   {name:'KT-22 Express',status:'open',minutes:54},
   {name:'Funitel',status:'wind hold'},
   {name:'Red Dog',status:'closed'},
   {name:'Summit Express',status:'scheduled'},
   {name:'Big Carpet',status:'open'},
   {name:'Ahsoka',status:'delayed'}
  ],
  runs:{items:[{name:'Mountain Run',status:'open'},{name:'Bullet',status:'closed'}]},
  ...changes
 }};
}
function queues(changes={}){
 return {queues:{
  at:new Date(winterNoon).toISOString(),open:true,simulated:false,
  lifts:[{id:10478713,model:6.5,minutes:41,windHold:false}],...changes
 }};
}
function receive(run,data){run('updateOperations('+JSON.stringify(data)+')')}

test('status.live maps both mountains and runs without inventing wait times',()=>{
 const run=app();
 receive(run,{statusLive:snapshot()});
 for(const [id,expected] of Object.entries({
   'kt-22':'open','gold-coast-funitel':'hold','red-dog-express':'closed',
   'summit-six':'scheduled','sun-daddy':'open',tucker:'delayed'
 })){
   const observation=run("reportFor('l-"+id+"')");
   assert.equal(observation.status,expected,id);
   assert.equal(observation.origin,'status.live');
   assert.equal(observation.minutes,null);
 }
 assert.equal(run("reports('l-kt-22')"),null);
 assert.equal(run("trailReport('t-mountain-run').status"),'open');
 assert.equal(run("trailReport('t-bullet').status"),'closed');
 assert.equal(run("trailReport('t-weasel-run')"),null);
 run('state.sample=true');
 assert.equal(run('currentRuns()'),null);
 run("state.sample=false;state.day='2027-01-11'");
 assert.equal(run('currentRuns()'),null);
 assert.equal(run("reportFor('l-kt-22')"),null);
});

test('Stale, foreign, unreported and empty snapshots cannot open lifts or runs',()=>{
 const run=app();
 for(const statusLive of [
  null,{}, {...snapshot(),resort:{id:'elsewhere'}},
  ...[{state:'missing'},{stale:true},{age_s:900},{age_s:-1},{as_of:null},
     {as_of:winterNoon-900000},{as_of:winterNoon+31000},{items:[]},
     {items:null},{items:Array(101).fill({name:'KT-22',status:'open'})}].map(snapshot)
 ]){
  receive(run,{statusLive});
  assert.equal(run('Object.keys(remote).length'),0);
  assert.equal(run('currentRuns()'),null);
 }
});

test('Unrecognized provider strings and duplicate run names cannot assign status',()=>{
 const run=app();
 const markup='<b data-demo="unsafe">Test</b>';
 receive(run,{statusLive:snapshot({
  items:[null,{name:markup,status:'open'},{name:'constructor',status:'open'},
   {name:'KT-22',status:markup},{name:'Funitel',status:'constructor'}],
  runs:{items:[{name:'Mountain Run',status:'open'},{name:'Mountain RUN',status:'closed'},
   {name:'Bullet',status:markup},{name:'Weasel Run',status:'open'}]}
 }),icecoast:[{name:markup,side:'Alpine',status:'open',observedAt:winterNoon}]});
 assert.equal(run('Object.keys(remote).length'),0);
 assert.ok(!run('liftList()').includes(markup));
 assert.equal(run("trailReport('t-mountain-run')"),null);
 assert.equal(run("trailReport('t-bullet')"),null);
 assert.equal(run("trailReport('t-weasel-run').status"),'open');
});

test('Fresh, correctly scoped Icecoast status overrides fallback feeds, behind Palisades',()=>{
 const run=app();
 const data={
  palisades:{timestamp:{lifts:winterNoon},lifts:{status:{'KT-22':'closed'}}},
  statusLive:snapshot(),
  icecoast:[
   {name:'KT-22',side:'Palisades',observedAt:winterNoon,status:'hold',minutes:13},
   {name:'Summit Six',side:'Alpine',observedAt:winterNoon,status:'open'},
   {name:'Red Dog',side:'Alpine',observedAt:winterNoon,status:'open'},
   {name:'Funitel',side:'Palisades',observedAt:winterNoon-900000,status:'open'}
  ]
 };
 run('board.resort=parseStatus('+JSON.stringify(data)+')');
 assert.equal(run("reportFor('l-kt-22').origin"),'Icecoast');
 assert.equal(run("reportFor('l-kt-22').status"),'hold');
 assert.equal(run("reportFor('l-kt-22').minutes"),null);
 assert.equal(run("reportFor('l-summit-six').origin"),'Icecoast');
 assert.equal(run("reportFor('l-red-dog-express').status"),'closed');
 assert.equal(run("reportFor('l-gold-coast-funitel').status"),'hold');
 data.palisadesReport=[{id:'l-kt-22',observedAt:winterNoon,status:'open',minutes:9}];
 run('board.resort=parseStatus('+JSON.stringify(data)+')');
 assert.equal(run("reportFor('l-kt-22').origin"),'Palisades');
 assert.equal(run("reports('l-kt-22').minutes"),10);
});

test('Forecasts require a reported opening and remain separate from resort and measured waits',()=>{
 const run=app();
 receive(run,{snowlist:queues()});
 assert.equal(run("reports('l-kt-22')"),null);
 receive(run,{statusLive:snapshot(),snowlist:queues()});
 const estimate=run("reports('l-kt-22')");
 assert.equal(estimate.forecast,true);
 assert.equal(estimate.minutes,5);
 assert.equal(run("measured('l-kt-22')"),null);
 assert.equal(run("reportFor('l-kt-22').minutes"),null);
 receive(run,{palisadesReport:[{id:'l-kt-22',observedAt:winterNoon,status:'open',minutes:10}]});
 assert.equal(run("reports('l-kt-22').minutes"),10);
 run("board.lifts['l-kt-22']={minutes:4,n:3,age:0};lastContact=Date.now()");
 assert.equal(run("reports('l-kt-22').minutes"),4);
 for(const status of ['hold','closed','delayed','scheduled']){
  receive(run,{palisadesReport:[{id:'l-kt-22',observedAt:winterNoon,status,minutes:9}]});
  assert.equal(run("reports('l-kt-22')"),null,status);
 }
});

test('Wind, simulation, closed queues, stale timestamps and unknown stations suppress forecasts',()=>{
 const run=app();
 receive(run,{statusLive:snapshot(),snowlist:queues()});
 assert.equal(run("reports('l-kt-22').forecast"),true);
 for(const changes of [{simulated:true},{simulated:null},{open:false},{at:winterNoon-900000},
   {lifts:null},{lifts:[]},...[
    {windHold:true},{windHold:null},{model:-1},{model:181},{model:'6'},{model:null},
    {id:0},{id:847810336},{id:1528608917}
   ].map(row=>({lifts:[{id:10478713,model:5,windHold:false,...row}]}))]){
  receive(run,{snowlist:queues(changes)});
  assert.equal(run('Object.keys(forecasts).length'),0,JSON.stringify(changes));
  assert.equal(run("reports('l-kt-22')"),null);
 }
 receive(run,{snowlist:queues({lifts:[{id:10478713,model:0,windHold:false}]})});
 assert.equal(run("reports('l-kt-22').minutes"),0);
});

test('A new app instance restores fresh lift, forecast and run data without renewing it',()=>{
 const storage={};
 receive(app(storage),{statusLive:snapshot(),snowlist:queues()});
 const warm=app(storage,winterNoon+120000);
 warm('restoreOperations()');
 assert.equal(warm("reportFor('l-kt-22').origin"),'status.live');
 assert.equal(warm("reports('l-kt-22').minutes"),5);
 assert.equal(warm("trailReport('t-mountain-run').time"),winterNoon);
 receive(warm,{});
 const expired=app(storage,winterNoon+900000);
 expired('restoreOperations()');
 assert.equal(expired("reportFor('l-kt-22')"),null);
 assert.equal(expired("forecastFor('l-kt-22',{status:'open',origin:'status.live'})"),null);
 assert.equal(expired('currentRuns()'),null);
});

function detailedReport(areas,overrides={}){
 const iso=new Date(winterNoon-240000).toISOString();
 return {snowy:{resorts:{palisades:{
  destinationKey:'palisades',mtnPowderFetchedAt:iso,
  lifts:{freshness:{state:'live',sourceStale:false,lastSuccessAt:iso,...overrides}},
  mtnPowder:{MountainAreas:areas}
 }}}}
}
const areas=[
 {Name:'Palisades Peak',Lifts:[{Id:595,Status:'Windy Conditions',WaitTime:0},{Id:603,Status:'Wind Hold'}],
  Trails:[{Name:'Rock Garden',Status:'Closed'}]},
 {Name:'Summit Peak',Lifts:[{Id:996,Status:'Open'},{Id:986,Status:'Open'},{Id:988,Status:'Closed'}],
  Trails:[{Name:'Rock Garden',Status:'Open'}]},
 {Name:'Scott/Lakeview Peak',Lifts:[{Id:987,Status:'Open'},{Id:990,Status:'Open to Mid-Station Only'}],Trails:[]}
];
test('Wa She Shu wind is distinct from scheduled, open and wind hold. Alpine partial service survives conflicting caches',()=>{
 const bag={}, run=app(bag);
 receive(run,{...detailedReport(areas),alpine:{lifts:{timestamp:winterNoon,status:{Roundhouse:'closed'}}}});
 assert.equal(run("reportFor('l-wa-she-shu').status"),'wind');
 assert.equal(run("reportFor('l-siberia-express').status"),'hold');
 assert.equal(run("reports('l-wa-she-shu')"),null);
 assert.equal(run("reportFor('l-roundhouse').status"),'open');
 assert.equal(run("reportFor('l-treeline-cirque').status"),'partial');
 assert.match(run("liftList()"),/Windy conditions/);
 assert.equal(run("currentRuns().rows.length"),1);
 assert.equal(run("trailReport('t-rock-garden').status"),'closed');
 const warm=app(bag,winterNoon+120000);
 warm("restoreOperations();state.side='Alpine';state.sort='open'");
 assert.equal(warm("reportFor('l-wa-she-shu').status"),'wind');
 assert.equal(warm("currentRuns().rows.length"),1);
 assert.equal(warm("trailReport('t-rock-garden-alpine').status"),'open');
 assert.match(warm('liftList()'),/Mid-station only/);
 assert.equal(warm("liftList().match(/data-lift=/g).length"),4);
 assert.equal(warm("liftList().includes('Sun Kid')"),false);
 receive(warm,{alpine:{lifts:{timestamp:winterNoon,status:{Roundhouse:'closed'}}}});
 assert.equal(warm("reportFor('l-roundhouse').status"),'open');
});
test('Old and degraded resort reports never imply access',()=>{
 for(const patch of [{sourceStale:true},{state:'stale'},{lastSuccessAt:'invalid'},{lastSuccessAt:new Date(winterNoon-901000).toISOString()}]){
   const run=app();receive(run,detailedReport(areas,patch));
   assert.equal(run('currentRuns()'),null);
   assert.equal(run("reportFor('l-roundhouse')"),null);
 }
});
test('One activity banner needs three riders after a non-open report, then expires without changing status',()=>{
 const run=app();
 receive(run,detailedReport(areas));
 run(`offline=false;lastContact=Date.now();board.date=today();
      let popups=[];globalThis.toast=m=>popups.push(m);
      const signal={n:2,at:Date.now(),since:Date.now()-1000};
      board.activity={'l-siberia-express':{queued:{n:4,minutes:8,age:2},uphill:signal}};
      board.lifts['l-siberia-express']={n:7,minutes:4,age:0};
      announceActivity()`);
 assert.equal(run('popups.length'),0);
 assert.equal(run("reports('l-siberia-express')"),null);
 assert.equal(run("activeSignals('l-siberia-express').queued.minutes"),null);
 run('board.unlocked=true;signal.n=3;signal.since=Date.now()-245000;announceActivity()');
 assert.equal(run('popups.length'),0);
 run('signal.since=Date.now()-10000;announceActivity();announceActivity()');
 assert.equal(run('popups.length'),1);
 assert.match(run("liftList()"),/Likely open/);
 assert.equal(run("reportFor('l-siberia-express').status"),'hold');
 assert.equal(run("activeSignals('l-siberia-express').queued.minutes"),8);
 assert.equal(run("movement('l-siberia-express',Date.now()+241000)"),null);
 run("remote['l-siberia-express'].status='open'");
 assert.equal(run("movement('l-siberia-express')"),null);
});
test('Activity upload strips route positions and keeps timing only for a current high-confidence queue',()=>{
 const run=app();
 run(`const candidate={liftId:'l-wa-she-shu',start:Date.now()-60000,end:Date.now(),seconds:60,quality:.87,partial:false,lat:40,name:'location'};
 const episode={...candidate,observedAt:Date.now(),boardedAt:Date.now()-30000,queueSec:60,riseM:28,progressM:120,durationSec:30};
 const payload=motionPayload({queue:candidate,ascents:[episode]},Date.now(),false)`);
 assert.equal(run("payload.queue.seconds"),60);
 assert.equal(run("payload.ascents[0].progressM"),120);
 assert.doesNotMatch(run('betaBody(payload)'),/lat|location|longitude|points/);
 assert.equal(run("Object.keys(motionPayload({queue:{...candidate,partial:true}},Date.now(),false)).length"),0);
 assert.equal(run("Object.keys(motionPayload({queue:candidate,ascents:[episode]},Date.now()+250000,false)).length"),0);
});

test('Wait colors use the same boundaries on the map, including a real zero and missing time',()=>{
 const run=app();
 assert.equal(run('state.mapMode'),'open');
 assert.equal(run('waitColor(null)'),'#607586');
 const colors=['#ffa448','#fc721b','#ed4312','#d32112','#a00620'];
 for(const [i,t] of [[0,0],[0,4],[1,5],[1,9],[2,10],[2,14],[3,15],[3,19],[4,20],[4,180]]){
   assert.equal(run('waitColor({minutes:'+t+'})'),colors[i]);
 }
 assert.equal(run("waitColor({minutes:null,band:'10–19 min'})"),colors[2]);
 assert.equal(run("waitColor({minutes:null,band:'20+ min'})"),colors[4]);
});

test('Freshness is independent for each lane, method and cohort, with no silent substitution',()=>{
 const run=app();
 run(`lastContact=Date.now()-4000;
   board.lifts['l-kt-22']={n:8,minutes:11,age:1,ttlMs:10000,lanes:{
    regular:{n:5,minutes:14,age:1,ttlMs:10000},single:{n:3,minutes:3,age:4,ttlMs:4000}},
    manual:{n:7,minutes:9,age:0,lanes:{single:{n:4,minutes:5,age:2},regular:{n:3,minutes:16,age:0}}}};`);
 assert.equal(run("measured('l-kt-22').minutes"),11);
 assert.equal(run("measured('l-kt-22').lane"),'all');
 const html=run("lineReadings(measured('l-kt-22'))");
 assert.match(html,/Regular.*5 skiers · GPS.*14 min/);
 assert.doesNotMatch(html,/Singles|Timers/);
 assert.doesNotMatch(html,/>3 min<|>16 min</);
 run("lastContact=Date.now()-10000");
 assert.equal(run("measured('l-kt-22')"),null);
 run("lastContact=Date.now()-120000");
 assert.equal(run("measured('l-kt-22')"),null);
});

test('Only labeled cohorts earn a lane name, and pending or held queues cannot color lift waits',()=>{
 const run=app();
 run(`lastContact=Date.now(); const rec={minutes:0,age:0,n:3};
   board.lifts['l-kt-22']={...rec,lanes:{single:rec,regular:{...rec,n:2}}}`);
 assert.equal(run("measured('l-kt-22').lane"),'single');
 assert.equal(run("lineReadings(measured('l-kt-22')).includes('Regular')"),false);
 assert.equal(run("reports('l-kt-22').minutes"),0);
 run("remote['l-kt-22']={status:'hold',origin:'Palisades',time:Date.now()}");
 assert.equal(run("waitColor(reports('l-kt-22'))"),'#607586');
 run("board.lifts={};remote={};board.date=today();offline=false;board.activity={'l-kt-22':{queued:{n:5,age:0,minutes:9}}}");
 assert.equal(run("activeSignals('l-kt-22').queued.n"),5);
 assert.equal(run("reports('l-kt-22')"),null);
});

test('GPS lane labels are per boarding and private until explicitly shared. Imports cannot contribute',()=>{
 const run=app();
 run(fs.readFileSync(path.resolve(__dirname,'../Web/record.js'),'utf8'));
 run(`const ride={liftId:'l-kt-22',end:Date.now(),seconds:240,quality:.9,date:today(),accepted:true,verified:true};
 const data={hits:[],waits:[ride]};offline=false;sessionName='Imported GPX';sessionKey='import-1'`);
 assert.equal(run('summaryPayload(data).waits.length'),0);
 run("sessionName='Recorded day';sessionKey='record-1';write('lineChoices',{[laneKey(ride)]:{lane:'single',share:false}})");
 assert.equal(run('gpsLane(ride)'),'single');
 assert.equal(run('summaryPayload(data).waits[0].lane'),'all');
 run("write('lineChoices',{[laneKey(ride)]:{lane:'single',share:true}})");
 assert.equal(run('summaryPayload(data).waits[0].lane'),'single');
 assert.equal(run('gpsReport({...ride,end:ride.end-1}).lane'),'all');
 run('ride.verified=false');
 assert.equal(run('summaryPayload(data).waits.length'),0);
});

function reviewApp(){
 const run=app();
 for(const file of ['sample','record','day','app'])run(fs.readFileSync(path.resolve(__dirname,'../Web/'+file+'.js'),'utf8'));
 return run
}
test('search groups every mapped trail once, under alphabetized lifts on the same side',()=>{
 const run=reviewApp();
 run("const groups=findGroups('', 'all'),ids=groups.flatMap(g=>g.runs.map(r=>r.id))");
 assert.equal(run("ids.length"),run('mountain.trails.length'));
 assert.equal(run('new Set(ids).size'),run('mountain.trails.length'));
 assert.equal(run("groups.length"),run('mountain.lifts.length'));
 assert.ok(run("groups.every(({l,runs},i)=>runs.every(t=>t.side===l.side&&grades[t.level]&&diff(t).includes('grade '+t.level))&&(!i||alphabetical(liftName(groups[i-1].l),liftName(l))<=0))"));
 const alpine=run("runRows(groups.find(g=>g.l.id==='l-alpine-bowl').runs)");
 assert.equal(alpine.match(/<strong>Alpine Bowl<\/strong>/g).length,1);
 assert.match(alpine,/3 sections/);
 assert.equal(alpine.match(/data-act="pick:t-alpine-bowl/g).length,3);
 assert.equal(run("findGroups('2nd west face','runs')[0].l.id"),'l-kt-22');
 assert.ok(run("findGroups('KT-22','all').some(g=>g.runs.some(t=>t.name==='2nd West Face'))"));
 assert.ok(run("findGroups('','lifts').every(g=>!g.runs.length)"));
});
test('sample shows repeat laps in the same and separate hours, once per place and descent',()=>{
 const run=reviewApp();
 run("const q=new SkiEngine(mountain,samplePoints(mountain)).summary(); state.track=q;state.sample=true;state.myPasses=true;sessionKey='sample';personalPasses=countsFromDevice(true).counts");
 assert.equal(run('atTime("all")'),7);
 assert.equal(run('atTime("t-easy-slider",9)'),2);
 assert.equal(run('atTime("t-mountain-run")'),2);
 for(const h of [10,11])assert.equal(run('atTime("t-mountain-run",'+h+')'),1);
 assert.match(run('dayInfo()'),/Lifts taken/);
 assert.equal(run('daySegments(q).length'),7);
 assert.match(run('dayInfo()'),/1 · Gold Coast Funitel/);
 assert.doesNotMatch(run('dayInfo()'),/Trails skied/);
 run("state.dayMode='trails'");
 assert.match(run('dayInfo()'),/myTraffic:t-mountain-run/);
 assert.equal(run('Object.keys(countsFromDevice().counts).length'),0);
 assert.equal(run('summaryPayload(q).hits.length'),0);
 run("state.day=sampleDate;sessionKey='record-one';state.sample=false;localCount(q);localCount(q);personalPasses=countsFromDevice().counts");
 assert.equal(run('atTime("all")'),7);
 assert.equal(run('atTime("t-easy-slider")'),2);
});
test('retry uses the same opaque recording ID and sends only counts by place and hour',()=>{
 const run=reviewApp();
 run("sessionKey='record-one';const first={lap:Date.now()-60000,date:today(),hour:11,trailId:'t-mountain-run'},q={hits:[first,{...first,hour:12},{...first,lap:Date.now()-30000}]},data=passPayload(q)");
 assert.match(run('data.recording'),/^[a-f0-9]{32}$/);
 assert.equal(run('passPayload(q).recording'),run('data.recording'));
 assert.equal(run('data.hits.filter(h=>h.trailId).length'),1);
 assert.equal(run('data.hits.find(h=>h.trailId).passes'),2);
 assert.ok(run("!JSON.stringify(data).includes('lap')"));
 assert.notEqual(run("sessionKey='record-two';passPayload(q).recording"),run('data.recording'));
});

test('round only outside estimates to five minutes across the list, details and map',()=>{
 const run=reviewApp();
 run("const id='l-kt-22';state.expanded=true");
 for(const [input,expected] of [[0,0],[2,0],[3,5],[7,5],[8,10],[12,10],[13,15],[178,180],[180,180],[null,null]]){
   receive(run,{palisadesReport:[{id:'l-kt-22',observedAt:winterNoon,status:'open',minutes:input}]});
   assert.equal(run('reportFor(id).minutes'),expected);
   assert.equal(run('reports(id)?.minutes??null'),expected);
 }
 run("board.resort={[id]:{time:Date.now(),status:'open',origin:'Palisades',minutes:13}}");
 assert.ok(run("liftList()").includes('~15<i>min'));
 assert.ok(run("liftInfo(feat[id])").includes('~15 min'));
 assert.equal(run("waitText(reports(id))"),'~15 min');
 run("lastContact=Date.now();board.lifts[id]={minutes:13,n:3,age:0}");
 assert.equal(run('reports(id).minutes'),13);
 const detail=run("liftInfo(feat[id])");
 assert.ok(detail.includes('>13 min<')&&detail.includes('>~15 min<'));
 run("board.lifts={};board.resort={};remote={}");
 assert.equal(run("reports(id)"),null);
 run("ownRides[id]={seconds:17*60,end:Date.now()}");
 assert.equal(run("reports(id).minutes"),17);
});
test('forecast rounding handles decimal midpoint and old whole-minute caches',()=>{
 const run=app();
 for(const [model,expected] of [[2.49,0],[2.5,5],[7.49,5],[7.5,10],[17.51,20]]){
   receive(run,{statusLive:snapshot(),snowlist:queues({lifts:[{id:10478713,model,windHold:false}]})});
   assert.equal(run("reports('l-kt-22').minutes"),expected);
 }
 run("forecasts['l-kt-22']={minutes:12,time:Date.now()}");
 assert.equal(run("reports('l-kt-22').minutes"),10);
});

test('obsolete handwritten readings cannot change lift status or wait times',()=>{
 const run=app({'st2-resort-notes':JSON.stringify({'l-kt-22':{status:'open',origin:'My note',time:winterNoon,minutes:17}})});
 assert.equal(run("reportFor('l-kt-22')"),null);
 receive(run,{statusLive:snapshot()});
 assert.equal(run("reports('l-kt-22')"),null);
 run("state.expanded=true;const toFeet=m=>Math.round(m*3.28)");
 const html=run("liftInfo(feat['l-kt-22'])");
 assert.doesNotMatch(html,/My note|Ikon|data-act="note:/i);
 assert.doesNotMatch(html,/Time my wait|timer:|Boarded/i);
});

test('zero resort and forecast waits show less than five, while GPS zero remains zero',()=>{
 const run=reviewApp();
 run("const id='l-kt-22';state.expanded=true");
 for(const source of [{palisadesReport:[{id:'l-kt-22',observedAt:winterNoon,status:'open',minutes:0}]},
   {statusLive:snapshot(),snowlist:queues({lifts:[{id:10478713,model:1.8,windHold:false}]})}]){
   run('remote={};forecasts={}');
   receive(run,source);
   assert.equal(run('waitText(reports(id))'),'<5 min');
   assert.equal(run('waitNumber(reports(id))'),'<5');
   assert.match(run('liftList()'),/>&lt;5<i>min/);
   assert.match(run('liftInfo(feat[id])'),/>&lt;5 min</);
   run('state.expanded=false');
   assert.match(run('liftInfo(feat[id])'),/>&lt;5 min</);
   run('state.expanded=true');
 }
 run("lastContact=Date.now();board.lifts[id]={n:3,minutes:0,age:0}");
 assert.equal(run('waitText(reports(id))'),'0 min');
 const detail=run('liftInfo(feat[id])');
 assert.ok(detail.includes('>0 min<')&&detail.includes('>&lt;5 min<'));
 assert.equal(run('waitText(null)'),'No estimate');
});
test('timer state from earlier builds cannot affect the list, day screen or GPS readings',()=>{
 const run=reviewApp();
 run("write('timer',{liftId:'l-kt-22',start:Date.now()});write('manual',[{liftId:'l-kt-22',seconds:80,end:Date.now()}])");
 assert.equal(run("reports('l-kt-22')"),null);
 assert.doesNotMatch(run("liftList()+dayInfo()"),/Timing since|Timed by hand|Time my wait|timer:/);
 assert.equal(run('typeof timerModal'),'undefined');
});
test('estimate provenance and the wait labels are independent of branding',()=>{
 const run=reviewApp();
 assert.equal(run("sourceName({})"),'Live Wait Time');
 assert.equal(run("sourceName({resort:true})"),'Resort Estimate');
 assert.equal(run("sourceName({forecast:true})"),'Forecast');
 assert.equal(run("sourceName({resort:true,ikon:true})"),'Ikon Estimate');
 assert.equal(run("typeof compare"),'undefined');
 run("state.sample=true;state.fromList=true");
 const html=run("liftInfo(feat['l-kt-22'])");
 assert.match(html,/Live Wait Time/);assert.match(html,/Ikon Estimate/);
 assert.doesNotMatch(html,/Compare lifts/);
});
test('five recent restarts give one tentative alert and a new open report confirms it',()=>{
 const run=app();
 run(`offline=false;lastContact=Date.now();board.date=today();
   const id='l-headwall-express',popups=[];globalThis.toast=m=>popups.push(m);
   remote[id]={status:'closed',time:Date.now()-40000,origin:'Snowy Roads'};
   const restart={n:4,at:Date.now(),since:Date.now()-5000};
   board.activity={[id]:{restart}};announceActivity()`);
 assert.equal(run('popups.length'),0);
 run('restart.n=5;announceActivity();announceActivity()');
 assert.equal(run('popups.join()'),'Headwall likely open');
 assert.equal(run('reportFor(id).status'),'closed');
 assert.equal(run('movement(id,Date.now()+55000)'),null);
 run("remote[id]={status:'open',time:Date.now(),origin:'Snowy Roads'};announceActivity();announceActivity()");
 assert.equal(run('popups.join()'),'Headwall likely open,Headwall has opened!');
 assert.equal(run('movement(id)'),null);
});
test('guest delay flags suppress old medians, disappear on expiry and never override holds',()=>{
 const run=app();
 run(`offline=true;lastContact=Date.now();board.date=today();board.publicWaits=board.unlocked=true;
 const id='l-kt-22', q={n:3,age:0,ttlMs:45000,minutes:8};
 board.activity={[id]:{queued:q}};board.lifts[id]={n:3,age:0,minutes:5};`);
 assert.equal(run('queueWarning(id)'),'Wait may be growing');
 assert.equal(run('reports(id)'),null);
 assert.equal(run('q.minutes=7;reports(id).minutes'),5);
 assert.equal(run('q.stalled=true;queueWarning(id)'),'Line may be stopped');
 assert.equal(run('lastContact-=45000;queueWarning(id)'),'');
 assert.equal(run("lastContact=Date.now();remote[id]={status:'hold',time:Date.now()};queueWarning(id)"),'');
});
test('My day defaults to actual lift segments, counts repeated rides and never invents a wait',()=>{
 const run=reviewApp();
 run(`const day=new SkiEngine(mountain,samplePoints(mountain)).summary();
   const first=day.segments.find(s=>s.type==='lift');
   day.segments.push({...first,start:day.end+1,end:day.end+1+first.durationSec*1000});
   state.track=day;state.sample=true;sessionKey='sample';day.waits=[]`);
 assert.equal(run("state.dayMode"),"lifts");
 assert.equal(run("daySegments(day).length"),8);
 assert.match(run("dayInfo()"),/8 · Gold Coast Funitel/);
 assert.doesNotMatch(run("dayInfo()"),/Trails skied|Walk-on/);
 run("state.focus=[first.startIndex,first.endIndex]");
 assert.match(run("dayInfo()"),/Play ride/);
 assert.match(run("dayInfo()"),/—<i><\/i><\/b><span>Line wait/);
 run("state.focus=null;mode='recording'");
 assert.match(run("dayInfo()"),/Lifts taken/);
 assert.doesNotMatch(run("dayInfo()"),/Play ride|Play day/);
 run("state.dayMode='trails'");
 assert.equal(run("daySegments(day).length"),7);
 assert.match(run("dayInfo()"),/Trails skied/);
});
