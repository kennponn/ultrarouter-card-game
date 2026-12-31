/* Weekly expedition, boss and both server-saved formations. */
const Expedition = (() => {
  const routes = {
    assault: ['破阵', '攻击 +12%', 'expedition/swords'],
    bastion: ['守御', '生命 +12%', 'expedition/shield'],
    fortune: ['寻宝', '金币与代币 +25%', 'expedition/chest'],
  };
  const modes = ['expedition','weekly_boss'];
  const art = name => `<img class="ex-icon" src="assets/ui/module-replica/${name}.webp" alt="">`;
  const button = (label,action,kind = 'blue',attributes = '') => `<button type="button" class="sea-btn ${kind}" onclick="${action}" ${attributes}>${label}</button>`;
  const active = () => document.body.dataset.page === 'page-modes' && Store.ready();
  const page = () => document.getElementById('modes-body');
  let view = 'home', mode = modes[0], from = 'home', bondsFrom = 'home', pending = false;

  function state() {
    const exp = SAVE.expedition || {}, boss = SAVE.weekly_boss || {};
    const floor = Math.min(exp.floor || 1,10), left = Math.max(3 - (boss.attempts || 0),0);
    const enemy = ENEMY_TPL.find(unit => unit.id === 'eclipse-colossus');
    return {exp,boss,floor,left,enemy,element:ELEM[boss.element]?.name || '元素'};
  }
  function entry(id) {
    const {exp,boss,floor,left} = state(), weekly = id === 'weekly_boss';
    const cost = weekly ? GACHA_RUN_MODES.weekly_boss.cost : 12 + floor;
    const blocked = weekly && boss.cleared ? '本周首领已击败' : weekly && !left ? '本周次数用完'
      : !weekly && exp.floor > 10 ? '本周已通关' : SAVE.stamina < cost ? '体力不足' : '';
    return {cost,weekly,blocked,needsRoute:!weekly && !Object.hasOwn(routes,exp.route),
      label:weekly ? '挑战首领' : `挑战第${floor}层`};
  }
  function challenge(id,compact = false) {
    const {cost,weekly,blocked,needsRoute,label} = entry(id);
    const caption = blocked || (compact ? label : `${label} · ${cost}体力`);
    const lead = compact || blocked ? '' : art(view === 'overview' || view === 'intel' && weekly ? 'voyage/blades' : 'voyage/bolt');
    return button(lead + caption,`startModeRun('${id}')`,`ex-start ${!weekly && view === 'intel' ? 'blue' : ''}`,
      `data-challenge="${id}" ${blocked ? 'disabled' : ''} ${needsRoute ? 'title="挑战前请先选择本层路线"' : ''}`);
  }
  function choices({exp},full = false) {
    return `<div role="group" aria-label="远征路线" class="ex-routes">${Object.entries(routes).map(([id,[name,effect,image]])=>
      `<button type="button" data-route="${id}" aria-pressed="${id === exp.route}" aria-label="${name}路线 · ${effect}" title="${effect}" onclick="chooseExpeditionRoute('${id}')" ${exp.floor > 10 ? 'disabled':''}>
        ${art(image)}<b>${name}${full ? '路线' : ''}</b>${full ? `<small>${effect}</small>` : ''}</button>`).join('')}</div>`;
  }
  function rewards(full = false) {
    return `<div class="ex-rewards">${full ? '<strong>击败奖励</strong>' : ''}
      <span>${itemIcon('gold')}${full ? '×':'金币 +'}${formatCurrency(500 * GAME_GOLD_UNIT)}</span>
      <span>${itemIcon('mat_ssr')}${full ? '' : '星屑 '}×8</span></div>`;
  }
  function elementBadge({boss,element}) {
    return `<span class="ex-element">${crewElement({elem:boss.element})}${esc(element)}系</span>`;
  }
  function home(data) {
    const {exp,boss,floor,enemy} = data, market = Store.profile?.market;
    const reward = market && market.expedition_base + market.expedition_per_floor * floor;
    return `<header class="ex-top">
      ${button('‹　返回','navigateBackFromSubpage()','ivory')}
      <h2>${art('voyage/compass')}远征与协作</h2>
      <button onclick="nav('page-captain')" title="补充体力">${art('voyage/bolt')}${SAVE.stamina}/${SAVE.staminaMax} ＋</button>
      <span>${art('voyage/coin')}<b data-sea-balance="gold">${expeditionBalance(SAVE.gold)}</b></span>
      <span>${art('voyage/gem')}<b data-sea-balance="token">${expeditionBalance(SAVE.token)}</b></span>
      <button onclick="refreshModes()" title="刷新玩法与公会" aria-label="刷新玩法与公会">↻</button>
      <button onclick="openCurrentPageRules(this)">? 规则</button>
      ${market ? `<button onclick="openGameMarket('expedition')" title="远征币 ${formatCurrency(SAVE.mats?.expedition_coin || 0)}"><img class="ex-icon" src="assets/ui/items/expedition_coin.webp" alt="">远征商店</button>` : ''}
    </header>
    <div class="ex-pair">
      <article class="ex-sheet ex-gate">
        <h3>✦ 星穹远征 ✦</h3>
        <div class="ex-progress"><span>第 <b>${floor}</b> / 10 层</span><span>${art('arena/cup')} 本周最高 ${exp.best || 0} 层</span>
          ${Number.isFinite(reward) && exp.floor <= 10 ? `<span><img class="ex-icon" src="assets/ui/items/expedition_coin.webp" alt=""> 本层 ${reward} 远征币</span>` : ''}</div>
        ${choices(data)}${challenge('expedition')}
      </article>
      <article class="ex-sheet ex-giant"><h3>${esc(enemy.name)}</h3>${elementBadge(data)}
        <span class="ex-attempts">${art('voyage/blades')} 本周 ${boss.attempts || 0} / 3</span>
        ${button(art('harbor/lens')+' 查看敌情',"Expedition.open('intel')",'ivory ex-more')}
        ${rewards()}${challenge('weekly_boss')}
      </article>
    </div>
    <footer class="ex-nav">${[['crew','调整编队','formation'],['links','队伍羁绊','bonds'],['north','推荐阵容','overview']].map(([img,label,target])=>
      button(art('expedition/'+img)+label,`Expedition.open('${target}')`,'ivory')).join('')}</footer>`;
  }
  function intel(data) {
    const {enemy,boss} = data;
    const effect = esc(enemy.effect).replace(/([0-9]+%)/g,'<em>$1</em>');
    return `${header('远征与协作')}
      <div class="ex-chart"><svg viewBox="0 0 800 600" preserveAspectRatio="none" aria-hidden="true"><path d="M215 165 Q630 90 618 288 T223 485 Q132 426 215 165Z" fill="none" stroke="white" stroke-width="6" stroke-dasharray="14 13"/></svg>${choices(data,true)}</div>
      <article class="ex-enemy"><h3>${esc(enemy.name)}<button onclick="Expedition.back()" aria-label="收起敌情">⌃</button></h3>${elementBadge(data)}
        <details><summary>本周最高伤害 ${(boss.best_damage || 0).toLocaleString('zh-CN')}</summary>${esc(enemy.lore)}</details>
        <div class="ex-skill">${art('expedition/skill')}<strong>${esc(enemy.skillName)}</strong><span>${effect}</span></div>
        <p>⚠　${esc(enemy.tactic)}</p>${rewards(true)}</article>
      <footer class="ex-actions">${button(art('expedition/crew')+'编队',"Expedition.open('formation','weekly_boss')")}${modes.map(id=>challenge(id)).join('')}</footer>`;
  }
  function header(title,help = false) {
    return expeditionHeader(title,'onclick="Expedition.back()"','',help ? '<button onclick="openCurrentPageRules(this)" aria-label="规则">?</button>' : '');
  }
  function summary(id) {
    const ids = modeSquadIds(id), power = ids.every(key=>SAVE.card_power?.[key]) ? ids.reduce((sum,key)=>sum+modeCrewPower(key),0).toLocaleString('zh-CN') : '—';
    return `<div class="ex-power">${art('voyage/blades')} 已上阵 ${ids.length}/6　战力 <b>${power}</b></div>
      ${button('调整阵容 »',`Expedition.open('formation','${id}')`)}`;
  }
  function overview({floor,element,left}) {
    return `${header('推荐阵容全览',true)}<div class="ex-pair">${modes.map(id=>{
      const boss = id === 'weekly_boss';
      return `<article class="ex-preview"><div class="ex-sheet"><h3>${art('voyage/compass')} ${boss ? '每周首领 · '+esc(element)+'系' : '星穹远征 · 第'+floor+'层'}</h3>
        <div class="ex-preview-board sea-formation"><div class="mode-slots">${modeCrewSlots(id,true)}</div></div>
        <div>${summary(id)}</div></div>${challenge(id)}${boss ? `<span>剩余${left}次</span>` : ''}</article>`;
    }).join('')}</div>`;
  }
  function formation({floor,left}) {
    const {weekly,cost} = entry(mode);
    return `${header('远征与协作 · 出战编队')}<div class="ex-tabs">${modes.map((id,i)=>button(i?'每周首领':'星穹远征',`Expedition.open('formation','${id}')`,mode===id?'blue':'ivory',`aria-pressed="${mode===id}"`)).join('')}</div>
      ${modeSquadPanel(mode)}
      <footer class="ex-actions">${button('⌄ 队伍羁绊',"Expedition.open('bonds')",'ivory')}
        <span>${art('voyage/bolt')}${weekly ? '剩余'+left+'次' : '第'+floor+'层'} | 消耗${cost}体力</span>${challenge(mode,true)}</footer>`;
  }
  function face(girl,full) {
    return `<span class="ex-face"><img src="${esc(girl.img)}" alt="${esc(girl.name)}">
      ${full ? `${crewElement(girl)}<small>Lv.${SAVE.girls[girl.id]?.level || 1}</small>` : ''}</span>`;
  }
  function bonds() {
    const ids = modeSquadIds(mode), groups = squadBondGroups(ids);
    const cards = groups.map(({name,effect,element,members,stat})=>{
      const banner = ['fire','water'].includes(element) ? element : 'harmony';
      return `<article class="ex-sheet"><div style="background-image:url('assets/ui/module-replica/expedition/${banner}.webp')">${element && banner==='harmony' ? crewElement({elem:element}) : ''}</div>
        <strong>${esc(name)}</strong><div>${members.map(g=>face(g,false)).join('')}</div>
        <b>${art('marina/'+stat)}${esc(effect)}</b></article>`;
    }).join('');
    return `${header('远征与协作 · 队伍羁绊')}<div class="ex-team ex-sheet">${ids.map(id=>face(GIRLS_BY_ID.get(id),true)).join('')}</div>
      <div class="ex-team-stats">${summary(mode)}</div>
      <div class="ex-resonance">${cards || `<p class="ex-sheet">${squadBondLabels(ids)[0]}<br>四种元素齐备触发四象协奏</p>`}</div>
      <p class="ex-caption">✦　羁绊加成计入战斗与战力　✦</p>
      <footer class="ex-actions">${button(art('cultivation/archive')+'战果与公会令',"nav('page-guildwar')")}${button(art('cultivation/stats')+'成长中心',"nav('page-growth')",'gold')}</footer>`;
  }
  function draw() {
    if (!active()) return;
    page().dataset.ex = view;
    const wbBanner = view === 'home' && typeof worldBossBannerCard === 'function' ? worldBossBannerCard() : '';
    page().innerHTML = wbBanner + {home,intel,formation,overview,bonds}[view](state());
  }
  function open(next,id=mode) {
    if (!active() || !modes.includes(id)) return;
    if (modeSquadUI.busy || pending) return toast('正在保存，请稍候');
    if (next === 'formation') {
      if (view !== 'formation' && view !== 'bonds') from = view;
      delete modeSquadUI.selection[id];
    }
    if (next === 'bonds') bondsFrom = view;
    if (next === 'home') id = modes[0];
    view = next; mode = id; draw();
  }
  function back() { open(view==='formation' ? from : view==='bonds' ? bondsFrom : 'home'); }
  function homePage() {
    view = from = bondsFrom = 'home'; mode = modes[0]; draw();
  }
  async function choose(route) {
    if (!active() || pending || !Object.hasOwn(routes,route) || state().exp.floor > 10) return;
    const epoch = Store.sessionEpoch;
    pending = true;
    try {
      const result = await Store.mutate('expedition_route',{item_id:route});
      if (result && epoch === Store.sessionEpoch && active()) draw();
    } finally { pending = false; }
  }
  function start(id,confirm = false) {
    if (!active() || battleRunning || !modes.includes(id)) return;
    if (pending || modeSquadUI.busy || Store.mutationBusy) return toast('正在保存，请稍候');
    const {cost,weekly,blocked,needsRoute} = entry(id);
    if (blocked) return toast(blocked);
    if (needsRoute) { open('intel'); return toast('先选择本层路线'); }
    if (confirm) { closeModal(); return startBattle(id); }
    showModal(`<h3>${esc(GACHA_RUN_MODES[id].name)}</h3><section class="ex-confirm" data-ex-run="${id}">
      <div class="ex-scene">${weekly ? '' : `<strong>✦　第${state().floor}层　✦</strong>`}</div>
      <div class="ex-warning">${weekly ? `<strong>${art('voyage/blades')} 首领 Lv.42</strong><small>每周最多3次</small>` : ''}
      <strong>${art('voyage/bolt')} 消耗 <b>${cost}</b> 体力</strong><span>⚠　${weekly ? '撤退也计入次数' : '失败保留层数，<br>体力仍会消耗'}</span></div>
      <footer>${button(art('voyage/helm')+'返回','closeModal()')}${button(art('voyage/helm')+'确认挑战',`Expedition.start('${id}',true)`,'gold')}</footer></section>`);
  }
  async function refresh() {
    if (!Store.ready()) return;
    const epoch = Store.sessionEpoch;
    const data = typeof Store.refreshIfStale === "function"
      ? await Store.refreshIfStale(30000)
      : await Store.refresh();
    if (!data || epoch !== Store.sessionEpoch || !Store.ready()) return;
    renderTopbar(); draw();
  }
  return {open,back,homePage,choose,start,refresh,entry};
})();
function startModeRun(id) { return Expedition.start(id); }
function chooseExpeditionRoute(route) { return Expedition.choose(route); }
function refreshModes() { return Expedition.refresh(); }
