#!/usr/bin/env node
'use strict';
// Example consumer of the replay API. No DOM, fonts, match runner or network.
const fs=require('node:fs');
const {once}=require('node:events');
const Replay=require('./replay');

async function main(){
  const [file,rate='30',format='rgba']=process.argv.slice(2);
  if(!file||!['rgba','jsonl'].includes(format)||process.stdout.isTTY&&format==='rgba')
    throw Error('Usage: node render.js MATCH.replay.json [fps] [rgba|jsonl] > output');
  const replay=Replay.create(JSON.parse(fs.readFileSync(file,'utf8')));
  for(const frame of replay.frames({fps:Number(rate)})){
    const data=format==='jsonl'?JSON.stringify(frame)+'\n':Buffer.from(Replay.rgba(frame.state).buffer);
    if(!process.stdout.write(data)) await once(process.stdout,'drain');
  }
}

if(require.main===module){
  process.stdout.on('error',err=>{
    if(err.code==='EPIPE') process.exit(0);
    throw err;
  });
  main().catch(err=>{console.error(err.message);process.exitCode=1;});
}
