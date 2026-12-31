/* The server owns locks, combat, weekly ceilings and replay receipts. */
const dualNames={barrier:'结界',regrowth:'再生',reflection:'反射',silence:'沉默',venom:'毒雾',fury:'狂怒'};
let dualUI={epoch:null},dualViewSerial=0;
function dualStateKey(d=SAVE?.progression?.dual_wings){return d?`${d.week}:${d.revision}`:'';}
function dualContext(){
  const d=SAVE?.progression?.dual_wings;
  const key=dualStateKey(d);
  if(dualUI.epoch!==Store.sessionEpoch)dualUI={epoch:Store.sessionEpoch,key:null,busy:false,visit:0,owner:''};
  if(dualUI.key!==key){
    Object.assign(dualUI,{key,tier:d?.tier||'bronze',mechanic:d?.mechanic||d?.candidates?.[0]||'',double:false,replacement:null,
      teams:[SAVE?.progression?.trial_squad||[],SAVE?.progression?.reserve_squad||[]].map(team=>Array.from({length:6},(_,i)=>team[i]||''))});
  }
  return d;
}
function dualViewCurrent(owner=dualUI.owner){
  return Store.ready()&&dualUI.epoch===Store.sessionEpoch&&dualUI.key===dualStateKey()&&document.body.dataset.page==='page-growth'&&!!owner&&owner===dualUI.owner&&document.getElementById('growth-dual')?.dataset.dualOwner===owner;
}
function rememberDualDraft(){
  if(!dualViewCurrent())return;
  if(document.getElementById('dual-team-0')){
    dualUI.teams=[0,1].map(team=>Array.from({length:6},(_,slot)=>document.getElementById(`dual-team-${team*6+slot}`)?.value||''));
    dualUI.mechanic=document.getElementById('dual-mechanic')?.value||dualUI.mechanic;
    const double=document.getElementById('dual-double');if(double&&!double.disabled)dualUI.double=double.checked;
  }
  if(document.getElementById('dual-new'))dualUI.replacement={old:document.getElementById('dual-old').value,next:document.getElementById('dual-new').value};
}
function stopDualWingsView(){rememberDualDraft();dualUI.visit=(dualUI.visit||0)+1;dualUI.owner='';}
function paintDualWings(){
  const node=document.getElementById('growth-dual');
  if(!node)return;
  node.outerHTML=growthDualWingsMarkup();
  window.FormationDrag?.bind(document.getElementById('growth-dual'));
}
function dualLocked(d){return d?.teams?.length===2&&d.phase<2;}
function dualReady(d){return (d?.ready_at||0)<=Store.serverNow();}
function dualQualified(id,rules){return !!id&&(SAVE.girls[id]?.level||0)>=rules.level&&(SAVE.girls[id]?.star||0)>=rules.stars;}
function dualGirlById(id){
  if(!id)return undefined;
  if(typeof GIRLS_BY_ID!=='undefined')return GIRLS_BY_ID.get(id);
  if(typeof GIRLS!=='undefined'&&Array.isArray(GIRLS)){
    if(dualGirlById.src!==GIRLS){dualGirlById.src=GIRLS;dualGirlById.map=new Map(GIRLS.map(girl=>[girl.id,girl]));}
    return dualGirlById.map.get(id);
  }
  return undefined;
}
function growthDualWingsMarkup(){
  rememberDualDraft();
  const d=dualContext(),tiers=Store.profile?.progression?.dual_tiers||[];
  if(!d||!tiers.length)return '';
  const owner=dualUI.owner=`dual-${Store.sessionEpoch}-${++dualViewSerial}`;
  const locked=d.teams?.length===2&&d.phase<2,ready=(d.ready_at||0)<=Store.serverNow(),enabled=Store.profile?.progression?.features?.dual!==false;
  const names=ids=>ids.map(id=>esc(dualGirlById(id)?.name||id)).join('、');
  const tier=tiers.find(t=>t.id===dualUI.tier)||tiers[0];
  const remaining=Math.max(0,Math.ceil(((d.ready_at||0)-Store.serverNow())/1000));
  const choices=d.candidates.map(m=>`<option value="${m}" ${m===dualUI.mechanic?'selected':''}>${dualNames[m]}</option>`).join('');
  let content='';
  if(locked){
    content=`<div class="growth-locked"><b>${esc(d.rules.name)}档 · ${dualNames[d.mechanic]}${d.double?'＋双词缀':''} · 已完成${d.phase}/2战</b>${d.teams.map((t,i)=>`<p>第${i+1}队：${names(t.squad)}</p>`).join('')}</div><p>情报 ${d.intel}/3（${esc((d.intel_goals||[]).join('、')||'尚无')}） · 遗志 ${d.will}/3 · 本次合计 ${d.rounds} 回合</p>`;
    if(d.phase===1&&!d.swap_used){
      const used=d.teams.flatMap(t=>t.squad);
      const options=GIRLS.filter(g=>!used.includes(g.id)&&SAVE.girls[g.id]?.level>=d.rules.level&&SAVE.girls[g.id]?.star>=d.rules.stars).map(g=>`<option value="${g.id}" ${dualUI.replacement?.next===g.id?'selected':''}>${esc(g.name)}</option>`).join('');
      content+=`<div class="growth-actions"><label>换下<select id="dual-old" ${dualUI.busy?'disabled':''}>${d.teams[1].squad.map(id=>`<option value="${id}" ${dualUI.replacement?.old===id?'selected':''}>${names([id])}</option>`).join('')}</select></label><label>换入<select id="dual-new" ${dualUI.busy?'disabled':''}><option value="">${options?'选择新成员':'暂无符合条件的角色'}</option>${options}</select></label><button class="gbtn gbtn-sm" data-dual-replace onclick="replaceDualWing('${owner}')" ${!ready||!options||dualUI.busy?'disabled':''}><span>替换一人</span></button></div><p class="mode-note">仅可换一次，保留原站位；新成员使用替换时的培养与装备。</p>`;
    }
    content+=`<div class="growth-actions"><button class="gbtn gbtn-sm gbtn-primary" data-dual-fight onclick="fightDualWing('${owner}')" ${!ready||SAVE.stamina<d.rules.stamina||dualUI.busy?'disabled':''}><span>挑战第${d.phase+1}战 · ${d.rules.stamina}体力</span></button>${!ready?`<span role="status">本场等待结束：约${remaining}秒后刷新</span>`:''}<button class="gbtn gbtn-sm" onclick="refreshGrowth()"><span>刷新进度</span></button></div>`;
  }else{
    const selected=dualUI.teams;
    const candidateName=g=>esc(g.name)+(dualQualified(g.id,tier)?'':'（未达本档门槛）');
    content=`${d.phase===2?`<p>本次 ${esc(d.grade)} 评级 · ${d.score}分 · ${d.rounds}回合，可重新选档挑战。</p>`:''}<div class="growth-actions"><label>档位<select id="dual-tier" ${dualUI.busy?'disabled':''} onchange="selectDualTier(this.value,'${owner}')">${tiers.map(t=>`<option value="${t.id}" ${t.id===tier.id?'selected':''}>${esc(t.name)} · 每队${t.members}–6人 · Lv${t.level}/${t.stars}星</option>`).join('')}</select></label><label>第一战机制<select id="dual-mechanic" ${dualUI.busy?'disabled':''}>${choices}</select></label><label><input id="dual-double" type="checkbox" ${tier.id!=='gold'||dualUI.busy?'disabled':''} ${tier.id==='gold'&&dualUI.double?'checked':''}>金档双词缀</label></div>
      <p>每战 ${tier.stamina} 体力；完赛基础 ${tier.gold} 金币、${tier.dust} 灵印粉尘。第一战 ${tier.fast} 回合内胜利获得速攻情报。</p><p class="mode-note">请从第1位连续安排队员，末尾可留空；队员之间的空位不会自动压缩。切换档位保留草稿，未达门槛的成员需调整后才能锁队。</p>
      <div class="growth-team-editor" data-formation-selects="dual">${[0,1].map(team=>`<fieldset><legend>第${team+1}队 · 不得重复</legend><button class="home-squad-btn" type="button" onclick="applyHomeSplitTeam('dual',${team})">应用主页编队</button>${Array.from({length:6},(_,slot)=>`<label>${slot<3?'前排':'后排'}${slot+1}<select id="dual-team-${team*6+slot}" ${dualUI.busy?'disabled':''}><option value="">空位</option>${GIRLS.filter(g=>dualQualified(g.id,tier)||selected[team][slot]===g.id).map(g=>`<option value="${g.id}" ${selected[team][slot]===g.id?'selected':''}>${candidateName(g)}</option>`).join('')}</select></label>`).join('')}</fieldset>`).join('')}</div>
      <button class="gbtn gbtn-sm gbtn-primary" data-dual-prepare onclick="prepareDualWings('${owner}')" ${!enabled||!SAVE.cleared?.s6||!ready||dualUI.busy?'disabled':''}><span>锁定两队</span></button>${!enabled?'<p>双翼暂未开放新挑战。</p>':''}`;
  }
  return `<article class="mode-card growth-dual" id="growth-dual" data-dual-owner="${owner}"><h3>双翼试炼</h3>${Store.profile.friends_enabled?'<button class="gbtn gbtn-sm" onclick="openGameFriends()"><span>好友与助战</span></button><button class="gbtn gbtn-sm" onclick="openDualFriends()"><span>双翼好友榜</span></button>':''}<p class="mode-note">通关主线第六关解锁。每周按最高奖励补差；失败返还一半体力，每周最多14。两队完整配置锁定至本次完赛，第一战后第二队可换一人。</p><p>本周已入账：${d.gold_paid*GAME_GOLD_UNIT}金币 / ${d.dust_paid}灵印粉尘 · 已返还体力 ${d.refunded}/14</p>${content}${d.last_request?`<button class="gbtn gbtn-sm" onclick="replayActivityBattle('${esc(d.last_request)}')"><span>最近一战回放</span></button>`:''}<details><summary>情报、遗志与评级规则</summary><p>速攻、无人阵亡、破机制各得1情报：依次增加第二队开场20怒气、降低首领10%防御、机制强度减半。阵亡前释放过怒气技能的成员各留1层遗志，每层攻击+4%，最多3层。</p><p>两战全胜50分，每场无人阵亡+10，每点情报+4，总回合不超过两倍速攻基准+20（再多2回合+10），最高100；S≥85、A≥70。银档S/A额外3/1尘，金档5/2尘；双词缀金币+10%、灵印粉尘+3。</p><p>破机制：结界在第一波破盾；再生在第3回合前击杀核心；沉默在第一波击杀源头；反射伤害不超过队伍总生命15%；毒层峰值不超过3；狂怒触发前消灭全部敌人。</p></details></article>`;
}
function selectDualTier(id,owner=dualUI.owner){
  if(!dualViewCurrent(owner)||dualUI.busy||dualLocked(SAVE.progression.dual_wings)||!(Store.profile?.progression?.dual_tiers||[]).some(t=>t.id===id))return;
  rememberDualDraft();dualUI.tier=id;paintDualWings();
}
async function mutateDualWings(action,fields,owner=dualUI.owner){
  if(!dualViewCurrent(owner)||dualUI.busy)return;
  const d=SAVE.progression.dual_wings,context=dualUI,visit=context.visit;
  rememberDualDraft();context.busy=true;paintDualWings();
  let result;
  try{
    result=await Store.mutate(action,{...fields,count:d.revision});
  }catch(e){if(context===dualUI&&context.epoch===Store.sessionEpoch&&visit===context.visit&&document.body.dataset.page==='page-growth')toast(e.message||'操作失败，请重试');}
  finally{
    context.busy=false;
    // A same-account redraw must not release the busy guard early. Once the
    // request ends, update the currently visible panel even after a revisit.
    if(context===dualUI&&context.epoch===Store.sessionEpoch&&Store.ready()&&document.body.dataset.page==='page-growth'&&document.getElementById('growth-dual')?.dataset.dualOwner===context.owner)paintDualWings();
  }
  if(!result||context!==dualUI||context.epoch!==Store.sessionEpoch||visit!==context.visit||!Store.ready()||document.body.dataset.page!=='page-growth')return;
  if(result.activity_battle)return showActivityBattle(result.activity_battle,result.save?.progression?.dual_wings?.last_request);
  toast(result.drops?.join(' · ')||'双翼进度已更新');
}
async function prepareDualWings(owner=dualUI.owner){
  if(!dualViewCurrent(owner)||dualUI.busy)return;
  const d=SAVE.progression.dual_wings;
  if(dualLocked(d)||!dualReady(d)||Store.profile?.progression?.features?.dual===false||!SAVE.cleared?.s6)return;
  const tierID=document.getElementById('dual-tier')?.value;
  const tier=Store.profile?.progression?.dual_tiers?.find(t=>t.id===tierID);if(!tier)return;
  rememberDualDraft();
  const slots=dualUI.teams,teams=slots.map(team=>team.filter(Boolean)),ids=teams.flat();
  if(slots.some(team=>team.some((id,i)=>id&&team.slice(0,i).includes(''))))return toast('队员之间不能留空位，请从第1位连续安排，末尾可留空。');
  if(teams.some(t=>t.length<tier.members||t.length>6)||new Set(ids).size!==ids.length)return toast(`每队需${tier.members}–6人，两队不得重复`);
  if(ids.some(id=>!dualQualified(id,tier)))return toast('所选成员未满足本档等级或星级要求，请调整阵容。');
  const mechanic=document.getElementById('dual-mechanic')?.value;if(!d.candidates.includes(mechanic))return;
  if(!window.confirm('确认锁定两队全部培养、装备与站位？第一战后仅能替换第二队一人。'))return;
  return mutateDualWings('dual_prepare',{choice:`${tierID}:${mechanic}:${tierID==='gold'&&document.getElementById('dual-double').checked?'double':'single'}`,item_id:`${d.week}:${teams[0].length}`,squad:ids},owner);
}
function replaceDualWing(owner=dualUI.owner){
  if(!dualViewCurrent(owner)||dualUI.busy)return;
  const d=SAVE.progression.dual_wings;if(!dualLocked(d)||d.phase!==1||d.swap_used||!dualReady(d))return;
  const old=document.getElementById('dual-old')?.value,next=document.getElementById('dual-new')?.value;
  if(!old||!next)return toast('先选择换入成员');
  if(!d.teams[1].squad.includes(old)||d.teams.some(t=>t.squad.includes(next))||!dualQualified(next,d.rules))return toast('换入成员必须满足本档条件，且不能与两队重复。');
  return mutateDualWings('dual_replace',{girl_id:next,item_id:`${d.week}:${old}`},owner);
}
function fightDualWing(owner=dualUI.owner){
  if(!dualViewCurrent(owner)||dualUI.busy)return;
  const d=SAVE.progression.dual_wings;
  if(!dualLocked(d)||!dualReady(d)||SAVE.stamina<d.rules.stamina)return;
  return mutateDualWings('dual_fight',{item_id:d.week},owner);
}
