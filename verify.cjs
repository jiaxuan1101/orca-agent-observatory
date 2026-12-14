'use strict';
// Isolated synthetic unit cases. This file has no HTTP route and is never loaded by the server.
const assert=require('node:assert/strict');
const {projection,shapes,reduceAgents,monitor}=require('./adapter.cjs');
function parse(doc,width){
 const bytes=Buffer.from(JSON.stringify(doc));
 const p=projection(shapes.list);
 for(let i=0;i<bytes.length;i+=width)p.write(bytes.subarray(i,i+width));
 return p.end();
}
const sample={ok:true,result:{agents:[
 {agent:'codex',state:'working',orcaSessionId:'fixture-01',title:'EXCLUDED',lastAssistantMessage:'EXCLUDED " \\ \n x 中文',worktreeId:'EXCLUDED'},
 {agent:'codex',state:'working',orcaSessionId:'fixture-01'},
 {agent:'antigravity',state:'waiting',orcaSessionId:null},
 {agent:'mimo-code',state:'done',orcaSessionId:'fixture-02'},
 {agent:'other',state:'working',extra:{agent:'codex',state:'working'}}
],truncated:false,extra:['EXCLUDED',{state:'EXCLUDED'}]}};
const list=parse(sample,1);
for(const width of [2,7,128,1024])assert.deepEqual(parse(sample,width),list);
assert(!/EXCLUDED|fixture|lastAssistant|title|worktree/.test(JSON.stringify(list)));
const a=reduceAgents(list);
assert.equal(a[0].sessions,1);assert.equal(a[0].counts.working,1);
assert.equal(a[1].sessions,0);assert.equal(a[1].counts.waiting,1);
assert.equal(a[2].sessions,0);assert.equal(a[2].counts.done,1);
assert.throws(()=>parse({ok:false},2));
assert.throws(()=>reduceAgents({}));
let m=monitor();
assert.equal(m(a).length,1);assert.equal(m(structuredClone(a)).length,1);
assert.equal(m(null).length,2);assert.equal(m(null).length,2);
assert.deepEqual(m(a).map(x=>x.type),['restored','lost','online']);
assert.equal(m(a).length,3);
const b=reduceAgents({...list,agents:list.agents.slice(2)});
assert.equal(m(b)[0].type,'hidden');assert.equal(m(b).length,4);
console.log('PASS synthetic only: byte projection, privacy, mapping, satellite counts, de-duplication, disconnect and recovery');
async function live(){
 const base='http://127.0.0.1:17863';
 for(const url of ['/','/orbit','/orbit.js','/style.css','/view.js','/snapshot'])assert.equal((await fetch(base+url)).status,200);
 assert.equal((await fetch(base+'/snapshot',{method:'POST'})).status,405);
 assert.equal((await fetch(base+'/snapshot',{headers:{Origin:'https://example.invalid'}})).status,403);
 for(const url of ['/adapter.cjs','/.instance','/verify.cjs','/stop'])assert.equal((await fetch(base+url)).status,404);
 const s=await (await fetch(base+'/snapshot')).json();
 assert.deepEqual(s.nodes.map(r=>r.id),['codex','antigravity','mimo-code']);
 assert(!/orcaSessionId|workspace|title|lastAssistant|prompt|commandLine|worktreeId|[A-Z]:\\/.test(JSON.stringify(s)));
 console.log('PASS actual GET routes, denied POST and foreign Origin, private files and snapshot field checks. Orca online:',s.online);
}
if(process.argv.includes('--live'))live().catch(e=>{console.error(e);process.exitCode=1});