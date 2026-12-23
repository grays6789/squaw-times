
function refreshInfo(reset=false){
 let el=$('#info');if(!el)return;
 let top=reset?0:el.scrollTop;
 const r=feat[state.sel],traffic=state.tab==='traffic';
 el.innerHTML=traffic?trafficInfo():state.tab==='day'?dayInfo():r?isLift(r.id)?liftInfo(r):trailInfo(r):liftList();
 const selectedRun=el.querySelector('.lapRail [aria-pressed=true]');
 if(selectedRun){const rail=selectedRun.parentNode;rail.scrollLeft=selectedRun.offsetLeft+(selectedRun.offsetWidth-rail.clientWidth)/2}
 el.scrollTop=state.restoreList||top;state.restoreList=0;
 $('#rail').className=[(state.open?'open':''),(state.expanded?'full':''),state.tab,(r?'detail':'')].join(' ');
 $('#rail footer').innerHTML=`${btn('about','Map info','info','bare')}${btn('privacy','Privacy','lock-keyhole','bare')}`;
 $('.regions').innerHTML=['Palisades','Alpine'].map(n=>btn('side:'+n,n,'',state.side===n?'active':'')).join('');
 const mapping=state.tab==='map', focusLift=mapping&&isLift(state.sel);
 const anyOpen=getVisible().some(x=>canRide(reportFor(x.id))),anyDue=getVisible().some(x=>waitingToOpen(reportFor(x.id)));
 const noOpen=state.mapMode==='open'&&!anyOpen&&!anyDue;
 const viewName={open:anyOpen?'Open lifts':planMode()?(nextPlan?.date===today()?'Scheduled today':'Scheduled tomorrow'):'Scheduled today',lifts:'All lifts',runs:'Runs',all:'Lifts & runs'}[state.mapMode];
 $('.mapModes').innerHTML=mapping&&!state.open?
   btn('layers',noOpen?(planMode()?(planDay()===today()?'Today’s':'Tomorrow’s')+' lifts not posted yet':'No open lifts reported'):viewName,'layers','viewMode')+
   (noOpen?btn('mapMode:lifts','Show all','','dark'):btn('tab:lifts','List','list','dark')):'';
 $('.legend').innerHTML=mapping&&!state.open&&state.mapMode!=='runs'&&!noOpen?
   `<button data-act="sources" class="waitLegend" aria-label="Wait time colors and data sources"><b>MIN</b>${waitScale.map(([_,color,title])=>`<span><i style="background:${color}"></i>${title}</span>`).join('')}<span><i style="background:#607586"></i>—</span></button>`:
   traffic?`<span>Quiet</span><b class="spectrum"></b><span>Busy</span>`:state.tab==='day'&&state.track?dayLegend():mapping&&state.mapMode!=='runs'?'':Object.entries(grades).filter(([k])=>state.layers[k]&&state.layers.trails).map(([k,v])=>`<span>${diff({level:k})}${v}</span>`).join('');
 const mapAsOf=asOf(freshReport(getVisible().map(x=>({r:reportFor(x.id)}))));
 $('#mapSources').innerHTML=!mapping||state.open?'':getVisible().some(x=>reportFor(x.id))?sourceList(getVisible().map(x=>reportFor(x.id)))+(mapAsOf?' · '+mapAsOf:'')+(getVisible().some(x=>reports(x.id)?.forecast)?' · '+snowLink():''):'';
 $('.topicons').innerHTML=focusLift?iconBtn('star:'+r.id,'star',state.fav.includes(r.id)?'Unsave lift':'Save lift',state.fav.includes(r.id)?'starred':''):iconBtn('layers','layers','Map layers');
 $('.regions').hidden=!!focusLift;
 $('#mapBack').hidden=!focusLift;
 $('#search').hidden=!!focusLift;
 $('#actions').innerHTML=traffic||state.tab==='day'?'':r?iconBtn('back','x','Close selection','closemap'):'';
 $('#work').className=(state.open?'opened ':'')+state.tab+(r?' hasdetail':'')+(focusLift?' focused':'');
 if(state.tab==='lifts'){let bar=$('.homeBar');if(bar)el.style.setProperty('--home-h',bar.offsetHeight+'px')}
 scheduleExpiry();
 atlas.render()
}
// Invalidate the interface at a deadline even while the next poll is in flight.
let expiryTimeout;
function scheduleExpiry(){
 clearTimeout(expiryTimeout);
 if(state.day!==today()||!['lifts','map'].includes(state.tab))return;
 const now=Date.now();
 let next=Infinity;
 function include(t){if(t>now)next=Math.min(next,t)}
 for(const row of Object.values(board.lifts)){
   if(row.prediction)include(lastContact+row.prediction.ttlMs);
   if(row.n>=3)include(lastContact+Math.min(120000,(5-row.age)*60000,row.ttlMs??300000))
 }
 for(const item of Object.values(board.activity||{})){
   const q=item.queued;
   if(q)include(lastContact+Math.min(90000-q.age*1000,q.ttlMs??90000));
   if(item.restart)include(item.restart.since+60000);
   if(item.uphill)include(item.uphill.since+240000);
 }
 for(const t of recentOpenings.values())include(t+900000);
 for(const source of [remote,forecasts,board.resort||{}]){
   for(const item of Object.values(source))include(item.time+900000)
 }
 for(const w of Object.values(ownRides))include(w.end+900000);
 if(Number.isFinite(next))expiryTimeout=setTimeout(()=>{if(!document.hidden)refreshInfo()},next-now+10)
}
function render(reset=false){header();refreshInfo(reset)}
function stopHour(){clearInterval(autoHour);autoHour=null}
function go(tab){
 if(tab!=='day')exitPreview();
 if(webEdition&&(tab==='traffic'||tab==='day'))tab='lifts';
 hideModal();stopHour();stopPlay();state.expanded=false;state.sel=null;state.cellMode=false;state.hour=-1;
 if(tab==='day'&&!isTracking()){state.dayMode='all';state.focus=null;state.cursor=null}
 if(tab==='map'&&state.tab!=='map')state.mapMode='open';
 if(tab==='map'&&state.day!==today())source();
 if(tab==='traffic'&&!webEdition)personalPasses=countsFromDevice().counts;
 state.fromList=false;state.tab=tab;if(tab==='lifts'&&state.day!==today())source();state.open=tab!=='map';state.expanded=tab==='lifts'||(tab==='day'&&!state.track);
 
 render(true);if(tab==='day'&&state.track?.points.length)atlas.fit(state.track.points.map(p=>[p.lng,p.lat]));else atlas.home()
}
function selectFeature(id,fit=true){
 exitPreview();
 hideModal();stopPlay();let f=feat[id];if(state.tab==='lifts'){state.listTop=$('#info').scrollTop;state.fromList=true}
 if(f&&state.tab!=='traffic'&&!isLift(id)&&['lifts','open'].includes(state.mapMode))state.mapMode='runs';
 if(!f){state.tab='traffic';state.cellMode=true}
 else{state.side=f.side;if(state.tab!=='traffic'||isLift(id)){stopHour();state.tab='map'}state.cellMode=false}
 state.sel=id;state.open=true;state.expanded=false;render(true);
 if(!f){if(small()||fit)atlas.center(SkiEngine.center(id))}else if(state.tab==='map'&&isLift(id))atlas.focus(f);else if(fit||small())atlas.fit(f.path,.52)
}
function hideModal(){if($('#pop').open)$('#pop').close();dialogName=''}
function popup(name,title,content){
 let d=$('#pop');dialogName=name;
 d.innerHTML=`<div class="pophead spread"><h2>${title}</h2>${iconBtn('dismiss','x','Close')}</div><div class="popbody">${content}</div>`;
 if(!d.open)d.showModal();d.scrollTop=0
}
function search(){
 popup('search','Find on the mountain',`<label class="find">${ico('search')}<input type="search" id="query" autocomplete="off" placeholder="Search lifts and runs" aria-label="Search runs and lifts"></label><div class="chips" id="filters"></div><div id="results"></div>`);filter=state.tab==='traffic'?'runs':'all';query='';
 if(state.tab==='traffic'){
   $('#query').placeholder='Search runs by name or lift';
   $('#query').setAttribute('aria-label','Find a run');
   $('#filters').style.display='none'
 }
 searchResults();$('#query').focus()
}
// Browse by lift area. A primary grouping is a search aid, not a route or
// access claim. Some mapped names span multiple lines on the same mountain.
const liftAreas={
 'kt-22':'2nd-west-face 75-chute arnies dead-tree gs-bowl mcconkeys moseleys-aka-west-face nose rock-garden saddle-face the-saddle west-face-alternates fingers',
 'granite-chief':'american-river-traverse backside-exit bottleneck-gully carnells crooks-gulch high-voltage magoos main-backside paradise-alley the-attic',
 'shirley-lake-express':'arete atkinsons-3rd break-it-out corkscrew hills-2nd shirley-bowl tomlinsons-1st',
 'resort-chair':'aspen billabong controversy crystal-palace cut-off ego-alley knob-hill lone-pine mixing-bowl montezumas-revenge north-slope squaw-creek-traverse squealer strainer strainer-alternate twin-pine valley-view',
 emigrant:'backside eagle-pass emigrant-face emigrant-gully funnel monument-ridge',
 'gold-coast-express':'gold-coast gold-coast-face mystery',
 'siberia-express':'bills-boardwalk chimney extra-chute killys kitchen-wall main-chute national-chute racers ridge-run siberia-bowl siberia-lift-line yellow-trail',
 'headwall-express':'bullet classic cornice-bowl headwall-face hogsback horse-trails hourglass light-tower newport north-bowl sun-bowl the-slot',
 'broken-arrow':'burkharts land-bridge olympic-high spring-bowl summer-road sunnyside tower-16',
 'red-dog-express':'champs-elysees lake-view poulsens-gully upper-dog-leg lower-champs-elysees lower-dog-leg red-dog-face red-dog-glades red-dog-ridge',
 'far-east-express':'christmas-tree cushmans secret-garden far-east further-east',
 'olympic-lady':'east-face-gully heidis strawberry-fields tamaras toms-tumble water-fall-gully womens-downhill',
 belmont:'easy-slider larkspur',
 exhibition:'easy-street julias-gold schimmelpfennig-bowl',
 solitude:'freeway marillacs-5th rainbow-bowl reuters-6th standteiners-4th to-solitude',
 'aerial-tram':'home-run mountain-run',
 'baileys-beach':'baileys lupine packers shooting-star',
 'mountain-meadow':'monkey-flower mules-ear poppy',
 silverado:'oregon-trail trail-90',
 'first-venture':'pioneer start-me-up',
 'big-blue-express':'ramp-run riviera snow-flower',
 'wa-she-shu':'sunnyside-palisades',
 'alpine-bowl':'alpine-bowl alpine-bowl-alpine alpine-bowl-alpine-21bfa big-bend-bowl cb-chute high-yellow-gully howards-hollow howards-hollow-alpine keyhole lower-saddle palisades sp-bowl sun-bowl-alpine terrys-return',
 yellow:'banana-chute charity charity-red-green dance-floor ladies-slalom loop-road lower-rock-garden red-ridge ultraviolet upper-loop-road yellow-trail-alpine',
 'summit-six':'barn-road beaver-bowl bernies-bowl d5 d6 d7 d8 estelle-bowl idiots-delight lower-beaver lower-beaver-entrance peril-ridge south-beaver sunspot wolverine-alpine',
 scott:'bobbys-run chute-that-seldom-slides gentian-gully lower-40-face lower-40-gully-north lower-40-gully-south promised-land scott-chute scott-ridge skateboard-alley standard-run subway-cirque summer-road-alpine winter-road',
 roundhouse:'boomerang petes-peril rock-garden-alpine sympathy-face the-buttress the-face the-face-cliffs three-sisters waterfall werners-schuss wolverine',
 'treeline-cirque':'counterweight-gully east-creek expert-shortcut hidden-knolls our-father return-road weasel-run hot-wheels-gully upper-weasel-one',
 'sherwood-express':'east-gully maid-marian rays-rut reillys-run robin-hood sherwood-cliffs sherwood-face sherwood-run south-face west-gully',
 kangaroo:'east-runout gunners-knob kangaroo-main-run kangaroo-ridge nicks-run poma-rocks pond-slope west-runout',
 lakeview:'leisure-lane mountain-view outer-limits scottys-beam shooting-star-alpine twilight-zone',
 meadow:'meadow tiegel tiegel-chutes tiegel-terrain-park',
 subway:'subway'
};
const alphabetical=(a,b)=>a.localeCompare(b,'en',{numeric:true,sensitivity:'base'});
const directory=mountain.lifts.map(l=>{
 const runs=(liftAreas[l.id.slice(2)]||'').split(' ').map(id=>feat['t-'+id]).filter(Boolean)
   .sort((a,b)=>alphabetical(a.name,b.name)||b.lengthM-a.lengthM);
 return {l,runs}
}).sort((a,b)=>alphabetical(liftName(a.l),liftName(b.l)));
function findGroups(q,mode){
 const word=normal(q);
 return directory.flatMap(({l,runs})=>{
   const match=normal(liftName(l)+' '+l.side).includes(word)||Object.keys(liftIDs).some(k=>liftIDs[k]===l.id&&k.includes(word));
   const matches=mode==='lifts'?[]:runs.filter(t=>match||normal(t.name+' '+t.side).includes(word));
   return matches.length||mode!=='runs'&&match?[{l,runs:matches,match}]:[]
 })
}
function runRows(runs){
 const names=new Map();
 for(const t of runs){
   if(!names.has(t.name))names.set(t.name,[]);
   names.get(t.name).push(t)
 }
 return [...names.values()].map(parts=>{
   const t=parts[0],split=parts.length>1;
   const content=`<span class="trailSymbol">${diff(t)}</span><span class="trailName"><strong>${esc(t.name)}</strong><small>${grades[t.level]} · ${split?parts.length+' sections':miles(t.lengthM)+' mi'}</small></span>`;
   if(!split)return `<button class="runJump" data-act="pick:${t.id}">${content}${ico('chevron-right',15)}</button>`;
   return `<details class="runParts"><summary class="runJump">${content}${ico('chevron-down',16)}</summary>${parts.map((r,i)=>
     `<button class="runJump" data-act="pick:${r.id}"><span class="trailName">Section ${i+1} · ${miles(r.lengthM)} mi</span>${ico('chevron-right',15)}</button>`
   ).join('')}</details>`
 }).join('')
}
function searchResults(){
 $('#filters').innerHTML=['all','runs','lifts'].map(k=>btn('filter:'+k,k[0].toUpperCase()+k.slice(1),'',filter===k?'pick':'')).join('');
 const groups=findGroups(query,filter);
 const best=groups.find(g=>g.match&&filter!=='runs')?.l||groups[0]?.runs[0];
 $('#results').dataset.first=best?.id||'';
 $('#results').innerHTML=groups.map(({l,runs})=>{
   const title=esc(liftName(l)),count=new Set(runs.map(t=>t.name)).size;
   const subtitle=l.side+(count?' · '+count+(count===1?' run':' runs'):' · Lift');
   const header=`${ico('chair',20)}<span><strong>${title}</strong><small>${subtitle}</small></span>`;
   return `<section class="liftGroup"><div class="groupHeading">
    ${filter==='runs'?`<div class="liftJump">${header}</div>`:`<button class="liftJump" data-act="pick:${l.id}">${header}${statusHtml(reportFor(l.id))}${!count?ico('chevron-right',16):''}</button>`}
    ${count?`<button class="foldRuns" data-act="foldRuns:${l.id}" aria-expanded="true" aria-controls="group-${l.id}" aria-label="Toggle runs for ${title}">${ico('chevron-down',17)}</button>`:''}
   </div><div id="group-${l.id}">${runRows(runs)}</div></section>`
 }).join('')||'<p>No matches. Try a shorter name.</p>'
}
const check=(key,label,on=false)=>`<label class="tick"><input type="checkbox" id="${key}" ${on?'checked':''}><span>${label}</span></label>`;
function about(){popup('about','Mountain guide',`<p>KT Times is an independent tracker for Palisades Tahoe and Alpine.</p><h3>Map coverage</h3><p>${mountain.trails.length} named trail segments and ${mountain.lifts.length} lift segments, including carpets and both parts of the gondola. Community data may be incomplete. This map does not establish access. Follow signs, ropes and patrol directions.</p>${officialLink()}
 <h3>Map credits</h3><p><a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap contributors</a> via <a href="https://openskimap.org" target="_blank">OpenSkiMap</a> · ${mountain.snapshot}. Adapted geometry under <a href="${mountain.licenseUrl}" target="_blank">ODbL 1.0</a>. Terrain from <a href="https://www.usgs.gov/3d-elevation-program" target="_blank">USGS 3DEP</a>. Contours at 50 ft intervals.</p><a href="${asset}mountain.json" download="mountain.json">Download mountain data</a><p>Barlow Condensed, Inter and DM Mono · SIL Open Font License. Icons from Lucide.</p>${typeof showWelcome==='function'?btn('replayIntro','Replay intro','play','secondary wide'):''}${btn('privacy','Privacy and controls','lock-keyhole','secondary wide')}`)}
function openSource(){
 popup('source','Choose a ski day',`${webEdition?'':`<button class="option" data-act="sampleDay">${ico('play')}<span><b>Sample day</b><small>Simulated replay of 7 rides and runs · not real data</small></span>${state.track?.preview?ico('check'):''}</button>`}<button class="option" data-act="live">${ico('calendar-days')}<span><b>Today in Tahoe</b><small>${webEdition?'Current lift status and forecasts':offline?'Your recorded passes on this device':typeof publicWaitHost==='string'&&beta.host===betaHost(publicWaitHost)?'Waits and traffic shared by KT Times skiers':'Only reports shared with your group'}</small></span>${state.day===today()?ico('check'):''}</button>
 ${webEdition?'':`<h3>Past skier traffic</h3><label class="field">Date in Tahoe<input id="pickDate" type="date" max="${today()}" value="${state.day}"></label>${btn('chooseDate','View traffic','chart-column','dark wide')}
 <p>Counts include participating skiers only. ${offline?'This edition runs locally.':'The community board starts empty. A run appears as soon as one skier shares a pass.'}</p>`}`)
}
function layers(){
 if(state.tab==='day'&&state.track)return popup('layers','My day map',
  check('layer-dayTrails','Mountain trails',state.layers.dayTrails!==false)+
  check('layer-labels','Route names and lift landmarks',state.layers.labels)+
  check('layer-terrain','Shaded terrain',state.layers.terrain)+
  '<p>Gray lines show the mountain’s trails. Your descents are orange and your lift rides are dashed blue.</p>'+btn('dismiss','Done','','dark wide'));
 const choices=state.tab==='map'?`<div class="chips viewChips">${[['open','Open lifts'],['lifts','All lifts'],['runs','Runs'],['all','Both']].map(([key,title])=>btn('mapMode:'+key,title,'',key===state.mapMode?'pick':'')).join('')}</div>
 <p>Zoom in for nearby runs. Darker orange and red lines mean longer waits. A gray line has no current wait. A dashed line indicates a restriction. Tap a lift to see where its wait time comes from.</p>`:'';
 popup('layers','Map layers',choices+Object.entries({terrain:'Shaded terrain',labels:'Names and wait markers',lifts:'Lift lines',trails:'Run lines',...grades}).map(([k,v])=>check('layer-'+k,(grades[k]?diff({level:k}):'')+v,state.layers[k])).join('')+`<p>In Traffic, colors show how many passes were recorded on a run or area. Tap a bar to filter by hour.</p>${btn('dismiss','Done','','dark wide')}`)
}
function launch(){
 if(isTracking())return go('day');
 popup('record','Record a ski day',`${!offline?`<div class="shareCase"><strong>Your line time helps every skier.</strong><p>Live waits on KT Times come from skiers like you, timed by GPS while you stand in line. Without them, the app can only show forecasts. The more people share, the faster and more accurate the board gets, including for your next chair. Sharing is optional and needs no extra taps.</p></div>`:''}<p>Use precise location for your runs, vertical, speed and lift waits. Your full route stays on this device.</p><div class="notice">${nativeApp?'Your iPhone can continue recording with the screen locked. Recording begins at 9:00 AM, even if you tap Start earlier, and your day is saved at 4:30 PM.':'Keep this page visible and your screen awake while recording. A locked phone can interrupt browser GPS.'}</div>
 ${!offline?`<h3>Sharing</h3>${check('agreeWait','Share GPS waits and lift activity',true)}${check('agreeVisits','Share hourly pass counts for runs and 150 m areas',true)}<p><b>Tapping Start GPS shares these with the KT Times community board.</b> No name or account is attached. Uncheck either box to keep it on this iPhone. You can change this anytime in Privacy. A lift wait only appears once three skiers report it. <b>Pass counts show for any run, area and hour, even if you’re the only one who shared, so others may be able to tell it was you.</b> Shared waits contribute to public lift estimates and line warnings. We send the lift ID, queue duration, timing, possible stops, GPS quality, distance and elevation gain. Grouped movement can trigger a lift alert. Your route stays private. ${btn('privacy','Data and privacy','','link')}</p>`:''}
 ${btn('start','Start GPS','circle-dot','rec wide')}${nativeApp?.setAutoStart&&!autoStart?.enabled?btn('auto','Start automatically from now on','','secondary wide'):''}${btn('import','Import GPX','upload','secondary wide')}`)
}
function privacy(){
 popup('privacy','Your location data',`<p>${external('https://kttimes.app/privacy/','Privacy policy')} &nbsp; · &nbsp; ${external('https://kttimes.app/support/','Contact support')}</p>
 <p>You can view community waits without recording or sharing. Full GPS routes and imported GPX files stay on this device. Only explicitly shared summaries leave it. Status and forecast checks contact the KT Times server for resort and Icecoast reports and Snowlist for forecasts. They receive network information such as your IP address. We send them no GPS points or ski reports. Your map position is never shown to other skiers.</p>
 ${offline?'<p>Your recordings stay local. </p>':`<p>Aggregate waits and queue warnings can be public. If you opt in, lift reports contain a lift, duration, method, boarding time, queue progress and possible stops, distance traveled along the lift, altitude gain and quality. A queued report expires after 90 seconds, a ride signal after four minutes. Traffic reports include hourly pass counts, trail or area IDs and a random recording code. Both use a daily account code to avoid duplicates. These observations may still describe your movement.</p><p>After the Tahoe day ends, the next board request converts visits into totals and removes the daily records. Traffic counts appear in the app even when only one or two skiers have shared, so other skiers may be able to tell that a pass was yours. Lift waits need three different skiers.</p>`}
 ${isTracking()&&!offline?`${check('toggleWait','Share GPS waits and lift activity for this session',shareWaits)}${check('toggleHits','Share pass counts for this session',shareHits)}<p>Turning sharing on includes earlier activity from this session.</p>`:''}
 ${!offline?btn('withdraw','Withdraw today’s shared reports','trash-2','secondary wide'):''}
 <p>You can delete a private recording by opening it in My day. GPX exports contain precise coordinates.</p>${typeof showWelcome==='function'?btn('replayIntro','Replay intro','play','secondary wide'):''}${btn('dismiss','Done','','dark wide')}`)
}
