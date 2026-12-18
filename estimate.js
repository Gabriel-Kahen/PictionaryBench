const {update}=require('./game');
function estimate(prices,words,interval,seconds,mode,size=224){
  const n=Object.keys(prices).length;
  const party=mode==='party';
  const games=words*n*(party?1:n-1);
  const guesses=words*n*(n-1)*Math.ceil(seconds/interval);
  const initial=mode==='interactive'?games:words*n;
  const revisions=mode==='shared'?0:initial*(Math.ceil(seconds/update)-1);
  // One drawing per room. Assume all guessers remain active for the shown time.
  const input=initial*500+revisions*(party?1300:1100)+guesses*(party&&size===224?200:600);
  const output=initial*650+revisions*300+guesses*12;
  const total=Object.values(prices).reduce((s,[p,c])=>s+(input*p+output*c)/1e6/n,0);
  return {mode,seconds,games,guesses,draws:initial+revisions,requests:initial+revisions+guesses,USD:+total.toFixed(3)};
}
function compare(prices,words,interval,size=224){
  console.log('Estimated OpenRouter inference. Assumes everyone plays until the indicated second.');
  console.log('Party guesses: '+size+'px, '+(size===224?200:600)+' estimated input tokens. Actual reasoning and image costs vary.');
  console.table(['party','interactive','shared'].flatMap(mode=>[10,20,40,60].map(t=>estimate(prices,words,interval,t,mode,size))));
}
module.exports={estimate,compare};
