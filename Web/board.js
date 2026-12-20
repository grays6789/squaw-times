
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
const state={side:'Palisades',tab:'lifts',open:true,expanded:true,mapMode:'all',fromList:false,sel:null,sample:false,day:today(),hour:-1,cellMode:false,sort:'popular',fav:read('fav',[]),compare:[],layers:read('layers',{trails:true,lifts:true,labels:true,green:true,blue:true,black:true,double:true,terrain:true}),track:null,focus:null,fix:null,elev:false};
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
   return {total:n,hours}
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
   const min=[14,6,9,3,11,5,8,4,6,10,6,12,5,2,4,7][i]??(2+Math.floor(seeded(r.id)*8));
   let n=8+Math.floor(seeded('n'+r.id)*28),age=1+Math.floor(seeded('f'+r.id)*4);
   lifts[r.id]={minutes:min,n,age,lanes:{single:{minutes:Math.max(1,min-4),n:Math.floor(n*.45),age:age+1},regular:{minutes:min+1,n:Math.ceil(n*.55),age}}};
 });
 return sampleCache={date:sampleDate,counts,lifts,unlocked:true};
}
const current=()=>state.sample?fakeBoard():board;
const aliases=new Map(mountain.trails.map(f=>[f.id,mountain.trails.find(v=>v.name===f.name&&v.side===f.side).id])); const canonical=id=>aliases.get(id)||id;
const atTime=(id,h=state.hour)=>{let record=current().counts[canonical(id)];return h<0?record?.total:record?.hours[h]};
const community=id=>{const a=current().lifts[id];return !a?.n&&a?.manual?{...a.manual,manualOnly:true}:a};
const waitHue=n=>n==null?'#65707b':n<6?'#057757':n<11?'#a26300':'#d34124';
const waitText=r=>r?.minutes!=null?`${r.minutes} min`:r?.band||'No estimate';
const getVisible=()=>liftByTraffic.filter(l=>l.side===state.side);
function countsFromDevice(){
 const dates=read('own',{}),counts={};for(const [k,hours] of Object.entries(dates[state.day]||{}))counts[k]={total:1,hours:Object.fromEntries(hours.map(h=>[h,1]))};return {date:state.day,counts,lifts:{},unlocked:false}
}
let requestNo=0;
async function sync(){
 if(state.sample)return;
 if(state.day===today()&&typeof syncResort==='function')syncResort();
 const n=++requestNo;
 try{
 const next=offline?countsFromDevice():await sendApi('GET');
 if(n!==requestNo||state.sample)return;
 if(!offline&&next.date===today()&&board.date===next.date){let resumed=state.fav.filter(id=>!board.lifts[id]?.n&&next.lifts[id]?.n);if(resumed.length)toast(resumed.map(id=>feat[id]?.name).join(', ')+': uphill rides detected. Check the official report for access.')}board=next;loadError='';lastContact=Date.now();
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
 state.sample=isSample;state.day=day;requestNo++;board={counts:{},lifts:{}};loadError='';lastContact=0;
 if(!isSample)sync();
}
