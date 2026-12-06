// Shared source-aware discovery contract for the existing Inquiry Engine.
import {createHash} from 'node:crypto';
const hash = value => createHash('sha256').update(value).digest('hex');
const kinds = new Set(['speculative','technical','research','simulation']);
const fields = ['sourceRef','anchor','mechanism','status','askedQuestion','unaskedQuestion','assumption','transfer','test','falsifier'];
const nonempty = x => typeof x==='string' && !!x.trim() && x.length<=12000;
const exact = (v,keys) => v && typeof v==='object' && !Array.isArray(v) &&
  Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
export function prepareSources(sources=[]){
  if(!Array.isArray(sources)||sources.length>20)throw Error('Invalid discovery sources');
  const seen=new Set();
  return sources.map(s=>{
    if(!exact(s,['ref','excerpt','kind'])||!nonempty(s.ref)||!nonempty(s.excerpt)||!kinds.has(s.kind)||seen.has(s.ref))
      throw Error('Invalid or repeated discovery source');
    seen.add(s.ref);
    return {...s,excerptHash:hash(s.excerpt),evidenceStatus:s.kind==='simulation'?'SIMULATED_NOT_OBSERVED':'SOURCE_UNVERIFIED'};
  });
}
// The canonical Factory Spaces adapter performs simulation. This function only
// imports explicitly selected, non-verdict scalar values, preserving the receipt.
export function oracleSource(receipt,paths){
  if(receipt?.schemaVersion!=='oracle.factory-result.v1'||receipt.evidenceLevel!=='exploratory-simulation'||
    typeof receipt.operation!=='string'||!receipt.result||!Array.isArray(paths)||paths.length<1||paths.length>20)
    throw Error('Expected exploratory Oracle receipt and explicit paths');
  const values=paths.map(path=>{
    if(!Array.isArray(path)||!path.length||path.length>12)throw Error('Invalid Oracle path');
    let v=receipt.result;
    for(const k of path){
      if(typeof k!=='string'||!k||/^(?:__proto__|constructor|prototype)$/i.test(k)||
        /score|rank|verdict|validation|authority|recommendation/i.test(k)||!v||!Object.hasOwn(v,k))
        throw Error('Invalid or evaluative Oracle path');
      v=v[k];
    }
    if(!(typeof v==='string'&&nonempty(v))&&!(typeof v==='number'&&Number.isFinite(v))&&typeof v!=='boolean')
      throw Error('Oracle path must select a scalar');
    return {path,value:v};
  });
  const ref='oracle:'+hash(JSON.stringify(receipt));
  return {ref,kind:'simulation',excerpt:JSON.stringify(values)};
}
// Numbered exact excerpts remove the need for a model to reproduce punctuation.
export function sourceAnchorOptions(source){
  const text=source.excerpt;
  let parts=[];
  if(source.kind==='simulation'){
    try{
      const rows=JSON.parse(text);
      if(Array.isArray(rows))parts=rows.filter(r=>typeof r?.value==='number').map(r=>JSON.stringify(r)).filter(v=>text.includes(v));
    }catch{}
  }else{
    parts=text.match(/[^.!?\n]+(?:[.!?]+|$)/g)?.map(x=>x.trim()).filter(Boolean)??[];
  }
  if(!parts.length)parts=[text];
  return [...new Set(parts)].slice(0,30).map((text,i)=>({id:'anchor:'+String(i+1),text}));
}
export function discoverySources(sources){return sources.map(s=>({...s,anchorOptions:sourceAnchorOptions(s)}));}
export const sourceDiscoveryInstruction='Extract perspectives even if source conclusions are wrong. Identify mechanisms, questions asked and questions not asked, limiting assumptions and cross-domain transfers. Return {candidates:[{sourceRef,anchor,mechanism,status,askedQuestion,unaskedQuestion,assumption,transfer,test,falsifier}]} (0 to 6). All fields strings; anchor MUST be the id of one of the provided anchorOptions (e.g. anchor:1), or an exact substring of the excerpt; status is claimed, inferred, reported or simulated. Speculative sources cannot be reported; simulation sources must be simulated. Use exactly the ten field names shown, especially unaskedQuestion. For simulations anchor a numeric result and distinguish policy from world. Actual simulator notes and numeric rows constrain claims; proposed mapping limitations do not establish implemented features. Mechanisms absent from simulator results are untested hypotheses, never simulated outcomes. Tests must distinguish an alternative. No scoring or verified findings.';
export function parseSourceDiscovery(output,sources){
  if(!exact(output,['candidates'])||!Array.isArray(output.candidates)||output.candidates.length>6)
    throw Error('Invalid source discovery output');
  const seen=new Set();
  return output.candidates.map(c=>{
    if(!exact(c,fields)||!fields.every(k=>nonempty(c[k]))){
      const missing=fields.filter(k=>!c||!Object.hasOwn(c,k));
      const extra=c&&typeof c==='object'?Object.keys(c).filter(k=>!fields.includes(k)):[];
      throw Error('Invalid perspective candidate; missing: '+missing.join(',')+'; unexpected: '+extra.join(','));
    }
    const s=sources.find(x=>x.ref===c.sourceRef);
    if(!s)throw Error('Unknown sourceRef');
    const selected=sourceAnchorOptions(s).find(a=>a.id===c.anchor);
    const anchor=selected?.text??c.anchor;
    if(!s.excerpt.includes(anchor))throw Error('Unanchored perspective; choose one of anchorOptions ids for the selected source');

    if(!['claimed','inferred','reported','simulated'].includes(c.status)||
      (s.kind==='speculative'&&c.status==='reported')||
      (s.kind==='simulation')!==(c.status==='simulated'))throw Error('Invalid source status for '+s.kind+' source: '+c.status+'; allowed '+(s.kind==='simulation'?'simulated':s.kind==='speculative'?'claimed or inferred':'claimed, inferred or reported'));
    const key=c.unaskedQuestion.trim().toLowerCase();
    if(seen.has(key))throw Error('Repeated perspective');
    seen.add(key);
    return {...c,anchor,evidenceStatus:s.evidenceStatus,excerptHash:s.excerptHash};
  });
}

// A model may propose a narrower executable representation, not silently replace
// the original research question. Oracle retains ownership of model validation.
export function parseOracleMapping(value,originalQuestion=""){
  if(exact(value,['status','reason'])&&value.status==='unsupported'&&nonempty(value.reason))return null;
  if(!exact(value,['status','question','assumptions','limitations'])||value.status!=='proposed'||
    !nonempty(value.question)||value.question.length>1000||!nonempty(value.limitations)||
    !value.assumptions||typeof value.assumptions!=='object'||Array.isArray(value.assumptions)||
    Object.keys(value.assumptions).length>20)throw Error('Invalid Oracle mapping');
  for(const [k,v] of Object.entries(value.assumptions)){
    if(!/^[a-zA-Z][a-zA-Z0-9.]{0,63}$/.test(k)||['constructor','prototype'].includes(k)||
      typeof v!=='number'||!Number.isFinite(v))throw Error('Invalid Oracle assumption');
  }
  // Narrow independent arithmetic check for explicitly quantified demand changes.
  // This is not a general semantic-equivalence certificate.
  const baseline=originalQuestion.match(/\bdemand\s+(?:is\s+)?(\d+(?:\.\d+)?)\s+liters? per step\b/i);
  const alternative=originalQuestion.match(/\bdemand\s+(?:is\s+)?(?:reduced|lowered|decreased)\s+to\s+(\d+(?:\.\d+)?)\s+liters? per step\b/i);
  if(baseline&&alternative&&/\breservoir\b/i.test(value.question)){
    const b=Number(baseline[1]),a=Number(alternative[1]);
    if(b>0&&a>=0&&a<=b){
      const saving=100*(b-a)/b;
      if(value.assumptions.demand!==b||Math.abs((value.assumptions.saving??-1)-saving)>1e-8)
        throw Error('Explicit demand change requires demand:'+b+' and saving:'+saving+'; reduction is dry-world inflow, NOT demand.');
    }
  }
  return {question:value.question,assumptions:value.assumptions,limitations:value.limitations};
}

// Preserve independent valid candidates after the single repair attempt. Never
// repair evidence labels or anchors by inference; reject those candidates.
export function recoverSourceDiscovery(output,sources){
  if(!exact(output,['candidates'])||!Array.isArray(output.candidates)||output.candidates.length>6)
    throw Error('Invalid source discovery output');
  const accepted=[],rejected=[],seen=new Set();
  for(const [index,item] of output.candidates.entries()){
    try{
      const [c]=parseSourceDiscovery({candidates:[item]},sources);
      const key=c.unaskedQuestion.trim().toLowerCase();
      if(seen.has(key))throw Error('Repeated perspective');
      seen.add(key);accepted.push(c);
    }catch(e){rejected.push({index,error:String(e.message).slice(0,500)});}
  }
  if(!accepted.length)throw Error('No valid perspective candidate');
  return {accepted,rejected};
}
