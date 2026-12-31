/* =====================================================
 * ui.js —— 页面交互：导航 / 主页 / 召唤 / 编队 / 副本
 * ===================================================== */

function esc(value) {
  return String(value).replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[ch]);
}

const UI = (typeof window !== "undefined" && window.UI) ? window.UI : {};
UI.enhanceContainer = function(el) {
  if (!el) return;
  if (typeof window !== "undefined" && window.ItemIcons && typeof window.ItemIcons.enhance === "function") {
    window.ItemIcons.enhance(el);
  } else if (typeof enhanceItemUI === "function") {
    enhanceItemUI(el);
  }
  if (typeof window !== "undefined" && window.HarborAccess && typeof window.HarborAccess.apply === "function") {
    window.HarborAccess.apply(el);
  }
  if (typeof window !== "undefined" && window.FormationDrag && typeof window.FormationDrag.bind === "function") {
    window.FormationDrag.bind(el);
  } else if (typeof refreshFormationSelects === "function") {
    if (el.matches?.("[data-formation-selects]")) refreshFormationSelects(el);
    el.querySelectorAll?.("[data-formation-selects]").forEach(refreshFormationSelects);
  }
};
UI.mountHTML = function(el, html) {
  if (!el) return;
  el.innerHTML = html;
  UI.enhanceContainer(el);
};
if (typeof window !== "undefined") window.UI = UI;

function setTextIfChanged(el, text) {
  if (!el) return;
  const next = String(text);
  if (el.textContent !== next) el.textContent = next;
}
function setHiddenIfChanged(el, hidden) {
  if (!el) return;
  const next = Boolean(hidden);
  if (el.hidden !== next) el.hidden = next;
}

/* ---------- 页面路由 ---------- */
const PRIMARY_PAGES = new Set(["page-home", "page-squad", "page-cultivation", "page-stage", "page-captain"]);
const PRIMARY_LABELS = {
  "page-home": "港湾",
  "page-squad": "编队",
  "page-cultivation": "培养",
  "page-stage": "出航",
  "page-captain": "补给",
};
let lastPrimaryPage = null;
const pageReturnTrail = [];
let returningToPage = false;

const SUBPAGE_META = {
  "page-gacha": { title: "召唤", kicker: "星霜召唤厅", parent: "page-home", rule: "gacha", currency: () => ["代币", formatCurrency(SAVE?.token ?? 0)] },
  "page-shop": { title: "补给商店", kicker: "星霜补给站", parent: "page-home", rule: "shop", currency: () => ["代币", formatCurrency(SAVE?.token ?? 0)] },
  "page-arena": { title: "演武竞技场", kicker: "星霜演武场", parent: "page-stage", rule: "arena", currency: () => ["竞技币", formatCurrency(SAVE?.mats?.arena_coin ?? 0)] },
  "page-codex": { title: "伙伴图鉴名册", kicker: "角色档案库", parent: "page-squad", rule: "codex", currency: () => ["已解锁", `${Object.values(SAVE?.girls || {}).filter(g => g?.star > 0).length}/${typeof GIRLS !== "undefined" ? GIRLS.length : 0}`] },
  "page-adventure": { title: "冒险之路", kicker: "高难探索", parent: "page-stage", rule: "adventure", currency: () => ["冒险币", formatCurrency(SAVE?.mats?.adventure_coin ?? 0)] },
  "page-tower": { title: "试炼之塔", kicker: "晴空圣塔 · 登临试炼", parent: "page-stage", rule: "tower", currency: () => ["试炼币", formatCurrency(SAVE?.mats?.trial_coin ?? 0)] },
  "page-bounty": { title: "赏金竞技场", kicker: "三队淘汰赛", parent: "page-stage", rule: "bounty", currency: () => ["赏金币", formatCurrency(SAVE?.mats?.bounty_coin ?? 0)] },
  "page-guildwar": { title: "公会战与资源岛", kicker: "舰队争霸", parent: "page-stage", rule: "guildwar", currency: () => ["代币", formatCurrency(SAVE?.token ?? 0)] },
  "page-almanac": { title: "航季手册", kicker: "同舟归港", parent: "page-festival", rule: "festival" },
  "page-whale": { title: "鲸背灯市", kicker: "三程跑商", parent: "page-home" },
  "page-seven-day": { title: "七日挑战", kicker: "启航整备", parent: "page-home", rule: "festival" },
  "page-festival": { title: "港口活动", kicker: "庆典布告栏", parent: "page-captain", rule: "festival", currency: () => ["代币", formatCurrency(SAVE?.token ?? 0)] },
  "page-fleet": { title: "公会驻地", kicker: "星霜公会署", parent: "page-home", rule: "fleet", currency: () => ["公会贡献", formatCurrency(SAVE?.mats?.guild_coin ?? 0)] },
  "page-mail": { title: "邮箱与兑换码", kicker: "星霜邮务署", parent: "page-home", rule: "mail", currency: () => ["代币", formatCurrency(SAVE?.token ?? 0)] },
  "page-modes": { title: "远征与协作", kicker: "每周轮换首领", parent: "page-stage", rule: "modes", currency: () => ["远征币", formatCurrency(SAVE?.mats?.expedition_coin ?? 0)] },
  "page-growth": { title: "成长与契约中心", kicker: "契约 · 培养 · 试炼", parent: "page-cultivation", rule: "growth", currency: () => ["契约印", formatCurrency(SAVE?.progression?.marks ?? 0)] },
  "page-bag": { title: "物资背包", kicker: "后勤整备仓", parent: "page-captain", rule: "bag", currency: () => ["金币", formatCurrency(SAVE?.gold ?? 0)] },
  "page-cases": { title: "异闻调查", kicker: "星霜调查局", parent: "page-stage", rule: "cases", currency: () => ["代币", formatCurrency(SAVE?.token ?? 0)] },
  "page-worldboss": { title: "葬星讨伐", kicker: "全服协作世界首领", parent: "page-home", rule: "worldboss", currency: () => ["星耀秘核", formatCurrency(SAVE?.mats?.stellar_core ?? 0)] },
};

function renderSubpageBar(pageId) {
  const bar = document.getElementById("subpage-bar");
  if (!bar) return;
  const activePage = pageId || document.body?.dataset?.page || "page-home";
  const isSubpage = !PRIMARY_PAGES.has(activePage) && activePage !== "page-battle";
  setHiddenIfChanged(bar, !isSubpage);
  if (!isSubpage) return;
  const meta = SUBPAGE_META[activePage] || { title: "星霜航域", kicker: "子模块", parent: "page-home", rule: "default" };
  const targetParent = pageReturnTrail.at(-1) || (PRIMARY_PAGES.has(lastPrimaryPage) ? lastPrimaryPage : (meta.parent || "page-home"));
  const backLabel = document.getElementById("subpage-back-label");
  setTextIfChanged(backLabel, `‹ 返回${PRIMARY_LABELS[targetParent] || SUBPAGE_META[targetParent]?.title || ""}`);
  const kicker = document.getElementById("subpage-kicker");
  setTextIfChanged(kicker, meta.kicker);
  const title = document.getElementById("subpage-title");
  setTextIfChanged(title, meta.title);
  const currencyBox = document.getElementById("subpage-currency");
  if (currencyBox) {
    const tower = activePage === 'page-tower';
    if (currencyBox.dataset.towerBind !== String(tower)) {
      currencyBox.dataset.towerBind = String(tower);
      currencyBox.tabIndex = tower ? 0 : -1;
      currencyBox.onclick = tower ? () => towerOpenPanel('shop') : null;
      currencyBox.onkeydown = tower ? event => { if(['Enter',' '].includes(event.key)){event.preventDefault();towerOpenPanel('shop');} } : null;
      if(tower){currencyBox.setAttribute('role','button');currencyBox.setAttribute('aria-label','试炼币，打开试炼商店');}
      else {currencyBox.removeAttribute('role');currencyBox.removeAttribute('aria-label');}
    }
    if (SAVE && typeof meta.currency === "function") {
      const [cLabel, cVal] = meta.currency();
      setHiddenIfChanged(currencyBox, false);
      const lblEl = document.getElementById("subpage-currency-label");
      const valEl = document.getElementById("subpage-currency-val");
      if (lblEl && lblEl.dataset.currencyName !== cLabel) {
        lblEl.dataset.currencyName = cLabel;
        lblEl.textContent = cLabel;
        delete lblEl.dataset.itemLabel;
      }
      setTextIfChanged(valEl, cVal);
    } else {
      setHiddenIfChanged(currencyBox, true);
    }
  }
}

function navigateBackFromSubpage() {
  if (!requireGame() || battleRunning) return;
  if (typeof materialReturnLabel === "function" && materialReturnLabel() && typeof returnToMaterialWorkshop === "function") return returnToMaterialWorkshop();
  const cur = document.body?.dataset?.page || "";
  const fallback = SUBPAGE_META[cur]?.parent || "page-home";
  const target = pageReturnTrail.pop() || (PRIMARY_PAGES.has(lastPrimaryPage) ? lastPrimaryPage : fallback);
  returningToPage = true;
  try { nav(target); } finally { returningToPage = false; }
}

function quickLaunchPage(pageId) {
  if (!requireGame() || battleRunning) return;
  if (typeof closeGameDirectory === "function") closeGameDirectory(false);
  nav(pageId);
}

function nav(pageId, cultivationId) {
  if (window.HarborAccess?.pageOpen(pageId) === false || window.WORLD_BOSS_STATE?.battle) return;
  if (!requireGame() || !(PRIMARY_PAGES.has(pageId) || Object.hasOwn(SUBPAGE_META, pageId) || pageId === 'page-battle')) return;
  if (typeof battleRunning !== 'undefined' && battleRunning && pageId !== "page-battle") return toast("战斗进行中，等结算后再离开");
  if (pageId === "page-seven-day" && (typeof sevenDayVisible !== "function" || !sevenDayVisible())) pageId = "page-home";
  window.toggleHarborEvents?.(false);
  const previous = document.body.dataset.page;
  if (pageId !== 'page-stage') delete document.body.dataset.voyage;
  if (!returningToPage && previous && previous !== pageId && previous !== 'page-battle' && pageId !== 'page-battle') {
    if (PRIMARY_PAGES.has(pageId)) pageReturnTrail.length = 0;
    else { pageReturnTrail.push(previous); if (pageReturnTrail.length > 30) pageReturnTrail.shift(); }
  }
  if (previous === "page-shop" && typeof marketView !== "undefined") marketView.leave();
  if (previous === "page-cultivation" && previous !== pageId) {
    closeModal();
    document.getElementById("page-cultivation")?.replaceChildren();
  }
  if (pageId === "page-seven-day" && typeof clearSevenDayReturnBar === "function") clearSevenDayReturnBar();
  if (pageId === "page-cultivation" && document.querySelector("#modal-box .hero-workshop")) {
    document.getElementById("modal-box").replaceChildren();
  }
  if (typeof cancelFormationDrag === 'function') cancelFormationDrag();
  if (pageId !== "page-codex" && typeof closeCodexDialogs === "function") {
    closeCodexDialogs(false);
    if (typeof codexState !== "undefined" && codexState) codexState.reading=false;
  }
  document.querySelectorAll('dialog[open]').forEach(dialog => { dialog.close?.(); });
  if (pageId !== 'page-battle' && document.querySelector('#modal-mask:not(.hidden)')) closeModal();
  if (typeof stopGoldDrawView === "function") stopGoldDrawView();
  if (document.querySelector('#modal-mask:not(.hidden) .hero-workshop, #modal-mask:not(.hidden) .harbor-duty')) closeModal();
  if (typeof cancelUISequences === "function") cancelUISequences();
  if (typeof stopTowerScene === 'function') stopTowerScene();
  if (typeof stopFriendsView === 'function') stopFriendsView();
  if (typeof stopDualWingsView === 'function') stopDualWingsView();
  if (typeof stopBountyUpdates === 'function') stopBountyUpdates();
  if (typeof stopGuildWarUpdates === 'function') stopGuildWarUpdates();
  if (typeof stopWorldBossUpdates === 'function') stopWorldBossUpdates();
  if(pageId !== 'page-battle' && typeof cancelGuildWarReplay === 'function')cancelGuildWarReplay();
  if (typeof closeGameDirectory === "function") closeGameDirectory();
  if (typeof discardArtifactReturn === "function") discardArtifactReturn();
  stopArenaPolling();
  if (typeof stopGrowthRestTimer === "function") stopGrowthRestTimer();
  if (pageId === "page-arena") arenaTab = "ladder";
  document.querySelectorAll(".page").forEach(p =>
    p.classList.toggle("active", p.id === pageId));
  document.querySelectorAll(".nav-btn").forEach(b =>
    b.classList.toggle("active", b.dataset.nav === pageId));
  document.querySelectorAll(".nav-btn").forEach(button => {
    if (button.dataset.nav === pageId) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  document.body.classList.toggle("in-battle", pageId === "page-battle");  // 横屏战斗全屏态
  if (PRIMARY_PAGES.has(pageId)) lastPrimaryPage = pageId;
  document.body.classList.toggle("is-subpage", !PRIMARY_PAGES.has(pageId) && pageId !== "page-battle");
  document.body.dataset.page = pageId;                                    // 供样式按页面微调
  renderSubpageBar(pageId);
  const R = { "page-home": renderHome, "page-gacha": renderGacha,
              "page-cultivation": typeof renderCultivation === "function" ? () => renderCultivation(cultivationId) : null,
              "page-squad": renderSquad, "page-codex": typeof renderCodex === "function" ? renderCodex : null, "page-stage": renderStage,
              "page-modes": renderModes, "page-growth": typeof renderGrowth === "function" ? renderGrowth : null,
              "page-bag": renderBag, "page-shop": renderShop, "page-arena": renderArena,
              "page-adventure": typeof renderAdventure === "function" ? renderAdventure : null,
              "page-guildwar": typeof renderGuildWar === "function" ? renderGuildWar : null,
              "page-bounty": typeof renderBounty === "function" ? renderBounty : null,
              "page-tower": typeof renderTower === "function" ? renderTower : null,
              "page-captain": typeof renderCaptain === "function" ? renderCaptain : null,
              "page-almanac": typeof renderAlmanac === "function" ? renderAlmanac : null,
              "page-whale": typeof WhaleMarket !== "undefined" ? WhaleMarket.render : null,
              "page-seven-day": typeof renderSevenDay === "function" ? renderSevenDay : null,
              "page-festival": typeof renderFestival === "function" ? renderFestival : null,
              "page-fleet": typeof renderFleet === "function" ? renderFleet : null,
              "page-cases": typeof renderCases === "function" ? renderCases : null,
              "page-worldboss": () => {
                if (typeof renderWorldBoss === "function") renderWorldBoss();
                if (typeof refreshWorldBoss === "function") refreshWorldBoss(true);
              },
              "page-mail": typeof renderHarborMail === "function" ? renderHarborMail : null }[pageId];
  if (R) R();
  UI.enhanceContainer(document.getElementById(pageId));
  if (pageId === "page-modes") refreshModes();
  renderTopbar();
}

/* ---------- 顶部资源栏 ---------- */
const currencyUnits = ["", "万", "亿", "兆", "京", "垓", "秭", "穰", "沟", "涧", "正", "载"];

function formatCurrency(value) {
  const number = Number(value), magnitude = Math.abs(number);
  if (!Number.isFinite(number) || magnitude < 10000) return String(value);
  let scale = 10000, unit = 1;
  while (unit < currencyUnits.length - 1 && magnitude >= scale * 10000) {
    scale *= 10000;
    unit++;
  }
  const compact = Math.trunc(magnitude / (scale / 100)) / 100;
  return `${number < 0 ? "−" : ""}${compact}${currencyUnits[unit]}`;
}

function currencyAmount(value, unit = "") {
  const full = `${value}${unit}`, compact = `${formatCurrency(value)}${unit}`;
  return full === compact ? esc(full) : `<span title="${esc(full)}">${esc(compact)}</span>`;
}

const GAME_RESOURCE_LIMIT = 1_000_000_000;
const GAME_GOLD_LIMIT = 1_000_000_000_000_000;

function canReceiveGameResources(resources) {
  if (!SAVE) return false;
  return Object.entries(resources || {}).every(([id, amount]) => {
    let stock;
    if (id === "permits" || id === "marks") stock = SAVE.progression?.[id];
    else if (id.startsWith("shard:")) stock = SAVE.girls?.[id.slice(6)]?.shards;
    else if (["gold", "stamina", "token", "multi"].includes(id)) stock = SAVE[id];
    else stock = SAVE.mats?.[id];
    return Number.isSafeInteger(amount) && amount > 0 && (stock ?? 0) <= (id==='gold'?GAME_GOLD_LIMIT:GAME_RESOURCE_LIMIT) - amount;
  });
}

function renderTopbar() {
  if(typeof applyContractAppearance === "function")applyContractAppearance();
  if (!SAVE) return;
  if (typeof renderHarborMailBadge === "function") renderHarborMailBadge();
  if (typeof renderCheckinBadge === "function") renderCheckinBadge();
  if (typeof renderAlmanacBadge === "function") renderAlmanacBadge();
  if (typeof renderSevenDayBadge === "function") renderSevenDayBadge();
  window.HarborAccess?.sync();
  if (typeof renderOnlineRewards === 'function') renderOnlineRewards();
  if (typeof renderCaptainSummary === "function") renderCaptainSummary();
  if (typeof renderFestivalToday === "function") renderFestivalToday();
  const staminaEl = document.getElementById("res-stamina");
  if (staminaEl) {
    const staminaTitle = SAVE.stamina + "/" + SAVE.staminaMax;
    const staminaText = document.body.dataset.page === "page-home" && SAVE.stamina >= 1000000 ? formatCurrency(SAVE.stamina) + "/" + SAVE.staminaMax : staminaTitle;
    if (staminaEl.title !== staminaTitle) staminaEl.title = staminaTitle;
    setTextIfChanged(staminaEl, staminaText);
    const staminaDetail = `体力 ${staminaTitle}`;
    if (staminaEl.parentElement) {
      if (staminaEl.parentElement.dataset.itemTip) {
        if (staminaEl.parentElement.dataset.itemDetail !== staminaDetail) staminaEl.parentElement.dataset.itemDetail = staminaDetail;
      } else if (staminaEl.parentElement.title !== staminaDetail) {
        staminaEl.parentElement.title = staminaDetail;
      }
    }
  }
  const currencyResources = [["token", "代币", SAVE.token], ["gold", "金币", SAVE.gold], ["budget", "今日战斗代币", SAVE.daily.tokenGained || 0]];
  if (document.getElementById("res-site")) {
    const siteBalance = Store.serverOK && SITE_ACCOUNT ? quotaToE(SITE_ACCOUNT.quota || 0) : null;
    currencyResources.push(["site", "站点余额", siteBalance, " E"]);
  }
  const status = Store.connecting ? "同步中" : "未登录";
  const hydratingStatus = Store.isHydrating ? "同步中…" : status;
  for (const [id, label, amount, unit = ""] of currencyResources) {
    const value = document.getElementById(`res-${id}`);
    if (!value) continue;
    const displayStatus = id === "site" ? hydratingStatus : status;
    const nextText = amount === null ? displayStatus : `${formatCurrency(amount)}${unit}`;
    setTextIfChanged(value, nextText);
    const nextDetail = `${label} ${amount === null ? displayStatus : `${amount}${unit}`}`;
    if (value.parentElement) {
      if (value.parentElement.dataset.itemTip) {
        if (value.parentElement.dataset.itemDetail !== nextDetail) value.parentElement.dataset.itemDetail = nextDetail;
      } else if (value.parentElement.title !== nextDetail) {
        value.parentElement.title = nextDetail;
      }
    }
  }
  for (const balance of document.querySelectorAll('[data-sea-balance]')) {
    setTextIfChanged(balance, expeditionBalance(SAVE[balance.dataset.seaBalance]));
  }
  const multiEl = document.getElementById("res-multi");
  setTextIfChanged(multiEl, "x" + SAVE.multi + (SAVE.multiOn ? "（使用中）" : ""));

  // Sync Captain Plaque avatar & nickname
  if (typeof captainIdentity === "function") {
    const identity = captainIdentity();
    const nameEl = document.getElementById("res-captain-name");
    setTextIfChanged(nameEl, identity?.name && identity.name !== "昵称待同步" ? identity.name : "船长");
    const avatarEl = document.getElementById("topbar-captain-avatar");
    const portraitKey = identity?.portrait?.id || "anchor";
    if (avatarEl && avatarEl.dataset.portrait !== portraitKey) {
      avatarEl.innerHTML = identity?.portrait ? `<img src="${esc(identity.portrait.img)}" alt="">` : '<span class="ui-art" data-art="anchor" aria-hidden="true"></span>';
      avatarEl.dataset.portrait = portraitKey;
    }
  }

  // Dynamic Token vs Summon Ticket Capsule on Gacha Page
  const tokenPill = document.getElementById("res-token-pill");
  const summonPill = document.getElementById("res-summon-pill");
  const onGacha = document.body?.dataset?.page === "page-gacha";
  if (tokenPill && summonPill) {
    setHiddenIfChanged(tokenPill, onGacha);
    setHiddenIfChanged(summonPill, !onGacha);
    const activePool = document.querySelector('#gacha-pools [aria-pressed="true"]')?.dataset?.drawPool
      || document.getElementById("artifact-draw")?.dataset?.drawPool
      || "heroes";
    const summonLbl = document.getElementById("res-summon-label");
    const summonVal = document.getElementById("res-summon-val");
    let sLabel = "招募券", sText = "", sTitle = "";
    if (activePool === "gems") {
      const n = SAVE.mats?.gem_ticket || 0;
      sLabel = "宝石券"; sText = formatCurrency(n); sTitle = `宝石券 ${n}`;
    } else if (activePool === "chips") {
      const n = SAVE.mats?.chip_ticket || 0;
      sLabel = "芯片券"; sText = formatCurrency(n); sTitle = `芯片券 ${n}`;
    } else if (activePool === "curios") {
      const n = SAVE.mats?.curio_ticket || 0;
      sLabel = "寄存券"; sText = formatCurrency(n); sTitle = `奇物寄存券 ${n} · 星砂 ${SAVE.token || 0}`;
    } else if (activePool === "world") {
      const lim = SAVE.mats?.limited_ticket || 0;
      sLabel = "限定券"; sText = `${formatCurrency(lim)} · ${formatCurrency(SAVE.token || 0)}代`; sTitle = `限定券 ${lim} · 代币 ${SAVE.token || 0}`;
    } else {
      const permits = SAVE.progression?.permits || 0, lim = SAVE.mats?.limited_ticket || 0;
      sLabel = "招募券"; sText = lim > 0 ? `${formatCurrency(permits)} · 限${formatCurrency(lim)}` : formatCurrency(permits);
      sTitle = `招募券 ${permits} · 限定券 ${lim}`;
    }
    setTextIfChanged(summonLbl, sLabel);
    setTextIfChanged(summonVal, sText);
    if (summonPill.dataset.itemTip) {
      if (summonPill.dataset.itemDetail !== sTitle) summonPill.dataset.itemDetail = sTitle;
    } else if (summonPill.title !== sTitle) {
      summonPill.title = sTitle;
    }
  }

  // Sync 5-Tab Supply Red-Dot
  const supplyBadge = document.getElementById("nav-supply-badge");
  if (supplyBadge) {
    const journal = typeof captainJournal === "function" && Store.ready() ? captainJournal() : null;
    const hasReady = !!(journal?.current && (
      (typeof captainTasksReady === "function" && captainTasksReady(journal) > 0) ||
      journal.rules.supplies?.some(slot => typeof captainSupplyState === "function" && captainSupplyState(journal, slot) === "领取体力") ||
      journal.rules.chests?.some(chest => typeof captainChestReady === "function" && captainChestReady(journal, chest))
    ));
    setHiddenIfChanged(supplyBadge, !hasReady);
  }

  renderSubpageBar(document.body?.dataset?.page);
  if (typeof renderItemTopbar === "function") renderItemTopbar();
}

/* ---------- 通用弹窗 ---------- */
/* 标题与右上角关闭按钮都放进素材自带的藏青标题带（弹窗框的上边 62px），
   内容包在 .mb-scroll 里单独滚动，保证再长的掉落列表也不会把框撑破。 */
function showModal(html) {
  const box = document.getElementById("modal-box");
  const tpl = document.createElement("div");
  tpl.innerHTML = html.trim();
  const title = tpl.querySelector("h3");
  const rest = document.createElement("div");
  rest.innerHTML = tpl.innerHTML;
  const restTitle = rest.querySelector("h3");
  if (restTitle) restTitle.remove();

  box.innerHTML = "";
  // 标题直接挂在框上（绝对定位到素材的藏青标题带），不随内容滚动
  if (title) box.appendChild(title);
  if (title?.dataset.marina) box.dataset.marina = title.dataset.marina;
  else delete box.dataset.marina;
  const close = document.createElement("button");
  close.className = "mb-close";
  close.type = "button";
  close.setAttribute("aria-label", "关闭");
  close.title = "关闭";
  close.addEventListener("click", closeModal);
  box.appendChild(close);

  const scroll = document.createElement("div");
  scroll.className = "mb-scroll";
  while (rest.firstChild) scroll.appendChild(rest.firstChild);
  box.appendChild(scroll);
  document.getElementById("modal-mask").classList.remove("hidden");
  UI.enhanceContainer(box);
}
function closeModal(force) {
  if (force !== true && BAT && !BAT.abort && !BAT.settled && BAT.playbackComplete) {
    toast("结算尚未确认，请重试结算或重新同步");
    return;
  }
  if (typeof cancelFormationDrag === "function") cancelFormationDrag();
  if (typeof closeArtifactRankPicker === 'function') closeArtifactRankPicker();
  if (typeof closeGrowthConfirmation === 'function') closeGrowthConfirmation();
  if (typeof closeSubmodal === 'function') closeSubmodal(false);
  document.querySelectorAll('dialog[data-upgrade-picker]').forEach(dialog => dialog.remove());
  if (typeof stopFriendsView === 'function') stopFriendsView();
  document.getElementById("modal-mask").classList.add("hidden");
  if (typeof hideItemTooltip === "function") hideItemTooltip();
}
function showPendingAction(message) {
  if (!requireGame()) return;
  showModal(`<h3>操作尚未确认</h3><p>${esc(message)}<br>将使用原操作编号查询或重试，不会重复扣款。</p>
    <div class="modal-btns"><button class="gbtn gbtn-primary" data-pending-action onclick="retryGameAction()"><span>重试原操作</span></button></div>`);
}
async function retryGameAction() {
  if (!requireGame()) return;
  if (Store.pendingAction?.body.action === 'gold_draw' && typeof drawGold === 'function' && document.body.dataset.page === 'page-gacha' && drawPoolState().id === 'gold') {
    closeModal();
    await drawGold();
    return;
  }
  const pendingIntent = Store.pendingAction?.body;
  const epoch = Store.sessionEpoch, owner = Store.authUserId;
  const result = await Store.retryPendingAction();
  if (epoch !== Store.sessionEpoch || owner !== Store.authUserId || !Store.ready()) return;
  if (!result) {
    if (!Store.pendingAction && document.querySelector('#modal-mask:not(.hidden) [data-pending-action]')) closeModal();
    return;
  }
  if (typeof restoreAstralReceipt === "function") restoreAstralReceipt(pendingIntent, result);
  closeModal();
  if (pendingIntent?.action === 'world_pull' && typeof showWorldPull === 'function') {
    const state = currentWorldPool();
    state.busy = true;
    try {
      paintWorldIfVisible(state);
      await showWorldPull(state, result);
    } finally {
      state.busy = false;
    }
    if (state !== currentWorldPool() || !Store.ready()) return;
    if (worldPoolVisible()) await refreshWorldPool();
    if (state !== currentWorldPool() || !Store.ready()) return;
    renderTopbar();
    return toast("原操作已由数据库确认");
  }
  if (pendingIntent?.action === 'gacha' && standardPoolVisible() && !battleRunning) {
    const state = currentStandardSummon();
    state.busy = state.revealing = true;
    try {
      renderGacha();
      await revealSummonSSRs(state.results, () => state === currentStandardSummon() && standardPoolVisible());
    } finally {
      state.busy = state.revealing = false;
    }
    if (state !== currentStandardSummon() || !Store.ready() || !standardPoolVisible()) return;
    renderTopbar();
    renderGacha();
    return toast("原操作已由数据库确认");
  }
  if (battleRunning) renderTopbar();
  else nav(document.body.dataset.page || "page-home");
  if (result.room) { pickArenaTab("rooms"); }
  else if (result.queue) { await refreshArenaQueue(); }
  if (result.queue) { await Store.refresh(); renderTopbar(); }
  if (result.arena) showArenaResult(result.arena);
  if (result.adventure && document.body.dataset.page === "page-adventure") showAdventureResult(result);
  if (result.activity_battle?.report && !battleRunning) showActivityBattle(result.activity_battle, result.save?.tower?.last_battle_id);
  if (result.ladder) {
    lastArenaResult = result.ladder; lastArenaEpoch = Store.sessionEpoch;
    watchArenaResult();
  }
  if (result.guild_battle && !battleRunning) showGuildBattle(result.guild_battle);
  toast("原操作已由数据库确认");
}

/* ---------- 轻提示 ---------- */
function toast(msg) {
  const t = document.createElement("div");
  t.className = "ui-toast";
  t.setAttribute("role", "status");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2200);
}

/* ---------- Stage 2 通用去文字化视觉组件库 ---------- */
function uiItemTileHTML(opts = {}) {
  const {
    name = "物品", count = "", need = null, owned = null,
    rarity = "R", quality = "", iconHTML = "", img = "", art = "chest",
    onclick = "", disabled = false, attrs = "", tag = "button",
  } = opts;
  const short = need !== null && owned !== null && Number(owned) < Number(need);
  const badge = need !== null && owned !== null
    ? `${formatCurrency(owned)}/${formatCurrency(need)}`
    : (count !== "" && count !== null ? (typeof count === "number" ? `×${formatCurrency(count)}` : String(count)) : "");
  const visual = iconHTML
    || (img ? `<img src="${esc(img)}" alt="${esc(name)}" loading="lazy">` : `<span class="ui-art" data-art="${esc(art)}" aria-hidden="true"></span>`);
  const elTag = tag === "div" ? "div" : "button";
  return `<${elTag} ${elTag === "button" ? 'type="button"' : ""} class="ui-item-tile${short ? " is-short" : ""}" data-rarity="${esc(rarity)}"${quality ? ` data-quality="${esc(quality)}"` : ""}${disabled ? " disabled" : ""}${onclick ? ` onclick="${esc(onclick)}"` : ""} ${attrs} title="${esc(name)}">
    ${short ? '<span class="ui-item-plus" aria-hidden="true">+</span>' : ""}
    <span class="ui-item-art">${visual}</span>
    <span class="ui-item-name">${esc(name)}</span>
    ${badge ? `<span class="ui-item-count">${esc(badge)}</span>` : ""}
  </${elTag}>`;
}

function uiModeHeroHTML(opts = {}) {
  const { kicker = "STARFROST VOYAGE", title = "", pills = [], ruleKey = "", actionsHTML = "" } = opts;
  return `<header class="ui-mode-hero">
    <div class="ui-mode-hero-copy">
      <span class="ui-mode-hero-kicker">✦ ${esc(kicker)}</span>
      <h2 class="ui-mode-hero-title">${esc(title)}</h2>
      ${pills.length ? `<div class="ui-mode-hero-pills">${pills.map(([label, val]) => `<span class="ui-mode-pill">${esc(label)}<b>${esc(val)}</b></span>`).join("")}</div>` : ""}
    </div>
    <div class="ui-mode-hero-actions">
      ${actionsHTML}
      ${ruleKey ? `<button type="button" class="ui-rule-trigger" onclick="openRuleSheet('${esc(ruleKey)}', this)"><img src="assets/ui/stage2/hud-rule-book.webp" alt="" aria-hidden="true"><span>规则</span></button>` : ""}
    </div>
  </header>`;
}

const PAGE_RULES = {
  gacha: { title: "召唤说明", summary: "切换召唤池查看可获得的伙伴或装备。", items: ["点击召唤池内的规则与概率查看当前产出。", "召唤前请核对本次消耗的道具和数量。"] },
  shop: { title: "补给商店说明", summary: "个人专属补给货架，全服统一服务端结算扣款。", items: ["每日北京时间 09:00、14:00、21:00 自动刷新常规货架库存。", "代币、竞技币、试炼币、远征币等分舱商店各自使用对应玩法专属货币。", "购买体力补给包后可直接点击顶栏体力右侧「+」随时开启使用。"] },
  arena: { title: "演武竞技说明", summary: "包含每日天梯排位挑战、自由余额匹配与自定义房间。", items: ["排名挑战每日享有基础挑战次数，击败高排名对手可互换名次并解锁历史最高突破奖。", "每日北京时间 21:00 按当前天梯排名结算竞技奖励并通过邮箱发放。", "匹配对战与房间切磋支持自选档位，所有战果均由服务端权威演算。"] },
  codex: { title: "伙伴图鉴说明", summary: "查看伙伴立绘、技能、故事与碎片进度。", items: ["集齐指定数量的角色碎片即可在图鉴合成伙伴。", "获得整卡可贡献图鉴常驻属性；集齐羁绊所需整组伙伴后，为对应组员激活羁绊，无需上阵。"] },
  adventure: { title: "冒险之路说明", summary: "节点式海域探索玩法，产出冒险币与高阶养成物资。", items: ["按航线推进探索节点，遭遇守护敌舰、随机事件与补给宝箱。", "获得的冒险币可在冒险商店兑换珍稀突破与星盘材料。"] },
  tower: { title: "试炼之塔说明", summary: "500 层逐级攀登挑战，每 5 层设有里程碑实体宝箱。", items: ["首次开战锁定本轮攀登阵容，每通过一层立即记录最高层数。", "每日享有 1 次重置机会，重置后可对已达成扫荡条件的层数一键扫荡。", "每逢 5 的倍数层解锁突破宝箱，产出试炼币与高阶养成材料。"] },
  bounty: { title: "赏金竞技场说明", summary: "三支队伍三局两胜制每日淘汰赛事。", items: ["北京时间每日 19:30 报名截止，20:00 首轮自动开战；三队各 6 人，18 名角色不得重复。", "每轮开战前 30 秒锁定角色、站位与队序。三局两胜，2:0 时不打第三局；败者淘汰，同轮淘汰者并列名次。", "比赛结束且到达 21:00 后以邮件发奖，第 1 名奖励 1000 赏金币。赏金商店每周一 00:00 重置限购；自选箱在背包开启。"] },
  guildwar: { title: "公会战与资源岛说明", summary: "每周全名次排名赛，参赛成员获得独立资源岛权益。", items: ["北京时间每周一 20:00 截止报名并自动开战。每名成员保存一支最多 6 人的队伍，培养或换装后需重新保存。", "同场公会对战残血接力，阵亡成员退出；新的公会对战恢复全员。胜者争夺高名次，败者继续争夺较低名次。", "第 1 名每名有效参赛成员每日产出 30000 金币、高级强化石各 24、装备强化随机礼包 24、高级努力值 12、高级潜能石 16；第 2–4 名按排名奖励表分档，第 5 名起等差递减至末名为第 4 名的 50%，仅一家参赛也按冠军发放。", "权益从周一 20:00 累计 168 小时，到期未领收益保留。退出或换会不影响已锁定权益，悬停、聚焦或轻触岛屿可查看名字与日产量。"] },
  festival: { title: "港口活动说明", summary: "周期庆典日历、每日集章与限时港口委托。", items: ["完成当日庆典指定目标即可盖章领奖，累计集章数可开启阶段大奖。", "部分常驻特色委托（如异闻调查、强者世界）也可由此快速进入。"] },
  fleet: { title: "公会驻地说明", summary: "与伙伴共建母港，协力讨伐首领，参加每周公会战。", items: ["每天任选一项交付，升级母港并解锁新首领。已开放的副本永久保留。", "协力副本每日共用挑战次数，伤害由成员共同累计；每周一 00:00 重置。剩余次数与阶段奖励可在副本页查看。", "个人公会币用于公会商店兑换，每日北京时间 09:00、14:00、21:00 自动补货。", "公会战需要单独编队并报名，每周一 20:00 自动开战；排名决定个人资源岛产出。成员与职位页可查看成员和管理权限。"] },
  mail: { title: "邮箱与兑换码说明", summary: "查收竞技结算、维护补给信件，或输入礼包兑换码。", items: ["带附件的信件点击领取后直接入库，已读无附件信件可统一清理。", "在兑换码分页输入有效口令即可实时核验并发放奖励。"] },
  modes: { title: "远征与协作说明", summary: "每周轮换首领讨伐、航线抉择与队伍搭配。", items: ["根据每周首领特性选择路线增益与角色羁绊，挑战更高伤害评级。", "完成周常目标可获取远征币与契约成长资源。"] },
  growth: { title: "成长与契约中心说明", summary: "汇聚经验训练、招募券契约簿、契约印兑换与双队试炼。", items: ["完成日常、周常与七宿契约可稳定获取角色招募券与契约印。", "契约印可兑换角色碎片与外观。", "伙伴达到 12 星后可在培养页点亮星辉、突破星枢核。首次投入碎片即锁定路线，需整卡重生才能改选。"] },
  bag: { title: "物资背包说明", summary: "集中检视货币、突破材料、角色碎片及宝石/芯片/奇物库存。", items: ["点击材料或圣物可查看详细词条属性、持有数量与用途。角色装备与培养请在伙伴页面操作。", "缺少突破材料时可通过获取途径一键直达对应掉落关卡。"] },
  cases: { title: "异闻调查说明", summary: "独立于单卡养成的港口推理解密与线索收集玩法。", items: ["每日可开启调查卷宗，搜集证物并推演真相结局以赢取代币与培养物资。"] },
  worldboss: { title: "葬星讨伐说明", summary: "全服共享 100 层星髓血条的每日限时协作讨伐，采用世界首领专属独立战斗面板与服务端权威 20 回合演算。", items: ["每日 08:00 开启讨伐、23:00 停止入场、23:05 按累计伤害榜单通过邮箱发放排名奖励。", "每日 3 次免费讨伐（手打 1 次后解锁极速追击），无限次免费演练不消耗次数；击破双翼与星骨韧性可触发 BREAK 易伤。", "击杀首领可获终结斩杀大奖，斩杀前 60 秒内完成挑战的指挥官获曙光协击奖，全服可领星海凯旋礼并在残影模式继续冲榜。"] },
  default: { title: "星霜航务指南", summary: "所有战斗、养成与掉落均由服务端权威实时存档。", items: ["从港湾选择主线航海，或通过底部导航切换玩法。", "打开底部菜单可查看已开放的玩法。"] },
};

function codexRuleIcons(index) {
  const heroes = GIRLS.filter(g => SAVE.girls?.[g.id]?.star).slice(0, 3);
  for (const girl of GIRLS) if (heroes.length < 3 && !heroes.includes(girl)) heroes.push(girl);
  const faces = heroes.map(g => `<img src="${esc(g.img)}" alt="">`);
  return `<div class="guide-faces" aria-hidden="true">${index ? faces.join("") : '<img src="assets/ui/items/shard.webp" alt=""> ➜ ' + (faces[0] || '')}</div>`;
}

function openRuleSheet(ruleKey = "default", opener = document.activeElement) {
  if (!requireGame()) return;
  const spec = PAGE_RULES[ruleKey] || PAGE_RULES.default;

  if (ruleKey === "fleet") {
    const chapters = ["母港共建", "协力讨伐", "补给商店", "群岛公会战"];
    showModal(`<h3 class="guild-sheet-title">${esc(spec.title)}</h3>
      <ol class="guild-guide">${spec.items.map((line, idx) => `
        <li><h4><b>0${idx+1}</b> ${chapters[idx]}</h4><p>${esc(line)}</p></li>`).join("")}</ol>
      <div class="modal-btns"><button type="button" class="sf-btn sf-btn-gold" onclick="closeModal()">知道了</button></div>`);
    const close = document.querySelector("#modal-box .mb-close");
    close?.addEventListener("click", () => opener?.focus?.({preventScroll:true}), {once:true});
    return;
  }
  if (ruleKey === 'adventure' || ruleKey === 'tower') {
    const isTower = ruleKey === 'tower';
    const map = isTower ? `<div class="guide-spire"><b>塔顶<br>500层</b><b>5层</b><b>1层</b></div>
      <ol class="spire-steps">
        <li><span>${GIRLS.filter(g=>SAVE.squad?.includes(g.id)).concat(GIRLS).slice(0,2).map(g=>`<img src="${esc(g.img)}" alt="">`).join('')}</span>首次开战锁定阵容</li>
        <li><span><img src="assets/ui/tower-v2/icon-sweep.webp" alt=""></span>每日可重置 1 次，<br>重置后可扫荡达标楼层</li>
        <li><span><img src="assets/ui/tower-v2/node-chest.webp" alt=""></span>每 5 层解锁宝箱<img src="assets/ui/items/trial_coin.webp" alt="试炼币"><img src="assets/ui/items/chip_xp.webp" alt="强化石"></li>
      </ol>` : `<div class="guide-route"><span><img src="assets/ui/module-replica/voyage/blades.webp" alt="">守敌</span><span><strong>?</strong>随机事件</span><span><img src="assets/ui/module-replica/harbor/coffer.webp" alt="">补给宝箱</span><span>商店</span></div>
      <div class="route-coin"><img src="assets/ui/items/adventure_coin.webp" alt=""><b>冒险币</b>可在商店兑换养成物资<img src="assets/ui/items/gem_xp.webp" alt=""><img src="assets/ui/items/dial.webp" alt=""></div>`;
    showModal(`<h3 data-marina="${ruleKey}-map">${esc(spec.title)}</h3><section class="map-guide" aria-label="${esc(spec.summary)}">
      ${map}<span class="treasury-sr">${esc(spec.items.join(' '))}</span>
      <div class="modal-btns"><button type="button" class="gbtn gbtn-primary" onclick="closeModal()">明白了</button></div></section>`);
  } else if (ruleKey === 'festival') {
    showModal(`<section class="port-guide" aria-label="港口活动说明">
      <h3>港口活动说明</h3><div class="port-fair"></div>
      <p><img src="assets/ui/module-replica/port/calendar.webp" alt="">完成当日委托，获得奖励与航章</p>
      <p><img src="assets/ui/module-replica/port/chest-5.webp" alt="">累计收集航章，解锁本周宝箱</p>
      <button type="button" class="sea-btn" onclick="closeModal()">知道了</button>
    </section>`);
  } else showModal(`<h3 data-marina="guide">${esc(spec.title)}</h3>
    <section class="ui-rule-sheet" data-guide="${esc(ruleKey)}" aria-label="${esc(spec.title)}">
      <div class="ui-rule-banner">
        <img src="assets/ui/stage2/hud-rule-book.webp" alt="" aria-hidden="true">
        <div><b>核心机制速览</b><p>${esc(spec.summary)}</p></div>
      </div>
      <ol class="ui-rule-list">
        ${spec.items.map((line, idx) => `<li>${ruleKey === "codex" ? codexRuleIcons(idx) : `<i>${idx + 1}</i>`}<span>${esc(line)}</span></li>`).join("")}
      </ol>
      <div class="modal-btns">
        <button type="button" class="gbtn gbtn-sm gbtn-primary" onclick="closeModal()"><span>明白了</span></button>
      </div>
    </section>`);
  const close = document.querySelector("#modal-box .mb-close");
  if (close && opener?.focus) {
    const epoch = Store.sessionEpoch;
    close.addEventListener("click", () => { if (Store.sessionEpoch === epoch) opener.focus({ preventScroll: true }); }, { once: true });
  }
}

function openCurrentPageRules(opener = document.activeElement) {
  const page = document.body?.dataset?.page || "page-home";
  const key = SUBPAGE_META[page]?.rule || "default";
  openRuleSheet(key, opener);
}

function staminaPackArt(amount) {
  return Number(amount) >= 120 ? "assets/ui/items/stamina_pack_120.webp" : Number(amount) >= 60 ? "assets/ui/items/stamina_pack_60.webp" : "assets/ui/items/stamina.webp";
}

function openStaminaSupplyModal(opener = document.activeElement) {
  if (!requireGame()) return;
  const journal = typeof captainJournal === "function" ? captainJournal() : null;
  const supplies = journal?.rules?.supplies || [];
  const configuredPacks = Store.profile?.market?.stamina_packs || { stamina_pack_30: 30, stamina_pack_60: 60, stamina_pack_120: 120 };
  const packEntries = Object.entries(configuredPacks)
    .filter(([id]) => /^stamina_pack_\d+$/.test(id))
    .sort((a, b) => Number(a[1]) - Number(b[1]));

  const mealsHTML = supplies.length
    ? `<div class="stamina-meal-grid">${supplies.map((slot, index) => {
        const state = typeof captainSupplyState === "function" ? captainSupplyState(journal, slot) : "待同步";
        const ready = state === "领取体力";
        return `<article class="stamina-meal-card" data-ready="${ready}">
          <small>${String(slot.start).padStart(2, "0")}:00 – ${String(slot.end).padStart(2, "0")}:00</small>
          <b>${esc(slot.name)}</b>
          <img src="assets/ui/module-replica/marina/meal-${index % 3}.webp" alt="">
          <span>+${esc(slot.stamina)} 体力</span>
          <button type="button" class="stamina-claim-icon" aria-label="${esc(slot.name)}：${esc(state)}，体力 +${esc(slot.stamina)}" title="${esc(state)}" ${ready ? `onclick="claimQuickGalleyMeal('${esc(slot.id)}')"` : "disabled"}>
            <img src="assets/ui/stage2/hud-stamina-plus.webp" alt=""><span>${esc(state)}</span>
          </button>
        </article>`;
      }).join("")}</div>`
    : `<p class="modal-note">今日时段餐食待同步，可前往「补给」页查看完整航务。</p>`;

  const packsHTML = `<div class="ui-item-grid">${packEntries.map(([id, amount]) => {
    const owned = SAVE?.mats?.[id] || 0;
    const label = Store.profile?.items?.items?.[id]?.name || `${amount} 体力补给包`;
    return uiItemTileHTML({
      name: `+${amount}`,
      count: owned,
      rarity: Number(amount) >= 120 ? "SSR" : Number(amount) >= 60 ? "SR" : "R",
      img: staminaPackArt(amount),
      disabled: owned <= 0,
      onclick: owned > 0 ? `useQuickStaminaPack('${id}')` : "",
      attrs: `data-quick-stamina-pack="${esc(id)}" aria-label="${esc(label)}，持有 ${owned}"`,
    });
  }).join("")}</div>`;

  showModal(`<h3 data-marina="supply">体力快捷补给仓</h3>
    <section class="stamina-supply-modal" aria-label="体力快捷补给">
      <div class="stamina-supply-meter">
        <div>
          <img src="assets/ui/stage2/hud-stamina-plus.webp" alt="" aria-hidden="true">
          <div>
            <div class="modal-note">当前储备体力</div>
            <strong>${esc(SAVE.stamina)} / ${esc(SAVE.staminaMax)}</strong>
          </div>
        </div>
        <button type="button" class="gbtn gbtn-sm" onclick="closeModal();nav('page-shop')"><span>前往商店 ›</span></button>
      </div>
      <div class="stamina-supply-section">
        <h4>定时餐点 <small>满体力也可领取</small></h4>
        ${mealsHTML}
      </div>
      <div class="stamina-supply-section">
        <h4>随身补给 <small>点击使用</small></h4>
        ${packsHTML}
      </div>
    </section>`);
  const close = document.querySelector("#modal-box .mb-close");
  if (close && opener?.focus) {
    const epoch = Store.sessionEpoch;
    close.addEventListener("click", () => { if (Store.sessionEpoch === epoch) opener.focus({ preventScroll: true }); }, { once: true });
  }
}

async function claimQuickGalleyMeal(supplyId) {
  if (!requireGame() || Store.mutationBusy) return;
  const epoch = Store.sessionEpoch;
  const journal = typeof captainJournal === "function" ? captainJournal() : null;
  const supply = journal?.rules?.supplies?.find(rule => rule.id === supplyId);
  if (!journal?.current || !supply || (typeof captainSupplyState === "function" && captainSupplyState(journal, supply) !== "领取体力")) return;
  const receipt = await Store.mutate("captain_supply", { item_id: `${journal.day}:${supply.id}` });
  if (epoch !== Store.sessionEpoch || !Store.ready()) return;
  renderTopbar();
  if (document.body.dataset.page === "page-captain" && typeof renderCaptain === "function") renderCaptain();
  if (document.querySelector("#modal-mask:not(.hidden) .stamina-supply-modal")) openStaminaSupplyModal();
  if (receipt) toast((receipt.drops || []).join(" · ") || `已领取 ${supply.name}`);
}

async function useQuickStaminaPack(packId) {
  if (!requireGame() || Store.mutationBusy || (SAVE?.mats?.[packId] || 0) <= 0) return;
  const epoch = Store.sessionEpoch;
  const receipt = await Store.mutate("use_stamina_pack", { item_id: packId });
  if (epoch !== Store.sessionEpoch || !Store.ready()) return;
  renderTopbar();
  if (document.body.dataset.page === "page-shop" && typeof renderShop === "function") renderShop();
  if (document.querySelector("#modal-mask:not(.hidden) .stamina-supply-modal")) openStaminaSupplyModal();
  if (receipt) toast((receipt.drops || []).join(" · ") || "体力已补充");
}

/* ---------- 主页（看板少女舞台 + 指挥出击区） ---------- */
const HOME_ROLE_LABELS = { tank: "守护", sdps: "单攻", adps: "群攻", heal: "治疗", support: "辅助" };
const HOME_ROLE_LINES = {
  tank: [
    "前排护盾与航道警戒已就位，船长只管下达出航指令。",
    "星霜海风虽冷，只要站在我身后，就不会让风浪越雷池一步。",
    "今日演武与登塔整备完毕，随时可以迎战强敌！",
  ],
  sdps: [
    "航标锁定完毕——船长，指定目标吧，一击定音。",
    "刀锋与星芒都已校准，今天也去摘下满星战果吧。",
    "听说深海航道有新的首领出没？正合我意。",
  ],
  adps: [
    "星霜夜航已就绪，船长，今晚驶向哪片星海？",
    "漫天星辉都在回应号令，密集敌阵就交给我一扫而空。",
    "主线海图与试炼高塔都在发光呢，一起推进新章节吧！",
  ],
  heal: [
    "随船医疗与营养餐盘都准备妥当，别忘了按时领取体力补给哦。",
    "无论远征多远，温暖的星光都会守护大家的生命线。",
    "累了就回港湾歇一歇，整理好装备与星盘再出发吧。",
  ],
  support: [
    "星盘航线与契约日程已为您梳理完毕，今天也有待领取的补给呢。",
    "合理调配编队共鸣与双倍卡，能让每一次出航事半功倍。",
    "星海观测台的召唤星象十分明亮，要去看看新的伙伴吗？",
  ],
};
let homeMascotState = { epoch: -1, id: "", lineIdx: 0 };

function homeOwnedGirls() {
  if (typeof GIRLS === "undefined" || !Array.isArray(GIRLS) || !GIRLS.length) return [];
  if (!SAVE?.girls) return [GIRLS[0]];
  const squadIds = Array.isArray(SAVE.squad) ? SAVE.squad : [];
  const orderedIds = [...new Set([...squadIds, ...GIRLS.map(g => g.id)])];
  const owned = orderedIds
    .filter(id => SAVE.girls[id]?.star > 0)
    .map(id => GIRLS_BY_ID.get(id))
    .filter(Boolean);
  return owned.length ? owned : [GIRLS_BY_ID.get("c04") || GIRLS[0]];
}

function currentHomeMascot() {
  const list = homeOwnedGirls();
  if (!list.length) return null;
  const epoch = Store?.sessionEpoch ?? 0;
  if (homeMascotState.epoch !== epoch) {
    homeMascotState = { epoch, id: list[0].id, lineIdx: 0 };
  }
  if (homeMascotState.follow) homeMascotState.id = list[0].id;
  const matched = list.find(g => g.id === homeMascotState.id);
  if (!matched) {
    homeMascotState.id = list[0].id;
    homeMascotState.lineIdx = 0;
    return list[0];
  }
  return matched;
}

function renderHomeMascot() {
  const stage = document.getElementById("home-mascot-showcase");
  if (!stage || !SAVE) return;
  const girl = currentHomeMascot();
  if (!girl) return;
  const own = SAVE.girls?.[girl.id];
  const elemName = (typeof ELEM !== "undefined" && ELEM[girl.elem]?.name) || "星";
  const roleName = HOME_ROLE_LABELS[girl.role] || "伙伴";
  const lines = HOME_ROLE_LINES[girl.role] || HOME_ROLE_LINES.adps;
  stage.dataset.rarity = girl.rarity || "R";
  stage.dataset.elem = girl.elem || "star";
  stage.dataset.girlId = girl.id;
  const imgEl = document.getElementById("home-mascot-img");
  if (imgEl) {
    const artSrc = girl.battleImg || girl.img;
    if (imgEl.getAttribute("src") !== artSrc) imgEl.setAttribute("src", artSrc);
    imgEl.setAttribute("alt", `${girl.name}立绘`);
  }
  const rarEl = document.getElementById("home-mascot-rarity");
  if (rarEl) rarEl.textContent = girl.rarity;
  const elemEl = document.getElementById("home-mascot-elem");
  if (elemEl) elemEl.textContent = `${elemName}系 · ${roleName}`;
  const nameEl = document.getElementById("home-mascot-name");
  if (nameEl) nameEl.textContent = girl.name;
  const statsEl = document.getElementById("home-mascot-stats");
  if (statsEl) {
    if (own?.star > 0) {
      const pwr = typeof powerOf === "function" && typeof finalStats === "function" ? powerOf(girl.id) : 0;
      statsEl.textContent = `Lv.${own.level} · ${own.star}★${pwr > 0 ? ` · 战力 ${pwr.toLocaleString("zh-CN")}` : ""}`;
    } else {
      statsEl.textContent = "未解锁 · 可在召唤或图鉴获取";
    }
  }
  const speechEl = document.getElementById("home-mascot-speech");
  if (speechEl) speechEl.textContent = `「${lines[homeMascotState.lineIdx % lines.length]}」`;
  const cultBtn = document.getElementById("home-mascot-cultivate");
  if (cultBtn) cultBtn.disabled = !(own?.star > 0) || window.HarborAccess?.feature("upgrade") === false;
}

function cycleHomeMascot(step = 1) {
  if (!requireGame()) return;
  const list = homeOwnedGirls();
  if (list.length <= 1) {
    cycleHomeMascotLine();
    return;
  }
  const cur = currentHomeMascot();
  const idx = Math.max(0, list.findIndex(g => g.id === cur?.id));
  const next = list[(idx + step + list.length) % list.length];
  homeMascotState.follow = false;
  homeMascotState.id = next.id;
  homeMascotState.lineIdx = 0;
  renderHomeMascot();
}

function cycleHomeMascotLine() {
  if (!requireGame()) return;
  homeMascotState.lineIdx = (homeMascotState.lineIdx + 1) % 3;
  const speech = document.getElementById("home-mascot-speech");
  speech.classList.add("is-speaking");
  clearTimeout(homeMascotState.timer);
  homeMascotState.timer = setTimeout(()=>speech.classList.remove("is-speaking"),3200);
  renderHomeMascot();
}

function selectHomeMascot(girlId) {
  if (!requireGame()) return;
  const list = homeOwnedGirls();
  const target = list.find(g => g.id === girlId);
  if (!target) return;
  homeMascotState.follow = false;
  homeMascotState.id = target.id;
  homeMascotState.lineIdx = 0;
  closeModal();
  renderHomeMascot();
}

function openHomeMascotPicker(opener = document.activeElement) {
  if (!requireGame()) return;
  const list = homeOwnedGirls();
  const current = currentHomeMascot();
  const leaderId = SAVE?.squad?.[0] || "";
  showModal(`<h3 data-marina="mascot">切换看板伙伴</h3>
    <section class="mascot-picker-sheet" aria-label="已拥有看板少女列表">
      ${current ? `<aside><strong>✦ 当前看板</strong><img src="${esc(current.battleImg || current.img)}" alt=""><div>${esc(current.name)}<small>Lv.${SAVE.girls?.[current.id]?.level || 1}　★ ${SAVE.girls?.[current.id]?.star || 0}</small></div></aside>` : ""}
      <header><input type="search" placeholder="搜索伙伴" aria-label="搜索看板伙伴"><select aria-label="筛选看板稀有度"><option value="">全部品质</option>${[...new Set(list.map(g=>g.rarity))].map(q=>`<option>${esc(q)}</option>`).join("")}</select></header>
      <footer>点击伙伴即可切换<label>跟随当前队长 <input type="checkbox" role="switch" ${homeMascotState.follow ? "checked" : ""}></label></footer>
      <div class="mascot-picker-grid">
        ${list.map((g, index) => {
          const own = SAVE.girls?.[g.id];
          const active = current?.id === g.id;
          const isLeader = leaderId === g.id;
          return `<button type="button" class="mascot-pick-card r-${esc(g.rarity)}${active ? " is-active" : ""}" data-mascot-pick="${esc(g.id)}" data-quality="${esc(g.rarity)}" aria-pressed="${active}" onclick="selectHomeMascot('${esc(g.id)}')">
            <img src="${esc(g.img)}" alt="${esc(g.name)}" loading="${index < 10 ? "eager" : "lazy"}">
            ${isLeader ? '<span class="mascot-pick-flag">队长</span>' : active ? '<span class="mascot-pick-flag is-cur">看板中</span>' : ""}
            <b>${esc(g.name)}</b>
            <small>${own?.star ? `Lv.${own.level} · ${own.star}★` : esc(g.rarity)}</small>
          </button>`;
        }).join("")}<p hidden>没有符合条件的伙伴</p>
      </div>
    </section>`);
  const picker = document.querySelector(".mascot-picker-sheet");
  picker.oninput = event => {
    if (event.target.type === "checkbox") { homeMascotState.follow = event.target.checked; closeModal(); renderHomeMascot(); return; }
    const query = picker.querySelector("input[type=search]").value.trim().toLowerCase(), rarity = picker.querySelector("select").value;
    let count = 0;
    picker.querySelectorAll("[data-mascot-pick]").forEach(card => {
      card.hidden = !!(rarity && card.dataset.quality !== rarity) || !card.querySelector("b").textContent.toLowerCase().includes(query);
      if (!card.hidden) count++;
    });
    picker.querySelector(".mascot-picker-grid p").hidden = count > 0;
  };
  const close = document.querySelector("#modal-box .mb-close");
  if (close && opener?.focus) {
    const epoch = Store.sessionEpoch;
    close.addEventListener("click", () => { if (Store.sessionEpoch === epoch) opener.focus({ preventScroll: true }); }, { once: true });
  }
}

function openHomeMascotCultivate() {
  if (!requireGame()) return;
  nav("page-cultivation", currentHomeMascot()?.id);
}

function renderHome() {
  if (!requireGame()) return;
  const pityLeft = GACHA.pitySSR - (SAVE.pity % GACHA.pitySSR);
  const owned = Object.values(SAVE.girls).filter(g => g.star > 0).length;
  renderHomeMascot();

  const multiSlot = document.getElementById("home-multi-slot");
  if (multiSlot) {
    multiSlot.innerHTML = `<button type="button" class="ui-switch portal-multi-switch ${SAVE.multiOn ? "on" : ""}" onclick="toggleMulti()" aria-label="双倍卡" aria-pressed="${SAVE.multiOn}">
      <img src="assets/ui/aurora/double.webp" alt=""><b>双倍卡 ${SAVE.multiOn ? "✓" : ""}</b></button>`;
  }

  const summonPityEl = document.getElementById("home-summon-pity");
  if (summonPityEl) {
    const permits = SAVE.progression?.permits || 0;
    const lim = SAVE.mats?.limited_ticket || 0;
    summonPityEl.textContent = `距 SSR 保底 ${pityLeft} 抽 · 招募券 ${formatCurrency(permits)}${lim > 0 ? ` · 限定券 ${formatCurrency(lim)}` : ""}`;
  }
  const summonThumbEl = document.getElementById("home-summon-thumb");
  if (summonThumbEl && typeof GIRLS !== "undefined" && GIRLS.length) {
    const worldHeroId = typeof currentWorldPool === "function" ? currentWorldPool()?.view?.hero : "";
    const spotHero = GIRLS_BY_ID.get((worldHeroId || gachaSpotlightId))
      || GIRLS.find(g => g.rarity === "SSR")
      || GIRLS[0];
    if (spotHero?.img && summonThumbEl.getAttribute("src") !== spotHero.img) {
      summonThumbEl.setAttribute("src", spotHero.img);
      summonThumbEl.setAttribute("alt", `${spotHero.name}头像`);
    }
  }

  const infoBox = document.getElementById("home-info");
  if (infoBox) {
    infoBox.innerHTML = `
      <div class="info-card"><div class="k">今日战斗代币</div><div class="v">${currencyAmount(SAVE.daily.tokenGained || 0)}</div></div>
      <div class="info-card" data-feature="gacha"><div class="k">常驻 SSR 保底</div><div class="v">差 ${pityLeft} 抽</div></div>
      <div class="info-card" data-feature="codex"><div class="k">伙伴收集率</div><div class="v">${owned}/${GIRLS.length}</div></div>
      ${ multiSlot ? "" : `<div class="info-card"><div class="k">双倍卡</div><div class="v">x2 时 x${SAVE.multi}</div><button class="ui-switch ${SAVE.multiOn ? "on" : ""}" onclick="toggleMulti()" aria-label="双倍卡" aria-pressed="${SAVE.multiOn}">
        <span class="ui-art" data-art="${SAVE.multiOn ? "check" : "lock"}" aria-hidden="true"></span>
      </button></div>` }`;
  }

  renderSiteAccount();
  if (typeof renderFestivalToday === "function") renderFestivalToday();
  if (typeof renderGrowthSummary === "function") renderGrowthSummary();
  UI.enhanceContainer(document.getElementById("page-home"));
}

/* ---------- 站点账号 ---------- */
function renderSiteAccount() {
  const box = document.getElementById("site-account");
  if (!box) return;
  if (!Store.serverOK || !SITE_ACCOUNT) {
    let heading = "请登录站点";
    let note = "游戏需要站点登录，账号档案保存在数据库，无需另外绑定。";
    if (Store.connecting) {
      heading = "正在同步站点账号";
      note = "正在验证站点登录状态并读取数据库档案。";
    } else if (Store.lastError && Store.lastError !== "AUTH") {
      heading = "站点账号暂时无法同步";
      note = "档案同步失败，恢复连接后请重新验证；不会进行离线结算。";
    }
    box.innerHTML = `
      <div class="bind-card">
        <div class="bind-h">${heading}</div>
        <div class="bind-note">${note}</div>
        <div class="bind-row">
          <button class="gbtn gbtn-sm gbtn-primary" onclick="openSiteLogin()"><span>登录站点</span></button>
          <button class="gbtn gbtn-sm" onclick="refreshSite()" ${Store.connecting ? "disabled" : ""}><span>重新同步</span></button>
        </div>
      </div>`;
    return;
  }
  const p = Store.profile;
  const today = p && p.today ? p.today : null;
  box.innerHTML = `
    <div class="bind-card ok">
      <div class="bind-h"><span id="site-account-name"></span> · ${currencyAmount(quotaToE(SITE_ACCOUNT.quota || 0), " E")}</div>
      <div class="bind-note">${today
        ? `今日产出 ${currencyAmount(quotaToE(today.quota), " E")} · ${today.quota_limit == null ? "不设每日上限" : `上限 ${currencyAmount(quotaToE(today.quota_limit), " E")}`} · 今日副本 ${today.runs}${today.run_limit == null ? " 次（不限次数）" : `/${today.run_limit} 次`}`
        : "已自动使用当前站点登录账号"}</div>
      <div class="bind-row">
        <button class="gbtn gbtn-sm gbtn-primary" onclick="openWarehouse()"><span>站点仓库${p && p.stored ? " · " + p.stored + " 张" : ""}</span></button>
        <button class="gbtn gbtn-sm" onclick="refreshSite()"><span>刷新余额</span></button>
      </div>
    </div>`;
  document.getElementById("site-account-name").textContent = SITE_ACCOUNT.name;
}

/* ---------- 站点仓库：查看持有卡片并激活 ---------- */
async function openWarehouse() {
  if (!requireGame()) return;
  const epoch = Store.sessionEpoch;
  showModal(`<h3 data-marina="warehouse">站点仓库</h3>
    <p class="modal-note">正在读取仓库…</p>
    <div class="modal-btns">
      <button class="gbtn gbtn-sm" onclick="closeModal()"><span>关闭</span></button>
    </div>`);
  const w = await Store.warehouse();
  if (epoch !== Store.sessionEpoch || !Store.ready()) return;
  if (!w) {
    showModal(`<h3 data-marina="warehouse">站点仓库</h3>
      <p class="modal-note">读取失败${Store.lastError === "AUTH" ? "：站点登录已失效，请登录后重新同步" : "，请先同步站点账号后重试"}</p>
      <div class="modal-btns">
        <button class="gbtn gbtn-sm" onclick="openWarehouse()"><span>重试</span></button>
        <button class="gbtn gbtn-sm" onclick="closeModal()"><span>关闭</span></button>
      </div>`);
    return;
  }
  const active = w.active;
  const cards = (w.cards || []).filter(c => c.status === "stored");
  const used = (w.cards || []).filter(c => c.status !== "stored");
  if (Store.profile) Store.profile.stored = cards.length;
  renderSiteAccount();
  const activeHTML = active
    ? `<div class="wh-active">
        <div><div class="wh-k">生效中</div>
          <div class="wh-name">${active.name}<i>-${active.discount}%</i></div>
          <div class="wh-sub">到期 ${fmtClock(active.expire_at)}</div></div>
        <div class="wh-left">${fmtRemain(active.expire_at)}</div>
      </div>`
    : `<div class="wh-none"><b>${cards.length ? '可激活折扣卡' : '暂无折扣卡'}</b>计费按卡面折扣与动态倍率相乘</div>`;
  const cardsHTML = cards.length
    ? `<div class="wh-list">${cards.map(c => `
        <div class="wh-card">
          <div class="wh-name">${c.name}<i>-${c.discount}%</i></div>
          <div class="wh-sub">有效 ${c.duration_min} 分钟 · ${fmtClock(c.obtained_at)} 获得</div>
          <button class="gbtn gbtn-sm ${active ? "" : "gbtn-primary"}" ${active ? "disabled" : ""}
            onclick="activateCard('${c.id}')"><span>${active ? "已有生效" : "激活"}</span></button>
        </div>`).join("")}</div>`
    : `<div class="wh-chance"><span>深渊回廊<b>约 11%</b></span><span>普通本<b>约 3%</b></span></div>`;
  const usedHTML = used.length
    ? `<div class="wh-history"><div class="wh-k">使用记录</div>
        ${used.slice(0, 5).map(c => `<div class="wh-hrow"><span>${c.name}</span>
          <span>-${c.discount}%</span><span>${fmtClock(c.activated_at)}</span>
          <span>${c.status === "active" ? "生效中" : "已结束"}</span></div>`).join("")}</div>`
    : "";
  showModal(`<h3 data-marina="warehouse">站点仓库</h3>
    <div class="wh-shelf"><img src="assets/ui/module-replica/marina/vault.webp" alt=""><div>${activeHTML}${cardsHTML}</div></div>${usedHTML}
    <div class="modal-btns">
      <button class="gbtn gbtn-sm" onclick="window.open('${SITE.warehouseUrl}','_blank','noopener')"><span>前往站点仓库 ↗</span></button>
      <button class="gbtn gbtn-sm" onclick="closeModal()"><span>关闭</span></button>
    </div>`);
}

async function activateCard(cardId) {
  if (!requireGame()) return;
  const epoch = Store.sessionEpoch;
  const r = await Store.activate(cardId);
  if (epoch !== Store.sessionEpoch || !Store.ready()) return;
  if (!r.ok) return toast("激活失败：" + (r.msg || "稍后再试"));
  toast(r.card.name + " 已生效");
  if (Store.profile && Number.isSafeInteger(Store.profile.stored) && Store.profile.stored > 0) {
    Store.profile.stored -= 1;
  }
  renderTopbar(); renderSiteAccount();
  openWarehouse();
}

/* 到期时间：月日 时:分；到期剩余：时分秒 */
function fmtClock(ms) {
  if (!ms) return "—";
  const d = new Date(ms), p = n => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function fmtRemain(ms) {
  const sec = Math.floor((ms - Date.now()) / 1000);
  if (sec <= 0) return "已结束";
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h > 0 ? `${h} 小时 ${m} 分` : m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`;
}

async function refreshSite() {
  if (Store.connecting) return;
  const pending = Store.refresh();
  renderTopbar(); renderSiteAccount();
  const d = await pending;
  if (window.gameImagesReady) await window.gameImagesReady;
  document.getElementById("auth-actions").classList.remove("hidden");
  renderTopbar(); renderSiteAccount();
  if (!d) return toast(Store.lastError === "AUTH" ? "请先登录站点" : "账号同步失败，请稍后重试");
  unlockGame();
  toast("余额 " + formatCurrency(quotaToE(SITE_ACCOUNT.quota)) + " E");
}

let lastBackgroundSync = -Infinity;
let siteAccountSyncPromise = null;
async function syncSiteAccount(background = false, options = {}) {
  if (siteAccountSyncPromise) return siteAccountSyncPromise;
  if (Store.connecting) return Store.profilePromise || null;
  const hiddenMs = Number.isFinite(options?.hiddenMs) ? options.hiddenMs : 0;
  const dayChanged = typeof Store.isDayChanged === "function" && Store.isDayChanged();
  if (background) {
    if (Store.ready()) {
      const sinceSync = Store.lastProfileSyncAt ? Date.now() - Store.lastProfileSyncAt : Infinity;
      if (hiddenMs < 30000 && sinceSync < 60000 && !dayChanged) return null;
    }
    if (performance.now() - lastBackgroundSync < 3000) return null;
    lastBackgroundSync = performance.now();
  }
  const pending = background && typeof Store.refreshIfStale === "function"
    ? Store.refreshIfStale({ maxAgeMs: 30000, force: !Store.ready() || hiddenMs >= 30000 || dayChanged })
    : Store.refresh();
  siteAccountSyncPromise = (async () => {
  document.getElementById("auth-actions").classList.add("hidden");
  renderTopbar(); renderSiteAccount();
  const d = await pending;
  document.getElementById("auth-actions").classList.remove("hidden");
  if (d) unlockGame();
  renderTopbar(); renderSiteAccount();
  return d;
  })().finally(() => { siteAccountSyncPromise = null; });
  return siteAccountSyncPromise;
}

function openSiteLogin() {
  window.open(SITE.loginUrl, "_blank", "noopener");
}
async function toggleMulti() {
  if (!requireGame()) return;
  if (!await Store.mutate("multi", { enabled: !SAVE.multiOn })) return;
  renderHome(); renderTopbar();
}

/* ---------- 召唤页 ---------- */
let gachaSpotlightId = "c04";

function cardHTML(g, isNew, extra) {
  const r = RARITY[g.rarity];
  return `<div class="card r-${g.rarity} ${isNew ? "new" : ""} ${extra||""}">
    <img src="${g.img}" alt="${g.name}" loading="lazy">
    <div class="name">${g.name} · ${ELEM[g.elem].name}系</div>
  </div>`;
}

function selectGachaSpotlight(girlId) {
  if (!requireGame()) return;
  const target = GIRLS_BY_ID.get(girlId);
  if (!target) return;
  gachaSpotlightId = target.id;
  renderGachaBanner();
}

function renderGachaBanner() {
  if (typeof GIRLS === "undefined" || !GIRLS.length) return;
  const ssrPool = GIRLS.filter(g => g.rarity === "SSR" && (typeof cardSources !== "function" || cardSources(g).includes("summon")));
  const featuredList = ssrPool.length ? ssrPool : GIRLS.filter(g => g.rarity === "SSR");
  const hero = featuredList.find(g => g.id === gachaSpotlightId) || featuredList[0] || GIRLS[0];
  if (!hero) return;
  gachaSpotlightId = hero.id;
  const artEl = document.getElementById("gacha-banner-art") || document.querySelector("#gacha-banner img");
  if (artEl) {
    const src = hero.battleImg || hero.img;
    if (artEl.getAttribute("src") !== src) artEl.setAttribute("src", src);
    artEl.setAttribute("alt", `${hero.name}立绘`);
  }
  const titleEl = document.querySelector("#gacha-banner .gb-title");
  if (titleEl) {
    const elemName = (typeof ELEM !== "undefined" && ELEM[hero.elem]?.name) || "星";
    titleEl.innerHTML = `<strong class="book-rarity">${esc(hero.rarity)}</strong><b>${esc(hero.name)}</b><button title="${esc(elemName)}系 · 查看伙伴" aria-label="查看${esc(hero.name)}" onclick="openGirl('${esc(hero.id)}')">▶</button>`;
  }
  const rowEl = document.getElementById("gacha-featured-row");
  if (rowEl && featuredList.length) {
    rowEl.innerHTML = featuredList.slice(0, 6).map(g => {
      const active = g.id === hero.id;
      return `<button type="button" class="gb-feat-chip${active ? " is-active" : ""}" aria-pressed="${active}" onclick="selectGachaSpotlight('${esc(g.id)}')" title="预览 ${esc(g.name)}">
        <img src="${esc(g.img)}" alt="" loading="lazy">
        <span>${esc(g.name)}</span>
      </button>`;
    }).join("");
  }
}

function openGachaRatesModal(opener = document.activeElement) {
  if (!requireGame()) return;
  const pct = n => (n * 100).toFixed(1) + "%";
  const commonPool = GIRLS.filter(g => ["B","A","R","S"].includes(g.rarity) && cardSources(g).includes("summon"));
  const poolByRarity = ["SSR", "SR", "S", "R", "A", "B"].map(rar => ({
    rar,
    rate: rar === "SSR" ? pct(GACHA.weightSSR) : rar === "SR" ? pct(GACHA.weightSR) : pct(GACHA.weightR * commonPool.filter(g => g.rarity === rar).length / Math.max(1, commonPool.length)),
    girls: GIRLS.filter(girl => girl.rarity === rar && (typeof cardSources !== "function" || cardSources(girl).includes("summon"))),
  }));

  const render = (gold, rarity) => {
    const groups = gold ? poolByRarity.filter(g => GACHA.goldRates[g.rar] > 0) : poolByRarity;
    const selected = groups.find(g => g.rar === rarity) || groups[0];
    const sheet = document.querySelector('#modal-box .gacha-rates-modal');
    const rules = gold ? [
      ['gold',`每次 ${formatCurrency(GACHA.cost10)} 金币`,`${goldSummonRates()}。不出 SR 和 SSR，不计招募券保底及积分。`],
    ] : [
      ['permits',`${GACHA.pitySSR} 抽必出 SSR，出金重置`,`招募券累计最多 ${GACHA.pitySSR} 抽必出 SSR 整卡，抽到 SSR 后重新计数。`],
      ['shard','十连至少一位 SR 及以上',`每次招募券十连消耗 ${formatCurrency(GACHA.cost10)} 金币和 10 张招募券，至少获得 1 名 SR 或以上伙伴。`],
    ];
    rules.push(['marks','重复转化',`重复伙伴自动转为合成一张整卡所需的专属碎片。B、A、R、S 各 ${RARITY.S.shardToUnlock} 枚，SR ${RARITY.SR.shardToUnlock} 枚，SSR ${RARITY.SSR.shardToUnlock} 枚。`]);
    sheet.innerHTML = `<nav class="pool-tabs" aria-label="召唤方式">
      <button type="button" data-pool="tickets" aria-pressed="${!gold}"><img src="assets/ui/module-replica/marina/compass.webp" alt="">招募券召唤</button>
      <button type="button" data-pool="gold" aria-pressed="${gold}"><img src="assets/ui/items/gold.webp" alt="">金币十连<span class="treasury-sr">　${goldSummonRates()}。不出 SR 和 SSR</span></button></nav>
      <div class="pool-panes"><div class="pool-grades">${groups.map(g=>`
        <button type="button" data-grade="${g.rar}" aria-pressed="${g===selected}"><b>${g.rar}</b><strong>${gold?GACHA.goldRates[g.rar]+'%':g.rate}</strong><span>${g.girls.length}名</span></button>`).join('')}</div>
      <section class="pool-partners"><h4>${selected.rar} 伙伴预览 <small>${selected.girls.length}</small></h4>
      <div>${selected.girls.map(g=>`<button type="button" class="gacha-pool-hero" title="${esc(g.name)}" aria-label="${esc(g.name)}" onclick="closeModal();openGirl('${esc(g.id)}')"><img src="${esc(g.img)}" alt="" loading="lazy"></button>`).join('')}</div></section></div>
      <footer class="pool-foot">${rules.map(([icon,label,tip])=>`<details name="pool-rule"><summary><img alt="" src="assets/ui/items/${icon}.webp">${label}</summary><p>${tip}</p></details>`).join('')}</footer>`;
    sheet.onclick = event => {
      const btn = event.target.closest('[data-pool],[data-grade]');
      if (!btn) return;
      render(btn.dataset.pool ? btn.dataset.pool === 'gold' : gold, btn.dataset.grade);
      sheet.querySelector(`${btn.dataset.pool?'.pool-tabs':'.pool-grades'} [aria-pressed=true]`)?.focus({preventScroll:true});
    };
  };
  showModal(`<h3 data-marina="partner-pool">常驻召唤 · 概率与奖池</h3><section class="gacha-rates-modal" aria-label="常驻召唤出率与名单"></section>`);
  render(false);
  const close = document.querySelector("#modal-box .mb-close");
  if (close && opener?.focus) {
    const epoch = Store.sessionEpoch;
    close.addEventListener("click", () => { if (Store.sessionEpoch === epoch) opener.focus({ preventScroll: true }); }, { once: true });
  }
}

let standardSummon = { epoch: -1, owner: 0, busy: false, revealing: false, results: [] };

function currentStandardSummon() {
  if (standardSummon.epoch !== Store.sessionEpoch || standardSummon.owner !== Store.authUserId) {
    standardSummon = { epoch: Store.sessionEpoch, owner: Store.authUserId, busy: false, revealing: false, results: [] };
  }
  return standardSummon;
}

function standardPoolVisible() {
  return document.body.dataset.page === "page-gacha" &&
    (typeof drawPoolState !== "function" || drawPoolState().id === "heroes");
}

function renderStandardSummonResults() {
  const box = document.getElementById("gacha-result"), state = currentStandardSummon();
  if (!box) return;
  const results = state.revealing ? [] : state.results;
  if (!results.length) {
    box.innerHTML = "";
    delete box.dataset.count;
    return;
  }
  const ssrCount = results.filter(r => r.g.rarity === "SSR").length;
  const srCount = results.filter(r => r.g.rarity === "SR").length;
  box.dataset.count = String(results.length);
  box.innerHTML = `<div class="gacha-reveal-head">
    <div><span class="gacha-reveal-kicker">星阵揭晓</span>
    <strong>${results.length} 名伙伴${ssrCount ? ` · <em>SSR ×${ssrCount}</em>` : srCount ? ` · SR ×${srCount}` : ""}</strong></div>
    <small>点选查看详情</small>
  </div>${results.map((r, i) => `<button type="button" class="card r-${esc(r.g.rarity)} flip ${r.isNew ? "new" : ""}" style="animation-delay:${i * 65}ms" onclick="openGirl('${esc(r.g.id)}')" aria-label="${esc(r.g.rarity)} ${esc(r.g.name)}${r.isNew ? '，新伙伴' : ''}">
    <span class="tag">${esc(r.g.rarity)}</span><img src="${esc(r.g.img)}" alt="" loading="lazy">
    ${r.dup ? `<span class="shard-n">碎片+${esc(r.shards)}</span>` : ""}
    <span class="name">${esc(r.g.name)}</span></button>`).join("")}`;
}

function goldSummonRates() {
  return Object.entries(GACHA.goldRates).map(([rarity,rate]) => `${rarity} ${rate}%`).join(' · ');
}

function renderGacha() {
  if (!requireGame()) return;
  if (typeof renderArtifactPool === "function" && renderArtifactPool()) return;
  renderGachaBanner();
  const pityDone = SAVE.pity % GACHA.pitySSR;
  const pityPct = pityDone / GACHA.pitySSR * 100;
  const pityDeg = Math.round((pityDone / GACHA.pitySSR) * 360);
  const permits = SAVE.progression?.permits || 0;
  document.getElementById("gacha-pity").innerHTML = `
    <div class="pity-stage-card" style="--pity-deg:${pityDeg}deg">
      <div class="pity-ring-box" aria-hidden="true">
        <div class="pity-ring-dial">
          <img src="assets/ui/stage3/pity-astrolabe.webp" alt="">
        </div>
        <span class="pity-ring-count">差 <b>${GACHA.pitySSR - pityDone}</b> 抽</span>
      </div>
      <div class="pity-stage-main">
        <div class="pity-row">
          <span>SSR 保底进度<span class="pity-long"> · 招募券累计 <b>${SAVE.totalPull}</b> 抽 · 距离 SSR 硬保底还差 <b>${GACHA.pitySSR - pityDone}</b> 抽</span></span>
          <span class="pity-n">${pityDone}/${GACHA.pitySSR}</span>
        </div>
        <div class="pity-bar" role="progressbar" aria-label="SSR 保底进度" aria-valuemin="0" aria-valuemax="${GACHA.pitySSR}" aria-valuenow="${pityDone}"><i style="width:${pityPct}%"></i></div>
        <div class="pity-wallet-strip">
          <span class="pity-wallet-chip">招募券 <b>${formatCurrency(permits)}</b></span>
          <span class="pity-wallet-chip">金币 <b>${currencyAmount(SAVE.gold)}</b></span>
          <button type="button" class="pity-wallet-link" onclick="nav('page-growth')">前往契约领券 ›</button>
        </div>
      </div>
    </div>`;
  const summon = currentStandardSummon();
  for (const count of [1, 10]) {
    const button = document.getElementById(`btn-gacha-${count}`), cost = GACHA[`cost${count}`];
    button.querySelector('.sub').textContent = `${count} 招募券 + ${formatCurrency(cost)} 金币`;
    button.disabled = summon.busy || permits < count || SAVE.gold < cost;
  }
  const goldButton = document.getElementById('btn-gacha-gold');
  goldButton.querySelector('.sub').textContent = `${formatCurrency(GACHA.cost10)} 金币 · 免券 · 最高 S`;
  goldButton.title = `${goldSummonRates()}，不计保底及积分`;
  goldButton.disabled = summon.busy || SAVE.gold < GACHA.cost10;
  renderStandardSummonResults();

  const pct = n => (n * 100).toFixed(1) + "%";
  const hist = summon.revealing ? [] : (SAVE.history || []).slice(0, 8);
  document.getElementById("gacha-extra").innerHTML = `
    ${typeof summonChestShelf === "function" ? summonChestShelf() : ""}
    <div class="gx-bar">
      <span class="gx-k">招募券出率</span>
      <span class="rr r-SSR">SSR ${pct(GACHA.weightSSR)}</span>
      <span class="rr r-SR">SR ${pct(GACHA.weightSR)}</span>
      <span class="rr r-R">B / A / R / S 合计 ${pct(GACHA.weightR)}</span>
      <button type="button" class="gx-detail-btn" onclick="openGachaRatesModal(this)">奖池名单 ›</button>
      <span class="gx-k gx-hist-k">最近获得</span>
      <span class="gx-hist">
        ${hist.length ? hist.map(h => `<span class="hchip r-${esc(h.r)}">${esc(h.n)}</span>`).join("")
                      : `<span class="gx-empty">暂无记录</span>`}
      </span>
    </div>`;
  UI.enhanceContainer(document.getElementById("page-gacha"));
}

async function doGacha(times, choice) {
  if (!requireGame() || ![1, 10].includes(times) || !standardPoolVisible()) return;
  if (choice !== undefined && (choice !== 'gold' || times !== 10 || SAVE.gold < GACHA.cost10)) return;
  const state = currentStandardSummon();
  if (state.busy) return;
  state.busy = true;
  renderGacha();
  try {
    const outcome = await Store.mutate("gacha", { count: times, ...(choice === 'gold' ? {choice} : {}) });
    if (!outcome || state !== currentStandardSummon() || !Store.ready()) return;
    state.results = (outcome.results || []).map(r => ({
      g: GIRLS_BY_ID.get(r.girl_id), isNew: r.is_new, dup: r.dup, shards: r.shards,
    })).filter(r => r.g);
    renderTopbar();
    if (!standardPoolVisible()) return;
    state.revealing = true;
    renderGacha();
    const shown = typeof playCardSummonAnimation === "function" ? await playCardSummonAnimation() : true;
    if (state === currentStandardSummon() && Store.ready() && standardPoolVisible()) {
      if (state.results.some(r => r.g.rarity === "SSR")) {
        await revealSummonSSRs(state.results, () => state === currentStandardSummon() && standardPoolVisible());
      } else if (shown) toast("召唤完成");
    }
  } finally {
    state.busy = false;
    state.revealing = false;
    if (state === currentStandardSummon() && Store.ready() && standardPoolVisible()) renderGacha();
  }
}

/* ---------- 编队页 ---------- */
function powerOf(id) {
  if(SAVE.card_power?.[id])return SAVE.card_power[id].total;
  if(SAVE.reform_edition===1)return 0; // Await the server rating; never invent a second reform formula.
  const s = finalStats(id, true);
  const base = s.atk * 2.2 * (1 + s.cr * s.cd / 10000) + s.hp * 0.35 + s.def * 1.6 + s.spd * 3 + s.ehr * 2 + s.res * 2;
  const own = SAVE.girls[id];
  const weight = Store.profile?.progression?.power_weights?.[own?.branch] || 0.06;
  return Math.round(base * (1 + (own?.awakening || 0) * weight));
}
function squadBondGroups(ids) {
  const selected = ids.map(id => GIRLS_BY_ID.get(id)).filter(Boolean);
  const names = {tank:'守护',sdps:'单攻',adps:'群攻',heal:'治疗',support:'辅助'};
  const groups = [], elements = new Set(selected.map(g => g.elem));
  for (const element of elements) {
    const members = selected.filter(g => g.elem === element);
    if (members.length >= 2) groups.push({element,members,name:`${ELEM[element].name}系${members.length}人`,effect:'攻击 +6%',stat:'atk'});
  }
  for (const role of new Set(selected.map(g => g.role))) {
    const members = selected.filter(g => g.role === role);
    if (members.length >= 3) groups.push({members,name:`${names[role] || role}${members.length}人`,effect:'生命 +7%',stat:'hp'});
  }
  if (elements.size >= 4) groups.push({members:selected,name:'四象协奏',effect:'防御 +5%',stat:'def'});
  return groups;
}
function squadBondLabels(ids) {
  const labels = squadBondGroups(ids).map(({name,effect})=>`${name} · ${effect}`);
  return labels.length ? labels : ['编队两名同元素少女触发元素共鸣；三名同定位触发职能协奏'];
}

function codexSummary() {
  const flat = codexBonuses();
  return `生命 +${flat.hp} · 攻击 +${flat.atk} · 防御 +${flat.def}`;
}

function collectionCrewMarkup(bond, cardId) {
  const { spec, owned, percent } = bond, rules = cultivationRules();
  const members = spec.members.map(member => GIRLS_BY_ID.get(member));
  const stat = CULTIVATION_STATS[spec.stat], advanced = percent > 0 && members.every(girl => SAVE.girls[girl.id]?.star >= rules.bond_star);
  return `<article class="at-bond ${percent ? "is-active" : ""}" ${cardId ? "data-card-bond" : "data-album-bond"}="${spec.members.join('-')}"><div class="at-bond-title"><h4>${esc(spec.name)}</h4><em>${advanced ? "进阶已生效" : percent ? "已激活" : `待集齐 ${owned}/${members.length}`}</em></div><div class="at-partners">${members.map(girl => {
    const star = SAVE.girls[girl.id]?.star || 0, contents = `<img src="${girl.img}" alt="" loading="lazy"><span><b>${esc(girl.name)}</b><small>${star ? `${star} 星` : "未获得"}</small></span>`;
    return girl.id === cardId ? `<div class="collection-partner ${star ? "" : "is-missing"}">${contents}</div>` : `<button type="button" class="collection-partner ${star ? "" : "is-missing"}" aria-label="查看${esc(girl.name)}" onclick="openGirl('${girl.id}')">${contents}</button>`;
  }).join("")}</div><p><b>当前${stat} +${percent}%</b> · 集齐 +${spec.base}% · 全员 ${rules.bond_star} 星增至 +${spec.advanced}%</p></article>`;
}

function collectionAlbumMarkup() {
  const rules = cultivationRules();
  if (!rules) return "";
  const crews = rules.crews || rules.fellowships || rules.bonds, active = crews.filter(spec => spec.members.every(id => SAVE.girls[id]?.star > 0)).length;
  return `<details class="collection-album"><summary>收藏图鉴 · 羁绊 ${active}/${crews.length} <small>全员 ${codexSummary()}</small></summary><p>获得同组全部整卡，即为组员激活羁绊；碎片不计，也不要求上阵。</p><div class="at-squad-bonds">${SAVE.squad.map(id => {
    const girl = GIRLS_BY_ID.get(id), bonds = collectionBonds(id);
    return `<button type="button" class="collection-partner" onclick="openCodex('${id}','bonds')"><img src="${girl.img}" alt="" loading="lazy"><span><b>${esc(girl.name)}</b><small>羁绊 ${bonds.filter(bond => bond.percent).length}/${bonds.length}</small></span></button>`;
  }).join("")}</div></details>`;
}
// Pure slot editor shared by single teams, cross-team drafts, taps and drag/drop.
// Keep gaps in drafts. Only compact at the boundary of an ordered-list protocol.
function editFormationSlots(teams, teamIndex, slotIndex, id) {
  const width = 6;
  if (!Array.isArray(teams) || teams.some(row => !Array.isArray(row) || row.length > width) ||
      !Number.isInteger(teamIndex) || !teams[teamIndex] || typeof id !== "string" ||
      !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= width) return null;
  const next = teams.map(row => Array.from({length:width}, (_, slot) => row[slot] || ""));
  if (id) {
    const from = next.find(row => row.includes(id));
    if (from) from[from.indexOf(id)] = next[teamIndex][slotIndex];
  }
  next[teamIndex][slotIndex] = id;
  return next;
}

const SQUAD_LIMIT = 6;
function editSingleSquad(ids, slot, id, save) {
  const next = editFormationSlots([ids], 0, slot, id);
  if (next) return save(next[0].filter(Boolean));
}

let squadSelectedId = null;
let squadSelectionEpoch = null;
let squadMutation = null;
function squadTeams() {
  const hasPresets = Array.isArray(SAVE.teams) && SAVE.teams.length === 4;
  const t = hasPresets ? SAVE.teams.map(x => Array.isArray(x) ? x : []) : [];
  while (t.length < 4) t.push([]);
  // Legacy snapshot without presets: slot one is simply the live squad.
  if (!hasPresets) t[0] = Array.isArray(SAVE.squad) ? [...SAVE.squad] : [];
  return t.slice(0, 4);
}
function teamIndex() {
  const n = Number(SAVE.team_on);
  return Number.isSafeInteger(n) && n >= 1 && n <= 4 ? n : 1;
}
// Applying a home preset copies ordered IDs. The destination still owns its
// validation, save or draft flow, including locked and multi-party rules.
function chooseHomeSquad(apply) {
  const epoch = Store.sessionEpoch, page = document.body.dataset.page;
  const teams = squadTeams().map(team => [...team]);
  const first = teams[teamIndex()-1]?.length ? teamIndex()-1 : teams.findIndex(t => t.length);
  if (first < 0) return toast("主页还没有编队，请先上阵伙伴");
  const dialog = document.createElement("dialog");
  dialog.className = "home-squad-picker";
  dialog.setAttribute("aria-label", "选择主页编队");
  dialog.innerHTML = `<form method="dialog"><h3>应用主页编队</h3>
    <p>按原站位复制到当前队伍，之后可单独调整。</p>
    ${teams.map((ids,i) => `<label><input type="radio" name="preset" value="${i}" ${first === i ? "checked" : ""} ${ids.length ? "" : "disabled"}>
      <b>队伍 ${i+1}${i===teamIndex()-1?" · 当前":""}</b>
      <span>${ids.map(id=>esc(GIRLS_BY_ID.get(id)?.name || id)).join("、") || "空队伍"}</span></label>`).join("")}
    <footer><button type="button">取消</button><button type="submit">应用编队</button></footer></form>`;
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.querySelector('button[type="button"]').onclick = () => dialog.close();
  dialog.querySelector('form').onsubmit = event => {
    event.preventDefault();
    const slot = Number(dialog.querySelector('input:checked')?.value);
    dialog.close();
    if (epoch !== Store.sessionEpoch || page !== document.body.dataset.page || !Store.ready()) return;
    const ids = teams[slot];
    if (!ids?.length || ids.join() !== squadTeams()[slot]?.join() || ids.some(id => !SAVE.girls[id]?.star)) {
      return toast("主页阵容已变化，请重新选择");
    }
    return apply(ids);
  };
  dialog.showModal();
}

function applyHomeSplitTeam(kind, team) {
  const root = document.querySelector(`[data-formation-selects="${kind}"]`);
  chooseHomeSquad(ids => {
    if (!root?.isConnected) return;
    const cells = [...root.querySelectorAll("select")];
    const selected = cells.slice(team*6, team*6+6);
    if (selected.length !== 6 || selected.some(cell=>cell.disabled)) return;
    if (ids.some((id,i)=>![...selected[i].options].some(o=>o.value===id))) return toast("部分伙伴未达到本档出战条件，请调整阵容");
    cells.forEach((cell,i) => {
      if (Math.floor(i/6) === team) cell.value = ids[i%6] || "";
      else if (ids.includes(cell.value)) cell.value = "";
    });
    if (kind === "dual") rememberDualDraft();
    else updateGrowthTeams();
    refreshFormationSelects(root);
  });
}

function renderTeamTabs() {
  const bar = document.getElementById("team-tabs");
  if (!bar) return;
  const teams = squadTeams(), on = teamIndex();
  bar.innerHTML = teams.map((list, i) => {
    const n = i + 1, empty = list.length === 0;
    return `<button type="button" class="ch-tab team-tab-btn${n === on ? " on is-active" : ""}${empty ? " empty" : ""}" aria-pressed="${n === on}"`
      + ` data-team="${n}" title="${empty ? "空队伍，切换到该队后再放人" : "点击切换到这组队伍"}">`
      + `<b class="cn">队伍 ${n}</b><small class="cp">${list.length}/${SQUAD_LIMIT}</small></button>`;
  }).join("");
  bar.querySelectorAll(".ch-tab").forEach(btn => {
    btn.addEventListener("click", () => switchTeam(Number(btn.dataset.team)));
  });
}
async function switchTeam(n) {
  if (!requireGame() || squadMutation?.epoch === Store.sessionEpoch) return;
  if (!Number.isSafeInteger(n) || n < 1 || n > 4 || n === teamIndex()) return;
  const mutation = squadMutation = {epoch:Store.sessionEpoch};
  setSquadBusy(true);
  try {
    if (!await Store.mutate("team_select", { count: n }) || mutation.epoch !== Store.sessionEpoch || !Store.ready()) return;
    renderSquad(); renderTopbar();
  } finally {
    if (squadMutation === mutation) { squadMutation = null; setSquadBusy(false); }
  }
}
function crewElement(girl) {
  const elem = ELEM[girl.elem];
  if (!elem) return '';
  const art = ({thunder:'spd',steel:'def'})[girl.elem] || girl.elem;
  return `<i class="crew-element" title="${esc(elem.name)}系" style="--element:${elem.color};background-image:url('assets/ui/module-replica/marina/${art}.webp')">${esc(elem.name)}</i>`;
}

function showCrewBonds(expanded) {
  const page = document.getElementById("page-squad"), sheet = document.getElementById("crew-bonds");
  if (!page || !sheet) return;
  if (expanded && page.querySelector('#squad-filter-sheet:not([hidden])')) toggleSquadFilters(false);
  sheet.hidden = !expanded;
  page.classList.toggle("with-bonds", expanded);
  const toggle = page.querySelector(".crew-toggle");
  toggle?.setAttribute("aria-expanded", String(expanded));
  if (!expanded) { toggle?.focus({preventScroll:true}); return; }
  const rules = cultivationRules(), groups = rules?.crews || rules?.fellowships || rules?.bonds || [];
  const rows = groups.map(spec => {
    const girl = GIRLS_BY_ID.get(spec.members[0]);
    const count = spec.members.filter(id => SAVE.girls[id]?.star > 0).length;
    return {name:spec.name, girl, count, total:spec.members.length};
  }).filter(row => row.girl);
  const resonance = squadBondLabels(SAVE.squad).map(label=>{
    const girl = GIRLS.find(g=>SAVE.squad.includes(g.id) && label.startsWith(ELEM[g.elem]?.name+'系'));
    return `<b>${girl ? crewElement(girl) : '<i class="sea-icon si-helm"></i>'}<span>${esc(label).replace(' · ','<br>')}</span></b>`;
  });
  sheet.innerHTML = `<div class="crew-resonance">${resonance.join('')}</div>
    <button type="button" onclick="showCrewBonds(false)">✦ 队伍羁绊　⌃</button>
    <div class="sea-paper"><h3>✦ 收藏羁绊　${rows.filter(r=>r.count===r.total).length}/${rows.length}</h3>
    <div class="crew-group-list">${rows.map(({name,girl,count,total})=>`<button type="button" onclick="openCodex('${girl.id}','bonds')">
      <img src="${girl.img}" alt="" loading="lazy"><b>${esc(name)}</b><progress value="${count}" max="${total}"></progress>
      <span>${count}/${total} ${count===total?'✓':''}</span></button>`).join('') || '暂无收藏羁绊'}</div></div>
    <strong class="sea-paper">✦　全员　${esc(codexSummary())}</strong><p>获得同组全部整卡即激活，无需上阵</p>
    <button type="button" onclick="showCrewBonds(false)">‹　返回编队</button>`;
  sheet.querySelector('button').focus({preventScroll:true});
}

function renderSquadSelection() {
  const selection = document.getElementById("squad-selection");
  if (selection) {
    const index = SAVE.squad.indexOf(squadSelectedId), girl = GIRLS_BY_ID.get(squadSelectedId);
    selection.innerHTML = girl ? `<div><img src="${girl.img}" alt=""><b>${index < 3 ? '前排' : '后排'} ${index+1} · ${esc(girl.name)}</b>　⇌　点队友换位，点伙伴替换</div>
      <button type="button" onclick="selectSquadSlot(${index})">× 取消选位</button>` : "拖动队员换位，拖回列表可下阵";
  }
}

function patchSquadSelection() {
  const picking = !!squadSelectedId;
  document.getElementById("page-squad")?.classList.toggle("is-picking", picking);
  document.querySelectorAll("#squad-slots .squad-pick").forEach(button => {
    const selected = button.dataset.squadId === squadSelectedId;
    button.setAttribute("aria-pressed", String(selected));
    button.closest(".team-slot").classList.toggle("slot-selected", selected);
  });
  const title = document.getElementById("owned-title");
  title.textContent = picking ? "选择替换伙伴" : title.dataset.rosterTitle;
  // Only the active cards change affordance. The reserve list stays mounted.
  document.querySelectorAll("#owned-list .in-team .quick-toggle").forEach(button => {
    const {name} = GIRLS_BY_ID.get(button.closest(".card").dataset.id);
    button.setAttribute("aria-label", (picking ? "换位 " : "移出队伍 ") + name);
    button.textContent = picking ? "⇌" : "−";
  });
  renderSquadSelection();
}

function renderSquad() {
  if (!requireGame()) return;
  if (document.querySelector('#squad-filter-sheet:not([hidden])')) toggleSquadFilters(false);
  renderTeamTabs();
  window.FormationDrag?.cancel();
  if (squadSelectionEpoch !== Store.sessionEpoch) {
    squadSelectedId = null;
    squadSelectionEpoch = Store.sessionEpoch;
    if (typeof clearSquadFilterState === 'function') clearSquadFilterState();
  }
  if (!SAVE.squad.includes(squadSelectedId)) squadSelectedId = null;
  const page = document.getElementById("page-squad"), currency = document.getElementById("crew-currency");
  page?.classList.toggle("is-picking", !!squadSelectedId);
  page?.classList.toggle("is-empty", !SAVE.squad.length);
  page?.classList.remove("with-bonds");
  const bonds = document.getElementById("crew-bonds");
  if (bonds) bonds.hidden = true;
  if (currency) currency.innerHTML = `<i class="sea-icon si-gem"></i>${formatCurrency(SAVE.token || 0)}　<i class="sea-icon si-coin"></i>${formatCurrency(SAVE.gold || 0)}`;
  const slots = document.getElementById("squad-slots");
  let power = 0;
  const agg = { hp: 0, atk: 0, def: 0, spd: 0 };
  slots.innerHTML = Array.from({ length: SQUAD_LIMIT }, (_, i) => {
    const rank = i < 3 ? "前排" : "后排";
    const id = SAVE.squad[i];
    if (!id) return `<button type="button" class="team-slot empty" data-squad-slot="${i}" onclick="selectSquadSlot(${i})" aria-label="${rank}空位 ${i + 1}，将已选队员移至队尾">
        <img class="slot-add" src="assets/gen/ui-add.webp" alt="">
        <span class="slot-lb">${rank} ${i + 1}</span></button>`;
    const g = GIRLS_BY_ID.get(id);
    const own = SAVE.girls[id];
    power += powerOf(id);
    const s = finalStats(id, true);
    agg.hp += s.hp; agg.atk += s.atk; agg.def += s.def; agg.spd += s.spd;
    return `<div class="team-slot filled r-${g.rarity} ${squadSelectedId === id ? "slot-selected" : ""}" data-squad-slot="${i}" ${typeof trainingFrame === "function" ? trainingFrame(own) : ""}>
      <button type="button" class="squad-pick" draggable="true" data-squad-id="${id}" onclick="selectSquadSlot(${i})" aria-pressed="${squadSelectedId === id}" aria-label="${rank}${i + 1} ${esc(g.name)}，拖动或点击换位">
      <span class="ts-idx">${rank} ${i + 1}</span>${crewElement(g)}
      <img src="${g.img}" loading="lazy" draggable="false" alt="">
      <div class="tn-name">${g.name}</div>
      <div class="tn-sub"><span>Lv${own.level} · ${own.star}星</span>${typeof trainingGradeTag === "function" ? trainingGradeTag(own) : ""}</div>
      </button><button type="button" class="ts-x" onclick="unslot(${i})" aria-label="移出${esc(g.name)}">×</button>
    </div>`;
  }).join("");
  setSquadBusy(squadMutation?.epoch === Store.sessionEpoch);
  document.getElementById("team-count").textContent = SAVE.squad.length + "/" + SQUAD_LIMIT;
  renderSquadSelection();
  document.getElementById("team-power").textContent = "战力 " + (SAVE.squad.length && Number.isSafeInteger(SAVE.power) ? SAVE.power : power).toLocaleString();
  const n = SAVE.squad.length || 1;
  document.getElementById("team-stats").innerHTML = `
    ${Object.entries({hp:'生命',atk:'攻击',def:'防御',spd:'均速'}).map(([key,label])=>
      `<span title="${label}"><img alt="${label}" src="assets/ui/module-replica/marina/${key}.webp"><b>${(key === 'spd' ? Math.round(agg.spd/n) : agg[key]).toLocaleString()}</b></span>`).join('')}
    <button type="button" class="crew-toggle" aria-expanded="false" aria-controls="crew-bonds" onclick="showCrewBonds(true)">上阵羁绊　⌄</button><div class="bond-line"><b>上阵羁绊</b>${squadBondLabels(SAVE.squad).map(x => `<span>${esc(x)}</span>`).join("")}</div>${collectionAlbumMarkup()}`;

  renderSquadRoster();
  UI.enhanceContainer(document.getElementById("page-squad"));
}

function updateSquadFilters(state, matched, total) {
  const sheet = document.getElementById('squad-filter-sheet');
  if (!sheet) return;
  const ranks = Object.keys(RARITY).reverse();
  const roles = typeof CODEX_ROLES === 'object' ? CODEX_ROLES : {};
  if (!sheet.querySelector('[data-squad-rarity]')) {
    const options = ['ALL', ...new Set(GIRLS.map(g=>g.role))].map(role=>
      `<option value="${esc(role)}">${role === 'ALL' ? '全部职能' : esc(roles[role] || role)}</option>`).join('');
    const rankButton = rank=>`<button type="button" class="owned-pill" data-squad-rarity="${rank}" onclick="setSquadFilter('rarity',this.getAttribute('aria-pressed')==='true'?'ALL':'${rank}')">${rank==='ALL'?'全部':rank}</button>`;
    document.querySelector('#owned-filter-bar .owned-rarity-pills').innerHTML = ['ALL', ...ranks].map(rankButton).join('');
    sheet.querySelector('.crew-ranks').innerHTML = ranks.map(rankButton).join('');
    for (const id of ['squad-role-filter','squad-filter-role']) document.getElementById(id).innerHTML = options;
  }
  for (const id of ['squad-role-filter','squad-filter-role']) document.getElementById(id).value = state.role;
  document.querySelectorAll('[data-squad-rarity]').forEach(btn=>{
    const pressed = btn.dataset.squadRarity === state.rarity;
    btn.classList.toggle('is-on',pressed);
    btn.setAttribute('aria-pressed',String(pressed));
  });
  document.getElementById('squad-filter-open').textContent = state.rarity === 'ALL' ? '品质' : state.rarity;
  sheet.querySelector('output').textContent = `匹配 ${matched}/${total}`;
  document.getElementById('squad-filter-view').textContent = `查看 ${matched} 位伙伴  ›`;
}

function renderSquadRoster() {
  if (!requireGame()) return;
  const order = Object.keys(RARITY).reverse();
  const owned = GIRLS.filter(g => SAVE.girls[g.id]?.star > 0);
  const fState = typeof squadFilterState === "object" && squadFilterState ? squadFilterState : { rarity: "ALL", role: "ALL", query: "" };
  const qLower = (fState.query || "").trim().toLowerCase();
  const matches = owned.filter(g => {
    if (fState.rarity && fState.rarity !== "ALL" && g.rarity !== fState.rarity) return false;
    if (fState.role && fState.role !== "ALL" && g.role !== fState.role) return false;
    if (qLower && !g.name.toLowerCase().includes(qLower) && !(ELEM[g.elem]?.name || "").includes(qLower)) return false;
    return true;
  }).sort((a, b) => {
    const ia = SAVE.squad.indexOf(a.id), ib = SAVE.squad.indexOf(b.id);
    const ina = ia >= 0, inb = ib >= 0;
    if (ina !== inb) return ina ? -1 : 1;
    if (ina && inb) return ia - ib;
    return order.indexOf(a.rarity) - order.indexOf(b.rarity) || SAVE.girls[b.id].level - SAVE.girls[a.id].level;
  });
  updateSquadFilters(fState,matches.length,owned.length);
  const title = document.getElementById("owned-title");
  title.dataset.rosterTitle = `伙伴 ${matches.length}/${GIRLS.length}`;
  title.textContent = squadSelectedId ? "选择替换伙伴" : title.dataset.rosterTitle;
  const list = document.getElementById("owned-list");
  list.innerHTML = matches.map((g,index) => {
    const id = g.id;
    const own = SAVE.girls[id];
    const slot = SAVE.squad.indexOf(id);          // -1 = 未上阵
    const inSquad = slot >= 0;
    const power = formatCurrency(powerOf(id));
    const roleLabel = (typeof CODEX_ROLES === 'object' && CODEX_ROLES[g.role]) || g.role;
    return `<div class="card r-${g.rarity} ${inSquad ? "in-team" : ""}" data-id="${id}" draggable="true" ${typeof trainingFrame === "function" ? trainingFrame(own) : ""} data-prestige-card="${own.star >= 12 ? "crown" : own.star >= 9 ? "crimson" : own.star >= 6 ? "gold" : ""}">
      <img src="${g.img}" alt="" loading="${index<15?"eager":"lazy"}">${crewElement(g)}
      ${inSquad ? `<span class="team-flag" title="出战 ${slot + 1}">✓</span>` : ""}
      <span class="shard-n">${ELEM[g.elem]?.name || ""}·${roleLabel} · 战力 ${power}</span>
      ${typeof atelierCrest === "function" ? atelierCrest(own.star) : ""}
      <div class="name"><span hidden>${esc(g.name)} ${typeof trainingGradeTag === "function" ? trainingGradeTag(own) : ""}</span><i>Lv${own.level} · ${own.star}星${roleAwakeningLabel(g.id, own)}</i></div>
      <button type="button" class="quick-toggle" aria-label="${inSquad ? (squadSelectedId ? "换位" : "移出队伍") : "上阵或替换"} ${esc(g.name)}" ${squadMutation?.epoch === Store.sessionEpoch ? "disabled" : ""} title="${esc(g.name)} · ${roleLabel} · 战力 ${power}">${inSquad ? squadSelectedId ? "⇌" : "−" : "+"}</button>
    </div>`;
  }).join("") || '<p class="squad-empty">没有符合筛选条件的伙伴，可清空筛选条件或前往伙伴图鉴查看。</p>';

  // The list itself survives filtering and squad refreshes.
  list.onclick = onSquadRosterClick;
  UI.enhanceContainer(list);
}
function onSquadRosterClick(event) {
  const card = event.target.closest(".card[data-id]");
  if (!card || card.querySelector(".quick-toggle")?.disabled) return;
  const id = card.dataset.id, selected = squadSelectionEpoch === Store.sessionEpoch ? SAVE.squad.indexOf(squadSelectedId) : -1;
  if (selected < 0) return toggleSquad(id);
  if (SAVE.squad.includes(id)) return selectSquadSlot(SAVE.squad.indexOf(id));
  return editSingleSquad(SAVE.squad, selected, id, persistSquad);
}
function setSquadBusy(busy) {
  const slots = document.getElementById("squad-slots");
  if (!slots) return;
  slots.setAttribute("aria-busy", String(busy));
  slots.querySelectorAll("button").forEach(button => { button.disabled = busy; });
  document.querySelectorAll("#team-tabs button, .team-quick-btns button, #owned-list .card .quick-toggle").forEach(button => { button.disabled = busy; });
}
async function persistSquad(squad, epoch = Store.sessionEpoch) {
  if (!requireGame() || epoch !== Store.sessionEpoch || squadMutation?.epoch === epoch) return false;
  if (squad.length > SQUAD_LIMIT || new Set(squad).size !== squad.length || squad.some(id => !SAVE.girls[id]?.star)) return false;
  if (squad.join(",") === SAVE.squad.join(",")) return false;
  const mutation = squadMutation = {epoch};
  setSquadBusy(true);
  try {
    const result = await Store.mutate("squad", {squad});
    if (!result || epoch !== Store.sessionEpoch || !Store.ready()) return false;
    squadSelectedId = null;
    if (document.body.dataset.page === "page-squad") renderSquad();
    renderTopbar();
    return true;
  } finally {
    if (squadMutation === mutation) { squadMutation = null; setSquadBusy(false); }
  }
}
async function moveSquadCard(id, target, epoch = Store.sessionEpoch, original = SAVE.squad.join(",")) {
  if (!requireGame() || epoch !== Store.sessionEpoch || original !== SAVE.squad.join(",") || !Number.isInteger(target) || target < 0 || target >= SQUAD_LIMIT) return;
  if (!SAVE.squad.includes(id) || SAVE.squad[target] === id) return;
  return editSingleSquad(SAVE.squad, target, id, squad => persistSquad(squad, epoch));
}
async function toggleSquad(id) {
  if (!requireGame()) return;
  if (!SAVE.girls[id] || SAVE.girls[id].star <= 0) return toast("该少女尚未解锁");
  const current = SAVE.squad.indexOf(id);
  if (current >= 0) return unslot(current);
  if (SAVE.squad.length >= SQUAD_LIMIT) return toast("最多上阵 6 人，先移出一名");
  return editSingleSquad(SAVE.squad, SAVE.squad.length, id, persistSquad);
}
async function selectSquadSlot(index) {
  if (!requireGame() || squadMutation?.epoch === Store.sessionEpoch || !Number.isInteger(index) || index < 0 || index >= SQUAD_LIMIT) return;
  if (squadSelectionEpoch !== Store.sessionEpoch) { squadSelectedId = null; squadSelectionEpoch = Store.sessionEpoch; }
  const id = SAVE.squad[index];
  if (!id) {
    if (squadSelectedId) return moveSquadCard(squadSelectedId, index);
    document.getElementById("squad-search-input")?.focus();
    return toast("选择伙伴上阵，空位按前后排顺序填入");
  }
  if (!squadSelectedId || !SAVE.squad.includes(squadSelectedId)) squadSelectedId = id;
  else if (squadSelectedId === id) squadSelectedId = null;
  else {
    return moveSquadCard(squadSelectedId, index);
  }
  patchSquadSelection();
}
async function unslot(i) {
  if (!requireGame()) return;
  return editSingleSquad(SAVE.squad, i, "", persistSquad);
}

function shardReserve(g, own) {
  if (!own || own.star < 1) return RARITY[g.rarity].shardToUnlock;
  if (own.star >= cultivationRules()?.role_awakening?.unlock_star) return roleAwakeningState(own).cost;
  return growthStarCost(g, own.star + 1);
}
function recyclableShards(girl, own) {
  const surplus = Math.max(0, (own?.shards || 0) - shardReserve(girl, own));
  const rate = cultivationRules()?.shards?.per_ore[girl.rarity] || 1;
  return surplus - surplus % rate;
}

async function exchangeLegacyDust(itemId) {
  if (!requireGame() || !["shard_dust", "shard_dust_r", "shard_dust_sr", "shard_dust_ssr"].includes(itemId)) return;
  const cost = cultivationRules()?.shards?.legacy_dust_per_ore;
  if (!cost || (SAVE.mats[itemId] || 0) < cost) return;
  const epoch = Store.sessionEpoch, result = await Store.mutate("salvage_dust", { item_id: itemId });
  if (!result || epoch !== Store.sessionEpoch || !Store.ready()) return;
  if (document.body.dataset.page === "page-bag") renderBag();
  toast((result.drops || []).join(" · ") || "旧尘回收已确认");
}

function confirmShardDecompose(id, count) {
  const g = GIRLS_BY_ID.get(id);
  if (!g || !Number.isSafeInteger(count) || count < 1) return;
  const rate = cultivationRules()?.shards?.per_ore[g.rarity];
  if (rate) count -= count % rate;
  if (count < 1 || count > recyclableShards(g, SAVE.girls[id])) return;
  const body = `<div class="subm-body-pad"><div class="cp-convert"><img src="${esc(g.img)}" alt="">× ${count}　→　${typeof itemIcon === 'function' ? itemIcon(rate?'forge_ore':'shard_dust') : ''}× ${rate?count/rate:count}</div><p>分解 <b>${esc(g.name)}</b> 的 <b>${count}</b> 枚多余专属碎片，${rate ? `获得 <b>${count / rate}</b> 枚星锻矿（每 ${rate} 碎片换 1 矿）。` : `获得 ${count} 个${g.rarity}共鸣尘。`}</p>
    <p class="modal-note">系统会预留合成、下次升星或觉醒节点升 1 级所需的碎片。</p>
    <div class="modal-btns">
      <button class="gbtn gbtn-sm" onclick="if(typeof isSubmodalOpen==='function'&&isSubmodalOpen())closeSubmodal();else openGirl('${id}')"><span>取消</span></button>
      <button class="gbtn gbtn-sm gbtn-primary" onclick="decomposeShards('${id}',${count})"><span>确认分解</span></button>
    </div></div>`;
  if (typeof showSmartOverlay === "function") return showSmartOverlay("分解多余专属碎片", body, {kind:"shards"});
  showModal(`<h3>分解少女碎片</h3>${body}`);
}
async function decomposeShards(id, count) {
  if (!requireGame()) return;
  const girl = GIRLS_BY_ID.get(id), rate = cultivationRules()?.shards?.per_ore[girl?.rarity] || 1;
  if (!girl || !Number.isSafeInteger(count) || count < 1 || count % rate || count > recyclableShards(girl, SAVE.girls[id])) return;
  const epoch = Store.sessionEpoch;
  const result = await Store.mutate("shard_decompose", { girl_id: id, count });
  if (!result?.decomposition || epoch !== Store.sessionEpoch || !Store.ready()) return;
  if (typeof closeSubmodal === "function") closeSubmodal();
  refreshCultivationViews(id);
  const receipt = result.decomposition;
  toast(`分解 ${receipt.shards} 个碎片，获得 ${receipt.item_id === "forge_ore" ? receipt.quantity + " 星锻矿" : receipt.dust + " " + (receipt.rarity || "") + "共鸣尘"}`);
}

function gemSocketMarkup(id, own, matKey) {
  const opened = own.sockets || 0;
  const equipped = own.gems || [];
  const inventory = SAVE.gem_inventory || {};
  const matName = MATS[matKey].name;
  const slots = [0, 1, 2].map(index => {
    const slot = index + 1;
    if (index < opened) {
      const gemId = equipped[index];
      const gem = gemId && GEMS[gemId];
      return `<div class="gem-slot ${gem ? "filled" : "empty"}">
        <span class="gem-orb" style="--gem-color:${gem ? gem.color : "#9aa5b5"}">${gem ? "✦" : "◇"}</span>
        <div class="gem-slot-info"><b>${gem ? gem.name : `第 ${slot} 孔 · 空`}</b><span>${gem ? gem.effect : "选择一颗宝石镶嵌"}</span></div>
        ${gem ? `<button class="gbtn gbtn-sm" onclick="removeGem('${id}',${slot})"><span>拆下</span></button>` : `<button class="gbtn gbtn-sm gbtn-primary" onclick="openGemPicker('${id}',${slot})" ${Object.values(inventory).some(n => n > 0) ? "" : "disabled"}><span>镶嵌</span></button>`}
      </div>`;
    }
    if (index === opened) {
      const cost = GEM_SOCKET_COST[index];
      const enough = SAVE.gold >= cost.gold && (SAVE.mats[matKey] || 0) >= cost.mat;
      return `<div class="gem-slot locked">
        <span class="gem-orb" style="--gem-color:#9aa5b5">◇</span>
        <div class="gem-slot-info"><b>第 ${slot} 孔 · 未开孔</b><span>${cost.gold} 金币 + ${matName} ${cost.mat}</span></div>
        <button class="gbtn gbtn-sm gbtn-gold" onclick="openGemSocket('${id}',${slot})" ${enough ? "" : "disabled"}><span>开孔</span></button>
      </div>`;
    }
    return `<div class="gem-slot locked"><span class="gem-orb" style="--gem-color:#9aa5b5">◇</span><div class="gem-slot-info"><b>第 ${slot} 孔 · 未开孔</b><span>请先开启前一孔</span></div></div>`;
  }).join("");
  return `<section class="gem-panel">
    <div class="gem-panel-head"><h4>共鸣宝石 · ${opened}/3 孔</h4><span>副本胜利有 18% 概率掉落 1 颗</span></div>
    <div class="gem-slots">${slots}</div>
  </section>`;
}

function openGemPicker(id, slot) {
  if (!requireGame()) return;
  const inventory = SAVE.gem_inventory || {};
  const options = Object.entries(GEMS).filter(([gemId]) => inventory[gemId] > 0);
  if (!options.length) return toast("还没有宝石，通关副本有概率获得");
  showModal(`<h3>选择第 ${slot} 孔的宝石</h3>
    <p class="modal-note">宝石可以免费拆下，拆下后会放回背包。</p>
    <div class="gem-picker">${options.map(([gemId, gem]) => `<button class="gem-choice" onclick="equipGem('${id}',${slot},'${gemId}')">
      <span class="gem-orb" style="--gem-color:${gem.color}">✦</span><b>${gem.name} ×${inventory[gemId]}</b><small>${gem.effect}</small>
    </button>`).join("")}</div>
    <div class="modal-btns"><button class="gbtn gbtn-sm" onclick="openGirl('${id}')"><span>返回角色</span></button></div>`);
}

async function openGemSocket(id, slot) {
  if (!requireGame()) return;
  if (!await Store.mutate("gem_socket", { girl_id: id, count: slot })) return;
  openGirl(id); renderTopbar();
  toast(`第 ${slot} 孔已开启`);
}

async function equipGem(id, slot, gemId) {
  if (!requireGame()) return;
  if (!await Store.mutate("gem_equip", { girl_id: id, count: slot, item_id: gemId })) return;
  openGirl(id); renderTopbar();
  toast(`已镶嵌${GEMS[gemId].name}`);
}

async function removeGem(id, slot) {
  if (!requireGame()) return;
  if (!await Store.mutate("gem_remove", { girl_id: id, count: slot })) return;
  openGirl(id); renderTopbar();
  toast("宝石已放回背包");
}

function roleAwakeningLabel(id, own) {
  const state = roleAwakeningState(own);
  const branch = state?.active && state.rules.cards[id]?.find(entry => entry.path === state.active);
  return branch ? ` · ${esc(branch.name)} ${state.points}/${state.total}` : "";
}

function roleEffectText(effects, rank = 1, nextRank = null) {
  const labels = {hp:"生命",atk:"双攻",def:"双防",spd:"速度",cr:"暴击率",cd:"暴伤",ehr:"效果命中",res:"抵抗"};
  return Object.entries(effects).map(([stat, amount]) => {
    const format = level => `+${amount * level / (["cr","cd","ehr","res"].includes(stat) ? 1 : 100)}%`;
    return `<span>${labels[stat]} <b>${format(rank)}${nextRank == null ? "" : ` → ${format(nextRank)}`}</b></span>`;
  }).join("");
}

function roleAwakeningMarkup(id, own, preview, layerIndex) {
  const state = roleAwakeningState(own);
  if (!state?.rules.cards?.[id]?.length) return "";
  if (state.stale) return '<p class="role-awakening">觉醒数据已更新，请刷新后查看五重星环。</p>';
  const { rules, unlocked, ranks, active, points, width, total, current, remaining, ready, ringCost } = state;
  const growth = cultivationRules().primary_growth;
  const primary = growth ? '<p class="ra-origin">生命、双攻、双防额外提升 '+primaryAwakeningBonus(points,state.capacity)+'%（满阶 '+primaryAwakeningBonus(total,state.capacity)+'%）。每点 +'+growth.awakening_point_bps/100+'%，星枢核计一点，另加 '+growth.awakening_ring_bps/100+'%。</p>' : '';
  const girl = GIRLS_BY_ID.get(id);
  const branches = rules.cards[id], branch = branches.find(entry => entry.path === (active || preview)) || branches[0];
  const secondary = branches.find(entry => entry !== branch);
  const key = branch.path, path = rules.paths[key];
  const skill = girl.skills[branch.skill] || girl.skills[`${id}-skill-2`];
  const color = route => route === branches[0] ? "#ad493a" : "#22618e";
  const maxed = points === total, selected = layerIndex ?? Math.min(current, rules.layers.length - 1);
  const layer = rules.layers[selected], shards = own.shards || 0;
  const complete = selected < current, available = unlocked && selected === current;
  const ringPrice = entry => 2 * rules.node_max * entry.shards + entry.nexus_shards;
  const totalCost = rules.layers.reduce((sum, entry) => sum + ringPrice(entry), 0);
  const tierEffect = (route, tier) => esc(globalThis.ROLE_AWAKENING_EFFECTS?.[route.path]?.[tier] || `${route.name} · ${rules.layers[tier].name}`);
  const rare = globalThis.ROLE_AWAKENING_RARE?.[key];
  const summary = levels => `<div class="ra-effects">${roleEffectText(roleAwakeningEffects(rules, path, levels))}</div>`;
  const overview = rules.layers.map((entry, index) => `<p><b>${esc(entry.name)} · ${ringPrice(entry)} 枚${index < current ? " · 已激活" : ""}</b><br>${tierEffect(branch, index)}</p>`).join("");
  const routes = branches.map(route => `<button type="button" data-role-path="${route.path}" style="--route:${color(route)}" aria-pressed="${branch === route}" onclick="previewRoleAwakening('${id}','${route.path}',${selected})">
    <b>${esc(route.name)}</b><small>${esc(rules.paths[route.path].style)}</small></button>`).join("");
  const steps = rules.layers.map((entry, index) => {
    const status = index < current ? "已突破" : index === current && unlocked ? "当前星环" : "未开启";
    return `<button type="button" data-role-layer="${index+1}" class="${index < current ? "is-full" : index === current && unlocked ? "is-current" : ""}" aria-label="第${index+1}阶 ${esc(entry.name)} · ${status}" aria-pressed="${index === selected}" onclick="previewRoleAwakening('${id}','${key}',${index})"><i aria-hidden="true">${index < current ? "✦" : index+1}</i>${esc(entry.name)}</button>`;
  }).join("");
  const stars = layer.nodes.slice(0, 2).map((nodeKey, offset) => {
    const node = path.nodes[nodeKey], rank = ranks[selected * width + offset] || 0;
    const full = rank === rules.node_max;
    const label = full ? "已满级" : !available ? `每级 ${layer.shards} 枚` : !ready ? `还缺 ${layer.shards - shards} 枚` : `${rank ? "升级" : "点亮"} · ${layer.shards} 枚`;
    const pips = Array.from({length:rules.node_max}, (_, index) => `<i class="${index < rank ? "lit" : ""}"></i>`).join("");
    return `<article class="ra-node"><header><b>${esc(node.name)}</b><small>${rank}/${rules.node_max}</small></header>
      <div class="ra-pips" aria-hidden="true">${pips}</div><div class="ra-effects">${roleEffectText(node.effects, rank, full ? null : rank+1)}</div>
      <button type="button" data-role-node="${nodeKey}" ${!ready || !available || full ? "disabled" : ""} onclick="chooseRoleNode('${id}','${key}','${nodeKey}',${points+1})">${label}</button></article>`;
  }).join("");
  const gate = !unlocked ? `升至 ${rules.unlock_star} 星开启 · 当前 ${own.star} 星` : complete ? "已突破" : !available ? `突破「${esc(rules.layers[selected - 1].name)}」后开启` : remaining ? "两颗星辉升满后可突破" : "星辉已满 · 可突破星枢核";
  const nexusLabel = complete ? "已激活" : available && !remaining && !ready ? `还缺 ${layer.nexus_shards - shards} 枚` : `突破 · ${layer.nexus_shards} 枚`;
  const rings = rules.layers.map((_, index) => `<i class="${index < current ? "lit" : ""}" style="inset:${index * 8}%"></i>`).join("");
  const toCurrent = !maxed && selected !== current ? `<button type="button" class="ra-back" onclick="previewRoleAwakening('${id}','${key}',${current})">回到「${esc(rules.layers[current].name)}」</button>` : "";
  return `<section class="role-awakening${maxed ? " is-crowned" : ""}" data-role-awakening="${id}" style="--route:${color(branch)}">
    <header class="ra-title"><div class="ra-orbit" aria-hidden="true">${rings}<b>${current}</b></div><div><small>角色觉醒 · ${points}/${total}</small><h4>${active ? esc(branch.name) : "选择觉醒路线"}</h4></div><b>本卡碎片 ×${shards}</b></header>
    ${active ? "" : `<div class="ra-paths">${routes}</div>`}
    <p class="ra-origin"><b>源自「${esc(skill.name)}」 · ${esc(path.name)}</b><span>${!active && own.talent ? "旧专精已休眠。" : ""}${active ? "路线已锁定" : "首次投入即锁定路线"}，整卡重生后可改选。</span></p>
    ${primary}
    <div class="ra-track" aria-label="五重星环预览">${steps}</div>
    <div class="ra-layer"><b>第 ${selected+1} 阶 · ${esc(layer.name)}</b><span>${gate}</span>${toCurrent}</div>
    <div class="ra-nodes">${stars}
      <article class="ra-node ra-nexus"><header><b>星枢核</b><small>${complete ? "已激活" : "突破效果"}</small></header>
        <p>${tierEffect(branch, selected)}</p>
        <button type="button" data-role-node="nexus" ${!available || remaining || !ready ? "disabled" : ""} onclick="chooseRoleNode('${id}','${key}','nexus',${points+1})">${nexusLabel}</button></article>
    </div>
    ${available && remaining ? `<button type="button" class="ra-ring" data-role-ring="${selected+1}" ${shards < ringCost ? "disabled" : ""} onclick="chooseRoleNode('${id}','${key}','ring',${points+1})">一键升满本环 · ${ringCost} 枚${shards < ringCost ? `（还缺 ${ringCost-shards} 枚）` : ""}</button>` : ""}
    ${active ? `<div class="ra-totals"><b>当前加成</b>${summary(ranks)}${key === "nova" && current >= 4 && selected !== 3 ? `<p>${tierEffect(branch, 3)}</p>` : ""}</div>` : ""}
    <div class="ra-secondary"><b>${maxed ? "星冕已觉醒" : "五阶解锁"} · 副轨微光「${esc(secondary.name)}」</b><p>${tierEffect(secondary, 0)}</p>${rare ? `<p>主轨星冕 · ${esc(rare)}</p>` : ""}</div>
    <details class="ra-totals"><summary>${esc(branch.name)} · 五环效果与满阶加成</summary>${summary(null)}<p>共 ${totalCost} 枚本卡碎片。双攻、双防同时提升物理与特殊属性，暴击率、效果命中和抵抗最高 100%。</p>${overview}</details>
  </section>`;
}

function previewRoleAwakening(id, path, layer) {
  const own = SAVE.girls[id], state = roleAwakeningState(own);
  if (!state?.rules.cards[id]?.some(entry => entry.path === path) || !state.rules.layers[layer] || state.active && path !== state.active) return;
  const selector = `[data-role-awakening="${id}"]`;
  const panel = document.querySelector(`#modal-mask:not(.hidden) ${selector}`) || document.querySelector(`#page-cultivation.active ${selector}`) || document.querySelector(selector);
  if (!panel) return;
  const parent = panel.parentElement, focusPath = document.activeElement?.hasAttribute("data-role-path");
  panel.outerHTML = roleAwakeningMarkup(id, own, path, layer);
  parent.querySelector(focusPath ? `[data-role-path="${path}"]` : `[data-role-layer="${layer+1}"]`)?.focus({preventScroll:true});
}

function sigilHolder(id) {
  return Object.keys(SAVE.girls).find(girlId => SAVE.girls[girlId]?.sigil === id);
}
function ownedSigils() {
  return Object.values(SAVE.sigils || {}).filter(s => s && /^sigil_[0-9a-f]{32}$/.test(s.id) && SIGIL_FAMILIES[s.family] && SIGIL_QUALITY[s.quality]);
}
function sigilName(sigil) {
  return `${SIGIL_QUALITY[sigil.quality]} · ${SIGIL_FAMILIES[sigil.family].name}`;
}
function sigilAffixMarkup(sigil) {
  return Object.entries(sigil.affixes || {}).filter(([id, value]) => SIGIL_STATS[id] && Number.isSafeInteger(value)).map(([id, value]) => `<span>${SIGIL_STATS[id].name} <b>+${value}${SIGIL_STATS[id].unit}</b></span>`).join("");
}
function sigilCard(sigil, action) {
  const family = SIGIL_FAMILIES[sigil.family];
  const holder = sigilHolder(sigil.id);
  const holderName = holder && GIRLS_BY_ID.get(holder)?.name;
  const emblem = typeof atelierIcon === "function" && Store.profile?.items ? atelierIcon(`sigil_${sigil.family}`,({1:"white",2:"blue",3:"purple"})[sigil.quality],"seal") : '<span class="sigil-mark">◇</span>';
  return `<article class="sigil-card quality-${sigil.quality}" style="--sigil:${family.color}"><div class="sigil-heading">${emblem}<div><small>${SIGIL_QUALITY[sigil.quality]} · 随机双词条</small><h4>${family.name}</h4></div></div><div class="sigil-affixes">${sigilAffixMarkup(sigil)}</div><p>${family.effect}</p>${holder ? `<span class="sigil-holder">${esc(holderName || "少女")} 已装备</span>` : action}${SAVE.progression ? `<button type="button" class="gbtn gbtn-sm sigil-refine" onclick="openSigilRefine('${sigil.id}')"><span>定向一条属性</span></button>` : ""}</article>`;
}
function sigilEquipmentMarkup(id, own) {
  const sigil = own.sigil && SAVE.sigils?.[own.sigil];
  const valid = sigil && SIGIL_FAMILIES[sigil.family] && SIGIL_QUALITY[sigil.quality];
  return `<section class="sigil-panel"><div class="mode-card-head"><b>灵印 · 流派核心</b><span>每位少女1枚，双词条随机</span></div>${valid ? sigilCard(sigil, "") : '<p class="mode-note">未装备灵印。可直接打开灵印子弹窗选装或打造史诗灵印，无需离开培养舱。</p>'}<div class="modal-btns"><button class="gbtn gbtn-sm gbtn-primary" onclick="openSigilPicker('${id}')"><span>${valid ? "更换灵印" : "选择灵印"}</span></button>${valid ? `<button class="gbtn gbtn-sm" onclick="openSigilRefine('${own.sigil}')"><span>定向洗练</span></button><button class="gbtn gbtn-sm" onclick="removeSigil('${id}')"><span>拆下</span></button>` : ""}<button class="gbtn gbtn-sm" onclick="openSigilBagSubmodal('${id}')"><span>灵印打造 / 背包</span></button></div></section>`;
}
function openSigilPicker(girlId) {
  if (!requireGame() || !SAVE.girls[girlId]?.star) return;
  const available = ownedSigils().sort((a, b) => b.quality - a.quality);
  const body = `<div class="subm-body-pad"><div class="subm-inline-head"><p class="mode-note">可替换当前灵印，旧灵印自动退回背包。缺少心仪流派可直接切换至灵印工坊打造。</p><button type="button" class="ws-command" onclick="openSigilBagSubmodal('${girlId}')">⚒️ 前往打造史诗灵印 ›</button></div><div class="sigil-grid">${available.length ? available.map(sigil => {
    const holder = sigilHolder(sigil.id);
    return sigilCard(sigil, holder && holder !== girlId ? `<span class="art-pill-meta">${esc(GIRLS_BY_ID.get(holder)?.name || holder)}佩戴中</span>` : holder === girlId ? `<span class="art-badge is-ok">当前已佩戴</span>` : `<button class="gbtn gbtn-sm gbtn-primary" onclick="confirmSigilEquip('${girlId}','${sigil.id}')"><span>装备</span></button>`);
  }).join("") : '<p class="social-empty">暂无灵印库存，点击右上角「前往打造史诗灵印」即可现场制作。</p>'}</div></div>`;
  if (typeof showSmartOverlay === "function") return showSmartOverlay("选装流派灵印", body, { kind: "sigil-picker", girlId });
  showModal(`<h3>选择灵印</h3>${body}`);
}
async function confirmSigilEquip(girlId, sigilId) {
  if (!requireGame()) return;
  const epoch = Store.sessionEpoch;
  if (!await Store.mutate("sigil_equip", { girl_id: girlId, item_id: sigilId }) || epoch !== Store.sessionEpoch) return;
  if (document.body.dataset.page === "page-cultivation" || typeof isSubmodalOpen === "function" && isSubmodalOpen()) refreshCultivationViews(girlId);
  else openGirl(girlId);
  renderTopbar();
  if (document.body.dataset.page === "page-squad") renderSquad();
  toast("灵印已装备，属性与被动已进入实战");
}
async function removeSigil(girlId) {
  if (!requireGame()) return;
  const epoch = Store.sessionEpoch;
  if (!await Store.mutate("sigil_remove", { girl_id: girlId }) || epoch !== Store.sessionEpoch) return;
  if (document.body.dataset.page === "page-cultivation" || typeof isSubmodalOpen === "function" && isSubmodalOpen()) refreshCultivationViews(girlId);
  else openGirl(girlId);
  renderTopbar();
  if (document.body.dataset.page === "page-squad") renderSquad();
}
async function confirmSigilSalvage(id) {
  if (!requireGame()) return;
  const sigil = ownedSigils().find(s => s.id === id);
  if (!sigil || sigilHolder(id)) return;
  if (!await window.workshopConfirm(`确认分解 ${sigilName(sigil)}？可获得 ${SIGIL_DUST[sigil.quality]} 灵印粉尘。`)) return;
  salvageSigils(id);
}
async function confirmLowSigilSalvage() {
  if (!requireGame()) return;
  const amount = ownedSigils().filter(s => s.quality === 1 && !sigilHolder(s.id)).length;
  if (!amount) return toast("没有可分解的未装备普通灵印");
  if (!await window.workshopConfirm(`确认分解 ${amount} 枚未装备普通灵印？可获得 ${amount * 2} 灵印粉尘。`)) return;
  salvageSigils();
}
async function salvageSigils(id) {
  const epoch = Store.sessionEpoch;
  const result = await Store.mutate(id ? "sigil_salvage" : "sigil_salvage_low", id ? { item_id: id } : {});
  if (!result || epoch !== Store.sessionEpoch) return;
  refreshCultivationViews();
  if (typeof wsSubmodalState === "object" && wsSubmodalState?.kind === "sigil-bag") openSigilBagSubmodal(wsSubmodalState.girlId);
  toast((result.drops || []).join(" · ") || "灵印已分解");
}
function confirmSigilCraft(familyId) {
  if (!requireGame() || !SIGIL_FAMILIES[familyId]) return;
  craftSigil(familyId);
}
async function craftSigil(familyId) {
  const epoch = Store.sessionEpoch;
  const result = await Store.mutate("sigil_craft", { item_id: familyId });
  if (!result || epoch !== Store.sessionEpoch) return;
  refreshCultivationViews();
  if (typeof wsSubmodalState === "object" && wsSubmodalState?.kind === "sigil-bag") openSigilBagSubmodal(wsSubmodalState.girlId);
  toast((result.drops || []).join(" · ") || "史诗灵印已打造");
}
function sigilInventoryMarkup() {
  const sigils = ownedSigils().sort((a, b) => b.quality - a.quality || a.family.localeCompare(b.family));
  const capacity = Store.profile?.run_rules?.sigil_capacity || 160;
  const low = sigils.filter(s => s.quality === 1 && !sigilHolder(s.id)).length;
  const recipes = Object.entries(SIGIL_FAMILIES).map(([id, family]) => {
    const essence = SAVE.mats["essence_" + id] || 0;
    const canCraft = essence >= 40 && (SAVE.mats.sigil_dust || 0) >= 15 && SAVE.gold >= GOLD_COSTS.sigilCraft && sigils.length < capacity;
    return `<div class="sigil-recipe" style="--sigil:${family.color}">${typeof atelierIcon === "function" && Store.profile?.items ? atelierIcon(`sigil_${id}`,"purple") : ""}<b>${family.name}</b><small>${family.effect}</small><span>${family.mat} ${essence}/40</span><button class="gbtn gbtn-sm" onclick="confirmSigilCraft('${id}')" ${canCraft ? "" : "disabled"}><span>打造史诗</span></button></div>`;
  }).join("");
  return `<section class="sigil-workshop"><div class="mode-card-head"><div><p class="social-kicker">六系核心 · 随机双词条</p><h3>灵印背包 ${sigils.length}/${capacity}</h3></div><button class="gbtn gbtn-sm" onclick="confirmLowSigilSalvage()" ${low ? "" : "disabled"}><span>分解未装备普通灵印</span></button></div><p class="mode-note">每枚有固定流派被动和两条随机属性。每位少女只装备一枚；拆下不消耗。打造额外需要粉尘15、金币${formatCurrency(GOLD_COSTS.sigilCraft)}。</p><div class="sigil-recipes">${recipes}</div><div class="sigil-grid">${sigils.length ? sigils.map(sigil => sigilCard(sigil, `<button class="gbtn gbtn-sm" onclick="confirmSigilSalvage('${sigil.id}')"><span>分解 · ${SIGIL_DUST[sigil.quality]}粉尘</span></button>`)).join("") : '<p class="social-empty">去第五章六系裂隙寻找你的流派核心。</p>'}</div></section>`;
}

async function chooseRoleNode(id, path, key, count, confirmed = false) {
  if (!requireGame() || Store.mutationBusy) return;
  const own = SAVE.girls[id], state = roleAwakeningState(own);
  if (!state?.ready || state.points+1 !== count || state.active && state.active !== path) return;
  const branch = state.rules.cards[id]?.find(entry => entry.path === path);
  const layer = state.rules.layers[state.current], offset = layer.nodes.indexOf(key);
  const ring = key === "ring", nexus = key === "nexus";
  if (!branch || !ring && offset < 0 || nexus && state.remaining || ring && own.shards < state.ringCost) return;
  const index = state.current * state.width + offset;
  if (!ring && state.ranks[index] >= state.rules.node_max) return;
  const node = state.rules.paths[path].nodes[key];
  if (!state.active && !confirmed) {
    const title = `锁定「${branch.name}」？`;
    const cost = ring ? state.ringCost : state.cost;
    const effect = ring ? `升满「${esc(layer.name)}」并突破星枢核` : `点亮「${esc(node.name)}」1 级`;
    const body = `<div class="subm-body-pad"><div class="social-confirm"><p>消耗 ${cost} 枚${esc(GIRLS_BY_ID.get(id).name)}碎片，${effect}。</p>
      ${ring ? "" : `<div class="ra-effects">${roleEffectText(node.effects)}</div>`}
      <p>首次投入后锁定路线。只有整卡重生才能改选，重生会清空培养进度并返还实际投入的碎片。</p></div>
      <div class="modal-btns"><button type="button" class="gbtn" onclick="if(typeof isSubmodalOpen==='function'&&isSubmodalOpen())closeSubmodal();else openWorkshop('${id}','talent')">取消</button>
      <button type="button" class="gbtn gbtn-primary" data-role-confirm onclick="chooseRoleNode('${id}','${path}','${key}',1,true)">${ring ? "锁定并升满本环" : "锁定并点亮"}</button></div></div>`;
    if (typeof showSmartOverlay === "function") return showSmartOverlay(title, body, {kind:"role-awakening",girlId:id,kicker:"角色觉醒"});
    return showModal(`<h3>${esc(title)}</h3>${body}`);
  }
  const epoch = Store.sessionEpoch, account = Store.authUserId, page = document.body.dataset.page;
  const panel = () => document.querySelector("#page-cultivation.active [data-cultivation-card], #modal-mask:not(.hidden) [data-cultivation-card]");
  const host = panel(), confirmation = confirmed && document.querySelector("[data-role-confirm]");
  const result = await Store.mutate("talent", {girl_id:id, item_id:path, choice:key, count});
  if (!result || !Store.ready() || epoch !== Store.sessionEpoch || account !== Store.authUserId || page !== document.body.dataset.page || host !== panel()) return;
  const updated = roleAwakeningState(SAVE.girls[id]);
  const expected = ring ? (state.current+1) * state.capacity : count;
  if (updated?.active !== path || updated.points !== expected) return;
  if (confirmation?.isConnected && !confirmation.closest(".hidden")) {
    if (typeof isSubmodalOpen === "function" && isSubmodalOpen()) closeSubmodal();
    else openWorkshop(id, "talent");
  }
  refreshCultivationViews(id);
  if (updated.points === updated.total) toast(`${branch.name} · 星冕觉醒，副轨微光已激活`);
  else if (updated.current > state.current) toast(`「${layer.name}」星枢已激活，开启「${state.rules.layers[updated.current].name}」`);
  else toast(`${node.name} 升至 ${updated.ranks[index]} 级`);
}

// Optional presentation estimate. Current reform ratings are supplied only by the server.
function previewGirlGrowth(girlId, mutator) {
  if (!SAVE?.girls?.[girlId] || SAVE.reform_edition === 1 || typeof reformUI === 'function' && reformUI()) return null;
  const authoritative = SAVE;
  try {
    SAVE = {...authoritative, girls:{...authoritative.girls}, card_power:{...authoritative.card_power}, squad_power:{...authoritative.squad_power}};
    delete SAVE.card_power[girlId]; delete SAVE.squad_power[girlId];
    const beforeStats=finalStats(girlId),beforePower=powerOf(girlId);
    SAVE.girls[girlId]=JSON.parse(JSON.stringify(authoritative.girls[girlId]));
    mutator(SAVE.girls[girlId]);
    const afterStats=finalStats(girlId),afterPower=powerOf(girlId);
    return {beforeStats,afterStats,beforePower,afterPower,powerDelta:afterPower-beforePower};
  } finally { SAVE=authoritative; }
}

function starTrainingMarkup(id) {
  const girl = GIRLS_BY_ID.get(id), own = SAVE.girls[id];
  const step = growthStarStep(girl, own), mat = MAT_BY_RARITY[girl.rarity];
  const shards = own.shards || 0;
  const limit = growthStarMax();
  const factors = starGrowthFactors(id), next = step && cultivationRules()?.star_growth?.routes?.[id]?.find(entry=>entry.star===step.next);
  const current = Object.entries(factors.bonuses || {}).map(([stat,value])=>`${starStatLabel(stat)} ${starBonusLabel(stat,value)}`).join(' · ');
  const five = star => '+'+Number(primaryStarBonus(id,star).toFixed(2))+'%';
  const extra = cultivationRules()?.primary_growth ? '<p>生命、双攻、双防额外提升　'+five(own.star)+(next?' → '+five(next.star):'')+'</p>' : '';
  const radiance = factors.bonuses ? `<div class="growth-forecast-box" data-star-growth><b>${next ? `${next.star} 星解锁 · ${starStatLabel(next.stat)} ${starBonusLabel(next.stat,next.percent)}` : '星级路线已完成'}</b>${extra}<p>路线累计　${current || '尚未解锁'}</p></div>` : '';
  const groups = [1,7].filter(first => first <= limit).map(first => `<span class="star-grade-group" data-star-tier="${first === 1 ? 1 : 2}">${Array.from({length:Math.min(6,limit - first + 1)}, (_, index) => `<i data-star-index="${first+index}" class="${first+index <= own.star ? "is-lit" : ""}">${first+index <= own.star ? "★" : "☆"}</i>`).join("")}</span>`).join("");
  let forecastHtml = radiance;
  if (step) {
    const pv = previewGirlGrowth(id, clone => { clone.star = step.next; });
    if (pv) {
      const statDefs = [["hp","生命"],["atk","物攻"],["def","物防"],["spAtk","特攻"],["spDef","特防"],["spd","速度"]];
      const deltas = statDefs.map(([k, label]) => {
        const b = pv.beforeStats[k] || 0, a = pv.afterStats[k] || 0, d = a - b;
        return d > 0 ? `<span class="fc-stat"><b>${label}</b><span>${b.toLocaleString()} → ${a.toLocaleString()}</span><em>+${d.toLocaleString()}</em></span>` : "";
      }).filter(Boolean).join("");
      forecastHtml += `<div class="growth-forecast-box">
        <div class="fc-head">
          <span>✦ 升至 ${step.next} 星 · 属性提升预测</span>
          <strong class="fc-power">战力 ${pv.beforePower.toLocaleString()} → ${pv.afterPower.toLocaleString()} <em>${pv.powerDelta >= 0 ? "+" : ""}${pv.powerDelta.toLocaleString()}</em></strong>
        </div>
        ${deltas ? `<div class="fc-grid">${deltas}</div>` : ""}
      </div>`;
    }
  }
  return `<section class="cultivation-star at-star-training" data-current-star="${own.star}"><div><h4>星级突破 · ${own.star}/${limit} 星 ${typeof atelierCrest === "function" ? atelierCrest(own.star) : ""}</h4><div class="star-grades" aria-hidden="true">${groups}</div>${step ? `<p>本卡专属碎片 ${shards}/${step.shards} · ${MATS[mat].name} ${SAVE.mats[mat] || 0}/${step.material}</p>` : "<p>已达到最高星级</p>"}</div><button type="button" class="gbtn gbtn-sm gbtn-gold" data-cultivation-action="star" onclick="starUp('${id}')" ${step?.ready ? "" : "disabled"}><span>${step ? `升至 ${step.next} 星` : "已满星"}</span></button>${forecastHtml}${typeof atelierMilestones === "function" ? atelierMilestones(id) : ""}</section>`;
}

function cultivationOptions(id) {
  const rules = cultivationRules(), own = SAVE.girls[id], girl = GIRLS_BY_ID.get(id);
  if (!girl || !rules || !own?.star) return [];
  const level = own.weapon_level || 0, awake = own.weapon_awake || 0, potential = own.potential || 0;
  const ore = SAVE.mats.forge_ore || 0, cores = SAVE.mats.weapon_core || 0, manuals = SAVE.mats.training_manual || 0;
  const levelCosts = Store.profile?.equipment?.level_costs || rules.weapon_ore;
  const mat = MAT_BY_RARITY[girl.rarity], matCount = SAVE.mats[mat] || 0;
  const options = [
    { action: "weapon_upgrade", label: level < levelCosts.length ? `强化至 +${level + 1}` : "专武已满级", detail: level < levelCosts.length ? `星锻矿 ${ore}/${levelCosts[level]}` : `强化 +${level}`, ready: level < levelCosts.length && ore >= levelCosts[level] },
    { action: "weapon_awaken", label: awake < rules.weapon_cores.length ? `专武觉醒 ${awake + 1} 阶` : "专武觉醒已满", detail: awake < rules.weapon_cores.length ? `觉醒棱芯 ${cores}/${rules.weapon_cores[awake]} · 专武 +${rules.weapon_level_gates[awake]}` : `${awake} 阶`, ready: awake < rules.weapon_cores.length && cores >= rules.weapon_cores[awake] && level >= rules.weapon_level_gates[awake] },
    { action: "potential_unlock", label: potential < rules.potential_stars.length ? `解锁潜能 ${potential + 1}` : "潜能已全开", detail: potential < rules.potential_stars.length ? `${rules.potential_stars[potential]} 星 · ${MATS[mat].name} ${matCount}/${rules.potential_mats[potential]}` : `${potential} 个节点`, ready: potential < rules.potential_stars.length && own.star >= rules.potential_stars[potential] && matCount >= rules.potential_mats[potential] },
    { action: "use_manual", label: own.level < cardLevelLimit() ? "研读手记" : "已达卡级上限", detail: `持有 ${manuals} 份 · 每份 ${rules.manual_xp} 经验`, ready: own.level < cardLevelLimit() && manuals > 0 },
  ];
  for (const choice of ["edge", "ward", "tempo"]) {
    const rune = rules.engravings[choice];
    if (!rune) continue;
    options.push({ action: "weapon_engrave", choice, label: rune.name, detail: `${own.weapon_rune === choice ? "已铭刻 · " : ""}${CULTIVATION_STATS[rune.stat]} +${rune.value}${rune.stat === "spd" ? "" : "%"}`, ready: level >= rules.weapon_rune_level && ore >= rules.weapon_rune_ore && own.weapon_rune !== choice });
  }
  if(typeof reformUI === "function" && reformUI()) for(const option of options) {
    const costs=option.action === "weapon_awaken" ? {awakening_alloy:20*(awake+1),awakening_prism:10*(awake+1)} : option.action === "weapon_engrave" ? {rune_matrix:5} : {};
    for(const [key,n] of Object.entries(costs)) {option.detail+=` · ${atelierItem(key)?.name || key} ${SAVE.mats[key] || 0}/${n}`;option.ready=option.ready && (SAVE.mats[key] || 0)>=n;}
  }
  for (const option of options) {
    if (globalThis.HarborAccess?.actionOpen?.(option.action) === false) option.ready = false;
  }
  return options;
}

function cultivationButton(id, option) {
  const { action, choice } = option;
  return `<button type="button" class="gbtn gbtn-sm" data-cultivation-action="${action}" ${choice ? `data-choice="${choice}"` : ""} onclick="cultivateGirl('${action}','${id}'${choice ? `,'${choice}'` : ""})" ${option.ready ? "" : "disabled"}><span>${esc(option.label)}</span><span class="sub">${esc(option.detail)}</span></button>`;
}

function cultivationPanel(id) {
  const rules = cultivationRules(), own = SAVE.girls[id], weapon = rules?.weapons[id];
  if (!weapon || !own?.star) return "";
  const level = own.weapon_level || 0, awake = own.weapon_awake || 0, potential = own.potential || 0;
  const rune = rules.engravings[own.weapon_rune], options = cultivationOptions(id);
  const buttons = actions => options.filter(option => actions.includes(option.action)).map(option => cultivationButton(id, option)).join("");
  return `<section class="cultivation-tools"><div class="cultivation-heading"><div><small>自带专武 · 绑定本人</small><h4>${esc(weapon.name)} <span>+${level}</span></h4></div><strong>觉醒 ${awake}/${rules.weapon_cores.length}</strong></div>
    <p>${CULTIVATION_STATS[weapon.stat]} +${level * rules.weapon_per_level}%（每级 +${rules.weapon_per_level}%） · 觉醒每阶生命 +${rules.weapon_vitality_per_awake}%、初始怒气 +${rules.weapon_rage_per_awake}</p>
    <div class="cultivation-buttons">${buttons(["weapon_upgrade", "weapon_awaken"])}</div>
    <details class="cultivation-runes"><summary>专武铭刻 · ${rune ? esc(rune.name) : "未铭刻"}</summary><p>专武 +${rules.weapon_rune_level} 开启；每次消耗 ${rules.weapon_rune_ore} 星锻矿（持有 ${SAVE.mats.forge_ore || 0}）。重刻替换当前铭纹。</p><div class="cultivation-buttons">${buttons(["weapon_engrave"])}</div></details>
    <div class="cultivation-heading"><div><small>角色潜能 · ${potential}/${rules.potential_stars.length} 节点</small><h4>生命、攻击、防御 +${potentialTotalPercent(own)}%</h4></div><span class="potential-nodes" aria-hidden="true">${rules.potential_stars.map((_, index) => index < potential ? "◆" : "◇").join("")}</span></div>
    <div class="cultivation-buttons">${buttons(["potential_unlock", "use_manual"])}</div></section>`;
}

function collectionMarkup(id) {
  const rules = cultivationRules(), weapon = rules?.weapons[id];
  if (!weapon) return "";
  const bonds = collectionBonds(id), active = SAVE.girls[id]?.star > 0;
  return `<section class="cultivation-bond at-bonds"><div><small>伙伴图鉴</small><h4>本卡收藏羁绊 <span>${bonds.filter(bond => bond.percent).length}/${bonds.length} 已激活</span></h4><p>集齐整组即为组员提供加成，无需上阵。${rules.bond_cap ? `相同属性累计不超过 ${rules.bond_cap}%。` : ""}</p></div><div class="at-bond-list">${bonds.map(bond => collectionCrewMarkup(bond,id)).join("")}</div><p class="codex-line"><b>图鉴常驻</b> ${active ? "已贡献" : "获得后"}：全员${CULTIVATION_STATS[weapon.stat]} +${rules.codex_flat[weapon.stat]}，下阵仍保留。图鉴合计 ${codexSummary()}。</p></section>`;
}

function refreshCultivationViews(id) {
  const page = document.body.dataset.page;
  if (page === "page-growth") {
    const runesOpen = document.querySelector("#growth-cultivation .cultivation-runes")?.open;
    renderGrowth();
    const runes = document.querySelector("#growth-cultivation .cultivation-runes");
    if (runes) runes.open = Boolean(runesOpen);
  }
  if (page === "page-bag") renderBag();
  if (page === "page-squad") renderSquad();
  if (page === "page-cultivation") renderCultivation();
  if (page === "page-codex" && typeof renderCodex === "function") renderCodex();
  if (page === "page-captain" && typeof renderCaptain === "function") renderCaptain();
  if (page === "page-home") renderGrowthSummary();
  renderTopbar();
  if (id && document.querySelector("#modal-mask:not(.hidden) [data-cultivation-card]")?.dataset.cultivationCard === id) {
    if (document.querySelector("#modal-box .hero-workshop") && typeof paintWorkshop === "function") { paintWorkshop(); return; }
    const scrollTop = document.querySelector("#modal-box .mb-scroll").scrollTop;
    const runesOpen = document.querySelector("#modal-box .cultivation-runes")?.open;
    openGirl(id);
    const runes = document.querySelector("#modal-box .cultivation-runes");
    if (runes) runes.open = Boolean(runesOpen);
    document.querySelector("#modal-box .mb-scroll").scrollTop = scrollTop;
  }
}

async function cultivateGirl(action, id, choice) {
  if (!requireGame()) return;
  const option = cultivationOptions(id).find(entry => entry.action === action && entry.choice === choice);
  if (!option?.ready) return;
  const epoch = Store.sessionEpoch;
  const fields = choice ? { girl_id: id, choice } : { girl_id: id };
  const result = await Store.mutate(action, fields);
  if (!result || epoch !== Store.sessionEpoch || !Store.ready()) return;
  refreshCultivationViews(id);
  toast((result.drops || []).join(" · ") || "培养已确认");
}

/* ---------- 少女详情 / 养成 ---------- */
function openCardSource(id) {
  if (!requireGame() || !GIRLS.some(girl => girl.id === id)) return;
  openMaterialSources("shards:" + id);
}

function openGirl(id) {
  if (!requireGame()) return;
  const g = GIRLS_BY_ID.get(id);
  if (!g) return;
  const own = SAVE.girls[id];
  if (!(own?.star > 0) && typeof openCodex === "function") return openCodex(id);
  if (own?.star && typeof openWorkshop === "function" && workshopRules()) return openWorkshop(id);
  const s = finalStats(id);
  const el = ELEM[g.elem], rar = RARITY[g.rarity];
  const shards = own?.shards || 0;
  const rageSkill = typeof growthSkill === "function" ? growthSkill(id) : g.skills.ultimate || g.skills[`${id}-skill-2`] || g.skills.skill;
  const decomposableShards = recyclableShards(g, own);
  const salvageNote = cultivationRules()?.shards ? `回收 ${decomposableShards / cultivationRules().shards.per_ore[g.rarity]} 枚星锻矿` : "获得同等数量共鸣尘";

  /* 图鉴中尚未获得：只展示基础信息与获取途径 */
  if (!own || own.star <= 0) {
    showModal(`
      <div class="gc-head">
        <img src="${g.img}" alt="" class="gc-lock-img">
        <div class="gc-info">
          <div class="gc-name">${g.name}
            <i class="gc-tag" style="color:${rar.color}">${rar.name}</i>
            <i class="gc-tag" style="color:${el.color}">${el.name}系</i></div>
          <div class="gc-desc">${g.desc}</div>
          <div class="mat-line">尚未获得 · 同卡碎片 ${shards}/${rar.shardToUnlock}<span>来源：${esc(cardSourceDescription(g))}</span></div>
        </div>
      </div>
      <div class="gc-body">
        <div class="gc-stats">
          <span>生命 <b>${s.hp}</b></span><span>物攻 <b>${s.atk}</b></span><span>特攻 <b>${s.spAtk ?? s.atk}</b></span>
          <span>物防 <b>${s.def}</b></span><span>特防 <b>${s.spDef ?? s.def}</b></span><span>速度 <b>${s.spd}</b></span>
        </div>
        <div class="gc-skills">
          <div>普攻 · ${g.skills.normal.name}：${g.skills.normal.desc}</div>
          <div>怒气 · ${esc(rageSkill.name)}：${esc(rageSkill.desc)}</div>
        </div>
      </div>
      ${collectionMarkup(id)}
      ${typeof atelierMilestones === "function" ? atelierMilestones(id) : ""}
      <div class="modal-btns">
        <button class="gbtn gbtn-sm" onclick="closeModal()"><span>关闭</span></button>
        <button class="gbtn gbtn-sm" onclick="openCardSource('${id}')"><span>前往获取途径</span></button>
        ${SAVE.progression ? `<button type="button" class="gbtn gbtn-sm gbtn-primary" onclick="unlockShardGirl('${id}')" ${shards >= rar.shardToUnlock ? "" : "disabled"}><span>合成召唤 · ${rar.shardToUnlock} 枚同卡碎片</span></button>` : ""}
      </div>`);
    if (decomposableShards > 0) {
      document.querySelector("#modal-box .mb-scroll")?.insertAdjacentHTML("beforeend", `
        <div class="modal-btns">
          <button class="gbtn gbtn-sm gbtn-gold" onclick="confirmShardDecompose('${id}',${decomposableShards})">
            <span>分解多余碎片 ×${decomposableShards}</span><span class="sub">${salvageNote}</span>
          </button>
        </div>`);
    }
    return;
  }

  const inSquad = SAVE.squad.includes(id);
  const matKey = MAT_BY_RARITY[g.rarity];
  showModal(`
    <div class="gc-head" data-cultivation-card="${id}">
      <img src="${g.img}" alt="">
      <div class="gc-info">
        <div class="gc-name">${g.name}
          <i class="gc-tag" style="color:${rar.color}">${rar.name}</i>
          <i class="gc-tag" style="color:${el.color}">${el.name}系</i></div>
        <div class="gc-desc">${g.desc}</div>
        <div class="gc-lv">Lv${own.level} · ${own.star}星 · 碎片 ${own.shards}</div>
        <div class="mat-line">获取来源：${esc(cardSourceDescription(g))}</div>
        <div class="mat-line"><span>${g.rarity}共鸣尘 ${SAVE.mats["shard_dust_" + g.rarity.toLowerCase()] || 0} · 旧通用共鸣尘 ${SAVE.mats.shard_dust || 0}</span></div>
      </div>
    </div>
    <div class="gc-body">
      <div class="gc-stats">
        <span>生命 <b>${s.hp}</b></span><span>物攻 <b>${s.atk}</b></span><span>特攻 <b>${s.spAtk ?? s.atk}</b></span>
        <span>物防 <b>${s.def}</b></span><span>特防 <b>${s.spDef ?? s.def}</b></span><span>速度 <b>${s.spd}</b></span>
        <span>暴击 <b>${s.cr}%</b></span><span>爆伤 <b>${s.cd}%</b></span>
        <span>命中 <b>${s.ehr}</b></span><span>抵抗 <b>${s.res}</b></span>
      </div>
      <div class="gc-skills">
        <div>普攻 · ${g.skills.normal.name}：${g.skills.normal.desc}</div>
        <div>怒气 · ${esc(rageSkill.name)}：${esc(rageSkill.desc)}</div>
      </div>
    </div>
    ${starTrainingMarkup(id)}
    ${cultivationPanel(id)}
    ${collectionMarkup(id)}
    ${gemSocketMarkup(id, own, matKey)}
    ${sigilEquipmentMarkup(id, own)}
    ${roleAwakeningMarkup(id, own)}
    <div class="modal-btns">
      <button class="gbtn gbtn-sm" onclick="levelUp('${id}')" ${own.level >= cardLevelLimit() ? "disabled" : ""}>
        <span>经验培养</span><span class="sub">${Store.profile?.training?.experience ? "选择材料 · 一键升级" : "副本或固定经验训练"}</span></button>
    </div>
    ${decomposableShards > 0 ? `<div class="modal-btns">
      <button class="gbtn gbtn-sm gbtn-gold" onclick="confirmShardDecompose('${id}',${decomposableShards})">
        <span>分解多余碎片 ×${decomposableShards}</span><span class="sub">${salvageNote}</span>
      </button>
    </div>` : ""}
    <div class="modal-btns">
      <button class="gbtn gbtn-sm" onclick="closeModal()"><span>关闭</span></button>
      <button class="gbtn gbtn-sm gbtn-primary" onclick="toggleSquad('${id}');closeModal()"><span>${inSquad ? "移出队伍" : "加入队伍"}</span></button>
    </div>`);
}
async function levelUp(id) {
  if (!requireGame()) return;
  if (Store.profile?.training?.experience && typeof upgradeWorkshopSheet === "function" && SAVE.girls[id]?.star) openWorkshop(id,"upgrade");
  else if (typeof openGrowthGirl === "function") openGrowthGirl(id);
  else { closeModal(); nav("page-growth"); }
}
async function starUp(id) {
  if (window.HarborAccess?.feature("overview") === false) return;
  if (!requireGame()) return;
  const epoch = Store.sessionEpoch, own = SAVE.girls[id];
  if (!own?.star || own.star >= growthStarMax()) return;
  if (cultivationRules()?.shards && !growthStarStep(GIRLS_BY_ID.get(id), own)?.ready) return;
  if (!await Store.mutate("star", { girl_id: id }) || epoch !== Store.sessionEpoch || !Store.ready()) return;
  refreshCultivationViews(id);
  toast(`已升至 ${SAVE.girls[id].star} 星`);
}

/* ---------- 通用小组件 ---------- */
/* 星级：三颗星按点亮数量渲染，尺寸由 --sz 控制 */
function starsHTML(n, size) {
  const one = on => `<span class="ui-art${on ? " on" : ""}" data-art="${on ? "star" : "star-empty"}" aria-hidden="true"></span>`;
  return `<span class="star-row" style="--sz:${size || 12}px">` +
    [0, 1, 2].map(i => one(i < n)).join("") + `</span>`;
}
const LOCK_ART = `<span class="ui-art" data-art="lock" aria-hidden="true"></span>`;

/* ---------- 副本页：章节 / 关卡节点 / 详情 ---------- */
let stageView = { ch: 0, sel: null };

const stageStars = id => SAVE.cleared?.[id] ? Math.max(0, Math.min(3, Number(SAVE.stars?.[id]) || 0)) : 0;
const stageLocked = s => !!(s.unlockStage && !SAVE.cleared[s.unlockStage]);

function pickChapter(i) { if (!requireGame()) return; stageView.ch = i; stageView.sel = null; renderStage(); }
function pickStage(id) { if (!requireGame()) return; stageView.sel = id; renderStage(); }

let stageRestTimer = null;
function gameRestSeconds() {
  const until = Math.max(SAVE?.activity?.rest_until || 0, Store.runRestUntil || 0);
  return Math.max(0, Math.ceil((until - Store.serverNow()) / 1000));
}
function updateStageRunLimits() {
  if (typeof updateGrowthRest === "function") updateGrowthRest(true);
  clearTimeout(stageRestTimer);
  if (!Store.ready() || document.body.dataset.page !== "page-stage") return;
  const seconds = gameRestSeconds();
  const stage = STAGES.find(s => s.id === stageView.sel);
  const button = document.getElementById("stage-start");
  if (button && stage) button.disabled = stageLocked(stage) || seconds > 0 || SAVE.stamina < stage.cost || !!stageSquadHold(button.closest('.stage-launch'));
  const note = document.getElementById("stage-rest-note");
  if (note && stage) note.textContent = stageLocked(stage) ? `需先通关「${STAGES.find(s => s.id === stage.unlockStage)?.name || stage.unlockStage}」` : seconds ? `休整中，${seconds} 秒后可挑战` : SAVE.stamina < stage.cost ? '体力不足' : stageSquadHold(button?.closest('.stage-launch'));
  if (typeof voyageUpdateRunButton === "function") voyageUpdateRunButton(seconds);
  if (seconds) stageRestTimer = setTimeout(updateStageRunLimits, 1000);
}

function stageItemReward(id, quantity, source, fallback, options = {}) {
  if (typeof itemToken === "function") return `<span class="mat" ${source ? `data-${source}-drop="${esc(id)}"` : ""}>${itemToken(id,quantity,{name:fallback,...options})}</span>`;
  const guide = Store.profile?.items, item = guide?.items?.[id], grade = guide?.qualities?.[item?.quality];
  const paint = /^#[0-9a-f]{6}$/i.test(grade?.color || "") ? grade.color : "#818c98";
  return `<span class="mat" ${source ? `data-${source}-drop="${esc(id)}"` : ""} ${grade ? `data-reward-quality="${esc(item.quality)}" title="${esc(grade.name)}"` : ""}><i aria-hidden="true" style="--c:${paint}"></i>${esc(item?.name || fallback || id)} ×${esc(quantity)}</span>`;
}

function stageQuotaReward(point) {
  const legacy = Store.profile?.stage_rewards?.[point.id];
  const low = point.win_quota ?? legacy?.quota_min, high = point.win_quota ?? legacy?.quota_max;
  if (!(high > 0) || !(low >= 0)) return '';
  const amount = low === high ? `${high / SITE.quotaPerE} E` : `${low / SITE.quotaPerE}–${high / SITE.quotaPerE} E`;
  const detail = low === high ? '结算时存入站点余额，可用于站点消费或兑换游戏代币。' : '一星通关的站点余额范围，二星加成 10%，三星加成 20%。';
  return stageItemReward('site',amount,'','站点额度',{detail});
}

const stageCurrencyUse = {gold:'用于伙伴培养、装备强化和金币召唤。',token:'用于商店兑换和伙伴培养。'};

function stageVictoryRewards(point) {
  const reward = (id, count, options = {}, source = '') => stageItemReward(id,count,source,options.name,options);
  const items = [stageQuotaReward(point)];
  if (point.prize?.length) {
    for (const {item,amount} of point.prize) items.push(reward(item,amount,{detail:stageCurrencyUse[item]}));
  } else {
    const range = values => values?.[0] === values?.[1] ? values?.[0] : values?.join('–');
    for (const [item,values] of [['token',point.tokenRange],['gold',point.gold?.map(value=>value*GAME_GOLD_UNIT)],[point.matKey,point.mat]]) {
      if (item && values?.[1] > 0) items.push(reward(item,range(values),{detail:stageCurrencyUse[item]}));
    }
    const profile = Store.profile || {}, kind = point.relicTier >= 2 ? 'nightmare' : point.relicTier === 1 ? 'rift' : point.hasBoss ? 'campaign_boss' : 'campaign';
    if (cultivationRules()) {
      items.push(reward('forge_ore',1 + Math.floor(point.cost / 6)));
      if (point.hasBoss) items.push(reward('weapon_core',1),reward('training_manual',1));
    }
    for (const [source,drops] of [['gear',profile.equipment?.drops?.[kind]],['experience',profile.training?.experience?.drops?.[kind]],['mastery',profile.training?.drops?.[kind]]]) {
      for (const [item,count] of Object.entries(drops || {})) items.push(reward(item,count,{},source));
    }
    if (profile.carry?.drops?.[kind]) items.push(reward('route_badge',profile.carry.drops[kind],{},'mastery'));
    if (cultivationRules()?.artifacts && (point.relicTier || point.hasBoss)) items.push(reward(point.relicTier ? 'chip_ticket' : 'gem_ticket',1));
    const family = SIGIL_FAMILIES[point.lootFamily];
    if (family && point.relicTier && (SAVE.daily.relic_runs || 0) < (profile.run_rules?.relic_daily_limit ?? 30)) {
      items.push(reward(`essence_${point.lootFamily}`,range(point.essence),{name:family.mat}),reward(`sigil_${point.lootFamily}`,'概率',{name:family.name,detail:family.effect}));
    }
  }
  for (const {item,amount} of point.card_shard_drops || []) items.push(reward(item,amount));
  if (point.exp > 0) items.push(reward('battle_xp',point.exp,{name:'出战伙伴经验',shape:'field_notes',detail:'通关时直接计入出战伙伴，用于提升伙伴等级。'}));
  return items.join('');
}

function stageBriefHTML({title, subtitle, badge = '', info = '', launch, rewards, rewardTitle = '通关奖励', note = '', tools = '', attributes}) {
  return `<h3>${esc(title)}</h3><article class="voy-detail stage-brief" ${attributes}>
    <header><strong>${esc(title)}</strong><b>${esc(subtitle)}</b>${badge}</header>
    ${info}${launch}
    <div class="sea-clear"><h4>${esc(rewardTitle)}</h4>${stageRewardRail(rewards,rewardTitle)}${note}</div>
    ${tools}</article>`;
}

function stagePreparationHTML(mode, title, back) {
  delete modeSquadUI.selection[mode];
  return expeditionHeader(`${title} · 出战布阵`,back) + modeSquadPanel(mode);
}

function stageRewardRail(contents, label) {
  return `<div class="stage-reward-rail" role="group" tabindex="0" aria-label="${esc(label)}，可左右滑动">${contents}</div>`;
}

function bindStageRail(rail) {
  let drag, suppressUntil = 0;
  rail.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' && event.button === 0) drag = {id:event.pointerId, x:event.clientX, left:rail.scrollLeft};
  });
  rail.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const delta = event.clientX - drag.x;
    if (!drag.moved && Math.abs(delta) < 6) return;
    if (!drag.moved) { drag.moved = true; rail.setPointerCapture(event.pointerId); rail.classList.add('is-dragging'); }
    rail.scrollLeft = drag.left - delta;
    event.preventDefault();
  });
  const finish = () => { if (drag?.moved) suppressUntil = Date.now() + 350; drag = null; rail.classList.remove('is-dragging'); };
  for (const event of ['pointerup','pointercancel','lostpointercapture']) rail.addEventListener(event,finish);
  rail.addEventListener('pointerleave', () => { if (!drag?.moved) drag = null; });
  rail.addEventListener('click', event => { if (Date.now() < suppressUntil) { event.preventDefault(); event.stopPropagation(); } },true);
  rail.addEventListener('keydown', event => {
    if (event.target === rail && ['ArrowLeft','ArrowRight'].includes(event.key)) {
      event.preventDefault(); rail.scrollLeft += rail.clientWidth * (event.key === 'ArrowLeft' ? -.8 : .8);
    }
  });
}

// Navigation for dungeons, stage dialogs and deployment.
function expeditionBalance(value) {
  return value >= 10000000 ? formatCurrency(value) : String(value || 0);
}

function expeditionHeader(title, back, subtitle = '', controls = '') {
  const balance = (id, name, amount, page) => `<button type="button" class="sea-funds" title="${name} · 前往${page === 'page-captain' ? '补给' : '商店'}" onclick="closeModal();nav('${page}')"><i class="sea-icon si-${id}"></i><b data-sea-balance="${id === 'coin' ? 'gold' : 'token'}">${esc(expeditionBalance(amount))}</b><span>＋</span></button>`;
  return `<div class="sea-hud">
    <button type="button" class="sea-back" aria-label="返回上一级" ${back}></button>
    <strong>${esc(title)}</strong>${subtitle ? `<span class="sea-sub">✦　${esc(subtitle)}</span>` : ''}
    ${controls}<div class="sea-balances">${balance('coin','金币',SAVE.gold,'page-captain')}${balance('gem','代币',SAVE.token,'page-shop')}</div>
    <button type="button" class="sea-home" aria-label="返回星霜港" onclick="closeModal();nav('page-home')"></button></div>`;
}

let stageSkipPreference = {epoch:-1, skip:true};
function stageLaunchHTML(point, voyage, sweep) {
  if (stageSkipPreference.epoch !== Store.sessionEpoch) stageSkipPreference = {epoch:Store.sessionEpoch, skip:true};
  return `<div class="stage-launch${sweep ? ' has-sweep' : ''}">${sweep?.toggle || ''}<button type="button" class="gbtn gbtn-primary" ${voyage ? `data-voy-start="${esc(point.id)}"` : 'id="stage-start"'}><span>挑战</span><small>${voyage ? `<i class="sea-icon si-bolt" aria-hidden="true"></i>${point.cost}<span class="sr-only"> 体力</span>` : `${point.cost} 体力`}</small></button>${sweep?.panel || ''}
    <label class="stage-skip"><input type="checkbox" data-stage-skip ${stageSkipPreference.skip ? 'checked' : ''}>跳过布阵</label>
    <p class="voy-gate" ${voyage ? '' : 'id="stage-rest-note"'} role="status"></p><div data-stage-prep hidden></div></div>`;
}

function stageSquadHold(launch) {
  if ((typeof modeSquadUI !== 'undefined' && modeSquadUI.busy) || Store.pendingAction?.body?.action === 'mode_squad') return '正在确认编队，请稍候';
  return launch?.dataset.saveFailed ? '编队未保存，请重新调整或勾选跳过布阵' : '';
}

function bindStageChallenge(root, point, current, begin) {
  root.querySelectorAll('.stage-reward-rail').forEach(bindStageRail);
  const launch = root.querySelector('.stage-launch'), start = launch.querySelector('[data-voy-start], #stage-start'), skip = launch.querySelector('[data-stage-skip]'), prep = launch.querySelector('[data-stage-prep]');
  const epoch = Store.sessionEpoch;
  const canStart = button => {
    if (!button.isConnected || epoch !== Store.sessionEpoch || !Store.ready() || document.body.dataset.page !== 'page-stage' || !current()) return false;
    updateStageRunLimits();
    return button.isConnected && !button.disabled && !stageSquadHold(launch) && !Store.mutationBusy && !Store.activeRun;
  };
  const cancel = () => {
    const confirm = launch.querySelector('[data-stage-confirm]');
    if (confirm) {
      prep.replaceWith(start);
      confirm.replaceWith(prep);
    }
    launch.classList.remove('is-preparing');
    prep.hidden = true; prep.replaceChildren(); delete launch.dataset.saveFailed;
    updateStageRunLimits();
  };
  skip.onchange = () => {
    if (!skip.isConnected || epoch !== Store.sessionEpoch || !current()) return;
    stageSkipPreference.skip = skip.checked;
    cancel();
  };
  start.onclick = () => {
    if (!canStart(start)) return;
    if (skip.checked || window.HarborAccess?.pending()) return begin(point.id);
    if (typeof modeSquadPanel !== 'function') { toast('编队尚未就绪'); return; }
    prep.innerHTML = stagePreparationHTML('voyage',point.name,'data-stage-back') +
      `<button class="sea-cost" type="button" title="前往体力补给" onclick="closeModal();nav('page-captain')"><i class="sea-icon si-bolt"></i>${point.cost}<span>＋</span></button>`;
    prep.hidden = false;
    launch.classList.add('is-preparing');
    const confirm = start.cloneNode(true);
    confirm.dataset.stageConfirm = '';
    confirm.querySelector('span').textContent = '确认出战';
    confirm.onclick = () => {
      if (!canStart(confirm) || prep.hidden || !prep.querySelector('[data-mode-formation="voyage"]')) return;
      begin(point.id);
    };
    start.replaceWith(prep);
    launch.append(confirm);
    prep.querySelector('[data-stage-back]').onclick = () => { cancel(); start.focus(); };
    prep.querySelector('[data-mode-slot]')?.focus({preventScroll:true});
    if (!root.hasAttribute('data-voy-detail')) prep.scrollIntoView?.({block:'nearest'});
  };
}

function stageStarConditions(point) {
  return `<p class="stage-stars" aria-label="星级条件"><span>胜利</span><i> · </i><span>全员存活</span><i> · </i><span>${point.starRound} 回合内</span></p>`;
}

function renderStage() {
  if (!requireGame()) return;
  if (typeof renderVoyage === "function" && renderVoyage()) return;
  if (!CHAPTERS[stageView.ch]) stageView.ch = 0;
  const ch = CHAPTERS[stageView.ch];
  document.getElementById("node-track").classList.toggle("many-nodes", ch.stages.length > 3);
  if (!stageView.sel || !ch.stages.includes(stageView.sel))
    stageView.sel = ch.stages.find(id => !SAVE.cleared[id]) || ch.stages[ch.stages.length - 1];

  document.getElementById("chapter-bar").innerHTML = CHAPTERS.map((c, i) => {
    const done = c.stages.filter(id => SAVE.cleared[id]).length;
    return `<button class="ch-tab ${i === stageView.ch ? "on" : ""}" onclick="pickChapter(${i})">
      <span class="cn">${c.sub}</span>
      <span class="ct">${c.name}</span>
      <span class="cp">${done}/${c.stages.length}</span>
    </button>`;
  }).join("");

  document.getElementById("node-track").innerHTML = ch.stages.map((id, i) => {
    const s = STAGES.find(x => x.id === id);
    const locked = stageLocked(s);
    return `<button class="node ${locked ? "locked" : ""} ${id === stageView.sel ? "sel" : ""}"
      onclick="pickStage('${id}')">
      <img src="${s.img}" alt="">
      <span class="no">${i + 1}</span>
      ${locked ? `<span class="lock">${LOCK_ART}</span>` : ""}
      <div class="nm">${s.name}</div>
      <div class="st">${starsHTML(stageStars(id), 11)}</div>
    </button>`;
  }).join("");

  /* 章节概览卡：进度、星级、本章产出材料、关卡清单 */
  const doneN = ch.stages.filter(id => SAVE.cleared[id]).length;
  const starSum = ch.stages.reduce((a, id) => a + stageStars(id), 0);
  const matKeys = [...new Set(ch.stages.map(id => STAGES.find(x => x.id === id).matKey))];
  const stageRows = ch.stages.map((id, i) => {
    const st = STAGES.find(x => x.id === id);
    const lk = stageLocked(st);
    const sn = stageStars(id);
    return `<button class="cc-item ${id === stageView.sel ? "on" : ""} ${lk ? "locked" : ""}"
      onclick="pickStage('${id}')">
      <span class="ci-no">${i + 1}</span>
      <span class="ci-nm">${st.name}</span>
      <span class="ci-st">${lk ? "未解锁" : starsHTML(sn, 10)}</span>
    </button>`;
  }).join("");
  document.getElementById("chapter-card").innerHTML = `
    <img src="${STAGES.find(x => x.id === ch.stages[0]).img}" alt="">
    <div class="cc-in">
      <div class="cc-sub">${ch.sub}</div>
      <div class="cc-name">${ch.name}</div>
      <div class="cc-row">通关 <b>${doneN}/${ch.stages.length}</b>
        <span class="dot">·</span> 星级 <b>${starSum}/${ch.stages.length * 3}</b></div>
      <div class="cc-bar">${Array.from({ length: ch.stages.length * 3 }, (_, i) =>
        `<i class="${i < starSum ? "on" : ""}"></i>`).join("")}</div>
      <div class="cc-mat">${matKeys.map(k =>
        `<span><i style="--c:${MATS[k].color}"></i>${MATS[k].name}</span>`).join("")}</div>
      <div class="cc-list">${stageRows}</div>
      <div class="cc-note">${ch.note}</div>
    </div>`;

  const detail = document.getElementById('stage-detail'), point = STAGES.find(s => s.id === stageView.sel);
  detail.innerHTML = legacyStageDetailHTML(point);
  bindStageChallenge(detail,point,() => !document.body.dataset.voyage && stageView.sel === point.id,id => startBattle(id));
  updateStageRunLimits();
  UI.enhanceContainer(document.getElementById("page-stage"));
}

function legacyStageDetailHTML(point) {
  const best = stageStars(point.id);
  return `<article class="stage-brief"><header><strong>${esc(point.name)}</strong><span>${esc(point.type)} · Lv.${point.enemyLv}</span><span aria-label="最佳 ${best} 星">${starsHTML(best,12)}</span></header>
    ${stageLaunchHTML(point,false)}${stageStarConditions(point)}
    <h4>通关奖励</h4>${stageRewardRail(stageVictoryRewards(point),'通关奖励')}</article>`;
}

function renderModes() { Expedition.homePage(); }
async function copyGuildCode(code) {
  try { await navigator.clipboard.writeText(code); toast("邀请码已复制"); }
  catch { toast("邀请码：" + code); }
}

/* ---------- 背包页：材料 / 碎片 / 消耗品 ---------- */
function bagCultivationMarkup(includeStock = true) {
  const rules = cultivationRules();
  if (!rules) return "";
  if (!includeStock) return '';
  return `<section class="bag-cultivation"><h3>${includeStock ? "培养藏具" : "研读手记"}</h3>${includeStock ? `<div class="cultivation-stock">${Object.entries(CULTIVATION_ITEMS).map(([key, item]) => `<div ${typeof itemTipAttributes === "function" ? itemTipAttributes(key,`${item.use}\n${item.from}`) : ""}>${typeof itemToken === "function" ? itemToken(key,SAVE.mats[key] || 0) : `<small>${item.use}</small><b>${item.name} <strong>×${SAVE.mats[key] || 0}</strong></b><span>${item.from}</span>`}</div>`).join("")}</div>` : ""}
    <p class="bag-usage-note">培养材料可在「伙伴」中选择角色后使用。</p></section>`;
}

function showInventoryInfo(name, description, count) {
  showModal(`<h3>${esc(name)}</h3><p>持有数量：${esc(count ?? 0)}</p><p class="inventory-description">${esc(description || '可在伙伴页面查看装备与培养用途。')}</p><div class="modal-btns"><button class="gbtn" onclick="closeModal()">返回背包</button></div>`);
}

function showShardInventory(id) {
  const girl = GIRLS_BY_ID.get(id), own = SAVE.girls[id];
  if (girl && own) showInventoryInfo(`${girl.name}碎片`, `用于合成、升星与12星角色觉醒。解锁需要 ${RARITY[girl.rarity].shardToUnlock} 片，请在伙伴或图鉴中操作。`, own.shards || 0);
}

function renderBag() {
  if (!requireGame()) return;
  if (typeof renderWorkshopBag === "function" && renderWorkshopBag()) return;
  const body = document.getElementById("bag-body");
  const mats = Object.keys(MATS).map(k => `
    <div class="mat-cell" ${typeof itemTipAttributes === "function" ? itemTipAttributes(k) : ""}>
      ${typeof itemIcon === "function" ? itemIcon(k) : `<i class="ic" style="--c:${MATS[k].color}"></i>`}
      <div class="mn">${MATS[k].name}</div>
      <div class="mv">${SAVE.mats[k] || 0}</div>
      <div class="mf">${MATS[k].from}</div>
      <div class="mu">${MATS[k].use}${cultivationRules() && Object.values(MAT_BY_RARITY).includes(k) ? "、角色潜能" : ""}</div>
    </div>`).join("");
  const gemInventory = SAVE.gem_inventory || {};
  const gems = Object.entries(GEMS).map(([id, gem]) => `
    <div class="gem-inventory-cell" style="--gem-color:${gem.color}">
      ${typeof itemIcon === "function" ? itemIcon(id) : '<span class="gem-orb">✦</span>'}<b>${gem.name}</b><strong>×${gemInventory[id] || 0}</strong><small>${gem.effect}</small>
    </div>`).join("");

  // 碎片：已拥有（含 0 碎片，方便看升星进度）或未解锁但在攒碎片
  const list = Object.keys(SAVE.girls).map(id => {
    const own = SAVE.girls[id];
    const g = GIRLS_BY_ID.get(id);
    return { g, own, n: own.shards || 0 };
  }).filter(x => x.n > 0 || x.own.level > 0 || x.own.star > 0)
    .sort((a, b) => b.n - a.n);

  body.innerHTML = `
    ${bagCultivationMarkup()}
    <div class="bag-top">
      <div class="bag-mats">${mats}</div>
      <div class="bag-side">
        <div class="side-row"><span>双倍卡</span><b>x${SAVE.multi}</b></div>
        <div class="side-row"><span>代币余额</span><b>${currencyAmount(SAVE.token)}</b></div>
        <button class="gbtn gbtn-sm gbtn-gold" onclick="openWarehouse()">
          <span>我的仓库</span><span class="sub">站点折扣卡在这里用</span>
        </button>
      </div>
    </div>
    <div class="sub-title">共鸣宝石 · ${Object.values(gemInventory).reduce((sum, count) => sum + count, 0)} 颗（副本胜利有 18% 概率掉落）</div>
    <div class="gem-inventory">${gems}</div>
    ${sigilInventoryMarkup()}
    <div class="sub-title">少女碎片 · ${list.length} 种</div>
    <div class="shard-grid">
      ${list.length ? list.map(({ g, own, n }) => {
        const need = RARITY[g.rarity].shardToUnlock;
        const unlocking = !own.star;
        return `<div class="shard-cell r-${g.rarity}" ${typeof itemTipAttributes === "function" ? itemTipAttributes("shard:"+g.id,`持有 ${n} · ${unlocking ? "解锁需 "+need : own.star+"星"}`) : ""} tabindex="0" onclick="showShardInventory('${g.id}')">
          <img src="${g.img}" alt="" loading="lazy">
          <span class="sn">${n}</span>
          <div class="sname">${g.name}</div>
          <div class="sneed">${unlocking ? "解锁需 " + need : own.star + "星"}</div>
        </div>`;
      }).join("") : `<div class="bag-empty">还没有碎片，副本与召唤都可以获得</div>`}
    </div>`;
  UI.enhanceContainer(body);
}

/* ---------- 代币商店与异步竞技场 ---------- */
let socialViewVersion = 0;
let socialData = null;
let socialFetchedAt = 0;
let socialFetchedEpoch = -1;
let arenaTab = "ladder";
let lastArenaResult = null;
let lastArenaEpoch = -1;
const SOCIAL_CACHE_TTL_MS = 30000;

async function fetchSocialData(force = false) {
  const epoch = Store.sessionEpoch;
  if (typeof Store.cachedGet === "function") {
    const data = await Store.cachedGet("social", SITE.ep.social, SOCIAL_CACHE_TTL_MS, force);
    if (epoch === Store.sessionEpoch) {
      socialData = data;
      socialFetchedAt = Date.now();
      socialFetchedEpoch = epoch;
    }
    return data;
  }
  const dayChanged = typeof Store.isDayChanged === "function" && Store.isDayChanged();
  if (!force && socialData && socialFetchedEpoch === epoch && !dayChanged && Date.now() - socialFetchedAt < SOCIAL_CACHE_TTL_MS) {
    return socialData;
  }
  const data = await Store.api(SITE.ep.social, "GET");
  if (epoch === Store.sessionEpoch) {
    socialData = data;
    socialFetchedAt = Date.now();
    socialFetchedEpoch = epoch;
  }
  return data;
}

async function loadSocial(page, render, force = false) {
  const version = ++socialViewVersion;
  const epoch = Store.sessionEpoch;
  const body = document.getElementById(page === "page-shop" ? "shop-body" : "arena-body");
  const dayChanged = typeof Store.isDayChanged === "function" && Store.isDayChanged();
  const socialWarm = !force && socialData && socialFetchedEpoch === epoch && !dayChanged && Date.now() - socialFetchedAt < SOCIAL_CACHE_TTL_MS;
  const profileWarm = !force && Store.ready() && Store.profile && Store.lastProfileSyncAt && !dayChanged && Date.now() - Store.lastProfileSyncAt < 30000;
  if (!socialWarm && !profileWarm) {
    body.innerHTML = '<p class="social-empty" role="status">正在读取商店与玩家档案…</p>';
  }
  try {
    const syncProfile = () => {
      if (!force && typeof Store.refreshIfStale === "function") return Store.refreshIfStale(30000);
      return Store.refresh();
    };
    const [profile, data] = await Promise.all([syncProfile(), fetchSocialData(force)]);
    if (!profile || version !== socialViewVersion || epoch !== Store.sessionEpoch || document.body.dataset.page !== page) return;
    socialData = data;
    renderTopbar();
    render();
  } catch (e) {
    if (version !== socialViewVersion || epoch !== Store.sessionEpoch || document.body.dataset.page !== page) return;
    body.innerHTML = `<div class="social-empty"><p>${esc(e.message)}</p><button class="gbtn gbtn-sm" onclick="nav('${page}')"><span>重新读取</span></button></div>`;
  }
}

function renderShop() {
  if (!requireGame()) return;
  return loadGameMarket();
}

let arenaQueue = null;
let arenaStake = 1;
let arenaPollTimer = null;
let arenaQueueVersion = 0;
let arenaViewEpoch = -1;
let arenaHistoryFilter = "all";
let arenaRoomFilter = "all";

function stopArenaPolling() {
  clearTimeout(arenaPollTimer);
  arenaPollTimer = null;
  arenaQueueVersion++;
}
function renderArena(force = false) {
  if (!requireGame()) return;
  stopArenaPolling();
  if (arenaViewEpoch !== Store.sessionEpoch) {
    arenaViewEpoch = Store.sessionEpoch;
    socialData = null;
    socialFetchedAt = 0;
    socialFetchedEpoch = -1;
    arenaQueue = null;
    arenaLobby = null;
    arenaHistoryFilter = arenaRoomFilter = "all";
    ladderData = null;
    if (typeof invalidateLadderCache === "function") invalidateLadderCache();
    ladderRecordFilter = "all";
  }
  syncArenaTabs();
  paintArenaSummary();
  if (arenaTab.startsWith("ladder")) {
    socialViewVersion++;
    return renderLadder(force);
  }
  return loadSocial("page-arena", paintArena, force);
}
function arenaSquadIds() { return SAVE.mode_squads?.arena || SAVE.squad || []; }
function arenaSquadPower() {
  const ids = arenaSquadIds();
  if (ids.join() === SAVE.squad.join()) return SAVE.power || 0;
  return ids.reduce((n, id) => n + (Number(SAVE.card_power?.[id]?.total) || 0), 0);
}
function arenaOwnSquad() {
  return arenaSquadIds().flatMap(id => SAVE.girls[id] ? [{ id, ...SAVE.girls[id] }] : []);
}
function paintArenaSummary() {
  const header = document.getElementById('arena-header');
  header.innerHTML = expeditionHeader('演武竞技场','onclick="navigateBackFromSubpage()"') +
    '<button class="duel-help" aria-label="竞技场规则" onclick="showArenaRules()">?</button>';
  if (arenaTab === 'rooms' || arenaTab === 'queue') header.insertAdjacentHTML('beforeend', arenaModeTabs());
  paintLadderSummary();
}
function openArenaFormation() {
  if (!requireGame() || ladderActionPending) return;
  const epoch = Store.sessionEpoch;
  showModal(`<div class="stage-launch is-preparing"><div data-stage-prep>
    ${stagePreparationHTML('arena','演武竞技场','onclick="closeModal()"')}
    <p class="duel-save-hint">仅保存至竞技场，确认后更新排名防守</p></div>
    <button type="button" class="sea-btn" data-stage-confirm>更新防守</button></div>`);
  document.querySelector('#modal-box [data-stage-confirm]').onclick = async () => {
    if (modeSquadUI.busy || Store.mutationBusy || epoch !== Store.sessionEpoch) return;
    if (!arenaSquadIds().length) return toast('请先上阵至少一名伙伴');
    closeModal();
    if (arenaTab !== 'ladder' || !ladderData) {
      arenaTab = 'ladder';
      if (!await renderArena()) return;
    }
    if (epoch !== Store.sessionEpoch || document.body.dataset.page !== 'page-arena' || arenaTab !== 'ladder') return;
    if (ladderData?.me) confirmLadderDefense();
    else if (ladderData) toast('免费报名即可保存当前编队为防守阵容');
  };
}

function pickArenaTab(tab) {
  if (!["ladder", "ladder-board", "ladder-rewards", "ladder-records", "queue", "rooms", "power", "history"].includes(tab)) return;
  arenaTab = tab;
  renderArena();
}
function arenaSquadHTML(squad) {
  return (squad || []).slice(0,6).map(own => {
    const girl = GIRLS_BY_ID.get((typeof own === 'string' ? own : own?.id));
    if (!girl) return '';
    const level = own.level ? 'Lv.' + own.level : '';
    const title = [girl.name, level, own.star ? own.star+'星' : ''].filter(Boolean).join(' · ');
    return `<span title="${esc(title)}"><img src="${esc(girl.img)}" alt="${esc(girl.name)}" loading="lazy"><small>${esc(level || girl.name)}</small></span>`;
  }).join("");
}
function arenaRoomLeader(room) {
  const entry = arenaBoard().find(player => player.user_id === room?.host_id);
  return GIRLS_BY_ID.get(entry?.squad?.[0]?.id);
}
function syncArenaTabs() {
  document.getElementById('page-arena').dataset.tab = arenaTab;
  const parent = { power:'ladder-board', 'ladder-records':'history', queue:'history', rooms:'history' }[arenaTab] || arenaTab;
  document.querySelectorAll(".duel-menu [data-arena-tab]").forEach(b => {
    b.classList.toggle("active", b.dataset.arenaTab === parent);
    b.setAttribute("aria-pressed", String(b.dataset.arenaTab === parent));
  });
}
function paintArena() {
  paintArenaSummary();
  syncArenaTabs();
  const body = document.getElementById("arena-body");
  if (arenaTab === "rooms") {
    body.innerHTML = '<p class="social-empty" role="status">正在读取自定义大厅…</p>';
    refreshArenaRooms();
    return;
  }
  if (arenaTab === "queue") {
    body.innerHTML = '<p class="social-empty" role="status">正在读取匹配状态…</p>';
    refreshArenaQueue();
    return;
  }
  if (arenaTab === "history") {
    paintArenaHistory();
    return;
  }
  paintArenaRanking();
}
function arenaBoard() {
  return (socialData?.power_board || []).filter(entry => Number.isSafeInteger(entry.user_id) && entry.user_id > 0);
}
function paintArenaRanking() {
  if (Store.ready() && arenaTab === 'power') paintArenaBoard(arenaBoard(), false);
}
function locateArenaRank() {
  const row = document.querySelector('#arena-body .arena-row.is-self');
  if (!row && arenaTab === 'ladder-board') return toast(ladderData?.me ? '天梯排行只展示前 50 名' : '尚未报名');
  if (!row) return toast(socialData?.power_rank ? `你的战力排名为 ${socialData.power_rank}，当前榜单只展示前 50 名` : '保存出战阵容后即可参与战力排行');
  row.focus({preventScroll:true});
  row.scrollIntoView?.({block:'center', behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
}

function setArenaHistoryFilter(filter) {
  if (!["all", "win", "loss", "draw"].includes(filter)) return;
  arenaHistoryFilter = filter;
  paintArenaHistory();
}
function paintArenaHistory() {
  if (!Store.ready() || arenaTab !== 'history') return;
  const history = SAVE.arena?.history || [];
  const filtered = history.filter(m => arenaHistoryFilter === 'all' || (arenaHistoryFilter === 'win' ? m.win : arenaHistoryFilter === 'draw' ? m.draw : !m.win && !m.draw));
  const total = history.reduce((sum, m) => sum + (Number(m.delta_quota) || 0), 0);
  const rows = filtered.map(m => {
    const id = /^[0-9a-f-]{36}$/i.test(m.id) ? m.id : '';
    return `<article class="arena-history"><strong>${m.win ? '胜利' : m.draw ? '平局' : '惜败'}</strong>
      <div>${esc(m.name)} · ${m.stake_e} E<small>${esc(ladderTime(m.played_at))} 北京时间</small></div>
      <b>${arenaDelta(m.delta_quota)}</b><button class="duel-btn" ${id ? '' : 'disabled'} onclick="replayArena('${id}')">看回放</button></article>`;
  });
  document.getElementById('arena-body').innerHTML = arenaRecords({ranked:false,
    filters:[['all','全部'],['win','胜利'],['loss','惜败'],['draw','平局']], current:arenaHistoryFilter, rows,
    hasRecords:history.length, summary:history.length ? `${history.filter(m => m.win).length} 胜 · 净变动 ${arenaDelta(total)}` : ''});
}
function previewOpponent(id) {
  if (!requireGame()) return;
  const entry = socialData?.power_board?.find(x => x.user_id === id);
  if (!entry || id === Store.authUserId) return;
  const power = arenaSquadPower();
  const compatible = power > 0 && Math.max(power, entry.power) * 5 <= Math.min(power, entry.power) * 6;
  showDuelDialog({
    kind: "duel-compare", title: "阵容对照", body: `${duelComparison({...entry, label:'对方最高战力编队', caption:'编队战力'}, currentArenaTeam('我的当前编队','编队战力'))}
      <p>${!power ? "先配置出战阵容，再来切磋吧。" : compatible ? "战力差在20%以内，实际匹配以入队阵容为准" : "战力差超过较低方的20%，实际匹配以入队阵容为准"}</p>
      <p class="duel-divider">仅查看阵容，需双方主动匹配或进房准备</p>`,
    back: "返回排行榜", action: "openArenaFormation()", label: "调整我的编队",
  });
}
function showArenaRules() {
  if (!requireGame()) return;
  if (arenaTab.startsWith("ladder")) { showLadderRules(); return; }
  showModal(`<h3>竞技场规则</h3><div class="arena-rules"><section><h4>01 · 选择对战方式</h4><p>随机匹配优先选择同金额、战力最接近的玩家；也可创建或加入公开房间，双方分别准备后开战。战力差不能超过较低方的 20%，等待不会放宽范围。</p></section><section><h4>02 · 出战阵容与次数</h4><p>随机匹配按入队时、房间按进入时保存阵容。两种模式合计每天最多 5 场，北京时间零点刷新。双方自动战斗，60 回合未分胜负判平局。</p></section><section><h4>03 · 余额与退出</h4><p>每场选择 1～5 E：胜利增加本场金额，失败扣除本场金额，平局退回预留余额。入队或确认房间准备时预留；创建和加入房间不扣款。</p><p>随机匹配等待最多 2 分钟，房间最多保留 5 分钟。开战前取消或超时会退款。离开页面不会立即取消排队或准备，仍可能开战。</p></section><section><h4>04 · 排行与统计</h4><p>战力榜按每位玩家已保存编队中的最高常驻战力排列，展示前 50 名及对应阵容。排名不代表胜负，也不发放排名奖励。最近 10 场可查看双方战斗统计。</p></section></div><div class="modal-btns"><button class="gbtn gbtn-sm" onclick="closeModal()"><span>知道了</span></button></div>`);
}
function arenaDelta(quota) {
  const value = Number(quota) || 0;
  return (value > 0 ? "+" : "") + (value / SITE.quotaPerE).toFixed(0) + " E";
}
function setArenaStake(value) {
  if (!Number.isInteger(value) || value < 1 || value > 5 || arenaQueue?.status === "waiting") return;
  arenaStake = value;
  paintArenaQueue();
}
function paintArenaQueue() {
  if (!arenaQueue || !SAVE || arenaTab !== "queue" || document.body.dataset.page !== "page-arena") return;
  if (arenaQueue.status === "room") {
    document.getElementById("arena-body").innerHTML = `<div class="social-empty"><p>你已加入自定义房间，请先完成或退出房间。</p><button class="gbtn gbtn-primary" onclick="pickArenaTab('rooms')"><span>返回我的房间</span></button></div>`;
    return;
  }
  const waiting = arenaQueue.status === "waiting";
  const available = arenaQueue.quota / SITE.quotaPerE;
  const match = arenaQueue.match;
  const remaining = Math.max(0,5 - (SAVE.daily.arenaPlayed || 0));
  const limit = remaining === 0;
  const blocked = !socialData?.arena_enabled || !arenaSquadIds().length || limit || available < arenaStake;
  const seconds = Math.min(120, Math.max(0, Math.ceil((arenaQueue.expire_at - Store.serverNow()) / 1000)));
  const leader = !waiting && GIRLS_BY_ID.get(arenaSquadIds()[0]);
  document.getElementById("arena-body").innerHTML = `<div class="arena-duel-banner"><div class="arena-duel-team">${leader ? `<img src="${leader.img}" alt="${leader.name}">` : '<span class="arena-emblem" aria-hidden="true">✦</span>'}<div><p class="social-kicker">${waiting ? "本场阵容已锁定" : "我的出战编队"}</p><h3>${esc(SITE_ACCOUNT?.name || "星霜旅人")}</h3><p>战力 <b>${(waiting ? arenaQueue.power : arenaSquadPower()).toLocaleString()}</b></p><span>${waiting ? "以入队时保存的阵容出战" : `${arenaSquadIds().length} 位少女 · 准备交锋`}</span></div></div><span class="arena-versus" aria-hidden="true">VS</span><div class="arena-duel-target"><span class="arena-target-emblem" aria-hidden="true">◇</span><b>${waiting ? "寻找势均力敌的对手" : "下一位对手，静待相逢"}</b><span>同金额 · 战力差 ≤ 20%</span></div></div><div class="arena-queue">
    <div class="arena-queue-head"><div><p class="social-kicker">双方自愿 · 同金额匹配 · 今日剩余 ${remaining} / 5</p><h3>${waiting ? "正在等待对手" : "选择本场匹配金额"}</h3></div><div class="arena-available"><span>可用站点余额</span><b>${available.toFixed(4)} E</b></div></div>
    ${waiting ? `<div class="arena-wait" role="status"><strong>已预留 ${arenaQueue.stake_e} E</strong><p>${seconds > 0 ? `最多再等待 ${seconds} 秒` : "正在确认超时退款…"} · 使用入队时保存的阵容</p><p>入队战力 <b>${arenaQueue.power.toLocaleString()}</b> · 对手范围 <b>${arenaQueue.min_power.toLocaleString()}～${arenaQueue.max_power.toLocaleString()}</b></p><p>匹配成功后立即结算。取消需在匹配成功前生效。</p><button class="gbtn gbtn-primary" onclick="cancelArenaQueue()"><span>取消匹配并退款</span></button></div>` : `
    <div class="arena-stakes" role="group" aria-label="本场匹配金额">${[1,2,3,4,5].map(n => `<button type="button" aria-pressed="${arenaStake === n}" class="${arenaStake === n ? "selected" : ""}" onclick="setArenaStake(${n})"><b>${n}</b><span>E</span></button>`).join("")}</div>
    <div class="arena-terms"><p>本场获胜 <b>+${arenaStake} E</b> · 失败 <b>−${arenaStake} E</b> · 平局 <b>0 E</b></p><p>入队先预留 ${arenaStake} E；取消或 2 分钟未匹配成功，全额退回。预留金额暂不能用于站点消费。</p><p>离开页面不会立即退队，剩余等待时间内仍可匹配；不想继续请先取消。</p></div>
    ${arenaQueue.status === "cancelled" || arenaQueue.status === "expired" ? `<p class="arena-refunded" role="status">${arenaQueue.status === "expired" ? "匹配已超时" : "已取消匹配"}，${arenaQueue.stake_e} E 已退回站点余额。</p>` : ""}
    ${match ? `<div class="arena-last"><span>上场${match.win ? "胜利" : match.draw ? "平局" : "惜败"} · ${arenaDelta(match.delta_quota)}</span><button type="button" class="social-refresh" onclick="replayArena('${esc(match.id)}')">战斗回放</button></div>` : ""}
    <button class="gbtn gbtn-primary arena-join" ${blocked ? "disabled" : ""} onclick="confirmArenaQueue()"><span>${!socialData?.arena_enabled ? "匹配暂未开放" : limit ? "今日匹配次数已用完" : !arenaSquadIds().length ? "请先编队" : available < arenaStake ? "可用余额不足" : `加入 ${arenaStake} E 匹配`}</span></button>`}
    <p class="social-note">仅从同金额且尚未过期的队列中配对，不会攻击未排队的玩家。使用服务器保存的阵容自动对战，60 回合未分胜负为平局；站点余额结算不受关闭页面影响。</p>
  </div>`;
}
async function refreshArenaQueue() {
  const epoch = Store.sessionEpoch;
  const version = ++arenaQueueVersion;
  clearTimeout(arenaPollTimer);
  const current = () => epoch === Store.sessionEpoch && version === arenaQueueVersion && Store.ready();
  try {
    const data = await Store.api(SITE.ep.arenaQueue, "GET");
    if (!current()) return;
    const wasWaiting = arenaQueue?.status === "waiting";
    arenaQueue = data;
    if (SITE_ACCOUNT) SITE_ACCOUNT.quota = data.quota;
    renderTopbar();
    if (wasWaiting && data.status !== "waiting") {
      await Store.refresh();
      if (!current()) return;
      paintArenaSummary(); renderTopbar();
    }
    paintArenaQueue();
    if (data.status === "waiting" && document.body.dataset.page === "page-arena" && arenaTab === "queue" && !document.hidden) {
      arenaPollTimer = setTimeout(refreshArenaQueue, 4000);
    }
  } catch (e) {
    if (!current() || document.body.dataset.page !== "page-arena" || arenaTab !== "queue") return;
    document.getElementById("arena-body").innerHTML = `<div class="social-empty"><p>${esc(e.message)}</p><p>匹配状态保存在服务器，重新读取不会再次扣款。</p><button class="gbtn gbtn-sm" onclick="refreshArenaQueue()"><span>重新读取匹配</span></button></div>`;
  }
}
function confirmArenaQueue() {
  if (!requireGame() || arenaQueue?.status === "waiting") return;
  showDuelDialog({
    kind: "duel-match", title: "确认加入匹配", body: `${duelStakeTerms(arenaStake)}
      <ul><li>入队预留余额并锁定阵容</li><li>仅匹配同金额，战力差不超过较低方的20%</li><li>最多等待2分钟，取消或超时退回</li></ul>
      <p class="duel-notice">离开页面仍可能匹配</p>`,
    action: `joinArenaQueue(${arenaStake})`, label: "确认入队",
  });
}
async function joinArenaQueue(stake) {
  if (!requireGame() || !Number.isInteger(stake) || stake < 1 || stake > 5) return;
  stopArenaPolling();
  const result = await Store.mutate("arena_join", { stake_e: stake });
  if (!result) return;
  closeModal();
  await refreshArenaQueue();
  paintArenaSummary();
  if (arenaQueue?.match) showArenaResult(arenaQueue.match);
}
async function cancelArenaQueue() {
  if (!requireGame() || arenaQueue?.status !== "waiting") return;
  const id = arenaQueue.id;
  stopArenaPolling();
  const result = await Store.mutate("arena_cancel", { queue_id: id });
  if (!result) return;
  await refreshArenaQueue();
  if (arenaQueue?.match) showArenaResult(arenaQueue.match);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopArenaPolling();
  else if (Store.ready() && document.body.dataset.page === "page-arena" && arenaTab.startsWith("ladder")) renderArena();
  else if (Store.ready() && document.body.dataset.page === "page-arena" && arenaTab === "queue" && (!arenaQueue || arenaQueue.status === "waiting")) refreshArenaQueue();
  else if (Store.ready() && document.body.dataset.page === "page-arena" && arenaTab === "rooms") refreshArenaRooms();
});

let arenaLobby = null;
let roomStake = 1;
function setArenaRoomFilter(filter) {
  if (!["all", "compatible"].includes(filter)) return;
  arenaRoomFilter = filter;
  paintArenaRooms();
}
function arenaRoomCompatible(room) {
  const power = arenaSquadPower();
  return power > 0 && Math.max(power, room.host_power) * 5 <= Math.min(power, room.host_power) * 6;
}
function arenaRoomCards(blocked) {
  const rooms = arenaLobby.rooms.filter(room => arenaRoomFilter !== "compatible" || arenaRoomCompatible(room));
  return rooms.map(room => {
    const compatible = arenaRoomCompatible(room);
    const leader = arenaRoomLeader(room);
    const roomID = /^[0-9a-f-]{36}$/i.test(room.id) ? room.id : "";
    return `<article class="room-row arena-opponent-card ${compatible ? "is-compatible" : ""}"><div class="arena-opponent-top"><span class="arena-room-badge">${compatible ? "战力相近" : "战力超出范围"}</span><span>1 / 2 人</span></div><div class="arena-opponent-portrait">${leader ? `<img src="${leader.img}" alt="${leader.name}" loading="lazy">` : '<span class="arena-emblem" aria-hidden="true">✦</span>'}</div><h4>${esc(room.host_name)} 的房间</h4><p>入场战力 <b>${room.host_power.toLocaleString()}</b></p><strong class="arena-room-stake">${room.stake_e} <small>E / 场</small></strong><p class="arena-room-note">双方准备后开战 · 加入不扣款</p><button class="gbtn gbtn-sm" ${blocked || !compatible || !roomID ? "disabled" : ""} onclick="confirmJoinRoom('${roomID}')"><span>${!compatible ? "战力差超过20%" : "进入房间"}</span></button></article>`;
  }).join("") || `<div class="social-empty"><span class="arena-empty-emblem" aria-hidden="true">◇</span><p>${arenaRoomFilter === "compatible" && arenaLobby.rooms.length ? "暂时没有战力相近的房间，可创建自己的房间等待对手。" : "暂时没有可加入的房间，创建一个等大家来吧。"}</p></div>`;
}
function previewRoomTeams() {
  const room = arenaLobby?.room;
  if (!requireGame() || room?.status !== 'open' || !room.guest_id || !room.host_squad?.length || !room.guest_squad?.length) return;
  const host = {name:room.host_name, power:room.host_power, squad:room.host_squad, label:'房主战力'};
  const guest = {name:room.guest_name, power:room.guest_power, squad:room.guest_squad, label:'挑战者战力'};
  const mine = room.host_id === Store.authUserId;
  previewDuelTeams({title:'房间阵容对照', opponent:mine ? guest : host, player:mine ? host : guest,
    note:'以双方进入房间时的阵容出战，双方准备后自动开战。', back:'返回房间'});
}
function setRoomStake(value) {
  if (!Number.isInteger(value) || value < 1 || value > 5) return;
  roomStake = value;
  paintArenaRooms();
}
function paintArenaRooms() {
  if (!arenaLobby || arenaTab !== "rooms" || document.body.dataset.page !== "page-arena") return;
  const own = arenaLobby.room;
  const active = own?.status === "open";
  const body = document.getElementById("arena-body");
  const remaining = Math.max(0, 5 - (SAVE.daily.arenaPlayed || 0));
  const signature = JSON.stringify([arenaLobby, roomStake, remaining, socialData?.arena_enabled, arenaRoomFilter, arenaSquadPower(), arenaSquadIds()]);
  if (body.querySelector(".room-lobby") && body.dataset.roomSignature === signature) {
    const timer = body.querySelector("[data-room-time]");
    if (timer) timer.textContent = Math.max(0, Math.ceil((own.expire_at - Store.serverNow()) / 1000));
    return;
  }
  body.dataset.roomSignature = signature;
  const blocked = !socialData?.arena_enabled || remaining === 0 || arenaLobby.queued || !arenaSquadIds().length;
  let content;
  if (active) {
    const host = own.host_id === Store.authUserId;
    const ready = host ? own.host_ready : own.guest_ready;
    const members = [[own.host_name, own.host_power, own.host_ready, "房主"], [own.guest_name || "等待玩家加入", own.guest_power, own.guest_ready, "挑战者"]];
    content = `<div class="room-current"><div class="arena-queue-head"><div><p class="social-kicker">我的房间 · ${own.stake_e} E 对战</p><h3>双方准备后自动开战</h3></div>
      ${own.guest_id && own.host_squad?.length && own.guest_squad?.length ? '<button type="button" class="social-refresh" onclick="previewRoomTeams()">阵容对照</button>' : ''}
      <span><b data-room-time>${Math.max(0, Math.ceil((own.expire_at - Store.serverNow()) / 1000))}</b> 秒后关闭</span></div><div class="room-members">${members.map(m => `<article><span>${m[3]}</span><h4>${esc(m[0])}</h4><p>战力 ${m[1] ? m[1].toLocaleString() : "—"}</p><strong>${m[2] ? `已准备 · 已预留 ${own.stake_e} E` : "未准备 · 未扣款"}</strong></article>`).join("")}</div><p>阵容按进入房间时锁定。胜利 +${own.stake_e} E，失败 −${own.stake_e} E。任一方在开战前退出，房间关闭，已预留金额全额退回。</p><div class="modal-btns"><button class="gbtn" onclick="roomAction('room_leave','${esc(own.id)}')"><span>退出房间</span><span class="sub">开战前退出退款</span></button><button class="gbtn gbtn-primary" ${ready || !own.guest_id ? "disabled" : ""} onclick="confirmRoomReady()"><span>${ready ? "已准备，等待对方" : !own.guest_id ? "等待第二位玩家" : "准备对战"}</span><span class="sub">${ready ? `已预留 ${own.stake_e} E` : `确认后预留 ${own.stake_e} E`}</span></button></div></div>`;
  } else {
    content = `${own?.status === "cancelled" || own?.status === "expired" ? '<p class="arena-refunded">房间已关闭，双方已预留的金额均已退回。</p>' : ""}${own?.match ? `<div class="arena-last"><span>上场对战 ${arenaDelta(own.match.delta_quota)}</span><button class="social-refresh" onclick="replayArena('${esc(own.match.id)}')">战斗回放</button></div>` : ""}<div class="room-create"><h3>创建公开房间</h3><div class="arena-stakes" role="group" aria-label="房间对战金额">${[1,2,3,4,5].map(n => `<button type="button" aria-pressed="${roomStake === n}" class="${roomStake === n ? "selected" : ""}" onclick="setRoomStake(${n})"><b>${n}</b><span>E</span></button>`).join("")}</div><button class="gbtn gbtn-primary" ${blocked ? "disabled" : ""} onclick="createArenaRoom()"><span>${arenaLobby.queued ? "请先取消随机匹配" : !socialData?.arena_enabled ? "对战暂未开放" : !remaining ? "今日对战次数已用完" : !arenaSquadIds().length ? "请先编队" : "创建 " + roomStake + " E 房间"}</span><span class="sub">创建和加入均不扣款</span></button></div><div class="arena-list-head"><h3>寻找对手 <small>· ${arenaLobby.rooms.length} 个房间</small></h3><button class="social-refresh" onclick="refreshArenaRooms()">刷新大厅</button></div><div class="arena-filters" role="group" aria-label="房间筛选">${[["all", "全部房间"], ["compatible", "战力相近"]].map(([key, label]) => `<button type="button" class="social-refresh" aria-pressed="${arenaRoomFilter === key}" onclick="setArenaRoomFilter('${key}')">${label}</button>`).join("")}</div><div class="room-list arena-opponents">${arenaRoomCards(blocked)}</div>`;
  }
  body.innerHTML = `<div class="room-lobby"><div class="social-wallet"><span>可用余额 <b>${currencyAmount(quotaToE(arenaLobby.quota), " E")}</b></span><span>今日剩余 ${remaining} / 5 场</span></div>${content}<p class="social-note">直接选择房间加入，无需房间码。战力差不超过较低方的20%；仅双方准备后对战。房间5分钟后自动关闭并退款，离开页面不会取消已确认的准备。</p></div>`;
}
async function refreshArenaRooms() {
  clearTimeout(arenaPollTimer);
  const epoch = Store.sessionEpoch;
  const version = ++arenaQueueVersion;
  const current = () => epoch === Store.sessionEpoch && version === arenaQueueVersion && Store.ready() && document.body.dataset.page === "page-arena" && arenaTab === "rooms";
  try {
    const data = await Store.api(SITE.ep.arenaRooms, "GET");
    if (!current()) return;
    const ended = arenaLobby?.room?.status === "open" && data.room?.status !== "open";
    arenaLobby = data;
    if (SITE_ACCOUNT) SITE_ACCOUNT.quota = data.quota;
    if (ended) { await Store.refresh(); if (!current()) return; paintArenaSummary(); }
    paintArenaRooms(); renderTopbar();
    if (!document.hidden) arenaPollTimer = setTimeout(refreshArenaRooms, 8000);
  } catch (e) {
    if (!current()) return;
    toast("大厅同步失败，请稍后刷新");
    if (arenaLobby) paintArenaRooms();
    else document.getElementById("arena-body").innerHTML = '<div class="social-empty"><p>暂时无法读取大厅</p><button class="gbtn" onclick="refreshArenaRooms()"><span>重试</span></button></div>';
  }
}
async function createArenaRoom() { await roomAction("room_create", null, roomStake); }
function confirmJoinRoom(id) {
  const room = arenaLobby?.rooms.find(r => r.id === id);
  if (!room) return;
  const leader = arenaRoomLeader(room);
  showDuelDialog({
    kind: "duel-enter", title: `<span title="${esc(room.host_name)}">${esc(room.host_name)}</span>的房间`,
    body: `<div class="duel-host">${leader ? `<img src="${leader.img}" alt="${esc(leader.name)}">` : ""}</div>
      <div class="duel-entry"><span>战力 ${room.host_power.toLocaleString()}</span><span>本场 ${room.stake_e} E</span></div>
      <p>加入不扣款，双方确认准备后才进行余额对战。</p>`,
    attrs: `data-arena-room="${esc(id)}"`, action: "roomAction('room_join',this.dataset.arenaRoom)", label: "进入房间",
  });
}
function confirmRoomReady() {
  const room = arenaLobby?.room;
  if (!room || room.status !== "open" || !room.guest_id) return;
  showDuelDialog({
    kind: "duel-ready", title: "确认准备对战", body: `${duelStakeTerms(room.stake_e, true)}
      <p class="duel-reserve">确认后预留 ${room.stake_e} E</p>
      <p class="duel-notice"><span>双方准备后立即结算，关闭页面也会生效</span></p>`,
    attrs: `data-arena-room="${esc(room.id)}"`, action: "roomAction('room_ready',this.dataset.arenaRoom)", label: "确认准备",
  });
}
async function roomAction(action, id, stake) {
  if (!requireGame()) return;
  stopArenaPolling();
  const result = await Store.mutate(action, action === "room_create" ? { stake_e: stake } : { room_id: id });
  if (!result) { if (Store.ready()) await refreshArenaRooms(); return; }
  closeModal();
  await refreshArenaRooms(); paintArenaSummary();
  if (arenaLobby?.room?.match) showArenaResult(arenaLobby.room.match);
}

function showArenaReceipt(result, title, details, actions) {
  const sides = result.ladder ? ["进攻方", "防守方"] : ["我方", "敌方"];
  if (typeof BAT !== "undefined" && BAT?.settled && BAT.arena === result && battleCurrent(BAT)) {
    showBattleScroll(BAT, {title, win:result.win, draw:result.draw, details, actions, sides});
  } else {
    showModal(`<h3>${esc(title)}</h3>${details}${result.report?.stats ? battleStatsMarkup(result.report, false, sides) : ""}<div class="modal-btns">${result.report?.events?.length || result.id ? '<button type="button" onclick="watchArenaResult()">战斗回放</button>' : ''}${actions}</div>`);
  }
}
function showArenaResult(result) {
  if (!requireGame()) return;
  lastArenaResult = result;
  lastArenaEpoch = Store.sessionEpoch;
  if (result.ladder) { showLadderResult(result); return; }
  showArenaReceipt(result, `${result.win ? "对战胜利" : result.draw ? "对战平局" : "对战结束"}`,
    `<div class="social-confirm"><h4>${esc(result.name)}</h4>${arenaReportCompareButton(result)}<p>${result.win ? "你的队伍获胜，对方预留的余额已转入" : result.draw ? "60 回合未分胜负，双方预留金额已退回" : "对方队伍获胜，本场预留余额已转给对方"}</p><div class="arena-award">${arenaDelta(result.delta_quota)}<span>站点余额变动</span></div><p>本场金额 ${result.stake_e} E · ${result.report.rounds} 回合<br>余额已结算，回放不会再次扣款</p></div>`,
    `<button class="gbtn gbtn-sm" onclick="leaveArenaReplay()"><span>返回竞技场</span></button>`);
}
async function replayArena(id) {
  if (!requireGame()) return;
  const epoch = Store.sessionEpoch, origin = document.body.dataset.page;
  try {
    const replayPath = SITE.ep.arenaReplay + "?request_id=" + encodeURIComponent(id);
    const result = await (typeof Store.fetchReplay === "function" ? Store.fetchReplay(replayPath) : Store.api(replayPath, "GET"));
    if (epoch === Store.sessionEpoch && Store.ready() && origin === document.body.dataset.page) playArenaResult(result);
  } catch (e) { if (epoch === Store.sessionEpoch && Store.ready()) toast(e.message); }
}
function watchArenaResult() {
  if (!requireGame() || lastArenaEpoch !== Store.sessionEpoch || !lastArenaResult) return;
  const result = lastArenaResult;
  if (!result.report?.events?.length && result.id) return result.ladder ? replayLadder(result.id) : replayArena(result.id);
  return playArenaResult(result);
}
function playArenaResult(arena) {
  if (battleRunning) return toast("请先结束当前战斗");
  if (!arena.report?.events?.length) return arena.report?.stats ? showBattleStats(arena, true) : toast("本场暂无回放");
  lastArenaResult = arena;
  lastArenaEpoch = Store.sessionEpoch;
  closeModal(true);
  return resumeBattle({ id: arena.id, arena, result: arena.report, ready_at: Store.serverNow() + arena.report.duration_ms });
}
function leaveArenaReplay() {
  const ranked = lastArenaResult?.ladder;
  if (BAT?.arena) { BAT.abort = true; BAT = null; battleRunning = false; }
  closeModal(true); nav("page-arena");
  if (!ranked) pickArenaTab("queue");
}
