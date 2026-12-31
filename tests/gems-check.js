const {scriptPath}=require('./helpers/game-source.cjs');
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const profile=Object.fromEntries(['equipment','items','cultivation','artifact_grades','gems'].map(k=>[k,JSON.parse(read(`backend/model/catalogs/gacha_${k}.json`))]));
const plain=x=>JSON.parse(JSON.stringify(x));
function fixture(){
  const own={star:5,level:40,sockets:3,gems:[],chips:[]},save={girls:{c01:own},squad:['c01'],mats:{gem_dust:999999},gem_inventory:{},chip_inventory:{}};
  const calls=[],inputs={},messages=[],store={profile,sessionEpoch:1,ready:()=>true,mutate:async(a,f)=>{calls.push([a,plain(f)]);return null;}},ctx=vm.createContext({Store:store,save,esc:String,window:{workshopConfirm:()=>true},toast:s=>messages.push(s),document:{querySelector:s=>inputs[s]||null,querySelectorAll:()=>[]}});
  const api=vm.runInContext(['data','atelier','workshop','gems','reform'].map(n=>read(scriptPath(n))).join('\n;\n')+`\n;SAVE=save;({gemIdentity,gemKey,gemTemplate,gemBonuses,gemFodder,gemRankCost,gemXPNeed,gemAction,gemSetLedger,artifactIdentity,artifactProgressKey,artifactGradeEffects,workshopItems,workshopSlotInfo,workshopRefinementInfo,workshopEquipment,atelierItemDetails,artifactFeedOptions,artifactFodderXP,setView(v){workshopView=v}})`,ctx);
  const view={id:'c01',tab:'gems',slot:1,item:'',epoch:1};api.setView(view);
  const gem=(family='ruby',quality='red',overrides={})=>({...plain(api.gemTemplate(family,quality)),...overrides});
  const equip=i=>{const key=api.gemKey(i);own.gems[0]=key;return key;};
  return {api,save,own,calls,inputs,messages,store,view,gem,equip};
}
test('gem rank consumes matching copies; dust balance cannot enable or fund promotion',async()=>{
  const f=fixture(),i=f.gem('ruby','red',{rank:3});f.equip(i);
  assert.equal(f.api.gemRankCost(i),2);
  let panel=f.api.workshopRefinementInfo(f.view,f.api.workshopSlotInfo(f.view));
  assert.match(panel,/gemAction\('rank'\)" disabled>升至4阶 · 同款宝石 ×2/);
  await f.api.gemAction('rank');assert.equal(f.calls.length,0);
  const fodder=f.api.gemKey(f.gem());f.save.gem_inventory[fodder]=2;f.save.mats.gem_dust=0;
  await f.api.gemAction('rank');assert.equal(f.calls.length,0,'rank never auto-selects inventory');
  f.view.rankMaterials={target:f.own.gems[0],slot:1,count:2,materials:{[fodder]:2}};
  const before=plain(f.save);panel=f.api.workshopRefinementInfo(f.view,f.api.workshopSlotInfo(f.view));
  assert.match(panel,/gemAction\('rank'\)" >升至4阶 · 同款宝石 ×2/);
  await f.api.gemAction('rank');
  assert.deepEqual(f.calls,[['gem2_rank',{girl_id:'c01',count:1,item_id:f.own.gems[0],materials:{[fodder]:2}}]]);
  assert.deepEqual(plain(f.save),before,'client submits intent without spending resources');
});
test('rank copies match identity and prefer blank copies while accepting any growth',()=>{
  const f=fixture();
  for(const i of [f.gem('jade'),f.gem('ruby','gold'),f.gem('ruby','red',{tendency:'keen'})])f.save.gem_inventory[f.api.gemKey(i)]=99;
  assert.equal(f.api.gemFodder('red','ruby',2,'blaze'),null);
  const a=f.api.gemKey(f.gem('ruby','red',{rolls:['guard','heal']})),b=f.api.gemKey(f.gem('ruby','red',{rolls:['leech','rage']}));
  f.save.gem_inventory[a]=1;f.save.gem_inventory[b]=1;
  assert.deepEqual(plain(f.api.gemFodder('red','ruby',2,'blaze')),{[a]:1,[b]:1});
  for(const growth of [{level:150,rank:60},{level:2},{rank:2},{xp:1}]){
    const trained=f.api.gemKey(f.gem('ruby','red',growth));f.save.gem_inventory[trained]=2;
    assert.deepEqual(plain(f.api.gemFodder('red','ruby',4,'blaze')),{[a]:1,[b]:1,[trained]:2});
    delete f.save.gem_inventory[trained];
  }
});
test('gem feeding submits other gems or gem stones and refuses chips and chip stones',async()=>{
  const f=fixture();f.equip(f.gem());
  const other=f.api.gemKey(f.gem('jade','blue',{level:20,rank:10,xp:3}));f.save.gem_inventory[other]=1;
  f.inputs['[data-gem-count]']={value:'1'};f.inputs['[data-gem-stone]']={value:other};
  const before=plain(f.save);await f.api.gemAction('feed');
  assert.equal(f.calls[0][0],'gem2_feed');assert.deepEqual(f.calls[0][1].materials,{[other]:1});assert.deepEqual(plain(f.save),before);
  const options=plain(f.api.artifactFeedOptions('gems'));assert.ok(options.find(o=>o.id===other&&o.xp>400));
  for(const key of ['chip_xp_1','edge_1','gem_dust']){f.save.mats[key]=2;f.inputs['[data-gem-stone]'].value=key;await f.api.gemAction('feed');}
  assert.equal(f.calls.length,1);
  f.save.mats.gem_xp_3=1;f.inputs['[data-gem-stone]'].value='gem_xp_3';await f.api.gemAction('feed');assert.deepEqual(f.calls[1][1].materials,{gem_xp_3:1});
});
test('equipped gems are excluded from the fodder inventory and maximum rank has no cost',async()=>{
  const f=fixture();f.equip(f.gem());
  assert.equal(f.api.gemFodder('red','ruby',1,'blaze'),null);
  const max=f.gem('ruby','red',{rank:60});f.equip(max);assert.equal(f.api.gemRankCost(max),0);
  await f.api.gemAction('rank');assert.equal(f.calls.length,0);
  assert.match(f.api.workshopRefinementInfo(f.view,f.api.workshopSlotInfo(f.view)),/gemAction\('rank'\)" disabled>阶位已满/);
});
test('fixed growth matches specified white/red/stellar levels and stored keys preserve properties',()=>{
  const f=fixture();
  for(const [quality,want] of [['white',337],['red',5269],['stellar',9906]]){
    const i=f.gem('ruby',quality,{level:150}),key=f.api.gemKey(i);
    assert.equal(f.api.gemBonuses(i).flat.atk,want);
    assert.equal(f.api.artifactProgressKey(f.api.artifactIdentity(key)),key);
  }
  const i=f.gem('garnet','red',{level:90,rank:35,xp:123,legacy:20}),key=f.api.gemKey(i);
  const roundtrip=f.api.gemIdentity(key);assert.deepEqual(plain(roundtrip.rolls),i.rolls);assert.equal(roundtrip.xp,123);assert.equal(roundtrip.legacy,20);
  for(const invalid of [key+':x',key.replace(':123:',':-1:'),key.replace(':90:',':090:'),key.replace(':35:',':61:'),'g2:ruby:red:blaze:1:1:0:leech,leech:0'])assert.equal(f.api.gemIdentity(invalid),null);
});
test('all core families render with persistent stats and are excluded from the summon pool',()=>{
  const f=fixture();
  for(const family of ['amber','obsidian','moon','garnet','orbit']){
    const i=f.gem(family,'stellar',{level:150,rank:60}),key=f.equip(i);
    assert.ok(f.api.workshopItems('gems',1,true,[key]).some(v=>v.id===key));
    assert.ok(f.api.artifactGradeEffects(f.api.artifactIdentity(key)).length>0);
    assert.match(f.api.atelierItemDetails(key),/星辉/);
    assert.doesNotThrow(()=>f.api.workshopEquipment(f.view,{name:'测试',img:'',rarity:'SSR'}));
  }
  const pool=f.api.workshopItems('gems',undefined,false,[],'red');assert.equal(pool.length,10);assert.ok(pool.every(i=>!profile.gems.families[i.family].core));
});
test('set completion changes at exact multiples and manual resonance preserves its choice',()=>{
  const f=fixture(),red=f.api.gemKey(f.gem('cinder')),purple=f.api.gemKey(f.gem('verdant','purple'));
  let text=f.api.gemSetLedger({gems:[red,red,red,...Array(6).fill(purple)],gem_resonance:'purple'});
  assert.match(text,/当前：绛紫 · 三合圆满/);assert.match(text,/烬辉榴晶 · 3件 · 三合圆满/);
  text=f.api.gemSetLedger({gems:Array(4).fill(red)});assert.doesNotMatch(text,/烬辉榴晶 · 4件 · 三合圆满/);assert.match(text,/当前：绯红/);
});
test('rank cost catalog uses existing copy counts for every quality without dust multipliers',()=>{
  const f=fixture();assert.deepEqual(profile.gems.rank_copies,profile.artifact_grades.rank_rivets);
  for(const quality of profile.gems.qualities)for(const rank of [1,15,30,59])assert.equal(f.api.gemRankCost(f.gem('ruby',quality.id,{rank})),profile.gems.rank_copies[rank-1]);
  for(const [id,item] of Object.entries(profile.items.items))if(item.category==='gem')assert.doesNotMatch(item.use,/星屑升阶/);
});
test('S1 gem batch salvage, batch exchange and inline lock submit exact intents without client mutation',async()=>{
  const {JSDOM}=require('jsdom'),dom=new JSDOM('<main id="p"></main>');
  try{
    const own={star:5,level:40,sockets:3,gems:[],chips:[]},save={girls:{c01:own},squad:['c01'],mats:{gem_dust:500,gem_xp_bank:2000},gem_inventory:{},chip_inventory:{}},calls=[];
    const store={profile,sessionEpoch:1,ready:()=>true,mutate:async(a,f)=>{calls.push([a,plain(f)]);return {drops:['ok']};}};
    const view={id:'c01',tab:'gems',slot:1,item:'',epoch:1};
    const ctx=vm.createContext({Store:store,save,esc:String,window:dom.window,document:dom.window.document,toast:()=>{},refreshCultivationViews:()=>{}});
    dom.window.workshopConfirm=()=>true;
    const api=vm.runInContext(['data','atelier','workshop','gems','reform'].map(n=>read(scriptPath(n))).join('\n;\n')+`\n;SAVE=save;workshopView=null;({gemTemplate,gemKey,gemAction,gemExchange,toggleGemSubLock,presetArtifactFeed,workshopRefinementInfo,workshopSlotInfo,setView(v){workshopView=v},paint(){dom.innerHTML=workshopRefinementInfo(workshopView,workshopSlotInfo(workshopView))}})`,Object.assign(ctx,{dom:dom.window.document.getElementById('p')}));
    ctx.paintWorkshop=()=>api.paint();
    const eq=plain(api.gemTemplate('cinder','red'));eq.level=50;own.gems[0]=api.gemKey(eq);
    const bagKey=api.gemKey(api.gemTemplate('jade','purple'));save.gem_inventory[bagKey]=6;view.item=bagKey;
    api.setView(view);api.paint();
    api.presetArtifactFeed('gems',1);
    const countVal=Number(dom.window.document.querySelector('[data-gem-count]').value);
    assert.ok(countVal>1,'presetArtifactFeed computes required xp_bank count for +1 level');
    api.toggleGemSubLock(eq.rolls[0]);
    assert.equal(dom.window.document.querySelector('[data-gem-lock]').value,eq.rolls[0]);
    const before=plain(save);
    await api.gemAction('reforge');
    assert.equal(calls.at(-1)[0],'gem2_reforge');assert.equal(calls.at(-1)[1].choice,eq.rolls[0]);
    dom.window.document.querySelector('[data-gem-salvage-count]').value='5';
    await api.gemAction('salvage');
    assert.deepEqual(calls.at(-1),['gem2_salvage',{item_id:bagKey,count:5}]);
    await api.gemExchange('gem_shard',10);
    assert.deepEqual(calls.at(-1),['gem2_exchange',{choice:'gem_shard',count:10}]);
    assert.deepEqual(plain(save),before);
  }finally{dom.window.close();}
});
