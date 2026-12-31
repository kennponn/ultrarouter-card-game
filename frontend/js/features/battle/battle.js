/* =====================================================
 * battle.js —— 播放战斗数据；胜负、消耗与掉落不在浏览器计算
 * ===================================================== */

let BAT = null;   // 当前战斗状态
let battleRunning = false;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ---------- 开战入口 ---------- */
async function startBattle(stageId) {
  if (!requireGame() || battleRunning) return;
  const epoch = Store.sessionEpoch;
  battleRunning = true;
  const run = await Store.startRun(stageId);
  if (epoch !== Store.sessionEpoch) return;
  if (!run) {
    battleRunning = false;
    if (document.body.dataset.page === "page-stage") updateStageRunLimits();
    if (Store.ready()) toast(Store.lastError || "服务器未能开启副本，请重新同步");
    return;
  }
  await resumeBattle(run, true);
}

async function resumeBattle(run, starting, confirmedResult = null) {
  if (!requireGame() || (battleRunning && !starting)) return;
  let st = run.arena ? { id: "arena", name: "竞技场 · " + run.arena.name, type: run.arena.ladder ? "排名竞技" : "玩家对战", waves: 1, img: "assets/d06-observatory.webp" } : (typeof voyageStage === "function" && voyageStage(run.stage)) || STAGES.find(x => x.id === run.stage) || GACHA_RUN_MODES[run.stage];
  // A personal trial issued before retirement still needs to settle and replay.
  if (!st && /^trial_[^_]+_[123]$/.test(run.stage)) {
    st = {id:run.stage,name:"历史试炼",type:"成长挑战",img:"assets/d06-observatory.webp",progression:true,retired:true};
  }
  if (run.guild_battle) st = { id: "guild_raid", name: run.guild_battle.stage_name, type: "公会副本", waves: 1, img: "assets/d06-observatory.webp" };
  if (run.activity_battle) st = { id: run.activity_battle.mode, name: run.activity_battle.name, type: "activity", waves: 1, img: "assets/d06-observatory.webp" };
  if (st && run.scene) {
    st = { ...st, name: run.scene.name, img: run.scene.img, starRound: run.scene.star_round };
  }
  const report = run.result;
  if (!st || !report || !Array.isArray(report.allies) || !Array.isArray(report.waves) ||
      !Array.isArray(report.events) || !Number.isFinite(run.ready_at) ||
      !Number.isFinite(report.duration_ms) || report.duration_ms <= 0 ||
      !validBattleFormation(report.allies, report.version) || !report.waves.length || !report.waves.every(wave => validBattleFormation(wave, report.version))) {
    battleRunning = false;
    return toast("战斗数据不完整，请重新同步");
  }
  st = { ...st, waves: report.waves.length };
  const prepare = (u, index, side) => ({ ...u, ...battleStatusFields(u), uid: u.uid || side[0] + index, side, slot: report.version >= 2 ? u.slot : index, girl: GIRLS_BY_ID.get(u.girlId) });
  const allies = report.allies.map((u, index) => prepare(u, index, "ally"));
  const waves = report.waves.map(wave => wave.map((u, index) => prepare(u, index, "enemy")));
  for (const enemy of waves.flat()) {
    if (enemy.monsterId || enemy.girlId || typeof ENEMY_TPL === 'undefined') continue;
    const entry = ENEMY_TPL.find(t => t.img === enemy.img && t.name === enemy.name);
    if (!entry) continue;
    enemy.bellEntry = entry;
    setBellAppearance(enemy, entry);
    if (entry.phase && report.events.some(e => e.src === enemy.uid && e.skill_key === 'bell-unwind' && waves[e.wave ?? 0]?.includes(enemy))) {
      enemy.bellPhase = 1;
      enemy.title = '第一形态 · 守钟';
      const nextForm = new Image();
      nextForm.src = unitAsset(entry.phase.battleImg);
    }
  }
  // The opening star-crown event belongs to the recorded fighter. Enemy UIDs
  // may be reused by the next wave, while allies carry over between waves.
  for (const event of report.events) {
    if (!isStarCrownEvent(event)) continue;
    const owner = allies.find(unit => unit.uid === event.src) || waves[event.wave ?? 0]?.find(unit => unit.uid === event.src);
    if (owner) owner.starCrown = true;
  }
  // HTTP Date has whole-second precision; do not add that rounding to a fresh report.
  const remaining = confirmedResult ? report.duration_ms : Math.min(report.duration_ms, Math.max(0, run.ready_at - Store.serverNow()));
  const battle = {
    stage: st, run, confirmedResult, allies, waves, waveIdx: 0, rounds: 0, runId: run.id,
    report, activityBattle: run.activity_battle || null, arena: run.arena || null, guildBattle: run.guild_battle || null, readyAt: run.ready_at, readyDeadline: performance.now() + remaining,
    elapsed: Math.max(0, report.duration_ms - remaining), epoch: Store.sessionEpoch, abort: false,
    paused: false, menuPaused: false, steps: 0, speed: 1, skip: false, eventIndex: -1, turnOrder: [],
  };
  battle.playbackTime = () => battlePlaybackTime(battle);
  if (BAT) { dismissBattleMenu(BAT, false); destroyBattleEffects(BAT); }
  window.BattleMotion?.cancelBattleMotion();
  BAT = battle;
  battleRunning = true;
  try {
    nav("page-battle");
    const bountyReplay = battle.activityBattle?.mode === "bounty";
    document.getElementById("page-battle").classList.toggle("bounty-replay", bountyReplay);
    const replayBar = document.getElementById("bounty-replay-bar");
    if (replayBar) {
      replayBar.hidden = !bountyReplay;
      document.getElementById("bounty-replay-title").textContent = bountyReplay ? st.name : "";
    }
    for (const id of ["wave-title", "skill-banner", "scene-flash"]) {
      const el = document.getElementById(id);
      clearTimeout(el._t);
      el.classList.add("hidden");
    }
    document.getElementById("scene-bg").style.backgroundImage = "url(" + battleSceneImage(st) + ")";
    renderBattle();
    battle.vfx = window.BattleVFX?.attach(battle);
    pauseHiddenBattleReplay();
    await playServerBattle(battle);
  } catch (e) {
    if (battleCurrent(battle)) {
      if (battle.arena) { finishArenaReplay(battle); return; }
      if (battle.activityBattle) { finishActivityReplay(battle); return; }
      if (battle.guildBattle) { finishGuildReplay(battle); return; }
      if (battle.confirmedResult) { await battleEnd(battle); return; }
      battle.playbackFailed = true;
      renderBattleControls(battle, "战斗播放中断，可重新同步或重试结算");
      showBattleRecovery(battle, "战斗播放中断，奖励仍由服务器结算，不会丢失或重复发放。");
    }
  } finally {
    destroyBattleEffects(battle);
    if (!battleCurrent(battle)) dismissBattleMenu(battle, false);
    if (BAT === battle) battleRunning = !battle.settled && !battle.abort;
  }
}

/* ---------- 渲染 ---------- */
// Go omits empty status fields. Each server snapshot replaces the previous set.
function battleStatusFields(snapshot) {
  const state = snapshot.combatState || {}, j = snapshot.joinery || {};
  return {
    combatState: state, joinery: snapshot.joinery, pulseCount:snapshot.pulse_count ?? j.pulses?.length ?? 0, marked:!!(snapshot.marked || j.mark),
    slow:snapshot.slow || 0, slowT:snapshot.slowT || 0, stunT:snapshot.stunT || 0, taunt:snapshot.taunt || 0,
    atkUp:snapshot.atkUp || 0, defUp:snapshot.defUp || 0, defBreak:snapshot.defBreak || 0,
    atkUpT:snapshot.atkUpT || 0, defUpT:snapshot.defUpT || 0, defBreakT:snapshot.defBreakT || 0,
    extra:!!snapshot.extra, dotT:snapshot.dotT || 0, poison_layers:snapshot.poison_layers || 0,
    s: state.s, company: state.company, formation: state.formation,
    dream: state.dream, nightmares: state.nightmares, dreamMarks: state.dreamMarks,
    drowsy: state.drowsy, sleepT: state.sleepT, controlProtection: state.controlProtection, controlImmune: state.controlImmune,
    boundT: j.bound, confusedT: j.confused, skillNullify: j.nullify, suppressedT: j.suppressed,
    heavyT: j.heavy, healBlockT: j.heal_block, invulnerableT: j.invulnerable,
    silenceT: snapshot.silenceT || 0, monsterStates: snapshot.monsterStates || [],
    reflectT: snapshot.reflectT || 0, reflectPct: snapshot.reflectPct || 0,
    healCut: snapshot.healCut || 0, healCutT: snapshot.healCutT || 0,
    shieldCut: snapshot.shieldCut || 0, shieldCutT: snapshot.shieldCutT || 0,
    counterCut: snapshot.counterCut || 0, counterCutT: snapshot.counterCutT || 0,
  };
}
function destroyFormationEffects(battle) {
  window.BattleMotion?.cancelBattleMotion(battle);
  battle.dreamEffects?.destroy();
  battle.specialistEffects?.destroy();
  battle.dreamEffects = battle.specialistEffects = null;
}
function destroyBattleEffects(battle) {
  destroyFormationEffects(battle);
  battle.vfx?.destroy();
  battle.vfx = null;
  if (BAT === battle) clearStarCrownBanner();
}
const cutOf = src => unitAsset(src).replace(/\.webp$/, "-cut.webp");
function setBellAppearance(unit, form) {
  for (const key of ['battleImg','fxColor','fxAccent','ultSeal','motif','skillName']) unit[key] = form[key];
  unit.title = form.title || form.faction;
  if (form !== unit.bellEntry) {
    unit.img = form.img;
    unit.name = form.name;
  }
}
function validBattleFormation(units, version = 0) {
  if (!Array.isArray(units) || !units.length || units.length > 6) return false;
  const slots = units.map((unit, index) => version >= 2 ? unit.slot : index);
  return slots.every(slot => Number.isInteger(slot) && slot >= 0 && slot < 6) && new Set(slots).size === slots.length;
}
function unitHTML(u, idx) {
  const hpPct = Math.max(0, (u.hp / u.maxHp) * 100);
  const shieldPct =
    u.shield > 0 ? Math.min(100, (u.shield / u.maxHp) * 100) : 0;
  const idle = window.FrostEditions?.art?.(u.girlId)?.idle;
  const face = unitAsset(
    (idle && 'content/cards/' + u.girlId + '/' + idle) || u.girl?.battleImg ||
      u.battleImg ||
      (u.monsterId ? u.img : cutOf(u.girl ? u.girl.img : u.img)),
  );
  const element = ELEM[u.elem];
  const slot = u.slot ?? idx;
  const fullRage = (u.rage || 0) >= 100 ? "full-rage" : "";
  return `<div class="unit ${u.side === "enemy" ? "enemy" : ""} ${u.boss ? "boss" : ""} ${u.alive ? "" : "dead"} ${u.shield > 0 ? "has-shield" : ""} ${fullRage}" id="u-${esc(u.uid)}" data-slot="${slot}" ${u.girlId ? `data-girl-id="${esc(u.girlId)}"` : ""} ${u.monsterId ? `data-monster="${esc(u.monsterId)}" data-boss-role="${esc(u.bossRole || "")}"` : ""} style="--bd:${-(idx * 0.9).toFixed(2)}s;--ed:${(idx * 0.08).toFixed(2)}s;--fx-c:${u.girl?.fxColor || u.fxColor || "#f0ce91"}" title="${esc(u.name)} · 生命 ${u.hp}/${u.maxHp} · 怒气 ${u.rage}/100">
    <span class="u-slot">${u.bossRole === "main" ? "正 BOSS · " : u.bossRole === "deputy" ? "副 BOSS · " : u.boss ? "BOSS · " : ""}${slot < 3 ? "前" : "后"}${slot + 1}</span>
    <div class="u-ring" aria-hidden="true"></div>
    <div class="u-overhead">
      <div class="u-states" aria-label="状态">${unitStatusMarkup(u)}</div>
      <div class="u-bars-row">
        ${element ? `<span class="u-elem-badge" style="--elem:${element.color}" title="${element.name}系">${element.name}</span>` : ""}
        <div class="u-bars-col">
          <div class="hp-bar" role="meter" aria-label="${esc(u.name)}生命" aria-valuemin="0" aria-valuemax="${u.maxHp}" aria-valuenow="${u.hp}">
            <div class="hp-trail" style="width:${hpPct}%"></div>
            <div class="hp-fill" style="width:${hpPct}%"></div>
            <div class="hp-shield" style="width:${shieldPct}%"></div>
          </div>
          <div class="mp-bar"><div class="mp-fill" style="width:${u.rage}%"></div></div>
        </div>
      </div>
    </div>
    <div class="u-body">${u.starCrown ? '<span class="u-star-crown" aria-hidden="true"></span>' : ""}<img class="u-face" src="${esc(face)}" alt=""><span class="u-status-vfx" aria-hidden="true"></span></div>
    <div class="u-name">${esc(u.name)}</div>
  </div>`;
}

function unitStatusMarkup(u) {
  const state = u.combatState || {}, formation = state.formation || {};
  const sourceStates = [
    ...(state.company?.labels || []),
    ...Object.entries(formation.resources || {}).filter(([,value]) => Number.isFinite(value) && value > 0).map(([name,value]) => `${name} ${value}`),
    ...(formation.marks || []).map(mark => mark.key).filter(Boolean),
    ...(state.dream ? [`梦息 ${state.dream}`] : []),
    ...(state.sleepT ? [`沉眠 ${state.sleepT}`] : []),
    ...(state.nightmares?.length ? [`梦魇 ${state.nightmares.length}`] : []),
  ];
  const j = u.joinery;
  const joinery = (j ? `${u.girlId === "xs039" ? `<span>亮榫 ${j.peg || 0}/3</span>` : ""}${j.cooldown > 0 ? `<span>冷却 ${j.cooldown}</span>` : ""}${u.pulseCount ? `<span class="poison-state" title="行动开始时推进，净化可移除">留震 ${u.pulseCount}</span>` : ""}${u.marked ? '<span class="shield-state">榫印</span>' : ""}${j.guard > 0 ? '<span class="shield-state">救助减伤</span>' : ""}${j.field_until > 0 ? '<span>弦场</span>' : ""}` : "") + [...new Set(sourceStates)].map(label => `<span>${esc(label)}</span>`).join("");
  return `${u.dotT > 0 ? `<span class="poison-state" title="每次行动受到侵蚀，治疗与吸血减半">侵蚀 ${u.dotT}</span>` : ""}${u.stunT > 0 ? '<span>眩晕</span>' : ""}${u.silenceT > 0 ? `<span class="poison-state" title="本次行动不能释放主动技能，怒气保留；可净化">禁魔 ${u.silenceT}</span>` : ""}${u.shield > 0 ? '<span class="shield-state">护盾</span>' : ""}${[ ["healCut","healCutT","减疗"], ["shieldCut","shieldCutT","抑盾"], ["counterCut","counterCutT","消震"] ].filter(([,clock])=>u[clock]>0).map(([key,clock,label])=>`<span class="poison-state" title="可净化；剩余${u[clock]}回合（含当前回合）">${label}${u[key] ? u[key] + "%" : ""}</span>`).join("")}${u.reflectT > 0 ? `<span class="shield-state">盾反${u.reflectPct ? u.reflectPct + "%" : ""}</span>` : ""}${u.atkUp > 0 ? `<span>攻+${u.atkUp}%</span>` : ""}${u.defUp > 0 ? `<span>防+${u.defUp}%</span>` : ""}${u.taunt > 0 ? '<span>嘲讽</span>' : ""}${u.defBreakT > 0 ? '<span>破甲</span>' : ""}${u.slowT > 0 ? '<span>减速</span>' : ""}${u.extra ? '<span>再动</span>' : ""}${joinery}${(u.monsterStates||[]).map(s=>`<span class="monster-status" title="${esc(s.name)}">${esc(s.name)} ${s.turns>=999?'':s.turns}</span>`).join('')}`;
}
function formationHTML(list, side) {
  return Array.from({ length: 6 }, (_, slot) => {
    const index = list.findIndex((u, i) => (u.slot ?? i) === slot);
    const front = slot < 3;
    const column = side === "ally" ? (front ? 2 : 1) : (front ? 1 : 2);
    return `<div class="battle-slot ${index < 0 ? "vacant" : "occupied"}" data-slot="${slot}" style="--slot-row:${slot % 3 + 1};--slot-column:${column}">${index < 0 ? `<span>${front ? "前" : "后"} ${slot + 1}</span>` : unitHTML(list[index], index)}</div>`;
  }).join("");
}
function renderBattleTimeline(battle) {
  const round = document.getElementById("battle-round");
  if (round) round.textContent = battle.rounds || 0;
  document.getElementById("battle-hud-round").textContent = battle.rounds || 0;
  const order = document.getElementById("battle-turn-order");
  const completed = battle.actedUids || [];
  const sequence = battle.turnOrder || [];
  const upcoming = sequence.filter(
    (uid) => uid !== battle.actor && !completed.includes(uid),
  );
  const actedList = sequence.filter(
    (uid) => uid !== battle.actor && completed.includes(uid),
  );
  // Active unit sits at index 0 (rendered prominently at bottom "出手" node in vertical rail via flex-direction: column-reverse, or left in horizontal mode)
  const displayOrder = [
    ...(battle.actor ? [battle.actor] : []),
    ...upcoming,
    ...actedList,
  ];

  if (order) {
    const liveQueueLen = Math.max(1, upcoming.length + (battle.actor ? 1 : 0));
    const markup =
      displayOrder
        .map((uid, idx) => {
          const u = battleUnit(battle, uid);
          if (!u) return "";
          const active = battle.actor === uid;
          const isActed = !active && completed.includes(uid);
          const face = unitAsset(u.girl?.img || u.img);
          const elem = ELEM[u.elem];
          let pct = 100;
          if (!active) {
            if (isActed) pct = Math.max(8, 26 - actedList.indexOf(uid) * 4);
            else pct = Math.max(36, Math.round(96 - (idx / liveQueueLen) * 52));
          }
          return `<span class="turn-unit ${u.side === "enemy" ? "enemy" : "ally"} ${u.boss ? "is-boss" : ""} ${active ? "current" : ""} ${u.alive ? "" : "fallen"} ${isActed ? "acted" : ""}" title="${esc(u.name)} · 行动进度 ${pct}%${active ? " · 行动中" : ""}" aria-label="${esc(u.name)}${active ? " · 行动中" : ""}" ${active ? 'aria-current="step"' : ""}>
        <img src="${esc(face)}" alt="">
        ${elem ? `<i class="turn-elem" style="--ec:${elem.color}"></i>` : ""}
        <b class="turn-pct">${active ? "出手" : pct + "%"}</b>
      </span>`;
        })
        .join("") || '<span class="turn-empty">蓄势</span>';
    if (order._lastTurns !== markup) {
      order.innerHTML = markup;
      order._lastTurns = markup;
    }
  }
  const progress = document.getElementById("battle-turn-progress");
  if (progress)
    progress.textContent = `${Math.max(0, (battle.eventIndex ?? -1) + 1)}/${battle.report.events.length}`;
}

/* ---------- 顶部 Boss 专属多段血条 ---------- */

const SKILL_ICONS = {
  flame: '<path d="M12 2c1.5 3.6 5 5.4 5 10a5 5 0 1 1-10 0c0-2.6 1.5-4.8 3-6.4.2 1.7 1.3 2.7 2 2.9-.6-2.4-.5-4.6 0-6.5z"/>',
  lotus: '<path d="M12 4c2 2.5 3 5.2 3 8s-1.3 5-3 6c-1.7-1-3-3.2-3-6s1-5.5 3-8zm-6.5 4.5c2.2 1 3.8 2.8 4.4 5.3-2.6.6-5-.3-6.4-2.2 1-1.3 1.4-2.2 2-3.1zm13 0c.6.9 1 1.8 2 3.1-1.4 1.9-3.8 2.8-6.4 2.2.6-2.5 2.2-4.3 4.4-5.3z"/>',
  inferno: '<path d="M12 2l2.3 5.4L20 6l-2.6 5.2L22 14l-5.8 1.2L15 21l-3-4-3 4-1.2-5.8L2 14l4.6-2.8L4 6l5.7 1.4z"/>',
  leaf: '<path d="M19 4C11 4 5 9 5 17c0 1.2.2 2.2.5 3 2.5-3.2 5.4-5.5 9.5-7-3.4 2.3-5.8 4.6-7.6 7.5 7.5-.3 12.6-5.7 12.6-13.5 0-1.1-.3-2.1-1-3z"/>',
  shield: '<path d="M12 3l7 3v5.5c0 4.6-3 8.1-7 9.5-4-1.4-7-4.9-7-9.5V6l7-3z"/>',
  blessing: '<path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2L12 3zm6.5 12.5l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1 1-2.5z"/>',
  compass: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M15.6 8.4l-2.2 5-5 2.2 2.2-5 5-2.2z"/>',
  wave: '<path d="M3 14c2.2-3 4.4-3 6.6 0s4.4 3 6.6 0 3.2-2.2 4.8-1.4v3.4c-1.8.8-3.2 1.8-5.4 1.8s-4.4-3-6.6-3-4.4 3-6 2v-2.8zm0-5c2.2-3 4.4-3 6.6 0s4.4 3 6.6 0 3.2-2.2 4.8-1.4v2.6c-1.8.8-3.2 1.6-5.4 1.6s-4.4-2.8-6.6-2.8-4.4 2.8-6 1.8V9z"/>',
  treasure: '<path d="M12 2l2.8 6.2L21 9l-4.8 4.3L17.6 20 12 16.6 6.4 20l1.4-6.7L3 9l6.2-.8L12 2z"/>',
  sword: '<path d="M19.5 4.5l-2.1 5.6-6.9 6.9 1.6 1.6-1.4 1.4-2.3-2.3-2.8 2.8-1.6-1.6 2.8-2.8-2.3-2.3 1.4-1.4 1.6 1.6 6.9-6.9 5.1-2.6z"/>',
  dragon: '<path d="M4 17c3-1 5-4 6-8 1.5 1.8 3.5 2.2 6 .8-1.2 2.8-.6 4.7 1.8 6.2-3.4.5-6.2-.4-8.1-2.2-1.4 2.4-3.3 3.7-5.7 3.2zM14 4l6 2-3.2 3.2L14 4z"/>',
  slash: '<path d="M4 18C7 10 13 5 20 4c-4 4.2-7.4 9-9.5 15.5L4 18zm6.5 2c1.8-4.5 5-8.2 9.5-10.5-2.6 4-4.8 7.6-6.2 11.5l-3.3-1z"/>',
  frost: '<path d="M11 3h2v6.6l4.7-4.7 1.4 1.4-4.7 4.7H21v2h-6.6l4.7 4.7-1.4 1.4-4.7-4.7V21h-2v-6.6l-4.7 4.7-1.4-1.4 4.7-4.7H3v-2h6.6L4.9 6.3l1.4-1.4L11 9.6V3z"/>',
  mirror: '<path d="M12 3l7 9-7 9-7-9 7-9zm0 3.6L7.8 12 12 17.4 16.2 12 12 6.6z"/>',
  blizzard: '<path d="M12 2l3 6 6 3-6 3-3 6-3-6-6-3 6-3 3-6zm0 5.5L10.4 10.4 7.5 12l2.9 1.6L12 16.5l1.6-2.9 2.9-1.6-2.9-1.6L12 7.5z"/>',
  arrow: '<path d="M19 5l-5.5 1.5 1.8 1.8-9.8 9.8 1.4 1.4 9.8-9.8 1.8 1.8L19 5zM5 14l-1.5 5.5L9 18l-4-4z"/>',
  wind: '<path d="M3 10h11a3 3 0 1 0-3-3h2a1 1 0 1 1 1 1H3v2zm0 4h14a2.5 2.5 0 1 1-2.5 2.5h2A4.5 4.5 0 1 0 17 12H3v2z"/>',
  pierce: '<path d="M21 3l-8 3 2.5 2.5L3 21l12.5-12.5L18 11l3-8zM7 6l2 2-5 5-2-2 5-5z"/>',
  thunder: '<path d="M13 2L4.5 13.5H11L10 22L19.5 10.5H13L13 2Z"/>',
  bell: '<path d="M12 3a6 6 0 0 0-6 6v4l-2 2.5v1h16v-1L18 13V9a6 6 0 0 0-6-6zm0 18a2.4 2.4 0 0 0 2.3-1.8H9.7A2.4 2.4 0 0 0 12 21z"/>',
};

function skillIconSvg(key) {
  const path = SKILL_ICONS[key] || SKILL_ICONS.slash;
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
}

function pickSkillIcon(card, skill, isUlt) {
  const text = `${skill?.name || ""} ${skill?.desc || ""} ${skill?.visual || ""}`;
  if (/钟|槌|锤|鼓|声|响|鸣/.test(text)) return "bell";
  if (/盾|壁垒|护|嘲讽|甲/.test(text) || card?.role === "tank") return "shield";
  if (/治疗|恢复|花|露|祝福|愈/.test(text) || card?.role === "heal") return isUlt ? "blessing" : "leaf";
  if (/雷|电|弧/.test(text) || card?.elem === "thunder") return "thunder";
  if (/冰|霜|雪|寒/.test(text) || card?.elem === "ice") return isUlt ? "blizzard" : "frost";
  if (/火|焰|炎|烧|窑/.test(text) || card?.elem === "fire") return isUlt ? "inferno" : "flame";
  if (/潮|水|浪|海/.test(text) || card?.elem === "water") return "wave";
  if (/箭|矢|弓|射|枪/.test(text) || card?.atkType === "ranged") return isUlt ? "pierce" : "arrow";
  if (/风|羽|翼/.test(text)) return "wind";
  if (/镜|星|穹|梦|阵/.test(text) || card?.elem === "star" || card?.elem === "time") return isUlt ? "treasure" : "mirror";
  if (card?.elem === "plant") return isUlt ? "lotus" : "leaf";
  return isUlt ? "slash" : "sword";
}

function deriveSeal(unit, skillName) {
  if (unit?.ultSeal) return unit.ultSeal;
  if (unit?.girl?.ultSeal) return unit.girl.ultSeal;
  if (unit?.boss) return "灭世";
  const clean = String(skillName || "").replace(/[·\s\-—、，。!！?？【】「」]/g, "");
  if (clean.length >= 2) return clean.slice(0, 2);
  return unit?.side === "enemy" ? "敌袭" : "奥义";
}

function renderBossHud(battle) {
  const hud = document.getElementById("boss-hud");
  if (!hud || !battle) return;
  const cur = battle.waves?.[battle.waveIdx] || [];
  const boss = cur.find(u => u.alive && u.bossRole === "main") || cur.find(u => u.alive && u.boss) || cur.find(u => u.boss);
  if (!boss) {
    hud.hidden = true;
    return;
  }
  hud.hidden = false;
  const hpPct = Math.max(0, (boss.hp / boss.maxHp) * 100);
  const shieldPct =
    boss.shield > 0 ? Math.min(100, (boss.shield / boss.maxHp) * 100) : 0;
  const layers = Math.max(0, Math.ceil((boss.hp / boss.maxHp) * 3));
  const elem = ELEM[boss.elem];

  const avatar = hud.querySelector(".boss-avatar");
  const face = unitAsset(boss.girl?.img || boss.img);
  if (avatar && avatar.getAttribute("src") !== face) avatar.setAttribute("src", face);
  const nameEl = hud.querySelector(".boss-name");
  if (nameEl) nameEl.textContent = boss.name;
  const titleEl = hud.querySelector(".boss-title");
  if (titleEl) titleEl.textContent = boss.title || (boss.bossRole === "deputy" ? "副首领" : "首领");
  const elemEl = hud.querySelector(".boss-elem");
  if (elemEl) elemEl.hidden = !elem;
  if (elemEl && elem) {
    elemEl.textContent = elem.name;
    elemEl.style.setProperty("--ec", elem.color);
  }
  const hpText = hud.querySelector(".boss-hp-num");
  if (hpText)
    hpText.textContent = `${boss.hp.toLocaleString()} / ${boss.maxHp.toLocaleString()}`;
  const layerEl = hud.querySelector(".boss-layers");
  if (layerEl) {
    const phase = boss.bellPhase === 2 ? 'Ⅱ 裂时' : boss.bellPhase === 1 ? 'Ⅰ 守钟' : '';
    layerEl.textContent = boss.alive ? phase || `×${layers}` : '击破';
  }

  const fill = hud.querySelector(".boss-hp-fill");
  const trail = hud.querySelector(".boss-hp-trail");
  const shieldEl = hud.querySelector(".boss-hp-shield");
  const rageFill = hud.querySelector(".boss-rage-fill");
  if (fill) fill.style.width = hpPct + "%";
  if (trail) trail.style.width = hpPct + "%";
  if (shieldEl) shieldEl.style.width = shieldPct + "%";
  if (rageFill) rageFill.style.width = (boss.rage || 0) + "%";
  hud.classList.toggle("is-full-rage", (boss.rage || 0) >= 100 && boss.alive);
  hud.classList.toggle("is-dead", !boss.alive);

  const statesEl = hud.querySelector(".boss-states");
  if (statesEl) statesEl.innerHTML = unitStatusMarkup(boss);
}

/* ---------- 底部当前行动角色栏 & 右下角三技能盘 ---------- */
function battleDeckSkills(actor) {
  const card = actor.girl, kit = card?.skills || {};
  const atlas = card?.atlas?.skills || [];
  const ultimate = atlas.find(s => s.type === "必杀");
  const ultimateKey = kit.ultimate ? "ultimate" : ultimate && kit[ultimate.id] ? ultimate.id : "skill";
  const definitions = [["normal", 1, "normal"]];
  if (ultimateKey !== "skill" && kit.skill) definitions.push(["skill", 2, "tactic"]);
  if (kit[ultimateKey]) definitions.push([ultimateKey, 3, "ult"]);
  return definitions.map(([key, slot, type]) => {
    const skill = kit[key] || {name:"普通攻击", desc:"对目标发动基础攻击。"};
    const entry = atlas.find(s => s.name === skill.name) || {};
    return {key, id:entry.id, slot, type, name:skill.name, desc:skill.desc || entry.text || skill.name,
      cd:skill.cooldown ?? entry.cooldown, cost:skill.rage || entry.rage || 100, icon:pickSkillIcon(card, skill, type === "ult")};
  });
}

function renderCombatDeck(battle, src, event) {
  const dock = document.getElementById("actor-dock");
  const deck = document.getElementById("skill-deck");
  if (!dock || !deck) return;

  const actor = src || battle.allies.find((u) => u.alive) || battle.allies[0];
  if (!actor) return;
  const isEnemy = actor.side === "enemy";
  const elem = ELEM[actor.elem];
  const fxColor = actor.girl?.fxColor || actor.fxColor || "#f0ce91";
  const hpPct = Math.round((actor.hp / actor.maxHp) * 100);
  const ragePct = Math.round(actor.rage || 0);
  const actionLabel = battle.playbackComplete ? '战斗播放完毕' : event?.skill_name
    ? event.skill
      ? `释放绝技 · 【${event.skill_name}】`
      : `施展 · ${event.skill_name}`
    : isEnemy
      ? "敌方蓄势待发"
      : "等待行动";

  dock.style.setProperty("--fx-c", fxColor);
  dock.classList.toggle("is-enemy", isEnemy);
  dock.innerHTML = `
    <div class="actor-portrait">
      <img src="${esc(unitAsset(actor.girl?.img || actor.img))}" alt="${esc(actor.name)}">
      ${elem ? `<span class="actor-elem" style="--ec:${elem.color}">${elem.name}</span>` : ""}
    </div>
    <div class="actor-info">
      <div class="actor-head">
        <strong>${esc(actor.name)}</strong>
        <span class="actor-role">${esc(actor.girl?.atlas?.roleLabel || (actor.boss ? "首领" : isEnemy ? "敌阵" : "伙伴"))}</span>
      </div>
      <div class="actor-action-text">${esc(actionLabel)}</div>
      <div class="actor-mini-bars">
        <i class="amb-hp"><b style="width:${hpPct}%"></b></i>
        <i class="amb-mp"><b style="width:${ragePct}%"></b></i>
      </div>
    </div>
  `;

  // Spirit gauge (灵力魂玉)
  const spirit = Math.min(100, Math.max(0, ragePct));

  if (isEnemy) {
    deck.classList.add("is-enemy-turn");
    deck.style.setProperty("--fx-c", fxColor);
    deck.innerHTML = `
      <div class="enemy-turn-card">
        <span class="enemy-turn-seal">${esc(deriveSeal(actor, event?.skill_name))}</span>
        <div class="enemy-turn-meta">
          <small>${actor.boss ? "首领行动" : "敌方回合"}</small>
          <strong>${esc(event?.skill_name || actor.skillName || actor.name)}</strong>
        </div>
      </div>
    `;
    return;
  }

  deck.classList.remove("is-enemy-turn");
  deck.style.setProperty("--fx-c", fxColor);
  const skills = battleDeckSkills(actor);
  const actionSkill = event && !event.skipped && !event.passive && event.kind === "action"
    ? skills.find(sk => sk.name === event.skill_name) || skills.find(sk => event.skill_key && (sk.key === event.skill_key || sk.id === event.skill_key))
      || (!event.skill_key && !event.skill_name ? skills[event.skill ? skills.length - 1 : 0] : null)
    : null;
  const ringCirc = 2 * Math.PI * 26;
  const ringOffset = ringCirc * (1 - ragePct / 100);

  deck.innerHTML = `
    <div class="spirit-orb" title="${esc(actor.name)} · 怒气 ${spirit}/100">
      <div class="spirit-fill" style="height:${spirit}%"></div>
      <span>灵</span>
      <b>${spirit}</b>
    </div>
    <div class="skill-arc">
      ${skills
        .map((sk) => {
          const isCasting = sk === actionSkill;
          const isUlt = sk.slot === 3;
          const ready = isUlt ? ragePct >= 100 || isCasting : true;
          return `<button type="button" class="skill-orb skill-${sk.type} ${isCasting ? "is-casting" : ""} ${ready ? "is-ready" : ""}" aria-label="${esc(sk.name)}：${esc(sk.desc)}">
          ${isUlt ? `<svg class="ult-ring" viewBox="0 0 58 58" aria-hidden="true"><circle class="ult-ring-bg" cx="29" cy="29" r="26"/><circle class="ult-ring-val" cx="29" cy="29" r="26" stroke-dasharray="${ringCirc.toFixed(1)}" stroke-dashoffset="${ringOffset.toFixed(1)}"/></svg>` : ""}
          <span class="skill-ico">${skillIconSvg(sk.icon)}</span>
          <span class="skill-tag">${isUlt ? "绝技" : sk.slot === 2 ? "战技" : "普攻"}</span>
          <span class="skill-name-mini">${esc(sk.name)}</span>
          <span class="skill-tip" role="tooltip"><strong>${esc(sk.name)}</strong><em>${isUlt ? `消耗怒气 ${sk.cost}` : sk.cd ? `冷却 ${sk.cd} 回合` : "普攻"}</em><span>${esc(sk.desc)}</span></span>
        </button>`;
        })
        .join("")}
    </div>
  `;
}

/* ---------- 连击计数器 ---------- */
let comboState = { hits: 0, totalDmg: 0, timer: 0 };
function resetCombo() {
  comboState.hits = 0;
  comboState.totalDmg = 0;
  clearTimeout(comboState.timer);
  document.getElementById("combo-counter")?.classList.add("hidden");
}
function pushCombo(dmg) {
  const el = document.getElementById("combo-counter");
  if (!el || dmg <= 0) return;
  comboState.hits += 1;
  comboState.totalDmg += dmg;
  if (comboState.hits < 2) return;
  el.innerHTML = `<div class="combo-num">${comboState.hits}<small>连击</small></div><div class="combo-dmg">总伤 ${comboState.totalDmg.toLocaleString()}</div>`;
  el.classList.remove("hidden", "pop");
  void el.offsetWidth;
  el.classList.add("pop");
  clearTimeout(comboState.timer);
  comboState.timer = setTimeout(() => el.classList.add("hidden"), 1500);
}


function toggleBattleSound() {
  const on = window.BattleSFX ? window.BattleSFX.toggle() : false;
  const btn = document.getElementById("battle-sound-toggle");
  if (btn) {
    btn.setAttribute("aria-pressed", String(on));
    btn.classList.toggle("is-muted", !on);
    btn.title = on ? "音效已开启，点击静音" : "音效已静音，点击开启";
    btn.setAttribute("aria-label", on ? "关闭战斗音效" : "开启战斗音效");
  }
}

function battleSceneImage(stage) {
  if (stage?.id === "bounty" && stage.type === "activity") return "assets/bounty-day/stadium.webp";
  const migration = globalThis.MigrationUI?.scene(stage);
  if (migration) return migration;
  // Stage cards contain decorative frames; battlefields need a wide ground plane.
  return /(?:^|\/)d05-tide\.webp(?:[?#]|$)/.test(stage?.img || "") ? "assets/d05-tide.webp" : "assets/ui/module-replica/harbor/sanctum.webp";
}
function renderBattle() {
  destroyFormationEffects(BAT);
  const scene = document.getElementById("battle-scene");
  BAT.scene = scene;
  document.getElementById("scene-bg").style.backgroundImage = "url(" + battleSceneImage(BAT.stage) + ")";
  globalThis.MigrationUI?.applyScene(document.getElementById('scene-bg'), BAT.stage);
  const cur = BAT.waves[BAT.waveIdx];
  if (!BAT.skip && window.FrostBellFX && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    cur.forEach(window.FrostBellFX.preload);
  }
  BAT.enemies = cur;
  BAT.round = BAT.rounds;
  BAT.units = new Map([...BAT.allies, ...cur].map(unit => [unit.uid, unit]));
  renderBattleHud();
  resetCombo();
  renderBossHud(BAT);
  renderCombatDeck(BAT);
  const boxes = [["side-ally", BAT.allies], ["side-enemy", cur]];
  boxes.forEach(([id, list]) => {
    const box = document.getElementById(id);
    box.classList.toggle("solo-boss", list.length === 1 && Boolean(list[0].boss));
    box.innerHTML = formationHTML(list, id === "side-ally" ? "ally" : "enemy");
    box.querySelectorAll(".unit").forEach(el => el.classList.add("enter"));
  });
  BAT.nodes = new Map();
  for (const unit of BAT.units.values()) {
    const button = document.getElementById("u-" + unit.uid);
    if (!button) continue;
    const view = { button, avatar: button.querySelector(".u-face"), statusOverlay: button.querySelector(".u-status-vfx") };
    BAT.nodes.set(unit.uid, view);
    const editions = window.FrostEditions;
    if (editions && unit.girlId) {
      editions.themeSlot(button.closest(".battle-slot"), unit.girlId);
      if (editions.art(unit.girlId)?.idle) {
        button.classList.add("lit-portrait");
        button.style.setProperty("--rest-image", 'url("' + view.avatar.src + '")');
        const n = editions.number(unit.girlId);
        if (n < 13 || n > 16) {
          const plinth = document.createElement("span");
          plinth.className = "xs18-base";
          plinth.setAttribute("aria-hidden", "true");
          button.prepend(plinth);
        }
      }
    }
    reflectFormation(view, unit, BAT.round);
    window.FrostStatusVfx?.syncUnitOverlay(view, unit, BAT.round);
  }
  if (!BAT.skip && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches && scene.getBoundingClientRect?.().width) {
    BAT.dreamEffects = window.FrostDreamBattle?.mount(BAT);
    BAT.specialistEffects = window.FrostSpecialistBattle?.mount(BAT);
  }
  const entrants = boxes.flatMap(([id]) => [...document.getElementById(id).querySelectorAll('.unit.enter')]);
  setTimeout(() => entrants.forEach(el => el.classList.remove('enter')), 850);
  renderBattleTimeline(BAT);
}
function reflectFormation(view, unit, round) {
  if (!window.FrostEditions || !unit.girlId) return;
  window.Veil24FX?.reflect(view, unit, round);
  window.Rift23FX?.reflect(view, unit, round);
  window.FrostBatch20?.reflect(view.button, unit);
  window.FrostBatch19?.reflect(view.button, unit);
  const until = unit.alive && unit.formation?.banishUntil;
  view.button.classList.toggle("abyss-away", !!until);
  if (until) view.button.dataset.returnTurn = until;
  else delete view.button.dataset.returnTurn;
  view.button.classList.toggle("vigil-soul", !!(unit.alive && unit.formation?.vigilSoul));
}
function updateUnit(u) {
  const el = document.getElementById("u-" + u.uid);
  if (!el) return;
  if (u.bellPhase === 2 && u.bellEntry?.phase && el.dataset.bellPhase !== '2') {
    el.dataset.bellPhase = '2';
    el.style.setProperty('--fx-c', u.fxColor);
    el.querySelector('.u-face').src = u.battleImg;
    el.querySelector('.u-name').textContent = u.name;
    el.querySelector('.hp-bar').setAttribute('aria-label', u.name + '生命');
  }
  const hpPct = Math.max(0, (u.hp / u.maxHp) * 100);
  const shieldPct =
    u.shield > 0 ? Math.min(100, (u.shield / u.maxHp) * 100) : 0;
  el.querySelector(".hp-fill").style.width = hpPct + "%";
  const trail = el.querySelector(".hp-trail");
  if (trail) trail.style.width = hpPct + "%";
  const shieldEl = el.querySelector(".hp-shield");
  if (shieldEl) shieldEl.style.width = shieldPct + "%";
  el.querySelector(".hp-bar").setAttribute("aria-valuenow", u.hp);
  el.title = `${u.name} · 生命 ${u.hp}/${u.maxHp} · 怒气 ${u.rage}/100`;
  el.querySelector(".mp-fill").style.width = (u.rage || 0) + "%";
  el.classList.toggle("dead", !u.alive);
  el.classList.toggle("has-shield", (u.shield || 0) > 0);
  el.classList.toggle("full-rage", (u.rage || 0) >= 100 && u.alive);
  const states = el.querySelector(".u-states");
  if (states) states.innerHTML = unitStatusMarkup(u);
  const view = BAT?.nodes?.get(u.uid);
  if (view) {
    reflectFormation(view, u, BAT.round);
    window.FrostStatusVfx?.syncUnitOverlay(view, u, BAT.round);
  }
  if (u.boss && BAT) renderBossHud(BAT);
}

/* 顶部战斗 HUD：关卡名、类型、波次点 */
function renderBattleHud() {
  const st = BAT.stage;
  document.getElementById("bh-name").textContent = st.name;
  document.getElementById("bh-type").textContent = st.type;
  const box = document.getElementById("bh-waves");
  box.innerHTML = Array.from({ length: st.waves }, (_, i) =>
    `<i class="${i <= BAT.waveIdx ? "on" : ""}"></i>`).join("");
  document.querySelector(".hud-stage-name").textContent = st.name;
  document.getElementById("battle-hud-wave").textContent = `${BAT.waveIdx + 1}/${st.waves}`;
  document.getElementById("hud-wave-pips").innerHTML = box.innerHTML;
  renderBattleControls(BAT, "正在播放战斗数据");
}
function renderBattleControls(battle, message) {
  renderPlaybackControls(battle);
  const button = document.getElementById("btn-flee");
  let status = document.getElementById("bh-status");
  // An older cached HTML shell can load this script during a rolling release.
  if (!status && button) {
    status = document.createElement("span");
    status.id = "bh-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    button.before(status);
  }
  if (status) status.textContent = message;
  document.getElementById("battle-report-status").textContent = message;
  if (!button) return;
  button.onclick = battleControl;
  button.disabled = Boolean(battle.settling);
  if (battle.activityBattle) {
    button.textContent = battle.settled ? "返回玩法" : "跳过战斗";
    return;
  }
  if (battle.arena) {
    button.textContent = battle.settled ? "返回竞技场" : "跳过战斗";
    return;
  }
  if (battle.guildBattle) {
    button.textContent = battle.settled ? "返回公会" : "跳过战斗";
    return;
  }
  if (battle.settled) button.textContent = battle.stage.progression ? "返回成长" : "返回副本";
  else if (battle.confirmedResult) button.textContent = "跳过战斗";
  else if (battle.playbackFailed) button.textContent = "同步战斗";
  else if (battle.playbackComplete) button.textContent = "重新同步";
  else button.textContent = "撤退";
}
function floatText(u, text, cls, badge = "") {
  const el = document.getElementById("u-" + u.uid);
  if (!el) return;
  const t = document.createElement("div");
  t.className = "float-text " + cls;
  const jitterX = Math.round((Math.random() - 0.5) * 34);
  const jitterY = Math.round((Math.random() - 0.5) * 16);
  t.style.setProperty("--jx", jitterX + "px");
  t.style.setProperty("--jy", jitterY + "px");
  t.innerHTML =
    (badge ? `<em class="ft-badge">${esc(badge)}</em>` : "") +
    `<span>${esc(text)}</span>`;
  el.appendChild(t);
  t.addEventListener('animationend', () => t.remove(), {once:true});
}

/* ---------- 战斗命中与状态反馈 ---------- */

function unitPoint(u) {
  const el = document.getElementById("u-" + u.uid);
  const stage =
    document.getElementById("battle-stage") ||
    document.getElementById("battle-scene");
  if (!el || !stage) return null;
  const s = stage.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const sx = (stage.clientWidth || s.width) / (s.width || 1);
  const sy = (stage.clientHeight || s.height) / (s.height || 1);
  return {
    x: (r.left - s.left + r.width / 2) * sx,
    y: (r.top - s.top + r.height * 0.42) * sy,
  };
}

function spawnFx(x, y, cls, color) {
  const d = document.createElement("div");
  d.className = "fx " + cls;
  if (color) d.style.setProperty("--fx-c", color);
  d.style.left = x + "px"; d.style.top = y + "px";
  document.getElementById("fx-layer").appendChild(d);
  setTimeout(() => d.remove(), 750);
}
function hitAnim(u, crit = false) {
  const el = document.getElementById("u-" + u.uid);
  if (!el) return;
  const dir = u.side === "ally" ? "hit-r" : "hit-l";
  el.classList.remove("hit-r", "hit-l", "hit-crit");
  void el.offsetWidth;
  el.classList.add(dir);
  if (crit) el.classList.add("hit-crit");
  setTimeout(() => el.classList.remove(dir, "hit-crit"), 420);
}

function castAnim(u) {   // 法术：浮空施法
  const el = document.getElementById("u-" + u.uid);
  if (!el) return;
  el.classList.remove("casting"); void el.offsetWidth; el.classList.add("casting");
  setTimeout(() => el.classList.remove("casting"), 640);
}
function shieldAnim(u) {
  const el = document.getElementById("u-" + u.uid);
  if (!el) return;
  el.classList.remove("shielded"); void el.offsetWidth; el.classList.add("shielded");
  setTimeout(() => el.classList.remove("shielded"), 550);
}
function isStarCrownEvent(event) {
  return event.src && typeof event.skill_name === "string" && event.skill_name.startsWith("星冕·");
}
function clearStarCrownBanner() {
  const banner = document.getElementById("skill-banner");
  if (!banner?.querySelector(".sk-star-crown")) return;
  clearTimeout(banner._t);
  banner.classList.add("hidden");
  banner.replaceChildren();
}
function skillBanner(name, crowned = false) {
  const b = document.getElementById("skill-banner");
  b.innerHTML = `<div class="sk-name${crowned ? " sk-star-crown" : ""}">${esc(name)}</div>`;
  b.classList.remove("hidden"); void b.offsetWidth;
  clearTimeout(b._t);
  b._t = setTimeout(() => b.classList.add("hidden"), 750);
}
function sceneShake() {
  BAT?.vfx?.shake(10, 380, 0, .4);
  const s = document.getElementById("battle-scene");
  s.classList.remove("shake"); void s.offsetWidth; s.classList.add("shake");
  setTimeout(() => s.classList.remove("shake"), 420);
}
function flashScene() {
  const f = document.getElementById("scene-flash");
  f.classList.remove("hidden", "go"); void f.offsetWidth;
  f.classList.add("go");
  f.onanimationend = () => f.classList.add("hidden");
}
function waveTitle(text, sub = "") {
  const w = document.getElementById("wave-title");
  const isBoss =
    text.includes("BOSS") || text.includes("深渊") || text.includes("强敌");
  w.classList.toggle("is-boss", isBoss);
  w.innerHTML = `<div class="wt-inner"><div class="wt-main">${esc(text)}</div>${sub ? `<div class="wt-sub">${esc(sub)}</div>` : ""}</div>`;
  w.classList.remove("hidden", "go");
  void w.offsetWidth;
  w.classList.add("go");
  w.onanimationend = () => w.classList.add("hidden");
}

/* ---------- 战斗数据播放 ---------- */
function renderPlaybackControls(battle) {
  const ended = Boolean(battle.playbackComplete || battle.settled || battle.playbackFailed || battle.skip);
  const pause = document.getElementById("battle-pause");
  if (pause) { pause.textContent = battle.paused ? "继续" : "暂停"; pause.disabled = ended; pause.setAttribute("aria-pressed", String(Boolean(battle.paused))); }
  for (const id of ["battle-step", "battle-skip"]) {
    const button = document.getElementById(id);
    if (button) button.disabled = ended;
  }
  document.querySelectorAll("[data-battle-speed]").forEach(button => {
    button.setAttribute("aria-pressed", String(Number(button.dataset.battleSpeed) === (battle.speed || 1)));
    button.disabled = ended;
  });
  const cycle = document.getElementById("battle-speed-cycle");
  if (cycle) {
    const speed = battle.speed || 1, next = speed === 1 ? 2 : speed === 2 ? 4 : 1;
    cycle.textContent = speed + "×";
    cycle.setAttribute("aria-label", `战斗速度 ${speed} 倍，点击切换为 ${next} 倍`);
    cycle.disabled = ended || Boolean(battle.menuPaused);
  }
  const menu = document.getElementById("battle-menu-open");
  if (menu) menu.disabled = Boolean(battle.settled || battle.settling || battle.menuPaused);
  document.getElementById("battle-result-open").hidden = !battle.settled;
  renderBattleMenu(battle);
}
// This clock counts presentation time only. Pausing never changes ready_at.
function battlePlaybackTime(battle) {
  const now = performance.now();
  if (battle.playbackClockAt === undefined) {
    battle.playbackClockAt = now;
    battle.playbackClockElapsed = 0;
  }
  if (!battle.menuPaused) battle.playbackClockElapsed += Math.max(0, now - battle.playbackClockAt) * (battle.speed || 1);
  if (battle.contactAt != null) battle.playbackClockElapsed = Math.min(battle.playbackClockElapsed, battle.contactAt);
  battle.playbackClockAt = now;
  return battle.playbackClockElapsed;
}
function renderBattleMenu(battle) {
  const menu = document.getElementById("battle-menu");
  if (!menu || menu._battle !== battle || !battle.menuPaused) return;
  const status = document.getElementById("battle-menu-status");
  status.textContent = battle.settling ? "正在退出，请稍候…" : battle.menuError || (battle.arena ? "可以继续观看，也可以返回竞技场。" : battle.guildBattle ? "可以继续观看，也可以返回公会。" : "休息一下，准备好再继续。");
  status.classList.toggle("is-error", Boolean(battle.menuError));
  document.getElementById("battle-menu-resume").disabled = Boolean(battle.settling);
  const exit = document.getElementById("battle-menu-exit");
  exit.disabled = Boolean(battle.settling);
  const bountyReplay = battle.activityBattle?.mode === "bounty";
  document.getElementById("battle-menu-title").textContent = bountyReplay ? "战斗暂停" : "战斗暂停";
  document.getElementById("battle-menu-resume").textContent = bountyReplay ? "继续观看" : "继续战斗";
  exit.textContent = battle.menuError ? "重试退出" : bountyReplay ? "返回赏金竞技场" : battle.arena ? "返回竞技场" : battle.guildBattle ? "返回公会" : "退出战斗";
}
function openBattleMenu() {
  const battle = BAT, menu = document.getElementById("battle-menu");
  if (!battleCurrent(battle) || battle.settled || battle.settling || battle.menuPaused || !menu) return;
  battlePlaybackTime(battle);
  battle.menuPaused = true;
  battle.menuError = "";
  battle.menuFocusBefore = document.activeElement;
  menu._battle = battle;
  menu.hidden = false;
  document.getElementById("battle-scene").classList.add("battle-menu-paused");
  const focusable = () => [...menu.querySelectorAll("button:not(:disabled)")];
  battle.menuKeydown = event => {
    if (menu.hidden || menu._battle !== battle) return;
    if (event.key === "Escape") {
      event.preventDefault(); event.stopPropagation();
      closeBattleMenu();
    } else if (event.key === "Tab") {
      const buttons = focusable(), first = buttons[0], last = buttons.at(-1);
      if (!first) { event.preventDefault(); menu.focus(); }
      else if (event.shiftKey && (document.activeElement === first || !menu.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !menu.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    }
  };
  battle.menuFocusin = event => {
    if (!menu.hidden && menu._battle === battle && !menu.contains(event.target)) (focusable()[0] || menu).focus();
  };
  document.addEventListener("keydown", battle.menuKeydown, true);
  document.addEventListener("focusin", battle.menuFocusin, true);
  renderPlaybackControls(battle);
  document.getElementById("battle-menu-resume").focus();
}
function dismissBattleMenu(battle, restoreFocus = true) {
  if (!battle) return;
  battlePlaybackTime(battle);
  battle.menuPaused = false;
  document.removeEventListener("keydown", battle.menuKeydown, true);
  document.removeEventListener("focusin", battle.menuFocusin, true);
  const menu = document.getElementById("battle-menu");
  if (menu?._battle !== battle) return;
  menu.hidden = true;
  menu._battle = null;
  document.getElementById("battle-scene")?.classList.remove("battle-menu-paused");
  if (battleCurrent(battle)) renderPlaybackControls(battle);
  if (restoreFocus) {
    const previous = battle.menuFocusBefore;
    if (previous?.isConnected && !previous.disabled) previous.focus();
    else document.getElementById("battle-menu-open")?.focus();
  }
  battle.menuFocusBefore = null;
}
function closeBattleMenu() {
  if (!battleCurrent(BAT) || BAT.settling) return;
  dismissBattleMenu(BAT);
}
// Stored replays pause locally in the background; the player resumes explicitly.
// This does not pause server matches or change settlement deadlines.
function pauseHiddenBattleReplay() {
  if (document.hidden && battleCurrent(BAT) && !BAT.playbackComplete && !BAT.settled &&
      !BAT.menuPaused) openBattleMenu();
}
document.addEventListener("visibilitychange", pauseHiddenBattleReplay);
async function exitBattleFromMenu() {
  if (!battleCurrent(BAT) || !BAT.menuPaused || BAT.settling) return;
  BAT.menuError = "";
  return exitBattle();
}
function cycleBattleSpeed() {
  setBattleSpeed(BAT?.speed === 1 ? 2 : BAT?.speed === 2 ? 4 : 1);
}
function toggleBattlePause() {
  if (!battleCurrent(BAT) || BAT.playbackComplete) return;
  BAT.paused = !BAT.paused; BAT.steps = 0;
  renderBattleControls(BAT, BAT.paused ? "本次行动结束后暂停" : "正在播放战斗");
}
function stepBattle() {
  if (!battleCurrent(BAT) || BAT.playbackComplete) return;
  BAT.paused = true; BAT.steps = (BAT.steps || 0) + 1;
  renderBattleControls(BAT, "单步播放 · 完成后暂停");
}
function setBattleSpeed(speed) {
  if (!battleCurrent(BAT) || ![1, 2, 4].includes(speed)) return;
  battlePlaybackTime(BAT);
  BAT.speed = speed;
  renderPlaybackControls(BAT);
}
function skipBattlePlayback() {
  if (!battleCurrent(BAT) || BAT.playbackComplete || BAT.settled || BAT.skip) return;
  BAT.skip = true; BAT.paused = false; BAT.steps = 0;
  destroyBattleEffects(BAT);
  resetCombo();
  renderBattleControls(BAT, "正在跳过演出");
}
// Playback controls change pacing only; server snapshots, ready_at and settlement stay authoritative.
async function battleDelay(battle, milliseconds) {
  const started = battlePlaybackTime(battle);
  while (battleCurrent(battle) && !battle.skip) {
    if (!await waitBattleMenu(battle)) return;
    const remaining = milliseconds - (battlePlaybackTime(battle) - started);
    if (remaining <= 0) return;
    await sleep(Math.min(50, remaining / (battle.speed || 1)));
  }
}
async function waitBattleMenu(battle) {
  while (battleCurrent(battle) && battle.menuPaused) await sleep(50);
  return battleCurrent(battle);
}
async function waitBattleTurn(battle) {
  battle.waitingForStep = Boolean(battle.paused && !battle.steps && !battle.skip);
  while (battleCurrent(battle) && (battle.menuPaused || (battle.paused && !battle.steps && !battle.skip))) await sleep(50);
  battle.waitingForStep = false;
  if (battle.paused && battle.steps > 0) battle.steps--;
  return battleCurrent(battle);
}
function battleCurrent(battle) {
  return Boolean(battle && BAT === battle && !battle.abort && battle.epoch === Store.sessionEpoch && Store.ready());
}
function battleUnit(battle, uid) {
  return battle.units?.get(uid) || [...battle.allies, ...battle.waves[battle.waveIdx]].find(u => u.uid === uid);
}
function applyBattleSnapshot(battle, unit, snapshot, event, animate) {
  const pool = window.FrostStatusVfx;
  const before = animate && pool ? pool.extractActive(unit, battle.round) : [];
  const shield = unit.shield || 0, nullify = unit.skillNullify || 0;
  const source = battleUnit(battle, event.src) || unit;
  // Apply hit results immediately, but move or replace fighters only after the action.
  const { slot, girlId } = unit;
  Object.assign(unit, snapshot, battleStatusFields(snapshot), { slot, girlId });
  if (!unit.alive || !(unit.shield > 0 || unit.skillNullify > 0)) {
    if (animate && unit.alive && (shield > 0 || nullify > 0)) {
      pool?.triggerShieldBreak(battle, unit, event.kind === "round" ? "expired" : "broken");
    }
    unit._shieldMeta = null;
  } else if (unit.shield > shield || (unit.skillNullify > 0 && !nullify)) {
    unit._shieldMeta = { sourceGirlId: source.girlId, elem: source.elem, color: source.girl?.fxColor || source.fxColor || ELEM[source.elem]?.color, label: event.skill_name };
  }
  if (animate && pool && unit.alive) {
    for (const key of pool.extractActive(unit, battle.round)) {
      if (key === "shield" || key === "mark" || before.includes(key)) continue;
      const def = pool.get(key);
      floatText(unit, def.label, def.floatClass);
      pool.triggerPulse(battle, unit, key);
    }
  }
}
function mergeBattleEvent(battle, event, animate = false) {
  battle.round = battle.rounds = event.round;
  if (event.skill_key === 'bell-unwind' && battle.turnOrder?.includes(event.src) && !battle.actedUids?.includes(event.src)) {
    battle.turnOrder = [event.src, ...battle.turnOrder.filter(uid => uid !== event.src)];
  }
  // Validate the complete server position update before moving any DOM nodes.
  const next = new Map((event.units || []).map(snapshot => [snapshot.uid,snapshot]));
  for (const team of [battle.allies,battle.waves[battle.waveIdx]]) {
    const positions = team.map(unit => next.get(unit.uid)?.position ?? unit.slot);
    if (positions.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= 6) || new Set(positions).size !== positions.length) throw new Error("Invalid server formation snapshot");
  }
  let moved = false;
  for (const snapshot of event.units || []) {
    const unit = battleUnit(battle, snapshot.uid);
    if (unit) {
      const slot = snapshot.position ?? unit.slot, girlId = snapshot.identity?.girlId ?? snapshot.girlId ?? unit.girlId;
      const replaced = girlId !== unit.girlId;
      moved ||= slot !== unit.slot || replaced;
      applyBattleSnapshot(battle, unit, snapshot, event, animate);
      Object.assign(unit, snapshot.identity, { slot, girlId });
      if (unit.bellPhase === 2 && unit.bellEntry?.phase) setBellAppearance(unit, unit.bellEntry.phase);
      if (replaced) {
        unit.girl = GIRLS_BY_ID.get(girlId);
        unit.starCrown = false;
      }
      updateUnit(unit);
    }
  }
  if (moved) renderBattle();
  battle.dreamEffects?.draw();
  battle.specialistEffects?.draw();
  renderBattleTimeline(battle);
}
function battleHitHandler(battle, src, event, color) {
  const snapshots = new Map((event.units || []).map(u => [u.uid, u]));
  const lastHit = new Map((event.targets || []).map((hit, index) => [hit.uid, index]));
  return (hit, index, finalPart = true) => {
    if (!battleCurrent(battle) || battle.skip) return;
    const unit = battleUnit(battle, hit.uid), snapshot = snapshots.get(hit.uid);
    if (!unit) return;
    if (snapshot) {
      if (finalPart && lastHit.get(hit.uid) === index) {
        applyBattleSnapshot(battle, unit, snapshot, event, true);
      } else {
        // Intermediate frames show only the deltas already present in this report.
        const hp = Math.max(0, unit.hp - (hit.damage || 0)) + (hit.heal || 0);
        const drain = (hit.absorbed || 0) + (hit.shield_removed || 0);
        const shield = Math.max(0, (unit.shield || 0) - drain) + (hit.shield || 0);
        applyBattleSnapshot(battle, unit, { ...unit, hp: hit.hp_set ?? Math.min(unit.maxHp, hp), shield }, event, true);
      }
      updateUnit(unit);
    }
    battleImpactFeedback(src, unit, hit, event, color);
  };
}
function battleImpactFeedback(src, dst, target, event, color) {
  const pos = unitPoint(dst);
  const pool = window.FrostStatusVfx;
  const ailment = event.kind === "ailment" && pool?.classifyAilment(event);
  const button = BAT.nodes?.get(dst.uid)?.button;
  function pulse(name) {
    if (!button) return;
    button.classList.remove(name);
    void button.offsetWidth;
    button.classList.add(name);
    setTimeout(() => button.classList.remove(name), 640);
  }
  if (target.absorbed > 0 || target.shield_removed > 0) pulse("shield-hit");
  if (target.blocked) floatText(dst, "抵挡", "shield");
  if (target.rescued) {
    floatText(dst, "衣角接坠", "heal");
  }
  let elemBadge = "";
  if (target.elemental) {
    elemBadge = target.elemental === "advantage" ? "克制" : "受克";
  }
  if (target.damage > 0 || target.absorbed > 0) {
    if (ailment) {
      pulse("dot-tick-" + ailment.key);
      pool.triggerPulse(BAT, dst, ailment.key);
    } else hitAnim(dst, Boolean(target.crit));
    if (target.damage > 0) {
      const badge = target.crit
        ? elemBadge
          ? `暴击·${elemBadge}`
          : "暴击"
        : elemBadge;
      floatText(
        dst,
        "-" + target.damage.toLocaleString(),
        ailment?.floatClass || (target.crit ? "crit dmg" : "dmg"),
        ailment?.label || badge,
      );
      pushCombo(target.damage);
    }
    if (target.absorbed > 0)
      floatText(dst, "护盾吸收 " + target.absorbed, "shield");
    if (pos && event.skill && !BAT?.vfx)
      spawnFx(pos.x, pos.y, "fx-burst", color);
  }
  if (target.defBreakT > 0) floatText(dst, "破甲", "debuff");
  if (target.slowT > 0) floatText(dst, "减速", "debuff");
  if (target.dotT > 0) floatText(dst, "侵蚀", "debuff");
  if (target.atkUp > 0) floatText(dst, "攻击提升", "buff");

  if (target.heal > 0) {
    pulse("healed");
    pool?.triggerPulse(BAT, dst, "heal");
    floatText(dst, "+" + target.heal.toLocaleString(), "heal");
    if (pos && !BAT?.vfx) spawnFx(pos.x, pos.y, "fx-heal");
  }
  if (target.shield_removed > 0)
    floatText(dst, "削盾−" + target.shield_removed, "dmg");
  if (target.shield > 0) {
    shieldAnim(dst);
    pool?.triggerPulse(BAT, dst, "shield");
    floatText(dst, "护盾 +" + target.shield, "shield");
    if (pos && !BAT?.vfx) spawnFx(pos.x, pos.y, "fx-ring", "#6ea0ff");
  }
  if (target.self_heal > 0) {
    floatText(src, "+" + target.self_heal, "heal");
  }
  if (target.reflected > 0) {
    floatText(src, "反伤-" + target.reflected, "dmg");
  }
  if (target.rage_delta < 0) {
    floatText(dst, "怒气" + target.rage_delta, "dmg");
  }
  if (target.rage_delta > 0) {
    floatText(dst, "怒气+" + target.rage_delta, "heal");
  }
}

async function playServerBattle(battle) {
  // 刷新页面后跳过已播放的时间段；这里只重放服务器快照，不计算战斗。
  const elapsed = battle.elapsed;
  let timeline = 0;
  const maxima = new Map(battle.allies.map(u => [u.uid, u.maxHp]));
  const waveMaxima = battle.waves.map(w => new Map(w.map(u => [u.uid, u.maxHp])));
  const events = battle.report.events.map(e => ({
    ...e, ...e.fxContext,
    units: (e.units || []).map(u => ({ ...u, maxHp: u.identity?.maxHp ?? u.maxHp ?? maxima.get(u.uid) ?? waveMaxima[e.wave ?? 0]?.get(u.uid) })),
    targets: (e.targets || []).map(h => ({ ...h, shieldRemoved: h.shield_removed || 0 })),
  }));
  for (const [index, raw] of events.entries()) {
    const event = window.Resonance26FX?.presentation(events, index) || raw;
    if (!battleCurrent(battle)) return;
    if (battle.menuPaused && !await waitBattleMenu(battle)) return;
    const duration = Math.max(0, event.duration_ms || 0);
    let skipped = battle.skip || timeline + duration <= elapsed;
    timeline += duration;
    if (!skipped && event.kind !== "round") {
      if (!await waitBattleTurn(battle)) return;
      skipped = Boolean(battle.skip);
    }
    battle.eventIndex = index;
    const crown = isStarCrownEvent(event) && battleUnit(battle, event.src);
    if (crown) {
      const label = `${crown.name} · ${event.skill_name}`;
      if (!skipped) skillBanner(label, true);
    }
    if (event.kind === "notice") {
      mergeBattleEvent(battle, event);
      continue;
    }
    if (event.kind === "round") {
      battle.turnOrder = event.order || [];
      battle.actedUids = [];
      battle.actor = null;
      mergeBattleEvent(battle, event, !skipped);
      continue;
    }
    if (event.kind === "wave") {
      clearStarCrownBanner();
      battle.waveIdx = event.wave;
      battle.turnOrder = []; battle.actedUids = []; battle.actor = null;
      renderBattle();
      mergeBattleEvent(battle, event);
      if (!skipped) {
        flashScene();
        const boss = battle.waves[event.wave].find(u => u.bossRole === "main") || battle.waves[event.wave].find(u => u.boss);
        window.BattleSFX?.play(boss ? "boss" : "wave");
        waveTitle(boss ? "强敌来袭" : `第 ${event.wave + 1} 波 · 启战`, boss?.name || battle.stage.name);
        if (boss) sceneShake();
        await battleDelay(battle, duration);
      }
      continue;
    }
    if (skipped) {
      mergeBattleEvent(battle, event);
      continue;
    }
    const started = battlePlaybackTime(battle);
    battle.round = event.round;
    const src = battleUnit(battle, event.src);
    battle.actor = event.src;
    if (!battle.turnOrder.length || battle.report.version !== 2) {
      battle.turnOrder = [...new Set(battle.report.events.slice(index).filter(e => e.wave === event.wave && e.round === event.round && e.kind === "action").map(e => e.src))];
    }
    renderBattleTimeline(battle);
    renderCombatDeck(battle, src, event);
    resetCombo();
    let motion = null;
    try {
      if (src) {
        document.getElementById("u-" + src.uid)?.classList.add("acting");
        const color = src.girl?.fxColor || src.fxColor || (src.side === "ally" ? "#ffd76e" : "#ff8a8a");
        const fracture = event.kind === 'aura' && event.skill_key === 'bell-unwind' &&
          window.BattleMotion && window.FrostBellFX?.plan(src, event) && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (!fracture && event.skill_key === 'bell-unwind' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          const scene = document.getElementById('battle-scene').getBoundingClientRect();
          const actor = document.getElementById('u-' + src.uid)?.getBoundingClientRect();
          if (actor && scene.width) {
            const x = actor.left + actor.width / 2 - scene.left, y = actor.top + actor.height / 2 - scene.top;
            battle.vfx?.spawnScreenShatter?.(x, y, color, .65);
            battle.vfx?.spawnAuraPulse?.(x, y, src.bellEntry?.phase?.fxColor, '#ffcb75', 3, .95);
            window.BattleSFX?.play('boss');
          }
        }
        if (event.skipped || event.waited) {
          const reasons = { frozen: "冰冻", stunned: "眩晕", sleep: "沉睡", backlash: "反噬", "no-target": "无目标" };
          const label = event.waited ? "等待" : (reasons[event.reason] || "无法行动");
          floatText(src, label, "debuff");
        } else if (crown) {
          if (event.skill && !event.passive && !["action", "summon"].includes(event.kind)) castAnim(src);
        } else if (!fracture && !event.passive && !event.synergy && event.kind !== "ailment" && event.skill) {
          if (!["action", "summon"].includes(event.kind)) { castAnim(src); skillBanner(event.skill_name); await battleDelay(battle, 300); }
        }
        if (window.BattleMotion && !event.skipped && !event.waited && (fracture || ["action", "summon"].includes(event.kind) || (event.kind === "status" && event.passive))) {
          const units = (event.units || []).map(u => ({ ...u, slot: u.position ?? u.slot, formation: u.combatState?.formation }));
          const skillKey = event.skill_key === "ultimate" ? src.girl?.skills?.ultimate?.atlasSkillId || event.skill_key : event.skill_key;
          motion = await window.BattleMotion.beginBattleAction(battle, src, { ...event, units, skill_key: skillKey });
        }
        if (!battleCurrent(battle)) return;
        const feedback = battleHitHandler(battle, src, event, color);
        if (motion?.segments) {
          await motion.segments(feedback);
        } else {
          for (const [targetIndex, target] of (event.targets || []).entries()) {
            if (!await waitBattleMenu(battle)) return;
            if (motion) await motion.impact(target, targetIndex, () => feedback(target, targetIndex));
            else feedback(target, targetIndex);
          }
        }
      }
      if (!await waitBattleMenu(battle)) return;
      if (motion) await motion.finish();
      if (!battleCurrent(battle)) return;
      mergeBattleEvent(battle, event, !battle.skip);
      if (battleCurrent(battle) && !battle.skip) renderCombatDeck(battle, src, event);
    } finally {
      motion?.cancel();
      if (src) document.getElementById("u-" + src.uid)?.classList.remove("acting");
    }
    if (!battleCurrent(battle)) return;
    if (event.kind === "action") battle.actedUids = [...new Set([...(battle.actedUids || []), event.src])];
    battle.actor = null;
    renderBattleTimeline(battle);
    await battleDelay(battle, Math.max(0, duration - (battlePlaybackTime(battle) - started)));
  }
  if (!battleCurrent(battle)) return;
  battle.playbackComplete = true;
  battle.actor = null;
  renderCombatDeck(battle);
  renderBattleTimeline(battle);
  renderPlaybackControls(battle);
  // Arena reports are already settled; only live dungeon runs have a server deadline.
  while (!battle.confirmedResult && !battle.arena && !battle.guildBattle && !battle.activityBattle && battleCurrent(battle) && performance.now() < battle.readyDeadline) {
    const remaining = battle.readyDeadline - performance.now();
    renderBattleControls(battle, "战斗已结束，" + Math.ceil(remaining / 1000) + "秒后自动结算");
    await sleep(Math.min(1000, remaining));
  }
  if (await waitBattleMenu(battle)) await battleEnd(battle);
}

/* ---------- 数据库结算 ---------- */
function showBattleRecovery(battle, message) {
  if (!battleCurrent(battle)) return;
  showModal(`<h3>结算尚未确认</h3>
    <p style="color:var(--sub);text-align:center">${esc(message)}<br>产出以数据库为准，重试不会重复发奖。</p>
    <div class="modal-btns">
      <button class="gbtn gbtn-sm gbtn-primary" onclick="closeModal(true);battleEnd(BAT)"><span>重试结算</span></button>
      <button class="gbtn gbtn-sm" onclick="closeModal(true);recoverBattle()"><span>重新同步</span></button>
      <button class="gbtn gbtn-sm" onclick="closeModal(true);exitBattle()"><span>放弃本局</span></button>
    </div>`);
}
function battleDropLedger(drops) {
  if (typeof itemDropLine === "function") return drops.map(itemDropLine).join("") || "<li>无掉落</li>";
  const items = Object.entries(Store.profile?.items?.items || {});
  return drops.map(line => {
    const match = typeof line === "string" && /^(.+?)\s+[x×]\s*(\d+)$/.exec(line);
    const entry = match && items.find(([, item]) => item.name === match[1]);
    if (!entry || typeof atelierIcon !== "function") return `<li>${esc(line)}</li>`;
    return `<li class="battle-item-drop">${atelierIcon(entry[0])}<b>${esc(entry[1].name)}</b><strong>×${match[2]}</strong></li>`;
  }).join("") || "<li>无掉落</li>";
}

async function battleEnd(battle) {
  if (!battleCurrent(battle) || battle.settling || battle.settled) return;
  if (battle.arena) { finishArenaReplay(battle); return; }
  if (battle.activityBattle) { finishActivityReplay(battle); return; }
  if (battle.guildBattle) { finishGuildReplay(battle); return; }
  battle.settling = true;
  renderBattleControls(battle, "正在结算…");
  let result = battle.confirmedResult;
  if (!result) {
    try { result = await Store.finishRun(battle.runId); }
    catch { result = null; }
  }
  battle.settling = false;
  if (!battleCurrent(battle)) return;
  if (!result) {
    renderBattleControls(battle, "结算未确认，请重试或重新同步");
    showBattleRecovery(battle, Store.lastError || "网络异常");
    return;
  }
  battle.settled = true;
  battleRunning = false;
  renderBattleControls(battle, "已结算");
  if (!battle.confirmedResult) Store.refresh().then(d => { if (d && battleCurrent(battle)) renderTopbar(); });
  battle.confirmedResult = result;
  window.BattleSFX?.play(result.win ? "victory" : "defeat");
  waveTitle(result.win ? "大获全胜" : "败阵撤离", battle.stage.name);
  if (result.win) {
    flashScene();
    battle.allies.forEach(u => {
      if (!u.alive) return;
      document.getElementById("u-" + u.uid)?.classList.add("victory");
      const p = unitPoint(u);
      if (p) spawnFx(p.x, p.y, "fx-ring", "#ffcf6e");
    });
  }
  window.UnlockGuide?.settled?.(battle.stage.id);
  renderTopbar();
  openBattleResult();
}

// Keep the per-wave combat log intact. A slot can belong to different enemies.
function battleStatsMarkup(report, expanded = false, sides = ["我方"], prefix = "") {
  const stats = report?.stats, cards = stats?.cards;
  if (!Array.isArray(cards) || !sides.every((_, i) => Array.isArray(cards[i]))) return "";
  const pvp = sides.length === 2;
  const metrics = [["damage","伤害"],["taken","扛伤"],["healing","治疗"],["shielding","护盾"],["absorbed","吸收"]];
  const value = n => Number.isSafeInteger(n) && n > 0 ? n : 0;
  const format = n => value(n).toLocaleString("zh-CN");
  const teams = cards.slice(0, sides.length).map(rows => {
    const totals = new Map();
    for (const row of rows) {
      const id = row.girl_id ? 'card:' + row.girl_id : row.name ? 'name:' + row.name : row;
      if (!totals.has(id)) totals.set(id, {girl_id:row.girl_id, name:row.name});
      const total = totals.get(id);
      for (const [key] of metrics) total[key] = (total[key] || 0) + value(row[key]);
    }
    return [...totals.values()];
  });
  const all = teams.flat();
  const peaks = metrics.map(([key]) => Math.max(1, ...all.map(row => value(row[key]))));
  const card = row => {
    const portrait = typeof GIRLS_BY_ID !== "undefined" && GIRLS_BY_ID.get(row.girl_id)?.img;
    const label = row.name || row.girl_id || "参战单位";
    return `<li><header>${portrait ? `<img loading="lazy" alt="" src="${esc(portrait)}">` : ""}<strong>${esc(label)}</strong></header>
      ${metrics.map(([key,title],i) => {
        const n = value(row[key]), pct = 100 * n / peaks[i];
        return `<div class="bt-line bt-${key}"><span>${title}</span><i aria-hidden="true"><b style="width:${pct}%"></b></i><output>${format(n)}</output></div>`;
      }).join("")}</li>`;
  };
  const summary = `<details class="battle-totals" open>
    <summary>${esc(prefix)}${pvp ? "双方" : "我方"}战斗统计</summary>
    <p>同一角色按整场累计。伤害含打掉的护盾，扛伤只计生命损失。护盾为施加量，吸收为抵挡量。同项按${pvp ? "双方" : "我方"}最高值对比。</p>
    <div class="bt-teams">${teams.map((rows, i) => {
      const extra = value(stats.unattributed?.[i]);
      const total = rows.reduce((n,row) => n + value(row.damage), extra);
      return `<section><h4>${esc(sides[i])} <small>总伤害 ${format(total)}</small></h4><ol>${rows.map(card).join("")}</ol>
        ${extra ? `<p>未归属伤害 ${format(extra)}</p>` : ""}</section>`;
    }).join("")}</div></details>`;
  if (expanded) return summary;
  return `<div class="battle-stats-switch">
    <button type="button" aria-expanded="false" onclick="toggleBattleStats(this)">${esc(prefix)}伤害统计</button>
    <template>${summary}</template></div>`;
}

// Keep the existing settlement controls and their handlers alive while the
// player compares the two teams. Only materialize the chart on first use.
function toggleBattleStats(button) {
  const panel = button.parentElement, result = panel.parentElement;
  const open = button.getAttribute("aria-expanded") !== "true";
  if (open && !panel.querySelector(".battle-totals")) {
    panel.append(panel.querySelector("template").content.cloneNode(true));
  }
  if (open) button.dataset.label = button.textContent;
  button.textContent = open ? "返回结算" : button.dataset.label;
  button.setAttribute("aria-expanded", String(open));
  panel.classList.toggle("show-stats", open);
  result.classList.toggle("viewing-stats", open);
  result.scrollTop = 0;
  button.focus({preventScroll:true});
}

function showBattleStats(receipt, arena = false) {
  const report = receipt?.report;
  if (!report?.stats) return toast("本场暂无统计");
  const sides = receipt.ladder ? ["进攻方","防守方"] : ["guildwar","bounty"].includes(receipt.mode) ? ["左方","右方"]
    : arena || receipt.mode === "arena" ? ["我方","敌方"] : undefined;
  showModal(`<h3>${esc(receipt.name || "战斗结算")}</h3>
    <p>${esc(receipt.result_label || "")} · ${Number(report.rounds) || 0} 回合</p>
    ${battleStatsMarkup(report, true, sides)}
    <div class="modal-btns"><button type="button" onclick="closeModal()">返回</button></div>`);
}

function showBattleScroll(battle, {title, win, draw, seal, stars, details = '', drops, actions = '', sides}) {
  const party = battle.allies.map(u => `<div class="res-ally ${u.alive ? '' : 'fallen'}"><img src="${esc(unitAsset(u.girl?.img || u.img))}" alt=""><span>${esc(u.name)}</span><i aria-label="生命 ${u.hp}/${u.maxHp}"><b style="width:${Math.max(0, Math.min(100, u.hp / u.maxHp * 100))}%"></b></i></div>`).join('');
  const result = battle.confirmedResult;
  const alive = result?.alive_n ?? battle.allies.filter(u => u.alive).length;
  const total = result?.total_n ?? battle.allies.length;
  const rounds = result?.rounds ?? battle.report.rounds ?? battle.rounds;
  const rating = Number.isInteger(stars) ? `<div class="res-stars ${win ? '' : 'is-lose'}" role="img" aria-label="${stars} 星">${[1,2,3].map(i => `<span class="${i <= stars ? 'on' : 'off'}" aria-hidden="true" style="--si:${i-1}">${i <= stars ? '★' : '☆'}</span>`).join('')}</div>` : '';
  showModal(`<section class="battle-result-scroll"><div class="result-seal ${win ? 'is-win' : 'is-lose'}" aria-hidden="true">${esc(seal || (draw ? '平' : win ? '胜' : '败'))}</div>
    <p class="result-kicker">${esc(battle.stage.name)} · 战斗结算</p><h2 class="${win ? 'is-win' : 'is-lose'}">${esc(title)}</h2>${rating}
    <div class="res-cond"><span>存活 ${alive}/${total}</span><span>${rounds} 回合</span><span>波次 ${battle.waveIdx + 1}/${battle.waves.length}</span></div>
    <div class="res-party">${party}</div>${battleStatsMarkup(battle.report, false, sides)}<div class="res-details">${details}</div>${drops ? `<ul class="drop-list">${battleDropLedger(drops)}</ul>` : ''}
    <div class="modal-btns"><button type="button" onclick="closeModal()">查看战场</button>${battle.report.events?.length ? '<button type="button" onclick="replaySettledBattle()">战斗回放</button>' : ''}${actions}</div></section>`);
}

function openBattleResult() {
  const battle = BAT;
  if (!battleCurrent(battle) || !battle.settled) return;
  if (battle.arena) return showArenaResult(battle.arena);
  if (battle.guildBattle) return finishGuildReplay(battle);
  if (battle.activityBattle) return finishActivityReplay(battle);
  const result = battle.confirmedResult, st = battle.stage;
  if (!result) return;
  const destination = window.UnlockGuide?.battleReturn?.(st.id);
  const back = destination === 'page-home' ? '返回主页领新手礼包' : destination ? '返回副本学扫荡'
    : st.progression ? '返回成长' : GACHA_RUN_MODES[st.id] ? '返回玩法' : '返回副本';
  const target = st.starRound ? `<p>${result.fast ? '达成' : '目标'} · ${st.starRound} 回合内通关${result.is_best ? ' · 刷新最佳' : ''}</p>` : '';
  showBattleScroll(battle, {title:result.win ? '战斗胜利' : '战斗失败', win:result.win, stars:result.stars ?? (result.win ? undefined : 0), drops:result.drops,
    details:target + (typeof voyageResultSummary === 'function' ? voyageResultSummary(st.id, result) : ''),
    actions:`<button type="button" ${destination ? 'class="primary"' : ''} onclick="exitBattle()">${back}</button>${destination || st.retired || globalThis.HarborAccess?.stageOpen?.(st.id) === false || (GACHA_RUN_MODES[st.id] && !st.progression) ? '' : '<button type="button" class="primary" onclick="closeModal();retryBattle(BAT.stage.id)">再次挑战</button>'}`});
}

function replaySettledBattle() {
  const battle = BAT;
  if (!battleCurrent(battle) || !battle.settled || battleRunning || !battle.report.events?.length) return;
  if (!battle.confirmedResult && !battle.arena && !battle.activityBattle && !battle.guildBattle) return;
  closeModal(true);
  return resumeBattle({...battle.run, ready_at:Store.serverNow()+battle.report.duration_ms}, false, battle.confirmedResult);
}

async function retryBattle(id) {
  if (!requireGame()) return;
  const point = Store.profile?.voyage?.stages?.[id], legacy = STAGES.find(stage => stage.id === id);
  if ((point || legacy) && stageSkipPreference.epoch === Store.sessionEpoch && !stageSkipPreference.skip) {
    const epoch = Store.sessionEpoch;
    if (!await exitBattle() || epoch !== Store.sessionEpoch || !Store.ready()) return;
    if (point) openVoyage(VOYAGE_MODES[point.kind] ? 'story' : 'resources', id);
    else {
      stageView.ch = CHAPTERS.findIndex(chapter => chapter.stages.includes(id));
      pickStage(id);
    }
    const launch = document.querySelector(point ? '#modal-mask:not(.hidden) [data-voy-detail] .stage-launch' : '#stage-detail .stage-launch');
    if (launch && !launch.querySelector('[data-stage-skip]').checked) launch.querySelector('[data-voy-start], #stage-start')?.click();
    return;
  }
  startBattle(id);
}
function battleDestination(stage) {
  if (stage.progression) return "page-growth";
  return GACHA_RUN_MODES[stage.id] ? "page-modes" : "page-stage";
}
async function recoverBattle() {
  const battle = BAT;
  if (!battleCurrent(battle) || battle.settling) return;
  if (battle.arena) { finishArenaReplay(battle); return; }
  if (battle.activityBattle) { finishActivityReplay(battle); return; }
  if (battle.guildBattle) { finishGuildReplay(battle); return; }
  const profile = await Store.refresh();
  if (!profile || !battleCurrent(battle) || battle.settling || battle.settled) return;
  battle.abort = true;
  BAT = null;
  battleRunning = false;
  nav(battleDestination(battle.stage));
  if (Store.activeRun) resumeBattle(Store.activeRun);
  else toast("已同步，本局已结算或过期");
}
function battleControl() {
  if (!battleCurrent(BAT)) return;
  // Apply all remaining server snapshots before rendering a replay's result.
  if (!BAT.settled && (BAT.activityBattle || BAT.guildBattle || BAT.arena || BAT.confirmedResult)) {
    return skipBattlePlayback();
  }
  if (BAT.activityBattle) return leaveActivityReplay();
  if (BAT.guildBattle) return leaveGuildReplay();
  if (BAT.arena) return leaveArenaReplay();
  if ((BAT.playbackComplete || BAT.playbackFailed) && !BAT.settled) return recoverBattle();
  return exitBattle();
}
/* 撤退也要由服务器确认，网络失败可用同一run_id安全重试。 */
async function exitBattle() {
  const battle = BAT;
  if (!battleCurrent(battle) || battle.settling) return;
  if (battle.arena) { dismissBattleMenu(battle, false); window.BattleMotion?.cancelBattleMotion(battle); leaveArenaReplay(); return true; }
  if (battle.activityBattle) { dismissBattleMenu(battle, false); window.BattleMotion?.cancelBattleMotion(battle); leaveActivityReplay(); return true; }
  if (battle.guildBattle) { dismissBattleMenu(battle, false); window.BattleMotion?.cancelBattleMotion(battle); leaveGuildReplay(); return true; }
  if (battle.settled || battle.confirmedResult) {
    dismissBattleMenu(battle, false);
    battle.abort = true;
    BAT = null;
    battleRunning = false;
    closeModal(true);
    nav(window.UnlockGuide?.battleReturn?.(battle.stage.id) || battleDestination(battle.stage));
    return true;
  }
  battle.settling = true;
  renderPlaybackControls(battle);
  let result;
  try { result = await Store.finishRun(battle.runId, true); }
  catch (_) { result = null; }
  finally { battle.settling = false; }
  if (!battleCurrent(battle)) return;
  if (!result) {
    if (battle.menuPaused) battle.menuError = "暂时无法退出，请检查网络后重试。";
    else toast("撤退未确认，请重试：" + (Store.lastError || "网络异常"));
    renderPlaybackControls(battle);
    if (battle.playbackComplete && !battle.menuPaused) await battleEnd(battle);
    return false;
  }
  dismissBattleMenu(battle, false);
  window.BattleMotion?.cancelBattleMotion(battle);
  battle.abort = true;
  battleRunning = false;
  BAT = null;
  nav(battleDestination(battle.stage));
  toast(battle.stage.progression && !battle.stage.cost ? "已撤退，未发奖励，也未消耗训练资格" : "已撤退，体力不返还");
  return true;
}

function finishArenaReplay(battle) {
  if (!battleCurrent(battle)) return;
  battle.settled = true;
  battleRunning = false;
  renderBattleControls(battle, "挑战已结算");
  showArenaResult(battle.arena);
}
