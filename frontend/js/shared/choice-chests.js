/* The server fixes chest quality and owns inventory, reward generation and spending. */
let choiceChestView = null, choiceChestPending = null;

function choiceChestSpec(id) {
  const item = Store.profile?.items?.items?.[id];
  const spec = item?.choice_chest;
  const access = window.HarborAccess;
  if (access?.materialOpen(id) === false || access?.feature(spec?.kind) === false) return null;
  if (spec?.kind === 'shards') {
    if (!Array.isArray(spec.choices) || spec.choices.length !== 1) return null;
    const girl = GIRLS_BY_ID.get(spec.choices[0]);
    return girl ? {...spec,item,girl} : null;
  }
  if (spec?.kind === 'cards' && (id === 'all_card_choice_chest' || spec.duplicate_shards > 0) && Array.isArray(spec.choices)) {
    const eligible = new Set(GIRLS.map(girl => girl.id));
    const choices = spec.choices.filter(key => eligible.has(key));
    return choices.length ? {...spec,item,choices,rarity:spec.rarity||'全卡牌'} : null;
  }
  if (spec?.kind === 'materials' && id === 'cultivation_choice_chest' && Array.isArray(spec.choices)) {
    const choices = spec.choices.filter(key => access?.materialOpen(key) !== false && (key === 'marks' || Store.profile.items.items[key] && !Store.profile.items.items[key].choice_chest));
    return choices.length ? {...spec,item,choices} : null;
  }
  if (spec?.kind === 'boxes' && Array.isArray(spec.choices)) {
    const choices = spec.choices.filter(key => access?.materialOpen(key) !== false && Boolean(Store.profile?.items?.items?.[key]));
    return choices.length ? {...spec,item,choices} : null;
  }
  const rules = spec && Store.profile?.[({gems:'gems',chips:'chips_v4',curios:'curios'})[spec.kind]];
  if (!rules || !Array.isArray(spec.choices) || !spec.choices.length) return null;
  const templates = rules.families || rules.templates;
  const choices = spec.choices.filter(key => Object.hasOwn(templates || {}, key));
  if (!choices.length || !rules.qualities.some(q => q.id === item.quality)) return null;
  return {...spec, item, rules, choices};
}

function choiceChestOption(spec, choice, slot = 1) {
  if (spec.kind === 'cards') {
    const girl = GIRLS_BY_ID.get(choice);
    const own = SAVE.girls?.[choice];
    return {id:choice,name:girl.name,portrait:girl.img,detail:own?.star ? `整卡 ×1 · 已拥有，转为同卡碎片 ×${spec.duplicate_shards || RARITY[girl.rarity].shardToUnlock}` : '整卡 ×1 · 解锁此伙伴'};
  }
  if (spec.kind === 'materials') {
    const info = itemInfo(choice);
    return {id:choice,name:info.name,quality:info.quality,detail:Store.profile.items.items[choice]?.use || '可兑换碎片与外观，每份增加1枚契约印。'};
  }
  if (spec.kind === 'boxes') {
    const info = itemInfo(choice);
    const cfg = Store.profile?.items?.items?.[choice];
    return {id:choice,name:info.name,quality:info.quality || spec.item.quality,detail:cfg?.use || cfg?.effect || '开启后获得对应的自选宝箱 ×1。'};
  }
  const family = (spec.rules.families || spec.rules.templates)[choice];
  const quality = spec.item.quality;
  let id, detail;
  if (spec.kind === 'gems') {
    const gem = gemTemplate(choice, quality);
    id = gemKey(gem);
    detail = gemEffectText(gemBonuses(gem).flat, true);
  } else if (spec.kind === 'chips') {
    const chip = chipTemplate(choice, quality, slot);
    id = chipKey(chip);
    detail = chipText(chipFlat(chip));
  } else {
    // Preview the template; the server creates its real sealed/rolled identity.
    id = `curio_${choice}`;
    detail = CURIO_KINDS[family.kind] || '奇物';
  }
  return {id, name:family.name, detail, quality};
}

function openChoiceChest(id, preset={}) {
  if (!requireGame()) return;
  if (choiceChestPending?.epoch === Store.sessionEpoch) return toast('正在开启宝箱，请稍候');
  const spec = choiceChestSpec(id);
  if (!spec) return toast('此宝箱暂不可用');
  if(id==='season_harbor_ssr' && !preset.direct && document.body.dataset.page !== 'page-seven-day' && SAVE.almanac && typeof openPierWish==='function') return openPierWish();
  const choice = spec.kind === 'shards' ? spec.girl.id : spec.choices.includes(preset.choice) ? preset.choice : '';
  choiceChestView = {id,level:preset.level,choice,slot:preset.slot||1,quantity:1,query:'',epoch:Store.sessionEpoch};
  renderChoiceChest();
}


function materialsStepper(view,count){
  return `<div class="choice-amount">开启数量
    <button type="button" data-amount-step="-1" aria-label="减少开启数量">−</button>
    <input type="number" data-choice-chest-quantity min="1" max="${Math.max(1,Math.min(1000,count))}" step="1" value="${view.quantity}" aria-label="开启礼包数量">
    <button type="button" data-amount-step="1" aria-label="增加开启数量">+</button><button type="button" data-amount-step="max">最大</button></div>`;
}

function chestPreview(view, spec) {
  const {kind, item} = spec;
  const option = view.choice && choiceChestOption(spec, view.choice, view.slot);
  const amount = kind==='materials' ? materialsStepper(view, SAVE.mats?.[view.id] || 0) : '';
  if (!option) return '<p>请选择'+({gems:'宝石',chips:'芯片系列',curios:'奇物',cards:'伙伴',materials:'培养材料',boxes:'自选宝箱'}[kind] || '物品')+'</p>'+amount;
  const quality = ITEM_QUALITY_NAMES[item.quality];
  const art = kind==='cards' ? `<img src="${esc(option.portrait)}" alt="">` : itemIcon(option.id,{name:option.name,quality:option.quality,shape:kind==='curios'?option.id:undefined});
  let detail = '';
  if (kind==='cards') {
    detail = `<p>${view.owned?'已拥有':'未拥有'}</p><div class="choice-yield"><img src="${esc(option.portrait)}" alt=""><span>${esc(option.detail)}</span></div><p>消耗 1 个宝箱</p>`;
  } else if (kind==='materials') {
    detail = `<p>${esc(option.detail)}</p>${amount}
      <div class="choice-yield">预计获得　${esc(option.name)} ×<b data-choice-quantity-preview>${view.quantity}</b></div>`;
  } else if (kind==='boxes') {
    detail = `<b class="choice-quality">${esc(quality)}</b><p>${esc(option.detail)}</p><div class="choice-yield">开启获得　${esc(option.name)} ×1</div><p>消耗 1 个宝箱</p>`;
  } else {
    detail = `<b class="choice-quality">${esc(quality)}</b><p>Lv.1　·　1阶</p><strong>${esc(option.detail)}</strong>
      ${kind==='chips'?chestWornSlots(view.choice):`<small>${esc(kind==='gems'?'倾向与随机词条以实际获得为准':item.effect)}</small>`}`;
  }
  const suffix = kind==='chips'?` · ${view.slot}号位`:kind==='cards'?` ${GIRLS_BY_ID.get(view.choice).rarity}`:'';
  return `<div class="choice-art">${art}</div><h4>${esc(option.name+suffix)}</h4>${detail}`;
}

function renderChoiceChest() {
  const view = choiceChestView, spec = view && choiceChestSpec(view.id);
  if (!spec || view.epoch !== Store.sessionEpoch) return;
  const count = SAVE.mats?.[view.id] || 0, {kind,item}=spec;
  const cards=kind==='cards', materials=kind==='materials', shards=kind==='shards', searchable=cards||materials;
  const selected=spec.choices.includes(view.choice), spent=materials?view.quantity:1;
  const confirmText=count>0?`确认${shards?'开启':'自选'} · 消耗 ${spent} 个${materials?'礼包':'宝箱'}`:'暂无宝箱';
  const title=`<h3 data-marina="${shards?'shard-reward':'chest-choice'}">${esc(item.name)}</h3>`;
  const selectedOpt = !shards && selected ? choiceChestOption(spec, view.choice, view.slot) : null;
  const footerSummary = selected
    ? `${item.name} · ${ITEM_QUALITY_NAMES[item.quality]} · ${selectedOpt?.name || view.choice}${kind==='cards' && selectedOpt?.detail ? ' · ' + selectedOpt.detail : ''}`
    : '选择物品后可确认开启';
  const footer=`<footer class="choice-chest-footer">
    <p class="treasury-sr" aria-live="polite">${esc(footerSummary)}</p>
    <div class="modal-btns"><button type="button" class="gbtn" onclick="closeModal()">暂不开启</button>
    <button type="button" class="gbtn gbtn-gold" data-choice-chest-confirm ${selected&&count>=spent?'':'disabled'}>${confirmText}</button></div></footer>`;
  const start=`${title}<section class="choice-chest-dialog" data-kind="${kind}" data-choice-chest-id="${esc(view.id)}">`;
  if(shards){
    showModal(`${start}<div class="choice-chest-loot">${itemToken('shard:'+spec.girl.id,1)}</div>
      <header class="choice-chest-intro"><b>${esc(spec.girl.name)}碎片 ×1</b><span>${itemIcon(view.id)}固定奖励　持有 ${count.toLocaleString('zh-CN')}</span></header>${footer}</section>`);
    return;
  }
  view.owned=!!SAVE.girls?.[view.choice]?.star;
  const limit=spec.choices.length;
  const slots=kind==='chips'?`<div class="choice-chest-slot"><label>芯片位置<select data-choice-chest-slot aria-label="选择芯片位置">${Array.from({length:6},(_,i)=>`<option value="${i+1}" ${view.slot===i+1?'selected':''}>${i+1} 号位</option>`).join('')}</select></label>
    <nav>${Array.from({length:6},(_,i)=>`<button type="button" data-chip-slot="${i+1}" aria-pressed="${view.slot===i+1}">${i+1}</button>`).join('')}</nav></div>`:'';
  const search=searchable?`<div class="choice-chest-search"><span>可选${cards?'伙伴':'材料'} <b data-chest-total>${limit}</b></span><input type="search" data-choice-chest-search value="${esc(view.query)}" placeholder="${cards?'输入伙伴名称或编号':'搜索材料'}" autocomplete="off" aria-label="查找${cards?'伙伴':'材料'}">
    ${cards?`<label><input type="checkbox" data-chest-missing ${view.missing?'checked':''}> 只看未拥有</label>`:''}</div>`:'';
  const options=spec.choices.map(choice=>{
    const opt=choiceChestOption(spec,choice,view.slot);
    const art=cards?`<img class="choice-chest-card-portrait" src="${esc(opt.portrait)}" alt="" loading="lazy">`:itemIcon(opt.id,{name:opt.name,quality:opt.quality||item.quality,shape:kind==='curios'?opt.id:undefined}).replace(/ tabindex="0"/g,'');
    return `<button type="button" data-choice-chest-option="${esc(choice)}" aria-pressed="${view.choice===choice}" title="${esc(opt.name+' · '+opt.detail)}">${art}<b>${esc(opt.name)}</b></button>`;
  }).join('');
  const previous=document.querySelector('.choice-chest-dialog');
  const top=previous?.dataset.choiceChestId===view.id ? previous.querySelector('.choice-chest-options')?.scrollTop : 0;
  const preview=selected || materials?chestPreview(view,spec):`<div class="choice-art">${itemIcon(view.id)}</div><h4>${esc(item.name)}</h4><p>${esc(item.effect)}</p><strong>请选择${({gems:'宝石',chips:'芯片系列',curios:'奇物',cards:'伙伴',materials:'培养材料',boxes:'自选宝箱'})[kind]}</strong>`;
  showModal(`${start}<header class="choice-chest-intro">${itemIcon(view.id)}持有 ${count.toLocaleString('zh-CN')} <span class="treasury-sr">${esc(ITEM_QUALITY_NAMES[item.quality])}品质</span></header>
    ${slots}<div class="choice-chest-columns"><div class="choice-chest-list">${search}<div class="choice-chest-options" data-no-item-tooltip role="group" aria-label="自选物品">${options}${searchable?'<p data-choice-chest-empty hidden>没有找到对应选项，请换个名称搜索。</p>':''}</div></div>
    <aside class="choice-preview" aria-live="polite">${preview}${view.level&&selected?'<button type="button" class="gbtn" data-chest-pin>盯住此选项</button>':''}</aside></div>${footer}</section>`);
  const dialog=document.querySelector('.choice-chest-dialog');
  if (searchable) filterChestOptions(dialog);
  dialog.querySelector('.choice-chest-options').scrollTop=top||0;
}

function filterChestOptions(dialog) {
  const view=choiceChestView, query=view.query.toLocaleLowerCase();
  const options=[...dialog.querySelectorAll('[data-choice-chest-option]')];
  for(const option of options){
    const id=option.dataset.choiceChestOption;
    option.hidden=view.missing && !!SAVE.girls?.[id]?.star || !`${id} ${option.querySelector('b').textContent}`.toLocaleLowerCase().includes(query);
  }
  const visible = options.filter(option=>!option.hidden);
  dialog.querySelector('[data-choice-chest-empty]').hidden=visible.length>0;
  dialog.querySelector('[data-chest-total]').textContent=visible.length;
  if(view.choice && !visible.some(option=>option.dataset.choiceChestOption===view.choice)){
    view.choice='';
    dialog.querySelector('.choice-chest-footer p').textContent='选择物品后可确认开启';
    dialog.querySelector('[data-choice-chest-confirm]').disabled=true;
    const preview=dialog.querySelector('.choice-preview');
    const amount=preview.querySelector('.choice-amount');
    preview.innerHTML='<p>请从筛选结果中重新选择</p>';
    if(amount)preview.append(amount);
    dialog.querySelector('[aria-pressed=true][data-choice-chest-option]')?.setAttribute('aria-pressed','false');
    dialog.querySelector('[data-chest-pin]')?.remove();
  }
}
async function confirmChoiceChest() {
  const view = choiceChestView, spec = view && choiceChestSpec(view.id);
  if (!requireGame() || !spec || view.epoch !== Store.sessionEpoch || choiceChestPending?.epoch === Store.sessionEpoch) return;
  if (!spec.choices.includes(view.choice) || (SAVE.mats?.[view.id] || 0) < 1) return;
  const dialog = document.querySelector('.choice-chest-dialog');
  if (!dialog || dialog.dataset.choiceChestId !== view.id) return;
  const request = {epoch:Store.sessionEpoch,dialog};
  const fields = {item_id:view.id,choice:view.choice};
  if(spec.duplicate_shards){
    if(view.owned!==!!SAVE.girls?.[view.choice]?.star){renderChoiceChest();return toast('持有状态有变化，请重新确认');}
    fields.enabled=view.owned;
  }
  if (spec.kind === 'chips') fields.count = view.slot;
  if (spec.kind === 'materials') {
    fields.count = view.quantity;
    if (!Number.isSafeInteger(fields.count) || fields.count < 1 || fields.count > Math.min(1000,SAVE.mats?.[view.id] || 0)) return;
  }
  choiceChestPending = request;
  dialog.setAttribute('aria-busy','true');
  dialog.querySelectorAll('button, input, select').forEach(el=>el.disabled=true);
  dialog.querySelector('[data-choice-chest-confirm]').textContent = '正在开启…';
  try {
    const result = await Store.mutate('choice_chest_open', fields);
    if (!result && spec.duplicate_shards && !Store.pendingAction && request.epoch === Store.sessionEpoch && Store.ready() && dialog.isConnected) {
      await Store.refresh({ force: true });
      if (request.epoch === Store.sessionEpoch && Store.ready() && dialog.isConnected && !document.getElementById('modal-mask').classList.contains('hidden')) {
        renderChoiceChest();
      }
      return;
    }
    if (!result || !Store.ready() || request.epoch !== Store.sessionEpoch) return;
    if (document.body.dataset.page==='page-almanac') renderAlmanac();
    else if (document.body.dataset.page==='page-seven-day' && typeof renderSevenDay === 'function') renderSevenDay();
    else if (typeof renderBag === 'function') renderBag();
    if (typeof renderTopbar === 'function') renderTopbar();
    if (!dialog.isConnected || document.getElementById('modal-mask').classList.contains('hidden')) return;
    const loot = result.artifact_loot || [];
    const cards = (result.results || []).map(pull => {
      const girl = GIRLS_BY_ID.get(pull.girl_id);
      if (!girl) return '';
      return pull.shards > 0 ? itemToken('shard:'+girl.id,pull.shards) : `<img class="choice-chest-card-portrait" src="${esc(girl.img)}" alt="${esc(girl.name)}整卡">`;
    }).join('');
    const again = spec.kind === 'shards' ? '继续开启' : '继续自选';
    showModal(`<h3>${spec.kind === 'shards' ? '碎片箱已开启' : '自选宝箱已开启'}</h3><section class="choice-chest-result"><div class="choice-chest-loot">${loot.map(item=>itemToken(item.item_id,item.quantity)).join('')}${cards}</div><p>${esc((result.drops||[]).join(' · ') || '物品已放入背包')}</p><small>剩余 ${SAVE.mats?.[view.id] || 0} 个${esc(spec.item.name)}</small><div class="modal-btns">${(SAVE.mats?.[view.id]||0)>0?`<button type="button" class="gbtn gbtn-gold" data-choice-chest-open="${esc(view.id)}">${again}</button>`:''}<button type="button" class="gbtn" onclick="closeModal()">收下物品</button></div></section>`);
  } catch (error) {
    if (request.epoch === Store.sessionEpoch && Store.ready()) toast('开启失败，请稍后重试');
  } finally {
    if (choiceChestPending === request) choiceChestPending = null;
    if (request.epoch === Store.sessionEpoch && dialog.isConnected) {
      dialog.removeAttribute('aria-busy');
      dialog.querySelectorAll('button, input, select').forEach(el=>el.disabled=false);
      const button = dialog.querySelector('[data-choice-chest-confirm]');
      const spent = spec.kind === 'materials' ? view.quantity : 1;
      button.disabled = (SAVE.mats?.[view.id] || 0) < spent;
      button.textContent = `确认${spec.kind==='shards'?'开启':'自选'} · 消耗 ${spent} 个${spec.kind==='materials'?'礼包':'宝箱'}`;
    }
  }
}

document.addEventListener('click',event=>{

  const control=event.target.closest('[data-amount-step],[data-chip-slot]');
  if(control && choiceChestView && choiceChestPending?.epoch!==Store.sessionEpoch){
    const slot=control.dataset.chipSlot;
    const input=control.closest('.choice-chest-dialog').querySelector(slot?'[data-choice-chest-slot]':'[data-choice-chest-quantity]');
    input.value=slot || (control.dataset.amountStep==='max'?input.max:Math.max(1,Math.min(+input.max,+input.value+Number(control.dataset.amountStep))));
    input.dispatchEvent(new Event('change',{bubbles:true}));return;
  }
  if(event.target.closest('[data-chest-pin]')&&choiceChestView?.epoch===Store.sessionEpoch){
    const {level,id,choice,slot}=choiceChestView;return pierTrack(level,id,choice,slot);
  }
  const open = event.target.closest('[data-choice-chest-open]');
  if (open) return openChoiceChest(open.dataset.choiceChestOpen);
  const option = event.target.closest('[data-choice-chest-option]');
  if (option && choiceChestView && !option.disabled && choiceChestPending?.epoch !== Store.sessionEpoch) {
    const spec = choiceChestSpec(choiceChestView.id);
    if (!spec?.choices.includes(option.dataset.choiceChestOption)) return;
    choiceChestView.choice = option.dataset.choiceChestOption;
    renderChoiceChest();
    document.querySelector(`[data-choice-chest-option="${option.dataset.choiceChestOption}"]`)?.focus({preventScroll:true});
  }
  if (event.target.closest('[data-choice-chest-confirm]')) confirmChoiceChest();
});
document.addEventListener('change',event=>{
  if(event.target.matches('[data-chest-missing]')&&choiceChestView){
    choiceChestView.missing=event.target.checked;
    filterChestOptions(event.target.closest('.choice-chest-dialog'));
    return;
  }
  if (event.target.matches('[data-choice-chest-quantity]') && choiceChestView && choiceChestPending?.epoch !== Store.sessionEpoch) {
    const quantity = Number(event.target.value);
    if (Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= Math.min(1000,SAVE.mats?.[choiceChestView.id] || 0)) choiceChestView.quantity = quantity;
    // Keep the confirmation button mounted when changing quantity on blur.
    const view = choiceChestView, spec = choiceChestSpec(view.id), dialog = event.target.closest('.choice-chest-dialog');
    event.target.value = view.quantity;
    const selected = spec?.choices.includes(view.choice), button = dialog.querySelector('[data-choice-chest-confirm]');
    button.disabled = !selected || (SAVE.mats?.[view.id] || 0) < view.quantity;
    button.textContent = `确认自选 · 消耗 ${view.quantity} 个礼包`;
    const preview=dialog.querySelector('[data-choice-quantity-preview]');
    if(preview)preview.textContent=view.quantity;
    if (selected) dialog.querySelector('.choice-chest-footer p').textContent = `已选择：${choiceChestOption(spec,view.choice).name} · ×${view.quantity}`;
    return;
  }
  if (!event.target.matches('[data-choice-chest-slot]') || !choiceChestView || choiceChestPending?.epoch === Store.sessionEpoch) return;
  const slot = Number(event.target.value);
  if (!Number.isInteger(slot) || slot<1 || slot>6) return;
  choiceChestView.slot = slot;
  renderChoiceChest();
  document.querySelector(`[data-chip-slot="${slot}"]`)?.focus({preventScroll:true});
});
document.addEventListener('input',event=>{
  if (!event.target.matches('[data-choice-chest-search]') || !choiceChestView) return;
  choiceChestView.query = event.target.value.trim();
  filterChestOptions(event.target.closest('.choice-chest-dialog'));
});

function chestWornSlots(family){
  const worn=new Set(Object.values(SAVE.girls||{}).flatMap(g=>g.chips||[]).map(chipIdentity).filter(i=>i?.family===family).map(i=>i.position));
  return '<p>当前队员已装备　'+[1,2,3,4,5,6].map(i=>i+'号'+(worn.has(i)?' ✓':' 缺')).join('　')+'</p>';
}
