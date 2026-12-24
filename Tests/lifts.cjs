const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const winterNoon=Date.parse('2027-01-12T20:00:00Z');
function app(bag={},now=winterNoon){
 const c=vm.createContext({crypto:require('node:crypto').webcrypto,window:{},location:{protocol:'file:'},localStorage:{getItem:k=>bag[k],setItem:(k,v)=>bag[k]=v},matchMedia:()=>({matches:true}),console});
 vm.runInContext('Date.now=()=>'+now,c);
 c.window=c;for(const file of ['data','icons','engine','hours','board','icecoast','feeds','operations','activity','beta','panels','lifts']){
  vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../Web/'+file+'.js'),'utf8'),c);
 }
 return src=>vm.runInContext(src,c);
}
test('Lifts opens on Today without simulated values',()=>{
 const run=app();
 assert.equal(run('state.tab'),'lifts');
 assert.equal(run("typeof fakeBoard"),'undefined');
 assert.match(run('liftList()'),/KT-22/);
 assert.doesNotMatch(run('liftList()'),/class="bigwait"|Simulated|Sample day/i);
 assert.equal(run("reportFor('l-kt-22')"),null);
 assert.equal(run("reports('l-headwall-express')"),null);
 assert.equal(run("reports('l-siberia-express')"),null);
 run("state.side='Alpine'");
 assert.match(run('liftList()'),/Summit Six/);
 assert.equal(run("reports('l-kt-22')"),null);
});
test('No inferred openings, stale or unmapped observations',()=>{
 const run=app();
 receive(run,{icecoast:[ice('KT-22 Express'),ice('Funitel','hold'),ice('Fake'),ice('Summit Express','open','Alpine',winterNoon-86400000)]});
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
 receive(run,{icecoast:[ice()],snowlist:queues({lifts:[{id:10478713,model:15,windHold:false}]})});
 run("lastContact=Date.now()");
 assert.ok(run("reports('l-kt-22').forecast"));
 run("board.lifts['l-kt-22']={minutes:7,n:3,age:0,manual:{minutes:10,n:4,age:1}}");
 assert.equal(run("reports('l-kt-22').minutes"),7);
 assert.equal(run("reportFor('l-kt-22').minutes"),null);
 run("board.lifts['l-kt-22'].age=6");
 assert.equal(run("reports('l-kt-22').minutes"),15);
 run("board.lifts={};write('manual',[{liftId:'l-kt-22',end:Date.now(),method:'manual',seconds:420}])");
 assert.equal(run("measured('l-kt-22')"),null);
 run("ownRides['l-kt-22']={end:Date.now(),seconds:420}");
 assert.ok(run("measured('l-kt-22').own"));
 run("remote['l-kt-22'].status='hold'");
 assert.equal(run("reports('l-kt-22')"),null);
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
 const value={icecoast:[{side:'Palisades',name:'KT-22 Express',status:'open',observedAt:fakeTime}]};
 updateOperations(value); remote={};restoreOperations();`);
 assert.equal(run("remote['l-kt-22'].status"),'open');
 await run('syncResort()');
 assert.equal(run('resortStarted===fakeTime'),true);
 run("fakeTime+=300000;updateOperations({});");
 assert.equal(run("remote['l-kt-22'].status"),'open');
 run("fakeTime+=600000;restoreOperations()");
 assert.equal(run("reportFor('l-kt-22').time"),Date.parse('2027-01-12T14:00:00Z'));
 run("fakeTime+=86400000;restoreOperations()");
 assert.equal(run("Object.keys(remote).length"),0);
});

// Handwritten response shapes only. No network, wall clock or live skier data.
function ice(name='KT-22',status='open',side='Palisades',observedAt=winterNoon){
 return {name,status,side,observedAt}
}
function queues(changes={}){
 return {queues:{
  at:new Date(winterNoon).toISOString(),open:true,simulated:false,
  lifts:[{id:10478713,model:6.5,minutes:41,windHold:false}],...changes
 }};
}
function receive(run,data){run('updateOperations('+JSON.stringify(data)+')')}

test('Only scoped, fresh Icecoast rows can set status. Provider minutes never supply waits',()=>{
 const run=app();
 receive(run,{icecoast:[
   {...ice(),minutes:45},ice('KT-22','hold','Palisades',winterNoon-300000),
   ice('Summit Express','hold','Alpine'),ice('Wa She Shu','closed'),ice('Scott','open','Palisades'),
   ice('Red Dog','open','Palisades',winterNoon+60000),ice('Siberia','unknown'),
   ice('Gold Coast','open','Palisades',winterNoon-86400000),ice('<script>'),null
 ]});
 assert.equal(run('Object.keys(remote).length'),3);
 assert.equal(run("reportFor('l-kt-22').origin"),'Icecoast');
 assert.equal(run("reportFor('l-kt-22').status"),'open');
 assert.equal(run("reports('l-kt-22')"),null);
 assert.equal(run("reportFor('l-summit-six').status"),'hold');
 assert.equal(run("reportFor('l-wa-she-shu').status"),'closed');
});
test('Retired sources, including existing caches and earlier board versions, are ignored',()=>{
 const run=app();
 const old={status:'open',id:'l-kt-22',observedAt:winterNoon,minutes:11};
 receive(run,{palisadesReport:[old],snowyLifts:[old],palisades:{lifts:{status:{'KT-22':'open'},timestamp:winterNoon}},
   statusLive:{lifts:{state:'reported',age_s:0,stale:false,as_of:winterNoon,items:[old]}},snowlist:queues()});
 run("board.resort={'l-kt-22':{status:'open',time:Date.now(),origin:'Palisades',minutes:10}}");
 assert.equal(run("reportFor('l-kt-22')"),null);
 assert.equal(run("reports('l-kt-22')"),null);
 assert.equal(run('Object.keys(filterSaved(board.resort,Date.now())).length'),0);
 assert.doesNotMatch(run('liftList()'),/Snowy Roads|Liftie|Ikon Estimate|Resort Estimate/);
});
test('Forecasts require a reported opening and yield to measured waits',()=>{
 const run=app();
 receive(run,{snowlist:queues()});
 assert.equal(run("reports('l-kt-22')"),null);
 receive(run,{icecoast:[ice()],snowlist:queues()});
 const estimate=run("reports('l-kt-22')");
 assert.equal(estimate.forecast,true);
 assert.equal(estimate.minutes,5);
 assert.equal(run("measured('l-kt-22')"),null);
 assert.equal(run("reportFor('l-kt-22').minutes"),null);
 receive(run,{palisadesReport:[{id:'l-kt-22',observedAt:winterNoon,status:'open',minutes:10}]});
 assert.equal(run("reports('l-kt-22').minutes"),5);
 run("board.lifts['l-kt-22']={minutes:4,n:3,age:0};lastContact=Date.now()");
 assert.equal(run("reports('l-kt-22').minutes"),4);
 for(const status of ['hold','closed','delayed','scheduled']){
  receive(run,{icecoast:[ice('KT-22',status)]});
  assert.equal(run("reports('l-kt-22')"),null,status);
 }
});

test('Wind, simulation, closed queues, stale timestamps and unknown stations suppress forecasts',()=>{
 const run=app();
 receive(run,{icecoast:[ice()],snowlist:queues()});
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

test('A new app instance restores fresh Icecoast and Snowlist data without renewing it',()=>{
 const storage={};
 receive(app(storage),{icecoast:[ice()],snowlist:queues()});
 const warm=app(storage,winterNoon+120000);
 warm('restoreOperations()');
 assert.equal(warm("reportFor('l-kt-22').origin"),'Icecoast');
 assert.equal(warm("reports('l-kt-22').minutes"),5);

 receive(warm,{});
 const later=app(storage,winterNoon+900000);
 later('restoreOperations()');
 assert.equal(later("reportFor('l-kt-22').time"),winterNoon);
 assert.equal(later("reports('l-kt-22')"),null);
 const expired=app(storage,winterNoon+86400000);
 expired('restoreOperations()');
 assert.equal(expired("reportFor('l-kt-22')"),null);
 assert.equal(expired("forecastFor('l-kt-22',{status:'open',origin:'Icecoast'})"),null);

});

test('One activity banner needs three riders after a non-open report, then expires without changing status',()=>{
 const run=app();
 receive(run,{icecoast:[ice('Siberia','hold','Palisades',winterNoon-60000)]});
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

test('Old board responses display only the lift-wide estimate until it expires',()=>{
 const run=reviewApp();
 run(`lastContact=Date.now()-4000;
   board.lifts['l-kt-22']={n:8,minutes:11,age:1,ttlMs:10000,lanes:{
    regular:{n:5,minutes:14,age:1,ttlMs:10000},single:{n:3,minutes:3,age:4,ttlMs:4000}},
    manual:{n:7,minutes:9,age:0,lanes:{single:{n:4,minutes:5,age:2},regular:{n:3,minutes:16,age:0}}}};`);
 assert.equal(run("measured('l-kt-22').minutes"),11);
 assert.equal(run("measured('l-kt-22').lanes"),undefined);
 const html=run("state.fromList=true; liftInfo(feat['l-kt-22'])");
 assert.match(html,/Live Wait Time/);
 assert.doesNotMatch(html,/Regular|Singles|All lines|Unlabeled|>14 min<|>3 min<|>16 min</);
 run("lastContact=Date.now()-10000");
 assert.equal(run("measured('l-kt-22')"),null);
 run("lastContact=Date.now()-120000");
 assert.equal(run("measured('l-kt-22')"),null);
});

test('Legacy line details never appear, and held queues cannot color lift waits',()=>{
 const run=app();
 run(`lastContact=Date.now(); const rec={minutes:0,age:0,n:3};
   board.lifts['l-kt-22']={...rec,lanes:{single:rec,regular:{...rec,n:2}}}`);
 assert.equal(run("measured('l-kt-22').lane"),undefined);
 assert.doesNotMatch(run("liftList()"),/Singles|Regular|All lines/);
 assert.equal(run("reports('l-kt-22').minutes"),0);
 run("remote['l-kt-22']={status:'hold',origin:'Icecoast',time:Date.now()}");
 assert.equal(run("waitColor(reports('l-kt-22'))"),'#607586');
 run("board.lifts={};remote={};board.date=today();offline=false;board.activity={'l-kt-22':{queued:{n:5,age:0,minutes:9}}}");
 assert.equal(run("activeSignals('l-kt-22').queued.n"),5);
 assert.equal(run("reports('l-kt-22')"),null);
});

test('GPS uploads omit old line choices, imported rides and unverified waits',()=>{
 const run=app();
 run(fs.readFileSync(path.resolve(__dirname,'../Web/record.js'),'utf8'));
 run(`const ride={liftId:'l-kt-22',end:Date.now(),seconds:240,quality:.9,date:today(),accepted:true,verified:true};
 const data={hits:[],waits:[ride]};offline=false;sessionName='Imported GPX';sessionKey='import-1'`);
 assert.equal(run('summaryPayload(data).waits.length'),0);
 run("sessionName='Recorded day';sessionKey='record-1';ride.lane='single';write('lineChoices',{[ride.liftId+'@'+ride.end]:{lane:'single',share:true}})");
 assert.deepEqual(JSON.parse(run("JSON.stringify(summaryPayload(data).waits)")),[{liftId:'l-kt-22',end:winterNoon,seconds:240,quality:.9,method:'gps'}]);
 assert.equal(run("typeof chooseLane"),'undefined');
 run('ride.verified=false');
 assert.equal(run('summaryPayload(data).waits.length'),0);
});

function reviewApp(){
 const run=app();
 run(fs.readFileSync(path.join(__dirname,'../Web/day-preview.js'),'utf8'));
 for(const file of ['record','day','app'])run(fs.readFileSync(path.resolve(__dirname,'../Web/'+file+'.js'),'utf8'));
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
 run("const q=new SkiEngine(mountain,samplePoints(mountain)).summary(); state.track=q;state.day=SkiEngine.clock(q.start).date;state.myPasses=true;sessionKey='import-test';sessionName='Imported GPX';personalPasses=countsFromDevice().counts");
 assert.equal(run('atTime("all")'),7);
 assert.equal(run('atTime("t-easy-slider",9)'),2);
 assert.equal(run('atTime("t-mountain-run")'),2);
 for(const h of [10,11])assert.equal(run('atTime("t-mountain-run",'+h+')'),1);
 assert.match(run('dayInfo()'),/Day timeline/);
 assert.equal(run('daySegments(q).length'),14);
 assert.equal(run("daySegments(q).map(s=>s.type).join(',')"),Array(7).fill('lift,ski').join(','));
 assert.match(run('dayInfo()'),/myTraffic:t-mountain-run/);
 run("state.dayMode='lifts'");
 assert.match(run('dayInfo()'),/Lifts taken/);
 assert.doesNotMatch(run('dayInfo()'),/chooseLane|tagWait|Regular|Singles|Edit line|Which line/);
 assert.equal(run('daySegments(q).length'),7);
 assert.match(run('dayInfo()'),/1 · Gold Coast Funitel/);
 assert.doesNotMatch(run('dayInfo()'),/Runs skied/);
 run("state.dayMode='trails'");
 assert.match(run('dayInfo()'),/myTraffic:t-mountain-run/);
 assert.equal(run('Object.keys(read("passLog",{})).length'),0);
 assert.equal(run('summaryPayload(q).hits.length'),0);
 run("sessionKey='record-one';sessionName='Recorded day';localCount(q);localCount(q);personalPasses=countsFromDevice().counts");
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
   receive(run,{icecoast:[ice()],snowlist:queues({lifts:[{id:10478713,model:input,windHold:false}]})});
   assert.equal(run('reportFor(id).minutes'),null);
   assert.equal(run('reports(id)?.minutes??null'),expected);
 }
 receive(run,{icecoast:[ice()],snowlist:queues({lifts:[{id:10478713,model:13,windHold:false}]})});
 assert.ok(run("liftList()").includes('15<i>min'));
 assert.ok(run("liftInfo(feat[id])").includes('15 min'));
 assert.equal(run("waitText(reports(id))"),'15 min');
 assert.equal(run("waitNumber(reports(id))"),'15');
 assert.doesNotMatch(run("liftList()+liftInfo(feat[id])"),/[~≈]/);
 run("lastContact=Date.now();board.lifts[id]={minutes:13,n:3,age:0}");
 assert.equal(run('reports(id).minutes'),13);
 const detail=run("liftInfo(feat[id])");
 assert.ok(detail.includes('>13 min<')&&detail.includes('>15 min<'));
 run("board.lifts={};board.resort={};remote={}");
 assert.equal(run("reports(id)"),null);
 run("ownRides[id]={seconds:17*60,end:Date.now()}");
 assert.equal(run("reports(id).minutes"),17);
});
test('forecast rounding handles decimal midpoint and old whole-minute caches',()=>{
 const run=app();
 for(const [model,expected] of [[2.49,0],[2.5,5],[7.49,5],[7.5,10],[17.51,20]]){
   receive(run,{icecoast:[ice()],snowlist:queues({lifts:[{id:10478713,model,windHold:false}]})});
   assert.equal(run("reports('l-kt-22').minutes"),expected);
 }
 run("forecasts['l-kt-22']={minutes:12,time:Date.now()}");
 assert.equal(run("reports('l-kt-22').minutes"),10);
});

test('obsolete handwritten readings cannot change lift status or wait times',()=>{
 const run=app({'st2-resort-notes':JSON.stringify({'l-kt-22':{status:'open',origin:'My note',time:winterNoon,minutes:17}})});
 assert.equal(run("reportFor('l-kt-22')"),null);
 receive(run,{icecoast:[ice()]});
 assert.equal(run("reports('l-kt-22')"),null);
 run("state.expanded=true;const toFeet=m=>Math.round(m*3.28)");
 const html=run("liftInfo(feat['l-kt-22'])");
 assert.doesNotMatch(html,/My note|Ikon|data-act="note:/i);
 assert.doesNotMatch(html,/Time my wait|timer:|Boarded/i);
});

test('zero forecast waits show less than five, while GPS zero remains zero',()=>{
 const run=reviewApp();
 run("const id='l-kt-22';state.expanded=true");
 for(const source of [
   {icecoast:[ice()],snowlist:queues({lifts:[{id:10478713,model:1.8,windHold:false}]})}]){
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

 assert.equal(run("sourceName({forecast:true})"),'Palisades estimate');

 receive(run,{icecoast:[ice()],snowlist:queues({lifts:[{id:10478713,model:15,windHold:false}]})});
 assert.match(run("liftList()"),/Palisades estimate/);
 assert.equal(run("typeof compare"),'undefined');
 run("state.fromList=true");
 const html=run("liftInfo(feat['l-kt-22'])");
 assert.match(html,/Live Wait Time/);assert.match(html,/Palisades estimate/);
 assert.doesNotMatch(html,/Compare lifts/);
});
test('five recent restarts give one tentative alert and a new open report confirms it',()=>{
 const run=app();
 run(`offline=false;lastContact=Date.now();board.date=today();
   const id='l-headwall-express',popups=[];globalThis.toast=m=>popups.push(m);
   remote[id]={status:'closed',time:Date.now()-40000,origin:'Icecoast'};
   const restart={n:4,at:Date.now(),since:Date.now()-5000};
   board.activity={[id]:{restart}};announceActivity()`);
 assert.equal(run('popups.length'),0);
 run('restart.n=5;announceActivity();announceActivity()');
 assert.equal(run('popups.join()'),'Headwall likely open');
 assert.equal(run('reportFor(id).status'),'closed');
 assert.equal(run('movement(id,Date.now()+55000)'),null);
 run("remote[id]={status:'open',time:Date.now(),origin:'Icecoast'};announceActivity();announceActivity()");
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
 assert.equal(run("lastContact=Date.now();remote[id]={status:'hold',time:Date.now(),origin:'Icecoast'};queueWarning(id)"),'');
});
test('My day combines rides and descents by default, counts repeated rides and never invents a wait',()=>{
 const run=reviewApp();
 run(`const day=new SkiEngine(mountain,samplePoints(mountain)).summary();
   const first=day.segments.find(s=>s.type==='lift');
   day.segments.push({...first,start:day.end+1,end:day.end+1+first.durationSec*1000});
   state.track=day;sessionKey='record-test';day.waits=[]`);
 assert.equal(run("state.dayMode"),"all");
 assert.equal(run("daySegments(day).length"),15);
 run("state.dayMode='lifts'");
 assert.equal(run("daySegments(day).length"),8);
 assert.match(run("dayInfo()"),/8 · Gold Coast Funitel/);
 assert.doesNotMatch(run("dayInfo()"),/Runs skied|Walk-on/);
 run("state.focus=[first.startIndex,first.endIndex]");
 assert.match(run("dayInfo()"),/Play ride/);
 assert.match(run("dayInfo()"),/—<i><\/i><\/b><span>Line wait/);
 run("state.focus=null;mode='recording'");
 assert.match(run("dayInfo()"),/Lifts taken/);
 assert.doesNotMatch(run("dayInfo()"),/Play ride|Play day/);
 run("state.dayMode='trails'");
 assert.equal(run("daySegments(day).length"),7);
 assert.match(run("dayInfo()"),/Runs skied/);
});

test('The app checks exactly two public URLs without cookies, user data or API keys',async()=>{
 const run=app();
 const c=vm.createContext({location:{protocol:'https:'},matchMedia:()=>({matches:true}),console,AbortSignal});
 c.window=c;
 c.fetch=async (url,options)=>{
   assert.equal(options.credentials,'omit');
   assert.equal(options.referrerPolicy,'no-referrer');
   assert.equal(options.redirect,'error');
   assert.equal(options.headers,undefined);
   c.calls.push(url);
   const payload=url.endsWith('/api/status')?{icecoast:[ice()]}:queues();
   return new Response(JSON.stringify(payload));
 };
 c.calls=[];
 for(const file of ['data','icons','engine','hours','board','icecoast','feeds','operations']){
   vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../Web/'+file+'.js'),'utf8'),c);
 }
 const payload=await vm.runInContext('operationFeeds()',c);
 assert.deepEqual(c.calls,['https://kt-times-status.graysonflynn114.workers.dev/api/status','https://snowlist.org/api/resorts/palisades-tahoe/queues']);
 receive(run,payload);
 assert.equal(run("reports('l-kt-22').minutes"),5);
});
test('Snowlist never opens a lift and a stale or wrong-side report cannot unlock a forecast',()=>{
 const run=app();
 for(const row of [ice('KT-22','open','Alpine'),ice('KT-22','open','Palisades',winterNoon-86400000),ice('KT-22','closed')]){
   receive(run,{icecoast:[row],snowlist:queues()});
   assert.equal(run("reports('l-kt-22')"),null);
 }
});
test('An older report from today keeps status and estimates, shows its time and never alerts',()=>{
 const old=winterNoon-3*3600000;
 const stub="globalThis.toFeet=m=>Math.round(m*3.281);globalThis.nearList=()=>''";
 const run=app();run(stub);
 run("globalThis.toasts=[];globalThis.toast=t=>toasts.push(t)");
 receive(run,{icecoast:[ice('KT-22','open','Palisades',old)],snowlist:queues()});
 run('announceActivity()');
 assert.equal(run('toasts.length+recentOpenings.size'),0);
 assert.equal(run("reports('l-kt-22').minutes"),5);
 assert.match(run('liftList()'),/As of 9:00 AM PT/);
 assert.match(run("liftInfo(feat['l-kt-22'])"),/as of 9:00 AM/);
 // An old closure cannot hide what skiers are measuring now. A recent one does.
 const live="board.lifts['l-kt-22']={minutes:7,n:3,age:0};lastContact=Date.now();";
 const closed=app();closed(stub);
 receive(closed,{icecoast:[ice('KT-22','closed','Palisades',old)],snowlist:queues()});
 assert.equal(closed("reports('l-kt-22')"),null);
 assert.equal(closed(live+"reports('l-kt-22').minutes"),7);
 assert.match(closed("liftInfo(feat['l-kt-22'])"),/7 min/);
 receive(closed,{icecoast:[ice('KT-22','closed')]});
 assert.equal(closed(live+"reports('l-kt-22')"),null);
 // This morning's schedule allows an estimate once the day is underway, but never says Open.
 const due=app();
 receive(due,{icecoast:[ice('KT-22','scheduled','Palisades',old-3600000)],snowlist:queues()});
 assert.equal(due("reports('l-kt-22').forecast"),true);
 assert.equal(due("canRide(reportFor('l-kt-22'))||waitingToOpen(reportFor('l-kt-22'))"),false);
 assert.doesNotMatch(due('liftList()'),/Still to open/);
 receive(due,{icecoast:[ice('KT-22','scheduled')]});
 assert.equal(due("reports('l-kt-22')"),null);
});
test('Every name in the app resolves to one ID on its own mountain only',()=>{
 const run=app();
 assert.equal(run("mountain.lifts.every(l=>IceLifts.find(l.name,l.side)===l.id&&!IceLifts.find(l.name,l.side==='Alpine'?'Palisades':'Alpine'))"),true);
});

test('Combined replay follows the recorded order even with an unpaired descent or lift',()=>{
 const run=reviewApp();
 run("const q=new SkiEngine(mountain,samplePoints(mountain)).summary();state.track=q;sessionKey='record-test'");
 assert.equal(run("state.cursor=q.runs[0].startIndex+1;dayPlayback(q)"),'Skiing');
 assert.equal(run("state.cursor=riddenLifts(q)[1].startIndex+1;dayPlayback(q)"),'On lift');
 assert.equal(run("state.cursor=q.segments.find(s=>s.type==='wait').startIndex+1;dayPlayback(q)"),'In line');
 assert.equal(run("daySegments({...q,segments:[]}).length"),7);
 assert.equal(run("daySegments({...q,runs:[]}).length"),7);
 run("q.segments=q.segments.filter(s=>s!==riddenLifts(q)[0]);q.runs.pop();state.cursor=null");
 assert.equal(run("daySegments(q)[0].name"),"Easy Slider");
 assert.equal(run("daySegments(q).at(-1).name"),"KT-22");
 assert.equal(run("daySegments(q).length"),12);
 assert.match(run("dayInfo()"),/Run 1, Easy Slider/);
 assert.match(run("dayInfo()"),/Ride 1, Siberia Express/);
});

test('Day stats show time on lifts apart from time in line, live and in review',()=>{
 const run=reviewApp();
 run("const q=new SkiEngine(mountain,samplePoints(mountain)).summary();state.track=q");
 const lift=run("mins(q.liftSec)"),line=run("mins(q.waitSec)");
 assert.ok(lift>0&&lift!==line);
 const shown=html=>[...html.matchAll(/<b>([^<]*)<i>min<\/i><\/b><span>(In line|Lift time)</g)].map(m=>[m[2],+m[1]]);
 const expected=[['In line',line],['Lift time',lift]];
 assert.deepEqual(shown(run("dayInfo()")),expected);
 run("mode='recording'");
 assert.deepEqual(shown(run("dayInfo()")),expected);
 // One descent has no lift time of its own.
 run("mode='idle';state.focus=[q.runs[0].startIndex,q.runs[0].endIndex]");
 assert.deepEqual(shown(run("dayInfo()")),[]);
});

test('Lifts and Runs show matching totals, and one ride split by a stop is listed once',()=>{
 const run=reviewApp();
 run("const q=new SkiEngine(mountain,samplePoints(mountain)).summary();state.track=q");
 assert.match(run("dayInfo()"),/Lifts <span>7<\/span>[\s\S]*Runs <span>7<\/span>/);
 run("const s=q.segments.find(s=>s.type==='lift'),i=q.segments.indexOf(s),mid=(s.start+s.end)/2;q.segments=[...q.segments.slice(0,i),{...s,end:mid-60000,verticalM:50},{type:'rest',start:mid-60000,end:mid},{...s,start:mid,verticalM:60},{...s,liftId:null},...q.segments.slice(i+1)]");
 assert.equal(run("riddenLifts(q).length"),7);
 assert.equal(run("riddenLifts(q)[0].verticalM"),110);
 assert.equal(run("riddenLifts(q)[0].end===s.end&&riddenLifts(q)[0]===riddenLifts(q)[0]"),true);
 // A climb that matched no cable is still a ride.
 run("q.segments=[{...s,liftId:null,name:'Lift ride'},...q.segments.slice(i+4)]");
 assert.equal(run("riddenLifts(q).map(r=>r.name)[0]"),'Lift ride');
 assert.equal(run("riddenLifts(q).length"),7);
});

test('Lifts keeps descents visible, maps ride taps to the filtered list and opens descents in Both',()=>{
 const run=reviewApp();
 run("const q=new SkiEngine(mountain,samplePoints(mountain)).summary();state.track=q;state.dayMode='lifts';function act(action){return action}");
 assert.equal(run("daySegments(q).length"),7);
 assert.equal(run("dayMapSegments(q).length"),14);
 assert.equal(run("selectDaySegment(2)"),'run:1');
 assert.equal(run("state.dayMode"),'lifts');
 assert.equal(run("state.cursor=315;dayPlayback(q)"),'Skiing');
 assert.equal(run("selectDaySegment(11)"),'run:11');
 assert.equal(run("state.dayMode"),'all');
 assert.equal(run("q.runs.slice(-2).map(r=>r.primaryTrailId).join(',')"),'t-mountain-run,t-mountain-run');
 assert.equal(run("state.dayMode='trails';dayMapSegments(q).length"),7);
});
test('Gold Coast Face has nearby lift station endpoints, independent of status',()=>{
 const run=reviewApp();
 run('class Image {}');
 run(fs.readFileSync(path.resolve(__dirname,'../Web/map.js'),'utf8'));
 run("const stations=nearbyStations(feat['t-gold-coast-face'].path,mountain.lifts)");
 assert.equal(run('stations[0].lift.id'),'l-gold-coast-express');
 assert.equal(run('stations[0].end'),'top');
 assert.equal(run('stations[0].point===stations[0].lift.path.at(-1)'),true);
 assert.equal(run("stations.some(s=>s.lift.id==='l-emigrant'&&s.end==='base')"),true);
 assert.equal(run('stations.every(s=>s.nearest<=500)'),true);
});
test('Joining now takes priority, retains the actual wait and expires back to measured',()=>{
 const run=reviewApp();
 run(`offline=true; lastContact=Date.now(); const id='l-kt-22';
 const raw={unlocked:true,date:today(),counts:{},lifts:{[id]:{age:1,n:6,minutes:9,band:"5–9 min",ttlMs:120000,
   prediction:{minutes:13,ttlMs:35000,extra:"do not render"}}}};
 board={...betaCleanBoard(raw,today()),publicWaits:true};state.fromList=true;`);
 assert.equal(run("waitText(reports(id))"),'13 min');
 assert.equal(run("waitNumber(reports(id))"),'13');
 assert.doesNotMatch(run("liftList()+liftInfo(feat[id])"),/[~≈]/);
 assert.equal(run("waitText(measured(id))"),'9 min');
 assert.equal(run("activityLabel(id)"),'Line growing');
 assert.match(run("liftList()"),/Joining now/);
 assert.match(run("liftInfo(feat[id])"),/Joining now · 13 min[\s\S]*Live Wait Time[\s\S]*9 min/);
 assert.equal(run("JSON.stringify(board).includes('do not render')"),false);
 assert.equal(run("lastContact-=35000;reports(id).minutes"),9);
 assert.equal(run("lastContact=Date.now();board.activity[id]={queued:{n:3,age:0,ttlMs:35000,minutes:13,stalled:true}};reports(id)"),null);
 assert.equal(run("board.activity={};remote[id]={status:'hold',time:Date.now(),origin:'Icecoast'};reports(id)"),null);
 for(const bad of [{minutes:-5,ttlMs:60000},{minutes:19,ttlMs:60001},{minutes:3.1,ttlMs:40000},{}]){
   assert.equal(run("raw.lifts[id].prediction="+JSON.stringify(bad)+";betaCleanBoard(raw,today()).lifts[id].prediction"),undefined);
 }
});
// The ski day chooser links to the same My Day replay so App Review can find it.
test('the only sample content is the My Day replay',()=>{
 const dir=path.resolve(__dirname,'../Web');
 for(const name of fs.readdirSync(dir)){
   assert.doesNotMatch(name,/^(sample|track)\.js$|\.gpx$/i);
   if(!/\.(js|html)$/.test(name))continue;
   const source=fs.readFileSync(path.join(dir,name),'utf8');
   assert.doesNotMatch(source,/state\.sample|sampleTrack|fakeBoard|alertDemo/i);
   if(!['day.js','app.js'].includes(name))assert.doesNotMatch(source,/try sample|sample day/i);
   if(name==='app.js')assert.equal((source.match(/sample day/ig)||[]).length,1);
   if(!['record.js','day-preview.js'].includes(name))assert.doesNotMatch(source,/samplePoints/);
 }
});
test('My Day preview leaves the selected date, saved recordings, waits and traffic intact',async()=>{
 const run=reviewApp();
 run(`globalThis.atlas={fit(){}};
   render=()=>{};stopPlay=()=>{};
   state.tab='day';state.side='Alpine';offline=false;
   state.day='2026-02-14';
   const before=board;
   write('days',[{id:'record-real',t:Date.now(),title:'Recorded day',runs:1,complete:true}]);
   write('passLog',{earlier:[{date:state.day,hour:11,passes:2}]});
   tryDay()`);
 assert.equal(run("state.track.preview&&state.track.runs.length"),7);
 assert.equal(run("state.day"),'2026-02-14');
 assert.equal(run("before===board"),true);
 assert.equal(run("countsFromDevice().counts.all.total"),2);
 assert.equal(run("sessionKey"),null);
 assert.equal(await run("saveRecord(true)"),false);
 assert.equal(run("localCount(state.track);Object.keys(read('passLog',{})).length"),1);
 assert.equal(run("summaryPayload(state.track).waits.length+passBuckets(state.track).length"),0);
 assert.doesNotMatch(run("dayInfo()"),/Export GPX|Review my passes|Share summary|Delete this day|Saved days/);
 run('exitPreview()');
 assert.equal(run("state.track"),null);
 assert.equal(run('state.side'),'Alpine');
 assert.match(run('dayInfo()'),/Try sample[\s\S]*history:record-real/);
});
test('Morning lifts say Scheduled and keep their opening times',()=>{
 const morning=Date.parse('2027-01-12T15:30:00Z');
 const run=app({},morning);
 const row=(name,status,extra={})=>({side:'Palisades',name,status,observedAt:morning,...extra});
 receive(run,{icecoast:[
  row('KT-22 Express','scheduled',{opens:540,closes:960}),
  row('Funitel','scheduled',{opens:510}),
  row('Siberia','delayed',{opens:540}),
  row('Headwall','scheduled'),
  row('Red Dog','closed',{opens:600,closes:960}),
  row('Big Blue','open',{opens:510}),
  row('Exhibition','scheduled',{opens:1500}),
  row('Belmont','scheduled',{opens:700,closes:600})
 ]});
 assert.equal(run("reportFor('l-kt-22').opens"),540);
 assert.equal(run("reportFor('l-kt-22').closes"),960);
 assert.equal(run("reportFor('l-exhibition').opens"),undefined);
 assert.equal(run("reportFor('l-belmont').opens"),undefined);
 // Each lift says Scheduled in its own row, in the same place and format as Open.
 const html=run('liftList()');
 const shown=id=>html.match(new RegExp('data-lift="'+id+'"[\\s\\S]*?</button>'))[0];
 assert.match(shown('l-kt-22'),/<span class="status scheduled">Scheduled<\/span>/);
 assert.match(shown('l-big-blue-express'),/<span class="status open">Open<\/span>/);
 assert.doesNotMatch(html,/Scheduled this morning|Opens \d/);
 // The saved copy keeps the schedule across a relaunch.
 const bag={};
 receive(app(bag,morning),{icecoast:[row('KT-22 Express','scheduled',{opens:540})]});
 assert.equal(app(bag,morning)("restoreOperations();reportFor('l-kt-22').opens"),540);
});
test('Lifts waiting to open are labeled for the map',()=>{
 const morning=Date.parse('2027-01-12T15:30:00Z');
 const run=app({},morning);
 const row=(name,status,extra={})=>({side:'Palisades',name,status,observedAt:morning,...extra});
 receive(run,{icecoast:[row('KT-22 Express','scheduled',{opens:540}),row('Siberia','delayed'),row('Headwall','scheduled'),row('Red Dog','closed',{opens:420}),row('Big Blue','open')]});
 assert.equal(run("opensLabel(reportFor('l-kt-22'))"),'Opens 9:00 AM');
 assert.equal(run("opensLabel(reportFor('l-siberia-express'))"),'Delayed');
 assert.equal(run("opensLabel(reportFor('l-headwall-express'))"),'Scheduled');
 assert.equal(run("waitingToOpen(reportFor('l-red-dog-express'))"),false);
 assert.equal(run("waitingToOpen(reportFor('l-big-blue-express'))"),false);
});
test('one skier is enough for a community count',()=>{
 const run=app();
 run("globalThis.b=betaCleanBoard({date:today(),unlocked:true,counts:{},lifts:{},passes:{'t-arete':{total:1,hours:{10:1}},all:{total:2,hours:{10:1,11:1}},'t-nose':{total:0,hours:{}}}},today())");
 assert.equal(run("JSON.stringify(b.passes)"),'{"t-arete":{"total":1,"hours":{"10":1}},"all":{"total":2,"hours":{"10":1,"11":1}}}');
});
test('Traffic opens on your own passes and lists every run you skied',()=>{
 const run=reviewApp();
 run("const q=new SkiEngine(mountain,samplePoints(mountain)).summary();state.day=SkiEngine.clock(q.start).date;state.tab='traffic';offline=false");
 assert.equal(run('privateTraffic()'),false,'no passes yet, so the community shows');
 run("state.track=q;sessionKey='import-test';personalPasses=countsFromDevice().counts");
 assert.equal(run('privateTraffic()'),true);
 const html=run('trafficInfo()');
 assert.match(html,/Runs you skied/);
 const skied=run("[...new Set(q.hits.filter(h=>h.trailId).map(h=>feat[canonical(h.trailId)].name))]");
 assert.ok(skied.length>8);
 for(const name of skied)assert.ok(html.includes('<strong>'+run('esc')(name)+'</strong>'),name);
 run('state.myPasses=false');
 assert.doesNotMatch(run('trafficInfo()'),/Runs you skied/);
 // A descent on no named run is still visible, and never uploaded.
 run("state.myPasses=null;state.track={start:1,points:[1],hits:[{lap:q.start,cellId:'1_1',date:state.day,hour:9}]};personalPasses=countsFromDevice().counts");
 assert.match(run('trafficInfo()'),/Off the named runs/);
 assert.ok(run('passBuckets(state.track).every(h=>!h.unnamed)'));
});
test('saved days are counted again after detection improves or a partial save grows',async()=>{
 const run=reviewApp();
 run("const pts=samplePoints(mountain),day=SkiEngine.clock(pts[0].t).date;state.track=null;dbEntry=async()=>pts;write('days',[{id:'record-a',t:pts[0].t,runs:7,vert:'1',complete:true}]);write('passLog',{[pts[0].t]:[]})");
 await run('rebuildPassLog(day)');
 assert.ok(run("read('passLog',{})[pts[0].t].length")>20);
 run("let reads=0;dbEntry=async()=>{reads++;return pts}");
 await run('rebuildPassLog(day)');
 assert.equal(run('reads'),0);
 run("write('days',[{id:'record-a',t:pts[0].t,runs:3,vert:'1',complete:false}])");
 await run('rebuildPassLog(day)');
 assert.equal(run('reads'),1);
});

test('The resort feed leads, Icecoast fills gaps, and each is credited',()=>{
 const run=app(),resort=(name,status,extra={})=>({side:'Palisades',name,status,observedAt:winterNoon-60000,...extra});
 receive(run,{icecoast:[ice('KT-22','closed'),ice('Murphy','open')],resort:[resort('KT-22 Express','open',{opens:540,closes:960})]});
 assert.equal(run("reportFor('l-kt-22').status"),'open');
 assert.equal(run("reportFor('l-kt-22').origin"),'Palisades Tahoe');
 assert.equal(run("reportFor('l-murphy').origin"),'Icecoast');
 // A newer Icecoast copy on the community board cannot override it either.
 run("board.resort=parseStatus({icecoast:["+JSON.stringify(ice('KT-22','closed'))+"]})");
 assert.equal(run("reportFor('l-kt-22').status"),'open');
 assert.match(run('liftList()'),/Lift status via <a[^>]+palisadestahoe\.com[^>]+>Palisades Tahoe<\/a> · <a[^>]+icecoast/);
 // Once the resort report is old, a fresh Icecoast report takes over.
 const late=app();
 receive(late,{icecoast:[ice('KT-22','hold')],resort:[resort('KT-22 Express','open',{observedAt:winterNoon-20*60000})]});
 assert.equal(late("reportFor('l-kt-22').status"),'hold');
});
test('Mid-station status and planned hours survive a relaunch',()=>{
 const bag={};
 receive(app(bag),{resort:[{side:'Alpine',name:'Treeline Cirque',status:'partial',observedAt:winterNoon},{side:'Palisades',name:'Red Dog',status:'scheduled',planned:true,opens:780,closes:960,observedAt:winterNoon}]});
 const run=app(bag);run('restoreOperations()');
 assert.equal(run("reportFor('l-treeline-cirque').status"),'partial');
 assert.equal(run("reportFor('l-red-dog-express').planned"),true);
 assert.match(run('liftList()'),/status scheduled/);
});
test('Reaching the posted hour or switching provider never announces an opening',()=>{
 const step=(first,second)=>{
  const run=app();run("globalThis.toasts=[];globalThis.toast=t=>toasts.push(t);globalThis.t0=Date.now()");
  receive(run,first);run('announceActivity();Date.now=()=>t0+300000');
  receive(run,second);run('announceActivity()');
  return run('toasts.length')
 };
 const row=(status,time,extra={})=>({side:'Palisades',name:'KT-22 Express',status,observedAt:time,...extra}),next=winterNoon+300000;
 assert.equal(step({resort:[row('scheduled',winterNoon,{planned:true})]},{resort:[row('open',next)]}),0);
 assert.equal(step({icecoast:[row('scheduled',winterNoon)]},{resort:[row('open',next)]}),0);
 assert.equal(step({resort:[row('hold',winterNoon)]},{resort:[row('open',next)]}),1);
});
test('After closing, Lifts shows the resort’s plan for the next day',()=>{
 const evening=Date.parse('2027-01-13T01:30:00Z');// Tue Jan 12, 5:30 PM PT
 const posted=Date.parse('2027-01-13T00:23:00Z');
 const plan={date:'2027-01-13',posted,lifts:[
  {name:'KT-22 Express',side:'Palisades',status:'scheduled',opens:540,closes:960},
  {name:'Siberia Express',side:'Palisades',status:'closed'},
  {name:'Base to Base Gondola to Alpine',side:'Palisades',status:'scheduled',opens:525,closes:960},
  {name:'Fake',side:'Palisades',status:'scheduled'},
  {name:'Summit Six',side:'Alpine',status:'scheduled',opens:540,closes:960}]};
 const bag={},run=app(bag,evening);
 run('globalThis.document={querySelector:()=>null}; globalThis.refreshInfo=()=>{}');
 assert.equal(run('planMode()'),true);
 assert.match(run('liftList()'),/Tomorrow’s lifts not posted yet/);
 run('savePlan('+JSON.stringify(plan)+')');
 assert.equal(run("reportFor('l-kt-22').status"),'scheduled');
 assert.equal(run("reportFor('l-kt-22').opens"),540);
 assert.equal(run("reportFor('l-siberia-express').status"),'closed');
 assert.equal(run("reportFor('l-headwall-express')"),null);
 assert.equal(run("waitingToOpen(reportFor('l-kt-22'))"),true);
 assert.equal(run("isUnavailable(reportFor('l-kt-22'))"),true);
 const html=run('liftList()');
 assert.match(html,/Tomorrow · Wed, Jan 13/);
 assert.match(html,/2 lifts on this side scheduled, posted at 4:23 PM PT/);
 assert.match(html,/Tomorrow · Posted 4:23 PM PT/);
 assert.match(html,/of \d+ scheduled/);
 assert.doesNotMatch(html,/class="bigwait"/);
 // A plan for another day is never shown, and the saved copy survives a relaunch.
 run("savePlan({...JSON.parse('"+JSON.stringify(plan).replace(/'/g,"\\'")+"'),date:'2027-01-14'})");
 assert.equal(run("nextPlan.date"),'2027-01-13');
 const night=app(bag,Date.parse('2027-01-13T11:00:00Z'));// 3 AM PT Wed
 night('globalThis.document={querySelector:()=>null}; globalThis.refreshInfo=()=>{}');
 night('restorePlan()');
 assert.equal(night("reportFor('l-kt-22').status"),'scheduled');
 assert.match(night('liftList()'),/Today · Wed, Jan 13/);
 assert.match(night('liftList()'),/Today · Posted/);
 // Once the morning checks begin, live reports take over.
 const morning=app(bag,Date.parse('2027-01-13T14:30:00Z'));// 6:30 AM PT
 morning('restorePlan()');
 assert.equal(morning('planMode()'),false);
 assert.equal(morning("reportFor('l-kt-22')"),null);
});
test('Tomorrow’s plan keeps lifts the resort expects weather to delay or hold',()=>{
 const evening=Date.parse('2027-01-13T02:40:00Z');// Tue Jan 12, 6:40 PM PT
 const plan={date:'2027-01-13',posted:Date.parse('2027-01-13T02:39:00Z'),lifts:[
  {name:'KT-22 Express',side:'Palisades',status:'scheduled',opens:540,closes:960},
  {name:'Headwall Express',side:'Palisades',status:'delayed',weather:true,opens:540,closes:960},
  {name:'Aerial Tram',side:'Palisades',status:'hold',opens:540,closes:960}]};
 const bag={},run=app(bag,evening);
 run('globalThis.document={querySelector:()=>null}; globalThis.refreshInfo=()=>{}');
 run('savePlan('+JSON.stringify(plan)+')');
 assert.equal(run("reportFor('l-headwall-express').status"),'delayed');
 assert.equal(run("reportFor('l-headwall-express').weather"),true);
 assert.equal(run("reportFor('l-headwall-express').opens"),540);
 assert.equal(run("reportFor('l-aerial-tram').status"),'hold');
 assert.equal(run("opensLabel(reportFor('l-headwall-express'))"),'Anticipated weather impact');
 const html=run('liftList()');
 assert.match(html,/Anticipated weather impact/);
 assert.match(html,/On hold/);
 const again=app(bag,evening);again('restorePlan()');
 assert.equal(again("reportFor('l-headwall-express').weather"),true);
});
test('Live resort rows keep the weather impact note',()=>{
 const run=app();
 receive(run,{resort:[{side:'Palisades',name:'Headwall Express',status:'delayed',weather:true,observedAt:winterNoon}]});
 assert.equal(run("reportFor('l-headwall-express').weather"),true);
 assert.match(run("statusHtml(reportFor('l-headwall-express'))"),/Anticipated weather impact/);
});
test('A resort status we have never seen shows in the resort’s words, not as No report',()=>{
 const run=app();
 receive(run,{resort:[
  {side:'Palisades',name:'KT-22 Express',status:'unknown',label:'Mechanical review',observedAt:winterNoon},
  {side:'Palisades',name:'Aerial Tram',status:'hold',label:'Wind hold',observedAt:winterNoon},
  {side:'Palisades',name:'Headwall Express',status:'unknown',label:'<script>',observedAt:winterNoon}],
  icecoast:[ice('Headwall','open','Palisades',winterNoon-60000)]});
 assert.equal(run("reportFor('l-kt-22').status"),'unknown');
 assert.match(run("statusHtml(reportFor('l-kt-22'))"),/Mechanical review/);
 assert.match(run("statusHtml(reportFor('l-aerial-tram'))"),/Wind hold/);
 // A readable Icecoast status wins over a resort status we can't read.
 assert.equal(run("reportFor('l-headwall-express').status"),'open');
 assert.equal(run("reportFor('l-headwall-express').label"),undefined);
 assert.doesNotMatch(run('liftList()'),/<script>/);
 // The same in tomorrow’s plan.
 const evening=Date.parse('2027-01-13T02:40:00Z'),r2=app({},evening);
 r2('globalThis.document={querySelector:()=>null}; globalThis.refreshInfo=()=>{}');
 r2('savePlan('+JSON.stringify({date:'2027-01-13',posted:evening-60000,lifts:[
  {name:'KT-22 Express',side:'Palisades',status:'unknown',label:'Not posted yet'},
  {name:'Siberia Express',side:'Palisades',status:'delayed',weather:true,opens:540,closes:960}]})+')');
 assert.match(r2("statusHtml(reportFor('l-kt-22'))"),/Not posted yet/);
 assert.match(r2("statusHtml(reportFor('l-siberia-express'))"),/Anticipated weather impact/);
});
test('The label the server sends reads in full, word for word',()=>{
 const run=app();
 receive(run,{resort:[{side:'Palisades',name:'Headwall Express',status:'delayed',label:'Anticipated weather impact',observedAt:winterNoon}]});
 assert.match(run("statusHtml(reportFor('l-headwall-express'))"),/>Anticipated weather impact</);
 assert.equal(run("opensLabel(reportFor('l-headwall-express'))"),'Anticipated weather impact');
});
test('An open lift in windy conditions stays open, keeps its estimate and shows the note',()=>{
 const run=app();
 receive(run,{resort:[{side:'Palisades',name:'KT-22 Express',status:'open',note:'Windy conditions',observedAt:winterNoon}],snowlist:queues({lifts:[{id:10478713,model:15,windHold:false}]})});
 assert.equal(run("canRide(reportFor('l-kt-22'))"),true);
 assert.equal(run("reports('l-kt-22').minutes"),15);
 const html=run('liftList()');
 assert.match(html,/class="liftNote">Windy conditions</);
 assert.match(html,/class="bigwait"/);
 // A note on a lift that isn't open is dropped.
 receive(run,{resort:[{side:'Palisades',name:'Siberia Express',status:'closed',note:'Windy conditions',observedAt:winterNoon}]});
 assert.equal(run("reportFor('l-siberia-express').note"),undefined);
});
