const { scriptPath } = require("./helpers/game-source.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { JSDOM } = require("jsdom");

const read = name => fs.readFileSync(path.join(__dirname,"..",name),"utf8");
const config = name => JSON.parse(read(`backend/model/catalogs/gacha_${name}.json`));

function setup(context) {
  const dom = new JSDOM(read("index.html"),{runScripts:"outside-only"});
  context.after(() => dom.window.close());
  const source = ["config","store","data","ui","progression","atelier","training","experience","workshop","battle"].map(name => read(scriptPath(name)));
  dom.window.eval(source.join("\n;\n") + `\nfunction requireGame(){return Store.ready()}\nwindow.trainingTest={Store,openWorkshop,selectTrainingPanel,selectEffortMaterial,effortGainBounds,trainingBaseSkill,trainingSkillValues,trainingQuote,trainingSkillQuote,updateTrainingClock,actTraining,renderSquad,atelierGrowthDossier,finalStats,paintWorkshop,cardLevelCost,openUpgradePicker,stepUpgradeFeed,presetUpgradeFeed,confirmUpgradeFeed,setup(state){SAVE=state}};`);
  const view = dom.window.trainingTest, state = {girls:{c01:{star:2,level:30,training:{plus:1}},c08:{star:1,level:30}},squad:["c01"],gold:1000,mats:{training_ink:20,effort_stone:20,effort_advanced:4,break_seal:3},daily:{}};
  view.Store.profile = {training:config("training"),cultivation:config("cultivation"),equipment:config("equipment"),items:config("items")};
  view.Store.ready = () => true;
  state.skill_pool = {points:4,tick_at:100000};
  view.Store.serverNow = () => 100000;
  view.setup(state);
  return {view,state,document:dom.window.document};
}

test("all grades finish their own + tiers before crossing; card frames distinguish grade, rarity and stars", context => {
  const {view,state,document} = setup(context), own = state.girls.c01;
  view.openWorkshop("c01","training");
  assert.equal(document.querySelector('[data-break-preview],[data-break-gate],.tr-grade-path,[data-workshop-roster]'),null);
  assert.doesNotMatch(document.querySelector('[data-training-sheet]').textContent,/青绿|历史最高|星级/);
  assert.equal(view.trainingQuote("c01").breakInk,13);
  own.training.plus = 2;
  assert.equal(view.trainingQuote("c01").canBreak,true);
  own.level = 9;
  assert.equal(view.trainingQuote("c01").canBreak,false);
  own.training = {grade:1,plus:2}; own.star=1; own.level=20; state.mats.training_ink=42;
  view.paintWorkshop(); assert.match(document.querySelector('[data-break-cost]').textContent,/42 \/ 43 还差 1/);
  assert.equal(view.trainingQuote('c01').canBreak,false);
  state.mats.training_ink++; assert.equal(view.trainingQuote('c01').canBreak,false);
  state.gold = view.trainingQuote('c01').breakGold; assert.equal(view.trainingQuote('c01').canBreak,true);
  own.level = 60; own.star = 12;
  let previous = 0;
  for (const [index,grade] of view.Store.profile.training.grades.entries()) {
    own.training.grade = index;
    for (let plus = 0; plus <= grade.max_plus; plus++) {
      own.training.plus = plus;
      const quote = view.trainingQuote("c01");
      assert.equal(quote.cross,plus === grade.max_plus);
      assert.equal(quote.end,index === 9 && plus === grade.max_plus);
      if (!quote.end) { assert.ok(quote.breakInk > previous); previous = quote.breakInk; }
    }
  }
  own.training = {grade:1,plus:0};
  view.renderSquad();
  assert.match(document.querySelector('#owned-list [data-id="c01"][data-break-quality="green"]').textContent,/青绿 \+0/);
  assert.match(document.querySelector('.team-slot[data-break-quality="green"]').textContent,/青绿 \+0/);
  const fragment = document.createElement("div");
  fragment.innerHTML = view.atelierGrowthDossier("c01",{title:"历练",note:"",action:"stage"});
  assert.equal(fragment.querySelector('[data-roster-girl]'),null);
  assert.ok(fragment.querySelector('.at-profile-head[data-break-quality="green"] .tr-grade-tag'));
  view.paintWorkshop();
  assert.match(document.querySelector('.hero-sanctum-stage .tr-grade-tag[data-break-quality="green"]').textContent,/青绿 \+0/);
  delete view.Store.profile.training;
  view.openWorkshop("c01","overview");
  assert.equal(document.querySelector('[data-workshop-tab="training"]'),null);
  assert.equal(document.querySelector(".hero-sanctum-stage [data-break-quality]"),null);
});

test("effort trains without selecting a stat, carries floors, and refuses an incomplete stage", async context => {
  const {view,state,document} = setup(context), card = state.girls.c01.training, calls = [];
  card.effort = {hp:160,atk:160,def:160,spd:160,res:150};
  view.Store.mutate = async (action,fields) => { calls.push([action,JSON.parse(JSON.stringify(fields))]); return null; };
  view.openWorkshop("c01","training"); view.selectTrainingPanel("effort");
  assert.equal(document.querySelectorAll("[data-effort-stat]").length,5);
  assert.equal(document.querySelector('[data-effort-stat][onclick],[data-effort-stat][aria-pressed]'),null);
  assert.equal(document.querySelector('[data-effort-route]'),null);
  assert.match(document.querySelector("[data-effort-budget]").textContent,/每日训练不限次数/);
  await view.actTraining("effort_promote"); await view.actTraining("effort_train");
  assert.deepEqual(calls,[["effort_train",{girl_id:"c01",item_id:"effort_stone"}]]);
  assert.equal(card.effort.res,150); assert.equal(state.mats.training_ink,20);
  assert.equal(view.trainingQuote("c01").batch,2);
  await view.actTraining("effort_train_max"); assert.equal(calls.at(-1)[0],"effort_train_max");
  state.daily.effort_spent={c01:10}; assert.equal(view.trainingQuote("c01").canTrain,true);
  card.effort.res = 160; view.paintWorkshop();
  assert.equal(document.querySelector('[data-training-action="effort_train"]').disabled,true);
  assert.equal(document.querySelector('[data-training-action="effort_promote"]').disabled,false);
  await view.actTraining("effort_promote"); assert.equal(calls.at(-1)[0],"effort_promote");
  assert.equal(document.querySelector('[data-effort-arrival]'),null);
  view.Store.mutate = async () => { card.stage = 1; return {drops:[]}; };
  await view.actTraining('effort_promote');
  assert.match(document.querySelector('[data-effort-arrival]').textContent,/扎营.*400/);
  assert.equal(document.querySelector('[data-effort-stat]'),null);
  view.selectTrainingPanel('effort');
  assert.equal(document.querySelector('[data-effort-stat="res"] progress').value,0);
  assert.match(document.querySelector('[data-effort-stat="res"]').textContent,/160\/400/);
});

test("effort stones can fund training but not a breakthrough", context => {
  const {view,state,document} = setup(context);
  state.mats.training_ink = 0;
  state.mats.effort_stone = 3;
  const quote = view.trainingQuote("c01");
  assert.equal(quote.canTrain, true);
  assert.equal(quote.canBreak, false);
  assert.equal(quote.batch, 3);
  view.openWorkshop("c01","training"); view.selectTrainingPanel("effort");
  assert.match(document.querySelector("[data-effort-budget]").parentElement.textContent,/普通努力值 · 持有 3/);
  state.gold = 0;
  assert.equal(view.trainingQuote("c01").canTrain, false);
});

test("late breakthroughs require four distinct chapter materials for each fixed target tier and send no price fields", async context => {
  const {view,state,document} = setup(context), calls=[];
  const own=state.girls.c01;
  state.gold=1_000_000;
  state.mats.training_ink=10000;
  state.mats.break_seal=1000;
  view.Store.mutate=async (action,fields) => {calls.push([action,JSON.parse(JSON.stringify(fields))]);return null;};
  for (const [index,tier] of view.Store.profile.training.break_materials.entries()) {
    own.level=tier.level;
    const [grade,plus]=[[6,0],[6,4],[7,2],[8,2],[9,2]][index];
    own.training={grade,plus};
    for (const [id,count] of Object.entries(tier.materials)) state.mats[id]=count;
    const material=Object.keys(tier.materials)[0];
    state.mats[material]--;
    view.openWorkshop("c01","training");
    view.selectTrainingPanel("breakthrough");
    const quote=view.trainingQuote("c01");
    assert.equal(quote.breakLevel,tier.level);
    assert.equal(Object.keys(quote.breakMaterials).length,4);
    assert.equal(quote.canBreak,false);
    assert.equal(document.querySelector('[data-training-action="card_breakthrough"]').disabled,true);
    await view.actTraining("card_breakthrough");
    assert.equal(calls.length,index);
    state.mats[material]++;
    own.level--;
    assert.equal(view.trainingQuote("c01").canBreak,false);
    own.level++;
    assert.equal(view.trainingQuote("c01").canBreak,true);
    await view.actTraining("card_breakthrough");
    assert.deepEqual(calls.at(-1),["card_breakthrough",{girl_id:"c01"}]);
    assert.equal(state.mats[material],tier.materials[material]);
    assert.equal(own.training.plus,plus);
  }
  own.level=150;
  own.training={grade:0,plus:0};
  assert.equal(Object.keys(view.trainingQuote("c01").breakMaterials).length,0,"delayed low-tier training keeps its original recipe");
});

test("selected books quote a real multi-level gain, clamp at 150 and submit only material counts", async context => {
  const {view,state,document} = setup(context), own = state.girls.c01, calls = [];
  Object.assign(state.mats,{training_manual:1,field_notes:2,astral_treatise:10});
  own.level = 149; own.exp = view.cardLevelCost(149)-630;
  assert.equal(view.cardLevelCost(0),100); assert.equal(view.cardLevelCost(120),49235); assert.equal(view.cardLevelCost(149),118400);
  view.Store.mutate = async (action,fields) => { calls.push([action,JSON.parse(JSON.stringify(fields))]); return null; };
  view.openWorkshop("c01","upgrade"); view.openUpgradePicker();
  assert.equal(document.querySelectorAll('[data-feed-material][type="range"]').length,4);
  assert.equal(document.querySelectorAll('[data-upgrade-picker] input[type="number"], [data-upgrade-picker] select').length,0);
  assert.equal(document.querySelectorAll('[data-feed-check][aria-pressed="true"]').length,3);
  assert.equal(document.querySelector("[data-upgrade-submit]").disabled,false);
  assert.match(document.querySelector('[data-feed-count="field_notes"]').textContent,/×2/);
  view.stepUpgradeFeed('field_notes',-1);
  assert.equal(document.querySelector('[data-feed-material="field_notes"]').value,'1');
  view.stepUpgradeFeed('field_notes',10);
  assert.equal(document.querySelector('[data-feed-material="field_notes"]').value,'2');
  document.querySelector("[data-feed-all]").click();
  assert.equal(document.querySelector('[data-upgrade-submit]').disabled,true);
  document.querySelector('[data-feed-all]').click();
  assert.match(document.querySelector("[data-feed-preview]").textContent,/149 → Lv\.150.*630.*历练手记 ×1、斥候札记 ×1/);
  assert.doesNotMatch(document.querySelector("[data-feed-preview]").textContent,/星轨秘典/);
  document.querySelector('[data-feed-levels="1"]').click();
  assert.match(document.querySelector('[data-feed-preview]').textContent,/149 → Lv\.150.*历练手记 ×1、斥候札记 ×1/);
  document.querySelector('[data-feed-levels="5"]').click();
  assert.match(document.querySelector('[data-feed-preview]').textContent,/149 → Lv\.150/);
  document.querySelector('[data-feed-levels="150"]').click();
  assert.match(document.querySelector('[data-feed-preview]').textContent,/149 → Lv\.150/);
  document.querySelector('[data-feed-check="field_notes"]').click();
  assert.equal(document.querySelector('[data-feed-material="field_notes"]').value,'0');
  document.querySelector('[data-feed-check="field_notes"]').click();
  assert.equal(document.querySelector('[data-feed-material="field_notes"]').value,'2');
  view.presetUpgradeFeed(150);
  await view.confirmUpgradeFeed();
  assert.deepEqual(calls,[["card_feed",{girl_id:"c01",materials:{training_manual:1,field_notes:1}}]]);
  assert.equal(own.level,149); assert.equal(state.mats.field_notes,2);
  state.mats.field_notes=0;
  document.querySelector('[data-feed-material="field_notes"]').oninput();
  assert.equal(document.querySelector("[data-upgrade-submit]").disabled,true); await view.confirmUpgradeFeed(); assert.equal(calls.length,1);
  state.mats.field_notes=2;
  own.level=0; own.exp=0; own.training={grade:1}; own.peak_level=149;
  view.openWorkshop("c01","training"); assert.equal(document.querySelector('[data-break-reset]'),null);
  view.openWorkshop("c01","upgrade"); view.openUpgradePicker(); document.querySelector('[data-feed-all]').click(); document.querySelector('[data-feed-check="training_manual"]').click();
  assert.match(document.querySelector("[data-feed-preview]").textContent,/Lv\.0 → Lv\.3/);
});

test("experience sliders lock pending intents and ignore stale account responses", async context => {
  const {view,state,document} = setup(context), calls = [];
  state.mats.training_manual=40;
  const before=JSON.parse(JSON.stringify(state));
  view.Store.sessionEpoch=8;
  let resolve;
  view.Store.mutate=(action,fields)=>{calls.push([action,JSON.parse(JSON.stringify(fields))]);return new Promise(done=>{resolve=done;});};
  view.openWorkshop('c01','upgrade');view.openUpgradePicker();
  view.presetUpgradeFeed(10);
  const input=document.querySelector('[data-feed-material="training_manual"]'),quantity=input.value;
  const pending=view.confirmUpgradeFeed();
  assert.equal(input.disabled,true);
  assert.equal(document.querySelector('[data-feed-levels="10"]').disabled,true);
  view.stepUpgradeFeed('training_manual',-1);view.presetUpgradeFeed(1);await view.confirmUpgradeFeed();
  assert.equal(input.value,quantity);assert.equal(calls.length,1);
  view.Store.sessionEpoch=9;
  document.querySelector('#modal-box').innerHTML='<p data-other-account>另一账号</p>';
  resolve({drops:['升级完成']});await pending;
  assert.ok(document.querySelector('[data-other-account]'));
  assert.deepEqual(state,before);
});

test("experience receipts never reopen a closed or replaced cultivation view", async context => {
  for (const leave of ['picker','modal','page','hero','same-hero','account']) await context.test(leave,async t => {
    const {view,state,document}=setup(t), w=document.defaultView;
    state.mats.training_manual=5;
    let resolve;
    view.Store.mutate=()=>new Promise(done=>{resolve=done;});
    view.openWorkshop('c01','upgrade');view.openUpgradePicker();
    const picker=document.querySelector('[data-upgrade-picker]');
    const pending=view.confirmUpgradeFeed();
    if (leave==='picker') picker.querySelector('[data-feed-close]').click();
    if (leave==='modal') w.closeModal(true);
    if (leave==='page') document.body.dataset.page='page-bag';
    if (leave==='hero') view.openWorkshop('c08','upgrade');
    if (leave==='same-hero') { view.openWorkshop('c01','upgrade');view.openUpgradePicker(); }
    if (leave==='account') view.Store.authUserId++;
    let refreshes=0,repaints=0,notifications=0;
    w.refreshCultivationViews=()=>{refreshes++;};
    w.paintWorkshop=()=>{repaints++;};
    w.toast=()=>{notifications++;};
    state.girls.c01.level=31;
    resolve({drops:['经验已到账']});await pending;
    assert.equal(state.girls.c01.level,31,'the server-confirmed state remains available');
    assert.equal(refreshes,0);
    assert.equal(repaints,0);
    assert.equal(notifications,leave==='account'?0:1);
    if (leave==='modal') {
      assert.equal(document.querySelector('#modal-mask').classList.contains('hidden'),true);
      view.openUpgradePicker();
      assert.equal(document.querySelector('[data-upgrade-picker]'),null,'a hidden workshop cannot reopen a picker');
    }
    if (leave==='page') assert.equal(document.body.dataset.page,'page-bag');
    if (leave==='hero') assert.equal(document.querySelector('.hero-workshop').dataset.cultivationCard,'c08');
    if (leave==='same-hero') assert.notEqual(document.querySelector('[data-upgrade-picker]'),picker);
  });
});

test("an experience receipt refreshes its still-visible original cultivation view once", async context => {
  const {view,state,document}=setup(context), w=document.defaultView;
  state.mats.training_manual=2;
  view.Store.mutate=async()=>({drops:[]});
  view.openWorkshop('c01','upgrade');view.openUpgradePicker();
  let refreshes=0,repaints=0;
  w.refreshCultivationViews=()=>{refreshes++;};w.paintWorkshop=()=>{repaints++;};w.toast=()=>{};
  await view.confirmUpgradeFeed();
  assert.equal(refreshes,1);
  assert.equal(repaints,0,'refreshCultivationViews owns the workshop repaint');
  assert.equal(document.querySelector('[data-upgrade-picker]'),null);
});

test("book preview and submit stop at the current captain level without spending excess books", async context => {
  const {view,state,document} = setup(context), own = state.girls.c01;
  state.captain = {level:31,xp:0};
  own.exp = view.cardLevelCost(30)-1;
  state.mats.training_manual = 9;
  view.openWorkshop("c01","upgrade"); view.openUpgradePicker();
  assert.match(document.querySelector("[data-feed-preview]").textContent,/Lv\.30 → Lv\.31.*实得 1 经验.*历练手记 ×1$/);
  own.level = 31; own.exp = 0; view.openWorkshop("c01","upgrade"); view.openUpgradePicker();
  assert.equal(document.querySelector('[data-upgrade-open]').disabled,true);
  assert.equal(document.querySelector('[data-upgrade-picker]'),null);
  assert.match(document.querySelector(".xp-ledger").textContent,/提升船长等级/);
});

test("skills use only confirmed shared points and gold; single, automatic and purchase intents are distinct", async context => {
  const {view,state,document} = setup(context), calls = [];
  const {upgrade_gold_base:base,upgrade_gold_step:step} = view.Store.profile.training.skill_pool;
  view.Store.mutate = async (action,fields) => { calls.push([action,JSON.parse(JSON.stringify(fields))]); return null; };
  view.openWorkshop("c01","training"); view.selectTrainingPanel("skills");
  assert.equal(document.querySelectorAll("[data-skill-line]").length,3);
  assert.equal(document.querySelector("[data-skill-points]").textContent,"4/20");
  assert.equal(view.trainingSkillQuote("c01","normal").count,4);
  assert.equal(view.trainingSkillQuote("c01","normal").cost,4*base+6*step);
  await view.actTraining("skill_point","invented"); await view.actTraining("skill_buy",-1); await view.actTraining("skill_buy",17);
  state.gold = 29; await view.actTraining("skill_point","normal"); await view.actTraining("skill_buy",1); assert.deepEqual(calls,[]);
  state.gold = 2*base+step; assert.equal(view.trainingSkillQuote("c01","normal").count,2);
  await view.actTraining("skill_point","normal"); await view.actTraining("skill_auto","normal");
  state.gold = 600; await view.actTraining("skill_buy",5);
  assert.deepEqual(calls,[["skill_point",{girl_id:"c01",choice:"normal"}],["skill_auto",{girl_id:"c01",choice:"normal"}],["skill_buy",{count:5}]]);
  assert.equal(state.gold,600); assert.equal(state.skill_pool.points,4); assert.equal(state.girls.c01.training.skills,undefined);
  state.girls.c01.training.skills = {normal:12}; state.girls.c01.level = 0; view.paintWorkshop();
  const normal = document.querySelector('[data-skill-line="normal"]');
  assert.equal(normal.querySelector('[data-skill-learned]').textContent,"12"); assert.equal(normal.querySelector('[data-skill-effective]').textContent,"0");
  assert.equal(normal.querySelector('[data-skill-up]').disabled,true);
  state.girls.c01.level = 7; assert.equal(view.trainingSkillQuote("c01","normal").effective,7);
  state.girls.c01.level = 13; assert.equal(view.trainingSkillQuote("c01","normal").count,1);
  state.skill_pool.points = 0; view.openWorkshop("c08","training"); view.selectTrainingPanel("skills");
  assert.equal(document.querySelectorAll("[data-skill-auto]:disabled").length,3);
  await view.actTraining("skill_auto","rage"); assert.equal(calls.length,3);
  let resolve;
  state.skill_pool.points = 1; view.Store.mutate = () => new Promise(done => { resolve = done; });
  const pending = view.actTraining("skill_point","passive");
  assert.ok(resolve); view.Store.sessionEpoch++; view.openWorkshop("c01","training");
  resolve({drops:["old training receipt"]}); await pending;
  assert.doesNotMatch(document.body.textContent,/old training receipt/);
  assert.equal(document.querySelector('[data-training-action="card_breakthrough"]').disabled,false);
});

test("the display requests server regeneration at 20 seconds and never awards a point from a browser timer", async context => {
  const {view,state,document} = setup(context);
  Object.defineProperty(document,"visibilityState",{configurable:true,value:"visible"});
  state.skill_pool.points = 0;
  let time = state.skill_pool.tick_at+19999, reads = 0, finish;
  view.Store.serverNow = () => time;
  view.Store.refresh = () => { reads++; return new Promise(done => { finish = done; }); };
  view.openWorkshop("c01","training"); view.selectTrainingPanel("skills");
  await view.updateTrainingClock(); assert.equal(reads,0); assert.match(document.querySelector('[data-skill-clock]').textContent,/1 秒/);
  time++;
  const pending = view.updateTrainingClock(); assert.equal(reads,1); assert.equal(document.querySelector('[data-skill-points]').textContent,"0/20");
  state.skill_pool = {points:1,tick_at:time}; finish({save:state}); await pending;
  assert.equal(document.querySelector('[data-skill-points]').textContent,"1/20");
  assert.equal(document.querySelector('[data-skill-up="normal"]').disabled,false);
});


test("ordinary and advanced effort consume explicit materials, ignore old quota, and never spend ink", async context => {
  const {view,state,document} = setup(context), calls = [];
  state.daily.effort_spent = {c01:1000}; state.gold = 10000;
  state.mats.effort_stone = 0; state.mats.training_ink = 9999;
  assert.equal(view.trainingQuote("c01").canTrain,false);
  state.mats.effort_stone = 100;
  assert.equal(view.trainingQuote("c01").batch,66);
  view.openWorkshop("c01","training"); view.selectTrainingPanel("effort"); view.selectEffortMaterial("effort_advanced");
  assert.match(document.querySelector('[data-effort-material="effort_advanced"]').textContent,/每次 \+35–49.*450 金币/);
  assert.equal(document.querySelector('[data-effort-material="effort_advanced"]').getAttribute('aria-pressed'),'true');
  const quote = view.trainingQuote("c01","effort_advanced");
  assert.deepEqual(JSON.parse(JSON.stringify(quote.gain)),{raw:50,min:35,max:49}); assert.equal(quote.batch,4);
  view.Store.mutate = async (action,fields) => {calls.push([action,JSON.parse(JSON.stringify(fields))]);return null;};
  await view.actTraining("effort_train_max");
  assert.deepEqual(calls,[["effort_train_max",{girl_id:"c01",item_id:"effort_advanced"}]]);
  assert.equal(state.mats.effort_advanced,4); assert.equal(state.mats.training_ink,9999);
});

test("effort carries a full stage 150 into the new ladder and stops at 200", context => {
  const {view,state,document} = setup(context), rules = view.Store.profile.training;
  const bars = amount => Object.fromEntries(rules.effort_stats.map(stat => [stat.id,amount]));
  const card = state.girls.c01.training;
  card.stage = 149;
  card.effort = bars(198600);
  state.mats.break_seal = 311;
  view.openWorkshop("c01","training"); view.selectTrainingPanel("effort");
  assert.match(document.querySelector('[data-effort-budget]').textContent,/150 \/ 200 阶.*258600/);
  assert.match(document.querySelector('.tr-promote').textContent,/199800.*24 份普通努力值、7,650 金币/);
  assert.equal(document.querySelector('[data-training-action="effort_promote"]').disabled,false);
  card.stage++;
  state.mats.effort_advanced = 47;
  state.gold = 2*22950;
  view.selectEffortMaterial('effort_advanced');
  assert.equal(view.trainingQuote('c01','effort_advanced').batch,1);
  assert.equal(document.querySelector('[data-effort-stat="hp"] progress').value,0);
  assert.match(document.querySelector('[data-effort-batch]').textContent,/24 份高级努力值、22,950 金币/);
  state.mats.effort_advanced++;
  assert.equal(view.trainingQuote('c01','effort_advanced').batch,2);
  state.gold--;
  assert.equal(view.trainingQuote('c01','effort_advanced').batch,1);
  card.stage = 199;
  card.effort = bars(258600);
  view.paintWorkshop();
  assert.match(document.querySelector('.tr-promote').textContent,/最终阶段.*258600/s);
  assert.equal(document.querySelector('[data-effort-batch]'),null);
  assert.equal(document.querySelectorAll('[data-training-action^="effort_"]:disabled').length,3);
});

test("conversion always loses points within each material cap, and batch quotes include all unfinished bars", context => {
  const {view,state} = setup(context), rules = view.Store.profile.training;
  for (const stage of rules.effort_stages) for (const material of rules.effort_materials) {
    const gain = view.effortGainBounds(stage,material);
    assert.ok(gain.min > 0 && gain.max < gain.raw);
    assert.ok(gain.min >= gain.raw*(1-material.max_loss_percent/100));
    assert.ok(gain.max >= gain.min);
  }
  state.gold=100000; state.mats.effort_stone=1000;
  state.girls.c01.training.effort={hp:160,atk:160,def:160,spd:150,res:150};
  assert.equal(view.trainingQuote('c01').batch,4);
  assert.equal(view.trainingQuote('c01').canPromote,false);
  state.girls.c01.training.effort.spd=160;
  state.girls.c01.training.effort.res=160;
  assert.equal(view.trainingQuote('c01').batch,0);
  assert.equal(view.trainingQuote('c01').canPromote,true);
});

test("skill descriptions and exact next-rank coefficients remain visible, including awakened skills and fixed joinery effects", context => {
  const {view,state,document} = setup(context);
  view.openWorkshop("c01","training"); view.selectTrainingPanel("skills");
  const normal = JSON.parse(read("content/cards/c01/card.json")).skills.normal;
  assert.equal(document.querySelector('[data-skill-line="normal"] [data-skill-description]').textContent,normal.desc);
  // Formation attacks apply training separately from their scripted damage.
  assert.match(document.querySelector('[data-skill-comparison="normal"]').textContent,/研修倍率加成0%0\.5%/);
  state.girls.c01.awakening = 1; state.girls.c01.branch = "focus";
  view.paintWorkshop();
  assert.match(document.querySelector('[data-skill-comparison="rage"]').textContent,/256%257\.28%/);
  state.girls.xs039 = {star:5,level:30,training:{skills:{rage:4,passive:3}}};
  view.openWorkshop("xs039","training"); view.selectTrainingPanel("skills");
  assert.match(document.querySelector('[data-skill-comparison="normal"]').textContent,/伤害倍率100%100\.5%/);
  assert.match(document.querySelector('[data-skill-comparison="rage"]').textContent,/163\.2%164%.*275\.4%276\.75%.*必杀施放回怒01/);
  assert.match(document.querySelector('[data-skill-comparison="passive"]').textContent,/普攻额外回怒01.*3536/);
  assert.match(document.querySelector('.tr-fixed-skill').textContent,/必杀穿刺210%.*保持固定/);
  assert.match(document.querySelector('[data-skill-line="rage"] [data-skill-description]').textContent,/消耗1亮榫点/);
});


test("awakened support previews show healing and shields without unused damage coefficients", context => {
  const {view} = setup(context), rules = view.Store.profile.training.skill_pool;
  const girl = {id:"fixture",role:"support",skills:{skill:{target:"enemy",mult:2,healMult:1.5,shieldMult:1},normal:{mult:1}}};
  for (const [branch,target] of [["guard","team"],["mirror","team"],["purify","team"],["renew","ally"],["rally","team"]]) {
    const own = {awakening:3,branch}, base = view.trainingBaseSkill(girl,own);
    assert.equal(base.target,target);
    const rows = view.trainingSkillValues(girl,own,"rage",1,rules);
    assert.equal(rows.some(([label])=>label==="伤害倍率"),false,branch);
    assert.ok(rows.some(([label])=>label==="护盾倍率" || label==="治疗倍率"),branch);
  }
  for (const branch of ["focus","sweep","suppress"]) {
    const rows = view.trainingSkillValues(girl,{awakening:3,branch},"rage",1,rules);
    assert.ok(rows.some(([label])=>label==="伤害倍率"),branch);
  }
});
