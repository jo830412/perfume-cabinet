import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
function part(from,to){
  const a=html.indexOf(from), b=html.indexOf(to,a+1);
  assert.ok(a>=0 && b>a,`missing app code: ${from}`);
  return html.slice(a,b);
}
test('backup preview matches both exact pasted content and the versions it would overwrite',()=>{
  const h=vm.runInNewContext(part('function backupImportPlan(', 'function renderPrefs(){')+'\n({backupImportPlan,canConfirmBackup})');
  const data={perfumes:{a:{id:'a'},b:{id:'b'},c:{id:'c'},d:{id:'d',del:true}},wears:{x:{id:'x'},y:{id:'y',del:true}}};
  const existing={perfumes:{a:{t:1},c:{t:2,del:true},d:{t:3}},wears:{x:{t:9},y:{t:7}}};
  const plan=h.backupImportPlan(data,existing);
  assert.deepEqual({...plan.perfumes},{add:1,overwrite:1,restore:1,remove:1});
  assert.deepEqual({...plan.wears},{add:0,overwrite:1,restore:0,remove:1});
  const preview={raw:'backup A',plan};
  assert.equal(h.canConfirmBackup(preview,'backup A',plan),true);
  assert.equal(h.canConfirmBackup(preview,'backup B',plan),false);
  existing.wears.x={t:10};
  assert.equal(h.canConfirmBackup(preview,'backup A',h.backupImportPlan(data,existing)),false);
});
test('sync display does not claim backup success without authorization or a successful backup',()=>{
  const fn=vm.runInNewContext(part('function driveSyncState(', 'const Sync =')+'\ndriveSyncState');
  const s={on:true,valid:()=>false,last:123,dirty:false,busy:false,error:null};
  assert.equal(fn(s).key,'auth');
  s.valid=()=>true;
  s.error='failed';
  assert.equal(fn(s).key,'failed');
  s.error=null; s.last=null;
  assert.equal(fn(s).key,'waiting');
  s.last=456; s.dirty=true;
  assert.equal(fn(s).key,'waiting');
  s.dirty=false;
  assert.equal(fn(s).key,'synced');
});
test('log month navigation crosses years, returns to current month and never goes into the future',()=>{
  const next=vm.runInNewContext(part('function logMonthFor(', 'function renderLog(){')+'\nlogMonthFor');
  assert.equal(next('2025-12',1,'2026-12'),'2026-01');
  assert.equal(next('2024-04','current','2026-12'),'2026-12');
  assert.equal(next('2026-12',1,'2026-12'),'2026-12');
});

test('changes saved during an upload remain pending until a later successful upload',async()=>{
  const local=new Map([['gd-on',true]]);
  const next=[];
  const scope={
    lsGet:key=>local.get(key),lsSet:(key,val)=>local.set(key,val),
    setTimeout:fn=>{next.push(fn);return next.length;},clearTimeout:()=>{},
    Store:{data:{perfumes:{},wears:{}}},S:{view:'today'}
  };
  const sync=vm.runInNewContext(part('function driveSyncState(', 'const fmtTime =')+'\nSync',scope);
  sync.valid=()=>true; sync.chip=()=>{}; sync.findFile=async()=> 'fixture';
  let finish;
  sync.api=(url)=>url.includes('alt=media') ? Promise.resolve({json:()=>Promise.resolve(null)}) : new Promise(resolve=>{finish=resolve;});
  const first=sync.run();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(typeof finish,'function');
  sync.schedule();
  finish({});
  await first;
  assert.equal(sync.dirty,true);
  assert.equal(local.get('gd-dirty'),true);
  assert.ok(next.length>=2);
  sync.api=async()=>({json:async()=>null});
  await sync.run();
  assert.equal(sync.dirty,false);
  assert.equal(local.get('gd-dirty'),false);
});

