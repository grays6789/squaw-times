
'use strict';
let timer=read('timer',null),toastId,autoHour,dialogName='',query='',filter='all',dragY;
const ink='#171f26',red='#ef4623';
function btn(a,title,icon='',cl='secondary'){return `<button type="button" class="${cl}" data-act="${a}">${icon?ico(icon,18):''}${title}</button>`}
const diff=r=>`<span class="grade ${r.level}" role="img" aria-label="${grades[r.level]}"></span>`;
const nameOf=r=>r.name.replace(' Express',''), isLift=id=>id?.startsWith('l-');
const officialLink=()=>`<a class="report" target="_blank" rel="noopener" href="https://www.palisadestahoe.com/mountain-information/mountain-report">${ico('mountain-snow',18)} Mountain report ${ico('external-link',15)}</a>`;
const numOrDash=n=>n==null?'—':num(n);
function stat(n,l,u=''){return `<div><b>${n}<i>${u}</i></b><span>${l}</span></div>`}
function shell(){
 $('#ski').innerHTML=`
 <header><button data-act="home" class="brand" aria-label="Squaw Times home"><img src="${asset}logo.svg" alt=""/>SQUAW<i>TIMES</i></button>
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
 <div id="lineClock"></div><div id="actions"></div>
 </section></div><nav id="mobile"></nav>
 <dialog id="pop"></dialog><input type="file" accept=".gpx,application/gpx+xml,text/xml,application/xml" id="importer" hidden><div id="toast" role="status"></div>`;
}
function toast(s){let t=$('#toast');clearTimeout(toastId);t.textContent=s;t.classList.add('show');toastId=setTimeout(()=>t.classList.remove('show'),4100)}
function navButton(id,i,label,yes){return `<button class="${yes?'selected':''}" data-act="tab:${id}" aria-pressed="${yes}">${ico(i,19)}<span>${label}</span></button>`}
function header(){
 for(const nav of ['#mobile','#desktop'])$(nav).innerHTML=[['lifts','chair','Lifts'],['map','map','Map'],['traffic','chart-column','Traffic'],['day','route','My day']].map(([id,i,l])=>navButton(id,i,l,id===state.tab)).join('');
 $('#source').innerHTML=`${ico('calendar-days',16)} ${state.sample?'Sample day':state.day===today()?'Today':labelDate(state.day).split(',')[0]} ${ico('chevron-down',13)}`;
 $('#record').innerHTML=isTracking()?btn('tab:day',mode==='paused'?'Paused':'Recording','circle-dot','rec ongoing'):btn('record','Record','circle-dot','rec');
}
function trailInfo(r){
 let pts=r.path,d=0,ys=pts.map(p=>p[2]),max=Math.max(...ys),min=Math.min(...ys);
 let xy=pts.map((p,i)=>{if(i)d+=distance(p,pts[i-1]);return[d,p[2]]});
 let shape=xy.map(([u,v])=>(u/(d||1)*296).toFixed(1)+','+(3+(max-v)/(max-min||1)*56).toFixed(1)).join(' ');
 return `<div class="railhead"><div class="spread"><span class="back">${diff(r)}${grades[r.level]} · ${r.side}</span>${iconBtn('back','x','Close')}</div><h1>${esc(r.name)}</h1>${trailReport(r.id)?`<div class="subline">${statusHtml(trailReport(r.id))} · ${sourceLinks(trailReport(r.id).origin)} · ${timeStr(trailReport(r.id).time)} PT</div>`:''}</div>
 <div class="pad"><div class="stats">${stat(miles(r.lengthM),'Distance','mi')}${stat(toFeet(r.verticalM),'Vertical','ft')}</div>
 <div class="profile"><svg viewBox="0 0 296 65" preserveAspectRatio="none" width="100%" height="64"><polygon fill="#e5edf2" points="0,65 ${shape} 296,65"/><polyline fill="none" stroke="#2a5067" stroke-width="2" points="${shape}"/></svg><div class="spread muted"><span>${toFeet(ys[0])} ft</span><span>${toFeet(ys.at(-1))} ft</span></div></div>
 <div class="line">${legacyTraffic()?'Unique skiers':privateTraffic()?'My passes':'Tracked passes'} · ${state.sample?'Sample':state.day===today()?'Today':labelDate(state.day)}<b>${numOrDash(atTime(r.id,-1))}</b></div>
 ${btn('trafficHere','Hourly traffic','chart-column','dark wide')}
 <p class="note">Community mapping. Check signs and patrol instructions for access.</p>${officialLink()}</div>`
}
function trafficInfo(){
 let id=state.sel||'all',r=feat[id],area=id!=='all'&&!r,hr=state.hour,n=atTime(id),data=trafficCounts()[canonical(id)]?.hours||{},hi=Math.max(1,...Object.values(data));
 const mine=privateTraffic(),old=legacyTraffic();
 const unit=old?(n===1?'unique skier':'unique skiers'):id==='all'?(n===1?'descent':'descents'):(n===1?'pass':'passes');
 const scope=mine?'My passes':state.sample?'Sample day':'Community';
 let hrs=Array.from({length:9},(_,j)=>j+8),extra=Object.keys(data).map(Number).filter(h=>!hrs.includes(h));if(extra.length)hrs=[...extra,...hrs].sort((a,b)=>a-b);
 return `<div class="railhead"><div class="spread"><h1>Traffic</h1>${iconBtn('trafficHelp','info','How counts work')}</div><div class="subline">${state.sample&&mine?'Sample day · ':''}${scope+' · '}${labelDate(state.sample?sampleDate:state.day)}</div>
 <div class="chips wide">${btn('runsMode','Runs','route',!state.cellMode?'pick':'')}${btn('areaMode','Areas','square-dashed',state.cellMode?'pick':'')}</div></div>
 <div class="pad trafik"><div class="spread"><h2>${r?diff(r):''}${esc(r?r.name:area?'Selected area':'Whole mountain')}</h2>${id==='all'?iconBtn('search','search','Find a run'):iconBtn('clear','x','Clear selection')}</div>
 <div class="subline">${area?'150 × 150 m · '+SkiEngine.center(id)[1].toFixed(4)+'° N, '+Math.abs(SkiEngine.center(id)[0]).toFixed(4)+'° W':r?`${grades[r.level]} · ${r.side} · ${miles(r.lengthM)} mi`:'Palisades and Alpine'}</div>
 <div class="scopeRow"><div class="number"><b>${numOrDash(n)}</b><span>${unit}<br>${hr<0?'All day':fmtHr(hr)+' – '+fmtHr(hr+1)}</span></div>
 ${(state.sample?typeof sessionKey!=='undefined'&&sessionKey==='sample':!offline)?btn('trafficScope',scope,'arrow-up-down','scopeSwitch'):`<small>${scope}</small>`}</div>
 <div class="spread">${btn('hour:-1','All day','','subbtn '+(hr<0?'picked':''))}${btn('playhour',autoHour?'Pause':'Replay hours',autoHour?'pause':'play','subbtn')}</div>
 <div class="bars">${hrs.map(h=>`<button data-act="hour:${h}" class="${h===hr?'cur':''}" aria-label="${fmtHr(h)}, ${data[h]??'no report'}" title="${fmtHr(h)} · ${numOrDash(data[h])}"><div><i style="height:${data[h]?Math.max(6,100*data[h]/hi):3}%"></i></div><span>${h%12||12}${h===8?'a':h===12?'p':''}</span></button>`).join('')}</div>
 <p class="note">${loadError&&!state.sample&&!mine?esc(loadError):!n?(mine?'No recorded passes here for this period.':'No published count. Community totals need three different skiers.'):old?'This earlier report only counted unique skiers.':`${state.cellMode?'Tap any 150 m square':'Tap a run or hold anywhere for an area'}. Repeat laps count separately.`}</p>
 ${r?btn('trail:'+r.id,'Run details','mountain-snow','secondary wide'):btn('search','Find a run','search','secondary wide')}
 <div class="line stamp">${state.sample?'Simulated counts':mine?'On this device':'Opted-in skiers only'}<span>Tahoe time</span></div>
 </div>`
}
