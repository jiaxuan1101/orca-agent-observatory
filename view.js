'use strict';
const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
const labels=['Codex','Antigravity','MiMo Code'],ids=['codex','antigravity','mimo-code'],colors=['#adcfff','#87dcbe','#ffbf87'];
const words={working:'运行中',blocked:'受阻',waiting:'等待输入',done:'已结束',unknown:'状态未知',hidden:'会话不可见',online:'已连接 Orca 本机接口',lost:'Orca 列表断线',restored:'Orca 列表已恢复'};
const cards=all('#cards button'),planets=all('.planet'),filters=all('#filter button');
const demo=window.orcaObservatoryDemo;
let selected=0,filter=0,data=null,drop=false;
const choose=i=>{selected=i;render()};
const orbit=mountOrbit($('canvas'),planets,choose);
const date=t=>formatter.format(t);
function motion(){ $('#motion').classList.toggle('paused',orbit.paused); $('#motion').textContent=orbit.paused?'继续动画':'暂停动画' }
motion();$('#motion').onclick=()=>{orbit.pause();motion()};$('#reset').onclick=orbit.reset;
filters.forEach((b,i)=>b.onclick=()=>{filter=i;render()});
for(const group of [cards,planets])group.forEach((b,i)=>{b.onclick=()=>choose(i);b.style.setProperty('--c',colors[i])});
const rendered=new WeakMap();
function paint(el,html){
 if(rendered.get(el)===html)return;
 el.innerHTML=html;
 rendered.set(el,html);
}
const formatter=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'medium',hour12:false});
function render(){
 filters.forEach((b,i)=>b.setAttribute("aria-pressed",String(filter===i)));
 const d=data,online=d?.online&&!drop,pending=!drop&&(!d||d.pending);
 $('#conn').textContent=demo?'模拟数据':drop?'看板断线':pending?'正在连接':online?(d.truncated?'Orca 部分可见':'Orca 已连接'):'Orca 断线';
 $('#conn').className=online?'ok':'';
 $('#version').textContent=d?.version?'Orca '+d.version:'Orca';
 $('#clock').textContent=d?.at?date(d.at).slice(-8):'--:--:--';
 $('#note').textContent=(demo?'仅为虚构示例，不读取本机数据。':drop?'显示上次快照，正在重连。':pending?'等待首个快照。':!online?'实时会话不可用，自动重试中。':(d.truncated?'列表被截断。':'')+'每 5 秒查询 Orca，显示最近一次上报状态。');
 labels.forEach((name,i)=>{
  const n=d?.nodes?.[i],a=online?n?.live:null,h=n?.history;
  const state=a&&Object.keys(a.counts).find(k=>a.counts[k]>0);
  const status=pending?'连接中':!online?'断线':words[state]||'会话不可见';
  const installed=n?.installed==null?'安装未知':n.installed?'已安装':'未检出';
  const sub=installed+'　·　进程 '+(n?.processes??'未知')+'　·　历史记录 '+(h?.records??'未知');
  const title='<span class="'+(!online&&!pending?'lost':state||'')+'">'+status+'</span>';
  const active=i===selected;
  const b=cards[i],p=planets[i];
  b.title=name+' · '+status+' · '+sub;
  b.setAttribute('aria-label',b.title);
  paint(p,'<strong>'+name+'</strong>'+title);
  for(const el of [b,p])el.setAttribute('aria-pressed',String(active));
  if(active){
   const desc=pending?'等待本机列表。':!online?'连接中断，暂时无法判断当前状态。':!a?.seen?'Orca 未上报此对象的会话，无法判断它是否在其他位置工作。':
    Object.entries(a.counts).filter(([,v])=>v).map(([k,v])=>words[k]+' '+v).join(' · ')+'，可识别的未结束会话 '+a.sessions+' 个。';
   const detail=$('#detail');detail.style.setProperty('--c',colors[i]);
   paint(detail,'<div class="identity"><h3>'+name+'</h3>'+title+'</div><p>'+desc+'</p>'+
    '<div class="readings"><div><small>同名进程</small><strong>'+(n?.processes??'未知')+'</strong></div>'+
    '<div><small>历史记录</small><strong>'+(h?.records??'未知')+'</strong></div></div>'+
    '<dl><dt>本机安装</dt><dd>'+installed+'</dd><dt>Token · 剩余额度 · 上下文占用</dt><dd>未知</dd></dl>');
  }
 });
 const rows=(d?.events||[]).map(e=>({...e,msg:words[e.type],i:ids.indexOf(e.id)}));
 d?.nodes?.forEach((n,i)=>{if(n.history?.activity)rows.push({i,at:n.history.activity,msg:'最近活动 · '+n.history.observed+' 条会话有活动时间',past:true})});
 const list=rows.filter(e=>filter===0||(filter===2)===!!e.past).sort((a,b)=>b.at-a.at);
 paint($('#events'),list.map(e=>'<div class="line"><time><span>'+date(e.at).slice(0,10)+'</span> '+date(e.at).slice(-8)+'</time><b style="--c:'+(colors[e.i]||'#a1b8d9')+'">'+(labels[e.i]||'Orca')+'</b><span>'+e.msg+'</span><em>'+(e.past?'历史活动':'本次连接')+'</em></div>').join('')||'<p class="sub">'+(filter===2?'未取得历史活动时间':'暂无观测记录')+'</p>');
 orbit.update(online?d:null,selected);
}
async function poll(){
 try{
  const r=await fetch('/snapshot',{cache:'no-store',signal:AbortSignal.timeout(3800)});
  const fresh=await r.json();
  if(!r.ok||fresh.app!=='orca-tribody-local'||!fresh.pending&&fresh.nodes.some((n,i)=>ids[i]!==n.id))throw Error();
  const stale=!!fresh.at&&Date.now()-fresh.at>16000;
  if(!fresh.pending&&fresh.at===data?.at&&stale===drop)return;
  data=fresh;drop=stale;
 }catch{if(drop)return;drop=true}
 finally{setTimeout(poll,2000)}
 render();
}
if(demo)data=demo;render();if(!demo)poll();