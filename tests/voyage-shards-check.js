const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {JSDOM}=require('jsdom');
const {scriptPath}=require('./helpers/game-source.cjs');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const catalog=JSON.parse(read('backend/model/catalogs/gacha_catalog.json'));
const rules=JSON.parse(read('backend/model/catalogs/gacha_voyage_shards.json'));
const regions=JSON.parse(read('backend/model/catalogs/gacha_high_seas.json'));
const farmable=g=>!g.sources?.includes('world') && (['SR','SSR'].includes(g.rarity) ? g.sources?.includes('voyage')&&!g.sources.includes('summon') : !(g.sources?.length===1&&g.sources[0]==='shop'));
function fixtureBook(){
 const book={chapters:[],stages:{},resources:["res_test"],daily_groups:[]};
 for(let i=1;i<=23;i++) {
  const chapter={id:'c'+i,name:'海域'+i,routes:{story:[],hard:[],nightmare:[]},chests:{story:[],hard:[],nightmare:[]}};
  book.chapters.push(chapter);
  if(i<=4) chapter.routes.story=catalog.STAGES.slice((i-1)*3,i*3).map(s=>s.id);
  for(const [mode,prefix,n] of [['story','s',i<=4?5:3],['hard','h',3],['nightmare','n',2]]) {
   for(let j=1;j<=n;j++)chapter.routes[mode].push(`v${i}${prefix}${j}`);
   for(const id of chapter.routes[mode]) {
    const level=i<=4?10:regions[i-5].level;
    book.stages[id]={...catalog.STAGES[0],id,name:id,kind:mode,captain_min:level,requires:[],cost:mode==='story'?5:mode==='hard'?10:12,prize:[{item:'gold',amount:100}],sweep_prize:[{item:'gold',amount:100}]};
   }
  }
 }
 for(let i=1;i<=6;i++){
  const group={id:'r'+i,name:'裂隙'+i,kind:'rift',stages:[]};book.daily_groups.push(group);
  for(let level=60;level<=150;level+=10){
   const id=level===60?`r${i}`:level===100?`n${i}`:`r${i}_lv${level}`;
   group.stages.push(id);book.stages[id]={...catalog.STAGES[12+i-1],id,name:id,kind:'rift',captain_min:level,requires:[]};
  }
 }
 book.stages.res_test={...catalog.STAGES[0],id:"res_test",kind:"resources",prize:[{item:"gold",amount:10}]};
 for(const [id,drop] of Object.entries(rules.stages)) {
  assert.ok(book.stages[id],`real stage ID ${id}`);
  book.stages[id].card_shard_drops=[{item:'shard:'+drop.girl_id,amount:drop.amount}];
 }
 return book;
}
test('fixed stage catalog covers every farmable card, excludes restricted cards and respects rarity gates',()=>{
 const book=fixtureBook(), seen=new Set();
 for(const [id,drop] of Object.entries(rules.stages)){
  const girl=catalog.GIRLS.find(g=>g.id===drop.girl_id),stage=book.stages[id];
  assert.ok(girl&&farmable(girl),id);assert.ok(Number.isInteger(drop.amount)&&drop.amount>=1&&drop.amount<=3,id);
  if(girl.rarity==='SR')assert.ok(stage.captain_min>=60,id);
  if(girl.rarity==='SSR')assert.ok(stage.captain_min>=100,id);
  seen.add(girl.id);
 }
 assert.deepEqual([...seen].sort(),catalog.GIRLS.filter(farmable).map(g=>g.id).sort());
 for(const c of book.chapters)for(const mode of ['hard','nightmare'])for(const id of c.routes[mode])assert.ok(rules.stages[id],id);
});
function harness(t){
 const dom=new JSDOM(read('index.html'),{runScripts:'outside-only',url:'https://game.test/'});t.after(()=>dom.window.close());
 const w=dom.window;
 w.eval(['config','store','data','ui','item-icon-data','item-icons','workshop','progression','voyage-map','voyage','codex-data','codex'].map(n=>read(scriptPath(n))).join('\n;\n')+`
 const BAT=null;function requireGame(){return Store.ready()} function renderTopbar(){} function toast(){}
 window.fixedAPI={Store,GIRLS,materialSources,openCodex,followMaterialSource,voyageSession,setup(value){SAVE=value}};
 `);
 const api=w.fixedAPI,book=fixtureBook();
 api.Store.ready=()=>true;api.Store.sessionEpoch=1;api.Store.authUserId=7;
 api.Store.profile={voyage:book,items:JSON.parse(read('backend/model/catalogs/gacha_items.json'))};
 api.Store.serverNow=()=>Date.parse('2026-12-09T12:00:00+08:00');
 api.setup({gold:700,token:20,stamina:120,staminaMax:120,squad:[],girls:{},mats:{},daily:{date:'2026-12-09',voyage_attempts:{}},captain:{level:1},cleared:{},stars:{},voyage_claims:{}});
 const calls=[];api.Store.mutate=async(...args)=>{calls.push(args);return null;};
 return {w,d:w.document,api,book,calls};
}
test('acquisition sources list only exact matching shards with published counts',t=>{
 const h=harness(t);
 for(const girl of h.api.GIRLS){
  const actual=h.api.materialSources('shards:'+girl.id).filter(s=>s.target==='stage');
  const expected=Object.entries(rules.stages).filter(([,d])=>d.girl_id===girl.id);
  assert.deepEqual(Array.from(actual,s=>s.value).sort(),expected.map(([id])=>id).sort());
  for(const s of actual){assert.ok(s.note.includes(`×${rules.stages[s.value].amount}`));assert.doesNotMatch(s.note,/随机|碎片池/);}
 }
 assert.deepEqual(h.calls,[]);
});
test('codex opens the exact locked stage, chapter and difficulty without starting or claiming it',t=>{
 const h=harness(t);
 for(const id of ['s1','v5h1','v13n2','r1_lv70','n1']){
  const girl=rules.stages[id].girl_id;
  h.api.openCodex(girl);
  h.d.querySelector('[data-codex-tab="sources"]').click();
  const button=h.d.querySelector(`[data-codex-stage="stage:${id}"]`);
  assert.ok(button,id);button.click();
  assert.equal(h.d.body.dataset.page,'page-stage');
  assert.equal(h.d.querySelector('[data-voy-detail]').dataset.voyDetail,id);
  const shard = `[data-item-tip="shard:${girl}"]`;
  assert.equal(h.d.querySelector(`.stage-reward-rail .item-token${shard} .item-count`).textContent,String(rules.stages[id].amount));
  if (h.book.stages[id].sweep_prize) assert.ok(h.d.querySelector(`.voy-sweep .item-token${shard}`));
  if(id.startsWith('v'))assert.equal(h.api.voyageSession().mode,h.book.stages[id].kind);
  assert.equal(h.d.querySelector('[data-voy-start]').disabled,true,'locked previews remain locked');
 }
 assert.deepEqual(h.calls,[]);
});
