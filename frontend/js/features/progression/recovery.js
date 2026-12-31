const RECOVERY_TABS = {cards:"卡牌", chips:"芯片", curios:"奇物", gems:"宝石"};

function recoveryTraits(item) {
  if (item.chip4) {
    const rules = chipRules();
    const program = rules.programs[item.program]?.name;
    const frequencies = item.frequencies.map(key => rules.effect_names[key] || key);
    const modules = item.modules.map(key => rules.modules[key]?.name);
    return [program, ...frequencies, ...modules].filter(Boolean).join(" · ");
  }
  if (item.curio) {
    const bound = item.bound && GIRLS_BY_ID.get(item.bound)?.name;
    const modules = item.modules.map(key => CURIO_STATS[key] || "待选模块");
    return [bound && `绑定 ${bound}`, ...modules].filter(Boolean).join(" · ");
  }
  return item.rolls.map(key => gemRules().subs[key].name).join(" · ");
}

function recoveryRows(tab) {
  if (tab === "cards") {
    return GIRLS.filter(girl => SAVE.girls[girl.id]?.star).map(girl => {
      const own = SAVE.girls[girl.id];
      const extra = own.copies ? ` · 副本 ×${own.copies}` : cardInSavedTeam(girl.id) ? " · 编队中" : "";
      return {key:girl.id, name:girl.name, img:girl.img, count:1,
        detail:`${girl.rarity} · ${own.star} 星 · Lv.${own.level}${extra}`};
    });
  }
  const kind = tab.slice(0, -1);
  const rows = [];
  for (const [key, count] of Object.entries(SAVE[kind + "_inventory"] || {})) {
    if (count < 1) continue;
    const item = artifactIdentity(key);
    if (!item || item.open || !(item.gem2 || item.chip4 || item.curio)) continue;
    const name = artifactMaterialName(key).split(" Lv.")[0];
    rows.push({key, item, name, count, traits:recoveryTraits(item), detail:`Lv.${item.level} · ${item.rank} 阶 · ${item.xp} 经验 · ×${count}`});
  }
  return rows.sort((a,b) => b.item.grade - a.item.grade || b.item.level - a.item.level || b.item.rank - a.item.rank);
}

function recoveryArtifactPreview(row, count, rebirth) {
  const i = row.item;
  const kind = i.curio ? "curio" : i.chip4 ? "chip" : "gem";
  const rules = i.curio ? curioRules() : i.chip4 ? chipRules() : gemRules();
  const investedXP = i.curio ? curioInvestedXP : i.chip4 ? chipInvestedXP : gemInvestedXP;
  const red = rules.qualities.findIndex(q => q.id === "red");
  const capped = rebirth && i.grade > red && red >= 0;
  const xp = investedXP(capped ? {...i, grade:red, quality:"red"} : i);
  const rewards = {};
  let info, blocked = "";
  if (rebirth) {
    const keep = i.curio ? "模块和绑定" : i.chip4 ? "程序、频率和模块" : "倾向和词条";
    info = `${count} 件装备重置至 1 级、0 经验。保留品质、阶位、${keep}。`;
    if (capped) info += "已升等级按红色品质折算，本级经验全额返还。";
    if (!xp) blocked = "已处于初始等级，可选择有升级经验的装备。";
    const next = artifactProgressKey({...i, level:1, xp:0});
    const worn = i.curio ? Object.values(SAVE.girls).filter(own => own?.curio === next).length : 0;
    if (xp && (SAVE[kind + "_inventory"]?.[next] || 0) + worn + count > 1e9) blocked = "该装备库存将超过上限。";
  } else {
    info = `消耗 ${count} 件装备，返还材料及每件 70% 的升级经验，经验向下取整。`;
    const material = i.curio ? "curio_stub" : kind + "_dust";
    rewards[material] = i.chip4 ? chipCurrency(i,count) : rules.qualities[i.grade].dust * count;
  }
  rewards[kind + "_xp_bank"] = (rebirth ? xp : Math.floor(xp * 7 / 10)) * count;
  if (rules.enabled === false) blocked = "该功能暂未开放。";
  if (Object.entries(rewards).some(([id,n]) => (SAVE.mats?.[id] || 0) + n > 1e9)) {
    blocked = "返还后将超过材料上限，请减少数量或先消耗库存。";
  }
  const action = rebirth ? "artifact_rebirth" : i.curio ? "curio_salvage" : i.chip4 ? "chip4_salvage" : "gem2_salvage";
  const reward = exchangeRewardText(rewards);
  return {label:rebirth ? "重生" : "分解", blocked, action, fields:{item_id:row.key, count},
    html:`<p>${info}</p><div class="cp-refunds">${Object.entries(rewards).filter(([,n])=>n>0).map(([id,n])=>`<span>${itemIcon(id)} ×${n.toLocaleString()}</span>`).join('')}</div>${reward ? `<p>返还 <b>${esc(reward)}</b></p>` : ""}${blocked ? `<p class="recovery-blocked">${blocked}</p>` : ""}`};
}

function recoveryCardPreview(id, rebirth) {
  const mode = rebirth ? "rebirth" : SAVE.girls[id]?.copies ? "copy" : "owned";
  const preview = cardResetPreview(id, mode);
  if (!preview) return;
  return {...preview, action:rebirth ? "card_rebirth" : "card_dismantle",
    fields:rebirth ? {girl_id:id} : {girl_id:id, choice:mode}};
}

function openWorkshopRecovery() {
  if (!requireGame() || window.HarborAccess?.feature("recovery") === false) return;
  const view = currentWorkshop();
  const epoch = Store.sessionEpoch;
  let tab = Object.hasOwn(RECOVERY_TABS,view?.tab) && window.HarborAccess?.feature(view.tab) !== false ? view.tab : "cards";
  let selected = "", rows = [], count = 1, rebirth = true, pending = false, confirmation = null;
  showModal(`<h3>分解与重生</h3><section class="recovery" data-recovery>
    <nav aria-label="物品类别">${Object.entries(RECOVERY_TABS).filter(([id]) => window.HarborAccess?.feature(id) !== false).map(([id,label]) =>
      `<button type="button" data-recovery-tab="${id}"><img src="${workshopSectionIcon(id === 'cards' ? 'archive' : id)}" alt="">${label}</button>`).join("")}</nav>
    <div class="recovery-stock">
      <input type="search" aria-label="搜索卡牌或装备" placeholder="搜索名称或品质" autocomplete="off">
      <div class="recovery-list" aria-label="选择卡牌或装备"></div>
    </div>
    <div class="recovery-side">
      <div class="recovery-mode" role="group" aria-label="选择操作">
        <button type="button" data-recovery-mode="rebirth">重生</button>
        <button type="button" data-recovery-mode="salvage">分解</button>
      </div>
      <div class="recovery-preview"></div>
      <div class="recovery-actions"></div>
    </div>
  </section>`);
  const modal = document.querySelector("#modal-box [data-recovery]");
  const search = modal.querySelector("input[type=search]");
  const list = modal.querySelector(".recovery-list");
  const preview = modal.querySelector(".recovery-preview");
  const actions = modal.querySelector(".recovery-actions");
  const current = () => rows.find(row => row.key === selected);
  const active = () => Store.ready() && Store.sessionEpoch === epoch && modal.isConnected && !modal.closest(".hidden");

  function quote(row) {
    return row.item ? recoveryArtifactPreview(row, count, rebirth) : recoveryCardPreview(row.key, rebirth);
  }

  function paintPreview() {
    modal.classList.toggle("is-confirming", !!confirmation);
    for (const button of modal.querySelectorAll("[data-recovery-mode]")) {
      button.setAttribute("aria-pressed", String((button.dataset.recoveryMode === "rebirth") === rebirth));
    }
    const row = current();
    const operation = row && quote(row);
    if (!operation) {
      const empty = tab === "cards" ? "暂无可操作卡牌。" : `背包暂无可操作${RECOVERY_TABS[tab]}。已穿戴的装备请先卸下。`;
      const legacy = tab === "chips" && Object.entries(SAVE.chip_inventory || {}).some(([id,n]) => n > 0 && !id.startsWith("c4:"));
      const message = row ? "卡牌返还规则尚未载入。" : rows.length ? "没有匹配的物品。" : empty + (legacy ? "旧版芯片请先在芯片页转制。" : "");
      preview.innerHTML = `<p>${message}</p>`;
      actions.replaceChildren();
      return;
    }
    const max = Math.min(10000, row.count);
    const picker = max > 1 && !confirmation ? `<div class="recovery-count">
      <button type="button" data-step="-1" aria-label="减少数量">−</button>
      <input type="range" min="1" max="${max}" value="${count}" aria-label="操作数量">
      <button type="button" data-step="1" aria-label="增加数量">＋</button>
      <button type="button" data-step="${max}">最大</button></div>` : "";
    const icon = row.item ? itemIcon(row.key) : `<img class="recovery-portrait" src="${esc(row.img)}" alt="">`;
    preview.innerHTML = `<div class="recovery-selected">${icon}<div><b>${esc(row.name)}</b><small>${esc(row.detail)}</small>${row.traits ? `<small>${esc(row.traits)}</small>` : ""}</div></div>
      ${picker}<div class="recovery-result" aria-live="polite">${operation.html}</div>`;
    const label = `${operation.label}${row.item ? " ×" + count : ""}`;
    actions.innerHTML = `${confirmation ? '<button type="button" data-recovery-back>返回</button>' : ""}
      <button type="button" data-recovery-submit ${operation.blocked ? "disabled" : ""}>${confirmation ? "确认" : ""}${label}</button>`;
  }

  function paintList() {
    const query = search.value.trim().toLowerCase();
    const matches = rows.filter(row => (row.name + row.detail + (row.traits || "")).toLowerCase().includes(query));
    if (!matches.some(row => row.key === selected)) {
      selected = matches[0]?.key || "";
      count = 1;
    }
    list.innerHTML = matches.map(row => `<button type="button" data-no-item-tooltip data-recovery-key="${esc(row.key)}" aria-pressed="${row.key === selected}">
      ${row.item ? itemIcon(row.key) : `<img class="recovery-portrait" src="${esc(row.img)}" alt="" loading="lazy">`}
      <span><b>${esc(row.name)}</b><small>${esc(row.detail)}</small>${row.traits ? `<small>${esc(row.traits)}</small>` : ""}</span></button>`).join("");
    list.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({block:"nearest"});
    paintPreview();
  }

  function loadTab(id) {
    tab = id;
    rows = recoveryRows(id);
    selected = id === "cards" ? view?.id : id === "curios" ? view?.curioChoice : view?.item;
    count = 1;
    search.value = "";
    for (const button of modal.querySelectorAll("[data-recovery-tab]")) {
      button.setAttribute("aria-pressed", String(button.dataset.recoveryTab === tab));
    }
    paintList();
  }

  function changeCount(n) {
    const row = current();
    count = Math.min(row.count, 10000, Math.max(1,n));
    preview.querySelector("input[type=range]").value = count;
    const operation = quote(row);
    preview.querySelector(".recovery-result").innerHTML = operation.html;
    const button = actions.querySelector("[data-recovery-submit]");
    button.textContent = operation.label + " ×" + count;
    button.disabled = !!operation.blocked;
  }

  async function submit() {
    const row = current();
    const operation = row && quote(row);
    const available = row?.item && (SAVE[tab.slice(0,-1) + "_inventory"]?.[row.key] || 0);
    if (!operation || operation.blocked || row.item && available < count || confirmation && confirmation !== JSON.stringify(operation)) {
      confirmation = null;
      loadTab(tab);
      return toast("库存或返还数量已更新，请重新确认");
    }
    if (!confirmation) {
      confirmation = JSON.stringify(operation);
      paintPreview();
      actions.querySelector("[data-recovery-back]").focus();
      return;
    }
    pending = true;
    actions.querySelectorAll("button").forEach(button => button.disabled = true);
    try {
      await submitCardExchange(operation.action, operation.fields, result => {
        if (!active()) return;
        closeModal();
        refreshCultivationViews(view?.id || row.key);
        toast((result.drops || []).join(" · ") || `${row.name} 已${operation.label}`);
      });
    } finally {
      pending = false;
      if (active()) {
        confirmation = null;
        loadTab(tab);
      }
    }
  }

  modal.addEventListener("input", event => {
    if (!active() || pending || confirmation) return;
    if (event.target === search) paintList();
    if (event.target.type === "range") changeCount(Number(event.target.value));
  });
  modal.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || !active() || pending || button.disabled) return;
    const data = button.dataset;
    if (button.hasAttribute("data-recovery-submit")) return submit();
    if (button.hasAttribute("data-recovery-back")) {
      confirmation = null;
      paintPreview();
      return actions.querySelector("[data-recovery-submit]").focus();
    }
    if (confirmation) return;
    if (data.recoveryTab) return loadTab(data.recoveryTab);
    if (data.step) return changeCount(count + Number(data.step));
    if (data.recoveryMode) rebirth = data.recoveryMode === "rebirth";
    if (data.recoveryKey) {
      selected = data.recoveryKey;
      count = 1;
      list.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
    }
    paintPreview();
  });
  loadTab(tab);
}
