'use strict';
// Scripted eight-player fixtures run through the live party game and renderer.
const {playParty} = require('./party');
const players = ['Demo Mango','Demo Kiwi','Demo Plum','Demo Fig','Demo Lime','Demo Peach','Demo Pear','Demo Berry'];
const mark = (tool,points,color='black',width=10) => ({tool,points,color,width});
const line = (x,y,u,v,c,w) => mark('line',[[x,y],[u,v]],c,w);
const curve = (a,b,c,d,color,width) => mark('curve',[a,b,c,d],color,width);
const fill = (x,y,color) => mark('fill',[[x,y]],color);

const ball = {
  word:['basketball','easy'],
  batches:[
    [
      mark('ellipse',[[142,102],[408,368]],'black',12),
      fill(275,235,'orange'),
      curve([252,349],[314,361],[395,303],[391,220],'red',17),
      curve([174,188],[183,166],[211,142],[235,134],'white',10)
    ],
    [
      line(160,302,390,168),
      line(208,120,342,350),
      curve([147,198],[214,189],[284,311],[243,364]),
      curve([307,106],[266,159],[336,281],[403,272])
    ],
    [
      line(215,421,354,421,'black',14),
      line(50,333,121,292,'blue',13),
      line(69,388,161,335,'blue',13),
      line(86,421,124,399,'blue',9),
      line(387,79,405,55,'yellow',10),
      line(409,104,445,93,'yellow',10)
    ]
  ],
  // Each row is a different player's guesses in two-second ticks.
  guesses:[
    ['arc','moon','circle','orange','sun','beach ball','basketball'],
    ['hook','smile','ball','pumpkin','orange','volleyball','beach ball','basketball'],
    ['PASS','bowl','circle','sun','planet','tennis ball','globe','basketball'],
    ['rainbow','crescent','wheel','tangerine','marble','planet','orange slice','volleyball','basketball'],
    ['curve','bowl','clock','orange','planet','sun','pizza','tennis ball','beach ball','basketball'],
    ['hook','smile','bubble','peach','orange','fruit','pie','pizza','beach ball','volleyball','basketball'],
    ['moon','bowl','circle','sun','orange','marble','planet','beach ball','volleyball','PASS','bouncy ball','dodgeball','basketball']
  ]
};
const lighthouse = {
  word:['lighthouse','medium'],
  batches:[
    [
      mark('polygon',[[218,181],[294,181],[330,400],[182,400]]),
      line(205,260,303,232),
      line(192,339,314,304),
      fill(255,288,'red'),
      line(256,388,256,363,'black',27),
      line(256,214,256,216,'blue',22)
    ],
    [
      line(191,181,321,181,'black',16),
      mark('rect',[[222,115],[290,181]]),
      fill(255,142,'yellow'),
      mark('polygon',[[199,115],[256,66],[313,115]]),
      fill(256,98,'red'),
      line(256,66,256,49),
      line(256,49,256,48,'black',17),
      line(238,134,238,154,'white',8)
    ],
    [
      line(194,139,92,109,'yellow',17),
      line(194,160,120,184,'yellow',12),
      line(318,139,420,109,'yellow',17),
      line(318,160,392,184,'yellow',12),
      mark('pen',[[64,401],[96,388],[128,401],[160,388],[192,401],[224,388],[256,401],[288,388],[320,401],[352,388],[384,401],[416,388],[448,401]],'blue',14)
    ]
  ],
  guesses:[
    ['ladder','tower','chimney','lighthouse'],
    ['flag','trapezoid','tower','cone','traffic cone','castle','lighthouse'],
    ['PASS','mountain','building','chimney','tower','castle','lighthouse'],
    ['roof','skirt','vase','cone','traffic cone','tower','chimney','lighthouse'],
    ['ladder','pyramid','tower','candy cane','barber pole','chimney','clock tower','lantern','lighthouse'],
    ['flag','tent','skirt','traffic cone','rocket','tower','castle','clock tower','windmill','beacon','lighthouse'],
    ['mountain','vase','glass','cone','rocket','silo','tower','lantern','castle','windmill','searchlight','beacon','watchtower','lighthouse']
  ]
};

module.exports = async function demo() {
  return Promise.all([ball,lighthouse].map((scene,i) => {
    const drawer=players[i], guessers=players.filter(name=>name!==drawer);
    const turns=new Map(guessers.map((name,j)=>[name,scene.guesses[j].slice()]));
    const batches=scene.batches.slice();
    async function ask(model,role) {
      const text=role==='draw' ? JSON.stringify({action:'append',commands:batches.shift()||[]})
        : turns.get(model).shift()||'PASS';
      return {text,rec:{role,model,cost:0}};
    }
    return playParty({id:'demo-'+(i+1),drawer,guessers,word:scene.word},ask,{demo:true});
  }));
};
