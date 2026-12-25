"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const ROOT = path.resolve(__dirname, "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");

const idbSource = read("frontend/js/core/idb-cache.js");
const configSource = read("frontend/js/core/config.js");
const storeSource = read("frontend/js/core/store.js");
const uiSource = read("frontend/js/shared/ui.js");

function createFakeIndexedDB() {
  const stores = new Map();
  const db = {
    objectStoreNames: { contains: name => stores.has(name) },
    createObjectStore(name, opts) {
      const data = new Map();
      const indexes = new Map();
      stores.set(name, { keyPath: opts.keyPath, data, indexes });
      return {
        createIndex(indexName, keyPath) {
          indexes.set(indexName, keyPath);
        },
      };
    },
    transaction() {
      const tx = { oncomplete: null, onerror: null, onabort: null };
      const finish = () => queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); });
      let pending = 0;
      const schedule = fn => {
        pending++;
        const req = { result: undefined, error: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          try {
            req.result = fn();
            if (req.onsuccess) req.onsuccess();
          } catch (err) {
            req.error = err;
            if (req.onerror) req.onerror();
            if (tx.onerror) tx.onerror();
          } finally {
            pending--;
            if (pending === 0) finish();
          }
        });
        return req;
      };
      tx.objectStore = name => {
        const store = stores.get(name);
        return {
          get: key => schedule(() => {
            const v = store.data.get(key);
            return v === undefined ? undefined : structuredClone(v);
          }),
          getAll: () => schedule(() => Array.from(store.data.values()).map(v => structuredClone(v))),
          getAllKeys: () => schedule(() => Array.from(store.data.keys())),
          put: value => schedule(() => {
            store.data.set(value[store.keyPath], structuredClone(value));
            return value[store.keyPath];
          }),
          delete: key => schedule(() => { store.data.delete(key); }),
          clear: () => schedule(() => { store.data.clear(); }),
          count: () => schedule(() => store.data.size),
          index: indexName => {
            const field = store.indexes.get(indexName);
            return {
              openCursor: range => {
                const req = { result: null, error: null, onsuccess: null, onerror: null };
                let rows = Array.from(store.data.entries()).map(([k, v]) => [k, structuredClone(v)]);
                if (range && range._only !== undefined) {
                  rows = rows.filter(([, v]) => v[field] === range._only);
                }
                rows.sort((a, b) => (a[1][field] || 0) - (b[1][field] || 0));
                let idx = 0;
                pending++;
                const emit = () => {
                  queueMicrotask(() => {
                    if (idx >= rows.length) {
                      req.result = null;
                      if (req.onsuccess) req.onsuccess();
                      pending--;
                      if (pending === 0) finish();
                      return;
                    }
                    const [k, v] = rows[idx++];
                    req.result = {
                      key: v[field],
                      primaryKey: k,
                      value: v,
                      delete: () => { store.data.delete(k); },
                      continue: () => emit(),
                    };
                    if (req.onsuccess) req.onsuccess();
                  });
                };
                emit();
                return req;
              },
            };
          },
        };
      };
      return tx;
    },
  };
  let initialized = false;
  return {
    _stores: stores,
    indexedDB: {
      open() {
        const req = { result: db, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          if (!initialized) {
            initialized = true;
            if (req.onupgradeneeded) req.onupgradeneeded({ target: req });
          }
          if (req.onsuccess) req.onsuccess({ target: req });
        });
        return req;
      },
    },
    IDBKeyRange: { only: v => ({ _only: v }) },
  };
}

function makeLargeVeteranSave(uid, gold = 50000, girlLevel = 20) {
  const girls = {};
  const cardPower = {};
  const sigils = {};
  for (let i = 1; i <= 55; i++) {
    const id = `c${String(i).padStart(2, "0")}`;
    girls[id] = { star: 3, level: i === 1 ? girlLevel : 20, exp: 0, shards: 120 };
    cardPower[id] = 1200 + i * 15;
  }
  for (let i = 1; i <= 40; i++) {
    const id = `sigil_${String(i).padStart(8, "0")}`;
    sigils[id] = { id, family: "ember", quality: 3, affixes: { atk: 8, cr: 5, hp: 6 } };
  }
  return {
    girls,
    card_power: cardPower,
    squad_power: { total: 48000 },
    sigils,
    squad: ["c01", "c02", "c03"],
    daily: { date: "2026-12-25", arenaPlayed: 0 },
    mats: { mat_r: 500, mat_sr: 300, exp_s: 100 },
    cleared: { s1: true, s2: true },
    stars: { s1: 3, s2: 3 },
    gold,
    stamina: 120,
    staminaMax: 120,
    token: 80,
    multi: 2,
    multiOn: false,
    power: 48000,
    mailbox: { messages: [{ id: `mail-${uid}-1`, title: "奖励", resources: { gold: 500 } }] },
  };
}

function makeStaticCatalog() {
  const girls = [];
  for (let i = 1; i <= 60; i++) {
    girls.push({ id: `c${String(i).padStart(2, "0")}`, name: `少女${i}`, rarity: "SSR", role: "dps", baseStats: { hp: 1000, atk: 200, def: 100, spd: 120 } });
  }
  return {
    catalog_version: "v-e2e-20261225",
    girls,
    stages: [{ id: "s1", name: "第1关", cost: 10 }],
    cultivation: { version: 2 },
  };
}

function buildHeaders(obj) {
  const lower = new Map();
  for (const [k, v] of Object.entries(obj || {})) {
    lower.set(k.toLowerCase(), String(v));
  }
  return {
    get: name => lower.get(String(name || "").toLowerCase()) ?? null,
  };
}

function createRuntime({ fakeIDB, fetchImpl, clock }) {
  const dom = new JSDOM(
    '<!doctype html><html><body data-page="page-home"><div id="app"></div><div id="title-screen" class="hidden"></div><div id="auth-status"></div><div id="auth-actions"></div><div id="modal-mask" class="hidden"></div><div id="summon-fx" class="hidden"></div><div id="site-account"></div><div id="site-account-name"></div></body></html>',
    { url: "https://example.invalid/gacha/" }
  );
  const FakeDate = class extends Date {
    constructor(...args) { super(...(args.length ? args : [clock.now()])); }
    static now() { return clock.now(); }
  };
  const sandbox = {
    window: dom.window,
    document: dom.window.document,
    location: dom.window.location,
    navigator: dom.window.navigator,
    localStorage: dom.window.localStorage,
    sessionStorage: dom.window.sessionStorage,
    indexedDB: fakeIDB.indexedDB,
    IDBKeyRange: fakeIDB.IDBKeyRange,
    fetch: fetchImpl,
    Headers: globalThis.Headers,
    AbortController: globalThis.AbortController,
    URL: globalThis.URL,
    URLSearchParams: globalThis.URLSearchParams,
    crypto: globalThis.crypto,
    Date: FakeDate,
    performance: { now: () => clock.perfNow() },
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: fn => setTimeout(fn, 0),
    cancelAnimationFrame: id => clearTimeout(id),
    console,
    SAVE: null,
    UI: {
      toast() {},
      renderAll() {},
      renderTopbar() {},
      renderTitle() {},
      renderAccount() {},
      renderHome() {},
      refreshActivePage() {},
      setPage() {},
    },
    applyAuthoritativeCatalog(cat) {
      sandbox._appliedCatalog = cat;
    },
    applyAuthoritativeGameRules() {},
    syncServerState() {},
  };
  dom.window.indexedDB = fakeIDB.indexedDB;
  dom.window.IDBKeyRange = fakeIDB.IDBKeyRange;
  dom.window.fetch = fetchImpl;
  dom.window.Date = FakeDate;
  Object.defineProperty(dom.window, "performance", { configurable: true, value: sandbox.performance });
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(idbSource, ctx, { filename: "idb-cache.js" });
  sandbox.StarfrostIDB = dom.window.StarfrostIDB;
  vm.runInContext(configSource, ctx, { filename: "config.js" });
  vm.runInContext(storeSource, ctx, { filename: "store.js" });
  const store = vm.runInContext("Store", ctx);
  const getSave = () => vm.runInContext("SAVE", ctx);
  return { dom, sandbox, ctx, store, getSave, cleanup: () => dom.window.close() };
}

async function runScenarioA_SecondOpenIDBAnd304(metrics) {
  const fakeIDB = createFakeIndexedDB();
  let nowMs = Date.parse("2026-12-25T04:00:00Z");
  const clock = { now: () => nowMs, perfNow: () => nowMs };
  const catalog = makeStaticCatalog();
  const serverSave = makeLargeVeteranSave(101);
  let serverRev = 12;
  const serverETag = () => `"p-101-r${serverRev}-c1"`;
  const counts = { refresh: 0, profile200: 0, profile304: 0, staticCatalog: 0 };

  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    const reqHeaders = init.headers || {};
    const ifNoneMatch = reqHeaders["If-None-Match"] || reqHeaders["if-none-match"] || "";
    if (parsed.pathname === "/api/user/auth/refresh") {
      counts.refresh++;
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString() }),
        json: async () => ({
          success: true,
          data: {
            access_token: "tok-a-" + counts.refresh,
            token_type: "Bearer",
            access_expires_at: Math.floor(nowMs / 1000) + 900,
            user: { id: 101, username: "alice" },
            session: { sid: "sid-101", current: true },
          },
        }),
      };
    }
    if (parsed.pathname === "/api/user/gacha/static-catalog") {
      counts.staticCatalog++;
      return {
        ok: true, status: 200,
        headers: buildHeaders({
          Date: new Date(nowMs).toUTCString(),
          "Cache-Control": "public, max-age=31536000, immutable",
        }),
        json: async () => ({ success: true, data: catalog }),
      };
    }
    if (parsed.pathname === "/api/user/gacha/profile") {
      assert.equal(parsed.searchParams.get("compact"), "1", "expected compact=1 query");
      if (ifNoneMatch && ifNoneMatch === serverETag()) {
        counts.profile304++;
        return {
          ok: false, status: 304,
          headers: buildHeaders({ Date: new Date(nowMs).toUTCString(), ETag: serverETag() }),
          json: async () => { throw new Error("304 has no body"); },
        };
      }
      counts.profile200++;
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString(), ETag: serverETag() }),
        json: async () => ({
          success: true,
          data: {
            user_id: 101,
            name: "Alice",
            quota: 500000,
            revision: serverRev,
            catalog_version: catalog.catalog_version,
            save: structuredClone(serverSave),
          },
        }),
      };
    }
    throw new Error("Unexpected URL: " + url);
  };

  // First open: populates static-catalog + snapshot + ETag into IndexedDB
  const rt1 = createRuntime({ fakeIDB, fetchImpl, clock });
  try {
    await rt1.store.refreshProfile();
    await new Promise(resolve => setTimeout(resolve, 350));
    assert.equal(counts.staticCatalog, 1, "first open must fetch static-catalog once");
    assert.equal(counts.profile200, 1, "first open must fetch profile 200 once");
    assert.equal(rt1.store.staticCatalogVersion, catalog.catalog_version);
  } finally {
    rt1.cleanup();
  }

  // Second open (fresh JS context, persistent IndexedDB):
  const countsBeforeSecond = { ...counts };
  nowMs += 3000;
  const rt2 = createRuntime({ fakeIDB, fetchImpl, clock });
  try {
    const hydrated = await rt2.store.hydrateFromSnapshot();
    assert.equal(hydrated, true, "second open must hydrate SWR snapshot from IDB");
    assert.equal(rt2.store.etag, serverETag(), "SWR snapshot must restore saved ETag");
    await rt2.store.refreshProfile();
    assert.equal(counts.staticCatalog - countsBeforeSecond.staticCatalog, 0, "second open static-catalog must hit IDB with 0 network requests");
    assert.equal(counts.profile304 - countsBeforeSecond.profile304, 1, "second open profile must send If-None-Match and hit 304");
    assert.equal(counts.profile200 - countsBeforeSecond.profile200, 0, "second open must not re-download 200 profile");
    assert.equal(rt2.store.ready(), true);
    assert.equal(rt2.getSave().gold, serverSave.gold);
  } finally {
    rt2.cleanup();
  }

  metrics.scenarioA = {
    passed: true,
    secondOpenStaticCatalogRequests: counts.staticCatalog - countsBeforeSecond.staticCatalog,
    secondOpenProfile304Hits: counts.profile304 - countsBeforeSecond.profile304,
    secondOpenProfile200Hits: counts.profile200 - countsBeforeSecond.profile200,
  };
}

async function runScenarioB_TabSwitchWithin30s(metrics) {
  const fakeIDB = createFakeIndexedDB();
  let nowMs = Date.parse("2026-12-25T05:00:00Z");
  const clock = { now: () => nowMs, perfNow: () => nowMs };
  let authRequests = 0;
  let profileRequests = 0;

  const fetchImpl = async url => {
    const pathname = new URL(url).pathname;
    if (pathname === "/api/user/auth/refresh") {
      authRequests++;
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString() }),
        json: async () => ({
          success: true,
          data: {
            access_token: "tok-tab-" + authRequests,
            token_type: "Bearer",
            access_expires_at: Math.floor(nowMs / 1000) + 900,
            user: { id: 202 },
            session: { sid: "sid-202", current: true },
          },
        }),
      };
    }
    if (pathname === "/api/user/gacha/profile") {
      profileRequests++;
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString(), ETag: `"p-202-r1"` }),
        json: async () => ({
          success: true,
          data: {
            user_id: 202,
            name: "Bob",
            quota: 100000,
            revision: 1,
            save: makeLargeVeteranSave(202),
          },
        }),
      };
    }
    throw new Error("Unexpected URL: " + url);
  };

  const rt = createRuntime({ fakeIDB, fetchImpl, clock });
  try {
    let hidden = false;
    Object.defineProperty(rt.dom.window.document, "hidden", { configurable: true, get: () => hidden });
    Object.defineProperty(rt.dom.window.document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
    rt.sandbox.renderTopbar = () => {};
    rt.sandbox.renderSiteAccount = () => {};
    rt.sandbox.unlockGame = () => {};
    rt.sandbox.lockGame = () => {};
    rt.sandbox.toast = () => {};
    const syncStart = uiSource.indexOf("let lastBackgroundSync");
    const syncEnd = uiSource.indexOf("function openSiteLogin()");
    assert.ok(syncStart >= 0 && syncEnd > syncStart, "expected syncSiteAccount block in ui.js");
    vm.runInContext(uiSource.slice(syncStart, syncEnd), rt.ctx, { filename: "ui-sync.js" });

    await rt.ctx.syncSiteAccount(false);
    const authBefore = authRequests;
    const profileBefore = profileRequests;

    // Hide tab for 5s (<30s) then return via visibilitychange + focus
    hidden = true;
    rt.dom.window.document.dispatchEvent(new rt.dom.window.Event("visibilitychange"));
    nowMs += 5000;
    hidden = false;
    rt.dom.window.document.dispatchEvent(new rt.dom.window.Event("visibilitychange"));
    rt.dom.window.dispatchEvent(new rt.dom.window.Event("focus"));
    await rt.ctx.syncSiteAccount(true, { hiddenMs: 5000 });
    await rt.ctx.syncSiteAccount(true, { hiddenMs: 0 });
    await new Promise(resolve => setTimeout(resolve, 20));

    const authDelta = authRequests - authBefore;
    const profileDelta = profileRequests - profileBefore;
    assert.equal(authDelta, 0, "tab switch within 30s must trigger 0 /auth/refresh requests");
    assert.equal(profileDelta, 0, "tab switch within 30s must trigger 0 /gacha/profile requests");
    metrics.scenarioB = { passed: true, authRefreshRequestsWithin30s: authDelta, profileRequestsWithin30s: profileDelta };
  } finally {
    rt.cleanup();
  }
}

async function runScenarioC_DeltaPatchAndMismatchHealing(metrics) {
  const fakeIDB = createFakeIndexedDB();
  let nowMs = Date.parse("2026-12-25T06:00:00Z");
  const clock = { now: () => nowMs, perfNow: () => nowMs };
  const catalog = makeStaticCatalog();
  const serverSave = makeLargeVeteranSave(303, 50000, 20);
  let serverRev = 20;
  let profileRequests = 0;
  let actionPatchBytes = 0;
  let fullSaveBytes = Buffer.byteLength(JSON.stringify(serverSave), "utf8");

  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    const headers = init.headers || {};
    if (parsed.pathname === "/api/user/auth/refresh") {
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString() }),
        json: async () => ({
          success: true,
          data: {
            access_token: "tok-c",
            token_type: "Bearer",
            access_expires_at: Math.floor(nowMs / 1000) + 900,
            user: { id: 303 },
            session: { sid: "sid-303", current: true },
          },
        }),
      };
    }
    if (parsed.pathname === "/api/user/gacha/static-catalog") {
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString() }),
        json: async () => ({ success: true, data: catalog }),
      };
    }
    if (parsed.pathname === "/api/user/gacha/profile") {
      profileRequests++;
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString(), ETag: `"p-303-r${serverRev}"` }),
        json: async () => ({
          success: true,
          data: {
            user_id: 303,
            name: "Carol",
            quota: 500000,
            revision: serverRev,
            catalog_version: catalog.catalog_version,
            save: structuredClone(serverSave),
          },
        }),
      };
    }
    if (parsed.pathname === "/api/user/gacha/action") {
      const body = JSON.parse(init.body || "{}");
      const wantPatch = headers["X-Gacha-Patch"] === "1";
      const baseRev = Number(headers["X-Gacha-Base-Revision"]);
      const prevRev = serverRev;

      if (body.action === "feed_exp") {
        serverSave.girls.c01.level += 1;
        serverSave.card_power.c01 += 85;
        serverSave.mats.exp_s -= 1;
        serverSave.gold -= 200;
        serverSave.power += 85;
        serverRev += 1;
        const responseObj = wantPatch && baseRev === prevRev
          ? {
              full_save: false,
              base_revision: prevRev,
              revision: serverRev,
              patch: {
                gold: serverSave.gold,
                power: serverSave.power,
                girls: { c01: structuredClone(serverSave.girls.c01) },
                card_power: { c01: serverSave.card_power.c01 },
                mats: { exp_s: serverSave.mats.exp_s },
              },
            }
          : {
              full_save: true,
              revision: serverRev,
              save: structuredClone(serverSave),
            };
        if (!responseObj.full_save) {
          actionPatchBytes = Buffer.byteLength(JSON.stringify(responseObj), "utf8");
        }
        return {
          ok: true, status: 200,
          headers: buildHeaders({ Date: new Date(nowMs).toUTCString() }),
          json: async () => ({ success: true, data: responseObj }),
        };
      }
      if (body.action === "claim_mail") {
        // Simulate an intentional base_revision mismatch from another tab/device
        serverSave.gold += 500;
        serverSave.mailbox.messages = [];
        serverRev += 2; // skipped one revision
        return {
          ok: true, status: 200,
          headers: buildHeaders({ Date: new Date(nowMs).toUTCString() }),
          json: async () => ({
            success: true,
            data: {
              full_save: false,
              base_revision: prevRev + 1, // does NOT match client's prevRev
              revision: serverRev,
              patch: { gold: serverSave.gold },
            },
          }),
        };
      }
    }
    throw new Error("Unexpected URL: " + url);
  };

  const rt = createRuntime({ fakeIDB, fetchImpl, clock });
  try {
    await rt.store.refreshProfile();
    const profilesBeforeAction = profileRequests;

    // 1. Normal delta patch action: no extra Store.refresh(), payload <= 10 KiB, exact state parity
    await rt.store.mutate("feed_exp", { girl_id: "c01", choice: "exp_s", count: 1 });
    assert.equal(profileRequests - profilesBeforeAction, 0, "delta patch action must not trigger extra profile refresh");
    assert.ok(actionPatchBytes > 0 && actionPatchBytes <= 10 * 1024, `expected patch <= 10 KiB, got ${actionPatchBytes}`);
    assert.deepEqual(JSON.parse(JSON.stringify(rt.getSave())), serverSave, "patched client SAVE must 100% equal server authoritative SAVE");

    // 2. Base revision mismatch: triggers exactly 1 automatic full calibration and restores exact server state
    const profilesBeforeMismatch = profileRequests;
    await rt.store.mutate("claim_mail", { target_id: "mail-303-1" });
    assert.equal(profileRequests - profilesBeforeMismatch, 1, "base_revision mismatch must auto-trigger 1 full calibration");
    assert.deepEqual(JSON.parse(JSON.stringify(rt.getSave())), serverSave, "self-healed client SAVE must 100% equal server authoritative SAVE");

    metrics.scenarioC = {
      passed: true,
      fullSaveBytes,
      actionPatchBytes,
      extraRefreshesOnNormalAction: 0,
      calibrationRequestsOnMismatch: profileRequests - profilesBeforeMismatch,
    };
  } finally {
    rt.cleanup();
  }
}

async function runScenarioD_LogoutIsolationAnd3DayReplayExpiry(metrics) {
  const fakeIDB = createFakeIndexedDB();
  let nowMs = Date.parse("2026-12-25T07:00:00Z");
  const clock = { now: () => nowMs, perfNow: () => nowMs };
  let activeUser = { id: 401, name: "UserA" };

  const fetchImpl = async url => {
    const pathname = new URL(url).pathname;
    if (pathname === "/api/user/auth/refresh") {
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString() }),
        json: async () => ({
          success: true,
          data: {
            access_token: "tok-" + activeUser.id,
            token_type: "Bearer",
            access_expires_at: Math.floor(nowMs / 1000) + 900,
            user: { id: activeUser.id },
            session: { sid: "sid-" + activeUser.id, current: true },
          },
        }),
      };
    }
    if (pathname === "/api/user/gacha/profile") {
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString(), ETag: `"p-${activeUser.id}-r1"` }),
        json: async () => ({
          success: true,
          data: {
            user_id: activeUser.id,
            name: activeUser.name,
            quota: 100000,
            revision: 1,
            save: makeLargeVeteranSave(activeUser.id, activeUser.id * 100),
          },
        }),
      };
    }
    throw new Error("Unexpected URL: " + url);
  };

  const rt = createRuntime({ fakeIDB, fetchImpl, clock });
  try {
    const idb = rt.sandbox.StarfrostIDB;
    assert.equal(idb.REPLAY_MAX_AGE_MS, 3 * 24 * 60 * 60 * 1000, "IDB replay retention must be 3 days");

    // 1. Populate User A snapshot & replay
    await rt.store.refreshProfile();
    await new Promise(resolve => setTimeout(resolve, 350));
    await idb.putReplay(401, "/api/user/gacha/ladder/replay?request_id=r-1", { report: { win: true, events: [1] } });
    assert.ok(await idb.getReplay(401, "/api/user/gacha/ladder/replay?request_id=r-1"));

    // 2. Verify 3-day expiration deletes expired replays from memory + IndexedDB
    await idb.putReplay(401, "/api/user/gacha/ladder/replay?request_id=r-expire", { report: { win: false, events: [2] } });
    nowMs += 3 * 24 * 60 * 60 * 1000 + 60 * 1000; // +3d1m
    const expiredReplay = await idb.getReplay(401, "/api/user/gacha/ladder/replay?request_id=r-expire");
    assert.equal(expiredReplay, null, "replays older than 3 days must expire and return null");
    assert.equal(fakeIDB._stores.get("replays").data.has("401:/api/user/gacha/ladder/replay?request_id=r-expire"), false, "expired replay must be deleted from IndexedDB");

    // 3. Re-add fresh replay for User A, then logout / switch to User B
    await idb.putReplay(401, "/api/user/gacha/ladder/replay?request_id=r-fresh", { report: { win: true, events: [3] } });
    await rt.store.clearSession();
    // Wait for async IDB clear
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(fakeIDB._stores.get("player_snapshots").data.size, 0, "logout must wipe player_snapshots in IndexedDB");
    assert.equal(fakeIDB._stores.get("replays").data.size, 0, "logout must wipe replays in IndexedDB");

    // 4. Switch to User B and ensure zero leakage from User A
    activeUser = { id: 402, name: "UserB" };
    await rt.store.refreshProfile();
    assert.equal(rt.getSave().gold, 40200);
    assert.equal(await idb.getReplay(401, "/api/user/gacha/ladder/replay?request_id=r-fresh"), null);

    metrics.scenarioD = {
      passed: true,
      replayMaxAgeDays: idb.REPLAY_MAX_AGE_MS / (24 * 60 * 60 * 1000),
      snapshotsRemainingAfterLogout: fakeIDB._stores.get("player_snapshots").data.size,
      replaysRemainingAfterLogout: fakeIDB._stores.get("replays").data.size,
    };
  } finally {
    rt.cleanup();
  }
}

async function runScenarioE_RollbackDrills(metrics) {
  const fakeIDB = createFakeIndexedDB();
  let nowMs = Date.parse("2026-12-25T08:00:00Z");
  const clock = { now: () => nowMs, perfNow: () => nowMs };
  const catalog = makeStaticCatalog();
  const serverSave = makeLargeVeteranSave(501);
  let serverRev = 5;
  let sawCompactFalseProfile = false;
  let sawFullActionWithoutPatchHeader = false;
  let staticCatalogCalls = 0;

  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    const headers = init.headers || {};
    if (parsed.pathname === "/api/user/auth/refresh") {
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString() }),
        json: async () => ({
          success: true,
          data: {
            access_token: "tok-rb",
            token_type: "Bearer",
            access_expires_at: Math.floor(nowMs / 1000) + 900,
            user: { id: 501 },
            session: { sid: "sid-501", current: true },
          },
        }),
      };
    }
    if (parsed.pathname === "/api/user/gacha/static-catalog") {
      staticCatalogCalls++;
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString() }),
        json: async () => ({ success: true, data: catalog }),
      };
    }
    if (parsed.pathname === "/api/user/gacha/profile") {
      if (parsed.searchParams.get("compact") === null) {
        sawCompactFalseProfile = true;
      }
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString(), ETag: `"p-501-r${serverRev}"` }),
        json: async () => ({
          success: true,
          data: {
            user_id: 501,
            name: "RollbackTester",
            quota: 100000,
            revision: serverRev,
            girls: catalog.girls,
            stages: catalog.stages,
            save: structuredClone(serverSave),
          },
        }),
      };
    }
    if (parsed.pathname === "/api/user/gacha/action") {
      if (!headers["X-Gacha-Patch"]) {
        sawFullActionWithoutPatchHeader = true;
      }
      serverSave.multiOn = !serverSave.multiOn;
      serverRev += 1;
      return {
        ok: true, status: 200,
        headers: buildHeaders({ Date: new Date(nowMs).toUTCString() }),
        json: async () => ({
          success: true,
          data: {
            revision: serverRev,
            save: structuredClone(serverSave),
          },
        }),
      };
    }
    throw new Error("Unexpected URL: " + url);
  };

  const rt = createRuntime({ fakeIDB, fetchImpl, clock });
  try {
    // Drill 1: Turn off ?compact=1 -> full embedded profile works without /static-catalog
    rt.store.compactEnabled = false;
    await rt.store.refreshProfile();
    assert.equal(sawCompactFalseProfile, true, "compactEnabled=false must omit ?compact=1");
    assert.equal(staticCatalogCalls, 0, "full profile fallback must not require /static-catalog");
    assert.ok(rt.store.profile && Array.isArray(rt.store.profile.girls) && rt.store.profile.girls.length === 60);

    // Drill 2: Turn off X-Gacha-Patch: 1 -> full save action works seamlessly
    rt.store.patchEnabled = false;
    await rt.store.mutate("toggle_multi", { enabled: true });
    assert.equal(sawFullActionWithoutPatchHeader, true, "patchEnabled=false must omit X-Gacha-Patch header");
    assert.equal(rt.getSave().multiOn, true);

    metrics.scenarioE = {
      passed: true,
      compactRollbackVerified: sawCompactFalseProfile,
      patchRollbackVerified: sawFullActionWithoutPatchHeader,
    };
  } finally {
    rt.cleanup();
  }
}

async function main() {
  const metrics = {};
  await runScenarioA_SecondOpenIDBAnd304(metrics);
  await runScenarioB_TabSwitchWithin30s(metrics);
  await runScenarioC_DeltaPatchAndMismatchHealing(metrics);
  await runScenarioD_LogoutIsolationAnd3DayReplayExpiry(metrics);
  await runScenarioE_RollbackDrills(metrics);
  console.log(JSON.stringify({ ok: true, scenarios: metrics }, null, 2));
}

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}

module.exports = { main };
