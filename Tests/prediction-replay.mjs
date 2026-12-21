// Offline only. Simulate a chair serving a variable rate of arrivals. A
// forecast sees no evidence newer than the instant the test skier joins.
import {predict} from '../Server/prediction.mjs';
import assert from 'node:assert/strict';
const mid=x=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)];
const quant=(x,p)=>[...x].sort((a,b)=>a-b)[Math.floor(x.length*p)];
const mean=x=>x.reduce((s,n)=>s+n,0)/x.length;
const start=1700000000000;
let seed=Number(process.argv[2]||31415);
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
function simulate(rate,demand,initial) {
  // 20 people per minute. Include a variable share of reporting users,
  // GPS errors, a few large outliers, missed heartbeats and a delay
  // before the lift ride is long enough to verify a completed wait.
  const share=.015+rand()*.067,history=[];
  let free=-40+initial;
  for(let t=-40;t<0;){
    const arrival=t< -demand ? 1:rate;
    t+=-Math.log(1-rand())/(20*arrival);
    if(t>=0)break;
    free=Math.max(free,t)+1/20;
    if(rand()>share)continue;
    const error=(rand()-.5)*.8+(rand()<.035?5:0);
    history.push({join:t,board:free,wait:Math.max(0,free-t+error)});
  }
  const truth=Math.max(0,free);
  const completed=[],queued=[];
  for(const [person,r] of history.entries()){
    if(r.board<=-.5-rand() && r.board> -15){
      completed.push({person,seconds:Math.round(r.wait*60),boarded:Math.round(start+60000*r.board)});
    }else if(r.board>0 && r.join< -1 && rand()>.14){
      queued.push({person,seconds:Math.round(-60*r.join),observed:start});
    }
  }
  if(completed.length<3)return;
  const age=Math.floor((start-Math.max(...completed.map(r=>r.boarded)))/60000);
  if(age>=5)return;
  const sorted=completed.map(x=>x.seconds).sort((a,b)=>a-b),k=sorted.length>>1;
  const minutes=Math.round((sorted[k]+sorted[(sorted.length-1)>>1])/120);
  const signal=queued.length>=3 ? {minutes:Math.floor(mid(queued.map(q=>q.seconds))/60),ttlMs:30000}:null;
  const pred=predict(completed,queued,start,{age,minutes,ttlMs:60000},signal);
  if(!pred && signal && signal.minutes>=minutes+3)return;
  return {old:Math.abs(minutes-truth),current:Math.abs((pred?.minutes??minutes)-truth),prediction:!!pred};
}
const results=[];
for(const [name,rate,duration] of [['steady',1,30],['growing',1.25,30],['shrinking',.76,30],['recent surge',1.85,5],['recent drop',.4,5]]){
 const trials=Array.from({length:1000},()=>simulate(rate,duration,9+rand()*8)).filter(Boolean);
 const old=trials.map(q=>q.old),fresh=trials.map(q=>q.current);
 const round=x=>Number(x.toFixed(2));
 results.push({name,shown:trials.length,predictions:trials.filter(q=>q.prediction).length,oldMAE:round(mean(old)),newMAE:round(mean(fresh)),oldP90:round(quant(old,.9)),newP90:round(quant(fresh,.9))});
}
console.table(results);
for(const row of results){
 assert(row.shown>750 && row.predictions>250);
 if(['growing','shrinking'].includes(row.name))assert(row.newMAE<row.oldMAE*.8);
 if(row.name==='steady')assert(row.newMAE<row.oldMAE+.45);
}

// Explicit entry-rate checks. Same boardings in all three cases.
const riders=Array.from({length:13},(_,person)=>({person,seconds:720,boarded:start-(13-person)*60000}));
const measurement={minutes:12,age:1,ttlMs:120000};
function change(recent,prior,extra={}){
 const lines=Array.from({length:recent+prior},(_,i)=>({person:i+100,observed:start,seconds:60*(i<recent?2:8)}));
 return predict(riders,lines,start,measurement,{minutes:4,ttlMs:13000,...extra});
}
assert.equal(change(5,5).minutes,12);
assert(change(14,5).minutes>12);
assert(change(14,5).ttlMs===13000);
assert(change(3,14).minutes<12);
assert.equal(change(14,2).minutes,12);
assert.equal(change(14,5,{stalled:true}),null);
assert.equal(change(5,5,{minutes:15}),null);
assert.equal(predict(riders,[],start,{...measurement,age:3}),null);
assert.equal(predict(riders.map(r=>({...r,boarded:start-30000})),[],start,measurement),null);
const outlier=riders.map((r,i)=>i===8?{...r,seconds:5400}:r);
assert.equal(predict(outlier,[],start,measurement).minutes,12);

import {score} from './field-score.mjs';
const field=score([
  {actualSeconds:600,kt:12,measured:7,external:15},
  {actualSeconds:600,kt:10,measured:8,external:null},
  {actualSeconds:900,kt:null,measured:null,external:15}
]);
assert.equal(field.predictions,2);
assert.equal(field.againstPalisades.kt.n,1);
assert.equal(field.againstPalisades.external.mae,5);
assert.equal(field.againstMeasured.kt.mae,1);
assert.equal(field.againstMeasured.measured.bias,-2.5);
assert.throws(()=>score([{actualSeconds:120,kt:2,measured:2,external:0}]));
