/* =====================================================
 * ui.js —— 页面交互：导航 / 主页 / 召唤 / 编队 / 副本
 * ===================================================== */

function esc(value) {
  return String(value).replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[ch]);
}

/* ---------- 页面路由 ---------- */
const PRIMARY_PAGES = new Set(["page-home", "page-squad", "page-gacha", "page-stage", "page-captain"]);
const PRIMARY_LABELS = {
  "page-home": "港湾",
  "page-squad": "伙伴",
  "page-gacha": "召唤",
  "page-stage": "出航",
  "page-captain": "补给",
};
let lastPrimaryPage = null;
const pageReturnTrail = [];
let returningToPage = false;

const SUBPAGE_META = {
  "page-shop": { title: "补给商店", kicker: "星霜补给站", parent: "page-home", rule: "shop", currency: () => ["代币", formatCurrency(SAVE?.token ?? 0)] },
  "page-arena": { title: "演武竞技场", kicker: "星霜演武场", parent: "page-stage", rule: "arena", currency: () => ["竞技币", formatCurrency(SAVE?.mats?.arena_coin ?? 0)] },
  "page-codex": { title: "伙伴图鉴名册", kicker: "角色档案库", parent: "page-squad", rule: "codex", currency: () => ["已解锁", `${Object.values(SAVE?.girls || {}).filter(g => g?.star > 0).length}/${typeof GIRLS !== "undefined" ? GIRLS.length : 0}`] },
  "page-adventure": { title: "冒险之路", kicker: "高难探索", parent: "page-stage", rule: "adventure", currency: () => ["冒险币", formatCurrency(SAVE?.mats?.adventure_coin ?? 0)] },
  "page-tower": { title: "试炼之塔", kicker: "晴空圣塔 · 登临试炼", parent: "page-stage", rule: "tower", currency: () => ["试炼币", formatCurrency(SAVE?.mats?.trial_coin ?? 0)] },
  "page-bounty": { title: "赏金竞技场", kicker: "三队淘汰赛", parent: "page-stage", rule: "bounty", currency: () => ["赏金币", formatCurrency(SAVE?.mats?.bounty_coin ?? 0)] },
  "page-guildwar": { title: "公会战与资源岛", kicker: "舰队争霸", parent: "page-stage", rule: "guildwar", currency: () => ["代币", formatCurrency(SAVE?.token ?? 0)] },
  "page-festival": { title: "港口活动", kicker: "庆典布告栏", parent: "page-captain", rule: "festival", currency: () => ["代币", formatCurrency(SAVE?.token ?? 0)] },
  "page-fleet": { title: "公会驻地", kicker: "星霜公会署", parent: "page-home", rule: "fleet", currency: () => ["公会贡献", formatCurrency(SAVE?.mats?.guild_coin ?? 0)] },
  "page-mail": { title: "邮箱与兑换码", kicker: "星霜邮务署", parent: "page-home", rule: "mail", currency: () => ["代币", formatCurrency(SAVE?.token ?? 0)] },
  "page-modes": { title: "远征与协作", kicker: "每周轮换首领", parent: "page-stage", rule: "modes", currency: () => ["远征币", formatCurrency(SAVE?.mats?.expedition_coin ?? 0)] },
  "page-growth": { title: "成长与契约中心", kicker: "契约 · 觉醒 · 试炼", parent: "page-squad", rule: "growth", currency: () => ["契约印", formatCurrency(SAVE?.progression?.marks ?? 0)] },
  "page-bag": { title: "物资背包", kicker: "后勤整备仓", parent: "page-captain", rule: "bag", currency: () => ["金币", formatCurrency(SAVE?.gold ?? 0)] },
  "page-cases": { title: "异闻调查", kicker: "星霜调查局", parent: "page-stage", rule: "cases", currency: () => ["代币", formatCurrency(SAVE?.token ?? 0)] },
};

function renderSubpageBar(pageId) {
  const bar = document.getElementById("subpage-bar");
  if (!bar) return;
  const activePage = pageId || document.body?.dataset?.page || "page-home";
  const isSubpage = !PRIMARY_PAGES.has(activePage) && activePage !== "page-battle";
  bar.hidden = !isSubpage;
  if (!isSubpage) return;
  const meta = SUBPAGE_META[activePage] || { title: "星霜航域", kicker: "子模块", parent: "page-home", rule: "default" };
  const targetParent = pageReturnTrail.at(-1) || (PRIMARY_PAGES.has(lastPrimaryPage) ? lastPrimaryPage : (meta.parent || "page-home"));
  const backLabel = document.getElementById("subpage-back-label");
  if (backLabel) backLabel.textContent = `‹ 返回${PRIMARY_LABELS[targetParent] || SUBPAGE_META[targetParent]?.title || ""}`;
  const kicker = document.getElementById("subpage-kicker");
  if (kicker) kicker.textContent = meta.kicker;
  const title = document.getElementById("subpage-title");
  if (title) title.textContent = meta.title;
  const currencyBox = document.getElementById("subpage-currency");
  if (currencyBox) {
    const tower = activePage === 'page-tower';
    currencyBox.tabIndex = tower ? 0 : -1;
    currencyBox.onclick = tower ? () => towerOpenPanel('shop') : null;
    currencyBox.onkeydown = tower ? event => { if(['Enter',' '].includes(event.key)){event.preventDefault();towerOpenPanel('shop');} } : null;
    if(tower){currencyBox.setAttribute('role','button');currencyBox.setAttribute('aria-label','试炼币，打开试炼商店');}
    else {currencyBox.removeAttribute('role');currencyBox.removeAttribute('aria-label');}
    if (SAVE && typeof meta.currency === "function") {
      const [cLabel, cVal] = meta.currency();
      currencyBox.hidden = false;
      const lblEl = document.getElementById("subpage-currency-label");
      const valEl = document.getElementById("subpage-currency-val");
      if (lblEl) lblEl.textContent = cLabel;
      if (valEl) valEl.textContent = cVal;
    } else {
      currencyBox.hidden = true;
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

function nav(pageId) {
  if (!requireGame() || !(PRIMARY_PAGES.has(pageId) || Object.hasOwn(SUBPAGE_META, pageId) || pageId === 'page-battle')) return;
  if (typeof battleRunning !== 'undefined' && battleRunning && pageId !== "page-battle") return toast("战斗进行中，等结算后再离开");
  const previous = document.body.dataset.page;
  if (pageId !== 'page-stage') delete document.body.dataset.voyage;
  if (!returningToPage && previous && previous !== pageId && previous !== 'page-battle' && pageId !== 'page-battle') {
    if (PRIMARY_PAGES.has(pageId)) pageReturnTrail.length = 0;
    else { pageReturnTrail.push(previous); if (pageReturnTrail.length > 30) pageReturnTrail.shift(); }
  }
  if (previous === "page-shop" && typeof marketView !== "undefined") marketView.leave();
  cancelSquadDrag();
  if (typeof cancelFormationDrag === 'function') cancelFormationDrag();
  if (pageId !== "page-codex" && typeof closeCodexDialogs === "function") closeCodexDialogs(false);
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
              "page-squad": renderSquad, "page-codex": typeof renderCodex === "function" ? renderCodex : null, "page-stage": renderStage,
              "page-modes": renderModes, "page-growth": typeof renderGrowth === "function" ? renderGrowth : null,
              "page-bag": renderBag, "page-shop": renderShop, "page-arena": renderArena,
              "page-adventure": typeof renderAdventure === "function" ? renderAdventure : null,
              "page-guildwar": typeof renderGuildWar === "function" ? renderGuildWar : null,
              "page-bounty": typeof renderBounty === "function" ? renderBounty : null,
              "page-tower": typeof renderTower === "function" ? renderTower : null,
              "page-captain": typeof renderCaptain === "function" ? renderCaptain : null,
              "page-festival": typeof renderFestival === "function" ? renderFestival : null,
              "page-fleet": typeof renderFleet === "function" ? renderFleet : null,
              "page-cases": typeof renderCases === "function" ? renderCases : null,
              "page-mail": typeof renderHarborMail === "function" ? renderHarborMail : null }[pageId];
  if (R) R();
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

function canReceiveGameResources(resources) {
  if (!SAVE) return false;
  return Object.entries(resources || {}).every(([id, amount]) => {
    let stock;
    if (id === "permits" || id === "marks") stock = SAVE.progression?.[id];
    else if (id.startsWith("shard:")) stock = SAVE.girls?.[id.slice(6)]?.shards;
    else if (["gold", "stamina", "token", "multi"].includes(id)) stock = SAVE[id];
    else stock = SAVE.mats?.[id];
    return Number.isSafeInteger(amount) && amount > 0 && (stock ?? 0) <= GAME_RESOURCE_LIMIT - amount;
  });
}

function renderTopbar() {
  if(typeof applyContractAppearance === "function")applyContractAppearance();
  if (!SAVE) return;
  if (typeof renderHarborMailBadge === "function") renderHarborMailBadge();
  if (typeof renderCaptainSummary === "function") renderCaptainSummary();
  if (typeof renderFestivalToday === "function") renderFestivalToday();
  const staminaEl = document.getElementById("res-stamina");
  if (staminaEl) staminaEl.textContent = SAVE.stamina + "/" + SAVE.staminaMax;
  const currencyResources = [["token", "代币", SAVE.token], ["gold", "金币", SAVE.gold], ["budget", "今日战斗代币", SAVE.daily.tokenGained || 0]];
  if (document.getElementById("res-site")) {
    const siteBalance = Store.serverOK && SITE_ACCOUNT ? quotaToE(SITE_ACCOUNT.quota || 0) : null;
    currencyResources.push(["site", "站点余额", siteBalance, " E"]);
  }
  const status = Store.connecting ? "同步中" : "未登录";
  for (const [id, label, amount, unit = ""] of currencyResources) {
    const value = document.getElementById(`res-${id}`);
    if (!value) continue;
    value.textContent = amount === null ? status : `${formatCurrency(amount)}${unit}`;
    if (value.parentElement) value.parentElement.title = `${label} ${amount === null ? status : `${amount}${unit}`}`;
  }
  const multiEl = document.getElementById("res-multi");
  if (multiEl) multiEl.textContent = "x" + SAVE.multi + (SAVE.multiOn ? "（使用中）" : "");

  // Sync Captain Plaque avatar & nickname
  if (typeof captainIdentity === "function") {
    const identity = captainIdentity();
    const nameEl = document.getElementById("res-captain-name");
    if (nameEl) nameEl.textContent = identity?.name && identity.name !== "昵称待同步" ? identity.name : "船长";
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
    tokenPill.hidden = onGacha;
    summonPill.hidden = !onGacha;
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
    if (summonLbl) summonLbl.textContent = sLabel;
    if (summonVal) summonVal.textContent = sText;
    summonPill.title = sTitle;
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
    supplyBadge.hidden = !hasReady;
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
  const result = await Store.retryPendingAction();
  if (!result) {
    if (!Store.pendingAction && document.querySelector('#modal-mask:not(.hidden) [data-pending-action]')) closeModal();
    return;
  }
  if (typeof restoreAstralReceipt === "function") restoreAstralReceipt(pendingIntent, result);
  closeModal();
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
  if (result.guild_battle?.report && !battleRunning) {
    const receipt = result.guild_battle;
    resumeBattle({id:"guild-retry-"+Date.now(),stage:"guild_raid",guild_battle:receipt,result:receipt.report,ready_at:Store.serverNow()+receipt.report.duration_ms});
  }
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
  shop: { title: "补给商店说明", summary: "个人专属补给货架，全服统一服务端结算扣款。", items: ["每日北京时间 09:00、14:00、21:00 自动刷新常规货架库存。", "代币、竞技币、试炼币、远征币等分舱商店各自使用对应玩法专属货币。", "购买体力补给包后可直接点击顶栏体力右侧「+」随时开启使用。"] },
  arena: { title: "演武竞技说明", summary: "包含每日天梯排位挑战、自由余额匹配与自定义房间。", items: ["排名挑战每日享有基础挑战次数，击败高排名对手可互换名次并解锁历史最高突破奖。", "每日北京时间 21:00 按当前天梯排名结算竞技奖励并通过邮箱发放。", "匹配对战与房间切磋支持自选档位，所有战果均由服务端权威演算。"] },
  codex: { title: "伙伴图鉴说明", summary: "查看伙伴立绘、技能、故事与碎片进度。", items: ["集齐指定数量的角色碎片即可在图鉴合成伙伴。", "获得整卡可贡献图鉴常驻属性；集齐羁绊所需整组伙伴后，为对应组员激活羁绊，无需上阵。"] },
  adventure: { title: "冒险之路说明", summary: "节点式海域探索玩法，产出冒险币与高阶养成物资。", items: ["按航线推进探索节点，遭遇守护敌舰、随机事件与补给宝箱。", "获得的冒险币可在冒险商店兑换珍稀突破与星盘材料。"] },
  tower: { title: "试炼之塔说明", summary: "500 层逐级攀登挑战，每 5 层设有里程碑实体宝箱。", items: ["首次开战锁定本轮攀登阵容，每通过一层立即记录最高层数。", "每日享有 1 次重置机会，重置后可对已达成扫荡条件的层数一键扫荡。", "每逢 5 的倍数层解锁突破宝箱，产出试炼币与高阶养成材料。"] },
  bounty: { title: "赏金竞技场说明", summary: "三支队伍三局两胜制每日淘汰赛事。", items: ["北京时间每日 19:30 报名截止，20:00 首轮自动开战；三队各 6 人，18 名角色不得重复。", "每轮开战前 30 秒锁定角色、站位与队序。三局两胜，2:0 时不打第三局；败者淘汰，同轮淘汰者并列名次。", "比赛结束且到达 21:00 后以邮件发奖，第 1 名奖励 1000 赏金币。赏金商店每周一 00:00 重置限购；自选箱在背包开启。"] },
  guildwar: { title: "公会战与资源岛说明", summary: "每周全名次排名赛，参赛成员获得独立资源岛权益。", items: ["北京时间每周一 20:00 截止报名并自动开战。每名成员保存一支最多 6 人的队伍，培养或换装后需重新保存。", "同场公会对战残血接力，阵亡成员退出；新的公会对战恢复全员。胜者争夺高名次，败者继续争夺较低名次。", "新届第 1 名每名有效参赛成员每日获得 20000 金币，初级宝石、芯片、奇物强化石各 20；后续名次按比例递减，仅一家参赛也按冠军发放。", "权益从周一 20:00 累计 168 小时，到期未领收益保留。退出或换会不影响已锁定权益，旧届按原配置结算。悬停、聚焦或轻触岛屿可查看名字与收益。"] },
  festival: { title: "港口活动说明", summary: "周期庆典日历、每日集章与限时港口委托。", items: ["完成当日庆典指定目标即可盖章领奖，累计集章数可开启阶段大奖。", "部分常驻特色委托（如异闻调查、强者世界）也可由此快速进入。"] },
  fleet: { title: "公会驻地说明", summary: "与伙伴共建母港，协力讨伐首领，参加每周公会战。", items: ["加入公会后可捐献、参与协力副本及公会战。公会成长会开放更多副本，已开放副本保留。", "协力副本每日共用挑战次数，伤害由成员共同累计；每周一 00:00 重置。剩余次数与阶段奖励可在副本页查看。", "个人公会币用于公会商店兑换，每日北京时间 09:00、14:00、21:00 自动补货。", "公会战需要单独编队并报名，每周一 20:00 自动开战；排名决定个人资源岛产出。成员与职位页可查看成员和管理权限。"] },
  mail: { title: "邮箱与兑换码说明", summary: "查收竞技结算、维护补给信件，或输入礼包兑换码。", items: ["带附件的信件点击领取后直接入库，已读无附件信件可统一清理。", "在兑换码分页输入有效口令即可实时核验并发放奖励。"] },
  modes: { title: "远征与协作说明", summary: "每周轮换首领讨伐、航线抉择与专精天赋协作。", items: ["根据每周首领特性选择路线增益与角色羁绊，挑战更高伤害评级。", "完成周常目标可获取远征币与契约成长资源。"] },
  growth: { title: "成长与契约中心说明", summary: "汇聚经验训练、招募券契约簿、角色觉醒与双队试炼。", items: ["完成日常、周常与七宿契约可稳定获取角色招募券与契约印。", "伙伴达到指定等级后可在此开启专属技能双路线觉醒与双队试炼挑战。"] },
  bag: { title: "物资背包说明", summary: "集中检视货币、突破材料、角色碎片及宝石/芯片/奇物库存。", items: ["点击材料或圣物可查看详细词条属性、持有数量与用途。角色装备与培养请在伙伴页面操作。", "缺少突破材料时可通过获取途径一键直达对应掉落关卡。"] },
  cases: { title: "异闻调查说明", summary: "独立于单卡养成的港口推理解密与线索收集玩法。", items: ["每日可开启调查卷宗，搜集证物并推演真相结局以赢取代币与培养物资。"] },
  default: { title: "星霜航务指南", summary: "所有战斗、养成与掉落均由服务端权威实时存档。", items: ["通过底部 5 大主导航可随时切换港湾、伙伴、召唤、出航与补给中心。", "点击右上角九宫格导览图标可在任意子模块间一键快跳。"] },
};

function openRuleSheet(ruleKey = "default", opener = document.activeElement) {
  if (!requireGame()) return;
  const spec = PAGE_RULES[ruleKey] || PAGE_RULES.default;
  showModal(`<h3>${esc(spec.title)}</h3>
    <section class="ui-rule-sheet" aria-label="${esc(spec.title)}">
      <div class="ui-rule-banner">
        <img src="assets/ui/stage2/hud-rule-book.webp" alt="" aria-hidden="true">
        <div><b>核心机制速览</b><p>${esc(spec.summary)}</p></div>
      </div>
      <ol class="ui-rule-list">
        ${spec.items.map((line, idx) => `<li><i>${idx + 1}</i><span>${esc(line)}</span></li>`).join("")}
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

function openStaminaSupplyModal(opener = document.activeElement) {
  if (!requireGame()) return;
  const journal = typeof captainJournal === "function" ? captainJournal() : null;
  const supplies = journal?.rules?.supplies || [];
  const configuredPacks = Store.profile?.market?.stamina_packs || { stamina_pack_30: 30, stamina_pack_60: 60, stamina_pack_120: 120 };
  const packEntries = Object.entries(configuredPacks)
    .filter(([id]) => /^stamina_pack_\d+$/.test(id))
    .sort((a, b) => Number(a[1]) - Number(b[1]));

  const mealsHTML = supplies.length
    ? `<div class="stamina-meal-grid">${supplies.map(slot => {
        const state = typeof captainSupplyState === "function" ? captainSupplyState(journal, slot) : "待同步";
        const ready = state === "领取体力";
        return `<article class="stamina-meal-card" data-ready="${ready}">
          <small>${String(slot.start).padStart(2, "0")}:00 – ${String(slot.end).padStart(2, "0")}:00</small>
          <b>${esc(slot.name)}</b>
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
      name: label,
      count: owned,
      rarity: Number(amount) >= 120 ? "SSR" : Number(amount) >= 60 ? "SR" : "R",
      img: "assets/ui/stage2/hud-stamina-plus.webp",
      disabled: owned <= 0,
      onclick: owned > 0 ? `useQuickStaminaPack('${id}')` : "",
      attrs: `data-quick-stamina-pack="${esc(id)}"`,
    });
  }).join("")}</div>`;

  showModal(`<h3>体力快捷补给仓</h3>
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
        <h4>时段营养餐盘（满体力亦可领取）</h4>
        ${mealsHTML}
      </div>
      <div class="stamina-supply-section">
        <h4>随身体力补给包（点击图标立即使用）</h4>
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
    .map(id => GIRLS.find(g => g.id === id))
    .filter(Boolean);
  return owned.length ? owned : [GIRLS.find(g => g.id === "c04") || GIRLS[0]];
}

function currentHomeMascot() {
  const list = homeOwnedGirls();
  if (!list.length) return null;
  const epoch = Store?.sessionEpoch ?? 0;
  if (homeMascotState.epoch !== epoch) {
    homeMascotState = { epoch, id: list[0].id, lineIdx: 0 };
  }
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
  if (cultBtn) cultBtn.disabled = !(own?.star > 0);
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
  homeMascotState.id = next.id;
  homeMascotState.lineIdx = 0;
  renderHomeMascot();
}

function cycleHomeMascotLine() {
  if (!requireGame()) return;
  homeMascotState.lineIdx = (homeMascotState.lineIdx + 1) % 3;
  renderHomeMascot();
}

function selectHomeMascot(girlId) {
  if (!requireGame()) return;
  const list = homeOwnedGirls();
  const target = list.find(g => g.id === girlId);
  if (!target) return;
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
  showModal(`<h3>切换港湾看板少女</h3>
    <section class="mascot-picker-sheet" aria-label="已拥有看板少女列表">
      <p class="modal-note">点选已解锁的伙伴担任港湾主城看板，默认展示当前一队队长。</p>
      <div class="mascot-picker-grid">
        ${list.map(g => {
          const own = SAVE.girls?.[g.id];
          const active = current?.id === g.id;
          const isLeader = leaderId === g.id;
          return `<button type="button" class="mascot-pick-card r-${esc(g.rarity)}${active ? " is-active" : ""}" data-mascot-pick="${esc(g.id)}" aria-pressed="${active}" onclick="selectHomeMascot('${esc(g.id)}')">
            <img src="${esc(g.img)}" alt="${esc(g.name)}" loading="lazy">
            ${isLeader ? '<span class="mascot-pick-flag">队长</span>' : active ? '<span class="mascot-pick-flag is-cur">看板中</span>' : ""}
            <b>${esc(g.name)}</b>
            <small>${own?.star ? `Lv.${own.level} · ${own.star}★` : esc(g.rarity)}</small>
          </button>`;
        }).join("")}
      </div>
    </section>`);
  const close = document.querySelector("#modal-box .mb-close");
  if (close && opener?.focus) {
    const epoch = Store.sessionEpoch;
    close.addEventListener("click", () => { if (Store.sessionEpoch === epoch) opener.focus({ preventScroll: true }); }, { once: true });
  }
}

function openHomeMascotCultivate() {
  if (!requireGame()) return;
  const girl = currentHomeMascot();
  if (!girl || !(SAVE.girls?.[girl.id]?.star > 0)) return nav("page-squad");
  if (typeof openWorkshop === "function" && typeof workshopRules === "function" && workshopRules()) {
    return openWorkshop(girl.id);
  }
  if (typeof openGirl === "function") return openGirl(girl.id);
  nav("page-squad");
}

function renderHome() {
  if (!requireGame()) return;
  const pityLeft = GACHA.pitySSR - (SAVE.pity % GACHA.pitySSR);
  const owned = Object.values(SAVE.girls).filter(g => g.star > 0).length;
  renderHomeMascot();

  const multiSlot = document.getElementById("home-multi-slot");
  if (multiSlot) {
    multiSlot.innerHTML = `<button type="button" class="ui-switch portal-multi-switch ${SAVE.multiOn ? "on" : ""}" onclick="toggleMulti()" aria-label="双倍卡" aria-pressed="${SAVE.multiOn}">
      <span class="ui-art" data-art="${SAVE.multiOn ? "check" : "lock"}" aria-hidden="true"></span>
      <span>双倍卡 ${SAVE.multiOn ? "已开启" : "未开启"} · 库存 x${esc(SAVE.multi)}</span>
    </button>`;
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
    const spotHero = GIRLS.find(g => g.id === (worldHeroId || gachaSpotlightId))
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
      <div class="info-card"><div class="k">常驻 SSR 保底</div><div class="v">差 ${pityLeft} 抽</div></div>
      <div class="info-card"><div class="k">伙伴收集率</div><div class="v">${owned}/${GIRLS.length}</div></div>
      ${ multiSlot ? "" : `<div class="info-card"><div class="k">双倍卡</div><div class="v">x2 时 x${SAVE.multi}</div><button class="ui-switch ${SAVE.multiOn ? "on" : ""}" onclick="toggleMulti()" aria-label="双倍卡" aria-pressed="${SAVE.multiOn}">
        <span class="ui-art" data-art="${SAVE.multiOn ? "check" : "lock"}" aria-hidden="true"></span>
      </button></div>` }`;
  }

  renderSiteAccount();
  if (typeof renderFestivalToday === "function") renderFestivalToday();
  if (typeof renderGrowthSummary === "function") renderGrowthSummary();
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
  showModal(`<h3>站点仓库</h3>
    <p class="modal-note">正在读取仓库…</p>
    <div class="modal-btns">
      <button class="gbtn gbtn-sm" onclick="closeModal()"><span>关闭</span></button>
    </div>`);
  const w = await Store.warehouse();
  if (epoch !== Store.sessionEpoch || !Store.ready()) return;
  if (!w) {
    showModal(`<h3>站点仓库</h3>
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
  const activeHTML = active
    ? `<div class="wh-active">
        <div><div class="wh-k">生效中</div>
          <div class="wh-name">${active.name}<i>-${active.discount}%</i></div>
          <div class="wh-sub">到期 ${fmtClock(active.expire_at)}</div></div>
        <div class="wh-left">${fmtRemain(active.expire_at)}</div>
      </div>`
    : `<div class="wh-none">当前没有生效中的折扣卡。激活后，站点调用按卡面折扣与动态倍率相乘计费。</div>`;
  const cardsHTML = cards.length
    ? `<div class="wh-list">${cards.map(c => `
        <div class="wh-card">
          <div class="wh-name">${c.name}<i>-${c.discount}%</i></div>
          <div class="wh-sub">有效 ${c.duration_min} 分钟 · ${fmtClock(c.obtained_at)} 获得</div>
          <button class="gbtn gbtn-sm ${active ? "" : "gbtn-primary"}" ${active ? "disabled" : ""}
            onclick="activateCard('${c.id}')"><span>${active ? "已有生效" : "激活"}</span></button>
        </div>`).join("")}</div>`
    : `<div class="wh-none">仓库里还没有卡。深渊回廊掉率约 11%，普通本约 3%。</div>`;
  const usedHTML = used.length
    ? `<div class="wh-history"><div class="wh-k">使用记录</div>
        ${used.slice(0, 5).map(c => `<div class="wh-hrow"><span>${c.name}</span>
          <span>-${c.discount}%</span><span>${fmtClock(c.activated_at)}</span>
          <span>${c.status === "active" ? "生效中" : "已结束"}</span></div>`).join("")}</div>`
    : "";
  showModal(`<h3>站点仓库</h3>
    ${activeHTML}
    ${cardsHTML}
    ${usedHTML}
    <div class="modal-btns">
      <button class="gbtn gbtn-sm" onclick="window.open('${SITE.warehouseUrl}','_blank','noopener')"><span>站点仓库页</span></button>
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
  await Store.refresh();
  if (epoch !== Store.sessionEpoch || !Store.ready()) return;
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
  Store.accessExpiresAt = 0;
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
async function syncSiteAccount(background = false) {
  if (Store.connecting) return;
  if (background && performance.now() - lastBackgroundSync < 3000) return;
  if (background) lastBackgroundSync = performance.now();
  Store.accessExpiresAt = 0;
  const pending = Store.refresh();
  document.getElementById("auth-actions").classList.add("hidden");
  renderTopbar(); renderSiteAccount();
  const d = await pending;
  document.getElementById("auth-actions").classList.remove("hidden");
  if (d) unlockGame();
  renderTopbar(); renderSiteAccount();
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
  const target = GIRLS.find(g => g.id === girlId);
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
    titleEl.innerHTML = `<small class="hero-intro">与星海的旅人相遇</small><b>${esc(hero.name)}</b> <small class="gb-elem-pill">${esc(elemName)}系 SSR</small>`;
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
  showModal(`<h3>常驻召唤概率与奖池一览</h3>
    <section class="gacha-rates-modal" aria-label="常驻召唤出率与名单">
      <div class="gacha-rate-cards">
        ${poolByRarity.map(group => `<article class="gacha-rate-card is-${group.rar}">
          <small>${group.rar} 基础概率</small>
          <strong>${group.rate}</strong>
          <span>共 ${group.girls.length} 名伙伴</span>
        </article>`).join("")}
      </div>
      <ul class="ui-rule-list">
        <li><i>1</i><span><b>硬保底机制</b>：常驻池累计最多 <b>${GACHA.pitySSR} 抽</b> 必出 SSR 整卡，出金后保底计数重置。</span></li>
        <li><i>2</i><span><b>十连保底</b>：十连召唤固定优惠消耗 ${GACHA.cost10} 金币 + 10 张招募券，且至少必出 1 名 SR 或以上伙伴。</span></li>
        <li><i>3</i><span><b>重复转化</b>：已拥有角色再次抽出时，按服务端规则自动转化为对应专属碎片或留存副本。</span></li>
      </ul>
      ${poolByRarity.map(group => `<div class="gacha-pool-group">
        <h4><span class="rr r-${group.rar}">${group.rar}</span> 收录伙伴（${group.girls.length}）</h4>
        <div class="gacha-pool-chips">
          ${group.girls.map(g => `<button type="button" class="gacha-pool-hero r-${g.rar || g.rarity}" onclick="closeModal();openGirl('${esc(g.id)}')">
            <img src="${esc(g.img)}" alt="" loading="lazy">
            <span>${esc(g.name)}</span>
          </button>`).join("")}
        </div>
      </div>`).join("")}
    </section>`);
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

function renderGacha() {
  if (!requireGame()) return;
  if (typeof renderArtifactPool === "function" && renderArtifactPool()) return;
  renderGachaBanner();
  const pityDone = SAVE.pity % GACHA.pitySSR;
  const pityPct = Math.max(pityDone / GACHA.pitySSR, 0.04) * 100;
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
          <span>累计已召 <b>${SAVE.totalPull}</b> 抽 · 距离 SSR 硬保底还差 <b>${GACHA.pitySSR - pityDone}</b> 抽</span>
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
  document.getElementById("btn-gacha-1").disabled = summon.busy || permits < 1 || SAVE.gold < GACHA.cost1;
  document.getElementById("btn-gacha-10").disabled = summon.busy || permits < 10 || SAVE.gold < GACHA.cost10;
  renderStandardSummonResults();

  const pct = n => (n * 100).toFixed(1) + "%";
  const hist = (SAVE.history || []).slice(0, 8);
  document.getElementById("gacha-extra").innerHTML = `
    ${typeof summonChestShelf === "function" ? summonChestShelf() : ""}
    <div class="gx-bar">
      <span class="gx-k">出率</span>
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
}

async function doGacha(times) {
  if (!requireGame() || ![1, 10].includes(times) || !standardPoolVisible()) return;
  const state = currentStandardSummon();
  if (state.busy) return;
  state.busy = true;
  renderGacha();
  try {
    const outcome = await Store.mutate("gacha", { count: times });
    if (!outcome || state !== currentStandardSummon() || !Store.ready()) return;
    state.results = (outcome.results || []).map(r => ({
      g: GIRLS.find(g => g.id === r.girl_id), isNew: r.is_new, dup: r.dup, shards: r.shards,
    })).filter(r => r.g);
    renderTopbar();
    if (!standardPoolVisible()) return;
    state.revealing = true;
    renderGacha();
    const shown = typeof playCardSummonAnimation === "function" ? await playCardSummonAnimation() : true;
    if (shown && state === currentStandardSummon() && Store.ready() && standardPoolVisible()) {
      toast(state.results.some(r => r.g.rarity === "SSR") ? "出金了！" : "召唤完成");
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
function squadBondLabels(ids) {
  const selected = ids.map(id => GIRLS.find(g => g.id === id)).filter(Boolean);
  const elems = {}, roles = {};
  selected.forEach(g => { elems[g.elem] = (elems[g.elem] || 0) + 1; roles[g.role] = (roles[g.role] || 0) + 1; });
  const labels = [];
  Object.entries(elems).filter(([, n]) => n >= 2).forEach(([id, n]) => labels.push(`${ELEM[id].name}系${n}人 · 攻击 +6%`));
  Object.entries(roles).filter(([, n]) => n >= 3).forEach(([role, n]) => labels.push(`${{tank:"守护",sdps:"单攻",adps:"群攻",heal:"治疗",support:"辅助"}[role] || role}${n}人 · 生命 +7%`));
  if (new Set(selected.map(g => g.elem)).size >= 4) labels.push("四象协奏 · 防御 +5%");
  return labels.length ? labels : ["编队两名同元素少女触发元素共鸣；三名同定位触发职能协奏"];
}

function codexSummary() {
  const flat = codexBonuses();
  return `生命 +${flat.hp} · 攻击 +${flat.atk} · 防御 +${flat.def}`;
}

function collectionCrewMarkup(bond, cardId) {
  const { spec, owned, percent } = bond, rules = cultivationRules();
  const members = spec.members.map(member => GIRLS.find(girl => girl.id === member));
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
    const girl = GIRLS.find(entry => entry.id === id), bonds = collectionBonds(id);
    return `<button type="button" class="collection-partner" onclick="${typeof openWorkshop === "function" && workshopRules() ? `openWorkshop('${id}','bonds')` : `openGirl('${id}')`}"><img src="${girl.img}" alt="" loading="lazy"><span><b>${esc(girl.name)}</b><small>羁绊 ${bonds.filter(bond => bond.percent).length}/${bonds.length}</small></span></button>`;
  }).join("")}</div></details>`;
}
const SQUAD_LIMIT = 6;
let squadSelectedId = null;
let squadSelectionEpoch = null;
let squadMutation = null;
let squadDrag = null;
let squadClickBlockedUntil = 0;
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
function renderTeamTabs() {
  const bar = document.getElementById("team-tabs");
  if (!bar) return;
  const teams = squadTeams(), on = teamIndex();
  bar.innerHTML = teams.map((list, i) => {
    const n = i + 1, empty = list.length === 0;
    return `<button type="button" class="ch-tab team-tab-btn${n === on ? " on is-active" : ""}${empty ? " empty" : ""}" aria-pressed="${n === on}"`
      + ` data-team="${n}" title="${empty ? "空队伍，切换到该队后再放人" : "点击切换到这组队伍"}">`
      + `<b class="cn">预设队伍 ${n}</b><small class="cp">${list.length}/${SQUAD_LIMIT}</small></button>`;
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
function renderSquad() {
  if (!requireGame()) return;
  renderTeamTabs();
  cancelSquadDrag();
  if (squadSelectionEpoch !== Store.sessionEpoch) { squadSelectedId = null; squadSelectionEpoch = Store.sessionEpoch; }
  if (!SAVE.squad.includes(squadSelectedId)) squadSelectedId = null;
  const slots = document.getElementById("squad-slots");
  let power = 0;
  const agg = { hp: 0, atk: 0, def: 0, spd: 0 };
  slots.innerHTML = Array.from({ length: SQUAD_LIMIT }, (_, i) => {
    const rank = i < 3 ? "前排" : "后排";
    const id = SAVE.squad[i];
    if (!id) return `<button type="button" class="team-slot empty" data-squad-slot="${i}" onclick="selectSquadSlot(${i})" aria-label="${rank}空位 ${i + 1}，将已选队员移至队尾">
        <img class="slot-add" src="assets/gen/ui-add.webp" alt="">
        <span class="slot-lb">${rank} ${i + 1}</span></button>`;
    const g = GIRLS.find(x => x.id === id);
    const own = SAVE.girls[id];
    power += powerOf(id);
    const s = finalStats(id, true);
    agg.hp += s.hp; agg.atk += s.atk; agg.def += s.def; agg.spd += s.spd;
    return `<div class="team-slot filled r-${g.rarity} ${squadSelectedId === id ? "slot-selected" : ""}" data-squad-slot="${i}" ${typeof trainingFrame === "function" ? trainingFrame(own) : ""}>
      <button type="button" class="squad-pick" draggable="true" data-squad-id="${id}" onclick="selectSquadSlot(${i})" aria-pressed="${squadSelectedId === id}" aria-label="${rank}${i + 1} ${esc(g.name)}，拖动或点击换位">
      <span class="ts-idx">${rank} ${i + 1}</span>
      <img src="${g.img}" loading="lazy" draggable="false" alt="">
      <div class="tn-name">${g.name}</div>
      <div class="tn-sub"><span>Lv${own.level} · ${own.star}星</span>${typeof trainingGradeTag === "function" ? trainingGradeTag(own) : ""}</div>
      </button>${typeof growthSecondarySelector === "function" ? growthSecondarySelector(id) : ""}<button type="button" class="ts-gear" onclick="event.stopPropagation();openWorkshop('${id}')" title="培养${esc(g.name)}" aria-label="培养${esc(g.name)}">培养</button><button type="button" class="ts-x" onclick="unslot(${i})" aria-label="移出${esc(g.name)}">×</button>
    </div>`;
  }).join("");
  if (typeof formationContext !== "function") bindSquadDrag(slots);
  setSquadBusy(squadMutation?.epoch === Store.sessionEpoch);
  document.getElementById("team-count").textContent = SAVE.squad.length + "/" + SQUAD_LIMIT;
  const selection = document.getElementById("squad-selection");
  if (selection) selection.textContent = squadSelectedId ? "已选中「" + GIRLS.find(g => g.id === squadSelectedId).name + "」，再点队友交换，点空位移至队尾；再点自身取消。" : "拖动队员换位；从伙伴列表拖入可上阵，拖回列表可下阵。也可点击操作。";
  document.getElementById("team-power").textContent = "队伍战力 " + (Number.isSafeInteger(SAVE.power) ? SAVE.power : power).toLocaleString();
  const n = SAVE.squad.length || 1;
  document.getElementById("team-stats").innerHTML = `
    <span>生命 <b>${agg.hp.toLocaleString()}</b></span>
    <span>攻击 <b>${agg.atk.toLocaleString()}</b></span>
    <span>防御 <b>${agg.def.toLocaleString()}</b></span>
    <span>均速 <b>${Math.round(agg.spd / n)}</b></span>
    <div class="bond-line"><b>上阵羁绊</b>${squadBondLabels(SAVE.squad).map(x => `<span>${esc(x)}</span>`).join("")}</div>${collectionAlbumMarkup()}`;

  // 编队只列出已获得的整卡；未获得英雄与碎片进度在独立图鉴中查看。
  const order = { SSR: 0, SR: 1, S: 2, R: 3, A: 4, B: 5 };
  const allOwnedIds = GIRLS.filter(g => SAVE.girls[g.id]?.star > 0).map(g => g.id);
  const fState = typeof squadFilterState === "object" && squadFilterState ? squadFilterState : { rarity: "ALL", role: "ALL", query: "" };
  const qLower = (fState.query || "").trim().toLowerCase();
  const ids = allOwnedIds.filter(id => {
    const g = GIRLS.find(x => x.id === id);
    if (!g) return false;
    if (fState.rarity && fState.rarity !== "ALL" && g.rarity !== fState.rarity) return false;
    if (fState.role && fState.role !== "ALL" && g.role !== fState.role) return false;
    if (qLower && !g.name.toLowerCase().includes(qLower) && !(ELEM[g.elem]?.name || "").includes(qLower)) return false;
    return true;
  }).sort((a, b) => {
    const ia = SAVE.squad.indexOf(a), ib = SAVE.squad.indexOf(b);
    const ina = ia >= 0, inb = ib >= 0;
    if (ina !== inb) return ina ? -1 : 1;
    if (ina && inb) return ia - ib;
    const oa = SAVE.girls[a]?.star > 0 ? 1 : 0, ob = SAVE.girls[b]?.star > 0 ? 1 : 0;
    if (oa !== ob) return ob - oa;
    const ga = GIRLS.find(g => g.id === a), gb = GIRLS.find(g => g.id === b);
    return order[ga.rarity] - order[gb.rarity]
      || (SAVE.girls[b] ? SAVE.girls[b].level : 0) - (SAVE.girls[a] ? SAVE.girls[a].level : 0);
  });
  document.querySelectorAll("[data-squad-rarity]").forEach(btn => btn.classList.toggle("is-on", btn.dataset.squadRarity === (fState.rarity || "ALL")));
  document.getElementById("owned-title").textContent =
    "已拥有 " + allOwnedIds.length + "/" + GIRLS.length +
    (ids.length !== allOwnedIds.length ? `（筛选 ${ids.length}）` : "") +
    " · 在队 " + SAVE.squad.length + " 位";
  document.getElementById("owned-list").innerHTML = ids.map(id => {
    const g = GIRLS.find(x => x.id === id);
    const own = SAVE.girls[id];
    const slot = SAVE.squad.indexOf(id);          // -1 = 未上阵
    const inSquad = slot >= 0;
    // 同一名少女只能属于一支队伍：其他预设里已上阵时标出来源队伍
    const owner = inSquad ? 0 : squadTeams().findIndex((list, i) => i !== teamIndex() - 1 && list.includes(id)) + 1;
    const elsewhere = !inSquad && owner > 0;
    const roleLabel = { tank: "守护", sdps: "突击", adps: "群攻", heal: "治疗", support: "辅助" }[g.role] || g.role;
    return `<div class="card r-${g.rarity} ${inSquad ? "in-team" : ""}${elsewhere ? " in-other-team" : ""}" data-id="${id}" draggable="true" ${typeof trainingFrame === "function" ? trainingFrame(own) : ""} data-prestige-card="${own.star >= 12 ? "crown" : own.star >= 9 ? "crimson" : own.star >= 6 ? "gold" : ""}">
      <img src="${g.img}" loading="lazy">
      ${inSquad ? `<span class="team-flag">出战 ${slot + 1}</span>` : ""}
      ${elsewhere ? `<span class="team-flag team-flag-other">队伍${owner}</span>` : ""}
      <span class="shard-n">${ELEM[g.elem]?.name || ""}·${roleLabel} · 战力 ${formatCurrency(powerOf(id))}</span>
      ${typeof atelierCrest === "function" ? atelierCrest(own.star) : ""}
      <div class="name">${g.name} ${typeof trainingGradeTag === "function" ? trainingGradeTag(own) : ""}<i>Lv${own.level} · ${own.star}星${own.talent ? ` · ${TALENTS[own.talent]?.name || "天赋"}` : ""} · 点击培养 ›</i></div>
      <button type="button" class="quick-toggle" aria-label="${inSquad ? "移出队伍" : "加入队伍"}" ${elsewhere || squadMutation?.epoch === Store.sessionEpoch ? "disabled" : ""} title="${inSquad ? "移出队伍" : elsewhere ? "已在队伍" + owner : "加入队伍"}">${inSquad ? "−" : "+"}</button>
    </div>`;
  }).join("") || '<p class="squad-empty">没有符合筛选条件的伙伴，可清空筛选条件或前往伙伴图鉴查看。</p>';

  // 事件委托：点角标快速上下阵，点卡片打开详情
  document.querySelectorAll("#owned-list .card").forEach(card => {
    card.addEventListener("click", e => {
      if (e.target.closest(".quick-toggle")) { if (!e.target.closest(".quick-toggle").disabled) toggleSquad(card.dataset.id); return; }
      openGirl(card.dataset.id);
    });
  });
}
function setSquadBusy(busy) {
  const slots = document.getElementById("squad-slots");
  if (!slots) return;
  slots.setAttribute("aria-busy", String(busy));
  slots.querySelectorAll("button").forEach(button => { button.disabled = busy; });
  document.querySelectorAll("#team-tabs button, .team-quick-btns button, #owned-list .quick-toggle").forEach(button => { button.disabled = busy; });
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
    renderSquad(); renderTopbar();
    return true;
  } finally {
    if (squadMutation === mutation) { squadMutation = null; setSquadBusy(false); }
  }
}
async function moveSquadCard(id, target, epoch = Store.sessionEpoch, original = SAVE.squad.join(",")) {
  if (!requireGame() || epoch !== Store.sessionEpoch || original !== SAVE.squad.join(",") || !Number.isInteger(target) || target < 0 || target >= SQUAD_LIMIT) return;
  const squad = [...SAVE.squad], from = squad.indexOf(id);
  if (from < 0 || from === target) return;
  if (target < squad.length) [squad[from], squad[target]] = [squad[target], squad[from]];
  else { squad.splice(from, 1); squad.push(id); }
  await persistSquad(squad, epoch);
}
function cancelSquadDrag() {
  const drag = squadDrag;
  squadDrag = null;
  if (drag?.active) squadClickBlockedUntil = performance.now() + 400;
  drag?.ghost?.remove();
  document.querySelectorAll("#squad-slots .slot-dragging, #squad-slots .slot-drop-target").forEach(slot => slot.classList.remove("slot-dragging", "slot-drop-target"));
  if (drag?.pointerId != null) {
    try { if (drag.button.hasPointerCapture?.(drag.pointerId)) drag.button.releasePointerCapture(drag.pointerId); } catch (_) {}
  }
}
function validSquadDrag() {
  return squadDrag && Store.ready() && squadDrag.epoch === Store.sessionEpoch && squadDrag.original === SAVE.squad.join(",") && document.body.dataset.page === "page-squad" && squadMutation?.epoch !== Store.sessionEpoch;
}
function squadDropTarget(element) {
  const slot = element?.closest?.("#squad-slots [data-squad-slot]");
  return slot && Number.isInteger(Number(slot.dataset.squadSlot)) ? slot : null;
}
function markSquadDrop(slot) {
  document.querySelectorAll("#squad-slots .slot-drop-target").forEach(item => item.classList.remove("slot-drop-target"));
  if (slot && slot !== squadDrag?.button.parentElement) slot.classList.add("slot-drop-target");
}
function bindSquadDrag(slots) {
  if (slots.dataset.dragBound) return;
  slots.dataset.dragBound = "true";
  const start = (button, kind, event) => {
    if (!button || button.disabled || !Store.ready() || squadMutation?.epoch === Store.sessionEpoch || !SAVE.squad.includes(button.dataset.squadId)) return false;
    cancelSquadDrag();
    squadDrag = {kind, button, id:button.dataset.squadId, epoch:Store.sessionEpoch, original:SAVE.squad.join(","), active:kind === "native", x:event.clientX, y:event.clientY};
    return true;
  };
  slots.addEventListener("click", event => {
    if (performance.now() >= squadClickBlockedUntil) return;
    event.preventDefault(); event.stopImmediatePropagation();
  }, true);
  slots.addEventListener("dragstart", event => {
    if (!start(event.target.closest(".squad-pick"), "native", event)) { event.preventDefault(); return; }
    squadDrag.button.parentElement.classList.add("slot-dragging");
    if (event.dataTransfer) { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", squadDrag.id); }
  });
  slots.addEventListener("dragover", event => {
    if (!validSquadDrag() || squadDrag.kind !== "native") return;
    const target = squadDropTarget(event.target);
    if (!target) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    markSquadDrop(target);
  });
  slots.addEventListener("dragleave", event => { if (!slots.contains(event.relatedTarget)) markSquadDrop(null); });
  slots.addEventListener("drop", event => {
    if (!validSquadDrag() || squadDrag.kind !== "native") { cancelSquadDrag(); return; }
    event.preventDefault();
    const drag = squadDrag, target = squadDropTarget(event.target);
    cancelSquadDrag();
    if (target) void moveSquadCard(drag.id, Number(target.dataset.squadSlot), drag.epoch, drag.original);
  });
  slots.addEventListener("dragend", cancelSquadDrag);
  slots.addEventListener("pointerdown", event => {
    if (!["touch", "pen"].includes(event.pointerType) || event.isPrimary === false || event.button !== 0) return;
    if (!start(event.target.closest(".squad-pick"), "pointer", event)) return;
    squadDrag.pointerId = event.pointerId;
  });
  document.addEventListener("pointermove", event => {
    if (squadDrag?.kind !== "pointer" || squadDrag.pointerId !== event.pointerId) return;
    if (!validSquadDrag()) { cancelSquadDrag(); return; }
    const drag = squadDrag;
    if (!drag.active) {
      const dx = Math.abs(event.clientX-drag.x), dy = Math.abs(event.clientY-drag.y);
      if (Math.hypot(dx,dy) < 8) return;
      if (dy > dx) { cancelSquadDrag(); return; }
    }
    if (!drag.active) {
      drag.active = true;
      try { drag.button.setPointerCapture?.(event.pointerId); } catch (_) {}
      const source = drag.button.parentElement, rect = source.getBoundingClientRect();
      drag.offsetX = drag.x-rect.left; drag.offsetY = drag.y-rect.top;
      drag.ghost = source.cloneNode(true);
      drag.ghost.classList.add("squad-drag-ghost");
      drag.ghost.setAttribute("aria-hidden", "true");
      drag.ghost.querySelectorAll("button").forEach(button => { button.disabled = true; button.removeAttribute("onclick"); button.draggable = false; });
      drag.ghost.style.width = rect.width + "px"; drag.ghost.style.height = rect.height + "px";
      document.body.append(drag.ghost);
      source.classList.add("slot-dragging");
    }
    event.preventDefault();
    drag.ghost.style.left = (event.clientX-drag.offsetX) + "px";
    drag.ghost.style.top = (event.clientY-drag.offsetY) + "px";
    markSquadDrop(squadDropTarget(document.elementFromPoint(event.clientX,event.clientY)));
  }, {passive:false});
  document.addEventListener("pointerup", event => {
    if (squadDrag?.kind !== "pointer" || squadDrag.pointerId !== event.pointerId) return;
    const drag = squadDrag, valid = validSquadDrag();
    const target = valid && drag.active ? squadDropTarget(document.elementFromPoint(event.clientX,event.clientY)) : null;
    if (drag.active) event.preventDefault();
    cancelSquadDrag();
    if (target) void moveSquadCard(drag.id, Number(target.dataset.squadSlot), drag.epoch, drag.original);
  });
  document.addEventListener("pointercancel", event => { if (squadDrag?.pointerId === event.pointerId) cancelSquadDrag(); });
  slots.addEventListener("lostpointercapture", event => { if (squadDrag?.pointerId === event.pointerId) cancelSquadDrag(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape") cancelSquadDrag(); });
  window.addEventListener("blur", cancelSquadDrag);
}
async function toggleSquad(id) {
  if (!requireGame()) return;
  if (!SAVE.girls[id] || SAVE.girls[id].star <= 0) return toast("该少女尚未解锁");
  let squad;
  if (SAVE.squad.includes(id)) squad = SAVE.squad.filter(x => x !== id);
  else {
    const cur = teamIndex() - 1;
    const owner = squadTeams().findIndex((list, i) => i !== cur && list.includes(id));
    if (owner >= 0) return toast(`该少女已在队伍${owner + 1}，请先到那支队伍把她移出`);
    if (SAVE.squad.length >= SQUAD_LIMIT) return toast("最多上阵 6 人，先移出一名");
    squad = [...SAVE.squad, id];
  }
  await persistSquad(squad);
}
async function selectSquadSlot(index) {
  if (!requireGame() || squadMutation?.epoch === Store.sessionEpoch || !Number.isInteger(index) || index < 0 || index >= SQUAD_LIMIT) return;
  if (squadSelectionEpoch !== Store.sessionEpoch) { squadSelectedId = null; squadSelectionEpoch = Store.sessionEpoch; }
  const id = SAVE.squad[index];
  if (!id) {
    if (squadSelectedId) return moveSquadCard(squadSelectedId, index);
    return toast("从下方已拥有伙伴点 + 上阵，或拖动队员到这里移至队尾");
  }
  if (!squadSelectedId || !SAVE.squad.includes(squadSelectedId)) squadSelectedId = id;
  else if (squadSelectedId === id) squadSelectedId = null;
  else {
    return moveSquadCard(squadSelectedId, index);
  }
  renderSquad(); renderTopbar();
}
async function unslot(i) {
  if (!requireGame()) return;
  const squad = SAVE.squad.filter((_, index) => index !== i);
  await persistSquad(squad);
}

function shardReserve(g, own) {
  if (!own || own.star < 1) return RARITY[g.rarity].shardToUnlock;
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
  const g = GIRLS.find(x => x.id === id);
  if (!g || !Number.isSafeInteger(count) || count < 1) return;
  const rate = cultivationRules()?.shards?.per_ore[g.rarity];
  if (rate) count -= count % rate;
  if (count < 1 || count > recyclableShards(g, SAVE.girls[id])) return;
  const body = `<div class="subm-body-pad"><p>分解 <b>${esc(g.name)}</b> 的 <b>${count}</b> 枚多余专属碎片，${rate ? `获得 <b>${count / rate}</b> 枚星锻矿（每 ${rate} 碎片换 1 矿）。` : `获得 ${count} 个${g.rarity}共鸣尘。`}</p>
    <p class="modal-note">系统会保留解锁或下一次升星所需的碎片。</p>
    <div class="modal-btns">
      <button class="gbtn gbtn-sm" onclick="if(typeof isSubmodalOpen==='function'&&isSubmodalOpen())closeSubmodal();else openGirl('${id}')"><span>取消</span></button>
      <button class="gbtn gbtn-sm gbtn-primary" onclick="decomposeShards('${id}',${count})"><span>确认分解</span></button>
    </div></div>`;
  if (typeof showSmartOverlay === "function") return showSmartOverlay("分解多余专属碎片", body);
  showModal(`<h3>分解少女碎片</h3>${body}`);
}
async function decomposeShards(id, count) {
  if (!requireGame()) return;
  const girl = GIRLS.find(entry => entry.id === id), rate = cultivationRules()?.shards?.per_ore[girl?.rarity] || 1;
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

function talentMarkup(id, own, matKey) {
  const rank = Math.min(3, Math.max(0, own.star - 2));
  if (own.star < 3) return `<section class="talent-panel"><div class="mode-card-head"><b>角色天赋</b><span>升至 3 星解锁</span></div><p>选择一条专精路线，升星会自动强化天赋阶级。</p></section>`;
  const cost = own.talent ? { gold: 1000, mat: 10 } : { gold: 500, mat: 5 };
  const enough = SAVE.gold >= cost.gold && (SAVE.mats[matKey] || 0) >= cost.mat;
  return `<section class="talent-panel"><div class="mode-card-head"><b>角色天赋 · ${own.talent ? `${TALENTS[own.talent].name} ${rank}/3 阶` : "尚未选择"}</b><span>3～5星强化专精，最高三阶</span></div>
    <div class="talent-branches">${Object.entries(TALENTS).map(([key, talent]) => `<button type="button" class="talent-branch ${own.talent === key ? "selected" : ""}" style="--talent:${talent.color}" ${own.talent === key || !enough ? "disabled" : ""} onclick="chooseGirlTalent('${id}','${key}')"><b>${talent.name} · ${talent.style}</b><small>${talent.effect}</small><small class="build-tradeoff">${talent.tradeoff}</small><em>${own.talent === key ? `已激活 ${rank}/3` : `选择 ${cost.gold} 金币 + ${MATS[matKey].name} ${cost.mat}`}</em></button>`).join("")}</div></section>`;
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
  const holderName = holder && GIRLS.find(g => g.id === holder)?.name;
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
    return sigilCard(sigil, holder && holder !== girlId ? `<span class="art-pill-meta">${esc(GIRLS.find(g => g.id === holder)?.name || holder)}佩戴中</span>` : holder === girlId ? `<span class="art-badge is-ok">当前已佩戴</span>` : `<button class="gbtn gbtn-sm gbtn-primary" onclick="confirmSigilEquip('${girlId}','${sigil.id}')"><span>装备</span></button>`);
  }).join("") : '<p class="social-empty">暂无灵印库存，点击右上角「前往打造史诗灵印」即可现场制作。</p>'}</div></div>`;
  if (typeof showSmartOverlay === "function") return showSmartOverlay("选装流派灵印", body, { kind: "sigil-picker", girlId });
  showModal(`<h3>选择灵印</h3>${body}`);
}
async function confirmSigilEquip(girlId, sigilId) {
  if (!requireGame()) return;
  const epoch = Store.sessionEpoch;
  if (!await Store.mutate("sigil_equip", { girl_id: girlId, item_id: sigilId }) || epoch !== Store.sessionEpoch) return;
  if (typeof isSubmodalOpen === "function" && isSubmodalOpen()) refreshCultivationViews(girlId);
  else openGirl(girlId);
  renderTopbar();
  if (document.body.dataset.page === "page-squad") renderSquad();
  toast("灵印已装备，属性与被动已进入实战");
}
async function removeSigil(girlId) {
  if (!requireGame()) return;
  const epoch = Store.sessionEpoch;
  if (!await Store.mutate("sigil_remove", { girl_id: girlId }) || epoch !== Store.sessionEpoch) return;
  if (typeof isSubmodalOpen === "function" && isSubmodalOpen()) refreshCultivationViews(girlId);
  else openGirl(girlId);
  renderTopbar();
  if (document.body.dataset.page === "page-squad") renderSquad();
}
function confirmSigilSalvage(id) {
  if (!requireGame()) return;
  const sigil = ownedSigils().find(s => s.id === id);
  if (!sigil || sigilHolder(id)) return;
  if (!window.confirm(`确认分解 ${sigilName(sigil)}？可获得 ${SIGIL_DUST[sigil.quality]} 灵印粉尘。`)) return;
  salvageSigils(id);
}
function confirmLowSigilSalvage() {
  if (!requireGame()) return;
  const amount = ownedSigils().filter(s => s.quality === 1 && !sigilHolder(s.id)).length;
  if (!amount) return toast("没有可分解的未装备普通灵印");
  if (!window.confirm(`确认分解 ${amount} 枚未装备普通灵印？可获得 ${amount * 2} 灵印粉尘。`)) return;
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
    const canCraft = essence >= 40 && (SAVE.mats.sigil_dust || 0) >= 15 && SAVE.gold >= 800 && sigils.length < capacity;
    return `<div class="sigil-recipe" style="--sigil:${family.color}"><b>${family.name}</b><small>${family.effect}</small><span>${family.mat} ${essence}/40</span><button class="gbtn gbtn-sm" onclick="confirmSigilCraft('${id}')" ${canCraft ? "" : "disabled"}><span>打造史诗</span></button></div>`;
  }).join("");
  return `<section class="sigil-workshop"><div class="mode-card-head"><div><p class="social-kicker">六系核心 · 随机双词条</p><h3>灵印背包 ${sigils.length}/${capacity}</h3></div><button class="gbtn gbtn-sm" onclick="confirmLowSigilSalvage()" ${low ? "" : "disabled"}><span>分解未装备普通灵印</span></button></div><p class="mode-note">每枚有固定流派被动和两条随机属性。每位少女只装备一枚；拆下不消耗。打造额外需要粉尘15、金币800。</p><div class="sigil-recipes">${recipes}</div><div class="sigil-grid">${sigils.length ? sigils.map(sigil => sigilCard(sigil, `<button class="gbtn gbtn-sm" onclick="confirmSigilSalvage('${sigil.id}')"><span>分解 · ${SIGIL_DUST[sigil.quality]}粉尘</span></button>`)).join("") : '<p class="social-empty">去第五章六系裂隙寻找你的流派核心。</p>'}</div></section>`;
}

function chooseGirlTalent(id, talent) {
  if (!requireGame()) return;
  const own = SAVE.girls[id], spec = TALENTS[talent];
  if (!own || own.star < 3 || !spec || own.talent === talent) return;
  const cost = own.talent ? { gold: 1000, mat: 10 } : { gold: 500, mat: 5 };
  const rarity = GIRLS.find(g => g.id === id)?.rarity;
  const matKey = MAT_BY_RARITY[rarity];
  const body = `<div class="subm-body-pad"><div class="social-confirm"><p><b>${esc(spec.name)}</b>：${esc(spec.effect)}</p><p>${own.talent ? "切换专精" : "首次激活"}消耗 ${cost.gold} 金币与 ${MATS[matKey].name} ×${cost.mat}。</p></div><div class="modal-btns"><button class="gbtn" onclick="if(typeof isSubmodalOpen==='function'&&isSubmodalOpen())closeSubmodal();else openGirl('${id}')"><span>取消</span></button><button class="gbtn gbtn-primary" onclick="confirmGirlTalent('${id}','${talent}')"><span>确认激活</span></button></div></div>`;
  if (typeof showSmartOverlay === "function") return showSmartOverlay(`确认专精「${spec.name}」`, body);
  showModal(`<h3>确认选择「${spec.name}」</h3>${body}`);
}

async function confirmGirlTalent(id, talent) {
  if (!await Store.mutate("talent", { girl_id: id, item_id: talent })) return;
  if (typeof closeSubmodal === "function") closeSubmodal();
  refreshCultivationViews(id);
  toast(`已选择${TALENTS[talent].name}专精`);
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
  const girl = GIRLS.find(entry => entry.id === id), own = SAVE.girls[id];
  const step = growthStarStep(girl, own), mat = MAT_BY_RARITY[girl.rarity];
  const dedicated = !!cultivationRules()?.shards, shards = (own.shards || 0) + (dedicated ? 0 : growthDust(girl));
  const limit = growthStarMax();
  const factors = starGrowthFactors(id), nextFactors = step && starGrowthFactors(id,{...own,star:step.next});
  const radiance = cultivationRules()?.star_growth ? `<div class="growth-forecast-box" data-star-growth><b>星辉阶 ${factors.tier} · 生命／双攻／双防 ×${factors.radiance.toFixed(3)}${nextFactors ? ` → ×${nextFactors.radiance.toFixed(3)}` : ""}</b><p>速度 ×${factors.speed.toFixed(3)}${nextFactors ? ` → ×${nextFactors.speed.toFixed(3)}` : ""} · 自身培养收益 ×${factors.a.toFixed(3)} · 装配收益 ×${factors.b.toFixed(3)}</p><small>努力值产量 ×${factors.effort.toFixed(3)} · 喂经验 ×${factors.experience.toFixed(3)} · 突破金币及研训墨减免 ${Number(((1-factors.cost)*100).toFixed(2))}%</small></div>` : "";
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
  return `<section class="cultivation-star at-star-training" data-current-star="${own.star}"><div><h4>星级突破 · ${own.star}/${limit} 星 ${typeof atelierCrest === "function" ? atelierCrest(own.star) : ""}</h4><div class="star-grades" aria-hidden="true">${groups}</div>${step ? `<p>${dedicated ? "本卡专属碎片" : "碎片与可用尘"} ${shards}/${step.shards} · ${MATS[mat].name} ${SAVE.mats[mat] || 0}/${step.material}${step.awakening ? ` · 角色觉醒 ${own.awakening || 0}/${step.awakening} 阶` : ""}</p>` : "<p>已达到最高星级</p>"}</div><button type="button" class="gbtn gbtn-sm gbtn-gold" data-cultivation-action="star" onclick="starUp('${id}')" ${step?.ready ? "" : "disabled"}><span>${step ? `升至 ${step.next} 星` : "已满星"}</span></button>${forecastHtml}${typeof atelierMilestones === "function" ? atelierMilestones(id) : ""}</section>`;
}

function cultivationOptions(id) {
  const rules = cultivationRules(), own = SAVE.girls[id], girl = GIRLS.find(entry => entry.id === id);
  if (!girl || !rules || !own?.star) return [];
  const level = own.weapon_level || 0, awake = own.weapon_awake || 0, potential = own.potential || 0;
  const ore = SAVE.mats.forge_ore || 0, cores = SAVE.mats.weapon_core || 0, manuals = SAVE.mats.training_manual || 0;
  const levelCosts = Store.profile?.equipment?.level_costs || rules.weapon_ore;
  const mat = MAT_BY_RARITY[girl.rarity], matCount = SAVE.mats[mat] || 0;
  const options = [
    { action: "weapon_upgrade", label: level < levelCosts.length ? `强化至 +${level + 1}` : "专武已满级", detail: level < levelCosts.length ? `星锻矿 ${ore}/${levelCosts[level]}` : `强化 +${level}`, ready: level < levelCosts.length && ore >= levelCosts[level] },
    { action: "weapon_awaken", label: awake < rules.weapon_cores.length ? `专武觉醒 ${awake + 1} 阶` : "专武觉醒已满", detail: awake < rules.weapon_cores.length ? `觉醒棱芯 ${cores}/${rules.weapon_cores[awake]} · 专武 +${rules.weapon_level_gates[awake]} · 角色觉醒 ${rules.weapon_awakening_gates[awake]} 阶` : `${awake} 阶`, ready: awake < rules.weapon_cores.length && cores >= rules.weapon_cores[awake] && level >= rules.weapon_level_gates[awake] && (own.awakening || 0) >= rules.weapon_awakening_gates[awake] },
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
    <div class="cultivation-heading"><div><small>角色潜能 · ${potential}/${rules.potential_stars.length} 节点</small><h4>生命、攻击、防御 +${potential * rules.potential_per_node}%</h4></div><span class="potential-nodes" aria-hidden="true">${rules.potential_stars.map((_, index) => index < potential ? "◆" : "◇").join("")}</span></div>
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
  if (page === "page-codex" && typeof renderCodex === "function") renderCodex();
  if (page === "page-captain" && typeof renderCaptain === "function") renderCaptain();
  if (page === "page-home") renderGrowthSummary();
  renderTopbar();
  if (document.querySelector("#modal-mask:not(.hidden) [data-cultivation-card]")?.dataset.cultivationCard === id) {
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
  const g = GIRLS.find(x => x.id === id);
  if (!g) return;
  const own = SAVE.girls[id];
  if (!(own?.star > 0) && typeof openCodex === "function") return openCodex(id);
  if (own?.star && typeof openWorkshop === "function" && workshopRules()) return openWorkshop(id);
  const s = finalStats(id);
  const el = ELEM[g.elem], rar = RARITY[g.rarity];
  const shards = own?.shards || 0;
  const rageSkill = typeof growthSkill === "function" ? growthSkill(id) : { name: g.skills.skill.name, desc: g.skills.skill.desc };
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
          <div>怒气 · ${g.skills.skill.name}：${g.skills.skill.desc}</div>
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
    ${talentMarkup(id, own, matKey)}
    ${typeof awakeningDetailMarkup === "function" ? awakeningDetailMarkup(id, own) : ""}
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
  if (!requireGame()) return;
  const epoch = Store.sessionEpoch, own = SAVE.girls[id];
  if (!own?.star || own.star >= growthStarMax()) return;
  if (cultivationRules()?.shards && !growthStarStep(GIRLS.find(girl => girl.id === id), own)?.ready) return;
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
    for (const [item,values] of [['token',point.tokenRange],['gold',point.gold],[point.matKey,point.mat]]) {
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

let stageSkipPreference = {epoch:-1, skip:true};
function stageLaunchHTML(point, voyage, sweep) {
  if (stageSkipPreference.epoch !== Store.sessionEpoch) stageSkipPreference = {epoch:Store.sessionEpoch, skip:true};
  return `<div class="stage-launch${sweep ? ' has-sweep' : ''}">${sweep?.toggle || ''}<button type="button" class="gbtn gbtn-primary" ${voyage ? `data-voy-start="${esc(point.id)}"` : 'id="stage-start"'}><span>挑战</span><small>${point.cost} 体力</small></button>${sweep?.panel || ''}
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
  skip.onchange = () => {
    if (!skip.isConnected || epoch !== Store.sessionEpoch || !current()) return;
    stageSkipPreference.skip = skip.checked;
    prep.hidden = true; prep.replaceChildren(); delete launch.dataset.saveFailed;
    start.querySelector('span').textContent = '挑战'; updateStageRunLimits();
  };
  start.onclick = () => {
    if (!start.isConnected || epoch !== Store.sessionEpoch || !Store.ready() || document.body.dataset.page !== 'page-stage' || !current()) return;
    updateStageRunLimits();
    if (start.disabled || stageSquadHold(launch) || Store.mutationBusy) return;
    if (!skip.checked && prep.hidden) {
      if (typeof modeSquadPanel !== 'function') { toast('编队尚未就绪'); return; }
      delete modeSquadUI.selection.voyage;
      prep.innerHTML = modeSquadPanel('voyage'); prep.hidden = false;
      start.querySelector('span').textContent = '确认出战';
      prep.querySelector('[data-mode-slot]')?.focus({preventScroll:true});
      return;
    }
    begin(point.id);
  };
}

function stageStarConditions(point) {
  return `<p class="stage-stars"><b>星级条件</b><span>胜利 · 全员存活 · ${point.starRound} 回合内</span></p>`;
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
}

function legacyStageDetailHTML(point) {
  const best = stageStars(point.id);
  return `<article class="stage-brief"><header><strong>${esc(point.name)}</strong><span>${esc(point.type)} · Lv.${point.enemyLv}</span><span aria-label="最佳 ${best} 星">${starsHTML(best,12)}</span></header>
    ${stageLaunchHTML(point,false)}${stageStarConditions(point)}
    <h4>通关奖励</h4>${stageRewardRail(stageVictoryRewards(point),'通关奖励')}</article>`;
}

function renderModes() {
  if (!requireGame()) return;
  const body = document.getElementById("modes-body");
  const expedition = SAVE.expedition || { floor: 1, best: 0, route: "" };
  const weekly = SAVE.weekly_boss || { attempts: 0, best_damage: 0, cleared: false };
  const elemId = weekly.element;
  const elem = ELEM[elemId];
  const routeNames = { assault: "破阵路线", bastion: "守御路线", fortune: "寻宝路线" };
  const routeEffects = { assault: "本次全队攻击 +12%", bastion: "本次全队生命 +12%", fortune: "本次金币与代币奖励 +25%" };
  const stamina = SAVE.stamina || 0;
  const expeditionDone = expedition.floor > 10;
  const bondLabels = squadBondLabels(SAVE.squad);
  body.innerHTML = `<div class="mode-grid">
    <article class="mode-card expedition-card"><div class="mode-card-head"><div><p class="social-kicker">每周 10 层 · 路线增益</p><h3>星穹远征</h3></div><span>${expedition.week || weekly.week || "本周"}</span></div>
      <p class="mode-note">当前第 ${Math.min(expedition.floor,10)} / 10 层 · 本周最高 ${expedition.best || 0} 层 · 消耗 ${12 + Math.min(expedition.floor,10)} 体力。${Store.profile?.market ? `逐层胜利可领远征币（本层 ${Store.profile.market.expedition_base + Store.profile.market.expedition_per_floor * Math.min(expedition.floor,10)}）。<button class="social-refresh" onclick="openGameMarket('expedition')">远征商店 ›</button>` : "胜利奖励仅限游戏内资源。"}</p>
      <div class="route-choices" role="group" aria-label="远征路线">${Object.entries(routeNames).map(([key,name]) => `<button type="button" class="route-choice ${expedition.route === key ? "selected" : ""}" aria-pressed="${expedition.route === key}" onclick="chooseExpeditionRoute('${key}')"><b>${name}</b><small>${routeEffects[key]}</small></button>`).join("")}</div>
      ${typeof modeSquadPanel === "function" ? modeSquadPanel("expedition") : ""}<button type="button" class="gbtn gbtn-primary mode-start" onclick="startModeRun('expedition')" ${expeditionDone || !expedition.route || stamina < 12 + Math.min(expedition.floor,10) ? "disabled" : ""}><span>${expeditionDone ? "本周已通关" : !expedition.route ? "先选择本层路线" : stamina < 12 + Math.min(expedition.floor,10) ? "体力不足" : `挑战第 ${expedition.floor} 层`}</span><span class="sub">${expeditionDone ? "下周重置" : expedition.route ? routeEffects[expedition.route] : "胜利后推进一层，失败可重试"}</span></button></article>
    <article class="mode-card weekly-card"><div class="mode-card-head"><div><p class="social-kicker">每周 3 次 · 元素轮换</p><h3>星蚀巨像</h3></div><span class="boss-element" style="--element:${elem?.color || "#999"}">${elem?.name || "元素"}系</span></div>
      <p class="mode-note">本周首领 ${elem?.name || "元素"}系 · 已挑战 ${weekly.attempts || 0} / 3 次 · 最高伤害 ${(weekly.best_damage || 0).toLocaleString()}。击败可得金币与星屑，不发放站点额度。</p>
      <div class="weekly-reward"><span>击败奖励</span><b>金币 +500</b><b>星屑 ×8</b></div>
      ${typeof modeSquadPanel === "function" ? modeSquadPanel("weekly_boss") : ""}<button type="button" class="gbtn gbtn-primary mode-start" onclick="startModeRun('weekly_boss')" ${weekly.cleared || (weekly.attempts || 0) >= 3 || stamina < 20 ? "disabled" : ""}><span>${weekly.cleared ? "本周首领已击败" : (weekly.attempts || 0) >= 3 ? "本周次数用完" : stamina < 20 ? "体力不足" : `挑战首领 · ${3 - (weekly.attempts || 0)} 次剩余`}</span><span class="sub">每次消耗 20 体力</span></button></article>
    <article class="mode-card bond-card"><div class="mode-card-head"><div><p class="social-kicker">组合编队 · 实战生效</p><h3>队伍羁绊</h3></div><button class="gbtn gbtn-sm" onclick="nav('page-squad')"><span>调整阵容</span></button></div><div class="guild-members">${bondLabels.map(x => `<span>${esc(x)}</span>`).join("")}</div><p class="mode-note">同元素共鸣、相同定位协奏和四种元素齐备会分别强化属性；效果进入战斗与战力计算。</p></article>
  </div><p class="mode-help">每周一北京时间零点刷新远征与首领。远征与普通副本的战斗代币按实际奖励到账，不设每日上限。</p><button type="button" class="gbtn gbtn-sm" onclick="refreshModes()"><span>刷新玩法与公会</span></button>`;
}

async function startModeRun(id) {
  if (!requireGame() || battleRunning) return;
  const expedition = SAVE.expedition;
  const mode = GACHA_RUN_MODES[id];
  if (!mode) return;
  const cost = id === "expedition" ? 12 + expedition.floor : 20;
  const note = id === "expedition" ? `挑战第 ${expedition.floor} 层。失败保留当前层数，消耗本次体力。` : "首领 Lv42，每周最多挑战三次，撤退也计一次。请先调整元素和阵容。";
  showModal(`<h3>${mode.name}</h3><div class="social-confirm"><p>${esc(note)}</p><p>本次消耗 ${cost} 体力。</p></div><div class="modal-btns"><button class="gbtn" onclick="closeModal()"><span>返回</span></button><button class="gbtn gbtn-primary" onclick="closeModal();startBattle('${id}')"><span>确认挑战</span></button></div>`);
}
async function chooseExpeditionRoute(route) {
  if (!requireGame() || !["assault", "bastion", "fortune"].includes(route)) return;
  const result = await Store.mutate("expedition_route", { item_id: route });
  if (!result) return;
  renderModes();
}
async function refreshModes() {
  if (!Store.ready()) return;
  const epoch = Store.sessionEpoch;
  const data = await Store.refresh();
  if (!data || epoch !== Store.sessionEpoch || !Store.ready()) return;
  renderTopbar();
  if (document.body.dataset.page === "page-modes") renderModes();
}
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
  const girl = GIRLS.find(g => g.id === id), own = SAVE.girls[id];
  if (girl && own) showInventoryInfo(`${girl.name}碎片`, `用于角色合成与升星。解锁需要 ${RARITY[girl.rarity].shardToUnlock} 片，请在伙伴或图鉴中操作。`, own.shards || 0);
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
    const g = GIRLS.find(x => x.id === id);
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
}

/* ---------- 代币商店与异步竞技场 ---------- */
let socialViewVersion = 0;
let socialData = null;
let arenaTab = "ladder";
let lastArenaResult = null;
let lastArenaEpoch = -1;

async function loadSocial(page, render) {
  const version = ++socialViewVersion;
  const epoch = Store.sessionEpoch;
  const body = document.getElementById(page === "page-shop" ? "shop-body" : "arena-body");
  body.innerHTML = '<p class="social-empty" role="status">正在读取商店与玩家档案…</p>';
  try {
    const profile = await Store.refresh();
    if (!profile || version !== socialViewVersion || epoch !== Store.sessionEpoch || document.body.dataset.page !== page) return;
    const data = await Store.api(SITE.ep.social, "GET");
    if (version !== socialViewVersion || epoch !== Store.sessionEpoch || document.body.dataset.page !== page) return;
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
let arenaRankPage = 0;
let arenaHistoryFilter = "all";
let arenaRoomFilter = "all";
const arenaRankPageSize = 10;

function stopArenaPolling() {
  clearTimeout(arenaPollTimer);
  arenaPollTimer = null;
  arenaQueueVersion++;
}
function renderArena() {
  if (!requireGame()) return;
  stopArenaPolling();
  if (arenaViewEpoch !== Store.sessionEpoch) {
    arenaViewEpoch = Store.sessionEpoch;
    socialData = null;
    arenaQueue = null;
    arenaLobby = null;
    arenaRankPage = 0;
    arenaHistoryFilter = arenaRoomFilter = "all";
    ladderData = null;
  }
  syncArenaTabs();
  paintArenaSummary();
  if (arenaTab.startsWith("ladder")) return renderLadder();
  loadSocial("page-arena", paintArena);
}
function arenaOwnSquad() {
  return SAVE.squad.flatMap(id => SAVE.girls[id] ? [{ id, ...SAVE.girls[id] }] : []);
}
function paintArenaSummary() {
  if (arenaTab.startsWith("ladder")) { paintLadderSummary(); return; }
  const arena = SAVE.arena || { wins: 0, played: 0 };
  const leader = GIRLS.find(g => g.id === SAVE.squad[0]);
  document.getElementById("arena-summary").innerHTML = `<div class="arena-captain">
    ${leader ? `<img src="${leader.img}" alt="${leader.name}">` : '<span class="arena-emblem" aria-hidden="true">✦</span>'}
    <div><span class="social-kicker">我的竞技档案</span><strong>${esc(SITE_ACCOUNT?.name || "星霜旅人")}</strong><span>当前编队战力</span><b>${(SAVE.power || 0).toLocaleString()}</b></div></div>
    <div class="arena-metrics"><div><span>战力排名</span><b>${socialData?.power_rank || "未上榜"}</b></div><div><span>今日剩余</span><b>${Math.max(0, 5 - (SAVE.daily.arenaPlayed || 0))}<small> / 5</small></b></div><div><span>累计胜场</span><b>${arena.wins}<small> / ${arena.played}</small></b></div><div><span>累计胜率</span><b>${arena.played ? Math.round(arena.wins / arena.played * 100) + "%" : "—"}</b></div></div>
    <div class="arena-sidebar-squad"><span>当前出战阵容</span><div class="arena-squad">${arenaSquadHTML(arenaOwnSquad()) || '<p>尚未编队</p>'}</div></div>`;
}
function pickArenaTab(tab) {
  if (!["ladder", "ladder-board", "ladder-rewards", "ladder-records", "queue", "rooms", "power", "history"].includes(tab)) return;
  arenaTab = tab;
  renderArena();
}
function arenaSquadHTML(squad) {
  return (squad || []).map(own => {
    const girl = GIRLS.find(g => g.id === own.id);
    return girl ? `<span title="${girl.name} · Lv${own.level} · ${own.star}星"><img src="${girl.img}" alt="${girl.name}" loading="lazy"><small>Lv${own.level}</small></span>` : "";
  }).join("");
}
function syncArenaTabs() {
  document.querySelectorAll("[data-arena-tab]").forEach(b => {
    b.classList.toggle("active", b.dataset.arenaTab === arenaTab);
    b.setAttribute("aria-pressed", String(b.dataset.arenaTab === arenaTab));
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
  if (!Store.ready() || arenaTab !== "power") return;
  const board = arenaBoard(), pages = Math.max(1, Math.ceil(board.length / arenaRankPageSize));
  arenaRankPage = Math.max(0, Math.min(arenaRankPage, pages - 1));
  document.getElementById("arena-body").innerHTML = `<div class="arena-section-heading"><div><p class="social-kicker">星霜群英</p><h3>战力风云榜</h3><p>展示当前编队战力前 50 名</p></div><button type="button" class="social-refresh" onclick="renderArena()">刷新榜单</button></div>
    <div class="arena-podium">${board.slice(0, 3).map((entry, i) => {
      const leader = GIRLS.find(g => g.id === entry.squad?.[0]?.id);
      return `<button type="button" class="arena-podium-card podium-${i + 1}" onclick="${entry.user_id === Store.authUserId ? "nav('page-squad')" : `previewOpponent(${entry.user_id})`}" aria-label="第 ${i + 1} 名 ${esc(entry.name)}，查看阵容"><span class="arena-podium-place">0${i + 1}</span><span class="arena-podium-title">${["星霜之巅", "耀星之席", "逐光之席"][i]}</span>${leader ? `<img src="${leader.img}" alt="${leader.name}" loading="lazy">` : '<span class="arena-emblem" aria-hidden="true">✦</span>'}<strong>${esc(entry.name)}</strong><span>战力 <b>${entry.power.toLocaleString()}</b></span></button>`;
    }).join("")}</div><div class="arena-list-head"><p>我的战力排名 <b>${socialData?.power_rank || "未上榜"}</b></p><button type="button" class="social-refresh" onclick="locateArenaRank()">定位我的排名</button></div>
    <div class="arena-list">${board.slice(arenaRankPage * arenaRankPageSize, (arenaRankPage + 1) * arenaRankPageSize).map((entry, i) => {
    const id = Number(entry.user_id);
    const self = id === Store.authUserId;
    return `<article class="arena-row ${self ? "is-self" : ""}" ${self ? 'tabindex="-1" aria-label="我的排名"' : ""}><span class="arena-rank">${arenaRankPage * arenaRankPageSize + i + 1}</span><div class="arena-player"><strong>${esc(entry.name)}${self ? " · 我" : ""}</strong><p>战力 <b>${entry.power.toLocaleString()}</b></p><div class="arena-squad">${arenaSquadHTML(entry.squad)}</div></div><button class="gbtn gbtn-sm" onclick="${self ? "nav('page-squad')" : `previewOpponent(${id})`}"><span>${self ? "编队" : "查看阵容"}</span></button></article>`;
  }).join("") || '<p class="social-empty">暂时没有玩家的可用阵容，稍后刷新看看。</p>'}</div>
    <div class="arena-pagination"><button type="button" class="social-refresh" onclick="setArenaRankPage(${arenaRankPage - 1})" ${arenaRankPage === 0 ? "disabled" : ""}>上一页</button><span>第 ${arenaRankPage + 1} / ${pages} 页 · 当前展示 ${board.length} 人</span><button type="button" class="social-refresh" onclick="setArenaRankPage(${arenaRankPage + 1})" ${arenaRankPage + 1 >= pages ? "disabled" : ""}>下一页</button></div>
    <p class="social-note">战力综合当前编队的攻防、生命、速度、暴击与效果命中/抵抗；流派被动和技能搭配也会影响胜负。排行榜仅展示阵容，不能指定玩家发起对战。</p>`;
}
function setArenaRankPage(page) {
  if (!Number.isInteger(page)) return;
  arenaRankPage = page;
  paintArenaRanking();
}
function locateArenaRank() {
  const index = arenaBoard().findIndex(entry => entry.user_id === Store.authUserId);
  if (index < 0) return toast(socialData?.power_rank ? `你的战力排名为 ${socialData.power_rank}，当前榜单只展示前 50 名` : "保存出战阵容后即可参与战力排行");
  setArenaRankPage(Math.floor(index / arenaRankPageSize));
  const row = document.querySelector(".arena-row.is-self");
  row?.focus({ preventScroll: true });
  row?.scrollIntoView?.({ block: "nearest", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}
function setArenaHistoryFilter(filter) {
  if (!["all", "win", "loss", "draw"].includes(filter)) return;
  arenaHistoryFilter = filter;
  paintArenaHistory();
}
function paintArenaHistory() {
  if (!Store.ready() || arenaTab !== "history") return;
  const history = SAVE.arena?.history || [];
  const filtered = history.filter(m => arenaHistoryFilter === "all" || (arenaHistoryFilter === "win" ? m.win : arenaHistoryFilter === "draw" ? m.draw : !m.win && !m.draw));
  const total = history.reduce((sum, m) => sum + (Number(m.delta_quota) || 0), 0);
  document.getElementById("arena-body").innerHTML = `<div class="arena-section-heading"><div><p class="social-kicker">每场交锋 · 皆有回响</p><h3>我的战斗记录</h3><p>最近 ${history.length} 场 · ${history.filter(m => m.win).length} 胜 · 净变动 ${arenaDelta(total)}</p></div><button type="button" class="social-refresh" onclick="renderArena()">刷新战报</button></div>
    <div class="arena-filters" role="group" aria-label="战报结果筛选">${[["all", "全部"], ["win", "胜利"], ["loss", "惜败"], ["draw", "平局"]].map(([key, label]) => `<button type="button" class="social-refresh" aria-pressed="${arenaHistoryFilter === key}" onclick="setArenaHistoryFilter('${key}')">${label}</button>`).join("")}</div>
    <div class="arena-list">${filtered.map(m => {
      const id = /^[0-9a-f-]{36}$/i.test(m.id) ? m.id : "";
      return `<article class="arena-history"><strong class="${m.win ? "arena-win" : ""}">${m.win ? "胜利" : m.draw ? "平局" : "惜败"}</strong><div><span class="arena-record-label">我方编队 <span aria-hidden="true">⚔</span> 对手</span><b>${esc(m.name)}</b><p>${esc(new Date(m.played_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }))} · 北京时间</p><span class="arena-record-label">本场 ${m.stake_e} E · 已结算</span></div><b>${arenaDelta(m.delta_quota)}</b><button class="gbtn gbtn-sm" ${id ? "" : "disabled"} onclick="replayArena('${id}')"><span>看战报</span></button></article>`;
    }).join("") || `<div class="social-empty"><span class="arena-empty-emblem" aria-hidden="true">⚔</span><p>${history.length ? "最近的战报中没有此类结果。" : "你的第一场交锋，即将开启。"}</p>${history.length ? '<button class="social-refresh" onclick="setArenaHistoryFilter(\'all\')">查看全部战报</button>' : '<button class="gbtn gbtn-primary" onclick="pickArenaTab(\'queue\')"><span>前往匹配</span></button>'}</div>`}</div><p class="social-note">保留最近 10 场对战。回放使用当时的阵容和战斗记录，不消耗次数，也不会重复结算。</p>`;
}
function previewOpponent(id) {
  if (!requireGame()) return;
  const entry = socialData?.power_board?.find(x => x.user_id === id);
  if (!entry || id === Store.authUserId) return;
  const power = SAVE.power || 0;
  const compatible = power > 0 && Math.max(power, entry.power) * 5 <= Math.min(power, entry.power) * 6;
  showModal(`<h3>阵容对照</h3><div class="social-confirm"><div class="arena-comparison"><section><p class="social-kicker">对方阵容</p><h4>${esc(entry.name)}</h4><p>编队战力 <b>${entry.power.toLocaleString()}</b></p><div class="arena-squad arena-preview">${arenaSquadHTML(entry.squad)}</div></section><section><p class="social-kicker">我的阵容</p><h4>${esc(SITE_ACCOUNT?.name || "星霜旅人")}</h4><p>编队战力 <b>${power.toLocaleString()}</b></p><div class="arena-squad arena-preview">${arenaSquadHTML(arenaOwnSquad()) || "尚未编队"}</div></section></div><p class="arena-compare-note">${!power ? "先配置出战阵容，再来切磋吧。" : compatible ? "双方战力在可匹配范围内，技能与搭配也会影响胜负。" : "双方战力差超过较低方的 20%，暂不符合对战条件。"}</p><p>仅查看阵容。对战需双方主动匹配，或进入同一房间并分别准备。</p></div><div class="modal-btns"><button class="gbtn gbtn-sm" onclick="closeModal()"><span>返回排行榜</span></button><button class="gbtn gbtn-sm gbtn-primary" onclick="closeModal();nav('page-squad')"><span>调整我的编队</span></button></div>`);
}
function showArenaRules() {
  if (!requireGame()) return;
  if (arenaTab.startsWith("ladder")) { showLadderRules(); return; }
  showModal(`<h3>竞技场规则</h3><div class="arena-rules"><section><h4>01 · 选择对战方式</h4><p>随机匹配优先选择同金额、战力最接近的玩家；也可创建或加入公开房间，双方分别准备后开战。战力差不能超过较低方的 20%，等待不会放宽范围。</p></section><section><h4>02 · 出战阵容与次数</h4><p>随机匹配按入队时、房间按进入时保存阵容。两种模式合计每天最多 5 场，北京时间零点刷新。双方自动战斗，60 回合未分胜负判平局。</p></section><section><h4>03 · 余额与退出</h4><p>每场选择 1～5 E：胜利增加本场金额，失败扣除本场金额，平局退回预留余额。入队或确认房间准备时预留；创建和加入房间不扣款。</p><p>随机匹配等待最多 2 分钟，房间最多保留 5 分钟。开战前取消或超时会退款。离开页面不会立即取消排队或准备，仍可能开战。</p></section><section><h4>04 · 排行与战报</h4><p>战力榜展示当前编队前 50 名，可查看和对照阵容。排名不代表胜负，也不发放排名奖励。最近 10 场战报可重复观看，回放不再次扣款。</p></section></div><div class="modal-btns"><button class="gbtn gbtn-sm" onclick="closeModal()"><span>知道了</span></button></div>`);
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
  const limit = (SAVE.daily.arenaPlayed || 0) >= 5;
  const blocked = !socialData?.arena_enabled || !SAVE.squad.length || limit || available < arenaStake;
  const seconds = Math.min(120, Math.max(0, Math.ceil((arenaQueue.expire_at - Store.serverNow()) / 1000)));
  const leader = !waiting && GIRLS.find(g => g.id === SAVE.squad[0]);
  document.getElementById("arena-body").innerHTML = `<div class="arena-duel-banner"><div class="arena-duel-team">${leader ? `<img src="${leader.img}" alt="${leader.name}">` : '<span class="arena-emblem" aria-hidden="true">✦</span>'}<div><p class="social-kicker">${waiting ? "本场阵容已锁定" : "我的出战编队"}</p><h3>${esc(SITE_ACCOUNT?.name || "星霜旅人")}</h3><p>战力 <b>${(waiting ? arenaQueue.power : SAVE.power || 0).toLocaleString()}</b></p><span>${waiting ? "以入队时保存的阵容出战" : `${SAVE.squad.length} 位少女 · 准备交锋`}</span></div></div><span class="arena-versus" aria-hidden="true">VS</span><div class="arena-duel-target"><span class="arena-target-emblem" aria-hidden="true">◇</span><b>${waiting ? "寻找势均力敌的对手" : "下一位对手，静待相逢"}</b><span>同金额 · 战力差 ≤ 20%</span></div></div><div class="arena-queue">
    <div class="arena-queue-head"><div><p class="social-kicker">双方自愿 · 同金额匹配</p><h3>${waiting ? "正在等待对手" : "选择本场匹配金额"}</h3></div><div class="arena-available"><span>可用站点余额</span><b>${available.toFixed(4)} E</b></div></div>
    ${waiting ? `<div class="arena-wait" role="status"><strong>已预留 ${arenaQueue.stake_e} E</strong><p>${seconds > 0 ? `最多再等待 ${seconds} 秒` : "正在确认超时退款…"} · 使用入队时保存的阵容</p><p>入队战力 <b>${arenaQueue.power.toLocaleString()}</b> · 对手范围 <b>${arenaQueue.min_power.toLocaleString()}～${arenaQueue.max_power.toLocaleString()}</b></p><p>匹配成功后立即结算。取消需在匹配成功前生效。</p><button class="gbtn gbtn-primary" onclick="cancelArenaQueue()"><span>取消匹配并退款</span></button></div>` : `
    <div class="arena-stakes" role="group" aria-label="本场匹配金额">${[1,2,3,4,5].map(n => `<button type="button" aria-pressed="${arenaStake === n}" class="${arenaStake === n ? "selected" : ""}" onclick="setArenaStake(${n})"><b>${n}</b><span>E</span></button>`).join("")}</div>
    <div class="arena-terms"><p>本场获胜 <b>+${arenaStake} E</b> · 失败 <b>−${arenaStake} E</b> · 平局 <b>0 E</b></p><p>入队先预留 ${arenaStake} E；取消或 2 分钟未匹配成功，全额退回。预留金额暂不能用于站点消费。</p><p>离开页面不会立即退队，剩余等待时间内仍可匹配；不想继续请先取消。</p></div>
    ${arenaQueue.status === "cancelled" || arenaQueue.status === "expired" ? `<p class="arena-refunded" role="status">${arenaQueue.status === "expired" ? "匹配已超时" : "已取消匹配"}，${arenaQueue.stake_e} E 已退回站点余额。</p>` : ""}
    ${match ? `<div class="arena-last"><span>上场${match.win ? "胜利" : match.draw ? "平局" : "惜败"} · ${arenaDelta(match.delta_quota)}</span><button type="button" class="social-refresh" onclick="replayArena('${esc(match.id)}')">查看结果与战报</button></div>` : ""}
    <button class="gbtn gbtn-primary arena-join" ${blocked ? "disabled" : ""} onclick="confirmArenaQueue()"><span>${!socialData?.arena_enabled ? "匹配暂未开放" : limit ? "今日匹配次数已用完" : !SAVE.squad.length ? "请先编队" : available < arenaStake ? "可用余额不足" : `加入 ${arenaStake} E 匹配`}</span></button>`}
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
      arenaPollTimer = setTimeout(refreshArenaQueue, 3000);
    }
  } catch (e) {
    if (!current() || document.body.dataset.page !== "page-arena" || arenaTab !== "queue") return;
    document.getElementById("arena-body").innerHTML = `<div class="social-empty"><p>${esc(e.message)}</p><p>匹配状态保存在服务器，重新读取不会再次扣款。</p><button class="gbtn gbtn-sm" onclick="refreshArenaQueue()"><span>重新读取匹配</span></button></div>`;
  }
}
function confirmArenaQueue() {
  if (!requireGame() || arenaQueue?.status === "waiting") return;
  showModal(`<h3>确认加入匹配</h3><div class="social-confirm"><h4>本场 ${arenaStake} E</h4><p>胜利获得对方 ${arenaStake} E，失败损失自己 ${arenaStake} E。</p><p>确认后预留余额并锁定本场阵容，只匹配同金额、战力差不超过较低方 20% 的玩家。等待最多 2 分钟，取消或超时退回；离开页面仍可能匹配。</p></div><div class="modal-btns"><button class="gbtn gbtn-sm" onclick="closeModal()"><span>返回</span></button><button class="gbtn gbtn-sm gbtn-primary" onclick="joinArenaQueue(${arenaStake})"><span>确认入队</span></button></div>`);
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
  else if (Store.ready() && document.body.dataset.page === "page-arena" && arenaTab === "queue") refreshArenaQueue();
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
  const power = SAVE.power || 0;
  return power > 0 && Math.max(power, room.host_power) * 5 <= Math.min(power, room.host_power) * 6;
}
function arenaRoomCards(blocked) {
  const rooms = arenaLobby.rooms.filter(room => arenaRoomFilter !== "compatible" || arenaRoomCompatible(room));
  return rooms.map(room => {
    const compatible = arenaRoomCompatible(room);
    const entry = arenaBoard().find(player => player.user_id === room.host_id);
    const leader = GIRLS.find(girl => girl.id === entry?.squad?.[0]?.id);
    const roomID = /^[0-9a-f-]{36}$/i.test(room.id) ? room.id : "";
    return `<article class="room-row arena-opponent-card ${compatible ? "is-compatible" : ""}"><div class="arena-opponent-top"><span class="arena-room-badge">${compatible ? "战力相近" : "战力超出范围"}</span><span>1 / 2 人</span></div><div class="arena-opponent-portrait">${leader ? `<img src="${leader.img}" alt="${leader.name}" loading="lazy">` : '<span class="arena-emblem" aria-hidden="true">✦</span>'}</div><h4>${esc(room.host_name)} 的房间</h4><p>入场战力 <b>${room.host_power.toLocaleString()}</b></p><strong class="arena-room-stake">${room.stake_e} <small>E / 场</small></strong><p class="arena-room-note">双方准备后开战 · 加入不扣款</p><button class="gbtn gbtn-sm" ${blocked || !compatible || !roomID ? "disabled" : ""} onclick="confirmJoinRoom('${roomID}')"><span>${!compatible ? "战力差超过20%" : "进入房间"}</span></button></article>`;
  }).join("") || `<div class="social-empty"><span class="arena-empty-emblem" aria-hidden="true">◇</span><p>${arenaRoomFilter === "compatible" && arenaLobby.rooms.length ? "暂时没有战力相近的房间，可创建自己的房间等待对手。" : "暂时没有可加入的房间，创建一个等大家来吧。"}</p></div>`;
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
  const signature = JSON.stringify([arenaLobby, roomStake, remaining, socialData?.arena_enabled, arenaRoomFilter, SAVE.power]);
  if (body.querySelector(".room-lobby") && body.dataset.roomSignature === signature) {
    const timer = body.querySelector("[data-room-time]");
    if (timer) timer.textContent = Math.max(0, Math.ceil((own.expire_at - Store.serverNow()) / 1000));
    return;
  }
  body.dataset.roomSignature = signature;
  const blocked = !socialData?.arena_enabled || remaining === 0 || arenaLobby.queued || !SAVE.squad.length;
  let content;
  if (active) {
    const host = own.host_id === Store.authUserId;
    const ready = host ? own.host_ready : own.guest_ready;
    const members = [[own.host_name, own.host_power, own.host_ready, "房主"], [own.guest_name || "等待玩家加入", own.guest_power, own.guest_ready, "挑战者"]];
    content = `<div class="room-current"><div class="arena-queue-head"><div><p class="social-kicker">我的房间 · ${own.stake_e} E 对战</p><h3>双方准备后自动开战</h3></div><span><b data-room-time>${Math.max(0, Math.ceil((own.expire_at - Store.serverNow()) / 1000))}</b> 秒后关闭</span></div><div class="room-members">${members.map(m => `<article><span>${m[3]}</span><h4>${esc(m[0])}</h4><p>战力 ${m[1] ? m[1].toLocaleString() : "—"}</p><strong>${m[2] ? `已准备 · 已预留 ${own.stake_e} E` : "未准备 · 未扣款"}</strong></article>`).join("")}</div><p>阵容按进入房间时锁定。胜利 +${own.stake_e} E，失败 −${own.stake_e} E。任一方在开战前退出，房间关闭，已预留金额全额退回。</p><div class="modal-btns"><button class="gbtn" onclick="roomAction('room_leave','${esc(own.id)}')"><span>退出房间</span><span class="sub">开战前退出退款</span></button><button class="gbtn gbtn-primary" ${ready || !own.guest_id ? "disabled" : ""} onclick="confirmRoomReady()"><span>${ready ? "已准备，等待对方" : !own.guest_id ? "等待第二位玩家" : "准备对战"}</span><span class="sub">${ready ? `已预留 ${own.stake_e} E` : `确认后预留 ${own.stake_e} E`}</span></button></div></div>`;
  } else {
    content = `${own?.status === "cancelled" || own?.status === "expired" ? '<p class="arena-refunded">房间已关闭，双方已预留的金额均已退回。</p>' : ""}${own?.match ? `<div class="arena-last"><span>上场对战 ${arenaDelta(own.match.delta_quota)}</span><button class="social-refresh" onclick="replayArena('${esc(own.match.id)}')">查看战报</button></div>` : ""}<div class="room-create"><h3>创建公开房间</h3><div class="arena-stakes" role="group" aria-label="房间对战金额">${[1,2,3,4,5].map(n => `<button type="button" aria-pressed="${roomStake === n}" class="${roomStake === n ? "selected" : ""}" onclick="setRoomStake(${n})"><b>${n}</b><span>E</span></button>`).join("")}</div><button class="gbtn gbtn-primary" ${blocked ? "disabled" : ""} onclick="createArenaRoom()"><span>${arenaLobby.queued ? "请先取消随机匹配" : !socialData?.arena_enabled ? "对战暂未开放" : !remaining ? "今日对战次数已用完" : !SAVE.squad.length ? "请先编队" : "创建 " + roomStake + " E 房间"}</span><span class="sub">创建和加入均不扣款</span></button></div><div class="arena-list-head"><h3>寻找对手 <small>· ${arenaLobby.rooms.length} 个房间</small></h3><button class="social-refresh" onclick="refreshArenaRooms()">刷新大厅</button></div><div class="arena-filters" role="group" aria-label="房间筛选">${[["all", "全部房间"], ["compatible", "战力相近"]].map(([key, label]) => `<button type="button" class="social-refresh" aria-pressed="${arenaRoomFilter === key}" onclick="setArenaRoomFilter('${key}')">${label}</button>`).join("")}</div><div class="room-list arena-opponents">${arenaRoomCards(blocked)}</div>`;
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
    if (!document.hidden) arenaPollTimer = setTimeout(refreshArenaRooms, 5000);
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
  showModal(`<h3>进入房间</h3><div class="social-confirm"><h4>${esc(room.host_name)} 的房间</h4><p>战力 ${room.host_power.toLocaleString()} · 本场 ${room.stake_e} E</p><p>加入不扣款；双方分别确认准备后才进行余额对战。</p></div><div class="modal-btns"><button class="gbtn" onclick="closeModal()"><span>返回</span></button><button class="gbtn gbtn-primary" onclick="roomAction('room_join','${esc(id)}')"><span>进入房间</span></button></div>`);
}
function confirmRoomReady() {
  const room = arenaLobby?.room;
  if (!room || room.status !== "open" || !room.guest_id) return;
  showModal(`<h3>确认准备对战</h3><div class="social-confirm"><h4>本场 ${room.stake_e} E</h4><p>胜利 +${room.stake_e} E，失败 −${room.stake_e} E，平局退款。</p><p>确认后预留 ${room.stake_e} E。双方准备后立即结算，关闭页面也会生效。</p></div><div class="modal-btns"><button class="gbtn" onclick="closeModal()"><span>返回</span></button><button class="gbtn gbtn-primary" onclick="roomAction('room_ready','${esc(room.id)}')"><span>确认准备</span></button></div>`);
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
  if (typeof BAT !== "undefined" && BAT?.settled && BAT.arena === result && battleCurrent(BAT)) {
    showBattleScroll(BAT, {title, win:result.win, draw:result.draw, details, actions});
  } else {
    showModal(`<h3>${esc(title)}</h3>${details}<div class="modal-btns">${actions}</div>`);
  }
}
function showArenaResult(result) {
  if (!requireGame()) return;
  lastArenaResult = result;
  lastArenaEpoch = Store.sessionEpoch;
  if (result.ladder) { showLadderResult(result); return; }
  showArenaReceipt(result, `${result.win ? "对战胜利" : result.draw ? "对战平局" : "对战结束"}`,
    `<div class="social-confirm"><h4>${esc(result.name)}</h4><p>${result.win ? "你的队伍获胜，对方预留的余额已转入" : result.draw ? "60 回合未分胜负，双方预留金额已退回" : "对方队伍获胜，本场预留余额已转给对方"}</p><div class="arena-award">${arenaDelta(result.delta_quota)}<span>站点余额变动</span></div><p>本场金额 ${result.stake_e} E · ${result.report.rounds} 回合<br>余额已结算，重看战报不会再次扣款</p></div>`,
    `<button class="gbtn gbtn-sm" onclick="leaveArenaReplay()"><span>返回竞技场</span></button><button class="gbtn gbtn-sm gbtn-primary" onclick="watchArenaResult()"><span>观看战报</span></button>`);
}
async function replayArena(id) {
  if (!requireGame()) return;
  try {
    const result = await Store.api(SITE.ep.arenaReplay + "?request_id=" + encodeURIComponent(id), "GET");
    showArenaResult(result);
  } catch (e) { if (Store.ready()) toast(e.message); }
}
function watchArenaResult() {
  if (!requireGame() || lastArenaEpoch !== Store.sessionEpoch || !lastArenaResult) return;
  if (BAT?.arena) { BAT.abort = true; BAT = null; battleRunning = false; }
  if (battleRunning) return toast("请先结束当前副本");
  closeModal(true);
  const arena = lastArenaResult;
  resumeBattle({ id: arena.id, arena, result: arena.report, ready_at: Store.serverNow() + arena.report.duration_ms });
}
function leaveArenaReplay() {
  const ranked = lastArenaResult?.ladder;
  if (BAT?.arena) { BAT.abort = true; BAT = null; battleRunning = false; }
  closeModal(true); nav("page-arena");
  if (!ranked) pickArenaTab("queue");
}
