const ATELIER_INVENTORY = [
  'waymark', 'lens', 'reed', 'banner', 'stamp', 'dial',
  'weapon', 'head', 'hands', 'body', 'feet', 'crystal',
  'ore', 'core', 'manual', 'ticket', 'dust', 'essence',
  'ingot', 'thread', 'rivet', 'seal', 'scroll', 'shard',
  'ruby', 'jade', 'sapphire', 'wind', 'amethyst', 'amber',
  'obsidian', 'moon', 'garnet', 'orbit', 'curio_swift', 'curio_blood'
];
const ATELIER_GEM_CUTS = new Set(ATELIER_INVENTORY.slice(24, 34));
const ATELIER_FAMILIES = ['edge','aegis','tempo','rift','melt','regen','prism','dash','beacon','quantum','phase','protocol','tide','grove','astral','chrono'];
const ATELIER_GRADE_ART = ['shield-badge','growth','vessel','gem','crown','sparkle','wings','star','astrolabe','world','rift','trophy'];

function atelierItem(id) { return Store.profile?.items?.items?.[id]; }

function atelierSprite(index, columns) {
  const step = 100 / (columns - 1);
  return `--art-x:${index % columns * step}%;--art-y:${Math.floor(index / columns) * step}%`;
}

const ATELIER_EXTRA_QUALITIES = {
  white: { name: '素白', color: '#7e90a4', rank: 0, emblem: '初印' },
  green: { name: '青绿', color: '#3b8c62', rank: 1, emblem: '新芽' },
  blue: { name: '苍蓝', color: '#347ec2', rank: 2, emblem: '潮纹' },
  purple: { name: '绛紫', color: '#8a52b8', rank: 3, emblem: '星芒' },
  gold: { name: '鎏金', color: '#c89228', rank: 4, emblem: '耀冠' },
  orange: { name: '焰橙', color: '#d96b2b', rank: 5, emblem: '炽日' },
  red: { name: '绯红', color: '#c93b54', rank: 6, emblem: '绯冕' },
  stellar: { name: '星辉', color: '#6b63d6', rank: 7, emblem: '星辉' },
  galaxy: { name: '银河', color: '#2ea3c9', rank: 8, emblem: '银河' },
  apocalypse: { name: '天启', color: '#d9489b', rank: 9, emblem: '天启' },
  chaos: { name: '混沌', color: '#7c4dff', rank: 10, emblem: '混沌' },
  origin: { name: '太初', color: '#e6a93c', rank: 11, emblem: '太初' }
};

const ATELIER_ACCENTS = {
  amber: '#e59928', obsidian: '#5b6ba8', moon: '#6ca0dc', garnet: '#c2385a', orbit: '#3aa8bd',
  edge: '#e56f5c', rift: '#d94e6a', melt: '#e8833a',
  aegis: '#4da886', regen: '#42b883', prism: '#5aa9c4',
  tempo: '#5c95e0', dash: '#4bb3d4', beacon: '#7c8ce8',
  quantum: '#c76ee8', phase: '#48c4b5', protocol: '#e6b44c'
};

function atelierIcon(id, quality, shape) {
  if (typeof itemIcon === "function") return itemIcon(id,{quality,shape});
  const item = atelierItem(id), kind = shape || item?.icon || (ATELIER_GEM_CUTS.has(id) ? "gem" : /^[a-z]+_[1-6]$/.test(id) ? "chip" : id);
  const icon = ({ helm:"head", gauntlet:"hands", armor:"body", boots:"feet" })[kind] || kind;
  const tier = quality || item?.quality || "white", grades = Store.profile?.items?.qualities;
  const grade = grades?.[tier] || ATELIER_EXTRA_QUALITIES[tier], paint = /^#[0-9a-f]{6}$/i.test(grade?.color || "") ? grade.color : "#657886";
  const [group, position] = id.split("_"), family = icon === "chip" ? group : icon === "essence" ? position : "";
  const accent = GEMS[id]?.color || ATELIER_ACCENTS[id] || ATELIER_ACCENTS[family] || ({edge:"#e58d6f", aegis:"#87bfa0", tempo:"#87b2dc"})[family] || MATS[id]?.color || paint;
  const rank = Math.min(ATELIER_GRADE_ART.length-1, Math.max(0, Number(grade?.rank) || 0));
  const name = icon === "gem" && ATELIER_GEM_CUTS.has(id) ? id : icon;
  const inventory = ATELIER_INVENTORY.indexOf(name);
  const special = {chip:'chip',gem:'gem',curio_guard:'shield',curio_attack:'target',curio_balance:'armillary'}[name] || 'wax-seal';
  const plate = inventory < 0 ? `data-art="${special}"` : `data-inventory="${name}" style="${atelierSprite(inventory, 6)}"`;
  const familyIcon = {ember:'melt',umbra:'phase'}[family] || family;
  const familyIndex = ATELIER_FAMILIES.indexOf(familyIcon);
  const ink = familyIndex < 0 ? "" : `<span class="at-family-art" aria-hidden="true" style="${atelierSprite(familyIndex, 4)}"></span>`;
  const label = [item?.name, grade?.name].filter(Boolean).join(" · ");
  const chipNumber = icon === "chip" && /^[1-6]$/.test(position) ? `<i class="at-position" aria-hidden="true">${position}</i>` : "";
  const markings = grade ? `<span class="at-emblem ui-art" data-art="${ATELIER_GRADE_ART[rank]}" aria-hidden="true"></span><i class="at-pips" aria-hidden="true" style="--marks:${rank + 1}"></i>` : "";
  return `<span class="at-icon" data-rarity-quality="${esc(tier)}" data-grade-rank="${rank}" role="img" aria-label="${esc(label || id)}" style="--quality:${paint};--item-color:${accent}" title="${esc([label, grade?.emblem].filter(Boolean).join(' · '))}"><span class="at-plate ui-art" ${plate} aria-hidden="true"></span>${ink}${chipNumber}${markings}</span>`;
}

function atelierStarName(star) { return star >= 12 ? "冠冕" : star >= 9 ? "绯红" : star >= 6 ? "黄金" : ""; }

function atelierCrest(star) {
  const name = atelierStarName(star);
  return name ? `<span class="at-crest" data-star-prestige="${star >= 12 ? "crown" : star >= 9 ? "crimson" : "gold"}"><span class="ui-art" data-art="crown" aria-hidden="true"></span>${name} · ${star}星</span>` : "";
}

function atelierMilestones(id) {
  const milestones = typeof starMilestones === "function" ? starMilestones(id) : [];
  if (!milestones.length) return "";
  const first = milestones.find(entry => !entry.active);
  return `<section class="at-route"><h4>星级效果路线 <small>${first ? `下一档 · ${first.star} 星` : "全档生效"}</small></h4><ol>${milestones.map(entry => `<li data-star-milestone="${entry.star}" class="${entry.active ? "is-active" : entry === first ? "is-next" : ""}"><b>${entry.star} 星 · ${esc(entry.name)}</b><small>${esc(entry.description)}</small><em>${entry.active ? "已生效" : entry === first ? "下一档" : "未解锁"}</em></li>`).join("")}</ol></section>`;
}

let atelierGearPending = null;

function atelierGearGrade(level, rules = Store.profile?.equipment) {
  const steps = rules?.quality_steps || [{level:0,quality:"white"}];
  const step = steps.findLast(entry => level >= entry.level) || steps[0], next = steps.find(entry => entry.level > level);
  return { quality:step.quality, glow:next ? Math.min(2,Math.max(0,level - step.level)) : 2, next };
}

function atelierGearArt(quote) {
  const { quality, glow } = quote.grade;
  const prestige = quote.star >= Store.profile.equipment.star_costs.length ? "zenith" : quote.star > 12 ? "beyond" : quote.star === 12 ? "crown" : "";
  return `<span class="at-gear-aura" data-gear-quality="${esc(quality)}" data-gear-glow="${glow}" data-gear-prestige="${prestige}" style="--gear-light:var(--grade-${esc(quality)})">${typeof itemIcon === "function" ? itemIcon(`gear_${quote.slot.id}`,{quality,shape:quote.slot.id,level:quote.level,rank:quote.star,name:quote.name,detail:`强化 +${quote.level} · ${quote.star}星 · ${WORKSHOP_STATS[quote.stat]} +${atelierGearStat(quote,quote.level,quote.star)}`}) : atelierIcon(`gear_${quote.slot.id}`,quality,quote.slot.id)}${prestige ? `<i class="at-gear-crown" aria-hidden="true">${prestige === "zenith" ? "✷" : "♛"}</i>` : ""}</span>`;
}

function atelierGearStat(quote, level, star) {
  if(typeof reformUI === "function" && reformUI())return `${reformGearFlat(quote.stat,quote.slot,level)}点 · 升星 +${star*quote.slot.per_star}%`;
  const levels = level * quote.perLevel, stars = star * quote.slot.per_star;
  return quote.slot.stat === "signature" && quote.stat !== "spd" ? Math.round(((1 + levels / 100) * (1 + stars / 100) - 1) * 10000) / 100 : levels + stars;
}

function atelierGearQuote(girlId, slotId) {
  const rules = Store.profile?.equipment, own = SAVE?.girls[girlId], slot = rules?.slots.find(entry => entry.id === slotId);
  if (!own?.star || !slot) return null;
  const piece = own.equipment?.[slot.id], signature = slot.stat === "signature" ? cultivationRules()?.weapons[girlId] : null;
  const level = (slot.id === "weapon" ? own.weapon_level : piece?.level) || 0, star = piece?.star || 0;
  const levelLimit=Math.min(rules.level_costs.length,SAVE.captain?.level || 150);
  const levelCost = level<levelLimit ? rules.level_costs[level] || 0 : 0, starCost = rules.star_costs[star] || 0;
  const requiredLevel = rules.star_levels[star] || 0, requiredStar = rules.star_card_stars[star] || 0;
  const levelStock = SAVE.mats[slot.level_mat] || 0, starStock = SAVE.mats[rules.star_mat] || 0;
  const markCost = rules.star_mark_costs?.[star] || 0, markStock = SAVE.mats[rules.star_mark_mat] || 0;
  let autoCost = 0, autoLevels = 0;
  for (const cost of rules.level_costs.slice(level,levelLimit)) {
    if (cost <= 0 || autoCost + cost > levelStock) break;
    autoCost += cost; autoLevels++;
  }
  return { slot, name:signature?.name || slot.name, stat:signature?.stat || slot.stat, perLevel:signature ? cultivationRules().weapon_per_level : slot.per_level,
    level, star, grade:atelierGearGrade(level,rules), levelCost, autoLevels, autoCost, starCost, requiredLevel, requiredStar, levelStock, starStock, markCost, markStock,
    canUpgrade:levelCost > 0 && levelStock >= levelCost, canAuto:autoLevels > 0, canStar:starCost > 0 && starStock >= starCost && markStock >= markCost && level >= requiredLevel && own.star >= requiredStar };
}

function selectAtelierGear(slot) {
  const view = currentWorkshop();
  if (!view || view.tab !== "weapon" || !atelierGearQuote(view.id, slot)) return;
  view.gear = slot;
  paintWorkshop(`[data-atelier-gear="${slot}"]`);
}

function openGrowthGear(id, slot) {
  if (!requireGame() || !workshopRules() || !atelierGearQuote(id,slot)) return;
  openWorkshop(id,"weapon");
  selectAtelierGear(slot);
}

async function actAtelierGear(action) {
  const view = currentWorkshop(), flags = { gear_upgrade:"canUpgrade", gear_auto:"canAuto", gear_star:"canStar" };
  if (!view || view.tab !== "weapon" || atelierGearPending?.epoch === Store.sessionEpoch) return;
  const fields = { girl_id:view.id };
  if (action === "gear_auto_all") {
    if (!Store.profile.equipment.slots.some(slot => atelierGearQuote(view.id,slot.id)?.canUpgrade)) return;
  } else {
    const slot = view.gear || "weapon";
    if (!Object.hasOwn(flags,action) || !atelierGearQuote(view.id,slot)?.[flags[action]]) return;
    fields.item_id = slot;
  }
  const token = { epoch:view.epoch };
  atelierGearPending = token;
  let result;
  try {
    paintWorkshop();
    result = await Store.mutate(action, fields);
  } finally {
    if (atelierGearPending === token) atelierGearPending = null;
    if (token.epoch === Store.sessionEpoch && Store.ready()) {
      if (result) refreshCultivationViews(view.id);
      const open = visibleWorkshop();
      if (open?.dataset.tab === "weapon" && (!result || open.dataset.cultivationCard !== view.id)) paintWorkshop();
    }
  }
  if (result && token.epoch === Store.sessionEpoch && Store.ready()) toast((result.drops || []).join(" · ") || "装备培养已确认");
}

function atelierGearSets(own) {
  const rules = Store.profile.equipment;
  const tiers = rules.set_tiers.map(tier => ({ ...tier, count:rules.slots.filter(slot => (own.equipment?.[slot.id]?.star || 0) >= tier.star).length }));
  const next = tiers.find(tier => tier.count < tier.pieces);
  return `<section class="at-set-ledger"><h4>星纹套装 <small>${tiers.filter(tier => tier.count >= tier.pieces).length}/${tiers.length} 档已生效</small></h4><ol>${tiers.map(tier => `<li data-gear-set="${tier.pieces}" class="${tier.count >= tier.pieces ? "is-active" : tier === next ? "is-next" : ""}"><b>${esc(tier.name)}</b><small>${tier.star} 星装备 · ${tier.count}/${tier.pieces} 件</small><em>${tier.count >= tier.pieces ? "已生效" : tier === next ? "下一档" : "未解锁"}</em><span>${Object.entries(tier.stats).map(([stat,value]) => workshopEffect({stat,value})).join(" · ")}</span></li>`).join("")}</ol></section>`;
}

function atelierRack(girlId, selected) {
  const rules = Store.profile.equipment;
  return `<div class="at-rack"><span class="at-stand ui-art" data-art="stand" aria-hidden="true"></span>${rules.slots.map(slot => {
    const quote = atelierGearQuote(girlId,slot.id);
    return `<button type="button" class="at-rack-piece" data-atelier-gear="${slot.id}" aria-label="${esc(quote.name)}，强化 ${quote.level}，装备 ${quote.star} 星" aria-pressed="${selected === slot.id}" onclick="selectAtelierGear('${slot.id}')">${atelierGearArt(quote)}<span>${esc(slot.name)}</span><small>+${quote.level} · ${quote.star}星</small></button>`;
  }).join("")}</div>`;
}

function atelierBoundWeapon(girlId, own) {
  const rules = cultivationRules(), rune = rules.engravings[own.weapon_rune], options = cultivationOptions(girlId);
  return `<section class="at-signature"><h4>专武觉醒 <small>${own.weapon_awake || 0}/${rules.weapon_cores.length} 阶</small></h4><p>每阶生命 +${rules.weapon_vitality_per_awake}%、初始怒气 +${rules.weapon_rage_per_awake}</p><div class="cultivation-buttons">${cultivationButton(girlId,options.find(option => option.action === "weapon_awaken"))}</div><div data-feature="rune"><h4>铭刻 <small>${rune ? esc(rune.name) : "未铭刻"}</small></h4><p>专武 +${rules.weapon_rune_level} 开启 · 每次 ${rules.weapon_rune_ore} 星锻矿（持有 ${SAVE.mats.forge_ore || 0}） · 另需铭纹母版5份 · 新铭纹替换旧铭纹</p><div class="cultivation-buttons">${options.filter(option => option.action === "weapon_engrave").map(option => cultivationButton(girlId,option)).join("")}</div></div></section>`;
}

function atelierGearPanel(view, girl, own) {
  const rules = Store.profile.equipment, quote = atelierGearQuote(girl.id,view.gear || "weapon");
  const { slot, level, star, levelStock, levelCost, starStock, starCost } = quote;
  const title = esc(quote.name), stat = WORKSHOP_STATS[quote.stat], unit = typeof reformUI === "function" && reformUI() ? "" : quote.stat === "spd" ? "" : "%";
  const grades = Store.profile.items?.qualities || {}, grade = grades[quote.grade.quality], nextGrade = quote.grade.next;
  const levelMat = atelierItem(slot.level_mat)?.name || rules.materials[slot.level_mat]?.name || CULTIVATION_ITEMS[slot.level_mat]?.name || slot.level_mat;
  const starMat = atelierItem(rules.star_mat)?.name || rules.materials[rules.star_mat]?.name || rules.star_mat;
  const current = atelierGearStat(quote,level,star);
  const nextLvVal = levelCost ? atelierGearStat(quote,level+1,star) : current;
  const flatGear = typeof reformUI === "function" && reformUI();
  const lv1Delta = flatGear ? `${reformGearFlat(quote.stat,slot,level+1)-reformGearFlat(quote.stat,slot,level)}点` : Math.round((nextLvVal - current) * 100) / 100;
  const autoTarget = level + (quote.autoLevels || 0);
  const autoVal = quote.autoLevels ? atelierGearStat(quote,autoTarget,star) : current;
  const autoDelta = flatGear ? `${reformGearFlat(quote.stat,slot,autoTarget)-reformGearFlat(quote.stat,slot,level)}点` : Math.round((autoVal - current) * 100) / 100;
  const nextStarVal = starCost ? atelierGearStat(quote,level,star+1) : current;
  const starDelta = flatGear ? `${slot.per_star}%` : Math.round((nextStarVal - current) * 100) / 100;

  const setGearClone = (clone, nextLv, nextSt) => {
    clone.equipment ||= {};
    const piece = clone.equipment[slot.id] || (clone.equipment[slot.id] = { level: 0, star: 0 });
    if (slot.id === "weapon") clone.weapon_level = nextLv;
    else piece.level = nextLv;
    piece.star = nextSt;
  };
  const pvLv1 = levelCost ? previewGirlGrowth(girl.id, c => setGearClone(c, level + 1, star)) : null;
  const pvAuto = quote.autoLevels > 1 ? previewGirlGrowth(girl.id, c => setGearClone(c, autoTarget, star)) : null;
  const pvStar = starCost ? previewGirlGrowth(girl.id, c => setGearClone(c, level, star + 1)) : null;

  const controls = [
    ["gear_upgrade", "is-accent", levelCost ? `强化至 +${level + 1}` : "强化已满级", levelCost ? `${stat} +${lv1Delta}${unit}${pvLv1 ? ` · 战力 +${pvLv1.powerDelta}` : ""} ｜ ${levelMat} ${levelStock}/${levelCost}` : `当前强化 +${level}`, quote.canUpgrade],
    ["gear_auto", "", quote.autoLevels > 0 ? `⚡ 一键连升至 +${autoTarget} (+${quote.autoLevels}级)` : "一键强化", quote.canAuto ? `${stat} +${autoDelta}${unit}${pvAuto ? ` · 战力 +${pvAuto.powerDelta}` : ""} ｜ 共耗 ${quote.autoCost} ${levelMat}` : levelCost ? "材料不足升级一档" : "已达强化上限", quote.canAuto],
    ["gear_star", "is-star-btn", starCost ? `${star >= 12 ? "超限突破至" : "突破升星至"} ${star + 1} 星` : "终阶已满星", starCost ? `${stat} +${starDelta}${unit}${pvStar ? ` · 战力 +${pvStar.powerDelta}` : ""} ｜ ${starMat} ${starStock}/${starCost}${quote.markCost ? ` · ${atelierItem(rules.star_mark_mat)?.name || "行旅徽记"} ${quote.markStock}/${quote.markCost}` : ""}` : `装备 ${star} 星`, quote.canStar]
  ];
  const canAutoAll = rules.slots.some(part => atelierGearQuote(girl.id,part.id)?.canUpgrade);
  const lvMet = level >= quote.requiredLevel, stMet = own.star >= quote.requiredStar;
  const forecastCards = `<div class="gear-forecast-grid">
    <div class="gear-fc-card">
      <div class="gear-fc-head"><b>强化提升预测</b>${nextGrade ? `<small>下品 +${nextGrade.level} ${esc(grades[nextGrade.quality]?.name || nextGrade.quality)}</small>` : `<small>终阶品质</small>`}</div>
      ${levelCost ? `<div class="gear-fc-row"><span>单次 +1 级</span><strong>${stat} +${current}${unit} → +${nextLvVal}${unit} <em>+${lv1Delta}${unit}</em></strong></div>
        ${pvLv1 ? `<div class="gear-fc-row"><span>预计战力</span><strong>${pvLv1.beforePower.toLocaleString()} → ${pvLv1.afterPower.toLocaleString()} <em>+${pvLv1.powerDelta.toLocaleString()}</em></strong></div>` : ""}
        ${pvAuto ? `<div class="gear-fc-row is-auto"><span>一键 +${quote.autoLevels} 级</span><strong>${stat} +${autoDelta}${unit} · 战力 <em>+${pvAuto.powerDelta.toLocaleString()}</em></strong></div>` : ""}` : `<p class="gear-fc-max">强化等级已达当前上限</p>`}
    </div>
    <div class="gear-fc-card is-star" data-feature="gearStar">
      <div class="gear-fc-head"><b>升星突破预测</b><small>${starCost ? `${star}星 → ${star+1}星` : "已满星"}</small></div>
      ${starCost ? `<div class="gear-fc-row"><span>突破属性</span><strong>${stat} +${current}${unit} → +${nextStarVal}${unit} <em>+${starDelta}${unit}</em></strong></div>
        ${pvStar ? `<div class="gear-fc-row"><span>预计战力</span><strong>${pvStar.beforePower.toLocaleString()} → ${pvStar.afterPower.toLocaleString()} <em>+${pvStar.powerDelta.toLocaleString()}</em></strong></div>` : ""}
        <div class="gear-fc-reqs"><span class="${lvMet ? "is-met" : "is-miss"}">${lvMet ? "✓" : "•"} 强化 +${level}/${quote.requiredLevel}</span><span class="${stMet ? "is-met" : "is-miss"}">${stMet ? "✓" : "•"} 角色 ${own.star}/${quote.requiredStar}星</span></div>` : `<p class="gear-fc-max">装备星级已达终阶</p>`}
    </div>
  </div>`;

  const weaponExtra = slot.id === "weapon" && window.HarborAccess?.feature("weaponAwake")!==false ? `<div class="at-weapon-extra">${atelierBoundWeapon(girl.id, own)}${typeof reformUI === "function" && reformUI() && window.HarborAccess?.feature("rune")!==false ? (own.weapon_rune ? runeReformPanel(girl.id, own) : `<details class="ws-paper rune-reform-drawer"><summary>铭纹研修与刻制 · 尚未铭刻</summary>${runeReformPanel(girl.id, own)}</details>`) : ""}</div>` : "";

  return `<div class="at-equip-layout is-clean-equip">
    <section class="at-blueprint" data-no-item-tooltip><div class="at-blueprint-title"><small>星霜工坊</small><h4>五部位装配图</h4></div>${atelierRack(girl.id,slot.id)}<div class="at-plate-caption"><span>点击部位切换培养</span></div><button type="button" class="ws-command" data-gear-action="gear_auto_all" ${canAutoAll && atelierGearPending?.epoch !== view.epoch ? "" : "disabled"} onclick="actAtelierGear('gear_auto_all')"><b>一键强化全部装备</b><small>轮流强化当前伙伴的五个部位</small></button></section>
    <section class="at-gear-info" data-no-item-tooltip>
      <div class="at-object-title">${atelierGearArt(quote)}<div><small class="at-label">${esc(slot.name)} · ${grade ? esc(grade.name) : "专属装备"}</small><h4>${title}</h4><p>环光 ${quote.grade.glow} · ${star === rules.star_costs.length ? `${star}星终阶` : star > 12 ? `超限 ${star} 星` : star === 12 ? "十二星冠" : "角色绑定"}</p></div></div>
      <dl class="at-readout"><div><dt>强化等级</dt><dd>+${level} / ${Math.min(rules.level_costs.length,SAVE.captain?.level || 150)}</dd></div><div data-feature="gearStar"><dt>装备星级</dt><dd>${star} / ${rules.star_costs.length} 星</dd></div><div><dt>当前${stat}</dt><dd>+${current}${unit}</dd></div></dl>
      ${forecastCards}
      <div class="at-gear-actions">${controls.map(([action,cls,label,cost,ready]) => `<button type="button" class="ws-command ${cls}" data-gear-action="${action}" ${ready && atelierGearPending?.epoch !== view.epoch ? "" : "disabled"} onclick="actAtelierGear('${action}')"><b>${esc(label)}</b><small>${esc(cost)}</small></button>`).join("")}</div>
    </section>
    <aside class="at-owner at-sets-strip">${atelierGearSets(own)}</aside>
    ${weaponExtra}
  </div>`;
}

function atelierItemDetails(id) {
  if(typeof gemIdentity === "function" && gemIdentity(id))return gemItemDetails(id);
  const chip = typeof chipIdentity === 'function' && chipIdentity(id);
  if (chip) {
    const detail = chipSecondaryText(chip);
    return `<dl class="at-item-notes"><dt>芯片</dt><dd>${esc(chipName(chip))} · Lv.${chip.level} / ${chip.rank}阶</dd><dt>效果</dt><dd>${esc(chipText(chipFlat(chip)))}<br>${esc(detail)}</dd></dl>`;
  }
  const identity = artifactIdentity(id), item = atelierItem(identity?.base || id);
  if (!item) return "";
  const refine = item.category === "gem" || item.category === "chip" ? refinementItem(item.category === "gem" ? "gems" : "chips",id) : null;
  if (refine?.quality) {
    const grade = Store.profile.artifact_grades.qualities[refine.grade];
    const baseEffect = identity.base === "wind" ? item.effect.split("。").slice(1).join("。") : item.effect;
    return `<dl class="at-item-notes"><dt>品质</dt><dd data-artifact-quality="${grade.id}">${esc(grade.name)} · Lv.${refine.level} / ${refine.rank}阶</dd><dt>用途</dt><dd>${esc(item.use)}</dd><dt>效果</dt><dd>${esc(baseEffect)} 固有${WORKSHOP_STATS[refine.spec.stat]} +${refine.baseValue}，当前 +${refine.value}${refine.extraHp ? `，另加生命 ${refine.extraHp}` : ""}。</dd><dt>词条</dt><dd>${workshopGradeEffects(refine)}</dd><dt>来源</dt><dd>${esc(item.source)} 召唤品质概率 ${grade.weight/100}%。</dd></dl>`;
  }
  const upgrade = refine ? `<dt>精炼</dt><dd>${WORKSHOP_STATS[refine.spec.stat]}基础 +${refine.spec.base}，每级 +${refine.spec.step}；${refine.spec.effects.map(effect => `+${effect.level} ${esc(effect.name)}`).join("、")}。</dd>` : "";
  const voyage = Store.profile?.voyage;
  const supply = voyage?.resources?.map(key => voyage.stages[key]).find(point => point?.prize?.some(prize => prize.item === id));
  const sail = supply && /^[a-z0-9_]+$/.test(supply.id) ? `<dt>定向获取</dt><dd><button type="button" class="harbor-link" onclick="closeModal(); openVoyage('resources','${supply.id}')">${esc(supply.name)} ›</button></dd>` : "";
  return `<dl class="at-item-notes"><dt>用途</dt><dd>${esc(item.use)}</dd><dt>效果</dt><dd>${esc(item.effect)}</dd>${upgrade}<dt>来源</dt><dd>${esc(item.source)}</dd>${sail}</dl>`;
}

function atelierMaterialShelf(group) {
  const entries = Object.entries(Store.profile.items.items).filter(([id,item]) => {
    if (group === "workshop") return item.category === "forge" || item.category === "experience" || id === "training_manual";
    if (group === "stars") return item.category === "legacy" || item.category === "growth" && id !== "training_manual";
    return item.category === ({tickets:"ticket",sigils:"sigil"})[group];
  });
  const cost = cultivationRules()?.shards?.legacy_dust_per_ore;
  return `<div class="at-shelf">${entries.map(([id,item]) => `<article data-bag-material="${id}"><div class="at-object-title">${atelierIcon(id)}<div><small class="at-label">${esc(Store.profile.items.categories[item.category].name)}</small><h4>${esc(item.name)}</h4><strong>持有 ${SAVE.mats[id] || 0}</strong></div></div>${atelierItemDetails(id)}${item.category === "legacy" && cost ? `<button type="button" class="ws-command" data-dust-exchange="${id}" onclick="exchangeLegacyDust('${id}')" ${(SAVE.mats[id] || 0) >= cost ? "" : "disabled"}>${cost} 旧尘换 1 星锻矿</button>` : ""}</article>`).join("")}</div>`;
}

function atelierEmptySocket(tab, state) {
  const art = state === "is-closed" ? 'lock' : tab === "chips" ? 'chip' : tab === "gems" ? 'gem' : 'sparkle';
  return `<span class="at-socket-mark ui-art" data-art="${art}" aria-hidden="true"></span>`;
}

function atelierGrowthDossier(id, goal) {
  const girl = GIRLS_BY_ID.get(id), own = SAVE.girls[id], rules = Store.profile.equipment;
  const stats = finalStats(id), milestones = typeof starMilestones === 'function' ? starMilestones(id) : [];
  const next = milestones.find(tier => !tier.active), bonds = typeof collectionBonds === 'function' ? collectionBonds(id) : [];
  const tabs = workshopTabKeys(), rank = Math.min(3,(own.awakening || 0)+1);
  const power = SAVE.card_power?.[id]?.total ?? (typeof powerOf === 'function' ? powerOf(id) : null);
  const links = [['upgrade','升级','voyage/bolt'],['overview','升星','voyage/star'],['skills','技能','handbook/starlight'],['weapon','装备','handbook/def']];
  const short = links.filter(([key])=>tabs.includes(key));
  const target = {talent:'角色觉醒',trial:'专属试炼',training:'经验训练',cultivation:'升星',contracts:'契约日历',wish:'定向许愿',dual:'双队试炼',card_source:'获取途径',awakening:'技能觉醒'}[goal.action] || '前往主线';
  const action = goal.action === 'cultivation' ? `openWorkshop('${id}','overview')` : 'followGrowthGoal()';
  const progress = goal.action==='training' ? [own.level,30+rank*10] : goal.action==='talent' ? [own.shards || 0,shardReserve(girl,own)] : goal.action==='contracts' ? [SAVE.progression.marks,Store.profile.progression.rules.awakening_costs[rank-1]] : goal.action==='trial' ? [SAVE.progression.trial_wins[id] || 0,rank] : [own.star,growthStarMax()];
  return `<article class="book-profile" data-growth-dossier="${id}" id="growth-cultivation">
    <img class="book-hero" src="${esc(girl.battleImg || girl.img)}" alt="${esc(girl.name)}">
    <div class="book-identity at-profile-head" ${typeof trainingFrame==='function'?trainingFrame(own):''}><label><strong class="book-rarity">${esc(girl.rarity)}</strong>${esc(girl.name)} <span>▶</span><select aria-label="切换角色" id="growth-hero" onchange="selectGrowthGirl(this.value)">${growthHeroOptions(id,true)}</select></label>
      <div>Lv.${own.level}　战力 ${power?.toLocaleString() ?? '—'} ${atelierCrest(own.star)} ${typeof trainingGradeTag==='function'?trainingGradeTag(own):''}</div></div>
    <section class="book-sheet sea-paper">
      <dl>${Object.entries({hp:'生命',atk:'攻击',def:'防御',spd:'速度'}).map(([stat,name])=>`<div><dt><img src="assets/ui/module-replica/handbook/${stat}.webp" alt="">${name}</dt><dd>${stats[stat].toLocaleString()}</dd></div>`).join('')}</dl>
      <section class="book-goal"><div><b>✦ 下一步　${esc(goal.title.replace(girl.name+' · ',''))}</b><p>${esc(goal.note)}</p><progress value="${progress[0]}" max="${progress[1]||1}" aria-label="${target}进度"></progress></div><button class="sea-btn blue" onclick="${action}">${target} ›</button></section>
      <div data-feature="weapon" class="book-equipment"><b>✦ 装备</b>${rules.slots.map(slot=>{
        const quote=atelierGearQuote(id,slot.id);
        return `<button type="button" data-growth-gear="${slot.id}" title="${esc(quote.name)}" aria-label="培养${esc(quote.name)}" onclick="openGrowthGear('${id}','${slot.id}')">${atelierGearArt(quote)}<small>Lv.${quote.level}<span data-feature="gearStar"> · ${quote.star}★</span></small></button>`;
      }).join('')}</div>
      <nav aria-label="快速培养">${short.map(([key,label,icon])=>`<button data-open-workshop="${key}" onclick="openWorkshop('${id}','${key}')"><img src="assets/ui/module-replica/${icon}.webp" alt="">${label}</button>`).join('')}</nav>
    </section>
    <details class="book-index"><summary>全部培养 ▴</summary><section class="sea-paper"><p>${next?`下一档 ${next.star} 星 · ${esc(next.name)}`:`${own.star}/${growthStarMax()} 星`}<span data-feature="bonds">　收藏羁绊 ${bonds.filter(b=>b.percent).length}/${bonds.length}</span></p>${tabs.map(key=>`<button data-open-workshop="${key}" onclick="openWorkshop('${id}','${key}')">${esc(workshopTabName(key))}</button>`).join('')}</section></details>
    <footer data-feature="awakening">${typeof diagnosePersonalTrial==='function'?`<button class="sea-btn blue" onclick="diagnosePersonalTrial('${id}',${rank})"><img src="assets/ui/module-replica/port/book.webp" alt="">试炼诊断</button>`:''}<button class="sea-btn" onclick="selectGrowthSection('skills')"><i class="sea-icon si-bolt"></i>前往觉醒</button></footer></article>`;
}
