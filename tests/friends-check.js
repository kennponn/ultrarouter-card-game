const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{JSDOM}=require('jsdom');
function fixture(t){const dom=new JSDOM('<body><main></main></body>');t.after(()=>dom.window.close());dom.window.confirm=()=>true;const calls=[],save={daily:{date:'2026-12-05'},girls:{c01:{star:5}},friends:{support:'c01'}},view={self:1,entries:[{id:2,name:'<script>x</script>',accepted:true,girl:{id:'c12',level:60,star:4},borrowable:true}],borrow_used:false};const store={sessionEpoch:1,profile:{friends_enabled:true},ready:()=>true,applyState:()=>{},api:async()=>view,mutate:async(a,f)=>{calls.push([a,JSON.parse(JSON.stringify(f))]);return {}}};const ctx=vm.createContext({Store:store,SAVE:save,SITE:{ep:{friends:'/friends',dualFriends:'/dual'}},GIRLS:[{id:'c01',name:'剑士'},{id:'c12',name:'医师'}],document:dom.window.document,window:dom.window,showModal:s=>dom.window.document.querySelector('main').innerHTML=s,toast:()=>{},esc:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;')});const api=vm.runInContext(fs.readFileSync('frontend/js/features/progression/friends.js','utf8')+';({openGameFriends,gameFriendAction,openDualFriends,dualFriendsMarkup})',ctx);return{api,store,save,view,calls,doc:dom.window.document};}
test('friend borrowing sends identity and day only, and names remain plain text',async t=>{const f=fixture(t);await f.api.openGameFriends();assert.equal(f.doc.querySelector('script'),null);await f.api.gameFriendAction('borrow',2,'c12');assert.deepEqual(f.calls,[['friend_borrow',{opponent_id:2,girl_id:'c12',item_id:'2026-12-05'}]]);assert.equal(f.save.friends.borrow,undefined);});
test('pending links and used daily borrow cannot request a loan',async t=>{const f=fixture(t);f.view.entries[0].accepted=false;await f.api.openGameFriends();await f.api.gameFriendAction('borrow',2,'c12');f.view.entries[0].accepted=true;f.view.borrow_used=true;await f.api.gameFriendAction('borrow',2,'c12');assert.equal(f.calls.length,0);});
test('friend requests preserve explicit target and support selection',async t=>{const f=fixture(t);await f.api.openGameFriends();f.doc.querySelector('[data-friend-id]').value='3';await f.api.gameFriendAction('request');await f.api.gameFriendAction('support');assert.deepEqual(f.calls,[['friend_request',{opponent_id:3}],['friend_support',{girl_id:'c01'}]]);});
test('friend modal ignores responses from a previous account',async t=>{const f=fixture(t);let done;f.store.api=()=>new Promise(r=>done=r);const promise=f.api.openGameFriends();f.store.sessionEpoch=2;done(f.view);await promise;assert.doesNotMatch(f.doc.body.textContent,/ID.1/);});
test('dual friend board separates tiers and sorts ties deterministically',t=>{const f=fixture(t);f.doc.querySelector('main').innerHTML=f.api.dualFriendsMarkup({week:'2026-W49',rows:[{tier:'gold',user_id:3,name:'甲',rounds:12,score:90},{tier:'gold',user_id:2,name:'乙',rounds:12,score:90}]});assert.equal(f.doc.querySelectorAll('table').length,2);assert.match(f.doc.querySelector('tbody').textContent,/1乙 · 21290/);assert.match(f.doc.body.textContent,/无额外资源奖励/);});
test('borrow rollout closure is enforced even for an already-open dialog',async t=>{const f=fixture(t);await f.api.openGameFriends();f.store.profile.progression={features:{borrow:false}};await f.api.gameFriendAction('borrow',2,'c12');assert.equal(f.calls.length,0);});
test('friend mutations reject repeated clicks and unknown commands',async t=>{const f=fixture(t);await f.api.openGameFriends();let done;f.store.mutate=(a,p)=>{f.calls.push([a,p]);return new Promise(r=>done=r);};await f.api.gameFriendAction('arbitrary');const pending=f.api.gameFriendAction('borrow',2,'c12');await f.api.gameFriendAction('borrow',2,'c12');assert.equal(f.calls.length,1);done({});await pending;});
test('a late friend mutation cannot reopen a dialog after account change',async t=>{const f=fixture(t);await f.api.openGameFriends();let done;f.store.mutate=()=>new Promise(r=>done=r);const pending=f.api.gameFriendAction('borrow',2,'c12');f.store.sessionEpoch++;f.doc.querySelector('main').innerHTML='new account';done({});await pending;assert.equal(f.doc.querySelector('main').textContent,'new account');});
test('dual board ignores an older request and renders hostile names as text',async t=>{const f=fixture(t),responses=[];f.store.api=()=>new Promise(r=>responses.push(r));const old=f.api.openDualFriends(),recent=f.api.openDualFriends('previous');assert.equal(responses.length,1);responses[0]({week:'2026-W49',rows:[]});await new Promise(resolve=>setImmediate(resolve));assert.equal(responses.length,2);responses[1]({week:'2026-W48',rows:[{tier:'gold',user_id:2,name:'<script>bad()</script>',rounds:1,score:99}]});await Promise.all([old,recent]);assert.match(f.doc.body.textContent,/2026-W48/);assert.equal(f.doc.querySelector('script'),null);});

test('switching weeks preserves the selected dual ranking and shows only its rows',async t=>{
 const f=fixture(t), reads=[];
 f.store.api=async url=>{
  reads.push(url);
  return {week:reads.length===1?'2026-W49':'2026-W48',rows:[
   {tier:'gold',user_id:2,name:'甲',rounds:8,score:80},
   {tier:'gold',user_id:3,name:'乙',rounds:10,score:90}
  ]};
 };
 const first=()=>f.doc.querySelector('table:not([hidden]) tr th b').textContent;
 await f.api.openDualFriends();
 assert.equal(first(),'甲');
 f.doc.querySelector('[data-friend-sort="score"]').click();
 assert.equal(first(),'乙');
 f.doc.querySelector('[data-friend-open="previous"]').click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(reads,['/dual','/dual?week=previous']);
 assert.equal(f.doc.querySelectorAll('table:not([hidden])').length,1);
 assert.equal(first(),'乙');
 assert.equal(f.doc.querySelector('[data-friend-open="previous"]').getAttribute('aria-pressed'),'true');
});

test('repeated friend opens share one pending query',async t=>{
 const f=fixture(t);let resolve,reads=0;f.store.api=()=>{reads++;return new Promise(r=>resolve=r);};
 const requests=Array.from({length:20},()=>f.api.openGameFriends());
 assert.equal(reads,1);resolve(f.view);await Promise.all(requests);
 assert.match(f.doc.body.textContent,/我的游戏账号ID：1/);
});
test('closing or replacing a loading friend dialog cannot be undone by a late response',async t=>{
 const f=fixture(t);let resolve;f.store.api=()=>new Promise(r=>resolve=r);
 const pending=f.api.openGameFriends();f.doc.querySelector('main').innerHTML='<p>another dialog</p>';
 resolve(f.view);await pending;assert.equal(f.doc.querySelector('main').textContent,'another dialog');
});
test('a late friend mutation cannot reopen a dismissed dialog',async t=>{
 const f=fixture(t);await f.api.openGameFriends();let resolve;f.store.mutate=()=>new Promise(r=>resolve=r);
 const pending=f.api.gameFriendAction('borrow',2,'c12');f.doc.querySelector('main').innerHTML='closed';
 resolve({});await pending;assert.equal(f.doc.querySelector('main').textContent,'closed');
});
test('old friend controls cannot mutate the next account or a replacement view',async t=>{
 const f=fixture(t);await f.api.openGameFriends();const button=f.doc.querySelector('[data-friend-action="borrow"]');
 assert.ok(button);f.store.sessionEpoch++;await f.api.openGameFriends();button.click();await Promise.resolve();
 assert.equal(f.calls.length,0);
});
test('read failure keeps friend form values and offers a retry',async t=>{
 const f=fixture(t);await f.api.openGameFriends();f.doc.querySelector('[data-friend-id]').value='42';f.doc.querySelector('[data-friend-support]').value='';
 f.store.api=async()=>{throw Error('offline');};await f.api.openGameFriends();
 assert.equal(f.doc.querySelector('[data-friend-id]').value,'42');assert.equal(f.doc.querySelector('[data-friend-support]').value,'');
 assert.ok(f.doc.querySelector('[data-friend-retry]'));
 f.store.api=async()=>f.view;await f.api.openGameFriends();
 assert.equal(f.doc.querySelector('[data-friend-id]').value,'42');assert.equal(f.doc.querySelector('[data-friend-support]').value,'');
});
test('a failed action keeps the form and restores controls without an unhandled rejection',async t=>{
 const f=fixture(t);await f.api.openGameFriends();f.doc.querySelector('[data-friend-id]').value='42';
 f.store.mutate=async()=>{throw Error('offline');};await f.api.gameFriendAction('request');
 assert.equal(f.doc.querySelector('[data-friend-id]').value,'42');assert.equal(f.doc.querySelector('[data-friend-action="request"]').disabled,false);
});
test('saving invalidates an old read and fetches the confirmed friend state',async t=>{
 const f=fixture(t);await f.api.openGameFriends();const replies=[],applied=[];f.store.api=()=>new Promise(r=>replies.push(r));f.store.applyState=v=>applied.push(v);
 const old=f.api.openGameFriends();let mutated;f.store.mutate=()=>new Promise(r=>mutated=r);
 const action=f.api.gameFriendAction('borrow',2,'c12');mutated({});await Promise.resolve();await Promise.resolve();
 replies[0]({...f.view,entries:[]});await Promise.resolve();await Promise.resolve();await Promise.resolve();
 assert.equal(applied.length,0,'pre-save read must not be applied');assert.equal(replies.length,2);
 replies[1]({...f.view,save:f.save,borrow_used:true});await Promise.all([old,action]);assert.equal(applied.length,1);assert.equal(applied[0].borrow_used,true);
});
test('opening friends default tab skips GET /social, loads recommendations on suggest tab with TTL, and tolerates missing save',async t=>{
 const f=fixture(t);
 const reads=[];
 f.store.applyState=()=>{throw new Error('should not apply when save omitted');};
 f.store.api=async url=>{
  reads.push(url);
  if(url==='/social')return {opponents:[{user_id:9,name:'星海旅人',squad:[{id:'c01'}]}]};
  return f.view;
 };
 const dom=new JSDOM('<body><main></main></body>');t.after(()=>dom.window.close());
 const ctx=vm.createContext({Store:f.store,SAVE:f.save,SITE:{ep:{friends:'/friends',dualFriends:'/dual',social:'/social'}},GIRLS:[{id:'c01',name:'剑士'},{id:'c12',name:'医师'}],document:dom.window.document,window:dom.window,showModal:s=>dom.window.document.querySelector('main').innerHTML=s,toast:()=>{},esc:s=>String(s)});
 const api=vm.runInContext(fs.readFileSync('frontend/js/features/progression/friends.js','utf8')+';({openGameFriends})',ctx);
 await api.openGameFriends();
 assert.deepEqual(reads,['/friends']);
 dom.window.document.querySelector('[data-friend-tab="suggest"]').click();
 await new Promise(setImmediate);
 assert.deepEqual(reads,['/friends','/social']);
 assert.match(dom.window.document.body.textContent,/星海旅人/);
 dom.window.document.querySelector('[data-friend-tab="list"]').click();
 dom.window.document.querySelector('[data-friend-tab="suggest"]').click();
 await new Promise(setImmediate);
 assert.deepEqual(reads,['/friends','/social']);
});
test('new account controls stay busy when the old account mutation finishes',async t=>{
 const f=fixture(t);await f.api.openGameFriends();const replies=[];f.store.mutate=()=>new Promise(r=>replies.push(r));
 const old=f.api.gameFriendAction('borrow',2,'c12');f.store.sessionEpoch++;await f.api.openGameFriends();
 const recent=f.api.gameFriendAction('borrow',2,'c12');replies[0]({});await old;
 assert.equal(f.doc.querySelector('[data-friend-action="borrow"]').disabled,true);replies[1]({});await recent;
});

function sharedDialogFixture(t){
 const dom=new JSDOM(fs.readFileSync('index.html','utf8'),{runScripts:'outside-only'});t.after(()=>dom.window.close());
 const w=dom.window,requests=[],calls=[],view={self:1,entries:[],borrow_used:false};
 Object.assign(w,{BAT:null,Store:{sessionEpoch:1,profile:{friends_enabled:true},ready:()=>true,applyState:()=>{},api:()=>new Promise(resolve=>requests.push(resolve)),mutate:async(a,f)=>{calls.push([a,f]);return null;}},SAVE:{daily:{date:'2026-12-06'},girls:{},friends:{}},GIRLS:[],SITE:{ep:{friends:'/friends',dualFriends:'/dual'}},requireGame:()=>true,toast:()=>{}});
 w.eval(fs.readFileSync('frontend/js/shared/ui.js','utf8')+'\n'+fs.readFileSync('frontend/js/features/progression/friends.js','utf8')+`\n
 stopArenaPolling=()=>{};renderTopbar=()=>{};renderHome=()=>{};renderGacha=()=>{};renderSquad=()=>{};renderStage=()=>{};renderModes=()=>{};renderBag=()=>{};renderShop=()=>{};renderArena=()=>{};
 window.friendTest={openGameFriends,openDualFriends,nav,showModal};`);
 return {w,doc:w.document,api:w.friendTest,requests,calls,view};
}
test('the shared close button cancels a pending read and reopening starts a fresh one',async t=>{
 const f=sharedDialogFixture(t),old=f.api.openGameFriends();f.doc.querySelector('.mb-close').click();
 f.requests[0](f.view);await old;assert.equal(f.doc.querySelector('#modal-mask').classList.contains('hidden'),true);
 const current=f.api.openGameFriends();assert.equal(f.requests.length,2);f.requests[1](f.view);await current;
 assert.equal(f.doc.querySelector('#modal-mask').classList.contains('hidden'),false);
});
test('navigation cancels queued friend reads even when returning to the original page',async t=>{
 const f=sharedDialogFixture(t);f.doc.body.dataset.page='page-home';
 const old=f.api.openGameFriends(),queued=f.api.openDualFriends('previous');
 f.api.nav('page-shop');f.api.nav('page-home');f.requests[0](f.view);await Promise.all([old,queued]);
 assert.equal(f.requests.length,1);assert.equal(f.doc.querySelector('#modal-mask').classList.contains('hidden'),true);
});
test('the shared modal replacement and hidden controls cannot send friend mutations',async t=>{
 const f=sharedDialogFixture(t),pending=f.api.openGameFriends();f.requests[0](f.view);await pending;
 f.doc.querySelector('[data-friend-id]').value='42';const button=f.doc.querySelector('[data-friend-action="request"]');
 f.api.showModal('<h3>Other dialog</h3><p>kept</p>');button.click();await Promise.resolve();
 assert.equal(f.calls.length,0);assert.match(f.doc.querySelector('#modal-box').textContent,/kept/);
});
