const VOYAGE_MODES = { story: "剧情", hard: "困难", nightmare: "噩梦" };
const VOYAGE_PORTS = { story: "主线副本", resources: "资源副本", rifts: "元素裂缝" };
let voyageView = { epoch: -1, port: "story", chapter: 0, mode: "story", rift: 0 };
let voyageNoticeTimer;
let voyageDayTimer, voyageDayRequest;

function voyageServerDay(now = Store.serverNow()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0,10);
}

function voyageDayStatus(retry = false) {
  const now = Store.serverNow(), today = voyageServerDay(now), epoch = Store.sessionEpoch;
  clearTimeout(voyageDayTimer);
  if (SAVE.daily.date === today) {
    const next = Date.parse(`${today}T00:00:00+08:00`) + 86400000;
    voyageDayTimer = setTimeout(() => {
      if (epoch === Store.sessionEpoch && Store.ready() && document.body.dataset.page === "page-stage") updateStageRunLimits();
    },next-now+50);
    return "";
  }
  if (voyageDayRequest?.epoch !== epoch || voyageDayRequest.day !== today || retry && !voyageDayRequest.pending) {
    const request = {epoch, day:today, pending:true};
    voyageDayRequest = request;
    Promise.resolve().then(() => epoch === Store.sessionEpoch && Store.ready() && document.body.dataset.page === "page-stage" ? Store.refresh() : null).catch(() => null).then(() => {
      request.pending = false;
      if (voyageDayRequest !== request || epoch !== Store.sessionEpoch || !Store.ready() || document.body.dataset.page !== "page-stage") return;
      if (SAVE.daily.date === voyageServerDay()) { renderStage(); renderTopbar(); }
      else updateStageRunLimits();
    });
  }
  return voyageDayRequest.pending ? "新航日正在同步，暂不可出战或扫荡" : "今日次数尚未同步，暂不可出战或扫荡";
}

function voyageDayNotice(node, message) {
  if (!node) return;
  if (message ? node.dataset.voyDayStatus === message : !node.dataset.voyDayStatus) return;
  node.textContent = message;
  if (!message) { delete node.dataset.voyDayStatus; return; }
  node.dataset.voyDayStatus = message;
  if (!voyageDayRequest.pending) {
    const retry = document.createElement("button");
    retry.type = "button"; retry.className = "harbor-link"; retry.dataset.voyRetry = ""; retry.textContent = "重新同步";
    retry.onclick = event => { event.stopPropagation(); voyageUpdateRunButton(gameRestSeconds(), true); };
    node.append(" ", retry);
  }
}

function voyageCurrentDetail(detail) {
  if (!Store.ready() || document.body.dataset.page !== "page-stage" || detail !== document.querySelector("#modal-mask:not(.hidden) [data-voy-detail]") || detail.dataset.voyEpoch !== String(Store.sessionEpoch)) return false;
  const today = voyageServerDay();
  if (detail.dataset.voyDay === today && SAVE.daily.date === today) return true;
  updateStageRunLimits();
  return false;
}

function voyageSession() {
  if (voyageView.epoch !== Store.sessionEpoch) voyageView = { epoch: Store.sessionEpoch, port: "story", chapter: 0, mode: "story", rift: 0 };
  return voyageView;
}

function openVoyage(port, stageId) {
  if (window.HarborAccess?.stageOpen?.(stageId) === false) return;
  if (!requireGame() || !Object.hasOwn(VOYAGE_PORTS, port)) return;
  if(window.HarborAccess?.feature(port === "rifts" ? "sigil" : port) === false) return;
  if (stageId) closeModal();
  const view = voyageSession();
  view.port = port;
  if(window.HarborAccess?.pending()) Object.assign(view,{port:"story",chapter:0,mode:"story",selected:"s1"});
  if (stageId && port === 'story' && Store.profile?.voyage) {
    const book = Store.profile.voyage, mode = book.stages[stageId]?.kind;
    const chapter = book.chapters.findIndex(ch => ch.routes[mode]?.includes(stageId));
    if (chapter >= 0) { view.chapter = chapter; view.mode = mode; }
  }
  if (Store.profile?.voyage && (port === 'resources' || port === 'rifts')) {
    view.port = 'resources';
    view.resourceMenu = port === 'rifts' ? 'rifts' : 'root';
    view.resourceGroup = '';
    if (stageId) {
      const group = voyageDailyGroups().find(group => group.stages.includes(stageId));
      if (group) { view.resourceGroup = group.id; view.resourceMenu = 'tiers'; }
    }
  }
  if (stageId) view.selected = stageId;
  if (!Store.profile?.voyage && port === "rifts") stageView.ch = 4;
  nav("page-stage");
  if (stageId && voyageContext()?.ids.includes(stageId)) voyageDetail(stageId);
  if (!Store.profile?.voyage && port === "resources") toast("当前服务器尚未开放定向资源航线");
}

function voyageLedger() {
  const book = Store.profile?.voyage;
  if (!book?.chapters?.length || !book.stages || !SAVE?.stars) return null;
  const all = new Set(), tiers = [];
  for (const [index,chapter] of book.chapters.entries()) {
    for (const mode of Object.keys(VOYAGE_MODES)) {
      if (window.HarborAccess?.feature(mode) === false) continue;
      const ids = chapter.routes?.[mode], chests = chapter.chests?.[mode];
      if (!Array.isArray(ids) || !ids.length || !Array.isArray(chests) || !chests.length) return null;
      ids.forEach(id => all.add(id));
      const total = voyageTotal(ids), open = !voyageGate(voyageStage(ids[0]));
      for (const chest of chests) tiers.push({index,mode,name:chapter.name,chest,open,claimed:!!SAVE.voyage_claims?.[chest.id],missing:Math.max(0,chest.stars-total)});
    }
  }
  const pending = tiers.filter(tier => !tier.claimed), ready = pending.filter(tier => !tier.missing);
  const next = ready[0] || pending.sort((left,right) => Number(right.open)-Number(left.open) || left.missing-right.missing)[0] || tiers.at(-1);
  return {stars:voyageTotal([...all]), maximum:all.size*3, chapterCount:book.chapters.length, ready:ready.length, next};
}

function renderVoyageSummary() {
  const chapterNode = document.getElementById("home-campaign-progress"), chestNode = document.getElementById("home-chest-progress");
  if (!chapterNode || !chestNode) return;
  const ledger = voyageLedger();
  chapterNode.textContent = ledger ? `共${ledger.chapterCount} 章　★ ${ledger.stars}/${ledger.maximum}` : "章节与难度待同步";
  chestNode.textContent = ledger ? `${ledger.stars} / ${ledger.maximum} 星 · ${ledger.ready ? `${ledger.ready} 档可领取` : ledger.next.claimed ? "已全部领取" : `下档还差 ${ledger.next.missing} 星`}` : "星级记录待同步";
  chestNode.closest("button").classList.toggle("is-ready", !!ledger?.ready);
}

function openVoyageChests() {
  if (!requireGame()) return;
  const next = voyageLedger()?.next, view = voyageSession();
  view.port = "story";
  if (next) { view.chapter = next.index; view.mode = next.mode; }
  nav("page-stage");
  if (next && voyageContext()) voyageChest(next.chest.id);
  else document.querySelector("#voyage-unavailable:not([hidden]) button")?.focus();
}

async function syncVoyageBook(button) {
  if (!Store.ready() || button.disabled) return;
  const epoch = Store.sessionEpoch;
  button.disabled = true;
  try {
    const result = await Store.refresh();
    if (!result || epoch !== Store.sessionEpoch || !Store.ready() || document.body.dataset.page !== "page-stage") return;
    renderStage(); renderTopbar();
    if (!voyageContext()) toast("当前服务器尚未提供三难度副本与星级宝箱");
  } finally { if (button.isConnected && epoch === Store.sessionEpoch) button.disabled = false; }
}

function voyageStage(id) {
  const local = STAGES.find(stage => stage.id === id);
  const point = Store.profile?.voyage?.stages?.[id];
  if (!point) return local;
  const enemyLv = point.scale_to_captain ? Math.min(point.enemyLv, Math.max(1, SAVE.captain?.level || 1)) : point.enemyLv ?? local?.enemyLv;
  return { ...local, ...point, enemyLv, type: VOYAGE_MODES[point.kind] || (point.kind === 'rift' ? '元素裂缝' : "资源航线"), desc: point.description || local?.desc || "" };
}

function voyageGate(point) {
  if (!point) return "副本资料待同步";
  const reasons = [];
  if ((point.captain_min || 0) > (SAVE.captain?.level || 1)) reasons.push(`船长达到 Lv.${point.captain_min}`);
  for (const id of new Set([...(point.requires || []), ...(point.unlockStage ? [point.unlockStage] : [])])) {
    if (!SAVE.cleared[id] && !SAVE.voyage_passes?.['requires:'+id]) reasons.push(`通关「${voyageStage(id)?.name || id}」`);
  }
  if (point.chapter_gate && !SAVE.voyage_passes?.[point.id] && !SAVE.cleared[point.id] && !SAVE.cleared[point.chapter_gate]) reasons.push(`完成前章「${voyageStage(point.chapter_gate)?.name || point.chapter_gate}」`);
  return reasons.join("、");
}

function voyageContext() {
  const view = voyageSession(), book = Store.profile?.voyage;
  if (!book?.chapters?.length || !book.stages || !book.resources?.length) return null;
  const chapter = book.chapters[view.chapter] || book.chapters[0];
  if (view.port === "resources") return { view, book, chapter, ids: [...new Set([...book.resources.filter(id => window.HarborAccess?.stageOpen?.(id) !== false),...voyageDailyGroups().flatMap(group=>group.stages)])], title: "群岛补给线", caption: "定向物资 · 同类各档共用次数", chests: [], region: 2 };
  if (view.port === "rifts") {
    const rift = CHAPTERS[4 + view.rift];
    return { view, book, chapter, ids: rift.stages, title: rift.name, caption: "灵印打捞 · 六系守门人", chests: [], region: 3 };
  }
  return { view, book, chapter, ids: chapter.routes[view.mode], title: chapter.name, caption: `第 ${view.chapter + 1} 海域 · ${chapter.landmark}`, chests: chapter.chests[view.mode], region: view.chapter };
}

function voyageChart(context) {
  const {view,ids,region,title,chapter} = context;
  const stages = ids.map((id,index) => {
    const point = voyageStage(id);
    const monsters = globalThis.MigrationUI?.enemies(point);
    const leader = ENEMY_TPL.find(unit => unit.id === point.bellBoss);
    const patrol = point.bellPool?.length ? voyagePatrol(point)[0] : null;
    const fallback = point.hasBoss ? ENEMY_TPL.at(-1) : ENEMY_TPL[index % Math.max(1, Math.min(3, point.waves * point.enemyCount))];
    return {...point, number:index+1, elite:point.hasBoss && index < ids.length-1, portrait:monsters?.find(m=>m.id===point.mainBoss)?.img || monsters?.[0]?.img || leader?.img || patrol?.img || fallback?.img || point.img,
      deputyPortrait:monsters?.find(m=>m.id===point.subBoss)?.img,
      material:view.port === "resources" && point.prize?.length ? voyageItem(point.prize[0].item) : ""};
  });
  const selectedId = ids.includes(view.selected) ? view.selected : ids.find(id => !SAVE.cleared[id] && !voyageGate(voyageStage(id))) || ids[0];
  return VoyageMap.render({chapter:{id:chapter.id,region,number:view.chapter+1,name:title,landmark:view.port === "story" ? chapter.landmark : title,migration:view.port === 'story' && globalThis.MigrationUI?.chapter(stages[0])},mode:{id:view.mode},stages,selectedId,
    getProgress:id => ({stars:voyageTotal([id])}), getGate:id => { const reason = voyageGate(voyageStage(id)); return {open:!reason,reason}; }});
}

function voyageDailyGroups() {
  const book = Store.profile?.voyage;
  if (!book) return [];
  return rawVoyageGroups(book).filter(group => window.HarborAccess?.stageOpen?.(group.id,group.kind) !== false);
}

function rawVoyageGroups(book) {
  if (Array.isArray(book.daily_groups) && book.daily_groups.length) return book.daily_groups;
  // Older servers keep their actual stages; the browser never invents playable tiers.
  return [...(book.resources||[]).map(id=>({id,name:voyageStage(id)?.name||id,kind:'resources',stages:[id]})),
    ...(CHAPTERS[4]?.stages||[]).map((id,index)=>({id,name:voyageStage(id)?.name||id,kind:'rift',stages:[id,CHAPTERS[5]?.stages?.[index]].filter(id=>id&&voyageStage(id))}))];
}

function voyageDailyPrize(point) {
  if (point.prize?.length) return voyagePrizes(point.prize);
  return voyagePrizes([{item:'gold',amount:(point.gold||[]).map(value=>value*GAME_GOLD_UNIT).join('–')},{item:'essence_'+point.lootFamily,amount:(point.essence||[]).join('–')}]);
}

function voyageGroupArt(index) {
  const hero = GIRLS[index % GIRLS.length];
  return esc(hero?.battleImg || hero?.img || 'assets/gen/ui-resource-voyage.webp');
}

function voyageTierMenu(view, group, index) {
  const stages = group.stages.map(voyageStage).filter(Boolean);
  const point = stages.find(s => s.id === view.selected) || stages.filter(s => !voyageGate(s)).at(-1) || stages[0];
  if (!point) return '<p class="voy-status">副本资料待同步</p><button data-resource-page="daily">返回</button>';
  const level = stage => stage.name.match(/Lv\.[\d–-]+/)?.[0] || `Lv.${stage.captain_min || stage.enemyLv}`;
  const gate = voyageGate(point), left = voyageRemaining(point), sweep = point.sweep_enabled ?? point.sweep_prize?.length;
  const back = group.kind === 'rift' ? 'rifts' : 'daily';
  const options = stages.map(stage => {
    const reason = voyageGate(stage);
    return `<button type="button" class="sea-paper sea-level" aria-pressed="${stage === point}" data-voy-point="${esc(stage.id)}" title="${esc(reason || stage.name)}">
      <i class="sea-icon si-compass"></i>${esc(level(stage))}${reason ? voyageIcon('lock') : ''}</button>`;
  }).join('');
  return `<section class="sea-resources sea-tiers">
    ${expeditionHeader(group.name,`data-resource-page="${back}"`)}
    ${group.id==='res_caravan' ? '<button type="button" class="sea-help" data-resource-nav="whale">去灯市</button>' : ''}
    <img class="sea-hero" src="${voyageGroupArt(index)}" alt="" draggable="false">
    <div class="sea-tier-body"><div class="sea-paper sea-tier-title"><i class="sea-icon si-compass"></i><strong>${esc(group.name)}</strong>
      <span>${esc(stages[0].desc || '选择等级，开启挑战')}</span></div>
      <span class="sr-only menu-subtitle">达到船长等级，并通关上一档后解锁</span>
      <div class="sea-levels" aria-label="选择难度">${options}</div>
      <div class="sea-paper sea-preview" aria-live="polite">
        <div>选中难度<strong>${esc(level(point))}</strong></div>
        <div>奖励预览<div class="sea-loot">${voyageDailyPrize(point)}</div></div>
        <div>剩余次数<strong>${left === null ? '共享' : `${left}/${voyageAttemptLimit(point)}`}</strong></div>
      </div>
      <div class="sea-tier-commands">${sweep ? `<button type="button" class="sea-btn blue" data-tier-sweep="${esc(point.id)}" ${gate || left === 0 || voyageTotal([point.id]) < 3 ? 'disabled title="需三星通关且有剩余次数"' : ''}>扫荡</button>` : ''}
        <button type="button" class="sea-btn" data-tier-detail="${esc(point.id)}"><i class="sea-icon si-blades"></i>${gate ? '查看解锁条件' : '挑战'}</button></div>
    </div><p class="voy-status" role="status"></p></section>`;
}

function voyageResourceMenu({view}) {
  if (view.resourceMenu === 'rifts' && window.HarborAccess?.feature('sigil') === false) view.resourceMenu = 'daily';
  const depth = view.resourceMenu || 'root', groups = voyageDailyGroups();
  const group = groups.find(g => g.id === view.resourceGroup);
  if (depth === 'tiers' && group) return voyageTierMenu(view, group, groups.indexOf(group));
  const daily = depth === 'daily', rifts = depth === 'rifts', shop = depth === 'shop';
  const title = rifts ? '元素裂缝' : daily ? '日常副本' : shop ? '兑换商店' : '向冒险出发';
  const back = rifts ? 'daily' : 'root';
  const cards = daily || rifts ? groups.filter(g => g.kind === (rifts ? 'rift' : 'resources')).map(g => {
    const first = voyageStage(g.stages[0]);
    const left = first && voyageRemaining(first);
    return { name:g.name, hero:groups.indexOf(g), action:`data-resource-group="${esc(g.id)}"`,
      badge:left == null ? '裂缝共享' : `剩余 ${left}/${voyageAttemptLimit(first)} 次`,
      drops:first && voyageDailyPrize(first), text:first?.desc };
  }) : shop ? ['adventure','tower','dungeon'].map((key,i) => ({
    name:['冒险商店','试炼商店','副本商店'][i], hero:[3,4,5][i], action:`data-resource-nav="${key}-shop"`,
    badge:formatCurrency(SAVE.mats[key+'_coin'] || 0) + [' 冒险币',' 试炼币',' 副本币'][i],
    text:['用冒险币兑换新的航行补给。','本周精选英雄碎片与培养物资。','使用副本币补齐成长物资。'][i]
  })) : [
    {name:'日常副本',badge:'每日补给',text:'经验、工料与研训，每天都有新收获。',hero:1,action:'data-resource-page="daily"'},
    {name:'冒险之路',badge:`${SAVE.daily.adventure?.cleared||0} / 15 岛`,text:'跨过十五座岛屿，与伙伴一路向前。',hero:0,action:'data-resource-nav="adventure"'},
    {name:'试炼之塔',badge:`本轮 ${SAVE.tower?.cleared||0} 层`,text:'穿过五百层试炼，将名字留在塔顶。',hero:2,action:'data-resource-nav="tower"'},
    {name:'兑换商店',badge:'珍藏兑换',text:'带上战利品，换取珍贵的航行补给。',hero:3,action:'data-resource-page="shop"'}
  ];
  if (daily && window.HarborAccess?.feature("sigil") !== false) cards.push({name:'元素裂缝',badge:'六系裂缝',text:'逐级挑战守门人，获取灵印与本系精华。',hero:6,action:'data-resource-page="rifts"'});
  const cardHTML = cards.map(card => `<button type="button" class="sea-card sea-paper" data-no-item-tooltip ${card.action}>
    <span class="sea-card-art"><img src="${voyageGroupArt(card.hero)}" alt="" draggable="false"></span>
    <span class="sea-badge">${esc(card.badge)}</span><strong><i class="sea-icon si-compass"></i>${esc(card.name)}</strong>
    ${card.drops ? `<span class="sea-drop-title">主要掉落</span><span class="sea-loot" inert>${card.drops}</span>` : `<span class="sea-copy">${esc(card.text)}</span>`}
    <span class="sea-btn">前往</span></button>`).join('');
  return `<section class="sea-resources">
    ${expeditionHeader(title,depth === 'root' ? 'data-voy-home' : `data-resource-page="${back}"`,daily||rifts ? '选择副本开启冒险' : '')}
    <button type="button" class="sea-help" data-resource-help>？ 帮助</button>
    <div class="menu-grid" tabindex="0" aria-label="${title}列表，可左右拖动">${cardHTML}</div>
    <button type="button" data-resource-scroll="-1" aria-label="向左浏览">‹</button><button type="button" data-resource-scroll="1" aria-label="向右浏览">›</button>
    <output class="sea-pages"></output><p class="voy-status" role="status"></p></section>`;
}

function bindVoyageMenu(mount) {
  const rail = mount.querySelector('.menu-grid');
  if (!rail) return;
  bindStageRail(rail);
  const update = () => {
    if (!rail.isConnected) return;
    const pages = rail.clientWidth ? Math.max(1, Math.ceil(rail.scrollWidth / rail.clientWidth)) : 1;
    const index = rail.scrollWidth > rail.clientWidth ? Math.round(rail.scrollLeft / (rail.scrollWidth - rail.clientWidth) * (pages - 1)) : 0;
    mount.querySelector('.sea-pages').textContent = `${index+1} / ${pages}`;
    mount.querySelectorAll('[data-resource-scroll],.sea-pages').forEach(node => node.hidden = pages === 1);
  };
  rail.onscroll = update;
  update();
}

function voyageItem(id) {
  if (id.startsWith("card:") || id.startsWith("shard:")) {
    const [kind,cardId] = id.split(":"), card = GIRLS_BY_ID.get(cardId);
    return (card?.name || cardId) + (kind === "card" ? "整卡" : "碎片");
  }
  return id === "gold" ? "金币" : id === "token" ? "代币" : Store.profile?.items?.items?.[id]?.name || id;
}

function voyagePrizes(prizes) {
  if (typeof itemToken === "function") return (prizes || []).map(prize => itemToken(prize.item,prize.amount,{detail:stageCurrencyUse[prize.item]})).join("");
  return (prizes || []).map(prize => `<span class="voy-prize">${esc(voyageItem(prize.item))} <b>×${esc(prize.amount)}</b></span>`).join("");
}

function voyageTotal(ids, state = SAVE) {
  return ids.reduce((sum, id) => sum + (state.cleared?.[id] ? Math.max(0, Math.min(3, Number(state.stars?.[id]) || 0)) : 0), 0);
}

function voyageIcon(id) {
  const art = {story:'compass-map',hard:'swords',nightmare:'dragon',gold:'coin',back:'arrow',next:'arrow'}[id] || id;
  return `<span class="ui-art icon${id === 'back' ? ' art-flipped' : ''}" data-art="${art}" aria-hidden="true"></span>`;
}

function voyageChestPanel(chests,total,maximum) {
  return `<section id="starRewards" class="star-panel voy-chests" data-feature="upgrade" aria-label="副本星级宝箱"><div class="star-top"><h2>${voyageIcon("chest")}星星奖励进度</h2><span aria-label="本章此难度 ${total} / ${maximum} 星">${voyageIcon("star")}<b>${total}</b><small> / ${maximum}</small></span></div><nav class="chest-grid" aria-label="三档星级奖励">${chests.map((chest,index) => {
    const claimed = !!SAVE.voyage_claims?.[chest.id], ready = !claimed && total >= chest.stars;
    const status = claimed ? "已领取" : ready ? "可领取" : `还差 ${chest.stars-total} 星`;
    return `<button type="button" data-voy-chest="${esc(chest.id)}" data-tier="${index+1}" class="chest-button ${claimed ? "claimed" : ready ? "ready" : ""}" aria-label="${chest.stars} 星宝箱，${status}"><span class="chest-art">${rewardChestArt({tier:index + 1, state:claimed ? "claimed" : ready ? "ready" : "locked"})}</span><span><b>${chest.stars} <span aria-hidden="true">★</span></b><small>${status}</small></span></button>`;
  }).join("")}</nav><progress class="star-track" value="${total}" max="${maximum}" aria-label="章节星级进度"></progress></section>`;
}

function renderVoyage() {
  const mount = document.getElementById("voyage-map"), context = voyageContext();
  const fallback = document.getElementById("voyage-unavailable");
  if (fallback) fallback.hidden = !!context;
  if (!mount || !context) {
    clearTimeout(voyageDayTimer);
    delete document.body.dataset.voyage;
    if (mount) { mount.hidden = true; mount.replaceChildren(); }
    return false;
  }
  const { view, chapter, chests, ids, book, title, caption } = context;
  const total = voyageTotal(ids), story = view.port === "story", maxStars = 3 * ids.length;
  const tabs = story ? Object.entries(VOYAGE_MODES).map(([id, label]) => {
    const gate = voyageGate(voyageStage(chapter.routes[id][0]));
    return `<button type="button" class="difficulty-tab ${{story:"gold",hard:"purple",nightmare:"red"}[id]} ${id === view.mode ? "active" : ""}" data-voy-mode="${id}" aria-pressed="${id === view.mode}" aria-label="${label}${gate ? "，未解锁" : ""}" title="${esc(gate ? `解锁条件：${gate}` : label)}">${voyageIcon(id)}<span>${label}</span>${gate ? `<span class="difficulty-lock">${voyageIcon("lock")}</span>` : ""}</button>`;
  }).join("") : view.port === "rifts" ? ["普通裂隙","噩梦回响"].map((label, index) => `<button type="button" class="difficulty-tab ${view.rift === index ? "active" : ""}" data-voy-rift="${index}" aria-pressed="${view.rift === index}">${label}</button>`).join("") : `<span class="voy-port-label">定向补给 · 北京零点换日</span>${Store.profile?.market ? '<button type="button" class="difficulty-tab" onclick="openGameMarket(\'dungeon\')">副本商店 ›</button>' : ""}`;
  const chestPanel = story ? voyageChestPanel(chests,total,maxStars) : `<section class="voy-legend"><strong>${view.port === "resources" ? "补给清单" : "裂隙图谱"}</strong><span>${view.port === "resources" ? "每港独立计次 · 胜利取得指定物资" : `已突破 ${ids.filter(id=>SAVE.cleared[id]).length} / ${ids.length} 道裂隙`}</span></section>`;
  const arrows = story ? `<nav class="map-chapter-controls" aria-label="切换章节">${view.chapter + 1 < book.chapters.length ? `<button type="button" class="chapter-step chapter-step-next" data-voy-step="1" title="下一章 · ${esc(book.chapters[view.chapter+1].name)}" aria-label="下一章">${voyageIcon("next")}</button>` : ""}${view.chapter ? `<button type="button" class="chapter-step chapter-step-prev" data-voy-step="-1" title="上一章" aria-label="上一章">${voyageIcon("back")}</button>` : ""}</nav>` : "";
  const backLabel = (typeof materialReturnLabel === "function" && materialReturnLabel()) || "返回星霜港";
  document.body.dataset.voyage = "open";
  mount.hidden = false;
  mount.dataset.region = context.region;
  if(view.port==='resources'){
    mount.innerHTML=voyageResourceMenu(context);mount.onclick=voyageClickMap;bindVoyageMenu(mount);window.UI?.enhanceContainer?.(mount);updateStageRunLimits();return true;
  }
  mount.innerHTML = `<section class="map-panel" aria-label="副本地图"><div class="map-scroll"><div id="seaMap" class="sea-map" tabindex="-1" role="group" aria-label="${esc(title)}关卡">${voyageChart(context)}</div></div>
    <button class="map-back" type="button" data-voy-home aria-label="${esc(backLabel)}" title="${esc(backLabel)}">${voyageIcon("back")}</button>
    <div class="map-status"><details class="voy-port-menu"><summary class="map-pill voy-heading" title="切换副本分类">${voyageIcon("story")}<span><b>${esc(title)} ▾</b><small>${VOYAGE_PORTS[view.port]} · ${story ? VOYAGE_MODES[view.mode] : esc(caption)}</small></span></summary><nav aria-label="副本分类">${Object.entries(VOYAGE_PORTS).map(([id,label]) => `<button type="button" data-voy-port="${id}" aria-pressed="${view.port === id}">${label}</button>`).join("")}${typeof harborDutyTabs === "function" ? Object.entries(harborDutyTabs()).map(([id,label]) => `<button type="button" data-voy-duty="${id}">港务 · ${label}</button>`).join("") : ""}</nav></details>${story ? `<span class="map-star-count">${voyageIcon("star")}${total}<small> / ${maxStars}</small></span>` : ""}</div>
    <div id="wallet" class="wallet-bar" aria-label="副本资源">${[["gold","金币",SAVE.gold],["token","代币",SAVE.token]].map(([id,label,value]) => `<span class="wallet-item" aria-label="${label} ${esc(value)}">${voyageIcon(id)}<span class="resource-name">${label}</span><b>${esc(expeditionBalance(value))}</b></span>`).join("")}<span class="wallet-item" aria-label="体力 ${esc(SAVE.stamina)} / ${esc(SAVE.staminaMax)}">${voyageIcon("stamina")}<span class="resource-name">体力</span><b>${esc(SAVE.stamina)}<small> / ${esc(SAVE.staminaMax)}</small></b><button type="button" class="wallet-plus" data-voy-stamina aria-label="补充体力" title="前往时段体力补给">+</button></span></div>
    ${arrows}<div class="map-bottom-layer"><nav id="difficultyNav" class="difficulty-nav" aria-label="关卡难度">${tabs}</nav>${chestPanel}</div><span class="voy-status" role="status"></span></section>`;
  VoyageMap.drawRoutes(mount);
  mount.onclick = voyageClickMap;
  window.UI?.enhanceContainer?.(mount);
  updateStageRunLimits();
  return true;
}

function voyageClickMap(event) {
  const button = event.target.closest("button");
  if (!button || !requireGame()) return;
  const data = button.dataset, context = voyageContext();
  if (!context) return renderStage();
  if (data.voyDuty && typeof openHarborDuty === "function") { const menu=button.closest("details"); if(menu)menu.open=false; return openHarborDuty(data.voyDuty); }
  if ('resourceHelp' in data) return showModal('<h3>副本帮助</h3><p>左右滑动选择副本。进入后选择等级，可查看奖励和剩余次数。同类副本共用挑战次数，每日北京时间零点刷新。达到船长等级并通过前一档即可挑战下一档，三星通关后可扫荡支持的关卡。</p>');
  if (data.resourceScroll) {
    const rail = document.querySelector('#voyage-map .menu-grid');
    if (rail) rail.scrollLeft += Number(data.resourceScroll) * rail.clientWidth * .8;
    return;
  }
  if (data.tierDetail || data.tierSweep) {
    context.view.selected = data.tierDetail || data.tierSweep;
    voyageDetail(context.view.selected);
    if (data.tierSweep) document.querySelector('[data-voy-toggle]')?.click();
    return;
  }
  if (data.voyPoint && context.view.resourceMenu === 'tiers' && context.view.port === 'resources') {
    context.view.selected = data.voyPoint;
    renderVoyage();
    document.querySelector('.sea-level[aria-pressed="true"]')?.focus({preventScroll:true});
    return;
  }
  if(data.resourceGroup&&voyageDailyGroups().some(group=>group.id===data.resourceGroup)){context.view.resourceGroup=data.resourceGroup;context.view.resourceMenu='tiers';return renderVoyage();}
  if(data.resourcePage){context.view.resourceMenu=data.resourcePage;return renderVoyage();}
  if(data.resourceNav){
    if(data.resourceNav==='whale')return nav('page-whale');
    if(data.resourceNav==='dungeon-shop')return openGameMarket('dungeon');
    if(data.resourceNav==='adventure-shop'){nav('page-adventure');return document.querySelector('[data-adv="shop"]')?.click();}
    if(data.resourceNav==='tower-shop'){nav('page-tower');towerUI.tab='shop';return;}
    return nav(data.resourceNav==='tower'?'page-tower':'page-adventure');
  }
  if ("voyHome" in data) return typeof materialReturnLabel === "function" && materialReturnLabel() ? returnToMaterialWorkshop() : nav("page-home");
  if ("voyStamina" in data) return nav("page-captain");
  if (data.voyPort) return openVoyage(data.voyPort);
  if (data.voyPoint) { context.view.selected = data.voyPoint; if(context.view.port!=='resources')renderVoyage(); return voyageDetail(data.voyPoint); }
  if (data.voyChest) return voyageChest(data.voyChest);
  if (data.voyMode && Object.hasOwn(VOYAGE_MODES, data.voyMode)) context.view.mode = data.voyMode;
  if (data.voyRift === "0" || data.voyRift === "1") context.view.rift = Number(data.voyRift);
  if (data.voyStep) {
    const to = context.view.chapter + Number(data.voyStep), next = context.book.chapters[to];
    if (!next) return;
    const gate = voyageGate(voyageStage(next.routes[context.view.mode][0]));
    if (gate && to > context.view.chapter) {
      const notice = document.querySelector("#voyage-map .voy-status");
      if (notice.dataset.voyDayStatus) return;
      notice.textContent = `下一章需${gate}`;
      clearTimeout(voyageNoticeTimer);
      voyageNoticeTimer = setTimeout(() => { notice.textContent = ""; }, 3500);
      return;
    }
    context.view.chapter = to;
  }
  renderVoyage();
  const group = ["voyMode", "voyRift", "voyStep"].find(key => key in data);
  if (group) Array.from(document.querySelectorAll("#voyage-map button")).find(candidate => candidate.dataset[group] === data[group])?.focus();
}

function voyageRemaining(point) {
  return point.daily_limit ? Math.max(0, voyageAttemptLimit(point) - (SAVE.daily.voyage_attempts?.[point.attempt_key||point.id] || 0)) : null;
}

function voyageAttemptLimit(point) {
  const packs = SAVE.daily.voyage_purchases?.[point.id] || 0;
  return point.daily_limit + packs * (Store.profile.voyage.attempt_pack_size || 0);
}

function voyageAffordable(point) {
  return Math.max(0, Math.min(Math.floor(SAVE.stamina / point.cost), voyageRemaining(point) ?? Infinity));
}

function voyageBurstRoom() {
  const rules = Store.profile?.run_rules, activity = SAVE.activity;
  const limit = rules?.burst_limit || 3;
  if (!activity?.window_started_at || Store.serverNow() - activity.window_started_at >= rules?.burst_window_sec * 1000 || activity.starts >= limit) return limit;
  return Math.max(0, limit - activity.starts);
}

function voyageSweepCredit(point) {
  const profile = Store.profile, rules = profile?.captain_rules;
  const tasks = rules?.tasks?.filter(task => task.points > 0 && (task.id === 'voyage' || point.kind === 'resources' && task.id === 'supplies')) || [];
  const patrol = tasks.length && rules.chests?.length ? `每次扫荡计入每日任务${tasks.map(task => `「${esc(task.name)}」`).join('、')}。` : '';
  const contract = point.kind === "resources" ? "资源航线不计限期委托。" : profile?.dispatch?.sweep_reports === true ? "已签主线委托时，服务器按当前编队逐场核验战斗结果；符合条款才计数，不凭历史三星计数。" : "当前服务器未提供扫荡委托战果，请手动出战。";
  return contract + patrol;
}

function voyageContractStopControl(point) {
  const contract=SAVE.daily?.dispatch?.contract;
  if (!Store.profile?.dispatch?.contracts_v2 || !Store.profile.dispatch.sweep_reports || point.kind==='resources' || !contract || contract.claimed || contract.progress >= (contract.rule?.target || Store.profile.dispatch.contracts.find(c=>c.id===contract.id)?.target)) return '';
  return '<label class="dp-note"><input type="checkbox" data-voy-contract-stop checked> 密约达成即止</label><p>按最多场次检查体力；达成后只结算实际执行场次。关闭后整批扣费并发放整批物资。</p>';
}

function voyageSweepPanel(point, best, drops) {
  if (!(point.sweep_enabled ?? point.sweep_prize?.length)) return null;
  const batch = point.sweep_enabled && !['hard','nightmare'].includes(point.kind);
  const rewards = point.sweep_enabled ? drops : voyagePrizes([...(point.sweep_prize || []),...(point.card_shard_drops || [])]);
  const presets = batch ? [1,3,'max'] : [1,3];
  return {
    toggle:`<button type="button" class="sea-btn blue" data-voy-toggle aria-controls="voy-sweep-options" aria-expanded="false"><span>${best < 3 ? voyageIcon('lock') : ''} 扫荡 ▾</span></button>`,
    panel:`<section id="voy-sweep-options" class="voy-sweep" hidden>
      <h4>扫荡设置</h4><div class="voy-sweep-buttons">${presets.map(n => `<button type="button" data-voy-sweep="${n}"></button>`).join('')}</div>
      <div class="sea-total"><div><button type="button" data-count="-1" aria-label="减少次数">−</button><output>1</output><button type="button" data-count="1" aria-label="增加次数">＋</button></div>
        总消耗 <i class="sea-icon si-bolt"></i><b></b></div>
      <h4>预计奖励</h4>${stageRewardRail(rewards,'预计奖励')}
      <div class="sea-notes"><small role="status" data-voy-sweep-status></small><button type="button" data-voy-cancel hidden>停止后续扫荡</button>
        ${voyageContractStopControl(point)}<details data-voy-receipt hidden><summary>本次扫荡结算明细</summary><p></p></details>
        <details><summary>扫荡说明</summary><p>${voyageSweepCredit(point)}实际奖励以结算为准。</p></details></div>
      <div class="sea-actions"><button type="button" class="sea-btn blue" data-sweep-back>返回</button>
        <button type="button" class="sea-btn" data-sweep-confirm><i class="sea-icon si-bolt"></i>确认扫荡</button></div></section>`
  };
}

function voyageSweepPreview(detail, point, deny) {
  const panel = detail.querySelector('.voy-sweep');
  const batch = !!panel.querySelector('[data-voy-sweep="max"]');
  const limit = batch ? voyageAffordable(point) : Math.min(3, voyageBurstRoom(), voyageAffordable(point));
  const busy = !!(deny || Store.mutationBusy || detail.dataset.sweeping);
  const count = Number(panel.dataset.sweepCount || 1);
  const valid = n => n > 0 && n <= limit && (batch || n === 1 || n === 3);
  panel.querySelectorAll('[data-voy-sweep]').forEach(button => {
    const max = button.dataset.voySweep === 'max', n = max ? limit : Number(button.dataset.voySweep);
    button.innerHTML = `${max ? '最多' : ''}${n} 次<small>消耗 ${point.cost*n} 体力</small>`;
    button.disabled = busy || !valid(n);
    button.setAttribute('aria-pressed', String(count === n && (max ? panel.dataset.preset === 'max' : panel.dataset.preset !== 'max')));
  });
  panel.querySelectorAll('button[data-count]').forEach(button => {
    const next = count + Number(button.dataset.count) * (batch ? 1 : 2);
    button.disabled = busy || !valid(next);
  });
  panel.querySelector('[data-sweep-confirm]').disabled = busy || !valid(count);
  panel.querySelector('[data-sweep-back]').disabled = !!detail.dataset.sweeping;
  panel.querySelector('.sea-total output').textContent = count;
  panel.querySelector('.sea-total b').textContent = point.cost * count;
  for (const label of panel.querySelectorAll('.item-count')) {
    label.dataset.base ||= label.textContent;
    const token = label.closest('.item-token');
    label.textContent = label.dataset.base.replace(/\d+(?:\.\d+)?/g, value => String(Number((Number(value) * count).toFixed(6))));
    if (token) token.setAttribute('aria-label', token.getAttribute('aria-label').split(' ×')[0] + ' ×' + label.textContent);
  }
}

function bindVoyageSweep(detail, point) {
  const toggle = detail.querySelector('[data-voy-toggle]'), panel = detail.querySelector('.voy-sweep');
  const select = (count, preset = '') => {
    panel.dataset.sweepCount = count;
    panel.dataset.preset = preset;
    updateStageRunLimits();
  };
  toggle.onclick = () => {
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    select(voyageAffordable(point) >= 3 && voyageBurstRoom() >= 3 ? 3 : 1);
    panel.querySelector('[data-sweep-back]').focus({preventScroll:true});
  };
  panel.querySelector('[data-sweep-back]').onclick = () => {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.focus({preventScroll:true});
  };
  panel.querySelectorAll('[data-voy-sweep]').forEach(button => {
    const preset = button.dataset.voySweep;
    button.onclick = () => select(preset === 'max' ? voyageAffordable(point) : Number(preset), preset);
  });
  const batch = !!panel.querySelector('[data-voy-sweep="max"]');
  panel.querySelectorAll('button[data-count]').forEach(button => {
    button.onclick = () => select(Number(panel.dataset.sweepCount) + Number(button.dataset.count) * (batch ? 1 : 2));
  });
  const confirm = panel.querySelector('[data-sweep-confirm]');
  confirm.onclick = () => voyageSweep(detail, point, confirm, Number(panel.dataset.sweepCount), batch);
  panel.querySelector('[data-voy-cancel]').onclick = () => { detail.dataset.stopSweep = '1'; };
}

function voyagePatrol(point) {
  const pool = point.bellPool || ENEMY_TPL.filter(unit => !unit.boss).map(unit => unit.id);
  const count = Math.max(0, point.waves - Number(!!point.hasBoss)) * point.enemyCount;
  return pool.slice(0, count).map(id => ENEMY_TPL.find(t => t.id === id && !t.boss)).filter(Boolean);
}

function bellDossierEntry(unit, role) {
  return `<article class="bell-entry bell-profile" style="--bell-color:${esc(unit.fxColor)};--bell-accent:${esc(unit.fxAccent)}">
    <div class="bell-art"><img loading="lazy" src="${esc(unit.battleImg)}" alt="${esc(unit.name)}"></div>
    <div><small>${esc(role)} · ${esc(unit.faction || unit.title)}</small><strong>${esc(unit.name)}</strong>
    <p>${esc(unit.lore)}</p>
    ${unit.normalName ? `<p><b>${esc(unit.normalName)}</b> ${esc(unit.normalEffect)}</p>` : ''}
    <p><b>${esc(unit.skillName)}</b> ${esc(unit.effect)}</p></div></article>`;
}

// Show only the encounter issued in the voyage book. Never infer a boss from
// player progress or replace a migration formation with a local preset.
function voyageEncounter(point) {
  const migration = globalThis.MigrationUI?.enemies(point);
  const leader = ENEMY_TPL.find(unit => unit.boss && unit.id === point.bellBoss);
  let roster, headline, tactic;
  if (migration?.length) {
    roster = [...migration].sort((a,b) => Number(b.id === point.mainBoss) - Number(a.id === point.mainBoss) || Number(b.id === point.subBoss) - Number(a.id === point.subBoss));
    headline = point.hasBoss ? roster[0].name + ' · ' + roster[1].name : globalThis.MigrationUI.chapter(point).theme;
    tactic = point.hasBoss ? '双首领共鸣 · 副首领在场时，正首领受到的攻击伤害降低 25%。优先压制后排副首领。' : '';
  } else if (leader) {
    roster = [leader, ...leader.escorts.map(id => ENEMY_TPL.find(unit => unit.id === id))].filter(Boolean);
    headline = leader.name;
    tactic = '首领满怒入场，每名存活随从为它减伤 15%。' + (leader.tactic || '');
  } else if (point.kind === 'story' || point.kind === 'hard' || point.kind === 'nightmare') {
    if (point.hasBoss || point.monsterTeam?.length) return '';
    roster = voyagePatrol(point);
    headline = '第十三声钟';
  } else return '';
  const epilogue = point.id === 'v4s5' && leader?.phase && SAVE.cleared[point.id];
  const story = epilogue
    ? '尾声 · 名册只剩最后一行。灯里抬头喊道，“匙柄街值夜人，弥夜！”钟楼上静了好久，才传来一声很轻的“到”。第十三声钟响了。这一次，天亮了。'
    : point.description || point.desc || '';
  const portraits = roster.map(unit=>`<img src="${esc(unit.img)}" alt="${esc(unit.name)}" loading="lazy">`).join('');
  const details = roster.map(unit=>{
    if (!migration && unit.faction) {
      return bellDossierEntry(unit, unit.boss ? (unit.phase ? '首领Ⅰ' : '首领') : '随从') +
        (unit.phase ? bellDossierEntry(unit.phase, '首领Ⅱ') : '');
    }
    const active = unit.skills?.find(skill=>skill.type==='主动') || unit.skills?.find(skill=>skill.type==='普攻');
    const role = unit.role || (unit.boss ? '首领' : '随从');
    return `<div class="bell-entry"><img loading="lazy" src="${esc(unit.battleImg || unit.img)}" alt="">
      <div><strong>${esc(role)} · ${esc(unit.name)}</strong><p>${esc(unit.lore || unit.mechanic)}</p>
      <p><b>${esc(unit.skillName || active?.name || '')}</b> ${esc(unit.effect || active?.description || active?.text || '')}</p></div></div>`;
  }).join('');
  const patrol = leader && !migration ? voyagePatrol(point) : [];
  return `<section class="bell-intel" aria-label="剧情与敌情">
    ${story ? `<p class="bell-story">${esc(story)}</p>` : ''}
    <details><summary><span class="bell-faces">${portraits}</span><strong>${esc(headline)}</strong><small>敌情</small></summary>
    ${patrol.length ? `<p class="bell-tactic">先遣队 · ${patrol.map(u => esc(u.name)).join('、')}</p>` : ''}
    ${tactic ? `<p class="bell-tactic">${esc(tactic)}</p>` : ''}${details}</details></section>`;
}

function voyageDetail(id) {
  if (window.HarborAccess?.stageOpen?.(id) === false) return;
  const point = voyageStage(id), context = voyageContext();
  if (!point || !context?.ids.includes(id)) return;
  const left = voyageRemaining(point), best = voyageTotal([id]), date = SAVE.daily.date;
  const drops = stageVictoryRewards(point);
  const milestone = (label, achieved, prizes) => prizes?.length ? `<span class="stage-milestone"><small>${label}${achieved ? ' · 已得' : ''}</small>${voyagePrizes(prizes)}</span>` : '';
  const bonuses = context.view.port === 'story' ? milestone('首胜',SAVE.cleared[id],context.book.first_clear) + milestone('首次三星',best === 3,context.book.first_three) : '';
  const sweep = voyageSweepPanel(point,best,drops);
  showModal(stageBriefHTML({
    title:point.name, subtitle:`${point.type} · Lv.${point.enemyLv}`, attributes:`data-voy-detail="${esc(id)}"`,
    badge:`<span class="sea-best" aria-label="历史最佳 ${best} 星">最佳 ${starsHTML(best,13)}</span>
      ${left !== null ? `<span class="voy-attempts"><span data-voy-left></span>${point.attempt_purchase_price ? '<button type="button" data-voy-buy aria-label="购买本关挑战次数">＋</button>' : ''}</span>` : ''}`,
    info:voyageEncounter(point)+stageStarConditions(point), launch:stageLaunchHTML(point,true,sweep), rewards:drops+bonuses,
    note:typeof materialReturnButton === 'function' ? materialReturnButton() : '',
    tools:`${expeditionHeader('航海之旅','onclick="closeModal()"')}
    <nav class="sea-links">${[['captain','任务','compass'],['bag','背包','helm'],['squad','角色','blades'],['home','主菜单','home']].map(([page,label,icon])=>`<button type="button" onclick="closeModal();nav('page-${page}')"><i class="sea-icon si-${icon}"></i>${label}</button>`).join('')}</nav>`
  }));
  const detail = document.querySelector('[data-voy-detail]');
  // Reuse the stage's own landscape when available. The sanctuary has a dedicated wide banner.
  const scene = globalThis.MigrationUI?.scene(point) || point.img;
  if (scene && /^assets\/[\w./-]+\.(webp|png)$/i.test(scene) && !scene.endsWith('d04-forest.webp')) {
    const header = detail.querySelector('header');
    // CSS resolves relative URLs in custom properties against the consuming stylesheet.
    header.style.setProperty('--voy-banner', `url("${new URL(scene, document.baseURI).href}")`);
    header.classList.add('has-scene');
  }
  detail.dataset.voyDay = date;
  detail.dataset.voyEpoch = String(Store.sessionEpoch);
  bindStageChallenge(detail,point,() => voyageCurrentDetail(detail),stageId => { closeModal(); startBattle(stageId); });
  if (sweep) bindVoyageSweep(detail, point);
  const buy = detail.querySelector('[data-voy-buy]');
  if (buy) buy.onclick = () => voyageBuyAttempts(detail, point, buy);
  updateStageRunLimits();
  (detail.querySelector('[data-voy-start]:enabled') || document.querySelector('#modal-box .mb-close'))?.focus({preventScroll:true});
}

function voyageUpdateRunButton(seconds, retry = false) {
  if (!Store.ready() || document.body.dataset.page !== "page-stage" || document.body.dataset.voyage !== "open" || !Store.profile?.voyage) return;
  const dayStatus = voyageDayStatus(retry), mapNotice = document.querySelector("#voyage-map .voy-status");
  if (dayStatus) clearTimeout(voyageNoticeTimer);
  voyageDayNotice(mapNotice, dayStatus);
  const detail = document.querySelector("#modal-mask:not(.hidden) [data-voy-detail]"), button = detail?.querySelector("[data-voy-start]");
  if (!button) return;
  const point = voyageStage(button.dataset.voyStart);
  if (!point || detail.dataset.voyEpoch !== String(Store.sessionEpoch)) { closeModal(); return; }
  if (!dayStatus && detail.dataset.voyDay !== SAVE.daily.date) { voyageDetail(point.id); return; }
  const gate = voyageGate(point);
  const left = voyageRemaining(point), leftLabel = detail.querySelector("[data-voy-left]"), gateNote = detail.querySelector(".voy-gate");
  if (leftLabel) leftLabel.textContent = dayStatus ? "今日次数待同步" : `今日余 ${left}/${voyageAttemptLimit(point)} 次`;
  const reason = dayStatus || (gate ? `解锁条件：${gate}` : left === 0 ? "今日次数已用完，北京时间零点刷新" : seconds ? `连续挑战休整中，${seconds} 秒后可出战` : SAVE.stamina < point.cost ? "体力不足，可回港领取时段补给" : "");
  const formationStatus = stageSquadHold(button.closest('.stage-launch'));
  button.disabled = !!(reason || formationStatus || Store.activeRun || detail.dataset.sweeping);
  const buy = detail.querySelector('[data-voy-buy]');
  if (buy) {
    const bought = SAVE.daily.voyage_purchases?.[point.id] || 0;
    const exhausted = bought >= Store.profile.voyage.attempt_purchase_limit;
    buy.disabled = !!(dayStatus || gate || exhausted || Store.mutationBusy || detail.dataset.sweeping);
    buy.title = exhausted ? '本关今日购买已达上限' : `购买 ${Store.profile.voyage.attempt_pack_size} 次 · ${point.attempt_purchase_price*(bought+1)} 代币`;
  }
  voyageDayNotice(gateNote, dayStatus);
  if (!dayStatus) gateNote.textContent = reason || formationStatus || (Store.activeRun ? '请先结算进行中的战斗' : '');
  const sweepStatus = detail.querySelector("[data-voy-sweep-status]");
  if (sweepStatus) {
    const locked = voyageTotal([point.id]) < 3;
    const toggle = detail.querySelector('[data-voy-toggle]');
    if (toggle.disabled !== locked) toggle.firstElementChild.innerHTML = `${locked ? voyageIcon('lock') : ''} 扫荡 ▾`;
    toggle.disabled = locked;
    toggle.title = locked ? '本关取得三星后解锁扫荡' : '选择扫荡次数';
    const deny = dayStatus || (locked ? toggle.title : Store.activeRun ? "请先结算进行中的战斗" : reason);
    voyageSweepPreview(detail, point, deny);
    if (!detail.dataset.sweeping) {
      const restAhead = Number(detail.querySelector('.voy-sweep').dataset.sweepCount) > voyageBurstRoom();
      sweepStatus.textContent = deny || (restAhead ? `本轮可扫荡 ${voyageBurstRoom()} 次，按体力扫荡将在休整后继续。` : '');
    }
  }
}

async function voyageBuyAttempts(detail, point, button) {
  if (!voyageCurrentDetail(detail) || button.disabled || Store.mutationBusy) return;
  const book = Store.profile.voyage, ordinal = (SAVE.daily.voyage_purchases?.[point.id] || 0) + 1;
  const price = ordinal * point.attempt_purchase_price;
  if (SAVE.token < price) return toast(`需要 ${price} 代币，当前有 ${SAVE.token}`);
  if (!window.confirm(`花费 ${price} 代币，为「${point.name}」增加 ${book.attempt_pack_size} 次挑战？这是本关今日第 ${ordinal}/${book.attempt_purchase_limit} 次购买。`)) return;
  button.disabled = true;
  const result = await Store.mutate('voyage_attempt_buy', {item_id:point.id, count:ordinal, choice:detail.dataset.voyDay});
  if (!voyageCurrentDetail(detail)) return;
  if (result) { renderTopbar(); renderStage(); toast(result.drops?.join(' · ') || '挑战次数已增加'); }
  else { await Store.refresh(); if (!voyageCurrentDetail(detail)) return; }
  updateStageRunLimits();
}

async function voyageSweep(detail, point, button, target, dynamic) {
  if (!requireGame() || !voyageCurrentDetail(detail) || button.disabled || detail.dataset.sweeping || Store.mutationBusy) return;
  updateStageRunLimits();
  if (button.disabled || !Number.isInteger(target) || target < 1 || target > voyageAffordable(point) || !dynamic && ![1,3].includes(target)) return;
  if (button.closest('.voy-sweep').hidden) return;
  const stop = detail.querySelector('[data-voy-contract-stop]')?.checked;
  const status = detail.querySelector('[data-voy-sweep-status]'), cancel = detail.querySelector('[data-voy-cancel]');
  const breakdown = detail.querySelector('[data-voy-receipt]'), drops = new Map();
  let done = 0;
  detail.dataset.sweeping = '1';
  cancel.hidden = !dynamic || target <= voyageBurstRoom();
  try {
    updateStageRunLimits();
    while (done < target && voyageCurrentDetail(detail) && !detail.dataset.stopSweep) {
      const seconds = gameRestSeconds();
      if (seconds) {
        if (!dynamic || !done) break;
        status.textContent = `已扫荡 ${done}/${target} 次，休整 ${seconds} 秒后继续`;
        await new Promise(resolve => setTimeout(resolve, 1000));
        continue;
      }
      const count = dynamic ? Math.min(target-done, voyageAffordable(point), voyageBurstRoom()) : target;
      if (count < 1 || Store.activeRun || Store.mutationBusy) break;
      status.textContent = `正在扫荡 · ${done}/${target}`;
      const receipt = await Store.mutate('voyage_sweep', {item_id:point.id, count, choice:detail.dataset.voyDay, ...(stop === undefined ? {} : {stop_on_contract:stop})});
      if (!receipt || !voyageCurrentDetail(detail)) break;
      done += receipt.sweep?.count ?? count;
      for (const drop of receipt.drops || []) drops.set(drop, (drops.get(drop) || 0) + 1);
      breakdown.querySelector('summary').textContent = `本次扫荡结算明细（${done} 次）`;
      breakdown.querySelector('p').textContent = Array.from(drops, ([drop, times]) => times > 1 ? `${drop}（${times} 次）` : drop).join(' · ');
      breakdown.hidden = !drops.size;
      renderTopbar(); renderStage();
      if (!receipt.sweep || receipt.sweep.count < count || stop && !voyageContractStopControl(point)) break;
    }
  } finally {
    delete detail.dataset.sweeping; delete detail.dataset.stopSweep;
    if (voyageCurrentDetail(detail)) {
      const panel = detail.querySelector('.voy-sweep');
      if (done) { panel.dataset.preset = ''; panel.dataset.sweepCount = '1'; }
      cancel.hidden = true; updateStageRunLimits();
      if (done) toast(`「${point.name}」已扫荡 ${done} 次`);
    }
  }
}

function voyageChest(id) {
  const context = voyageContext(), chest = context?.chests.find(candidate => candidate.id === id);
  if (!chest) return;
  const stars = voyageTotal(context.ids), claimed = !!SAVE.voyage_claims?.[id], epoch = Store.sessionEpoch;
  showModal(`<h3>${esc(context.title)} · ${chest.stars} 星宝箱</h3><article class="voy-detail sea-chest" data-voy-chest-detail="${esc(id)}">
    <strong>✦　${esc(context.title)} · ${chest.stars} 星宝箱　✦</strong>
    <div class="sea-treasure"></div><span><i class="sea-icon si-star"></i> ${stars} / ${context.ids.length*3}</span>
    <div class="sea-loot">${voyagePrizes(chest.prize)}</div><p>${esc(VOYAGE_MODES[context.view.mode])} · 每档宝箱仅可领取一次</p>
    <button class="sea-btn" type="button" data-voy-claim ${claimed || stars < chest.stars ? 'disabled' : ''}>${claimed ? '已领取' : stars < chest.stars ? `还差 ${chest.stars - stars} 星` : '领取奖励'}</button></article>`);
  const button = document.querySelector("[data-voy-claim]");
  button.onclick = async () => {
    if (button.disabled || !Store.ready() || epoch !== Store.sessionEpoch || document.body.dataset.page !== "page-stage" || button !== document.querySelector("#modal-mask:not(.hidden) [data-voy-claim]")) return;
    button.disabled = true;
    const result = await Store.mutate("voyage_chest", {item_id:id});
    if (epoch !== Store.sessionEpoch || !Store.ready()) return;
    if (result) {
      if (button.isConnected) closeModal();
      if (document.body.dataset.page === "page-stage") renderStage();
      renderTopbar(); toast((result.drops || []).join(" · ") || "副本星级奖励已到账");
    } else if (button.isConnected) button.disabled = false;
  };
  document.querySelector("#modal-box .mb-close")?.focus();
}

function voyageResultSummary(id, result) {
  const book = Store.profile?.voyage;
  if (!book || !result.win || !result.save?.stars) return "";
  for (const chapter of book.chapters) {
    for (const [mode, ids] of Object.entries(chapter.routes)) {
      if (!ids.includes(id)) continue;
      const total = voyageTotal(ids, result.save), ready = chapter.chests[mode].filter(chest => total >= chest.stars && !result.save.voyage_claims?.[chest.id]);
      return `<p class="voy-result">${esc(chapter.name)} · ${esc(VOYAGE_MODES[mode])} ${total}/${ids.length*3} ★${ready.length ? ` · ${ready.length} 档星箱可领` : ""}</p>`;
    }
  }
  return "";
}

window.addEventListener("resize", () => {
  const rail = document.querySelector('#voyage-map .menu-grid');
  if (rail && document.body.dataset.page === 'page-stage') rail.onscroll?.();
  const world = document.querySelector("#voyage-map .voyage-world");
  if (world && document.body.dataset.page === "page-stage" && Store.ready() && world.dataset.layout !== VoyageMap.detectLayout()) renderStage();
});

document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || document.body.dataset.page !== "page-stage" || document.getElementById("modal-mask")?.classList.contains("hidden")) return;
  const prep = document.querySelector('[data-voy-detail] [data-stage-prep]:not([hidden]) [data-stage-back]');
  if (prep) return prep.click();
  const sweep = document.querySelector('[data-voy-detail] .voy-sweep:not([hidden]) [data-sweep-back]');
  if (sweep && !sweep.disabled) return sweep.click();
  const point = document.querySelector("[data-voy-detail]")?.dataset.voyDetail, chest = document.querySelector("[data-voy-chest-detail]")?.dataset.voyChestDetail;
  if (!point && !chest) return;
  closeModal();
  if (point) Array.from(document.querySelectorAll("[data-voy-point]")).find(button => button.dataset.voyPoint === point)?.focus();
  if (chest) Array.from(document.querySelectorAll("[data-voy-chest]")).find(button => button.dataset.voyChest === chest)?.focus();
});
