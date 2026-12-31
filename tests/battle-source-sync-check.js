const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8'),plain=v=>JSON.parse(JSON.stringify(v));
const bundle=JSON.parse(read('backend/model/catalogs/gacha_battle_runtime.json'));
function context(){const h={console:{log(){},warn(){},error(){}},addEventListener(){}};h.window=h;h.globalThis=h;vm.createContext(h);for(const s of bundle.scripts)vm.runInContext(s,h);return h;}
function row(h,id,slot,side='ally',overrides={}){
  const c=h.FrostRoster.getCard(id),b=c.base;
  return {star:c.star,healBoost:1,matBonus:c.matBonus||0,equipment:{},unit:{uid:(side==='ally'?'a':'e')+slot,girlId:id,slot,side,name:c.name,img:c.img,elem:c.elem,atkType:c.atkType,level:1,hp:b.hp,maxHp:b.hp,atk:b.atk,spAtk:b.spAtk||0,def:b.def,spDef:b.spDef||0,spd:b.spd,cr:b.cr,cd:b.cd,ehr:b.ehr,res:b.res,rage:100,shield:0,alive:true,...overrides}};
}
const request=(allies,enemies,extra={})=>({allies,waves:[enemies],seed:196613,roundLimit:12,starRound:12,pvp:true,...extra});
function valid(result){
  const r=result.report;assert.equal(r.version,2);assert(r.events.length);assert(r.rounds<=60);
  for(const e of r.events){for(const side of ['a','e']){const slots=e.units.filter(u=>u.uid.startsWith(side)).map(u=>u.position);assert.equal(new Set(slots).size,slots.length,JSON.stringify({seq:e.seq,kind:e.kind,name:e.skill_name,src:e.src,positions:e.units.map(u=>[u.uid,u.position,u.alive])}));}
    for(const u of e.units)for(const k of ['hp','rage','shield','position'])assert(Number.isInteger(u[k])&&u[k]>=0,`${k}: ${u[k]}`);
    for(const hit of e.targets)for(const k of ['damage','heal','shield','absorbed','rage_delta','shield_removed','hp_set'])if(hit[k]!==undefined)assert(Number.isInteger(hit[k]),`${k}: ${hit[k]}`);
  }
  const final=result.final.filter(u=>u.wave===-1);assert.equal(r.alive_n,final.filter(u=>u.state.alive).length);
  for(const f of result.final)assert.equal(f.state.alive,f.state.hp>0);
}
test('adventure log and replay agree on actions, wounds, rage, carry and outcome',()=>{
  const h=context();
  const team=side=>['xs039','c06','xs048','c12','xs043','xs056'].map((id,i)=>row(h,id,i,side,i===2?{hp:0,alive:false}:{}));
  const input=request(team('ally'),team('enemy'),{roundLimit:8});
  const full=plain(h.FrostNativeBattle.simulate(plain(input)));
  const log=plain(h.FrostNativeBattle.simulate({...plain(input),logOnly:true}));
  assert(full.report.events.some(e=>e.kind==='action'&&e.units.length));
  for(const e of full.report.events)if(!['wave','state'].includes(e.kind))e.units=[];
  assert.deepEqual(log,full);
});
test('all 271 cards are playable and use the source combat definitions',()=>{
  const h=context(),catalog=JSON.parse(read('backend/model/catalogs/gacha_catalog.json'));
  assert.equal(catalog.GIRLS.length,271);assert.equal(h.STARFROST_CARD_CATALOG.cards.length,271);
  for(const c of catalog.GIRLS){const source=h.STARFROST_CARD_CATALOG.cards.find(x=>x.id===c.id);assert(source,c.id);for(const k of ['base','skills','combatProfile','battleEdition','role','statProfile','initialStars'])assert.deepEqual(c[k],plain(source[k]??null)??undefined,`${c.id}.${k}`);assert.notEqual(c.availability,'preview');}
});
test('trained legacy skills keep the monster-facing description and omit empty Go slots', () => {
  const h = context(), card = h.FrostRoster.getCard('c23');
  const trained = h.FrostNativeBattle.trainedSkills(card, {
    normal: {mult:1.8}, skill: {mult:7.35}, ultimate: {name:'', mult:0}
  });
  assert.deepEqual(Object.keys(trained), ['normal','skill']);
  for (const key of Object.keys(trained)) {
    assert.ok(card.skills[key].desc);
    assert.equal(trained[key].desc, card.skills[key].desc);
  }
  assert.equal(trained.normal.mult, 1.8);
  assert.equal(trained.skill.mult, 7.35);
  assert.equal(card.skills.normal.mult, 1.2);
});

test('training scales each reworked and legacy attack once in native, campaign and tower battles', () => {
  const h = context();
  function firstStrike(id, rage, mode, trained) {
    const team = [id,'c12','c23','c05','c14','c26'];
    const allies = team.map((v,slot) => row(h,v,slot,'ally',{rage:0}));
    const actor = allies[0];
    Object.assign(actor.unit, {spd:9999, rage, atk:150, spAtk:150, cr:0});
    // Go projects legacy multipliers after training. Formation kits instead
    // calculate their own hit power and read the separate training rates.
    actor.normalTraining = trained ? .25 : 0;
    actor.rageTraining = trained ? .50 : 0;
    actor.skills = {
      normal:{mult:id === 'c06' ? 1 + actor.normalTraining : 0},
      skill:{mult:id === 'c06' ? 3.2 * (1 + actor.rageTraining) : 0}
    };
    const input = {team, nativeUnits:allies, seed:196613, starRound:12, equipment:{}};
    let report;
    if (mode === 'tower') {
      report = h.FrostTowerServer.simulate({...input, floor:1, path:['blade'], blessing:'edge'});
    } else if (mode === 'campaign') {
      const enemies = Array.from({length:6}, (_,i) => row(h,'c12',i,'enemy',
        {girlId:'m0'+(32+i), maxHp:2000, rage:0, spd:10}));
      report = h.FrostMigrationServer.simulate({...input, enemies, environment:'daylight'});
    } else {
      const enemy = row(h,'c12',0,'enemy',{rage:0});
      report = h.FrostNativeBattle.simulate(request(allies,[enemy],{roundLimit:1})).report;
    }
    const cast = report.events.find(e => e.src === 'a0' && e.kind === 'action' && !e.passive);
    const hit = cast.targets[0];
    // The tower's opening shield can absorb the entire strike.
    return [cast.skill_key, hit.damage + (hit.absorbed || 0)];
  }
  for (const mode of ['native','campaign','tower']) {
    for (const [id,rage,key] of [['c24',0,'skill'],['c24',100,'c24-skill-2'],['c06',0,'normal'],['c06',100,'skill']]) {
      const [before,base] = firstStrike(id,rage,mode,false);
      const [after,boosted] = firstStrike(id,rage,mode,true);
      assert.equal(before, key);
      assert.equal(after, key);
      assert.ok(base > 0);
      assert.ok(Math.abs(boosted - base * (key === 'normal' ? 1.25 : 1.5)) <= 1,
        `${mode} ${id} ${key} damage ${base} -> ${boosted}`);
    }
  }
});

test('xs128 staff guard still reduces the original pulse detonation by 35 percent', () => {
  const h = context();
  const result = h.FrostEngine.simulateVersus({
    team:['c15','c16','c27','c28','xs039','xs078'],
    enemyTeam:['xs125','xs126','xs127','xs128','xs129','xs130'],
    seed:100009, roundLimit:6, statMode:'base'
  });
  const pulse = result.events.find(e => e.src === 'a4' && e.skill_name === '留震 · 原生脉冲');
  assert.equal(pulse.targets.find(t => t.uid === 'e3').damage, 222);
});

test('fresh server rows gain the source tank shield once and retain host shields on continuation', () => {
  const h = context();
  for (const continuing of [false,true]) {
    const tank = row(h,'c07',0,'ally',{hp:2501,maxHp:2501,shield:37});
    tank.carry = {continuing};
    const enemy = row(h,'c06',0,'enemy',{rage:0});
    const {report} = h.FrostNativeBattle.simulate(request([tank],[enemy],{roundLimit:1}));
    assert.equal(report.allies[0].shield, continuing ? 37 : 137);
    assert.equal(report.waves[0][0].shield, 0);
  }
});

test('xs049 adds opening resistance after native equipment restoration in all three battle modes', () => {
  const h = context();
  const team = ['xs049','c12','c23','c05','c14','c26'];
  const nativeUnits = team.map((id,i) => row(h,id,i,'ally',{rage:0,res:25}));
  const enemies = Array.from({length:6},(_,i) => row(h,'c12',i,'enemy',
    {girlId:'m0'+(32+i),maxHp:2000,rage:0,spd:10}));
  const input = {team,nativeUnits,seed:196613,starRound:12,equipment:{}};
  const reports = [
    h.FrostNativeBattle.simulate(request(nativeUnits,[row(h,'c06',0,'enemy')],{roundLimit:1})).report,
    h.FrostMigrationServer.simulate({...input,enemies,environment:'daylight'}),
    h.FrostTowerServer.simulate({...input,floor:1,path:['blade'],blessing:'edge'})
  ];
  for (const report of reports) {
    assert.equal(report.allies[0].res, 45);
    assert.equal(report.allies[1].res, 25);
  }
});

test('every card executes on both sides with its original mechanics and replay-safe final state',()=>{
  const h=context();
  for(const c of h.FrostRoster.cards){
    const id=c.id,allies=[row(h,id,0),row(h,'c06',1)],foes=[row(h,'c24',0,'enemy'),row(h,id,1,'enemy')];
    // Guarantee the actor gets its turn before opposing execution or bleed effects.
    allies[0].unit.spd = 999;
    if(id==='c06')allies[1]=row(h,'c12',1);if(id==='c24')foes[0]=row(h,'c12',0,'enemy');
    try{const r=h.FrostNativeBattle.simulate(request(allies,foes));valid(r);assert(r.report.events.some(e=>e.kind==='action'&&e.src==='a0'),id+' never acted');}
    catch(error){throw new Error(id+': '+error.stack);}
  }
});
test('multi-wave combat preserves ally state and uses authoritative native stats',()=>{
  const h=context(),a=row(h,'xs078',0,'ally',{atk:9000,spAtk:18000,maxHp:900000,hp:600000}),e=row(h,'c01',0,'enemy',{hp:100,maxHp:100});
  const r=h.FrostNativeBattle.simulate(request([a],[e],{pvp:false,waves:[[e],[e],[e]]}));valid(r);assert.equal(r.report.waves.length,3);assert(r.report.win);assert.equal(r.report.allies[0].hp,600000);assert.equal(r.report.allies[0].spAtk,18000);assert.equal(r.report.events.filter(e=>e.kind==='wave').length,3);assert.equal(r.final.length,4);
});
test('enemy synergies activate when the first eligible card appears in a later wave', () => {
  const h = context();
  const ally = row(h, 'c01', 0, 'ally', {hp:100000, maxHp:100000, spd:999});
  const first = row(h, 'c06', 0, 'enemy', {hp:1, maxHp:1});
  const second = row(h, 'xs146', 0, 'enemy', {uid:'e1', hp:500000, maxHp:500000});
  const input = request([ally], [first], {pvp:false, waves:[[first],[second]], roundLimit:3});
  const {events} = h.FrostNativeBattle.simulate(input).report;
  assert.ok(events.some(e => e.wave === 1 && e.src === 'e1' && e.synergy && e.passive && e.targets.some(t => t.damage > 0)));
  assert.ok(!events.some(e => e.wave === 0 && e.synergy));
});
test('multi-hit replay preserves the damage and shield absorption of each strike', () => {
  const h = context();
  const ally = row(h, 'xs042', 0, 'ally', {spd:999});
  const enemy = row(h, 'xs146', 0, 'enemy', {hp:500000, maxHp:500000, shield:150});
  const {events} = h.FrostNativeBattle.simulate(request([ally], [enemy], {roundLimit:1})).report;
  const cast = events.find(e => e.skill_key === 'xs042-skill-2');
  const hit = cast.targets[0];
  assert.equal(hit.parts.length, 3);
  assert.equal(hit.parts[0].absorbed, 150);
  for (const key of ['damage', 'absorbed']) {
    assert.equal(hit.parts.reduce((sum, part) => sum + part[key], 0), hit[key]);
  }
  assert.equal(cast.units.find(u => u.uid === hit.uid).hp, 500000 - hit.damage);
});
function openingActions(h, id, effects) {
  const unit = (uid, side, hp, atk, spd = 0) => ({unit:{
    uid, side, slot:Number(uid[1]), hp, alive:true, maxHp:10000, atk, def:40,
    level:1, ehr:200, rage:0, shield:0, spd, girlId:'',
  }});
  const caster = unit('a0','ally',7000,100,200);
  Object.assign(caster.unit, {girlId:id, rage:100}, effects);
  const allies = [caster, unit('a1','ally',3000,200)];
  const enemies = [unit('e0','enemy',9000,60,100), unit('e1','enemy',8000,60)];
  const input = request(allies, enemies, {pvp:false, roundLimit:1});
  return h.FrostNativeBattle.simulate(input).report.events.filter(e => e.kind === 'action');
}
test('silence preserves full rage until the following extra action', () => {
  const h = context();
  for (const id of ['c11','xs039']) {
    const [first, next] = openingActions(h, id, {extra:true, silenceT:1});
    assert.equal(first.src, 'a0');
    assert.equal(first.skill_key, 'normal');
    const after = first.units.find(u => u.uid === first.src);
    assert.equal(after.rage, 100);
    assert.equal(after.silenceT, 0);
    assert.equal(next.src, 'a0');
    assert.equal(next.skill, true);
    assert.equal(next.units.find(u => u.uid === next.src).rage, 0);
    if (id === 'xs039') assert.equal(next.skill_key, 'xs039-skill-2');
  }
});
test('a teammate receives an extra action immediately and keeps their own turn', () => {
  // C09 was replaced by a formation kit. Use a legacy support fixture to test
  // the shared extra-turn scheduler independently of its current roster slot.
  const h=context();
  const support=JSON.parse(JSON.stringify(h.FrostRoster.getCard('c02')));
  support.skills.skill={name:'回溯指针',target:'ally',extraTurn:true,healMult:1};
  const roster=h.FrostRoster;
  h.FrostRoster={...roster,getCard:id=>id==='c02'?support:roster.getCard(id)};
  const actions = openingActions(h, 'c02');
  assert.deepEqual(Array.from(actions, action => action.src), ['a0','a1','e0','a1','e1']);
});
test('same seed is deterministic, equipment cuts reach replay, dead carried units stay dead',()=>{
  const h=context(),a=row(h,'xs238',0),ally=row(h,'c06',1,'ally',{hp:0,alive:false}),e=row(h,'c01',0,'enemy',{hp:50000,maxHp:50000,shield:20000});
  a.equipment={gems:[{family:'nightprism',tendency:'nightprism_wither',quality:'purple',level:1,rank:1,rolls:[]}]};
  const input=request([a,ally],[e]);const one=plain(h.FrostNativeBattle.simulate(copy(input))),two=plain(h.FrostNativeBattle.simulate(copy(input)));assert.deepEqual(one,two);valid(one);assert.equal(one.final.find(u=>u.uid==='a1').state.hp,0);assert(one.report.events.flatMap(e=>e.units).some(u=>u.healCut>0));
});
function copy(v){return JSON.parse(JSON.stringify(v));}
test('full six-slot mixed formations execute across every source card and position',()=>{
  const h=context(),ids=h.FrostRoster.cards.map(c=>c.id);
  for(let start=0;start<ids.length;start+=6)for(let rotation=0;rotation<6;rotation++){
    const team=Array.from({length:6},(_,i)=>ids[(start+i+rotation)%ids.length]);
    const a=team.map((id,i)=>row(h,id,i)),e=team.map((id,i)=>row(h,id,5-i,'enemy'));
    try{valid(h.FrostNativeBattle.simulate(request(a,e,{roundLimit:6})));}catch(error){throw Error(team.join(',')+': '+error.stack);}
  }
});
test('equipment rescue and curio charges remain spent in the next tournament bout',()=>{
  const h=context(),a=row(h,'xs145',0,'ally',{hp:100,maxHp:10000}),e=row(h,'c01',0,'enemy',{atk:50000,spAtk:50000,hp:50000,maxHp:50000,spd:900});
  a.equipment={curio:{template:'05',quality:'galaxy',level:1,rank:1,modules:[],open:true}};
  const one=h.FrostNativeBattle.simulate(request([a],[e],{roundLimit:2})),state=one.final.find(x=>x.uid==='a0');
  assert(state.carry.equipment.uses);a.carry=plain(state.carry);a.unit.hp=100;
  const two=h.FrostNativeBattle.simulate(request([a],[e],{roundLimit:2}));
  for(const [key,n]of Object.entries(state.carry.equipment.uses))assert(two.final.find(x=>x.uid==='a0').carry.equipment.uses[key]>=n);
  a.carry={rescueUsed:true,teamImmortalUsed:true,teamRescueUsed:true,equipment:{rescued:true}};
  const spent=h.FrostNativeBattle.simulate(request([a],[e],{roundLimit:2}));assert(spent.final.find(x=>x.uid==='a0').carry.teamImmortalUsed);assert(!spent.report.events.flatMap(x=>x.targets).some(t=>t.rescued));
});
test('production Go bootstrap executes source profiles and rejects malformed server input',()=>{
  const {spawnSync}=require('node:child_process'),h=context(),go=read('backend/model/gacha_battle_runtime.go'),bootstrap=go.match(/const battleNodeBootstrap\s*=\s*`([^`]+)`/)[1];
  const input=request([row(h,'xs271',0)],[row(h,'xs238',1,'enemy')]);
  const r=spawnSync(process.execPath,['--v8-pool-size=1','--max-old-space-size=256','-e',bootstrap,'native'],{input:JSON.stringify({scripts:bundle.scripts,request:input}),encoding:'utf8',timeout:25000,maxBuffer:32*1024*1024});assert.equal(r.status,0,r.stderr);valid(JSON.parse(r.stdout));
  assert.throws(()=>h.FrostNativeBattle.simulate({...input,allies:[]}),/Invalid server encounter/);
});
test('paid awakening routes cast the native branch and retain the original source profile',()=>{
  const h=context(),catalog=JSON.parse(read('backend/model/catalogs/gacha_catalog.json'));
  for(const [id,branch]of [['xs238','mirror'],['xs271','rally'],['xs078','sweep']]){
    const a=row(h,id,0,'ally',{awakening:3,branch,maxHp:50000,hp:20000}),b=row(h,'c06',1,'ally',{maxHp:50000,hp:10000}),e=row(h,'c01',0,'enemy',{maxHp:500000,hp:500000,atk:10000});
    const skill={...catalog.GIRLS.find(c=>c.id===id).cultivationSkill,name:'本地觉醒验证',target:branch==='sweep'?'allEnemies':'team',mult:1.2,healMult:1,shieldMult:1,shieldReflect:branch==='mirror'?.5:0,teamAtkUp:branch==='rally'?35:0,rageGain:branch==='rally'?20:0,buffTurns:2,cleanse:1,dotPct:branch==='sweep'?.02:0,dotCap:1};
    a.awakeningSkill=skill;
    const result=h.FrostNativeBattle.simulate(request([a,b],[e],{roundLimit:12}));valid(result);
    const cast=result.report.events.find(x=>x.src==='a0'&&x.skill_name?.includes(' · 本地觉醒验证'));
    assert.ok(cast,id);assert.ok(cast.skill_key==='ultimate'||cast.skill_key.endsWith('-skill-2'));
    assert(h.FrostRoster.getCard(id).combatProfile);
    if(branch==='rally')assert(result.report.events.some(x=>x.targets.some(t=>t.rage_delta>0)));
  }
});
test('an awakened legacy rage skill keeps its 300% hit and three-turn defense break on both branches',()=>{
  const h=context();
  for (const branch of ['focus','sweep']) {
    const a=row(h,'c11',0,'ally',{awakening:2,branch,spd:300}), e=row(h,'c06',0,'enemy',{hp:90000,maxHp:90000});
    // Override c11's native two-hit count as well as the damage multiplier.
    a.skills={normal:{mult:1},skill:{name:'破甲斩',mult:3,hits:1,target:'enemy',defBreak:30,defBreakTurns:3}};
    const base=h.FrostNativeBattle.simulate(request([a],[e],{roundLimit:1})).report.events.find(x=>x.src==='a0'&&x.skill);
    a.awakeningSkill={name:branch,target:branch==='focus'?'enemy':'allEnemies',mult:.8};
    const cast=h.FrostNativeBattle.simulate(request([a],[e],{roundLimit:1})).report.events.find(x=>x.src==='a0'&&x.skill);
    assert.equal(cast.skill_name,'破甲斩 · '+branch);assert.equal(cast.targets[0].damage,base.targets[0].damage);assert.equal(cast.targets.length,2);
    const target=cast.units.find(u=>u.uid==='e0');assert.equal(target.defBreak,30);assert.equal(target.defBreakT,3);
  }
});
test('source opening rage combines with server rage once and is not granted again in carried battles',()=>{
  const h=context(),a=row(h,'xs238',0,'ally',{rage:35,maxHp:500000,hp:500000}),e=row(h,'c01',0,'enemy',{rage:0,maxHp:500000,hp:500000});
  const one=h.FrostNativeBattle.simulate(request([a],[e],{roundLimit:1}));
  assert.equal(one.report.allies[0].rage,85);
  a.carry=plain(one.final.find(u=>u.uid==='a0').carry);
  assert.equal(a.carry.continuing,true);
  const two=h.FrostNativeBattle.simulate(request([a],[e],{roundLimit:1}));
  assert.equal(two.report.allies[0].rage,35);
});

const roles = JSON.parse(read('backend/model/catalogs/gacha_cultivation.json')).role_awakening;
function crowned(h, id, slot, choice, side = 'ally') {
  const routes = roles.cards[id];
  const u = row(h,id,slot,side,{maxHp:30000,hp:30000});
  u.star = 12;
  u.roleAwakening = {path:routes[choice].path,tier:5,secondary:routes[1-choice].path};
  return u;
}
test('all 542 paid routes run on both sides with their own crown and exactly one opening from the other route', () => {
  const h = context(), ids = Object.keys(roles.cards);
  vm.runInContext(read('frontend/js/features/progression/role-effects.js'),h);
  for (const path of Object.keys(roles.paths)) {
    assert.equal(h.ROLE_AWAKENING_EFFECTS[path].length,5);
    assert(h.ROLE_AWAKENING_RARE[path]);
  }
  for (let offset=0; offset<ids.length; offset+=6) {
    const group = ids.slice(offset,offset+6);
    const team = group.map((id,i)=>crowned(h,id,i,0));
    const enemies = group.map((id,i)=>crowned(h,id,i,1,'enemy'));
    const result = h.FrostNativeBattle.simulate(request(team,enemies,{roundLimit:5}));
    valid(result);
    for (const u of [...team,...enemies]) {
      const {path,secondary} = u.roleAwakening;
      const events = result.report.events.filter(e=>e.src===u.unit.uid);
      assert.equal(events.filter(e=>e.skill_name==='星冕·'+roles.paths[path].name).length,1,u.unit.girlId);
      assert.equal(events.filter(e=>e.skill_name==='副轨微光·'+roles.paths[secondary].name).length,1,u.unit.girlId);
    }
  }
});
test('new role effects enter the same campaign and tower battle bridge as ordinary fights', () => {
  const h = context(), team = ['c01','c04','c06','c08','c10','c13'];
  const nativeUnits = team.map((id,i)=>crowned(h,id,i,0));
  const input = {team,nativeUnits,equipment:{ally:{}},seed:76543};
  const stage = h.FrostTower.floor(1);
  const enemies = stage.team.map((id,i)=>{
    const monster = row(h,'c01',i,'enemy');
    monster.unit.girlId = id;
    return monster;
  });
  const tower = h.FrostTowerServer.simulate(copy({...input,floor:1,route:'ward',blessing:'edge'}));
  const campaign = h.FrostMigrationServer.simulate(copy({...input,enemies,environment:stage.environment,starRound:10}));
  for (const r of [tower,campaign]) {
    assert.equal(r.events.filter(e=>e.skill_name?.startsWith('副轨微光·')).length,6);
    assert(r.events.some(e=>e.skill_name==='星冕·极昼连发'));
  }
});
test('role nexuses produce real hits, rage, healing, rescue and extra turns', () => {
  const h = context();
  function simulate(path, {foe={},actor={},ally={},tier=5,rounds=1,extraEnemy=false} = {}) {
    // Fixed, single-hit legacy fixture. C01 now uses a formation skill.
    const unit = (slot,side,overrides) => ({...row(h,'c06',slot,side,{
      hp:10000,maxHp:10000,atk:1000,spAtk:1000,cr:0,def:0,spDef:0,spd:50,elem:'fire',...overrides
    }),skills:{normal:{name:'打击',mult:1,target:'enemy'},skill:{name:'横扫',mult:1.6,target:'allEnemies'}}});
    const a = unit(0,'ally',{spd:500,...actor});
    a.roleAwakening = {path,tier};
    const friend = unit(1,'ally',{spd:300,...ally});
    const e = unit(0,'enemy',foe), enemies = [e];
    if (extraEnemy) enemies.push(unit(1,'enemy',{atk:100,spAtk:100}));
    const result = h.FrostNativeBattle.simulate(request([a,friend],enemies,{roundLimit:rounds}));
    valid(result);
    return result.report.events;
  }
  const find = (events,name) => {
    const event = events.find(e=>e.skill_name===name);
    assert.ok(event,name);
    return event;
  };
  assert.equal(find(simulate('nova'),'星冕·极昼连发').targets[0].damage,550);
  assert(!simulate('nova',{tier:4}).some(e=>e.skill_name==='星冕·极昼连发'));
  const pierce = simulate('pierce',{foe:{shield:10}});
  assert.equal(find(pierce,'星冕·贯日追斩').targets[0].rage_delta,50);
  assert.equal(pierce.filter(e=>e.src==='a0' && e.kind==='action' && !e.passive).length,2);
  const echo = simulate('echo',{actor:{rage:0}});
  assert(find(echo,'弦影协战').targets[0].damage>0);
  assert(find(echo,'星冕·千弦叠浪').targets[0].damage>0);
  const fire = simulate('ember',{foe:{atk:40000,spAtk:40000}});
  assert.equal(find(fire,'薪火引爆').targets[0].damage,600);
  assert.equal(find(fire,'星冕·不灭薪火').targets[0].hp_set,1500);
  assert.equal(find(simulate('hunt',{foe:{hp:100},extraEnemy:true}),'星冕·影猎收割').targets[0].rage_delta,60);
  const seal = simulate('seal',{actor:{rage:0}});
  assert.equal(find(seal,'明察·削怒').targets[0].rage_delta,-15);
  assert(find(seal,'星冕·星律裁决').targets[0].damage>=600);
  assert(find(simulate('mirror'),'坚壁反震').targets[0].damage>0);
  assert.equal(find(simulate('array'),'星冕·不动如山').targets.length,2);
  const rewind = simulate('rewind',{foe:{atk:40000,spAtk:40000}});
  assert.equal(find(rewind,'星冕·逆拨生时').targets[0].hp_set,5000);
  assert(find(simulate('garden'),'生机回响').targets.some(t=>t.rage_delta!==undefined));
  assert.equal(find(simulate('encore'),'星冕·双拍协奏').targets[1].rage_delta,35);
  assert(find(simulate('puppet',{actor:{rage:50},rounds:2}),'星冕·天工合阵').targets[0].damage>0);
});

function roleFighter(h, id, side, slot, stats = {}) {
  return row(h, id, slot, side, {
    hp:10000, maxHp:10000, atk:1000, spAtk:1000, def:0, spDef:0, cr:0, res:0,
    spd:100, rage:0, elem:'fire', ...stats
  });
}

function replayUnit(event, uid) {
  const unit = event.units.find(u => u.uid === uid);
  assert.ok(unit, `missing ${uid} in event ${event.seq}`);
  return unit;
}

test('role hunt reacquires the highest attack in each wave before the first normal and follow-up', () => {
  const h = context();
  for (const tier of [2, 3]) {
    const hunter = roleFighter(h, 'c06', 'ally', 0, {spd:500});
    hunter.roleAwakening = {path:'hunt', tier};
    const first = roleFighter(h, 'c01', 'enemy', 0, {hp:1});
    const decoy = roleFighter(h, 'c01', 'enemy', 0);
    const strongest = roleFighter(h, 'c04', 'enemy', 1, {atk:2000, spAtk:2000});
    const waves = [[first], [decoy, strongest]];
    const {events} = h.FrostNativeBattle.simulate(request([hunter], waves[0], {pvp:false, waves, roundLimit:2})).report;
    const second = events.filter(e => e.wave === 1 && e.src === 'a0');
    const normal = second.find(e => e.kind === 'action');
    const follow = second.find(e => e.skill_name === '疾猎追击');
    assert.equal(normal.targets[0].uid, 'e0');
    assert.equal(follow?.targets[0].uid, 'e1', `tier ${tier}`);
    assert.ok(follow.targets[0].damage > 0);
    if (tier === 3) {
      const mark = second.find(e => e.skill_name === '猎印');
      assert.equal(mark?.targets[0].uid, 'e1');
      assert.ok(mark.seq < normal.seq);
    }
    assert.equal(events.filter(e => e.skill_name === '初照·疾猎').length, 1);
    assert.ok(!events.some(e => e.skill_name === '星冕·影猎收割'));
  }
});

test('role mirror raises the shield cap at tier four and prevents stuns while shielded', () => {
  const h = context();
  for (const [tier, attack, cap, stun] of [[3, 1000, 5000, 1], [4, 1000, 8500, 0], [4, 9000, 8500, 1]]) {
    const tank = roleFighter(h, 'c08', 'ally', 0, {spd:500, rage:100, atk:6000});
    tank.roleAwakening = {path:'mirror', tier};
    const caster = roleFighter(h, 'c14', 'enemy', 0, {rage:100, ehr:100, atk:attack, spAtk:attack});
    const {events} = h.FrostNativeBattle.simulate(request([tank], [caster], {roundLimit:1})).report;
    const [guard, strike] = events.filter(e => e.kind === 'action');
    assert.equal(replayUnit(guard, 'a0').shield, cap);
    assert.equal(replayUnit(strike, 'a0').shield, Math.max(0, cap - attack * 1.2));
    assert.equal(replayUnit(strike, 'a0').stunT, stun);
  }
});

test('role mirror replay spends the shield on hit and changes both health bars on reflection', () => {
  const h = context();
  const tank = roleFighter(h, 'c08', 'ally', 0, {hp:7500});
  tank.roleAwakening = {path:'mirror', tier:3};
  const enemy = roleFighter(h, 'c06', 'enemy', 0, {spd:500});
  enemy.skills = {normal:{name:'打击',mult:1,target:'enemy'},skill:{name:'横扫',mult:1.6,target:'allEnemies'}};
  const {events} = h.FrostNativeBattle.simulate(request([tank], [enemy], {roundLimit:1})).report;
  const attack = events.find(e => e.kind === 'action' && e.src === 'e0');
  const reaction = events.find(e => e.skill_name === '坚壁反震');
  assert.ok(attack.seq < reaction.seq);
  assert.equal(attack.targets[0].absorbed, 1000);
  assert.equal(replayUnit(attack, 'a0').shield, 1000);
  assert.equal(replayUnit(attack, 'a0').hp, 7500);
  assert.equal(replayUnit(attack, 'e0').hp, 10000);
  assert.equal(reaction.targets.find(t => t.uid === 'e0').damage, 650);
  assert.equal(reaction.targets.find(t => t.uid === 'a0').heal, 200);
  assert.equal(replayUnit(reaction, 'e0').hp, 9350);
  assert.equal(replayUnit(reaction, 'a0').hp, 7700);
});

test('role pierce reports the shield break, rage refund and extra attack in playback order', () => {
  const h = context();
  const striker = roleFighter(h, 'c06', 'ally', 0, {spd:500, rage:100});
  striker.roleAwakening = {path:'pierce', tier:5};
  const enemy = roleFighter(h, 'c01', 'enemy', 0, {shield:500});
  const {events} = h.FrostNativeBattle.simulate(request([striker], [enemy], {roundLimit:1})).report;
  const [cast, extra, reply] = events.filter(e => e.kind === 'action');
  const refunds = events.filter(e => e.skill_name === '星冕·贯日追斩');
  assert.equal(refunds.length, 1);
  const refund = refunds[0];
  assert.ok(cast.seq < refund.seq && refund.seq < extra.seq && extra.seq < reply.seq);
  assert.equal(cast.targets[0].absorbed, 500);
  const remaining = 10000 - cast.targets[0].damage;
  assert.equal(replayUnit(cast, 'e0').hp, remaining);
  assert.equal(replayUnit(cast, 'a0').rage, 0);
  assert.equal(replayUnit(refund, 'a0').rage, 50);
  assert.equal(replayUnit(refund, 'e0').hp, remaining);
  assert.equal(extra.src, 'a0');
  assert.equal(extra.skill_key, 'normal');
  assert.equal(replayUnit(extra, 'e0').hp, remaining - extra.targets[0].damage);
  assert.equal(reply.src, 'e0');
});

test('role puppet spends the same single opening doll on either a stun or a lethal blow', () => {
  const h = context();
  for (const stun of [false, true]) {
    const owner = roleFighter(h, 'xs078', 'ally', 0);
    owner.roleAwakening = {path:'puppet', tier:4};
    const first = stun
      ? roleFighter(h, 'c14', 'enemy', 0, {spd:500, rage:100, ehr:100})
      : roleFighter(h, 'c01', 'enemy', 0, {spd:500, atk:40000, spAtk:40000});
    const second = roleFighter(h, 'c06', 'enemy', 1, {spd:400, atk:40000, spAtk:40000});
    const result = h.FrostNativeBattle.simulate(request([owner], [first, second], {roundLimit:1}));
    const dolls = result.report.events.filter(e => e.skill_name === '星偶替身');
    assert.equal(dolls.length, 1);
    const saved = replayUnit(dolls[0], 'a0');
    assert.equal(saved.stunT, 0);
    assert.ok(saved.alive);
    if (stun) assert.ok(saved.hp > 1);
    else assert.equal(saved.hp, 1);
    const final = result.final.find(u => u.uid === 'a0');
    assert.equal(final.state.hp, 0);
    assert.equal(final.carry.role.dolls, 0);
  }
});

test('role ember resets a formation skill cooldown on the first lethal hit and cannot save a second hit', () => {
  const h = context();
  const caster = roleFighter(h, 'xs193', 'ally', 0, {spd:500});
  caster.roleAwakening = {path:'ember', tier:5};
  const enemies = ['c01', 'c06'].map((id, slot) => roleFighter(h, id, 'enemy', slot, {spd:300-slot, atk:40000, spAtk:40000}));
  const result = h.FrostNativeBattle.simulate(request([caster], enemies, {roundLimit:1}));
  const cast = result.report.events.find(e => e.kind === 'action' && e.src === 'a0');
  assert.equal(cast.skill_key, 'skill');
  assert.equal(replayUnit(cast, 'a0').combatState.formation.cooldown, 1);
  const saves = result.report.events.filter(e => e.skill_name === '星冕·不灭薪火');
  assert.equal(saves.length, 1);
  const saved = replayUnit(saves[0], 'a0');
  assert.equal(saved.hp, 1500);
  assert.equal(saved.shield, 4000);
  assert.equal(saved.rage, 100);
  assert.equal(saved.joinery.cooldown, 0);
  assert.equal(saved.combatState.formation?.cooldown ?? 0, 0);
  assert.equal(result.final.find(u => u.uid === 'a0').state.hp, 0);
});

test('role rewind revives a teammate once and shields them from damage until their next turn', () => {
  const h = context();
  const ally = roleFighter(h, 'c01', 'ally', 0);
  const healer = roleFighter(h, 'c12', 'ally', 1, {spd:50});
  healer.roleAwakening = {path:'rewind', tier:5};
  const enemies = [
    roleFighter(h, 'c06', 'enemy', 0, {spd:300, atk:40000, spAtk:40000}),
    roleFighter(h, 'c10', 'enemy', 3, {spd:200, atk:40000, spAtk:40000})
  ];
  const result = h.FrostNativeBattle.simulate(request([ally, healer], enemies, {roundLimit:2}));
  const saves = result.report.events.filter(e => e.skill_name === '星冕·逆拨生时');
  assert.equal(saves.length, 1);
  const revived = replayUnit(saves[0], 'a0');
  assert.equal(revived.hp, 5000);
  assert.equal(revived.rage, 50);
  assert.equal(revived.joinery.invulnerable, 1);
  const follow = result.report.events.find(e => e.round === 1 && e.kind === 'action' && e.src === 'e3');
  assert.ok(follow.seq > saves[0].seq);
  assert.equal(follow.targets[0].uid, 'a0');
  assert.ok(follow.targets[0].blocked);
  assert.equal(replayUnit(follow, 'a0').hp, 5000);
  assert.equal(result.final.find(u => u.uid === 'a0').state.hp, 0);
});

test('role nova earns exactly one energy stack per teammate ultimate across legacy and keyed skills', () => {
  const h = context();
  for (const id of ['c06', 'xs039', 'xs078', 'xs193']) {
    for (const rage of [0, 100]) {
      const observer = roleFighter(h, 'c01', 'ally', 0);
      observer.roleAwakening = {path:'nova', tier:3};
      const caster = roleFighter(h, id, 'ally', 1, {spd:500, rage});
      const enemy = roleFighter(h, 'c06', 'enemy', 0, {hp:100000, maxHp:100000, spd:50});
      const {events} = h.FrostNativeBattle.simulate(request([observer, caster], [enemy], {roundLimit:1})).report;
      const cast = events.find(e => e.src === 'a1' && e.kind === 'action');
      const stacks = events.filter(e => e.src === 'a0' && e.skill_name.startsWith('星能·'));
      const basic = id === 'c06' ? 'normal' : 'skill';
      const ultimate = id === 'c06' ? 'skill' : `${id}-skill-2`;
      assert.equal(cast.skill_key, rage ? ultimate : basic, id);
      assert.equal(stacks.length, rage ? 1 : 0, `${id} ${cast.skill_key}`);
      if (rage) assert.ok(stacks[0].seq > cast.seq);
    }
  }
});
