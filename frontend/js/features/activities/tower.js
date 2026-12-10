const TOWER_ICONS = {
  history: 'assets/ui/tower-v2/icon-history.webp',
  loot: 'assets/ui/tower-v2/node-chest.webp',
  shop: 'assets/ui/tower-v2/icon-shop.webp',
  ranking: 'assets/ui/tower-v2/icon-ranking.webp',
  coin: 'assets/ui/tower-v2/icon-trial-coin.webp',
  sweep: 'assets/ui/tower-v2/icon-sweep.webp',
  fight: 'assets/ui/tower-v2/oath-edge.webp',
  record: 'assets/ui/tower-v2/node-boss.webp',
  'oath-edge': 'assets/ui/tower-v2/oath-edge.webp',
  'oath-aegis': 'assets/ui/tower-v2/oath-aegis.webp',
  'oath-spring': 'assets/ui/tower-v2/oath-spring.webp',
  'oath-tempo': 'assets/ui/tower-v2/oath-tempo.webp',
  'route-blade': 'assets/ui/tower-v2/route-blade.webp',
  'route-ward': 'assets/ui/tower-v2/route-ward.webp',
  'route-flow': 'assets/ui/tower-v2/route-flow.webp',
  'node-battle': 'assets/ui/tower-v3/node-azure.webp',
  'node-elite': 'assets/ui/tower-v3/node-amethyst.webp',
  'node-chest': 'assets/ui/tower-v3/node-emerald.webp',
  'node-boss': 'assets/ui/tower-v3/node-sovereign.webp',
};

const OATH_META = {
  edge: { tags: ['全队伤害 +18%', '无视防御 18%'], tone: 'crimson' },
  aegis: { tags: ['全队生命 +22%', '开场盾 16%'], tone: 'azure' },
  spring: { tags: ['治疗 +35%', '每轮回血 2.5%'], tone: 'emerald' },
  tempo: { tags: ['全队速度 +12%', '初始怒气 +35'], tone: 'amber' },
};

const ROUTE_META = {
  blade: { ally: '伤害 +7% · 穿防 +2%', enemy: '敌方伤害 +3%', tone: 'crimson', short: '赤刃' },
  ward: { ally: '生命 +6% · 护盾 +2% · 抗咒', enemy: '敌方生命 +2%', tone: 'azure', short: '苍壁' },
  flow: { ally: '治疗 +8% · 速 +1.5% · 怒 +3', enemy: '敌方速度 +1%', tone: 'emerald', short: '星泉' },
};

const towerUI = {
  tab: 'climb',
  shopTab: 'shards',
  view: null,
  epoch: -1,
  request: 0,
  busy: false,
  panel: null,
  selectedOath: '',
  selectedRoad: '',
  confirming: null,
  mobilePrepOpen: false,
};
let lastActivityBattle=null;
let towerScene = null;
function stopTowerScene() { towerScene?.dispose(); towerScene = null; }

function towerArt(icon, cls = '') {
  const src = TOWER_ICONS[icon] || TOWER_ICONS.record;
  return `<img class="tower-art-img${cls ? ' ' + cls : ''}" src="${src}" alt="" aria-hidden="true" decoding="async">`;
}
function towerLoot(prizes) {
  return `<ul class="tower-loot">${Object.entries(prizes || {}).filter(([, n]) => n > 0).map(([id, n]) => `<li>${typeof itemToken === 'function' ? itemToken(id, n) : `${esc(towerResource(id))} ×${n}`}</li>`).join('')}</ul>`;
}
function towerHistoryCount() {
  return (towerUI.view?.history_rewards || []).filter(r => r.floor <= SAVE.tower.best && !r.claimed && !SAVE.tower.claims[r.floor]).length;
}
function towerCoinForFloor(view, floor) {
  const bands = view?.rules?.coin_bands || [[500, 10]];
  return (bands.find(([max]) => floor <= max) || bands.at(-1))[1];
}
function towerSweepState() {
  const t = SAVE.tower;
  if (t.design_version !== towerUI.view?.design?.version) return { ready: false, note: '请先重置，进入新版试炼' };
  if (t.sweep_available && !t.locked && t.cleared === 0 && t.sweep_target > 0) return { ready: true, note: `可扫荡至第 ${t.sweep_target} 层 · 自动领取沿途试炼币与五层宝箱` };
  return { ready: false, note: t.cleared || t.locked ? '重置本轮后可一键扫荡至已通关层数' : '通关后再重置即可解锁一键扫荡' };
}

function towerStrategyState(view) {
  const t = SAVE.tower, d = view?.design, stage = view?.next_trial;
  const nextFloor = Math.min(500, t.cleared + 1);
  const path = t.path || [];
  const needed = Math.floor((t.cleared % 50) / 5) + 1;
  const roadLocked = path.length === needed;
  const oathLocked = Boolean(t.blessing);
  const previous = d?.routes?.find(r => r.id === path.at(-1)) || null;
  const reachable = (d?.routes || []).filter(r => roadLocked ? r.id === previous?.id : !previous || Math.abs(r.lane - previous.lane) <= 1);
  const reachableIds = new Set(reachable.map(r => r.id));

  let oathId = t.blessing || towerUI.selectedOath;
  if (!d?.blessings?.some(b => b.id === oathId)) oathId = d?.blessings?.[0]?.id || '';
  towerUI.selectedOath = oathId;

  let roadId = roadLocked && previous ? previous.id : towerUI.selectedRoad;
  if (!reachableIds.has(roadId)) roadId = reachable[0]?.id || d?.routes?.[0]?.id || '';
  towerUI.selectedRoad = roadId;

  const ids = t.locked?.squad || SAVE.squad;
  const girlsSnap = t.locked?.girls || SAVE.girls;
  const avgLevel = ids.length ? Math.round(ids.reduce((acc, id) => acc + (girlsSnap[id]?.level || 1), 0) / ids.length) : 0;
  const targetLevel = stage?.targetLevel || 1;
  const delta = avgLevel - targetLevel;
  let levelBadge = { tone: 'neutral', text: `推荐 Lv.${targetLevel}`, detail: '' };
  if (d?.difficulty && ids.length) {
    if (delta < 0) {
      const mult = (100 * Math.exp(delta * d.difficulty.pressurePerLevel)).toFixed(1);
      levelBadge = { tone: 'warn', text: `低于推荐 ${Math.abs(delta)} 级`, detail: `属性承压 ×${mult}%` };
    } else if (delta > 0) {
      const bonus = (100 * Math.expm1(delta * d.difficulty.advantagePerLevel)).toFixed(1);
      levelBadge = { tone: 'good', text: `战力充裕 +${delta} 级`, detail: `主属性 +${bonus}%` };
    } else {
      levelBadge = { tone: 'good', text: '等级持平', detail: '标准发挥 100%' };
    }
  }
  const floorType = nextFloor % 10 === 0 ? 'boss' : nextFloor % 5 === 0 ? 'chest' : 'battle';
  const floorTypeLabel = floorType === 'boss' ? '首领王座' : floorType === 'chest' ? '五层宝箱关' : '常规试炼';
  const coinReward = towerCoinForFloor(view, nextFloor);
  const nextChestIn = 5 - (t.cleared % 5);
  return {
    t, d, stage, nextFloor, path, needed, roadLocked, oathLocked, previous, reachableIds,
    oathId, roadId,
    oathObj: d?.blessings?.find(b => b.id === oathId) || null,
    roadObj: d?.routes?.find(r => r.id === roadId) || null,
    ids, girlsSnap, avgLevel, targetLevel, delta, levelBadge,
    floorType, floorTypeLabel, coinReward, nextChestIn,
    migration: Boolean(d && t.design_version !== d.version),
  };
}

function towerHistoryMarkup(view) {
  const t = SAVE.tower, rows = view.history_rewards || [];
  const reached = rows.filter(r => r.floor <= t.best).length;
  const readyCount = towerHistoryCount();
  return `<header class="tower-panel-summary">${towerArt('history', 'summary-ico')}<div><strong>历史最高 ${t.best} 层</strong><p>每 50 层解锁一档永久宝箱 · 已达成 ${reached}/${rows.length} 档 · <b>${readyCount} 个可领取</b></p></div></header><p class="tower-panel-note">突破对应层数即可永久解锁领取资格，重置本轮不影响历史宝箱状态。</p><ol class="tower-chest-path" aria-label="历史突破宝箱，从高到低每50层一档">${[...rows].sort((a, b) => b.floor - a.floor).map(r => {
    const claimed = r.claimed || t.claims[r.floor], ready = r.floor <= t.best && !claimed, state = claimed ? 'claimed' : ready ? 'ready' : 'locked';
    const statusLabel = claimed ? '已领取 ✓' : ready ? '立即领取' : '未达成';
    return `<li class="tower-history-node" data-floor="${r.floor}" data-state="${state}"><button type="button" class="tower-history-chest" data-tower-action="tower_claim" data-count="${r.floor}" ${!ready || towerUI.busy ? 'disabled' : ''} aria-label="${r.floor}层历史宝箱，${claimed ? '已领取' : ready ? '领取奖励' : '未达成'}">${towerArt(claimed ? 'loot' : 'history', 'chest-ico')}<b>${r.floor} 层</b><span class="chest-state-pill">${statusLabel}</span></button><div class="tower-history-prizes"><div class="prize-head"><span>第 ${r.floor} 层首次突破奖励</span>${ready ? '<em class="prize-ready-tag">可领取</em>' : ''}</div>${towerLoot(r.prizes)}</div></li>`;
  }).join('') || '<li>奖励清单暂未取得，请重新打开。</li>'}</ol>`;
}

function towerRankMarkup(view) {
  const tiers = (view.rules.reinforcement_bands || []).filter(b => SAVE.tower.cleared >= b.min_floor).at(-1)?.tiers || [1], tier = tiers.at(-1);
  const rewards = view.rules.rewards || [], current = view.rank > 0 ? rewards.find(r => !r.max_rank || view.rank <= r.max_rank) : null;
  const prizes = r => ({ limited_ticket: r.tickets, [`gem_xp_${tier}`]: r.stones, [`chip_xp_${tier}`]: r.stones, [`curio_xp_${tier}`]: r.stones, trial_coin: r.coins, weapon_core: r.rare });
  return `<header class="tower-panel-summary">${towerArt('ranking', 'summary-ico')}<div><strong>${view.rank ? `当前第 ${view.rank} 名` : '尚未上榜'}</strong><p>每日 00:00（北京时间）按本轮已通关层数结算 · 奖励经邮件发放</p></div></header><section class="tower-rank-current"><div class="rank-cur-head"><h4>当前名次预计结算奖励</h4><span class="rank-tier-chip">当前强化石档位：${['', '初级', '中级', '高级'][tier]}</span></div>${current ? towerLoot(prizes(current)) : '<p class="tower-panel-note">本轮通关至少 1 层后即可参与每日排名结算。</p>'}</section><h4>每日层数排行榜</h4><ol class="fleet-list tower-board-list">${view.board.map((e, i) => `<li class="fleet-row ${e.me ? 'is-me' : ''} ${i < 3 ? 'top-' + (i + 1) : ''}"><b class="rank-medal">${i + 1}</b><span class="rank-name">${esc(e.name)}${e.me ? '<em>我</em>' : ''}</span><strong class="rank-floor">${e.cleared} 层</strong></li>`).join('') || '<li>暂无通关记录</li>'}</ol><h4>各名次奖励一览</h4><div class="tower-rank-rewards">${rewards.map((r, i) => {
    const low = i ? rewards[i - 1].max_rank + 1 : 1, label = !r.max_rank ? `第 ${low} 名及以后` : low === r.max_rank ? `第 ${low} 名` : `第 ${low}–${r.max_rank} 名`;
    return `<article class="tower-rank-tier ${r === current ? 'is-current' : ''}"><h5>${towerArt('ranking', 'tier-ico')}<span>${label}</span>${r === current ? '<small>当前档位</small>' : ''}</h5>${towerLoot(prizes(r))}</article>`;
  }).join('')}</div><p class="tower-panel-note">万能强化石等级随本轮已开放上限递增：1–74 层初级、75–149 层中级、150–500 层高级。同层按达成时间先到优先。</p>`;
}

function towerShopMarkup(view) {
  const t = SAVE.tower, shards = towerUI.shopTab === 'shards';
  const allOffers = view.rules.offers || [];
  const shardCount = allOffers.filter(o => o.resource.startsWith('shard:')).length;
  const matCount = allOffers.length - shardCount;
  const offers = allOffers.filter(o => o.resource.startsWith('shard:') === shards);
  const balance = Number(SAVE.mats.trial_coin || 0);
  return `<header class="tower-panel-summary">${towerArt('shop', 'summary-ico')}<div><strong class="shop-balance-line">${towerArt('coin', 'inline-coin')}<span>${balance.toLocaleString('zh-CN')}</span><small>试炼币</small></strong><p>每周一 00:00（北京时间）轮换 4 位英雄碎片并重置全部限购</p></div></header><nav class="tower-shop-tabs" aria-label="试炼商品分类">${[['shards', `英雄碎片 (${shardCount})`], ['materials', `培养物资 (${matCount})`]].map(([id, label]) => `<button type="button" data-tower-shop-tab="${id}" aria-pressed="${towerUI.shopTab === id}">${label}</button>`).join('')}</nav>${shards ? '<p class="tower-panel-note">本周精选 4 位伙伴 · 每份含 5 枚碎片 · 每位限购 4 份</p>' : '<p class="tower-panel-note">培养物资与高阶奇物自选箱每周一补货，试炼币重置后永久保留。</p>'}<div class="tower-shop-grid">${offers.map(o => {
    const girl = shards ? GIRLS.find(g => g.id === o.resource.slice(6)) : null, bought = t.bought[o.id] || 0, sold = bought >= o.limit, canAfford = balance >= o.price;
    const pct = Math.min(100, Math.round((bought / Math.max(1, o.limit)) * 100));
    const btnLabel = sold ? '本周售罄' : `${o.price.toLocaleString('zh-CN')} 试炼币`;
    return `<article class="shop-card ${sold ? 'is-sold' : ''}">${girl ? `<div class="tower-shop-hero"><div class="shop-hero-frame r-${esc(girl.rarity)}"><img src="${esc(girl.img)}" alt="" loading="lazy"></div><div><span class="shop-rar-pill r-${esc(girl.rarity)}">${esc(girl.rarity || '')} · 碎片</span><h4>${esc(girl.name)}</h4><span class="shop-amt">×${o.amount} 枚</span></div></div>` : `<div class="shop-mat-box">${towerLoot({ [o.resource]: o.amount })}</div>`}<div class="shop-limit-row"><small>本周已购 ${bought}/${o.limit}</small><span class="shop-limit-bar"><i style="width:${pct}%"></i></span></div><button type="button" class="shop-buy-btn ${sold ? 'is-sold' : !canAfford ? 'is-short' : ''}" data-tower-action="tower_shop" data-count="1" data-item="${esc(o.id)}" ${sold || !canAfford || towerUI.busy ? 'disabled' : ''}>${!sold ? towerArt('coin', 'btn-coin') : ''}<span>${btnLabel}</span></button></article>`;
  }).join('') || '<p class="tower-panel-note">本周货架暂未取得，请重新打开商店。</p>'}</div>`;
}

function towerOpenPanel(kind, { scrollTop } = {}) {
  if (!towerUI.view || !['history', 'ranking', 'shop'].includes(kind)) return;
  towerUI.panel?.remove();
  const dialog = document.createElement('dialog'), epoch = Store.sessionEpoch, round = SAVE.tower.round;
  dialog.id = 'tower-panel'; dialog.className = 'tower-panel'; dialog.dataset.kind = kind;
  dialog.setAttribute('aria-labelledby', 'tower-panel-title');
  const title = { history: '历史突破宝箱', ranking: '登塔排名与奖励', shop: '试炼商店' }[kind];
  dialog.innerHTML = `<header class="tower-panel-head"><div class="panel-head-title">${towerArt(kind, 'panel-head-ico')}<h3 id="tower-panel-title">${title}</h3></div><button type="button" data-tower-close aria-label="关闭${title}">✕</button></header><div class="tower-panel-scroll">${kind === 'history' ? towerHistoryMarkup(towerUI.view) : kind === 'ranking' ? towerRankMarkup(towerUI.view) : towerShopMarkup(towerUI.view)}</div>`;
  document.getElementById('tower-body').append(dialog); towerUI.panel = dialog;
  dialog.addEventListener('close', () => { if (towerUI.panel === dialog) towerUI.panel = null; dialog.remove(); });
  dialog.onclick = event => {
    event.stopPropagation();
    if (event.target.closest('[data-tower-close]') || event.target === dialog) { dialog.close(); return; }
    if (epoch === Store.sessionEpoch && round === SAVE.tower.round) void towerClick(event);
  };
  dialog.showModal();
  const scroll = dialog.querySelector('.tower-panel-scroll');
  if (scrollTop != null) scroll.scrollTop = scrollTop;
  else if (kind === 'history') {
    const node = dialog.querySelector('[data-state="ready"]') || dialog.querySelector(`[data-floor="${Math.min(500, Math.floor(SAVE.tower.best / 50) * 50 + 50)}"]`);
    scroll.scrollTop = node ? Math.max(0, node.offsetTop - scroll.clientHeight / 2) : scroll.scrollHeight;
  }
}

function towerCommandDeckMarkup(view) {
  const s = towerStrategyState(view);
  const { t, d, stage, nextFloor, path, needed, roadLocked, oathLocked, reachableIds, oathId, roadId, oathObj, roadObj, ids, girlsSnap, avgLevel, levelBadge, floorType, floorTypeLabel, coinReward, migration } = s;
  const sweep = towerSweepState();
  const resetUsed = t.reset_day === SAVE.daily.date && !migration;
  const clearedAll = t.cleared >= 500;
  const mechanics = { barrier: '护盾机制：建议搭配破盾、多段或持续伤害角色。', regrowth: '再生机制：保持稳定压血与持续输出。', reflection: '反射机制：搭配护盾与稳定治疗应对反伤。', silence: '沉默机制：配置净化解控以保障技能循环。', venom: '毒雾机制：注重净化与队伍持续生存。', fury: '狂怒机制：优先控制与集火关键目标。' };
  const mechanicTip = mechanics[view.next_stage?.mechanic] || '基础试炼：前排承伤、后排输出，30 回合内击败六名守军。';

  const oathSection = !d ? '<p class="deck-note">规则读取中…</p>' : oathLocked && oathObj ? `
    <div class="oath-locked-card tone-${OATH_META[oathObj.id]?.tone || 'amber'}">
      ${towerArt('oath-' + oathObj.id, 'oath-ico')}
      <div class="oath-locked-body">
        <div class="oath-locked-head"><strong>${esc(oathObj.name)}</strong><span class="lock-pill">本轮已缔结</span></div>
        <p>${esc(oathObj.desc)}</p>
      </div>
    </div>` : `
    <div class="oath-grid" role="radiogroup" aria-label="开局誓约选择">
      ${d.blessings.map(o => {
        const meta = OATH_META[o.id] || { tags: [o.desc], tone: 'amber' };
        const selected = o.id === oathId;
        return `<button type="button" class="oath-card tone-${meta.tone}${selected ? ' is-selected' : ''}" data-select-oath="${esc(o.id)}" role="radio" aria-checked="${selected}">
          <span class="oath-card-top">${towerArt('oath-' + o.id, 'oath-ico')}<span class="oath-check" aria-hidden="true">${selected ? '✓' : ''}</span></span>
          <strong>${esc(o.name)}</strong>
          <span class="oath-tags">${meta.tags.map(tag => `<i>${esc(tag)}</i>`).join('')}</span>
        </button>`;
      }).join('')}
    </div>`;

  const trailDots = Array.from({ length: 10 }, (_, idx) => {
    const chosenId = path[idx];
    const isCurrentStep = idx + 1 === needed;
    const cls = chosenId ? `is-done tone-${ROUTE_META[chosenId]?.tone || 'amber'}` : isCurrentStep ? `is-active tone-${ROUTE_META[roadId]?.tone || 'amber'}` : 'is-future';
    const titleText = chosenId ? `第 ${idx + 1} 段：${ROUTE_META[chosenId]?.short || chosenId}` : isCurrentStep ? `当前第 ${idx + 1} 段待定` : `第 ${idx + 1} 段未解锁`;
    return `<span class="trail-dot ${cls}" title="${esc(titleText)}"></span>`;
  }).join('');

  const routeSection = !d ? '' : `
    <div class="route-trail-row" aria-label="当前 50 层区间路线轨迹">
      <div class="route-trail-dots">${trailDots}</div>
      <span class="route-trail-meta">每 5 层择路 · 50 层清零</span>
    </div>
    <div class="route-grid" role="radiogroup" aria-label="路线节点选择">
      ${d.routes.map(r => {
        const meta = ROUTE_META[r.id] || { ally: r.desc, enemy: '', tone: 'azure', short: r.name };
        const reachable = reachableIds.has(r.id);
        const selected = r.id === roadId;
        const badgeText = roadLocked && selected ? '本段沿用' : !reachable ? '需相邻路' : selected ? '已选定' : '可选';
        return `<button type="button" class="route-card tone-${meta.tone}${selected ? ' is-selected' : ''}${!reachable ? ' is-blocked' : ''}" data-select-road="${esc(r.id)}" role="radio" aria-checked="${selected}" ${!reachable || roadLocked ? 'disabled' : ''}>
          <div class="route-card-head">
            ${towerArt('route-' + r.id, 'route-ico')}
            <span class="route-state-badge">${badgeText}</span>
          </div>
          <strong>${esc(r.name)}</strong>
          <small class="route-ally">${esc(meta.ally)}</small>
          <small class="route-enemy">${esc(meta.enemy)}</small>
        </button>`;
      }).join('')}
    </div>`;

  const squadSlots = Array.from({ length: 6 }, (_, idx) => {
    const id = ids[idx];
    if (!id) {
      return `<button type="button" class="deck-hero-slot is-empty" ${!t.locked ? 'data-nav="page-squad"' : 'disabled'} title="点击前往编队上阵"><span>+</span><small>${idx < 3 ? '前' : '后'}${idx + 1}</small></button>`;
    }
    const g = GIRLS.find(x => x.id === id), own = girlsSnap[id];
    if (!g) return '';
    return `<div class="deck-hero-slot r-${esc(g.rarity)}" title="${esc(g.name)} Lv.${own?.level || 1}">
      <img src="${esc(g.img)}" alt="${esc(g.name)}" loading="lazy">
      <span class="hero-lv">Lv.${own?.level || 1}</span>
      <span class="hero-name">${esc(g.name)}</span>
    </div>`;
  }).join('');

  let confirmStrip = '';
  if (towerUI.confirming === 'lock_fight') {
    confirmStrip = `<div class="deck-confirm-card is-lock" role="region" aria-label="确认首次出战锁定阵容">
      <div class="confirm-head"><strong>确认锁定本轮阵容并开战？</strong><button type="button" class="confirm-x" data-tower-cancel-confirm aria-label="取消">✕</button></div>
      <p>首次开战将锁定当前 <b>6 名伙伴</b> 与「<b>${esc(oathObj?.name || '誓约')}</b>」，并沿「<b>${esc(roadObj?.name || '路线')}</b>」推进，本轮不可换阵直至重置。</p>
      <div class="confirm-actions">
        <button type="button" class="deck-btn-ghost" data-tower-cancel-confirm>再调整</button>
        <button type="button" class="deck-btn-primary" data-tower-confirm="fight" ${towerUI.busy ? 'disabled' : ''}>确认锁定并出战</button>
      </div>
    </div>`;
  } else if (towerUI.confirming === 'reset') {
    const resetDesc = migration
      ? '试炼难度已更新，本次可免费重置回到第 1 层并保留历史突破奖励；旧版进度不提供扫荡资格。'
      : `重置后回到第 1 层并解除阵容锁定，可一键扫荡至 <b>第 ${t.cleared} 层</b>；扫荡前当日排名暂计 0 层，历史宝箱永久保留。`;
    confirmStrip = `<div class="deck-confirm-card is-reset" role="region" aria-label="确认重置本轮试炼">
      <div class="confirm-head"><strong>确认重置本轮试炼？</strong><button type="button" class="confirm-x" data-tower-cancel-confirm aria-label="取消">✕</button></div>
      <div class="reset-facts">
        <span><small>当前进度</small><b>第 ${t.cleared} 层</b></span>
        <span><small>可扫荡至</small><b>${migration ? '无' : `第 ${t.cleared} 层`}</b></span>
        <span><small>今日重置</small><b>${resetUsed ? '0' : '1 → 0'} 次</b></span>
      </div>
      <p>${resetDesc}</p>
      <div class="confirm-actions">
        <button type="button" class="deck-btn-ghost" data-tower-cancel-confirm>取消</button>
        <button type="button" class="deck-btn-danger" data-tower-confirm="reset" ${towerUI.busy ? 'disabled' : ''}>确认重置本轮</button>
      </div>
    </div>`;
  }

  const canFight = !t.failed && !clearedAll && !migration && ids.length === 6 && !towerUI.busy;
  const fightLabel = clearedAll
    ? '已通关全部 500 层'
    : t.failed
      ? '本轮已战败 · 请重置'
      : migration
        ? '规则已更新 · 请先重置'
        : ids.length < 6
          ? `需满 6 人出战 (${ids.length}/6)`
          : t.locked
            ? `出战 · 第 ${nextFloor} 层`
            : `锁定阵容并挑战第 ${nextFloor} 层`;

  return `
    <div class="deck-sheet-handle" aria-hidden="true"><span></span></div>
    <header class="deck-head">
      <div class="deck-head-main">
        <span class="deck-floor-tag is-${floorType}">${floorTypeLabel}</span>
        <h2>${clearedAll ? '天顶制霸 · 500 层' : `第 ${nextFloor} 层 · ${esc(stage?.name || '试炼圣塔')}`}</h2>
      </div>
      <button type="button" class="deck-sheet-close" data-tower-close-prep aria-label="收起出征面板">✕</button>
    </header>

    <div class="deck-scroll">
      ${t.failed ? `<div class="deck-status-banner is-failed"><strong>本轮挑战已止步第 ${t.cleared + 1} 层</strong><p>本轮成绩定格于第 ${t.cleared} 层，历史突破奖励已安全保留。点击下方「重置本轮」即可重新整备并一键扫荡恢复进度。</p></div>` : ''}
      ${clearedAll ? `<div class="deck-status-banner is-complete"><strong>恭喜制霸试炼之塔全部 500 层！</strong><p>您已登临天顶终裁。可随时重置本轮并一键扫荡至 500 层，或在左侧领取全部历史突破宝箱。</p></div>` : ''}
      ${migration ? `<div class="deck-status-banner is-failed"><strong>新版试炼规则已上线</strong><p>请先点击下方「重置本轮」进入新版圣塔，历史突破宝箱领取权益完整保留。</p></div>` : ''}

      <section class="deck-brief">
        <div class="brief-pills">
          <span class="brief-pill">推荐 Lv.${s.targetLevel}</span>
          <span class="brief-pill is-${levelBadge.tone}">${esc(levelBadge.text)}${levelBadge.detail ? ` · ${esc(levelBadge.detail)}` : ''}</span>
          <span class="brief-pill is-gold">${towerArt('coin', 'mini-coin')}+${coinReward} 试炼币</span>
        </div>
        <p class="brief-tip">${esc(mechanicTip)}</p>
      </section>

      <section class="deck-section">
        <div class="deck-sec-head">
          <h3>开局誓约</h3>
          <span class="sec-hint">${oathLocked ? '整轮生效 · 已锁定' : '点击选择 · 首次开战锁定'}</span>
        </div>
        ${oathSection}
      </section>

      <section class="deck-section">
        <div class="deck-sec-head">
          <h3>路线抉择 · 第 ${needed}/10 步</h3>
          <span class="sec-hint">${roadLocked ? '本 5 层段已锁定路线' : '仅可前往同路或相邻路线'}</span>
        </div>
        ${routeSection}
      </section>

      <section class="deck-section">
        <div class="deck-sec-head">
          <h3>出战阵容 <em>${ids.length}/6 · 均级 Lv.${avgLevel}</em></h3>
          ${!t.locked
            ? '<button type="button" class="deck-link-btn" data-nav="page-squad">调整编队 ›</button>'
            : '<span class="lock-pill">本轮已锁定</span>'}
        </div>
        <div class="deck-squad-row">${squadSlots}</div>
      </section>
    </div>

    <footer class="deck-footer">
      ${confirmStrip}
      ${!towerUI.confirming && sweep.ready ? `<button type="button" class="deck-btn-sweep" data-tower-action="tower_sweep" data-count="${t.sweep_target}" ${towerUI.busy ? 'disabled' : ''}>${towerArt('sweep', 'btn-ico')}<span>一键扫荡至第 ${t.sweep_target} 层 · 自动领奖</span></button>` : ''}
      ${!towerUI.confirming ? `<div class="deck-primary-row">
        ${ids.length < 6 && !t.locked && !t.failed && !clearedAll
          ? '<button type="button" class="deck-btn-primary" data-nav="page-squad">前往编队补齐 6 名伙伴</button>'
          : `<button type="button" class="deck-btn-primary" data-tower-action="tower_fight" data-count="${nextFloor}" ${!canFight ? 'disabled' : ''}>${towerArt('fight', 'btn-ico')}<span>${esc(fightLabel)}</span></button>`}
      </div>
      <div class="deck-utility-row">
        <button type="button" class="deck-util-btn" data-tower-action="tower_reset" data-count="${t.cleared}" ${resetUsed || towerUI.busy ? 'disabled' : ''}>重置本轮 <i>${resetUsed ? '0/1' : '1/1'}</i></button>
        ${!sweep.ready ? `<span class="deck-sweep-hint" title="${esc(sweep.note)}">扫荡：${esc(t.cleared || t.locked ? '重置后可用' : '通关后开启')}</span>` : ''}
        ${t.last_battle_id ? `<button type="button" class="deck-util-btn is-replay" data-tower-replay="${esc(t.last_battle_id)}">上次战报</button>` : ''}
      </div>` : ''}
    </footer>
  `;
}

function towerMobileDockMarkup(view) {
  const s = towerStrategyState(view);
  const { t, stage, nextFloor, oathObj, roadObj } = s;
  const sweep = towerSweepState();
  const resetUsed = t.reset_day === SAVE.daily.date && !s.migration;
  return `
    <div class="mobile-dock-bar">
      <div class="mobile-dock-info">
        <strong>${t.cleared >= 500 ? '全塔 500 层已通关' : t.failed ? '本轮已结束 · 待重置' : `第 ${nextFloor} 层 · ${esc(stage?.name || '试炼圣塔')}`}</strong>
        <div class="mobile-dock-chips">
          ${oathObj ? `<span>${esc(oathObj.name)}</span>` : ''}
          ${roadObj ? `<span>${esc(roadObj.name)}</span>` : ''}
          <span>推荐 Lv.${s.targetLevel}</span>
        </div>
      </div>
      <div class="mobile-dock-actions">
        ${sweep.ready
          ? `<button type="button" class="mob-btn-sweep" data-tower-action="tower_sweep" data-count="${t.sweep_target}" ${towerUI.busy ? 'disabled' : ''}>扫荡 ${t.sweep_target}F</button>`
          : `<button type="button" class="mob-btn-sub" data-tower-action="tower_reset" data-count="${t.cleared}" ${resetUsed || towerUI.busy ? 'disabled' : ''}>重置</button>`}
        <button type="button" class="mob-btn-main" data-tower-open-prep>${t.failed ? '查看 / 重置' : '整备出战'}</button>
      </div>
    </div>`;
}

function towerSceneMarkup(view) {
  const s = towerStrategyState(view);
  const { t, stage, nextChestIn } = s;
  const historyReady = towerHistoryCount();
  const pct = (t.cleared / 5).toFixed(1);
  const chapterIdx = Math.min(10, Math.floor(t.cleared / 50) + 1);
  const statusPill = t.cleared >= 500 ? { cls: 'is-done', label: '全塔制霸' } : t.failed ? { cls: 'is-fail', label: '待重置' } : { cls: 'is-go', label: '攀登中' };
  const menuItems = [
    ['history', 'history', '历史宝箱', historyReady ? `${historyReady} 个可领 · 每 50 层` : '每 50 层永久宝箱', historyReady],
    ['shop', 'shop', '试炼商店', '本周 4 位英雄碎片 · 物资', 0],
    ['ranking', 'ranking', '排名奖励', view.rank ? `当前第 ${view.rank} 名 · 每日0点` : '通关 1 层参与每日排行', 0],
  ];

  return `<div class="tower-scene${towerUI.mobilePrepOpen ? ' is-prep-open' : ''}">
    <div class="tower-sky-backdrop" aria-hidden="true"></div>
    <div class="tower-sky-glow" aria-hidden="true"></div>

    <aside class="tower-rail" aria-label="试炼进度与功能">
      <section class="rail-card journey-card">
        <div class="journey-head">
          <span class="zone-chip">第 ${chapterIdx} 境 · ${esc(stage?.name || '晴空圣塔')}</span>
          <span class="status-chip ${statusPill.cls}">${statusPill.label}</span>
        </div>
        <div class="floor-display">
          <strong>${t.cleared}</strong>
          <span>/ 500 层</span>
          <em>${pct}%</em>
        </div>
        <div class="progress-track"><i style="width:${pct}%"></i></div>
        <div class="history-line">
          <span>历史最高 <b>${t.best}</b> 层</span>
          <span>距下箱 <b>${t.cleared >= 500 ? '—' : nextChestIn + ' 层'}</b></span>
        </div>
      </section>

      <nav class="side-menu" aria-label="试炼功能">
        ${menuItems.map(([tab, icon, label, note, badge]) => `
          <button type="button" class="menu-item${badge ? ' has-badge' : ''}" data-tower-tab="${tab}">
            <span class="menu-symbol">${towerArt(icon, 'menu-ico')}</span>
            <span class="menu-copy">
              <b>${label}${badge ? `<em class="menu-badge">${badge}</em>` : ''}</b>
              <small>${note}</small>
            </span>
            <span class="menu-arrow" aria-hidden="true">›</span>
          </button>`).join('')}
      </nav>

      <section class="rail-card segment-nav" aria-label="塔段浏览">
        <div class="segment-head">
          <small>当前视野</small>
          <p id="segment-label">第 1 — 13 层</p>
        </div>
        <div class="segment-buttons">
          <button type="button" class="subtle" id="prev-segment" data-tower-scene="prev">↓ 下段</button>
          <button type="button" class="subtle" id="next-segment" data-tower-scene="next">↑ 上段</button>
          <button type="button" class="subtle locate" data-tower-scene="locate">◇ 定位</button>
        </div>
      </section>

      <div class="rail-legend" aria-hidden="true">
        <span><i style="--c:#df6c4f"></i>常规试炼</span>
        <span><i style="--c:#8c63db"></i>精英守关</span>
        <span><i style="--c:#d6962a"></i>五层宝箱</span>
        <span><i style="--c:#d64b74"></i>首领王座</span>
      </div>
    </aside>

    <div class="tower-center">
      <div class="mobile-top-hud">
        <button type="button" class="mob-progress-pill" data-tower-scene="locate">
          <b>${t.cleared}</b><small>/500 层</small>
        </button>
        <div class="mob-quick-tabs">
          <button type="button" class="mob-tab-btn${historyReady ? ' has-dot' : ''}" data-tower-tab="history">${towerArt('history', 'mob-tab-ico')}<span>宝箱</span></button>
          <button type="button" class="mob-tab-btn" data-tower-tab="shop">${towerArt('shop', 'mob-tab-ico')}<span>商店</span></button>
          <button type="button" class="mob-tab-btn" data-tower-tab="ranking">${towerArt('ranking', 'mob-tab-ico')}<span>排行</span></button>
        </div>
      </div>

      <div class="tower-scroll">
        <main aria-label="试炼之塔地图，可向上滚动探索">
          <div id="stage">
            <div id="map" role="group" aria-label="左侧标记楼层，点击发光小塔准备挑战下一层"></div>
          </div>
        </main>
      </div>

      <nav id="track" aria-label="当前塔段楼层定位"></nav>

      <div class="mob-segment-bar">
        <button type="button" class="subtle" data-tower-scene="prev">↓</button>
        <span id="mob-segment-label">第 1 — 13 层</span>
        <button type="button" class="subtle" data-tower-scene="next">↑</button>
      </div>

      <div id="tip" aria-hidden="true"></div>
      ${towerMobileDockMarkup(view)}
    </div>

    <div class="tower-sheet-scrim" data-tower-close-prep aria-hidden="true"></div>
    <aside class="tower-command-deck" id="tower-command-deck" aria-label="出征筹备指挥台">
      ${towerCommandDeckMarkup(view)}
    </aside>
  </div>`;
}

function refreshTowerDeck() {
  if (!towerUI.view) return;
  const active=document.activeElement;
  const selection=active?.dataset.selectOath?['data-select-oath',active.dataset.selectOath]:active?.dataset.selectRoad?['data-select-road',active.dataset.selectRoad]:null;
  const deck = document.getElementById('tower-command-deck');
  if (deck) deck.innerHTML = towerCommandDeckMarkup(towerUI.view);
  const mobDock = document.querySelector('#tower-body .mobile-dock-bar');
  if (mobDock) mobDock.outerHTML = towerMobileDockMarkup(towerUI.view);
  const scene = document.querySelector('#tower-body .tower-scene');
  if (scene) scene.classList.toggle('is-prep-open', towerUI.mobilePrepOpen);
  if(selection)[...deck.querySelectorAll(`[${selection[0]}]`)].find(button=>button.getAttribute(selection[0])===selection[1])?.focus({preventScroll:true});
}

function pulseTowerDeck() {
  const deck = document.getElementById('tower-command-deck');
  if (!deck) return;
  if (window.innerWidth < 1060) {
    towerUI.mobilePrepOpen = true;
    document.querySelector('#tower-body .tower-scene')?.classList.add('is-prep-open');
    return;
  }
  deck.classList.remove('is-focus-pulse');
  void deck.offsetWidth;
  deck.classList.add('is-focus-pulse');
  setTimeout(() => deck.classList.remove('is-focus-pulse'), 650);
}

function towerMount() {
  stopTowerScene();
  const root = document.querySelector('#tower-body .tower-scene');
  if (!root || typeof mountTowerScene !== 'function') return;
  towerScene = mountTowerScene(root, floor => {
    if (floor === SAVE.tower.cleared + 1) {
      pulseTowerDeck();
    }
  });
  const t = SAVE.tower;
  towerScene.render({ progress: t.cleared, status: t.failed ? 'failed' : 'active' });
  towerScene.locate(false);
}

function towerResource(id) { return Store.profile?.items?.items?.[id]?.name || ({ gold: '金币', trial_coin: '试炼币', effort_stone: '普通努力值', effort_advanced: '高级努力值' })[id] || id; }
function towerRewardRulesMarkup(rules) {
  const bands = rules.reinforcement_bands || [];
  return `<p data-tower-reward-rules>${bands.map((band, index) => `${band.min_floor}–${bands[index + 1] ? bands[index + 1].min_floor - 1 : rules.floors} 层：${band.tiers.map(tier => ['', '初级', '中级', '高级'][tier]).join('、')}`).join('；')}万能芯片／宝石／奇物强化石。五层宝箱还可能出现普通努力值或高级努力值，首次突破奖励同时包含两种努力值。</p>`;
}
function towerButton(label, action, count, item, disabled = false) {
  const icon = ({ tower_sweep: 'sweep', tower_fight: 'fight', tower_claim: 'history' })[action];
  return `<button type="button" class="fleet-button" data-tower-action="${action}" data-count="${count}" ${item ? `data-item="${esc(item)}"` : ''} ${disabled || towerUI.busy ? 'disabled' : ''}>${icon ? towerArt(icon, 'btn-ico') : ''}<span>${esc(label)}</span></button>`;
}
function towerMarkup(view) { return towerSceneMarkup(view); }
function paintTower() {
  const body = document.getElementById('tower-body'), panel = towerUI.panel;
  const kind = panel?.isConnected && panel.open ? panel.dataset.kind : null, scrollTop = panel?.querySelector('.tower-panel-scroll')?.scrollTop;
  towerUI.panel = null; body.innerHTML = towerMarkup(towerUI.view); body.onclick = towerClick; towerMount();
  if (kind) towerOpenPanel(kind, { scrollTop });
}
async function renderTower() {
  if (!requireGame()) return;
  const body = document.getElementById('tower-body'), epoch = Store.sessionEpoch, request = ++towerUI.request;
  if (towerUI.epoch !== epoch) {
    towerUI.panel?.remove(); towerUI.panel = null; towerUI.epoch = epoch;
    towerUI.tab = 'climb'; towerUI.shopTab = 'shards'; towerUI.view = null;
    towerUI.busy = false; towerUI.confirming = null; towerUI.mobilePrepOpen = false; towerUI.selectedOath = ''; towerUI.selectedRoad = '';
  }
  if (!towerUI.view) body.innerHTML = '<div class="tower-loading" role="status">正在展开晴空圣塔…</div>';
  try {
    const view = await Store.api(SITE.ep.tower, 'GET');
    if (epoch !== Store.sessionEpoch || request !== towerUI.request || document.body.dataset.page !== 'page-tower') return;
    Store.applyState(view); towerUI.view = view; paintTower(); renderTopbar();
  } catch (e) {
    if (epoch === Store.sessionEpoch && request === towerUI.request && document.body.dataset.page === 'page-tower') {
      if (towerUI.view) paintTower(); else body.innerHTML = '<div class="tower-loading">暂未取得试炼记录，请重新进入。</div>';
      toast(e.message);
    }
  }
}

async function executeTowerAction(action, count, item) {
  if (towerUI.busy || !Store.ready()) return;
  const t = SAVE.tower;
  const fields = { choice: String(t.round), count: Number(count) };
  if (action === 'tower_fight') {
    const s = towerStrategyState(towerUI.view);
    if (!t.locked) fields.squad = [...SAVE.squad];
    fields.item_id = `${s.oathId}:${s.roadId}`;
  } else if (item) {
    fields.item_id = item;
  }
  towerUI.confirming = null;
  towerUI.mobilePrepOpen = false;
  const epoch = Store.sessionEpoch;
  towerUI.busy = true;
  document.querySelectorAll('#tower-body [data-tower-action],#tower-body [data-tower-confirm]').forEach(b => { b.disabled = true; });
  try {
    const result = await Store.mutate(action, fields);
    if (epoch !== Store.sessionEpoch || !Store.ready() || !result || document.body.dataset.page !== 'page-tower') return;
    if (result.activity_battle) { return showActivityBattle(result.activity_battle, result.save?.tower?.last_battle_id); }
    toast(result.drops?.join(' · ') || '试炼进度已更新');
  } catch(error) {
    if(epoch===Store.sessionEpoch&&document.body.dataset.page==='page-tower')toast(error.message||'试炼操作未完成，请重试');
  } finally {
    if (epoch === Store.sessionEpoch) {
      towerUI.busy = false;
      if (document.body.dataset.page === 'page-tower') await renderTower();
    }
  }
}

async function towerClick(event) {
  const closePrep = event.target.closest('[data-tower-close-prep]');
  if (closePrep) {
    towerUI.mobilePrepOpen = false;
    towerUI.confirming = null;
    refreshTowerDeck();
    return;
  }
  const button = event.target.closest('button');
  if (!button || button.disabled || !Store.ready()) return;
  if (button.dataset.nav) return nav(button.dataset.nav);
  if (button.dataset.towerTab) return towerOpenPanel(button.dataset.towerTab);
  if (button.dataset.towerShopTab) { towerUI.shopTab = button.dataset.towerShopTab; return towerOpenPanel('shop'); }
  if (button.dataset.towerOpenPrep !== undefined) {
    towerUI.mobilePrepOpen = true;
    refreshTowerDeck();
    return;
  }
  if (button.dataset.selectOath) {
    if (SAVE.tower.blessing) return;
    towerUI.selectedOath = button.dataset.selectOath;
    refreshTowerDeck();
    return;
  }
  if (button.dataset.selectRoad) {
    towerUI.selectedRoad = button.dataset.selectRoad;
    refreshTowerDeck();
    return;
  }
  if (button.dataset.towerCancelConfirm !== undefined) {
    towerUI.confirming = null;
    refreshTowerDeck();
    return;
  }
  if (button.dataset.towerConfirm === 'fight') {
    return executeTowerAction('tower_fight', SAVE.tower.cleared + 1);
  }
  if (button.dataset.towerConfirm === 'reset') {
    return executeTowerAction('tower_reset', SAVE.tower.cleared);
  }
  if (button.dataset.towerScene) {
    const action = button.dataset.towerScene;
    if (action === 'locate') towerScene?.locate();
    else if (action === 'prev' || action === 'next') towerScene?.page(action === 'prev' ? -1 : 1);
    else pulseTowerDeck();
    return;
  }
  if (button.dataset.towerReplay) return replayActivityBattle(button.dataset.towerReplay);

  const action = button.dataset.towerAction;
  if (!action || towerUI.busy) return;
  const t = SAVE.tower;
  if (action === 'tower_reset') {
    towerUI.confirming = 'reset';
    if (window.innerWidth < 1060) towerUI.mobilePrepOpen = true;
    refreshTowerDeck();
    return;
  }
  if (action === 'tower_fight') {
    if (!t.locked) {
      towerUI.confirming = 'lock_fight';
      if (window.innerWidth < 1060) towerUI.mobilePrepOpen = true;
      refreshTowerDeck();
      return;
    }
    return executeTowerAction('tower_fight', Number(button.dataset.count));
  }
  return executeTowerAction(action, Number(button.dataset.count), button.dataset.item);
}


function showActivityBattle(receipt,id,continuation=null){
  if(typeof setGuildWarReplayContext==='function')setGuildWarReplayContext(continuation);
  lastActivityBattle={receipt,id,epoch:Store.sessionEpoch};
  return resumeBattle({id:id||'activity',activity_battle:receipt,result:receipt.report,ready_at:Store.serverNow()+receipt.report.duration_ms});
}
function finishActivityReplay(battle){
  if(!battleCurrent(battle)||!battle.activityBattle)return;
  battle.settled=true;battleRunning=false;renderBattleControls(battle,'挑战已结算');
  const continuation=typeof finishGuildWarSequence==='function'&&finishGuildWarSequence(battle);
  if(continuation)return;
  const receipt=battle.activityBattle;
  if (receipt.mode === 'bounty') {
    showModal(`<h3>${esc(receipt.result_label || (battle.report.win ? '对决胜利' : '对决结束'))}</h3><p>${esc(receipt.name)}</p><ul>${(receipt.drops || []).map(drop => `<li>${esc(drop)}</li>`).join('')}</ul><button class="replay-return" onclick="leaveActivityReplay()">返回赏金竞技场</button>`);
    return;
  }
  showBattleScroll(battle, {title:receipt.result_label || (battle.report.win ? '挑战胜利' : '挑战结束'), win:battle.report.win,
    details:typeof guildWarReplayStatsMarkup==='function' ? guildWarReplayStatsMarkup(receipt) : '', drops:receipt.drops,
    actions:'<button type="button" onclick="leaveActivityReplay()">返回玩法</button>'});
}
function leaveActivityReplay(){
  if(typeof cancelGuildWarReplay==='function')cancelGuildWarReplay();
  const mode=BAT?.activityBattle?.mode||lastActivityBattle?.receipt.mode;
  if(BAT?.activityBattle){BAT.abort=true;window.BattleMotion?.cancelBattleMotion(BAT);BAT=null;battleRunning=false;}
  closeModal(true);nav(({tower:'page-tower',bounty:'page-bounty',guildwar:'page-guildwar',awakening:'page-growth',dual:'page-growth'})[mode]||'page-home');
}
async function replayActivityBattle(id){
  const epoch=Store.sessionEpoch;
  try{const receipt=await Store.api(SITE.ep.activityReplay+'?request_id='+encodeURIComponent(id),'GET');if(epoch===Store.sessionEpoch)showActivityBattle(receipt,id);}catch(e){toast(e.message);}
}
