async function act(action){
 let [k,v]=action.split(':');
 switch(k){
  case 'dismiss':return hideModal();
  case 'home':return go('lifts');
  case 'back':if(state.fromList&&state.tab==='map'){state.restoreList=state.listTop;return go('lifts')}return go('map');
  case 'expandLift':state.expanded=true;return render(true);
  case 'overview':state.mapMode='open';return go('map');
  case 'mapMode':hideModal();state.sel=null;state.open=false;state.expanded=false;state.fromList=false;state.mapMode=v;state.layers.labels=true;if(v!=='runs')state.layers.lifts=true;if(v!=='lifts'&&v!=='open')state.layers.trails=true;refreshInfo();return atlas.home();
  case 'refresh':if(!resortPending){syncResort(true);sync();refreshInfo()}return;
  case 'section':return toggleSection(v);
  case 'runsReport':return runBrowser();
  case 'runFilter':return renderRuns(v==='open');
  case 'alerts':return alertsPanel();
  case 'alertDemo':return sampleAlert();
  case 'pushToggle':return togglePush();
  case 'sources':return dataSources();
  case 'note':return noteModal(v);
  case 'saveNote':case 'eraseNote':return setNote(v,k==='eraseNote');
  case 'group':return groupModal();
  case 'pairGroup':return pairGroup();
  case 'disconnectGroup':return disconnectGroup();
  case 'tab':if(v==='traffic'&&state.tab==='map'&&state.sel?.startsWith('t-'))return act('trafficHere');return go(v);
  case 'source':return openSource();
  case 'sample':case 'live':case 'chooseDate':{
    let d=k==='chooseDate'?$('#pickDate').value:today();if(!d||d>today()){let field=$('#pickDate');field.setCustomValidity('Choose today or a past date.');field.reportValidity();field.oninput=()=>field.setCustomValidity('');return}
    if(['open','hold'].includes(state.sort))state.sort='popular';source(k==='sample',d);hideModal();stopHour();state.hour=-1;
    if(k==='chooseDate')go('traffic');else if(state.tab==='day'&&sessionKey==='sample'&&k==='live')go('map');else render();return}
  case 'search':return search();
  case 'foldRuns':{
   const group=$('#group-'+v);group.hidden=!group.hidden;
   group.previousElementSibling.querySelector('.foldRuns').setAttribute('aria-expanded',String(!group.hidden));return
  }
  case 'filter':filter=v;return searchResults();
  case 'layers':return layers();
  case 'fit':return state.tab==='map'&&isLift(state.sel)?atlas.focus(feat[state.sel]):atlas.home();
  case 'locate':{
   if(state.fix&&inMap(state.fix))return atlas.center(state.fix);
   if(nativeApp)return isTracking()?toast('Waiting for a GPS fix inside the resort.'):launch();
   if(!navigator.geolocation)return toast('Location is not available in this browser.');
   return navigator.geolocation.getCurrentPosition(p=>{let a=[p.coords.longitude,p.coords.latitude];if(!inMap(a))return toast('You are outside this mountain map.');state.fix=a;atlas.center(a)},()=>toast('Allow location access to find yourself on the map.'),{timeout:10000,enableHighAccuracy:true})
  }
  case 'in':case 'out':return atlas.zoom(k==='in'?1.45:1/1.45);
  case 'pick':return selectFeature(v);
  case 'star':state.fav=state.fav.includes(v)?state.fav.filter(x=>x!==v):[...state.fav,v];write('fav',state.fav);return refreshInfo();
  case 'place':return popup('place','Palisades Tahoe',`<p>Choose which side to explore.</p>${['Palisades','Alpine'].map(s=>btn('side:'+s,s,'mountain-snow','secondary wide')).join('')}${officialLink()}${btn('about','About the map','info','bare')}`);
  case 'side':state.fromList=false;state.side=v;state.sel=null;hideModal();if(state.tab==='map'){state.open=false;state.expanded=false}render(true);return atlas.home();
  case 'filters':return popup('sort','Sort lifts',`${btn('sort:popular','Open lifts first','chair','secondary wide')}${btn('sort:az','Alphabetical','list','secondary wide')}${btn('sort:short','Shortest reported waits','clock-3','secondary wide')}${btn('sort:saved','Saved lifts','star','secondary wide')}<p>Sorting applies within each mountain section.</p>${btn('sources','Data sources','info','bare')}`);
  case 'listSide':state.side=v;hideModal();render(true);return atlas.home();
  case 'sort':hideModal();state.sort=v;refreshInfo(true);if(v==='short'&&!getVisible().some(r=>reports(r.id)))toast('No recent waits to sort. Try the sample day.');return;
  case 'myTraffic':{
    const date=SkiEngine.clock(state.track.start).date;source(sessionKey==='sample',date);
    state.myPasses=true;personalPasses=countsFromDevice(state.sample).counts;
    go('traffic');if(v&&feat[v])selectFeature(v);return
  }
  case 'trafficScope':
    state.myPasses=!state.myPasses;
    if(state.myPasses)personalPasses=countsFromDevice(state.sample).counts;
    return refreshInfo();
  case 'trafficHere':state.tab='traffic';state.cellMode=false;state.hour=-1;state.expanded=false;render(true);if(feat[state.sel])atlas.fit(feat[state.sel].path);return;
  case 'clear':state.sel=null;render(true);return atlas.home();
  case 'areaMode':case 'runsMode':state.cellMode=k==='areaMode';state.sel=null;return refreshInfo(true);
  case 'trail':stopHour();state.tab='map';return selectFeature(v);
  case 'hour':stopHour();state.hour=+v;return refreshInfo();
  case 'playhour':if(autoHour)stopHour();else{state.hour=8;autoHour=setInterval(()=>{if(state.hour===16){stopHour();state.hour=-1}else state.hour++;refreshInfo()},1350)}return refreshInfo();
  case 'trafficHelp':return popup('help','How passes work',`<p>Ski a run twice and it counts twice. Each descent counts once per named run and once per 150 m area it touches. Whole mountain counts the descent once.</p><p>We use the hour you first entered each place in Tahoe time. Stops and repeated GPS points on that descent add no passes.</p><p>Community totals need three different skiers per place and period. Hidden hours can make the daily total higher than the visible bars. Older reports labeled “unique skiers” have no lap data.</p>${btn('source','Change day','calendar-days','dark wide')}`);
  case 'about':return about();
  case 'privacy':return privacy();
  case 'contribute':return contributionPreview();
  case 'shareReport':return shareSummary();
  case 'withdraw':return popup('remove','Withdraw reports?',`<p>Remove all your contributions for today and stop sharing. Your private recordings stay on this device.</p>${btn('yesWithdraw','Withdraw reports','trash-2','dark wide')}`);
  case 'yesWithdraw':write('lineChoices',{});shareHits=shareWaits=false;setBackgroundSharing(false);queueShared=false;if(timer){timer.share=false;write('timer',timer)}hideModal();try{if(pending)await pending;await sendApi('DELETE');await sync();toast('Today’s shared reports removed.')}catch(e){toast('Could not confirm deletion. '+e.message)}return;
  case 'compare':return compare(v);
  case 'chooseLane':return chooseLane(+v);
  case 'tagWait':return tagWait(v);
  case 'timer':return timerModal(v);
  case 'begin':if(timer)return timerModal(timer.liftId);timer={practice:state.sample||state.day!==today(),start:Date.now(),liftId:v,lane:$('#lane').value,share:!!$('#manualShare')?.checked};write('timer',timer);hideModal();render();return toast('Timing the line. Tap the clock when you board.');
  case 'cancelTimer':timer=null;write('timer',null);hideModal();return render();
  case 'boarded':return boarded();
  case 'record':stopHour();stopPlay();return launch();
  case 'start':return startGPS();
  case 'pause':return pauseGPS();
  case 'end':return popup('end','End this day?',`<p>Stop location tracking and save this recording privately on this device.</p>${btn('finish','End and save','check','dark wide')}${btn('dismiss','Keep recording','','secondary wide')}`);
  case 'finish':return endGPS();
  case 'native':return nativeApp?.openRecorder();
  case 'closeLog':if(sessionKey==='sample'){state.myPasses=false;personalPasses={}}stopPlay();state.track=null;state.cursor=null;state.focus=null;sessionKey=null;return go('day');
  case 'sampleTrack':case 'history':state.expanded=false;await viewTrack(k==='sampleTrack'?'sample':v);$('#info').scrollTop=0;return;
  case 'run':state.expanded=false;runFocus(+v);$('#info').scrollTop=0;return;
  case 'play':return playDay();
  case 'import':hideModal();state.expanded=false;if(nativeApp)return nativeApp.importGPX();$('#importer').click();return;
  case 'export':return downloadGPX();
  case 'deleteDay':case 'clearManual':return popup('confirm','Delete from this device?',`<p>${k==='deleteDay'?'This removes the selected recording from My day.':'All manual timers will be cleared.'} Shared reports are managed separately in Privacy.</p>${btn('delete:'+k,'Delete','trash-2','dark wide')}`);
  case 'delete':hideModal();if(v==='deleteDay'){ownRides={};write('lineChoices',{});stopPlay();await dbEntry('delete',sessionKey);write('days',read('days',[]).filter(d=>d.id!==sessionKey));state.track=null;state.focus=null;sessionKey=null;write('own',{});write('passLog',{});personalPasses={};sync()}else write('manual',[]);return render(true);
  case 'fold':state.expanded=!state.expanded;render();return
 }
}
shell();
$('#ski').addEventListener('click',e=>{let a=e.target.closest('[data-act]');if(a){act(a.dataset.act).catch(err=>toast(err.message))}else if(e.target===$('#pop')){let r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY>r.bottom||e.clientY<r.top)hideModal()}});
$('#ski').addEventListener('input',e=>{
 const el=e.target;
 if(el.id==='reportQuery')renderRuns(!!$('#runChips [data-act="runFilter:open"].pick'));
 if(el.id==='query'){query=el.value;searchResults()}
 if(el.id==='position'){if(replayer){stopPlay();let b=$('[data-act="play"]');if(b)b.innerHTML=ico('play')+'Play'}state.cursor=Number(el.value);$('#readout').textContent=timeStr(state.track.points[state.cursor].t);atlas.refresh()}
 if(el.closest('#compares'))compareSum()
});
$('#ski').addEventListener('change',async e=>{
 let el=e.target;
 if(el.id==='importer'&&el.files?.[0]){let f=el.files[0];el.value='';if(f.size>36000000)return toast('Choose a GPX file under 36 MB.');await importTrack(await f.text());$('#info').scrollTop=0}
 if(el.id==='officialStatus')$('#estimate').disabled=el.value!=='open';
 if(el.id==='compareB')compare($('#compares').dataset.ids.split(',')[0],el.value);
 if(el.id.startsWith('layer-')){state.layers[el.id.slice(6)]=el.checked;write('layers',state.layers);refreshInfo()}
 if(el.id==='alertSwitch')write('activityAlerts',el.checked);
 if(el.id==='toggleWait'){
  shareWaits=el.checked;setBackgroundSharing(shareWaits);
  if(!shareWaits&&queueShared&&!offline){
   queueShared=false;
   if(pending)await pending;
   if(!shareWaits&&!offline)try{await sendApi('POST',{queue:null})}catch{toast('Last queue report expires in 90 seconds.')}
  }
 }
 if(el.id==='toggleHits')shareHits=el.checked;
});
document.addEventListener('keydown',e=>{if(e.key==='/'&&!$('#pop').open){e.preventDefault();search()}if(e.key==='Enter'&&e.target.id==='query'&&$('#results').dataset.first)selectFeature($('#results').dataset.first);if(e.key==='Escape'&&!$('#pop').open&&state.tab!=='lifts')act('back')});
let handle=$('.handle');handle.onpointerdown=e=>{dragY=e.clientY;handle.setPointerCapture(e.pointerId)};handle.onpointerup=e=>{const offset=e.clientY-dragY;if(Math.abs(offset)>18){handle.onclick=ev=>ev.stopPropagation();setTimeout(()=>handle.onclick=null,200);if(offset>0&&!state.expanded)return go('map');state.expanded=offset<0;render()}};
restoreOperations();
render(true);atlas.start();initNative();initAlerts();initGroup();sync();scheduleOperations();
setInterval(clockTick,1000);
setInterval(()=>{if(!document.hidden){rollDate();if(!state.sample&&state.day===today())sync()}},30000);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){clearTimeout(operationsWake);if(engine)saveRecord(false)}
 else{rollDate();scheduleOperations();if(!state.sample){render();sync()}}
});
window.addEventListener('online',()=>{if(!document.hidden&&!state.sample){if(resortFailed)resortStarted=0;sync()}});
window.addEventListener('resize',()=>{atlas.render()});
