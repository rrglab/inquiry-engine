// Invoke the existing, pinned Factory Spaces adapter; no new simulation engine.
import {execFile} from 'node:child_process';
import {resolve} from 'node:path';
const valid = (v) => typeof v==='number'&&Number.isFinite(v);
export function selectOraclePaths(receipt){
 const events=receipt?.result?.journey?.events;
 if(!Array.isArray(events))throw Error('No supported numerical journey in Oracle response');
 const i=events.findIndex(e=>e.type==='result');
 if(i<0)throw Error('No result event');
 const results=events[i].state?.results;
 const prefix=['journey','events',String(i),'state','results'];
 const paths=[];let numericCount=0;
 const problem=receipt.result.journey.input?.problem;
 if(typeof problem?.title==='string')paths.push(['journey','input','problem','title']);
 if(Number.isFinite(problem?.horizon))paths.push(['journey','input','problem','horizon']);
 if(typeof results?.limitation==='string')paths.push([...prefix,'limitation']);
 const notes=receipt.result.plan?.notes;
 if(Array.isArray(notes))for(const [j,note] of notes.slice(0,4).entries()){
  if(typeof note==='string'&&note.trim())paths.push(['plan','notes',String(j)]);
 }
 for(const branch of [['baseline'],['adaptive','best','outcomes'],['adaptive','bestOpportunity','outcomes']]){
  let rows=results;for(const k of branch)rows=rows?.[k];
  if(!Array.isArray(rows))continue;
  for(const [j,row] of rows.entries()){
   if(typeof row.policy==='string'&&paths.length<19)paths.push([...prefix,...branch,String(j),'policy']);
   for(const [metric,value] of Object.entries(row.final??{})){
    if(valid(value)&&paths.length<20){paths.push([...prefix,...branch,String(j),'final',metric]);numericCount++;}
   }
  }
 }
 if(!numericCount)throw Error('No supported scalar observations');
 return paths;
}
export function makeOracleExplorer({adapter,python='python3',env=process.env,timeout=125000}){
 if(typeof adapter!=='string'||!adapter.trim()||!env.FACTORY_SPACES_ROOT||!env.ORACLE_ROOT)throw Error('Explicit existing Oracle adapter and pinned roots required');
 return request=>new Promise((accept,reject)=>{
  const proc=execFile(python,[resolve(adapter)],{env:Object.fromEntries(['PATH','HOME','LANG','LC_ALL','FACTORY_SPACES_ROOT','ORACLE_ROOT'].filter(k=>env[k]!==undefined).map(k=>[k,env[k]])),timeout,maxBuffer:16*1024*1024},(err,stdout)=>{
   if(err)return reject(Error('Oracle adapter failed: '+(err.code??err.name)));
   try{
    const receipt=JSON.parse(stdout);
    if(receipt.schemaVersion!=='oracle.factory-result.v1'||receipt.operation!=='question'||receipt.evidenceLevel!=='exploratory-simulation')throw Error('Unexpected Oracle receipt');
    accept({receipt,paths:receipt.result?.status==='needs-model'?[]:selectOraclePaths(receipt)});
   }catch(e){reject(e);}
  });
  proc.stdin.on('error',()=>{});proc.stdin.end(JSON.stringify(request));
 });
}
