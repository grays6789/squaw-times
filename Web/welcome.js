'use strict';
// The iPhone tour is independent of the live board. Draw the examples from
// bundled geometry so onboarding never needs network access or a GPS fix.
function tourMap(page){
 const replay=page===1;
 const [lon,lat,scale]=replay?[-120.2436,39.1886,.139]:[-120.2507,39.1887,.114];
 const dx=86200*scale,dy=111195*scale;
 const xy=([x,y])=>[195+(x-lon)*dx,148+(lat-y)*dy];
 const [left,top]=xy([-120.325,39.225]);
 function line(path,color,dash=''){
   const points=path.map(p=>xy(p).map(Math.round).join(',')).join(' ');
   return `<g stroke-linecap="round" stroke-linejoin="round" fill="none">
     <polyline points="${points}" stroke="white" stroke-width="8"/>
     <polyline points="${points}" stroke="${color}" stroke-width="4.5" stroke-dasharray="${dash||'none'}"/>
     ${[path[0],path.at(-1)].map(p=>{const [x,y]=xy(p);return `<circle cx="${x}" cy="${y}" r="5.5" stroke="white" stroke-width="2.5" fill="${color}"/>`}).join('')}</g>`
 }
 function label(x,y,width,name,color,minutes){
   const wait=minutes?57:0;
   return `<g transform="translate(${x} ${y})" font-family="Body" font-weight="700" font-size="14" text-anchor="middle">
     <rect x="-2" y="-2" width="${width+wait+4}" height="38" rx="10" fill="white"/>
     <rect width="${width+wait}" height="34" rx="8" fill="${color}"/>
     <text x="${width/2}" y="22" fill="white">${name}</text>
     ${minutes?`<rect x="${width}" width="${wait}" height="34" rx="7" fill="white"/><text x="${width+wait/2}" y="22" fill="${color}">${minutes} min</text>`:''}</g>`
 }
 const kt=feat['l-kt-22'].path;
 const overlay=replay?
   line(kt,'#165987','8 9')+
   line([...feat['t-the-saddle'].path,...feat['t-mountain-run'].path.slice(42)],'#dc431d')+
   label(246,139,70,'KT-22','#165987')+label(37,103,127,'Mountain Run','#ac3716'):
   line(feat['l-headwall-express'].path,'#cd411d')+line(kt,'#15604a')+
   label(53,166,92,'Headwall','#b82e12',15)+label(215,92,68,'KT-22','#126247',5);
 return `<svg viewBox="0 0 390 300" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">
   <image href="${asset}terrain.jpg" x="${left}" y="${top}" width="${.115*dx}" height="${.099*dy}" preserveAspectRatio="none"/>
   ${overlay}</svg><span class="tourSample">Sample ${replay?'lap':'waits'}</span>`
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
   <image href="${asset}terrain.jpg" width="1380" height="1533" x="-416" y="-431" preserveAspectRatio="none"/>
   <path d="M-50 183 440 19" stroke="#122b3d" stroke-width="6"/>
   ${cabin(86,137,.55)}${cabin(243,85,1.08)}</svg>`
}
function showWelcome(){
 const slides=[
   ['Pick your next lift.','See which lifts are open at Palisades and Alpine. Check estimated waits and live times measured by skiers.'],
   ['Replay every lap.','In My Day, follow the blue lines up and the orange lines down. Tap any run to see your speed, distance and vertical drop.'],
   ['Track with us.','Start before your first lift to time your waits automatically. You can share waits to help your group find shorter lines. Your route stays on this iPhone.']
 ];
 const dialog=document.createElement('dialog');
 dialog.id='welcome';
 dialog.setAttribute('aria-labelledby','tourTitle');
 dialog.setAttribute('aria-describedby','tourBody');
 document.body.append(dialog);
 let page=0,origin;
 function draw(){
   const [title,copy]=slides[page],last=page===slides.length-1;
   dialog.innerHTML=`<div class="tourFrame">
    <div class="tourBar"><div class="brand"><img alt="" src="${asset}logo.svg">KT<i>TIMES</i></div>
     <button type="button" data-tour="skip">${last?'Not now':'Skip'}</button></div>
    <div class="tourArt" aria-hidden="true">${last?tourLift():tourMap(page)}</div>
    <div class="tourCopy">
     <div class="tourDots" aria-hidden="true">${slides.map((_,i)=>`<i class="${i===page?'active':''}"></i>`).join('')}</div>
     <h2 tabindex="-1" id="tourTitle" aria-label="Step ${page+1} of ${slides.length}. ${title}">${title}</h2><p id="tourBody">${copy}</p>
    </div>
    <div class="tourActions">
     ${page?`<button type="button" data-tour="back" aria-label="Previous slide">${ico('chevron-left',23)}</button>`:''}
     <button type="button" data-tour="${last?'record':'next'}">${last?ico('circle-dot',21)+'Record a day':'Next'+ico('chevron-right',21)}</button>
    </div></div>`;
   if(!dialog.open)dialog.showModal();
   dialog.scrollTop=0;
   dialog.querySelector('h2').focus({preventScroll:true})
 }
 function move(step){
   const next=page+step;
   if(next>=0&&next<slides.length){page=next;draw()}
 }
 function finish(record){
   write('welcomed',true);
   dialog.close();dialog.remove();
   if(record)launch();
   else document.querySelector('.sideSwitch [aria-pressed=true]')?.focus()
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
