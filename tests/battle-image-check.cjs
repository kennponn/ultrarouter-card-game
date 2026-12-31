const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { createContext, runInContext } = require('node:vm');
const path = require('node:path');

assert.ok(Number(process.versions.node.split('.')[0]) >= 24, 'Battle worker requires Node.js 24 or later');
const { scripts, battleContractVersion } = JSON.parse(readFileSync(path.join(__dirname, 'runtime.json'), 'utf8'));
assert.equal(battleContractVersion, 2);
const go = readFileSync(path.join(__dirname, 'worker.go'), 'utf8');
const bootstrap = go.match(/const battleNodeBootstrap\s*=\s*`([^`]+)`/)?.[1];
assert.ok(bootstrap, 'Cannot find the server battle bootstrap in the reviewed source');

const sandbox = { console: { log() {}, warn() {}, error() {} }, addEventListener() {} };
sandbox.globalThis = sandbox.window = sandbox;
const context = createContext(sandbox);
for (const script of scripts) runInContext(script, context, { timeout: 5000 });

function row(girlId, uid, side) {
  const card = sandbox.FrostRoster.getCard(girlId);
  return {
    star: card.star, healBoost: 1, equipment: {},
    unit: {
      ...card.base, uid, girlId, slot: 0, side, name: card.name, img: card.img,
      elem: card.elem, atkType: card.atkType, level: 1, maxHp: card.base.hp, rage: 100, shield: 0, alive: true,
    },
  };
}

const request = {
  allies: [row('c01', 'a0', 'ally')], waves: [[row('c06', 'e0', 'enemy')]],
  seed: 196613, roundLimit: 4, starRound: 4, pvp: true,
};
function run(mode, request) {
  return JSON.parse(execFileSync(process.execPath, ['--v8-pool-size=1', '--max-old-space-size=256', '-e', bootstrap, mode], {
    input: JSON.stringify({ scripts, request }), timeout: 25000, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8',
  }));
}
const { report, final } = run('native', request);
assert.equal(report.version, 2);
assert.ok(report.rounds > 0 && report.rounds <= 4 && report.events.length > 0);
assert.equal(final.length, 2);
const team = ['c24', 'c11', 'c05', 'c14', 'xs078', 'c26'];
const nativeUnits = team.map((id, slot) => {
  const hero = row(id, 'a' + slot, 'ally');
  Object.assign(hero.unit, {slot, level: slot ? 80 : 0, spAtk: 8000, spDef: 2500, cr: 40, cd: 100, ehr: 0, res: 60});
  return hero;
});
nativeUnits[0].equipment = {curio: {template:'02', quality:'red', level:100, rank:1, modules:[null]}};
const tower = run('tower', {
  team, nativeUnits, floor:1, path:['blade'], blessing:'edge', seed:196613,
  equipment:{ally:{0:nativeUnits[0].equipment}},
});
assert.equal(tower.version, 2);
assert.equal(tower.allies.length, 6);
assert.equal(tower.allies[0].level, 0);
assert.ok(tower.events.length > 0);
console.log(`Battle worker preflight passed on Node ${process.version}.`);
