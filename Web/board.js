
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)], nativeApp=window.SquawNative, isFile=location.protocol==='file:', asset=window.resourcePath;
// The kttimes.app web edition shows lifts and the map only. Recording, My day and traffic stay in the iPhone app.
const webEdition=!nativeApp&&!!window.KTTimesWeb, appStoreURL=webEdition&&/^https:\/\/apps\.apple\.com\//.test(window.KTTimesWeb.appStore||'')?window.KTTimesWeb.appStore:'';
let offline=!!nativeApp||isFile||webEdition;
const allFeatures=[...mountain.lifts,...mountain.trails], feat=Object.fromEntries(allFeatures.map(f=>[f.id,f]));
const small=()=>matchMedia('(max-width: 780px)').matches;
const read=(name,fallback)=>{try{return JSON.parse(localStorage.getItem('st2-'+name))??fallback}catch{return fallback}}, write=(name,data)=>{try{localStorage.setItem('st2-'+name,JSON.stringify(data));return true}catch{return false}};
const today=()=>SkiEngine.clock(Date.now()).date,num=n=>Number(n).toLocaleString('en-US'),clamp=(n,a,b)=>Math.min(b,Math.max(a,n)), fmtHr=(h)=>`${h%12||12} ${h%24<12?'AM':'PM'}`;
const labelDate=day=>new Date(day+'T12:00:00-08:00').toLocaleDateString('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',year:'numeric'});
const timeStr=t=>new Date(t).toLocaleTimeString('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'});
const esc=(v='')=>String(v).replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const ico=(n,size=20,cl='')=>`<svg class="ico ${cl}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[n]||glyphs.info}</svg>`;
const iconBtn=(a,i,t,cl='')=>`<button type="button" class="ib ${cl}" data-act="${a}" title="${t}" aria-label="${t}">${ico(i)}</button>`;
const distance=(a,b)=>Math.hypot((a[0]-b[0])*86200,(a[1]-b[1])*111195);
const state={side:'Palisades',tab:'lifts',open:true,expanded:true,mapMode:'open',fromList:false,sel:null,day:today(),hour:-1,cellMode:false,myPasses:null,sort:'popular',fav:read('fav',[]),dayMode:'all',layers:read('layers',{trails:true,lifts:true,labels:true,green:true,blue:true,black:true,double:true,terrain:true}),track:null,focus:null,fix:null,elev:false};
const grades={green:'Beginner',blue:'Intermediate',black:'Advanced',double:'Expert'}, trailColor={green:'#138553',blue:'#1769cc',black:'#242e3c',double:'#192535'};
const popular=['kt-22','headwall-express','gold-coast-express','siberia-express','shirley-lake-express','red-dog-express','gold-coast-funitel','big-blue-express','granite-chief','summit-six','roundhouse','sherwood-express','treeline-cirque','scott','alpine-bowl','lakeview','resort-chair','silverado','solitude','emigrant','far-east-express','aerial-tram','olympic-lady','wa-she-shu'].map(n=>'l-'+n);
const priority=f=>popular.includes(f.id)?popular.indexOf(f.id):50-(f.lengthM||0)/1000;
let board={counts:{},lifts:{}},lastContact=0,loadError='';
const liftByTraffic=mountain.lifts.slice().sort((a,b)=>priority(a)-priority(b));
const aliases=new Map(mountain.trails.map(f=>[f.id,mountain.trails.find(v=>v.name===f.name&&v.side===f.side).id])); const canonical=id=>aliases.get(id)||id;
const atTime=(id,h=state.hour)=>{let record=trafficCounts()[canonical(id)];return h<0?record?.total:record?.hours[h]};
// Remove obsolete per-ride tags on upgrade. Recorded tracks remain private.
try{localStorage.removeItem('st2-lineChoices')}catch{}
function community(id){
 const raw=board.lifts[id],elapsed=Date.now()-lastContact;
 if(!raw||state.day!==today()||board.date&&board.date!==state.day||elapsed<0||elapsed>=120000)return null;
 // Only use the lift aggregate, including when reading an older board.
 const {n,age,minutes,band,ttlMs,prediction:p}=raw;
 if(!Number.isInteger(n)||n<3||!Number.isInteger(age)||age<0||age>5)return null;
 if(elapsed>=Math.min((5-age)*60000,ttlMs??300000))return null;
 if(minutes==null?!['0–4 min','5–9 min','10–19 min','20+ min'].includes(band):
    !Number.isInteger(minutes)||minutes<0||minutes>180)return null;
 const result={n,minutes,band,ttlMs,age:age+Math.floor(elapsed/60000)};
 if(board.unlocked&&minutes!=null&&n>=4&&age<3&&Number.isInteger(p?.minutes)&&p.minutes>=0&&p.minutes<=180&&
    Number.isInteger(p.ttlMs)&&p.ttlMs<=60000&&elapsed<p.ttlMs){
   result.prediction={minutes:p.minutes,predicted:true}
 }
 return result
}
// Never derive an exact value from a locked range. Gray means no recent time.
const waitScale=[
 [5,'#ffa448','0–4'],[10,'#fc721b','5–9'],[15,'#ed4312','10–14'],
 [20,'#d32112','15–19'],[Infinity,'#a00620','20+']
];
function waitColor(r){
 if(r?.minutes!=null)return waitScale.find(([n])=>r.minutes<n)?.[1]||'#607586';
 return ({'0–4 min':'#ffa448','5–9 min':'#fc721b','10–19 min':'#ed4312','20+ min':'#a00620'})[r?.band]||'#607586'
}
const waitHue=n=>n==null?'#536674':n<=5?'#007457':n<=10?'#12344d':n<20?'#bc460c':'#b42122';
const underFive=r=>!!r?.forecast&&r.minutes===0;
const waitNumber=r=>r?.minutes==null?r?.band?.split(' ')[0]:underFive(r)?'<5':r.predicted&&!r.minutes?'<1':String(r.minutes);
const waitText=r=>r?.minutes!=null?waitNumber(r)+' min':r?.band||'No estimate';
const getVisible=()=>liftByTraffic.filter(l=>l.side===state.side);
let personalPasses={};
function countsFromDevice(){
 const log=read('passLog',{}),counts={};
 if(!state.track?.preview&&state.track?.points?.length)log[state.track.start]=passBuckets(state.track,true);
 for(const entries of Object.values(log))for(const h of entries){
   if(h.date!==state.day)continue;
   const spot=h.trailId||h.cellId||(h.unnamed?'unnamed':'all'),row=counts[spot]??={total:0,hours:{}};
   row.total+=h.passes;row.hours[h.hour]=(row.hours[h.hour]||0)+h.passes
 }
 return {date:state.day,counts,lifts:{},unlocked:false}
}
// Community counts need three skiers per run, so a day you skied opens on your
// own passes until you choose otherwise.
const privateTraffic=()=>offline||(state.myPasses??!!personalPasses.all?.total);
// The map looks up every visible spot per frame. Check each board just once.
let checkedBoard,uniqueOnly=false;
function legacyTraffic(){
 if(privateTraffic())return false;
 if(checkedBoard!==board){
   checkedBoard=board;
   uniqueOnly=!Object.keys(board.passes||{}).length&&Object.keys(board.counts||{}).length>0
 }
 return uniqueOnly
}
const trafficCounts=()=>privateTraffic()?personalPasses:legacyTraffic()?board.counts:board.passes||{};
let requestNo=0;
async function sync(){
 if(state.day===today()&&typeof syncResort==='function')syncResort();
 const n=++requestNo,started=Date.now();
 try{
 if(typeof rebuildPassLog==='function'){
   try{await rebuildPassLog(state.day)}catch{}
   if(n!==requestNo)return;
 }
 personalPasses=countsFromDevice().counts;
 if(!offline&&state.tab==='traffic'&&privateTraffic())refreshInfo();
 const host=nativeApp&&offline&&state.day===today()&&guestHost();
 const next=host?await betaRequest(host,'','GET',undefined,state.day,true):offline?{date:state.day,counts:personalPasses,lifts:{},unlocked:false}:await sendApi('GET');
 if(n!==requestNo)return;
 board=next;loadError='';lastContact=started;
 announceActivity();
 }catch(e){
 if(n!==requestNo)return;
 loadError=e.message;board={counts:{},lifts:{}};
 }
 refreshInfo();
}
async function sendApi(method,payload){
 if(nativeApp){if(!beta.token)throw Error('Connect your group first.');return betaRequest(beta.host,beta.token,method,payload,state.day)}
 const res=await fetch('/api/board?date='+encodeURIComponent(state.day),{method,credentials:'same-origin',cache:'no-store',headers:payload?{'Content-Type':'application/json'}:{},body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw new Error(res.status===401?'Sign in to contribute.':res.status===400?'Report outside the allowed time or location.':'Community board unavailable.');
 return res.json()
}
function source(day=today()){
 state.day=day;personalPasses={};state.myPasses=null;requestNo++;board={counts:{},lifts:{}};loadError='';lastContact=0;
 sync();
}
