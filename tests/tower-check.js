const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
const read=p=>fs.readFileSync(p,'utf8');
test('replica map clears the legacy mobile stage offset so floor labels remain visible',()=>{
  const css=read('frontend/css/features/tower-replica.css');
  assert.match(css,/body\[data-page="page-tower"\] \.tower-scene #stage\s*\{[^}]*\bwidth:\s*100%;[^}]*\bmargin:\s*0;/);
});
function fixture(t){
  const dom=new JSDOM('<body data-page="page-tower"><main id="tower-body"></main></body>');t.after(()=>dom.window.close());
  const squad=['c01','c02','c03','c04','c05','c06'];
  const save={squad,girls:Object.fromEntries(squad.map(id=>[id,{level:80}])),daily:{date:'2026-12-05'},mats:{trial_coin:200},tower:{design_version:'tower-2',path:['ward','ward'],round:2,cleared:10,best:110,sweep_target:50,sweep_available:false,failed:true,chests:{},claims:{},bought:{}}};
  const design=JSON.parse(read('backend/model/catalogs/gacha_tower_design.json'));
  const view={design,rules:JSON.parse(read('backend/model/catalogs/gacha_tower.json')),board:[],rank:0,next_stage:{mechanic:'mixed_tower'},next_trial:design.floors[10]};
  view.history_rewards=view.rules.milestones.map(floor=>({floor,prizes:{effort_stone:floor/25,weapon_core:floor/10},claimed:false}));
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new dom.window.Event('close'));};
  const calls=[],store={ready:()=>true,sessionEpoch:1,api:async()=>view,applyState:()=>{},mutate:async(a,f)=>{calls.push([a,JSON.parse(JSON.stringify(f))]);return {drops:['ok']};}};
  dom.window.confirm=()=>{throw Error('Tower actions must use inline confirmation');};
  const ctx=vm.createContext({Store:store,SAVE:save,GIRLS:squad.map(id=>({id,name:id})),SITE:{ep:{tower:'/tower'}},document:dom.window.document,window:dom.window,esc:s=>String(s).replaceAll('<','&lt;'),requireGame:()=>true,renderTopbar:()=>{},toast:()=>{},nav:()=>{},showModal:html=>dom.window.document.body.insertAdjacentHTML('beforeend',`<div id="modal">${html}</div>`),closeModal:()=>dom.window.document.getElementById('modal')?.remove()});
  const api=vm.runInContext(read('frontend/js/features/activities/tower.js')+';({towerMarkup,towerClick,renderTower,towerUI,towerOpenPanel,towerHistoryMarkup,towerRankMarkup})',ctx);
  api.towerUI.view=view;
  return {api,save,view,store,calls,document:dom.window.document};
}
test('shop shows four issued heroes by default and retains a separate materials shelf',async t=>{
  const {api,save,view,document,calls}=fixture(t);
  const shards=save.squad.slice(0,4).map(id=>({id:`tower_shard:2026-W50:${id}`,resource:`shard:${id}`,amount:5,limit:4,price:100}));
  view.rules.offers.push(...shards);
  api.towerOpenPanel('shop');
  assert.equal(document.querySelectorAll('.tower-shop-grid article').length,4);
  assert.equal(document.querySelectorAll('.tower-shop-hero').length,4);
  assert.match(document.querySelector('#tower-panel').textContent,/每周一/);
  assert.equal(document.querySelector('[data-item="tower_gem"]'),null);
  await api.towerClick({target:document.querySelector(`[data-item="${shards[0].id}"]`)});
  assert.deepEqual(calls[0],['tower_shop',{choice:'2',count:1,item_id:shards[0].id}]);
  save.tower.bought[shards[0].id]=4;
  api.towerOpenPanel('shop');
  assert.equal(document.querySelector(`[data-item="${shards[0].id}"]`).disabled,true);
  assert.match(document.querySelector(`[data-item="${shards[0].id}"]`).textContent,/售罄/);
  await api.towerClick({target:document.querySelector('[data-tower-shop-tab="materials"]')});
  assert.equal(document.querySelectorAll('.tower-shop-hero').length,0);
  assert.equal(document.querySelectorAll('.tower-shop-grid article').length,7);
  save.mats.trial_coin=0;api.towerUI.shopTab='shards';api.towerOpenPanel('shop');
  assert.ok([...document.querySelectorAll('.tower-shop-grid [data-tower-action]')].every(b=>b.disabled));
});
test('tower bulk orders cap quantity by funds and weekly stock and submit one total',async t=>{
  const {api,save,view,document,calls}=fixture(t);
  const item='tower_shard:2026-W50:c01';
  view.rules.offers.push({id:item,resource:'shard:c01',amount:5,limit:4,price:100});
  api.towerOpenPanel('shop');
  assert.equal(document.querySelector('[data-tower-quantity]').options.length,2);
  await api.towerClick({target:document.querySelector('[data-tower-max]')});
  const buy=document.querySelector('[data-tower-action="tower_shop"]');
  assert.match(buy.textContent,/200 试炼币/);
  await api.towerClick({target:buy});
  assert.deepEqual(calls,[['tower_shop',{choice:'2',count:2,item_id:item}]]);
  save.mats.trial_coin=50000;save.tower.bought.tower_gem=26;
  api.towerUI.shopTab='materials';api.towerOpenPanel('shop');
  const gem=document.querySelector('[data-item="tower_gem"]');
  const field=gem.closest('article').querySelector('select');
  assert.equal(field.options.length,4);
  field.value='3';field.dispatchEvent(new document.defaultView.Event('change',{bubbles:true}));
  assert.match(gem.textContent,/1,500 试炼币/);
  await api.towerClick({target:gem});
  assert.deepEqual(calls.at(-1),['tower_shop',{choice:'2',count:3,item_id:'tower_gem'}]);
});
test('tower renders failure lock, current reset progress, and permanent history distinctly',async t=>{
  const {api,save,document,calls}=fixture(t),body=document.getElementById('tower-body');body.innerHTML=api.towerMarkup(api.towerUI.view);
  assert.equal(body.querySelector('[data-tower-action="tower_fight"]').disabled,true);
  await api.towerClick({target:body.querySelector('[data-tower-action="tower_reset"]')});
  assert.equal(calls.length,0);
  assert.ok(body.querySelector('.deck-confirm-card'));
  await api.towerClick({target:body.querySelector('[data-tower-confirm="reset"]')});
  assert.deepEqual(calls,[['tower_reset',{choice:'2',count:10}]]);
  assert.equal(save.tower.best,110);assert.equal(save.tower.cleared,10);
  api.towerOpenPanel('history');
  assert.equal(body.querySelector('[data-count="100"]').disabled,false);
  assert.equal(body.querySelector('[data-count="150"]').disabled,true);
  assert.equal(body.querySelectorAll('.tower-history-chest').length,10);
  assert.ok(body.querySelector('.tower-scene'),'map remains below the subdialog');
  assert.deepEqual([...body.querySelectorAll('.tower-history-node')].map(n=>Number(n.dataset.floor)),[500,450,400,350,300,250,200,150,100,50]);
  save.tower.design_version='tower-legacy';save.tower.reset_day=save.daily.date;api.towerUI.tab='climb';
  body.innerHTML=api.towerMarkup(api.towerUI.view);
  assert.equal(body.querySelector('[data-tower-action="tower_reset"]').disabled,false);
  await api.towerClick({target:body.querySelector('[data-tower-action="tower_reset"]')});
  assert.match(body.querySelector('.deck-confirm-card').textContent,/免费重置/);
  assert.match(body.querySelector('.deck-confirm-card').textContent,/旧版进度不提供扫荡资格/);
  await api.towerClick({target:body.querySelector('[data-tower-cancel-confirm]')});
  assert.equal(body.querySelector('.deck-confirm-card'),null);
});
test('first tower fight submits current squad; retrying a locked round cannot select a new squad',async t=>{
  const {api,save,document,calls}=fixture(t),body=document.getElementById('tower-body');save.tower.failed=false;
  body.innerHTML=api.towerMarkup(api.towerUI.view);await api.towerClick({target:body.querySelector('[data-tower-action="tower_fight"]')});
  assert.equal(calls.length,0);
  assert.equal(document.querySelector('select'),null);
  await api.towerClick({target:document.querySelector('[data-tower-confirm="fight"]')});
  assert.deepEqual(calls[0],['tower_fight',{choice:'2',count:11,squad:save.squad,item_id:'edge:blade'}]);
  save.tower.locked={squad:save.squad,girls:save.girls};save.tower.blessing='edge';body.innerHTML=api.towerMarkup(api.towerUI.view);
  await api.towerClick({target:body.querySelector('[data-tower-action="tower_fight"]')});
  assert.ok(document.querySelector('.oath-locked-card'));
  assert.deepEqual(calls[1],['tower_fight',{choice:'2',count:11,item_id:'edge:blade'}]);
});
test('an obsolete tower lock or shop order is stopped locally and a corrected one can be submitted',async t=>{
  const {api,save,view,document,calls,store}=fixture(t),body=document.getElementById('tower-body');
  let reads=0;store.api=async()=>{reads++;return view;};
  save.tower.failed=false;body.innerHTML=api.towerMarkup(view);
  const click=selector=>api.towerClick({target:document.querySelector(selector)});
  await click('[data-tower-action=tower_fight]');
  save.squad.reverse();
  await click('[data-tower-confirm=fight]');
  assert.equal(calls.length,0);assert.equal(reads,0);
  await click('[data-tower-action=tower_fight]');await click('[data-tower-confirm=fight]');
  assert.deepEqual(calls[0][1].squad,save.squad);
  api.towerUI.shopTab='materials';save.mats.trial_coin=1000;api.towerOpenPanel('shop');
  await click('.shop-card:has([data-item=tower_gem]) [data-tower-max]');
  save.mats.trial_coin=500;
  await click('[data-item=tower_gem]');assert.equal(calls.length,1);
  await click('[data-item=tower_gem]');assert.equal(calls.length,2);assert.equal(calls[1][1].count,1);
});
test('node choices reflect adjacency and lock committed routes',async t=>{
  const {api,save,document}=fixture(t),body=document.getElementById('tower-body');save.tower.failed=false;save.tower.cleared=5;save.tower.path=['blade'];
  body.innerHTML=api.towerMarkup(api.towerUI.view);await api.towerClick({target:body.querySelector('[data-tower-action="tower_fight"]')});
  assert.deepEqual([...document.querySelectorAll('[data-select-road]:not(:disabled)')].map(o=>o.dataset.selectRoad),['blade','ward']);
});
test('tower ignores a previous account response and preserves current account content',async t=>{
  const {api,store,document}=fixture(t);let resolve;store.api=()=>new Promise(r=>resolve=r);
  const load=api.renderTower();store.sessionEpoch++;document.getElementById('tower-body').textContent='new account';
  resolve({});await load;assert.equal(document.getElementById('tower-body').textContent,'new account');
});
test('ranking rewards are expanded and show actual rank ranges and current award',t=>{
  const {api,save,document}=fixture(t),body=document.getElementById('tower-body');
  save.tower.cleared=150;
  api.towerUI.view.rank=8;
  body.innerHTML=api.towerMarkup(api.towerUI.view);api.towerOpenPanel('ranking');
  const tiers=body.querySelectorAll('.tower-rank-tier');
  assert.equal(tiers.length,8);
  assert.equal(body.querySelector('#tower-panel details'),null);
  assert.match(body.querySelector('.tower-rank-tier.is-current').textContent,/第 4–10 名/);
  assert.match(body.querySelector('.tower-rank-current').textContent,/limited_ticket ×5/);
  assert.match(body.querySelector('.tower-rank-current').textContent,/gem_xp_3 ×15/);
  assert.match(body.querySelector('.tower-rank-current').textContent,/装备强化随机礼包 ×20/);
  assert.match(tiers[0].textContent,/gem_xp_3 ×100/);
  assert.match(tiers[0].textContent,/装备强化随机礼包 ×150/);
  assert.match(tiers[1].textContent,/gem_xp_3 ×30/);
  assert.match(tiers[1].textContent,/装备强化随机礼包 ×50/);
  assert.match(body.textContent,/强化石/);
  assert.match(body.textContent,/1–74 层初级、75–149 层中级、150–500 层高级/);
});

test('sweep exposes an action only when eligible and otherwise explains the lock',async t=>{
  const {api,save,document,calls}=fixture(t),body=document.getElementById('tower-body');
  for(const state of [{cleared:0,sweep_available:false},{cleared:10,sweep_available:false},{cleared:0,sweep_available:true,locked:{squad:save.squad}},{cleared:0,sweep_available:true,locked:null}]){
    Object.assign(save.tower,state);body.innerHTML=api.towerMarkup(api.towerUI.view);
    const sweep=body.querySelector('[data-tower-action="tower_sweep"]');
    const ready=!state.locked&&state.sweep_available&&state.cleared===0;
    assert.equal(Boolean(sweep),ready);
    if(ready)await api.towerClick({target:sweep});
    else assert.ok(body.querySelector('.deck-sweep-hint').textContent.length>0);
  }
  assert.deepEqual(calls,[['tower_sweep',{choice:'2',count:50}]]);
});

test('history claims preserve the dialog, use server amounts, prevent duplicate requests and do not show tickets',async t=>{
  const {api,save,document,calls,store}=fixture(t),body=document.getElementById('tower-body');
  api.towerUI.epoch=store.sessionEpoch;body.innerHTML=api.towerMarkup(api.towerUI.view);api.towerOpenPanel('history');
  assert.doesNotMatch(document.querySelector('#tower-panel').textContent,/限定券|limited_ticket/);
  let finish;store.mutate=(a,f)=>{calls.push([a,f]);return new Promise(r=>finish=r);};
  const button=document.querySelector('[data-tower-action="tower_claim"][data-count="100"]');
  const pending=api.towerClick({target:button});await api.towerClick({target:button});assert.equal(calls.length,1);
  save.tower.claims[100]=true;finish({drops:['ok']});await pending;
  assert.equal(document.querySelector('#tower-panel').open,true);
  assert.equal(document.querySelector('[data-tower-action="tower_claim"][data-count="100"]').disabled,true);
  assert.equal(save.tower.cleared,10,'history claim does not alter the round');
});

test('locked tower challenges keep zero-level heroes, ignore changes to main squad and show progress immediately', async t => {
  const {api, save, store, document} = fixture(t);
  save.tower.failed = false;
  save.girls.c01.level = 0;
  save.tower.locked = {squad: [...save.squad], girls: structuredClone(save.girls)};
  save.squad = ['c03'];
  document.querySelector('#tower-body').innerHTML = api.towerMarkup(api.towerUI.view);
  assert.match(document.querySelector('.deck-hero-slot').textContent, /Lv\.0/);
  let finish;
  const writes = [];
  store.mutate = (action, fields) => {
    writes.push({action, fields});
    return new Promise(resolve => {finish = resolve;});
  };
  const target = document.querySelector('[data-tower-action="tower_fight"]');
  const pending = api.towerClick({target});
  assert.match(target.textContent, /正在挑战/);
  await api.towerClick({target});
  assert.equal(writes.length, 1);
  assert.equal(writes[0].action, 'tower_fight');
  assert.ok(!('squad' in writes[0].fields));
  finish(null);
  await pending;
  assert.equal(api.towerUI.busy, false);
});

test('tower shares pending reads, validates its view and never reinstalls a cached save on 304',async t=>{
  const {api,store,view}=fixture(t);
  let applied=0;
  const headers=[];
  view.save={}; view.revision=store.revision=4;
  store.applyState=()=>{applied++;};
  store.apiWithMeta=async (path,method,body,h)=>{
    headers.push(h?.['If-None-Match'] || '');
    return h ? {status:304} : {status:200,etag:'view4',data:view};
  };
  await Promise.all([api.renderTower(),api.renderTower()]);
  assert.equal(headers.length,1);
  await api.renderTower();
  assert.equal(applied,1);
  store.revision=5;
  await api.renderTower();
  assert.deepEqual(headers,['','view4','']);
  assert.equal(applied,1);
  store.sessionEpoch++;
  await api.renderTower();
  assert.equal(headers[3],'');
});
