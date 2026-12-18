'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const vm=require('node:vm');
const Ink=require('./engine');
const Replay=require('./replay');
const demo=require('./party-demo')();

test('an arbitrary seek is independent of the playhead and source mutations',async()=>{
  const m=structuredClone((await demo)[0]);
  const r=Replay.create(m);
  const first=r.seek(5.5);
  assert.ok(first.canvas.pen);
  assert.deepEqual(first.canvas.pen.position,first.canvas.strokes.at(-1).points.at(-1));
  assert.ok(first.canvas.strokes.every(e=>e.end<=5.5));
  m.events.length=0;
  assert.throws(()=>first.canvas.strokes[0].points[0][0]=123,TypeError);
  assert.equal(r.at(100).done,true);
  assert.equal(r.current,first);
  assert.equal(r.advance(5).time,10.5);
  assert.deepEqual(r.advance(-5),first);
  assert.equal(r.seek(-2).time,0);
  assert.throws(()=>r.at(NaN));
});

test('ties, history, and points appear together without revealing the answer',async()=>{
  const m=(await demo)[0],r=Replay.create(m);
  const time=m.players.find((p,i,all)=>all.some((q,j)=>i!==j&&q.solvedAt===p.solvedAt)).solvedAt;
  const now=r.at(time),before=r.at(time-0.001);
  assert.ok(now.solvedCount-before.solvedCount>=2);
  assert.equal(now.target,null);
  assert.equal(now.cost,null);
  assert.equal(now.status,'playing');
  for(const p of now.players){
    assert.ok(p.guesses.every(g=>g.time<=time));
    if(p.solvedAt!==null){
      assert.equal(p.lastGuess.text,null);
      assert.equal(p.lastGuess.correct,true);
    }else assert.equal(p.score,0);
  }
  assert.equal(r.at(time,{reveal:true}).target,m.target);
  const end=r.at(m.duration);
  assert.equal(end.score,m.score);
  assert.equal(end.solvedCount,7);
  assert.equal(end.target,m.target);
  assert.equal(r.at(m.duration,{reveal:false}).target,null);
  assert.equal(r.at(0).solvedCount,0);
});

test('arbitrary fractional frames and flood fills match the original raster byte for byte',async()=>{
  for(const m of await demo){
    const r=Replay.create(JSON.parse(JSON.stringify(m)));
    for(const t of [0,0.15,2.49,5.25,12.7,m.duration,...m.events.flatMap(e=>[e.start,e.end-0.001,e.end])]){
      assert.deepEqual(Replay.rgba(r.at(t)),Ink.render(m.events,t));
    }
  }
});

test('export samples integer frame indices and holds the final state without moving playback',async()=>{
  const r=Replay.create((await demo)[0]);
  r.seek(3);
  for(const fps of [24,29.97,60]){
    let count=0,last;
    for(const f of r.frames({fps,hold:0.5})){
      assert.equal(f.index,count++);
      assert.equal(f.pts,f.index/fps);
      last=f;
    }
    assert.equal(count,Math.ceil(r.duration*fps)+Math.ceil(fps*0.5));
    assert.equal(last.state.done,true);
    assert.equal(r.current.time,3);
  }
  assert.throws(()=>r.frames({fps:0}).next(),RangeError);
});

test('v1, timeout, partial-error and malformed files',async()=>{
  const [legacy]=await require('./demo')();
  const r=Replay.create(legacy);
  assert.equal(r.current.players[0].model,legacy.guesser);
  assert.equal(r.at(r.duration).solvedCount,1);
  const timed={...legacy,status:'timeout',score:0,guesses:[]};
  assert.equal(Replay.create(timed).at(timed.duration).players[0].status,'timeout');
  const failed={...timed,status:'error',events:[],duration:0};
  assert.equal(Replay.create(failed).current.status,'error');
  assert.throws(()=>Replay.create({...failed,version:99}),/Invalid replay/);
  assert.throws(()=>Replay.create({...timed,events:[{tool:'unknown'}]}));
});

test('the generated viewer uses the same portable timeline as Node',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'replay-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const matches=await demo;
  require('./cli').report(dir,matches);
  const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const scope=vm.createContext({structuredClone});
  vm.runInContext(scripts[0][1],scope);
  const [m]=matches;
  const js=scope.PictionaryReplay.create(m);
  assert.equal(JSON.stringify(js.at(16)),JSON.stringify(Replay.create(m).at(16)));
  assert.ok(scripts[1][1].includes('PictionaryReplay.create(match)'));
});
