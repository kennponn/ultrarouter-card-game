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
        return {
          get: key => schedule(() => store.data.get(key)),
          getAll: () => schedule(() => Array.from(store.data.values()).map(v => structuredClone(v))),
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

function makeHeaders(map = {}) {
  const lower = Object.fromEntries(Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    get(name) {
      return lower[String(name).toLowerCase()] ?? null;
    },
  };
}

function bootEnv({ fakeIDB, fetchImpl }) {
  let uuidSeq = 1;
  const toasts = [];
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
    crypto: {
      randomUUID: () => `00000000-0000-4000-8000-${String(uuidSeq++).padStart(12, "0")}`,
    },
    SAVE: null,
    fetch: fetchImpl,
    __toasts: toasts,
    toast(msg) { toasts.push(String(msg || "")); },
    lockGame() {},
    showPendingAction() {},
    clearPendingAction() {},
    renderAll() {},
    playRewardReceipt() {},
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

function setAuthedSession(env, uid) {
  env.Store.accessToken = `tok_${uid}`;
  env.Store.accessExpiresAt = Math.floor(Date.now() / 1000) + 3600;
  env.Store.sessionId = `sid_${uid}`;
  env.Store.authUserId = uid;
}

function makeSave(overrides = {}) {
  return {
    gold: 1000,
    token: 20,
    stamina: 120,
    staminaTs: 1700000000000,
    girls: {
      c01: { level: 10, star: 3 },
      c02: { level: 5, star: 2 },
    },
    card_power: { c01: 1200, c02: 800 },
    sigils: { sig_1: { id: "sig_1", family: "atk", quality: 1 } },
    squad: ["c01", "c02"],
    daily: { date: "2026-12-24" },
    mats: { mat_r: 50, forge_ore: 10 },
    cleared: { s1: true },
    stars: { s1: 3 },
    almanac: { claimed: [0] },
    seven_day: { expired: false },
    mailbox: {
      messages: [
        { id: "m1", title: "Gift 1" },
        { id: "m2", title: "Gift 2" },
      ],
    },
    ...overrides,
  };
}

function makeProfilePayload(uid, rev, save, extras = {}) {
  return {
    user_id: uid,
    name: `Captain_${uid}`,
    catalog_version: "v111111111111",
    revision: rev,
    quota: 1000,
    save,
    ...extras,
  };
}

function makeStaticBundle() {
  return {
    catalog_version: "v111111111111",
    feature_levels: { guild: 10 },
    voyage: { chapters: [] },
    difficulty: { modes: [] },
    stage_rewards: {},
    progression: { dual_tiers: [], mark_offers: [], branches: [], power_weights: {} },
  };
}

test("Delta Patch merges partial updates and deletions cleanly without mutating previous SAVE", async () => {
  const fakeIDB = createFakeIndexedDB();
  const calls = [];
  let currentRev = 5;

  const env = bootEnv({
    fakeIDB,
    fetchImpl: async (url, init = {}) => {
      const parsed = new URL(url);
      calls.push({ path: parsed.pathname + parsed.search, headers: init.headers || {} });
      if (parsed.pathname === "/api/user/gacha/profile") {
        return {
          ok: true,
          status: 200,
          headers: makeHeaders({ ETag: '"etag-rev-5"' }),
          json: async () => ({ success: true, data: makeProfilePayload(101, currentRev, makeSave()) }),
        };
      }
      if (parsed.pathname === "/api/user/gacha/static-catalog") {
        return {
          ok: true,
          status: 200,
          headers: makeHeaders(),
          json: async () => ({ success: true, data: makeStaticBundle() }),
        };
      }
      if (parsed.pathname === "/api/user/gacha/action") {
        assert.equal(init.headers["X-Gacha-Patch"], "1");
        assert.equal(init.headers["X-Gacha-Base-Revision"], "5");
        currentRev = 6;
        return {
          ok: true,
          status: 200,
          headers: makeHeaders({ ETag: '"etag-rev-6"' }),
          json: async () => ({
            success: true,
            data: {
              base_revision: 5,
              revision: 6,
              etag: '"etag-rev-6"',
              full_save: false,
              patch: {
                gold: 1500,
                stamina: 110,
                girls: { c01: { level: 12, star: 3 } },
                mats: { mat_r: 65 },
              },
              deleted: {
                girl_ids: ["c02"],
                card_power_ids: ["c02"],
                sigil_ids: ["sig_1"],
                mailbox_ids: ["m1"],
                map_keys: { mats: ["forge_ore"] },
              },
            },
          }),
        };
      }
      throw new Error(`unexpected fetch: ${url}`);
    },
  });

  setAuthedSession(env, 101);
  await env.Store.refreshProfile();
  const prevSaveRef = env.SAVE;
  assert.equal(env.Store.revision, 5);
  assert.equal(env.Store.etag, '"etag-rev-5"');

  await env.Store.mutate("daily_checkin");

  assert.notEqual(env.SAVE, prevSaveRef, "applyStatePatch must clone top-level SAVE to preserve previous snapshot");
  assert.equal(prevSaveRef.gold, 1000, "previous SAVE gold must stay unmodified");
  assert.equal(env.SAVE.gold, 1500);
  assert.equal(env.SAVE.stamina, 110);
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(env.SAVE.girls), { c01: { level: 12, star: 3 } });
  assert.deepEqual(plain(env.SAVE.card_power), { c01: 1200 });
  assert.deepEqual(plain(env.SAVE.sigils), {});
  assert.deepEqual(plain(env.SAVE.mats), { mat_r: 65 });
  assert.deepEqual(plain(env.SAVE.mailbox.messages), [{ id: "m2", title: "Gift 2" }]);
  assert.equal(env.Store.revision, 6);
  assert.equal(env.Store.etag, '"etag-rev-6"');
});

test("Delta Patch base_revision mismatch triggers self-healing forced Store.refresh", async () => {
  const fakeIDB = createFakeIndexedDB();
  let profileFetches = 0;

  const env = bootEnv({
    fakeIDB,
    fetchImpl: async url => {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/user/gacha/profile") {
        profileFetches++;
        const rev = profileFetches === 1 ? 5 : 9;
        const gold = profileFetches === 1 ? 1000 : 9999;
        return {
          ok: true,
          status: 200,
          headers: makeHeaders({ ETag: `"etag-rev-${rev}"` }),
          json: async () => ({ success: true, data: makeProfilePayload(101, rev, makeSave({ gold })) }),
        };
      }
      if (parsed.pathname === "/api/user/gacha/static-catalog") {
        return {
          ok: true,
          status: 200,
          headers: makeHeaders(),
          json: async () => ({ success: true, data: makeStaticBundle() }),
        };
      }
      if (parsed.pathname === "/api/user/gacha/action") {
        // Simulate unexpected base_revision gap (client at 5, server says base_revision=8)
        return {
          ok: true,
          status: 200,
          headers: makeHeaders(),
          json: async () => ({
            success: true,
            data: {
              base_revision: 8,
              revision: 9,
              full_save: false,
              patch: { gold: 1234 },
            },
          }),
        };
      }
      throw new Error(`unexpected fetch: ${url}`);
    },
  });

  setAuthedSession(env, 101);
  await env.Store.refreshProfile();
  assert.equal(profileFetches, 1);

  await env.Store.mutate("daily_checkin");
  assert.equal(profileFetches, 2, "base_revision mismatch must trigger forced authoritative refresh");
  assert.equal(env.Store.revision, 9);
  assert.equal(env.SAVE.gold, 9999);
});

test("SWR snapshot hydrates read-only, blocks writes until 304/200 unlock, and enforces strict uid isolation", async () => {
  const fakeIDB = createFakeIndexedDB();
  // Seed a fresh snapshot for user 101 plus a private replay entry
  const preEnv = bootEnv({ fakeIDB, fetchImpl: async () => { throw new Error("unused"); } });
  await preEnv.StarfrostIDB.putPlayerSnapshot({
    uid: "101",
    etag: '"etag-u101-r10"',
    revision: 10,
    catalogVersion: "v111111111111",
    profile: makeProfilePayload(101, 10, makeSave({ gold: 4321 })),
    savedAt: Date.now(),
  });
  await preEnv.StarfrostIDB.putStaticCatalog("v111111111111", makeStaticBundle());
  await preEnv.StarfrostIDB.putReplay("101", "rep_1", { winner: "left" });

  // Case A: Same user 101 -> hydrate read-only -> write blocked -> 304 unlocks without body
  const seenHeadersA = [];
  const envA = bootEnv({
    fakeIDB,
    fetchImpl: async (url, init = {}) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/user/gacha/profile") {
        seenHeadersA.push(init.headers || {});
        return {
          ok: false,
          status: 304,
          headers: makeHeaders({ ETag: '"etag-u101-r10"' }),
          json: async () => { throw new Error("304 has no body"); },
        };
      }
      throw new Error(`unexpected fetch in Case A: ${url}`);
    },
  });

  const hydrated = await envA.Store.hydrateFromSnapshot();
  assert.ok(hydrated);
  assert.equal(envA.Store.isHydrating, true);
  assert.equal(envA.Store.hasViewState(), true);
  assert.equal(envA.Store.ready(), false, "Store.ready() must stay false during read-only SWR hydration");
  assert.equal(envA.SAVE.gold, 4321);

  const blockedMutate = await envA.Store.mutate("daily_checkin");
  const blockedRun = await envA.Store.startRun("s1");
  const blockedActivate = await envA.Store.activate("card-1");
  assert.equal(blockedMutate, null, "mutate must return null while hydrating from local snapshot");
  assert.equal(blockedRun, null, "startRun must return null while hydrating from local snapshot");
  assert.equal(blockedActivate.ok, false, "activate must reject while hydrating from local snapshot");
  assert.equal(seenHeadersA.length, 0, "blocked writes during SWR hydration must issue 0 network requests");
  assert.ok(envA.__toasts.some(msg => /同步|稍候/.test(msg)), "blocked writes must surface hydrating toast");

  setAuthedSession(envA, 101);
  await envA.Store.refreshProfile();
  assert.equal(seenHeadersA[0]["If-None-Match"], '"etag-u101-r10"');
  assert.equal(envA.Store.isHydrating, false);
  assert.equal(envA.Store.ready(), true, "304 Not Modified must unlock read-only SWR state");
  assert.equal(envA.SAVE.gold, 4321);

  // Case B: Cross-account switch (cached snapshot uid 101, authenticated user uid 202)
  const seenHeadersB = [];
  const envB = bootEnv({
    fakeIDB,
    fetchImpl: async (url, init = {}) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/user/gacha/profile") {
        seenHeadersB.push(init.headers || {});
        return {
          ok: true,
          status: 200,
          headers: makeHeaders({ ETag: '"etag-u202-r1"' }),
          json: async () => ({ success: true, data: makeProfilePayload(202, 1, makeSave({ gold: 777 })) }),
        };
      }
      throw new Error(`unexpected fetch in Case B: ${url}`);
    },
  });

  const hydratedB = await envB.Store.hydrateFromSnapshot();
  assert.ok(hydratedB);
  assert.equal(envB.Store.swrSnapshotUid, 101);

  setAuthedSession(envB, 202);
  await envB.Store.refreshProfile();
  assert.equal(seenHeadersB[0]["If-None-Match"], undefined, "cross-account switch must NOT send prior user's ETag");
  assert.equal(envB.Store.isHydrating, false);
  assert.equal(envB.Store.ready(), true);
  assert.equal(envB.Store.profile.user_id, 202);
  assert.equal(envB.SAVE.gold, 777);

  // Old user 101 snapshot & replays must be wiped from IDB
  assert.equal(fakeIDB.stores.get("player_snapshots").data.has("101"), false);
  assert.equal(fakeIDB.stores.get("replays").data.size, 0);

  // Case C: clearSession() wipes IDB snapshots and replays
  await envB.StarfrostIDB.putPlayerSnapshot({
    uid: "202",
    etag: '"etag-u202-r1"',
    revision: 1,
    catalogVersion: "v111111111111",
    profile: makeProfilePayload(202, 1, makeSave({ gold: 777 })),
    savedAt: Date.now(),
  });
  envB.Store.clearSession();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(fakeIDB.stores.get("player_snapshots").data.size, 0, "clearSession must wipe player_snapshots");
  assert.equal(fakeIDB.stores.get("replays").data.size, 0, "clearSession must wipe replays");
});

test("Delta Patch works for startRun/finishRun and updates ETag so background refreshIfStale hits 304", async () => {
  const fakeIDB = createFakeIndexedDB();
  const profileHeaders = [];

  const env = bootEnv({
    fakeIDB,
    fetchImpl: async (url, init = {}) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/user/gacha/profile") {
        profileHeaders.push(init.headers || {});
        if (init.headers && init.headers["If-None-Match"] === '"etag-rev-12"') {
          return {
            ok: false,
            status: 304,
            headers: makeHeaders({ ETag: '"etag-rev-12"' }),
            json: async () => { throw new Error("304 has no body"); },
          };
        }
        return {
          ok: true,
          status: 200,
          headers: makeHeaders({ ETag: '"etag-rev-10"' }),
          json: async () => ({ success: true, data: makeProfilePayload(303, 10, makeSave({ stamina: 120, gold: 5000 })) }),
        };
      }
      if (parsed.pathname === "/api/user/gacha/static-catalog") {
        return {
          ok: true,
          status: 200,
          headers: makeHeaders(),
          json: async () => ({ success: true, data: makeStaticBundle() }),
        };
      }
      if (parsed.pathname === "/api/user/gacha/run/start") {
        assert.equal(init.headers["X-Gacha-Patch"], "1");
        assert.equal(init.headers["X-Gacha-Base-Revision"], "10");
        return {
          ok: true,
          status: 200,
          headers: makeHeaders({ ETag: '"etag-rev-11"' }),
          json: async () => ({
            success: true,
            data: {
              id: "run_delta_1",
              stage: "s1",
              ready_at: Date.now() + 1000,
              expire_at: Date.now() + 60000,
              base_revision: 10,
              revision: 11,
              etag: '"etag-rev-11"',
              full_save: false,
              patch: { stamina: 110 },
            },
          }),
        };
      }
      if (parsed.pathname === "/api/user/gacha/run/finish") {
        assert.equal(init.headers["X-Gacha-Patch"], "1");
        assert.equal(init.headers["X-Gacha-Base-Revision"], "11");
        return {
          ok: true,
          status: 200,
          headers: makeHeaders({ ETag: '"etag-rev-12"' }),
          json: async () => ({
            success: true,
            data: {
              win: true,
              stars: 3,
              drops: ["金币 ×200"],
              base_revision: 11,
              revision: 12,
              etag: '"etag-rev-12"',
              full_save: false,
              patch: { gold: 5200, stamina: 110 },
            },
          }),
        };
      }
      throw new Error(`unexpected fetch: ${url}`);
    },
  });

  setAuthedSession(env, 303);
  await env.Store.refreshProfile();
  assert.equal(env.Store.revision, 10);

  const run = await env.Store.startRun("s1");
  assert.equal(run.id, "run_delta_1");
  assert.equal(env.Store.revision, 11);
  assert.equal(env.Store.etag, '"etag-rev-11"');
  assert.equal(env.SAVE.stamina, 110);

  const finished = await env.Store.finishRun("run_delta_1", false);
  assert.equal(finished.win, true);
  assert.equal(env.Store.revision, 12);
  assert.equal(env.Store.etag, '"etag-rev-12"');
  assert.equal(env.SAVE.gold, 5200);

  const refreshed = await env.Store.refreshIfStale({ maxAgeMs: 30000, force: true });
  assert.ok(refreshed);
  assert.equal(profileHeaders.length, 2);
  assert.equal(profileHeaders[1]["If-None-Match"], '"etag-rev-12"', "background forced refreshIfStale must send latest ETag to hit 304");
  assert.equal(env.Store.revision, 12);
  assert.equal(env.SAVE.gold, 5200);
});
