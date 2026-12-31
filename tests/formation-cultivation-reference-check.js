const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root,file),'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

function fixture(t) {
  // No resource loader: images and network requests are never loaded.
  const dom = new JSDOM(read('index.html'),{runScripts:'outside-only',url:'https://game.test/gacha/',pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const w=dom.window,d=w.document,calls=[],pending=[];
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  w.eval(JSON.parse(read('frontend/manifest.json')).scripts.filter(p=>!p.endsWith('/main.js')).map(read).join('\n;\n')+`
    requireGame=()=>Store.ready(); renderTopbar=()=>{}; toast=()=>{};
    window.taskAPI={Store,GIRLS,codexCards,currentCodex,renderCodex,selectCodexHero,renderCodexDetail,
      renderSquad,autoBuildSquad,clearCurrentSquad,setSquadFilter,powerOf,switchTeam,
      openWorkshop,currentWorkshop,quickHeroUpgrade,openArtifactSubmodal,openQuickLoadoutSubmodal,
      openCarryPickerSubmodal,openSigilPicker,openSigilBagSubmodal,closeSubmodal,isSubmodalOpen,
      submodalDrawArtifact,submodalConvertTicket,selectWorkshopItem,equipInArtifactSubmodal,autoEquipHeroArtifacts,
      gemTemplate,gemKey,chipTemplate,chipKey,openFleetRanking,fleetRankMore,closeFleetRanking,
      get save(){return SAVE;},set save(v){SAVE=v;},get overlay(){return wsSubmodalState;}};
  `);
  const a=w.taskAPI;
  a.Store.profile=Object.fromEntries(['cultivation','equipment','training','items','carry','artifact_grades','gems','chips_v4','curios'].map(key=>[key,JSON.parse(read(`backend/model/catalogs/gacha_${key}.json`))]));
  a.Store.profile.progression={rules:{awakening_costs:[80,120,200]},branches:{}};
  a.Store.ready=()=>true;a.Store.sessionEpoch=1;a.Store.authUserId=7;
  const ids=a.GIRLS.slice(0,10).map(g=>g.id);
  a.save={girls:Object.fromEntries(ids.map((id,i)=>[id,{star:5,level:10+i,exp:0,shards:0,sockets:2,gems:[],chips:[],training:{grade:i%7,plus:1}}])),squad:ids.slice(0,2),teams:[ids.slice(0,2),[ids[9]],[],[]],team_on:1,
    gold:100000,token:10000,stamina:100,staminaMax:120,captain:{level:100,xp:0},
    mats:Object.fromEntries(Object.keys(a.Store.profile.items.items).map(id=>[id,50])),sigils:{},
    gem_inventory:{},chip_inventory:{},curio_inventory:{},carry_inventory:{},cleared:{},stars:{},daily:{date:'2026-12-07'},
    progression:{marks:400,days:[],weeks:[],trial_wins:{},dual:{}},
    card_power:Object.fromEntries(ids.map((id,i)=>[id,{total:(i+1)*1000,stats:{hp:1000,atk:100,def:100,spAtk:100,spDef:100,spd:100,cr:10,cd:150}}]))};
  a.Store.mutate=(action,fields)=>{calls.push([action,plain(fields)]);return new Promise(resolve=>pending.push(resolve));};
  d.body.dataset.page='page-squad';
  return {w,d,a,calls,pending,ids};
}

test('rebirth and dismantling preview the converted refund without rescaling or crediting it', t=>{
  const {a,w,d,ids,calls}=fixture(t),id=ids[0];
  a.Store.profile.market={card_exchange:{stone_yield:{[a.GIRLS[0].rarity]:10}}};
  Object.assign(a.save.girls[id],{star:12,talent:'nova',talent_nodes:[1,...Array(29).fill(0)],copies:1,
    investment:{paid:{gold:500,field_notes:2,['shard:'+id]:10}}});
  const before=plain(a.save);
  for(const mode of ['rebirth','owned']) {
    w.previewCardReset(id,mode);
    const preview=d.querySelector('#modal-box').textContent;
    assert.match(preview,/金币 ×500(?!\d)/);
    assert.match(preview,/角色觉醒的路线和节点将清空/);
    assert.ok(preview.includes(a.GIRLS[0].name+'碎片 ×10'));
    assert.ok(preview.includes(a.Store.profile.items.items.field_notes.name+' ×2'));
  }
  w.previewCardReset(id,'copy');
  assert.doesNotMatch(d.querySelector('#modal-box').textContent,/角色觉醒|返还培养资源/);
  assert.deepEqual(plain(a.save),before);
  assert.deepEqual(calls,[]);
});

test('squad filters keep the selected slot and synchronize the roster, popup and quick filters without saving', async t=>{
  const {a,w,d,ids,calls}=fixture(t), before=plain(a.save);
  const hero=a.GIRLS[0], sheet=d.getElementById('squad-filter-sheet'), list=d.getElementById('owned-list');
  a.renderSquad();
  await w.selectSquadSlot(0);
  const selected=d.querySelector('.team-slot.slot-selected');
  assert.equal(selected.dataset.squadSlot,'0');
  w.toggleSquadFilters(true);
  assert.equal(sheet.hidden,false);
  assert.equal(list.inert,true);
  assert.ok(sheet.contains(d.activeElement));
  assert.deepEqual([...d.querySelector('#squad-filter-role').options].map(o=>o.value),['ALL',...new Set(a.GIRLS.map(g=>g.role))]);
  a.setSquadFilter('rarity',hero.rarity);
  a.setSquadFilter('role',hero.role);
  a.setSquadFilter('query',hero.name);
  for (const id of ['squad-filter-role','squad-role-filter']) assert.equal(d.getElementById(id).value,hero.role);
  assert.equal(sheet.querySelector('.crew-ranks [aria-pressed=true]').dataset.squadRarity,hero.rarity);
  assert.equal(d.querySelector('#owned-filter-bar [aria-pressed=true]').dataset.squadRarity,hero.rarity);
  assert.equal(sheet.querySelector('output').textContent,'匹配 1/'+ids.length);
  assert.deepEqual([...list.querySelectorAll('.card')].map(card=>card.dataset.id),[hero.id]);
  a.setSquadFilter('query','no-match');
  assert.ok(list.querySelector('.squad-empty'));
  w.resetSquadFilters();
  assert.equal(list.querySelectorAll('.card').length,ids.length);
  assert.equal(sheet.querySelector('.crew-ranks [aria-pressed=true]'),null);
  assert.equal(d.getElementById('squad-role-filter').value,'ALL');
  w.toggleSquadFilters(false);
  assert.equal(list.inert,false);
  assert.equal(sheet.hidden,true);
  assert.equal(d.activeElement.id,'squad-filter-open');
  assert.equal(d.querySelector('.team-slot.slot-selected'),selected);
  a.setSquadFilter('query',hero.name);
  a.Store.sessionEpoch++;
  a.renderSquad();
  assert.equal(list.querySelectorAll('.card').length,ids.length);
  assert.equal(d.querySelector('.team-slot.slot-selected'),null);
  assert.deepEqual(plain(a.save),before);
  assert.deepEqual(calls,[]);
});

test('reference squad filters combine; automatic lineup can reuse members of other presets and waits for the server', async t=>{
  const {a,d,calls,pending,ids}=fixture(t),before=plain(a.save);
  a.renderSquad();
  a.setSquadFilter('query',a.GIRLS[0].name);
  assert.equal(d.querySelectorAll('#owned-list .card').length,1);
  a.setSquadFilter('role','no-match');
  assert.equal(d.querySelectorAll('#owned-list .card').length,0);
  a.setSquadFilter('query','');a.setSquadFilter('role','ALL');
  const promise=a.autoBuildSquad();await a.autoBuildSquad();await a.switchTeam(2);
  assert.equal(calls.length,1);assert.equal(calls[0][0],'squad');
  const selected=calls[0][1].squad;
  assert.equal(selected.length,6);assert.equal(new Set(selected).size,6);
  assert.ok(selected.includes(ids[9]));
  assert.deepEqual(selected,[ids[0],ids[1],ids[9],ids[8],ids[7],ids[6]]);
  assert.deepEqual(plain(a.save),before);
  assert.equal(d.querySelector('.team-quick-btns button').disabled,true);
  pending.shift()(null);await promise;
  assert.equal(d.querySelector('.team-quick-btns button').disabled,false);
  const retry=a.autoBuildSquad();a.save.squad=calls[1][1].squad;a.save.teams[0]=a.save.squad;pending.shift()({});await retry;
  assert.equal(d.querySelectorAll('#squad-slots .filled').length,6);
  const clear=a.clearCurrentSquad();assert.deepEqual(calls.at(-1),['squad',{squad:[]}]);
  pending.shift()(null);await clear;assert.equal(a.save.squad.length,6);
});

test('cultivation puts the active squad first, then sorts by power, rarity and stars within each group', t=>{
  const {a,d,w}=fixture(t);
  const ids=['c01','c02','c04','c05','c06','c08'];
  const powers=[1000,2000,4000,4000,4000,5000];
  a.save.girls=Object.fromEntries(ids.map((id,i)=>[id,{...a.save.girls[id],star:[5,5,4,7,5,5][i]}]));
  ids.forEach((id,i)=>{a.save.card_power[id].total=powers[i];});
  a.save.girls.c12={...a.save.girls.c06,star:8};
  a.save.card_power.c12={...a.save.card_power.c06};
  const before=plain(a.save);
  w.nav('page-cultivation');
  assert.deepEqual([...d.querySelectorAll('[data-workshop-hero]')].map(button=>button.dataset.workshopHero),
    ['c02','c01','c08','c04','c05','c12','c06']);
  assert.equal(a.currentWorkshop().id,'c02');
  w.cycleWorkshopHero(-1);
  assert.equal(a.currentWorkshop().id,'c06');
  assert.deepEqual(plain(a.save),before);
});

test('the cultivation page keeps the selected panel while switching, refreshing and removing cards',async t=>{
  const {a,d,w,calls,pending,ids}=fixture(t);
  a.save.skill_pool={points:a.Store.profile.training.skill_pool.capacity,tick_at:Date.now()};
  a.renderSquad();
  assert.equal(d.querySelector('#page-squad [onclick*="openWorkshop"],#page-squad .ts-gear'),null);
  d.querySelector(`#owned-list [data-id="${ids[2]}"]`).click();
  assert.deepEqual(calls[0],['squad',{squad:[ids[0],ids[1],ids[2]]}]);
  pending.shift()(null);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(d.querySelector(`#owned-list [data-id="${ids[9]}"] .quick-toggle`).disabled,false);
  w.nav('page-cultivation');
  assert.ok(d.querySelector('#page-cultivation.active .hero-workshop'));
  const portraits=[...d.querySelectorAll('[data-workshop-hero]')];
  assert.equal(portraits.length,ids.length);
  assert.ok(portraits.every(button=>button.textContent==='' && button.querySelector('img') && button.getAttribute('aria-label')));
  const search=d.querySelector('.cultivation-search');
  search.value=a.GIRLS[1].name;w.filterCultivationRoster(search.value);
  assert.equal(d.querySelectorAll('[data-workshop-hero]:not([hidden])').length,1);
  w.selectWorkshopTab('skills');w.switchWorkshopHero(ids[1]);
  assert.ok(d.querySelector(`[data-training-sheet="${ids[1]}"] [data-skill-line]`));
  assert.equal(d.querySelector('.cultivation-search').value,search.value);
  const submit=w.actTraining('skill_point','normal');
  assert.deepEqual(calls.at(-1),['skill_point',{girl_id:ids[1],choice:'normal'}]);
  pending.shift()(null);await submit;
  assert.equal(d.querySelector('[data-skill-up="normal"]').disabled,false);
  w.selectWorkshopTab('effort');
  assert.ok(d.querySelector('[data-effort-budget]'));
  assert.equal(d.querySelector('[data-skill-line]'),null);
  a.save.girls[ids[1]].star=0;
  w.refreshCultivationViews(ids[1]);
  assert.equal(a.currentWorkshop().id,ids[0]);
  w.nav('page-squad');
  assert.equal(d.querySelector('#page-cultivation .hero-workshop'),null);
});

test('cultivation keeps the six confirmed stats across all 16 tabs and refreshes changed heroes and balances', t=>{
  const {a,d,w,calls,ids}=fixture(t);
  const stats={hp:35612,atk:2038,def:1525,spAtk:1398,spDef:1768,spd:217};
  Object.assign(a.save.card_power[ids[1]].stats,stats);
  const before=plain(a.save);
  w.nav('page-cultivation');
  const stage=d.querySelector('.cp-stage'), tabs=[...d.querySelectorAll('.ws-rail [data-workshop-tab]')].map(b=>b.dataset.workshopTab);
  assert.deepEqual([...new Set(tabs)].sort(),[
    'archive','bonds','carry','chips','curios','effort','gems','individual','overview','potential',
    'sigil','skills','talent','training','upgrade','weapon'
  ]);
  assert.equal(d.querySelectorAll('.cp-groups button').length,4);
  for (const tab of tabs) {
    w.selectWorkshopTab(tab);
    assert.equal(d.querySelector('.cp-stage'),stage,tab);
    assert.equal(d.querySelector('.cultivation-frame').dataset.tab,tab);
    assert.deepEqual([...stage.querySelectorAll('dt')].map(el=>el.textContent),['生命','物攻','物防','特攻','特防','速度']);
    assert.deepEqual([...stage.querySelectorAll('[data-stat]')].map(el=>[el.dataset.stat,el.querySelector('dd').textContent]),Object.entries(stats).map(([key,n])=>[key,n.toLocaleString()]));
  }
  w.switchWorkshopHero(ids[0]);
  assert.equal(d.querySelector('.cp-stage').dataset.workshopPortrait,ids[0]);
  assert.equal(d.querySelector('.cp-stage [data-stat=hp] dd').textContent,(1000).toLocaleString());
  assert.deepEqual(plain(a.save),before);
  assert.deepEqual(calls,[]);
  a.save.gold=321; a.save.girls[ids[0]].level=15; a.save.card_power[ids[0]].stats.hp=99001;
  w.selectWorkshopTab('upgrade');
  assert.match(d.querySelector('.cp-wallet').textContent,/321/);
  assert.equal(d.querySelector('[data-workshop-level]').textContent,'Lv.15');
  assert.equal(d.querySelector('.cp-stage [data-stat=hp] dd').textContent,(99001).toLocaleString());
});

test('the star route, skill selector and inventory operations use live catalog data without spending stock', t=>{
  const {a,d,w,calls,ids}=fixture(t);
  a.save.skill_pool={points:a.Store.profile.training.skill_pool.capacity,tick_at:Date.now()};
  const before=plain(a.save);
  w.nav('page-cultivation');
  const id=a.currentWorkshop().id;
  assert.equal(d.querySelectorAll('.cp-track .lit').length,a.save.girls[id].star);
  w.openCultivationStarRoute();
  assert.equal(d.querySelectorAll('#ws-submodal [data-star-milestone]').length,a.Store.profile.cultivation.star_growth.routes[id].length);
  a.closeSubmodal(); w.selectWorkshopTab('skills');
  w.selectCultivationSkill('passive'); w.switchWorkshopHero(ids[0]);
  assert.equal(d.querySelector('[data-skill-line]:not([hidden])').dataset.skillLine,'passive');
  for (const kind of ['chips','curios','gems']) {
    a.openArtifactSubmodal(ids[0],kind,1,'manage');
    const nav=d.querySelector('.cp-management-tabs');
    assert.ok(nav?.children.length>=2,kind);
    nav.children[1].click();
    assert.equal(nav.children[1].getAttribute('aria-pressed'),'true');
    assert.equal(d.querySelectorAll('.subm-manage-ops [data-artifact-management]>.art-mgmt-card:not([hidden])').length,1);
    assert.equal(d.querySelector('.subm-manage-ops .art-mgmt-card:not([hidden]) h4').textContent,nav.children[1].textContent);
    a.closeSubmodal();
  }
  assert.deepEqual(plain(a.save),before);
  assert.deepEqual(calls,[]);
});

test('cultivation reuses stage preparation and only updates the active squad after confirmation',async t=>{
  const {a,d,w,calls,pending,ids}=fixture(t);
  w.nav('page-cultivation'); w.selectWorkshopTab('archive');
  const before=plain(a.save),selected=a.currentWorkshop().id,next=[ids[0],ids[2]];
  w.openCultivationFormation();
  assert.ok(d.querySelector('.stage-launch [data-mode-formation="cultivation"]'));
  const failed=w.saveModeSquad('cultivation',next);
  await w.saveModeSquad('cultivation',next);
  assert.deepEqual(calls,[['squad',{squad:next}]]);
  assert.deepEqual(plain(a.save),before);
  pending.shift()(null);await failed;
  assert.deepEqual(plain(a.save),before);
  const saved=w.saveModeSquad('cultivation',next);
  a.save.squad=next; a.save.teams[0]=next; pending.shift()({});await saved;
  w.closeModal();
  assert.deepEqual([...d.querySelectorAll('[data-workshop-hero]')].slice(0,2).map(button=>button.dataset.workshopHero),[ids[2],ids[0]]);
  assert.equal(a.currentWorkshop().id,selected);
  assert.equal(a.currentWorkshop().tab,'archive');
});

test('cultivation overlays preserve the parent; tab switching, selection and failed equip stay usable',async t=>{
  const {a,d,w,calls,pending,ids}=fixture(t),id=ids[0];
  a.openWorkshop(id,'gems');
  const key=a.gemKey(a.gemTemplate('ruby','blue'));a.save.gem_inventory[key]=2;
  a.openArtifactSubmodal(id,'gems',1,'equip');
  assert.equal(a.isSubmodalOpen(),true);
  assert.equal(d.querySelector('.hero-workshop').dataset.cultivationCard,id);
  a.selectWorkshopItem(key);
  assert.equal(a.currentWorkshop().item,key);
  const equip=a.equipInArtifactSubmodal(true);
  assert.deepEqual(calls.at(-1),['gem_equip',{girl_id:id,count:1,item_id:key}]);
  pending.shift()(null);await equip;
  assert.equal(a.isSubmodalOpen(),true,'failure must retain the picker');
  for(const mode of ['manage','draw','equip'])a.openArtifactSubmodal(id,'gems',1,mode);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  assert.equal(a.isSubmodalOpen(),false);
  assert.equal(d.querySelector('#modal-mask').classList.contains('hidden'),false);
  a.openQuickLoadoutSubmodal(id);assert.equal(d.querySelectorAll('.loadout-slot-card').length,15);
  a.openCarryPickerSubmodal(id);assert.ok(d.querySelector('.subm-sticky-top'));
  a.openSigilPicker(id);a.openSigilBagSubmodal(id);assert.ok(d.querySelector('.sigil-workshop'));
  assert.doesNotMatch(d.querySelector('#ws-submodal').textContent,/undefined|NaN|演示补/);
  a.save.sigils.s1={id:'s1',family:'ember',quality:3,affixes:{hp:3,atk:4}};
  a.save.progression.weeks=[{refinements_left:1}];
  const parent=d.querySelector('.hero-workshop');
  w.openSigilRefine('s1');
  assert.ok(d.querySelector('#ws-submodal #refine-type'));
  assert.equal(d.querySelector('.hero-workshop'),parent);
  d.getElementById('refine-slot').value='1';d.getElementById('refine-type').value='atk';
  const refine=w.confirmSigilRefine('s1');assert.equal(calls.at(-1)[0],'sigil_refine');
  pending.shift()(null);await refine;
  assert.ok(d.querySelector('#ws-submodal #refine-type'),'failed refinement keeps the form');
});

test('quick upgrades send exact material intent once; late responses cannot change a new session',async t=>{
  const {a,calls,pending,ids}=fixture(t);a.openWorkshop(ids[0],'upgrade');
  const before=plain(a.save),promise=a.quickHeroUpgrade(5);await a.quickHeroUpgrade(5);
  assert.equal(calls.length,1);assert.equal(calls[0][0],'card_feed');
  assert.equal(calls[0][1].girl_id,ids[0]);assert.ok(Object.values(calls[0][1].materials).every(n=>Number.isInteger(n)&&n>0));
  assert.deepEqual(plain(a.save),before);a.Store.sessionEpoch++;pending.shift()({});await promise;
  assert.deepEqual(plain(a.save),before);
});

test('free and paid overlay summons follow server intent shapes and do not double-submit',async t=>{
  const {a,calls,pending,ids}=fixture(t);
  a.Store.serverNow=()=>Date.UTC(2026,11,7,4);
  a.openArtifactSubmodal(ids[0],'gems',1,'draw');
  const initial=a.submodalDrawArtifact('gems',10,'auto');await a.submodalDrawArtifact('gems',10,'auto');assert.deepEqual(calls,[['draw_gems',{count:10,choice:'auto'}]]);pending.shift()({artifact_loot:[]});await initial;assert.equal(a.save.daily.artifact_free?.gem_ticket,undefined);calls.length=0;
  const free=a.submodalDrawArtifact('gems',1,'free');await a.submodalDrawArtifact('gems',1,'free');
  assert.deepEqual(calls,[['draw_gems',{count:1,choice:'free',item_id:'2026-12-07'}]]);
  a.save.daily.artifact_free={gem_ticket:true};pending.shift()({artifact_loot:[]});await free;
  const paid=a.submodalDrawArtifact('gems',10,'ticket');
  assert.deepEqual(calls.at(-1),['draw_gems',{count:10,choice:'auto'}]);
  a.closeSubmodal();a.Store.sessionEpoch++;pending.shift()({artifact_loot:[]});await paid;
  assert.equal(a.isSubmodalOpen(),false);
});

test('successful quick upgrade redraws the confirmed level and re-enables the next upgrade',async t=>{
  const {a,d,pending,ids}=fixture(t);a.openWorkshop(ids[0],'upgrade');
  const operation=a.quickHeroUpgrade(1);
  a.save.girls[ids[0]].level=11;pending.shift()({});await operation;
  assert.match(d.querySelector('.xp-ledger').textContent,/Lv\.11/);
  assert.equal(d.querySelector('.xp-quick-btns button').disabled,false);
});

test('automatic socket filling consumes only confirmed inventory and stops on account changes',async t=>{
  const {a,calls,pending,ids}=fixture(t),id=ids[0],key=a.gemKey(a.gemTemplate('ruby','blue'));
  a.save.gem_inventory[key]=1;a.openWorkshop(id,'gems');
  const promise=a.autoEquipHeroArtifacts(id,'gems');await a.autoEquipHeroArtifacts(id,'gems');
  assert.equal(calls.length,1);
  a.save=plain(a.save);a.save.gem_inventory[key]=0;a.save.girls[id].gems=[key];
  pending.shift()({});await promise;assert.equal(calls.length,1,'second socket cannot consume exhausted stock');
  a.save.girls[id].gems=[];a.save.gem_inventory[key]=2;
  const late=a.autoEquipHeroArtifacts(id,'gems');a.Store.sessionEpoch++;pending.shift()({});await late;
  assert.equal(calls.length,2,'late response cannot fill another account');
});

test('all real atlas cards and every detail tab render without undefined or NaN',async t=>{
  const {a,d}=fixture(t);d.body.dataset.page='page-codex';a.renderCodex();
  assert.doesNotMatch(d.querySelector('#codex-grid').textContent,/undefined|NaN/);
  for(const girl of a.codexCards()){
    a.selectCodexHero(girl.id);
    for(const tab of ['skills','story','bonds','sources']){
      a.currentCodex().tab=tab;a.renderCodexDetail();
      assert.doesNotMatch(d.querySelector('#codex-detail').textContent,/undefined|NaN/,`${girl.id} ${tab}`);
      assert.ok(d.querySelector('.cx-hero'));assert.ok(d.querySelector('[data-codex-tab="skills"]'));
    }
    await new Promise(resolve=>setImmediate(resolve));
  }
});

test('homepage bounty uses the tournament list including tied ranks and ignores stale responses',async t=>{
  const {a,d}=fixture(t),reads=[];
  a.Store.api=async url=>{reads.push(url);return {day:{day:'2026-12-07'},board:[{rank:3,name:'甲',round:2,status:'eliminated',user_id:7},{rank:3,name:'乙',round:2,status:'eliminated',user_id:8}],me:{rank:3,name:'甲'}};};
  await a.openFleetRanking('arena');
  assert.match(reads[0],/bounty/);assert.equal(d.body.dataset.page,'page-squad');
  assert.deepEqual([...d.querySelectorAll('.rank-medal')].map(n=>n.textContent),['3','3']);
  assert.match(d.querySelector('.rank-standing').textContent,/第 3 名/);
  let resolve;a.Store.api=()=>new Promise(r=>resolve=r);
  const load=a.openFleetRanking('arena');a.Store.sessionEpoch++;resolve({day:{day:'old'},board:[]});await load;
  assert.doesNotMatch(d.querySelector('.rank-content').textContent,/old/);
});

test('ranked teams keep the original portraits; guild pages continue beyond 50',async t=>{
  const {a,d,ids}=fixture(t),reads=[];
  a.Store.api=async url=>{reads.push(url);const after=Number(new URL(url,'https://game.test').searchParams.get('after'));return {board:'guild',entries:Array.from({length:after?2:50},(_,i)=>({name:`公会${after+i+1}`,value:0,members:1,team:[{id:ids[0],level:50,star:8,training:{grade:6,plus:9}}]})),my_rank:52,my_name:'公会52',my_value:0,next:after?0:50};};
  await a.openFleetRanking('guild');
  const face=d.querySelector('.rank-faces img');
  assert.ok(face);
  assert.equal(face.getAttribute('src'),a.GIRLS.find(g=>g.id===ids[0]).img);
  assert.equal(face.getAttribute('title'),a.GIRLS.find(g=>g.id===ids[0]).name);
  assert.match(d.querySelector('.rank-faces').textContent,/Lv\.50/);
  assert.ok(d.querySelector('[data-rank-action="more"]'));
  await a.fleetRankMore();assert.equal(d.querySelectorAll('[data-rank-row]').length,52);
  assert.match(reads[1],/after=50/);assert.equal(d.querySelector('[data-rank-action="more"]'),null);
});

test('gallery preserves physical gem choices and confirms salvage before spending inventory',async t=>{
  const {a,d,w,ids,calls,pending}=fixture(t);
  const id=ids[0], own=a.save.girls[id];
  const equipped=a.gemKey(a.gemTemplate('amber','purple'));
  const spare=a.gemKey(a.gemTemplate('jade','green'));
  own.sockets=3;
  own.gems=[equipped];
  a.save.gem_inventory={[spare]:5};
  Object.assign(a.save.mats,{gem_xp_1:20,gem_xp_2:8,gem_xp_3:5});
  w.nav('page-cultivation');
  a.openWorkshop(id,'gems');
  w.openGemTraining('feed');
  const before=plain(a.save);
  assert.equal(d.querySelectorAll('.jewel-slots button:not(.gallery-button)').length,9);
  assert.equal(d.querySelector('[data-stone=gem_xp_1]').dataset.number,'20');
  assert.equal(d.querySelector('[data-stone=gem_xp_2]').dataset.number,'8');
  assert.equal(d.querySelector('[data-stone=gem_xp_3]').dataset.number,'0');
  assert.equal(d.querySelector('.stone-list [data-stone]:last-child').dataset.number,'0');
  d.querySelector('[data-stone=gem_xp_2] [data-step="-1"]').click();
  const feed=w.gemAction('feed');
  assert.deepEqual(calls.at(-1),['gem2_feed',{girl_id:id,item_id:equipped,count:1,materials:{gem_xp_1:20,gem_xp_2:7}}]);
  pending.shift()(null);await feed;
  w.switchArtifactSubmodalMode('manage');
  a.selectWorkshopItem(spare);
  w.gallerySalvage(-2);
  const cancel=w.gemAction('salvage');
  assert.match(d.querySelector('.gallery-confirm p').textContent,/×3/);
  d.querySelector('.gallery-confirm').close();
  await cancel;
  assert.equal(calls.length,1);
  const submit=w.gemAction('salvage');
  const dialog=d.querySelector('.gallery-confirm');
  dialog.returnValue='apply';dialog.close();
  await Promise.resolve();
  assert.deepEqual(calls.at(-1),['gem2_salvage',{item_id:spare,count:3}]);
  pending.shift()(null);await submit;
  assert.deepEqual(plain(a.save),before);
});

test('book filter and protected roll are reversible and stale confirmations never submit',async t=>{
  const {a,d,w,ids,calls}=fixture(t);
  const id=ids[0], own=a.save.girls[id];
  own.level=1;
  const books=a.Store.profile.training.experience.materials;
  for(const mat of books)a.save.mats[mat.id]=4;
  w.nav('page-cultivation');
  a.openWorkshop(id,'upgrade');
  w.openUpgradePicker();
  d.querySelector('[data-feed-all]').click();
  d.querySelector('[data-book-grade]').click();
  d.querySelectorAll('.gallery-options button')[1].click();
  d.querySelector('[data-book-pick]').click();
  assert.deepEqual([...d.querySelectorAll('[data-feed-material]')].map(input=>input.value),['4','4','0','0']);
  d.querySelector('[data-feed-close]').click();
  own.iv_values=[a.Store.profile.cultivation.individual.max_value,1,1,1,1,1];
  a.openWorkshop(id,'individual');
  w.workshopIVConfirm(a.currentWorkshop(),[a.Store.profile.cultivation.individual.stats[0]]);
  assert.ok(d.querySelector('#iv-max-confirm.gallery-dialog [data-iv-protect]'));
  d.querySelector('[data-iv-cancel]').click();
  const stale=w.workshopConfirm('确认消耗？');
  const dialog=d.querySelector('.gallery-confirm');
  a.openWorkshop(id,'weapon');
  dialog.returnValue='apply';dialog.close();
  assert.equal(await stale,false);
  assert.deepEqual(calls,[]);
});
