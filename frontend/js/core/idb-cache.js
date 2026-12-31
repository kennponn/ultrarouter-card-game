/* =====================================================
 * idb-cache.js —— 统一客户端 IndexedDB 持久缓存（starfrost-cache）
 * - static_catalogs：按 version 持久化全局只读静态规则目录，更新时淘汰旧版
 * - replays：按 uid + replayKey 隔离的不可变战报 LRU（上限 100 条），登出/切号清空
 * - player_snapshots：按 uid 预留的玩家只读快照表（供后续 SWR 使用）
 * 隐私模式 / IDB 不可用 / 超时 / 配额满时自动静默降级至内存 Map。
 * ===================================================== */
(function (root) {
  const DB_NAME = "starfrost-cache";
  const DB_VERSION = 3;
  const MAX_REPLAYS = 100;
  const IDB_TIMEOUT_MS = 1500;

  const STORE_CATALOGS = "static_catalogs";
  const STORE_REPLAYS = "replays";
  const STORE_SNAPSHOTS = "player_snapshots";
  const SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  const REPLAY_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

  const memCatalogs = new Map();
  const memReplays = new Map();
  const memSnapshots = new Map();

  let dbPromise = null;
  let idbBroken = false;

  function hasIDB() {
    if (idbBroken) return false;
    try {
      return typeof indexedDB !== "undefined" && indexedDB !== null && typeof indexedDB.open === "function";
    } catch (_) {
      return false;
    }
  }

  function withTimeout(promise, ms = IDB_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error("IDB_TIMEOUT"));
      }, ms);
      promise.then(
        value => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        },
        err => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(err);
        },
      );
    });
  }

  function openDB() {
    if (!hasIDB()) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    const rawOpen = new Promise((resolve, reject) => {
      let req;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        // Earlier snapshots can contain unscaled health for a borrowed leader.
        // Retain versioned static catalogs only.
        for (const name of [STORE_REPLAYS, STORE_SNAPSHOTS]) {
          if (db.objectStoreNames.contains(name)) db.deleteObjectStore(name);
        }
        if (!db.objectStoreNames.contains(STORE_CATALOGS)) {
          db.createObjectStore(STORE_CATALOGS, { keyPath: "version" });
        }
        if (!db.objectStoreNames.contains(STORE_REPLAYS)) {
          const store = db.createObjectStore(STORE_REPLAYS, { keyPath: "key" });
          store.createIndex("by_accessedAt", "accessedAt", { unique: false });
          store.createIndex("by_uid", "uid", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: "uid" });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try { db.close(); } catch (_) {}
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error || new Error("IDB_OPEN_FAILED"));
      req.onblocked = () => reject(new Error("IDB_BLOCKED"));
    });
    dbPromise = withTimeout(rawOpen).catch(() => {
      idbBroken = true;
      dbPromise = null;
      return null;
    });
    return dbPromise;
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IDB_REQ_FAILED"));
    });
  }

  function txComplete(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IDB_TX_FAILED"));
      tx.onabort = () => reject(tx.error || new Error("IDB_TX_ABORTED"));
    });
  }

  function normalizeUid(uid) {
    if (uid === null || uid === undefined || uid === "") return "";
    return String(uid);
  }

  function makeReplayKey(uid, replayKey) {
    return normalizeUid(uid) + ":" + String(replayKey || "");
  }

  function isReplayExpired(record, now) {
    if (!record) return true;
    const savedAt = Number(record.savedAt || record.accessedAt || 0);
    return savedAt > 0 && now - savedAt > REPLAY_MAX_AGE_MS;
  }

  function pruneMemReplays() {
    const now = Date.now();
    for (const [key, entry] of memReplays.entries()) {
      if (isReplayExpired(entry, now)) memReplays.delete(key);
    }
    if (memReplays.size <= MAX_REPLAYS) return;
    const entries = Array.from(memReplays.entries()).sort((a, b) => a[1].accessedAt - b[1].accessedAt);
    const overflow = entries.length - MAX_REPLAYS;
    for (let index = 0; index < overflow; index++) {
      memReplays.delete(entries[index][0]);
    }
  }

  // Only inspect keys during login. A slow or failed probe must not evict or
  // trigger a speculative download of a possibly cached catalog.
  async function hasStaticCatalog() {
    if (memCatalogs.size) return true;
    const db = await openDB();
    if (!db) return false;
    try {
      const store = db.transaction(STORE_CATALOGS, "readonly").objectStore(STORE_CATALOGS);
      return (await withTimeout(reqToPromise(store.getAllKeys()))).length > 0;
    } catch (_) {
      return true;
    }
  }

  async function getStaticCatalog(version) {
    if (!version || typeof version !== "string") return null;
    if (memCatalogs.has(version)) return memCatalogs.get(version);
    const db = await openDB();
    if (!db) return null;
    try {
      const record = await withTimeout((async () => {
        const tx = db.transaction(STORE_CATALOGS, "readonly");
        const store = tx.objectStore(STORE_CATALOGS);
        return reqToPromise(store.get(version));
      })());
      if (record && record.version === version && record.data) {
        memCatalogs.clear();
        memCatalogs.set(version, record.data);
        return record.data;
      }
    } catch (_) {}
    return null;
  }

  async function putStaticCatalog(version, data) {
    if (!version || typeof version !== "string" || !data) return false;
    memCatalogs.clear();
    memCatalogs.set(version, data);
    const db = await openDB();
    if (!db) return false;
    try {
      await withTimeout(new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_CATALOGS, "readwrite");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("IDB_TX_FAILED"));
        tx.onabort = () => reject(tx.error || new Error("IDB_TX_ABORTED"));
        const store = tx.objectStore(STORE_CATALOGS);
        const keysReq = store.getAllKeys();
        keysReq.onsuccess = () => {
          const keys = keysReq.result || [];
          for (const existingKey of keys) {
            if (existingKey !== version) store.delete(existingKey);
          }
          store.put({ version, data, updatedAt: Date.now() });
        };
        keysReq.onerror = () => reject(keysReq.error || new Error("IDB_REQ_FAILED"));
      }));
      return true;
    } catch (_) {
      return false;
    }
  }

  async function getReplay(uid, replayKey) {
    const uidStr = normalizeUid(uid);
    if (!uidStr || !replayKey) return null;
    const key = makeReplayKey(uidStr, replayKey);
    const now = Date.now();
    const memHit = memReplays.get(key);
    if (memHit) {
      if (isReplayExpired(memHit, now)) {
        memReplays.delete(key);
      } else {
        memHit.accessedAt = now;
        return memHit.data;
      }
    }
    const db = await openDB();
    if (!db) return null;
    try {
      const record = await withTimeout(new Promise((resolve, reject) => {
        let foundRecord = null;
        const tx = db.transaction(STORE_REPLAYS, "readwrite");
        tx.oncomplete = () => resolve(foundRecord);
        tx.onerror = () => reject(tx.error || new Error("IDB_TX_FAILED"));
        tx.onabort = () => reject(tx.error || new Error("IDB_TX_ABORTED"));
        const store = tx.objectStore(STORE_REPLAYS);
        const getReq = store.get(key);
        getReq.onsuccess = () => {
          const found = getReq.result;
          if (found && found.uid === uidStr && found.data) {
            if (isReplayExpired(found, now)) {
              store.delete(key);
              return;
            }
            if (!found.savedAt) found.savedAt = found.accessedAt || now;
            found.accessedAt = now;
            foundRecord = found;
            store.put(found);
          }
        };
        getReq.onerror = () => reject(getReq.error || new Error("IDB_REQ_FAILED"));
      }));
      if (record && record.data) {
        memReplays.set(key, { uid: uidStr, data: record.data, savedAt: record.savedAt || now, accessedAt: now });
        pruneMemReplays();
        return record.data;
      }
    } catch (_) {}
    return null;
  }

  async function putReplay(uid, replayKey, data) {
    const uidStr = normalizeUid(uid);
    if (!uidStr || !replayKey || !data) return false;
    const key = makeReplayKey(uidStr, replayKey);
    const now = Date.now();
    memReplays.set(key, { uid: uidStr, data, savedAt: now, accessedAt: now });
    pruneMemReplays();
    const db = await openDB();
    if (!db) return false;
    try {
      await withTimeout(new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_REPLAYS, "readwrite");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("IDB_TX_FAILED"));
        tx.onabort = () => reject(tx.error || new Error("IDB_TX_ABORTED"));
        const store = tx.objectStore(STORE_REPLAYS);
        store.put({ key, uid: uidStr, replayKey: String(replayKey), data, savedAt: now, accessedAt: now });
        const countReq = store.count();
        countReq.onsuccess = () => {
          const total = countReq.result || 0;
          if (total > MAX_REPLAYS) {
            let toDelete = total - MAX_REPLAYS;
            const index = store.index("by_accessedAt");
            const cursorReq = index.openCursor();
            cursorReq.onsuccess = () => {
              const cursor = cursorReq.result;
              if (!cursor || toDelete <= 0) return;
              cursor.delete();
              toDelete--;
              cursor.continue();
            };
            cursorReq.onerror = () => reject(cursorReq.error || new Error("IDB_CURSOR_FAILED"));
          }
        };
        countReq.onerror = () => reject(countReq.error || new Error("IDB_REQ_FAILED"));
      }));
      return true;
    } catch (_) {
      return false;
    }
  }

  async function clearUserPrivateData(uid) {
    const uidStr = normalizeUid(uid);
    if (uidStr) {
      for (const [key, entry] of memReplays.entries()) {
        if (entry.uid === uidStr) memReplays.delete(key);
      }
      memSnapshots.delete(uidStr);
    } else {
      memReplays.clear();
      memSnapshots.clear();
    }
    const db = await openDB();
    if (!db) return false;
    try {
      await withTimeout(new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_REPLAYS, STORE_SNAPSHOTS], "readwrite");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("IDB_TX_FAILED"));
        tx.onabort = () => reject(tx.error || new Error("IDB_TX_ABORTED"));
        const replayStore = tx.objectStore(STORE_REPLAYS);
        const snapshotStore = tx.objectStore(STORE_SNAPSHOTS);
        if (uidStr) {
          const uidIndex = replayStore.index("by_uid");
          const cursorReq = uidIndex.openCursor(IDBKeyRange.only(uidStr));
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor) return;
            cursor.delete();
            cursor.continue();
          };
          cursorReq.onerror = () => reject(cursorReq.error || new Error("IDB_CLEAR_FAILED"));
          snapshotStore.delete(uidStr);
        } else {
          replayStore.clear();
          snapshotStore.clear();
        }
      }));
      return true;
    } catch (_) {
      return false;
    }
  }

  function normalizeSnapshotRecord(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return null;
    const uidStr = normalizeUid(snapshot.uid);
    if (!uidStr || !snapshot.profile || typeof snapshot.profile !== "object") return null;
    const savedAt = Number.isFinite(snapshot.savedAt) ? snapshot.savedAt : Date.now();
    return {
      uid: uidStr,
      etag: typeof snapshot.etag === "string" ? snapshot.etag : "",
      revision: Number.isSafeInteger(snapshot.revision) ? snapshot.revision : -1,
      catalogVersion: typeof snapshot.catalogVersion === "string" ? snapshot.catalogVersion : "",
      savedAt,
      profile: snapshot.profile,
    };
  }

  function isSnapshotFresh(record, now = Date.now()) {
    if (!record || !record.profile || !record.profile.save) return false;
    if (!Number.isFinite(record.savedAt)) return false;
    return now - record.savedAt <= SNAPSHOT_MAX_AGE_MS;
  }

  async function getPlayerSnapshot(uid) {
    const uidStr = normalizeUid(uid);
    if (!uidStr) return null;
    const memHit = memSnapshots.get(uidStr);
    if (memHit && isSnapshotFresh(memHit)) return memHit;
    const db = await openDB();
    if (!db) return null;
    try {
      const record = await withTimeout((async () => {
        const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
        const store = tx.objectStore(STORE_SNAPSHOTS);
        return reqToPromise(store.get(uidStr));
      })());
      if (record && record.uid === uidStr && isSnapshotFresh(record)) {
        memSnapshots.set(uidStr, record);
        return record;
      }
    } catch (_) {}
    return null;
  }

  async function getLastPlayerSnapshot() {
    let best = null;
    for (const entry of memSnapshots.values()) {
      if (isSnapshotFresh(entry) && (!best || entry.savedAt > best.savedAt)) {
        best = entry;
      }
    }
    const db = await openDB();
    if (db) {
      try {
        const all = await withTimeout((async () => {
          const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
          const store = tx.objectStore(STORE_SNAPSHOTS);
          if (typeof store.getAll === "function") {
            return reqToPromise(store.getAll());
          }
          const keys = await reqToPromise(store.getAllKeys());
          const rows = [];
          for (const key of (keys || [])) {
            const row = await reqToPromise(store.get(key));
            if (row) rows.push(row);
          }
          return rows;
        })());
        for (const record of (all || [])) {
          if (!record || !record.uid || !isSnapshotFresh(record)) continue;
          memSnapshots.set(record.uid, record);
          if (!best || record.savedAt > best.savedAt) {
            best = record;
          }
        }
      } catch (_) {}
    }
    return best;
  }

  async function putPlayerSnapshot(snapshot) {
    const record = normalizeSnapshotRecord(snapshot);
    if (!record) return false;
    memSnapshots.clear();
    memSnapshots.set(record.uid, record);
    const db = await openDB();
    if (!db) return false;
    try {
      await withTimeout(new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SNAPSHOTS, "readwrite");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("IDB_TX_FAILED"));
        tx.onabort = () => reject(tx.error || new Error("IDB_TX_ABORTED"));
        const store = tx.objectStore(STORE_SNAPSHOTS);
        const keysReq = store.getAllKeys();
        keysReq.onsuccess = () => {
          const keys = keysReq.result || [];
          for (const existingKey of keys) {
            if (existingKey !== record.uid) store.delete(existingKey);
          }
          store.put(record);
        };
        keysReq.onerror = () => reject(keysReq.error || new Error("IDB_REQ_FAILED"));
      }));
      return true;
    } catch (_) {
      return false;
    }
  }

  async function clearPlayerSnapshots(uid) {
    const uidStr = normalizeUid(uid);
    if (uidStr) memSnapshots.delete(uidStr);
    else memSnapshots.clear();
    const db = await openDB();
    if (!db) return false;
    try {
      await withTimeout(new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SNAPSHOTS, "readwrite");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("IDB_TX_FAILED"));
        tx.onabort = () => reject(tx.error || new Error("IDB_TX_ABORTED"));
        const store = tx.objectStore(STORE_SNAPSHOTS);
        if (uidStr) store.delete(uidStr);
        else store.clear();
      }));
      return true;
    } catch (_) {
      return false;
    }
  }

  root.StarfrostIDB = {
    DB_NAME,
    DB_VERSION,
    MAX_REPLAYS,
    REPLAY_MAX_AGE_MS,
    SNAPSHOT_MAX_AGE_MS,
    hasStaticCatalog,
    getStaticCatalog,
    putStaticCatalog,
    getReplay,
    putReplay,
    clearUserPrivateData,
    getPlayerSnapshot,
    getLastPlayerSnapshot,
    putPlayerSnapshot,
    clearPlayerSnapshots,
  };
})(typeof window !== "undefined" ? window : globalThis);
