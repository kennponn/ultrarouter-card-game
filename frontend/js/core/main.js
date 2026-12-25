/* =====================================================
 * main.js —— 启动入口与全局事件
 * ===================================================== */

function boot() {
  Store.init();
  lockGame("正在确认站点登录并读取数据库档案…");
  if (typeof Store.hydrateFromSnapshot === "function") {
    void Store.hydrateFromSnapshot();
  }
  syncSiteAccount();
}

function lockGame(message) {
  document.body.classList.remove("swr-hydrating");
  delete document.body.dataset.swrHydrating;
  window.HarborAccess?.stop();
  window.UnlockGuide?.stop();
  window.resetWorldBoss?.();
  if (typeof cancelFormationDrag === "function") cancelFormationDrag();
  if (typeof closeSubmodal === "function") closeSubmodal(false);
  pageReturnTrail.length = 0;
  lastPrimaryPage = null;
  if (typeof stopGoldDrawView === "function") stopGoldDrawView();
  document.querySelectorAll('dialog[data-upgrade-picker], dialog[data-workshop-confirm], dialog#tower-panel').forEach(dialog => dialog.remove());
  if (typeof cancelUISequences === "function") cancelUISequences();
  if(typeof stopFriendsView==='function')stopFriendsView();
  if(typeof stopDualWingsView==='function')stopDualWingsView();
  if(typeof cancelGuildWarReplay==='function')cancelGuildWarReplay();
  if(typeof clearSevenDayReturnBar==='function')clearSevenDayReturnBar();
  document.body.classList.remove('contract-star-frame','contract-star-effect','dual-friend-frame');
  document.querySelectorAll('[data-contract-title]').forEach(e=>e.remove());
  if (typeof closeCodexDialogs === "function") closeCodexDialogs(false);
  if (typeof closeFleetOfficial === "function") closeFleetOfficial();
  closeGameDirectory();
  document.getElementById("app").classList.add("hidden");
  document.getElementById("title-screen").classList.remove("hidden");
  document.getElementById("auth-status").textContent = message;
  document.getElementById("auth-actions").classList.toggle("hidden", Store.connecting);
  document.getElementById("modal-mask").classList.add("hidden");
  document.getElementById("summon-fx").classList.add("hidden");
  if (BAT) {
    BAT.abort = true;
    dismissBattleMenu(BAT, false);
    window.BattleMotion?.cancelBattleMotion(BAT);
    BAT.vfx?.destroy();
  }
  BAT = null;
  battleRunning = false;
  document.body.classList.remove("in-battle");
}

function requireGame() {
  if (Store.ready()) return true;
  if (Store.isHydrating) {
    if (typeof toast === "function") toast("正在同步最新档案，请稍候");
    return false;
  }
  lockGame(Store.connecting ? "正在验证站点账号…" : "请登录站点后进入游戏");
  return false;
}

function renderHydratingSnapshot() {
  if (!Store.isHydrating || !SAVE) return;
  document.getElementById("title-screen")?.classList.add("hidden");
  document.getElementById("app")?.classList.remove("hidden");
  document.body.classList.add("swr-hydrating");
  document.body.dataset.swrHydrating = "1";
  document.body.dataset.page = "page-home";
  if (typeof renderTopbar === "function") renderTopbar();
  if (typeof renderHome === "function") renderHome();
  if (typeof renderSiteAccount === "function") renderSiteAccount();
}

function openHomeRanking(opener) {
  if (!requireGame() || battleRunning) return;
  return openFleetRanking("power", opener);
}

function openHomeMail(tab = "inbox") {
  if (!requireGame() || battleRunning) return;
  if (typeof openHarborMail === "function") return openHarborMail(tab);
  nav("page-mail");
}

function openHomeFriends(opener) {
  if (!requireGame() || battleRunning) return;
  if (typeof openGameFriends === "function") return openGameFriends(opener);
}

function unlockGame() {
  if (!Store.ready()) return;
  const wasHydrating = document.body.classList.contains("swr-hydrating");
  document.body.classList.remove("swr-hydrating");
  delete document.body.dataset.swrHydrating;
  const alreadyOpen = !wasHydrating && !document.getElementById("app").classList.contains("hidden");
  document.getElementById("title-screen").classList.add("hidden");
  document.getElementById("app").classList.remove("hidden");
  // A same-account refresh must not rebuild tabs, dialogs, or an in-progress form.
  if (alreadyOpen) {
    renderTopbar();
    const page = document.body.dataset.page;
    if (page === "page-almanac" && typeof renderAlmanac === "function") renderAlmanac();
    if (page === "page-whale" && typeof WhaleMarket !== "undefined") WhaleMarket.render();
    if (page === "page-seven-day" && typeof renderSevenDay === "function") renderSevenDay();
    if (page === "page-captain" && typeof renderCaptain === "function") renderCaptain();
    if (page === "page-festival" && typeof festivalView !== "undefined" && festivalView?.date !== SAVE.daily.date) renderFestival();
    if (page === "page-home") {
      if (typeof renderHome === "function") renderHome();
      else if (typeof renderFestivalToday === "function") renderFestivalToday();
    }
    if (page === "page-codex" && typeof renderCodex === "function") renderCodex();
    return;
  }
  if (battleRunning && BAT) { renderTopbar(); return; }
  const hash = (location.hash || "").replace(/^#/, "");
  let page = document.body.dataset.page || "page-home";
  if (hash && hash !== "battle" && document.getElementById("page-" + hash)) page = "page-" + hash;
  if (page === "page-battle") page = "page-stage";
  if (window.HarborAccess?.pending() || window.HarborAccess?.pageOpen(page) === false) page = "page-home";
  nav(page);
  window.HarborAccess?.start();
  if (Store.activeRun && Store.activeRun.result) resumeBattle(Store.activeRun);
}

/* 兜底：任何未捕获错误都提示出来，避免白屏无反馈 */
window.addEventListener("error", e => {
  if (typeof toast === "function") toast("运行错误：" + e.message);
});

/* 底部导航 */
document.querySelectorAll(".nav-btn").forEach(b =>
  b.addEventListener("click", () => {
    if (battleRunning && b.dataset.nav !== "page-battle") {
      return toast("战斗进行中，等结算后再离开");
    }
    if (b.dataset.nav === "page-stage" && typeof openVoyage === "function") {
      voyageSession().mode = "story";
      return openVoyage("story");
    }
    nav(b.dataset.nav);
  }));

/* 页内跳转按钮（主页 -> 副本/召唤） */
document.querySelectorAll("[data-nav]").forEach(el => {
  if (!el.classList.contains("nav-btn")) {
    el.addEventListener("click", () => {
      nav(el.dataset.nav);
      if (el.dataset.homePool && Store.ready()) selectDrawPool(el.dataset.homePool);
      if (el.dataset.arenaMode) pickArenaTab(el.dataset.arenaMode);
    });
  }
});

/* 召唤按钮 */
document.getElementById("btn-gacha-1").addEventListener("click", () => doGacha(1));
document.getElementById("btn-gacha-10").addEventListener("click", () => doGacha(10));
document.getElementById("btn-gacha-gold").addEventListener("click", () => doGacha(10, 'gold'));
document.getElementById("gacha-pools")?.addEventListener("click", () => {
  if (typeof renderTopbar === "function") renderTopbar();
});

if (typeof quickLaunchPage !== "function") {
  window.quickLaunchPage = function (pageId) {
    if (!requireGame() || battleRunning) return;
    closeGameDirectory(false);
    nav(pageId);
  };
}

/* 点遮罩关弹窗 */
document.getElementById("modal-mask").addEventListener("click", e => {
  if (e.target.id === "modal-mask") closeModal();
});

/* 返回游戏或站点切换账号时，同步账号；不在后台定时轮转登录 Cookie。 */
let lastHiddenAt = 0;
window.addEventListener("focus", () => {
  const hiddenMs = lastHiddenAt ? Date.now() - lastHiddenAt : 0;
  syncSiteAccount(true, { hiddenMs });
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden || document.visibilityState === "hidden") {
    lastHiddenAt = Date.now();
    return;
  }
  if (document.visibilityState === "visible") {
    const hiddenMs = lastHiddenAt ? Date.now() - lastHiddenAt : 0;
    lastHiddenAt = 0;
    syncSiteAccount(true, { hiddenMs });
  }
});

function onSiteSessionEvent(event) {
  if (!event || !["authenticated", "signed_out"].includes(event.kind) ||
      typeof event.sid !== "string" || !Number.isFinite(event.timestamp) ||
      Math.abs(Date.now() - event.timestamp) > 60000) return;
  if (event.kind === "signed_out" && event.sid !== Store.sessionId) return;
  if (event.kind === "authenticated" && event.sid === Store.sessionId) return;
  Store.clearSession();
  Store.lastError = "AUTH";
  if (event.kind === "authenticated") {
    const pending = Store.profilePromise || Promise.resolve();
    pending.then(() => {
      if (Store.sessionId !== event.sid) syncSiteAccount();
    });
  }
}

if (typeof BroadcastChannel !== "undefined") {
  const channel = new BroadcastChannel("new-api:auth-session");
  channel.addEventListener("message", event => onSiteSessionEvent(event.data));
} else {
  window.addEventListener("storage", event => {
    if (event.key !== "new-api:auth-session:event" || !event.newValue) return;
    try { onSiteSessionEvent(JSON.parse(event.newValue)); } catch (e) {}
  });
}

function toggleHarborEvents(force) {
  const panel = document.getElementById('event-drawer');
  if (!panel || panel.parentElement.classList.contains("single-row")) return;
  const open = force ?? panel.hidden;
  if (open) closeGameDirectory();
  panel.hidden = !open;
  const button = document.getElementById('event-toggle');
  button.setAttribute('aria-expanded', String(open));
  button.firstChild.nodeValue = open ? '›' : '‹';
  window.HarborAccess?.groups?.();
}
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('#event-shelf')) toggleHarborEvents(false);
});
function openHarborLog() {
  closeGameDirectory();
  showModal('<h3>航务记录</h3>' + document.getElementById('home-info').innerHTML + document.getElementById('site-account').innerHTML.replace('id="site-account-name"',''));
}
let directoryOpener = null;
function closeGameDirectory(restoreFocus = false) {
  const panel = document.getElementById("game-directory"), toggle = document.getElementById("directory-toggle");
  if (!panel || !toggle) return;
  panel.hidden = true;
  toggle.setAttribute("aria-expanded", "false");
  if (directoryOpener && directoryOpener !== toggle) directoryOpener.setAttribute("aria-expanded", "false");
  if (restoreFocus) {
    const target = (directoryOpener && directoryOpener.isConnected && !directoryOpener.closest("[hidden]")) ? directoryOpener : toggle;
    target.focus();
  }
}
function toggleGameDirectory(opener) {
  toggleHarborEvents(false);
  if (!requireGame() || battleRunning) return;
  const panel = document.getElementById("game-directory"), toggle = document.getElementById("directory-toggle");
  if (!panel || !toggle) return;
  if (!panel.hidden) return closeGameDirectory(true);
  directoryOpener = (opener && opener.nodeType === 1) ? opener : toggle;
  panel.querySelectorAll("details").forEach(node => { node.open = false; });
  panel.hidden = false;
  toggle.setAttribute("aria-expanded", "true");
  if (directoryOpener !== toggle) directoryOpener.setAttribute("aria-expanded", "true");
  panel.scrollTop = 0;
  [...panel.querySelectorAll(".ql-tile, summary, button")].find(el=>el.offsetWidth && !el.closest("header"))?.focus({preventScroll:true});
}
document.addEventListener("keydown", event => {
  if (event.key === "Escape") toggleHarborEvents(false);
  if (event.key === "Escape" && !document.getElementById("game-directory").hidden) closeGameDirectory(true);
});

let presenceBusy = false;
setInterval(async () => {
  if(presenceBusy || document.hidden || document.visibilityState !== "visible" || !Store.ready()) return;
  presenceBusy = true;
  const epoch=Store.sessionEpoch;
  try {
    const heartbeat = await Store.api(SITE.ep.presence,"POST",{});
    if(epoch===Store.sessionEpoch && Store.ready() && heartbeat?.online){
      Store.profile.online = heartbeat.online;
      renderOnlineRewards();
      if (typeof renderCheckinBadge === 'function') renderCheckinBadge();
    }
  } catch (_) { /* A failed heartbeat never fabricates offline roster entries. */ }
  finally { presenceBusy=false; }
},60000);

boot();
