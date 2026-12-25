let harborMailView = {epoch:-1, tab:"inbox", selected:"", busy:false, note:""};

function harborMailMessages() { return Array.isArray(SAVE?.mailbox?.messages) ? SAVE.mailbox.messages : []; }
function harborMailPending(message) { return !message.claimed && (message.captain_xp > 0 || Object.keys(message.resources || {}).length > 0); }
function harborMailClaimable(message) { return harborMailPending(message) && canReceiveGameResources(message.resources); }

function renderHarborMailBadge() {
  const count = Store.ready() ? harborMailMessages().filter(harborMailClaimable).length : 0;
  document.querySelectorAll("[data-harbor-mail-badge]").forEach(badge => { badge.textContent = count ? String(count) : ""; badge.hidden = !count; });
}

function openHarborMail(tab = "inbox", selected = "") {
  if (!requireGame()) return;
  closeModal();
  harborMailView = {epoch:Store.sessionEpoch, tab:tab === "redeem" ? "redeem" : "all", selected, busy:false, note:""};
  nav("page-mail");
}

function harborMailGirlById(id) {
  if (!id) return undefined;
  if (typeof GIRLS_BY_ID !== "undefined") return GIRLS_BY_ID.get(id);
  if (typeof GIRLS !== "undefined" && Array.isArray(GIRLS)) {
    if (harborMailGirlById.src !== GIRLS) {
      harborMailGirlById.src = GIRLS;
      harborMailGirlById.map = new Map(GIRLS.map(girl => [girl.id, girl]));
    }
    return harborMailGirlById.map.get(id);
  }
  return undefined;
}

function harborMailName(id) {
  const known = {gold:"金币",stamina:"体力",token:"代币",multi:"双倍卡",permits:"招募券",marks:"契约印"};
  if (id.startsWith("shard:")) return (harborMailGirlById(id.slice(6))?.name || "伙伴")+"碎片";
  return known[id] || Store.profile?.items?.items?.[id]?.name || MATS[id]?.name || id;
}

function harborMailAttachments(message) {
  if (typeof itemRewards === "function") { const html=itemRewards({...message.resources,...(message.captain_xp ? {captain_xp:message.captain_xp} : {})}); return html ? `<ul class="mail-attachments" aria-label="邮件附件"><li>${html}</li></ul>` : '<p class="mail-empty">此邮件没有附件</p>'; }
  const rewards = Object.entries(message.resources || {}).map(([id, amount]) => {
    const icon = typeof atelierIcon === "function" && typeof atelierItem === "function" && atelierItem(id) ? atelierIcon(id) : '<span class="mail-gift-symbol" aria-hidden="true">✦</span>';
    return `<li>${icon}<span>${esc(harborMailName(id))}<b>×${amount.toLocaleString("zh-CN")}</b></span></li>`;
  });
  if (message.captain_xp) rewards.push(`<li><span class="mail-gift-symbol" aria-hidden="true">★</span><span>船长经验<b>+${message.captain_xp}</b></span></li>`);
  return rewards.length ? `<ul class="mail-attachments" aria-label="邮件附件">${rewards.join("")}</ul>` : '<p class="mail-empty">此邮件没有附件</p>';
}

function harborMailDate(timestamp) {
  return new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(timestamp));
}

async function harborMailAction(action, fields = {}) {
  const view = harborMailView;
  if (!Store.ready() || view.busy || view.epoch !== Store.sessionEpoch) return;
  view.busy = true; view.note = ""; renderHarborMail();
  try {
    const result = action === "sync" ? await Store.refresh() : await Store.mutate(action,fields);
    if (result && Store.ready() && Store.sessionEpoch === view.epoch && harborMailView === view) {
      view.note = action === "sync" ? "邮箱已同步" : action === "mail_read" ? "" : (result.drops || []).join(" · ") || "邮件已整理";
      if (action === "redeem_code") { view.selected = ""; }
    }
  } finally {
    view.busy = false;
    if (Store.ready() && Store.sessionEpoch === view.epoch && harborMailView === view) {
      renderHarborMailBadge(); renderTopbar();
      if (document.body.dataset.page === "page-mail") renderHarborMail();
    }
  }
}

function harborMailHead(view, messages, pending) {
  const redeem = view.tab === 'redeem';
  const count = view.tab === 'inbox' ? pending.length : messages.length;
  return `<header class="postal-heading">
    <button type="button" class="postal-back" onclick="navigateBackFromSubpage()" aria-label="返回">←<span> 返回</span></button>
    <h2>邮箱与兑换码</h2>
  </header>
  <nav class="mail-tabs" aria-label="邮箱分类">
    <button type="button" data-mail-tab="all" aria-pressed="${!redeem}">${view.tab === 'inbox' ? '奖励邮件' : '全部邮件'}<small>${count}</small></button>
    <button type="button" data-mail-tab="redeem" aria-pressed="${redeem}">兑换码</button>
    <div class="postal-tools">
      ${redeem ? '' : `<button type="button" data-mail-tab="${view.tab === 'all' ? 'inbox' : 'all'}">${view.tab === 'all' ? '仅看待领' : '查看全部'}</button>
      <button type="button" data-mail-sync aria-label="同步邮箱" title="同步邮箱" ${view.busy ? 'disabled' : ''}>↻</button>`}
      <button type="button" aria-label="玩法说明" onclick="openCurrentPageRules(this)">?</button>
    </div>
  </nav>`;
}

function harborRedeemPanel(view) {
  const holder = SAVE.mailbox?.redeemed?.['limited:star_pass_unique'] === true;
  const art = holder ? `<figure class="mail-star-pass">
    <picture><source type="image/webp" srcset="assets/ui/module-replica/post/letter-pass.webp">
      <img src="assets/ui/stage3/star-pass.webp" alt="">
    </picture>
    <figcaption>星海通行证 · 传说 · NO.0001 · 永久绑定</figcaption>
  </figure>` : '';
  return `<section class="mail-redeem">
    <div class="postal-gift${holder ? ' has-pass' : ''}">${art}</div>
    <form data-mail-code><h3>兑换礼包</h3>
      <div class="postal-entry">
        <input id="harbor-code" aria-label="兑换码" name="code" maxlength="8192" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="请输入兑换码" required ${view.busy ? 'disabled' : ''}>
        <button type="button" data-mail-paste aria-label="粘贴兑换码" title="粘贴兑换码" ${view.busy ? 'disabled' : ''}></button>
      </div>
      <button type="submit" class="postal-confirm" ${view.busy ? 'disabled' : ''}>确认兑换</button>
    </form>
    <footer class="mail-rule"><span>普通礼包每账号限兑一次</span><span>每日礼包 00:00 刷新</span><span>限量红包每人一次，兑完即止</span>
      <small>按北京时间刷新 · 有效期以活动公告为准 · 不消耗金币或体力</small></footer>
  </section>`;
}

async function pasteHarborCode(body) {
  const input = body.querySelector('#harbor-code');
  try {
    const value = await navigator.clipboard.readText();
    if (input.isConnected && !input.disabled) input.value = value.trim().slice(0, input.maxLength);
  } catch {
    if (input.isConnected) body.querySelector('.mail-status').textContent = '请长按输入框或使用 Ctrl+V 粘贴兑换码';
  }
  input.focus();
}

function harborMailPanel(view, messages, pending) {
  const shown = view.tab === 'all' ? messages : pending;
  const selected = shown.find(message => message.id === view.selected) || shown[0];
  view.selected = selected?.id || '';
  const list = shown.map(message => `<button type="button" class="mail-row${message.id === view.selected ? ' is-selected' : ''}" data-mail-open="${esc(message.id)}" aria-pressed="${message.id === view.selected}">
    <span class="mail-envelope" aria-hidden="true">${message.read ? '' : '<i></i>'}</span>
    <span><b>${esc(message.title)}</b><small>${harborMailDate(message.created_at)}</small></span>
    <em>${message.claimed ? '已领取' : !message.read ? '未读' : harborMailPending(message) ? '待领' : '已读'} ›</em></button>`).join('');
  const detail = selected ? `<article class="mail-letter">
    <header><h3>${esc(selected.title)}</h3><small>${esc(selected.sender)}</small> <time title="北京时间">${harborMailDate(selected.created_at)}</time></header>
    <p tabindex="0">${esc(selected.body)}</p>${harborMailAttachments(selected)}
    <button type="button" class="postal-confirm" data-mail-claim="${esc(selected.id)}" ${!harborMailPending(selected) || view.busy ? 'disabled' : ''}>${selected.claimed ? '附件已领取' : '领取附件'}</button>
  </article>` : `<article class="mail-letter mail-empty"><h3>${view.tab === 'inbox' ? '暂无待领附件' : '暂无邮件'}</h3>
    <p>竞技场每日排名与系统赠礼会自动寄达。主动领取的奖励直接到账。</p><button type="button" class="postal-confirm" data-mail-tab="redeem">前往兑换礼包</button></article>`;
  const canClear = messages.some(message => message.read && !harborMailPending(message));
  return `<div class="mail-layout"><section class="postal-tray">
    <div class="mail-list" aria-label="邮件列表">${list || '<p class="mail-empty">没有符合当前分类的邮件</p>'}</div>
    <footer class="mail-footer"><button type="button" data-mail-all ${!pending.length || view.busy ? 'disabled' : ''}>一键领取</button>
    <button type="button" data-mail-clear ${view.busy || !canClear ? 'disabled' : ''}>删除已读已领</button></footer>
  </section>${detail}</div>`;
}

function renderHarborMail() {
  const body = document.getElementById('harbor-mail-body');
  if (!body) return;
  if (!Store.ready()) { body.replaceChildren(); return; }
  if (harborMailView.epoch !== Store.sessionEpoch) harborMailView = {epoch:Store.sessionEpoch,tab:'all',selected:'',busy:false,note:''};
  const view = harborMailView, messages = [...harborMailMessages()].reverse(), pending = messages.filter(harborMailPending);
  const scroll = body.querySelector('.mail-list')?.scrollTop || 0;
  renderHarborMailBadge();
  body.dataset.tab = view.tab;
  body.innerHTML = harborMailHead(view,messages,pending) + (view.tab === 'redeem' ? harborRedeemPanel(view) : harborMailPanel(view,messages,pending));
  const list = body.querySelector('.mail-list');
  if (list) list.scrollTop = scroll;
  body.insertAdjacentHTML('beforeend',`<p class="mail-status" role="status">${esc(view.note || (!SAVE.mailbox ? '邮箱尚未同步，请同步资料后查看。' : ''))}</p>`);
  body.querySelector('[data-mail-paste]')?.addEventListener('click', () => pasteHarborCode(body));
  body.querySelectorAll("[data-mail-tab]").forEach(button => button.onclick = () => { if (!view.busy) {view.tab = button.dataset.mailTab; view.selected = ""; view.note = ""; renderHarborMail();} });
  body.querySelectorAll("[data-mail-open]").forEach(button => button.onclick = () => { if (view.busy) return; view.selected = button.dataset.mailOpen; const message = messages.find(entry => entry.id === view.selected); if (!message.read) harborMailAction("mail_read",{item_id:message.id}); else renderHarborMail(); });
  body.querySelector("[data-mail-claim]")?.addEventListener("click", event => harborMailAction("mail_claim",{item_id:event.currentTarget.dataset.mailClaim}));
  body.querySelector("[data-mail-all]")?.addEventListener("click", () => harborMailAction("mail_all"));
  body.querySelector("[data-mail-clear]")?.addEventListener("click", () => harborMailAction("mail_delete_read"));
  window.UI?.enhanceContainer?.(body);
  body.querySelector("[data-mail-sync]")?.addEventListener("click", () => harborMailAction("sync"));
  body.querySelector("[data-mail-code]")?.addEventListener("submit", event => {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get("code").trim();
    if (code) harborMailAction("redeem_code",{item_id:code});
  });
}
