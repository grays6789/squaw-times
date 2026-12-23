'use strict';
// Elapsed queue times stay separate from completed measurements.
// The server can use changes in entry rate for a short-lived prediction.
const recentSignal=(at,now,limit)=>Number.isSafeInteger(at)&&at<=now+5000&&now-at<limit;
let pushEnabled=false, pushBusy=false, pushMessage='', queueShared=false;
const activityAlerts=()=>read('activityAlerts',true)!==false;
function activeSignals(id,now=Date.now()){
 if(state.day!==today()||board.date!==state.day||(offline&&!board.publicWaits)||!lastContact||now-lastContact>90000)return {};
 const row=board.activity?.[id],u=row?.uphill,q=row?.queued;
 const restart=row?.restart;
 const n=v=>Number.isInteger(v)&&v>=3&&v<=100000;
 const result={};
 if(n(restart?.n)&&restart.n>=5&&recentSignal(restart.at,now,60000)&&recentSignal(restart.since,now,60000)&&restart.since<=restart.at)result.restart=restart;
 if(n(u?.n)&&recentSignal(u.at,now,240000)&&recentSignal(u.since,now,240000)&&u.since<=u.at)result.uphill=u;
 if(n(q?.n)&&Number.isInteger(q.age)&&q.age>=0&&now>=lastContact&&now-lastContact<Math.min(90000-q.age*1000,q.ttlMs??90000))
   result.queued={n:q.n,...(q.stalled===true&&q.age*1000+now-lastContact<60000?{stalled:true}:{}),minutes:board.unlocked&&Number.isInteger(q.minutes)&&q.minutes>=0&&q.minutes<=90?q.minutes:null};
 return result
}
const priorReports=new Map(),recentOpenings=new Map();
const waitingReport=r=>['closed','hold','delayed','scheduled'].includes(r?.status);
const shortLift=id=>liftName(feat[id]).replace(/ Express$/,'');
const alertText=(id,confirmed)=>shortLift(id)+(confirmed?' has opened!':' likely open');
function movement(id,now=Date.now()){
 const {uphill,restart}=activeSignals(id,now),r=reportFor(id);
 if(!waitingReport(r)||[remote[id],board.resort?.[id]].some(v=>canRide(v)&&validStamp(v.time,now)))return null;
 return [uphill,restart].find(u=>u&&r.time<u.since)||null
}
function opened(id,now=Date.now()){
 return state.day===today()&&recentSignal(recentOpenings.get(id),now,900000)&&reportFor(id)?.status==='open'
}
function announceActivity(now=Date.now()){
 if(state.day!==today()||!TahoeHours.windowAt(now).active)return;
 const notified=read('activityNotified',{}),alerts=[];
 for(const {id} of mountain.lifts){
   const current=reportFor(id),prior=priorReports.get(id);
   if(!current||!validStamp(current.time,now))continue;
   if(!prior||current.time>prior.time){
     // Only one provider changing its own report confirms an opening. The clock
     // reaching the posted hour, or a switch of provider, does not.
     if(current.status==='open'&&waitingReport(prior)&&!prior.planned&&prior.origin===current.origin&&validStamp(prior.time,now)&&
        ![remote[id],board.resort?.[id]].some(v=>waitingReport(v)&&v.time>=current.time&&validStamp(v.time,now))){
       recentOpenings.set(id,current.time);
       alerts.push(alertText(id,true))
     }
     if(current.status!=='open')recentOpenings.delete(id);
     priorReports.set(id,{status:current.status,time:current.time,origin:current.origin,planned:current.planned})
   }
   const u=movement(id,now);if(!u)continue;
   const previous=notified[id];
   if(!previous||u.at-previous>=900000)alerts.push(alertText(id,false));
   notified[id]=Math.max(previous||0,u.at)
 }
 write('activityNotified',notified);
 if(activityAlerts()&&alerts.length)toast(alerts.length===1?alerts[0]:alerts.length+' lift updates')
}
function queueWarning(id){
 const q=activeSignals(id).queued;
 const report=reportFor(id);
 if(!q||isUnavailable(report)&&!olderReport(report))return '';
 if(q.stalled)return 'Line may be stopped';
 const reading=community(id),previous=reading?.prediction?.minutes??reading?.minutes;
 return previous!=null&&q.minutes!=null&&q.minutes>=previous+3?'Wait may be growing':''
}
function queueLabel(q){
 return q.minutes==null?q.n+' skiers in line':q.n+' reporting · '+(q.minutes?q.minutes+'+ min':'<1 min')+' so far'
}
function activityLabel(id){
 const moving=movement(id),q=activeSignals(id).queued;
 if(moving)return 'Likely open';
 const warning=queueWarning(id);
 if(warning)return warning;
 const m=measured(id),p=m?.prediction;
 if(p&&Math.abs(p.minutes-m.minutes)>=3)return p.minutes>m.minutes?'Line growing':'Line easing';
 return q?queueLabel(q):''
}
function signalDetail(id){
 const u=movement(id),q=activeSignals(id).queued;
 const personal=state.track?.queue;
 const here=typeof mode!=='undefined'&&mode==='recording'&&personal?.liftId===id&&recentSignal(personal.end,Date.now(),90000);
 if(!u&&!q&&!here)return '';
 return `<div class="signalBox">
 ${u?`<strong>${esc(alertText(id,false))}</strong>`:''}
 ${q&&!u?`<strong>${esc(queueWarning(id)||queueLabel(q))}</strong><p>${queueWarning(id)?esc(queueLabel(q))+'. ':''}${q.stalled?'Several skiers stopped after moving in line. A lift hold is unconfirmed. ':queueWarning(id)?'People still in line have already waited longer than recent riders. ':''}This is the median time so far. Full waits are measured after boarding.</p>`:''}
 ${here?`<strong>Your line · ${dur(personal.seconds)}</strong><p>Timing automatically. We’ll check the ride when you board.</p>`:''}
 </div>`
}
function alertsPanel(){
 const list=mountain.lifts.filter(x=>opened(x.id)||movement(x.id));
 const rows=list.map(x=>`<button class="dayRow" data-act="pick:${x.id}">${ico('bell',18)}<span><strong>${esc(alertText(x.id,opened(x.id)))}</strong></span>${ico('chevron-right')}</button>`).join('');
 const device=nativeApp&&beta.token&&nativeApp.setLiftAlerts;
 popup('alerts','Lift alerts',`<div class="signalBox">
  ${rows||'<strong>No new lift alerts</strong>'}</div>
  ${check('alertSwitch','Show alerts in the app',activityAlerts())}
  ${device?`<p>Get iPhone notifications for both mountains, even when the app is closed. Your group server will store a device token.</p>
   <button class="secondary wide" data-act="pushToggle" ${pushBusy?'disabled':''}>${pushBusy?'Updating…':pushEnabled?'Turn off iPhone alerts':'Enable iPhone alerts'}</button>
   <p role="status">${esc(pushMessage)}</p>`:'<p>In-app alerts appear while Today is open. Sharing your location is optional.</p>'}
  ${officialLink()}`)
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
function setBackgroundSharing(){
 const ready=!offline&&!!beta.token;
 if(nativeApp?.setQueueSharing&&beta.host)nativeApp.setQueueSharing(beta.host,ready&&shareWaits,ready&&shareHits)
}
function motionPayload(q,now,ending){
 const payload={},x=q?.queue;
 if(!ending&&x&&!x.partial&&!x.personal&&x.quality>=.65&&x.seconds>=20&&recentSignal(x.end,now,90000)){
   const {liftId,start,end,seconds,quality}=x;
   payload.queue={liftId,start:Math.round(start),end:Math.round(end),seconds,quality,partial:false,...(x.stalled===true?{stalled:true}:x.advancing===true?{advancing:true}:{})}
 }else if(queueShared)payload.queue=null;
 const ascents=(q?.ascents||[]).filter(a=>recentSignal(a.observedAt,now,240000)).slice(-8)
  .map(({liftId,boardedAt,observedAt,queueSec,riseM,progressM,durationSec,quality})=>
    ({liftId,boardedAt:Math.round(boardedAt),observedAt:Math.round(observedAt),queueSec,riseM,progressM,durationSec,quality}));
 if(ascents.length)payload.ascents=ascents;
 return payload
}
