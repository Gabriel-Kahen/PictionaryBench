'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {playParty,resize}=require('./party');
const {schedule,standings}=require('./game');
const {png}=require('./router');
const {estimate}=require('./estimate');
const prices=require('./frontier.json');
const models=Object.keys(prices);
const groups=schedule(models,[['piano','easy','pianoforte']],'party');
const game=groups[0].games[0];
const plan=JSON.stringify({action:'replace',commands:[{tool:'rect',points:[[50,60],[490,500]]}]});
const reply=(model,text)=>({text,rec:{model,cost:0.01}});
test('one room per drawer, excluding self, 56 guesser slots per word',()=>{
  assert.equal(groups.length,8);
  const games=groups.flatMap(g=>g.games);
  assert.deepEqual(games.map(g=>g.drawer),models);
  for(const g of games) assert.deepEqual(g.guessers,models.filter(m=>m!==g.drawer));
  assert.equal(estimate(prices,1,2,20,'party').requests,576);
});
test('concurrent guessing is private, tied and synchronized before feedback',async()=>{
  const frames=[],prompts=[],counts=Array(7).fill(0);
  const r=await playParty(game,async(model,role,prompt,frame)=>{
    if(role==='draw'){
      prompts.push(prompt);
      return reply(model,plan);
    }
    const i=game.guessers.indexOf(model);
    const turn=counts[i]++;
    if(!turn) {
      frames.push(frame);
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(frames.length,7);
    }
    assert.doesNotMatch(prompt,/piano|easy/i);
    for(let j=0;j<7;j++) if(j!==i) assert.ok(!prompt.includes('miss'+j));
    return reply(model,i<2?'pianoforte':turn===5?'piano':'miss'+i);
  });
  assert.equal(r.error,undefined);
  assert.equal(r.status,'solved');
  assert.equal(new Set(frames).size,1);
  assert.equal(frames[0].length,224*224*4);
  assert.deepEqual(counts,[1,1,6,6,6,6,6]);
  assert.equal(r.duration,12);
  assert.equal(r.players[0].score,r.players[1].score);
  assert.equal(r.score,84.76);
  assert.equal(prompts.length,2);
  assert.match(prompts[1],/miss2.*miss6/);
  assert.doesNotMatch(prompts[1],/pianoforte/);
  assert.equal(r.events[0].end,10);
  assert.equal(r.events[1].end,12);
  assert.equal(r.cost.toFixed(2),'0.34');
});
test('a timeout retains each partial success for both roles',async()=>{
  const r=await playParty(game,async(model,role)=>reply(model,role==='draw'?plan:model===models[1]?'piano':'PASS'));
  assert.equal(r.status,'timeout');
  assert.equal(r.duration,60);
  assert.equal(r.players[2].guesses.length,30);
  assert.equal(r.players[1].score,0);
  const board=standings([r]);
  assert.equal(board.find(row=>row.model===models[0]).drawing,13.81);
  assert.equal(board.find(row=>row.model===models[1]).guessing,96.67);
});
test('a failed provider cannot leave the tick half-scored',async()=>{
  const r=await playParty(game,async(model,role)=>{
    if(model===models[1]) throw Error('offline');
    return reply(model,role==='draw'?plan:'piano');
  });
  assert.equal(r.status,'error');
  assert.equal(r.calls.length,7);
  assert.ok(r.players.every(p=>p.guesses.length===0));
  assert.ok(standings([r]).every(row=>row.guessing===null));
});
test('224px image encoding preserves color and the original frame',()=>{
  const frame=new Uint8ClampedArray(512*512*4).fill(255);
  frame[0]=0;
  const small=resize(frame,224);
  assert.equal(small[0],206);
  assert.equal(small.at(-1),255);
  assert.equal(resize(frame,512),frame);
  const bytes=png(small);
  assert.equal(bytes.readUInt32BE(16),224);
  assert.equal(bytes.readUInt32BE(20),224);
});
test('scripted replays contain seven timed guess histories and full-resolution events',async()=>{
  const matches=await require('./party-demo')();
  for(const m of matches){
    assert.equal(m.status,'solved');
    assert.equal(m.players.length,7);
    assert.equal(m.duration,Math.max(...m.players.map(p=>p.solvedAt)));
    assert.ok(m.events.length>=6);
    assert.ok(m.players.every(p=>p.guesses.at(-1).correct && p.guesses.every((g,i)=>g.time===(i+1)*2)));
  }
});
