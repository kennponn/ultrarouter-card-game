const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const {JSDOM}=require('jsdom');
const {scriptPath}=require('./helpers/game-source.cjs');
const plain=value=>JSON.parse(JSON.stringify(value));

function fixture(t,tab){
  const dom=new JSDOM('<body><main></main></body>',{runScripts:'outside-only'});t.after(()=>dom.window.close());
  const w=dom.window,calls=[],profile=Object.fromEntries(['cultivation','equipment','artifact_grades','items','gems','chips_v4','curios'].map(key=>[key,JSON.parse(fs.readFileSync(`backend/model/catalogs/gacha_${key}.json`,'utf8'))]));
  const state={girls:{c01:{star:6,level:60,sockets:9,gems:[],chips:[]}},squad:['c01'],mats:{gem_dust:99999,gem_shard:9999,chip_dust:99999},gem_inventory:{},chip_inventory:{},daily:{date:'2026-12-06',artifact_free:{}}};
  w.Store={profile,sessionEpoch:1,authUserId:7,ready:()=>true,serverNow:()=>Date.UTC(2026,11,6,4),mutate:async(action,fields)=>{calls.push([action,plain(fields)]);return null;}};
  w.workshopConfirm=()=>true;
  w.eval(['data','atelier','workshop','gems','chips-v4','curios','reform','card-exchange','recovery'].map(name=>fs.readFileSync(scriptPath(name),'utf8')).join('\n;\n')+`
    function esc(value){return String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;')}
    function toast(){} function refreshCultivationViews(){}
    function paintWorkshop(){ const view=currentWorkshop(); document.querySelector('main').innerHTML=view.tab==='gems'?gemSetLedger(SAVE.girls[view.id])+gemCultivationPanel(view,workshopSlotInfo(view)):chipWorkshopPanel(view,{}); }
    window.controls={gemTemplate,gemKey,gemAction,pickGemResonance,pickGemSmeltCore,pickGemSmeltQuality,pickGemTendency,toggleGemSubLock,setGemSalvageCount,
      chipTemplate,chipKey,chipAction,chipExchange,pickChipExchange,pickChipProgram,pickChipFrequency,pickChipOfferCard,pickChipLegacy,pickChipResonance,pickChipTranscodePos,
      toggleChipProtocolCard,clearChipProtocolCards,selectChipBand,chipDraw,setChipSalvageCount,paintWorkshop,openWorkshopRecovery,
      setup(save,view){SAVE=save;workshopView=view;}};
  `);
  const api=w.controls,view={id:'c01',tab,slot:1,item:'',epoch:1};api.setup(state,view);
  return {w,d:w.document,api,view,state,profile,calls};
}

test('recovery previews all eight actions, protects saved squads and submits once after confirmation',async t=>{
  const {w,d,api,state,profile,calls}=fixture(t,'gems');
  profile.market={card_exchange:JSON.parse(fs.readFileSync('backend/model/catalogs/gacha_card_exchange.json','utf8'))};
  w.requireGame=()=>true;
  w.itemIcon=()=>'';
  w.showModal=html=>{d.querySelector('main').innerHTML=`<div id="modal-box">${html}</div>`;};
  const gem=api.gemKey({...api.gemTemplate('ruby','red'),level:2,xp:7,rank:30});
  const chip=api.chipKey({...api.chipTemplate('nova','stellar',2),level:2,xp:4});
  const curio='c2:01:orange:1:3:9::0:::0';
  state.gem_inventory[gem]=3;
  state.chip_inventory[chip]=1;
  state.curio_inventory={[curio]:2};
  state.squad=[];
  state.mode_squads={tower:['c01']};
  state.girls.c01.investment={paid:{'shard:c01':75}};
  state.girls.c01.talent='nova';
  const before=plain(state);
  const click=selector=>d.querySelector(selector).click();
  const next=()=>new Promise(resolve=>setImmediate(resolve));
  const submit='[data-recovery-submit]';
  api.openWorkshopRecovery();
  for(const [tab,key,salvage] of [['gems',gem,'gem2_salvage'],['chips',chip,'chip4_salvage'],['curios',curio,'curio_salvage']]){
    for(const mode of ['rebirth','salvage']){
      click(`[data-recovery-tab="${tab}"]`);
      click(`[data-recovery-mode="${mode}"]`);
      if(tab==='gems')click('[data-step="1"]');
      if(tab==='chips' && mode==='rebirth')assert.match(d.querySelector('.recovery-preview').textContent,/按红色品质折算/);
      const n=calls.length;
      click(submit);
      assert.equal(calls.length,n);
      click(submit);
      click(submit);
      await next();
      assert.equal(calls.length,n+1);
      assert.deepEqual(calls.at(-1),[mode==='rebirth'?'artifact_rebirth':salvage,{item_id:key,count:tab==='gems'?2:1}]);
    }
  }
  click('[data-recovery-tab="gems"]');
  click('[data-step="1"]');
  click(submit);
  const savedCalls=calls.length;
  delete state.gem_inventory[gem];
  click(submit);
  assert.equal(calls.length,savedCalls);
  assert.equal(d.querySelector(submit),null);
  state.gem_inventory[gem]=3;
  click('[data-recovery-tab="cards"]');
  assert.ok(d.querySelector(submit).disabled);
  assert.match(d.querySelector('.recovery-preview').textContent,/编队/);
  click('[data-recovery-mode="rebirth"]');
  assert.match(d.querySelector('.recovery-preview').textContent,/角色觉醒的路线和节点将清空/);
  click(submit);
  click(submit);
  await next();
  assert.deepEqual(calls.at(-1),['card_rebirth',{girl_id:'c01'}]);
  assert.deepEqual(plain(state),before);
  state.chip_forge={girl_id:'c01'};
  click('[data-recovery-mode="rebirth"]');
  assert.ok(d.querySelector(submit).disabled);
  delete state.chip_forge;
  state.mode_squads={};
  click('[data-recovery-mode="salvage"]');
  click(submit);
  click(submit);
  await next();
  assert.deepEqual(calls.at(-1),['card_dismantle',{girl_id:'c01',choice:'owned'}]);
  state.girls.c01.copies=1;
  click('[data-recovery-mode="salvage"]');
  click(submit);
  click(submit);
  await next();
  assert.deepEqual(calls.at(-1),['card_dismantle',{girl_id:'c01',choice:'copy'}]);
  const n=calls.length;
  click(submit);
  w.Store.sessionEpoch++;
  click(submit);
  assert.equal(calls.length,n);
});

test('gem cultivation uses cards and ranges for locks, tuning, resonance, smelting and batch recovery',async t=>{
  const {api,d,view,state,calls}=fixture(t,'gems');
  const gem={...plain(api.gemTemplate('cinder','red')),level:90},key=api.gemKey(gem),spare=api.gemKey(api.gemTemplate('jade','purple'));
  state.girls.c01.gems=[key,key,key];state.gem_inventory[spare]=8;view.item=spare;
  api.paintWorkshop();assert.equal(d.querySelectorAll('select,input[type="number"]').length,0);
  assert.equal(d.querySelector('[data-gem-salvage-count]').type,'range');
  api.toggleGemSubLock(gem.rolls[0]);
  assert.equal(d.querySelector('[data-gem-lock]').value,gem.rolls[0]);
  await api.gemAction('reforge');assert.equal(calls.at(-1)[1].choice,gem.rolls[0]);
  api.pickGemTendency('cinder_keen');await api.gemAction('tune');assert.equal(calls.at(-1)[1].choice,'cinder_keen');
  await api.pickGemResonance('purple');assert.deepEqual(calls.at(-1),['gem2_resonate',{girl_id:'c01',choice:'purple'}]);
  assert.equal(state.girls.c01.gem_resonance,undefined);
  api.pickGemSmeltCore('amber');api.pickGemSmeltQuality('purple');
  assert.equal(d.querySelector('[data-gem-quality-card="purple"]').getAttribute('aria-pressed'),'true');
  await api.gemAction('smelt');assert.deepEqual(calls.at(-1),['gem2_smelt',{item_id:'purple',choice:'amber',materials:{[spare]:3}}]);
  const before=JSON.stringify(state);api.setGemSalvageCount(5,1,0,8);
  assert.equal(d.querySelector('[data-gem-salvage-amount]').textContent,'5');
  await api.gemAction('salvage');assert.deepEqual(calls.at(-1),['gem2_salvage',{item_id:spare,count:5}]);
  assert.equal(JSON.stringify(state),before);
  assert.equal(d.querySelectorAll('select,input[type="number"]').length,0);
});

test('chip cards preserve program, main frequencies, candidate choices and protocol drafts across redraws',async t=>{
  const {api,d,view,state,profile,calls}=fixture(t,'chips');
  const chip={...plain(api.chipTemplate('nova','red',1)),level:150,program:'nova_1',modules:['attack','health']},key=api.chipKey(chip);
  state.girls.c01.chips=[key];view.item=key;state.chip_inventory[key]=3;
  api.paintWorkshop();assert.equal(d.querySelectorAll('select,input[type="number"]').length,0);
  api.pickChipProgram('nova_3');await api.chipAction('program');assert.equal(calls.at(-1)[1].choice,'nova_3');
  for(const [index,frequency] of ['atk','cr','execute'].entries())api.pickChipFrequency(index,frequency);
  await api.chipAction('frequency');assert.equal(calls.at(-1)[1].choice,'atk,cr,execute');
  state.chip_forge={girl_id:'c01',slot:1,item:key,offers:[['attack','health','defense'],['scorch','resist','cache']]};
  api.paintWorkshop();assert.equal(d.querySelectorAll('[data-chip-module-card]').length,6);
  api.pickChipOfferCard(0,'health');api.pickChipOfferCard(1,'resist');
  await api.chipAction('choose');assert.equal(calls.at(-1)[1].choice,'health,resist');
  const [first,second,third]=Object.keys(profile.chips_v4.pairs);
  for(const id of [first,second,third])api.toggleChipProtocolCard(id);
  assert.deepEqual(plain(view.chipProtocols),[second,third]);
  assert.equal(d.querySelectorAll('[data-chip-protocol-card][aria-pressed="true"]').length,2);
  await api.chipAction('protocol');assert.equal(calls.at(-1)[1].choice,`${second},${third}`);
  api.clearChipProtocolCards();await api.chipAction('protocol');assert.equal(calls.at(-1)[1].choice,'auto');
  assert.equal(state.girls.c01.chip_protocols,undefined);
});

test('all chip exchange entries, legacy conversion, resonance, transcode and random summons remain reachable by cards',async t=>{
  const {api,d,view,state,calls}=fixture(t,'chips');
  const spare=api.chipKey(api.chipTemplate('edge','blue',1)),legacy=['edge_1~red!150.60','tempo_6~red!100.50'];
  state.chip_inventory[spare]=7;for(const key of legacy)state.chip_inventory[key]=2;view.item=spare;
  api.paintWorkshop();assert.equal(d.querySelectorAll('[data-chip-exchange-card^="c4:"]').length,18);
  const target=api.chipKey(api.chipTemplate('phase','purple',3));api.pickChipExchange(target);await api.chipExchange();
  assert.deepEqual(calls.at(-1),['chip4_exchange',{choice:target,count:1}]);
  for(const key of legacy){api.pickChipLegacy(key);await api.chipAction('convert');assert.deepEqual(calls.at(-1),['chip4_convert',{item_id:key,count:1}]);}
  api.pickChipResonance('purple');await api.chipAction('resonate');assert.deepEqual(calls.at(-1),['chip4_resonate',{girl_id:'c01',choice:'purple'}]);
  api.pickChipTranscodePos('3');await api.chipAction('transcode');assert.deepEqual(calls.at(-1),['chip4_transcode',{item_id:spare,count:1,choice:'3'}]);
  api.setChipSalvageCount(5,10,0,7);assert.equal(d.querySelector('[data-chip-salvage-amount]').textContent,'5');
  await api.chipAction('salvage');assert.deepEqual(calls.at(-1),['chip4_salvage',{item_id:spare,count:5}]);
  const before=JSON.stringify(state);
  assert.equal(d.querySelector('[data-chip-band-card]'),null);
  await api.chipDraw(1,'free');assert.deepEqual(calls.at(-1),['chip4_draw',{item_id:'2026-12-06',choice:'all:free',count:1}]);
  assert.equal(JSON.stringify(state),before);
  assert.equal(d.querySelectorAll('select,input[type="number"]').length,0);
});
