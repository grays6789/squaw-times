// Offline checks for automatic sign-up with Apple App Attest.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { timingSafeEqual, randomBytes, createHash } from "node:crypto";
import assert from "node:assert/strict";
import worker from "./worker.mjs";
import { verifyAttestation, fromBase64 } from "./attest.mjs";
import { verifier, joinsPerSourceDay } from "./join.mjs";

Object.defineProperty(globalThis.crypto.subtle,"timingSafeEqual",{value:timingSafeEqual});

// 1. Apple's published sample attestation verifies against the real root CA.
const sample={
  attestation:fromBase64(readFileSync(new URL("../Tests/fixtures/apple-app-attest-sample.b64",import.meta.url),"utf8").trim()),
  keyId:"bSrEhF8TIzIvWSPwvZ0i2+UOBre4ASH84rK15m6emNY=",
  clientDataHash:new TextEncoder().encode("test_server_challenge"), // Apple's sample uses the raw challenge
  appId:"0352187391.com.apple.example_app_attest",
  now:Date.UTC(2024,3,18,12),
};
assert.deepEqual(await verifyAttestation(sample),{keyId:sample.keyId,production:true});
for (const change of [{appId:"0352187391.com.example.other"},{now:Date.UTC(2026,0,1)},
  {clientDataHash:new Uint8Array(32)},{keyId:Buffer.alloc(32).toString("base64")},
  {attestation:sample.attestation.subarray(0,400)}])
  await assert.rejects(verifyAttestation({...sample,...change}));
const tampered=new Uint8Array(sample.attestation);tampered[300]^=1;
await assert.rejects(verifyAttestation({...sample,attestation:tampered}));

// 2. The Worker routes.
const sql=new DatabaseSync(":memory:");
const dir=new URL("./migrations/",import.meta.url);
for (const m of readdirSync(dir).filter(x=>x.endsWith(".sql")).sort()) sql.exec(readFileSync(new URL(m,dir),"utf8"));
const DB={
  prepare(statement){const q=sql.prepare(statement);let args=[];return {
    bind(...v){args=v;return this},async first(){return q.get(...args)},
    async all(){return {results:q.all(...args)}},async run(){return q.run(...args)}}},
  batch(steps){return Promise.all(steps.map(x=>x.run()))}
};
const invite=randomBytes(32).toString("hex");
const env={DB,BETA_TOKENS:JSON.stringify([invite]),APP_ATTEST_APP_ID:"ABCDE12345.design.tigertail.kttimes",PUBLIC_WAITS:"true"};
const keyOf=n=>createHash("sha256").update("key"+n).digest("base64");
let checked=null;
verifier.verify=async args=>{
  checked=args;
  if (args.attestation[0]!==1) throw Error("bad");
  return {keyId:args.keyId,production:true};
};
const call=async(path,init={},ip="198.51.100.7",config=env)=>{
  const res=await worker.fetch(new Request("https://worker.test"+path,{...init,headers:{"cf-connecting-ip":ip,...init.headers}}),config);
  return {status:res.status,body:await res.json()};
};
const challenge=async()=>{const r=await call("/api/join");assert.equal(r.status,200);assert.match(r.body.challenge,/^[a-f0-9]{64}$/);return r.body.challenge};
const signUp=(body,ip)=>call("/api/join",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)},ip);
const good=async(n,ip)=>signUp({challenge:await challenge(),keyId:keyOf(n),attestation:Buffer.from([1,2,3]).toString("base64")},ip);

assert.equal((await call("/api/join",{},undefined,{...env,APP_ATTEST_APP_ID:""})).status,503);
assert.equal((await call("/api/join",{headers:{origin:"null"}})).status,403);
const first=await good(1);
assert.equal(first.status,200);assert.match(first.body.token,/^[a-f0-9]{64}$/);
assert.equal(checked.appId,env.APP_ATTEST_APP_ID);
// The app hashes the challenge text, so the server checks the same value.
assert.equal(sql.prepare("SELECT count(*) n FROM ski_installs").get().n,1);
assert.equal(JSON.stringify(sql.prepare("SELECT * FROM ski_installs").get()).includes(first.body.token),false);
const reuse=await challenge();
assert.equal((await signUp({challenge:reuse,keyId:keyOf(2),attestation:"AQ=="})).status,200);
assert.equal((await signUp({challenge:reuse,keyId:keyOf(3),attestation:"AQ=="})).status,401,"challenge is single use");
assert.equal((await signUp({challenge:"0".repeat(64),keyId:keyOf(3),attestation:"AQ=="})).status,401);
assert.equal((await signUp({challenge:await challenge(),keyId:keyOf(3),attestation:"Ag=="})).status,401,"bad attestation");
assert.equal((await good(1)).status,409,"same key twice");
assert.equal((await signUp({challenge:await challenge(),keyId:"x",attestation:"AQ=="})).status,400);

// The install token reads and writes the board like an invitation, but cannot use alerts.
const auth=t=>({authorization:"Bearer "+t,origin:"null"});
assert.equal((await call("/api/board",{headers:auth(first.body.token)})).status,200);
assert.equal((await call("/api/board",{headers:auth(randomBytes(32).toString("hex"))})).status,401);
assert.equal((await call("/api/board",{headers:auth(invite)})).status,200);
const alerts=await call("/api/alerts",{method:"POST",headers:{...auth(first.body.token),"content-type":"application/json"},body:JSON.stringify({enabled:false})});
assert.equal(alerts.status,403);

// One network can only try a limited number of sign-ups per day.
for (let i=0;i<joinsPerSourceDay;i++) await good(100+i,"203.0.113.9");
assert.equal((await good(200,"203.0.113.9")).status,429);
assert.equal((await good(201,"203.0.113.10")).status,200);
console.log("Join checks passed: Apple sample attestation, tampering, challenge reuse, duplicate keys, install tokens, alerts limit and rate limit.");
