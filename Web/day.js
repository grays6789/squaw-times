'use strict';
function dayInfo(){
 const q=state.track, live=isTracking(), paused=mode==='paused', sample=sessionKey==='sample',
  saved=read('days',[]).filter(d=>!q||d.id!==sessionKey), manual=read('manual',[]),
  dateAt=t=>labelDate(SkiEngine.clock(t).date), at=t=>dateAt(t)+' · '+timeStr(t),
  duration=s=>s<60?Math.floor(s)+' sec':s<3600?Math.floor(s/60)+' min':Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m',
  row=(act,icon,title,meta,active=false)=>`<button type="button" class="dayRow${active?' active':''}" data-act="${esc(act)}"${active?' aria-current="true"':''}>${ico(icon,18)}<span><strong>${esc(title)}</strong><small>${esc(meta)}</small></span>${ico(active?'check':'chevron-right',16)}</button>`,
  line=(name,caption,value)=>`<div class="line"><span>${esc(name)}${caption?'<small>'+esc(caption)+'</small>':''}</span><b style="white-space:nowrap">${esc(String(value))}</b></div>`,
  trio=(a,b,c)=>`<div class="stats trip">${a}${b}${c}</div>`,
  buttons=(a,b)=>`<div class="btnrow">${a}${b}</div>`,
  head=(h,s)=>`<div class="railhead"><h1>${esc(h)}</h1><div class="subline">${esc(s)}</div></div>`,
  start=()=>btn('record','Record a day','circle-dot','rec wide'),
  other=()=>buttons(btn('import','Import GPX','upload','secondary'),btn('sampleTrack','Try sample','play','secondary'));
 let html='';
 if(!q){
  html=head('My day','Private ski log')+'<div class="pad">';
  if(geoError)html+='<p class="notice">'+esc(geoError)+'</p>';
  html+=start()+other();
  if(nativeApp)html+=btn('native','Open iPhone recorder','watch','secondary wide');
  if(!saved.length)html+='<p class="note">Track runs, speed, vertical and time in lift lines. Your route stays on this device.</p>';
 }else{
  const points=q.points, focus=state.focus, focused=focus?q.runs.findIndex(r=>r.startIndex===focus[0]&&r.endIndex===focus[1]):-1,
   run=focused>=0?q.runs[focused]:null, part=run||q, name=run?'Run '+(focused+1):live?(paused?'Paused':'Recording'):sample?'Sample day':'My day',
   subtitle=live?(paused?'Tracking paused':!points.length?'Waiting for GPS…':({ski:'Skiing',rest:'Stopped',lift:'On lift',wait:'In line'})[q.state])+' · '+dur(q.elapsedSec)
    :run?(run.name+' · '+timeStr(run.start)):((q.start!=null?dateAt(q.start):'')+' · '+(sample?'Simulated':sessionName==='Imported GPX'?'Imported GPX':'Private'));
  html=head(name,subtitle)+'<div class="pad">';
  if(live){
   html+=buttons(btn('pause',paused?'Resume':'Pause',paused?'play':'pause','secondary'),btn('end','End day','square','dark'));
   if(q.queue&&!paused)html+=`<div class="signalBox"><strong>${esc(liftName(feat[q.queue.liftId]))} · ${dur(q.queue.seconds)}</strong><p>Possible queue · Your wait is confirmed after boarding.</p></div>`;
   if(geoError)html+='<p class="notice">'+esc(geoError)+'</p>';
   else if(!nativeApp&&!paused)html+='<p class="note">Keep this page visible and the screen awake to record GPS.</p>';
  }
  html+=trio(stat(toFeet(part.verticalM),'Vertical','ft'),stat(miles(part.distanceM),'Distance','mi'),
    run?stat(dur(run.durationSec).slice(run.durationSec>=3600?0:3),'Moving',''):stat(q.runs.length,'Runs',''));
  if(!live&&points.length>1){
   let [a,b]=focus||[0,points.length-1], idx=clamp(state.cursor??a,a,b);
   html+=`<div class="spread">${btn('play',replayer?'Pause':idx===b?'Replay':run?'Play run':'Play day',replayer?'pause':'play','dark')}<output id="readout" for="position">${timeStr(points[idx].t)}</output></div>
    <input id="position" type="range" min="${a}" max="${b}" value="${idx}" aria-label="Replay position" style="width:100%;margin:8px 0;accent-color:currentColor">`;
   if(run)html+=btn('run:-1','Show full day','route','secondary wide');
  }
  html+=trio(stat(Math.round(part.avgMph),'Average','mph'),stat(Math.round(part.maxMph),'Peak','mph'),
    run?stat(run.trailIds.length,'Trails',''):stat(mins(q.waitSec),'In line','min'));
  if(!run){
   if(q.elapsedSec>0){
    const split=[['Skiing',q.skiSec,'#e94c2c'],['Lifts',q.liftSec,'#336483'],['Lines',q.waitSec,'#82a7b9'],['Stops',q.restSec,'#c8d1d6']];
    html+=`<div aria-hidden="true" style="display:flex;overflow:hidden;border-radius:2px;height:6px;margin:8px 0">${split.map(([,sec,col])=>sec?`<span style="flex:${sec};background:${col}"></span>`:'').join('')}</div>
      <p class="note">${split.filter(([,s])=>s>0).map(([label,s])=>label+' '+duration(s)).join(' · ')}</p>`;
   }
   if(live)html+=btn('privacy','Privacy and sharing','lock-keyhole','secondary wide');
   else html+=buttons(btn('export','Export GPX','download','secondary'),btn('record','New day','circle-dot','secondary'));
  }
  if(!live&&!sample&&!offline&&sessionName==='Recorded day'&&q.end&&SkiEngine.clock(q.end).date===today()&&(q.hits.length||q.waits.some(w=>w.accepted)))html+=btn('contribute','Share summary with board','share-2','secondary wide');
  if(!live&&!run&&q.hits.length){
   html+=btn('myTraffic','Review my passes','chart-column','secondary wide');
   const repeated=new Map();
   for(const h of passBuckets(q))if(h.trailId&&h.date===SkiEngine.clock(q.start).date)
     repeated.set(h.trailId,(repeated.get(h.trailId)||0)+h.passes);
   const laps=[...repeated].filter(([,n])=>n>1).sort((a,b)=>b[1]-a[1]);
   if(laps.length)html+='<h3>Repeat laps</h3>'+laps.map(([id,n])=>row('myTraffic:'+id,'route',feat[id].name,n+' passes · View by hour')).join('');
  }
  if(q.runs.length){
   html+='<h3>Runs</h3>'+q.runs.map((r,i)=>{
    const label=(i+1)+'. '+r.name, sub=timeStr(r.start)+' · '+toFeet(r.verticalM)+' ft · '+miles(r.distanceM)+' mi';
    return live?line(label,sub,duration(r.durationSec)):row('run:'+i,'route',label,sub,focused===i);
   }).join('');
  }else if(!live)html+='<p class="note">No downhill runs detected in this track.</p>';
  if(!run&&q.waits.length){
   html+='<h3>Lift waits</h3>'+q.waits.map((w,i)=>{
    if(w.unclearEntry)return line(w.name,timeStr(w.end)+' · Unclear line entry','Excluded');
    const lane=gpsLane(w),canLabel=sessionName==='Recorded day'&&w.verified&&w.accepted&&!w.partial&&validStamp(w.end);
    const tag=w.partial?'Partial':!w.accepted?'Low confidence':!w.verified?'Unconfirmed':lane!=='all'?laneName(lane):'GPS';
    return line(w.name,timeStr(w.end)+' · '+tag,w.seconds===0?'Walk-on':dur(w.seconds).slice(w.seconds>=3600?0:3))+
      (canLabel?btn('chooseLane:'+i,lane==='all'?'Regular or singles?':'Edit line','','bare'):'')
   }).join('');
  }
  if(!live){
   html+=btn('closeLog','Back to My day','list','secondary wide');
   if(run)html+=btn('export','Export full GPX','download','secondary wide');
   if(!sample)html+=btn('deleteDay','Delete this day','trash-2','bare');
   html+=sample?btn('import','Import GPX','upload','secondary wide'):other();
  }
 }
 if(!live&&saved.length){
  html+='<h3>Saved days</h3>'+saved.map(d=>row('history:'+d.id,'calendar-days',dateAt(d.t),
    d.runs+' '+(d.runs===1?'run':'runs')+' · '+d.vert+' ft · '+(d.complete?d.title:'Interrupted'))).join('');
 }
 if(timer)html+=row('timer:'+timer.liftId,'timer',feat[timer.liftId]?.name||'Lift timer','Timing since '+timeStr(timer.start));
 if(manual.length){
  html+='<h3>Timed by hand</h3>'+manual.map(w=>line(feat[w.liftId]?.name||'Lift',at(w.end)+(w.lane==='single'?' · Singles':w.lane==='regular'?' · Regular':''),dur(w.seconds).slice(w.seconds>=3600?0:3))).join('');
  html+=btn('clearManual','Clear timer history','trash-2','bare');
 }
 return html+'</div>';
}
