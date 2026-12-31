const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const {scriptPath} = require('./helpers/game-source.cjs');

function fixture(t) {
  const dom = new JSDOM('<body data-page="page-growth"></body>',{runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const ctx=dom.window, calls=[];
  ctx.Store={profile:{}};
  ctx.GIRLS=[{id:'c01',name:'伙伴'}];
  ctx.SAVE={progression:{marks:0},girls:{c01:{level:40,star:3}}};
  ctx.growthMutate=(action,fields)=>calls.push([action,JSON.parse(JSON.stringify(fields))]);
  ctx.esc=String;
  ctx.eval(fs.readFileSync(scriptPath('contract-shop'),'utf8'));
  return {ctx,api:ctx,doc:ctx.document,calls,save:ctx.SAVE,store:ctx.Store};
}

test('mark shop batches shards up to the lower of remaining funds and weekly allowance',async t=>{
  const f=fixture(t);
  f.ctx.GIRLS[0].sources=['growth'];
  f.store.profile={progression:{mark_offers:[{id:'shard',name:'碎片',cost:20}],features:{shop:true}}};
  f.save.progression.marks=85;f.save.progression.mark_shop={shards:7,owned:{},active:{}};
  f.doc.body.innerHTML=f.api.growthMarkShopMarkup();
  const field=f.doc.querySelector('#contract-shop-count');
  assert.equal(field.options.length,3);
  field.value='3';await f.api.buyContractOffer('shard');
  assert.deepEqual(f.calls,[['contract_shop',{choice:'shard',girl_id:'c01',count:3}]]);
  assert.equal(f.save.progression.marks,85);
  f.save.progression.marks=55;f.doc.body.innerHTML=f.api.growthMarkShopMarkup();
  assert.equal(f.doc.querySelector('#contract-shop-count').options.length,2);
});
test('mark shop uses server prices, shared weekly limits and cosmetic toggles without local spending',async t=>{
  const f=fixture(t);f.store.profile={progression:{mark_offers:[{id:'title',name:'守约之星',cost:150},{id:'shard',name:'碎片',cost:20}],features:{shop:true}}};f.save.progression.marks=300;f.save.progression.mark_shop={shards:10,owned:{title:true},active:{title:true}};
  const html=f.api.growthMarkShopMarkup();assert.match(html,/10\/10/);assert.match(html,/已拥有/);assert.match(html,/关闭守约之星/);
  const before=JSON.stringify(f.save);await f.api.setContractStyle('title',false);assert.deepEqual(f.calls[0],['contract_style',{choice:'title',enabled:false}]);assert.equal(JSON.stringify(f.save),before);
  f.doc.body.innerHTML='<div id="squad-slots"></div>';f.api.applyContractAppearance();assert.equal(f.doc.querySelector('[data-contract-title]').textContent,'守约之星');
  f.save.progression.mark_shop.active={frame:true,effect:true};f.api.applyContractAppearance();assert.equal(f.doc.querySelector('[data-contract-title]'),null);assert.ok(f.doc.body.classList.contains('contract-star-frame'));
  f.save.progression.mark_shop.active={};f.api.applyContractAppearance();assert.equal(f.doc.body.classList.contains('contract-star-frame'),false);
});
test('no skill awakening costs are reserved from the contract shop', t => {
  const f=fixture(t);
  f.store.profile={progression:{rules:{awakening_costs:[80,120,200]},mark_offers:[{id:'shard',name:'碎片',cost:20}]}};
  f.save.progression={marks:60,mark_shop:{shards:0,owned:{},active:{}}};
  const html=f.api.growthMarkShopMarkup();
  assert.doesNotMatch(html,/觉醒|副修|data-contract-mark-reserve/);
  assert.match(html,/3 枚/);
});
