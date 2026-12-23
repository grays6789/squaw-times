async function act(action){
 let [k,v]=action.split(':');
 if(webEdition&&(['record','start','import','history','trafficHere','alerts','pushToggle','group','chooseDate'].includes(k)||k==='tab'&&(v==='traffic'||v==='day')))return appPrompt();
 switch(k){
  case 'dismiss':return hideModal();
  case 'home':return go('lifts');
  case 'back':if(state.tab==='day'&&state.track&&!isTracking())return act(state.focus?'run:-1':'closeLog');if(state.tab==='traffic'&&state.sel)return act('clear');if(state.fromList&&state.tab==='map'){state.restoreList=state.listTop;return go('lifts')}return go('map');
  case 'expandLift':state.expanded=true;return render(true);
  case 'overview':state.mapMode='open';return go('map');
  case 'mapMode':hideModal();state.sel=null;state.open=false;state.expanded=false;state.fromList=false;state.mapMode=v;state.layers.labels=true;if(v!=='runs')state.layers.lifts=true;if(v!=='lifts'&&v!=='open')state.layers.trails=true;refreshInfo();return atlas.home();
  case 'refresh':if(!resortPending){syncResort(true);sync();refreshInfo()}return;
  case 'section':return toggleSection(v);
  case 'alerts':return alertsPanel();
  case 'pushToggle':return togglePush();
  case 'sources':return dataSources();
  case 'group':return groupModal();
  case 'guestGroup':return pairGroup(true);
  case 'pairGroup':return pairGroup();
  case 'joinCommunity':return joinCommunity(true);
  case 'disconnectGroup':return disconnectGroup();
  case 'tab':if(v==='traffic'&&state.tab==='map'&&state.sel?.startsWith('t-'))return act('trafficHere');return go(v);
  case 'source':stopHour();return openSource();
  case 'live':case 'chooseDate':{
    let d=k==='chooseDate'?$('#pickDate').value:today();if(!d||d>today()){let field=$('#pickDate');field.setCustomValidity('Choose today or a past date.');field.reportValidity();field.oninput=()=>field.setCustomValidity('');return}
    if(state.track?.preview){exitPreview();state.expanded=true}
    if(['open','hold'].includes(state.sort))state.sort='popular';source(d);hideModal();stopHour();state.hour=-1;
    if(k==='chooseDate')go('traffic');else render();return}
  case 'search':stopHour();return search();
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
  case 'sort':hideModal();state.sort=v;refreshInfo(true);if(v==='short'&&!getVisible().some(r=>reports(r.id)))toast('No recent waits to sort.');return;
  case 'myTraffic':{
    if(!state.track||state.track.preview)return;
    const date=SkiEngine.clock(state.track.start).date;source(date);
    state.myPasses=true;personalPasses=countsFromDevice().counts;
    go('traffic');if(v&&feat[v])selectFeature(v);return
  }
  case 'trafficScope':
    state.myPasses=!privateTraffic();
    if(state.myPasses)personalPasses=countsFromDevice().counts;
    return refreshInfo();
  case 'trafficHere':state.tab='traffic';state.cellMode=false;state.hour=-1;state.expanded=false;render(true);if(feat[state.sel])atlas.fit(feat[state.sel].path);return;
  case 'clear':state.sel=null;state.expanded=false;render(true);return atlas.home();
  case 'areaMode':case 'runsMode':state.cellMode=k==='areaMode';state.sel=null;return refreshInfo(true);
  case 'trail':stopHour();state.tab='map';return selectFeature(v);
  case 'hour':stopHour();state.hour=+v;return refreshInfo();
  case 'playhour':if(autoHour)stopHour();else{state.hour=trafficHours()[0];autoHour=setInterval(()=>{const next=trafficHours().find(h=>h>state.hour);if(next==null){stopHour();state.hour=-1}else state.hour=next;refreshInfo()},1350)}return refreshInfo();
  case 'stepHour':{
    stopHour();const hours=trafficHours(),i=hours.indexOf(state.hour);
    state.hour=hours[i<0?(+v>0?0:hours.length-1):(i+Number(v)+hours.length)%hours.length];return refreshInfo()
  }
  case 'trafficHelp':return popup('help','How passes work',`<p>Ski a run twice and it counts twice. Each descent counts once per named run and once per 150 m area it touches. Whole mountain counts the descent once.</p><p>We use the hour you first entered each place in Tahoe time. Stops and repeated GPS points on that descent add no passes.</p><p>This page opens on your own passes on a day you skied. Tap <b>My passes</b> to see the community. A run also counts when you ski the side of it, up to 90 m from its mapped line. Where runs merge or sit side by side, the descent counts for the one you followed, and a neighbor needs a real stretch of its own.</p><p>Community totals include every pass skiers have shared, even from one person. Older days needed three different skiers. Older reports labeled “unique skiers” have no lap data.</p>${btn('source','Change day','calendar-days','dark wide')}`);
  case 'about':return about();
  case 'privacy':return privacy();
  case 'replayIntro':if(typeof showWelcome==='function'){hideModal();showWelcome()}return;
  case 'contribute':return contributionPreview();
  case 'shareReport':return shareSummary();
  case 'withdraw':return popup('remove','Withdraw reports?',`<p>Remove all your contributions for today and stop sharing. Your private recordings stay on this device.</p>${btn('yesWithdraw','Withdraw reports','trash-2','dark wide')}`);
  case 'yesWithdraw':shareHits=shareWaits=false;setBackgroundSharing();queueShared=false;hideModal();try{if(pending)await pending;await sendApi('DELETE');await sync();toast('Today’s shared reports removed.')}catch(e){toast('Could not confirm deletion. '+e.message)}return;
  case 'record':stopHour();stopPlay();return launch();
  case 'start':return startGPS();
  case 'pause':return pauseGPS();
  case 'end':return popup('end','End this day?',`<p>Stop location tracking and save this recording privately on this device.</p>${btn('finish','End and save','check','dark wide')}${btn('dismiss','Keep recording','','secondary wide')}`);
  case 'finish':return finishGPS();
  case 'tryDay':return tryDay();
  case 'sampleDay':hideModal();if(isTracking())return toast('Finish your active day first.');if(!state.track?.preview){stopPlay();state.track=null;state.cursor=null;state.focus=null;sessionKey=null;go('day');tryDay()}return;
  case 'closeLog':exitPreview();stopPlay();state.track=null;state.cursor=null;state.focus=null;sessionKey=null;return go('day');
  case 'auto':return autoPanel();
  case 'autoOn':return setAuto(true);
  case 'autoOff':return setAuto(false);
  case 'autoSettings':return nativeApp.openSettings();
  case 'history':state.expanded=false;await viewTrack(v);$('#info').scrollTop=0;return;
  case 'dayMode':
    state.dayMode=['trails','lifts'].includes(v)?v:'all';
    if(isTracking()||(!state.focus&&state.cursor!=null))return refreshInfo(true);
    return act('run:-1');
  case 'run':state.expanded=false;runFocus(+v);$('#info').scrollTop=0;return;
  case 'play':return playDay();
  case 'import':hideModal();state.expanded=false;if(nativeApp)return nativeApp.importGPX();$('#importer').click();return;
  case 'export':return downloadGPX();
  case 'deleteDay':if(state.track?.preview)return;return popup('confirm','Delete from this device?',`<p>This removes the selected recording from My day. Shared reports are managed separately in Privacy.</p>${btn('delete:'+k,'Delete','trash-2','dark wide')}`);
  case 'delete':if(state.track?.preview)return;hideModal();if(v==='deleteDay'){ownRides={};stopPlay();if(sessionKey?.startsWith('record-'))nativeApp?.removeRecording?.(sessionKey.slice(7));await dbEntry('delete',sessionKey);write('days',read('days',[]).filter(d=>d.id!==sessionKey));state.track=null;state.focus=null;sessionKey=null;write('own',{});write('passLog',{});personalPasses={};sync()}return render(true);
  case 'fold':state.expanded=!state.expanded;render();return
 }
}
shell();
$('#ski').addEventListener('click',e=>{let a=e.target.closest('[data-act]');if(a){act(a.dataset.act).catch(err=>toast(err.message))}else if(e.target===$('#pop')){let r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY>r.bottom||e.clientY<r.top)hideModal()}});
$('#ski').addEventListener('input',e=>{
 const el=e.target;
 if(el.id==='query'){query=el.value;searchResults()}
 if(el.id==='position'){if(replayer){stopPlay();let b=$('[data-act="play"]');if(b)b.innerHTML=ico('play')+'Play'}state.cursor=Number(el.value);updatePlayback(state.track)}
});
$('#ski').addEventListener('change',async e=>{
 let el=e.target;
 if(el.id==='importer'&&el.files?.[0]){let f=el.files[0];el.value='';if(f.size>36000000)return toast('Choose a GPX file under 36 MB.');await importTrack(await f.text());$('#info').scrollTop=0}
 if(el.id.startsWith('layer-')){state.layers[el.id.slice(6)]=el.checked;write('layers',state.layers);refreshInfo()}
 if(el.id==='alertSwitch')write('activityAlerts',el.checked);
 if(el.id==='toggleWait'){
  shareWaits=el.checked;setBackgroundSharing();
  if(!shareWaits&&queueShared&&!offline){
   queueShared=false;
   if(pending)await pending;
   if(!shareWaits&&!offline)try{await sendApi('POST',{queue:null})}catch{toast('Last queue report expires in 90 seconds.')}
  }
 }
 if(el.id==='toggleHits'){shareHits=el.checked;setBackgroundSharing()}
 if(['autoWait','autoHits'].includes(el.id)&&autoStart?.enabled)saveAuto(true);
});
document.addEventListener('keydown',e=>{if(e.key==='/'&&!$('#pop').open){e.preventDefault();search()}if(e.key==='Enter'&&e.target.id==='query'&&$('#results').dataset.first)selectFeature($('#results').dataset.first);if(e.key==='Escape'&&!$('#pop').open&&state.tab!=='lifts')act('back')});
let handle=$('.handle');handle.onpointerdown=e=>{dragY=e.clientY;handle.setPointerCapture(e.pointerId)};handle.onpointerup=e=>{const offset=e.clientY-dragY;if(Math.abs(offset)>18){handle.onclick=ev=>ev.stopPropagation();setTimeout(()=>handle.onclick=null,200);if(offset>0&&!state.expanded)return go('map');state.expanded=offset<0;render()}};
restoreOperations();restorePlan();
render(true);atlas.start();initNative();initAlerts();initGroup();sync();scheduleOperations();
setInterval(()=>{if(!document.hidden){rollDate();if(state.day===today())sync()}},30000);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){clearTimeout(operationsWake);if(engine)saveRecord(false)}
 else{rollDate();scheduleOperations();render();sync()}
});
window.addEventListener('online',()=>{if(!document.hidden){if(resortFailed)resortStarted=0;sync()}});
window.addEventListener('resize',()=>{atlas.render()});
