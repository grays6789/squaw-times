
'use strict';
const liftieLink=()=>`<a href="https://liftie.info/?resorts=palisades,alpine" target="_blank" rel="noopener">Lift status provided by Liftie</a>`;
const sideButtons=()=>['Palisades','Alpine'].map(n=>btn('side:'+n,n,'',state.side===n?'active':'')).join('');
const liftIcon=r=>r.type==='chair_lift'?'chair':r.type==='magic_carpet'?'mountain-snow':'cable-car';
const statusHtml=r=>r?`<span class="status ${r.status}">${esc(statusWords[r.status])}</span>`:'';
const measuredName=x=>x?.own?'My wait':x?.manualOnly?'Timed':'Squaw Times';
const labelAgo=n=>n?`${n}m ago`:'Just now';
function liftList(){
 const list=getVisible(),sample=state.sample,archived=!sample&&state.day!==today(),clock=TahoeHours.windowAt();
 const rows=list.map(f=>({f,r:reportFor(f.id),m:measured(f.id),saved:state.fav.includes(f.id)}));
 let items=rows.filter(({saved,r})=>state.sort==='saved'?saved:state.sort==='open'?r?.status==='open':true);
 if(state.sort==='az')items.sort((a,b)=>a.f.name.localeCompare(b.f.name));
 if(state.sort==='short')items.sort((a,b)=>(a.m?.minutes??a.r?.minutes??999)-(b.m?.minutes??b.r?.minutes??999));
 const withStatus=rows.filter(x=>x.r),withTime=rows.some(x=>x.r?.minutes!=null||x.m);
 const live=withStatus.find(x=>x.r.origin==='Liftie'),hasOfficial=withStatus.some(x=>x.r.origin==='Palisades');
 const label=sample?'Simulated waits and lift status':archived?'Lift reports are for today only':withStatus.length?
  [live?'Liftie':'',hasOfficial?'Palisades':'',withStatus.some(x=>x.r.origin==='My note')?'My notes':''].filter(Boolean).join(' · ')+' · '+timeStr(Math.max(...withStatus.map(x=>x.r.time)))+' PT'+(live&&resortFailed?' · Cached':''):
  !clock.active?'Typical hours · Pacific time':resortPending||!receivedAt?'Checking status · Typical hours':'Typical hours · No live report';
 const row=({f,r,m,saved})=>{
  const hours=TahoeHours.schedule(f.id,clock);
  const sub=r?statusHtml(r):'',main=m||r&&r.minutes!=null&&{minutes:r.minutes,resort:true};
  const a=main&&main.minutes!=null?main.minutes:main?.band?.split(' ')[0];
  const txt=main?.resort?(r.origin==='My note'||r.noteTime?'My note':'Palisades'):measuredName(m);
  return `<div class="liftItem">
    <button data-act="pick:${f.id}" class="liftRow" data-lift="${f.id}">
    <span class="lIcon">${ico(liftIcon(f),22)}</span>
    <span class="rowtext"><strong>${esc(f.name)}</strong>${sub}</span>
    ${main?`<span class="reading"><b class="bigwait" style="color:${main.resort?'#455d71':waitHue(main.minutes)}">${main.resort?'~':''}${esc(a)}<i>min</i></b><small>${txt}${m&&!m.own?`<span class="votes"> · ${m.n} skiers</span>`:''}</small></span>`:r&&isUnavailable(r)?'':!r&&hours?'<span class="hours">'+hours+'</span>':!r?'<span class="hours">—</span>':withTime?'<span class="nodata">—</span>':''}
    ${ico('chevron-right',16,'disc')}</button>
    ${iconBtn('star:'+f.id,'star',(saved?'Unsave ':'Save ')+esc(f.name),saved?'starred':'saveLift')}
    </div>`
 };
 const subs=items.length?['upper','lower'].map(z=>liftSection(z,items.filter(x=>TahoeHours.zone(x.f.id)===z),row)).join(''):'';
 return `<div class="liftHome">
   <div class="homeBar">
    <div class="homeTitle"><h1>Lifts</h1><div class="segments">${sideButtons()}</div>${iconBtn('search','search','Search lifts and runs')}</div>
    <div class="condition"><button data-act="sources">${ico('info',15)}${esc(label)}</button>
    ${sample?btn('live','Today','calendar-days','bare'):archived?btn('live','Today','calendar-days','bare'):iconBtn('refresh','refresh-cw','Refresh lift status',resortPending?'loading':'')}</div>
    <div class="sortline">${[['popular','All'],['open','Open'],['short','Shortest'],['saved','Saved']].map(([k,n])=>btn('sort:'+k,n,k==='saved'?'star':'',state.sort===k?'pick':'')).join('')}
    ${iconBtn('filters','sliders-horizontal','Sort and filter lifts')}</div>
   </div>
   ${timer?btn('timer:'+timer.liftId,'Timing '+esc(feat[timer.liftId].name)+' <span class="clock"></span>','timer','nowTiming'):''}
   ${!sample&&!archived?`<div class="reportline">${officialLink()}${!withTime?btn('sample','View sample','play','bare'):btn('sources','Sources','info','bare')}</div>`:''}
   <div class="rows grouped">${subs||`<div class="empty">${ico(state.sort==='saved'?'star':'chair',30)}<strong>${state.sort==='saved'?'No saved lifts on this side':'No lifts confirmed open'}</strong><p>${state.sort==='saved'?'Tap the star next to a lift to save it.':'Check the resort report or see all lifts.'}</p>${btn('sort:popular','All lifts')}</div>`}</div>
   <div class="homeEnd">${live?liftieLink():''}${sample?btn('live','Switch to today','calendar-days','bare'):btn('sources','How waits work','info','bare')}${nativeApp?btn('group',offline?'Connect group':'My group','key-round','bare'):''}${btn('privacy','Privacy','lock-keyhole','bare')}</div></div>`
}
function liftInfo(r){
 const id=r.id,a=measured(id),b=reportFor(id),fav=state.fav.includes(id),demo=state.sample,off=isUnavailable(b);
 const reportOrigin=b?.origin==='My note'||b?.noteTime?'My note':demo?'Simulated':b?.origin==='Palisades'?'Resort feed':'';
 const title=a?.own?'My wait':a?.manualOnly?'Squaw Times · Timers':'Squaw Times';
 const message=off?'Waits hidden for this status':a?`${a.own?(a.manualOnly?'Timer':'GPS'):`${a.n} skiers`} · ${labelAgo(a.age)}`:offline?'No recent measurement':'Needs 3 recent reports';
 return `<div class="railhead">
  <div class="spread"><button class="back" data-act="${state.fromList?'back':'tab:lifts'}">${ico('chevron-left',18)}Lifts</button><div>${iconBtn('star:'+id,'star',fav?'Unsave lift':'Save lift',fav?'starred':'')}${!state.fromList?iconBtn('back','x','Close'):''}</div></div>
  <h1>${esc(r.name)}</h1><div class="subline liftstate">${statusHtml(b)||'No live report'} · ${r.side} · ${toFeet(r.verticalM)} ft rise</div>${!demo&&TahoeHours.schedule(id,TahoeHours.windowAt())?'<div class="subline">Typical hours '+TahoeHours.schedule(id,TahoeHours.windowAt())+' PT</div>':''}
 </div>
 <div class="pad liftDetail">
 <div class="compareBoard">
   <div class="${a?'myMain':''}"><strong>${title}</strong><b style="color:${waitHue(a?.minutes)}">${a?waitText(a):'—'}</b><small>${message}</small></div>
   <div><strong>Palisades</strong><b>${b?.minutes!=null?'~'+b.minutes+' min':'—'}</b><small>${b?.minutes!=null?reportOrigin+' · '+(demo?'Estimate':timeStr(b.noteTime||b.time)):'No estimate'}</small></div>
 </div>
 ${demo?'<div class="demonote">Sample day · All values are simulated</div>':''}
 <div class="btnrow">${btn('timer:'+id,'Time my wait','timer','dark')}${btn('compare:'+id,'Compare','list')}</div>
 ${Object.entries(a?.lanes||{}).map(([key,x])=>`<div class="line"><span>${key==='single'?'Singles':'Regular'} · ${x.n} reports</span><strong>${waitText(x)}</strong></div>`).join('')}
 ${a?.manual?.n?`<div class="line">Manual timers<strong>${waitText(a.manual)}</strong></div>`:''}
 ${!demo&&state.day===today()&&b?.origin!=='Palisades'?btn('note:'+id,'Log a Palisades estimate','clock-3','secondary wide'):''}
 ${!demo&&a?.band&&a.minutes==null?'<p class="note">Share one timed wait today to see minute estimates.</p>':''}
 <p class="note">${b?.origin==='Liftie'?liftieLink()+' · '+timeStr(b.time)+' PT. ':b?.origin==='My note'?'Status from your note at '+timeStr(b.time)+' PT. ':b?.origin==='Palisades'?'Palisades report at '+timeStr(b.time)+' PT. ':''}Confirm access with the resort. Uphill rides can include patrol.</p>
 ${officialLink()}${btn('sources','How waits work','info','bare')}</div>`
}
function dataSources(){
 const clock=TahoeHours.windowAt(),last=receivedAt&&SkiEngine.clock(receivedAt).date===today()?timeStr(receivedAt)+' PT':null;
 popup('sources','Lift reports',`<p>Typical hours are a guide. Only a current report can confirm a lift’s status. Check the resort for closures and holds.</p>${officialLink()}
 <h3>Automatic updates</h3>
 <p>While Today is active, we check every five minutes from ${TahoeHours.time(clock.open-180)} to ${TahoeHours.time(clock.close)} PT during winter, starting three hours before the first scheduled public lift. The app checks again when you return.</p>
 <p>${last?'Last check at '+last+'. ':''}${liftieLink()} when available. Cached readings expire after 15 minutes.</p>
 <h3>Palisades</h3><p>${Object.values(board.resort||remote).some(r=>r.origin==='Palisades'&&validStamp(r.time))?'Estimates come from the resort feed.':'No current resort wait feed. Tap a lift to log an estimate you see in Ikon or at the mountain. It’s labeled “My note” and stays on this device.'}</p>
 <h3>Squaw Times</h3><p>We show the median of completed waits from at least three different skiers in 15 minutes. At least one must be from the last five minutes. GPS and timers are counted separately. We show GPS first, then timers.</p>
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
 return state.side+'-'+z+'-'+(['saved','open'].includes(state.sort)?state.sort:'all')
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
 const n=items.length,confirmed=items.filter(x=>x.r?.status==='open').length;
 const count=confirmed&&state.sort!=='open'?`${confirmed} open · ${n} total`:`${n} ${n===1?'lift':'lifts'}`;
 return `<section class="liftZone">
 <h2><button type="button" class="zoneToggle" aria-expanded="${open}" aria-controls="zone-${z}" data-act="section:${z}">
 <span>${title}</span><small>${count}</small>${ico('chevron-down',19)}</button></h2>
 <div id="zone-${z}" ${open?'':'hidden'}>${open?items.map(row).join(''):''}</div>
 </section>`
}
