import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const enrichment = createRequire(import.meta.url)('../enrichment.js');
const html = readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source = html.split('<script>\n(() => {')[1].split('S.weather = lsGet("wx");')[0];
const catalog = JSON.parse(readFileSync(new URL('../perfumes.json',import.meta.url),'utf8'));
const day = '2026-12-26';
const dateAt = h => new Date(Date.parse(day+'T00:00:00+08:00') + h*3600000).toISOString();
function setup(h=17) {
  let time = Date.parse(dateAt(h));
  class Clock extends Date {
    constructor(...args){ super(...(args.length ? args : [time])); }
    static now(){return time}
    getFullYear(){return 2026}
    getMonth(){return 11}
    getDate(){return 26}
    getHours(){return (this.getUTCHours()+8)%24}
  }
  const noop=()=>{}, node={addEventListener:noop};
  const env={Date:Clock,PerfumeEnrichment:enrichment,window:node,location:{hash:''},
    document:{addEventListener:noop,querySelector:()=>node,querySelectorAll:()=>[]}};
  const api = vm.runInNewContext('(()=>{'+source+
    '\nreturn {S,Store,buildWeather,weatherForOcc,todayWeather,applyWeather,renderWeather,readWeatherHash,recommend,activeOccasions,selectionPeriod,renderPeriodPicker}})()',env);
  api.S.ctx={occ:'office',temp:20,wet:false,guessed:true};
  return {...api,env,at:n=>{time=Date.parse(dateAt(n))}};
}
const element=(ElementName,Time)=>({ElementName,Time});
function weather(start=0) {
  const values = Array.from({length:25-start},(_,i)=>start+i);
  const hours = f => values.map(h=>({DataTime:new Date(dateAt(h)).toLocaleString('sv-SE',{timeZone:'Asia/Taipei'}).replace(' ','T')+'+08:00',ElementValue:[{Value:String(f(h))}]}));
  const spans = (key,values) => [[0,6],[6,15],[15,18],[18,21],[21,24]].map(([a,b],i)=>({
    StartTime:dateAt(a),EndTime:dateAt(b),ElementValue:[{[key]:values[i]}]}));
  return {WeatherElement:[
    element('溫度',hours(h=>h<18?22:16)),
    element('體感溫度',hours(h=>h<6?11:h<15?26:h<18?21:h<21?15:13)),
    element('相對濕度',hours(h=>h<6?90:h<15?95:65)),
    element('3小時降雨機率',spans('Value',[10,80,40,20,10])),
    element('天氣現象',spans('Weather',['晴','雨','多雲','陰','晴']))]};
}
function load(api,start=0){
  api.S.weather=api.buildWeather(weather(start),{county:'新北市',town:'淡水區',gps:false});
  api.applyWeather();
}
test('remaining forecast and displayed weather follow the clock even with cached data',()=>{
  const a=setup(14);load(a);
  assert.equal(a.S.ctx.wet,true);
  a.at(17.25);a.applyWeather();
  assert.equal(a.S.ctx.temp,21);assert.equal(a.S.ctx.wet,false);
  assert.match(a.renderWeather(),/多雲 · 降雨 40%/);
  a.at(18);a.applyWeather();assert.equal(a.S.ctx.clockPeriod,'night');
  a.at(20.25);a.applyWeather();
  assert.equal(a.S.ctx.temp,14);assert.equal(a.S.ctx.wet,false);
  assert.match(a.renderWeather(),/晚上體感溫度/);assert.match(a.renderWeather(),/陰 · 降雨 20%/);
  assert.equal(a.todayWeather().dayFeels,null);
  a.S.perfumes=[{id:'d',seasons:{day:100,night:10}},{id:'n',seasons:{day:10,night:100}}];
  assert.equal(a.recommend(day,a.S.ctx)[0].p.id,'n');
  a.S.ctx.period='day';a.applyWeather();
  assert.equal(a.recommend(day,a.S.ctx)[0].p.id,'d');
  assert.equal(a.S.ctx.temp,15);
  assert.match(a.renderPeriodPicker(a.S.ctx),/時段已過/);
});
test('early hours, evening appointments, explicit time and the next midnight',()=>{
  const a=setup(2);load(a);
  assert.equal(a.S.ctx.clockPeriod,'night');assert.equal(a.S.ctx.temp,11);assert.equal(a.S.ctx.wet,true);
  assert.match(a.renderWeather(),/凌晨體感/);
  a.at(6);a.applyWeather();assert.equal(a.S.ctx.clockPeriod,'day');
  a.S.ctx.occ='date';a.applyWeather();assert.equal(a.S.ctx.temp,14);
  assert.match(a.renderWeather(),/陰 · 降雨 20%/);
  a.S.ctx.period='day';a.applyWeather();assert.equal(a.S.ctx.wet,true);
  a.S.ctx.intent={period:'night'};a.applyWeather();assert.equal(a.S.ctx.wet,false);
  const late=setup(23.5);load(late,24);assert.equal(late.S.ctx.temp,13);
  assert.equal(late.S.ctx.guessed,false);assert.match(late.renderWeather(),/降雨 10%/);
  const early=setup(19);assert.throws(()=>load(early,24),/No remaining/);
});
test('stale weather is dropped, Apple weather never mixes with the CWA rain percentage',()=>{
  const a=setup(8);load(a);
  a.env.location.hash='#wx-31-h65-r10';assert.equal(a.readWeatherHash(),true);
  a.S.ctx.occ='date';a.applyWeather();
  assert.equal(a.S.ctx.temp,31);assert.match(a.renderWeather(),/降雨 10%/);
  assert.doesNotMatch(a.renderWeather(),/中央氣象署/);
  a.at(8.5);a.applyWeather();assert.equal(a.S.ctx.src,'auto');
  a.at(21);a.applyWeather();assert.equal(a.todayWeather(),null);
  assert.equal(a.S.ctx.guessed,true);assert.equal(a.S.ctx.wet,false);
});
test('sentence parsing distinguishes intent, negation and diffusion',()=>{
  const parse=enrichment.parseIntent;
  assert.deepEqual(parse('上班低擴散'),{occ:'office',diffusion:'low'});
  assert.deepEqual(parse('清新不甜'),{prefer:['fresh'],avoid:['sweet']});
  assert.deepEqual(parse('想要薄荷味不要玫瑰'),{prefer:['mint'],avoid:['rose']});
  assert.deepEqual(parse('今晚約會，想低調一點，別太甜'),{period:'night',occ:'date',diffusion:'low',avoid:['sweet']});
  assert.deepEqual(parse('不想要太濃又要清新'),{diffusion:'low',prefer:['fresh']});
  assert.deepEqual(parse('上班低擴散，想要薄荷，清新不甜、不要玫瑰'),{occ:'office',diffusion:'low',prefer:['mint','fresh'],avoid:['sweet','rose']});
  assert.deepEqual(parse('不要薄荷和玫瑰'),{avoid:['mint','rose']});
});
function delta(a,p,request){
  a.S.perfumes=[p];
  const score = intent => a.recommend(day,{...a.S.ctx,intent})[0].score;
  return +(score(enrichment.parseIntent(request))-score()).toFixed(5);
}
test('notes and families supplement rather than repeat accord matches',()=>{
  const a=setup();
  const p={id:'one',accords:[['green',100]],families:['green','rose'],notes:'前調：薄荷｜中調：玫瑰｜後調：白麝香'};
  assert.equal(delta(a,p,'不要玫瑰'),-2.25);assert.equal(delta(a,p,'我要薄荷'),1.35);
  assert.equal(delta(a,p,'不要麝香'),-2.25);
  assert.equal(delta(a,{...p,accords:[['rose',100]]},'不要玫瑰'),-4.5);
  assert.equal(delta(a,{id:'blank',notes:'前調：玫瑰木',memo:'薄荷、玫瑰'},'不要玫瑰和薄荷'),0);
  assert.equal(delta(a,{id:'only',notes:'前調：檸檬｜中調：中國紅茶｜後調：香草'},'不要甜'),-2.25);
  assert.equal(delta(a,{id:'only',notes:'前調：薄荷'},'薄荷味'),1.35);
});
test('recovered profile gets reversible suggestions without a personal data rewrite',()=>{
  const a=setup(),p={id:'sample',name:'像你這樣的人',brand:'ELDO',occ:[],rating:4,memo:'test',t:1};
  a.Store.data.perfumes.sample=p;
  a.Store.mergeBundle(catalog);
  assert.deepEqual([...a.activeOccasions(p)],['office','casual','sport']);
  assert.equal(p.t,1);assert.equal(p.rating,4);assert.deepEqual(p.occ,[]);
  assert.equal(delta(a,p,'不要玫瑰'),-2.25);assert.equal(delta(a,p,'薄荷'),1.35);
  const autoScore=a.recommend(day,a.S.ctx)[0].score;
  p.occMode='manual';a.Store.mergeBundle(catalog);
  assert.deepEqual([...a.activeOccasions(p)],[]);
  assert.ok(Math.abs(autoScore-a.recommend(day,a.S.ctx)[0].score-1.5)<1e-9);
  p.occ=['formal'];a.Store.mergeBundle(catalog);
  assert.deepEqual([...a.activeOccasions(p)],['formal']);
  assert.deepEqual([...a.activeOccasions({occ:[],families:['green']})],[]);
  assert.deepEqual([...a.activeOccasions({occMode:'auto',occ:[],notes:'薄荷'})],['office','casual','sport']);
});
