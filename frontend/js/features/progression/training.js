function trainingRules() { return Store.profile?.training; }

function trainingCard(own) {
  const value = own?.training || {};
  return { grade:value.grade || 0, plus:value.plus || 0, stage:value.stage || 0, effort:value.effort || {}, skills:value.skills || {} };
}

function trainingFrame(own) {
  if (!trainingRules() || !own?.star || window.HarborAccess?.feature("training") === false) return "";
  const card = trainingCard(own), grade = trainingRules().grades[card.grade];
  return `data-break-quality="${esc(grade.id)}" data-break-plus="${card.plus}" data-card-stars="${own.star}" data-awakening="${own.awakening || 0}"`;
}

function trainingGradeTag(own) {
  if (!trainingRules() || !own?.star) return "";
  const card = trainingCard(own), grade = trainingRules().grades[card.grade];
  return `<span class="tr-grade-tag" ${typeof itemTipAttributes === "function" ? itemTipAttributes("",`${grade.name} +${card.plus} · ${own.star}星`,"卡牌突破") : ""} tabindex="0" ${trainingFrame(own)}>${esc(grade.name)} +${card.plus}</span>`;
}

function trainingBonuses(own) {
  const rules = trainingRules(), card = trainingCard(own), flat = { hp:0, atk:0, def:0, spd:0, res:0 };
  if (!rules || !own?.star) return { percent:0, flat };
  const steps = rules.grades.slice(0,card.grade).reduce((total,grade) => total + grade.max_plus + 1,card.plus);
  for (const stat of rules.effort_stats) flat[stat.id] = effortBonus(rules,stat,card.effort[stat.id] || 0);
  const a = starGrowthForOwn(own).a;
  for (const stat of Object.keys(flat)) flat[stat] *= a;
  return { percent:(steps * rules.break_percent + (typeof reformUI === "function" && reformUI() ? 3*reformBreakSteps(own) : 0))*a, flat };
}

function effortBonus(rules, stat, value) {
  if (!rules.effort_knee) return Math.floor(value/stat.step)*stat.gain;
  return Math.floor(Math.min(value,rules.effort_knee)/stat.early_step)*stat.early_gain + Math.floor(Math.max(0,value-rules.effort_knee)/stat.step)*stat.gain;
}

function effortGainBounds(stage, material, factor = 1) {
  const raw = stage.gain * material.gain_multiplier;
  const multiplier = Math.round(factor * 2000);
  const maxLoss = Math.floor(raw * material.max_loss_percent / 100);
  return {
    raw,
    min: Math.max(1, Math.floor((raw - maxLoss) * multiplier / 2000)),
    max: Math.max(1, Math.floor((raw - 1) * multiplier / 2000)),
  };
}

function effortSessionGold(rules, stage, material) {
  return (rules.effort_gold_base + stage * rules.effort_gold_step) * material.gold_multiplier;
}

function trainingQuote(id, materialID = "effort_stone") {
  const rules = trainingRules(), own = SAVE?.girls[id];
  if (!rules || !own?.star) return null;
  const card = trainingCard(own), grade = rules.grades[card.grade], nextGrade = rules.grades[card.grade+1];
  const stage = rules.effort_stages[card.stage], nextStage = rules.effort_stages[card.stage+1];
  const ink = SAVE.mats.training_ink || 0, seals = SAVE.mats.break_seal || 0;
  const stones = SAVE.mats.effort_stone || 0;
  const cross = card.plus === grade.max_plus, end = cross && !nextGrade;
  const completed = rules.grades.slice(0,card.grade).reduce((total,entry) => total + entry.max_plus + 1,card.plus);
  const cost = rules.break_cost, breakLevel = cross ? nextGrade?.level : grade.plus_levels?.[card.plus];
  const starFactors = starGrowthFactors(id);
  const breakInk = cost && Math.max(1,Math.ceil((cost.ink_base + completed*cost.ink_step + completed*(completed+1)/2)*starFactors.cost-1e-9));
  const breakSeals = cost && Math.floor((completed+1)/cost.seal_interval);
  const breakGold = cost && Math.max(1,Math.ceil((cost.gold_base + completed * cost.gold_step)*starFactors.cost-1e-9));
  const nextBreakGrade = cross ? card.grade+1 : card.grade, nextBreakPlus = cross ? 0 : card.plus+1;
  const breakTier = nextBreakGrade >= 6 ? rules.break_materials?.findLast(tier=>breakLevel>=tier.level) : null;
  const breakMaterials = breakTier?.materials || {};
  const breakMaterialsReady = Object.entries(breakMaterials).every(([id,amount]) => (SAVE.mats[id] || 0) >= amount);
  const material = rules.effort_materials?.find(item => item.id === materialID) || rules.effort_materials?.[0];
  const materialStock = SAVE.mats[material.id] || 0, materialCost = stage.ink;
  const gain = effortGainBounds(stage,material,starFactors.effort);
  const materialName = Store.profile?.items?.items?.[material.id]?.name || (material.id === "effort_advanced" ? "高级努力值" : "普通努力值");
  const effortGold = effortSessionGold(rules,card.stage,material);
  const nextEffortGold = nextStage && effortSessionGold(rules,card.stage+1,material);
  const canBreak = !!cost && !end && own.level >= breakLevel && ink >= breakInk && seals >= breakSeals && SAVE.gold >= breakGold && breakMaterialsReady;
  const full = rules.effort_stats.every(stat => (card.effort[stat.id] || 0) === stage.cap);
  const remaining = rules.effort_stats.reduce((total,stat) => total+Math.max(0,stage.cap-(card.effort[stat.id] || 0)),0);
  const batch = Math.max(0,Math.min(Math.floor(materialStock/materialCost),Math.floor(SAVE.gold/effortGold),Math.ceil(remaining/gain.min)));
  return { card, grade, nextGrade, stage, nextStage, ink, stones, seals, cross, end, breakLevel, breakInk, breakSeals, breakGold, breakMaterials, breakTier, effortGold, nextEffortGold, canBreak, full, batch, material:material.id, materialName, materialStock, materialCost, gain,
    canTrain:batch > 0, canPromote:!!nextStage && full && seals >= nextStage.seals };
}

let pendingTrainingRequest = null;

function trainingBusy() { return pendingTrainingRequest?.epoch === Store.sessionEpoch; }

function trainingSources(costs) {
  return typeof cultivationCostSources === "function" ? cultivationCostSources(costs) : "";
}

function selectEffortMaterial(id) {
  const view = currentWorkshop();
  if (view?.tab !== "effort" || !trainingRules()?.effort_materials?.some(item => item.id === id)) return;
  view.effortMaterial = id;
  paintWorkshop(`[data-effort-material="${id}"]`);
}

function selectTrainingPanel(panel) {
  const view = currentWorkshop();
  if (!["training","effort","skills"].includes(view?.tab) || !["breakthrough","effort","skills"].includes(panel)) return;
  const tab = panel === "breakthrough" ? "training" : panel;
  if (tab !== view.tab) return selectWorkshopTab(tab);
  delete view.promotedStage;
  paintWorkshop(`[data-workshop-tab="${tab}"]`);
}

async function actTraining(action, choice) {
  if (["skill_point","skill_auto","skill_buy"].includes(action)) return actTrainingSkill(action,choice);
  const view = currentWorkshop();
  if (view?.tab !== (action === "card_breakthrough" ? "training" : "effort") || trainingBusy()) return;
  const train = action === "effort_train" || action === "effort_train_max";
  const quote = trainingQuote(view.id,view.effortMaterial);
  if (!quote) return;
  const ready = {card_breakthrough:quote.canBreak, effort_train:quote.canTrain, effort_train_max:quote.canTrain, effort_promote:quote.canPromote};
  if (!Object.hasOwn(ready,action) || !ready[action] || choice !== undefined) return;
  const fields = { girl_id:view.id };
  if (train) fields.item_id = quote.material;
  return submitTrainingIntent(view,action,fields);
}

async function submitTrainingIntent(view, action, fields) {
  const token = {epoch:view.epoch};
  pendingTrainingRequest = token;
  let result;
  const previousStage = trainingCard(SAVE.girls[view.id]).stage;
  try {
    paintWorkshop();
    result = await Store.mutate(action,fields);
    if (result && action === "effort_promote" && currentWorkshop() === view && view.tab === "effort" && trainingCard(SAVE.girls[view.id]).stage === previousStage+1) view.promotedStage = previousStage+1;
  } finally {
    if (pendingTrainingRequest === token) pendingTrainingRequest = null;
    if (Store.sessionEpoch === token.epoch && Store.ready()) {
      if (result) refreshCultivationViews(view.id);
      const visible = visibleWorkshop();
      if (["training","skills","effort"].includes(visible?.dataset.tab) && (!result || visible.dataset.cultivationCard !== view.id && document.body.dataset.page !== "page-cultivation")) paintWorkshop();
    }
  }
  if (result && Store.sessionEpoch === token.epoch && Store.ready()) toast((result.drops || []).join(" · ") || "研修已确认");
}

function trainingBreakPanel(id, quote) {
  const trainingPending = trainingBusy();
  const own = SAVE.girls[id], rules = trainingRules(), { cross, end, breakLevel, breakInk, breakSeals } = quote;
  const bonuses = trainingBonuses(own);
  const needs = [["卡牌等级", own.level, breakLevel], ["研训墨", quote.ink, breakInk]];
  needs.push(["金币", SAVE.gold, quote.breakGold]);
  if (breakSeals) needs.push(["晋阶章", quote.seals, breakSeals]);
  for (const [material,amount] of Object.entries(quote.breakMaterials)) needs.push([Store.profile?.items?.items?.[material]?.name || material,SAVE.mats[material] || 0,amount]);
  const next = end ? '' : trainingGradeTag({...own,training:{...quote.card,grade:quote.card.grade+(cross?1:0),plus:cross?0:quote.card.plus+1}});
  const preview = document.querySelector('#page-cultivation.active') ? `<div class="cp-break">${trainingGradeTag(own)}${next ? '<b>→</b>' + next : ''}</div>` : '';
  return `<section class="tr-panel">${preview}<h4>卡牌突破 ${trainingGradeTag(own)}</h4><p>生命、双攻、双防 +${bonuses.percent}%</p>${typeof reformUI === "function" && reformUI() ? `<p>绯红+1起每5级开放一档，并额外增加3个百分点；速度、暴击、暴伤、命中、抵抗同步获得该段额外比例。当前额外比例 ${Number((3*reformBreakSteps(own)*starGrowthForOwn(own).b).toFixed(3))}%。</p>` : ""}${end ? '<b>已达最高突破</b>' : !rules.break_cost ? '<p>请更新服务端突破规则。</p>' : `<dl class="tr-cost" data-break-cost>${needs.map(([label,stock,needed]) => `<div><dt>${esc(label)}</dt><dd>${stock} / ${needed} <small>${stock < needed ? `还差 ${needed-stock}` : '已满足'}</small></dd></div>`).join('')}</dl>${trainingSources({training_ink:breakInk,break_seal:breakSeals,gold:quote.breakGold,...quote.breakMaterials})}<button type="button" class="ws-command" data-training-action="card_breakthrough" ${quote.canBreak && !trainingPending ? '' : 'disabled'} onclick="actTraining('card_breakthrough')">${trainingPending ? '结算中…' : cross ? '突破升色' : '突破 +1'}</button>`}</section>`;
}

function trainingEffortPanel(view, quote) {
  const trainingPending = trainingBusy();
  const rules = trainingRules(), {card, stage, nextStage} = quote;
  const floor = rules.effort_stages[card.stage-1]?.cap || 0;
  if (view.promotedStage === card.stage && card.stage > 0) return `<section class="tr-chapter" data-effort-arrival aria-live="polite"><small>努力研修 · 晋段成功</small><h4>${esc(stage.name)}</h4><p>五项各 ${floor} 点已继承，本阶段单项上限 <b>${stage.cap}</b>。</p><button type="button" class="ws-command" autofocus onclick="selectTrainingPanel('effort')">开始本阶段训练</button></section>`;
  const factors = starGrowthFactors(view.id);
  const late = Math.max(0,card.stage-11);
  const name = esc(quote.materialName);
  return `<section class="tr-panel"><h4>努力值 · ${esc(stage.name)}</h4>
    <div class="tr-budget" data-effort-budget><b>第 ${card.stage+1} / ${rules.effort_stages.length} 阶 · 单项最终上限 ${rules.effort_stages.at(-1).cap} 点</b>
      ${typeof reformUI === "function" && reformUI() ? `<span>第 12 阶后，每晋一阶生命、双攻、双防 +1%，速度与抵抗 +0.2%。当前累计 +${late}%／+${(late/5).toFixed(1)}%。</span>` : ""}
      <small>每日训练不限次数。点数随机分配给未满属性，五项全满后停止，溢出点数不保留。</small>
    </div>
    <div class="tr-effort-materials" aria-label="努力材料">${rules.effort_materials.map(item => {
      const gain = effortGainBounds(stage,item,factors.effort);
      const gold = effortSessionGold(rules,card.stage,item);
      return `<button type="button" class="ws-command" data-effort-material="${item.id}" aria-pressed="${quote.material === item.id}" onclick="selectEffortMaterial('${item.id}')">${esc(Store.profile.items?.items?.[item.id]?.name || item.id)} · 持有 ${SAVE.mats[item.id] || 0}<small>每次 +${gain.min}–${gain.max} · 损耗上限 ${item.max_loss_percent}%</small><small>消耗 ${stage.ink} 份 · ${gold.toLocaleString("zh-CN")} 金币</small></button>`;
    }).join("")}</div>
    <div class="tr-effort">${rules.effort_stats.map(stat => {
    const value = card.effort[stat.id] || 0;
    return `<div data-effort-stat="${stat.id}"><b>${typeof cultivationIcon==='function'?cultivationIcon(stat.id):''}${esc(stat.name)}</b><progress aria-label="${esc(stat.name)}阶段进度" max="${stage.cap-floor}" value="${value-floor}"></progress><span>${value}/${stage.cap}</span><small>实战 +${Number((effortBonus(rules,stat,value)*factors.a).toFixed(3))}</small></div>`;
  }).join("")}</div>
    ${quote.canTrain ? `<p data-effort-batch>一键最多消耗 ${quote.batch*quote.materialCost} 份${name}、${(quote.batch*quote.effortGold).toLocaleString("zh-CN")} 金币，按实际次数扣费。</p>` : ""}
    ${quote.full ? "" : trainingSources({[quote.material]:quote.materialCost,gold:quote.effortGold})}
    <div class="tr-effort-actions"><button type="button" class="ws-command" data-training-action="effort_train" ${quote.canTrain && !trainingPending ? "" : "disabled"} onclick="actTraining('effort_train')">培养 1 次</button><button type="button" class="ws-command" data-training-action="effort_train_max" ${quote.canTrain && !trainingPending ? "" : "disabled"} onclick="actTraining('effort_train_max')">一键培养 · 最多 ${quote.batch} 次</button></div>
    <div class="tr-promote"><b>${nextStage ? `下一阶段 · ${esc(nextStage.name)}` : "最终阶段"}</b>
      <p>${nextStage ? `五项各满 ${stage.cap} 点即可晋段，保留进度，单项上限升至 ${nextStage.cap}。晋阶章 ${quote.seals}/${nextStage.seals}。下阶每次消耗 ${nextStage.ink} 份${name}、${quote.nextEffortGold.toLocaleString("zh-CN")} 金币。` : `每项努力值最高 ${stage.cap} 点。`}</p>
      ${nextStage ? trainingSources({break_seal:nextStage.seals}) : ""}<button type="button" class="ws-command" data-training-action="effort_promote" ${quote.canPromote && !trainingPending ? "" : "disabled"} onclick="actTraining('effort_promote')">${nextStage ? "晋升努力阶段" : "无下一阶段"}</button>
    </div></section>`;
}

function trainingSkillQuote(id, line) {
  const rules = trainingRules()?.skill_pool, pool = SAVE?.skill_pool, own = SAVE?.girls[id];
  if (!rules || !pool || !own?.star || !["normal","rage","passive"].includes(line)) return null;
  const learned = trainingCard(own).skills[line] || 0, effective = Math.min(learned,own.level);
  const cap = own.level, next = rules.upgrade_gold_base + rules.upgrade_gold_step*learned, gold = SAVE.gold || 0;
  let count = 0, cost = 0;
  while (count < pool.points + (SAVE.mats?.skill_credit || 0) && learned+count < cap) {
    const price = next + rules.upgrade_gold_step*count;
    if (cost+price > gold) break;
    cost += price; count++;
  }
  return {learned,effective,cap,next,count,cost};
}

function trainingCanBuy(count) {
  const rules = trainingRules()?.skill_pool, pool = SAVE?.skill_pool;
  return !!rules && !!pool && Number.isSafeInteger(count) && count >= 1 && count <= rules.capacity-pool.points && (SAVE.gold || 0) >= count*rules.buy_gold;
}

function actTrainingSkill(action, value) {
  const view = currentWorkshop();
  if (view?.tab !== "skills" || trainingBusy()) return;
  if (action === "skill_buy") {
    if (trainingCanBuy(value)) return submitTrainingIntent(view,action,{count:value});
    return;
  }
  if (!["skill_point","skill_auto"].includes(action) || !trainingSkillQuote(view.id,value)?.count) return;
  return submitTrainingIntent(view,action,{girl_id:view.id,choice:value});
}

let trainingClockTimer = null, trainingClockRequest = null, trainingClockRetry = 0;

function trainingClockLabel(pool, rules) {
  if (pool.points >= rules.capacity) return "已满 · 恢复暂停";
  const seconds = Math.max(0,Math.ceil((pool.tick_at+rules.interval_seconds*1000-Store.serverNow())/1000));
  return seconds ? `${seconds} 秒后 +1` : "正在同步恢复点数";
}

function scheduleTrainingClock() {
  if (trainingClockTimer === null) trainingClockTimer = setTimeout(updateTrainingClock,500);
}

async function updateTrainingClock() {
  trainingClockTimer = null;
  const clock = visibleWorkshop()?.querySelector('[data-skill-clock]'), view = currentWorkshop();
  const pool = SAVE?.skill_pool, rules = trainingRules()?.skill_pool;
  if (!clock || view?.tab !== "skills" || !rules || !pool) return;
  clock.textContent = trainingClockLabel(pool,rules);
  if (pool.points >= rules.capacity) return;
  const due = pool.tick_at+rules.interval_seconds*1000 <= Store.serverNow();
  if (due && document.visibilityState !== "hidden" && !trainingBusy() && !Store.mutationBusy && !trainingClockRequest && performance.now() >= trainingClockRetry) {
    const token = {epoch:view.epoch};
    trainingClockRequest = token;
    try {
      const profile = await Store.refresh();
      if (profile && Store.sessionEpoch === token.epoch && visibleWorkshop()?.querySelector('[data-skill-clock]')) paintWorkshop();
    } finally {
      if (trainingClockRequest === token) trainingClockRequest = null;
      trainingClockRetry = performance.now()+1500;
    }
  }
  scheduleTrainingClock();
}

// Training scales the original skill separately from the awakening follow-up.
function trainingBaseSkill(girl, own) {
  const selected = own.use_secondary && own.secondary ? own.secondary : {rank:own.awakening, branch:own.branch};
  const rank = selected.rank || 0;
  if (!rank) return girl.skills.skill;
  const skill = {...(girl.cultivationSkill || girl.skills.skill)};
  const role = girl.cultivationRole || girl.role;
  const targets = {focus:"enemy",sweep:"allEnemies",guard:"team",mirror:"team",purify:"team",renew:"ally",rally:"team",suppress:"enemy"};
  skill.target = targets[selected.branch] || skill.target;
  switch (selected.branch) {
    case "focus": if (role === "adps") skill.mult *= 1.6; break;
    case "sweep": skill.mult *= role === "sdps" ? .48+rank*.025 : .85; break;
    case "guard": skill.shieldMult = Math.max(1.2,skill.shieldMult || 0)*(1+rank*.1); if (rank === 3) skill.lowHPShield = .5; break;
    case "mirror": skill.shieldMult = Math.max(1.2,skill.shieldMult || 0)*.65; break;
    case "purify": if (girl.skills.skill.target === "ally") skill.healMult *= .7; if (rank === 3) skill.lowHPShield = .5; break;
    case "renew": skill.healMult *= 1.35; skill.shieldMult = .5; if (rank === 3) skill.lowHPShield = .5; break;
    case "rally": skill.shieldMult = Math.max(.5,(skill.shieldMult || 0)*.6); if (rank === 3) skill.lowHPShield = .5; break;
    case "suppress": skill.mult = 1.2+rank*.12; skill.healMult = skill.shieldMult = 0; break;
  }
  return skill;
}

function trainingSkillValues(girl, own, line, level, rules) {
  const percent = value => `${Number((value*100).toFixed(2))}%`;
  if (line === "passive") {
    const extra = Math.floor(level/rules.normal_rage_every);
    return [["普攻额外回怒",`${extra}`],["普攻回怒（未计装备）",`${(girl.skills.normal.rageGain || FORMULA.ragePerNormal)+extra}`]];
  }
  const skill = line === "normal" ? girl.skills.normal : trainingBaseSkill(girl,own);
  const boost = 1+level*(line === "normal" ? rules.normal_bps : rules.rage_bps)*starGrowthForOwn(own).a/10000;
  const rows = [["研修倍率加成",percent(boost-1)]];
  const awakened = line === 'rage' && own.awakening > 0;
  const original = girl.id === 'xs039' ? girl.skills.skill : growthRageDefinition(girl);
  const parts = awakened ? [[original,'原技'],[skill,'']] : [[line === 'rage' ? original : skill,'']];
  for (const [part,prefix] of parts) {
    for (const [key,label] of [["mult","伤害倍率"],["healMult","治疗倍率"],["shieldMult","护盾倍率"],["lowHPShield","低血护盾倍率"]]) {
      if (part[key] > 0 && !(key === "mult" && ["ally","team"].includes(part.target))) rows.push([prefix+label,percent(part[key]*boost)]);
    }
  }
  if (line === "rage") rows.push([girl.id === "xs039" ? "必杀施放回怒" : "施放回怒",`${Math.floor(level/rules.cast_refund_every)}`]);
  return rows;
}

function trainingSkillComparison(girl, own, line, learned, effective, cap, rules) {
  const next = learned < cap ? Math.min(cap,learned+1) : effective;
  const current = trainingSkillValues(girl,own,line,effective,rules), future = trainingSkillValues(girl,own,line,next,rules);
  return `<table class="tr-skill-comparison" data-skill-comparison="${line}"><thead><tr><th>属性</th><th>当前 Lv.${effective}</th><th>${learned < cap ? `升1级后 Lv.${next}` : "已达等级上限"}</th></tr></thead><tbody>${current.map(([name,value],index) => `<tr><th>${name}</th><td>${value}</td><td>${future[index][1]}</td></tr>`).join("")}</tbody></table>`;
}

function selectCultivationSkill(line) {
  const view = currentWorkshop();
  if (view?.tab !== "skills" || !["normal","rage","passive"].includes(line)) return;
  view.skillLine = line;
  const panel = visibleWorkshop()?.querySelector('.cp-skill-tabs')?.closest('.tr-skills');
  if (!panel) return;
  for (const tab of panel.querySelectorAll('[data-skill-tab]')) tab.setAttribute('aria-pressed',String(tab.dataset.skillTab === line));
  for (const sheet of panel.querySelectorAll('[data-skill-line]')) sheet.hidden = sheet.dataset.skillLine !== line;
}

function trainingSkillPanel(id) {
  const rules = trainingRules()?.skill_pool, pool = SAVE.skill_pool, girl = GIRLS_BY_ID.get(id);
  if (!rules || !pool) return `<section class="tr-panel"><h4>技能加点</h4><p>当前服务端未开放技能点池。</p></section>`;
  const busy = trainingBusy(), skill = growthSkill(id);
  if (pool.points < rules.capacity) scheduleTrainingClock();
  const names = {normal:girl.skills.normal.name,rage:skill.name,passive:"蓄势"}, own = SAVE.girls[id];
  const labels = {normal:"普攻",rage:"怒气技",passive:"被动"};
  const selected = document.querySelector('#page-cultivation.active') ? currentWorkshop()?.skillLine || "normal" : null;
  const tabs = selected ? `<nav class="cp-skill-tabs" aria-label="技能类型">${Object.entries(labels).map(([line,label]) =>
    `<button type="button" data-skill-tab="${line}" aria-pressed="${selected === line}" onclick="selectCultivationSkill('${line}')">${cultivationIcon(line)}<b>${label}</b></button>`).join("")}</nav>` : "";
  const percent = value => `${Number((value/100).toFixed(2))}%`;
  return `<section class="tr-panel tr-skills"><header class="tr-energy"><div class="tr-pool-head"><h4>共享技能点 <b data-skill-points>${pool.points}/${rules.capacity}</b></h4><span data-skill-clock>${trainingClockLabel(pool,rules)}</span></div><progress aria-label="共享技能点" value="${pool.points}" max="${rules.capacity}"></progress><small>返还凭证 ${SAVE.mats?.skill_credit || 0} 点 · 每 ${rules.interval_seconds} 秒恢复 1 点 · 金币 ${(SAVE.gold || 0).toLocaleString()}</small><div class="tr-pool-buy">${[1,5].map(count => `<button type="button" class="ws-command" data-skill-buy="${count}" ${!busy && trainingCanBuy(count) ? "" : "disabled"} onclick="actTraining('skill_buy',${count})">买 ${count} 点 · ${count*rules.buy_gold} 金币</button>`).join("")}</div></header>${tabs}<div class="tr-skill-lines">${Object.keys(names).map(line => {
    const {learned,effective,cap,next,count,cost} = trainingSkillQuote(id,line);
    const boost = line === "normal" ? `普攻倍率 +${percent(effective*rules.normal_bps*starGrowthForOwn(own).a)}` : line === "rage" ? `伤害、治疗及护盾倍率 +${percent(effective*rules.rage_bps*starGrowthForOwn(own).a)}，施放回怒 ${Math.floor(effective/rules.cast_refund_every)}` : `普攻额外回复 ${Math.floor(effective/rules.normal_rage_every)} 怒气`;
    const step = line === "normal" ? `每级 +${percent(rules.normal_bps*starGrowthForOwn(own).a)}` : line === "rage" ? `每级 +${percent(rules.rage_bps*starGrowthForOwn(own).a)}，每 ${rules.cast_refund_every} 级回怒 +1` : `每 ${rules.normal_rage_every} 级回怒 +1`;
    const description = line === "normal" ? girl.skills.normal.desc : line === "rage" ? (girl.id === "xs039" ? girl.skills.skill.desc : skill.desc) : "普攻时额外回复怒气。每达到一个回怒等级节点增加1点；未到节点的等级会保留进度。卡牌自身的被动机制不受这一项加点影响。";
    const availability = learned >= cap ? '已达当前等级上限' : !(pool.points + (SAVE.mats?.skill_credit || 0)) ? '等待技能点恢复' : !count ? `还差 ${next-(SAVE.gold || 0)} 金币` : '';
    return `<section data-skill-line="${line}"${selected && selected !== line ? " hidden" : ""}><div><small>${labels[line]}</small><h4>${esc(names[line])}</h4><div class="tr-skill-ranks">生效 Lv.<b data-skill-effective>${effective}</b> / ${cap} · 已学 <b data-skill-learned>${learned}</b></div><progress aria-label="${esc(names[line])}生效等级" value="${effective}" max="${cap || 1}"></progress><details class="cp-skill-details" open><summary>技能效果与升级对比</summary><p class="tr-skill-description" data-skill-description>${esc(description || "")}</p>${trainingSkillComparison(girl,own,line,learned,effective,cap,rules)}</details><p>${boost}</p><small>${step}</small>${line === "rage" && girl.id === "xs039" ? '<p class="tr-fixed-skill">此项提升对榫换位的切开伤害与救援治疗，并增加必杀施放回怒。必杀穿刺210%、条件追加40%、脉冲、领域与致命救助机制保持固定。</p>' : ''}</div><div class="tr-skill-actions">${learned < cap ? trainingSources({gold:next}) : ""}${availability ? `<strong>${availability}</strong>` : ''}<button type="button" class="ws-command" data-skill-up="${line}" ${count && !busy ? "" : "disabled"} onclick="actTraining('skill_point','${line}')">升 1 级 <small>${learned >= cap ? '等级受限' : `1 点 · ${next} 金币`}</small></button><button type="button" class="ws-command" data-skill-auto="${line}" ${count && !busy ? "" : "disabled"} onclick="actTraining('skill_auto','${line}')">${count ? `自动升至 Lv.${learned+count}` : '自动升级'} <small>${count} 点 · ${cost} 金币</small></button></div></section>`;
  }).join("")}</div>${girl.id === "xs039" ? `<div class="tr-fixed-skill"><h4>独立技能与固有机制</h4>${(girl.atlas?.skills || []).filter(entry => entry.id !== "xs039-skill-1").map(entry => `<details><summary>${esc(entry.name)} · 固定机制</summary><p class="tr-skill-description">${esc(entry.text || entry.description || "")}</p></details>`).join("")}</div>` : ""}<small>倍率为技能基础系数与研修加成；实战还会计算角色属性、装备、状态和目标防御。自动升只使用已有技能点，不代购。</small></section>`;
}

function trainingSheet(view, girl) {
  let panel;
  if (view.tab === "skills") panel = trainingSkillPanel(girl.id);
  else {
    const quote = trainingQuote(girl.id,view.effortMaterial);
    panel = view.tab === "effort" ? trainingEffortPanel(view,quote) : trainingBreakPanel(girl.id,quote);
  }
  return `<div class="tr-sheet" data-training-sheet="${girl.id}"><div class="ws-paper">${panel}</div></div>`;
}
