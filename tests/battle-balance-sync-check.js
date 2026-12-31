const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const read=p=>fs.readFileSync(p,'utf8'),plain=v=>JSON.parse(JSON.stringify(v));
const bundle=JSON.parse(read('backend/model/catalogs/gacha_battle_runtime.json'));
function runtime(){
  const host={console,addEventListener(){}};host.window=host;host.globalThis=host;vm.createContext(host);
  for(const script of bundle.scripts)vm.runInContext(script,host);
  const extend=host.FrostEquipment.extend,sentinel={};let result;
  host.FrostEquipment.extend=(ctx,all,waves,rng,H)=>{result={ctx:extend(ctx,all,waves,()=>.99,H),all,H};throw sentinel;};
  try{host.FrostEngine.simulateVersus({team:['c01','c12'],enemyTeam:['c01','c12'],seed:2,equipment:{ally:{0:{curio:{template:'01',quality:'white'}}}}});}
  catch(error){if(error!==sentinel)throw error;}
  assert(result,'actual equipment initialization must execute');
  const {ctx,all,H}=result,events=[];
  for(const u of all){
    Object.assign(u,{elem:'neutral',maxHp:100000,hp:100000,atk:1000,spAtk:0,def:300,spDef:0,spd:100,cr:0,cd:100,rage:0,shield:0,atkUp:0,defUp:0,defBreak:0});
    for(const part of ['chip','gem','curio'])u.equipment[part].bonus={};u.equipment.bonus={};
  }
  const [a,a2,e,e2]=['a0','a1','e0','e1'].map(id=>all.find(u=>u.uid===id));
  ctx.round=1;ctx.record=event=>events.push(event);
  const hit=(src=a,dst=e,options={})=>H.damage(src,dst,1,()=>.99,0,ctx,{noCrit:true,...options});
  return {host,ctx,all,H,a,a2,e,e2,events,hit};
}
test(`critical defense preserves normal damage at and above 100%`,()=>{
  for(const [guard,multiplier]of [[0,2],[50,1.5],[100,1],[225,1]]){
    const {ctx,a,e,hit}=runtime();e.equipment.bonus.crit_reduce=guard;
    assert.equal(ctx.equipmentCritDamage(a,e,{}),multiplier);
    const normal=hit().damage;
    assert.equal(hit(a,e,{noCrit:false,forceCrit:true}).damage,Math.round(1000*310/610*multiplier));
    assert(hit(a,e,{noCrit:false,forceCrit:true}).damage>=normal);
  }
});
test(`gem and chip burns from different wearers share one target budget`,()=>{
  const {ctx,a,a2,e,e2}=runtime();
  e.equipment.state.burns=[{source:a.uid,side:a.side,targetHP:0,damage:15000,until:5,end:false},{source:a2.uid,side:a2.side,targetHP:0,damage:20000,until:5,end:true}];
  e2.equipment.state.burns=[{source:a.uid,side:a.side,targetHP:0,damage:30000,until:5,end:true}];
  ctx.startRound();assert.equal(e.hp,85000);
  ctx.endRound();assert.equal(e.hp,76000);assert.equal(e2.hp,76000);
  ctx.endRound();assert.equal(e.hp,76000);
  ctx.round=2;ctx.startRound();ctx.endRound();assert.equal(e.hp,52000);
});
test(`recursive explosions share a separate budget and do not recharge burns`,()=>{
  const {ctx,a,e,e2,hit}=runtime();
  e.equipment.state.burns=Array.from({length:6},()=>({source:a.uid,side:a.side,targetHP:0,damage:50000,until:5,end:true,explode:100}));
  e2.equipment.state.burns=[{source:a.uid,side:a.side,targetHP:0,damage:50000,until:5,end:true}];
  ctx.endRound();assert.equal(e2.hp,76000);
  e.hp=1;hit();ctx.flush();assert.equal(e2.hp,64000);
  ctx.endRound();assert.equal(e2.hp,64000);
  assert.equal(e.equipment.state.burns.length,0);
});
test(`growth uses the five native flat equipment pieces`,()=>{
  const {host}=runtime(),G=host.FrostGrowth;
  const equipment=JSON.parse(read('backend/model/catalogs/gacha_equipment.json'));
  const cultivation=JSON.parse(read('backend/model/catalogs/gacha_cultivation.json'));
  assert.deepEqual(plain(G.gearModel.slots),equipment.slots);
  for(const c of host.FrostRoster.cards)assert.equal(G.gearModel.primary[c.id],cultivation.weapons[c.id].stat,c.id);
  assert.deepEqual(plain(G.gearFlat({id:'c11'},0)),{hp:0,atk:0,def:0,spd:0});
  assert.deepEqual(plain(G.gearFlat({id:'c11'},150)),{hp:12160,atk:3798,def:1141,spd:32});
  assert.equal(G.gearFlat({id:'c11'},10).spd,4);
});
test(`imported text and final script fingerprints are current`,()=>{
  const b=bundle;assert.equal(b.sourceCombatVersion,'workbench-20261229');
  assert.ok(b.hashes['battle/round5-synergies.js']);
  assert.deepEqual(b.scriptHashes,b.scripts.map(s=>crypto.createHash('sha256').update(s).digest('hex')));
});
