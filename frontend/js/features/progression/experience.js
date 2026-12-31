function upgradeRules() { return Store.profile?.training?.experience; }

function upgradeMaterialXP(own, material) {
  return Math.max(1,Math.floor(material.xp*starGrowthForOwn(own).experience+1e-9));
}

function upgradeEstimate(own, selected) {
  const cap = cardLevelLimit(), spent = {};
  let room = -(own.exp || 0), experience = 0;
  for (let level = own.level; level < cap; level++) room += cardLevelCost(level);
  for (const material of upgradeRules().materials) {
    const xp = upgradeMaterialXP(own,material);
    const count = Math.min(selected[material.id] || 0,Math.ceil(Math.max(0,room)/xp));
    if (count < 1) continue;
    spent[material.id] = count;
    const gain = Math.min(room,count*xp);
    experience += gain; room -= gain;
  }
  let level = own.level, exp = (own.exp || 0) + experience;
  while (level < cap && exp >= cardLevelCost(level)) { exp -= cardLevelCost(level); level++; }
  return { level, exp:level === cap ? 0 : exp, spent, experience };
}

function upgradeWorkshopSheet(view, girl, own) {
  const cap = cardLevelLimit(), full = own.level >= cap, cost = cardLevelCost(own.level);
  const quickBar = typeof heroQuickUpgradeBarHTML === "function" ? heroQuickUpgradeBarHTML(girl, own, cap, full) : `<button type="button" data-upgrade-open class="ws-command" onclick="openUpgradePicker()" ${full ? "disabled" : ""}>${full ? "已达等级上限" : "一键升级 · 选择材料"}</button>`;
  return `<section class="ws-paper xp-chapter" data-upgrade-sheet="${girl.id}"><header><small class="ws-kicker">成长手册 · 角色等级</small><h4>历练研读</h4><p>为${esc(girl.name)}快速跨级或精细配书，优先消耗低阶书卷，满级自动停扣。</p></header>
    <div class="xp-ledger"><small>当前等级 / 卡牌上限</small><strong>Lv.${own.level} <em>/ ${cap}</em></strong><progress aria-label="当前等级经验" value="${full ? 1 : own.exp || 0}" max="${full ? 1 : cost}"></progress><span>${full ? cap < GROWTH.maxLevel ? "提升船长等级可继续培养" : "等级已圆满" : `${(own.exp || 0).toLocaleString()} / ${cost.toLocaleString()} 经验`}</span></div>
    ${quickBar}<div class="xp-chapters">${[1,60,120].map((level,index) => `<div><b>${["启程","远征","星轨"][index]} · Lv.${level}</b><small>本级升一级 ${cardLevelCost(level).toLocaleString()} 经验</small></div>`).join("")}</div>
    <p>每实际消耗 1 点体力，获得 1 点船长经验。每日任务另奖经验。伙伴可培养至船长当前等级，最高 ${GROWTH.maxLevel} 级。</p></section>`;
}

function activeUpgradePicker() {
  const dialog = document.querySelector("dialog[data-upgrade-picker]"), view = currentWorkshop();
  const context = dialog?.upgradeContext;
  const host = visibleWorkshop();
  return dialog?.open && host?.contains(dialog) && Store.ready() && view?.tab === "upgrade" && context?.view === view && context.page === document.body.dataset.page && context.account === Store.authUserId && dialog.dataset.upgradePicker === view.id && host.dataset.cultivationCard === view.id && dialog.dataset.epoch === String(Store.sessionEpoch) ? dialog : null;
}

function openUpgradePicker() {
  const view = currentWorkshop(), own = SAVE?.girls[view?.id], rules = upgradeRules();
  if (!Store.ready() || view?.tab !== "upgrade" || !own?.star || !rules || own.level >= cardLevelLimit() || activeUpgradePicker()) return;
  const pane = visibleWorkshop()?.querySelector(`[data-upgrade-sheet="${view.id}"]`);
  if (!pane) return;
  const girl = GIRLS_BY_ID.get(view.id);
  const dialog = document.createElement("dialog");
  dialog.dataset.upgradePicker = view.id; dialog.dataset.epoch = String(Store.sessionEpoch);
  dialog.upgradeContext = {view,page:document.body.dataset.page,account:Store.authUserId};
  dialog.className = "xp-picker"; dialog.setAttribute("aria-labelledby","xp-picker-title");
  dialog.innerHTML = `<header><div><h4 id="xp-picker-title">为${esc(girl.name)}选择书卷</h4></div><button type="button" class="ws-command" data-feed-close aria-label="关闭材料选择">关闭</button></header><div class="cp-book-list">
    ${rules.materials.map(material => {
      const item = atelierItem(material.id), stock = SAVE.mats[material.id] || 0;
      return `<div class="xp-material" data-feed-row="${material.id}"><button type="button" class="xp-material-card" data-feed-check="${material.id}" aria-pressed="${stock > 0}" aria-label="选入或清空${esc(item.name)}" ${stock ? '' : 'disabled'}>${atelierIcon(material.id)}<span><b>${esc(item.name)}</b><small>${upgradeMaterialXP(own,material).toLocaleString()} 经验 · 持有 ${stock}</small></span><output data-feed-count="${material.id}" aria-label="${esc(item.name)}选入数量">×${stock}</output></button><div class="xp-material-controls"><label class="xp-material-slider" for="xp-${material.id}"><span>${esc(item.name)}用量</span><input id="xp-${material.id}" type="range" min="0" max="${stock}" step="1" value="${stock}" data-feed-material="${material.id}" ${stock ? '' : 'disabled'}></label><div class="xp-feed-stepper" role="group" aria-label="调整${esc(item.name)}数量">${[-10,-1,1,10].map(delta => `<button type="button" data-feed-step="${delta}" data-feed-for="${material.id}" aria-label="${esc(item.name)}${delta > 0 ? '增加' : '减少'}${Math.abs(delta)}本" ${stock ? '' : 'disabled'}>${delta > 0 ? '+' : ''}${delta}</button>`).join('')}</div></div></div>${typeof cultivationCostSources === "function" ? cultivationCostSources({[material.id]:1}) : ""}`;
    }).join("")}</div><div class="cp-book-plan"><div class="cp-book-hero"><img src="${esc(girl.battleImg || girl.img)}" alt=""><b data-feed-target></b></div><div class="xp-feed-presets" role="group" aria-label="按目标等级配料">${[1,5,10,150].map(levels => `<button type="button" data-feed-levels="${levels}">${levels === 150 ? '满级/最大' : `升${levels}级`}</button>`).join('')}<button type="button" class="xp-select-all" data-feed-all>取消全选</button></div><div class="xp-feed-progress"><div class="art-xp-bar" role="progressbar" aria-label="当前等级经验与预计增量" data-feed-progress><i class="art-xp-fill" data-feed-current></i><i class="art-xp-gain" data-feed-gain></i></div><output data-feed-preview aria-live="polite"></output></div><small>先用经验较少的书，满级后不再扣书。最后一本超出的经验不保留。</small><button type="button" class="ws-command" data-upgrade-submit disabled>确认一键升级</button></div>`;
  pane.append(dialog);
  dialog.addEventListener("close",() => { dialog.remove(); pane.querySelector("[data-upgrade-open]")?.focus({preventScroll:true}); },{once:true});
  dialog.querySelector("[data-feed-close]").onclick = () => { if (dialog.close) dialog.close(); else dialog.remove(); };
  const inputs = [...dialog.querySelectorAll("[data-feed-material]")];
  for (const input of inputs) {
    input.oninput = refreshUpgradePreview;
    const check = dialog.querySelector(`[data-feed-check="${input.dataset.feedMaterial}"]`);
    check.onclick = () => {
      if (activeUpgradePicker() !== dialog || dialog.dataset.pending === "true") return;
      input.value = input.valueAsNumber > 0 ? '0' : String(SAVE.mats[input.dataset.feedMaterial] || 0);
      refreshUpgradePreview();
    };
  }
  for (const button of dialog.querySelectorAll('[data-feed-step]')) button.onclick = () => stepUpgradeFeed(button.dataset.feedFor,Number(button.dataset.feedStep));
  for (const button of dialog.querySelectorAll('[data-feed-levels]')) button.onclick = () => presetUpgradeFeed(Number(button.dataset.feedLevels));
  dialog.querySelector("[data-feed-all]").onclick = () => {
    if (activeUpgradePicker() !== dialog || dialog.dataset.pending === "true") return;
    const clear = inputs.every(input => input.valueAsNumber === (SAVE.mats[input.dataset.feedMaterial] || 0));
    for (const input of inputs) input.value = clear ? '0' : String(SAVE.mats[input.dataset.feedMaterial] || 0);
    refreshUpgradePreview();
  };
  dialog.querySelector("[data-upgrade-submit]").onclick = confirmUpgradeFeed;
  if (typeof galleryBookPicker === "function" && document.querySelector("#page-cultivation.active")) galleryBookPicker(dialog,girl,rules);
  if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open","");
  refreshUpgradePreview();
}

function stepUpgradeFeed(id, delta) {
  const dialog = activeUpgradePicker();
  if (!dialog || dialog.dataset.pending === "true" || ![-10,-1,1,10].includes(delta)) return;
  const input = [...dialog.querySelectorAll('[data-feed-material]')].find(node => node.dataset.feedMaterial === id);
  if (!input) return;
  input.value = String(Math.max(0,Math.min(SAVE.mats[id] || 0,(input.valueAsNumber || 0) + delta)));
  refreshUpgradePreview();
}

function presetUpgradeFeed(levels) {
  const dialog = activeUpgradePicker(), rules = upgradeRules();
  if (!dialog || !rules || dialog.dataset.pending === "true" || ![1,5,10,150].includes(levels)) return;
  const own = SAVE.girls[dialog.dataset.upgradePicker], target = Math.min(cardLevelLimit(),own.level + levels);
  let remaining = -(own.exp || 0);
  for (let level = own.level; level < target; level++) remaining += cardLevelCost(level);
  for (const material of rules.materials) {
    const input = [...dialog.querySelectorAll('[data-feed-material]')].find(node => node.dataset.feedMaterial === material.id);
    if (!input) continue;
    const xp = upgradeMaterialXP(own,material);
    const count = Math.min(SAVE.mats[material.id] || 0,Math.ceil(Math.max(0,remaining) / xp));
    input.value = String(count);
    remaining -= count * xp;
  }
  refreshUpgradePreview();
}

function selectedUpgradeMaterials(dialog) {
  const selected = {}, allowed = new Set((upgradeRules()?.materials || []).map(material => material.id));
  for (const input of dialog.querySelectorAll("[data-feed-material]")) {
    const value = input.valueAsNumber, id = input.dataset.feedMaterial;
    if (!allowed.has(id) || !Number.isSafeInteger(value) || value < 0 || value > (SAVE.mats[id] || 0)) return null;
    if (value) selected[id] = value;
  }
  return selected;
}

function refreshUpgradePreview() {
  const dialog = activeUpgradePicker();
  if (!dialog) return;
  const own = SAVE.girls[dialog.dataset.upgradePicker], selected = selectedUpgradeMaterials(dialog), quote = selected && upgradeEstimate(own,selected);
  const inputs = [...dialog.querySelectorAll('[data-feed-material]')], pending = dialog.dataset.pending === "true";
  for (const input of inputs) {
    const id = input.dataset.feedMaterial, count = input.valueAsNumber, stock = SAVE.mats[id] || 0;
    const card = dialog.querySelector(`[data-feed-check="${id}"]`);
    card.setAttribute('aria-pressed',String(count > 0));
    card.disabled = input.disabled = pending || !stock;
    dialog.querySelector(`[data-feed-count="${id}"]`).textContent = `×${count.toLocaleString()}`;
    input.setAttribute('aria-valuetext',`选入 ${count} 本，持有 ${stock} 本`);
    for (const button of dialog.querySelectorAll(`[data-feed-for="${id}"]`)) button.disabled = pending || !stock || (Number(button.dataset.feedStep) < 0 ? count <= 0 : count >= stock);
  }
  dialog.querySelector("[data-feed-target]").textContent = `Lv.${own.level} → Lv.${quote?.level ?? own.level}`;
  const toggle = dialog.querySelector('[data-feed-all]');
  const empty = inputs.every(input => !(SAVE.mats[input.dataset.feedMaterial] || 0));
  toggle.disabled = pending || empty;
  toggle.textContent = inputs.every(input => input.valueAsNumber === (SAVE.mats[input.dataset.feedMaterial] || 0)) ? '取消全选' : '选入全部';
  for (const button of dialog.querySelectorAll('[data-feed-levels]')) button.disabled = pending || empty;
  const full = own.level >= cardLevelLimit(), cost = full ? 1 : cardLevelCost(own.level), current = full ? 100 : Math.min(100,(own.exp || 0) / cost * 100);
  const gain = full || !quote ? 0 : quote.level > own.level ? 100 - current : Math.min(100 - current,quote.experience / cost * 100);
  const progress = dialog.querySelector('[data-feed-progress]');
  progress.setAttribute('aria-valuemin','0'); progress.setAttribute('aria-valuemax',String(cost)); progress.setAttribute('aria-valuenow',String(full ? 1 : own.exp || 0));
  progress.setAttribute('aria-valuetext',quote?.experience ? `Lv.${own.level}，预计 Lv.${quote.level}` : `Lv.${own.level}`);
  dialog.querySelector('[data-feed-current]').style.width = `${current}%`;
  Object.assign(dialog.querySelector('[data-feed-gain]').style,{left:`${current}%`,width:`${gain}%`});
  const summary = quote ? Object.entries(quote.spent).map(([id,count]) => `${atelierItem(id).name} ×${count}`).join("、") : "";
  dialog.querySelector("[data-feed-preview]").textContent = quote?.experience ? `预计 Lv.${own.level} → Lv.${quote.level} · 实得 ${quote.experience.toLocaleString()} 经验；将消耗 ${summary}` : selected ? "请选择至少一本经验材料。" : "用量须为库存范围内的整数。";
  if (dialog.classList.contains("gallery-books")) galleryBookUpdate(dialog,quote,pending);
  dialog.querySelector("[data-upgrade-submit]").disabled = !quote?.experience || pending;
}

async function confirmUpgradeFeed() {
  const dialog = activeUpgradePicker();
  if (!dialog || dialog.dataset.pending === "true") return;
  const id = dialog.dataset.upgradePicker, materials = selectedUpgradeMaterials(dialog), epoch = Store.sessionEpoch;
  const context = dialog.upgradeContext, view = currentWorkshop(), page = document.body.dataset.page, account = Store.authUserId;
  if (!materials || !upgradeEstimate(SAVE.girls[id],materials).experience) return;
  dialog.dataset.pending = "true"; refreshUpgradePreview();
  try {
    const result = await Store.mutate("card_feed",{girl_id:id,materials});
    if (!result || epoch !== Store.sessionEpoch || account !== Store.authUserId || !Store.ready()) return;
    if (dialog.upgradeContext === context && currentWorkshop() === view && document.body.dataset.page === page && activeUpgradePicker() === dialog) {
      dialog.remove();
      refreshCultivationViews(id);
      visibleWorkshop()?.querySelector('[data-upgrade-open]')?.focus({preventScroll:true});
    }
    toast((result.drops || []).join(" · ") || "经验已到账");
  } finally {
    delete dialog.dataset.pending;
    if (activeUpgradePicker() === dialog) refreshUpgradePreview();
  }
}
