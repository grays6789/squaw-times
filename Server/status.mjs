// Standalone status service. No skier database, uploads, group tokens or Apple credentials.
import {icecoast, icecoastSources, hasIcecoast, cleanIcecoast} from "./ice.mjs";
import {resortStatus,cleanResort,resortPlan,cleanPlan} from "./resort.mjs";

const headers = {"Access-Control-Allow-Origin":"*", "Cache-Control":"no-store"};
const reply=(rows={},status=200)=>Response.json({icecoast:[],resort:[],plan:null,...rows},{headers,status});

// Route every scheduled check to one durable cache. Reads can never trigger a
// provider request, including when a key is missing or the provider is down.
export class MountainStatus {
  constructor(ctx,env) {
    this.storage=ctx.storage;
    this.env=env;
  }
  async fetch(request) {
    const now=Date.now(), clock=globalThis.TahoeHours.windowAt(now);
    if (clock.evening && request.method==="POST") {
      // Look for the next day's posting every 15 minutes until midnight.
      const claimed=await this.storage.transaction(async tx=>{
        if ((await tx.get("planSlot"))>=clock.slot) return false;
        await tx.put("planSlot",clock.slot);
        return true;
      });
      const plan=claimed ? await resortPlan(now) : null;
      if (plan) await this.storage.put("plan",plan);
      return new Response(null,{status:204});
    }
    if (clock.evening || clock.overnight) return reply({plan:cleanPlan(await this.storage.get("plan"),now)});
    if (!clock.active) return reply();
    if (request.method==="POST") {
      const claimed=await this.storage.transaction(async tx=>{
        if ((await tx.get("lastSlot"))>=clock.slot) return false;
        await tx.put("lastSlot",clock.slot);
        return true;
      });
      // The two providers are independent. Either can fail without the other.
      if (claimed) await Promise.all([resortStatus(now).then(rows=>rows.length?this.storage.put("resort",rows):null),
        ...[...icecoastSources.keys()].map(async source=>{
        if (!hasIcecoast(this.env)) return;
        const updates=await icecoast(this.env,source,now);
        if (!updates.length) return;
        await this.storage.transaction(async tx=>{
          const prior=cleanIcecoast(await tx.get(source),source,now);
          const fresh=cleanIcecoast([...updates,...prior],source,now);
          await tx.put(source,fresh);
        });
      })]);
      return new Response(null,{status:204});
    }
    const rows=await this.storage.get([...icecoastSources.keys()]);
    const backup=[];
    for (const [source,items] of rows) backup.push(...cleanIcecoast(items,source,now));
    return reply({icecoast:backup,resort:cleanResort(await this.storage.get("resort"),now)});
  }
}
function cache(env) {
  return env.STATUS.get(env.STATUS.idFromName("tahoe"));
}
export default {
  async scheduled(event,env) {
    const clock=globalThis.TahoeHours.windowAt(Date.now());
    const slot=Math.floor(event.scheduledTime/300000);
    if ((clock.active || clock.evening && slot%3===0) && clock.slot===slot)
      await cache(env).fetch("https://internal/refresh",{method:"POST"});
  },
  async fetch(request,env) {
    const url=new URL(request.url);
    if (request.method!=="GET" || url.pathname!=="/api/status" || url.search) return reply({},404);
    const clock=globalThis.TahoeHours.windowAt(Date.now());
    if (!clock.active && !clock.evening && !clock.overnight) return reply();
    return cache(env).fetch("https://internal/status");
  }
};
