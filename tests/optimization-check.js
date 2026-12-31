const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const read = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const plain = x => JSON.parse(JSON.stringify(x));
const ids = ['c08','c06','c01','c12','c02','c20','c21'];
const flush = async () => { for(let i=0;i<15;i++) await Promise.resolve(); };

function harness(t) {
  const dom = new JSDOM(read('index.html'),{runScripts:'outside-only',pretendToBeVisual:true,url:'https://game.test/'});
  t.after(()=>dom.window.close());
  const w=dom.window,calls=[],notices=[];
  w.Store={sessionEpoch:1,authUserId:7,profile:{},ready:()=>true,mutationBusy:false,
    mutate:async(action,fields)=>{calls.push([action,plain(fields)]);return {drops:['金币 +10']};},
    serverNow:()=>Date.parse('2026-12-06T12:00:00+08:00')};
  w.requireGame=()=>w.Store.ready();w.battleRunning=false;w.BAT=null;
  w.matchMedia=()=>({matches:true});w.__notices=notices;
  w.eval(['frontend/js/data/data.js','frontend/js/shared/ui.js','frontend/js/features/progression/reform.js','frontend/js/features/arena/ladder.js',
    'frontend/js/shared/ui-sequences.js','frontend/js/features/harbor/captain.js',
    'frontend/js/features/activities/bounty.js','frontend/js/features/harbor/fleet.js','frontend/js/features/activities/guildwar.js','frontend/js/shared/formation-drag.js'].map(read).join('\n;\n')+`
    toast=message=>__notices.push(message); renderTopbar=()=>{};
    window.api={pickHomeSquadForMode,modeSquadIds,renderSquad,editFormationSlots,selectSquadSlot,selectModeSquadSlot,pickModeCrew,modeSquadPanel,showRewardHistory,playRewardReceipt,cancelUISequences,
      claimAllCaptainRewards,beginRewardReceiptBatch,finishRewardReceiptBatch,refreshFormationSelects,
      get save(){return SAVE;},setSave(value){SAVE=value;}};
    window.setArenaView=(tab,ladder,queue)=>{
      arenaTab=tab;ladderData=ladder;arenaQueue=queue;socialData={arena_enabled:true};
      if(tab==='queue')paintArenaQueue();else paintLadder();
    };
    window.bountyTest={bountyUI,resetBountyDraft,paintBounty};
    window.guildTest={guildWarUI,resetGuildWarDraft,paintGuildWar};
  `);
  w.api.setSave({squad:ids.slice(0,3),girls:Object.fromEntries(ids.map(id=>[id,{star:1,level:1,shards:0}])),gold:100,mats:{}});
  const d=w.document;d.body.dataset.page='page-squad';w.api.renderSquad();
  const native=(target,type)=>{const e=new w.Event(type,{bubbles:true,cancelable:true});Object.assign(e,{dataTransfer:{setData(){},getData(){return 'untrusted';}},clientX:10,clientY:10});target.dispatchEvent(e);return e;};
  const drag=(from,to)=>{native(from,'dragstart');native(to,'dragover');native(to,'drop');};
  const pointer=(target,type,x,y,id=1)=>{const e=new w.MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperties(e,{pointerType:{value:'touch'},pointerId:{value:id},isPrimary:{value:true}});target.dispatchEvent(e);return e;};
  return {w,d,api:w.api,calls,notices,native,drag,pointer};
}

test('main formation drags reserves onto slots, removes to bench and never edits authoritative state',async t=>{
  const h=harness(t),before=plain(h.api.save);
  h.drag(h.d.querySelector('#owned-list [data-id="c21"]'),h.d.querySelector('[data-squad-slot="1"]'));
  await flush();assert.deepEqual(h.calls,[['squad',{squad:['c08','c21','c01']}]]);assert.deepEqual(plain(h.api.save),before);
  h.drag(h.d.querySelector('[data-squad-id="c08"]'),h.d.querySelector('#owned-list'));
  await flush();assert.deepEqual(h.calls[1],['squad',{squad:['c06','c01']}]);
  h.native(h.d.querySelector('[data-squad-slot="0"]'),'drop');assert.equal(h.calls.length,2,'external payload ignored');
});

test('touch mode drag supports reserve placement, cancellation and stale-account rejection',async t=>{
  const h=harness(t);h.d.body.dataset.page='page-stage';
  h.d.querySelector('#stage-detail').innerHTML=h.api.modeSquadPanel('voyage');
  let source=h.d.querySelector('[data-mode-reserve="c21"]'),target=h.d.querySelector('[data-mode-slot="5"]');
  h.d.elementFromPoint=()=>target;
  h.pointer(source,'pointerdown',10,10);h.pointer(h.d,'pointermove',80,80);
  assert.ok(h.d.querySelector('.formation-ghost'));assert.ok(target.classList.contains('formation-drop-target'));
  h.pointer(h.d,'pointerup',80,80);await flush();
  assert.deepEqual(h.calls,[['mode_squad',{choice:'voyage',squad:['c08','c06','c01','c21']}]]);
  assert.equal(h.d.querySelector('.formation-ghost'),null);
  source=h.d.querySelector('[data-mode-reserve="c20"]');target=h.d.querySelector('[data-mode-slot="0"]');
  h.pointer(source,'pointerdown',10,10);h.pointer(h.d,'pointermove',80,80);h.w.Store.sessionEpoch++;
  h.pointer(h.d,'pointerup',80,80);assert.equal(h.calls.length,1);assert.equal(h.d.querySelector('.formation-ghost'),null);
});

test('mode drag removes to reserve while preserving the minimum roster',async t=>{
  const h=harness(t);h.d.body.dataset.page='page-stage';
  const mount=h.d.querySelector('#stage-detail');mount.innerHTML=h.api.modeSquadPanel('voyage');
  h.drag(mount.querySelector('[data-mode-slot="0"]'),mount.querySelector('.mode-reserves'));await flush();
  assert.deepEqual(h.calls[0],['mode_squad',{choice:'voyage',squad:['c06','c01']}]);
  h.api.save.squad=['c08'];mount.innerHTML=h.api.modeSquadPanel('voyage');
  h.drag(mount.querySelector('[data-mode-slot="0"]'),mount.querySelector('.mode-reserves'));await flush();
  assert.equal(h.calls.length,1);assert.match(h.notices.at(-1),/至少保留/);
});

test('two-team draft drag swaps across teams without sending or mutating a save, and locked controls reject drops',async t=>{
  const h=harness(t);h.d.body.dataset.page='page-growth';h.w.updateGrowthTeams=()=>{};
  const root=h.d.createElement('div');root.dataset.formationSelects='growth';
  root.innerHTML=[0,1].map(team=>`<fieldset>${Array.from({length:6},(_,slot)=>`<label><select><option value="">空位</option>${ids.map((id,i)=>`<option value="${id}" ${slot===0&&i===team?'selected':''}>${id}</option>`).join('')}</select></label>`).join('')}</fieldset>`).join('');
  h.d.querySelector('#page-growth').append(root);h.api.refreshFormationSelects(root);
  h.drag(root.querySelector('[data-formation-slot="0,0"]'),root.querySelector('[data-formation-slot="1,0"]'));await flush();
  assert.equal(root.querySelectorAll('select')[0].value,'c06');assert.equal(root.querySelectorAll('select')[6].value,'c08');
  assert.deepEqual(h.calls,[]);assert.deepEqual(plain(h.api.save.squad),ids.slice(0,3));
  root.querySelectorAll('select').forEach(s=>s.disabled=true);h.api.refreshFormationSelects(root);
  h.drag(root.querySelector('[data-formation-slot="0,0"]'),root.querySelector('[data-formation-slot="1,0"]'));
  assert.equal(root.querySelectorAll('select')[0].value,'c06');
});

test('three-team arena swaps across teams, supports bench removal and honors the cutoff',async t=>{
  const h=harness(t);h.d.body.dataset.page='page-bounty';h.w.Store.serverNow=()=>50000;
  const api=h.w.bountyTest,view={day:{day:'2026-12-06',status:'open',round:0,wait_seconds:300},cutoff:100000,start:200000,lock_at:170000,
    can_edit:true,intent_choice:'2026-12-06:0',board:[],history:[],offers:[],rewards:[],me:{status:'active',version:1,squads:[['c08'],['c06'],['c01']],power:[1,2,3]}};
  api.bountyUI.view=view;api.bountyUI.epoch=1;api.resetBountyDraft(view);api.paintBounty();
  const slot=(team,i=0)=>h.d.querySelector(`[data-bounty-team="${team}"][data-bounty-slot="${i}"]`);
  h.drag(slot(0),slot(2));await flush();
  assert.equal(api.bountyUI.draft[0][0],'c01');assert.equal(api.bountyUI.draft[2][0],'c08');assert.equal(api.bountyUI.dirty,true);
  h.drag(slot(1),h.d.querySelector('[data-formation-bench="bounty"]'));await flush();assert.equal(api.bountyUI.draft[1][0],'');
  h.w.Store.serverNow=()=>100000;h.drag(slot(0),slot(1));assert.equal(api.bountyUI.draft[1][0],'');
  assert.deepEqual(h.calls,[]);assert.equal(view.me.squads[0][0],'c08');
});

test('guild war drag edits only the draft and refuses a changed server version',async t=>{
  const h=harness(t);h.d.body.dataset.page='page-guildwar';h.w.Store.serverNow=()=>1000;
  const api=h.w.guildTest,view={next:{id:'2026-12-07',start_at:100000,end_at:604900000},can_edit:true,guild:{code:'A',name:'舰队',member_limit:55},
    me:{status:'open',version:1,squad:['c08','c06']},entries:[],history:[],board:[],matches:[],islands:[],my_guild_code:'A'};
  api.guildWarUI.view=view;api.guildWarUI.epoch=1;api.resetGuildWarDraft(view);api.paintGuildWar();
  h.drag(h.d.querySelector('[data-formation-bench="guildwar"] [data-gw-reserve="c21"]'),h.d.querySelector('[data-gw-slot="1"]'));await flush();
  assert.equal(api.guildWarUI.draft[1],'c21');assert.equal(api.guildWarUI.dirty,true);
  const first=h.d.querySelector('[data-gw-slot="0"]');h.native(first,'dragstart');view.me.version++;
  h.native(h.d.querySelector('[data-gw-slot="2"]'),'drop');assert.equal(api.guildWarUI.draft[2],'');
  assert.deepEqual(h.calls,[]);assert.deepEqual(view.me.squad,['c08','c06']);
});

test('vertical touch swipe over guild war cards yields to page scroll and mobile scroll rules remain active',async t=>{
  const h=harness(t);h.d.body.dataset.page='page-guildwar';h.w.Store.serverNow=()=>1000;
  const api=h.w.guildTest,view={next:{id:'2026-12-07',start_at:100000,end_at:604900000},can_edit:true,guild:{code:'A',name:'舰队',member_limit:55},
    me:{status:'open',version:1,squad:['c08','c06']},entries:[],history:[],board:[],matches:[],islands:[],my_guild_code:'A'};
  api.guildWarUI.view=view;api.guildWarUI.epoch=1;api.resetGuildWarDraft(view);api.paintGuildWar();
  const source=h.d.querySelector('[data-formation-bench="guildwar"] [data-gw-reserve="c21"]');
  const target=h.d.querySelector('[data-gw-slot="2"]');
  h.d.elementFromPoint=()=>target;
  h.pointer(source,'pointerdown',40,40);
  const move=h.pointer(h.d,'pointermove',44,90);
  assert.equal(move.defaultPrevented,false);
  assert.equal(h.d.querySelector('.formation-ghost'),null);
  h.pointer(h.d,'pointerup',44,90);await flush();
  assert.equal(api.guildWarUI.draft[2],'');assert.equal(api.guildWarUI.dirty,false);
  const daylight=read('frontend/css/features/daylight.css'),port=read('frontend/css/features/port.css');
  assert.match(daylight,/\.page\.active:where\(:not\(/);
  assert.doesNotMatch(daylight,/touch-action:\s*none/);
  assert.match(port,/\.port-view\.active\s*\{[^}]*overflow-y:auto/);
  assert.match(port,/#gw-panel-rewards,#gw-panel-islands\)\s*\{\s*overflow:visible/);
});

test('all subpages have a working return path and nested pages unwind without stale voyage layout',t=>{
  const h=harness(t);
  for(const name of ['Home','Gacha','Squad','Stage','Modes','Bag','Shop','Arena','Captain','Festival','Fleet','HarborMail','Growth','Adventure','Tower','Bounty','GuildWar','Cases','Codex','SevenDay'])h.w['render'+name]=()=>{};
  h.w.refreshModes=()=>{};h.w.stopArenaPolling=()=>{};h.w.sevenDayVisible=()=>true;
  for(const page of h.d.querySelectorAll('.page')){
    if(['page-home','page-squad','page-cultivation','page-stage','page-captain','page-battle'].includes(page.id))continue;
    h.w.nav('page-home');h.w.nav(page.id);
    assert.equal(h.d.querySelector('#subpage-bar').hidden,false,page.id);
    h.w.navigateBackFromSubpage();assert.equal(h.d.body.dataset.page,'page-home',page.id);
  }
  h.w.nav('page-shop');h.w.nav('page-bag');h.w.navigateBackFromSubpage();assert.equal(h.d.body.dataset.page,'page-shop');
  h.w.navigateBackFromSubpage();assert.equal(h.d.body.dataset.page,'page-home');
  h.d.body.dataset.voyage='open';h.w.nav('page-fleet');assert.equal(h.d.body.dataset.voyage,undefined);
  h.w.nav('page-missing');assert.equal(h.d.body.dataset.page,'page-fleet');
});

test('reward batches show all confirmed drops once, escape closes and account changes erase receipts',async t=>{
  const h=harness(t),batch=h.api.beginRewardReceiptBatch('每日任务收获');
  h.api.playRewardReceipt('captain_task',{drops:['金币 +10','经验 +20']});
  h.api.playRewardReceipt('captain_chest',{drops:['招募券 ×1']});
  assert.equal(h.d.querySelector('#reward-receipt'),null);
  h.api.finishRewardReceiptBatch(batch);
  await new Promise(resolve=>h.w.setTimeout(resolve,0));
  assert.match(h.d.querySelector('#reward-reveal').textContent,/每日任务收获 · 2 项/);
  assert.equal(h.d.querySelectorAll('.reward-reveal-details li').length,3);
  h.d.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(h.d.querySelector('#reward-reveal'),null);
  h.api.showRewardHistory();
  assert.equal(h.d.querySelectorAll('.reward-history-notes li').length,3);
  h.w.Store.authUserId++;h.api.cancelUISequences();h.api.showRewardHistory();
  assert.doesNotMatch(h.d.querySelector('#reward-receipt').textContent,/金币 \+10/);
});

test('daily claim all serializes eligible claims, stops on uncertainty and blocks double clicks',async t=>{
  const h=harness(t);h.d.body.dataset.page='page-captain';
  h.api.save.captain={level:1,xp:0};h.api.save.daily={date:'2026-12-06',captain_log:{supplies:{},claimed:{},chests:{},progress:{a:1,b:1,c:0}}};
  h.w.Store.profile.captain_rules={tasks:['a','b','c'].map(id=>({id,name:id,target:1,points:10,gold:10,xp:1})),supplies:[],chests:[]};
  let release;
  h.w.Store.mutate=(action,fields)=>{h.calls.push([action,plain(fields)]);return new Promise(resolve=>{release=resolve;});};
  const claiming=h.api.claimAllCaptainRewards();await h.api.claimAllCaptainRewards();
  assert.equal(h.calls.length,1);assert.equal(h.calls[0][1].item_id,'2026-12-06:a');
  release({drops:['金币 +10']});await flush();assert.equal(h.calls.length,2);
  release(null);await claiming;
  assert.deepEqual(plain(h.api.save.daily.captain_log.claimed),{});
  assert.equal(h.calls[1][1].item_id,'2026-12-06:b');assert.match(h.notices.at(-1),/剩余奖励/);
});

test('slot editor preserves draft gaps and never mutates its source', t => {
  const {api} = harness(t), teams = [['c08','c06'],['c01']];
  const next = api.editFormationSlots(teams,1,0,'c06');
  assert.deepEqual(plain(next), [['c08','c01','','','',''],['c06','','','','','']]);
  assert.deepEqual(plain(api.editFormationSlots(next,0,0,'')[0]),['','c01','','','','']);
  assert.equal(api.editFormationSlots(teams,0,6,'c08'),null);
  assert.deepEqual(teams,[['c08','c06'],['c01']]);
});

test('single slot selection keeps roster nodes and activity saves stay scoped', async t => {
  const {api,d,w,calls} = harness(t);
  const reserve = d.querySelector('#owned-list [data-id="c21"]');
  await api.selectSquadSlot(0);
  assert.equal(d.querySelector('#owned-list [data-id="c21"]'),reserve);
  assert.equal(d.querySelector('[data-squad-id="c08"]').getAttribute('aria-pressed'),'true');
  await api.selectSquadSlot(0);
  assert.equal(d.querySelector('[data-squad-id="c08"]').getAttribute('aria-pressed'),'false');
  d.body.dataset.page='page-tower';
  let refreshed=0;
  w.refreshTowerDeck=()=>{refreshed++;};
  const mount = d.querySelector('#stage-detail');
  mount.innerHTML=api.modeSquadPanel('tower');
  const search=mount.querySelector('input');
  search.value='保留筛选';
  api.selectModeSquadSlot('tower',1);
  assert.equal(mount.querySelector('input'),search);
  assert.equal(mount.querySelector('[data-mode-slot="1"]').getAttribute('aria-pressed'),'true');
  assert.equal(calls.length,0);
  const pending=api.pickModeCrew('tower','c21');
  assert.equal(mount.querySelector('input'),search);
  api.pickModeCrew('tower','c12');
  await pending;
  assert.equal(refreshed,1);
  assert.deepEqual(calls,[['mode_squad',{choice:'tower',squad:['c08','c21','c01']}]]);
  assert.equal(mount.querySelector('input'),search);
  assert.equal(search.value,'保留筛选');
  api.save.tower={locked:{squad:['c08','c06','c01']}};
  api.selectModeSquadSlot('tower',0);
  await api.pickModeCrew('tower','c12');
  assert.equal(calls.length,1);
  d.body.dataset.page='page-stage';
  mount.innerHTML=api.modeSquadPanel('voyage');
  api.selectModeSquadSlot('voyage',0);
  w.Store.sessionEpoch++;
  await api.pickModeCrew('voyage','c21');
  assert.deepEqual(calls[1],['mode_squad',{choice:'voyage',squad:['c08','c06','c01','c21']}]);
});

test('saving a home preset refreshes arena entry and matchmaking without changing the registered defense',async t=>{
  const {w,d,api,calls}=harness(t);
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose();};
  w.SITE={quotaPerE:1};w.SITE_ACCOUNT={name:'测试'};
  d.body.dataset.page='page-arena';
  const home=[ids[0]],other=[ids[2],ids[1]];
  Object.assign(api.save,{teams:[home,other,[],[]],team_on:1,squad:home,mode_squads:{},daily:{},power:10,
    card_power:{[ids[2]]:{total:33},[ids[1]]:{total:11}}});
  w.Store.mutate=async(action,fields)=>{
    calls.push([action,plain(fields)]);
    api.save.mode_squads[fields.choice]=fields.squad;
    return {save:api.save};
  };
  const defense=[{id:ids[0]}];
  w.setArenaView('queue',{me:{squad:defense,rank:4}},{status:'idle',quota:10});
  const leader=()=>d.querySelector('.arena-duel-team img').getAttribute('src');
  const prior=leader();
  api.pickHomeSquadForMode('arena');
  const picker=d.querySelector('.home-squad-picker');
  picker.querySelector('input[value="1"]').click();
  await picker.querySelector('form').onsubmit({preventDefault(){}});
  assert.notEqual(leader(),prior);
  assert.equal(d.querySelector('#arena-summary .duel-avatar img').getAttribute('src'),leader());
  assert.match(d.querySelector('.arena-duel-team').textContent,/44/);
  assert.deepEqual(defense,[{id:ids[0]}]);
  assert.deepEqual(api.save.squad,home);
  assert.deepEqual(calls,[['mode_squad',{choice:'arena',squad:other}]]);
});

test('using home presets saves a copy per mode and rejected selections leave both squads untouched',async t=>{
  const {w,d,api,calls,notices}=harness(t);
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose();};
  const home=ids.slice(0,3), other=[ids[1],ids[0],ids[3]];
  Object.assign(api.save,{teams:[home,other,[],[]],team_on:1,mode_squads:{weekly_boss:other}});
  w.Store.mutate=async (action,fields)=>{
    calls.push([action,plain(fields)]);
    api.save.mode_squads[fields.choice]=fields.squad;
    return {save:api.save};
  };
  async function choose(mode,index,change) {
    api.pickHomeSquadForMode(mode);
    const picker=d.querySelector('.home-squad-picker');
    assert.ok(picker.querySelector('input[value="3"]').disabled);
    picker.querySelector(`input[value="${index}"]`).click();
    change?.();
    await picker.querySelector('form').onsubmit({preventDefault(){}});
  }
  await choose('voyage',0);
  await choose('tower',1);
  await choose('arena',1);
  assert.deepEqual(calls.map(c=>c[1].choice),['voyage','tower','arena']);
  assert.deepEqual(calls[1][1].squad,other);
  assert.notEqual(api.modeSquadIds('tower'),other);
  assert.deepEqual(api.save.squad,home);
  assert.deepEqual(api.save.mode_squads.weekly_boss,other);
  api.save.daily={adventure:{crew:{[ids[0]]:{hp:0}}}};
  await choose('adventure',1);
  assert.match(notices.at(-1),/退场/);
  await choose('tower',0,()=>{api.save.tower={locked:{squad:other}};});
  await choose('expedition',1,()=>{w.Store.sessionEpoch++;});
  assert.equal(calls.length,3);
});
