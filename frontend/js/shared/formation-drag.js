/* Shared drag interaction. Only drafts change here; committed rosters come from Store. */
let formationDrag = null, formationClickUntil = 0;
const formationSourceSelector = '[data-squad-id],#owned-list .card,[data-mode-slot],[data-mode-reserve],[data-bounty-slot],[data-bounty-pick],[data-gw-slot],[data-gw-pick],[data-formation-slot],[data-formation-reserve]';

function formationBench(kind, ids = GIRLS.filter(g => SAVE.girls[g.id]?.star).map(g => g.id)) {
  const locked = kind === 'bounty' ? bountyUI.busy || !bountyEditable() || !bountyDraftCurrent() :
    kind === 'guildwar' ? guildWarUI.busy || !guildWarEditable() || !guildWarCurrent() : false;
  return `<details class="formation-bench" data-formation-bench="${esc(kind)}" open><summary>替补席 · 拖到阵位上阵，拖回这里下阵</summary><div>${ids.map(id => {
    const g = GIRLS_BY_ID.get(id);
    return g ? `<button type="button" draggable="${!locked}" ${locked ? 'disabled' : ''} data-formation-reserve="${esc(id)}" aria-label="${esc(g.name)}，拖动上阵或点选后点阵位"><img src="${esc(g.img)}" alt="" draggable="false"><span>${esc(g.name)}</span></button>` : '';
  }).join('')}</div></details>`;
}

function formationContext(element) {
  if (!element || !Store.ready()) return null;
  const mode = element.closest('[data-mode-formation]');
  if (mode) return {kind:'mode',root:mode,key:mode.dataset.modeFormation,
    teams:() => [modeSquadIds(mode.dataset.modeFormation)],
    allowed:() => modeSquadEditable(mode.dataset.modeFormation),
    edit:(_team,slot,id) => editModeSquadSlot(mode.dataset.modeFormation,slot,id)};
  const selects = element.closest('[data-formation-selects]');
  if (selects) return {kind:'select',root:selects,key:selects.dataset.formationSelects,
    teams:() => [...selects.querySelectorAll('fieldset')].map(group => [...group.querySelectorAll('select')].map(s => s.value)),
    allowed:() => !selects.querySelector('select:disabled') && !Store.mutationBusy &&
      (!selects.closest('[data-dual-owner]') || dualViewCurrent(selects.closest('[data-dual-owner]').dataset.dualOwner)),
    commit:(teams, native = false) => {
      const controls = [...selects.querySelectorAll('select')];
      const ids = teams.flat();
      if (ids.length !== controls.length || ids.some((id,i) => id && ![...controls[i].options].some(o => o.value === id && !o.disabled))) return;
      controls.forEach((s,i) => { s.value = ids[i] || ''; });
      if (selects.dataset.formationSelects === 'dual') rememberDualDraft();
      else if (!native) updateGrowthTeams(); // Growth selects already update via onchange.
      refreshFormationSelects(selects);
    }};
  if (element.closest('#bounty-body') && element.closest('[data-bounty-slot],[data-bounty-pick],[data-formation-bench="bounty"]')) {
    const picker = element.closest('dialog') ? bountyUI.picker : null;
    const root = picker ? element.closest('dialog') : document.getElementById('bounty-body');
    return {kind:'bounty',root,key:'bounty',teams:() => picker ? picker.teams : bountyUI.draft,
      allowed:() => !bountyUI.busy && bountyEditable() && bountyDraftCurrent() && (!picker || bountyUI.picker === picker),
      commit:teams => { if (picker) {picker.teams=teams;bountyRenderPicker();} else {bountyUI.draft=teams;bountyUI.dirty=true;bountyClearSelection();paintBounty();} }};
  }
  if (element.closest('#guildwar-body') && element.closest('[data-gw-edit],[data-gw-pick],[data-formation-bench="guildwar"]')) {
    const picker = element.closest('dialog') ? guildWarUI.picker : null;
    return {kind:'guildwar',root:picker ? element.closest('dialog') : document.getElementById('guildwar-body'),key:'guildwar',
      teams:() => [picker ? picker.squad : guildWarUI.draft],
      allowed:() => !guildWarUI.busy && guildWarEditable() && guildWarCurrent(guildWarUI.view) && (!picker || guildWarUI.picker === picker),
      commit:teams => { if(picker){picker.squad=teams[0];guildWarRenderPicker();}else{guildWarUI.draft=teams[0];guildWarUI.dirty=true;paintGuildWar();} }};
  }
  const main = element.closest('#page-squad');
  if (main) return {kind:'main',root:main,key:'main',teams:() => [SAVE.squad],
    allowed:() => !Store.mutationBusy && squadMutation?.epoch !== Store.sessionEpoch,
    commit:teams => persistSquad(teams[0].filter(Boolean))};
  return null;
}

function formationPosition(node, ctx) {
  if (node.hasAttribute('data-formation-slot')) return node.dataset.formationSlot.split(',').map(Number);
  if (node.hasAttribute('data-bounty-slot')) return [Number(node.dataset.bountyTeam),Number(node.dataset.bountySlot)];
  if (node.hasAttribute('data-gw-edit')) return [0,Number(node.dataset.gwEdit)];
  const slot = node.closest('[data-squad-slot],[data-mode-slot]');
  return slot ? [0,Number(slot.dataset.squadSlot ?? slot.dataset.modeSlot)] : null;
}
function formationID(node, ctx) {
  const pos = formationPosition(node,ctx);
  return pos ? ctx.teams()?.[pos[0]]?.[pos[1]] : node.dataset.formationReserve || node.dataset.modeReserve || node.dataset.bountyPick || node.dataset.gwPick || node.dataset.squadId || node.dataset.id;
}
function formationFingerprint(ctx) { return JSON.stringify(ctx.teams()); }
function formationValid(drag) {
  return drag && Store.ready() && !battleRunning && drag.epoch === Store.sessionEpoch && drag.owner === Store.authUserId &&
    drag.page === document.body.dataset.page && drag.ctx.root.isConnected && drag.ctx.allowed() && drag.original === formationFingerprint(drag.ctx);
}
function cancelFormationDrag() {
  formationSelected = null;
  clearFormationPointer();
}
function clearFormationPointer() {
  const drag=formationDrag;formationDrag=null;
  if(drag?.active)formationClickUntil=performance.now()+400;
  if(drag?.scrollFrame)window.cancelAnimationFrame(drag.scrollFrame);
  drag?.ghost?.remove();
  document.querySelectorAll('.formation-dragging,.formation-drop-target').forEach(n=>n.classList.remove('formation-dragging','formation-drop-target'));
  if(drag?.pointerId!=null)try{drag.node.releasePointerCapture?.(drag.pointerId);}catch(_){}
}
function formationTarget(element, drag) {
  const node=element?.closest?.('[data-squad-slot],[data-mode-slot],[data-bounty-slot],[data-gw-slot],[data-formation-slot],[data-formation-bench],#owned-list,.adv-bench,.mode-reserves');
  if(!node || node.disabled || !drag.ctx.root.contains(node))return null;
  const ctx=formationContext(node);
  if(!ctx || ctx.kind!==drag.ctx.kind || ctx.key!==drag.ctx.key || ctx.root!==drag.ctx.root)return null;
  return {node,pos:formationPosition(node,ctx)};
}
function markFormationTarget(target) {
  document.querySelectorAll('.formation-drop-target').forEach(n=>n.classList.remove('formation-drop-target'));
  target?.node.classList.add('formation-drop-target');
}
function scrollFormationDrag(drag) {
  if(formationDrag!==drag||!drag.active)return;
  if(!formationValid(drag)){cancelFormationDrag();return;}
  const hit=document.elementFromPoint(drag.lastX,drag.lastY);
  for(let node=hit;node&&node!==document.body;node=node.parentElement){
    if(node.scrollHeight<=node.clientHeight+1||!/(auto|scroll)/.test(window.getComputedStyle(node).overflowY))continue;
    const rect=node.getBoundingClientRect(),top=Math.max(0,rect.top),bottom=Math.min(window.innerHeight,rect.bottom);
    const delta=drag.lastY<top+40?-10:drag.lastY>bottom-40?10:0;
    if(delta){const before=node.scrollTop;node.scrollTop+=delta;if(node.scrollTop!==before)break;}
  }
  markFormationTarget(formationTarget(document.elementFromPoint(drag.lastX,drag.lastY),drag));
  drag.scrollFrame=window.requestAnimationFrame(()=>scrollFormationDrag(drag));
}
function dropFormation(drag,target) {
  if(!target || !formationValid(drag))return;
  const teams=drag.ctx.teams();
  let source=null;
  teams.forEach((team,i)=>{const j=team.indexOf(drag.id);if(j>=0)source=[i,j];});
  if(!SAVE.girls[drag.id]?.star)return;
  const destination = target.pos || source;
  if (!destination || (target.pos && source?.[0] === destination[0] && source[1] === destination[1])) return;
  const id = target.pos ? drag.id : '';
  if (drag.ctx.edit) return drag.ctx.edit(...destination, id);
  const next = editFormationSlots(teams, ...destination, id);
  if (next) void drag.ctx.commit(next);
}
function startFormation(node,event,kind) {
  if(!node || node.disabled || event.target.closest('select,input,.ts-x,.ts-gear,.quick-toggle'))return false;
  const ctx=formationContext(node);
  if(!ctx || !ctx.allowed() || battleRunning)return false;
  const id=formationID(node,ctx);
  if(!id || !SAVE.girls[id]?.star)return false;

  // A tap on an occupied slot must keep the selected reserve until click.
  if(kind!=='pointer')formationSelected=null;
  if(typeof hideItemTooltip==='function')hideItemTooltip();
  clearFormationPointer();
  formationDrag={ctx,node,id,kind,epoch:Store.sessionEpoch,owner:Store.authUserId,page:document.body.dataset.page,
    original:formationFingerprint(ctx),x:event.clientX,y:event.clientY,pointerId:event.pointerId,active:kind==='native'};
  if(kind==='native')node.classList.add('formation-dragging');
  return true;
}
document.addEventListener('dragstart',event=>{
  const node=event.target.closest(formationSourceSelector);
  if(!node)return;
  event.stopImmediatePropagation();
  // Pointer dragging handles physical mouse/touch gestures consistently. Keep
  // native DnD for accessibility clients that initiate it without pointerdown.
  if(formationDrag?.kind==='pointer'){event.preventDefault();return;}
  if(!startFormation(node,event,'native'))return event.preventDefault();
  if(event.dataTransfer){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',formationDrag.id);}
},true);
document.addEventListener('dragover',event=>{
  if(formationDrag?.kind!=='native' || !formationValid(formationDrag))return;
  event.stopImmediatePropagation();
  const target=formationTarget(event.target,formationDrag);markFormationTarget(target);
  if(target){event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect='move';}
},true);
document.addEventListener('drop',event=>{
  if(!formationDrag)return;
  event.preventDefault();event.stopImmediatePropagation();
  const drag=formationDrag,target=formationTarget(event.target,drag);cancelFormationDrag();dropFormation(drag,target);
},true);
document.addEventListener('dragend',cancelFormationDrag,true);
document.addEventListener('pointerdown',event=>{
  if(event.isPrimary===false||event.button!==0)return;
  const node=event.target.closest(formationSourceSelector);
  if(!startFormation(node,event,'pointer'))return;
  // Stop mouse text/image dragging without cancelling touch tap-to-select.
  if(event.pointerType==='mouse')event.preventDefault();
  event.stopImmediatePropagation();
},true);
document.addEventListener('pointermove',event=>{
  const drag=formationDrag;
  if(drag?.kind!=='pointer'||drag.pointerId!==event.pointerId)return;
  if(!formationValid(drag))return cancelFormationDrag();
  if(!drag.active){
    const dx=Math.abs(event.clientX-drag.x),dy=Math.abs(event.clientY-drag.y);
    if(Math.hypot(dx,dy)<8)return;
    if(event.pointerType==='touch'&&dy>dx){cancelFormationDrag();return;}
  }
  event.preventDefault();event.stopImmediatePropagation();
  drag.lastX=event.clientX;drag.lastY=event.clientY;
  if(!drag.active){
    formationSelected=null;
    drag.active=true;drag.node.classList.add('formation-dragging');
    try{drag.node.setPointerCapture?.(event.pointerId);}catch(_){}
    drag.ghost=drag.node.cloneNode(true);drag.ghost.classList.add('formation-ghost');drag.ghost.setAttribute('aria-hidden','true');
    drag.ghost.removeAttribute('id');drag.ghost.inert=true;
    drag.ghost.style.width=Math.min(130,drag.node.getBoundingClientRect().width||100)+'px';
    (drag.node.closest('dialog[open], #bounty-body')||document.body).append(drag.ghost);
    drag.scrollFrame=window.requestAnimationFrame(()=>scrollFormationDrag(drag));
  }
  drag.ghost.style.left=event.clientX+12+'px';drag.ghost.style.top=event.clientY+12+'px';
  markFormationTarget(formationTarget(document.elementFromPoint(event.clientX,event.clientY),drag));
},{capture:true,passive:false});
document.addEventListener('pointerup',event=>{
  const drag=formationDrag;if(drag?.kind!=='pointer'||drag.pointerId!==event.pointerId)return;
  const target=drag.active?formationTarget(document.elementFromPoint(event.clientX,event.clientY),drag):null;
  if(drag.active){event.preventDefault();event.stopImmediatePropagation();}
  clearFormationPointer();if(target)dropFormation(drag,target);
},true);
document.addEventListener('pointercancel',cancelFormationDrag,true);
document.addEventListener('lostpointercapture',event=>{
  // Touch initially captures the nested caption/image. Moving capture to the
  // card emits a loss on that child; only loss from our card ends the drag.
  const drag=formationDrag;
  if(drag?.pointerId===event.pointerId&&event.target===drag.node&&!drag.node.hasPointerCapture?.(event.pointerId))cancelFormationDrag();
},true);
document.addEventListener('keydown',event=>{if(event.key==='Escape')cancelFormationDrag();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelFormationDrag();});
window.addEventListener('blur',cancelFormationDrag);

let formationSelected = null;
document.addEventListener('click',event=>{
  if(performance.now()<formationClickUntil && (!event.target.closest('#bounty-body') || event.target.closest(formationSourceSelector))){
    event.preventDefault();event.stopImmediatePropagation();return;
  }
  const reserve=event.target.closest('[data-formation-reserve]');
  if(reserve){
    if(reserve.closest('#bounty-body'))return; // The arena handles both slot-first and reserve-first selection.
    if(startFormation(reserve,event,'selection')){formationSelected=formationDrag;formationDrag=null;toast('已选择伙伴，点击目标阵位上阵');}
    return;
  }
  if(formationSelected){
    const target=formationTarget(event.target,formationSelected),drag=formationSelected;formationSelected=null;
    if(target){event.preventDefault();event.stopImmediatePropagation();dropFormation(drag,target);return;}
  }
  const remove=event.target.closest('[data-formation-remove]');
  if(remove){
    const ctx=formationContext(remove),pos=remove.dataset.formationRemove.split(',').map(Number);
    if (ctx?.allowed()) {
      const teams = editFormationSlots(ctx.teams(), ...pos, '');
      if (teams) ctx.commit(teams);
    }
  }
},true);

// Select-based trial editors retain accessible selects; portraits add drag targets.
function refreshFormationSelects(root) {
  const groups=[...root.querySelectorAll('fieldset')],candidateIDs=new Set();
  groups.forEach((group,team)=>group.querySelectorAll('select').forEach((select,slot)=>{
    [...select.options].forEach(o=>{if(o.value&&!o.disabled)candidateIDs.add(o.value);});
    let card=select.parentElement.querySelector('[data-formation-slot]');
    if(!card){card=document.createElement('button');card.type='button';card.className='formation-select-card';card.dataset.formationSlot=`${team},${slot}`;select.before(card);
      const remove=document.createElement('button');remove.type='button';remove.className='formation-remove';remove.dataset.formationRemove=`${team},${slot}`;remove.textContent='下阵';remove.setAttribute('aria-label',`第${team+1}队第${slot+1}位下阵`);select.after(remove);}
    select.dataset.formationValue = select.value;
    const girl=GIRLS_BY_ID.get(select.value);
    const signature=`${select.value}:${select.disabled}`;
    if(card.dataset.signature!==signature){
      card.dataset.signature=signature;card.draggable=!!girl;card.disabled=select.disabled;
      card.innerHTML=girl?`<img src="${esc(girl.img)}" alt="" draggable="false"><span>${esc(girl.name)}</span>`:'<span>＋ 空位</span>';
      card.setAttribute('aria-label',`第${team+1}队${slot<3?'前排':'后排'}${slot+1}，${girl?.name||'空位'}，可拖动换位`);
      select.parentElement.querySelector('[data-formation-remove]').disabled=select.disabled||!girl;
    }
  }));
  const signature=[...candidateIDs].join(',');
  if(root.dataset.benchSignature!==signature){root.querySelector('[data-formation-bench]')?.remove();root.insertAdjacentHTML('beforeend',formationBench(root.dataset.formationSelects,[...candidateIDs]));root.dataset.benchSignature=signature;}
  root.querySelectorAll('[data-formation-reserve]').forEach(b=>{b.disabled=!!root.querySelector('select:disabled');});
}
function bindFormationDrag(root = document) {
  if (!root) return;
  if (root.matches?.('[data-formation-selects]')) refreshFormationSelects(root);
  root.querySelectorAll?.('[data-formation-selects]').forEach(refreshFormationSelects);
}
window.FormationDrag = { bind: bindFormationDrag, refreshSelects: refreshFormationSelects, cancel: cancelFormationDrag };
// Reconstruct the old slot before editing. A native select has already
// changed by the time its event fires. Run before growth's inline onchange.
document.addEventListener('change',event=>{
  const select = event.target;
  if (!select.matches?.('[data-formation-selects] select')) return;
  const card = select.parentElement.querySelector('[data-formation-slot]');
  if (!card || select.dataset.formationValue === undefined) return;
  const id = select.value;
  select.value = select.dataset.formationValue;
  const ctx = formationContext(select);
  if (!ctx?.allowed() || battleRunning) return;
  const teams = editFormationSlots(ctx.teams(), ...formationPosition(card,ctx), id);
  if (teams) ctx.commit(teams, true);
},true);
