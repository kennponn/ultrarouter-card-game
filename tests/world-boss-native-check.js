const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = name => JSON.parse(fs.readFileSync('backend/model/catalogs/gacha_'+name+'.json','utf8'));
const config = read('world_boss').boss;
const h = {console:{log(){},warn(){},error(){}},addEventListener(){}};
h.window=h.globalThis=h;
vm.createContext(h);
for(const script of read('battle_runtime').scripts)vm.runInContext(script,h);

function row(id,slot,overrides={}){
  const c=h.FrostRoster.getCard(id);
  return {star:c.star,healBoost:1,matBonus:c.matBonus||0,equipment:{},unit:{
    ...c.base,uid:'a'+slot,girlId:id,slot,side:'ally',name:c.name,img:c.img,elem:c.elem,
    atkType:c.atkType,level:1,maxHp:c.base.hp,rage:100,shield:0,alive:true,...overrides
  }};
}

function fight(allies,roundLimit,phaseIndex=0){
  const phase=config.phases[phaseIndex],atk=Math.round(180*phase.atkM),def=Math.round(120*phase.defM);
  const boss={unit:{
    uid:'boss',slot:1,side:'enemy',name:config.name,elem:config.elem,atkType:config.atkType,
    level:30,hp:1e9,maxHp:1e9,atk,spAtk:atk,def,spDef:def,spd:phase.spd,
    cr:Math.round(phase.critRate*100),cd:Math.round((phase.critDmg-1)*100),ehr:0,res:0,rage:25,shield:0,boss:true,alive:true
  }};
  return h.FrostNativeBattle.simulate({allies,waves:[[boss]],seed:196613,
    worldBoss:{phase,config,wingHP:67500,frenzy:false},logOnly:true,roundLimit});
}

test('world boss uses native single-target healing and the multiplier once',()=>{
  for(const boost of [1,1.25]){
    const team=['c12','c08','c01'].map((id,i)=>row(id,i,{hp:[4000,500,1500][i],maxHp:4000,spd:399-i,atk:100,spAtk:100}));
    team[0].healBoost=boost;
    const {report,worldEvents}=fight(team,1);
    const action=report.events.find(e=>e.src==='a0' && e.kind==='action');
    assert.equal(action.skill_name,h.FrostRoster.getCard('c12').skills.skill.name);
    assert.deepEqual(Array.from(action.targets,t=>[t.uid,t.heal]),[['a1',260*boost]]);
    assert.deepEqual(Array.from(worldEvents.find(e=>e.type==='ally_support').targets),['a1']);
  }
});

test('world boss shares formation skills and reconciles score with the full hit ledger',()=>{
  const team=['xs268','xs039','c12','c01','xs078','c04'].map((id,i)=>row(id,i,{
    level:75,hp:100000,maxHp:100000,atk:4500,spAtk:5500,def:1800,spDef:1800
  }));
  const {report,worldEvents}=fight(team,20);
  assert.equal(report.rounds,20);
  assert(report.events.some(e=>e.src==='a0' && e.kind==='action' && e.skill && e.targets.length));
  for(const type of ['wing_break','wing_respawn','boss_break','boss_recover','boss_enrage','black_sun_gaze','boss_ult']){
    assert(worldEvents.some(e=>e.type===type),type);
  }
  const score=report.events.reduce((n,e)=>n+e.targets.reduce((m,t)=>m+(t.cost?0:
    t.uid==='boss'?(t.damage||0)+(t.absorbed||0):e.src==='boss'?(t.reflected||0):0),0),0);
  assert.equal(worldEvents.at(-1).total_damage,score);
  assert(score>0);
  for(const e of worldEvents)assert.equal(Object.keys(e.team_hp).length,6);
});

test('world boss permits the starter squad to contribute in each phase',()=>{
  for(const phase of [0,1,2]){
    const team=['c08','c06','c01','c12'].map((id,i)=>row(id,i,{rage:50}));
    assert(fight(team,3,phase).worldEvents.at(-1).total_damage>0);
  }
});
