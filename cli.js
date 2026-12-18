#!/usr/bin/env node
'use strict';
const fs=require('node:fs'), path=require('node:path');
const {parseArgs}=require('node:util');
const {schedule,play,sharedDrawing,standings}=require('./game');
const {playParty}=require('./party');
const {compare,estimate}=require('./estimate');
const free=require('./anonymous');
const {catalog,openRouter}=require('./router');
const read=file=>fs.readFileSync(file,'utf8');
const json=file=>JSON.parse(read(file));
const local=file=>path.join(__dirname,file);
function save(file,value){
  fs.writeFileSync(file+'.tmp',typeof value==='string'?value:JSON.stringify(value,null,2)+'\n');
  fs.renameSync(file+'.tmp',file);
}
function report(folder,results){
  const rankings=standings(results);
  save(path.join(folder,'leaderboard.json'),rankings);
  const template=read(local('viewer.html'));
  const data=JSON.stringify(results).replaceAll('<','\\u003c');
  save(path.join(folder,'index.html'),template.replace('/*ENGINE*/',()=>read(local('engine.js'))).replace('/*REPLAY*/',()=>read(local('replay.js'))).replace('/*DATA*/',()=>data));
  console.table(rankings);
  console.log('Replay viewer:',path.resolve(folder,'index.html'));
}
function existing(folder){
  return fs.readdirSync(folder).sort().filter(f=>f.endsWith('.replay.json')).map(f=>json(path.join(folder,f)));
}
function integer(v,max){
  const n=Number(v);
  if(!Number.isInteger(n)||n<1||n>max) throw Error('Expected integer 1..'+max+', got '+v);
  return n;
}
function anonymousEstimate(prices,words,interval,size){
  const n=free.models.length;
  const k=free.models.filter(m=>free.provider(m)==='Kilo').length;
  console.log('Anonymous party estimate ($0). All guessers active for the shown duration.');
  console.log('Quota hours assume sustained throughput, excluding latency, retries and downtime.');
  console.table([10,20,40,60].map(target=>{
    const seconds=Math.ceil(target/interval)*interval;
    const {games,requests}=estimate(prices,words,interval,seconds,'party',size);
    const perModel=requests/n;
    const kilo=perModel*k/200,ovh=perModel/120;
    return {seconds,games,requests,kiloRequests:perModel*k,ovhPerModel:perModel,
      quotaHours:+Math.max(kilo,ovh).toFixed(2)};
  }));
}
async function main(){
  const {values:o,positionals:[cmd]}=parseArgs({allowPositionals:true,options:{
    ...Object.fromEntries(['words','bank','models','mode','out','interval','budget','jobs','size'].map(k=>[k,{type:'string'}])),
    live:{type:'boolean'},anonymous:{type:'boolean'}
  }});
  if(!['run','estimate','demo','report'].includes(cmd)){
    console.log('node cli.js demo | estimate [--live|--anonymous] | run (--budget USD | --anonymous) | report --out DIRECTORY\nOptions: --mode party|interactive|shared --size 224|512 --words 1 --interval 2 --jobs 1 --out DIR --models FILE --bank FILE');
    return;
  }
  if(o.anonymous && (o.live||o.models!==undefined||o.budget!==undefined||o.mode!==undefined&&o.mode!=='party'))
    throw Error('--anonymous uses a fixed party roster. Omit --live, --models and --budget.');
  const folder=o.out??('runs/'+(cmd==='demo'?'demo':o.anonymous?'anonymous':'bench'));
  const file=name=>path.join(folder,name);
  if(cmd==='report') return report(folder,existing(folder));
  if(cmd==='demo'){
    const results=await require('./party-demo')();
    fs.mkdirSync(folder,{recursive:true});
    if(fs.existsSync(file('run.json'))) throw Error('Use a separate demo folder');
    for(const r of results) save(file(r.id+'.replay.json'),r);
    return report(folder,results);
  }
  const prices=o.anonymous?Object.fromEntries(free.models.map(m=>[m,[0,0]])):json(o.models??local('models.json'));
  const models=Object.keys(prices);
  if(models.length<2||Object.values(prices).some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||v<0))) throw Error('Provide 2+ model IDs with price pairs');
  const bank=json(o.bank??local('words.json'));
  const words=bank.slice(0,integer(o.words??1,bank.length));
  if(!words.length||words.some(row=>!Array.isArray(row)||row.length<2||row.some(v=>typeof v!=='string'||!v.trim()))) throw Error('Invalid word bank');
  const interval=integer(o.interval??2,60),mode=o.mode??'party',jobs=integer(o.jobs??1,32);
  const size=Number(o.size??(mode==='party'?224:512));
  if(![224,512].includes(size)||(mode!=='party'&&size!==512)) throw Error('Choose 224 or 512. Only party mode accepts 224.');
  if(60%interval||!['party','interactive','shared'].includes(mode)) throw Error('Interval must divide 60. Choose party, interactive or shared.');
  if(cmd==='estimate') return o.anonymous?anonymousEstimate(prices,words.length,interval,size)
    :compare(o.live?await catalog(models):prices,words.length,interval,size);
  const budget=Number(o.budget);
  if(!o.anonymous&&(!Number.isFinite(budget)||budget<=0)) throw Error('Set --budget to a positive USD stopping threshold');
  if(!o.anonymous&&!process.env.OPENROUTER_API_KEY) throw Error('Set OPENROUTER_API_KEY in your environment.');
  const rates=o.anonymous?prices:await catalog(models);
  if(o.anonymous) anonymousEstimate(prices,words.length,interval,size);
  else compare(rates,words.length,interval,size);
  const config=mode==='party'?{version:2,models,words,interval,mode,size}:{version:1,models,words,interval,mode};
  if(o.anonymous) config.anonymous=true;
  fs.mkdirSync(folder,{recursive:true});
  if(fs.existsSync(file('run.json'))){
    if(JSON.stringify(config)!==JSON.stringify(json(file('run.json')))) throw Error('Different run settings. Choose a new --out.');
  }else{
    if(fs.readdirSync(folder).length) throw Error('Choose an empty --out');
    save(file('run.json'),config);
    save(file('prices.json'),rates);
  }
  const log=file('usage.jsonl');
  const history=fs.existsSync(log)?read(log).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)):[];
  if(history.some(r=>!Number.isFinite(r.cost))) throw Error('Unknown prior cost. Check OpenRouter before starting a new run.');
  const ledger={spent:history.reduce((s,r)=>s+r.cost,0)};
  const record=rec=>fs.appendFileSync(log,JSON.stringify(rec)+'\n');
  const ask=o.anonymous?free.anonymous({log:record,stopped:()=>!!ledger.stop})
    :openRouter(process.env.OPENROUTER_API_KEY,ledger,budget,record);
  const groups=schedule(models,words,mode);
  let cursor=0;
  const stop=()=>{ledger.stop='Interrupted';};
  process.once('SIGINT',stop);
  async function worker(){
    while(cursor<groups.length&&!ledger.stop){
      const group=groups[cursor++];
      let shared=null;
      for(const game of group.games){
        if(ledger.stop) return;
        const dest=file(game.id+'.replay.json');
        if(fs.existsSync(dest)&&json(dest).status!=='error') continue;
        if(mode==='shared'&&!shared){
          const cache=file(group.id+'.drawing.json');
          if(fs.existsSync(cache)) shared=json(cache);
          else{
            try{shared=await sharedDrawing(group,ask);save(cache,shared);}
            catch(e){ledger.stop=e.message;return;}
          }
        }
        const match=mode==='party'?playParty:play;
        const r=await match(game,ask,{interval,size,shared,checkpoint:state=>save(dest,state)});
        console.log(r.id,r.status,r.score,'spent $'+ledger.spent.toFixed(4));
        if(r.status==='error') {ledger.stop??=r.error;return;}
      }
    }
  }
  await Promise.all(Array.from({length:jobs},worker));
  process.off('SIGINT',stop);
  report(folder,existing(folder));
  if(ledger.stop) throw Error(ledger.stop+'. Finished games saved. Rerun to resume.');
}
if(require.main===module) main().catch(err=>{console.error(err.message);process.exitCode=1;});
module.exports={report};
