// Offline integration checks. All keys are ephemeral. Never contact Apple.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { generateKeyPairSync, randomBytes, verify, timingSafeEqual } from "node:crypto";
import assert from "node:assert/strict";
import worker from "./worker.mjs";
import { subscribe, notify, openingSnapshot } from "./push.mjs";

Object.defineProperty(globalThis.crypto.subtle,"timingSafeEqual",{value:timingSafeEqual});
const sql=new DatabaseSync(":memory:");
const dir=new URL("./migrations/",import.meta.url);
for (const migration of readdirSync(dir).filter(x=>x.endsWith(".sql")).sort())
  sql.exec(readFileSync(new URL(migration,dir),"utf8"));
const DB={
  prepare(statement) {
    const q=sql.prepare(statement);
    let args=[];
    return {
      bind(...values) {args=values; return this},
      async first() {return q.get(...args)},
      async all() {return {results:q.all(...args)}},
      async run() {return q.run(...args)}
    };
  },
  batch(steps) {return Promise.all(steps.map(x=>x.run()))}
};
const now=Date.parse("2026-12-20T20:10:00Z"),day="2026-12-20";
const tokens=Array.from({length:6},()=>randomBytes(32).toString("hex"));
const devices=Array.from({length:6},()=>randomBytes(32).toString("hex"));
const {publicKey,privateKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
const env={DB,BETA_TOKENS:JSON.stringify(tokens),APNS_KEY_ID:"ABCDEFGHIJ",APNS_TEAM_ID:"ABCDE12345",
  APNS_PRIVATE_KEY:privateKey.export({format:"pem",type:"pkcs8"}),APNS_TOPIC:"com.example.app",
  APNS_ENVIRONMENT:"sandbox",ICECOAST_API_KEY:"icecoast_sk_"+randomBytes(20).toString("hex")};
async function update(n,body,expected=200,config=env,time=now) {
  const request=new Request("https://worker.test/api/alerts",{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)
  });
  const res=await subscribe(request,config,tokens[n],time);
  assert.equal(res.status,expected);
  if (expected===200) assert.deepEqual(await res.json(),{ok:true,enabled:body.enabled});
}
const enable=n=>({enabled:true,device:devices[n]});
await update(0,{enabled:true,device:"bad"},400);
await update(0,{...enable(0),points:[1]},400);
await update(0,{...enable(0),device:"a".repeat(1500)},400);
await update(0,enable(0),503,{...env,APNS_PRIVATE_KEY:null});
await update(0,enable(0),503,{...env,APNS_PRIVATE_KEY:"-----BEGIN PRIVATE KEY-----\ninvalid"});
await update(0,enable(0),401,{...env,BETA_TOKENS:JSON.stringify(tokens.slice(1))});
await update(0,enable(0));
await update(0,enable(0));
await update(1,enable(1));
await update(1,{enabled:false},200,{BETA_TOKENS:env.BETA_TOKENS,DB});
await update(2,enable(2));
await update(3,enable(3));
await update(4,enable(4),200,env,now-31*86400000);
await update(5,enable(5));
env.BETA_TOKENS=JSON.stringify(tokens.slice(0,5));
const members=()=>sql.prepare("SELECT * FROM ski_push_members").all();
assert.equal(members().length,5);
assert.ok(members().every(row=>!tokens.includes(row.member)));
const sent=[];
globalThis.fetch=async (url,opts)=>{
  sent.push({url,...opts});
  if (url.endsWith(devices[2])) return new Response(null,{status:410});
  if (url.endsWith(devices[3])) return Response.json({reason:"BadDeviceToken"},{status:400});
  return new Response(null,{status:200});
};
const lift="l-wa-she-shu";
function ascents(n,time=now,kind="uphill") {
  sql.exec("DELETE FROM ski_activity");
  for (let i=0;i<n;i++) sql.prepare("INSERT INTO ski_activity(day,person,lift,kind,observed,seconds) VALUES(?,?,?,?,?,?)")
    .run(day,"p"+i,lift,kind,time-(i+1)*1000,0);
}
function report(status,at=now-60000,provider="icecoastOlympic") {
  sql.prepare("INSERT OR REPLACE INTO ski_status_feed(provider,attempted_slot,last_success,payload) VALUES(?,?,?,?)")
    .run(provider,1,at,JSON.stringify([{name:"Wa She Shu",side:"Palisades",status,observedAt:at}]));
}
const run=(time=now,config=env)=>notify(config,day,time);
ascents(3);
await run();                            // No source
for (const state of ["wind","unknown","open","partial"]) {
  report(state,now-60000); await run();
}
report("closed",now-60000);
report("open"); await run();             // Current status indicates open
sql.exec("DELETE FROM ski_status_feed");
report("closed",now-16*60000); await run(); // Expired source
report("hold",now-2000); await run();   // Only one observation after report
sql.exec("DELETE FROM ski_status_feed");
report("scheduled",now-60000);
ascents(2); await run();
ascents(3,now,"queued"); await run();
ascents(3,now-240000); await run();    // Expired observations
ascents(3);
await run(now,{...env,APNS_PRIVATE_KEY:null});
await run(now,{...env,APNS_ENVIRONMENT:"production"}); // Sandbox registrations isolated
assert.equal(sent.length,0);
assert.equal(members().length,3); // Revoked and expired subscriptions removed
const concurrent=await Promise.all([run(),run()]);
assert.deepEqual(concurrent.filter(Boolean),[{sent:1,removed:2,failed:0}]);
assert.equal(sent.length,3);
assert.equal(members().length,1);
const push=sent.find(s=>s.url.endsWith(devices[0]));
assert.equal(push.url,"https://api.sandbox.push.apple.com/3/device/"+devices[0]);
assert.equal(push.method,"POST");
assert.equal(push.redirect,"error");
assert.equal(push.headers["apns-push-type"],"alert");
assert.equal(push.headers["apns-topic"],env.APNS_TOPIC);
assert.equal(push.headers["apns-collapse-id"],lift);
assert.equal(+push.headers["apns-expiration"],now/1000+60);
assert.ok(!tokens.some(t=>JSON.stringify(sent).includes(t)));
const payload=JSON.parse(push.body);
assert.equal(payload.liftId,lift);
assert.match(payload.aps.alert.body,/^Wa She Shu likely open$/);
const [header,claims,sig]=push.headers.authorization.slice("bearer ".length).split(".");
const decode=value=>JSON.parse(Buffer.from(value,"base64url").toString());
assert.deepEqual(decode(header),{alg:"ES256",kid:env.APNS_KEY_ID});
assert.deepEqual(decode(claims),{iss:env.APNS_TEAM_ID,iat:now/1000});
assert.ok(verify("sha256",Buffer.from(header+"."+claims),{key:publicKey,dsaEncoding:"ieee-p1363"},Buffer.from(sig,"base64url")));
await run(now+30000);
assert.equal(sent.length,3);
const next=now+16*60000;
ascents(3,next);
report("closed",next-30000);
await run(next);
assert.equal(sent.length,4);
const later=next+16*60000;
report("closed",later-40000);
ascents(5,later,"queued");
sql.prepare("UPDATE ski_activity SET resumed=observed WHERE person!='p4'").run();
await run(later);assert.equal(sent.length,4);
sql.prepare("UPDATE ski_activity SET resumed=observed").run();
await run(later);assert.equal(sent.length,5);
const before=await openingSnapshot(env,day,later);
report("open",later);
await Promise.all([notify(env,day,later,before),notify(env,day,later,before)]);
assert.equal(sent.length,6);
assert.equal(JSON.parse(sent[5].body).aps.alert.body,"Wa She Shu has opened!");
await update(0,{enabled:false});
assert.equal(members().length,0);
// End-to-end route, including the same auth and waitUntil behavior as production.
sql.exec("DELETE FROM ski_activity; DELETE FROM ski_push_events; DELETE FROM ski_status_feed;");
sent.length=0;
const realNow=Date.now;
let time=now;
Date.now=()=>time;
async function post(path,n,body,status=200,extra={}) {
  const request=new Request("https://worker.example/api/"+path,{method:"POST",
    headers:{"Content-Type":"application/json",...(n==null?{}:{Authorization:"Bearer "+tokens[n]}),...extra},
    body:JSON.stringify(body)});
  const pending=[];
  const response=await worker.fetch(request,env,{waitUntil:promise=>pending.push(promise)});
  await Promise.all(pending);
  assert.equal(response.status,status);
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  return response.json();
}
await post("alerts",null,enable(0),401);
await post("alerts",0,enable(0),403,{Origin:"https://other.example"});
await post("alerts?date="+day,0,enable(0),400);
await post("alerts",0,{device:devices[0]},400);
assert.deepEqual(await post("alerts",0,enable(0)),{ok:true,enabled:true});
const summit="l-summit-six";
const feed=()=>sql.prepare("INSERT OR REPLACE INTO ski_status_feed(provider,attempted_slot,last_success,payload) VALUES('icecoastAlpine',1,?,?)")
  .run(time-120000,JSON.stringify([{name:"Summit Six",side:"Alpine",status:"hold",observedAt:time-120000}]));
const ride=()=>({ascents:[{liftId:summit,boardedAt:time-35000,observedAt:time-5000,
  riseM:24,progressM:111,durationSec:30,queueSec:120,quality:.9}]});
feed();
await post("board",1,ride());
await post("board",2,ride());
await post("board",2,ride()); // A retried request cannot count twice.
assert.equal(sent.length,0);
await post("board",3,ride());
assert.equal(sent.length,1);
assert.equal(JSON.parse(sent[0].body).liftId,summit);
assert.match(JSON.parse(sent[0].body).aps.alert.body,/^Summit likely open$/);
assert.ok(sent[0].url.endsWith(devices[0]));
await post("board",4,ride());
assert.equal(sent.length,1);
await post("alerts",0,{enabled:false});
time+=16*60000;
feed();
for (let n=1;n<=3;n++) await post("board",n,ride());
assert.equal(sent.length,1); // removed subscriber
assert.equal(members().length,0);
Date.now=realNow;
console.log("Mock APNs checks passed: Worker routes, consent, revocation, freshness, quorum, cooldown, signing, payload and invalid devices.");
