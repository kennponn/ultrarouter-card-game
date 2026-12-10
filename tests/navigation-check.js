const { scriptPath } = require("./helpers/game-source.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const {JSDOM} = require("jsdom");
const read = file => fs.readFileSync(path.join(__dirname,"..",file),"utf8");
function fixture(t) {
  const dom = new JSDOM(read("index.html"),{runScripts:"dangerously",url:"http://localhost/"});
  t.after(()=>dom.window.close());
  const w=dom.window, calls=[];
  Object.assign(w,{CULTIVATION_STATS:{},MATS:{},GIRLS:[{id:"c01",name:"领队",sources:["summon"]}],STAGES:[],CHAPTERS:[],battleRunning:false,
    Store:{sessionEpoch:1,profile:{items:{items:{effort_stone:{name:"普通努力值"},effort_advanced:{name:"高级努力值"}}},market:{offers:[{id:"ordinary",resource:"effort_stone",shop:"arena"},{id:"advanced",resource:"effort_advanced",shop:"arena"}]},training:{drops:{campaign:{effort_stone:2},rift:{effort_advanced:1}}}},ready:()=>true},
    SAVE:{gold:0,token:0,mats:{},girls:{c01:{star:1}},squad:["c01"]},esc:value=>String(value).replaceAll("<","&lt;"),requireGame:()=>true,
    showModal:html=>{w.document.querySelector("#modal-mask").classList.remove("hidden");w.document.querySelector("#modal-box").innerHTML=html;},
    closeModal:()=>w.document.querySelector("#modal-mask").classList.add("hidden"),
    nav:page=>{w.document.body.dataset.page=page;calls.push(["page",page]);},
    openGameMarket:shop=>{calls.push(["shop",shop]);w.document.body.dataset.page="page-shop";},
    openVoyage:(port,id)=>calls.push(["voyage",port,id]),pickChapter:id=>calls.push(["chapter",id]),
    selectDrawPool:id=>calls.push(["pool",id]),toast:()=>{},renderTopbar:()=>{},cultivationRules:()=>({artifacts:{}})});
  w.eval(read("frontend/js/features/progression/workshop.js") + ";window.navigationWorkshop={get:()=>workshopView,set:value=>{workshopView=value;}};");
  return {w,doc:w.document,calls};
}
test("material shortage chooser uses current configured sources and clicking a shop opens that shop",t=>{
  const {w,doc,calls}=fixture(t);
  doc.querySelector("#modal-box").innerHTML=w.cultivationCostSources({effort_stone:1,effort_advanced:1,gold:0});
  doc.querySelector('[data-material-source="effort_stone"]').click();
  assert.equal(doc.querySelectorAll("[data-material-destination]").length,2);
  assert.match(doc.querySelector("#modal-box").textContent,/普通努力值/);
  doc.querySelector('[data-material-destination="shop:arena"]').click();
  assert.deepEqual(calls,[["shop","arena"]]);
  assert.equal(w.SAVE.mats.effort_stone,undefined);
  w.openMaterialSources("effort_advanced");
  assert.ok(doc.querySelector('[data-material-destination="mode:rift"]'));
  assert.equal(doc.querySelector('[data-material-destination="mode:campaign"]'),null);
});
test("one material destination still opens a chooser and unknown destinations cannot redirect",t=>{
  const {w,calls}=fixture(t);
  w.Store.profile.training.drops={};
  w.openMaterialSources("effort_stone");
  assert.deepEqual(calls,[]);
  w.followMaterialSource("effort_stone","shop:arena");
  assert.deepEqual(calls,[["shop","arena"]]);
  w.followMaterialSource("effort_stone","page:made-up"); assert.equal(calls.length,1);
  w.SAVE.mats.effort_stone=3;
  assert.equal(w.cultivationCostSources({effort_stone:2}),"");
});
test("resource route opens the exact stage and return restores the selected cultivation tab",t=>{
  const {w,doc,calls}=fixture(t);
  w.Store.profile.voyage={resources:["res_ore"],stages:{res_ore:{name:"矿井",prize:[{item:"voyage_material",amount:7}]}}};
  w.openMaterialSources("voyage_material");
  assert.deepEqual(calls,[]);
  w.followMaterialSource("voyage_material","voyage:res_ore");
  assert.deepEqual(calls,[["voyage","resources","res_ore"]]);
  const view={id:"c01",tab:"gems",slot:4};
  w.currentWorkshop=()=>view;
  doc.querySelector("#modal-mask").classList.remove("hidden");
  doc.querySelector("#modal-box").innerHTML='<div class="hero-workshop"></div>';
  w.paintWorkshop=()=>calls.push(["return",w.currentWorkshop().tab,w.currentWorkshop().slot]);
  w.openMaterialSources("effort_stone");
  [...doc.querySelectorAll("button")].find(button=>button.textContent==="返回培养").click();
  assert.deepEqual(calls.at(-1),["return","gems",4]);
});
test("global tree starts collapsed, expands by keyboard-capable summaries and closes on destination",t=>{
  const {w,doc,calls}=fixture(t);
  w.syncSiteAccount=()=>{};w.doGacha=()=>{};w.BAT=null;
  w.eval(read("frontend/js/core/main.js").replace(/boot\(\);\s*$/,""));
  w.Store.ready=()=>true;
  assert.equal(doc.querySelectorAll("#game-directory details[open]").length,0);
  doc.querySelector("#directory-toggle").click();
  assert.equal(doc.querySelector("#game-directory").hidden,false);
  const first=doc.querySelector("#game-directory summary");first.click();
  assert.equal(first.parentElement.open,true);
  doc.querySelector('#game-directory [data-nav="page-cases"]').click();
  assert.deepEqual(calls.at(-1),["page","page-cases"]);
  w.closeGameDirectory(); assert.equal(doc.querySelector("#game-directory").hidden,true);
  w.toggleGameDirectory(); assert.equal(doc.querySelectorAll("#game-directory details[open]").length,0);
  doc.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
  assert.equal(doc.activeElement.id,"directory-toggle");
});
test("investigation lives outside cultivation and can submit an independent case without any card",async t=>{
  const {w,doc,calls}=fixture(t), rules=JSON.parse(read("backend/model/catalogs/gacha_cases.json"));
  w.Store.profile.cases=rules;w.SAVE.girls={};w.SAVE.squad=[];
  w.SAVE.casebook={date:"2026-11-29",opened:[],awarded:0,evidence:{},endings:{}};
  w.Store.mutate=async(action,fields)=>{calls.push([action,JSON.parse(JSON.stringify(fields))]);return null;};
  w.eval(read("frontend/js/features/activities/cases.js"));doc.body.dataset.page="page-cases";w.renderCases();
  assert.equal(w.workshopTabKeys().includes("cases"),false);
  assert.equal(doc.querySelector("[data-case-leader]").disabled,true);
  doc.querySelector('[data-case-open="silent_bell"]').click();await Promise.resolve();
  assert.deepEqual(calls,[["case_open",{item_id:"silent_bell"}]]);
  assert.equal(w.SAVE.casebook.opened.length,0);
});

test("contract marks read the progression balance and experience drops are navigable",t=>{
  const {w,doc,calls}=fixture(t);
  w.SAVE.progression={marks:7};w.Store.profile.progression={};
  assert.equal(w.cultivationCostSources({contract_mark:5}),"");
  doc.querySelector("#modal-box").innerHTML=w.cultivationCostSources({contract_mark:10});
  doc.querySelector('[data-material-source="contract_mark"]').click();
  assert.deepEqual(calls,[]);
  w.followMaterialSource("contract_mark","growth");
  assert.deepEqual(calls.at(-1),["page","page-growth"]);
  w.Store.profile.training.experience={drops:{rift:{expedition_atlas:1}}};
  w.openMaterialSources("expedition_atlas");
  w.followMaterialSource("expedition_atlas","mode:rift");
  assert.deepEqual(calls.slice(-2),[["page","page-stage"],["chapter",4]]);
});
test("opening a source closes the native experience dialog before showing the chooser",t=>{
  const {w,doc}=fixture(t), dialog=doc.createElement("dialog");
  dialog.dataset.upgradePicker="c01";dialog.setAttribute("open","");doc.body.append(dialog);
  let closed=false;dialog.close=()=>{closed=true;};
  w.openMaterialSources("effort_stone");
  assert.equal(closed,true);assert.equal(doc.querySelector("dialog[data-upgrade-picker]"),null);
  assert.equal(doc.querySelectorAll("[data-material-destination]").length,2);
});

test("material links select a later campaign chapter and nightmare rift before opening the exact fight",t=>{
  const {w,calls}=fixture(t), voyage={epoch:1,chapter:0,mode:"hard",rift:0};
  w.STAGES=[{id:"s_boss",name:"后章首领",hasBoss:true},{id:"rift_n",name:"噩梦门",hasBoss:true}];
  w.CHAPTERS=[{stages:[]},{stages:[]},{stages:[]},{stages:[]},{stages:["rift_a"]},{stages:["rift_n"]}];
  w.Store.profile.voyage={resources:[],chapters:[{routes:{story:["first"]}},{routes:{story:["s_boss"]}}]};
  w.voyageSession=()=>voyage;
  w.followMaterialSource("weapon_core","stage:s_boss");
  assert.equal(voyage.chapter,1);assert.equal(voyage.mode,"story");assert.deepEqual(calls.at(-1),["voyage","story","s_boss"]);
  w.followMaterialSource("weapon_core","stage:rift_n");
  assert.equal(voyage.rift,1);assert.deepEqual(calls.at(-1),["voyage","rifts","rift_n"]);
});

test("compact portrait switcher lists owned heroes and preserves the selected training panel",t=>{
  const {w,doc,calls}=fixture(t);
  w.GIRLS=[{id:"c01",name:"先行者",rarity:"SR",img:"first.webp"},{id:"c02",name:"守望者",rarity:"SSR",img:"second.webp"},{id:"c03",name:"未拥有",rarity:"SSR",img:"third.webp"}];
  w.SAVE.girls={c01:{star:2,level:15},c02:{star:5,level:22},c03:{star:0,shards:4}};
  const initial={epoch:1,id:"c01",tab:"training",trainingPanel:"skills",effortMaterial:"effort_advanced"};
  w.navigationWorkshop.set(initial);
  w.paintWorkshop=()=>calls.push(["paint",w.navigationWorkshop.get().id]);
  doc.querySelector("#modal-box").innerHTML=w.workshopHeader(initial,w.GIRLS[0],w.SAVE.girls.c01);
  assert.equal(doc.querySelectorAll(".ws-head select").length,0);
  assert.equal(doc.querySelectorAll("[data-workshop-hero]").length,2);
  assert.equal(doc.querySelector(".ws-character-picker").open,false);
  doc.querySelector('[data-workshop-hero="c02"]').click();
  assert.equal(w.navigationWorkshop.get().id,"c02");assert.equal(w.navigationWorkshop.get().trainingPanel,"skills");
  assert.equal(w.navigationWorkshop.get().effortMaterial,"effort_advanced");
  w.cycleWorkshopHero(1);assert.equal(w.navigationWorkshop.get().id,"c01");
  w.switchWorkshopHero("c03");assert.equal(w.navigationWorkshop.get().id,"c01");
  assert.deepEqual(calls,[["paint","c02"],["paint","c01"]]);
});

function breakthroughVoyageFixture(t) {
  const dom=new JSDOM(read("index.html"),{runScripts:"dangerously",url:"http://localhost/"});
  t.after(()=>dom.window.close());
  const configs=Object.fromEntries(["training","cultivation","equipment","items"].map(name=>[name,JSON.parse(read(`backend/model/catalogs/gacha_${name}.json`))]));
  const book={chapters:[],stages:{},resources:["res_manifest"]}, base=JSON.parse(read("backend/model/catalogs/gacha_catalog.json")).STAGES[0];
  for(let chapter=1;chapter<=23;chapter++) {
    const entry={id:"c"+chapter,name:"海域"+chapter,landmark:"航标"+chapter,routes:{},chests:{}}, level=chapter<5?1:60+(chapter-5)*5;
    for(const [tier,mode] of ["story","hard","nightmare"].entries()) {
      entry.routes[mode]=Array.from({length:tier===2?2:3},(_,node)=>{
        const id=`v${chapter}${["s","h","n"][tier]}${node+1}`;
        book.stages[id]={...base,id,name:`海域${chapter}关卡${node+1}`,kind:mode,captain_min:level,cost:[5,10,12][tier],
          requires:[node?`v${chapter}${["s","h","n"][tier]}${node}`:`v${chapter-1}s3`],prize:[],sweep_prize:[]};
        return id;
      });
      entry.chests[mode]=[];
    }
    book.chapters.push(entry);
  }
  book.stages.res_manifest={...base,id:"res_manifest",kind:"resources",name:"抄录所",requires:[],prize:[]};
  for(const [tier,color] of ["blue","purple","gold","orange","red"].entries()) {
    for(const [node,suffixes] of [["crystal"],["leaf"],["core","sigil"]].entries()) {
      const stage=book.stages[`v${7+4*tier}s${node+1}`];
      stage.prize=stage.sweep_prize=suffixes.map(suffix=>({item:`break_${color}_${suffix}`,amount:node<2?2:1}));
    }
  }
  book.stages.v9s1.prize=book.stages.v9s1.sweep_prize=[{item:"break_blue_crystal",amount:3}];
  configs.voyage=book;
  const w=dom.window, calls=[];
  w.eval(["config","store","data","ui","progression","atelier","training","experience","workshop","battle","reward-chests","voyage-map","voyage"].map(name=>read(scriptPath(name))).join("\n;\n")+`
    function requireGame(){return Store.ready()}
    function renderTopbar(){}
    function nav(page){document.body.dataset.page=page;if(page==="page-stage")renderStage()}
    window.breakthroughMap={Store,openWorkshop,selectTrainingPanel,currentWorkshop,openMaterialSources,followMaterialSource,voyageSession,materialReturnLabel,closeModal,setup(state){SAVE=state}};
  `);
  const api=w.breakthroughMap, state={gold:5000,token:250,stamina:120,staminaMax:120,multi:0,mats:{training_ink:500,break_seal:100},
    captain:{level:69,xp:0},girls:{c01:{level:69,star:7,training:{grade:6,plus:0}}},squad:["c01"],
    daily:{date:"2026-12-03",voyage_attempts:{}},cleared:{},stars:{},voyage_claims:{},activity:{}};
  api.Store.profile=configs;api.Store.sessionEpoch=2;api.Store.ready=()=>true;
  api.Store.serverNow=()=>Date.parse("2026-12-03T12:00:00+08:00");
  api.Store.mutate=async(action,fields)=>{calls.push([action,JSON.parse(JSON.stringify(fields))]);return null;};
  api.setup(state);w.document.body.dataset.page="page-squad";
  return {w,doc:w.document,api,state,book,calls};
}

test("breakthrough shortages navigate to the exact ordinary stage, expose both locks and restore the same character",t=>{
  const {doc,api,state,book,calls}=breakthroughVoyageFixture(t);
  api.openWorkshop("c01","training");api.selectTrainingPanel("breakthrough");
  doc.querySelector('[data-material-source="break_blue_crystal"]').click();
  const choice=doc.querySelector('[data-material-destination="stage:v7s1"]');
  assert.match(choice.textContent,/Lv\.70/);
  assert.match(choice.textContent,/未解锁.*船长达到 Lv\.70.*通关「海域6关卡3」/);
  assert.match(choice.textContent,/每次 2 件 \/ 5 体力/);
  assert.ok(doc.querySelector('[data-material-destination="stage:v9s1"]'));
  choice.click();
  assert.equal(doc.body.dataset.page,"page-stage");
  assert.equal(api.voyageSession().chapter,6);assert.equal(api.voyageSession().mode,"story");
  assert.equal(doc.querySelector("[data-voy-detail]").dataset.voyDetail,"v7s1");
  assert.equal(doc.querySelector("[data-voy-start]").disabled,true);
  assert.match(doc.querySelector(".voy-gate").textContent,/Lv\.70.*海域6关卡3/);
  assert.equal(doc.querySelector("[data-voy-sweep='1']").disabled,true);
  assert.deepEqual(calls,[]);
  state.mats.break_blue_crystal=2;
  doc.querySelector("[data-material-return]").click();
  assert.equal(doc.body.dataset.page,"page-squad");
  assert.equal(doc.querySelector(".hero-workshop").dataset.cultivationCard,"c01");
  assert.equal(api.currentWorkshop().trainingPanel,"breakthrough");
  assert.match(doc.querySelector("[data-break-cost]").textContent,/2 \/ 18 还差 16/);
  assert.equal(api.materialReturnLabel(),"");
  assert.equal(book.stages.v7s1.prize[0].amount,2);
});

test("all twenty colored materials have functioning exact-stage destinations and return survives closing the preview",t=>{
  const {doc,api,state,calls}=breakthroughVoyageFixture(t);
  state.captain.level=150;
  for(const [tier,color] of ["blue","purple","gold","orange","red"].entries()) {
    for(const [node,suffixes] of [["crystal"],["leaf"],["core","sigil"]].entries()) {
      for(const suffix of suffixes) {
        const material=`break_${color}_${suffix}`, stage=`v${7+4*tier}s${node+1}`;
        state.girls.c01.level=70+tier*20;[state.girls.c01.training.grade,state.girls.c01.training.plus]=[[6,0],[6,4],[7,2],[8,2],[9,2]][tier];
        api.openWorkshop("c01","training");api.selectTrainingPanel("breakthrough");
        doc.querySelector(`[data-material-source="${material}"]`).click();
        const chooser=doc.querySelector(`[data-material-destination="stage:${stage}"]`);
        if(chooser && !doc.querySelector("#modal-mask").classList.contains("hidden")) chooser.click();
        assert.equal(doc.querySelector("[data-voy-detail]").dataset.voyDetail,stage);
        assert.equal(api.voyageSession().chapter,6+tier*4);
        assert.equal(api.voyageSession().mode,"story");
        assert.match(doc.querySelector("[data-voy-home]").getAttribute("aria-label"),/返回.*研修/);
        api.closeModal();
        doc.querySelector("[data-voy-home]").click();
        assert.equal(doc.querySelector(".hero-workshop").dataset.cultivationCard,"c01");
        assert.equal(api.currentWorkshop().trainingPanel,"breakthrough");
      }
    }
  }
  assert.deepEqual(calls,[]);
});

test("an unlocked material route submits only its server sweep intent and an old account cannot restore the cultivation view",async t=>{
  const {doc,api,state,calls}=breakthroughVoyageFixture(t);
  state.captain.level=150;state.girls.c01.level=150;state.girls.c01.training={grade:9,plus:2};
  state.cleared.v23s2=true;state.cleared.v23s3=true;state.stars.v23s3=3;
  api.openWorkshop("c01","training");api.selectTrainingPanel("breakthrough");
  doc.querySelector('[data-material-source="break_red_sigil"]').click();
  doc.querySelector('[data-material-destination="stage:v23s3"]').click();
  assert.equal(doc.querySelector("[data-voy-detail]").dataset.voyDetail,"v23s3");
  assert.equal(doc.querySelector("[data-voy-start]").disabled,false);
  assert.equal(doc.querySelector("[data-voy-sweep='3']").disabled,false);
  await doc.querySelector("[data-voy-sweep='3']").onclick();
  assert.deepEqual(calls,[["voyage_sweep",{item_id:"v23s3",count:3,choice:"2026-12-03"}]]);
  assert.equal(state.mats.break_red_sigil,undefined);assert.equal(state.stamina,120);
  api.Store.sessionEpoch++;
  doc.querySelector("[data-material-return]").click();
  assert.equal(doc.querySelector("#modal-mask").classList.contains("hidden"),true);
  assert.equal(doc.body.dataset.page,"page-stage");
  assert.equal(api.materialReturnLabel(),"");
});

test("Stage 2 shell: 5 primary tabs, subpage return bar, dynamic summon pill, stamina supply modal and rule sheet", async t => {
  const dom = new JSDOM(read("index.html"), { runScripts: "outside-only", url: "http://localhost/" });
  t.after(() => dom.window.close());
  const w = dom.window, doc = w.document, mutations = [];
  Object.assign(w, {
    GIRLS: [{ id: "c01", name: "龙音", rarity: "SSR", elem: "fire", img: "content/cards/c04/assets/portrait.webp" }],
    GACHA: { pitySSR: 90, cost1: 150, cost10: 1400, weightSSR: 0.025, weightSR: 0.15, weightR: 0.825 },
    GROWTH: { maxLevel: 150 },
    BAT: null, battleRunning: false, arenaTab: "ladder",
    SITE_ACCOUNT: { name: "星霜舰长", quota: 500000 },
    quotaToE: () => "12.5000",
    stopArenaPolling() {}, refreshModes() {}, renderModes() {}, renderBag() {}, renderShop() {}, renderArena() {},
    renderStage() {}, renderSquad() {}, renderGacha() {},
    SAVE: {
      stamina: 45, staminaMax: 120, token: 3200, gold: 88000, multi: 1, multiOn: false,
      pity: 10, totalPull: 10,
      captain: { level: 36, xp: 120 },
      progression: { permits: 14, marks: 9 },
      girls: { c01: { star: 3, level: 36 } },
      squad: ["c01"],
      mats: { trial_coin: 650, limited_ticket: 5, stamina_pack_60: 2 },
      daily: {
        date: "2026-12-06", tokenGained: 400,
        captain_log: { supplies: {}, claimed: {}, progress: {}, chests: {} },
      },
    },
    Store: {
      serverOK: true, connecting: false, sessionEpoch: 1, mutationBusy: false,
      ready: () => true,
      serverNow: () => Date.parse("2026-12-06T12:30:00+08:00"),
      profile: {
        name: "星霜舰长", user_id: 1001,
        captain_rules: {
          xp_base: 100, xp_step: 20,
          tasks: [{ id: "voyage", name: "主线出击", target: 1, points: 20 }],
          supplies: [{ id: "lunch", name: "午间营养餐", start: 11, end: 14, stamina: 60 }],
          chests: [],
        },
        market: { stamina_packs: { stamina_pack_30: 30, stamina_pack_60: 60 } },
        items: { items: { stamina_pack_60: { name: "60体力补给包" } } },
      },
      mutate: async (action, fields) => {
        mutations.push([action, JSON.parse(JSON.stringify(fields))]);
        return { drops: ["体力 +60"] };
      },
    },
  });
  w.eval(read(scriptPath("ui")) + "\n;\n" + read(scriptPath("captain")) + "\n;\n" + read(scriptPath("main")).replace(/boot\(\);\s*$/, ""));
  Object.assign(w, { renderStage() {}, renderSquad() {}, renderGacha() {}, renderHome() {} });

  // 1. Verify 5 primary bottom tabs + 9-grid quick launcher
  const navBtns = [...doc.querySelectorAll("#navbar .nav-btn")];
  assert.deepEqual(navBtns.map(b => [b.dataset.nav, b.querySelector(".nav-caption")?.textContent]), [
    ["page-home", "港湾"],
    ["page-squad", "伙伴"],
    ["page-gacha", "召唤"],
    ["page-stage", "出航"],
    ["page-captain", "补给"],
  ]);
  assert.equal(doc.querySelectorAll("#game-directory .ql-tile").length, 9);
  const launcher = doc.querySelector("#game-directory .quick-launcher-grid");
  assert.equal(launcher.querySelector('[data-nav="page-bounty"] b').textContent,"赏金竞技场");
  assert.match(launcher.querySelector('[onclick="openVoyage(\'resources\')"]').textContent,/资源副本/);
  assert.doesNotMatch(launcher.textContent,/人物图鉴|公会驻地/);
  const voyage = { port:"resources", mode:"hard" };
  w.voyageSession = () => voyage;
  w.openVoyage = port => { voyage.port = port; w.nav("page-stage"); };
  navBtns.find(button => button.dataset.nav === "page-stage").click();
  assert.deepEqual(voyage,{ port:"story", mode:"story" });

  // 2. Primary -> Subpage navigation toggles subpage return bar & exclusive currency
  w.nav("page-stage");
  assert.equal(doc.body.classList.contains("is-subpage"), false);
  assert.equal(doc.getElementById("subpage-bar").hidden, true);
  assert.equal(doc.getElementById("nav-supply-badge").hidden, false);
  w.SAVE.stamina = 1_000_000_000;
  w.renderTopbar();
  assert.equal(doc.getElementById("nav-supply-badge").hidden, true);
  w.SAVE.stamina = 45;

  w.nav("page-tower");
  assert.equal(doc.body.classList.contains("is-subpage"), true);
  assert.equal(doc.getElementById("subpage-bar").hidden, false);
  assert.equal(doc.getElementById("subpage-back-label").textContent, "‹ 返回出航");
  assert.equal(doc.getElementById("subpage-title").textContent, "试炼之塔");
  assert.equal(doc.getElementById("subpage-currency-label").textContent, "试炼币");
  assert.equal(doc.getElementById("subpage-currency-val").textContent, "650");

  // Rule sheet opens from subpage bar
  w.openCurrentPageRules(doc.getElementById("subpage-rule-btn"));
  assert.equal(doc.getElementById("modal-mask").classList.contains("hidden"), false);
  assert.match(doc.querySelector("#modal-box h3").textContent, /试炼之塔说明/);
  w.closeModal();

  // Back button restores last primary tab (`page-stage`)
  w.navigateBackFromSubpage();
  assert.equal(doc.body.dataset.page, "page-stage");
  assert.equal(doc.body.classList.contains("is-subpage"), false);
  assert.equal(doc.getElementById("subpage-bar").hidden, true);

  // 3. Dynamic summon capsule on `page-gacha`
  assert.equal(doc.getElementById("res-token-pill").hidden, false);
  assert.equal(doc.getElementById("res-summon-pill").hidden, true);
  w.nav("page-gacha");
  assert.equal(doc.getElementById("res-token-pill").hidden, true);
  assert.equal(doc.getElementById("res-summon-pill").hidden, false);
  assert.equal(doc.getElementById("res-summon-label").textContent, "招募券");
  assert.equal(doc.getElementById("res-summon-val").textContent, "14 · 限5");

  // 4. Stamina quick-supply modal submits server-authoritative intents only
  w.openStaminaSupplyModal(doc.getElementById("btn-stamina-plus"));
  assert.match(doc.querySelector("#modal-box h3").textContent, /体力快捷补给仓/);
  await w.claimQuickGalleyMeal("lunch");
  await w.useQuickStaminaPack("stamina_pack_60");
  assert.deepEqual(mutations, [
    ["captain_supply", { item_id: "2026-12-06:lunch" }],
    ["use_stamina_pack", { item_id: "stamina_pack_60" }],
  ]);
  assert.equal(w.SAVE.stamina, 45);
  assert.equal(w.SAVE.mats.stamina_pack_60, 2);
});
