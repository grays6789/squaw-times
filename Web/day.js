'use strict';
// Ride history comes from matched lift segments. A missing or ambiguous
// line measurement must neither hide a ride nor create a fictitious wait.
// Pieces of one trip on the same lift, split by a long stop on the way up, are
// one ride. A climb no cable explains counts as a ride unless a named one covers
// it. The list is kept per summary so that a ride keeps its identity.
const rideLists=new WeakMap();
function riddenLifts(q){
 const segments=q.segments||[],known=rideLists.get(segments);
 if(known)return known;
 const trips=[[]];
 for(const s of segments){
  if(s.type==='lift')trips.at(-1).push(s);
  else if((s.type==='wait'||s.type==='ski'&&s.distanceM>=25)&&trips.at(-1).length)trips.push([]);
 }
 const rides=trips.flatMap(trip=>{
  const named=trip.some(s=>s.liftId),out=[];
  for(const s of trip){
   const last=out.at(-1);
   if(named&&!s.liftId)continue;
   if(last&&last.liftId===s.liftId)out[out.length-1]={...last,end:s.end,endIndex:s.endIndex,
     distanceM:last.distanceM+s.distanceM,verticalM:last.verticalM+s.verticalM,durationSec:(s.end-last.start)/1000};
   else out.push(s)
  }
  return out
 });
 rideLists.set(segments,rides);
 return rides
}
// The recording stores one point stream. Keep the original ranges for
// focus, playback and hit testing, including separate laps on the same route.
function daySegments(q,mode=state.dayMode){
 if(mode==='trails')return q.runs;
 const rides=riddenLifts(q);
 if(mode==='lifts')return rides;
 return rides.concat(q.runs).sort((a,b)=>a.startIndex-b.startIndex)
}
// The Lifts filter shortens the list without removing downhill context.
function dayMapSegments(q){
 return daySegments(q,state.dayMode==='lifts'?'all':state.dayMode)
}
function selectDaySegment(index){
 const q=state.track,entry=dayMapSegments(q)[index];
 if(!entry)return;
 if(state.dayMode==='lifts'&&entry.type==='ski')state.dayMode='all';
 const target=daySegments(q).indexOf(entry);
 if(target>=0)return act('run:'+target)
}
function dayLegend(){
 return (state.dayMode!=='trails'?'<span><i class="dayKey up"></i>Lifts</span>':'')+
        '<span><i class="dayKey down"></i>Runs</span>'
}
function dayPlayback(q){
 if(state.focus||state.dayMode==='trails'||state.cursor==null)return '';
 const segment=q.segments.find(s=>s.startIndex<=state.cursor&&s.endIndex>=state.cursor);
 return ({lift:'On lift',ski:'Skiing',wait:'In line',rest:'Stopped'})[segment?.type]||''
}
// GPS fixes arrive in batches, so count wall time since the last fix while recording.
function liveSeconds(q){
 const last=q?.points?.at(-1)?.t;
 const extra=isTracking()&&mode!=='paused'&&Number.isFinite(last)?Math.max(0,(Date.now()-last)/1000):0;
 return Math.max(0,(q?.elapsedSec||0)+extra)
}
let liveClockTimer=null;
function startLiveClock(){
 if(liveClockTimer||typeof setInterval!=='function')return;
 liveClockTimer=setInterval(()=>{
  const el=document.getElementById('liveClock');
  if(el&&state.track&&isTracking())el.textContent=dur(liveSeconds(state.track))
 },1000)
}
function dayInfo(){
 const q=state.track, live=isTracking(), paused=mode==='paused',
  saved=read('days',[]).filter(d=>!q||d.id!==sessionKey),
  dateAt=t=>labelDate(SkiEngine.clock(t).date), at=t=>dateAt(t)+' · '+timeStr(t),
  duration=s=>s<60?Math.floor(s)+' sec':s<3600?Math.floor(s/60)+' min':Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m',
  row=(act,icon,title,meta,active=false)=>`<button type="button" class="dayRow${active?' active':''}" data-act="${esc(act)}"${active?' aria-current="true"':''}>${ico(icon,18)}<span><strong>${esc(title)}</strong><small>${esc(meta)}</small></span>${ico(active?'check':'chevron-right',16)}</button>`,
  line=(name,caption,value)=>`<div class="line"><span>${esc(name)}${caption?'<small>'+esc(caption)+'</small>':''}</span><b style="white-space:nowrap">${esc(String(value))}</b></div>`,
  trio=(a,b,c)=>`<div class="stats trip">${a}${b}${c}</div>`,
  buttons=(a,b)=>`<div class="btnrow">${a}${b}</div>`,
  head=(h,s)=>`<div class="railhead"><h1>${esc(h)}</h1><div class="subline">${esc(s)}</div></div>`,
  start=()=>btn('record','Record a day','circle-dot','rec wide'),
  other=()=>btn('import','Import GPX','upload','secondary wide');
 let html='';
 if(!q){
  html=head('My day','Private ski log')+'<div class="pad">';
  if(geoError)html+='<p class="notice">'+esc(geoError)+'</p>';
  html+=start()+buttons(btn('import','Import GPX','upload'),btn('tryDay','Try sample','play'));
  if(nativeApp?.setAutoStart)html+=row('auto','map-pin','Start automatically',autoStatus());
  if(!saved.length)html+='<p class="note">Track runs, speed, vertical and time in lift lines. Your route stays on this device.</p>';
 }else{
  const points=q.points,focus=state.focus,rides=riddenLifts(q),items=daySegments(q),
   lifts=state.dayMode==='lifts',trails=state.dayMode==='trails',both=!lifts&&!trails,
   focused=focus?items.findIndex(r=>r.startIndex===focus[0]&&r.endIndex===focus[1]):-1,
   run=items[focused],ride=run?.type==='lift'?run:null,part=run||q,
   series=ride?rides:q.runs,
   position=run?(ride?'Ride ':'Run ')+(series.indexOf(run)+1)+' of '+series.length:'',
   kind=lifts?'lift rides':trails?'downhill runs':'rides or runs',
   waitFor=r=>q.waits.find(w=>w.liftId===r.liftId&&w.end===r.start),
   waitTextFor=r=>{const w=waitFor(r);return w?.verified&&w.accepted&&!w.partial?(w.seconds?duration(w.seconds):'Walk-on'):'—'},
   name=ride?ride.name:run?position:live?(paused?'Paused':startsAt>Date.now()?'Ready':'Recording'):q.preview?'Sample day':'My day',
   liveState=paused?'Tracking paused':!points.length?(startsAt>Date.now()?'Starts at 9:00 AM':'Waiting for GPS…'):({ski:'Skiing',rest:'Stopped',lift:'On lift',wait:'In line'})[q.queue?'wait':q.state],
   subtitle=live?liveState+' · '+dur(liveSeconds(q))
    :q.preview?(run?'Sample · '+(ride?position:run.name)+' · '+timeStr(run.start):'Preview only · Not saved or shared')
    :run?((ride?position:run.name)+' · '+timeStr(run.start)):((q.start!=null?dateAt(q.start):'')+' · '+(sessionName==='Imported GPX'?'Imported GPX':'Private')),
   modes=`<div class="dayModes" role="group" aria-label="Review timeline">
    <button data-act="dayMode:all" aria-pressed="${both}">Both</button>
    <button data-act="dayMode:lifts" aria-pressed="${lifts}"><i class="dayKey up"></i>Lifts <span>${rides.length}</span></button>
    <button data-act="dayMode:trails" aria-pressed="${trails}"><i class="dayKey down"></i>Runs <span>${q.runs.length}</span></button>
   </div>`;
  let up=0,down=0;
  const steps=live?'':items.map((s,i)=>{
    const isRide=s.type==='lift',n=isRide?++up:++down;
    const type=isRide?'Ride':'Run',label=type+' '+n+', '+s.name;
    const chip=both?ico(isRide?'chair':'route',16)+(isRide?'Lift ':'Run ')+n:lifts?n+' · '+esc(s.name):n;
    return `<button data-act="run:${i}" class="${isRide?'up':'down'}" aria-label="${esc(label)}" aria-pressed="${focused===i}">${chip}</button>`
  }).join('');
  if(live)startLiveClock();
 html=live?`<div class="railhead"><h1>${esc(name)}</h1><div class="subline">${esc(liveState)} · <span id="liveClock">${dur(liveSeconds(q))}</span></div></div>`:`<div class="railhead dayHead">
    <div class="spread"><h1>${esc(name)}</h1>${btn('closeLog','My day','chevron-left','homeDay')}</div>
    <div class="subline">${esc(subtitle)}</div>
    ${modes}
    ${items.length?`<nav class="runsNav" aria-label="Review ${both?'lifts and runs':kind}">
      ${btn('run:-1','Full day','','dayAll'+(!run?' current':''))}
      <div class="lapRail">${steps}</div>
    </nav>`:`<p class="note">No ${kind} detected.</p>`}</div>`;
  html+='<div class="pad">';
  if(live){
   html+=buttons(btn('pause',paused?'Resume':'Pause',paused?'play':'pause','secondary'),btn('finish','End tracking','square','dark'));
   html+=modes;
   if(q.queue&&!paused)html+=`<div class="signalBox"><strong>${esc(liftName(feat[q.queue.liftId]))} · ${dur(q.queue.seconds)}</strong><p>${isUnavailable(reportFor(q.queue.liftId))?'In line · Waiting for the lift to open.':'In line · Your wait is confirmed after boarding.'}</p></div>`;
   if(geoError)html+='<p class="notice">'+esc(geoError)+'</p>';
   else if(!nativeApp&&!paused)html+='<p class="note">Keep this page visible and the screen awake to record GPS.</p>';
  }
  html+=ride?trio(stat(duration(ride.durationSec),'Ride time',''),stat(waitTextFor(ride),'Line wait',''),stat(toFeet(ride.verticalM),'Gain','ft')):
    trio(stat(toFeet(part.verticalM),'Vertical','ft'),stat(miles(part.distanceM),'Distance','mi'),
    run?stat(dur(run.durationSec).slice(run.durationSec>=3600?0:3),'Moving',''):stat(lifts?rides.length:q.runs.length,lifts?'Rides':'Runs',''));
  if(!live&&points.length>1){
   let [a,b]=focus||[0,points.length-1], idx=clamp(state.cursor??a,a,b);
   html+=`<div class="spread">${btn('play',replayer?'Pause':idx===b?'Replay':ride?'Play ride':run?'Play run':'Play day',replayer?'pause':'play','dark')}<span id="playingPart">${dayPlayback(q)}</span><output id="readout" for="position">${timeStr(points[idx].t)}</output></div>
    <input id="position" type="range" min="${a}" max="${b}" value="${idx}" aria-label="Replay position" style="width:100%;margin:8px 0;accent-color:currentColor">`;

  }
  if(!ride){
   const pace=[stat(Math.round(part.avgMph),'Average','mph'),stat(Math.round(part.maxMph),'Peak','mph')];
   html+=run?trio(...pace,stat(run.trailIds.length,'Trails','')):
    `<div class="stats trip four">${pace.join('')}${stat(mins(q.waitSec),'In line','min')}${stat(mins(q.liftSec),'Lift time','min')}</div>`;
  }
  if(items.length){
   html+='<h3>'+(both?'Day timeline':lifts?'Lifts taken':'Runs skied')+'</h3>'+items.map((r,i)=>{
    const isRide=r.type==='lift',current=live&&!paused&&q.state==='lift'&&r.endIndex===points.length-1;
    const label=(both?'':(i+1)+'. ')+r.name,wait=isRide?waitTextFor(r):'—';
    const sub=timeStr(r.start)+' · '+(isRide?(current?'On lift':duration(r.durationSec)+' ride')+(wait==='—'?'':' · '+(wait==='Walk-on'?wait:wait+' wait')):toFeet(r.verticalM)+' ft · '+miles(r.distanceM)+' mi');
    return live?line(label,sub,isRide?toFeet(r.verticalM)+' ft':duration(r.durationSec)):row('run:'+i,isRide?'chair':'route',label,sub,focused===i);
   }).join('');
  }else if(live)html+='<p class="note">'+(both?'Lift rides and runs':lifts?'Lift rides':'Runs')+' will appear here as you ski.</p>';
  if(!run){
   if(q.elapsedSec>0){
    const split=[['Skiing',q.skiSec,'#e94c2c'],['Lifts',q.liftSec,'#336483'],['Lines',q.waitSec,'#82a7b9'],['Stops',q.restSec,'#c8d1d6']];
    html+=`<div aria-hidden="true" style="display:flex;overflow:hidden;border-radius:2px;height:6px;margin:8px 0">${split.map(([,sec,col])=>sec?`<span style="flex:${sec};background:${col}"></span>`:'').join('')}</div>
      <p class="note">${split.filter(([,s])=>s>0).map(([label,s])=>label+' '+duration(s)).join(' · ')}</p>`;
   }
   if(live)html+=btn('privacy','Privacy and sharing','lock-keyhole','secondary wide');
   else if(!q.preview)html+=buttons(btn('export','Export GPX','download','secondary'),btn('record','New day','circle-dot','secondary'));
  }
  if(!live&&!offline&&sessionName==='Recorded day'&&q.end&&SkiEngine.clock(q.end).date===today()&&(q.hits.length||q.waits.some(w=>w.accepted)))html+=btn('contribute','Share summary with board','share-2','secondary wide');
  if(!q.preview&&!live&&!run&&!lifts&&q.hits.length){
   html+=btn('myTraffic','Review my passes','chart-column','secondary wide');
   const repeated=new Map();
   for(const h of passBuckets(q))if(h.trailId&&h.date===SkiEngine.clock(q.start).date)
     repeated.set(h.trailId,(repeated.get(h.trailId)||0)+h.passes);
   const laps=[...repeated].filter(([,n])=>n>1).sort((a,b)=>b[1]-a[1]);
   if(laps.length)html+='<h3>Repeat laps</h3>'+laps.map(([id,n])=>row('myTraffic:'+id,'route',feat[id].name,n+' passes · View by hour')).join('');
  }
  if(!trails&&q.waits.length){
   html+='<h3>Lift waits</h3>'+q.waits.map(w=>{
    const tag=q.preview?'Sample':w.partial?'Partial':!w.accepted?'Low confidence':!w.verified?'Unconfirmed':'GPS';
    return line(w.name,timeStr(w.end)+' · '+tag,w.seconds===0?'Walk-on':dur(w.seconds).slice(w.seconds>=3600?0:3))
   }).join('');
  }
  if(q.preview)html+=btn('closeLog','Exit sample','chevron-left','secondary wide');
  else if(!live){
   if(run)html+=btn('export','Export full GPX','download','secondary wide');
   html+=btn('deleteDay','Delete this day','trash-2','bare');
   html+=other();
  }
 }
 if(!live&&!q?.preview&&saved.length){
  html+='<h3>Saved days</h3>'+saved.map(d=>row('history:'+d.id,'calendar-days',dateAt(d.t),
    d.runs+' '+(d.runs===1?'run':'runs')+' · '+d.vert+' ft · '+(d.complete?d.title:'Interrupted'))).join('');
 }
 return html+'</div>';
}
