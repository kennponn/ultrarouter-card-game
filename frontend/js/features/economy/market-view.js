/* The supply counter displays the current profile. All transactions go through market.js. */
const marketView = (() => {
  const art = 'assets/ui/module-replica/shop';
  const themes = {
    card: ['#8b5cf6', '#c084fc', '#f3ecff', '', '每次刷新随机上架 14 位伙伴，每份 5 枚碎片。用同品质的万能石兑换，攒够碎片后可在图鉴合成。'],
    token: ['#1e9bff', '#38bdf8', '#e6f5ff', '', '欢迎光临星霜补给站！今天全店共有 {limit} 次补给额度，右侧还能把站点余额直接换成代币哦～'],
    arena: ['#f59e0b', '#fb923c', '#fff4e0', '竞技荣耀补给', '竞技场的优胜者辛苦啦！新一批挑战券与体力礼包已到港。'],
    dungeon: ['#10b981', '#34d399', '#e6faf3', '航线秘宝兑换', '今日资源航线巡航顺利吗？用副本币换取旅途中需要的补给吧！'],
    expedition: ['#6366f1', '#a855f7', '#eef0ff', '星穹深层珍藏', '越深入星穹远征，收获越丰厚！可兑换的物资也会越来越丰富。'],
  };
  const qualities = {
    white: ['普通', '#94a3b8', '#cbd5e1', '#f1f5f9', '#475569', '#b6c4d1'],
    green: ['优品', '#10b981', '#34d399', '#e6faf3', '#047857', '#46c481'],
    blue: ['精良', '#1e9bff', '#60a5fa', '#e8f4ff', '#1565c0', '#509fff'],
    purple: ['史诗', '#8b5cf6', '#c084fc', '#f3edff', '#6d28d9', '#b579ed'],
    gold: ['传说', '#f59e0b', '#fbbf24', '#fff5dc', '#b45309', '#edc35d'],
    orange: ['炽焰', '#f97316', '#fb923c', '#fff1e6', '#c2410c', '#fa9544'],
    red: ['至臻', '#ef4444', '#f87171', '#fee2e2', '#b91c1c', '#ef6479'],
  };
  const tags = {
    gold: '角色与养成通用货币', stamina: '即时补充 · 受自然上限约束', multi: '资源掉落双倍增益',
    mat_r: 'R角色升星与潜能材料', mat_sr: 'SR角色升星与潜能材料', mat_ssr: 'SSR角色升星与潜能材料',
    arena_challenge_ticket: '额外发起竞技排名挑战', keepsake_lens: '攻击 +2% · 开场怒气 +8',
    keepsake_banner: '防御 +3% · 开场 4% 护盾', keepsake_log: '生命 +3% · 普攻额外回怒 +3',
    carry_stone_green: '藏具强化经验 +20', carry_stone_blue: '藏具强化经验 +60', carry_stone_purple: '藏具强化经验 +160',
    field_notes: '角色经验 +1,200 / 本', expedition_atlas: '角色经验 +3,600 / 本', astral_treatise: '角色经验 +7,200 / 本',
    effort_stone: '基础努力值培养材料', effort_advanced: '5倍努力值高级培养材料', iv_solvent: '工坊六维属性洗练剂',
    training_ink: '角色突破与仪轨必备', gem_ticket: '宝石召唤与升阶专用券', chip_ticket: '芯片召唤与升阶专用券',
  };
  const keeperLines = [
    '诶嘿，指挥官今天想要补给点什么？澄星随时为您打包！',
    '小贴士：体力礼包打开时可以突破自然恢复上限，出航前记得带上哦✨',
    '每天 09:00、14:00、21:00 会准时免费补货，记得常回来看看哦！',
    '点击商品卡可以查看用途与来源，也可以直接点货架上的兑换按钮～',
    '在角色工坊分解卡牌可以得到同品质万能石，用来兑换心仪伙伴的碎片。',
  ];
  const filterNames = {all: '全部', buyable: '可兑换', unowned: '未拥有', owned: '已拥有'};
  const byId = id => document.getElementById(id);
  const fmt = value => Number(value || 0).toLocaleString('zh-CN', {maximumFractionDigits: 4});
  const wallet = id => SAVE.mats?.[id] ?? SAVE[id] ?? 0;
  const owned = id => (SAVE.girls?.[id]?.star || 0) > 0;
  const packs = () => Object.entries(Store.profile.market.packs || {}).filter(([id]) => /^stamina_pack_\d+$/.test(id)).sort((a, b) => a[1] - b[1]);
  const offers = tab => Store.profile.market.offers.filter(item => item.shop === tab && window.HarborAccess?.materialOpen(item.resource) !== false && /^[a-z0-9_]+$/.test(item.id));
  const offer = id => offers(marketTab).find(item => item.id === id);
  const currency = item => item.currency || (item.shop === 'token' ? 'token' : item.shop + '_coin');
  const stockLimit = item => item.shop === 'token' ? Store.profile.market.token_daily_limit : item.limit;
  const tabIcon = tab => `${art}/tabs/tab-${tab}.webp`;
  const uiIcon = id => `<img class="ui-icon" src="${art}/icons/${id}.webp" alt="" draggable="false">`;
  const brand = `<button type="button" class="hud-brand" onclick="navigateBackFromSubpage()" title="返回上一页" aria-label="返回上一页">
    <span class="brand-emblem" aria-hidden="true"><span class="brand-star">✦</span></span>
    <span class="brand-copy"><span class="brand-kicker">STARFROST SUPPLY · 昼光补给厅</span><span class="brand-title">星霜补给站</span></span>
    <span class="market-back">‹ 返回</span></button>`;
  let query = '', filter = 'all', fastBuy = false, speech = '', pokeIndex = 0;
  let epoch, clock, dialogOpener;

  let marketGirlSource = null, marketGirlMap = new Map();
  function marketGirlById(id) {
    if (!id) return undefined;
    if (typeof GIRLS_BY_ID !== 'undefined') return GIRLS_BY_ID.get(id);
    if (typeof GIRLS !== 'undefined' && Array.isArray(GIRLS)) {
      if (marketGirlSource !== GIRLS) {
        marketGirlSource = GIRLS;
        marketGirlMap = new Map(GIRLS.map(entry => [entry.id, entry]));
      }
      return marketGirlMap.get(id);
    }
    return undefined;
  }

  function design(id) {
    const girl = marketGirlById(id);
    if (girl) return {name: girl.name, quality: ({SSR: 'gold', SR: 'purple', S: 'green', R: 'blue', A: 'green', B: 'white'})[girl.rarity] || 'white',
      art: girl.img, girl, use: `每份 5 枚同卡碎片，可用于合成与升星。当前持有 ${fmt(SAVE.girls?.[id]?.shards)} 枚。`};
    const item = {...ITEM_ICON_DATA.items[id], ...Store.profile.items?.items?.[id]};
    const sprite = item.sprite || (ITEM_ICON_DATA.sprites[item.icon] ? item.icon : 'chest');
    return {...item, name: item.name || id, quality: item.quality || 'white', art: `assets/ui/items/${sprite}.webp`};
  }

  function icon(id) {
    const item = design(id), quality = ITEM_ICON_DATA.frames.includes(item.quality) ? item.quality : 'white';
    const frame = new URL(`assets/ui/items/frame-${quality}.webp`, document.baseURI).href;
    return `<span class="item-icon" role="img" aria-label="${esc(item.name)}" style="--quality:${(qualities[quality] || qualities.white)[5]};--frame:url('${esc(frame)}')"><img src="${esc(item.art)}" alt="" loading="lazy" draggable="false"></span>`;
  }

  function inventory() {
    const resources = new Set(['gold', 'token', 'stamina', 'multi', ...packs().map(([id]) => id)]);
    for (const item of Store.profile.market.offers) {
      resources.add(currency(item));
      if (item.shop !== 'card') resources.add(item.resource);
    }
    for (const rarity of ['b','a','r','s','sr','ssr']) resources.add('card_stone_' + rarity);
    return {items: [...resources].filter(id => wallet(id) > 0), girls: GIRLS.filter(girl => owned(girl.id))};
  }

  function hud() {
    const bag = inventory(), count = packs().reduce((sum, [id]) => sum + wallet(id), 0);
    const pills = [['stamina', '体力' + (count ? ` · ${count}包` : ''), `${fmt(SAVE.stamina)} / ${fmt(SAVE.staminaMax)}`, 'focus-packs'],
      ['token', '代币', fmt(SAVE.token), 'goto-exchange'], ['gold', '金币', fmt(SAVE.gold), '']];
    return `<header class="game-hud" aria-label="补给站顶栏">${brand}<div class="hud-right"><div class="hud-wallet" aria-label="快捷资产栏">${pills.map(([id, label, value, action]) => {
      const tag = action ? 'button' : 'div';
      return `<${tag} ${action ? `type="button" data-market-action="${action}"` : ''} class="hud-pill hud-pill-${id} ${id === 'stamina' && SAVE.stamina > SAVE.staminaMax ? 'is-overflow' : ''}"><img class="hud-pill-icon" src="assets/ui/items/${id}.webp" alt=""><span class="hud-pill-meta"><span class="hud-pill-label">${label}</span><span class="hud-pill-val">${value}</span></span>${action ? '<span class="hud-plus" aria-hidden="true">+</span>' : ''}</${tag}>`;
    }).join('')}</div><button type="button" class="hud-bag-btn" data-market-action="bag">${uiIcon('bag')}<span class="hud-bag-text"><strong>补给背包</strong><small>${bag.items.length} 项${bag.girls.length ? ` · ${bag.girls.length} 角色` : '库存'}</small></span></button></div></header>`;
  }

  function tabs() {
    return `<nav class="shop-tabs" aria-label="补给商店">${Object.entries(GAME_MARKETS).filter(([key])=>marketOpen(key)).map(([tab, [name]]) => {
      const [accent, accent2, tint, sub] = themes[tab];
      const caption = tab === 'card' ? `${offers(tab).length}位伙伴碎片` : tab === 'token' ? `每日共享${Store.profile.market.token_daily_limit}次` : sub;
      return `<button type="button" class="shop-tab-btn" data-shop-tab="${tab}" aria-pressed="${tab === marketTab}" style="--tab-accent:${accent};--tab-accent-2:${accent2};--tab-tint:${tint}"><img class="shop-tab-icon" src="${tabIcon(tab)}" alt="" draggable="false"><span class="shop-tab-meta"><span class="shop-tab-name">${name}</span><span class="shop-tab-sub">${caption}</span></span></button>`;
    }).join('')}</nav>`;
  }

  function countdown() {
    const deadline = marketTab === 'token' ? SAVE.market.token_next : SAVE.market.next;
    const seconds = Math.max(0, Math.floor((deadline - Store.serverNow()) / 1000));
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
  }

  function hero(list) {
    const isToken = marketTab === 'token', isCard = marketTab === 'card', rules = Store.profile.market;
    const curr = isToken ? 'token' : marketTab + '_coin', limit = rules.token_daily_limit, left = tokenShopRemaining();
    const balance = isCard ? `<div class="wallet-stones">${['B','A','R','S','SR'].map((r, index) => `<button type="button" class="stone-chip" data-stone="${r}" style="--stone-color:${['#94a3b8','#10b981','#2e9bff','#d97706','#8b5cf6'][index]}" title="在角色工坊分解卡牌可以得到同品质万能石"><span class="stone-dot"></span>${r} 万能石 <b>${fmt(wallet('card_stone_' + r.toLowerCase()))}</b></button>`).join('')}</div>` : `<div class="currency-highlight">${icon(curr)}<span>我的${GAME_MARKETS[marketTab][1]}</span><b>${fmt(wallet(curr))}</b></div>`;
    const rule = isToken ? `零点重置 · 共用${limit}次` : '09/14/21点补货 · ' + (isCard ? '每份 5 碎片' : '独立库存');
    const refresh = marketRefreshAllowed(marketTab), canRestock = SAVE.token >= marketRefreshPrice(marketTab) && (isCard || list.some(item => shopRemaining(item) < item.limit));
    return `<section class="shop-hero" aria-label="当前商店看板"><button type="button" class="hero-keeper" data-market-action="keeper" aria-label="和店长澄星互动"><span class="keeper-stage"><img class="keeper-img" src="${art}/shopkeeper.webp" alt="店长澄星" draggable="false"><span class="keeper-tag">店长 · 澄星</span></span></button>
      <div class="hero-main"><div class="hero-title-row"><img class="hero-shop-badge" src="${tabIcon(marketTab)}" alt=""><h2>${GAME_MARKETS[marketTab][0]}</h2><span class="hero-rule-chip">${rule}</span></div>
      <p class="keeper-speech"><strong>澄星：</strong><span>${esc(speech || themes[marketTab][4].replace('{limit}', limit))}</span></p>
      <div class="hero-status-row"><div class="hero-currency-box">${balance}</div>${isToken ? `<span class="daily-meter">今日剩余 <b data-token-shop-remaining>${left}</b> / ${limit} <span class="meter-track"><span class="meter-fill" style="width:${limit ? 100 * left / limit : 0}%"></span></span></span>` : ''}
      <span class="countdown-pill">${isToken ? '零点重置' : '免费补货倒计时'} <b id="market-countdown" aria-live="off">${countdown()}</b></span></div></div>
      <div class="hero-actions"><button type="button" class="action-chip-btn" data-market-action="${refresh ? 'restock' : 'sync'}" ${refresh && !canRestock ? 'disabled' : ''}>${uiIcon('refresh')}<span>${refresh ? marketRefreshPrice(marketTab) + ' 代币刷新本店' : '同步商店'}</span></button>
      <span class="hero-next-time">${isToken ? '下次重置' : '下次免费补货'} ${esc(marketTime(isToken ? SAVE.market.token_next : SAVE.market.next))}</span></div></section>`;
  }

  function exchangePanel() {
    if (!Store.profile.token_exchange) return '';
    const max = tokenExchangeMax();
    return `<section class="token-exchange" id="market-exchange" aria-label="站点余额兑换代币"><div class="panel-head"><div class="panel-title-wrap">${uiIcon('exchange')}<h3>星能直兑台 · 1 E = 1 代币</h3><span class="panel-badge">余额 <strong>${fmt(quotaToE(SITE_ACCOUNT?.quota || 0))} E</strong></span></div>
      <div class="exchange-quick-row">${[10,50,100,'max'].map(n => `<button type="button" class="quick-amt-btn" data-quick-exchange="${n}" ${max < (n === 'max' ? 1 : n) ? 'disabled' : ''}>${n === 'max' ? '拉满' : n}</button>`).join('')}</div></div>
      <div class="token-exchange-controls"><div class="exchange-input-wrap"><label class="sr-only" for="token-exchange-count">兑换数量（整数）</label><input id="token-exchange-count" type="number" inputmode="numeric" min="1" max="${max}" step="1" value="${Math.max(1, Math.min(10, max))}" aria-describedby="token-exchange-cost" ${max ? '' : 'disabled'}></div>
      <button type="button" id="token-exchange-submit" class="gbtn gbtn-primary" onclick="confirmTokenExchange()">兑换代币</button><button type="button" class="action-chip-btn" data-market-action="sync">同步余额</button></div><p id="token-exchange-cost" class="exchange-cost-line" aria-live="polite"></p></section>`;
  }

  function packPanel() {
    const list = packs();
    if (!list.length) return '';
    const overflow = SAVE.stamina > SAVE.staminaMax;
    return `<section class="stamina-bar" id="market-packs" aria-label="快捷体力补给"><div class="panel-head"><div class="panel-title-wrap">${icon('stamina')}<h3>快捷体力补给</h3></div><span class="stamina-stat ${overflow ? 'is-overflow' : ''}"><span>体力 ${fmt(SAVE.stamina)} / ${fmt(SAVE.staminaMax)}${overflow ? ' (溢出)' : ''}</span><span class="stamina-meter"><span class="stamina-meter-fill" style="width:${Math.min(100, 100 * SAVE.stamina / Math.max(1, SAVE.staminaMax))}%"></span></span></span></div>
      <div class="packs-list">${list.map(([id, size]) => `<button type="button" class="pack-btn" data-pack="${id}" ${wallet(id) ? '' : 'disabled'}>${icon(id)}<span>+${size} 体力</span><span class="pack-qty">×${fmt(wallet(id))}</span></button>`).join('')}</div></section>`;
  }

  function toolbar(list) {
    const acquired = list.filter(item => owned(item.resource)).length;
    const counts = {all: list.length, buyable: list.filter(item => !shopBlockReason(item)).length, owned: acquired, unowned: list.length - acquired};
    return `<div class="card-toolbar" aria-label="角色筛选工具栏"><div class="search-box"><span class="search-icon" aria-hidden="true">⌕</span><input id="market-card-search" type="search" placeholder="搜索角色名称，如：霜音、锦鲤、苏兰..." aria-label="搜索角色名称" value="${esc(query)}"><button type="button" class="search-clear" data-market-action="clear-search" aria-label="清空搜索" ${query ? '' : 'hidden'}>×</button></div>
      <div class="filter-pills" role="group" aria-label="角色状态筛选">${Object.entries(filterNames).map(([id, name]) => `<button type="button" class="filter-pill" data-card-filter="${id}" aria-pressed="${filter === id}">${name} (${counts[id]})</button>`).join('')}</div></div>`;
  }

  function tile(item) {
    const d = design(item.resource), isCard = item.shop === 'card' && d.girl, isToken = item.shop === 'token';
    const [label, color, color2, bg, ink] = qualities[d.quality] || qualities.blue;
    const left = shopRemaining(item), reason = shopBlockReason(item), cur = currency(item), price = `${item.price} ${shopCurrencyName(item)}`;
    const stock = isToken ? `全店今日共剩 ${left} / ${stockLimit(item)} 次` : `个人剩余 ${left} / ${item.limit}`;
    const buy = `<button type="button" class="gbtn ${isCard ? 'gbtn-violet' : 'gbtn-primary'}" data-buy="${item.id}" onclick="confirmShopItem('${item.id}')" aria-label="${esc(`${reason || '兑换'} ${d.name}${isCard ? '碎片' : ''} ×${item.amount}，${price}`)}" ${reason ? 'disabled' : ''}><span class="buy-btn-content"><span class="buy-action-word">${esc(reason || '兑换')}</span><span class="sub"><span class="item-token" aria-label="${esc(price)}">${icon(cur)}<span>${fmt(item.price)}<span class="sr-only"> ${esc(shopCurrencyName(item))}</span></span></span></span></span></button>`;
    const count = `<b class="item-tile-count">×${item.amount}</b>`;
    const tag = Store.profile.market.packs?.[item.resource] ? `体力 +${Store.profile.market.packs[item.resource]} · 可超自然上限` : (/^mat_/.test(item.resource) && window.HarborAccess?.feature("potential")===false ? "角色升星材料" : tags[item.resource]) || d.effect || d.use || '培养补给';
    const body = isCard ? `<div class="card-art-frame"><img class="card-art-img" src="${esc(d.art)}" alt="${esc(d.name)}" loading="lazy" draggable="false"><div class="card-art-scrim"></div><span class="card-rarity-ribbon">${esc(d.girl.rarity)}</span>
      <span class="card-own-pill ${owned(item.resource) ? 'is-owned' : ''}">${owned(item.resource) ? '已拥有' : '未拥有'} · 碎片 ${fmt(SAVE.girls?.[item.resource]?.shards)}</span><div class="card-name-overlay"><h3 class="card-char-name">${esc(d.name)}</h3>${count}</div></div>
      <div class="card-foot"><div class="card-foot-note"><span>同卡碎片 ×${item.amount}</span><span>剩 ${left}/${item.limit}</span></div>${buy}</div><span class="sr-only">${esc(d.use)}</span>` : `<span class="supply-glow-bar"></span><div class="card-top-badges"><span class="rarity-pill">${label}</span><span class="stock-pill ${left <= 1 ? 'is-low' : ''}">${isToken ? `今日剩 ${left}` : `限购 ${left}/${item.limit}`}</span></div>
      <div class="supply-stage">${icon(item.resource)}${count}</div><div class="supply-info"><h3 class="supply-name">${esc(d.name)}</h3><p class="supply-tag" title="${esc(tag)}">${esc(tag)}</p></div>${buy}`;
    return `<article class="shop-item shop-${esc(item.resource)} ${isCard ? 'is-card' : 'is-supply'} ${left ? '' : 'is-soldout'}" tabindex="0" data-shop-offer="${item.id}" data-item-compact="true" aria-label="${esc(`${d.name}，数量 ${item.amount}，${stock}`)}" style="--q-color:${color};--q-color-2:${color2};--q-bg:${bg};--q-ink:${ink}">${body}<span class="sr-only shop-stock">${stock}</span></article>`;
  }

  function grid(list) {
    if (marketTab === 'card') {
      const search = query.trim().toLowerCase();
      list = list.filter(item => design(item.resource).name.toLowerCase().includes(search) &&
        (filter === 'all' || (filter === 'buyable' ? !shopBlockReason(item) : owned(item.resource) === (filter === 'owned'))));
    }
    if (list.length) return list.map(tile).join('');
    return `<div class="empty-catalog"><p>${marketTab === 'card' ? '没有找到符合条件的伙伴碎片' : '本期暂无商品'}</p>${marketTab === 'card' ? '<button type="button" class="gbtn" data-market-action="reset-search">显示全部角色</button>' : ''}</div>`;
  }

  function resetTab() { query = ''; filter = 'all'; speech = ''; }
  function rulesNote(isToken) {
    const description = GAME_MARKETS[marketTab][2];
    const short = {card: '分解卡牌获得万能石，同品质兑换碎片。', arena: '参加排名挑战及领取排名奖励获得竞技场币。'}[marketTab] || description;
    const schedule = isToken ? `所有商品每天共用 ${Store.profile.market.token_daily_limit} 次购买，北京时间零点重置；余额兑换不占次数。` : '库存独立，北京时间 09:00、14:00、21:00 免费补满；本店刷新不影响代币商店购买次数。';
    const extra = isToken ? '当日购买次数按账号统计，站点余额与体力礼包的使用情况可在顶栏核对。' : '单店补货不影响代币商店的每日购买次数。';
    return `<details class="market-rules"><summary class="social-note" title="展开购买规则">${esc(short)} ${schedule}</summary><p class="social-note">${short === description ? '' : esc(description) + ' '}${extra}</p></details>`;
  }
  function say(line) {
    speech = line;
    const bubble = byId('shop-body')?.querySelector('.keeper-speech span');
    if (bubble) bubble.textContent = line;
  }
  function paint() {
    if (!marketOpen(marketTab)) marketTab="token";
    if (epoch !== Store.sessionEpoch) { epoch = Store.sessionEpoch; fastBuy = false; resetTab(); }
    hideTip();
    const root = byId('shop-body'), list = offers(marketTab), isCard = marketTab === 'card', isToken = marketTab === 'token';
    const exchange = isToken ? exchangePanel() : '';
    root.innerHTML = `${hud()}${tabs()}${hero(list)}<div class="utility-row ${exchange ? 'has-exchange' : ''}">${exchange}${packPanel()}</div>${isCard ? toolbar(list) : ''}
      <div class="shop-section-head"><div class="section-head-left"><span class="section-label"><span class="section-dot"></span><span>${isCard ? `伙伴碎片 · 共 ${list.length} 位` : `本期精选货架 · 共 ${list.length} 件`}</span></span>${rulesNote(isToken)}</div>
      <button type="button" class="fast-buy-toggle" data-market-action="fast-buy" aria-pressed="${fastBuy}" title="开启后点击商品按钮直接兑换">⚡ 极速直购：${fastBuy ? '已开启' : '关闭'}</button></div>
      <div id="market-grid" class="shop-grid ${isCard ? 'is-card-grid' : ''}">${grid(list)}</div>`;
    root.onclick = onClick;
    root.oninput = onInput;
    root.onpointerover = e => {
      const tile = e.target.closest('[data-stone],[data-shop-offer]');
      if (tile && e.pointerType !== 'touch') showTip(tile);
    };
    root.onpointerout = e => {
      if (e.target.closest('[data-stone],[data-shop-offer]') && !e.relatedTarget?.closest?.('[data-stone],[data-shop-offer]')) showTip(document.activeElement?.closest('[data-stone],[data-shop-offer]'));
    };
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', hideTip);
    window.UI?.enhanceContainer?.(root);
    root.onkeydown = e => {
      if (e.key === 'Escape') hideTip();
      if (['Enter',' '].includes(e.key) && e.target.matches('[data-shop-offer]')) { e.preventDefault(); e.target.click(); }
    };
  }

  function refreshGrid() {
    hideTip();
    byId('market-grid').innerHTML = grid(offers('card'));
    byId('shop-body').querySelectorAll('[data-card-filter]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.cardFilter === filter)));
    byId('shop-body').querySelector('.search-clear').hidden = !query;
  }
  function onInput(event) {
    if (event.target.id === 'token-exchange-count') updateTokenExchange();
    if (event.target.id === 'market-card-search') { query = event.target.value; refreshGrid(); }
  }
  async function selectTab(tab) {
    if (!Object.hasOwn(GAME_MARKETS, tab) || !marketOpen(tab)) return;
    resetTab(); marketTab = tab;
    if (await loadGameMarket()) byId('shop-body').querySelector(`[data-shop-tab="${tab}"]`)?.focus({preventScroll: true});
  }
  async function onClick(event) {
    const btn = event.target.closest('button');
    if (!btn) {
      const tile = event.target.closest('[data-shop-offer]');
      if (tile) details(offer(tile.dataset.shopOffer));
      return;
    }
    if (btn.disabled) return;
    const data = btn.dataset;
    if (data.stone) return say(`在角色工坊分解 ${data.stone} 品质卡牌可以得到 ${data.stone} 万能石。`);
    if (data.shopTab) return selectTab(data.shopTab);
    if (data.pack) return openStaminaPack(data.pack, Store.sessionEpoch);
    if (data.quickExchange) {
      byId('token-exchange-count').value = data.quickExchange === 'max' ? tokenExchangeMax() : Number(data.quickExchange);
      return updateTokenExchange();
    }
    if (data.cardFilter) { filter = data.cardFilter; return refreshGrid(); }
    switch (data.marketAction) {
      case 'bag': return openBag();
      case 'sync': return renderShop();
      case 'restock': return confirmMarketRefresh(marketTab);
      case 'keeper': return say(keeperLines[pokeIndex++ % keeperLines.length]);
      case 'focus-packs': byId('market-packs')?.scrollIntoView({block: 'center'}); break;
      case 'goto-exchange':
        if (marketTab !== 'token') await selectTab('token');
        if (document.body.dataset.page !== 'page-shop') return;
        byId('market-exchange')?.scrollIntoView({block: 'center'});
        byId('token-exchange-count')?.focus({preventScroll: true});
        break;
      case 'fast-buy':
        fastBuy = !fastBuy;
        btn.setAttribute('aria-pressed', String(fastBuy));
        btn.textContent = `⚡ 极速直购：${fastBuy ? '已开启' : '关闭'}`;
        say(fastBuy ? '已开启极速直购！点货架上的兑换按钮，就能直接订购这份补给。' : '已切回确认模式，每次兑换前澄星都会先为您核对清单哦！');
        toast(fastBuy ? '已开启极速直购' : '已关闭极速直购');
        break;
      case 'reset-search': filter = 'all'; // fall through to clear the text as well
      case 'clear-search': query = ''; byId('market-card-search').value = ''; refreshGrid(); byId('market-card-search').focus(); break;
    }
  }

  function hideTip() { const tip = byId('market-item-tip'); if (tip) tip.hidden = true; }
  function onFocusIn(event) { showTip(event.target.closest('[data-stone],[data-shop-offer]')); }
  function positionFocusedTip() {
    if (byId('market-item-tip')?.hidden) return;
    const tile = document.activeElement?.closest('[data-stone],[data-shop-offer]');
    const bounds = tile?.getBoundingClientRect();
    if (bounds && bounds.bottom > 0 && bounds.top < innerHeight) showTip(tile);
    else hideTip();
  }
  function showTip(tile) {
    const tip = byId('market-item-tip');
    if (!tip || !tile || document.querySelector('#modal-mask:not(.hidden)')) return hideTip();
    if (tile.dataset.stone) {
      const grade = esc(tile.dataset.stone);
      tip.innerHTML = `<strong>${grade} 万能石</strong><p>在角色工坊分解卡牌可以得到同品质万能石，可兑换 ${grade} 伙伴碎片。</p>`;
    } else {
      const item = offer(tile.dataset.shopOffer);
      if (!item) return;
      const d = design(item.resource);
      tip.innerHTML = `<strong>${esc(d.name)}${d.girl ? '碎片' : ''} ×${item.amount}</strong><p>${esc(d.use || tags[item.resource] || '培养补给')}</p>${d.effect ? `<p>${esc(d.effect)}</p>` : ''}<p>${item.shop === 'token' ? '今日共剩' : '个人剩余'} ${shopRemaining(item)} / ${stockLimit(item)}</p><p>消耗 ${item.price} ${esc(shopCurrencyName(item))}</p>${d.girl ? '<p>分解卡牌可以得到同品质万能石。</p>' : ''}`;
    }
    tip.hidden = false;
    const r = tile.getBoundingClientRect();
    tip.style.left = Math.max(10, Math.min(innerWidth - tip.offsetWidth - 10, r.left)) + 'px';
    tip.style.top = Math.max(10, r.bottom + 8 + tip.offsetHeight > innerHeight - 10 ? r.top - tip.offsetHeight - 8 : r.bottom + 8) + 'px';
  }

  function dialog(title, content) {
    hideTip();
    if (!document.activeElement.closest('.market-dialog')) dialogOpener = document.activeElement;
    showModal(`<section class="market-dialog" role="dialog" aria-modal="true" aria-labelledby="market-dialog-title"><header class="modal-head"><div class="modal-head-title"><span class="modal-spark" aria-hidden="true">✦</span><h2 id="market-dialog-title">${esc(title)}</h2></div><button type="button" class="close" onclick="marketView.dismiss()" aria-label="关闭">×</button></header><div class="market-modal-body">${content}</div></section>`);
    const panel = byId('modal-box').querySelector('.market-dialog');
    panel.querySelector('.close').focus({preventScroll: true});
    panel.onkeydown = e => {
      if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
      if (e.key !== 'Tab') return;
      const buttons = [...panel.querySelectorAll('button:not(:disabled),select:not(:disabled)')];
      const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
      if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? buttons.at(-1) : buttons[0]).focus(); }
    };
  }
  function dismiss() { closeModal(); if (dialogOpener?.isConnected) dialogOpener.focus({preventScroll: true}); }
  function actions(handler, label, attributes = '') {
    return `<div class="modal-btns"><button type="button" class="gbtn" onclick="marketView.dismiss()">${handler ? '取消' : '关闭'}</button>${handler ? `<button type="button" class="gbtn gbtn-primary" ${attributes} onclick="${handler}">${label}</button>` : ''}</div>`;
  }
  function ledger(cells) {
    return `<div class="modal-ledger">${cells.map(([label, before, after]) => `<div class="ledger-cell"><small>${esc(label)}</small><strong>${esc(before)}${after === undefined ? '' : `<span class="ledger-arrow">→</span>${esc(after)}`}</strong></div>`).join('')}</div>`;
  }
  function preview(item, count = 1) {
    const d = design(item.resource);
    return `<div class="modal-preview">${d.girl ? `<img class="modal-card-portrait" src="${esc(d.art)}" alt="${esc(d.name)}">` : icon(item.resource)}<div class="modal-preview-info"><strong>${esc(d.name)}${d.girl ? '碎片' : ''} ×${item.amount * count}</strong>
      ${[d.use || tags[item.resource], d.effect, d.source && '获取途径：' + d.source].filter(Boolean).map(text => `<p>${esc(text)}</p>`).join('')}<div class="modal-meta-tags"><span class="modal-tag">${item.shop === 'token' ? `全店今日共剩 ${shopRemaining(item)} 次；本次占用 ${count} 次` : `个人剩余 ${shopRemaining(item)} / ${item.limit}`}</span><span class="modal-tag">消耗 ${item.price * count} ${esc(shopCurrencyName(item))}</span></div></div></div>`;
  }
  function details(item) {
    if (!item) return;
    const reason = shopBlockReason(item);
    dialog(design(item.resource).name, preview(item) + actions(reason ? '' : `confirmShopItem('${item.id}')`, '立即兑换'));
  }
  function confirmPurchase(item, slot, session) {
    const before = shopBalance(item.shop, item), isToken = item.shop === 'token', stock = isToken ? tokenShopUsed() : shopRemaining(item);
    const max = shopPurchaseMax(item);
    if (max < 1) return;
    const quantity = max > 1 ? `<div class="market-quantity"><label>兑换份数 <select id="market-buy-count">${Array.from({length:max}, (_,i) => `<option value="${i+1}">${i+1} 份</option>`).join('')}</select></label><button type="button" class="action-chip-btn" id="market-buy-max">最大 ${max} 份</button></div>` : '';
    const summary = count => preview(item, count) + ledger([
      [shopCurrencyName(item) + '变化', fmt(before), fmt(before - item.price * count)],
      [isToken ? '今日全店次数' : '本期剩余库存', String(stock), `${stock + (isToken ? count : -count)} / ${stockLimit(item)}`],
    ]);
    dialog(item.shop === 'card' ? '确认兑换碎片' : '确认兑换补给', quantity + `<div id="market-buy-summary" aria-live="polite">${summary(1)}</div>` +
      actions(`buyShopItem('${item.id}',${slot},${session},Number(document.getElementById('market-buy-count')?.value || 1))`, '确认兑换'));
    const field = byId('market-buy-count');
    if (field) {
      field.onchange = () => { byId('market-buy-summary').innerHTML = summary(Number(field.value)); };
      byId('market-buy-max').onclick = () => { field.value = String(max); field.onchange(); };
    }
  }
  function confirmRefresh(shop, price) {
    const card = shop === 'card';
    dialog(`刷新${GAME_MARKETS[shop][0]}？`, `<p>消耗 <strong>${price} 代币</strong>，${card ? '重新随机抽取 14 位伙伴的碎片，当前货架将被替换' : '立即补满本店个人库存'}。下次免费补货时间不变。</p>` + ledger([
      ['代币变化', fmt(SAVE.token), fmt(SAVE.token - price)], ['补货范围', (card ? '随机刷新' : '仅补满') + GAME_MARKETS[shop][0]],
    ]) + actions(`refreshMarketStock('${shop}',${shopQuoteSlot({shop})},${Store.sessionEpoch})`, '确认刷新'));
  }
  function confirmExchange(count) {
    const before = Number(quotaToE(SITE_ACCOUNT.quota));
    dialog('确认兑换代币', `<p>从站点余额扣除 <strong>${fmt(count)} E</strong>，获得 <strong>${fmt(count)} 代币</strong>。代币不能换回余额，此次兑换不占商店购买次数。</p>` + ledger([
      ['站点余额', `${fmt(before)} E`, `${fmt(before - count)} E`], ['持有代币', fmt(SAVE.token), fmt(SAVE.token + count)],
    ]) + actions(`exchangeTokens(${count},${Store.sessionEpoch})`, '确认兑换', 'data-exchange-confirm'));
  }

  function bagContent(tab) {
    const bag = inventory();
    const entries = tab === 'girls' ? [] : bag.items.map(id => {
      const d = design(id);
      return `<article>${icon(id)}<span><strong>${esc(d.name)} ×${fmt(wallet(id))}</strong><small>${esc(tags[id] || d.use || '补给资源')}</small></span></article>`;
    });
    if (tab !== 'items') for (const girl of bag.girls) entries.push(`<article>${icon(girl.id)}<span><strong>${esc(girl.name)} · 已拥有</strong><small>同卡碎片 ×${fmt(SAVE.girls[girl.id].shards)}</small></span></article>`);
    return `<div class="bag-tabs" role="group" aria-label="背包分类">${[['all','全部',bag.items.length + bag.girls.length],['items','资源材料',bag.items.length],['girls','已获角色',bag.girls.length]].map(([id, name, count]) => `<button type="button" class="bag-tab-btn" data-bag-tab="${id}" aria-pressed="${tab === id}" onclick="marketView.bagTab('${id}')">${name} (${count})</button>`).join('')}</div>
      <div class="bag-list">${entries.join('') || '<div class="bag-empty">暂无该类补给</div>'}</div><button type="button" class="action-chip-btn bag-full" onclick="closeModal();nav('page-bag')">打开完整背包 ›</button>`;
  }
  function openBag() { dialog('我的补给背包', bagContent('all')); }
  function bagTab(tab) {
    const body = byId('modal-box').querySelector('.market-modal-body');
    body.innerHTML = bagContent(tab);
    body.querySelector(`[data-bag-tab="${tab}"]`).focus({preventScroll: true});
  }
  function loading(root, failed) {
    hideTip();
    root.innerHTML = `<header class="game-hud">${brand}</header><div class="market-load" role="status">${failed ? '未取得商店档案。<button type="button" class="action-chip-btn" onclick="renderShop()">重新同步</button>' : '正在读取个人库存…'}</div>`;
  }
  function startClock() {
    clearInterval(clock);
    window.addEventListener('scroll', positionFocusedTip, true);
    window.addEventListener('resize', positionFocusedTip);
    clock = setInterval(() => {
      if (document.body.dataset.page !== 'page-shop' || !Store.ready() || epoch !== Store.sessionEpoch) return leave();
      const label = byId('market-countdown');
      if (label) label.textContent = countdown();
    }, 1000);
  }
  function leave() {
    clearInterval(clock); clearTimeout(marketTimer);
    window.removeEventListener('scroll', positionFocusedTip, true);
    window.removeEventListener('resize', positionFocusedTip);
    hideTip(); resetTab(); fastBuy = false; dialogOpener = null;
  }
  return {offer, paint, resetTab, loading, startClock, leave, say, confirmPurchase, confirmExchange, confirmRefresh, bagTab, dismiss, get fastBuy() { return fastBuy; }};
})();
