/* Read-only analyses. All inputs come from the cabinet on this device. */
(function(root){
"use strict";
const mean = a => a.reduce((s,n)=>s+n,0)/a.length;
const clamp = n => Math.min(1,Math.max(0,n));
const stars = n => Number.isInteger(n) && n>=1 && n<=5;
const days = rows => new Set(rows.map(w=>w.date)).size;
const groups = {
  "柑橘":["citrus"],"綠葉與茶":["green","tea","herbal","mint"],"水生":["aquatic","marine","ozonic"],
  "花香":["floral","rose","whitefloral","yellowfloral","lavender","iris"],"果香":["fruity","tropical","coconut"],
  "木質":["woody","vetiver","oud","patchouli"],"辛香":["freshspicy","warmspicy","softspicy","spicy"],
  "麝香與粉感":["musky","powdery"],"琥珀與樹脂":["amber","balsamic"],"甜香":["sweet","vanilla","caramel"],
  "皮革與煙燻":["leather","smoky","tobacco"]
};
function scent(p,notes){
  const acc=new Map();
  for (const entry of Array.isArray(p.accords)?p.accords:[]){
    if (!Array.isArray(entry)) continue;
    const [key,n]=entry;
    if (typeof key==="string" && key && Number.isFinite(n) && n>0) acc.set(key,n);
  }
  const weighted=acc.size>0;
  if (!weighted) {
    const fallback=Array.isArray(p.families)&&p.families.length?p.families:notes?.(p.notes)||[];
    for (const key of fallback) if (typeof key==="string"&&key) acc.set(key,1);
  }
  const keys=[...acc.keys()].sort((x,y)=>acc.get(y)-acc.get(x));
  const norm=Math.hypot(...acc.values());
  for (const k of keys) acc.set(k,acc.get(k)/norm);
  return {p,acc,keys,weighted};
}
function similarity(a,b){
  if (!a.keys.length||!b.keys.length) return null;
  let dot=0;
  for (const [k,value] of a.acc) dot+=value*(b.acc.get(k)||0);
  return clamp(dot);
}
function gaps(items){
  const top=items.flatMap(x=>x.keys.slice(0,3));
  return Object.entries(groups).filter(([,ks])=>!ks.some(k=>top.includes(k))).map(([g])=>g);
}
// Give each wear date equal influence even if a scent was reapplied.
function preference(p,wears){
  const seen=new Map(), scores=[];
  if (stars(p.rating) && p.rating!==3) scores.push((p.rating-3)/2);
  for (const {perfumeId,del,date,feedback:f} of wears){
    if (del || perfumeId!==p.id || !date || !f) continue;
    const pts=[];
    if (stars(f.fit)) pts.push((f.fit-3)/2);
    if (["yes","no"].includes(f.again)) pts.push(f.again==="yes"?1:-1);
    if (!pts.length) continue;
    if (!seen.has(date)) seen.set(date,[]);
    seen.get(date).push(mean(pts));
  }
  if (seen.size) scores.push(mean([...seen.values()].map(mean)));
  return scores.length?mean(scores):null;
}
function purchase(candidate,collection,wears,identity,notes){
  const target=scent(candidate,notes), id=identity(candidate);
  const owned=collection.filter(p=>!p.own && !p.del && p.remaining!=="empty");
  const profiles=owned.map(p=>scent(p,notes));
  const duplicate=owned.find(p=>sameEdition(id,identity(p)));
  const near=profiles.map(row=>({...row,sim:similarity(target,row)}))
    .filter(row=>row.sim!==null).sort((a,b)=>b.sim-a.sim);
  const missing=gaps(profiles), top=target.keys.slice(0,3);
  const additions=top.filter(k=>!profiles.some(row=>row.keys.slice(0,3).includes(k)));
  const covered=profiles.filter(row=>row.keys.length).length;
  const result={near,duplicate,missing,additions,covered,total:owned.length,weighted:target.weighted,top};
  if (duplicate) return {...result,score:0,verdict:"不建議購入",reason:"櫃裡已有同款、同濃度，先用現有的就好。"};
  if (!top.length) return {...result,score:null,verdict:"建議試香",reason:"缺少香調資料。選取搜尋結果，或在「香調與 Fragrantica」勾選香調後再分析。"};
  const feedback=preference(candidate,wears);
  const evidence=[];
  for (const p of collection) {
    if (p.del || (p.id && p.id===candidate.id)) continue;
    const value=preference(p,wears);
    if (value===null || !value) continue;
    const sim=similarity(target,scent(p,notes));
    if (sim>=.18) evidence.push({p,value,sim});
  }
  evidence.sort((a,b)=>b.sim-a.sim);
  const close=evidence.slice(0,5);
  let signal=0,weight=0;
  for (const e of close){ signal+=e.value*e.sim;weight+=e.sim; }
  const inferred=signal/Math.max(1,weight);
  const fit=feedback===null ? inferred : close.length ? .8*feedback+.2*inferred : feedback;
  const overlap=near[0]?.sim;
  const complete=near.length===owned.length;
  const parts=[Math.round(25+25*fit),overlap==null?18:Math.round(35*(1-overlap)),
    near.length?Math.round(15*additions.length/top.length):8];
  const score=parts.reduce((s,n)=>s+n,0);
  let verdict="建議試香",reason="先試穿幾小時，確認乾掉後的味道和留香。";
  if (feedback!==null && feedback<=-.5) {
    verdict="不建議購入";reason="你對這支的評價偏低，先別急著買整瓶。";
  } else if (!near.length) reason="可比較的收藏不足，差異與補足香調先按中間值計。";
  else if (overlap>=.88 && target.weighted && near[0].weighted) {
    verdict="不建議購入";reason="主要香調與現有收藏高度重疊，建議先左右手對照試噴。";
  } else if (!target.weighted || !near[0].weighted || !complete || id.conflict || !id.conc) {
    reason="版本或香調比例資料不完整，先核對濃度與香調再決定。";
  } else if (score<=35 || fit<=-.4) {
    verdict="不建議購入";reason=fit<0?"相近香氣的個人評價偏低。":"與手邊香水相近，能補足的香調有限。";
  } else if (feedback===null && !close.length) reason="還沒有相近香水的明確喜好紀錄，偏好先給中間值。";
  else if (score>=72 && fit>.1 && overlap<.75) {
    verdict="值得購入";reason="符合你的喜好，和現有收藏也有明顯差異。";
  }
  return {...result,parts,score,verdict,reason,close,feedback,fit};
}
function sameEdition(a,b){
  return !!a.conc && a.conc===b.conc && (a.key===b.key || !!(a.id && a.id===b.id));
}
function layerPairs(rows,hours,identity,profile,notes,first="",second=""){
  const candidates=rows.filter(({p})=>!p.del&&!p.own&&p.remaining!=="empty").map(({p,score})=>{
    const x=scent(p,notes);
    const strength=Number.isFinite(p.strength)&&p.strength>=1&&p.strength<=5?p.strength:null;
    return {...x,id:identity(p),score,heavy:profile(p)?.heavy||0,strength};
  }).filter(x=>x.keys.length);
  const close=hours.some(h=>["car","indoor","enclosed"].includes(h.env)||["office","date"].includes(h.occ));
  const tight=hours.some(h=>["car","enclosed"].includes(h.env));
  const hot=hours.some(h=>!h.guessed&&h.temp>=30&&!["car","indoor","enclosed"].includes(h.env));
  const wet=hours.some(h=>h.wet && !["car","indoor","enclosed"].includes(h.env));
  const pairs=[];
  for (let i=0;i<candidates.length;i++) for (let j=i+1;j<candidates.length;j++){
    let a=candidates[i],b=candidates[j];
    const ids=[a.p.id,b.p.id];
    if (first&&!ids.includes(first) || second&&!ids.includes(second) || a.id.key===b.id.key ||
        sameEdition(a.id,b.id) || ids[0]===ids[1]) continue;
    // Heavier or more projecting scent first. Keep the lighter accent separate.
    if ((a.strength??3)+a.heavy < (b.strength??3)+b.heavy) [a,b]=[b,a];
    const sim=similarity(a,b);
    const bridge=a.keys.slice(0,4).find(k=>b.keys.slice(0,4).includes(k));
    const accent=b.keys.find(k=>!a.keys.slice(0,2).includes(k))||b.keys[0];
    const strong=(a.strength??3)+(b.strength??3);
    const dense=a.heavy+b.heavy, unknown=a.strength===null||b.strength===null;
    const risks=[];
    let penalty=0;
    function warn(label,n){risks.push(label);penalty+=n}
    if (!unknown && Math.abs(a.strength-b.strength)>=2) warn("較濃的一支容易蓋過另一支",1);
    if (strong>=8) warn("兩支加起來擴散偏強，容易蓋過細節",2.2);
    if (dense>=.85) warn("兩支疊起來可能偏厚重",1.5);
    if ((hot||wet)&&dense>.45) warn("在炎熱或潮濕時可能悶甜",1.4);
    if (close&&strong>=6.5) warn("近距離可能太濃",1.6);
    if (sim>.83) warn("兩支香氣接近，變化有限",1.5);
    if (sim<.12&&!bridge) warn("共同香調少，可能各自搶味",1.1);
    if (unknown) warn("擴散度資料不足",.65);
    if (!a.weighted||!b.weighted) warn("香調比例不完整",.4);
    const risk=penalty>=2||tight&&strong>7?"高":penalty>0||tight?"中":"低";
    const extra=!close&&!hot&&!wet&&!unknown&&risk==="低"&&b.strength<=2.5&&a.strength<=3.5;
    const rank=(a.score+b.score)/2 + (bridge ? .65 : 0) - Math.abs(sim-.43)*2 - penalty;
    pairs.push({a,b,bridge,accent,risk,risks,rank,extra,close,tight,hot,wet});
  }
  pairs.sort((x,y)=>y.rank-x.rank);
  // Offer distinct options before repeating a bottle.
  const best=[],used=new Set();
  for (const pair of pairs) {
    const ids=[pair.a,pair.b].filter(x=>x.p.id!==first&&x.p.id!==second).map(x=>x.id.key);
    if (ids.some(k=>used.has(k))) continue;
    best.push(pair);ids.forEach(k=>used.add(k));
    if (best.length>=3) break;
  }
  for (const pair of pairs) {
    if (best.length>=3) break;
    if (!best.includes(pair) && !best.some(b=>
      [b.a.id.key,b.b.id.key].includes(pair.a.id.key) && [b.a.id.key,b.b.id.key].includes(pair.b.id.key))) best.push(pair);
  }
  return {candidates,pairs:best};
}
const bands=["低於 18°C","18 至未滿 25°C","25 至未滿 30°C","30°C 以上"];
function temperature(w){
  if (w.guessed || !Number.isFinite(w.temp)) return null;
  return bands[w.temp<18?0:w.temp<25?1:w.temp<30?2:3];
}
function ranked(rows,key){
  const counts=new Map();
  for (const w of rows){
    const k=key(w);
    if (!k) continue;
    if (!counts.has(k)) counts.set(k,new Set());
    counts.get(k).add(w.date);
  }
  return [...counts].map(([key,set])=>({key,days:set.size})).sort((a,b)=>b.days-a.days||String(a.key).localeCompare(String(b.key),"zh-Hant"));
}
function annual(wears,perfumes,year,month,today,occasions,brandName){
  const byId=new Map(perfumes.filter(p=>!p.del).map(p=>[p.id,p]));
  const valid=wears.filter(w=>!w.del&&w.perfumeId&&typeof w.date==="string"&&/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(w.date)&&w.date<=today &&
    new Date(w.date+"T00:00:00Z").toISOString().slice(0,10)===w.date);
  const years=[...new Set([today.slice(0,4),year,...valid.map(w=>w.date.slice(0,4))])].sort().reverse();
  const all=valid.filter(w=>w.date.startsWith(year+"-"));
  const months=Array.from({length:12},(_,i)=>days(all.filter(w=>+w.date.slice(5,7)===i+1)));
  const rows=month?all.filter(w=>+w.date.slice(5,7)===month):all;
  const known=rows.filter(w=>byId.has(w.perfumeId));
  const perfume=w=>w.perfumeId;
  const family=w=>{const p=byId.get(w.perfumeId);return p?.families?.[0]||p?.accords?.[0]?.[0]};
  const brands=ranked(known,w=>brandName(byId.get(w.perfumeId).brand||""));
  const top=ranked(known,perfume), families=ranked(known,family);
  const leaders=top.filter(p=>p.days===top[0].days);
  const leadOcc=ranked(known.filter(w=>leaders.length===1 && perfume(w)===leaders[0].key),
    w=>Object.hasOwn(occasions,w.occ)?w.occ:null);
  const daily={};
  for (const w of rows) daily[w.date]=(daily[w.date]||0)+1;
  // 趨勢與雷達都以主調的不同使用日期計算。同日補噴不增加天數。
  const familyDates=new Map(families.map(f=>[f.key,new Set()]));
  for (const w of known) familyDates.get(family(w))?.add(w.date);
  const axes=[
    ["清新",["fresh","aquatic","mineral","marine","ozonic","mint"]],
    ["柑果",["citrus","fruity","tropical","coconut"]],
    ["花香粉感",["floral","rose","whitefloral","yellowfloral","lavender","iris","powdery","musky"]],
    ["暖香",["amber","balsamic","sweet","vanilla","caramel","warmspicy","softspicy","spicy"]],
    ["木質皮革",["woody","vetiver","oud","patchouli","leather","earthy","smoky","tobacco","mossy"]],
    ["綠意芳香",["green","herbal","tea","aromatic","freshspicy"]]
  ].map(([label,keys])=>({label,keys,days:new Set(keys.flatMap(k=>[...(familyDates.get(k)||[])])).size}));
  const limit=month?new Date(Date.UTC(+year,month,0)).getUTCDate():12;
  const elapsed=year===today.slice(0,4) ? (month ? (month===+today.slice(5,7)?+today.slice(8):limit) : +today.slice(5,7)) : limit;
  const series=families.slice(0,2).map(({key})=>{
    const values=Array(elapsed).fill(0);
    for (const d of familyDates.get(key)) values[Number(month?d.slice(8):d.slice(5,7))-1]++;
    return {key,values};
  });
  function perCategory(keys,fn){
    return keys.map(key=>{
      const list=known.filter(w=>fn(w)===key), top=ranked(list,perfume);
      return {key,days:days(list),winners:top.filter(v=>v.days===top[0].days)};
    }).filter(x=>x.days);
  }
  const fits=[],answers={power:{light:0,ok:0,strong:0},last:{short:0,ok:0,long:0},again:{yes:0,no:0}};
  let reviews=0;
  for (const w of rows){
    const f=w.feedback;
    if (!f) continue;
    let ok=false;
    if (stars(f.fit)) {fits.push(f.fit);ok=true}
    for (const [field,values] of Object.entries(answers)) {
      if (typeof f[field]==="string" && Object.hasOwn(values,f[field])) {values[f[field]]++;ok=true}
    }
    if (ok) reviews++;
  }
  const dates=[...new Set(known.filter(family).map(w=>w.date))].sort();
  let trend=null;
  if (dates.length>=4) {
    const size=Math.floor(dates.length/2), parts=[dates.slice(0,size),dates.slice(-size)];
    const [early,late]=parts.map(part=>ranked(known.filter(w=>part.includes(w.date)),family));
    const shift=[...new Set([...early,...late].map(x=>x.key))].map(k=>{
      const before=early.find(x=>x.key===k)?.days||0,after=late.find(x=>x.key===k)?.days||0;
      return {key:k,before,after};
    }).sort((a,b)=>(b.after-b.before)-(a.after-a.before)||b.after-a.after);
    trend={size,parts,up:shift.find(x=>x.after>x.before),down:shift.slice().reverse().find(x=>x.after<x.before)};
  }
  return {years,months,rows:rows.length,days:days(rows),missing:rows.length-known.length,top,brands,
    daily,leaders,leadOcc,axes,series,familyDays:dates.length,
    wet:perCategory(["雨濕"],w=>w.wet===true&&!w.guessed?"雨濕":null),
    families,occ:perCategory(Object.keys(occasions),w=>w.occ),temps:perCategory(bands,temperature),
    skipped:known.filter(w=>!temperature(w)).length,trend,reviews,fit:fits.length?mean(fits):null,nFit:fits.length,answers};
}
const api={scent,gaps,similarity,purchase,layerPairs,annual};
if (typeof module!=="undefined" && module.exports) module.exports=api;
else root.CabinetInsights=api;
})(globalThis);
