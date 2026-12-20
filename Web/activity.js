'use strict';
// Active line times describe people who have not yet boarded. Only completed
// waits enter the wait estimate. Movement is never promoted to an opening.
const recentSignal=(at,now,limit)=>Number.isSafeInteger(at)&&at<=now+5000&&now-at<limit;
let pushEnabled=false, pushBusy=false, pushMessage='', queueShared=false;
const activityAlerts=()=>read('activityAlerts',true)!==false;
function activeSignals(id,now=Date.now()){
 if(state.sample||state.day!==today()||board.date!==state.day||(offline&&!board.publicWaits)||!lastContact||now-lastContact>90000)return {};
 const row=board.activity?.[id],u=row?.uphill,q=row?.queued;
 const n=v=>Number.isInteger(v)&&v>=3&&v<=100000;
 const result={};
 if(n(u?.n)&&recentSignal(u.at,now,240000)&&recentSignal(u.since,now,240000)&&u.since<=u.at)result.uphill=u;
 if(n(q?.n)&&Number.isInteger(q.age)&&q.age>=0&&now>=lastContact&&now-lastContact<Math.min(90000-q.age*1000,q.ttlMs??90000))
   result.queued={n:q.n,...(q.stalled===true&&q.age*1000+now-lastContact<60000?{stalled:true}:{}),minutes:board.unlocked&&Number.isInteger(q.minutes)&&q.minutes>=0&&q.minutes<=90?q.minutes:null};
 return result
}
function movement(id,now=Date.now()){
 const u=activeSignals(id,now).uphill,r=reportFor(id);
 return u&&r&&['closed','hold','delayed','scheduled'].includes(r.status)&&r.time<u.since&&
  ![remote[id],board.resort?.[id]].some(v=>canRide(v)&&validStamp(v.time,now))?u:null
}
function announceActivity(now=Date.now()){
 if(!activityAlerts()||offline||state.sample||state.day!==today()||!TahoeHours.windowAt(now).active)return;
 const notified=read('activityNotified',{}),names=[];
 for(const id of Object.keys(board.activity||{})){
   if(!isLiftKey(id))continue;
   const u=movement(id,now);if(!u)continue;
   const previous=notified[id];
   if(!previous||u.at-previous>=15*60000)names.push(liftName(feat[id]));
   // Keep a continuously moving lift in the same episode.
   notified[id]=Math.max(previous||0,u.at)
 }
 write('activityNotified',notified);
 if(names.length)toast(names.join(', ')+' · Riders moving uphill. Opening unconfirmed. Check the resort report.')
}
function queueWarning(id){
 const q=activeSignals(id).queued;
 if(!q||isUnavailable(reportFor(id)))return '';
 if(q.stalled)return 'Line may be stopped';
 const previous=community(id)?.minutes;
 return previous!=null&&q.minutes!=null&&q.minutes>=previous+3?'Wait may be growing':''
}
function queueLabel(q){
 return q.minutes==null?q.n+' skiers in line':q.n+' reporting · '+(q.minutes?q.minutes+'+ min':'<1 min')+' so far'
}
function activityLabel(id){
 const moving=movement(id),q=activeSignals(id).queued;
 return moving?'Riders moving uphill':q?queueWarning(id)||queueLabel(q):''
}
function signalDetail(id){
 const u=movement(id),q=activeSignals(id).queued;
 const personal=state.track?.queue;
 const here=typeof mode!=='undefined'&&mode==='recording'&&personal?.liftId===id&&recentSignal(personal.end,Date.now(),90000);
 if(!u&&!q&&!here)return '';
 return `<div class="signalBox">
 ${u?`<strong>${u.n} riders moving uphill</strong><p>${timeStr(u.at)} PT · Opening unconfirmed. Check the resort report and follow patrol directions.</p>`:''}
 ${q?`<strong>${esc(queueWarning(id)||queueLabel(q))}</strong><p>${queueWarning(id)?esc(queueLabel(q))+'. ':''}${q.stalled?'Several skiers stopped after moving in line. A lift hold is unconfirmed. ':queueWarning(id)?'People still in line have already waited longer than recent riders. ':''}This is the median time so far. Full waits are measured after boarding.</p>`:''}
 ${here?`<strong>Your line · ${dur(personal.seconds)}</strong><p>Timing automatically. We’ll check the ride when you board.</p>`:''}
 </div>`
}
function alertsPanel(){
 const list=mountain.lifts.filter(x=>movement(x.id));
 const rows=list.map(x=>`<button class="dayRow" data-act="pick:${x.id}"><span><strong>${esc(liftName(x))}</strong><small>${activeSignals(x.id).uphill?.n||3} moving uphill · ${timeStr(activeSignals(x.id).uphill?.at||Date.now())} PT</small></span>${ico('chevron-right')}</button>`).join('');
 const device=nativeApp&&beta.token&&nativeApp.setLiftAlerts;
 popup('alerts','Lift alerts',`<div class="signalBox">
  <strong>${rows?'Recent uphill activity':state.sample?'Viewing a sample day':offline?'Connect a ski group':'No new lift activity'}</strong>
  ${rows||'<p>When three skiers ride up a lift that hasn’t been reported open, you’ll see it here.</p>'}</div>
  ${check('alertSwitch','Show alerts in the app',activityAlerts())}
  ${device?`<p>Get iPhone notifications for both mountains, even when the app is closed. Your group server will store a device token.</p>
   <button class="secondary wide" data-act="pushToggle" ${pushBusy?'disabled':''}>${pushBusy?'Updating…':pushEnabled?'Turn off iPhone alerts':'Enable iPhone alerts'}</button>
   <p role="status">${esc(pushMessage)}</p>`:nativeApp&&offline?btn('group','Connect group','key-round','secondary wide'):'<p>In-app alerts appear while Today is open. Sharing your location is optional.</p>'}
  <h3>How a ride is detected</h3>
  <p>Within four minutes, three different skiers must each wait in line, board and travel at least 85 m along the lift, gaining 12 m or more in elevation. Staff may be riding. Only the resort can confirm public access.</p>
  ${btn('alertDemo','Try a sample alert','bell-ring','dark wide')}
  ${officialLink()}`)
}
function sampleAlert(){
 popup('alertDemo','Sample alert',`<div class="signalBox"><strong>Wa She Shu · Riders moving uphill</strong>
 <p>3 skiers have boarded and gained elevation. Public opening unconfirmed.</p></div>
 <p>This example stays on your device. It doesn’t change any lift reports or send notifications.</p>
 ${btn('alerts','Back to alerts','chevron-left','secondary wide')}`)
}
function togglePush(){
 if(offline||!beta.token||!nativeApp?.setLiftAlerts||pushBusy)return;
 pushBusy=true;pushMessage='';alertsPanel();
 nativeApp.setLiftAlerts(beta.host,!pushEnabled)
}
function initAlerts(){
 if(!nativeApp)return;
 window.addEventListener('squaw-alerts',event=>{
  const d=event.detail;
  if(!beta.token||beta.host!==d?.host)return;
  pushBusy=false;pushEnabled=d.enabled===true;pushMessage=typeof d.message==='string'?d.message:'';
  if(dialogName==='alerts')alertsPanel();
  else if(pushMessage)toast(pushMessage)
 })
}
function setBackgroundSharing(enabled){
 if(nativeApp?.setQueueSharing&&beta.host)nativeApp.setQueueSharing(beta.host,!!enabled&&!offline&&!!beta.token)
}
function motionPayload(q,now,ending){
 const payload={},x=q?.queue;
 if(!ending&&x&&!x.partial&&x.quality>=.65&&x.seconds>=20&&recentSignal(x.end,now,90000)){
   const {liftId,start,end,seconds,quality}=x;
   payload.queue={liftId,start:Math.round(start),end:Math.round(end),seconds,quality,partial:false,...(x.stalled===true?{stalled:true}:{})}
 }else if(queueShared)payload.queue=null;
 const ascents=(q?.ascents||[]).filter(a=>recentSignal(a.observedAt,now,240000)).slice(-8)
  .map(({liftId,boardedAt,observedAt,queueSec,riseM,progressM,durationSec,quality})=>
    ({liftId,boardedAt:Math.round(boardedAt),observedAt:Math.round(observedAt),queueSec,riseM,progressM,durationSec,quality}));
 if(ascents.length)payload.ascents=ascents;
 return payload
}
