const test = require('node:test');
const assert = require('node:assert/strict');
const Ink = require('./engine.js');

function pixel(image, x, y) {
  const start=(y*512+x)*4;
  assert.equal(image[start+3],255);
  return '#'+Buffer.from(image.subarray(start,start+3)).toString('hex');
}
const line = {tool:'line',points:[[20,20],[140,20]]};
const square = {tool:'rect',points:[[20,20],[140,140]]};
const fill = {tool:'fill',points:[[40,40]],color:'blue'};
const near = (n,m) => assert.ok(Math.abs(n-m)<1e-8,n+' != '+m);

test('path timing, setup costs, progressive rendering and interruption', () => {
  const events=Ink.plan([line,line,square,fill],0);
  near(events[0].start,.15);
  near(events[0].end,1.15);
  near(events[1].start,1.15);
  near(events[2].start,2.3);
  near(events[2].end,6.3);
  near(events[3].end,6.95);
  const middle=Ink.truncate(events, .65);
  assert.equal(middle.length,1);
  near(middle[0].points[1][0],80);
  const pixels=Ink.render(events,.65);
  assert.equal(pixel(pixels,21,20),Ink.palette.black);
  assert.equal(pixel(pixels,100,20),Ink.palette.white);
  assert.deepEqual(pixels,Ink.render(middle));
  assert.deepEqual(Ink.render(events,.4),Ink.render(middle,.4));
  near(Ink.plan([line],.65,'line')[0].start,.65);
  assert.equal(Ink.truncate(events,0).length,0);
  assert.equal(Ink.truncate(events,6.8).length,3);
});

test('fill is connected, atomic, supports all canvas edges and erase', () => {
  const commands=[square,fill,{tool:'erase',points:[[40,40],[40,80]]},
    {tool:'fill',points:[[512,512]],color:'red'}];
  const events=Ink.plan(commands,0);
  const pixels=Ink.render(events);
  assert.equal(pixel(pixels,511,511),Ink.palette.red);
  assert.equal(pixel(pixels,0,0),Ink.palette.red);
  assert.equal(pixel(pixels,20,35),Ink.palette.black);
  assert.equal(pixel(pixels,40,40),Ink.palette.white);
  assert.equal(pixel(pixels,90,90),Ink.palette.blue);
  assert.equal(pixel(Ink.render(events,events[1].end-0.01),90,90),Ink.palette.white);
  assert.equal(pixel(Ink.render(events,events[1].end),90,90),Ink.palette.blue);
});

test('closed paths and curves survive replay round-trip and seek', () => {
  const events=Ink.plan([
    {tool:'ellipse',points:[[0,0],[512,512]],width:2},
    {tool:'polygon',points:[[50,50],[120,50],[120,120]],color:'red'},
    {tool:'curve',points:[[0,0],[20,100],[100,20],[512,512]],color:'purple'},
    {tool:'pen',points:[[0,0],[50,20],[130,350]],color:'green'},
    {tool:'pen',points:[[40,150]],color:'pink'}
  ],0);
  assert.ok(Math.abs((events[0].end-.15)*120-512*Math.PI)<.1);
  for (const event of events.slice(0,2)) assert.deepEqual(event.points[0],event.points.at(-1));
  const replay=JSON.parse(JSON.stringify(events));
  for (const {start,end} of replay) {
    const time=start+(end-start)*0.57;
    const prefix=Ink.truncate(replay,time);
    assert.deepEqual(Ink.render(events,time),Ink.render(prefix));
    assert.deepEqual(Ink.render(events,start+(end-start)*.4),Ink.render(prefix,start+(end-start)*.4));
  }
  assert.equal(pixel(Ink.render(replay),40,150),Ink.palette.pink);
});

test('invalid command batches cannot create events', () => {
  for (const invalid of [
    {tool:'text'}, {tool:'constructor'}, {points:[]}, {points:[[NaN,20],[50,50]]},
    {points:[[0,-1],[50,50]]}, {points:[[513,0],[50,50]]}, {color:'constructor'},
    {color:'#111111'}, {width:0}, {width:Infinity}, {width:'6'}, {points:[[0,1,2],[0,1]]}
  ]) assert.throws(()=>Ink.plan([{...line,...invalid}],0));
  assert.throws(()=>Ink.plan(Array(65).fill(line),0));
  assert.throws(()=>Ink.plan([line],NaN));
  assert.deepEqual(Ink.plan([],0),[]);
});

test('single-pixel taps at integer coordinates remain visible', () => {
  const [tap]=Ink.plan([{tool:'pen',points:[[250,250]],width:1}],0);
  near(tap.end-tap.start,.1);
  assert.equal(pixel(Ink.render([tap]),250,250),Ink.palette.black);
});
