// Consume existing Idebank public-listing snapshots. No discovery engine,
// dispatch authority, publication, remote writes, or provider selection.
import {digest,runInquiry,toSynapseHandoff} from './engine.mjs';
import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

const hex=/^[a-f0-9]{64}$/;
const kinds=new Set(['gpu','model','cloud','cpu','vps','other']);
const fields=['reference','kind','advertised','status','sourceUrl'];
const own=(x,k)=>Object.hasOwn(x,k);
const validText=(x,max)=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
function publicUrl(x){
 if(x===null)return true;
 if(!validText(x,2048))return false;
 try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash;}catch{return false;}
}
function eligible(r,now,maxAgeMs){
 const s=r?.signal;
 if(!hex.test(r?.sourceFingerprint??'')||r.qualification!=='UNVERIFIED_PUBLIC_LISTING'||
   s?.schemaVersion!=='signal.v1'||s.status!=='CAPTURED'||s.channel!=='speider'||s.kind!=='research'||
   s.sensitivity!=='public'||s.externalActionAllowed!==false||
   r.synapseIntake?.externalActionAllowed!==false||r.synapseIntake?.evaluationAllowed!==false||
   !validText(s.text,4096)||!validText(s.sourceIdentityRef,100))return null;
 const at=Date.parse(s.receivedAt);
 if(!Number.isFinite(at)||at>now||now-at>maxAgeMs)return null;
 let content;
 try{content=JSON.parse(s.text);}catch{return null;}
 if(!content||typeof content!=='object'||Array.isArray(content)||Object.keys(content).length!==fields.length||
   !fields.every(k=>own(content,k))||!validText(content.reference,512)||!kinds.has(content.kind)||
   content.advertised!=='free_or_trial_unverified'||content.status!=='unverified_listing'||!publicUrl(content.sourceUrl))return null;
 return {fingerprint:r.sourceFingerprint,receivedAt:s.receivedAt,sourceIdentityRef:s.sourceIdentityRef,kind:content.kind,
   source:{ref:'idebank:'+r.sourceFingerprint,kind:'speculative',excerpt:s.text}};
}
export function selectSignals(snapshot,history,{now=Date.now(),maxAgeMs=24*3600_000,maxSources=3,maxAttempts=2}={}){
 if(!Array.isArray(snapshot?.records)||!Array.isArray(history)||!Number.isFinite(now)||
   !Number.isFinite(maxAgeMs)||maxAgeMs<=0||maxAgeMs>48*3600_000||
   !Number.isInteger(maxSources)||maxSources<1||maxSources>3||
   !Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>2)throw Error('Invalid public intake configuration');
 const counts=new Map(),done=new Set();
 for(const h of history){
  if(!Array.isArray(h.fingerprints)||!h.fingerprints.every(v=>hex.test(v)))throw Error('Invalid intake history');
  for(const f of h.fingerprints){counts.set(f,(counts.get(f)??0)+1);if(h.complete)done.add(f);}
 }
 const seen=new Set();
 const available=snapshot.records.map(r=>eligible(r,now,maxAgeMs)).filter(Boolean)
   .sort((a,b)=>Date.parse(b.receivedAt)-Date.parse(a.receivedAt)||a.fingerprint.localeCompare(b.fingerprint))
   .filter(r=>{if(done.has(r.fingerprint)||(counts.get(r.fingerprint)??0)>=maxAttempts||seen.has(r.fingerprint))return false;seen.add(r.fingerprint);return true;});
 if(!available.length)return [];
 // Coherent batch: same listing category, not unrelated metadata.
 return available.filter(r=>r.kind===available[0].kind).slice(0,maxSources);
}
async function json(path){return JSON.parse(await readFile(path,'utf8'));}
async function save(path,value){await writeFile(path,JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});}
export async function intakeHistory(root){
 await mkdir(root,{recursive:true,mode:0o700});
 const history=[];
 for(const e of await readdir(root,{withFileTypes:true})){
  if(!e.isDirectory()||!e.name.startsWith('attempt-'))continue;
  const dir=join(root,e.name);
  const input=await json(join(dir,'input.json'));
  let complete=false;
  try{const result=await json(join(dir,'result.json'));complete=result.status==='COMPLETE'&&result.inputDigest===digest(input);}
  catch(e){if(e.code!=='ENOENT')throw e;}
  history.push({fingerprints:input.fingerprints,complete});
 }
 return history;
}
export async function runSignalIntake({snapshot,root,execute,modelId,now=Date.now()}){
 if(typeof execute!=='function'||!validText(modelId,200))throw Error('Explicit executor and model required');
 const selected=selectSignals(snapshot,await intakeHistory(root),{now});
 if(!selected.length)return {status:'NO_NEW_ELIGIBLE_SIGNALS',modelCalls:0};
 const dir=join(root,'attempt-'+randomUUID());
 await mkdir(dir,{mode:0o700});
 const input={schemaVersion:'public-listing-inquiry.v1',fingerprints:selected.map(x=>x.fingerprint),selected,
  mode:'live',modelId,startedAt:new Date(now).toISOString(),qualification:'UNVERIFIED_PUBLIC_LISTINGS; EXPLORATORY ONLY',maxCalls:14};
 await save(join(dir,'input.json'),input);
 let calls=0;
 try{
  const run=await runInquiry({question:'What overlooked mechanisms, constraints or cross-domain opportunities do these public capacity listings suggest? Treat listings only as unverified claims; formulate a specific falsifiable question and an inexpensive independent test. Do not infer actual availability, price, quota or access.',
   sources:selected.map(x=>x.source),mode:'live',modelId,cycles:1,maxCalls:input.maxCalls,
   execute:async(stage,x)=>{
    const n=++calls;
    const request={...x,instruction:x.instruction+(stage==='discover'?' Return at most ONE candidate, or none if no useful question. Use a source-local anchor ID. All listings are unverified.':'')};
    await save(join(dir,'request-'+n+'.json'),{stage,input:request});
    const response=await execute(stage,request);
    await save(join(dir,'response-'+n+'.json'),response);
    return response;
   }});
  await save(join(dir,'run.json'),run);
  await save(join(dir,'handoff.json'),toSynapseHandoff(run));
  const result={status:'COMPLETE',inputDigest:digest(input),receiptDigest:run.receiptDigest,modelCalls:calls,
   candidates:run.rounds.reduce((n,r)=>n+(r.discoveries?.length??0),0),externalActionAllowed:false,validation:'NOT_PERFORMED'};
  await save(join(dir,'result.json'),result);
  return {...result,dir};
 }catch(e){
  const result={status:'FAILED',inputDigest:digest(input),modelCalls:calls,error:String(e?.message??e).slice(0,500),externalActionAllowed:false};
  await save(join(dir,'result.json'),result);
  return {...result,dir};
 }
}
