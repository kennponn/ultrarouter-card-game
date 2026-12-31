function checkinToday() {
  const now = Store.serverNow?.();
  return Number.isFinite(now) ? new Date(now + 8 * 3600000).toISOString().slice(0, 10) : SAVE?.daily?.date;
}

function renderCheckinBadge() {
  const badge = document.querySelector('[data-checkin-badge]');
  if (!badge) return;
  const day = checkinToday();
  badge.hidden = !day || !Store.ready() || Boolean(SAVE?.checkins?.[day]);
  const panel = document.querySelector('#modal-mask:not(.hidden) #checkin-calendar');
  if (panel && Store.ready() && panel.dataset.epoch === String(Store.sessionEpoch) && !panel.busy &&
      (panel.dataset.day !== day || panel.dataset.savedDay !== SAVE.daily.date || panel.dataset.claimed !== String(Boolean(SAVE.checkins?.[day])))) {
    renderCheckinCalendar(panel);
  }
}

function goldRebateBanner(active) {
  const spent = SAVE?.daily?.gold_spent || 0;
  const status = active ? `今日消耗 ${spent.toLocaleString('zh-CN')} · 已返还 ${Math.floor(spent / 2).toLocaleString('zh-CN')} 金币` : '每周三 00:00 至 24:00 开放';
  return `<section class="rebate-banner${active ? ' is-active' : ''}" aria-label="消耗有礼">
    <img src="assets/ui/items/gold.webp" alt="" width="38" height="38">
    <div><strong>消耗有礼</strong><span>周三累计消耗的金币自动返还 50%</span><small>${status}</small></div>
  </section>`;
}

function openCheckinCalendar() {
  if (!requireGame() || battleRunning) return;
  showModal(`<h3 data-marina="calendar">每日签到</h3><section id="checkin-calendar" data-epoch="${Store.sessionEpoch}"></section>`);
  const panel = document.getElementById('checkin-calendar');
  panel.onclick = event => {
    const control = event.target.closest('[data-checkin-day], [data-checkin-claim], [data-checkin-sync]');
    if (!control || control.disabled || panel.busy) return;
    const key = control.dataset.checkinDay || control.dataset.checkinClaim;
    if (!key) return submitCheckin(panel);
    if (SAVE.checkins?.[key]) return showCheckinReward(panel, key);
    if (key === checkinToday()) return submitCheckin(panel, key);
    renderCheckinCalendar(panel);
  };
  renderCheckinCalendar(panel);
  if (SAVE.daily.date !== checkinToday()) return submitCheckin(panel);
}

function showCheckinReward(panel, key) {
  const detail = panel.querySelector('[data-checkin-detail]');
  const reward = SAVE.checkins?.[key];
  if (!reward || !detail) return;
  panel.querySelectorAll('[data-state="claimed"]').forEach(cell => {
    cell.setAttribute('aria-pressed', String(cell.dataset.checkinDay === key));
  });
  detail.innerHTML = `<b>${key === panel.dataset.day ? '今日' : Number(key.slice(-2)) + ' 日'}已领</b>${itemRewards(reward)}`;
  panel.parentElement.scrollTop = 0;
}

function renderCheckinCalendar(panel) {
  const day = checkinToday();
  panel.dataset.day = day;
  panel.dataset.savedDay = SAVE.daily.date;
  const received = SAVE.checkins?.[day];
  panel.dataset.claimed = String(Boolean(received));
  if (!day || day !== SAVE.daily.date) {
    panel.innerHTML = '<p role="status">新一天的宝箱待同步</p><button type="button" class="harbor-link" data-checkin-sync>同步日历</button>';
    return;
  }
  const [year, month] = day.split('-').map(Number);
  const start = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let signed = 0;
  const cells = Array.from({length:count}, (_, index) => {
    const key = `${day.slice(0, 8)}${String(index + 1).padStart(2, '0')}`;
    const claimed = Boolean(SAVE.checkins?.[key]), today = key === day;
    if (claimed) signed++;
    const state = claimed ? 'claimed' : today ? 'ready' : key < day ? 'missed' : 'locked';
    const status = {claimed:'已签到', ready:'点击签到', missed:'已错过', locked:'未开放'}[state];
    return `<button type="button" data-checkin-day="${key}" data-state="${state}" aria-label="${month}月${index + 1}日，${status}" title="${status}"
      ${index === 0 ? `style="grid-column-start:${start + 1}"` : ''} ${today ? 'aria-current="date"' : ''} ${today || claimed ? '' : 'disabled'}>
      <span>${today ? '今天' : index + 1}</span>${state === 'missed' ? '' : rewardChestArt({tier:today ? 3 : 2, state})}${claimed ? '<i aria-hidden="true">✓</i>' : ''}
    </button>`;
  }).join('');
  const bonus = SAVE.daily.checkin_bonus || 0;
  const gold = received?.gold ?? (1000 + bonus);
  const streak = received ? (SAVE.checkin_streak || 1) : (SAVE.checkin_streak || 0) + 1;
  const boxes = received ? received.gem_choice_chest_stellar : SAVE.mailbox?.redeemed?.['limited:star_pass_unique'] ? 5 + Math.ceil(bonus / 200) : 0;
  panel.innerHTML = `<div class="checkin-hero">
      <div class="checkin-gold">
        <span class="checkin-streak">${received ? '已连签' : '连签第'} ${streak} 天 · ${bonus ? `含加赠 ${bonus.toLocaleString('zh-CN')} 金币` : '断签重计'}</span>
        <img src="assets/ui/items/gold.webp" alt="" width="56" height="56"><strong>${gold.toLocaleString('zh-CN')}</strong> 金币
      </div>
      <button type="button" data-checkin-claim="${day}" ${received ? 'disabled' : ''}>${received ? '今日已签' : '立即签到'}</button>
    </div>
    ${boxes ? `<div class="checkin-pass">星海专属 · 星辉宝石、太初芯片、天启奇物自选箱各 <b>${boxes}</b> 个（连签 +${boxes - 5}）${!received || received.breakthrough_pack_90 ? '<br>每日固定 · 90级专属突破礼包 ×1 · 星锻矿 ×100' : ''}</div>` : ''}
    <div class="checkin-detail" role="status" data-checkin-detail>
      <span>随机加赠培养材料、召唤券或装备强化礼包</span><b>随机奖励有 10% 概率暴击翻倍</b>
    </div>
    <header><strong>${year} 年 ${month} 月</strong><span>本月已签 <b>${signed}</b> 天</span></header>
    <div class="checkin-grid" role="group" aria-label="签到宝箱">${[...'一二三四五六日'].map(label => `<b>${label}</b>`).join('')}${cells}</div>
    ${goldRebateBanner(SAVE.festival?.day === 2)}
    <footer><span>北京时间每日 00:00 刷新</span><button type="button" class="harbor-link" data-checkin-sync>同步日历</button></footer>`;
  showCheckinReward(panel, day);
}

async function submitCheckin(panel, day) {
  const current = () => panel.isConnected && panel.dataset.epoch === String(Store.sessionEpoch) && Store.ready();
  if (!current() || panel.busy || Store.mutationBusy) return;
  if (day && (day !== checkinToday() || day !== SAVE.daily.date || SAVE.checkins?.[day])) {
    renderCheckinCalendar(panel);
    return;
  }
  panel.busy = true;
  panel.setAttribute('aria-busy', 'true');
  const claim = panel.querySelector('[data-checkin-claim]');
  if (day && claim) claim.textContent = '领取中…';
  panel.querySelectorAll('button').forEach(button => { button.disabled = true; });
  try {
    if (day) {
      const receipt = await Store.mutate('checkin_claim', {item_id:day});
      if (receipt || !current() || Store.pendingAction) return;
    }
    await Store.refresh({ force: true });
  } finally {
    panel.busy = false;
    panel.removeAttribute('aria-busy');
    if (current()) {
      renderCheckinCalendar(panel);
      renderTopbar();
    }
  }
}
