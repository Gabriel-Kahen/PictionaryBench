'use strict';
const Ink=require('./engine');
const {limit,update,draw,guessPrompt,normalize,correct}=require('./game');

// A 512:224 area filter keeps narrow strokes visible. Work in integer subpixels
// so all players get the same reproducible colors, independent of host graphics.
function resize(pixels,size){
  if(size===512) return pixels;
  if(size!==224) throw Error('Supported guesser frame sizes are 224 and 512');
  const small=new Uint8ClampedArray(size*size*4);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    const left=x*16,top=y*16;
    let red=0,green=0,blue=0;
    for(let j=Math.floor(top/7);j*7<top+16;j++){
      const h=Math.min((j+1)*7,top+16)-Math.max(j*7,top);
      for(let i=Math.floor(left/7);i*7<left+16;i++){
        const weight=h*(Math.min((i+1)*7,left+16)-Math.max(i*7,left));
        const src=(j*512+i)*4;
        red+=weight*pixels[src];
        green+=weight*pixels[src+1];
        blue+=weight*pixels[src+2];
      }
    }
    const dst=(y*size+x)*4;
    small[dst]=red/256; small[dst+1]=green/256; small[dst+2]=blue/256; small[dst+3]=255;
  }
  return small;
}

async function playParty(game,ask,{interval=2,size=224,demo=false,checkpoint=()=>{}}={}){
  const {id,drawer,guessers,word}=game;
  if(!guessers.length||new Set([drawer,...guessers]).size!==guessers.length+1)
    throw Error('Each participant must be a distinct model');
  const players=guessers.map(model=>({model,guesses:[],solvedAt:null,score:0}));
  const r={version:2,mode:'party',id,drawer,players,target:word[0],category:word[1],aliases:word.slice(2),
    interval,size,demo,limit,duration:0,status:'error',score:0,events:[],calls:[],decisions:[],cost:0};
  let queue=[],feedback=[];
  function snapshot(){
    r.events=Ink.truncate(queue,r.duration);
    r.score=Math.round(players.reduce((sum,p)=>sum+p.score,0)*100/players.length)/100;
    r.cost=r.calls.reduce((sum,c)=>sum+c.cost,0);
    checkpoint(r);
  }
  try{
    for(let time=0;time<=limit;time++){
      r.duration=time;
      if(time && time%interval===0){
        // Render once. Collect the whole tick before updating any player's state.
        // A fast API response cannot affect another model's prompt, frame or score.
        const frame=resize(Ink.render(queue,time),size);
        const active=players.filter(p=>p.solvedAt===null);
        const batch=await Promise.allSettled(active.map(async p=>
          ask(p.model,'guess',guessPrompt(p.guesses),frame,id)));
        for(const result of batch) if(result.status==='fulfilled') r.calls.push({...result.value.rec,time});
        const failure=batch.find(result=>result.status==='rejected');
        if(failure) throw failure.reason;
        for(const [i,p] of active.entries()){
          const answer=batch[i].value.text.trim();
          const pass=!answer||normalize(answer)==='pass';
          const hit=!pass&&correct(answer,word);
          const g={time,text:pass?'PASS':answer.slice(0,100),pass,correct:hit};
          p.guesses.push(g);
          if(hit){
            p.solvedAt=time;
            p.score=Math.round(10000*(1-time/limit))/100;
          }else if(!pass) feedback.push(g);
        }
        if(players.every(p=>p.solvedAt!==null)){
          r.status='solved';
          break;
        }
      }
      if(time<limit&&time%update===0){
        queue=await draw(ask,game,time,queue,feedback,false,r.calls,r.decisions);
        feedback=[];
      }
      if(time%interval===0||time%update===0) snapshot();
    }
    if(r.status!=='solved') r.status='timeout';
  }catch(err){r.error=err.message;}
  snapshot();
  return r;
}
module.exports={playParty,resize};
