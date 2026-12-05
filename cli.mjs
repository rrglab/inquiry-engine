#!/usr/bin/env node
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeOracleExplorer} from './oracle-loop.mjs';
import {makeModel,runInquiry,toSynapseHandoff} from './engine.mjs';
const [input,out]=process.argv.slice(2);
if(!input||!out)throw Error('Usage: node cli.mjs input.json new-output-directory');
const config=JSON.parse(await readFile(input,'utf8'));
const modelId=process.env.INQUIRY_MODEL;
const execute=makeModel({baseUrl:process.env.INQUIRY_BASE_URL,apiKey:process.env.INQUIRY_API_KEY,model:modelId});
const oracleExplore=process.env.INQUIRY_ORACLE_ADAPTER?makeOracleExplorer({adapter:process.env.INQUIRY_ORACLE_ADAPTER}):null;
const run=await runInquiry({...config,execute,modelId,mode:'live',oracleExplore});
await mkdir(out); // fail closed if output already exists
await writeFile(join(out,'run.json'),JSON.stringify(run,null,2)+'\n',{flag:'wx'});
await writeFile(join(out,'handoff.json'),JSON.stringify(toSynapseHandoff(run),null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({runId:run.runId,calls:run.calls.length,cycles:run.rounds.length,validation:run.validation,receiptDigest:run.receiptDigest}));
