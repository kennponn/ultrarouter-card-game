/* =====================================================
 * store.js —— 复用站点登录态 + 副本产出（服务器为准）
 * 浏览器只保留显示快照，进度与每次经济操作由数据库和服务器决定
 * ===================================================== */

let SITE_ACCOUNT = null;   // 仅内存保存当前登录账号，不保存访问令牌

function gachaOutcomeUncertain(error) {
  if (["AUTH", "AUTH_SESSION_CHANGED"].includes(error.message) ||
      ["GACHA_BATTLE_BUSY", "GACHA_BATTLE_UNAVAILABLE", "GACHA_BATTLE_INPUT"].includes(error.code)) return false;
  return !error.status || error.status < 400 || error.status >= 500 || error.status === 408 ||
    error.code === "GACHA_STATE_CONFLICT" || (error.status === 429 && error.code !== "GACHA_REST");
}

const Store = {
  serverOK: false,
  lastError: "",
  profile: null,
  connecting: false,
  accessToken: "",
  accessExpiresAt: 0,
  sessionId: "",
  sessionEpoch: 0,
  sessionPromise: null,
  profilePromise: null,
  authUserId: 0,
  runSessions: new Map(),
  revision: -1,
  activeRun: null,
  mutationBusy: false,
  pendingAction: null,
  pendingStart: null,
  startingRun: false,
  serverClock: null,
  runRestUntil: 0,
  lastProfileSyncAt: 0,
  lastTodayKey: "",
  cache: new Map(),
  staticCatalog: null,
  staticCatalogVersion: "",
  staticCatalogPromise: null,
  staticCatalogPromiseVersion: "",
  coldCatalog: false,
  etag: "",
  isHydrating: false,
  swrSnapshotUid: 0,
  swrEnabled: true,
  compactEnabled: true,
  patchEnabled: true,
  _snapshotSaveTimer: null,
  _snapshotIdleHandle: null,
  _patchMismatchDetected: false,

  serverNow() {
    if (!this.serverClock) return Date.now();
    return this.serverClock.time + performance.now() - this.serverClock.sampledAt;
  },

  todayKey(now = this.serverNow()) {
    return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
  },

  isDayChanged() {
    const known = this.lastTodayKey || SAVE?.daily?.date || "";
    return Boolean(known && known !== this.todayKey());
  },

  /* ---------- 初始化 ---------- */
  init() {
    // 不读取、不导入未受信任的旧本地档案。
    for (const key of ["h5gacha_bind_v2", "h5gacha_save_v1"]) {
      try { localStorage.removeItem(key); } catch (e) {}
    }
    SAVE = null;
    const idb = typeof window !== "undefined" ? window.StarfrostIDB : null;
    const epoch = this.sessionEpoch;
    if (this.compactEnabled && idb?.hasStaticCatalog) {
      void idb.hasStaticCatalog().then(hit => {
        if (epoch === this.sessionEpoch && !this.sessionId) this.coldCatalog = hit === false;
      }).catch(() => {});
    }
  },

  ready() {
    return Boolean(this.serverOK && this.sessionId && SAVE && !this.isHydrating);
  },

  hasViewState() {
    return Boolean(SAVE && (this.ready() || this.isHydrating));
  },

  patchRequestHeaders() {
    if (!this.patchEnabled || !SAVE || !Number.isSafeInteger(this.revision) || this.revision < 0) {
      return null;
    }
    return {
      "X-Gacha-Patch": "1",
      "X-Gacha-Base-Revision": String(this.revision),
    };
  },

  applyStatePatch(base, patch, deleted) {
    if (!base || typeof base !== "object") {
      throw new Error("缺少本地状态基准");
    }
    const mapDomains = new Set([
      "girls", "card_power", "squad_power", "sigils", "mats",
      "cleared", "stars", "gem_inventory", "chip_inventory",
      "curio_inventory", "carry_inventory",
    ]);
    const next = Object.assign({}, base);
    const replaceKeys = new Set(Array.isArray(deleted?.replace_keys) ? deleted.replace_keys : []);
    const cloneMapDomain = domain => {
      if (next[domain] === base[domain] && base[domain] && typeof base[domain] === "object") {
        next[domain] = Object.assign({}, base[domain]);
      } else if (!next[domain] || typeof next[domain] !== "object") {
        next[domain] = {};
      }
      return next[domain];
    };

    if (deleted && typeof deleted === "object") {
      if (Array.isArray(deleted.fields)) {
        for (const field of deleted.fields) delete next[field];
      }
      const deleteKeys = (domain, keys) => {
        if (!Array.isArray(keys) || keys.length === 0) return;
        if (!next[domain] || typeof next[domain] !== "object") return;
        const sub = cloneMapDomain(domain);
        for (const key of keys) delete sub[key];
      };
      deleteKeys("girls", deleted.girl_ids);
      deleteKeys("card_power", deleted.card_power_ids);
      deleteKeys("squad_power", deleted.squad_power_ids);
      deleteKeys("sigils", deleted.sigil_ids);
      if (deleted.map_keys && typeof deleted.map_keys === "object") {
        for (const [domain, keys] of Object.entries(deleted.map_keys)) {
          deleteKeys(domain, keys);
        }
      }
      if (Array.isArray(deleted.mailbox_ids) && deleted.mailbox_ids.length > 0 &&
          next.mailbox && Array.isArray(next.mailbox.messages)) {
        const removed = new Set(deleted.mailbox_ids);
        next.mailbox = Object.assign({}, next.mailbox, {
          messages: next.mailbox.messages.filter(msg => !msg || !removed.has(msg.id)),
        });
      }
    }

    if (patch && typeof patch === "object") {
      for (const [key, value] of Object.entries(patch)) {
        if (mapDomains.has(key) && !replaceKeys.has(key) &&
            value && typeof value === "object" && !Array.isArray(value)) {
          const sub = cloneMapDomain(key);
          Object.assign(sub, value);
          continue;
        }
        next[key] = value;
      }
    }
    return next;
  },

  stripStaticFromProfileForSnapshot(profile) {
    if (!profile || typeof profile !== "object") return null;
    const slim = Object.assign({}, profile);
    if (slim.active_run) {
      // The outer snapshot already holds the applied revision and full save.
      slim.active_run = { ...slim.active_run };
      for (const key of ["save", "patch", "deleted", "base_revision", "full_save", "etag"]) delete slim.active_run[key];
    }
    const staticKeys = [
      "feature_levels", "adventure_rules", "captain_rules", "voyage", "difficulty",
      "dispatch", "vigil", "cases", "stage_rewards", "cultivation", "training",
      "equipment", "artifact_grades", "gems", "chips_v4", "curios", "gold_draw",
      "carry", "items", "seven_day",
    ];
    for (const key of staticKeys) delete slim[key];
    if (slim.progression && typeof slim.progression === "object") {
      slim.progression = Object.assign({}, slim.progression);
      delete slim.progression.dual_tiers;
      delete slim.progression.mark_offers;
      delete slim.progression.branches;
      delete slim.progression.power_weights;
    }
    return slim;
  },

  scheduleSnapshotSave() {
    if (!this.swrEnabled || !this.ready() || !this.authUserId || !this.profile || !SAVE) return;
    const idb = typeof window !== "undefined" ? window.StarfrostIDB : null;
    if (!idb || typeof idb.putPlayerSnapshot !== "function") return;
    if (this._snapshotSaveTimer) {
      clearTimeout(this._snapshotSaveTimer);
      this._snapshotSaveTimer = null;
    }
    const epoch = this.sessionEpoch;
    const uid = this.authUserId;
    const flush = () => {
      if (epoch !== this.sessionEpoch || !this.ready() || this.authUserId !== uid || !this.profile || !SAVE) return;
      const snapshotProfile = this.stripStaticFromProfileForSnapshot(Object.assign({}, this.profile, {
        save: SAVE,
        revision: this.revision,
        active_run: this.activeRun || null,
      }));
      if (!snapshotProfile) return;
      void idb.putPlayerSnapshot({
        uid,
        etag: this.etag || "",
        revision: this.revision,
        catalogVersion: this.staticCatalogVersion || this.profile.catalog_version || "",
        savedAt: Date.now(),
        profile: snapshotProfile,
      });
    };
    this._snapshotSaveTimer = setTimeout(() => {
      this._snapshotSaveTimer = null;
      if (typeof requestIdleCallback === "function") {
        this._snapshotIdleHandle = requestIdleCallback(() => {
          this._snapshotIdleHandle = null;
          flush();
        }, { timeout: 1500 });
      } else {
        flush();
      }
    }, 300);
  },

  async hydrateFromSnapshot() {
    if (!this.swrEnabled || this.serverOK || this.sessionId || this.isHydrating) return false;
    const idb = typeof window !== "undefined" ? window.StarfrostIDB : null;
    if (!idb || typeof idb.getLastPlayerSnapshot !== "function") return false;
    const epoch = this.sessionEpoch;
    try {
      const snapshot = await idb.getLastPlayerSnapshot();
      if (epoch !== this.sessionEpoch || this.serverOK || this.sessionId) return false;
      if (!snapshot || !snapshot.profile || !snapshot.profile.save || !Number.isSafeInteger(snapshot.revision)) {
        return false;
      }
      const uidNum = Number(snapshot.uid);
      if (!Number.isInteger(uidNum) || uidNum <= 0) return false;
      const profile = Object.assign({}, snapshot.profile);
      if (snapshot.catalogVersion) {
        if (typeof idb.getStaticCatalog !== "function" ||
            (profile.catalog_version && profile.catalog_version !== snapshot.catalogVersion)) return false;
        const bundle = await idb.getStaticCatalog(snapshot.catalogVersion);
        if (epoch !== this.sessionEpoch || this.serverOK || this.sessionId) return false;
        if (bundle?.catalog_version !== snapshot.catalogVersion) return false;
        this.staticCatalog = bundle;
        this.staticCatalogVersion = snapshot.catalogVersion;
        this.mergeStaticCatalog(profile, bundle);
      }
      this.isHydrating = true;
      this.swrSnapshotUid = uidNum;
      this.etag = snapshot.etag || "";
      this.revision = snapshot.revision;
      this.profile = profile;
      this.activeRun = profile.active_run || null;
      SAVE = profile.save;
      SITE_ACCOUNT = { uid: uidNum, name: profile.name || "", quota: profile.quota || 0 };
      if (SAVE.daily?.date) this.lastTodayKey = SAVE.daily.date;
      if (typeof renderHydratingSnapshot === "function") {
        renderHydratingSnapshot();
      }
      return true;
    } catch (_) {
      return false;
    }
  },

  applyState(data) {
    this._patchMismatchDetected = false;
    if (!data || !Number.isSafeInteger(data.revision)) {
      throw new Error("服务器游戏档案不完整");
    }
    if (data.full_save !== true && !data.save && (data.patch || data.deleted)) {
      if (!SAVE || data.base_revision !== this.revision) {
        this._patchMismatchDetected = true;
        if (this.ready()) void this.refresh({ force: true });
        return false;
      }
      const merged = this.applyStatePatch(SAVE, data.patch, data.deleted);
      if (!merged || !merged.girls || !Array.isArray(merged.squad) || !merged.daily || !merged.mats ||
          !merged.cleared || !merged.stars) {
        this._patchMismatchDetected = true;
        if (this.ready()) void this.refresh({ force: true });
        return false;
      }
      SAVE = merged;
      this.revision = data.revision;
      if (typeof data.etag === "string" && data.etag) this.etag = data.etag;
      if (this.profile) {
        this.profile.save = SAVE;
        this.profile.revision = this.revision;
      }
      if (merged.daily?.date) this.lastTodayKey = merged.daily.date;
      if (data.progression_rules && this.profile?.progression) this.profile.progression.rules = data.progression_rules;
      if (Number.isSafeInteger(merged.activity?.rest_until)) this.runRestUntil = merged.activity.rest_until;
      this.scheduleSnapshotSave();
      return true;
    }
    const s = data && data.save;
    if (!s || !s.girls || !Array.isArray(s.squad) || !s.daily || !s.mats ||
        !s.cleared || !s.stars) {
      throw new Error("服务器游戏档案不完整");
    }
    if (data.revision < this.revision && !this.isHydrating) return false;
    SAVE = s;
    this.revision = data.revision;
    if (typeof data.etag === "string" && data.etag) this.etag = data.etag;
    if (this.profile) {
      this.profile.save = SAVE;
      this.profile.revision = this.revision;
    }
    if (s.daily?.date) this.lastTodayKey = s.daily.date;
    if (data.progression_rules && this.profile?.progression) this.profile.progression.rules = data.progression_rules;
    if (Number.isSafeInteger(s.activity?.rest_until)) this.runRestUntil = s.activity.rest_until;
    this.scheduleSnapshotSave();
    return true;
  },

  /* ---------- 请求封装 ---------- */
  async request(path, method, body, headers) {
    const url = new URL(SITE.apiBase + path, location.href);
    if (url.origin !== location.origin) throw new Error("仅支持同站点登录");
    const controller = new AbortController();
    const isBounty = path === SITE.ep.bounty || (typeof path === "string" && path.startsWith(SITE.ep.bountyReplay));
    const timeout = path === SITE.ep.action || path === SITE.ep.start || isBounty ? SITE.actionTimeoutMs : SITE.requestTimeoutMs;
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const r = await fetch(url.href, {
        method: method || "GET",
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
        headers: Object.assign({ "Content-Type": "application/json" }, headers),
        body: body ? JSON.stringify(body) : undefined,
      });
      // HTTP Date is server time; monotonic elapsed time ignores local clock changes.
      const serverDate = r.headers && r.headers.get("Date");
      const serverTime = serverDate && Date.parse(serverDate);
      if (Number.isFinite(serverTime)) {
        this.serverClock = { time: serverTime, sampledAt: performance.now() };
      }
      const etag = (r.headers && typeof r.headers.get === "function" ? r.headers.get("ETag") : "") || "";
      if (r.status === 304) {
        return { status: 304, ok: true, data: null, etag };
      }
      let d = null;
      try { d = await r.json(); } catch (e) {}
      return { status: r.status, ok: r.ok, data: d, etag };
    } catch (e) {
      const error = new Error(e.name === "AbortError" ? "TIMEOUT" : e.message);
      if (e.name === "TypeError") error.code = "NETWORK";
      throw error;
    } finally {
      clearTimeout(timer);
    }
  },

  clearSession() {
    if (typeof stopGoldDrawView === "function") stopGoldDrawView();
    if (typeof clearAlmanac === 'function') clearAlmanac();
    if (typeof WhaleMarket !== 'undefined') WhaleMarket.clear();
    if (typeof clearSevenDay === 'function') clearSevenDay();
    if (this._snapshotSaveTimer) {
      clearTimeout(this._snapshotSaveTimer);
      this._snapshotSaveTimer = null;
    }
    if (this._snapshotIdleHandle && typeof cancelIdleCallback === "function") {
      cancelIdleCallback(this._snapshotIdleHandle);
      this._snapshotIdleHandle = null;
    }
    const previousUid = this.authUserId;
    this.sessionEpoch++;
    this.coldCatalog = false;
    this.accessToken = "";
    this.accessExpiresAt = 0;
    this.sessionId = "";
    this.authUserId = 0;
    this.runSessions.clear();
    this.revision = -1;
    this.activeRun = null;
    this.pendingAction = null;
    this.pendingStart = null;
    this.startingRun = false;
    this.runRestUntil = 0;
    this.lastProfileSyncAt = 0;
    this.lastTodayKey = "";
    this.etag = "";
    this.isHydrating = false;
    this.swrSnapshotUid = 0;
    this.cache.clear();
    SAVE = null;
    this.serverOK = false;
    this.profile = null;
    SITE_ACCOUNT = null;
    if (typeof window !== "undefined" && window.StarfrostIDB && typeof window.StarfrostIDB.clearUserPrivateData === "function") {
      void window.StarfrostIDB.clearUserPrivateData(null);
    }
    if (typeof lockGame === "function") lockGame("请登录站点后进入游戏");
  },

  /* HttpOnly Cookie 只交给站点刷新接口；短期登录凭证只留在内存。 */
  async restoreSession() {
    if (this.sessionPromise) return this.sessionPromise;
    const epoch = this.sessionEpoch;
    const restore = async () => {
      const delays = [80, 200, 500];
      for (let attempt = 0; ; attempt++) {
        if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
        const headers = this.sessionId ? { "X-Auth-Session": this.sessionId } : {};
        const r = await this.request(SITE.ep.session, "POST", null, headers);
        if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
        const d = r.data;
        if (r.status === 409 && d && d.code === "AUTH_REFRESH_RACE" && attempt < delays.length) {
          await new Promise(resolve => setTimeout(resolve, delays[attempt]));
          continue;
        }
        if (r.status === 401) {
          this.clearSession();
          throw new Error("AUTH");
        }
        if (r.status === 409 && d && d.code === "AUTH_SESSION_MISMATCH") {
          this.clearSession();
          throw new Error("AUTH_SESSION_CHANGED");
        }
        const bundle = d && d.data;
        if (!r.ok || !d || !d.success || !bundle) {
          const error = new Error((d && d.message) || ("HTTP " + r.status));
          error.status = r.status;
          error.code = d && d.code;
          throw error;
        }
        if (typeof bundle.access_token !== "string" || !bundle.access_token ||
            bundle.token_type !== "Bearer" || !Number.isFinite(bundle.access_expires_at) ||
            bundle.access_expires_at <= this.serverNow() / 1000 ||
            !bundle.user || !Number.isInteger(bundle.user.id) || bundle.user.id <= 0 ||
            !bundle.session || !bundle.session.sid || bundle.session.current !== true) {
          throw new Error("站点登录信息不完整");
        }
        if (this.sessionId && (bundle.session.sid !== this.sessionId || bundle.user.id !== this.authUserId)) {
          this.clearSession();
          throw new Error("AUTH_SESSION_CHANGED");
        }
        this.accessToken = bundle.access_token;
        this.accessExpiresAt = bundle.access_expires_at;
        this.sessionId = bundle.session.sid;
        this.authUserId = bundle.user.id;
        return;
      }
    };
    // 与站点主页面共用锁，避免两个标签同时轮转刷新 Cookie。
    this.sessionPromise = (navigator.locks
      ? navigator.locks.request("new-api:auth-refresh", { mode: "exclusive" }, restore)
      : restore()).finally(() => { this.sessionPromise = null; });
    return this.sessionPromise;
  },

  async api(path, method, body, extraHeaders) {
    const res = await this.apiWithMeta(path, method, body, extraHeaders);
    return res.data;
  },

  async apiWithMeta(path, method, body, extraHeaders) {
    const epoch = this.sessionEpoch;
    try {
      if (!this.accessToken || this.accessExpiresAt <= this.serverNow() / 1000 + 60) {
        await this.restoreSession();
      }
      if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
      const buildHeaders = () => Object.assign({ Authorization: "Bearer " + this.accessToken }, extraHeaders || {});
      let r = await this.request(path, method, body, buildHeaders());
      if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
      // 仅重试被鉴权层拒绝的请求，不重放网络失败或已到达结算层的请求。
      if (r.status === 401) {
        await this.restoreSession();
        if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
        r = await this.request(path, method, body, buildHeaders());
      }
      if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
      if (r.status === 401) {
        this.clearSession();
        throw new Error("AUTH");
      }
      if (r.status === 304) {
        this.lastError = "";
        return { status: 304, data: null, etag: r.etag || "" };
      }
      const d = r.data;
      if (!r.ok || !d || d.success !== true) {
        const error = new Error((d && d.message) || ("HTTP " + r.status));
        error.status = r.status;
        error.code = d && d.code;
        if (error.code === "GACHA_REST" && Number.isSafeInteger(d.rest_until)) {
          this.runRestUntil = d.rest_until;
          if (typeof updateStageRunLimits === "function") updateStageRunLimits();
        }
        throw error;
      }
      this.lastError = "";
      return { status: r.status, data: d.data, etag: r.etag || "" };
    } catch (e) {
      if (epoch !== this.sessionEpoch && e.message !== "AUTH" && e.message !== "AUTH_SESSION_CHANGED") {
        throw new Error("AUTH_SESSION_CHANGED");
      }
      this.lastError = e.message;
      throw e;
    }
  },

  /* 刷新站点余额与今日产出 */
  refresh(options) {
    if (this.profilePromise) return this.profilePromise;
    this.connecting = true;
    this.profilePromise = this.refreshProfile(options).finally(() => {
      this.connecting = false;
      this.profilePromise = null;
    });
    return this.profilePromise;
  },

  refreshIfStale(options = 30000) {
    const config = typeof options === "number" ? { maxAgeMs: options } : (options || {});
    const maxAgeMs = Number.isFinite(config.maxAgeMs) ? config.maxAgeMs : 30000;
    if (this.profilePromise) return this.profilePromise;
    if (!config.force && this.ready() && this.profile && this.lastProfileSyncAt &&
        !this.isDayChanged() && Date.now() - this.lastProfileSyncAt < maxAgeMs) {
      return Promise.resolve(this.profile);
    }
    return this.refresh({ bypassEtag: Boolean(config.bypassEtag) });
  },

  cachedGet(key, path, ttlMs = 30000, force = false) {
    const epoch = this.sessionEpoch;
    const entry = this.cache.get(key);
    if (!force && entry && entry.epoch === epoch && entry.data && !this.isDayChanged() &&
        Date.now() - entry.fetchedAt < ttlMs) {
      return Promise.resolve(entry.data);
    }
    if (entry && entry.epoch === epoch && entry.promise) return entry.promise;
    const promise = this.api(path, "GET").then(data => {
      if (epoch === this.sessionEpoch) {
        this.cache.set(key, { epoch, data, fetchedAt: Date.now(), promise: null });
      }
      return data;
    }, err => {
      if (this.cache.get(key)?.promise === promise) this.cache.delete(key);
      throw err;
    });
    this.cache.set(key, {
      epoch,
      data: entry?.epoch === epoch ? entry.data : null,
      fetchedAt: entry?.epoch === epoch ? entry.fetchedAt : 0,
      promise,
    });
    return promise;
  },

  invalidateCache(key) {
    if (key) this.cache.delete(key);
    else this.cache.clear();
  },

  mergeStaticCatalog(profile, bundle) {
    if (!profile || !bundle) return profile;
    const staticKeys = [
      "feature_levels", "adventure_rules", "captain_rules", "voyage", "difficulty",
      "dispatch", "vigil", "cases", "stage_rewards", "cultivation", "training",
      "equipment", "artifact_grades", "gems", "chips_v4", "curios", "gold_draw", "carry",
    ];
    for (const key of staticKeys) {
      if (profile[key] === undefined && bundle[key] !== undefined) {
        profile[key] = bundle[key];
      }
    }
    if (bundle.progression) {
      profile.progression = Object.assign({}, bundle.progression, profile.progression || {});
      if (!profile.progression.dual_tiers && bundle.progression.dual_tiers) {
        profile.progression.dual_tiers = bundle.progression.dual_tiers;
      }
      if (!profile.progression.mark_offers && bundle.progression.mark_offers) {
        profile.progression.mark_offers = bundle.progression.mark_offers;
      }
      if (!profile.progression.branches && bundle.progression.branches) {
        profile.progression.branches = bundle.progression.branches;
      }
      if (!profile.progression.power_weights && bundle.progression.power_weights) {
        profile.progression.power_weights = bundle.progression.power_weights;
      }
    }
    if (profile.seven_day === undefined) {
      const sevenDayState = profile.save && profile.save.seven_day;
      profile.seven_day = sevenDayState && !sevenDayState.expired ? (bundle.seven_day || null) : null;
    }
    if (profile.items === undefined && bundle.items) {
      const claimed = profile.save && profile.save.almanac && profile.save.almanac.claimed;
      if (Array.isArray(claimed) && claimed.length === 1 && bundle.items.items) {
        const mats = (profile.save && profile.save.mats) || {};
        const messages = (profile.save && profile.save.mailbox && profile.save.mailbox.messages) || [];
        const filteredItems = Object.assign({}, bundle.items.items);
        const hiddenIds = [
          "season_ssr_choice",
          "season_a_choice",
          "season_paper_frame",
          "season_lamp_frame",
          "season_harbor_title",
        ];
        for (const id of hiddenIds) {
          const ownedInBag = (mats[id] || 0) > 0;
          const pendingInMail = messages.some(msg => !msg.claimed && msg.resources && (msg.resources[id] || 0) > 0);
          if (!ownedInBag && !pendingInMail) {
            delete filteredItems[id];
          }
        }
        profile.items = Object.assign({}, bundle.items, { items: filteredItems });
      } else {
        profile.items = bundle.items;
      }
    }
    return profile;
  },

  async loadStaticCatalog(version, prefetch = null) {
    if (!version || typeof version !== "string") return null;
    if (this.staticCatalogVersion === version && this.staticCatalog) {
      return this.staticCatalog;
    }
    if (this.staticCatalogPromise && this.staticCatalogPromiseVersion === version) {
      return this.staticCatalogPromise;
    }
    const idb = typeof window !== "undefined" ? window.StarfrostIDB : null;
    const endpoint = (SITE.ep && SITE.ep.staticCatalog) || "/api/user/gacha/static-catalog";
    const epoch = this.sessionEpoch;
    const load = (async () => {
      if (!prefetch && idb && typeof idb.getStaticCatalog === "function") {
        const cached = await idb.getStaticCatalog(version);
        if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
        if (cached?.catalog_version === version) {
          this.staticCatalog = cached;
          this.staticCatalogVersion = version;
          return cached;
        }
      }
      const candidate = prefetch && await prefetch;
      if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
      const fetched = candidate?.catalog_version === version ? candidate
        : await this.api(endpoint + "?v=" + encodeURIComponent(version), "GET");
      if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
      if (fetched?.catalog_version !== version) {
        throw new Error("静态规则目录版本不匹配，请重新读取");
      }
      this.staticCatalog = fetched;
      this.staticCatalogVersion = version;
      if (idb && typeof idb.putStaticCatalog === "function") {
        void idb.putStaticCatalog(version, fetched);
      }
      return fetched;
    })().finally(() => {
      if (this.staticCatalogPromise === load) {
        this.staticCatalogPromise = null;
        this.staticCatalogPromiseVersion = "";
      }
    });
    this.staticCatalogPromise = load;
    this.staticCatalogPromiseVersion = version;
    return load;
  },

  async fetchReplay(path) {
    path += (path.includes("?") ? "&" : "?") + "view=play4";
    const epoch = this.sessionEpoch;
    const uid = this.authUserId;
    const idb = typeof window !== "undefined" ? window.StarfrostIDB : null;
    if (uid && idb && typeof idb.getReplay === "function") {
      const cached = await idb.getReplay(uid, path);
      if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
      if (cached) return cached;
    }
    const data = await this.api(path, "GET");
    if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
    if (uid && data && idb && typeof idb.putReplay === "function") {
      void idb.putReplay(uid, path, data);
    }
    return data;
  },

  async refreshProfile(options) {
    const epoch = this.sessionEpoch;
    const bypassEtag = Boolean(options && (options.force || options.bypassEtag));
    const profilePath = this.compactEnabled
      ? SITE.ep.profile + (SITE.ep.profile.includes("?") ? "&compact=1" : "?compact=1")
      : SITE.ep.profile;
    try {
      if (!this.accessToken || this.accessExpiresAt <= this.serverNow() / 1000 + 60) {
        await this.restoreSession();
      }
      if (epoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
      // 账号隔离：若本地 SWR 快照归属不同账号，立即丢弃并清空旧账号本地隐私缓存。
      if (this.swrSnapshotUid && this.authUserId && this.swrSnapshotUid !== this.authUserId) {
        this.isHydrating = false;
        this.swrSnapshotUid = 0;
        this.etag = "";
        this.revision = -1;
        this.profile = null;
        this.activeRun = null;
        SAVE = null;
        SITE_ACCOUNT = null;
        if (typeof window !== "undefined" && window.StarfrostIDB && typeof window.StarfrostIDB.clearUserPrivateData === "function") {
          void window.StarfrostIDB.clearUserPrivateData(null);
        }
      }
      const canConditional = !bypassEtag && Boolean(this.etag && this.profile && SAVE &&
        (this.swrSnapshotUid === this.authUserId || this.serverOK));
      const reqHeaders = canConditional ? { "If-None-Match": this.etag } : null;
      // The catalog route returns the current version without a query. Race
      // it only after login, on a known empty cache. The profile chooses v.
      const prefetch = this.coldCatalog && this.compactEnabled && !this.staticCatalog &&
        !this.profile && !canConditional && SITE.ep.staticCatalog
        ? this.api(SITE.ep.staticCatalog, "GET").catch(() => null) : null;
      this.coldCatalog = false;
      let resp;
      try {
        resp = await this.apiWithMeta(profilePath, "GET", null, reqHeaders);
      } catch (e) {
        // 切换站点账号后只重新读取档案，写操作不会转交给新账号。
        if (e.message !== "AUTH_SESSION_CHANGED") throw e;
        resp = await this.apiWithMeta(profilePath, "GET", null, null);
      }
      if (resp.status === 304 && this.profile && SAVE) {
        if (resp.etag) this.etag = resp.etag;
        this.isHydrating = false;
        this.swrSnapshotUid = 0;
        this.serverOK = true;
        this.lastError = "";
        this.lastProfileSyncAt = Date.now();
        this.lastTodayKey = SAVE.daily?.date || this.todayKey();
        if (!SITE_ACCOUNT) SITE_ACCOUNT = { uid: this.profile.user_id, name: this.profile.name, quota: this.profile.quota };
        if (this.activeRun) this.runSessions.set(this.activeRun.id, this.sessionId);
        this.scheduleSnapshotSave();
        return this.profile;
      }
      let d = resp.data;
      if (!d || d.user_id !== this.authUserId) throw new Error("站点账号信息不匹配");
      const activeEpoch = this.sessionEpoch;
      if (d.catalog_version && (!d.cultivation || !d.items || !d.progression || !d.progression.branches)) {
        const bundle = await this.loadStaticCatalog(d.catalog_version, activeEpoch === epoch ? prefetch : null);
        if (activeEpoch !== this.sessionEpoch) throw new Error("AUTH_SESSION_CHANGED");
        this.mergeStaticCatalog(d, bundle);
      }
      if (resp.etag) d.etag = resp.etag;
      const accepted = this.applyState(d);
      this.isHydrating = false;
      this.swrSnapshotUid = 0;
      if (accepted) SITE_ACCOUNT = { uid: d.user_id, name: d.name, quota: d.quota };
      if (accepted) this.activeRun = d.active_run || null;
      else d = { ...this.profile, save: SAVE, revision: this.revision, active_run: this.activeRun };
      if (this.activeRun) this.runSessions.set(this.activeRun.id, this.sessionId);
      this.serverOK = true;
      if (this.activeRun) this.pendingStart = null;
      this.lastError = "";
      this.profile = d;
      if (resp.etag) this.etag = resp.etag;
      this.lastProfileSyncAt = Date.now();
      this.lastTodayKey = d.save?.daily?.date || this.todayKey();
      this.scheduleSnapshotSave();
      return d;
    } catch (e) {
      const transient = e.status === 429 || e.status >= 500 || e.message === "TIMEOUT" || e.code === "NETWORK";
      if (transient && epoch === this.sessionEpoch && this.ready()) {
        this.lastError = e.message;
        if (typeof toast === "function") toast("同步暂未成功，当前页面已保留，请稍后重试");
        return null;
      }
      this.isHydrating = false;
      this.swrSnapshotUid = 0;
      this.etag = "";
      this.serverOK = false;
      this.profile = null;
      SITE_ACCOUNT = null;
      this.lastError = e.message;
      let message = "暂时无法进入游戏，请重新验证；若仍失败，请重新登录站点";
      if (e.message === "AUTH" || e.message === "AUTH_SESSION_CHANGED") {
        message = "站点登录已失效或账号已切换，请重新登录站点";
      } else if (e.status === 429) {
        message = "验证过于频繁，请稍后点击重新验证";
      } else if (e.status >= 500) {
        message = "站点服务暂时不可用，请稍后点击重新验证";
      } else if (e.message === "TIMEOUT") {
        message = "连接站点超时，请检查网络后重新验证";
      } else if (e.code === "NETWORK") {
        message = "网络连接失败，请检查网络后重新验证";
      } else if (e.message === "站点登录信息不完整") {
        message = "站点登录信息校验失败，请重新登录站点";
      }
      if (typeof lockGame === "function") lockGame(message);
      return null;
    }
  },

  /* ---------- 副本：开局 / 结算 ---------- */
  async startRun(stageId) {
    const epoch = this.sessionEpoch;
    if (this.isHydrating) {
      if (typeof toast === "function") toast("正在同步最新档案，请稍候");
      return null;
    }
    if (this.profilePromise) await this.profilePromise;
    if (epoch !== this.sessionEpoch) { this.lastError = "AUTH_SESSION_CHANGED"; return null; }
    if (!this.ready() || this.startingRun) return null;
    // A previous attempt with an unknown outcome must keep its request ID.
    if (!this.pendingStart) {
      const access = globalThis.HarborAccess;
      const reason = access?.runProblem ? access.runProblem(stageId) :
        (access?.stageOpen?.(stageId) === false && "该挑战尚未开放");
      if (reason) { this.lastError = reason; return null; }
    }
    this.startingRun = true;
    try {
      if (this.pendingStart && this.pendingStart.stage !== stageId) {
        throw new Error("上一局开局结果未确认，请先重新同步");
      }
      this.pendingStart ||= { stage: stageId, request_id: crypto.randomUUID() };
      const resp = await this.apiWithMeta(SITE.ep.start, "POST", this.pendingStart, this.patchRequestHeaders());
      const run = resp.data;
      if (run && resp.etag && !run.etag) run.etag = resp.etag;
      const applied = this.applyState(run);
      if (!applied && this._patchMismatchDetected && this.profilePromise) {
        await this.profilePromise;
      }
      this.pendingStart = null;
      this.activeRun = run;
      if (run && run.id) this.runSessions.set(run.id, this.sessionId);
      return run;
    } catch (e) {
      if (!gachaOutcomeUncertain(e) && this.pendingStart?.stage === stageId) this.pendingStart = null;
      this.lastError = e.message;
      return null;
    } finally {
      if (epoch === this.sessionEpoch) this.startingRun = false;
    }
  },

  async finishRun(runId, abandon) {
    const receiptPage = document.body.dataset.page;
    if (this.isHydrating) {
      if (typeof toast === "function") toast("正在同步最新档案，请稍候");
      return null;
    }
    if (runId && this.runSessions.get(runId) !== this.sessionId) {
      this.lastError = "AUTH_SESSION_CHANGED";
      return null;
    }
    if (!this.sessionId || !runId) return null;
    try {
      const body = { run_id: runId };
      if (abandon === true) body.abandon = true;
      const resp = await this.apiWithMeta(SITE.ep.finish, "POST", body, this.patchRequestHeaders());
      const d = resp.data;
      if (d && resp.etag && !d.etag) d.etag = resp.etag;
      const previous = SAVE;
      const accepted = this.applyState(d);
      if (!accepted && this._patchMismatchDetected && this.profilePromise) {
        await this.profilePromise;
      }
      if (accepted && SITE_ACCOUNT && Number.isSafeInteger(d.wallet_quota)) {
        SITE_ACCOUNT.quota = d.wallet_quota;
      }
      this.runSessions.delete(runId);
      this.activeRun = null;
      if (accepted && abandon !== true && typeof playRewardReceipt === "function") {
        try { playRewardReceipt("battle_loot", d, {previous, page:receiptPage}); } catch (_) { /* Presentation must not change an accepted receipt. */ }
      }
      return d;
    } catch (e) {
      this.lastError = e.message;
      return null;
    }
  },

  /* ---------- 仓库 ---------- */
  async warehouse() {
    if (!this.ready()) return null;
    try { return await this.api(SITE.ep.warehouse, "GET"); } catch (e) { return null; }
  },

  async activate(cardId) {
    if (this.isHydrating) return { ok: false, msg: "正在同步最新档案，请稍候" };
    if (!this.ready()) return { ok: false, msg: "请先登录站点" };
    try {
      const d = await this.api(SITE.ep.activate, "POST", { card_id: cardId });
      return { ok: true, card: d };
    } catch (e) {
      return { ok: false, msg: e.message };
    }
  },

  /* 只提交操作意图；重试未确认的操作沿用同一幂等键。 */
  async mutate(action, fields, options) {
    if (this.isHydrating) {
      if (typeof toast === "function") toast("正在同步最新档案，请稍候");
      return null;
    }
    if (!this.ready()) return null;
    if (this.mutationBusy) { toast("操作正在处理，请稍候"); return null; }
    if (!this.pendingAction) {
      const access = globalThis.HarborAccess;
      if (access?.actionOpen?.(action, fields) === false) return null;
      const reason = access?.actionProblem?.(action, fields);
      if (reason) { this.lastError = reason; toast(reason); return null; }
    }
    const fingerprint = JSON.stringify({ action, ...fields });
    if (this.pendingAction && this.pendingAction.fingerprint !== fingerprint) {
      showPendingAction("上一操作结果未确认，请先重试原操作");
      return null;
    }
    this.pendingAction ||= {
      fingerprint,
      body: { action, ...fields, request_id: crypto.randomUUID() },
    };
    return this.retryPendingAction(options);
  },

  async retryPendingAction(options) {
    if (!this.ready() || this.mutationBusy || !this.pendingAction) return null;
    const pending = this.pendingAction;
    const receiptPage = document.body.dataset.page;
    this.mutationBusy = true;
    try {
      const d = await this.submitPendingAction(pending, options);
      if (this.pendingAction !== pending) return null;
      const previous = SAVE;
      const accepted = this.applyState(d);
      if (!accepted && this._patchMismatchDetected && this.profilePromise) {
        await this.profilePromise;
      }
      if (accepted && pending.body.action.startsWith("guild_") && this.profile) {
        this.profile.guild = d.guild || null;
      }
      const balance = d.exchange?.wallet_quota ?? d.sweep?.wallet_quota;
      if (accepted && SITE_ACCOUNT && Number.isSafeInteger(balance)) {
        SITE_ACCOUNT.quota = balance;
        if (this.profile) this.profile.quota = balance;
      }
      if (accepted && this.profile && d.sweep?.today) this.profile.today = d.sweep.today;
      this.pendingAction = null;
      if (accepted && (pending.body.action === "gacha" || pending.body.action === "voyage_sweep")) {
        try { globalThis.UnlockGuide?.onReceipt?.(pending.body, d); } catch (_) { /* A guide cannot invalidate a receipt. */ }
      }
      if (accepted && typeof playRewardReceipt === "function") {
        try { playRewardReceipt(pending.body.action, d, {previous, page:receiptPage}); } catch (_) { /* Presentation must not change an accepted receipt. */ }
      }
      return d;
    } catch (e) {
      if (this.pendingAction !== pending) return null;
      this.lastError = e.message;
      if (!gachaOutcomeUncertain(e)) this.pendingAction = null;
      if (this.pendingAction && this.ready()) showPendingAction(e.message);
      else toast(e.message === "AUTH" ? "登录已失效，请重新登录" : e.message);
      if (!this.pendingAction && this.ready() &&
          ((e.status === 409 && e.code !== "GACHA_RESOURCES_REQUIRED") ||
           e.code === "GACHA_STATE_CONFLICT" || e.code === "GACHA_VERSION_CONFLICT")) {
        void this.refresh({ force: true });
      }
      return null;
    } finally {
      this.mutationBusy = false;
    }
  },

  async submitPendingAction(pending, options) {
    // A batch has no animation player. Keep the response preference outside the intent.
    const summary = pending.body.action === "guild_attack" && options?.guildStatsOnly;
    const viewHeaders = summary ? {"X-Gacha-Guild-Stats":"1"} : undefined;
    const headers = summary ? {...this.patchRequestHeaders(), ...viewHeaders} : this.patchRequestHeaders();
    try {
      const resp = await this.apiWithMeta(SITE.ep.action, "POST", pending.body, headers);
      if (resp.data && resp.etag && !resp.data.etag) resp.data.etag = resp.etag;
      return resp.data;
    } catch (error) {
      if (!gachaOutcomeUncertain(error) || this.pendingAction !== pending) throw error;
      let receipt;
      try {
        receipt = await this.api(SITE.ep.actionReceipt, "POST", pending.body, viewHeaders);
      } catch (lookupError) {
        if (lookupError.code === "GACHA_REQUEST_REUSED" || this.pendingAction !== pending) throw lookupError;
        throw error;
      }
      if (this.pendingAction !== pending) throw new Error("AUTH_SESSION_CHANGED");
      if (receipt) return receipt;
      if (receipt === null && error.code === "GACHA_INTERNAL_ERROR") {
        const retryResp = await this.apiWithMeta(SITE.ep.action, "POST", pending.body, headers);
        if (retryResp.data && retryResp.etag && !retryResp.data.etag) retryResp.data.etag = retryResp.etag;
        return retryResp.data;
      }
      throw error;
    }
  },
};

/* 额度展示：quota -> E */
function quotaToE(quota) {
  return (quota / SITE.quotaPerE).toFixed(4);
}
