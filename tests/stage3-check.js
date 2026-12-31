const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const {scriptPath} = require('./helpers/game-source.cjs');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function fixture(t, icons = false) {
  const dom = new JSDOM(read('index.html'), {runScripts:'outside-only', url:'https://game.test/', pretendToBeVisual:true});
  t.after(() => dom.window.close());
  const w = dom.window, timers = new Map(), calls = [], pending = [];
  let serial = 0;
  w.setTimeout = fn => { timers.set(++serial, fn); return serial; };
  w.clearTimeout = id => timers.delete(id);
  w.matchMedia = () => ({matches:false});
  w.BAT = null;
  w.eval(['config','store','data','ui','ui-sequences',...(icons?['item-icon-data','item-icons']:[])].map(name => read(scriptPath(name))).join('\n;\n') + `
    function requireGame(){ return Store.ready(); }
    renderTopbar = () => {};
    toast = () => {};
    window.stage3 = {Store, doGacha, renderGacha, currentStandardSummon, playUISequence,
      playCardSummonAnimation, cancelUISequences, playRewardReceipt, rewardReceiptItems,
      beginRewardReceiptBatch, finishRewardReceiptBatch, showRewardHistory, closeRewardReveal, renderHomeMascot,
      selectHomeMascot, currentHomeMascot, currentStandardSummon,
      setSave(value){SAVE=value;}, getSave(){return SAVE;}};
  `);
  const api = w.stage3;
  api.Store.ready = () => true;
  api.Store.profile = {};
  api.Store.sessionEpoch = 1;
  api.Store.authUserId = 7;
  api.Store.mutate = (action, fields) => {
    calls.push([action, JSON.parse(JSON.stringify(fields))]);
    return new Promise(resolve => pending.push(resolve));
  };
  api.setSave({gold:100000, pity:0, totalPull:0, mats:{}, girls:{c01:{star:1,level:2},c04:{star:2,level:5}},
    squad:['c01'], history:[], progression:{permits:20}, daily:{}, card_power:{c01:{total:100},c04:{total:200}}});
  w.document.body.dataset.page = 'page-gacha';
  const next = () => {
    const entry = timers.entries().next().value;
    assert.ok(entry, 'animation has a scheduled next frame');
    timers.delete(entry[0]); entry[1]();
  };
  return {w, d:w.document, api, calls, pending, timers, next};
}

test('summon sheet advances through all 16 cells and releases its timer', async t => {
  const h = fixture(t), before = JSON.stringify(h.api.getSave());
  const playing = h.api.playCardSummonAnimation();
  const layer = h.d.querySelector('#summon-fx');
  for (let frame=0; frame<16; frame++) {
    assert.equal(layer.dataset.frame, String(frame));
    assert.equal(layer.classList.contains('hidden'), false);
    h.next();
  }
  assert.equal(await playing, true);
  assert.equal(layer.classList.contains('hidden'), true);
  assert.equal(h.timers.size, 0);
  assert.equal(JSON.stringify(h.api.getSave()), before);
  assert.deepEqual(h.calls, []);
});

test('skip, page changes, account changes and explicit cleanup release sequence work', async t => {
  for (const boundary of ['skip','page','account','cleanup']) await t.test(boundary, async t => {
    const h = fixture(t), playing = h.api.playCardSummonAnimation();
    if (boundary === 'skip') h.d.querySelector('.ui-sequence-skip').click();
    else if (boundary === 'cleanup') h.api.cancelUISequences();
    else {
      if (boundary === 'page') h.d.body.dataset.page = 'page-home';
      else h.api.Store.authUserId++;
      h.next();
    }
    assert.equal(await playing, boundary === 'skip');
    assert.equal(h.timers.size, 0);
    assert.ok(h.d.querySelector('#summon-fx').classList.contains('hidden'));
  });
});

test('reduced motion bypasses summons and failed receipts never celebrate', async t => {
  const h = fixture(t);
  h.w.matchMedia = () => ({matches:true});
  assert.equal(await h.api.playCardSummonAnimation(), true);
  assert.equal(h.timers.size, 0);
  h.api.playRewardReceipt('captain_chest', null);
  h.api.playRewardReceipt('battle_loot', {win:false});
  h.api.playRewardReceipt('mail_read', {});
  assert.equal(h.timers.size, 0);
  h.api.playRewardReceipt('captain_chest', {drops:['金币 +10']});
  h.next();
  assert.equal(h.timers.size, 0);
  assert.equal(h.d.querySelectorAll('#reward-reveal .reward-reveal-item').length, 1);
  assert.match(h.d.querySelector('#reward-reveal').textContent, /金币.*×10/);
  h.d.querySelector('.reward-reveal-done').click();
  assert.equal(h.d.querySelector('#reward-reveal'), null);
});

test('draw receipts reveal actual icons after summon animation and never change inventory', async t => {
  const h = fixture(t,true), before = JSON.stringify(h.api.getSave());
  h.api.playRewardReceipt('chip4_draw', {artifact_loot:[{item_id:'chip_xp_1',quantity:2}],drops:['芯片随机抽取2次']});
  const playing = h.api.playCardSummonAnimation();
  h.next();
  assert.equal(h.d.querySelector('#reward-reveal'),null,'do not reveal while the summon sheet is playing');
  for(let frame=0;frame<16;frame++)h.next();
  assert.equal(await playing,true);
  h.next();
  assert.equal(h.d.querySelector('#reward-reveal [data-item-id]').dataset.itemId,'chip_xp_1');
  assert.equal(h.d.querySelectorAll('#reward-reveal .reward-reveal-item').length,1);
  assert.equal(JSON.stringify(h.api.getSave()),before);
  assert.deepEqual(h.calls,[]);
});

test('character draws show portraits or the exact duplicate shard reward', t => {
  const h=fixture(t);
  h.api.playRewardReceipt('gacha',{results:[{girl_id:'c01',is_new:true},{girl_id:'c04',dup:true,shards:12}]});
  h.next();
  assert.equal(h.d.querySelectorAll('#reward-reveal .reward-character img').length,1);
  assert.match(h.d.querySelector('#reward-reveal').textContent,/碎片.*×12/);
  assert.equal(h.d.querySelectorAll('#reward-reveal .reward-reveal-item').length,2);
});

test('ten draws keep receipt order and duplicate cards while history keeps the total',t=>{
  const h=fixture(t),results=Array.from({length:10},(_,i)=>({girl_id:i%2?'c04':'c01'}));
  h.api.playRewardReceipt('gacha',{results});h.next();
  const cards=[...h.d.querySelectorAll('#reward-reveal.summon-spread .reward-reveal-item')];
  assert.equal(cards.length,10);
  const names=cards.map(card=>card.querySelector('b').textContent);
  assert.notEqual(names[0],names[1]);
  assert.deepEqual(names,results.map((_,i)=>names[i%2]));
  assert.deepEqual(Array.from(h.api.rewardReceiptItems({results}),item=>item.count),[5,5]);
});

test('compound claim receipts and legacy server snapshot rewards stay distinct from costs', t => {
  const h=fixture(t), previous={gold:100,token:50,mats:{forge_ore:1},girls:{},progression:{permits:1}};
  const receipt={drops:['主线奖励：金币 +20、招募券 +2 · 代币 -10'],save:{gold:120,token:40,mats:{forge_ore:4},girls:{},progression:{permits:3}}};
  const before=JSON.stringify({previous,receipt});
  const items=JSON.parse(JSON.stringify(h.api.rewardReceiptItems(receipt,previous)));
  assert.deepEqual(items.map(i=>[i.id,i.count]),[['gold',20],['permits',2],['forge_ore',3]]);
  assert.equal(JSON.stringify({previous,receipt}),before);
});

test('mixed artifact receipts keep additional materials and snapshot-only collectibles without duplicating typed loot',t=>{
  const h=fixture(t,true),previous={gold:10,multi:0,mats:{},carry_inventory:{keepsake:1},sigils:{},casebook:{evidence:{echo:1}},girls:{c01:{star:1,copies:0}}};
  const name=JSON.parse(read('backend/model/catalogs/gacha_items.json')).items.gem_xp_1.name;
  const receipt={artifact_loot:[{item_id:'gem_xp_1',quantity:2}],drops:['金币 +5',`${name} ×2`],save:{gold:15,multi:1,mats:{gem_xp_1:2,curio_xp_1:3},carry_inventory:{keepsake:3},sigils:{sigil_a:{id:'sigil_a',family:'ember',quality:2,affixes:{atk:5,hp:5}}},casebook:{evidence:{echo:4}},girls:{c01:{star:1,copies:2}}}};
  const items=JSON.parse(JSON.stringify(h.api.rewardReceiptItems(receipt,previous)));
  const counts=Object.fromEntries(items.map(i=>[i.id,i.count]));
  assert.deepEqual(counts,{gem_xp_1:2,gold:5,multi:1,curio_xp_1:3,keepsake:2,echo:3,sigil_a:1,c01:2});
  assert.equal(items.find(i=>i.id==='sigil_a').iconId,'sigil_ember');
  assert.equal(items.find(i=>i.id==='sigil_a').quality,'blue');
});

test('festival stamp rewards and starter selections celebrate, unsuccessful guesses do not',t=>{
  const h=fixture(t);
  h.api.playRewardReceipt('festival_play',{save:{stamina:30}},{previous:{stamina:20}});
  assert.equal(h.timers.size,0);
  h.api.playRewardReceipt('festival_album',{drops:['金币 +100']});h.next();
  assert.match(h.d.querySelector('#reward-reveal').textContent,/×100/);
  h.api.closeRewardReveal();
  h.api.playRewardReceipt('starter_select',{drops:['新伙伴已领取'],save:{girls:{c01:{star:1,copies:0}}}},{previous:{girls:{}}});h.next();
  assert.equal(h.d.querySelectorAll('#reward-reveal .reward-character img').length,1);
});

test('only the star pass grant shows its artwork, even when the holder redeems other gifts', t => {
  const h = fixture(t);
  const save = {mailbox:{redeemed:{'limited:star_pass_unique':true}}};
  const drops = ['恭喜获得「星海通行证」','全服唯一 · NO.0001','永久有效，已绑定当前账号。'];
  h.api.playRewardReceipt('redeem_code', {star_pass_granted:true, save, drops});
  h.next();
  const dialog = h.d.querySelector('#reward-reveal');
  assert.equal(dialog.querySelector('.reward-star-pass img').getAttribute('src'), 'assets/ui/stage3/star-pass.webp');
  for (const line of drops) assert.ok(dialog.textContent.includes(line));
  assert.equal(dialog.querySelector('.reward-reveal-item'), null);
  h.api.closeRewardReveal();
  h.api.playRewardReceipt('redeem_code', {save, drops:['金币 +10']}, {previous:save});
  h.next();
  assert.equal(h.d.querySelector('.reward-star-pass'), null);
  assert.match(h.d.querySelector('#reward-reveal').textContent, /金币.*×10/);
});

test('mail all and batched claims share one dismissible receipt', t => {
  const h=fixture(t), batch=h.api.beginRewardReceiptBatch('每日任务收获');
  h.api.playRewardReceipt('mail_all',{drops:['金币 +10']});
  assert.equal(h.timers.size,0);
  h.api.finishRewardReceiptBatch(batch);
  h.next();
  assert.equal(h.d.querySelectorAll('#reward-reveal .reward-reveal-item').length,1);
  h.d.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'Escape'}));
  assert.equal(h.d.querySelector('#reward-reveal'),null);
  h.api.showRewardHistory();
  assert.equal(h.d.querySelectorAll('#reward-receipt article').length,1);
  assert.match(h.d.querySelector('#reward-receipt').textContent,/每日任务收获/);
});

test('page, account, visibility and cancellation boundaries remove pending or visible reward overlays', t => {
  for(const boundary of ['page','account','hidden','cancel']) {
    const h=fixture(t);
    h.api.playRewardReceipt('draw_gems',{artifact_loot:[{item_id:'gem_xp_1',quantity:1}]});
    if(boundary==='page')h.d.body.dataset.page='page-home';
    else if(boundary==='account')h.api.Store.authUserId++;
    else if(boundary==='hidden')Object.defineProperty(h.d,'hidden',{value:true,configurable:true});
    else h.api.cancelUISequences();
    if(h.timers.size)h.next();
    assert.equal(h.d.querySelector('#reward-reveal'),null,boundary);
    assert.equal(h.timers.size,0,boundary);
  }
  const h=fixture(t);
  h.api.playRewardReceipt('captain_supply',{drops:['体力 +20']});h.next();
  assert.ok(h.d.querySelector('#reward-reveal'));
  h.api.cancelUISequences();
  assert.equal(h.d.querySelector('#reward-reveal'),null);
  assert.equal(h.timers.size,0);
});

test('summon double-click submits once; confirmed results survive redraws and support keyboard buttons', async t => {
  const h = fixture(t), before = JSON.stringify(h.api.getSave());
  h.w.matchMedia = () => ({matches:true});
  const first = h.api.doGacha(10);
  await h.api.doGacha(10);
  assert.deepEqual(h.calls, [['gacha',{count:10}]]);
  assert.equal(h.d.querySelector('#btn-gacha-1').disabled, true);
  h.pending.shift()({results:[{girl_id:'c04',is_new:true}]});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.d.querySelectorAll('#gacha-result button.card').length, 0);
  h.d.querySelector('.ssr-continue').click();
  await first;
  h.api.renderGacha();
  assert.equal(h.d.querySelectorAll('#gacha-result button.card').length, 1);
  assert.equal(h.d.querySelector('#gacha-result').dataset.count, '1');
  assert.equal(h.d.querySelector('#btn-gacha-1').disabled, false);
  assert.equal(JSON.stringify(h.api.getSave()), before, 'presentation does not award inventory');
});

test('late summon receipts cannot appear on a different account or start animation on another page', async t => {
  for (const boundary of ['account','page']) await t.test(boundary, async t => {
    const h = fixture(t), request = h.api.doGacha(1);
    if (boundary === 'account') h.api.Store.authUserId++;
    else h.d.body.dataset.page = 'page-home';
    h.pending.shift()({results:[{girl_id:'c04',is_new:true}]});
    await request;
    assert.equal(h.d.querySelectorAll('#gacha-result button.card').length, 0);
    assert.ok(h.d.querySelector('#summon-fx').classList.contains('hidden'));
    assert.equal(h.timers.size, 0);
  });
});

test('home mascot selects only owned cards and codex has a visible menu entry', t => {
  const h = fixture(t);
  h.api.renderHomeMascot();
  assert.equal(h.api.currentHomeMascot().id, 'c01');
  h.api.selectHomeMascot('c04');
  assert.equal(h.api.currentHomeMascot().id, 'c04');
  h.api.selectHomeMascot('c02');
  assert.equal(h.api.currentHomeMascot().id, 'c04');
  assert.ok(h.d.querySelector('#game-directory [data-nav="page-codex"] img'));
  assert.deepEqual(h.calls, []);
});
