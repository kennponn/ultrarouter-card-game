/* 服务端在档案内下发等级表。显示状态不参与服务端判定。 */
(() => {
  function feature(key) {
    if (key === "awakening" || key === "secondary") return false;
    const level = Store.profile?.feature_levels?.[key];
    return !level || (SAVE?.captain?.level || 1) >= level;
  }
  const types={contract_mark:"growth",training_ink:"training",forge_ore:"weapon",mat_r:"overview",mat_sr:"overview",mat_ssr:"overview",marks:'growth',permits:'gacha',multi:'multi',skill_credit:'skills',break_seal:'training',weapon_core:'weaponAwake',iv_solvent:'individual',gear_material_box:'weapon',limited_ticket:'world',arena_coin:'arena',trial_coin:'tower',adventure_coin:'adventure',expedition_coin:'modes'};
  const prefixes={keepsake:"carry",carry:"carry",break:"training",essence:"sigil",gem:'gems',chip:'chips',curio:'curios',sigil:'sigil',rune:'rune',potential:'potential',effort:'effort',gear:'weapon',awakening:'weaponAwake'};
  Object.assign(types, {red_tri_choice:'curios', purple_tri_choice:'curios', stellar_core:'gearStar', route_badge:'carry',
    key:'cases', ember:'cases', echo:'cases', guild_coin:'fleet', guild_coins:'fleet', arena_challenge_ticket:'arena'});
  const materialOpen=id=>feature(types[id] || prefixes[id?.split("_")[0]]);
  // Mixed reward routes appear with the first usable resource. All tiers share a group.
  const resourceFeatures = {res_manifest:'upgrade', res_forge:'weapon', res_ink:'training',
    res_caravan:'resources', res_mine:'weapon', res_salvage:'chips'};
  function stageOpen(id, kind) {
    if (!id) return true;
    if (id.startsWith('trial_')) return false;
    const special = {expedition:'modes',weekly_boss:'modes',training:'growth',dual_trial:'dual'}[id];
    if (typeof special === 'string') return feature(special);
    const point = Store.profile?.voyage?.stages?.[id];
    if (['hard','nightmare'].includes(point?.kind || kind) && !feature(point?.kind || kind)) return false;
    const group = point?.group_id || id.replace(/_lv\d+$/, '');
    const route = resourceFeatures[group];
    if (route || (kind || point?.kind) === 'resources') return feature('resources') && feature(route);
    if ((kind || point?.kind) === 'rift') return feature('sigil');
    return true;
  }

  // Check the saved team used by the selected mode. A locked tower snapshot
  // can outlive the live cards that originally formed it.
  function squadProblem(ids, minimum = 1, locked = false) {
    if (!Array.isArray(ids) || ids.length < minimum || ids.length > 6 ||
        new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string' || !id)) {
      return minimum === 6 ? '请编入 6 名不同的伙伴' : '请检查出战人数及重复的伙伴';
    }
    if (locked) return '';
    for (const id of ids) {
      const own = SAVE.girls?.[id];
      if (!(own?.star > 0) || (typeof GIRLS_BY_ID !== 'undefined' && !GIRLS_BY_ID.has(id))) return '编队含未拥有的伙伴，请重新布阵';
      const grade = own.training?.grade, required = Store.profile?.training?.grades?.[grade]?.level;
      const reborn = own.level === 0 && grade > 0 && own.peak_level >= required;
      if (!reborn && (!Number.isInteger(own.level) || own.level < 1 || own.level > 150)) return '伙伴等级异常，请重新同步阵容';
    }
    return '';
  }
  function runProblem(id) {
    if (typeof id !== 'string' || !id || !stageOpen(id)) return '该挑战尚未开放';
    if (Store.activeRun) return '请先完成当前战斗';
    if (Store.mutationBusy || Store.pendingAction || (typeof modeSquadUI !== 'undefined' && modeSquadUI.busy)) return '请先确认上一次操作';
    if (typeof gameRestSeconds === 'function' && gameRestSeconds() > 0) return '连续挑战休整中，请稍后再试';
    const mode = typeof GACHA_RUN_MODES !== 'undefined' && Object.hasOwn(GACHA_RUN_MODES,id) && GACHA_RUN_MODES[id];
    const point = mode || (typeof voyageStage === 'function' ? voyageStage(id) : Store.profile?.voyage?.stages?.[id]);
    if (!point) return '副本资料待同步';
    if (pending() && id !== (Store.profile?.voyage?.chapters?.[0]?.routes?.story?.[0] || 's1')) return '请先完成首次出航';
    if (SAVE.stamina < point.cost) return '体力不足';
    if (id === 'training') {
      if (!SAVE.progression?.days?.some(day => day.training_left > 0)) return '训练次数已用完';
      return squadProblem(SAVE.squad);
    }
    if (id === 'dual_trial') {
      const p = SAVE.progression, dual = p?.dual;
      if (!SAVE.cleared?.s6 || !dual || dual.cleared || (p.dual_wings?.teams?.length && dual.phase !== 1)) return '当前无法进行双队试炼';
      const locked = dual.squads?.length === 2;
      const teams = locked ? dual.squads : [p.trial_squad,p.reserve_squad];
      if (teams.some(team => squadProblem(team,4)) || new Set(teams.flat()).size !== teams.flat().length) return '请检查两队出战人数及重复的伙伴';
      if (!locked && teams.flat().some(key => SAVE.girls[key].level < 40 || SAVE.girls[key].star < 3)) return '双队试炼需要 40 级且 3 星的伙伴';
      return '';
    }
    if (id === 'expedition' || id === 'weekly_boss') {
      const entry = Expedition.entry(id);
      if (entry.blocked || entry.needsRoute) return entry.blocked || '请先选择本层路线';
    } else {
      const gate = typeof voyageGate === 'function' && voyageGate(point);
      if (gate) return '解锁条件未满足，' + gate;
      if (point.daily_limit && voyageRemaining(point) === 0) return '今日次数已用完';
    }
    return squadProblem(SAVE.mode_squads?.[mode ? id : 'voyage'] ?? SAVE.squad);
  }

  function actionProblem(action, fields = {}) {
    if (action === 'checkin_claim' && (!fields.item_id || fields.item_id !== SAVE.daily?.date || SAVE.checkins?.[fields.item_id])) {
      return '今日已签到或日期已更新，请查看签到日历';
    }
    if (action === 'weapon_awaken' || action === 'weapon_engrave') {
      const options = cultivationOptions(fields.girl_id);
      if (!options.some(o => o.action === action && o.choice === fields.choice && o.ready)) return '请检查专武等级、当前铭文和材料';
    }
    if (['rune_craft','rune_rank','rune_feed'].includes(action) && !canReformRune(action,fields.girl_id,fields.choice,fields.count)) {
      return '请检查铭文状态和所需材料';
    }
    if (action === 'tower_fight' && SAVE.tower) {
      const tower = SAVE.tower;
      if (tower.failed || (tower.locked && fields.squad) || fields.count !== tower.cleared + 1 || fields.choice !== String(tower.round)) return '试炼进度已变化，请重新选择';
      return squadProblem(tower.locked ? tower.locked.squad : fields.squad,6,!!tower.locked);
    }
    if (['world_boss_challenge','world_boss_practice','world_boss_quick_chase'].includes(action)) {
      return squadProblem(SAVE.mode_squads?.world_boss ?? SAVE.squad);
    }
    return '';
  }

  // A stale dialog or a shortcut must obey the same visibility rules as the tab.
  // Never alter saved loadouts, issued runs or receipts when hiding a feature.
  const actionFeatures = {
    tower_fight:'tower', world_boss_challenge:'worldboss', world_boss_practice:'worldboss', world_boss_quick_chase:'worldboss',
    level:'upgrade', card_feed:'upgrade', use_manual:'upgrade', card_breakthrough:'training', star:'overview',
    gear_star:'gearStar', use_gear_material_box:'weapon', use_breakthrough_pack:'bag', weapon_awaken:'weaponAwake', weapon_engrave:'rune',
    sigil_refine:'sigilRefine', chip4_protocol:'chipProtocol', curio_reforge:'curioReforge', curio_choose:'curioReforge',
    draw_chips:'chips', draw_gems:'gems', talent:'talent', awakening:'awakening', awakening_branch:'awakening',
    awakening_preview:'awakening', trial_diagnosis:'awakening'
  };
  const actionGroups = {gear:'weapon', weapon:'weapon', skill:'skills', effort:'effort', potential:'potential',
    iv:'individual', carry:'carry', sigil:'sigil', rune:'rune', gem:'gems', gem2:'gems', chip:'chips',
    chip4:'chips', curio:'curios', secondary:'secondary'};
  function actionOpen(action, fields = {}) {
    const id = fields?.item_id;
    switch (action) {
      case 'voyage_sweep': case 'voyage_attempt_buy': return stageOpen(id);
      case 'convert_tickets': return materialOpen(id);
      case 'choice_chest_open': return materialOpen(id) && materialOpen(fields.choice);
      case 'artifact_rebirth': return feature(id?.startsWith('c2:') ? 'curios' : id?.startsWith('c4:') ? 'chips' : 'gems');
    }
    return feature(actionFeatures[action] || actionGroups[action.split('_')[0]]);
  }
  const pageOpen = id => feature(id === 'page-cultivation' ? 'upgrade' : id.replace(/^page-/, ''));
  const aliases = {sigils:'sigil', gear:'weapon', equipment:'weapon', shards:'overview', evidence:'cases', recycle:'recovery', character:'upgrade', rifts:'sigil'};
  const fields = ['workshopTab','openWorkshop','recoveryTab','drawPool','bagGroup','bagTab','bagDraw','voyMode','voyPort','voyDuty','feature'];
  const selectors = {
    ranking:'[data-home-ranking]', friends:'[data-home-friends], [onclick*=openGameFriends]',
    resources:'.harbor-resource, [onclick*=openVoyage][onclick*=resources]',
    sigilRefine:'[onclick*=openSigilRefine]', sigil:'.craft-shortcut, [onclick*=openSigil]', codex:'[onclick*=openCodex]',
    recovery:'[data-bag-dust],[onclick*=recycleWorldCopy],[onclick*=confirmShardDecompose],[onclick*=openWorkshopRecovery],[data-workshop-recovery]',
    carry:'[onclick*=openQuickLoadoutSubmodal]', vigil:'[onclick*=openHarborDuty][onclick*=vigil]',
    dispatch:'[onclick*=openHarborDuty][onclick*=dispatch]', multi:'#home-multi-slot',
    dual:'[data-growth-section=dual]',
    upgrade:'[data-captain-dest=chests],[data-home-chests]', overview:'[data-cultivation-action=star],[onclick*=starUp]',
    arena:'[data-market-tab=arena]', adventure:'[data-market-tab=adventure], [data-resource-nav^=adventure]', tower:'[data-market-tab=tower], [data-resource-nav^=tower]',
    whale:'[data-resource-nav=whale]',
    skills:'[data-skill-up]', talent:'[data-role-node]',
    gearStar:'[data-gear-action=gear_star]', rune:'[data-workshop-action=weapon_engrave],[data-cultivation-action=weapon_engrave],[data-rune-action]',
    weaponAwake:'[data-workshop-action=weapon_awaken],[data-cultivation-action=weapon_awaken]'
  };
  const select = Object.values(selectors).concat(fields.map(f=>'[data-'+f.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())+']'),
    ['[data-nav]', 'button[onclick]']).join(',');
  function available(node) {
    if (node.dataset.nav && !pageOpen(node.dataset.nav)) return false;
    for (const field of fields) {
      const key = node.dataset[field];
      if (key && !feature(aliases[key] || key)) return false;
    }
    const action = node.getAttribute('onclick') || '';
    const dest = action.match(/(?:nav|quickLaunchPage)\(['"](page-[a-z-]+)/);
    if (dest && !pageOpen(dest[1])) return false;
    const tab = action.match(/(?:selectWorkshopTab|selectDrawPool|openWorkshop)\((?:['"][^'"]+['"],\s*)?['"]([a-z]+)/);
    if (tab && !feature(tab[1])) return false;
    for(const [key,selector] of Object.entries(selectors)) {
      if (!feature(key) && node.matches(selector)) return false;
    }
    return true;
  }
  function filter(root) {
    if (!Store.profile?.feature_levels) return;
    const apply = el => el.toggleAttribute('data-unavailable', !available(el));
    if (root.matches?.(select)) apply(root);
    root.querySelectorAll(select).forEach(apply);
  }
  function groups() {
    const book = document.querySelector('.sea-book');
    if (!book) return;
    book.querySelectorAll('section,details').forEach(row => {
      const has = row.querySelector('button:not([data-unavailable]):not([hidden]):not(#home-multi-slot button),#home-multi-slot:not([data-unavailable])');
      row.toggleAttribute('data-unavailable', !has);
      const summary = row.querySelector('summary small');
      if (summary) summary.hidden = !!row.querySelector('button[data-unavailable]');
    });
    document.getElementById('directory-toggle').toggleAttribute('data-unavailable', !book.querySelector(':is(section,details):not([data-unavailable])'));
    const shelf=document.getElementById('event-shelf'), drawer=document.getElementById('event-drawer');
    if (!shelf || !drawer) return;
    const more=drawer.querySelector('button:not([hidden]):not([data-unavailable])');
    const banners=shelf.querySelector(':scope > .sun-frame:not([data-unavailable])');
    shelf.classList.toggle('no-events',!more && !banners);
    const single=shelf.classList.contains('single-row');
    shelf.classList.toggle('single-row', !!more && !banners);
    const button=document.getElementById('event-toggle');
    button.toggleAttribute('data-unavailable', !more || !banners);
    if ((!banners || !more || single) && drawer.hidden !== (!!banners || !more)) drawer.hidden = !!banners || !more;
    const expanded=!!more && !!banners && !drawer.hidden;
    button.setAttribute('aria-expanded', String(expanded));
    button.firstChild.nodeValue = expanded ? '›' : '‹';
  }
  let previous;
  function apply(root = document) {
    if (!root || !Store.profile?.feature_levels) return;
    filter(root);
    if (root === document || root === document.body ||
        root.closest?.('#event-shelf,#game-directory') ||
        root.querySelector?.('#event-shelf,#game-directory')) {
      groups();
    }
    if (guide) schedulePosition();
  }
  function sync() {
    if (!Store.ready()) return;
    const level=SAVE.captain?.level || 1, epoch=Store.sessionEpoch;
    if (previous?.epoch!==epoch || previous?.level!==level || previous?.rules!==Store.profile?.feature_levels) {
      previous={level,epoch,rules:Store.profile?.feature_levels};
      filter(document);
    }
    groups();
    if (guide && !guide.unlock && !pending()) stop();
    else if (guide) schedulePosition();
    window.UnlockGuide?.sync();
  }
  // 首次挑战由服务端签发后结束。中途刷新可重走免费的导航步骤。
  const pending = () => !!SAVE?.first_voyage && SAVE.captain?.level === 1 && !Store.activeRun;
  const steps = [
    ['[data-home-campaign]', '主线航海', '从这里出发。消耗体力可获得船长经验。'],
    ['#seaMap [data-voy-point="s1"]','第一站','点击航标，查看敌人和通关奖励。'],
    ['#modal-mask:not(.hidden) [data-voy-detail="s1"] [data-voy-start]','出战','使用初始阵容挑战首关。战斗会自动进行。']
  ];
  const INTERCEPT_EVENTS = ['pointerdown','pointerup','touchstart','touchmove','click','contextmenu','wheel','keydown','dragstart'];
  let guide = null, guideListenersBound = false;
  function schedulePosition() {
    if (!guide || guide.frame) return;
    guide.frame = requestAnimationFrame(() => {
      if (!guide) return;
      guide.frame = 0;
      position();
    });
  }
  function bindGuideListeners() {
    if (guideListenersBound) return;
    guideListenersBound = true;
    for (const type of INTERCEPT_EVENTS) {
      window.addEventListener(type, intercept, {capture: true, passive: false});
    }
    window.addEventListener('resize', schedulePosition, {passive: true});
    window.addEventListener('orientationchange', schedulePosition, {passive: true});
    window.addEventListener('scroll', schedulePosition, {capture: true, passive: true});
  }
  function unbindGuideListeners() {
    if (!guideListenersBound) return;
    guideListenersBound = false;
    for (const type of INTERCEPT_EVENTS) {
      window.removeEventListener(type, intercept, {capture: true});
    }
    window.removeEventListener('resize', schedulePosition);
    window.removeEventListener('orientationchange', schedulePosition);
    window.removeEventListener('scroll', schedulePosition, {capture: true});
  }
  function stop() {
    if (!guide) return;
    cancelAnimationFrame(guide.frame);
    clearTimeout(guide.retryTimer);
    guide.resizeObserver?.disconnect();
    unbindGuideListeners();
    guide.target?.removeAttribute('data-guided');
    if (!guide.unlock) guide.el.remove();
    guide = null;
  }
  function start() {
    if (pending() && guide?.unlock) stop();
    if (!pending() || guide || !Store.ready()) return;
    const el = document.createElement('div');
    el.id = 'voyage-tutorial';
    el.innerHTML = '<div class="guide-ring"></div><article role="status" aria-live="polite"><small></small><b></b><p></p><button hidden>重新同步</button></article>';
    document.body.append(el);
    mountGuide(el, false);
    el.querySelector('button').onclick = async () => {
      const current=guide;
      await Store.refresh();
      if (guide!==current || !Store.ready()) return;
      stop(); closeModal(); nav('page-home');
      if (Store.activeRun?.result) resumeBattle(Store.activeRun); else start();
    };
    position();
  }
  // 解锁引导与首次出航共用遮罩定位及输入拦截，同一时刻只允许一个目标。
  function guideUnlock(el, control, activate) {
    if (!el) {
      if (guide?.unlock) stop();
      return;
    }
    if (pending() || (guide && !guide.unlock)) return;
    if (!guide) mountGuide(el, true);
    guide.control = control;
    guide.activate = activate;
    position();
  }
  function mountGuide(el, unlock) {
    guide = {el,unlock,step:0,frame:0,retryTimer:0,since:performance.now(),target:null,resizeObserver:null,geometry:''};
    if (typeof ResizeObserver !== 'undefined') {
      const resizeObserver = new ResizeObserver(schedulePosition);
      resizeObserver.observe(document.documentElement);
      const card = el.querySelector('article');
      if (card) resizeObserver.observe(card);
      guide.resizeObserver = resizeObserver;
    }
    bindGuideListeners();
  }
  function position() {
    if (!guide) return;
    if (!Store.ready() || (!guide.unlock && !pending())) return stop();
    const g=guide, [selector,title,copy]=steps[g.step], el=g.el;
    const target=g.unlock ? g.control : document.querySelector(selector);
    const card=el.querySelector('article'), ring=el.firstElementChild;
    if (target!==g.target) {
      if (g.target && g.resizeObserver) { try { g.resizeObserver.unobserve(g.target); } catch (_) {} }
      g.target?.removeAttribute('data-guided');g.target=target;
      target?.setAttribute('data-guided','');
      if (target && g.resizeObserver) { try { g.resizeObserver.observe(target); } catch (_) {} }
      target?.scrollIntoView?.({block:'nearest',inline:'nearest'});
      target?.focus({preventScroll:true});
    }
    const rect=target?.getBoundingClientRect();
    const blocked=!rect?.width || !rect.height || target.disabled || target.closest('[hidden],.hidden,[data-unavailable]');
    if (!g.unlock) updateVoyageHint(g, blocked, title, copy);
    const {innerWidth:w,innerHeight:h}=window;
    const box=blocked?{left:w/2,top:h/2,width:0,height:0,bottom:h/2}:rect;
    const x=box.left+box.width/2;
    const geometry=[w,h,box.left,box.top,box.width,box.height,card.offsetWidth,card.offsetHeight].join();
    if(g.geometry===geometry) return;
    g.geometry=geometry;
    Object.assign(ring.style,{left:box.left-3+'px',top:box.top-3+'px',width:box.width+6+'px',height:box.height+6+'px'});
    const below=box.bottom+card.offsetHeight+24<h;
    const y=below?box.bottom+14:box.top-card.offsetHeight-14;
    card.style.left=Math.max(8,Math.min(w-card.offsetWidth-8,x-card.offsetWidth/2))+'px';
    card.style.top=Math.max(8,Math.min(h-card.offsetHeight-8,y))+'px';
  }
  function updateVoyageHint(g, blocked, title, copy) {
    const el=g.el, card=el.querySelector('article');
    const recovery=blocked && !battleRunning && performance.now()-g.since>2500;
    const retry=el.querySelector('button');
    if(retry.hidden===!!recovery) retry.hidden=!recovery;
    const line=recovery ? '航线暂未就绪，请重新同步后继续。' : blocked ? '正在同步航线…' : copy;
    if (card.querySelector('p').textContent!==line) {
      card.querySelector('small').textContent='启航指引　'+(g.step+1)+' / '+steps.length;
      card.querySelector('b').textContent=title; card.querySelector('p').textContent=line;
    }
    if (blocked) {
      if (!g.retryTimer) {
        g.retryTimer = setTimeout(() => {
          if (guide !== g) return;
          g.retryTimer = 0;
          position();
        }, 250);
      }
    } else if (g.retryTimer) {
      clearTimeout(g.retryTimer);
      g.retryTimer = 0;
    }
  }
  function intercept(event) {
    if(!guide)return;
    const g=guide, button=g.el.querySelector('button');
    const recovery=!g.unlock && !button.hidden && button.contains(event.target);
    const target=g.target;
    const key=event.type==='keydown';
    const allowed=recovery || (target && !target.disabled && target.contains(event.target));
    if(!allowed || (key && !['Enter',' '].includes(event.key))) {
      event.preventDefault();event.stopImmediatePropagation();
      if(key) (g.unlock || button.hidden?target:button)?.focus({preventScroll:true});
      return;
    }
    if(event.type!=='click'||recovery)return;
    if (g.unlock) {
      if (g.activate) {
        event.preventDefault();
        event.stopImmediatePropagation();
        g.activate();
      }
      return;
    }
    const step=g.step;
    // Advance after the destination has been rendered by the original handler.
    setTimeout(()=>{
      if(g!==guide || step!==g.step)return;
      const page=document.body.dataset.page;
      const done=step===0?page==='page-stage':step===1 && !!document.querySelector(steps[2][0]);
      if(done) {
        if (g.target && g.resizeObserver) { try { g.resizeObserver.unobserve(g.target); } catch (_) {} }
        g.step++;g.since=performance.now();g.target?.removeAttribute('data-guided');g.target=null;
        schedulePosition();
      }
      else if(step===steps.length-1) g.since=performance.now();
    },0);
  }
  window.HarborAccess={feature,materialOpen,stageOpen,actionOpen,actionProblem,runProblem,squadProblem,pageOpen,apply,groups,sync,stop,start,pending,guideUnlock};
})();
