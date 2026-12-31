const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const clone = value => JSON.parse(JSON.stringify(value));
const market = JSON.parse(fs.readFileSync(path.join(__dirname, "../backend/model/catalogs/gacha_market.json"), "utf8"));
function fixture() {
  const squad = [{ id: "c01", level: 40, star: 3 }];
  const player = { id: 2, rank: 50, best_rank: 40, name: "<对手>", guild_name: "<海风公会>", power: 12345, squad, defense: { guild: { name: "旧快照公会" } } };
  return {
    me: { id: 1, rank: 101, best_rank: 20, guild_name: "晨星", power: 5000, squad, cooldown_until: 0 },
    best_rank: 20, remaining: 5, limit: 5, total: 101, server_now: 1000, next_settlement: 10000000, next_reset: 20000000,
    opponents: [player], board: [player], history: [],
    rewards: clone(market.ladder_rewards),
    best_rewards: [{ max_rank: 100, token: 200 }, { max_rank: 50, token: 400 }, { max_rank: 20, token: 600 }, { max_rank: 10, token: 1000 }, { max_rank: 3, token: 1500 }, { max_rank: 1, token: 2500 }].map(tier => ({ ...tier, claimed: false, can_claim: tier.max_rank >= 20, delivered_at: 0 })),
    mail: [{ day: "2026-11-27", kind: "daily", rank: 101, token: 50, materials: { mat_r: 30, mat_sr: 15, mat_ssr: 3 }, settled_at: 1000, delivered_at: 1010, claimed: false }],
  };
}
function harness(context) {
  const dom = new JSDOM('<body data-page="page-arena"><div id="arena-summary"></div><div id="arena-body"></div><div id="modal-box"></div></body>', { runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window, calls = [], shown = [], watched = [], notices = [], reads = [];
  context.after(() => w.close());
  w.arenaTab = "ladder"; w.arenaQueueVersion = 0; w.arenaPollTimer = 0;
  w.lastArenaResult = null; w.lastArenaEpoch = 0;
  w.SAVE = { squad: ["c01"], power: 9999, token: 12, gold: 55, mats: { arena_challenge_ticket: 2 }, mailbox: { messages: [] } };
  w.SITE_ACCOUNT = { name: "旅人" };
  w.SITE = { ep: { ladder: "/ladder", ladderReplay: "/ladder/replay" } };
  w.GIRLS = [{ id: "c01", name: "伙伴", img: "portrait.webp" }];
  w.MATS = { mat_r: { name: "微光结晶" }, mat_sr: { name: "元素结晶" }, mat_ssr: { name: "星屑" } };
  w.esc = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  w.requireGame = () => w.Store.ready();
  w.arenaSquadHTML = () => '<span class="fixture-squad">当前阵容</span>';
  w.arenaOwnSquad = () => [];
  w.arenaSquadIds = () => w.SAVE.mode_squads?.arena || w.SAVE.squad;
  w.arenaSquadPower = () => w.SAVE.power;
  w.bindStageRail = rail => { rail.dataset.bound = 'true'; };
  w.showModal = html => { shown.push(html); w.document.getElementById("modal-box").innerHTML = html; };
  w.closeModal = () => { w.document.getElementById("modal-box").innerHTML = ""; };
  w.playArenaResult = w.showArenaResult = result => shown.push(result);
  w.watchArenaResult = () => { watched.push(w.lastArenaResult); w.document.body.dataset.page = "page-battle"; };
  w.renderTopbar = () => {};
  w.renderArena = async () => { reads.push("render-arena"); };
  w.toast = message => notices.push(message);
  w.openHarborMail = () => { w.document.body.dataset.page = "page-mail"; };
  w.openGameMarket = shop => { reads.push("market:" + shop); w.document.body.dataset.page = "page-shop"; };
  w.setTimeout = () => 0;
  w.Store = { sessionEpoch: 4, authUserId: 1, ready: () => true, serverNow: () => 1000, profile: { market: clone(market) },
    refresh: async () => { reads.push("profile"); return {}; },
    api: async () => { reads.push("ladder"); return fixture(); },
    mutate: async (action, fields) => { calls.push({ action, ...clone(fields) }); return {}; } };
  w.eval(fs.readFileSync(path.join(__dirname, "../frontend/js/features/arena/ladder.js"), "utf8") + `
    window.__ladder = { paintLadder, paintLadderBoard, paintLadderRewards, paintLadderSummary,
      previewLadderOpponent, submitLadderChallenge, ladderAction, claimLadderBest, replayLadder, renderLadder, showLadderRules,
      tickLadderClock, openLadderTicketShop, filterLadderRecords, confirmLadderDefense, confirmLadderLeave,
      setData(value) { ladderData = value; ladderSampledAt = performance.now(); },
      get data() { return ladderData; }
    };
  `);
  const api = w.__ladder; api.setData(fixture());
  return { w, api, document: w.document, calls, shown, watched, notices, reads };
}

test('all five recommended opponents remain reachable and rankings stay read-only', context => {
  const h = harness(context), {data} = h.api;
  data.opponents = Array.from({length:5}, (_,i) => ({...data.opponents[0],id:i+2,rank:i+1}));
  data.board = data.opponents;
  h.api.paintLadder();
  assert.equal(h.document.querySelectorAll('[data-ladder-challenge]').length, 5);
  assert.equal(h.document.querySelector('.duel-cards').dataset.bound, 'true');
  assert.equal(h.document.querySelector('.duel-portrait img').getAttribute('src'), 'portrait.webp');
  h.api.paintLadderBoard();
  assert.equal(h.document.querySelectorAll('.duel-card').length, 3);
  assert.equal(h.document.querySelectorAll('.arena-row').length, 5);
  assert.equal(h.document.querySelector('[data-ladder-challenge]'), null);
  assert.deepEqual(h.calls, []);
});

test('ladder history distinguishes an empty filter from a first challenge', context => {
  const h = harness(context);
  h.w.arenaTab = 'ladder-records';
  h.api.paintLadder();
  assert.match(h.document.querySelector('.duel-empty').textContent, /前往挑战/);
  h.api.data.history = [{attacker_id:1, defender_id:3, attacker_name:'<我>', defender_name:'<对手>', attack_win:true, attacker_before:99, attacker_after:58, played_at:1000, id:'invalid'}];
  h.api.filterLadderRecords('defense');
  assert.match(h.document.querySelector('.duel-empty').textContent, /查看全部/);
  h.api.filterLadderRecords('attack');
  const record = h.document.querySelector('.ladder-record');
  assert.match(record.textContent, /<我> → <对手>/);
  assert.match(record.textContent, /#99 → #58/);
  assert.equal(record.querySelector('button').disabled, true);
  assert.deepEqual(h.calls, []);
});

test('defense and withdrawal require separate confirmation before sending an intent', context => {
  const h = harness(context);
  h.api.confirmLadderDefense();
  assert.ok(h.document.querySelector('.duel-confirm.defend .fixture-squad'));
  assert.match(h.document.querySelector('.duel-confirm button:last-child').getAttribute('onclick'), /ladder_defense/);
  h.api.confirmLadderLeave();
  assert.equal(h.document.querySelector('.duel-confirm .fixture-squad'), null);
  assert.match(h.document.querySelector('.duel-confirm button:last-child').getAttribute('onclick'), /ladder_leave/);
  assert.deepEqual(h.calls, []);
});

test("historical tiers offer server-approved direct collection while daily rewards remain in the inbox", context => {
  const h = harness(context);
  h.api.paintLadderRewards();
  assert.equal(h.document.querySelectorAll(".ladder-best-tier").length, 6);
  assert.equal(h.document.querySelectorAll(".ladder-best-tier.is-reached").length, 3);
  assert.match(h.document.getElementById("arena-body").textContent, /2500/);
  assert.match(h.document.querySelector(".ladder-delivery-state").textContent, /已寄至邮箱/);
  assert.ok(h.document.querySelector('[onclick="openHarborMail()"]'));
  assert.equal(h.document.querySelectorAll('[data-ladder-best]:not(:disabled)').length, 3);
  assert.match(h.document.querySelector('[data-ladder-best="100"]').textContent, /领取代币/);
  assert.equal(h.document.querySelector('[onclick*="claimLadderMail"], [onclick*="ladder_claim"]'), null);
  assert.equal(h.w.SAVE.token, 12, "displaying entitlements cannot award local tokens");
  h.api.data.me = null;
  h.api.paintLadderRewards(); h.api.paintLadderSummary();
  assert.match(h.document.getElementById("arena-summary").textContent, /#20/, "retired players retain the server's historical best");
  assert.equal(h.document.querySelectorAll(".ladder-best-tier.is-reached").length, 3);
  assert.equal(h.document.querySelectorAll('[data-ladder-best]:not(:disabled)').length, 3);
});

test("new daily coin tiers and old issued mail display their own server amounts without granting inventory", context => {
  const h = harness(context), before = clone(h.w.SAVE);
  h.api.data.mail[0] = { ...h.api.data.mail[0], rank: 50, token: 120, arena_coin: 55, limited_ticket: 2, materials: { mat_r: 60, mat_sr: 30, mat_ssr: 8 } };
  h.api.paintLadderRewards();
  const tiers = [...h.document.querySelectorAll(".ladder-reward-tier")];
  assert.equal(tiers.length, 6);
  for (const [index, amount] of [200, 170, 140, 110, 80, 60].entries()) {
    assert.match(tiers[index].textContent, new RegExp(`竞技场币\\s*×${amount}(?!\\d)`));
    assert.match(tiers[index].textContent, new RegExp(`限定券\\s*×${[7, 4, 3, 2, 1, 1][index]}(?!\\d)`));
  }
  assert.match(tiers[0].textContent,/120体力礼包\s*×3/);
  for (const tier of tiers.slice(1)) assert.doesNotMatch(tier.textContent,/体力礼包/);
  const oldMail = h.document.querySelector(".ladder-mail").textContent;
  assert.match(oldMail, /竞技场币\s*×55(?!\d)/);
  assert.doesNotMatch(oldMail, /竞技场币\s*×110(?!\d)/);
  assert.equal(h.api.data.mail[0].arena_coin, 55);
  assert.deepEqual(clone(h.w.SAVE), before);
  assert.deepEqual(h.calls, []);
});

test("arena rules read challenge coin rates from the current server profile", context => {
  const h = harness(context);
  h.api.showLadderRules();
  assert.match(h.document.getElementById("modal-box").textContent, /胜利获得 15 竞技场币，失败获得 15 竞技场币/);
  h.w.Store.profile.market.challenge_win = 29;
  h.w.Store.profile.market.challenge_loss = 19;
  h.api.showLadderRules();
  const rules = h.document.getElementById("modal-box").textContent;
  assert.match(rules, /胜利获得 29 竞技场币，失败获得 19 竞技场币/);
  assert.match(rules, /竞技场币、限定券、代币/);
  assert.doesNotMatch(rules, /24 竞技场币|15 竞技场币/);
  delete h.w.Store.profile;
  h.api.showLadderRules();
  assert.match(h.document.getElementById("modal-box").textContent, /主动挑战胜负均可获得竞技场币/);
  assert.deepEqual(h.calls, []);
});

test("direct tier collection sends only its exact key and waits for the server before marking claimed", async context => {
  const h = harness(context);
  let resolve;
  h.w.Store.mutate = (action, fields) => { h.calls.push({ action, ...clone(fields) }); return new Promise(done => { resolve = done; }); };
  h.api.paintLadderRewards();
  const before = clone(h.w.SAVE);
  const pending = h.api.claimLadderBest(100, 4);
  await h.api.claimLadderBest(100, 4);
  assert.deepEqual(h.calls, [{ action: "ladder_best_claim", item_id: "best:100" }]);
  assert.equal(h.document.querySelector('[data-ladder-best="100"]').disabled, true);
  assert.equal(h.api.data.best_rewards[0].claimed, false);
  assert.deepEqual(clone(h.w.SAVE), before);
  resolve({ drops: ["历史前100名 · 代币 ×200"] }); await pending;
  assert.equal(h.api.data.best_rewards[0].claimed, true);
  assert.equal(h.api.data.best_rewards[0].can_claim, false);
  assert.match(h.document.querySelector('[data-ladder-best="100"]').textContent, /已领取/);
  assert.equal(h.document.querySelector('[data-ladder-best="100"]').disabled, true);
  assert.match(h.notices.at(-1), /代币 ×200/);
  await h.api.claimLadderBest(100, 4);
  assert.equal(h.calls.length, 1);
});

test("denied, legacy, forged and stale historical rewards cannot send a claim", async context => {
  const h = harness(context);
  h.api.data.best_rewards[0].delivered_at = 999;
  h.api.data.best_rewards[1].claimed = true;
  h.api.data.best_rewards[2].can_claim = false;
  h.api.paintLadderRewards();
  assert.match(h.document.querySelector('.ladder-best-tier').textContent, /查看原奖励邮件/);
  assert.equal(h.document.querySelectorAll('[data-ladder-best]:not(:disabled)').length, 0);
  for (const rank of [100, 50, 20, 10, 2, "100"]) await h.api.claimLadderBest(rank, 4);
  h.api.data.best_rewards[2].can_claim = true;
  await h.api.claimLadderBest(20, 3);
  assert.deepEqual(h.calls, []);
  assert.equal(h.w.SAVE.token, 12);
});

test("failed collection remains retryable and stale responses cannot mark a new account's tiers", async context => {
  const h = harness(context);
  h.api.paintLadderRewards();
  h.w.Store.mutate = async () => null;
  await h.api.claimLadderBest(100, 4);
  assert.equal(h.api.data.best_rewards[0].claimed, false);
  assert.equal(h.document.querySelector('[data-ladder-best="100"]').disabled, false);
  let resolve;
  h.w.Store.mutate = () => new Promise(done => { resolve = done; });
  const pending = h.api.claimLadderBest(100, 4);
  h.w.Store.sessionEpoch++;
  h.api.setData(fixture());
  resolve({}); await pending;
  assert.equal(h.api.data.best_rewards[0].claimed, false);
  assert.deepEqual(h.notices, []);
});

test("opponents, board and previews show escaped live guild names", context => {
  const h = harness(context);
  h.api.paintLadder();
  assert.equal(h.document.querySelector(".ladder-opponent .ladder-guild").textContent, "<海风公会>");
  assert.equal(h.document.querySelector(".ladder-opponent .ladder-guild").children.length, 0);
  assert.doesNotMatch(h.document.getElementById("arena-body").textContent, /旧快照公会/);
  h.api.paintLadderBoard();
  assert.equal(h.document.querySelector(".arena-player .ladder-guild").textContent, "<海风公会>");
  h.api.previewLadderOpponent(2, true);
  assert.equal(h.document.querySelector("#modal-box .ladder-guild").textContent, "<海风公会>");
  h.api.data.opponents[0].guild_name = "";
  h.api.paintLadder();
  assert.equal(h.document.querySelector(".ladder-opponent .ladder-guild").textContent, "未加入公会");
});

test("confirming a challenge enters battle once before any result dialog or rank refresh", async context => {
  const h = harness(context);
  let resolve;
  h.w.Store.mutate = (action, fields) => { h.calls.push({ action, ...clone(fields) }); return new Promise(done => { resolve = done; }); };
  h.api.paintLadder(); h.api.previewLadderOpponent(2, true);
  assert.match(h.document.querySelector("[data-ladder-challenge]").textContent, /免费/);
  assert.match(h.document.querySelector("[data-ladder-submit]").textContent, /免费/);
  assert.match(h.document.getElementById("modal-box").textContent, /免费机会，挑战券会保留/);
  const shownBefore = h.shown.length, before = clone(h.w.SAVE);
  const pending = h.api.submitLadderChallenge();
  await h.api.submitLadderChallenge();
  assert.deepEqual(h.calls, [{ action: "ladder_challenge", opponent_id: 2, count: 50 }]);
  assert.equal(h.document.querySelector("[data-ladder-submit]").disabled, true);
  assert.deepEqual(clone(h.w.SAVE), before);
  const result = { ladder: true, win: true, own_before: 101, own_after: 50, report: { duration_ms: 8000 } };
  resolve({ ladder: result }); await pending;
  assert.equal(h.document.body.dataset.page, "page-battle");
  assert.equal(h.shown.length, shownBefore, "no victory dialog is shown before playback");
  assert.deepEqual(h.watched, [result]);
  assert.equal(h.w.lastArenaEpoch, 4);
  assert.deepEqual(h.reads, [], "the rank page is not refreshed to reveal the result first");
});

test("ticket challenge is available after free attempts and only the server can consume its ticket", async context => {
  const h = harness(context);
  h.api.data.remaining = 0;
  h.api.paintLadder(); h.api.previewLadderOpponent(2, true); h.api.tickLadderClock();
  assert.equal(h.document.querySelector("[data-ladder-challenge]").disabled, false);
  assert.equal(h.document.querySelector("[data-ladder-submit]").disabled, false);
  assert.match(h.document.querySelector("[data-ladder-submit]").textContent, /1 张挑战券/);
  assert.match(h.document.getElementById("modal-box").textContent, /本次消耗 1 张挑战券/);
  assert.equal(h.document.querySelector("[data-ladder-ticket-shop]").hidden, true);
  let resolve;
  const before = clone(h.w.SAVE);
  h.w.Store.mutate = (action, fields) => { h.calls.push({ action, ...clone(fields) }); return new Promise(done => { resolve = done; }); };
  const pending = h.api.submitLadderChallenge();
  await h.api.submitLadderChallenge();
  assert.deepEqual(h.calls, [{ action: "ladder_challenge", opponent_id: 2, count: 50 }]);
  assert.deepEqual(clone(h.w.SAVE), before, "the request contains no cost override and does not deduct locally");
  assert.equal(h.document.querySelector("[data-ladder-submit]").disabled, true);
  h.w.SAVE.mats.arena_challenge_ticket = 1; // Profile applied by the authoritative receipt.
  const result = { ladder: true, win: false, arena_coin: 15, own_before: 101, own_after: 101, report: { duration_ms: 8000 } };
  resolve({ ladder: result }); await pending;
  assert.equal(h.w.SAVE.mats.arena_challenge_ticket, 1, "the UI must not subtract a second ticket");
  assert.deepEqual(h.watched, [result]);
});

test("no free attempts and no tickets disable challenge and confirmation with a working shop link", async context => {
  const h = harness(context);
  h.api.data.remaining = 0; h.w.SAVE.mats.arena_challenge_ticket = 0;
  h.api.paintLadder(); h.api.previewLadderOpponent(2, true); h.api.tickLadderClock();
  assert.equal(h.document.querySelector("[data-ladder-challenge]").disabled, true);
  assert.equal(h.document.querySelector("[data-ladder-submit]").disabled, true);
  assert.match(h.document.querySelector("[data-ladder-submit]").textContent, /挑战券不足/);
  assert.equal(h.document.querySelector("[data-ladder-ticket-shop]").hidden, false);
  assert.match(h.document.getElementById("modal-box").textContent, /竞技场商店兑换挑战券/);
  await h.api.submitLadderChallenge();
  assert.deepEqual(h.calls, []);
  h.api.openLadderTicketShop();
  assert.deepEqual(h.reads, ["market:arena"]);
  assert.equal(h.document.body.dataset.page, "page-shop");
  assert.equal(h.document.getElementById("modal-box").textContent, "");
});

test("cooldown and refreshed inventory update both list and confirmation without local ticket changes", async context => {
  const h = harness(context);
  h.api.data.remaining = 0; h.api.data.me.cooldown_until = 60000;
  h.api.paintLadder(); h.api.previewLadderOpponent(2, true); h.api.tickLadderClock();
  assert.equal(h.document.querySelector("[data-ladder-challenge]").disabled, true);
  assert.equal(h.document.querySelector("[data-ladder-submit]").disabled, true);
  await h.api.submitLadderChallenge();
  assert.deepEqual(h.calls, []);
  h.api.data.me.cooldown_until = 0;
  h.api.tickLadderClock();
  assert.equal(h.document.querySelector("[data-ladder-challenge]").disabled, false);
  assert.equal(h.document.querySelector("[data-ladder-submit]").disabled, false);
  h.w.SAVE.mats.arena_challenge_ticket = 0;
  h.api.tickLadderClock();
  assert.equal(h.document.querySelector("[data-ladder-challenge]").disabled, true);
  assert.equal(h.document.querySelector("[data-ladder-submit]").disabled, true);
  assert.equal(h.document.querySelector("[data-ladder-ticket-shop]").hidden, false);
  h.api.data.remaining = 5;
  h.api.tickLadderClock();
  assert.equal(h.document.querySelector("[data-ladder-challenge]").disabled, false);
  assert.match(h.document.querySelector("[data-ladder-submit]").textContent, /免费/);
  assert.equal(h.document.querySelector("[data-ladder-ticket-shop]").hidden, true);
  assert.equal(h.w.SAVE.mats.arena_challenge_ticket, 0);
  h.w.SAVE.squad = [];
  h.api.tickLadderClock();
  assert.equal(h.document.querySelector("[data-ladder-submit]").disabled, true);
});

test("denied ticket challenge stays retryable without spending locally and stale quotes are rejected", async context => {
  const h = harness(context);
  h.api.data.remaining = 0;
  h.api.paintLadder(); h.api.previewLadderOpponent(2, true);
  h.w.Store.mutate = async (action, fields) => { h.calls.push({ action, ...clone(fields) }); return null; };
  const before = clone(h.w.SAVE);
  await h.api.submitLadderChallenge();
  assert.deepEqual(clone(h.w.SAVE), before);
  assert.equal(h.document.querySelector("[data-ladder-submit]").disabled, false);
  assert.equal(h.watched.length, 0);
  h.w.Store.sessionEpoch++;
  await h.api.submitLadderChallenge();
  assert.equal(h.calls.length, 1);
});

test("failed and stale challenge responses do not open a battle; history still opens the replay result", async context => {
  const h = harness(context);
  h.api.previewLadderOpponent(2, true);
  h.w.Store.mutate = async () => null;
  await h.api.submitLadderChallenge();
  assert.equal(h.watched.length, 0);
  assert.equal(h.document.querySelector("[data-ladder-submit]").disabled, false);
  let resolve;
  h.w.Store.mutate = () => new Promise(done => { resolve = done; });
  const pending = h.api.submitLadderChallenge();
  h.w.Store.sessionEpoch++;
  resolve({ ladder: { win: true } }); await pending;
  assert.equal(h.watched.length, 0);
  const historical = { id: "past", ladder: true, win: false };
  h.w.Store.api = async () => historical;
  await h.api.replayLadder("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
  assert.equal(h.shown.at(-1), historical);
});

test("ranked refresh reads the newly delivered public mailbox after settlement", async context => {
  const h = harness(context);
  await h.api.renderLadder();
  assert.deepEqual(h.reads, ["ladder", "profile"]);
  assert.equal(h.api.data.rewards[0].token, 300);
});

test("concurrent ladder entry shares one read and paints before slow inbox delivery", async context => {
  const h = harness(context);
  let finish;
  const data = fixture();
  data.remaining = 0;
  h.w.Store.api = async () => { h.reads.push("ladder"); return data; };
  h.w.Store.refresh = () => new Promise(resolve => { h.reads.push("profile"); finish = resolve; });
  const pending = Promise.all([h.api.renderLadder(), h.api.renderLadder()]);
  await new Promise(setImmediate);
  assert.deepEqual(h.reads, ["ladder", "profile"]);
  const challenge = h.document.querySelector("[data-ladder-challenge]");
  assert.equal(challenge.disabled, false);
  await h.api.renderLadder();
  h.w.SAVE.mats.arena_challenge_ticket = 0;
  finish({});
  await pending;
  assert.equal(h.document.querySelector("[data-ladder-challenge]").disabled, true);
  assert.deepEqual(h.reads, ["ladder", "profile"]);
});

test("mail failure preserves the ladder and retries on reentry, stale accounts never paint", async context => {
  const h = harness(context);
  h.w.Store.refresh = async () => { throw Error("offline"); };
  await h.api.renderLadder();
  assert.ok(h.document.querySelector("[data-ladder-challenge]"));
  assert.match(h.notices[0], /邮箱暂未同步/);
  let finish;
  h.w.Store.refresh = () => new Promise(resolve => { finish = resolve; });
  const pending = h.api.renderLadder();
  await new Promise(setImmediate);
  assert.deepEqual(h.reads, ["ladder", "ladder"]);
  h.w.Store.sessionEpoch++;
  const summary = h.document.getElementById("arena-summary");
  summary.textContent = "已换账号";
  finish({});
  await pending;
  assert.equal(summary.textContent, "已换账号");
});

test("ladder totals stay attacker first during live settlement and defender history", async context => {
  const { w, api, document } = harness(context);
  const combat = fs.readFileSync(path.join(__dirname, "../frontend/js/features/battle/battle.js"), "utf8");
  const ui = fs.readFileSync(path.join(__dirname, "../frontend/js/shared/ui.js"), "utf8");
  w.arenaReportCompareButton = () => "";
  w.eval(combat + "\n" + ui.slice(ui.indexOf("function showArenaReceipt("), ui.indexOf("async function replayArena(")) + `
    window.showArenaResult = showArenaResult;
    window.showArenaReceipt = showArenaReceipt;
    window.setLive = battle => { BAT = battle; };
    window.toggleStats = toggleBattleStats;
  `);
  const report = {rounds:4,stats:{cards:[[{name:"甲",damage:81}],[{name:"乙",damage:37}]]}};
  const attack = {ladder:true,attacker_name:"甲",defender_name:"乙",win:true,name:"乙",report};
  const headings = () => [...document.querySelectorAll(".bt-teams h4")].map(el=>el.textContent.trim());
  const labels = ["进攻方 总伤害 81","防守方 总伤害 37"];
  w.setLive({epoch:w.Store.sessionEpoch,settled:true,arena:attack,allies:[],stage:{name:"排名竞技"},report,waves:[[]],waveIdx:0});
  w.showArenaResult(attack);
  const toggle = () => w.toggleStats(document.querySelector(".battle-stats-switch > button"));
  assert.equal(document.querySelector(".battle-result-scroll .battle-totals"), null);
  toggle();
  assert.ok(document.querySelector(".battle-result-scroll .battle-totals"));
  assert.deepEqual(headings(),labels);
  w.setLive(null);
  w.playArenaResult = result => w.showArenaResult(result);
  w.Store.fetchReplay = async () => ({...attack,win:false,name:"甲"});
  await api.replayLadder("match");
  assert.equal(document.querySelector(".battle-result-scroll"),null);
  assert.match(document.getElementById("modal-box").textContent,/排名竞技 · 失败/);
  toggle();
  assert.deepEqual(headings(),labels);
  w.showArenaReceipt({report},"普通竞技","","");
  toggle();
  assert.deepEqual(headings(),["我方 总伤害 81","敌方 总伤害 37"]);
});
