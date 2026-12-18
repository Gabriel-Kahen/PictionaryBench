'use strict';
// Explicit allowlist. No auth headers, paid fallback, or automatic model routing.
const {png}=require('./router');
const {setTimeout:sleep}=require('node:timers/promises');
const ovh='https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions';
const kilo='https://ai-gateway.kilo.ai/api/v1/chat/completions';
const models=Object.freeze([
  'Qwen3.5-397B-A17B','Qwen3.8-27B','Qwen3.6-27B','Qwen3.5-9B',
  'Qwen2.5-VL-72B-Instruct','Mistral-Small-3.2-24B-Instruct-2506',
  'nvidia/nemotron-3.5-super-vl:free','nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free'
]);
function provider(model){
  if(!models.includes(model)) throw Error('Model outside anonymous roster');
  return model.endsWith(':free')?'Kilo':'OVHcloud';
}

// Rolling windows. Reserve a slot before dispatch, including failed attempts.
// Separate OVHcloud queues per model. Both Kilo models share one quota.
function limiter(now=Date.now,wait=sleep){
  const queues=new Map();
  return async function reserve(model){
    const k=provider(model)==='Kilo';
    const key=k?'Kilo':model;
    const max=k?200:2,window=k?3601000:61000;
    if(!queues.has(key)) queues.set(key,[]);
    const times=queues.get(key);
    for(;;){
      const t=now();
      while(times.length && times[0]<=t-window) times.shift();
      if(times.length<max){times.push(t);return;}
      await wait(times[0]+window-t);
    }
  };
}
function anonymous({log=()=>{},reserve=limiter(),stopped=()=>false,retries=2}={}){
  const urls=new WeakMap();
  return async function ask(model,role,prompt,pixels,match){
    const name=provider(model);
    const content=[{type:'text',text:prompt}];
    if(pixels){
      if(!urls.has(pixels)) urls.set(pixels,'data:image/png;base64,'+png(pixels).toString('base64'));
      content.push({type:'image_url',image_url:{url:urls.get(pixels)}});
    }
    const payload={model,messages:[{role:'user',content}],max_tokens:role==='draw'?4096:1024,stream:false};
    // Qwen's chat template can spend the whole turn in hidden reasoning.
    let direct=model.startsWith('Qwen3.');
    const body=()=>JSON.stringify(direct?{...payload,chat_template_kwargs:{enable_thinking:false}}:payload);
    for(let attempt=0;;attempt++){
      if(stopped()) throw Error('Stopped');
      await reserve(model);
      if(stopped()) throw Error('Stopped');
      let res;
      try {
        res=await fetch(name==='Kilo'?kilo:ovh,{method:'POST',headers:{'Content-Type':'application/json'},
          redirect:'error',body:body(),signal:AbortSignal.timeout(120000)});
      }catch(err){throw Error(name+' '+(err.cause?.code||err.name));}
      if(!res.ok){
        if(direct && [400,422].includes(res.status) && attempt<retries){
          direct=false;
          continue;
        }
        if(attempt<retries && [429,502,503,504].includes(res.status)){
          const delay=Number(res.headers.get('retry-after'))||60;
          await sleep(Math.max(delay,2)*1000);
          continue;
        }
        throw Error(name+' HTTP '+res.status+' for '+model);
      }
      const data=await res.json();
      if(data.usage?.cost>0) throw Error('Unexpected reported cost, stopping');
      const choice=data.choices?.[0];
      let text=choice?.message?.content;
      const rec={match,role,model,provider:name,input:data.usage?.prompt_tokens,output:data.usage?.completion_tokens,cost:0};
      if(choice?.finish_reason==='length' && match!=='probe'){
        rec.truncated=true;
        text=role==='draw'?'{}':'PASS';
      }
      if(typeof text!=='string'||!text.trim()) throw Error(model+' no text ('+(choice?.finish_reason||'unknown')+')');
      log(rec);
      return {text:text.trim(),rec};
    }
  };
}

// Only a synthetic color swatch goes off machine. Never log arbitrary API output.
async function probe(){
  const pixels=new Uint8ClampedArray(224*224*4);
  for(let i=0;i<pixels.length;i+=4){pixels[i+2]=255;pixels[i+3]=255;}
  const ask=anonymous({retries:0});
  const results=await Promise.all(models.map(async model=>{
    const start=Date.now();
    try{
      const {text}=await ask(model,'guess','What color fills this image? Reply with just the English color name.',pixels,'probe');
      const ok=/^blue[.!]?$/i.test(text);
      console.log(model,ok?'PASS':'Unexpected answer',Date.now()-start+'ms');
      return ok;
    }catch(err){console.log(model,'FAIL',err.message);return false;}
  }));
  console.log(results.filter(Boolean).length+'/8 vision probes passed');
  if(!results.every(Boolean)) process.exitCode=1;
}
module.exports={anonymous,limiter,models,provider};
if(require.main===module) probe();
