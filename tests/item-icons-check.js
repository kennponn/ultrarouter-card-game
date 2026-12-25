const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const {scriptPath}=require('./helpers/game-source.cjs');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const catalog=name=>JSON.parse(read(`backend/model/catalogs/gacha_${name}.json`));
async function fixture(t){
  const dom=new JSDOM(read('index.html'),{url:'https://game.test/gacha/',runScripts:'outside-only',pretendToBeVisual:true});t.after(()=>dom.window.close());
  const errors=[];dom.window.addEventListener('error',event=>errors.push(event.error));
  const scripts=['config','store','data','ui','item-icon-data','item-icons','reward-chests','progression','gems','chips-v4','curios','atelier','training','experience','workshop','carry','reform','market-view','market','mail'];
  dom.window.eval(scripts.map(name=>read(scriptPath(name))).join('\n;\n')+`
    function requireGame(){return true;}
    window.iconsTest={Store,itemInfo,itemIcon,itemToken,itemRewards,enhanceItemUI,showItemTooltip,hideItemTooltip,trainingFrame,atelierMaterialShelf,workshopBagBody,renderItemTopbar,gemTemplate,gemKey,chipTemplate,chipKey,curioKey,paintShop,harborMailAttachments,confirmShopItem,setup(s){SAVE=s;},setTab(t){workshopBag.tab=t;},setMarket(t){marketTab=t;}};`);
  const api=dom.window.iconsTest;
  const profile=Object.fromEntries(['items','cultivation','equipment','training','artifact_grades','gems','chips_v4','curios','carry','market'].map(k=>[k,catalog(k)]));
  api.Store.profile=profile;api.Store.serverNow=()=>Date.UTC(2026,11,6,4);api.Store.sessionEpoch=1;api.Store.ready=()=>true;
  const state={girls:{c01:{star:6,level:60,training:{grade:0,plus:1},gems:[],chips:[]}},squad:['c01'],mats:{},gold:100000,token:100000,stamina:20,staminaMax:100,daily:{shopBought:{},artifact_free:{}},market:{bought:{},slot:1,token_slot:1,next:Date.UTC(2026,11,7),token_next:Date.UTC(2026,11,7)},gem_inventory:{},chip_inventory:{},curio_inventory:{},carry_inventory:{}};
  api.setup(state);await new Promise(resolve=>setImmediate(resolve));
  return {dom,doc:dom.window.document,api,profile,state,errors,flush:()=>new Promise(resolve=>setImmediate(resolve))};
}
test('equipment material boxes use their own icon in rewards and inventory',async t=>{
  const f=await fixture(t),id='gear_material_box',manifest=JSON.parse(read('assets/ui/items/manifest.json'));
  const asset=manifest.sprites[id].path;
  assert.equal(f.api.itemInfo(id).sprite,id);
  assert.equal(asset,'assets/gen/gear_material_box.png');
  assert.ok(fs.existsSync(path.join(__dirname,'..',asset)));
  for(const markup of [f.api.itemIcon(id),f.api.itemRewards({[id]:20})]){
    const node=f.doc.createElement('div');node.innerHTML=markup;
    assert.equal(node.querySelector('img.item-symbol').getAttribute('src'),asset);
  }
  assert.equal(f.errors.length,0);
});
test('all static items resolve to generated assets and every card/artifact quality has a frame',async t=>{
  const f=await fixture(t),manifest=JSON.parse(read('assets/ui/items/manifest.json'));
  assert.equal(manifest.source_count,Object.keys(f.profile.items.items).length);
  for(const id of Object.keys(f.profile.items.items)){
    const info=f.api.itemInfo(id);assert.ok(manifest.sprites[info.sprite],id);
    const sheet=manifest.sprites[info.sprite].sheet;
    const asset=manifest.sprites[info.sprite].path || (sheet==='choice-chests'?'assets/gen/choice-chests-atlas.webp':`assets/ui/items/${sheet==='expansion'?'expansion-icons.webp':info.sprite+'.webp'}`);
    assert.ok(fs.existsSync(path.join(__dirname,'..',asset)),id);
    assert.ok(fs.existsSync(path.join(__dirname,'../assets/ui/items',`frame-${info.quality}.webp`)),id);
    const node=f.doc.createElement('div');node.innerHTML=f.api.itemIcon(id);
    if(node.querySelector('img'))assert.equal(node.querySelector('img').getAttribute('alt'),'');else assert.ok(node.querySelector('.item-expansion-symbol[aria-hidden],.item-choice-chest-symbol[aria-hidden]'));assert.ok(node.querySelector('[aria-label]'));
  }
  for(const q of [...f.profile.training.grades,...f.profile.chips_v4.qualities,...f.profile.gems.qualities,...f.profile.curios.qualities])assert.ok(Object.hasOwn(manifest.frames,q.id),q.id);
  assert.equal(f.errors.length,0);
});
test('material shelves show the use in a compact, escaped tooltip',async t=>{
  const f=await fixture(t);f.state.mats.forge_ore=123;
  const body=f.doc.querySelector('#bag-body');body.innerHTML=f.api.atelierMaterialShelf('workshop');f.api.enhanceItemUI(body);await f.flush();
  const tile=body.querySelector('[data-bag-material="forge_ore"]');
  assert.equal(tile.dataset.itemCompact,'true');assert.equal(tile.querySelector('.item-tile-count').textContent,'123');
  assert.ok(tile.querySelector('.at-item-notes.item-long-description'));
  tile.dispatchEvent(new f.dom.window.Event('pointerover',{bubbles:true}));
  const tip=f.doc.querySelector('#item-hover-details');assert.equal(tip.hidden,false);assert.match(tip.textContent,/星锻矿/);assert.ok(tip.textContent.includes(f.profile.items.items.forge_ore.use));
  f.doc.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(tip.hidden,true);
  tile.dataset.itemName='<img src=x onerror=alert(1)>';tile.dataset.itemDetail='<script>bad()</script>';f.api.showItemTooltip(tile);
  assert.equal(tip.querySelector('script,img'),null);assert.match(tip.textContent,/<script>bad/);
  tile.remove();f.api.enhanceItemUI(body);await f.flush();assert.equal(tip.hidden,true,'removed targets close their tooltip');
  assert.equal(f.errors.length,0);
});
test('dynamic gem/chip/curio icons retain actual level, quality and current effects',async t=>{
  const f=await fixture(t);
  const gem=f.api.gemTemplate('ruby','red');gem.level=150;gem.rank=30;const gemKey=f.api.gemKey(gem);
  const gemInfo=f.api.itemInfo(gemKey);assert.equal(gemInfo.quality,'red');assert.equal(gemInfo.level,150);assert.match(gemInfo.detail,/基础属性：/);
  const chip=f.api.chipTemplate('edge','red',4);chip.level=90;chip.rank=20;chip.program='edge_1';
  const chipInfo=f.api.itemInfo(f.api.chipKey(chip));assert.equal(chipInfo.sprite,'edge');assert.equal(chipInfo.position,4);assert.match(chipInfo.detail,/基础属性：攻击 \+\d+ · 生命 \+\d+/);
  assert.doesNotMatch(chipInfo.detail,/\batk\b|\bhp\b|未配置/);
  assert.equal(f.api.itemInfo('stamina_pack_120').detail,'增加 120 点体力。');
  for(const [id,template] of Object.entries(f.profile.curios.templates)){
    const key=f.api.curioKey({template:id,quality:'white',level:1,rank:1,xp:0,modules:[],candidates:[]});
    const info=f.api.itemInfo(key);assert.equal(info.sprite,'curio_'+id);assert.equal(info.name,template.name);assert.match(info.detail,/未激活/);
  }
  f.state.gem_inventory[gemKey]=2;f.api.setTab('gems');const bagBody=f.doc.querySelector('#bag-body');bagBody.innerHTML=f.api.workshopBagBody();f.api.enhanceItemUI(bagBody);await f.flush();
  const tile=[...f.doc.querySelectorAll('[data-bag-item]')].find(el=>el.dataset.bagItem===gemKey);assert.ok(tile);assert.equal(tile.dataset.itemCompact,'true');
  f.api.showItemTooltip(tile);assert.match(f.doc.querySelector('#item-hover-details').textContent,/150/);
  assert.equal(f.errors.length,0);
});
test('all ten breakthrough frames update in place, with independent star and awakening badges',async t=>{
  const f=await fixture(t),own=f.state.girls.c01;own.awakening=2;own.star=12;
  const slot=f.doc.createElement('div');slot.className='team-slot';f.doc.body.append(slot);
  for(const [n,grade] of f.profile.training.grades.entries()){
    own.training.grade=n;slot.innerHTML='<img alt="">';
    const template=f.doc.createElement('div');template.innerHTML=`<div ${f.api.trainingFrame(own)}></div>`;
    for(const attr of template.firstElementChild.attributes)slot.setAttribute(attr.name,attr.value);
    f.api.enhanceItemUI(slot);await f.flush();
    assert.equal(slot.querySelectorAll(':scope > .item-card-border').length,1);
    assert.ok(slot.style.getPropertyValue('--card-border-image').includes(`frame-${grade.id}.webp`));
    assert.equal(slot.querySelectorAll('.item-card-states img').length,2);
  }
  assert.equal(f.errors.length,0);
});
test('shop prices, mail quantities and actions survive compaction; focus and touch can inspect',async t=>{
  const f=await fixture(t);f.api.setMarket('token');f.api.paintShop();await f.flush();
  const shop=f.doc.querySelector('.shop-item');assert.equal(shop.dataset.itemCompact,'true');assert.ok(shop.querySelector('button[onclick]'));assert.ok(shop.querySelector('.item-tile-count'));
  const price=shop.querySelector('.sub .item-token');assert.ok(price);assert.match(price.getAttribute('aria-label'),/代币/);
  const mail=f.doc.createElement('div');mail.innerHTML=f.api.harborMailAttachments({resources:{gold:700,gem_ticket:2},captain_xp:9});f.doc.body.append(mail);await f.flush();
  assert.equal(mail.querySelectorAll('.item-token').length,3);assert.match(mail.textContent,/700/);
  let clicks=0;const button=f.doc.createElement('button');button.innerHTML=f.api.itemToken('gold',5);button.addEventListener('click',()=>clicks++);f.doc.body.append(button);await f.flush();
  button.focus();assert.equal(f.doc.querySelector('#item-hover-details').hidden,false);f.api.hideItemTooltip();
  const icon=button.querySelector('.item-icon'),touch=new f.dom.window.Event('pointerdown',{bubbles:true});Object.defineProperty(touch,'pointerType',{value:'touch'});
  icon.dispatchEvent(touch);icon.click();assert.equal(clicks,0);icon.dispatchEvent(touch);icon.click();assert.equal(clicks,1);
  assert.equal(f.errors.length,0);
});
test('same-name currencies retain their identity and strengthening keeps equipment stats visible',async t=>{
  const f=await fixture(t),root=f.doc.createElement('div');f.doc.body.append(root);
  root.innerHTML='<section class="hero-workshop" data-tab="gems"><div class="ws-actions">重铸 · 星屑 20</div></section><div class="mat-line">星屑 10</div>';
  f.api.enhanceItemUI(root);await f.flush();assert.equal(root.querySelector('.ws-actions .item-icon').dataset.itemId,'gem_dust');assert.equal(root.querySelector('.mat-line .item-icon').dataset.itemId,'mat_ssr');
  root.insertAdjacentHTML('beforeend',`<section class="at-gear-info" data-no-item-tooltip><div class="at-object-title">${f.api.itemIcon('gear_weapon',{quality:'red'})}<div><h4>剑</h4></div></div><dl class="at-readout"><dt>当前攻击</dt><dd>+456</dd></dl><button>强化 ${f.api.itemToken('forge_ore',3)}</button></section>`);
  f.api.enhanceItemUI(root);await f.flush();assert.equal(root.querySelector('.at-readout').classList.contains('item-long-description'),false);
  const button=root.querySelector('.at-gear-info button');
  button.querySelector('.item-icon').dispatchEvent(new f.dom.window.Event('pointerover',{bubbles:true}));
  button.focus();
  assert.equal(f.doc.querySelector('#item-hover-details:not([hidden])'),null);assert.equal(f.errors.length,0);
});
