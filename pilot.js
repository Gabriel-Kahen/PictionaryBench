'use strict';
// Live integration check: one drawer, one match, no credentials or paid fallback.
const fs=require('node:fs');
const {models,anonymous}=require('./anonymous');
const {report}=require('./cli');
const {playParty}=require('./party');
async function main(){
  const [drawer,...guessers]=models;
  const dir='runs/pilot-match';
  fs.mkdirSync('runs',{recursive:true});
  fs.mkdirSync(dir);
  const start=Date.now();
  const r=await playParty({id:'pilot',drawer,guessers,word:require('./words.json')[0]},anonymous(),{
    checkpoint(state){
      fs.writeFileSync(dir+'/pilot.replay.json',JSON.stringify(state));
      const solved=state.players.filter(p=>p.solvedAt!==null).length;
      console.log('Game second '+state.duration+', solved '+solved+'/7, capped '+state.calls.filter(c=>c.truncated).length+', requests '+state.calls.length+', elapsed '+Math.round((Date.now()-start)/1000)+'s');
    }
  });
  report(dir,[r]);
  if(r.status==='error') throw Error(r.error);
  if(!r.events.length) throw Error('No visible strokes');
  console.log('Recorded '+r.events.length+' drawing events and '+r.players.reduce((s,p)=>s+p.guesses.length,0)+' guesses.');
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
