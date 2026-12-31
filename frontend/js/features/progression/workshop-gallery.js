// The gallery owns presentation and transient selections. All purchases and
// inventory changes still go through the workshop's server-backed actions.
const GALLERY_ART = "assets/ui/module-replica/workshop/";
function galleryArt(name) {
  return `<img class="gallery-art" draggable="false" src="${GALLERY_ART}${name}.webp" alt="">`;
}
function galleryButton(label, action, style = "", enabled = true, attrs = "") {
  return `<button type="button" class="gallery-button ${style}" onclick="${action}" ${enabled ? "" : "disabled"} ${attrs}>${label}</button>`;
}
const gearModeFeatures = {star:"gearStar", awake:"weaponAwake", rune:"rune"};
function galleryGearModeOpen(mode) {
  return !gearModeFeatures[mode] || window.HarborAccess?.feature(gearModeFeatures[mode]) !== false;
}
function galleryGearMode(mode) {
  const view = currentWorkshop();
  if (view?.tab !== "weapon" || !galleryGearModeOpen(mode)) return;
  view.gearMode = mode;
  paintWorkshop(`[data-gear-mode="${mode}"]`);
}

function galleryGear(view, girl, own, quote, extras, forecasts) {
  const rules = Store.profile.equipment;
  const {slot, level, star, levelStock, levelCost, starCost, starStock, requiredLevel, requiredStar} = quote;
  const lantern = slot.id === "weapon" && girl.id === "c01";
  const modes = [["upgrade","强化",true],["star","升星",galleryGearModeOpen("star")],
    ["awake","觉醒",!!extras && galleryGearModeOpen("awake")],["rune","铭文",!!extras && galleryGearModeOpen("rune")]];
  const mode = modes.find(([key,,allowed])=>key===view.gearMode && allowed)?.[0] || "upgrade";
  const ready = atelierGearPending?.epoch !== view.epoch;
  const command = (action, label, enabled, style, hint) => galleryButton(label,`actAtelierGear('${action}')`,style,ready && enabled,
    `data-gear-action="${action}" title="${esc(hint)}"`);
  const stat = WORKSHOP_STATS[quote.stat];
  const flat = typeof reformUI === "function" && reformUI();
  const value = (lv, rank) => flat ? reformGearFlat(quote.stat,slot,lv) : atelierGearStat(quote,lv,rank) + (quote.stat === "spd" ? "" : "%");
  const grade = galleryQuality(quote.grade.quality) || "专属装备";
  const cost = (id, amount, stock) => `<button type="button" class="gear-cost" title="${esc(materialName(id))} · 获取途径" onclick="openMaterialSources('${id}')">${atelierIcon(id)}消耗 ${amount}/${stock.toLocaleString()}</button>`;
  const forecast = (label, before, after) => `<div><span>${label}</span><b>${before}</b> → <strong>${after}</strong></div>`;
  let body;
  if (mode === "upgrade") {
    const all = rules.slots.some(part => atelierGearQuote(girl.id,part.id)?.canUpgrade);
    body = `<div class="gear-preview">${levelCost ? forecast("强化等级","+"+level,"+"+(level+1)) + forecast(stat,value(level,star),value(level+1,star)) : "已达当前强化上限"}</div>
      <div class="gear-commands">${cost(slot.level_mat,levelCost,levelStock)}
      ${command("gear_auto_all","全部强化",all,"blue","轮流强化当前伙伴的五个部位")}
      ${command("gear_auto","连升至 +"+(level+quote.autoLevels),quote.canAuto,"blue",`消耗 ${materialName(slot.level_mat)} ×${quote.autoCost}`)}
      ${command("gear_upgrade",levelCost ? "强化 +1" : "已满级",quote.canUpgrade,"amber",materialName(slot.level_mat))}</div>`;
  } else if (mode === "star") {
    body = `<div class="gear-preview">${starCost ? forecast("装备星级",star+"星",star+1+"星")+
      forecast(stat,flat ? star*slot.per_star+"%" : value(level,star),flat ? (star+1)*slot.per_star+"%" : value(level,star+1)) : "终阶已满星"}</div>
      <div class="gear-commands star">${cost(rules.star_mat,starCost,starStock)}
      ${quote.markCost ? cost(rules.star_mark_mat,quote.markCost,quote.markStock) : ""}
      <span>${starCost ? `需强化 +${requiredLevel} · 角色 ${requiredStar} 星` : ""}</span>
      ${command("gear_star",starCost ? "升星 +1" : "已满星",quote.canStar,"amber","消耗材料突破当前部位")}</div>`;
  } else {
    body = `<div class="gear-extra" data-mode="${mode}">${extras}</div>`;
  }
  return `<section class="gallery-gear" data-no-item-tooltip>
    <div class="gear-stage">
      <div class="gear-object">${lantern ? galleryArt("lantern") : atelierGearArt(quote)}</div>
      <div class="gear-caption"><b>${esc(quote.name)}</b><span>${esc(slot.name)} · ${esc(grade)}</span>
        <div><span>+${level} / ${Math.min(rules.level_costs.length,SAVE.captain?.level || 150)}</span><span data-feature="gearStar">${star} / ${rules.star_costs.length} 星</span></div>
      </div>
    </div>
    <nav class="gear-parts" aria-label="装备部位">${rules.slots.map((part,index)=>{
      const piece = atelierGearQuote(girl.id,part.id);
      return `<button type="button" data-atelier-gear="${part.id}" aria-pressed="${part.id===slot.id}" onclick="selectAtelierGear('${part.id}')" title="${esc(piece.name)} +${piece.level} · ${piece.star}星">
        ${(part.id!=="weapon" || girl.id==="c01") && !piece.level && !piece.star ? galleryArt("part-"+index) : atelierGearArt(piece)}
        <b>${esc(part.name)}</b></button>`;
    }).join("")}</nav>
    <nav class="gear-modes" aria-label="装备培养">${modes.map(([key,name,allowed])=>{
      const level = !galleryGearModeOpen(key) && Store.profile.feature_levels?.[gearModeFeatures[key]];
      const hint = level ? `船长 ${level} 级解锁${name}` : !allowed ? "请先选择专武" : name;
      return galleryButton(level ? `${name} ${level}级` : name,`galleryGearMode('${key}')`,"",allowed,`data-gear-mode="${key}" title="${hint}" aria-pressed="${key===mode}"`);
    }).join("")}</nav>
    <div class="gear-plan">${body}</div>
  </section><details class="gallery-more"><summary>提升预测与星纹套装</summary>${forecasts}${atelierGearSets(own)}</details>`;
}

function galleryQuality(id) {
  return Store.profile.items.qualities[id]?.name.split("·")[0].trim();
}

function galleryGemDescription(item, short = false) {
  const gem = item?.refine;
  if (!gem?.gem2) return item ? esc(item.name) : "";
  const rules = gemRules();
  return `<div class="jewel-name">${workshopItemIcon(item)}<div><b>${esc(rules.families[gem.family].name)}</b>
    <span>${esc(item.gradeName)}${short ? "" : " · "+esc(rules.tendencies[gem.tendency].name)}</span>
    ${short ? `<small>Lv.${gem.level} · ${gem.rank}阶</small>` : ""}</div></div>`;
}
function galleryGemStats(item) {
  if (!item?.refine?.gem2) return "";
  const flat = gemBonuses(item.refine).flat;
  return `<div class="jewel-stats">${Object.entries(flat).map(([key,n])=>`<div>${cultivationIcon(({attack:"atk",defense:"def"})[key] || (CULTIVATION_AXES.includes(key)||["cr","cd","ehr","res"].includes(key) ? key : "stats"))}${esc(GEM_EFFECT_NAMES[key]||key)} <b>+${n}</b></div>`).join("")}</div>`;
}
function galleryMore() {
  const section = visibleWorkshop()?.querySelector(".gallery-more");
  if (!section) return;
  section.open = true;
  const target = section.querySelector(".art-resonance-card") || section.querySelector("summary");
  target.tabIndex = -1;
  target.focus({preventScroll:true});
  target.scrollIntoView({block:"start"});
}
function galleryArtifact(view, label, dial, slots, quickOps, details) {
  const {id,tab,slot} = view, own = SAVE.girls[id];
  const count = slots.filter(s=>s.hasItem).length;
  const action = (mode,text,style="") => galleryButton(text,`openArtifactSubmodal('${id}','${tab}',${slot},'${mode}')`,style);
  const auto = galleryButton("一键填满空位",`autoEquipHeroArtifacts('${id}','${tab}')`,"blue");
  const manage = action("manage",galleryArt("tools")+"工坊管理");
  const summon = action("draw",galleryArt("summon")+label+"召唤");
  const funds = keys => `<dl class="gallery-balance">${keys.map(key=>`<div><dt>${atelierIcon(key)}${esc(key.endsWith("_bank")?"储备经验":materialName(key))}</dt><dd>${materialStock(key).toLocaleString()}</dd></div>`).join("")}</dl>`;
  let stage, footer = manage;
  if (tab === "chips") {
    const selected = slots[slot-1];
    stage = `<h3>六方芯片矩阵</h3><b class="gallery-total">已装配 ${count} / ${slots.length}</b>${dial}
      <div class="gallery-side"><b>${slot} 号槽</b><span>${esc(selected.short)}${selected.locked ? " · 已保护" : ""}</span>
      ${funds(["chip_dust","chip_shard","chip_xp_bank"])}${quickOps ? `<div class="gallery-quick">${quickOps}</div>` : ""}
      ${auto}${action("equip",selected.hasItem?"更换芯片":"选装芯片","amber")}</div>`;
    footer += summon;
  } else if (tab === "curios") {
    const squad = (SAVE.squad || []).filter(Boolean), n = squad.filter(key=>curioIdentity(SAVE.girls[key]?.curio)).length;
    const curio = curioIdentity(own.curio);
    stage = `<h3>奇物圣匣</h3><button type="button" class="gallery-total" onclick="galleryMore()">队伍奇物共鸣 ${n} / ${squad.length}</button>
      ${dial}<div class="gallery-side"><b>${curio?esc(curioRules().templates[curio.template].name):"尚未装入奇物"}</b>
      <span>${curio?`Lv.${curio.level} · ${curio.rank} 阶`:"每位角色可装备一件"}</span>
      ${funds(["curio_stub","curio_xp_bank"])}${quickOps}
      ${action("equip",curio?"更换奇物":"选装奇物","amber")}${action("draw","奇物召唤","blue")}</div>`;
    footer += galleryButton(galleryArt("summon")+"寄存所","openCurioDepository()")+galleryButton(cultivationIcon("archive")+"调整布阵","openCultivationFormation()");
  } else {
    const {equipped,open,canSocket,cost,mat} = workshopSlotInfo(view);
    const active = equipped?.refine?.gem2;
    const gem = equipped?.refine;
    stage = `${dial}<div class="gem-fill"><b>已镶嵌 ${count} / ${slots.length}</b>${auto}</div>
      <div class="gallery-side"><b>${slot} 号孔 · ${!open?"尚未开启":equipped?"已镶嵌":"空位"}</b>
      ${equipped ? galleryGemDescription(equipped) : cultivationIcon(open?"gems":"lock")}
      ${active ? `<div class="jewel-progress">Lv.${gem.level} / 150 <span>${gem.rank} 阶 / 60</span></div>${galleryGemStats(equipped)}` : ""}
      ${!open?`<span>需 ${cost.star} 星 · 金币 ${cost.gold} · ${esc(MATS[mat].name)} ×${cost.mat}${slot!==(own.sockets||0)+1?"，请先开启前一孔":""}</span>`:""}
      <div class="jewel-actions">
      ${active?galleryButton("强化","openGemTraining('feed')","amber")+galleryButton("升阶","openGemTraining('rank')","blue"):""}
      ${open?action("equip",equipped?"更换":"选装宝石",equipped?"":"amber"):galleryButton("开启此孔","workshopSlotAction('gem_socket')","amber",canSocket)}
      ${equipped?galleryButton("卸下","workshopSlotAction('gem_remove')","",true,'data-quick-slot-action="gem_remove"'):""}</div></div>`;
    footer += summon+galleryButton(cultivationIcon("star")+"星阵共鸣","galleryMore()");
  }
  return `<section class="gallery-display is-${tab}"><div class="gallery-scene" data-no-item-tooltip>${stage}</div>
    <div class="gallery-footer">${footer}</div></section>
    <details class="gallery-more" ${view.showDetails?"open":""} ontoggle="if(this.isConnected && currentWorkshop())currentWorkshop().showDetails=this.open"><summary>${label}培养与共鸣详情</summary>
      <div class="ws-cultivation-only">${details}</div></details>`;
}
function openCurioDepository() {
  const view = currentWorkshop();
  if (view?.tab === "curios") openSubmodal({kind:"depository",girlId:view.id,title:"奇物寄存所",body:curioDrawPanel()});
}
function openGemTraining(mode) {
  const view = currentWorkshop();
  if (view?.tab !== "gems") return;
  view.gemMode = mode;
  openArtifactSubmodal(view.id,"gems",view.slot,"equip");
}

function toggleGalleryRoster(button) {
  const show = button.getAttribute("aria-expanded") !== "true";
  button.setAttribute("aria-expanded", String(show));
  button.textContent = show ? "‹" : "›";
  if (show) button.nextElementSibling.querySelector("input").focus();
}
document.addEventListener("pointerdown", event => {
  const toggle = document.querySelector('.gallery-roster-toggle[aria-expanded=true]');
  if (toggle && !event.target.closest(".gallery-roster-toggle,.cultivation-roster")) toggleGalleryRoster(toggle);
});

// Keep the existing select as the source of truth, including dynamic options,
// disabled states and the feature's input/change listeners.
function workshopChoice(owner, title, options, current, choose) {
  if (!owner?.isConnected || owner.disabled || document.querySelector("dialog.gallery-choice")) return;
  const dialog = document.createElement("dialog");
  dialog.className = "gallery-dialog gallery-choice";
  dialog.setAttribute("aria-label",title);
  dialog.innerHTML = `<header>${esc(title)}<button type="button" aria-label="关闭选择">×</button></header><div class="gallery-options"></div>`;
  const list = dialog.lastElementChild;
  for (const {value,label,disabled} of options) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.className = "gallery-button";
    button.disabled = !!disabled;
    button.setAttribute("aria-pressed",String(value===current));
    button.onclick = () => {
      dialog.close();
      if (owner.isConnected && !owner.disabled) choose(value);
    };
    list.append(button);
  }
  dialog.querySelector("header button").onclick = () => dialog.close();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  dialog.onkeydown = e => {
    if (!["ArrowDown","ArrowUp","Home","End"].includes(e.key)) return;
    e.preventDefault();
    const rows = [...list.querySelectorAll("button:enabled")];
    const i = rows.indexOf(document.activeElement);
    rows[e.key==="Home"?0:e.key==="End"?rows.length-1:(i+(e.key==="ArrowDown"?1:-1)+rows.length)%rows.length]?.focus();
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  (list.querySelector('[aria-pressed=true]:enabled') || list.querySelector("button:enabled"))?.focus();
}
function workshopSelectEvent(event) {
  const owner = event.target.closest?.("select:not([multiple]):enabled");
  if (!owner || !owner.closest("#page-cultivation,#ws-submodal,.hero-workshop,body[data-page=page-cultivation] #modal-box")) return;
  if (event.type === "keydown" && ![" ","Enter","ArrowDown","ArrowUp","F4"].includes(event.key)) return;
  if (event.type === "mousedown" && event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.type === "click" || event.type === "keydown") {
    owner.focus({preventScroll:true});
    const caption = owner.getAttribute("aria-label") || owner.labels?.[0]?.querySelector("span")?.textContent || "选择项目";
    workshopChoice(owner,caption,
      [...owner.options].map((option,value)=>({value,label:option.label,disabled:option.matches(":disabled")})),owner.selectedIndex,index=>{
        if (!owner.options[index] || owner.selectedIndex===index || owner.options[index].matches(":disabled")) return;
        owner.selectedIndex=index;
        for (const type of ["input","change"]) owner.dispatchEvent(new Event(type,{bubbles:true}));
      });
  }
}
for (const type of ["mousedown","click","keydown"]) document.addEventListener(type,workshopSelectEvent,true);

function workshopConfirm(message) {
  if (document.querySelector("dialog.gallery-confirm")) return Promise.resolve(false);
  const view = currentWorkshop(), slot = view?.slot, tab = view?.tab, source = document.activeElement;
  const epoch = Store.sessionEpoch, account = Store.authUserId, page = document.body.dataset.page;
  return new Promise(resolve=>{
    const dialog = document.createElement("dialog");
    dialog.className = "gallery-dialog gallery-confirm";
    dialog.setAttribute("aria-label","确认操作");
    dialog.innerHTML = `<header>${cultivationIcon("star")}确认操作</header><p></p>
      <form method="dialog"><button class="gallery-button" value="cancel" autofocus>取消</button>
      <button class="gallery-button amber" value="apply">确认</button></form>`;
    dialog.querySelector("p").textContent = message;
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue==="apply" && Store.ready() && Store.sessionEpoch===epoch &&
        Store.authUserId===account && document.body.dataset.page===page && source.isConnected &&
        currentWorkshop()===view && view?.slot===slot && view?.tab===tab);
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}

function galleryBookPicker(dialog, girl, rules) {
  const list = dialog.querySelector(".cp-book-list"), plan = dialog.querySelector(".cp-book-plan");
  dialog.classList.add("gallery-books");
  const bar = document.createElement("div");
  bar.className = "gallery-book-filter";
  bar.innerHTML = `<b>按品质自选</b><button type="button" class="gallery-button blue" data-book-grade aria-haspopup="dialog"></button>
    <button type="button" class="gallery-button" data-book-pick>一键选取</button>`;
  list.prepend(bar);
  const rows = [...list.querySelectorAll("[data-feed-row]")];
  const grades = rules.materials.map((mat,value)=>({value,label:(galleryQuality(atelierItem(mat.id)?.quality) || atelierItem(mat.id).name)+"及以下"}));
  const grade = bar.querySelector("[data-book-grade]");
  const setGrade = n=>{grade.value=n;grade.textContent=grades[n].label+" ▾";};
  setGrade(grades.length-1);
  grade.onclick = ()=>workshopChoice(grade,"书卷品质",grades,+grade.value,setGrade);
  const apply = n=>{
    if (activeUpgradePicker()!==dialog || dialog.dataset.pending==="true") return;
    rows.forEach((row,i)=>{
      const input = row.querySelector("input");
      input.value = i<=n ? input.max : "0";
    });
    refreshUpgradePreview();
  };
  bar.querySelector("[data-book-pick]").onclick = ()=>apply(+grade.value);
  rows.forEach((row,i)=>{
    const card = row.querySelector("[data-feed-check]");
    card.querySelector(".at-icon,.item-icon")?.remove();
    card.insertAdjacentHTML("afterbegin",galleryArt("book-"+i));
    card.querySelector("small").textContent=upgradeMaterialXP(SAVE.girls[girl.id],rules.materials[i]).toLocaleString()+" 经验";
    const input = row.querySelector("input");
    const source = list.querySelector(`[data-material-source="${input.dataset.feedMaterial}"]`);
    if (source) {
      source.textContent = "获取";
      source.className = "gallery-button book-source";
      source.setAttribute("aria-label", "获取"+atelierItem(input.dataset.feedMaterial).name);
      card.after(source);
    }
    const stepper = row.querySelector(".xp-feed-stepper");
    const out = document.createElement("output");
    out.dataset.bookAmount = "";
    stepper.querySelector('[data-feed-step="1"]').before(out);
    const max = document.createElement("button");
    max.type = "button";
    max.textContent = "最大";
    max.onclick = ()=>{
      if (dialog.dataset.pending==="true") return;
      input.value = input.max;
      refreshUpgradePreview();
    };
    stepper.append(max);
  });
  const clear = dialog.querySelector("[data-feed-all]");
  const foot = document.createElement("div");
  foot.className = "book-foot";
  foot.innerHTML = "<span>选中默认取最大数量，可手动调整</span>";
  foot.append(clear);
  clear.onclick = ()=>apply(-1);
  list.append(foot);
  plan.querySelector(".cp-book-hero img").src = girl.id==="c01" ? GALLERY_ART+"reader.webp" : girl.battleImg || girl.img;
  plan.querySelector(".xp-feed-presets").before(plan.querySelector(".xp-feed-progress"));
  plan.querySelector(".xp-feed-progress").insertAdjacentHTML("beforeend",'<div class="book-total" aria-live="polite"></div>');
  plan.querySelector("[data-upgrade-submit]").textContent = "确认升级";
  plan.querySelector('[data-feed-levels="150"]').textContent = "最大";
  const close = dialog.querySelector("[data-feed-close]");
  close.textContent = "×";
  close.setAttribute("aria-label","关闭书卷选择");
}
function galleryBookUpdate(dialog,quote,pending) {
  const rows = [...dialog.querySelectorAll("[data-feed-row]")];
  let selected = 0;
  for (const row of rows) {
    const input = row.querySelector("input");
    selected += input.valueAsNumber;
    const amount = row.querySelector("[data-book-amount]");
    amount.replaceChildren(input.value+"/",document.createElement("wbr"),input.max);
    amount.classList.toggle("is-wide",amount.textContent.length>7);
    row.querySelector(".xp-feed-stepper button:last-child").disabled = pending || input.value===input.max;
  }
  const clear = dialog.querySelector("[data-feed-all]");
  clear.textContent="清空";
  clear.disabled=pending || !selected;
  dialog.querySelector(".book-total").innerHTML=`<div>获得经验 <b>+${(quote?.experience||0).toLocaleString()}</b></div>
    <span>已选 ${selected} 本${quote && selected>Object.values(quote.spent).reduce((a,b)=>a+b,0)?" · 满级后停止扣书":""}</span>`;
}

function galleryBag(st,info,manage) {
  const tier = gemRules().qualities.find(q=>q.id===st.invTier);
  const items = info.items.map(item=>`<button type="button" data-workshop-item="${esc(item.id)}"
    data-artifact-quality="${esc(item.quality)}" data-stock="${item.count}" data-query="${esc(item.name+' '+item.effect)}"
    title="${esc(item.name+' · '+item.effect)}" aria-label="${esc(item.name)}，库存 ${item.count}" aria-pressed="${item===info.selected}" onclick="selectWorkshopItem(this.dataset.workshopItem)">
    ${workshopItemIcon(item)}<em>×${item.count}</em></button>`).join("");
  return `<section class="jewel-bag"><div class="bag-bar"><b>宝石背包</b>${manage?'<small>已装备自动保护</small><input type="search" aria-label="搜索宝石" placeholder="搜索宝石" oninput="filterSubmodalInventory(0,this.value)">':""}
    ${galleryButton(esc(tier?.name || "全部品质")+" ▾","galleryBagFilter(this)","",true,'aria-haspopup="dialog" data-bag-tier')}
    ${galleryButton("仅看库存","galleryStockToggle(this)","stock-toggle",true,`aria-pressed="${!!st.invOwnedOnly}"`)}
    </div><div data-subm-bag data-no-item-tooltip><div class="ws-inventory">${items}</div>
    <p data-subm-empty hidden>没有符合条件的宝石</p></div>
    ${manage?'<button type="button" class="bag-draw" onclick="switchArtifactSubmodalMode(\'draw\')">前往宝石召唤 ›</button>':""}</section>`;
}
function galleryBagFilter(button) {
  const options = [{value:"all",label:"全部品质"},...gemRules().qualities.map(q=>({value:q.id,label:q.name}))];
  workshopChoice(button,"宝石品质",options,wsSubmodalState.invTier,key=>{
    button.textContent=options.find(q=>q.value===key).label+" ▾";
    setSubmodalInvFilter("tier",key);
  });
}
function galleryStockToggle(button) {
  const owned = !wsSubmodalState.invOwnedOnly;
  button.setAttribute("aria-pressed",String(owned));
  setSubmodalInvFilter("owned",owned);
}
function galleryGemSlotStrip(view,slots) {
  return `<nav class="jewel-slots" data-no-item-tooltip aria-label="选择宝石孔">${slots.map(m=>{
    const key = SAVE.girls[view.id].gems?.[m.slot-1];
    return `<button type="button" title="${m.slot}号孔 · ${esc(m.short)}" aria-pressed="${m.slot===view.slot}" onclick="switchArtifactSubmodalSlot(${m.slot})">
      ${key?workshopResourceIcon(key):m.open?"＋":cultivationIcon("lock")}<small>${m.slot}</small></button>`;
  }).join("")}${galleryButton("一键镶满",`autoEquipHeroArtifacts('${view.id}','gems')`)}</nav>`;
}
function galleryGemComparison(view,info) {
  const {equipped:item,selected,open:opened} = info, gem = item?.refine;
  const empty = opened ? "从下方背包选择宝石" : `需 ${info.cost.star} 星 · 金币 ${info.cost.gold} · ${esc(MATS[info.mat].name)} ×${info.cost.mat}${view.slot!==(info.own.sockets||0)+1?"，请先开启前一孔":""}`;
  const action = !opened ? galleryButton("开孔","workshopSlotAction('gem_socket')","amber",info.canSocket) :
    galleryButton(item?"更换":"镶嵌","equipInArtifactSubmodal(false)","amber",!!selected?.count && !info.locked && selected.id!==item?.id);
  const before = gem?.gem2 && gemBonuses(gem).flat;
  const after = selected?.refine?.gem2 && gemBonuses(selected.refine).flat;
  const compare = after ? [...new Set([...Object.keys(after),...Object.keys(before||{})])]
    .map(k=>`${GEM_EFFECT_NAMES[k]||k} ${before?.[k]||0} → ${after[k]||0}`).join(" · ") : "";
  const bar = `<div class="gem-compare"><b>${selected ? esc(gemRules().families[selected.family]?.name || selected.name) : "选择宝石"}</b>
    <span title="${esc(compare)}">${esc(compare)}</span>${action}</div>`;
  const preview = gem?.gem2 ? "" : `<div class="gem-wait">${selected ? galleryGemDescription(selected,true)+galleryGemStats(selected) : cultivationIcon("gems")}<p>${empty}</p>
    ${galleryButton("宝石召唤","switchArtifactSubmodalMode('draw')","blue")}</div>`;
  return {bar,preview,empty};
}
function galleryGemEquip(view,st,info) {
  const {equipped:item,open:opened}=info, gem=item?.refine;
  const rank = view.gemMode==="rank";
  const train = gem?.gem2 ? `<nav>${galleryButton("强化","openGemTraining('feed')","",true,`aria-pressed="${!rank}"`)}
    ${galleryButton('升阶<small>已筛选同款</small>',"openGemTraining('rank')","",true,`aria-pressed="${rank}"`)}</nav>`:"";
  const {bar,preview,empty}=galleryGemComparison(view,info);
  let right = preview;
  if (gem?.gem2) {
    right = rank ? `<div class="gem-rank">${gem.rank>=60?"已达最高阶":artifactRankPicker("gems",gem,gemRankCost(gem))+
        galleryButton("确认升阶","gemAction('rank')","amber",!!artifactRankSelection("gems",gem,gemRankCost(gem)),"data-gem-rank")}</div>` :
        galleryGemFeed(gem);
  }
  return `<div class="jewel-equip"><section class="jewel-current">
    <strong>${view.slot} 号孔 · ${!opened?"未开启":item?"已镶嵌":"空位"}</strong>
    ${item ? galleryGemDescription(item,true)+galleryGemStats(item)+train : `<div class="gem-wait">${cultivationIcon(opened?"gems":"lock")}${empty}</div>`}
    ${galleryBag(st,info,false)}
    ${bar}</section>
    <section class="jewel-train"><h4>${gem?.gem2 ? rank?"宝石升阶":"宝石强化":"选装对比"}</h4>${right}</section></div>`;
}
function galleryGemFeed(gem) {
  const options = artifactFeedOptions("gems").filter(o=>o.count>0 && o.xp>0);
  const labels = {gem_xp_1:"初级强化石",gem_xp_2:"中级强化石",gem_xp_3:"高级强化石",gem_xp_bank:"储备经验"};
  const rows = options.map(o=>{
    const max = Math.min(10000,o.count), label = labels[o.id] || artifactMaterialName(o.id);
    return `<div data-stone="${esc(o.id)}" data-xp="${o.xp}" data-limit="${max}">
      <button type="button" data-step="toggle" aria-pressed="false" title="${esc(label)} · ${o.xp} 经验">${workshopResourceIcon(o.id)}<b>${esc(label)}</b></button>
      <button type="button" data-step="-1" aria-label="减少${esc(label)}">−</button><output>0/${max}</output>
      <button type="button" data-step="1" aria-label="增加${esc(label)}">＋</button><button type="button" data-step="max">最大</button></div>`;
  }).join("");
  return `<div class="stone-picker" data-gem-target="${esc(gemKey(gem))}">
    <div class="stone-head"><b>按品质自选</b>${galleryButton("苍蓝及以下 ▾","stoneQuality(this)","blue",true,'data-stone-grade="2" aria-haspopup="dialog"')}
    ${galleryButton("一键选取","fillStones(true)","blue")}</div>
    <div class="stone-list" data-no-item-tooltip>${rows || "<p>暂无可用强化材料</p>"}</div><small>选中默认取最大数量，可手动调整</small>
    <div class="stone-total" aria-live="polite"></div>
    <div class="stone-actions">${galleryButton("清空","fillStones(false)")}${galleryButton("确认强化","gemAction('feed')","amber",false,"data-stone-submit")}</div></div>`;
}
function stoneQuality(owner) {
  const opts = ["gem_xp_1","gem_xp_2","gem_xp_3"].map((id,i)=>({value:i+1,label:(galleryQuality(atelierItem(id)?.quality) || ["青绿","苍蓝","绛紫"][i])+"及以下"}));
  workshopChoice(owner,"选择强化石品质",opts,+owner.dataset.stoneGrade,key=>{
    owner.dataset.stoneGrade=key;
    owner.textContent=opts[key-1].label+" ▾";
  });
}
function fillStones(pick) {
  const root = document.querySelector("#ws-submodal .stone-picker");
  if (!root) return;
  const tier = +root.querySelector("[data-stone-grade]").dataset.stoneGrade;
  for (const row of root.querySelectorAll("[data-stone]")) {
    const level = /^gem_xp_([1-3])$/.exec(row.dataset.stone);
    row.dataset.number = pick && level && +level[1]<=tier ? row.dataset.limit : 0;
  }
  updateStones(root);
}
function updateStones(root) {
  const item = gemIdentity(root.dataset.gemTarget);
  let gain = 0, level = item.level, xp = item.xp;
  for (const row of root.querySelectorAll("[data-stone]")) {
    const n = Number(row.dataset.number || 0), max=+row.dataset.limit;
    row.querySelector("output").textContent=n+"/"+max;
    row.querySelector("[aria-pressed]").setAttribute("aria-pressed",String(n>0));
    row.querySelector('[data-step="-1"]').disabled=!n;
    row.querySelector('[data-step="1"]').disabled=row.querySelector('[data-step=max]').disabled=n>=max;
    gain+=n*Number(row.dataset.xp);
  }
  xp+=gain;
  while(level<150) {
    const need=artifactStepXPNeed(item,level);
    if(!need || need>xp) break;
    xp-=need; level++;
  }
  root.querySelector(".stone-total").innerHTML=`<span>获得经验 +${gain.toLocaleString()}</span><b>Lv.${item.level} → Lv.${level}</b>`;
  root.querySelector("[data-stone-submit]").disabled = !gain || item.level>=150;
}
function galleryStoneSelection(root,target) {
  if (root.dataset.gemTarget!==target) return null;
  const options = artifactFeedOptions("gems"), materials = {};
  for (const row of root.querySelectorAll("[data-stone]")) {
    const id=row.dataset.stone, n=Number(row.dataset.number || 0);
    if (!n) continue;
    if (!Number.isSafeInteger(n) || n<1 || n>10000 || !options.some(o=>o.id===id && n<=o.count)) return null;
    materials[id]=n;
  }
  const count=Object.keys(materials).length;
  return count>0 && count<=100 ? materials : null;
}
function galleryGemManage(st,info,parts) {
  const template = document.createElement("template");
  template.innerHTML=parts.management.join("");
  const suite = template.content.querySelector("[data-artifact-management]");
  const wallet = suite.querySelector(".art-wallet-strip");
  wallet.querySelectorAll("span").forEach((entry,i)=>entry.insertAdjacentHTML("afterbegin",atelierIcon(["gem_dust","gem_shard","gem_stellar_core","gem_xp_bank"][i])));
  const top = wallet.outerHTML;
  wallet.remove();
  const panels = suite.querySelectorAll(":scope > .art-mgmt-card");
  ["批量分解","星核熔铸","星屑兑换"].forEach((title,i)=>panels[i].querySelector("h4").textContent=title);
  panels[0].setAttribute("data-gallery-salvage","");
  panels[0].innerHTML=gallerySalvageMarkup(info.selected);
  return {top,body:`<div class="jewel-manage">${galleryBag(st,info,true)}<div class="subm-manage-ops">${suite.outerHTML}</div></div>`};
}
function gallerySalvageMarkup(item) {
  if (item?.count && item.refine?.gem2) {
    const max=Math.min(item.count,10000), dust=gemRules().qualities[item.refine.grade].dust, xp=Math.floor(gemInvestedXP(item.refine)*7/10);
    return `<h4 hidden>批量分解</h4><div class="salvage-item">${galleryGemDescription(item,true)}<b>库存 ${item.count}</b></div>
      <div class="salvage-step"><b>分解数量</b>${galleryButton("−","gallerySalvage(-1)")}<span><output data-gem-salvage-amount>${max}</output> / ${max}</span>
        ${galleryButton("＋","gallerySalvage(1)")}${galleryButton("全部","gallerySalvage(10000)")}
        <input type="range" aria-label="宝石分解数量" min="0" max="${max}" value="${max}" data-gem-salvage-count data-dust="${dust}" data-xp="${xp}" oninput="gallerySalvage(0)"></div>
      <div class="salvage-refund"><b>预计返还</b><output data-gem-salvage-preview>
        <span>${atelierIcon("gem_dust")}星屑 <b data-refund-dust></b></span>
        <span>${atelierIcon("gem_xp_bank")}经验储备 <b data-refund-xp></b></span>
      </output><small>返还已投入经验的 70%</small></div>
      <div class="stone-actions">${galleryButton("清空","gallerySalvage(-10000)")}${galleryButton("确认分解","gemAction('salvage')","amber",true,"data-salvage-submit")}</div>`;
  }
  return `<h4 hidden>批量分解</h4><p class="gem-wait">${item ? esc(item.name)+" · 没有可分解的库存" : "当前筛选下没有可分解的宝石"}</p>`;
}
function gallerySalvage(delta) {
  const root=document.querySelector("#ws-submodal .jewel-manage");
  const input=root?.querySelector("[data-gem-salvage-count]");
  if (!input) return;
  input.value=String(input.valueAsNumber+delta);
  const n=input.valueAsNumber;
  root.querySelector("[data-gem-salvage-amount]").textContent=n;
  root.querySelector("[data-refund-dust]").textContent="+"+(n*input.dataset.dust).toLocaleString();
  root.querySelector("[data-refund-xp]").textContent="+"+(n*input.dataset.xp).toLocaleString();
  root.querySelector("[data-salvage-submit]").disabled=!n;
}
// Keep the search field mounted while typing, including during IME composition.
// A filtered-out item must never remain the target of a destructive action.
function syncGalleryBag(buttons) {
  const view = currentWorkshop(), card = document.getElementById("ws-submodal");
  const bag = card.querySelector(".jewel-bag");
  if (view?.tab!=="gems" || !bag) return;
  const visible = buttons.filter(btn=>!btn.hidden);
  const selected = visible.find(btn=>btn.dataset.workshopItem===view.item) ||
    visible.find(btn=>Number(btn.dataset.stock)>0) || visible[0];
  const id = selected?.dataset.workshopItem || "";
  view.item=id;
  if (bag.dataset.selection===id) return;
  bag.dataset.selection=id;
  for (const btn of buttons) btn.setAttribute("aria-pressed",String(selected===btn));
  const info = workshopSlotInfo(view);
  if (!id) info.selected = null;
  const salvage = card.querySelector("[data-gallery-salvage]");
  if (salvage) {
    salvage.innerHTML=gallerySalvageMarkup(info.selected);
    gallerySalvage(0);
  } else {
    const {bar,preview}=galleryGemComparison(view,info);
    card.querySelector(".gem-compare").outerHTML=bar;
    if (preview) card.querySelector(".jewel-train .gem-wait").outerHTML=preview;
  }
}
function renderGalleryGems(st, view, parts, slots, tabs) {
  const info=workshopSlotInfo(view), manage=st.mode==="manage";
  if (!manage) st.invQuery="";
  const panel=manage ? galleryGemManage(st,info,parts) : {top:galleryGemSlotStrip(view,slots),body:galleryGemEquip(view,st,info)};
  const card=document.getElementById("ws-submodal"), scroll=card.querySelector("[data-subm-bag]")?.scrollTop || 0;
  const old = card.querySelector(".stone-picker");
  const amounts = old && new Map([...old.querySelectorAll("[data-stone]")].map(row=>[row.dataset.stone,+row.dataset.number]));
  const stoneScroll = old?.querySelector(".stone-list").scrollTop;
  openSubmodal({kind:"gems",girlId:view.id,slot:view.slot,mode:st.mode,size:"xl",title:"宝石星环",tabs,topStrip:panel.top,body:panel.body});
  const search=card.querySelector('input[type="search"]');
  if (search) search.value=st.invQuery || "";
  card.querySelector(".jewel-bag").dataset.selection=info.selected?.id || "";
  applySubmodalInventoryFilters();
  card.querySelector("[data-subm-bag]").scrollTop=scroll;
  if (manage) { cultivationManagementTabs(); gallerySalvage(0); }
  const picker=card.querySelector(".stone-picker");
  if (picker) {
    picker.onclick = event=>{
      const button=event.target.closest("[data-step]"), row=button?.closest("[data-stone]");
      if (!row) return;
      const step=button.dataset.step, n=Number(row.dataset.number||0), max=+row.dataset.limit;
      row.dataset.number=step==="max"?max:step==="toggle"?(n?0:max):Math.min(max,Math.max(0,n+Number(step)));
      updateStones(picker);
    };
    if (old && old.dataset.gemTarget===picker.dataset.gemTarget && old.dataset.slot===String(view.slot)) {
      const grade=old.querySelector("[data-stone-grade]");
      picker.querySelector("[data-stone-grade]").replaceWith(grade);
      for (const row of picker.querySelectorAll("[data-stone]")) {
        row.dataset.number=Math.min(amounts.get(row.dataset.stone)||0,+row.dataset.limit);
      }
      picker.querySelector(".stone-list").scrollTop=stoneScroll;
      updateStones(picker);
    } else fillStones(true);
    picker.dataset.slot=view.slot;
  }
}
