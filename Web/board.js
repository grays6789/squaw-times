
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)], nativeApp=window.SquawNative, isFile=location.protocol==='file:', asset=window.resourcePath;
let offline=!!nativeApp||isFile;
const allFeatures=[...mountain.lifts,...mountain.trails], feat=Object.fromEntries(allFeatures.map(f=>[f.id,f]));
const small=()=>matchMedia('(max-width: 780px)').matches;
const read=(name,fallback)=>{try{return JSON.parse(localStorage.getItem('st2-'+name))??fallback}catch{return fallback}}, write=(name,data)=>{try{localStorage.setItem('st2-'+name,JSON.stringify(data));return true}catch{return false}};
const today=()=>SkiEngine.clock(Date.now()).date, sampleDate='2026-02-14',num=n=>Number(n).toLocaleString('en-US'),clamp=(n,a,b)=>Math.min(b,Math.max(a,n)), fmtHr=(h)=>`${h%12||12} ${h<12?'AM':'PM'}`;
const labelDate=day=>new Date(day+'T12:00:00-08:00').toLocaleDateString('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',year:'numeric'});
const timeStr=t=>new Date(t).toLocaleTimeString('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'});
const esc=(v='')=>String(v).replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const ico=(n,size=20,cl='')=>`<svg class="ico ${cl}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[n]||glyphs.info}</svg>`;
const iconBtn=(a,i,t,cl='')=>`<button type="button" class="ib ${cl}" data-act="${a}" title="${t}" aria-label="${t}">${ico(i)}</button>`;
const distance=(a,b)=>Math.hypot((a[0]-b[0])*86200,(a[1]-b[1])*111195);
const state={side:'Palisades',tab:'lifts',open:true,expanded:true,mapMode:'open',fromList:false,sel:null,sample:false,day:today(),hour:-1,cellMode:false,myPasses:false,sort:'popular',fav:read('fav',[]),compare:[],layers:read('layers',{trails:true,lifts:true,labels:true,green:true,blue:true,black:true,double:true,terrain:true}),track:null,focus:null,fix:null,elev:false};
const grades={green:'Beginner',blue:'Intermediate',black:'Advanced',double:'Expert'}, trailColor={green:'#138553',blue:'#1769cc',black:'#242e3c',double:'#192535'};
function seeded(str){let val=191;for(let c of str)val=(Math.imul(val,31)+c.charCodeAt(0))>>>0;return Math.abs(Math.sin(val*51.74)*999)%1}
const popular=['kt-22','headwall-express','gold-coast-express','siberia-express','shirley-lake-express','red-dog-express','gold-coast-funitel','big-blue-express','granite-chief','summit-six','roundhouse','sherwood-express','treeline-cirque','scott','alpine-bowl','lakeview','resort-chair','silverado','solitude','emigrant','far-east-express','aerial-tram','olympic-lady','wa-she-shu'].map(n=>'l-'+n);
const priority=f=>popular.includes(f.id)?popular.indexOf(f.id):50-(f.lengthM||0)/1000;
let board={counts:{},lifts:{}},lastContact=0,loadError='',sampleCache;
const liftByTraffic=mountain.lifts.slice().sort((a,b)=>priority(a)-priority(b));
function fakeBoard(){
 if(sampleCache)return sampleCache;
 const counts={},lifts={},density={};
 function bucket(k,n){
   n=Math.round(n);let hours={};
   [0.061,.195,.347,.31,.217,.238,.18,.103,.022].forEach((v,j)=>{let count=Math.round(n*v*(.62+seeded(k+j)*.78));if(count>=3)hours[j+8]=count});
   return {total:Object.values(hours).reduce((a,b)=>a+b,0),hours}
 }
 counts.all=bucket('all',1842);
 for(const r of mountain.trails){
   let vol=({'t-mountain-run':834,'t-gold-coast-face':483,'t-gold-coast':706,'t-siberia-bowl':387,'t-easy-slider':521})[r.id]||Math.round((.32+seeded(r.id)*.93)*({green:360,blue:305,black:187,double:88}[r.level]||190));
   counts[r.id]=bucket(r.id,vol);
   r.path.slice(1).forEach((pt,j)=>{const pre=r.path[j],N=Math.ceil(distance(pt,pre)/45);for(let i=0;i<=N;i++){
    const id=SkiEngine.cell(pre[0]+(pt[0]-pre[0])*i/N,pre[1]+(pt[1]-pre[1])*i/N);density[id]=Math.max(density[id]||0,vol);
   }})
 }
 for(const [key,v] of Object.entries(density))counts[key]=bucket(key,Math.round(v*(.35+.64*seeded(key))));
 liftByTraffic.forEach((r,i)=>{
   if(r.type==='magic_carpet'||r.id==='l-silverado')return;
   if(i%5===1||i%6===5)return;
   const min=[14,6,22,3,11,5,8,4,16,10,6,12,5,2,4,7][i]??(2+Math.floor(seeded(r.id)*8));
   let n=8+Math.floor(seeded('n'+r.id)*28),age=1+Math.floor(seeded('f'+r.id)*4);
   lifts[r.id]={minutes:min,n,age,lanes:{single:{minutes:Math.max(1,min-4),n:Math.floor(n*.45),age:age+1},regular:{minutes:min+1,n:Math.ceil(n*.55),age}}};
 });
 return sampleCache={date:sampleDate,counts,lifts,unlocked:true};
}
const current=()=>state.sample?fakeBoard():board;
const aliases=new Map(mountain.trails.map(f=>[f.id,mountain.trails.find(v=>v.name===f.name&&v.side===f.side).id])); const canonical=id=>aliases.get(id)||id;
const atTime=(id,h=state.hour)=>{let record=trafficCounts()[canonical(id)];return h<0?record?.total:record?.hours[h]};
const laneName=k=>k==='single'?'Singles':k==='regular'?'Regular':'All lines';
const cohort=r=>['regular','single'].find(k=>r?.lanes?.[k]?.n===r.n)||'all';
function community(id){
 const raw=current().lifts[id],elapsed=state.sample?0:Date.now()-lastContact;
 if(!raw||!state.sample&&(state.day!==today()||board.date&&board.date!==state.day||elapsed<0||elapsed>=120000))return null;
 function fresh(row){
   if(!row||!Number.isInteger(row.n)||row.n<3||!Number.isInteger(row.age)||row.age<0||row.age>5)return null;
   if(!state.sample&&elapsed>=Math.min((5-row.age)*60000,row.ttlMs??300000))return null;
   if(row.minutes==null?!['0–4 min','5–9 min','10–19 min','20+ min'].includes(row.band):
      !Number.isInteger(row.minutes)||row.minutes<0||row.minutes>180)return null;
   return {...row,age:row.age+Math.floor(elapsed/60000)};
 }
 const value=fresh(raw);
 if(!value)return null;
 const lanes={};
 for(const k of ['regular','single']){
   const lane=fresh(raw.lanes?.[k]);
   if(lane&&lane.n<=value.n)lanes[k]=lane
 }
 return {...value,lanes,lane:cohort({...value,lanes})}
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
const waitHue=n=>n==null?'#65707b':n<6?'#057757':n<11?'#a26300':'#d34124';
const underFive=r=>!!(r?.forecast||r?.resort)&&r.minutes===0;
const waitNumber=r=>r?.minutes==null?r?.band?.split(' ')[0]:underFive(r)?'<5':(r.forecast||r.resort?'~':'')+r.minutes;
const waitText=r=>r?.minutes!=null?waitNumber(r)+' min':r?.band||'No estimate';
const getVisible=()=>liftByTraffic.filter(l=>l.side===state.side);
let personalPasses={};
function countsFromDevice(sampleOnly=false){
 const log=sampleOnly?{}:read('passLog',{}),counts={};
 if(state.track?.points?.length&&(sessionKey==='sample')===sampleOnly)log[state.track.start]=passBuckets(state.track);
 for(const entries of Object.values(log))for(const h of entries){
   if(h.date!==(sampleOnly?sampleDate:state.day))continue;
   const spot=h.trailId||h.cellId||'all',row=counts[spot]??={total:0,hours:{}};
   row.total+=h.passes;row.hours[h.hour]=(row.hours[h.hour]||0)+h.passes
 }
 return {date:state.day,counts,lifts:{},unlocked:false}
}
const privateTraffic=()=>state.myPasses||(!state.sample&&offline);
// The map looks up every visible spot per frame. Check each board just once.
let checkedBoard,uniqueOnly=false;
function legacyTraffic(){
 if(state.sample||privateTraffic())return false;
 if(checkedBoard!==board){
   checkedBoard=board;
   uniqueOnly=!Object.keys(board.passes||{}).length&&Object.keys(board.counts||{}).length>0
 }
 return uniqueOnly
}
const trafficCounts=()=>privateTraffic()?personalPasses:state.sample?fakeBoard().counts:legacyTraffic()?board.counts:board.passes||{};
let requestNo=0;
async function sync(){
 if(state.sample)return;
 if(state.day===today()&&typeof syncResort==='function')syncResort();
 const n=++requestNo,started=Date.now();
 try{
 if(typeof rebuildPassLog==='function'){
   try{await rebuildPassLog(state.day)}catch{}
   if(n!==requestNo||state.sample)return;
 }
 personalPasses=countsFromDevice().counts;
 if(!offline&&state.tab==='traffic'&&state.myPasses)refreshInfo();
 const host=nativeApp&&offline&&state.day===today()&&guestHost();
 const next=host?await betaRequest(host,'','GET',undefined,state.day,true):offline?{date:state.day,counts:personalPasses,lifts:{},unlocked:false}:await sendApi('GET');
 if(n!==requestNo||state.sample)return;
 board=next;loadError='';lastContact=started;
 if(!offline)announceActivity();
 }catch(e){
 if(n!==requestNo||state.sample)return;
 loadError=e.message;board={counts:{},lifts:{}};
 }
 if(!state.sample)refreshInfo();
}
async function sendApi(method,payload){
 if(nativeApp){if(!beta.token)throw Error('Connect your group first.');return betaRequest(beta.host,beta.token,method,payload,state.day)}
 const res=await fetch('/api/board?date='+encodeURIComponent(state.day),{method,credentials:'same-origin',cache:'no-store',headers:payload?{'Content-Type':'application/json'}:{},body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw new Error(res.status===401?'Sign in to contribute.':res.status===400?'Report outside the allowed time or location.':'Community board unavailable.');
 return res.json()
}
function source(isSample,day=today()){
 state.sample=isSample;state.day=day;personalPasses={};state.myPasses=false;requestNo++;board={counts:{},lifts:{}};loadError='';lastContact=0;
 if(!isSample)sync();
}
