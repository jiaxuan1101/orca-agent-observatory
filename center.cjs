'use strict';
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {spawn}=require('node:child_process');
const {ids,query,history,processes,monitor,reduceAgents}=require('./adapter.cjs');
const host='127.0.0.1',port=17863,base='http://'+host+':'+port;
const marker=path.join(__dirname,'.instance'),stopFile=path.join(__dirname,'.stop');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function read(file){try{return fs.readFileSync(file,'utf8')}catch{return ''}}
async function ready(){
 try{const r=await fetch(base+'/snapshot',{redirect:'error',signal:AbortSignal.timeout(900)});
 return r.ok&&(await r.json()).app==='orca-tribody-local'}catch{return false}
}
async function control(action){
 if(action==='start'){
  if(await ready())return console.log(base);
  const p=spawn(process.execPath,[__filename,'serve'],{detached:true,windowsHide:true,stdio:'ignore',cwd:__dirname});
  p.unref();
  for(let n=0;n<30;n++){await sleep(200);if(await ready())return console.log(base)}
  throw Error('Failed to start. Check port 17863 or run node center.cjs serve.');
 }
 if(action==='stop'){
  if(!await ready())return console.log('Not running');
  let instance=read(marker);
  if(!/^[0-9a-f]{32}$/.test(instance))throw Error('No matching local instance');
  fs.writeFileSync(stopFile,instance);
  for(let n=0;n<30;n++){await sleep(200);if(!await ready())return console.log('Stopped')}
  throw Error('Timed out');
 }
 throw Error('Use start or stop');
}
function serve(){
 const instance=require('node:crypto').randomBytes(16).toString('hex');
 const assets=new Map([['/',['index.html','text/html']],['/orbit',['index.html','text/html']],['/style.css',['style.css','text/css']],['/orbit.js',['orbit.js','text/javascript']],['/view.js',['view.js','text/javascript']]]);
 const update=monitor();
 let snapshot={app:'orca-tribody-local',pending:true},lastGood=null,metaAt=0,procs=null,hist=null,installed=null,version=null;
 let lastVisit=Date.now(),busy=false,stopping=false;
 async function sample(){
  if(busy||stopping)return;
  busy=true;
  const meta=Date.now()-metaAt>=30000||!snapshot.online,refreshProc=Date.now()-(snapshot.procAt||0)>=11000;
  let agents=null,truncated=false;
  try{
   const [list,status,found,p]=await Promise.all([query('list').catch(()=>null),
    meta?query('status').catch(()=>null):null,meta?query('installed').catch(()=>null):null,
    refreshProc?processes():procs]);
   procs=p;
   if(meta){
    metaAt=Date.now();hist=history();
    installed=Array.isArray(found?.agents)?ids.map(id=>found.agents.some(a=>a.id===id)):null;
    version=status?.target?.kind==='local'&&status.runtime?.reachable===true&&/^\d+(\.\d+){1,3}$/.test(status.runtime.appVersion)?status.runtime.appVersion:null;
   }
   agents=reduceAgents(list);truncated=list.truncated;
   lastGood=Date.now();
  }catch{}
  const at=Date.now();
  snapshot={app:'orca-tribody-local',at,lastGood,online:!!agents,version,truncated,
   metaAt,procAt:refreshProc?at:snapshot.procAt,events:update(agents,at),links:[],
   nodes:ids.map((id,i)=>({id,live:agents?.[i]??null,installed:installed?.[i]??null,
     processes:procs?.[i]??null,history:hist?.[i]??null}))};
  busy=false;
 }
 const server=http.createServer((req,res)=>{
  const h=req.headers;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  const fail=code=>{res.writeHead(code);res.end()};
  if(h.host!==host+':'+port||(h.origin&&h.origin!==base)||!['same-origin','none',undefined].includes(h['sec-fetch-site'])&&req.url==='/snapshot')return fail(403);
  if(req.method!=='GET')return fail(405);
  if(req.url==='/snapshot'){
   if(Date.now()-lastVisit>20000)sample();
   lastVisit=Date.now();
   res.setHeader('Content-Type','application/json; charset=utf-8');
   return res.end(JSON.stringify(snapshot));
  }
  const file=assets.get(req.url);if(!file)return fail(404);
  res.setHeader('Content-Type',file[1]+'; charset=utf-8');
  fs.readFile(path.join(__dirname,file[0]),(err,body)=>err?fail(503):res.end(body));
 });
 server.listen(port,host,()=>{
  fs.writeFileSync(marker,instance);
  sample();
  const cycle=setInterval(()=>{if(Date.now()-lastVisit<20000)sample()},5000);
  const signal=setInterval(()=>{
   if(read(stopFile)===instance){
    stopping=true;clearInterval(cycle);clearInterval(signal);
    server.close();server.closeAllConnections();
   }
  },500);
 });
}
if(process.argv[2]==='serve')serve();else control(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1});