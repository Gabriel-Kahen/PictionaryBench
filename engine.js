// The Node runner and the offline viewer use this same rasterizer. No system
// fonts, native canvas, random state or browser-specific line/fill behavior.
(function (root) {
  'use strict';
  const N = 512;
  const palette = Object.freeze({
    black:'#151922', gray:'#868c99', white:'#ffffff', brown:'#875434',
    red:'#e5373b', orange:'#ff8a19', yellow:'#ffda29', green:'#27a449',
    teal:'#009f9a', blue:'#245de8', purple:'#843fcb', pink:'#ed589d'
  });
  const instructions = [
    'White 512x512 canvas. Origin top left, x right, y down, coordinates 0..512.',
    'Each command: {"tool":"line","points":[[50,80],[250,90]],"color":"black","width":6}.',
    'Use line (2 endpoints), pen or erase (1-128 points in order), curve (4 cubic Bezier points: start, control, control, end), rect or ellipse (2 opposite corners of bounding box), polygon (3-128 vertices, closes automatically), fill (1 seed point, floods connected same-color area).',
    'Outlines only except fill. Optional width 1-32 (default 6), optional color (default black): '+Object.keys(palette).join(', ')+'. Erase paints white.',
    '120 pixels of path per second, minimum 0.1s per stroke. Fill takes 0.5s. Add 0.15s to pick up or switch tools. Maximum 64 commands per batch.'
  ].join(' ');

  const limits = {
    line:[2,2], pen:[1,128], erase:[1,128], curve:[4,4],
    rect:[2,2], ellipse:[2,2], polygon:[3,128], fill:[1,1]
  };
  const clamp = x => Math.min(N, Math.max(0, x));
  const dist = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
  function length(path) {
    let total = 0;
    for (let i=1; i<path.length; i++) total += dist(path[i-1],path[i]);
    return total;
  }

  // Flatten *before* timing so animation and pricing use identical arc lengths.
  function flatten(tool, p) {
    if (tool === 'polygon') return [...p,p[0]];
    if (tool === 'curve') {
      return Array.from({length:97}, (_,i) => {
        const t=i/96, s=1-t;
        return [0,1].map(k => clamp(s*s*s*p[0][k]+3*s*s*t*p[1][k]+3*s*t*t*p[2][k]+t*t*t*p[3][k]));
      });
    }
    if (tool !== 'rect' && tool !== 'ellipse') return p;
    const [[x,y],[u,v]] = p;
    if (tool === 'rect') return [[x,y],[u,y],[u,v],[x,v],[x,y]];
    const rx=Math.abs(u-x)/2, ry=Math.abs(v-y)/2;
    const path = Array.from({length:192}, (_,i) => {
      const angle = 2*Math.PI*i/192;
      return [clamp((x+u)/2+rx*Math.cos(angle)),clamp((y+v)/2+ry*Math.sin(angle))];
    });
    return [...path,path[0]];
  }

  function plan(commands, start, previousTool=null) {
    if (!Number.isFinite(start) || start<0) throw Error('Invalid start time');
    if (!Array.isArray(commands) || commands.length>64) throw Error('Expected up to 64 drawing commands');
    let clock = start;
    return commands.map((command, i) => {
      const {tool, points, width=6, color='black'} = command || {};
      const fail = msg => { throw Error('Command '+(i+1)+': '+msg); };
      if (typeof tool!=='string' || !Object.hasOwn(limits,tool)) fail('unknown tool');
      const [lo,hi] = limits[tool];
      if (!Array.isArray(points) || points.length<lo || points.length>hi) fail('wrong point count for '+tool);
      for (const pair of points) {
        if (!Array.isArray(pair) || pair.length!==2 ||
            !pair.every(n => Number.isFinite(n) && n>=0 && n<=N)) fail('expected [x,y] within 0..512');
      }
      if (!Number.isFinite(width) || width<1 || width>32) fail('width must be 1..32');
      if (typeof color!=='string') fail('invalid color');
      const name = color.toLowerCase();
      const hex = Object.hasOwn(palette,name) ? palette[name] : name;
      if (!Object.values(palette).includes(hex)) fail('unknown color');
      const path = flatten(tool,points.map(p=>p.slice()));
      if (previousTool!==tool) clock+=0.15;
      const from = clock;
      clock += tool==='fill' ? 0.5 : Math.max(0.1,length(path)/120);
      previousTool=tool;
      return {tool,points:path,width,color:tool==='erase' ? palette.white : hex,start:from,end:clock};
    });
  }

  // A queue interruption must retain the already visible prefix, including the
  // fractional segment under the pen. A flood only changes pixels on completion.
  function truncate(events, time) {
    const result=[];
    for (const event of events) {
      if (time<=event.start) break;
      if (time>=event.end) {
        result.push(event);
        continue;
      }
      if (event.tool==='fill') break;
      const path=event.points;
      let left = length(path)*((time-event.start)/(event.end-event.start));
      const points=[path[0]];
      for (let i=1; i<path.length; i++) {
        const a=path[i-1], b=path[i], d=dist(a,b);
        if (d>left) {
          points.push(a.map((v,k)=>clamp(v+(b[k]-v)*(left/d))));
          break;
        }
        points.push(b);
        left-=d;
        if (left<=0) break;
      }
      result.push({...event,points,end:time});
      break;
    }
    return result;
  }

  // Use native byte order so the output buffer is always RGBA.
  function rgba(hex) {
    const n=parseInt(hex.slice(1),16);
    return new Uint32Array(new Uint8Array([n>>16,n>>8,n,255]).buffer)[0];
  }

  // Binary coverage preserves exact color regions for flood filling. A stroke
  // is the union of radius-r capsules with round joins and end caps.
  function stroke(pixels,a,b,r,color) {
    const [x,y]=a, dx=b[0]-x, dy=b[1]-y;
    const len2=dx*dx+dy*dy;
    // A one-pixel tap on an exact grid intersection can miss every center.
    if (len2===0 && r<Math.SQRT1_2) {
      pixels[Math.min(N-1,Math.floor(y))*N+Math.min(N-1,Math.floor(x))]=color;
    }
    const yMin=Math.max(0,Math.floor(Math.min(y,b[1])-r));
    const yMax=Math.min(N-1,Math.floor(Math.max(y,b[1])+r));
    for (let row=yMin; row<=yMax; row++) {
      const v=row+0.5-y;
      // Restrict the candidate x range to the portion crossing this scanline.
      const t0=dy ? Math.min(1,Math.max(0,(v-r)/dy)) : 0;
      const t1=dy ? Math.min(1,Math.max(0,(v+r)/dy)) : 1;
      const xMin=Math.max(0,Math.floor(x+Math.min(dx*t0,dx*t1)-r));
      const xMax=Math.min(N-1,Math.floor(x+Math.max(dx*t0,dx*t1)+r));
      for (let col=xMin; col<=xMax; col++) {
        const u=col+0.5-x;
        const t=len2 ? Math.min(1,Math.max(0,(u*dx+v*dy)/len2)) : 0;
        const ex=u-t*dx, ey=v-t*dy;
        if (ex*ex+ey*ey<=r*r+1e-9) pixels[row*N+col]=color;
      }
    }
  }

  function flood(pixels,[x,y],color,stack) {
    const seed=Math.min(N-1,Math.floor(y))*N+Math.min(N-1,Math.floor(x));
    const target=pixels[seed];
    if (target===color) return;
    let top=0;
    function visit(i) {
      if (pixels[i]===target) {
        pixels[i]=color;
        stack[top++]=i;
      }
    }
    visit(seed);
    while (top>0) {
      const i=stack[--top];
      if (i%N>0) visit(i-1);
      if (i%N<N-1) visit(i+1);
      if (i>=N) visit(i-N);
      if (i<N*(N-1)) visit(i+N);
    }
  }

  function render(events, time=Infinity) {
    const pixels=new Uint32Array(N*N).fill(0xffffffff);
    let stack;
    for (const {tool,points,width,color} of truncate(events,time)) {
      const ink=rgba(color);
      if (tool==='fill') {
        stack ??= new Uint32Array(N*N);
        flood(pixels,points[0],ink,stack);
      } else if (points.length===1) {
        stroke(pixels,points[0],points[0],width/2,ink);
      } else {
        for (let i=1;i<points.length;i++) stroke(pixels,points[i-1],points[i],width/2,ink);
      }
    }
    return new Uint8ClampedArray(pixels.buffer);
  }
  const Ink = Object.freeze({palette,instructions,plan,truncate,render});
  if (typeof module==='object' && module.exports) module.exports = Ink;
  else root.Ink = Ink;
})(globalThis);
