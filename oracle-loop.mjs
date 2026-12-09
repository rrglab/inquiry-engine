// Invoke the existing, pinned Factory Spaces adapter; no new simulation engine.
import {execFile} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const valid = (v) => typeof v==='number'&&Number.isFinite(v);
export function selectOraclePaths(receipt){
 const journey=receipt?.operation==='journey'?receipt.result:receipt?.result?.journey;
 const base=receipt?.operation==='journey'?[]:['journey'];
 const events=journey?.events;
 if(!Array.isArray(events))throw Error('No supported numerical journey in Oracle response');
 const i=events.findIndex(e=>e.type==='result');
 if(i<0)throw Error('No result event');
 const results=events[i].state?.results;
 const prefix=[...base,'events',String(i),'state','results'];
 const paths=[];let numericCount=0;
 const problem=journey.input?.problem;
 if(typeof problem?.title==='string')paths.push([...base,'input','problem','title']);
 if(Number.isFinite(problem?.horizon))paths.push([...base,'input','problem','horizon']);
 if(typeof results?.limitation==='string')paths.push([...prefix,'limitation']);
 const notes=receipt.result.plan?.notes;
 if(Array.isArray(notes))for(const [j,note] of notes.slice(0,4).entries()){
  if(typeof note==='string'&&note.trim())paths.push(['plan','notes',String(j)]);
 }
 if(Array.isArray(results)){
  for(const [j,row] of results.entries()){
   if(typeof row.id==='string'&&paths.length<19)paths.push([...prefix,String(j),'id']);
   for(const k of ['mean','p90','over','utilization'])if(valid(row[k])&&paths.length<20){paths.push([...prefix,String(j),k]);numericCount++;}
  }
 }
 if(receipt.operation==='journey'&&problem){
  for(const [j,w] of (problem.worlds??[]).entries())if(typeof w.assumptions?.[0]==='string'&&paths.length<8)paths.push([...base,'input','problem','worlds',String(j),'assumptions','0']);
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
 const explore=request=>new Promise((accept,reject)=>{
  const proc=execFile(python,[resolve(adapter)],{env:Object.fromEntries(['PATH','HOME','LANG','LC_ALL','FACTORY_SPACES_ROOT','ORACLE_ROOT'].filter(k=>env[k]!==undefined).map(k=>[k,env[k]])),timeout,maxBuffer:16*1024*1024},(err,stdout)=>{
   if(err)return reject(Error('Oracle adapter failed: '+(err.code??err.name)));
   try{
    const receipt=JSON.parse(stdout);
    if(receipt.schemaVersion!=='oracle.factory-result.v1'||receipt.operation!==request.operation||receipt.evidenceLevel!=='exploratory-simulation')throw Error('Unexpected Oracle receipt');
    accept({receipt,paths:receipt.result?.status==='needs-model'?[]:selectOraclePaths(receipt)});
   }catch(e){reject(e);}
  });
  proc.stdin.on('error',()=>{});proc.stdin.end(JSON.stringify(request));
 });
 // Reuse Oracle's own declarative generator and validator. Its transport is the
 // caller's metered model callback, not an independent provider or HTTP call.
 explore.generate=async(question,invoke)=>{
  const {generateModel}=await import(pathToFileURL(resolve(env.ORACLE_ROOT,'src/model-generator.mjs')).href);
  return generateModel(question,{baseUrl:'http://127.0.0.1',model:'inquiry-budgeted-callback',fetcher:async(_url,options)=>{
   const body=JSON.parse(options.body);
   const proposal=await invoke(body.messages[0].content);
   return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(proposal)}}]})};
  }});
 };
 return explore;
}
