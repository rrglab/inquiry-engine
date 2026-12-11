import test from 'node:test';import assert from 'node:assert/strict';import {runInquiry,toSynapseHandoff,digest,makeModel} from './engine.mjs';
const fixture=async(stage,x)=>{
 if(stage==='discover')return {perspectives:['operator','mechanism','environment']};
 if(stage==='generate')return {ideas:[x.role+' A',x.role+' B',x.role+' C']};
 if(stage==='simulate')return {scenarios:[1,2].map(i=>({assumptions:['fixed condition'],change:'change '+i,consequence:'possible result '+i,ideaIds:[x.ideas[i].id]}))};
 if(stage==='falsify')return {challenges:x.simulations.slice(0,3).map(s=>({targetId:s.id,alternative:'alternative cause',discriminator:'controlled contrast'}))};
 if(stage==='experiment')return {tests:x.challenges.slice(0,2).map(c=>({challengeId:c.id,question:'Test '+c.id,measurement:'count',control:'baseline',expectedDifference:'change relative to control',falsifier:'no change'}))};throw Error(stage);
};
const opts={question:'What changes the result?',execute:fixture,modelId:'fixture',mode:'fixture'};
test('two domains complete with trace, explicit evidence boundaries and sealed handoff',async()=>{for(const question of ['How does a pump fail?','How does a library reduce losses?']){const r=await runInquiry({...opts,question});assert.equal(r.calls.length,10);assert.equal(r.rounds[0].ideas.length,12);assert.equal(r.rounds[0].simulations.length,6);assert.equal(r.validation,'NOT_PERFORMED');assert.ok(r.rounds[0].testPlans.every(t=>t.status==='PROPOSED_NOT_EXECUTED'));const h=toSynapseHandoff(r);const {payloadDigest,...p}=h;assert.equal(digest(p),payloadDigest);assert.equal(h.feedbackToSynapseAllowed,false);}});
test('feedback is labelled and does not carry verdicts',async()=>{let seen;const r=await runInquiry({...opts,cycles:2,observations:[{statement:'Observed count 2',source:'lab record',observedAt:'2026-12-03T00:00:00Z'}],execute:async(s,x)=>{if(s==='discover'&&x.cycle===2)seen=x.context;return fixture(s,x)}});assert.equal(r.calls.length,20);assert.ok(seen.some(c=>c.kind==='HYPOTHETICAL_CONSEQUENCE'));assert.ok(seen.some(c=>c.kind==='OPEN_QUESTION'));assert.equal(seen[0].status,'USER_SUPPLIED_UNVERIFIED');assert.ok(!JSON.stringify(seen).includes('recommendation'));});
test('budget and malformed output fail closed',async()=>{await assert.rejects(runInquiry({...opts,maxCalls:2}),/budget/);await assert.rejects(runInquiry({...opts,execute:async()=>({perspectives:['a','b','c'],score:1})}),/fields/);await assert.rejects(runInquiry({...opts,execute:async(s,x)=>s==='simulate'?{scenarios:[1,2].map(i=>({assumptions:['a'],change:'b',consequence:'c',ideaIds:['invented']}))}:fixture(s,x)}),/Unknown idea/);});
test('tampering and cross-mode replay rejected',async()=>{const r=await runInquiry(opts);await assert.rejects(runInquiry({...opts,mode:'live',priorRun:r}),/mode mismatch/);r.question='changed';assert.throws(()=>toSynapseHandoff(r),/Invalid/);await assert.rejects(runInquiry({...opts,priorRun:r}),/Invalid/);});
test('model transport requires explicit endpoint and rejects insecure remote',()=>{assert.throws(()=>makeModel({}),/Explicit/);assert.throws(()=>makeModel({baseUrl:'http://example.com',model:'x'}),/HTTPS/);});

test('numerical simulator is reproducible and feeds assumptions, not scores, to discovery',async()=>{const {readFile}=await import('node:fs/promises');const cfg=JSON.parse(await readFile(new URL('./examples/numerical.json',import.meta.url),'utf8'));let context;const run=()=>runInquiry({...opts,...cfg,execute:async(s,x)=>{if(s==='discover')context=x.context;return fixture(s,x)}});const a=await run(),b=await run();assert.equal(a.numericReceipts[0].receipt.receiptHash,b.numericReceipts[0].receipt.receiptHash);assert.equal(a.numericReceipts[0].status,'SIMULATED_NOT_OBSERVED');assert.equal(context[0].kind,'NUMERICAL_SIMULATION');assert.ok(!JSON.stringify(context[0]).includes('score'));});
test('calibration distinguishes registered predictions from supplied observations',async()=>{const {freezePredictions,calibrate}=await import('./calibration.mjs');const r=await runInquiry({...opts,mode:'live'});const testId=r.rounds[0].testPlans[0].id;const at=new Date(Date.parse(r.completedAt)+1000).toISOString();const next=new Date(Date.parse(at)+1000).toISOString();const p=freezePredictions(r,[{testId,metric:'loss',unit:'books',predicted:12,tolerance:2}],at);const o={testId,metric:'loss',unit:'books',measured:15,source:'synthetic fixture',observedAt:next};const c=calibrate(p,[o]);assert.equal(c.comparisons[0].absoluteError,3);assert.equal(c.comparisons[0].withinTolerance,false);assert.equal(c.validation,'NOT_INDEPENDENTLY_VERIFIED');assert.throws(()=>calibrate(p,[{...o,observedAt:at}]),/postdate/);assert.throws(()=>calibrate(p,[{...o,unit:'kg'}]),/Unmatched/);assert.throws(()=>calibrate(p,[o,o]),/duplicate/);const f=await runInquiry(opts);assert.throws(()=>freezePredictions(f,[],at),/Fixture/);});
test('falsification repairs a prior-cycle test reference within budget',async()=>{
 let repairs=0;
 const r=await runInquiry({...opts,cycles:2,maxCalls:21,execute:async(stage,x)=>{
  if(stage==='falsify'&&x.cycle===2){
   if(!x.repair)return {challenges:[{targetId:'test-prior-cycle',alternative:'other cause',discriminator:'contrast'},...fixtureChallenges(x)]};
   repairs++;assert.match(x.repair.error,/allowedTargets/);assert.ok(x.allowedTargets.every(id=>!id.startsWith('test-')));
  }
  return fixture(stage,x);
 }});
 assert.equal(repairs,1);assert.equal(r.calls.length,21);assert.equal(r.calls.filter(c=>c.status==='INVALID').length,1);
 function fixtureChallenges(x){return x.simulations.slice(0,2).map(s=>({targetId:s.id,alternative:'other cause',discriminator:'contrast'}));}
});
test('live stage schema repair is bounded and explicit',async()=>{
 let count=0;
 const r=await runInquiry({...opts,mode:'live',maxCalls:11,execute:async(stage,x)=>{
  if(stage==='simulate'&&count++===0)return {scenarios:[{assumptions:['fixed'],change:'A'},{assumptions:['fixed'],change:'B'}]};
  if(stage==='simulate'&&x.repair){assert.match(x.repair.error,/consequence,ideaIds/);}
  return fixture(stage,x);
 }});
 assert.equal(r.calls.length,11);assert.equal(r.calls.filter(c=>c.status==='INVALID').length,1);
});

test('durable identity reconstructs exact model request stream after a pause',async()=>{
 const identity={runId:'98cdcb91-7614-48fc-a99e-130f317122db',startedAt:'2026-12-10T16:00:00.000Z'};
 const saved=[];let n=0;
 await assert.rejects(runInquiry({...opts,runIdentity:identity,execute:async(stage,x)=>{
  if(n++===7)throw Error('WAITING_QUOTA');
  const output=await fixture(stage,x);saved.push({stage,x,output});return output;
 }}),/WAITING_QUOTA/);
 let reused=0,actual=0;
 const r=await runInquiry({...opts,runIdentity:identity,execute:async(stage,x)=>{
  if(reused<saved.length){const p=saved[reused++];assert.deepEqual({stage,x},{stage:p.stage,x:p.x});return p.output;}
  actual++;return fixture(stage,x);
 }});
 assert.equal(reused,7);assert.equal(actual,3);assert.equal(r.runId,identity.runId);assert.equal(r.startedAt,identity.startedAt);
 assert.equal(r.calls.length,10);assert.equal(toSynapseHandoff(r).ideas.length,12);
 await assert.rejects(runInquiry({...opts,runIdentity:{...identity,runId:'invalid'}}),/Invalid durable/);
});

test('cycle aliases bind exactly to durable IDs and reject stale aliases',async()=>{
 let priorAlias,repairs=0;
 const r=await runInquiry({...opts,referenceMode:'cycle-alias',cycles:2,maxCalls:21,execute:async(stage,x)=>{
   if(stage==='simulate')assert.ok(x.ideas.every(i=>new RegExp('^I'+x.cycle+'-[0-9]+$').test(i.id)));
   if(stage==='experiment'){
     assert.ok(x.allowedChallengeIds.every(i=>new RegExp('^C'+x.cycle+'-[0-9]+$').test(i)));
     if(x.cycle===1)priorAlias=x.allowedChallengeIds[0];
     if(x.cycle===2&&!x.repair){const out=await fixture(stage,x);out.tests[0].challengeId=priorAlias;return out;}
     if(x.cycle===2){repairs++;assert.match(x.repair.error,/Unknown challenge/);}
   }
   return fixture(stage,x);
 }});
 assert.equal(repairs,1);
 assert.equal(r.referenceMode,'cycle-alias');
 for(const rd of r.rounds){
   assert.ok(rd.simulations.every(s=>s.ideaIds.every(i=>rd.ideas.some(x=>x.id===i))));
   assert.ok(rd.challenges.every(c=>[...rd.ideas,...rd.simulations].some(x=>x.id===c.targetId)));
   assert.ok(rd.testPlans.every(t=>rd.challenges.some(c=>c.id===t.challengeId)));
 }
 assert.equal(toSynapseHandoff(r).ideas.length,24);
});

test('cycle aliases are deterministic across replay; no fuzzy matching',async()=>{
 const identity={runId:'98cdcb91-7614-48fc-a99e-130f317122db',startedAt:'2026-12-10T16:00:00.000Z'};
 const saved=[];
 await runInquiry({...opts,referenceMode:'cycle-alias',runIdentity:identity,execute:async(stage,x)=>{
  const out=await fixture(stage,x);saved.push({stage,x,out});return out;
 }});
 let i=0;
 await runInquiry({...opts,referenceMode:'cycle-alias',runIdentity:identity,execute:async(stage,x)=>{
  const prev=saved[i++];assert.deepEqual({stage,x},{stage:prev.stage,x:prev.x});return prev.out;
 }});
 await assert.rejects(runInquiry({...opts,referenceMode:'cycle-alias',execute:async(stage,x)=>{
  const out=await fixture(stage,x);
  if(stage==='experiment')out.tests[0].challengeId='C1-999';
  return out;
 }}),/Unknown challenge/);
});
