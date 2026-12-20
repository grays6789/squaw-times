
'use strict';
const atlas=(()=>{
 let c,g,w=0,h=0,z=.19,lng=-120.251,lat=39.191,dy=0,frame,marks=[],occupied=[],pointer={},gesture=null,held,lastTap,watcher,pos,detailLevel=0;
 const bg=new Image(), rad=Math.PI/180;
 const colors=['#749ab6','#166ece','#0d638a','#efa22b','#eb531f','#ba231b'];
 const zones=[[-120.235,39.1989,'OLYMPIC VALLEY'],[-120.2625,39.1978,'HIGH CAMP'],[-120.2422,39.1816,'KT-22'],[-120.2697,39.1809,'SIBERIA'],[-120.248,39.1792,'THE SADDLE'],[-120.278,39.2029,'SHIRLEY LAKE'],[-120.2368,39.1679,'ALPINE MEADOWS'],[-120.2464,39.1471,'ALPINE BOWL'],[-120.227,39.1406,'SHERWOOD'],[-120.246,39.1575,'SUMMIT'],[-120.21895,39.199,'RESORT BASE']];
 function xy(l,o){return [(l-lng)*86200*z+w/2,(lat-o)*111195*z+h/2+dy]}
 function ll(x,y){return [lng+(x-w/2)/86200/z,lat-(y-h/2-dy)/111195/z]}
 function invalidate(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw()})}
 function siz(){if(!c)return;w=c.clientWidth;h=c.clientHeight;let d=Math.min(devicePixelRatio||1,2.5);c.width=w*d;c.height=h*d;g.setTransform(d,0,0,d,0,0);pad();invalidate()}
 function pad(){dy=0;if(small()&&$('#rail').classList.contains('open')){dy=-Math.min(h*.3,$('#rail').offsetHeight*.48)+25;}else if(!small())dy=state.tab==='traffic'? -12:8;}
 function home(){
   if(c&&(c.clientWidth!==w||c.clientHeight!==h))siz();
   let alp=state.side==='Alpine';lng=alp?-120.2378:-120.2518;lat=alp?39.152:39.1919;
   z=alp?Math.min((w-45)/2950,(h-105)/3270):Math.min((w-90)/5720,(h-90)/2940);
   if(w<720){z=alp?Math.max(z,.145):Math.max(z,.15);if(!alp){lng=-120.246;lat=39.1907}}
   z=Math.max(.094,z);pad();invalidate();
 }
 function fit(path,zoomMax=.56){
   if(!path?.length)return;
   if(c&&(c.clientWidth!==w||c.clientHeight!==h))siz();
   let l=Infinity,r=-Infinity,t=-Infinity,b=Infinity;
   for(const [x,y] of path){l=Math.min(l,x);r=Math.max(r,x);t=Math.max(t,y);b=Math.min(b,y)}
   lng=(l+r)/2;lat=(t+b)/2;pad();
   z=clamp(Math.min((w-78)/((r-l)*86200+1),Math.max(140,h+dy*2-108)/((t-b)*111195+1)),.102,zoomMax);invalidate();
 }
 function zoom(mult,x=w/2,y=h/2+dy){let loc=ll(x,y);z=clamp(z*mult,.087,2.5);anchor(loc,x,y)}
 function anchor(loc,x,y){let n=ll(x,y);lng+=loc[0]-n[0];lat+=loc[1]-n[1];lng=clamp(lng,-120.291,-120.216);lat=clamp(lat,39.13,39.211);invalidate()}
 function stroke(pts,color,width,dash=[],opacity=1){
   g.globalAlpha=opacity;g.strokeStyle=color;g.lineWidth=width;g.setLineDash(dash);g.beginPath();
   for(let i=0;i<pts.length;i++){const p=pts[i];if(i)g.lineTo(p[0],p[1]);else g.moveTo(p[0],p[1])}g.stroke();g.setLineDash([]);g.globalAlpha=1;
 }
 function circle(x,y,r,col,border,line=1){g.fillStyle=col;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();if(border){g.strokeStyle=border;g.lineWidth=line;g.stroke()}}
 function text(t,x,y,font,col,halo=0){g.textAlign='center';g.textBaseline='middle';g.font=font;if(halo){g.lineWidth=halo;g.strokeStyle='rgba(255,255,255,.94)';g.strokeText(t,x,y)}g.fillStyle=col;g.fillText(t,x,y)}
 function round(x,y,w,h,r,col){g.fillStyle=col;g.beginPath();if(g.roundRect)g.roundRect(x,y,w,h,r);else g.rect(x,y,w,h);g.fill()}
 function at(path,pct){
   let lengths=path.slice(1).map((p,i)=>Math.hypot(path[i][0]-p[0],path[i][1]-p[1])),d=lengths.reduce((a,b)=>a+b,0)*pct;
   for(let i=0;i<lengths.length;i++){if(lengths[i]>=d){let t=d/(lengths[i]||1);return path[i].map((p,j)=>p+(path[i+1][j]-p)*t)}d-=lengths[i]}return path[0]
 }
 function can(x,y,a,b,force=false){
   let L=x-a/2,R=x+a/2,T=y-b/2,B=y+b/2;
   if(L<4||R>w-4||T<4||B>h-10)return false;
   if(!force&&occupied.some(r=>L<r[1]&&R>r[0]&&T<r[3]&&B>r[2]))return false;
   occupied.push([L,R,T,B]);return true
 }
 function tint(id){let n=atTime(id);if(!n)return '#8a9cad';let mul=state.hour<0?1:.28;return colors[[60,125,220,360,550,Infinity].findIndex(a=>a*mul>n)]}
 const sPts=f=>f.path.map(pt=>xy(...pt));
 const onlyOpen=()=>state.tab==='map'&&state.mapMode==='open';
 const showLift=l=>!onlyOpen()||l.side===state.side&&canRide(reportFor(l.id));
 function visible(f){return state.layers[f.level]!==false&&!onlyOpen()&&!(state.tab==='map'&&state.mapMode==='lifts')}
 const drawLifts=()=>state.layers.lifts&&!(state.tab==='map'&&state.mapMode==='runs');
 function liftPin(l){
   const active=state.sel===l.id,t=reports(l.id),name=liftName(l).replace(' Express','').replace('Base to Base · Palisades','B2B · Palisades').replace('Base to Base · Alpine','B2B · Alpine');
   const status=reportFor(l.id);
   const label=status?.status==='partial'?'Mid only':isUnavailable(status)?statusWords[status.status]:t?.minutes!=null?`${t.forecast||t.resort?'~':''}${t.minutes}m`:t?.band?.split(' ')[0]||(status?.status==='open'?'Open':'');
   const pts=sPts(l);const size=small()?12:13;
   let font=`700 ${size}px Body`;g.font=font;
   let tw=Math.ceil(g.measureText(name).width)+17, a=label?tw+Math.ceil(g.measureText(label).width)+11:tw,b=small()?28:29;
   for(let f of [.5,.3,.72,.15,.88]){
    let [x,y]=at(pts,f);x=Math.round(x);y=Math.round(y);
    if(!can(x,y,a+12,b+12))continue;
    marks.push([x,y,a,b,l.id]);g.save();g.shadowColor='#142c4e40';g.shadowBlur=6;g.shadowOffsetY=2;
    round(x-a/2,y-b/2,a,b,6,active?'#f44323':'#fff');g.restore();
    let hue=status?.status==='hold'||status?.status==='delayed'?'#855200':status?.status==='open'&&t?.minutes==null?'#00623e':waitHue(t?.minutes),mx=x-a/2+tw;text(name,x-a/2+tw/2,y+.5,font,active?'#fff':'#152233');
    if(!label)break;
    round(mx-1,y-b/2+3,a-tw-2,b-6,4,active?'#ffffff':['hold','delayed'].includes(status?.status)?'#ffe9b2':t?.minutes==null&&status?.status!=='open'?'#e9edf0':t?.minutes==null||t.minutes<6?'#cef1de':t.minutes<11?'#fff0c7':'#ffe0d9');
    text(label,mx+(a-tw)/2-2,y+.5,font,hue);break;
   }
 }
 function route(){
   let q=state.track;if(!q)return;
   let a=state.focus??[0,q.points.length-1],end=state.cursor??a[1];
   let pts=q.points.slice(a[0],end+1),chain=[];
   for(let p of pts){if(p.break&&chain.length){stroke(chain,'#fff',7);stroke(chain,'#f3421c',4.3);chain=[]}chain.push(xy(p.lng,p.lat))}
   if(chain.length){stroke(chain,'#fff',7);stroke(chain,'#f3421c',4.3);circle(...chain.at(-1),6,'#f3421c','#fff',3)}
 }
 function draw(){
   if(!w||!h||state.tab==='lifts')return;
   const traffic=state.tab==='traffic',replay=state.tab==='day'&&state.track;
   g.fillStyle='#dbe7ed';g.fillRect(0,0,w,h);g.lineCap='round';g.lineJoin='round';
   const [bx,by]=xy(-120.325,39.225),[ex,ey]=xy(-120.21,39.126);
   if(bg.naturalWidth&&state.layers.terrain){g.drawImage(bg,bx,by,ex-bx,ey-by);if(bx>0){g.save();g.translate(bx,0);g.scale(-1,1);g.drawImage(bg,0,by,ex-bx,ey-by);g.restore()}}
   // Subtle blue cast softens the edges outside the published survey.
   if(ex<w||by>0||ey<h){for(let [x1,y1,x2,y2,a,b,d,e] of [[ex-90,0,ex,0,ex-90,0,95,h],[0,by+70,0,by,0,by-1,w,72],[0,ey-70,0,ey,0,ey-70,w,72]]){
    const grad=g.createLinearGradient(x1,y1,x2,y2);grad.addColorStop(0,'#dbe7ed00');grad.addColorStop(1,'#dbe7ed');g.fillStyle=grad;g.fillRect(a,b,d,e)
   }}
   let lines=mountain.trails.filter(visible).map(f=>[f,sPts(f)]);
   if(traffic&&state.cellMode)for(const id of Object.keys(current().counts)){
     if(!/^\d+_\d+$/.test(id)||!atTime(id))continue;
     const [x,y]=xy(...SkiEngine.center(id));const len=150*z;
     g.globalAlpha=.53;round(x-len/2+1,y-len/2+1,len-2,len-2,Math.min(4,len/6),tint(id));g.globalAlpha=1
   }
   if(state.layers.trails||traffic){
     const lw=clamp(z*5.5+0.85,1.55,3.8);
     for(let [r,p] of lines)stroke(p,'#ffffff',lw+1.7,[],.75);
     for(let [r,p] of lines)stroke(p,traffic?tint(r.id):trailColor[r.level]||'#536073',lw+(traffic?1.35:0),r.level==='double'&&!traffic?[3,3]:[],replay||state.cellMode&&traffic?.36:traffic&&!atTime(r.id)?.5:.91);
   }
   if(drawLifts())for(let l of mountain.lifts){
    if(!showLift(l))continue;
    const pts=sPts(l),on=state.sel===l.id;g.globalAlpha=.9;
    if(l.type==='magic_carpet'&&z<.32&&!onlyOpen())continue;
    const operating=traffic||replay?null:reportFor(l.id);
    const shade=canRide(operating)?'#005e49':operating?.status==='hold'?'#98600d':operating?.status==='closed'?'#687684':'#141d28';
    stroke(pts,'#fff',3.9,[],.8);stroke(pts,on?'#f43d1f':shade,on?3:1.7,operating?.status==='closed'?[4,3]:[],traffic?.55:1);
    const n=Math.floor((l.lengthM||0)*z/28);for(let j=1;j<n;j++){let [x,y]=at(pts,j/n);if(x<0||x>w||y<0||y>h)continue;
     let p=at(pts,j/n+.012);g.save();g.translate(x,y);g.rotate(Math.atan2(p[1]-y,p[0]-x));stroke([[0,-3.1],[0,3.1]],shade,1.6);g.restore()}
    for(let [x,y] of [pts[0],pts.at(-1)])circle(x,y,3.4,'white',shade,1.8)
   }
   let selected=feat[state.sel];if(selected){let pts=sPts(selected);stroke(pts,'#fff',8);stroke(pts,'#fc431e',4.8);circle(...pts[0],5,'#fc431e','#fff',2);circle(...pts.at(-1),5,'#fff','#fc431e',3)}
   else if(state.sel&&state.sel.includes('_')){let [x,y]=xy(...SkiEngine.center(state.sel));let d=z*150;round(x-d/2,y-d/2,d,d,3,'#fc471b45');g.lineWidth=2.4;g.strokeStyle='#ee3714';g.strokeRect(x-d/2,y-d/2,d,d);circle(x,y,4,'#ee3714','#fff',2)}
   marks=[];occupied=[];for(let it of $$('#mapview .over')){let b=it.getBoundingClientRect(),u=c.getBoundingClientRect();if(b.width)occupied.push([b.x-u.x-3,b.right-u.x+3,b.y-u.y-3,b.bottom-u.y+3])}
   if(state.layers.labels){
    if(!traffic&&!replay&&drawLifts()){
     if(selected?.id.startsWith('l-'))liftPin(selected);
     const order=liftByTraffic.filter(showLift).map(l=>({l,rank:liftOrder[reportFor(l.id)?.status]??5})).sort((a,b)=>a.rank-b.rank);
     for(let {l,rank} of order){if(l!==selected&&(rank<2||priority(l)<(z<.155?12:z<.24?20:29)||z>.35||l.lengthM>1050)&&!(l.type==='magic_carpet'&&z<.6&&!onlyOpen()))liftPin(l)}
    }
    if(!small()||z>.23)for(let [x,y,t] of zones){let [u,v]=xy(x,y);if(can(u,v,t.length*8.7+8,23)){
      g.save();if('letterSpacing' in g)g.letterSpacing='1.5px';text(t,u,v,'700 12px Body','#3b5164',3.4);g.restore()
    }}
    if((!small()||traffic||state.mapMode==='runs'||z>=.24||selected?.level)&&!replay&&!(traffic&&state.cellMode)&&(state.layers.trails||traffic))for(let r of mountain.trails.slice().sort((a,b)=>(state.sel===b.id?1e6:b.lengthM)-(state.sel===a.id?1e6:a.lengthM))){
      if(!visible(r)||r.lengthM*z<(traffic?27:68)&&state.sel!==r.id)continue;
      let pts=sPts(r), t=r.name.split(' (')[0],n=traffic&&!state.cellMode?atTime(r.id):null;
      if(n)t+='  '+n;
      g.font='700 12px Body';let a=g.measureText(t).width+11;
      for(let portion of [.48,.75,.24]){
        let [u,v]=at(pts,portion);if(!can(u,v,a+(z<.24?20:7),traffic?33:22))continue;
        marks.push([u,v,a,19,r.id]);
        if(traffic&&n){round(u-a/2,v-10,a,20,5,'#ffffffee');text(t,u,v+.4,'700 12px Body','#202e3d')}
        else text(t,u,v,'700 12px Body',state.sel===r.id?'#ab240a':'#263d51',3.7);
        break
      }
    }
   }
   if(replay||isTracking())route();
   if(state.fix){let [x,y]=xy(...state.fix);circle(x,y,16,'#1660f036');circle(x,y,7,'#1568ed','#fff',3)}
   let amount=[1000,500,200,100,50,20,10].find(v=>v*z<(small()?54:92))||10;
   $('#scale').innerHTML=`<span style="width:${amount*z}px"></span>${amount} m`;
 }
 function pick(x,y,area=false){
   if(!area&&!(state.tab==='traffic'&&state.cellMode)){
    let hit=marks.find(([a,b,p,q])=>Math.abs(x-a)<p/2+3&&Math.abs(y-b)<q/2+4);
    if(hit)return selectFeature(hit[4],false);
    let best=small()?13:8,id=null;
    const list=[...(state.layers.trails||state.tab==='traffic'?mountain.trails.filter(visible):[]),...(state.tab!=='traffic'&&drawLifts()?mountain.lifts.filter(showLift):[])];
    for(const f of list){let ps=sPts(f);for(let i=1;i<ps.length;i++){let [a,b]=ps[i-1],[u,v]=ps[i],m=u-a,n=v-b,r=clamp(((x-a)*m+(y-b)*n)/(m*m+n*n||1),0,1),dist=Math.hypot(a+m*r-x,b+n*r-y);if(dist<best){best=dist;id=f.id}}}
    if(id)return selectFeature(id,false)
   }
   if(!area&&state.tab!=='traffic'){
     if(state.sel){state.sel=null;state.open=false;state.fromList=false;render()}
     return
   }
   let id=SkiEngine.cell(...ll(x,y));selectFeature(id,false)
 }
 function position(e){const r=c.getBoundingClientRect();return [e.clientX-r.x,e.clientY-r.y]}
 function start(){
   c=$('#terrain');g=c.getContext('2d');siz();home();
   watcher=new ResizeObserver(()=>{siz()});watcher.observe(c);
   bg.onload=invalidate;bg.src=asset+'terrain.jpg';document.fonts.ready.then(invalidate);
   c.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(-clamp(e.deltaY,-140,140)*.0035),...position(e))},{passive:false});
   c.oncontextmenu=e=>e.preventDefault();
   c.onpointerdown=e=>{
    if(e.button>0)return;
    c.setPointerCapture(e.pointerId);pointer[e.pointerId]=position(e);
    const [a,b]=Object.values(pointer);clearTimeout(held);let origin=b?[(a[0]+b[0])/2,(a[1]+b[1])/2]:a;
    gesture={loc:ll(...origin),origin,z,len:b?Math.hypot(a[0]-b[0],a[1]-b[1]):null,drag:!!b};
    if(!b)held=setTimeout(()=>{if(gesture&&!gesture.drag){gesture.drag=true;pick(...a,true)}},570)
   };
   c.onpointermove=e=>{
    if(!gesture||!pointer[e.pointerId])return;
    pointer[e.pointerId]=position(e);let [a,b]=Object.values(pointer);
    let x=a[0],y=a[1];
    if(b){let k=Math.hypot(x-b[0],y-b[1]);z=clamp(gesture.z*k/(gesture.len||k||1),.087,2.5);x=(x+b[0])/2;y=(y+b[1])/2}
    if(Math.hypot(x-gesture.origin[0],y-gesture.origin[1])>4)gesture.drag=true;
    if(gesture.drag){clearTimeout(held);anchor(gesture.loc,x,y)}
   };
   c.onpointercancel=c.onpointerup=e=>{
    clearTimeout(held);let [x,y]=position(e);delete pointer[e.pointerId];
    if(gesture&&!gesture.drag&&e.type==='pointerup')pick(x,y);
    let [a]=Object.values(pointer);gesture=a?{loc:ll(...a),origin:a,drag:true,z}:null
   };
   c.onkeydown=e=>{if(e.key==='+'||e.key==='=')zoom(1.4);if(e.key==='-')zoom(.72);if(e.key.startsWith('Arrow')){e.preventDefault();anchor([lng,lat],w/2+({ArrowLeft:65,ArrowRight:-65}[e.key]||0),h/2+dy+({ArrowUp:65,ArrowDown:-65}[e.key]||0))}}
 }
 function center(p){[lng,lat]=p;z=Math.max(z,.32);invalidate()}
 return {start,home,fit,center,zoom,point:()=>[lng,lat],render:()=>{pad();invalidate()},refresh:invalidate}
})();
