import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {selectSignals,runSignalIntake,intakeHistory} from './signal-intake.mjs';
const now=Date.parse('2026-12-06T01:00:00Z');
function record(n,changes={}){
 return {sourceFingerprint:n.toString(16).padStart(64,'0'),qualification:'UNVERIFIED_PUBLIC_LISTING',signal:{schemaVersion:'signal.v1',status:'CAPTURED',channel:'speider',kind:'research',sensitivity:'public',externalActionAllowed:false,sourceIdentityRef:'catalog',receivedAt:new Date(now-1000*n).toISOString(),text:JSON.stringify({reference:'Public listing '+n,kind:'gpu',advertised:'free_or_trial_unverified',status:'unverified_listing',sourceUrl:'https://example.org/catalog'}),...changes},synapseIntake:{externalActionAllowed:false,evaluationAllowed:false}};
}
test('only recent exact public listings; dedup, bounded same-kind batch',()=>{
 const r=record(1),duplicate=structuredClone(r);
 const privateR=record(2,{sensitivity:'private'});
 const stale=record(3,{receivedAt:'2026-11-01T00:00:00Z'});
 const credential=record(4,{text:JSON.stringify({...JSON.parse(r.signal.text),sourceUrl:'https://example.org/?token=x'})});
 const extra=record(5,{text:JSON.stringify({...JSON.parse(r.signal.text),privateField:'x'})});
 const selected=selectSignals({records:[r,duplicate,privateR,stale,credential,extra,record(6),record(7),record(8)]},[],{now});
 assert.deepEqual(selected.map(x=>x.fingerprint),[r,record(6),record(7)].map(x=>x.sourceFingerprint));
 assert.equal(selected[0].source.excerpt,r.signal.text);assert.equal(selected[0].source.kind,'speculative');
});
test('finished signals are never repeated; failures get at most two attempts',()=>{
 const r=record(1),fingerprints=[r.sourceFingerprint],snapshot={records:[r]};
 assert.equal(selectSignals(snapshot,[{fingerprints,complete:true}],{now}).length,0);
 assert.equal(selectSignals(snapshot,[{fingerprints,complete:false}],{now}).length,1);
 assert.equal(selectSignals(snapshot,[{fingerprints,complete:false},{fingerprints,complete:false}],{now}).length,0);
});
test('durable no-discovery receipt and handoff; repeat incurs zero model calls',async()=>{
 const root=await mkdtemp(join(tmpdir(),'inquiry-intake-'));
 try{
  const snapshot={records:[record(1)]};
  const execute=async(stage,x)=>{assert.equal(stage,'discover');assert.equal(x.sources[0].kind,'speculative');return {candidates:[]};};
  const r=await runSignalIntake({snapshot,root,execute,modelId:'test-double',now});
  assert.equal(r.status,'COMPLETE');assert.equal(r.modelCalls,1);
  assert.equal(JSON.parse(await readFile(join(r.dir,'run.json'),'utf8')).validation,'NOT_PERFORMED');
  assert.equal(JSON.parse(await readFile(join(r.dir,'handoff.json'),'utf8')).evaluationBoundary,'RESEARCH_FACTORY');
  assert.equal((await intakeHistory(root))[0].complete,true);
  const repeat=await runSignalIntake({snapshot,root,execute:()=>{throw Error('Unexpected call');},modelId:'test-double',now});
  assert.equal(repeat.status,'NO_NEW_ELIGIBLE_SIGNALS');assert.equal(repeat.modelCalls,0);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('failed call is retained and retry capped',async()=>{
 const root=await mkdtemp(join(tmpdir(),'inquiry-intake-'));
 try{
  const cfg={snapshot:{records:[record(1)]},root,execute:async()=>{throw Error('provider unavailable');},modelId:'test-double',now};
  for(let i=0;i<2;i++){const r=await runSignalIntake(cfg);assert.equal(r.status,'FAILED');assert.equal(r.modelCalls,1);}
  assert.equal((await runSignalIntake(cfg)).modelCalls,0);
 }finally{await rm(root,{recursive:true,force:true});}
});
