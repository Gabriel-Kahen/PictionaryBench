const {limit,update}=require('./game');
function estimate(prices,words,interval,seconds,mode){
  const n=Object.keys(prices).length;
  const games=words*n*(n-1);
  const guesses=games*Math.ceil(seconds/interval);
  const initial=mode==='shared'?words*n:games;
  const revisions=mode==='shared'?0:games*(Math.ceil(seconds/update)-1);
  // Treat the image as input-token equivalents. Providers vary substantially.
  const input=initial*500+revisions*1100+guesses*600;
  const output=initial*650+revisions*300+guesses*12;
  const total=Object.values(prices).reduce((s,[p,c])=>s+(input*p+output*c)/1e6/n,0);
  return {mode,seconds,games,guesses,draws:initial+revisions,requests:initial+revisions+guesses,USD:+total.toFixed(3)};
}
function compare(prices,words,interval){
  console.log('Estimated OpenRouter inference only. Image tokenization and reasoning vary by model.');
  console.table(['interactive','shared'].flatMap(mode=>[10,20,40,60].map(t=>estimate(prices,words,interval,t,mode))));
}
module.exports={estimate,compare};
