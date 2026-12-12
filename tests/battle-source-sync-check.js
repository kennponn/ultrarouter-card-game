const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8'),plain=v=>JSON.parse(JSON.stringify(v));
const bundle=JSON.parse(read('backend/model/catalogs/gacha_migration_runtime.json'));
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
test('all 271 cards are playable and use the source combat definitions',()=>{
  const h=context(),catalog=JSON.parse(read('backend/model/catalogs/gacha_catalog.json'));
  assert.equal(catalog.GIRLS.length,271);assert.equal(h.STARFROST_CARD_CATALOG.cards.length,271);
  for(const c of catalog.GIRLS){const source=h.STARFROST_CARD_CATALOG.cards.find(x=>x.id===c.id);assert(source,c.id);for(const k of ['base','skills','combatProfile','battleEdition','role','statProfile','initialStars'])assert.deepEqual(c[k],plain(source[k]??null)??undefined,`${c.id}.${k}`);assert.notEqual(c.availability,'preview');}
});
test('every card executes on both sides with its original mechanics and replay-safe final state',()=>{
  const h=context();
  for(const c of h.FrostRoster.cards){
    const id=c.id,allies=[row(h,id,0),row(h,'c06',1)],foes=[row(h,'c24',0,'enemy'),row(h,id,1,'enemy')];
    if(id==='c06')allies[1]=row(h,'c12',1);if(id==='c24')foes[0]=row(h,'c12',0,'enemy');
    try{const r=h.FrostNativeBattle.simulate(request(allies,foes));valid(r);assert(r.report.events.some(e=>e.kind==='action'&&e.src==='a0'),id+' never acted');}
    catch(error){throw new Error(id+': '+error.stack);}
  }
});
test('multi-wave combat preserves ally state and uses authoritative native stats',()=>{
  const h=context(),a=row(h,'xs078',0,'ally',{atk:9000,spAtk:18000,maxHp:900000,hp:600000}),e=row(h,'c01',0,'enemy',{hp:100,maxHp:100});
  const r=h.FrostNativeBattle.simulate(request([a],[e],{pvp:false,waves:[[e],[e],[e]]}));valid(r);assert.equal(r.report.waves.length,3);assert(r.report.win);assert.equal(r.report.allies[0].hp,600000);assert.equal(r.report.allies[0].spAtk,18000);assert.equal(r.report.events.filter(e=>e.kind==='wave').length,3);assert.equal(r.final.length,4);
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
  const r=spawnSync(process.execPath,['--v8-pool-size=1','--max-old-space-size=256','-e',bootstrap],{input:JSON.stringify({scripts:bundle.scripts,request:input}),encoding:'utf8',timeout:25000,maxBuffer:32*1024*1024});assert.equal(r.status,0,r.stderr);valid(JSON.parse(r.stdout));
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
    const a=row(h,'c19',0,'ally',{awakening:2,branch,spd:300}), e=row(h,'c06',0,'enemy',{hp:90000,maxHp:90000});
    a.skills={normal:{mult:1},skill:{name:'破甲斩',mult:3,target:'enemy',defBreak:30,defBreakTurns:3}};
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
