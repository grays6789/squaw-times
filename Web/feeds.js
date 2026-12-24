
'use strict';
// A ride is evidence of activity, never permission to board.
const statusWords={open:'Open',closed:'Closed',hold:'On hold',scheduled:'Scheduled',delayed:'Delayed',wind:'Windy conditions',partial:'Mid-station only',unknown:'Unconfirmed'};
const normal=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
const liftIDs=IceLifts.ids;
let remote={},resortPending=false,resortStarted=0,receivedAt=0,ownRides={};
let resortFailed=false,operationsWake=null,calendarDay=today();
const opsKey='ops-cache-v6';
// The resort's own feed comes first. Icecoast covers lifts it leaves out and any outage.
const resortOrigin='Palisades Tahoe';
const feedStatuses={[resortOrigin]:['open','partial','closed','scheduled','hold','delayed','unknown'],Icecoast:['open','closed','scheduled','hold','delayed']};
const knownReport=(r,now=Date.now())=>!!r&&Object.hasOwn(feedStatuses,r.origin)&&feedStatuses[r.origin].includes(r.status)&&sameDayStamp(r.time,now);
const bestReport=(rows,now=Date.now())=>{
 const valid=rows.filter(r=>knownReport(r,now)).sort((a,b)=>b.time-a.time);
 // A resort status we can't read yields to a readable one from Icecoast.
 return valid.find(r=>r.origin===resortOrigin&&validStamp(r.time,now)&&r.status!=='unknown')??valid.find(r=>r.status!=='unknown')??valid[0]??null
};
const canRide=r=>r?.status==='open'||r?.status==='partial';
// Scheduled, delayed, or closed with a reported opening time still ahead today.
const waitingToOpen=(r,clock=TahoeHours.windowAt())=>!!r&&!canRide(r)&&!pastSchedule(r,clock)&&(r.status==='scheduled'||r.status==='delayed'||r.status==='closed'&&r.opens!=null&&r.opens>clock.minute);
// What a lift's tag says: the resort's own wording for holds, delays and new statuses.
const statusText=r=>r.label||(r.weather?'Anticipated weather impact':'')||statusWords[r.status]||'Unconfirmed';
const opensLabel=r=>r.status==='delayed'?statusText(r):r.opens!=null?'Opens '+TahoeHours.time(r.opens):'Scheduled';
const stampMs=s=>{let v=Number(s)||Date.parse(s);return v<1e11?v*1000:v};
// The reported day window, in minutes after midnight Pacific.
const minuteOfDay=v=>Number.isSafeInteger(v)&&v>=0&&v<1440;
function withHours(out,x){
 if(minuteOfDay(x?.opens)&&(x.closes==null||minuteOfDay(x.closes)&&x.closes>x.opens)){out.opens=x.opens;if(x.closes!=null)out.closes=x.closes}
 // The status came from posted hours, so it can't show that a lift just opened.
 if(x?.planned===true&&out.status==='scheduled')out.planned=true;
 if(x?.weather===true&&out.status==='delayed')out.weather=true;
 // Extra resort wording on an open lift, such as "Windy conditions". It never changes the status.
 if(canRide(out)&&typeof x?.note==='string'&&/^[A-Za-z0-9 ]{1,32}$/.test(x.note))out.note=x.note;
 if(['hold','delayed','unknown'].includes(out.status)&&typeof x?.label==='string'&&/^[A-Za-z0-9 ]{1,32}$/.test(x.label))out.label=x.label;
 return out
}
const validStamp=(time,now=Date.now(),ttl=15)=>Number.isFinite(time)&&time<=now+30000&&now-time<ttl*60000&&SkiEngine.clock(time).date===SkiEngine.clock(now).date;
// Reports can go hours between checks. Keep today's last one and show its
// time. Alerts and anything that overrides skiers still need a recent one.
const sameDayStamp=(time,now=Date.now())=>validStamp(time,now,1440);
const olderReport=r=>!!r&&sameDayStamp(r.time)&&!validStamp(r.time);
const asOf=r=>olderReport(r)?'as of '+timeStr(r.time):'';
// An older schedule can't say whether the lift opened once the day is underway.
const pastSchedule=(r,clock=TahoeHours.windowAt())=>r?.status==='scheduled'&&!r.plan&&olderReport(r)&&clock.minute>=Math.max(540,r.opens??0);
function parseStatus(data,now=Date.now()){
 const result={};
 const feeds=[['Icecoast',data?.icecoast],[resortOrigin,data?.resort]];
 for(const [origin,rows] of feeds)for(const row of Array.isArray(rows)?rows.slice(0,100):[]){
   const id=typeof row?.name==='string'?IceLifts.find(row.name,row.side):null;
   if(!isLiftKey(id)||feat[id].side!==row.side||!sameDayStamp(row.observedAt,now))continue;
   if(!feedStatuses[origin].includes(row.status))continue;
   result[id]=bestReport([result[id],withHours({status:row.status,time:row.observedAt,origin,minutes:null},row)],now)
 }
 return result
}
// Preserve original feed values in storage. Measurements bypass this rule.
const estimateMinutes=minutes=>Math.round(minutes/5)*5;
// After closing, the resort's posting for the next day stands in for live status.
const planKey='plan-v1';
let nextPlan=null;
const planDay=(clock=TahoeHours.windowAt())=>clock.evening?clock.next:clock.overnight?clock.date:null;
const planMode=()=>state.day===today()&&!!planDay();
function parsePlan(raw,now=Date.now()){
 const day=planDay(TahoeHours.windowAt(now)),posted=raw?.posted;
 if(!day||raw?.date!==day||!Number.isSafeInteger(posted)||posted>now+30000||now-posted>36*3600000||!Array.isArray(raw.lifts))return null;
 const lifts={};
 for(const row of raw.lifts.slice(0,100)){
   const id=typeof row?.name==='string'?IceLifts.find(row.name,row.side):null;
   if(!isLiftKey(id)||feat[id].side!==row.side||!['scheduled','delayed','hold','unknown','closed'].includes(row.status))continue;
   lifts[id]=withHours({status:row.status,time:posted,origin:resortOrigin,minutes:null,plan:day},row.status==='closed'?{}:row)
 }
 return Object.values(lifts).some(r=>r.status!=='closed')?{date:day,posted,lifts}:null
}
function savePlan(raw,now=Date.now()){
 const plan=parsePlan(raw,now);
 if(plan){nextPlan=plan;write(planKey,{date:plan.date,posted:plan.posted,lifts:Object.entries(plan.lifts).map(([id,r])=>({name:feat[id].name,side:feat[id].side,status:r.status,opens:r.opens,closes:r.closes,weather:r.weather,label:r.label}))})}
 else if(nextPlan?.date!==planDay(TahoeHours.windowAt(now)))nextPlan=null
}
function restorePlan(now=Date.now()){nextPlan=parsePlan(read(planKey,null),now)}
function reportFor(id){
 if(state.day!==today())return null;
 if(planMode())return nextPlan?.date===planDay()?nextPlan.lifts[id]??null:null;
 return bestReport([board.resort?.[id],remote[id]])
}
function isUnavailable(rec){return !!rec&&!canRide(rec)&&!pastSchedule(rec)}
function measured(id){
 const report=reportFor(id);
 if(isUnavailable(report)&&!olderReport(report))return null;
 const r=community(id);
 if(r)return r;
 if(state.day===today()){
   const w=ownRides[id];
   if(!validStamp(w?.end))return null;
   if(w&&Number.isFinite(w.seconds)&&w.seconds>=0&&w.seconds<=10800)return {own:true,minutes:Math.round(w.seconds/60),age:Math.floor((Date.now()-w.end)/60000),n:1}
 }
 return null
}
function reports(id){
 if(typeof queueWarning==='function'&&queueWarning(id))return null;
 const m=measured(id),r=reportFor(id);
 if(m)return m.prediction||m;
 return forecastFor(id,r)
}
function ownMeasurement(q){
 if(!q||sessionName!=='Recorded day')return;
 for(const w of q.waits)if(w.accepted&&w.verified&&!w.partial&&!w.personal&&validStamp(w.end))ownRides[w.liftId]={end:w.end,seconds:w.seconds}
}

function filterSaved(items,now){
 const clean={};
 for(const f of mountain.lifts){
   const x=items?.[f.id];
   if(!knownReport(x,now))continue;
   clean[f.id]=withHours({time:x.time,status:x.status,minutes:null,origin:x.origin},x)
 }
 return clean
}
function restoreOperations(now=Date.now()){
 const cache=read(opsKey,{}),clock=TahoeHours.windowAt(now);
 remote=clock.active?filterSaved(cache.items,now):{};
 forecasts=clock.active?cache.forecasts||{}:{};
 if(Object.keys(remote).length&&validStamp(cache.checked,now,5)){
   receivedAt=resortStarted=cache.checked;resortFailed=!!cache.failed
 }
 if(!Object.keys(remote).length)write(opsKey,{});
}
function updateOperations(data,now=Date.now()){
 const fresh=parseStatus(data,now),saved=filterSaved(remote,now);
 saveExtras(data,now);
 for(const [id,item] of Object.entries(fresh)){
   const last=saved[id];
   if(!last||item.time>=last.time)saved[id]=item
 }
 remote=saved;resortFailed=!Object.keys(fresh).length&&!Object.values(board.resort||{}).some(r=>knownReport(r,now));receivedAt=now;
 write(opsKey,{checked:resortStarted||now,items:remote,forecasts,failed:resortFailed})
}
async function syncPlan(force=false){
 const now=Date.now(),clock=TahoeHours.windowAt(now);
 if(!nextPlan)restorePlan(now);
 // The resort posts once in the late afternoon. Check every 15 minutes.
 if(!force&&resortStarted&&Math.floor(clock.slot/3)===Math.floor(Math.floor(resortStarted/300000)/3))return;
 resortPending=true;resortStarted=now;refreshInfo();
 let report=null;
 try{report=await readPersonal(statusURL)}catch{}
 resortPending=false;receivedAt=now;
 savePlan(report?.plan,now);
 refreshInfo();
 if(force)toast(nextPlan?'Schedule for '+(nextPlan.date===clock.date?'today':'tomorrow')+' updated.':'The resort hasn’t posted the next day’s lifts yet.')
}
function rollDate(){
 const date=today();
 if(date===calendarDay)return;
 const rollover=state.day===calendarDay;
 calendarDay=date;forecasts={};remote={};resortStarted=receivedAt=0;ownRides={};
 if(rollover){state.day=date;personalPasses={};board={counts:{},lifts:{}};requestNo++;render()}
}
function scheduleOperations(){
 clearTimeout(operationsWake);
 if(document.hidden)return;
 // Give the scheduled Worker time to finish both upstream requests.
 const now=Date.now(),next=300000-now%300000+12000;
 operationsWake=setTimeout(()=>{
   rollDate();
   if(!document.hidden&&state.day===today())syncResort();
   scheduleOperations()
 },next)
}
async function syncResort(force=false){
 const now=Date.now(),clock=TahoeHours.windowAt(now);
 if(state.day!==clock.date||resortPending)return;
 if(!clock.active){
   if(Object.keys(forecasts).length||Object.keys(remote).length){remote={};forecasts={};write(opsKey,{})}
   if(clock.evening||clock.overnight)return syncPlan(force);
   if(force)toast(clock.season?'Automatic checks run from '+TahoeHours.time(clock.open-180)+' to '+TahoeHours.time(clock.close)+' PT.':'Outside the winter checking season.');
   return
 }
 if(force&&resortStarted&&now-resortStarted<30000){toast('Checked just now. Automatic updates run every five minutes.');return}
 if(!force&&resortStarted&&clock.slot===Math.floor(resortStarted/300000))return;
 resortPending=true;resortStarted=now;
 let data;
 try{
  data=await operationFeeds()
 }catch{data=null}
 finally{
   resortPending=false;
   updateOperations(data);
   announceActivity();
   refreshInfo();
   if(force)toast(resortFailed?'No new status received. Check the Mountain Report.':'Lift status updated.')
 }
}
