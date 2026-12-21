/* Synthetic Test Track / 14 February 2026. Coordinates follow the bundled
   community map, with interpolated connections, stops and sensor variation.
   The points never carry observations or status for the real mountain. */
window.samplePoints = function samplePoints(mountain) {
  const lines = new Map([...mountain.lifts, ...mountain.trails].map(f => [f.id, f.path]));
  const lift = id => lines.get("l-" + id);
  const run = (id, i, j) => lines.get("t-" + id).slice(i, j);
  const X = 86205, Y = 111100;
  const offset = (p, x, y, z=0) => [p[0]+x/X,p[1]+y/Y,p[2]+z];
  const dist = (p,q) => Math.hypot(X*(q[0]-p[0]),Y*(q[1]-p[1]));
  const mix = (p,q,f) => p.map((v,i) => v + (q[i] - v) * f);
  const points = [], start = Date.parse("2026-02-14T09:00:00-08:00");
  let current, seconds = 0;
  function sample(next, dt, walking=false) {
    seconds += dt;
    const s = seconds;
    const drift = walking ? 0.24 : 0.72;
    const [lng,lat,alt] = offset(next,drift*Math.sin(s*.32),drift*Math.cos(s*.22),.85*Math.sin(s*.1));
    const speed = current && dt ? dist(current,next) / dt : 0;
    points.push({lng:+lng.toFixed(7),lat:+lat.toFixed(7),alt:+alt.toFixed(1),t:start+s*1000,
      speed:+speed.toFixed(2),accuracy:+(4.1+Math.sin(s*.017)).toFixed(1)});
    current = next;
  }
  function waitFor(base, minutes) {
    const from = current;
    const count = minutes*12;
    for (let k=1;k<=count;k++) {
      const f = k/count;
      const step = Math.min(1,(Math.floor(k/4)*4 + (k%4===3 ? 2 : 0))/count);
      sample(offset(mix(from,base,step),1.7*Math.sin(f*Math.PI*4),1.2*Math.sin(f*Math.PI*2)),5,true);
    }
  }
  function travel(path, pace, chair=false) {
    const track = [current,...path];
    let cursor = 1, length = 0;
    const d = track.map((p,i) => i ? (length += dist(track[i-1],p)) : 0);
    for (let traveled=0; traveled<length;) {
      const f = traveled/length, dt = 3;
      const v = chair ? pace : pace*(.94+.21*Math.sin(traveled/65)+.13*Math.sin(traveled/27));
      traveled = Math.min(length,traveled+dt*v);
      while(cursor<d.length-1 && d[cursor]<=traveled)cursor++;
      const a=track[cursor-1], b=track[cursor];
      const p=mix(a,b,(traveled-d[cursor-1])/(d[cursor]-d[cursor-1] || 1));
      if (!chair && traveled<length) {
        const swing = 2.2*Math.sin(traveled/12)*Math.min(1,f*10,(1-f)*10);
        sample(offset(p,swing,.67*swing),dt);
      } else sample(p,dt);
    }
  }
  // Lift, line (min), uphill speed, downhill speed (m/s), connected descent.
  const laps = [
    ["gold-coast-funitel",11,5.3,5.7,run("easy-slider",3)],
    ["siberia-express",6,4.1,8.6,run("siberia-bowl")],
    ["gold-coast-express",8,3.9,8.2,[...run("gold-coast-face"),...run("gold-coast",9,18),...run("easy-slider",1)]],
    ["big-blue-express",5,3.9,7.9,[...run("hills-2nd"),...run("marillacs-5th",6)]],
    ["granite-chief",7,2.5,7.1,[...run("american-river-traverse",0,9),...run("main-backside",1),...run("backside-exit",1)]],
    ["shirley-lake-express",4,4.1,8.8,[...run("baileys",8,14),...run("mules-ear"),...run("mountain-run")]],
    ["kt-22",14,4.2,7.9,[...run("the-saddle"),...run("mountain-run",42)]]
  ];
  const first = lift(laps[0][0])[0];
  sample(offset(first,4,39,-2),0);
  sample(offset(first,4,26,-2),5,true);
  laps.forEach(([id,delay,up,down,slope],index) => {
    const route=lift(id);
    waitFor(route[0],delay);
    travel(route,up,true);
    const summit = current;
    for (let k=0;k<6+2*index;k++)sample(summit,5,true);
    const descent=[...slope];
    if (index+1<laps.length) {
      const gate=lift(laps[index+1][0])[0];
      while(descent.length>1 && dist(descent.at(-1),gate)<29)descent.pop();
      const end=descent.at(-1);
      descent.push(mix(gate,end,25/dist(gate,end)));
    }
    travel(descent,down);
  });
  const plaza=current;
  for(let k=0;k<10;k++)sample(plaza,5,true);
  return points;
};
