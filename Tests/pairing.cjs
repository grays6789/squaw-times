const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const eventbus=new EventTarget();
const token=require('node:crypto').randomBytes(32).toString('hex');
const server='group.test.workers.dev';
const dom={'#pop':new EventTarget,'#betaHost':{value:'https://'+server+'/'},'#betaToken':{value:token,isConnected:true},'#betaFeedback':{},'[data-act="pairGroup"]':{}};
const m=new Map;
let stored={},fetched=[];
const keyResponse=(host,token)=>queueMicrotask(()=>eventbus.dispatchEvent(new CustomEvent('squaw-token',{detail:{host,token}})))
const ctx={
 window:eventbus,AbortController,Response,Date,console,clearTimeout,setTimeout,assert,token,server,
 write(key,v){m.set(key,v);return true},read(key,fallback){return m.get(key)??fallback},
 esc:String,btn:()=>'',popup(d,t,h){ctx.dialogName=d;assert.equal(h.includes(token),false)},
 hideModal(){ctx.dialogName='';dom['#pop'].dispatchEvent(new Event('close'))},
 render(){},toast(t){assert.equal(t.includes(token),false)},source(){},dialogName:'',state:{sample:false,day:'2026-12-20'},
 $:i=>dom[i],today:()=>'2026-12-20',offline:true,timer:{share:true},shareWaits:true,shareHits:true,
 nativeApp:{saveBoardToken(h,t){stored[h]=t;keyResponse(h,t)},openBoardToken(h){keyResponse(h,stored[h]||'')},removeBoardToken(h){delete stored[h]}},
 mountain:{lifts:[{id:'l-kt22'}],trails:[{id:'t-1'}]},
 async fetch(url,opt){
  fetched.push([url,opt]);assert.equal(opt.headers.Authorization,'Bearer '+token);assert.equal(opt.redirect,'error');
  assert.equal(opt.credentials,'omit');assert.equal(url,'https://'+server+'/api/board?date=2026-12-20');
  if(opt.method!=='GET')return Response.json({ok:true,unlocked:true})
  return Response.json({date:'2026-12-20',unlocked:true,counts:{'t-1':{total:23,hours:{7:5,8:1,9:66,html:'<script>'}},'<a>':{total:10,hours:{}},all:{total:5,hours:{}},'66_40':{total:4,hours:{}}},lifts:{'l-kt22':{minutes:3,age:1,n:3,band:'0–4 min',malicious:'<script>',lanes:{single:{minutes:2,age:0,n:3,band:'<script>'}}}}})
 }
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(require('node:path').resolve(__dirname,'../Web/beta.js'),'utf8'),ctx);
const run=s=>vm.runInContext(s,ctx);
(async()=>{
 for(const h of ['http://'+server,'https://'+server+'/foo','test.'+server,'a.-test.workers.dev','https://user@'+server,'test.workers.dev',server+':443',server+'?foo','evil.net/'+server])assert.equal(ctx.betaHost(h),'');
 assert.equal(ctx.betaHost('https://'+server+'/api/board'),server);
 ctx.groupModal();
 await ctx.pairGroup();
 assert.equal(ctx.offline,false);
 assert.equal(run('beta.token'),token);
 assert.equal(JSON.stringify([...m]).includes(token),false);
 assert.equal(ctx.shareHits,false);assert.equal(ctx.shareWaits,false);assert.equal(ctx.timer.share,false)
 assert.equal(dom['#betaToken'].value,'');
 const board=await ctx.betaRequest(server,token,'GET');
 assert.equal(board.lifts['l-kt22'].minutes,3);
 assert.equal(JSON.stringify(board).includes('<'),false);
 assert.deepEqual(Object.keys(board.counts['t-1'].hours),['7']);
 await ctx.betaRequest(server,token,'POST',{hits:[{date:ctx.today(),hour:9,trailId:'t-1',lat:0,lon:0}],waits:[{method:'manual',seconds:6,end:Date.now(),liftId:'l-kt22',points:[]}]});
 const input=fetched.at(-1)[1].body
 assert.equal(input.includes('points'),false);assert.equal(input.includes('lat'),false);assert.equal(input.includes('lon'),false)
 assert.equal(ctx.betaCleanBoard({...board,passes:{'t-1':{total:132,hours:{8:100}}}},ctx.today()).passes['t-1'].hours[8],100);
 const recording='a'.repeat(32);
 await ctx.betaRequest(server,token,'POST',{recording,hits:[{date:ctx.today(),hour:9,trailId:'t-1',lap:Date.now(),passes:2,lat:0}]});
 assert.deepEqual(JSON.parse(fetched.at(-1)[1].body),{recording,hits:[{date:ctx.today(),hour:9,trailId:'t-1',passes:2}],waits:[]});
 run('beta.token="";beta.host="";offline=true;');await ctx.initGroup();
 assert.equal(ctx.offline,false);assert.equal(run('beta.token'),token);
 ctx.disconnectGroup();
 assert.equal(ctx.offline,true);assert.equal(run('beta.token'),'');assert.equal(stored[server],undefined)
 await assert.rejects(ctx.betaRequest(server,'bad','GET'));
 console.log('PASS group pairing, Keychain, strict host, response and outbound filters, disconnect, cold start')
})().catch(e=>{console.log(e.stack?.replaceAll(token,'[REDACTED]'));process.exitCode=1})
