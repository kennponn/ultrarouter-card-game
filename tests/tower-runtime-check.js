const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{spawnSync}=require('node:child_process');
const bundle=JSON.parse(fs.readFileSync('backend/model/catalogs/gacha_battle_runtime.json','utf8'));
const design=JSON.parse(fs.readFileSync('backend/model/catalogs/gacha_tower_design.json','utf8'));
const go=fs.readFileSync('backend/model/gacha_tower_runtime.go','utf8');
const worker=fs.readFileSync('backend/model/gacha_battle_runtime.go','utf8');
const bootstrap=worker.match(/const battleNodeBootstrap\s*=\s*`([^`]+)`/)[1];
const team=['c24','c11','c05','c14','xs078','c26'];
function loadRuntime() {
  const vm = require('node:vm');
  const host = {addEventListener() {}};
  host.window = host.globalThis = host;
  const context = vm.createContext(host);
  for (const script of bundle.scripts) vm.runInContext(script, context, {timeout:5000});
  return host;
}

test('pending curio slots keep their unlock levels, weights and strict key checks', () => {
  assert.equal(bundle.battleContractVersion, 2);
  const rules = loadRuntime().FrostEquipmentRules;
  const make = (modules, level = 150, quality = 'galaxy') =>
    rules.item('curios', {template:'02', quality, level, rank:1, modules});
  const bonus = (modules, level) => rules.curioItem(make(modules, level)).bonus;
  assert.deepEqual([...make([null, 'hp']).modules], [null, 'hp']);
  assert.deepEqual(bonus([null, null]), bonus([]));
  assert.equal(bonus([null, 'hp'], 149).hp, undefined);
  assert.equal(bonus(['hp', null], 99).hp, undefined);
  assert.equal(bonus(['hp', null], 100).hp, 2 * bonus([null, 'hp'], 150).hp);
  for (const bad of [['_'], ['unknown'], [false], ['hp','hp'], ['def'], [null,null,null], 'hp']) {
    assert.throws(() => make(bad), /奇物模块/);
  }
  assert.throws(() => make([null,null], 1, 'red'), /奇物模块/);
});

test('tower preserves reborn levels and pending slots across floor boundaries and rejects invalid snapshots', () => {
  const server = loadRuntime().FrostTowerServer;
  const input = structuredClone(request);
  const equipment = {curio:{template:'02', quality:'red', level:100, rank:1, modules:[null]}};
  input.nativeUnits[0].equipment = equipment;
  input.equipment = {ally:{0:equipment}};
  input.nativeUnits[0].unit.level = 0;
  input.nativeUnits[1].unit.level = 150;
  for (const floor of [1, 5, 6, 50, 51, 150, 151, 500]) {
    const path = Array(Math.floor((floor-1)%50/5)+1).fill('blade');
    const report = server.simulate({...input, floor, path});
    assert.equal(report.version, 2);
    assert.equal(report.allies[0].level, 0);
    assert.equal(report.allies[1].level, 150);
    assert.ok(report.events.length);
  }
  for (const bad of [{level:-1}, {level:151}, {level:1.5}, {level:'0'}, {slot:1}, {girlId:team[1]}]) {
    const invalid = structuredClone(input);
    Object.assign(invalid.nativeUnits[0].unit, bad);
    assert.throws(() => server.simulate(invalid), /服务器阵位属性不匹配/);
  }
  const shuffled = structuredClone(input);
  shuffled.nativeUnits.reverse();
  assert.throws(() => server.simulate(shuffled), /服务器阵位属性不匹配/);
});
const request={team,floor:150,seed:196613,blessing:'edge',path:Array(10).fill('blade'),equipment:{},nativeUnits:team.map((girlId,slot)=>({star:12,unit:{girlId,slot,level:80,hp:50000,maxHp:50000,atk:12000,spAtk:8000,def:3000,spDef:2500,spd:1000,cr:40,cd:100,ehr:0,res:60,rage:20,shield:5000,img:'assets/test.webp'}}))};
test('the exact server subprocess bootstrap executes the embedded calibrated engine and produces replay-safe types',()=>{
  const r=spawnSync(process.execPath,['--max-old-space-size=256','-e',bootstrap,'tower'],{input:JSON.stringify({scripts:bundle.scripts,request}),encoding:'utf8',timeout:25000,maxBuffer:32*1024*1024});
  assert.equal(r.status,0,r.stderr);const report=JSON.parse(r.stdout);assert.equal(report.version,2);assert.equal(report.allies.length,6);assert.equal(report.waves[0].length,6);assert(report.events.length);assert(report.rounds<=30);
  for(const u of [...report.allies,...report.waves.flat()])for(const k of ['hp','maxHp','atk','def','spd','rage','shield','level','cr','cd','ehr','res'])assert(Number.isInteger(u[k]),k);
  for(const e of report.events){assert(Number.isInteger(e.seq));assert(Number.isInteger(e.round));for(const hit of e.targets||[]){if(hit.blocked!==undefined)assert.equal(typeof hit.blocked,'boolean');assert(!('hpSet'in hit));assert(!('rageDelta'in hit));for(const k of ['damage','heal','shield','absorbed','hp_set','self_heal','reflected','rage_delta'])if(hit[k]!==undefined)assert(Number.isInteger(hit[k]),k);}}
});
test('tower snapshots apply per-card star routes and retain legacy enemy growth and native ally stats',()=>{
  const starGrowthRules=JSON.parse(fs.readFileSync('backend/model/catalogs/gacha_cultivation.json','utf8')).star_growth;
  const simulate=input=>{
    const r=spawnSync(process.execPath,['--max-old-space-size=256','-e',bootstrap,'tower'],{input:JSON.stringify({scripts:bundle.scripts,request:input}),encoding:'utf8',timeout:25000,maxBuffer:32*1024*1024});
    assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
  };
  // The server omits routes for snapshots locked before the per-card upgrade.
  const {routes,...legacyRules}=starGrowthRules;
  const old=simulate(request),legacy=simulate({...request,starGrowthRules:legacyRules});
  const baseline=simulate({...request,starGrowthRules:{...legacyRules,routes:{}}});
  const current=simulate({...request,starGrowthRules});
  for(const report of [legacy,baseline,current]){
    assert.deepEqual(report.allies,old.allies,'account card stats are supplied by Go and must not be amplified again');
  }
  for(const [i,u]of current.waves[0].entries()){
    const previous=old.waves[0][i];assert.equal(u.girlId,previous.girlId);
    const route=routes[u.girlId]||[];
    for(const stat of ['maxHp','atk','spAtk','def','spDef','spd']){
      assert(legacy.waves[0][i][stat]>previous[stat],`legacy ${u.girlId} ${stat}`);
      const base=baseline.waves[0][i][stat];
      const upgraded=route.some(step=>step.stat===(stat==='maxHp'?'hp':stat));
      if(upgraded)assert(u[stat]>base,`${u.girlId} ${stat}`);
      else assert.equal(u[stat],base,`${u.girlId} ${stat}`);
    }
  }
  assert.deepEqual(simulate(request),old,'historical snapshots remain deterministic after a current-rule battle');
});
test('embedded tower retains all 500 generated floors, exact 80/90 boundary and no client-executable scripts',()=>{
  assert.equal(design.version,'tower-2');assert.equal(design.floors.length,500);assert.equal(design.floors[149].targetLevel,80);assert.equal(design.floors[150].targetLevel,90);
  assert(go.includes('gachaSquadUnits(t.Locked.state()'));assert(go.includes('cryptorand.Read(seed[:]'));assert(go.includes('runEncounterReport("tower", request, len(t.Locked.Squad))'));assert(!go.includes('in.Config'));
});
test('tower encounters apply 80 percent to enemy stats after the floor modifiers',()=>{
  const previousScripts=bundle.scripts.map(script=>script.replace('const strength=.8;','const strength=1;'));
  assert.ok(previousScripts.some((script,i)=>script!==bundle.scripts[i]));
  const run=scripts=>{
    const result=spawnSync(process.execPath,['--max-old-space-size=256','-e',bootstrap,'tower'],{input:JSON.stringify({scripts,request}),encoding:'utf8',timeout:25000,maxBuffer:32*1024*1024});
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout);
  };
  const previous=run(previousScripts),current=run(bundle.scripts);
  assert.deepEqual(current.allies,previous.allies);
  for(const [slot,enemy] of current.waves[0].entries()){
    const old=previous.waves[0][slot];
    for(const stat of ['maxHp','atk','spAtk','def','spDef','spd','shield']){
      assert.ok(Math.abs(enemy[stat]-old[stat]*.8)<=1,`${stat} on slot ${slot}`);
    }
  }
});
