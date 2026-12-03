import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../index.html',import.meta.url),'utf8');
function between(from,to) {
  const start=source.indexOf(from), end=source.indexOf(to,start+1);
  assert.ok(start>=0 && end>start, `missing section: ${from}`);
  return source.slice(start,end);
}
function today(worn=false, available=true) {
  const target = {innerHTML:''};
  const p={id:'sample',name:'Sample',brand:'Brand'};
  const ctx={
    $:()=>target, OCC:{office:'上班'}, S:{ctx:{occ:'office'},perfumes:[p],seenRecommendations:new Set()},
    TODAY:'2026-12-03', RECOMMENDATION_BATCH_SIZE:4,
    renderWeather:()=>'<div class="weather">weather</div>',
    renderPeriodPicker:()=>'<div class="period-picker">period</div>',
    renderIntent:()=>'<details id="intent-panel">sentence</details>',
    recommend:()=>available ? [{p,why:['主要理由','其他理由']}] : [],
    wearsOn:()=>worn ? [{perfumeId:p.id,time:'12:00'}] : [], byId:()=>p,
    recommendationOrder:x=>x, sprayAdvice:()=>({range:'1–2',reason:'噴量提示'}), altReasons:()=>[],
    lastWorn:()=>({last:{}}), sinceText:()=>'', esc:x=>String(x), famColor:()=>'', famChips:()=>'', photo:()=>'', metric:()=>'', availableToWear:()=>true
  };
  vm.runInNewContext(between('function renderToday(){','const comparePerfumes =')+'\nrenderToday();',ctx);
  return target.innerHTML;
}
test('Today prioritizes pick, spray and main reason while keeping controls and all reasons',()=>{
  const h=today();
  const order=['period-picker','class="card pick"','建議噴','主要理由','today-actions','其他理由','id="intent-panel"'];
  for(let i=0;i<order.length;i++){
    const pos=h.indexOf(order[i]);
    assert.ok(pos>=0 && (!i || pos>h.indexOf(order[i-1])),order[i]);
  }
  assert.equal(h.split('主要理由').length,2);
});
test('Today keeps sentence selection when there are no picks and preserves the recorded card',()=>{
  assert.match(today(false,false),/目前沒有可推薦的香水[\s\S]*id="intent-panel"/);
  const h=today(true);
  assert.match(h,/已記錄/);
  assert.match(h,/今天的使用紀錄/);
  assert.doesNotMatch(h,/建議噴|主要理由/);
});
test('clearing search and scent leaves the selected inventory group alone',()=>{
  const state={stock:'wish',q:' test ',fam:'wood',famOpen:true};
  const ctx={STOCK_SEG:{active:'現有',wish:'想買',all:'全部'},FAM:{wood:'木質'},S:state};
  const run=vm.runInNewContext(between('function shelfFilterState(', 'function renderShelf(){')+'\n({shelfFilterState,clearShelfFilters})',ctx);
  const filtered=run.shelfFilterState(state);
  assert.equal(filtered.scope,'想買');
  assert.equal(filtered.family,'木質');
  assert.equal(filtered.active,true);
  run.clearShelfFilters(state);
  assert.deepEqual(state,{stock:'wish',q:'',fam:null,famOpen:false});
  assert.equal(run.shelfFilterState(state).active,false);
  assert.equal(run.shelfFilterState({stock:'all',q:' ',fam:null}).scope,'全部持有');
});

