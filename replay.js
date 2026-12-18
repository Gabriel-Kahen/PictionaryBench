// Same timeline in Node, the bundled viewer and standalone browser renderers.
(function(root, factory) {
  'use strict';
  if (typeof module==='object' && module.exports) module.exports=factory(require('./engine'));
  else root.PictionaryReplay=factory(root.Ink);
})(globalThis, function(Ink) {
  'use strict';
  const numeric = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi
  const short = x => typeof x==='string' && x.length<=512
  function roster(m) {
    if (m.version===2) return m.players
    return [{model:m.guesser,guesses:m.guesses,score:m.score,solvedAt:m.guesses.find(g=>g.correct)?.time??null}]
  }
  function valid(m) {
    if (!m || ![1,2].includes(m.version) || !numeric(m.duration,0,600) || !numeric(m.limit,1,600) || m.duration>m.limit
        || ![m.drawer,m.target,m.category].every(short)
        || !['error','timeout','solved'].includes(m.status)
        || !(m.score==null || numeric(m.score,0,100)) || !(m.cost==null || numeric(m.cost,0,1e6))
        || !Array.isArray(m.events) || m.events.length>6000) return false
    const list=m.version===2?m.players:[{model:m.guesser,guesses:m.guesses}]
    if (!Array.isArray(list) || list.length<1 || list.length>128 || !list.every(p=>
        p && short(p.model) && (p.score==null || numeric(p.score,0,100))
        && (p.solvedAt==null || numeric(p.solvedAt,0,m.duration))
        && Array.isArray(p.guesses) && p.guesses.length<=600
        && p.guesses.every((g,i)=>g && numeric(g.time,i?p.guesses[i-1].time:0,m.duration) && short(g.text) && typeof g.correct==='boolean'))) return false
    let distance=0, end=0
    for (const e of m.events) {
      if (!e || !numeric(e.start,end,600) || !numeric(e.end,e.start,m.duration) ||
          !numeric(e.width,1,32) || !Object.values(Ink.palette).includes(e.color) ||
          !['line','pen','curve','rect','ellipse','polygon','erase','fill'].includes(e.tool) ||
          !Array.isArray(e.points) || e.points.length<1 || e.points.length>200) return false
      end=e.end
      let prev
      for (const p of e.points) {
        if (!Array.isArray(p) || p.length!==2 || !p.every(v=>numeric(v,0,512))) return false
        if (prev) distance+=Math.hypot(p[0]-prev[0],p[1]-prev[1])
        prev=p
      }
      if (e.tool==='fill') distance+=60
      if (distance>m.limit*120+1) return false
    }
    return true
  }

  // Keep caller-owned data and the internal timeline independent. Freeze shared
  // event geometry once, rather than copying every point at video frame rate.
  function freeze(value) {
    if (value && typeof value==='object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const item of Object.values(value)) freeze(item);
    }
    return value;
  }

  function create(record) {
    if (!valid(record)) throw new TypeError('Invalid replay or unsupported replay version');
    const m=freeze(structuredClone(record));
    const list=roster(m);
    const duration=m.duration;
    function at(seconds,{reveal}={}) {
      if (!Number.isFinite(seconds)) throw new TypeError('Expected finite seconds');
      const time=Math.min(duration,Math.max(0,seconds));
      const done=time===duration;
      const visible=reveal??done;
      const players=list.map(p=>{
        const guesses=[];
        for (const g of p.guesses) {
          if (g.time>time) break;
          guesses.push(!visible && g.correct ? {...g,text:null} : g);
        }
        const solvedAt=p.solvedAt!=null && p.solvedAt<=time ? p.solvedAt : null;
        const status=solvedAt!=null?'solved':done?m.status==='error'?'error':'timeout':'guessing';
        return {model:p.model,guesses,lastGuess:guesses.at(-1)??null,solvedAt,status,
          score:solvedAt==null?0:p.score??0};
      });
      const strokes=Ink.truncate(m.events,time);
      const active=m.events.find(e=>e.start<=time && time<e.end);
      const pen=active?{
        tool:active.tool,color:active.color,width:active.width,
        position:active.tool==='fill'||time===active.start?active.points[0]:strokes.at(-1).points.at(-1)
      }:null;
      const mean=players.reduce((sum,p)=>sum+p.score,0)/players.length;
      return freeze({
        id:m.id,mode:m.mode,demo:!!m.demo,drawer:m.drawer,category:m.category,
        time,duration,limit:m.limit,done,status:done?m.status:'playing',
        target:visible?m.target:null,cost:done?m.cost??null:null,
        players,solvedCount:players.filter(p=>p.solvedAt!=null).length,
        score:done?m.score:Math.round(mean*100)/100,
        canvas:{width:512,height:512,strokes,pen}
      });
    }

    // The clock belongs to the consumer. A random-access read or video export
    // must never move a viewer's playhead.
    let current=at(0);
    function seek(seconds,options) { current=at(seconds,options); return current; }
    function advance(delta,options) {
      if (!Number.isFinite(delta)) throw new TypeError('Expected finite delta');
      return seek(current.time+delta,options);
    }
    function* frames({fps=30,hold=1,reveal}={}) {
      if (!Number.isFinite(fps)||fps<=0||fps>1000||!Number.isFinite(hold)||hold<0||hold>600)
        throw new RangeError('Invalid frame rate or hold duration');
      const end=Math.ceil(duration*fps);
      const count=end+Math.max(1,Math.ceil(hold*fps));
      for (let index=0;index<count;index++) {
        const pts=index/fps;
        yield {index,pts,state:at(index>=end?duration:pts,{reveal})};
      }
    }
    return Object.freeze({duration,at,seek,advance,frames,get current(){return current;}});
  }

  // Optional reference renderer. Consumers may render the timed paths themselves.
  function rgba(state) { return Ink.render(state.canvas.strokes); }
  return Object.freeze({create,valid,rgba});
});
