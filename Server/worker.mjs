import {addResortData,refreshStatus} from "./schedule.mjs";
import { stamp, send, readBody, rollOver, readDay, contribute } from "./board.mjs";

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

async function dayKey(request, secret, date) {
  const authorization = request.headers.get("authorization") || "";
  const bearer = /^Bearer ([a-f0-9]{64})$/.exec(authorization);
  if (!bearer) return null;
  const list = configuredTokens(secret);
  if (!list) return null;
  const presented = encoder.encode(bearer[1]);
  let match = false;
  for (const token of list) {
    // Compare every equal-length candidate using the Workers crypto extension.
    if (crypto.subtle.timingSafeEqual(presented, encoder.encode(token))) match = true;
  }
  if (!match) return null;
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode("squaw-beta/"+date+"/"+bearer[1]));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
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

async function serve(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/board") return send({error:"Not found."},404);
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
  const key=await dayKey(request,env.BETA_TOKENS,day);
  if (!key) return send({error:"Enter a valid tester token."},401);
  if (Array.from(url.searchParams.keys()).some(name => name!=="date") ||
      url.searchParams.getAll("date").length>1) return send({error:"Unexpected query parameters."},400);
  const db=env.DB;
  if (!db) return send({error:"Community storage is unavailable."},503);
  await rollOver(db,day);
  if (request.method==="GET") return addResortData(await readDay(db,request,now,day,key),env,now,day);
  if (request.method==="DELETE") {
    await db.batch([
      db.prepare("DELETE FROM ski_waits WHERE day=? AND person=?").bind(day,key),
      db.prepare("DELETE FROM ski_visits WHERE day=? AND person=?").bind(day,key),
    ]);
    return send({ok:true,unlocked:false});
  }
  const body = await readBody(request);
  if (!body) return send({error:"Invalid report batch."},400);
  return contribute(db,body,key,now,day,hour);
}

export default {
  async scheduled(controller,env) {
    // Ignore late triggers rather than issuing requests outside their window.
    const now=Date.now();
    if (Math.floor(controller.scheduledTime/300000)!==Math.floor(now/300000)) return;
    await refreshStatus(env,now);
  },
  async fetch(request, env) {
    try {
      return cors(await serve(request,env));
    } catch {
      return cors(send({error:"The community board is temporarily unavailable."},503));
    }
  },
};
