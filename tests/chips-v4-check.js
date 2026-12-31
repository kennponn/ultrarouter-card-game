const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{JSDOM}=require('jsdom');
function fixture(t){
 const dom=new JSDOM('<body><main></main></body>');t.after(()=>dom.window.close());const r=JSON.parse(fs.readFileSync('backend/model/catalogs/gacha_chips_v4.json','utf8'));r.enabled=true;dom.window.workshopConfirm=()=>true;
 const calls=[],save={mats:{chip_xp_1:10},daily:{date:'2026-12-05',artifact_free:{}},girls:{c01:{star:6,level:50,chips:[]}},chip_inventory:{}},view={id:'c01',tab:'chips',slot:1,epoch:1,item:''};
 const store={sessionEpoch:1,profile:{chips_v4:r},ready:()=>true,mutate:async(a,f)=>{calls.push([a,JSON.parse(JSON.stringify(f))]);return {drops:[]}}};let refreshes=0;
 const ctx=vm.createContext({Store:store,SAVE:save,document:dom.window.document,window:dom.window,esc:s=>String(s),currentWorkshop:()=>view,workshopSlotInfo:()=>({open:true,locked:!!save.girls.c01.chip_locks,selected:{refine:api.chipIdentity(view.item)},own:save.girls.c01}),artifactFeedOptionsHTML:()=>'<option value="chip_xp_1">强化石</option>',artifactMaterialStock:(tab,k)=>save.mats[k]||save.chip_inventory[k]||0,artifactRankPicker:()=>'<div>材料槽</div>',artifactRankSelection:()=>({[view.item]:1}),confirmArtifactMaterials:()=>true,refreshCultivationViews:()=>refreshes++,toast:()=>{}});
 ctx.artifactFreeToday=()=>!save.daily.artifact_free.chip_ticket;ctx.workshopRules=()=>({draw_token:100});
 const api=vm.runInContext(fs.readFileSync('frontend/js/features/progression/chips-v4.js','utf8')+';({chipIdentity,chipKey,chipTemplate,chipFlat,chipRankCost,chipXPNeed,chipWorkshopPanel,chipAction,chipDraw,chipCopies,chipExchange,chipDirected})',ctx);
 return {api,r,save,store,view,calls,doc:dom.window.document,refreshes:()=>refreshes,render:()=>dom.window.document.querySelector('main').innerHTML=api.chipWorkshopPanel(view,{})};
}
test('V4 catalog has twelve qualities and 30 effect programs plus three explicit core defaults',t=>{const f=fixture(t);assert.equal(f.r.qualities.length,12);assert.equal(Object.values(f.r.families).filter(v=>!v.core).length,12);assert.equal(Object.values(f.r.programs).filter(v=>!f.r.families[v.family].core&&!f.r.families[v.family].basic_only).length,30);assert.equal(f.r.frequencies.every(v=>v.length===8),true);});
test('V4 initial boost preserves level growth and tier copies',t=>{const f=fixture(t),i=f.api.chipTemplate('nova','red',1);assert.equal(f.api.chipFlat(i).atk,1030);i.level=150;i.rank=30;assert.equal(f.api.chipFlat(i).atk,10305);assert.equal(f.api.chipRankCost(i),1);i.rank=59;assert.equal(f.api.chipRankCost(i),2);i.grade=7;assert.equal(f.api.chipRankCost(i),0);});
test('V4 identities reject duplicate and multiple trait frequencies without losing valid high-quality modules',t=>{const f=fixture(t),i=f.api.chipTemplate('nova','red',1);i.frequencies=['atk','atk'];assert.equal(f.api.chipIdentity(f.api.chipKey(i)),null);i.frequencies=['execute','first_cast_crit'];assert.equal(f.api.chipIdentity(f.api.chipKey(i)),null);i.frequencies=['atk','cr','execute'];assert.ok(f.api.chipIdentity(f.api.chipKey(i)));});
test('V4 panel sends exact selected program and immutable inventory key',async t=>{const f=fixture(t),i=f.api.chipTemplate('nova','red',1),key=f.api.chipKey(i);f.save.girls.c01.chips=[key];f.view.item=key;f.save.chip_inventory[key]=2;f.render();f.doc.querySelector('[data-chip-program]').value='nova_2';const before=JSON.stringify(f.save);await f.api.chipAction('program');assert.deepEqual(f.calls,[['chip4_program',{girl_id:'c01',count:1,item_id:key,choice:'nova_2'}]]);assert.equal(JSON.stringify(f.save),before);});
test('V4 three-choice module candidates survive rerender and submit only allowed choice IDs',async t=>{const f=fixture(t),i=f.api.chipTemplate('nova','red',1);i.program='nova_1';const key=f.api.chipKey(i);f.save.girls.c01.chips=[key];f.view.item=key;f.save.chip_forge={girl_id:'c01',slot:1,item:key,offers:[['attack','health','defense'],['scorch','resist','cache']]};f.render();assert.equal(f.doc.querySelectorAll('[data-chip-module-card]').length,6);f.doc.querySelectorAll('[data-chip-module]')[1].value='resist';await f.api.chipAction('choose');assert.equal(f.calls[0][1].choice,'attack,resist');});
test('V4 copper-grown copies remain eligible rank material while aggregation requires blanks',t=>{const f=fixture(t),i=f.api.chipTemplate('nova','white',1),v={...i,level:30,rank:12,xp:2},key=f.api.chipKey(v);f.save.chip_inventory[key]=3;assert.equal(JSON.stringify(f.api.chipCopies(i,2)),JSON.stringify({[key]:2}));assert.equal(f.api.chipCopies(i,3,true),null);});
test('V4 delayed mutation cannot refresh another account and repeated clicks share pending guard',async t=>{const f=fixture(t);f.doc.body.innerHTML='<button data-chip-band value="offense">输出</button>';let done;f.store.mutate=(a,fields)=>{f.calls.push([a,fields]);return new Promise(r=>done=r)};const first=f.api.chipDraw(1,'free');await f.api.chipDraw(1,'free');assert.equal(f.calls.length,1);f.store.sessionEpoch=2;done({});await first;assert.equal(f.refreshes(),0);});
test('V4 core exchange sends only a server-priced blank purple template',async t=>{const f=fixture(t);f.render();const select=f.doc.querySelector('[data-chip-exchange]');const key=f.api.chipKey(f.api.chipTemplate('phase','purple',3));select.value=key;await f.api.chipExchange();assert.deepEqual(f.calls,[['chip4_exchange',{choice:key,count:1}]]);assert.equal(f.doc.querySelectorAll('[data-chip-exchange-card^="c4:"]').length,18);});
test('V4 module UI mirrors directed fallbacks and preserves stored protocol selection',async t=>{const f=fixture(t),i=f.api.chipTemplate('nova','red',1);i.program='nova_1';i.modules=['pulse','attack'];i.level=150;f.save.girls.c01.chips=[f.api.chipKey(i)];f.save.girls.c01.chip_protocols=['blast','flame'];f.render();assert.equal(f.api.chipDirected(i).includes('pulse'),false);assert.deepEqual(Array.from(f.doc.querySelectorAll('[data-chip-protocol-card][aria-pressed="true"]')).map(v=>v.dataset.chipProtocolCard),['blast','flame']);await f.api.chipAction('protocol');assert.equal(f.calls[0][1].choice,'blast,flame');});
test('V4 ledger displays server-calculated stats and module unlock cost',t=>{const f=fixture(t),i=f.api.chipTemplate('nova','red',1);i.level=150;i.program='nova_1';f.save.girls.c01.chips=[f.api.chipKey(i)];f.save.card_power={c01:{stats:{hp:12500,atk:2345,def:456,spd:88},chips:{flat:{atk:100},bonus:{skill:25},sets:['nova:2:red'],pairs:[],triple:'',resonance:'red'}}};f.render();assert.match(f.doc.body.textContent,/攻击2345/);assert.match(f.doc.body.textContent,/燎星 2件/);assert.match(f.doc.body.textContent,/补选已解锁模块 · 免费保留现有模块/);});

function entryFixture(t){
 const {scriptPath}=require('./helpers/game-source.cjs');
 const dom=new JSDOM('<body data-page="page-gacha"><div id="gacha-pools"></div><main id="artifact-draw"></main><section id="workshop-test"></section></body>',{runScripts:'outside-only'});t.after(()=>dom.window.close());
 const profile=Object.fromEntries(['cultivation','equipment','artifact_grades','items','gems','chips_v4','curios'].map(k=>[k,JSON.parse(fs.readFileSync(`backend/model/catalogs/gacha_${k}.json`,'utf8'))]));
 const save={girls:{c01:{star:6,level:60,chips:[],gems:[]}},mats:{chip_ticket:120,forge_ore:1000},token:20000,chip_inventory:{},gem_inventory:{},daily:{date:'2026-12-06',artifact_free:{}}},calls=[];
 const store=dom.window.Store={profile,authUserId:1,sessionEpoch:1,ready:()=>true,serverNow:()=>Date.UTC(2026,11,6,4),mutate:async(a,f)=>{calls.push([a,JSON.parse(JSON.stringify(f))]);return null;}};
 dom.window.eval(['data','atelier','workshop','gems','chips-v4','curios','reform'].map(n=>fs.readFileSync(scriptPath(n),'utf8')).join('\n;')+`
 function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;')}
 function toast(){}function requireGame(){return Store.ready()}function renderGacha(){return renderArtifactPool()}function renderTopbar(){}function refreshCultivationViews(){}
 window.entryAPI={chipTemplate,chipKey,chipAction,chipDraw,chipExchange,pickChipProgram,pickChipFrequency,toggleChipModuleLock,toggleChipProtocolCard,setChipSalvageCount,selectChipBand,renderArtifactPool,selectArtifactPoolQuality,drawArtifacts,workshopItems,workshopItemIcon,workshopTabKeys,drawPoolState,chipWorkshopPanel,chipLegacyBagPanel,
 setup(s){SAVE=s;drawPoolState().id='chips'},view(v){workshopView=v},getView(){return currentWorkshop()}};`);
 const api=dom.window.entryAPI;api.setup(save);api.renderArtifactPool();
 return {dom,api,save,store,profile,calls,doc:dom.window.document};
}
test('chip summon catalog covers all bands with seven drawable qualities and no category selector',t=>{
 const f=entryFixture(t);assert.equal(f.profile.chips_v4.enabled,true);assert.equal(f.profile.curios.enabled,true);assert.ok(f.api.workshopTabKeys().includes('curios'));
 assert.equal(f.doc.querySelectorAll('[data-chip-template]').length,72);assert.equal(f.doc.querySelectorAll('[data-pool-quality]').length,7);
 for(const [quality,count] of [['white',72],['green',72],['blue',72],['purple',72],['gold',18],['orange',18],['red',18]]){
  f.api.selectArtifactPoolQuality(quality);const ids=Array.from(f.doc.querySelectorAll('[data-chip-template]'),el=>el.dataset.chipTemplate);assert.equal(ids.length,count);assert.equal(new Set(ids.map(key=>f.profile.chips_v4.families[key.split(':')[1]].band)).size,3);if(count===18)assert.ok(ids.every(key=>f.profile.chips_v4.families[key.split(':')[1]].basic_only));
 }
 assert.equal(f.doc.querySelector('[data-chip-band]'),null);assert.ok(!f.doc.body.textContent.includes('undefined'));
});

test('both summon pages quote the tenfold token price and enforce the balance boundary',async t=>{
 const f=entryFixture(t);
 assert.equal(f.profile.cultivation.artifacts.draw_token,80);
 f.save.daily.artifact_free={gem_ticket:true,chip_ticket:true};
 for(const pool of ['gems','chips']){
  f.api.drawPoolState().id=pool;f.save.mats.chip_ticket=0;f.save.token=79;f.api.renderArtifactPool();
  const selector=pool==='gems'?'[data-artifact-draw="1"]':'[data-chip-payment="auto"][data-chip-draw="1"]';
  let button=f.doc.querySelector(selector);assert.ok(button.disabled);assert.match(button.textContent,/80\s*代币/);
  const count=f.calls.length;await f.api.drawArtifacts(1,'token');assert.equal(f.calls.length,count);
  f.save.token=80;f.api.renderArtifactPool();button=f.doc.querySelector(selector);assert.equal(button.disabled,false);
  const before=JSON.stringify(f.save);await f.api.drawArtifacts(1,'token');assert.equal(f.calls.length,count+1);assert.equal(JSON.stringify(f.save),before);
 }
});
test('gem summon preview includes expanded purple families and preserves high-grade workshop templates',t=>{
 const f=entryFixture(t);f.api.drawPoolState().id='gems';
 for(const [quality,count] of [['white',10],['green',10],['blue',10],['purple',10],['gold',5],['orange',5],['red',5]]){
  f.api.selectArtifactPoolQuality(quality);
  assert.equal(f.doc.querySelectorAll('.ws-artifact-grid > div').length,count);
 }
 assert.match(f.doc.body.textContent,/新增宝石可出白、绿、蓝、紫/);
 assert.equal(f.api.workshopItems('gems',undefined,false,[],'red').length,10,'workshop templates remain available outside the pool');
});
test('shared summon entry sends V4 requests with automatic payment and leaves inventory to server',async t=>{
 const f=entryFixture(t),before=JSON.stringify(f.save);await f.api.drawArtifacts(1,'free');
 assert.deepEqual(f.calls,[['chip4_draw',{item_id:'2026-12-06',choice:'all:free',count:1}]]);assert.equal(JSON.stringify(f.save),before);
 f.save.daily.artifact_free.chip_ticket=true;f.api.selectChipBand('rhythm','pool');await f.api.chipDraw(100,'ticket','pool');await f.api.drawArtifacts(10,'token');
 assert.equal(f.calls[1][1].choice,'all:auto');assert.equal(f.calls[1][1].count,100);assert.equal(f.calls[2][1].choice,'all:auto');
});
test('paid draws preserve free availability while stale free and insufficient balances do not send',async t=>{
 const f=entryFixture(t);await f.api.chipDraw(1,'auto','pool');await f.api.chipDraw(10,'auto','pool');assert.equal(f.calls.length,2);assert.equal(f.save.daily.artifact_free.chip_ticket,undefined);
 f.save.daily.artifact_free.chip_ticket=true;await f.api.chipDraw(1,'free','pool');assert.equal(f.calls.length,2);
 f.save.mats.chip_ticket=0;f.save.token=0;await f.api.chipDraw(1,'auto','pool');assert.equal(f.calls.length,2);
 f.save.mats.chip_ticket=120;f.save.daily.date='2026-12-05';await f.api.chipDraw(1,'free','pool');assert.equal(f.calls.length,2);await f.api.chipDraw(1,'auto','pool');assert.equal(f.calls.length,3);
});

test('main pool works without an open workshop and renders the original server receipt',async t=>{
 const f=entryFixture(t),key=f.api.chipKey(f.api.chipTemplate('rift','purple',2));assert.equal(f.api.getView(),null);
 f.store.mutate=async(a,fields)=>{f.calls.push([a,fields]);return {drops:['原始结果'],artifact_loot:[{item_id:key,quantity:2}],artifact_payment:{resource:'free',amount:0}};};
 await f.api.chipDraw(1,'free','pool');assert.equal(f.calls.length,1);assert.equal(f.doc.querySelector('[data-receipt-item]').dataset.receiptItem,key);assert.match(f.doc.querySelector('.ws-draw-receipt').textContent,/×2/);assert.ok(!f.doc.querySelector('.ws-draw-receipt').textContent.includes('undefined'));
});
test('new summon pending guard is isolated by account and old response cannot clear the new guard',async t=>{
 const f=entryFixture(t),pending=[];f.store.mutate=(a,b)=>{f.calls.push([a,b]);return new Promise(done=>pending.push(done));};
 const old=f.api.chipDraw(1,'free','pool');await f.api.chipDraw(1,'free','pool');assert.equal(f.calls.length,1);
 f.store.sessionEpoch++;f.store.authUserId=2;f.api.drawPoolState().id='chips';f.api.renderArtifactPool();const current=f.api.chipDraw(1,'free','pool');assert.equal(f.calls.length,2);
 pending[0]({drops:['old-account']});await old;await f.api.chipDraw(1,'free','pool');assert.equal(f.calls.length,2);assert.ok(!f.doc.body.textContent.includes('old-account'));
 pending[1](null);await current;
});
test('V4 workshop preserves legacy inventory conversion and removal while showing new items',async t=>{
 const f=entryFixture(t),view={id:'c01',tab:'chips',slot:1,epoch:1,item:''},old='edge_1~red!150.60';
 f.save.girls.c01.chips=[old];f.save.chip_inventory[old]=2;f.api.view(view);f.dom.window.workshopConfirm=()=>true;
 f.doc.querySelector('#workshop-test').innerHTML=f.api.chipWorkshopPanel(view,{});assert.equal(f.doc.querySelector('[data-chip-legacy]').value,old);
 await f.api.chipAction('remove');await f.api.chipAction('convert');assert.deepEqual(f.calls,[['chip_remove',{girl_id:'c01',count:1}],['chip4_convert',{item_id:old,count:1}]]);assert.equal(f.save.girls.c01.chips[0],old);
});
test('legacy bag lists every retained copy and a disabled V4 catalog still displays owned high qualities',async t=>{
 const f=entryFixture(t),old='tempo_6~red!100.50';f.save.chip_inventory[old]=4;
 f.doc.querySelector('#workshop-test').innerHTML=f.api.chipLegacyBagPanel();assert.equal(f.doc.querySelector('[data-legacy-chip]').dataset.legacyChip,old);assert.match(f.doc.querySelector('[data-chip-legacy-bag]').textContent,/4件/);
 const item={...f.api.chipTemplate('rift','galaxy',2),level:150,rank:60},key=f.api.chipKey(item);f.save.chip_inventory[key]=1;f.save.girls.c01.chips=['',key];f.profile.chips_v4.enabled=false;
 f.api.view({id:'c01',tab:'chips',slot:2,epoch:1,item:key});f.doc.querySelector('#workshop-test').innerHTML=f.api.chipWorkshopPanel(f.api.getView(),{});
 assert.ok(!f.doc.querySelector('#workshop-test').textContent.includes('undefined'));f.api.renderArtifactPool();assert.equal(f.doc.querySelector('[data-chip-payment="free"]').disabled,true);
 await f.api.chipDraw(1,'free','pool');assert.equal(f.calls.length,0);assert.equal(f.save.chip_inventory[key],1);
});
test('S1 V4 visual cards sync program, frequency, module lock, dual protocols and batch salvage/exchange',async t=>{
 const f=entryFixture(t),item={...f.api.chipTemplate('nova','red',1),level:100,program:'nova_1',modules:['attack','health']},key=f.api.chipKey(item);
 const spare=f.api.chipKey(f.api.chipTemplate('rift','blue',1));
 f.save.girls.c01.chips=[key];f.save.chip_inventory[spare]=7;f.save.mats.chip_dust=9999;f.dom.window.workshopConfirm=()=>true;
 const view={id:'c01',tab:'chips',slot:1,epoch:1,item:spare};f.api.view(view);
 const paint=()=>{f.doc.querySelector('#workshop-test').innerHTML=f.api.chipWorkshopPanel(view,{});};
 f.dom.window.paintWorkshop=paint;paint();
 assert.ok(f.api.workshopItemIcon({id:'edge_1',quality:'red',chip:true}).includes('at-icon'));
 f.api.pickChipProgram('nova_3');assert.equal(f.doc.querySelector('[data-chip-program]').value,'nova_3');
 f.api.pickChipFrequency(0,'atk');f.api.pickChipFrequency(1,'cr');f.api.pickChipFrequency(2,'execute');
 assert.deepEqual(Array.from(f.doc.querySelectorAll('[data-chip-frequency]'),el=>el.value),['atk','cr','execute']);
 f.api.toggleChipModuleLock('attack');assert.equal(f.doc.querySelector('[data-chip-lock]').value,'attack');
 const [p1,p2,p3]=Object.keys(f.profile.chips_v4.pairs);
 f.api.toggleChipProtocolCard(p1);f.api.toggleChipProtocolCard(p2);f.api.toggleChipProtocolCard(p3);
 assert.deepEqual(Array.from(f.doc.querySelectorAll('[data-chip-protocol-card][aria-pressed="true"]'),o=>o.dataset.chipProtocolCard).sort(),[p2,p3].sort());
 f.api.setChipSalvageCount(5,10,0,7);
 const before=JSON.stringify(f.save);
 await f.api.chipAction('salvage');assert.deepEqual(f.calls.at(-1),['chip4_salvage',{item_id:spare,count:5}]);
 await f.api.chipExchange('chip_shard',10);assert.deepEqual(f.calls.at(-1),['chip4_exchange',{choice:'chip_shard',count:10}]);
 assert.equal(JSON.stringify(f.save),before);
});
