import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {digest} from './engine.mjs';
test('installed calibration command exposes freeze and compare without overwriting artifacts',async()=>{
 const pkg=JSON.parse(await readFile(new URL('./package.json',import.meta.url),'utf8'));
 assert.equal(pkg.bin['inquiry-calibrate'],'./calibrate-cli.mjs');
 const cli=fileURLToPath(new URL(pkg.bin['inquiry-calibrate'],import.meta.url));
 assert.ok((await stat(cli)).mode&0o111);
 const dir=await mkdtemp(join(tmpdir(),'inquiry-calibrate-'));
 try{
  const run={schemaVersion:'inquiry-run.v1',mode:'live',completedAt:'2026-01-01T00:00:00Z',rounds:[{testPlans:[{id:'t1'}]}]};
  const input=join(dir,'run.json'),pred=join(dir,'pred.json'),reg=join(dir,'reg.json'),obs=join(dir,'obs.json'),out=join(dir,'out.json');
  await writeFile(input,JSON.stringify({...run,receiptDigest:digest(run)}));
  await writeFile(pred,JSON.stringify([{testId:'t1',metric:'loss',unit:'count',predicted:12,tolerance:2}]));
  const call=(...args)=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
  let result=call('freeze',input,pred,reg);assert.equal(result.status,0,result.stderr);
  const registered=JSON.parse(await readFile(reg,'utf8'));
  await writeFile(obs,JSON.stringify([{testId:'t1',metric:'loss',unit:'count',measured:13,source:'synthetic test fixture',observedAt:new Date(Date.parse(registered.registeredAt)+1000).toISOString()}]));
  result=call('compare',reg,obs,out);assert.equal(result.status,0,result.stderr);
  const comparison=JSON.parse(await readFile(out,'utf8'));
  assert.equal(comparison.comparisons[0].absoluteError,1);
  assert.equal(comparison.validation,'NOT_INDEPENDENTLY_VERIFIED');
  assert.notEqual(call('compare',reg,obs,out).status,0);
  assert.deepEqual(JSON.parse(await readFile(out,'utf8')),comparison);
 }finally{await rm(dir,{recursive:true,force:true});}
});
