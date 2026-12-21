// Local, paired field evaluation. No coordinates, names or device IDs needed.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

const valid=n=>Number.isFinite(n)&&n>=0&&n<=180;
const fixed=n=>Number(n.toFixed(2));
function summary(rows,field) {
  if(!rows.length)return null;
  const errors=rows.map(r=>r[field]-r.actualSeconds/60);
  const average=x=>fixed(x.reduce((a,b)=>a+b)/x.length);
  const abs=errors.map(Math.abs).sort((a,b)=>a-b);
  return {n:rows.length,mae:average(abs),bias:average(errors),p90:fixed(abs[Math.ceil(abs.length*.9)-1])};
}

export function score(rows){
  if(!Array.isArray(rows)||!rows.length)throw Error('Provide at least one field observation');
  for(const [i,r] of rows.entries()){
    if(!Number.isFinite(r?.actualSeconds)||!valid(r.actualSeconds/60)||
       !['kt','measured','external'].every(k=>r[k]===null||valid(r[k])) ||
       (r.external!==null && (r.external===0 || r.external%5!==0)))
      throw Error('Invalid observation '+(i+1)+'. Use null for missing or non-numeric displays.');
  }
  const withKt=rows.filter(r=>r.kt!==null);
  const comparison=key=>{
    const paired=withKt.filter(r=>r[key]!==null);
    return {kt:summary(paired,'kt'),[key]:summary(paired,key)};
  };
  return {attempts:rows.length,predictions:withKt.length,kt:summary(withKt,'kt'),
    againstMeasured:comparison('measured'),againstPalisades:comparison('external')};
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  console.log(JSON.stringify(score(JSON.parse(readFileSync(process.argv[2]||0,'utf8'))),null,2));
}
