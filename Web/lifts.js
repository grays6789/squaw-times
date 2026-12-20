
'use strict';
const external=(href,title)=>`<a href="${href}" target="_blank" rel="noopener noreferrer">${title}</a>`;
const liftieLink=()=>external('https://liftie.info/?resorts=palisades,alpine','Liftie');
const snowyLink=()=>external('https://snowyroads.app/palisades','Snowy Roads');
const statusLink=()=>external('https://status.live/ski/palisades','status.live');
const mtLink=()=>external('https://www.palisadestahoe.com/mountain-information/lift-and-grooming-status','Palisades Tahoe');
const snowLink=()=>external('https://snowlist.org/palisades-tahoe','Snowlist');
const iceLink=()=>external('https://icecoast.us/developers','Icecoast');
const sourceLinks=o=>o==='Snowy Roads'?`${snowyLink()} · ${mtLink()}`:o==='status.live'?`${statusLink()} · ${mtLink()}`:o==='Liftie'?liftieLink():o==='Icecoast'?iceLink():o==='Palisades'?mtLink():o==='My note'?'My note':'';
const measuredName=x=>x?.own?'My wait':x?.manualOnly?'Timer':'Squaw Times';
const labelAgo=n=>n?`${n}m ago`:'Just now';
const statusHtml=r=>r?`<span class="status ${r.status}">${esc(statusWords[r.status])}</span>`:'';
const sourceName=(v,r)=>v?.forecast?'Forecast':v?.resort?r?.origin==='My note'||r?.noteTime?'My note':'Palisades':measuredName(v);
const freshReport=rows=>rows.map(x=>x.r).filter(x=>x&&x.origin!=='My note'&&x.origin!=='Sample').sort((a,b)=>b.time-a.time)[0];
const liftOrder={open:0,partial:0,wind:1,hold:1,delayed:2,scheduled:3,closed:4,unknown:5};
function liftList(){
 const sample=state.sample,clock=TahoeHours.windowAt(),archived=!sample&&state.day!==today();
 const rows=getVisible().map(f=>({f,r:reportFor(f.id),value:reports(f.id),saved:state.fav.includes(f.id)}));
 const currentReport=freshReport(rows),runs=currentRuns();
 // Keep map-only carpets searchable without adding phantom chairs to the resort's totals.
 if(currentReport?.origin==='Snowy Roads'){
   const official=new Set(Object.values(Snowy.ids));
   for(let i=rows.length-1;i>=0;i--)if(!official.has(rows[i].f.id)&&!rows[i].r&&!rows[i].saved)rows.splice(i,1)
 }
 const anyLive=!!currentReport,known=sample||anyLive;
 const forecast=rows.some(x=>x.value?.forecast);
 const stateRank=x=>liftOrder[x.r?.status]??5;
 const items=rows.filter(({saved,r})=>state.sort==='saved'?saved:state.sort==='open'?canRide(r):state.sort==='hold'?['hold','delayed'].includes(r?.status):true);
 if(state.sort==='az')items.sort((a,b)=>liftName(a.f).localeCompare(liftName(b.f)));
 else if(state.sort==='short')items.sort((a,b)=>(a.value?.minutes??999)-(b.value?.minutes??999)||stateRank(a)-stateRank(b));
 else items.sort((a,b)=>stateRank(a)-stateRank(b));
 const stamp=sample?'Simulated waits and lift status':archived?'Viewing a past ski day':anyLive?
 `${currentReport.origin} · ${timeStr(currentReport.time)} PT${resortFailed&&currentReport.origin!=='Icecoast'?' · Cached':''}`:
 !clock.active?'Typical hours · Pacific time':resortPending||!receivedAt?'Checking the mountain…':'No live report · Typical hours';
 const row=({f,r,value,saved})=>{
  const hours=TahoeHours.schedule(f.id,clock),name=liftName(f);
  const signal=activityLabel(f.id);
  const tag=r?statusHtml(r):known?'<span class="status unknown">No report</span>':'';
  const minutes=value?.minutes??value?.band?.split(' ')[0];
  const estimate=value?.forecast||value?.resort;
  const reading=value?`<span class="reading"><b class="bigwait">${estimate?'~':''}${esc(minutes)}<i>min</i></b><small>${sourceName(value,r)}${value.lane==='single'?' · Singles':value.lane==='regular'?' · Regular':''}</small></span>`:'';
  return `<div class="liftItem ${r?.status||'unknown'} ${value?'hasTime':''}">
    <button type="button" data-act="pick:${f.id}" class="liftRow" data-lift="${f.id}">
      <span class="rowtext"><strong>${esc(name)}</strong>${value?tag:''}${signal?`<small class="rideSignal">${esc(signal)}</small>`:''}</span>
      ${reading||tag||`<span class="hours">${hours||'—'}</span>`}
    </button>
    ${iconBtn('star:'+f.id,'star',(saved?'Unsave ':'Save ')+esc(name),saved?'starred':'saveLift')}
   </div>`
 };
 const subs=['upper','lower'].map(z=>liftSection(z,items.filter(x=>TahoeHours.zone(x.f.id)===z),row)).join('');
 const noItems=state.sort==='saved'?'No saved lifts here':state.sort==='hold'?'No holds reported':'No lifts confirmed open';
 const choices=[['popular','All'],['open','Open'],['hold','On hold'],['saved','Saved']];
 const filters=choices.map(([k,n])=>{
  const active=state.sort===k||k==='popular'&&['az','short'].includes(state.sort);
  const count=k==='open'?rows.filter(x=>canRide(x.r)).length:k==='hold'?rows.filter(x=>['hold','delayed'].includes(x.r?.status)).length:0;
  return `<button type="button" aria-pressed="${active}" data-act="sort:${k}">${n}${known&&count?` <span>${count}</span>`:''}</button>`
 }).join('');
 const sides=['Palisades','Alpine'].map(side=>`<button type="button" data-act="side:${side}" aria-pressed="${state.side===side}">${side}</button>`).join('');
 const sources=Array.from(new Set(rows.map(x=>x.r?.origin).filter(Boolean))).map(sourceLinks).filter(Boolean);
 return `<div class="liftHome">
  <div class="homeBar">
   <div class="mountainBar"><h1>Lifts</h1><div class="sideSwitch" role="group" aria-label="Mountain">${sides}</div>
    ${iconBtn('alerts',mountain.lifts.some(l=>movement(l.id))?'bell-ring':'bell','Lift alerts')}
    ${iconBtn('search','search','Search lifts and runs')}</div>
   <div class="boardFilter" role="group" aria-label="Filter lifts">${filters}${iconBtn('filters','sliders-horizontal','Sort lifts',state.sort==='short'||state.sort==='az'?'sorting':'')}</div>
  </div>
  ${timer?btn('timer:'+timer.liftId,'Timing '+esc(liftName(feat[timer.liftId]))+' <span class="clock"></span>','timer','nowTiming'):''}
  <div class="liveStrip ${known&&!sample?'currentFeed':''}">
    <button class="asOf" data-act="sources"><i></i>${esc(stamp)}</button>
    ${sample||archived?btn('live','Today','calendar-days','stripBtn'):runs?btn('runsReport','Run report','chevron-right','stripBtn'):officialLink()}
    ${!sample&&!archived?iconBtn('refresh','refresh-cw','Refresh lift status',resortPending?'loading':''):''}
  </div>
  <div class="rows grouped">${subs||`<div class="empty">${ico(state.sort==='saved'?'star':'chair',28)}<strong>${noItems}</strong><p>${state.sort==='saved'?'Tap a star to add a favorite.':'Check the mountain report for current access.'}</p>${btn('sort:popular','All lifts')}</div>`}</div>
  <div class="feedFoot">${sources.length?'Lift status via '+sources.join(' · '):''}${forecast?`<div>Forecasts by ${snowLink()} · ${weatherCredit()}</div>`:''}</div>
  <div class="homeEnd">${sample?btn('live','Back to today','calendar-days','bare'):btn('sources','Data sources','info','bare')}${officialLink()}${nativeApp?btn('group',offline?'Connect group':'My group','key-round','bare'):''}${btn('privacy','Privacy','lock-keyhole','bare')}</div></div>`
}
function weatherCredit(){
 return `${external('https://www.openstreetmap.org/copyright','© OpenStreetMap')} · ${external('https://open-meteo.com/','Open-Meteo')} ${external('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')}`
}
function runBrowser(){
 const sheet=currentRuns();
 if(!sheet)return toast('No current run report. Check the resort for access.');
 const n=sheet.rows.filter(x=>x.status==='open').length;
 popup('runsReport','Run report',`<div class="reportNote" id="reportSummary"><strong>${n} of ${sheet.rows.length} open</strong> · ${state.side}<br>${sourceLinks(sheet.origin)} · ${timeStr(sheet.time)} PT</div>
   <label class="find">${ico('search')}<input type="search" id="reportQuery" placeholder="Find a run" aria-label="Filter run reports"></label>
   <div class="chips" id="runChips"></div><div id="reportResults"></div>`);
 renderRuns(false)
}
function renderRuns(openOnly){
 const list=$('#reportResults'),sheet=currentRuns();
 if(!list)return;
 const summary=$('#reportSummary');
 if(!sheet){summary.textContent='Report unavailable';list.textContent='The report expired. Close to refresh.';return}
 summary.innerHTML=`<strong>${sheet.rows.filter(x=>x.status==='open').length} of ${sheet.rows.length} open</strong> · ${state.side}<br>${sourceLinks(sheet.origin)} · <span style="white-space:nowrap">${timeStr(sheet.time)} PT</span>`;
 const query=normal($('#reportQuery').value);
 $('#runChips').innerHTML=btn('runFilter:all','All runs','',openOnly?'':'pick')+btn('runFilter:open','Open only','',openOnly?'pick':'');
 const rows=sheet.rows.filter(x=>(!openOnly||x.status==='open')&&normal(x.name).includes(query)).sort((x,y)=>x.name.localeCompare(y.name));
 list.innerHTML=rows.map(x=>{
   const id=runByName.get(runKey(x.side,x.name)),link=id&&sheet.byId[id];
   const contents=`<span>${esc(x.name)}${link?`<small>${feat[id].side} · Show on map</small>`:''}</span>${statusHtml(x)}`;
   return link?`<button class="dayRow" data-act="pick:${id}">${contents}</button>`:`<div class="dayRow">${contents}</div>`
 }).join('')||'<p>No matching runs.</p>'
}
function lineReadings(a){
 if(!a||a.own)return '';
 return ['regular','single'].map(k=>{
   const v=a.lanes?.[k]||a.manual?.lanes?.[k];
   return v?`<div class="line"><span>${laneName(k)}<small>${v.n} skiers · ${v.manualOnly?'Timers':'GPS'} · ${labelAgo(v.age)}</small></span><strong>${waitText(v)}</strong></div>`:''
 }).join('')
}
function nearList(r){
 const rows=atlas.nearby(r);
 if(!rows.length)return '';
 return `<h3>Near the top</h3>${rows.map(t=>`<button class="dayRow" data-act="trail:${t.id}">${diff(t)}<span><strong>${esc(t.name)}</strong><small>${grades[t.level]}</small></span>${statusHtml(trailReport(t.id))}${ico('chevron-right',16)}</button>`).join('')}`
}
function liftInfo(r){
 const id=r.id,a=measured(id),b=reportFor(id),fav=state.fav.includes(id),demo=state.sample,off=isUnavailable(b);
 const forecast=b?.minutes==null?forecastFor(id,b):null;
 const reportOrigin=b?.origin==='My note'||b?.noteTime?'My note':demo?'Simulated':b?.origin==='Palisades'?'Resort feed':'';
 const main=reports(id);
 const lane=a?.lane&&a.lane!=='all'?laneName(a.lane):a?.own?'My wait':'All lines';
 const nearby=typeof atlas!=='undefined'&&!off?nearList(r):'';
 if(small()&&!state.fromList&&!state.expanded){
   const label=main?.forecast||main?.resort?sourceName(main,b):a?(a.own?'My wait · '+(a.lane==='all'?'Unlabeled':lane):lane+' · '+(a.manualOnly?'Timers':'GPS')):'';
   return `<div class="focusCard">
    <div class="spread"><h1>${esc(liftName(r))}</h1><strong>${main?(main.forecast||main.resort?'~':'')+waitText(main):'—'}</strong></div>
    <div class="spread"><span>${statusHtml(b)||'No report'} · ${toFeet(r.verticalM)} ft</span><small>${esc(label||'No estimate')}</small></div>
    ${btn('expandLift',nearby?'Wait details & nearby runs':'Lift details','chevron-right','dark wide')}
   </div>`
 }
 const title=a?.own?'My wait':a?.manualOnly?'Squaw Times · Timers':'Squaw Times';
 const message=off?'Waits hidden for this status':a?`${a.own?(a.manualOnly?'Timer':'GPS'):`${a.n} skiers`} · ${labelAgo(a.age)}`:offline?'No recent measurement':'Needs 3 recent reports';
 return `<div class="railhead">
  <div class="spread"><button class="back" data-act="${state.fromList?'back':'tab:lifts'}">${ico('chevron-left',18)}Lifts</button><div>${iconBtn('star:'+id,'star',fav?'Unsave lift':'Save lift',fav?'starred':'')}${!state.fromList?iconBtn('back','x','Close'):''}</div></div>
  <h1>${esc(liftName(r))}</h1><div class="subline liftstate">${statusHtml(b)||'No live report'} · ${r.side} · ${toFeet(r.verticalM)} ft rise</div>${!demo&&TahoeHours.schedule(id,TahoeHours.windowAt())?'<div class="subline">Typical hours '+TahoeHours.schedule(id,TahoeHours.windowAt())+' PT</div>':''}
 </div>
 <div class="pad liftDetail">
 ${signalDetail(id)}
 ${b?.status==='partial'?'<div class="reportNote">Open to mid-station only. The upper section is not reported open.</div>':''}
 ${off?'<div class="reportNote">'+(b.status==='wind'?'The resort reports windy conditions. Public access is unconfirmed.':'No wait estimate for this status.')+'</div>':`<div class="compareBoard">

   <div class="${a?'myMain':''}"><strong>${title}</strong><b style="color:${waitHue(a?.minutes)}">${a?waitText(a):'—'}</b><small>${a&&!a.own?lane+' · ':a?.lane&&a.lane!=='all'?lane+' · ':''}${message}</small></div>
   <div><strong>${forecast?'Forecast':reportOrigin==='My note'?'My note':'Palisades'}</strong><b>${forecast?'~'+forecast.minutes+' min':b?.minutes!=null?'~'+b.minutes+' min':'—'}</b><small>${forecast?snowLink()+' · '+timeStr(forecast.time):b?.minutes!=null?reportOrigin+' · '+(demo?'Estimate':timeStr(b.noteTime||b.time)):'No estimate'}</small></div>
 </div>`}
 ${demo?'<div class="demonote">Sample day · All values are simulated</div>':''}
 ${off&&timer?btn('timer:'+id,'View timer','timer','dark wide'):''}
 ${off?'':`<div class="btnrow">${btn('timer:'+id,timer?'<span class="clock"></span>':'Time my wait','timer','dark')}${btn('compare:'+id,'Compare','list')}</div>`}
 ${lineReadings(a)}
 ${a?.manual?.n?`<div class="line">Manual timers<strong>${waitText(a.manual)}</strong></div>`:''}
 ${nearby}
 ${!off&&!demo&&state.day===today()&&(b?.origin!=='Palisades'||b?.minutes==null)?btn('note:'+id,'Add an Ikon estimate','clock-3','secondary wide'):''}
 ${!demo&&a?.band&&a.minutes==null?'<p class="note">Share one timed wait today to see minute estimates.</p>':''}
 <p class="note">${b?.time?sourceLinks(b.origin)+' · '+timeStr(b.time)+' PT. ':''}${providerNames[id]?'Carpet location is approximate. ':''}Confirm access with the resort.${forecast?'<br>Forecast by '+snowLink()+' · '+weatherCredit():''}</p>
 ${officialLink()}${btn('sources','How waits work','info','bare')}</div>`
}
function dataSources(){
 const clock=TahoeHours.windowAt(),last=receivedAt&&SkiEngine.clock(receivedAt).date===today()?timeStr(receivedAt)+' PT':null;
 popup('sources','Lift reports',`<p>Typical hours are a guide. Only a current report can confirm a lift’s status. Check the resort for closures and holds.</p>${officialLink()}
 <h3>Automatic updates</h3>
 <p>While Today is active, we check every five minutes from ${TahoeHours.time(clock.open-180)} to ${TahoeHours.time(clock.close)} PT during winter, starting three hours before the first scheduled public lift. The app checks again when you return.</p>
 <p>${last?'Last check at '+last+'. ':''}Lift status via ${snowyLink()} from ${mtLink()}, ${liftieLink()} or a connected provider. Snowy Roads typically updates every ten minutes. Reports expire after 15 minutes. Windy conditions and wind holds have separate labels.</p>
 ${btn('alerts','Lift alerts','bell','secondary wide')}
 <h3>Forecasts</h3><p>${snowLink()} models line lengths. Forecasts appear only for lifts reported open. We round forecasts and Palisades or Ikon estimates to the nearest five minutes. Squaw Times measurements keep their one-minute precision. ${weatherCredit()}.</p>
 <h3>Palisades</h3><p>${Object.values(board.resort||remote).some(r=>r.origin==='Palisades'&&validStamp(r.time))?'Estimates come from the resort feed.':'No current resort wait feed. Tap a lift to log an estimate you see in Ikon or at the mountain. It’s labeled “My note” and stays on this device.'}</p>
 <h3>Squaw Times</h3><p>We show the median of completed waits from at least three different skiers in 15 minutes. At least one must be from the last five minutes. GPS and timers are counted separately. We show GPS first, then timers. All lines includes unlabeled waits. Each lane needs three skiers of its own. You can label a verified GPS ride in My day within 15 minutes. Leave mixed lines unlabeled.</p>
 <p>On the map, waits darken from orange to red. Gray means no time. A ~ marks an estimate. A dashed lift has an access restriction.</p>
 <p>Your own recent wait is labeled “My wait”. Measured waits take priority over estimates. Lines can change before you reach them.</p>
 ${nativeApp?btn('group',offline?'Connect a test group':'Manage test group','key-round','secondary wide'):''}
 ${btn(state.sample?'live':'sample',state.sample?'Return to today':'Explore sample data',state.sample?'calendar-days':'play','dark wide')}`)
}
function noteModal(id){
 const n=personalNotes[id],valid=validStamp(n?.time);
 popup('note',esc(feat[id].name),`<p>Save a Palisades or Ikon reading you just checked. Only you see this note. It expires after 15 minutes.</p>
 ${officialLink()}
 <label class="field">Reported status<select id="officialStatus">${['open','hold','scheduled','closed','delayed'].map(k=>`<option value="${k}" ${valid&&n.status===k?'selected':''}>${statusWords[k]}</option>`).join('')}</select></label>
 <label class="field">Estimated wait in minutes (optional)<input type="number" id="estimate" min="0" max="180" inputmode="numeric" placeholder="No estimate" value="${valid?n.minutes??'':''}"></label>
 ${btn('saveNote:'+id,'Save my note','check','dark wide')}${valid?btn('eraseNote:'+id,'Remove note','trash-2','secondary wide'):''}`)
 $('#estimate').disabled=$('#officialStatus').value!=='open'
}
function setNote(id,clear=false){
 if(clear)delete personalNotes[id];
 else{
  let s=$('#officialStatus').value,el=$('#estimate');
  if(!el.reportValidity())return;
  personalNotes[id]={time:Date.now(),origin:'My note',status:s,minutes:s==='open'&&el.value!==''?Number(el.value):null}
 }
 for(const [key,val] of Object.entries(personalNotes))if(!validStamp(val.time))delete personalNotes[key];
 write('resort-notes',personalNotes);hideModal();render();toast(clear?'Note removed.':'Saved privately for 15 minutes.')
}

const foldedSections=read('folded-v1',{});
function sectionKey(z){
 return state.side+'-'+z+'-'+(['saved','open','hold'].includes(state.sort)?state.sort:'all')
}
function toggleSection(z){
 if(!['upper','lower'].includes(z))return;
 const key=sectionKey(z),target='[data-act="section:'+z+'"]',el=$(target);
 const y=el?.getBoundingClientRect().top;
 const next=!foldedSections[key];
 Object.assign(foldedSections,read('folded-v1',{}),{[key]:next});write('folded-v1',foldedSections);
 refreshInfo();
 const button=$(target),panel=$('#info');
 if(!button)return;
 button.focus({preventScroll:true});
 const header=$('.homeBar').getBoundingClientRect().bottom;
 if(!foldedSections[key]&&button.getBoundingClientRect().top>header+Math.max(148,panel.clientHeight*.5))panel.scrollTop+=button.getBoundingClientRect().top-header;
 else if(y!=null&&button.getBoundingClientRect().top<header)panel.scrollTop+=button.getBoundingClientRect().top-header;
}
function liftSection(z,items,row){
 if(!items.length)return '';
 const isUp=z==='upper',open=!foldedSections[sectionKey(z)],title=isUp?'Upper Mountain':'Lower Mountain';
 const n=items.length,confirmed=items.filter(x=>canRide(x.r)).length;
 const count=items.some(x=>x.r)&&!['open','hold'].includes(state.sort)?`${confirmed} of ${n} open`:`${n} ${n===1?'lift':'lifts'}`;
 return `<section class="liftZone">
 <h2><button type="button" class="zoneToggle" aria-expanded="${open}" aria-controls="zone-${z}" data-act="section:${z}">
 <svg class="ridge" aria-hidden="true" viewBox="0 0 34 22"><path d="M1 19 11 6l4 5 6-9 12 17Z" fill="#9eacb7"/><path fill="#223d50" d="${isUp?'M5.7 13 11 6l4 5 6-9 8 11-6-3-2 3-3-3-4 6-3-4-4 3Z':'M1 19l6-7 5-1 5 5 3-2 3 1 4-4 6 8Z'}"/></svg><span>${title}</span><small>${count}</small>${ico('chevron-down',19)}</button></h2>
 <div id="zone-${z}" ${open?'':'hidden'}>${open?items.map(row).join(''):''}</div>
 </section>`
}
