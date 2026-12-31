(() => {
  const mandatory = () => (SAVE.captain?.level || 1) < 20;
  const welcomeId = 'welcome:v1';
  const claimSelector = '[data-mail-claim="' + welcomeId + '"]';

  function page(key) {
    nav('page-' + key);
    return document.body.dataset.page === 'page-' + key;
  }

  function workshop(tab, selector) {
    if (!page('cultivation')) return false;
    const view = currentWorkshop();
    if (view && view.tab !== tab) openWorkshop(view.id, tab);
    document.querySelector('#page-cultivation ' + (selector || '[data-workshop-tab="' + tab + '"]'))
      ?.scrollIntoView?.({block:'nearest'});
    return currentWorkshop()?.tab === tab;
  }

  function draw(pool) {
    if (!page('gacha')) return false;
    selectDrawPool(pool);
    return drawPoolState().id === pool;
  }

  function difficulty(mode) {
    voyageSession().mode = mode;
    openVoyage('story');
    return document.body.dataset.page === 'page-stage' && voyageSession().mode === mode;
  }

  function growth(section) {
    if (!page('growth')) return false;
    selectGrowthSection(section);
    return document.getElementById('growth-body').dataset.section === section;
  }

  function duty(tab) {
    openHarborDuty(tab);
    return !!currentHarborDuty();
  }

  // 同等级解锁时按此顺序引导，具体等级以档案为准。
  const guides = {
    upgrade: ['伙伴升级', '在「升级」中选择经验道具，提升伙伴等级。', () => workshop('upgrade')],
    archive: ['角色档案', '打开「角色档案」查看伙伴的属性和技能。', () => workshop('archive')],
    bag: ['物资背包', '选择分类，再点一件物品查看用途和使用条件。'],
    'seven-day': ['七日挑战', '查看当天的整备目标，完成后回到挑战页领取奖励。'],
    gacha: ['伙伴召唤', '进入常驻召唤池，选择单次或十连。点击前可以查看本次所需的招募券。', () => draw('heroes')],
    codex: ['伙伴图鉴', '从左侧名册选择伙伴，查看技能、阵容定位和获取方式。'],
    shop: ['补给商店', '选择商店分类，点开商品查看价格和限购次数。'],
    resources: ['资源副本', '选择需要的资源，再挑一条已开放的航线。', () => {
      openVoyage('resources');
      return document.body.dataset.page === 'page-stage' && voyageSession().port === 'resources';
    }],
    skills: ['技能加点', '在「技能加点」选一项技能，查看提升效果和所需技能点。', () => workshop('skills')],
    multi: ['双倍卡', '在玩法菜单找到双倍卡开关。可按需开启，出战前会显示当前状态。', () => {
      if (document.getElementById('game-directory').hidden) toggleGameDirectory();
      const control = document.querySelector('#home-multi-slot button');
      control?.scrollIntoView?.({block:'nearest'});
      control?.focus({preventScroll:true});
      return !document.getElementById('game-directory').hidden;
    }],
    growth: ['成长中心', '查看培养手册和契约日历，了解本周能完成的活动。', () => growth('manual')],
    weapon: ['装备强化', '选择装备部位，查看强化后的属性和所需材料。', () => workshop('weapon')],
    hard: ['困难航线', '困难航线已开放。点击航标查看关卡条件和奖励。', () => difficulty('hard')],
    friends: ['好友', '前往好友列表，可搜索船长并发送好友申请。', () => {
      openGameFriends();
      return !!document.querySelector('#modal-mask:not(.hidden) .friend-dialog');
    }],
    ranking: ['航海排行榜', '在排行榜中切换分类，查看不同玩法的排名。', () => {
      openFleetRanking();
      return !!document.querySelector('#fleet-rank-hall[open]');
    }],
    training: ['伙伴突破', '打开「突破」查看伙伴的突破条件和属性收益。', () => workshop('training')],
    tower: ['试炼之塔', '选择已开放的塔层，查看守关敌人与通关奖励。'],
    overview: ['伙伴升星', '打开「升星」查看下一星所需的专属碎片和材料。', () => workshop('overview')],
    adventure: ['冒险之路', '选择路线，查看队伍要求和沿途的事件。'],
    recovery: ['分解与重生', '选择伙伴或装备，先预览返还材料，再决定是否确认。', () => {
      openWorkshopRecovery();
      return !!document.querySelector('#modal-mask:not(.hidden) [data-recovery]');
    }],
    nightmare: ['噩梦航线', '噩梦航线已开放。先查看航标上的条件和敌人，再决定是否挑战。', () => difficulty('nightmare')],
    arena: ['演武竞技', '在天梯页查看对手、挑战次数和排名奖励。'],
    festival: ['港口活动', '查看当前活动，选择活动进入并查看参与条件。'],
    gold: ['金币抽奖', '在金币奖池查看奖品、每次花费和今日剩余次数。', () => draw('gold')],
    gearStar: ['装备升星', '在装备页选择部位，查看「突破升星」的材料要求。', () => workshop('weapon', '[data-gear-action=gear_star]')],
    fleet: ['公会', '查看公会列表，可申请加入合适的公会。'],
    bonds: ['伙伴羁绊', '打开「羁绊」查看与当前伙伴有关的组合及激活条件。', () => workshop('bonds')],
    modes: ['远征与协作', '选择远征航线，出发前查看编队要求和通关目标。'],
    cases: ['异闻调查', '选择可调查的事件，查看线索和所需证物。'],
    guildwar: ['公会战', '查看本期赛程与报名规则，可在参赛后配置防守阵容。'],
    almanac: ['航季手册', '查看本航季的任务和奖励，已有进度可以在手册中领取。'],
    bounty: ['赏金竞技场', '查看每日赛程，按提示设置多支参赛队伍。'],
    effort: ['努力值', '打开「努力值」，选一项属性查看投入材料和收益。', () => workshop('effort')],
    worldboss: ['世界首领', '查看首领机制、可用次数和挑战奖励，再调整出战阵容。'],
    vigil: ['夜巡仪轨', '先选择参与夜巡的伙伴，再查看可进行的仪轨。', () => duty('vigil')],
    carry: ['藏具', '在「藏具」页查看装配位置和藏具效果。', () => workshop('carry')],
    dispatch: ['密务厅', '选择伙伴与委托，查看任务要求，再决定是否派遣。', () => duty('dispatch')],
    gems: ['宝石', '在「宝石」页选择镶嵌位置，查看已有宝石和套装加成。', () => workshop('gems')],
    weaponAwake: ['专武觉醒', '在装备页选择专武，查看觉醒所需材料与阶段收益。', () => workshop('weapon', '.at-signature')],
    world: ['强者世界', '查看本期招募目标、可用招募券和保底进度。', () => draw('world')],
    dual: ['双队试炼', '在成长中心打开「双队试炼」，查看两支队伍的编队要求。', () => growth('dual')],
    talent: ['角色觉醒', '打开「角色觉醒」查看天赋节点、解锁顺序和前置条件。', () => workshop('talent')],
    sigil: ['灵印', '打开「灵印」查看装配效果，可通过元素裂缝获取灵印。', () => workshop('sigil')],
    chips: ['芯片', '在「芯片」页选择装配位置，查看套装和插槽效果。', () => workshop('chips')],
    sigilRefine: ['灵印精炼', '在背包选中一枚灵印，可查看能替换的词条和所需材料。', () => {
      if (!page('bag')) return false;
      selectReferenceBag('sigils');
      return true;
    }],
    chipProtocol: ['芯片协议', '打开「芯片」，在协议区查看组合效果与激活条件。', () => workshop('chips', '[data-feature=chipProtocol]')],
    rune: ['专武铭刻', '在装备页选择专武，查看铭刻效果与所需材料。', () => workshop('weapon', '[data-feature=rune]')],
    curios: ['奇物', '打开「奇物」，查看可装配位置和奇物效果。', () => workshop('curios')],
    individual: ['个体洗练', '查看当前属性与洗练花费，可先锁定想保留的属性。', () => workshop('individual')],
    curioReforge: ['奇物重铸', '选择有可重铸词条的奇物，查看消耗和重铸结果的保留选项。', () => workshop('curios')],
    potential: ['潜能', '查看潜能节点的前置条件与属性提升。', () => workshop('potential')],
    whale: ['鲸背灯市', '先查看货物行情与跑商航线，再决定装载哪些货物。']
  };

  const records = new Map();
  let account, record, panel, observer, frame, target;
  const deferred = new Set();

  function storageKey() { return 'starfrost:unlock-guide:v1:' + account; }

  function load(level, rules) {
    if (records.has(account)) return records.get(account);
    let saved;
    try { saved = JSON.parse(localStorage.getItem(storageKey())); } catch (_) {}
    // 未记录的老账号从当前等级开始，只提示今后新开的功能。
    const value = Number.isSafeInteger(saved?.level) && saved.level > 0 && Array.isArray(saved.queue)
      ? {level:saved.level, queue:[...new Set(saved.queue.filter(key => Object.hasOwn(guides, key) && rules[key] <= level))],
        intro:Array.isArray(saved.intro?.owned) ? saved.intro : null}
      : {level, queue:[]};
    records.set(account, value);
    return value;
  }

  function save() {
    try { localStorage.setItem(storageKey(), JSON.stringify(record)); } catch (_) {}
  }

  function activeGuide(rules) {
    if (!record || !rules) return null;
    if (record.intro && mandatory()) return introGoal();
    const feature = record.queue.find(item => rules?.[item] && window.HarborAccess.feature(item) && available(item));
    return feature ? {feature} : null;
  }

  function sync() {
    const rules = Store.profile?.feature_levels;
    if (!Store.ready() || !rules || !Store.authUserId) return stop();
    const level = SAVE.captain?.level || 1;
    if (account !== Store.authUserId) {
      stop();
      account = Store.authUserId;
      record = load(level, rules);
      save();
    }
    syncIntro();
    if (level > record.level) {
      deferred.clear();
      const opened = Object.keys(guides).filter(key => rules[key] > record.level && rules[key] <= level &&
        (!record.intro || rules[key] > rules.gacha));
      opened.sort((a,b) => rules[a] - rules[b]);
      record.queue = [...new Set([...record.queue, ...opened])];
      record.level = level;
      save();
    }
    if (activeGuide(rules)) {
      watch();
      schedule();
    } else {
      clearView();
    }
  }

  const story = () => Store.profile?.voyage?.chapters?.[0]?.routes?.story || [];
  const welcome = () => SAVE.mailbox?.messages?.find(msg => msg.id === welcomeId);
  const ownedCards = () => Object.keys(SAVE.girls || {}).filter(id => SAVE.girls[id]?.star > 0);

  // Only guide presentation is local. All completion checks use the accepted profile.
  function syncIntro(results) {
    const [first, second] = story();
    if (!first || !second) return;
    if (SAVE.first_voyage) {
      if (record.intro || record.level > 1 || record.queue.length) {
        Object.assign(record, {level:1, queue:[], intro:null});
        save();
      }
      return;
    }
    if (!mandatory()) {
      if (record.intro) endIntro();
      return;
    }
    if (!SAVE.cleared?.[first]) return;
    const rules = Store.profile.feature_levels;
    if (!record.intro && SAVE.captain.level <= rules.gacha && !SAVE.cleared[second] && !SAVE.totalPull && welcome()) {
      record.intro = {owned:ownedCards()};
      record.queue = record.queue.filter(key => rules[key] > rules.gacha);
      save();
    }
    const intro = record.intro;
    if (!intro) return;
    if (SAVE.cleared[second] && !intro.sweep) {
      intro.sweep = true;
      save();
    }
    if (intro.sweep) {
      if (!sweepPoint()) endIntro();
      return;
    }
    if (!intro.card && SAVE.totalPull > 0) {
      // A reload during the reveal can lose the animation's result list.
      const recruited = Array.isArray(results)
        ? results.filter(pull => pull.is_new && SAVE.girls[pull.girl_id]?.star).map(pull => pull.girl_id)
        : ownedCards().filter(id => !intro.owned.includes(id));
      recruited.sort((a,b) => (SAVE.card_power?.[b]?.total || 0) - (SAVE.card_power?.[a]?.total || 0));
      if (!recruited.length) return endIntro();
      intro.card = recruited[0];
      save();
    }
    if (intro.card && (!SAVE.girls?.[intro.card]?.star || !SAVE.squad.includes(intro.card) && SAVE.squad.length >= 6)) endIntro();
  }

  function endIntro() {
    record.intro = null;
    save();
  }

  function usable(point) {
    return point && SAVE.stamina >= point.cost && !voyageGate(point) && voyageRemaining(point) !== 0;
  }

  function sweepPoint() {
    const [first, second] = story();
    return [second, first].map(id => Store.profile.voyage.stages[id]).find(point =>
      usable(point) && SAVE.cleared?.[point.id] && SAVE.stars?.[point.id] >= 3 &&
      (point.sweep_enabled ?? point.sweep_prize?.length));
  }

  function introGoal() {
    const {card, sweep} = record.intro;
    if (sweep) {
      const point = sweepPoint();
      return point ? {step:'sweep',point} : null;
    }
    const gift = welcome();
    if (gift && !gift.claimed) return harborMailClaimable(gift) ? {step:'gift'} : null;
    if (!window.HarborAccess.feature('gacha')) return null;
    if (!card) return {step:'draw'};
    if (!SAVE.squad.includes(card)) return {step:'deploy',card};
    const own = SAVE.girls[card];
    if (own.level === 1 && own.level < SAVE.captain.level && computeHeroUpgradePlan(own, 1)) return {step:'train',card};
    const point = Store.profile.voyage.stages[story()[1]];
    return usable(point) ? {step:'challenge',point} : null;
  }

  function battleReturn(id) {
    if (!record?.intro || !mandatory() || account !== Store.authUserId) return;
    const [first, second] = story();
    if (id === first && !welcome()?.claimed) return 'page-home';
    if (id === second && record.intro.sweep) return 'page-stage';
  }

  // A loss in the second fight must not force a retry. Offer the first three-star stage.
  function settled(id) {
    if (record?.intro && account === Store.authUserId && id === story()[1]) {
      record.intro.sweep = true;
      save();
    }
  }

  function onReceipt(intent, receipt) {
    if (!record?.intro || account !== Store.authUserId) return;
    if (intent.action === 'gacha') syncIntro(receipt.results);
    if (intent.action === 'voyage_sweep' && record.intro?.sweep && story().slice(0,2).includes(intent.item_id)) {
      endIntro();
      sync();
    }
  }

  function watch() {
    if (observer) return;
    observer = new MutationObserver(changes => {
      if (changes.some(change => !panel?.contains(change.target))) schedule();
    });
    observer.observe(document.body, {subtree:true, childList:true, attributes:true,
      attributeFilter:['class', 'hidden', 'open', 'disabled', 'data-page', 'data-unavailable', 'data-stage-confirm', 'data-sweep-count']});
  }

  function schedule() {
    if (!frame && record) frame = requestAnimationFrame(render);
  }

  function highlight(next) {
    if (target === next) return;
    target?.removeAttribute('data-unlock-target');
    target = next;
    target?.setAttribute('data-unlock-target','');
  }

  function clearView() {
    cancelAnimationFrame(frame);
    frame = 0;
    observer?.disconnect();
    observer = null;
    hidePanel();
    panel?.remove();
    panel = null;
  }

  function stop() {
    clearView();
    deferred.clear();
    account = null;
    record = null;
  }

  function hidePanel() {
    window.HarborAccess.guideUnlock?.(null);
    highlight(null);
    if (panel && !panel.hidden) panel.hidden = true;
  }

  function finish(key) {
    record.queue = record.queue.filter(item => item !== key);
    save();
    if (!activeGuide(Store.profile?.feature_levels)) {
      clearView();
      return;
    }
    hidePanel();
    schedule();
  }

  function available(key) {
    if (deferred.has(key)) return false;
    return key !== 'seven-day' || typeof sevenDayVisible !== 'function' || sevenDayVisible();
  }

  function paused(detail) {
    return battleRunning || Store.activeRun || window.WORLD_BOSS_STATE?.battle || window.HarborAccess.pending() ||
      (document.body.dataset.page === 'page-gacha' && typeof currentStandardSummon === 'function' && currentStandardSummon().busy) ||
      document.body.dataset.page === 'page-battle' || (!detail && document.querySelector('#modal-mask:not(.hidden)')) ||
      document.querySelector('#app.hidden, #voyage-tutorial, #summon-fx:not(.hidden), #game-directory:not([hidden]), dialog[open]');
  }

  function render() {
    frame = 0;
    if (!Store.ready() || account !== Store.authUserId) return stop();
    const rules = Store.profile?.feature_levels;
    const current = activeGuide(rules);
    if (!current) return clearView();
    const detail = current.point && document.querySelector('#modal-mask:not(.hidden) [data-voy-detail]');
    if (paused(detail && detail.dataset.voyDetail === current.point.id)) {
      return hidePanel();
    }
    if (!panel) {
      panel = document.createElement('aside');
      panel.id = 'unlock-guide';
      panel.setAttribute('aria-label','新手引导');
      panel.innerHTML = '<div class="guide-ring"></div><article role="status" aria-live="polite"><small></small><h2></h2><p></p></article><div class="unlock-actions"><button type="button" data-unlock-open></button><button type="button" data-unlock-skip>跳过引导</button></div>';
      document.body.append(panel);
    }
    if (panel.hidden) panel.hidden = false;
    if (current.step) return renderIntro(current, detail);
    renderFeature(rules, current.feature);
  }

  // 优先高亮当前画面里真实可见的入口。跨页、折叠菜单或隐藏的培养组使用直达按钮。
  function entry(key, step, point) {
    const selectors = {
      mail: '#page-home .aurora-mail',
      friends: '[data-home-friends]', ranking: '[data-home-ranking]',
      resources: '#page-home .harbor-resource', recovery: '[data-workshop-recovery]',
      multi: '#directory-toggle', gold: '#navbar [data-nav=page-gacha]',
      hard: '[data-voy-mode=hard]', nightmare: '[data-voy-mode=nightmare]'
    };
    const cultivation = ['upgrade','archive','skills','weapon','training','overview'].includes(key);
    const selector = step === 'mail' ? selectors.mail : cultivation
      ? '#page-cultivation [data-workshop-tab="' + key + '"], #navbar [data-nav=page-cultivation]'
      : point ? '[data-voy-point]' : selectors[key] || '[data-nav="page-' + key + '"]';
    return [...document.querySelectorAll(selector)].find(el =>
      (!point || el.dataset.voyPoint === point.id) && el.getBoundingClientRect().width > 0 &&
      !el.disabled && !el.closest('[hidden],.hidden,[data-unavailable]'));
  }

  function updatePanel(key, step, label, title, copy, action, control, primary, point) {
    const required = mandatory();
    const forced = required && !control?.disabled && !control?.closest('[hidden],.hidden,[data-unavailable]');
    const direct = forced && action && entry(key, step, point);
    const button = panel.querySelector('[data-unlock-open]');
    const skip = panel.querySelector('[data-unlock-skip]');
    panel.classList.toggle('is-forced', forced);
    skip.hidden = skip.disabled = required;
    button.hidden = !action || !!direct;
    button.textContent = action;
    highlight(control);
    panel.classList.toggle('at-top', !forced && !!control && control.getBoundingClientRect().top >= innerHeight / 2);
    panel.dataset.unlockFeature = key;
    panel.dataset.step = step;
    panel.querySelector('small').textContent = label;
    panel.querySelector('h2').textContent = title;
    panel.querySelector('p').textContent = copy;
    const current = panel, epoch = Store.sessionEpoch;
    const active = () => panel === current && epoch === Store.sessionEpoch && !panel.hidden && account === Store.authUserId &&
      !paused(document.querySelector('#modal-mask:not(.hidden) [data-unlock-target]'));
    button.onclick = () => { if (active()) primary(); };
    skip.onclick = required ? null : () => { if (active() && !mandatory()) finish(key); };
    window.HarborAccess.guideUnlock(forced ? panel : null, control || direct || button, direct ? button.onclick : null);
  }

  function renderIntro({step, card, point}, detail) {
    const here = document.body.dataset.page;
    const name = card && GIRLS_BY_ID.get(card)?.name;
    const label = '启航指引';
    const go = (key, title, copy, action, open) =>
      updatePanel(key, step, label, title, copy, action, null, () => {
        open();
        schedule();
      }, point);
    const click = (key, title, copy, control) => {
      if (!control || control.disabled || control.closest('[hidden],.hidden,[data-unavailable]')) return hidePanel();
      updatePanel(key, step, label, title, copy, '', control);
    };

    if (step === 'gift') {
      if (here !== 'page-home' && here !== 'page-mail') {
        return go('home', '返回主页', '回到港湾，邮箱里有一份新手礼包。', '返回主页', () => page('home'));
      }
      const claim = here === 'page-mail' && document.querySelector(claimSelector);
      if (claim) return click('mail', '领取新手礼包', '点击「领取附件」，收下船长经验、招募券和补给。', claim);
      return go('mail', '启航赠礼', '打开主页邮箱，领取新手礼包。', '查看启航赠礼', () => openHarborMail('inbox', welcomeId));
    }
    if (step === 'draw') {
      if (here !== 'page-gacha' || drawPoolState().id !== 'heroes') {
        return go('gacha', '召唤伙伴', '用礼包里的招募券召唤新伙伴。', '前往召唤', () => draw('heroes'));
      }
      return click('gacha', '首次十连', '点击十连召唤，消耗 10 张招募券和下方标明的金币。', document.getElementById('btn-gacha-10'));
    }
    if (step === 'deploy') {
      if (here !== 'page-squad') {
        return go('squad', '新伙伴上阵', '刚刚召唤到了' + name + '，去编队让她加入队伍。', '前往编队', () => page('squad'));
      }
      const recruit = [...document.querySelectorAll('#owned-list .card[data-id]')].find(el => el.dataset.id === card);
      return click('squad', '上阵' + name, '点击「＋」，把' + name + '加入出战队伍。', recruit?.querySelector('.quick-toggle'));
    }
    if (step === 'train') {
      if (here !== 'page-cultivation' || currentWorkshop()?.id !== card || currentWorkshop()?.tab !== 'upgrade') {
        return go('cultivation', '培养新伙伴', '先提升' + name + '的等级，再出航挑战下一关。', '前往培养', () => nav('page-cultivation', card));
      }
      return click('cultivation', '升级' + name, '点击「最大」，用首关获得的经验书提升等级。伙伴等级上限与船长等级相同。',
        document.querySelector('#page-cultivation [data-upgrade-sheet] [data-upgrade-max]'));
    }
    const sweep = step === 'sweep';
    const title = sweep ? '扫荡副本' : '带新伙伴出航';
    if (!detail) {
      const copy = sweep ? '「' + point.name + '」已三星通关，可以直接扫荡领取奖励。'
        : '用培养后的队伍挑战「' + point.name + '」。';
      return go('voyage', title, copy, '查看关卡', () => openVoyage('story', point.id));
    }
    if (!sweep) {
      const launch = detail.querySelector('[data-stage-confirm]') || detail.querySelector('[data-voy-start]');
      return click('voyage', title, launch?.hasAttribute('data-stage-confirm') ? '确认出战，看看新伙伴的表现。' : '点击「挑战」，让新伙伴参加战斗。', launch);
    }
    const options = detail.querySelector('.voy-sweep');
    if (!options || options.hidden) return click('voyage', title, '点击「扫荡」，查看次数和体力消耗。', detail.querySelector('[data-voy-toggle]'));
    if (Number(options.dataset.sweepCount) !== 1) return click('voyage', title, '先选择扫荡 1 次。', options.querySelector('[data-voy-sweep="1"]'));
    click('voyage', title, '确认消耗 ' + point.cost + ' 点体力扫荡 1 次。之后就可以自由探索了。', options.querySelector('[data-sweep-confirm]'));
  }

  function renderFeature(rules, key) {
    const [title, copy, open = () => page(key)] = guides[key];
    const welcome = key === 'gacha' && harborMailMessages().some(msg => msg.id === welcomeId && harborMailClaimable(msg));
    const inMail = welcome && document.body.dataset.page === 'page-mail';
    const claim = inMail ? document.querySelector(claimSelector) : null;
    const step = welcome ? (claim ? 'claim' : 'mail') : 'open';
    const hint = step === 'claim' ? '点击邮件中的「领取附件」，领取启航赠礼和招募券。'
      : welcome ? '召唤已开放。先去邮箱领取启航赠礼（新手礼包），获得招募券。' : copy;
    const action = claim ? '' : welcome ? '查看启航赠礼' : key === 'gacha' ? '前往召唤' : '前往' + title;
    updatePanel(key, step, '船长 ' + rules[key] + ' 级 · 功能解锁', title, hint, action, claim, () => {
      if (welcome) {
        openHarborMail('inbox', welcomeId);
        const control = document.querySelector(claimSelector);
        control?.scrollIntoView?.({block:'nearest'});
        control?.focus({preventScroll:true});
      } else if (open()) finish(key);
      // 旧档缺少伙伴或规则时保留队列，升级或重新登录后再试，避免锁死界面。
      else if (mandatory()) deferred.add(key);
      schedule();
    });
  }

  window.UnlockGuide = {sync, stop, settled, battleReturn, onReceipt, isObserving: () => Boolean(observer)};
})();
