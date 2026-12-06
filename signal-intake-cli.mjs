#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {makeModel} from './engine.mjs';
import {runSignalIntake,selectSignals,intakeHistory} from './signal-intake.mjs';
const [snapshotPath,root,mode]=process.argv.slice(2);
if(!snapshotPath||!root||!['--plan','--run'].includes(mode))throw Error('Usage: node signal-intake-cli.mjs snapshot.json output-directory --plan|--run');
const snapshot=JSON.parse(await readFile(snapshotPath,'utf8'));
if(mode==='--plan'){
 const selected=selectSignals(snapshot,await intakeHistory(root));
 console.log(JSON.stringify({status:'PLAN_ONLY',selected,modelCalls:0}));
}else{
 const modelId=process.env.INQUIRY_MODEL;
 const execute=makeModel({baseUrl:process.env.INQUIRY_BASE_URL,apiKey:process.env.INQUIRY_API_KEY,model:modelId,maxTokens:2400,timeoutMs:60000});
 const result=await runSignalIntake({snapshot,root,execute,modelId});
 console.log(JSON.stringify(result));
 if(result.status==='FAILED')process.exitCode=1;
}
