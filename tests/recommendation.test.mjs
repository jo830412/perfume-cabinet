import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = html.match(/<script>\s*\(\(\) => \{([\s\S]*?)<\/script>/)[1];
new vm.Script('(() => {' + app);
function part(start, end) {
  const a = app.indexOf(start), b = app.indexOf(end, a + 1);
  assert.ok(a >= 0 && b > a, `missing script section: ${start}`);
  return app.slice(a, b);
}
const rank = vm.runInNewContext([
  part('const OCC =','const AVG_HIGH ='),
  part('const isOwned =','const LKEY ='),
  part('const num =','const pad ='),
  part('function jitter(','const TODAY ='),
  part('function profile(','function recommendationOrder('),
  'const S = { perfumes: [] }; (perfumes, ctx) => { S.perfumes = perfumes; return recommend("2026-08-15", ctx); }'
].join('\n'));
const heavy = {id:'heavy', accords:[['amber',90],['oud',80],['rose',30]], strength:5, occ:['casual'], rating:4};
const fresh = {id:'fresh', accords:[['citrus',90],['aquatic',60],['green',30]], strength:3, occ:['casual']};
const prefs = {occ:'casual', wet:false, guessed:false};
const at = (temp, more = {}, lineup = [heavy, fresh]) => rank(lineup, {...prefs, temp, ...more});
const score = (rows,id) => rows.find(row => row.p.id === id).score;
test('same occasion and date: heat alone flips the recommendation', () => {
  assert.equal(at(23)[0].p.id,'heavy');
  assert.equal(at(35)[0].p.id,'fresh');
});
test('penalty increases with heat, and guessed or absent heat adds no penalty', () => {
  const loss = (t) => score(at(t,{guessed:true}),'heavy') - score(at(t),'heavy');
  assert.equal(loss(28),0);
  assert.ok(loss(31) > 0);
  assert.ok(loss(35) > loss(31));
  assert.equal(loss(50),loss(36));
  assert.equal(loss(NaN),0);
});
test('heat hits heavy high-projection scents harder, leaves clear light scents neutral', () => {
  const lineup = [heavy, fresh, {...heavy,id:'soft-heavy',strength:2},
    {...heavy,id:'unknown-projection',strength:undefined}, {id:'unknown-profile',strength:5}];
  const normal = at(35,{guessed:true},lineup), hot = at(35,{},lineup);
  const loss = id => score(normal,id) - score(hot,id);
  assert.ok(loss('heavy') > loss('soft-heavy'));
  assert.ok(Math.abs(loss('soft-heavy') - loss('unknown-projection')) < 1e-9);
  assert.equal(loss('fresh'),0);
  assert.equal(loss('unknown-profile'),0);
});
test('invalid and negative accord weights do not invent a heavy profile', () => {
  const p = {id:'missing', accords:[['amber',-100], ['oud','90']],strength:5};
  assert.equal(score(at(35,{},[p]),p.id),score(at(35,{guessed:true},[p]),p.id));
});

const data = JSON.parse(readFileSync(new URL('../perfumes.json', import.meta.url), 'utf8'));
const fixtures = (p, b=data) => vm.runInNewContext([
  part('const DETAIL_FIELDS =','const Store ='),
  part('const Store =','const nowTime ='),
  'const fragranticaId = src => src?.match(/-(\\d+)\\.html$/)?.[1];',
  'p => { Store.data.perfumes[p.id] = p; Store.applyDetails(b); return p; }'
].join('\n'), {b})(structuredClone(p));
test('official notes migrate only known old text and preserve community metrics and wear IDs', () => {
  for (const [id, source] of [['terre','8282'],['smw','51692']]) {
    const p = data.perfumes.find(item => item.id === id);
    const fix = data.officialNotes[source];
    assert.equal(p.notes,fix.text);
    const ver = data.details[source]?.ver;
    const old = {...p, notes:fix.previous[0], detailsVer:ver, rating:5, t:123};
    const updated = fixtures(old);
    assert.equal(updated.notes,fix.text);
    assert.equal(updated.id,id);
    assert.equal(updated.rating,5);
    assert.equal(updated.t,old.t);
    assert.deepEqual(updated.accords,old.accords);
    assert.deepEqual(updated.seasons,old.seasons);
    assert.equal(fixtures({...old,notes:'自訂的試香心得'}).notes,'自訂的試香心得');
    assert.equal(fixtures({...old,notes:''}).notes,'');
    assert.equal(fixtures(old,{...data,officialNotes:{[source]:{text:42}}}).notes,old.notes);
    assert.equal(fixtures({...old,del:true}).notes,old.notes);
  }
});
test('Explorer Extreme is the current seed, not the older Explorer edition', () => {
  const p=data.perfumes.find(item=>item.id==='explorer');
  assert.equal(p.name,'Explorer Extreme');
  assert.equal(p.notes,data.officialNotes['106403'].text);
  assert.notEqual(p.notes,data.officialNotes['52002'].text);
  assert.equal(fixtures({...p,notes:'私人心得'}).notes,'私人心得');
});
test('bundled bottles have valid season and projection data after enrichment', () => {
  const keys = ['winter','spring','summer','fall','day','night'];
  for (const p of data.perfumes) {
    const filled = fixtures(p);
    assert.ok(Number.isFinite(filled.strength) && filled.strength >= 1 && filled.strength <= 5, p.id);
    for (const key of keys) {
      const value = filled.seasons?.[key];
      assert.ok(Number.isFinite(value) && value >= 0 && value <= 100, `${p.id} ${key}`);
    }
  }
});
test('hot weather demotes Les Sables Roses relative to Imagination in real catalog data', () => {
  const lineup = data.perfumes.filter(p => ['sables-roses','imagination'].includes(p.id)).map(p => fixtures(p));
  const hot = at(35,{},lineup), estimated = at(35,{guessed:true},lineup);
  const margin = rows => score(rows,'imagination') - score(rows,'sables-roses');
  assert.ok(margin(hot) > margin(estimated) + 1);
});

test('same heat but newly measured weather resets stale recommendation batches', () => {
  const state = vm.runInNewContext([
    part('const OCC =','const AVG_HIGH ='),
    part('const num =','const pad ='),
    part('const todayWeather =','/* ---------- 資料：'),
    'const TODAY = "2026-07-03";',
    'const S = {ctx:{temp:34,wet:false,guessed:true,occ:"office"},weather:{date:TODAY,currentFeels:34,dayFeels:34,dayRainProb:0,dayHumidity:50,nightFeels:25,nightRainProb:0,nightHumidity:55}};',
    'let resets = 0; function resetRecommendationChoices() { resets++; }',
    'applyWeather(); applyWeather(); const sameTemp = { resets, temp:S.ctx.temp, guessed:S.ctx.guessed };',
    'S.ctx.intent = {period:"night"}; applyWeather(); [sameTemp, resets, S.ctx.temp];'
  ].join('\n'));
  assert.equal(state[0].resets,1);
  assert.equal(state[0].temp,34);
  assert.equal(state[0].guessed,false);
  assert.equal(state[1],2);
  assert.equal(state[2],25);
});

test('period override changes the day/night score without changing occasion', () => {
  const day = {id:'day', seasons:{day:100,night:40},occ:['office']};
  const night = {id:'night', seasons:{day:40,night:100},occ:['office']};
  const lineup = [day,night];
  assert.equal(at(26,{occ:'office'},lineup)[0].p.id,'day');
  assert.equal(at(26,{occ:'office',period:'night'},lineup)[0].p.id,'night');
  assert.equal(at(26,{occ:'office',period:'day',intent:{period:'night'}},lineup)[0].p.id,'night');
});
test('a quick choice supersedes the sentence time but preserves its other conditions', () => {
  const h = vm.runInNewContext([
    part('const OCC =','const AVG_HIGH ='),
    '({effectivePeriod,selectTodayPeriod})'
  ].join('\n'));
  const ctx = {occ:'office', period:'day', intent:{period:'night',occ:'date',avoid:['sweet']}};
  assert.equal(h.effectivePeriod(ctx),'night');
  assert.equal(h.effectivePeriod({...ctx,intent:undefined}),'day');
  const next = h.selectTodayPeriod(ctx,'day');
  assert.equal(h.effectivePeriod(next),'day');
  assert.equal(next.occ,'office');
  assert.equal(next.intent.occ,'date');
  assert.equal(next.intent.avoid[0],'sweet');
  assert.equal(ctx.intent.period,'night');
  const auto = h.selectTodayPeriod(ctx,'auto');
  assert.equal(h.effectivePeriod(auto),undefined);
  assert.equal(auto.intent.occ,'date');
  assert.equal(h.selectTodayPeriod(ctx,'invalid'),ctx);
  assert.equal(h.selectTodayPeriod(ctx,'night'),ctx);
  assert.equal(h.selectTodayPeriod(auto,'auto'),auto);
});
test('manual evening uses the evening weather while retaining the office context', () => {
  const state = vm.runInNewContext([
    part('const OCC =','const AVG_HIGH ='),
    part('const num =','const pad ='),
    part('const todayWeather =','/* ---------- 資料：'),
    'const TODAY = "2026-07-03";',
    'const S = {ctx:{temp:34,wet:false,guessed:false,occ:"office",period:"night"},weather:{date:TODAY,currentFeels:30,dayFeels:34,dayRainProb:0,dayHumidity:50,nightFeels:25,nightRainProb:80,nightHumidity:96}};',
    'function resetRecommendationChoices() { }',
    'applyWeather(); const night = {...S.ctx}; S.weather = null; applyWeather(); [night,S.ctx];'
  ].join('\n'));
  assert.equal(state[0].occ,'office');
  assert.equal(state[0].temp,25);
  assert.equal(state[0].wet,true);
  assert.equal(state[1].temp,25);
});

