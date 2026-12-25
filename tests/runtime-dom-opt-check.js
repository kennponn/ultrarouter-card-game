const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { scriptPath } = require('./helpers/game-source.cjs');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

function walkJs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('no permanent document.body/#app subtree MutationObserver or by-ID GIRLS.find remains in frontend/js', () => {
  const files = walkJs(path.join(ROOT, 'frontend', 'js'));
  const subtreeObservers = [];
  const byIdGirlFinds = [];
  for (const file of files) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const src = fs.readFileSync(file, 'utf8');
    if (/new\s+MutationObserver\s*\(/.test(src) && /subtree\s*:\s*true/.test(src)) {
      subtreeObservers.push(rel);
    }
    const lines = src.split(/\r?\n/);
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      if (/GIRLS\.find\s*\(/.test(line) && /\.id\s*===/.test(line)) {
        byIdGirlFinds.push(`${rel}:${index + 1}`);
      }
    }
  }
  assert.deepEqual(
    subtreeObservers,
    ['frontend/js/core/unlock-guide.js'],
    'only unlock-guide.js may transiently observe subtree while an uncompleted guide is active'
  );
  assert.deepEqual(byIdGirlFinds, [], 'all by-ID GIRLS.find(...) lookups must use GIRLS_BY_ID');
});

test('harbor-access registers 0 non-passive window listeners outside onboarding, cleans up on stop, and avoids 60fps rAF polling', t => {
  const dom = new JSDOM(read('index.html'), {
    url: 'https://game.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const win = dom.window;

  const activeNonPassive = [];
  const origAdd = win.addEventListener.bind(win);
  const origRemove = win.removeEventListener.bind(win);
  win.addEventListener = (type, listener, options) => {
    if (options && typeof options === 'object' && options.passive === false) {
      activeNonPassive.push({ type, listener });
    }
    return origAdd(type, listener, options);
  };
  win.removeEventListener = (type, listener, options) => {
    const idx = activeNonPassive.findIndex(item => item.type === type && item.listener === listener);
    if (idx >= 0) activeNonPassive.splice(idx, 1);
    return origRemove(type, listener, options);
  };

  let rafScheduled = 0;
  const rafCallbacks = [];
  win.requestAnimationFrame = callback => {
    rafScheduled++;
    rafCallbacks.push(callback);
    return rafScheduled;
  };
  win.cancelAnimationFrame = () => {};
  win.HTMLElement.prototype.scrollIntoView = () => {};
  win.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 20, top: 20, width: 100, height: 40, bottom: 60, right: 120 });

  let roConnected = 0;
  let roDisconnected = 0;
  win.ResizeObserver = class FakeResizeObserver {
    constructor(cb) { this.cb = cb; }
    observe() { roConnected++; }
    unobserve() {}
    disconnect() { roDisconnected++; }
  };

  win.Store = { ready: () => true, profile: { feature_levels: {} }, sessionEpoch: 1, activeRun: null };
  win.SAVE = { captain: { level: 1 }, first_voyage: false };
  win.battleRunning = false;
  win.toast = () => {};

  win.eval(read('frontend/js/core/harbor-access.js'));
  win.HarborAccess.sync();

  assert.equal(activeNonPassive.length, 0, '0 non-passive listeners when onboarding is inactive');
  assert.equal(rafScheduled, 0, '0 rAF callbacks when onboarding is inactive');

  win.SAVE.first_voyage = true;
  win.HarborAccess.start();
  assert.ok(activeNonPassive.length > 0, 'intercept listeners bind while onboarding is active');
  assert.ok(roConnected > 0, 'ResizeObserver attaches during active onboarding');
  const rafCountAfterStart = rafScheduled;
  while (rafCallbacks.length) rafCallbacks.shift()(16);
  assert.equal(rafScheduled, rafCountAfterStart, 'unblocked onboarding does not run a continuous 60fps rAF loop');

  win.HarborAccess.stop();
  assert.equal(activeNonPassive.length, 0, 'all non-passive listeners are removed on stop()');
  assert.equal(roDisconnected, 1, 'ResizeObserver disconnects on stop()');

  delete win.ResizeObserver;
  win.HarborAccess.start();
  win.HarborAccess.stop();
  assert.equal(activeNonPassive.length, 0, 'gracefully works without ResizeObserver (JSDOM fallback)');
});

test('unlock-guide does not keep MutationObserver active when no uncompleted guide exists', t => {
  const dom = new JSDOM(read('index.html'), {
    url: 'https://game.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const win = dom.window;
  win.Store = {
    ready: () => true,
    accountKey: () => 'u1',
    sessionEpoch: 1,
    activeRun: null,
    profile: { feature_levels: {}, unlock_guides: { fleet: { level: 20, steps: [] } } },
  };
  win.SAVE = { captain: { level: 1 } };
  win.battleRunning = false;
  win.HarborAccess = { feature: () => false, pending: () => false };
  win.eval(read('frontend/js/core/unlock-guide.js'));
  win.UnlockGuide.sync();
  assert.equal(win.UnlockGuide.isObserving(), false, 'idle unlock-guide must not hold an active MutationObserver');
  win.UnlockGuide.stop();
  assert.equal(win.UnlockGuide.isObserving(), false);
});

test('GIRLS_BY_ID and getGirlById provide O(1) lookup for every card in GIRLS', t => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://game.test/',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const win = dom.window;
  const result = win.eval(
    read(scriptPath('config')) + '\n;\n' + read(scriptPath('data')) + `\n;({
      isMap: GIRLS_BY_ID instanceof Map,
      sameWindowRef: window.GIRLS_BY_ID === GIRLS_BY_ID,
      total: GIRLS.length,
      mapSize: GIRLS_BY_ID.size,
      allMatch: GIRLS.every(girl => GIRLS_BY_ID.get(girl.id) === girl && getGirlById(girl.id) === girl),
      missingIsUndefined: getGirlById('__nonexistent__') === undefined
    })`
  );
  assert.equal(result.isMap, true);
  assert.equal(result.sameWindowRef, true);
  assert.ok(result.total >= 200);
  assert.equal(result.mapSize, result.total);
  assert.equal(result.allMatch, true);
  assert.equal(result.missingIsUndefined, true);
});

test('renderTopbar performs 0 DOM mutations on repeated identical calls and preserves subpage currency icon on value change', async t => {
  const dom = new JSDOM(read('index.html'), {
    url: 'https://game.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const win = dom.window;
  const doc = win.document;
  const scripts = ['config', 'store', 'data', 'ui', 'item-icon-data', 'item-icons'];
  win.eval(scripts.map(name => read(scriptPath(name))).join('\n;\n') + `
    window.topbarTest = {
      Store,
      setState(next) { SAVE = next; },
      setGold(val) { SAVE.gold = val; },
      setReady(flag) { Store.ready = () => flag; },
      render() { renderTopbar(); },
    };
  `);
  win.topbarTest.Store.profile = { items: JSON.parse(read('backend/model/catalogs/gacha_items.json')) };
  win.topbarTest.setReady(true);
  win.topbarTest.setState({
    gold: 12345,
    token: 678,
    stamina: 80,
    staminaMax: 120,
    girls: { c01: { star: 3, level: 20 } },
    squad: ['c01'],
    mats: {},
    daily: {},
  });
  doc.body.dataset.page = 'page-bag';
  win.topbarTest.render();

  const subpageIconBefore = doc.querySelector('#subpage-currency-label .item-icon');
  assert.ok(subpageIconBefore, 'subpage currency icon rendered initially');

  const mutations = [];
  const observer = new win.MutationObserver(list => mutations.push(...list));
  observer.observe(doc.getElementById('topbar'), { subtree: true, childList: true, attributes: true, characterData: true });
  observer.observe(doc.getElementById('subpage-bar'), { subtree: true, childList: true, attributes: true, characterData: true });

  win.topbarTest.render();
  win.topbarTest.render();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(mutations.length, 0, 'repeated renderTopbar() with identical values must perform 0 DOM mutations');

  win.topbarTest.setGold(99999);
  win.topbarTest.render();
  await new Promise(resolve => setImmediate(resolve));
  const subpageIconAfter = doc.querySelector('#subpage-currency-label .item-icon');
  assert.equal(subpageIconAfter, subpageIconBefore, 'gold value update must not recreate #subpage-currency-label .item-icon');
  assert.match(doc.getElementById('subpage-currency-val').textContent, /9\.99万|99999/);
  observer.disconnect();
});

test('guildwar poll skips DOM rebuild when server view is unchanged', async t => {
  const dom = new JSDOM('<!doctype html><html><body data-page="page-guildwar"><div id="guildwar-body"></div></body></html>', {
    url: 'https://game.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const win = dom.window;
  const doc = win.document;
  const view = {
    edition: { id: 'gw-1', status: 'open', start_at: Date.UTC(2026, 11, 25, 12) },
    next: { id: 'gw-1', start_at: Date.UTC(2026, 11, 25, 12) },
    can_edit: true,
    guild: { code: 'G1', name: '海鸥舰队' },
    my_guild_code: 'G1',
    me: { version: 1, status: 'open', squad: ['c01'], power: 1000 },
    entries: [{ id: 1, name: '船长', squad: ['c01'], power: 1000 }],
    board: [{ code: 'G1', name: '海鸥舰队', rank: 1, points: 10 }],
    matches: [],
    history: [],
    islands: [],
    pages: {},
  };
  let apiCalls = 0;
  win.SITE = { ep: { guildwar: '/api/guildwar' } };
  win.GIRLS = [{ id: 'c01', name: '白露', rarity: 'SSR', img: 'a.webp' }];
  win.GIRLS_BY_ID = new Map(win.GIRLS.map(girl => [girl.id, girl]));
  win.SAVE = { girls: { c01: { star: 3, level: 20 } }, squad: ['c01'], mats: {} };
  win.Store = {
    sessionEpoch: 1,
    ready: () => true,
    serverNow: () => Date.UTC(2026, 11, 24, 12),
    profile: { items: { items: {} } },
    api: async () => { apiCalls++; return structuredClone(view); },
    applyState: () => {},
  };
  win.esc = value => String(value ?? '');
  win.toast = () => {};
  win.renderTopbar = () => {};
  win.requireGame = () => true;
  win.fleetNumber = num => String(num ?? 0);
  win.fleetMemberAvatar = () => 'a.webp';
  win.eval(read('frontend/js/features/activities/guildwar.js'));

  await win.renderGuildWar(true);
  assert.equal(apiCalls, 1);
  const body = doc.getElementById('guildwar-body');
  assert.ok(body.childElementCount > 0);

  const mutations = [];
  const observer = new win.MutationObserver(list => mutations.push(...list));
  observer.observe(body, { subtree: true, childList: true, attributes: true, characterData: true });

  await win.renderGuildWar(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(apiCalls, 2);
  assert.equal(mutations.length, 0, 'unchanged guildwar poll must perform 0 DOM mutations');
  observer.disconnect();
  win.stopGuildWarUpdates();
});

test('bounty poll skips DOM rebuild when server view is unchanged', async t => {
  const dom = new JSDOM('<!doctype html><html><body data-page="page-bounty"><div id="bounty-body"></div></body></html>', {
    url: 'https://game.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const win = dom.window;
  const doc = win.document;
  const ids = Array.from({ length: 18 }, (_, i) => 'c' + String(i + 1).padStart(2, '0'));
  const squads = [ids.slice(0, 6), ids.slice(6, 12), ids.slice(12)];
  const view = {
    day: { day: '2026-12-24', status: 'open', round: 0, wait_seconds: 300 },
    cutoff: 100000,
    start: 200000,
    lock_at: 170000,
    settlement: 300000,
    can_edit: true,
    intent_choice: '2026-12-24:0',
    board: [],
    history: [],
    offers: [],
    rewards: [],
    me: { status: 'active', round: 0, version: 1, squads, power: [1, 2, 3] },
  };
  let apiCalls = 0;
  win.SITE = { ep: { bounty: '/api/bounty' } };
  win.GIRLS = ids.map(id => ({ id, name: id, rarity: 'R', elem: 'water', img: 'a.webp' }));
  win.GIRLS_BY_ID = new Map(win.GIRLS.map(girl => [girl.id, girl]));
  win.ELEM = {};
  win.RARITY = {};
  win.SAVE = {
    girls: Object.fromEntries(ids.map(id => [id, { star: 3, shards: 0 }])),
    squad: ids.slice(0, 6),
    mats: {},
    bounty: { squads, bought: {} },
  };
  win.Store = {
    sessionEpoch: 1,
    ready: () => true,
    serverNow: () => 50000,
    profile: { items: { items: {} } },
    api: async () => { apiCalls++; return structuredClone(view); },
    applyState: () => {},
  };
  win.esc = value => String(value ?? '');
  win.toast = () => {};
  win.renderTopbar = () => {};
  win.requireGame = () => true;
  win.eval(read('frontend/js/features/activities/bounty.js'));

  await win.renderBounty(true);
  assert.equal(apiCalls, 1);
  const body = doc.getElementById('bounty-body');
  assert.ok(body.childElementCount > 0);

  const mutations = [];
  const observer = new win.MutationObserver(list => mutations.push(...list));
  observer.observe(body, { subtree: true, childList: true, attributes: true, characterData: true });

  await win.renderBounty(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(apiCalls, 2);
  assert.equal(mutations.length, 0, 'unchanged bounty poll must perform 0 DOM mutations');
  observer.disconnect();
  win.stopBountyUpdates();
});
