'use strict';
// The iPhone tour is independent of the live board. Draw the map from
// bundled geometry so onboarding never needs network access or a GPS fix.
function tourMap(page){
 const waits=page===0;
 const [lon,lat,scale]=waits?[-120.2507,39.1887,.114]:[-120.2436,39.1886,.139];
 const dx=86200*scale,dy=111195*scale;
 const xy=([x,y])=>[195+(x-lon)*dx,148+(lat-y)*dy];
 const [left,top]=xy([-120.325,39.225]);
 function line(path,color,dash='',delay=0){
   const points=path.map(p=>xy(p).map(Math.round).join(',')).join(' ');
   // Solid lines draw themselves in. Dashed lift lines fade in instead.
   const draw=dash?`class="tourFade" style="animation-delay:${delay}s"`:`class="tourDraw" pathLength="1" style="animation-delay:${delay}s"`;
   return `<g stroke-linecap="round" stroke-linejoin="round" fill="none">
     <polyline points="${points}" stroke="white" stroke-width="8" ${draw}/>
     <polyline points="${points}" stroke="${color}" stroke-width="4.5" ${dash?`stroke-dasharray="${dash}" `:''}${draw}/>
     ${[path[0],path.at(-1)].map(p=>{const [x,y]=xy(p);return `<circle class="tourPop" style="animation-delay:${delay+.45}s" cx="${x}" cy="${y}" r="5.5" stroke="white" stroke-width="2.5" fill="${color}"/>`}).join('')}</g>`
 }
 function label(x,y,width,name,color,delay){
   return `<g transform="translate(${x} ${y})"><g class="tourPop" style="animation-delay:${delay}s" font-family="Body" font-weight="700" font-size="14" text-anchor="middle">
     <rect x="-2" y="-2" width="${width+4}" height="38" rx="10" fill="white"/>
     <rect width="${width}" height="34" rx="8" fill="${color}"/>
     <text x="${width/2}" y="22" fill="white">${name}</text></g></g>`
 }
 const kt=feat['l-kt-22'].path;
 const overlay=waits?
   line(feat['l-headwall-express'].path,'#165987','',.15)+line(kt,'#165987','',.35)+
   label(64,166,120,'Headwall · 4 min','#122b3d',.75)+label(222,92,104,'KT-22 · 9 min','#c2410c',.95):
   line(kt,'#165987','8 9',.1)+
   line([...feat['t-the-saddle'].path,...feat['t-mountain-run'].path.slice(42)],'#dc431d','',.3)+
   label(246,139,70,'KT-22','#165987',.8)+label(37,103,127,'Mountain Run','#ac3716',1);
 return `<svg viewBox="0 0 390 300" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">
   <image class="tourPan" href="${asset}terrain.jpg" x="${left}" y="${top}" width="${.115*dx}" height="${.099*dy}" preserveAspectRatio="none"/>
   ${overlay}</svg>${waits?`<div class="tourCard tourRise">
     <span class="tourLive"><i></i>Live</span>
     <b>KT-22</b><strong>9<small> min</small></strong>
     <em>GPS-timed by 5 skiers · 2 min ago</em></div>`:''}`
}
function tourLift(){
 // Echo the orange cable and cabin from the KT mark.
 const cabin=(x,y,k)=>`<g transform="translate(${x} ${y}) scale(${k})">
   <path d="M-21 7 21 -7M0 0V47" stroke="#122b3d" stroke-width="9" stroke-linecap="round"/>
   <rect x="-65" y="40" width="130" height="98" rx="20" fill="#ff7933"/>
   <path d="M-56 101V60Q-56 49-45 49H45Q56 49 56 60V101Z" fill="#122b3d"/>
   <path d="M-48 61Q-48 56-43 56H14L-25 94H-48Z" fill="#2a4b60"/>
   <text x="0" y="127" fill="#122b3d" text-anchor="middle" font-family="Brand" font-size="21">KT TIMES</text></g>`;
 return `<svg viewBox="0 0 390 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
   <image class="tourPan" href="${asset}terrain.jpg" width="1380" height="1533" x="-416" y="-431" preserveAspectRatio="none"/>
   <path class="tourDraw" pathLength="1" d="M-50 183 440 19" stroke="#122b3d" stroke-width="6"/>
   <g class="tourGlide">${cabin(86,137,.55)}</g><g class="tourGlide slow">${cabin(243,85,1.08)}</g></svg>`
}
function showWelcome(){
 if(document.getElementById('welcome'))return;
 const slides=[
   ['Real lift waits, timed by skiers.','Live waits in KT Times are measured by GPS from skiers who just rode that lift. Nobody types them in, and forecasts are clearly marked. A time only appears once at least three skiers agree in the last 15 minutes, so you see the line as it is right now.'],
   ['Know before you go.','See which lifts are open at Palisades and Alpine, with live waits on the map and forecasts when nobody is reporting. Then replay every lap in My day.'],
   ['Ski it. The line times itself.','Start GPS before your first chair. Your waits join the board automatically with no name attached, and help everyone find shorter lines. Your route stays on this iPhone.']
 ];
 const dialog=document.createElement('dialog');
 dialog.id='welcome';
 dialog.setAttribute('aria-labelledby','tourTitle');
 dialog.setAttribute('aria-describedby','tourBody');
 dialog.innerHTML=`<div class="tourFrame">
    <div class="tourBar"><div class="brand"><img alt="" src="${asset}logo.svg">KT<i>TIMES</i></div>
     <button type="button" data-tour="skip">Skip</button></div>
    <div class="tourArt" aria-hidden="true"></div>
    <div class="tourCopy">
     <div class="tourDots" aria-hidden="true">${slides.map(()=>'<i></i>').join('')}</div>
     <div class="tourText"></div>
    </div>
    <div class="tourActions"></div></div>`;
 document.body.append(dialog);
 const art=dialog.querySelector('.tourArt'),text=dialog.querySelector('.tourText'),actions=dialog.querySelector('.tourActions');
 let page=0,origin,direction=1;
 function draw(){
   const [title,copy]=slides[page],last=page===slides.length-1;
   dialog.style.setProperty('--from',direction*28+'px');
   // Keep the frame and dots in place so they can animate between slides.
   art.innerHTML=`<div class="tourScene">${last?tourLift():tourMap(page)}</div>`;
   text.innerHTML=`<h2 tabindex="-1" id="tourTitle" aria-label="Step ${page+1} of ${slides.length}. ${title}">${title}</h2><p id="tourBody">${copy}</p>`;
   dialog.querySelectorAll('.tourDots i').forEach((dot,i)=>dot.classList.toggle('active',i===page));
   dialog.querySelector('[data-tour=skip]').textContent=last?'Not now':'Skip';
   actions.innerHTML=`${page?`<button type="button" data-tour="back" aria-label="Previous slide">${ico('chevron-left',23)}</button>`:''}
     <button type="button" data-tour="${last?'record':'next'}">${last?ico('circle-dot',21)+'Start tracking':'Next'+ico('chevron-right',21)}</button>`;
   if(!dialog.open)dialog.showModal();
   dialog.scrollTop=0;
   dialog.querySelector('h2').focus({preventScroll:true})
 }
 function move(step){
   const next=page+step;
   if(next>=0&&next<slides.length){direction=step;page=next;draw()}
 }
 function finish(record){
   write('welcomed',true);
   dialog.classList.add('closing');
   const done=()=>{
     if(!dialog.isConnected)return;
     dialog.close();dialog.remove();
     if(record)launch();
     else document.querySelector('.sideSwitch [aria-pressed=true]')?.focus()
   };
   if(matchMedia('(prefers-reduced-motion: reduce)').matches)done();
   else setTimeout(done,260)
 }
 dialog.onclick=e=>{
   const action=e.target.closest('button')?.dataset.tour;
   if(action==='next'||action==='back')move(action==='next'?1:-1);
   if(action==='skip'||action==='record')finish(action==='record')
 };
 dialog.oncancel=e=>{e.preventDefault();finish(false)};
 dialog.onkeydown=e=>{
   e.stopPropagation();
   if(e.key==='ArrowRight'||e.key==='ArrowLeft')move(e.key==='ArrowRight'?1:-1)
 };
 dialog.onpointerdown=e=>{
   origin=e.isPrimary&&!e.target.closest('button')?[e.clientX,e.clientY]:null
 };
 dialog.onpointerup=e=>{
   if(!origin||!e.isPrimary)return;
   const x=e.clientX-origin[0],y=e.clientY-origin[1];
   origin=null;
   if(Math.abs(x)>50&&Math.abs(x)>1.5*Math.abs(y))move(x<0?1:-1)
 };
 dialog.onpointercancel=()=>{origin=null};
 draw()
}
