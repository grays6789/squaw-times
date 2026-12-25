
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
const passBuckets=(q,local=false)=>q?.preview?[]:SkiEngine.passes(q,canonical,local);
// The background upload counts passes under the same code as this page.
function adoptPassKey(recording){
 if(!/^[a-f0-9]{32}$/.test(recording||''))return;
 const keys=read('passKeys',{}),key=today()+'/'+sessionKey;
 if(keys[key]!==recording)write('passKeys',{...keys,[key]:recording})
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
const PASS_VERSION=5;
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
const RUN_VERSION=2;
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
// Automatic start lives in the iPhone app. The page only shows and changes it.
let autoStart=null,nativeSession='',startsAt=0;
// Nothing counts before 9 AM in Tahoe. The iPhone app waits by itself.
const tooEarly=t=>SkiEngine.clock(t).hour<9;
function autoStatus(){
 return !autoStart?.enabled?'Off':autoStart.access==='always'?'On':autoStart.access==='open'?'Only when KT Times is open':'Needs location access'
}
function autoPanel(){
 const on=!!autoStart?.enabled,share=on?autoStart:{waits:true,passes:true},access=autoStart?.access;
 popup('auto','Start automatically',`<p>KT Times can start recording when you get in line at a lift at Palisades or Alpine, even if you’re standing still. It can save your day when you leave or at 4:30 PM. You don’t need to open the app.</p>
 ${!on?`<div class="notice">iPhone will ask for your location. Choose <b>Allow While Using App</b>, then <b>Change to Always Allow</b>.</div>`
  :access==='always'?'<div class="notice"><b>On.</b> Your next ski day starts by itself.</div>'
  :access==='open'?'<div class="notice"><b>Almost there.</b> Without Always access, a day only starts when you open KT Times at the lifts. In iPhone Settings, set Location to <b>Always</b>.</div>'
  :'<div class="notice"><b>Location is off.</b> In iPhone Settings, set Location to <b>Always</b> and turn on Precise Location.</div>'}
 ${!offline?`<h3>Sharing</h3>${check('autoWait','Share GPS waits and lift activity',share.waits)}${check('autoHits','Share hourly pass counts for runs and 150 m areas',share.passes)}<p>${on?'':'<b>Turning this on shares these with the KT Times community board on every automatic day.</b> No name or account is attached. Uncheck either box to keep it on this iPhone. '}A lift wait only appears once three skiers report it. <b>Pass counts show for any run, area and hour, even if you’re the only one who shared, so others may be able to tell it was you.</b> Sharing works even when the app is closed. Your route stays private. ${btn('privacy','Data and privacy','','link')}</p>`:''}
 <p>Nothing is recorded before 9 AM. If you’re already in line, the day begins by itself at 9. It looks for you from November through May, 6 AM to 4 PM, and starts once you’ve been in one lift’s line for about 3 minutes or you’re riding. The time you already waited since 9 AM counts. Walking past a lift doesn’t start it. The blue location arrow shows when GPS is on. If you end a day yourself, it won’t start again until tomorrow.</p>
 ${on?(access!=='always'?btn('autoSettings','Open iPhone Settings','info','dark wide'):'')+btn('autoOff','Turn off','','secondary wide'):btn('autoOn','Turn on','circle-dot','rec wide')}`)
}
function saveAuto(on){
 const ready=!offline&&!!beta.token;
 nativeApp.setAutoStart(on,beta.host||'',ready&&!!$('#autoWait')?.checked,ready&&!!$('#autoHits')?.checked)
}
function setAuto(on){saveAuto(on);hideModal()}
function autoChanged(next){
 const before=JSON.stringify(autoStart);autoStart=next;
 if(JSON.stringify(next)===before)return;
 if(dialogName==='auto'&&$('#pop').open)autoPanel();
 if(state.tab==='day'&&!state.track)refreshInfo()
}
// The iPhone decided this was not a ski day, such as a stop in the village.
async function dropGPS(){
 const key=sessionKey;clearTimeout(gpsTimer);clearInterval(finishTimer);
 mode='idle';engine=null;state.track=null;state.fix=null;sessionKey=null;shareWaits=shareHits=false;
 write('days',read('days',[]).filter(d=>d.id!==key));render(true);
 await dbEntry('delete',key)
}
function readySession(){
 nativeSession='';startsAt=0;
 stopPlay();state.dayMode='lifts';queueShared=false;engine=new SkiEngine(mountain);sessionKey='record-'+Date.now();sessionName='Recorded day';state.track=engine.summary();state.focus=null;state.cursor=null;state.sel=null;state.fix=null;lastPush=lastSummary=lastSaveAt=0;geoError='';mode='recording';state.open=true;state.expanded=false;state.tab='day';source();
}
function startGPS(){
 // An automatic start can win the race with this button. Keep its recording.
 if(nativeApp&&isTracking()){shareWaits=!!$('#agreeWait')?.checked;shareHits=!!$('#agreeVisits')?.checked;setBackgroundSharing();hideModal();return go('day')}
 shareWaits=!!$('#agreeWait')?.checked;shareHits=!!$('#agreeVisits')?.checked;hideModal();readySession();render(true);if(nativeApp){nativeApp.start();setBackgroundSharing()}else beginWatch()
}
function beginWatch(){
 if(!navigator.geolocation)return trouble('This browser does not support GPS.');
 watchId=navigator.geolocation.watchPosition(receive,e=>trouble(e.code===1?'Location denied. Allow precise location or import a GPX file.':'Waiting for a GPS fix. Check location access.'),{enableHighAccuracy:true,maximumAge:1000,timeout:18000})
}
function trouble(msg){geoError=msg;toast(msg);if(engine&&!engine.points.length){if(watchId!==null)navigator.geolocation.clearWatch(watchId);watchId=null;mode='idle';engine=null;state.track=null}render()}
function receive(point){
 if(!engine||(mode!=='recording'&&!(nativeApp&&['paused','finishing'].includes(mode))))return;
 if(!nativeApp&&tooEarly(Date.now()))return;
 const result=engine.add(point);if(!result)return;
 if(startsAt&&engine.points.length===1){startsAt=0;render()}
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
 hideModal();mode='finishing';nativeApp.stop();render();toast('Saving the rest of your day…');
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
 if(stopNative&&nativeApp)nativeApp.stop();
 render(true);if(q.points.length){const geo=q.points.filter(p=>inMap([p.lng,p.lat])).map(p=>[p.lng,p.lat]);if(geo.length)atlas.fit(geo);else atlas.home();localCount(q);state.myPasses=true;const saved=await saveRecord(true);if(saved)toast('Day saved on this device.');if(sessionKey===finishedKey)await submitTrack(q,true);sync()}else toast('No GPS fixes to save.');
 if(!engine)shareWaits=shareHits=false;
}
// A day that began by itself has no screen until the app is opened. Show it then,
// and again after a while away. A quick switch between apps leaves the page alone.
const LONG_AWAY=10*60000;
let startedItself=false,leftAt=0;
function showRecording(){
 hideModal();stopHour();
 state.tab='day';state.open=true;state.expanded=false;state.sel=null;state.focus=null;state.cursor=null;state.fromList=false;
 render(true)
}
function appVisible(visible){
 if(!visible){leftAt=Date.now();return}
 if(leftAt&&Date.now()-leftAt>=LONG_AWAY&&startedItself&&isTracking())showRecording();
 leftAt=0
}
function initNative(){
 if(!nativeApp)return;
 addEventListener('squaw-gps',e=>receive(e.detail));
 addEventListener('squaw-gpx',e=>importTrack(e.detail.text));
 let firstState=true;
 addEventListener('squaw-state',e=>{
  const {status,message}=e.detail,initial=firstState;
  firstState=false;
  if(e.detail.autoStart)autoChanged(e.detail.autoStart);
  if(mode==='finishing'&&(status==='recording'||status==='paused'))return;
  if(status==='recording'||status==='paused'){
   const {session,auto,recording,sharing}=e.detail;
   // A new day can begin while an earlier one is still loading. The app sends that one again.
   if(engine&&nativeSession&&session&&session!==nativeSession)engine=null;
   if(!engine){
    readySession();startedItself=!!auto;
    if(auto)showRecording();
    // The iPhone keeps the choice made for this day and may already be sharing.
    shareWaits=!!sharing?.waits;shareHits=!!sharing?.passes;
    if(auto&&status==='recording')toast(e.detail.start>Date.now()?'Your ski day starts recording at 9:00 AM.':'Your ski day started automatically.')
   }
   if(session){nativeSession=session;sessionKey='record-'+session;adoptPassKey(recording)}
   startsAt=engine.points.length?0:Number(e.detail.start)||0;
   mode=status;render()
  }
  else if(status==='denied'||status==='error')trouble(message||'Location unavailable.');
  else if(status==='idle'&&engine&&e.detail.discarded&&sessionKey==='record-'+e.detail.discarded)dropGPS();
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
