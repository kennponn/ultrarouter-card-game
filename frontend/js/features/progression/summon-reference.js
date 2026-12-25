/* Reference presentation only. Every inventory change is a server intent. */
let astralSession = {epoch:-1, owner:null, pools:new Map(), busy:false};
function astralState(id = drawPoolState().id) {
  if (astralSession.epoch !== Store.sessionEpoch || astralSession.owner !== Store.authUserId) {
    astralSession = {epoch:Store.sessionEpoch, owner:Store.authUserId, pools:new Map(), busy:false};
  }
  if (!astralSession.pools.has(id)) astralSession.pools.set(id,{drops:[],loot:[]});
  return astralSession.pools.get(id);
}
function restoreAstralReceipt(intent,result){
  if(!Store.ready()||!intent||!result)return;
  if(intent.action==='gacha'){
    currentStandardSummon().results=(result.results||[]).map(r=>({g:GIRLS_BY_ID.get(r.girl_id),isNew:r.is_new,dup:r.dup,shards:r.shards})).filter(r=>r.g);
    return;
  }
  const pool=({curio_draw:'curios',draw_gems:'gems',draw_chips:'chips',chip4_draw:'chips'})[intent.action];
  if(!pool)return;
  const state=astralState(pool);
  state.drops=Array.isArray(result.drops)?result.drops:[];
  state.loot=Array.isArray(result.artifact_loot)?result.artifact_loot:[];
  if(drawPoolState().id===pool){drawPoolState().drops=state.drops;drawPoolState().loot=state.loot;}
}
function emptySummonResult(busy=false) {
  return `<div class="summon-empty"><span class="empty-constellation" aria-hidden="true">✧</span><strong>${busy?'星光汇聚中':'暂无召唤记录'}</strong><p>${busy?'召唤结束后，在这里揭晓收获':'快去召唤属于你的伙伴吧！'}</p><div class="empty-card-row" aria-hidden="true"><i>✦</i><i>✦</i><i>✦</i></div></div>`;
}
function astralResultHeading(hasLoot) {
  return `<header class="result-heading"><div><span class="stage-eyebrow">YOUR DISCOVERIES</span><h3>${drawPoolState().id==='heroes'?'召唤记录':hasLoot?'本次收获':'等待星光降临'}</h3></div>${drawPoolState().id==='heroes'?'<button type="button" onclick="openGachaRatesModal(this)">概率详情 ⌕</button>':'<span class="result-heading-star" aria-hidden="true">✧</span>'}</header>`;
}
renderStandardSummonResults = function() {
  const box=document.getElementById('gacha-result'),state=currentStandardSummon();
  if(!box)return;
  const results=state.revealing?[]:state.results;
  box.setAttribute('aria-busy',String(state.busy));
  box.innerHTML=astralResultHeading(results.length)+(!results.length?emptySummonResult(state.busy):
    `<div class="loot-summary"><span class="received-mark">✓ 召唤完成</span><span>${results.length} 次召唤</span></div><div class="summon-character-grid">${results.map((r,i)=>`<button type="button" class="card r-${esc(r.g.rarity)} flip ${r.isNew?'new':''}" style="animation-delay:${i*65}ms" onclick="openGirl('${esc(r.g.id)}')" aria-label="${esc(r.g.rarity)} ${esc(r.g.name)}"><span class="tag">${esc(r.g.rarity)}</span><img src="${esc(r.g.img)}" alt="" loading="lazy"><span class="shard-n">${r.dup?`碎片 +${esc(r.shards)}`:'NEW · 新伙伴'}</span><span class="name">${esc(r.g.name)}</span></button>`).join('')}</div><p class="result-footnote">重复伙伴已转为碎片 · 点击卡片查看详情</p>`);
  if(results.length)box.dataset.count=String(results.length);else delete box.dataset.count;
};
const renderGachaBeforeReference=renderGacha;
renderGacha=function(){
  renderGachaBeforeReference();
  const masthead = document.querySelector('#page-gacha .summon-masthead');
  if (masthead && Store.ready()) {
    const pool = drawPoolState().id, back = pool === 'heroes' ? 'navigateBackFromSubpage()' : "selectDrawPool('heroes')";
    masthead.innerHTML = expeditionHeader(pool==='world'?'强者世界':'星海召唤',`onclick="${back}"`,'',pool==='heroes'?`<button class="book-help" onclick="showRewardHistory()" aria-label="最近收获">☷</button>`:'');
    if (pool === 'heroes') {
      const funds = masthead.querySelector('.sea-balances');
      funds.lastElementChild.remove();
      funds.insertAdjacentHTML('afterbegin',`<button type="button" class="sea-funds" onclick="nav('page-growth');selectGrowthSection('calendar')" title="招募券 · 前往契约日历"><img src="assets/ui/items/ticket.webp" alt="招募券"><b>${formatCurrency(SAVE.progression?.permits||0)}张</b><span>＋</span></button>`);
    }
  }
  if(!Store.ready()||drawPoolState().id!=='heroes')return;
  const extra=document.getElementById('gacha-extra');
  if(extra&&!extra.querySelector('.summon-bonus'))extra.innerHTML=`<details class="summon-bonus"><summary><span>✧ 旅途的额外赠礼</span><span>积分礼匣 · SR 自选箱 <b>展开 ›</b></span></summary>${extra.innerHTML}</details>`;
};
const selectDrawPoolBeforeReference=selectDrawPool;
selectDrawPool=function(pool){
  astralState();
  if(astralSession.busy)return;
  const state=astralState();state.drops=drawPoolState().drops;state.loot=drawPoolState().loot;
  selectDrawPoolBeforeReference(pool);
  if(drawPoolState().id!==pool)return;
  const next=astralState();drawPoolState().drops=next.drops;drawPoolState().loot=next.loot;
  renderGacha();
};
const openArtifactDrawBeforeReference=openArtifactDraw;
openArtifactDraw=function(pool){
  if(!requireGame()||!workshopRules()||!['gems','chips'].includes(pool))return;
  const previous=astralState();if(astralSession.busy)return;
  previous.drops=drawPoolState().drops;previous.loot=drawPoolState().loot;
  openArtifactDrawBeforeReference(pool);
  if(drawPoolState().id!==pool)return;
  const next=astralState();drawPoolState().drops=next.drops;drawPoolState().loot=next.loot;
  renderGacha();
};
function astralReceipt(){
  const {loot,drops}=drawPoolState();
  if(astralSession.busy||(!loot.length&&!drops.length))return emptySummonResult(astralSession.busy);
  const rows=loot.filter(e=>e&&typeof e.item_id==='string'&&Number.isSafeInteger(e.quantity)&&e.quantity>0);
  return `<div class="loot-summary"><span class="received-mark">✓ 已获得</span><span>${rows.length?`共 ${rows.reduce((sum,e)=>sum+e.quantity,0)} 件`:''}</span></div>${rows.length?`<ul class="summon-loot-grid">${rows.map((e,i)=>{
    const item=typeof itemInfo==='function'?itemInfo(e.item_id):null;
    const curio=curioIdentity(e.item_id);
    const name=curio?curioName(curio):item?.name||artifactMaterialName(e.item_id);
    return `<li class="summon-loot-card" data-quality="${esc(curio?.quality||item?.quality||'white')}" style="--reveal-delay:${Math.min(i,9)*45}ms">${itemIcon(e.item_id)}<div class="loot-copy"><small>${curio?'奇物圣匣':'星海赠礼'}</small><strong>${esc(name)}</strong></div><b class="loot-quantity">×${e.quantity}</b></li>`;
  }).join('')}</ul>${drawPoolState().id==='curios'?`<div class="summon-stone-drops">${drops.filter(line=>String(line).includes('强化石')).map(line=>`<p>${esc(line)}</p>`).join('')}</div>`:''}`:`<ul class="summon-loot-grid">${drops.map(line=>`<li class="summon-loot-card">${esc(line)}</li>`).join('')}</ul>`}<p class="result-footnote">结果保留至下次召唤 · 切换奖池后仍可查看</p>`;
}
function renderAstralArtifactPool(body){
  if(!body)return;
  const pool=drawPoolState().id,curios=pool==='curios',chips=pool==='chips';astralState();
  const rules=curios?curioRules():workshopRules();if(!rules)return;
  const key=curios?'curio_ticket':chips?'chip_ticket':'gem_ticket',count=SAVE.mats?.[key]||0;
  const name=curios?'奇物圣匣':chips?'芯片矩阵':'宝石星匣',ticket=curios?'寄存券':chips?'芯片券':'宝石券';
  const free=curios?false:artifactFreeToday(key),busy=astralSession.busy;
  const price=curios?rules.token_cost:rules.draw_token;
  const enabled=curios?rules.enabled:chips?chipRules()?.enabled:true;
  const icon=curios?'assets/ui/items/curio_guard.webp':`assets/ui/stage3/pool-${pool}.webp`;
  const drawButton=n=>{
    const quote=artifactDrawQuote(key,n,price),cost=`${quote.amount} ${quote.resource==='ticket'?ticket:'代币'}`;
    return n===100?`<button type="button" class="text-action" data-astral-draw="100" onclick="drawAstralPool(100)" ${busy||!enabled||!quote.available?'disabled':''}>召唤百次 · ${cost} ›</button>`:`<button type="button" class="gbtn ${n===10?'gbtn-gold':''}" data-astral-draw="${n}" onclick="drawAstralPool(${n})" ${busy||!enabled||!quote.available?'disabled':''}><span>${n===1?'召唤一次':'召唤十次'}</span><span class="sub">${cost}</span></button>`;
  };
  body.innerHTML=`<div class="artifact-experience"><section class="artifact-stage ${curios?'is-curios':chips?'is-chips':'is-gems'}"><header class="artifact-stage-header"><span class="stage-eyebrow">${curios?'04 / CURIO ARCHIVE':chips?'03 / CHIP RESONANCE':'02 / GEM ASTROLABE'}</span><button type="button" class="summon-help" onclick="openAstralRates()" aria-haspopup="dialog" aria-label="查看${name}概率与奖池">?</button></header><div class="artifact-stage-copy"><span class="stage-subtitle">${curios?'珍藏旅途的不可思议':chips?'唤醒沉眠的力量':'拾起星海的碎光'}</span><h2>${name}</h2><p>${curios?'全馆奇物随机相遇，珍藏旅途中的惊喜。':chips?'全系列芯片随机共鸣，让力量在此苏醒。':'星辰凝为宝石，回应你的每一次呼唤。'}</p></div><div class="artifact-altar" aria-hidden="true"><div class="altar-orbit orbit-a"></div><div class="altar-orbit orbit-b"></div><span class="altar-star star-a">✦</span><span class="altar-star star-b">✧</span><img class="altar-treasure" src="${icon}" alt=""><span class="altar-halo"></span></div><div class="altar-caption"><span></span>${curios?'全馆奇物 · 随机珍藏':chips?'全部频段 · 随机共鸣':'七色星辉 · 藏于此间'}<span></span></div><div class="stage-wallet"><span>${ticket} <b>${formatCurrency(count)}</b></span><span class="stage-free-status">${curios?'20 款奇物随机抽取':free===null?'免费次数待同步':free?'✦ 今日免费待领取':'今日免费已领取'}</span></div></section><section id="artifact-results" class="summon-results-panel" aria-label="本次召唤结果" aria-live="polite" aria-busy="${busy}" tabindex="-1">${astralResultHeading(drawPoolState().loot.length||drawPoolState().drops.length)}${astralReceipt()}</section><section class="summon-action-dock" aria-label="召唤操作"><div class="payment-row"><span class="payment-balance">${ticket} <b>${formatCurrency(count)}</b> · 代币 <b>${formatCurrency(SAVE.token||0)}</b></span></div><div class="summon-draw-actions ${curios?'without-free':''}">${curios?'':`<button type="button" class="summon-free" data-artifact-payment="free" onclick="${free===null?'syncArtifactPool()':"drawAstralPool(1,'free')"}" ${busy||free===false||!enabled?'disabled':''}><span>✧</span><strong>${free===null?'同步次数':free?'免费召唤':'免费已用'}</strong><small>每日一次 · 独立保留</small></button>`}${[1,10].map(drawButton).join('')}</div><div class="summon-dock-footer">${curios?`<button type="button" class="text-action" onclick="nav('page-bag');selectWorkshopBag('curios')">查看奇物背包 ›</button>`:`<button type="button" class="text-action" onclick="convertArtifactTicket()" ${(SAVE.mats?.forge_ore||0)<rules.ticket_ore||busy?'disabled':''}>兑换召唤券 <span>${rules.ticket_ore} 星锻矿 / 张</span></button>`}${chips?drawButton(100):`<button type="button" class="text-action" onclick="syncArtifactPool()" ${busy?'disabled':''}>同步余额</button>`}</div><p class="summon-payment-note">券够整批时使用券；券不足则整批使用代币，已有券保留。${curios?'':'付费召唤不影响今日免费次数。'}</p>${artifactReturnOrigin()?'<button type="button" class="text-action" onclick="returnFromArtifactDraw()">‹ 返回原装配位置</button>':''}</section></div>`;
  window.UI?.enhanceContainer?.(body);
}
async function drawAstralPool(count,method='auto'){
  if(!requireGame()||document.body.dataset.page!=='page-gacha')return;
  const state=astralState(),session=astralSession,pool=drawPoolState().id;
  if(session.busy||!['gems','chips','curios'].includes(pool)||!['auto','ticket','token','free'].includes(method)||!(pool==='chips'?[1,10,100]:[1,10]).includes(count))return;
  if(method!=='free')method='auto';
  if(pool==='curios'){
    const rules=curioRules();if(!rules?.enabled||method==='free')return;
    if(!artifactDrawQuote('curio_ticket',count,rules.token_cost).available)return;
  }
  session.busy=true;renderArtifactPool();
  try{
    if(pool==='curios'){
      const result=await Store.mutate('curio_draw',{count,choice:'all',item_id:method});
      if(!result||session!==astralSession||session.epoch!==Store.sessionEpoch||session.owner!==Store.authUserId||!Store.ready())return;
      state.drops=Array.isArray(result.drops)?result.drops:[];
      state.loot=Array.isArray(result.artifact_loot)?result.artifact_loot:[];
      if(drawPoolState().id===pool){
        drawPoolState().drops=state.drops;drawPoolState().loot=state.loot;
        if(document.body.dataset.page==='page-gacha')await playCardSummonAnimation();
      }
    }else await (pool==='chips'?chipDraw(count,method,'pool'):drawArtifacts(count,method));
    if(session===astralSession&&session.epoch===Store.sessionEpoch&&session.owner===Store.authUserId&&Store.ready()){
      if(drawPoolState().id===pool){state.drops=drawPoolState().drops;state.loot=drawPoolState().loot;}
      renderTopbar();
    }
  }catch(error){if(session===astralSession&&session.epoch===Store.sessionEpoch&&Store.ready())toast(error?.message||'召唤暂未完成，请重试');}
  finally{
    session.busy=false;
    if(session===astralSession&&session.epoch===Store.sessionEpoch&&session.owner===Store.authUserId&&Store.ready()&&document.body.dataset.page==='page-gacha')renderGacha();
  }
}
function astralCurioPreview(template,quality){
  const r=curioRules(),t=r?.templates?.[template],grade=r?.qualities.findIndex(q=>q.id===quality);
  if(!t||grade<0||t.annex&&grade>8)return null;
  const modules=Object.keys(r.conversion).filter(k=>!t.directed.includes(k)).slice(0,Math.max(0,r.qualities[grade].lines-2));
  return {template,quality,grade,level:1,rank:1,xp:0,modules,pending:0,candidates:[],bound:'',open:false,curio:true};
}
function selectAstralRateQuality(quality){
  const rules=drawPoolState().id==='curios'?curioRules():Store.profile?.artifact_grades;
  if(!rules?.qualities.some(q=>q.id===quality&&q.weight>0))return;
  drawPoolState().quality=quality;openAstralRates();
  document.querySelector(`[data-astral-quality="${quality}"]`)?.focus({preventScroll:true});
}

function openAstralCatalogItem(id){
  if(!requireGame())return;
  const pool=drawPoolState().id,quality=drawPoolState().quality||'purple';
  const back = `<div class="modal-btns"><button class="gbtn" type="button" onclick="openAstralRates()">返回概率与奖池</button></div>`;
  if(pool==='curios'){
    const item=astralCurioPreview(id,quality);if(!item)return;
    showModal(`<h3 data-marina="curio-preview">${esc(curioRules().templates[id].name)} · 品质预览</h3>
      <section class="pool-detail">${curioDetails(item)}<p>当前为初始属性预览，模块仅作示例。</p>${back}</section>`);
  }else{
    const item=artifactPoolItems(pool,quality).find(v=>v.id===id);if(!item)return;
    const gem=pool==='gems', info=item.refine;
    const details=gem ? gemItemDetails(id) : `<dl class="ws-values"><dt>系列</dt><dd>${esc(item.set.name)}</dd><dt>芯片位置</dt><dd>${item.position} 号位</dd><dt>固定属性</dt><dd>${esc(chipText(chipFlat(info)))}</dd></dl>`;
    showModal(`<h3 data-marina="artifact-preview">${gem?'宝石':'芯片'}详情</h3>
      <section class="pool-detail"><div class="artifact-orbit">${workshopItemIcon(item)}</div>
        <div class="pool-stats"><h4>${esc(item.name.replace(/ Lv\..*$/,''))}</h4><b>Lv.${info.level}　${info.rank}阶</b>${details}</div>${back}</section>`);
  }
}
function openAstralRates(){
  if(!requireGame())return;
  const pool=drawPoolState().id,curios=pool==='curios',chips=pool==='chips';
  if(!['gems','chips','curios'].includes(pool))return;
  const rules=curios?curioRules():Store.profile?.artifact_grades;if(!rules)return;
  const qualities=rules.qualities.filter(q=>q.weight>0);
  const selected=qualities.some(q=>q.id===drawPoolState().quality)?drawPoolState().quality:qualities.find(q=>q.id==='purple')?.id||qualities[0]?.id;
  drawPoolState().quality=selected;
  const items=curios?Object.entries(rules.templates).map(([id,t])=>{const preview=astralCurioPreview(id,selected);return {id,name:`${rules.qualities[preview.grade].name}·${t.name}`,effect:`${CURIO_KINDS[t.kind]} · ${curioFormatStats(curioBonuses(preview).flat,false)}`,preview};}):artifactPoolItems(pool,selected);

  const name=curios?'奇物':chips?'芯片':'宝石',title=curios?'奇物召唤':chips?'芯片矩阵':'宝石星匣';
  const grade=qualities.find(q=>q.id===selected);
  const note=curios ? `全馆共 ${items.length} 款，款式与品质分别随机决定。直接抽取最高绯红。绯红达到 150 级并满足阶位、同款材料和存根要求后，可依次升为星辉、银河、天启。附榜最高银河，正榜最高天启。每次消耗 1 张寄存券或 ${rules.token_cost} 代币。`
    : `宝石、芯片各享每日 1 次免费单抽，北京时间 00:00 重置。付费召唤不影响免费次数，每抽 ${workshopRules().draw_token} 代币。新增系列只出白、绿、蓝、紫，高品质只出基础系列。`;
  const icon = item => curios ? curioItemIcon(item.preview) : workshopItemIcon(item);
  showModal(`<h3 data-marina="artifact-pool">${title} · 概率与奖池</h3><section class="artifact-pool">
    <header><div>${items.length?icon(items[0]):''}<span>${name}<strong>80<small>%</small></strong></span></div>
      <div><img src="assets/ui/items/${curios?'curio':chips?'chip':'gem'}_xp.webp" alt=""><span>强化石<strong>20<small>%</small></strong></span></div><b>初级 14% · 中级 5% · 高级 1%</b></header>
    <nav aria-label="获得${name}时的条件品质概率">${qualities.map(q=>`<button type="button" data-astral-quality="${q.id}" style="--tone:${ITEM_QUALITY_COLORS[q.id]}" onclick="selectAstralRateQuality('${q.id}')" aria-pressed="${q.id===selected}">${esc(q.name)} ${q.weight/100}%</button>`).join('')}</nav>
    <h4>${esc(grade.name)}${name} · 每种 1/${items.length}</h4>
    <div class="rules-catalog">${items.map(item=>`<article data-artifact-quality="${esc(selected)}"><button type="button" class="rules-catalog-item" data-astral-item="${esc(item.id)}" onclick="openAstralCatalogItem(this.dataset.astralItem)" title="${esc(item.name+' · '+item.effect)}">
      ${icon(item)}<span class="treasury-sr">${esc(item.name)}</span><b>${esc(curios?rules.templates[item.id].name:item.effect)}</b></button></article>`).join('')}</div>
    <footer class="pool-foot"><span>筛选仅供预览 · 不影响召唤</span><details><summary>召唤说明</summary><p>${esc(note)}券足够整批时使用券，否则整批使用代币，券不会减少。</p></details></footer></section>`);
}
