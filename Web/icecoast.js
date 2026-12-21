'use strict';
// A handful of upstream names differ from the map. Validate both the lift
// and its mountain, including when a filtered response omits the parent ID.
globalThis.IceLifts=(()=>{
 const normal=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
 const sides={
  "Palisades": [
    "l-aerial-tram",
    "l-baileys-beach",
    "l-base-to-base-palisades",
    "l-belmont",
    "l-big-blue-express",
    "l-boone",
    "l-broken-arrow",
    "l-emigrant",
    "l-exhibition",
    "l-far-east-express",
    "l-first-venture",
    "l-gold-coast-express",
    "l-gold-coast-funitel",
    "l-granite-chief",
    "l-headwall-express",
    "l-high-camp-carpet",
    "l-kt-22",
    "l-mountain-meadow",
    "l-murphy",
    "l-olympic-lady",
    "l-red-dog-express",
    "l-resort-chair",
    "l-shirley-lake-express",
    "l-siberia-express",
    "l-silverado",
    "l-snow-venture-carpet",
    "l-solitude",
    "l-tucker",
    "l-wa-she-shu",
    "l-wylee"
  ],
  "Alpine": [
    "l-alpine-bowl",
    "l-base-to-base-alpine",
    "l-kangaroo",
    "l-lakeview",
    "l-meadow",
    "l-roundhouse",
    "l-scott",
    "l-sherwood-express",
    "l-subway",
    "l-summit-six",
    "l-sun-daddy",
    "l-sun-kid",
    "l-treeline-cirque",
    "l-yellow"
  ]
};
 const sideOf=new Map();
 const liftIDs=Object.create(null);
 for(const [side,ids] of Object.entries(sides)){
   for(const id of ids){
     sideOf.set(id,side);
     liftIDs[normal(id.slice(2))]=id;
   }
 }
 Object.assign(liftIDs,{
  ahsoka:'l-tucker',ahsokacarpet:'l-tucker',bigcarpet:'l-sun-daddy',
  snoventurescarpet:'l-snow-venture-carpet',funitel:'l-gold-coast-funitel',kt22express:'l-kt-22',reddog:'l-red-dog-express',alpinebowlchair:'l-alpine-bowl',
  summitexpress:'l-summit-six',summitsixexpress:'l-summit-six',summit6:'l-summit-six',summit:'l-summit-six',
  basetobasegondolatoalpine:'l-base-to-base-palisades',basetobasegondolatopalisades:'l-base-to-base-alpine',
  fareast:'l-far-east-express',sherwood:'l-sherwood-express',goldcoast:'l-gold-coast-express',
  shirleylake:'l-shirley-lake-express',headwall:'l-headwall-express',siberia:'l-siberia-express',bigblue:'l-big-blue-express'
});
 const find=(name,side)=>{
   const id=liftIDs[normal(name)];
   return id&&sideOf.get(id)===side?id:null
 };
 return Object.freeze({ids:Object.freeze(liftIDs),find});
})();
