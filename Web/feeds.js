
'use strict';
// A ride is evidence of activity, never permission to board.
const statusWords={open:'Open',closed:'Closed',hold:'On hold',scheduled:'Scheduled',delayed:'Delayed',wind:'Windy conditions',partial:'Mid-station only',unknown:'Unconfirmed'};
const normal=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
const liftIDs=Object.fromEntries(mountain.lifts.map(l=>[normal(l.name),l.id]));
Object.assign(liftIDs,{
  ahsoka:'l-tucker',ahsokacarpet:'l-tucker',bigcarpet:'l-sun-daddy',
  snoventurescarpet:'l-snow-venture-carpet',funitel:'l-gold-coast-funitel',kt22express:'l-kt-22',reddog:'l-red-dog-express',alpinebowlchair:'l-alpine-bowl',
  summitexpress:'l-summit-six',summitsixexpress:'l-summit-six',summit6:'l-summit-six',summit:'l-summit-six',
  basetobasegondolatoalpine:'l-base-to-base-palisades',basetobasegondolatopalisades:'l-base-to-base-alpine',
  fareast:'l-far-east-express',sherwood:'l-sherwood-express',goldcoast:'l-gold-coast-express',
  shirleylake:'l-shirley-lake-express',headwall:'l-headwall-express',siberia:'l-siberia-express',bigblue:'l-big-blue-express'
});
let remote={},resortPending=false,resortStarted=0,receivedAt=0,personalNotes=read('resort-notes',{}),ownRides={};
let resortFailed=false,operationsWake=null,calendarDay=today();
const opsKey='ops-cache-v5';
const canRide=r=>r?.status==='open'||r?.status==='partial';
const sourceRank=r=>({Palisades:5,'Snowy Roads':4,Icecoast:3,'status.live':2,Liftie:1})[r?.origin]||0;
const betterReport=(a,b)=>sourceRank(a)>sourceRank(b)||sourceRank(a)===sourceRank(b)&&a.time>=b.time;
const stampMs=s=>{let v=Number(s)||Date.parse(s);return v<1e11?v*1000:v};
const validStamp=(time,now=Date.now(),ttl=15)=>Number.isFinite(time)&&time<=now+30000&&now-time<ttl*60000&&SkiEngine.clock(time).date===SkiEngine.clock(now).date;
const cleanStatus=s=>({open:'open',closed:'closed',hold:'hold',onhold:'hold',windhold:'hold',windyconditions:'wind',wind:'wind',opentomidstationonly:'partial',partial:'partial',delay:'delayed',delayed:'delayed',scheduled:'scheduled',expected:'scheduled'})[normal(s)]||'unknown';
function parseStatus(data,now=Date.now()){
 const result={};
 for(const key of ['palisades','alpine']){
  const d=data?.[key],items=d?.lifts?.status;
  if(!items||typeof items!=='object'||Array.isArray(items))continue;
  const time=stampMs(d.lifts.timestamp??d.lifts.updated??d.timestamp?.lifts??d.timestamp??d.updated??d.lastUpdated);
  if(!validStamp(time,now))continue;
  for(const [name,status] of Object.entries(items)){
    const id=liftIDs[normal(name)],value=cleanStatus(status);
    if(!feat[id]||value==='unknown'||(key==='alpine'&&feat[id].side!=='Alpine'))continue;
    if(!result[id]||time>=result[id].time)result[id]={status:value,time,origin:'Liftie',minutes:null}
  }
 }
 parseAlternatives(result,data,now);
 for(const row of Array.isArray(data?.palisadesReport)?data.palisadesReport:[]){
    const id=row?.id,time=stampMs(row?.observedAt);
    if(typeof id!=='string'||!id.startsWith('l-')||!feat[id]||!validStamp(time,now))continue;
    const status=cleanStatus(row.status);
    if(status==='unknown')continue;
    const minutes=status==='open'&&Number.isInteger(row.minutes)&&row.minutes>=0&&row.minutes<=180?row.minutes:null;
    result[id]={status,time,origin:'Palisades',minutes}
 }
 return result
}
// Round only provider estimates, including reloaded feeds and private Ikon notes.
// Keep the original data available when a note is edited.
const estimateMinutes=minutes=>Math.round(minutes/5)*5;
function reportFor(id){
 const report=providerReport(id);
 return report?.minutes==null?report:{...report,minutes:estimateMinutes(report.minutes)}
}
function providerReport(id){
 if(state.sample){
   const i=priority(feat[id]),closed=['l-silverado','l-broken-arrow'].includes(id),hold=['l-siberia-express','l-alpine-bowl'].includes(id),scheduled=feat[id].type==='magic_carpet';
   const status=closed?'closed':hold?'hold':scheduled?'scheduled':'open';
   return {status,origin:'Sample',minutes:status==='open'?[15,5,20,5,10,10,10,5,15,10,5,15,5,5,5,10][i]??5:null}
 }
 if(state.day!==today())return null;
 const off=[board.resort?.[id],remote[id]].filter(r=>r&&validStamp(r.time));
 const live=off.sort((a,b)=>sourceRank(b)-sourceRank(a)||b.time-a.time)[0];
 const mine=personalNotes[id],note=validStamp(mine?.time)?mine:null;
 if(!note||live?.origin==='Palisades'&&live.minutes!=null)return live??null;
 if(!live)return note;
 if(live.status!=='open'||note.status!=='open')return live;
 return {...live,minutes:note.minutes,noteTime:note.time}
}
function isUnavailable(rec){return !!rec&&!canRide(rec)}
function measured(id){
 if(isUnavailable(reportFor(id)))return null;
 const r=community(id);
 if(r)return r;
 if(!state.sample&&state.day===today()){
   const manual=read('manual',[]).find(w=>w.liftId===id&&validStamp(w.end)),gps=ownRides[id];
   const w=validStamp(gps?.end)&&(!manual||gps.end>manual.end)?gps:manual;
   if(w&&Number.isFinite(w.seconds)&&w.seconds>=0&&w.seconds<=10800)return {own:true,lane:w.lane||'all',manualOnly:w.method==='manual',minutes:Math.round(w.seconds/60),age:Math.floor((Date.now()-w.end)/60000),n:1}
 }
 return null
}
function reports(id){
 const m=measured(id),r=reportFor(id);
 if(m)return m;
 if(!isUnavailable(r)&&r?.minutes!=null)return {minutes:r.minutes,resort:true};
 return forecastFor(id,r)
}
function ownMeasurement(q){
 if(!q||sessionName!=='Recorded day'||sessionKey==='sample')return;
 for(const w of q.waits)if(w.accepted&&w.verified&&!w.partial&&validStamp(w.end))ownRides[w.liftId]={...w,lane:gpsLane(w)}
}

function filterSaved(items,now){
 const clean={};
 for(const f of mountain.lifts){
   const x=items?.[f.id];
   if(!validStamp(x?.time,now)||!['Liftie','Palisades','status.live','Snowy Roads'].includes(x.origin))continue;
   const status=cleanStatus(x.status);
   if(status==='unknown')continue;
   const minutes=x.origin==='Palisades'&&status==='open'&&Number.isInteger(x.minutes)&&x.minutes>=0&&x.minutes<=180?x.minutes:null;
   clean[f.id]={time:x.time,status,minutes,origin:x.origin}
 }
 return clean
}
function restoreOperations(now=Date.now()){
 const cache=read(opsKey,{}),clock=TahoeHours.windowAt(now);
 remote=clock.active?filterSaved(cache.items,now):{};
 runSheet=clock.active?cleanRuns(cache.runs?.rows,cache.runs?.time,now,cache.runs?.origin):null;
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
   if(!last||betterReport(item,last))saved[id]=item
 }
 remote=saved;resortFailed=!Object.keys(fresh).length;receivedAt=now;
 write(opsKey,{checked:resortStarted||now,items:remote,runs:runSheet?{time:runSheet.time,rows:runSheet.rows,origin:runSheet.origin}:null,forecasts,failed:resortFailed})
}
function rollDate(){
 const date=today();
 if(date===calendarDay)return;
 const rollover=state.day===calendarDay&&!state.sample;
 calendarDay=date;runSheet=null;forecasts={};remote={};resortStarted=receivedAt=0;ownRides={};
 write('lineChoices',{});
 if(rollover){state.day=date;personalPasses={};board={counts:{},lifts:{}};requestNo++;render()}
}
function scheduleOperations(){
 clearTimeout(operationsWake);
 if(document.hidden)return;
 // Align with five-minute Pacific clock boundaries, including daylight saving.
 const now=Date.now(),next=300000-now%300000+120;
 operationsWake=setTimeout(()=>{
   rollDate();
   if(!document.hidden&&!state.sample&&state.day===today())syncResort();
   scheduleOperations()
 },next)
}
async function syncResort(force=false){
 const now=Date.now(),clock=TahoeHours.windowAt(now);
 if(state.sample||state.day!==clock.date||resortPending)return;
 if(!clock.active){
   if(runSheet||Object.keys(remote).length){remote={};runSheet=null;forecasts={};write(opsKey,{})}
   if(force)toast(clock.season?'Automatic checks run from '+TahoeHours.time(clock.open-180)+' to '+TahoeHours.time(clock.close)+' PT.':'Outside the winter checking season.');
   return
 }
 if(force&&resortStarted&&now-resortStarted<30000){toast('Checked just now. Automatic updates run every five minutes.');return}
 if(!force&&resortStarted&&clock.slot===Math.floor(resortStarted/300000))return;
 resortPending=true;resortStarted=now;
 let data;
 try{
  if(nativeApp?.lifts){
    data=await new Promise((resolve,reject)=>{
      const listener=ev=>{clearTimeout(timeout);window.removeEventListener('squaw-lifts',listener);resolve(ev.detail)};
      const timeout=setTimeout(()=>{window.removeEventListener('squaw-lifts',listener);reject(Error('Status timeout'))},17000);
      window.addEventListener('squaw-lifts',listener);nativeApp.lifts()
    })
  }else if(!isFile){
    data=await browserStatus()
  }
 }catch{data=null}
 finally{
   resortPending=false;
   updateOperations(data);
   if(!state.sample){
     if(!offline)announceActivity();
     refreshInfo();
     if(typeof dialogName!=='undefined'&&dialogName==='runsReport'&&$('#pop').open)renderRuns(!!$('#runChips [data-act="runFilter:open"].pick'));
     if(force)toast(resortFailed?'No new status received. Check the Mountain Report.':'Lift status updated.')
   }
 }
}
