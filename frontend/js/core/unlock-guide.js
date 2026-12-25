(() => {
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
    awakening: ['技能觉醒', '查看伙伴的觉醒路线与试炼条件，再决定培养方向。', () => growth('skills')],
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
    secondary: ['副修', '在成长中心的技能觉醒页查看已觉醒伙伴的副修路线。', () => growth('skills')],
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

  function storageKey() { return 'starfrost:unlock-guide:v1:' + account; }

  function load(level, rules) {
    if (records.has(account)) return records.get(account);
    let saved;
    try { saved = JSON.parse(localStorage.getItem(storageKey())); } catch (_) {}
    // 仍在启航阶段的旧档可补上当前等级刚开放的引导。
    const includeCurrent = level === rules.gacha || (Store.profile?.voyage && level <= rules.skills);
    const initial = includeCurrent ? Math.max(1, level - 1) : level;
    const value = Number.isSafeInteger(saved?.level) && saved.level > 0 && Array.isArray(saved.queue)
      ? {level:saved.level, queue:[...new Set(saved.queue.filter(key => Object.hasOwn(guides, key)))], voyageSkipped:saved.voyageSkipped}
      : {level:initial, queue:[]};
    records.set(account, value);
    return value;
  }

  function save() {
    try { localStorage.setItem(storageKey(), JSON.stringify(record)); } catch (_) {}
  }

  function activeGuide(rules) {
    if (!record || !rules) return null;
    const feature = record.queue.find(item => rules?.[item] && window.HarborAccess.feature(item) && available(item));
    if (feature) return { feature, goal: null };
    const goal = voyageGoal(rules);
    return goal ? { feature: null, goal } : null;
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
    if (level > record.level) {
      const opened = Object.keys(guides).filter(key => rules[key] > record.level && rules[key] <= level);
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

  function earlyVoyage(rules) {
    const captain = SAVE.captain, book = Store.profile?.voyage;
    const first = book?.chapters?.[0]?.routes?.story?.[0];
    return first && captain?.level < rules?.skills && !SAVE.first_voyage && captain.level !== record.voyageSkipped &&
      (SAVE.cleared?.[first] || captain.xp > 0 || captain.level >= rules.upgrade);
  }

  function nextStoryPoint() {
    const book = Store.profile.voyage;
    let replay;
    for (const chapter of book.chapters) {
      for (const id of chapter.routes.story) {
        const point = book.stages[id];
        if (!point || voyageGate(point) || voyageRemaining(point) === 0) continue;
        if (!SAVE.cleared?.[id]) return point;
        replay = point;
      }
    }
    return replay;
  }

  function voyageGoal(rules) {
    if (!earlyVoyage(rules)) return null;
    const point = nextStoryPoint();
    if (!point) return null;
    const level = SAVE.captain.level;
    const next = Object.keys(guides).filter(key => rules[key] > level).sort((a,b) => rules[a] - rules[b])[0];
    return {point, next, level};
  }

  function watch() {
    if (observer) return;
    observer = new MutationObserver(changes => {
      if (changes.some(change => !panel?.contains(change.target))) schedule();
    });
    observer.observe(document.body, {subtree:true, childList:true, attributes:true,
      attributeFilter:['class', 'hidden', 'open', 'disabled', 'data-page']});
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
    highlight(null);
    panel?.remove();
    panel = null;
  }

  function stop() {
    clearView();
    account = null;
    record = null;
  }

  function finish(key) {
    record.queue = record.queue.filter(item => item !== key);
    save();
    if (!activeGuide(Store.profile?.feature_levels)) {
      clearView();
      return;
    }
    if (panel) panel.hidden = true;
    schedule();
  }

  function available(key) {
    return key !== 'seven-day' || typeof sevenDayVisible !== 'function' || sevenDayVisible();
  }

  function paused(detail) {
    return battleRunning || Store.activeRun || window.WORLD_BOSS_STATE?.battle || window.HarborAccess.pending() ||
      document.body.dataset.page === 'page-battle' || (!detail && document.querySelector('#modal-mask:not(.hidden)')) ||
      document.querySelector('#app.hidden, #voyage-tutorial, #summon-fx:not(.hidden), #game-directory:not([hidden]), dialog[open]');
  }

  function render() {
    frame = 0;
    if (!Store.ready() || account !== Store.authUserId) return stop();
    const rules = Store.profile?.feature_levels;
    const current = activeGuide(rules);
    if (!current) return clearView();
    const { feature, goal } = current;
    const detail = goal && document.querySelector('#modal-mask:not(.hidden) [data-voy-detail]');
    const launch = detail && detail.dataset.voyDetail === goal.point.id ? detail.querySelector('[data-voy-start]') : null;
    if (paused(launch)) {
      highlight(null);
      if (panel && !panel.hidden) panel.hidden = true;
      return;
    }
    if (!panel) {
      panel = document.createElement('article');
      panel.id = 'unlock-guide';
      panel.setAttribute('aria-label','新手引导');
      panel.innerHTML = '<div role="status"><small></small><h2></h2><p></p></div><div class="unlock-actions"><button type="button" data-unlock-open></button><button type="button" data-unlock-skip>跳过引导</button></div>';
      document.body.append(panel);
    }
    if (panel.hidden) panel.hidden = false;
    if (goal) return renderVoyage(rules, goal, launch);
    renderFeature(rules, feature);
  }

  function updatePanel(key, step, label, title, copy, action, control, primary, skip) {
    highlight(control);
    panel.classList.toggle('at-top', !!control && control.getBoundingClientRect().top >= innerHeight / 2);
    if (panel.dataset.unlockFeature === key && panel.dataset.step === step && panel.epoch === Store.sessionEpoch) return;
    panel.dataset.unlockFeature = key;
    panel.dataset.step = step;
    panel.epoch = Store.sessionEpoch;
    panel.querySelector('small').textContent = label;
    panel.querySelector('h2').textContent = title;
    panel.querySelector('p').textContent = copy;
    const button = panel.querySelector('[data-unlock-open]');
    button.hidden = !action;
    button.textContent = action;
    const current = panel, epoch = Store.sessionEpoch;
    const active = () => panel === current && epoch === Store.sessionEpoch && !panel.hidden &&
      !paused(document.querySelector('#modal-mask:not(.hidden) [data-unlock-target]'));
    button.onclick = () => { if (active()) primary(); };
    panel.querySelector('[data-unlock-skip]').onclick = () => { if (active()) skip(); };
  }

  function renderVoyage(rules, {point, next, level}, launch) {
    const action = launch ? '' : '查看推荐关卡';
    const step = launch?.hasAttribute('data-stage-confirm') ? 'formation' : launch ? (launch.disabled ? 'waiting' : 'challenge') : 'route';
    const hint = step === 'formation' ? '调整阵容后，点击高亮的「确认出战」。'
      : step === 'waiting' ? '查看关卡中的出战条件，满足后即可继续挑战。'
      : launch ? '点击高亮的「挑战」继续出航。'
      : '下一站推荐「' + point.name + '」。消耗体力可获得船长经验。';
    const unlock = next ? '升到 ' + rules[next] + ' 级后开放「' + guides[next][0] + '」。' : '';
    updatePanel('voyage', step + ':' + point.id + ':' + level, '启航指引 · 船长 ' + level + ' 级',
      '继续主线', hint + unlock, action, launch, () => {
        openVoyage('story', point.id);
        schedule();
      }, () => {
        record.voyageSkipped = level;
        save();
        if (!activeGuide(rules)) {
          clearView();
          return;
        }
        if (panel) panel.hidden = true;
        schedule();
      });
  }

  function renderFeature(rules, key) {
    const [title, copy, open = () => page(key)] = guides[key];
    const welcome = key === 'gacha' && harborMailMessages().some(msg => msg.id === welcomeId && harborMailPending(msg));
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
      schedule();
    }, () => finish(key));
  }

  window.UnlockGuide = {sync, stop, isObserving: () => Boolean(observer)};
})();
