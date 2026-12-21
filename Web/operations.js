'use strict';
// The public address contains no secrets. Fetch only sanitized operating states.
const statusURL='https://kt-times-status.graysonflynn114.workers.dev/api/status';
const queueUrl='https://snowlist.org/api/resorts/palisades-tahoe/queues';
const providerNames={'l-tucker':'Ahsoka','l-sun-daddy':'Big Carpet'};
const liftName=f=>providerNames[f.id]||f.name;
const isLiftKey=id=>typeof id==='string'&&id.startsWith('l-')&&Object.hasOwn(feat,id);
const osmToLift=new Map();
for(const lift of mountain.lifts){
 // Treeline's upper section shares the name, but its queue is at a different station.
 const ids=lift.id==='l-treeline-cirque'?['way/680635078']:lift.osm;
 for(const way of ids||[]){
   if(!way.startsWith('way/')||way==='way/847810336')continue;
   osmToLift.set(way,osmToLift.has(way)?null:lift.id)
 }
}
let forecasts={};
function parseQueues(payload,now=Date.now()){
 const q=payload?.queues,time=stampMs(q?.at),out={};
 if(q?.open!==true||q.simulated!==false||!validStamp(time,now)||!Array.isArray(q.lifts)||q.lifts.length>130)return out;
 for(const row of q.lifts){
   const id=osmToLift.get('way/'+row?.id);
   if(!id||row.windHold!==false||!Number.isFinite(row.model)||row.model<0||row.model>180)continue;
   out[id]={minutes:row.model,time}
 }
 return out
}
function forecastFor(id,r=reportFor(id)){
 if(state.sample)return r?.status==='open'&&r.minutes!=null?{minutes:r.minutes,forecast:true}:null;
 if(state.day!==today()||r?.origin!=='Icecoast'||r.status!=='open')return null;
 const v=forecasts[id];
 if(!validStamp(v?.time)||!Number.isFinite(v.minutes)||v.minutes<0||v.minutes>180)return null;
 return {minutes:estimateMinutes(v.minutes),time:v.time,forecast:true}
}
function saveExtras(data,now){
 if(data?.snowlist)forecasts=parseQueues(data.snowlist,now);
 else forecasts=Object.fromEntries(Object.entries(forecasts).filter(([,v])=>validStamp(v?.time,now)))
}
async function readPersonal(url){
 try{
   const response=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(7000),redirect:'error'});
   if(!response.ok||Number(response.headers.get('content-length')||0)>524288)return null;
   const body=await response.text();
   return body.length<=524288?JSON.parse(body):null
 }catch{return null}
}
async function operationFeeds(){
 const status=readPersonal(statusURL);
 const forecast=nativeApp?.lifts?new Promise(resolve=>{
   const done=ev=>{clearTimeout(timer);window.removeEventListener('squaw-lifts',done);resolve(ev?.detail?.snowlist)};
   const timer=setTimeout(done,12000);
   window.addEventListener('squaw-lifts',done);
   try{nativeApp.lifts()}catch{done()}
 }):isFile?null:readPersonal(queueUrl);
 const [report,snowlist]=await Promise.all([status,forecast]);
 return {icecoast:report?.icecoast,snowlist}
}
