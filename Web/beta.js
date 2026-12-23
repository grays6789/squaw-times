'use strict';
// Only the server host is kept in preferences. The native bridge stores the
// invitation in this iPhone's Keychain. It is never placed in a URL or markup.
// Set this to the provisioned Worker hostname for distribution.
const publicWaitHost='squaw-times-beta.graysonflynn114.workers.dev';
const guestHost=()=>betaHost(read('guestHost',publicWaitHost));
const beta={host:'',token:'',busy:false,revision:0};
const betaToken=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
function betaHost(value){
 if(typeof value!=='string'||value.length>200)return '';
 const host=value.trim().toLowerCase().replace(/^https:\/\//,'').replace(/(?:\/api\/board)?\/?$/,'');
 const parts=host.split('.');
 return parts.length===4&&parts[2]==='workers'&&parts[3]==='dev'&&
  parts.slice(0,2).every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) ? host : '';
}
function betaDate(d){
 return typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
}
function betaCell(id){
 if(typeof id!=='string'||!/^\d{2,3}_\d{2}$/.test(id))return false;
 const [x,y]=id.split('_').map(Number);
 return x>=51&&x<=112&&y>=20&&y<=88&&id===x+'_'+y;
}
const betaRunIDs=new Set(mountain.trails.map(t=>t.id)),betaLiftIDs=new Set(mountain.lifts.map(t=>t.id));
const betaInteger=(n,lo,hi)=>Number.isSafeInteger(n)&&n>=lo&&n<=hi;
const betaObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const betaInvalid=()=>new Error('This server returned an invalid ski board.');
function betaCleanBoard(raw,date){
 if(!betaObject(raw)||raw.date!==date||!betaDate(raw.date)||typeof raw.unlocked!=='boolean'||
    !betaObject(raw.counts)||!betaObject(raw.lifts))throw betaInvalid();
 const lifts={};
 function cleanTraffic(rows,limit){
 const counts={};
 for(const [key,rec] of Object.entries(rows||{})){
  if(!(key==='all'||betaRunIDs.has(key)||betaCell(key))||!betaInteger(rec?.total,1,limit)||!betaObject(rec.hours))continue;
  const hours={};
  for(let h=0;h<24;h++)if(betaInteger(rec.hours[h],1,rec.total))hours[h]=rec.hours[h];
  counts[key]={total:rec.total,hours};
 }
 return counts
 }
 const counts=cleanTraffic(raw.counts,64),passes=cleanTraffic(raw.passes,10000000);
 function metric(m){
  if(!betaObject(m)||!betaInteger(m.n,3,64)||!betaInteger(m.age,0,5))return null;
  const band=['0–4 min','5–9 min','10–19 min','20+ min'].find(x=>x===m.band);
  if(!band||raw.unlocked&&!betaInteger(m.minutes,0,180))return null;
  return {n:m.n,age:m.age,minutes:raw.unlocked?m.minutes:null,band,...(betaInteger(m.ttlMs,1,300000)?{ttlMs:m.ttlMs}:{})};
 }
 for(const [id,row] of Object.entries(raw.lifts)){
  if(!betaLiftIDs.has(id))continue;
  const gps=metric(row);
  if(!gps)continue;
  const p=row.prediction;
  if(raw.unlocked&&gps.n>=4&&gps.age<3&&betaInteger(p?.minutes,0,180)&&betaInteger(p.ttlMs,1,60000))
    gps.prediction={minutes:p.minutes,ttlMs:p.ttlMs};
  lifts[id]=gps;
 }
 const resort=Array.isArray(raw.icecoast)?parseStatus(raw):{};
 const activity={};
 for(const [id,row] of Object.entries(betaObject(raw.activity)?raw.activity:{})){
   if(!betaLiftIDs.has(id))continue;
   const q=row?.queued,u=row?.uphill,v={};
   if(betaInteger(q?.n,3,64)&&betaInteger(q.age,0,89))
    v.queued={n:q.n,age:q.age,...(betaInteger(q.ttlMs,1,90000)?{ttlMs:q.ttlMs,...(q.stalled===true&&q.ttlMs<=60000?{stalled:true}:{})}:{}),minutes:raw.unlocked&&betaInteger(q.minutes,0,90)?q.minutes:null};
   if(betaInteger(u?.n,3,64)&&betaInteger(u.at,Date.now()-240000,Date.now()+5000))
    if(betaInteger(u.since,Date.now()-240000,u.at))v.uphill={n:u.n,at:u.at,since:u.since};
   const restart=row?.restart;
   if(betaInteger(restart?.n,5,64)&&betaInteger(restart.at,Date.now()-60000,Date.now()+5000)&&betaInteger(restart.since,Date.now()-60000,restart.at))
     v.restart={n:restart.n,at:restart.at,since:restart.since};
   if(v.queued||v.uphill||v.restart)activity[id]=v
 }
 return {date,counts,passes,lifts,unlocked:raw.unlocked,resort,activity};
}
// Only accepted observation fields can leave the device, even if an imported
// recording contains extra attributes.
function betaBody(input){
 const hits=[],waits=[];
 const recording=typeof input?.recording==='string'&&/^[a-f0-9]{32}$/.test(input.recording)?input.recording:null;
 for(const h of input?.hits||[]){
  if(h?.date!==today()||!betaInteger(h.hour,0,23))continue;
  const tag=betaRunIDs.has(h.trailId)?{trailId:h.trailId}:betaCell(h.cellId)?{cellId:h.cellId}:recording&&h.whole===true?{whole:true}:null;
  if(recording&&!betaInteger(h.passes,1,120)||!recording&&h.passes!==undefined)continue;
  if(tag)hits.push({...tag,date:h.date,hour:h.hour,...(recording?{passes:h.passes}:{})});
 }
 for(const w of input?.waits||[]){
  if(!w||!betaLiftIDs.has(w.liftId)||w.method!=='gps'||!Number.isFinite(w.end)||
     !Number.isFinite(w.seconds)||w.seconds<0||w.seconds>10800||w.partial||w.accepted===false||w.verified===false)continue;
  if(!(Number.isFinite(w.quality)&&w.quality>=0.65&&w.quality<=1))continue;
  const item={liftId:w.liftId,method:w.method,end:Math.round(w.end),seconds:Math.round(w.seconds)};
  item.quality=w.quality;
  waits.push(item);
 }
 const body={hits,waits,...(recording&&hits.length?{recording}:{})};
 if(input?.queue===null)body.queue=null;
 else if(betaLiftIDs.has(input?.queue?.liftId)){
   const {liftId,start,end,seconds,quality,partial}=input.queue;
   if(partial===false&&[start,end,seconds,quality].every(Number.isFinite))body.queue={liftId,start,end,seconds,quality,partial,...(input.queue.stalled===true?{stalled:true}:input.queue.advancing===true?{advancing:true}:{})}
 }
 if(Array.isArray(input?.ascents)){
   const rows=[];
   for(const a of input.ascents.slice(-8)){
     if(!betaLiftIDs.has(a?.liftId))continue;
     const {liftId,boardedAt,observedAt,riseM,progressM,durationSec,queueSec,quality}=a;
     if([boardedAt,observedAt,riseM,progressM,durationSec,queueSec,quality].every(Number.isFinite))
       rows.push({liftId,boardedAt,observedAt,riseM,progressM,durationSec,queueSec,quality})
   }
   if(rows.length)body.ascents=rows
 }
 if(!hits.length&&!waits.length&&body.queue===undefined&&!body.ascents)throw new Error('No valid reports for today in Tahoe.');
 return JSON.stringify(body);
}
async function betaRequest(host,token,method,payload,date=today(),guest=false){
 const domain=betaHost(host);
 if(!nativeApp||!domain||(guest?(method!=='GET'||!!token||date!==today()):!betaToken(token))||!['GET','POST','DELETE'].includes(method)||!betaDate(date))throw new Error('Connect to your ski group first.');
 const path='https://'+domain+(guest?'/api/waits':'/api/board?date='+date);
 const headers=guest?{}:{Authorization:'Bearer '+token};
 const body=method==='POST'?betaBody(payload):undefined;
 if(body)headers['Content-Type']='application/json';
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
 let res,text;
 try{
  try{
   res=await fetch(path,{headers,method,body,signal:controller.signal,redirect:'error',mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
   if(res.ok&&Number(res.headers.get('Content-Length'))<=1024*1024)text=await res.text();
  }catch{throw new Error('Cannot reach your ski group. Check your connection and server address.')}
  if(!res.ok){
   if(res.status===401||res.status===403)throw new Error('The group rejected this invitation. Check the server and token.');
   if(res.status===422)throw new Error('Only today’s valid Tahoe reports can be shared.');
   throw new Error('The group board is temporarily unavailable.');
  }
  if(!text||text.length>1024*1024)throw betaInvalid();
  let raw;try{raw=JSON.parse(text)}catch{throw betaInvalid()}
  if(method==='GET'){
   const data=betaCleanBoard(raw,date);
   if(!guest)return data;
   if(!data.unlocked)throw betaInvalid();
   return {date,counts:{},passes:{},publicWaits:true,unlocked:true,lifts:data.lifts,activity:data.activity,resort:data.resort};
  }
  if(raw?.ok!==true||typeof raw.unlocked!=='boolean')throw betaInvalid();
  return {ok:true,unlocked:raw.unlocked};
 }finally{clearTimeout(timeout)}
}
function betaKey(host,token){
 return new Promise((resolve,reject)=>{
  const cleanup=()=>{clearTimeout(timerId);window.removeEventListener('squaw-token',receive)};
  const fail=()=>{cleanup();reject(new Error('Could not access this iPhone’s Keychain. Unlock the phone and retry.'))};
  const receive=e=>{
   if(e.detail?.host!==host)return;
   if(!betaToken(e.detail.token)||(token&&token!==e.detail.token))return fail();
   cleanup();resolve(e.detail.token);
  };
  const timerId=setTimeout(fail,6500);
  window.addEventListener('squaw-token',receive);
  try{if(token)nativeApp.saveBoardToken(host,token);else nativeApp.openBoardToken(host)}catch{fail()}
 });
}
// Ask the iPhone to join the public board on its own. The native side proves
// the app is genuine with Apple App Attest and keeps the token in the Keychain.
function betaJoin(host){
 return new Promise((resolve,reject)=>{
  const cleanup=()=>{clearTimeout(timerId);window.removeEventListener('squaw-join',receive)};
  const receive=e=>{
   if(e.detail?.host!==host)return;
   cleanup();
   if(betaToken(e.detail.token))resolve(e.detail.token);else reject(new Error(e.detail?.error||'unavailable'));
  };
  const timerId=setTimeout(()=>{cleanup();reject(new Error('unavailable'))},30000);
  window.addEventListener('squaw-join',receive);
  try{nativeApp.joinCommunity(host)}catch{cleanup();reject(new Error('unsupported'))}
 });
}
async function joinCommunity(manual=false){
 const host=betaHost(publicWaitHost);
 if(!nativeApp?.joinCommunity||!host||beta.busy||beta.token)return;
 if(!manual&&(read('autoJoin','on')==='off'||guestHost()!==host))return;
 const ticket=++beta.revision;
 beta.busy=true;
 if(manual&&dialogName==='group')groupModal();
 try{
  const token=await betaJoin(host);
  if(ticket!==beta.revision)return;
  if(!write('betaHost',host))throw new Error('unavailable');
  write('autoJoin','on');
  beta.host=host;beta.token=token;offline=false;
  source(state.day);render();
  if(manual)toast('Joined. Your recordings stay private unless you share them.');
 }catch(e){
  if(ticket!==beta.revision)return;
  if(e.message==='unsupported')write('autoJoin','off');
  if(manual)toast(e.message==='unsupported'?'This iPhone can’t join automatically. Use an invitation instead.':'Could not join right now. Try again later.');
 }finally{
  if(ticket===beta.revision){beta.busy=false;if(dialogName==='group')groupModal()}
 }
}
async function initGroup(){
 if(!nativeApp||beta.busy||beta.token)return;
 const host=betaHost(read('betaHost',''));
 if(!host)return joinCommunity();
 const ticket=++beta.revision;
 beta.host=host;beta.busy=true;
 try{
  const token=await betaKey(host);
  if(ticket!==beta.revision)return;
  beta.token=token;offline=false;nativeApp.getLiftAlerts?.(host);
  // An automatic day may already be recording before the board connects.
  if(shareWaits)setBackgroundSharing(true);
  source(state.day);
  render();
 }catch{if(ticket===beta.revision)toast('Group access paused. Reconnect from Privacy.')}
 finally{
  if(ticket===beta.revision){
   beta.busy=false;
   if(dialogName==='group')groupModal();
  }
 }
}
function groupModal(){
 if(!nativeApp)return;
 if(beta.busy)return popup('group','Ski group','<p role="status">Checking group access…</p>');
 if(beta.token){
  return popup('group',beta.host===betaHost(publicWaitHost)?'Community board':'Your ski group',`
  <div class="notice" style="overflow-wrap:anywhere">${esc(beta.host)}</div>
  <p>Visit Today for group reports. Sharing is optional. Your GPS track stays on the phone.</p>
  ${btn('live','View today’s board','calendar-days','dark wide')}
  <p>Disconnecting forgets the invitation on this phone. To erase today’s shared reports, withdraw them before disconnecting.</p>
  ${btn('withdraw','Withdraw today’s reports','trash-2','secondary wide')}
  ${btn('disconnectGroup','Disconnect group','','secondary wide')}`);
 }
 const field='style="min-width:0;width:100%;max-width:100%;font:inherit;font-size:16px;min-height:45px;padding:9px 11px;border-radius:8px;border:1px solid #c5ced7;background:#fcfdfe;color:var(--ink)" autocorrect="off" autocapitalize="none" spellcheck="false"';
 popup('group','Community waits',`
  <p>Enter a trusted group server to see waits. Viewing needs no invitation, location permission or sharing.</p>
  <label class="field">Group server<input id="betaHost" type="url" inputmode="url" autocomplete="off" ${field} value="${esc(beta.host||guestHost())}" placeholder="group.account.workers.dev" maxlength="200"></label>
  ${btn('guestGroup','View waits only','eye','dark wide')}
  ${nativeApp.joinCommunity&&betaHost(publicWaitHost)?`<h3>Share your own waits</h3>
  <p>Join the KT Times community board. No invitation needed. Nothing is shared until you turn on sharing for a recording.</p>
  ${btn('joinCommunity','Join community board','signal','secondary wide')}`:''}
  <h3>Private group</h3>
  <label class="field">Personal token<input id="betaToken" type="password" autocomplete="off" ${field} placeholder="64-character invitation" maxlength="128"></label>
  <p id="betaFeedback" role="status" aria-live="polite"></p>
  ${btn('pairGroup','Connect group','lock-keyhole','secondary wide')}
  ${beta.host||guestHost()?btn('disconnectGroup','Forget saved group','','secondary wide'):''}
  <p>Your token is saved in this iPhone’s Keychain. Joining does not share your rides or history.</p>`);
 const tokenField=$('#betaToken');
 $('#pop').addEventListener('close',()=>{tokenField.value=''},{once:true});
 tokenField.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();pairGroup()}};
}
function betaStopSharing(){
 shareHits=shareWaits=false;
 if(typeof setBackgroundSharing==='function'){setBackgroundSharing(false);queueShared=false;pushBusy=pushEnabled=false;pushMessage=''}
}
async function pairGroup(guest=false){
 if(!nativeApp||beta.busy||beta.token||dialogName!=='group')return;
 const host=betaHost($('#betaHost')?.value),field=$('#betaToken'),feedback=$('#betaFeedback'),button=$('[data-act="pairGroup"]');
 if(!field||!feedback||!button)return;
 const token=guest?'':field.value.trim();
 if(!host){feedback.textContent='Enter the exact HTTPS server address ending in .workers.dev.';return}
 if(!guest&&!betaToken(token)){feedback.textContent='Paste your 64-character token without quotes.';return}
 const ticket=++beta.revision;
 beta.busy=true;button.disabled=true;field.disabled=true;$('#betaHost').disabled=true;
 feedback.textContent=guest?'Checking server…':'Checking invitation…';
 try{
  await betaRequest(host,token,'GET',undefined,today(),guest);
  if(ticket!==beta.revision||dialogName!=='group'||!field.isConnected)return;
  if(guest){
   if(!write('guestHost',host))throw new Error('Could not save the server address.');
   betaStopSharing();
   if(beta.host)nativeApp.removeBoardToken(beta.host);
   write('betaHost','');beta.host='';offline=true;
   hideModal();source();render();toast('Viewing community waits. Sharing is off.');
   return;
  }
  await betaKey(host,token);
  if(ticket!==beta.revision){nativeApp.removeBoardToken(host);return}
  if(!write('betaHost',host)){nativeApp.removeBoardToken(host);throw new Error('Could not save this group address on your phone.')}
  if(beta.host&&beta.host!==host)nativeApp.removeBoardToken(beta.host);
  write('guestHost','');betaStopSharing();beta.host=host;beta.token=token;offline=false;nativeApp.getLiftAlerts?.(host);field.value='';
  if(dialogName==='group')hideModal();
  source();render();toast('Group connected. Your recordings stay private unless you share them.');
 }catch(e){
  if(ticket===beta.revision&&field.isConnected)feedback.textContent=e.message;
 }finally{
  if(ticket===beta.revision){
   beta.busy=false;button.disabled=false;field.disabled=false;
   if(field.isConnected&&$('#betaHost'))$('#betaHost').disabled=false;
   if(dialogName==='group'&&!field.isConnected)groupModal();
  }
 }
}
function disconnectGroup(){
 if(!nativeApp)return;
 const host=beta.host;
 beta.revision++;beta.busy=false;betaStopSharing();
 beta.host='';beta.token='';offline=true;
 write('betaHost','');write('guestHost',publicWaitHost);
 if(host&&host===betaHost(publicWaitHost))write('autoJoin','off');
 if(host)nativeApp.removeBoardToken(host);
 hideModal();source();render();toast('Disconnected. You’re viewing this phone’s passes.');
}
