(async function(){
window.resourcePath=new URL('.',document.currentScript.src).href;
const revision=location.protocol==='file:'?'':'?v=20261220-28';
for(const url of ['data','icons','engine','hours','board','icecoast','feeds','operations','activity','beta','map','record','panels','lifts',...(window.KTTimesWeb?[]:['day-preview']),'day','app',...(window.SquawNative?['welcome']:[]),'events']){
try{await new Promise((ok,fail)=>{const s=document.createElement('script');s.src=window.resourcePath+url+'.js'+revision;s.onload=ok;s.onerror=fail;document.body.appendChild(s)})}
catch{document.getElementById("ski").innerHTML='<div class="splash">Unable to load '+url+'. <button onclick="location.reload()">Reload</button></div>';break}
}
})();
