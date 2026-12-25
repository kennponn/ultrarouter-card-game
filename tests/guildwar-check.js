const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
function fixture(t){
  const dom=new JSDOM('<body data-page="page-guildwar"><div id="guildwar-body"></div></body>',{pretendToBeVisual:true,url:'https://game.test/gacha/'});t.after(()=>dom.window.close());
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const save={girls:{c01:{star:3},c02:{star:3}},squad:['c01','c02']};
  const view={server_now:1000,next:{id:'2026-12-07',start_at:100000,end_at:604900000},can_edit:true,guild:{code:'A',name:'舰队',member_limit:55},me:{status:'open',version:1,squad:['c01','c02']},entries:[],history:[],board:[],matches:[],islands:[],my_guild_code:'A'};
  const calls=[],reads=[],plays=[],timers=[],delays=[],alerts=[],modals=[],store={sessionEpoch:1,serverNow:()=>1000,ready:()=>true,api:async url=>{reads.push(url);return view;},applyState:()=>{},mutate:async(a,f)=>{calls.push([a,JSON.parse(JSON.stringify(f))]);return null;}};
  dom.window.confirm=()=>true;dom.window.scrollTo=()=>{};
  const ctx=vm.createContext({SAVE:save,Store:store,GIRLS:[{id:'c01',name:'一'},{id:'c02',name:'二'}],SITE:{ep:{guildwar:'/war',guildwarReport:'/war/report',guildwarReplay:'/war/replay'}},document:dom.window.document,window:dom.window,esc:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),toast:message=>alerts.push(message),requireGame:()=>true,nav:()=>{},showActivityBattle:(...args)=>{plays.push(args);api.setGuildWarReplayContext(args[2]);dom.window.document.body.dataset.page="page-battle";},showModal:html=>modals.push(html),closeModal:()=>{},renderTopbar:()=>{},setTimeout:(fn,delay)=>{timers.push(fn);delays.push(delay);return timers.length;},clearTimeout:()=>{}});
  vm.runInContext(fs.readFileSync('frontend/js/features/harbor/fleet.js','utf8'),ctx);
  const api=vm.runInContext(fs.readFileSync('frontend/js/features/activities/guildwar.js','utf8')+';({guildWarUI,guildWarClick,guildWarChange,guildWarLegal,resetGuildWarDraft,paintGuildWar,renderGuildWar,guildWarTick,guildWarEditable,playGuildWarReplay,startGuildWarSequence,cancelGuildWarReplay,setGuildWarReplayContext,finishGuildWarSequence,retryGuildWarSequence,guildWarReplayStatsMarkup,stopGuildWarUpdates})',ctx);
  api.guildWarUI.view=view;api.guildWarUI.epoch=1;api.resetGuildWarDraft(view);api.paintGuildWar();return {api,view,save,calls,reads,plays,timers,delays,alerts,modals,store,document:dom.window.document};
}

test('registration power follows the signed snapshot and never the main team or unsaved edits',async t=>{
  const f=fixture(t), field=k=>f.document.querySelector('[data-gw-'+k+']')?.textContent;
  f.save.power=998877;
  f.save.card_power={c01:{total:1200},c02:{total:3100}};
  f.view.me.power=4567;
  f.api.paintGuildWar();
  assert.equal(field('power'),'4,567');
  assert.equal(field('estimate'),undefined);
  await f.api.guildWarClick({target:f.document.querySelector('[data-gw-clear-slot="1"]')});
  assert.equal(field('power'),'4,567');
  assert.equal(field('estimate'),'1,200');
  f.view.me.status='cancelled';
  f.api.paintGuildWar();
  assert.equal(field('power'),undefined);
  assert.equal(field('estimate'),'1,200');
  assert.deepEqual(f.calls,[]);
});

test('guild war shows stars only on the owner’s lineup, bench and signed squad',async t=>{
  const f=fixture(t);
  f.store.authUserId=7;
  f.save.girls.c02.star=12;
  f.view.entries=[{user_id:8,name:'同名',squad:['c02','c01']},{user_id:7,name:'同名',squad:['c02','c01']}];
  f.api.paintGuildWar();
  for(const selector of ['.war-six-grid','.war-bench-grid']) {
    const el=f.document.querySelector(selector);
    assert.match(el.textContent,/12 星/);assert.match(el.textContent,/3 星/);
  }
  await f.api.guildWarClick({target:f.document.querySelector('[data-gw-roster="0"]')});
  assert.doesNotMatch(f.document.querySelector('dialog[open]').textContent,/★|\d\s*星/);
  await f.api.guildWarClick({target:f.document.querySelector('[data-gw-roster="1"]')});
  assert.match(f.document.querySelector('dialog[open]').textContent,/12 星/);
  delete f.store.authUserId;
  await f.api.guildWarClick({target:f.document.querySelector('[data-gw-roster="1"]')});
  assert.equal(f.document.querySelectorAll('dialog[open] .slot-stars').length,0);
  assert.equal(f.api.guildWarLegal(),true);
  f.save.girls.c01.star=0;
  assert.equal(f.api.guildWarLegal(),false);
});

test('reference tabs support the keyboard and opening rules or restoring the inline draft never registers',async t=>{
  const {api,document,calls}=fixture(t);
  assert.ok(document.querySelector('.war-hero-stage').style.getPropertyValue('--hero-art').includes('https://game.test/gacha/assets/guild-v2/banner-guildwar.webp'));
  document.querySelector('#gw-tab-entry').dispatchEvent(new document.defaultView.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  assert.equal(api.guildWarUI.section,'ranking');assert.equal(document.activeElement.id,'gw-tab-ranking');
  assert.equal(document.querySelector('#gw-panel-entry').hidden,true);assert.equal(document.querySelector('#gw-panel-ranking').hidden,false);
  await api.guildWarClick({target:document.querySelector('[data-gw-rules]')});assert.equal(document.querySelector('#gw-rules').open,true);
  await api.guildWarClick({target:document.querySelector('#gw-rules [data-gw-close]')});assert.equal(document.querySelector('#gw-rules').open,false);
  await api.guildWarClick({target:document.querySelector('[data-gw-edit="0"]')});
  await api.guildWarClick({target:document.querySelector('[data-gw-pick="c02"]')});
  assert.equal(api.guildWarUI.draft[0],'c02');assert.equal(calls.length,0);
  await api.guildWarClick({target:document.querySelector('[data-gw-reload]')});
  assert.equal(api.guildWarUI.draft[0],'c01');assert.equal(calls.length,0);
});
test('war report opens in its reference dialog and replay releases the modal',async t=>{
  const f=fixture(t),match={edition:'2026-12-07',round:1,slot:0,left_code:'A',right_code:'B',left_name:'A',right_name:'B',status:'played'};
  f.view.edition={id:match.edition};f.view.matches=[match];f.api.paintGuildWar();
  const report={match,bouts:[{...match,wave:1,pair:0,left_name:'甲',right_name:'乙'}]};
  f.store.api=async url=>url.includes('/replay')?{mode:'guildwar',report:{}}:report;
  await f.api.guildWarClick({target:f.document.querySelector('[data-gw-report]')});
  assert.equal(f.document.querySelector('#guildwar-report').open,true);assert.ok(f.document.querySelector('.war-wave .war-pair'));
  await f.api.guildWarClick({target:f.document.querySelector('[data-gw-replay]')});
  assert.equal(f.document.querySelector('#guildwar-report').open,false);assert.equal(f.plays.length,1);assert.equal(f.calls.length,0);
});
test('continuous replay starts at page one and carries only a server replay cursor',async t=>{
  const f=fixture(t),match={edition:'2026-12-07',round:1,slot:0,status:'played'};
  f.api.guildWarUI.report={match,bouts:[{wave:26,pair:0}]};
  f.store.api=async url=>{f.reads.push(url);return url.includes('/report')?{bouts:[{wave:1,pair:0}]}:{mode:'guildwar',report:{},guildwar:{next:{wave:1,pair:1}}};};
  await f.api.startGuildWarSequence();
  assert.match(f.reads[0],/page=1$/);assert.match(f.reads[1],/wave=1&pair=0$/);
  assert.equal(f.plays[0][2].automatic,true);assert.equal(f.calls.length,0);
});

test('automatic replay follows the saved cursor once, retries errors and stops at the final bout',async t=>{
  const f=fixture(t),cursor={edition:'2026-12-07',round:1,slot:0,wave:1,pair:0};
  const receipt={mode:'guildwar',report:{},guildwar:{next:{wave:2,pair:0}}};
  f.store.api=async()=>receipt;await f.api.playGuildWarReplay(cursor,true);
  const battle={activityBattle:receipt};assert.equal(f.api.finishGuildWarSequence(battle),true);
  const count=f.timers.length;assert.equal(f.api.finishGuildWarSequence(battle),true);assert.equal(f.timers.length,count);
  f.store.api=async url=>{f.reads.push(url);throw Error('offline');};await f.timers.at(-1)();
  assert.match(f.modals.at(-1),/重试下一场/);assert.equal(f.plays.length,1);
  f.store.api=async url=>{f.reads.push(url);return {mode:'guildwar',report:{},guildwar:{cards:[[],[]]}};};
  await f.api.retryGuildWarSequence();assert.equal(f.plays.length,2);assert.match(f.reads.at(-1),/wave=2&pair=0$/);
  assert.equal(f.api.finishGuildWarSequence({activityBattle:f.plays[1][0]}),false);assert.equal(f.calls.length,0);
});

test('stop during a queued continuation prevents all subsequent reads',async t=>{
  const f=fixture(t);const receipt={mode:'guildwar',report:{},guildwar:{next:{wave:2,pair:0}}};
  f.store.api=async url=>{f.reads.push(url);return receipt;};
  await f.api.playGuildWarReplay({edition:'2026-12-07',round:1,slot:0,wave:1,pair:0},true);
  f.api.finishGuildWarSequence({activityBattle:receipt});const resume=f.timers.at(-1);
  f.api.cancelGuildWarReplay();await resume();assert.equal(f.reads.length,1);assert.equal(f.plays.length,1);
});

test('repeated continuation retries share one request and start the saved bout once',async t=>{
  const f=fixture(t),receipt={mode:'guildwar',report:{},guildwar:{next:{wave:2,pair:0}}};
  f.store.api=async()=>receipt;
  await f.api.playGuildWarReplay({edition:'2026-12-07',round:1,slot:0,wave:1,pair:0},true);
  f.api.finishGuildWarSequence({activityBattle:receipt});
  let resolve,reads=0;f.store.api=()=>{reads++;return new Promise(r=>resolve=r);};
  const retries=Array.from({length:10},()=>f.api.retryGuildWarSequence());
  assert.equal(reads,1);resolve({mode:'guildwar',report:{},guildwar:{cards:[[],[]]}});await Promise.all(retries);
  assert.equal(f.plays.length,2);assert.equal(f.calls.length,0);
});

test('a replay error after leaving the battle cannot open an interruption dialog',async t=>{
  const f=fixture(t);f.document.body.dataset.page='page-battle';let reject;
  f.store.api=()=>new Promise((_,r)=>reject=r);
  const pending=f.api.playGuildWarReplay({edition:'2026-12-07',round:1,slot:0,wave:1,pair:0},true);
  f.document.body.dataset.page='page-home';reject(Error('offline'));await pending;
  assert.equal(f.modals.length,0);assert.equal(f.alerts.length,0);
});

test('leaving, switching accounts or cancelling suppress delayed replay results',async t=>{
  const f=fixture(t),cursor={edition:'2026-12-07',round:1,slot:0,wave:1,pair:0};
  for(const change of [()=>f.api.cancelGuildWarReplay(),()=>f.store.sessionEpoch++,()=>f.document.body.dataset.page='page-home']){
    f.document.body.dataset.page='page-guildwar';let resolve;f.store.api=()=>new Promise(r=>resolve=r);
    const pending=f.api.playGuildWarReplay(cursor,false);change();resolve({mode:'guildwar',report:{}});await pending;
  }
  assert.equal(f.plays.length,0);
});

test('opening a different report invalidates an earlier replay request',async t=>{
  const f=fixture(t);f.view.edition={id:'2026-12-07'};let resolve;
  f.store.api=()=>new Promise(r=>resolve=r);
  const pending=f.api.playGuildWarReplay({edition:'2026-12-07',round:1,slot:0,wave:1,pair:0},false);
  f.store.api=async()=>({match:{edition:'2026-12-07',round:2,slot:0},bouts:[]});
  const b=f.document.createElement('button');b.dataset.gwReport='2,0';await f.api.guildWarClick({target:b});
  resolve({mode:'guildwar',report:{}});await pending;assert.equal(f.plays.length,0);
});

test('stored per-card statistics and waiting rosters escape names and preserve missing-history notices',t=>{
  const f=fixture(t);f.api.guildWarUI.report={match:{round:1,left_name:'A',right_name:'B'},bouts:[],waiting:[{wave:2,left:[1],right:[]}],stats:[{members:1,active:1,fallen:0,eliminated:0,hp:10,max_hp:100,damage:80,roster:[{id:1,name:'<img src=x>',squad:['c01'],combat_complete:false,combat:[{girl_id:'c01',name:'<script>x</script>',damage:80,healing:12}]}]}]};
  f.api.paintGuildWar();assert.match(f.document.body.textContent,/实际治疗 12/);assert.match(f.document.body.textContent,/早期角色统计不完整/);assert.match(f.document.body.textContent,/第 2 波/);assert.equal(f.document.querySelector('#guildwar-report img,script'),null);
});
test('guild war saves an independent full squad with edition and optimistic version',async t=>{
  const f=fixture(t);f.api.guildWarUI.draft=['c02','c01','','','',''];
  await f.api.guildWarClick({target:f.document.querySelector('[data-gw-save]')});
  assert.deepEqual(f.calls,[['guildwar_save',{choice:'2026-12-07',count:1,squad:['c02','c01']}]]);assert.deepEqual(f.save.squad,['c01','c02']);
});
test('duplicate, unowned and empty squads cannot register',t=>{
  const f=fixture(t);for(const ids of [[],['c01','c01'],['missing']]){f.api.guildWarUI.draft=ids;f.api.paintGuildWar();assert.equal(f.api.guildWarLegal(),false);assert.equal(f.document.querySelector('[data-gw-save]').disabled,true);}
});
test('exact cutoff locks controls and a stale enabled button cannot submit',async t=>{
  const f=fixture(t),button=f.document.querySelector('[data-gw-save]');f.store.serverNow=()=>100000;await f.api.guildWarClick({target:button});assert.equal(f.calls.length,0);f.api.guildWarTick();assert.equal(f.document.querySelector('[data-gw-slot]').disabled,true);
});
test('polls preserve drafts and reject a changed registration version or edition',async t=>{
  const f=fixture(t);f.api.guildWarUI.draft=['c02'];f.api.guildWarUI.dirty=true;f.view.me.version=2;
  await f.api.renderGuildWar();assert.equal(f.api.guildWarUI.draft[0],'c02');assert.equal(f.document.querySelector('[data-gw-save]').disabled,true);assert.match(f.document.body.textContent,/草稿已保留/);
  f.view.next.id='2026-12-14';await f.api.renderGuildWar();assert.equal(f.api.guildWarUI.next,'2026-12-07');assert.equal(f.api.guildWarEditable(),false);
});
test('old island income is claimable without current membership and only submits server version',async t=>{
  const f=fixture(t);f.view.guild=null;f.view.can_edit=false;f.view.islands=[{edition:'2026-11-30',guild_name:'旧公会',rank:2,numerator:2,denominator:1,end_at:500,version:4,hourly:{gold:1000,gem_xp_1:2},available:{gold:123,gem_xp_1:0}}];f.api.paintGuildWar();
  assert.equal(f.document.querySelector('[data-gw-save]').disabled,true);await f.api.guildWarClick({target:f.document.querySelector('[data-gw-resource="gold"]')});assert.deepEqual(f.calls[0],['guildwar_claim',{choice:'2026-11-30',count:4,item_id:'gold'}]);assert.equal(f.document.querySelector('[data-gw-resource="gem_xp_1"]').disabled,true);
});
test('public completed reports and original replay do not mutate rewards',async t=>{
  const f=fixture(t);f.view.edition={id:'2026-12-07',status:'settled',guilds:2};f.view.matches=[{edition:'2026-12-07',round:1,slot:0,left_code:'B',right_code:'C',left_name:'B',right_name:'C',status:'played',winner:'B',low:1,high:2}];f.api.paintGuildWar();
  const report={match:f.view.matches[0],bouts:[{edition:'2026-12-07',round:1,slot:0,wave:2,pair:0,left_name:'甲',right_name:'乙',left_out:'',right_out:'超时淘汰',decision:'生命比例裁定'}]};
  f.store.api=async url=>{f.reads.push(url);return url.includes('/replay')?{mode:'guildwar',report:{}}:report;};
  await f.api.guildWarClick({target:f.document.querySelector('[data-gw-report]')});assert.match(f.document.body.textContent,/超时淘汰/);
  await f.api.guildWarClick({target:f.document.querySelector('[data-gw-replay]')});assert.equal(f.reads[1],'/war/replay?edition=2026-12-07&round=1&slot=0&wave=2&pair=0');assert.equal(f.plays.length,1);assert.equal(f.calls.length,0);
});
test('in-progress details are private while current and former participants can access',t=>{
  const f=fixture(t);f.view.edition={id:'2026-12-07'};f.view.matches=[{round:1,slot:0,left_code:'B',right_code:'C',status:'active',wave:1}];f.api.paintGuildWar();assert.equal(f.document.querySelector('[data-gw-report]').disabled,true);
  f.view.my_guild_code='B';f.view.guild=null;f.api.paintGuildWar();assert.equal(f.document.querySelector('[data-gw-report]').disabled,false);
});
test('poll failure preserves a prior page and user-entered squad',async t=>{
  const f=fixture(t);f.api.guildWarUI.dirty=true;f.api.guildWarUI.draft=['c02'];const old=f.document.body.innerHTML;f.store.api=async()=>{throw Error('offline');};await f.api.renderGuildWar();assert.equal(f.document.body.innerHTML,old);assert.equal(f.api.guildWarUI.draft[0],'c02');
});
test('account switch and leaving the page discard delayed API results',async t=>{
  const f=fixture(t);let resolve;f.store.api=()=>new Promise(r=>resolve=r);const pending=f.api.renderGuildWar();f.store.sessionEpoch++;resolve({...f.view,next:{id:'2030-01-07'}});await pending;assert.equal(f.api.guildWarUI.view.next.id,'2026-12-07');await f.api.guildWarClick({target:f.document.querySelector('[data-gw-save]')});assert.equal(f.calls.length,0);
});
test('untrusted guild and member names render as text',t=>{
  const f=fixture(t);f.view.guild.name='<img src=x onerror=bad()>';f.view.entries=[{name:'<script>bad()</script>',squad:['c01']}];f.api.paintGuildWar();assert.equal(f.document.querySelector('script,img[src="x"],img[onerror]'),null);assert.match(f.document.body.textContent,/<script>/);
});
test('history, standings and match paging use server pages without losing an unsaved squad',async t=>{
  const f=fixture(t);f.view.edition={id:'2026-12-07'};f.api.guildWarUI.edition=f.view.edition.id;f.view.pages={history:{number:1,size:25,total:60,more:true},board:{number:1,size:25,total:90,more:true},matches:{number:1,size:25,total:70,more:true}};f.api.guildWarUI.dirty=true;f.api.guildWarUI.draft=['c02'];f.api.paintGuildWar();
  f.store.api=async url=>{f.reads.push(url);f.view.pages.matches.number=2;return f.view;};const button=f.document.querySelector('[data-gw-page="matches"][data-gw-number="2"]');button.focus();await f.api.guildWarClick({target:button});
  assert.equal(f.reads[0],'/war?edition=2026-12-07&matches_page=2');assert.equal(f.api.guildWarUI.draft[0],'c02');assert.ok(f.document.querySelector('[data-gw-page="matches"][data-gw-number="1"]'));assert.equal(f.calls.length,0);
});
test('server-side guild filtering resets match page and edition changes reset lists',async t=>{
  const f=fixture(t);f.view.pages={matches:{number:3,size:25,total:100,more:true}};f.api.guildWarUI.pages.matches=3;f.api.paintGuildWar();await f.api.guildWarClick({target:f.document.querySelector('[data-gw-filter="mine"]')});
  assert.equal(f.reads[0],'/war?filter=mine');f.api.guildWarUI.pages.board=4;
  const select=f.document.querySelector('[data-gw-edition]');await f.api.guildWarChange({target:select});assert.ok(!f.reads.at(-1).includes('board_page=4'));assert.ok(!f.reads.at(-1).includes('matches_page=3'));
});
test('report statistics show actual surviving health and its own paginated bouts',async t=>{
  const f=fixture(t);f.view.edition={id:'2026-12-07'};const match={edition:'2026-12-07',round:1,slot:0,left_name:'A',right_name:'B'};
  f.api.guildWarUI.report={match,bouts:[{...match,wave:2,pair:0,left_name:'甲',right_name:'乙',left_out:'',right_out:'超时淘汰',end_health:[[{girl_id:'c01',hp:20,max_hp:100}],[{girl_id:'c02',hp:10,max_hp:100}]]}],page:{number:1,size:25,total:40,more:true},stats:[{members:2,active:1,fallen:0,eliminated:1,hp:30,max_hp:200,damage:500,roster:[{name:'<img src=x>',out:'超时淘汰',squad:['c01'],health:[{girl_id:'c01',hp:20,max_hp:100}]}]}]};f.api.paintGuildWar();
  assert.match(f.document.body.textContent,/20\/100/);assert.match(f.document.body.textContent,/有效伤害 500/);assert.equal(f.document.querySelector('#guildwar-report img'),null);
  f.store.api=async url=>{f.reads.push(url);return {...f.api.guildWarUI.report,page:{number:2,size:25,total:40,more:false}};};await f.api.guildWarClick({target:f.document.querySelector('[data-gw-page="report"][data-gw-number="2"]')});assert.equal(f.reads[0],'/war/report?edition=2026-12-07&round=1&slot=0&page=2');assert.equal(f.calls.length,0);
});
test('slow guild war reads coalesce refreshes and use only the latest queued filter',async t=>{
  const f=fixture(t),responses=[];f.store.api=url=>{f.reads.push(url);return new Promise(r=>responses.push(r));};
  const pending=[f.api.renderGuildWar(),f.api.renderGuildWar(true)];assert.equal(f.reads.length,1);
  f.api.guildWarUI.filter='guild';pending.push(f.api.renderGuildWar(true));f.api.guildWarUI.filter='mine';pending.push(f.api.renderGuildWar(true));
  assert.equal(f.reads.length,1);responses[0]({...f.view,next:{...f.view.next,id:'old-filter'}});await new Promise(setImmediate);
  assert.deepEqual(f.reads,['/war','/war?filter=mine']);assert.equal(f.api.guildWarUI.next,'2026-12-07');responses[1](f.view);await Promise.all(pending);
  assert.equal(f.reads.length,2);assert.equal(f.delays.at(-1),15000);
});
test('guild war repeated failures back off, preserve the page and recover online',async t=>{
  const f=fixture(t);f.api.guildWarUI.dirty=true;f.api.guildWarUI.draft=['c02'];const before=f.document.body.innerHTML;
  f.store.api=async()=>{throw Error('offline');};for(const delay of [30000,60000,60000,60000]){await f.api.renderGuildWar();assert.equal(f.delays.at(-1),delay);}
  assert.equal(f.alerts.length,1);assert.equal(f.document.body.innerHTML,before);f.store.api=async url=>{f.reads.push(url);return f.view;};
  f.document.defaultView.dispatchEvent(new f.document.defaultView.Event('online'));await new Promise(setImmediate);assert.equal(f.reads.length,1);assert.equal(f.delays.at(-1),15000);assert.equal(f.api.guildWarUI.draft[0],'c02');
  f.view.matches=[{round:1,slot:0,status:'running',left_code:'A',right_code:'B'}];await f.api.renderGuildWar(true);assert.equal(f.delays.at(-1),8000);
  f.view.matches=[];f.view.can_edit=false;await f.api.renderGuildWar(true);assert.equal(f.delays.at(-1),30000);
  f.api.guildWarTick();assert.equal(f.delays.at(-1),1000);
});
test('guild war initial failure provides retry and background pages cannot start polling',async t=>{
  const f=fixture(t);f.api.guildWarUI.view=null;f.store.api=async()=>{throw Error('offline');};await f.api.renderGuildWar();assert.match(f.document.body.textContent,/等待重连.*重试/);
  f.store.api=async url=>{f.reads.push(url);return f.view;};Object.defineProperty(f.document,'hidden',{value:true,configurable:true});await f.api.renderGuildWar();assert.equal(f.reads.length,0);
  Object.defineProperty(f.document,'hidden',{value:false});f.document.body.dataset.page='page-home';await f.api.renderGuildWar();assert.equal(f.reads.length,0);
});
test('guild war save does not accept an earlier read as its refreshed receipt',async t=>{
  const f=fixture(t),responses=[];f.store.api=url=>{f.reads.push(url);return new Promise(r=>responses.push(r));};f.store.mutate=async()=>({});
  const old=f.api.renderGuildWar(),save=f.api.guildWarClick({target:f.document.querySelector('[data-gw-save]')});await new Promise(setImmediate);
  assert.equal(f.reads.length,1);responses[0]({...f.view,me:{...f.view.me,version:99}});await new Promise(setImmediate);
  assert.equal(f.reads.length,2);assert.equal(f.api.guildWarUI.version,1);responses[1]({...f.view,me:{...f.view.me,version:2}});await Promise.all([old,save]);assert.equal(f.api.guildWarUI.version,2);
});
test('an old guild war response cannot clear a new account read guard',async t=>{
  const f=fixture(t),responses=[];f.store.api=url=>{f.reads.push(url);return new Promise(r=>responses.push(r));};
  const old=f.api.renderGuildWar();f.store.sessionEpoch++;const current=f.api.renderGuildWar();responses[0](f.view);await old;
  const duplicate=f.api.renderGuildWar();assert.equal(f.reads.length,2);responses[1](f.view);await Promise.all([current,duplicate]);assert.equal(f.api.guildWarUI.epoch,2);
});
test('leaving and returning to guild war rejects the old page read before refreshing',async t=>{
  const f=fixture(t),responses=[];f.store.api=url=>{f.reads.push(url);return new Promise(r=>responses.push(r));};
  const old=f.api.renderGuildWar();f.api.stopGuildWarUpdates();f.document.body.dataset.page='page-home';await f.api.renderGuildWar();assert.equal(f.reads.length,1);
  f.document.body.dataset.page='page-guildwar';const current=f.api.renderGuildWar();responses[0]({...f.view,me:{...f.view.me,version:99}});await new Promise(setImmediate);
  assert.equal(f.api.guildWarUI.version,1);assert.equal(f.reads.length,2);responses[1](f.view);await Promise.all([old,current]);
});

test('bench search survives draft changes and a guild refresh without registering',t=>{
  const {api,document,calls}=fixture(t);
  const input=document.querySelector('[data-gw-search]');
  input.focus();input.value='二';input.dispatchEvent(new document.defaultView.Event('input',{bubbles:true}));
  api.paintGuildWar();
  assert.equal(document.activeElement,document.querySelector('[data-gw-search]'));
  assert.equal(document.activeElement.value,'二');
  assert.equal(document.querySelector('[data-gw-reserve="c01"]').hidden,true);
  document.querySelector('[data-gw-clear-slot="1"]').click();
  assert.equal(api.guildWarUI.draft[1],'');
  document.querySelector('[data-gw-reserve="c02"]').click();
  assert.equal(api.guildWarUI.draft[1],'c02');
  document.querySelector('[data-gw-rarity="SSR"]').click();
  assert.equal(document.querySelector('[data-gw-empty]').hidden,false);
  document.querySelector('[data-gw-rarity="ALL"]').click();
  assert.equal(document.querySelector('[data-gw-empty]').hidden,true);
  assert.equal(document.querySelector('[data-gw-search]').value,'二');
  assert.deepEqual(calls,[]);
});

test('expanded island follows its edition through a refresh and claims only that edition',async t=>{
  const {api,view,document,calls}=fixture(t);
  view.islands=['2026-12-07','2026-11-30'].map((edition,i)=>({edition,guild_name:'舰队',rank:1,numerator:3,denominator:1,rank_scale:3,period_seconds:86400,end_at:i?500:120000,version:4+i,hourly:{gold:10000},available:{gold:500}}));
  api.guildWarUI.section='islands';api.paintGuildWar();
  document.querySelectorAll('[data-gw-island]')[1].click();
  view.islands.reverse();api.paintGuildWar();
  const expanded=document.querySelector('[data-gw-island][aria-expanded="true"]');
  assert.match(document.getElementById(expanded.getAttribute('aria-controls')).textContent,/10,000 \/ 日/);
  assert.match(expanded.closest('section').textContent,/到期/);
  assert.equal(calls.length,0);
  await api.guildWarClick({target:expanded.closest('article').querySelector('[data-gw-resource]')});
  assert.deepEqual(calls,[['guildwar_claim',{choice:'2026-11-30',count:5,item_id:'gold'}]]);
});

test('island claims the equipment box separately from the four existing resources',async t=>{
  const {api,view,document,calls}=fixture(t);
  api.guildWarUI.section='islands';api.paintGuildWar();
  assert.match(document.body.textContent,/仅本届报名并锁定参战/);
  assert.equal(document.querySelector('[data-gw-claim]'),null);
  view.islands=[{edition:'2026-12-07',guild_name:'舰队',rank:1,numerator:3,denominator:1,rank_scale:3,period_seconds:86400,end_at:120000,version:4,
    hourly:{gold:10000,gem_xp_1:5,chip_xp_1:5,curio_xp_1:5,gear_material_box:20},available:{gold:500,gear_material_box:3}}];
  api.paintGuildWar();
  assert.equal(document.querySelectorAll('[data-gw-resource]').length,5);
  const claim=document.querySelector('[data-gw-resource="gear_material_box"]');
  assert.equal(claim.disabled,false);
  assert.match(claim.closest('article').textContent,/装备强化随机材料箱 · 20 \/ 日/);
  await api.guildWarClick({target:claim});
  assert.deepEqual(calls,[['guildwar_claim',{choice:'2026-12-07',count:4,item_id:'gear_material_box'}]]);
});

test('rank rewards show all tiers and the seven-resource island claims only the chosen stone', async t=>{
  const {api,view,calls,document}=fixture(t);
  view.edition={id:'2026-12-07'};
  view.rewards=[
    {gold:30000,gem_xp_3:24,chip_xp_3:24,curio_xp_3:24,gear_material_box:24,effort_advanced:12,potential_xp_2:16},
    {gold:24000,gem_xp_2:20,effort_advanced:10,potential_xp_1:14},
    {gold:19000,gem_xp_1:16,effort_advanced:8,potential_xp_1:12},
    {gold:16000,gem_xp_1:14,effort_stone:10,potential_xp_1:10}
  ];
  view.islands=[{edition:view.edition.id,guild_name:'舰队',rank:1,numerator:1,denominator:1,period_seconds:86400,end_at:120000,version:4,
    hourly:view.rewards[0],available:{potential_xp_2:3}}];
  api.paintGuildWar();
  await api.guildWarClick({target:document.querySelector('#gw-tab-rewards')});
  assert.equal(document.querySelector('#gw-panel-rewards').hidden,false);
  const tiers=[...document.querySelectorAll('[data-gw-tier]')].map(el=>el.textContent);
  assert.equal(tiers.length,4);
  assert.match(tiers[0],/本会第 1 名[\s\S]*高级宝石强化石[\s\S]*高级潜能石/);
  assert.match(tiers[1],/中级宝石强化石[\s\S]*初级潜能石/);
  assert.match(tiers[2],/初级宝石强化石[\s\S]*高级努力值/);
  assert.match(tiers[3],/普通努力值/);
  await api.guildWarClick({target:document.querySelector('#gw-tab-islands')});
  assert.equal(document.querySelectorAll('[data-gw-resource]').length,7);
  await api.guildWarClick({target:document.querySelector('[data-gw-resource="potential_xp_2"]')});
  assert.deepEqual(calls,[['guildwar_claim',{choice:view.edition.id,count:4,item_id:'potential_xp_2'}]]);
});
