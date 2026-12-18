'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {play,schedule,standings,sharedDrawing,correct}=require('./game');
const {estimate}=require('./estimate');
const {openRouter}=require('./router');
const models=Object.keys(require('./models.json'));
const words=[['telescope','medium','spyglass']];
const [group]=schedule(models,words,'shared');
const game=group.games[0];
const draw=JSON.stringify({action:'replace',commands:[{tool:'rect',points:[[10,20],[490,490]]}]});
const reply=text=>({text,rec:{cost:0.01}});
test('eight-model round robin, balanced unique IDs, no self-play',()=>{
  for(const mode of ['shared','interactive']){
    const groups=schedule(models,words,mode);
    assert.equal(groups.length,mode==='shared'?8:56);
    const games=groups.flatMap(g=>g.games);
    assert.equal(new Set(games.map(g=>g.id)).size,56);
    assert.ok(games.every(g=>g.drawer!==g.guesser));
    for(const m of models) assert.equal(games.filter(g=>g.guesser===m).length,7);
  }
});
test('guessers receive only PNG input and earlier guesses, drawer sees feedback at 10s',async()=>{
  let guesses=0,draws=0;
  const r=await play(game,async(model,role,prompt,image)=>{
    if(role==='draw'){
      if(draws++) assert.match(prompt,/binoculars/);
      return reply(draw);
    }
    assert.equal(image.length,512*512*4);
    assert.doesNotMatch(prompt,/telescope|spyglass|medium|"rect"/i);
    return reply(++guesses===6?'Spyglass!':guesses===1?'PASS':'binoculars');
  });
  assert.deepEqual(r.guesses.map(g=>g.time),[2,4,6,8,10,12]);
  assert.equal(r.score,80);
  assert.equal(r.events[0].end,10);
  assert.equal(r.events[1].end,12);
  assert.equal(draws,2);
  assert.equal(r.guesses[0].pass,true);
  assert.equal(correct('telescope or spyglass',game.word),false);
});
test('timeouts, passes, one retry for invalid plans and error exclusions',async()=>{
  const r=await play(game,async(_,role)=>reply(role==='draw'?'oops':'PASS'));
  assert.equal(r.guesses.length,30);
  assert.equal(r.calls.length,42);
  assert.equal(r.status,'timeout');
  const error=await play(game,async()=>{throw Error('offline');});
  assert.equal(error.status,'error');
  assert.equal(standings([r,error]).find(x=>x.model===game.drawer).drawn,1);
});
test('shared drawing charges exactly once across seven matches',async()=>{
  const ask=async(_,role)=>reply(role==='draw'?draw:'telescope');
  const shared=await sharedDrawing(group,ask);
  const results=await Promise.all(group.games.map(g=>play(g,ask,{shared})));
  assert.equal(results.reduce((s,r)=>s+r.cost,0).toFixed(3),'0.080');
  assert.ok(results.every(r=>r.calls.length===1&&r.score===96.67));
});
test('OpenRouter transport sends a PNG, accounts for spend and stops new calls',async t=>{
  const ledger={spent:0},calls=[];
  t.mock.method(global,'fetch',async(url,opts)=>{
    const body=JSON.parse(opts.body);
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    assert.match(body.messages[0].content[1].image_url.url,/^data:image\/png;base64,iVBOR/);
    return Response.json({choices:[{message:{content:'cat'}}],usage:{cost:0.01}});
  });
  const ask=openRouter('mock',ledger,0.01,r=>calls.push(r));
  assert.equal((await ask('m','guess','guess',new Uint8ClampedArray(512*512*4),'a')).text,'cat');
  await assert.rejects(ask('m','guess','guess',null,'a'),/Budget/);
  assert.equal(calls.length,1);
});
test('cost estimates match simulated cadence',()=>{
  const rates=require('./models.json');
  assert.equal(estimate(rates,10,2,60,'interactive').requests,20160);
  assert.equal(estimate(rates,10,2,20,'shared').draws,80);
});
test('offline demo produces self-contained replays with safe embedded JSON',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pictionary-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const games=await require('./demo')();
  assert.ok(games.every(r=>r.status==='solved'&&r.events.length>4));
  games[0].target='</script><script>alert(1)</script>';
  require('./cli').report(dir,games);
  const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
  assert.ok(!html.includes(games[0].target)&&!html.includes('/*ENGINE*/')&&!html.includes('/*DATA*/'));
  for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script);
});
test('CLI resumes without replaying completed matches and keeps a cumulative spend log',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pictionary-run-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const prices=path.join(dir,'models.json');
  fs.writeFileSync(prices,JSON.stringify({a:[1,2],b:[1,2]}));
  const mock=path.join(dir,'mock.cjs');
  fs.writeFileSync(mock,`global.fetch=async(url,options)=>{
    if(url.endsWith('/models')) return Response.json({data:['a','b'].map(id=>({id,architecture:{input_modalities:['image'],output_modalities:['text']},pricing:{prompt:'0.000001',completion:'0.000002'}}))});
    const req=JSON.parse(options.body);
    return Response.json({usage:{cost:0.01},choices:[{message:{content:req.max_tokens===128?'basketball':${JSON.stringify(draw)}}}]});
  }`);
  const run=budget=>require('node:child_process').spawnSync(process.execPath,['-r',mock,path.join(__dirname,'cli.js'),'run','--models',prices,'--budget',budget],{cwd:dir,env:{OPENROUTER_API_KEY:'mock'},encoding:'utf8'});
  const first=run('0.02');
  assert.match(first.stderr,/Budget reached/);
  const second=run('1');
  assert.equal(second.status,0,second.stderr);
  const out=path.join(dir,'runs/bench');
  assert.equal(fs.readFileSync(path.join(out,'usage.jsonl'),'utf8').trim().split('\n').length,4);
  assert.equal(fs.readdirSync(out).filter(s=>s.endsWith('.replay.json')).length,2);
});
