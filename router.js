'use strict';
const {deflateSync, crc32} = require('node:zlib');
const base = 'https://openrouter.ai/api/v1';
function u32(n) { const b=Buffer.alloc(4); b.writeUInt32BE(n); return b; }
function chunk(name, bytes) {
  const data = Buffer.concat([Buffer.from(name), bytes]);
  return Buffer.concat([u32(bytes.length), data, u32(crc32(data))]);
}
function png(pixels) {
  const size=Math.sqrt(pixels.length/4),stride=size*4;
  if(![224,512].includes(size)) throw Error('Unexpected frame dimensions');
  const rows = Buffer.alloc(size*(stride+1));
  for (let y=0;y<size;y++) rows.set(pixels.subarray(y*stride,(y+1)*stride),y*(stride+1)+1);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([u32(size),u32(size),Buffer.from([8,6,0,0,0])])),
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))
  ]);
}
async function catalog(ids) {
  const res = await fetch(base+'/models',{signal:AbortSignal.timeout(20000)});
  if(!res.ok) throw Error('Catalog HTTP '+res.status);
  const {data}=await res.json();
  return Object.fromEntries(ids.map(id=>{
    const m=data.find(i=>i.id===id);
    if(!m?.architecture?.input_modalities?.includes('image') ||
       !m.architecture.output_modalities.includes('text')) throw Error('Missing vision/text model: '+id);
    const rates=[m.pricing.prompt,m.pricing.completion].map(v=>Number(v)*1e6);
    if(!rates.every(n=>Number.isFinite(n)&&n>=0)) throw Error('Unexpected pricing: '+id);
    return [id,rates];
  }));
}
const sleep = ms=>new Promise(resolve=>setTimeout(resolve,ms));
function openRouter(key, ledger, budget, log) {
  const urls=new WeakMap();
  return async function ask(model,role,prompt,pixels,match) {
    const content=[{type:'text',text:prompt}];
    if(pixels){
      if(!urls.has(pixels)) urls.set(pixels,'data:image/png;base64,'+png(pixels).toString('base64'));
      content.push({type:'image_url',image_url:{url:urls.get(pixels)}});
    }
    const body=JSON.stringify({model,messages:[{role:'user',content}],stream:false,
      max_tokens:role==='draw'?2400:128,reasoning:{enabled:false}});
    for(let retry=0; ;retry++){
      if(ledger.stop || ledger.spent>=budget) throw Error(ledger.stop || 'Budget reached');
      const res=await fetch(base+'/chat/completions',{
        method:'POST',body,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        signal:AbortSignal.timeout(120000)
      });
      if(res.status===429 && retry<2){
        await sleep(Math.min(60000,Math.max(1000,Number(res.headers.get('retry-after'))*1000||2000*2**retry)));
        continue;
      }
      if(!res.ok) throw Error('OpenRouter HTTP '+res.status+' for '+model);
      const data=await res.json();
      const rec={match,role,model,provider:data.provider,id:data.id,
        input:data.usage?.prompt_tokens,output:data.usage?.completion_tokens,cost:data.usage?.cost??null};
      if(!Number.isFinite(rec.cost) || rec.cost<0) ledger.stop='Missing usage.cost, check OpenRouter activity';
      else ledger.spent+=rec.cost;
      log(rec);
      if(ledger.stop) throw Error(ledger.stop);
      const text=data.choices?.[0]?.message?.content;
      if(typeof text!=='string') throw Error('No text response from '+model);
      return {text:text.trim(),rec};
    }
  };
}
module.exports={openRouter,png,catalog};
