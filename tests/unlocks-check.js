const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const levels = Object.fromEntries([...read('backend/model/gacha_unlocks.go').matchAll(/"([\w-]+)": (\d+)/g)].map(([,name,value]) => [name,+value]));
function fixture(t) {
  const dom = new JSDOM(read('index.html'),{url:'https://game.test/',runScripts:'outside-only',pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const w = dom.window;
  w.Store={ready:()=>true,profile:{feature_levels:levels},sessionEpoch:1};
  w.SAVE={captain:{level:1}};
  w.battleRunning=false;
  w.toast=()=>{};
  w.eval(read('frontend/js/core/harbor-access.js'));
  w.HarborAccess.sync();
  return w;
}
test('a single active event is visible without a toggle and account changes close the drawer', async t=>{
  const w=fixture(t), doc=w.document;
  const shelf=doc.getElementById('event-shelf'), drawer=doc.getElementById('event-drawer');
  const toggle=doc.getElementById('event-toggle'), seven=drawer.querySelector('[data-nav="page-seven-day"]');
  assert.ok(shelf.classList.contains('no-events'));
  w.SAVE.captain.level=2;
  w.HarborAccess.sync();
  seven.hidden=false;
  w.HarborAccess.groups();
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(!shelf.classList.contains('no-events') && shelf.classList.contains('single-row'));
  assert.equal(drawer.hidden,false);
  w.SAVE.captain.level=30;
  w.HarborAccess.sync();
  assert.equal(drawer.hidden,true);
  assert.ok(!toggle.hasAttribute('data-unavailable'));
  drawer.hidden=false;
  w.HarborAccess.groups();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(toggle.getAttribute('aria-expanded'),'true');
  w.Store.sessionEpoch++;
  w.SAVE.captain.level=1;
  w.HarborAccess.sync();
  assert.ok(shelf.classList.contains('no-events') && drawer.hidden);
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
});
test('Whale Market entrances unlock at captain level 90', async t=>{
  const w=fixture(t), doc=w.document, access=w.HarborAccess;
  const home=doc.querySelector('#event-shelf [data-nav=page-whale]');
  const directory=doc.querySelector('#game-directory [data-nav=page-whale]');
  const caravan=doc.createElement('button');
  caravan.dataset.resourceNav='whale';

  w.SAVE.captain.level=89;
  access.sync();
  doc.getElementById('app').append(caravan);
  access.apply(caravan);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(access.pageOpen('page-whale'),false);
  for (const entry of [home,directory,caravan]) assert.ok(entry.hasAttribute('data-unavailable'));

  w.SAVE.captain.level=90;
  access.sync();
  assert.equal(access.pageOpen('page-whale'),true);
  for (const entry of [home,directory,caravan]) assert.ok(!entry.hasAttribute('data-unavailable'));
});
test('choice chest options follow the captain level without losing the underlying choices',t=>{
  const w=fixture(t);
  w.Store.profile.items=JSON.parse(read('backend/model/catalogs/gacha_items.json'));
  w.eval(read('frontend/js/shared/choice-chests.js'));
  const choices=id=>w.choiceChestSpec(id)?.choices || [];
  w.SAVE.captain.level=22;
  assert.ok(choices('cultivation_choice_chest').includes('mat_r'));
  assert.ok(!choices('cultivation_choice_chest').includes('sigil_dust'));
  assert.equal(choices('red_tri_choice').length,0);
  for (const [level,count] of [[75,1],[85,2],[95,3]]) {
    w.SAVE.captain.level=level;
    assert.equal(choices('red_tri_choice').length,count);
  }
  assert.ok(choices('cultivation_choice_chest').includes('sigil_dust'));
});
test('seven-day objectives, supplies and materials use the same unlocks',t=>{
  const w=fixture(t), original=JSON.parse(read('backend/model/catalogs/gacha_seven_day.json'));
  w.Store.profile.seven_day=original;
  w.eval(read('frontend/js/features/activities/seven-day.js'));
  const at=level=>{w.SAVE.captain.level=level;return w.sevenDayCatalog().days;};
  const day=(level,n)=>at(level).find(d=>d.day===n);
  const tasks=d=>d.steps.map(s=>[s.name,s.desc,s.label,s.alt_label].join(' ')).join(' ');
  assert.equal(at(1).length,0);
  assert.equal(at(2).length,1);
  assert.doesNotMatch(tasks(day(2,1)),/突破|升星/);
  assert.ok(!day(2,1).supplies.some(s=>s.id==='d1_sup2'));
  assert.equal(at(7).map(d=>d.day).join(','),'1,3');
  assert.doesNotMatch(tasks(day(7,3)),/努力|潜能/);
  assert.equal(day(7,3).focus_track.hidden,true);
  assert.doesNotMatch(tasks(day(12,2)),/升星|觉醒|铭刻/);
  assert.match(tasks(day(22,1)),/升星/);
  assert.doesNotMatch(tasks(day(42,7)),/灵印|觉醒|铭纹/);
  assert.equal(w.HarborAccess.materialOpen('sigil_dust'),false);
  assert.match(tasks(day(57,7)),/灵印/);
  assert.equal(w.HarborAccess.materialOpen('sigil_dust'),true);
  assert.equal(w.HarborAccess.materialOpen('gold'),true);
  assert.equal(day(74,6),undefined);
  assert.doesNotMatch(tasks(day(75,6)),/重铸/);
  assert.equal(at(105).length,7);
  for (const d of at(105)) assert.equal(d.steps.length,12);
  assert.deepEqual(original,JSON.parse(read('backend/model/catalogs/gacha_seven_day.json')));
});
test('server thresholds also govern dynamic navigation, nested tools and account changes', async t=>{
  const w=fixture(t), access=w.HarborAccess, doc=w.document;
  const locked=selector=>doc.querySelector(selector).hasAttribute('data-unavailable');
  const nav=key=>locked('[data-nav="page-'+key+'"]');
  assert.ok(nav('cultivation') && nav('gacha') && nav('bag'));
  assert.ok(!nav('squad') && !nav('home'));
  const box=doc.createElement('section');
  box.innerHTML='<button data-workshop-tab="sigil"></button><button data-feature="sigilRefine"></button><button data-bag-group="chips"></button>';
  doc.getElementById('app').append(box);
  access.apply(box);
  await new Promise(resolve=>setImmediate(resolve));
  for(const level of [1,2,3,12,19,20,29,30,56,57,61,62,74,75,84,85,94,95,104,105,1]) {
    w.SAVE.captain.level=level;access.sync();
    for(const [key,min] of Object.entries(levels)) assert.equal(access.feature(key),level>=min,key);
    assert.equal(nav('cultivation'),level<2);
    assert.equal(nav('fleet'),level<20);
    assert.equal(nav('worldboss'),level<30);
    assert.equal(locked('[data-workshop-tab=sigil]'),level<57);
    assert.equal(locked('[data-feature=sigilRefine]'),level<62);
    assert.equal(locked('[data-bag-group=chips]'),level<85);
  }
});
test('onboarding captures unrelated pointer and key events until the first run is issued',t=>{
  const w=fixture(t), doc=w.document;
  assert.equal(w.HarborAccess.pending(),false);
  w.SAVE.first_voyage=true;
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.HarborAccess.start();
  const target=doc.querySelector('[data-guided]');
  assert.ok(target.matches('[data-home-campaign]'));
  const unrelated=doc.querySelector('#directory-toggle');
  const event=(type,key)=>new w.KeyboardEvent(type,{key,bubbles:true,cancelable:true});
  assert.equal(unrelated.dispatchEvent(event('click')),false);
  assert.equal(target.dispatchEvent(event('keydown','Escape')),false);
  assert.equal(target.dispatchEvent(event('keydown','Enter')),true);
  w.SAVE.first_voyage=false;
  w.HarborAccess.sync();
  assert.equal(doc.querySelector('#voyage-tutorial'),null);
  assert.equal(unrelated.dispatchEvent(event('click')),true);
});

function guideFixture(t, {level = 1, storage = {}} = {}) {
  const w = fixture(t), doc = w.document;
  for (const [key,value] of Object.entries(storage)) w.localStorage.setItem(key,value);
  w.Store.authUserId = 17;
  w.SAVE.captain.level = level;
  w.SAVE.mailbox = {messages:[]};
  w.requireGame = () => w.Store.ready();
  w.esc = value => String(value);
  w.MATS = {};
  let tab = 'upgrade';
  w.currentWorkshop = () => ({id:'test',tab});
  w.openWorkshop = (_, next) => { tab = next; };
  w.toggleGameDirectory = () => { doc.getElementById('game-directory').hidden = false; };
  w.canReceiveGameResources = () => true;
  w.renderTopbar = () => w.HarborAccess.sync();
  w.closeModal = () => doc.getElementById('modal-mask').classList.add('hidden');
  w.nav = page => {
    if (!w.HarborAccess.pageOpen(page)) return;
    doc.body.dataset.page = page;
    doc.querySelectorAll('.page').forEach(el => el.classList.toggle('active', el.id === page));
    if (page === 'page-mail') w.renderHarborMail();
    w.renderTopbar();
  };
  let pool;
  w.selectDrawPool = value => { pool = value; };
  w.drawPoolState = () => ({id:pool});
  w.eval(read('frontend/js/features/harbor/mail.js'));
  w.eval(read('frontend/js/core/unlock-guide.js'));
  doc.getElementById('app').classList.remove('hidden');
  w.nav('page-home');
  const guide = () => doc.querySelector('#unlock-guide:not([hidden])');
  const tick = async () => {
    await Promise.resolve(); // Flush the DOM observer before waiting for its frame.
    await new Promise(resolve => w.requestAnimationFrame(resolve));
  };
  const levelUp = value => { w.SAVE.captain.level = value; w.renderTopbar(); };
  return {w, doc, tick, guide, levelUp};
}

function addEarlyVoyage({w, doc}) {
  const stages = JSON.parse(read('backend/model/catalogs/gacha_catalog.json')).STAGES.slice(0,3);
  w.Store.profile.voyage = {
    chapters:[{routes:{story:stages.map(point => point.id)}}],
    stages:Object.fromEntries(stages.map(point => [point.id,point]))
  };
  w.SAVE.cleared = {};
  w.voyageGate = point => point.unlockStage && !w.SAVE.cleared[point.unlockStage] ? '前置关卡未完成' : '';
  w.voyageRemaining = point => point.daily_limit ?? null;
  w.openVoyage = (port, id) => {
    if (port === 'resources') { w.voyageSession = () => ({port}); return w.nav('page-stage'); }
    assert.equal(port, 'story');
    w.nav('page-stage');
    doc.getElementById('modal-box').innerHTML = '<section data-voy-detail="' + id + '"><button data-voy-start="' + id + '">挑战</button></section>';
    doc.getElementById('modal-mask').classList.remove('hidden');
  };
  return stages;
}

test('gift, draw, deployment, training, second fight and sweep require confirmed progress', async t => {
  const game = guideFixture(t), {w,doc,tick,guide,levelUp} = game;
  const [first, next, later] = addEarlyVoyage(game);
  first.sweep_enabled = next.sweep_enabled = true;
  const gift = {id:'welcome:v1',title:'启航赠礼',body:'欢迎',sender:'星霜港',created_at:10,resources:{permits:50}};
  Object.assign(w.SAVE,{first_voyage:true,stamina:120,stars:{},totalPull:0,mailbox:{messages:[gift]},
    girls:{old:{star:1,level:1}},squad:['old']});
  const control = async expected => {
    await tick();
    assert.equal(guide()?.dataset.step,expected);
    const target = doc.querySelector('[data-guided]');
    assert.ok(target);
    return target;
  };
  w.renderTopbar();
  await tick();
  assert.equal(guide(),null);
  w.SAVE.first_voyage = false;
  w.SAVE.cleared[first.id] = true;
  w.SAVE.stars[first.id] = 3;
  w.nav('page-battle');
  await tick();
  assert.equal(guide(),null);
  assert.equal(w.UnlockGuide.battleReturn(first.id),'page-home');
  w.nav('page-stage');
  (await control('gift')).click();
  assert.equal(doc.body.dataset.page,'page-home');
  (await control('gift')).click();
  const claim=await control('gift');
  assert.equal(claim.dataset.mailClaim,gift.id);
  w.Store.mutate = async () => {
    gift.claimed=true;
    levelUp(3);
    return {drops:['招募券 ×50']};
  };
  claim.click();
  (await control('draw')).click();
  assert.equal((await control('draw')).id,'btn-gacha-10');
  w.GIRLS_BY_ID = new Map([['new',{name:'新伙伴'}],['other',{name:'候补'}]]);
  w.SAVE.totalPull=10;
  w.SAVE.girls.other={star:1,level:1};
  w.SAVE.girls.new={star:1,level:1};
  w.SAVE.girls.unrelated={star:1,level:1};
  w.SAVE.card_power={old:{total:9999},new:{total:50},other:{total:10},unrelated:{total:500}};
  w.UnlockGuide.onReceipt({action:'gacha'},{results:[
    {girl_id:'old',is_new:false},{girl_id:'other',is_new:true},{girl_id:'new',is_new:true}
  ]});
  doc.getElementById('owned-list').innerHTML='<div class="card" data-id="new"><button class="quick-toggle"></button></div>';
  w.renderTopbar();
  (await control('deploy')).click();
  assert.ok((await control('deploy')).matches('[data-id="new"] .quick-toggle'));
  w.computeHeroUpgradePlan=()=>({level:3});
  w.SAVE.squad.push('new');
  w.renderTopbar();
  const nav=w.nav;
  w.nav=(page,id)=>{
    if(page==='page-cultivation'){
      assert.equal(id,'new');
      w.currentWorkshop=()=>({id,tab:'upgrade'});
      doc.getElementById(page).innerHTML='<section data-upgrade-sheet="new"><button data-upgrade-max></button></section>';
    }
    nav(page);
  };
  (await control('train')).click();
  assert.ok((await control('train')).hasAttribute('data-upgrade-max'));
  w.SAVE.girls.other.level=3;
  w.renderTopbar();
  await control('train');
  w.SAVE.girls.new.level=3;
  w.renderTopbar();
  (await control('challenge')).click();
  assert.equal((await control('challenge')).dataset.voyStart,next.id);
  w.closeModal();
  w.nav('page-battle');
  w.SAVE.cleared[next.id]=true;
  w.SAVE.stars[next.id]=2;
  w.UnlockGuide.settled(next.id);
  w.nav('page-stage');
  (await control('sweep')).click();
  const detail=doc.querySelector('[data-voy-detail]');
  assert.equal(detail.dataset.voyDetail,first.id,'falls back to the first three-star stage');
  detail.innerHTML='<button data-voy-toggle></button><section class="voy-sweep" hidden data-sweep-count="3"><button data-voy-sweep="1"></button><button data-sweep-confirm></button></section>';
  assert.ok((await control('sweep')).hasAttribute('data-voy-toggle'));
  detail.querySelector('section').hidden=false;
  assert.equal((await control('sweep')).dataset.voySweep,'1');
  detail.querySelector('section').dataset.sweepCount='1';
  assert.ok((await control('sweep')).hasAttribute('data-sweep-confirm'));
  w.UnlockGuide.onReceipt({action:'voyage_sweep',item_id:later.id},{});
  await control('sweep');
  w.UnlockGuide.onReceipt({action:'voyage_sweep',item_id:first.id},{});
  w.closeModal();
  w.SAVE.cleared[later.id]=true;
  w.renderTopbar();
  await tick();
  assert.equal(guide(),null);
  assert.equal(w.UnlockGuide.isObserving(),false);
  levelUp(4);
  await tick();
  assert.equal(guide().dataset.unlockFeature,'shop');
});

test('a returning player with several clears is never sent to another story stage', async t=>{
  const game=guideFixture(t,{level:3}),{w,tick,guide}=game;
  const [first,second]=addEarlyVoyage(game);
  Object.assign(w.SAVE,{stamina:120,cleared:{[first.id]:true,[second.id]:true},totalPull:10});
  w.nav('page-stage');
  await tick();
  assert.equal(guide(),null);
  assert.equal(w.UnlockGuide.isObserving(),false);
});

test('early unlocks use the first voyage spotlight, including on a real navigation control', async t => {
  const game = guideFixture(t), {w, doc, tick, guide, levelUp} = game;
  const [first] = addEarlyVoyage(game);
  w.SAVE.cleared[first.id] = true;
  const cultivation = doc.querySelector('#navbar [data-nav=page-cultivation]');
  cultivation.getBoundingClientRect = () => ({width:80, height:40, top:200, bottom:240, left:100});
  levelUp(2);
  const finish = async expected => {
    await tick();
    const panel = guide();
    assert.equal(panel.dataset.unlockFeature, expected);
    assert.ok(panel.classList.contains('is-forced'));
    const skip=panel.querySelector('[data-unlock-skip]');
    assert.ok(skip.disabled && skip.hidden);
    skip.click();
    const control = doc.querySelector('[data-guided]');
    if (expected === 'upgrade') assert.equal(control, cultivation);
    assert.ok(control);
    control.click();
  };
  for (const key of ['upgrade','archive','bag','seven-day']) await finish(key);
  await tick();
  assert.equal(guide(),null);
  assert.equal(doc.querySelector('[data-guided]'),null);
  levelUp(3);
  await finish('gacha');
  await finish('codex');
  levelUp(4);
  await finish('shop');
  await finish('resources');
  await tick();
  assert.equal(guide(),null);
});

test('level 19 intercepts unrelated events and level 20 allows skipping', async t => {
  const {w, doc, tick, guide, levelUp} = guideFixture(t,{level:18});
  const unrelated = doc.querySelector('#directory-toggle');
  const dispatch = (type,key) => unrelated.dispatchEvent(new w.KeyboardEvent(type,{key,bubbles:true,cancelable:true}));
  w.Store.profile.feature_levels = {...levels, shop:19};
  levelUp(19);
  await tick();
  assert.equal(guide().dataset.unlockFeature,'shop');
  assert.equal(dispatch('click'),false);
  assert.equal(dispatch('keydown','Escape'),false);
  assert.equal(dispatch('wheel'),false);
  doc.querySelector('[data-guided]').click();
  await tick();
  assert.equal(doc.body.dataset.page,'page-shop');
  assert.equal(guide(),null);
  assert.equal(dispatch('click'),true);
  assert.equal(w.UnlockGuide.isObserving(),false);

  w.Store.profile.feature_levels = levels;
  levelUp(20);
  await tick();
  // A newly unlocked feature after the cutoff always has an optional panel.
  assert.ok(!guide().classList.contains('is-forced'));
  assert.equal(doc.querySelector('[data-guided]'),null);
  assert.equal(dispatch('keydown','Escape'),true);
  const skip = guide().querySelector('[data-unlock-skip]');
  assert.ok(!skip.disabled && !skip.hidden);
  skip.click();
  await tick();
  assert.equal(guide(),null);
});

test('legacy and unavailable entries do not trap the player', async t => {
  const storage = {'starfrost:unlock-guide:v1:17':JSON.stringify({level:3,queue:['awakening','secondary','chips','archive']})};
  const {w,doc,tick,guide}=guideFixture(t,{level:3,storage});
  w.currentWorkshop=()=>null;
  await tick();
  assert.equal(guide().dataset.unlockFeature,'archive');
  doc.querySelector('[data-guided]').click();
  await tick();
  assert.equal(guide(),null);
  assert.equal(doc.querySelector('[data-guided]'),null);
  assert.deepEqual(JSON.parse(w.localStorage.getItem(Object.keys(storage)[0])).queue,['archive']);
});

test('each server level unlock gets one guide in order, after the battle result closes', async t => {
  const {w, doc, tick, guide, levelUp} = guideFixture(t);
  w.battleRunning = true;
  w.nav('page-battle');
  levelUp(Math.max(...Object.values(levels)));
  await tick();
  assert.equal(guide(), null);
  w.battleRunning = false;
  w.nav('page-home');
  doc.getElementById('modal-mask').classList.remove('hidden');
  await tick();
  assert.equal(guide(), null);
  w.closeModal();
  await tick();

  const seen = [];
  while (guide() && seen.length <= Object.keys(levels).length) {
    seen.push(guide().dataset.unlockFeature);
    guide().querySelector('[data-unlock-skip]').click();
    await tick();
  }
  assert.deepEqual(new Set(seen), new Set(Object.keys(levels)));
  assert.equal(seen.length, Object.keys(levels).length);
  assert.deepEqual(seen.map(key => levels[key]), seen.map(key => levels[key]).sort((a,b) => a-b));
  levelUp(Math.max(...Object.values(levels)));
  await tick();
  assert.equal(guide(), null);
});

test('summon guides the real mail selection and waits for the welcome claim to succeed', async t => {
  const {w, doc, tick, guide, levelUp} = guideFixture(t, {level:2});
  const welcome = {id:'welcome:v1',title:'启航赠礼',body:'欢迎',sender:'星霜港',created_at:10,resources:{permits:50}};
  w.SAVE.mailbox.messages.push(welcome, {...welcome,id:'other',title:'另一封邮件'});
  const calls = [];
  let accept = false;
  w.Store.mutate = async (action, fields) => {
    calls.push([action,fields.item_id]);
    if (!accept) return null;
    welcome.claimed = true;
    return {drops:['招募券 ×50']};
  };

  levelUp(3);
  await tick();
  assert.equal(guide().dataset.step,'mail');
  guide().querySelector('[data-unlock-open]').click();
  await tick();
  assert.equal(doc.body.dataset.page,'page-mail');
  assert.equal(guide().dataset.step,'claim');
  assert.equal(doc.querySelector('[data-unlock-target]').dataset.mailClaim,welcome.id);
  assert.deepEqual(calls,[]);

  doc.querySelector('[data-unlock-target]').click();
  await tick();
  assert.equal(guide().dataset.step,'claim');
  assert.equal(doc.querySelector('[data-unlock-target]').disabled,false);
  accept = true;
  doc.querySelector('[data-unlock-target]').click();
  await tick();
  assert.deepEqual(calls, [['mail_claim',welcome.id],['mail_claim',welcome.id]]);
  assert.equal(guide().dataset.step,'open');
  assert.equal(doc.querySelector('[data-unlock-target]'),null);
  guide().querySelector('[data-unlock-open]').click();
  await tick();
  assert.equal(doc.body.dataset.page,'page-gacha');
  assert.equal(w.drawPoolState().id,'heroes');
  assert.equal(calls.length,2);
  assert.equal(guide().dataset.unlockFeature,'codex');
});

test('refresh restores unfinished guidance, with no repeat or carryover into another account', async t => {
  const first = guideFixture(t, {level:2});
  first.levelUp(3);
  await first.tick();
  assert.equal(first.guide().dataset.step,'open'); // No welcome mail in this older save.
  first.guide().querySelector('[data-unlock-open]').click();
  await first.tick();
  assert.equal(first.guide().dataset.unlockFeature,'codex');

  const {w, doc, tick, guide, levelUp} = guideFixture(t, {level:3,storage:{...first.w.localStorage}});
  await tick();
  assert.equal(guide().dataset.unlockFeature,'codex');
  guide().querySelector('[data-unlock-open]').click();
  await tick();
  assert.equal(doc.body.dataset.page,'page-codex');
  assert.equal(guide(),null);

  levelUp(4);
  await tick();
  assert.equal(guide().dataset.unlockFeature,'shop');
  w.UnlockGuide.stop();
  w.Store.authUserId++;
  w.Store.sessionEpoch++;
  levelUp(levels.talent-1);
  await tick();
  assert.equal(guide(),null);
  levelUp(levels.talent);
  await tick();
  assert.equal(guide().dataset.unlockFeature,'talent');
});

test('equipment awakens at captain 60 and engraves at 70 while other inventory levels stay unchanged',t=>{
  const w=fixture(t), access=w.HarborAccess;
  const steps=['upgrade','skills','weapon','training','overview','gearStar','bonds','effort','carry','talent','sigil','sigilRefine','curios','curioReforge','chips','chipProtocol','gems','individual','potential'];
  steps.slice(1).forEach((key,i)=>assert.ok(levels[key]-levels[steps[i]]>=5,key));
  assert.deepEqual([levels.weaponAwake,levels.rune],[60,70]);
  assert.deepEqual([levels.curios,levels.chips,levels.gems],[75,85,95]);
  for(const [action,feature] of Object.entries({skill_buy:'skills',gear_auto_all:'weapon',card_breakthrough:'training',star:'overview',gear_star:'gearStar',effort_promote:'effort',carry_equip:'carry',weapon_awaken:'weaponAwake',talent:'talent',sigil_equip:'sigil',sigil_refine:'sigilRefine',weapon_engrave:'rune',rune_craft:'rune',rune_rank:'rune',rune_feed:'rune',curio_draw:'curios',curio_choose:'curioReforge',chip4_draw:'chips',chip4_protocol:'chipProtocol',gem2_feed:'gems',iv_roll:'individual',potential_upgrade:'potential'})){
    w.SAVE.captain.level=levels[feature]-1;
    assert.equal(access.actionOpen(action),false,action);
    w.SAVE.captain.level++;
    assert.equal(access.actionOpen(action),true,action);
  }
  w.SAVE.captain.level=150;
  for(const action of ['awakening','awakening_branch','trial_diagnosis','awakening_preview','secondary_train','secondary_branch','secondary_select']) assert.equal(access.actionOpen(action),false);
  assert.equal(access.stageOpen('trial_c01_1'),false);
  assert.equal(access.stageOpen('dual_trial'),true);
});

test('voyage groups, sweep, tickets and daily tasks use the same visible options without changing saved data',t=>{
  const w=fixture(t),access=w.HarborAccess;
  w.Store.serverNow=()=>Date.UTC(2027,0,1);
  w.SAVE.daily={date:'2027-01-01',captain_log:{supplies:{},claimed:{},progress:{}}};
  const profile=w.Store.profile;
  profile.captain_rules=JSON.parse(read('backend/model/catalogs/gacha_captain.json'));
  const groups=JSON.parse(read('backend/model/catalogs/gacha_daily_dungeons.json')).resources.map(({id})=>({id,kind:'resources',stages:[id,id+'_lv90']}));
  groups.push({id:'fire',kind:'rift',stages:['fire']});
  profile.voyage={daily_groups:groups,stages:{fire:{kind:'rift'}}};
  w.eval(read('frontend/js/features/voyage/voyage.js'));
  w.eval(read('frontend/js/features/harbor/captain.js'));
  const before=JSON.stringify(profile);
  const at=level=>{w.SAVE.captain.level=level;return w.captainJournal().rules.tasks;};
  const task=(level,id)=>at(level).find(t=>t.id===id);
  const groupIds=level=>{at(level);return Array.from(w.voyageDailyGroups(),g=>g.id);};
  assert.deepEqual(groupIds(4),['res_manifest','res_caravan']);
  assert.ok(!groupIds(11).includes('res_forge') && groupIds(12).includes('res_forge'));
  assert.ok(!groupIds(16).includes('res_ink') && groupIds(17).includes('res_ink'));
  assert.ok(!groupIds(56).includes('fire') && groupIds(57).includes('fire'));
  assert.ok(!groupIds(84).includes('res_salvage'));
  for(const action of ['voyage_attempt_buy','voyage_sweep']) assert.equal(access.actionOpen(action,{item_id:'res_salvage_lv90'}),false);
  assert.ok(groupIds(85).includes('res_salvage'));
  assert.equal(access.actionOpen('convert_tickets',{item_id:'chip_ticket'}),true);
  assert.equal(access.actionOpen('convert_tickets',{item_id:'gem_ticket'}),false);
  assert.equal(task(6,'skill'),undefined);
  assert.ok(task(7,'skill') && !task(11,'equipment') && task(12,'equipment'));
  assert.doesNotMatch(task(12,'mentor').goal,/突破|升星|觉醒|潜能/);
  assert.equal(task(84,'artifact'),undefined);
  assert.doesNotMatch(task(85,'artifact').goal,/宝石/);
  const visits=[];
  w.nav=page=>visits.push(page);
  w.selectDrawPool=pool=>visits.push(pool);
  w.captainNavigateTask('artifact',w.captainJournal());
  assert.deepEqual(visits,['page-gacha','chips']);
  assert.match(task(95,'artifact').goal,/宝石/);
  assert.equal(JSON.stringify(profile),before);
});
