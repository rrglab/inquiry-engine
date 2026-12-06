import test from 'node:test';
import assert from 'node:assert/strict';
import {runInquiry} from './engine.mjs';
import {selectOraclePaths,makeOracleExplorer} from './oracle-loop.mjs';
const q='How does water storage change with 1000 liters initial storage, 80 liters per step inflow and 100 liters per step demand?';
const receipt={schemaVersion:'oracle.factory-result.v1',operation:'question',evidenceLevel:'exploratory-simulation',result:{journey:{events:[{type:'result',state:{results:{baseline:[{final:{reserve:600}}],adaptive:{best:{outcomes:[{final:{reserve:-190}}]}}}}}]}}};
const seed={ref:'source',kind:'technical',excerpt:'Water reserve depends on inflow and demand.'};
function candidate(s,question=q){return {sourceRef:s.ref,anchor:s.kind==='simulation'?'"value":600':'Water reserve',mechanism:'Balance',status:s.kind==='simulation'?'simulated':'reported',askedQuestion:'What changes reserve?',unaskedQuestion:question,assumption:'Fixed flow',transfer:'Inventory',test:'Compare policies',falsifier:'No difference'};}
const execute=async(stage,x)=>{
 if(stage==='discover')return {candidates:[candidate(x.sources.at(-1),x.cycle===1?q:'What changes under intermittent inflow?')]};
 if(stage==='generate')return {ideas:['a','b','c']};
 if(stage==='simulate')return {scenarios:[1,2].map(i=>({assumptions:['fixed'],change:'change '+i,consequence:'possible '+i,ideaIds:[x.ideas[i].id]}))};
 if(stage==='falsify')return {challenges:x.ideas.slice(0,3).map(i=>({targetId:i.id,alternative:'other cause',discriminator:'contrast'}))};
 if(stage==='experiment')return {tests:x.challenges.slice(0,2).map(c=>({challengeId:c.id,question:'test '+c.id,measurement:'reserve',control:'baseline',expectedDifference:'different reserve',falsifier:'no difference'}))};
 throw Error(stage);
};
test('discovery automatically reaches Oracle and its results seed next discovery',async()=>{
 const requests=[];
 const r=await runInquiry({question:'Water supply',sources:[seed],execute,mode:'fixture',modelId:'fixture',cycles:2,maxOracleCalls:1,oracleExplore:async x=>{requests.push(x);return {receipt,paths:selectOraclePaths(receipt)};}});
 assert.equal(requests.length,1);assert.equal(requests[0].question,q);
 assert.equal(r.oracleRuns[0].status,'SIMULATED_NOT_OBSERVED');
 assert.equal(r.rounds[1].discoveries[0].status,'simulated');
 assert.equal(r.rounds[1].discoveries[0].sourceRef,r.oracleRuns[0].resultSource);
 assert.equal(r.validation,'NOT_PERFORMED');
});
test('Oracle failure is preserved without fabricating simulation',async()=>{
 const r=await runInquiry({question:'Water supply',sources:[seed],execute,mode:'fixture',modelId:'fixture',cycles:2,oracleExplore:async()=>{throw Error('unavailable')}});
 assert.equal(r.oracleRuns[0].status,'FAILED');assert.equal(r.sources.length,1);
 assert.equal(r.rounds[1].discoveries[0].status,'reported');
});
test('adapter configuration explicit, unsupported results not promoted',()=>{
 assert.throws(()=>makeOracleExplorer({adapter:'',env:{}}));
 assert.throws(()=>selectOraclePaths({result:{}}));
});
test('unsupported natural language gets one budgeted model mapping; original preserved',async()=>{
 const original='Does reducing requested demand change reserve?';
 const mapped={status:'proposed',question:q,assumptions:{initial:1000,inflow:80,demand:100,saving:10,steps:20},limitations:'Illustrative water balance only'};
 const requests=[];
 const r=await runInquiry({question:'Water supply',sources:[seed],mode:'fixture',modelId:'fixture',cycles:2,maxOracleCalls:2,maxCalls:25,
 execute:async(stage,x)=>{
  if(stage==='discover'&&x.cycle===1)return {candidates:[candidate(x.sources[0],original)]};
  if(stage==='oracle-map')return mapped;
  return execute(stage,x);
 },oracleExplore:async req=>{requests.push(req);return requests.length===1?{receipt:{...receipt,result:{status:'needs-model'}},paths:[]}:{receipt,paths:selectOraclePaths(receipt)};}});
 assert.equal(requests.length,2);assert.equal(requests[0].question,original);
 assert.deepEqual(requests[1].assumptions,mapped.assumptions);
 assert.equal(r.oracleRuns[0].status,'NEEDS_MODEL');
 assert.equal(r.oracleRuns[1].originalQuestion,original);
 assert.equal(r.oracleRuns[1].mappingLimitations,mapped.limitations);
 assert.equal(r.oracleRuns[1].status,'SIMULATED_NOT_OBSERVED');
 assert.equal(r.rounds[1].discoveries[0].status,'simulated');
 assert.equal(r.calls.filter(c=>c.stage==='oracle-map').length,1);
});
test('mapping does not evade Oracle call ceiling',async()=>{
 const r=await runInquiry({question:'Water supply',sources:[seed],execute,mode:'fixture',modelId:'fixture',cycles:2,maxOracleCalls:1,oracleExplore:async()=>({receipt:{...receipt,result:{status:'needs-model'}},paths:[]})});
 assert.equal(r.oracleRuns.length,1);assert.equal(r.calls.filter(c=>c.stage==='oracle-map').length,0);
});
test('actual simulator constraints accompany selected numerical results',()=>{
 const r=structuredClone(receipt);
 r.result.plan={notes:['No backlog is modeled.','Illustrative fixed rates.']};
 const paths=selectOraclePaths(r);
 assert.ok(paths.some(p=>p.join('/')==='plan/notes/0'));
 assert.ok(paths.some(p=>p.at(-1)==='reserve'));
});
