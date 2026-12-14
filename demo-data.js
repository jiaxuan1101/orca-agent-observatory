'use strict';
// Deterministic example: no network, user files, or real session records.
(() => {
 const now=Date.now();
 const make=(id,state,sessions,records)=>({id,installed:true,processes:null,
  live:{id,seen:sessions||1,sessions,counts:{working:0,blocked:0,waiting:0,done:0,unknown:0,[state]:sessions||1}},
  history:{records,observed:1,activity:now-records*60000}});
 window.orcaObservatoryDemo={app:'orca-tribody-local',at:now,online:true,version:null,truncated:false,links:[],
  nodes:[make('codex','working',3,12),make('antigravity','waiting',2,7),make('mimo-code','done',0,4)],
  events:[{type:'online',id:null,at:now-720000},{type:'working',id:'codex',at:now-180000},
   {type:'waiting',id:'antigravity',at:now-80000},{type:'done',id:'mimo-code',at:now-20000}]};
})();
