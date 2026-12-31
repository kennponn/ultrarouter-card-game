/* Reference bag presentation. Inventory and mutations remain owned by Store. */
(() => {
'use strict';
const BAG_TABS = {all:'全部',supplies:'补给',materials:'养成材料',equipment:'装备',shards:'伙伴碎片',evidence:'调查证物'};
const BAG_GROUPS = {
 all:{all:'所有物品'}, supplies:{all:'全部补给',packs:'礼包与自选',tickets:'召唤与入场券',currency:'商店货币'},
 materials:{all:'全部材料',character:'角色养成',gear:'装备强化',gems:'宝石养成',chips:'芯片养成',sigils:'灵印打造',carry:'藏具养成',curios:'奇物养成',recycle:'回收兑换',other:'其他材料'},
 equipment:{all:'全部装备',gems:'宝石',chips:'芯片',sigils:'灵印',carry:'随身藏具',curios:'奇物'},
 shards:{all:'所有伙伴',SSR:'SSR',SR:'SR',S:'S',R:'R',A:'A',B:'B'}, evidence:{all:'调查证物'}
};
const INVENTORIES={gems:'gem_inventory',chips:'chip_inventory',curios:'curio_inventory',carry:'carry_inventory'};
const BAG_DATA={frames:ITEM_ICON_DATA.frames.filter(id=>Object.hasOwn(ITEM_QUALITY_NAMES,id)),
organization: {
    supplies: {
      packs: ['summon_sr_choice', 'stamina_pack_30', 'stamina_pack_60', 'stamina_pack_120', 'gold_pouch', 'gear_material_box', 'breakthrough_pack_90'],
      tickets: ['arena_challenge_ticket', 'limited_ticket', 'gem_ticket', 'chip_ticket', 'curio_ticket'],
      currency: ['bounty_coin', 'constellation_badge', 'trial_coin', 'adventure_coin', 'arena_coin', 'dungeon_coin', 'expedition_coin'],
    },
    materials: {
      character: ['iv_solvent', 'route_badge', 'training_manual', 'field_notes', 'expedition_atlas', 'astral_treatise', 'skill_credit', 'effort_stone', 'effort_advanced', 'potential_xp_1', 'potential_xp_2', 'training_ink', 'break_seal', 'mat_r', 'mat_sr', 'mat_ssr', 'card_stone_b', 'card_stone_a', 'card_stone_r', 'card_stone_s', 'card_stone_sr', 'card_stone_ssr', 'break_blue_crystal', 'break_blue_leaf', 'break_blue_core', 'break_blue_sigil', 'break_purple_crystal', 'break_purple_leaf', 'break_purple_core', 'break_purple_sigil', 'break_gold_crystal', 'break_gold_leaf', 'break_gold_core', 'break_gold_sigil', 'break_orange_crystal', 'break_orange_leaf', 'break_orange_core', 'break_orange_sigil', 'break_red_crystal', 'break_red_leaf', 'break_red_core', 'break_red_sigil'],
      gear: ['forge_ore', 'weapon_core', 'gear_plate', 'gear_thread', 'gear_rivet', 'stellar_core', 'awakening_alloy', 'awakening_prism', 'rune_ink', 'rune_matrix', 'rune_edge', 'rune_ward', 'rune_tempo'],
      gems: ['gem_xp_1', 'gem_xp_2', 'gem_xp_3', 'gem_xp_bank', 'gem_ticket_fragment', 'gem_dust', 'gem_shard', 'gem_stellar_core'],
      chips: ['chip_xp_1', 'chip_xp_2', 'chip_xp_3', 'chip_xp_bank', 'chip_ticket_fragment', 'chip_dust', 'chip_shard', 'chip_core_stellar', 'chip_core_galaxy', 'chip_core_apocalypse', 'chip_core_chaos', 'chip_core_origin'],
      sigils: ['sigil_dust', 'essence_ember', 'essence_tide', 'essence_grove', 'essence_astral', 'essence_umbra', 'essence_chrono'],
      carry: ['carry_stone_green', 'carry_stone_blue', 'carry_stone_purple'],
      curios: ['curio_stub', 'curio_xp_1', 'curio_xp_2', 'curio_xp_3', 'curio_xp_bank'],
      recycle: ['shard_dust', 'shard_dust_r', 'shard_dust_sr', 'shard_dust_ssr'],
    },
  }
};
const QUALITY_PALETTE = {
  white:      { accent: "#8ea3b8", ink: "#54677a", bg: "#eef3f7" },
  green:      { accent: "#2ebf82", ink: "#1b8054", bg: "#e6f8ef" },
  blue:       { accent: "#3b92ff", ink: "#1f66c4", bg: "#e8f3ff" },
  purple:     { accent: "#9f64eb", ink: "#6e38b8", bg: "#f3ebff" },
  gold:       { accent: "#e5a62c", ink: "#9e630c", bg: "#fff5dc" },
  orange:     { accent: "#f28130", ink: "#b84e10", bg: "#fff0e2" },
  red:        { accent: "#eb506d", ink: "#b82846", bg: "#ffeaee" },
  azure:      { accent: "#26bed4", ink: "#137a8c", bg: "#e5f8fb" },
  violet:     { accent: "#876ef0", ink: "#5941b8", bg: "#efecff" },
  stellar:    { accent: "#6e84f2", ink: "#4154b3", bg: "#ecefff" },
  galaxy:     { accent: "#2fb1d4", ink: "#157794", bg: "#e6f7fc" },
  apocalypse: { accent: "#e356ab", ink: "#a82a76", bg: "#ffebf7" },
  chaos:      { accent: "#8c64f5", ink: "#5c39bd", bg: "#f0ebff" },
  origin:     { accent: "#ebb031", ink: "#9e660c", bg: "#fff6df" },
};
const RARITY_BADGE_COLORS = {
  SSR: { bg: "linear-gradient(135deg,#f7c95c,#e08b22)", text: "#ffffff" },
  SR:  { bg: "linear-gradient(135deg,#a972f5,#7344d4)", text: "#ffffff" },
  R:   { bg: "linear-gradient(135deg,#4da2ff,#296cd4)", text: "#ffffff" },
  S:   { bg: "linear-gradient(135deg,#38c488,#1f8f61)", text: "#ffffff" },
};

function qualityTheme(quality) {
  return QUALITY_PALETTE[quality] || {
    accent: ITEM_QUALITY_COLORS[quality] || "#8ea3b8",
    ink: "#54677a",
    bg: "#eef3f7",
  };
}

const BAG_TAB_TITLES = {all:"行囊总览",supplies:"旅途补给",materials:"养成素材",equipment:"珍藏装备",shards:"伙伴碎片",evidence:"调查证物"};
let view, packPending = null, dustPending = null, detailOpener = null;
function ensureSession() {
 if (view?.epoch === Store.sessionEpoch) return;
 view={epoch:Store.sessionEpoch,tab:'all',group:'all',query:'',quality:'all',sort:'recommended',onlyUsable:false,selected:'summon_sr_choice',rememberedGroups:{}};
}
function ensureHeader() {
 const page=document.getElementById('page-bag');
 if(page.querySelector('.bag-header'))return;
 page.querySelector(':scope > .harbor-heading')?.remove();
 page.insertAdjacentHTML('afterbegin',`<div class="bag-scene-bg" aria-hidden="true"><div class="bag-scene-art"></div><div class="bag-scene-glow"></div><div class="bag-scene-stars"></div></div><header class="bag-header"><div class="bag-brand"><button type="button" class="brand-mark" onclick="navigateBackFromSubpage()" aria-label="返回"><img src="assets/ui/module-replica/voyage/back.webp" alt=""></button><div class="brand-copy"><h1>物资背包</h1></div></div><div id="bag-wallet" class="bag-wallet" aria-label="当前资源"></div></header>`);
}
function tabArtIcon(key) {
  return `<img class="tab-art-icon" src="assets/ui/bag/tab-${esc(key)}.webp" alt="" width="34" height="34" draggable="false">`;
}
function renderStructuredDetail(entry) {
  const raw = (entry.detail || "暂无额外说明").replaceAll("服务端记录的实际投入", "记录的实际投入");
  const lines = raw.split("\n").map(s => s.trim()).filter(Boolean);

  if (entry.category === "shards" && entry.girl) {
    const own = SAVE.girls[entry.girl.id];
    const maxed = own?.star >= cultivationRules()?.role_awakening?.unlock_star;
    const awakening = maxed && window.HarborAccess?.feature("talent") !== false;
    const req = maxed && !awakening ? 0 : shardReserve(entry.girl, own);
    let goal = "合成进度";
    if (awakening) goal = req ? "角色觉醒 · 下次消耗" : "角色觉醒已满级";
    else if (own?.star) goal = req ? `升至 ${own.star + 1} 星` : "已满星";
    const pct = req ? Math.min(100, Math.floor(entry.count * 100 / req)) : 100;
    const badge = RARITY_BADGE_COLORS[entry.girl.rarity] || RARITY_BADGE_COLORS.SR;
    return `<div class="detail-structured">
      <div class="shard-progress-card">
        <div class="shard-progress-head">
          <span class="rarity-chip" style="background:${badge.bg};color:${badge.text}">${esc(entry.girl.rarity)} 伙伴</span>
          <span class="shard-state">${own?.star ? `★${own.star} 已结缘` : (entry.count >= req ? "✦ 可合成整卡" : `还差 ${req - entry.count} 枚解锁`)}</span>
        </div>
        <div class="progress-track"><span class="progress-fill" style="width:${pct}%"></span></div>
        <div class="shard-progress-foot"><span>${goal}</span><b>${formatCount(entry.count)}${req ? ` / ${req}` : " 枚"}</b></div>
      </div>
      <section class="detail-card"><h3>道具说明</h3><p>${esc(lines[0] || "")}</p></section>
    </div>`;
  }

  // 2. 灵印：展示流派被动与词条
  if (entry.sigil) {
    const family = SIGIL_FAMILIES[entry.sigil.family];
    return `<div class="detail-structured">
      <section class="detail-card sigil-passive-card" style="--sigil:${family?.color || "#9f64eb"}">
        <h3>流派被动 · ${esc(family?.name || "")}</h3>
        <p>${esc(family?.effect || lines[0] || "")}</p>
      </section>
      <section class="detail-card">
        <h3>随机词条</h3>
        <div class="detail-affixes">${Object.entries(entry.sigil.affixes).map(([key, n]) => `<span>${esc(SIGIL_STATS[key].name)}<b>+${n}${esc(SIGIL_STATS[key].unit)}</b></span>`).join("")}</div>
      </section>
      ${family?.from ? `<section class="detail-card detail-source"><h3>精华来源</h3><p>${esc(family.from)}（${esc(family.mat)}）</p></section>` : ""}
    </div>`;
  }

  const descriptions = [...new Set(lines)].map(line => {
    const stats = /^(基础属性|副属性)：(.+)$/.exec(line);
    if (!stats) return `<p>${esc(line)}</p>`;
    const values = stats[2].split(" · ").map(value => `<span class="stat-pill">${esc(value)}</span>`).join("");
    return `<section class="detail-card"><h3>${stats[1]}</h3><div class="stat-pill-grid">${values}</div></section>`;
  });
  return `<div class="detail-description">${descriptions.join("")}</div>`;
}
function jumpToStaminaPacks() {
  const packId = availableStaminaPack();
  if (!packId) return toast("当前没有可用的体力礼包");
  view.query = "";
  view.quality = "all";
  view.onlyUsable = false;
  view.tab = "supplies";
  view.group = "packs";
  view.selected = packId;
  renderReferenceBag();
  if (window.matchMedia("(max-width: 900px)").matches) selectItem(packId);
  else document.querySelector(`[data-bag-item="${packId}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
function bagEntries() {
 const entries=[];
 const add=(id,count,category,group,extra={})=>{if(Number.isSafeInteger(count)&&count>0) entries.push({...itemInfo(id),id,count,category,group,...extra});};
 for(const [id,count] of Object.entries(SAVE.mats||{})) {
  let category='materials',group='other';
  for(const [tab,groups] of Object.entries(BAG_DATA.organization)) {
   const match=Object.entries(groups).find(([,ids])=>ids.includes(id));
   if(match){category=tab;group=match[0];break;}
  }
  if(group==='other') {
   if(Store.profile?.items?.items?.[id]?.choice_chest){category='supplies';group='packs';}
   else if(/^stamina_pack_/.test(id)){category='supplies';group='packs';}
   else if(/_ticket$/.test(id)){category='supplies';group='tickets';}
   else if(/_coin$/.test(id)){category='supplies';group='currency';}
   else if(/^gem_/.test(id))group='gems';else if(/^chip_/.test(id))group='chips';else if(/^curio_/.test(id))group='curios';
  }
  add(id,count,category,group);
 }
 add('permits',SAVE.progression?.permits||0,'supplies','tickets');
 add('marks',SAVE.progression?.marks||0,'materials','character');
 add('multi',SAVE.multi||0,'supplies','packs');
 for(const [group,key] of Object.entries(INVENTORIES)) for(const [id,count] of Object.entries(SAVE[key]||{})) add(id,count,'equipment',group);
 for(const sigil of ownedSigils()) {
  const iconId='sigil_'+sigil.family,quality=({1:'white',2:'blue',3:'purple'})[sigil.quality];
  add(iconId,1,'equipment','sigils',{...itemInfo(iconId,{name:sigilName(sigil),quality}),id:sigil.id,iconId,sigil});
 }
 for(const girl of GIRLS) add('shard:'+girl.id,SAVE.girls?.[girl.id]?.shards||0,'shards',girl.rarity,{girl});
 for(const [id,count] of Object.entries(SAVE.casebook?.evidence||{})) add(id,count,'evidence','all');
 const groups={sigils:'sigil',gear:'weapon',recycle:'recovery'};
 return entries.filter(e=>window.HarborAccess?.materialOpen(e.id)!==false && [groups[e.group]||e.group,e.category==='evidence'?'cases':e.category==='shards'?'overview':''].every(key=>window.HarborAccess?.feature(key)!==false));
}
function bagPackLimit(id) {
  if (id === 'breakthrough_pack_90') {
    const contents = Object.entries(Store.profile?.items?.items?.[id]?.pack_contents || {});
    if (!contents.length || contents.some(([,n]) => !Number.isSafeInteger(n) || n < 1)) return 0;
    const capacity = contents.map(([key,n]) => Math.floor((GAME_RESOURCE_LIMIT - (SAVE.mats[key] || 0)) / n));
    return Math.max(0, Math.min(100, SAVE.mats[id] || 0, ...capacity));
  }
  if (id === 'gear_material_box') return Math.min(100, SAVE.mats[id] || 0);
  const goldValue = Store.profile?.items?.items?.[id]?.gold_value;
  const gain = goldValue || Store.profile?.market?.packs?.[id];
  if (!gain) return 0;
  const balance = goldValue ? SAVE.gold : SAVE.stamina;
  const limit = goldValue ? GAME_GOLD_LIMIT : GAME_RESOURCE_LIMIT;
  return Math.max(0, Math.min(100, SAVE.mats[id] || 0, Math.floor((limit - balance) / gain)));
}

function availableStaminaPack() {
  return ["stamina_pack_120", "stamina_pack_60", "stamina_pack_30"].find(id => bagPackLimit(id) > 0);
}

function isUsableEntry(entry) {
  if (!Store.ready() || entry.count < 1) return false;
  const chest = typeof choiceChestSpec === 'function' && choiceChestSpec(entry.id);
  if (chest?.kind === 'shards') return canReceiveGameResources({[`shard:${chest.girl.id}`]:1});
  if (chest?.kind === 'cards') return chest.choices.some(id => {
    const own = SAVE.girls[id];
    return !own?.star || canReceiveGameResources({[`shard:${id}`]:chest.duplicate_shards || RARITY[GIRLS_BY_ID.get(id).rarity].shardToUnlock});
  });
  if (chest?.kind === 'materials') return chest.choices.some(id => canReceiveGameResources({[id]:1}));
  if (chest?.kind === 'boxes') return chest.choices.some(id => canReceiveGameResources({[id]:1}));
  if (chest) return chest.rules?.enabled !== false;
  if (entry.id === 'summon_sr_choice') return true;
  if (entry.group === 'recycle') return entry.count >= (cultivationRules()?.shards?.legacy_dust_per_ore || Infinity) && canReceiveGameResources({forge_ore:1});
  if (entry.sigil) return !sigilHolder(entry.id) && canReceiveGameResources({sigil_dust:SIGIL_DUST[entry.sigil.quality]}) || (window.HarborAccess?.feature("sigilRefine")!==false && growthBudget().refinement > 0 && SAVE.gold >= GOLD_COSTS.sigilRefine && (SAVE.mats.sigil_dust || 0) >= 10);
  return bagPackLimit(entry.id) > 0;
}
function bagIcon(id,options={}) {
 return itemIcon(id,options).replace(/ tabindex="0"/g,'');
}
function detailActions(entry) {
 const id=esc(entry.id),goldValue=Store.profile?.items?.items?.[entry.id]?.gold_value;
 const breakthrough=entry.id==='breakthrough_pack_90';
 const materialBox=entry.id==='gear_material_box' || breakthrough;
 const pack=materialBox ? 1 : goldValue || Store.profile?.market?.packs?.[entry.id];
 const chest = typeof choiceChestSpec === 'function' && choiceChestSpec(entry.id);
 if(chest) return `<button type="button" class="gbtn gbtn-gold" data-choice-chest-open="${id}" ${isUsableEntry(entry) ? '' : 'disabled'}>${chest.kind==='shards'?'打开碎片箱':'打开自选宝箱'} ${uiIcon('arrow')}</button>`;
 if(entry.id==='summon_sr_choice') return `<button class="gbtn gbtn-primary" onclick="openSummonChoice()">选择伙伴 ${uiIcon('arrow')}</button><p class="action-note">每次消耗 1 个自选箱 · 领取前可以重新选择</p>`;
 if(pack) {
    const max = bagPackLimit(entry.id);
    if (breakthrough && !Store.profile?.items?.items?.[entry.id]?.pack_contents) return '<p class="action-note">请同步礼包资料后再开启</p>';
    if (!max) return `<p class="action-note">${materialBox ? '材料' : goldValue ? '金币' : '体力'}已达持有上限</p>`;
    return `<div class="pack-quantity">
      <div class="pack-qty-head">
        <span>使用数量</span>
        <div class="qty-stepper">
          <button type="button" class="qty-step" data-pack-step="-1" aria-label="减少数量">${uiIcon("minus")}</button>
          <input type="number" data-pack-quantity data-pack-amount="${pack}" data-pack-resource="${materialBox?'materials':goldValue?'gold':'stamina'}" min="1" max="${max}" value="1" aria-label="${materialBox?'材料箱':goldValue?'金币袋':'体力礼包'}使用数量">
          <button type="button" class="qty-step" data-pack-step="1" aria-label="增加数量">${uiIcon("plus")}</button>
        </div>
      </div>
      ${max > 1 ? `<input type="range" class="pack-slider" data-pack-slider min="1" max="${max}" value="1" aria-label="拖动调整使用数量">` : ""}
      <div class="pack-presets">
        <button type="button" data-pack-preset="1">×1</button>
        ${max > 10 ? '<button type="button" data-pack-preset="10">×10</button>' : ''}
        <button type="button" data-pack-preset="${max}">最大${formatCount(max)}</button>
      </div>
    </div>
    <button class="gbtn gbtn-primary" data-bag-use-pack="${id}" ${packPending?.epoch===Store.sessionEpoch?'disabled':''}><span>${materialBox?'开箱领取':goldValue?'开袋领取':'使用礼包'} · <b data-pack-gain>${formatCount(pack)}</b> ${breakthrough?'套突破材料':materialBox?'份随机强化材料':goldValue?'金币':'体力'}</span></button>
    ${breakthrough ? `<div class="detail-card"><h3>每个礼包包含</h3>${itemRewards(Store.profile.items.items[entry.id].pack_contents)}</div>` :
      materialBox ? '<p class="action-note">每箱独立随机获得星锻矿、星钢板或灵纹丝 1 份，概率各为 1/3。</p>' : `<p class="action-note">当前${goldValue?'金币':'体力'} ${formatCount(goldValue?SAVE.gold:SAVE.stamina)} → 使用后 <b data-pack-after>${formatCount((goldValue?SAVE.gold:SAVE.stamina)+pack)}</b>${goldValue?'':'（可超过恢复上限）'}</p>`}`;
 }
 if(entry.group==='recycle') {
  const cost=cultivationRules()?.shards?.legacy_dust_per_ore,max=cost?Math.floor(entry.count/cost):0,busy=dustPending?.epoch===Store.sessionEpoch;
  return `<div class="dust-recipe">${bagIcon(entry.id)}<b>${cost||'—'}</b> » ${bagIcon('forge_ore')}<b>1</b></div><button class="gbtn gbtn-primary" data-bag-dust="${id}" data-dust-count="1" ${max&&!busy?'':'disabled'}>兑换 1 枚星锻矿 ${uiIcon('arrow')}</button>${max>=2?`<button class="gbtn" data-bag-dust="${id}" data-dust-count="${max}" ${busy?'disabled':''}>全部兑换 · ${formatCount(max)}</button>`:''}<p class="action-note">${cost||'—'} 共鸣尘兑换 1 星锻矿</p>`;
 }
 if(entry.sigil) {
  const holder=sigilHolder(entry.id),ready=growthBudget().refinement>0&&SAVE.gold>=GOLD_COSTS.sigilRefine&&(SAVE.mats.sigil_dust||0)>=10;
  return `<button class="gbtn gbtn-primary" data-feature="sigilRefine" onclick="openSigilRefine('${id}')" ${ready?'':'disabled'}>定向一条属性 ${uiIcon('arrow')}</button><p data-feature="sigilRefine" class="action-note">剩余 ${growthBudget().refinement} 次 · ${formatCurrency(GOLD_COSTS.sigilRefine)}金币 + 10 粉尘</p>${holder?`<p class="equipped-note">${esc(GIRLS_BY_ID.get(holder)?.name||holder)}已装备</p>`:`<button class="gbtn" onclick="confirmSigilSalvage('${id}')">分解 · 获得 ${SIGIL_DUST[entry.sigil.quality]} 粉尘</button>`}`;
 }
 if(entry.category==='equipment') return `<button type="button" class="gbtn gbtn-primary" data-bag-cultivate="${id}">前往装备与培养 ${uiIcon('arrow')}</button>${['gems','chips','curios'].includes(entry.group)?`<button type="button" class="gbtn" data-bag-draw="${entry.group}">前往召唤</button>`:''}`;
 if(entry.category==='shards') {
   const own = SAVE.girls[entry.girl.id];
   if (window.HarborAccess?.feature("talent")!==false && own?.star >= cultivationRules()?.role_awakening?.unlock_star && typeof openWorkshop === 'function') {
     return `<button class="gbtn gbtn-primary" onclick="closeModal();openWorkshop('${esc(entry.girl.id)}','talent')">查看角色觉醒 ${uiIcon('arrow')}</button>`;
   }
   return `<button class="gbtn gbtn-primary" onclick="closeModal();openGirl('${esc(entry.girl.id)}')">查看伙伴 ${uiIcon('arrow')}</button><p class="action-note">${own?.star?`伙伴已拥有 · 当前 ${own.star} 星`:`解锁伙伴需要 ${shardReserve(entry.girl, own)} 枚碎片`}</p>`;
 }
 if(entry.category==='evidence') return `<button class="gbtn" onclick="closeModal();nav('page-cases')">前往调查事件 ${uiIcon('arrow')}</button>`;
 const pool=({gem_ticket:'gems',chip_ticket:'chips',curio_ticket:'curios',permits:'heroes'})[entry.id];
 if(pool)return `<button type="button" class="gbtn gbtn-primary" data-bag-draw="${pool}">前往召唤 ${uiIcon('arrow')}</button>`;
 return `<p class="action-note">${entry.category==='supplies'?'在对应商店或玩法中使用':'在对应的培养界面消耗'}</p><button type="button" class="gbtn" data-bag-sources="${id}">查看获取途径 ${uiIcon('arrow')}</button>`;
}
function uiIcon(name) {
  const glyphs = {search:'⚲',arrow:'›',close:'×',sparkle:'✧',plus:'+',minus:'−',materials:'✧'};
  return `<i class="ui-icon icon-${name}" aria-hidden="true">${glyphs[name] || '✦'}</i>`;
}

function formatCount(value) { return Number(value).toLocaleString('zh-CN'); }

function filteredBagEntries(entries = bagEntries()) {
  const { tab, group, query, quality, onlyUsable, sort } = view;
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const filtered = entries.filter(entry => (tab === 'all' || entry.category === tab)
    && (group === 'all' || entry.group === group)
    && (quality === 'all' || entry.quality === quality)
    && (!onlyUsable || isUsableEntry(entry))
    && words.every(word => entry.name.toLocaleLowerCase().includes(word)));
  const grade = entry => Math.max(0, BAG_DATA.frames.indexOf(entry.quality));
  return filtered.sort((a, b) => {
    if (sort === 'quantity') return b.count - a.count || a.name.localeCompare(b.name, 'zh-CN');
    if (sort === 'name') return a.name.localeCompare(b.name, 'zh-CN');
    if (sort === 'quality') return grade(b) - grade(a) || a.name.localeCompare(b.name, 'zh-CN');
    return Number(isUsableEntry(b)) - Number(isUsableEntry(a)) || grade(b) - grade(a);
  });
}

function tileName(entry) {
  return entry.name.replace(/^(鎏金|绛紫|苍蓝|青纹|微光)·/, '').replace(/\s*Lv\.\d+\s*\/\s*\d+阶$/, '');
}

function itemTile(entry) {
  const qt = qualityTheme(entry.quality);
  const usable = isUsableEntry(entry);
  return `<button type="button" class="inventory-tile${entry.category === "shards" ? " portrait-tile" : ""}${usable ? " is-usable" : ""}" data-bag-item="${esc(entry.id)}" data-item-quality="${entry.quality}" aria-pressed="${entry.id === view.selected}" aria-label="${esc(entry.name)}，持有 ${entry.count}" style="--quality:${qt.accent};--quality-ink:${qt.ink};--quality-bg:${qt.bg}">
    <span class="tile-art">${bagIcon(entry.iconId || entry.id, { name: entry.name, quality: entry.quality })}${usable ? '<span class="tile-use-dot" title="可使用" aria-hidden="true"></span>' : ""}<span class="tile-count">×${formatCount(entry.count)}</span></span>
    <span class="tile-name">${esc(tileName(entry))}</span>${entry.sigil && sigilHolder(entry.id) ? '<span class="tile-equipped">已装备</span>' : ""}
  </button>`;
}

function detailMarkup(entry) {
  if (!entry) return `<div class="detail-empty">${uiIcon("materials")}<h2>行囊暂空</h2><p>切换分类，或清除筛选条件即可查看珍藏。</p></div>`;
  const qt = qualityTheme(entry.quality);
  const rank = Math.max(0, BAG_DATA.frames.indexOf(entry.quality));
  const starCount = Math.min(5, Math.max(1, rank + 1));
  return `<div class="detail-content bag-reference-detail" data-category="${entry.category}" style="--quality:${qt.accent};--quality-ink:${qt.ink};--quality-bg:${qt.bg}">
    <div class="detail-hero-card">
      <div class="detail-top-row">
        <p class="detail-breadcrumb">${BAG_TABS[entry.category]}<span>›</span>${BAG_GROUPS[entry.category][entry.group] || "其他材料"}</p>
        <span class="detail-grade-pill">${"★".repeat(starCount)} ${esc(ITEM_QUALITY_NAMES[entry.quality] || entry.quality)}</span>
      </div>
      <div class="detail-hero">
        <div class="detail-orbit" aria-hidden="true"></div>
        ${bagIcon(entry.iconId || entry.id, { name: entry.name, quality: entry.quality })}
      </div>
      <h2>${esc(entry.name)}</h2>
      <div class="detail-stock"><span>当前持有</span><b>${formatCount(entry.count)}<small>${entry.category === "shards" ? "枚" : "件"}</small></b></div>
    </div>
    ${renderStructuredDetail(entry)}
    <div class="detail-actions">${detailActions(entry)}</div>
  </div>`;
}

function inventoryMarkup(entries) {
  if (!entries.length) {
    if(view.tab==='evidence' && !view.query && view.quality==='all' && !view.onlyUsable) return `<div class="inventory-empty empty-evidence"><h3>暂未获得调查证物</h3><button type="button" data-bag-tab="all">查看全部物品</button></div>`;
    const hasFilter = view.query || view.quality !== "all" || view.onlyUsable;
    return `<div class="inventory-empty">${uiIcon("search")}<h3>没有找到对应物品</h3><p>${hasFilter ? "试试放宽筛选条件，或一键重置筛选。" : "旅途中收集的珍宝与补给，都会妥善收在这里。"}</p>${hasFilter ? '<button class="gbtn gbtn-primary gbtn-sm" data-clear-filters>重置全部筛选</button>' : ""}</div>`;
  }
  if (view.tab === "all" && view.sort === "recommended" && !view.onlyUsable && !view.query && view.quality==="all") {
    return Object.entries(BAG_TABS).filter(([key]) => key !== "all").map(([key, label]) => {
      const section = entries.filter(entry => entry.category === key);
      return section.length ? `<section class="inventory-section"><div class="section-heading"><h3>${tabArtIcon(key)}<span>${label}</span><em>${section.length}</em></h3><button type="button" data-bag-tab="${key}">进入分类 ${uiIcon("arrow")}</button></div><div class="inventory-grid">${section.map(itemTile).join("")}</div></section>` : "";
    }).join("");
  }
  const blanks = view.tab==='evidence' ? '<span class="empty-slot" aria-hidden="true"></span>'.repeat(Math.max(0,24-entries.length)) : '';
  return `<div class="inventory-grid">${entries.map(itemTile).join("")}${blanks}</div>`;
}

function updateBagContents() {
  hideItemTooltip();
  const allEntries = bagEntries();
  const entries = filteredBagEntries(allEntries);
  if (!entries.some(entry => entry.id === view.selected)) view.selected = entries[0]?.id || null;
  const inventory = document.getElementById('inventory-items');
  inventory.innerHTML = inventoryMarkup(entries);
  inventory.closest('.bag-shell').classList.toggle('illustrated-empty',!!inventory.querySelector('.empty-evidence'));
  inventory.closest('.inventory-scroll').scrollTop=0;
  document.getElementById("item-detail").innerHTML = detailMarkup(entries.find(entry => entry.id === view.selected));
  document.getElementById("bag-result-count").textContent = `${entries.length} 种物品`;
  const usableCount = allEntries.filter(e => (view.tab === "all" || e.category === view.tab) && (view.group === "all" || e.group === view.group) && isUsableEntry(e)).length;
  const usableBtn = document.getElementById("usable-filter");
  usableBtn.setAttribute("aria-pressed", String(view.onlyUsable));
  const badge = usableBtn.querySelector("em");
  if (badge) { badge.textContent = usableCount; badge.hidden = usableCount === 0; }
  document.getElementById("clear-search").hidden = !view.query;
  document.getElementById("active-filters").innerHTML = `${view.query ? `<button type="button" data-remove-filter="query">搜索：${esc(view.query)} ${uiIcon("close")}</button>` : ""}${view.quality !== "all" ? `<button type="button" data-remove-filter="quality">品质：${esc(ITEM_QUALITY_NAMES[view.quality])} ${uiIcon("close")}</button>` : ""}${view.onlyUsable ? `<button type="button" data-remove-filter="usable">仅看可使用 ${uiIcon("close")}</button>` : ""}`;
  window.UI?.enhanceContainer?.(inventory);
  window.UI?.enhanceContainer?.(document.getElementById("item-detail"));
}

function renderReferenceBag() {
  if (!requireGame()) return false;
  ensureSession(); ensureHeader();
  hideItemTooltip();
  const entries = bagEntries(), { tab, group } = view;
  const scrollTop = document.querySelector(".inventory-scroll")?.scrollTop || 0;
  const navScroll = document.querySelector(".category-nav")?.scrollLeft || 0;
  const hasPack = Boolean(availableStaminaPack());

  document.getElementById("bag-wallet").innerHTML = `
    <span class="wallet-resource gold">
      <img class="wallet-art" src="assets/ui/bag/res-gold.webp" alt="" width="28" height="28" draggable="false">
      <span><small>金币</small><b>${formatCount(SAVE.gold)}</b></span>
    </span>
    <span class="wallet-resource energy">
      <img class="wallet-art" src="assets/ui/bag/res-stamina.webp" alt="" width="28" height="28" draggable="false">
      <span><small>体力</small><b>${formatCount(SAVE.stamina)}</b></span>
      <button type="button" class="wallet-plus" data-jump-stamina title="使用体力礼包" aria-label="快捷补充体力" ${hasPack ? "" : "disabled"}>${uiIcon("plus")}</button>
    </span>`;

  const categoryEntries = entries.filter(entry => entry.category === tab);
  const sigilCount = ownedSigils().length, SIGIL_CAPACITY = Store.profile?.run_rules?.sigil_capacity || 160;
  const sigilPct = Math.min(100, Math.round((sigilCount / SIGIL_CAPACITY) * 100));

  document.getElementById("bag-body").innerHTML = `<section class="bag-shell" data-category="${tab}">
    <nav class="category-nav" aria-label="背包分类">
      ${Object.entries(BAG_TABS).map(([key, label]) => {
        const count = key === "all" ? entries.length : entries.filter(entry => entry.category === key).length;
        const hasUsable = entries.some(entry => (key === "all" || entry.category === key) && isUsableEntry(entry));
        return `<button type="button" data-bag-tab="${key}" aria-pressed="${key === tab}">
          <span class="nav-icon-wrap">${tabArtIcon(key)}${hasUsable && key !== "all" ? '<i class="nav-usable-pip" aria-hidden="true"></i>' : ""}</span>
          <span class="nav-label">${label}</span>
          <small class="nav-count">${count}</small>
        </button>`;
      }).join("")}
    </nav>
    <div class="inventory-main">
      <div class="inventory-topbar">
        <div class="inventory-title-group">
          <h2>${BAG_TAB_TITLES[tab]}</h2>
          <span id="bag-result-count" class="result-pill"></span>
        </div>
        <div class="bag-toolbar">
          <label class="bag-search">${uiIcon("search")}<input id="bag-search" type="search" placeholder="搜索道具名称…" aria-label="搜索当前分类的物品" value="${esc(view.query)}" autocomplete="off"><button type="button" id="clear-search" data-remove-filter="query" aria-label="清除搜索" ${view.query ? "" : "hidden"}>${uiIcon("close")}</button></label>
          <label class="select-control"><span>品质</span><select id="bag-quality" aria-label="筛选品质"><option value="all">全部品质</option>${BAG_DATA.frames.map(key => `<option value="${key}" ${view.quality === key ? "selected" : ""}>${esc(ITEM_QUALITY_NAMES[key])}</option>`).join("")}</select></label>
          <label class="select-control"><span>排序</span><select id="bag-sort" aria-label="物品排序">${Object.entries({ recommended: "推荐排序", quality: "品质优先", quantity: "数量优先", name: "名称排序" }).map(([key, name]) => `<option value="${key}" ${view.sort === key ? "selected" : ""}>${name}</option>`).join("")}</select></label>
          <button type="button" class="usable-filter" id="usable-filter" data-toggle-usable aria-pressed="${view.onlyUsable}">${uiIcon("sparkle")}<span>可使用</span><em></em></button>
        </div>
      </div>
      ${Object.keys(BAG_GROUPS[tab]).length > 1 ? `<nav class="group-nav" aria-label="物品用途">${Object.entries(BAG_GROUPS[tab]).map(([key, label]) => `<button type="button" data-bag-group="${key}" aria-pressed="${key === group}">${label}<small>${key === "all" ? categoryEntries.length : categoryEntries.filter(entry => entry.group === key).length}</small></button>`).join("")}</nav>` : ""}
      <div id="active-filters" class="active-filters" aria-label="当前筛选"></div>
      ${tab === "equipment" && (group === "all" || group === "sigils") ? `<div class="craft-shortcut">
        <div class="craft-shortcut-info">
          <img class="craft-art" src="assets/ui/bag/icon-workshop.webp" alt="" width="40" height="40" draggable="false">
          <div>
            <b>星锻灵印工坊</b>
            <small>已收藏 ${sigilCount} / ${SIGIL_CAPACITY} 枚 · 打造史诗双词条灵印</small>
            <span class="craft-cap-bar"><i style="width:${sigilPct}%"></i></span>
          </div>
        </div>
        <button type="button" class="gbtn gbtn-primary gbtn-sm" onclick="BagReference.workshop()">进入工坊 ${uiIcon("arrow")}</button>
      </div>` : ""}
      <div class="inventory-scroll"><div id="inventory-items"></div></div>
      <footer class="inventory-footer">
        <span><i></i>选中道具查看详情与快捷操作 · 方向键可快速浏览</span>
        <span>✦ 旅途所得 · 悉数珍藏</span>
      </footer>
    </div>
    <aside id="item-detail" class="item-detail" aria-label="选中物品详情"></aside>
  </section>`;

  updateBagContents();
  document.querySelector(".inventory-scroll").scrollTop = scrollTop;
  document.querySelector(".category-nav").scrollLeft = navScroll;
  return true;
}

// 所有校验先于扣款，失败时库存不变。
function selectReferenceBag(tab,group) {
 if(!requireGame()) return;
 ensureSession();
 if(Object.hasOwn(INVENTORIES,tab)||tab==='sigils'){group=tab;tab='equipment';}
 else if(tab==='materials'&&group==='tickets'){tab='supplies';group='tickets';}
 else if(tab==='materials'&&group==='workshop')group='all';
 else if(tab==='materials'&&group==='stars')group='character';
 if(!Object.hasOwn(BAG_TABS,tab))return;
 view.rememberedGroups[view.tab]=view.group;
 view.tab=tab;view.group=Object.hasOwn(BAG_GROUPS[tab],group)?group:view.rememberedGroups[tab]||'all';
 workshopBag={epoch:Store.sessionEpoch,tab:tab==='equipment'&&view.group!=='all'?view.group:tab,group:view.group};
 renderReferenceBag();
 document.querySelector('#page-bag .inventory-scroll').scrollTop=0;
 (group?document.querySelector('#page-bag [data-bag-group][aria-pressed="true"]'):document.querySelector(`#page-bag [data-bag-tab="${tab}"]`))?.focus();
}
function selectItem(id) {
 const entry=bagEntries().find(item=>item.id===id);if(!entry)return;
 view.selected=id;
 document.querySelectorAll('#page-bag [data-bag-item]').forEach(tile=>tile.setAttribute('aria-pressed',String(tile.dataset.bagItem===id)));
 const detailEl = document.getElementById('item-detail');
 detailEl.innerHTML=detailMarkup(entry);
 window.UI?.enhanceContainer?.(detailEl);
 if(matchMedia('(max-width:900px)').matches){
  detailOpener={id,epoch:Store.sessionEpoch};
  showModal(`<h3 data-marina="bag-detail">物品详情</h3>${detailMarkup(entry)}`);
  document.querySelector('#modal-box .mb-close')?.focus();
 }
}
function openCultivation(id) {
 const entry=bagEntries().find(item=>item.id===id);if(!entry)return;
 const owner=entry.identity?.bound||SAVE.squad?.find(key=>SAVE.girls[key]?.star)||Object.keys(SAVE.girls||{}).find(key=>SAVE.girls[key]?.star);
 closeModal();
 if(!owner){nav('page-squad');return;}
 openGirl(owner);if(typeof selectWorkshopTab==='function')selectWorkshopTab(entry.group);
 const current=typeof currentWorkshop==='function'?currentWorkshop():null;
 if(current&&entry.group==='curios'){current.curioChoice=id;paintWorkshop();}
}
function updatePackGain(input) {
  const max = Number(input.max) || 1;
  const count = Math.max(0, Number(input.value) || 0);
  const clamped = Math.max(1, Math.min(max, count || 1));
  const box = input.closest(".detail-actions");
  if (!box) return;
  const gain = count * Number(input.dataset.packAmount);
  const gainEl = box.querySelector("[data-pack-gain]");
  if (gainEl) gainEl.textContent = formatCount(gain);
  const afterEl = box.querySelector("[data-pack-after]");
  if (afterEl) afterEl.textContent = formatCount((input.dataset.packResource==='gold' ? SAVE.gold : SAVE.stamina) + gain);
  const slider = box.querySelector("[data-pack-slider]");
  if (slider && document.activeElement !== slider) slider.value = String(clamped);
}
async function usePack(button) {
 const id=button.dataset.bagUsePack,quantity=Number(button.closest('.detail-actions').querySelector('[data-pack-quantity]').value);
 if(!requireGame()||packPending?.epoch===Store.sessionEpoch)return;
 const goldPouch=Store.profile?.items?.items?.[id]?.gold_value>0;
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>bagPackLimit(id))return toast('请输入有效的礼包数量');
 const token={epoch:Store.sessionEpoch,id};packPending=token;button.disabled=true;
 let used=0;
 try {
  const bulkAction = goldPouch ? 'use_gold_pouch' : id==='gear_material_box' ? 'use_gear_material_box' :
    id==='breakthrough_pack_90' ? 'use_breakthrough_pack' : null;
  if(bulkAction) {
   if(await Store.mutate(bulkAction,{item_id:id,count:quantity})) used=quantity;
  } else for(;used<quantity;used++) {
   if(token.epoch!==Store.sessionEpoch||!Store.ready()||document.body.dataset.page!=='page-bag')return;
   const result=await Store.mutate('use_stamina_pack',{item_id:id});
   if(!result)break;
  }
  if(token.epoch!==Store.sessionEpoch||!Store.ready())return;
  renderTopbar();
  if(document.body.dataset.page==='page-bag'){
   renderReferenceBag();
   if(document.querySelector('#modal-box .bag-reference-detail')&&!document.getElementById('modal-mask').classList.contains('hidden')){
    const entry=bagEntries().find(item=>item.id===id);
    if(entry)showModal(`<h3 data-marina="bag-detail">物品详情</h3>${detailMarkup(entry)}`);else closeModal();
   }
  }
  if(used)toast(`已使用 ${used} 份礼包`);
 } catch(error) {
  if(token.epoch===Store.sessionEpoch&&Store.ready())toast(error.message||'礼包使用未完成，请稍后重试');
 } finally {
  if(packPending===token){
   packPending=null;
   if(token.epoch===Store.sessionEpoch)document.querySelectorAll('[data-bag-use-pack]').forEach(node=>node.disabled=false);
  }
 }
}
async function exchangeDust(button) {
 const id=button.dataset.bagDust,count=Number(button.dataset.dustCount),cost=cultivationRules()?.shards?.legacy_dust_per_ore;
 if(dustPending?.epoch===Store.sessionEpoch||!cost||!Number.isSafeInteger(count)||count<1||!BAG_DATA.organization.materials.recycle.includes(id)||count>Math.floor((SAVE.mats[id]||0)/cost))return;
 const token={epoch:Store.sessionEpoch};dustPending=token;
 document.querySelectorAll('[data-bag-dust]').forEach(node=>node.disabled=true);
 let exchanged=0;
 try {
  for(;exchanged<count;exchanged++) {
   if(token.epoch!==Store.sessionEpoch||!Store.ready()||document.body.dataset.page!=='page-bag')return;
   if((SAVE.mats[id]||0)<cost)break;
   if(!await Store.mutate('salvage_dust',{item_id:id}))break;
  }
  if(token.epoch===Store.sessionEpoch&&Store.ready()&&exchanged)toast(`已兑换 ${exchanged} 枚星锻矿`);
 } catch(error) {if(token.epoch===Store.sessionEpoch)toast(error.message||'兑换未完成，请稍后重试');}
 finally {
  if(dustPending===token)dustPending=null;
  if(token.epoch===Store.sessionEpoch&&Store.ready()&&document.body.dataset.page==='page-bag'){
   renderReferenceBag();renderTopbar();
   if(document.querySelector('#modal-mask:not(.hidden) .bag-reference-detail')){
    const entry=bagEntries().find(item=>item.id===id);
    if(entry)showModal(`<h3 data-marina="bag-detail">物品详情</h3>${detailMarkup(entry)}`);else closeModal();
   }
  }
 }
}
document.addEventListener('click',event=>{
 if(document.body.dataset.page!=='page-bag'||!Store.ready())return;
 const target=event.target.closest?.('#page-bag, #modal-box');if(!target)return;
 const tab=event.target.closest('[data-bag-tab]');if(tab)return selectReferenceBag(tab.dataset.bagTab);
 const group=event.target.closest('[data-bag-group]');if(group)return selectReferenceBag(view.tab,group.dataset.bagGroup);
 const tile=event.target.closest('.inventory-tile[data-bag-item]');if(tile)return selectItem(tile.dataset.bagItem);
 if(event.target.closest('[data-toggle-usable]')){view.onlyUsable=!view.onlyUsable;updateBagContents();return;}
 const remove=event.target.closest('[data-remove-filter]');
 if(remove||event.target.closest('[data-clear-filters]')){
  const filter=remove?.dataset.removeFilter;
  if(!filter||filter==='query')view.query='';if(!filter||filter==='quality')view.quality='all';if(!filter||filter==='usable')view.onlyUsable=false;
  document.getElementById('bag-search').value=view.query;document.getElementById('bag-quality').value=view.quality;updateBagContents();document.getElementById('bag-search').focus();return;
 }
 if(event.target.closest('[data-jump-stamina]'))return jumpToStaminaPacks();
 const step=event.target.closest('[data-pack-step]');if(step){const input=step.closest('.pack-quantity').querySelector('[data-pack-quantity]');input.value=String(Math.max(1,Math.min(Number(input.max),(Number(input.value)||1)+Number(step.dataset.packStep))));updatePackGain(input);return;}
 const preset=event.target.closest('[data-pack-preset]');if(preset){const input=preset.closest('.pack-quantity').querySelector('input');input.value=preset.dataset.packPreset;updatePackGain(input);return;}
 const pack=event.target.closest('[data-bag-use-pack]');if(pack)return void usePack(pack);
 const dust=event.target.closest('[data-bag-dust]');if(dust)return void exchangeDust(dust);
 const cultivate=event.target.closest('[data-bag-cultivate]');if(cultivate)return openCultivation(cultivate.dataset.bagCultivate);
 const draw=event.target.closest('[data-bag-draw]');if(draw){closeModal();nav('page-gacha');selectDrawPool(draw.dataset.bagDraw);return;}
 const sources=event.target.closest('[data-bag-sources]');if(sources&&typeof openMaterialSources==='function')openMaterialSources(sources.dataset.bagSources);
});
document.addEventListener('input',event=>{
 if(document.body.dataset.page!=='page-bag'||!view)return;
 if(event.target.id==='bag-search'){view.query=event.target.value;updateBagContents();}
 if(event.target.matches('[data-pack-quantity]'))updatePackGain(event.target);
 if(event.target.matches('[data-pack-slider]')){const input=event.target.closest('.pack-quantity').querySelector('[data-pack-quantity]');input.value=event.target.value;updatePackGain(input);}
});
document.addEventListener('change',event=>{
 if(document.body.dataset.page!=='page-bag'||!view)return;
 if(event.target.id==='bag-quality'){view.quality=event.target.value;updateBagContents();}
 if(event.target.id==='bag-sort'){view.sort=event.target.value;updateBagContents();}
});
document.addEventListener('keydown',event=>{
 if(document.body.dataset.page==='page-bag'&&document.querySelector('#modal-mask:not(.hidden) .bag-reference-detail')){
  if(event.key==='Escape'){event.preventDefault();closeModal();return;}
  if(event.key==='Tab'){
   const nodes=[...document.querySelectorAll('#modal-box button:not(:disabled),#modal-box input:not(:disabled),#modal-box select')].filter(node=>!node.closest('[hidden]'));
   const first=nodes[0],last=nodes.at(-1);
   if(event.shiftKey&&(document.activeElement===first||!document.getElementById('modal-box').contains(document.activeElement))){event.preventDefault();last?.focus();}
   else if(!event.shiftKey&&(document.activeElement===last||!document.getElementById('modal-box').contains(document.activeElement))){event.preventDefault();first?.focus();}
  }
 }
 const tile=event.target.closest?.('#page-bag .inventory-tile');
 if(!tile||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
 const tiles=[...document.querySelectorAll('#page-bag .inventory-tile')],index=tiles.indexOf(tile),columns=getComputedStyle(tile.closest('.inventory-grid')).gridTemplateColumns.split(' ').length;
 const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns};
 const next=event.key==='Home'?0:event.key==='End'?tiles.length-1:Math.max(0,Math.min(tiles.length-1,index+offsets[event.key]));
 event.preventDefault();tiles[next]?.focus();
});
new MutationObserver(()=>{
 if(!detailOpener||!document.getElementById('modal-mask').classList.contains('hidden'))return;
 const opener=detailOpener;detailOpener=null;
 if(opener.epoch===Store.sessionEpoch&&document.body.dataset.page==='page-bag'){
  [...document.querySelectorAll('#page-bag [data-bag-item]')].find(node=>node.dataset.bagItem===opener.id)?.focus({preventScroll:true});
 }
}).observe(document.getElementById('modal-mask'),{attributes:true,attributeFilter:['class']});
window.renderWorkshopBag=renderReferenceBag;
window.selectWorkshopBag=selectReferenceBag;
window.BagReference={entries:bagEntries,select:selectReferenceBag,workshop(){if(requireGame())showModal(`<h3>灵印工坊</h3><div class="bag-reference-workshop">${sigilInventoryMarkup()}</div>`);}};
})();
