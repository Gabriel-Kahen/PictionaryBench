// Deterministic fixtures exercise the same match loop and renderer as real calls.
const {play}=require('./game');
const shape=(tool,points,color='black',width=8)=>({tool,points,color,width});
const oval=(x,y,u,v,c,w)=>shape('ellipse',[[x,y],[u,v]],c,w);
const line=(x,y,u,v,c,w)=>shape('line',[[x,y],[u,v]],c,w);
const fill=(x,y,c)=>shape('fill',[[x,y]],c);
const fixtures=[
  {word:['basketball','easy'],guesses:['moon','sun','orange','pumpkin','beach ball','volleyball','tennis ball','globe','soccer ball','basketball'],
   batches:[
    [oval(108,108,404,404),fill(256,256,'orange'),line(108,256,404,256)],
    [line(108,256,404,256),line(256,108,256,404),shape('curve',[[150,154],[237,206],[237,306],[150,358]]),
      shape('curve',[[362,154],[275,206],[275,306],[362,358]])]
   ]},
  {word:['lighthouse','medium'],guesses:['mountain','tower','chimney','rocket','castle','beacon','lantern','streetlight','searchlight','lighthouse'],
   batches:[
     [shape('polygon',[[211,180],[301,180],[331,414],[181,414]]),line(200,260,312,260),line(190,340,322,340),fill(256,300,'red'),
      shape('rect',[[216,114],[296,180]]),fill(250,140,'yellow')],
     [shape('polygon',[[194,114],[256,66],[318,114]],'red'),fill(256,100,'red'),
       line(190,138,58,102,'yellow',14),line(322,138,460,102,'yellow',14),
       shape('pen',[[40,430],[100,410],[165,430],[232,410],[290,430],[354,410],[422,430],[480,410]],'blue',13)]
   ]}
];
async function demo(){
  return Promise.all(fixtures.map(({word,guesses,batches},i)=>play({
    id:'demo-'+(i+1),word,drawer:i?'Demo Blue':'Demo Orange',guesser:i?'Demo Orange':'Demo Blue'
  },async(_,role)=>({text:role==='draw'?JSON.stringify({action:'replace',commands:batches.shift()||[]}):guesses.shift()||'PASS',rec:{role,cost:0}}),{demo:true})));
}
module.exports=demo;
