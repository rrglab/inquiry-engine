import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareSources,oracleSource,parseSourceDiscovery} from './perspectives.mjs';
import {runInquiry,digest,toSynapseHandoff} from './engine.mjs';

const source={ref:'example',kind:'speculative',excerpt:'Relational balance may produce a property.'};
const candidate={sourceRef:'example',anchor:'Relational balance',mechanism:'Relational structure',status:'claimed',askedQuestion:'What generates the property?',unaskedQuestion:'Does relabeling preserve the property?',assumption:'Labels are arbitrary',transfer:'Learning representations',test:'Compare relabeled and rewired graphs',falsifier:'Relabeling changes result'};
const receipt={schemaVersion:'oracle.factory-result.v1',operation:'question',evidenceLevel:'exploratory-simulation',result:{model:{value:2,score:8}}};
test('source anchor and evidence labels are strict',()=>{
 const sources=prepareSources([source]);
 assert.equal(parseSourceDiscovery({candidates:[candidate]},sources)[0].evidenceStatus,'SOURCE_UNVERIFIED');
 for(const bad of [{...candidate,anchor:'invented'},{...candidate,status:'reported'},{...candidate,sourceRef:'unknown'},{...candidate,verified:true}]){
  assert.throws(()=>parseSourceDiscovery({candidates:[bad]},sources));
 }
 assert.throws(()=>prepareSources([source,source]));
});
test('Oracle import selects only explicit scalar paths and keeps simulation label',()=>{
 const s=oracleSource(receipt,[['model','value']]);
 const c={...candidate,sourceRef:s.ref,anchor:'"value":2',status:'simulated'};
 assert.equal(parseSourceDiscovery({candidates:[c]},prepareSources([s]))[0].evidenceStatus,'SIMULATED_NOT_OBSERVED');
 assert.throws(()=>parseSourceDiscovery({candidates:[{...c,status:'reported'}]},prepareSources([s])));
 assert.throws(()=>oracleSource(receipt,[['model','score']]));
 assert.throws(()=>oracleSource(receipt,[['model']]));
 assert.throws(()=>oracleSource({...receipt,evidenceLevel:'retrospective-observation'},[['model','value']]));
});
const base={question:'What changes the property?',modelId:'fixture',mode:'fixture'};
test('no discovery is a valid outcome without forced downstream calls',async()=>{
 const r=await runInquiry({...base,sources:[source],execute:async(stage)=>{assert.equal(stage,'discover');return {candidates:[]}}});
 assert.equal(r.calls.length,1);assert.equal(r.rounds[0].ideas.length,0);
 assert.equal(r.validation,'NOT_PERFORMED');
});
test('existing inquiry loop consumes grounded discoveries and Oracle feedback',async()=>{
 let second;
 const r=await runInquiry({...base,sources:[source],oracleReceipts:[{receipt,paths:[['model','value']]}],cycles:2,maxCalls:20,execute:async(stage,x)=>{
  if(stage==='discover'){
   if(x.cycle===2)second=x.context;
   const s=x.sources.find(v=>v.kind==='simulation');
   return {candidates:[candidate,{...candidate,sourceRef:s.ref,anchor:'"value":2',status:'simulated',unaskedQuestion:'Does doubling the modeled input alter the result?'}]};
  }
  if(stage==='generate'){assert.equal(x.discoveries.length,2);return {ideas:['a','b','c']};}
  if(stage==='simulate')return {scenarios:[1,2].map(i=>({assumptions:['fixed'],change:'change '+i,consequence:'hypothetical '+i,ideaIds:[x.ideas[i].id]}))};
  if(stage==='falsify')return {challenges:x.simulations.slice(0,3).map(s=>({targetId:s.id,alternative:'other cause',discriminator:'contrast'}))};
  if(stage==='experiment')return {tests:x.challenges.slice(0,2).map(c=>({challengeId:c.id,question:'test '+c.id,measurement:'value',control:'baseline',expectedDifference:'change',falsifier:'no change'}))};
  throw Error(stage);
 }});
 assert.equal(r.calls.length,18);assert.equal(r.rounds[0].discoveries.length,2);
 assert.ok(second.some(c=>c.kind==='HYPOTHETICAL_CONSEQUENCE'));
 assert.ok(second.some(c=>c.status==='SIMULATED_NOT_OBSERVED'));
 assert.equal(r.authority,'NONE');assert.equal(r.validation,'NOT_PERFORMED');
 assert.equal(toSynapseHandoff(r).evaluationBoundary,'RESEARCH_FACTORY');
 const {receiptDigest,...payload}=r;assert.equal(receiptDigest,digest(payload));
});
test('discovery retries invalid schema once and records it against budget',async()=>{
 let n=0;
 const r=await runInquiry({...base,sources:[source],maxCalls:2,execute:async(stage,x)=>{
  assert.equal(stage,'discover');n++;
  if(n===1){const {unaskedQuestion,...rest}=candidate;return {candidates:[{...rest,unansweredQuestion:unaskedQuestion}]};}
  assert.match(x.repair.error,/unaskedQuestion/);return {candidates:[]};
 }});
 assert.equal(n,2);assert.equal(r.calls[0].status,'INVALID');assert.equal(r.calls.length,2);
 assert.ok(r.calls[0].invalidOutput.candidates[0].unansweredQuestion);
 await assert.rejects(runInquiry({...base,sources:[source],maxCalls:1,execute:async()=>({bad:true})}),/budget/);
});
test('mapping forbids arbitrary code and nonnumeric overrides',async()=>{
 const {parseOracleMapping}=await import('./perspectives.mjs');
 assert.equal(parseOracleMapping({status:'unsupported',reason:'No matching model'}),null);
 const ok={status:'proposed',question:'Reservoir',assumptions:{saving:10},limitations:'Illustrative'};
 assert.deepEqual(parseOracleMapping(ok).assumptions,{saving:10});
 for(const assumptions of [{saving:'10'},{saving:Infinity},JSON.parse('{"__proto__":1}'),{script:'run'}])assert.throws(()=>parseOracleMapping({...ok,assumptions}));
});
test('partial recovery preserves good candidates and never relabels invalid evidence',async()=>{
 const {recoverSourceDiscovery}=await import('./perspectives.mjs');
 const s=prepareSources([source]);
 const bad={...candidate,status:'simulated',unaskedQuestion:'Another question?'};
 const recovered=recoverSourceDiscovery({candidates:[candidate,bad]},s);
 assert.equal(recovered.accepted.length,1);assert.equal(recovered.rejected.length,1);
 assert.match(recovered.rejected[0].error,/Invalid source status/);
 assert.throws(()=>recoverSourceDiscovery({candidates:[bad]},s),/No valid/);
});
test('quantified demand change cannot silently map to dry-inflow reduction',async()=>{
 const {parseOracleMapping}=await import('./perspectives.mjs');
 const original='If initial reserve is 1000 liters, baseline inflow is 80 liters per step and demand is 100 liters per step, how much reserve remains after 20 steps if demand is reduced to 90 liters per step under an alternative policy?';
 const mapped={status:'proposed',question:'Water reservoir demand conservation',assumptions:{initial:1000,inflow:80,demand:100,steps:20,reduction:10},limitations:'Illustrative'};
 assert.throws(()=>parseOracleMapping(mapped,original),/saving:10/);
 assert.equal(parseOracleMapping({...mapped,assumptions:{initial:1000,inflow:80,demand:100,steps:20,saving:10}},original).assumptions.saving,10);
});
test('anchor IDs resolve deterministically to verbatim source text',async()=>{
 const {discoverySources}=await import('./perspectives.mjs');
 const sources=prepareSources([{...source,excerpt:'First observation. Second observation.'}]);
 const opts=discoverySources(sources)[0].anchorOptions;
 assert.deepEqual(opts,[{id:'anchor:1',text:'First observation.'},{id:'anchor:2',text:'Second observation.'}]);
 assert.equal(parseSourceDiscovery({candidates:[{...candidate,anchor:'anchor:2'}]},sources)[0].anchor,'Second observation.');
 assert.throws(()=>parseSourceDiscovery({candidates:[{...candidate,anchor:'anchor:99'}]},sources),/Unanchored/);
});
test('simulation anchor choices expose actual numeric receipt rows',async()=>{
 const {discoverySources}=await import('./perspectives.mjs');
 const s=prepareSources([oracleSource(receipt,[['model','value']])]);
 const opt=discoverySources(s)[0].anchorOptions[0];
 assert.equal(JSON.parse(opt.text).value,2);
 const result=parseSourceDiscovery({candidates:[{...candidate,sourceRef:s[0].ref,status:'simulated',anchor:opt.id}]},s)[0];
 assert.equal(result.anchor,opt.text);
});
