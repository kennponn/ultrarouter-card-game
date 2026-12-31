/* Ranked arena is an independent server-owned ladder; no E stake or local save. */
let ladderData = null;
let ladderSampledAt = 0;
let lastLadderFetchAt = 0;
let lastLadderEpoch = -1;
let lastLadderMailSig = "";
const LADDER_CACHE_TTL_MS = 15000;
let ladderRecordFilter = "all";
let ladderQuote = null;
let ladderActionPending = false;
let ladderRead = null;

function invalidateLadderCache() {
  ladderRead = null;
  arenaQueueVersion++;
  lastLadderFetchAt = 0;
  lastLadderEpoch = -1;
}

function ladderMailSignature(data) {
  return JSON.stringify((data?.mail || [])
    .filter(item => item.delivered_at && !item.claimed)
    .map(item => [item.day, item.kind, item.delivered_at]));
}

const ladderNow = () => ladderData ? ladderData.server_now + performance.now() - ladderSampledAt : Store.serverNow();
const ladderTime = value => new Date(value).toLocaleString("zh-CN", {timeZone:"Asia/Shanghai", hour12:false});
const ladderMaterials = materials => `<div class="ladder-materials">${["mat_r", "mat_sr", "mat_ssr"].map(key => `<span><i aria-hidden="true">◆</i>${esc(MATS[key]?.name || key)} <b>×${Number(materials?.[key]) || 0}</b></span>`).join("")}</div>`;
const ladderToken = amount => `<span class="ladder-token"><img src="assets/ui/items/token.webp" alt="">代币 <b>×${Number(amount) || 0}</b></span>`;
const ladderReward = reward => `<div class="ladder-reward-content">${ladderToken(reward?.token)}${reward?.arena_coin ? `<span><img src="assets/ui/items/arena_coin.webp" alt="">竞技场币 <b>×${Number(reward.arena_coin)}</b></span>` : ""}${reward?.limited_ticket ? `<span>限定券 <b>×${Number(reward.limited_ticket)}</b></span>` : ""}${reward?.stamina_pack_120 ? `<span> 120体力礼包 <b>×${Number(reward.stamina_pack_120)}</b></span>` : ""}${ladderMaterials(reward?.materials)}</div>`;
const ladderGuild = entry => `<span class="ladder-guild ${entry.guild_name ? "has-guild" : ""}">${entry.id < 0 ? "竞技场守卫" : entry.guild_name ? esc(entry.guild_name) : "未加入公会"}</span>`;
const ladderBestRank = () => ladderData?.best_rank || ladderData?.me?.best_rank || 0;

function ladderChallengeState() {
  const free = Math.max(0, Number(ladderData?.remaining) || 0);
  const tickets = Math.max(0, Number(SAVE?.mats?.arena_challenge_ticket) || 0);
  const cooldown = Math.max(0, Math.ceil(((ladderData?.me?.cooldown_until || 0) - ladderNow()) / 1000));
  const available = free > 0 || tickets > 0;
  return {
    free, tickets, cooldown, available,
    disabled: ladderActionPending || !ladderData?.me || !available || cooldown > 0 || !arenaSquadIds().length,
    label: cooldown ? `冷却 ${cooldown} 秒` : free > 0 ? "免费挑战" : tickets > 0 ? "挑战 · 1 张券" : "挑战券不足",
    submit: free > 0 ? "进入战斗 · 免费" : tickets > 0 ? "进入战斗 · 1 张挑战券" : "挑战券不足",
    note: free > 0 ? "本次消耗 1 次免费机会，挑战券会保留。" : tickets > 0 ? "今日免费次数已用完，本次消耗 1 张挑战券。" : "今日免费次数已用完，可到竞技场商店兑换挑战券。",
  };
}
function updateLadderChallengeControls() {
  const state = ladderChallengeState();
  document.querySelectorAll("[data-ladder-ticket-count]").forEach(node => node.textContent = state.tickets);
  document.querySelectorAll("[data-ladder-attempt-note]").forEach(node => node.textContent = state.note);
  document.querySelectorAll("[data-ladder-ticket-shop]").forEach(node => node.hidden = state.available);
  document.querySelectorAll("[data-ladder-challenge]").forEach(button => {
    button.disabled = state.disabled;
    const label = button.querySelector("[data-ladder-challenge-label]");
    if (label && label.textContent !== state.label) label.textContent = state.label;
  });
  document.querySelectorAll("[data-ladder-submit]").forEach(button => {
    button.disabled = state.disabled || !ladderQuote || ladderQuote.epoch !== Store.sessionEpoch;
    const label = button.querySelector("span");
    if (label) label.textContent = state.submit;
  });
}
function openLadderTicketShop() {
  if (!requireGame()) return;
  closeModal(true);
  openGameMarket("arena");
}

async function renderLadder(force = false) {
  const epoch = Store.sessionEpoch, version = ++arenaQueueVersion;
  const tab = arenaTab;
  const current = () => Store.ready() && epoch === Store.sessionEpoch && version === arenaQueueVersion && document.body.dataset.page === "page-arena" && arenaTab === tab;
  if (lastLadderEpoch !== epoch) {
    lastLadderFetchAt = 0;
    lastLadderMailSig = "";
  }
  const dayChanged = typeof Store.isDayChanged === "function" && Store.isDayChanged();
  if (!force && ladderData && lastLadderEpoch === epoch && !dayChanged && Date.now() - lastLadderFetchAt < LADDER_CACHE_TTL_MS) {
    paintLadderSummary(); renderTopbar(); paintLadder();
    tickLadderClock();
    return true;
  }
  document.getElementById("arena-body").innerHTML = '<p class="social-empty" role="status">正在读取竞技排名与结算奖励…</p>';
  try {
    if (force || !ladderRead || ladderRead.epoch !== epoch) {
      const read = { epoch, promise: Store.api(SITE.ep.ladder, "GET") };
      ladderRead = read;
      const release = () => { if (ladderRead === read) ladderRead = null; };
      read.promise.then(release, release);
    }
    const data = await ladderRead.promise;
    if (!current()) return;
    const mailSig = ladderMailSignature(data);
    const hasUndeliveredSync = mailSig !== "[]" && mailSig !== lastLadderMailSig;
    if (mailSig === "[]") {
      lastLadderMailSig = "";
    }
    ladderData = data;
    ladderSampledAt = performance.now();
    lastLadderFetchAt = Date.now();
    lastLadderEpoch = epoch;
    paintLadderSummary(); renderTopbar(); paintLadder();
    tickLadderClock();
    // The ladder response is authoritative for ranks. Inbox delivery can
    // finish after the list is usable, without blocking the first paint.
    if (hasUndeliveredSync) {
      let profile;
      try { profile = await Store.refresh(); } catch (_) { profile = null; }
      if (epoch !== Store.sessionEpoch || !Store.ready() || lastLadderEpoch !== epoch || ladderData !== data) return;
      if (profile) lastLadderMailSig = mailSig;
      else lastLadderFetchAt = 0;
      // A cached tab switch keeps the same data while the mailbox is in flight.
      if (document.body.dataset.page !== "page-arena" || !arenaTab.startsWith("ladder") || ladderRead) return;
      if (!profile) {
        toast("排名已更新，邮箱暂未同步，请稍后刷新。");
      } else {
        paintLadderSummary();
        updateLadderChallengeControls();
        renderTopbar();
      }
    }
    return true;
  } catch (e) {
    if (!current()) return;
    document.getElementById("arena-body").innerHTML = `<div class="social-empty"><p>${esc(e.message)}</p><button class="gbtn" onclick="renderArena(true)"><span>重新读取竞技场</span></button></div>`;
  }
}

function ladderGirlById(id) {
  if (!id) return undefined;
  if (typeof GIRLS_BY_ID !== 'undefined') return GIRLS_BY_ID.get(id);
  if (typeof GIRLS !== 'undefined' && Array.isArray(GIRLS)) {
    if (ladderGirlById.src !== GIRLS) {
      ladderGirlById.src = GIRLS;
      ladderGirlById.map = new Map(GIRLS.map(girl => [girl.id, girl]));
    }
    return ladderGirlById.map.get(id);
  }
  return undefined;
}

function paintLadderSummary() {
  const me = ladderData?.me, best = ladderBestRank();
  const leader = ladderGirlById(arenaSquadIds()[0]);
  document.getElementById('arena-summary').innerHTML = `
    <button class="duel-avatar" title="${esc(SITE_ACCOUNT?.name || '星霜旅人')} · 调整出战编队" onclick="openArenaFormation()">${leader ? `<img src="${leader.img}" alt="${esc(leader.name)}">` : '＋'}</button>
    <div>当前排名<b>${me ? `#${me.rank}` : ladderData ? '未报名' : '—'}</b></div>
    <div>历史最高<b>${best ? `#${best}` : '—'}</b></div>
    <div>战力<b><i class="duel-icon swords"></i>${(arenaSquadPower()).toLocaleString()}</b></div>`;
}

function paintLadder() {
  if (!ladderData || !Store.ready()) return;
  if (arenaTab === 'ladder-board') return paintLadderBoard();
  if (arenaTab === 'ladder-rewards') return paintLadderRewards();
  if (arenaTab === 'ladder-records') return paintLadderRecords();
  const {me, remaining, limit, opponents} = ladderData;
  const attempt = ladderChallengeState();
  const head = `<div class="duel-paper duel-bar">
    <span><i class="duel-icon star"></i>今日免费 <b>${remaining} / ${limit}</b></span>
    <span>◷ 下次结算倒计时 <b data-ladder-time>—</b></span>
    ${remaining ? '' : `<button class="duel-pill" onclick="openLadderTicketShop()">挑战券 <b data-ladder-ticket-count>${attempt.tickets}</b> ＋</button>`}
    <button class="duel-pill" onclick="renderArena(true)">⟳　${me ? '换一批' : '刷新'}</button></div>`;
  document.getElementById('arena-body').innerHTML = head + (!me ? `
    <section class="duel-paper ladder-welcome"><i class="duel-icon defend"></i><h3>加入星霜竞技场</h3>
      <p>报名后从榜尾开始挑战，当前编队将保存为防守阵容。</p>
      <p>每日 ${limit} 次免费挑战，05:00 重置。每天 21:00 按排名发放奖励。</p>
      <button class="duel-btn amber" onclick="${arenaSquadIds().length ? "ladderAction('ladder_join')" : 'openArenaFormation()'}">${arenaSquadIds().length ? '免费报名' : '配置出战编队'}</button>
    </section>` : `
    <div class="duel-carousel"><div class="duel-cards" tabindex="0" role="group" aria-label="可挑战对手，可左右滑动">${opponents.map(entry => arenaPlayerCard(entry, entry.rank, true, true)).join('') || '<p class="social-empty">暂无可挑战对手，稍后刷新看看。</p>'}</div>
      ${opponents.length > 1 ? '<button class="duel-step prev" aria-label="上一位对手" onclick="moveArenaCards(-1)">‹</button><button class="duel-step next" aria-label="下一位对手" onclick="moveArenaCards(1)">›</button>' : ''}</div>
    <div class="duel-paper duel-defense">
      <div><strong>我的防守阵容 · 战力 ${me.power.toLocaleString()}</strong><div class="duel-squad levels">${arenaSquadHTML(me.squad)}</div></div>
      <button class="duel-text" onclick="confirmLadderLeave()">退出天梯</button>
      <button class="duel-btn" onclick="confirmLadderDefense()">⟳ 更新防守</button>
    </div>`);
  const rail = document.querySelector('#arena-body .duel-carousel .duel-cards');
  if (rail && opponents.length > 1) {
    bindStageRail(rail);
    const sync = () => {
      rail.parentElement.querySelector('.prev').hidden = rail.scrollLeft <= rail.firstElementChild.offsetLeft + 1;
      rail.parentElement.querySelector('.next').hidden = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 1;
    };
    rail.onscroll = sync;
    if (typeof ResizeObserver === 'function') new ResizeObserver(sync).observe(rail);
    sync();
  }
}
function moveArenaCards(direction) {
  const rail = document.querySelector('.duel-carousel .duel-cards');
  const step = rail.children[1].offsetLeft - rail.children[0].offsetLeft;
  rail.scrollBy({left:direction * step, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
}

function arenaPreviewAction(entry, ranked) {
  if (ranked) return `previewLadderOpponent(${Number(entry.id)})`;
  return entry.user_id === Store.authUserId ? 'openArenaFormation()' : `previewOpponent(${entry.user_id})`;
}
function arenaPlayerCard(entry, rank, ranked, challenge = false) {
  const girl = ladderGirlById(entry.squad?.[0]?.id);
  const state = challenge && ladderChallengeState();
  const name = esc(entry.name);
  return `<article class="duel-paper duel-card ${challenge ? 'ladder-opponent' : ''}">
    <span class="duel-medal ${rank > 999 ? 'wider' : rank > 99 ? 'wide' : ''}" data-place="${rank}">#${rank}</span><h4 title="${name}">${name}</h4>
    <button class="duel-portrait" onclick="${arenaPreviewAction(entry,ranked)}" aria-label="查看${name}的阵容">
      ${girl ? `<img src="${girl.battleImg || girl.img}" alt="${esc(girl.name)}">` : ''}
      ${ranked ? ladderGuild(entry) : ''}
    </button>
    <span class="duel-power"><i class="duel-icon swords"></i>${challenge ? '战力' : ranked ? '防守战力' : '战力'} <b>${entry.power.toLocaleString()}</b></span>
    <div class="duel-squad">${arenaSquadHTML(entry.squad)}</div>
    ${challenge ? `<button class="duel-btn amber" data-ladder-challenge ${state.disabled ? 'disabled' : ''} onclick="previewLadderOpponent(${Number(entry.id)},true)"><i class="duel-icon swords"></i><span data-ladder-challenge-label>${state.label}</span></button>` : ''}
  </article>`;
}
function arenaTabs(choices) {
  return choices.map(([tab,label]) => `<button class="duel-pill" data-arena-tab="${tab}" aria-pressed="${tab === arenaTab}" onclick="pickArenaTab('${tab}')">${label}</button>`).join('');
}
function paintArenaBoard(board, ranked) {
  const rank = ranked ? ladderData.me?.rank || '未报名' : socialData?.power_rank || '未上榜';
  const rows = board.map((entry,i) => {
    const self = (ranked ? entry.id : entry.user_id) === Store.authUserId;
    return `<article class="arena-row ${self ? 'is-self' : ''}" ${self ? 'tabindex="-1" aria-label="我的排名"' : ''}>
      <b>${ranked ? entry.rank : i+1}</b>
      <div class="arena-player"><strong>${esc(entry.name)}${self ? ' · 我' : ''}</strong>${ranked ? ladderGuild(entry) : ''}<span>战力 ${entry.power.toLocaleString()}</span></div>
      <div class="duel-squad">${arenaSquadHTML(entry.squad)}</div>
      <button class="duel-btn" onclick="${arenaPreviewAction(entry,ranked)}">${self && !ranked ? '调整编队' : '查看阵容'}</button></article>`;
  });
  document.getElementById('arena-body').innerHTML = `
    <nav class="duel-tabs">${arenaTabs([['ladder-board','⚔ 天梯排行'],['power','▥ 战力风云榜']])}</nav>
    <div class="duel-cards">${board.slice(0,3).map((entry,i) => arenaPlayerCard(entry, ranked ? entry.rank : i+1, ranked)).join('')}</div>
    <div class="duel-paper duel-board"><div><b>我的${ranked ? '天梯' : '战力'}排名 ${rank}</b>
      <button class="duel-pill" aria-label="刷新榜单" onclick="renderArena(true)">⟳</button>
      <button class="duel-pill" onclick="locateArenaRank()">⚑ 定位我的排名</button></div>
      <div class="duel-list">${rows.join('') || '暂时没有可展示的阵容。'}</div></div>`;
}

function showDuelDialog({ kind, title, body, back = "返回", action, label, attrs = "" }) {
  showModal(`<h3>${title}</h3><section class="duel-confirm duel-prompt ${kind}">
    ${body}
    <footer><button type="button" class="duel-btn" onclick="closeModal()">${back}</button>
      ${action ? `<button type="button" class="duel-btn amber" ${attrs} onclick="${action}"><span>${label}</span></button>` : ""}</footer>
  </section>`);
}

// Callers supply both sides: a locked roster must never fall back to today's active team.
function duelComparison(opponent, player) {
  function team({name, power, squad, label = '编队战力', caption}) {
    return `<section aria-label="${esc(label)}">
      <h4 title="${esc(name)}"><span>${esc(name)}</span></h4>
      <p>${esc(caption || label)}${Number.isFinite(power) ? ` <b>${power.toLocaleString('zh-CN')}</b>` : ''}</p>
      <div class="arena-preview duel-squad levels">${arenaSquadHTML(squad) || '暂无阵容'}</div>
    </section>`;
  }
  return `<div class="duel-versus">${team(opponent)}<i aria-hidden="true"></i>${team(player)}</div>`;
}

function currentArenaTeam(label, caption) {
  return {name:SITE_ACCOUNT?.name || '星霜旅人', power:arenaSquadPower(), squad:arenaOwnSquad(), label, caption};
}

function previewDuelTeams({title, opponent, player, note, back = '返回', onBack}) {
  showDuelDialog({kind:'duel-compare duel-ranked', title:esc(title), back,
    body:duelComparison(opponent, player) + `<p>${esc(note)}</p>`});
  if (onBack) {
    const epoch = Store.sessionEpoch, page = document.body.dataset.page;
    const restore = () => { if (epoch === Store.sessionEpoch && page === document.body.dataset.page) onBack(); };
    document.querySelector('#modal-box .duel-compare footer button').onclick = () => { closeModal(); restore(); };
    document.querySelector('#modal-box .mb-close').addEventListener('click', restore);
  }
}

function arenaReportCompareButton(result) {
  return result.report?.allies?.length && result.report.waves?.[0]?.length
    ? '<button class="social-refresh" type="button" onclick="previewArenaReport()">阵容对照</button>' : '';
}

function previewArenaReport() {
  const result = lastArenaResult;
  if (!result || lastArenaEpoch !== Store.sessionEpoch || !arenaReportCompareButton(result)) return;
  const squad = units => units.map(u => ({id:u.girlId,level:u.level}));
  const allies = squad(result.report.allies), enemies = squad(result.report.waves[0]);
  const ranked = result.ladder;
  previewDuelTeams({title:'战果阵容对照',
    opponent:ranked ? {name:result.attacker_name,squad:allies,label:'进攻方'} : {name:result.name,squad:enemies,label:'对方阵容'},
    player:ranked ? {name:result.defender_name,squad:enemies,label:'防守方'} : {name:SITE_ACCOUNT?.name || '我方',squad:allies,label:'我方阵容'},
    note:`第 ${result.report.rounds} 回合结束 · 本场出战阵容`, back:'返回战果',
    onBack:()=>{ if (lastArenaEpoch===Store.sessionEpoch && lastArenaResult===result) showArenaResult(result); },
  });
}

function duelStakeTerms(stake, ready = false) {
  return `<h4 class="duel-stake">本场 ${stake} E</h4>
    <div class="duel-outcomes">
      <span>胜利 <b>+${stake} E</b></span>
      <span>${ready ? "失败" : "失败损失自己"} <b>${ready ? "−" : ""}${stake} E</b></span>
      ${ready ? "<span>平局退款</span>" : ""}
    </div>`;
}

function previewLadderOpponent(id, challenge = false) {
  if (!requireGame() || !ladderData) return;
  const entry = [...ladderData.opponents, ...ladderData.board].find(x => x.id === id);
  if (!entry) return;
  ladderQuote = {id, rank:entry.rank, epoch:Store.sessionEpoch};
  const attempt = ladderChallengeState();
  showDuelDialog({
    kind: `duel-compare duel-ranked${challenge ? " duel-challenge" : ""}`,
    title: `${challenge ? "确认排名挑战" : "竞技场防守阵容"}${ladderGuild(entry)}`,
    body: `${duelComparison({...entry, name:`#${entry.rank} · ${entry.name}`, label:'对方防守'}, currentArenaTeam('当前进攻'))}
      <p>获胜且对手排名更高时交换名次。不消耗 E 余额，20 回合后比较全队剩余生命比例，比例较高方获胜，相同则防守方获胜。</p>
      ${challenge ? `<div class="duel-attempt"><p data-ladder-attempt-note>${attempt.note}</p>
        <p>持有挑战券 <b data-ladder-ticket-count>${attempt.tickets}</b> 张 · <span data-ladder-cooldown>${attempt.cooldown ? `冷却 ${attempt.cooldown} 秒` : "准备就绪"}</span></p>
        <p data-ladder-ticket-shop${attempt.available ? " hidden" : ""}><button type="button" onclick="openLadderTicketShop()">前往竞技场商店兑换挑战券 ›</button></p></div>` : ""}`,
    attrs: `data-ladder-submit${attempt.disabled ? " disabled" : ""}`,
    action: challenge ? "submitLadderChallenge()" : "",
    label: attempt.submit,
  });
}
async function submitLadderChallenge() {
  if (!ladderQuote || ladderQuote.epoch !== Store.sessionEpoch) return;
  if (ladderChallengeState().disabled) { updateLadderChallengeControls(); return; }
  await ladderAction("ladder_challenge", {opponent_id:ladderQuote.id, count:ladderQuote.rank});
}
function arenaConfirm(kind, title, message, action, label) {
  showModal(`<h3><i class="duel-icon ${kind}"></i>${title}</h3><section class="duel-confirm ${kind}">
    <p>${message}</p>${kind === 'defend' ? `<div class="duel-squad levels">${arenaSquadHTML(arenaOwnSquad())}</div>` : ''}
    <footer><button class="duel-btn" onclick="closeModal()">返回</button>
    <button class="duel-btn ${kind === 'defend' ? 'amber' : 'coral'}" onclick="ladderAction('${action}')">${label}</button></footer></section>`);
}
function confirmLadderDefense() {
  if (!arenaSquadIds().length) return openArenaFormation();
  arenaConfirm('defend','更新防守阵容','将当前等级、星级和装备保存为防守阵容','ladder_defense','确认保存');
}

async function ladderAction(action, fields = {}) {
  if (!requireGame() || ladderActionPending) return;
  const epoch = Store.sessionEpoch;
  ladderActionPending = true;
  document.querySelectorAll("[data-ladder-submit], [data-ladder-challenge], [data-ladder-best]").forEach(button => button.disabled = true);
  try {
    const result = await Store.mutate(action,fields);
    if (!result || epoch !== Store.sessionEpoch || !Store.ready()) return;
    invalidateLadderCache();
    closeModal(true);
    renderTopbar();
    if (result.ladder) {
      // The response is already authoritative, but the player sees the battle
      // before its result dialog. Historical replay keeps its existing entry.
      lastArenaResult = result.ladder;
      lastArenaEpoch = epoch;
      watchArenaResult();
      return;
    }
    if (action === "ladder_best_claim") {
      const tier = ladderData?.best_rewards?.find(item => `best:${item.max_rank}` === fields.item_id);
      if (tier) { tier.claimed = true; tier.can_claim = false; }
    }
    if (document.body.dataset.page === "page-arena" && arenaTab.startsWith("ladder")) await renderArena(true);
    if (epoch !== Store.sessionEpoch || !Store.ready()) return;
    if (action === "ladder_best_claim") toast((result.drops || []).join(" · ") || "历史名次奖励已直接到账");
    else if (action === "ladder_claim") toast("每日排名奖励已寄至邮箱");
    else if (action === "ladder_defense") toast("防守阵容已保存");
    else if (action === "ladder_leave") toast("已退出排名竞技");
  } finally {
    ladderActionPending = false;
    if (epoch === Store.sessionEpoch && Store.ready()) {
      updateLadderChallengeControls();
      document.querySelectorAll("[data-ladder-best]").forEach(button => {
        const tier = ladderData?.best_rewards?.find(item => item.max_rank === Number(button.dataset.ladderBest));
        button.disabled = tier?.can_claim !== true || tier.claimed || !!tier.delivered_at;
        if (tier?.claimed) button.textContent = "已领取";
      });
      tickLadderClock();
    }
  }
}

function confirmLadderLeave() {
  arenaConfirm('withdraw','退出排名竞技？','退榜后不再接受挑战，停止发放后续每日排名奖励。<br>已寄出奖励仍可领取，历史奖励与当日次数不重置。','ladder_leave','确认退榜');
}

function paintLadderBoard() { paintArenaBoard(ladderData.board, true); }
function paintLadderRewards() {
  const {me, rewards, mail, best_rewards = []} = ladderData;
  const best = ladderBestRank();
  const tiers = best_rewards.map(tier => {
    const reached = best > 0 && best <= tier.max_rank;
    const claimable = tier.can_claim === true && !tier.claimed && !tier.delivered_at;
    const state = tier.claimed ? '已领取' : claimable ? '领取代币' : '未达成';
    const action = !tier.claimed && tier.delivered_at ? '<button class="duel-pill" onclick="openHarborMail()">查看原奖励邮件</button>' :
      `<button class="duel-btn ${claimable ? 'amber' : ''}" data-ladder-best="${tier.max_rank}" ${!claimable || ladderActionPending ? 'disabled' : ''} onclick="claimLadderBest(${tier.max_rank},${Store.sessionEpoch})">${state}</button>`;
    return `<article class="ladder-best-tier ${reached ? 'is-reached' : ''}">
      <strong>${tier.max_rank === 1 ? '第1名' : `前${tier.max_rank}`}</strong>
      <span><img src="assets/ui/items/token.webp" alt="代币">×${tier.token}</span>${action}</article>`;
  });
  const daily = rewards.map((tier,i) => {
    const min = i ? rewards[i-1].max_rank+1 : 1;
    const active = me && me.rank >= min && (!tier.max_rank || me.rank <= tier.max_rank);
    return `<article class="ladder-reward-tier ${active ? 'is-current' : ''}"><b>${tier.max_rank === min ? `第 ${min} 名` : !tier.max_rank ? `${min} 名及以后` : `${min}～${tier.max_rank} 名`}${active ? ' · 当前' : ''}</b>${ladderReward(tier)}</article>`;
  });
  const deliveries = mail.map(m => `<article class="ladder-mail"><b>${esc(m.day)} · 第 ${m.rank} 名</b>${ladderReward(m)}<span class="ladder-delivery-state">${m.claimed ? '已领取' : m.delivered_at ? '已寄至邮箱' : '待寄送 · 邮箱腾出空间后寄达'}</span></article>`);
  document.getElementById('arena-body').innerHTML = `<section class="duel-paper duel-prizes">
    <header><i class="duel-icon star"></i>历史最高名次奖励 <small>历史最高 ${best ? `#${best}` : '—'}</small><button class="duel-pill" onclick="renderArena(true)">⟳　刷新</button></header>
    <div class="ladder-best-tiers">${tiers.join('') || '暂无历史奖励'}</div>
    <div class="duel-delivery"><span>每日 21:00 排名奖励自动寄至邮箱</span><button class="duel-btn amber" onclick="openHarborMail()">✉　前往邮箱</button></div>
    <div class="duel-settlement">距离下次每日结算 <b data-ladder-time>—</b></div>
    <details><summary>每日排名奖励与寄送记录</summary>${daily.join('')}<h4>每日寄送记录</h4>${deliveries.join('') || '暂无每日结算记录'}</details>
  </section>`;
}
async function claimLadderBest(maxRank, epoch) {
  if (!requireGame() || epoch !== Store.sessionEpoch || ![100, 50, 20, 10, 3, 1].includes(maxRank)) return;
  const tier = ladderData?.best_rewards?.find(item => item.max_rank === maxRank);
  if (tier?.can_claim !== true || tier.claimed || tier.delivered_at) return;
  await ladderAction("ladder_best_claim", {item_id:`best:${maxRank}`});
}
function claimLadderMail() {
  // Compatibility for an old cached button: collection now lives in one inbox.
  openHarborMail();
}
function arenaModeTabs() {
  return `<nav class="duel-tabs">${arenaTabs([['history','匹配战果'],['ladder-records','天梯战果'],['queue','余额匹配'],['rooms','自定义大厅']])}</nav>`;
}
function arenaRecords({ranked, filters, current, rows, hasRecords, summary}) {
  const choose = ranked ? 'filterLadderRecords' : 'setArenaHistoryFilter';
  const destination = ranked ? 'ladder' : 'queue';
  const action = hasRecords ? `${choose}('all')` : `pickArenaTab('${destination}')`;
  const buttons = filters.map(([key,label]) => `<button class="duel-pill" aria-pressed="${key === current}" onclick="${choose}('${key}')">${label}</button>`);
  return `${arenaModeTabs()}<section class="duel-paper duel-journal">
    <header><i class="duel-icon star"></i>${ranked ? '天梯攻防记录' : '我的战斗记录'}<button class="duel-pill" onclick="renderArena()">⟳　刷新</button></header>
    <div class="duel-filters" role="group" aria-label="战果筛选">${buttons.join('')}</div>
    ${rows.length ? `<div class="duel-list">${rows.join('')}</div>` : `<div class="duel-empty">
      <b>${hasRecords ? '暂无此类战果' : '暂无战斗记录'}</b>
      <button class="duel-btn amber" onclick="${action}"><i class="duel-icon swords"></i>${hasRecords ? '查看全部' : ranked ? '前往挑战' : '前往匹配'}</button></div>`}
    <footer>${summary || ''}　✦ 保留最近${ranked ? '20场攻防' : '10场对战'}</footer></section>`;
}
function paintLadderRecords() {
  const history = ladderData.history.filter(m => ladderRecordFilter === 'all' || (ladderRecordFilter === 'attack' ? m.attacker_id === Store.authUserId : m.defender_id === Store.authUserId));
  const rows = history.map(m => {
    const attack = m.attacker_id === Store.authUserId, win = attack ? m.attack_win : !m.attack_win;
    const before = attack ? m.attacker_before : m.defender_before, after = attack ? m.attacker_after : m.defender_after;
    const valid = /^[0-9a-f-]{36}$/i.test(m.id);
    return `<article class="ladder-record"><b>${attack ? '进攻' : '防守'}${win ? '胜利' : '失败'}</b>
      <div>${esc(m.attacker_name)} → ${esc(m.defender_name)}<small>${esc(ladderTime(m.played_at))}</small></div>
      <span>#${before} → #${after}</span><button class="duel-btn" ${valid ? '' : 'disabled'} onclick="replayLadder('${valid ? m.id : ''}')">战斗回放</button></article>`;
  });
  document.getElementById('arena-body').innerHTML = arenaRecords({ranked:true, filters:[['all','全部'],['attack','我的进攻'],['defense','我的防守']], current:ladderRecordFilter, rows, hasRecords:ladderData.history.length});
}
function filterLadderRecords(filter) { if (!["all","attack","defense"].includes(filter)) return; ladderRecordFilter=filter; paintLadderRecords(); }
async function replayLadder(id) {
  if (!requireGame()) return;
  const epoch=Store.sessionEpoch;
  try {
    const replayPath=SITE.ep.ladderReplay+"?request_id="+encodeURIComponent(id);
    const result=await (typeof Store.fetchReplay==="function"?Store.fetchReplay(replayPath):Store.api(replayPath,"GET"));
    if (epoch===Store.sessionEpoch && Store.ready() && document.body.dataset.page==="page-arena") playArenaResult(result);
  } catch(e) { if (epoch===Store.sessionEpoch && Store.ready()) toast(e.message); }
}
function showLadderResult(result) {
  showArenaReceipt(result, `排名竞技 · ${result.win?"胜利":"失败"}`,
    `<div class="social-confirm"><h4>${esc(result.name)}</h4>${arenaReportCompareButton(result)}<div class="arena-award">#${result.own_before} → #${result.own_after}<span>我的竞技排名</span></div><p>${result.report.timed_out?(result.report.rounds === 20 ? "达到 20 回合上限，已按全队剩余生命比例裁定。" : "达到回合上限，防守方获胜。"):"本场排名已结算。"} ${result.arena_coin ? `本场竞技场币 +${Number(result.arena_coin)}。` : ""}历史名次达成奖励可在奖励页领取；每日 21:00 排名奖励寄至邮箱。</p><p>统计左侧为进攻方「${esc(result.attacker_name)}」，右侧为防守方「${esc(result.defender_name)}」。</p></div>`,
    `<button class="gbtn" onclick="leaveArenaReplay()"><span>返回排名竞技</span></button>`);
}
function tickLadderClock() {
  clearTimeout(arenaPollTimer);
  if (!ladderData || !Store.ready() || !arenaTab.startsWith("ladder") || document.body.dataset.page!=="page-arena" || document.hidden) return;
  const now=ladderNow();
  if (now>=ladderData.next_settlement || now>=ladderData.next_reset) { renderArena(true); return; }
  const seconds=Math.max(0,Math.ceil((ladderData.next_settlement-now)/1000));
  document.querySelectorAll("[data-ladder-time]").forEach(el=>el.textContent=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>String(v).padStart(2,"0")).join(":"));
  const cooldown=Math.max(0,Math.ceil(((ladderData.me?.cooldown_until || 0)-now)/1000));
  document.querySelectorAll("[data-ladder-cooldown]").forEach(el=>el.textContent=cooldown?`冷却 ${cooldown} 秒`:"准备就绪");
  updateLadderChallengeControls();
  arenaPollTimer=setTimeout(tickLadderClock,1000);
}
function showLadderRules() {
  const win = Number(Store.profile?.market?.challenge_win), loss = Number(Store.profile?.market?.challenge_loss);
  const challengeReward = Number.isSafeInteger(win) && win > 0 && Number.isSafeInteger(loss) && loss > 0
    ? `主动挑战胜利获得 ${win} 竞技场币，失败获得 ${loss} 竞技场币，战斗结束后直接到账。`
    : "主动挑战胜负均可获得竞技场币，战斗结束后直接到账。";
  showModal(`<h3>排名竞技场规则</h3><div class="arena-rules"><section><h4>01 · 排名挑战</h4><p>免费报名后进入榜尾，挑战推荐对手保存的防守阵容。进攻获胜且对手名次更高时交换排名；进攻失败时排名不变。20 回合后比较全队剩余生命比例，比例较高方获胜，相同则防守方获胜。没有战力差限制，不消耗E余额。${challengeReward}</p></section><section><h4>02 · 次数与防守</h4><p>每天5次免费挑战，北京时间05:00重置，优先使用免费次数；用完后每次自动消耗1张竞技场挑战券，可在竞技场商店兑换。每次挑战后冷却10秒。被挑战不消耗次数或挑战券。进攻使用当前编队，防守使用报名或最近一次保存的阵容。</p></section><section><h4>03 · 每日奖励与历史突破</h4><p>每天21:00按当时名次将竞技场币、限定券、代币、微光结晶、元素结晶和星屑自动寄至邮箱，第一名获得 7 张限定券，另有 120 体力礼包 ×3。各档数量可在奖励页查看。首次达到前100、50、20、10、3名和第1名，还能获得各档一次性代币奖励；跨档晋位补齐所有达到档位。退榜重入、改名或删除已领邮件都不会重置奖励。</p></section><section><h4>04 · 战斗与统计</h4><p>确认挑战后直接进入战斗，结束后展示胜负与名次变化。最近20场攻防记录可查看统计，不重复消耗次数、挑战券或发奖。余额匹配和自定义房间是独立玩法，不影响排名竞技。</p></section></div><div class="modal-btns"><button class="gbtn" onclick="closeModal()"><span>知道了</span></button></div>`);
}
