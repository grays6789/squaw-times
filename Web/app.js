
function refreshInfo(reset=false){
 let el=$('#info');if(!el)return;
 let top=reset?0:el.scrollTop;
 const r=feat[state.sel],traffic=state.tab==='traffic';
 el.innerHTML=traffic?trafficInfo():state.tab==='day'?dayInfo():r?isLift(r.id)?liftInfo(r):trailInfo(r):liftList();
 el.scrollTop=state.restoreList||top;state.restoreList=0;
 $('#rail').className=[(state.open?'open':''),(state.expanded?'full':''),state.tab,(r?'detail':'')].join(' ');
 $('#rail footer').innerHTML=`${btn('about','Map info','info','bare')}${btn('privacy','Privacy','lock-keyhole','bare')}`;
 $('.regions').innerHTML=['Palisades','Alpine'].map(n=>btn('side:'+n,n,'',state.side===n?'active':'')).join('');
 $('.mapModes').innerHTML=state.tab==='map'&&!state.open?[['all','All'],['lifts','Lifts'],['runs','Runs'],['open','Open lifts']].map(([k,n])=>btn('mapMode:'+k,n,'',state.mapMode===k?'active':'')).join('')+(currentRuns()?iconBtn('runsReport','list','Run report','reportMap'):''):'';
 $('.legend').innerHTML=state.tab==='map'&&['lifts','open'].includes(state.mapMode)?'':traffic?`<span>Quiet</span><b class="spectrum"></b><span>Busy</span>`:state.tab==='day'&&state.track?`<span class="drawkey"></span> ${sessionKey==='sample'?'Sample route':'Your track'}`:Object.entries(grades).filter(([k])=>state.layers[k]&&state.layers.trails).map(([k,v])=>`<span>${diff({level:k})}${v}</span>`).join('');
 const noOpen=state.mapMode==='open'&&!getVisible().some(x=>canRide(reportFor(x.id)));
 $('#mapSources').innerHTML=state.tab!=='map'||state.open?'':noOpen?'No open lifts reported here':!state.sample&&getVisible().some(x=>reportFor(x.id)?.origin==='Snowy Roads')?sourceLinks('Snowy Roads')+(getVisible().some(x=>reports(x.id)?.forecast)?' · '+snowLink():''):'';
 $('#actions').innerHTML=traffic||r||state.tab==='day'&&state.track?iconBtn('back','x','Close selection','closemap'):'';
 $('#work').className=(state.open?'opened ':'')+state.tab+(r?' hasdetail':'');
 if(state.tab==='lifts'){let bar=$('.homeBar');if(bar)el.style.setProperty('--home-h',bar.offsetHeight+'px');if(timer)clockTick()}
 atlas.render()
}
function render(reset=false){header();refreshInfo(reset);clockTick()}
function stopHour(){clearInterval(autoHour);autoHour=null}
function go(tab){
 hideModal();stopHour();stopPlay();state.expanded=false;state.sel=null;state.cellMode=false;state.hour=-1;
 if(tab==='day'&&sessionKey==='sample'&&!state.sample){state.track=null;state.focus=null;state.cursor=null;sessionKey=null}state.fromList=false;state.tab=tab;if(tab==='lifts'&&!state.sample&&state.day!==today())source(false);state.open=tab!=='map';state.expanded=tab==='lifts'||(tab==='day'&&!state.track);
 
 render(true);if(tab==='day'&&state.track?.points.length)atlas.fit(state.track.points.map(p=>[p.lng,p.lat]));else if(tab!=='traffic')atlas.home()
}
function selectFeature(id,fit=true){
 hideModal();stopPlay();let f=feat[id];if(state.tab==='lifts'){state.listTop=$('#info').scrollTop;state.fromList=true}
 if(f&&state.tab!=='traffic'&&((state.mapMode==='open'&&(!isLift(id)||reportFor(id)?.status!=='open'))||(state.mapMode==='runs'&&isLift(id))||(state.mapMode==='lifts'&&!isLift(id))))state.mapMode='all';
 if(!f){state.tab='traffic';state.cellMode=true}
 else{state.side=f.side;if(state.tab!=='traffic'||isLift(id)){stopHour();state.tab='map'}state.cellMode=false}
 state.sel=id;state.open=true;state.expanded=false;render(true);
 if(!f){if(small()||fit)atlas.center(SkiEngine.center(id))}else if(fit||small())atlas.fit(f.path,.52)
}
function hideModal(){if($('#pop').open)$('#pop').close();dialogName=''}
function popup(name,title,content){
 let d=$('#pop');dialogName=name;
 d.innerHTML=`<div class="pophead spread"><h2>${title}</h2>${iconBtn('dismiss','x','Close')}</div><div class="popbody">${content}</div>`;
 if(!d.open)d.showModal();d.scrollTop=0
}
function search(){
 popup('search','Find on the mountain',`<label class="find">${ico('search')}<input type="search" id="query" autocomplete="off" placeholder="Search ${mountain.trails.length} runs and ${mountain.lifts.length} lift segments" aria-label="Search runs and lifts"></label><div class="chips" id="filters"></div><div id="results"></div>`);filter='all';query='';searchResults();$('#query').focus()
}
function searchResults(){
 const clean=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
 $('#filters').innerHTML=['all','runs','lifts'].map(k=>btn('filter:'+k,k[0].toUpperCase()+k.slice(1),'',filter===k?'pick':'')).join('');
 let rows=[...mountain.trails,...liftByTraffic].filter(f=>(filter==='all'||(filter==='lifts')===isLift(f.id))&&(clean(f.name+' '+f.side).includes(clean(query))||isLift(f.id)&&Object.keys(liftIDs).some(alias=>liftIDs[alias]===f.id&&alias.includes(clean(query)))));
 rows.sort((a,b)=>Number(clean(b.name).startsWith(clean(query)))-Number(clean(a.name).startsWith(clean(query)))||Number(b.side===state.side)-Number(a.side===state.side)||a.name.localeCompare(b.name));
 $('#results').innerHTML=rows.map(f=>`<button class="dayRow" data-act="pick:${f.id}">${isLift(f.id)?ico('chair'):diff(f)}<span><strong>${esc(liftName(f))}</strong><small>${f.side} · ${isLift(f.id)?'Lift':grades[f.level]} · ${miles(f.lengthM)} mi</small></span>${statusHtml(isLift(f.id)?reportFor(f.id):trailReport(f.id))}${ico('chevron-right',17)}</button>`).join('')||'<p>No matches. Try a shorter name.</p>'
}
const check=(key,label,on=false)=>`<label class="tick"><input type="checkbox" id="${key}" ${on?'checked':''}><span>${label}</span></label>`;
function about(){popup('about','Mountain guide',`<p>Squaw Times is an independent tracker for Palisades Tahoe and Alpine. The sample day uses simulated skier counts, wait times and GPS tracks.</p><h3>Map coverage</h3><p>${mountain.trails.length} named trail segments and ${mountain.lifts.length} lift segments, including carpets and both parts of the gondola. Community data may be incomplete. This map does not establish access. Follow signs, ropes and patrol directions.</p>${officialLink()}
 <h3>Map credits</h3><p><a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap contributors</a> via <a href="https://openskimap.org" target="_blank">OpenSkiMap</a> · ${mountain.snapshot}. Adapted geometry under <a href="${mountain.licenseUrl}" target="_blank">ODbL 1.0</a>. Terrain from <a href="https://www.usgs.gov/3d-elevation-program" target="_blank">USGS 3DEP</a>. Contours at 50 ft intervals.</p><a href="${asset}mountain.json" download="mountain.json">Download mountain data</a><p>Barlow Condensed, Inter and DM Mono · SIL Open Font License. Icons from Lucide.</p>${btn('privacy','Privacy and controls','lock-keyhole','secondary wide')}`)}
function openSource(){
 popup('source','Choose a ski day',`<button class="option" data-act="sample">${ico('play')}<span><b>Sample day</b><small>Simulated waits and traffic · Feb 14, 2026</small></span>${state.sample?ico('check'):''}</button>
 <button class="option" data-act="live">${ico('calendar-days')}<span><b>Today in Tahoe</b><small>${offline?'Your recorded visits on this device':'Only reports shared with your group'}</small></span>${!state.sample&&state.day===today()?ico('check'):''}</button>
 <h3>Past skier traffic</h3><label class="field">Date in Tahoe<input id="pickDate" type="date" max="${today()}" value="${state.day}"></label>${btn('chooseDate','View traffic','chart-column','dark wide')}
 <p>Counts include participating skiers only. ${offline?'This edition runs locally.':'The community board starts empty. At least three skiers must contribute before totals appear.'}</p>`)
}
function layers(){
 popup('layers','Map layers',Object.entries({terrain:'Shaded terrain',labels:'Names and wait markers',lifts:'Lift lines',trails:'Run lines',...grades}).map(([k,v])=>check('layer-'+k,(grades[k]?diff({level:k}):'')+v,state.layers[k])).join('')+`<p>In Traffic, colors show how many tracked skiers visited a run or area. Tap a bar to filter by hour.</p>${btn('dismiss','Done','','dark wide')}`)
}
function launch(){
 if(isTracking())return go('day');
 popup('record','Record a ski day',`<p>Use precise location for your runs, vertical, speed and lift waits. Your full route stays on this device.</p><div class="notice">${nativeApp?'Your iPhone can continue recording with the screen locked.':'Keep this page visible and your screen awake while recording. A locked phone can interrupt browser GPS.'}</div>
 ${nativeApp&&offline?btn('group','Join a ski group','key-round','secondary wide'):''}
 ${!offline?`<h3>Optional contributions</h3>${check('agreeWait','Share GPS waits and lift activity')}${check('agreeVisits','Share trail IDs and 150 m areas by hour')}<p>Share a lift ID, queue duration, timing, GPS quality, distance and elevation gain. Three independent rides can trigger an activity alert. Your route stays private. ${btn('privacy','Data and privacy','','link')}</p>`:''}
 ${btn('start','Start GPS','circle-dot','rec wide')}<div class="btnrow">${btn('import','Import GPX','upload')}${btn('sampleTrack','Try sample','play')}</div>${nativeApp?btn('native','Open iPhone recorder','watch','secondary wide'):''}`)
}
function privacy(){
 popup('privacy','Your location data',`<p>Full GPS routes and imported GPX files stay on this device. Only explicitly shared summaries leave it. Status and forecast checks contact Snowy Roads, Snowlist and, as a fallback, Liftie. They receive network information such as your IP address. We send them no GPS points or ski reports. Your map position is never shown to other skiers.</p>
 ${offline?'<p>Your recordings stay local. </p>':`<p>If you opt in, lift reports contain a lift, lane, duration, method, boarding time, queue progress, distance traveled along the lift, altitude gain and quality. A queued report expires after 90 seconds, a ride signal after four minutes. Traffic reports contain trail names or area IDs and the hour. Both use a daily account code to avoid duplicates. These observations may still describe your movement.</p><p>After the Tahoe day ends, the next board request converts visits into totals and removes the daily records. The board hides counts below three.</p>`}
 ${isTracking()&&!offline?`${check('toggleWait','Share GPS waits and lift activity for this session',shareWaits)}${check('toggleHits','Share visited areas for this session',shareHits)}<p>Turning sharing on includes earlier activity from this session.</p>`:''}
 ${nativeApp?btn('group',offline?'Connect a test group':'Manage test group','key-round','secondary wide'):''}
 ${!offline?btn('withdraw','Withdraw today’s shared reports','trash-2','secondary wide'):''}
 <p>${nativeApp?'iPhone recordings have two local copies. Delete both in the recorder archive and My day. ':''}You can delete a private recording by opening it in My day. GPX exports contain precise coordinates.</p>${btn('dismiss','Done','','dark wide')}`)
}
function compare(a,b){
 const l=feat[a],options=getVisible().filter(r=>r.id!==a&&r.type!=='magic_carpet').sort((u,v)=>distance(l.path[0],u.path[0])-distance(l.path[0],v.path[0]));
 b=b||options[0]?.id;const table=[l,feat[b]];
 const selector=(k,p)=>`<label class="field">${k}<select id="${p}">${options.map(f=>`<option value="${f.id}" ${f.id===b?'selected':''}>${esc(f.name)}</option>`).join('')}</select></label>`;
 popup('compare','Compare lifts',`<h3>${esc(liftName(l))}</h3>${selector('Compare with','compareB')}<p>Enter how long it takes you to get to each line on open terrain. Ride estimates use mapped length and an assumed speed of 4 m/s.</p>
 <div id="compares" data-ids="${a},${b}">${table.map((f,i)=>`<div class="line"><span>${esc(f.name)}<small>${reports(f.id)?.forecast?'Forecast':reports(f.id)?.resort?'Estimate':'Wait'} ${waitText(reports(f.id))} · Ride ~${Math.ceil(f.lengthM/240)} min</small></span><label class="travel"><input type="number" min="0" max="180" value="${state.sample?(i?3:1):''}" placeholder="0" aria-label="Minutes to ${esc(f.name)}"> min to line</label></div>`).join('')}</div><div id="totals" class="notice"></div><p>${state.sample?'Illustrative estimates only. ':''}Confirm access and terrain difficulty with the resort.</p>${officialLink()}`);compareSum()
}
function compareSum(){
 let ids=$('#compares').dataset.ids.split(','),inputs=$$('.travel input');const vals=ids.map((id,i)=>{let n=reports(id)?.minutes,v=inputs[i];return v.value!==''&&v.validity.valid&&n!=null?Number(v.value)+n+Math.ceil(feat[id].lengthM/240):null});
 $('#totals').textContent=vals.includes(null)?'Both approach times and fresh minute estimates are needed.':ids.map((k,i)=>`${nameOf(feat[k])} ~${vals[i]} min`).join('   /   ')
}
function timerModal(id){
 if(timer)id=timer.liftId;
 let l=feat[id];
 popup('timer','Lift timer',`<h3>${esc(l.name)}</h3>${timer?`<b class="clock">${dur(Math.floor((Date.now()-timer.start)/1000))}</b><p>Tap when you board. The timer keeps running if you close this window.</p>${btn('boarded','Boarded','check','dark wide')}${btn('cancelTimer','Cancel timer','','secondary wide')}`:`<label class="field">Line<select id="lane"><option value="regular">Regular</option><option value="single">Singles</option><option value="all">Other or unsure</option></select></label>
 <p>Start the timer when you join the line. Tap Boarded when you get on the lift.</p>${!offline&&!state.sample&&state.day===today()?check('manualShare','Share this timed wait to unlock minute estimates today'):'<p>This timer stays private. Open Today with a connected board to contribute.</p>'}${btn('begin:'+id,'In line','timer','dark wide')}`}`)
}
function clockTick(){
 let v=timer?dur(Math.max(0,Math.floor((Date.now()-timer.start)/1000))):'';
 let e=$('#lineClock');if(e)e.innerHTML=timer?btn('timer:'+timer.liftId,v,'timer','dark'):'';
 for(const el of document.querySelectorAll('.clock'))el.textContent=v
}
async function boarded(){
 if(!timer)return;let t=timer;timer=null;write('timer',null);hideModal();clockTick();
 let end=Date.now(),w={end,seconds:Math.max(0,Math.round((end-t.start)/1000)),liftId:t.liftId,lane:t.lane,method:'manual'};write('manual',[w,...read('manual',[])].slice(0,200));
 if(t.share&&!offline){try{await sendApi('POST',{waits:[w]});sync();toast('Wait shared. Minute estimates unlocked for today.')}catch(e){toast('Saved privately. '+e.message)}}
 else toast('Timed wait saved in My day.');
 refreshInfo()
}
