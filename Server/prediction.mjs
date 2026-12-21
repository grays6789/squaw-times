// Estimate the total wait of a skier entering now. Times below are minutes
// relative to the request, never wall-clock times from the skier's future.
const median = values => {
  const x = [...values].sort((a,b)=>a-b);
  return (x[(x.length-1)>>1]+x[x.length>>1])/2;
};
const clamp = (x,lo,hi) => Math.max(lo,Math.min(x,hi));

// Regress duration against JOIN time. Using boarding time instead causes
// long waits to appear to grow even when everyone joined at the same time.
// Use well-separated pairs and a robust intercept to resist GPS outliers.
function fit(points) {
  if(points.length<4) return null;
  const rates=[];
  for(const a of points) for(const b of points) {
    if(b.join-a.join>=2) rates.push((b.wait-a.wait)/(b.join-a.join));
  }
  if(rates.length<4) return null;
  const slope=median(rates);
  const mid=median(points.map(p=>p.join));
  const baseline=median(points.map(p=>p.wait-slope*(p.join-mid)));
  const residuals=points.map(p=>Math.abs(p.wait-baseline-slope*(p.join-mid)));
  const error=median(residuals);
  const good=points.filter((p,i)=>residuals[i]<=Math.max(1.5,2.5*error));
  if(error>2 || good.length<4 || good.length<points.length*.75) return null;
  const span=Math.max(...good.map(p=>p.join))-Math.min(...good.map(p=>p.join));
  const boardSpan=Math.max(...good.map(p=>p.board))-Math.min(...good.map(p=>p.board));
  if(span<4 || boardSpan<3 || Math.max(...good.map(p=>p.board))<=-3) return null;
  // Do not magnify noise, a single chairload, or an unlimited extrapolation
  // on a long queue. Discount poorly supported slopes towards a flat line.
  const support=Math.min(1,(good.length-1)/5,span/8);
  const rate=Math.abs(slope)*span<Math.max(1.7,4*error) ? 0 :
    clamp(slope,-.45,.65)*support*Math.max(0,1-error/3);
  const center=median(good.map(p=>p.wait-rate*(p.join-mid)));
  return {value:center+rate*Math.min(-mid,22),rate};
}

// Among people still waiting, compare equal entry windows entirely within
// the expected queue. Skip the first minute (GPS qualification lag) and
// avoid the front where quick boardings would bias the older count down.
// This measures a CHANGE in arrivals, not the number of people on the hill.
function arrivalShift(active, typical, points, rate) {
  const width=Math.min(5,Math.floor((typical-2)/2));
  if(width<2) return 0;
  let recent=0, prior=0;
  for(const age of active) {
    if(age>=1 && age<1+width) recent++;
    else if(age>=1+width && age<1+2*width) prior++;
  }
  // Check against independent throughput. Exclude one endpoint when
  // converting the time between first and last boardings to a rate.
  const boards=points.map(p=>p.board);
  const span=Math.max(...boards)-Math.min(...boards);
  if(span<5 || points.length<5 || Math.min(recent,prior)<3) return 0;
  const expected=(points.length-1)/span*width*(1+rate);
  const reference=(prior+2*expected)/3;
  const delta=recent-reference;
  if((recent-prior)*delta<=0 || Math.abs(delta)<1.45*Math.sqrt(reference+1)) return 0;
  return width*clamp(delta/(reference+3),-.65,1);
}

export function predict(rows, queued, now, measurement, signal) {
  if(!measurement || rows.length<4 || measurement.age>=3 || signal?.stalled) return null;
  const points=rows.map(r=>({wait:r.seconds/60,board:(r.boarded-now)/60000,
    join:(r.boarded-now)/60000-r.seconds/60}));
  const typical=median(points.map(p=>p.wait));
  const model=fit(points);
  if(!model) return null;
  // A repeat lap is valid for a completed measurement but cannot provide
  // a second independent vote for a change in arrivals on the same lift.
  const done=new Set(rows.map(r=>r.person));
  const active=queued.filter(q=>!done.has(q.person))
    .map(q=>((now-q.observed)/1000+q.seconds)/60);
  const shift=signal ? arrivalShift(active,typical,points,model.rate) : 0;
  const value=model.value+shift;
  const minutes=Math.round(clamp(value,Math.max(0,typical-9),Math.min(180,typical+12)));
  // A group that has already waited far beyond the model is evidence of
  // a regime change, not enough evidence to invent a time for a restart.
  if(signal && signal.minutes>=minutes+3) return null;
  const ttlMs=Math.min(60000,measurement.ttlMs,signal?.ttlMs??Infinity,
    Math.max(...rows.map(r=>r.boarded))+180000-now);
  return ttlMs>0 ? {minutes,ttlMs} : null;
}
