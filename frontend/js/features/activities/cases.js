let casesScreen = {epoch:-1,id:""}, casePending = null;
const CASE_CHOICES = {survey:"取证",veil:"潜行",dare:"冒险"};
const CASE_ART = {
  silent_bell:[[4,5,6],[7,5,0],[4,10,2]], paper_rain:[[8,9,10],[11,7,8],[11,4,10]],
  glass_clock:[[12,13,14],[13,12,2],[2,9,6]], salt_lantern:[[15,10,3],[7,15,1],[3,1,15]]
};
function casePicture(index) {
  return `<img class="case-picture" src="assets/ui/module-replica/harbor/scene-${index}.webp" alt="">`;
}
function caseAmounts(rules,values) {
  return Object.entries(rules.evidence).map(([key,title])=>`<span data-case-evidence="${key}" title="${esc(title)}"><img src="assets/ui/module-replica/harbor/${esc(key)}.webp" alt="${esc(title)}"> ${values?.[key] || 0}</span>`).join("");
}

function caseOutcomeText(rules, report) {
  if (!report || !rules.files[report.case_id]) return "";
  return `<div class="case-outcome" data-case-ending="${esc(report.ending)}"><b>${esc(rules.endings[report.ending])}</b> · ${esc(rules.files[report.case_id].name)}<small>${Object.entries(report.awards || {}).length ? Object.entries(report.awards).map(([id,count])=>`${esc(rules.evidence[id])} ×${count}`).join(" · ") : "无证物入库"}</small></div>`;
}

function casePressureMark(delta) { return delta>0 ? `+${delta}` : String(delta); }
function caseGirlById(id) {
  if (!id) return undefined;
  if (typeof GIRLS_BY_ID !== "undefined") return GIRLS_BY_ID.get(id);
  if (typeof GIRLS !== "undefined" && Array.isArray(GIRLS)) {
    if (caseGirlById.src !== GIRLS) {
      caseGirlById.src = GIRLS;
      caseGirlById.map = new Map(GIRLS.map(girl => [girl.id, girl]));
    }
    return caseGirlById.map.get(id);
  }
  return undefined;
}

function caseActPanel(rules,book) {
  const active=book.active, file=rules.files[active.case_id], step=active.trail.length, act=file.acts[step];
  const leader=caseGirlById(active.leader);
  const oath=rules.oaths[active.oath];
  const choices=act ? `<div class="case-moves">${act.options.map((option,index)=>{
    const relief=!!(option.relief && active.clues[option.relief]), tide=!active.oath_used && active.oath==="tide" && option.id==="dare", lantern=!active.oath_used && active.oath==="lantern" && option.id==="survey";
    const delta=option.pressure-Number(relief)-Number(tide), predicted=Math.max(0,active.pressure+delta);
    const guarded=predicted>=rules.pressure_limit && active.oath==="ward" && !active.oath_used;
    return `<button type="button" class="duty-paper" data-case-step="${option.id}" onclick="caseWorkshopAction('step','${option.id}')">${casePicture(CASE_ART[active.case_id]?.[step]?.[index] ?? index)}<small>${CASE_CHOICES[option.id]}</small><b>${esc(option.name)}</b><span>${esc(option.text)}</span><em><img src="assets/ui/module-replica/harbor/${esc(option.clue)}.webp" alt="">${esc(rules.evidence[option.clue])} +${option.amount+Number(lantern)} · 压力 ${casePressureMark(delta)}${guarded ? " · 触发守阈" : predicted>=rules.pressure_limit ? " · 将失控" : ""}</em>${option.relief ? `<small>${esc(rules.evidence[option.relief])} ${relief ? "已互证，压力 −1" : "可互证减压"}</small>` : ""}</button>`;
  }).join("")}</div>` : "";
  const trail=active.trail.map((choice,index)=>`${index+1}. ${esc(file.acts[index].options.find(option=>option.id===choice)?.name || choice)}`).join(" › ");
  return `<section class="case-active"><div class="duty-bar"><button class="duty-back" aria-label="返回" onclick="navigateBackFromSubpage()"></button><b>${esc(file.name)}</b>
    <span class="duty-balance">${leader?.img ? `<img src="${esc(leader.img)}" alt="">` : ''}${esc(leader?.name || '独立调查')}</span><span class="duty-balance">压力 ${active.pressure}/${rules.pressure_limit}<progress value="${active.pressure}" max="${rules.pressure_limit}"></progress></span>
    <details class="duty-help"><summary>?</summary><div class="duty-paper">追查真相需要${esc(rules.evidence[file.focus])}至少 2 份、至少两种线索、合计 5 份。真相最多留 ${rules.pursuit_limit} 份，残页最多 ${rules.partial_limit} 份。压力达 ${rules.pressure_limit} 即失控。</div></details></div><header><small class="ws-kicker">${esc(file.name)} · ${act ? `第 ${step+1} 幕 / ${file.acts.length}` : "三幕已勘查"}</small><h4>${act ? esc(act.title) : "结案抉择"}</h4><p>${act ? esc(act.text) : "现场已封存。余下证物能否还原完整经过，取决于已相互印证的线索。"}</p></header>${oath ? `<p class="case-oath" data-case-oath="${active.oath}">${esc(oath)} · <b>${active.oath_used ? "已使用" : "待触发"}</b></p>` : ""}<div class="case-ledger">${caseAmounts(rules,active.clues)}</div>${trail ? `<small class="case-trail">${trail}</small>` : ""}${choices}<div class="case-close"><button type="button" class="ws-command" data-case-close="file" onclick="caseWorkshopAction('close','file')" ${step ? "" : "disabled"}>保守归档 · 至多 ${rules.file_limit} 份</button><button type="button" class="ws-command" data-case-close="pursue" onclick="caseWorkshopAction('close','pursue')" ${step===3 ? "" : "disabled"}>追查真相 · 压力 +2</button><button type="button" class="ws-link" data-case-close="withdraw" onclick="caseWorkshopAction('close','withdraw')">撤离 · 不保留证物</button></div></section>`;
}

function casesWorkshopPanel(girl,own) {
  const rules=Store.profile?.cases, book=SAVE?.casebook;
  if (!rules || !book) return "";
  const leader=own?.vigil?.rank>0 ? rules.oaths[own.vigil.path] : "";
  const opened=book.opened || [], locked=opened.length>=rules.daily_limit;
  if (book.active) return `<section class="case-desk is-investigating" data-cases-panel>${caseActPanel(rules,book)}</section>`;
  const files=rules.order.map((id,index)=>{
    const file=rules.files[id], visited=opened.includes(id), endings=book.endings?.[id] || {};
    const evidence = [...new Set([file.focus,...file.acts.flatMap(act=>act.options.map(opt=>opt.clue))])];
    return `<article class="duty-paper">${casePicture(index)}<h4><i class="sea-icon si-compass"></i>${esc(file.name)}</h4>
      <details><summary>主要线索 ▾</summary><div class="duty-paper">${esc(file.intro || file.acts[0].text)}<p>关键证物 · ${esc(rules.evidence[file.focus])}</p>${Object.entries(endings).map(([ending,count])=>`${esc(rules.endings[ending])} ×${count}`).join(' · ')}</div></details>
      <div class="case-clues">${evidence.map(key=>`<img src="assets/ui/module-replica/harbor/${esc(key)}.webp" title="${esc(rules.evidence[key])}" alt="${esc(rules.evidence[key])}">`).join('')}</div>
      <button type="button" class="sea-btn" data-case-open="${id}" onclick="caseWorkshopAction('open','${id}')" ${locked || visited ? "disabled" : ""}>${visited ? "今日已立案" : locked ? "今日名额已满" : "调阅立案"}</button></article>`;
  }).join("");
  return `<section class="case-desk" data-cases-panel>
    <header class="duty-bar"><button class="duty-back" aria-label="返回" onclick="navigateBackFromSubpage()"></button><b>异闻调查</b>
      <label class="case-chief">${girl?.img ? `<img src="${esc(girl.img)}" alt="">` : ''}领队<select aria-label="派遣领队" onchange="selectCaseLeader(this.value)"><option value="">独立调查</option>${GIRLS.filter(card=>SAVE.girls?.[card.id]?.star).map(card=>`<option value="${card.id}" ${card.id===girl?.id?'selected':''}>${esc(card.name)}</option>`).join('')}</select></label>
      <div class="duty-balance">今日立案 ${opened.length}/${rules.daily_limit}　|　证物入库 ${book.awarded || 0}/${rules.daily_budget}</div>
      <div class="duty-balance">${caseAmounts(rules,book.evidence)}</div>
      <details class="duty-help"><summary>?</summary><div class="duty-paper"><label><input type="checkbox" data-case-leader ${girl ? "checked" : "disabled"}> ${esc(girl?.name || '独立调查')} · ${esc(leader || '无可用调查誓约')}</label><p>点击主要线索可查看案情与结案记录。调查获得的证物可用于夜巡定相与遗物封存。</p><button onclick="openHarborDuty('vigil')">夜巡仪轨 ›</button> <button onclick="openHarborDuty('dispatch')">密务厅 ›</button></div></details>
    </header><div class="case-files">${files}</div>${caseOutcomeText(rules,book.last)}</section>`;
}

async function caseWorkshopAction(kind,id) {
  const standalone = typeof document.body !== "undefined" && document.body.dataset.page === "page-cases";
  const view=standalone ? {...casesScreen,tab:"cases"} : currentWorkshop(), rules=Store.profile?.cases, book=SAVE?.casebook;
  if (!view || view.tab!=="cases" || !rules || !book || casePending?.epoch === Store.sessionEpoch) return;
  const active=book.active, fields={};
  if (kind==="open") {
    if (active || !rules.order.includes(id) || book.opened?.includes(id) || (book.opened?.length || 0)>=rules.daily_limit) return;
    fields.item_id=id;
    if (view.id && document.querySelector("[data-case-leader]")?.checked) fields.girl_id=view.id;
  } else {
    if (!active) return;
    const step=active.trail.length;
    if (kind==="step" && rules.files[active.case_id].acts[step]?.options.some(option=>option.id===id)) fields.count=step+1;
    else if (kind==="close" && (id==="withdraw" || id==="file" && step>0 || id==="pursue" && step===3)) fields.count=step;
    else return;
    fields.item_id=active.id;fields.choice=id;
  }
  const epoch=Store.sessionEpoch, request={epoch}; casePending=request;
  let result;
  try { result=await Store.mutate(`case_${kind}`,fields); }
  finally { if (casePending === request) casePending=null; }
  if (!result || epoch!==Store.sessionEpoch || !Store.ready()) return;
  if (standalone) { if (document.body.dataset.page === "page-cases") renderCases(); renderTopbar(); }
  else refreshCultivationViews(view.id);
  toast((result.drops || []).join(" · ") || "调查档案已更新");
}

function renderCases() {
  const host = document.getElementById("cases-body");
  if (!host || !requireGame()) return;
  if (!Store.profile?.cases || !SAVE.casebook) { host.innerHTML = '<p class="fleet-empty">调查局尚未开放，请稍后同步资料。</p>'; return; }
  if (casesScreen.epoch !== Store.sessionEpoch) casesScreen = {epoch:Store.sessionEpoch,id:SAVE.squad.find(id => SAVE.girls[id]?.star) || ""};
  if (!SAVE.girls[casesScreen.id]?.star) casesScreen.id="";
  const girl = caseGirlById(casesScreen.id), own=SAVE.girls[casesScreen.id];
  host.innerHTML = casesWorkshopPanel(girl,own);
}
function selectCaseLeader(id) {
  if (!Store.ready() || SAVE.casebook?.active || id && !SAVE.girls[id]?.star) return;
  casesScreen={epoch:Store.sessionEpoch,id}; renderCases();
}
