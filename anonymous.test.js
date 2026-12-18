'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {models,limiter,provider,anonymous}=require('./anonymous');

test('anonymous limiter separates OVHcloud models and shares the Kilo quota',async()=>{
  const ovh=models.filter(m=>provider(m)==='OVHcloud');
  const kilo=models.filter(m=>provider(m)==='Kilo');
  assert.equal(ovh.length,6);
  assert.equal(kilo.length,2);
  let clock=0;
  const reserve=limiter(()=>clock,async delay=>{clock+=delay;});
  await reserve(ovh[0]);
  await reserve(ovh[0]);
  await reserve(ovh[1]);
  assert.equal(clock,0);
  await reserve(ovh[0]);
  assert.ok(clock>=60000);
  const start=clock;
  for(let i=0;i<200;i++) await reserve(kilo[i%2]);
  assert.equal(clock,start);
  await reserve(kilo[0]);
  assert.ok(clock-start>=3600000);
});

test('anonymous transport rejects unknown routes and never falls back on auth failures',async t=>{
  let calls=0;
  t.mock.method(global,'fetch',async()=>{
    calls++;
    return new Response('denied',{status:401});
  });
  const ask=anonymous();
  await assert.rejects(ask('any-other-model:free','guess','test'));
  assert.equal(calls,0);
  await assert.rejects(ask(models[0],'guess','test'),/401/);
  assert.equal(calls,1);
});

test('100 distinct words in five balanced categories with a 72-hour quota scenario',()=>{
  const bank=require('./words.json');
  assert.equal(new Set(bank.map(r=>r[0])).size,100);
  assert.equal(bank.length,100);
  for(const category of ['easy','medium','hard','abstract','phrase'])
    assert.equal(bank.filter(r=>r[1]===category).length,20);
  const result=spawnSync(process.execPath,[path.join(__dirname,'cli.js'),'estimate','--anonymous','--words','100'],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/57600.*14400.*7200.*72/);
});

test('one mocked anonymous word makes eight replays without credentials or OpenRouter',t=>{
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'pictionary-anon-'));
  t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
  const fixture=path.join(cwd,'fixture.cjs');
  fs.writeFileSync(fixture,`
    const assert=require('node:assert/strict');
    const free=require(${JSON.stringify(require.resolve('./anonymous'))});
    const original=free.anonymous;
    free.anonymous=options=>original({...options,reserve:async()=>{}});
    global.fetch=async(url,options)=>{
      const body=JSON.parse(options.body);
      const host=new URL(url).hostname;
      assert.equal(host,free.provider(body.model)==='Kilo'?'ai-gateway.kilo.ai':'oai.endpoints.kepler.ai.cloud.ovh.net');
      assert.equal(new Headers(options.headers).has('Authorization'),false);
      const content=body.messages[0].content;
      const text=content.length===2?'basketball':JSON.stringify({action:'append',commands:[{tool:'line',points:[[30,20],[250,120]]}]});
      return Response.json({choices:[{message:{content:text}}]});
    };`);
  const run=(...args)=>spawnSync(process.execPath,['--require',fixture,path.join(__dirname,'cli.js'),'run','--anonymous',...args],
    {cwd,env:{},encoding:'utf8',timeout:10000});
  for(const flag of [['--mode','shared'],['--models','models.json'],['--budget','1'],['--live']])
    assert.match(run(...flag).stderr,/fixed party roster/);
  const result=run('--jobs','2');
  assert.equal(result.status,0,result.stderr);
  const out=path.join(cwd,'runs/anonymous');
  const replays=fs.readdirSync(out).filter(f=>f.endsWith('.replay.json'));
  assert.equal(replays.length,8);
  for(const f of replays){
    const game=JSON.parse(fs.readFileSync(path.join(out,f),'utf8'));
    assert.equal(game.status,'solved');
    assert.equal(game.players.length,7);
    assert.equal(game.cost,0);
  }
  assert.equal(run().status,0);
  assert.equal(fs.readFileSync(path.join(out,'usage.jsonl'),'utf8').trim().split('\n').length,64);
});

test('truncated model outputs use the slot, never partial guesses or commands',async t=>{
  t.mock.method(global,'fetch',async()=>Response.json({
    choices:[{message:{content:null},finish_reason:'length'}],usage:{completion_tokens:1024}
  }));
  const ask=anonymous({reserve:async()=>{}});
  const answer=await ask(models[0],'guess','guess',null,'pilot');
  assert.equal(answer.text,'PASS');
  assert.equal(answer.rec.truncated,true);
  assert.equal((await ask(models[0],'draw','draw',null,'pilot')).text,'{}');
  await assert.rejects(ask(models[0],'guess','guess',null,'probe'),/length/);
});
