
'use strict';
let engine=null,mode='idle',watchId=null,replayer=null,dbPromise=null,shareWaits=false,shareHits=false,sessionName='',sessionKey=null,lastPush=0,pending=false,lastSaveAt=0,savedRecords=[],demoDay,geoError='',lastSummary=0,gpsTimer;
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
 const q=state.track;if(!q?.points.length||!sessionKey||sessionKey==='sample')return false;
 const rec={id:sessionKey,title:sessionName,t:q.start,vert:toFeet(q.verticalM),runs:q.runs.length,complete};
 try{
 await dbEntry('put',rec.id,q.points);
 let days=read('days',[]).filter(d=>d.id!==rec.id);days.unshift(rec);if(!write('days',days))throw Error('Cannot save index');lastSaveAt=Date.now();return true;
 }catch{toast('Could not save to this device. Export your GPX before leaving.')}
}
// Keep precise lap start times local. Only cumulative counts per hour
// and a random, date-scoped recording ID are eligible for upload.
function passBuckets(q){
 const seen=new Set(), totals=new Map();
 function add(lap,spot,date,hour){
   const key=lap+'/'+spot;
   if(seen.has(key))return;
   seen.add(key);
   const bucket=date+'/'+spot+'/'+hour;
   if(!totals.has(bucket))totals.set(bucket,{date,hour,passes:0,...(spot==='all'?{whole:true}:spot.startsWith('t-')?{trailId:spot}:{cellId:spot})});
   totals.get(bucket).passes++;
 }
 for(const hit of q.hits){
   if(!Number.isFinite(hit.lap))continue;
   const {date,hour}=SkiEngine.clock(hit.lap);
   add(hit.lap,'all',date,hour);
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
function localCount(q){
 if(!q?.points?.length)return;
 const cache=read('passLog',{});cache[q.start]=passBuckets(q);
 write('passLog',cache)
}
// Upgrade old local summaries from saved points without sharing anything.
async function rebuildPassLog(day){
 const saved=read('days',[]).filter(d=>SkiEngine.clock(d.t).date===day);
 const cache=read('passLog',{});
 for(const d of saved){
   if(Object.hasOwn(cache,d.t)||d.id===sessionKey&&isTracking())continue;
   const points=await dbEntry('get',d.id);
   if(points?.length&&read('days',[]).some(a=>a.id===d.id))localCount(new SkiEngine(mountain,points).summary());
 }
}
function navigateTrack(q,key,title){
 stopPlay();state.dayMode='lifts';sessionName=title;sessionKey=key;state.track=q;state.focus=null;state.cursor=null;state.sel=null;state.tab='day';state.open=true;
 const anchor=q.segments?.find(s=>s.liftId||s.trailIds?.length);
 if(anchor)state.side=feat[anchor.liftId||anchor.trailIds[0]]?.side||state.side;
 render();const inside=q.points.filter(p=>inMap([p.lng,p.lat])).map(p=>[p.lng,p.lat]);if(inside.length)atlas.fit(inside,.5);else atlas.home()
}
async function viewTrack(key){
 if(isTracking())return toast('Finish your active day first.');
 hideModal();
 try{
 if(key==='sample'){
 demoDay??=new SkiEngine(mountain,samplePoints(mountain)).summary();
 source(true);navigateTrack(demoDay,'sample','Sample day');
 }else{
  const p=await dbEntry('get',key);if(!p?.length)throw Error('Day unavailable.');
  const q=new SkiEngine(mountain,p).summary();source(false,SkiEngine.clock(q.start).date);navigateTrack(q,key,read('days',[]).find(d=>d.id===key)?.title||'Saved day');localCount(q);state.myPasses=true;sync()
 }
 }catch(e){toast(e.message)}
}
async function importTrack(data){
 if(isTracking())return toast('Finish your active day first.');
 try{
 const pts=SkiEngine.fromGPX(data);
 if(!pts.some(p=>inMap([p.lng,p.lat])))throw Error('The file does not intersect the Tahoe map.');
 const q=new SkiEngine(mountain,pts).summary();
 if(q.points.length<2)throw Error('Not enough usable GPS fixes.');
 hideModal();source(false,SkiEngine.clock(q.start).date>today()?today():SkiEngine.clock(q.start).date);navigateTrack(q,'import-'+Date.now(),'Imported GPX');if(await saveRecord(true)){localCount(q);state.myPasses=true;sync();toast('Saved privately on this device.')}
 }catch(e){toast('Import failed. '+e.message)}
}
function downloadGPX(){
 if(!state.track?.points?.length)return;
 const payload=SkiEngine.toGPX(state.track.points),filename=`KT-Times-${sessionKey==='sample'?'sample-':''}${SkiEngine.clock(state.track.start).date}.gpx`;
 if(nativeApp)return nativeApp.share(filename,payload);
 const url=URL.createObjectURL(new Blob([payload],{type:'application/gpx+xml'})),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function inMap(p){return p[0]>=-120.321&&p[0]<-120.21&&p[1]>=39.126&&p[1]<39.225}
function readySession(){
 stopPlay();state.dayMode='lifts';queueShared=false;engine=new SkiEngine(mountain);sessionKey='record-'+Date.now();sessionName='Recorded day';state.track=engine.summary();state.focus=null;state.cursor=null;state.sel=null;state.fix=null;lastPush=lastSummary=lastSaveAt=0;geoError='';mode='recording';state.open=true;state.expanded=false;state.tab='day';source(false);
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
 if(!engine||(mode!=='recording'&&!(nativeApp&&mode==='paused'&&point?.recovered)))return;
 const result=engine.add(point);if(!result)return;
 geoError='';state.fix=[result.lng,result.lat];if(engine.points.length===1){if(inMap(state.fix))atlas.center(state.fix);else toast('Outside the resort map. Only private GPS stats are available.')}
 if(Date.now()-lastSummary<900){clearTimeout(gpsTimer);gpsTimer=setTimeout(snapshot,950)}else snapshot()
}
// An explicit per-boarding choice is the only lane signal. Parallel corrals
// are closer together than a typical GPS fix. Never infer a lane from speed.
const laneKey=w=>w.liftId+'@'+w.end;
function gpsLane(w){return read('lineChoices',{})[laneKey(w)]?.lane||'all'}
function gpsReport(w){
 const {liftId,end,seconds,quality}=w;
 return {liftId,end,seconds,quality,method:'gps',lane:read('lineChoices',{})[laneKey(w)]?.share?gpsLane(w):'all'}
}
function chooseLane(index){
 const w=state.track?.waits[index];
 if(sessionName!=='Recorded day'||!w?.verified||!w.accepted||w.partial||!validStamp(w.end))return toast('This wait is no longer current.');
 const opt=!offline&&!state.sample&&state.day===today();
 popup('lineChoice','Which line?',`<h3>${esc(w.name)} · ${dur(w.seconds)}</h3><p>Choose only if you stayed in that line. Leave it unlabeled if you switched.</p>
 ${['regular','single'].map(k=>btn('tagWait:'+k,laneName(k),gpsLane(w)===k?'check':'','secondary wide')).join('')}
 ${opt?check('alsoShare','Include this GPS wait and lane in community estimates',isTracking()&&shareWaits):''}
 <p>Shared choices apply to this boarding only.</p>`);
 $('#pop').dataset.wait=laneKey(w)
}
async function tagWait(lane){
 const w=state.track?.waits.find(v=>laneKey(v)===$('#pop').dataset.wait);
 if(!['single','regular'].includes(lane)||sessionName!=='Recorded day'||!w?.verified||!w.accepted||w.partial||!validStamp(w.end))return toast('This wait is no longer current.');
 const choices=Object.fromEntries(Object.entries(read('lineChoices',{})).filter(([k])=>validStamp(Number(k.split('@')[1]))));
 const share=!!$('#alsoShare')?.checked&&!offline&&!state.sample&&state.day===today();
 choices[laneKey(w)]={lane,share};
 if(!write('lineChoices',choices))return toast('Could not save your choice.');
 hideModal();ownMeasurement(state.track);refreshInfo();
 if(share){
   let finish;const previous=pending;
   pending=new Promise(resolve=>finish=resolve);
   const request=pending;
   try{
     if(previous)await previous;
     if(gpsLane(w)==='all'||offline||state.sample||state.day!==today())return;
     await sendApi('POST',{waits:[gpsReport(w)]});sync();toast('Line shared.')
   }catch{toast('Saved locally. Unable to share this wait.')}
   finally{if(pending===request)pending=false;finish()}
 }
}
function snapshot(){
 if(!engine)return;const previousWaits=state.track?.waits?.filter(w=>w.verified).length||0;lastSummary=Date.now();state.track=engine.summary();if(typeof ownMeasurement==='function')ownMeasurement(state.track);
 if(Date.now()-lastSaveAt>15000)saveRecord(false);if(Date.now()-lastPush>=30000||state.track.ascents.at(-1)?.observedAt>lastPush)submitTrack(state.track,false);
 if(state.tab==='day'||state.tab==='lifts'&&state.track.waits.filter(w=>w.verified).length!==previousWaits||state.sel?.startsWith('l-')&&state.track.waits.filter(w=>w.verified).length!==previousWaits)refreshInfo();else atlas.refresh()
}
async function submitTrack(q,force){
 if(!q||sessionName!=='Recorded day'||!sessionKey?.startsWith('record-')||!(shareWaits||shareHits)||offline)return;const sid=sessionKey;if(pending){if(!force)return;await pending;if(sid!==sessionKey||!shareWaits&&!shareHits)return;}
 const {hits,recording}=shareHits&&(force||q.state!=='ski')?passPayload(q):{hits:[]},waits=shareWaits?q.waits.filter(w=>w.accepted&&w.verified&&w.date===today()).slice(-128).map(gpsReport):[];
 const activity=shareWaits?motionPayload(q,Date.now(),force||mode!=='recording'):{};
 if(!hits.length&&!waits.length&&!Object.keys(activity).length)return;
 let done;pending=new Promise(resolve=>done=resolve);const sending=pending;lastPush=Date.now();
 try{await sendApi('POST',{hits,recording,waits,...activity});if(sessionKey===sid&&shareWaits)queueShared=!!activity.queue;if(!state.sample)sync()}catch(e){toast('Saved locally. '+e.message)}finally{if(pending===sending)pending=false;done()}
}
function pauseGPS(){if(!engine)return;
 if(mode==='recording'){mode='paused';engine.pause();if(nativeApp)nativeApp.pause();else if(watchId!==null)navigator.geolocation.clearWatch(watchId);watchId=null;snapshot()}
 else{mode='recording';if(nativeApp)nativeApp.resume();else beginWatch()}
 render()
}
async function endGPS(stopNative=true){
 if(!engine)return;hideModal();clearTimeout(gpsTimer);
 if(watchId!==null)navigator.geolocation.clearWatch(watchId);watchId=null;mode='idle';
 const q=engine.summary(),finishedKey=sessionKey;if(typeof ownMeasurement==='function')ownMeasurement(q);engine=null;state.dayMode='lifts';state.track=q.points.length?q:null;state.tab='day';state.open=true;state.sel=null;state.fix=null;
 if(nativeApp)setBackgroundSharing(false);
 if(stopNative&&nativeApp)nativeApp.stop();
 render(true);if(q.points.length){const geo=q.points.filter(p=>inMap([p.lng,p.lat])).map(p=>[p.lng,p.lat]);if(geo.length)atlas.fit(geo);else atlas.home();localCount(q);state.myPasses=true;const saved=await saveRecord(true);if(saved)toast('Day saved on this device.');if(sessionKey===finishedKey)await submitTrack(q,true);sync()}else toast('No GPS fixes to save.');
 if(!engine)shareWaits=shareHits=false;
}
function initNative(){
 if(!nativeApp)return;
 addEventListener('squaw-gps',e=>receive(e.detail));
 addEventListener('squaw-gpx',e=>importTrack(e.detail.text));
 addEventListener('squaw-state',e=>{
  let {status,message}=e.detail;
  if(status==='recording'||status==='paused'){if(!engine)readySession();if(e.detail.session)sessionKey='record-'+e.detail.session;mode=status;render()}
  else if(status==='denied'||status==='error')trouble(message||'Location unavailable.');
  else if(status==='idle'&&engine)endGPS(false)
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
function playDay(){
 if(replayer){stopPlay();return refreshInfo()}
 let q=state.track;if(!q)return;
 let [a,b]=state.focus||[0,q.points.length-1],step=Math.max(1,Math.ceil((b-a)/400));
 if(state.cursor==null||state.cursor>=b)state.cursor=a;
 replayer=setInterval(()=>{state.cursor=Math.min(b,(state.cursor??a)+step);if($('#position'))$('#position').value=state.cursor;if($('#readout'))$('#readout').textContent=timeStr(q.points[state.cursor].t);atlas.refresh();if(state.cursor>=b){stopPlay();refreshInfo()}},44);refreshInfo()
}


function summaryPayload(q){
 if(!q||sessionName!=='Recorded day'||sessionKey==='sample'||offline||state.sample)return {hits:[],waits:[]};
 let {hits,recording}=passPayload(q),waits=q.waits.filter(w=>w.accepted&&w.verified&&w.date===today()&&w.end<=Date.now()).map(gpsReport);
 return {hits,recording,waits}
}
function contributionPreview(){
 let {hits,waits}=summaryPayload(state.track);
 if(!hits.length&&!waits.length)return toast('No current-day data to share.');
 popup('share','Contribute to Today',`<p>Only share your own actual skiing. The original GPS file stays on this device. Each descent counts once per place. Resending a recording does not add extra laps.</p>${waits.length?check('shareW',`${waits.length} lift waits with boarding times`):''}${hits.length?check('shareH',`Pass counts by trail, area and hour`):''}<p>Aggregate waits may be visible publicly. Withdraw today’s reports in Privacy. After rollover only anonymous counts remain.</p>${btn('shareReport','Share selected data','share-2','dark wide')}<p id="feedback" role="status"></p>`)
}
async function shareSummary(){
 let {hits,recording,waits}=summaryPayload(state.track);
 if(!$('#shareW')?.checked)waits=[];
 if(!$('#shareH')?.checked)hits=[];
 if(!hits.length&&!waits.length){$('#feedback').textContent='Choose which observations to share.';return}
 try{await sendApi('POST',{hits,recording:hits.length?recording:undefined,waits});hideModal();source(false);render();toast('Shared with today’s board.')}catch(e){if($('#feedback'))$('#feedback').textContent=e.message}
}
