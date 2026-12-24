
'use strict';
const external=(href,title)=>`<a href="${href}" target="_blank" rel="noopener noreferrer">${title}</a>`;
const snowLink=()=>external('https://snowlist.org/palisades-tahoe','Snowlist');
const iceLink=()=>external('https://icecoast.us/developers','Icecoast');
const resortLink=()=>external('https://www.palisadestahoe.com/mountain-information/mountain-report','Palisades Tahoe');
const sourceLinks=o=>o==='Icecoast'?iceLink():o===resortOrigin?resortLink():'';
const sourceList=rows=>[...new Set(rows.map(r=>r?.origin))].sort().reverse().map(sourceLinks).filter(Boolean).join(' · ');
const measuredName=x=>x?.own?'My wait':'Live Wait Time';
const labelAgo=n=>n?`${n}m ago`:'Just now';
const statusHtml=r=>r?`<span class="status ${r.status}">${esc(statusText(r))}</span>`:'';
const estimateLabel='Palisades estimate';
const sourceName=v=>v?.predicted?'Joining now':v?.forecast?estimateLabel:measuredName(v);
const freshReport=rows=>rows.map(x=>x.r).filter(Boolean).sort((a,b)=>b.time-a.time)[0];
// A reported opening time wins over the typical hours guide.
const reportedHours=r=>r?.opens==null?'':TahoeHours.time(r.opens,false)+(r.closes!=null?'–'+TahoeHours.time(r.closes,false):'');
const planWord=r=>r?.plan===today()?'Today':'Tomorrow';
const dayName=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'});
// After closing: what the resort has posted for the next lift day, or that it hasn't yet.
function planNote(rows){
 if(!planMode())return '';
 const day=planDay(),n=rows.filter(x=>x.r?.status==='scheduled').length;
 const when=day===today()?'Today':'Tomorrow';
 return nextPlan?`<div class="planNote"><strong>${when} · ${esc(dayName(day))}</strong><small>The resort has ${n} ${n===1?'lift':'lifts'} on this side scheduled, posted at ${esc(timeStr(nextPlan.posted))} PT. Plans can change before opening.</small></div>`:
  `<div class="planNote"><strong>${when} · ${esc(dayName(day))}</strong><small>The resort hasn’t posted ${when==='Today'?'today’s':'tomorrow’s'} lifts yet. It usually does soon after closing. We check every 15 minutes.</small></div>`
}
const liftOrder={open:0,partial:0,wind:1,hold:1,delayed:2,scheduled:3,closed:4,unknown:5};
function liftList(){
 const clock=TahoeHours.windowAt(),archived=state.day!==today();
 const rows=getVisible().map(f=>({f,r:reportFor(f.id),value:reports(f.id),saved:state.fav.includes(f.id)}));
 const currentReport=freshReport(rows);
 const known=!!currentReport;
 const forecast=rows.some(x=>x.value?.forecast);
 const stateRank=x=>liftOrder[x.r?.status]??5;
 const items=rows.filter(({saved,r})=>state.sort==='saved'?saved:state.sort==='open'?canRide(r):state.sort==='hold'?['hold','delayed'].includes(r?.status):true);
 if(state.sort==='az')items.sort((a,b)=>liftName(a.f).localeCompare(liftName(b.f)));
 else if(state.sort==='short')items.sort((a,b)=>(a.value?.minutes??999)-(b.value?.minutes??999)||stateRank(a)-stateRank(b));
 else items.sort((a,b)=>stateRank(a)-stateRank(b));
 const stamp=archived?'Viewing a past ski day':planMode()?(known?`${planWord(currentReport)} · Posted ${timeStr(currentReport.time)} PT`:resortPending?'Checking the resort…':`${planDay()===today()?'Today':'Tomorrow'}’s lifts not posted yet`):known?
 `${currentReport.origin===resortOrigin?'Resort':currentReport.origin} · ${olderReport(currentReport)?'As of ':''}${timeStr(currentReport.time)} PT${resortFailed&&!Object.values(board.resort||{}).includes(currentReport)?' · Cached':''}`:
 !clock.active?'Typical hours · Pacific time':resortPending||!receivedAt?'Checking the mountain…':'No live report · Typical hours';
 const row=({f,r,value,saved})=>{
  const hours=TahoeHours.schedule(f.id,clock),name=liftName(f);
  const signal=activityLabel(f.id);
  const tag=r?statusHtml(r):known?'<span class="status unknown">No report</span>':'';
  const reading=value?`<span class="reading" style="--wait-ink:${waitHue(value.minutes)}"><b class="bigwait">${esc(waitNumber(value))}<i>min</i></b><small>${sourceName(value)}</small></span>`:'';
  return `<div class="liftItem ${r?.status||'unknown'} ${value?'hasTime':''}">
    <button type="button" data-act="pick:${f.id}" class="liftRow" data-lift="${f.id}">
      <span class="rowtext"><strong>${esc(name)}</strong>${value?tag:''}${r?.note?`<small class="liftNote">${esc(r.note)}</small>`:''}${signal?`<small class="rideSignal">${esc(signal)}</small>`:''}</span>
      ${reading||tag||`<span class="hours">${reportedHours(r)||hours||'—'}</span>`}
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
 const sources=sourceList(rows.map(x=>x.r));
 return `<div class="liftHome">
  <div class="homeBar">
   <div class="mountainBar"><h1>Lifts</h1><div class="sideSwitch" role="group" aria-label="Mountain">${sides}</div>
    ${iconBtn('alerts',mountain.lifts.some(l=>opened(l.id)||movement(l.id))?'bell-ring':'bell','Lift alerts')}
    ${iconBtn('search','search','Search lifts and runs')}</div>
   <div class="boardFilter" role="group" aria-label="Filter lifts">${filters}${iconBtn('filters','sliders-horizontal','Sort lifts',state.sort==='short'||state.sort==='az'?'sorting':'')}</div>
  </div>
  <div class="liveStrip ${known&&!olderReport(currentReport)?'currentFeed':''}">
    <button class="asOf" data-act="sources"><i></i>${esc(stamp)}</button>
    ${archived?btn('live','Today','calendar-days','stripBtn'):officialLink()}
    ${!archived?iconBtn('refresh','refresh-cw','Refresh lift status',resortPending?'loading':''):''}
  </div>
  ${planNote(rows)}
  ${webEdition?`<div class="appBanner"><span><strong>Time your own waits and record your day</strong><small>Those are in the KT Times iPhone app.</small></span>${appStoreLink('dark appstore',appStoreURL?'App Store':'Coming soon')}</div>`:''}
  <div class="rows grouped">${subs||`<div class="empty">${ico(state.sort==='saved'?'star':'chair',28)}<strong>${noItems}</strong><p>${state.sort==='saved'?'Tap a star to add a favorite.':'Check the mountain report for current access.'}</p>${btn('sort:popular','All lifts')}</div>`}</div>
  <div class="feedFoot">${sources?'Lift status via '+sources:''}${forecast?`<div>Estimates by ${snowLink()} · ${weatherCredit()}</div>`:''}</div>
  <div class="homeEnd">${btn('sources','Data sources','info','bare')}${officialLink()}${btn('privacy','Privacy','lock-keyhole','bare')}</div></div>`
}
function weatherCredit(){
 return `${external('https://www.openstreetmap.org/copyright','© OpenStreetMap')} · ${external('https://open-meteo.com/','Open-Meteo')} ${external('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')}`
}
function nearList(r){
 const rows=atlas.nearby(r);
 if(!rows.length)return '';
 return `<h3>Near the top</h3>${rows.map(t=>`<button class="dayRow" data-act="trail:${t.id}">${diff(t)}<span><strong>${esc(t.name)}</strong><small>${grades[t.level]}</small></span>${ico('chevron-right',16)}</button>`).join('')}`
}
function liftInfo(r){
 const id=r.id,a=measured(id),b=reportFor(id),fav=state.fav.includes(id),off=isUnavailable(b);
 const forecast=forecastFor(id,b);
 const main=reports(id);
 const nearby=typeof atlas!=='undefined'&&!off?nearList(r):'';
 if(small()&&!state.fromList&&!state.expanded){
   const label=main?sourceName(main):'';
   return `<div class="focusCard">
    <div class="spread"><h1>${esc(liftName(r))}</h1><strong>${main?esc(waitText(main)):esc(queueWarning(id)||'—')}</strong></div>
    <div class="spread"><span>${statusHtml(b)||'No report'}${asOf(b)?' '+asOf(b):''} · ${toFeet(r.verticalM)} ft</span><small>${esc(label||'No estimate')}</small></div>
    ${btn('expandLift',nearby?'Wait details & nearby runs':'Lift details','chevron-right','dark wide')}
   </div>`
 }
 const title=a?.own?'My wait':queueWarning(id)?'Earlier waits':'Live Wait Time';
 const message=off&&!a?'Waits hidden for this status':a?`${a.own?'GPS':`${a.n} skiers`} · ${labelAgo(a.age)}`:offline&&!board.publicWaits?'No recent measurement':'Needs 3 recent reports';
 return `<div class="railhead">
  <div class="spread"><button class="back" data-act="${state.fromList?'back':'tab:lifts'}">${ico('chevron-left',18)}Lifts</button><div>${iconBtn('star:'+id,'star',fav?'Unsave lift':'Save lift',fav?'starred':'')}${!state.fromList?iconBtn('back','x','Close'):''}</div></div>
  <h1>${esc(liftName(r))}</h1><div class="subline liftstate">${statusHtml(b)||'No live report'}${b?.note?' · '+esc(b.note):''}${asOf(b)?' '+asOf(b):''} · ${r.side} · ${toFeet(r.verticalM)} ft rise</div>${reportedHours(b)?'<div class="subline">'+(b.plan?planWord(b):'Today')+' '+reportedHours(b)+' PT · '+esc(b.origin)+'</div>':TahoeHours.schedule(id,TahoeHours.windowAt())?'<div class="subline">Typical hours '+TahoeHours.schedule(id,TahoeHours.windowAt())+' PT</div>':''}
 </div>
 <div class="pad liftDetail">
 ${main?.predicted?`<div class="signalBox"><strong>Joining now · ${esc(waitText(main))}</strong><p>KT Times prediction from recent lift activity. See how long recent riders waited below.</p></div>`:''}
 ${signalDetail(id)}
 ${b?.status==='partial'?'<div class="reportNote">Open to mid-station only. The upper section is not reported open.</div>':''}
 ${off&&!a?'<div class="reportNote">'+(b.status==='wind'?'The resort reports windy conditions. Public access is unconfirmed.':'No wait estimate for this status.')+'</div>':`<div class="waitBoard">

   <div class="${a?'myMain':''}"><strong>${title}</strong><b style="color:${waitHue(a?.minutes)}">${a?waitText(a):'—'}</b><small>${message}</small></div>
   <div><strong>${estimateLabel}</strong><b>${forecast?esc(waitText(forecast)):'—'}</b><small>${forecast?snowLink()+' · '+timeStr(forecast.time):'No estimate'}</small></div>
 </div>`}
 ${nearby}

 <p class="note">${b?.time?sourceLinks(b.origin)+' · '+timeStr(b.time)+' PT. ':''}${providerNames[id]?'Carpet location is approximate. ':''}Confirm access with the resort.${forecast?'<br>Estimate by '+snowLink()+' · '+weatherCredit():''}</p>
 ${officialLink()}${btn('sources','How waits work','info','bare')}</div>`
}
function dataSources(){
 const clock=TahoeHours.windowAt(),last=receivedAt&&SkiEngine.clock(receivedAt).date===today()?timeStr(receivedAt)+' PT':null;
 popup('sources','Lift reports',`<p>Typical hours are a guide. Only a current report can confirm a lift’s status. Check the resort for closures and holds.</p>${officialLink()}
 <h3>Automatic updates</h3>
 <p>While Today is active, we check every five minutes from ${TahoeHours.time(clock.open-180)} to ${TahoeHours.time(clock.close)} PT during winter, starting three hours before the first scheduled public lift. The app checks again when you return.</p>
 <p>${last?'Last check at '+last+'. ':''}Lift status and hours come from the public lift feed for ${resortLink()}. ${iceLink()} covers lifts the feed leaves out and any time it is down. Icecoast can go hours between checks, so we show the time of any report older than 15 minutes. Lifts may have opened or closed since. A missing report means the status is unknown.</p>
 <p>Before the lifts open, the ones the resort has running today say “Scheduled”. Tap a lift for its posted hours. A schedule is a plan, not a confirmed opening. The resort can leave a lift marked open overnight, so we show it as scheduled until its posted opening time and closed after its posted closing time.</p>
 <p>After the lifts close, the resort marks the ones it plans to run the next day as scheduled. We check for that every 15 minutes until midnight and show it as tomorrow’s plan on the list and the map. If it hasn’t been posted yet, we say so rather than guess.</p>
 ${btn('alerts','Lift alerts','bell','secondary wide')}
 <h3>${estimateLabel}</h3><p>${snowLink()} models these waits for Palisades Tahoe, including Alpine. The resort doesn’t supply these times. We show them for lifts last reported open, or scheduled in an older report once the day is underway, and round them to the nearest five minutes. Estimates that round to zero appear as &lt;5 min. Live waits keep their one-minute precision. ${weatherCredit()}.</p>
 <h3>Joining now</h3><p>KT Times predicts your full wait from the time you enter the line. It compares when recent riders joined and how long each waited. A surge or drop in arrivals can change the prediction before those skiers board. When the evidence is thin, we show the available measurements or an outside estimate instead.</p>
 <h3>Live Wait Time</h3><p>We show the median of completed waits from at least three different skiers in 15 minutes. At least one must be from the last five minutes. Waits are detected automatically while you record your ski day. Each skier’s latest verified wait counts once per lift. Your wait may vary depending on which line you join.</p>
 <p>Viewing waits does not require GPS. Three people reporting from the line can show how long they’ve waited so far. If that median is at least three minutes above the prediction or, without one, the measured wait, we flag a possible increase. We flag a possible stop when at least three skiers and two thirds of reporters stop for a minute after making progress. Neither warning confirms a closure.</p>
 <p>Standing at a lift counts as waiting in line, even before it opens. If you stand there for five minutes or more before the line moves, that wait stays in My day and isn’t added to the live times.</p>
 <p>On the map, waits darken from orange to red. Gray means no time. Tap a lift to see the source of its wait. A dashed lift has an access restriction.</p>
 <p>Your own recent wait is labeled “My wait”. A fresh KT Times prediction takes priority, followed by measured waits and then the Palisades estimate. Lines can change before you reach them.</p>
 ${btn('dismiss','Done','','dark wide')}`)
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
 const n=items.length,plan=planMode(),confirmed=items.filter(x=>plan?x.r?.status==='scheduled':canRide(x.r)).length;
 const count=items.some(x=>x.r)&&!['open','hold'].includes(state.sort)?`${confirmed} of ${n} ${plan?'scheduled':'open'}`:`${n} ${n===1?'lift':'lifts'}`;
 return `<section class="liftZone">
 <h2><button type="button" class="zoneToggle" aria-expanded="${open}" aria-controls="zone-${z}" data-act="section:${z}">
 <svg class="ridge" aria-hidden="true" viewBox="0 0 34 22"><path d="M1 19 11 6l4 5 6-9 12 17Z" fill="#9eacb7"/><path fill="#223d50" d="${isUp?'M5.7 13 11 6l4 5 6-9 8 11-6-3-2 3-3-3-4 6-3-4-4 3Z':'M1 19l6-7 5-1 5 5 3-2 3 1 4-4 6 8Z'}"/></svg><span>${title}</span><small>${count}</small>${ico('chevron-down',19)}</button></h2>
 <div id="zone-${z}" ${open?'':'hidden'}>${open?items.map(row).join(''):''}</div>
 </section>`
}
