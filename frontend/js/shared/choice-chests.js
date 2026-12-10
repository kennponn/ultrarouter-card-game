/* The server fixes chest quality and owns inventory, reward generation and spending. */
let choiceChestView = null, choiceChestPending = null;

function choiceChestSpec(id) {
  const item = Store.profile?.items?.items?.[id];
  const spec = item?.choice_chest;
  if (spec?.kind === 'cards' && Array.isArray(spec.choices)) {
    const rarity = {s_choice_chest:'S', sr_choice_chest:'SR', ssr_choice_chest:'SSR'}[id];
    const eligible = new Set(GIRLS.filter(g => g.rarity === rarity && (rarity === 'SR' || !g.sources?.includes('world'))).map(g => g.id));
    const choices = spec.choices.filter(key => eligible.has(key));
    return choices.length ? {...spec,item,choices,rarity} : null;
  }
  if (spec?.kind === 'materials' && id === 'cultivation_choice_chest' && Array.isArray(spec.choices)) {
    const choices = spec.choices.filter(key => key === 'marks' || Store.profile.items.items[key] && !Store.profile.items.items[key].choice_chest);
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
    const girl = GIRLS.find(g => g.id === choice);
    const own = SAVE.girls?.[choice];
    return {id:choice,name:girl.name,portrait:girl.img,detail:own?.star ? `整卡 ×1 · 已拥有，转为同卡碎片 ×${RARITY[girl.rarity].shardToUnlock}` : '整卡 ×1 · 解锁此伙伴'};
  }
  if (spec.kind === 'materials') {
    const info = itemInfo(choice);
    return {id:choice,name:info.name,quality:info.quality,detail:Store.profile.items.items[choice]?.use || '用于角色觉醒，每份增加1枚契约印。'};
  }
  const family = (spec.rules.families || spec.rules.templates)[choice];
  let id, detail;
  if (spec.kind === 'gems') {
    const gem = gemTemplate(choice, spec.item.quality);
    id = gemKey(gem);
    detail = gemEffectText(gemBonuses(gem).flat, true);
  } else if (spec.kind === 'chips') {
    const chip = chipTemplate(choice, spec.item.quality, slot);
    id = chipKey(chip);
    detail = chipText(chipFlat(chip));
  } else {
    // Preview the template; the server creates its real sealed/rolled identity.
    id = `curio_${choice}`;
    detail = CURIO_KINDS[family.kind] || '奇物';
  }
  return {id, name:family.name, detail};
}

function openChoiceChest(id) {
  if (!requireGame()) return;
  if (choiceChestPending?.epoch === Store.sessionEpoch) return toast('正在开启宝箱，请稍候');
  const spec = choiceChestSpec(id);
  if (!spec) return toast('此宝箱暂不可用');
  choiceChestView = {id,choice:'',slot:1,quantity:1,query:'',epoch:Store.sessionEpoch};
  renderChoiceChest();
}

function renderChoiceChest() {
  const view = choiceChestView, spec = view && choiceChestSpec(view.id);
  if (!spec || view.epoch !== Store.sessionEpoch) return;
  const count = SAVE.mats?.[view.id] || 0, selected = spec.choices.includes(view.choice);
  const option = selected ? choiceChestOption(spec, view.choice, view.slot) : null;
  const cards = spec.kind === 'cards', materials = spec.kind === 'materials', searchable = cards || materials;
  const spent = materials ? view.quantity : 1;
  const confirmText = count > 0 ? `确认自选 · 消耗 ${spent} 个${materials?'礼包':'宝箱'}` : '暂无宝箱';
  showModal(`<h3>${esc(spec.item.name)}</h3><section class="choice-chest-dialog" data-choice-chest-id="${esc(view.id)}">
    <header class="choice-chest-intro">${itemIcon(view.id)}<div><b>${cards?`自选 ${spec.rarity} 整卡 ×1`:materials?'每个礼包自选 1 份培养材料':`自选一件 · ${esc(ITEM_QUALITY_NAMES[spec.item.quality])}品质`}</b><p>持有 ${count} 个</p><small>${cards?esc(spec.item.effect):materials?'支持批量选择同一种材料，确认后直接入库。':`初始等级 1、阶位 1${spec.kind==='gems'?' · 倾向与附词按现有规则生成':spec.kind==='curios'?' · 封印与词条按现有规则生成':''}`}</small></div></header>
    ${spec.kind==='chips'?`<label class="choice-chest-slot">芯片位置<select data-choice-chest-slot aria-label="选择芯片位置">${Array.from({length:6},(_,i)=>`<option value="${i+1}" ${view.slot===i+1?'selected':''}>${i+1} 号位</option>`).join('')}</select></label>`:''}
    ${materials?`<label class="choice-chest-search">开启数量<input type="number" data-choice-chest-quantity min="1" max="${Math.max(1,Math.min(1000,count))}" step="1" value="${view.quantity}" aria-label="开启礼包数量"></label>`:''}
    <p class="choice-chest-hint">请选择想要的${({gems:'宝石',chips:'芯片系列',curios:'奇物',cards:`${spec.rarity} 伙伴整卡`,materials:'培养材料'})[spec.kind]}，确认后领取。${searchable?`共 ${spec.choices.length} 种可选。`:''}</p>
    ${searchable?`<label class="choice-chest-search">${cards?'查找伙伴':'查找材料'}<input type="search" data-choice-chest-search value="${esc(view.query)}" placeholder="输入名称或编号" autocomplete="off"></label>`:''}
    <div class="choice-chest-options" role="group" aria-label="同品质自选物品">${spec.choices.map(choice=>{
      const option = choiceChestOption(spec,choice,view.slot);
      const hidden = searchable && view.query && !`${choice} ${option.name}`.toLocaleLowerCase().includes(view.query.toLocaleLowerCase());
      return `<button type="button" data-choice-chest-option="${esc(choice)}" aria-pressed="${view.choice===choice}" class="${view.choice===choice?'is-selected':''}" ${hidden?'hidden':''}>${cards?`<img class="choice-chest-card-portrait" src="${esc(option.portrait)}" alt="" loading="lazy">`:itemIcon(option.id,{name:option.name,quality:option.quality || spec.item.quality,shape:spec.kind==='curios'?option.id:undefined}).replace(/ tabindex="0"/g,'')}<span><b>${esc(option.name)}</b><small>${esc(option.detail)}</small></span></button>`;
    }).join('')}</div>
    ${searchable?'<p data-choice-chest-empty hidden>没有找到对应选项，请换个名称搜索。</p>':''}
    <footer class="choice-chest-footer"><p aria-live="polite">${option?`已选择：${esc(option.name)}${spec.kind==='chips'?` · ${view.slot}号位`:''} · ${cards?esc(option.detail):materials?`×${spent}`:esc(ITEM_QUALITY_NAMES[spec.item.quality])}`:'选择物品后可确认开启'}</p><div class="modal-btns"><button type="button" class="gbtn" onclick="closeModal()">暂不开启</button><button type="button" class="gbtn gbtn-gold" data-choice-chest-confirm ${selected&&count>=spent?'':'disabled'}>${confirmText}</button></div></footer>
  </section>`);
}

async function confirmChoiceChest() {
  const view = choiceChestView, spec = view && choiceChestSpec(view.id);
  if (!requireGame() || !spec || view.epoch !== Store.sessionEpoch || choiceChestPending?.epoch === Store.sessionEpoch) return;
  if (!spec.choices.includes(view.choice) || (SAVE.mats?.[view.id] || 0) < 1) return;
  const dialog = document.querySelector('.choice-chest-dialog');
  if (!dialog || dialog.dataset.choiceChestId !== view.id) return;
  const request = {epoch:Store.sessionEpoch,dialog};
  const fields = {item_id:view.id,choice:view.choice};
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
    if (!result || !Store.ready() || request.epoch !== Store.sessionEpoch) return;
    if (typeof renderBag === 'function') renderBag();
    if (typeof renderTopbar === 'function') renderTopbar();
    if (!dialog.isConnected || document.getElementById('modal-mask').classList.contains('hidden')) return;
    const loot = result.artifact_loot || [];
    const cards = (result.results || []).map(pull => {
      const girl = GIRLS.find(g=>g.id===pull.girl_id);
      if (!girl) return '';
      return pull.shards > 0 ? itemToken('shard:'+girl.id,pull.shards) : `<img class="choice-chest-card-portrait" src="${esc(girl.img)}" alt="${esc(girl.name)}整卡">`;
    }).join('');
    showModal(`<h3>自选宝箱已开启</h3><section class="choice-chest-result"><div class="choice-chest-loot">${loot.map(item=>itemToken(item.item_id,item.quantity)).join('')}${cards}</div><p>${esc((result.drops||[]).join(' · ') || '物品已放入背包')}</p><small>剩余 ${SAVE.mats?.[view.id] || 0} 个${esc(spec.item.name)}</small><div class="modal-btns">${(SAVE.mats?.[view.id]||0)>0?`<button type="button" class="gbtn gbtn-gold" data-choice-chest-open="${esc(view.id)}">继续自选</button>`:''}<button type="button" class="gbtn" onclick="closeModal()">收下物品</button></div></section>`);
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
      button.textContent = `确认自选 · 消耗 ${spent} 个${spec.kind==='materials'?'礼包':'宝箱'}`;
    }
  }
}

document.addEventListener('click',event=>{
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
  if (event.target.matches('[data-choice-chest-quantity]') && choiceChestView && choiceChestPending?.epoch !== Store.sessionEpoch) {
    const quantity = Number(event.target.value);
    if (Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= Math.min(1000,SAVE.mats?.[choiceChestView.id] || 0)) choiceChestView.quantity = quantity;
    // Keep the confirmation button mounted when changing quantity on blur.
    const view = choiceChestView, spec = choiceChestSpec(view.id), dialog = event.target.closest('.choice-chest-dialog');
    event.target.value = view.quantity;
    const selected = spec?.choices.includes(view.choice), button = dialog.querySelector('[data-choice-chest-confirm]');
    button.disabled = !selected || (SAVE.mats?.[view.id] || 0) < view.quantity;
    button.textContent = `确认自选 · 消耗 ${view.quantity} 个礼包`;
    if (selected) dialog.querySelector('.choice-chest-footer p').textContent = `已选择：${choiceChestOption(spec,view.choice).name} · ×${view.quantity}`;
    return;
  }
  if (!event.target.matches('[data-choice-chest-slot]') || !choiceChestView || choiceChestPending?.epoch === Store.sessionEpoch) return;
  const slot = Number(event.target.value);
  if (!Number.isInteger(slot) || slot<1 || slot>6) return;
  choiceChestView.slot = slot;
  renderChoiceChest();
  document.querySelector('[data-choice-chest-slot]')?.focus({preventScroll:true});
});
document.addEventListener('input',event=>{
  if (!event.target.matches('[data-choice-chest-search]') || !choiceChestView) return;
  choiceChestView.query = event.target.value.trim();
  const dialog = event.target.closest('.choice-chest-dialog'), query = choiceChestView.query.toLocaleLowerCase();
  const options = [...dialog.querySelectorAll('[data-choice-chest-option]')];
  for (const option of options) option.hidden = !`${option.dataset.choiceChestOption} ${option.querySelector('b').textContent}`.toLocaleLowerCase().includes(query);
  dialog.querySelector('[data-choice-chest-empty]').hidden = options.some(option=>!option.hidden);
});
