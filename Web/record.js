
'use strict';
let engine=null,mode='idle',watchId=null,replayer=null,dbPromise=null,shareWaits=false,shareHits=false,sessionName='',sessionKey=null,lastPush=0,pending=false,lastSaveAt=0,savedRecords=[],geoError='',lastSummary=0,gpsTimer;
function isTracking(){return mode!=='idle'}
const toFeet=n=>num(Math.round((n||0)*3.28084)), miles=n=>(n/1609.34).toFixed(2), mins=n=>Math.round(n/60),dur=n=>[Math.floor(n/3600),Math.floor(n%3600/60),Math.floor(n%60)].map(c=>String(c).padStart(2,'0')).join(':');
function dbEntry(method,key,value){
 if(!dbPromise)dbPromise=new Promise((ok,fail)=>{
   const req=indexedDB.open('st-days',1);req.onupgradeneeded=()=>req.result.createObjectStore('log');req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error)
 });
 return dbPromise.then(db=>new Promise((ok,fail)=>{
  let tx=db.transaction('log',method==='get'?'readonly':'readwrite'),store=tx.objectStore('log'),q=method==='put'?store.put(value,key):store[method](key);
  tx.oncomplete=()=>ok(q.result);tx.onerror=()=>fail(tx.error)
 }))
}
async function saveRecord(complete){
 const q=state.track;if(q?.preview||!q?.points.length||!sessionKey)return false;
 const rec={id:sessionKey,title:sessionName,t:q.start,vert:toFeet(q.verticalM),runs:q.runs.length,counted:RUN_VERSION,complete};
 try{
 await dbEntry('put',rec.id,q.points);
 let days=read('days',[]).filter(d=>d.id!==rec.id);days.unshift(rec);if(!write('days',days))throw Error('Cannot save index');lastSaveAt=Date.now();return true;
 }catch{toast('Could not save to this device. Export your GPX before leaving.')}
}
// Keep precise lap start times local. Only cumulative counts per hour
// and a random, date-scoped recording ID are eligible for upload.
// Descents that crossed no mapped run stay on this device as 'unnamed'.
function passBuckets(q,local=false){
 if(q?.preview)return [];
 const seen=new Set(), totals=new Map(), named=new Set(q.hits.filter(h=>h.trailId).map(h=>h.lap));
 function add(lap,spot,date,hour){
   const key=lap+'/'+spot;
   if(seen.has(key))return;
   seen.add(key);
   const bucket=date+'/'+spot+'/'+hour;
   if(!totals.has(bucket))totals.set(bucket,{date,hour,passes:0,...(spot==='all'?{whole:true}:spot==='unnamed'?{unnamed:true}:spot.startsWith('t-')?{trailId:spot}:{cellId:spot})});
   totals.get(bucket).passes++;
 }
 for(const hit of q.hits){
   if(!Number.isFinite(hit.lap))continue;
   const {date,hour}=SkiEngine.clock(hit.lap);
   add(hit.lap,'all',date,hour);
   if(local&&!named.has(hit.lap))add(hit.lap,'unnamed',date,hour);
   add(hit.lap,canonical(hit.trailId||hit.cellId),hit.date,hit.hour);
 }
 return [...totals.values()]
}
function passPayload(q){
 const hits=passBuckets(q).filter(h=>h.date===today());
 if(!hits.length)return {hits};
 const keys=read('passKeys',{}),key=today()+'/'+sessionKey;
 if(!keys[key]){
   const bytes=crypto.getRandomValues(new Uint8Array(16));
   keys[key]=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
   for(const id of Object.keys(keys))if(!id.startsWith(today()+'/'))delete keys[id];
   if(!write('passKeys',keys)){
     toast('Storage unavailable. Passes will stay on this device.');
     return {hits:[]}
   }
 }
 return {hits,recording:keys[key]}
}
// Counts are derived from the saved points. The stamp makes a day count again
// after detection improves, or when only part of it had been saved before.
const PASS_VERSION=3;
const passStamp=d=>PASS_VERSION+(d.complete===false?'/'+d.runs+'/'+d.vert:'');
function localCount(q,day={}){
 if(q?.preview||!q?.points?.length)return;
 const cache=read('passLog',{}),stamps=read('passStamps',{});cache[q.start]=passBuckets(q,true);
 stamps[q.start]=passStamp(day);
 if(write('passLog',cache))write('passStamps',stamps)
}
// Upgrade old local summaries from saved points without sharing anything.
async function rebuildPassLog(day){
 const saved=read('days',[]).filter(d=>SkiEngine.clock(d.t).date===day);
 const cache=read('passLog',{}),stamps=read('passStamps',{});
 for(const d of saved){
   if(Object.hasOwn(cache,d.t)&&stamps[d.t]===passStamp(d)||d.id===sessionKey&&isTracking())continue;
   const points=await dbEntry('get',d.id);
   if(points?.length&&read('days',[]).some(a=>a.id===d.id))localCount(new SkiEngine(mountain,points).summary(),d);
 }
}
// The log shows a run count saved with each day. Count older days again from
// their saved points after the way runs are counted changes.
const RUN_VERSION=1;
async function recountRuns(){
 for(const {id} of read('days',[]).filter(d=>d.counted!==RUN_VERSION)){
   if(isTracking())return;
   try{
     const points=await dbEntry('get',id);
     const runs=points?.length?new SkiEngine(mountain,points).summary().runs.length:null;
     write('days',read('days',[]).map(d=>d.id===id?{...d,runs:runs??d.runs,counted:RUN_VERSION}:d))
   }catch{}
   await new Promise(done=>setTimeout(done,50))
 }
 if(state.tab==='day'&&!state.track)render()
}
// A replay has no recording key. Leave the selected Tahoe date, traffic
// and live board untouched while the user explores the example.
function tryDay(){
 if(webEdition||state.tab!=='day'||state.track||isTracking())return;
 const q=new SkiEngine(mountain,samplePoints(mountain)).summary();
 state.expanded=false;
 navigateTrack({...q,preview:true,previousSide:state.side},null,'Sample');
}
function exitPreview(){
 if(!state.track?.preview)return;
 stopPlay();state.side=state.track.previousSide;state.track=null;
 state.focus=null;state.cursor=null;sessionName='';sessionKey=null
}
function navigateTrack(q,key,title){
 stopPlay();state.dayMode='all';sessionName=title;sessionKey=key;state.track=q;state.focus=null;state.cursor=null;state.sel=null;state.tab='day';state.open=true;
 const anchor=q.segments?.find(s=>s.liftId||s.trailIds?.length);
 if(anchor)state.side=feat[anchor.liftId||anchor.trailIds[0]]?.side||state.side;
 render();const inside=q.points.filter(p=>inMap([p.lng,p.lat])).map(p=>[p.lng,p.lat]);if(inside.length)atlas.fit(inside,.5);else atlas.home()
}
async function viewTrack(key){
 if(isTracking())return toast('Finish your active day first.');
 hideModal();
 try{
  const p=await dbEntry('get',key);if(!p?.length)throw Error('Day unavailable.');
  const q=new SkiEngine(mountain,p).summary();source(SkiEngine.clock(q.start).date);const saved=read('days',[]).find(d=>d.id===key);navigateTrack(q,key,saved?.title||'Saved day');localCount(q,saved);state.myPasses=true;sync()
 }catch(e){toast(e.message)}
}
async function importTrack(data){
 if(isTracking())return toast('Finish your active day first.');
 try{
 const pts=SkiEngine.fromGPX(data);
 if(!pts.some(p=>inMap([p.lng,p.lat])))throw Error('The file does not intersect the Tahoe map.');
 const q=new SkiEngine(mountain,pts).summary();
 if(q.points.length<2)throw Error('Not enough usable GPS fixes.');
 hideModal();source(SkiEngine.clock(q.start).date>today()?today():SkiEngine.clock(q.start).date);navigateTrack(q,'import-'+Date.now(),'Imported GPX');if(await saveRecord(true)){localCount(q);state.myPasses=true;sync();toast('Saved privately on this device.')}
 }catch(e){toast('Import failed. '+e.message)}
}
function downloadGPX(){
 if(state.track?.preview||!state.track?.points?.length)return;
 const payload=SkiEngine.toGPX(state.track.points),filename=`KT-Times-${SkiEngine.clock(state.track.start).date}.gpx`;
 if(nativeApp)return nativeApp.share(filename,payload);
 const url=URL.createObjectURL(new Blob([payload],{type:'application/gpx+xml'})),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function inMap(p){return p[0]>=-120.321&&p[0]<-120.21&&p[1]>=39.126&&p[1]<39.225}
function readySession(){
 stopPlay();state.dayMode='lifts';queueShared=false;engine=new SkiEngine(mountain);sessionKey='record-'+Date.now();sessionName='Recorded day';state.track=engine.summary();state.focus=null;state.cursor=null;state.sel=null;state.fix=null;lastPush=lastSummary=lastSaveAt=0;geoError='';mode='recording';state.open=true;state.expanded=false;state.tab='day';source();
}
function startGPS(){
 shareWaits=!!$('#agreeWait')?.checked;shareHits=!!$('#agreeVisits')?.checked;hideModal();readySession();render(true);if(nativeApp){nativeApp.start();setBackgroundSharing(shareWaits)}else beginWatch()
}
function beginWatch(){
 if(!navigator.geolocation)return trouble('This browser does not support GPS.');
 watchId=navigator.geolocation.watchPosition(receive,e=>trouble(e.code===1?'Location denied. Allow precise location or import a GPX file.':'Waiting for a GPS fix. Check location access.'),{enableHighAccuracy:true,maximumAge:1000,timeout:18000})
}
function trouble(msg){geoError=msg;toast(msg);if(engine&&!engine.points.length){if(watchId!==null)navigator.geolocation.clearWatch(watchId);watchId=null;mode='idle';engine=null;state.track=null}render()}
function receive(point){
 if(!engine||(mode!=='recording'&&!(nativeApp&&['paused','finishing'].includes(mode))))return;
 const result=engine.add(point);if(!result)return;
 geoError='';state.fix=[result.lng,result.lat];if(engine.points.length===1){if(inMap(state.fix))atlas.center(state.fix);else toast('Outside the resort map. Only private GPS stats are available.')}
 if(Date.now()-lastSummary<900){clearTimeout(gpsTimer);gpsTimer=setTimeout(snapshot,950)}else snapshot()
}
function gpsReport({liftId,end,seconds,quality}){
 return {liftId,end,seconds,quality,method:'gps'}
}
function snapshot(){
 if(!engine)return;const previousWaits=state.track?.waits?.filter(w=>w.verified).length||0;lastSummary=Date.now();state.track=engine.summary();if(typeof ownMeasurement==='function')ownMeasurement(state.track);
 if(Date.now()-lastSaveAt>15000)saveRecord(false);if(Date.now()-lastPush>=30000||state.track.ascents.at(-1)?.observedAt>lastPush)submitTrack(state.track,false);
 if(state.tab==='day'||state.tab==='lifts'&&state.track.waits.filter(w=>w.verified).length!==previousWaits||state.sel?.startsWith('l-')&&state.track.waits.filter(w=>w.verified).length!==previousWaits)refreshInfo();
 else if(state.tab==='traffic'){personalPasses=countsFromDevice().counts;if(privateTraffic())refreshInfo();else atlas.refresh()}else atlas.refresh()
}
async function submitTrack(q,force){
 if(!q||q.preview||sessionName!=='Recorded day'||!sessionKey?.startsWith('record-')||!(shareWaits||shareHits)||offline)return;const sid=sessionKey;if(pending){if(!force)return;await pending;if(sid!==sessionKey||!shareWaits&&!shareHits)return;}
 const {hits,recording}=shareHits&&(force||q.state!=='ski')?passPayload(q):{hits:[]},waits=shareWaits?q.waits.filter(w=>w.accepted&&w.verified&&!w.personal&&w.date===today()).slice(-128).map(gpsReport):[];
 const activity=shareWaits?motionPayload(q,Date.now(),force||mode!=='recording'):{};
 if(!hits.length&&!waits.length&&!Object.keys(activity).length)return;
 let done;pending=new Promise(resolve=>done=resolve);const sending=pending;lastPush=Date.now();
 try{await sendApi('POST',{hits,recording,waits,...activity});if(sessionKey===sid&&shareWaits)queueShared=!!activity.queue;sync()}catch(e){toast('Saved locally. '+e.message)}finally{if(pending===sending)pending=false;done()}
}
function pauseGPS(){if(!engine||mode==='finishing')return;
 if(mode==='recording'){mode='paused';engine.pause();if(nativeApp)nativeApp.pause();else if(watchId!==null)navigator.geolocation.clearWatch(watchId);watchId=null;snapshot()}
 else{mode='recording';if(nativeApp)nativeApp.resume();else beginWatch()}
 render()
}
// iOS holds back fixes for this page while the phone is locked. End the native
// recording first. It sends every remaining fix, then reports that it is idle,
// so ending right after unlocking cannot drop the last runs.
let finishTimer,finishCount;
function finishGPS(){
 if(!engine||mode==='finishing')return;
 if(!nativeApp)return endGPS();
 hideModal();mode='finishing';setBackgroundSharing(false);nativeApp.stop();render();toast('Saving the rest of your day…');
 finishCount=-1;clearInterval(finishTimer);
 finishTimer=setInterval(()=>{
  if(mode!=='finishing')return clearInterval(finishTimer);
  const count=engine.points.length+engine.rejected;
  if(count===finishCount)endGPS(false);
  finishCount=count
 },5000)
}
async function endGPS(stopNative=true){
 clearInterval(finishTimer);
 if(!engine)return;hideModal();clearTimeout(gpsTimer);
 if(watchId!==null)navigator.geolocation.clearWatch(watchId);watchId=null;mode='idle';
 const q=engine.summary(),finishedKey=sessionKey;if(typeof ownMeasurement==='function')ownMeasurement(q);engine=null;state.dayMode='all';state.focus=null;state.cursor=null;state.expanded=false;state.track=q.points.length?q:null;state.tab='day';state.open=true;state.sel=null;state.fix=null;
 if(nativeApp)setBackgroundSharing(false);
 if(stopNative&&nativeApp)nativeApp.stop();
 render(true);if(q.points.length){const geo=q.points.filter(p=>inMap([p.lng,p.lat])).map(p=>[p.lng,p.lat]);if(geo.length)atlas.fit(geo);else atlas.home();localCount(q);state.myPasses=true;const saved=await saveRecord(true);if(saved)toast('Day saved on this device.');if(sessionKey===finishedKey)await submitTrack(q,true);sync()}else toast('No GPS fixes to save.');
 if(!engine)shareWaits=shareHits=false;
}
function initNative(){
 if(!nativeApp)return;
 addEventListener('squaw-gps',e=>receive(e.detail));
 addEventListener('squaw-gpx',e=>importTrack(e.detail.text));
 let firstState=true;
 addEventListener('squaw-state',e=>{
  const {status,message}=e.detail,initial=firstState;
  firstState=false;
  if(mode==='finishing'&&(status==='recording'||status==='paused'))return;
  if(status==='recording'||status==='paused'){if(!engine)readySession();if(e.detail.session)sessionKey='record-'+e.detail.session;mode=status;render()}
  else if(status==='denied'||status==='error')trouble(message||'Location unavailable.');
  else if(status==='idle'&&engine)endGPS(false);
  // Never cover a recovered recording or open a tour when a day ends.
  else if(initial&&status==='idle'&&!read('welcomed',false)&&!isTracking()&&
          state.tab==='lifts'&&!$('#pop').open)showWelcome()
 });
 nativeApp.latest()
}
function stopPlay(){clearInterval(replayer);replayer=null}
function runFocus(i){
 stopPlay();const q=state.track;if(!q||isTracking())return;
 const r=daySegments(q)[i];
 state.focus=r?[r.startIndex,r.endIndex]:null;state.cursor=null;
 refreshInfo();atlas.fit((r?q.points.slice(r.startIndex,r.endIndex+1):q.points).map(p=>[p.lng,p.lat]),.85)
}
function updatePlayback(q){
 if($('#readout'))$('#readout').textContent=timeStr(q.points[state.cursor].t);
 if($('#playingPart'))$('#playingPart').textContent=dayPlayback(q);
 atlas.refresh()
}
function playDay(){
 if(replayer){stopPlay();return refreshInfo()}
 let q=state.track;if(!q)return;
 let [a,b]=state.focus||[0,q.points.length-1],step=Math.max(1,Math.ceil((b-a)/400));
 if(state.cursor==null||state.cursor>=b)state.cursor=a;
 replayer=setInterval(()=>{state.cursor=Math.min(b,(state.cursor??a)+step);if($('#position'))$('#position').value=state.cursor;updatePlayback(q);if(state.cursor>=b){stopPlay();refreshInfo()}},44);refreshInfo()
}


function summaryPayload(q){
 if(!q||q.preview||sessionName!=='Recorded day'||offline)return {hits:[],waits:[]};
 let {hits,recording}=passPayload(q),waits=q.waits.filter(w=>w.accepted&&w.verified&&!w.personal&&w.date===today()&&w.end<=Date.now()).map(gpsReport);
 return {hits,recording,waits}
}
function contributionPreview(){
 let {hits,waits}=summaryPayload(state.track);
 if(!hits.length&&!waits.length)return toast('No current-day data to share.');
 popup('share','Contribute to Today',`<p>Only share your own actual skiing. The original GPS file stays on this device. Each descent counts once per place. Resending a recording does not add extra laps.</p>${waits.length?check('shareW',`${waits.length} lift waits with boarding times`):''}${hits.length?check('shareH',`Pass counts by trail, area and hour`):''}<p>Aggregate waits may be visible publicly. Pass counts show in the app even if you’re the only one who shared, so others may be able to tell it was you. Withdraw today’s reports in Privacy. After the day ends only totals remain.</p>${btn('shareReport','Share selected data','share-2','dark wide')}<p id="feedback" role="status"></p>`)
}
async function shareSummary(){
 let {hits,recording,waits}=summaryPayload(state.track);
 if(!$('#shareW')?.checked)waits=[];
 if(!$('#shareH')?.checked)hits=[];
 if(!hits.length&&!waits.length){$('#feedback').textContent='Choose which observations to share.';return}
 try{await sendApi('POST',{hits,recording:hits.length?recording:undefined,waits});hideModal();source();render();toast('Shared with today’s board.')}catch(e){if($('#feedback'))$('#feedback').textContent=e.message}
}
