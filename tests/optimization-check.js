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
  w.eval(['frontend/js/data/data.js','frontend/js/shared/ui.js','frontend/js/features/progression/reform.js',
    'frontend/js/shared/ui-sequences.js','frontend/js/features/harbor/captain.js',
    'frontend/js/features/activities/bounty.js','frontend/js/features/harbor/fleet.js','frontend/js/features/activities/guildwar.js','frontend/js/shared/formation-drag.js'].map(read).join('\n;\n')+`
    toast=message=>__notices.push(message); renderTopbar=()=>{};
    window.api={renderSquad,modeSquadPanel,showRewardHistory,playRewardReceipt,cancelUISequences,
      claimAllCaptainRewards,beginRewardReceiptBatch,finishRewardReceiptBatch,refreshFormationSelects,
      get save(){return SAVE;},setSave(value){SAVE=value;}};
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
