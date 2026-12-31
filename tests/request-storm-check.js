const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const ROOT = path.resolve(__dirname, "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");

function makeSave(date = "2026-12-23") {
  return {
    girls: { c01: { star: 3, level: 20, shards: 10 } },
    squad: ["c01"],
    daily: { date, arenaPlayed: 0 },
    mats: { trial_coin: 500 },
    cleared: {},
    stars: {},
    gold: 10000,
    stamina: 100,
    staminaMax: 120,
    token: 50,
    multi: 0,
    multiOn: false,
    power: 5000,
    tower: { round: 1, cleared: 50, best: 50, failed: false, locked: false, claims: {}, bought: {}, design_version: 1 },
    market: { slot: 1, token_slot: 1, next: Date.now() + 3600000, token_next: Date.now() + 3600000, bought: {}, cards: [] },
  };
}

test("tab focus/visibility within 30s issues 0 auth/refresh and 0 profile requests; >30s hidden or day change refreshes profile without forced token rotation", async t => {
  const dom = new JSDOM('<body data-page="page-home"><div id="app"></div><div id="title-screen" class="hidden"></div><div id="auth-status"></div><div id="auth-actions"></div><div id="modal-mask" class="hidden"></div><div id="summon-fx" class="hidden"></div><div id="site-account"></div><div id="site-account-name"></div></body>', {
    url: "https://example.invalid/gacha/",
  });
  t.after(() => dom.window.close());

  let nowMs = Date.parse("2026-12-23T04:00:00Z");
  let authCount = 0;
  let profileCount = 0;
  let expiresAtSec = Math.floor(nowMs / 1000) + 600;
  let serverDate = "2026-12-23";

  const fakeDate = class extends Date {
    constructor(...args) { super(...(args.length ? args : [nowMs])); }
    static now() { return nowMs; }
  };

  const fetchMock = async (url, init) => {
    const pathname = new URL(url).pathname;
    if (pathname === "/api/user/auth/refresh") {
      authCount++;
      return {
        ok: true,
        status: 200,
        headers: { get: () => new Date(nowMs).toUTCString() },
        json: async () => ({
          success: true,
          data: {
            access_token: "tok-" + authCount,
            token_type: "Bearer",
            access_expires_at: expiresAtSec,
            user: { id: 7 },
            session: { sid: "sid-1", current: true },
          },
        }),
      };
    }
    if (pathname === "/api/user/gacha/profile") {
      profileCount++;
      return {
        ok: true,
        status: 200,
        headers: { get: () => new Date(nowMs).toUTCString() },
        json: async () => ({
          success: true,
          data: {
            user_id: 7,
            name: "旅人",
            quota: 500000,
            revision: profileCount,
            save: makeSave(serverDate),
          },
        }),
      };
    }
    throw new Error("Unexpected fetch: " + pathname + " " + (init?.method || "GET"));
  };

  const ctx = vm.createContext({
    window: dom.window,
    document: dom.window.document,
    location: dom.window.location,
    navigator: {},
    URL,
    AbortController,
    Date: fakeDate,
    performance: { now: () => nowMs },
    crypto: { randomUUID: () => "00000000-0000-4000-8000-000000000001" },
    setTimeout,
    clearTimeout,
    fetch: fetchMock,
    SAVE: null,
    SITE: {
      apiBase: "",
      quotaPerE: 500000,
      requestTimeoutMs: 5000,
      actionTimeoutMs: 5000,
      ep: {
        session: "/api/user/auth/refresh",
        profile: "/api/user/gacha/profile",
        action: "/api/user/gacha/action",
        actionReceipt: "/api/user/gacha/action/receipt",
      },
    },
    renderTopbar: () => {},
    renderSiteAccount: () => {},
    unlockGame: () => {},
    lockGame: () => {},
    toast: () => {},
  });
  vm.runInContext(read("frontend/js/core/store.js"), ctx);
  const Store = vm.runInContext("Store", ctx);
  const uiSrc = read("frontend/js/shared/ui.js");
  const syncStart = uiSrc.indexOf("let lastBackgroundSync");
  const syncEnd = uiSrc.indexOf("function openSiteLogin()");
  vm.runInContext(uiSrc.slice(syncStart, syncEnd), ctx);

  await ctx.syncSiteAccount(false);
  assert.equal(authCount, 1);
  assert.equal(profileCount, 1);

  // Simulate switching tabs and returning 10 seconds later (< 30s)
  nowMs += 10000;
  await ctx.syncSiteAccount(true, { hiddenMs: 10000 });
  await ctx.syncSiteAccount(true, { hiddenMs: 0 });
  assert.equal(authCount, 1, "no token refresh within 30s tab switch");
  assert.equal(profileCount, 1, "no profile refresh within 30s tab switch");

  // Simulate returning after 35 seconds hidden (>= 30s): profile refreshes, token does NOT refresh (>60s left)
  nowMs += 35000;
  await ctx.syncSiteAccount(true, { hiddenMs: 35000 });
  assert.equal(authCount, 1, "valid token with >60s left is reused");
  assert.equal(profileCount, 2, "hidden >= 30s triggers profile sync");

  // Simulate crossing midnight Beijing time within 5 seconds of last sync
  nowMs = Date.parse("2026-12-23T16:00:05Z"); // 2026-12-24 00:00:05 Asia/Shanghai
  serverDate = "2026-12-24";
  expiresAtSec = Math.floor(nowMs / 1000) + 600;
  Store.accessExpiresAt = expiresAtSec;
  Store.serverClock = { time: nowMs, sampledAt: nowMs };
  Store.lastProfileSyncAt = nowMs - 5000;
  assert.equal(Store.isDayChanged(), true);
  await Store.refreshIfStale(30000);
  assert.equal(profileCount, 3, "day boundary bypasses 30s TTL");

  // Token expiring within 60s triggers auth/refresh
  Store.accessExpiresAt = Math.floor(nowMs / 1000) + 45;
  await Store.refresh();
  assert.equal(authCount, 2, "token within 60s of expiry triggers auth/refresh");
});

test("ladder sub-tab switching hits 15s cache with 0 requests; manual refresh invalidates", async t => {
  const dom = new JSDOM('<body data-page="page-arena"><div id="arena-summary"></div><div id="arena-body"></div><div id="modal-box"></div></body>');
  t.after(() => dom.window.close());
  let ladderCalls = 0;
  let profileCalls = 0;
  const ladderPayload = {
    me: { id: 1, rank: 10, best_rank: 5, power: 5000, squad: [{ id: "c01", level: 20, star: 3 }], cooldown_until: 0 },
    best_rank: 5,
    remaining: 5,
    limit: 5,
    server_now: Date.now(),
    next_settlement: Date.now() + 3600000,
    opponents: [],
    board: [],
    history: [],
    rewards: [],
    best_rewards: [],
    mail: [],
  };
  const ctx = vm.createContext({
    window: dom.window,
    document: dom.window.document,
    performance,
    setTimeout: () => 0,
    clearTimeout: () => {},
    arenaTab: "ladder",
    arenaQueueVersion: 0,
    arenaSquadPower: () => 5000, arenaSquadIds: () => ["c01"],
    arenaPollTimer: 0,
    SAVE: makeSave(),
    SITE_ACCOUNT: { name: "旅人" },
    SITE: { ep: { ladder: "/ladder" } },
    GIRLS: [{ id: "c01", name: "剑士", img: "p.webp" }],
    MATS: {},
    esc: s => String(s),
    requireGame: () => true,
    arenaSquadHTML: () => "",
    arenaOwnSquad: () => [],
    renderTopbar: () => {},
    renderArena: async force => ctx.renderLadder(force),
    Store: {
      sessionEpoch: 1,
      authUserId: 1,
      ready: () => true,
      serverNow: () => Date.now(),
      isDayChanged: () => false,
      api: async () => { ladderCalls++; return ladderPayload; },
      refresh: async () => { profileCalls++; return {}; },
    },
  });
  vm.runInContext(read("frontend/js/features/arena/ladder.js"), ctx);

  await ctx.renderLadder();
  assert.equal(ladderCalls, 1);
  assert.equal(profileCalls, 0, "no redundant Store.refresh when no newly delivered mail");

  ctx.arenaTab = "ladder-board";
  await ctx.renderLadder();
  ctx.arenaTab = "ladder-rewards";
  await ctx.renderLadder();
  assert.equal(ladderCalls, 1, "sub-tab switches within 15s reuse cached ladder data");

  await ctx.renderLadder(true);
  assert.equal(ladderCalls, 2, "manual force refresh fetches fresh ladder data");
});

test("tower shop/claim/chest mutations skip redundant GET /tower while tower_reset refetches", async t => {
  const dom = new JSDOM('<body data-page="page-tower"><div id="tower-body"></div></body>');
  t.after(() => dom.window.close());
  let towerReads = 0;
  const writes = [];
  const view = {
    save: makeSave(),
    revision: 1,
    rules: { floors: 500, reinforcement_bands: [], rewards: [], offers: [{ id: "o1", resource: "gold", amount: 100, price: 10, limit: 5 }] },
    design: { version: 1, blessings: [], routes: [] },
    history_rewards: [{ floor: 50, claimed: false, prizes: { gold: 100 } }],
    rank: 0,
    board: [],
    next_stage: { floor: 51, mechanic: "" },
  };
  const ctx = vm.createContext({
    window: dom.window,
    document: dom.window.document,
    SAVE: makeSave(),
    SITE: { ep: { tower: "/tower" } },
    GIRLS: [{ id: "c01", name: "剑士", img: "p.webp", rarity: "SSR" }],
    esc: s => String(s),
    requireGame: () => true,
    renderTopbar: () => {},
    toast: () => {},
    Store: {
      sessionEpoch: 1,
      ready: () => true,
      profile: { items: { items: {} } },
      applyState: () => true,
      api: async () => { towerReads++; return view; },
      mutate: async action => {
        writes.push(action);
        return { save: makeSave(), revision: 2, drops: ["金币 ×100"] };
      },
    },
  });
  vm.runInContext(read("frontend/js/features/activities/tower.js"), ctx);

  await ctx.renderTower();
  assert.equal(towerReads, 1);
  await ctx.executeTowerAction("tower_shop", 1, "o1");
  await ctx.executeTowerAction("tower_claim", 50);
  await ctx.executeTowerAction("tower_chest", 50);
  assert.deepEqual(writes, ["tower_shop", "tower_claim", "tower_chest"]);
  assert.equal(towerReads, 1, "tower_shop/tower_claim/tower_chest do not trigger extra GET /tower");
  await ctx.executeTowerAction("tower_reset", ctx.SAVE.tower.cleared + 1);
  assert.equal(writes.includes("tower_reset"), false, "stale reset stays local");
  assert.equal(towerReads, 1);
  await ctx.executeTowerAction("tower_reset", ctx.SAVE.tower.cleared);
  assert.equal(writes.filter(action => action === "tower_reset").length, 1);
  assert.equal(towerReads, 2, "tower_reset refreshes tower view");
});

test("world boss pauses polling when hidden and skips DOM rebuild when digest is unchanged", async t => {
  const dom = new JSDOM('<body data-page="page-worldboss"><div id="worldboss-body"></div><div id="modal-mask" class="hidden"></div></body>');
  t.after(() => dom.window.close());
  const timers = [];
  let reads = 0;
  const view = {
    level: 1,
    phase: 1,
    current_hp: 1000000,
    max_hp: 1000000,
    hp_percent: 100,
    is_open_window: true,
    phantom_mode: false,
    open_at: Date.now() - 1000,
    close_at: Date.now() + 3600000,
    server_now: Date.now(),
    config: { boss: { name: "烬穹", parts: [] }, rewards: { dailyDamageMilestones: [], dailyRankTiers: [] } },
    me: { attempts: 0, max_attempts: 3, total_damage: 0, best_damage: 0, claimed_milestones: [], can_claim_celebration: false, squad: ["c01"] },
    top_ranks: [{ rank: 1, user_id: 7, name: "旅人", total_damage: 1000, best_damage: 1000, share_pct: 100 }],
  };
  const ctx = vm.createContext({
    window: dom.window,
    document: dom.window.document,
    SAVE: makeSave(),
    SITE: { ep: { worldBoss: "/world-boss" } },
    GIRLS: [{ id: "c01", name: "剑士", img: "p.webp", rarity: "SSR" }],
    esc: s => String(s),
    toast: () => {},
    setTimeout: (fn, delay) => { timers.push({ fn, delay, cleared: false }); return timers.length; },
    clearTimeout: id => { if (timers[id - 1]) timers[id - 1].cleared = true; },
    Store: {
      sessionEpoch: 1,
      ready: () => true,
      serverNow: () => Date.now(),
      api: async () => { reads++; return JSON.parse(JSON.stringify(view)); },
    },
  });
  vm.runInContext(read("frontend/js/features/activities/world-boss.js"), ctx);

  await ctx.window.refreshWorldBoss(false);
  assert.equal(reads, 1);
  const lobbyNode = dom.window.document.querySelector("#worldboss-body .wb-lobby");
  assert.ok(lobbyNode);

  // Silent refresh with identical data must skip rebuilding DOM
  await ctx.window.refreshWorldBoss(true);
  assert.equal(reads, 2);
  assert.equal(dom.window.document.querySelector("#worldboss-body .wb-lobby"), lobbyNode, "unchanged digest skips redraw");

  const requests = [];
  let dayChanged = false;
  ctx.Store.revision = 7;
  ctx.Store.isDayChanged = () => dayChanged;
  ctx.Store.apiWithMeta = async (path, method, body, headers) => {
    assert.equal(path, "/world-boss?omit_save=1");
    assert.equal(method, "GET");
    requests.push(headers?.["If-None-Match"] || "");
    if (headers) return {status:304, data:null};
    return {status:200, data:{...view,revision:ctx.Store.revision}, etag:'W/"boss"'};
  };
  await ctx.window.refreshWorldBoss(true);
  const life = dom.window.document.querySelector(".wb-life");
  await ctx.window.refreshWorldBoss(true);
  assert.equal(dom.window.document.querySelector(".wb-life"), life);
  ctx.Store.revision++;
  await ctx.window.refreshWorldBoss(true);
  dayChanged = true;
  await ctx.window.refreshWorldBoss(true);
  dayChanged = false;
  ctx.Store.sessionEpoch++;
  await ctx.window.refreshWorldBoss(true);
  ctx.window.resetWorldBoss();
  await ctx.window.refreshWorldBoss(true);
  assert.deepEqual(requests, ["", 'W/"boss"', "", "", "", ""]);

  // A response based on the old revision cannot confirm the new view.
  const inFlight = ctx.window.refreshWorldBoss(true);
  ctx.Store.revision++;
  await inFlight;
  assert.deepEqual(requests.slice(6), ['W/"boss"', ""]);
  assert.ok(dom.window.document.querySelector(".wb-life"));

  // Hiding tab stops countdown timer and prevents polling
  Object.defineProperty(dom.window.document, "hidden", { value: true, configurable: true });
  dom.window.document.dispatchEvent(new dom.window.Event("visibilitychange"));
  const activeTimers = timers.filter(item => !item.cleared);
  assert.equal(activeTimers.length, 0, "hidden tab clears world boss timer");
});
