let worldPoolState = null;

function currentWorldPool() {
  if (!worldPoolState || worldPoolState.epoch !== Store.sessionEpoch || worldPoolState.owner !== Store.authUserId) {
    worldPoolState = {epoch: Store.sessionEpoch, owner: Store.authUserId, view: null, pending: null, busy: false, error: "", drops: [], readAt: 0, tab: "rank", panel: ""};
  }
  return worldPoolState;
}

function worldPoolVisible() {
  return Store.ready() && document.body.dataset.page === "page-gacha" && drawPoolState().id === "world";
}

function paintWorldIfVisible(state) {
  if (state === currentWorldPool() && worldPoolVisible()) renderWorldPool(document.getElementById("artifact-draw"));
}

function refreshWorldPool() {
  const state = currentWorldPool();
  if (!worldPoolVisible() || state.pending) return state.pending;
  state.error = "";
  state.pending = Promise.resolve().then(() => Store.api(SITE.ep.world, "GET")).then(view => {
    if (state !== currentWorldPool() || !Store.ready()) return;
    if (!view?.me || !GIRLS.some(girl => girl.id === view.hero) || !Array.isArray(view.board) || !Array.isArray(view.chests) || !Array.isArray(view.tiers)) throw new Error("服务器活动信息不完整");
    state.view = view;
  }).catch(error => { state.error = error.message || "无法同步强者世界"; }).finally(() => {
    state.readAt = Store.serverNow();
    state.pending = null;
    paintWorldIfVisible(state);
  });
  return state.pending;
}

function worldActionButton(action, week, amount, label, disabled = false) {
  return `<button type="button" class="sw-small-button" data-world-action="${action}" data-week="${esc(week)}"${amount === null ? "" : ` data-count="${amount}"`}${disabled ? " disabled" : ""}>${esc(label)}</button>`;
}

function worldRankBadge(rank, end = rank) {
  return `<span class="sw-rank-badge${rank !== end ? " is-range" : ""}" data-rank="${rank <= 3 && rank === end ? rank : 4}">${rank === end ? rank : `${rank}–${end}`}</span>`;
}

function worldRankMinimum(view) {
  return Number.isSafeInteger(view?.rank_min_points) && view.rank_min_points > 0 ? view.rank_min_points : 51;
}

function worldBoardMarkup(rows) {
  if (!rows?.length) return '<div class="sw-empty"><span aria-hidden="true">✦</span><p>虚位以待</p><small>积累积分，达到门槛后争夺前 20 名！</small></div>';
  return `<ol class="sw-ranking">${rows.map(entry => `<li class="sw-rank-row${entry.self ? " is-self" : ""}">${worldRankBadge(entry.rank)}<span class="sw-player-name">${esc(entry.name)}${entry.self ? '<small>（我）</small>' : ""}</span><span class="sw-rank-score" data-rank="${Math.min(entry.rank,4)}"><b>${entry.points}</b> 积分</span></li>`).join("")}</ol>`;
}

function worldTierMarkup(view, hero) {
  return `<ol class="sw-ranking sw-reward-list">${view.tiers.map((tier,index) => {
    const from = index ? view.tiers[index-1].through + 1 : 1;
    return `<li class="sw-rank-row">${worldRankBadge(from,tier.through)}<span class="sw-tier-caption">${from === tier.through ? `第 ${from} 名` : `第 ${from}–${tier.through} 名`}</span><span class="sw-shard-prize"><img src="${esc(hero.img)}" alt=""><span>${esc(hero.name)}碎片<b>×${tier.shards}</b></span></span></li>`;
  }).join("")}</ol>`;
}

function worldChestMarkup(entry, chests, busy, past = false) {
  return chests.map((chest,index) => {
    const claimed = Boolean((entry.chest_mask || 0) & (1 << index)), reached = entry.points >= chest.points;
    if (past && (claimed || !reached)) return "";
    const kind = Math.min(3, 1 + Math.floor(index * 3 / chests.length)), status = claimed ? "已领取" : reached ? "领取" : "未达成";
    const prize = `碎片 ×${chest.shards}${chest.tickets ? ` · 限定券 ×${chest.tickets}` : ""}`;
    return `<button type="button" class="sw-chest${reached && !claimed ? " is-ready" : ""}${claimed ? " is-claimed" : ""}" data-world-action="world_chest" data-week="${esc(entry.week)}" data-count="${chest.points}" aria-label="${chest.points} 积分宝箱，${esc(prize)}，${status}" title="${esc(prize)}"${busy || claimed || !reached ? " disabled" : ""}><span class="sw-chest-points">${chest.points} 积分</span><img src="assets/gen/ui-box-${kind}${claimed ? "-open" : ""}.webp" alt=""><span class="sw-chest-prize" data-item-compact>${prize}</span><strong>${status}</strong></button>`;
  }).join("");
}

function worldGirlById(id) {
  if (!id) return undefined;
  if (typeof GIRLS_BY_ID !== "undefined") return GIRLS_BY_ID.get(id);
  if (typeof GIRLS !== "undefined" && Array.isArray(GIRLS)) {
    if (worldGirlById.src !== GIRLS) {
      worldGirlById.src = GIRLS;
      worldGirlById.map = new Map(GIRLS.map(girl => [girl.id, girl]));
    }
    return worldGirlById.map.get(id);
  }
  return undefined;
}

function worldRankClaim(entry, busy) {
  if (!(entry.final_rank > 0)) return "";
  const hero = worldGirlById(entry.hero);
  return worldActionButton("world_rank", entry.week, null, `第 ${entry.final_rank} 名 · ${hero?.name || "英雄"}碎片 ${entry.prize_shards} · ${entry.rank_claimed ? "已领取" : "领取排名奖励"}`, busy || entry.rank_claimed);
}

function worldPanelMarkup(state, view, hero, busy) {
  if (!state.panel) return "";
  let title, content;
  if (state.panel === "rules") {
    title = "活动规则";
    const modern = Array.isArray(view.card_odds) && view.card_odds.length > 0;
    const names = GIRLS.filter(girl => modern ? cardSources(girl).includes("summon") : girl.rarity === "R" && cardSources(girl).includes("world")).map(girl => `${girl.rarity} · ${esc(girl.name)}`).join("、");
    const odds = modern ? view.card_odds.map(card => `${card.rarity === "R" ? (view.card_odds.some(c=>c.rarity === "S") ? "B / A / R 合计" : "B / A / R / S 合计") : esc(card.rarity)} 整卡 ${(card.basis_points / 100).toLocaleString("zh-CN",{maximumFractionDigits:2})}%`).join("、") : `R 整卡 ${100-view.shard_percent}%`;
    const minimum = worldRankMinimum(view);
    content = `<div class="sw-rule-list"><section><img src="assets/ui/items/ticket.webp" alt=""><div><h4>召唤与积分</h4><p>每抽消耗 1 张限定券，获得 1 积分。</p></div></section>
      <section><img src="assets/ui/module-replica/port/cup.webp" alt=""><div><h4>排名奖励</h4><p>满 ${minimum} 分上榜，前 20 名获得奖励。</p></div></section>
      <section><img src="assets/ui/module-replica/port/chest-5.webp" alt=""><div><h4>限定券来源</h4><p>每日任务积分箱、竞技场排名和本活动积分箱。</p></div></section></div>
      <button type="button" class="sea-btn sw-known" data-world-action="close-panel">知道了</button><details><summary>查看概率详情</summary><p>北京时间每周一 00:00 至周五 24:00 开放召唤，周末休息。本期主角从公布的名单中选取。</p><h4>召唤与积分</h4><p>每抽消耗 1 张限定券，获得 1 积分。每抽 ${view.shard_percent}% 获得 1 枚本期限定碎片，其余结果为${odds}。每次只获得上述一种结果，限定角色不直接出整卡；不计入常驻保底。</p><p>同卡碎片集齐 ${RARITY.SSR.shardToUnlock} 枚后，可在图鉴主动合成。重复整卡自动转为合成该伙伴所需的专属碎片。</p><h4>排名奖励</h4><p>积分超过 ${minimum-1} 分（达到 ${minimum} 分）才有上榜资格，结算时全服前 20 名获得本期英雄碎片。同分先达到者优先，再同分按玩家编号；最终奖励以结算名次为准。已结算往期保留原排名领奖资格。个人积分宝箱不受上榜门槛影响，50 分宝箱仍可领取。</p><h4>普通整卡名单</h4><p>${names}</p></details>`;
    const rotation = (view.rotation || []).map(id => worldGirlById(id)).filter(Boolean);
    if (rotation.length) content += `<h4>轮换卡池</h4><p data-world-rotation>${rotation.map(girl => esc(girl.name)).join(" → ")}</p><p>仅轮换此名单内的角色；已经开启的赛季继续使用原定英雄。</p>`;
    const next = worldGirlById(view.next_hero);
    if (next) content += `<p>下期预告：${esc(next.name)}</p>`;
  } else if (state.panel === "history") {
    title = "往期领奖";
    content = (view.unclaimed || []).map(entry => {
      const girl = worldGirlById(entry.hero);
      if (!girl) return "";
      return `<section class="sw-past-season"><h4>${esc(entry.week)} · ${esc(girl.name)}</h4><p>本期积分：${entry.points}</p><div class="sw-past-chests">${worldChestMarkup(entry,entry.chests || view.chests,busy,true)}</div>${worldRankClaim(entry,busy)}</section>`;
    }).join("") || '<p>暂无待领取的往期奖励。</p>';
    if (view.previous) content += `<h4>${esc(view.previous.week)} 周 · 上期榜单</h4>${worldBoardMarkup(view.previous_board)}`;
  } else {
    title = "奖励一览";
    content = `<h4>${esc(hero.name)} · 本期排名奖励</h4>${worldTierMarkup(view,hero)}<h4>积分宝箱</h4><div class="sw-past-chests">${worldChestMarkup(view.me,view.chests,busy)}</div>${worldRankClaim(view.me,busy)}`;
  }
  return `<div class="sw-overlay"><section class="sw-dialog" data-panel="${esc(state.panel)}" role="dialog" aria-modal="true" aria-labelledby="sw-dialog-title" tabindex="-1"><header><h3 id="sw-dialog-title">${title}</h3><button type="button" id="sw-panel-close" class="sw-close" data-world-action="close-panel" aria-label="关闭${title}">×</button></header><div class="sw-dialog-scroll">${content}</div></section></div>`;
}

function worldRemaining(end, now) {
  const seconds = Math.max(0, Math.floor((end-now)/1000));
  return `${Math.floor(seconds/86400)}天 ${String(Math.floor(seconds/3600)%24).padStart(2,"0")}:${String(Math.floor(seconds/60)%60).padStart(2,"0")}:${String(seconds%60).padStart(2,"0")}`;
}

function renderWorldPool(body) {
  if (!body || !worldPoolVisible()) return;
  const state = currentWorldPool(), view = state.view, now = Store.serverNow();
  const focusId = body.contains(document.activeElement) ? document.activeElement.id : "";
  const listScroll = body.querySelector(".sw-board-scroll")?.scrollTop || 0;
  const panelScroll = body.querySelector(".sw-dialog-scroll")?.scrollTop || 0;
  body.onclick = worldPoolClick;
  body.onkeydown = worldPoolKeydown;
  if (!state.pending && !state.busy && !state.error && (!view || now - state.readAt >= 30000)) refreshWorldPool();
  const reload = `<button type="button" id="sw-refresh" class="sw-refresh" data-world-action="refresh"${state.pending || state.busy ? " disabled" : ""}><span aria-hidden="true">↻</span>${state.pending ? "同步中" : "刷新榜单"}</button>`;
  const status = state.error ? `<div class="sw-status" role="status">${esc(state.error)} · 请重新同步。${view ? "" : reload}</div>` : "";
  if (!view) { body.innerHTML = `<section class="sw-loading"><h2 class="sw-loading-title">强者世界</h2>${status || '<p role="status">正在读取本周英雄与榜单…</p>'}${state.error ? "" : reload}</section>`; return; }
  const hero = worldGirlById(view.hero), tickets = SAVE.mats.limited_ticket || 0;
  const busy = state.busy || Boolean(state.pending) || Boolean(state.error), open = view.open && now < view.closes_at;
  const next = new Intl.DateTimeFormat("zh-CN", {timeZone:"Asia/Shanghai", month:"numeric", day:"numeric"}).format(view.next_open);
  const rank = view.settled ? view.me.final_rank : view.board.find(entry => entry.self)?.rank;
  const maxPoints = view.chests.at(-1)?.points || 1;
  // Chests are spaced evenly, so interpolate between the surrounding thresholds.
  const nextChest = view.chests.findIndex(chest => chest.points > view.me.points);
  const progress = nextChest < 0 ? 100 : nextChest === 0 ? 0 : 100 * (nextChest - 1 + (view.me.points - view.chests[nextChest-1].points) / (view.chests[nextChest].points - view.chests[nextChest-1].points)) / Math.max(1,view.chests.length-1);
  body.innerHTML = `<section class="sw-frame" aria-label="强者世界"${state.panel ? " inert" : ""}>
    <header class="sw-header"><h2 class="sw-title">强者世界</h2><span class="sw-season">${esc(view.week)} 周 · ${open ? "限时召唤" : "本期已结束"}</span><span class="sw-wallet"><i class="ui-art" data-art="tickets" aria-hidden="true"></i>限定券 <b>×${tickets}</b></span><button type="button" class="sw-close sw-exit" data-world-action="exit" aria-label="返回常驻召唤">×</button></header>
    ${status}
    <div class="sw-main"><section class="sw-showcase" aria-label="本周限定英雄">
      <button type="button" id="sw-rules" class="sw-icon-button sw-rules-button" data-world-action="rules"><img src="assets/gen/ui-guide.webp" alt=""><span>规则</span></button>
      <div class="sw-hero-caption"><span class="book-rarity">限定 ${esc(hero.rarity)}</span><h2>${esc(hero.name)}</h2></div>
      <img class="sw-hero-art" src="${esc(hero.battleImg || hero.img)}" alt="${esc(hero.name)}立绘" fetchpriority="high">
      <button type="button" class="sw-icon-button sw-handbook" data-world-action="card"><img src="assets/gen/ui-codex.webp" alt=""><span>图鉴</span></button>
      <div class="sw-summon-controls"><div class="sw-summon-tip">每次仅得 1 枚限定碎片或 1 张普通整卡</div><div class="sw-draw-buttons">${[1,10].map(amount => `<button type="button" id="sw-pull-${amount}" class="sw-draw-button sw-draw-${amount}" data-world-action="world_pull" data-week="${esc(view.week)}" data-count="${amount}"${busy || !open || tickets < amount ? " disabled" : ""}><b>抽取${amount}次</b><span>消耗 <strong>${amount}</strong> 张限定券</span></button>`).join("")}</div><div class="sw-pull-note">${open ? `每抽积 1 分 · ${view.shard_percent}% 获得限定碎片` : `周末休息 · 下期 ${next} 周一 00:00 开放`}</div></div>
    </section>
    <section class="sw-board" aria-label="强者榜"><div class="sw-deadline"><span>${open ? "召唤倒计时" : "下期开放倒计时"}</span><strong data-world-countdown="${open ? view.closes_at : view.next_open}">${worldRemaining(open ? view.closes_at : view.next_open,now)}</strong><button type="button" id="sw-prizes" class="sw-icon-button sw-gift" data-world-action="prizes" aria-label="奖励一览"><img src="assets/gen/ui-gift.webp" alt=""><span>奖励总览</span></button></div>
      <div class="sw-tabs" role="tablist" aria-label="榜单与奖励"><button type="button" id="sw-tab-rank" role="tab" aria-controls="sw-rank-panel" aria-selected="${state.tab === "rank"}" tabindex="${state.tab === "rank" ? 0 : -1}" data-world-action="tab-rank">积分排行</button><button type="button" id="sw-tab-awards" role="tab" aria-controls="sw-awards-panel" aria-selected="${state.tab === "awards"}" tabindex="${state.tab === "awards" ? 0 : -1}" data-world-action="tab-awards">排名奖励</button></div>
      <div class="sw-board-caption"><span>全服前 20 · ${view.settled ? "已结算" : "实时积分榜"}</span>${reload}</div>
      <div class="sw-board-scroll"><div id="sw-rank-panel" role="tabpanel" aria-labelledby="sw-tab-rank"${state.tab !== "rank" ? " hidden" : ""}>${worldBoardMarkup(view.board)}</div><div id="sw-awards-panel" role="tabpanel" aria-labelledby="sw-tab-awards"${state.tab !== "awards" ? " hidden" : ""}>${worldTierMarkup(view,hero)}</div></div>
      <div class="sw-my-rank"><span>我的排名：<b>${rank > 0 ? `第 ${rank} 名` : "未上榜"}</b></span><span>我的本期积分：<b>${view.me.points}</b></span></div>${worldRankClaim(view.me,busy)}<div class="sw-board-note">${view.settled ? "本期已结算 · 保留原排名领奖资格" : `达到 ${worldRankMinimum(view)} 分才有上榜资格 · 同分先达到者优先 · 结算前 20 名领奖`}</div>
    </section></div>
    <footer class="sw-milestones"><div class="sw-milestone-heading"><strong>积分奖励</strong><span>累计召唤，领取限定碎片</span><button type="button" id="sw-history" class="sw-history" data-world-action="history">往期领奖${view.unclaimed?.length ? '<i aria-label="有待领取奖励"></i>' : ""} ›</button></div><div class="sw-chest-track"><div class="sw-progress" role="progressbar" aria-label="本期积分奖励进度" aria-valuemin="0" aria-valuemax="${maxPoints}" aria-valuenow="${Math.min(view.me.points,maxPoints)}"><i style="width:${progress}%"></i></div><div class="sw-chests">${worldChestMarkup(view.me,view.chests,busy)}</div></div></footer>
    <div class="sw-receipt" aria-live="polite" aria-atomic="true">${state.busy ? "正在确认，请稍候…" : (state.drops || []).map(drop => esc(drop)).join(" · ")}</div>
  </section>${worldPanelMarkup(state,view,hero,busy)}`;
  if (focusId) document.getElementById(focusId)?.focus({preventScroll:true});
  body.querySelector(".sw-board-scroll").scrollTop = listScroll;
  if (state.panel) {
    body.querySelector(".sw-dialog-scroll").scrollTop = panelScroll;
    if (!body.querySelector(".sw-dialog").contains(document.activeElement)) document.getElementById("sw-panel-close")?.focus({preventScroll:true});
  }
}

function worldPoolKeydown(event) {
  const state = currentWorldPool();
  if (!worldPoolVisible()) return;
  if (state.panel && event.key === "Escape") { event.preventDefault(); closeWorldPanel(); return; }
  if (state.panel && event.key === "Tab") {
    const nodes = [...event.currentTarget.querySelectorAll('.sw-dialog button:not(:disabled),.sw-dialog summary')];
    const first = nodes[0], last = nodes.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
  if (event.target.matches('[role="tab"]') && ["ArrowLeft","ArrowRight","Home","End"].includes(event.key)) {
    event.preventDefault();
    state.tab = event.key === "Home" ? "rank" : event.key === "End" ? "awards" : state.tab === "rank" ? "awards" : "rank";
    paintWorldIfVisible(state);
    document.getElementById(`sw-tab-${state.tab}`)?.focus();
  }
}

function closeWorldPanel() {
  const state = currentWorldPool(), source = state.panel;
  state.panel = "";
  paintWorldIfVisible(state);
  document.getElementById(`sw-${source}`)?.focus({preventScroll:true});
}

// Only the displayed clock advances locally; balances, rewards and ranks come from the server.
setInterval(() => {
  if (!worldPoolVisible()) return;
  const state = currentWorldPool(), now = Store.serverNow();
  document.querySelectorAll("[data-world-countdown]").forEach(node => { node.textContent = worldRemaining(Number(node.dataset.worldCountdown),now); });
  if (state.view?.open && now >= state.view.closes_at) {
    document.querySelectorAll('[data-world-action="world_pull"]').forEach(button => { button.disabled = true; });
    if (!state.pending && !state.busy && !state.error) refreshWorldPool();
  }
}, 1000);

async function showWorldPull(state, receipt) {
  state.drops = receipt.drops || [];
  state.readAt = 0;
  if (!worldPoolVisible() || typeof playCardSummonAnimation !== "function") return;
  await playCardSummonAnimation();
  const cards = (receipt.results || []).map(r => ({g:GIRLS_BY_ID.get(r.girl_id), dup:r.dup, shards:r.shards}));
  await revealSummonSSRs(cards, () => state === currentWorldPool() && worldPoolVisible());
}

async function worldPoolClick(event) {
  const button = event.target.closest?.("button[data-world-action]");
  if (!button || button.disabled || !worldPoolVisible()) return;
  const action = button.dataset.worldAction, state = currentWorldPool(), view = state.view;
  if (action === "exit") return selectDrawPool("heroes");
  if (action === "close-panel") return closeWorldPanel();
  if (action === "refresh") return refreshWorldPool();
  if (!view) return;
  if (action === "tab-rank" || action === "tab-awards") {
    state.tab = action === "tab-rank" ? "rank" : "awards";
    paintWorldIfVisible(state);
    return;
  }
  if (["rules","prizes","history"].includes(action)) {
    state.panel = action;
    paintWorldIfVisible(state);
    document.getElementById("sw-panel-close")?.focus({preventScroll:true});
    return;
  }
  if (state.busy || state.pending || state.error) return;
  if (action === "card") return typeof openCodex === "function" ? openCodex(view.hero) : openGirl(view.hero);
  if (!["world_pull","world_chest","world_rank"].includes(action)) return;
  if (action === "world_pull" && (!view.open || Store.serverNow() >= view.closes_at)) return refreshWorldPool();
  state.busy = true;
  paintWorldIfVisible(state);
  try {
    const fields = {item_id: button.dataset.week};
    if (button.dataset.count !== undefined) fields.count = Number(button.dataset.count);
    const receipt = await Store.mutate(action, fields);
    if (!receipt || state !== currentWorldPool() || !Store.ready()) return;
    if (action === "world_pull") await showWorldPull(state, receipt);
    else state.drops = receipt.drops || [];
    if (state === currentWorldPool() && Store.ready()) renderTopbar();
  } finally {
    state.busy = false;
    state.readAt = 0;
    if (state === currentWorldPool() && worldPoolVisible()) await refreshWorldPool();
  }
}

async function recycleWorldCopy(id) {
  if (!requireGame() || !(SAVE.girls[id]?.copies > 0)) return;
  const state = currentWorldPool(), receipt = await Store.mutate("card_recycle_copy", {girl_id:id});
  if (receipt && state === currentWorldPool() && Store.ready()) { openGirl(id); toast((receipt.drops || []).join(" · ")); }
}
