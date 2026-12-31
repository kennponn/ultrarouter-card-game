'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{spawnSync}=require('node:child_process'),{JSDOM}=require('jsdom');
const read=p=>fs.readFileSync(p,'utf8'),catalog=JSON.parse(read('backend/model/catalogs/gacha_migration.json'));
test('bell guards, roles, rage, control and targeting use the actual server worker',()=>{
  const h={console,addEventListener(){}};h.window=h;h.globalThis=h;vm.createContext(h);
  for(const source of JSON.parse(read('backend/model/catalogs/gacha_battle_runtime.json')).scripts)vm.runInContext(source,h);
  const templates=JSON.parse(read('backend/model/catalogs/gacha_catalog.json')).ENEMY_TPL;
  const unit=(slot,side='ally')=>({slot,side,uid:side[0]+slot,girlId:'',hp:8000,maxHp:10000,atk:100,def:0,spd:100,cr:0,cd:0,ehr:0,res:0,level:80,rage:50,shield:0,alive:true});
  function play(id,overrides={},extra={}){
    const enemy=(key,slot)=>{
      const t=templates.find(v=>v.id===key);
      return {bellUnit:key,bellSkill:t.skillName,healBoost:1,unit:{...unit(slot,'enemy'),name:t.name,img:t.img,boss:t.boss,spd:slot===1?400:10,rage:slot===1?100:0}};
    };
    const first=enemy(id,1);Object.assign(first.unit,overrides);
    const allies=[{unit:unit(0)},{unit:{...unit(4),hp:3000,rage:80}}];
    const waves=[[first,enemy(first.unit.boss?'wolf':'hart',0),enemy('mage',2)]];
    return h.FrostNativeBattle.simulate({allies,waves,seed:77,starRound:8,roundLimit:1,...extra}).report.events.find(e=>e.kind==='action'&&e.src==='e1');
  }
  const cast=id=>{
    const e=play(id);assert.equal(e.skill_key,'bell-'+id);assert.equal(e.skill_name,templates.find(v=>v.id===id).skillName);
    assert.equal(e.units.find(u=>u.uid==='e1').rage,0);return e.targets;
  };
  assert.equal(cast('wolf')[0].uid,'a4');assert.equal(cast('mage')[0].rage_delta,-25);
  assert.equal(cast('golem').filter(t=>t.shield===1200).length,2);
  assert.equal(cast('hart').find(t=>t.heal).heal,1000);
  assert.equal(cast('siren').filter(t=>t.shield===2000).length,2);
  const hammer=cast('kiln');assert.equal(hammer.length,1);assert.equal(hammer[0].uid,'a0');
  assert.equal(cast('abyss-lord')[0].rage_delta,-20);
  assert(play('abyss-lord',{hp:5000}).targets[0].damage>play('abyss-lord').targets[0].damage);
  assert(!play('kiln',{silenceT:1}).skill);assert(!play('kiln',{}, {pvp:true}).skill);
});
test('bell phase barrier, two movesets and new courts execute in the embedded worker',()=>{
  const h={console,addEventListener(){}};h.window=h;vm.createContext(h);
  for(const script of JSON.parse(read('backend/model/catalogs/gacha_battle_runtime.json')).scripts)vm.runInContext(script,h);
  const roster=JSON.parse(read('backend/model/catalogs/gacha_catalog.json')).ENEMY_TPL;
  function fight(id,enemy={},front={},back={},opts={}) {
    const unit={girlId:'',elem:'star',hp:20000,maxHp:20000,atk:100,def:0,spd:80,cr:0,cd:0,ehr:0,res:0,level:40,rage:35,shield:0,alive:true};
    const t=roster.find(entry=>entry.id===id);
    const allies=[{unit:{...unit,side:'ally',uid:'a0',slot:0,...front}},{unit:{...unit,side:'ally',uid:'a3',slot:3,rage:75,...back}}];
    const foe={bellUnit:id,bellSkill:t.skillName,bellNormal:t.normalName,bellPhase:t.phase,healBoost:1,
      unit:{...unit,slot:4,side:'enemy',uid:'e4',name:t.name,img:t.img,boss:t.boss,spd:150,rage:100,...enemy}};
    return h.FrostNativeBattle.simulate({allies,waves:[[foe]],roundLimit:1,starRound:8,seed:73,...opts}).report.events;
  }
  const cast=(...args)=>fight(...args).find(e=>e.kind==='action'&&e.src==='e4');
  const miye='abyss-lord';
  const needle=cast(miye,{rage:0});
  assert.equal(needle.skill_key,'bell-needle');assert.equal(needle.targets[0].rage_delta,-10);
  const first=cast(miye);assert.equal(first.skill_key,'bell-abyss-lord');assert.equal(first.targets[0].rage_delta,-20);
  const events=fight(miye,{rage:0},{spd:230,atk:100000},{},{roundLimit:2});
  const changes=events.filter(e=>e.skill_key==='bell-unwind');assert.equal(changes.length,1);
  const phase=changes[0],state=e=>e.units.find(u=>u.uid==='e4');
  assert.equal(state(phase).hp,10000);assert.equal(state(phase).rage,100);assert.equal(state(phase).shield,2400);
  assert.equal(state(phase).identity.bellPhase,2);assert.equal(phase.variant,'fracture');
  const still=events.find(e=>e.skill_key==='bell-stillness');assert.equal(still.skill_name,'万籁止时');
  assert.equal(still.targets.length,2);assert(!still.targets.some(t=>t.rage_delta));
  assert.equal(still.units.find(u=>u.uid==='a0').silenceT,1);
  assert.equal(state(events.at(-1)).alive,false);
  const combo=fight(miye,{shield:2000},{girlId:'c11',spd:230,rage:100,atk:100000});
  const punch=combo.find(e=>e.kind==='action'&&e.src==='a0');
  assert.equal(punch.skill_name,'烈焰连击');
  assert.equal(punch.targets.reduce((n,hit)=>n+hit.damage,0),10000);
  assert.equal(state(punch).hp,10000);assert.equal(state(punch).shield,0);
  assert.equal(combo.filter(e=>e.skill_key==='bell-unwind').length,1);
  const fast=fight(miye,{},{spd:250,atk:100000},{spd:230,atk:100000});
  assert.deepEqual(Array.from(fast.filter(e=>e.kind==='action'),e=>e.src),['a0','e4','a3']);
  assert.equal(fast.find(e=>e.src==='e4'&&e.kind==='action').skill_key,'bell-stillness');
  const late=fight(miye,{},{spd:120,atk:100000},{spd:110});
  assert.equal(late.filter(e=>e.kind==='action'&&e.src==='e4').length,1);
  assert.equal(cast(miye,{silenceT:1},{spd:230,atk:100000}).skill_key,'bell-split');
  const burn=fight(miye,{hp:10100,dot:15000,dotT:2});
  assert.equal(burn.find(e=>e.kind==='ailment').targets[0].damage,100);
  assert.equal(burn.find(e=>e.kind==='action').skill_key,'bell-stillness');
  const split=fight(miye,{hp:10000},{},{},{roundLimit:3}).find(e=>e.skill_key==='bell-split');
  assert.equal(split.targets.length,2);assert.equal(split.targets[0].uid,split.targets[1].uid);
  assert(!fight(miye,{hp:10000},{},{},{pvp:true}).some(e=>e.skill_key.startsWith('bell-')));
  const wisp=cast('lantern-wisp',{hp:9000});assert.equal(wisp.targets[0].heal,2000);assert.equal(wisp.targets[1].shield,1600);
  assert.equal(cast('cinder').units.find(u=>u.uid==='a0').defBreak,25);
  assert.equal(cast('reef').units.find(u=>u.uid==='a0').slow,20);
  const moth=cast('moth-queen',{},{},{shield:1135});assert.equal(moth.targets.length,1);assert.equal(moth.targets[0].uid,'a3');assert.equal(moth.targets[0].shield_removed,500);
  assert.equal(cast('quill',{},{shield:1135}).targets[0].shield_removed,400);
  const whale=cast('frost-whale',{},{slow:20,slowT:1});assert.equal(whale.targets[0].damage,160);assert.equal(whale.targets[1].damage,110);
  assert.equal(cast('eclipse-colossus',{hp:9000}).targets[0].damage,145);
});
test('Lv105 onward has eight story stages, with six unique monsters and ranked dual bosses at each finale',()=>{
  const ids=new Set();let bosses=0;
  for(const [i,c]of catalog.chapters.entries()){
    assert.equal(c.id,`c${i+5}`);assert.equal(c.level,60+i*5);
    const count=c.level>=105?8:3;
    assert.equal(Object.keys(c.nodes).length,count+5);
    assert.equal(c.routes.story.length,count);
    const groups=new Set();
    c.routes.story.forEach((name,index)=>{
      const node=c.nodes[`v${i+5}s${index+1}`];
      assert.equal(node.name,name);assert.equal(!!node.boss,index===count-1);
      groups.add(node.team.join());
    });
    assert.equal(groups.size,count);
    assert(['daylight','wetland','night','open'].includes(c.environment),c.environment);
    for(const [id,n]of Object.entries(c.nodes)){
      assert(!ids.has(id));ids.add(id);assert.equal(new Set(n.team).size,6);assert(n.description.length>10);
      assert(n.level>=c.level&&n.level<=150);
      for(const m of n.team){assert(catalog.monsters[m]);assert(!['m002','m003','m031','m058'].includes(m),'Do not issue monsters with known native-card bridge gaps');}
      if(n.boss){bosses++;assert.equal(n.team[1],n.boss);assert.equal(n.team[4],n.deputy);assert.notEqual(n.boss,n.deputy);assert(catalog.monsters[n.boss].rank<catalog.monsters[n.deputy].rank);}
    }
    if(i)assert(c.bossRank<catalog.chapters[i-1].bossRank);
  }
  assert.equal(ids.size,202);assert.equal(bosses,57);
  const h={};vm.runInNewContext(read('frontend/js/data/migration.js'),h);
  const display=JSON.parse(JSON.stringify(h.MigrationCatalog));
  const {monsters,...book}=catalog;
  const {monsters:visible,...browserBook}=display;
  assert.deepEqual(browserBook,book);
  assert.deepEqual(Object.keys(visible),Object.keys(monsters));
  for(const [id,m] of Object.entries(monsters)){
    const active=m.skills.find(s=>s.type==='主动') || m.skills.find(s=>s.type==='普攻');
    const skills=active?[{name:active.name,type:active.type,description:active.description||active.text}]:[];
    assert.deepEqual(visible[id],{id,name:m.name,portrait:m.portrait,rank:m.rank,mechanic:m.mechanic,skills});
  }
});
test('every used portrait and skill sequence resolves without loading any image',()=>{
  const h={};h.window=h;vm.runInNewContext(read('frontend/js/data/monster-sequences.js'),h);
  const used=new Set(catalog.chapters.flatMap(c=>Object.values(c.nodes).flatMap(n=>n.team)));
  for(const id of used){const m=catalog.monsters[id],seq=h.FrostMonsterSequences[id];assert(fs.existsSync(m.portrait),m.portrait);assert(fs.existsSync(seq.file),seq.file);for(const sk of m.skills.filter(s=>['普攻','主动'].includes(s.type))){assert(seq.tracks[sk.id],sk.id);assert(seq.tracks[sk.id].frames>1);}}
  assert(fs.existsSync(catalog.atlas));
  for(const c of catalog.chapters)assert(fs.existsSync(c.image),c.image);
});
test('campaign subprocess produces typed six-unit replay with real monster skill keys (functional smoke, no balance assertions)',()=>{
  const bundle=JSON.parse(read('backend/model/catalogs/gacha_battle_runtime.json')),go=read('backend/model/gacha_battle_runtime.go');
  const bootstrap=go.match(/const battleNodeBootstrap\s*=\s*`([^`]+)`/)[1];
  const team=['c01','c02','c03','c04','c05','c06'],node=catalog.chapters[0].nodes.v5n2;
  const unit=(girlId,slot,enemy=false)=>({girlId,slot,level:60,hp:50000,maxHp:50000,atk:1400,spAtk:1300,def:600,spDef:500,spd:100+slot,cr:0,cd:0,ehr:0,res:10,rage:0,shield:0,img:enemy?catalog.monsters[girlId].portrait:'assets/test.webp',monsterId:enemy?girlId:'',boss:enemy&&[1,4].includes(slot),bossRole:enemy?(slot===1?'main':slot===4?'deputy':''):''});
  const request={team,seed:196613,environment:'daylight',starRound:20,equipment:{},nativeUnits:team.map((id,slot)=>({star:8,unit:unit(id,slot)})),enemies:node.team.map((id,slot)=>({star:8,unit:unit(id,slot,true)}))};
  const result=spawnSync(process.execPath,['--v8-pool-size=1','--max-old-space-size=256','-e',bootstrap,'migration'],{input:JSON.stringify({scripts:bundle.scripts,request}),encoding:'utf8',timeout:25000,maxBuffer:32*1024*1024});
  assert.equal(result.status,0,result.stderr);const report=JSON.parse(result.stdout);
  assert.equal(report.version,2);assert.equal(report.waves.length,1);assert.equal(report.waves[0].length,6);assert.equal(report.waves[0].filter(u=>u.boss).length,2);assert.equal(report.total_n,6);
  assert(report.events.some(e=>/^m\d+-s\d+$/.test(e.skill_key||'')),'monster abilities were not executed');
  for(const u of [...report.allies,...report.waves[0]])for(const k of ['level','hp','maxHp','atk','spAtk','def','spDef','spd','rage','shield'])assert(Number.isInteger(u[k]),`${u.name}.${k}`);
  for(const e of report.events)for(const hit of e.targets||[])for(const k of ['damage','heal','shield','absorbed','hp_set','rage_delta'])if(hit[k]!==undefined)assert(Number.isInteger(hit[k]),k);
  assert(report.events.some(e=>e.units.some(u=>u.monsterStates?.length)),'monster statuses missing');
});
test('maps, dual portraits, enemy details and frame metadata work with image loading disabled',t=>{
  const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});t.after(()=>dom.window.close());const w=dom.window;
  for(const f of ['frontend/js/data/migration.js','frontend/js/data/monster-sequences.js','frontend/js/features/voyage/migration-ui.js','frontend/js/features/voyage/voyage-map.js','frontend/js/features/battle/monster-motion.js'])w.eval(read(f));
  const c=catalog.chapters[18],n=c.nodes.v23n2,point={...n,id:'v23n2',mapChapter:c.id,monsterTeam:n.team,mainBoss:n.boss,subBoss:n.deputy};
  const roster=w.MigrationUI.enemies(point);assert.equal(roster.length,6);assert.equal(roster[1].role,'正 Boss');assert.equal(roster[4].role,'副 Boss');
  for(const layout of ['landscape','portrait','compact']){
    const html=w.VoyageMap.render({chapter:{id:c.id,region:22,number:23,name:c.name,migration:c},mode:{id:'nightmare'},layout,stages:[{...point,number:1,hasBoss:true,portrait:roster[1].img,deputyPortrait:roster[4].img}],selectedId:point.id,getGate:()=>({open:true}),getProgress:()=>({stars:0})});
    w.document.querySelector('main').innerHTML=html;assert(w.document.querySelector('.is-migration'));assert.equal(w.document.querySelectorAll('.voyage-node-duo img').length,2);assert.match(w.document.querySelector('.migration-journal').textContent,/百骸迁居录/);
  }
  const sheet=w.MonsterMotion.create(n.boss,n.boss+'-s1');assert(sheet);sheet.draw(900);assert(+sheet.node.dataset.frame>0);const frame=sheet.node.dataset.frame;sheet.draw(900);assert.equal(sheet.node.dataset.frame,frame);sheet.destroy();assert(!sheet.node.isConnected);
});
