const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const root = path.resolve(__dirname,'..');
const read = file => fs.readFileSync(path.join(root,file),'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

function fixture(t) {
  const dom = new JSDOM(read('index.html'),{runScripts:'outside-only',url:'https://game.test/gacha/',pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const w=dom.window,d=w.document,calls=[],pending=[];
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  const scripts=JSON.parse(read('frontend/manifest.json')).scripts.filter(p=>!p.endsWith('/main.js'));
  const adapter='frontend/js/features/collection/bag-reference.js';if(!scripts.includes(adapter))scripts.push(adapter);
  w.eval(scripts.map(read).join('\n;\n')+`
    requireGame=()=>Store.ready();renderTopbar=()=>{};toast=()=>{};
    window.bagTest={Store,renderBag,selectWorkshopBag,GIRLS,gemKey,gemTemplate,
      get save(){return SAVE;},set save(value){SAVE=value;}};
  `);
  const a=w.bagTest;
  a.Store.profile=Object.fromEntries(['cultivation','equipment','training','items','carry','artifact_grades','gems','chips_v4','curios','market','cases'].map(key=>[key,JSON.parse(read(`backend/model/catalogs/gacha_${key}.json`))]));
  a.Store.ready=()=>true;a.Store.sessionEpoch=1;
  a.save={gold:10000,stamina:10,token:50,multi:2,girls:{c01:{star:2,shards:5}},squad:['c01'],mats:{stamina_pack_30:3,forge_ore:12,gem_ticket:2,summon_sr_choice:1,curio_ticket:4},
    gem_inventory:{},chip_inventory:{},curio_inventory:{},carry_inventory:{},sigils:{},casebook:{evidence:{ember:2}},progression:{days:[],weeks:[],permits:3,marks:4}};
  a.Store.mutate=(action,fields)=>{calls.push([action,plain(fields)]);return new Promise(resolve=>pending.push(resolve));};
  d.body.dataset.page='page-bag';
  a.renderBag();
  return {w,d,a,calls,pending};
}

test('reference bag lists server inventory and combines category, search and quality filters without changing stock',t=>{
  const {w,d,a}=fixture(t),before=plain(a.save);
  assert.ok(d.querySelector('.bag-header'));
  assert.equal(d.querySelectorAll('.category-nav > button').length,6);
  assert.ok([...d.querySelectorAll('.tile-name')].some(node=>node.textContent.includes('体力')));
  d.querySelector('[data-bag-tab="supplies"]').click();
  d.querySelector('[data-bag-group="tickets"]').click();
  assert.equal(d.querySelectorAll('.inventory-tile').length,3);
  const search=d.getElementById('bag-search');search.value='寄存';search.dispatchEvent(new w.Event('input',{bubbles:true}));
  assert.equal(d.querySelectorAll('.inventory-tile').length,1);
  const quality=d.getElementById('bag-quality');quality.value='white';quality.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.equal(d.querySelectorAll('.inventory-tile').length,0);
  d.querySelector('[data-clear-filters]').click();
  assert.equal(d.querySelectorAll('.inventory-tile').length,3);
  a.selectWorkshopBag('gems');
  assert.equal(d.querySelector('[data-bag-tab="equipment"]').getAttribute('aria-pressed'),'true');
  assert.equal(d.querySelector('[data-bag-group="gems"]').getAttribute('aria-pressed'),'true');
  assert.deepEqual(plain(a.save),before);
});

test('card shards show the next role awakening price, including the last point and completed route', context=>{
  const {d:document,a:api,calls}=fixture(context);
  const own=api.save.girls.c01;
  Object.assign(own,{star:12,level:60,shards:90,talent:'nova',talent_nodes:Array.from({length:5},()=>[3,3,1]).flat()});
  own.talent_nodes[14]=0;
  document.querySelector('[data-bag-tab="shards"]').click();
  document.querySelector('[data-bag-item="shard:c01"]').click();
  assert.match(document.querySelector('.shard-progress-foot').textContent,/角色觉醒.*90 \/ 110/);
  assert.equal(document.querySelector('.shard-progress-card .progress-fill').style.width,'81%');
  assert.match(document.querySelector('.detail-actions button').getAttribute('onclick'),/openWorkshop\('c01','talent'\)/);
  own.talent_nodes[14]=1;
  api.renderBag();
  assert.match(document.querySelector('.shard-progress-foot').textContent,/角色觉醒已满级.*90 枚/);
  assert.deepEqual(calls,[]);
});

test('pack use waits for the server, suppresses repeated clicks and stops a failed batch without local rewards',async t=>{
  const {w,d,a,calls,pending}=fixture(t),before=plain(a.save);
  d.querySelector('[data-bag-item="stamina_pack_30"]').click();
  const input=d.querySelector('#item-detail [data-pack-quantity]');input.value='3';input.dispatchEvent(new w.Event('input',{bubbles:true}));
  const button=d.querySelector('#item-detail [data-bag-use-pack]');button.click();button.click();
  assert.deepEqual(calls,[['use_stamina_pack',{item_id:'stamina_pack_30'}]]);
  assert.deepEqual(plain(a.save),before);
  assert.equal(button.disabled,true);
  pending.shift()(null);await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(calls.length,1);
  assert.deepEqual(plain(a.save),before);
  assert.equal(d.querySelector('#item-detail [data-bag-use-pack]').disabled,false);
  d.querySelector('#item-detail [data-pack-quantity]').value='2';d.querySelector('#item-detail [data-bag-use-pack]').click();
  a.Store.sessionEpoch++;
  pending.shift()({drops:['体力 +30']});await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(calls.length,2,'old account response must not issue another pack mutation');
  assert.deepEqual(plain(a.save),before);
});

test('gold pouches preview catalog amounts and consume the selected quantity in one receipt',async t=>{
  const {w,d,a,calls,pending}=fixture(t);
  const goldPerPouch=a.Store.profile.items.items.gold_pouch.gold_value, balance=a.save.gold;
  assert.equal(goldPerPouch,500_000);
  a.save.mats.gold_pouch=2;a.renderBag();
  d.querySelector('[data-bag-item="gold_pouch"]').click();
  const box=d.querySelector('#item-detail'), input=box.querySelector('[data-pack-quantity]');
  assert.match(box.querySelector('.item-symbol').src,/gold_pouch\.webp$/);
  assert.equal(box.querySelector('[data-pack-gain]').textContent,goldPerPouch.toLocaleString());
  input.value='2';input.dispatchEvent(new w.Event('input',{bubbles:true}));
  assert.equal(box.querySelector('[data-pack-gain]').textContent,(goldPerPouch*2).toLocaleString());
  assert.equal(box.querySelector('[data-pack-after]').textContent,(balance+goldPerPouch*2).toLocaleString());
  const use=box.querySelector('[data-bag-use-pack]');use.click();use.click();
  assert.deepEqual(calls,[['use_gold_pouch',{item_id:'gold_pouch',count:2}]]);
  assert.equal(a.save.gold,10000);assert.equal(a.save.mats.gold_pouch,2);
  pending.shift()(null);await new Promise(r=>setImmediate(r));
  assert.equal(d.querySelector('#item-detail [data-bag-use-pack]').disabled,false);
});

test('mobile selection opens details, account changes reset filters and item selection',t=>{
  const {w,d,a}=fixture(t);
  w.matchMedia=()=>({matches:true});
  d.querySelector('[data-bag-item="forge_ore"]').click();
  assert.equal(d.querySelector('#modal-mask').classList.contains('hidden'),false);
  assert.ok(d.querySelector('#modal-box .bag-reference-detail'));
  a.selectWorkshopBag('materials','gear');a.Store.sessionEpoch++;
  a.save.mats={};a.save.progression.permits=0;a.save.progression.marks=0;a.save.multi=0;a.save.casebook.evidence={};a.save.girls={};
  a.renderBag();
  assert.equal(d.querySelector('[data-bag-tab="all"]').getAttribute('aria-pressed'),'true');
  assert.equal(d.querySelectorAll('.inventory-tile').length,0);
  assert.ok(d.querySelector('.inventory-empty'));
});

test('wallet shortcut, slider and stepper keep amount and post-use stamina synchronized',t=>{
 const {w,d,a}=fixture(t),before=plain(a.save);
 d.querySelector('[data-jump-stamina]').click();
 assert.equal(d.querySelector('[data-bag-tab="supplies"]').getAttribute('aria-pressed'),'true');
 assert.equal(d.querySelector('[data-bag-group="packs"]').getAttribute('aria-pressed'),'true');
 d.querySelector('#item-detail [data-pack-step="1"]').click();
 const quantity=d.querySelector('#item-detail [data-pack-quantity]'),slider=d.querySelector('#item-detail [data-pack-slider]');
 assert.equal(quantity.value,'2');assert.equal(slider.value,'2');
 slider.value='3';slider.dispatchEvent(new w.Event('input',{bubbles:true}));
 assert.equal(quantity.value,'3');
 assert.equal(d.querySelector('#item-detail [data-pack-gain]').textContent,'90');
 assert.equal(d.querySelector('#item-detail [data-pack-after]').textContent,'100');
 d.querySelector('#item-detail [data-pack-step="1"]').click();assert.equal(quantity.value,'3');
 assert.deepEqual(plain(a.save),before);
});

test('a stamina pack alerts only when it fits and describes just the stamina gained',t=>{
  const {d,a}=fixture(t);
  a.save.stamina=999999980;
  a.renderBag();
  const pack=()=>d.querySelector('[data-bag-item="stamina_pack_30"]');
  assert.equal(pack().querySelector('.tile-use-dot'),null);
  assert.equal(d.querySelector('[data-bag-tab="supplies"] .nav-usable-pip')!==null,true,'the SR chest can still be used');
  assert.equal(d.querySelector('[data-jump-stamina]').disabled,true);
  pack().click();
  assert.equal(d.querySelector('#item-detail .detail-description').textContent,'增加 30 点体力。');
  assert.equal(d.querySelector('[data-bag-use-pack]'),null);
  a.save.stamina-=10;
  a.renderBag();
  assert.ok(pack().querySelector('.tile-use-dot'));
  pack().click();
  assert.equal(d.querySelector('[data-pack-quantity]').max,'1');
});

test('bulk dust conversion waits for each receipt, rejects duplicate clicks and stops after failure',async t=>{
 const {d,a,calls,pending}=fixture(t);
 const cost=a.Store.profile.cultivation.shards.legacy_dust_per_ore;
 a.save.mats.shard_dust=cost*3;a.renderBag();
 d.querySelector('[data-bag-item="shard_dust"]').click();
 const button=d.querySelector('[data-bag-dust="shard_dust"][data-dust-count="3"]');
 button.click();button.click();
 assert.deepEqual(calls,[['salvage_dust',{item_id:'shard_dust'}]]);
 assert.equal(a.save.mats.shard_dust,cost*3);
 a.save.mats.shard_dust-=cost;pending.shift()({drops:['ore']});await new Promise(r=>setTimeout(r,0));
 assert.equal(calls.length,2);
 pending.shift()(null);await new Promise(r=>setTimeout(r,0));
 assert.equal(calls.length,2);assert.equal(a.save.mats.shard_dust,cost*2);
 assert.equal(d.querySelector('[data-bag-dust][data-dust-count="2"]').disabled,false);
});

test('leaving the bag stops the remaining pack batch',async t=>{
 const {d,calls,pending}=fixture(t);
 d.querySelector('[data-bag-item="stamina_pack_30"]').click();
 d.querySelector('#item-detail [data-pack-quantity]').value='3';
 d.querySelector('#item-detail [data-bag-use-pack]').click();
 d.body.dataset.page='page-home';pending.shift()({});await new Promise(r=>setTimeout(r,0));
 assert.equal(calls.length,1);
});

test('gear material boxes show their pool and use one server request per batch',async t=>{
  const {w,d,a,calls,pending}=fixture(t);
  a.save.mats.gear_material_box=105;a.renderBag();
  d.querySelector('[data-bag-item="gear_material_box"]').click();
  const box=d.querySelector('#item-detail'),input=box.querySelector('[data-pack-quantity]');
  assert.equal(input.max,'100');
  assert.match(box.querySelector('.item-symbol').src,/gear_material_box\.png$/);
  assert.match(box.textContent,/星锻矿、星钢板或灵纹丝/);
  input.value='3';input.dispatchEvent(new w.Event('input',{bubbles:true}));
  const button=box.querySelector('[data-bag-use-pack]');button.click();button.click();
  assert.deepEqual(calls,[['use_gear_material_box',{item_id:'gear_material_box',count:3}]]);
  pending.shift()(null);await new Promise(r=>setImmediate(r));
});

test('pass breakthrough packs preview server quantities and block overflow and repeated clicks',async t=>{
  const {w,d,a,calls,pending}=fixture(t);
  const id='breakthrough_pack_90';
  a.Store.profile.items.items[id].pack_contents={training_ink:5916,break_seal:135,break_blue_leaf:72};
  a.save.mats[id]=4;
  a.save.mats.break_seal=1_000_000_000-270;
  a.renderBag();
  d.querySelector('[data-bag-item="breakthrough_pack_90"]').click();
  const box=d.querySelector('#item-detail'),input=box.querySelector('[data-pack-quantity]');
  assert.match(box.querySelector('.item-symbol').src,/breakthrough_pack_90\.webp$/);
  assert.match(box.textContent,/每个礼包包含/);
  assert.match(box.textContent,/5,?916/);
  assert.equal(input.max,'2');
  const open=box.querySelector('[data-bag-use-pack]');
  input.value='3';open.click();
  assert.equal(calls.length,0);
  input.value='2';input.dispatchEvent(new w.Event('input',{bubbles:true}));
  open.click();open.click();
  assert.deepEqual(calls,[['use_breakthrough_pack',{item_id:id,count:2}]]);
  pending.shift()(null);await new Promise(r=>setImmediate(r));
});
