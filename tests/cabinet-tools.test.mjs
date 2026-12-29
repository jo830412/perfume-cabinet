import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const enrichment = createRequire(import.meta.url)('../enrichment.js');
const insights = createRequire(import.meta.url)('../insights.js');
const html = readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source = html.split('<script>\n(() => {')[1].split('S.weather = lsGet("wx");')[0];
const catalog = JSON.parse(readFileSync(new URL('../perfumes.json',import.meta.url),'utf8'));

function setup(){
  const stamp=Date.parse("2026-07-10T13:30:00+08:00");
  class Clock extends Date {
    constructor(...args){super(...(args.length?args:[stamp]))}
    static now(){return stamp}
    getHours(){return 13}
    getDate(){return 10}
  }
  const nodes={},noop=()=>{},saved=new Map();
  const $=s=>nodes[s]||=({hidden:true,setAttribute:noop,style:{removeProperty:noop},classList:{add:noop,remove:noop,toggle:noop},
    addEventListener:noop,querySelectorAll:()=>[],isConnected:true,insertAdjacentHTML(position,h){this.innerHTML=(this.innerHTML||"")+h;}});
  const env={Date:Clock,window:{addEventListener:noop,scrollTo:noop},location:{hash:""},
    localStorage:{getItem:k=>saved.get(k),setItem:(k,x)=>saved.set(k,x)},
    document:{addEventListener:noop,querySelector:$,querySelectorAll:()=>[],body:$("body")},
    Image:class{set src(url){if(url==="bad.png")this.onerror();else this.onload();}},
    setTimeout:noop,clearTimeout:noop,PerfumeEnrichment:enrichment,CabinetInsights:insights};
  const app=vm.runInNewContext("(()=>{"+source+`
    return {S,Store,TODAY,LKEY,recommend,matchIndex,routeHours,routeSummary,rankRoute,validRoute,routeSpray,currentRoute,
      learnedScore,inspectShelf,applyRepairs,wearContext,feedbackSheet,rankingSheet,healthSheet,renderToday,routeEditor,changeRoute,renderPrefs,
      auditIdentity,changeEnvironment,profile,sprayAdvice,purchaseResult,purchaseSheet,previewPurchase,pairingSheet,reportSheet,renderLog,renderShelf}
    })()`,env);
  app.Store.mergeBundle(structuredClone(catalog));
  app.Store.save(false);
  return {...app,nodes,saved,$};
}
const ctx={occ:"office",temp:29,guessed:false,wet:false};
const stop=(hour,env="outdoor",occ="office")=>({hour,env,occ});
const plan={end:24,stops:[stop(13,"car"),stop(14,"indoor"),stop(19,"mixed","casual"),stop(20,"indoor"),stop(23,"car")]};
function weather(day){
  const start=Date.parse(day+"T00:00:00+08:00");
  return {date:day,slot:Math.floor(Date.now()/3600000),rows:Array.from({length:24},(_,h)=>({at:start+h*36e5,feels:h<18?31:22,humidity:60})),
    rain:[{start,end:start+18*36e5,value:70}],descriptions:[]};
}
test("route uses only remaining hours, precise rain intervals and day/night",()=>{
  const a=setup(),w=weather(a.TODAY);
  const hrs=a.routeHours(plan,ctx,w,a.TODAY,17);
  assert.equal(hrs.length,7);
  assert.equal(hrs[0].period,"day");assert.equal(hrs[0].temp,31);assert.equal(hrs[0].wet,true);
  assert.equal(hrs[1].period,"night");assert.equal(hrs[1].temp,22);assert.equal(hrs[1].wet,false);
  assert.equal(hrs[2].occ,"casual");assert.equal(hrs.at(-1).env,"car");
  assert.equal(a.routeSummary(hrs).occ,"office");
  assert.equal(a.routeHours(plan,ctx,w,a.TODAY,24).length,0);
  assert.equal(a.validRoute({end:24,stops:[stop(16),stop(16)]}),false);
  assert.equal(a.validRoute({end:16,stops:[stop(17)]}),false);
  assert.equal(a.validRoute({end:24,stops:[stop(20,"bogus")]}),false);
});
test("missing hours are estimated without inventing heat or extending Apple weather",()=>{
  const a=setup();
  const hrs=a.routeHours(plan,{...ctx,src:"apple",temp:36},null,a.TODAY,14);
  assert.equal(hrs[0].temp,36);assert.equal(hrs[0].guessed,false);assert.equal(hrs[1].guessed,true);
  assert.equal(a.routeSummary(hrs).guessed,true);
  assert.match(a.routeSpray({longevity:4},hrs).reason,/20:00/);
  assert.equal(a.routeSpray({strength:3},hrs).range,"1–2");
  assert.doesNotMatch(a.routeSpray({},hrs.slice(-1)).reason,/\d\d:00/);
});
test("summary scores account for every point, including preferences and route hours",()=>{
  const a=setup(),{S,TODAY}=a;
  S.weather=weather(TODAY);
  const intent={prefer:["mint","fresh"],avoid:["rose"],diffusion:"low"};
  for (const c of [{...ctx,intent},{...ctx,intent,plan}]){
    const rows=a.recommend(TODAY,c);
    assert.equal(rows.length,20);
    for (const [i,row] of rows.entries()){
      const sum=Object.values(row.parts).reduce((sum,v)=>sum+v,0);
      assert.ok(Math.abs(sum-row.score)<1e-9);
      if (i>0) assert.ok(a.matchIndex(row.score)<=a.matchIndex(rows[i-1].score));
      if (!c.plan) continue;
      const mean=row.segments.reduce((n,r)=>n+r.score,0)/11;
      assert.ok(Math.abs(mean+(row.parts["長行程留香"]||0)-row.score)<1e-9);
    }
  }
  assert.equal(a.matchIndex(0),50);
});
test("inside and driving reduce weather effects and penalize strong diffusion",()=>{
  const a=setup();
  a.S.perfumes=[{id:"test",occ:["office"],strength:5,families:["amber"]}];
  const parts=env=>a.recommend(a.TODAY,{...ctx,temp:36,env})[0].parts;
  assert.ok(parts("car")["近距離擴散"]<parts("indoor")["近距離擴散"]);
  assert.equal(parts("outdoor")["高溫與厚重度"]*.25,parts("indoor")["高溫與厚重度"]);
});
test("feedback is context-sensitive, bounded, reversible and grouped by day",()=>{
  const a=setup(),p=a.S.perfumes[0];
  const w={...ctx,date:"2026-07-09",perfumeId:p.id,feedback:{power:"strong",fit:1,last:"short",again:"no"}};
  const learn=(wears,options={})=>a.learnedScore(p,{...ctx,...options},wears);
  assert.ok(learn([w])<0);assert.equal(learn([w,w]),learn([w]));
  assert.ok(learn([w],{occ:"casual"})>learn([w]));assert.equal(learn([w],{temp:20}),0);
  assert.equal(learn([{...w,del:true}]),0);assert.equal(learn([{...w,perfumeId:"x"}]),0);
  assert.ok(learn([{...w,feedback:{fit:5,last:"long",power:"ok",again:"yes"}}])>0);
  const many=Array.from({length:20},(_,i)=>({...w,date:String(i)}));
  assert.ok(learn(many)<learn([w]) && learn(many)>-2);
  a.S.wearList=many;
  const score=()=>a.recommend(a.TODAY,ctx).find(x=>x.p.id===p.id).score;
  const on=score();a.S.learning=false;
  assert.ok(Math.abs(score()+learn(many)-on)<1e-9);
});
test("blank, ambiguous and conflicting editions never get an invented profile",()=>{
  const a=setup();
  const hero={brand:"Burberry",name:"Hero"};
  const input=[hero,{...hero,conc:"EDP",source:a.S.perfumes.find(p=>p.name==="Hero").source},
    {...hero,conc:"EDT",customVersion:true},{...hero,conc:"EDP",name:"Hero EDT"},{brand:"假設品牌",name:"香水",conc:"EDP"}];
  const result=a.inspectShelf(input);
  for(const r of result) assert.equal(Object.keys(r.patch).length,0);
  assert.ok(result[1].issues.some(v=>v.includes("不一致")));
  for(const r of a.inspectShelf(a.S.perfumes)) assert.ok(!r.issues.some(x=>x.includes("不一致")||x.includes("重複")),r.p.name);
});
test("repair previews, retains partial season values, duplicate IDs, photo, user data and history",async()=>{
  const a=setup(),p={id:"local",brand:"Louis Vuitton",name:"Imagination",conc:"EDP",photo:"bad.png",occ:["office"],rating:4,
    seasons:{spring:0},memo:"我的紀錄",notes:"自訂香調"};
  await a.Store.savePerfume(p);
  const id=await a.Store.addWear({date:a.TODAY,perfumeId:p.id,feedback:{fit:4}});
  const rows=a.inspectShelf(a.S.perfumes);
  const row=rows.find(r=>r.p.id===p.id);
  assert.ok(row.issues.includes("可能重複收藏"));
  assert.equal(row.patch.seasons.spring,0);assert.ok(row.patch.seasons.summer>0);
  assert.equal(row.patch.notes,undefined);assert.equal(row.p.seasons.summer,undefined);
  await a.healthSheet();
  assert.match(a.$("#image-issues").innerHTML,/原圖載入失敗/);
  assert.ok(a.applyRepairs(rows));assert.equal(a.applyRepairs(rows),false);
  const saved=JSON.parse(a.saved.get(a.LKEY));
  for (const k of ["photo","occ","rating","memo","notes"]) assert.deepEqual(saved.perfumes.local[k],p[k]);
  assert.equal(saved.wears[id].feedback.fit,4);
  assert.equal(Object.keys(saved.perfumes).length,21);
});
test("today, feedback, ranking, plan and settings render from the same logged record",async()=>{
  const a=setup();a.S.weather=weather(a.TODAY);
  a.routeEditor();assert.match(a.$("#stops").innerHTML,/第 5 段/);
  a.changeRoute(plan);
  assert.match(a.$("#v-today").innerHTML,/逐時天氣/);
  const p=a.S.perfumes[0];
  const id=await a.Store.addWear({date:a.TODAY,perfumeId:p.id,...a.wearContext(a.S.ctx)});
  a.feedbackSheet(id,"today");assert.match(a.$("#sheet-body").innerHTML,/類似天氣/);
  const form=a.$("#feedback-form");
  form.querySelectorAll=()=>[{dataset:{field:"fit",choice:"5"}}];
  form.onsubmit({preventDefault(){}});
  await Promise.resolve(); await Promise.resolve();
  assert.equal(a.Store.data.wears[id].feedback.fit,5);
  a.rankingSheet();assert.match(a.$("#sheet-body").innerHTML,/個人回饋/);
  assert.match(a.$("#sheet-body").innerHTML,/各時段原始分/);
  a.renderPrefs();assert.match(a.$("#v-prefs").innerHTML,/已回饋 1 筆/);
  a.changeRoute(null);
  assert.match(a.$("#v-today").innerHTML,/選香時段/);
});

test("wear feedback respects the range of a route and keeps the old record if storage is full",async()=>{
  const a=setup(),p=a.S.perfumes[0];
  a.S.weather=weather(a.TODAY);
  const snapshot=a.wearContext({...ctx,plan});
  assert.equal(snapshot.lowFeels,22);
  assert.equal(snapshot.highFeels,31);
  const id=await a.Store.addWear({date:a.TODAY,perfumeId:p.id,...snapshot,feedback:{fit:5}});
  const wear=a.Store.data.wears[id];
  assert.ok(a.learnedScore(p,{...ctx,temp:31},[wear])>0);
  assert.ok(a.learnedScore(p,{...ctx,temp:22},[wear])>0);
  assert.equal(a.learnedScore(p,{...ctx,temp:14},[wear]),0);
  a.saved.set=()=>{throw new Error("full")};
  await assert.rejects(a.Store.updateWear(id,{feedback:null}),/full/);
  assert.equal(a.Store.data.wears[id].feedback.fit,5);
});

test("existing editions receive missing public fields on load, without changing history or personal preferences",()=>{
  const a=setup(),store=a.Store;
  const local=(id,p)=>({...p,id,t:27,occ:["casual"],rating:5,photo:"local.png",memo:"custom",customVersion:true});
  const prior=(key,patch={})=>local(key,{...catalog.perfumes.find(p=>p.id===key),...patch});
  const preset=name=>catalog.variants.find(p=>p.name===name);
  const incomplete={seasons:{winter:null,spring:41,summer:100,fall:20,day:93,night:0},strength:null,longevity:0};
  const entries=[
    prior("explorer",{detailsVer:catalog.details["106403"].ver}),
    prior("bleu-exclusif",{conc:"Extrait",notes:catalog.details["113429"].notes}),
    prior("terre",{detailsVer:catalog.details["8282"].ver}),
    local("a",{...preset("Purpose 50"),accords:[]}),
    local("b",{...preset("阿文圖斯 Aventus"),strength:0}),
    local("c",{name:"Neroli Portofino",brand:"Tom Ford",conc:"EDP",...structuredClone(incomplete)}),
    local("d",{...preset("Eau de Minthé"),source:"https://www.fragrantica.com/perfume/Diptyque/Eau-de-Minthe-54387.html",
      notes:"前調：薄荷｜中調：玫瑰｜後調：廣藿香",...structuredClone(incomplete)})
  ];
  const history={day:{date:a.TODAY,perfumeId:"a",feedback:{power:"ok"},t:12}};
  store.data={perfumes:Object.fromEntries(entries.map(p=>[p.id,p])),wears:structuredClone(history)};
  store.mergeBundle(structuredClone(catalog));store.save(false);
  assert.equal(a.S.perfumes.length,catalog.perfumes.length+4);
  for(const r of a.inspectShelf(a.S.perfumes)){
    assert.equal(r.issues.length,0,r.p.name+" "+r.issues.join(","));
    assert.equal(Object.keys(r.patch).length,0,r.p.name);
  }
  const ps=store.data.perfumes;
  assert.equal(ps["bleu-exclusif"].conc,"Parfum");
  assert.equal(ps.explorer.accords[0][0],"citrus");
  assert.match(ps.terre.notes,/中調：燧石.*紫蘇.*Fragrantica/);
  assert.equal(ps.a.seasons.winter,100);assert.equal(ps.b.seasons.summer,100);
  assert.ok(ps.a.strength>ps.b.strength && ps.b.strength>=ps.c.strength);
  assert.equal(ps.c.seasons.winter,6);assert.equal(ps.d.seasons.winter,25);
  for (const p of [ps.c,ps.d]){assert.equal(p.seasons.spring,41);assert.equal(p.seasons.night,0);}
  for (const p of entries){
    assert.equal(p.t,27);assert.equal(p.memo,"custom");assert.equal(p.rating,5);
    assert.equal(p.photo,"local.png");assert.deepEqual(p.occ,["casual"]);
  }
  assert.deepEqual(store.data.wears,history);
  const snapshot=JSON.stringify(store.data);
  store.mergeBundle(store.bundle);
  assert.equal(JSON.stringify(store.data),snapshot);
  assert.ok(a.recommend(a.TODAY,ctx).every(row=>Number.isFinite(row.score)));
});
test("edition supplements respect other concentrations, conflicting sources and custom edits",async()=>{
  const a=setup(),store=a.Store;
  const base={brand:"Tom Ford",name:"Neroli Portofino",conc:"EDP"};
  const other=[{...base,conc:"Parfum"},{...base,name:"Neroli Portofino Forte"},{...base,name:"Neroli Portofino Parfum"},
    {...base,source:"https://www.fragrantica.com/p/92469"},
    {brand:"Chanel",name:"Bleu de Chanel",conc:"Extrait"},{name:"Purpose",brand:"Amouage",conc:"EDP"},
    {name:"Aventus Cologne",brand:"Creed",conc:"EDP"},{...base,del:true}];
  for(const [i,p] of other.entries()){
    const id="test-"+i;
    await store.savePerfume({...p,id},true);
    assert.equal(store.data.perfumes[id].accords,undefined);
    assert.equal(store.data.perfumes[id].conc,p.conc);
  }
  await store.savePerfume({...base,id:"chosen",notes:"personal",longevity:4.5,strength:1,fragranticaRating:4.8},true);
  const item=store.data.perfumes.chosen;
  assert.equal(item.notes,"personal");assert.equal(item.longevity,4.5);assert.equal(item.strength,1);
  assert.equal(item.fragranticaRating,4.8);assert.match(item.source,/12192/);assert.equal(item.seasons.summer,100);
});

test("general environment is saved for today, resets rankings and yields to a planned route",()=>{
  const a=setup(),{S,TODAY}=a;
  S.ctx={...ctx,occ:"casual",temp:34};
  S.perfumes=[{id:"t",name:"濃香",brand:"測試",strength:5,families:["oud"]}];
  const score=()=>a.recommend(TODAY,S.ctx)[0].parts;
  const baseline=score();
  S.offset=4;
  a.changeEnvironment("enclosed");
  assert.equal(S.offset,0);
  assert.equal(a.wearContext(S.ctx).env,"enclosed");
  assert.match(a.$("#v-today").innerHTML,/value="enclosed" selected/);
  assert.match(a.$("#v-today").innerHTML,/疊噴推薦/);
  assert.match(a.$("#v-today").innerHTML,/建議噴 1 下/);
  assert.ok([...a.saved.values()].some(x=>x.includes('"env":"enclosed"')));
  assert.equal(score()["高溫與厚重度"],baseline["高溫與厚重度"]*.15);
  assert.equal(score()["近距離擴散"],-2.2);
  a.changeEnvironment("bad");assert.equal(S.ctx.env,"enclosed");
  a.changeEnvironment("car");assert.equal(a.sprayAdvice(S.perfumes[0],S.ctx).range,"1");
  a.rankingSheet();assert.match(a.$("#sheet-body").innerHTML,/車內/);
  const outdoor={end:15,stops:[stop(13)]};
  assert.equal(a.recommend(TODAY,{...S.ctx,plan:outdoor})[0].parts["近距離擴散"],undefined);
  assert.equal(a.routeSpray({},[{env:"enclosed",temp:23}]).range,"1");
  a.changeEnvironment("");assert.equal(S.ctx.env,undefined);assert.deepEqual(score(),baseline);
});
const bottle=(id,k,extra={})=>({id,brand:"Sample",name:id,conc:"EDP",accords:[[k,100]],families:[k],...extra});
test("purchase scoring accounts for owned editions, gaps, weighted similarity and personal ratings",()=>{
  const a=setup();
  const p=bottle("trial","tea",{own:"tried",rating:5});
  const q=bottle("q","woody");
  const rate=(item,collection=[q,p],wears=[])=>insights.purchase(item,collection,wears,a.auditIdentity);
  const yes=rate(p);
  assert.equal(yes.score,100);assert.equal(yes.verdict,"值得購入");
  assert.deepEqual(yes.additions,["tea"]);assert.ok(yes.missing.includes("綠葉與茶"));
  assert.equal(rate({...p,rating:1}).verdict,"不建議購入");
  assert.equal(rate({...p,rating:3}).verdict,"建議試香");
  assert.equal(rate({...p,accords:[],families:[]}).score,null);
  assert.equal(rate({...p,accords:[]}).verdict,"建議試香");
  assert.equal(rate(p,[p,{...q,remaining:"empty"}]).total,0);
  assert.equal(rate(p,[{...p,own:"",id:"d"}]).score,0);
  assert.equal(rate(p,[{...p,own:"",id:"d",conc:"EDT"}]).duplicate,undefined);
  assert.equal(rate(p,[bottle("same","tea")]).verdict,"不建議購入");
  assert.equal(rate(p,[bottle("same","tea")]).near[0].sim,1);
  const facts=[{perfumeId:q.id,date:"2026-02-01",feedback:{fit:5,again:"yes"}}];
  const near={...p,rating:null,accords:[["woody",100],["tea",100]]};
  assert.ok(rate(near,[q],facts).score>rate(near,[q]).score);
  assert.equal(rate(near,[q],facts).score,rate(near,[q],[...facts,...facts]).score);
  assert.equal(rate(near,[q],facts).parts[1],10);
  a.S.perfumes=[p,q];a.S.wearList=facts;
  const before=JSON.stringify(a.S.perfumes);
  a.purchaseSheet(p.id);assert.match(a.$("#sheet-body").innerHTML,/100 \/ 100/);
  assert.match(a.$("#sheet-body").innerHTML,/補足香調/);
  assert.equal(JSON.stringify(a.S.perfumes),before);
  a.S.learning=false;
  assert.match(a.purchaseResult(near),/個人化學習已關閉/);
  assert.match(a.purchaseResult({...p,name:"<script>"}),/&lt;script&gt;/);
  assert.doesNotMatch(a.purchaseResult({...p,name:"<script>"}),/<script>/);
});
test("layering uses distinct active bottles, lower doses in close quarters and paper for risky combinations",()=>{
  const a=setup();
  const one=bottle("one","citrus",{strength:2,accords:[["citrus",100],["green",80]]});
  const two=bottle("two","woody",{strength:3,accords:[["woody",100],["green",70]]});
  const copy={...two,id:"dup"},empty=bottle("empty","rose",{remaining:"empty"}),wish=bottle("wish","rose",{own:"wish"});
  const options=[one,two,copy,empty,wish,{id:"no",name:"no"}];
  const run=(hours,list=options,first="",second="")=>insights.layerPairs(
    list.map(p=>({p,score:2})),hours,a.auditIdentity,a.profile,null,first,second);
  const mild=[{occ:"casual",env:"outdoor",temp:24}];
  const result=run(mild);
  assert.equal(result.candidates.length,3);
  assert.equal(run(mild,[copy,two]).pairs.length,0);
  assert.equal(result.pairs.length,1);assert.equal(result.pairs[0].a.p.id,"two");
  assert.equal(result.pairs[0].extra,true);assert.equal(result.pairs[0].bridge,"green");
  assert.equal(run([{occ:"office"}]).pairs[0].extra,false);
  assert.equal(run([{temp:35}]).pairs[0].extra,false);
  assert.equal(run([{temp:35,guessed:true}]).pairs[0].extra,true);
  assert.equal(run([{wet:true}]).pairs[0].extra,false);
  const pair=run([...mild,{env:"car"}],options,"one","dup").pairs[0];
  assert.equal(pair.a.p.id,"dup");assert.equal(pair.tight,true);
  assert.equal(run(mild,[bottle("x","oud",{strength:5}),bottle("y","amber",{strength:5})]).pairs[0].risk,"高");
  a.S.perfumes=options;a.S.ctx={...ctx,env:"enclosed"};
  a.pairingSheet("one","two");
  const page=a.$("#sheet-body").innerHTML;
  assert.match(page,/試香紙/);assert.match(page,/先噴 1 下/);assert.match(page,/再噴 1 下/);
  assert.doesNotMatch(page,/value="wish"|value="empty"/);
  a.S.perfumes=[one];a.pairingSheet();assert.match(a.$("#sheet-body").innerHTML,/需要兩支/);
});
test("annual and monthly rankings count dates, separate feedback and handle missing weather, deleted entries and ties",()=>{
  const a=setup(),one=bottle("p","mint"),two=bottle("q","tea");
  const w=(date,perfumeId="p",extra={})=>({date,perfumeId,temp:18,occ:"office",...extra});
  const list=[w("2025-04-05"),w("2026-01-01","p",{feedback:{fit:4,again:"yes",last:"short"}}),
    w("2026-01-01","p",{feedback:{fit:2,power:"strong"}}),w("2026-01-02","p",{temp:17}),
    w("2026-02-01","q",{temp:30}),w("2026-02-02","q",{temp:25}),w("2026-02-03","q",{guessed:true,occ:"date"}),
    w("2026-02-04","gone"),w("2026-02-05","p",{del:true}),w("2026-02-06","q",{temp:null,occ:"date"}),
    w("2026-09-09"),w("2026-02-31"),w("bad")];
  const calc=m=>insights.annual(list,[one,two],"2026",m,a.TODAY,{office:"上班",date:"約會"},x=>x);
  const z=calc(0);
  assert.deepEqual(z.years,["2026","2025"]);assert.equal(z.rows,8);assert.equal(z.days,7);
  assert.equal(z.top[0].key,"q");assert.equal(z.top[1].days,2);assert.equal(z.missing,1);
  assert.equal(z.families[0].key,"tea");assert.equal(z.brands[0].days,6);
  assert.equal(z.temps.length,4);assert.equal(z.skipped,2);assert.equal(z.occ[0].winners.length,2);
  assert.equal(z.reviews,2);assert.equal(z.fit,3);assert.equal(z.answers.power.strong,1);
  assert.equal(z.answers.again.yes,1);assert.equal(z.answers.last.short,1);
  assert.equal(z.trend.up.key,"tea");assert.equal(z.trend.down.key,"mint");
  assert.equal(calc(1).top[0].key,"p");assert.equal(calc(1).trend,null);
  assert.equal(calc(1).months[1],5);assert.equal(calc(3).rows,0);
  a.S.perfumes=[one,two];a.S.wearList=list;
  a.reportSheet("2026");const report=a.$("#sheet-body").innerHTML;
  assert.match(report,/最常用的主調/);assert.match(report,/各場合最常用/);assert.match(report,/3.0 \/ 5/);
  a.reportSheet("2026",3);assert.match(a.$("#sheet-body").innerHTML,/還沒有用香紀錄/);
  a.reportSheet("2025");assert.match(a.$("#sheet-body").innerHTML,/2025 年全年 · 1 天/);
});
test("default cabinet renders all three read-only tools without changing the collection or history",()=>{
  const a=setup(),snapshot=JSON.stringify(a.Store.data);
  a.S.ctx={...ctx,plan};a.S.weather=weather(a.TODAY);
  a.pairingSheet();assert.match(a.$("#sheet-body").innerHTML,/剩餘 11 小時/);
  assert.match(a.$("#sheet-body").innerHTML,/第一組/);
  a.purchaseSheet();assert.match(a.$("#sheet-body").innerHTML,/收藏還缺/);
  a.reportSheet();assert.match(a.$("#sheet-body").innerHTML,/年度報告/);
  a.renderLog();assert.match(a.$("#v-log").innerHTML,/年度報告/);
  a.renderShelf();assert.match(a.$("#v-shelf").innerHTML,/購買分析/);
  assert.equal(JSON.stringify(a.Store.data),snapshot);
});


test("analysis before saving recognizes an alias, handles text-only notes and never reuses a changed edition",()=>{
  const a=setup(),snapshot=JSON.stringify(a.Store.data);
  for (const pos of ["top","heart","base","overall"]) a.$("#f-note-"+pos).value="";
  const selected=a.S.perfumes.find(p=>p.brand==="Tom Ford"&&p.name==="Oud Wood");
  assert.ok(selected);
  const duplicate=a.previewPurchase({...selected,brand:"TF"},{brand:"TF",name:selected.name,conc:"EDP"},new Set());
  assert.match(duplicate,/已有同款/);
  assert.match(a.previewPurchase(selected,{...selected,conc:"Parfum"},new Set()),/濃度已更改/);
  const fresh={name:"Test citrus",brand:"Example",conc:"EDP"};
  assert.match(a.previewPurchase({},fresh,new Set()),/暫不評分/);
  a.$("#f-note-top").value="薄荷、柑橘";
  const partial=a.previewPurchase({},fresh,new Set());
  assert.match(partial,/薄荷/);assert.match(partial,/建議試香/);
  assert.doesNotMatch(partial,/暫不評分/);
  assert.equal(JSON.stringify(a.Store.data),snapshot);
});

test("annual calendar and radar dedupe days, include leap day, and preserve a tied lead",()=>{
  const a=setup();
  const perfumes=[{id:"a",name:"<A>",brand:"One",families:["green"]},{id:"b",name:"B",brand:"Two",families:["tea"]}];
  const uses=[{date:"2024-02-29",perfumeId:"a",occ:"office",wet:true,temp:16},
    {date:"2024-02-29",perfumeId:"a",occ:"office",wet:true,temp:16},
    {date:"2024-02-29",perfumeId:"b",occ:"date",wet:true,guessed:true},
    {date:"2024-02-30",perfumeId:"b"},{date:"2024-02-08",perfumeId:"b",del:true}];
  const x=insights.annual(uses,perfumes,"2024",2,a.TODAY,{office:"上班",date:"約會"},s=>s);
  assert.deepEqual(x.daily,{"2024-02-29":3});
  assert.equal(x.leaders.length,2);
  assert.equal(x.wet[0].winners.length,1);
  assert.equal(x.axes.find(g=>g.keys.includes("tea")).days,1);
  assert.equal(x.series[0].values.length,29);
  assert.equal(x.series[0].values[28],1);
  a.S.perfumes=perfumes;a.S.wearList=uses;
  a.reportSheet("2024",2);
  const page=a.$("#sheet-body").innerHTML;
  assert.match(page,/2 支並列第一/);
  assert.match(page,/\&lt;A\&gt;/);
  assert.match(page,/香氣探索中/);
  assert.doesNotMatch(page,/NaN|undefined|<A>/);
});
test("recap example and empty report do not add records or change saved data",()=>{
  const a=setup(),saved=JSON.stringify(a.Store.data);
  a.reportSheet("2026");assert.match(a.$("#sheet-body").innerHTML,/預覽範例報告/);
  for(const month of [0,2]){
    a.reportSheet("2025",month,true);
    const html=a.$("#sheet-body").innerHTML;
    for(const label of ["範例資料","儲存長圖","用香日曆","品牌使用天數占比","最常用的主調","主調用香趨勢","用香人格","rc-podium","rc-context"])assert.ok(html.includes(label),label);
    assert.doesNotMatch(html,/NaN|undefined|Infinity/);
  }
  assert.equal(JSON.stringify(a.Store.data),saved);
  assert.equal(a.S.wearList.length,0);
});
