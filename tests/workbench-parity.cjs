'use strict';
// Optional offline integration check. Run from the repository root in the
// capped test container with a trusted, read-only workbench mount:
// node tests/workbench-parity.cjs /path/to/workbench
// Both inputs execute JavaScript. The VM contexts only isolate global names.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const src = process.argv[2];
assert.ok(src && path.isAbsolute(src), 'Pass an absolute path to a trusted local workbench');
const read = file => fs.readFileSync(file, 'utf8');
const from = file => read(path.join(src, file));
const clone = value => JSON.parse(JSON.stringify(value));

function host() {
  const h = {URLSearchParams, console, performance, location:{search:''}, setTimeout, clearTimeout, addEventListener(){}};
  h.window = h;
  return vm.createContext(h);
}
function load(h, file, code) {
  // Include non-default variants without adding a debug API to the game.
  const marker = 'root.FrostSequenceEffects=Object.freeze({get,draw,register});';
  const expose = 'root.testEntries=entries;root.testDefaults=defaults;';
  vm.runInContext(code.replace(marker, marker + expose), h, {filename:file});
}
function check(name, x, y) {
  // Keep assertion output bounded even for multi-megabyte traces.
  const a = JSON.stringify(x ?? null), b = JSON.stringify(y ?? null);
  if (a === b) return;
  let i = 0;
  while (a[i] === b[i] && i < a.length) i++;
  const excerpt = text => text.slice(Math.max(0,i-32),i+70);
  assert.fail(name + ' differs at ' + i + ' ' + excerpt(a) + ' / ' + excerpt(b));
}
const ref = host(), game = host(), ui = host();
for (let i=13; i<=22; i++) {
  ref['FrostBatch'+i+'Audio'] = {calls:new Proxy({}, {get:()=>({})})};
}
const files = Array.from(from('index.html').matchAll(/<script [^>]*src="([^"?]+)/g), m => m[1]);
function ordered(first, last) {
  const start = files.indexOf(first), end = files.indexOf(last);
  assert.ok(start >= 0 && end >= start, 'Missing workbench scripts ' + first + ' through ' + last);
  return files.slice(start, end+1);
}
for (const file of [
  ...ordered('content/cards/catalog.js','battle/engine.js'),
  'battle/monsters/rules.js','battle/monsters/combat.js','battle/tower/mixed.js',
  ...ordered('fx/skills.js','battle/action-tracks.js'),
  ...ordered('fx/monster-night.js','fx/monster-tide-paint.js')
]) {
  if (!file.includes('audio') && file !== 'fx/art-spec.js') load(ref, file, from(file));
}
for (const [n, script] of JSON.parse(read('backend/model/catalogs/gacha_battle_runtime.json')).scripts.entries()) {
  load(game, 'runtime-'+n, script);
}
for (const file of JSON.parse(read('frontend/manifest.json')).scripts) {
  if (file.endsWith('/data.js') || file.endsWith('/monster-sequences.js') ||
      (file.includes('features/battle/') && !file.endsWith('/battle.js') && !file.includes('world-boss'))) {
    load(ui, file, read(file));
  }
}
assert.ok(ref.FrostEditions.mixed);
const ids = Array.from(ref.FrostRoster.cards, c => c.id);
assert.equal(new Set(ids).size, 271);
for (const h of [game,ui]) check('card IDs', ids.slice().sort(), Array.from(h.FrostRoster.cards,c=>c.id).sort());
for (const id of ids) {
  const x = ref.FrostRoster.getCard(id), y = game.FrostRoster.getCard(id);
  for (const k of ['role','rarity','img','battleImg','skills','base','atkType','name','elem','combatProfile','star',
    'level','legion27','sentry26','resonance26','statProfile','battleEdition',...Object.keys(x).filter(k=>/^job/.test(k))]) {
    check(id+'.'+k, x[k], y[k]);
  }
  check(id+' owner', ref.FrostEditions.number(id), ui.FrostEditions.number(id));
  check(id+' art', ref.FrostEditions.art(id), ui.FrostEditions.art(id));
}
const visual = value => JSON.parse(JSON.stringify(value, (k,v) => ['voiceFile','line'].includes(k) ? undefined : v));
for (const field of ['testEntries','testDefaults']) {
  check(field, Array.from(ref[field].keys()).sort(), Array.from(ui[field].keys()).sort());
  for (const [key,seq] of ref[field]) {
    const other = ui[field].get(key);
    check(field+' '+key, visual(ref.FrostActionTracks.select(seq) || seq), visual(ui.FrostActionTracks.select(other) || other));
  }
}
check('monster designs', ref.FrostMonsterTide.designs, ui.FrostMonsterTide.designs);
check('monster sheets', ref.FrostMonsterSequences, ui.FrostMonsterSequences);
const monsterSkills = new Set();
for (const m of ref.FrostMonsterCatalog.cards) {
  const local = game.FrostMonsterCatalog.cards.find(c=>c.id===m.id);
  for (const k of ['stats','formType','name','battleImg']) check(m.id+'.'+k, m[k], local[k]);
  for (const s of m.skills.filter(s=>['主动','普攻'].includes(s.type))) {
    monsterSkills.add(s.id);
    assert.ok(ui.FrostMonsterTide.designs[s.id] && ui.FrostMonsterSequences[m.id].tracks[s.id], s.id);
  }
}
assert.equal(monsterSkills.size, 137);
console.log('Cards', ids.length, 'visuals', ref.testEntries.size, 'defaults', ref.testDefaults.size);

const statusFields = ['slow','slowT','stunT','silenceT','taunt','defBreak','defBreakT','atkUp','atkUpT',
  'defUp','defUpT','dot','dotT','reflectT','reflectPct'];
const unit = u => [u.uid,Math.round(u.hp),Math.round(u.rage),Math.round(u.shield),u.alive,
  ...statusFields.map(k=>Math.round(u[k]||0))];
const hits = list => (list||[]).map(h => [
  h.uid,h.damage||0,h.heal||0,h.shield||0,h.absorbed||0,!!h.crit,!!h.blocked,!!h.rescued,
  Math.round(h.rageDelta||h.rage_delta||0),Math.round(h.hpSet||h.healthSet||h.hp_set||0),
  Math.round(h.shieldRemoved||h.shield_removed||0),hits(h.parts)
]);
const actionKey = e => e.skill_key || (e.skill ? 'skill' : 'normal');
const summary = r => [r.win,r.rounds,!!r.timed_out];
function trace(r) {
  return r.events.filter(e => ['action','status','summon','ailment','monster-cast'].includes(e.kind))
    .map(e => [e.kind,e.src,e.monster ? e.detail?.skill||'' : actionKey(e),e.skill_name,e.variant||'',
      !!e.passive,!!e.skipped,hits(e.targets),(e.units||[]).map(unit).sort()]);
}
function compare(label, expected, actual) {
  check(label+' result', summary(expected), summary(actual));
  check(label+' actions', trace(expected), trace(actual));
}

// Project stats before opening passives. The host supplies no workbench
// shield or innate resistance and only sends the numeric legacy skills.
function row(u) {
  const c = game.FrostRoster.getCard(u.girlId);
  const fields = ['uid','girlId','slot','side','name','img','elem','atkType','level','maxHp','hp','atk','spAtk',
    'def','spDef','spd','cr','cd','ehr','res','alive'];
  const unit = Object.fromEntries(fields.map(k=>[k,u[k]]));
  const result = {unit:{...unit,rage:0,shield:0},star:c?.star||1,healBoost:1,equipment:{},matBonus:c?.matBonus||0};
  if (!c) result.unit.monsterId = u.girlId;
  else {
    result.skills = {};
    for (const key of ['normal','skill','ultimate']) {
      const {desc,...skill} = c.skills[key] || {};
      result.skills[key] = clone(skill);
    }
  }
  return result;
}
const hpRoster = (factor, id) => ({
  ...ref.FrostRoster,
  getCard(key) {
    const c = ref.FrostRoster.getCard(key);
    if (id && key !== id) return c;
    return {...c,base:{...c.base,hp:id ? 9000 : c.base.hp * factor}};
  }
});
function versus(input, options = {}) {
  const rows = new Map();
  const encounter = {
    roster: options.roster || ref.FrostRoster,
    prepare(units) {
      options.prepare?.(units);
      for (const u of units) rows.set(u.uid, row(u));
    },
    extend(ctx, units) {
      for (const u of units) {
        if (u.girlId === options.fullRage) u.rage = rows.get(u.uid).unit.rage = 100;
      }
    }
  };
  const expected = ref.FrostEngine.simulateVersus({...input,encounter});
  const team = units => units.map(u=>rows.get(u.uid));
  const actual = game.FrostNativeBattle.simulate({
    allies:team(expected.allies), waves:expected.waves.map(team), pvp:true,
    seed:input.seed, roundLimit:input.roundLimit, starRound:6
  }).report;
  compare('versus seed '+input.seed, expected, actual);
  return actual;
}
const attacks = new Set(), exercised = new Set();
for (const id of ids) {
  const c = ref.FrostRoster.getCard(id);
  for (const [k,skill] of Object.entries(c.skills)) {
    if (!['normal','skill','ultimate'].includes(k) && !k.endsWith('-skill-2')) continue;
    const key = k === 'ultimate' ? skill.atlasSkillId : k;
    const label = id+'_'+key;
    attacks.add(label);
    const input = {cardId:id,skillKey:key,seed:530011+attacks.size};
    const expected = ref.FrostEngine.practice(clone(input));
    const actual = game.FrostEngine.practice(clone(input));
    compare('practice '+label, expected, actual);
    const event = actual.events.find(e=>e.kind==='action' && !e.skipped && !e.passive);
    if (event && actionKey(event) === key) exercised.add(label);
  }
}
// Three ultimates cannot fire on a fresh practice target. Set up fallen
// allies, an occupied sealed tile, and a lit fuse via ordinary combat.
for (const id of ['xs212','xs259','xs261']) {
  const slot = id === 'xs261' ? 0 : 4;
  const team = slot === 0 ? [id] : ['c06','c12',null,null,id,null];
  const report = versus({team,enemyTeam:['c05','c11'],roundLimit:6,seed:27003,statMode:'base'}, {
    roster:hpRoster(1,id), fullRage:slot ? id : null,
    prepare(units) {
      for (const u of units) {
        if (u.side==='enemy') { u.hp=u.maxHp=18000; u.spd=200; }
        else if (u.girlId===id) u.spd=150;
        else if (id==='xs212') u.hp=u.maxHp=1;
      }
    }
  });
  const key = id+'-skill-2';
  const cast = report.events.find(e=>e.kind==='action' && e.src==='a'+slot && e.skill_key===key && !e.skipped);
  assert.ok(cast?.targets.length, key);
  exercised.add(id+'_'+key);
}
assert.equal(attacks.size, 793);
assert.deepEqual([...attacks].filter(k=>!exercised.has(k)), []);
console.log('Individual card attacks', exercised.size);

// Include both short matches and long encounters with additional HP so
// repeated casts, control expiry and round-end damage can all interact.
let battles = 0;
for (const factor of [1,2,8]) {
  for (let i=0; i<ids.length; i+=6) {
    const team = offset => Array.from({length:6},(_,n)=>ids[(i+n+offset)%ids.length]);
    versus({
      team:team(0), enemyTeam:team(120), roundLimit:factor===1 ? 6 : 12,
      seed:(factor===1 ? 100003 : 102003+factor)+i, statMode:'base'
    }, {roster:hpRoster(factor)});
    battles++;
  }
}
console.log('Full squad battles', battles);

const campaign = JSON.parse(read('backend/model/catalogs/gacha_migration.json'));
const active = [...new Set(campaign.chapters.flatMap(c=>Object.values(c.nodes).flatMap(n=>n.team)))];
const settlement = b => b.events.filter(e=>e.kind!=='state' && e.kind!=='monster-settle' &&
    !(e.monster && e.kind==='action' && !e.passive && !e.targets?.length && !e.detail))
  .map(e=>[e.src||'',e.skill_name,hits(e.targets),(e.units||[]).map(unit).sort()]);
for (let i=0; i<active.length; i+=6) {
  const team = ids.slice(i,i+6), seed = 900001+i;
  const enemyTeam = Array.from({length:6},(_,n)=>active[(i+n)%active.length]);
  const rows = new Map();
  const mixed = ref.FrostTowerMixed;
  const encounter = {
    roster:mixed.roster(ref.FrostRoster),
    prepare(units) { for (const u of units) rows.set(u.uid, row(u)); },
    extend:(ctx,all,rng,H)=>mixed.extend(ctx,all,rng,H,'daylight')
  };
  const expected = ref.FrostEngine.simulateVersus({team,enemyTeam,seed,statMode:'base',roundLimit:30,encounter});
  assert.equal(expected.encounterGaps.length, 0);
  const actual = game.FrostMigrationServer.simulate({
    team, seed, environment:'daylight', starRound:20,
    nativeUnits:expected.allies.map(u=>rows.get(u.uid)), enemies:expected.waves[0].map(u=>rows.get(u.uid))
  });
  check('campaign '+i, summary(expected), summary(actual));
  check('campaign hits '+i, settlement(expected), settlement(actual));
}
console.log('Campaign species', active.length);

// Exercise every authored attack, including conditional skills that campaign
// AI rarely picks. Only the AI choice is fixed. The real cast still checks
// readiness, selects targets, consumes cooldowns and settles the entire turn.
function castMonster(h, id, key, seed) {
  const mixed = h.FrostTowerMixed;
  const encounter = {
    roster: mixed.roster(h.FrostRoster),
    prepare(units) {
      units.find(u => u.uid === 'e0').spd = 9999;
    },
    extend(ctx, units, rng, H) {
      const b = mixed.extend(ctx, units, rng, H, 'daylight');
      const actor = units.find(u => u.uid === 'e0');
      const cells = b.living().map(({x,y}) => ({x,y}));
      const ally = b.friends(actor).find(u => u !== actor);
      if (ally) ally.hp = Math.floor(ally.maxHp / 2);
      switch (key) {
        case 'm007-s2': case 'm007-s3': actor.memory.day = 2; break;
        case 'm008-s2': b.field(actor, 'waterway', 3, {cells,returnCells:cells.slice(0,2)}); break;
        case 'm010-s1': actor.hp = Math.floor(actor.maxHp * .4); actor.traits.collar = true; break;
        case 'm011-s3': b.foes(actor)[0].traits.smallInsect = true; break;
        case 'm013-s4': b.apply(actor, 'locked', 2, 1, b.foes(actor)[0]); break;
        case 'm025-s2': actor.memory.indigo = 3; break;
        case 'm030-s3': b.environment.mossInsects = true; break;
        case 'm031-s3': actor.memory.rune = {skill:'m033-s1'}; break;
        case 'm050-s3': actor.memory.tailLost = true; actor.hp = Math.floor(actor.maxHp * .6); break;
        case 'm056-s4': b.field(actor, 'rain', 3, {cells}); break;
        case 'm060-s3': b.field(actor, 'bridge', 3, {cells}); break;
      }
      const choose = b.choose.bind(b);
      b.choose = u => u === actor ? u.card.skills.find(s => s.id === key) : choose(u);
    }
  };
  const battle = h.FrostEngine.simulateVersus({
    team:['c06','c12','c23'], enemyTeam:[id,id === 'm033' ? 'm015' : 'm033'],
    seed, roundLimit:1, statMode:'base', encounter
  });
  const event = battle.events.find(e => e.kind === 'monster-cast' && e.src === 'e0');
  assert.equal(event?.detail?.skill, key, 'Expected a successful monster cast for ' + key);
  return battle;
}
let tested = 0;
for (const key of monsterSkills) {
  const id = key.split('-')[0];
  const expected = castMonster(ref, id, key, 700001 + tested);
  const actual = castMonster(game, id, key, 700001 + tested);
  compare(key, expected, actual);
  const settlement = b => b.events.map(e => [e.kind, e.src, e.detail, hits(e.targets), (e.units || []).map(unit).sort()]);
  check(key + ' settlement', settlement(expected), settlement(actual));
  const states = b => b.finalUnits.map(u => [unit(u), u.status, u.memory, u.x, u.y]);
  check(key + ' final', states(expected), states(actual));
  const player = game.FrostBattleReport.normalize(actual);
  const casts = player.events.filter(e => e.kind === 'action' && e.monster && e.src === 'e0' && !e.passive);
  assert.equal(casts.length, 1, key + ' visual cast count');
  assert.equal(casts[0].skill_key, key);
  const event = expected.events.find(e => e.kind === 'monster-cast' && e.src === 'e0');
  check(key + ' targets', event.detail.targets, casts[0].fxContext?.monsterTargets);
  tested++;
}
console.log('individual monster casts', tested);
