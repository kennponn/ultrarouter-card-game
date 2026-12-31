const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

function setup(context, guild = null, hash = "") {
  const dom = new JSDOM('<body data-page="page-fleet"><button id="opener" data-rank-demo-launch>打开</button><section id="page-fleet"><div id="fleet-body"></div></section><div id="modal-box"></div></body>', { runScripts: "outside-only", url: `https://example.invalid/gacha/${hash}` });
  context.after(() => dom.window.close());
  const calls = [], reads = [], notices = [];
  const store = {
    ready: () => true, sessionEpoch: 1, profile: { user_id: 14, guild },
    refresh: async () => store.profile,
    mutate: async (action, fields) => { calls.push([action, JSON.parse(JSON.stringify(fields))]); return null; },
    api: async (url, method) => {
      assert.equal(method, "GET");
      const query = new URL(url, "https://example.invalid").searchParams;
      const board = query.get("board"), after = Number(query.get("after"));
      reads.push([board, after]);
      const entries = board === "directory" ? [{ name: after ? "后续" : "<img src=x>", members: 3, code: "00000002", value: 4 }] : [{ name: "藏家", mine: true, value: 7 }];
      return { board, entries, catalog_size: 28, star_limit: 156, member_limit: 10, my_name: "藏家", my_rank: 78, my_value: 7, next: board === "directory" && !after ? 12 : 0 };
    },
  };
  const window = dom.window;
  Object.assign(window, { Store: store, SITE: { ep: { fleet: "/api/user/gacha/fleet" } }, ELEM: {}, SAVE: { stamina: 90, squad: ["c01"] }, requireGame: () => true, renderTopbar() {}, toast: notice => notices.push(notice) });
  const ui = fs.readFileSync(path.join(__dirname, "../frontend/js/shared/ui.js"), "utf8");
  window.eval(ui.slice(ui.indexOf("function esc("), ui.indexOf("/* ---------- 页面路由")));
  window.eval(`${fs.readFileSync(path.join(__dirname, "../frontend/js/data/data.js"), "utf8")}\nwindow.GIRLS = GIRLS;`);
  window.eval(fs.readFileSync(path.join(__dirname, "../frontend/js/shared/reward-chests.js"), "utf8"));
  window.eval(fs.readFileSync(path.join(__dirname, "../frontend/js/features/harbor/fleet.js"), "utf8"));
  window.eval(fs.readFileSync(path.join(__dirname, "../frontend/js/features/rankings/rankings.js"), "utf8"));
  const document = window.document;
  window.showModal=html=>document.getElementById("modal-box").innerHTML=html;
  window.closeModal=()=>document.getElementById("modal-box").innerHTML="";
  const click = selector => {
    const target = document.querySelector(selector);
    assert.ok(target, selector);
    return target.closest("#fleet-rank-hall") ? window.fleetRankClick({ target }) : window.fleetClick({ target });
  };
  return { window, document, store, reads, calls, click, notices };
}

test("stale guild hall paints immediately but actions wait for reconfirmation, including after a failed read", async context => {
  const guild = { name: "旧港", code: "0000000E", members: [], harbor: {
    lines: [{ id: "charts", name: "海图", eligible: true }], beacons: [],
  } };
  const { window, document, store, calls, click } = setup(context, guild);
  let finish;
  store.refreshIfStale = () => store.profilePromise = new Promise(resolve => { finish = resolve; });
  const pending = window.renderFleet();
  const pane = document.getElementById("fleet-pane");
  assert.equal(pane.querySelector("h1").textContent, "旧港");
  assert.equal(pane.inert, true);
  await click('[data-fleet-act="supply"]');
  assert.deepEqual(calls, []);
  finish(null);
  await pending;
  assert.equal(pane.inert, false);
  assert.equal(pane.querySelector("h1"), null);
  store.profile = { user_id: 14, guild: { ...guild, name: "新港" } };
  await click('[data-fleet-act="refresh"]');
  assert.equal(pane.querySelector("h1").textContent, "新港");
  await click('[data-fleet-act="supply"]');
  assert.deepEqual(calls, [["guild_supply", { item_id: "charts" }]]);
});

test("guild hall 304 retains the preview nodes and an account change invalidates the old read", async context => {
  const { window, document, store } = setup(context, { name: "第一港", code: "0000000A", members: [] });
  const replies = [];
  store.refreshIfStale = () => store.profilePromise = new Promise(resolve => replies.push(resolve));
  const first = window.renderFleet();
  const title = document.querySelector(".hall-title-block h1");
  replies.shift()(store.profile);
  await first;
  assert.equal(document.querySelector(".hall-title-block h1"), title);
  assert.equal(document.getElementById("fleet-pane").inert, false);
  const old = window.renderFleet(), oldProfile = store.profile;
  store.sessionEpoch++;
  store.profile = { user_id: 15, guild: { name: "第二港", code: "0000000B", members: [] } };
  const current = window.renderFleet();
  replies[0](oldProfile);
  await old;
  assert.equal(document.getElementById("fleet-pane").inert, true);
  replies[1](store.profile);
  await current;
  assert.equal(document.querySelector(".hall-title-block h1").textContent, "第二港");
});

test("simultaneous directory reads share only the same account, revision and cursor", async context => {
  const { window, store, reads } = setup(context);
  await Promise.all([window.renderFleet(), window.renderFleet()]);
  assert.deepEqual(reads, [["directory", 0]]);
  const old = window.renderFleet();
  store.sessionEpoch++;
  await Promise.all([old, window.renderFleet()]);
  assert.equal(reads.length, 3);
  const before = window.renderFleet();
  store.revision = 2;
  await Promise.all([before, window.renderFleet()]);
  assert.equal(reads.length, 5);
});

test('pending applicants can withdraw the original request and cannot apply twice',async context=>{
  const {window,document,calls,click}=setup(context);
  window.SAVE.guild_request={id:'pending',code:'00000002',name:'晨光公会'};
  await window.renderFleet();
  assert.match(document.querySelector('.guild-admission').textContent,/晨光公会/);
  assert.equal(document.querySelector('[data-fleet-act="recruit"], [data-fleet-form]'),null);
  await click('[data-fleet-act="withdraw"]');
  assert.deepEqual(calls,[['guild_withdraw',{item_id:'00000002',choice:'pending'}]]);
});

test("directory shows safe public entries, pages by cursor, and posts only the join intent", async context => {
  const { window, document, reads, calls, click } = setup(context);
  await window.renderFleet();
  assert.deepEqual(reads, [["directory", 0]]);
  assert.equal(document.querySelector('#fleet-body img[src="x"]'), null);
  assert.ok(document.querySelector('#fleet-body .no-guild-hero').style.getPropertyValue('--hero-art').includes('assets/guild-v2/banner-crew-hall.webp'));
  assert.ok(document.querySelector('#fleet-body .no-guild-hero').style.getPropertyValue('--hero-art').includes('https://example.invalid/gacha/assets/guild-v2/banner-crew-hall.webp'),
    'custom-property image URLs must not resolve relative to the consuming stylesheet');
  assert.ok(document.getElementById("fleet-pane").textContent.includes("<img src=x>"));
  await click('[data-fleet-act="next"]');
  assert.deepEqual(reads.at(-1), ["directory", 12]);
  assert.equal(document.querySelector('[data-fleet-act="next"]').disabled, true);
  await click('[data-fleet-act="previous"]');
  await click('[data-fleet-act="recruit"]');
  assert.deepEqual(calls, [["guild_join", { item_id: "00000002" }]]);
  assert.equal(document.querySelector('[data-fleet-act="hall"]'), null);
  await window.openFleetRanking("power", document.getElementById("opener"));
  await click('[data-fleet-tab="collection"]');
  assert.match(document.querySelector(".fleet-standing").textContent, /第 78 名/);
  assert.match(document.querySelector(".rank-list").textContent, /25\.0%/);
  assert.match(document.querySelector(".rank-list").textContent, /7 \/ 28 张整卡/);
  assert.equal(document.querySelector('[data-fleet-tab="collection"]').getAttribute("aria-pressed"), "true");
});

test("cooperative commands use server eligibility and wait for confirmed grants", async context => {
  const guild = { name: "波港", leader_id: 14, code: "0000000E", listed: false, can_manage:true, members: [{ user_id: 14, name: "甲" }], boss_week: "2026-W48", boss_hp: 500, boss_max_hp: 24000,
    harbor: { score: 4, line_limit: 10, my_cargo: 1, lines: [{ id: "charts", name: "绘图", cost: "体力 5", done: 1, eligible: true }, { id: "lamps", name: "灯塔", cost: "结晶 2", done: 0, eligible: false }], beacons: [{ tier: 1, name: "浅湾", goal: 1, gold: 100, ore: 2, eligible: true }] } };
  const { window, document, click, calls } = setup(context, guild);
  await window.renderFleet();
  assert.equal(document.querySelector('[data-fleet-act="supply"][data-value="lamps"]').disabled, true);
  await click('[data-fleet-act="supply"][data-value="lamps"]');
  await click('[data-fleet-act="supply"][data-value="charts"]');
  await click('[data-fleet-act="claim"]');
  await click('[data-fleet-tab="members"]');
  await click('[data-fleet-act="listing"]');
  assert.deepEqual(calls, [["guild_supply", { item_id: "charts" }], ["guild_supply_claim", { count: 1 }], ["guild_listing", { enabled: true }]]);
  assert.equal(guild.harbor.lines[0].done, 1);
  assert.equal(guild.harbor.beacons[0].claimed, undefined);
});

test("power ranking shows the server's strongest team even when another team is active", async context => {
  const { window, document, store, click } = setup(context);
  store.api = async () => ({ board: "power", my_rank: 1, my_value: 48321, entries: [
    { name: "船长", mine: true, value: 48321, team: [{ id: "c04", level: 60, star: 6 }] },
  ] });
  await window.openFleetRanking("power", document.getElementById("opener"));
  assert.match(document.querySelector(".rank-standing").textContent, /48,321/);
  await click('[data-rank-row="0"]');
  const detail = document.getElementById("fleet-rank-detail");
  assert.match(detail.textContent, /最高战力编队/);
  assert.equal(detail.querySelector(".rank-faces img").alt, window.GIRLS.find(g => g.id === "c04").name);
  assert.match(detail.querySelector(".rank-faces").textContent, /Lv\.60/);
  assert.doesNotMatch(detail.querySelector(".rank-faces").textContent, /[★☆]/);
  assert.deepEqual(window.SAVE.squad, ["c01"]);
});

test("older rankings and late session responses cannot replace the current tab", async context => {
  const { window, document, click, store } = setup(context);
  await window.renderFleet();
  assert.equal(document.querySelector('[data-fleet-act="hall"]'), null);
  await window.openFleetRanking("power", document.getElementById("opener"));
  const immediate = store.api;
  let release;
  store.api = () => new Promise(done => { release = done; });
  const old = click('[data-fleet-tab="power"]');
  store.api = immediate;
  await click('[data-fleet-tab="collection"]');
  release({ board: "power", entries: [{ name: "过时榜单" }] });
  await old;
  assert.doesNotMatch(document.getElementById("fleet-rank-hall").textContent, /过时榜单/);
  store.api = () => new Promise(done => { release = done; });
  const outgoing = click('[data-fleet-tab="power"]');
  store.sessionEpoch++;
  release({ board: "power", entries: [{ name: "其他账号" }] });
  await outgoing;
  assert.doesNotMatch(document.getElementById("fleet-rank-hall").textContent, /其他账号/);
  window.closeFleetOfficial();
  assert.equal(document.getElementById("fleet-rank-hall"), null);
});

test("standalone demo uses only original local portraits, five boards, focusable details and a return path without a session", async context => {
  const { window, document, store, click, reads, calls } = setup(context, null, "#rank-demo-stars");
  store.ready = () => false;
  const opener = document.getElementById("opener"); opener.focus();
  window.fleetRankHash();
  const hall = document.getElementById("fleet-rank-hall");
  assert.equal(hall.dataset.rankBoard, "stars");
  assert.equal(hall.dataset.rankSource, "demo");
  assert.match(hall.querySelector("[data-rank-origin]").textContent, /演示榜/);
  assert.equal(hall.querySelectorAll(".rank-columns span").length, 4);
  assert.equal(hall.querySelectorAll(".rank-list [data-rank-row]").length, 8);
  for (const medal of [1,2,3]) assert.equal(hall.querySelector(`[data-medal="${medal}"]`).textContent, String(medal));
  assert.equal(hall.querySelectorAll('[data-rank-row="0"] .rank-faces img').length, 4);
  for (const image of hall.querySelectorAll("img")) {
    const src = image.getAttribute("src");
    assert.match(src, /^content\/cards\/c\d\d\/assets\/(?:[\w-]+\/)*[\w-]+\.webp$/);
    const card = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "content/cards", src.split("/")[2], "card.json"), "utf8"));
    assert.equal(src, card.img);
    if (image.closest(".rank-faces")) assert.equal(image.alt, card.name);
    assert.ok(fs.existsSync(path.join(__dirname, "..", src)));
  }
  assert.match(hall.querySelector(".rank-standing").textContent, /蓝檐回声/);
  await click('[data-rank-row="1"]');
  const detail = document.getElementById("fleet-rank-detail");
  assert.match(detail.textContent, /演示榜.*第 2 名/s);
  assert.equal(detail.querySelectorAll(".rank-faces img").length, 4);
  detail.dispatchEvent(new window.Event("cancel", { cancelable:true }));
  assert.equal(document.activeElement.dataset.rankRow, "1");
  for (const board of ["power", "collection", "guild", "arena", "stars"]) {
    await click(`[data-fleet-tab="${board}"]`);
    assert.equal(hall.dataset.rankBoard, board);
    assert.equal(hall.querySelector(`[data-fleet-tab="${board}"]`).getAttribute("aria-pressed"), "true");
  }
  hall.querySelector('[data-fleet-tab="stars"]').dispatchEvent(new window.KeyboardEvent("keydown", { key:"Home", bubbles:true }));
  assert.equal(document.activeElement.dataset.fleetTab, "power");
  assert.equal(hall.dataset.rankBoard, "power");
  await click('[data-rank-action="back"]');
  assert.equal(document.activeElement, opener);
  assert.equal(window.location.hash, "");
  assert.deepEqual(reads, []); assert.deepEqual(calls, []);
});

test("empty and unavailable live rankings offer an explicit demo, never filling or mutating the real board", async context => {
  const { window, document, store, calls, click } = setup(context);
  let reads = 0;
  store.api = async () => { reads++; return { board:"stars", entries:[], star_limit:156, my_rank:0, my_value:0 }; };
  await window.openFleetRanking("stars", document.getElementById("opener"));
  const hall = document.getElementById("fleet-rank-hall");
  assert.equal(hall.dataset.rankSource, "live");
  assert.match(hall.textContent, /暂无上榜记录/);
  assert.equal(hall.querySelectorAll(".rank-row").length, 0);
  await click('[data-rank-action="demo"]');
  assert.equal(hall.dataset.rankSource, "demo"); assert.equal(reads, 1);
  store.api = async () => { reads++; throw new Error("暂离线"); };
  await click('[data-rank-action="source"]');
  assert.match(hall.textContent, /暂未取得正式榜/);
  assert.equal(hall.querySelectorAll(".rank-row").length, 0);
  await click('[data-rank-action="demo"]');
  window.closeFleetOfficial();
  assert.equal(hall.dataset.rankSource, "demo");
  assert.equal(hall.querySelector('[data-rank-action="source"]').hidden, true);
  assert.equal(reads, 2); assert.deepEqual(calls, []);
});

function upgradedGuild() {
  return {
    name: "测试母港", leader_id: 14, code: "0000000E", level: 3, xp: 250, next_xp: 450,
    member_limit: 20, coins: 160, role: "leader", can_assign: true, can_manage: true,
    boss_week: "2026-W48", attempts_today: 0, attempt_limit: 2,
    members: [{ user_id: 14, name: "会长", role: "leader" }, { user_id: 22, name: "<img src=x>", role: "member" }],
    raid_stages: [
      { stage: 1, name: "守卫", required_level: 1, hp: 900, max_hp: 24000, active: true, unlocked: true, participated: true, token: 40, material: "mat_sr", material_count: 3, coins: 60, gold: 250 },
      { stage: 6, name: "禁潮巡卫", required_level: 2, hp: 98000000, max_hp: 98000000, unlocked: true, afflictions: ["silence", "slow"], description: "禁魔：禁止释放怒气技能 1 次行动，保留怒气，可净化。", damage_ranking: [{rank:1,user_id:22,name:"第二副本贡献者",damage:12000,attempts:1,member:true}], resources: {training_ink:40}, coins:400 },
      { stage: 2, name: "统领", required_level: 3, hp: 60000, max_hp: 60000, unlocked: true, token: 70, material: "mat_ssr", material_count: 2, coins: 90 },
      { stage: 3, name: "主宰", required_level: 5, hp: 120000, max_hp: 120000, unlocked: false, token: 110, material: "mat_ssr", material_count: 4, coins: 140 },
    ],
    shop: [{ id: "tokens", name: "代币补给", level: 1, cost: 80, resource: "token", amount: 40, limit: 3, remaining: 3, unlocked: true, can_buy: true }],
  };
}

test("guild tabs expose capacity, server shop eligibility and exact appointment intents", async context => {
  const guild = upgradedGuild();
  const { window, document, click, calls } = setup(context, guild);
  await window.renderFleet();
  assert.match(document.querySelector(".hall-hero").textContent, /2\/20/);
  await click('[data-fleet-tab="shop"]');
  await click('[data-fleet-act="shop"]');
  assert.deepEqual(calls.at(-1), ["guild_shop", { item_id: "tokens" }]);
  assert.equal(guild.coins, 160, "no optimistic debit");
  await click('[data-fleet-tab="members"]');
  assert.equal(document.querySelector('.crew-card-grid img[src="x"],.crew-card-grid script'), null);
  await click('[data-fleet-act="member"][data-value="22"]');
  await click('[data-fleet-act="role"][data-value="22:deputy"]');
  window.closeModal();
  assert.deepEqual(calls.at(-1), ["guild_role", { opponent_id: 22, item_id: "deputy" }]);
  guild.can_assign = false; guild.can_manage = false; guild.role = "member";
  await window.fleetLoad();
  assert.equal(document.querySelector('[data-fleet-act="role"]'), null);
  assert.equal(document.querySelector('[data-fleet-act="listing"]'), null);
});

test("guild challenge starts server replay after confirmation and deduplicates rapid clicks", async context => {
  const { window, document, store, click } = setup(context, upgradedGuild());
  const started = [];
  store.serverNow = () => 5000;
  window.resumeBattle = async (...args) => started.push(args);
  await window.renderFleet();
  await click('[data-fleet-tab="raid"]');
  let release, posts = 0;
  store.mutate = () => { posts++; return new Promise(resolve => { release = resolve; }); };
  const waiting = click('[data-fleet-act="attack"]');
  await click('[data-fleet-act="attack"]');
  assert.equal(posts, 1);
  assert.equal(started.length, 0);
  const receipt = { stage: 1, stage_name: "守卫", damage: 50, report: { duration_ms: 1000, events: [{kind:"wave",wave:0,duration_ms:1000}] } };
  release({ guild_battle: receipt, drops: [] });
  await waiting;
  assert.equal(started.length, 1);
  assert.equal(started[0][0].guild_battle, receipt);
  assert.equal(started[0][0].result, receipt.report);
  assert.equal(started[0][0].ready_at, 6000);
  assert.equal(started[0][1], false);
  assert.equal(document.querySelectorAll(".raid-stage-card").length, 4);
});

test("a confirmed guild raid without animation frames keeps the settlement and its stats", async context => {
  const guild = upgradedGuild();
  const { window, document, store, click } = setup(context, guild);
  window.eval(fs.readFileSync(path.join(__dirname, "../frontend/js/features/battle/battle.js"), "utf8"));
  window.resumeBattle = () => assert.fail("must not start an empty replay");
  await window.renderFleet();
  await click('[data-fleet-tab="raid"]');
  store.mutate = async () => ({guild, guild_battle:{stage:1, stage_name:"守卫", damage:77, boss_hp:100, boss_max_hp:200,
    report:{events:[], stats:{cards:[[{name:"甲",damage:77}],[{name:"乙",taken:77}]]}}}});
  await click('[data-fleet-act="attack"]');
  const panel = document.querySelector(".raid-receipt-panel");
  assert.equal(panel.querySelector(":scope > strong").textContent, "77");
  assert.equal(panel.querySelector('[onclick*="replaySettledBattle"]'), null);
  window.toggleBattleStats(panel.querySelector(".battle-stats-switch > button"));
  assert.equal(panel.querySelector(".bt-damage output").textContent, "77");
});

test("players choose any unlocked raid using its stable ID and the selected raid keeps its own ranking", async context => {
  const guild = upgradedGuild(), { window, document, click, calls } = setup(context, guild);
  await window.renderFleet(); await click('[data-fleet-tab="raid"]');
  assert.equal(document.querySelector("[data-guild-raid-focus]").dataset.guildRaidFocus, "1");
  assert.equal(guild.raid_stages[0].cleared, undefined);
  await click('[data-fleet-act="raidSelect"][data-value="6"]');
  assert.equal(document.querySelector("[data-guild-raid-focus]").dataset.guildRaidFocus, "6");
  assert.equal(document.querySelector('[data-fleet-act="attack"]').dataset.value, "6");
  assert.equal(document.querySelector('[data-fleet-act="attack"]').disabled, false, "Lv2 can be attacked before Lv1 is cleared");
  assert.match(document.querySelector(".guild-damage-board").textContent, /第二副本贡献者/);
  assert.match(document.querySelector(".raid-boss-stage").textContent, /保留怒气，可净化/);
  assert.equal(document.querySelectorAll("[data-guild-affliction]").length, 2);
  const stamina = window.SAVE.stamina;
  await click('[data-fleet-act="attack"]');
  assert.deepEqual(calls.at(-1), ["guild_attack", {count:6}]);
  assert.equal(window.SAVE.stamina, stamina);
  await window.fleetLoad(true);
  assert.equal(document.querySelector("[data-guild-raid-focus]").dataset.guildRaidFocus, "6", "profile refresh keeps the selected stable ID");
  await click('[data-fleet-act="raidSelect"][data-value="2"]');
  assert.equal(document.querySelector('[data-fleet-act="attack"]').disabled, false);
  await click('[data-fleet-act="attack"]');
  assert.deepEqual(calls.at(-1), ["guild_attack", {count:2}], "Lv3 sends ID2, not display position3");
  assert.doesNotMatch(document.querySelector(".raid-boss-stage").textContent, /第二副本贡献者/);
});

test("locked, cleared, exhausted and stale raid controls cannot submit an attack", async context => {
  const guild = upgradedGuild(), { window, document, click, calls } = setup(context, guild);
  await window.renderFleet(); await click('[data-fleet-tab="raid"]');
  await click('[data-fleet-act="raidSelect"][data-value="3"]');
  assert.equal(document.querySelector('[data-fleet-act="attack"]').disabled, true);
  assert.match(document.querySelector('[data-fleet-act="attack"]').textContent, /Lv.5/);
  await click('[data-fleet-act="attack"]');
  const forged = document.createElement("button");
  forged.dataset.fleetAct = "attack";
  for (const value of ["3", "999", "0", "NaN"]) {
    forged.dataset.value = value;
    await window.fleetClick({target:forged});
  }
  await click('[data-fleet-act="raidSelect"][data-value="6"]');
  const stale = document.querySelector('[data-fleet-act="attack"]');
  guild.raid_stages[1].unlocked = false;
  await window.fleetClick({target:stale});
  guild.raid_stages[1].unlocked = true; guild.raid_stages[1].cleared = true;
  await window.fleetClick({target:stale});
  guild.raid_stages[1].cleared = false; guild.attempts_today = 2;
  await window.fleetClick({target:stale});
  guild.attempts_today = 0; window.SAVE.stamina = 9;
  await window.fleetClick({target:stale});
  window.SAVE.stamina = 90; window.SAVE.squad = [];
  await window.fleetClick({target:stale});
  assert.deepEqual(calls, []);
});

test("a guild battle response from an old account cannot start playback", async context => {
  const { window, store, click } = setup(context, upgradedGuild());
  let release, started = 0;
  store.serverNow = () => 1;
  window.resumeBattle = async () => { started++; };
  await window.renderFleet(); await click('[data-fleet-tab="raid"]');
  store.mutate = () => new Promise(resolve => { release = resolve; });
  const waiting = click('[data-fleet-act="attack"]');
  store.sessionEpoch++;
  release({ guild_battle: { report: { duration_ms: 1000 } } });
  await waiting;
  assert.equal(started, 0);
});

test("shop quantity edits keep the other offer and navigation intact until server confirmation", async context => {
  const guild = upgradedGuild();
  guild.shop.push({...guild.shop[0], id:"ore", resource:"forge_ore", name:"星锻矿箱"});
  const {window, document, click, calls} = setup(context, guild);
  await window.renderFleet();
  const dock = document.querySelector('[data-guild-target="shop"]');
  await click('[data-fleet-tab="shop"]');
  const otherOffer = document.querySelector('[data-fleet-act="shop"][data-value="ore"]');
  await click('[data-fleet-act="shopQty"][data-value="tokens:+1"]');
  assert.equal(document.querySelector('[data-guild-target="shop"]'), dock);
  assert.equal(document.querySelector('[data-fleet-act="shop"][data-value="ore"]'), otherOffer);
  assert.match(document.querySelector('[data-fleet-act="shop"][data-value="tokens"]').textContent, /160.*80/);
  assert.equal(calls.length, 0);
  await click('[data-fleet-act="shop"][data-value="tokens"]');
  assert.deepEqual(calls, [["guild_shop", {item_id:"tokens", count:2}]]);
  assert.equal(guild.coins, 160);
});

test("member search only changes visibility for an unchanged order", async context => {
  const {window, document, click} = setup(context, upgradedGuild());
  await window.renderFleet();
  await click('[data-fleet-tab="members"]');
  const members = document.getElementById("guild-members");
  const observer = new window.MutationObserver(() => {});
  observer.observe(members, {childList:true});
  document.getElementById("member-search").value="会长";
  window.fleetFilterMembers();
  assert.equal(observer.takeRecords().length, 0);
  assert.equal(members.querySelectorAll("article:not([hidden])").length, 1);
  observer.disconnect();
});

test("the recruitment board keeps the member's own harbor distinct without join controls", async context => {
  const {window, document} = setup(context, upgradedGuild());
  document.getElementById("fleet-body").innerHTML = window.fleetBoardMarkup({
    entries:[{mine:true,name:"<i>母港</i>",members:3,member_limit:10,code:"0000000E",value:42}]
  });
  const row = document.querySelector(".directory-guild-card.is-mine");
  assert.match(row.textContent, /<i>母港<\/i>我的母港/);
  assert.equal(document.querySelector('[data-fleet-form],[data-fleet-act="recruit"]'), null);
  assert.ok(document.querySelector('[data-fleet-act="listing"]'));
});

test("guild sweep keeps allied totals in settlement order", async context => {
  const guild = upgradedGuild();
  const { window, store, document } = setup(context, guild);
  const combat = fs.readFileSync(path.join(__dirname, "../frontend/js/features/battle/battle.js"), "utf8");
  window.eval(combat + "\nwindow.battleStatsMarkup = battleStatsMarkup; window.toggleBattleStats = toggleBattleStats;");
  await window.renderFleet();
  const battles = [120, 80].map((damage,i) => ({
    stage:1, stage_name:"守卫", damage, boss_hp:i ? 700 : 780, boss_max_hp:24000,
    report:{stats:{cards:[[{name:"甲",damage:damage+10}],[{name:"守卫",damage:i+1}]]}}
  }));
  let count = 0;
  store.mutate = async (action, fields, options) => {
    assert.equal(action, "guild_attack");
    assert.equal(fields.count, 1);
    assert.equal(options.guildStatsOnly, true);
    return {guild, guild_battle:battles[count++]};
  };
  await window.fleetSweep(1);
  const panel = document.querySelector(".raid-receipt-panel");
  assert.equal(count, 2);
  assert.equal(panel.querySelector(":scope > strong").textContent, "200");
  const buttons = [...panel.querySelectorAll(".battle-stats-switch > button")];
  assert.equal(buttons.length, 2);
  buttons.forEach(b => {window.toggleBattleStats(b);window.toggleBattleStats(b);});
  assert.deepEqual([...panel.querySelectorAll(".battle-totals summary")].map(e=>e.textContent),
    ["第 1 场 · 有效伤害 120 · 我方战斗统计","第 2 场 · 有效伤害 80 · 我方战斗统计"]);
  assert.deepEqual([...panel.querySelectorAll(".bt-damage output")].map(e=>e.textContent),["130","90"]);
  window.showGuildRaidResult(battles[0]);
  window.toggleBattleStats(document.querySelector(".battle-stats-switch > button"));
  assert.equal(document.querySelectorAll(".battle-totals").length, 1);
  assert.equal(document.querySelector(".battle-totals summary").textContent, "我方战斗统计");
});
