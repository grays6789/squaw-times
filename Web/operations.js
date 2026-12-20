'use strict';
// Fixed read-only URLs. These responses are private to this rider. No GPS or group data goes upstream.
const snowyReport=(data,now)=>data?.snowy&&globalThis.Snowy?.report(data.snowy,now);
const queueUrl='https://snowlist.org/api/resorts/palisades-tahoe/queues';
const providerNames={'l-tucker':'Ahsoka','l-sun-daddy':'Big Carpet'};
const liftName=f=>providerNames[f.id]||f.name;
const isLiftKey=id=>typeof id==='string'&&id.startsWith('l-')&&Object.hasOwn(feat,id);
const runByName=new Map(), osmToLift=new Map();
const runKey=(side,name)=>(side?side+'/':'')+normal(name);
for(const trail of mountain.trails){
 for(const key of [runKey(trail.side,trail.name),normal(trail.name)])runByName.set(key,runByName.has(key)?null:trail.id)
}
for(const lift of mountain.lifts){
 // Treeline's upper section shares the name, but its queue is at a different station.
 const ids=lift.id==='l-treeline-cirque'?['way/680635078']:lift.osm;
 for(const way of ids||[]){
   if(!way.startsWith('way/')||way==='way/847810336')continue;
   osmToLift.set(way,osmToLift.has(way)?null:lift.id)
 }
}
let runSheet=null,forecasts={};
function validSnapshot(payload,now){
 const x=payload?.lifts;
 return payload?.resort?.id==='palisades'&&x?.state==='reported'&&x.stale===false&&
   Number.isFinite(x.age_s)&&x.age_s>=0&&x.age_s<900&&validStamp(stampMs(x.as_of),now)&&
   Array.isArray(x.items)&&x.items.length>0&&x.items.length<=100
}
function cleanRuns(items,time,now,origin='status.live'){
 if(!Array.isArray(items)||items.length>700||!validStamp(time,now))return null;
 const rows=[],byId={},seen=new Set();
 for(const row of items){
   const name=row?.name;
   if(typeof name!=='string'||!name.trim()||name.length>96||typeof row.status!=='string')continue;
   const side=['Palisades','Alpine'].includes(row.side)?row.side:'';
   const k=runKey(side,name),status=cleanStatus(row.status);
   if(!k||!Object.hasOwn(statusWords,status)||status==='unknown')continue;
   const id=runByName.get(k)||null;
   if(seen.has(k))delete byId[id];
   else if(id)byId[id]={time,status,origin};
   seen.add(k);
   rows.push({name,status,side})
 }
 if(!rows.length)return null;
 return {time,rows,byId,origin}
}
function currentRuns(){
 if(state.sample||state.day!==today()||!validStamp(runSheet?.time))return null;
 const rows=runSheet.rows.filter(row=>!row.side||row.side===state.side);
 return rows.length?{...runSheet,rows}:null
}
function trailReport(id){return !state.sample&&state.day===today()&&validStamp(runSheet?.time)?runSheet.byId[id]||null:null}
function parseAlternatives(result,data,now){
 if(validSnapshot(data?.statusLive,now)){
  const sheet=data.statusLive.lifts,time=stampMs(sheet.as_of);
  for(const row of sheet.items){
    if(typeof row?.name!=='string'||typeof row.status!=='string')continue;
    const id=liftIDs[normal(row.name)],status=cleanStatus(row.status);
    if(isLiftKey(id)&&Object.hasOwn(statusWords,status)&&status!=='unknown')result[id]={status,time,origin:'status.live',minutes:null}
  }
 }
 for(const row of Array.isArray(data?.icecoast)?data.icecoast:[]){
   const id=typeof row?.name==='string'?liftIDs[normal(row.name)]:null;
   if(!isLiftKey(id)||feat[id].side!==row.side||!validStamp(row.observedAt,now))continue;
   const status=cleanStatus(row.status);
   if(status!=='unknown'&&Object.hasOwn(statusWords,status))result[id]={status,time:row.observedAt,origin:'Icecoast',minutes:null}
 }
 const direct=snowyReport(data,now);
 for(const row of direct?.items||(Array.isArray(data?.snowyLifts)?data.snowyLifts:[])){
   if(!isLiftKey(row?.id)||!validStamp(row.observedAt,now)||!Object.hasOwn(statusWords,row.status))continue;
   result[row.id]={status:row.status,time:row.observedAt,origin:'Snowy Roads',minutes:null}
 }
}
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
 if(state.sample||state.day!==today()||r?.status!=='open'||r.origin==='My note')return null;
 const v=forecasts[id];
 if(!validStamp(v?.time)||!Number.isFinite(v.minutes)||v.minutes<0||v.minutes>180)return null;
 return {minutes:estimateMinutes(v.minutes),time:v.time,forecast:true}
}
function saveExtras(data,now){
 if(validSnapshot(data?.statusLive,now)){
   const sheet=data.statusLive.lifts;
   const next=cleanRuns(sheet.runs?.items,stampMs(sheet.as_of),now);
   if(next&&(!runSheet||next.time>=runSheet.time))runSheet=next
 }
 const report=snowyReport(data,now);
 if(report&&(!runSheet||report.time>=runSheet.time||runSheet.origin!=='Snowy Roads')){
   runSheet=cleanRuns(report.runs,report.time,now,'Snowy Roads')
 }
 if(!validStamp(runSheet?.time,now))runSheet=null;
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
async function browserStatus(){
 const [snowy,snowlist]=await Promise.all([readPersonal(Snowy.endpoint),readPersonal(queueUrl)]);
 const matched=snowyReport({snowy},Date.now());
 const data={snowy,snowlist};
 try{
   const res=await fetch('/api/resort'+(matched?'?official=1':''),{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(matched?2900:9900)});
   if(res.ok)Object.assign(data,await res.json())
 }catch{}
 return data
}
