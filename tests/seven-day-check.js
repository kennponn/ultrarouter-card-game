const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const catalog = name => JSON.parse(read(`backend/model/catalogs/gacha_${name}.json`));

function setup(t, overrides = {}) {
  const dom = new JSDOM(read('index.html'), {
    url: 'https://game.test/gacha/',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  const d = w.document;
  const calls = [];
  const replays = [];
  const workshops = [];
  const navCalls = [];
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const scripts = JSON.parse(read('frontend/manifest.json')).scripts.filter(file => !file.endsWith('/main.js'));
  w.eval(scripts.map(read).join('\n;\n') + `
    requireGame = () => true;
    renderTopbar = () => { if (typeof renderSevenDayBadge === 'function') renderSevenDayBadge(); };
    toast = () => {};
    window.sdTest = {
      Store,
      renderSevenDay,
      renderSevenDayBadge,
      clearSevenDay,
      sevenDayReady,
      sevenDayVisible,
      playRewardReceipt,
      receipts() { return { history: rewardHistory.length, pending: rewardRevealQueue.length }; },
      sevenDayEntry,
      openChoiceChest,
      confirmChoiceChest,
      choiceChestSpec,
      choiceChestOption,
      setSave(s) { SAVE = s; },
      setHooks(hooks) {
        if (hooks.showActivityBattle) showActivityBattle = hooks.showActivityBattle;
        if (hooks.openWorkshop) openWorkshop = hooks.openWorkshop;
        if (hooks.nav) nav = hooks.nav;
      }
    };
  `);

  const api = w.sdTest;
  const store = api.Store;
  store.profile = Object.fromEntries(
    ['items', 'seven_day', 'gems', 'chips_v4', 'curios', 'cultivation', 'equipment', 'artifact_grades', 'training'].map(k => [k, catalog(k)])
  );
  store.ready = () => true;
  store.sessionEpoch = 1;
  store.serverNow = () => Date.UTC(2026, 11, 22, 4);

  const sevenDay = {
    version: 2,
    started_at: Date.UTC(2026, 11, 21, 0),
    start_day: '2026-12-21',
    ends_at: Date.UTC(2027, 0, 4, 0),
    current_day: 2,
    expired: false,
    settled: false,
    spark: 240,
    medals: 185,
    seals: 4,
    chain_pct: 20,
    wish_girl: 'c07',
    wish_tri: 'gem_choice_chest_red',
    tracks: { '1': 'focus', '2': 'squad' },
    metrics: {
      card_level_up: 30,
      gear_level_up: 15,
      gear_star_up: 0,
      gear_max_level: 18,
      gear_squad_30: 24
    },
    claimed: { d2_s1: true },
    seals_by_day: { '1': true },
    supplies: { d2_sup1: 0 },
    trials: {
      '2': {
        cleared: false,
        best_damage: 148600,
        last_damage: 148600,
        target_damage: 120000,
        atk_gain_pct: 184,
        def_gain_pct: 242,
        power_before: 10000,
        power_now: 12400,
        attempts: 1
      }
    },
    base_power: 10000,
    base_atk: 2000,
    base_front_def: 1200,
    ...overrides
  };

  const save = {
    seven_day: sevenDay,
    girls: { c04: { star: 3 }, c07: { star: 3 } },
    squad: ['c07', 'c04'],
    mats: { purple_tri_choice: 1, red_tri_choice: 1, season_harbor_ssr: 1 },
    gem_inventory: {},
    chip_inventory: {},
    curio_inventory: {},
    carry_inventory: {},
    sigils: {},
    daily: { date: '2026-12-22' },
    progression: {}
  };

  api.setSave(save);
  api.setHooks({
    showActivityBattle(payload) { replays.push([payload]); },
    openWorkshop(id, tab) {
      workshops.push([id, tab]);
      d.body.dataset.page = 'page-cultivation';
    },
    nav(page) {
      navCalls.push(page);
      d.body.dataset.page = page;
      if (page === 'page-seven-day') api.renderSevenDay();
    }
  });

  store.mutate = async (action, params) => {
    calls.push([action, JSON.parse(JSON.stringify(params || {}))]);
    if (action === 'seven_day_track') {
      sevenDay.tracks[String(params.count)] = params.choice;
      return { drops: [] };
    }
    if (action === 'seven_day_claim') {
      sevenDay.claimed[params.item_id] = true;
      const step = store.profile.seven_day.days.flatMap(day => day.steps).find(step => step.id === params.item_id);
      if (step) sevenDay.spark += step.spark;
      return { drops: ['星锻矿 ×25'] };
    }
    if (action === 'seven_day_claim_all') {
      if (params.choice === 'milestones') sevenDay.claimed.m100 = true;
      else sevenDay.claimed.d2_s2 = true;
      return { artifact_loot: [{ item_id: 'forge_ore', quantity: 25 }], drops: ['星锻矿 ×25'] };
    }
    if (action === 'seven_day_trial') {
      sevenDay.trials[String(params.count)] = { ...sevenDay.trials[String(params.count)], cleared: true, attempts: 2 };
      return {
        activity_battle: { mode: 'seven_day', name: '试锋 · 锻炉坚壁', report: { win: true, rounds: 3,
          stats: { cards: [[{ damage: 130 }], [{ taken: 130 }]] } }, drops: ['星锻矿 ×30'] },
        drops: ['星锻矿 ×30']
      };
    }
    if (action === 'seven_day_supply_buy') {
      sevenDay.supplies[params.item_id] = (sevenDay.supplies[params.item_id] || 0) + 1;
      sevenDay.medals -= 20;
      return { drops: ['星锻矿 ×30'] };
    }
    if (action === 'seven_day_wish_set') {
      sevenDay.wish_girl = params.choice;
      sevenDay.wish_tri = params.item_id;
      return { drops: [] };
    }
    if (action === 'choice_chest_open') {
      save.mats[params.item_id] = Math.max(0, (save.mats[params.item_id] || 1) - 1);
      return { artifact_loot: [{ item_id: params.choice, quantity: 1 }], drops: ['自选宝箱已开启'] };
    }
    return { drops: [] };
  };

  d.body.dataset.page = 'page-seven-day';
  api.renderSevenDay();
  const click = sel => {
    const el = d.querySelector(sel);
    assert.ok(el, `missing selector: ${sel}`);
    el.click();
  };
  return { api, w, d, save, sevenDay, calls, replays, workshops, navCalls, click };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('all 4 views render cleanly with day switcher, preview lock, chain popover and claim flows', async t => {
  const { d, calls, click, sevenDay } = setup(t);
  assert.equal(d.querySelectorAll('.sd-day-chip').length, 7);
  assert.equal(d.querySelectorAll('.sd-step-card').length, 4);
  assert.equal(d.querySelectorAll('.sd-beacon-node').length, 7);
  assert.match(d.querySelector('.sd-hero-card h2').textContent, /锻炉淬锋/);

  // Chain popover toggle
  click('[data-sd="chain"]');
  assert.ok(d.querySelector('.sd-chain-popover'));
  assert.equal(d.querySelectorAll('.sd-chain-tier').length, 7);

  // Locked day preview
  click('[data-sd="day:5"]');
  assert.match(d.querySelector('.sd-hero-card h2').textContent, /频谱编译/);
  assert.ok(d.querySelector('.sd-step-cta[disabled]').textContent.includes('第5日解锁'));

  // Back to Day 2: track toggle, single claim, claim all
  click('[data-sd="day:2"]');
  click('[data-sd="track:focus"]');
  await flush();
  assert.deepEqual(calls[0], ['seven_day_track', { count: 2, choice: 'focus' }]);
  assert.equal(sevenDay.tracks['2'], 'focus');

  click('[data-sd="claim:d2_s2"]');
  await flush();
  assert.deepEqual(calls[1], ['seven_day_claim', { item_id: 'd2_s2' }]);

  click('[data-sd="claim_all"]');
  await flush();
  assert.deepEqual(calls[2], ['seven_day_claim_all', {}]);
  assert.ok(d.querySelector('#modal-box .sd-dialog'));

  // Overview tab (View 02)
  click('[data-sd="tab:overview"]');
  assert.equal(d.querySelectorAll('.sd-day-card').length, 7);
  assert.equal(d.querySelectorAll('.sd-ms-card').length, 7);
  assert.match(d.querySelector('.sd-ms-card.is-featured').textContent, /700 点核心大奖/);

  // Jump from overview card to Day 7
  click('[data-sd="goto:7"]');
  assert.match(d.querySelector('.sd-hero-card h2').textContent, /灵印总检/);
  assert.match(d.querySelector('.sd-hero-art').getAttribute('src'), /day7-fleet\.png$/);
});

test('dual-track resonance & trial arena modal (View 03) launches battle and shows battle totals', async t => {
  const { d, calls, replays, click } = setup(t);
  click('[data-sd="modal:trial"]');
  assert.ok(d.querySelector('.sd-overlay'));
  assert.equal(d.querySelectorAll('.sd-track-card').length, 2);
  assert.match(d.querySelector('.sd-trial-metrics').textContent, /\+18\.4%/);
  assert.match(d.querySelector('.sd-trial-metrics').textContent, /\+24\.2%/);
  assert.match(d.querySelector('.sd-trial-metrics').textContent, /148,600/);

  click('[data-sd="trial:2"]');
  await flush();
  assert.deepEqual(calls[0], ['seven_day_trial', { count: 2 }]);
  assert.ok(d.querySelector('[data-sd="replay:2"]'));

  click('[data-sd="replay:2"]');
  assert.equal(replays.length, 1);
  assert.equal(replays[0][0].mode, 'seven_day');
  assert.equal(replays[0][0].report.rounds, 3);
  assert.equal(replays[0][0].report.stats.cards[1][0].taken, 130);

  click('[data-sd="close_modal"]');
  assert.equal(d.querySelector('.sd-overlay'), null);
});

test('supply shop & wish showcase (View 04) handles supply purchase and wish selection', async t => {
  const { d, calls, click, sevenDay } = setup(t);
  click('[data-sd="tab:supply"]');
  assert.equal(d.querySelectorAll('.sd-supply-card').length, 3);
  assert.equal(d.querySelectorAll('.sd-wish-card').length, 4);
  assert.equal(d.querySelectorAll('.sd-tri-chips button').length, 3);

  click('[data-sd="buy:d2_sup1"]');
  await flush();
  assert.deepEqual(calls[0], ['seven_day_supply_buy', { item_id: 'd2_sup1' }]);
  assert.equal(sevenDay.medals, 165);

  click('[data-sd="wish_girl:c16"]');
  click('[data-sd="wish_tri:chip_choice_chest_red"]');
  click('[data-sd="wish_save"]');
  await flush();
  assert.deepEqual(calls[1], ['seven_day_wish_set', { choice: 'c16', item_id: 'chip_choice_chest_red' }]);
  assert.match(d.querySelector('.sd-wish-summary').textContent, /织星/);
  assert.match(d.querySelector('.sd-wish-summary').textContent, /绯红芯片自选箱/);
});

test('purple_tri_choice and red_tri_choice (kind: boxes) open and confirm via choice-chests.js', async t => {
  const { api, d, calls } = setup(t);
  for (const [chestId, pick] of [
    ['purple_tri_choice', 'gem_choice_chest_purple'],
    ['red_tri_choice', 'curio_choice_chest_red']
  ]) {
    const spec = api.choiceChestSpec(chestId);
    assert.equal(spec.kind, 'boxes');
    assert.equal(spec.choices.length, 3);
    api.openChoiceChest(chestId);
    assert.equal(d.querySelectorAll('[data-choice-chest-option]').length, 3);
    d.querySelector(`[data-choice-chest-option="${pick}"]`).click();
    const confirmBtn = d.querySelector('[data-choice-chest-confirm]');
    assert.equal(confirmBtn.disabled, false);
    await api.confirmChoiceChest();
    assert.deepEqual(calls.at(-1), ['choice_chest_open', { item_id: chestId, choice: pick }]);
  }
});

test('workshop deep link mounts floating return bar and returns to page-seven-day', t => {
  const { d, workshops, navCalls, click } = setup(t);
  click('[data-sd="jump:workshop:weapon"]');
  assert.deepEqual(workshops, [['c07', 'weapon']]);
  const returnBar = d.querySelector('.sd-return-bar');
  assert.ok(returnBar);
  assert.match(returnBar.textContent, /返回七日挑战/);

  returnBar.querySelector('[data-sd-return="go"]').click();
  assert.deepEqual(navCalls, ['page-seven-day']);
  assert.equal(d.querySelector('.sd-return-bar'), null);
});

test('clearSevenDay cleans page DOM, return bar, and open dialog', t => {
  const { api, d, click } = setup(t);
  click('[data-sd="help"]');
  assert.ok(d.querySelector('#modal-box .sd-dialog'));
  api.clearSevenDay();
  assert.equal(d.querySelector('#page-seven-day').childElementCount, 0);
  assert.equal(d.querySelector('.sd-return-bar'), null);
  assert.ok(d.getElementById('modal-mask').classList.contains('hidden'));
});

test('only eligible accounts see an entry, including on a direct visit and at the cutoff', t => {
  const { api, d, sevenDay, save, navCalls, click } = setup(t);
  const entry = d.querySelector('[data-nav="page-seven-day"]');
  assert.equal(entry.hidden, false);
  assert.ok(api.sevenDayEntry());
  const expiry = sevenDay.ends_at;
  api.Store.serverNow = () => expiry - 1;
  api.renderSevenDayBadge();
  assert.equal(entry.hidden, false);
  click('[data-sd="help"]');
  api.Store.serverNow = () => expiry;
  api.renderSevenDayBadge();
  assert.equal(entry.hidden, true);
  assert.equal(api.sevenDayReady(), false);
  assert.equal(api.sevenDayEntry(), '');
  assert.equal(d.querySelector('.sd-shell'), null);
  assert.equal(d.getElementById('modal-mask').classList.contains('hidden'), true);
  assert.equal(navCalls.at(-1), 'page-home');
  api.Store.serverNow = () => expiry - 1;
  for (const bad of [null, {expired:true},{settled:true},{version:1},{started_at:0},{started_at:expiry+1}]) {
    save.seven_day = bad && { ...sevenDay, ...bad };
    api.renderSevenDayBadge();
    assert.equal(entry.hidden, true);
    assert.equal(api.sevenDayVisible(), false);
  }
  save.seven_day = sevenDay;
  api.renderSevenDayBadge();
  assert.equal(entry.hidden, false);
  api.clearSevenDay();
  assert.equal(entry.hidden, true);
});

test('all 84 steps are accessible, all tiers can be revisited and extra milestones have their own shelf', async t => {
  const {api, d, click, calls, sevenDay} = setup(t, {current_day:13, metrics:{gear_level_up:120, trial_pct_2:170}, spark:1100});
  const ids = new Set();
  for (let day=1;day<=7;day++) {
    click('[data-sd="day:'+day+'"]');
    for(let tier=0;tier<3;tier++) {
      click('[data-sd="tier:'+tier+'"]');
      const rows=d.querySelectorAll('.sd-step-card');
      assert.equal(rows.length,4);
      rows.forEach(row=>ids.add(row.querySelector('.sd-step-info').dataset.sd));
    }
  }
  assert.equal(ids.size,84);
  click('[data-sd="day:2"]');
  click('[data-sd="tier:2"]');
  click('[data-sd="claim:d2_s12"]');
  await flush();
  assert.deepEqual(calls[0],['seven_day_claim',{item_id:'d2_s12'}]);
  assert.equal(sevenDay.spark,1110);
  assert.ok(d.querySelector('[data-sd="claim:d2_s11"]'));
  click('[data-sd="tab:overview"]');
  assert.equal(d.querySelectorAll('.sd-ms-card').length,3);
  click('[data-sd="bonus:0"]');
  assert.equal(d.querySelectorAll('.sd-ms-card').length,7);
  click('[data-sd="bonus:1"]');
  click('[data-sd="milestone:m1500"]');
  assert.match(d.querySelector('.sd-dialog').textContent,/390/);
  assert.equal(api.Store.profile.seven_day.max_spark,1505);
});


test('server Date rounding does not leave a newly created account hidden', async t => {
  const { api, d, sevenDay } = setup(t);
  const entry = d.querySelector('[data-nav="page-seven-day"]');
  d.body.dataset.page = 'page-home';
  api.Store.serverNow = () => sevenDay.started_at - 10;
  api.renderSevenDayBadge();
  assert.equal(entry.hidden, true);
  api.Store.serverNow = () => sevenDay.started_at;
  await new Promise(resolve => setTimeout(resolve, 70));
  assert.equal(entry.hidden, false);
  api.Store.serverNow = () => sevenDay.ends_at - 55000;
  api.renderSevenDay();
  assert.match(d.querySelector('.sd-header').textContent, /剩余 1 分钟/);
});

test('the challenge follows the most advanced condition and moves to the next group on claim', async t => {
  const { d, click } = setup(t, { claimed: {d1_s1:true, d1_s2:true, d1_s3:true}, metrics: {card_level_up:45, card_break:4} });
  click('[data-sd="day:1"]');
  assert.match(d.querySelectorAll('.sd-step-title')[3].textContent, /伙伴突破 4 次/);
  click('[data-sd="claim:d1_s4"]');
  await flush();
  assert.equal(d.querySelector('[data-sd="tier:1"]').getAttribute('aria-pressed'), 'true');
  assert.ok(d.querySelector('[data-sd="claim:d1_s8"]'));
  assert.match(d.querySelector('#sd-loot-toast').textContent, /下一项 · 伙伴累计提升 45 级/);
  click('[data-sd="claim:d1_s8"]');
  await flush();
  assert.equal(d.querySelectorAll('#sd-loot-toast').length, 1);
  assert.ok(d.querySelector('#sd-loot-toast').textContent.includes('星火 +5'));
});

test('day 7 routes to the weapon rune workshop and the earliest playable missing trial', t => {
  const { d, click, workshops } = setup(t, { current_day:8, metrics:{gear_level_up:45} });
  click('[data-sd="tier:0"]');
  click('[data-sd="jump:workshop:weapon"]');
  assert.deepEqual(workshops, [['c07','weapon']]);
  click('[data-sd-return="go"]');
  click('[data-sd="tier:2"]');
  click('[data-sd="missing_trial"]');
  assert.ok(d.querySelector('[data-sd="trial:2"]:enabled'));
  assert.match(d.querySelector('.sd-trial-desc').textContent, /攻坚 1[5-9]0%/);
});

test('claiming only milestones leaves outstanding tasks available', async t => {
  const { sevenDay, click, calls } = setup(t);
  click('[data-sd="tab:overview"]');
  click('[data-sd="claim_milestones"]');
  await flush();
  assert.deepEqual(calls[0], ['seven_day_claim_all', {choice:'milestones'}]);
  assert.equal(sevenDay.claimed.m100, true);
  assert.equal(sevenDay.claimed.d2_s2, undefined);
});

test('single step and bulk receipts stay in history without blocking the next step, milestones still reveal', t => {
  const { api } = setup(t);
  const ctx = {page:'page-seven-day', previous:{seven_day:{spark:80}}};
  const receipt = {save:{seven_day:{spark:100}}, artifact_loot:[{item_id:'forge_ore', quantity:4}]};
  api.playRewardReceipt('seven_day_claim', receipt, ctx);
  api.playRewardReceipt('seven_day_claim_all', receipt, ctx);
  assert.equal(api.receipts().history, 2);
  assert.equal(api.receipts().pending, 0);
  api.playRewardReceipt('seven_day_claim', receipt, {...ctx, previous:receipt.save});
  assert.equal(api.receipts().pending, 1);
});
