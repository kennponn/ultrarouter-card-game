let sevenDayView = null;
let sevenDayReturn = null;
let sevenDayTimer = null;

const SEVEN_DAY_WISH_ROLES = {
  c04: '单体输出',
  c07: '防御守护',
  c16: '星蝶辅助',
  c28: '治愈支援'
};

const SEVEN_DAY_TRI_LABELS = {
  gem_choice_chest_red: { short: '宝石', name: '绯红宝石自选箱' },
  chip_choice_chest_red: { short: '芯片', name: '绯红芯片自选箱' },
  curio_choice_chest_red: { short: '奇物', name: '绯红奇物自选箱' }
};

function sevenDayCatalog() {
  const catalog=Store.profile?.seven_day;
  if (!catalog?.days || !window.HarborAccess || !Store.profile.feature_levels) return catalog || null;
  // Only project visible objectives. Progress, claims and calendar dates stay on the server.
  const open=window.HarborAccess.feature;
  const dayKeys=['upgrade','weapon','skills','gems','chips','curios','carry'];
  const supplyKeys={d1_sup2:'training',d2_sup2:'gearStar',d3_sup1:'effort',d3_sup2:'potential',d7_sup1:'sigil',d7_sup2:'rune'};
  const metricKeys={card_star:'overview',card_break:'training',gear_star_up:'gearStar',weapon_step:'weaponAwake',
    effort_sessions:'effort',effort_promote:'effort',potential_unlock:'potential',potential_up:'potential',potential_xp:'potential',
    epic_sigil_craft:'sigil',rune_up:'rune',awake_or_vigil:'vigil',trial_clears:'curios',curio_reforge_unseal:'curioReforge'};
  const caption = text => {
    if (!text) return text;
    if (!open('rune')) text=text.replaceAll('专武觉醒/铭刻','专武觉醒');
    if (!open('talent')) text=text.replaceAll('伙伴觉醒/夜巡晋阶','夜巡晋阶');
    if (!open('sigil')) text=text.replaceAll('灵印/藏具','藏具').replaceAll('灵印或藏具','藏具').replaceAll('藏具或灵印','藏具').replaceAll('藏具/灵印','藏具').replaceAll('铸印学徒','藏具学徒');
    if (!open('potential')) text=text.replaceAll('初探潜能','勤学技能');
    return text;
  };
  const days=catalog.days.filter(day=>open(dayKeys[day.day-1])).map(day=>{
    const steps=day.steps.flatMap((step,position)=>{
      const main=open(metricKeys[step.metric]), alt=step.alt_metric && open(metricKeys[step.alt_metric]);
      if(!main && !alt) return [];
      if(main && (!step.alt_metric || alt))return [{...step,position,name:caption(step.name),desc:caption(step.desc),label:caption(step.label),alt_label:caption(step.alt_label)}];
      const label=caption(main?step.label:step.alt_label);
      return [{...step,position,metric:main?step.metric:step.alt_metric,target:main?step.target:step.alt_target,
        name:label || '整备任务',label,desc:label || '完成本项整备任务',alt_metric:null,alt_label:null,alt_target:0}];
    });
    const copy={...day,steps,supplies:day.supplies?.filter(s=>open(supplyKeys[s.id]))};
    if(day.day===1 && !open('training')) copy.subtitle='伙伴升级';
    if(day.day===2 && !open('gearStar')) copy.focus_track={...day.focus_track,alt_metric:null,alt_target:0,desc:'将任意 1 件装备或专武强化至 +20'};
    if(day.day===3 && !open('potential')) {
      Object.assign(copy,{theme:'技能研习',subtitle:open('effort')?'努力值与技能':'伙伴研习',jump_target:'workshop:skills'});
      copy.focus_track={...day.focus_track,hidden:true};
      if (!open('effort')) copy.squad_track={...day.squad_track,hidden:true};
    }
    if(day.day===7 && !open('sigil')) Object.assign(copy,{theme:'藏具总检',subtitle:'随身藏具'});
    if(day.day===7) {
      copy.squad_track={...day.squad_track,desc:caption(day.squad_track.desc)};
      if(!open('sigil')) copy.focus_track={...day.focus_track,hidden:true};
      else if(!open('chips')) copy.focus_track={...day.focus_track,desc:day.focus_track.desc.replace('宝石或芯片','宝石')};
    }
    return copy;
  });
  return {...catalog,days};
}

function sevenDayGirl(girlId) {
  if (!girlId) return null;
  if (typeof GIRLS_BY_ID !== 'undefined') return GIRLS_BY_ID.get(girlId) || null;
  if (typeof GIRLS !== 'undefined' && Array.isArray(GIRLS)) {
    if (sevenDayGirl.src !== GIRLS) {
      sevenDayGirl.src = GIRLS;
      sevenDayGirl.map = new Map(GIRLS.map(girl => [girl.id, girl]));
    }
    return sevenDayGirl.map.get(girlId) || null;
  }
  return null;
}

function sevenDayUnlockedDay(state, catalog) {
  const unlockDays = catalog?.unlock_days || 7;
  const currentDay = Number(state?.current_day || 1);
  return Math.max(1, Math.min(unlockDays, currentDay));
}

function sevenDayVisible(state = SAVE?.seven_day) {
  if (!Store.ready() || !state || state.expired || state.settled || !sevenDayCatalog()?.days?.length) return false;
  const now = Store.serverNow();
  return state.version >= 2 && state.started_at > 0 && state.started_at <= now &&
    now < state.ends_at && now < state.started_at + 14 * 86400000;
}

function sevenDayTimeLeft(ms) {
  if (ms > 86400000) return Math.ceil(ms / 86400000) + ' 天';
  if (ms > 3600000) return Math.ceil(ms / 3600000) + ' 小时';
  return Math.max(1, Math.ceil(ms / 60000)) + ' 分钟';
}

function sevenDayAllStepsDoneCount(state, catalog) {
  if (!state || !catalog?.days) return 0;
  let total = 0;
  for (const dayCfg of catalog.days) {
    if (dayCfg.day > sevenDayUnlockedDay(state, catalog)) continue;
    for (const step of dayCfg.steps || []) {
      if (step.metric === 'total_steps_done') continue;
      if (state.claimed?.[step.id] || sevenDayRawTaskDone(step, state)) total += 1;
    }
  }
  return total;
}

function sevenDayRawTaskDone(task, state) {
  const metrics = state?.metrics || {};
  const primaryValue = Number(metrics[task.metric] || 0);
  const primaryTarget = Number(task.target || 1);
  if (primaryValue >= primaryTarget) return true;
  if (task.alt_metric && Number(task.alt_target || 0) > 0) {
    return Number(metrics[task.alt_metric] || 0) >= Number(task.alt_target);
  }
  return false;
}

function sevenDayTaskProgress(task, state, catalog) {
  if (task.hidden) return {cur:0,target:task.target,done:false,pct:0,useAlt:false};
  const metrics = state?.metrics || {};
  let primaryValue = Number(metrics[task.metric] || 0);
  if (task.metric === 'total_steps_done') {
    primaryValue = Math.max(primaryValue, sevenDayAllStepsDoneCount(state, catalog));
  }
  const primaryTarget = Math.max(1, Number(task.target || 1));
  const primaryRatio = Math.min(1, primaryValue / primaryTarget);

  let altValue = 0;
  let altTarget = 0;
  let altRatio = 0;
  if (task.alt_metric && Number(task.alt_target || 0) > 0) {
    altValue = Number(metrics[task.alt_metric] || 0);
    altTarget = Number(task.alt_target);
    altRatio = Math.min(1, altValue / altTarget);
  }

  const useAlt = altTarget > 0 && altRatio > primaryRatio;
  const cur = useAlt ? Math.min(altValue, altTarget) : Math.min(primaryValue, primaryTarget);
  const target = useAlt ? altTarget : primaryTarget;
  const done = primaryValue >= primaryTarget || (altTarget > 0 && altValue >= altTarget);
  const pct = Math.min(100, Math.round((cur / target) * 100));
  return { cur, target, done, pct, useAlt };
}

function sevenDayDayStepsDone(dayCfg, state, catalog) {
  let count = 0;
  for (const step of dayCfg.steps || []) {
    if (state?.claimed?.[step.id] || sevenDayTaskProgress(step, state, catalog).done) count += 1;
  }
  return count;
}

function sevenDayDayClaimableCount(dayCfg, state, catalog) {
  if (!state || state.expired || !dayCfg) return 0;
  if (dayCfg.day > sevenDayUnlockedDay(state, catalog)) return 0;
  let count = 0;
  for (const step of dayCfg.steps || []) {
    if (!state.claimed?.[step.id] && sevenDayTaskProgress(step, state, catalog).done) count += 1;
  }
  const focusDone = sevenDayTaskProgress(dayCfg.focus_track, state, catalog).done;
  const squadDone = sevenDayTaskProgress(dayCfg.squad_track, state, catalog).done;
  if (focusDone && !state.claimed?.[dayCfg.focus_track.id]) count += 1;
  if (squadDone && !state.claimed?.[dayCfg.squad_track.id]) count += 1;
  if (focusDone && squadDone && dayCfg.resonance && !state.claimed?.[dayCfg.resonance.id]) count += 1;
  return count;
}

function sevenDayTrackOrResonanceReady(dayCfg, state, catalog) {
  if (!state || state.expired || !dayCfg || dayCfg.day > sevenDayUnlockedDay(state, catalog)) return false;
  const focusDone = sevenDayTaskProgress(dayCfg.focus_track, state, catalog).done;
  const squadDone = sevenDayTaskProgress(dayCfg.squad_track, state, catalog).done;
  if (focusDone && !state.claimed?.[dayCfg.focus_track.id]) return true;
  if (squadDone && !state.claimed?.[dayCfg.squad_track.id]) return true;
  return Boolean(focusDone && squadDone && dayCfg.resonance && !state.claimed?.[dayCfg.resonance.id]);
}

function sevenDayTrialReady(dayCfg, state, catalog) {
  if (!state || state.expired || !dayCfg || dayCfg.day > sevenDayUnlockedDay(state, catalog)) return false;
  const trialState = state.trials?.[String(dayCfg.day)];
  if (trialState?.cleared) return false;
  return sevenDayDayStepsDone(dayCfg, state, catalog) >= 2;
}

function sevenDayMilestoneClaimableCount(state, catalog) {
  if (!state || state.expired || !catalog?.milestones) return 0;
  const spark = Number(state.spark || 0);
  let count = 0;
  for (const milestone of catalog.milestones) {
    if (spark >= milestone.spark && !state.claimed?.[milestone.id]) count += 1;
  }
  return count;
}

function sevenDayTotalClaimableCount(state, catalog) {
  if (!state || state.expired || !catalog) return 0;
  let total = sevenDayMilestoneClaimableCount(state, catalog);
  for (const dayCfg of catalog.days || []) {
    total += sevenDayDayClaimableCount(dayCfg, state, catalog);
  }
  return total;
}

function sevenDaySupplyClaimable(state, catalog) {
  if (!state || state.expired || !catalog) return false;
  if ((SAVE?.mats?.season_harbor_ssr || 0) > 0 || (SAVE?.mats?.red_tri_choice || 0) > 0) return true;
  const medals = Number(state.medals || 0);
  const unlocked = sevenDayUnlockedDay(state, catalog);
  for (const dayCfg of catalog.days || []) {
    if (dayCfg.day > unlocked) continue;
    for (const supply of dayCfg.supplies || []) {
      const bought = Number(state.supplies?.[supply.id] || 0);
      if (bought < supply.limit && medals >= supply.cost) return true;
    }
  }
  return false;
}

function sevenDayReady(state = SAVE?.seven_day) {
  const catalog = sevenDayCatalog();
  if (!sevenDayVisible(state)) return false;
  return sevenDayTotalClaimableCount(state, catalog) > 0;
}

function sevenDayEntry() {
  if (!sevenDayVisible()) return '';
  return `<button type="button" class="sd-entry ${sevenDayReady() ? 'claimable' : ''}" onclick="nav('page-seven-day')"><img src="assets/ui/seven-day/badge-entry.png" alt="">七日挑战</button>`;
}

function renderSevenDayBadge() {
  clearTimeout(sevenDayTimer);
  if (!sevenDayVisible()) {
    clearSevenDay();
    // HTTP Date has second precision, while account creation has milliseconds.
    const delay = Store.ready() && SAVE?.seven_day ? SAVE.seven_day.started_at - Store.serverNow() : 0;
    if (delay > 0 && delay <= 1000) {
      const epoch = Store.sessionEpoch;
      sevenDayTimer = setTimeout(() => {
        if (Store.ready() && Store.sessionEpoch === epoch) renderSevenDayBadge();
      }, delay + 20);
    }
    if (Store.ready() && document.body.dataset.page === 'page-seven-day') nav('page-home');
    return;
  }
  const state = SAVE.seven_day;
  const entry = document.querySelector('[data-nav="page-seven-day"]');
  if (entry) { entry.hidden = false; window.HarborAccess?.groups?.(); }
  const badge = document.querySelector('[data-seven-day-badge]');
  if (badge) badge.hidden = !sevenDayReady();
  const epoch = Store.sessionEpoch;
  const now = Store.serverNow();
  const refreshAt = state.next_unlock_at > now ? state.next_unlock_at : state.next_unlock_at ? now + 60000 : Infinity;
  const remaining = state.ends_at - now;
  const unit = remaining > 86400000 ? 86400000 : remaining > 3600000 ? 3600000 : 60000;
  const next = Math.min(refreshAt, state.ends_at, now + ((remaining % unit) || unit));
  sevenDayTimer = setTimeout(async () => {
    if (!Store.ready() || Store.sessionEpoch !== epoch) return;
    if (!sevenDayVisible()) return renderSevenDayBadge();
    if (state.next_unlock_at && Store.serverNow() >= state.next_unlock_at && !Store.mutationBusy) {
      await Store.refresh();
    }
    if (!Store.ready() || Store.sessionEpoch !== epoch) return;
    if (document.body.dataset.page === 'page-seven-day' && !sevenDayReturn) renderSevenDay();
    else renderSevenDayBadge();
  }, Math.max(1, next - now + 20));
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden || !Store.ready()) return;
  if (document.body.dataset.page === 'page-seven-day' && !sevenDayReturn) renderSevenDay();
  else renderSevenDayBadge();
});

function clearSevenDayReturnBar() {
  sevenDayReturn = null;
  document.querySelectorAll('.sd-return-bar').forEach(node => node.remove());
}

function mountSevenDayReturnBar(dayCfg) {
  document.querySelectorAll('.sd-return-bar').forEach(node => node.remove());
  const host = document.getElementById('app') || document.body;
  if (!host) return;
  const bar = document.createElement('div');
  bar.className = 'sd-return-bar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', '返回七日挑战');
  bar.innerHTML = `<button type="button" class="sd-return-go" data-sd-return="go"><img src="assets/ui/seven-day/badge-entry.png" alt=""><span>‹ 返回七日挑战</span></button>
    <span class="sd-return-sub">第 ${dayCfg.day} 日 · ${esc(dayCfg.theme)}</span>
    <button type="button" class="sd-return-dismiss" data-sd-return="dismiss" aria-label="收起返回条">×</button>`;
  host.append(bar);
}

function clearSevenDay() {
  clearTimeout(sevenDayTimer);
  sevenDayView = null;
  const entry = document.querySelector('[data-nav="page-seven-day"]');
  if (entry) { entry.hidden = true; window.HarborAccess?.groups?.(); }
  const badge = document.querySelector('[data-seven-day-badge]');
  if (badge) badge.hidden = true;
  clearSevenDayReturnBar();
  document.getElementById('page-seven-day')?.replaceChildren();
  document.querySelector('#festival-body .sd-entry')?.remove();
  if (document.querySelector('#modal-box .sd-dialog')) closeModal(true);
  document.getElementById('sd-loot-toast')?.remove();
}

function sevenDayState() {
  const state = SAVE.seven_day;
  const catalog = sevenDayCatalog();
  const defaultDay = catalog.days.filter(d=>d.day<=sevenDayUnlockedDay(state,catalog)).at(-1)?.day || 1;
  if (!sevenDayView || sevenDayView.epoch !== Store.sessionEpoch || sevenDayView.startDay !== state.start_day) {
    sevenDayView = {
      epoch: Store.sessionEpoch,
      startDay: state.start_day || '',
      tab: 'daily',
      day: defaultDay,
      tier: null,
      bonus: null,
      supplyDay: defaultDay,
      modal: null,
      chainOpen: false,
      wishGirl: state.wish_girl || catalog?.wishes?.[0] || 'c07',
      wishTri: state.wish_tri || catalog?.tri_choices?.[0] || 'gem_choice_chest_red',
      trialReports: {},
      busy: false
    };
  }
  const unlocked = sevenDayUnlockedDay(state, catalog);
  if (sevenDayView.supplyDay > unlocked) sevenDayView.supplyDay = unlocked;
  if (sevenDayView.supplyDay < 1) sevenDayView.supplyDay = 1;
  return sevenDayView;
}

function sevenDayItemTokens(rewards, maxCount = 4) {
  if (!rewards) return '';
  return Object.entries(rewards)
    .slice(0, maxCount)
    .map(([itemId, qty]) => itemToken(itemId, qty))
    .join('');
}

function sevenDayHeader(state, catalog, view) {
  const timeLeft = sevenDayTimeLeft(state.ends_at - Store.serverNow());
  const period = state.current_day > catalog.unlock_days ? '冲刺期' : '第 ' + state.current_day + ' 日';
  const chainPct = Number(state.chain_pct || 0);
  const spark = Number(state.spark || 0);
  const honorSpark = sevenDayGoal(state, catalog);
  const medals = Number(state.medals || 0);

  const dailyReady = (catalog.days || []).some(dayCfg => sevenDayDayClaimableCount(dayCfg, state, catalog) > 0);
  const overviewReady = sevenDayMilestoneClaimableCount(state, catalog) > 0;
  const supplyReady = sevenDaySupplyClaimable(state, catalog);

  let rightCluster = '';
  if (view.tab === 'overview') {
    rightCluster = `<span class="sd-status-pill sd-num">整备星火 <b>${spark}</b> / ${honorSpark}</span>
      <span class="sd-status-pill sd-num">剩余 ${timeLeft}</span>`;
  } else if (view.tab === 'supply') {
    rightCluster = `<span class="sd-status-pill sd-num"><img src="assets/ui/seven-day/badge-anchor-coin.png" alt="">启航整备章 <b>${medals}</b></span>
      <span class="sd-status-pill sd-num">剩余 ${timeLeft}</span>`;
  } else {
    rightCluster = `<span class="sd-status-pill sd-num">${period} · 剩余 ${timeLeft}</span>
      <button type="button" class="sd-chain-pill sd-num" data-sd="chain" aria-expanded="${view.chainOpen}"><img src="assets/ui/seven-day/badge-entry.png" alt="">整备连锁 <strong>×${100 + chainPct}%</strong></button>`;
  }

  const tabs = [
    ['daily', '每日试炼', dailyReady],
    ['overview', '七曜总览', overviewReady],
    ['supply', '整备补给', supplyReady]
  ];

  return `<header class="sd-header">
    <button type="button" class="sd-back" data-sd="back" aria-label="返回"><svg viewBox="0 0 64 44" aria-hidden="true"><defs><linearGradient id="sd-arrow" x2="0" y2="1"><stop stop-color="#fffad9"/><stop offset=".44" stop-color="#f8d590"/><stop offset=".54" stop-color="#b37a30"/><stop offset="1" stop-color="#fce8a4"/></linearGradient></defs><path fill="url(#sd-arrow)" stroke="#efcf87" d="M32 2 2 22l30 20-9-12 4-3h16q14 0 10 14 10-5 9-16c0-7-6-11-15-11H27l-4-2Z"/><path fill="none" stroke="#7e5828" d="M8 22l16-8m-16 8 16 7m-16-7h38q13 0 11 13"/></svg></button>
    <h1 class="sd-title">七日挑战 · 启航整备</h1>
    <nav class="sd-nav" aria-label="七日挑战导航">${tabs.map(([key, label, ready]) =>
      `<button type="button" data-sd="tab:${key}" class="${view.tab === key ? 'is-active ' : ''}${ready ? 'claimable' : ''}">${label}</button>`
    ).join('')}</nav>
    <div class="sd-header-right">
      ${rightCluster}
      <button type="button" class="sd-help-btn" data-sd="help" aria-label="玩法说明">?</button>
    </div>
  </header>`;
}

function sevenDayChainPopover(state, catalog, view) {
  if (!view.chainOpen || view.tab !== 'daily') return '';
  const seals = Number(state.seals || 0);
  const chainPct = Number(state.chain_pct || 0);
  const bonuses = catalog.chain_bonuses || [0, 5, 10, 15, 20, 25, 30, 30];
  const tiers = Array.from({ length: 7 }, (_, index) => {
    const sealNum = index + 1;
    const pct = Number(bonuses[sealNum] ?? 30);
    const lit = seals >= sealNum;
    const now = seals === sealNum;
    return `<div class="sd-chain-tier ${lit ? 'is-lit' : ''} ${now ? 'is-now' : ''}"><small>${sealNum}印</small><b>×${100 + pct}%</b></div>`;
  }).join('');
  return `<aside class="sd-chain-popover sd-frame" role="dialog" aria-label="整备连锁说明">
    <h3><span>整备连锁 · ×${100 + chainPct}%</span><button type="button" data-sd="chain" aria-label="关闭">×</button></h3>
    <p>每日完成任意一条双轨任务即可获得当日整备印章（当前 ${seals} / 7 印）。连锁倍率自动增幅后续每日可领材料收益，最高 ×130%。</p>
    <div class="sd-chain-tiers">${tiers}</div>
  </aside>`;
}

const SEVEN_DAY_TIERS = ['基础', '进阶', '攻坚'];
const SEVEN_DAY_NUMERALS = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
const SEVEN_DAY_EMBLEMS = ['marina/tome', 'port/hammer', 'cultivation/awakening', 'cultivation/gems', 'cultivation/chips', 'port/clock', 'cultivation/sigil_astral'];

// Go maps arrive sorted by ID. Pick the illustrated prize independently of key order.
function sevenDayPrizes(milestone) {
  const featured = {
    m100:'gear_material_box', m200:'cultivation_choice_chest', m300:'gem_xp_2',
    m450:'purple_tri_choice', m600:'limited_ticket', m700:'season_harbor_ssr',
    m900:'title_harbor_quartermaster', m1300:'purple_tri_choice', m1500:'limited_ticket'
  }[milestone.id];
  return Object.entries(milestone.rewards).sort(([a], [b]) => Number(b === featured) - Number(a === featured));
}

function sevenDayGoal(state, catalog) {
  return [catalog.core_spark, catalog.honor_spark, ...catalog.milestones.filter(m => m.spark > catalog.honor_spark).map(m => m.spark)]
    .find(value => value > state.spark) || catalog.milestones.at(-1).spark;
}

function sevenDayTierInfo(day, state, catalog) {
  return SEVEN_DAY_TIERS.map((label, i) => {
    const steps = day.steps.filter((step,index)=>Math.floor((step.position ?? index)/4)===i);
    const done = steps.filter(step => state.claimed[step.id] || sevenDayTaskProgress(step, state, catalog).done);
    return { label, steps, count: done.length, ready: done.filter(step => !state.claimed[step.id]).length };
  });
}

function sevenDayStepTarget(step, day) {
  if (step.metric === 'sigil_or_carry_craft' && window.HarborAccess?.feature('sigil') === false) return ['jump:workshop:carry','去打造'];
  if (step.metric === 'awake_or_vigil' && window.HarborAccess?.feature('talent') === false) return ['jump:duty:vigil','去夜巡'];
  if (step.metric.startsWith('trial_pct_')) return ['modal:trial', '去验兵'];
  if (step.metric === 'trial_clears') return ['missing_trial', '去补打'];
  if (step.metric === 'total_steps_done') return ['tab:overview', '看总览'];
  const dest = {
    gear_star_up:["weapon","去升星"], weapon_step:["weapon","去强化"], carry_enhance:["carry","去强化"],
    card_star: ['overview','去升星'], card_break: ['training','去突破'],
    skill_up: ['skills','升技能'], skill_girls: ['skills','升技能'], effort_sessions: ['effort','去培养'],
    effort_promote: ['effort','去晋段'], potential_unlock: ['potential','去解锁'], potential_up: ['potential','升潜能'], potential_xp: ['potential','升潜能'],
    epic_sigil_craft: ['sigil','去打造'], sigil_or_carry_craft: ['sigil','去打造'], rune_up: ['weapon','去铭纹'], awake_or_vigil: ['talent','去觉醒']
  }[step.metric];
  return dest ? ['jump:workshop:' + dest[0], dest[1]] : ['jump:' + day.jump_target, day.jump_label];
}

function sevenDayStepLabel(step, prog) {
  return (prog.useAlt ? step.alt_label : step.label) || step.desc.split('（')[0];
}

function sevenDayStepRow(step, index, day, state, catalog, locked) {
  const prog = sevenDayTaskProgress(step, state, catalog);
  const claimed = Boolean(state.claimed[step.id]);
  const ready = !locked && prog.done && !claimed;
  const [target, label] = sevenDayStepTarget(prog.useAlt ? { ...step, metric: step.alt_metric } : step, day);
  const action = ready ? 'claim:' + step.id : target;
  const text = locked ? `第${day.day}日解锁` : claimed ? '✓ 已领取' : ready ? '领取' : label;
  // Show the condition whose counter is closest to completion. Both are in details.
  const showTitle = sevenDayStepLabel(step, prog);
  const display = value => value.toLocaleString('zh-CN');
  const unit = step.metric.startsWith('trial_pct_') ? '%' : '';
  return `<article class="sd-step-card ${ready ? 'is-ready' : ''} ${claimed ? 'is-claimed' : ''}">
    <button type="button" class="sd-stage-crest" data-sd="detail:${step.id}" aria-label="查看${esc(step.name)}详情">${SEVEN_DAY_NUMERALS[index]}</button>
    <button type="button" class="sd-step-info" data-sd="detail:${step.id}" title="${esc(step.desc)}">
      <strong class="sd-step-title ${showTitle.length > 16 ? 'is-long' : ''}">${esc(showTitle)}<i>›</i></strong>
      <span class="sd-step-meta"><span class="sd-bar"><i style="width:${prog.pct}%"></i></span><b class="sd-step-count">${display(prog.cur)} / ${display(prog.target)}${unit}</b></span>
      <small>星火 +${step.spark}　整备章 +${step.medals}${step.alt_metric ? '　·  二选一 ›' : ''}</small>
    </button>
    <div class="sd-reward-row">${sevenDayItemTokens(step.rewards, 3)}</div>
    <button type="button" class="sd-step-cta ${locked || claimed ? 'sd-btn-muted' : ready ? 'sd-btn-cyan' : 'sd-btn-navy'}" ${locked || claimed ? 'disabled' : `data-sd="${esc(action)}"`}>${esc(text)}</button>
  </article>`;
}

function sevenDayDailyView(state, catalog, view) {
  const unlocked = sevenDayUnlockedDay(state, catalog);
  const day = catalog.days.find(d => d.day === view.day) || catalog.days[0];
  const locked = day.day > unlocked;
  const tiers = sevenDayTierInfo(day, state, catalog);
  const firstReady = tiers.findIndex(t => t.ready);
  const tier = tiers[view.tier]?.steps.length ? view.tier : (locked ? 0 : firstReady >= 0 ? firstReady : Math.max(0, tiers.findIndex(t => t.count < t.steps.length)));
  const done = tiers.reduce((sum, t) => sum + t.count, 0);
  const track = state.tracks?.[day.day] || 'squad';
  const rail = catalog.days.map(d => {
    const future = d.day > unlocked;
    const count = sevenDayDayClaimableCount(d, state, catalog);
    const finished = !future && sevenDayDayStepsDone(d, state, catalog) === d.steps.length;
    const note = future ? '<i class="sd-lock" aria-label="未解锁"></i>' : count ? `<span class="sd-flag">${d.day < state.current_day ? '补领' : '可领'} ${count}</span>` : finished ? '<span class="sd-check">✓</span>' : '';
    return `<button type="button" data-sd="day:${d.day}" aria-pressed="${day.day === d.day}" class="sd-day-chip ${day.day === d.day ? 'is-selected' : ''} ${future ? 'is-locked' : ''}"><small>第 ${d.day} 日</small><strong>${esc(d.theme)}</strong>${note}</button>`;
  }).join('');
  const girl = sevenDayGirl(day.guide_girl);
  const art = girl ? girl.battleImg || girl.img : 'assets/ui/seven-day/day7-fleet.png';
  const tracksReady = sevenDayTrackOrResonanceReady(day, state, catalog);
  const trackOptions = [["squad","整队轨"],["focus","精研轨"]].filter(([key]) => !day[key+"_track"].hidden);
  const trialReady = sevenDayTrialReady(day, state, catalog);
  const total = sevenDayTotalClaimableCount(state, catalog);
  const goal = sevenDayGoal(state, catalog);
  const nodes = catalog.milestones.filter(m => state.spark >= catalog.honor_spark ? m.spark >= catalog.core_spark : m.spark <= catalog.honor_spark);
  const next = nodes.findIndex(m => m.spark > state.spark);
  const last = nodes[next - 1]?.spark || 0;
  const progress = next < 0 ? 100 : 100 * Math.max(0, next - 1 + (state.spark - last) / (nodes[next].spark - last)) / (nodes.length - 1);
  const beacons = nodes.map(m => {
    const lit = state.spark >= m.spark;
    const ready = lit && !state.claimed[m.id];
    const loot = sevenDayPrizes(m).map(([id]) => id);
    const icon = m.featured || m.honor || m.spark > catalog.honor_spark
      ? loot.slice(0, m.featured ? 2 : 1).map(id => itemIcon(id)).join('')
      : '<img class="sd-lamp" src="assets/ui/seven-day/beacon-lighthouse.png" alt="">';
    return `<button type="button" data-sd="milestone:${m.id}" class="sd-beacon-node ${lit ? 'is-lit' : ''} ${ready ? 'claimable' : ''} ${m.featured ? 'is-featured' : ''}" aria-label="${m.spark} 星火 · ${esc(m.name)} ${ready ? '可领取' : lit ? '已领取' : '查看奖励'}"><span>${icon}</span><b>${m.spark}</b></button>`;
  }).join('');
  return `<nav class="sd-day-rail" aria-label="七日主题切换">${rail}</nav>
    <aside class="sd-hero-panel" data-guide="${day.day}">
      <img class="sd-hero-art ${girl ? '' : 'is-fleet'}" src="${esc(art)}" alt="${esc(girl?.name || '舰队全员')}">
      <div class="sd-hero-card sd-frame">
        <span class="sd-hero-kicker">${locked ? `第 ${day.day} 日解锁 · 预览` : `第 ${day.day} 日主题`}</span>
        <h2>${esc(day.theme)} · ${esc(day.subtitle)}</h2>
        <div class="sd-hero-actions"><button ${trackOptions.length ? "" : "hidden"} type="button" class="sd-btn-ivory ${tracksReady ? 'claimable' : ''}" data-sd="modal:tracks"><svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="20" cy="20" r="14"/><path d="M20 0 24 16 40 20 24 24 20 40 16 24 0 20 16 16Z M8 8 32 32 M8 32 32 8"/><circle cx="20" cy="20" r="4" fill="currentColor"/></svg>${trackOptions.length === 2 ? "双轨共鸣" : "整队研修"}</button>
          <button type="button" class="sd-btn-cyan ${trialReady ? 'claimable' : ''}" data-sd="modal:trial"><svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="20" cy="20" r="15"/><path d="M10 26 30 6l5-1-1 5-20 20ZM6 24l10 10m-6-4-6 6M25 22l5 4-4 4-4-5M15 19 6 10 5 5l5 1 9 9M24 34l10-10m-4 6 6 6"/></svg>实战验兵</button></div>
      </div>
    </aside>
    <section class="sd-task-panel sd-frame" aria-label="当日阶梯任务">
      <div class="sd-track-banner">
        <div class="sd-track-label">${esc(day.theme)} <b>${locked ? 0 : done} / ${day.steps.length}</b></div>
        <div class="sd-track-switch" aria-label="切换追踪">${trackOptions.map(([key, name]) => `<button type="button" data-sd="track:${key}" aria-pressed="${track === key}" ${locked ? 'disabled' : ''}>${track === key ? '✦ ' : ''}${name}</button>`).join('')}</div>
      </div>
      <nav class="sd-tiers" aria-label="任务分组">${tiers.map((t,i) => !t.steps.length ? "" : `<button type="button" data-sd="tier:${i}" class="${tier === i ? 'is-active' : ''} ${!locked && t.ready ? 'claimable' : ''}" aria-pressed="${tier === i}">${t.label}　${locked ? 0 : t.count}/${t.steps.length}</button>`).join('')}</nav>
      <div class="sd-step-list">${tiers[tier].steps.map((step,i) => sevenDayStepRow(step, tier * 4 + i, day, state, catalog, locked)).join('')}</div>
    </section>
    <footer class="sd-spark-tray sd-frame" aria-label="星火灯塔里程碑">
      <button type="button" class="sd-spark-meter" data-sd="tab:overview"><small>整备星火</small><strong>${state.spark} <span>/ ${goal}</span></strong></button>
      <div class="sd-beacon-axis" style="--nodes:${nodes.length}"><div class="sd-beacon-line"><i style="width:${progress}%"></i></div>${beacons}</div>
      <button type="button" class="sd-claim-all sd-btn-gold" data-sd="claim_all" ${total ? '' : 'disabled'}>一键领取${total ? `<small>×${total}</small>` : ''}</button>
    </footer>`;
}

function sevenDayOverviewView(state, catalog, view) {
  const unlocked = sevenDayUnlockedDay(state, catalog);
  const cards = catalog.days.map(day => {
    const locked = day.day > unlocked;
    const done = sevenDayDayStepsDone(day, state, catalog);
    const count = sevenDayDayClaimableCount(day, state, catalog);
    const full = done === day.steps.length;
    const status = locked ? '<i class="sd-lock"></i> 未解锁' : count ? `${day.day < state.current_day ? '可补领' : '可领取'} · ${count} 项` : full ? '✓ 全部完成' : '进行中';
    return `<button type="button" data-sd="goto:${day.day}" class="sd-day-card ${day.day === unlocked ? 'is-current' : ''} ${locked ? 'is-locked' : ''}">
      <span class="sd-day-card-num">第 ${day.day} 天</span><h3>${esc(day.theme)}</h3>
      <span class="sd-orb"><img src="assets/ui/module-replica/${SEVEN_DAY_EMBLEMS[day.day-1]}.webp" alt=""></span>
      <span class="sd-day-card-status">${status}</span>
      <span class="sd-day-card-icons">${Object.keys((day.steps[3] || day.steps[0]).rewards).slice(0,2).map(id=>itemIcon(id)).join('')}</span>
      <span class="sd-bar"><i style="width:${locked ? 0 : 100 * done / day.steps.length}%"></i><b>${locked ? '待开启' : `${done} / ${day.steps.length}`}</b></span>
      <img class="sd-day-beacon" src="assets/ui/seven-day/beacon-lighthouse.png" alt="">
    </button>`;
  }).join('');
  const bonus = view.bonus ?? state.spark >= catalog.honor_spark;
  const list = catalog.milestones.filter(m => bonus ? m.spark > catalog.honor_spark : m.spark <= catalog.honor_spark);
  const ready = sevenDayMilestoneClaimableCount(state, catalog);
  const milestones = list.map(m => {
    const claimed = state.claimed[m.id];
    const canClaim = !claimed && state.spark >= m.spark;
    const entries = sevenDayPrizes(m);
    const [item, qty] = entries[0];
    const labels = {
      m100: '装备礼包 ×' + qty, m200: '万能材料箱 ×' + qty, m300: '三系强化石',
      m450: '绛紫三系箱', m600: '限定召唤券 ×' + qty, m700: 'SSR 伙伴四选一 · 绯红三系自选箱', m900: '星港总整备官'
    };
    const label = labels[m.id] || m.name || itemInfo(item).name;
    return `<button type="button" data-sd="milestone:${m.id}" class="sd-ms-card ${canClaim ? 'is-ready claimable' : ''} ${claimed ? 'is-claimed' : ''} ${m.featured ? 'is-featured' : ''} ${m.honor ? 'is-honor' : ''}">
      <strong class="sd-ms-pt">${m.spark}${m.featured ? ' 点核心大奖' : m.honor ? ' 点荣誉档' : ''}</strong>
      <span class="sd-ms-loot">${entries.slice(0, m.featured || bonus ? 2 : 1).map(([id,n]) => bonus ? itemToken(id,n) : itemIcon(id)).join('')}</span>
      <span class="sd-ms-label">${claimed ? '✓ 已领取' : esc(label)}</span></button>`;
  }).join('');
  return `<div class="sd-overview-wrap">
    <section class="sd-orbit-grid" aria-label="七日主题总览">${cards}</section>
    <section class="sd-milestone-stage sd-frame ${bonus ? 'is-bonus' : ''}" aria-label="七曜终极里程碑">
      <div class="sd-section-head"><h2>${bonus ? '跨日攻坚奖励' : '七曜终极里程碑'}</h2>
        <button type="button" class="sd-btn-navy" data-sd="bonus:${bonus ? '0' : '1'}">${bonus ? '‹ 返回里程碑' : '攻坚奖励 1100 – 1500 ›'}</button></div>
      <div class="sd-milestone-row">${milestones}</div>
      <button type="button" class="sd-ms-claim sd-btn-gold" data-sd="claim_milestones" ${ready ? '' : 'disabled'}>领取里程碑</button>
    </section>
  </div>`;
}

function sevenDayModalOverlay(state, catalog, view) {
  if (!view.modal) return '';
  const unlocked = sevenDayUnlockedDay(state, catalog);
  const dayCfg = catalog.days.find(item => item.day === view.day) || catalog.days[0];
  const locked = dayCfg.day > unlocked;
  const activeTrack = state.tracks?.[String(dayCfg.day)] || 'squad';
  const focusProg = sevenDayTaskProgress(dayCfg.focus_track, state, catalog);
  const squadProg = sevenDayTaskProgress(dayCfg.squad_track, state, catalog);
  const focusClaimed = Boolean(state.claimed?.[dayCfg.focus_track.id]);
  const squadClaimed = Boolean(state.claimed?.[dayCfg.squad_track.id]);
  const resDone = focusProg.done && squadProg.done;
  const dual = !dayCfg.focus_track.hidden && !dayCfg.squad_track.hidden;
  const resClaimed = Boolean(state.claimed?.[dayCfg.resonance.id]);
  const resReady = !locked && !state.expired && resDone && !resClaimed;
  const chainPct = Number(state.chain_pct || 0);

  const renderTrackCard = (key, track, prog, claimed) => {
    if (track.hidden) return "";
    const tracked = activeTrack === key;
    const ready = !locked && !state.expired && prog.done && !claimed;
    const claimBtn = claimed
      ? '<button type="button" class="sd-btn-muted" disabled>✓ 已领取</button>'
      : ready
        ? `<button type="button" class="sd-btn-cyan" data-sd="claim:${esc(track.id)}">领取奖励</button>`
        : `<button type="button" class="sd-btn-muted" disabled>${locked ? '未解锁' : '进行中'}</button>`;
    return `<article class="sd-track-card is-${key} ${tracked ? 'is-tracked' : ''}">
      ${tracked ? '<span class="sd-track-badge">已追踪</span>' : ''}
      <div>
        <h3>${esc(track.short_title || track.title)}</h3>
        <p>${esc(track.desc)}</p>
      </div>
      <div>
        <div class="sd-track-progress">
          <span class="sd-num"><strong>${esc(track.name)}</strong><em>${prog.cur} / ${prog.target}</em></span>
          <div class="sd-bar"><i style="width:${prog.pct}%"></i></div>
        </div>
        <div class="sd-reward-row">${sevenDayItemTokens(track.rewards, 2)}</div>
        <div class="sd-track-actions">
          <button type="button" class="${tracked ? 'sd-btn-gold' : 'sd-btn-navy'}" data-sd="track:${key}" ${locked || tracked ? 'disabled' : ''}>${tracked ? '当前追踪' : '追踪此轨'}</button>
          ${claimBtn}
        </div>
      </div>
    </article>`;
  };

  const trial = dayCfg.trial;
  const trialState = state.trials?.[String(dayCfg.day)] || {};
  const stepsDone = sevenDayDayStepsDone(dayCfg, state, catalog);
  const canTrial = !locked && !state.expired && (stepsDone >= 2 || trialState.cleared);
  const gain = value => trialState.attempts && value != null ? `${value >= 0 ? '+' : ''}${(Number(value) / 10).toFixed(1)}%` : '待试锋测算';
  const atkGain = gain(trialState.atk_gain_pct);
  const defGain = gain(trialState.def_gain_pct);
  const bestDmg = Number(trialState.best_damage || trialState.last_damage || 0);
  const targetDmg = Number(trialState.target_damage || trial.target_damage || 1);
  const dmgPct = Math.min(100, Math.floor(bestDmg * 100 / targetDmg));
  const hard = dayCfg.steps.find(t => t.metric === 'trial_pct_' + dayCfg.day && t.target > 100);
  const rounds = dayCfg.day === 6 ? 4 : 3;
  const challenge = hard ? '　攻坚 ' + hard.target + '% · ' + Math.ceil(targetDmg * hard.target / 100).toLocaleString('zh-CN') : '';
  const atkBar = Math.min(100, Math.max(0, Math.round(Number(trialState.atk_gain_pct || 0) / 3)));
  const defBar = Math.min(100, Math.max(0, Math.round(Number(trialState.def_gain_pct || 0) / 3)));
  const hasReport = Boolean(view.trialReports[dayCfg.day]?.report || view.trialReports[dayCfg.day]?.activityBattle);
  const trialStatus = trialState.cleared
    ? '已首通'
    : locked
      ? `第${dayCfg.day}日解锁`
      : canTrial
        ? '可挑战'
        : `完成两项解锁 (${stepsDone}/2)`;

  return `<div class="sd-overlay" role="dialog" aria-modal="true" aria-label="双轨共鸣与实战验兵">
    <section class="sd-modal sd-frame">
      <header class="sd-modal-head">
        <h2>第 ${dayCfg.day} 日 · ${esc(dayCfg.theme)} 特色玩法</h2>
        <button type="button" class="sd-modal-close" data-sd="close_modal" aria-label="关闭弹窗">×</button>
      </header>
      <div class="sd-modal-body ${dayCfg.squad_track.hidden ? "only-trial" : dual ? "" : "one-track"}">
        <section class="sd-dual-zone">
          <div class="sd-zone-title"><span>${dual ? "双轨共鸣 · 单轨得章，双轨加奖" : "整队研修 · 完成得章"}</span></div>
          <div class="sd-track-cards">
            ${renderTrackCard('focus', dayCfg.focus_track, focusProg, focusClaimed)}
            ${renderTrackCard('squad', dayCfg.squad_track, squadProg, squadClaimed)}
          </div>
          <div class="sd-chain-connector" aria-hidden="true"><span>✦</span></div>
          <div class="sd-resonance-bar">
            <div>
              <h4>双轨共鸣</h4>
              <p>完成双轨再得 ${dayCfg.resonance.spark} 星火和 ${dayCfg.resonance.medals} 枚整备章</p>
            </div>
            <div class="sd-reward-row">${sevenDayItemTokens(dayCfg.resonance.rewards, 2)}</div>
            <div class="sd-resonance-right">
              <span class="sd-chain-pill sd-num">当前连锁 <strong>×${100 + chainPct}%</strong></span>
              ${resClaimed
                ? '<button type="button" class="sd-btn-muted" disabled>✓ 已领取</button>'
                : resReady
                  ? `<button type="button" class="sd-btn-cyan" data-sd="claim:${esc(dayCfg.resonance.id)}">领取共鸣</button>`
                  : '<button type="button" class="sd-btn-muted" disabled>双轨未满</button>'}
            </div>
          </div>
        </section>
        <section class="sd-trial-zone">
          <div class="sd-zone-title"><span>实战验兵靶场 · ${esc(trial.name)}</span><small class="sd-num">目标 ${targetDmg.toLocaleString('zh-CN')}</small></div>
          <div class="sd-trial-preview">
            <img src="assets/ui/seven-day/trial-arena.png" alt="${esc(trial.enemy_name)}">
            <div class="sd-trial-tags">
              <span class="sd-trial-tag">演武对手 · ${esc(trial.enemy_name)}</span>
              <span class="sd-trial-tag ${trialState.cleared ? 'is-clear' : ''}">${esc(trialStatus)}</span>
            </div>
            <div class="sd-trial-desc sd-sans">${rounds} 回合内累计伤害达标即可首通${challenge}</div>
          </div>
          <div class="sd-trial-metrics">
            <div class="sd-metric-row"><span>全队攻击</span><div class="sd-bar"><i style="width:${atkBar}%"></i></div><b class="sd-num">${atkGain}</b></div>
            <div class="sd-metric-row"><span>前排防御</span><div class="sd-bar"><i style="width:${defBar}%"></i></div><b class="sd-num">${defGain}</b></div>
            <div class="sd-metric-row"><span>${rounds} 回合最高伤害</span><div class="sd-bar"><i style="width:${dmgPct}%"></i></div><b class="sd-num">${bestDmg.toLocaleString('zh-CN')} / ${targetDmg.toLocaleString('zh-CN')}</b></div>
            <div class="sd-trial-free"><span>✦ 零体力消耗 · 可无限试锋</span><span class="sd-num">已试锋 ${Number(trialState.attempts || 0)} 次</span></div>
          </div>
          <div class="sd-trial-rewards">
            <span class="sd-trial-seal-tag">首通<br>+${trial.spark}星火</span>
            <div class="sd-reward-row">${sevenDayItemTokens(trial.rewards, 2)}</div>
            <span class="sd-status-pill sd-num"><img src="assets/ui/seven-day/badge-anchor-coin.png" alt="">×${dayCfg.day === 7 && state.seals >= 6 ? trial.medals * 2 : trial.medals}</span>
          </div>
          <div class="sd-trial-cta-row">
            ${hasReport ? `<button type="button" class="sd-btn-navy" data-sd="replay:${dayCfg.day}">观看战报</button>` : ''}
            <button type="button" class="${canTrial ? 'sd-btn-gold' : 'sd-btn-muted'}" data-sd="trial:${dayCfg.day}" ${canTrial ? '' : 'disabled'}>${canTrial ? (trialState.cleared ? '再次实战验兵' : '进入实战验兵') : esc(trialStatus)}</button>
          </div>
        </section>
      </div>
    </section>
  </div>`;
}

function sevenDaySupplyView(state, catalog, view) {
  const unlocked = sevenDayUnlockedDay(state, catalog);
  const supplyDayCfg = catalog.days.find(item => item.day === view.supplyDay) || catalog.days[0];
  const medals = Number(state.medals || 0);
  const spark = Number(state.spark || 0);
  const coreSpark = Number(catalog.core_spark || 700);

  const dayTabs = catalog.days
    .filter(item => item.day <= unlocked)
    .map(item => `<button type="button" data-sd="supply_day:${item.day}" class="${item.day === supplyDayCfg.day ? 'is-active' : ''}">第${item.day}日</button>`)
    .join('');

  const supplyCards = (supplyDayCfg.supplies || []).map(supply => {
    const bought = Number(state.supplies?.[supply.id] || 0);
    const left = Math.max(0, supply.limit - bought);
    const canBuy = !state.expired && left > 0 && medals >= supply.cost;
    const btnCls = !canBuy ? 'sd-btn-muted' : (supply.recommended ? 'sd-btn-gold' : 'sd-btn-cyan');
    const btnText = left <= 0 ? '已兑完' : `消耗 ${supply.cost} 章兑换`;
    return `<article class="sd-supply-card sd-frame ${supply.recommended ? 'is-rec' : ''}">
      <span class="sd-supply-tag">${esc(supply.tag || '定向补给')}</span>
      <h3>${esc(supply.name)}</h3>
      <div class="sd-reward-row">${sevenDayItemTokens(supply.rewards, 3)}</div>
      <span class="sd-supply-limit sd-num">限购 · 剩余 ${left}/${supply.limit}</span>
      <button type="button" class="sd-supply-buy ${btnCls}" data-sd="buy:${esc(supply.id)}" ${canBuy ? '' : 'disabled'}>${btnText}</button>
    </article>`;
  }).join('');

  const wishes = catalog.wishes || ['c04', 'c07', 'c16', 'c28'];
  const wishCards = wishes.map(girlId => {
    const girl = sevenDayGirl(girlId) || { id: girlId, name: girlId, img: '' };
    const owned = Boolean(SAVE?.girls?.[girlId]?.star);
    const selected = view.wishGirl === girlId;
    return `<button type="button" data-sd="wish_girl:${esc(girlId)}" class="sd-wish-card sd-frame ${selected ? 'is-selected' : ''}">
      <img src="${esc(girl.img)}" alt="${esc(girl.name)}">
      <em class="sd-wish-ssr">SSR</em>
      ${selected ? '<span class="sd-wish-check">已预选心愿</span>' : ''}
      <div class="sd-wish-meta">
        <strong>${esc(girl.name)}</strong>
        <small>${esc(SEVEN_DAY_WISH_ROLES[girlId] || '核心伙伴')}</small>
        <span class="sd-wish-owned">${owned ? '已拥有 · 重复得80碎片' : '未拥有 · 整卡解锁'}</span>
      </div>
    </button>`;
  }).join('');

  const triChoices = catalog.tri_choices || ['gem_choice_chest_red', 'chip_choice_chest_red', 'curio_choice_chest_red'];
  const availableChoices = triChoices.filter(id=>window.HarborAccess?.materialOpen(id)!==false);
  const triChips = availableChoices.map(chestId => {
    const label = SEVEN_DAY_TRI_LABELS[chestId]?.short || itemInfo(chestId).name.slice(2, 4);
    return `<button type="button" data-sd="wish_tri:${esc(chestId)}" class="${view.wishTri === chestId ? 'is-selected' : ''}">${esc(label)}</button>`;
  }).join('');

  const wishGirlObj = sevenDayGirl(view.wishGirl);
  const wishGirlName = wishGirlObj ? wishGirlObj.name : view.wishGirl;
  const wishTriName = availableChoices.includes(view.wishTri) ? SEVEN_DAY_TRI_LABELS[view.wishTri]?.name || itemInfo(view.wishTri).name : "绯红自选箱";
  const wishChanged = view.wishGirl !== state.wish_girl || view.wishTri !== state.wish_tri;
  const holdsSsrBox = (SAVE?.mats?.season_harbor_ssr || 0) > 0;
  const holdsRedTri = availableChoices.length > 0 && (SAVE?.mats?.red_tri_choice || 0) > 0;

  return `<div class="sd-supply-page">
    <section class="sd-supply-zone" aria-label="每日定向补给站">
      <div class="sd-supply-head">
        <h2>每日定向补给站 · 缺料即换</h2>
        <div class="sd-supply-days" role="tablist" aria-label="补给日切换">${dayTabs}</div>
      </div>
      <div class="sd-supply-grid"><div class="sd-supply-day sd-frame"><strong>第 <b>${supplyDayCfg.day}</b> 日</strong><span>${esc(supplyDayCfg.theme)}</span><small>整备章兑换</small></div>${supplyCards}</div>
    </section>
    <section class="sd-wish-zone sd-frame" aria-label="终极心愿预选台">
      <div class="sd-section-head">
        <h2>700 点终极心愿预选台 · SSR 伙伴四选一 + 绯红三系自选</h2>
        <span class="sd-num">领奖前可改选</span>
      </div>
      <div class="sd-wish-grid">
        ${wishCards}
        <article class="sd-tri-card sd-frame">
          <div>${itemIcon('red_tri_choice')}</div>
          <div>
            <h3>绯红三系自选箱</h3>
            <small>${availableChoices.length === triChoices.length ? "宝石 / 芯片 / 奇物三选一" : "可保留至需要时开启"}</small>
          </div>
          <div class="sd-tri-chips" role="group" aria-label="绯红自选偏向">${triChips}</div>
        </article>
      </div>
      <footer class="sd-wish-footer">
        <div class="sd-wish-summary">
          <span>心愿 · <b>SSR ${esc(wishGirlName)} + ${esc(wishTriName)}</b></span>
          <span class="sd-num">当前星火 <b>${spark} / ${coreSpark}</b></span>
        </div>
        <div class="sd-wish-btns">
          ${holdsSsrBox ? '<button type="button" class="sd-btn-cyan" data-sd="open_box:season_harbor_ssr">开启SSR自选箱</button>' : ''}
          ${holdsRedTri ? '<button type="button" class="sd-btn-cyan" data-sd="open_box:red_tri_choice">开启绯红自选箱</button>' : ''}
          <button type="button" class="${wishChanged && !state.expired ? 'sd-btn-gold' : 'sd-btn-navy'}" data-sd="wish_save" ${state.expired || !wishChanged ? 'disabled' : ''}>${wishChanged ? '确认预选' : '已确认心愿'}</button>
        </div>
      </footer>
    </section>
  </div>`;
}

function renderSevenDay() {
  const page = document.getElementById('page-seven-day');
  const state = SAVE?.seven_day;
  const catalog = sevenDayCatalog();
  if (!page) return;
  clearTimeout(sevenDayTimer);
  clearSevenDayReturnBar();
  if (!sevenDayVisible()) return renderSevenDayBadge();
  const view = sevenDayState();
  const oldTab = page.querySelector('.sd-shell')?.className;
  const oldModal = Boolean(page.querySelector('.sd-overlay'));
  let body = '';
  if (view.tab === 'overview') body = sevenDayOverviewView(state, catalog, view);
  else if (view.tab === 'supply') body = sevenDaySupplyView(state, catalog, view);
  else body = sevenDayDailyView(state, catalog, view);

  page.innerHTML = `<main class="sd-shell sd-tab-${view.tab}">
    ${sevenDayHeader(state, catalog, view)}
    ${sevenDayChainPopover(state, catalog, view)}
    ${body}
    ${sevenDayModalOverlay(state, catalog, view)}
  </main>`;
  window.UI?.enhanceContainer?.(page);
  if (oldTab !== page.querySelector('.sd-shell').className || oldModal !== Boolean(view.modal)) page.scrollTop = 0;
  if (view.modal) {
    for (const panel of page.querySelectorAll('.sd-shell > :not(.sd-overlay)')) panel.inert = true;
    if (!oldModal) page.querySelector('.sd-modal-close')?.focus({preventScroll:true});
  }
  // All icons on the current page are visible. Avoid flashing blank frames
  // on tab changes when the browser defers lazy images in a clipping parent.
  page.querySelectorAll('img[loading="lazy"]').forEach(img => { img.loading = 'eager'; });
  renderSevenDayBadge();
}

function sevenDayShowDialog(title, html) {
  showModal(`<h3>${esc(title)}</h3><div class="sd-dialog">${html}</div>`);
}

function sevenDayHelp(state, catalog) {
  const ends = new Date(state.ends_at + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const spark = Number(state.spark || 0);
  sevenDayShowDialog('七日挑战 · 启航整备规则', `
    <p>本账号将于 <strong>${ends}（北京时间）</strong> 结束挑战。游戏建号后开放 14 天，首个主题立即开放，第 2 至 7 个主题每天 05:00 解锁。截止前可补做、补领。已达成未领取的奖励到期后通过邮件发放，每枚剩余整备章折算 200 金币。</p>
    <p>主题和任务会随船长等级逐步出现。基础、进阶、攻坚任务同步计数，无需按顺序完成。点击任务文字可查看完整条件。跨日累计只统计已开放的非汇总任务。</p>
    <p><strong>任务奖励</strong>　领取时获得对应养成材料、整备星火和启航整备章。</p>
    <p><strong>双轨与连锁</strong>　精研轨和整队轨同时计数，可自由切换追踪。完成任意一轨获得当日印章，提升阶梯任务材料收益，最高 ×130%。完成双轨还可领取共鸣奖励。</p>
    <p><strong>实战验兵</strong>　每个主题完成任意 2 项任务即可免费反复挑战，首通奖励仅发一次。攻坚按个人最高伤害计算。</p>
    <p><strong>七曜里程碑</strong>　当前整备星火 ${spark} / ${catalog.max_spark}。达 ${catalog.core_spark || 700} 点即可领取「SSR 伙伴四选一」与「绯红三系自选箱」，达 ${catalog.honor_spark || 900} 点加赠限定荣誉称号与名片框。1100、1300 和 1500 点还有三档攻坚奖励。</p>
    <div class="modal-btns"><button type="button" class="gbtn gbtn-gold" onclick="closeModal()">知道了</button></div>`);
}

function sevenDayInspectMilestone(milestoneId) {
  const state = SAVE.seven_day;
  const catalog = sevenDayCatalog();
  const milestone = (catalog?.milestones || []).find(item => item.id === milestoneId);
  if (!milestone) return;
  const spark = Number(state.spark || 0);
  const claimed = Boolean(state.claimed?.[milestone.id]);
  const ready = spark >= milestone.spark && !claimed && !state.expired;
  const boxIds = Object.keys(milestone.rewards || {}).filter(id => typeof choiceChestSpec === 'function' && choiceChestSpec(id) && (SAVE?.mats?.[id] || 0) > 0);
  sevenDayShowDialog(`${milestone.spark} 点星火 · ${milestone.name}`, `
    <p>状态：${claimed ? '已领取' : ready ? '已达成，可立即领取' : `还差 ${Math.max(0, milestone.spark - spark)} 点整备星火`}</p>
    <div class="sd-dialog-loot">${itemRewards(milestone.rewards)}</div>
    <div class="modal-btns">
      ${ready ? `<button type="button" class="gbtn gbtn-gold" data-sd="claim:${esc(milestone.id)}">立即领取</button>` : ''}
      ${boxIds.map(id => `<button type="button" class="gbtn gbtn-gold" data-sd="open_box:${esc(id)}">打开${esc(itemInfo(id).name)}</button>`).join('')}
      <button type="button" class="gbtn" onclick="closeModal()">关闭</button>
    </div>`);
}

function sevenDayJumpToTarget(target, dayCfg) {
  const [kind, tab] = String(target || '').split(':');
  if (kind === "workshop" && window.HarborAccess?.feature(tab)===false) return;
  sevenDayReturn = { epoch: Store.sessionEpoch, day: dayCfg.day, tab: 'daily' };
  if (kind === 'duty' && typeof openHarborDuty === 'function') {
    openHarborDuty(tab);
    mountSevenDayReturnBar(dayCfg);
    return;
  }
  if (kind === 'workshop' && typeof openWorkshop === 'function') {
    const leaderId = (SAVE.squad || []).find(id => SAVE.girls?.[id]?.star) || Object.keys(SAVE.girls || {}).find(id => SAVE.girls[id]?.star);
    if (leaderId && typeof workshopRules === 'function' && workshopRules()) {
      const availableTabs = typeof workshopTabKeys === 'function' ? workshopTabKeys() : null;
      const targetTab = !availableTabs || availableTabs.includes(tab) ? tab : 'overview';
      openWorkshop(leaderId, targetTab);
      mountSevenDayReturnBar(dayCfg);
      return;
    }
  }
  nav('page-cultivation');
  mountSevenDayReturnBar(dayCfg);
}

async function sevenDayMutate(view, action, fields = {}, onSuccess) {
  if (view.busy || !sevenDayVisible()) return;
  view.busy = true;
  try {
    const data = await Store.mutate(action, fields);
    if (!data || !Store.ready() || view !== sevenDayView) return;
    if (!sevenDayVisible()) return renderSevenDayBadge();
    if (typeof onSuccess === 'function') onSuccess(data);
    if (typeof renderTopbar === 'function') renderTopbar();
    if (document.body.dataset.page === 'page-seven-day') renderSevenDay();
  } finally {
    view.busy = false;
  }
}

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || document.body.dataset.page !== 'page-seven-day' || !sevenDayView ||
      document.querySelector('#modal-mask:not(.hidden)')) return;
  if (sevenDayView.modal || sevenDayView.chainOpen) {
    sevenDayView.modal = null;
    sevenDayView.chainOpen = false;
    renderSevenDay();
  }
});

document.addEventListener('click', event => {
  const retBtn = event.target.closest('[data-sd-return]');
  if (retBtn) {
    const mode = retBtn.dataset.sdReturn;
    if (mode === 'dismiss') {
      clearSevenDayReturnBar();
      return;
    }
    const saved = sevenDayReturn;
    clearSevenDayReturnBar();
    if (saved && sevenDayView && saved.epoch === Store.sessionEpoch) {
      sevenDayView.day = saved.day;
      sevenDayView.tab = saved.tab || 'daily';
    }
    if (typeof closeModal === 'function') closeModal(true);
    nav('page-seven-day');
    return;
  }

  const button = event.target.closest('[data-sd]');
  if (!button || button.disabled || !Store.ready()) return;
  const parts = button.dataset.sd.split(':');
  const cmd = parts[0];
  const arg = parts.slice(1).join(':');

  if (cmd === 'back') return navigateBackFromSubpage();
  if (!sevenDayVisible()) return renderSevenDayBadge();

  const state = SAVE?.seven_day;
  const catalog = sevenDayCatalog();
  if (!state || !catalog) return;
  const view = sevenDayState();
  if (view.busy) return;

  if (cmd === 'help') return sevenDayHelp(state, catalog);
  if (cmd === 'chain') {
    view.chainOpen = !view.chainOpen;
    return renderSevenDay();
  }
  if (cmd === 'tab') {
    if (arg === 'overview') view.bonus = null;
    view.tab = arg;
    view.chainOpen = false;
    view.modal = null;
    if (arg === 'supply') {
      const unlocked = sevenDayUnlockedDay(state, catalog);
      view.supplyDay = Math.min(view.day, unlocked);
    }
    return renderSevenDay();
  }
  if (cmd === 'bonus') {
    view.bonus = arg === '1';
    return renderSevenDay();
  }
  if (cmd === 'tier') {
    view.tier = Number(arg);
    view.chainOpen = false;
    return renderSevenDay();
  }
  if (cmd === 'detail') {
    const day = catalog.days.find(d => d.day === view.day);
    const step = day?.steps.find(t => t.id === arg);
    if (!step) return;
    const p = sevenDayTaskProgress(step, state, catalog);
    const progress = step.metric === 'total_steps_done' ? '跨日累计不含汇总任务本身。' : '活动结束前可跨日补做。';
    return sevenDayShowDialog(`${step.stage} · ${step.name}`, `<p>${esc(step.desc)}</p>
      <p>进度　${p.cur} / ${p.target}　${progress}</p><div class="sd-dialog-loot">${itemRewards(step.rewards)}</div>
      <p>基础奖励另含 ${step.spark} 星火和 ${step.medals} 整备章。材料按领取时的整备连锁结算。</p>
      <div class="modal-btns"><button type="button" class="gbtn gbtn-gold" onclick="closeModal()">知道了</button></div>`);
  }
  if (cmd === 'day') {
    view.tier = null;
    view.day = Number(arg) || 1;
    view.chainOpen = false;
    return renderSevenDay();
  }
  if (cmd === 'goto') {
    view.tier = null;
    view.day = Number(arg) || 1;
    view.tab = 'daily';
    view.chainOpen = false;
    return renderSevenDay();
  }
  if (cmd === 'missing_trial') {
    const missing = catalog.days.filter(day => day.day <= sevenDayUnlockedDay(state, catalog) && !state.trials?.[day.day]?.cleared);
    const target = missing.find(day => sevenDayTrialReady(day, state, catalog)) || missing[0];
    if (!target) return;
    view.day = target.day;
    view.tier = null;
    view.modal = sevenDayTrialReady(target, state, catalog) ? 'trial' : null;
    view.chainOpen = false;
    if (!view.modal) toast('先完成本主题任意两项任务，即可开启验兵');
    return renderSevenDay();
  }
  if (cmd === 'modal') {
    view.modal = arg;
    view.chainOpen = false;
    return renderSevenDay();
  }
  if (cmd === 'close_modal') {
    view.modal = null;
    return renderSevenDay();
  }
  if (cmd === 'supply_day') {
    view.supplyDay = Number(arg) || 1;
    return renderSevenDay();
  }
  if (cmd === 'wish_girl') {
    view.wishGirl = arg;
    return renderSevenDay();
  }
  if (cmd === 'wish_tri') {
    view.wishTri = arg;
    return renderSevenDay();
  }
  if (cmd === 'open_box') {
    closeModal();
    if (typeof openChoiceChest === 'function') {
      const preset = arg === 'season_harbor_ssr'
        ? { choice: view.wishGirl, direct: true }
        : arg === 'red_tri_choice'
          ? { choice: view.wishTri }
          : {};
      openChoiceChest(arg, preset);
    }
    return;
  }
  if (cmd === 'jump') {
    const dayCfg = catalog.days.find(item => item.day === view.day) || catalog.days[0];
    return sevenDayJumpToTarget(arg, dayCfg);
  }
  if (cmd === 'milestone') {
    const milestone = (catalog.milestones || []).find(item => item.id === arg);
    if (!milestone) return;
    const ready = Number(state.spark || 0) >= milestone.spark && !state.claimed?.[milestone.id] && !state.expired;
    if (ready) {
      return sevenDayMutate(view, 'seven_day_claim', { item_id: milestone.id }, data => {
        if (data.drops?.length && typeof toast === 'function') toast('里程碑奖励已领取');
      });
    }
    return sevenDayInspectMilestone(arg);
  }
  if (cmd === 'track') {
    return sevenDayMutate(view, 'seven_day_track', { count: view.day, choice: arg }, () => {
      if (typeof toast === 'function') toast(arg === 'focus' ? '已切换追踪：精研轨' : '已切换追踪：整队轨');
    });
  }
  if (cmd === 'claim') {
    closeModal();
    const day = catalog.days.find(d => d.day === view.day);
    const step = day?.steps.find(t => t.id === arg);
    const before = Number(state.spark);
    return sevenDayMutate(view, 'seven_day_claim', { item_id: arg }, data => {
      const current = SAVE.seven_day;
      const unlocked = catalog.milestones.filter(m => m.spark > before && m.spark <= current.spark).at(-1);
      let next = '';
      if (step) {
        const groups = sevenDayTierInfo(day, current, catalog);
        const group = groups.findIndex(g => g.steps.includes(step));
        const finished = groups[group].steps.every(t => current.claimed[t.id]);
        const best = groups.findIndex(g => g.ready);
        view.tier = finished ? (best >= 0 ? best : groups.findIndex(g => g.count < g.steps.length)) : group;
        if (view.tier < 0) view.tier = group;
        const pending = groups[view.tier].steps.filter(t => !current.claimed[t.id]);
        pending.sort((a,b) => sevenDayTaskProgress(b,current,catalog).pct - sevenDayTaskProgress(a,current,catalog).pct);
        if (pending.length) next = `下一项 · ${sevenDayStepLabel(pending[0], sevenDayTaskProgress(pending[0], current, catalog))}`;
        else if (finished) next = '本组已全部领取';
      }
      const loot = (data.artifact_loot || []).slice(0,2).map(item => itemInfo(item.item_id).name + ' ×' + item.quantity).join(' · ');
      const earned = current.spark - before;
      if (document.body.dataset.page !== 'page-seven-day') return;
      document.getElementById('sd-loot-toast')?.remove();
      const notice = document.createElement('div');
      notice.id = 'sd-loot-toast';
      notice.className = 'ui-toast';
      notice.setAttribute('role', 'status');
      notice.textContent = [loot || '奖励已入包', earned && '星火 +' + earned, unlocked ? `${unlocked.spark} 点里程碑达成` : next].filter(Boolean).join('　');
      document.body.append(notice);
      setTimeout(() => notice.remove(), 2250);
    });
  }
  if (cmd === 'claim_all' || cmd === 'claim_milestones') {
    view.tier = null;
    return sevenDayMutate(view, 'seven_day_claim_all', cmd === 'claim_milestones' ? { choice: 'milestones' } : {}, data => {
      const earned = SAVE.seven_day.spark - state.spark;
      const medals = SAVE.seven_day.medals - state.medals;
      const reached = catalog.milestones.filter(m => !state.claimed[m.id] && SAVE.seven_day.claimed[m.id]);
      const summary = [earned && '整备星火 +' + earned, medals && '整备章 +' + medals, reached.length && '领取 ' + reached.length + ' 档里程碑'].filter(Boolean).join('　');
      const loot = Object.fromEntries((data.artifact_loot || []).map(item => [item.item_id, item.quantity]));
      if (Object.keys(loot).length) {
        const boxes = Object.keys(loot).filter(id => typeof choiceChestSpec === 'function' && choiceChestSpec(id));
        sevenDayShowDialog('整备奖励已入包', `<strong>${esc(summary)}</strong><div class="sd-dialog-loot">${itemRewards(loot)}</div>
          <div class="modal-btns">
            ${boxes.map(id => `<button type="button" class="gbtn gbtn-gold" data-sd="open_box:${esc(id)}">打开${esc(itemInfo(id).name)}</button>`).join('')}
            <button type="button" class="gbtn" onclick="closeModal()">收下</button>
          </div>`);
      } else if (typeof toast === 'function') {
        toast((data.drops || []).slice(0, 2).join(' · ') || '已一键领取全部可领奖励');
      }
    });
  }
  if (cmd === 'trial') {
    const dayNum = Number(arg) || view.day;
    const dayCfg = catalog.days.find(item => item.day === dayNum) || catalog.days[0];
    return sevenDayMutate(view, 'seven_day_trial', { count: dayNum }, data => {
      const report = data.practice?.[0] || data.activity_battle?.report || null;
      view.trialReports[dayNum] = {
        report,
        activityBattle: data.activity_battle || null,
        drops: data.drops || []
      };
      if (typeof toast === 'function') {
        const record = SAVE.seven_day.trials?.[dayNum];
        const firstClear = record?.cleared && !state.trials?.[dayNum]?.cleared;
        const result = data.activity_battle?.result_label || dayCfg.trial.name + '试锋完成';
        toast(firstClear ? result + '　首通星火 +' + dayCfg.trial.spark : result + '　可观看战报');
      }
    });
  }
  if (cmd === 'replay') {
    const dayNum = Number(arg) || view.day;
    const dayCfg = catalog.days.find(item => item.day === dayNum) || catalog.days[0];
    const entry = view.trialReports[dayNum];
    if (!entry || typeof showActivityBattle !== 'function') return;
    const payload = entry.activityBattle
      ? { ...entry.activityBattle, mode: 'seven_day' }
      : { mode: 'seven_day', name: dayCfg.trial.name, report: entry.report, drops: entry.drops || [] };
    showActivityBattle(payload, 'seven_day');
    return;
  }
  if (cmd === 'buy') {
    return sevenDayMutate(view, 'seven_day_supply_buy', { item_id: arg }, data => {
      if (typeof toast === 'function') toast((data.drops || []).slice(0, 2).join(' · ') || '补给兑换成功');
    });
  }
  if (cmd === 'wish_save') {
    return sevenDayMutate(view, 'seven_day_wish_set', { choice: view.wishGirl, item_id: view.wishTri }, () => {
      if (typeof toast === 'function') toast('已锁定 700 点终极心愿预选');
    });
  }
});
