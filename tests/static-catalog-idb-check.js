const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const idbSource = fs.readFileSync("frontend/js/core/idb-cache.js", "utf8");
const configSource = fs.readFileSync("frontend/js/core/config.js", "utf8");
const storeSource = fs.readFileSync("frontend/js/core/store.js", "utf8");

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
    transaction(names) {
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
        const api = {
          get: key => schedule(() => store.data.get(key)),
          getAllKeys: () => schedule(() => Array.from(store.data.keys())),
          put: value => schedule(() => { store.data.set(value[store.keyPath], structuredClone(value)); return value[store.keyPath]; }),
          delete: key => schedule(() => { store.data.delete(key); }),
          clear: () => schedule(() => { store.data.clear(); }),
          count: () => schedule(() => store.data.size),
          index: indexName => {
            const field = store.indexes.get(indexName);
            return {
              openCursor: range => {
                const req = { result: null, error: null, onsuccess: null, onerror: null };
                let rows = Array.from(store.data.values());
                if (range && range.__only !== undefined) {
                  rows = rows.filter(r => r[field] === range.__only);
                }
                rows.sort((a, b) => (a[field] > b[field] ? 1 : a[field] < b[field] ? -1 : 0));
                let pos = 0;
                pending++;
                const step = () => {
                  queueMicrotask(() => {
                    if (pos >= rows.length) {
                      req.result = null;
                      if (req.onsuccess) req.onsuccess();
                      pending--;
                      if (pending === 0) finish();
                      return;
                    }
                    const row = rows[pos++];
                    let continued = false;
                    req.result = {
                      value: row,
                      delete: () => store.data.delete(row[store.keyPath]),
                      continue: () => { continued = true; step(); },
                    };
                    if (req.onsuccess) req.onsuccess();
                    if (!continued) {
                      pending--;
                      if (pending === 0) finish();
                    }
                  });
                };
                step();
                return req;
              },
            };
          },
        };
        return api;
      };
      return tx;
    },
    close() {},
  };
  return {
    stores,
    indexedDB: {
      open() {
        const req = { result: db, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
        queueMicrotask(() => {
          if (stores.size === 0 && req.onupgradeneeded) req.onupgradeneeded();
          if (req.onsuccess) req.onsuccess();
        });
        return req;
      },
    },
    IDBKeyRange: { only: value => ({ __only: value }) },
  };
}

function bootEnv({ fakeIDB, fetchImpl }) {
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    AbortController,
    performance: { now: () => Date.now() },
    location: { href: "https://example.test/gacha/", origin: "https://example.test" },
    navigator: {},
    document: { body: { dataset: { page: "page-home" } } },
    crypto: { randomUUID: () => "00000000-0000-4000-8000-000000000001" },
    SAVE: null,
    fetch: fetchImpl,
    toast() {},
    lockGame() {},
  };
  if (fakeIDB) {
    sandbox.indexedDB = fakeIDB.indexedDB;
    sandbox.IDBKeyRange = fakeIDB.IDBKeyRange;
  }
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(configSource, sandbox);
  vm.runInContext(idbSource, sandbox);
  vm.runInContext(storeSource, sandbox);
  vm.runInContext("window.Store = Store; window.SITE = SITE;", sandbox);
  return sandbox;
}

function makeSave(overrides = {}) {
  return {
    girls: { c01: { level: 1, star: 3 } },
    squad: ["c01"],
    daily: { date: "2026-12-24" },
    mats: {},
    cleared: {},
    stars: {},
    almanac: { claimed: [0] },
    seven_day: { expired: false },
    mailbox: { messages: [] },
    ...overrides,
  };
}

test("compact profile loads static catalog once, hits IDB on reload with 0 network requests, and evicts old version on bump", async () => {
  const fakeIDB = createFakeIndexedDB();
  let activeVersion = "aaaaaaaaaaaa";
  const calls = [];

  const makeFetch = () => async url => {
    const parsed = new URL(url);
    calls.push(parsed.pathname + parsed.search);
    const jsonResp = data => ({
      status: 200,
      ok: true,
      headers: { get: () => null },
      json: async () => ({ success: true, data }),
    });
    if (parsed.pathname === "/api/user/auth/refresh") {
      return jsonResp({
        access_token: "tok-1",
        token_type: "Bearer",
        access_expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: 7 },
        session: { sid: "sid-7", current: true },
      });
    }
    if (parsed.pathname === "/api/user/gacha/profile") {
      assert.equal(parsed.searchParams.get("compact"), "1");
      return jsonResp({
        catalog_version: activeVersion,
        user_id: 7,
        name: "Captain",
        quota: 500000,
        revision: 3,
        save: makeSave(),
        progression: { features: { contract: true }, rules: { version: 1 }, can_configure: false },
      });
    }
    if (parsed.pathname === "/api/user/gacha/static-catalog") {
      assert.equal(parsed.searchParams.get("v"), activeVersion);
      return jsonResp({
        catalog_version: activeVersion,
        cultivation: { tag: activeVersion },
        seven_day: { version: 1, days: [] },
        progression: { branches: { c01: [{ id: "focus" }] }, dual_tiers: [{ gold: 1000 }] },
        items: {
          items: {
            gold: { name: "金币" },
            season_ssr_choice: { name: "季选箱" },
          },
        },
      });
    }
    throw new Error("Unexpected URL: " + url);
  };

  // First page load: fetches profile?compact=1 + static-catalog?v=aaaaaaaaaaaa
  const env1 = bootEnv({ fakeIDB, fetchImpl: makeFetch() });
  const prof1 = await env1.Store.refresh();
  assert.equal(prof1.catalog_version, "aaaaaaaaaaaa");
  assert.equal(prof1.cultivation.tag, "aaaaaaaaaaaa");
  assert.deepEqual(prof1.progression.branches.c01, [{ id: "focus" }]);
  assert.equal(prof1.progression.features.contract, true);
  assert.ok(prof1.seven_day);
  assert.ok(prof1.items.items.gold);
  assert.equal(prof1.items.items.season_ssr_choice, undefined, "single-lane almanac filters unowned season item");
  assert.equal(calls.filter(c => c.startsWith("/api/user/gacha/static-catalog")).length, 1);

  // Wait for async IDB write to flush
  await new Promise(r => setTimeout(r, 20));

  // Second page load (fresh memory Store, same IndexedDB): 0 static-catalog network requests
  const env2 = bootEnv({ fakeIDB, fetchImpl: makeFetch() });
  const prof2 = await env2.Store.refresh();
  assert.equal(prof2.cultivation.tag, "aaaaaaaaaaaa");
  assert.equal(calls.filter(c => c.startsWith("/api/user/gacha/static-catalog")).length, 1, "second load hits IDB with 0 network calls");

  // Backend bumps static catalog version: fetches new version and evicts old version
  activeVersion = "bbbbbbbbbbbb";
  const env3 = bootEnv({ fakeIDB, fetchImpl: makeFetch() });
  const prof3 = await env3.Store.refresh();
  assert.equal(prof3.cultivation.tag, "bbbbbbbbbbbb");
  assert.equal(calls.filter(c => c.startsWith("/api/user/gacha/static-catalog")).length, 2);
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(Array.from(fakeIDB.stores.get("static_catalogs").data.keys()), ["bbbbbbbbbbbb"]);
});

test("replay LRU hits IDB on second view, enforces 100-entry cap, and clears on logout without wiping static catalog", async () => {
  const fakeIDB = createFakeIndexedDB();
  let replayFetches = 0;
  const env = bootEnv({
    fakeIDB,
    fetchImpl: async url => {
      const parsed = new URL(url);
      const jsonResp = data => ({
        status: 200,
        ok: true,
        headers: { get: () => null },
        json: async () => ({ success: true, data }),
      });
      if (parsed.pathname === "/api/user/auth/refresh") {
        return jsonResp({
          access_token: "tok-1",
          token_type: "Bearer",
          access_expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: 42 },
          session: { sid: "sid-42", current: true },
        });
      }
      if (parsed.pathname === "/api/user/gacha/arena/replay") {
        replayFetches++;
        return jsonResp({ id: parsed.searchParams.get("request_id"), win: true });
      }
      throw new Error("Unexpected URL: " + url);
    },
  });
  await env.Store.restoreSession();
  await env.StarfrostIDB.putStaticCatalog("v1", { catalog_version: "v1" });

  const first = await env.Store.fetchReplay("/api/user/gacha/arena/replay?request_id=r1");
  assert.equal(first.id, "r1");
  assert.equal(replayFetches, 1);

  const second = await env.Store.fetchReplay("/api/user/gacha/arena/replay?request_id=r1");
  assert.equal(second.id, "r1");
  assert.equal(replayFetches, 1, "second replay view hits cache with 0 network requests");

  // Fill beyond 100 entries to test LRU eviction
  for (let index = 0; index < 105; index++) {
    await env.StarfrostIDB.putReplay(42, `/replay/${index}`, { index });
  }
  assert.equal(fakeIDB.stores.get("replays").data.size, 100);

  // Logout clears private replays but keeps shared static_catalogs
  env.Store.clearSession();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(fakeIDB.stores.get("replays").data.size, 0);
  assert.equal(fakeIDB.stores.get("static_catalogs").data.size, 1);
});

test("gracefully degrades to memory fallback when IndexedDB is unavailable", async () => {
  const env = bootEnv({ fakeIDB: null, fetchImpl: async () => { throw new Error("unused"); } });
  await env.StarfrostIDB.putStaticCatalog("v-mem", { catalog_version: "v-mem", ok: true });
  const hit = await env.StarfrostIDB.getStaticCatalog("v-mem");
  assert.equal(hit.ok, true);
  await env.StarfrostIDB.putReplay(9, "/r/1", { win: true });
  assert.deepEqual(await env.StarfrostIDB.getReplay(9, "/r/1"), { win: true });
  await env.StarfrostIDB.clearUserPrivateData(9);
  assert.equal(await env.StarfrostIDB.getReplay(9, "/r/1"), null);
});
