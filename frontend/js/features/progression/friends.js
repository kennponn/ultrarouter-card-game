let friendsUI={epoch:-1};
let friendsSocialCache={epoch:-1,data:null,fetchedAt:0};
const FRIENDS_SOCIAL_TTL_MS=30000;
function friendContext(){
 if(friendsUI.epoch!==Store.sessionEpoch)friendsUI={epoch:Store.sessionEpoch,request:0,busy:false,view:null,board:null,read:null,queued:null,dialog:null,key:'',draft:{},error:''};
 return friendsUI;
}
function stopFriendsView(){
 const ctx=friendContext();
 if(ctx.dialog?.isConnected)document.getElementById('modal-mask')?.classList.add('hidden');
 ctx.request++;ctx.suggestions=null;ctx.tab='list';ctx.dialog=null;ctx.queued=null;
}
function friendViewCurrent(ctx,dialog=ctx.dialog){
 return ctx===friendContext()&&Store.ready()&&Store.profile?.friends_enabled&&dialog===ctx.dialog&&!!dialog?.isConnected&&!document.getElementById('modal-mask')?.classList.contains('hidden');
}
function rememberFriendDraft(ctx){
 if(!friendViewCurrent(ctx)||ctx.key!=='friends')return;
 const id=ctx.dialog.querySelector('[data-friend-id]'),support=ctx.dialog.querySelector('[data-friend-support]');
 if(id)ctx.draft.id=id.value;if(support)ctx.draft.support=support.value;
}
function paintFriendsView(ctx){
 const content=ctx.key==='friends'&&ctx.view?friendsMarkup(ctx.view):ctx.key!=='friends'&&ctx.board?dualFriendsMarkup(ctx.board):`<section class="friend-dialog"><h3 data-marina="friends">${ctx.key==='friends'?'好友与助战':'双翼好友榜'}</h3><p role="status">${ctx.error?'暂时无法读取，请重试。':'正在读取…'}</p></section>`;
 showModal(content);
 const dialog=document.querySelector('.friend-dialog');ctx.dialog=dialog;
 if(ctx.error){const status=document.createElement('p');status.setAttribute('role','alert');status.textContent=ctx.error;dialog.appendChild(status);const retry=document.createElement('button');retry.className='ws-command';retry.dataset.friendRetry='';retry.textContent='重新读取';dialog.appendChild(retry);}
 const id=dialog.querySelector('[data-friend-id]'),support=dialog.querySelector('[data-friend-support]');
 if(id)id.value=ctx.draft.id||'';if(support&&ctx.draft.support!==undefined)support.value=ctx.draft.support;
 dialog.oninput=dialog.onchange=event=>{
  if(!friendViewCurrent(ctx,dialog))return;
  rememberFriendDraft(ctx);
  if(event.target===support){
   const preview=dialog.querySelector('.friend-support img');
   const girl=friendGirlById(support.value||SAVE.squad?.[0]);
   if(preview&&girl?.img)preview.src=girl.img;
  }
 };
 dialog.onclick=event=>{
  const b=event.target.closest('button');if(!b||!dialog.contains(b)||b.disabled||!friendViewCurrent(ctx,dialog)||ctx.busy)return;
  if(b.hasAttribute('data-friend-rules')){
   const rules=dialog.querySelector('.wing-rules');rules.hidden=!rules.hidden;
   dialog.querySelector('[data-friend-rules]').setAttribute('aria-expanded',String(!rules.hidden));
   return;
  }
  if(b.dataset.friendSort){
   ctx.sort=b.dataset.friendSort;
   dialog.querySelectorAll('[data-friend-sort]').forEach(tab=>tab.setAttribute('aria-pressed',String(tab===b)));
   dialog.querySelectorAll('table[data-order]').forEach(table=>table.hidden=table.dataset.order!==ctx.sort);
   return;
  }
  if(b.hasAttribute('data-friend-copy')){
   const id=String(ctx.view.self);
   Promise.resolve().then(()=>window.navigator.clipboard.writeText(id)).then(()=>toast('已复制游戏账号ID'),()=>toast('我的游戏账号ID：'+id));
   return;
  }
  if(b.dataset.friendTab){
   rememberFriendDraft(ctx);ctx.tab=b.dataset.friendTab;paintFriendsView(ctx);
   if(ctx.tab==='suggest'&&!ctx.suggestions)loadFriendCandidates(ctx);
   return;
  }
  if(b.hasAttribute('data-friend-more')){
   if(!ctx.suggestions?.length)return loadFriendCandidates(ctx);
   const count=ctx.suggestions.filter(peer=>!ctx.view.entries.some(e=>e.id===peer.user_id)).length;
   if(!count)return loadFriendCandidates(ctx);
   ctx.offset=(ctx.offset+(ctx.tab==='list'?2:6))%count;rememberFriendDraft(ctx);paintFriendsView(ctx);return;
  }
  if(b.hasAttribute('data-friend-action'))return gameFriendAction(b.dataset.friendAction,Number(b.dataset.friendTarget||0),b.dataset.friendGirl||'');
  if(b.hasAttribute('data-friend-open'))return openFriendsView(b.dataset.friendOpen);
  if(b.hasAttribute('data-friend-retry'))return openFriendsView(ctx.key);
 };
 if(ctx.busy)dialog.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);
}
// Recommendations use public squads only. The friend service owns every relationship.
async function loadFriendCandidates(ctx){
 const dialog=ctx.dialog;
 if(!friendViewCurrent(ctx,dialog))return;
 if(!SITE.ep.social){ctx.suggestions=[];paintFriendsView(ctx);return;}
 try{
  const epoch=Store.sessionEpoch;
  const dayChanged=typeof Store.isDayChanged==='function'&&Store.isDayChanged();
  let data;
  if(typeof Store.cachedGet==='function'){
   data=await Store.cachedGet('social',SITE.ep.social,FRIENDS_SOCIAL_TTL_MS);
  }else if(friendsSocialCache.epoch===epoch&&friendsSocialCache.data&&!dayChanged&&Date.now()-friendsSocialCache.fetchedAt<FRIENDS_SOCIAL_TTL_MS){
   data=friendsSocialCache.data;
  }else{
   data=await Store.api(SITE.ep.social,'GET');
   if(epoch===Store.sessionEpoch)friendsSocialCache={epoch,data,fetchedAt:Date.now()};
  }
  if(!friendViewCurrent(ctx,dialog))return;
  const seen=new Set([ctx.view.self,...ctx.view.entries.map(e=>e.id)]);
  const candidates=[...(data.opponents||[]),...(data.power_board||[]),...(data.arena_board||[])];
  ctx.peers=new Map(candidates.map(peer=>[peer.user_id,peer]));
  ctx.suggestions=candidates.filter(({user_id:id})=>{
   if(!Number.isSafeInteger(id)||id<=0||seen.has(id))return false;
   seen.add(id);return true;
  });
  for(let i=ctx.suggestions.length-1;i>0;i--){
   const j=Math.floor(Math.random()*(i+1));
   [ctx.suggestions[i],ctx.suggestions[j]]=[ctx.suggestions[j],ctx.suggestions[i]];
  }
  ctx.offset=0;
 }catch{
  if(!friendViewCurrent(ctx,dialog))return;
  ctx.suggestions=[];ctx.offset=0;
 }
 rememberFriendDraft(ctx);paintFriendsView(ctx);
}
function friendGirlById(id) {
 if(!id)return undefined;
 if(typeof GIRLS_BY_ID!=='undefined')return GIRLS_BY_ID.get(id);
 if(typeof GIRLS!=='undefined'&&Array.isArray(GIRLS)){
  if(friendGirlById.src!==GIRLS){friendGirlById.src=GIRLS;friendGirlById.map=new Map(GIRLS.map(girl=>[girl.id,girl]));}
  return friendGirlById.map.get(id);
 }
 return undefined;
}
function friendPortrait(id) {
 const girl=friendGirlById(id);
 const src=girl?.img||'assets/ui/module-replica/marina/compass.webp';
 return `<span class="friend-face"><img src="${esc(src)}" alt="" class="${girl?.img?'portrait':''}"></span>`;
}
function friendPanel(key,title,items,tools='',empty='暂无记录') {
 return `<section class="friend-panel friend-${key}"><h4><span>${title}</span>${tools}</h4>
   <div class="friend-cards">${items||`<p>${empty}</p>`}</div></section>`;
}
function friendsMarkup(v){
 const ctx=friendContext(), own=SAVE.friends||{},borrow=own.borrow||own.lease;
 const hero=id=>friendGirlById(id), names=id=>hero(id)?.name||id;
 const tab=ctx.tab||'list', list=v.entries.filter(e=>e.accepted), pending=v.entries.filter(e=>!e.accepted);
 const button=(action,id,label,ready=true,girl='')=>`<button type="button" data-friend-action="${action}" data-friend-target="${id}" data-friend-girl="${esc(girl)}" ${ready&&!ctx.busy?'':'disabled'}>${esc(label)}</button>`;
 const tabButton=(key,label)=>`<button type="button" data-friend-tab="${key}" aria-pressed="${tab===key}">${label}</button>`;
 const publicLeader=id=>ctx.peers?.get(id)?.squad?.[0]?.id;
 const person=(name,id)=>`<div><b>${esc(name||'玩家')}</b><small>ID ${id}</small></div>`;
 const row=e=>{
  const eligible=!!e.borrowable&&!v.borrow_used&&Store.profile?.progression?.features?.borrow!==false;
  const peer=friendPortrait(publicLeader(e.id)||e.girl?.id)+person(e.name,e.id);
  if(!e.accepted) return `<article>${peer}
    ${e.incoming?button('remove',e.id,'拒绝')+button('accept',e.id,'接受'):'<small>等待对方接受</small>'+button('remove',e.id,'取消申请')}</article>`;
  return `<article>${peer}
    <section>${e.girl?friendPortrait(e.girl.id)+`<div><b>${esc(names(e.girl.id))}</b><small>Lv.${e.girl.level}　★ ${e.girl.star}</small></div>`:'尚未设置助战'}</section>
    ${button('borrow',e.id,v.borrow_used?'今日已借用':eligible?'设为领队':'不可借出',eligible,e.girl?.id||'')}
    <button type="button" class="friend-remove" data-friend-action="remove" data-friend-target="${e.id}" aria-label="移除好友" title="移除好友">⋯</button></article>`;
 };
 const pool=(ctx.suggestions||[]).filter(peer=>!v.entries.some(e=>e.id===peer.user_id));
 const picks=pool.slice(ctx.offset).concat(pool.slice(0,ctx.offset)).slice(0,tab==='list'?2:6);
 const recommended=picks.map(peer=>`<article>${friendPortrait(peer.squad?.[0]?.id)}${person(peer.name,peer.user_id)}${button('request',peer.user_id,'＋ 添加')}</article>`).join('');
 const support=ctx.draft.support??own.support;
 const banner=hero(support)||hero(SAVE.squad?.[0]);
 const supportOptions=GIRLS.filter(g=>SAVE.girls[g.id]?.star>0).map(g=>`<option value="${g.id}" ${support===g.id?'selected':''}>${esc(g.name)}</option>`).join('');
 const cards=friendPanel('list','我的好友',list.map(row).join(''),list.length>1?`<small>共 ${list.length} 位</small>`:'','暂无好友，可在推荐好友中添加。');
 const requests=friendPanel('pending','好友申请',pending.map(row).join(''),pending.length>1?`<small>共 ${pending.length} 条</small>`:'','暂无好友申请');
 const suggestions=friendPanel('suggest','推荐好友',recommended,'<button type="button" data-friend-more>↻ 换一批</button>',ctx.suggestions?'暂无其他可推荐的船长，可通过 ID 添加。':'正在读取推荐…');
 const rules=`<section class="friend-panel friend-rules"><h4><span>助战说明</span></h4>
  <p>每日可借一名好友，开局冻结属性并绑定本份密约，可完成该密约所需的多场手动战斗。替换航线队首位，不能与其他队员同名。等级最多为原队平均等级＋5，最终属性也按该幅度封顶。扫荡和试算只用本人队伍。</p>
  <p>借出奖励 200 金币，每日最多 5 次，经邮箱领取。觉醒后受登记限制的奇物角色不可借出。好友上限 100，含待处理申请。</p>
  ${own.frame?button('frame',0,own.frame_active?'卸下双翼头像框':'使用双翼头像框'):''}${tabButton('list','返回好友')}</section>`;
 return `<section class="friend-dialog" data-friend-page="${tab}"><h3 data-marina="friends">好友与助战</h3>
  <aside>${tabButton('list','我的好友')}${tabButton('suggest','推荐好友')}${tabButton('pending','好友申请'+(pending.length?`<sup>${pending.length}</sup>`:''))}
   <button type="button" data-friend-open="dual">双翼好友榜</button>
   <div><button type="button" data-friend-copy aria-label="复制我的游戏账号ID">我的游戏账号ID：${v.self}</button><small>好友 ${list.length} / 100</small>
   <div class="friend-search"><input data-friend-id type="number" aria-label="好友账号ID" placeholder="输入好友 ID" min="1" inputmode="numeric"><button type="button" data-friend-action="request" aria-label="申请添加" title="申请添加">＋</button></div>
   ${own.frame?tabButton('support','管理头像框'):''}</div></aside>
  <header class="friend-support"><h4><span>我的助战</span></h4>
   ${banner?.img?`<img src="${esc(banner.img)}" alt="">`:''}
   <select data-friend-support aria-label="我的助战角色"><option value="">不设置助战</option>${supportOptions}</select>
   ${button('support',0,'保存')}<button type="button" class="friend-help" data-friend-tab="${tab==='support'?'list':'support'}" aria-label="助战说明与头像框">?</button></header>
  <main>${borrow?`<div class="friend-loan">已选助战：${esc(names(borrow.girl_id))}（好友${borrow.friend_id}）${own.lease?' · 已锁定本份密约':' · 待手动开局锁定'}${button('borrow_cancel',0,'取消助战')}</div>`:''}
   ${tab==='list'?cards+requests+(ctx.suggestions?suggestions:''):tab==='suggest'?suggestions:tab==='pending'?requests:rules}
  </main></section>`;
}
function openGameFriends(){return openFriendsView('friends');}
function openFriendsView(key){
 if(!Store.ready()||!Store.profile?.friends_enabled||!['friends','dual','previous'].includes(key))return;
 const ctx=friendContext();if(ctx.busy)return;
 rememberFriendDraft(ctx);
 if(!friendViewCurrent(ctx)||ctx.key!==key){if(!friendViewCurrent(ctx)){ctx.tab='list';ctx.suggestions=null;}ctx.request++;ctx.key=key;ctx.error='';ctx.board=null;paintFriendsView(ctx);}
 if(ctx.read){
  if(ctx.read.request!==ctx.request||ctx.read.key!==key){ctx.request++;ctx.queued=key;}
  return ctx.read.promise;
 }
 const read={request:++ctx.request,key};ctx.read=read;
 const current=()=>friendViewCurrent(ctx)&&read.request===ctx.request&&ctx.key===key;
 read.promise=(async()=>{
  try{
   const url=key==='friends'?SITE.ep.friends:SITE.ep.dualFriends+(key==='previous'?'?week=previous':'');
   const v=await Store.api(url,'GET');if(!current())return;
   rememberFriendDraft(ctx);if(v&&v.save)Store.applyState(v);ctx.error='';
   if(key==='friends')ctx.view=v;else ctx.board=v;
   paintFriendsView(ctx);
   if(key==='friends'&&!ctx.suggestions&&ctx.tab==='suggest')loadFriendCandidates(ctx);
  }catch(e){if(current()){rememberFriendDraft(ctx);ctx.error=e.message||'读取失败';paintFriendsView(ctx);}}
  finally{
   if(ctx.read===read){ctx.read=null;const queued=ctx.queued;ctx.queued=null;if(queued&&friendViewCurrent(ctx)&&!ctx.busy)return openFriendsView(queued);}
  }
 })();
 return read.promise;
}
async function gameFriendAction(action,id=0,girl=''){
 const ctx=friendContext();if(ctx.busy||!ctx.view||ctx.key!=='friends'||!friendViewCurrent(ctx)||!['request','accept','remove','support','borrow','borrow_cancel','frame'].includes(action))return;let fields={};
 if(action==='request'&&!id)id=Number(document.querySelector('[data-friend-id]')?.value);
 if(['request','accept','remove','borrow'].includes(action)){if(!Number.isSafeInteger(id)||id<1||id===ctx.view.self)return;fields.opponent_id=id;}
 if(action==='support')fields.girl_id=document.querySelector('[data-friend-support]')?.value||'';
 if(action==='borrow'){const peer=ctx.view.entries.find(v=>v.id===id);if(Store.profile?.progression?.features?.borrow===false||ctx.view.borrow_used||!peer?.accepted||!peer.borrowable||peer.girl?.id!==girl)return;fields.girl_id=girl;fields.item_id=SAVE.daily.date;}
 if(action==='frame')fields.enabled=!SAVE.friends?.frame_active;
 if(action==='remove'&&!window.confirm('确认移除好友或撤销这份申请？已开局的助战快照保持原样。'))return;
 rememberFriendDraft(ctx);ctx.busy=true;ctx.request++;ctx.queued=null;ctx.error='';paintFriendsView(ctx);
 const dialog=ctx.dialog;
 let success=false;
 try{
  const result=await Store.mutate('friend_'+action,fields);if(!friendViewCurrent(ctx,dialog)||!result)return;
  success=true;ctx.view=null;if(action==='request')delete ctx.draft.id;if(action==='support')delete ctx.draft.support;
  if(typeof applyContractAppearance==='function')applyContractAppearance();
 }catch(e){if(friendViewCurrent(ctx,dialog))ctx.error=e.message||'操作失败，请重试';}
 finally{
  ctx.busy=false;
  if(friendViewCurrent(ctx,dialog)){
   paintFriendsView(ctx);
   if(success)await openGameFriends();
  }
 }
}
function dualFriendsMarkup(v){
 const ctx=friendContext(), sort=ctx.sort||'rounds';
 const table=(rows,kind)=>{
  const sorted=[...rows].sort((a,b)=>(kind==='rounds'?a.rounds-b.rounds:b.score-a.score)||a.user_id-b.user_id);
  return `<table data-order="${kind}" aria-label="${kind==='rounds'?'回合榜':'评级榜'}" ${sort===kind?'':'hidden'}><tbody>${sorted.map((r,n)=>{
    const peer=ctx.view?.entries.find(e=>e.id===r.user_id);
    const self=r.user_id===(ctx.view?.self??Store.authUserId);
    const hero=r.girl?.id||r.squad?.[0]?.id||ctx.peers?.get(r.user_id)?.squad?.[0]?.id||peer?.girl?.id||(self?SAVE.friends?.support||SAVE.squad?.[0]:null);
    return `<tr><td>${n+1}</td><th scope="row">${friendPortrait(hero)}<b>${esc(r.name||'玩家')}</b><small> · ${r.user_id}</small></th><td>${r.rounds}</td><td>${r.score}</td></tr>`;
  }).join('')}</tbody></table>`;
 };
 const panels=Object.entries({bronze:'铜',silver:'银',gold:'金'}).map(([tier,name])=>{
  const rows=v.rows.filter(r=>r.tier===tier);
  return `<article data-tier="${tier}"><h4>${name}档</h4><div>${rows.length?table(rows,'rounds')+table(rows,'score'):'<p>暂无完赛成绩</p>'}</div></article>`;
 }).join('');
 return `<section class="friend-dialog wing-board"><h3 data-marina="friends">双翼好友榜</h3>
  <div class="wing-tools"><button type="button" data-friend-rules aria-label="排行榜说明" aria-expanded="false">?</button><button type="button" data-friend-open="friends">管理好友与头像框</button></div>
  <section class="wing-rules" hidden><b>双翼好友榜 · ${esc(v.week)}</b>
   <p>只显示自己与当前好友，三档分别排名，仅展示完赛成绩。每周首场完赛冻结奖励比较名单，删好友不会改变奖励资格。</p>
   <p>同档至少两人完赛，回合最少或评级分最高的第一名获得永久双翼头像框。相同成绩按账号ID排序。周结束后打开榜单结算，无额外资源奖励。</p>
   <button type="button" data-friend-rules>知道了</button>
  </section>
  <nav aria-label="榜期"><button data-friend-open="dual" aria-pressed="${ctx.key!=='previous'}">本周</button><button data-friend-open="previous" aria-pressed="${ctx.key==='previous'}">上周</button></nav>
  <nav aria-label="排名方式"><button data-friend-sort="rounds" aria-pressed="${sort==='rounds'}">回合榜</button><button data-friend-sort="score" aria-pressed="${sort==='score'}">评级榜</button></nav>
  <div class="wing-tiers">${panels}</div>
  <footer>周榜第一名获得<em>永久</em>双翼头像框</footer></section>`;
}
function openDualFriends(period=''){return openFriendsView(period==='previous'?'previous':'dual');}
