/* Presentation only. Item identities, stock and effects remain server-owned. */
const ITEM_QUALITY_COLORS = {white:'#b6c4d1',green:'#46c481',blue:'#509fff',purple:'#b579ed',gold:'#edc35d',orange:'#fa9544',red:'#ef6479',azure:'#51dce5',violet:'#a08aff',stellar:'#e6e5ff',galaxy:'#48c7df',apocalypse:'#ed70ba',chaos:'#9a7bff',origin:'#ffda82'};
// Text colors on the light item tooltip; frame colors remain decorative.
const ITEM_QUALITY_TEXT_COLORS = {white:'#52616e',green:'#286a4b',blue:'#275c9b',purple:'#704399',gold:'#79551d',orange:'#974a14',red:'#a72d45',azure:'#216978',violet:'#614293',stellar:'#545675',galaxy:'#216879',apocalypse:'#8f386c',chaos:'#63429b',origin:'#78541c'};
const ITEM_QUALITY_NAMES = {white:'素白',green:'青绿',blue:'苍蓝',purple:'绛紫',gold:'鎏金',orange:'焰橙',red:'绯红',azure:'湛青',violet:'星紫',stellar:'星辉',galaxy:'银河',apocalypse:'天启',chaos:'混沌',origin:'太初'};
const ITEM_NAME_ALIASES = {'宝石券':'gem_ticket','宝石抽卡券':'gem_ticket','芯片券':'chip_ticket','芯片抽卡券':'chip_ticket','限定券':'limited_ticket','竞技币':'arena_coin','竞技场币':'arena_coin','公会贡献':'guild_coin','副本双倍卡':'multi','训练手册':'training_manual','旧通用共鸣尘':'shard_dust','普通努力值':'effort_stone','高级努力值':'effort_advanced'};

function itemCanonicalID(id) {
  id = String(id || '');
  return ({contract_mark:'marks',guild_coins:'guild_coin'})[id] || id.replace(/^shards:/,'shard:').replace(/^evidence:/,'');
}
function itemGirlById(id) {
  if (!id) return null;
  if (typeof GIRLS_BY_ID !== 'undefined') return GIRLS_BY_ID.get(id) || null;
  if (typeof GIRLS !== 'undefined' && Array.isArray(GIRLS)) {
    if (itemGirlById.src !== GIRLS) {
      itemGirlById.src = GIRLS;
      itemGirlById.map = new Map(GIRLS.map(girl => [girl.id, girl]));
    }
    return itemGirlById.map.get(id) || null;
  }
  return null;
}
function itemIDByName(name) {
  const text = String(name || '').trim();
  if (ITEM_NAME_ALIASES[text]) return ITEM_NAME_ALIASES[text];
  const catalog = {...ITEM_ICON_DATA.items,...Store.profile?.items?.items};
  return Object.keys(catalog).find(id => catalog[id].name === text || catalog[id].name?.replace(/\s/g,'') === text.replace(/\s/g,'')) || '';
}
function itemAttributeDescription(base, secondary, effects = []) {
  return [base && `基础属性：${base}`, secondary && `副属性：${secondary}`, ...effects].filter(Boolean);
}
function itemInfo(rawID, options = {}) {
  const id = itemCanonicalID(rawID), profile = Store.profile || {};
  let identity = null, extra = [], sprite = options.shape, name = options.name;
  if (id.startsWith('g2:') && typeof gemIdentity === 'function') identity = gemIdentity(id);
  else if (id.startsWith('c4:') && typeof chipIdentity === 'function') identity = chipIdentity(id);
  else if (id.startsWith('c2:') && typeof curioIdentity === 'function') identity = curioIdentity(id);
  else if (typeof artifactIdentity === 'function') identity = artifactIdentity(id);
  const base = identity?.base || id;
  const item = {...(typeof MATS !== 'undefined' ? MATS[base] : {}),...ITEM_ICON_DATA.items[base],...profile.items?.items?.[base]};
  let quality = options.quality || identity?.quality || item.quality || 'white';
  let position = options.position || identity?.position || (/_(\d)$/.exec(base)?.[1] && item.icon === 'chip' ? Number(base.at(-1)) : 0);
  const shard = id.startsWith('shard:') ? itemGirlById(id.slice(6)) : null;
  if (shard) {
    name ||= `${shard.name}碎片`; quality = options.quality || ({B:'white',A:'green',R:'blue',S:'green',SR:'purple',SSR:'gold'})[shard.rarity] || 'white';
    extra.push(`用于合成、升星与角色觉醒 · ${shard.rarity}`,`持有 ${SAVE?.girls?.[shard.id]?.shards || 0}`);
  }
  if (identity?.gem2) {
    name ||= `${profile.gems.qualities[identity.grade].name}·${profile.gems.families[identity.family].name}`;
    sprite = identity.family;
    const stats = gemBonuses(identity);
    extra = itemAttributeDescription(gemEffectText(stats.flat,true),gemEffectText(stats.bonus));
  } else if (identity?.chip4) {
    name ||= chipName(identity); sprite = identity.family;
    extra = itemAttributeDescription(chipText(chipFlat(identity)),chipSecondaryText(identity));
  } else if (identity?.curio) {
    const template = profile.curios.templates[identity.template], stats = curioBonuses(identity);
    name ||= template.name; sprite = `curio_${identity.template}`;
    extra = itemAttributeDescription(curioFormatStats(stats.flat,false),curioFormatStats(stats.bonus,true));
    extra.push(...(template.effects || []).map(e => `${identity.grade >= e.tier && (template.seal !== 'wax' || identity.open) ? '已激活' : '未激活'}：${curioEffectText(e)}`));
    if (template.cost_kind) extra.push(`触发代价：${({hp:'生命',rage:'怒气',benefit_loss:'增益折损'})[template.cost_kind] || template.cost_kind} ${template.cost}${template.cost_kind==='rage'?'':'%'}`);
    extra.push(`${CURIO_SEALS[template.seal]}${template.seal === 'wax' ? identity.open ? ' · 已启封' : ' · 封存中' : ''}`);
    if (identity.bound) extra.push(`已绑定：${itemGirlById(identity.bound)?.name || identity.bound}`);
  } else if (identity && typeof refinementItem === 'function' && ['gem','chip'].includes(item.category)) {
    const refined = refinementItem(item.category === 'gem' ? 'gems' : 'chips',id);
    if (refined) {
      const stats = `${WORKSHOP_STATS[refined.spec.stat]} +${refined.value}${refined.spec.stat === 'cd' ? '%' : ''}${refined.extraHp ? ` · 生命 +${refined.extraHp}` : ''}`;
      const effects = refined.spec.effects.filter(effect => effect.level <= refined.level).map(effect => effect.name);
      extra = itemAttributeDescription(stats,'',effects);
    }
  }
  if (id.startsWith('sigil_')) {
    const family = id.slice(6); sprite = `essence_${family}`;
    if (typeof SIGIL_FAMILIES !== 'undefined') { name ||= SIGIL_FAMILIES[family]?.name; extra.push(SIGIL_FAMILIES[family]?.effect); }
  }
  if (!sprite || !ITEM_ICON_DATA.sprites[sprite]) sprite = item.sprite;
  if (!sprite && /^[a-z]+_[1-6]$/.test(base)) sprite = base.split('_')[0];
  const aliases = {head:'helm',hands:'gauntlet',body:'armor',feet:'boots',manual:'training_manual',supply:'chest',scroll:'rune_edge',chip:'edge',gem:'ruby',coin:'gold'};
  sprite ||= aliases[options.shape || item.icon] || options.shape || item.icon;
  if (!ITEM_ICON_DATA.sprites[sprite]) sprite = 'chest';
  if (!ITEM_ICON_DATA.frames.includes(quality)) quality = 'white';
  const level = options.level ?? identity?.level, rank = options.rank ?? identity?.rank;
  const variant = base.startsWith('potential_xp_') ? '' : /(?:_xp_|stamina_pack_)(\d+)$/.exec(base)?.[1] || (base.startsWith('card_stone_') ? base.split('_').at(-1).toUpperCase() : '') || (base.startsWith('chip_core_') ? ['stellar','galaxy','apocalypse','chaos','origin'].indexOf(base.slice(10))+1 : '');
  const stamina = /^stamina_pack_(\d+)$/.exec(base)?.[1];
  let detail = options.detail || options.effect || item.use || item.effect || '';
  if (stamina) detail = `增加 ${stamina} 点体力。`;
  else if (item.gold_value) detail = `获得 ${item.gold_value.toLocaleString('zh-CN')} 金币。`;
  else if (extra.length) detail = extra.filter(Boolean).join('\n');
  else if (item.choice_chest?.kind === 'cards') detail = [item.use,item.effect].filter(Boolean).join('\n');
  return {id,base,name:name || item.name || id,quality,sprite,position,level,rank,variant,detail,portrait:shard?.img,identity};
}
function itemTipAttributes(id, detail = '', name = '') {
  return `data-item-tip="${esc(id)}"${detail ? ` data-item-detail="${esc(detail)}"` : ''}${name ? ` data-item-name="${esc(name)}"` : ''}`;
}
function itemIcon(id, options = {}) {
  const info = itemInfo(id, options), rank = ITEM_ICON_DATA.frames.indexOf(info.quality);
  const label = [info.name,ITEM_QUALITY_NAMES[info.quality],info.level ? `Lv.${info.level}` : '',info.rank ? `${info.rank}阶` : ''].filter(Boolean).join(' · ');
  const mark = info.position || info.variant;
  const sprite = ITEM_ICON_DATA.sprites[info.sprite];
  const evidence = ['echo','ember','key'].includes(info.id) ? `assets/ui/module-replica/harbor/${info.id}.webp` : '';
  const sigil = info.id.startsWith('sigil_') && typeof SIGIL_FAMILIES !== 'undefined' && Object.hasOwn(SIGIL_FAMILIES, info.id.slice(6))
    ? `assets/ui/module-replica/cultivation/${info.id}.webp` : '';
  const symbol = sprite?.sheet === 'choice-chests'
    ? `<span class="item-symbol item-choice-chest-symbol" aria-hidden="true" style="background-image:url('assets/gen/choice-chests-atlas.webp');background-size:500% 400%;background-position:${(sprite.cell%5)*25}% ${Math.floor(sprite.cell/5)*100/3}%"></span>`
    : sprite?.sheet === 'expansion'
    ? `<span class="item-symbol item-expansion-symbol" aria-hidden="true" style="background-image:url('assets/ui/items/expansion-icons.webp');background-size:400% 200%;background-position:${(sprite.cell%4)*100/3}% ${Math.floor(sprite.cell/4)*100}%"></span>`
    : `<img class="item-symbol" src="${esc(info.portrait || evidence || sigil || sprite?.path || `assets/ui/items/${info.sprite}.webp`)}" alt="" decoding="async" loading="lazy" draggable="false">`;
  return `<span class="item-icon at-icon" data-item-id="${esc(info.id)}" data-rarity-quality="${info.quality}" data-grade-rank="${rank}" ${itemTipAttributes(info.id,options.detail || options.effect || '',options.name || '')} data-item-quality="${info.quality}" role="img" aria-label="${esc(label)}" tabindex="0" style="--quality:${ITEM_QUALITY_COLORS[info.quality] || '#b6c4d1'};--item-frame:url('${esc(new URL(`assets/ui/items/frame-${info.quality}.webp`,document.baseURI).href)}')">${symbol}${mark ? `<b class="item-corner" aria-hidden="true">${esc(mark)}</b>` : ''}<i class="item-quality-marks" aria-hidden="true">${'◆'.repeat(Math.min(5,rank+1))}${rank>4?'✦':''}</i>${info.level ? `<small class="item-level" aria-hidden="true">${info.level}${info.rank ? `/${info.rank}` : ''}</small>` : ''}${info.identity?.bound ? itemStateBadge('bound','已绑定') : ''}${info.identity?.curio && info.identity.open ? itemStateBadge('open','已启封') : ''}</span>`;
}
function itemStateBadge(state, label) {
  return `<img class="item-state item-state-${esc(state)}" src="assets/ui/items/${ITEM_ICON_DATA.sprites[state] ? state : 'active'}.webp" alt="${esc(label)}">`;
}
function itemToken(id, count, options = {}) {
  const info = itemInfo(id, options), quantity = count === undefined || count === null ? '' : String(count);
  return `<span class="item-token" ${itemTipAttributes(info.id,options.detail || '',options.name || '')} data-item-quality="${info.quality}" tabindex="0" aria-label="${esc(info.name + (quantity ? ' ×' + quantity : ''))}">${itemIcon(id,options)}${quantity ? `<b class="item-count">${esc(quantity)}</b>` : ''}</span>`;
}
function itemRewards(resources) { return Object.entries(resources || {}).filter(([,n]) => n > 0).map(([id,count]) => itemToken(id,count)).join(''); }
function itemDropLine(line) {
  const match = /^(.+?)\s*(?:[x×]|\+)\s*([\d,.]+)$/.exec(String(line));
  const id = match && (Object.hasOwn(ITEM_ICON_DATA.items,match[1]) ? match[1] : itemIDByName(match[1]));
  return id ? `<li class="battle-item-drop">${itemToken(id,match[2])}</li>` : `<li>${esc(line)}</li>`;
}
function renderItemTopbar() {
  const slots = [['res-gold','gold'],['res-token','token'],['res-stamina','stamina'],['res-site','site'],['res-summon-val',itemIDByName(document.getElementById('res-summon-label')?.textContent) || 'permits']];
  for(const [valueID,id] of slots){
    const value=document.getElementById(valueID),parent=value?.parentElement;
    if(!parent || parent.classList.contains('topbar-stashed'))continue;
    let icon=parent.querySelector(':scope > .item-icon');
    if(icon?.dataset.itemId!==id){
      parent.querySelector(':scope > .ui-art,:scope > .res-ic-img')?.remove();
      if(icon)icon.remove();parent.insertAdjacentHTML('afterbegin',itemIcon(id));
    }
    if(parent.dataset.itemTip!==id)parent.dataset.itemTip=id;
    if(parent.title){
      if(parent.dataset.itemDetail!==parent.title)parent.dataset.itemDetail=parent.title;
      parent.removeAttribute('title');
    } else if(!parent.dataset.itemDetail){
      parent.dataset.itemDetail=`${itemInfo(id).name} ${value.textContent}`;
    }
    if(!parent.matches('button') && parent.tabIndex!==0)parent.tabIndex=0;
  }
  const sub=document.getElementById('subpage-currency-label');
  if(sub){
    const sourceName=sub.dataset.currencyName || sub.textContent;
    const id=itemIDByName(sourceName);
    if(id && (sub.dataset.itemLabel!==id || !sub.querySelector(':scope > .item-icon'))){
      sub.innerHTML=itemIcon(id);
      sub.dataset.itemLabel=id;
    } else if(!id && sub.dataset.itemLabel){
      delete sub.dataset.itemLabel;
    }
  }
}

/* One tooltip, delegated events, no inline handlers and no per-tile listeners. */
let itemTooltip = null, itemTooltipTarget = null, itemTooltipTimer = 0;
function hideItemTooltip() {
  clearTimeout(itemTooltipTimer);
  if (itemTooltipTarget) {
    const ids = (itemTooltipTarget.getAttribute('aria-describedby') || '').split(' ').filter(id => id && id !== 'item-hover-details');
    if (ids.length) itemTooltipTarget.setAttribute('aria-describedby',ids.join(' ')); else itemTooltipTarget.removeAttribute('aria-describedby');
  }
  itemTooltipTarget = null;
  if (itemTooltip) { if (typeof itemTooltip.hidePopover === 'function' && itemTooltip.matches(':popover-open')) itemTooltip.hidePopover(); itemTooltip.hidden = true; }
}
function positionItemTooltip() {
  if (!itemTooltipTarget?.isConnected || !itemTooltip || itemTooltip.hidden) return hideItemTooltip();
  const box = itemTooltipTarget.getBoundingClientRect(), tip = itemTooltip.getBoundingClientRect(), gap = 10;
  const width = window.innerWidth || document.documentElement.clientWidth, height = window.innerHeight || document.documentElement.clientHeight;
  if(box.bottom<0 || box.top>height || box.right<0 || box.left>width)return hideItemTooltip();
  const left = Math.max(gap,Math.min(box.left,width-tip.width-gap));
  const top = box.bottom + gap + tip.height <= height ? box.bottom+gap : Math.max(gap,box.top-tip.height-gap);
  itemTooltip.style.left = `${left}px`; itemTooltip.style.top = `${top}px`;
}
function showItemTooltip(target) {
  if (!target?.isConnected) return;
  if (target.closest('[data-no-item-tooltip]')) { hideItemTooltip(); return; }
  // Formation portraits own pointer gestures. Decorative rank badges must not
  // open a top-layer popover over the portrait or intercept its first click.
  if (typeof formationSourceSelector !== 'undefined' && target.closest(formationSourceSelector)) { hideItemTooltip(); return; }
  clearTimeout(itemTooltipTimer); hideItemTooltip();
  if (!itemTooltip) {
    itemTooltip = document.createElement('div'); itemTooltip.id = 'item-hover-details'; itemTooltip.className = 'item-tooltip';
    itemTooltip.setAttribute('role','tooltip'); itemTooltip.setAttribute('popover','manual');
    itemTooltip.addEventListener('pointerenter',() => clearTimeout(itemTooltipTimer));
    itemTooltip.addEventListener('pointerleave',() => { itemTooltipTimer = setTimeout(hideItemTooltip,160); });
    document.body.append(itemTooltip);
  }
  // Keep the popover in the active modal's subtree so it is not made inert.
  const tooltipHost=target.closest('dialog[open]') || document.body;
  if(itemTooltip.parentElement!==tooltipHost)tooltipHost.append(itemTooltip);
  const id = target.dataset.itemTip || target.querySelector('[data-item-id]')?.dataset.itemId;
  const info = id ? itemInfo(id,{name:target.dataset.itemName,quality:target.dataset.itemQuality}) : null;
  const title = target.dataset.itemName || info?.name || '物品详情';
  const detail = itemInfoUsesStats(info) ? info.detail : target.dataset.itemDetail || info?.detail;
  itemTooltip.innerHTML = `<strong>${esc(title)}</strong>${info ? `<span class="item-tip-grade" style="color:${ITEM_QUALITY_TEXT_COLORS[info.quality] || '#52616e'}">${esc(ITEM_QUALITY_NAMES[info.quality] || info.quality)}${info.level ? ` · Lv.${info.level}` : ''}${info.rank ? ` · ${info.rank}阶` : ''}</span>` : ''}<div>${esc(detail || '暂无额外说明')}</div>`;
  itemTooltipTarget = target; itemTooltip.hidden = false;
  target.setAttribute('aria-describedby',`${target.getAttribute('aria-describedby') || ''} item-hover-details`.trim());
  if (typeof itemTooltip.showPopover === 'function') itemTooltip.showPopover();
  positionItemTooltip();
}

/* Compact only explicit item widgets; never rewrite general prose or form controls. */
const ITEM_TILE_SELECTOR = '[data-bag-material],[data-bag-evidence],[data-bag-item],[data-bag-curio],.shop-item,.guild-shop-card,.sigil-card,.ws-inventory button,.curio-bag>button,.carry-case button,.art-feed-tile,.art-selected-mini,.ws-preview,.art-hero-card,.gem-inventory-cell,.mat-cell,.xp-material,.carry-fusion-outputs>span,.carry-fusion-materials>label,[data-chip-template],.ws-draw-catalog .ws-artifact-grid>div';
function itemInfoUsesStats(info) {
  return info?.detail?.startsWith('基础属性：') || /^stamina_pack_\d+$/.test(info?.id || '');
}

function compactItemTile(tile) {
  if (tile.closest('.pool-detail') || tile.dataset.itemCompact === 'true' || !tile.querySelector('.item-icon')) return;
  const icon = tile.querySelector('.item-icon'), id = tile.dataset.bagItem || tile.dataset.bagCurio || icon.dataset.itemId;
  const content = tile.textContent.trim().replace(/[ \t]+/g,' ');
  tile.dataset.itemCompact = 'true'; tile.dataset.itemTip = id;
  tile.dataset.itemDetail = icon.dataset.itemDetail || '';
  tile.dataset.itemQuality=icon.dataset.itemQuality;
  if(icon.dataset.itemName)tile.dataset.itemName=icon.dataset.itemName;
  tile.setAttribute('aria-label',content || icon.getAttribute('aria-label'));
  if (!tile.matches('button,a')) tile.tabIndex = 0;
  const quantity = tile.querySelector('.at-object-title strong,.mv')?.textContent.replace(/^持有\s*/,'');
  if (quantity || tile.dataset.itemQuantity) {
    const count = document.createElement('b'); count.className='item-tile-count'; count.textContent=quantity || `×${tile.dataset.itemQuantity}`; tile.append(count);
  }
  tile.querySelectorAll('.at-item-notes,.sigil-affixes,.sigil-heading>div,.at-object-title>div,.mf,.mu,.mn,.shop-mark+div,.shop-stock').forEach(el => {
    // Preserve destination links and actions as reachable controls.
    if (el.querySelector('button,a,input,select')) {
      const actions = [...el.querySelectorAll('button,a')]; actions.forEach(action => tile.append(action));
    }
    el.classList.add('item-long-description');
  });
  tile.querySelectorAll(':scope > b,:scope > small,:scope > p,:scope > h4').forEach(el => {
    if (!el.matches('.item-tile-count') && !el.querySelector('button,a,input,select')) el.classList.add('item-long-description');
  });
  tile.querySelectorAll('[title]').forEach(el => el.removeAttribute('title'));
  if(tile.matches('.ws-inventory button,.curio-bag>button,.art-selected-mini,.ws-preview')){
    tile.querySelectorAll(':scope > span:not(.item-icon),:scope > div').forEach(el=>{if(!el.querySelector('button,input,select,.item-icon'))el.classList.add('item-long-description');});
  }
  if(tile.matches('.art-hero-card'))tile.querySelectorAll('.art-hero-meta').forEach(el=>el.classList.add('item-long-description'));
  if(tile.matches('.art-hero-card,.art-compare-card:not(.is-target) .art-selected-mini')){
    const states=document.createElement('span');states.className='item-tile-states';
    states.innerHTML='<img src="assets/ui/items/equipped.webp" alt="已装配">';
    if(/已锁定保护|保护中/.test(content))states.innerHTML+='<img src="assets/ui/items/locked.webp" alt="已锁定保护">';
    if(/封存中/.test(content))states.innerHTML+='<img src="assets/ui/items/sealed.webp" alt="封存中">';
    tile.append(states);
  }
  if(tile.matches('.xp-material'))tile.querySelector('label')?.classList.add('item-long-description');
  if(tile.matches('.carry-fusion-materials>label'))tile.querySelector(':scope>span:not(.item-icon)')?.classList.add('item-long-description');
  if(tile.matches('.shop-item'))tile.querySelector('.shop-mark')?.removeAttribute('aria-hidden');
}
function decorateItemFrames(root) {
  const frames = [];
  if (root.matches?.('[data-break-quality]')) frames.push(root);
  frames.push(...root.querySelectorAll('[data-break-quality]'));
  for (const frame of frames) {
    if (frame.matches('.tr-grade-tag')) continue;
    const quality = frame.dataset.breakQuality;
    if (!ITEM_ICON_DATA.frames.includes(quality)) continue;
    if (frame.dataset.itemFrameQuality !== quality) {
      frame.dataset.itemFrameQuality = quality;
      frame.classList.add('item-card-frame');
      frame.style.setProperty('--break-frame',ITEM_QUALITY_COLORS[quality]);
      frame.style.setProperty('--card-border-image',`url('${new URL(`assets/ui/items/frame-${quality}.webp`,document.baseURI).href}')`);
    }
    let overlay = frame.querySelector(':scope > .item-card-border');
    if (!overlay) { overlay=document.createElement('span'); overlay.className='item-card-border'; overlay.setAttribute('aria-hidden','true'); frame.append(overlay); }
    // Star prestige and awakening are separate from breakthrough color.
    let badges=frame.querySelector(':scope > .item-card-states');
    if(!badges){badges=document.createElement('span');badges.className='item-card-states';frame.append(badges);}
    const stars=Number(frame.dataset.cardStars || 0),awakening=Number(frame.dataset.awakening || 0),plus=frame.dataset.breakPlus || '0';
    const stateKey=`${quality}:${stars}:${awakening}:${plus}`;
    if(badges.dataset.stateKey!==stateKey){
      badges.dataset.stateKey=stateKey;
      const name=Store.profile?.training?.grades?.find(grade=>grade.id===quality)?.name || ITEM_QUALITY_NAMES[quality] || quality;
      badges.innerHTML=`<span class="item-card-plus" data-item-tip="" data-item-name="卡牌突破" data-item-detail="${esc(name+' +'+plus)}" tabindex="0">+${esc(plus)}</span>${stars>=6?`<img src="assets/ui/items/${stars>=12?'zenith':stars>=9?'crimson':'crown'}.webp" alt="${stars}星">`:''}${awakening?`<img src="assets/ui/items/awakened.webp" alt="觉醒${awakening}阶">`:''}`;
    }
  }
}
function enhanceItemUI(root = document.body) {
  if (itemTooltipTarget && !itemTooltipTarget.isConnected) hideItemTooltip();
  if (!root?.querySelectorAll || root.closest?.('.item-tooltip')) return;
  const tiles = [...root.querySelectorAll(ITEM_TILE_SELECTOR)];
  if (root.matches?.(ITEM_TILE_SELECTOR)) tiles.unshift(root);
  tiles.forEach(compactItemTile);
  const icons=[...root.querySelectorAll('.item-icon,.item-token')];
  if(root.matches?.('.item-icon,.item-token'))icons.unshift(root);
  for(const icon of icons) if(icon.parentElement?.closest('button,a,[data-item-tip],.item-token')) icon.tabIndex=-1;
  decorateItemFrames(root);
  compactItemText(root);
  // Convert exact item labels in costs and counters; numbers and actions stay visible.
  root.querySelectorAll('.tr-cost dt,.material-label>span,table th,.ws-values dt').forEach(label => {
    if(label.dataset.itemLabel || label.querySelector('.item-icon'))return;
    const text=[...label.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim(), id=itemIDByName(text);
    if(!id)return;
    label.dataset.itemLabel=id;
    for(const node of [...label.childNodes])if(node.nodeType===3)node.remove();
    label.insertAdjacentHTML('afterbegin',itemIcon(id));
  });
}

// Explicit reward/cost/stock regions only: preserve numbers, controls and non-item prose.
const ITEM_TEXT_REGIONS = '.mat-line,.tr-cost dd,.at-gear-actions small,.ws-cost,.ws-costs,.art-cost,.art-cost-row,.art-feed-summary,.carry-recipe,.cultivation-stock,.ws-material-list,.social-wallet,.growth-balance,.growth-wallet,.guild-task>b,.raid-gain,.sw-chest-prize,.ws-preview,.ws-grade-loot,.at-receipt,.adv-loot,.tower-rewards,.ws-draw-cost,.gacha-cost,.stage-reward,.ws-actions,.modal-btns .sub,.captain-duty-rewards,.coin-balance,.art-resource-bar,.art-resource-pill,.art-wallet-pills,.at-ticket-count,.ws-draw-controls>p,.ws-stock,.ws-wallet,.xp-stock,.at-requirements,.art-refund-preview';
let itemLabelCache = null, itemLabelProfile = null;
function compactItemText(root) {
  const profile=Store.profile?.items;
  if(!itemLabelCache || profile!==itemLabelProfile){
    itemLabelProfile=profile;
    const labels={...ITEM_NAME_ALIASES,'码片':'chip_dust','升华碎片':'chip_shard','存根':'curio_stub','寄存券':'curio_ticket'};
    for(const [id,item] of Object.entries({...ITEM_ICON_DATA.items,...profile?.items}))if(item.name?.length>=2)labels[item.name]=id;
    const names=Object.keys(labels).sort((a,b)=>b.length-a.length).map(name=>name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
    itemLabelCache={labels,pattern:new RegExp(`(${names.join('|')})(?:\\s*[×x+]?\\s*(\\d[\\d,.]*(?:\\s*[/／]\\s*\\d[\\d,.]*)?))?`,'g')};
  }
  const regions=[...root.querySelectorAll(ITEM_TEXT_REGIONS)];if(root.matches?.(ITEM_TEXT_REGIONS))regions.unshift(root);
  for(const region of regions){
    if(region.closest('.item-tooltip,[data-item-compact],.item-token,.item-icon'))continue;
    const rawText = region.textContent;
    if(region.dataset.itemTextSig===rawText)continue;
    const walker=document.createTreeWalker(region,NodeFilter.SHOW_TEXT),nodes=[];
    while(walker.nextNode())nodes.push(walker.currentNode);
    for(const node of nodes){
      if(node.parentElement.closest('select,option,input,textarea,script,style,.item-token,.item-icon,.item-long-description,[data-item-compact]'))continue;
      const text=node.textContent,pattern=itemLabelCache.pattern;pattern.lastIndex=0;
      const matches=[...text.matchAll(pattern)];if(!matches.length)continue;
      const fragment=document.createDocumentFragment();let offset=0;
      for(const match of matches){fragment.append(text.slice(offset,match.index));const template=document.createElement('template');
        const tab=node.parentElement.closest('.hero-workshop')?.dataset.tab;
        // The gem workshop calls gem_dust "星屑"; it is distinct from the card material mat_ssr.
        const id=match[1]==='星屑' && tab==='gems' ? 'gem_dust' : itemLabelCache.labels[match[1]];
        template.innerHTML=itemToken(id,match[2]);fragment.append(template.content);offset=match.index+match[0].length;}
      fragment.append(text.slice(offset));node.replaceWith(fragment);
    }
    region.dataset.itemTextSig=region.textContent;
  }
}
function initItemIcons() {
  document.addEventListener('pointerover',event => {
    if(event.pointerType==='touch')return;
    const target=itemTooltipAnchor(event.target) || event.target.closest?.('button')?.querySelector('[data-item-tip]');
    if(target){clearTimeout(itemTooltipTimer);if(target!==itemTooltipTarget)showItemTooltip(target);}
  });
  document.addEventListener('pointerout',event => {
    if(!itemTooltipTarget)return;
    const scope=itemTooltipTarget.closest('button') || itemTooltipTarget;
    if(!scope.contains(event.target) || scope.contains(event.relatedTarget) || itemTooltip?.contains(event.relatedTarget))return;
    const leaving=itemTooltipTarget;
    itemTooltipTimer=setTimeout(()=>{if(itemTooltipTarget===leaving)hideItemTooltip();},160);
  });
  document.addEventListener('focusin',event => {
    const target=itemTooltipAnchor(event.target) || event.target.querySelector?.('[data-item-tip]');
    if(target)showItemTooltip(target); else hideItemTooltip();
  });
  document.addEventListener('focusout',event => { if(!itemTooltip?.contains(event.relatedTarget))hideItemTooltip(); });
  document.addEventListener('keydown',event => { if(event.key==='Escape')hideItemTooltip(); });
  // First touch on an icon inspects it. A second touch performs the existing action.
  document.addEventListener('pointerdown',event => {
    if(event.pointerType!=='touch')return;
    const target=itemTooltipAnchor(event.target);
    if(!target){hideItemTooltip();return;}
    if(itemTooltipTarget!==target){ target.dataset.itemTouchInspect='true'; showItemTooltip(target); }
  },true);
  document.addEventListener('click',event => {
    const target=event.target.closest?.('[data-item-touch-inspect="true"]');
    if(target){ delete target.dataset.itemTouchInspect; event.preventDefault();event.stopImmediatePropagation(); }
  },true);
  window.addEventListener('resize',hideItemTooltip);
  document.addEventListener('scroll',event => {if(!itemTooltip?.contains(event.target) && itemTooltipTarget)positionItemTooltip();},{capture:true,passive:true});
  enhanceItemUI();
}
window.ItemIcons = { enhance: enhanceItemUI, renderTopbar: renderItemTopbar, hideTooltip: hideItemTooltip, info: itemInfo, icon: itemIcon, token: itemToken };
function itemTooltipAnchor(element) {
  if (element.closest?.('[data-no-item-tooltip]')) return null;
  if (typeof formationSourceSelector !== 'undefined' && element.closest?.(formationSourceSelector)) return null;
  const target=element.closest?.('[data-item-tip]');
  if(!target)return null;
  const parent=target.parentElement?.closest('[data-item-compact="true"],.item-token,#topbar [data-item-tip]');
  // A price or action inside a tile has its own meaning, separate from the merchandise.
  return parent && (!target.closest('button') || target.closest('button')===parent || parent.matches('.item-token,#topbar [data-item-tip]')) ? parent : target;
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initItemIcons,{once:true});else initItemIcons();
