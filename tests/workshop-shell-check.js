const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const {scriptPath} = require('./helpers/game-source.cjs');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

function fixture(t) {
  const dom = new JSDOM(read('index.html'), {runScripts:'outside-only', url:'https://game.test/'});
  t.after(() => dom.window.close());
  const w = dom.window, calls = [], pending = [], notices = [];
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  const state = {
    girls:{c01:{star:5,level:60,exp:0,shards:0},c04:{star:5,level:60,exp:0,shards:0}},
    squad:['c01'],mats:{},sigils:{},daily:{},cleared:{},stars:{},gold:1000,token:100,stamina:50,staminaMax:100,
    progression:{marks:400,days:[],weeks:[],trial_wins:{c01:3,c04:3}},
  };
  const scripts = ['config','store','data','ui','progression','atelier','training','experience','carry','workshop','battle','codex-data','codex'];
  w.eval(scripts.map(name => read(scriptPath(name))).join('\n;\n') + `
    function requireGame() { return Store.ready(); }
    renderTopbar = () => {};
    window.shell = { Store, GIRLS, openWorkshop, currentWorkshop, paintWorkshop, selectWorkshopTab,
      selectWorkshopModule, workshopModuleKey, switchWorkshopHero, cycleWorkshopHero, openGrowthGirl,
      growthSkill, workshopTabKeys, cultivationOptions, growthGoal, GACHA_RUN_MODES, closeModal,
      setSave(value) { SAVE = value; } };
  `);
  const api = w.shell;
  const catalog = name => JSON.parse(read(`backend/model/catalogs/gacha_${name}.json`));
  api.Store.profile = Object.fromEntries(['cultivation','equipment','items','carry','training'].map(name => [name,catalog(name)]));
  api.Store.profile.progression = {
    rules:{awakening_costs:[80,120,200]},
    branches:Object.fromEntries(['c01','c04'].map(id => [id,[
      {id:'focus',name:'专注路线',description:'强化单体伤害'},
      {id:'sweep',name:'扩散路线',description:'强化群体伤害'},
    ]])),
  };
  api.Store.sessionEpoch = 1;
  api.Store.authUserId = 7;
  api.Store.ready = () => true;
  api.Store.mutate = (action, fields) => { calls.push([action,plain(fields)]); return new Promise(resolve => pending.push(resolve)); };
  api.setSave(state);
  w.toast = text => notices.push(text);
  w.document.body.dataset.page = 'page-stage';
  return {w,d:w.document,api,state,calls,pending,notices};
}

test('cultivation exposes five modules, preserves direct equipment tabs and separates dossier content', t => {
  const {api,d,state,calls} = fixture(t), before = JSON.stringify(state);
  api.openWorkshop('c01');
  assert.deepEqual([...d.querySelectorAll('[data-workshop-module]')].map(button => button.querySelector('b').textContent),['养成','觉醒','装备','星盘','档案']);
  assert.equal(d.querySelector('[data-workshop-tab="vigil"]'),null);
  assert.equal(d.querySelector('[data-workshop-tab="dispatch"]'),null);
  assert.equal(d.querySelector('.ws-tree'),null);
  for (const tab of ['gems','chips']) {
    api.openWorkshop('c01',tab);
    assert.equal(d.querySelector('[data-workshop-module="astrolabe"]').getAttribute('aria-pressed'),'true');
    assert.equal(d.querySelector(`[data-workshop-tab="${tab}"]`).getAttribute('aria-pressed'),'true');
    assert.deepEqual([...d.querySelectorAll('[data-workshop-tab]')].map(button => button.dataset.workshopTab),['gems','chips']);
  }
  api.selectWorkshopModule('archive');
  assert.equal(api.currentWorkshop().tab,'archive');
  api.selectWorkshopTab('archive');
  const girl = api.GIRLS.find(girl => girl.id === 'c01');
  assert.ok(d.querySelector('.ws-archive').textContent.includes(girl.desc));
  assert.ok(d.querySelector('.ws-skills').textContent.includes(girl.skills.normal.name));
  assert.equal(d.querySelector('[data-workshop-tab="bonds"]').textContent,'羁绊');
  assert.equal(JSON.stringify(state),before);
  assert.deepEqual(calls,[]);
});

test('module keyboard navigation and character switching retain the active cultivation tab', t => {
  const {api,d} = fixture(t);
  api.openWorkshop('c01','chips');
  api.switchWorkshopHero('c04');
  assert.equal(api.currentWorkshop().id,'c04');
  assert.equal(api.currentWorkshop().tab,'chips');
  api.cycleWorkshopHero(-1);
  assert.equal(api.currentWorkshop().id,'c01');
  assert.equal(api.currentWorkshop().tab,'chips');
  let prevented = false;
  api.workshopModuleKey({target:d.querySelector('[data-workshop-module="astrolabe"]'),key:'ArrowRight',preventDefault:()=>{prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(api.currentWorkshop().tab,'archive');
  assert.equal(d.activeElement.dataset.workshopModule,'archive');
  api.workshopModuleKey({target:d.activeElement,key:'Home',preventDefault:()=>{}});
  assert.equal(api.currentWorkshop().tab,'overview');
  api.openGrowthGirl('c04','skills');
  assert.equal(api.currentWorkshop().id,'c04');
  assert.equal(api.currentWorkshop().tab,'skills');
  assert.equal(d.body.dataset.page,'page-stage');
});

test('legacy night-watch and dispatch deep links route to the independent harbor shell', t => {
  const {api,w,d} = fixture(t), visits = [];
  w.openHarborDuty = (...args) => visits.push(args);
  api.openWorkshop('c01','vigil');
  api.openWorkshop('c04','dispatch');
  assert.deepEqual(visits,[['vigil','c01'],['dispatch','c04']]);
  assert.equal(d.querySelector('.hero-workshop'),null);
});

test('old branches retain their selected effects without exposing new training or personal trials', t => {
  const {api,d,state,calls} = fixture(t);
  Object.assign(state.girls.c01,{awakening:3,branch:'focus',use_secondary:true,secondary:{rank:2,branch:'sweep'}});
  const before = JSON.stringify(state);
  assert.ok(!api.workshopTabKeys().includes('awakening'));
  assert.ok(api.workshopTabKeys().includes('talent'));
  assert.ok(api.GACHA_RUN_MODES.dual_trial);
  assert.ok(!api.GACHA_RUN_MODES.trial_c01_1);
  api.openWorkshop('c01','awakening');
  assert.equal(api.currentWorkshop().tab,'skills');
  assert.doesNotMatch(d.querySelector('.hero-workshop').textContent,/技能觉醒|副修|专属试炼/);
  assert.match(api.growthSkill('c01').name,/扩散路线/);
  assert.equal(api.growthGoal('c01').action,'cultivation');
  assert.equal(JSON.stringify(state),before);
  assert.deepEqual(calls,[]);
});

test('weapon awakening remains available without any skill branch', t => {
  const {api,state} = fixture(t);
  state.girls.c01.weapon_level=10;
  state.mats.weapon_core=320;
  const quote=()=>api.cultivationOptions('c01').find(option=>option.action==='weapon_awaken');
  assert.equal(quote().ready,true);
  assert.doesNotMatch(quote().detail,/技能觉醒/);
  state.girls.c01.weapon_awake=1;
  assert.equal(quote().ready,true);
});
