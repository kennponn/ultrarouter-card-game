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
  w.SAVE.captain.level=12;
  assert.ok(choices('cultivation_choice_chest').includes('mat_r'));
  assert.ok(!choices('cultivation_choice_chest').includes('sigil_dust'));
  assert.equal(choices('red_tri_choice').length,0);
  for (const [level,count] of [[38,1],[50,2],[62,3]]) {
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
  assert.equal(at(5).map(d=>d.day).join(','),'1,3');
  assert.doesNotMatch(tasks(day(5,3)),/努力|潜能/);
  assert.equal(day(5,3).focus_track.hidden,true);
  assert.doesNotMatch(tasks(day(8,2)),/升星|觉醒|铭刻/);
  assert.match(tasks(day(12,1)),/升星/);
  assert.doesNotMatch(tasks(day(34,7)),/灵印|觉醒|铭纹/);
  assert.equal(w.HarborAccess.materialOpen('sigil_dust'),false);
  assert.match(tasks(day(48,7)),/灵印/);
  assert.equal(w.HarborAccess.materialOpen('sigil_dust'),true);
  assert.equal(w.HarborAccess.materialOpen('gold'),true);
  assert.equal(day(61,6),undefined);
  assert.doesNotMatch(tasks(day(62,6)),/重铸/);
  assert.equal(at(72).length,7);
  for (const d of at(72)) assert.equal(d.steps.length,12);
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
  for(const level of [1,2,3,12,19,20,29,30,47,48,50,52,61,62,71,72,1]) {
    w.SAVE.captain.level=level;access.sync();
    for(const [key,min] of Object.entries(levels)) assert.equal(access.feature(key),level>=min,key);
    assert.equal(nav('cultivation'),level<2);
    assert.equal(nav('fleet'),level<20);
    assert.equal(nav('worldboss'),level<30);
    assert.equal(locked('[data-workshop-tab=sigil]'),level<48);
    assert.equal(locked('[data-feature=sigilRefine]'),level<52);
    assert.equal(locked('[data-bag-group=chips]'),level<50);
  }
});
test('onboarding captures unrelated pointer and key events until the first run is issued',t=>{
  const w=fixture(t), doc=w.document;
  assert.equal(w.HarborAccess.pending(),false);
  w.SAVE.first_voyage=true;
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.HarborAccess.start();
  const target=doc.querySelector('[data-guided]');
  assert.equal(target.dataset.nav,'page-squad');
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
    assert.equal(port, 'story');
    w.nav('page-stage');
    doc.getElementById('modal-box').innerHTML = '<section data-voy-detail="' + id + '"><button data-voy-start="' + id + '">挑战</button></section>';
    doc.getElementById('modal-mask').classList.remove('hidden');
  };
  return stages;
}

test('returning after the first clear continues the main story before any level unlock', async t => {
  const game = guideFixture(t), {w, doc, tick, guide} = game;
  const [first, next, later] = addEarlyVoyage(game);
  w.SAVE.first_voyage = true;
  w.renderTopbar();
  await tick();
  assert.equal(guide(),null);

  // First voyage spends stamina on start and still leaves the captain at level 1.
  w.SAVE.first_voyage = false;
  w.SAVE.captain.xp = first.cost;
  w.Store.activeRun = {stage:first.id};
  w.battleRunning = true;
  w.nav('page-battle');
  await tick();
  assert.equal(guide(),null);
  w.SAVE.cleared[first.id] = true;
  w.Store.activeRun = null;
  w.battleRunning = false;
  doc.getElementById('modal-mask').classList.remove('hidden');
  w.renderTopbar();
  await tick();
  assert.equal(guide(),null);
  w.closeModal();
  w.nav('page-stage');
  await tick();
  assert.equal(guide().dataset.unlockFeature, 'voyage');
  assert.ok(guide().textContent.includes(next.name));
  assert.match(guide().textContent, /2 级后开放「伙伴升级」/);

  guide().querySelector('[data-unlock-open]').click();
  await tick();
  const launch = doc.querySelector('[data-unlock-target]');
  assert.equal(launch.dataset.voyStart, next.id);
  launch.disabled = true;
  await tick();
  assert.match(guide().textContent, /出战条件/);

  w.closeModal();
  w.SAVE.cleared[next.id] = true;
  w.SAVE.captain.xp += next.cost;
  w.renderTopbar();
  await tick();
  assert.ok(guide().textContent.includes(later.name));
});

test('early guidance alternates level features and story, resuming at the next level after skipping', async t => {
  const game = guideFixture(t), {w, tick, guide, levelUp} = game;
  const [first] = addEarlyVoyage(game);
  w.SAVE.cleared[first.id] = true;
  levelUp(2);
  const finish = async expected => {
    await tick();
    assert.equal(guide().dataset.unlockFeature, expected);
    guide().querySelector('[data-unlock-skip]').click();
  };
  for (const key of ['upgrade','archive','bag','seven-day']) await finish(key);
  await tick();
  assert.match(guide().textContent, /3 级后开放「伙伴召唤」/);
  await finish('voyage');
  w.renderTopbar();
  await tick();
  assert.equal(guide(),null);

  levelUp(3);
  await finish('gacha');
  await finish('codex');
  await tick();
  assert.match(guide().textContent, /4 级后开放「补给商店」/);

  levelUp(4);
  await finish('shop');
  await finish('resources');
  await tick();
  assert.match(guide().textContent, /5 级后开放「技能加点」/);

  levelUp(5);
  await finish('skills');
  await tick();
  assert.equal(guide(),null);
  levelUp(6);
  await finish('multi');
});

test('each server level unlock gets one guide in order, after the battle result closes', async t => {
  const {w, doc, tick, guide, levelUp} = guideFixture(t);
  w.battleRunning = true;
  w.nav('page-battle');
  levelUp(90);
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
  levelUp(90);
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
  first.guide().querySelector('[data-unlock-skip]').click();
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
  levelUp(45);
  await tick();
  assert.equal(guide(),null);
  levelUp(46);
  await tick();
  assert.equal(guide().dataset.unlockFeature,'talent');
});
