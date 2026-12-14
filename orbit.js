// Adapted from AFangTeam/TriBody-Agents web/orbit.js (MIT, see LICENSE-TriBody.txt).
// Rendering only. Agent placement does not imply a coordination role.
'use strict';
function mountOrbit(canvas,buttons,choose){
// One retained backdrop and one transparent motion layer. Reuse both on resize.
const ctx=canvas.getContext('2d');
const layer=document.createElement('canvas');
layer.setAttribute('aria-hidden','true');
layer.style.pointerEvents='none';
canvas.after(layer);
const fx=layer.getContext('2d');
let overlay=false;
const models={
 hub:{at:[-.09,.55,0],radius:.508,color:'#618bc1',accent:'#adcfff'},
 executor:{at:[-1.29,-.36,-.26],radius:.343,color:'#5eb9a7',accent:'#87dcbe'},
 advisor:{at:[1.29,-.23,-.21],radius:.39,color:'#d68d56',accent:'#ffbf87'}
};
const keys=Object.keys(models);
let state=null,offline=true,selected='hub',drag=null;
let yaw=0,pitch=.1,zoom=1,panX=0,panY=0,clock=0;
  const bezier = (a, c, b) => t => {
    const u = 1 - t;
    return a.map((v, i) => u * u * v + 2 * u * t * c[i] + t * t * b[i]);
  };
let points = [];
let sinYaw = 0;
let cosYaw = 1;
let sinPitch = 0;
let cosPitch = 1;
let baseScale = 1;

const textures = new Map();
const glowSprites = new Map();
// 4 depth buckets interleaved around the 3 depth-sorted spheres
const buckets = [0, 1, 2, 3].map(() => ({ strokes: new Map(), dots: [] }));
const A = models.hub.at;
const B = models.executor.at;
const C = models.advisor.at;
function ring(center, r, tilt, turn = 0) {
  const sinTilt = Math.sin(tilt);
  const cosTilt = Math.cos(tilt);
  const sinTurn = Math.sin(turn);
  const cosTurn = Math.cos(turn);
  return u => {
    const a = u * Math.PI * 2;
    const x = r * Math.cos(a);
    const z = r * Math.sin(a);
    const y = z * sinTilt;
    const zz = z * cosTilt;
    return [
      center[0] + x * cosTurn - y * sinTurn,
      center[1] + x * sinTurn + y * cosTurn,
      center[2] + zz,
    ];
  };
}

function updateCamera(w, h) {
  sinYaw = Math.sin(yaw);
  cosYaw = Math.cos(yaw);
  sinPitch = Math.sin(pitch);
  cosPitch = Math.cos(pitch);
  baseScale = Math.min(w / 4.5, h / 2.77) * zoom * 9;
}

function project(v, w, h) {
  const vx = v[0];
  const vy = v[1];
  const vz = v[2];
  const cx = vx * cosYaw + vz * sinYaw;
  const z1 = -vx * sinYaw + vz * cosYaw;
  const cy = vy * cosPitch - z1 * sinPitch;
  const cz = vy * sinPitch + z1 * cosPitch;
  const scale = baseScale / (9 + cz);
  return {
    x: w * 0.5 + panX + cx * scale,
    y: h * 0.48 + panY - cy * scale,
    z: cz,
    cx,
    cy,
    scale,
  };
}

function isOccludedBy(x, y, z, p) {
  const dx = x - p.x;
  const dy = y - p.y;
  const d2 = dx * dx + dy * dy;
  if (d2 >= p.r2) return false;
  return z > p.z - Math.sqrt(p.r2 - d2) / p.scale;
}

function occluded(x, y, z) {
  for (let i = 0; i < points.length; i++) {
    if (isOccludedBy(x, y, z, points[i])) return true;
  }
  return false;
}

function clipOutOfCircle(inX, inY, outX, outY, p) {
  const dx = outX - inX;
  const dy = outY - inY;
  const fx = inX - p.x;
  const fy = inY - p.y;
  const a = dx * dx + dy * dy;
  if (a < 1e-6) return null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - p.r2;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const rootT = (-b + Math.sqrt(disc)) / (2 * a);
  if (rootT <= 0 || rootT >= 1) return null;
  return [inX + rootT * dx, inY + rootT * dy];
}

function bucketOf(z) {
  if (z > points[0].z) return 0;
  if (z > points[1].z) return 1;
  if (z > points[2].z) return 2;
  return 3;
}

function addStrokeSeg(bucketIdx, color, width, alpha, ax, ay, bx, by) {
  const qAlpha = Math.round(alpha * 100) / 100;
  if (qAlpha <= 0.01) return;
  const key = `${color}|${width}|${qAlpha}`;
  const map = buckets[bucketIdx].strokes;
  let batch = map.get(key);
  if (!batch) {
    batch = { color, width, alpha: qAlpha, segs: [] };
    map.set(key, batch);
  }
  batch.segs.push(ax, ay, bx, by);
}

function getGlowSprite(color, isDark) {
  const key = `${color}:${isDark ? 1 : 0}`;
  let sprite = glowSprites.get(key);
  if (!sprite) {
    const size = 64;
    const half = size / 2;
    const outer = 30;
    sprite = document.createElement('canvas');
    sprite.width = size;
    sprite.height = size;
    const c = sprite.getContext('2d');
    const g = c.createRadialGradient(half, half, 0, half, half, outer);
    g.addColorStop(0, color);
    g.addColorStop(0.28, color + 'b0');
    g.addColorStop(1, color + '00');
    c.fillStyle = g;
    c.beginPath();
    c.arc(half, half, outer, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = isDark ? '#eaffff' : color;
    c.beginPath();
    c.arc(half, half, outer * (0.6 / 3.4), 0, Math.PI * 2);
    c.fill();
    glowSprites.set(key, sprite);
  }
  return sprite;
}

function glowDot(p, r, color, alpha, coreAccent = null) {
  if (occluded(p.x, p.y, p.z)) return;
  const b = bucketOf(p.z);
  buckets[b].dots.push({ x: p.x, y: p.y, r, color, alpha, coreAccent });
}

function drawCurve(pathFn, w, h, color, { alpha = 1, width = 1, dashed = false, samples = 48 } = {}) {
  let prev = project(pathFn(0), w, h);
  for (let i = 0; i < samples; i++) {
    const next = project(pathFn((i + 1) / samples), w, h);
    if (dashed && i % 4 >= 2) {
      prev = next;
      continue;
    }
    let ax = prev.x;
    let ay = prev.y;
    let bx = next.x;
    let by = next.y;
    const depth = (prev.z + next.z) * 0.5;
    const bIdx = bucketOf(depth);

    // The overlay is above every surface, so depth-test it against all three.
    let hidden = false;
    for (let s = 0; s < (overlay ? points.length : bIdx); s++) {
      const sp = points[s];
      const occA = isOccludedBy(ax, ay, prev.z, sp);
      const occB = isOccludedBy(bx, by, next.z, sp);
      if (occA && occB) {
        hidden = true;
        break;
      }
      if (occA) {
        const clipped = clipOutOfCircle(ax, ay, bx, by, sp);
        if (!clipped) { hidden = true; break; }
        ax = clipped[0];
        ay = clipped[1];
      } else if (occB) {
        const clipped = clipOutOfCircle(bx, by, ax, ay, sp);
        if (!clipped) { hidden = true; break; }
        bx = clipped[0];
        by = clipped[1];
      } else if (isOccludedBy((ax + bx) * 0.5, (ay + by) * 0.5, depth, sp)) {
        hidden = true;
        break;
      }
    }

    if (!hidden) {
      const segAlpha = alpha * (depth > 0 ? 0.62 : 1);
      addStrokeSeg(bIdx, color, width, segAlpha, ax, ay, bx, by);
    }
    prev = next;
  }
}

// All textures are built once, entirely on-device. No remote images or fonts.
function randomSource(seed){
 return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}
const rand=randomSource(831);
const field=Float32Array.from({length:65536},()=>rand()-.5);
const mix=(a,b,u)=>a+(b-a)*u;
function noise(x,y){
 const a=Math.floor(x), b=Math.floor(y);
 x-=a;y-=b;x=x*x*(3-2*x);y=y*y*(3-2*y);
 const j=(b&255)*256,k=((b+1)&255)*256,l=a&255,r=(a+1)&255;
 return mix(mix(field[j+l],field[j+r],x),mix(field[k+l],field[k+r],x),y);
}
function clouds(x,y){
 let a=.67,v=0;
 for(let i=0;i<7;i++){
  v+=a*noise(x,y);
  const u=x*1.71+y*1.22;y=y*1.71-x*1.22;x=u;a*=.59;
 }
 return v;
}
function paintGlobe(id){
 const i=keys.indexOf(id),N=400,R=N/2-2,t=document.createElement('canvas');
 t.width=t.height=N;
 const c=t.getContext('2d'),im=c.createImageData(N,N);
 const [base,ice,edge]=[
  [[30,73,122],[213,234,250],[136,195,255]],
  [[13,66,73],[160,228,205],[124,225,216]],
  [[149,76,41],[255,222,165],[255,184,118]]
 ][i];
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const u=(x+.5-N/2)/R,v=(y+.5-N/2)/R,rr=u*u+v*v;
  if(rr>1)continue;
  const z=Math.sqrt(1-rr),s=u*.94-v*.34,l=v*.94+u*.34;
  const a=s/(.72+z)*1.4+8*i,b=l+.24*(1-z);
  const turb=clouds(a*3.1,b*4.9),warp=b+.23*turb;
  const fine=clouds(a*8+turb*2,warp*13);
  let tone;
  if(i===0){
   const vapor=clouds(a*2.7+fine*.43,warp*22+turb*2.8);
   tone=.34+turb*.82+fine*.56+vapor*.51+.32*Math.abs(l);
  }else if(i===1){
   const ridges=Math.abs(clouds(a*6+fine,warp*8));
   tone=.21+Math.pow(ridges,.64)*.94+fine*1.14+turb*.47;
  }else{
   const lat=b+.032*turb+.012*fine;
   tone=.58+noise(11,lat*16)*.61+noise(7,lat*110)*.39+fine*.28+.13*Math.sin(lat*23);
  }
  tone=Math.max(0,Math.min(1,tone));
  const dot=-.77*u-.54*v+.28*z;
  const lit=Math.pow(Math.max(0,Math.min(1,dot+.1)),.67);
  const rim=Math.pow(1-z,3.9)*(.22+.63*lit);
  const grain=(rand()-.5)*(7+lit*14);
  let idx=(y*N+x)*4;
  for(let k=0;k<3;k++){
   const tint=mix(base[k],ice[k],tone);
   im.data[idx+k]=[6,10,15][k]+tint*(.054+.98*lit)+rim*edge[k]+grain;
  }
  im.data[idx+3]=Math.min(255,(1-rr)*R*140);
 }
 c.putImageData(im,0,0);
 return t;
}
function sphere(p,r){
 if(!textures.has(p.id))textures.set(p.id,paintGlobe(p.id));
 const size=r*200/198;
 ctx.drawImage(textures.get(p.id),p.x-size,p.y-size,size*2,size*2);
}
const stars=Array.from({length:1060},()=>[rand(),rand(),rand(),rand()]);
function backdrop(w,h){
 ctx.save();
 for(const [a,b,l,s] of stars){
  ctx.fillStyle='rgba(202,220,232,'+(.09+.53*l*l)+')';
  const size=.45+s*s*.96;
  ctx.fillRect(a*w,b*h,size,size);
 }
 ctx.translate(w*.5,h*.48);
 const rad=Math.min(w*.454,h*.96);
 ctx.lineWidth=.8;
 for(let j=0;j<360;j++){
  const angle=Math.PI*j/180,cos=Math.cos(angle),sin=Math.sin(angle);
  const len=j%15===0?11:j%5===0?6:2.5;
  ctx.strokeStyle=j%15===0?'#88929e99':'#83909e55';
  ctx.beginPath();ctx.moveTo(rad*cos,rad*sin);ctx.lineTo((rad+len)*cos,(rad+len)*sin);ctx.stroke();
 }
 ctx.strokeStyle='#a2b0c42e';ctx.beginPath();ctx.arc(0,0,rad-5,0,Math.PI*2);ctx.stroke();
 for(const [x,y] of [[0,0],[-w*.34,-h*.24],[w*.31,-h*.27],[w*.07,h*.30]]){
  ctx.strokeStyle='#c8d4da70';ctx.beginPath();ctx.moveTo(x-4,y);ctx.lineTo(x+4,y);ctx.moveTo(x,y-4);ctx.lineTo(x,y+4);ctx.stroke();
 }
 ctx.restore();
}
function annotate(p,w,h){
 const i=keys.indexOf(p.id),el=buttons[i],clr=models[p.id].accent;
 const dir=i===1?-1:1,compact=w<570;
 const dx=compact?0:dir*(p.r+32),dy=i===0?(compact?p.r+9:-p.r*.78):p.r+17;
 const x=Math.max(7,Math.min(w-115,p.x+dx-(compact?54:dir===1?0:110)));
 const y=Math.max(9,Math.min(h-52,p.y+dy));
 el.style.left=x+'px';el.style.top=y+'px';
 el.style.textAlign=compact?'center':dir===1?'left':'right';
 ctx.save();ctx.translate(p.x,p.y);
 if(selected===p.id){
  ctx.strokeStyle=clr;ctx.lineWidth=1.25;
  for(let k=0;k<4;k++){
   ctx.rotate(Math.PI/2);
   ctx.beginPath();ctx.arc(0,0,p.r+9,-.17,.17);ctx.stroke();
   ctx.beginPath();ctx.moveTo(p.r+9,0);ctx.lineTo(p.r+15,0);ctx.stroke();
  }
 }
 if(!compact){
  const endX=x-p.x+(dir===1?-6:116),endY=y-p.y+13;
  const ang=Math.atan2(endY,endX-17*dir);
  ctx.strokeStyle=clr+'9b';ctx.lineWidth=.8;
  ctx.beginPath();ctx.moveTo((p.r+3)*Math.cos(ang),(p.r+3)*Math.sin(ang));
  ctx.lineTo(endX-dir*17,endY);ctx.lineTo(endX,endY);ctx.stroke();
  ctx.fillStyle=clr;ctx.fillRect(endX-1,endY-1,2,2);
 }
 ctx.restore();
}
function satellitePath(id) {
  const m = models[id];
  const satRingR = m.radius + 0.24;
  const tilt = id === 'hub' ? 0.55 : id === 'executor' ? -0.48 : 0.35;
  const turn = id === 'hub' ? -0.35 : id === 'executor' ? 0.42 : 0.18;
  return ring(m.at, satRingR, tilt, turn);
}
const satPaths=Object.fromEntries(keys.map(id=>[id,satellitePath(id)]));
function drawSatellites(id,count,w,h){
  const satPath=satPaths[id],m=models[id];

  for (let i = 0; i < count; i++) {
    const phase = ((clock / (7500 + i * 900)) + i / count) % 1;
    const sp = project(satPath(phase), w, h);
    glowDot(sp, 3.0, m.accent, 0.95, m.accent);
  }
}

function linkActive(src, tgt) {
  if (offline || !state?.links) return false;
  return state.links.some(l => l.source === src && l.target === tgt && l.active);
}

function drawLightStream(pathFn, color, src, tgt, w, h, phaseOffset = 0) {
  if (!linkActive(src, tgt)) return false;
  const light = document.documentElement.dataset.theme !== 'dark';
  const ink = light ? ({ hub: '#2563eb', executor: '#059669', advisor: '#b45309' }[src] || color) : color;
  drawCurve(pathFn, w, h, ink, { alpha: light ? 0.14 : 0.16, width: 7.5, samples: 44 });
  drawCurve(pathFn, w, h, ink, { alpha: 0.78, width: 1.7, samples: 44 });

  for (const [id, offset] of [[src, 0], [tgt, 0.5]]) {
    const m = models[id];
    for (let i = 0; i < 2; i++) {
      const p = (clock / 2200 + offset + i * 0.5) % 1;
      drawCurve(ring(m.at, m.radius + 0.07 + p * 0.24, 0.42), w, h, ink, { alpha: (1 - p) * 0.46, width: 1.3, samples: 36 });
    }
  }

  const head = (clock / 3600 + phaseOffset) % 1;
  for (let j = 11; j >= 0; j--) {
    const u = head - j * 0.014;
    if (u < 0) continue;
    glowDot(project(pathFn(u), w, h), j === 0 ? 2.7 : 1.5, ink, (1 - j / 12) * 0.9);
  }
  return true;
}

function flushBucket(bucket, isDark, ctx) {
  for (const batch of bucket.strokes.values()) {
    const segs = batch.segs;
    if (!segs.length) continue;
    ctx.globalAlpha = batch.alpha;
    ctx.strokeStyle = batch.color;
    ctx.lineWidth = batch.width;
    ctx.beginPath();
    for (let i = 0; i < segs.length; i += 4) {
      ctx.moveTo(segs[i], segs[i + 1]);
      ctx.lineTo(segs[i + 2], segs[i + 3]);
    }
    ctx.stroke();
  }
  const dots = bucket.dots;
  for (let i = 0; i < dots.length; i++) {
    const d = dots[i];
    const sprite = getGlowSprite(d.color, isDark);
    const rad = d.r * 3.4;
    ctx.globalAlpha = d.alpha;
    ctx.drawImage(sprite, d.x - rad, d.y - rad, rad * 2, rad * 2);
    if (d.coreAccent) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = d.coreAccent;
      ctx.strokeStyle = '#ffffffcc';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(d.x, d.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

let w=0,h=0,isDark=true;
function clearBuckets(){
  for(const b of buckets){b.strokes.clear();b.dots.length=0}
}
function paintScene(){
  overlay=false;
  w=canvas.clientWidth;h=canvas.clientHeight;
  if(!w||!h)return;
  const dpr=Math.min(devicePixelRatio||1,1.5);
  for(const c of [canvas,layer]){
    const x=Math.round(w*dpr),y=Math.round(h*dpr);
    if(c.width!==x||c.height!==y){c.width=x;c.height=y}
    c.getContext('2d').setTransform(x/w,0,0,y/h,0,0);
  }
  ctx.clearRect(0,0,w,h);
  updateCamera(w,h);
  backdrop(w,h);
  clearBuckets();
  isDark=document.documentElement.dataset.theme==='dark';
  points = Object.entries(models)
    .map(([id, m]) => {
      const pt = project(m.at, w, h);
      const r = pt.scale * m.radius;
      return { id, ...pt, r, r2: r * r };
    })
    .sort((a, b) => b.z - a.z);


// Static reference ellipses carry no traffic signal.
for(const [r,tilt,turn,alpha] of [[1.83,.46,-.11,.44],[1.875,.46,-.11,.20],[2.56,-.19,.34,.27],[2.57,.61,.65,.17]]){
 drawCurve(ring([0,.02,0],r,tilt,turn),w,h,'#8e9caa',{samples:165,alpha,width:.82});
}
// Fine mineral rings around MiMo. Vary density across radial bands.
for(let j=0;j<21;j++){
 const r=.473+.0069*j;
 if(j===6||j===7||j===17)continue;
 drawCurve(ring(C,r,.356,.35),w,h,'#dcb28d',{samples:92,alpha:j<6?.25:j<16?.48:.21,width:.72});
}

  for(const n of state?.nodes||[]){
    if(n.count)drawCurve(satPaths[n.id],w,h,models[n.id].accent,{alpha:.34,width:.9,dashed:true,samples:44});
  }
  flushBucket(buckets[0],isDark,ctx);
  for(let i=0;i<points.length;i++){
    const p=points[i],m=models[p.id],active=state?.nodes.find(n=>n.id===p.id)?.active;
    const outer=p.r+(active?7:1.5);
    const g=ctx.createRadialGradient(p.x,p.y,p.r*.96,p.x,p.y,outer);
    g.addColorStop(0,m.color+(active?'62':'21'));
    g.addColorStop(1,m.color+'00');
    ctx.fillStyle=g;
    ctx.beginPath();ctx.arc(p.x,p.y,outer,0,Math.PI*2);ctx.fill();
    sphere(p,p.r);
    flushBucket(buckets[i+1],isDark,ctx);
  }
  for(const p of points)annotate(p,w,h);
}
function paintMotion(){
  overlay=true;
  fx.clearRect(0,0,w,h);
  clearBuckets();
  if(!moving)return;
  if(state.links.length){
  for(const a of keys)for(const b of keys)if(a!==b&&linkActive(a,b)){
 const x=models[a].at,y=models[b].at;
 drawLightStream(bezier(x,[(x[0]+y[0])*.5,(x[1]+y[1])*.5+.48,-.6],y),models[a].accent,a,b,w,h);
}

  }
  for(const n of state.nodes){
    const m=models[n.id];
    if(n.active){
      for(let k=0;k<2;k++){
        const phase=(clock/2100+k*.5)%1;
        drawCurve(ring(m.at,m.radius+.08+phase*.30,.44),w,h,m.accent,
          {alpha:(1-phase)*.56,width:1.25,samples:36});
      }
    }
    if(n.count)drawSatellites(n.id,n.count,w,h);
  }
  for(const b of buckets)flushBucket(b,isDark,fx);
}

// Coalesce pointer, resize and data updates. No focus-based throttling:
// a visible dashboard on another monitor should keep the same orbital speed.
let pending=null,prev=null,dirty=true,moving=false,signature='';
let paused=matchMedia('(prefers-reduced-motion: reduce)').matches;
function schedule(){
  if(pending===null&&!document.hidden)pending=requestAnimationFrame(tick);
}
function invalidate(){dirty=true;schedule()}
function tick(now){
  pending=null;
  if(document.hidden){prev=null;return}
  if(dirty){paintScene();dirty=false}
  if(!w||!h){prev=null;return}
  if(moving&&!paused){
    if(prev!==null)clock+=Math.max(0,now-prev);
    prev=now;
  }else prev=null;
  paintMotion();
  if(moving&&!paused)schedule();
}
document.addEventListener('visibilitychange',()=>{
  prev=null;
  if(document.hidden){
    if(pending!==null)cancelAnimationFrame(pending);
    pending=null;
  }else invalidate();
});
new ResizeObserver(invalidate).observe(canvas);
canvas.onpointerdown=e=>{
 canvas.setPointerCapture(e.pointerId);
 drag={x:e.clientX,y:e.clientY,yaw,pitch};
};
canvas.onpointermove=e=>{
 if(!drag)return;
 yaw=Math.max(-.54,Math.min(.54,drag.yaw+(e.clientX-drag.x)*.005));
 pitch=Math.max(-.38,Math.min(.43,drag.pitch+(e.clientY-drag.y)*.005));invalidate();
};
canvas.onpointercancel=()=>drag=null;
canvas.onpointerup=e=>{
 if(drag&&Math.hypot(drag.x-e.clientX,drag.y-e.clientY)<6){
  const p=points.find(p=>Math.hypot(p.x-e.offsetX,p.y-e.offsetY)<p.r+10);
  if(p)choose(keys.indexOf(p.id));
 }
 drag=null;
};
return {
 update(data,index){
  const next={
    nodes:keys.map((id,i)=>{
      const a=data?.online?data.nodes[i].live:null;
      return {id,active:!!a?.counts.working,count:Math.min(a?.sessions||0,6)};
    }),
    links:!data?.online?[]:data.links.filter(l=>l.active===true).map(l=>({
      source:keys[data.nodes.findIndex(n=>n.id===l.source)],
      target:keys[data.nodes.findIndex(n=>n.id===l.target)],active:true
    }))
  };
  const key=JSON.stringify([index,next]);
  if(signature===key)return;
  signature=key;
  selected=keys[index];offline=!data?.online;state=next;
  moving=next.nodes.some(n=>n.active||n.count)||next.links.length>0;
  if(!moving)prev=null;
  invalidate();
 },
 reset(){yaw=0;pitch=.1;invalidate()},
 pause(){paused=!paused;prev=null;schedule();return paused},
 get paused(){return paused}
};
}