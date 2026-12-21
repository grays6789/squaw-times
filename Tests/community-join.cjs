// The app joins the public board by itself, remembers opting out, and stops on unsupported phones.
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const bus=new EventTarget();
const token='ab'.repeat(32);
function setup(answer){
 const m=new Map,calls=[];
 const ctx={
  window:bus,Date,console,clearTimeout,setTimeout,AbortController,Response,
  write(k,v){m.set(k,v);return true},read(k,f){return m.get(k)??f},
  esc:String,btn:(a)=>a,popup(){},hideModal(){},render(){},toast(t){ctx.toasts.push(t)},toasts:[],source(){},
  dialogName:'',state:{day:'2026-12-20'},$:()=>null,today:()=>'2026-12-20',offline:true,shareWaits:false,shareHits:false,
  mountain:{lifts:[{id:'l-kt22'}],trails:[{id:'t-1'}]},
  nativeApp:{
   joinCommunity(host){calls.push(host);queueMicrotask(()=>bus.dispatchEvent(new CustomEvent('squaw-join',{detail:{host,...answer()}})))},
   openBoardToken(){},saveBoardToken(){},removeBoardToken(h){calls.push('remove:'+h)},
  },
 };
 vm.createContext(ctx);
 vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../Web/beta.js'),'utf8'),ctx);
 return {ctx,m,calls,run:s=>vm.runInContext(s,ctx)};
}
(async()=>{
 // First launch joins automatically and saves the host.
 let t=setup(()=>({token,error:''}));
 const host=t.run('publicWaitHost');
 assert.ok(host.endsWith('.workers.dev'));
 await t.ctx.initGroup();
 assert.deepEqual(t.calls,[host]);
 assert.equal(t.run('beta.token'),token);assert.equal(t.ctx.offline,false);
 assert.equal(t.m.get('betaHost'),host);
 assert.equal(JSON.stringify([...t.m]).includes(token),false,'token stays out of preferences');
 // Leaving the community board turns off automatic joining.
 t.ctx.disconnectGroup();
 assert.equal(t.m.get('autoJoin'),'off');assert.equal(t.run('beta.token'),'');
 await t.ctx.initGroup();
 assert.equal(t.calls.filter(c=>c===host).length,1,'no rejoin after opting out');
 // Pressing Join brings it back.
 await t.ctx.joinCommunity(true);
 assert.equal(t.run('beta.token'),token);assert.equal(t.m.get('autoJoin'),'on');

 // A phone without App Attest stays view-only and stops asking.
 t=setup(()=>({token:'',error:'unsupported'}));
 await t.ctx.initGroup();
 assert.equal(t.run('beta.token'),'');assert.equal(t.ctx.offline,true);assert.equal(t.m.get('autoJoin'),'off');
 await t.ctx.initGroup();
 assert.equal(t.calls.length,1);

 // A temporary failure tries again next launch.
 t=setup(()=>({token:'',error:'unavailable'}));
 await t.ctx.initGroup();
 assert.equal(t.m.get('autoJoin'),undefined);
 await t.ctx.initGroup();
 assert.equal(t.calls.length,2);

 // Someone viewing a different server is left alone.
 t=setup(()=>({token,error:''}));
 t.m.set('guestHost','other.example.workers.dev');
 await t.ctx.initGroup();
 assert.equal(t.calls.length,0);
 console.log('PASS community join: automatic first join, opt-out, manual rejoin, unsupported phones, retries, other servers');
})().catch(e=>{console.log(e.stack);process.exitCode=1});
