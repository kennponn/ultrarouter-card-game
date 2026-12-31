const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{JSDOM}=require('jsdom');
function fixture(t){
 const dom=new JSDOM('<body data-page="page-growth"><main></main></body>');t.after(()=>dom.window.close());dom.window.confirm=()=>true;
 const calls=[],plays=[],messages=[],tiers=[{id:'bronze',name:'铜',members:3,level:30,stars:2,stamina:10,gold:700,dust:8,fast:10},{id:'gold',name:'金',members:5,level:55,stars:4,stamina:18,gold:2300,dust:30,fast:14}];
 const girls=Array.from({length:13},(_,i)=>({id:'c'+i,name:'成员'+i}));
 const save={stamina:30,cleared:{s6:true},girls:Object.fromEntries(girls.map(g=>[g.id,{level:60,star:5}])),progression:{trial_squad:['c0','c1','c2'],reserve_squad:['c3','c4','c5'],dual_wings:{week:'2026-W49',revision:7,phase:0,candidates:['barrier','venom','fury'],gold_paid:700,dust_paid:8,refunded:5,intel:0,will:0}}};
 const store={sessionEpoch:1,ready:()=>true,serverNow:()=>1000,profile:{progression:{dual_tiers:tiers,features:{dual:true}}},mutate:async(a,f)=>{calls.push([a,JSON.parse(JSON.stringify(f))]);return {};}};
 const ctx=vm.createContext({GAME_GOLD_UNIT:10_000,SAVE:save,Store:store,GIRLS:girls,document:dom.window.document,window:dom.window,esc:s=>String(s),toast:s=>messages.push(s),renderGrowth:()=>{},showActivityBattle:r=>plays.push(r)});
 const api=vm.runInContext(fs.readFileSync('frontend/js/features/progression/dual-wings.js','utf8')+';({growthDualWingsMarkup,prepareDualWings,replaceDualWing,fightDualWing,selectDualTier,stopDualWingsView})',ctx);
 const render=()=>dom.window.document.querySelector('main').innerHTML=api.growthDualWingsMarkup();
 function bindEditor(){
   ctx.editFormationSlots=vm.runInNewContext(fs.readFileSync('frontend/js/shared/ui.js','utf8')+';editFormationSlots',{document:ctx.document,window:ctx.window});
   ctx.GIRLS_BY_ID=new Map(girls.map(g=>[g.id,g]));
   ctx.performance=dom.window.performance;
   ctx.battleRunning=false;
   vm.runInContext(fs.readFileSync('frontend/js/shared/formation-drag.js','utf8'),ctx);
   dom.window.FormationDrag.bind();
 }
 render();return {save,store,calls,plays,messages,api,doc:dom.window.document,render,bindEditor};
}
test('dual prepares two distinct qualified teams and submits server revision without local rewards',async t=>{const f=fixture(t),before=JSON.stringify(f.save);assert.match(f.doc.body.textContent,/每周按最高奖励补差/);await f.api.prepareDualWings();assert.deepEqual(f.calls,[['dual_prepare',{choice:'bronze:barrier:single',item_id:'2026-W49:3',squad:['c0','c1','c2','c3','c4','c5'],count:7}]]);assert.equal(JSON.stringify(f.save),before);});
test('dual blocks duplicate teams and limits double modifiers to gold',async t=>{const f=fixture(t);f.doc.getElementById('dual-team-3').value='c3';await f.api.prepareDualWings();assert.equal(f.calls.length,0);assert.match(f.messages[0],/不得重复/);assert.equal(f.doc.getElementById('dual-double').disabled,true);f.api.selectDualTier('gold');assert.equal(f.doc.getElementById('dual-double').disabled,false);assert.match(f.doc.body.textContent,/每战 18 体力/);});
test('second team replacement excludes both teams and preserves explicit outgoing member',async t=>{const f=fixture(t),d=f.save.progression.dual_wings;Object.assign(d,{phase:1,tier:'bronze',mechanic:'venom',teams:[{squad:['c0','c1','c2']},{squad:['c3','c4','c5']}],rules:f.store.profile.progression.dual_tiers[0],rounds:8});f.render();assert.deepEqual(Array.from(f.doc.querySelectorAll('#dual-new option')).map(o=>o.value),['','c6','c7','c8','c9','c10','c11','c12']);f.doc.getElementById('dual-new').value='c6';await f.api.replaceDualWing();assert.deepEqual(f.calls[0],['dual_replace',{girl_id:'c6',item_id:'2026-W49:c3',count:7}]);d.swap_used=true;f.render();assert.equal(f.doc.getElementById('dual-new'),null);});
test('dual suppresses concurrent starts and delayed replay after account or page changes',async t=>{const f=fixture(t);locked(f);let done;f.store.mutate=(a,data)=>{f.calls.push([a,data]);return new Promise(r=>done=r)};const first=f.api.fightDualWing();await f.api.fightDualWing();assert.equal(f.calls.length,1);f.store.sessionEpoch++;done({activity_battle:{mode:'dual'}});await first;assert.equal(f.plays.length,0);f.render();const second=f.api.fightDualWing();f.doc.body.dataset.page='page-home';done({activity_battle:{mode:'dual'}});await second;assert.equal(f.plays.length,0);});
test('locked combat displays server cooldown and receipt while allowing issued runs under rollout closure',t=>{const f=fixture(t),d=f.save.progression.dual_wings;Object.assign(d,{phase:1,mechanic:'fury',teams:[{squad:['c0']},{squad:['c3']}],rules:f.store.profile.progression.dual_tiers[0],ready_at:6000,last_request:'saved-receipt'});f.store.profile.progression.features.dual=false;f.render();assert.match(f.doc.body.textContent,/约5秒/);assert.match(f.doc.body.innerHTML,/saved-receipt/);assert.equal(f.doc.querySelector('[data-dual-fight]').disabled,true);d.ready_at=0;f.render();assert.equal(f.doc.querySelector('[data-dual-fight]').disabled,false);});

function locked(f,phase=0){const d=f.save.progression.dual_wings;Object.assign(d,{phase,tier:'bronze',mechanic:'venom',teams:[{squad:['c0','c1','c2']},{squad:['c3','c4','c5']}],rules:f.store.profile.progression.dual_tiers[0],rounds:0});f.render();return d;}
test('preparation binds the request to the rendered week',async t=>{const f=fixture(t);await f.api.prepareDualWings();assert.equal(f.calls[0][1].item_id,'2026-W49:3');});
test('replacement binds the outgoing member to the rendered week',async t=>{const f=fixture(t);locked(f,1);f.doc.getElementById('dual-new').value='c6';await f.api.replaceDualWing();assert.equal(f.calls[0][1].item_id,'2026-W49:c3');});
test('old preparation controls cannot adopt a newer week or revision',async t=>{
 const f=fixture(t);f.save.progression.dual_wings.week='2026-W50';await f.api.prepareDualWings();assert.equal(f.calls.length,0);
 f.render();f.save.progression.dual_wings.revision++;await f.api.prepareDualWings();assert.equal(f.calls.length,0);
});
test('switching tiers and redrawing preserve both teams and the selected mechanism',t=>{
 const f=fixture(t);f.doc.getElementById('dual-team-0').value='c6';f.doc.getElementById('dual-mechanic').value='venom';
 f.api.selectDualTier('gold');assert.equal(f.doc.getElementById('dual-team-0').value,'c6');assert.equal(f.doc.getElementById('dual-mechanic').value,'venom');
 f.render();assert.equal(f.doc.getElementById('dual-team-0').value,'c6');assert.equal(f.doc.getElementById('dual-mechanic').value,'venom');
});
test('a revision refresh cannot clear a pending dual action',async t=>{
 const f=fixture(t);locked(f);const replies=[];f.store.mutate=(a,p)=>{f.calls.push([a,p]);return new Promise(r=>replies.push(r));};
 const pending=f.api.fightDualWing();f.save.progression.dual_wings.revision++;f.render();const second=f.api.fightDualWing();
 const count=f.calls.length;replies.forEach(done=>done({}));await Promise.all([pending,second]);assert.equal(count,1);
});
test('an unsaved formation gap is rejected instead of moving back-row characters forward',async t=>{
 const f=fixture(t);f.doc.getElementById('dual-team-1').value='';f.doc.getElementById('dual-team-3').value='c1';
 await f.api.prepareDualWings();assert.equal(f.calls.length,0);assert.match(f.messages.at(-1),/空位|连续/);
});
test('disabled preparation and stale cooldown or funds cannot submit economic actions',async t=>{
 const f=fixture(t);f.store.profile.progression.features.dual=false;await f.api.prepareDualWings();assert.equal(f.calls.length,0);
 const d=locked(f);d.ready_at=6000;await f.api.fightDualWing();assert.equal(f.calls.length,0);
 d.ready_at=0;f.save.stamina=0;await f.api.fightDualWing();assert.equal(f.calls.length,0);
});
test('unqualified or duplicate replacement is checked at the click time',async t=>{
 const f=fixture(t);locked(f,1);f.doc.getElementById('dual-new').value='c6';f.save.girls.c6.level=1;await f.api.replaceDualWing();assert.equal(f.calls.length,0);
});
test('dual mutation failure keeps the draft and does not reject the click promise',async t=>{
 const f=fixture(t);f.doc.getElementById('dual-team-0').value='c6';f.store.mutate=async()=>{throw Error('offline');};
 await f.api.prepareDualWings();assert.equal(f.doc.getElementById('dual-team-0').value,'c6');assert.match(f.messages.at(-1),/offline/);
});
test('retired controls and old accounts cannot submit through a newly rendered panel',async t=>{
 const f=fixture(t),old=f.doc.getElementById('growth-dual').dataset.dualOwner;f.render();await f.api.prepareDualWings(old);assert.equal(f.calls.length,0);
 const account=f.doc.getElementById('growth-dual').dataset.dualOwner;f.store.sessionEpoch++;f.render();await f.api.prepareDualWings(account);assert.equal(f.calls.length,0);
});
test('leaving and returning does not autoplay the old action but restores current controls',async t=>{
 const f=fixture(t);locked(f);let done;f.store.mutate=()=>new Promise(r=>done=r);
 const pending=f.api.fightDualWing();f.api.stopDualWingsView();f.doc.body.dataset.page='page-home';f.doc.body.dataset.page='page-growth';f.render();
 assert.equal(f.doc.querySelector('[data-dual-fight]').disabled,true);done({activity_battle:{mode:'dual'}});await pending;
 assert.equal(f.plays.length,0);assert.equal(f.doc.querySelector('[data-dual-fight]').disabled,false);
});
test('old account completion cannot release the new account busy guard',async t=>{
 const f=fixture(t);locked(f);const replies=[];f.store.mutate=()=>new Promise(r=>replies.push(r));
 const old=f.api.fightDualWing();f.store.sessionEpoch++;f.render();const current=f.api.fightDualWing();
 replies[0]({});await old;assert.equal(f.doc.querySelector('[data-dual-fight]').disabled,true);replies[1]({});await current;
 assert.equal(f.doc.querySelector('[data-dual-fight]').disabled,false);
});
test('tier changes preserve an ineligible draft without allowing it to lock',async t=>{
 const f=fixture(t);f.save.girls.c0.level=40;f.api.selectDualTier('gold');
 assert.equal(f.doc.getElementById('dual-team-0').value,'c0');
 for(const [slot,id] of [[3,'c6'],[4,'c7'],[9,'c8'],[10,'c9']])f.doc.getElementById('dual-team-'+slot).value=id;
 await f.api.prepareDualWings();assert.equal(f.calls.length,0);assert.match(f.messages.at(-1),/等级|星级/);
 f.api.selectDualTier('bronze');assert.equal(f.doc.getElementById('dual-team-0').value,'c0');
});
test('replacement failure retains the outgoing and incoming choices',async t=>{
 const f=fixture(t);locked(f,1);f.doc.getElementById('dual-old').value='c4';f.doc.getElementById('dual-new').value='c6';
 f.store.mutate=async()=>null;await f.api.replaceDualWing();
 assert.equal(f.doc.getElementById('dual-old').value,'c4');assert.equal(f.doc.getElementById('dual-new').value,'c6');
});
test('double modifier stays a gold-only explicit choice across redraws',async t=>{
 const f=fixture(t);f.api.selectDualTier('gold');f.doc.getElementById('dual-double').checked=true;
 f.render();assert.equal(f.doc.getElementById('dual-double').checked,true);
 f.api.selectDualTier('bronze');assert.equal(f.doc.getElementById('dual-double').checked,false);
 await f.api.prepareDualWings();assert.match(f.calls[0][1].choice,/:single$/);
 f.api.selectDualTier('gold');assert.equal(f.doc.getElementById('dual-double').checked,true);
});

test('native dual select swaps across teams, survives tier redraw and respects the rendered revision', async t=>{
 const f=fixture(t);f.bindEditor();
 const w=f.doc.defaultView, slot=i=>f.doc.getElementById('dual-team-'+i);
 function choose(i,id){
   slot(i).value=id;
   slot(i).dispatchEvent(new w.Event('change',{bubbles:true}));
 }
 choose(1,'c4');
 assert.equal(slot(1).value,'c4');
 assert.equal(slot(7).value,'c1');
 assert.deepEqual(f.save.progression.trial_squad,['c0','c1','c2']);
 f.api.selectDualTier('gold');
 f.api.selectDualTier('bronze');
 assert.equal(f.doc.querySelectorAll('[data-formation-slot]').length,12);
 assert.equal(slot(7).value,'c1');
 assert.equal(f.calls.length,0);
 await f.api.prepareDualWings();
 assert.deepEqual(f.calls,[['dual_prepare',{choice:'bronze:barrier:single',item_id:'2026-W49:3',squad:['c0','c4','c2','c3','c1','c5'],count:7}]]);
 f.save.progression.dual_wings.revision++;
 choose(1,'c0');
 assert.equal(slot(1).value,'c4');
 assert.equal(slot(0).value,'c0');
});

test('dual reserve taps replace occupied slots, escape cancels and no edit submits a draft', t=>{
 const f=fixture(t);f.bindEditor();
 const w=f.doc.defaultView, target=f.doc.querySelector('[data-formation-slot="1,0"]');
 const reserve=f.doc.querySelector('[data-formation-reserve="c6"]');
 function tap(node){
   for(const type of ['pointerdown','pointerup','click']){
     const event=new w.MouseEvent(type,{bubbles:true,cancelable:true,button:0});
     Object.assign(event,{pointerId:1,pointerType:'touch',isPrimary:true});
     node.dispatchEvent(event);
   }
 }
 tap(reserve);
 f.doc.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}));
 tap(target);
 assert.equal(f.doc.getElementById('dual-team-6').value,'c3');
 tap(reserve);tap(target);
 assert.equal(f.doc.getElementById('dual-team-6').value,'c6');
 assert.deepEqual(f.save.progression.reserve_squad,['c3','c4','c5']);
 assert.equal(f.calls.length,0);
});
