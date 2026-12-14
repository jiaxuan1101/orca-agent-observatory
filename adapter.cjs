'use strict';
const fs=require('node:fs'), path=require('node:path'), {spawn}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {createHmac,randomBytes}=require('node:crypto');
const key=randomBytes(32);
const ids=['codex','antigravity','mimo-code'];
const states=['working','blocked','waiting','done','unknown'];
const tag=s=>createHmac('sha256',key).update(s).digest('hex').slice(0,20);

// Schema-directed streaming projection. Skip other strings as bytes, even across
// chunk boundaries. Never decode titles, last replies, workspace fields or stderr.
const row={agent:1,state:1,orcaSessionId:1};
const shapes={
 list:{ok:1,result:{agents:[row],truncated:1}},
 installed:{ok:1,result:{agents:[{id:1}]}},
 status:{ok:1,result:{target:{kind:1},runtime:{reachable:1,appVersion:1}}}
};
function projection(schema){
 const root={out:{},spec:{data:schema},k:'data'}, stack=[root];
 let str=false,escape=false,readingKey=false,buf=[],capture=false,bytes=0;
 const frame=()=>stack.at(-1);
 function next(){let {spec,k}=frame();return Array.isArray(spec)?spec[0]:spec&&Object.hasOwn(spec,k)?spec[k]:null}
 function insert(v){
  let {out,k}=frame();
  if(Array.isArray(out))out.push(v);
  else if(out)out[k]=k==='orcaSessionId'&&typeof v==='string'?tag(v):v;
 }
 function atom(){if(buf.length){if(next()===1)insert(JSON.parse(Buffer.from(buf).toString()));buf=[]}}
 return {
  write(chunk){
   bytes+=chunk.length;if(bytes>8e6)throw Error('size');
   for(const b of chunk){
    const f=frame();
    if(str){
     if(capture){if(buf.length>512)throw Error('field');buf.push(b)}
     if(escape)escape=false;
     else if(b===92)escape=true;
     else if(b===34){
      str=false;
      if(capture){
       const val=JSON.parse(Buffer.from(buf).toString());
       if(readingKey)f.k=val;else insert(val);
      }
      buf=[];
     }
     continue;
    }
    if(b===34){str=true;readingKey=f.key;capture=readingKey?!!f.spec:next()===1;if(capture)buf=[34];continue}
    if(b===123||b===91){
     const spec=next(),array=b===91;
     if(stack.length>60||spec&&(spec===1||Array.isArray(spec)!==array))throw Error('shape');
     const out=spec?(array?[]:{}):null;
     if(spec)insert(out);
     stack.push({spec,out,key:!array,array});continue;
    }
    if(b===58){f.key=false;continue}
    if(b===44||b===125||b===93){
     atom();if(b===44)f.key=!f.array;
     else if(stack.length<=1||stack.pop().array!==(b===93))throw Error('invalid');
     continue;
    }
    if(b>32&&next()===1){if(buf.length>32)throw Error('atom');buf.push(b)}
   }
  },
  end(){let d=root.out.data;if(str||stack.length!==1||d?.ok!==true||!d.result)throw Error('unavailable');return d.result}
 };
}
const cli=path.join(process.env.LOCALAPPDATA,'Programs','orca','resources','bin','orca.exe');
function query(kind){
 const args=kind==='status'?['status']:['agent',kind];
 return new Promise((resolve,reject)=>{
  const p=spawn(cli,[...args,'--environment','local','--json'],{windowsHide:true,stdio:['ignore','pipe','ignore'],timeout:7500});
  const filter=projection(shapes[kind]);let failed=false;
  p.on('error',reject);
  p.stdout.on('data',chunk=>{if(!failed)try{filter.write(chunk)}catch{failed=true;p.kill()}});
  p.on('close',code=>{try{if(code||failed)throw Error();resolve(filter.end())}catch{reject(Error('offline'))}});
 });
}
function processes(){
 const file=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const cmd="foreach($group in @('codex','Antigravity,agy','mimo,mimo-code,mimocode')) { @(Get-Process -Name ($group.Split(',')) -ErrorAction SilentlyContinue).Count }; exit 0";
 return new Promise(resolve=>{
  const p=spawn(file,['-NoLogo','-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,stdio:['ignore','pipe','ignore'],timeout:5000});
  let counts='';p.stdout.on('data',b=>counts+=b);p.on('error',()=>resolve(null));
  p.on('close',code=>resolve(!code&&/^\s*\d+\s+\d+\s+\d+\s*$/.test(counts)?counts.trim().split(/\s+/).map(Number):null));
 });
}
// Optional, version-specific historical aggregate. Never used as a live signal.
function history(){
 let db;
 try{
  const file=path.join(process.env.APPDATA,'orca','agent-session-domain.db');
  if(!fs.existsSync(file+'-shm')||!fs.existsSync(file+'-wal'))return null;
  db=new DatabaseSync(file,{readOnly:true,allowExtension:false,timeout:80});
  db.exec('PRAGMA query_only=ON;PRAGMA trusted_schema=OFF;PRAGMA temp_store=MEMORY');
  const rows=db.prepare(SQL).all();
  return ids.map(id=>{
   const r=rows.find(v=>v.provider===id);
   return {records:r?.records||0,observed:r?.observed||0,activity:Number.isSafeInteger(r?.activity)?r.activity:null};
  });
 }catch{return null}finally{db?.close()}
}
const SQL=`SELECT json_extract(r.record_json,'$.provider') AS provider,
 count(*) AS records,
 count(a.last_activity_at) AS observed, max(a.last_activity_at) AS activity
 FROM agent_session_records r LEFT JOIN
 (SELECT session_id,max(last_activity_at) AS last_activity_at FROM journal_provider_activity GROUP BY session_id) a
 ON a.session_id=r.session_id
 WHERE json_extract(r.record_json,'$.provider') IN ('codex','antigravity','mimo-code') GROUP BY provider`;

function reduceAgents(list) {
 if(!Array.isArray(list?.agents)||typeof list.truncated!=='boolean')throw Error('invalid');
 return ids.map(id=>{
  const group=new Map();let unnamed=0;
  for(const r of list.agents){
   if(typeof r.agent!=='string'||r.agent.toLowerCase()!==id)continue;
   const state=states.includes(r.state)?r.state:'unknown';
   const sid=r.orcaSessionId||'#'+(++unnamed);
   if(!group.has(sid)||states.indexOf(state)<states.indexOf(group.get(sid)))group.set(sid,state);
  }
  const counts=Object.fromEntries(states.map(s=>[s,0]));
  let sessions=0;
  for(const [k,s] of group){counts[s]++;if(!k.startsWith('#')&&s!=='done')sessions++}
  return {id,counts,sessions,seen:group.size};
 });
}
function monitor(){
 let prev=null,online=null,seq=0;
 const events=[];
 function add(type,id,at){events.unshift({seq:++seq,type,id,at});events.length=Math.min(events.length,40)}
 return (agents,at=Date.now())=>{
  const ok=!!agents;
  if(ok!==online)add(ok?(online===null?'online':'restored'):'lost',null,at);
  if(ok){
   for(let i=0;i<ids.length;i++){
    let a=agents[i],b=prev?.[i];
    if(b&&JSON.stringify(a)!==JSON.stringify(b))add(a.seen?states.find(s=>a.counts[s]):'hidden',a.id,at);
   }
   prev=agents;
  }
  online=ok;return events.slice();
 };
}
module.exports={query,history,processes,ids,monitor,reduceAgents,projection,shapes};
