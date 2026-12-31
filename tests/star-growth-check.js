const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const read=p=>fs.readFileSync(p,'utf8'),config=name=>JSON.parse(read(`backend/model/catalogs/gacha_${name}.json`));
const plain=value=>JSON.parse(JSON.stringify(value));
function runtime(){
  const bundle=config('battle_runtime'),h={console:{log(){},warn(){},error(){}},addEventListener(){}};
  h.window=h;h.globalThis=h;vm.createContext(h);for(const s of bundle.scripts)vm.runInContext(s,h);return h;
}
test('star previews use card-specific unlocks and do not multiply training or discount prices',()=>{
  const h={Store:{profile:{cultivation:config('cultivation'),training:config('training')}},GIRLS:[...config('catalog').GIRLS,{id:'test-sr',rarity:'SR',initialStars:3}],SAVE:{girls:{xs039:{star:12,level:150},c01:{star:1,level:30}},mats:{},gold:10000},reformUI:()=>true,reformBreakSteps:()=>0};
  h.GIRLS_BY_ID = new Map(h.GIRLS.map(g=>[g.id,g]));
  vm.createContext(h);
  const data=read('frontend/js/data/data.js'),start=data.indexOf('function cultivationRules()'),end=data.indexOf('function individualBonuses(',start);
  vm.runInContext(data.slice(start,end)+read('frontend/js/features/progression/training.js')+read('frontend/js/features/progression/experience.js'),h);
  const f=h.starGrowthFactors('xs039');assert.equal(f.radiance,1);assert.equal(f.omega,0);assert.equal(f.effective,0);assert.equal(f.tier,0);
  assert.equal(f.bonuses.spAtk,20);
  assert.deepEqual(plain(h.starGrowthFactors('c01',{star:2}).bonuses),{spAtk:5});
  assert.deepEqual(plain(h.starGrowthFactors('c07',{star:4}).bonuses),{hp:6});
  assert.deepEqual(plain(h.starGrowthFactors('c13',{star:3}).bonuses),{atk:6});
  assert.deepEqual(plain(h.starGrowthFactors('c14',{star:3}).bonuses),{ehr:5});
  for (const card of config('catalog').GIRLS) {
    const route=h.Store.profile.cultivation.star_growth.routes[card.id];
    assert.equal(h.primaryStarBonus(card.id,12-route.length),0);
    if(route.length) assert.equal(h.primaryStarBonus(card.id,12),12);
  }
  assert.deepEqual([0,6,7,35].map(n=>h.primaryAwakeningBonus(n,7)),[0,2.4,4,20]);
  const quote=h.trainingQuote('xs039'),cost=h.Store.profile.training.break_cost;
  assert.equal(quote.breakGold,cost.gold_base);assert.equal(quote.breakInk,cost.ink_base);
  assert.equal(quote.gain.max,quote.gain.raw-1);
  const srFactors=h.starGrowthFactors('test-sr',{star:3});
  const {effort_stages,effort_materials}=h.Store.profile.training;
  const effort=h.effortGainBounds(effort_stages.find(stage=>stage.gain===200),effort_materials.find(item=>item.id==='effort_stone'),srFactors.effort);
  assert.deepEqual(plain(effort),{raw:200,min:100,max:199});
  const book={xp:100};assert.equal(h.upgradeMaterialXP(h.SAVE.girls.xs039,book),100);
  const s=h.trainingSkillValues({id:'xs039',skills:{normal:{mult:1}}},h.SAVE.girls.xs039,'normal',1,h.Store.profile.training.skill_pool);
  assert.equal(s[1][1],'100.5%');
  assert.equal(h.starGrowthFactors('c01').radiance,1);
});
test('embedded equipment scales individual effects, preserves all set increments, counts and costs',()=>{
  const h=runtime(),R=h.FrostEquipmentRules;
  const raw={ally:{0:{chips:[{family:'edge',quality:'red',level:150,rank:60},{family:'edge',quality:'red',level:150,rank:60}],gems:[{family:'ruby',quality:'red',level:150,rank:60},{family:'ruby',quality:'red',level:150,rank:60},{family:'ruby',quality:'red',level:150,rank:60}],curio:{template:'01',quality:'red',level:150,rank:60}}}};
  const base=R.normalize(raw).ally[0],grown=R.normalize({ally:{0:{...raw.ally[0],starGrowth:{b:2.824,cap:1.3}}}}).ally[0];
  const a=R.ledger(base),b=R.ledger(grown),item=R.gemItem(base.gems[0]);
  assert.equal(b.gem.flat.atk,a.gem.flat.atk*2.824);
  assert(Math.abs((b.gem.bonus.atk-a.gem.bonus.atk)-3*(item.bonus.atk||0)*1.824)<1e-9,'set strength must stay at catalog value');
  assert.deepEqual(plain(a.chip.sets),plain(b.chip.sets));
  assert.equal(b.curio.flat.hp,a.curio.flat.hp*2.824);
  assert.throws(()=>R.normalize({ally:{0:{starGrowth:{b:2,cap:2}}}}));
});
test('combat consumes expanded speed, leech and reduction caps without rescaling native stats',()=>{
  const h=runtime(),u={uid:'a0',side:'ally',slot:0,initialSlot:0,hp:500,maxHp:1000,atk:100,def:100,spd:100,rage:0,shield:0,alive:true},t={...u,uid:'e0',side:'enemy',hp:1000};
  h.FrostEquipment.prepare([u],{ally:{0:{starGrowth:{b:2.824,cap:1.3}}}});
  u.hp=500;u.native={lifeSteal:.25};u.equipment.bonus.first_speed=100;u.equipment.bonus.leech=10;u.equipment.bonus.crit_leech=8;u.equipment.bonus.reduction=100;
  const H={impact:(u,extra)=>({uid:u.uid,...extra}),normalTarget:()=>t,effectiveAttack:()=>100};
  const ctx=h.FrostEquipment.extend({round:1,speed:u=>u.spd,cleanse:()=>[]},[u],[[t]],()=>.5,H);
  assert.equal(ctx.speed(u),178);assert(Math.abs(ctx.adjustDamage(t,u,100,{skill:false},false)-41.5)<1e-9);
  ctx.afterDamage(u,t,{damage:100,absorbed:0,crit:true},{passive:true});assert.equal(u.hp,539);
});
test('a server battle applies cultivation life steal only once at the expanded cap',()=>{
  const h=runtime();
  function row(girlId,side,hp,spd){
    const {name,img,elem,atkType}=h.FrostRoster.getCard(girlId);
    const uid=side==='ally'?'a0':'e0';
    return {star:12,healBoost:1,equipment:{},unit:{uid,girlId,slot:0,side,name,img,elem,atkType,level:1,hp,maxHp:1000,atk:100,def:0,spd,cr:0,cd:0,rage:0,shield:0,alive:true}};
  }
  const attacker=row('c01','ally',500,200),defender=row('c02','enemy',1000,100);
  attacker.starGrowth=attacker.equipment.starGrowth={b:2.824,cap:1.3};
  attacker.lifeSteal=.45;
  const {report}=h.FrostNativeBattle.simulate({allies:[attacker],waves:[[defender]],roundLimit:1,starRound:1,pvp:true,seed:196613});
  const hits=report.events.filter(event=>event.src==='a0').flatMap(event=>event.targets);
  const damage=hits.reduce((total,hit)=>total+hit.damage,0);
  const healing=hits.reduce((total,hit)=>total+hit.heal+(hit.self_heal||0),0);
  assert(damage>0);
  assert.equal(healing,Math.round(damage*.39));
});
test('shared battle runtime retains valid hashes and uses configured enemy growth',()=>{
  const b=config('battle_runtime');assert.deepEqual(b.scriptHashes,b.scripts.map(s=>crypto.createHash('sha256').update(s).digest('hex')));
  const h=runtime(),card=h.FrostRoster.getCard('xs039'),p={level:150,star:12,steps:28,effort:33000,gear:30,nodes:6};
  const rules=config('cultivation').star_growth,base=h.FrostStarGrowth.stats(card,{...p,star:5},rules),next=h.FrostStarGrowth.stats(card,p,rules);
  for(const key of ['hp','spAtk','spDef','spd','res'])assert(next[key]>base[key],key);
  for(const key of ['atk','def'])assert.equal(next[key],base[key]);
});
