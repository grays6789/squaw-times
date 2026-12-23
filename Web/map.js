
'use strict';
// Station endpoints are geographic references, independent of lift status.
function nearbyStations(path,lifts){
 const stations=[];
 for(const lift of lifts){
   if(lift.type==='magic_carpet')continue;
   for(const [end,point] of [['base',lift.path[0]],['top',lift.path.at(-1)]]){
     let nearest=Infinity;
     for(let i=1;i<path.length;i++){
       const a=path[i-1],b=path[i];
       const x=(point[0]-a[0])*86200,y=(point[1]-a[1])*111195;
       const dx=(b[0]-a[0])*86200,dy=(b[1]-a[1])*111195;
       const t=Math.max(0,Math.min(1,(x*dx+y*dy)/(dx*dx+dy*dy||1)));
       nearest=Math.min(nearest,Math.hypot(x-t*dx,y-t*dy))
     }
     if(nearest<=500)stations.push({lift,end,point,nearest})
   }
 }
 return stations.sort((a,b)=>a.nearest-b.nearest)
}
const atlas=(()=>{
 let focusRuns=[],c,g,w=0,h=0,z=.19,lng=-120.251,lat=39.191,dy=0,frame,marks=[],occupied=[],pointer={},gesture=null,held,lastTap,watcher,pos,detailLevel=0;
 const bg=new Image(), rad=Math.PI/180;
 const colors=['#749ab6','#166ece','#0d638a','#efa22b','#eb531f','#ba231b'];
 const zones=[[-120.235,39.1989,'OLYMPIC VALLEY'],[-120.2625,39.1978,'HIGH CAMP'],[-120.2422,39.1816,'KT-22'],[-120.2697,39.1809,'SIBERIA'],[-120.248,39.1792,'THE SADDLE'],[-120.278,39.2029,'SHIRLEY LAKE'],[-120.2368,39.1679,'ALPINE MEADOWS'],[-120.2464,39.1471,'ALPINE BOWL'],[-120.227,39.1406,'SHERWOOD'],[-120.246,39.1575,'SUMMIT'],[-120.21895,39.199,'RESORT BASE']];
 const focused=()=>state.tab==='map'&&isLift(state.sel);
 const bearing=()=>state.tab!=='map'?0:focused()?Math.PI:state.side==='Palisades'&&w<h?Math.PI/2:0;
 const rotate=(a,b,t)=>[a*Math.cos(t)-b*Math.sin(t),a*Math.sin(t)+b*Math.cos(t)];
 function xy(l,o){let [x,y]=rotate((l-lng)*86200*z,(lat-o)*111195*z,bearing());return [x+w/2,y+h/2+dy]}
 function ll(x,y){let [u,v]=rotate(x-w/2,y-h/2-dy,-bearing());return [lng+u/86200/z,lat-v/111195/z]}
 const adjacent=new Map();
 function nearby(l){
   const status=reportFor(l.id);
   if(isUnavailable(status)||status?.status==='partial')return [];
   if(!adjacent.has(l.id)){
     const top=l.path.at(-1),seen=new Set();
     const rows=mountain.trails.filter(t=>t.side===l.side&&t.lengthM>70)
       .map(t=>({t,d:distance(top,t.path[0])})).filter(x=>x.d<=260)
       .sort((a,b)=>a.d-b.d).filter(({t})=>!seen.has(t.name)&&seen.add(t.name)).slice(0,5).map(x=>x.t);
     adjacent.set(l.id,rows)
   }
   return adjacent.get(l.id)
 }
 function focus(l){
   const runs=nearby(l).filter(r=>state.layers.trails&&state.layers[r.level]!==false);
   fit([...l.path,...runs.flatMap(r=>r.path.filter(p=>distance(p,l.path.at(-1))<Math.min(800,l.lengthM*.65)))],.8)
 }
 function invalidate(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw()})}
 function siz(){if(!c)return;w=c.clientWidth;h=c.clientHeight;let d=Math.min(devicePixelRatio||1,2.5);c.width=w*d;c.height=h*d;g.setTransform(d,0,0,d,0,0);pad();invalidate()}
 function pad(){
   dy=0;
   if(small()&&$('#rail').classList.contains('open'))dy=-Math.min(h*.33,$('#rail').offsetHeight*.5)+25;
   else if(state.tab==='map'&&!state.open)dy=-18;
   else if(!small())dy=state.tab==='traffic'?-12:8;
 }
 function home(){
   if(c&&(c.clientWidth!==w||c.clientHeight!==h))siz();
   const side=getVisible().filter(l=>l.type!=='magic_carpet');
   const points=side.flatMap(l=>l.path);
   fit(points,.35);
 }
 function fit(path,zoomMax=.56){
   if(!path?.length)return;
   if(c&&(c.clientWidth!==w||c.clientHeight!==h))siz();
   let l=Infinity,r=-Infinity,t=-Infinity,b=Infinity;
   for(const [x,y] of path){l=Math.min(l,x);r=Math.max(r,x);t=Math.max(t,y);b=Math.min(b,y)}
   lng=(l+r)/2;lat=(t+b)/2;pad();
   const rotated=bearing()===Math.PI/2;
   let dx=(r-l)*86200+1,dyM=(t-b)*111195+1;
   if(rotated)[dx,dyM]=[dyM,dx];
   const overview=state.tab==='map'&&!state.open;
   const height=overview?h-242:h+Math.min(0,dy)*2-150;
   z=clamp(Math.min(Math.max(130,w-86)/dx,Math.max(112,height)/dyM),.025,zoomMax);invalidate();
 }
 function zoom(mult,x=w/2,y=h/2+dy){let loc=ll(x,y);z=clamp(z*mult,.025,2.5);anchor(loc,x,y)}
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
 // With only a few skiers sharing, use the same small scale as your own passes.
 let quietCounts,quiet=true;
 function quietDay(){
   const counts=trafficCounts();
   if(quietCounts!==counts){quietCounts=counts;quiet=mountain.trails.every(t=>(counts[canonical(t.id)]?.total||0)<60)}
   return quiet
 }
 function tint(id){let n=atTime(id);if(!n)return '#8a9cad';if(privateTraffic()||quietDay())return colors[Math.min(5,n)];let mul=state.hour<0?1:.28;return colors[[60,125,220,360,550,Infinity].findIndex(a=>a*mul>n)]}
 const sPts=f=>f.path.map(pt=>xy(...pt));
 const onlyOpen=()=>state.tab==='map'&&state.mapMode==='open';
 // Before opening, the Open lifts view also shows the lifts scheduled to run today.
 const showLift=l=>focused()?state.sel===l.id:state.tab!=='map'||l.side===state.side&&(!onlyOpen()||canRide(reportFor(l.id))||waitingToOpen(reportFor(l.id)))&&(onlyOpen()||l.type!=='magic_carpet'||z>=.32);
 function visible(f){
   if(!state.layers.trails&&state.tab!=='traffic'||state.layers[f.level]===false)return false;
   if(state.tab!=='map')return true;
   if(focused())return focusRuns.includes(f);
   return f.side===state.side&&state.mapMode!=='lifts'&&(!onlyOpen()||z>=.32)
 }
 // Name the runs with passes before longer runs nobody has skied.
 const labelRank=r=>state.sel===r.id?1e6:r.lengthM+(state.tab==='traffic'&&atTime(r.id)?1e5:0);
 const singleTrail=()=>state.tab==='map'&&feat[state.sel]?.level;
 const drawLifts=()=>focused()||state.layers.lifts&&!singleTrail()&&!(state.tab==='map'&&state.mapMode==='runs');
 const stationCache=new WeakMap();
 function stationPins(key,makePath){
   if(!stationCache.has(key)){
     const path=makePath();
     stationCache.set(key,{path,stations:nearbyStations(path,mountain.lifts)})
   }
   const {path,stations}=stationCache.get(key);
   const screen=path.map(p=>xy(...p)),font='700 11px Body';
   let shown=0;
   for(const {lift,end,point} of stations){
     const [x,y]=xy(...point);
     if(!can(x,y,18,18))continue;
     const name=liftName(lift).replace(/ Express$/,'').replace('Gold Coast Funitel','Funitel')+' · '+end;
     g.font=font;
     const width=Math.ceil(g.measureText(name).width)+10;
     const offset=width/2+10;
     let labeled=false;
     const center=clamp(x,width/2+6,w-width/2-6);
     const horizontal=[[x+offset,y],[x-offset,y]],vertical=[[center,y-25],[center,y+25]];
     const placements=state.tab==='day'?[...vertical,...horizontal]:[...horizontal,...vertical];
     for(const [u,v] of placements){
       if(screen.some(([a,b])=>Math.abs(a-u)<width/2+4&&Math.abs(b-v)<14))continue;
       if(!can(u,v,width+2,21))continue;
       round(u-width/2,v-9,width,18,5,'#fffffff2');
       text(name,u,v,font,'#174d76');labeled=true;
       break
     }
     if(!labeled){occupied.pop();continue}
     circle(x,y,4.7,'#186198','#fff',2.2);
     if(++shown>=(small()?4:6))break
   }
 }
 function liftPin(l){
   const active=state.sel===l.id,t=reports(l.id),name=liftName(l).replace('Gold Coast Funitel','Funitel').replace(' Express','').replace('Base to Base · Palisades','B2B · Palisades').replace('Base to Base · Alpine','B2B · Alpine');
   const status=reportFor(l.id),due=waitingToOpen(status);
   const label=status?.status==='partial'?'Mid only':due?(status.opens!=null&&status.status!=='delayed'?'Opens '+TahoeHours.time(status.opens,false):opensLabel(status)):isUnavailable(status)?statusWords[status.status]:queueWarning(l.id)?'Delay?':t?.minutes!=null?waitNumber(t)+'m':t?.band?.split(' ')[0]||(status?.status==='open'?'Open':'');
   const pts=sPts(l);const size=13;
   let font=`700 ${size}px Body`;g.font=font;
   let tw=Math.ceil(g.measureText(name).width)+17, a=label?tw+Math.ceil(g.measureText(label).width)+11:tw,b=32;
   for(let f of [.5,.3,.72,.15,.88,0,1]){
    let [x,y]=at(pts,f);x=Math.round(x);y=Math.round(y);
    if(!active&&state.tab==='map'&&z<.2&&marks.length>=Math.max(6,Math.floor(w*h/37000)))return;
    if(!can(x,y,a+7,b+8))continue;
    marks.push([x,y,a,b,l.id]);g.save();g.shadowColor='#142c4e40';g.shadowBlur=6;g.shadowOffsetY=2;
    round(x-a/2,y-b/2,a,b,10,'#fff');g.restore();
    let hue=due&&status.status!=='delayed'?'#20568a':status?.status==='hold'||status?.status==='delayed'?'#855200':status?.status==='open'&&t?.minutes==null?'#00623e':t?.minutes==null?'#42556b':t.minutes<10?'#8f4200':'#a11d10',mx=x-a/2+tw;text(name,x-a/2+tw/2,y+.5,font,'#152233');
    if(!label)break;
    round(mx-1,y-b/2+3,a-tw-2,b-6,7,due&&status.status!=='delayed'?'#e1edf8':['hold','delayed'].includes(status?.status)?'#ffe9b2':t?.minutes==null&&status?.status!=='open'?'#e9edf0':t?.minutes==null?'#e7edf0':t.minutes<5?'#fff0d6':t.minutes<10?'#ffe0c0':'#ffdfd7');
    text(label,mx+(a-tw)/2-2,y+.5,font,hue);break;
   }
 }
 // Cache the background across playback frames. Day maps always face north.
 let network,networkView;
 function dayTrailContext(){
   const view=[lng,lat,z,w,h,dy].join('/');
   if(networkView!==view){
     network=new Path2D();
     for(const trail of mountain.trails){
       trail.path.forEach(([lon,latitude],i)=>{
         const [x,y]=xy(lon,latitude);
         if(i)network.lineTo(x,y);else network.moveTo(x,y)
       })
     }
     networkView=view
   }
   g.save();
   const width=clamp(z*3.5,.9,2);
   g.lineWidth=width+1.3;g.strokeStyle='#ffffff88';g.stroke(network);
   g.lineWidth=width;g.strokeStyle='#40576e70';g.stroke(network);
   g.restore()
 }
 function dayRoutes(q){
   const list=dayMapSegments(q),focus=state.focus,drawn=new Set(),pins=[];
   const identity=s=>s.liftId||'run:'+(s.primaryTrailId||s.name);
   if(state.dayMode==='lifts'&&(focus||state.cursor!=null)){
     for(const run of q.runs){
       const path=q.points.slice(run.startIndex,run.endIndex+1).map(p=>xy(p.lng,p.lat));
       stroke(path,'#ed481c',2.4,[],.45)
     }
   }
   const counts=new Map();
   for(const s of list)counts.set(identity(s),(counts.get(identity(s))||0)+1);
   let cursorColor='#102d3e';
   for(const [index,s] of list.entries()){
     const ride=s.type==='lift',ink=ride?'#186198':'#ed481c';
     if(focus&&(s.startIndex!==focus[0]||s.endIndex!==focus[1]))continue;
     if(state.cursor!=null&&s.startIndex>state.cursor)continue;
     const last=Math.min(s.endIndex,state.cursor??s.endIndex);
     const path=q.points.slice(s.startIndex,last+1).map(p=>xy(p.lng,p.lat));
     if(!path.length)continue;
     if(state.cursor!=null&&state.cursor<=s.endIndex)cursorColor=ink;
     stroke(path,'#fff',7);stroke(path,ink,4,ride?[7,7]:[]);
     for(const pt of [path[0],path[path.length-1]])circle(...pt,3.8,ink,'#fff',1.7);
     const key=identity(s);
     if(!state.layers.labels||path.length<2)continue;
     // Keep the label on a continuous, already-played portion of its trail.
     let anchor=path;
     if(!ride&&s.primarySpans){
       const span=s.primarySpans.reduce((best,[a,b])=>{
         const end=Math.min(b,last);
         return end>a&&(!best||end-a>best[1]-best[0])?[a,end]:best
       },null);
       if(!span)continue;
       anchor=path.slice(span[0]-s.startIndex,span[1]-s.startIndex+1)
     }
     const count=focus||state.cursor!=null?1:counts.get(key);
     const name=(ride?s.name.replace(/ Express$/,''):feat[s.primaryTrailId]?.name||s.name.split(' / ')[0])+(count>1?' ×'+count:'');
     pins.push({index,path:anchor,name,ride,key,distance:s.distanceM})
   }
   const cursor=q.points[state.cursor];
   if(cursor){
     const [x,y]=xy(cursor.lng,cursor.lat);
     occupied.push([x-12,x+12,y-12,y+12])
   }
   if(focus&&state.layers.labels){
     const run=q.runs.find(r=>r.startIndex===focus[0]&&r.endIndex===focus[1]);
     if(run)stationPins(run,()=>q.points.slice(run.startIndex,run.endIndex+1).map(p=>[p.lng,p.lat]))
   }
   pins.sort((a,b)=>state.dayMode==='lifts'&&a.ride!==b.ride?Number(b.ride)-Number(a.ride):b.distance-a.distance);
   for(const {index,path,name,ride,key} of pins){
     if(drawn.has(key))continue;
     const font='700 12px Body';g.font=font;
     const width=g.measureText(name).width+16;
     const offsets=focus&&!ride?[0,32,-32]:[0];
     place:for(const offset of offsets)for(const portion of [.5,.8,.24,.1,.92]){
       const [x,onRoute]=at(path,portion),y=onRoute+offset;
       if(!can(x,y,width+5,29))continue;
       if(offset)stroke([[x,onRoute],[x,y]],'#a83814',1.5);
       round(x-width/2,y-12,width,24,7,ride?'#124d78':'#a83814');
       drawn.add(key);text(name,x,y,font,'#fff');marks.push([x,y,width,24,index]);break place
     }
   }
   if(cursor)circle(...xy(cursor.lng,cursor.lat),6,cursorColor,'#fff',3)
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
   if(bg.naturalWidth&&state.layers.terrain){
     g.save();g.translate(w/2,h/2+dy);g.rotate(bearing());
     const left=(-120.325-lng)*86200*z,top=(lat-39.225)*111195*z,dx=.115*86200*z,dh=.099*111195*z;
     g.drawImage(bg,left,top,dx,dh);
     // Feather imagery into the plain background beyond the survey bounds.
     const edge=Math.min(80,dx*.14);
     for(const [x,y,a,b] of [[left,top,edge,0],[left+dx,top,-edge,0],[left,top,0,edge],[left,top+dh,0,-edge]]){
       const gradient=g.createLinearGradient(x,y,x+a,y+b);
       gradient.addColorStop(0,'#dbe7ed');gradient.addColorStop(1,'#dbe7ed00');
       g.fillStyle=gradient;g.fillRect(x,y,a||dx,b||dh)
     }
     g.restore();
     if(state.tab==='map'){g.fillStyle='rgba(243,248,251,.44)';g.fillRect(0,0,w,h)}
   }
   $('#north').style.transform='rotate('+bearing()+'rad)';
   focusRuns=focused()?nearby(feat[state.sel]):[];
   if(replay&&state.layers.dayTrails!==false)dayTrailContext();
   let lines=replay?[]:(focused()?focusRuns:mountain.trails).filter(visible).map(f=>[f,sPts(f)]);
   if(traffic&&state.cellMode)for(const id of Object.keys(trafficCounts())){
     if(!/^\d+_\d+$/.test(id)||!atTime(id))continue;
     const [x,y]=xy(...SkiEngine.center(id));const len=150*z;
     g.globalAlpha=.53;round(x-len/2+1,y-len/2+1,len-2,len-2,Math.min(4,len/6),tint(id));g.globalAlpha=1
   }
   if(!replay&&(state.layers.trails||traffic)){
     const lw=clamp(z*5.5+0.85,1.55,3.8);
     for(let [r,p] of lines)stroke(p,'#ffffff',lw+1.7,[],.75);
     for(let [r,p] of lines)stroke(p,traffic?tint(r.id):trailColor[r.level]||'#536073',lw+(traffic?1.35:0),focused()?[5,4]:r.level==='double'&&!traffic?[3,3]:[],singleTrail()||state.cellMode&&traffic?.36:traffic&&!atTime(r.id)?.5:.91);
   }
   if(!traffic&&!replay&&drawLifts())for(let l of mountain.lifts){
    if(!showLift(l))continue;
    const pts=sPts(l),on=state.sel===l.id;g.globalAlpha=.9;

    const operating=traffic||replay?null:reportFor(l.id);
    const map=state.tab==='map',restricted=isUnavailable(operating)||operating?.status==='partial';
    const shade=map&&waitingToOpen(operating)&&operating.status!=='delayed'?'#3a77b3':map?waitColor(reports(l.id)):'#243e51';
    const width=on?4.6:map?3.1:1.7;
    stroke(pts,'#fff',width+3,[],.93);stroke(pts,shade,width,restricted?[5,5]:[],traffic?.55:1);
    const n=map&&!on?0:Math.floor((l.lengthM||0)*z/54);for(let j=1;j<n;j++){let [x,y]=at(pts,j/n);if(x<0||x>w||y<0||y>h)continue;
     let p=at(pts,j/n+.012);g.save();g.translate(x,y);g.rotate(Math.atan2(p[1]-y,p[0]-x));stroke([[0,-3.1],[0,3.1]],shade,1.6);g.restore()}
    for(let [x,y] of [pts[0],pts.at(-1)])circle(x,y,3.4,'white',shade,1.8)
   }
   let selected=feat[state.sel];if(selected&&!focused()){let pts=sPts(selected);stroke(pts,'#fff',8);stroke(pts,'#fc431e',4.8);circle(...pts[0],5,'#fc431e','#fff',2);circle(...pts.at(-1),5,'#fff','#fc431e',3)}
   else if(!selected&&state.sel&&state.sel.includes('_')){let [x,y]=xy(...SkiEngine.center(state.sel));let d=z*150;round(x-d/2,y-d/2,d,d,3,'#fc471b45');g.lineWidth=2.4;g.strokeStyle='#ee3714';g.strokeRect(x-d/2,y-d/2,d,d);circle(x,y,4,'#ee3714','#fff',2)}
   marks=[];occupied=[];for(let it of $$('#mapview .over,#actions,#rail.open')){let b=it.getBoundingClientRect(),u=c.getBoundingClientRect();if(b.width&&b.height)occupied.push([b.x-u.x-3,b.right-u.x+3,b.y-u.y-3,b.bottom-u.y+3])}
   if(state.layers.labels){
    if(singleTrail()||traffic&&selected?.level&&!state.cellMode)stationPins(selected,()=>selected.path);
    if(!traffic&&!replay&&drawLifts()){
     if(selected?.id.startsWith('l-'))liftPin(selected);
     const order=liftByTraffic.filter(showLift).map(l=>({l,rank:waitingToOpen(reportFor(l.id))?1.5:liftOrder[reportFor(l.id)?.status]??5})).sort((a,b)=>a.rank-b.rank);
     for(let {l,rank} of order){if(l!==selected&&(rank<2||priority(l)<(z<.155?12:z<.24?20:29)||z>.35||l.lengthM>1050)&&!(l.type==='magic_carpet'&&z<.6&&!onlyOpen()))liftPin(l)}
    }
    if(!replay&&state.tab!=='map'&&(!small()||z>.23))for(let [x,y,t] of zones){let [u,v]=xy(x,y);if(can(u,v,t.length*8.7+8,23)){
      g.save();if('letterSpacing' in g)g.letterSpacing='1.5px';text(t,u,v,'700 12px Body','#3b5164',3.4);g.restore()
    }}
    if((focused()||!small()||traffic||state.mapMode==='runs'||z>=.24||selected?.level)&&!replay&&!(traffic&&state.cellMode)&&(state.layers.trails||traffic))for(let r of (focused()?focusRuns:mountain.trails).slice().sort((a,b)=>labelRank(b)-labelRank(a))){
      if(singleTrail()&&r!==selected&&z<.75)continue;
      if(!visible(r)||r.lengthM*z<(focused()?15:traffic?27:68)&&state.sel!==r.id&&!(traffic&&!state.cellMode&&atTime(r.id)))continue;
      let pts=sPts(r), t=r.name.split(' (')[0],n=traffic&&!state.cellMode?atTime(r.id):null;
      if(traffic&&!n&&state.sel!==r.id&&z<.24)continue;
      if(n)t+='  '+n;
      g.font='700 12px Body';let a=g.measureText(t).width+11;
      for(let portion of [.48,.75,.24]){
        let [u,v]=at(pts,portion);if(!can(u,v,a+(z<.24?20:7),traffic?33:22))continue;
        marks.push([u,v,a,19,r.id]);
        if(focused()){round(u-a/2,v-12,a,24,7,'#ffffffef');text(t,u,v,'700 12px Body',trailColor[r.level]||ink)}
        else if(traffic&&n){round(u-a/2,v-10,a,20,5,'#ffffffee');text(t,u,v+.4,'700 12px Body','#202e3d')}
        else text(t,u,v,'700 12px Body',state.sel===r.id?'#ab240a':'#263d51',3.7);
        break
      }
    }
   }
   if(replay)dayRoutes(replay);
   else if(isTracking()&&state.tab!=='map')route();
   if(state.fix){let [x,y]=xy(...state.fix);circle(x,y,16,'#1660f036');circle(x,y,7,'#1568ed','#fff',3)}
   let amount=[1000,500,200,100,50,20,10].find(v=>v*z<(small()?54:92))||10;
   $('#scale').innerHTML=`<span style="width:${amount*z}px"></span>${amount} m`;
 }
 function pick(x,y,area=false){
   if(state.tab==='day'&&state.track){
     if(isTracking()||area)return;
     const label=marks.find(([a,b,p,q])=>Math.abs(x-a)<p/2+3&&Math.abs(y-b)<q/2+4);
     if(label)return selectDaySegment(label[4]);
     // Only consider the segments visible in the selected review mode.
     let best=small()?17:10,index=-1;
     const {points}=state.track;
     dayMapSegments(state.track).forEach((run,i)=>{
       if(state.focus&&run.startIndex!==state.focus[0])return;
       let previous=null;
       for(let j=run.startIndex;j<=Math.min(run.endIndex,state.cursor??run.endIndex);j++){
         const fix=points[j],p=xy(fix.lng,fix.lat);
         if(previous){
           const [a,b]=previous,dx=p[0]-a,dy=p[1]-b;
           const t=clamp(((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1),0,1);
           const distance=Math.hypot(x-a-dx*t,y-b-dy*t);
           if(distance<best){best=distance;index=i}
         }
         previous=p
       }
     });
     if(index>=0)selectDaySegment(index);
     return
   }
   if(!area&&!(state.tab==='traffic'&&state.cellMode)){
    let hit=marks.find(([a,b,p,q])=>Math.abs(x-a)<p/2+3&&Math.abs(y-b)<q/2+4);
    if(hit)return selectFeature(hit[4],false);
    let best=small()?13:8,id=null;
    const list=[...(state.layers.trails||state.tab==='traffic'?mountain.trails.filter(visible):[]),...(state.tab!=='traffic'&&drawLifts()?mountain.lifts.filter(showLift):[])];
    for(const f of list){let ps=sPts(f);for(let i=1;i<ps.length;i++){let [a,b]=ps[i-1],[u,v]=ps[i],m=u-a,n=v-b,r=clamp(((x-a)*m+(y-b)*n)/(m*m+n*n||1),0,1),dist=Math.hypot(a+m*r-x,b+n*r-y);if(dist<best){best=dist;id=f.id}}}
    if(id)return selectFeature(id,false)
   }
   if(!area&&state.tab==='traffic'&&!state.cellMode)return;
   if(!area&&state.tab!=='traffic'){
     if(state.sel)go('map')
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
    if(b){let k=Math.hypot(x-b[0],y-b[1]);z=clamp(gesture.z*k/(gesture.len||k||1),.025,2.5);x=(x+b[0])/2;y=(y+b[1])/2}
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
 return {start,home,fit,focus,nearby,center,zoom,point:()=>[lng,lat],render:()=>{pad();invalidate()},refresh:invalidate}
})();
