const CARRY_EFFECTS = {
  rage: value => `开场怒气 +${value}`, rage_gain: value => `每次普攻额外回怒 ${value}`,
  skill: value => `怒气技伤害倍率 +${value}%`, heal: value => `主动治疗与技能护盾 +${value}%`,
  shield: value => `开场护盾：最大生命的 ${value}%`, counter: value => `受伤存活时反震自身防御的 ${value}%`,
  leech: value => `吸取实际生命伤害的 ${value}%`,
};

let carryPending = null;

function carryName(id) { return atelierItem(id)?.name || id; }
function carryEffect(effect) { return CARRY_EFFECTS[effect.stat](effect.value); }
function carryLevel(xp) { return Math.max(1, (Store.profile?.carry?.level_xp || [0]).filter(threshold => threshold <= xp).length); }

function carryFusionStock(id){
  return Math.max(0,(SAVE.carry_inventory?.[id]||0)-Object.values(SAVE.carry_stored_xp?.[id]||{}).reduce((n,value)=>n+value,0));
}

function selectCarryFusion(quality){
  const view=currentWorkshop();if(view?.tab!=='carry'||!Store.profile.carry.fusion?.tiers[quality])return;
  view.carryFusionQuality=quality;paintWorkshop();
}

function carryFusionPanel(){
  const view=currentWorkshop(),rules=Store.profile.carry.fusion;if(!rules?.tiers||!view)return '';
  const quality=view.carryFusionQuality||Object.keys(rules.tiers)[0],tier=rules.tiers[quality];
  const ids=Object.keys(Store.profile.carry.items).filter(id=>atelierItem(id)?.quality===quality),stock=ids.reduce((n,id)=>n+carryFusionStock(id),0);
  return `<section class="carry-fusion ws-paper"><h4>藏具合成 <small>${rules.copies} 合 1 · 必得更高品质</small></h4><p>重复制作的藏具可用作合成材料。只消耗未佩戴、未强化的库存，成品为 Lv.1；现有强化件与佩戴件保留。</p><label>材料品质<select data-carry-fusion-quality onchange="selectCarryFusion(this.value)">${Object.keys(rules.tiers).map(key=>`<option value="${key}" ${key===quality?'selected':''}>${esc(Store.profile.items.qualities[key].name)}</option>`).join('')}</select></label><div class="carry-fusion-materials">${ids.map(id=>`<label>${atelierIcon(id)}<span>${esc(carryName(id))}<small>可用 ${carryFusionStock(id)} 件</small></span><input aria-label="${esc(carryName(id))}投入数量" type="number" min="0" max="${Math.min(rules.copies,carryFusionStock(id))}" value="0" data-carry-fusion="${id}" oninput="updateCarryFusionQuote()"></label>`).join('')}</div><p>产出预览 · ${tier.outputs.length===1?'固定结果':'每件等概率'}</p><div class="carry-fusion-outputs">${tier.outputs.map(id=>`<span>${atelierIcon(id)}<b>${esc(carryName(id))}</b><small>${esc(Store.profile.items.qualities[atelierItem(id).quality].name)} · ${(100/tier.outputs.length).toFixed(0)}%</small></span>`).join('')}</div><p data-carry-fusion-summary>已选 0 / ${rules.copies} 件 · ${tier.gold} 金币（持有 ${SAVE.gold}）${stock<rules.copies?' · 可用藏具不足':''}</p><button type="button" class="ws-command" data-carry-fuse disabled onclick="fuseCarryObjects()">确认合成</button></section>`;
}

function carryFusionSelection(){
  const view=currentWorkshop(),rules=Store.profile?.carry?.fusion,quality=document.querySelector('[data-carry-fusion-quality]')?.value,tier=rules?.tiers[quality];
  if(view?.tab!=='carry'||!tier)return null;
  const materials={};let count=0;
  for(const input of document.querySelectorAll('[data-carry-fusion]')){
    const n=Number(input.value),id=input.dataset.carryFusion;
    if(!Number.isSafeInteger(n)||n<0||n>carryFusionStock(id)||atelierItem(id)?.quality!==quality)return null;
    if(n){materials[id]=n;count+=n;}
  }
  return {materials,count,quality,tier,ready:count===rules.copies&&SAVE.gold>=tier.gold};
}

function updateCarryFusionQuote(){
  const selected=carryFusionSelection(),button=document.querySelector('[data-carry-fuse]'),label=document.querySelector('[data-carry-fusion-summary]');
  if(button)button.disabled=!selected?.ready||carryPending?.epoch===Store.sessionEpoch;
  if(label)label.textContent=selected?`已选 ${selected.count} / ${Store.profile.carry.fusion.copies} 件 · ${selected.tier.gold} 金币（持有 ${SAVE.gold}）`:'请输入有效数量';
}

async function fuseCarryObjects(){
  const view=currentWorkshop(),selection=carryFusionSelection();
  if(!selection?.ready||carryPending?.epoch===Store.sessionEpoch)return;
  if(!await window.workshopConfirm(`消耗${Object.entries(selection.materials).map(([id,n])=>`${carryName(id)} ×${n}`).join('、')}与 ${selection.tier.gold} 金币，获得更高品质藏具。确认合成？`))return;
  const pending={epoch:view.epoch},before={...SAVE.carry_inventory};carryPending=pending;updateCarryFusionQuote();
  try{
    const result=await Store.mutate('carry_fuse',{choice:selection.quality,materials:selection.materials});
    if(!result||view.epoch!==Store.sessionEpoch||!Store.ready())return;
    const created=selection.tier.outputs.find(id=>(SAVE.carry_inventory[id]||0)>(before[id]||0));if(created)view.carryChoice=created;
    refreshCultivationViews(view.id);toast((result.drops||[]).join(' · ')||'藏具合成完成');
  }finally{if(carryPending===pending)carryPending=null;if(currentWorkshop()===view)updateCarryFusionQuote();}
}

function carryEnhancement(girlId, id) {
  const rules = Store.profile.carry, own = SAVE.girls[girlId];
  if (!rules.stones || !rules.level_xp || own.carry !== id) return "";
  const xp = own.carry_xp || 0, level = carryLevel(xp), goal = rules.level_xp[level], capacity = rules.level_xp.at(-1)-xp;
  return `<section class="carry-resonance"><h4>藏具强化 · Lv.${level} / ${rules.level_xp.length}</h4><p>${goal ? `累计经验 ${xp} / ${goal}；每升一级，主属性再加一档。` : "已满级"} 等级跟随此件藏具；同名库存优先佩戴经验最高的一件。</p>${Object.entries(rules.stones).filter(([stone]) => /^[a-z_]+$/.test(stone)).map(([stone,value]) => `<button type="button" class="ws-command" data-carry-stone="${stone}" onclick="enhanceCarryObject('${stone}')" ${goal && SAVE.mats[stone] > 0 && !carryPending ? "" : "disabled"}>${esc(carryName(stone))} · +${Math.min(value,capacity)} 经验（${SAVE.mats[stone] || 0}）</button>`).join("")}</section>`;
}

async function enhanceCarryObject(stone) {
  const view = currentWorkshop();
  if (view?.tab !== "carry" || carryPending || !Object.hasOwn(Store.profile.carry.stones || {}, stone)) return;
  const quote = carryQuote(view.id, view.carryChoice);
  if (!quote || quote.own.carry !== quote.id || !(SAVE.mats[stone] > 0)) return;
  const token = {epoch:view.epoch};
  carryPending = token;
  let result;
  try {
    paintWorkshop();
    result = await Store.mutate("carry_enhance", {girl_id:view.id, item_id:stone});
  } finally {
    if (carryPending === token) carryPending = null;
    if (Store.ready() && token.epoch === Store.sessionEpoch && currentWorkshop() === view) {
      if (result) refreshCultivationViews(view.id);
      else paintWorkshop();
    }
  }
  if (result && token.epoch === Store.sessionEpoch) toast((result.drops || []).join(" · "));
}

function carryQuote(girlId, choice) {
  const rules = Store.profile?.carry, own = SAVE.girls[girlId];
  if (!rules || !own?.star) return null;
  const id = Object.hasOwn(rules.items, choice) ? choice : own.carry || Object.keys(rules.items)[0];
  const item = rules.items[id], count = SAVE.carry_inventory?.[id] || 0;
  const recipe = Object.entries(item.recipe).map(([key, cost]) => ({ key, cost, have: SAVE.mats[key] || 0 }));
  const contributors = SAVE.squad.filter(member => rules.items[SAVE.girls[member]?.carry]?.set === item.set);
  const worn = Object.values(SAVE.girls).filter(entry => entry.carry === id).length;
  return { id, item, own, count, recipe, set:rules.sets[item.set], worn, contributors,
    distinct:new Set(contributors.map(member => SAVE.girls[member].carry)).size,
    wearerActive:contributors.includes(girlId), craft:recipe.every(line => line.have >= line.cost) && count + worn < 1e9,
    equip:count > 0 && own.carry !== id, remove:Boolean(own.carry) };
}

function selectCarryObject(id) {
  const view = currentWorkshop();
  if (!view || view.tab !== "carry" || !Object.hasOwn(Store.profile?.carry?.items || {}, id)) return;
  view.carryChoice = id;
  paintWorkshop(`[data-carry-object="${id}"]`);
}

async function carryWorkshopAction(action) {
  const view = currentWorkshop();
  if (view?.tab !== "carry" || carryPending?.epoch === view.epoch) return;
  const quote = carryQuote(view.id, view.carryChoice);
  if (!quote || !["carry_craft", "carry_equip", "carry_remove"].includes(action) || !quote[action.slice(6)]) return;
  const fields = action === "carry_craft" ? { item_id:quote.id } : action === "carry_equip" ? { girl_id:view.id, item_id:quote.id } : { girl_id:view.id };
  const token = { epoch:view.epoch };
  carryPending = token;
  let result;
  try {
    paintWorkshop();
    result = await Store.mutate(action, fields);
  } finally {
    if (carryPending === token) carryPending = null;
    if (Store.ready() && Store.sessionEpoch === token.epoch) {
      if (result) refreshCultivationViews(view.id);
      if (currentWorkshop()?.tab === "carry" && visibleWorkshop() && (!result || currentWorkshop().id !== view.id)) paintWorkshop();
    }
  }
  if (result && Store.ready() && Store.sessionEpoch === token.epoch) toast((result.drops || []).join(" · ") || "随身藏具已更新");
}

function carryWorkshopPanel(girlId, choice) {
  if (typeof carryCleanWorkshopPanel === "function") return carryCleanWorkshopPanel(girlId, choice);
  const rules = Store.profile.carry, quote = carryQuote(girlId, choice);
  if (!quote) return "";
  const { id, item, own, count, recipe, set, distinct, wearerActive } = quote;
  const grade = Store.profile.items.qualities[atelierItem(id).quality];
  const button = (action, label) => `<button type="button" class="ws-command" data-carry-action="carry_${action}" onclick="carryWorkshopAction('carry_${action}')" ${quote[action] && carryPending?.epoch !== Store.sessionEpoch ? "" : "disabled"}>${label}</button>`;
  return `<div class="carry-folio"><section class="carry-case"><small class="ws-kicker">随行匣 / 06</small><h4>行旅藏具</h4>${Object.entries(rules.sets).map(([family, group]) => `<fieldset><legend>${esc(group.name)}</legend><div>${Object.entries(rules.items).filter(([, piece]) => piece.set === family).map(([key]) => `<button type="button" data-carry-object="${key}" aria-pressed="${key === id}" onclick="selectCarryObject('${key}')">${atelierIcon(key)}<b>${esc(carryName(key))}</b><small>${own.carry === key ? "本卡携带" : `库存 ${SAVE.carry_inventory?.[key] || 0}`}</small></button>`).join("")}</div></fieldset>`).join("")}</section>
    <section class="carry-exhibit" style="--carry-accent:${grade.color}"><small>FIELD KIT · 随身一席</small><div class="carry-astrolabe">${atelierIcon(id)}</div><p class="carry-grade">${esc(grade.name)}</p><h4>${esc(carryName(id))}</h4><p>${esc(set.name)} / ${esc(workshopEffect({...item,value:item.value+(own.carry === id ? carryLevel(own.carry_xp || 0)-1 : 0)}))}</p><strong>${esc(carryEffect(item.effect))}</strong><footer>当前佩戴：${own.carry ? esc(carryName(own.carry)) : "空位"} · 未装备 ${count} 件</footer>${carryEnhancement(girlId,id)}</section>
    <section class="carry-log"><small class="ws-kicker">配方 / 制作一件</small><div class="carry-recipe">${recipe.map(({key, cost, have}) => `<div class="${have >= cost ? "has-stock" : ""}">${atelierIcon(key)}<b>${esc(carryName(key))}</b><span>${have} / ${cost}</span></div>`).join("")}</div><div class="ws-actions">${button("craft","制作一件")}${button("equip", own.carry ? "替换佩戴" : "佩戴")}${button("remove","卸下藏具")}</div><p class="carry-hint">每人一席。替换时旧件退回背包。行旅徽记在主线及裂隙胜利后获得。</p>
    <div class="carry-resonance"><h4>${esc(set.name)} <small>编队 ${distinct} / 3 种</small></h4><p>仅同系藏具的上阵携带者受益；相同藏具不重复计数。</p>${set.tiers.map(tier => `<div data-carry-tier="${tier.count}" class="${wearerActive && distinct >= tier.count ? "is-active" : ""}"><b>${tier.count} 种</b><span>${esc(carryEffect(tier))}</span><small>${wearerActive && distinct >= tier.count ? "本卡生效" : "未生效"}</small></div>`).join("")}</div></section></div>${carryFusionPanel()}`;
}

function openCarryFromBag(id) {
  if (!requireGame() || !Object.hasOwn(Store.profile?.carry?.items || {}, id)) return;
  showInventoryInfo(carryName(id), carryEffect(Store.profile.carry.items[id].effect), SAVE.carry_inventory?.[id] || 0);
}

function carryBag() {
  return `<div class="ws-bag-head"><h4>行旅藏具 · 未装备库存</h4></div><div class="ws-artifact-grid ws-bag-grid">${Object.entries(Store.profile.carry.items).map(([id, item]) => `<button type="button" data-bag-item="${id}" onclick="openCarryFromBag('${id}')">${atelierIcon(id)}<b>${esc(carryName(id))}</b><strong>×${SAVE.carry_inventory?.[id] || 0}</strong><small>${esc(carryEffect(item.effect))}</small></button>`).join("")}</div>`;
}
