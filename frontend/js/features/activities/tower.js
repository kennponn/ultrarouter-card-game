function towerGirlById(id) {
  if (!id) return undefined;
  if (typeof GIRLS_BY_ID !== 'undefined') return GIRLS_BY_ID.get(id);
  if (typeof GIRLS !== 'undefined' && Array.isArray(GIRLS)) {
    if (towerGirlById.src !== GIRLS) {
      towerGirlById.src = GIRLS;
      towerGirlById.map = new Map(GIRLS.map(girl => [girl.id, girl]));
    }
    return towerGirlById.map.get(id);
  }
  return undefined;
}
const TOWER_ICONS = {
  history: 'assets/ui/module-replica/harbor/coffer.webp',
  loot: 'assets/ui/tower-v2/node-chest.webp',
  shop: 'assets/ui/tower-v2/icon-shop.webp',
  ranking: 'assets/ui/tower-v2/icon-ranking.webp',
  coin: 'assets/ui/items/trial_coin.webp',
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

  const ids = t.locked?.squad || SAVE.mode_squads?.tower || SAVE.squad;
  const girlsSnap = t.locked?.girls || SAVE.girls;
  const avgLevel = ids.length ? Math.round(ids.reduce((acc, id) => acc + (girlsSnap[id]?.level ?? 1), 0) / ids.length) : 0;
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
  const prizes = r => ({ limited_ticket: r.tickets, [`gem_xp_${tier}`]: r.stones, [`chip_xp_${tier}`]: r.stones, [`curio_xp_${tier}`]: r.stones, ...(r.boxes ? { gear_material_box: r.boxes } : {}), trial_coin: r.coins, weapon_core: r.rare });
  return `<div class="tower-rank-columns"><section class="tower-standings"><header class="tower-panel-summary">${towerArt('ranking', 'summary-ico')}<div><strong>${view.rank ? `当前第 ${view.rank} 名` : '尚未上榜'}</strong><p>每日 00:00（北京时间）<br>按本轮层数结算，奖励通过邮件发放</p></div></header><section class="tower-rank-current"><div class="rank-cur-head"><h4>当前名次预计结算奖励</h4><span class="rank-tier-chip">当前强化石档位：${['', '初级', '中级', '高级'][tier]}</span></div>${current ? towerLoot(prizes(current)) : '<p class="tower-panel-note">本轮通关至少 1 层后即可参与每日排名结算。</p>'}</section><h4>每日层数排行榜</h4><ol class="fleet-list tower-board-list">${view.board.map((e, i) => `<li class="fleet-row ${e.me ? 'is-me' : ''} ${i < 3 ? 'top-' + (i + 1) : ''}"><b class="rank-medal">${i + 1}</b><span class="rank-name">${esc(e.name)}${e.me ? '<em>我</em>' : ''}</span><strong class="rank-floor">${e.cleared} 层</strong></li>`).join('') || '<li>暂无通关记录</li>'}</ol></section><section class="tower-awards"><h4>名次奖励</h4><div class="tower-rank-rewards">${rewards.map((r, i) => {
    const low = i ? rewards[i - 1].max_rank + 1 : 1, label = !r.max_rank ? `第 ${low} 名及以后` : low === r.max_rank ? `第 ${low} 名` : `第 ${low}–${r.max_rank} 名`;
    return `<article class="tower-rank-tier ${r === current ? 'is-current' : ''}"><h5>${i<3?`<b>${i+1}</b>`:''}<span>${label}</span>${r === current ? '<small>当前档位</small>' : ''}</h5>${towerLoot(prizes(r))}</article>`;
  }).join('')}<p class="tower-panel-note">万能强化石等级随本轮已开放上限递增：1–74 层初级、75–149 层中级、150–500 层高级。同层按达成时间先到优先。</p></div></section></div>`;
}

function towerShopMarkup(view) {
  const t = SAVE.tower, shards = towerUI.shopTab === 'shards';
  const allOffers = view.rules.offers || [];
  const shardCount = allOffers.filter(o => o.resource.startsWith('shard:')).length;
  const matCount = allOffers.length - shardCount;
  const offers = allOffers.filter(o => o.resource.startsWith('shard:') === shards);
  const balance = Number(SAVE.mats.trial_coin || 0);
  return `<header class="tower-panel-summary">${towerArt('shop', 'summary-ico')}<div><strong class="shop-balance-line">${towerArt('coin', 'inline-coin')}<span>${balance.toLocaleString('zh-CN')}</span><small>试炼币</small></strong><p>每周一 00:00（北京时间）轮换 4 位英雄碎片并重置全部限购</p></div></header><nav class="tower-shop-tabs" aria-label="试炼商品分类">${[['shards', `英雄碎片 (${shardCount})`], ['materials', `培养物资 (${matCount})`]].map(([id, label]) => `<button type="button" data-tower-shop-tab="${id}" aria-pressed="${towerUI.shopTab === id}">${label}</button>`).join('')}</nav>${shards ? '<p class="tower-panel-note">本周精选 4 位伙伴 · 每份含 5 枚碎片 · 每位限购 4 份</p>' : '<p class="tower-panel-note">培养物资与高阶奇物自选箱每周一补货，试炼币重置后永久保留。</p>'}<div class="tower-shop-grid">${offers.map(o => {
    const girl = shards ? towerGirlById(o.resource.slice(6)) : null, bought = t.bought[o.id] || 0, sold = bought >= o.limit, canAfford = balance >= o.price;
    const pct = Math.min(100, Math.round((bought / Math.max(1, o.limit)) * 100));
    const btnLabel = sold ? '本周售罄' : `${o.price.toLocaleString('zh-CN')} 试炼币`;
    const max = Math.min(o.limit - bought, Math.floor(balance / o.price));
    const quantity = max > 1 ? `<div class="tower-buy-quantity"><label>份数 <select data-tower-quantity>${Array.from({length:max}, (_,i) => `<option value="${i+1}">${i+1} 份 · 共 ${o.amount*(i+1)}</option>`).join('')}</select></label><button type="button" data-tower-max="${max}">最大</button></div>` : '';
    return `<article class="shop-card ${sold ? 'is-sold' : ''}">${girl ? `<div class="tower-shop-hero"><div class="shop-hero-frame r-${esc(girl.rarity)}"><img src="${esc(girl.img)}" alt="" loading="lazy"></div><div><span class="shop-rar-pill r-${esc(girl.rarity)}">${esc(girl.rarity || '')} · 碎片</span><h4>${esc(girl.name)}</h4><span class="shop-amt">×${o.amount} 枚</span></div></div>` : `<div class="shop-mat-box">${towerLoot({ [o.resource]: o.amount })}</div>`}<div class="shop-limit-row"><small>本周已购 ${bought}/${o.limit}</small><span class="shop-limit-bar"><i style="width:${pct}%"></i></span></div>${quantity}<button type="button" class="shop-buy-btn ${sold ? 'is-sold' : !canAfford ? 'is-short' : ''}" data-tower-action="tower_shop" data-count="1" data-item="${esc(o.id)}" ${sold || !canAfford || towerUI.busy ? 'disabled' : ''}>${!sold ? towerArt('coin', 'btn-coin') : ''}<span>${btnLabel}</span></button></article>`;
  }).join('') || '<p class="tower-panel-note">本周货架暂未取得，请重新打开商店。</p>'}</div>`;
}

function towerUpdateQuantity(select) {
  const buy = select.closest('.shop-card').querySelector('[data-tower-action="tower_shop"]');
  const offer = towerUI.view.rules.offers.find(o => o.id === buy.dataset.item);
  const count = Number(select.value);
  if (!offer || !Number.isSafeInteger(count) || count < 1) return;
  buy.dataset.count = String(count);
  buy.querySelector('span').textContent = `${(offer.price * count).toLocaleString('zh-CN')} 试炼币`;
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
  window.UI?.enhanceContainer?.(dialog);
  dialog.addEventListener('close', () => { if (towerUI.panel === dialog) towerUI.panel = null; dialog.remove(); });
  dialog.onchange = event => {
    if (event.target.matches('[data-tower-quantity]')) towerUpdateQuantity(event.target);
  };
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
    scroll.scrollTop = node ? scroll.scrollTop + node.getBoundingClientRect().top - scroll.getBoundingClientRect().top - (scroll.clientHeight-node.offsetHeight)/2 : scroll.scrollHeight;
  }
}

function towerCommandDeckMarkup(view) {
  const s = towerStrategyState(view);
  const { t, d, stage, nextFloor, needed, roadLocked, oathLocked, reachableIds, oathId, roadId, oathObj, roadObj, ids, girlsSnap, avgLevel, levelBadge, floorTypeLabel, coinReward, migration } = s;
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
        return `<button type="button" title="${esc(o.desc || meta.tags.join(' · '))}" class="oath-card tone-${meta.tone}${selected ? ' is-selected' : ''}" data-select-oath="${esc(o.id)}" role="radio" aria-checked="${selected}">
          <span class="oath-card-top">${towerArt('oath-' + o.id, 'oath-ico')}<span class="oath-check" aria-hidden="true">${selected ? '✓' : ''}</span></span>
          <strong>${esc(o.name)}</strong>
          <span class="oath-tags">${meta.tags.map(tag => `<i>${esc(tag)}</i>`).join('')}</span>
        </button>`;
      }).join('')}
    </div>`;

  const routeSection = !d ? '' : `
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
      return `<button type="button" class="deck-hero-slot is-empty" ${!t.locked ? 'data-tower-edit' : 'disabled'} title="点击前往编队上阵"><span>+</span><small>${idx < 3 ? '前' : '后'}${idx + 1}</small></button>`;
    }
    const g = towerGirlById(id), own = girlsSnap[id];
    if (!g) return '';
    return `<div class="deck-hero-slot r-${esc(g.rarity)}" title="${esc(g.name)} Lv.${own?.level ?? 1}">
      <img src="${esc(g.img)}" alt="${esc(g.name)}" loading="lazy">
      <span class="hero-lv">Lv.${own?.level ?? 1}</span>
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
        <button type="button" class="deck-btn-primary" data-tower-confirm="fight" data-tower-round="${t.round}" data-count="${t.cleared+1}" data-squad="${esc(ids.join())}" ${towerUI.busy ? 'disabled' : ''}>确认锁定并出战</button>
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
        <button type="button" class="deck-btn-danger" data-tower-confirm="reset" data-tower-round="${t.round}" data-count="${t.cleared}" ${towerUI.busy ? 'disabled' : ''}>确认重置本轮</button>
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
            ? `挑战第 ${nextFloor} 层`
            : `挑战第 ${nextFloor} 层`;

  return `
    <header class="trial-head"><i class="sea-icon si-compass"></i>${clearedAll ? '天顶制霸 · 500 层' : `第${nextFloor}层 · ${esc(stage?.name || '试炼圣塔')}`}</header>
    <div class="trial-status">
      ${t.failed ? `<div class="deck-status-banner is-failed"><strong>本轮挑战已止步第 ${t.cleared + 1} 层</strong><p>本轮成绩定格于第 ${t.cleared} 层，历史突破奖励已安全保留。点击下方「重置本轮」即可重新整备并一键扫荡恢复进度。</p></div>` : ''}
      ${clearedAll ? `<div class="deck-status-banner is-complete"><strong>恭喜制霸试炼之塔全部 500 层！</strong><p>您已登临天顶终裁。可随时重置本轮并一键扫荡至 500 层，或在左侧领取全部历史突破宝箱。</p></div>` : ''}
      ${migration ? `<div class="deck-status-banner is-failed"><strong>新版试炼规则已上线</strong><p>请先点击下方「重置本轮」进入新版圣塔，历史突破宝箱领取权益完整保留。</p></div>` : ''}

    </div>
    <details class="trial-routes">
      <summary><img src="${esc(towerFoe(stage))}" alt="守关者"><span><b>${esc(roadObj?.name || floorTypeLabel)} · ${roadLocked ? '本段沿用' : '选择路线'} ▾</b>
        ${esc(ROUTE_META[roadId]?.ally || '')}<small>推荐 Lv.${s.targetLevel}　${towerArt('coin','mini-coin')} +${coinReward}</small></span></summary>
      <div class="duty-paper"><b>路线抉择 · 第 ${needed}/10 步</b>　每 5 层择路，限同路或相邻路线
        ${routeSection}<p>${esc(mechanicTip)} ${esc(levelBadge.text)} ${esc(levelBadge.detail)}</p></div>
    </details>
    ${oathSection}
    <section class="trial-crew">
      <b>出战阵容 · ${!t.locked && ids.length && ids.every(id=>SAVE.card_power?.[id]) ? `战力 ${ids.reduce((v,id)=>v+SAVE.card_power[id].total,0).toLocaleString()}` : `均级 Lv.${avgLevel}`}</b>
      ${!t.locked ? '<button type="button" data-tower-edit>调整编队 ›</button>' : '<span class="lock-pill">本轮已锁定</span>'}
      <div class="deck-squad-row">${squadSlots}</div>
    </section>
    <footer class="deck-footer">
      ${confirmStrip}
      ${!towerUI.confirming && sweep.ready ? `<button type="button" class="deck-btn-sweep" data-tower-action="tower_sweep" data-count="${t.sweep_target}" ${towerUI.busy ? 'disabled' : ''}>${towerArt('sweep', 'btn-ico')}<span>一键扫荡至第 ${t.sweep_target} 层 · 自动领奖</span></button>` : ''}
      ${!towerUI.confirming ? `<div class="deck-primary-row">
        ${ids.length < 6 && !t.locked && !t.failed && !clearedAll
          ? '<button type="button" class="deck-btn-primary" data-tower-edit>前往编队补齐 6 名伙伴</button>'
          : `<button type="button" class="deck-btn-primary" data-tower-action="tower_fight" data-count="${nextFloor}" ${!canFight ? 'disabled' : ''}>${towerArt('fight', 'btn-ico')}<span>${esc(fightLabel)}</span></button>`}
      </div>
      <div class="deck-utility-row">
        <button type="button" class="deck-util-btn" data-tower-action="tower_reset" data-count="${t.cleared}" ${resetUsed || towerUI.busy ? 'disabled' : ''}>重置本轮 <i>${resetUsed ? '0/1' : '1/1'}</i></button>
        ${!sweep.ready ? `<span class="deck-sweep-hint" title="${esc(sweep.note)}">扫荡：${esc(t.cleared || t.locked ? '重置后可用' : '通关后开启')}</span>` : ''}
        ${t.last_battle_id ? `<button type="button" class="deck-util-btn is-replay" data-tower-replay="${esc(t.last_battle_id)}">上次回放</button>` : ''}
      </div>` : ''}
    </footer>
  `;
}

function towerFoe(stage) {
  const id = stage?.team?.[0];
  if (/^m[0-9]+$/.test(id)) return `content/monsters/${id}/portrait.webp`;
  return towerGirlById(id)?.img || TOWER_ICONS.record;
}

function openTowerFormation() {
  if (!Store.ready() || SAVE.tower.locked || towerUI.busy) return;
  showModal(`<div class="stage-launch is-preparing"><div data-stage-prep>
    ${stagePreparationHTML('tower','试炼之塔','onclick="closeModal()"')}</div>
    <button type="button" class="sea-btn" data-stage-confirm onclick="if (!modeSquadUI.busy) closeModal()">完成布阵</button></div>`);
}

function towerSceneMarkup(view) {
  const t = SAVE.tower, count = towerHistoryCount();
  return `<div class="tower-scene trial-view">
    <header class="duty-bar"><button class="duty-back" aria-label="返回" onclick="navigateBackFromSubpage()"></button>
      <b>试炼之塔</b><button class="duty-paper" data-tower-scene="locate">${t.cleared} / 500 层</button>
      <span class="duty-balance"><i class="sea-icon si-coin"></i>${SAVE.gold || 0}</span><span class="duty-balance"><i class="sea-icon si-gem"></i>${SAVE.token || 0}</span>
      <details class="duty-help"><summary>?</summary><div class="duty-paper">首次出战锁定阵容与誓约。每 5 层选择路线，每 50 层可领取历史宝箱。战败后可重置本轮。点击层数定位当前关。<p>历史最高 ${t.best} 层</p></div></details>
    </header>
    <nav class="trial-menu">${[['history','奖励宝箱'],['shop','试炼商店'],['ranking','排行榜']].map(([key,label])=>`<button class="duty-paper" data-tower-tab="${key}">${towerArt(key)}${label}${key==='history' && count ? `<em>${count}</em>` : ''}</button>`).join('')}</nav>
    <div class="trial-map"><div id="stage" class="trial-floors duty-paper" tabindex="0" aria-label="上下滚动查看试炼楼层"></div>
      <div class="trial-pager"><button data-tower-scene="prev">↓ 下段</button><button data-tower-scene="locate">定位</button><button data-tower-scene="next">↑ 上段</button></div>
    </div>
    <aside class="trial-deck duty-paper" id="tower-command-deck" aria-label="出征筹备指挥台">${towerCommandDeckMarkup(view)}</aside>
  </div>`;
}

function refreshTowerDeck() {
  if (!towerUI.view) return;
  const active=document.activeElement;
  const selection=active?.dataset.selectOath?['data-select-oath',active.dataset.selectOath]:active?.dataset.selectRoad?['data-select-road',active.dataset.selectRoad]:null;
  const deck = document.getElementById('tower-command-deck');
  if (deck) deck.innerHTML = towerCommandDeckMarkup(towerUI.view);
  if(selection)[...deck.querySelectorAll(`[${selection[0]}]`)].find(button=>button.getAttribute(selection[0])===selection[1])?.focus({preventScroll:true});
}

function pulseTowerDeck() {
  const deck = document.getElementById('tower-command-deck');
  if (!deck) return;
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
}

function towerResource(id) { return Store.profile?.items?.items?.[id]?.name || ({ gold: '金币', trial_coin: '试炼币', effort_stone: '普通努力值', effort_advanced: '高级努力值', gear_material_box: '装备强化随机礼包' })[id] || id; }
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
  towerUI.panel = null; body.innerHTML = towerMarkup(towerUI.view); body.onclick = towerClick; towerMount(); window.UI?.enhanceContainer?.(body);
  if (kind) towerOpenPanel(kind, { scrollTop });
}
async function renderTower() {
  if (!requireGame()) return;
  const body = document.getElementById('tower-body'), epoch = Store.sessionEpoch, request = ++towerUI.request;
  if (towerUI.epoch !== epoch) {
    towerUI.panel?.remove(); towerUI.panel = null; towerUI.epoch = epoch;
    towerUI.tab = 'climb'; towerUI.shopTab = 'shards'; towerUI.view = null; towerUI.etag = ''; towerUI.pending = null;
    towerUI.busy = false; towerUI.confirming = null; towerUI.selectedOath = ''; towerUI.selectedRoad = '';
  }
  if (!towerUI.view) body.innerHTML = '<div class="tower-loading" role="status">正在展开晴空圣塔…</div>';
  try {
    // The server validates day/week, ranking, rules and revision via the view ETag.
    const cache = towerUI.view, revision = Store.revision;
    const tag = cache && cache.revision === revision && !Store.isDayChanged?.() ? towerUI.etag : '';
    let pending = towerUI.pending;
    if (!pending || pending.revision !== revision || pending.tag !== tag || pending.cache !== cache) {
      const promise = typeof Store.apiWithMeta === 'function'
        ? Store.apiWithMeta(SITE.ep.tower, 'GET', null, tag ? {'If-None-Match':tag} : null)
        : Store.api(SITE.ep.tower, 'GET').then(data => ({status:200, data}));
      towerUI.pending = pending = {promise, revision, tag, cache};
    }
    let response;
    try { response = await pending.promise; }
    finally { if (towerUI.pending === pending) towerUI.pending = null; }
    const view = response.data;
    if (epoch !== Store.sessionEpoch || request !== towerUI.request || document.body.dataset.page !== 'page-tower') return;
    if (response.status === 304) {
      if (!tag || cache !== towerUI.view || revision !== Store.revision) {
        towerUI.etag = '';
        return renderTower();
      }
      paintTower(); renderTopbar();
      return;
    }
    if (!view || (Number.isSafeInteger(view.revision) && view.revision < Store.revision)) return;
    if (view.save) Store.applyState(view);
    towerUI.etag = response.etag || '';
    towerUI.view = view; paintTower(); renderTopbar();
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
  // Buttons can outlive a profile update. Recheck before locking the deck or
  // starting a request, and rebuild the choices from the current save.
  function reject(message) {
    towerUI.confirming = null;
    if (action === 'tower_shop') towerOpenPanel('shop');
    else if (action === 'tower_claim') towerOpenPanel('history');
    else refreshTowerDeck();
    toast(message);
  }
  if (Store.isHydrating || Store.mutationBusy) return toast('正在同步档案，请稍候再操作');
  if (!Number.isSafeInteger(count) || count < (action === 'tower_reset' ? 0 : 1)) return reject('数量已变化，请重新选择');
  if (action === 'tower_fight' && (t.failed || count !== t.cleared+1 || t.cleared >= towerUI.view.rules.floors))
    return reject('本轮进度已变化，请查看当前楼层或重置试炼');
  if (action === 'tower_reset' && count !== t.cleared) return reject('楼层已变化，请重新确认重置');
  if (action === 'tower_sweep' && (!towerSweepState().ready || count !== t.sweep_target))
    return reject('扫荡进度已变化，请查看本轮可扫荡层数');
  if (action === 'tower_claim' && (count > t.best || t.claims?.[count])) return reject('奖励已领取或尚未达成，请重新选择');
  if (action === 'tower_chest' && (count % 5 || count > t.cleared || t.chests?.[count]))
    return reject('请先通关对应楼层，并选择尚未领取的五层宝箱');
  if (action === 'tower_shop') {
    const offer = towerUI.view.rules.offers.find(o => o.id === item);
    if (!offer || count > offer.limit - (t.bought?.[item] || 0)) return reject('商品或剩余限购数量已变化，请重新选择');
    if (offer.price * count > (SAVE.mats.trial_coin || 0)) return reject('试炼币不足，请减少份数或选择其他商品');
  }
  const fields = { choice: String(t.round), count: Number(count) };
  if (action === 'tower_fight') {
    const s = towerStrategyState(towerUI.view);
    const squad = t.locked?.squad || SAVE.mode_squads?.tower || SAVE.squad;
    const problem = globalThis.HarborAccess?.squadProblem?.(squad,6,!!t.locked);
    if (problem) return toast(problem);
    if (!Array.isArray(squad) || squad.length !== 6 || new Set(squad).size !== 6 || squad.some(id => !id)) {
      return toast(t.locked ? '本轮阵容已变化，请刷新试炼记录' : '请先编满 6 名伙伴');
    }
    if (!t.locked) fields.squad = [...squad];
    fields.item_id = `${s.oathId}:${s.roadId}`;
  } else if (item) {
    fields.item_id = item;
  }
  towerUI.confirming = null;

  const epoch = Store.sessionEpoch;
  towerUI.busy = true;
  document.querySelectorAll('#tower-body [data-tower-action],#tower-body [data-tower-confirm]').forEach(b => { b.disabled = true; });
  if (action === 'tower_fight') {
    const button = document.querySelector('#tower-body [data-tower-confirm="fight"], #tower-body [data-tower-action="tower_fight"]');
    if (button) {
      button.setAttribute('aria-busy', 'true');
      (button.querySelector('span') || button).textContent = '正在挑战…';
    }
  }
  let needsViewFetch = true;
  try {
    const result = await Store.mutate(action, fields);
    if (epoch !== Store.sessionEpoch || !Store.ready() || !result || document.body.dataset.page !== 'page-tower') return;
    if (result.activity_battle) { return showActivityBattle(result.activity_battle, result.save?.tower?.last_battle_id); }
    toast(result.drops?.join(' · ') || '试炼进度已更新');
    if (towerUI.view && ['tower_shop', 'tower_claim', 'tower_chest'].includes(action)) {
      needsViewFetch = false;
    }
  } catch(error) {
    if(epoch===Store.sessionEpoch&&document.body.dataset.page==='page-tower')toast(error.message||'试炼操作未完成，请重试');
  } finally {
    if (epoch === Store.sessionEpoch) {
      towerUI.busy = false;
      if (document.body.dataset.page === 'page-tower') {
        if (needsViewFetch) await renderTower();
        else { paintTower(); renderTopbar(); }
      }
    }
  }
}

async function towerClick(event) {
  const button = event.target.closest('button');
  if (!button || button.disabled || !Store.ready()) return;
  if (button.hasAttribute('data-tower-edit')) return openTowerFormation();
  if (button.dataset.nav) return nav(button.dataset.nav);
  if (button.dataset.towerTab) return towerOpenPanel(button.dataset.towerTab);
  if (button.dataset.towerShopTab) { towerUI.shopTab = button.dataset.towerShopTab; return towerOpenPanel('shop'); }
  if (button.dataset.towerMax) {
    const field = button.closest('.shop-card').querySelector('[data-tower-quantity]');
    field.value = button.dataset.towerMax;
    return towerUpdateQuantity(field);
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
  if (['fight','reset'].includes(button.dataset.towerConfirm)) {
    const fight = button.dataset.towerConfirm === 'fight';
    if (Number(button.dataset.towerRound) !== SAVE.tower.round ||
        (fight && (SAVE.tower.locked || button.dataset.squad !== (SAVE.mode_squads?.tower || SAVE.squad).join()))) {
      towerUI.confirming = null;
      refreshTowerDeck();
      return toast('试炼轮次或阵容已变化，请核对后重新确认');
    }
    return executeTowerAction(fight ? 'tower_fight' : 'tower_reset', Number(button.dataset.count));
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
    refreshTowerDeck();
    return;
  }
  if (action === 'tower_fight') {
    if (!t.locked) {
      towerUI.confirming = 'lock_fight';
      refreshTowerDeck();
      return;
    }
    return executeTowerAction('tower_fight', Number(button.dataset.count));
  }
  return executeTowerAction(action, Number(button.dataset.count), button.dataset.item);
}


function showActivityBattle(receipt,id,continuation=null){
  if (!receipt?.report?.events?.length) return showBattleStats(receipt);
  if (typeof setGuildWarReplayContext === "function") setGuildWarReplayContext(continuation);
  lastActivityBattle={receipt,id,epoch:Store.sessionEpoch};
  return resumeBattle({id:id||'activity',activity_battle:receipt,result:receipt.report,ready_at:Store.serverNow()+receipt.report.duration_ms});
}
function finishActivityReplay(battle){
  if(!battleCurrent(battle)||!battle.activityBattle)return;
  battle.settled=true;battleRunning=false;renderBattleControls(battle,'挑战已结算');
  if (typeof finishGuildWarSequence === "function" && finishGuildWarSequence(battle)) return;
  const receipt=battle.activityBattle;
  if (receipt.mode === 'bounty') {
    const title = receipt.result_label || (battle.report.win ? '对决胜利' : '对决结束');
    showModal(`<h3>${esc(title)}</h3><section class="ba-result ${title === '对决胜利' ? 'ba-victory' : ''}">
      <p>${esc(receipt.name)}</p>${battleStatsMarkup(battle.report, false, ["左方","右方"])}
      ${(receipt.drops || []).map(drop => `<small>${esc(drop)}</small>`).join('')}
      <button class="replay-return" type="button" onclick="replaySettledBattle()">战斗回放</button>
      <button class="replay-return" type="button" onclick="leaveActivityReplay()">返回赏金竞技场</button>
    </section>`);
    return;
  }
  showBattleScroll(battle, {title:receipt.result_label || (battle.report.win ? '挑战胜利' : '挑战结束'), win:battle.report.win,
    sides:receipt.mode === 'guildwar' ? ["左方","右方"] : undefined, drops:receipt.drops,
    actions:receipt.mode === 'guildwar' ? '<button type="button" onclick="leaveActivityReplay()">返回公会战</button>'
      : '<button type="button" onclick="leaveActivityReplay()">返回玩法</button>'});
}
function leaveActivityReplay(){
  if(typeof cancelGuildWarReplay==='function')cancelGuildWarReplay();
  const mode=BAT?.activityBattle?.mode||lastActivityBattle?.receipt.mode;
  if(BAT?.activityBattle){BAT.abort=true;window.BattleMotion?.cancelBattleMotion(BAT);BAT=null;battleRunning=false;}
  closeModal(true);nav(({adventure:'page-adventure',almanac:'page-almanac',seven_day:'page-seven-day',tower:'page-tower',bounty:'page-bounty',guildwar:'page-guildwar',awakening:'page-growth',dual:'page-growth'})[mode]||'page-home');
}
async function replayActivityBattle(id){
  const epoch=Store.sessionEpoch;
  try{const replayPath=SITE.ep.activityReplay+'?request_id='+encodeURIComponent(id);const receipt=await (typeof Store.fetchReplay==='function'?Store.fetchReplay(replayPath):Store.api(replayPath,'GET'));if(epoch===Store.sessionEpoch)showActivityBattle(receipt,id);}catch(e){toast(e.message);}
}
