const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8'),plain=x=>JSON.parse(JSON.stringify(x));
const bundles=Object.fromEntries(['tower','migration'].map(k=>[k,JSON.parse(read(`backend/model/catalogs/gacha_${k}_runtime.json`))]));
function fixture(name='tower',loadout){
  const ctx=vm.createContext({});
  for(const index of [10,11,12])vm.runInContext(bundles[name].scripts[index],ctx);
  vm.runInContext(read('backend/runtime/equipment-counterplay.js'),ctx);
  const unit=(uid,side,slot)=>({uid,side,slot,initialSlot:slot,alive:true,hp:500,maxHp:1000,atk:100,def:20,spd:100,cr:0,cd:100,res:0,rage:0,shield:0,atkUp:0,atkUpT:0,defUp:0,defUpT:0,card:{skills:{normal:{mult:1}}}});
  const a=unit('a0','ally',0),e=unit('e0','enemy',0),e2=unit('e1','enemy',1),events=[];
  ctx.FrostEquipment.prepare([a,e,e2],{ally:{0:loadout||{gems:[{family:'cinder',quality:'purple',level:1,rank:1,tendency:'cinder_breach',rolls:[]}]}}});
  for(const u of [a,e,e2])Object.assign(u,{hp:500,maxHp:1000,atk:100,def:20,shield:0});
  const hooks={round:1,cleanse:()=>[],record:event=>events.push(plain(event)),changeRage:(u,n)=>{const old=u.rage;u.rage=Math.max(0,Math.min(100,u.rage+n));return u.rage-old;},rescue:()=>false};
  const H={normalTarget:(u,foes)=>foes[0],effectiveAttack:u=>u.atk,impact:(u,hit)=>({uid:u.uid,...hit}),damage:()=>{throw Error('unexpected derived attack');}};
  ctx.FrostEquipment.extend(hooks,[a],[[e,e2]],()=>.99,H);
  const setBonus=(u,bonus,kind='gem')=>{u.equipment||={bonus:{},gem:{bonus:{}},chip:{bonus:{}},curio:{bonus:{}},loadout:{},state:{burns:[],once:{},uses:{},hits:0,roundHits:0,actions:0,armor:0,crits:0},gaps:[]};u.equipment[kind].bonus={...bonus};u.equipment.bonus={...u.equipment.gem.bonus,...u.equipment.chip.bonus};};
  return {ctx,hooks,a,e,e2,events,setBonus};
}
for(const name of ['tower','migration']){
  test(`${name}: direct hits cut existing shields once per target and reject passive/periodic damage`,()=>{
    const {hooks,a,e,e2,setBonus}=fixture(name);setBonus(a,{shield_strip:100,shield_cut:100,heal_cut:100,counter_cut:100});e.shield=e2.shield=500;
    for(const option of [{passive:true},{periodic:true},{equipmentDerived:true}])assert.equal(hooks.equipmentBeforeHit(a,e,option),0);
    assert.equal(hooks.equipmentBeforeHit(a,e,{}),200);assert.equal(e.shield,300);
    assert.equal(e.healCut,80);assert.equal(e.shieldCut,80);assert.equal(e.counterCut,70);
    assert.equal(hooks.equipmentBeforeHit(a,e,{}),0);assert.equal(e.shield,300);
    assert.equal(hooks.equipmentBeforeHit(a,e2,{}),200,'AOE can affect a different enemy');
    assert.equal(hooks.equipmentBeforeHit(a,a,{}),0,'no friendly fire');
  });
  test(`${name}: received healing uses strongest wound/burn and shield support honors cuts`,()=>{
    const {hooks,a,e,setBonus}=fixture(name);setBonus(a,{});setBonus(e,{});
    e.equipment.state.burns=[{healBlock:30}];hooks.equipmentCut(e,'heal_cut',50,2);hooks.equipmentCut(e,'shield_cut',40,2);
    assert.equal(hooks.healingMultiplier(a,e),.5);assert.equal(hooks.adjustShieldAmount(a,e,100),60);
    e.equipment.state.burns[0].healBlock=100;assert(Math.abs(hooks.healingMultiplier(a,e)-.2)<1e-9);
  });
  test(`${name}: immunity, one-at-a-time cleanse, duration and weaker refresh`,()=>{
    const {hooks,a,e,setBonus}=fixture(name);setBonus(e,{debuff_immune:100},'chip');e.shield=500;
    assert.equal(hooks.equipmentCut(e,'heal_cut',80),false);assert.equal(hooks.equipmentStrip(e,40),0);
    setBonus(e,{},'chip');hooks.equipmentCut(e,'heal_cut',60,2);hooks.equipmentCut(e,'shield_cut',40,2);
    hooks.round=2;hooks.startRound();assert.equal(e.healCutT,1);
    hooks.equipmentCut(e,'heal_cut',20,3);assert.equal(e.healCutT,1);
    assert.deepEqual(plain(hooks.cleanse(e,1)),['heal_cut']);assert.equal(e.shieldCutT,1);
    hooks.round=3;hooks.startRound();assert.equal(e.shieldCutT,0);assert.equal(hooks.adjustShieldAmount(a,e,100),100);
  });
  test(`${name}: suppressed equipment counter and broken-shield reflection cause less actual HP loss`,()=>{
    const {hooks,a,e,events,setBonus}=fixture(name);setBonus(a,{});setBonus(e,{counter:100,broken_counter:10},'chip');hooks.equipmentCut(e,'counter_cut',50,2);
    hooks.afterDamage(a,e,{damage:20,absorbed:1},{});hooks.flush();
    assert.equal(a.hp,440);assert.equal(events.find(x=>x.skill_name==='装备反震').targets[0].damage,60);
  });
  test(`${name}: awakened curios select foes, pay their cost and trigger once per round`,()=>{
    const {hooks,a,e,e2,events}=fixture(name,{curio:{template:'05',quality:'galaxy',level:1,rank:1,modules:[],open:true}});
    e.shield=200;e2.shield=500;a.rage=50;
    hooks.afterAction(a,{skill:true});hooks.flush();
    assert.equal(e.shield,200);assert(e2.shield<500);assert(e2.shieldCut>0);assert.equal(a.shieldCut||0,0);assert(a.rage<50);
    assert(events.some(x=>x.targets.some(t=>t.shield_removed>0&&t.uid==='e1')));
    const current=e2.shield;hooks.afterAction(a,{skill:true});hooks.flush();assert.equal(e2.shield,current);
  });
  test(`${name}: equipment regeneration and rescue shields honor cuts without weakening rescue HP`,()=>{
    const {hooks,a,e,setBonus}=fixture(name);setBonus(a,{regen:10,round_shield:10,immortal:20});
    hooks.equipmentCut(a,'heal_cut',50,2);hooks.equipmentCut(a,'shield_cut',50,2);
    hooks.round=2;hooks.startRound();assert.equal(a.hp,550);assert.equal(a.shield,50);
    a.hp=0;assert.equal(hooks.rescue(a),true);assert.equal(a.hp,1);assert.equal(a.shield,150);
  });
}
test('catalogs and embedded runtime are identical and new loadouts produce real bonuses',()=>{
  const {ctx}=fixture();
  for(const name of ['tower','migration']){
    const scope=vm.createContext({});vm.runInContext(bundles[name].scripts[10],scope);
    for(const [kind,file]of [['gems','gems'],['chips','chips_v4'],['curios','curios']])assert.deepEqual(plain(scope.FrostEquipmentCatalog[kind]),JSON.parse(read(`backend/model/catalogs/gacha_${file}.json`)));
    assert.equal(bundles[name].scripts.at(-1).replace(/\r\n/g,'\n'),read('backend/runtime/equipment-counterplay.js').replace(/\r\n/g,'\n'));
  }
  for(const [family,tendency,key]of [['cinder','cinder_breach','shield_cut'],['nightprism','nightprism_wither','heal_cut'],['stormglass','stormglass_hush','counter_cut']]){
    const row=ctx.FrostEquipmentRules.normalize({ally:{0:{gems:[{family,tendency,quality:'purple',level:1,rank:1,rolls:[]}]}}}).ally[0];
    assert(ctx.FrostEquipmentRules.ledger(row,{}).bonus[key]>0);
  }
  for(const [family,program,key]of [['nova','nova_4','shield_strip'],['melt','melt_4','heal_cut'],['dash','dash_4','counter_cut']]){
    const row=ctx.FrostEquipmentRules.normalize({ally:{0:{chips:[{family,program,quality:'purple',level:1,rank:1,modules:[],frequencies:[]}]}}}).ally[0];
    assert(ctx.FrostEquipmentRules.ledger(row,{}).bonus[key]>0);
  }
  for(const kind of ['gems','chips']){
    const raw=kind==='gems'?{family:'ruby',tendency:'blaze',rolls:[]}:{family:'edge',program:'edge_1',modules:[],frequencies:[]};
    const row=ctx.FrostEquipmentRules.normalize({ally:{0:{[kind]:Array(kind==='gems'?9:6).fill({...raw,quality:'red',level:150,rank:60})}}}).ally[0];
    const bonus=ctx.FrostEquipmentRules.ledger(row,{}).bonus;
    assert(Object.entries(bonus).every(([k,v])=>Number.isFinite(v)&&(!v||['hp','atk','def','defense','cr','cd','spd'].includes(k))));
  }
});
test('workshop descriptions and replay expose counterplay values without loading images',()=>{
  const profile=Object.fromEntries(['gems','chips_v4','curios'].map(k=>[k,JSON.parse(read(`backend/model/catalogs/gacha_${k}.json`))]));
  const scope=vm.createContext({Store:{profile},esc:String,document:{addEventListener(){}},window:{addEventListener(){}}});
  for(const file of ['gems','chips-v4','curios'])vm.runInContext(read(`frontend/js/features/progression/${file}.js`),scope);
  assert.match(scope.gemEffectText({shield_strip:20,heal_cut:30}),/削除当前护盾 \+20%.*受治疗 \+30%/);
  assert.match(scope.chipText({counter_cut:50}),/反伤 \+50%/);
  assert.match(scope.curioEffectText(profile.curios.templates['12'].effects.at(-1)),/敌方生命比例最低者.*治疗与吸血降低25%/);
  vm.runInContext(read('frontend/js/features/battle/battle.js'),scope);
  // Status text is a pure renderer; no image or network APIs exist in this VM.
  const status=vm.runInContext('unitStatusMarkup({healCut:40,healCutT:2,shieldCut:30,shieldCutT:1,counterCut:50,counterCutT:2})',scope);
  assert.match(status,/减疗40%/);assert.match(status,/抑盾30%/);assert.match(status,/消震50%/);
});

for(const name of ['tower','migration'])test(`${name}: exact server bootstrap carries new loadouts through damage and replay snapshots`,()=>{
  const {spawnSync}=require('node:child_process');
  const go=read(name==='tower'?'backend/model/gacha_tower_runtime.go':'backend/model/gacha_migration.go');
  const bootstrap=go.match(new RegExp(`const ${name==='tower'?'tower':'migration'}NodeBootstrap\\s*=\\s*\x60([^\x60]+)\x60`))[1];
  const team=['c01','c02','c03','c04','c05','c06'];
  const unit=(girlId,slot,enemy=false)=>({girlId,slot,level:60,hp:50000,maxHp:50000,atk:1400,spAtk:1300,def:600,spDef:500,spd:enemy?80:200,cr:0,cd:0,ehr:0,res:10,rage:0,shield:10000,img:'assets/test.webp'});
  const loadout={gems:[['cinder','cinder_breach'],['nightprism','nightprism_wither'],['stormglass','stormglass_hush']].map(([family,tendency])=>({family,tendency,quality:'purple',level:1,rank:1,rolls:[]})),chips:[{family:'melt',program:'melt_4',quality:'purple',level:1,rank:1,frequencies:[],modules:[]}]};
  const request={team,seed:196613,environment:'daylight',starRound:20,floor:1,blessing:'edge',path:['blade'],equipment:{ally:Object.fromEntries(team.map((_,slot)=>[slot,loadout]))},nativeUnits:team.map((id,slot)=>({star:8,unit:unit(id,slot)}))};
  if(name==='migration'){
    const catalog=JSON.parse(read('backend/model/catalogs/gacha_migration.json'));
    request.enemies=catalog.chapters[0].nodes.v5n2.team.map((id,slot)=>({star:8,unit:unit(id,slot,true)}));
  }
  const result=spawnSync(process.execPath,['--v8-pool-size=1','--max-old-space-size=256','-e',bootstrap],{input:JSON.stringify({scripts:bundles[name].scripts,request}),encoding:'utf8',timeout:25000,maxBuffer:32*1024*1024});
  assert.equal(result.status,0,result.stderr+String(result.error||'')+' signal='+result.signal);
  const report=JSON.parse(result.stdout),snapshots=report.events.flatMap(e=>e.units||[]);
  for(const key of ['healCut','shieldCut','counterCut'])assert(snapshots.some(u=>u[key]>0),key+' never reached a saved report');
  if(name==='migration')assert(report.events.some(e=>e.targets?.some(h=>h.shield_removed>0)),'shield strip missing from actual damage events');
  for(const e of report.events){for(const h of e.targets||[])if(h.shield_removed!==undefined)assert(Number.isInteger(h.shield_removed)&&h.shield_removed>=0);for(const u of e.units||[])for(const key of ['healCut','healCutT','shieldCut','shieldCutT','counterCut','counterCutT'])if(u[key]!==undefined)assert(Number.isInteger(u[key]),key);}
});
