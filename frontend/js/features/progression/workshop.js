const WORKSHOP_TABS = {
  overview:"升星", upgrade:"升级", training:"突破", effort:"努力值", skills:"技能加点",
  talent:"角色觉醒", awakening:"技能觉醒", potential:"潜能", individual:"个体洗练",
  weapon:"专武", carry:"藏具", curios:"奇物", sigil:"灵印", gems:"宝石", chips:"芯片",
  archive:"角色档案", bonds:"羁绊"
};
const WORKSHOP_MODULES = {
  growth:{name:"养成",sub:"等级·技能加点",icon:"assets/ui/anime/icon-growth.webp",tabs:["overview","upgrade","training","effort","skills"]},
  awakening:{name:"觉醒",sub:"角色·技能",icon:"assets/ui/anime/icon-awakening.webp",tabs:["talent","awakening","potential","individual"]},
  equipment:{name:"装备",sub:"藏具·奇物·灵印",icon:"assets/ui/anime/icon-equipment.webp",tabs:["weapon","carry","curios","sigil"]},
  astrolabe:{name:"星盘",sub:"宝石·芯片",icon:"assets/ui/anime/icon-astrolabe.webp",tabs:["gems","chips"]},
  archive:{name:"档案",sub:"属性·羁绊",icon:"assets/ui/anime/icon-skills.webp",tabs:["archive","bonds"]}
};
const WORKSHOP_STATS = { ...CULTIVATION_STATS, atk:"物攻",def:"物防",spAtk:"特攻",spDef:"特防",cr: "暴击", cd: "暴伤" };
const WORKSHOP_COLORS = { edge: "#ab5452", aegis: "#38796a", tempo: "#496d9c" };
const WORKSHOP_SIGNS = { ruby: "◆", jade: "❖", sapphire: "◈", wind: "✥", amethyst: "✦", edge: "⟁", aegis: "⬡", tempo: "ϟ" };
let workshopView = null;
let workshopSquadPending = null;
let artifactPool = { epoch:-1, id:"heroes", drops:[], loot:[], quality:"", returnTo:null };

function workshopRules() { return cultivationRules()?.artifacts; }

function workshopTabName(key) { return key === "weapon" && Store.profile?.equipment ? "装备" : WORKSHOP_TABS[key]; }

function workshopTabKeys() {
  const supported = {skills:Store.profile?.training?.skill_pool && typeof trainingSkillPanel === "function",upgrade:Store.profile?.training?.experience && typeof upgradeWorkshopSheet === "function",training:Store.profile?.training && typeof trainingSheet === "function",carry:Store.profile?.carry && typeof carryWorkshopPanel === "function",vigil:Store.profile?.vigil && typeof vigilWorkshopPanel === "function",cases:Store.profile?.cases && typeof casesWorkshopPanel === "function"};
  supported.dispatch = Store.profile?.dispatch && typeof dispatchWorkshopPanel === "function";
  supported.curios = Store.profile?.curios && typeof curioWorkshopPanel === "function";
  supported.effort = supported.training && Store.profile.training.effort_materials?.length;
  supported.individual = cultivationRules()?.individual;
  supported.sigil = typeof sigilEquipmentMarkup === "function";
  supported.awakening = Store.profile?.progression?.rules && SAVE.progression && typeof growthAwakeningMarkup === "function";
  return Object.keys(WORKSHOP_TABS).filter(key => (!Object.hasOwn(supported,key) || supported[key]) && window.HarborAccess?.feature(key) !== false);
}

function workshopEffect(effect) {
  return `${WORKSHOP_STATS[effect.stat]} +${effect.value}${["hp", "atk", "def", "cr", "cd"].includes(effect.stat) ? "%" : ""}`;
}

function workshopItems(tab, slot, variants = true, equipped = [], previewQuality = "") {
  if(tab === "chips" && typeof chipWorkshopAvailable === "function" && chipWorkshopAvailable())return chipWorkshopItems(slot,variants,equipped,previewQuality||"purple");
  if(tab === "gems" && typeof gemRules === "function" && gemRules())return gemWorkshopItems(variants,equipped,previewQuality);
  const rules = workshopRules();
  const inventory = (tab === "gems" ? SAVE.gem_inventory : SAVE.chip_inventory) || {};
  const templates = tab === "gems" ? Object.entries(rules.gem_sets).map(([id, set]) => ({ id, family:id, set, name:GEMS[id].name, effect:GEMS[id].effect, color:GEMS[id].color })) : Object.entries(rules.chip_sets).flatMap(([family, set]) => (slot ? [slot] : rules.chip_stars.map((_, index) => index + 1)).map(position => {
    const id = `${family}_${position}`;
    return { id, family, set, position, name:`${set.name} · ${position}号`, effect:workshopEffect(set.base), color:WORKSHOP_COLORS[family] };
  }));
  const keys = new Set(variants ? [...Object.keys(inventory).filter(key => inventory[key] > 0), ...equipped] : []);
  const compare = (left,right) => {
    const first = artifactIdentity(left), second = artifactIdentity(right);
    return (first.grade || 0)-(second.grade || 0) || first.rank-second.rank || first.level-second.level;
  };
  return templates.flatMap(template => {
    const standard = artifactIdentity(template.id);
    const ids = !variants && previewQuality && standard?.quality ? [artifactProgressKey({...standard,quality:previewQuality})] : [template.id,...Array.from(keys).filter(key=>key && key!==template.id && artifactIdentity(key)?.base===template.id).sort(compare)];
    return ids.map(id => {
    const refine = refinementItem(tab,id), level = refine?.level || 0;
    if (refine?.quality) {
      const grade = Store.profile.artifact_grades.qualities[refine.grade], unit = refine.spec.stat === "cd" ? "%" : "点";
      const flat = `${WORKSHOP_STATS[refine.spec.stat]} +${refine.value}${unit}${refine.extraHp ? ` · 生命 +${refine.extraHp}点` : ""}`;
      const effect = template.id === "wind" ? flat : `${template.effect} · ${flat}`;
      return {...template,id,base:template.id,quality:grade.id,gradeName:grade.name,level,rank:refine.rank,refine,name:`${grade.name}·${template.name} Lv.${level} / ${refine.rank}阶`,effect,count:inventory[id] || 0};
    }
    const effect = refine ? `${template.effect} · ${WORKSHOP_STATS[refine.spec.stat]} +${refine.value}${refine.spec.stat === "cd" ? "%" : " 点"}` : template.effect;
    return { ...template, id, base:template.id, level, refine, name:`${template.name}${level ? ` +${level}` : ""}`, effect, count:inventory[id] || 0 };
    });
  });
}

function workshopItemIcon(item) {
  if (typeof itemIcon === "function") return itemIcon(item.id,{quality:item.quality,name:item.name,effect:item.effect,level:item.level,rank:item.rank,position:item.position});
  const baseId = item?.base || item?.id || "";
  const canAtelier = typeof atelierIcon === "function" && (atelierItem(baseId) || (typeof ATELIER_GEM_CUTS !== "undefined" && ATELIER_GEM_CUTS.has(baseId)) || /^[a-z]+_[1-6]$/.test(baseId));
  const art = canAtelier ? atelierIcon(baseId, item.quality) : `<i class="ws-glyph ${item?.position ? "ws-hex" : "ws-gem"}" style="--item:${item?.color || "#647687"}" aria-hidden="true">${WORKSHOP_SIGNS[item?.family] || (item?.position ? "⬡" : "◆")}${item?.position ? `<sub>${item.position}</sub>` : ""}</i>`;
  return item?.quality ? `<span class="ws-grade-art" data-artifact-quality="${item.quality}" title="${esc(item.name || baseId)}">${art}<b class="ws-grade-seal" aria-hidden="true">${esc((item.gradeName || "").at(-1))}</b></span>` : art;
}

function openWorkshop(id, tab = "overview", focusSelector) {
  if (tab === "overview" && window.HarborAccess?.feature(tab) === false) tab = "upgrade";
  if (window.HarborAccess?.feature(tab) === false) return;
  if (["vigil","dispatch"].includes(tab)) {
    if (typeof openHarborDuty === "function") return openHarborDuty(tab,id);
    // Older isolated integrations may still provide the original activity panels.
    if (!requireGame() || !SAVE.girls[id]?.star || !Store.profile?.[tab]) return;
    workshopView = {epoch:Store.sessionEpoch,id,tab,slot:1,item:""};
    return paintWorkshop(focusSelector);
  }
  if (!requireGame() || !workshopRules() || !GIRLS.some(girl => girl.id === id) || !SAVE.girls[id]?.star || !workshopTabKeys().includes(tab)) return;
  materialReturn = null;
  workshopView = { epoch: Store.sessionEpoch, id, tab, gear:"weapon", slot: tab === "potential" ? Math.min((SAVE.girls[id].potential || 0) + 1, cultivationRules().potential_stars.length) : 1, item: "" };
  paintWorkshop(focusSelector);
}

function workshopSectionIcon(tab) {
  const icon = {
    overview:"star", training:"growth", effort:"effort", weapon:"gear", carry:"loadout", curios:"curio",
    sigil:"wax-seal", gems:"gem", chips:"chip", archive:"codex", bonds:"pact", talent:"portrait-stamp"
  }[tab];
  if (icon) return `assets/gen/ui-${icon}.webp`;
  const anime = {upgrade:"upgrade", skills:"skills", awakening:"awakening", potential:"power", individual:"astrolabe"};
  return `assets/ui/anime/icon-${anime[tab] || "growth"}.webp`;
}
function cultivationRoster() {
  const deployed = new Set(SAVE.squad);
  const quality = { B: 1, A: 2, R: 3, S: 4, SR: 5, SSR: 6 };
  return GIRLS.filter(card => SAVE.girls[card.id]?.star > 0)
    .map(card => ({ card, active: deployed.has(card.id), power: powerOf(card.id) }))
    .sort((a, b) => b.active - a.active || b.power - a.power ||
      quality[b.card.rarity] - quality[a.card.rarity] || SAVE.girls[b.card.id].star - SAVE.girls[a.card.id].star)
    .map(entry => entry.card);
}

function workshopHeader(view,girl,own) {
  const cards = cultivationRoster();
  const iconSrc = workshopSectionIcon(view.tab);
  return `<header class="ws-head ws-commandbar"><button type="button" class="ws-command ws-return" onclick="closeModal()">‹ 返回编队</button><div class="ws-partner-switch"><button type="button" class="ws-partner-arrow" data-workshop-cycle="-1" aria-label="上一位角色" onclick="cycleWorkshopHero(-1)" ${cards.length < 2 ? "disabled" : ""}>‹</button><details class="ws-character-picker"><summary aria-label="切换培养角色"><img src="${esc(girl.img)}" alt=""><span><b>${esc(girl.name)}</b><small>${esc(girl.rarity)} · Lv.${own.level} · ${own.star}星</small></span><i>切换伙伴 ⌄</i></summary><div class="ws-character-grid" aria-label="选择已拥有角色">${cards.map(card => `<button type="button" data-workshop-hero="${card.id}" aria-pressed="${card.id === girl.id}" onclick="switchWorkshopHero('${card.id}')"><img src="${esc(card.img)}" alt="" loading="lazy"><span>${esc(card.name)}</span><small>Lv.${SAVE.girls[card.id].level}</small></button>`).join("")}</div></details><button type="button" class="ws-partner-arrow" data-workshop-cycle="1" aria-label="下一位角色" onclick="cycleWorkshopHero(1)" ${cards.length < 2 ? "disabled" : ""}>›</button></div><div class="ws-head-right"><button type="button" class="ws-command ws-loadout-btn" onclick="openQuickLoadoutSubmodal('${girl.id}')" title="查看当前可用的装配"><img src="assets/gen/ui-loadout.webp" alt=""><span>装配总览</span></button><span class="ws-header-seal"><img src="${iconSrc}" alt=""><span>${esc(workshopTabName(view.tab))}</span></span></div></header>`;
}
function switchWorkshopHero(id) {
  const view=currentWorkshop();
  if (!view || !SAVE.girls[id]?.star || !GIRLS.some(card => card.id === id)) return;
  workshopView={epoch:Store.sessionEpoch,id,tab:view.tab,gear:view.gear || "weapon",slot:view.tab === "potential" ? Math.min((SAVE.girls[id].potential || 0)+1,cultivationRules().potential_stars.length) : 1,item:"",effortMaterial:view.effortMaterial,skillLine:view.skillLine};
  paintWorkshop(`[data-workshop-hero="${id}"]`);
}
function cycleWorkshopHero(direction) {
  const view=currentWorkshop();
  if (!view || ![-1,1].includes(direction)) return;
  const cards=cultivationRoster(), index=cards.findIndex(card => card.id === view.id);
  if (cards.length > 1) switchWorkshopHero(cards[(index+direction+cards.length)%cards.length].id);
}

function currentWorkshop() {
  return Store.ready() && workshopRules() && workshopView?.epoch === Store.sessionEpoch && SAVE.girls[workshopView.id]?.star > 0 ? workshopView : null;
}

function visibleWorkshop() {
  return document.querySelector('#page-cultivation.active .hero-workshop, #modal-mask:not(.hidden):not([hidden]) .hero-workshop');
}

function selectWorkshopTab(tab) {
  const view = currentWorkshop();
  if (view && Object.hasOwn(WORKSHOP_TABS, tab)) openWorkshop(view.id, tab, `[data-workshop-tab="${tab}"]`);
}

function workshopModule(tab) {
  return Object.keys(WORKSHOP_MODULES).find(key => WORKSHOP_MODULES[key].tabs.includes(tab)) || "growth";
}
function selectWorkshopModule(key) {
  const view = currentWorkshop(), module = WORKSHOP_MODULES[key];
  if (!view || !module) return;
  const tab = module.tabs.find(tab => workshopTabKeys().includes(tab));
  if (tab) openWorkshop(view.id,tab,`[data-workshop-module="${key}"]`);
}
function workshopModuleKey(event) {
  const keys = Object.keys(WORKSHOP_MODULES).filter(key=>WORKSHOP_MODULES[key].tabs.some(tab=>workshopTabKeys().includes(tab))), index = keys.indexOf(event.target.dataset.workshopModule);
  if (index < 0 || !["ArrowLeft","ArrowRight","Home","End"].includes(event.key)) return;
  event.preventDefault();
  selectWorkshopModule(keys[event.key === "Home" ? 0 : event.key === "End" ? keys.length-1 : (index + (event.key === "ArrowRight" ? 1 : -1) + keys.length) % keys.length]);
}

function selectWorkshopSlot(slot) {
  const view = currentWorkshop();
  if (!view) return;
  const limit = { gems: workshopRules().gem_sockets.length, chips: workshopRules().chip_stars.length, potential: cultivationRules().potential_stars.length }[view.tab];
  if (!Number.isInteger(slot) || !limit || slot < 1 || slot > limit) return;
  const sameSlot = view.slot === slot;
  view.slot = slot; view.item = "";
  view.inventoryOpen = ["gems","chips"].includes(view.tab) && typeof openArtifactSubmodal !== "function";
  paintWorkshop(`[data-workshop-slot="${slot}"]`);
  if (["gems","chips"].includes(view.tab) && typeof openArtifactSubmodal === "function") {
    const info = workshopSlotInfo(view);
    if (info.open && (!info.equipped || sameSlot)) openArtifactSubmodal(view.id, view.tab, slot, "equip");
  }
}

function focusWorkshopSlot(slot) {
  const view = currentWorkshop();
  if (!view || !["gems","chips"].includes(view.tab)) return;
  const limit = view.tab === "gems" ? workshopRules().gem_sockets.length : workshopRules().chip_stars.length;
  if (!Number.isInteger(slot) || slot < 1 || slot > limit) return;
  view.slot = slot; view.item = ""; view.inventoryOpen = false;
  paintWorkshop(`[data-quick-slot="${slot}"]`);
}

function selectWorkshopItem(id) {
  const view = currentWorkshop();
  if (!view || !["gems", "chips"].includes(view.tab)) return;
  const item = workshopItems(view.tab, view.slot, true, SAVE.girls[view.id][view.tab] || []).find(option => option.id === id);
  if (!item) return;
  view.item = id;
  view.inventoryOpen = !(typeof isSubmodalOpen === "function" && isSubmodalOpen());
  paintWorkshop(`[data-workshop-item="${item.id}"]`);
}

function workshopGirlById(id) {
  if (!id) return undefined;
  if (typeof GIRLS_BY_ID !== "undefined") return GIRLS_BY_ID.get(id);
  if (typeof GIRLS !== "undefined" && Array.isArray(GIRLS)) {
    if (workshopGirlById.src !== GIRLS) {
      workshopGirlById.src = GIRLS;
      workshopGirlById.map = new Map(GIRLS.map(entry => [entry.id, entry]));
    }
    return workshopGirlById.map.get(id);
  }
  return undefined;
}

function workshopSlotInfo(view) {
  const own = SAVE.girls[view.id], rules = workshopRules(), girl = workshopGirlById(view.id);
  const gems = view.tab === "gems", slots = gems ? own.gems || [] : own.chips || [];
  const open = gems ? view.slot <= (own.sockets || 0) : own.star >= rules.chip_stars[view.slot - 1];
  const locked = !gems && !!((own.chip_locks || 0) & (1 << (view.slot - 1)));
  const items = workshopItems(view.tab, view.slot, true, slots), equipped = items.find(item => item.id === slots[view.slot - 1]);
  const selected = items.find(item => item.id === view.item) || equipped || items.find(item => item.count > 0) || items[0];
  const cost = gems ? rules.gem_sockets[view.slot - 1] : null, mat = MAT_BY_RARITY[girl.rarity];
  const canSocket = gems && view.slot === (own.sockets || 0) + 1 && own.star >= cost.star && SAVE.gold >= cost.gold && (SAVE.mats[mat] || 0) >= cost.mat;
  return { own, slots, open, locked, items, equipped, selected, cost, mat, canSocket };
}

function workshopSlotControls(view, info) {
  const gems = view.tab === "gems", kind = gems ? "gem" : "chip";
  const canEquip = info.open && !info.locked && info.selected.count > 0 && info.equipped?.id !== info.selected.id;
  const options = [{ action: `${kind}_equip`, name: info.equipped ? "替换" : "装入", ready: canEquip }, { action: `${kind}_remove`, name: "卸下", ready: info.open && !info.locked && !!info.equipped }];
  if (gems && !info.open) return [{ action: "gem_socket", name: "开启此孔", ready: info.canSocket }];
  if (!gems) options.push({ action: "chip_lock", name: info.locked ? "解除保护" : "锁定芯片", ready: info.open && !!info.equipped });
  if(info.equipped?.refine?.gem2)return options;
  if (info.equipped?.quality) {
    const item = info.equipped.refine, prices = artifactPrices(view.tab,item), ready = costs => info.open && !info.locked && !!costs && Object.entries(costs).every(([material,amount])=>(SAVE.mats[material] || 0)>=amount);
    const reform=typeof reformUI==='function'&&reformUI(),feed=reform?artifactFeedSelection(view.tab):prices.level;
    const feedReady=reform?info.open&&!info.locked&&item.level<150&&Object.keys(feed).length>0&&Object.entries(feed).every(([id,n])=>artifactMaterialStock(view.tab,id)>=n):ready(prices.level);
    const rankReady=reform?!!artifactRankSelection(view.tab,item,Store.profile.artifact_grades.rank_rivets[item.rank-1]):!!prices.rank&&Object.entries(prices.rank).every(([id,n])=>((view.tab==='gems'?SAVE.gem_inventory:SAVE.chip_inventory)?.[id]||0)>=n);
    options.push({action:`${kind}_level`,name:prices.level ? `投入升级材料` : "等级已满",ready:feedReady}, {action:`${kind}_rank`,name:prices.rank ? `升至 ${item.rank+1} 阶` : "阶位已满",ready:info.open && !info.locked && !!prices.rank && rankReady && item.level>=prices.rankLevel});
  } else if (info.equipped?.refine) {
    const rules = Store.profile.equipment.refinement, level = info.equipped.level, material = gems ? rules.gem_mat : rules.chip_mat;
    const available = level < rules.costs.length;
    options.push({ action:`${kind}_refine`, name:available ? `精炼当前装配至 +${level + 1}` : "精炼已满", ready:info.open && !info.locked && available && (SAVE.mats[material] || 0) >= rules.costs[level] && (SAVE.mats.forge_ore || 0) >= rules.ore_costs[level] });
  }
  return options;
}

let workshopSlotPending = null;
async function workshopSlotAction(action) {
  const view = currentWorkshop();
  if (!view || !["chips", "gems"].includes(view.tab) || workshopSlotPending?.epoch === Store.sessionEpoch) return;
  const info = workshopSlotInfo(view);
  if (!workshopSlotControls(view, info).some(option => option.action === action && option.ready)) return;
  const fields = { girl_id: view.id, count: view.slot };
  if (action.endsWith("_equip")) fields.item_id = info.selected.id;
  if (/_refine$|_level$|_rank$/.test(action)) fields.item_id = info.equipped.id;
  if (action === "chip_lock") fields.enabled = !info.locked;
  if(/_(level|refine)$/.test(action) && typeof reformUI === "function" && reformUI()) {
    fields.materials=artifactFeedSelection(view.tab);
    if(!Object.keys(fields.materials).length || Object.entries(fields.materials).some(([id,n])=>artifactMaterialStock(view.tab,id)<n))return;
    if(Object.keys(fields.materials).some(id=>artifactIdentity(id))&&!confirmArtifactMaterials(fields.materials,'吞噬升级'))return;
  }
  if(action.endsWith('_rank')&&typeof reformUI==='function'&&reformUI()) {
    fields.materials=artifactRankSelection(view.tab,info.equipped.refine,Store.profile.artifact_grades.rank_rivets[info.equipped.refine.rank-1]);
    if(!fields.materials){toast('请选择足量的同款升阶副本');return;}
    if(!confirmArtifactMaterials(fields.materials,'升阶'))return;
  }
  const pending = workshopSlotPending = {epoch:Store.sessionEpoch};
  try {
    const result = await Store.mutate(action, fields);
    if (!result || view.epoch !== Store.sessionEpoch || !Store.ready()) return;
    refreshCultivationViews(view.id);
    toast((result.drops || []).join(" · ") || "装配已确认");
    return result;
  } finally { if (workshopSlotPending === pending) workshopSlotPending = null; }
}

function workshopDial(girl, tab, slots, selected) {
  const total = slots.length;
  const points = slots.map((_, index) => {
    const angle = (2 * Math.PI * index / total) - Math.PI / 2;
    return [50 + 36 * Math.cos(angle), 50 + 36 * Math.sin(angle)];
  });
  const onPage = document.querySelector('#page-cultivation.active');
  const art = {gems:'dial',potential:'calibrate',chips:'armillary'}[tab] || 'armillary';
  return `<div class="ws-dial dial-${tab}"><span class="ws-dial-art ui-art" data-art="${art}" aria-hidden="true"></span><div class="ws-center"><img src="${girl.img}" alt="${esc(girl.name)}"><b>${esc(girl.name)}</b></div>${slots.map((slot, index) => `<button type="button" class="ws-node ${slot.state} ${selected === index + 1 ? "is-selected" : ""}" style="left:${points[index][0]}%;top:${points[index][1]}%;--item:${slot.color || "#647687"}" data-workshop-slot="${index + 1}" aria-pressed="${selected === index + 1}" aria-label="${esc(slot.label)}" title="${esc(slot.label)}" onclick="selectWorkshopSlot(${index + 1})"><span class="at-node-art">${slot.item ? workshopItemIcon(slot.item) : onPage ? (slot.state==='is-closed' ? cultivationIcon('lock') : tab==='potential' ? cultivationIcon('star') : '<i>✦</i>') : typeof atelierEmptySocket === "function" ? atelierEmptySocket(tab,slot.state) : slot.symbol}</span><small>${slot.level ? `Lv.${slot.level}` : index + 1}</small></button>`).join("")}</div>`;
}

function workshopSetLedger(tab, slots, selected) {
  if(tab === "gems" && typeof gemRules === "function" && gemRules())return gemSetLedger(SAVE.girls[currentWorkshop()?.id] || {gems:slots});
  const rules = workshopRules(), gems = tab === "gems";
  return `<section class="ws-ledger"><h4>套装共鸣 <small>同卡累计</small></h4>${Object.entries(gems ? rules.gem_sets : rules.chip_sets).map(([family, set]) => {
    const count = slots.filter(id => { const base = artifactIdentity(id)?.base; return gems ? base === family : base?.split("_")[0] === family; }).length;
    const next = set.tiers.find(tier => count < tier.count);
    return `<details ${family === selected.family ? "open" : ""}><summary><b>${esc(set.name)}</b> ${count} 件 <small>${next ? `下档 ${next.count} 件` : "全档激活"}</small></summary><div>${set.tiers.map(tier => `<span class="${count >= tier.count ? "is-active" : ""}">${count >= tier.count ? "✓ " : ""}${tier.count} 件 · ${workshopEffect(tier)}</span>`).join("")}</div></details>`;
  }).join("")}</section>`;
}

function workshopRefinementInfo(view, info) {
  if(view.tab === "gems" && typeof gemRules === "function" && gemRules())return gemCultivationPanel(view,info);
  const item = info.equipped, rules = Store.profile?.equipment?.refinement;
  if (!item?.refine || !rules) return "";
  if(item.quality && typeof reformUI === "function" && reformUI())return artifactReformReadout(view,info);
  if (item.quality) {
    const current=item.refine, grades=Store.profile.artifact_grades, prices=artifactPrices(view.tab,current), next=prices.level && artifactGradeStats({...current,level:current.level+1},current.spec);
    const costs = amounts => Object.entries(amounts).map(([key,cost])=>`${esc(Store.profile.items?.items?.[key]?.name || key)} ${SAVE.mats[key] || 0}/${cost}`).join(" · ");
    const measure = stats => `${WORKSHOP_STATS[current.spec.stat]} +${stats.value}${current.spec.stat === "cd" ? "%" : "点"}${stats.extraHp ? ` · 生命 +${stats.extraHp}点` : ""}`;
    return `<section class="refine-readout ws-grade-readout" data-refinement="${item.id}"><h4>单件培养 <small>${esc(item.gradeName)} · Lv.${current.level}/${grades.level_max} · ${current.rank}/${grades.rank_max}阶</small></h4><dl><dt>等级</dt><dd>${measure(current)}${next ? ` → ${measure(next)}<br>${costs(prices.level)}` : " · 已满级"}</dd><dt>阶位</dt><dd>${prices.rank ? `升至 ${current.rank+1} 阶需 Lv.${prices.rankLevel}${current.level < prices.rankLevel ? "（未达到）" : ""}<br>${costs(prices.rank)}` : "已达最高阶"}</dd></dl>${workshopGradeEffects(current)}<small>同族同名效果只取最强；卸下保留品质、等级和阶位。</small></section>`;
  }
  const {spec, value, level} = item.refine, material = view.tab === "gems" ? rules.gem_mat : rules.chip_mat;
  const label = Store.profile.equipment.materials[material]?.name || material, next = spec.base + Math.floor((level + 1) / spec.every) * spec.step;
  const terms = {atk:"攻击",hp:"生命",def:"防御",spd:"速度",cr:"暴击",cd:"暴伤",skill:"怒气技伤害", shield:"开场生命护盾", rage:"开场怒气", rage_gain:"普攻额外怒气", heal:"治疗与技能护盾", counter:"受击反震（防御比例）", leech:"命中汲取生命"};
  const unit = spec.stat === "cd" ? "%" : " 点";
  return `<section class="refine-readout" data-refinement="${item.id}"><h4>单件精炼 <small>+${level} / ${rules.costs.length}</small></h4><p>基础${WORKSHOP_STATS[spec.stat]} +${spec.base}${unit} · 当前 +${value}${unit}${level < rules.costs.length ? ` → +${next}${unit}` : ""}</p>${level < rules.costs.length ? `<p>${esc(label)} ${SAVE.mats[material] || 0}/${rules.costs[level]} · 星锻矿 ${SAVE.mats.forge_ore || 0}/${rules.ore_costs[level]}</p>` : ""}<ul>${spec.effects.map(effect => `<li class="${level >= effect.level ? 'is-active' : ''}"><b>+${effect.level} ${esc(effect.name)}</b> · ${terms[effect.effect]} +${effect.value}${["atk","hp","def","spd","rage","rage_gain"].includes(effect.effect) ? " 点" : "%"}</li>`).join("")}</ul><small>同一角色的同族效果只触发一份；卸下保留精炼等级。</small></section>`;
}

function workshopGradeEffects(item) {
  const terms = {atk:"攻击",hp:"生命",def:"防御",spd:"速度",cr:"暴击",cd:"暴伤",skill:"怒气技伤害",shield:"开场生命护盾",rage:"开场怒气",rage_gain:"普攻额外怒气",heal:"治疗与技能护盾",counter:"受击反震（防御比例）",leech:"命中汲取生命"};
  return `<ul class="ws-grade-effects">${artifactGradeEffects(item).map(effect=>`<li class="${effect.active ? "is-active" : ""}"><b>${esc(effect.gate)} · ${esc(effect.name)}</b> ${terms[effect.effect]} +${effect.value}${["atk","hp","def","spd","rage","rage_gain"].includes(effect.effect) ? " 点" : "%"}${effect.gate === "每阶" ? "（每升一阶 +1）" : ""}</li>`).join("")}</ul>`;
}

function workshopEquipment(view, girl) {
  if(view.tab === "chips" && typeof chipWorkshopAvailable === "function" && chipWorkshopAvailable())return chipWorkshopPanel(view,girl);
  const info = workshopSlotInfo(view), rules = workshopRules(), gems = view.tab === "gems";
  const selected = info.selected, symbol = gems ? "◇" : "⬡", positions = gems ? rules.gem_sockets : rules.chip_stars;
  const nodes = positions.map((spec, index) => {
    const item = workshopItems(view.tab, index + 1, true, info.slots).find(item => item.id === info.slots[index]);
    const open = gems ? (info.own.sockets || 0) > index : info.own.star >= spec;
    const locked = !gems && !!((info.own.chip_locks || 0) & (1 << index));
    return { state: !open ? "is-closed" : item ? "is-filled" : "", item, symbol: item ? WORKSHOP_SIGNS[item.family] : open ? symbol : "·", color: item?.color, label: `${index + 1}号 · ${!open ? "未解锁" : item?.name || "空位"}${locked ? " · 已保护" : ""}` };
  });
  const controls = workshopSlotControls(view, info);
  const bonuses = Object.entries(artifactBonuses(info.own)).filter(([,value]) => value > 0).map(([stat,value]) => workshopEffect({stat,value}));
  return `<div class="ws-layout"><section class="ws-list" data-artifact-inventory><small class="ws-kicker">INVENTORY</small><h4>${gems ? "宝石背包" : "芯片背包"}</h4><p>${gems ? "可选宝石" : `适配 ${view.slot} 号槽`} · 未装配数量</p><div class="ws-inventory">${info.items.map(item => `<button type="button" data-workshop-item="${item.id}" data-artifact-quality="${esc(item.quality || "")}" class="${item.id === selected.id ? "is-selected" : ""}" aria-pressed="${item.id === selected.id}" onclick="selectWorkshopItem('${item.id}')">${workshopItemIcon(item)}<span><b>${esc(item.name)}</b><small>${esc(item.effect)}</small></span><em>×${item.count}</em></button>`).join("")}</div><button type="button" class="ws-link" onclick="openArtifactDraw('${view.tab}')">前往${gems ? "宝石" : "芯片"}召唤 ›</button></section>
    <section class="ws-instrument"><div class="ws-instrument-title"><small>${gems ? "ASTRAL SOCKETS" : "CIRCUIT ARRAY"}</small><b>${gems ? "九曜星环" : "六方阵列"}</b></div>${workshopDial(girl, view.tab, nodes, view.slot)}<p>${gems ? `已开孔 ${info.own.sockets || 0}/${positions.length}` : `已装配 ${info.slots.filter(Boolean).length}/${positions.length}`} · ${girl.rarity} · ${info.own.star} 星</p></section>
    <section class="ws-detail"><small class="ws-kicker">SLOT ${String(view.slot).padStart(2,"0")}</small><h4>${gems ? "宝石孔" : "芯片位"} ${view.slot} <small>${info.open ? info.locked ? "已保护" : "已开启" : "未开启"}</small></h4><p>当前：${info.equipped ? `${esc(info.equipped.name)} · ${esc(info.equipped.effect)}` : "未装配"}</p><div class="ws-preview">${workshopItemIcon(selected)}<div><b>${esc(selected.name)}</b><small>单件 ${esc(selected.effect)} · 库存 ${selected.count}</small></div></div>
    ${!info.open ? `<p class="ws-condition">${gems ? `需 ${info.cost.star} 星、金币 ${SAVE.gold}/${info.cost.gold}、${MATS[info.mat].name} ${SAVE.mats[info.mat] || 0}/${info.cost.mat}。${view.slot !== (info.own.sockets || 0) + 1 ? "请先开启前一孔。" : ""}` : `角色 ${rules.chip_stars[view.slot - 1]} 星开启此槽。`}</p>` : info.locked ? '<p class="ws-condition">解除保护后可替换或卸下。</p>' : ""}
    ${workshopRefinementInfo(view,info)}<div class="ws-actions">${controls.map(option => `<button type="button" data-workshop-action="${option.action}" class="ws-command" ${option.ready ? "" : "disabled"} onclick="workshopSlotAction('${option.action}')">${option.name}</button>`).join("")}</div>${typeof atelierItem === "function" && atelierItem(selected.base) ? `<details class="at-specimen-notes"><summary>物品详情</summary>${atelierItemDetails(selected.id)}</details>` : ""}${workshopSetLedger(view.tab, info.slots, selected)}<p>芯片与套装总加成：${bonuses.length ? bonuses.join(" · ") : "暂无"}</p></section></div>`;
}

function potentialMaterials(own, index) {
  if (index < 0 || index >= (own.potential || 0)) return [];
  const node = potentialNodeProgress(own, index);
  if (!node.required) return [];
  return Object.entries(cultivationRules().potential_stone_xp || {}).map(([id, xp]) => ({
    id, xp, name: Store.profile.items?.items?.[id]?.name || (id === 'potential_xp_2' ? '高级潜能石' : '初级潜能石'),
    stock: SAVE.mats[id] || 0, need: Math.ceil((node.required - node.xp) / xp)
  }));
}

let potentialUpgradePending = null;
async function upgradePotentialNode(id, count) {
  const view = currentWorkshop();
  if (view?.tab !== 'potential' || !Store.ready() || Store.pendingAction || (potentialUpgradePending && potentialUpgradePending.epoch === Store.sessionEpoch)) return;
  const stone = potentialMaterials(SAVE.girls[view.id], view.slot - 1).find(entry => entry.id === id);
  if (!stone || !Number.isInteger(count) || count < 1 || count > Math.min(stone.stock, stone.need)) return;
  const pending = {epoch: Store.sessionEpoch};
  potentialUpgradePending = pending;
  let result;
  try {
    result = await Store.mutate('potential_upgrade', {girl_id:view.id, choice:String(view.slot), item_id:id, count});
  } finally { if (potentialUpgradePending === pending) potentialUpgradePending = null; }
  if (!result || pending.epoch !== Store.sessionEpoch || !Store.ready()) return;
  refreshCultivationViews(view.id);
  toast((result.drops || []).join(' · ') || '潜能经验已增加');
}

function potentialUpgradePanel(own, index) {
  const node = potentialNodeProgress(own, index);
  if (!node.required) return '<p class="potential-hint">此节点已满级</p>';
  const rows = potentialMaterials(own, index).map(({id, xp, name, stock, need}) => {
    const icon = typeof itemIcon === 'function' ? itemIcon(id) : `<img src="assets/ui/items/${id}.png" alt="">`;
    const button = (count, label) => `<button type="button" data-potential-stone="${id}" data-count="${count}" onclick="upgradePotentialNode('${id}',${count})" ${stock < count ? 'disabled' : ''}>${label}</button>`;
    return `<div class="potential-stone">${icon}<span><b>${esc(name)} ×${stock}</b><small>每颗 +${xp} 经验</small></span>
      <div>${need > 1 ? button(1,'投入 1 颗') : ''}${button(need,`升级 ×${need}`)}</div></div>`;
  }).join('');
  return `<section class="potential-feed" aria-label="潜能石升级">${rows}<small>公会战资源岛出产，冠军获得高级石，其余名次获得初级石。升级结余经验保留至满级。</small></section>`;
}

function workshopPotential(view, girl, own) {
  const rules = cultivationRules(), rank = own.potential || 0, mat = MAT_BY_RARITY[girl.rarity];
  const next = cultivationOptions(girl.id).find(option => option.action === 'potential_unlock');
  const nodes = rules.potential_stars.map((star, index) => {
    const level = index < rank ? potentialNodeProgress(own,index).level : 0;
    const ready = index === rank && next?.ready;
    const status = level ? `Lv.${level}` : ready ? '可开启' : '未开启';
    return {level, status, state:level ? 'is-filled' : ready ? 'is-ready' : 'is-closed', symbol:level ? '✦' : index === rank ? '◇' : '·', color:'#358478', label:`节点 ${index + 1} · ${star} 星 · ${status}`};
  });
  const index = view.slot - 1, open = index < rank, page = document.querySelector('#page-cultivation.active');
  const node = potentialNodeProgress(own,index), total = potentialTotalPercent(own);
  const dial = workshopDial(girl,'potential',nodes,view.slot);
  const detail = open ? `<h4>潜能 ${view.slot}</h4><b>Lv.${node.level} / ${node.max}</b>
    <p>生命、双攻、双防<br><strong>+${node.bonus}%</strong>${node.required ? ` → +${node.bonus + node.step}%` : ''}</p>
    ${node.required ? `<div class="potential-xp"><progress aria-label="节点经验" value="${node.xp}" max="${node.required}"></progress>经验 ${node.xp} / ${node.required}</div>` : ''}` :
    `<h4>潜能 ${view.slot}</h4><b>${index === rank ? '下一节点' : '尚未开启'}</b><p>生命、双攻、双防<br><strong>+${rules.potential_per_node}%</strong></p>
    <dl class="ws-values"><div><dt>星级</dt><dd>${own.star} / ${rules.potential_stars[index]}</dd></div><div><dt>${esc(MATS[mat].name)}</dt><dd>${SAVE.mats[mat] || 0} / ${rules.potential_mats[index]}</dd></div></dl>`;
  const actions = open ? potentialUpgradePanel(own,index) : `<div class="${page ? 'cp-actions' : 'ws-actions'}">
    ${page ? `<button type="button" onclick="openMaterialSources('${mat}')">材料来源</button>` : ''}
    <button type="button" class="${page ? 'primary' : 'ws-command'}" data-cultivation-action="potential_unlock" onclick="cultivateGirl('potential_unlock','${girl.id}')" ${index === rank && next?.ready ? '' : 'disabled'}>${index === rank ? '开启节点' : '前置节点未开启'}</button></div>`;
  if (page) return `<section class="cp-potential"><h4 class="cp-line">潜能脉络 ${rank} / ${nodes.length} · 总加成 +${total}%</h4>
    <div class="cp-display">${dial}<section class="cp-slot">${detail}</section></div>${actions}</section>`;
  return `<div class="ws-layout"><section class="ws-list"><small class="ws-kicker">潜能脉络</small><h4>${rank}/${nodes.length} 节点</h4>
    <div class="ws-ranks">${nodes.map(({status}, i) => `<button type="button" class="${index === i ? 'is-selected' : ''}" onclick="selectWorkshopSlot(${i+1})"><b>${String(i+1).padStart(2,'0')}</b><span>${rules.potential_stars[i]} 星</span><small>${status}</small></button>`).join('')}</div></section>
    <section class="ws-instrument"><div class="ws-instrument-title"><small>STELLAR MAP</small><b>六芒潜星</b></div>${dial}<p>生命、双攻、双防 +${total}%</p></section>
    <section class="ws-detail">${detail}${actions}</section></div>`;
}

function selectPotentialMode(mode) {
  const view = currentWorkshop();
  if (!["potential", "individual"].includes(view?.tab) || !["nodes", "individual"].includes(mode)) return;
  selectWorkshopTab(mode === "individual" ? "individual" : "potential");
}

function workshopIVState(own) {
  const rules = cultivationRules().individual;
  const values = own.iv_values?.length === rules.stats.length ? own.iv_values : null;
  const locked = rules.stats.map((_, index) => !!(values && ((own.iv_locks || 0) & (1 << index))));
  const lockCount = locked.filter(Boolean).length;
  const solvent = SAVE.mats.iv_solvent || 0, tokens = rules.lock_tokens?.[lockCount];
  const solventCost = rules.solvent + lockCount * (rules.solvent_per_lock || 0);
  return { rules, values, locked, lockCount, solvent, solventCost, tokens, canRoll: Number.isSafeInteger(tokens) && SAVE.gold >= rules.gold && (SAVE.token || 0) >= tokens && solvent >= solventCost };
}

function workshopIVRadar(state) {
  const {rules, values, locked}=state, point=(i,scale=1)=>{
    const angle=i*Math.PI/3-Math.PI/2;
    return [150+Math.cos(angle)*86*scale,150+Math.sin(angle)*86*scale];
  };
  const polygon=rules.stats.map((_,i)=>point(i,(values?.[i]||0)/rules.max_value).map(v=>`${v/3}%`).join(' ')).join(', ');
  return `<div class="iv-radar-wrap"><span class="radar" role="img" aria-label="六项个体值分布"><span class="ui-art radar-art" data-art="calibrate" aria-hidden="true"></span><span class="radar-value" data-iv-polygon style="--radar-shape:polygon(${polygon})"></span></span>${rules.stats.map(({stat},i)=>{
    const xy=point(i,1.48),name=WORKSHOP_STATS[stat];
    return `<div class="radar-stat ${locked[i]?'locked':''}" style="left:${xy[0]/3}%;top:${xy[1]/3}%"><div class="radar-stat-value"><strong>${values?.[i]??'—'}</strong><button type="button" class="radar-lock" data-iv-lock="${stat}" aria-label="${locked[i]?'解锁':'锁定'}${name}" aria-pressed="${locked[i]}" ${values?'':'disabled'} onclick="workshopIVAction('iv_lock','${stat}')"><span class="ui-art" data-art="${locked[i]?'lock':'unlock'}" aria-hidden="true"></span></button></div><span>${name}</span>${values?.[i]===rules.max_value?'<small>完美</small>':''}</div>`;
  }).join('')}</div>`;
}

function workshopIndividual(own) {
  const state=workshopIVState(own),{rules,values,locked,lockCount}=state,previous=currentWorkshop()?.ivPrevious;
  const full=values?.some((v,i)=>v===rules.max_value&&!locked[i]);
  const growth=starGrowthForOwn(own), primary=cultivationRules().primary_growth;
  const hint=primary ? '每点给对应属性的百分比加成加 1 个百分点。生命、双攻、双防各自再独立乘算，每点 +'+primary.iv_point_bps/100+'%，满值 +'+primary.iv_point_bps*rules.max_value/100+'%。速度只计原加成。' : '每点提升对应属性 '+Number(growth.a.toFixed(3))+'%，加成上限 '+(60+15*growth.tier)+'%。';
  return `<section class="ws-individual"><header class="iv-heading"><div><h4>个体值洗练</h4></div><span>单项上限 ${rules.max_value}</span></header><div class="ws-iv-layout"><section class="individual-top">${workshopIVRadar(state)}<div class="iv-summary"><strong>${values?.reduce((a,b)=>a+b,0)||0}<small> / ${rules.stats.length*rules.max_value}</small></strong><p>当前天赋总值</p><span class="iv-save-tag">结果自动保存</span></div></section><section class="iv-controls"><div class="iv-table"><div class="table-head"><span>属性</span><span>当前值</span><span>本次变化</span><span>状态</span></div>${rules.stats.map(({stat},i)=>{
    const delta=values&&previous?values[i]-previous[i]:0;
    return `<div class="iv-row"><span>${WORKSHOP_STATS[stat]}</span><b class="${values?.[i]===rules.max_value?'positive':''}">${values?.[i]??'—'}<small>${values?.[i]===rules.max_value?' 满值':' / '+rules.max_value}</small></b><b class="${delta>0?'positive':delta<0?'negative':''}">${delta?(delta>0?'+':'')+delta:'—'}</b><small class="${locked[i]?'positive':'muted'}">${locked[i]?'锁定':'可洗'}</small></div>`;
  }).join('')}</div><p class="iv-hint">点击六维图旁的锁可保留该项。${hint}未锁定属性重新随机，可能升高或降低。</p><div class="lock-prices">${rules.lock_tokens.map((price,count)=>`<span class="${count===lockCount?'active':''}">${count} 锁 <b>◇ ${price}</b><small>${rules.solvent+count*(rules.solvent_per_lock||0)} 剂</small></span>`).join('')}</div>${full?'<p class="ws-condition">有满值属性尚未锁定，洗练前会再次提醒。</p>':''}<div class="ws-iv-roll"><b>${lockCount===rules.stats.length?'请先解锁至少一项':`本次：${rules.gold} 金币、${state.solventCost} 洗练剂、${state.tokens} 代币`}<small>持有：${SAVE.gold} 金币、${state.solvent} 洗练剂、${SAVE.token||0} 代币</small></b><button type="button" class="ws-command" data-workshop-action="iv_roll" ${state.canRoll?'':'disabled'} onclick="workshopIVAction('iv_roll')">${lockCount===rules.stats.length?'六项已锁定':'洗练并自动保存 ↻'}</button></div></section></div></section>`;
}

let workshopIVPending = null;
async function workshopIVAction(action, stat, acceptRisk = false) {
  const view = currentWorkshop();
  if (view?.tab !== "individual" || !cultivationRules().individual || workshopIVPending?.epoch === Store.sessionEpoch) return;
  const state = workshopIVState(SAVE.girls[view.id]), fields = { girl_id:view.id };
  if (action === "iv_roll") {
    if (!state.canRoll || stat !== undefined) return;
    const full = state.rules.stats.filter((entry,index) => state.values?.[index] === state.rules.max_value && !state.locked[index]);
    if (full.length && !acceptRisk) return workshopIVConfirm(view, full);
  }
  else if (action === "iv_lock") {
    const index = state.rules.stats.findIndex(entry => entry.stat === stat);
    if (!state.values || index < 0) return;
    fields.choice = stat; fields.enabled = !state.locked[index];
  } else return;
  const pending = {epoch:Store.sessionEpoch};
  const previous = state.values && [...state.values];
  workshopIVPending = pending;
  let result;
  try { result = await Store.mutate(action, fields); }
  finally { if (workshopIVPending === pending) workshopIVPending = null; }
  if (!result || view.epoch !== Store.sessionEpoch || !Store.ready()) return;
  if (action === "iv_roll") view.ivPrevious = previous;
  refreshCultivationViews(view.id);
  toast((result.drops || []).join(" · ") || "个体培养已确认");
}

function workshopIVConfirm(view, stats) {
  if (document.getElementById("iv-max-confirm")) return;
  const dialog = document.createElement("dialog");
  dialog.id = "iv-max-confirm"; dialog.className = "workshop-confirm";
  dialog.innerHTML = `<h3>有满值属性尚未锁定</h3><p>${stats.map(s=>esc(WORKSHOP_STATS[s.stat])).join("、")}已达到满值。继续洗练可能降低，是否先锁定？</p><div class="ws-actions"><button type="button" data-iv-cancel>返回查看</button><button type="button" data-iv-continue>仍然洗练</button><button type="button" class="ws-command" data-iv-protect>先锁定满值</button></div><p role="status"></p>`;
  document.body.append(dialog); dialog.showModal();
  const valid = () => dialog.isConnected && currentWorkshop() === view && view.tab === "individual" && !!visibleWorkshop()?.querySelector('[data-workshop-action="iv_roll"]');
  const close = () => { dialog.close(); dialog.remove(); };
  dialog.addEventListener("cancel",()=>dialog.remove());
  dialog.querySelector("[data-iv-cancel]").onclick=close;
  dialog.querySelector("[data-iv-continue]").onclick=()=>{const current=valid();close();if(current)workshopIVAction("iv_roll",undefined,true);};
  dialog.querySelector("[data-iv-protect]").onclick=async()=>{
    dialog.querySelectorAll("button").forEach(b=>b.disabled=true);
    for(const entry of stats){
      if(!valid()){close();return;}
      const state=workshopIVState(SAVE.girls[view.id]),index=state.rules.stats.findIndex(s=>s.stat===entry.stat);
      if(state.values?.[index]!==state.rules.max_value)continue;
      if(!state.locked[index])await workshopIVAction("iv_lock",entry.stat);
      if(!valid()){close();return;}
      if(!workshopIVState(SAVE.girls[view.id]).locked[index]){
        dialog.querySelector('[role="status"]').textContent="锁定未完成，请返回查看后重试。";
        dialog.querySelectorAll("button").forEach(b=>b.disabled=false);return;
      }
    }
    close();toast("满值属性已锁定，请确认更新后的消耗再洗练");
  };
}

function workshopPortrait(girl, own) {
  const element = ELEM[girl.elem], role = {sdps:"突击",adps:"群攻",support:"辅助",tank:"守护",heal:"治疗"}[girl.role] || girl.role;
  return `<div class="ws-portrait ws-hero-print" ${typeof trainingFrame === "function" ? trainingFrame(own) : ""} style="--hero-accent:${esc(element.color)}"><span class="ws-stamp-art" aria-hidden="true"></span><span class="ws-hero-art" aria-hidden="true" style="background-image:url('${esc(girl.img)}')"></span><div class="ws-card-caption"><small>${esc(girl.rarity)} · ${esc(element.name)}系 · ${esc(role)}</small><b>${esc(girl.name)}</b><span><span data-workshop-level>Lv.${own.level}</span> · ${own.star} 星</span>${typeof trainingGradeTag === "function" ? trainingGradeTag(own) : ""}</div></div>`;
}

function workshopCardPanel(girl, own, readyMap = {}, powerDelta = 0) {
  const stats = finalStats(girl.id), cap = cardLevelLimit(), full = own.level >= cap, maximum = full ? 0 : cardLevelCost(own.level);
  const element = ELEM[girl.elem] || { name: "", color: "#d68a3e" };
  const role = { sdps:"突击", adps:"群攻", support:"辅助", tank:"守护", heal:"治疗" }[girl.role] || girl.role;
  const power = powerOf(girl.id);
  const quickLv1 = !full && typeof computeHeroUpgradePlan === "function" ? computeHeroUpgradePlan(own, 1) : null;
  const curio = typeof curioIdentity === "function" ? curioIdentity(own.curio) : null;
  const curioTitle = curio && typeof curioRules === "function" ? (curioRules()?.templates?.[curio.template]?.name || "奇物") : "";
  const carryId = own.carry || "";
  const relicTitle = curio ? curioTitle : carryId && typeof carryName === "function" ? carryName(carryId) : "点击装配";
  const relicSub = curio ? `奇物 · Lv.${curio.level}` : carryId ? `藏具 · Lv.${carryLevel(own.carry_xp || 0)}` : "奇物/藏具";
  const relicOnclick = curio || !carryId ? `openArtifactSubmodal('${girl.id}','curios',1,'equip')` : `openCarryPickerSubmodal('${girl.id}')`;
  const relicArt = curio && typeof curioItemIcon === "function" ? curioItemIcon(curio) : carryId && typeof atelierIcon === "function" ? atelierIcon(carryId) : `<img src="assets/ui/anime/icon-astrolabe.webp" alt="">`;
  const gemCount = (own.gems || []).filter(Boolean).length, chipCount = (own.chips || []).filter(Boolean).length;
  const activeTab = currentWorkshop()?.tab || "overview";
  const cutoutSrc = girl.battleImg || girl.img;
  return `<aside class="ws-card-panel hero-sanctum-stage" data-workshop-portrait="${girl.id}" style="--hero-accent:${esc(element.color)}">
    <div class="hero-topline">
      <div class="hero-rarity-wrap">
        <span class="hero-rarity-crest r-${esc(girl.rarity)}">${esc(girl.rarity)}</span>
        <span class="hero-meta-pill">${esc(element.name)}系 · ${esc(role)}</span>
      </div>
      <div class="hero-grade-wrap">
        ${typeof trainingGradeTag === "function" ? trainingGradeTag(own) : ""}
        ${own.awakening ? `<span class="hero-awake-pill">技能觉醒 ${own.awakening}阶</span>` : ""}
      </div>
    </div>
    <div class="hero-nameplate">
      <h2 class="hero-title-name">${esc(girl.name)}</h2>
      <span class="hero-lv-badge" data-workshop-level>Lv.${own.level}</span>
    </div>
    <div class="hero-live-stage">
      <span class="hero-halo-ring" aria-hidden="true"></span>
      <span class="hero-halo-glow" aria-hidden="true"></span>
      ${workshopStarCrown(own.star)}
      <img class="hero-cutout" src="${esc(cutoutSrc)}" alt="${esc(girl.name)}">
      <button type="button" class="hero-relic-orb ${curio || carryId ? "is-equipped" : ""}" onclick="${relicOnclick}" title="快捷配置奇物与藏具">
        <span class="hero-relic-art">${relicArt}</span>
        <b>${esc(relicTitle)}</b>
        <small>${esc(relicSub)}</small>
      </button>
    </div>
    <div class="hero-power-plaque ${powerDelta > 0 ? "is-rising" : ""}">
      <img class="power-crest-ic" src="assets/ui/anime/icon-power.webp" alt="" aria-hidden="true">
      <span class="power-label">战力</span>
      <strong class="power-value">${power.toLocaleString()}</strong>
      ${powerDelta > 0 ? `<em class="power-delta" aria-live="polite">+${powerDelta.toLocaleString()} ↑</em>` : ""}
    </div>
    <div class="ws-card-xp hero-xp-strip">
      <div class="hero-xp-meta">
        <small data-workshop-exp>${maximum ? `经验 ${(own.exp || 0).toLocaleString()} / ${maximum.toLocaleString()}` : `已达上限 Lv.${cap}`}</small>
        ${quickLv1 ? `<button type="button" class="hero-quick-lv-btn" onclick="quickHeroUpgrade(1)" title="消耗经验书立即升 1 级">＋1级</button>` : ""}
      </div>
      <progress aria-label="本级经验" max="${maximum || 1}" value="${maximum ? own.exp || 0 : 1}"></progress>
    </div>
    <div class="hero-shortcuts" role="group" aria-label="高频培养快捷入口">
      <button type="button" class="${activeTab === "upgrade" ? "is-current" : ""} ${readyMap.upgrade ? "has-dot" : ""}" onclick="selectWorkshopTab('upgrade')">
        <span class="shortcut-orb"><img src="assets/ui/anime/icon-upgrade.webp" alt=""></span>
        <b>升级</b>
        <small>Lv.${own.level}</small>
      </button>
      <button type="button" class="${activeTab === "weapon" ? "is-current" : ""} ${readyMap.weapon ? "has-dot" : ""}" onclick="selectWorkshopTab('weapon')">
        <span class="shortcut-orb"><img src="assets/ui/anime/icon-equipment.webp" alt=""></span>
        <b>装备</b>
        <small>专武+${own.weapon_level || 0}</small>
      </button>
      <button type="button" class="${["gems","chips"].includes(activeTab) ? "is-current" : ""} ${readyMap.gems || readyMap.chips ? "has-dot" : ""}" onclick="selectWorkshopTab('gems')">
        <span class="shortcut-orb"><img src="assets/ui/anime/icon-astrolabe.webp" alt=""></span>
        <b>星盘</b>
        <small>${gemCount}宝·${chipCount}芯</small>
      </button>
      <button type="button" onclick="openQuickLoadoutSubmodal('${girl.id}')">
        <span class="shortcut-orb"><img src="assets/ui/anime/icon-loadout.webp" alt=""></span>
        <b>总览</b>
        <small>一屏装配</small>
      </button>
    </div>
    <dl class="ws-card-values hero-stat-grid">${Object.entries({hp:"生命",atk:"物攻",def:"物防",spAtk:"特攻",spDef:"特防",spd:"速度",cr:"暴击",cd:"暴伤"}).map(([key,label]) => `<div><dt>${label}</dt><dd>${(stats[key] || 0).toLocaleString()}${key === "cr" || key === "cd" ? "%" : ""}</dd></div>`).join("")}</dl>
  </aside>`;
}

function workshopSquadButton(id) {
  const active = SAVE.squad.includes(id), full = !active && SAVE.squad.length >= SQUAD_LIMIT;
  const pending = workshopSquadPending?.epoch === Store.sessionEpoch;
  const label = pending ? "正在确认编队…" : full ? `队伍已满（${SAVE.squad.length}/${SQUAD_LIMIT}）` : active ? "移出队伍" : "加入队伍";
  return `<button type="button" class="ws-command" data-workshop-action="squad" onclick="workshopSquadAction()" ${pending || full ? "disabled" : ""}>${label}</button>`;
}

async function workshopSquadAction() {
  const view = currentWorkshop();
  if (!view || workshopSquadPending?.epoch === Store.sessionEpoch) return;
  const active = SAVE.squad.includes(view.id);
  if (!active && SAVE.squad.length >= SQUAD_LIMIT) return;
  const squad = active ? SAVE.squad.filter(id => id !== view.id) : [...SAVE.squad, view.id];
  const token = { epoch:Store.sessionEpoch };
  workshopSquadPending = token;
  paintWorkshop();
  let result;
  try { result = await Store.mutate("squad", { squad }); }
  finally {
    if (workshopSquadPending === token) workshopSquadPending = null;
    if (token.epoch === Store.sessionEpoch && Store.ready()) {
      const current = visibleWorkshop()?.dataset.cultivationCard;
      if (result) refreshCultivationViews(view.id);
      if (current && (!result || current !== view.id)) paintWorkshop();
    }
  }
}

function cultivationStarPage(girl, own) {
  const id = girl.id, rules = cultivationRules(), step = growthStarStep(girl,own), limit = growthStarMax();
  const next = starMilestones(id).find(entry => entry.star === step?.next);
  const bonus = starGrowthFactors(id).bonuses || {};
  const mat = MAT_BY_RARITY[girl.rarity], extra = recyclableShards(girl,own);
  const boosts = Object.entries(bonus).map(([stat,value]) => `<span>${cultivationIcon(stat)}${starStatLabel(stat)} <b>${starBonusLabel(stat,value)}</b></span>`);
  const costs = step ? [["shards:"+id,step.shards,(own.shards || 0)],[mat,step.material,materialStock(mat)]] : [];
  const stars = Array.from({length:limit},(_,i) => {
    const angle = 2 * Math.PI * i / limit;
    const x = 50 + 42 * Math.sin(angle), y = 50 - 42 * Math.cos(angle);
    return `<i data-star-index="${i+1}" class="${i<own.star?'lit':''}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%">${cultivationIcon('star')}</i>`;
  });
  const pathButton = `<button type="button" class="${step?'':'primary'}" onclick="openCultivationStarRoute()">查看星级路线</button>`;
  const salvage = extra ? `<button type="button" onclick="confirmShardDecompose('${id}',${extra})">分解多余碎片 ×${extra}</button>` : '';
  const sources = `<button type="button" onclick="openMaterialSources('shards:${id}')">碎片来源</button>`;
  const plus = star => '+' + Number(primaryStarBonus(id,star).toFixed(2)) + '%';
  return `<section class="cp-growth" data-current-star="${own.star}">
    <div class="cp-star-banner">
      <div class="cp-track" aria-label="当前 ${own.star} 星">${cultivationIcon('power')}${stars.join('')}</div>
      <div class="cp-next" data-star-growth>
        <h3><strong>${own.star}</strong> / ${limit} 星</h3>
        <b>${next ? `${next.star} 星 · ${esc(next.name || '')} ${esc(next.stat ? starBonusLabel(next.stat,next.percent) : next.description)}` : step ? `下一档 · ${step.next} 星` : '已满星'}</b>
        ${rules.primary_growth ? `<small>生命、双攻、双防　${plus(own.star)} ${step ? ' → '+plus(step.next) : ''}</small>` : ''}
      </div>
    </div>
    ${boosts.length ? `<h4 class="cp-line">累计加成</h4><div class="cp-boosts">${boosts.join('')}</div>` : ''}
    ${step ? `<div class="cp-costs">${costs.map(([key,need,have])=>`<button type="button" onclick="openMaterialSources('${key}')">${workshopResourceIcon(key)}<span>${esc(materialName(key))}<b class="${have<need?'short':''}">${have.toLocaleString()} / ${need.toLocaleString()}</b></span></button>`).join('')}
      </div>` : ''}
    <div class="cp-actions">${step ? pathButton + `<button type="button" class="primary" data-cultivation-action="star" onclick="starUp('${id}')" ${step.ready?'':'disabled'}>升至 ${step.next} 星</button>` : (salvage || sources) + pathButton}</div>
    ${step ? `<div class="cp-more">${sources}${salvage}</div>` : ''}</section>`;
}

function openCultivationStarRoute() {
  const view = currentWorkshop();
  if (view?.tab !== 'overview') return;
  const star = SAVE.girls[view.id].star;
  const rows = starMilestones(view.id).map(entry => {
    const next = entry.star === star + 1;
    return `<li data-star-milestone="${entry.star}" class="${entry.active ? 'lit' : next ? 'next' : ''}">
      <b>${entry.star} 星</b>${cultivationIcon(entry.stat || 'star')}<span>${esc(entry.name || '')} ${esc(entry.description)}</span>
      <small>${entry.active ? '已生效 ✓' : next ? '下一档' : '未解锁'}</small></li>`;
  });
  showSmartOverlay('星级效果路线',`<ol class="cp-path">${rows.join('')}</ol>`,{kind:'star-route',size:'lg'});
}

function workshopOverview(girl, own) {
  if (document.querySelector("#page-cultivation.active")) return cultivationStarPage(girl,own);
  const extra = recyclableShards(girl,own);
  const tabs = workshopTabKeys();
  return `<section class="ws-paper"><small class="ws-kicker">养成 · 升星突破</small><h4>${esc(girl.name)} · ${own.star}星</h4>${starTrainingMarkup(girl.id)}<div class="cultivation-buttons">
    ${tabs.includes("upgrade") ? `<button type="button" class="ws-command" onclick="selectWorkshopTab('upgrade')">等级投喂 ›</button>` : cultivationButton(girl.id,cultivationOptions(girl.id).find(option => option.action === "use_manual"))}
    ${tabs.includes("awakening") ? `<button type="button" class="ws-command" onclick="selectWorkshopTab('awakening')">技能觉醒 ›</button>` : ""}
    ${roleAwakeningState(own)?.unlocked ? `<button type="button" class="ws-command" onclick="selectWorkshopTab('talent')">角色觉醒 ›</button>` : ""}
    ${extra ? `<button type="button" class="ws-command" onclick="confirmShardDecompose('${girl.id}',${extra})">分解多余碎片 ×${extra}</button>` : ""}
  </div></section>`;
}
function workshopArchive(girl, own) {
  const stats = finalStats(girl.id), skill = growthSkill(girl.id);
  const attributes = {hp:"生命",atk:"物攻",def:"物防",spAtk:"特攻",spDef:"特防",spd:"速度",cr:"暴击",cd:"暴伤",ehr:"命中",res:"抵抗"};
  const extraSkills = (girl.atlas?.skills || []).filter(entry => ![girl.skills.normal.name,growthRageDefinition(girl).name].includes(entry.name));
  return `<section class="ws-paper ws-archive"><h4>${esc(girl.name)}</h4><p>${esc(girl.desc)}</p>
    ${document.querySelector("#page-cultivation.active") ? cultivationStats(girl.id,true) : `<div class="ws-stats">${Object.entries(attributes).map(([stat,name]) => `<span>${name}<b>${(stats[stat] || 0).toLocaleString()}${["cr","cd"].includes(stat) ? "%" : ""}</b></span>`).join("")}</div>`}
    <div class="ws-skills"><article><h4>普攻 · ${esc(girl.skills.normal.name)}</h4><p>${esc(girl.skills.normal.desc)}</p></article>
      ${extraSkills.map(entry => `<article><h4>${esc(entry.type || "技能")} · ${esc(entry.name)}</h4><p>${esc(entry.text || entry.description || "")}</p></article>`).join("")}
      <article><h4>怒气 · ${esc(skill.name)}</h4><p>${esc(skill.desc)}</p></article>
    </div><button type="button" class="ws-command" onclick="openCodex('${girl.id}')">完整图鉴与技能预演 ›</button>${document.querySelector('#page-cultivation.active') ? '<button class="ws-command" type="button" onclick="openCultivationFormation()">调整出战布阵</button>' : ''}</section>`;
}

function workshopWeapon(girl, own) {
  const rules = cultivationRules(), weapon = rules.weapons[girl.id];
  const level = own.weapon_level || 0, awake = own.weapon_awake || 0, rune = rules.engravings[own.weapon_rune];
  const options = cultivationOptions(girl.id);
  return `<div class="ws-folio"><section class="ws-paper"><small class="ws-kicker">绑定专武</small><h4>${esc(weapon.name)} +${level}</h4><p>${CULTIVATION_STATS[weapon.stat]} +${level * rules.weapon_per_level}% · 每级 +${rules.weapon_per_level}%</p><div class="ws-gauge"><i style="width:${100 * level / rules.weapon_ore.length}%"></i></div><h4>专武觉醒 ${awake}/${rules.weapon_cores.length}</h4><p>每阶生命 +${rules.weapon_vitality_per_awake}%、初始怒气 +${rules.weapon_rage_per_awake}</p><div class="cultivation-buttons">${options.filter(option => ["weapon_upgrade","weapon_awaken"].includes(option.action)).map(option => cultivationButton(girl.id, option)).join("")}</div><h4>铭刻 · ${rune ? esc(rune.name) : "未铭刻"}</h4><p>专武 +${rules.weapon_rune_level} · 每次 ${rules.weapon_rune_ore} 星锻矿（持有 ${SAVE.mats.forge_ore || 0}） · 重刻替换</p><div class="cultivation-buttons">${options.filter(option => option.action === "weapon_engrave").map(option => cultivationButton(girl.id, option)).join("")}</div></section></div>`;
}

function renderCultivation(selectedId) {
  const page = document.getElementById("page-cultivation");
  if (!page || !requireGame()) return;
  const view = currentWorkshop();
  if (selectedId && SAVE.girls[selectedId]?.star && workshopRules()) return openWorkshop(selectedId);
  if (view && workshopTabKeys().includes(view.tab)) return paintWorkshop();
  const id = cultivationRoster()[0]?.id;
  if (id && workshopRules()) return openWorkshop(id);
  page.innerHTML = `<div class="cultivation-empty"><h2>角色培养</h2><p>${id ? "等待培养规则同步" : "召唤伙伴后即可开始培养"}</p>
    <button type="button" class="ws-command" onclick="nav('page-home')">返回首页</button>
    <button type="button" class="ws-command" onclick="nav('page-gacha')">前往召唤</button>
    <button type="button" class="ws-command" onclick="openWorkshopRecovery()">分解与重生</button></div>`;
}

function filterCultivationRoster(query) {
  const roster = document.querySelector("#page-cultivation .cultivation-portraits");
  if (!roster) return;
  const text = query.trim().toLocaleLowerCase();
  let matches = 0;
  for (const button of roster.querySelectorAll("[data-workshop-hero]")) {
    button.hidden = !button.title.toLocaleLowerCase().includes(text);
    if (!button.hidden) matches++;
  }
  roster.querySelector("[role=status]").hidden = matches > 0;
}

const CULTIVATION_GROUPS = [
  {name:"养成", icon:"star", tabs:["overview","upgrade","training","effort","talent","potential","individual"]},
  {name:"技能", icon:"atk", tabs:["skills","awakening"]},
  {name:"装备", icon:"def", tabs:["weapon","carry","curios","sigil","gems","chips"]},
  {name:"档案", icon:"archive", tabs:["archive","bonds"]}
];
const CULTIVATION_AXES = ["hp","atk","def","spAtk","spDef","spd"];
function cultivationIcon(key) {
  return `<img class="cp-icon" src="assets/ui/module-replica/cultivation/${key}.webp" alt="">`;
}

function cultivationStats(id, extended = false) {
  const stats = finalStats(id);
  const axes = extended ? [...CULTIVATION_AXES, "cr", "cd", "ehr", "res"] : CULTIVATION_AXES;
  return `<dl class="cp-stats">${axes.map(key => {
    const value = stats[key] ?? 0, unit = ["cr","cd"].includes(key) ? "%" : "";
    const full = value.toLocaleString() + unit;
    const compact = !extended && value >= 10000000 ? formatCurrency(value) : full;
    const size = compact.length > 8 ? "is-wide" : compact.length > 6 ? "is-long" : "";
    return `<div data-stat="${key}"><dt>${cultivationIcon(key)}${starStatLabel(key)}</dt><dd class="${size}" title="${esc(full)}">${esc(compact)}</dd></div>`;
  }).join("")}</dl>`;
}

function cultivationStage(girl, own, delta) {
  const element = ELEM[girl.elem], power = powerOf(girl.id);
  const role = {sdps:"突击",adps:"群攻",support:"辅助",tank:"守护",heal:"治疗"}[girl.role] || girl.role;
  const name = `${element?.name || ""}系 · ${role}`;
  return `<aside class="cp-stage" data-workshop-portrait="${girl.id}">
    <img class="cp-figure" src="${esc(girl.battleImg || girl.img)}" alt="${esc(girl.name)}" draggable="false">
    <div class="cp-identity"><strong>${esc(girl.rarity)}</strong><h2>${esc(girl.name)}</h2>
      <button type="button" title="${esc(name)} · 下一位角色" aria-label="下一位角色" onclick="cycleWorkshopHero(1)">›</button>
      <b data-workshop-level>Lv.${own.level}</b></div>
    <div class="cp-stars" aria-label="${own.star} 星"><span class="${own.star > 6 ? 'high' : ''}" aria-hidden="true">${"★".repeat(own.star)}</span><b>${own.star}星</b></div>
    <div class="cp-meta">${esc(name)} ${typeof trainingGradeTag === 'function' ? trainingGradeTag(own) : ''}</div>
    <div class="cp-rating"><div class="cp-power">${cultivationIcon('power')}战力 <strong title="${power.toLocaleString()}">${power >= 10000000 ? formatCurrency(power) : power.toLocaleString()}</strong>${delta ? `<em aria-live="polite">+${delta.toLocaleString()}</em>` : ''}</div>
      <button type="button" onclick="selectWorkshopTab('archive')">${cultivationIcon('stats')}属性详情</button>
      ${cultivationStats(girl.id)}</div>
  </aside>`;
}

function cultivationHeader(girl) {
  const wallets = ['gold','token'].map(id => `<button type="button" class="cp-wallet" onclick="openMaterialSources('${id}')" aria-label="获取${esc(materialName(id))}"><img src="assets/ui/items/${id}.webp" alt="">${formatCurrency(SAVE[id] || 0)}<b>＋</b></button>`);
  return `<header class="cp-head"><button type="button" class="cp-back" aria-label="返回首页" onclick="nav('page-home')"><span>角色培养</span></button>
    ${wallets.join('')}
    <button class="hud-action-btn is-loadout" type="button" onclick="openQuickLoadoutSubmodal('${girl.id}')">${cultivationIcon('def')}全身装配</button>
    <button class="hud-action-btn is-supply" type="button" onclick="openCultivationSupplies()">${cultivationIcon('archive')}培养物资</button>
    <button class="hud-action-btn is-recovery" type="button" data-workshop-recovery onclick="openWorkshopRecovery()">♻ 分解与重生</button></header>`;
}

function cultivationBook(view, content, readyMap) {
  const available = workshopTabKeys(), groups = CULTIVATION_GROUPS.map(group => ({...group, tabs:group.tabs.filter(key => available.includes(key))})).filter(group => group.tabs.length);
  const active = groups.find(group => group.tabs.includes(view.tab)) || groups[0];
  const labels = {weapon:"武器",gems:"宝石",skills:"技能加点",talent:"角色觉醒",individual:"洗练",archive:"角色档案"};
  return `<section class="ws-work-pane" data-workshop-pane>
    <nav class="cp-groups" aria-label="培养分类">${groups.map(group => `<button type="button" aria-pressed="${active===group}" class="${group.tabs.some(key=>readyMap[key])?'cp-ready':''}" onclick="selectWorkshopTab('${active===group ? view.tab : group.tabs[0]}')">${cultivationIcon(group.icon)}${group.name}</button>`).join("")}</nav>
    <div class="cp-paper"><nav class="ws-rail" aria-label="培养项目">${groups.map(group => `<div ${active===group?'':'hidden'}>${group.tabs.map(tab => `<button type="button" class="${readyMap[tab]?'cp-ready':''}" data-workshop-tab="${tab}" aria-pressed="${tab===view.tab}" onclick="selectWorkshopTab('${tab}')">${labels[tab] || workshopTabName(tab)}</button>`).join("")}</div>`).join('')}</nav>
    <div class="ws-pane-body">${content}</div></div></section>`;
}

function cultivationPageMarkup(view, girl, roster, header, stage, book) {
  const portraits = roster.map(card => `<button type="button" title="${esc(card.name)}" aria-label="${esc(card.name)}" data-workshop-hero="${card.id}" aria-pressed="${card.id === girl.id}" onclick="switchWorkshopHero('${card.id}')"><img src="${esc(card.img)}" loading="lazy" alt="" draggable="false"></button>`).join("");
  return `${header}
    <div class="hero-workshop cultivation-frame" data-workshop-frame data-cultivation-card="${girl.id}" data-tab="${view.tab}">
      <aside class="cultivation-roster" aria-label="选择伙伴">
        <input type="search" class="cultivation-search" aria-label="搜索伙伴" placeholder="⌕ 搜索" oninput="filterCultivationRoster(this.value)">
        <div class="cultivation-portraits">${portraits}<small role="status" hidden>未找到</small></div>
      </aside>
      ${stage}
      <div class="cultivation-center">${book}</div>
    </div>`;
}

function paintWorkshop(focusSelector) {
  const view = currentWorkshop();
  if (!view) return;
  const girl = workshopGirlById(view.id), own = SAVE.girls[view.id];
  let content;
  switch (view.tab) {
    case "upgrade": content = upgradeWorkshopSheet(view,girl,own); break;
    case "awakening": content = growthAwakeningMarkup(view.id); break;
    case "vigil": content = vigilWorkshopPanel(view.id,view.vigilChoice); break;
    case "dispatch": content = dispatchWorkshopPanel(view); break;
    case "training": case "effort": case "skills": content = trainingSheet(view,girl); break;
    case "carry": content = carryWorkshopPanel(view.id,view.carryChoice); break;
    case "curios": content = curioWorkshopPanel(view); break;
    case "chips": case "gems": content = workshopEquipment(view, girl); break;
    case "potential": content = workshopPotential(view,girl,own); break;
    case "individual": content = workshopIndividual(own); break;
    case "weapon": content = Store.profile.equipment && typeof atelierGearPanel === "function" ? atelierGearPanel(view,girl,own) : workshopWeapon(girl, own); break;
    case "archive": content=workshopArchive(girl,own); break;
    case "bonds": content=collectionMarkup(girl.id,own); break;
    case "talent": content = `<div class="ws-paper ws-specialty">${roleAwakeningMarkup(view.id, own)}</div>`; break;
    case "sigil": content = `<div class="ws-paper ws-specialty">${!own.sigil && document.querySelector('#page-cultivation.active') ? `<button type="button" class="cp-shrine cp-seal" onclick="openSigilPicker('${view.id}')"><b>＋</b><span>尚未装备灵印</span></button>` : ''}${sigilEquipmentMarkup(view.id, own)}</div>`; break;
    default: content = workshopOverview(girl, own) + (typeof cardExchangeCommands === "function" ? cardExchangeCommands(girl, own) : "") + `<details class="ws-paper ws-source-drawer"><summary>获取来源 · ${esc(girl.name)}</summary><p>${esc(cardSourceDescription(girl))}</p>${own.copies > 0 ? `<button type="button" class="ws-command" onclick="recycleWorldCopy('${girl.id}')">留存整卡 ×${own.copies} · 分解 1 张为 ${girl.dupGain} 枚专属碎片</button>` : ""}</details>`;
  }
  if (["gems","chips","curios"].includes(view.tab)) content = workshopArtifactLayout(view,girl,content);
  content += workshopMissingMaterials(view,girl,own);
  const page = document.querySelector("#page-cultivation.active");
  const previous = visibleWorkshop();
  const prevPaneBody = previous?.querySelector(".ws-pane-body"), scroll = document.querySelector("#modal-box .mb-scroll");
  const sameView = previous?.dataset.cultivationCard === view.id && previous.dataset.tab === view.tab;
  const offset = sameView ? (scroll?.scrollTop || 0) : 0;
  const paneOffset = sameView ? (prevPaneBody?.scrollTop || 0) : 0;
  const sectionOffset = sameView ? (previous.querySelector(".ws-work-pane")?.scrollTop || 0) : 0;
  const active = document.activeElement;
  if (!focusSelector && previous?.contains(active)) {
    if (active.matches(".cultivation-search")) focusSelector = ".cultivation-search";
    else if (active.matches(".ws-head select")) focusSelector = ".ws-head select";
    else for (const attribute of ["data-choice","data-workshop-card","data-workshop-filter","data-skill-auto","data-skill-buy","data-skill-up","data-effort-stat","data-training-action","data-carry-action","data-gear-action","data-atelier-gear","data-workshop-action","data-iv-lock","data-workshop-item","data-workshop-slot","data-workshop-hero","data-role-node","data-workshop-tab","data-cultivation-action"]) {
      const value = active.getAttribute(attribute);
      if (value && /^[a-z0-9_@~.!-]+$/i.test(value)) { focusSelector = `[${attribute}="${value}"]`; break; }
    }
  }
  const nowPower = powerOf(girl.id);
  const powerDelta = previous?.dataset.cultivationCard === girl.id && workshopLastPower !== null && nowPower > workshopLastPower ? nowPower - workshopLastPower : 0;
  workshopLastPower = nowPower;
  const readyMap = workshopTabReadyMap(girl, own);
  if (page) {
    const query = SAVE.girls[previous?.dataset.cultivationCard]?.star ? page.querySelector(".cultivation-search")?.value || "" : "";
    const rosterOffset = page.querySelector(".cultivation-portraits")?.scrollTop || 0;
    const header = cultivationHeader(girl), stage = cultivationStage(girl,own,powerDelta);
    const roster = cultivationRoster(), order = roster.map(card => card.id).join(",");
    const book = cultivationBook(view,content,readyMap);
    // Keep the portrait and search in place while the confirmed character data is unchanged.
    const snapshot = previous?.cultivationSnapshot;
    if (snapshot && previous.parentElement === page && snapshot.header === header && snapshot.stage === stage && snapshot.order === order) {
      previous.dataset.tab = view.tab;
      const center = previous.querySelector('.cultivation-center');
      center.innerHTML = book;
      window.UI?.enhanceContainer?.(center);
    } else {
      page.innerHTML = cultivationPageMarkup(view,girl,roster,header,stage,book);
      page.querySelector('.cultivation-frame').cultivationSnapshot = {header,stage,order};
      page.querySelector(".cultivation-search").value = query;
      if (query) filterCultivationRoster(query);
      page.querySelector(".cultivation-portraits").scrollTop = rosterOffset;
      if (previous?.dataset.cultivationCard !== view.id) page.querySelector('[data-workshop-hero][aria-pressed="true"]')?.scrollIntoView?.({block:"nearest"});
      window.UI?.enhanceContainer?.(page);
    }
  } else {
    showModal(`<h3 class="workshop-modal-title sr-only">角色培养舱</h3>${workshopSanctumHeader(girl)}<div class="hero-workshop ws-frame anime-workshop-grid" data-workshop-frame data-cultivation-card="${girl.id}" data-tab="${view.tab}">${workshopCardPanel(girl,own,readyMap,powerDelta)}<section class="ws-work-pane" data-workshop-pane>${workshopSubTabs(view,readyMap)}<div class="ws-pane-body">${content}</div></section><aside class="ws-rail" aria-label="角色培养五大模块">${workshopModuleRail(view,readyMap)}</aside></div>`);
    document.querySelector("#modal-box .mb-scroll").scrollTop = offset;
  }
  const workshop = visibleWorkshop();
  workshop.querySelector(".ws-pane-body").scrollTop = paneOffset;
  workshop.querySelector(".ws-work-pane").scrollTop = sectionOffset;
  if (view.inventoryOpen) filterWorkshopInventory(view.inventoryQuery || "");
  if (typeof isSubmodalOpen === "function" && isSubmodalOpen()) {
    if (typeof refreshWorkshopSubmodal === "function" && !wsSubmodalPainting) refreshWorkshopSubmodal();
    return;
  }
  let focus = focusSelector ? workshop.querySelector(focusSelector) : null;
  if (focusSelector?.startsWith("[data-role-node=") && (!focus || focus.disabled)) {
    focus = workshop.querySelector("[data-role-node]:not(:disabled)") || workshop.querySelector('[data-role-layer][aria-pressed="true"]');
  }
  const selected = page ? '[data-workshop-tab][aria-pressed="true"]' : '[data-workshop-module][aria-pressed="true"]';
  (focus && !focus.disabled && !focus.closest("details:not([open])") ? focus : workshop.querySelector(selected))?.focus({ preventScroll:true });
}

function workshopInventory(open) {
  const view=currentWorkshop();
  if(!view||!["gems","chips","curios"].includes(view.tab))return;
  if(open&&typeof openArtifactSubmodal==="function"){view.inventoryOpen=false;return openArtifactSubmodal(view.id,view.tab,view.slot||1,"equip");}
  view.inventoryOpen=!!open;paintWorkshop();
}

function setWorkshopInventoryFilter(kind, val) {
  const view=currentWorkshop();
  if(!view?.inventoryOpen)return;
  if(kind==='owned')view.inventoryOwnedOnly=!!val;
  if(kind==='tier')view.inventoryTierFilter=val||'all';
  for(const btn of document.querySelectorAll('[data-inv-filter-owned]'))btn.setAttribute('aria-pressed',String((btn.dataset.invFilterOwned==='1')===!!view.inventoryOwnedOnly));
  for(const btn of document.querySelectorAll('[data-inv-filter-tier]'))btn.setAttribute('aria-pressed',String(btn.dataset.invFilterTier===(view.inventoryTierFilter||'all')));
  filterWorkshopInventory(view.inventoryQuery||'');
}

function filterWorkshopInventory(value) {
  const view=currentWorkshop();
  if (!view?.inventoryOpen) return;
  view.inventoryQuery=value;
  const query=value.trim().toLocaleLowerCase();
  const ownedOnly=!!view.inventoryOwnedOnly,tier=view.inventoryTierFilter||'all';
  const tierMap={mythic:['stellar','galaxy','apocalypse','chaos','origin'],legend:['red','orange'],epic:['gold','purple'],common:['blue','green','white','']};
  const buttons=[...document.querySelectorAll('[data-slot-inventory] .ws-inventory>button,[data-slot-inventory] .curio-bag>button')];
  buttons.forEach(button=>{
    const countText=button.querySelector('em')?.textContent||'';
    const countNum=Number(countText.replace(/[^\d]/g,''))||0;
    const qKey=button.dataset.artifactQuality||'';
    const matchText=!query||button.textContent.toLocaleLowerCase().includes(query);
    const matchOwned=!ownedOnly||countNum>0;
    const matchTier=tier==='all'||(tierMap[tier]||[]).includes(qKey);
    button.hidden=!(matchText&&matchOwned&&matchTier);
  });
  const empty=document.querySelector('[data-inventory-empty]');
  if(empty) empty.hidden=!buttons.length||buttons.some(button=>!button.hidden);
  const count=document.querySelector('[data-inventory-count]');
  if(count) count.textContent=`显示 ${buttons.filter(button=>!button.hidden).length} / ${buttons.length} 项`;
}

function workshopSlotMetaList(view, own) {
  if (view.tab === "curios") return [];
  const rules = workshopRules(), gems = view.tab === "gems";
  const v4 = !gems && typeof chipWorkshopAvailable === "function" && chipWorkshopAvailable();
  const positions = gems ? rules.gem_sockets : rules.chip_stars;
  return positions.map((spec, idx) => {
    const open = gems ? (own.sockets || 0) > idx : own.star >= spec;
    const locked = !gems && !!((own.chip_locks || 0) & (1 << idx));
    const raw = (gems ? own.gems : own.chips)?.[idx] || "";
    let short = !open ? (gems ? "未开孔" : `${spec}星开`) : "空位", quality = "";
    if (open && raw) {
      if (gems && typeof gemIdentity === "function" && gemIdentity(raw)) {
        const g = gemIdentity(raw); quality = g.quality; short = gemRules().families[g.family]?.name || "宝石";
      } else if (v4 && typeof chipIdentity === "function" && chipIdentity(raw)) {
        const c = chipIdentity(raw); quality = c.quality; short = chipRules().families[c.family]?.name || "芯片";
      } else {
        const parsed = typeof artifactIdentity === "function" ? artifactIdentity(raw) : null;
        quality = parsed?.quality || "";
        short = gems ? (GEMS[parsed?.base || raw]?.name || "宝石") : (v4 ? "旧芯片" : (Store.profile?.items?.items?.[parsed?.base || raw]?.name || "芯片"));
      }
    }
    return { slot: idx + 1, open, locked, hasItem: !!raw, short, quality };
  });
}

function workshopCompareMarkup(view, own) {
  if (view.tab === "curios" && typeof curioRules === "function" && curioRules()) {
    const eq = curioIdentity(own.curio), bag = curioBag(), sel = bag.find(v => v.key === view.curioChoice) || bag[0] || null;
    const r = curioRules();
    const canEquip = !!sel && sel.key !== own.curio && (!sel.i.bound || sel.i.bound === view.id) && !eq?.open;
    return {
      canEquip,
      html: `<div class="art-compare-grid">
        <div class="art-compare-card" ${eq ? `data-artifact-quality="${esc(eq.quality)}"` : ""}>
          <span class="art-compare-kicker">当前槽位装配</span>
          ${eq ? `<div class="art-selected-mini">${typeof curioItemIcon === "function" ? curioItemIcon(eq) : ""}<div><b>${esc(curioName(eq))}</b><small>${esc(curioFormatStats(curioBonuses(eq).flat, false))}${eq.open ? " · 🕯️已启封" : ""}</small></div></div>` : '<p class="art-empty-inline">当前奇物槽为空</p>'}
        </div>
        <div class="art-compare-card is-target" ${sel ? `data-artifact-quality="${esc(sel.i.quality)}"` : ""}>
          <span class="art-compare-kicker">当前选中库存</span>
          ${sel ? `<div class="art-selected-mini">${typeof curioItemIcon === "function" ? curioItemIcon(sel.i) : ""}<div><b>${esc(curioName(sel.i))} · 库存×${sel.n}</b><small>${esc(curioFormatStats(curioBonuses(sel.i).flat, false))}${sel.i.bound && sel.i.bound !== view.id ? ` · 绑定其他伙伴` : ""}</small></div></div>` : '<p class="art-empty-inline">请从下方库存选择奇物</p>'}
        </div>
      </div>`
    };
  }
  const info = workshopSlotInfo(view), eq = info.equipped, sel = info.selected;
  const v4 = view.tab === "chips" && typeof chipWorkshopAvailable === "function" && chipWorkshopAvailable();
  const selStock = v4 ? (sel ? SAVE.chip_inventory?.[sel.id] || 0 : 0) : (sel?.count || 0);
  const canEquip = info.open && !info.locked && selStock > 0 && eq?.id !== sel?.id && (!v4 || !!chipIdentity(sel?.id));
  return {
    canEquip,
    html: `<div class="art-compare-grid">
      <div class="art-compare-card" ${eq?.quality ? `data-artifact-quality="${esc(eq.quality)}"` : ""}>
        <span class="art-compare-kicker">当前 ${view.slot}号槽装配${info.locked ? " · 🔒保护中" : !info.open ? " · 未开启" : ""}</span>
        ${eq ? `<div class="art-selected-mini">${workshopItemIcon(eq)}<div><b>${esc(eq.name)}</b><small>${esc(eq.effect)}</small></div></div>` : `<p class="art-empty-inline">${info.open ? "当前槽位尚未装入物品" : "此槽位尚未开启"}</p>`}
      </div>
      <div class="art-compare-card is-target" ${sel?.quality ? `data-artifact-quality="${esc(sel.quality)}"` : ""}>
        <span class="art-compare-kicker">当前选中库存</span>
        ${sel ? `<div class="art-selected-mini">${workshopItemIcon(sel)}<div><b>${esc(sel.name)} · 库存×${selStock}</b><small>${esc(sel.effect)}</small></div></div>` : '<p class="art-empty-inline">请从下方库存选择物品</p>'}
      </div>
    </div>`
  };
}

async function equipAndReturnWorkshop() {
  const view = currentWorkshop();
  if (!view || !["gems","chips","curios"].includes(view.tab)) return;
  const epoch = Store.sessionEpoch;
  if (view.tab === "curios" && typeof curioAction === "function") {
    const targetKey = view.curioChoice;
    await curioAction("equip");
    if (epoch === Store.sessionEpoch && currentWorkshop() === view && SAVE.girls?.[view.id]?.curio === targetKey) {
      view.inventoryOpen = false; paintWorkshop();
    }
    return;
  }
  const v4 = view.tab === "chips" && typeof chipWorkshopAvailable === "function" && chipWorkshopAvailable();
  const info = workshopSlotInfo(view), targetId = info.selected?.id;
  if (!targetId) return;
  if (v4) await chipAction("equip");
  else await workshopSlotAction(view.tab === "gems" ? "gem_equip" : "chip_equip");
  const currentSlotId = (view.tab === "gems" ? SAVE.girls?.[view.id]?.gems : SAVE.girls?.[view.id]?.chips)?.[view.slot - 1];
  if (epoch === Store.sessionEpoch && currentWorkshop() === view && currentSlotId === targetId) {
    view.inventoryOpen = false; paintWorkshop();
  }
}

function workshopQuickSlotOps(view, own) {
  if (view.tab === "curios") {
    const item = typeof curioIdentity === "function" ? curioIdentity(own.curio) : null;
    if (!item) return "";
    return `<button type="button" class="art-chip-btn is-ghost" data-quick-slot-action="curio_remove" onclick="curioAction('remove')" ${item.open ? "disabled" : ""}>${item.open ? "🕯️ 启封中不可卸下" : "卸下奇物"}</button>`;
  }
  const info = workshopSlotInfo(view);
  if (view.tab === "gems") {
    if (!info.open) {
      return `<span class="art-pill-meta">开孔需 ${info.cost.star}星 · 金币${info.cost.gold} · ${esc(MATS[info.mat].name)}×${info.cost.mat}</span><button type="button" class="art-chip-btn" data-quick-slot-action="gem_socket" onclick="workshopSlotAction('gem_socket')" ${info.canSocket ? "" : "disabled"}>⚡ 就地开启此孔</button>`;
    }
    return info.equipped ? `<button type="button" class="art-chip-btn is-ghost" data-quick-slot-action="gem_remove" onclick="workshopSlotAction('gem_remove')">卸下当前宝石</button>` : "";
  }
  const v4 = typeof chipWorkshopAvailable === "function" && chipWorkshopAvailable();
  const hasChip = v4 ? !!own.chips?.[view.slot - 1] : !!info.equipped;
  if (!info.open || !hasChip) return "";
  const lockCall = v4 ? "chipAction('lock')" : "workshopSlotAction('chip_lock')";
  const removeCall = v4 ? "chipAction('remove')" : "workshopSlotAction('chip_remove')";
  return `<button type="button" class="art-chip-btn ${info.locked ? "is-on" : ""}" data-quick-slot-action="chip_lock" onclick="${lockCall}">${info.locked ? "🔓 解除保护" : "🔒 锁定保护"}</button><button type="button" class="art-chip-btn is-ghost" data-quick-slot-action="chip_remove" onclick="${removeCall}" ${info.locked ? "disabled" : ""}>卸下芯片</button>`;
}

function cultivationArtifactPage(view, label, dial, slots, quickOps, details) {
  const {id,tab,slot} = view, curio = tab === 'curios', selected = slots[slot-1];
  const count = curio ? (SAVE.squad || []).filter(key => curioIdentity(SAVE.girls[key]?.curio)).length : slots.filter(s=>s.hasItem).length;
  const unit = tab === 'gems' ? '孔' : '槽';
  const funds = {gems:['gem_dust','gem_xp_bank'],chips:['chip_dust','chip_shard','chip_xp_bank'],curios:['curio_stub','curio_xp_bank']}[tab];
  const action = (mode,text) => `<button type="button" class="${mode==='equip'?'primary':''}" onclick="openArtifactSubmodal('${id}','${tab}',${slot},'${mode}')">${text}</button>`;
  const heading = curio ? '<h4>奇物圣匣</h4>' : `<h4>${slot} 号${unit}</h4><b>${esc(selected.short)}${selected.locked ? ' · 已保护' : ''}</b>`;
  const info = `<section class="cp-slot">${heading}
    <p>${curio ? '队伍奇物共鸣' : '已装配'} <strong>${count} / ${curio ? SAVE.squad?.length || 6 : slots.length}</strong></p>
    <dl>${funds.map(key=>`<div><dt>${esc(key.endsWith('_bank')?'储备经验':materialName(key))}</dt><dd>${materialStock(key).toLocaleString()}</dd></div>`).join('')}</dl>
    <div class="art-quick-ops">${quickOps}</div>${curio ? '<button type="button" class="ws-command" onclick="openCultivationFormation()">调整布阵</button>' : `<button type="button" class="ws-command" onclick="autoEquipHeroArtifacts('${id}','${tab}')">一键填满空位</button>`}</section>`;
  return `<section class="cp-artifact"><div class="cp-display">${dial}${info}</div>
    <div class="cp-actions">${action('manage','工坊管理')}${action('draw',label+'召唤')}${action('equip','选装'+label)}</div>
    <div class="ws-cultivation-only">${details}</div></section>`;
}

function workshopArtifactLayout(view,girl,content) {
  const template=document.createElement('template');template.innerHTML=content;
  const fragment=template.content,inventory=[],management=[],actions=[];
  for(const node of fragment.querySelectorAll('[data-artifact-inventory]')){inventory.push(node.outerHTML);node.remove();}
  for(const node of fragment.querySelectorAll('[data-artifact-management]')){management.push(node.outerHTML);node.remove();}
  for(const node of fragment.querySelectorAll('[data-workshop-action$="_equip"],[data-workshop-action$="_remove"],[data-workshop-action$="_socket"],[data-workshop-action$="_lock"],[data-chip-action="equip"],[data-chip-action="remove"],[data-chip-action="lock"],[data-curio-action="equip"],[data-curio-action="remove"]')){actions.push(node.outerHTML);node.remove();}
  const label={gems:'宝石',chips:'芯片',curios:'奇物'}[view.tab],own=SAVE.girls[view.id];
  let dial='';
  if(view.tab==='curios'){
    const item=curioIdentity(own.curio);
    const r=curioRules(),t=item?r.templates[item.template]:null,q=item?r.qualities[item.grade]:null;
    dial=`<button type="button" class="ws-curio-slot ${item?'is-filled':'is-empty'} ${item?.open?'is-wax-open':''}" ${item?`data-artifact-quality="${esc(item.quality)}"`:''} onclick="workshopInventory(true)" aria-label="选择奇物槽">
      <span class="art-curio-pedestal">${item&&typeof curioItemIcon==='function'?curioItemIcon(item):'<i class="art-curio-plus" aria-hidden="true">✧</i>'}</span>
      <strong>${item?esc(`${q.name}·${t.name}`):'圣匣未装入奇物'}</strong>
      <small>${item?`Lv.${item.level} · ${item.rank}阶 · ${esc(CURIO_HALLS[t.hall])} · ${esc(CURIO_SEALS[t.seal])}${item.open?' · 已启封':''}`:'点击圣匣选装、分解或前往寄存所'}</small>
    </button>`;
  }else if(view.tab==='chips'&&typeof chipWorkshopAvailable==='function'&&chipWorkshopAvailable()){
    fragment.querySelector('.ws-ranks')?.remove();
    const slots=workshopRules().chip_stars.map((star,index)=>{
      const key=own.chips?.[index],item=chipIdentity(key),open=own.star>=star;
      const display=item?chipWorkshopItems(index+1,true,[key]).find(option=>option.id===key):null;
      return {state:!open?'is-closed':key?'is-filled':'',item:display,symbol:item?String(index+1):key?'旧':'+',color:item?chipRules().qualities[item.grade].color:undefined,label:`${index+1}号 · ${!open?star+'星开启':item?chipRules().families[item.family].name:key?'旧芯片':'空位'}`};
    });
    dial=workshopDial(girl,'chips',slots,view.slot);
  }else{
    const instrument=fragment.querySelector('.ws-instrument');dial=instrument?.querySelector('.ws-dial')?.outerHTML||instrument?.innerHTML||'';instrument?.remove();
  }
  const selectedPreview=fragment.querySelector('.ws-preview');
  if(selectedPreview){management.unshift(selectedPreview.outerHTML);selectedPreview.remove();}
  const title=`${label}${view.tab==='curios'?'槽':` · ${view.slot}号槽`}`;
  const slotMetas=workshopSlotMetaList(view,own);
  if(view.inventoryOpen){
    const slots=view.tab==='curios'?'':`<nav class="ws-manager-slots" aria-label="切换装配槽位">${slotMetas.map(m=>`<button type="button" data-workshop-slot="${m.slot}" ${m.quality?`data-artifact-quality="${esc(m.quality)}"`:''} aria-pressed="${view.slot===m.slot}" onclick="selectWorkshopSlot(${m.slot})"><b>${m.slot}号槽</b><small>${m.locked?'🔒 ':''}${esc(m.short)}</small></button>`).join('')}</nav>`;
    const compare=workshopCompareMarkup(view,own);
    const tierFilter=view.inventoryTierFilter||'all';
    const filterBar=`<div class="art-inv-filters" role="toolbar" aria-label="库存快捷筛选">
      <div class="art-preset-group">
        <button type="button" class="art-preset-btn" data-inv-filter-owned="0" aria-pressed="${!view.inventoryOwnedOnly}" onclick="setWorkshopInventoryFilter('owned',false)">全部目录</button>
        <button type="button" class="art-preset-btn" data-inv-filter-owned="1" aria-pressed="${!!view.inventoryOwnedOnly}" onclick="setWorkshopInventoryFilter('owned',true)">仅看持有</button>
      </div>
      <div class="art-preset-group">
        ${[['all','全部品质'],['mythic','神话·星辉+'],['legend','绯红·焰橙'],['epic','鎏金·绛紫'],['common','蓝·绿·白']].map(([k,n])=>`<button type="button" class="art-preset-btn" data-inv-filter-tier="${k}" aria-pressed="${tierFilter===k}" onclick="setWorkshopInventoryFilter('tier','${k}')">${n}</button>`).join('')}
      </div>
    </div>`;
    return `<section class="ws-slot-manager" data-slot-inventory="${view.tab}"><header><div><small>SLOT INVENTORY</small><h4>${title} · 装配与管理</h4></div><button type="button" class="ws-command" onclick="workshopInventory(false)">← 返回当前培养</button></header>${slots}${compare.html}<div class="art-inv-toolbar"><label class="ws-inventory-search">筛选库存<input type="search" value="${esc(view.inventoryQuery||'')}" placeholder="输入名称、品质或属性" oninput="filterWorkshopInventory(this.value)"><output data-inventory-count aria-live="polite"></output></label>${filterBar}</div><div class="ws-slot-manager-grid"><div class="ws-slot-bag-col">${inventory.join('')}<p data-inventory-empty hidden>没有匹配的物品，试试切换上方品质档位或清空关键词。</p><div class="ws-actions art-slot-actions"><button type="button" class="ws-command is-accent" data-equip-and-return onclick="equipAndReturnWorkshop()" ${compare.canEquip?'':'disabled'}>⚡ 装入并返回培养</button>${actions.join('')}</div></div><div class="ws-slot-operations">${management.join('')}</div></div></section>`;
  }
  const quickOps=workshopQuickSlotOps(view,own);
  view._cachedSubmodalParts={tab:view.tab,slot:view.slot,inventory,management,actions};
  if (document.querySelector("#page-cultivation.active")) return cultivationArtifactPage(view,label,dial,slotMetas,quickOps,template.innerHTML);
  const quickSlots=slotMetas.length?`<nav class="art-quick-slots" aria-label="免跳屏快速切槽培养">${slotMetas.map(m=>`<button type="button" class="art-quick-slot ${m.open?'':'is-closed'} ${m.hasItem?'is-filled':''}" data-quick-slot="${m.slot}" ${m.quality?`data-artifact-quality="${esc(m.quality)}"`:''} aria-pressed="${view.slot===m.slot}" onclick="focusWorkshopSlot(${m.slot})"><b>${m.slot}${view.tab==='gems'?'孔':'槽'}</b><small>${m.locked?'🔒':''}${esc(m.short)}</small></button>`).join('')}</nav>`:'';
  return `<div class="ws-slot-layout"><section class="ws-slot-visual"><small>${view.tab==='chips'?'CIRCUIT ARRAY':view.tab==='gems'?'ASTRAL SOCKETS':'CURIO ARCHIVE'}</small><h4>${view.tab==='chips'?'六方芯片阵列':view.tab==='gems'?'九曜宝石星环':'奇物圣匣封存'}</h4>${dial}<div class="ws-visual-subbtns"><button type="button" class="ws-command is-accent" onclick="openArtifactSubmodal('${view.id}','${view.tab}',${view.slot||1},'equip')">📦 选装 / 更换</button><button type="button" class="ws-command" onclick="openArtifactSubmodal('${view.id}','${view.tab}',${view.slot||1},'manage')">🛠️ 分解与工坊</button><button type="button" class="ws-command" onclick="openArtifactSubmodal('${view.id}','${view.tab}',${view.slot||1},'draw')">✦ 召唤获取</button></div><p>${view.tab==='curios'?'所有选装、分解转码与寄存抽取均在子弹窗内完成，不跳离当前页面':'点击星环孔位切换当前槽位；再次点击或点上方按钮弹出选装子弹窗'}</p></section><div class="ws-cultivation-only"><header class="ws-slot-title"><div><h4>${title} · 当前装配培养</h4></div><div class="art-quick-ops">${quickOps}<button type="button" class="art-chip-btn is-accent" onclick="openArtifactSubmodal('${view.id}','${view.tab}',${view.slot||1},'equip')">📦 选装切换</button><button type="button" class="art-chip-btn" onclick="openArtifactSubmodal('${view.id}','${view.tab}',${view.slot||1},'manage')">🛠️ 工坊管理</button><button type="button" class="art-chip-btn" onclick="openArtifactSubmodal('${view.id}','${view.tab}',${view.slot||1},'draw')">✦ 召唤</button></div></header>${quickSlots}${template.innerHTML}</div></div>`;
}

function workshopEntry(id) {
  const girl = workshopGirlById(id), own = SAVE.girls[id];
  const tabs = workshopTabKeys();
  const summary = [own.star + "/" + growthStarMax() + " 星"];
  if (tabs.includes("weapon")) summary.push("专武 +" + (own.weapon_level || 0));
  if (tabs.includes("potential")) summary.push("潜能 " + (own.potential || 0) + "/" + cultivationRules().potential_stars.length);
  return `<section class="ws-entry" id="growth-cultivation"><div><small class="ws-kicker">星霜工坊</small><h3>${esc(girl.name)} · 角色培养</h3><p>${summary.join(" · ")}</p></div><div class="ws-entry-actions">${tabs.map(key => `<button type="button" class="ws-command" onclick="openWorkshop('${id}','${key}')">${workshopTabName(key)}</button>`).join("")}</div></section>`;
}

function drawPoolState() {
  if (artifactPool.epoch !== Store.sessionEpoch || artifactPool.owner !== Store.authUserId) artifactPool = { epoch:Store.sessionEpoch, owner:Store.authUserId, id:"heroes", drops:[], loot:[], quality:"", returnTo:null };
  return artifactPool;
}

function discardArtifactReturn() { drawPoolState().returnTo = null; }

function artifactReturnOrigin() {
  const state = drawPoolState(), origin = state.returnTo;
  if (origin && (origin.tab !== state.id || origin.id && !SAVE?.girls[origin.id]?.star)) state.returnTo = null;
  return state.returnTo;
}

function returnFromArtifactDraw() {
  if (!requireGame() || !workshopRules() || document.body.dataset.page !== "page-gacha") return;
  const origin = artifactReturnOrigin();
  if (!origin) { renderGacha(); return; }
  nav(origin.page);
  if (!origin.id) { selectWorkshopBag(origin.tab); return; }
  workshopView = { epoch:Store.sessionEpoch, id:origin.id, tab:origin.tab, slot:origin.slot, item:origin.item, inventoryOpen:origin.inventoryOpen, inventoryQuery:origin.inventoryQuery };
  paintWorkshop(`[data-workshop-slot="${origin.slot}"]`);
}

function selectDrawPool(pool) {
  if (window.HarborAccess?.feature(pool) === false) return;
  if (!requireGame() || !["heroes","world","gems","chips","gold","curios"].includes(pool) || ["gems","chips"].includes(pool) && !workshopRules() || pool === "curios" && !Store.profile?.curios?.enabled || pool === "world" && typeof renderWorldPool !== "function") return;
  const state = drawPoolState();
  state.returnTo = null;
  if (state.id !== pool) {
    if (typeof stopGoldDrawView === "function") stopGoldDrawView();
    if (typeof cancelUISequences === "function") cancelUISequences();
    state.id = pool; state.drops = []; state.loot = []; state.quality = "";
  }
  renderGacha();
  if (typeof renderTopbar === "function") renderTopbar();
}

function openArtifactDraw(pool) {
  if (!requireGame() || !workshopRules() || !["gems","chips"].includes(pool)) return;
  const page = document.body.dataset.page, view = currentWorkshop();
  const visible = visibleWorkshop();
  let origin = null;
  if (visible && visible.dataset.cultivationCard === view?.id && visible.dataset.tab === pool && view.tab === pool) {
    origin = { page:page || "page-squad", tab:pool, id:view.id, slot:view.slot, item:workshopSlotInfo(view).selected.id, inventoryOpen:!!view.inventoryOpen, inventoryQuery:view.inventoryQuery||"" };
  } else if (!visible && page === "page-bag" && workshopBag.tab === pool) origin = { page, tab:pool };
  closeModal(); nav("page-gacha");
  const state = drawPoolState();
  if (state.id !== pool) {
    if (typeof stopGoldDrawView === "function") stopGoldDrawView();
    if (typeof cancelUISequences === "function") cancelUISequences();
    state.drops = []; state.loot = []; state.quality = "";
  }
  state.id = pool; state.returnTo = origin;
  renderGacha();
}

function selectArtifactPoolQuality(quality) {
  if (!requireGame() || !["gems","chips"].includes(drawPoolState().id) || !Store.profile?.artifact_grades?.qualities.some(option=>option.id===quality)) return;
  drawPoolState().quality = quality;
  renderArtifactPool();
  document.querySelector(`[data-pool-quality="${quality}"]`)?.focus({preventScroll:true});
}

function workshopDrawReceipt(pool, items) {
  const {loot,drops} = drawPoolState();
  if (loot.length && Store.profile?.artifact_grades) {
    const variants = workshopItems(pool,undefined,true,loot.map(entry=>entry.item_id));
    const lines = loot.map(entry=>{
      const item = variants.find(option=>option.id===entry.item_id);
      if(!item && atelierItem(entry.item_id))return `<li>${atelierIcon(entry.item_id)}<span>${esc(atelierItem(entry.item_id).name)}</span><strong>×${entry.quantity}</strong></li>`;
      return item && Number.isSafeInteger(entry.quantity) && entry.quantity>0 ? `<li data-receipt-item="${item.id}">${workshopItemIcon(item)}<span>${esc(item.name)}</span><strong>×${entry.quantity}</strong></li>` : "";
    }).join("");
    if (lines) return `<ul class="ws-grade-loot">${lines}</ul>`;
  }
  if (!drops.length) return "<p>暂无抽取记录</p>";
  const portraits = typeof atelierItem === "function" ? drops.map(drop=>items.find(item=>[item.name,`${item.name}位`].some(name=>String(drop).startsWith(name+" ")))).filter(Boolean).map(workshopItemIcon).join("") : "";
  return `${portraits ? `<div class="at-receipt-art" aria-hidden="true">${portraits}</div>` : ""}<ol>${drops.map(drop=>`<li>${esc(drop)}</li>`).join("")}</ol>`;
}

function artifactFreeToday(key) {
  const now = Store.serverNow?.(), day = SAVE.daily?.date;
  if (!Number.isFinite(now) || !day || new Date(now + 8 * 3600000).toISOString().slice(0,10) !== day) return null;
  return !SAVE.daily.artifact_free?.[key];
}

// Preview only: the server chooses and charges one resource for the whole batch.
function artifactDrawQuote(key, count, price) {
  const ticket = (SAVE.mats?.[key] || 0) >= count;
  const amount = ticket ? count : count * price;
  return {resource:ticket ? 'ticket' : 'token', amount,
    available:Number.isSafeInteger(amount) && amount > 0 && (ticket || (SAVE.token || 0) >= amount)};
}

function artifactDrawControls(key, count) {
  const price = workshopRules().draw_token, priced = Number.isSafeInteger(price) && price > 0;
  const free = priced ? artifactFreeToday(key) : null;
  const offers = priced ? `<button type="button" class="ws-command" data-artifact-payment="free" ${free === false ? "disabled" : ""} onclick="${free === null ? "syncArtifactPool()" : "drawArtifacts(1,'free')"}">${free === true ? "今日免费单抽" : free === false ? "今日免费已用" : "同步今日免费次数"}</button>` : "";
  const buttons = [1,10].map(amount => {
    const quote = artifactDrawQuote(key,amount,price);
    return `<button type="button" class="ws-command" data-artifact-draw="${amount}" ${!quote.available ? "disabled" : ""} onclick="drawArtifacts(${amount},'auto')">${amount === 1 ? "单次" : "十连"}召唤 · ${quote.amount} ${quote.resource === 'ticket' ? '券' : '代币'}</button>`;
  }).join("");
  return `<p>免费单抽独立保留，北京时间 00:00 重置。券够整批时用券，否则整批用代币，不混扣。当前代币 ${SAVE.token || 0}。</p><div class="ws-actions">${offers}${buttons}</div>${priced && free !== null ? '<button type="button" class="ws-link" onclick="syncArtifactPool()">同步次数与余额</button>' : ""}`;
}

async function syncArtifactPool() {
  if (!requireGame()) return;
  const epoch = Store.sessionEpoch;
  if (await Store.refresh() && Store.sessionEpoch === epoch && Store.ready() && document.body.dataset.page === "page-gacha") renderGacha();
}

function artifactPoolItems(pool, quality, band = "") {
  const rules = pool === "gems" ? Store.profile?.gems : Store.profile?.chips_v4;
  const grade = Store.profile?.artifact_grades?.qualities.findIndex(q => q.id === quality) ?? -1;
  return workshopItems(pool, undefined, false, [], quality).filter(item => {
    if (!rules) return true;
    const family = rules.families[item.family];
    return family && !family.core && grade >= 0 && (family.basic_only || grade <= 3) && (!band || family.band === band);
  });
}

function renderArtifactPool() {
  const artifacts = !!workshopRules(), world = typeof renderWorldPool === "function", gold = typeof renderGoldDraw === "function", enabled = artifacts || world || gold;
  const state = drawPoolState();
  if (window.HarborAccess?.feature(state.id) === false || state.id === "curios" && !Store.profile?.curios?.enabled) {
    state.id = "heroes"; state.drops = []; state.loot = []; state.returnTo = null;
  }
  const pool = state.id;
  if (pool !== "gold" && typeof stopGoldDrawView === "function") stopGoldDrawView();
  const tabs = document.getElementById("gacha-pools"), body = document.getElementById("artifact-draw");
  if (!tabs || !body) return false;
  body.dataset.drawPool = pool;
  const active = enabled && pool !== "heroes";
  tabs.hidden = !enabled; body.hidden = !active;
  for (const control of document.querySelectorAll("#gacha-banner,#gacha-pity,#page-gacha>.gacha-btns,#gacha-result,#gacha-extra")) control.classList.toggle("pool-inactive", active);
  if (enabled) {
    const priced = Number.isSafeInteger(workshopRules()?.draw_token) && workshopRules().draw_token > 0;
    const gemFree = artifacts && priced && artifactFreeToday("gem_ticket") === true;
    const chipFree = artifacts && priced && artifactFreeToday("chip_ticket") === true;
    const poolEntries = [
      ...(world ? [{
        key: "world",
        label: "强者世界",
        icon: "assets/ui/stage3/pool-world.webp",
        tag: "限定SSR",
        sub: `限定券 ×${typeof formatCurrency === "function" ? formatCurrency(SAVE?.mats?.limited_ticket || 0) : (SAVE?.mats?.limited_ticket || 0)}`,
      }] : []),
      {
        key: "heroes",
        label: "常驻角色",
        icon: "assets/ui/stage3/pool-heroes.webp",
        tag: "90保底",
        sub: `招募券 ×${typeof formatCurrency === "function" ? formatCurrency(SAVE?.progression?.permits || 0) : (SAVE?.progression?.permits || 0)}`,
      },
      ...(artifacts ? [
        {
          key: "gems",
          label: "宝石星匣",
          icon: "assets/ui/stage3/pool-gems.webp",
          tag: gemFree ? "今日免费" : "",
          sub: `宝石券 ×${typeof formatCurrency === "function" ? formatCurrency(SAVE?.mats?.gem_ticket || 0) : (SAVE?.mats?.gem_ticket || 0)}`,
        },
        {
          key: "chips",
          label: "芯片矩阵",
          icon: "assets/ui/stage3/pool-chips.webp",
          tag: chipFree ? "今日免费" : "",
          sub: `芯片券 ×${typeof formatCurrency === "function" ? formatCurrency(SAVE?.mats?.chip_ticket || 0) : (SAVE?.mats?.chip_ticket || 0)}`,
        },
      ] : []),
      ...(Store.profile?.curios?.enabled ? [{key:"curios",label:"奇物召唤",icon:"assets/ui/items/curio_guard.webp",tag:"随机奇物",sub:`寄存券 ×${typeof formatCurrency === "function" ? formatCurrency(SAVE?.mats?.curio_ticket || 0) : (SAVE?.mats?.curio_ticket || 0)}`}]:[]),
      ...(gold ? [{
        key: "gold",
        label: "金币抽奖",
        icon: "assets/ui/stage3/pool-gold.webp",
        tag: "",
        sub: Store.profile?.gold_draw ? `剩余 ${Math.max(0, Store.profile.gold_draw.daily_limit - (SAVE?.daily?.gold_draws || 0))}/${Store.profile.gold_draw.daily_limit}` : "每日轮盘",
      }] : []),
    ];
    tabs.innerHTML = poolEntries.filter(entry=>window.HarborAccess?.feature(entry.key)!==false).map(entry => `<button type="button" class="pool-tab-card${entry.tag === "今日免费" ? " has-free" : ""}" data-draw-pool="${entry.key}" aria-pressed="${pool === entry.key}" onclick="selectDrawPool('${entry.key}')">
      <img class="pool-tab-ic" src="${entry.icon}" alt="" aria-hidden="true">
      <span class="pool-tab-copy">
        <b>${entry.label}</b>
        <small>${esc(entry.sub)}</small>
      </span>
      ${entry.tag ? `<em class="pool-tab-badge">${esc(entry.tag)}</em>` : ""}
    </button>`).join("");
  } else {
    tabs.innerHTML = "";
  }
  if (!active) { body.innerHTML = ""; return false; }
  if (["gems","chips","curios"].includes(pool) && typeof renderAstralArtifactPool === "function") { renderAstralArtifactPool(body); return true; }
  if(pool === "gold"){renderGoldDraw(body);return true;}
  if (pool === "world" && world) { renderWorldPool(body); return true; }
  if (pool === "chips" && typeof chipWorkshopAvailable === "function" && chipWorkshopAvailable()) { renderChipPool(body); return true; }
  const gems = pool === "gems", key = gems ? "gem_ticket" : "chip_ticket", ticket = ARTIFACT_TICKETS[key];
  const grades = Store.profile?.artifact_grades, quality = drawPoolState().quality || (gems ? grades?.gem_default : grades?.chip_default);
  const items = artifactPoolItems(pool,quality), count = SAVE.mats[key] || 0, ore = SAVE.mats.forge_ore || 0, price = workshopRules().ticket_ore;
  const filters = grades ? `<fieldset class="ws-pool-qualities"><legend>品质概率</legend>${grades.qualities.map(grade=>`<button type="button" data-pool-quality="${grade.id}" aria-pressed="${grade.id===quality}" onclick="selectArtifactPoolQuality('${grade.id}')"><i aria-hidden="true"></i>${esc(grade.name)} <b>${grade.weight/100}%</b></button>`).join("")}</fieldset>` : "";
  const origin = artifactReturnOrigin();
  const ticketArt = typeof atelierItem === "function" && atelierItem(key) ? atelierIcon(key) : "";
  body.innerHTML = `<div class="ws-draw-head"><div class="ws-draw-head-brand"><img class="ws-draw-emblem" src="assets/ui/stage3/${gems ? "pool-gems.webp" : "pool-chips.webp"}" alt="" aria-hidden="true"><div><small class="ws-kicker">✦ ${gems ? "GEM ASTROLABE · 宝石召唤" : "CHIP MATRIX · 芯片召唤"}</small><h2>${gems ? "宝石星匣" : "芯片矩阵"}</h2><p>专属召唤券来源：${esc(ticket.from)}</p></div></div><strong class="at-ticket-count">${ticketArt}<span>${ticket.name} <b>×${count}</b></span></strong></div><div class="ws-draw-layout"><section class="ws-draw-catalog"><h4>召唤池 <small>当前品质每${gems ? "种宝石" : "种编号芯片"} 1/${items.length}${grades ? " · 80%产出宝芯，20%强化石；下方为宝芯条件品质概率" : ""}</small></h4>${filters}${gems && Store.profile?.gems ? '<p class="art-note">先抽品质，再从该品质可出的品类中等概率抽取。新增宝石可出白、绿、蓝、紫，金色及以上仅出原有宝石。</p>' : ""}<div class="ws-artifact-grid">${items.map(item => `<div>${workshopItemIcon(item)}<b>${esc(item.name)}</b><small>${esc(item.effect)}</small>${item.quality && item.refine.grade>=4 ? `<small>${artifactGradeEffects(item.refine).filter(effect=>effect.active).map(effect=>esc(effect.name)).join(" · ")}</small>` : ""}</div>`).join("")}</div></section><section class="ws-draw-controls"><h4>召唤</h4>${artifactDrawControls(key,count)}<h4>兑换召唤券</h4><p>星锻矿 ${ore}/${price}</p><button type="button" class="ws-command" data-ticket="${key}" ${ore < price ? "disabled" : ""} onclick="convertArtifactTicket()">兑换 1 张${ticket.name}</button><div class="ws-draw-receipt" aria-live="polite"><h4>本次结果</h4>${workshopDrawReceipt(pool,items)}</div></section></div>`;
  if (origin) {
    const label = origin.id ? `${workshopGirlById(origin.id).name}装配` : `${WORKSHOP_TABS[origin.tab]}背包`;
    body.querySelector(".ws-draw-head").insertAdjacentHTML("beforeend", `<button type="button" class="ws-command" data-draw-return onclick="returnFromArtifactDraw()">‹ 返回${esc(label)}</button>`);
  }
  window.UI?.enhanceContainer?.(body);
  return true;
}

async function changeArtifactPool(amount, conversion, method = "auto") {
  if (!requireGame() || !workshopRules()) return;
  const pool = drawPoolState().id, epoch = Store.sessionEpoch;
  if (!["gems","chips"].includes(pool)) return;
  if (!conversion && pool === "chips" && typeof chipWorkshopAvailable === "function" && chipWorkshopAvailable()) return chipDraw(amount,method,"pool");
  const key = pool === "gems" ? "gem_ticket" : "chip_ticket";
  const fields = conversion ? {item_id:key} : {count:amount};
  if (conversion) {
    if ((SAVE.mats.forge_ore || 0) < workshopRules().ticket_ore) return;
  } else {
    const free = artifactFreeToday(key), price = workshopRules().draw_token;
    if (![1,10].includes(amount) || !["auto","ticket","free","token"].includes(method)) return;
    if (method === "free") {
      if (free !== true || amount !== 1) { renderGacha(); return; }
      fields.choice = "free"; fields.item_id = SAVE.daily.date;
    } else {
      if (!artifactDrawQuote(key,amount,price).available) return;
      fields.choice = "auto";
    }
  }
  const result = await Store.mutate(conversion ? "convert_tickets" : pool === "gems" ? "draw_gems" : "draw_chips", fields);
  if (!result || epoch !== Store.sessionEpoch || !Store.ready()) return;
  if (drawPoolState().id === pool && !conversion) {
    if (typeof playCardSummonAnimation === "function" && document.body.dataset.page === "page-gacha") playCardSummonAnimation();
    drawPoolState().drops = Array.isArray(result.drops) ? result.drops : [];
    drawPoolState().loot = Array.isArray(result.artifact_loot) ? result.artifact_loot.filter(entry=>entry && typeof entry.item_id === "string") : [];
  }
  if (document.body.dataset.page === "page-gacha") renderGacha();
  renderTopbar();
  if (conversion) toast((result.drops || []).join(" · ") || "兑换已确认");
  else if (result.artifact_payment) {
    const paid = result.artifact_payment;
    toast(paid.resource === "free" ? "今日免费召唤已到账，未扣除券或代币" : `已扣除 ${paid.amount} ${paid.resource === "token" ? "代币" : ARTIFACT_TICKETS[key].name}`);
  }
}

function drawArtifacts(count, method) { return changeArtifactPool(count, false, method); }
function convertArtifactTicket() { return changeArtifactPool(1, true); }

const WORKSHOP_BAG_TABS = { materials:"培养材料", gems:"宝石背包", chips:"芯片背包", sigils:"灵印", shards:"角色碎片" };
function workshopBagTabs() { return { ...WORKSHOP_BAG_TABS, ...(Store.profile?.carry ? {carry:"随身藏具"} : {}), ...(Store.profile?.curios ? {curios:"奇物"} : {}), ...(Store.profile?.cases && typeof dispatchEvidenceBag === "function" ? {evidence:"调查证物"} : {}) }; }
const WORKSHOP_MAT_GROUPS = { workshop:"工料与手记", stars:"升星与回收", tickets:"召唤券", sigils:"灵印打造" };
let workshopBag = { epoch:-1, tab:"materials", group:"workshop" };

function selectWorkshopBag(tab, group) {
  if (!requireGame() || !workshopRules() || !Object.hasOwn(workshopBagTabs(), tab)) return;
  workshopBag.tab = tab;
  if (group && Object.hasOwn(WORKSHOP_MAT_GROUPS, group)) workshopBag.group = group;
  renderBag();
}

function openBagItem(tab, itemId) {
  if (!requireGame() || !workshopRules() || !["gems","chips"].includes(tab)) return;
  const item = workshopItems(tab).find(entry => entry.id === itemId);
  if (!item) return;
  showInventoryInfo(item.name, item.effect, item.count);
}

function workshopBagBody() {
  const {tab,group} = workshopBag;
  if (tab === "evidence" && Store.profile?.cases && typeof dispatchEvidenceBag === "function") return dispatchEvidenceBag();
  if (tab === "carry" && Store.profile?.carry) return carryBag();
  if (tab === "curios" && Store.profile?.curios) return curioBagPanel();
  if (tab === "gems" || tab === "chips") {
    const items = workshopItems(tab);
    const v4=tab==='chips'&&typeof chipWorkshopAvailable==='function'&&chipWorkshopAvailable(),legacyCount=v4?chipLegacyStock().reduce((sum,[,n])=>sum+n,0):0;
    return `<div class="ws-bag-head"><h4>${WORKSHOP_BAG_TABS[tab]} · ${items.reduce((sum,item) => sum + item.count,legacyCount)} 件</h4><button type="button" class="ws-link" onclick="openArtifactDraw('${tab}')">前往召唤 ›</button></div>${v4?chipLegacyBagPanel():''}<div class="ws-artifact-grid ws-bag-grid">${items.map(item => `<button type="button" class="art-bag-card" data-bag-item="${item.id}" data-artifact-quality="${esc(item.quality || '')}" onclick="openBagItem('${tab}','${item.id}')">${workshopItemIcon(item)}<b>${esc(item.name)}</b><strong>×${item.count}</strong><small>${esc(item.effect)}</small></button>`).join("")}</div>`;
  }
  if (tab === "sigils") return sigilInventoryMarkup();
  if (tab === "shards") return `<h4>专属碎片</h4><div class="shard-grid">${GIRLS.filter(girl => (SAVE.girls[girl.id]?.shards || 0) > 0 || SAVE.girls[girl.id]?.star).map(girl => {
    const own = SAVE.girls[girl.id];
    return `<button type="button" class="shard-cell r-${girl.rarity}" ${typeof itemTipAttributes === "function" ? itemTipAttributes("shard:"+girl.id,`持有 ${own.shards || 0} · ${own.star ? own.star+"星" : "解锁需 "+RARITY[girl.rarity].shardToUnlock}`) : ""} onclick="showShardInventory('${girl.id}')"><img src="${girl.img}" alt="" loading="lazy"><span class="sn">${own.shards || 0}</span><span class="sname">${esc(girl.name)}</span><span class="sneed">${own.star ? `${own.star} 星` : `解锁需 ${RARITY[girl.rarity].shardToUnlock}`}</span></button>`;
  }).join("")}</div>`;
  const groups = Object.entries(WORKSHOP_MAT_GROUPS).map(([key,label]) => `<button type="button" aria-pressed="${key === group}" onclick="selectWorkshopBag('materials','${key}')">${label}</button>`).join("");
  let rows = "";
  if (typeof atelierMaterialShelf === "function" && Store.profile?.items?.items) rows = atelierMaterialShelf(group);
  else if (group === "workshop") rows = bagCultivationMarkup();
  else {
    const entries = group === "tickets" ? Object.entries(ARTIFACT_TICKETS) : Object.entries(MATS).filter(([key]) => group === "sigils" ? key === "sigil_dust" || key.startsWith("essence_") : key.startsWith("shard_dust") || Object.values(MAT_BY_RARITY).includes(key));
    rows = `<div class="ws-material-list">${entries.map(([key,item]) => `<div>${typeof itemIcon === "function" ? itemIcon(key) : `<i style="--item:${item.color}" aria-hidden="true">◆</i>`}<b>${esc(item.name)}</b><strong>×${SAVE.mats[key] || 0}</strong><span>${esc(item.use)}${Object.values(MAT_BY_RARITY).includes(key) ? "、角色潜能" : ""}</span><small>来源：${esc(item.from)}</small></div>`).join("")}</div>`;
  }
  return `<div class="ws-subtabs">${groups}</div>${typeof staminaPackShelf === "function" ? staminaPackShelf() : ""}${rows}<nav class="ws-bag-links" aria-label="资源入口"><button type="button" class="ws-link" onclick="nav('page-stage')">副本掉落 ›</button><button type="button" class="ws-link" onclick="nav('page-shop')">补给商店 ›</button><button type="button" class="ws-link" onclick="openWarehouse()">站点仓库 ›</button></nav>`;
}

function renderWorkshopBag() {
  if (!workshopRules()) return false;
  if (workshopBag.epoch !== Store.sessionEpoch) workshopBag = { epoch:Store.sessionEpoch, tab:"materials", group:"workshop" };
  const bagBody = document.getElementById("bag-body");
  bagBody.innerHTML = `<section class="ws-bag"><nav class="ws-tabs" aria-label="背包分类">${Object.entries(workshopBagTabs()).map(([key,label]) => `<button type="button" data-bag-tab="${key}" aria-pressed="${workshopBag.tab === key}" onclick="selectWorkshopBag('${key}')">${label}</button>`).join("")}</nav>${SAVE.mats?.summon_sr_choice && typeof openSummonChoice === "function" ? `<button class="ws-command" onclick="openSummonChoice()">打开 SR 卡自选箱 ×${SAVE.mats.summon_sr_choice}</button>` : ""}${workshopBagBody()}</section>`;
  window.UI?.enhanceContainer?.(bagBody);
  return true;
}


function workshopNavigation(view) {
  const active = workshopModule(view.tab), available = workshopTabKeys();
  return `<nav class="ws-modules" aria-label="角色培养五大模块" onkeydown="workshopModuleKey(event)">${Object.entries(WORKSHOP_MODULES).filter(([,module])=>module.tabs.some(tab=>available.includes(tab))).map(([key,module]) => `<button type="button" data-workshop-module="${key}" aria-pressed="${key === active}" onclick="selectWorkshopModule('${key}')"><img src="assets/gen/ui-${module.icon}.webp" alt=""><span>${module.name}</span></button>`).join("")}</nav><nav class="ws-module-sections" aria-label="${WORKSHOP_MODULES[active].name}内容">${WORKSHOP_MODULES[active].tabs.filter(tab => available.includes(tab)).map(tab => `<button type="button" data-workshop-tab="${tab}" aria-pressed="${tab === view.tab}" onclick="selectWorkshopTab('${tab}')">${esc(workshopTabName(tab))}</button>`).join("")}</nav>`;
}
function workshopResourceIcon(id) {
  if (typeof itemIcon === "function") return itemIcon(id);
  const icon = ["gold","token"].includes(id) ? "coin" : id.startsWith("effort_") ? "effort" : id.includes("gem") ? "gem" : id.includes("chip") ? "chip" : id.startsWith("shards:") || id === "contract_mark" ? "pact" : id.includes("training") || id.includes("atlas") || id.includes("notes") ? "growth" : "gear";
  return `<img class="harbor-resource-icon" src="assets/gen/ui-${icon}.webp" alt="" loading="lazy">`;
}

function materialStock(id) {
  if (id === "contract_mark") return SAVE.progression?.marks || 0;
  if (id.startsWith("shards:")) return SAVE.girls?.[id.slice(7)]?.shards || 0;
  if (["gold","token","stamina"].includes(id)) return SAVE[id] || 0;
  if (Object.hasOwn(Store.profile?.cases?.evidence || {},id)) return SAVE.casebook?.evidence?.[id] || 0;
  return SAVE.mats?.[id] || 0;
}
function materialName(id) {
  if (id.startsWith("shards:")) return (workshopGirlById(id.slice(7))?.name || "角色") + "碎片";
  return Store.profile?.items?.items?.[id]?.name || ({gold:"金币",token:"代币",stamina:"体力",contract_mark:"契约印"})[id] || MATS[id]?.name || id;
}
function materialSources(id) {
  const profile = Store.profile || {}, sources = [], seen = new Set();
  const add = (key,name,note,target,value="") => {
    const routes = {world:"world",guild:"fleet",draw:value==="heroes"?"gacha":value,bag:value==="sigils"?"sigil":"bag",page:String(value).replace(/^page-/,""),voyage:"resources",stage:profile.voyage?.stages?.[value]?.kind,mode:value,shop:({card:"recovery",expedition:"modes",arena:"arena",adventure:"adventure",tower:"tower"})[value]||"shop"};
    const feature=routes[target];
    if (window.HarborAccess?.feature(feature==="rift" || target==="mode" && value==="nightmare"?"sigil":feature)===false) return;
    if (!seen.has(key)) { seen.add(key); sources.push({key,name,note,target,value}); }
  };
  for (const offer of profile.market?.offers || []) if (offer.resource === id) add("shop:"+offer.shop, ({token:"代币商店",arena:"竞技场商店",dungeon:"副本商店",expedition:"远征商店"})[offer.shop] || "补给商店", "兑换物资 · 本期库存与开放条件以商店为准", "shop", offer.shop);
  for (const offer of profile.guild?.shop || []) if (offer.resource === id) add("guild:shop","公会商店",`公会 Lv.${offer.level} 解锁 · 公会币兑换`,"guild","shop");
  for (const key of profile.voyage?.resources || []) {
    const stage = profile.voyage.stages[key];
    if (stage?.prize?.some(prize => prize.item === id && prize.amount > 0)) add("voyage:"+key,stage.name,"资源副本 · 通关或三星扫荡","voyage",key);
  }
  for (const chapter of profile.voyage?.chapters || []) {
    for (const stageId of chapter.routes?.story || []) {
      const stage = profile.voyage.stages?.[stageId], drop = stage?.prize?.find(prize => prize.item === id && prize.amount > 0);
      if (!drop) continue;
      const gate = typeof voyageGate === "function" ? voyageGate({...stage,id:stageId}) : "";
      const note = `普通副本 · 船长 Lv.${stage.captain_min || 1} · 每次 ${drop.amount} 件 / ${stage.cost} 体力${gate ? ` · 未解锁：${gate}` : " · 通关或三星扫荡"}`;
      add("stage:"+stageId,`${chapter.name} · ${stage.name}`,note,"stage",stageId);
    }
  }
  for (const [mode, label] of Object.entries({campaign:"普通主线",campaign_boss:"主线首领",rift:"普通裂隙",nightmare:"噩梦裂隙"})) {
    const amount = (id === "route_badge" ? profile.carry?.drops?.[mode] || 0 : 0) + [profile.training,profile.training?.experience,profile.equipment].reduce((sum,rules) => sum + (rules?.drops?.[mode]?.[id] || 0),0);
    if (amount) add("mode:"+mode,label,`胜利获得 ${amount} 份` ,"mode",mode);
  }
  if (typeof STAGES !== "undefined") for (const stage of STAGES) {
    if (stage.matKey === id || id === "gold" && stage.gold?.[1] > 0 || id === "forge_ore" || ["weapon_core","training_manual"].includes(id) && stage.hasBoss) add("stage:"+stage.id,stage.name,"主线通关奖励 · 可查看解锁条件","stage",stage.id);
  }
  if (Object.hasOwn(profile.cases?.evidence || {},id)) add("cases","异闻调查","选取相应线索并安全结案，获得调查证物","page","page-cases");
  if (profile.festival?.events?.some(event => event.reward?.[id] > 0) || Object.values(profile.festival?.album || {}).some(reward => reward[id] > 0)) add("festival","航务活动与集章册","参加对应日期活动或领取集章奖励","page","page-festival");
  if (profile.guild?.raid_stages?.some(stage => stage.resources?.[id] > 0)) add("guild:raid","公会讨伐","参与讨伐后领取阶段首通奖励","guild","raid");
  if (id === "contract_mark" && profile.progression) add("growth","成长委托","完成日常委托与周常委托后领取契约印","page","page-growth");
  if (id === "token") { add("captain","每日任务与奖励","完成任务并领取积分宝箱","page","page-captain"); add("token","代币补给","站点余额按 1 E 兑换 1 代币","shop","token"); }
  if (id === "stamina") { add("stamina:daily","每日体力补给","查看定时补给与任务体力礼包","page","page-captain"); add("stamina:bag","背包体力礼包","使用已持有的体力礼包","bag","materials"); }
  if (id === "sigil_dust") add("sigils","灵印回收","在背包分解未装备灵印取得粉尘","bag","sigils");
  if (id === "gem_ticket" || id === "chip_ticket") add("ticket:ore","星锻矿兑换召唤券","召唤页查看兑换所需星锻矿","draw",id === "gem_ticket" ? "gems" : "chips");
  if (id.startsWith("shards:")) {
    const card = workshopGirlById(id.slice(7));
    const paths = card && typeof cardSources === "function" ? cardSources(card) : [];
    for (const [stageId,stage] of Object.entries(profile.voyage?.stages || {})) {
      const drops=[...(stage.card_shard_drops || []),...(stage.prize || [])].filter(prize=>prize.item === "shard:"+card?.id && prize.amount>0);
      if (!drops.length) continue;
      const chapter=profile.voyage.chapters?.find(ch=>Object.values(ch.routes || {}).some(route=>route.includes(stageId)));
      const label=({story:"普通",hard:"困难",nightmare:"噩梦",rift:"裂隙",resources:"资源"})[stage.kind] || "副本";
      const gate=typeof voyageGate === "function" ? voyageGate({...stage,id:stageId}) : "";
      const amount=drops.reduce((sum,drop)=>sum+drop.amount,0);
      add("stage:"+stageId,`${chapter ? chapter.name+" · " : ""}${stage.name}`,`${label} · 船长 Lv.${stage.captain_min || 1} · 固定获得 ${card.name}碎片 ×${amount} / ${stage.cost} 体力${gate ? " · 未解锁："+gate : ""}`,"stage",stageId);
    }
    if (paths.includes("world")) add("world","强者世界","限定碎片与活动奖励","world",card.id);
    if (paths.includes("summon")) add("summon","角色召唤","重复获得角色转换专属碎片","draw","heroes");
    if (canWishForCard(card)) add("wish","成长定向许愿","选择 S 级及以下角色并消耗当日许愿机会","page","page-growth");
    else if (paths.includes("growth")) add("weekly","成长自选碎片","完成周常或七宿后选择角色","page","page-growth");
    if (paths.includes("starter")) add("starter","首核心自选","在成长委托中领取首核心角色","page","page-growth");
    if (profile.card_exchange?.choice?.includes(card?.id) || paths.includes("choice")) add("choice","常驻召唤积分自选箱","积累召唤积分取得自选箱，再选择此角色","draw","heroes");
    if (card && ["B","A","R","S","SR"].includes(card.rarity) && !paths.includes("world")) add("card-shop","卡牌商店","每期随机上架 14 位伙伴的碎片，分解卡牌可获得同品质万能石，每份兑换 5 枚碎片","shop","card");
    if (!sources.length && card) add("codex","人物图鉴 · 获取说明","查看这位角色当前开放的获取方式","page","page-codex");
  }
  return sources;
}
function cultivationCostSources(costs) {
  const missing = Object.entries(costs || {}).filter(([id,amount]) => /^[a-z0-9_:]+$/i.test(id) && amount > 0 && materialStock(id) < amount);
  if (!missing.length) return "";
  return `<section class="cultivation-sources is-compact-strip" aria-label="材料获取"><span class="cs-tag">缺料补给：</span><div class="cs-pills">${missing.map(([id,amount]) => `<button type="button" class="cs-pill-btn" data-material-source="${id}" onclick="openMaterialSources('${id}')">${workshopResourceIcon(id)}<span>${esc(materialName(id))}</span><em>${materialStock(id)}/${amount}</em><b>获取›</b></button>`).join("")}</div></section>`;
}
let materialReturn = null;
function openMaterialSources(id) {
  if (!requireGame()) return;
  document.querySelectorAll("dialog[data-upgrade-picker]").forEach(dialog => { if (typeof dialog.close === "function") dialog.close(); dialog.remove(); });
  const visible = visibleWorkshop();
  materialReturn = {epoch:Store.sessionEpoch,page:document.body.dataset.page,material:id,workshop:visible && currentWorkshop() ? {...currentWorkshop()} : null};
  const sources = materialSources(id);
  if (typeof showSmartOverlay === 'function' && visible) {
    return showSmartOverlay(`${materialName(id)} · 获取途径`, `<div class="subm-body-pad"><div class="cp-material">${workshopResourceIcon(id)}${esc(materialName(id))}　持有 ${materialStock(id).toLocaleString()}</div><div class="material-source-list">${sources.map(source => `<button type="button" data-material-destination="${esc(source.key)}" onclick="followMaterialSource('${esc(id)}','${esc(source.key)}')"><b>${esc(source.name)}</b><span>${esc(source.note)}</span><i aria-hidden="true">›</i></button>`).join('') || `<p>${esc(Store.profile?.items?.items?.[id]?.source || '当前没有开放的获取途径。')}</p>`}</div><button type="button" class="ws-command" onclick="closeSubmodal()">返回培养</button></div>`, {kind:'material-sources',size:'lg',girlId:currentWorkshop()?.id});
  }
  showModal(`<h3>${esc(materialName(id))} · 获取途径</h3><div class="material-source-list">${sources.map(source => `<button type="button" data-material-destination="${esc(source.key)}" onclick="followMaterialSource('${esc(id)}','${esc(source.key)}')"><b>${esc(source.name)}</b><span>${esc(source.note)}</span><i aria-hidden="true">›</i></button>`).join("") || `<p>${esc(Store.profile?.items?.items?.[id]?.source || "当前没有开放的获取途径。")}</p>`}</div><button type="button" class="ws-command" onclick="returnToMaterialWorkshop()">返回培养</button>`);
}
function returnToMaterialWorkshop() {
  if (materialReturn?.epoch !== Store.sessionEpoch || !Store.ready()) return closeModal();
  const origin = materialReturn;
  materialReturn = null;
  closeModal();
  if (origin.page && document.body.dataset.page !== origin.page) nav(origin.page);
  if (origin.workshop && SAVE.girls[origin.workshop.id]?.star > 0) {
    workshopView = {...origin.workshop};
    paintWorkshop(`[data-material-source="${origin.material}"]`);
  }
}
function materialReturnLabel() {
  if (materialReturn?.epoch !== Store.sessionEpoch || !Store.ready() || !SAVE.girls[materialReturn.workshop?.id]?.star) return "";
  const view = materialReturn.workshop, girl = workshopGirlById(view.id);
  return `返回${girl?.name || "角色"} · ${workshopTabName(view.tab)}`;
}
function materialReturnButton() {
  const label = materialReturnLabel();
  return label ? `<button type="button" class="ws-command" data-material-return onclick="returnToMaterialWorkshop()">${esc(label)}</button>` : "";
}
function followMaterialSource(id,key) {
  if (!requireGame()) return;
  const source = materialSources(id).find(entry => entry.key === key);
  if (!source) return;
  document.querySelectorAll("dialog[data-upgrade-picker]").forEach(dialog => { dialog.close?.(); dialog.remove(); });
  closeModal();
  if (source.target === "shop") return openGameMarket(source.value);
  if (source.target === "voyage") return openVoyage("resources",source.value);
  if (source.target === "guild") { nav("page-fleet"); fleetScreen.tab = source.value; return fleetLoad(true); }
  if (source.target === "world") { nav("page-gacha"); return selectDrawPool("world"); }
  if (source.target === "draw") { nav("page-gacha"); return selectDrawPool(source.value); }
  if (source.target === "bag") { nav("page-bag"); return selectWorkshopBag(source.value); }
  if (source.target === "stage") {
    if (Store.profile?.voyage && typeof openVoyage === "function") return openMaterialStage(source.value);
    nav("page-stage"); const chapter = CHAPTERS.findIndex(entry => entry.stages.includes(source.value)); if (chapter >= 0) pickChapter(chapter); return pickStage(source.value);
  }
  if (source.target === "mode") {
    if (Store.profile?.voyage && typeof openVoyage === "function") {
      const v=voyageSession();
      if (source.value === "rift" || source.value === "nightmare") { v.rift=source.value === "nightmare" ? 1 : 0; return openVoyage("rifts",CHAPTERS[4+v.rift]?.stages[0]); }
      if (source.value === "campaign_boss") return openMaterialStage(STAGES.find(stage => stage.hasBoss)?.id);
      v.chapter=0; v.mode="story"; return openVoyage("story");
    }
    nav("page-stage"); return pickChapter(source.value === "nightmare" ? 5 : source.value === "rift" ? 4 : 0);
  }
  nav(source.value);
  if (id === "contract_mark") document.getElementById("growth-contracts")?.scrollIntoView({block:"start",behavior:"smooth"});
}
function openMaterialStage(id) {
  const v=voyageSession(), chapters=Store.profile.voyage.chapters || [];
  const point=Store.profile.voyage.stages?.[id];
  if (point?.kind === "rift" || point?.kind === "resources") return openVoyage("resources",id);
  const rift=CHAPTERS.slice(4).findIndex(chapter => chapter.stages.includes(id));
  if (rift >= 0) { v.rift=rift; return openVoyage("rifts",id); }
  const index=chapters.findIndex(chapter => Object.values(chapter.routes).some(route=>route.includes(id)));
  if (index >= 0) { v.chapter=index; v.mode=Object.keys(chapters[index].routes).find(mode=>chapters[index].routes[mode].includes(id)); }
  return openVoyage("story",id);
}
function workshopMissingMaterials(view,girl,own) {
  const rules = cultivationRules(), costs = {}, mat = MAT_BY_RARITY[girl.rarity];
  const merge = values => Object.entries(values || {}).forEach(([id,amount]) => { if (amount > 0) costs[id] = Math.max(costs[id] || 0,amount); });
  if (view.tab === "overview") { const step = growthStarStep(girl,own); if (step) merge({[mat]:step.material,["shards:"+girl.id]:step.shards}); if (own.level < cardLevelLimit()) merge({training_manual:1}); }
  if (view.tab === "upgrade" && own.level < cardLevelLimit()) merge(Object.fromEntries((upgradeRules()?.materials || []).map(item => [item.id,1])));
  if (view.tab === "weapon") {
    if (Store.profile.equipment) { const q = atelierGearQuote(girl.id,view.gear || "weapon"), e = Store.profile.equipment; merge({[q.slot.level_mat]:q.levelCost}); if(window.HarborAccess?.feature("gearStar")!==false) merge({[e.star_mat]:q.starCost,[e.star_mark_mat]:q.markCost}); }
    else merge({forge_ore:rules.weapon_ore[own.weapon_level || 0]});
    if (window.HarborAccess?.feature("weaponAwake")!==false && (!Store.profile.equipment || (view.gear || "weapon") === "weapon")) merge({weapon_core:rules.weapon_cores[own.weapon_awake || 0],forge_ore:window.HarborAccess?.feature("rune")!==false && (own.weapon_level || 0) >= rules.weapon_rune_level ? rules.weapon_rune_ore : 0});
  }
  if (["gems","chips"].includes(view.tab)) {
    const info = workshopSlotInfo(view);
    if (view.tab === "gems" && !info.open) merge({gold:info.cost.gold,[info.mat]:info.cost.mat});
    if (info.equipped?.refine?.chip4 || info.equipped?.refine?.gem2) {
      // These panels quote their own copy requirements. Legacy prices assume
      // blank materials and would show a false shortage for trained copies.
      if (info.equipped.level < 150) merge({[view.tab === "gems" ? "gem_xp_1" : "chip_xp_1"]:1});
    }
    else if (info.equipped?.quality) { const prices = artifactPrices(view.tab,info.equipped.refine); merge(prices.level); merge(prices.rank); }
    else if (info.equipped?.refine) { const r=Store.profile.equipment.refinement, level=info.equipped.refine.level; merge({[view.tab === "gems" ? r.gem_mat : r.chip_mat]:r.costs[level],forge_ore:r.ore_costs[level]}); }
  }
  if (view.tab === "individual") { const state = workshopIVState(own); merge({gold:state.rules.gold,iv_solvent:state.solventCost,token:state.tokens}); }
  if (view.tab === "potential" && view.slot-1 >= (own.potential || 0)) merge({[mat]:rules.potential_mats[view.slot-1]});
  if (view.tab === "carry") { const q = carryQuote(girl.id,view.carryChoice); merge(q?.item.recipe); if (q?.own.carry === q?.id) merge(Object.fromEntries(Object.keys(Store.profile.carry.stones || {}).map(id => [id,1]))); }
  if (view.tab === "vigil") { const q = vigilQuote(girl.id,view.vigilChoice,view.vigilAspect); if (q) { merge({break_seal:q.next?.seals}); merge(Object.fromEntries(q.ascent.map(row => [row.id,row.cost]))); if (q.rank >= 2 && q.selected?.id !== q.current?.id) { merge({break_seal:q.rules.refocus_seals}); merge(Object.fromEntries(q.convert.map(row => [row.id,row.cost]))); } if (q.strain > 0) merge({[q.rules.ground_evidence]:1}); } }
  if (view.tab === "talent") merge({["shards:"+girl.id]:roleAwakeningState(own)?.cost});
  return cultivationCostSources(costs);
}

function workshopTabReadyMap(girl, own) {
  const ready = {};
  if (!Store.ready() || !own?.star || Store.pendingAction) return ready;
  try {
    ready.overview = Boolean(typeof growthStarStep === "function" && growthStarStep(girl, own)?.ready);
    ready.upgrade = Boolean(own.level < cardLevelLimit() && typeof computeHeroUpgradePlan === "function" && computeHeroUpgradePlan(own, 1));
    const training = typeof trainingQuote === "function" && trainingQuote(girl.id);
    ready.training = Boolean(training?.canBreak);
    ready.effort = Boolean(training?.canTrain || training?.canPromote);
    ready.awakening = Boolean(Store.profile?.progression?.rules && SAVE.progression && (own.awakening || 0) < 3 && (() => {
      const rank = Math.min(3, (own.awakening || 0) + 1);
      const cost = Store.profile.progression.rules.awakening_costs[rank - 1];
      return own.level >= 30 + rank * 10 && own.star >= rank + 2 && (SAVE.progression.trial_wins?.[girl.id] || 0) >= rank && (SAVE.progression.marks || 0) >= cost;
    })());
    ready.potential = Boolean(typeof cultivationOptions === "function" && cultivationOptions(girl.id).some(o => o.action === "potential_unlock" && o.ready)) ||
      Array.from({length: own.potential || 0}, (_, index) => index).some(i => potentialMaterials(own,i).some(stone => stone.stock >= stone.need));
    ready.talent = Boolean(roleAwakeningState(own)?.ready);
    ready.weapon = Boolean(Store.profile?.equipment && typeof atelierGearQuote === "function" && Store.profile.equipment.slots.some(s => { const q = atelierGearQuote(girl.id, s.id); return q && (q.canUpgrade || q.canStar); }));
    ready.carry = Boolean(!own.carry && Object.entries(SAVE.carry_inventory || {}).some(([id, count]) => count > 0 && Store.profile?.carry?.items?.[id]));
    ready.curios = Boolean(Store.profile?.curios && !own.curio && typeof curioBag === "function" && curioBag().some(({i}) => !i.bound || i.bound === girl.id));
    const rules = workshopRules();
    if (rules) {
      const sockets = own.sockets || 0;
      const hasGem = Object.entries(SAVE.gem_inventory || {}).some(([id, count]) => {
        if (count <= 0) return false;
        return Store.profile?.gems ? Boolean(gemIdentity(id)) : Boolean(rules.gem_sets[artifactIdentity(id)?.base]);
      });
      const socketCost = rules.gem_sockets[sockets];
      const canOpenSocket = socketCost && own.star >= socketCost.star && SAVE.gold >= socketCost.gold && (SAVE.mats[MAT_BY_RARITY[girl.rarity]] || 0) >= socketCost.mat;
      ready.gems = Boolean(canOpenSocket || hasGem && rules.gem_sockets.some((_, slot) => slot < sockets && !own.gems?.[slot]));

      const useV4 = typeof chipWorkshopAvailable === "function" && chipWorkshopAvailable();
      const chipSlots = new Set(Object.entries(SAVE.chip_inventory || {}).filter(([, count]) => count > 0).map(([id]) => {
        if (useV4) return chipIdentity(id)?.position;
        const item = artifactIdentity(id);
        return item?.chip ? Number(item.base.at(-1)) : 0;
      }));
      ready.chips = rules.chip_stars.some((stars, slot) => own.star >= stars && !own.chips?.[slot] && !(own.chip_locks & (1 << slot)) && chipSlots.has(slot + 1));
    }
    ready.skills = Boolean(typeof trainingSkillQuote === "function" && ["normal","rage","passive"].some(line => (trainingSkillQuote(girl.id, line)?.count || 0) > 0));
  } catch (_) {}
  return ready;
}

function workshopStarCrown(star) {
  const limit = typeof growthStarMax === "function" ? growthStarMax() : 6;
  const high = star > 6;
  const lit = high ? star - 6 : Math.min(6, star);
  const stars = Array.from({ length: 6 }, (_, i) => `<i class="${i < lit ? (high ? "is-ascended" : "is-lit") : ""}">${i < lit ? "★" : "☆"}</i>`).join("");
  return `<div class="hero-stars ${high ? "is-high-tier" : ""}" aria-label="${star} 星，上限 ${limit} 星">${stars}<small>${star}★</small></div>`;
}

function workshopModuleRail(view, readyMap = {}) {
  const active = workshopModule(view.tab), available = workshopTabKeys();
  return `<nav class="ws-modules anime-rail-nav" aria-label="角色培养五大模块" onkeydown="workshopModuleKey(event)">${Object.entries(WORKSHOP_MODULES).filter(([,module])=>module.tabs.some(tab=>available.includes(tab))).map(([key,module]) => {
    const hasReady = module.tabs.some(tab => available.includes(tab) && readyMap[tab]);
    return `<button type="button" class="rail-tab ${key === active ? "is-active" : ""} ${hasReady ? "has-dot" : ""}" data-workshop-module="${key}" aria-pressed="${key === active}" onclick="selectWorkshopModule('${key}')"><span class="rail-tab-ic"><img src="${module.icon}" alt=""></span><span class="rail-tab-copy"><b>${module.name}</b><small>${module.tabs.filter(tab=>available.includes(tab)).map(workshopTabName).join("·")}</small></span></button>`;
  }).join("")}</nav>`;
}

function workshopSubTabs(view, readyMap = {}) {
  const active = workshopModule(view.tab), mod = WORKSHOP_MODULES[active], available = workshopTabKeys();
  const tabs = mod.tabs.filter(tab => available.includes(tab));
  const navHtml = tabs.length > 1 ? `<nav class="ws-module-sections" aria-label="${mod.name}分页">${tabs.map(tab => `<button type="button" class="${readyMap[tab] ? "has-dot" : ""}" data-workshop-tab="${tab}" aria-pressed="${tab === view.tab}" onclick="selectWorkshopTab('${tab}')">${esc(workshopTabName(tab))}</button>`).join("")}</nav>` : "";
  return `<div class="ws-pane-top"><div class="ws-pane-heading"><img class="ws-pane-ic" src="${mod.icon}" alt="" aria-hidden="true"><div><small class="ws-pane-kicker">${esc(mod.name)} · CULTIVATION</small><h2 class="ws-pane-title">${esc(workshopTabName(view.tab))}</h2></div></div>${navHtml}</div>`;
}

let workshopLastPower=null;
function workshopSanctumHeader(girl) {
 return `<header class="sanctum-topbar"><div class="cultivation-brand"><button type="button" class="brand-crest" onclick="closeModal()" aria-label="返回"><img src="assets/ui/anime/icon-brand.webp" alt=""></button><span class="brand-titles"><strong>角色培养</strong><small>STARFROST SANCTUM</small></span></div><div class="hud-right">${['gold','token'].map(id=>`<div class="res hud-currency"><span class="hud-ic"><img src="assets/ui/anime/icon-${id}.webp" alt=""></span><span class="hud-copy"><span class="res-label">${id==='gold'?'金币':'星砂'}</span><span class="res-val">${formatCurrency(SAVE[id]||0)}</span></span><button type="button" class="hud-plus" onclick="openMaterialSources('${id}')" aria-label="获取${id==='gold'?'金币':'星砂'}">＋</button></div>`).join('')}<button type="button" class="hud-action-btn is-loadout" onclick="openQuickLoadoutSubmodal('${girl.id}')"><img src="assets/ui/anime/icon-loadout.webp" alt=""><span>全身装配</span></button><button type="button" class="hud-action-btn is-supply" onclick="openCultivationSupplies()"><img src="assets/ui/anime/icon-supply.webp" alt=""><span>培养物资</span></button></div></header>`;
}
function openCultivationFormation() {
  if (!currentWorkshop() || !requireGame()) return;
  showModal(`<div class="stage-launch is-preparing"><div data-stage-prep>
    ${stagePreparationHTML('cultivation','角色培养','onclick="closeModal()"')}
    </div><button type="button" class="sea-btn" data-stage-confirm onclick="closeModal()">返回培养</button></div>`);
}
function openCultivationSupplies(){
 const view=currentWorkshop();if(!view)return;
 showSmartOverlay('培养物资',`<div class="subm-body-pad cp-supplies"><div class="cp-supply-grid">${['training_manual','forge_ore','training_ink','break_seal','gem_xp_1','chip_xp_1','contract_mark'].filter(id=>window.HarborAccess?.materialOpen(id)!==false).map(id=>`<button type="button" class="ws-command" onclick="openMaterialSources('${id}')">${itemIcon(id)}<span>${esc(materialName(id))} ×${materialStock(id)}</span><small>获取途径 ›</small></button>`).join('')}</div></div>`,{kind:"supplies",size:"lg"});
}
