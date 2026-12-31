const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const readJson = file => JSON.parse(read(file));

test("world boss catalog has calibrated monotonic ranking rewards, 3 phases, 2 wings and 8 milestones", () => {
  const cfg = readJson("backend/model/catalogs/gacha_world_boss.json");
  assert.equal(cfg.boss.id, "world-sovereign-jinqiong");
  assert.equal(cfg.boss.maxRounds, 20);
  assert.equal(cfg.boss.dynamicTierScaling.visualHpBars, 100);
  assert.equal(cfg.boss.phases.length, 3);
  assert.equal(cfg.boss.parts.length, 2);
  assert.equal(cfg.rewards.dailyDamageMilestones.length, 8);
  assert.equal(cfg.rewards.dailyRankTiers.length, 9);

  const tiers = cfg.rewards.dailyRankTiers;
  const rank1 = tiers[0];
  const rank2 = tiers[1];
  assert.equal(rank1.from, 1);
  assert.equal(rank1.to, 1);
  assert.equal(rank1.items.stellar_core, 4);
  assert.equal(rank1.items.weapon_core, 4);
  assert.equal(rank1.items.gold, 5000);

  assert.equal(rank2.from, 2);
  assert.equal(rank2.to, 2);
  assert.equal(rank2.items.stellar_core, 1);
  assert.equal(rank2.items.weapon_core, 1);
  assert.equal(rank2.items.gold, 4000);

  const trackedKeys = [
    "gear_material_box",
    "mat_r",
    "mat_sr",
    "mat_ssr",
    "forge_ore",
    "gear_plate",
    "gear_thread",
    "stellar_core",
    "weapon_core",
    "gold",
  ];
  const valOf = (tier, key) => Number(tier.items?.[key] || 0);
  for (let idx = 1; idx < tiers.length; idx++) {
    const prev = tiers[idx - 1];
    const curr = tiers[idx];
    assert.ok(curr.from > prev.to, `rank tier ${idx} overlaps previous tier`);
    assert.ok(valOf(curr, "gold") < valOf(prev, "gold"), `gold must strictly decrease at tier ${curr.label}`);
    for (const key of trackedKeys) {
      assert.ok(
        valOf(curr, key) <= valOf(prev, key),
        `reward ${key} increased from ${prev.label} (${valOf(prev, key)}) to ${curr.label} (${valOf(curr, key)})`
      );
    }
  }

  const milestones = cfg.rewards.dailyDamageMilestones;
  for (let idx = 1; idx < milestones.length; idx++) {
    assert.ok(milestones[idx].damage > milestones[idx - 1].damage);
  }
});

test("world boss assets, boss content entry, item registrations and Go backend files exist", () => {
  const bossIndex = readJson("content/bosses/index.json");
  const ids = Array.isArray(bossIndex) ? bossIndex : bossIndex.ids;
  const idxJinqiong = ids.indexOf("world-sovereign-jinqiong");
  const idxAbyss = ids.indexOf("abyss-lord");
  assert.ok(idxJinqiong >= 0, "world-sovereign-jinqiong must be registered in content/bosses/index.json");
  assert.ok(idxJinqiong < idxAbyss, "world-sovereign-jinqiong must appear before abyss-lord");

  const bossDef = readJson("content/bosses/world-sovereign-jinqiong/boss.json");
  assert.equal(bossDef.id, "world-sovereign-jinqiong");

  const expectedAssets = [
    "content/bosses/world-sovereign-jinqiong/assets/portrait.webp",
    "content/bosses/world-sovereign-jinqiong/assets/portrait-cut.webp",
    "content/bosses/world-sovereign-jinqiong/assets/phase-two.webp",
    "content/bosses/world-sovereign-jinqiong/assets/phase-two-cut.webp",
    "assets/ui/world-boss/arena-bg-phase1.webp",
    "assets/ui/world-boss/arena-bg-enrage.webp",
    "assets/ui/world-boss/crest.webp",
    "assets/ui/world-boss/slayer-crown.webp",
    "assets/ui/world-boss/wing-left.webp",
    "assets/ui/world-boss/wing-right.webp",
  ];
  for (const rel of expectedAssets) {
    assert.ok(fs.existsSync(path.join(root, rel)), `missing asset: ${rel}`);
  }

  const items = readJson("backend/model/catalogs/gacha_items.json");
  assert.ok(items.items?.title_worldboss_slayer, "missing title_worldboss_slayer item");
  assert.ok(items.items?.frame_eclipse_slayer, "missing frame_eclipse_slayer item");

  const goState = read("backend/model/gacha_world_boss.go");
  const goCombat = read("backend/model/gacha_world_boss_combat.go");
  for (const action of [
    "world_boss_squad",
    "world_boss_challenge",
    "world_boss_practice",
    "world_boss_quick_chase",
    "world_boss_milestone",
    "world_boss_celebration",
  ]) {
    assert.match(goState, new RegExp(action), `backend missing action ${action}`);
  }
  assert.match(goState, /func SettleGachaWorldBoss\(/);
  assert.match(goCombat, /func simulateGachaWorldBoss\(/);
});

test("world boss frontend wiring, 01 lobby, 04 grand modal and 05 bespoke battle overlay work end-to-end", async t => {
  const html = read("index.html");
  const manifest = readJson("frontend/manifest.json");
  assert.ok(manifest.styles.includes("frontend/css/features/world-boss.css"));
  assert.ok(manifest.scripts.includes("frontend/js/features/battle/world-boss-vfx.js"));
  assert.ok(manifest.scripts.includes("frontend/js/features/activities/world-boss.js"));

  const dom = new JSDOM(html, { url: "https://example.test/gacha/", runScripts: "dangerously" });
  t.after(() => dom.window.close());
  const w = dom.window;
  const doc = w.document;

  assert.ok(doc.getElementById("page-worldboss"), "missing #page-worldboss section");
  assert.ok(doc.querySelector('#home-worldboss-quick[data-nav="page-worldboss"]'), "missing home quick button");
  assert.ok(doc.querySelector('#game-directory [data-nav="page-worldboss"]'), "missing directory entry");

  w.requestAnimationFrame = () => 1;
  w.cancelAnimationFrame = () => {};
  w.SITE = { ep: { worldBoss: "/api/user/gacha/world-boss" } };
  w.GIRLS = [
    { id: "c01", name: "雪绘", rarity: "UR", elem: "星辉", img: "content/cards/c01/assets/portrait.webp", cut: "content/cards/c01/assets/portrait-cut.webp" },
    { id: "c02", name: "苍澜", rarity: "SSR", elem: "霜潮", img: "content/cards/c02/assets/portrait.webp", cut: "content/cards/c02/assets/portrait-cut.webp" },
    { id: "c03", name: "绯焰", rarity: "SSR", elem: "炽阳", img: "content/cards/c03/assets/portrait.webp", cut: "content/cards/c03/assets/portrait-cut.webp" },
    { id: "c04", name: "龙音", rarity: "SSR", elem: "星辉", img: "content/cards/c04/assets/portrait.webp", cut: "content/cards/c04/assets/portrait-cut.webp" },
    { id: "c05", name: "岚羽", rarity: "SR", elem: "风岚", img: "content/cards/c05/assets/portrait.webp", cut: "content/cards/c05/assets/portrait-cut.webp" },
    { id: "c06", name: "汐音", rarity: "SR", elem: "霜潮", img: "content/cards/c06/assets/portrait.webp", cut: "content/cards/c06/assets/portrait-cut.webp" },
  ];
  w.SAVE = {
    gold: 120000,
    token: 600,
    squad: ["c01", "c02", "c03", "c04", "c05", "c06"],
    modeSquads: { world_boss: ["c01", "c02", "c03", "c04", "c05", "c06"] },
    mats: { stellar_core: 12, weapon_core: 8 },
    girls: Object.fromEntries(w.GIRLS.map((g, i) => [g.id, { star: 6, level: 80 + i }])),
  };
  w.esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  w.toast = () => {};
  w.itemIcon = id => `<i class="ic" data-item="${id}"></i>`;
  w.itemName = id => id;
  w.showModal = content => {
    const mask = doc.getElementById("modal-mask");
    const box = doc.getElementById("modal-box");
    box.innerHTML = content;
    mask.classList.remove("hidden");
  };
  w.closeModal = () => {
    doc.getElementById("modal-mask").classList.add("hidden");
    doc.getElementById("modal-box").innerHTML = "";
  };
  w.Store = {
    mutate: async () => ({ ok: true }),
    fetchJSON: async () => null,
  };
  w.battleRunning = false;

  w.eval(read("frontend/js/features/battle/world-boss-vfx.js"));
  w.eval(read("frontend/js/features/activities/world-boss.js"));

  const catalog = readJson("backend/model/catalogs/gacha_world_boss.json");
  const nowMs = Date.now();
  const mockView = {
    day: "2026-12-21",
    server_now: nowMs,
    status: "open",
    is_open_window: true,
    phantom_mode: false,
    open_at: nowMs - 3600000,
    close_at: nowMs + 7200000,
    settlement_at: nowMs + 7500000,
    level: 3,
    reward_bonus_pct: 10,
    max_hp: 1500000000,
    current_hp: 1026000000,
    hp_percent: 68.4,
    phase: 2,
    phase_name: "裂日龙皇 · 烬穹",
    frenzy_active: false,
    total_server_damage: 474000000,
    participants: 248,
    slayer: { user_id: 7, name: "星霜第一剑", damage: 48200000, killed_at: nowMs - 600000 },
    yesterday_slayer: { user_id: 7, name: "星霜第一剑", damage: 48200000, day: "2026-12-20" },
    me: {
      rank: 2,
      attempts: 1,
      max_attempts: 3,
      manual_runs: 1,
      can_quick_chase: true,
      total_damage: 36500000,
      best_damage: 14200000,
      share_pct: 7.7,
      squad: ["c01", "c02", "c03", "c04", "c05", "c06"],
      claimed_milestones: [1, 2],
      celebration_claimed: false,
      can_claim_celebration: true,
    },
    leaderboard: [
      { rank: 1, user_id: 7, name: "星霜第一剑", total_damage: 48200000, best_damage: 18900000, share_pct: 10.2, is_slayer: true },
      { rank: 2, user_id: 1, name: "指挥官", total_damage: 36500000, best_damage: 14200000, share_pct: 7.7 },
      { rank: 3, user_id: 9, name: "夜航星", total_damage: 29100000, best_damage: 11000000, share_pct: 6.1 },
    ],
    config: catalog,
  };

  const calls = [];
  w.Store.ready = () => true;
  w.Store.serverNow = () => nowMs;
  w.Store.api = async (endpoint,method) => { calls.push([endpoint,method]);return mockView; };
  w.Store.mutate = async (action,fields) => { calls.push([action,fields]);return {world_boss:{view:mockView}}; };
  doc.body.dataset.page = "page-worldboss";
  await w.refreshWorldBoss();
  assert.deepEqual(calls.shift(),[w.SITE.ep.worldBoss+"?omit_save=1","GET"]);

  const lobby = doc.querySelector("#page-worldboss .wb-lobby");
  assert.ok(lobby, "01 lobby should render inside #page-worldboss");
  assert.match(lobby.textContent, /万骸噬日皇/);
  assert.match(lobby.textContent, /×69/);
  assert.equal(lobby.querySelectorAll(".wb-weakpoint").length, 3);
  assert.equal(lobby.querySelectorAll(".wb-squad-card").length, 6);
  assert.ok(lobby.querySelector(".wb-rank-panel"), "Top-10 leaderboard panel missing");
  assert.ok(lobby.querySelector("[data-wb-milestones-btn]"), "milestones button missing");
  assert.ok(lobby.querySelector("[data-wb-ranking-btn]"), "ranking button missing");

  w.openWorldBossWeakpoint("left");
  assert.match(doc.getElementById("modal-box").textContent, /左翼/);
  w.openWorldBossSquadModal();
  assert.ok(doc.querySelector("[data-wb-squad-modal]"), "6-girl squad modal should open");

  await w.saveWorldBossSquad();
  mockView.me.attempts=mockView.me.max_attempts;
  await w.startWorldBossChallenge();
  mockView.me.attempts=1;
  mockView.me.can_quick_chase=false;
  await w.startWorldBossQuickChase();
  mockView.me.can_quick_chase=true;
  w.Store.serverNow=()=>mockView.close_at;
  await w.startWorldBossChallenge();
  w.Store.serverNow=()=>nowMs;
  assert.equal(calls.length,1,'stale challenge and quick chase must not send requests');
  await w.startWorldBossPractice();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[["world_boss_squad",{squad:mockView.me.squad}],["world_boss_practice",{}]]);
  const banner = w.worldBossBannerCard();
  assert.match(banner, /葬星讨伐/);
  assert.match(banner, /page-worldboss/);

  w.openWorldBossRankingModal("ranks");
  const grandModal = doc.querySelector("[data-wb-grand-modal]");
  assert.ok(grandModal, "04 grand ranking/rewards modal should render");
  assert.match(grandModal.textContent, /星霜第一剑/);
  assert.match(grandModal.textContent, /第 1 名/);
  assert.match(grandModal.textContent, /第 2 名/);
  // Lv.3 includes +10% Calamity Tier bonus (5,000 -> 5,500 and 4,000 -> 4,400)
  assert.match(grandModal.textContent, /含灾厄 \+10%/);
  assert.match(grandModal.textContent, /5,500/);
  assert.match(grandModal.textContent, /4,400/);

  // Lv.1 base displays exact user-calibrated anchors (5,000 and 4,000)
  mockView.level = 1;
  mockView.reward_bonus_pct = 0;
  w.openWorldBossRankingModal("ranks");
  const baseGrandModal = doc.querySelector("[data-wb-grand-modal]");
  assert.match(baseGrandModal.textContent, /5,000/);
  assert.match(baseGrandModal.textContent, /4,000/);

  w.openWorldBossRankingModal("milestones");
  assert.match(doc.querySelector("[data-wb-grand-modal]").textContent, /50万|500,000|里程碑/);

  w.openWorldBossRankingModal("monument");
  assert.match(doc.querySelector("[data-wb-grand-modal]").textContent, /弑皇碑/);
  w.closeModal();

  const statsSource = read("frontend/js/features/battle/battle.js");
  w.esc = String;
  w.eval(statsSource.slice(statsSource.indexOf("function battleStatsMarkup("), statsSource.indexOf("function showBattleStats(")) + "\nwindow.battleStatsMarkup=battleStatsMarkup;window.toggleBattleStats=toggleBattleStats;");
  const replay = {
    stats: {cards: [[{name:"主攻", damage:16850000, healing:500}], [{name:"烬穹", taken:16850000, damage:2211}]]},
    practice: false,
    phantom: false,
    max_rounds: 20,
    rounds_played: 20,
    total_damage: 16850000,
    peak_hit: 2450000,
    break_count: 2,
    wing_breaks: 2,
    enraged: true,
    killing_blow: false,
    frenzy_active: false,
    boss: {
      id: "world-sovereign-jinqiong",
      name: "万骸噬日皇 · 烬穹",
      phase: 1,
      phase_name: "镇海星骸 · 烬穹",
      level: 3,
      server_max_hp: 1500000000,
      server_start_hp: 1026000000,
      server_end_hp: 1009150000,
      max_toughness: 24,
      overload_cap: 12,
      frenzy_active: false,
    },
    wings: [
      { id: "left_wing_eclipse_ring", name: "左翼 · 蚀日星环", hp: 1000000, max_hp: 1000000, respawn_rounds: 5 },
      { id: "right_wing_abyss_bellbone", name: "右翼 · 归墟钟骨", hp: 1000000, max_hp: 1000000, respawn_rounds: 5 },
    ],
    allies: w.GIRLS.map((g, idx) => ({
      uid: `wb-a-${idx}`,
      girl_id: g.id,
      slot: idx,
      name: g.name,
      rarity: g.rarity,
      elem: g.elem,
      max_hp: 100000,
      atk: 12000,
      def: 4000,
      spd: 180,
      damage: 2800000,
      img: g.img,
    })),
    events: [
      { round: 1, type: "round_start", phase: 1 },
      { round: 1, type: "ally_attack", actor: "wb-a-0", actor_name: "雪绘", target: "left_wing_eclipse_ring", damage: 620000, crit: true, left_wing_hp: 380000, right_wing_hp: 1000000, total_damage: 620000, boss_toughness: 20, boss_max_tough: 24, overload: 1 },
      { round: 2, type: "wing_break", target: "left_wing_eclipse_ring", note: "左翼碎裂", left_wing_hp: 0, right_wing_hp: 1000000, total_damage: 1120000, boss_toughness: 10, boss_max_tough: 24 },
      { round: 3, type: "ally_attack", actor: "wb-a-0", actor_name: "雪绘", target: "boss", skill: "星穹断罪", ult: true, damage: 2450000, crit: true, total_damage: 3570000, boss_toughness: 0, boss_max_tough: 24, overload: 3 },
      { round: 3, type: "boss_break", actor: "wb-a-0", actor_name: "雪绘", broken_rounds: 2, boss_toughness: 0, boss_max_tough: 24 },
      { round: 15, type: "boss_enrage", phase: 3, enraged: true, note: "猩红日蚀降临！" },
      { round: 20, type: "boss_ult", skill: "第零次星落 · 万骸归寂", targets: ["wb-a-0", "wb-a-1", "wb-a-2", "wb-a-3", "wb-a-4", "wb-a-5"], damage: 30000, total_damage: 16850000 },
    ],
  };

  w.launchWorldBossBattle(replay, {
    damage: replay.total_damage,
    prevBest: 14200000,
    rewards: { gold: 800, mats: { stellar_core: 1 } },
  });

  const overlay = doc.getElementById("wb-battle-overlay");
  assert.ok(overlay, "05 bespoke battle overlay must mount independently");
  assert.equal(w.battleRunning, false, "must not hijack legacy battleRunning flag");
  assert.equal(doc.getElementById("page-battle").classList.contains("active"), false, "must leave #page-battle untouched");
  assert.ok(doc.getElementById("wb-vfx-back"), "back VFX canvas missing");
  assert.ok(doc.getElementById("wb-vfx-front"), "front VFX canvas missing");
  assert.ok(doc.getElementById("wb-b-tough-fill"), "toughness bar missing");
  assert.ok(doc.getElementById("wb-b-overload-ring"), "overload ring missing");
  assert.equal(doc.querySelectorAll("#wb-b-allies .wb-b-ally").length, 6, "6-girl ally dock missing");

  w.cycleWorldBossBattleSpeed();
  w.toggleWorldBossBattlePause();
  w.toggleWorldBossBattlePause();
  w.toggleWorldBossBattleMute();
  w.skipWorldBossBattle();

  const settlement = doc.querySelector("[data-wb-settlement]");
  assert.ok(settlement, "settlement scroll must appear on skip");
  assert.match(settlement.textContent, /16,850,000/);
  assert.match(settlement.textContent, /2 次/);
  const switcher = settlement.querySelector(".battle-stats-switch > button");
  assert.ok(settlement.querySelector("[data-wb-replay]"));
  w.toggleBattleStats(switcher);
  assert.equal(settlement.querySelectorAll(".bt-teams section").length,1);
  assert.equal(settlement.querySelector(".bt-healing output").textContent,"500");
  assert.equal(settlement.querySelector(".bt-damage output").textContent,"16,850,000");

  w.toggleBattleStats(switcher);
  assert.equal(switcher.textContent, "伤害统计");
  const first = w.WORLD_BOSS_STATE.battle;
  settlement.querySelector("[data-wb-replay]").click();
  assert.notEqual(w.WORLD_BOSS_STATE.battle, first);
  assert.equal(w.WORLD_BOSS_STATE.battle.replay, replay);
  assert.equal(settlement.isConnected, false);
  w.skipWorldBossBattle();
  assert.ok(doc.querySelector("[data-wb-settlement] [data-wb-replay]"));
  w.launchWorldBossBattle({...replay, events: []});
  assert.ok(doc.querySelector("[data-wb-settlement] .battle-stats-switch"));
  assert.equal(doc.querySelector("[data-wb-replay]"), null);
  w.closeWorldBossBattle();
  const closedOverlay = doc.getElementById("wb-battle-overlay");
  assert.ok(closedOverlay.classList.contains("hidden"), "closing battle overlay must hide #wb-battle-overlay");
  assert.equal(closedOverlay.innerHTML, "", "closing battle overlay must clear battle DOM");
  assert.equal(w.WORLD_BOSS_STATE.battle, null, "closing battle overlay must clear battle state");
});
