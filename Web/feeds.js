
'use strict';
// A ride is evidence of activity, never permission to board.
const statusWords={open:'Open',closed:'Closed',hold:'On hold',scheduled:'Scheduled',delayed:'Delayed',unknown:'Unknown'};
const normal=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
const liftIDs=Object.fromEntries(mountain.lifts.map(l=>[normal(l.name),l.id]));
Object.assign(liftIDs,{
  snoventurescarpet:'l-snow-venture-carpet',funitel:'l-gold-coast-funitel',kt22express:'l-kt-22',reddog:'l-red-dog-express',alpinebowlchair:'l-alpine-bowl',
  summitexpress:'l-summit-six',summitsixexpress:'l-summit-six',summit6:'l-summit-six',summit:'l-summit-six',
  basetobasegondolatoalpine:'l-base-to-base-palisades',basetobasegondolatopalisades:'l-base-to-base-alpine',
  fareast:'l-far-east-express',sherwood:'l-sherwood-express',goldcoast:'l-gold-coast-express',
  shirleylake:'l-shirley-lake-express',headwall:'l-headwall-express',siberia:'l-siberia-express',bigblue:'l-big-blue-express'
});
let remote={},resortPending=false,resortStarted=0,receivedAt=0,personalNotes=read('resort-notes',{}),ownRides={};
const stampMs=s=>{let v=Number(s)||Date.parse(s);return v<1e11?v*1000:v};
const validStamp=(time,now=Date.now(),ttl=15)=>Number.isFinite(time)&&time<=now+30000&&now-time<ttl*60000&&SkiEngine.clock(time).date===SkiEngine.clock(now).date;
const cleanStatus=s=>({open:'open',closed:'closed',hold:'hold',onhold:'hold',windhold:'hold',delay:'delayed',delayed:'delayed',scheduled:'scheduled',expected:'scheduled'})[normal(s)]||'unknown';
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
function reportFor(id){
 if(state.sample){
   const i=priority(feat[id]),closed=['l-silverado','l-broken-arrow'].includes(id),hold=['l-siberia-express','l-alpine-bowl'].includes(id),scheduled=feat[id].type==='magic_carpet';
   const status=closed?'closed':hold?'hold':scheduled?'scheduled':'open';
   return {status,origin:'Sample',minutes:status==='open'?[15,5,10,5,10,10,10,5,5,10,5,15,5,5,5,10][i]??5:null}
 }
 if(state.day!==today())return null;
 const off=board.resort?.[id]??remote[id],mine=personalNotes[id],live=validStamp(off?.time)?off:null,note=validStamp(mine?.time)?mine:null;
 if(!note||live?.origin==='Palisades')return live;
 if(!live)return note;
 if(live.status!=='open'||note.status!=='open')return live;
 return {...live,minutes:note.minutes,noteTime:note.time}
}
function isUnavailable(rec){return rec&&rec.status!=='open'&&rec.status!=='unknown'}
function measured(id){
 const r=community(id);
 if(isUnavailable(reportFor(id)))return null;
 if(r&&r.n>=3&&r.age<=5&&(state.sample||state.day===today()&&Date.now()-lastContact<120000))return r;
 if(!state.sample&&state.day===today()){
   const manual=read('manual',[]).find(w=>w.liftId===id&&validStamp(w.end)),gps=ownRides[id];
   const w=validStamp(gps?.end)&&(!manual||gps.end>manual.end)?gps:manual;
   if(w&&w.seconds<=10800)return {own:true,manualOnly:w.method==='manual',minutes:Math.round(w.seconds/60),age:Math.floor((Date.now()-w.end)/60000),n:1}
 }
 return null
}
function reports(id){
 const m=measured(id),r=reportFor(id);
 if(m)return m;
 if(!isUnavailable(r)&&r?.minutes!=null)return {minutes:r.minutes,resort:true};
 return null
}
function ownMeasurement(q){
 if(!q||sessionName!=='Recorded day'||sessionKey==='sample')return;
 for(const w of q.waits)if(w.accepted&&!w.partial&&validStamp(w.end))ownRides[w.liftId]=w
}
async function syncResort(force=false){
 if(state.sample||state.day!==today()||resortPending||!force&&Date.now()-resortStarted<55000)return;
 resortPending=true;resortStarted=Date.now();
 try{
  let data;
  if(nativeApp?.lifts){
    data=await new Promise((resolve,reject)=>{
      const listener=ev=>{clearTimeout(timeout);window.removeEventListener('squaw-lifts',listener);resolve(ev.detail)};
      const timeout=setTimeout(()=>{window.removeEventListener('squaw-lifts',listener);reject(Error())},14500);
      window.addEventListener('squaw-lifts',listener);nativeApp.lifts()
    })
  }else if(!isFile){
    const res=await fetch('/api/resort',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(13000)});
    if(res.ok)data=await res.json()
  }
  remote=parseStatus(data)
 }catch{remote={}}
 finally{resortPending=false;receivedAt=Date.now();if(!state.sample)refreshInfo()}
}
