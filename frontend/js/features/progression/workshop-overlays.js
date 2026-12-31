/* === UI 体验重构扩展：编队工具、默认收起快捷升级、全套免跳页子弹窗 === */
let squadFilterState = { rarity: "ALL", role: "ALL", query: "" };
let wsSubmodalState = null, wsSubmodalPainting = false, heroQuickFeedBusy = false;
let workshopOverlayPending = null;

function setSquadFilter(key, val) {
  if (!Object.hasOwn(squadFilterState, key)) return;
  squadFilterState[key] = val;
  renderSquadRoster();
  document.getElementById('owned-list').scrollTop = 0;
}

function clearSquadFilterState() {
  squadFilterState = { rarity:'ALL', role:'ALL', query:'' };
  document.getElementById('squad-search-input').value = '';
  document.getElementById('owned-list').scrollTop = 0;
}

function resetSquadFilters() {
  clearSquadFilterState();
  renderSquadRoster();
}

function toggleSquadFilters(open = document.getElementById('squad-filter-sheet').hidden) {
  const sheet = document.getElementById('squad-filter-sheet');
  const trigger = document.getElementById('squad-filter-open');
  sheet.hidden = !open;
  trigger.setAttribute('aria-expanded', String(open));
  document.getElementById('owned-list').inert = open;
  (open ? sheet.querySelector('[aria-pressed=true]') || sheet.querySelector('[data-squad-rarity]') : trigger)?.focus({preventScroll:true});
}

async function autoBuildSquad() {
  if (!requireGame() || squadMutation?.epoch === Store.sessionEpoch) return;
  const squad = [...SAVE.squad];
  if (squad.length >= SQUAD_LIMIT) return toast("当前队伍已满，已保留现有阵容");
  const pool = GIRLS.filter(g => SAVE.girls[g.id]?.star > 0 && !squad.includes(g.id))
    .sort((a, b) => powerOf(b.id) - powerOf(a.id));
  const picked = pool.slice(0, SQUAD_LIMIT - squad.length).map(g => g.id);
  if (!picked.length) return toast("暂无可补位的伙伴");
  if (await persistSquad([...squad, ...picked])) toast(`已按战力补入 ${picked.length} 名伙伴，原有站位已保留`);
}

async function clearCurrentSquad() {
  if (!requireGame() || !SAVE.squad?.length) return;
  if (await persistSquad([])) toast("已清空当前预设队伍");
}

function computeHeroUpgradePlan(own, deltaLevels) {
  const rules = upgradeRules();
  if (!rules || !own?.star || own.level >= cardLevelLimit()) return null;
  const target = Math.min(cardLevelLimit(), own.level + deltaLevels);
  let remaining = -(own.exp || 0);
  for (let lv = own.level; lv < target; lv++) remaining += cardLevelCost(lv);
  const materials = {};
  for (const m of rules.materials) {
    const stock = SAVE.mats[m.id] || 0;
    if (!stock || remaining <= 0) continue;
    const take = Math.min(stock, Math.ceil(remaining / m.xp));
    if (take > 0) { materials[m.id] = take; remaining -= take * m.xp; }
  }
  if (!Object.keys(materials).length) return null;
  const est = upgradeEstimate(own, materials);
  return Object.keys(est.spent).length ? est : null;
}

function heroQuickUpgradeBarHTML(girl, own, cap, full) {
  const rules = upgradeRules();
  if (!rules) return "";
  const totalStock = rules.materials.reduce((s, m) => s + (SAVE.mats[m.id] || 0), 0);
  const totalXP = rules.materials.reduce((s, m) => s + (SAVE.mats[m.id] || 0) * m.xp, 0);
  const maxPlan = !full && totalStock ? computeHeroUpgradePlan(own, 150) : null;
  const p1 = !full && totalStock ? computeHeroUpgradePlan(own, 1) : null;
  const p5 = !full && totalStock ? computeHeroUpgradePlan(own, 5) : null;
  const p10 = !full && totalStock ? computeHeroUpgradePlan(own, 10) : null;
  if (document.querySelector('#page-cultivation.active')) {
    const books = rules.materials.map(m => `<button type="button" onclick="openMaterialSources('${m.id}')">${atelierIcon(m.id)}<b>${esc(atelierItem(m.id)?.name || m.id)}</b><span>持有 ${(SAVE.mats[m.id]||0).toLocaleString()}</span><small>+${upgradeMaterialXP(own,m).toLocaleString()} 经验</small></button>`);
    return `<section class="cp-books"><h4 class="cp-line">经验书卷</h4><div>${books.join('')}</div>
      <div class="xp-quick-btns cp-actions">${[p1,p5,p10,maxPlan].map((plan,index)=>`<button type="button" ${index===3?'class="primary" data-upgrade-max':''} onclick="quickHeroUpgrade(${[1,5,10,150][index]})" ${plan && !heroQuickFeedBusy?'':'disabled'}>${['升 1 级','升 5 级','升 10 级','最大'][index]}${plan?`<small>→ Lv.${plan.level}</small>`:''}</button>`).join('')}</div>
      <div class="cp-actions"><button type="button" class="primary" data-upgrade-open onclick="openUpgradePicker()" ${full?'disabled':''}>${full?'已达当前等级上限':'自选升级材料'}</button></div></section>`;
  }
  const stockSummary = rules.materials.map(m => `<span class="xp-mini-chip"><b>${esc(atelierItem(m.id)?.name || m.id)}</b><em>×${(SAVE.mats[m.id] || 0).toLocaleString()}</em></span>`).join("");
  return `<div class="xp-quick-card">
    <div class="xp-quick-top">
      <div><b>快捷跨级投喂</b><small>${full ? "已达当前船长等级上限" : totalStock ? `可用总经验 ${totalXP.toLocaleString()} · 最高可直达 Lv.${maxPlan?.level || own.level}` : "暂无经验书库存，可点击下方缺料补给"}</small></div>
      <button type="button" data-upgrade-open class="art-chip-btn" onclick="openUpgradePicker()" ${full ? "disabled" : ""}>📦 按书卷自选配料 ›</button>
    </div>
    <div class="xp-quick-btns" role="group" aria-label="一键跨级按钮">
      <button type="button" class="ws-command" onclick="quickHeroUpgrade(1)" ${!p1 || heroQuickFeedBusy ? "disabled" : ""}>升 1 级${p1 && p1.level > own.level ? ` <small>→Lv.${p1.level}</small>` : ""}</button>
      <button type="button" class="ws-command" onclick="quickHeroUpgrade(5)" ${!p5 || heroQuickFeedBusy ? "disabled" : ""}>升 5 级${p5 && p5.level > own.level ? ` <small>→Lv.${p5.level}</small>` : ""}</button>
      <button type="button" class="ws-command" onclick="quickHeroUpgrade(10)" ${!p10 || heroQuickFeedBusy ? "disabled" : ""}>升 10 级${p10 && p10.level > own.level ? ` <small>→Lv.${p10.level}</small>` : ""}</button>
      <button type="button" class="ws-command is-accent" onclick="quickHeroUpgrade(150)" ${!maxPlan || heroQuickFeedBusy ? "disabled" : ""}>⚡ 一键升至最高${maxPlan ? ` <small>→Lv.${maxPlan.level}</small>` : ""}</button>
    </div>
    <details class="xp-stock-drawer"><summary>书卷库存概览（共 ${totalStock.toLocaleString()} 册 · 默认收起）</summary><div class="xp-mini-strip">${stockSummary}</div></details>
  </div>`;
}

async function quickHeroUpgrade(levels) {
  const view = currentWorkshop(), own = SAVE?.girls[view?.id];
  if (!view || !own?.star || heroQuickFeedBusy || ![1,5,10,150].includes(levels)) return;
  const plan = computeHeroUpgradePlan(own, levels);
  if (!plan) return toast("经验书不足，可点击缺料补给获取");
  heroQuickFeedBusy = true;
  try {
    const prevLv = own.level;
    const result = await Store.mutate("card_feed", { girl_id: view.id, materials: plan.spent });
    if (result && view.epoch === Store.sessionEpoch && Store.ready()) {
      refreshCultivationViews(view.id);
      toast(`升级完成：Lv.${prevLv} → Lv.${SAVE.girls[view.id].level}`);
    }
  } finally {
    heroQuickFeedBusy = false;
    if (currentWorkshop() === view && visibleWorkshop()) paintWorkshop();
  }
}

function compactArtifactFeedBarHTML(tab, item, cfg = {}) {
  const options = artifactFeedOptions(tab);
  const preferred = options.find(o => o.count > 0 && !artifactIdentity(o.id)) || options.find(o => o.count > 0) || options[0];
  const selectedId = preferred?.id || "";
  const est = artifactFeedEstimate(tab, item, selectedId, 1), full = !item || item.level >= 150;
  const curPct = full ? 100 : Math.min(100, Math.round(100 * (item.xp || 0) / Math.max(1, est.needCurrent)));
  const gainPct = full || !est.opt.count ? 0 : est.level > item.level ? 100 - curPct : Math.min(100 - curPct, Math.round(100 * est.gain / Math.max(1, est.needCurrent)));
  const tiles = options.filter(o => !artifactIdentity(o.id) || o.count > 0), stock = est.opt.count, max = Math.min(10000, stock), minimum = stock ? 1 : 0;
  const disabled = full || !stock;
  return `<div class="art-feed-box is-compact-feed" data-feed-bar="${tab}">
    <div class="art-feed-head">
      <div class="art-feed-lv"><strong>Lv.${item?.level || 1}</strong><small>/ 150</small><span class="art-feed-proj" data-feed-proj>${full ? "已满级" : !stock ? "暂无强化石/材料" : est.level > item.level ? `预计 → Lv.${est.level} (+${est.level - item.level})` : `单次 +${est.gain.toLocaleString()} EXP`}</span></div>
      <span class="art-feed-xp" data-feed-xp-text>${full ? "MAX" : `${(item.xp || 0).toLocaleString()} / ${est.needCurrent.toLocaleString()} 经验`}</span>
    </div>
    <div class="art-xp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${full ? 1 : est.needCurrent}" aria-valuenow="${full ? 1 : item.xp || 0}">
      <i class="art-xp-fill" style="width:${curPct}%"></i>
      <i class="art-xp-gain" data-feed-gain-bar style="left:${curPct}%;width:${gainPct}%"></i>
    </div>
    <div class="art-feed-compact-row">
      <div class="art-preset-group" role="group" aria-label="快捷配平并强化">
        <button type="button" class="art-preset-btn" onclick="quickArtifactAutoFeed('${tab}',1)" ${disabled ? "disabled" : ""}>⚡ +1级</button>
        <button type="button" class="art-preset-btn" onclick="quickArtifactAutoFeed('${tab}',5)" ${disabled ? "disabled" : ""}>⚡ +5级</button>
        <button type="button" class="art-preset-btn" onclick="quickArtifactAutoFeed('${tab}',10)" ${disabled ? "disabled" : ""}>⚡ +10级</button>
        <button type="button" class="art-preset-btn" onclick="presetArtifactFeed('${tab}',150)" ${disabled ? "disabled" : ""}>配满</button>
      </div>
      <button type="button" class="art-feed-current" ${cfg.selectAttr || ""} value="${esc(selectedId)}" aria-expanded="false" aria-controls="artifact-feed-choices-${tab}" onclick="toggleArtifactFeedChoices('${tab}')"><span data-feed-current-name>当前：${esc(selectedId ? artifactFeedShortName(selectedId) : "暂无材料")}</span><output data-feed-count-output>×${minimum}</output><small data-feed-toggle-label>展开材料</small></button>
      <div class="art-feed-submit">${cfg.submitHtml || ""}</div>
    </div>
    <div id="artifact-feed-choices-${tab}" class="art-feed-drawer" data-feed-choices hidden>
      <div class="art-feed-strip" role="group" aria-label="选择升级材料">${tiles.map(o => `<button type="button" class="art-feed-tile ${o.count > 0 ? "has-stock" : "is-empty"} ${o.id === selectedId ? "is-selected" : ""}" data-feed-tile="${esc(o.id)}" aria-pressed="${o.id === selectedId}" onclick="pickArtifactFeedTile('${tab}',this.dataset.feedTile)" ${full || !o.count ? "disabled" : ""}><span class="art-tile-icon">${artifactFeedTileIcon(tab, o.id)}<em>×${o.count.toLocaleString()}</em></span><b>${esc(artifactFeedShortName(o.id))}</b><small>+${o.xp.toLocaleString()} EXP</small></button>`).join("")}</div>
      <div class="art-feed-form">
        <label class="art-feed-slider" for="artifact-feed-count-${tab}"><span>自选投入数量</span><input id="artifact-feed-count-${tab}" ${cfg.inputAttr || ""} type="range" min="${minimum}" max="${max}" step="1" value="${minimum}" aria-valuetext="选入 ${minimum} 件，持有 ${stock} 件" oninput="syncArtifactFeedBar('${tab}')" ${disabled ? "disabled" : ""}></label>
        <div class="art-feed-stepper">${[-10, -1, 1, 10].map(delta => `<button type="button" class="art-step-btn" data-feed-delta="${delta}" onclick="stepArtifactFeed('${tab}',${delta})" ${disabled || delta < 0 || max === 1 ? "disabled" : ""}>${delta > 0 ? "+" : ""}${delta}</button>`).join("")}</div>
      </div>
      ${cfg.hint ? `<small class="art-feed-hint">${esc(cfg.hint)}</small>` : ""}
    </div>
  </div>`;
}

function quickArtifactAutoFeed(tab, levels) {
  const options = artifactFeedOptions(tab);
  const stone = options.find(o => o.count > 0 && !artifactIdentity(o.id)) || options.find(o => o.count > 0);
  if (!stone) return toast("暂无可用强化石或经验储备");
  pickArtifactFeedTile(tab, stone.id);
  presetArtifactFeed(tab, levels);
  const { root } = artifactFeedControlsDOM(tab);
  const submitBtn = root?.querySelector(".art-feed-submit button:not(:disabled)");
  if (submitBtn) submitBtn.click();
}

function isSubmodalOpen() {
  const mask = document.getElementById("ws-submodal-mask");
  return Boolean(wsSubmodalState && mask && !mask.classList.contains("hidden"));
}

function closeSubmodal(restoreFocus = true) {
  const opener = wsSubmodalState?.opener;
  wsSubmodalState = null;
  const mask = document.getElementById("ws-submodal-mask"), card = document.getElementById("ws-submodal");
  if (mask) mask.classList.add("hidden");
  if (card) card.innerHTML = "";
  if (restoreFocus && opener?.isConnected) opener.focus({preventScroll:true});
}

function openSubmodal(cfg = {}) {
  if (!Store.ready()) return;
  const mask = document.getElementById("ws-submodal-mask"), card = document.getElementById("ws-submodal");
  if (!mask || !card) return;
  const prevScroll = isSubmodalOpen() && card.dataset.kind === cfg.kind && card.dataset.mode === (cfg.mode || "") ? card.querySelector(".subm-scroll")?.scrollTop || 0 : 0;
  const prior = isSubmodalOpen() ? wsSubmodalState : null;
  wsSubmodalState = { ...(prior?.kind === cfg.kind ? prior : {}), ...cfg, opener:prior?.opener || document.activeElement, epoch: Store.sessionEpoch };
  card.dataset.size = cfg.size || "lg";
  card.dataset.kind = cfg.kind || "overlay";
  card.dataset.mode = cfg.mode || "";
  const tabsHtml = Array.isArray(cfg.tabs) && cfg.tabs.length ? `<nav class="subm-tabs" aria-label="子弹窗功能切换">${cfg.tabs.map(t => `<button type="button" class="subm-tab ${t.active ? "is-active" : ""}" aria-pressed="${!!t.active}" onclick="${t.onclick}">${t.label}</button>`).join("")}</nav>` : "";
  card.innerHTML = `<header class="subm-head">
    <div class="subm-title-wrap">${cfg.kicker ? `<small class="subm-kicker">${esc(cfg.kicker)}</small>` : ""}<h3 id="ws-submodal-title">${esc(cfg.title || "快捷操作")}</h3>${cfg.subtitle ? `<p class="subm-subtitle">${esc(cfg.subtitle)}</p>` : ""}</div>
    <div class="subm-head-right">${tabsHtml}<button type="button" class="subm-close" onclick="closeSubmodal()" aria-label="关闭子弹窗" title="关闭 (Esc)">×</button></div>
  </header>${cfg.topStrip || ""}<div class="subm-scroll">${cfg.body || ""}</div>${cfg.footer ? `<footer class="subm-footer">${cfg.footer}</footer>` : ""}`;
  mask.classList.remove("hidden");
  mask.onclick = event => { if (event.target === mask) closeSubmodal(); };
  window.UI?.enhanceContainer?.(card);
  const sc = card.querySelector(".subm-scroll");
  if (sc && prevScroll) sc.scrollTop = prevScroll;
  card.querySelector('input[type="search"],button:not(:disabled)')?.focus({preventScroll:true});
}

document.addEventListener("keydown", event => {
  if (!isSubmodalOpen() || document.querySelector('dialog[open]')) return;
  if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); closeSubmodal(); }
  if (event.key === "Tab") {
    const card = document.getElementById("ws-submodal");
    const nodes = [...card.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]')].filter(node => !node.closest('[hidden]'));
    const first = nodes[0], last = nodes.at(-1);
    if (event.shiftKey && (document.activeElement === first || !card.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || !card.contains(document.activeElement))) { event.preventDefault(); first?.focus(); }
  }
}, true);

async function workshopOverlayMutation(action, fields, done) {
  if (!Store.ready() || workshopOverlayPending?.epoch === Store.sessionEpoch) return null;
  const pending = workshopOverlayPending = {epoch:Store.sessionEpoch};
  try {
    const result = await Store.mutate(action, fields);
    if (!result || pending.epoch !== Store.sessionEpoch || !Store.ready()) return null;
    done?.(result);
    return result;
  } finally { if (workshopOverlayPending === pending) workshopOverlayPending = null; }
}

function showSmartOverlay(title, body, meta = {}) {
  openSubmodal({ title, kicker: meta.kicker || "QUICK OVERLAY · 免跳页窗口", body, size: meta.size || "md", kind: meta.kind || "overlay", ...meta });
}

function openArtifactSubmodal(girlId, kind = "gems", slot = 1, mode = "equip") {
  if (!requireGame() || window.HarborAccess?.feature(kind) === false || !SAVE.girls[girlId]?.star || !["gems", "chips", "curios"].includes(kind)) return;
  wsSubmodalPainting = true;
  try {
    if (!visibleWorkshop() || currentWorkshop()?.id !== girlId) openWorkshop(girlId, kind);
    const view = currentWorkshop();
    if (!view) return;
    if (view.tab!==kind || view.slot!==Number(slot)) {
      view.item="";
      delete view.gemMode;
    }
    view.tab = kind;
    view.slot = kind === "curios" ? 1 : (Number(slot) || view.slot || 1);
    view.inventoryOpen = false;
    paintWorkshop();
    wsSubmodalState = {
      ...(wsSubmodalState?.kind === kind && wsSubmodalState?.girlId === girlId ? wsSubmodalState : {}),
      kind, girlId, slot: view.slot, mode,
      invOwnedOnly: wsSubmodalState?.invOwnedOnly ?? true,
      invTier: wsSubmodalState?.invTier || "all",
      invQuery: wsSubmodalState?.invQuery || ""
    };
    renderArtifactSubmodalContent();
  } finally { wsSubmodalPainting = false; }
}

function switchArtifactSubmodalMode(mode) {
  if (!isSubmodalOpen() || !["gems", "chips", "curios"].includes(wsSubmodalState?.kind)) return;
  wsSubmodalState.mode = mode;
  renderArtifactSubmodalContent();
}

function switchArtifactSubmodalSlot(slot) {
  if (!isSubmodalOpen() || !["gems", "chips"].includes(wsSubmodalState?.kind)) return;
  openArtifactSubmodal(wsSubmodalState.girlId, wsSubmodalState.kind, Number(slot) || 1, wsSubmodalState.mode || "equip");
}

// Reuse the existing operation controls so changes to counts and prices keep their handlers.
function cultivationManagementTabs() {
  const suite = document.querySelector('#ws-submodal .subm-manage-ops [data-artifact-management]');
  if (!suite) return;
  const cards = [...suite.querySelectorAll(':scope > .art-mgmt-card')];
  const panels = cards.filter(card => {
    if (!card.querySelector('[data-chip-payment],[data-curio-draw]')) return true;
    card.remove(); // Draws are already available in the dedicated summon tab.
    return false;
  });
  if (panels.length < 2) return;
  const nav = document.createElement('nav');
  nav.className = 'cp-management-tabs';
  nav.setAttribute('aria-label','工坊操作');
  const select = index => {
    wsSubmodalState.operation = index;
    panels.forEach((panel,i) => {
      panel.hidden = i !== index;
      nav.children[i].setAttribute('aria-pressed',String(i === index));
    });
  };
  panels.forEach((panel,index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'art-preset-btn';
    button.textContent = panel.querySelector('h4')?.textContent || '操作 ' + (index + 1);
    button.onclick = () => select(index);
    nav.append(button);
  });
  panels[0].before(nav);
  select(panels[wsSubmodalState.operation] ? wsSubmodalState.operation : 0);
}

function renderArtifactSubmodalContent() {
  const st = wsSubmodalState, view = currentWorkshop();
  if (!st || !view || !["gems", "chips", "curios"].includes(st.kind)) return;
  const kind = st.kind, girl = GIRLS_BY_ID.get(view.id), own = SAVE.girls[view.id];
  if (!view._cachedSubmodalParts || view._cachedSubmodalParts.tab !== kind || view._cachedSubmodalParts.slot !== view.slot) {
    wsSubmodalPainting = true; try { paintWorkshop(); } finally { wsSubmodalPainting = false; }
  }
  const parts = view._cachedSubmodalParts || { inventory: [], management: [], actions: [] };
  const label = { gems: "宝石星环", chips: "芯片矩阵", curios: "奇物圣匣" }[kind];
  const slotMetas = workshopSlotMetaList(view, own);
  const topStrip = slotMetas.length ? `<div class="subm-slot-bar" role="tablist" aria-label="快速切换槽位">${slotMetas.map(m => `<button type="button" class="subm-slot-pill ${m.open ? "" : "is-closed"} ${m.hasItem ? "is-filled" : ""} ${view.slot === m.slot ? "is-active" : ""}" ${m.quality ? `data-artifact-quality="${esc(m.quality)}"` : ""} onclick="switchArtifactSubmodalSlot(${m.slot})"><b>${m.slot}${kind === "gems" ? "孔" : "槽"}</b><small>${m.locked ? "🔒" : ""}${esc(m.short)}</small></button>`).join("")}<button type="button" class="subm-slot-pill is-auto" onclick="autoEquipHeroArtifacts('${view.id}','${kind}')">⚡ 一键填满空位</button></div>` : "";
  const tabs = [
    { label: "选装对比", active: st.mode === "equip", onclick: "switchArtifactSubmodalMode('equip')" },
    { label: "工坊管理", active: st.mode === "manage", onclick: "switchArtifactSubmodalMode('manage')" },
    { label: "召唤", active: st.mode === "draw", onclick: "switchArtifactSubmodalMode('draw')" }
  ];
  if (kind==="gems" && st.mode!=="draw" && typeof renderGalleryGems==="function" &&
      document.querySelector("#page-cultivation.active") && gemRules() && parts.management.some(html=>html.includes("data-artifact-management"))) {
    return renderGalleryGems(st,view,parts,slotMetas,tabs);
  }
  let body = "";
  if (st.mode === "equip") {
    const compare = workshopCompareMarkup(view, own);
    const info = kind === "curios" ? null : workshopSlotInfo(view);
    const quickBtns = kind === "gems" && info && !info.open
      ? `<button type="button" class="ws-command is-accent" onclick="workshopSlotAction('gem_socket')" ${info.canSocket ? "" : "disabled"}>⚡ 就地开启第 ${view.slot} 孔（${info.cost.star}星 · ${info.cost.gold}金币）</button>`
      : `<button type="button" class="ws-command is-accent" onclick="equipInArtifactSubmodal(false)" ${compare.canEquip ? "" : "disabled"}>⚡ 装入当前槽位</button>
         <button type="button" class="ws-command" onclick="equipInArtifactSubmodal(true)" ${compare.canEquip ? "" : "disabled"}>✓ 装入并关闭</button>
         ${workshopQuickSlotOps(view, own)}`;
    const filterBar = `<div class="subm-filter-bar">
      <input type="search" class="subm-search" value="${esc(st.invQuery || "")}" placeholder="搜索名称、词条或属性…" oninput="filterSubmodalInventory('query',this.value)">
      <div class="art-preset-group">
        <button type="button" class="art-preset-btn" data-subm-owned="1" aria-pressed="${!!st.invOwnedOnly}" onclick="setSubmodalInvFilter('owned',true)">仅看有库存</button>
        <button type="button" class="art-preset-btn" data-subm-owned="0" aria-pressed="${!st.invOwnedOnly}" onclick="setSubmodalInvFilter('owned',false)">全部图谱</button>
      </div>
      <div class="art-preset-group">
        ${[["all", "全部品质"], ["mythic", "神话+"], ["legend", "红·橙"], ["epic", "金·紫"], ["common", "蓝·绿·白"]].map(([k, n]) => `<button type="button" class="art-preset-btn" data-subm-tier="${k}" aria-pressed="${(st.invTier || "all") === k}" onclick="setSubmodalInvFilter('tier','${k}')">${n}</button>`).join("")}
      </div>
      <output data-subm-inv-count class="art-pill-meta"></output>
    </div>`;
    body = `<div class="subm-equip-wrap">${compare.html}<div class="subm-primary-ops">${quickBtns}</div>${filterBar}<div class="subm-bag-stage" data-subm-bag>${parts.inventory.join("").replace(/onclick="openArtifactDraw\([^)]*\)"/g, "onclick=\"switchArtifactSubmodalMode('draw')\"")}</div><p data-subm-empty class="art-empty-inline" hidden>没有符合当前筛选的库存物品，可切换「全部图谱」或点上方「✦ 免跳页召唤」直接抽取。</p></div>`;
  } else if (st.mode === "manage") {
    body = `<div class="subm-manage-grid"><div class="subm-manage-bag"><div class="art-sec-head"><h5>点选要分解 / 转码 / 聚合的库存</h5><span class="art-pill-meta">已穿戴装备自动保护</span></div><div data-subm-bag>${parts.inventory.join("")}</div></div><div class="subm-manage-ops">${parts.management.join("")}</div></div>`;
  } else {
    body = `<div class="cp-draw"><div class="cp-draw-scene">${cultivationIcon(kind)}<b>${label}</b></div>${buildSubmodalDrawMarkup(kind, view)}</div>`;
  }
  openSubmodal({
    kind, girlId: view.id, slot: view.slot, mode: st.mode, size: "xl",
    kicker: `${girl.name} · ${label}`,
    title: `${label} · ${st.mode === "equip" ? "装配" : st.mode === "manage" ? "工坊管理" : "召唤"}`,
    tabs, topStrip:st.mode === "draw" ? "" : topStrip, body
  });
  if (st.mode === "equip") applySubmodalInventoryFilters();
  if (st.mode === "manage" && document.querySelector('#page-cultivation.active')) cultivationManagementTabs();
}

function setSubmodalInvFilter(key, val) {
  if (!wsSubmodalState) return;
  if (key === "owned") wsSubmodalState.invOwnedOnly = !!val;
  if (key === "tier") wsSubmodalState.invTier = val || "all";
  document.querySelectorAll("[data-subm-owned]").forEach(b => b.setAttribute("aria-pressed", String((b.dataset.submOwned === "1") === !!wsSubmodalState.invOwnedOnly)));
  document.querySelectorAll("[data-subm-tier]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.submTier === (wsSubmodalState.invTier || "all"))));
  applySubmodalInventoryFilters();
}

function filterSubmodalInventory(_, query) {
  if (!wsSubmodalState) return;
  wsSubmodalState.invQuery = query || "";
  applySubmodalInventoryFilters();
}

function applySubmodalInventoryFilters() {
  const host = document.querySelector("#ws-submodal [data-subm-bag]");
  if (!host || !wsSubmodalState) return;
  const q = (wsSubmodalState.invQuery || "").trim().toLowerCase();
  const ownedOnly = !!wsSubmodalState.invOwnedOnly, tier = wsSubmodalState.invTier || "all";
  const tierMap = { mythic: ["stellar", "galaxy", "apocalypse", "chaos", "origin"], legend: ["red", "orange"], epic: ["gold", "purple"], common: ["blue", "green", "white", ""] };
  const buttons = [...host.querySelectorAll(".ws-inventory>button,.curio-bag>button")];
  buttons.forEach(btn => {
    const em = btn.querySelector("em,strong")?.textContent || "";
    const cnt = Number(em.replace(/[^\d]/g, "")) || 0;
    const qk = btn.dataset.artifactQuality || "";
    const okText = !q || (btn.dataset.query || btn.textContent).toLowerCase().includes(q);
    const okOwn = !ownedOnly || Number(btn.dataset.stock ?? cnt) > 0 || btn.classList.contains("is-selected");
    const okTier = tier === "all" || (btn.dataset.stock!==undefined ? qk===tier : (tierMap[tier] || []).includes(qk));
    btn.hidden = !(okText && okOwn && okTier);
  });
  const vis = buttons.filter(b => !b.hidden).length;
  const out = document.querySelector("#ws-submodal [data-subm-inv-count]");
  if (out) out.textContent = `${vis} / ${buttons.length} 项`;
  const empty = document.querySelector("#ws-submodal [data-subm-empty]");
  if (empty) empty.hidden = vis > 0;
  if (host.closest(".jewel-bag")) syncGalleryBag(buttons);
}

async function equipInArtifactSubmodal(closeAfter) {
  const view = currentWorkshop();
  if (!view || !["gems", "chips", "curios"].includes(view.tab) || !workshopCompareMarkup(view,SAVE.girls[view.id]).canEquip) return;
  const overlay = wsSubmodalState, slot = view.slot;
  const result = view.tab === "curios" ? await curioAction("equip")
    : view.tab === "chips" && chipWorkshopAvailable() ? await chipAction("equip")
    : await workshopSlotAction(view.tab === "gems" ? "gem_equip" : "chip_equip");
  if (!result || view !== currentWorkshop() || view.slot !== slot || wsSubmodalState?.kind !== overlay?.kind || wsSubmodalState?.girlId !== overlay?.girlId) return;
  if (closeAfter) closeSubmodal(); else refreshWorkshopSubmodal();
}

function buildSubmodalDrawMarkup(kind, view) {
  const loot = Array.isArray(wsSubmodalState?.lastLoot) ? wsSubmodalState.lastLoot : [];
  const lootHtml = loot.length ? `<div class="art-mgmt-card subm-loot-box"><div class="art-sec-head"><h4>本次召唤收获（点击可直接选入/装配）</h4><span class="art-pill-meta">共 ${loot.reduce((s, x) => s + (x.quantity || x.count || 1), 0)} 件</span></div><div class="subm-loot-grid">${loot.map(entry => {
    const id = entry.item_id;
    const name = artifactMaterialName(id);
    return `<button type="button" class="subm-loot-item" onclick="submodalEquipLoot('${esc(kind)}','${esc(id)}')">${artifactFeedTileIcon(kind, id)}<span><b>${esc(name)}</b><small>×${entry.quantity || entry.count || 1} · 点击选入槽位</small></span></button>`;
  }).join("")}</div></div>` : "";
  if (kind === "curios") {
    return `<div class="subm-draw-stage">${curioDrawPanel()}${lootHtml}</div>`;
  }
  const ore = SAVE.mats.forge_ore || 0, orePrice = workshopRules()?.ticket_ore || 20;
  const ticketKey = kind === "gems" ? "gem_ticket" : "chip_ticket", ticketCnt = SAVE.mats[ticketKey] || 0;
  const tokenPrice = workshopRules()?.draw_token || 60, free = artifactFreeToday(ticketKey);
  const exchangeCard = `<div class="art-mgmt-card"><div class="art-sec-head"><h4>星锻矿兑换召唤券</h4><span class="art-pill-meta">星锻矿 ×${ore.toLocaleString()} · 每张需 ${orePrice} 矿</span></div><div class="ws-actions"><button type="button" class="ws-command" onclick="submodalConvertTicket('${ticketKey}')" ${ore < orePrice ? "disabled" : ""}>⚒️ 兑换 1 张${kind === "gems" ? "宝石" : "芯片"}券</button></div></div>`;
  if (kind === "chips" && typeof chipDrawPanel === "function") {
    return `<div class="subm-draw-stage">${chipDrawPanel("submodal")}${exchangeCard}${lootHtml}</div>`;
  }
  const buttons=[1,10].map(n=>{const quote=artifactDrawQuote(ticketKey,n,tokenPrice);return `<button type="button" class="ws-command" data-submodal-draw="${n}" onclick="submodalDrawArtifact('gems',${n},'auto')" ${!quote.available?'disabled':''}>${n===1?'单抽':'十连'} · ${quote.amount}${quote.resource==='ticket'?'宝石券':'代币'}</button>`;}).join('');
  return `<div class="subm-draw-stage"><div class="art-mgmt-card"><div class="art-sec-head"><h4>宝石星匣共鸣召唤</h4><span class="art-pill-meta">宝石券 ×${ticketCnt.toLocaleString()} · 代币 ${(SAVE.token || 0).toLocaleString()}</span></div><p class="art-note">新宝石进入背包后可直接镶嵌。免费单抽独立保留；券够整批用券，否则整批用代币。</p><div class="ws-actions"><button type="button" class="ws-command is-accent" onclick="${free === null ? "syncSubmodalDraw()" : "submodalDrawArtifact('gems',1,'free')"}" ${free === false ? "disabled" : ""}>${free === null ? "同步今日免费次数" : free ? "✦ 今日免费单抽" : "今日免费已领"}</button>${buttons}</div></div>${exchangeCard}${lootHtml}</div>`;
}

async function submodalDrawArtifact(kind, count, method = 'auto') {
  const view = currentWorkshop();
  if (!view || !isSubmodalOpen() || wsSubmodalState.kind !== kind || kind !== 'gems' || ![1,10].includes(count) || !['auto','free','ticket','token'].includes(method)) return;
  const free = artifactFreeToday('gem_ticket'), price = workshopRules().draw_token;
  if (method === 'free') { if (free !== true || count !== 1) return; }
  else { method = 'auto'; if (!artifactDrawQuote('gem_ticket',count,price).available) return; }
  const fields = {count,choice:method};
  if (method === 'free') fields.item_id = SAVE.daily.date;
  return workshopOverlayMutation('draw_gems', fields, result => {
    if (wsSubmodalState?.kind === kind && wsSubmodalState.girlId === view.id) wsSubmodalState.lastLoot = (result.artifact_loot || []).filter(entry => typeof entry?.item_id === 'string');
    refreshCultivationViews(view.id);
    toast((result.drops || []).join(' · ') || '召唤完成');
  });
}

async function syncSubmodalDraw() {
  const view = currentWorkshop(), state = wsSubmodalState;
  if (!view || !isSubmodalOpen()) return;
  if (await Store.refresh() && Store.ready() && currentWorkshop() === view && wsSubmodalState === state) refreshCultivationViews(view.id);
}

async function submodalConvertTicket(ticketKey) {
  const view = currentWorkshop();
  if (!view || !['gem_ticket','chip_ticket'].includes(ticketKey) || (SAVE.mats.forge_ore || 0) < workshopRules().ticket_ore) return;
  return workshopOverlayMutation('convert_tickets', {item_id:ticketKey}, () => {
    refreshCultivationViews(view.id); toast('已兑换 1 张召唤券');
  });
}

function submodalEquipLoot(kind, itemId) {
  const view = currentWorkshop();
  if (!view || !isSubmodalOpen() || wsSubmodalState.kind !== kind || view.tab !== kind) return;
  const item = kind === 'curios' ? curioIdentity(itemId) : kind === 'chips' ? chipIdentity(itemId) : kind === 'gems' ? gemIdentity(itemId) : null;
  if (!item) return toast('强化材料已进入背包，可在当前装配的升级栏使用');
  const inventory = kind === 'curios' ? SAVE.curio_inventory : kind === 'chips' ? SAVE.chip_inventory : SAVE.gem_inventory;
  if (!(inventory?.[itemId] > 0)) return toast('这件装备已不在库存中，请重新选择');
  if (kind === "curios") { delete view._cachedSubmodalParts; view.curioChoice = itemId; wsSubmodalState.mode = "equip"; renderArtifactSubmodalContent(); return; }
  if (kind === "chips") {
    const parsed = typeof chipIdentity === "function" ? chipIdentity(itemId) : null;
    if (parsed?.position) view.slot = parsed.position;
  }
  view.item = itemId;
  delete view._cachedSubmodalParts;
  wsSubmodalState.slot = view.slot;
  wsSubmodalState.mode = "equip";
  renderArtifactSubmodalContent();
}

async function autoEquipHeroArtifacts(girlId, kind) {
  if (!Store.ready() || !SAVE.girls[girlId]?.star || !['gems','chips'].includes(kind) || workshopOverlayPending?.epoch === Store.sessionEpoch) return;
  const pending = workshopOverlayPending = {epoch:Store.sessionEpoch};
  let equippedCount = 0;
  try {
    const stars = workshopRules().chip_stars, limit = kind === 'gems' ? SAVE.girls[girlId].sockets || 0 : stars.length;
    for (let slot = 1; slot <= limit; slot++) {
      if (pending.epoch !== Store.sessionEpoch || !Store.ready()) return;
      const own = SAVE.girls[girlId];
      if (!own?.star) return;
      if (own[kind]?.[slot - 1] || kind === 'chips' && own.star < stars[slot - 1]) continue;
      const inventory = kind === 'gems' ? SAVE.gem_inventory : SAVE.chip_inventory;
      const best = Object.entries(inventory || {}).filter(([,n]) => n > 0)
        .map(([key]) => ({key,item:kind === 'gems' ? gemIdentity(key) : chipIdentity(key)}))
        .filter(x => x.item && (kind === 'gems' || x.item.position === slot))
        .sort((a,b) => b.item.grade - a.item.grade || b.item.level - a.item.level || b.item.rank - a.item.rank)[0];
      if (!best) continue;
      const result = await Store.mutate(kind === 'gems' ? 'gem_equip' : 'chip_equip', {girl_id:girlId,count:slot,item_id:best.key});
      if (pending.epoch !== Store.sessionEpoch || !Store.ready()) return;
      if (!result) break;
      equippedCount++;
    }
    refreshCultivationViews(girlId);
    toast(equippedCount ? `已装入 ${equippedCount} 个空槽位` : "没有完成装配，请检查空槽与库存");
  } finally { if (workshopOverlayPending === pending) workshopOverlayPending = null; }
}

function openQuickLoadoutSubmodal(girlId) {
  const girl = GIRLS_BY_ID.get(girlId), own = SAVE.girls?.[girlId];
  if (!girl || !own?.star) return;
  const curio = curioIdentity(own.curio), curioSpec = curio ? curioRules().templates[curio.template] : null;
  const carryId = own.carry, sigil = own.sigil && SAVE.sigils?.[own.sigil];
  const slotSection = (tab, {title, item, fill, unit, empty, closed}) => {
    if (window.HarborAccess?.feature(tab) === false) return "";
    const slots = workshopSlotMetaList({tab}, own);
    const buttons = slots.map(m => {
      const key = own[tab]?.[m.slot-1];
      const art = key ? workshopResourceIcon(key) : m.open ? '<i>＋</i>' : cultivationIcon('lock');
      return `<button type="button" class="loadout-slot-card ${m.open ? "" : "is-closed"} ${m.hasItem ? "is-filled" : ""}"
        ${m.quality ? `data-artifact-quality="${esc(m.quality)}"` : ""} onclick="openArtifactSubmodal('${girlId}','${tab}',${m.slot},'equip')"
        aria-label="${m.slot}${unit} · ${esc(m.short)}" title="${m.slot}${unit} · ${esc(m.short)}">
        <span>${m.slot}${unit}</span>${art}<b>${esc(!m.open && tab==="chips" ? workshopRules().chip_stars[m.slot-1]+"星开启" : m.short)}</b><small>${m.open ? (m.hasItem ? "更换 ›" : empty) : closed}</small></button>`;
    });
    return `<section class="art-mgmt-card">
      <div class="art-sec-head"><h4>${title} <em>${tab==="chips"?slots.filter(m=>m.hasItem).length:"已开 "+(own.sockets||0)} / ${slots.length}</em></h4><div class="art-preset-group">
        <button type="button" class="art-chip-btn is-accent" onclick="autoEquipHeroArtifacts('${girlId}','${tab}')">${fill}</button>
        <button type="button" class="art-chip-btn" onclick="openArtifactSubmodal('${girlId}','${tab}',1,'draw')">召唤${item}</button></div></div>
      <div data-no-item-tooltip class="loadout-slot-grid ${tab === "chips" ? "is-six" : "is-nine"}">${buttons.join("")}</div>
    </section>`;
  };
  const body = `<div class="subm-body-pad loadout-hub-grid">
    ${slotSection("chips",{title:"六方芯片矩阵",item:"芯片",fill:"一键填满空位",unit:"号槽",empty:"+ 点击选装",closed:"未解锁"})}
    ${slotSection("gems",{title:"九曜宝石星环",item:"宝石",fill:"一键镶满空孔",unit:"孔",empty:"+ 镶嵌",closed:"点击开孔"})}
    <div class="loadout-trio-row">
      <section class="art-mgmt-card" data-feature="curios">
        <div class="art-sec-head"><h4>奇物圣匣</h4><button type="button" class="art-chip-btn is-accent" onclick="openArtifactSubmodal('${girlId}','curios',1,'equip')">${curio ? "更换奇物" : "选装奇物"}</button></div>
        <p class="loadout-single-status">${curio ? `<b>${esc(curioRules().qualities[curio.grade].name)}·${esc(curioSpec.name)}</b> · Lv.${curio.level} / ${curio.rank}阶` : "尚未装配奇物 · 可直接弹窗选装或抽取"}</p>
      </section>
      <section class="art-mgmt-card" data-feature="carry">
        <div class="art-sec-head"><h4>随身藏具</h4><button type="button" class="art-chip-btn is-accent" onclick="openCarryPickerSubmodal('${girlId}')">${carryId ? "更换/制作" : "佩戴藏具"}</button></div>
        <p class="loadout-single-status">${carryId ? `<b>${esc(carryName(carryId))}</b> · Lv.${carryLevel(own.carry_xp || 0)}` : "尚未携带行旅藏具"}</p>
      </section>
      <section class="art-mgmt-card" data-feature="sigil">
        <div class="art-sec-head"><h4>流派灵印</h4><button type="button" class="art-chip-btn is-accent" onclick="openSigilPicker('${girlId}')">${sigil ? "更换灵印" : "选装灵印"}</button></div>
        <p class="loadout-single-status">${sigil && SIGIL_FAMILIES[sigil.family] ? `<b>${esc(sigilName(sigil))}</b>` : "尚未装备流派灵印"}</p>
      </section>
    </div>
  </div>`;
  openSubmodal({ kind: "loadout", girlId, size: "xl", kicker: `${girl.name} · ALL-IN-ONE LOADOUT`, title: `${girl.name} · 全身装配`, body });
}

function openSigilBagSubmodal(girlId) {
  const gId = girlId || currentWorkshop()?.id || SAVE.squad?.[0] || "c01";
  const headBar = `<div class="subm-inline-head"><span class="art-pill-meta">灵印粉尘：<b>${(SAVE.mats.sigil_dust || 0).toLocaleString()}</b> · 金币：<b>${(SAVE.gold || 0).toLocaleString()}</b></span><div class="ws-actions"><button type="button" class="ws-command" onclick="openSigilPicker('${gId}')">← 返回为伙伴选装灵印</button></div></div>`;
  openSubmodal({ kind: "sigil-bag", girlId: gId, size: "xl", kicker: "SIGIL FORGE · 灵印工坊", title: "流派灵印打造与背包管理", body: `<div class="subm-body-pad">${headBar}${sigilInventoryMarkup()}</div>` });
}

function carryCleanWorkshopPanel(girlId, choice) {
  const rules = Store.profile?.carry, quote = carryQuote(girlId, choice);
  if (!quote) return "";
  const { id, item, own, count, set, distinct, wearerActive } = quote;
  const equippedId = own.carry, eqItem = equippedId ? rules.items[equippedId] : null;
  const grade = Store.profile.items.qualities[atelierItem(equippedId || id).quality];
  return `<div class="ws-paper carry-clean-sheet">
    <div class="art-sec-head"><div><small class="ws-kicker">FIELD KIT · 随身藏具</small><h4>${equippedId ? `当前佩戴：${esc(carryName(equippedId))}` : "随身藏具尚未佩戴"}</h4></div>
      <div class="ws-actions">
        <button type="button" class="ws-command is-accent" onclick="openCarryPickerSubmodal('${girlId}')">选装或制作</button>
        ${equippedId ? `<button type="button" class="ws-command" onclick="carryWorkshopAction('carry_remove')">卸下当前藏具</button>` : ""}
      </div>
    </div>
    ${equippedId && eqItem ? `<div class="art-hero-card" style="--carry-accent:${grade.color}"><div class="art-hero-icon">${atelierIcon(equippedId)}</div><div class="art-hero-meta"><div class="art-hero-badges"><span class="art-tag">${esc(grade.name)}</span><span class="art-tag">${esc(rules.sets[eqItem.set].name)}</span><span class="art-tag">Lv.${carryLevel(own.carry_xp || 0)} / ${rules.level_xp.length}</span></div><h5>${esc(carryName(equippedId))}</h5><div class="art-stat-strip"><span><small>主属性</small><b>${esc(workshopEffect({ ...eqItem, value: eqItem.value + carryLevel(own.carry_xp || 0) - 1 }))}</b></span><span><small>专属效果</small><b>${esc(carryEffect(eqItem.effect))}</b></span></div></div></div>${carryEnhancement(girlId, equippedId)}` : `<button type="button" class="cp-shrine art-empty-stage" onclick="openCarryPickerSubmodal('${girlId}')"><b>＋</b><span>尚未携带随身藏具</span></button>`}
    <div class="carry-resonance"><h4>${esc(set.name)} · 编队套装共鸣（${distinct}/3 种）</h4><div class="carry-tier-row">${set.tiers.map(tier => `<div class="carry-tier-pill ${wearerActive && distinct >= tier.count ? "is-active" : ""}"><b>${tier.count}件</b><span>${esc(carryEffect(tier))}</span></div>`).join("")}</div></div>
    <details class="xp-stock-drawer"><summary>高阶藏具三合一熔炼台（按需展开）</summary>${carryFusionPanel()}</details>
  </div>`;
}

function openCarryPickerSubmodal(girlId, focusId) {
  const rules = Store.profile?.carry, own = SAVE.girls?.[girlId];
  if (!rules || !own?.star) return;
  const pickId = focusId && rules.items[focusId] ? focusId : (wsSubmodalState?.carryPick && rules.items[wsSubmodalState.carryPick] ? wsSubmodalState.carryPick : (own.carry || Object.keys(rules.items)[0]));
  const quote = carryQuote(girlId, pickId);
  const grid = Object.entries(rules.sets).map(([family, group]) => `<div class="art-mgmt-card"><div class="art-sec-head"><h5>${esc(group.name)}</h5></div><div class="loadout-slot-grid is-six">${Object.entries(rules.items).filter(([, p]) => p.set === family).map(([k, p]) => {
    const stk = SAVE.carry_inventory?.[k] || 0, worn = own.carry === k;
    return `<button type="button" class="loadout-slot-card ${worn ? "is-filled" : ""} ${k === pickId ? "is-active" : ""}" onclick="openCarryPickerSubmodal('${girlId}','${k}')">${atelierIcon(k)}<b>${esc(carryName(k))}</b><small>${worn ? "✓ 当前佩戴" : `库存 ×${stk}`}</small><small>${esc(carryEffect(p.effect))}</small></button>`;
  }).join("")}</div></div>`).join("");
  const detail = quote ? `<div class="art-mgmt-card subm-sticky-top"><div class="art-sec-head"><h4>选中：${esc(carryName(quote.id))}（库存 ×${quote.count}）</h4><div class="ws-actions"><button type="button" class="ws-command is-accent" onclick="submodalCarryAction('${girlId}','carry_equip','${quote.id}')" ${quote.equip ? "" : "disabled"}>⚡ 立即佩戴</button><button type="button" class="ws-command" onclick="submodalCarryAction('${girlId}','carry_craft','${quote.id}')" ${quote.craft ? "" : "disabled"}>⚒️ 配方制作 1 件</button></div></div><div class="xp-mini-strip">${quote.recipe.map(r => `<span class="xp-mini-chip ${r.have >= r.cost ? "is-met" : "is-miss"}">${atelierIcon(r.key)}<b>${esc(carryName(r.key))}</b><em>${r.have}/${r.cost}</em></span>`).join("")}</div></div>` : "";
  openSubmodal({ kind: "carry-picker", girlId, carryPick: pickId, size: "lg", kicker: "CARRYCURIO · 随身藏具匣", title: `${GIRLS_BY_ID.get(girlId)?.name || ""} · 选装与制作随身藏具`, body: `<div class="subm-body-pad">${detail}${grid}</div>` });
}

async function submodalCarryAction(girlId, action, itemId) {
  if (!Store.ready() || !SAVE.girls[girlId]?.star || !['carry_craft','carry_equip'].includes(action)) return;
  const quote = carryQuote(girlId,itemId);
  if (!quote || !(action === 'carry_craft' ? quote.craft : quote.equip)) return;
  const fields = action === "carry_craft" ? { item_id: itemId } : { girl_id: girlId, item_id: itemId };
  return workshopOverlayMutation(action, fields, () => {
    if (action === "carry_equip" && wsSubmodalState?.girlId === girlId) closeSubmodal();
    refreshCultivationViews(girlId);
    toast(action === "carry_equip" ? "随身藏具已佩戴" : "已制作 1 件藏具");
  });
}





function refreshWorkshopSubmodal() {
  if (!isSubmodalOpen() || !wsSubmodalState) return;
  if (!Store.ready() || wsSubmodalState.epoch !== Store.sessionEpoch) return closeSubmodal(false);
  const { kind, girlId } = wsSubmodalState;
  if (["gems", "chips", "curios"].includes(kind)) renderArtifactSubmodalContent();
  else if (kind === "depository") openCurioDepository();
  else if (kind === "loadout" && girlId) openQuickLoadoutSubmodal(girlId);
  else if (kind === "sigil-picker" && girlId) openSigilPicker(girlId);
  else if (kind === "sigil-bag") openSigilBagSubmodal(girlId);
  else if (kind === "carry-picker" && girlId) openCarryPickerSubmodal(girlId, wsSubmodalState.carryPick);

}

