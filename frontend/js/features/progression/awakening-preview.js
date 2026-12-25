let awakeningPreviewBusy=false,awakeningPreviewReceipt=null;
let secondaryBusyEpoch=null,secondaryBusyContext=null,trialDiagnosisRequest=0;
function awakeningViewContext(id){
  const host=document.querySelector('#page-cultivation.active .hero-workshop, #modal-mask:not(.hidden) .hero-workshop');
  const view=typeof currentWorkshop==='function'?currentWorkshop():null;
  if(host&&(!view||view.id!==id||host.dataset.cultivationCard!==id))return null;
  return {id,epoch:Store.sessionEpoch,account:Store.authUserId,page:document.body.dataset.page,host,view:host?view:null,growthHero:document.getElementById('growth-hero')?.value};
}
function validAwakeningView(context){
  if(!context||!Store.ready()||context.epoch!==Store.sessionEpoch||context.account!==Store.authUserId||context.page!==document.body.dataset.page)return false;
  const host=document.querySelector('#page-cultivation.active .hero-workshop, #modal-mask:not(.hidden) .hero-workshop');
  if(context.host)return host===context.host&&context.host.isConnected&&typeof currentWorkshop==='function'&&currentWorkshop()===context.view&&host.dataset.cultivationCard===context.id;
  return !host&&(context.page!=='page-growth'||context.growthHero===document.getElementById('growth-hero')?.value);
}
function showAwakeningResult(html,context){
  if(!validAwakeningView(context))return null;
  if(context.host&&typeof showGrowthConfirmation==='function'){
    showGrowthConfirmation(html,context.id);
    return context.host.querySelector('dialog[data-workshop-confirm]');
  }
  showModal(html);
  return null;
}
function awakeningPreviewPending(id){return awakeningPreviewBusy&&(!id||awakeningPreviewBusy.id===id)&&validAwakeningView(awakeningPreviewBusy);}
function growthSecondaryMarkup(id){
  if(window.HarborAccess?.feature("secondary")===false)return "";
  const own=SAVE.girls[id],costs=Store.profile?.progression?.secondary_costs;
  if(!own||!costs?.length)return '';
  if(Store.profile?.progression?.features?.secondary===false)return '<p>副修培养暂未开放，已有分支仍可在编队切换。</p>';
  if(own.awakening!==3)return '<p>主修三阶后可培养副修。</p>';
  const rank=own.secondary?.rank||0,other=growthBranches(id).filter(b=>b.id!==own.branch),busy=secondaryBusyEpoch===Store.sessionEpoch&&secondaryBusyContext?.id===id&&validAwakeningView(secondaryBusyContext);
  return `<section class="ws-paper"><h4>副修 · ${rank}/3 阶</h4><p>每场只使用一个分支，免费切换；每阶消耗 ${costs.join('／')} 契约印。副修阶数不用于升星。已开局战斗与已保存赛事配置保持原选择。</p><div class="growth-actions">${other.map(b=>`<button class="gbtn gbtn-sm" onclick="trainSecondary('${id}','${b.id}')" ${busy||rank>=3||SAVE.progression.marks<costs[rank]?'disabled':''}><span>${esc(b.name)} · ${rank>=3?'副修已满阶':`升至 ${rank+1} 阶 · ${costs[rank]} 印`}</span></button>`).join('')}${rank?`<button class="gbtn gbtn-sm" onclick="changeSecondaryBranch('${id}')" ${busy||SAVE.gold<GOLD_COSTS.branch?'disabled':''}><span>交换主副修路线 · ${formatCurrency(GOLD_COSTS.branch)}金币</span></button>`:''}</div>${rank?'<p>改选时交换主副修的路线，双方阶位各自保留。</p>':''}${growthSecondarySelector(id)}</section>`;
}
function growthSecondarySelector(id){
  if(window.HarborAccess?.feature("secondary")===false)return "";
  const own=SAVE.girls[id];if(!own?.secondary||!SAVE.squad.includes(id))return '';
  return `<button class="gbtn gbtn-sm" onclick="selectSecondary('${id}',${!own.use_secondary})" ${secondaryBusyEpoch===Store.sessionEpoch&&secondaryBusyContext?.id===id&&validAwakeningView(secondaryBusyContext)?'disabled':''}><span>本编队：${own.use_secondary?'副修':'主修'} · 切换为${own.use_secondary?'主修':'副修'}</span></button>`;
}
async function mutateSecondary(action,fields){
  if(!Store.ready()||secondaryBusyEpoch===Store.sessionEpoch)return;
  const context=awakeningViewContext(fields.girl_id);if(!context)return;
  const epoch=Store.sessionEpoch;secondaryBusyEpoch=epoch;secondaryBusyContext=context;
  try{const result=await Store.mutate(action,fields);if(!validAwakeningView(context)||!result)return;toast(result.drops?.join(' · ')||'副修已更新');}
  finally{
    if(secondaryBusyContext===context){secondaryBusyEpoch=null;secondaryBusyContext=null;}
    if(validAwakeningView(context)){
      if(context.host){if(typeof refreshCultivationViews==='function')refreshCultivationViews(context.id);else if(typeof paintWorkshop==='function')paintWorkshop();}
      else {if(context.page==='page-growth')renderGrowth();if(context.page==='page-squad')renderSquad();}
    }
  }
}
function trainSecondary(id,branch){const own=SAVE.girls[id];return mutateSecondary('secondary_train',{girl_id:id,choice:branch,count:own.secondary?.rank||0});}
function changeSecondaryBranch(id){const own=SAVE.girls[id];if(!own?.secondary||!window.confirm(`消耗${formatCurrency(GOLD_COSTS.branch)}金币交换主副修路线，双方阶位保持原样？`))return;return mutateSecondary('secondary_branch',{girl_id:id,choice:own.branch,count:own.secondary.rank});}
function selectSecondary(id,enabled){return mutateSecondary('secondary_select',{girl_id:id,count:SAVE.team_on,enabled});}
function awakeningGirlById(id) {
  if (!id) return undefined;
  if (typeof GIRLS_BY_ID !== 'undefined') return GIRLS_BY_ID.get(id);
  if (typeof GIRLS !== 'undefined' && Array.isArray(GIRLS)) {
    if (awakeningGirlById.src !== GIRLS) {
      awakeningGirlById.src = GIRLS;
      awakeningGirlById.map = new Map(GIRLS.map(girl => [girl.id, girl]));
    }
    return awakeningGirlById.map.get(id);
  }
  return undefined;
}
function trialDiagnosisMarkup(d) {
  const needs=d.needs.map(n=>`<li><img src="assets/ui/module-replica/${n.covered?'voyage/check':'handbook/flame'}.webp" alt=""><div><b>${n.covered?'已覆盖':'缺少'}${esc(n.name)}</b><small>${n.covered?'已有技能覆盖':'当前队伍缺少'} · ${esc(n.reason)}</small></div></li>`).join('');
  const tips=d.suggestions.map(s=>`<p>${esc(awakeningGirlById(s.girl_id)?.name||s.girl_id)} · ${esc(s.name)} ${s.rank}阶可补充${s.needs.map(esc).join('、')}</p>`).join('');
  return `<h3>专属试炼 · 队伍诊断</h3><section class="book-choice book-diagnosis"><ul>${needs}</ul><div>${tips||'当前队员没有额外可推荐的分支'}</div><p>☑ 本次诊断不消耗资源</p><small>按当前主队与主副修技能判断，装备和敌方抗性以实战为准。</small></section>`;
}
async function diagnosePersonalTrial(id,rank){
  if(!Store.ready())return;const context=awakeningViewContext(id),token=++trialDiagnosisRequest;
  if(!context||!context.host&&context.page!=='page-growth')return;
  const result=await Store.mutate('trial_diagnosis',{girl_id:id,count:rank});
  if(token===trialDiagnosisRequest&&result?.trial_diagnosis)showAwakeningResult(`${trialDiagnosisMarkup(result.trial_diagnosis)}<button type="button" class="gbtn" onclick="closeModal()">返回</button>`,context);
}
function growthPreviewMarkup(id){
  if(Store.profile?.progression?.features?.preview===false)return '<p>试剑台暂未开放。</p>';
  const passed=Math.min(3,SAVE.progression?.trial_wins?.[id]||0);
  if(!passed)return '<p class="mode-note">通过任一阶专属试炼后开放试剑台，可免费预演不同分支和阶位。</p>';
  const branches=growthBranches(id),busy=awakeningPreviewPending(id);
  return `<section class="ws-paper awakening-preview" data-awakening-preview="${esc(id)}"><h4>试剑台 · 免费预演</h4><p>只使用已通过的试炼。任选分支和觉醒阶位，保留角色当前等级与星级；预演不消耗体力或契约印，不产生奖励或活动进度。</p><label>预演分支<select data-preview-branch>${branches.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label><label>预演阶位<select data-preview-rank>${[1,2,3].map(n=>`<option value="${n}">${n} 阶</option>`).join('')}</select></label><label>练习关卡<select data-preview-trial>${Array.from({length:passed},(_,i)=>`<option value="${i+1}">${i+1} 阶已通过试炼</option>`).join('')}</select></label><button class="gbtn gbtn-sm" data-preview-start onclick="startAwakeningPreview('${id}')" ${busy?'disabled':''}><span>${busy?'正在生成预演…':'查看技能差异并预演'}</span></button></section>`;
}

function growthMarkReserveMarkup(){
  const config=Store.profile?.progression,marks=SAVE?.progression?.marks,costs=config?.rules?.awakening_costs;
  if(!Array.isArray(costs)||costs.length!==3||!costs.every(n=>Number.isSafeInteger(n)&&n>0)||!Number.isSafeInteger(marks))return '';
  const secondary=config.features?.secondary!==false?config.secondary_costs:null;
  if(secondary&&(!Array.isArray(secondary)||secondary.length!==3||!secondary.every(n=>Number.isSafeInteger(n)&&n>0)))return '';
  let reserve=0,characters=0;
  for(const girl of GIRLS){
    const own=SAVE.girls[girl.id];if(!own?.star||!growthBranches(girl.id).length)continue;
    characters++;
    reserve+=costs.slice(own.awakening||0).reduce((a,b)=>a+b,0);
    if(secondary&&growthBranches(girl.id).length>1)reserve+=secondary.slice(own.secondary?.rank||0).reduce((a,b)=>a+b,0);
  }
  if(!characters)return '';
  const surplus=Math.max(0,marks-reserve);
  return `<p data-contract-mark-reserve>现有${characters}名可觉醒角色的剩余主修${secondary?'及副修':''}满阶预算：${reserve}印。${surplus>0?`预留后富余${surplus}印，可用于外观或碎片兑换。`:reserve?'继续培养时可优先预留契约印。':'当前角色已无未完成的觉醒培养，可兑换外观。'}新角色和规则调整可能增加需求。</p>`;
}
function growthMarkShopMarkup(){
  const p=SAVE.progression,shop=p?.mark_shop,offers=Store.profile?.progression?.mark_offers;
  if(!shop||!offers?.length)return '';
  const closed=Store.profile?.progression?.features?.shop===false;
  const cost=offers.find(o=>o.id==='shard')?.cost, max=Math.min(10-shop.shards,Math.floor(p.marks/cost));
  const quantity=!closed&&max>1?`<label>兑换数量 <select id="contract-shop-count">${Array.from({length:max},(_,i)=>`<option value="${i+1}">${i+1} 枚 · 合计 ${cost*(i+1)} 印</option>`).join('')}</select></label>`:'';
  return `<article class="mode-card"><h3>契约印兑换</h3><p>当前 ${p.marks} 印；本周碎片兑换 ${shop.shards}/10（所有角色共用）。碎片仅限已拥有且允许成长来源的角色。</p>${growthMarkReserveMarkup()}${closed?'<p>新的兑换暂未开放，已有外观可继续使用。</p>':''}<label>本卡碎片<select id="contract-shop-girl">${GIRLS.filter(g=>SAVE.girls[g.id]?.star>0&&(typeof cardSources==='function'?cardSources(g):(g.sources||[])).includes('growth')).map(g=>`<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select></label>${quantity}<div class="growth-actions">${offers.map(o=>`<button class="gbtn gbtn-sm" onclick="buyContractOffer('${o.id}')" ${closed||p.marks<o.cost||shop.owned[o.id]||o.id==='shard'&&shop.shards>=10?'disabled':''}><span>${esc(o.name)} · ${shop.owned[o.id]?'已拥有':o.cost+'印'+(o.id==='shard'?'/枚':'')}</span></button>${shop.owned[o.id]?`<button class="gbtn gbtn-sm" onclick="setContractStyle('${o.id}',${!shop.active[o.id]})"><span>${shop.active[o.id]?'关闭':'启用'}${esc(o.name)}</span></button>`:''}`).join('')}</div><p>外观不影响战斗数值；碎片兑换不会解锁未拥有角色。</p></article>`;
}
function buyContractOffer(id){
  const fields={choice:id};
  if(id==='shard'){
    fields.girl_id=document.getElementById('contract-shop-girl')?.value;
    if(!fields.girl_id)return;
    const count=Number(document.getElementById('contract-shop-count')?.value||1);
    if(count>1)fields.count=count;
  }
  return growthMutate('contract_shop',fields);
}
function setContractStyle(id,enabled){return growthMutate('contract_style',{choice:id,enabled});}
function applyContractAppearance(){
  const active=SAVE?.progression?.mark_shop?.active||{};
  document.body.classList.toggle('contract-star-frame',!!active.frame);
  document.body.classList.toggle('dual-friend-frame',!!SAVE?.friends?.frame_active);
  document.body.classList.toggle('contract-star-effect',!!active.effect);
  document.querySelectorAll('[data-contract-title]').forEach(e=>e.remove());
  if(active.title){const target=document.getElementById('squad-slots');if(target){const label=document.createElement('p');label.dataset.contractTitle='';label.textContent='守约之星';target.before(label);}}
}
function awakeningPreviewComparison(preview){
  if(!preview)return '';
  const labels={target:'目标',hits:'命中次数',mult:'伤害倍率',ignoreDefPct:'穿防百分比',ignoreSpDef:'特殊穿防',healMult:'治疗倍率',shieldMult:'护盾倍率',rageGain:'回怒',rageDrain:'减怒',stunChance:'控制概率',cleanse:'净化数量',shieldReflect:'反射比例',lowHPBonus:'低血增伤',lowHPShield:'低血护盾',dotPct:'持续伤害比例',dotCap:'持续伤害上限倍率',teamAtkUp:'全队攻击加成',defBreak:'削防',taunt:'嘲讽',extraTurn:'额外行动'};
  const targets={enemy:'单体敌人',allEnemies:'全体敌人',team:'全队',ally:'单体队友'};
  const value=(key,v)=>v===true?'是':v===false?'否':key==='target'?(targets[v]||String(v)):Number.isFinite(v)?String(Math.round(v*10000)/10000):String(v??0);
  const before=preview.previous_rank===0 ? {} : preview.before;
  const girl=awakeningGirlById(preview.girl_id), base=girl?.skills && growthRageDefinition(girl);
  const rows=Object.entries(labels).filter(([key])=>(before[key]??0)!==(preview.after[key]??0));
  const skill = (name,config,icon) => `<div><b>${name}</b><img src="assets/ui/module-replica/handbook/${icon}.webp" alt="">${rows.map(([key,label])=>`<p>${label} <strong>${key==='mult'?'×':''}${esc(value(key,config[key]))}</strong></p>`).join('')||'<p>当前分支与预演效果相同</p>'}</div>`;
  return `<h3>技能觉醒 · ${preview.rank}阶预演</h3><section class="book-choice book-preview"><div class="book-pair">${skill('当前',before,'starlight')}${skill('觉醒后',preview.after,'sunrise')}</div><p>追加觉醒效果 · ${esc(preview.after.name)}</p>${base?`<details><summary>原怒气技 · ${esc(base.name)}</summary>${esc(base.desc||'')}</details>`:''}</section>`;
}
async function startAwakeningPreview(id){
  if(awakeningPreviewPending(id)||!Store.ready())return;
  const context=awakeningViewContext(id);if(!context||!context.host&&context.page!=='page-growth')return;
  const panel=(context.host||document).querySelector(`[data-awakening-preview="${id}"]`);if(!panel)return;
  const fields={girl_id:id,choice:panel.querySelector('[data-preview-branch]').value,count:Number(panel.querySelector('[data-preview-rank]').value),item_id:panel.querySelector('[data-preview-trial]').value};
  awakeningPreviewBusy=context;awakeningPreviewReceipt=null;panel.querySelector('[data-preview-start]').disabled=true;
  try{
    const result=await Store.mutate('awakening_preview',fields);
    if(!validAwakeningView(context)||!result?.activity_battle)return;
    const dialog=showAwakeningResult(`${awakeningPreviewComparison(result.activity_battle.preview)}<p>免费预演已生成，无奖励或活动进度。</p><button type="button" class="gbtn" onclick="closeModal()">返回</button><button type="button" class="gbtn" onclick="playAwakeningPreview()">播放战斗预演</button>`,context);
    awakeningPreviewReceipt={receipt:result.activity_battle,context,dialog};
  }
  finally{if(awakeningPreviewBusy===context)awakeningPreviewBusy=false;if(validAwakeningView(context)&&panel.isConnected)panel.querySelector('[data-preview-start]').disabled=false;}
}
function playAwakeningPreview(){
  const entry=awakeningPreviewReceipt;
  if(!entry||!validAwakeningView(entry.context)||entry.context.host&&(!entry.dialog?.isConnected||!entry.dialog.open))return;
  awakeningPreviewReceipt=null;
  closeModal(true);showActivityBattle(entry.receipt);
}
