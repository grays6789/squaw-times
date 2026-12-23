
'use strict';
let toastId,autoHour,dialogName='',query='',filter='all',dragY;
const ink='#171f26',red='#ef4623';
function btn(a,title,icon='',cl='secondary'){return `<button type="button" class="${cl}" data-act="${a}">${icon?ico(icon,18):''}${title}</button>`}
const diff=r=>`<span class="grade ${r.level}" role="img" aria-label="${grades[r.level]}"></span>`;
const nameOf=r=>r.name.replace(' Express',''), isLift=id=>id?.startsWith('l-');
const officialLink=()=>`<a class="report" target="_blank" rel="noopener" href="https://www.palisadestahoe.com/mountain-information/mountain-report">${ico('mountain-snow',18)} Mountain report ${ico('external-link',15)}</a>`;
const numOrDash=n=>n==null?'—':num(n);
function stat(n,l,u=''){return `<div><b>${n}<i>${u}</i></b><span>${l}</span></div>`}
function shell(){
 $('#ski').innerHTML=`
 <header><button data-act="home" class="brand" aria-label="KT Times home"><img src="${asset}logo.svg${isFile?'':'?v=12'}" alt=""/>KT<i>TIMES</i></button>
 <div class="sep"></div><button class="location" data-act="place">Palisades Tahoe ${ico('chevron-down',16)}</button>
 <nav id="desktop"></nav>
 <div class="righthead"><button id="source" data-act="source"></button><div id="record"></div></div></header>
 <div id="work"><aside id="rail"><button class="handle" data-act="fold" aria-label="Resize panel"></button><div id="info"></div><footer></footer></aside>
 <section id="mapview" aria-label="Tahoe interactive ski map">
 <button id="mapBack" class="over" data-act="overview" hidden>${ico('chevron-left',18)}All lifts</button>
 <div id="north" class="over" aria-label="North">N</div>
 <canvas id="terrain" tabindex="0" aria-label="Select a trail, chairlift or area. Use plus, minus and arrow keys to navigate. Search to select by name."></canvas>
 <div class="regions over"></div><div id="mapSources" class="over"></div><div class="mapModes over"></div>
 <button id="search" data-act="search" class="over" aria-label="Search runs and lifts">${ico('search',19)}<span>Search runs & lifts</span><kbd>/</kbd></button>
 <div class="over topicons">${iconBtn('layers','layers','Map layers')}</div>
 <div class="over controls"><div>${iconBtn('locate','locate-fixed','My position')}${iconBtn('fit','scan','Fit mountain')}</div><div>${iconBtn('in','plus','Zoom in')}${iconBtn('out','minus','Zoom out')}</div></div>
 <div class="over legend"></div><div id="scale"></div>
 <button class="credits" data-act="about">© OpenStreetMap · OpenSkiMap · USGS ${ico('info',13)}</button>
 <div id="actions"></div>
 </section></div><nav id="mobile"></nav>
 <dialog id="pop"></dialog><input type="file" accept=".gpx,application/gpx+xml,text/xml,application/xml" id="importer" hidden><div id="toast" role="status"></div>`;
}
function toast(s){let t=$('#toast');clearTimeout(toastId);t.textContent=s;t.classList.add('show');toastId=setTimeout(()=>t.classList.remove('show'),4100)}
function appStoreLink(cl,label){return appStoreURL?`<a class="${cl}" href="${esc(appStoreURL)}" target="_blank" rel="noopener">${ico('download',18)}${label}</a>`:`<a class="${cl}" href="/">${ico('download',18)}${label}</a>`}
function appPrompt(){popup('app','Get KT Times for iPhone',`<p>This web version shows lifts, status and the map. Recording your day, timing your own waits, traffic and lift alerts are in the iPhone app.</p>${appStoreURL?'':'<p>The app is coming soon to the App Store.</p>'}${appStoreLink('rec appstore wide',appStoreURL?'Download on the App Store':'About the iPhone app')}${btn('dismiss','Not now','','secondary wide')}`)}
function navButton(id,i,label,yes){return `<button class="${yes?'selected':''}" data-act="tab:${id}" aria-pressed="${yes}">${ico(i,19)}<span>${label}</span></button>`}
function header(){
 for(const nav of ['#mobile','#desktop'])$(nav).innerHTML=[['lifts','chair','Lifts'],['map','map','Map'],['traffic','chart-column','Traffic'],['day','route','My day']].filter(([id])=>!webEdition||id==='lifts'||id==='map').map(([id,i,l])=>navButton(id,i,l,id===state.tab)).join('');
 $('#source').hidden=webEdition;
 $('#source').innerHTML=`${ico('calendar-days',16)} ${state.day===today()?'Today':labelDate(state.day).split(',')[0]} ${ico('chevron-down',13)}`;
 $('#record').innerHTML=webEdition?appStoreLink('rec appstore',small()?'Get the app':'Get the iPhone app'):isTracking()?btn('tab:day',mode==='paused'?'Paused':startsAt>Date.now()?'Starts at 9':'Recording','circle-dot','rec ongoing'):btn('record','Record','circle-dot','rec');
}
function trailInfo(r){
 let pts=r.path,d=0,ys=pts.map(p=>p[2]),max=Math.max(...ys),min=Math.min(...ys);
 let xy=pts.map((p,i)=>{if(i)d+=distance(p,pts[i-1]);return[d,p[2]]});
 let shape=xy.map(([u,v])=>(u/(d||1)*296).toFixed(1)+','+(3+(max-v)/(max-min||1)*56).toFixed(1)).join(' ');
 return `<div class="railhead"><div class="spread"><span class="back">${diff(r)}${grades[r.level]} · ${r.side}</span>${iconBtn('back','x','Close')}</div><h1>${esc(r.name)}</h1></div>
 <div class="pad"><div class="stats">${stat(miles(r.lengthM),'Distance','mi')}${stat(toFeet(r.verticalM),'Vertical','ft')}</div>
 <div class="profile"><svg viewBox="0 0 296 65" preserveAspectRatio="none" width="100%" height="64"><polygon fill="#e5edf2" points="0,65 ${shape} 296,65"/><polyline fill="none" stroke="#2a5067" stroke-width="2" points="${shape}"/></svg><div class="spread muted"><span>${toFeet(ys[0])} ft</span><span>${toFeet(ys.at(-1))} ft</span></div></div>
 ${webEdition?'':`<div class="line">${legacyTraffic()?'Unique skiers':privateTraffic()?'My passes':'Tracked passes'} · ${state.day===today()?'Today':labelDate(state.day)}<b>${numOrDash(atTime(r.id,-1))}</b></div>
 ${btn('trafficHere','Hourly traffic','chart-column','dark wide')}`}
 <p class="note">Community mapping. Check signs and patrol instructions for access.</p>${officialLink()}</div>`
}
function trafficHours(){
 const hours=new Set(Array.from({length:9},(_,j)=>j+8));
 for(const id of ['all',state.sel])if(id)
   for(const h of Object.keys(trafficCounts()[canonical(id)]?.hours||{}))hours.add(Number(h));
 if(state.hour>=0)hours.add(state.hour);
 return [...hours].sort((a,b)=>a-b)
}
// Every run you skied, including short ones the map has no room to label.
function skiedRuns(){
 const rows=mountain.trails.filter(t=>canonical(t.id)===t.id&&atTime(t.id)).sort((a,b)=>atTime(b.id)-atTime(a.id)||a.name.localeCompare(b.name));
 const other=atTime('unnamed'),passes=n=>n+(n===1?' pass':' passes');
 if(!rows.length&&!other)return '';
 return '<h3>Runs you skied</h3>'+rows.map(t=>`<button class="dayRow" data-act="pick:${t.id}">${ico('route',18)}<span><strong>${esc(t.name)}</strong><small>${passes(atTime(t.id))}</small></span>${ico('chevron-right',16)}</button>`).join('')+
  (other?`<button class="dayRow" data-act="areaMode">${ico('square-dashed',18)}<span><strong>Off the named runs</strong><small>${other} ${other===1?'descent':'descents'} · See Areas</small></span>${ico('chevron-right',16)}</button>`:'')
}
function trafficInfo(){
 const id=state.sel||'all',r=feat[id],area=id!=='all'&&!r,hr=state.hour,n=atTime(id),data=trafficCounts()[canonical(id)]?.hours||{},hi=Math.max(1,...Object.values(data));
 const mine=privateTraffic(),old=legacyTraffic(),hrs=trafficHours();
 const unit=old?(n===1?'unique skier':'unique skiers'):id==='all'?(n===1?'descent':'descents'):(n===1?'pass':'passes');
 const scope=mine?'My passes':'Community',canSwitch=!offline;
 const hour=h=>fmtHr(h%24);
 const hint=loadError&&!mine?esc(loadError):!n?(mine?'No recorded passes here for this period.':'No skier has shared a pass here for this period.'):old?'This earlier report only counted unique skiers.':'Repeat laps count separately. Times are local to Tahoe.';
 return `<div class="railhead trafficHead">
 <div class="spread"><h1>Traffic</h1>${btn('source',labelDate(state.day),'calendar-days','datePick')}</div>
 <div class="trafficModes"><div class="chips wide">${btn('runsMode','Runs','route',!state.cellMode?'pick':'')}${btn('areaMode','Areas','square-dashed',state.cellMode?'pick':'')}</div>
 ${btn('search','Find run','search','findRun')}</div></div>
 <div class="pad trafik">
 <div class="spread"><h2>${r?diff(r):''}${esc(r?r.name:area?'Selected area':'Whole mountain')}</h2>
 ${id==='all'?iconBtn('trafficHelp','info','How counts work'):btn('clear','Show all','x','showAll')}</div>
 <div class="subline">${area?'150 × 150 m · Tap another square':r?`${grades[r.level]} · ${r.side} · ${miles(r.lengthM)} mi`:state.cellMode?'Tap a square on the map':'Tap a run on the map or search by name'}</div>
 <div class="scopeRow"><div class="number" aria-live="polite"><b>${numOrDash(n)}</b><span>${unit}</span></div>
 ${canSwitch?btn('trafficScope',scope,'arrow-up-down','scopeSwitch'):`<small>${scope}</small>`}</div>
 <div class="timePick">${btn('hour:-1','All day','','subbtn '+(hr<0?'picked':''))}
 ${iconBtn('stepHour:-1','chevron-left','Previous hour')}<strong>${hr<0?'By hour':hour(hr)+' – '+hour(hr+1)}</strong>${iconBtn('stepHour:1','chevron-right','Next hour')}
 ${iconBtn('playhour',autoHour?'pause':'play',autoHour?'Pause':'Replay hours')}</div>
 <div class="bars">${hrs.map(h=>`<button data-act="hour:${h}" class="${h===hr?'cur':''}" aria-pressed="${h===hr}" aria-label="${hour(h)}, ${data[h]??'no report'}" title="${hour(h)} · ${numOrDash(data[h])}"><div><i style="height:${data[h]?Math.max(6,100*data[h]/hi):3}%"></i></div><span>${h%12||12}${h===hrs[0]||h===12?h<12?'a':'p':''}</span></button>`).join('')}</div>
 <p class="note">${hint}</p>
 ${mine&&id==='all'&&!state.cellMode?skiedRuns():''}
 ${mine&&state.track?btn('tab:day','Back to My day','chevron-left','secondary wide'):''}
 ${r?btn('trail:'+r.id,'Run details','mountain-snow','secondary wide'):''}
 ${id!=='all'?btn('trafficHelp','How counts work','info','bare'):''}
 </div>`
}
