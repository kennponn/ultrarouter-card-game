/* 服务端在档案内下发等级表。显示状态不参与服务端判定。 */
(() => {
  function feature(key) {
    const level = Store.profile?.feature_levels?.[key];
    return !level || (SAVE?.captain?.level || 1) >= level;
  }
  const types={contract_mark:"growth",training_ink:"training",forge_ore:"weapon",mat_r:"overview",mat_sr:"overview",mat_ssr:"overview",marks:'growth',permits:'gacha',multi:'multi',skill_credit:'skills',break_seal:'training',weapon_core:'weaponAwake',iv_solvent:'individual',gear_material_box:'weapon',limited_ticket:'world',arena_coin:'arena',trial_coin:'tower',adventure_coin:'adventure',expedition_coin:'modes'};
  const prefixes={keepsake:"carry",carry:"carry",break:"training",essence:"sigil",gem:'gems',chip:'chips',curio:'curios',sigil:'sigil',rune:'rune',potential:'potential',effort:'effort',gear:'weapon',awakening:'weaponAwake'};
  Object.assign(types, {red_tri_choice:'gems', purple_tri_choice:'gems', stellar_core:'gearStar', route_badge:'carry',
    key:'cases', ember:'cases', echo:'cases', guild_coin:'fleet', guild_coins:'fleet', arena_challenge_ticket:'arena'});
  const materialOpen=id=>feature(types[id] || prefixes[id?.split("_")[0]]);
  const pageOpen = id => feature(id === 'page-cultivation' ? 'upgrade' : id.replace(/^page-/, ''));
  const aliases = {sigils:'sigil', gear:'weapon', equipment:'weapon', shards:'overview', evidence:'cases', recycle:'recovery', character:'upgrade', rifts:'sigil'};
  const fields = ['workshopTab','bagGroup','bagTab','bagDraw','voyMode','voyPort','voyDuty','feature'];
  const selectors = {
    ranking:'[data-home-ranking]', friends:'[data-home-friends], [onclick*=openGameFriends]',
    resources:'.harbor-resource, [onclick*=openVoyage][onclick*=resources]',
    sigilRefine:'[onclick*=openSigilRefine]', sigil:'.craft-shortcut, [onclick*=openSigil]', codex:'[onclick*=openCodex]',
    recovery:'[data-bag-dust],[onclick*=recycleWorldCopy],[onclick*=confirmShardDecompose],[onclick*=openWorkshopRecovery],[data-workshop-recovery]',
    carry:'[onclick*=openQuickLoadoutSubmodal]', vigil:'[onclick*=openHarborDuty][onclick*=vigil]',
    dispatch:'[onclick*=openHarborDuty][onclick*=dispatch]', multi:'#home-multi-slot',
    awakening:'[data-growth-section=skills], .growth-roadmap', dual:'[data-growth-section=dual]',
    upgrade:'[data-captain-dest=chests],[data-home-chests]', overview:'[data-cultivation-action=star],[onclick*=starUp]',
    arena:'[data-market-tab=arena]', adventure:'[data-market-tab=adventure], [data-resource-nav^=adventure]', tower:'[data-market-tab=tower], [data-resource-nav^=tower]',
    whale:'[data-resource-nav=whale]',
    skills:'[data-skill-up]', talent:'[data-role-node]', secondary:'[data-secondary]',
    gearStar:'[data-gear-action=gear_star]', rune:'[data-workshop-action=weapon_engrave],[data-rune-action]',
    weaponAwake:'[data-workshop-action=weapon_awaken]'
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
    if (guide && !pending()) stop();
    else if (guide) schedulePosition();
    window.UnlockGuide?.sync();
  }
  // 首次挑战由服务端签发后结束。中途刷新可重走免费的导航步骤。
  const pending = () => !!SAVE?.first_voyage && SAVE.captain?.level === 1 && !Store.activeRun;
  const steps = [
    ['#navbar [data-nav=page-squad]', '编队', '先看看与你一起出航的伙伴。'],
    ['#navbar [data-nav=page-home]', '初始阵容已就绪', '前排承受伤害，后排负责输出与支援。返回港湾，准备启航。'],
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
    guide.el.remove();
    guide = null;
  }
  function start() {
    if (!pending() || guide || !Store.ready()) return;
    const el = document.createElement('div');
    el.id = 'voyage-tutorial';
    el.innerHTML = '<div class="guide-ring"></div><article role="status" aria-live="polite"><small></small><b></b><p></p><button hidden>重新同步</button></article>';
    document.body.append(el);
    guide = {el,step:0,frame:0,retryTimer:0,since:performance.now(),target:null,resizeObserver:null,geometry:''};
    if (typeof ResizeObserver !== 'undefined') {
      const resizeObserver = new ResizeObserver(schedulePosition);
      resizeObserver.observe(document.documentElement);
      const card = el.querySelector('article');
      if (card) resizeObserver.observe(card);
      guide.resizeObserver = resizeObserver;
    }
    bindGuideListeners();
    el.querySelector('button').onclick = async () => {
      const current=guide;
      await Store.refresh();
      if (guide!==current || !Store.ready()) return;
      stop(); closeModal(); nav('page-home');
      if (Store.activeRun?.result) resumeBattle(Store.activeRun); else start();
    };
    position();
  }
  function position() {
    if (!guide) return;
    if (!Store.ready() || !pending()) return stop();
    const g=guide, [selector,title,copy]=steps[g.step], el=g.el;
    const target=document.querySelector(selector);
    const card=el.querySelector('article'), ring=el.firstElementChild;
    if (target!==g.target) {
      if (g.target && g.resizeObserver) { try { g.resizeObserver.unobserve(g.target); } catch (_) {} }
      g.target?.removeAttribute('data-guided');g.target=target;
      target?.setAttribute('data-guided','');
      if (target && g.resizeObserver) { try { g.resizeObserver.observe(target); } catch (_) {} }
      target?.scrollIntoView({block:'nearest',inline:'nearest'});
      target?.focus({preventScroll:true});
    }
    const rect=target?.getBoundingClientRect();
    const blocked=!rect?.width || !rect.height || target.disabled || target.closest('[hidden],.hidden,[data-unavailable]');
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
    const {innerWidth:w,innerHeight:h}=window;
    const box=blocked?{left:w/2,top:h/2,width:0,height:0,bottom:h/2}:rect;
    const x=box.left+box.width/2;
    const geometry=[w,h,box.left,box.top,box.width,box.height,card.offsetHeight].join();
    if(g.geometry===geometry) return;
    g.geometry=geometry;
    Object.assign(ring.style,{left:box.left-3+'px',top:box.top-3+'px',width:box.width+6+'px',height:box.height+6+'px'});
    const below=box.bottom+card.offsetHeight+24<h;
    const y=below?box.bottom+14:box.top-card.offsetHeight-14;
    card.style.left=Math.max(8,Math.min(w-card.offsetWidth-8,x-card.offsetWidth/2))+'px';
    card.style.top=Math.max(8,Math.min(h-card.offsetHeight-8,y))+'px';
  }
  function intercept(event) {
    if(!guide)return;
    const g=guide, button=g.el.querySelector('button');
    const recovery=!button.hidden && button.contains(event.target);
    const target=g.target;
    const key=event.type==='keydown';
    const allowed=recovery || (target && !target.disabled && target.contains(event.target));
    if(!allowed || (key && !['Enter',' '].includes(event.key))) {
      event.preventDefault();event.stopImmediatePropagation();
      if(key) (button.hidden?target:button)?.focus({preventScroll:true});
      return;
    }
    if(event.type!=='click'||recovery)return;
    const step=g.step;
    // Advance after the destination has been rendered by the original handler.
    setTimeout(()=>{
      if(g!==guide || step!==g.step)return;
      const page=document.body.dataset.page;
      const done=step===0?page==='page-squad':step===1?page==='page-home':step===2?page==='page-stage':step===3?!!document.querySelector(steps[4][0]):false;
      if(done) {
        if (g.target && g.resizeObserver) { try { g.resizeObserver.unobserve(g.target); } catch (_) {} }
        g.step++;g.since=performance.now();g.target?.removeAttribute('data-guided');g.target=null;
        schedulePosition();
      }
      else if(step===4) g.since=performance.now();
    },0);
  }
  window.HarborAccess={feature,materialOpen,pageOpen,apply,groups,sync,stop,start,pending};
})();
