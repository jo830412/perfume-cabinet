import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const data=JSON.parse(readFileSync(new URL('../perfumes.json',import.meta.url),'utf8'));
function part(a,b){return src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+1))}
const api=vm.runInNewContext([
  part('const VERSION_CONCENTRATIONS =','async function readScento('),
  part('const CATALOG_BRAND_ALIASES =','function remoteSearchPhrase('),
  part('const Store =','const wearsOn ='),
  part('const FRAGRANTICA_PAGE =','function formattedCommunityScore('),
  '({Store,newCatalogMatch,searchLocalCatalog,versionOptions,imgUrl})'
].join('\n'),{S:{perfumes:[]}});
api.Store.bundle=data;
test('Chinese and English names find exactly the correct EDP catalog record',()=>{
  for(const [query,expected] of [['青蕨','Eau de Minthé'],['Diptyque Eau de Minthe EDP','Eau de Minthé'],['ELDO 像你這樣的人','You or Someone Like You'],['解放橘郡 像你這樣的人','You or Someone Like You'],['YOSLY','You or Someone Like You']]) {
    const found=api.searchLocalCatalog(query).perfumes;
    assert.equal(found.length,1,query);assert.equal(found[0].name,expected,query);
  }
});
test('fills old owned and tried records without changing personal data or creating holdings; is idempotent',()=>{
 const p={id:'mine',brand:'蒂普提克',name:'青蕨 EDP',rating:4,remaining:2,memo:'私人註記',t:133,aliases:['我的別名'],photo:'data:image/png;base64,AAAA'};
 const q={id:'trial',brand:'ELDO',name:'像你這樣的人',own:'tried',t:144};
 const wrong={id:'wrong',brand:'Diptyque',name:'青蕨',conc:'EDT',t:1};
 const unrelated={id:'unrelated',brand:'Diptyque',name:'爵夢',t:1};
 const deleted={id:'deleted',brand:'ELDO',name:'像你這樣的人',del:true};
 api.Store.data={perfumes:{mine:p,trial:q,wrong,unrelated,deleted},wears:{wear:{perfumeId:'mine'}}};
 const old=structuredClone(api.Store.data);api.Store.fillNewCatalogDetails(data);
 assert.equal(p.conc,'EDP');assert.equal(q.conc,'EDP');assert.match(p.notes,/薄荷/);assert.match(q.notes,/青草/);
 assert.ok(p.aliases.includes('我的別名'));assert.equal(p.photo,old.perfumes.mine.photo);assert.equal(p.rating,4);assert.equal(p.memo,'私人註記');assert.equal(p.remaining,2);assert.equal(p.t,133);assert.equal(q.own,'tried');assert.equal(q.t,144);
 for(const id of ['wrong','unrelated','deleted'])assert.deepEqual(api.Store.data.perfumes[id],old.perfumes[id]);
 assert.deepEqual(api.Store.data.wears,old.wears);assert.equal(Object.keys(api.Store.data.perfumes).length,5);
 const after=JSON.stringify(api.Store.data);api.Store.fillNewCatalogDetails(data);assert.equal(JSON.stringify(api.Store.data),after);
 assert.equal(api.imgUrl(q),'./bottles/you-edp.png');assert.equal(api.imgUrl(p),p.photo);
});
test('provided bottle PNGs are local, transparent, and sensibly sized',()=>{
 for(const v of data.variants.filter(p=>p.autoFillMissing)){
   const file=new URL('../'+v.catalogImage,import.meta.url);assert.ok(existsSync(file));const png=readFileSync(file);
   assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a');assert.equal(png[25],6);assert.ok(png.readUInt32BE(16)>150);assert.ok(png.readUInt32BE(20)>300 && png.readUInt32BE(20)<=460);assert.equal(api.imgUrl(v),'./'+v.catalogImage);
 }
});
test('full brand and product pasted into title repairs the exact existing record even with an incorrect brand field',()=>{
 const cases=[{brand:'其他',name:"Etat Libre d'Orange You or Someone Like You",conc:'EDP'}, {brand:'',name:"Etat Libre d’Orange You or Someone Like You"}, {brand:'ELDO 解放橘郡',name:"Etat Libre d’Orange You or Someone Like You EDP"},{brand:'其他',name:'Diptyque Eau de Minthé'}];
 for(const [i,entry] of cases.entries()){
  const p={id:'manual',...entry,memo:'試香心得',t:321,catalogImage:'https://example.org/no.jpg'};
  api.Store.data={perfumes:{manual:p},wears:{w:{perfumeId:'manual'}}};api.Store.fillNewCatalogDetails(data);
  assert.equal(p.conc,'EDP'); assert.equal(p.catalogImage,i===3?'bottles/minthe-edp.png':'bottles/you-edp.png');assert.equal(p.name,i===3?'Eau de Minthé':'You or Someone Like You');assert.equal(p.memo,'試香心得');assert.equal(p.t,321);assert.equal(api.Store.data.wears.w.perfumeId,'manual');
 }
 assert.equal(api.newCatalogMatch({brand:'Other',name:'像你這樣的人'}),null);
 assert.equal(api.newCatalogMatch({brand:'Diptyque',name:'Diptyque Eau de Minthé',conc:'EDT'}),null);
});
test('actual bilingual retailer-style pasted title repairs incorrect brand and missing concentration',()=>{
 const p={id:'exact',brand:'像你這樣的人',name:"Etat Libre d'Orange You or Someone Like You 解放橘郡 像你這樣的人淡香精",conc:'',rating:null,t:1};
 api.Store.data={perfumes:{exact:p},wears:{}};api.Store.fillNewCatalogDetails(data);
 assert.equal(p.brand,'Etat Libre d’Orange');assert.equal(p.name,'You or Someone Like You');assert.equal(p.conc,'EDP');assert.equal(p.catalogImage,'bottles/you-edp.png');assert.match(p.notes,/青草/);assert.equal(p.id,'exact');assert.equal(p.t,1);
 assert.equal(api.newCatalogMatch({brand:'其他',name:"Etat Libre d'Orange You or Someone Like You 解放橘郡 其他香水淡香精"}),null);
 assert.equal(api.newCatalogMatch({brand:'其他',name:"Etat Libre d'Orange You or Someone Like You 解放橘郡 像你這樣的人淡香水"}),null);
});
