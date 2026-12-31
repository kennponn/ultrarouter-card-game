/* Generated 4×4 sheets, played as 16 discrete frames. Presentation only. */
const UI_SEQUENCES = {
  summon: { id: "summon-fx", duration: 960 },
  reward: { id: "reward-fx", duration: 1120 },
};
const activeUISequences = new Map();
let rewardHistory = [], rewardHistoryEpoch = -1, rewardHistoryOwner = null;
let rewardReceiptBatch = null;
let rewardRevealQueue = [], rewardRevealTimer = 0;

function rewardItemName(id) {
  if (typeof itemInfo === 'function') return itemInfo(id).name;
  return ({gold:'金币',token:'代币',stamina:'体力',permits:'招募券',marks:'契约印'})[id] || id;
}

function drawReceiptItem(result, girls) {
  const girl = girls.find(g => g.id === result.girl_id);
  if (!girl) return null;
  if (result.dup && result.shards > 0) return {id:'shard:'+girl.id, count:result.shards, name:girl.name+'碎片'};
  return {id:girl.id,count:1,card:girl.id,name:girl.name,portrait:girl.img,rarity:girl.rarity,fresh:result.is_new};
}

// These are display records from accepted server receipts, never inventory grants.
function rewardReceiptItems(receipt, previous) {
  const items = new Map(), girls = typeof GIRLS === 'undefined' ? [] : GIRLS;
  const add = (id, count, extra = {}) => {
    if (!id || !Number.isSafeInteger(count) || count <= 0) return;
    const key = `${id}:${extra.card || ''}`, old = items.get(key);
    if (old) old.count += count;
    else items.set(key, {id, count, name:extra.name || rewardItemName(id), ...extra});
  };
  for (const loot of receipt.artifact_loot || []) add(loot.item_id, loot.quantity);
  for (const result of receipt.results || []) {
    const item = drawReceiptItem(result, girls);
    if (item) add(item.id, item.count, item);
  }
  if (receipt.gold_draw) add('gold', receipt.gold_draw.prize);
  const explicitItems = new Set(items.keys());
  const addText = (id,count,extra={}) => {
    if (!explicitItems.has(`${id}:${extra.card || ''}`)) add(id,count,extra);
  };

  // Older claim endpoints expose a text receipt. Resolve names against the same
  // server item catalog used by the bag, preserving unrecognised receipt notes.
  const aliases = {'公会经验':'guild_xp','公会币':'guild_coin','研训墨':'training_ink','金币':'gold','代币':'token','游戏代币':'token','体力':'stamina','招募券':'permits','契约印':'marks','双倍卡':'multi'};
  for (const line of receipt.drops || []) {
    if (typeof line !== 'string') continue;
    for (const part of line.split(/[、；;，]|\s+·\s+/)) {
      const match = /([^：:]+?)\s*(?:[x×]|\+)\s*([\d,]+)(?:\s*[（(].*)?$/.exec(part);
      if (!match) continue;
      const name = match[1].trim(), count = Number(match[2].replaceAll(',', ''));
      const girl = girls.find(g => [g.name,`${g.name}整卡`,`${g.name}碎片`,`${g.name}专属碎片`].includes(name));
      if (girl) {
        if (name.includes('碎片')) addText(`shard:${girl.id}`,count,{name:`${girl.name}碎片`});
        else addText(girl.id,count,{card:girl.id,name:girl.name,portrait:girl.img,rarity:girl.rarity});
      } else {
        const id = aliases[name] || (typeof itemIDByName === 'function' ? itemIDByName(name) : '');
        if (id) addText(id,count,{name});
      }
    }
  }

  // Some legacy claims only say "礼包已到账". Both snapshots came from the
  // server; positive differences supply icons for those omitted receipt fields.
  const after = receipt.save;
  if (previous && after) {
    const delta = (id, before, now, extra = {}) => {
      if (!items.has(`${id}:${extra.card || ''}`)) add(id, (now || 0) - (before || 0), extra);
    };
    for (const id of ['gold','token','stamina','multi']) delta(id,previous[id],after[id]);
    for (const id of ['permits','marks']) delta(id,previous.progression?.[id],after.progression?.[id]);
    for (const field of ['mats','gem_inventory','chip_inventory','curio_inventory','carry_inventory']) {
      for (const [id,count] of Object.entries(after[field] || {})) delta(id,previous[field]?.[id],count);
    }
    for (const [id,count] of Object.entries(after.casebook?.evidence || {})) delta(id,previous.casebook?.evidence?.[id],count);
    for (const [id,sigil] of Object.entries(after.sigils || {})) {
      if (previous.sigils?.[id] || !sigil) continue;
      const family = typeof SIGIL_FAMILIES !== 'undefined' && SIGIL_FAMILIES[sigil.family];
      if (family) add(id,1,{iconId:`sigil_${sigil.family}`,name:typeof sigilName === 'function'?sigilName(sigil):family.name,quality:({1:'white',2:'blue',3:'purple'})[sigil.quality]});
    }
    for (const girl of girls) {
      const before = previous.girls?.[girl.id], now = after.girls?.[girl.id];
      if (!now) continue;
      delta(`shard:${girl.id}`,before?.shards,now.shards,{name:`${girl.name}碎片`});
      const fresh = !(before?.star > 0) && now.star > 0;
      const copies = Math.max(0,(now.copies || 0) - (before?.copies || 0)) + (fresh ? 1 : 0);
      if (copies) delta(girl.id,0,copies,{card:girl.id,name:girl.name,portrait:girl.img,rarity:girl.rarity,fresh});
    }
  }
  return [...items.values()];
}

function rewardItemMarkup(item, index = 0) {
  const icon = item.id === 'guild_xp' ? '<img class="reward-fallback-icon" src="assets/guild-day/crest.webp" alt="">' : item.card ? `<span class="reward-character r-${esc(item.rarity)}"><img src="${esc(item.portrait)}" alt="" decoding="async"><small>${esc(item.rarity || '')}</small></span>`
    : typeof itemIcon === 'function' ? itemIcon(item.iconId || item.id, {name:item.name,quality:item.quality}) : `<img class="reward-fallback-icon" src="assets/ui/items/${['gold','token','stamina'].includes(item.id)?item.id:'chest'}.webp" alt="">`;
  return `<li class="reward-reveal-item" style="--reward-order:${Math.min(index,12)}">${icon}<b>${esc(item.name)}</b><strong>×${item.count.toLocaleString()}</strong>${item.fresh?'<small class="reward-new">新伙伴</small>':''}</li>`;
}

function mergeRewardItems(entries) {
  const merged = new Map();
  for (const item of entries.flatMap(entry => entry.items || [])) {
    const key = `${item.id}:${item.card || ''}`, old = merged.get(key);
    if (old) { old.count += item.count; old.fresh ||= item.fresh; }
    else merged.set(key,{...item});
  }
  return [...merged.values()];
}

function closeRewardReveal(restore = true) {
  const dialog = document.getElementById('reward-reveal');
  if (!dialog) return;
  const previous = dialog._rewardPrevious;
  if (dialog.open && typeof dialog.close === 'function') dialog.close();
  dialog.remove();
  if (typeof hideItemTooltip === 'function') hideItemTooltip();
  if (restore && previous?.isConnected) previous.focus({preventScroll:true});
}

function rewardRevealContent(entry) {
  if (entry.starPass) {
    return `<div class="reward-star-pass">
      <img src="assets/ui/stage3/star-pass.webp" width="180" height="180" alt="">
      ${entry.drops.map(line => `<p>${esc(line)}</p>`).join('')}
    </div>`;
  }
  const items = entry.drawCards || entry.items || [];
  return `<ul class="reward-reveal-grid">${items.map(rewardItemMarkup).join('')}</ul>
    ${items.length ? '' : '<img class="reward-empty-icon" src="assets/ui/items/chest.webp" alt="奖励已领取">'}
    ${entry.drops?.length ? `<details class="reward-reveal-details" ${items.length && !entry.guildHarvest ? '' : 'open'}><summary>查看收获明细</summary><ul>${entry.drops.map(drop => `<li>${esc(drop)}</li>`).join('')}</ul></details>` : ''}`;
}

function showRewardReveal(entry) {
  closeRewardReveal(false);
  const dialog = document.createElement('dialog');
  dialog.id = 'reward-reveal';
  if (entry.guildHarvest) dialog.classList.add('guild-harvest');
  if (entry.drawCards) dialog.classList.add('summon-spread');
  dialog.setAttribute('aria-labelledby','reward-reveal-title');
  dialog._rewardPrevious = document.activeElement;
  dialog.innerHTML = `<div class="reward-reveal-sparkles" aria-hidden="true">✦<i>✧</i><i>✦</i><i>✧</i></div>
    <header><span>✦ ${entry.starPass ? '传说' : '收获时刻'} ✦</span><h2 id="reward-reveal-title">${esc(entry.title)}</h2><button type="button" class="reward-reveal-close" aria-label="关闭奖励展示">×</button></header>
    <div class="reward-reveal-body" tabindex="0">${rewardRevealContent(entry)}</div>
    <footer><p>奖励已到账 · 可在最近收获中回看</p><button type="button" class="reward-reveal-done">${entry.guildHarvest ? '完成' : '收下啦'}</button></footer>`;
  dialog.querySelector('.reward-reveal-close').addEventListener('click',()=>closeRewardReveal());
  dialog.querySelector('.reward-reveal-done').addEventListener('click',()=>closeRewardReveal());
  dialog.addEventListener('cancel',event=>{event.preventDefault();closeRewardReveal();});
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog)return;
    const bounds=dialog.getBoundingClientRect();
    if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)closeRewardReveal();
  });
  document.body.append(dialog);
  if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open','');
  dialog.querySelector('.reward-reveal-done').focus({preventScroll:true});
}

function flushRewardReveals() {
  clearTimeout(rewardRevealTimer); rewardRevealTimer = 0;
  if (activeUISequences.has('summon') || closeSummonSpotlight) return;
  const ready = rewardRevealQueue.filter(entry => Store.ready() && !document.hidden && entry.epoch === Store.sessionEpoch && entry.owner === Store.authUserId && entry.page === document.body.dataset.page);
  rewardRevealQueue = [];
  if (!ready.length) return;
  const entry = ready.length === 1 ? ready[0] : {title:'本次收获',items:mergeRewardItems(ready),drops:ready.flatMap(e=>e.drops || [])};
  showRewardReveal(entry);
}

function queueRewardReveal(entry) {
  rewardRevealQueue.push({...entry,epoch:Store.sessionEpoch,owner:Store.authUserId,page:document.body.dataset.page});
  clearTimeout(rewardRevealTimer);
  // Draw callers start their summon sequence after Store.mutate resolves.
  rewardRevealTimer = setTimeout(flushRewardReveals,0);
}

function beginRewardReceiptBatch(title) {
  const batch = {title, epoch:Store.sessionEpoch, owner:Store.authUserId, page:document.body.dataset.page, entries:[]};
  rewardReceiptBatch = batch;
  return batch;
}

function finishRewardReceiptBatch(batch) {
  if (!batch || rewardReceiptBatch !== batch) return;
  rewardReceiptBatch = null;
  if (!Store.ready() || batch.epoch !== Store.sessionEpoch || batch.owner !== Store.authUserId || !batch.entries.length) return;
  const drops = batch.entries.flatMap(entry => entry.drops);
  const items = mergeRewardItems(batch.entries);
  const guildHarvest = batch.page === 'page-fleet' && batch.title === '福利已收入仓库';
  recordRewardReceipt({title:`${batch.title} · ${batch.entries.length} 项`, drops, items, guildHarvest}, batch.page === document.body.dataset.page);
}

function recordRewardReceipt(entry, reveal = true) {
  if (rewardHistoryEpoch !== Store.sessionEpoch || rewardHistoryOwner !== Store.authUserId) rewardHistory = [];
  rewardHistoryEpoch = Store.sessionEpoch;
  rewardHistoryOwner = Store.authUserId;
  rewardHistory.push(entry);
  rewardHistory = rewardHistory.slice(-30);
  if (reveal) queueRewardReveal(entry);
}

function closeRewardReceipt() {
  document.getElementById('reward-receipt')?.classList.add('hidden');
}

function showRewardHistory() {
  if (!Store.ready()) return;
  if (rewardHistoryEpoch !== Store.sessionEpoch || rewardHistoryOwner !== Store.authUserId) rewardHistory = [];
  let panel = document.getElementById('reward-receipt');
  if (!panel) {
    panel = document.createElement('section');
    panel.id = 'reward-receipt';
    panel.setAttribute('aria-label', '最近收获');
    document.body.append(panel);
  }
  panel.innerHTML = `<header><strong>最近收获</strong><button type="button" onclick="closeRewardReceipt()" aria-label="收起收获清单">×</button></header><div class="reward-receipt-list" role="log" aria-live="polite">${rewardHistory.length ? rewardHistory.slice().reverse().map(entry => `<article><b>${esc(entry.title)}</b>${entry.items?.length?`<ul class="reward-history-grid">${entry.items.map(rewardItemMarkup).join('')}</ul>`:''}${entry.drops?.length?`<details ${entry.items?.length?'':'open'}><summary>收获明细</summary><ul class="reward-history-notes">${entry.drops.map(text => `<li>${esc(text)}</li>`).join('')}</ul></details>`:''}</article>`).join('') : '<p>本次登录尚无奖励记录。</p>'}</div><small>展示最近 30 次已确认的收获</small>`;
  panel.classList.remove('hidden');
}

function cancelUISequences(keepSummon = false) {
  if (keepSummon !== true) closeSummonSpotlight?.();
  clearTimeout(rewardRevealTimer); rewardRevealTimer = 0;
  rewardRevealQueue = [];
  closeRewardReveal(false);
  for (const finish of [...activeUISequences.values()]) finish(false);
  closeRewardReceipt();
  if (!Store.ready() || rewardHistoryEpoch !== Store.sessionEpoch || rewardHistoryOwner !== Store.authUserId) {
    rewardHistory = [];
    rewardReceiptBatch = null;
    document.getElementById('reward-receipt')?.replaceChildren();
  }
}

function playUISequence(kind, caption) {
  const spec = UI_SEQUENCES[kind], layer = spec && document.getElementById(spec.id);
  if (!layer || !Store.ready() || document.hidden) return Promise.resolve(false);
  activeUISequences.get(kind)?.(false);
  const epoch = Store.sessionEpoch, owner = Store.authUserId;
  const page = document.body.dataset.page;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const sprite = layer.querySelector(".ui-sequence-sprite");
  if (!sprite || reduced && kind === "summon") return Promise.resolve(true);
  const label = layer.querySelector(".ui-sequence-caption");
  if (label) label.textContent = caption || "已领取";
  layer.classList.remove("hidden");
  layer.dataset.frame = "0";
  sprite.style.backgroundPosition = "0% 0%";
  return new Promise(resolve => {
    let timer, frame = 0, done = false;
    const skip = layer.querySelector(".ui-sequence-skip");
    const valid = () => epoch === Store.sessionEpoch && owner === Store.authUserId &&
      page === document.body.dataset.page && Store.ready() && !document.hidden;
    const finish = completed => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      layer.classList.add("hidden");
      delete layer.dataset.frame;
      skip?.removeEventListener("click", onSkip);
      document.removeEventListener("keydown", onKey);
      if (activeUISequences.get(kind) === finish) activeUISequences.delete(kind);
      if (kind === 'summon' && rewardRevealQueue.length) rewardRevealTimer = setTimeout(flushRewardReveals,0);
      resolve(Boolean(completed && valid()));
    };
    const onSkip = () => finish(true);
    const onKey = event => {
      if (event.key === "Escape" && kind === "summon") {
        event.preventDefault();
        finish(true);
      }
    };
    const advance = () => {
      if (!valid()) return finish(false);
      frame++;
      if (frame >= 16 || reduced) return finish(true);
      layer.dataset.frame = String(frame);
      sprite.style.backgroundPosition = `${(frame % 4) * 100 / 3}% ${Math.floor(frame / 4) * 100 / 3}%`;
      timer = setTimeout(advance, spec.duration / 16);
    };
    activeUISequences.set(kind, finish);
    skip?.addEventListener("click", onSkip);
    document.addEventListener("keydown", onKey);
    if (reduced) sprite.style.backgroundPosition = "100% 100%";
    timer = setTimeout(advance, reduced ? 650 : spec.duration / 16);
  });
}

function playCardSummonAnimation() {
  return playUISequence("summon");
}

// Only accepted whole-card receipts enter the spotlight. Keep the draw lock
// until the player has acknowledged each SSR in the server's original order.
let closeSummonSpotlight = null;
function revealSummonSSRs(results, isCurrent) {
  const queue = results.filter(r => r.g?.rarity === "SSR");
  if (!queue.length || !Store.ready() || !isCurrent()) return Promise.resolve();
  closeSummonSpotlight?.();
  const stage = document.createElement("dialog");
  stage.className = "ssr-spotlight";
  stage.setAttribute("aria-labelledby", "ssr-name");
  stage.addEventListener("cancel", event => event.preventDefault());
  const previousFocus = document.activeElement;
  const sparks = Array.from({length: 36}, (_, i) =>
    `<i style="--x:${(i*37)%100}%;--delay:-${i*0.31}s;--size:${2+i%4}px"></i>`).join("");
  let index = 0;
  return new Promise(resolve => {
    const finish = () => {
      if (closeSummonSpotlight !== finish) return;
      closeSummonSpotlight = null;
      if (stage.open && stage.close) stage.close();
      stage.remove();
      if (previousFocus?.isConnected && isCurrent()) previousFocus.focus({preventScroll:true});
      // Store queues the full receipt before the draw animation starts.
      // Present it only after the final SSR has been acknowledged.
      if (rewardRevealQueue.length) {
        clearTimeout(rewardRevealTimer);
        rewardRevealTimer = setTimeout(flushRewardReveals, 0);
      }
      resolve();
    };
    closeSummonSpotlight = finish;
    function showCard() {
      if (!Store.ready() || !isCurrent() || index >= queue.length) return finish();
      const {g, dup, shards} = queue[index++];
      const color = /^#[0-9a-f]{6}$/i.test(g.fxColor) ? g.fxColor : "#7be9ff";
      stage.style.setProperty("--aura", color);
      const role = g.roleName || ({tank:"守护",assault:"强攻",caster:"术师",heal:"治疗",support:"辅助",adps:"群攻",sdps:"单攻"})[g.role];
      const tags = [ELEM[g.elem]?.name, role].filter(Boolean).map(esc).join("　·　");
      stage.innerHTML = `<div class="ssr-sky" aria-hidden="true"></div>
        <div class="ssr-orbit" aria-hidden="true"><b></b><i></i><i></i></div>
        <div class="ssr-particles" aria-hidden="true">${sparks}</div>
        <img class="ssr-hero" src="${esc(g.battleImg || g.img)}" alt="" fetchpriority="high">
        <div class="ssr-copy" aria-live="polite">
          <span class="ssr-kicker">✦　星 海 召 唤　✦</span>
          <strong class="ssr-grade" aria-label="SSR">SSR</strong>
          <h2 id="ssr-name">${esc(g.name)}</h2>
          <div class="ssr-traits">${tags}</div>
          <div class="ssr-award">${dup ? `专属碎片 <b>+${esc(shards)}</b>` : "初次相遇 · 新伙伴"}</div>
        </div>
        <button type="button" class="ssr-continue" autofocus>继续${queue.length>1?` <small>${index} / ${queue.length}</small>`:""} <span aria-hidden="true">❯</span></button>`;
      const hero = stage.querySelector("img");
      if (g.img && g.battleImg && g.img !== g.battleImg) {
        hero.addEventListener("error", () => { hero.src = g.img; }, {once:true});
      }
      const next = stage.querySelector("button");
      next.addEventListener("click", showCard, {once:true});
      if (stage.open) next.focus({preventScroll:true});
    }
    showCard();
    document.body.append(stage);
    if (stage.showModal) stage.showModal();
    else stage.setAttribute("open", "");
  });
}

// Called only after a server receipt has been accepted. No reward computation.
function playRewardReceipt(action, receipt, context = {}) {
  const claims = new Set([
    "captain_task", "captain_chest", "captain_supply", "voyage_chest", "voyage_sweep",
    "summon_chest", "world_chest", "world_rank", "mail_claim", "mail_claim_all",
    "festival_claim", "daily_permits", "daily_contract_claim", "weekly_claim",
    "seven_claim", "seven_day_claim_all", "mainline_claim", "tower_chest", "battle_loot",
    "tower_sweep", "use_stamina_pack", "use_gold_pouch", "use_gear_material_box", "use_breakthrough_pack", "guildwar_claim", "guild_task_claim",
    "guild_raid_claim", "guild_weekly_claim", "dispatch_claim", "bounty_claim",
    "guild_activity_claim", "guild_claim", "guild_mission_claim", "guild_supply_claim",
    "contract_letter_claim", "contract_triple_claim", "dispatch_contract_claim",
    "ladder_best_claim", "ladder_claim", "tower_claim", "mail_all", "redeem_code",
    "contract_claim", "sweep", "adventure_sweep", "guild_checkin", "summon_choice",
    "starter_select", "shard_unlock", "wish", "festival_album", "festival_play",
  ]);
  const draws = new Set(['gacha','world_pull','draw_gems','draw_chips','chip4_draw','curio_draw','gold_draw']);
  if (!receipt || !claims.has(action) && !draws.has(action) && !action.endsWith('_claim')) return;
  if (action === "battle_loot" && !receipt.win) return;
  if (action === 'festival_play' && !receipt.drops?.length) return;
  const drops = Array.isArray(receipt.drops) ? receipt.drops.filter(text => typeof text === 'string' && text.trim()) : [];
  const title = draws.has(action) ? '抽奖收获' : action.includes('sweep') ? '扫荡收获' : action === 'battle_loot' ? '战斗收获' : action === 'captain_supply' || action === 'use_stamina_pack' ? '体力补给' : '奖励已领取';
  const starPass = action === 'redeem_code' && receipt.star_pass_granted === true;
  const items = starPass ? [] : rewardReceiptItems(receipt,context.previous);
  if (!items.length && !drops.length) return;
  const entry = starPass ? {title:drops[0], items, drops:drops.slice(1), starPass} : {title, items, drops};
  // Show each draw in receipt order. Inventory and history keep their aggregated counts.
  if (action === 'gacha' && receipt.results?.length && typeof GIRLS !== 'undefined') {
    const cards = receipt.results.map(result => drawReceiptItem(result, GIRLS));
    if (cards.every(Boolean) && items.every(item => cards.some(card => card.id === item.id))) {
      entry.drawCards = cards;
      entry.title = cards.length === 10 ? '十连收获' : '召唤收获';
    }
  }
  if (rewardReceiptBatch?.epoch === Store.sessionEpoch && rewardReceiptBatch.owner === Store.authUserId) rewardReceiptBatch.entries.push(entry);
  else {
    // These views already present the confirmed result, including the shopkeeper's pack receipt.
    // The challenge supplies its own instant feedback. Milestone singles still get a full reveal.
    const challengeShown = context.page === 'page-seven-day' && (action === 'seven_day_claim_all' ||
      (action === 'seven_day_claim' && receipt.save?.seven_day?.spark > context.previous?.seven_day?.spark));
    const displayed = challengeShown || action === 'gold_draw' || action === 'battle_loot' || (action === 'use_stamina_pack' && context.page === 'page-shop');
    recordRewardReceipt(entry, !displayed && (!context.page || context.page === document.body.dataset.page));
  }
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') { closeRewardReceipt(); closeRewardReveal(); }
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) cancelUISequences(true);
});
window.addEventListener("pagehide", cancelUISequences);
