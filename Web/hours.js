
'use strict';
// Tahoe wall clock. These are planning hours, not an operations report.
// Sources: Palisades Tahoe Hours of Operation, Mountain Report, Dec 11 2026 ops update.
globalThis.TahoeHours=(()=>{
 const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const upper=new Set([
   'aerial-tram','baileys-beach','belmont','big-blue-express','broken-arrow','emigrant','gold-coast-express','gold-coast-funitel',
   'granite-chief','headwall-express','high-camp-carpet','mountain-meadow','shirley-lake-express','siberia-express','silverado','solitude','wa-she-shu',
   'alpine-bowl','lakeview','scott','sherwood-express','summit-six'
 ]);
 const lower=new Set([
   'kt-22','olympic-lady','red-dog-express','resort-chair','exhibition','far-east-express','first-venture','base-to-base-palisades',
   'boone','murphy','snow-venture-carpet','tucker','wylee',
   'base-to-base-alpine','kangaroo','meadow','roundhouse','subway','sun-daddy','sun-kid','treeline-cirque','yellow'
 ]);
 const earlyClose=new Set(['emigrant','baileys-beach','broken-arrow','silverado','belmont','granite-chief','shirley-lake-express','solitude','high-camp-carpet']);
 const noHours=new Set(['boone','murphy','snow-venture-carpet','tucker','wylee','sun-kid','sun-daddy']);
 // Holiday periods are used only to err on the early side when refreshing.
 const holidays=[['2026-12-19','2027-01-03'],['2027-01-16','2027-01-18'],['2027-02-13','2027-02-21']];
 // Add spring schedules and seasonal closures as the resort announces them.
 const exceptions={};
 function windowAt(ms=Date.now()){
   const p={};for(const obj of fmt.formatToParts(ms))p[obj.type]=obj.value;
   const date=p.year+'-'+p.month+'-'+p.day,minute=(+p.hour%24)*60+(+p.minute);
   const weekday=new Date(date+'T12:00:00Z').getUTCDay();
   const early=weekday===6||weekday===0||holidays.some(([a,b])=>date>=a&&date<=b);
   const change=exceptions[date],season=change?.season??(date.slice(5)>='11-21'||date.slice(5)<='05-31');
   const open=change?.open??(early?510:540),close=change?.close??960;
   const active=season&&minute>=open-180&&minute<=close;
   // After closing the resort posts the next day's lifts. Overnight, that
   // posting is today's plan until the morning checks begin.
   const evening=season&&minute>close,overnight=season&&minute<open-180;
   const next=new Date(Date.parse(date+'T12:00:00Z')+86400000).toISOString().slice(0,10);
   return {date,minute,season,open,close,active,evening,overnight,next,slot:Math.floor(ms/300000)}
 }
 function zone(id){let key=id.slice(2);return upper.has(key)?'upper':lower.has(key)?'lower':null}
 function time(min,period=true){return `${Math.floor(min/60)%12||12}:${String(min%60).padStart(2,'0')}${period?(min<720?' AM':' PM'):''}`}
 function schedule(id,clock){
   const key=id.slice(2);
   if(noHours.has(key)||!zone(id))return '';
   const start=key.startsWith('base-to-base')?clock.open:key==='high-camp-carpet'?600:540;
   const end=Math.min(clock.close,earlyClose.has(key)?930:key==='mountain-meadow'?945:960);
   return time(start,false)+'–'+time(end,false)
 }
 return Object.freeze({windowAt,zone,schedule,time});
})();
