import {subscribe,notify,openingSnapshot} from "./push.mjs";
import {addResortData,refreshStatus} from "./schedule.mjs";
import {purgeActivity} from "./activity.mjs";
import { stamp, send, readBody, rollOver, readDay, contribute } from "./board.mjs";
import {join,isInstall} from "./join.mjs";

const encoder = new TextEncoder();
const isToken = token => typeof token === "string" && /^[a-f0-9]{64}$/.test(token);
const methods = new Set(["GET", "POST", "DELETE"]);

function configuredTokens(raw) {
  try {
    const values = JSON.parse(raw);
    if (Array.isArray(values) && values.length > 0 && values.length <= 64 &&
        values.every(isToken) && new Set(values).size === values.length) return values;
  } catch { /* Fail closed until the operator provisions valid tester credentials. */ }
  return null;
}

function invited(token, secret) {
  const list = configuredTokens(secret);
  if (!list) return false;
  const presented = encoder.encode(token);
  let match = false;
  for (const candidate of list) {
    // Compare every equal-length candidate using the Workers crypto extension.
    if (crypto.subtle.timingSafeEqual(presented, encoder.encode(candidate))) match = true;
  }
  return match;
}

// Invitations from BETA_TOKENS and tokens issued to verified app installs both work.
// The day key is derived the same way for both.
async function dayKey(request, env, date) {
  const authorization = request.headers.get("authorization") || "";
  const bearer = /^Bearer ([a-f0-9]{64})$/.exec(authorization);
  if (!bearer) return null;
  const group = invited(bearer[1], env.BETA_TOKENS);
  if (!group && !await isInstall(env.DB, bearer[1])) return null;
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode("squaw-beta/"+date+"/"+bearer[1]));
  return {group, key: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("")};
}

function cors(response) {
  const h = response.headers;
  h.set("Access-Control-Allow-Origin", "null");
  h.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  h.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  h.set("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers");
  h.set("Cache-Control", "private, no-store");
  return response;
}

async function serve(request, env, ctx) {
  const url = new URL(request.url);
  const alerts=url.pathname==="/api/alerts";
  const guest=url.pathname==="/api/waits" && env.PUBLIC_WAITS==="true";
  const joining=url.pathname==="/api/join";
  if (!alerts && !guest && !joining && url.pathname !== "/api/board") return send({error:"Not found."},404);
  if (url.protocol!=="https:" && !["localhost","127.0.0.1","[::1]"].includes(url.hostname)) {
    return send({error:"Use an HTTPS endpoint."},403);
  }
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== "null") return send({error:"Origin not permitted."},403);
  if (request.method==="OPTIONS") {
    const requested=request.headers.get("Access-Control-Request-Method") || "";
    const headers=request.headers.get("Access-Control-Request-Headers") || "";
    if (origin!=="null" || !methods.has(requested) || headers.split(",").some(h =>
      h.trim() && !["authorization","content-type"].includes(h.trim().toLowerCase())))
      return send({error:"Invalid preflight."},403);
    return new Response(null,{status:204,headers:{"Access-Control-Max-Age":"600"}});
  }
  if (!methods.has(request.method)) return send({error:"Method not allowed."},405);
  const now=Date.now(),{day,hour}=stamp(now);
  // Only the native app signs up. It sends no Origin header.
  if (joining) return origin===null ? join(request,env,now,day) : send({error:"Origin not permitted."},403);
  if (guest) {
    if (request.method!=="GET") return send({error:"Read only."},405);
    if (url.search || request.headers.has("authorization")) return send({error:"Use the public URL without credentials."},400);
    if (!env.DB) return send({error:"Community storage is unavailable."},503);
    // Read only aggregate wait information. Never query personal or trail history.
    return addResortData(await readDay(env.DB,request,now,day,null,true),env,now,day);
  }
  const member=await dayKey(request,env,day);
  if (!member) return send({error:"Enter a valid tester token."},401);
  const key=member.key;
  if ((alerts && url.search) || Array.from(url.searchParams.keys()).some(name => name!=="date") ||
      url.searchParams.getAll("date").length>1) return send({error:"Unexpected query parameters."},400);
  const db=env.DB;
  if (!db) return send({error:"Community storage is unavailable."},503);
  // Only the authenticated native app sends its APNs registration token.
  if (alerts && !member.group) return send({error:"Lift alerts are only for invited groups for now."},403);
  if (alerts) return subscribe(request,env,request.headers.get("authorization").slice(7),now);
  await Promise.all([rollOver(db,day),purgeActivity(db,day,now)]);
  if (request.method==="GET") return addResortData(await readDay(db,request,now,day,key),env,now,day);
  if (request.method==="DELETE") {
    await db.batch([
      db.prepare("DELETE FROM ski_activity WHERE day=? AND person=?").bind(day,key),
      db.prepare("DELETE FROM ski_waits WHERE day=? AND person=?").bind(day,key),
      db.prepare("DELETE FROM ski_visits WHERE day=? AND person=?").bind(day,key),
      db.prepare("DELETE FROM ski_passes WHERE day=? AND person=?").bind(day,key),
    ]);
    return send({ok:true,unlocked:true});
  }
  const body = await readBody(request);
  if (!body) return send({error:"Invalid report batch."},400);
  const result=await contribute(db,body,key,now,day,hour);
  if (result.ok && (body.ascents?.length || body.queue?.advancing===true) && env.APNS_PRIVATE_KEY) {
    // An unavailable alert service must not cause a recorded ascent to retry.
    const delivery=notify(env,day,now).catch(()=>{});
    if (ctx?.waitUntil) ctx.waitUntil(delivery);
    else await delivery;
  }
  return result;
}

export default {
  async scheduled(controller,env) {
    // Ignore late triggers rather than issuing requests outside their window.
    const now=Date.now();
    if (Math.floor(controller.scheduledTime/300000)!==Math.floor(now/300000)) return;
    if (env.DB) {
      const {day}=stamp(now);
      await Promise.all([purgeActivity(env.DB,day,now),rollOver(env.DB,day),
        env.DB.prepare("DELETE FROM ski_join_limits WHERE day<>?").bind(day).run(),
        env.DB.prepare("DELETE FROM ski_join_challenges WHERE expires<=?").bind(now).run()]);
    }
    const day=stamp(now).day;
    const before=env.DB&&env.APNS_PRIVATE_KEY?await openingSnapshot(env,day,now).catch(()=>null):null;
    await refreshStatus(env,now);
    await notify(env,day,now,before).catch(()=>{});
  },
  async fetch(request, env, ctx) {
    try {
      return cors(await serve(request,env,ctx));
    } catch {
      return cors(send({error:"The community board is temporarily unavailable."},503));
    }
  },
};
