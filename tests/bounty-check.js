const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
const read=p=>fs.readFileSync(p,'utf8');
function fixture(t){
  const dom=new JSDOM('<body data-page="page-bounty"><section id="page-bounty"><div id="bounty-body"></div></section></body>',{pretendToBeVisual:true});t.after(()=>dom.window.close());
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const ids=Array.from({length:18},(_,i)=>'c'+String(i+1).padStart(2,'0'));
  const save={girls:Object.fromEntries(ids.map(id=>[id,{star:3,shards:0}])),squad:ids.slice(0,6),mats:{},bounty:{squads:[ids.slice(0,6),ids.slice(6,12),ids.slice(12)],bought:{}}};
  const view={day:{day:'2026-12-05',status:'open',round:0,wait_seconds:300},cutoff:100000,start:200000,lock_at:170000,settlement:300000,can_edit:true,intent_choice:'2026-12-05:0',board:[],history:[],offers:[],rewards:[],me:{status:'active',round:0,version:1,squads:save.bounty.squads,power:[1,2,3]}};
  const calls=[],reads=[],plays=[],timers=[],alerts=[],store={sessionEpoch:1,serverNow:()=>50000,ready:()=>true,api:async url=>{reads.push(url);return view;},applyState:()=>{},mutate:async(a,f)=>{calls.push([a,JSON.parse(JSON.stringify(f))]);return null;}};
  dom.window.confirm=()=>true;
  const ctx=vm.createContext({SAVE:save,Store:store,GIRLS:ids.map(id=>({id,name:id,rarity:'R'})),ELEM:{},RARITY:{},SITE:{ep:{bounty:'/bounty',bountyReplay:'/bounty/replay'}},document:dom.window.document,window:dom.window,esc:String,toast:message=>alerts.push(message),requireGame:()=>true,showActivityBattle:(...args)=>plays.push(args),renderTopbar:()=>{},setTimeout:(fn,delay)=>{timers.push({fn,delay});return timers.length;},clearTimeout:()=>{}});
  ctx.location=dom.window.location;
  Object.assign(ctx,vm.runInNewContext(read('frontend/js/shared/ui.js')+';({editFormationSlots,chooseHomeSquad})',
    {document:ctx.document,window:ctx.window,Store:store,SAVE:save,toast:ctx.toast,GIRLS_BY_ID:new Map(ctx.GIRLS.map(g=>[g.id,g]))}));
  const api=vm.runInContext(read('frontend/js/features/activities/bounty.js')+'\n'+read('frontend/js/features/rankings/rankings.js')+';({bountyUI,bountyClick,bountyDraftLegal,swapBountyTeams,resetBountyDraft,paintBounty,renderBounty,bountyTick,stopBountyUpdates,fleetBountyRows})',ctx);
  api.bountyUI.view=view;api.bountyUI.epoch=1;api.resetBountyDraft(view);api.paintBounty();return {api,view,save,calls,reads,plays,timers,alerts,store,girls:ctx.GIRLS,document:dom.window.document};
}
test("same revision polls use 304 without dropping deferred dialog paints or dirty drafts", async t => {
  const { api, store, view, document, calls } = fixture(t);
  const headers = [];
  store.revision = 7;
  const replies = [
    { status: 200, data: { ...view, revision: 7 }, etag: "one" },
    { status: 304 },
    { status: 200, data: { ...view, revision: 7, me: { ...view.me, version: 2 } }, etag: "two" },
    { status: 304 },
    { status: 200, data: { ...view, revision: 7, me: { ...view.me, version: 2 } }, etag: "two" },
  ];
  store.apiWithMeta = async (path, method, body, request) => {
    headers.push({ ...request });
    return replies.shift();
  };
  await api.renderBounty();
  api.swapBountyTeams(0, 1);
  const shell = document.querySelector(".ba-shell");
  await api.renderBounty();
  assert.equal(document.querySelector(".ba-shell"), shell);
  await api.bountyClick({ target: document.querySelector("[data-bounty-guide]") });
  await api.renderBounty();
  assert.equal(document.querySelector("dialog").open, true);
  await api.bountyClick({ target: document.querySelector("[data-bounty-close]") });
  await api.renderBounty();
  assert.notEqual(document.querySelector(".ba-shell"), shell);
  assert.match(document.body.textContent, /服务器阵容已更新/);
  assert.equal(api.bountyUI.draft[0][0], "c07");
  assert.equal(document.querySelector("[data-bounty-save]").disabled, true);
  await api.renderBounty(true);
  assert.equal(api.bountyUI.dirty, false);
  assert.equal(api.bountyUI.version, 2);
  assert.ok(headers.every(h => h["X-Gacha-Base-Revision"] === "7"));
  assert.deepEqual(headers.map(h => h["If-None-Match"]), [undefined, "one", "one", "two", undefined]);
  assert.deepEqual(calls, []);
});

test("a late response is retried against the latest revision and only a complete save can advance it", async t => {
  const { api, store, view, save, alerts } = fixture(t);
  let resolve;
  const reads = [], applied = [];
  store.revision = 4;
  store.applyState = result => { applied.push(result.revision); store.revision = result.revision; return true; };
  store.apiWithMeta = async (path, method, body, headers) => {
    reads.push(headers["X-Gacha-Base-Revision"]);
    if (reads.length === 1) return new Promise(done => { resolve = done; });
    if (reads.length === 2) return { status: 200, data: { ...view, revision: 6, save }, etag: "full" };
    return { status: 200, data: { ...view, revision: 7 } };
  };
  const pending = api.renderBounty();
  store.revision = 5;
  resolve({ status: 200, data: { ...view, revision: 4, save } });
  await pending;
  assert.deepEqual(reads, ["4", "5"]);
  assert.deepEqual(applied, [6]);
  await api.renderBounty();
  assert.equal(api.bountyUI.view.revision, 6);
  assert.match(alerts.at(-1), /版本不匹配/);
});

test('large rosters are paged and searchable without rebuilding the formation',async t=>{
  const {api,document,girls,save}=fixture(t);
  for(let i=29;i<110;i++){
    const id='xs'+String(i).padStart(3,'0');
    girls.push({id,name:'伙伴'+i,rarity:'SSR',img:'content/cards/'+id+'/assets/portrait.webp'});
    save.girls[id]={star:3};
  }
  api.paintBounty();
  const click=selector=>api.bountyClick({target:document.querySelector(selector)});
  const slot=document.querySelector('[data-bounty-slot]');
  assert.equal(document.querySelectorAll('[data-formation-reserve]').length,24);
  await click('[data-bounty-slot]');
  assert.equal(document.querySelector('[data-bounty-slot]'),slot);
  await click('[data-roster-page="1"]');
  assert.ok(document.querySelector('.roster-grid .ba-face').style.backgroundImage.includes('crew-'));
  const input=document.querySelector('[data-roster-search]');
  input.value='伙伴109';
  input.dispatchEvent(new document.defaultView.Event('input',{bubbles:true}));
  assert.equal(document.querySelectorAll('[data-formation-reserve]').length,1);
  await click('[data-formation-reserve="xs109"]');
  assert.equal(api.bountyUI.draft[0][0],'xs109');
  assert.equal(save.bounty.squads[0][0],'c01');
  await click('[data-bounty-edit="0,0"]');
  const pickerSearch=document.querySelector('[data-bounty-search]');
  assert.equal(document.querySelectorAll('[data-bounty-pick]').length,20);
  await click('[data-picker-team="1"]');
  assert.equal(document.querySelector('[data-bounty-search]'),pickerSearch);
  await click('[data-picker-bench-toggle]');
  assert.equal(document.querySelector('[data-bounty-pick="xs109"]'),null);
});
test('a home preset updates only the selected bounty draft and clears duplicates within that match',async t=>{
  const {api,document,view,save,calls}=fixture(t);
  save.teams=[save.squad,["c08","c01","c14"],[],[]];
  save.mode_squads={tower:save.teams[1].slice()};
  const before=JSON.stringify(save);
  async function apply(team,lock=false) {
    const button=document.querySelector('[data-bounty-home="'+team+'"]');
    assert.equal(button.disabled,false);
    await api.bountyClick({target:button});
    const picker=document.querySelector('.home-squad-picker[open]');
    picker.querySelector('input[value="1"]').click();
    if(lock)view.can_edit=false;
    picker.querySelector('form').onsubmit({preventDefault(){}});
  }
  await apply(0);
  assert.deepEqual([...api.bountyUI.draft[0]],["c08","c01","c14","","",""]);
  assert.equal(api.bountyUI.draft[1][1],"");
  assert.equal(api.bountyUI.draft[2][1],"");
  assert.equal(api.bountyDraftLegal(),false);
  assert.equal(api.bountyUI.dirty,true);
  const draft=JSON.stringify(api.bountyUI.draft);
  await apply(1,true);
  assert.equal(JSON.stringify(api.bountyUI.draft),draft);
  assert.equal(JSON.stringify(save),before);
  assert.deepEqual(calls,[]);
});
test('a bye advances the captain without counting as a played win',t=>{
  const {api,document,view,store}=fixture(t);store.authUserId=42;
  view.history=[
    {status:'bye',day:view.day.day,round:3,left_name:'晨星'},
    {status:'played',day:view.day.day,round:2,left_name:'夏夜',right_name:'晨星',right_id:42,left_score:0,right_score:2}
  ];
  api.paintBounty();document.querySelector('[data-bounty-tab="history"]').click();
  assert.match(document.querySelector('.ba-reports').textContent,/共 2 场.*胜场 1/);
  assert.equal(document.querySelectorAll('.bye [data-bounty-replay]').length,0);
  assert.equal(document.querySelectorAll('.won [data-bounty-replay]:enabled').length,2);
});
function nextRound(f,round=1){Object.assign(f.view.day,{round,status:'preparing'});Object.assign(f.view,{intent_choice:`2026-12-05:${round}`,can_edit:true});f.view.me.round=round;f.api.resetBountyDraft(f.view);}
test('arena preview and harbor rankings display the same published date and ranks',t=>{
  const {api,view,document,store}=fixture(t);
  store.authUserId=42;
  view.me.rank=4;
  view.board_day='2026-12-04';
  view.board=[{user_id:42,name:'远航者',round:3,status:'champion',rank:1}];
  api.paintBounty();
  for(const selector of ['.leader-preview','#bounty-ranking']){
    if(selector==='#bounty-ranking')document.querySelector('[data-bounty-tab="ranking"]').click();
    assert.match(document.querySelector(selector).textContent,/2026-12-04/);
    assert.match(document.querySelector(selector).textContent,/远航者/);
  }
  const harbor=document.createElement('div');
  harbor.innerHTML=api.fleetBountyRows(view);
  assert.match(harbor.querySelector('.rank-rule').textContent,/2026-12-04/);
  assert.match(harbor.querySelector('.rank-standing').textContent,/第 1 名/);
});
test('formation search preserves selected cards and cancelling keeps the saved draft',async t=>{
  const {api,document,save,calls}=fixture(t);
  await api.bountyClick({target:document.querySelector('[data-bounty-edit="0,0"]')});
  const search=document.querySelector('[data-bounty-search]');search.value='c07';search.dispatchEvent(new document.defaultView.Event('input',{bubbles:true}));
  assert.equal(document.querySelectorAll('[data-bounty-pick]:not([hidden])').length,1);
  await api.bountyClick({target:document.querySelector('[data-bounty-pick="c07"]')});
  assert.equal(document.querySelector('[data-bounty-search]').value,'c07');
  assert.equal(document.querySelectorAll('[data-bounty-pick]:not([hidden])').length,1);
  assert.equal(api.bountyUI.picker.teams[0][0],'c07');assert.equal(api.bountyUI.picker.teams[1][0],'c01');
  await api.bountyClick({target:document.querySelector('[data-picker-rarity-btn="SSR"]')});
  assert.equal(document.querySelectorAll('[data-bounty-pick]:not([hidden])').length,0);assert.match(document.querySelector('.picker-grid').textContent,/没有符合条件/);
  await api.bountyClick({target:document.querySelector('[data-bounty-close]')});
  assert.equal(document.querySelector('dialog').open,false);assert.equal(api.bountyUI.draft[0][0],'c01');assert.equal(save.bounty.squads[0][0],'c01');assert.equal(calls.length,0);
});
test('opening a recorded bounty replay releases the history modal',async t=>{
  const f=fixture(t);f.view.history=[{day:'2026-12-04',round:1,left_name:'A',right_name:'B',left_score:2,right_score:0,status:'played'}];
  f.api.paintBounty();
  await f.api.bountyClick({target:f.document.querySelector('[data-bounty-history]')});assert.equal(f.document.querySelector('dialog').open,true);
  f.store.api=async()=>({mode:'bounty',report:{}});
  await f.api.bountyClick({target:f.document.querySelector('dialog [data-bounty-replay="1"]')});
  assert.equal(f.document.querySelector('dialog').open,false);assert.equal(f.plays.length,1);assert.equal(f.calls.length,0);
});
test('bounty swaps entire teams without changing the save and submits the complete expected version',async t=>{
  const {api,save,calls,document}=fixture(t);api.swapBountyTeams(0,2);assert.equal(save.bounty.squads[0][0],'c01');
  await api.bountyClick({target:document.querySelector('[data-bounty-save]')});
  assert.equal(calls[0][0],'bounty_save');assert.equal(calls[0][1].count,1);assert.equal(calls[0][1].choice,'2026-12-05:0');assert.equal(calls[0][1].squad[0],'c13');assert.equal(calls[0][1].squad[12],'c01');assert.equal(calls[0][1].squad.length,18);
});
test('bounty rejects duplicate roles and locks exactly 30 seconds before every round',t=>{
  const f=fixture(t),{api,store,document}=f;api.bountyUI.draft[1][0]='c01';api.paintBounty();assert.equal(api.bountyDraftLegal(),false);assert.equal(document.querySelector('[data-bounty-save]').disabled,true);
  for(const round of [1,2,3]){
    nextRound(f,round);store.serverNow=()=>169999;api.paintBounty();assert.equal(document.querySelector('[data-bounty-save]').disabled,false);
    store.serverNow=()=>170000;api.bountyTick();assert.equal(document.querySelector('[data-bounty-team]').disabled,true);assert.equal(document.querySelector('[data-bounty-save]').disabled,true);
  }
});
test('bounty cannot newly enroll after cutoff while an enrolled player can still prepare',t=>{
  const f=fixture(t),{api,view,store,document}=f;nextRound(f);store.serverNow=()=>100000;api.paintBounty();assert.equal(document.querySelector('[data-bounty-save]').disabled,false);
  view.me=null;api.paintBounty();assert.equal(document.querySelector('[data-bounty-save]').disabled,true);
});
test('two-zero bounty result has no third replay and changing versions requires a deliberate reload',t=>{
  const {api,view,document}=fixture(t);view.history=[{day:view.day.day,round:1,status:'played',left_name:'a',right_name:'b',left_score:2,right_score:0}];view.me.version=2;api.paintBounty();
  assert.equal(document.querySelector('[data-bounty-save]').disabled,true);assert.match(document.body.textContent,/服务器阵容已更新/);
  document.querySelector('[data-bounty-tab="history"]').click();assert.equal(document.querySelector('[data-bounty-replay="3"]').disabled,true);
});
test('a stale visible save or swap cannot submit after the lock even before a repaint',async t=>{
  const f=fixture(t),{api,store,document,calls}=f;nextRound(f);store.serverNow=()=>169999;api.paintBounty();const button=document.querySelector('[data-bounty-save]');
  store.serverNow=()=>170000;await api.bountyClick({target:button});api.swapBountyTeams(0,2);
  assert.equal(calls.length,0);assert.equal(api.bountyUI.draft[0][0],'c01');
});
test('winners can edit next round while a previous-round draft requires reload',async t=>{
  const f=fixture(t),{api,view,document,store,calls}=f;nextRound(f);api.swapBountyTeams(0,2);
  view.day.round=2;view.intent_choice='2026-12-05:2';view.start=500000;view.lock_at=470000;store.serverNow=()=>200000;
  await api.renderBounty();assert.equal(api.bountyUI.draft[0][0],'c13');assert.equal(document.querySelector('[data-bounty-save]').disabled,true);
  api.resetBountyDraft(view);api.paintBounty();assert.equal(document.querySelector('[data-bounty-save]').disabled,false);
  await api.bountyClick({target:document.querySelector('[data-bounty-save]')});assert.equal(calls[0][1].choice,'2026-12-05:2');
});
test('eliminated players retain their locked rank and cannot change teams',async t=>{
  const f=fixture(t),{api,view,document,calls}=f;nextRound(f,3);view.me.status='eliminated';view.me.round=2;view.me.rank=3;view.can_edit=false;api.paintBounty();
  assert.match(document.querySelector('[data-bounty-countdown]').textContent,/第 2 轮淘汰.*第 3 名已锁定/);assert.equal(document.querySelector('[data-bounty-save]').disabled,true);
  api.swapBountyTeams(0,2);await api.bountyClick({target:document.querySelector('[data-bounty-save]')});assert.equal(calls.length,0);assert.equal(api.bountyUI.draft[0][0],'c01');
});
test('replays select the historical date and round and never request a battle start',async t=>{
  const {api,view,document,reads,plays,calls}=fixture(t);view.history=[{day:'2026-12-04',round:3,status:'played',left_name:'a',right_name:'b',left_score:2,right_score:1}];api.paintBounty();
  document.querySelector('[data-bounty-tab="history"]').click();
  await api.bountyClick({target:document.querySelector('[data-bounty-replay="3"]')});
  assert.equal(reads[0],'/bounty/replay?day=2026-12-04&round=3&bout=3');assert.equal(plays[0][1],'bounty-2026-12-04-3-3');assert.equal(calls.length,0);
  assert.equal([...document.querySelectorAll('button')].some(b=>/开战|开始战斗|提前/.test(b.textContent)),false);
});
test('odd entrants have a bye record without a fabricated replay',t=>{
  const {api,view,document}=fixture(t);view.history=[{day:view.day.day,round:1,status:'bye',left_name:'a',left_score:0,right_score:0}];api.paintBounty();
  assert.match(document.body.textContent,/a 轮空晋级/);assert.equal(document.querySelector('[data-bounty-replay]'),null);
});
test('a late response after an account switch cannot expose the previous tournament',async t=>{
  const {api,store}=fixture(t);let resolve;store.api=()=>new Promise(r=>resolve=r);const pending=api.renderBounty();store.sessionEpoch=2;resolve({day:{day:'old'}});await pending;
  assert.equal(api.bountyUI.view.day.day,'2026-12-05');
});
test('old account controls cannot save or open its replay after a session change',async t=>{
  const {api,store,view,document,calls,reads}=fixture(t);view.history=[{day:'2026-12-04',round:1,status:'played',left_name:'a',right_name:'b',left_score:2,right_score:0}];api.paintBounty();
  store.sessionEpoch=2;
  await api.bountyClick({target:document.querySelector('[data-bounty-save]')});
  await api.bountyClick({target:document.querySelector('[data-bounty-replay]')});
  api.swapBountyTeams(0,2);
  assert.equal(calls.length,0);assert.equal(reads.length,0);assert.equal(api.bountyUI.draft[0][0],'c01');
});
test('slow bounty reads are shared across repeated refreshes',async t=>{
  const f=fixture(t);let done;f.store.api=url=>{f.reads.push(url);return new Promise(r=>done=r);};
  const pending=Array.from({length:20},()=>f.api.renderBounty());assert.equal(f.reads.length,1);
  done(f.view);await Promise.all(pending);assert.equal(f.reads.length,1);assert.equal(f.timers.at(-1).delay,20000);
  f.store.api=async url=>{f.reads.push(url);return f.view;};
  f.view.day.status='locked';await f.api.renderBounty();assert.equal(f.timers.at(-1).delay,8000);
  f.view.day.status='settled';await f.api.renderBounty();assert.equal(f.timers.at(-1).delay,30000);
});
test('bounty failures back off without discarding drafts and reconnect restores the normal interval',async t=>{
  const f=fixture(t);f.api.bountyUI.dirty=true;f.api.bountyUI.draft[0][0]='c18';const before=f.document.body.innerHTML;
  f.store.api=async()=>{throw Error('offline');};
  for(const delay of [40000,60000,60000,60000]){await f.api.renderBounty();assert.equal(f.timers.at(-1).delay,delay);}
  assert.equal(f.alerts.length,1);assert.equal(f.document.body.innerHTML,before);assert.equal(f.api.bountyUI.draft[0][0],'c18');
  f.store.api=async url=>{f.reads.push(url);return f.view;};f.document.defaultView.dispatchEvent(new f.document.defaultView.Event('online'));
  await new Promise(setImmediate);assert.equal(f.reads.length,1);assert.equal(f.timers.at(-1).delay,20000);assert.equal(f.api.bountyUI.draft[0][0],'c18');
});
test('bounty initial failure provides retry and hidden or departed pages do not poll',async t=>{
  const f=fixture(t);f.api.bountyUI.view=null;f.store.api=async()=>{throw Error('offline');};await f.api.renderBounty();assert.match(f.document.body.textContent,/等待重连.*重试/);
  let reads=0;f.store.api=async()=>{reads++;return f.view;};Object.defineProperty(f.document,'hidden',{value:true,configurable:true});await f.api.renderBounty();assert.equal(reads,0);
  Object.defineProperty(f.document,'hidden',{value:false});f.document.body.dataset.page='page-home';await f.api.renderBounty();assert.equal(reads,0);
});
test('bounty save invalidates an earlier read and queues one fresh server view',async t=>{
  const f=fixture(t),responses=[];f.store.api=url=>{f.reads.push(url);return new Promise(r=>responses.push(r));};f.store.mutate=async()=>({});
  const old=f.api.renderBounty(),save=f.api.bountyClick({target:f.document.querySelector('[data-bounty-save]')});await new Promise(setImmediate);
  assert.equal(f.reads.length,1);responses[0]({...f.view,me:{...f.view.me,version:99}});await new Promise(setImmediate);
  assert.equal(f.reads.length,2);assert.equal(f.api.bountyUI.version,1);responses[1]({...f.view,me:{...f.view.me,version:2}});
  await Promise.all([old,save]);assert.equal(f.api.bountyUI.version,2);assert.equal(f.reads.length,2);
});
test('an old bounty read cannot release the new account read guard',async t=>{
  const f=fixture(t),responses=[];f.store.api=url=>{f.reads.push(url);return new Promise(r=>responses.push(r));};
  const old=f.api.renderBounty();f.store.sessionEpoch++;const current=f.api.renderBounty();responses[0](f.view);await old;
  const duplicate=f.api.renderBounty();assert.equal(f.reads.length,2);responses[1](f.view);await Promise.all([current,duplicate]);assert.equal(f.api.bountyUI.epoch,2);
});
test('only the latest bounty replay can open and navigation cancels a pending replay',async t=>{
  const f=fixture(t),responses=[];f.view.history=[{day:'2026-12-04',round:1,status:'played',left_name:'a',right_name:'b',left_score:2,right_score:1}];f.api.paintBounty();
  f.document.querySelector('[data-bounty-tab="history"]').click();
  f.store.api=()=>new Promise(r=>responses.push(r));
  const first=f.api.bountyClick({target:f.document.querySelector('[data-bounty-replay="1"]')}),second=f.api.bountyClick({target:f.document.querySelector('[data-bounty-replay="2"]')});
  responses[1]({});await second;responses[0]({});await first;assert.equal(f.plays.length,1);assert.match(f.plays[0][1],/-2$/);
  const pending=f.api.bountyClick({target:f.document.querySelector('[data-bounty-replay="1"]')});f.api.stopBountyUpdates();f.document.body.dataset.page='page-home';responses[2]({});await pending;assert.equal(f.plays.length,1);
});

test('both roster click orders swap across teams and only edit the draft',async t=>{
  const {api,document,save,calls}=fixture(t);
  const click=selector=>api.bountyClick({target:document.querySelector(selector)});
  const slot='[data-bounty-team="0"][data-bounty-slot="0"]';
  await click(slot);await click('[data-formation-reserve="c07"]');
  assert.equal(api.bountyUI.draft[0][0],'c07');assert.equal(api.bountyUI.draft[1][0],'c01');
  await click('[data-formation-reserve="c01"]');await click(slot);
  assert.equal(api.bountyUI.draft[0][0],'c01');assert.equal(api.bountyDraftLegal(),true);
  assert.equal(save.bounty.squads[0][0],'c01');assert.deepEqual(calls,[]);
});

test('cancel confirmation is bound to the displayed version and cutoff',async t=>{
  const {api,document,view,store,calls}=fixture(t);
  const click=selector=>api.bountyClick({target:document.querySelector(selector)});
  await click('[data-bounty-cancel]');view.me.version++;await api.renderBounty();
  await click('[data-bounty-confirm-ok]');assert.deepEqual(calls,[]);
  api.paintBounty();await click('[data-bounty-cancel]');store.serverNow=()=>view.cutoff;
  await click('[data-bounty-confirm-ok]');assert.deepEqual(calls,[]);
});

test('a failed configuration reload preserves unsaved edits until a successful retry',async t=>{
  const {api,document,view,store}=fixture(t);
  api.swapBountyTeams(0,1);store.api=async()=>{throw Error('offline');};
  for(const read of [false,true]){
    if(read)store.api=async()=>view;
    await api.bountyClick({target:document.querySelector('[data-bounty-reload]')});
    await api.bountyClick({target:document.querySelector('[data-bounty-confirm-ok]')});
    assert.equal(api.bountyUI.dirty,!read);assert.equal(api.bountyUI.draft[0][0],read?'c01':'c07');
  }
});

test('buy max sends one bounded request across account switches',async t=>{
  for(const switchAccount of [false,true]){
    const {api,document,store,view,save,calls}=fixture(t);
    view.offers=[{id:'bounty:c01',resource:'shard:c01',price:100,limit:4,amount:5}];save.mats.bounty_coin=350;
    document.querySelector('[data-bounty-tab="shop"]').click();
    assert.match(document.querySelector('[data-bounty-buy-max]').textContent,/3/);
    store.mutate=async(action,fields)=>{
      calls.push([action,fields.count]);if(switchAccount)store.sessionEpoch++;
      return calls.length===1?{drops:['碎片 +5']}:null;
    };
    await api.bountyClick({target:document.querySelector('[data-bounty-buy-max]')});
    assert.deepEqual(calls,[['bounty_shop',3]]);
  }
});
