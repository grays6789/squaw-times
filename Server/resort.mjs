import {send} from './board.mjs';
// Optional licensed adapter. Do not forward visitor credentials or data upstream.
let cache;
export async function report(env,now){
  if(!env.PALISADES_REPORT_URL?.startsWith("https://"))return [];
  if(cache?.until>now)return cache.rows;
  let rows=[];
  try{
    const res=await fetch(env.PALISADES_REPORT_URL,{
      headers:{Accept:"application/json",...(env.PALISADES_REPORT_TOKEN?{Authorization:"Bearer "+env.PALISADES_REPORT_TOKEN}:{})},
      redirect:"error",signal:AbortSignal.timeout(4500)
    });
    if(res.ok&&Number(res.headers.get("content-length")||0)<400000){
      const body=await res.text();
      const data=body.length<400000?JSON.parse(body):null;
      if(Array.isArray(data?.lifts)){
        rows=data.lifts.slice(0,100).filter(r=>typeof r?.id==='string'&&/^l-[a-z0-9-]{1,64}$/.test(r.id)
          &&["open","closed","hold","delayed","scheduled"].includes(r.status)
          &&Number.isSafeInteger(r.observedAt)&&r.observedAt>now-900000&&r.observedAt<=now+30000)
          .map(({id,status,minutes,observedAt})=>({id,status,observedAt,
             minutes:status==="open"&&Number.isInteger(minutes)&&minutes>=0&&minutes<=180?minutes:null}));
      }
    }
  }catch{/* Keep the independent community board available. */}
  cache={until:now+60000,rows};
  return rows;
}
export async function addResortData(res,env,now,day){
 if(!res.ok||!env.PALISADES_REPORT_URL)return res;
 const data=await res.json();
 if(data.date===day)data.palisadesReport=await report(env,now);
 return send(data);
}
