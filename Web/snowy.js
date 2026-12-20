'use strict';
// Stable resort identifiers used on the phone and by the scheduled Worker.
globalThis.Snowy=(()=>{
 const ids=Object.freeze({
  602:'l-headwall-express',
  603:'l-siberia-express',
  595:'l-wa-she-shu',
  610:'l-big-blue-express',
  605:'l-emigrant',
  588:'l-gold-coast-funitel',
  604:'l-gold-coast-express',
  587:'l-aerial-tram',
  607:'l-baileys-beach',
  606:'l-belmont',
  614:'l-broken-arrow',
  724:'l-high-camp-carpet',
  608:'l-mountain-meadow',
  615:'l-silverado',
  613:'l-granite-chief',
  611:'l-shirley-lake-express',
  612:'l-solitude',
  598:'l-tucker',
  593:'l-far-east-express',
  596:'l-first-venture',
  592:'l-red-dog-express',
  594:'l-resort-chair',
  849:'l-base-to-base-palisades',
  591:'l-exhibition',
  589:'l-kt-22',
  590:'l-olympic-lady',
  989:'l-alpine-bowl',
  991:'l-base-to-base-alpine',
  986:'l-sun-daddy',
  993:'l-kangaroo',
  996:'l-roundhouse',
  988:'l-summit-six',
  994:'l-yellow',
  998:'l-lakeview',
  995:'l-meadow',
  997:'l-scott',
  987:'l-subway',
  990:'l-treeline-cirque',
  999:'l-sherwood-express'
 });
 const endpoint='https://snowyroads.app/api/v2/resort?destination=palisades';
 const alpine=new Set(['Summit Peak','Scott/Lakeview Peak','Sherwood Bowl']);
 const statuses=new Map(Object.entries({
   open:'open',closed:'closed',windhold:'hold',hold:'hold',onhold:'hold',delayed:'delayed',
   delay:'delayed',expected:'scheduled',scheduled:'scheduled',windyconditions:'wind',
   opentomidstationonly:'partial',standby:'hold',weatherhold:'hold',openlimited:'partial'
 }));
 function report(payload,now=Date.now()){
   const r=payload?.resorts?.palisades, f=r?.lifts?.freshness;
   if(r?.destinationKey!=='palisades'||f?.state!=='live'||f.sourceStale!==false)return null;
   const time=Math.min(Date.parse(f.lastSuccessAt),Date.parse(r.mtnPowderFetchedAt));
   if(!Number.isFinite(time)||now-time>=900000||time>now+30000)return null;
   const areas=r?.mtnPowder?.MountainAreas;
   if(!Array.isArray(areas)||areas.length>50)return null;
   const items=[],runs=[],seen=new Set();
   for(const a of areas){
     if(!Array.isArray(a?.Lifts)||!Array.isArray(a?.Trails)||a.Lifts.length>100||a.Trails.length>500)continue;
     for(const l of a.Lifts){
       const id=Number.isSafeInteger(l?.Id)&&ids[l.Id];
       if(!id||typeof l.Status!=='string'||seen.has(id))continue;
       seen.add(id);
       const key=l.Status.toLowerCase().replace(/[^a-z]/g,'');
       // Zero also means "no measurement" in this feed. Never turn it into a walk-on.
       items.push({id,status:statuses.get(key)||'unknown',observedAt:time})
     }
     if(!a.Lifts.length||typeof a.Name!=='string')continue;
     const side=alpine.has(a.Name)?'Alpine':'Palisades';
     for(const trail of a.Trails){
       if(typeof trail?.Name!=='string'||trail.Name.length>96||!['Closed','Open'].includes(trail.Status))continue;
       runs.push({name:trail.Name,status:trail.Status.toLowerCase(),side})
     }
   }
   return items.length?{time,items,runs}:null
 }
 return Object.freeze({ids,endpoint,report});
})();
