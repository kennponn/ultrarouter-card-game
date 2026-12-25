// Standalone legacy fixtures may omit the harbor shell; the shipped UI always uses it.
function dispatchView() { return typeof currentHarborDuty === "function" ? currentHarborDuty() : currentWorkshop(); }
function paintDispatch(focus) { if (typeof paintHarborDuty === "function") paintHarborDuty(focus); else paintWorkshop(focus); }

const DISPATCH_ROOMS = {
  relic:["封存柜","◇","RELIQUARY"], clock:["雾钟校时","◷","CHRONOMETER"], contract:["密约","✎","COMMISSIONS"],
  route:["雾路运灯","⌁","WAYFINDER"], mosaic:["星图拼版","✣","STAR ATLAS"], mirror:["镜厅试阵","◈","MIRROR HALL"], cipher:["暗语译台","⌘","CIPHER DESK"]
};
const DISPATCH_GLYPHS = {ash:"✧",moon:"☾",tide:"≋",spring:"♧",fog:"≋",cache:"▣",beacon:"✦",vault:"◇"};
const DESK_ICONS = {relic:'coffer',clock:'bell',contract:'ember',route:'lantern',mosaic:'echo',mirror:'lens',cipher:'letter'};
function deskIcon(name) { return `<img class="desk-icon" src="assets/ui/module-replica/harbor/${esc(name)}.webp" alt="">`; }
let dispatchPending = null;

function dispatchRoom(view) { return Object.hasOwn(DISPATCH_ROOMS,view.dispatchRoom) ? view.dispatchRoom : "relic"; }
function dispatchGirlById(id) {
  if (!id) return undefined;
  if (typeof GIRLS_BY_ID !== "undefined") return GIRLS_BY_ID.get(id);
  if (typeof GIRLS !== "undefined" && Array.isArray(GIRLS)) {
    if (dispatchGirlById.src !== GIRLS) {
      dispatchGirlById.src = GIRLS;
      dispatchGirlById.map = new Map(GIRLS.map(girl => [girl.id, girl]));
    }
    return dispatchGirlById.map.get(id);
  }
  return undefined;
}
function setDispatchRoom(id) {
  const view = dispatchView();
  if (view?.tab !== "dispatch" || !Object.hasOwn(DISPATCH_ROOMS,id)) return;
  view.dispatchRoom = id; paintDispatch(`[data-dispatch-tab="${id}"]`);
}
function dispatchSigningDay(){return SAVE.dispatch?.signing_day||SAVE.daily?.date;}
function dispatchToday() { const day=SAVE.daily?.dispatch;if(day&&dispatchSigningDay()!==SAVE.daily?.date)return {...day,contract:SAVE.dispatch?.previous_contract};return day; }
function dispatchPay(reward) {
  if (typeof itemRewards === "function") return itemRewards(reward) || "无"; return Object.entries(reward || {}).map(([id,count]) => `${esc(Store.profile.items?.items?.[id]?.name || id)} ×${count}`).join(" · ") || "无"; }
function dispatchEvidenceBag() {
  return `<div class="ws-bag-head"><h4>调查证物匣</h4><p>结案记录与可消耗数量分别保存；用于仪式、镇定和封存。</p></div><div class="at-shelf">${Object.keys(Store.profile.cases.evidence).map(id => `<article data-bag-evidence="${esc(id)}"><div class="at-object-title">${atelierIcon(id)}<div><small>调查证物</small><h4>${esc(Store.profile.cases.evidence[id])}</h4><strong>持有 ${SAVE.casebook?.evidence?.[id] || 0}</strong></div></div>${atelierItemDetails(id)}</article>`).join("")}</div>`;
}
function dispatchNote(line) { return `<p class="dp-note">${line}</p>`; }
function dispatchButton(action,label,ready,key="") {
  const feature=({contract_sign:'contracts',contract_resign:'contracts',contract_exclusive_sign:'orders',contract_order_reroll:'orders'})[action];
  if(feature&&Store.profile?.progression?.features?.[feature]===false){ready=false;label='暂未开放 · '+label;}
  return `<button type="button" class="ws-command" data-desk-action="${action}" data-desk-key="${esc(key)}" onclick="dispatchAction(this.dataset.deskAction,this.dataset.deskKey)" ${ready && dispatchPending?.epoch !== Store.sessionEpoch ? "" : "disabled"}>${label}</button>`;
}
function dispatchPicks(view,field,values,selected,name) {
  return `<label>${name}<select data-desk-input="${field}" onchange="dispatchPick(this.dataset.deskInput,this.value)">${values.map(([id,label]) => `<option value="${esc(id)}" ${id === selected ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></label>`;
}
function dispatchPick(field,value) {
  const view = dispatchView(), rules = Store.profile?.dispatch, day = dispatchToday();
  if (view?.tab !== "dispatch" || !day) return;
  if (field === "relic" && rules.relics.some(item => item.id === value)) view.deskRelic = value;
  else if (field === "tactic" && ["ward","spark","rush"].includes(value)) view.deskTactic = value;
  else if (["first","second"].includes(field) && day.mirror.roster.includes(value)) {
    const old = dispatchPair(view,day.mirror), side = field === "first" ? 0 : 1;
    if (old[1-side] === value) old[1-side] = old[side]; old[side] = value; view.deskPair = old;
  } else return;
  paintDispatch(`[data-desk-input="${field}"]`);
}
function dispatchRelicPage(view,rules) {
  const item = rules.relics.find(entry => entry.id === view.deskRelic) || rules.relics[0], book = SAVE.dispatch, cases = Store.profile.cases;
  const owned = !!book.relics?.[item.id], active = book.active === item.id, unlocked = (SAVE.casebook?.endings?.[item.case]?.[item.ending] || 0) > 0;
  const stock = SAVE.casebook?.evidence || {}, grade = Store.profile.items?.qualities?.[item.quality];
  return `<div class="dp-shelf">${rules.relics.map((entry,index) => `<button type="button" aria-pressed="${entry === item}" data-desk-relic="${entry.id}" onclick="dispatchPick('relic',this.dataset.deskRelic)">${deskIcon(entry.id)}<b>${esc(entry.name)}</b><small>${book.active === entry.id ? "领队携行" : book.relics?.[entry.id] ? "已封存" : "未封存"}</small></button>`).join("")}</div>
  <div class="dp-stamp">${esc(grade?.name || item.quality)} · ${esc(item.name)}</div><div class="dp-trade"><p><b>收益</b>${esc(item.gain)}</p><p><b>代价</b>${esc(item.loss)}</p></div>
  ${dispatchNote(`制作资格：${esc(cases?.files?.[item.case]?.name || item.case)} / ${esc(cases?.endings?.[item.ending] || item.ending)} · ${unlocked ? "已有该结局" : "尚未记录"}。`)}
  <div class="dp-counters">${Object.entries(item.cost).map(([key,amount]) => `<span class="dp-evidence">${atelierIcon(key)} ${esc(cases?.evidence?.[key] || key)} <b>${stock[key] || 0} / ${amount}</b></span>`).join("")}</div>
  <div class="ws-actions">${dispatchButton("relic_bind",owned ? "已永久收录" : "交付证物 · 封存",!owned && unlocked && Object.entries(item.cost).every(([key,qty]) => (stock[key] || 0) >= qty),item.id)}${dispatchButton("relic_wear",active ? "携行中" : "交给编队第一位",owned && !active,item.id)}${dispatchButton("relic_store","归柜",!!book.active)}</div>${dispatchNote("账号只带一件。换件免费；开场、普攻与怒技效果只作用于本场领队，不改已保存的对战阵容。")}`;
}
function dispatchClockPage(view,rules,clock) {
  const labels = rules.symbols, draft = view.clockDraft || [], tries = clock.guesses || [], open = !clock.solved && tries.length < rules.clock_tries;
  const hint = ({a,op,b}) => ({before:`${labels[a]}在${labels[b]}之前。`,next:`${labels[a]}紧贴在${labels[b]}之后。`,apart:`${labels[a]}与${labels[b]}之间隔一枚。`,notfirst:`${labels[a]}不在首位。`,notlast:`${labels[a]}不在末位。`})[op];
  return `<div class="dp-puzzle"><ol class="dp-clues">${clock.hints.map(line => `<li>${esc(hint(line))}</li>`).join("")}</ol><div class="dp-dial" aria-label="从首至末的三个位置">${[0,1,2].map(index => `<span><b>${draft[index] ? deskIcon(draft[index]==="tide" ? "whirl" : draft[index]) : "·"}</b><small>${draft[index] ? esc(labels[draft[index]]) : `第 ${index+1} 位`}</small></span>`).join("")}</div></div>
  <div class="dp-choices">${Object.entries(labels).map(([id,name]) => `<button type="button" data-clock-mark="${id}" onclick="dispatchClockPick(this.dataset.clockMark)" ${open && !draft.includes(id) ? "" : "disabled"}>${deskIcon(id==="tide" ? "whirl" : id)} ${esc(name)}</button>`).join("")}<button type="button" onclick="dispatchClockPick('undo')" ${open && draft.length ? "" : "disabled"}>撤一枚</button></div>
  ${dispatchNote(`每日只有一个正确的排列。已试 ${tries.length}/${rules.clock_tries} 次；相同排列不能重投。`)}${tries.length ? dispatchNote(`已试：${tries.map(order => order.split("-").map(key => esc(labels[key])).join("→")).join("；")}`) : ""}${dispatchButton("clock_align",clock.solved ? "已校时 · 奖励入库" : !open ? "今日齿轮已锁" : "锁定这个次序",open && draft.length === 3 && !tries.includes(draft.join("-")))}${dispatchNote(`成功：${dispatchPay(rules.clock_reward)}`)}`;
}
function dispatchClockPick(id) {
  const view = dispatchView(), rules = Store.profile?.dispatch, clock = dispatchToday()?.clock;
  if (view?.tab !== "dispatch" || dispatchRoom(view) !== "clock" || !clock || clock.solved || clock.guesses.length >= rules.clock_tries) return;
  const draft = view.clockDraft ||= []; if (id === "undo") draft.pop(); else if (Object.hasOwn(rules.symbols,id) && !draft.includes(id)) draft.push(id); else return;
  paintDispatch();
}
function dispatchBorrow(contract=dispatchToday()?.contract) {
  const pending=SAVE.friends?.borrow,lease=SAVE.friends?.lease;
  if(contract&&(contract.claimed||contract.progress>=(contract.rule?.target??Infinity)))return null;
  if(pending?.day===SAVE.daily?.date&&(!contract||pending.girl_id===contract.leader))return pending;
  if(lease&&contract&&lease.contract_day===dispatchSigningDay()&&lease.revision===contract.revision&&lease.girl_id===contract.leader)return lease;
  return null;
}
function dispatchSquad() { const squad=SAVE.mode_squads?.voyage || SAVE.squad || [],borrow=dispatchBorrow();return borrow&&squad.length?[borrow.girl_id,...squad.slice(1)]:squad; }
function dispatchLeader(view){return SAVE.friends?.borrow?.girl_id||view.id;}
function dispatchLineupStatus(clauseID,leaderID,squad = dispatchSquad(),contract = dispatchToday()?.contract) {
  if (!squad?.length || squad[0] !== leaderID) return {code:"LEADER_NOT_FIRST",text:"请将签约角色放在航线编队第一位。"};
  const limit = contract?.id === clauseID && contract?.leader === leaderID && contract.affinity ? 3 : 2;
  if (clauseID === "courier" && squad.length > limit) return {code:"OVER_SIZE",text:`静默护送最多${limit}人，请移出多余的队员。`};
  if (clauseID === "choir" && new Set(squad.map(id => dispatchGirlById(id)?.elem).filter(Boolean)).size < 3) return {code:"ELEMENT_LT_3",text:"三色巡灯需要至少三种不同元素。"};
  return {code:"ready",text:"当前编队符合出战条件；是否计数以本次服务器战报为准。"};
}

function dispatchContractLimits() {
  const config = Store.profile?.dispatch?.contracts_v2, score = SAVE.dispatch?.credit || 0;
  const level = config ? config.credit_thresholds.filter(n=>score>=n).length : 1;
  return {level,score,slots:level>=3 ? 2 : 1,ap:level>=6 ? 4 : 3};
}
function dispatchTermOptions(base) { return (Store.profile?.dispatch?.contracts_v2?.terms || []).filter(t=>t.clauses.includes(base)); }
function dispatchTermDraft(view,base) { return (view.contractTerms?.[base] || []).filter(id=>dispatchTermOptions(base).some(t=>t.id===id)); }
function dispatchTermsAllowed(base, ids) {
  const options=dispatchTermOptions(base), limits=dispatchContractLimits();
  return new Set(ids).size===ids.length && ids.every(id=>options.some(t=>t.id===id)) && ids.length<=limits.slots && options.filter(t=>ids.includes(t.id)).reduce((n,t)=>n+t.ap,0)<=limits.ap && !(ids.includes('a7')&&ids.includes('a8')) && !(ids.includes('a2')&&ids.includes('a4'));
}
function dispatchToggleTerm(base,id) {
  const view=dispatchView();
  if (view?.tab!=='dispatch' || dispatchRoom(view)!=='contract' || dispatchToday()?.contract || dispatchPending?.epoch===Store.sessionEpoch) return;
  const old=dispatchTermDraft(view,base), next=old.includes(id) ? old.filter(t=>t!==id) : [...old,id];
  if (!dispatchTermsAllowed(base,next)) return;
  (view.contractTerms ||= {})[base]=next;
  paintDispatch(`[data-contract-term="${base}:${id}"]`);
}
function dispatchCanResign(contract) { return contract?.rule_version===3 && contract.revision===1 && !contract.started && !contract.progress && !contract.claimed; }
function dispatchContractExtras(view,base,contract) {
  if (!Store.profile.dispatch.contracts_v2) return '';
  if (contract) {
    if (contract.id!==base) return '';
    return `${contract.affinity ? dispatchNote(({courier:'领队契合：最多三人护送，仍须全员存活。',breach:'领队契合：基础速通阈值＋1；速战加码仍按原阈值减一。',choir:'领队契合：完成额外获得研训墨×1。'})[base]) : ''}<ul>${(contract.terms || []).map(t=>`<li>${esc(t.name)} · ${t.ap} AP · ${esc(t.rule)} · 达标 ${t.passed}/${contract.rule?.target || Store.profile.dispatch.contracts.find(c=>c.id===base).target}</li>`).join('')}</ul>${dispatchCanResign(contract) ? dispatchNote('尚未开局，可免费改签一次；改签清空加码。') : ''}`;
  }
  const ids=dispatchTermDraft(view,base);
  return `<fieldset><legend>自愿加码</legend>${dispatchTermOptions(base).map(t=>`<label class="dp-note"><input type="checkbox" data-contract-term="${base}:${t.id}" ${ids.includes(t.id)?'checked':''} ${ids.includes(t.id)||dispatchTermsAllowed(base,[...ids,t.id])?'':'disabled'} onchange="dispatchToggleTerm('${base}','${t.id}')"> ${esc(t.name)} · ${t.ap} AP — ${esc(t.rule)}</label>`).join('')}</fieldset>`;
}
function dispatchContractLedger() {
  if (!Store.profile.dispatch.contracts_v2) return '';
  const limits=dispatchContractLimits(), book=SAVE.dispatch || {};
  return `<div class="dp-counters"><span>信用 <b>L${limits.level} · ${limits.score}分</b></span><span>加码 <b>${limits.slots}槽 / ${limits.ap} AP</b></span>${book.triple_title?'<span>三色巡夜人</span>':''}</div>${dispatchNote('每条加码须在所有计入基础进度的战斗中达标。基础奖励照发；每达标 AP 材料额外＋25%，向上取整；含券的合同每 AP 发对应券碎片1片，合计每周最多10片。五片兑换一张券。')}<div class="dp-choices">${['gem_ticket','chip_ticket'].map(id=>dispatchButton('contract_fragment_exchange',`${id==='gem_ticket'?'宝石':'芯片'}券碎片 ${SAVE.mats?.[id+'_fragment'] || 0}/5 · 兑换`,(SAVE.mats?.[id+'_fragment'] || 0)>=5,id)).join('')}</div>${(book.contract_weeks || []).map(w=>`<article><b>${esc(w.week)} · 三联单 ${(w.kinds || []).length}/3</b><p>加码券碎片已领 ${w.fragments}/10；三联单独立限额5片。</p>${['gem_ticket','chip_ticket'].map(id=>dispatchButton('contract_triple_claim',`${w.triple_claimed?'已领取':'领取5片'}${id==='gem_ticket'?'宝石':'芯片'}券碎片`,w.kinds?.length===3&&!w.triple_claimed,`${w.week}:${id}`)).join('')}</article>`).join('')}`;
}

function dispatchOrderFree() {
  const rules=Store.profile.dispatch.contracts_v2?.orders;
  return !!rules&&dispatchContractLimits().level>=rules.free_level&&SAVE.dispatch.free_order_week!==SAVE.dispatch.mosaic.week;
}
function dispatchOrderMarkup(view) {
  const rules=Store.profile.dispatch.contracts_v2?.orders;
  if(!rules)return '';
  const day=dispatchToday(), book=SAVE.dispatch, order=day.order, level=dispatchContractLimits().level;
  const name=id=>dispatchGirlById(id)?.name||id;
  const letters=Object.entries(book.letters||{}).map(([id,n])=>`<li>${esc(name(id))}：信函 ${n}/${rules.letters} · ${dispatchButton('contract_letter_claim',book.letter_claimed?.[id]?'本卡碎片已领取':`领取${rules.shards}本卡碎片`,n===rules.letters&&!book.letter_claimed?.[id]&&SAVE.girls[id]?.star>0,id)}</li>`).join('');
  const free=dispatchOrderFree(), candidates=GIRLS.filter(g=>SAVE.girls[g.id]?.star>0&&cardSources(g).includes('growth')).length;
  let body=level<rules.level?`信用 L${rules.level} 开放专属委托；L${rules.free_level} 每周可免费重抽一次。`:'暂无可签专属委托；需要拥有可通过成长途径获得碎片的角色。';
  if(order){
    const open=!day.contract, resign=dispatchCanResign(day.contract)&&!day.contract.order;
    body=`<h4>${esc(order.rule.name)}</h4><p>委托人：${esc(name(order.girl_id))} · ${esc(ELEM[order.element]?.name||order.element)}元素</p><p>${esc(order.rule.rule)}</p><p>基础奖励：${dispatchPay(order.rule.reward)}；信函 ${book.letters?.[order.girl_id]||0}/${rules.letters}。</p><p>加码可在上方「${esc(Store.profile.dispatch.contracts.find(c=>c.id===order.rule.id)?.name||order.rule.id)}」条款中选择；以委托人为领队。今天仍只能签一份。未开局可免费改签一次，改签清空加码。</p>${dispatchButton('contract_exclusive_sign',open?'签下这份专属委托':resign?'免费改签为专属委托':'今日已签约',resign||open&&dispatchTermsAllowed(order.rule.id,dispatchTermDraft(view,order.rule.id)))}${dispatchButton('contract_order_reroll',order.revision>1?'今日已重抽':free?'免费重抽（本周一次）':`重抽 · ${rules.reroll_gold}金币`,open&&order.revision===1&&candidates>1&&(free||SAVE.gold>=rules.reroll_gold))}${candidates<2?'<p>需要至少两名符合来源规则的角色才能重抽。</p>':''}`;
  }
  return `<section class="dp-preview" data-contract-order><h4>专属订单板</h4>${body}<p>每位角色收齐 ${rules.letters} 封信函可一次性领取 ${rules.shards} 本卡碎片；已领角色不再重复发放。整券不享受材料倍率。</p>${letters?`<ul>${letters}</ul>`:''}</section>`;
}

function dispatchPreviewStages() {
  return Object.values(Store.profile?.voyage?.stages || {}).filter(point => typeof voyageGate === 'function' && !voyageGate(point));
}
function dispatchPreviewContext() {
  return JSON.stringify([Store.sessionEpoch,SAVE.daily?.date,dispatchToday()?.contract,SAVE.mode_squads?.voyage||SAVE.squad,SAVE.girls,SAVE.sigils,SAVE.dispatch?.active,SAVE.gem_protection_active,SAVE.curio_resonance]);
}
function dispatchPreviewPick(field,value) {
  const view=dispatchView();
  if(view?.tab!=='dispatch'||dispatchRoom(view)!=='contract'||dispatchPending?.epoch===Store.sessionEpoch)return;
  if(field==='stage'&&dispatchPreviewStages().some(p=>p.id===value))view.contractPreviewStage=value;
  else if(field==='mode'&&['manual','sweep'].includes(value))view.contractPreviewMode=value;
  else return;
  delete view.contractPreviewResult;
  paintDispatch(`[data-contract-preview-${field}]`);
}
function dispatchPreviewMarkup(view,contract) {
  if(Store.profile?.progression?.features?.preview===false)return '<p>免费试算暂未开放，已有密约仍可正常完成和领取。</p>';
  if(!Store.profile.dispatch.contracts_v2?.preview_samples||!contract||contract.claimed||contract.progress>=(contract.rule||Store.profile.dispatch.contracts.find(c=>c.id===contract.id))?.target)return '';
  const stages=dispatchPreviewStages(), preferred=stages.find(p=>contract.id==='breach'?p.relicTier>0:['story','hard','nightmare'].includes(p.kind));
  const stage=stages.find(p=>p.id===view.contractPreviewStage)||preferred||stages[0];
  if(!stage)return dispatchNote('暂无已解锁的可试算关卡。');
  view.contractPreviewStage=stage.id;
  const mode=view.contractPreviewMode||'manual', busy=dispatchPending?.epoch===Store.sessionEpoch;
  const sweep=Store.profile.dispatch.sweep_reports===true&&(stage.sweep_enabled ?? (stage.sweep_prize?.length>0));
  const receipt=view.contractPreviewResult, result=receipt?.context===dispatchPreviewContext()&&receipt.stage===stage.id&&receipt.mode===mode?receipt.result:null;
  const interval=value=>`${Math.floor(value.low*100)}%～${Math.ceil(value.high*100)}%`;
  const diagnosis=result?.diagnosis?`<details open><summary>关卡功能诊断</summary><ul>${result.diagnosis.needs.map(n=>`<li>${esc(n.name)} · ${n.covered?'已有技能覆盖':'当前队伍缺少'}：${esc(n.reason)}</li>`).join('')}</ul><ul>${result.diagnosis.suggestions.map(s=>`<li>${esc(dispatchGirlById(s.girl_id)?.name||s.girl_id)} · ${esc(s.name)} ${s.rank}阶：可补充${s.needs.map(esc).join('、')}</li>`).join('')}</ul><p>按当前角色技能判断功能；装备效果、触发概率与敌方抗性仍以实战为准。建议不代表已解锁，可先在试剑台预演。</p></details>`:'';
  const rows=result?.samples?`<p>单场基础条件达标 ${result.base.passed}/${result.samples} · 估计通过率区间 ${interval(result.base)}</p><ul>${(contract.terms||[]).map(t=>{
    const value=result.terms[t.id];return value?`<li>${esc(t.name)}：基础与该加码同时达标 ${value.passed}/${result.samples} · ${interval(value)}${t.passed<contract.progress?'；此前已有未达标场次，本合同不能再取得这条加码奖励':''}</li>`:'';
  }).join('')}</ul><p>基于 ${result.samples} 次随机模拟的 95% 区间，单场计数概率供参考，不保证下一场结果或整个合同完成；正式战斗重新模拟。</p>${diagnosis}`:diagnosis;
  return `<section class="dp-preview"><h4>密约免费试算</h4><p>使用当前航线编队，不消耗体力、不发奖励、不增加进度，也不影响免费改签。</p><label>试算关卡<select data-contract-preview-stage onchange="dispatchPreviewPick('stage',this.value)" ${busy?'disabled':''}>${stages.map(p=>`<option value="${esc(p.id)}" ${p.id===stage.id?'selected':''}>${esc(p.name)} · ${esc(({story:'主线',hard:'困难',nightmare:'噩梦',resources:'资源',rift:'裂隙'})[p.kind]||'裂隙')}</option>`).join('')}</select></label><label>验算口径<select data-contract-preview-mode onchange="dispatchPreviewPick('mode',this.value)" ${busy?'disabled':''}><option value="manual" ${mode==='manual'?'selected':''}>手动战斗</option><option value="sweep" ${mode==='sweep'?'selected':''} ${sweep?'':'disabled'}>扫荡验算${sweep?'':'（本关不支持）'}</option></select></label>${!sweep?'<p>元素裂隙等不可扫荡关卡仅支持手动试算。</p>':''}<button type="button" class="ws-command" data-contract-preview-start onclick="dispatchContractPreview()" ${busy||mode==='sweep'&&!sweep?'disabled':''}>${busy?'正在处理…':`免费试算 ${Store.profile.dispatch.contracts_v2.preview_samples} 场`}</button>${result?`<div role="status" data-contract-preview-result><strong>${esc(result.stage_name)} · ${result.squad_source==='mode_squads.voyage'?'航线独立队':'主编队'} · ${result.sweep?'扫荡':'手动'}</strong>${rows}<ul>${(result.issues||[]).map(issue=>`<li data-contract-issue="${esc(issue.code)}">[${esc(issue.code)}] ${esc(issue.text)}${issue.count?` · ${issue.count} 次`:''}</li>`).join('')}</ul>${!result.samples?'<p>出战条件未满足，尚未进行模拟。</p>':''}</div>`:''}</section>`;
}
async function dispatchContractPreview() {
  const view=dispatchView(), contract=dispatchToday()?.contract;
  if(!Store.ready()||view?.tab!=='dispatch'||dispatchRoom(view)!=='contract'||!contract||dispatchPending?.epoch===Store.sessionEpoch)return;
  const button=document.querySelector('#dispatch-panel [data-contract-preview-start]');
  if(!button||button.disabled)return;
  const stage=view.contractPreviewStage, mode=view.contractPreviewMode||'manual', context=dispatchPreviewContext(), day=SAVE.daily.date;
  const token={epoch:Store.sessionEpoch};dispatchPending=token;
  delete view.contractPreviewResult;paintDispatch();
  try {
    const response=await Store.mutate('contract_preview',{item_id:stage,choice:day,count:contract.revision||0,enabled:mode==='sweep'});
    if(!response?.contract_preview||!Store.ready()||token.epoch!==Store.sessionEpoch||dispatchView()!==view||context!==dispatchPreviewContext())return;
    view.contractPreviewResult={context,stage,mode,result:response.contract_preview};
  } finally {
    if(dispatchPending===token)dispatchPending=null;
    if(token.epoch===Store.sessionEpoch&&dispatchView()===view&&document.querySelector('#modal-mask:not(.hidden) #dispatch-panel'))paintDispatch('[data-contract-preview-start]');
  }
}

function dispatchContractPage(view,rules,contract) {
  const heroName = id => dispatchGirlById(id)?.name || id;
  const sweeps = rules.sweep_reports === true ? "可扫荡的主线由服务器逐场核验，不凭历史三星加次数。" : "当前服务器未提供扫荡委托战报，请手动出战。";
  const previous = SAVE.dispatch?.previous_contract, previousDate = SAVE.dispatch?.previous_date;
  const previousRule = previous?.rule || rules.contracts.find(c=>c.id===previous?.id);
  const grace = previous && previous!==contract && !previous.claimed ? `<article class="dp-stamp"><h4>${esc(previousDate)} 密约 · 04:00 前可领取</h4><p>${esc(previousRule.name)} ${previous.progress}/${previousRule.target}</p>${dispatchButton('dispatch_contract_claim','领取昨日密约',previous.progress>=previousRule.target,previousDate)}</article>` : '';
  const active = view.contractChoice || contract?.id || rules.contracts[0].id;
  return `<div class="dp-contract-head"><b>信用 L${dispatchContractLimits().level}　 ${dispatchContractLimits().slots} 槽 / ${dispatchContractLimits().ap} AP</b>
    <details name="contract" data-duty-detail="ledger"><summary>兑换与规则 ›</summary><div class="duty-paper">${dispatchNote(`本次签约归属 ${dispatchSigningDay()}。L1 在 00:00–04:00 归前一日；L2 起归自然日。已签约的战报按开局锁定日期，次日 04:00 前可结算和领取；过期不补发。航线独立编队优先于主编队。${sweeps}`)}${Store.profile.friends_enabled?'<button class="ws-command" onclick="openGameFriends()">好友与助战</button>':''}${SAVE.friends?.borrow||SAVE.friends?.lease?dispatchNote("助战占领队位置；仅本份密约手动出战使用，扫荡与试算只用本人队伍。"):""}${dispatchContractLedger()}</div></details></div>
  ${grace}<nav class="dp-contract-cards">${rules.contracts.map(c=>`<button type="button" data-clause="${c.id}" aria-pressed="${active===c.id}" onclick="selectContractCard(this.dataset.clause)"><b>${esc(c.name)}</b></button>`).join('')}</nav>
  <div class="dp-clauses">${rules.contracts.map((current,index) => {
    const clause = contract?.id===current.id && contract.rule ? contract.rule : current;
    const mine = clause.id === contract?.id, ready = mine && contract.progress >= clause.target && !contract.claimed;
    let guidance = "";
    if (mine && !ready && !contract.claimed) {
      const status = dispatchLineupStatus(clause.id,contract.leader), rift = clause.id === "breach";
      guidance = `<p data-dispatch-lineup="${status.code}">实际出战（${SAVE.mode_squads?.voyage ? '航线独立队' : '主编队'}）：${esc(dispatchSquad().map(heroName).join("、") || "未编队")}。${esc(status.text)}</p><div class="dp-choices"><button type="button" onclick="closeModal();openVoyage('${rift ? 'rifts' : 'story'}')">${rift ? "前往元素裂隙编队" : "前往主线编队"}</button></div>`;
    }
    return `<article ${current.id===active?"":"hidden"} class="${mine ? "is-current" : ""}"><small>契约 0${index+1}</small><h4>${esc(clause.name)}</h4><p>${esc(clause.rule)}</p><strong>基础奖励：${dispatchPay(clause.reward)}</strong>${dispatchContractExtras(view,clause.id,contract)}${mine ? `<p>签约领队 ${esc(heroName(contract.leader))} · ${contract.progress}/${clause.target}</p>${guidance}${dispatchButton("dispatch_contract_claim",contract.claimed ? "已领取" : "交付战报领奖",ready)}` : dispatchCanResign(contract) ? dispatchButton('contract_resign',`免费改签为${esc(clause.name)}`,true,clause.id) : dispatchButton("contract_sign",contract ? "与已签条款互斥" : `以${esc(heroName(dispatchLeader(view)))}签下`,!contract,clause.id)}</article>`;
  }).join("")}</div><div class="dp-contract-tools"><details name="contract" data-duty-detail="order"><summary>订单板 ›</summary><div class="duty-paper">${dispatchOrderMarkup(view) || '暂无专属委托'}</div></details>
    ${contract ? `<details name="contract" data-duty-detail="preview"><summary>试算 ›</summary><div class="duty-paper">${dispatchPreviewMarkup(view,contract) || '暂无可试算关卡'}</div></details>` : ''}</div>`;
}
function selectContractCard(id) {
  const view=dispatchView();
  if (view && Store.profile.dispatch.contracts.some(c=>c.id===id)) {
    view.contractChoice=id; paintDispatch(`[data-clause="${id}"]`);
  }
}
function dispatchRoutePage(rules,route) {
  const lanes = ["left","middle","right"], names = ["左线","中线","右线"], depth = route.track.length;
  return `<div class="dp-counters"><span>灯油 <b>${route.light} / 7</b></span><span>随行货物 <b>${route.cargo}</b></span><span>驿程 <b>${depth} / 4</b></span></div><div class="dp-map" aria-label="四层三线雾路">${route.tiles.map((id,index) => {
    const tile = rules.tiles[id], row = Math.floor(index/3), lane = index%3, past = row < depth && route.track[row] === lane, ready = route.status === "open" && row === depth && (!depth || Math.abs(route.track.at(-1)-lane) <= 1) && route.light >= tile.fuel;
    return `<button type="button" data-route-cell="${index}" data-desk-key="${lanes[lane]}" class="${past ? "is-walked" : ""}" onclick="dispatchAction('route_step',this.dataset.deskKey)" ${ready ? "" : "disabled"}><small>${row+1} · ${names[lane]}</small><b>${DISPATCH_GLYPHS[id]} ${esc(tile.name)}</b><span>耗${tile.fuel} ${tile.light ? `补${tile.light}` : `货+${tile.cargo}`}</span></button>`;
  }).join("")}</div>${dispatchNote("每层只能前进至原线或相邻线。入站先耗油，再补给；前三层油归零会失货，抵达终点即使油尽也安全。可中途返程，每份货兑一份星锻矿，全程另奖三枚行旅徽记。")}${dispatchButton("route_bank",route.status === "open" ? `现在返程 · 保住 ${route.cargo} 货` : ({arrived:"全程送达",lost:"雾中失联",banked:"已带货返程"})[route.status],route.status === "open" && depth>0)}`;
}
const DESK_INKS = {a:["金线","Ⅰ"],b:["青线","Ⅱ"],c:["绯线","Ⅲ"]};
function dispatchMosaicPage(view,rules,board) {
  if (board.cleared >= 3) return `<div class="dp-stamp">三幅星图已收入本周图册</div>${dispatchNote("北京周一再来，新图的星核位置会改变。")}`;
  const draft = view.deskMosaic || Array(9).fill(""), ink = view.deskInk || "a";
  return `<div class="dp-counters"><span>${esc(board.week)}</span><span>本周第 <b>${board.cleared+1}/3</b> 幅</span></div>${dispatchNote("把九格分成三个相连的三格星座（只算上下左右）。每座恰含一个 ✦ 星核；三个星座中，一个必须是直线，另两个必须拐弯。")}
  <div class="dp-choices">${Object.entries(DESK_INKS).map(([key,[name,mark]]) => `<button type="button" data-desk-ink="${key}" aria-pressed="${ink === key}" onclick="dispatchInk(this.dataset.deskInk)">${mark} ${name} ${draft.filter(entry => entry === key).length}/3</button>`).join("")}</div>
  <div class="dp-mosaic-actions"><button onclick="dispatchInk('undo')" ${view.inkHistory?.length?'':'disabled'}>↶ 撤销</button><button onclick="dispatchInk('reset')">↻ 重置</button></div>
  <div class="dp-mosaic">${draft.map((key,index) => `<button type="button" data-mosaic-cell="${index}" data-ink="${key}" aria-label="第${index+1}格 ${board.marks.includes(index) ? "星核" : "普通"} ${DESK_INKS[key]?.[0] || "空白"}" onclick="dispatchInk(${index})"><b>${board.marks.includes(index) ? "✦" : "·"}</b><small>${DESK_INKS[key]?.[1] || "—"}</small></button>`).join("")}</div>${dispatchButton("mosaic_place","递交整幅拼版",Object.keys(DESK_INKS).every(key => draft.filter(entry => entry === key).length === 3))}${dispatchNote(`可反复试摆；同色再点可擦除。每幅首次完成：${dispatchPay(rules.mosaic_reward)}。`)}`;
}
function dispatchInk(entry) {
  const view = dispatchView(); if (view?.tab !== "dispatch" || dispatchRoom(view) !== "mosaic" || SAVE.dispatch.mosaic.cleared >= 3) return;
  const cells = view.deskMosaic ||= Array(9).fill(""), history = view.inkHistory ||= [];
  if (Object.hasOwn(DESK_INKS,entry)) view.deskInk = entry;
  else if (entry === 'undo') view.deskMosaic = history.pop() || cells;
  else if (entry === 'reset' || Number.isInteger(entry) && entry >= 0 && entry < 9) {
    history.push(cells.slice());
    if (history.length > 50) history.shift();
    const ink = view.deskInk || "a";
    if (entry === 'reset') cells.fill("");
    else cells[entry] = cells[entry] === ink ? "" : ink;
  } else return;
  paintDispatch();
}
function dispatchPair(view,desk) { return (view.deskPair?.every(id => desk.roster.includes(id)) ? view.deskPair : desk.roster.slice(0,2)).slice(); }
function dispatchMirrorPage(view,rules,desk) {
  const scene = rules.mirrors[desk.scene], pair = dispatchPair(view,desk), options = desk.roster.map(id => {const girl = dispatchGirlById(id); return [id,`${girl?.name || id} · ${girl?.skills?.skill?.name || "借卡"}`];}), last = desk.last;
  return `<div class="dp-stamp">${esc(scene.name)} · ${desk.attempts}/3 次</div>${dispatchNote(`${esc(scene.rule)} 每日相同局势、同样的选择会得到相同战记。六张借卡统一三星 Lv.32，不占用你的角色、阵容或体力。`)}
  <div class="dp-selects">${pair.map((id,i)=>{
    const girl=dispatchGirlById(id);
    return `<article class="dp-borrow duty-paper"><img src="${esc(girl?.img || '')}" alt=""><b>★★★</b><strong>${esc(girl?.name || id)} · ${esc(girl?.skills?.skill?.name || '借卡')}</strong><span>Lv.32</span>
      ${dispatchPicks(view,i===0?'first':'second',options,id,'⇄ 换人')}</article>`;
  }).join('')}${dispatchPicks(view,"tactic",[["ward","壁垒 · 先锋获得 25% 生命护盾"],["spark","引燃 · 先锋开场 +65 怒"],["rush","抢攻 · 两位借卡攻击 +15%，开场各耗 12.5% 生命"]],view.deskTactic || "ward","战前配令")}</div>
  ${dispatchButton("mirror_trial",desk.won ? "已达成今日目标" : "执行配令 · 进行试阵",!desk.won && desk.attempts < 3)}${dispatchNote(`首次达标：${dispatchPay(rules.mirror_reward)}。`)}${last ? `<div class="dp-log" data-mirror-log><strong>${last.win ? "战斗胜利" : "战斗失利"} · ${desk.won ? "达标" : "未达标"}</strong><p>${last.rounds} 回合 / ${last.alive} 位生还 / ${last.casts} 次我方施技</p>${(last.notes || []).map(line => `<small>${esc(line)}</small>`).join("")}</div>` : ""}`;
}
function dispatchWorkshopPanel(view) {
  const room = dispatchRoom(view), rules = Store.profile.dispatch, day = dispatchToday(), book = SAVE.dispatch;
  if (!day || !book) return `<section id="dispatch-panel" class="ws-paper">密务厅正在等待服务端同步。</section>`;
  const body = () => ({relic:() => dispatchRelicPage(view,rules),clock:() => dispatchClockPage(view,rules,day.clock),contract:() => dispatchContractPage(view,rules,day.contract),route:() => dispatchRoutePage(rules,day.route),mosaic:() => dispatchMosaicPage(view,rules,book.mosaic),mirror:() => dispatchMirrorPage(view,rules,day.mirror),cipher:() => typeof cipherWorkshopPanel === "function" ? cipherWorkshopPanel(view) : dispatchNote("译台暂未开放。")})[room]();
  return `<section id="dispatch-panel" class="dp-desk" data-desk-room="${room}">
    <nav class="dp-nav" aria-label="密务桌位">${Object.entries(DISPATCH_ROOMS).map(([id,[name]]) => `<button type="button" data-dispatch-tab="${id}" aria-pressed="${id === room}" onclick="setDispatchRoom(this.dataset.dispatchTab)">${deskIcon(DESK_ICONS[id])}${name}</button>`).join("")}</nav>
    <div class="dp-sheet">${body()}${room==='cipher'&&!SAVE.cipher?'<button class="sea-btn blue" onclick="closeModal();nav(\'page-cases\')">返回调查</button>':''}</div></section>`;
}
async function dispatchAction(action,key="") {
  const view = dispatchView(), day = dispatchToday(), room = view && dispatchRoom(view), date = SAVE.daily?.date;
  if (view?.tab !== "dispatch" || !day || dispatchPending?.epoch === Store.sessionEpoch) return;
  const button = action === "route_step" ? [...document.querySelectorAll("[data-route-cell]")].find(node => node.dataset.deskKey === key && !node.disabled) : [...document.querySelectorAll("#dispatch-panel [data-desk-action]")].find(node => node.dataset.deskAction === action && node.dataset.deskKey === key && !node.disabled);
  if (!button) return;
  let fields;
  switch (action) {
    case "contract_exclusive_sign": {
      const order=day.order;if(!order||day.contract&&(!dispatchCanResign(day.contract)||day.contract.order))return;
      const ids=day.contract?[]:dispatchTermDraft(view,order.rule.id);
      if(!dispatchTermsAllowed(order.rule.id,ids))return;
      fields={item_id:date,count:order.revision,choice:[order.rule.id,...dispatchTermOptions(order.rule.id).filter(t=>ids.includes(t.id)).map(t=>t.id)].join('+')};break;
    }
    case "contract_order_reroll":
      if(!day.order||day.contract)return;
      fields={item_id:date,count:day.order.revision,choice:dispatchOrderFree()?'free':'gold'};break;
    case "contract_letter_claim": fields={item_id:date,choice:key};break;
    case "relic_bind": case "relic_wear": fields = {item_id:key}; break;
    case "relic_store": fields = {}; break;
    case "clock_align": fields = {item_id:date,count:day.clock.guesses.length+1,choice:view.clockDraft.join("-")}; break;
    case "contract_sign": {
      const ids=dispatchTermDraft(view,key);
      if (day.contract || !dispatchTermsAllowed(key,ids)) return;
      fields={item_id:dispatchSigningDay(),girl_id:dispatchLeader(view),choice:[key,...dispatchTermOptions(key).filter(t=>ids.includes(t.id)).map(t=>t.id)].join('+')}; break;
    }
    case "contract_resign":
      if (!dispatchCanResign(day.contract)) return;
      fields={item_id:dispatchSigningDay(),girl_id:view.id,choice:key,count:day.contract.revision}; break;
    case "contract_fragment_exchange": fields={item_id:date,choice:key}; break;
    case "contract_triple_claim": { const [week,ticket]=key.split(':'); fields={item_id:week,choice:ticket}; break; }
    case "dispatch_contract_claim": fields = {item_id:key || dispatchSigningDay()}; break;
    case "route_step": fields = {item_id:date,count:day.route.track.length+1,choice:key}; break;
    case "route_bank": fields = {item_id:date,count:day.route.track.length}; break;
    case "mosaic_place": {const cells = view.deskMosaic.join(""); fields = {item_id:SAVE.dispatch.mosaic.week,count:SAVE.dispatch.mosaic.cleared+1,choice:cells.match(/.{3}/g).join("-")}; break;}
    case "mirror_trial": fields = {item_id:date,count:day.mirror.attempts+1,squad:dispatchPair(view,day.mirror),choice:view.deskTactic || "ward"}; break;
    default: return;
  }
  const token = {epoch:Store.sessionEpoch}; dispatchPending = token;
  try {
    paintDispatch(); const result = await Store.mutate(action,fields);
    if (result && Store.ready() && token.epoch === Store.sessionEpoch) {if (action === "mosaic_place") { delete view.deskMosaic; delete view.inkHistory; } if (action === "clock_align") delete view.clockDraft; toast((result.drops || []).join(" · ") || "密务记录已更新");}
  } finally {if (dispatchPending === token) dispatchPending = null; if (dispatchView() === view && document.querySelector("#modal-mask:not(.hidden) #dispatch-panel")) paintDispatch(`[data-dispatch-tab="${room}"]`);}
}
