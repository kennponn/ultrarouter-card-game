// Display and intent helpers only. Inventory and rewards always come from Store.
function reformUI() { return !!Store.profile?.artifact_grades?.experience; }
function artifactXPNeed(level) { return level >= 150 ? 0 : 40+12*(level-1)+2*(level-1)**2; }
function reformBreakSteps(own) {
  const t=trainingCard(own);
  return t.grade < 6 ? 0 : trainingRules().grades.slice(6,t.grade).reduce((n,g)=>n+g.max_plus+1,t.plus);
}
function reformGearFlat(stat,slot,level) {
  let base=slot.flat_base || 0, step=slot.flat_step || 0;
  if(slot.stat === "signature") {
    if(stat === "hp") [base,step]=[160,32];
    if(stat === "def") [base,step]=[16,3];
    if(stat === "spd") [base,step]=[2,1];
  }
  return stat === "spd" ? base+Math.floor(level/5) : base+step*level+Math.floor(step*level*level/100);
}
function reformGearStats(id,own) {
  const flat={hp:0,atk:0,def:0,spd:0};
  for(const slot of Store.profile?.equipment?.slots || []) {
    const stat=slot.stat === "signature" ? cultivationRules().weapons[id].stat : slot.stat;
    const level=(slot.id === "weapon" ? own.weapon_level : own.equipment?.[slot.id]?.level) || 0;
    if(Object.hasOwn(flat,stat)) flat[stat]+=reformGearFlat(stat,slot,level);
  }
  return flat;
}
function artifactRankStat(item) {
  const stat=({ruby:"atk",edge:"atk",jade:"hp",tempo:"hp",sapphire:"def",aegis:"def",wind:"spd",amethyst:"cr"})[item.family];
  return {stat,value:(item.rank-1)/(stat === "spd" ? 4 : 1)};
}
function artifactFeedSelection(tab) {
  const prefix=tab === "gems" ? "gem_xp_" : "chip_xp_";
  const {select,input}=artifactFeedControlsDOM(tab);
  const id=select?.value || artifactFeedOptions(tab).find(o=>o.count>0)?.id || prefix+1;
  const count=Number(input?.value || 1);
  return artifactFeedOptions(tab).some(option=>option.id===id) && Number.isSafeInteger(count) && count>=1 && count<=10000 ? {[id]:count} : {};
}
function artifactMaterialStock(tab,key) {
	if(tab==='curios')return (curioIdentity(key)?SAVE.curio_inventory?.[key]:SAVE.mats[key])||0;
  const item=artifactIdentity(key);
  return (item ? (tab==='chips'?SAVE.chip_inventory:SAVE.gem_inventory)?.[key] : SAVE.mats[key]) || 0;
}
function artifactMaterialName(key) {
  const i=artifactIdentity(key); if(!i)return Store.profile.items?.items[key]?.name||key;
	if(i.curio)return curioName(i);
  if(i.chip4)return `${chipName(i)} Lv.${i.level} / ${i.rank}阶 / ${i.xp||0}经验`;
  const name=i.gem2?`${gemRules().qualities[i.grade].name}·${gemRules().families[i.family].name}·${gemRules().tendencies[i.tendency].name}`:`${Store.profile.artifact_grades.qualities[i.grade].name}·${Store.profile.items?.items[i.base]?.name||i.base}`;
  return `${name} Lv.${i.level} / ${i.rank}阶 / ${i.xp||0}经验`;
}
function artifactFodderXP(i) {
  if(i.chip4)return chipFodderXP(i);
  let invested=i.xp||0;
  for(let level=1;level<i.level;level++)invested+=i.gem2?gemXPNeed({...i,level}):artifactXPNeed(level);
  return (Store.profile.artifact_grades.experience.fodder?.[i.quality]||0)+Math.floor(invested*7/100);
}
function artifactFeedOptions(tab) {
	if(tab==='curios')return [...Object.entries(curioRules().stones).map(([id,xp])=>({id,xp,count:SAVE.mats[id]||0})),...curioBag().map(v=>({id:v.key,xp:curioFodderXP(v.i),count:v.n}))];
  if(tab==='chips'&&typeof chipRules==='function'&&chipRules()?.enabled)return [...Object.entries(chipRules().stones).map(([id,xp])=>({id,xp,count:SAVE.mats[id]||0})),...Object.entries(SAVE.chip_inventory||{}).filter(([id,n])=>n>0&&artifactIdentity(id)?.chip).map(([id,count])=>({id,count,xp:artifactFodderXP(artifactIdentity(id))}))];
  const gems=tab==='gems',prefix=gems?'gem_xp_':'chip_xp_',rules=gems&&typeof gemRules==='function'&&gemRules()?gemRules().stones:Store.profile.artifact_grades.experience.stones;
  const options=Object.entries(rules).filter(([key])=>key.startsWith(prefix)).map(([id,xp])=>({id,xp,count:SAVE.mats[id]||0}));
  for(const [id,count] of Object.entries((gems?SAVE.gem_inventory:SAVE.chip_inventory)||{})){
    const i=artifactIdentity(id);if(count>0&&i&&i.chip===!gems&&(!gems||typeof gemRules!=='function'||!gemRules()||i.gem2))options.push({id,xp:artifactFodderXP(i),count});
  }
  return options;
}
function artifactFeedOptionsHTML(tab) {
  const options=artifactFeedOptions(tab),selected=options.find(o=>o.count>0)?.id||options[0]?.id;
  return options.map(o=>`<option value="${esc(o.id)}" ${o.id===selected?'selected':''}>${esc(artifactMaterialName(o.id))} · ${o.xp}经验 · 持有${o.count}</option>`).join('');
}
function artifactStepXPNeed(item,level) {
  if(level>=150)return 0;
  if(item?.gem2&&typeof gemXPNeed==='function')return gemXPNeed({...item,level});
  if(item?.chip4&&typeof chipXPNeed==='function')return chipXPNeed({...item,level});
  if(item?.curio&&typeof curioXPNeed==='function')return curioXPNeed({...item,level});
  return artifactXPNeed(level);
}
function artifactFeedControlsDOM(tab) {
  const root=document.querySelector(`[data-feed-bar="${tab}"]`)||document;
  const select=root.querySelector('[data-gem-stone],[data-chip-stone],[data-curio-feed],[data-artifact-stone]');
  const input=root.querySelector('[data-gem-count],[data-chip-amount],[data-curio-count],[data-artifact-count]');
  return {root,select,input};
}
function artifactFeedActiveItem(tab) {
  if(tab==='curios'&&typeof curioContext==='function')return curioContext()?.item||null;
  const view=typeof currentWorkshop==='function'?currentWorkshop():null;
  if(!view)return null;
  if(tab==='chips'&&typeof chipIdentity==='function'&&SAVE?.girls?.[view.id]?.chips?.[view.slot-1]?.startsWith('c4:'))return chipIdentity(SAVE.girls[view.id].chips[view.slot-1]);
  return typeof workshopSlotInfo==='function'?workshopSlotInfo(view)?.equipped?.refine||null:null;
}
function artifactFeedEstimate(tab,item,matId,count) {
  const options=artifactFeedOptions(tab),opt=options.find(o=>o.id===matId)||options[0]||{id:matId,xp:0,count:0};
  const n=Math.max(1,Math.min(10000,Number.isFinite(Number(count))?Math.floor(Number(count)):1));
  const needCurrent=item?artifactStepXPNeed(item,item.level):0;
  if(!item||item.level>=150)return {opt,count:n,gain:0,level:item?.level||150,xp:0,needCurrent:0,needNext:0,xpToLevel:()=>0};
  const xpToLevel=target=>{
    const cap=Math.min(150,Math.max(item.level,target));
    if(cap<=item.level)return 0;
    let need=-(item.xp||0);
    for(let l=item.level;l<cap;l++)need+=artifactStepXPNeed(item,l);
    return Math.max(0,need);
  };
  const gain=opt.xp*n;
  let level=item.level,xp=(item.xp||0)+gain;
  while(level<150){
    const step=artifactStepXPNeed(item,level);
    if(step<=0||xp<step)break;
    xp-=step;level++;
  }
  if(level>=150)xp=0;
  return {opt,count:n,gain,level,xp,needCurrent,needNext:artifactStepXPNeed(item,level),xpToLevel};
}
function artifactFeedTileIcon(tab,id) {
  if(id.endsWith('_xp_bank')&&typeof atelierIcon==='function')return atelierIcon(id,'gold','essence');
  if(tab==='curios'&&typeof curioIdentity==='function'&&curioIdentity(id)&&typeof curioItemIcon==='function')return curioItemIcon(curioIdentity(id));
  const parsed=typeof artifactIdentity==='function'?artifactIdentity(id):null;
  if(parsed&&typeof atelierIcon==='function')return atelierIcon(parsed.base||parsed.family||id,parsed.quality,parsed.chip?'chip':'gem');
  return typeof atelierIcon==='function'?atelierIcon(id):'<i class="ws-glyph">◆</i>';
}
function artifactFeedShortName(id) {
  if(id.endsWith('_xp_bank'))return '经验储备';
  const item=Store.profile?.items?.items?.[id];
  if(item?.name)return item.name.replace(/^(宝石|芯片|奇物)/,'');
  const parsed=typeof artifactIdentity==='function'?artifactIdentity(id):null;
  if(parsed?.curio&&typeof curioRules==='function')return `${curioRules().qualities[parsed.grade].name}·${curioRules().templates[parsed.template].name}`;
  if(parsed?.chip4&&typeof chipName==='function')return chipName(parsed);
  if(parsed?.gem2&&typeof gemRules==='function')return `${gemRules().qualities[parsed.grade].name}·${gemRules().families[parsed.family].name}`;
  return artifactMaterialName(id).split(' ')[0];
}
function artifactFeedBarHTML(tab,item,cfg={}) {
  if (typeof compactArtifactFeedBarHTML === 'function') return compactArtifactFeedBarHTML(tab,item,cfg);
  const options=artifactFeedOptions(tab),selectedId=options.find(o=>o.count>0)?.id||options[0]?.id||'';
  const est=artifactFeedEstimate(tab,item,selectedId,1),full=!item||item.level>=150;
  const curPct=full?100:Math.min(100,Math.round(100*(item.xp||0)/Math.max(1,est.needCurrent)));
  const gainPct=full||!est.opt.count?0:est.level>item.level?100-curPct:Math.min(100-curPct,Math.round(100*est.gain/Math.max(1,est.needCurrent)));
  const tiles=options.filter(o=>!artifactIdentity(o.id)||o.count>0),stock=est.opt.count,max=Math.min(10000,stock),minimum=stock?1:0;
  const disabled=full||!stock;
  return `<div class="art-feed-box" data-feed-bar="${tab}">
    <div class="art-feed-head">
      <div class="art-feed-lv"><strong>Lv.${item?.level||1}</strong><small>/ 150</small><span class="art-feed-proj" data-feed-proj>${full?'已满级':!stock?'暂无可用材料':est.level>item.level?`预计 → Lv.${est.level} (+${est.level-item.level})`:`单次 +${est.gain.toLocaleString()} 经验`}</span></div>
      <span class="art-feed-xp" data-feed-xp-text>${full?'MAX':`${(item.xp||0).toLocaleString()} / ${est.needCurrent.toLocaleString()} 经验`}</span>
    </div>
    <div class="art-xp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${full?1:est.needCurrent}" aria-valuenow="${full?1:item.xp||0}">
      <i class="art-xp-fill" style="width:${curPct}%"></i>
      <i class="art-xp-gain" data-feed-gain-bar style="left:${curPct}%;width:${gainPct}%"></i>
    </div>
    <button type="button" class="art-feed-current" ${cfg.selectAttr||''} value="${esc(selectedId)}" aria-expanded="true" aria-controls="artifact-feed-choices-${tab}" onclick="toggleArtifactFeedChoices('${tab}')"><span data-feed-current-name>当前：${esc(selectedId?artifactFeedShortName(selectedId):'暂无升级材料')}</span><small data-feed-toggle-label>收起材料</small></button>
    <div id="artifact-feed-choices-${tab}" class="art-feed-strip" data-feed-choices role="group" aria-label="选择升级材料">${tiles.map(o=>`<button type="button" class="art-feed-tile ${o.count>0?'has-stock':'is-empty'} ${o.id===selectedId?'is-selected':''}" data-feed-tile="${esc(o.id)}" aria-pressed="${o.id===selectedId}" onclick="pickArtifactFeedTile('${tab}',this.dataset.feedTile)" ${full||!o.count?'disabled':''}><span class="art-tile-icon">${artifactFeedTileIcon(tab,o.id)}<em>×${o.count.toLocaleString()}</em></span><b>${esc(artifactFeedShortName(o.id))}</b><small>+${o.xp.toLocaleString()} EXP</small></button>`).join('')}</div>
    <div class="art-feed-form">
      <label class="art-feed-slider" for="artifact-feed-count-${tab}"><span>选入数量 <output data-feed-count-output for="artifact-feed-count-${tab}">×${minimum}</output></span><input id="artifact-feed-count-${tab}" ${cfg.inputAttr||''} type="range" min="${minimum}" max="${max}" step="1" value="${minimum}" aria-valuetext="选入 ${minimum} 件，持有 ${stock} 件" oninput="syncArtifactFeedBar('${tab}')" ${disabled?'disabled':''}></label>
      <div class="art-feed-stepper">
        ${[-10,-1,1,10].map(delta=>`<button type="button" class="art-step-btn" data-feed-delta="${delta}" aria-label="${delta>0?'增加':'减少'}${Math.abs(delta)}份材料" onclick="stepArtifactFeed('${tab}',${delta})" ${disabled||delta<0||max===1?'disabled':''}>${delta>0?'+':''}${delta}</button>`).join('')}
      </div>
    </div>
    <div class="art-feed-presets">
      <div class="art-preset-group" role="group" aria-label="快捷等级配平">
        <button type="button" class="art-preset-btn" onclick="presetArtifactFeed('${tab}',1)" ${disabled?'disabled':''}>升1级</button>
        <button type="button" class="art-preset-btn" onclick="presetArtifactFeed('${tab}',5)" ${disabled?'disabled':''}>升5级</button>
        <button type="button" class="art-preset-btn" onclick="presetArtifactFeed('${tab}',10)" ${disabled?'disabled':''}>升10级</button>
        <button type="button" class="art-preset-btn is-accent" onclick="presetArtifactFeed('${tab}',150)" ${disabled?'disabled':''}>满级/最大</button>
      </div>
      <div class="art-feed-submit">${cfg.submitHtml||''}</div>
    </div>
    ${cfg.hint?`<small class="art-feed-hint">${esc(cfg.hint)}</small>`:''}
  </div>`;
}
function toggleArtifactFeedChoices(tab) {
  const {root,select}=artifactFeedControlsDOM(tab),choices=root.querySelector('[data-feed-choices]');
  if(!select||!choices)return;
  choices.hidden=!choices.hidden;
  select.setAttribute('aria-expanded',String(!choices.hidden));
  const label=select.querySelector('[data-feed-toggle-label]');
  if(label)label.textContent=choices.hidden?'选择材料':'收起材料';
}
function syncArtifactFeedBar(tab) {
  const {root,select,input}=artifactFeedControlsDOM(tab);
  if(!select||!input)return;
  const option=artifactFeedOptions(tab).find(entry=>entry.id===select.value),item=artifactFeedActiveItem(tab);
  if(!option)return;
  input.min=String(option.count?1:0);
  input.max=String(Math.min(10000,option.count));
  input.value=String(option.count?Math.max(1,Math.min(Number(input.max),Number(input.value)||1)):0);
  input.disabled=!option.count||!item||item.level>=150;
  input.setAttribute('aria-valuetext',`选入 ${input.value} 件，持有 ${option.count} 件`);
  const est=artifactFeedEstimate(tab,item,select.value,input.value),count=root.querySelector('[data-feed-count-output]'),name=root.querySelector('[data-feed-current-name]');
  if(count)count.textContent=`×${Number(input.value).toLocaleString()}`;
  if(name)name.textContent=`当前：${artifactFeedShortName(select.value)}`;
  for(const button of root.querySelectorAll('[data-feed-delta]'))button.disabled=input.disabled||(Number(button.dataset.feedDelta)<0?Number(input.value)<=1:Number(input.value)>=Number(input.max));
  for(const button of root.querySelectorAll('.art-preset-btn'))button.disabled=input.disabled;
  for(const btn of root.querySelectorAll('[data-feed-tile]')){
    const active=btn.dataset.feedTile===select.value;
    btn.classList.toggle('is-selected',active);
    btn.setAttribute('aria-pressed',String(active));
  }
  const proj=root.querySelector('[data-feed-proj]'),xpText=root.querySelector('[data-feed-xp-text]'),gainBar=root.querySelector('[data-feed-gain-bar]');
  if(item&&item.level<150){
    const curPct=Math.min(100,Math.round(100*(item.xp||0)/Math.max(1,est.needCurrent)));
    const gainPct=!option.count?0:est.level>item.level?100-curPct:Math.min(100-curPct,Math.round(100*est.gain/Math.max(1,est.needCurrent)));
    if(proj)proj.textContent=!option.count?'暂无可用材料':est.level>item.level?`预计 → Lv.${est.level} (+${est.level-item.level}) · +${est.gain.toLocaleString()} EXP`:`预计 +${est.gain.toLocaleString()} EXP${est.opt.count<est.count?'（库存不足）':''}`;
    if(xpText)xpText.textContent=`${(item.xp||0).toLocaleString()} / ${est.needCurrent.toLocaleString()} 经验（持有 ${est.opt.count.toLocaleString()}）`;
    if(gainBar){gainBar.style.left=`${curPct}%`;gainBar.style.width=`${gainPct}%`;}
  }
  if(typeof refreshArtifactFeedButtons==='function')refreshArtifactFeedButtons();
}
function pickArtifactFeedTile(tab,matId) {
  const {select,input}=artifactFeedControlsDOM(tab);
  if(!select||!artifactFeedOptions(tab).some(option=>option.id===matId&&option.count>0))return;
  select.value=matId;
  if(input){
    const stock=artifactMaterialStock(tab,matId);
    const cur=Number(input.value)||1;
    input.min='1';
    input.max=String(Math.max(1,Math.min(10000,stock)));
    input.value=String(Math.max(1,Math.min(10000,stock>0?Math.min(cur,stock):1)));
  }
  syncArtifactFeedBar(tab);
}
function stepArtifactFeed(tab,delta) {
  const {select,input}=artifactFeedControlsDOM(tab);
  if(!select||!input||input.disabled||![-10,-1,1,10].includes(delta))return;
  const stock=artifactMaterialStock(tab,select.value),max=stock>0?Math.min(10000,stock):10000;
  const next=Math.max(1,Math.min(max,(Number(input.value)||1)+delta));
  input.value=String(next);
  syncArtifactFeedBar(tab);
}
function presetArtifactFeed(tab,levelDelta) {
  const {select,input}=artifactFeedControlsDOM(tab),item=artifactFeedActiveItem(tab);
  if(!select||!input||input.disabled||!item||item.level>=150||![1,5,10,150].includes(levelDelta))return;
  const est=artifactFeedEstimate(tab,item,select.value,1);
  if(!est.opt?.xp)return;
  const target=levelDelta>=150?150:Math.min(150,item.level+levelDelta);
  const needXP=est.xpToLevel(target);
  const stock=est.opt.count,cap=stock>0?Math.min(10000,stock):1;
  const needed=Math.max(1,Math.ceil(needXP/est.opt.xp));
  input.value=String(Math.min(cap,needed));
  syncArtifactFeedBar(tab);
}
function artifactRankCandidates(tab,item) {
	if(tab==='curios')return curioBag().filter(v=>v.i.template===item.template&&v.i.quality===item.quality).sort((a,b)=>a.i.rank-b.i.rank||a.i.level-b.i.level||a.i.xp-b.i.xp||a.key.localeCompare(b.key));
  return Object.entries((tab==='chips'?SAVE.chip_inventory:SAVE.gem_inventory)||{}).map(([key,n])=>({key,n,i:artifactIdentity(key)})).filter(v=>v.n>0&&v.i&&v.i.chip===(tab==='chips')&&!!v.i.chip4===!!item.chip4&&!!v.i.gem2===!!item.gem2&&v.i.base===item.base&&v.i.quality===item.quality&&(!item.gem2||v.i.tendency===item.tendency)).sort((a,b)=>a.i.rank-b.i.rank||a.i.level-b.i.level||(a.i.xp||0)-(b.i.xp||0)||a.key.localeCompare(b.key));
}
function validArtifactRankMaterials(tab,item,count,materials,complete=true) {
  if(!count||!materials)return null;
  const candidates=new Map(artifactRankCandidates(tab,item).map(v=>[v.key,v.n])),result={};let total=0;
  for(const [key,n] of Object.entries(materials)){
    if(!Number.isSafeInteger(n)||n<0||n>(candidates.get(key)||0))return null;
    if(n){result[key]=n;total+=n;}
  }
  return total<=count&&(!complete||total===count)?result:null;
}
function artifactRankDraft(tab,item,count) {
  const view=currentWorkshop(),draft=view?.rankMaterials;
  if(view?.tab!==tab||draft?.target!==artifactProgressKey(item)||draft.slot!==view.slot||draft.count!==count)return {};
  // A refreshed balance never silently substitutes another physical copy.
  return validArtifactRankMaterials(tab,item,count,draft.materials,false)||{};
}
function artifactRankSelection(tab,item,count) {
  return validArtifactRankMaterials(tab,item,count,artifactRankDraft(tab,item,count));
}
function artifactRankSlotContents(tab,item,count) {
  const chosen=artifactRankDraft(tab,item,count),total=Object.values(chosen).reduce((sum,n)=>sum+n,0);
  return `<span class="rank-slot-mark" aria-hidden="true">${total?'◆':'＋'}</span><span><b>${total?'已放入升阶材料':'点击选择升阶材料'}</b><small>${total} / ${count} 件${total?' · 点击更换':' · 同款副本'}</small>${Object.entries(chosen).map(([key,n])=>`<small>${esc(artifactMaterialName(key))} ×${n}</small>`).join('')}</span>`;
}
function artifactRankPicker(tab,item,count) {
  const avail=artifactRankCandidates(tab,item).reduce((sum,v)=>sum+v.n,0),chosen=Object.values(artifactRankDraft(tab,item,count)).reduce((sum,n)=>sum+n,0);
  return `<section class="rank-material-panel" data-rank-target="${esc(artifactProgressKey(item))}"><div class="art-rank-head"><h5>升阶材料 <small>可用同款 ${avail} / 需 ${count} 件</small></h5><div class="art-rank-quick"><button type="button" class="art-chip-btn" data-rank-autofill onclick="autoFillArtifactRank()" ${avail<count?'disabled':''}>⚡ 一键选入</button>${chosen?`<button type="button" class="art-chip-btn is-ghost" onclick="clearArtifactRankDraft()">清空</button>`:''}</div></div><button type="button" class="rank-material-slot ${chosen===count?'is-ready':''}" data-rank-open aria-haspopup="dialog" onclick="openArtifactRankPicker()">${artifactRankSlotContents(tab,item,count)}</button><p>只显示背包中的同款副本；等级、阶位不限，一键选入优先消耗未培养低阶副本。</p></section>`;
}
function autoFillArtifactRank() {
  const ctx=artifactRankContext();if(!ctx)return;
  const candidates=artifactRankCandidates(ctx.view.tab,ctx.item),materials={};
  let left=ctx.count;
  for(const c of candidates){
    if(left<=0)break;
    const take=Math.min(left,c.n);
    if(take>0){materials[c.key]=take;left-=take;}
  }
  if(left>0){if(typeof toast==='function')toast(`同款副本不足，还差 ${left} 件`);return;}
  ctx.view.rankMaterials={target:ctx.target,slot:ctx.view.slot,count:ctx.count,materials};
  if(typeof paintWorkshop==='function'&&document.querySelector('#modal-mask:not(.hidden) .hero-workshop'))paintWorkshop('[data-rank-open]');
  else refreshArtifactRankSlot();
}
function clearArtifactRankDraft() {
  const ctx=artifactRankContext();if(!ctx)return;
  delete ctx.view.rankMaterials;
  if(typeof paintWorkshop==='function'&&document.querySelector('#modal-mask:not(.hidden) .hero-workshop'))paintWorkshop('[data-rank-open]');
  else refreshArtifactRankSlot();
}
function artifactRankContext() {
	if(typeof curioContext==='function'){const ctx=curioContext();if(ctx?.item&&ctx.item.rank<60)return {...ctx,count:curioRankCost(ctx.item)};}
  const view=currentWorkshop();if(!view||!['gems','chips'].includes(view.tab))return null;
  const info=workshopSlotInfo(view),item=info.equipped?.refine;
  if(!info.open||info.locked||!item?.quality||item.rank>=60)return null;
  const count=item.chip4?chipRankCost(item):item.gem2?gemRankCost(item):Store.profile.artifact_grades.rank_rivets[item.rank-1];
  return {view,item,count,target:info.equipped.id};
}
function activeArtifactRankPicker() {
  const dialog=document.querySelector('dialog[data-rank-picker]'),ctx=artifactRankContext();
  return dialog&&ctx&&dialog.dataset.epoch===String(Store.sessionEpoch)&&dialog.dataset.rankPicker===ctx.view.id&&dialog.dataset.tab===ctx.view.tab&&dialog.dataset.slot===String(ctx.view.slot)&&dialog.dataset.target===ctx.target?{...ctx,dialog}:null;
}
function closeArtifactRankPicker() {
  document.querySelectorAll('dialog[data-rank-picker]').forEach(dialog=>{const opener=dialog.parentElement?.querySelector('[data-rank-open]');if(typeof dialog.close==='function')dialog.close();dialog.remove();opener?.focus({preventScroll:true});});
}
function openArtifactRankPicker() {
  const ctx=artifactRankContext();if(!ctx)return;
  if(activeArtifactRankPicker())return;
  closeArtifactRankPicker();
  const {view,item,count,target}=ctx,pane=[...document.querySelectorAll('[data-rank-target]')].find(node=>node.dataset.rankTarget===target);
  if(!pane)return;
  const candidates=artifactRankCandidates(view.tab,item),chosen=artifactRankDraft(view.tab,item,count),dialog=document.createElement('dialog');
  Object.assign(dialog.dataset,{rankPicker:view.id,epoch:String(Store.sessionEpoch),tab:view.tab,slot:String(view.slot),target});
  dialog.className='xp-picker rank-material-picker';dialog.setAttribute('aria-labelledby','rank-picker-title');
  dialog.innerHTML=`<header><div><small>升阶 · 同款副本</small><h4 id="rank-picker-title">选择升阶材料</h4></div><button type="button" class="ws-command" data-rank-close aria-label="关闭升阶材料选择">关闭</button></header><p>本次需要 ${count} 件。等级和阶位不限，已装备的物品不显示。</p><div class="rank-material-list">${candidates.length?candidates.map((v,index)=>`<div class="rank-material-row"><button type="button" class="rank-material-choice" data-rank-pick="${index}"><b>${esc(artifactMaterialName(v.key))}</b><small>可用 ${v.n} 件 · 点击选入</small></button><label for="rank-material-${index}">数量<input id="rank-material-${index}" type="number" min="0" max="${Math.min(count,v.n)}" step="1" inputmode="numeric" value="${chosen[v.key]||0}" data-artifact-rank-material="${esc(v.key)}"></label></div>`).join(''):'<p class="rank-material-empty" role="status">暂时没有</p>'}</div><output data-rank-preview aria-live="polite"></output><div class="rank-picker-actions"><button type="button" class="ws-command" data-rank-clear>清空选择</button><button type="button" class="ws-command" data-rank-apply>放入材料</button></div><small>放入材料后，点击培养页的升阶按钮才会消耗。</small>`;
  pane.append(dialog);
  dialog.addEventListener('close',()=>{dialog.remove();pane.querySelector('[data-rank-open]')?.focus({preventScroll:true});},{once:true});
  dialog.querySelector('[data-rank-close]').onclick=closeArtifactRankPicker;
  const inputs=[...dialog.querySelectorAll('[data-artifact-rank-material]')];
  for(const input of inputs)input.oninput=refreshArtifactRankPreview;
  for(const button of dialog.querySelectorAll('[data-rank-pick]'))button.onclick=()=>{
    if(!activeArtifactRankPicker()){closeArtifactRankPicker();return;}
    const input=inputs[Number(button.dataset.rankPick)],current=Number(input.value)||0,others=inputs.filter(i=>i!==input).reduce((sum,i)=>sum+(Number(i.value)||0),0);
    input.value=String(current?0:Math.min(Number(input.max),Math.max(0,count-others)));
    refreshArtifactRankPreview();
  };
  dialog.querySelector('[data-rank-clear]').onclick=()=>{for(const input of inputs)input.value='0';refreshArtifactRankPreview();};
  dialog.querySelector('[data-rank-apply]').onclick=applyArtifactRankMaterials;
  if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
  refreshArtifactRankPreview();
}
function selectedArtifactRankMaterials(ctx) {
  const materials={};
  for(const input of ctx.dialog.querySelectorAll('[data-artifact-rank-material]')){
    const n=Number(input.value);if(!Number.isSafeInteger(n)||n<0)return null;
    if(n)materials[input.dataset.artifactRankMaterial]=n;
  }
  return validArtifactRankMaterials(ctx.view.tab,ctx.item,ctx.count,materials,false);
}
function refreshArtifactRankPreview() {
  const ctx=activeArtifactRankPicker();if(!ctx){closeArtifactRankPicker();return;}
  const selected=selectedArtifactRankMaterials(ctx),total=selected?Object.values(selected).reduce((sum,n)=>sum+n,0):0;
  ctx.dialog.querySelector('[data-rank-preview]').textContent=selected?`已选 ${total} / ${ctx.count} 件${total<ctx.count?`，还需 ${ctx.count-total} 件`:''}`:'数量超过需要或可用库存，请重新选择。';
  ctx.dialog.querySelector('[data-rank-apply]').disabled=!selected;
  for(const button of ctx.dialog.querySelectorAll('[data-rank-pick]')){
    const input=ctx.dialog.querySelector(`#rank-material-${button.dataset.rankPick}`);button.setAttribute('aria-pressed',String(Number(input.value)>0));
  }
}
function applyArtifactRankMaterials() {
  const ctx=activeArtifactRankPicker();if(!ctx){closeArtifactRankPicker();return;}
  const materials=selectedArtifactRankMaterials(ctx);if(!materials){refreshArtifactRankPreview();return;}
  ctx.view.rankMaterials={target:ctx.target,slot:ctx.view.slot,count:ctx.count,materials};
  closeArtifactRankPicker();refreshArtifactRankSlot();
}
function refreshArtifactRankSlot() {
  const ctx=artifactRankContext();if(!ctx)return;
  const ready=!!artifactRankSelection(ctx.view.tab,ctx.item,ctx.count);
  for(const pane of document.querySelectorAll('[data-rank-target]'))if(pane.dataset.rankTarget===ctx.target)pane.querySelector('[data-rank-open]').innerHTML=artifactRankSlotContents(ctx.view.tab,ctx.item,ctx.count);
  for(const button of document.querySelectorAll('[data-workshop-action$="_rank"],[data-gem-rank],[data-chip-rank],[data-curio-rank]'))button.disabled=!ready;
}
function confirmArtifactMaterials(materials,verb) {
  return window.confirm(`确认${verb}？\n${Object.entries(materials).map(([key,n])=>`${artifactMaterialName(key)} ×${n}`).join('\n')}\n升阶材料的培养不继承；升级吞噬获得基础经验和已投入经验的7%（向下取整），阶位不转为经验。`);
}
function powerDetailsPanel(id) {
  const rating=SAVE.card_power?.[id];if(!rating)return "";
  return `<details class="ws-paper"><summary>综合战力 ${rating.total.toLocaleString()} · 计算明细</summary><p>以培养后的最终战斗属性计分，突破、星级和装备等级不再重复加分。单卡展示不含编队阵型加成。</p><dl>${Object.entries({offense:"输出",survival:"生存",initiative:"先手",utility:"辅助效果"}).map(([key,label])=>`<dt>${label}</dt><dd>${rating[key].toLocaleString()}</dd>`).join('')}</dl><p>六维：${Object.entries({hp:"生命",atk:"物攻",def:"物防",spAtk:"特攻",spDef:"特防",spd:"速度"}).map(([key,label])=>`${label} ${rating.stats[key]}`).join(' · ')}</p><small>标准评估采用主攻击通道80%／副通道20%、来伤物理／特殊各50%，速度只提供有上限的先手价值。克制、选目标与阵容配合仍影响胜负。</small></details>`;
}
function artifactReformReadout(view,info) {
  const item=info.equipped.refine, grades=Store.profile.artifact_grades, prices=artifactPrices(view.tab,item);
  const xp=item.xp || 0, need=artifactXPNeed(item.level), next=artifactGradeStats({...item,level:Math.min(150,item.level+1)},item.spec);
  const rank=artifactRankStat(item), rankNext=artifactRankStat({...item,rank:Math.min(60,item.rank+1)});
  return `<section class="refine-readout ws-grade-readout" data-refinement="${info.equipped.id}"><h4>单件培养 · Lv.${item.level}/150 · ${item.rank}/60阶</h4>
    <p>仅可投入${view.tab==='gems'?'宝石及万能宝石强化石':'芯片及万能芯片强化石'}升级，不接受其他种类的装备或强化石。</p>
    <p>等级提升基础${WORKSHOP_STATS[item.spec.stat]}：${item.value} → ${next.value}</p>
    ${need ? artifactFeedBarHTML(view.tab,item,{selectAttr:'data-artifact-stone',inputAttr:'data-artifact-count'}) : `<label>经验 ${xp}/已满级<progress max="1" value="1"></progress></label>`}
    <p>升阶额外${WORKSHOP_STATS[rank.stat]}：+${rank.value}% → +${rankNext.value}%</p>
    ${prices.rank ? artifactRankPicker(view.tab,item,grades.rank_rivets[item.rank-1]) : '<p>已达最高阶</p>'}
    ${workshopGradeEffects(item)}<small>卸下与重生保留经验和阶位；强化石与升阶副本不会重复返还。锁定芯片需先解锁。</small></section>`;
}
function refreshArtifactFeedButtons() {
  const view=currentWorkshop();if(!view||!["gems","chips"].includes(view.tab))return;
  const selected=artifactFeedSelection(view.tab), info=workshopSlotInfo(view);
  for(const button of document.querySelectorAll('[data-workshop-action]')) {
    if(/_(level|refine)$/.test(button.dataset.workshopAction)) button.disabled=!info.open || info.locked || (info.equipped?.refine?.level || 0)>=150 || !Object.keys(selected).length || Object.entries(selected).some(([id,n])=>artifactMaterialStock(view.tab,id)<n);
  }
}

const modeSquadUI={selection:{},busy:false,touch:null};
function modeSquadIds(mode) { return SAVE.mode_squads?.[mode] || SAVE.squad || []; }
function adventureMemberAlive(id) { return SAVE.daily?.adventure?.crew?.[id]?.hp !== 0; }
function adventureFormationPanel() {
  const ids=modeSquadIds('adventure'),selected=modeSquadUI.selection.adventure,day=SAVE.daily?.adventure;
  const key=`${Store.sessionEpoch}:${SAVE.daily?.date}:${day?.round||0}`;
  if(modeSquadUI.adventureOrigin?.key!==key)modeSquadUI.adventureOrigin={key,ids:[...ids]};
  const unit=id=>{
    const girl=GIRLS.find(g=>g.id===id),own=SAVE.girls[id],health=day?.crew?.[id];if(!girl||!own)return '';
    const hp=health?Math.max(0,Math.ceil(100*health.hp/Math.max(1,health.max_hp))):100;
    return `<span class="adv-unit ${hp?'':'is-down'}" data-id="${id}"><img src="${esc(girl.img)}" alt=""><b>${esc(girl.name)}</b><small>Lv.${own.level} · ${hp}%</small><progress max="100" value="${hp}" aria-label="${esc(girl.name)}剩余生命"></progress><span class="adv-state">${hp?'':'已退场'}</span></span>`;
  };
  const row=start=>`<div class="adv-slots">${Array.from({length:3},(_,n)=>{const i=start+n,id=ids[i];return `<button type="button" class="adv-slot ${id?'':'is-empty'}" data-mode-slot="${i}" data-zone="${i<3?'front':'back'}" data-empty="空位" aria-label="${i<3?'前排':'后排'} ${i%3+1}：${id?esc(GIRLS.find(g=>g.id===id)?.name||id):'空位'}" aria-pressed="${selected===i}" draggable="${!!id}" ${modeSquadUI.busy?'disabled':''} onclick="selectModeSquadSlot('adventure',${i})">${id?unit(id):''}</button>`;}).join('')}</div>`;
  const reserves=GIRLS.filter(g=>SAVE.girls[g.id]?.star&&!ids.includes(g.id));
  return `<section class="mode-formation adv-formation" data-mode-formation="adventure"><header class="adv-crew-head"><h3>出战编队</h3><div class="adv-crew-tools"><button type="button" class="adv-button" onclick="autofillAdventureFormation()" ${modeSquadUI.busy?'disabled':''}>一键补位</button><button type="button" class="adv-button" onclick="resetAdventureFormation()" ${modeSquadUI.busy?'disabled':''}>还原</button></div></header><p class="adv-crew-msg" role="status" aria-live="polite">${modeSquadUI.busy?'正在保存编队…':'点选伙伴后再点另一阵位可换位，也可拖动。选中阵位后点击替补可换人。'}</p><div class="adv-row-head"><span>前排</span><small>优先承受攻击</small></div>${row(0)}<div class="adv-row-head"><span>后排</span><small>输出与支援</small></div>${row(3)}<div class="adv-row-head"><span>替补席</span><small>${reserves.length} 位伙伴</small></div><div class="adv-bench">${reserves.map(g=>`<button type="button" class="adv-slot" data-zone="bench" data-mode-reserve="${g.id}" draggable="${adventureMemberAlive(g.id)}" aria-label="替换为${esc(g.name)}${adventureMemberAlive(g.id)?'':'（本轮已退场）'}" ${modeSquadUI.busy||!adventureMemberAlive(g.id)?'disabled':''} onclick="setModeSquadCard('adventure','${g.id}')">${unit(g.id)}</button>`).join('')||'<p class="adv-crew-note">暂无替补伙伴</p>'}</div><button type="button" class="adv-button" onclick="setModeSquadCard('adventure','')" ${modeSquadUI.busy||!ids[selected]||ids.length<=1?'disabled':''}>选中伙伴下阵</button><p class="adv-crew-note">伙伴继承战后生命与怒气，倒下后本轮不能重新上阵。调整经保存后生效；还原恢复进入本轮页面时的编队。</p></section>`;
}
function dropAdventureMember(event,index) {
  event.preventDefault();if(modeSquadUI.busy)return;
  const [kind,value]=event.dataTransfer.getData('text/plain').split(':');
  if(kind==='slot')return swapModeSquad('adventure',Number(value),index);
  if(kind==='card'){modeSquadUI.selection.adventure=index;return setModeSquadCard('adventure',value);}
}
function autofillAdventureFormation() {
  const ids=modeSquadIds('adventure').filter(id=>SAVE.girls[id]?.star&&adventureMemberAlive(id));
  const reserves=GIRLS.filter(g=>SAVE.girls[g.id]?.star&&adventureMemberAlive(g.id)&&!ids.includes(g.id)).sort((a,b)=>powerOf(b.id)-powerOf(a.id));
  return saveModeSquad('adventure',[...ids,...reserves.map(g=>g.id)].slice(0,6));
}
function resetAdventureFormation() {
  const origin=modeSquadUI.adventureOrigin,key=`${Store.sessionEpoch}:${SAVE.daily?.date}:${SAVE.daily?.adventure?.round||0}`;
  if(!origin||origin.key!==key)return;
  if(origin.ids.some(id=>!SAVE.girls[id]?.star||!adventureMemberAlive(id)))return toast('原编队中有伙伴已退场，请选择存活替补');
  return saveModeSquad('adventure',[...origin.ids]);
}
function modeSquadPanel(mode) {
  if(mode==='adventure')return adventureFormationPanel();
  const ids=modeSquadIds(mode), selected=modeSquadUI.selection[mode];
  return `<section class="mode-formation" data-mode-formation="${mode}"><h4>本活动编队 <small>默认主编队 · 调整后独立保存</small></h4><div class="mode-slots">${Array.from({length:6},(_,i)=>{const girl=GIRLS.find(g=>g.id===ids[i]);return `<button type="button" draggable="${!!girl}" data-mode-slot="${i}" aria-pressed="${selected===i}" ${modeSquadUI.busy ? "disabled" : ""} onclick="selectModeSquadSlot('${mode}',${i})">${girl ? `<img src="${esc(girl.img)}" alt=""><span>${esc(girl.name)}</span>` : "空位"}<small>${i<3?"前排":"后排"} ${i+1}</small></button>`}).join("")}</div><details><summary>替换伙伴／下阵（先选择上方阵位）</summary><div class="mode-reserves" data-formation-bench="mode">${GIRLS.filter(g=>SAVE.girls[g.id]?.star).map(g=>`<button type="button" draggable="true" data-mode-reserve="${g.id}" onclick="setModeSquadCard('${mode}','${g.id}')" ${modeSquadUI.busy ? "disabled" : ""}>${esc(g.name)}</button>`).join("")}<button type="button" onclick="setModeSquadCard('${mode}','')">选中伙伴下阵</button></div></details><p>拖动换位，也可先后点击两个阵位。${modeSquadUI.busy?"正在保存…":""}</p></section>`;
}
function repaintModeSquad(mode) {
  document.querySelectorAll(`[data-mode-formation="${mode}"]`).forEach(el=>{el.outerHTML=modeSquadPanel(mode)});
}
function selectModeSquadSlot(mode,i) {
  if(modeSquadUI.busy||!Number.isInteger(i)||i<0||i>=6)return;
  const previous=modeSquadUI.selection[mode];
  if(Number.isInteger(previous) && previous!==i) { delete modeSquadUI.selection[mode];return swapModeSquad(mode,previous,i); }
  modeSquadUI.selection[mode]=previous===i ? undefined : i;repaintModeSquad(mode);
}
function finishModeTouch(event,mode) {
  const start=modeSquadUI.touch;modeSquadUI.touch=null;
  if(event.pointerType!=="touch" || !start || Math.hypot(event.clientX-start.x,event.clientY-start.y)<12)return;
  const end=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-mode-slot]');
  if(end?.closest('[data-mode-formation]')?.dataset.modeFormation===mode) { event.preventDefault();swapModeSquad(mode,start.slot,Number(end.dataset.modeSlot)); }
}
async function saveModeSquad(mode,ids) {
  if(!Store.ready() || modeSquadUI.busy || !ids.length || ids.length>6 || ids.some(id=>!SAVE.girls[id]?.star) || new Set(ids).size!==ids.length || ids.join(",")===modeSquadIds(mode).join(","))return;
  const launch = mode === 'voyage' ? document.querySelector('.stage-launch [data-mode-formation="voyage"]')?.closest('.stage-launch') : null;
  const epoch=Store.sessionEpoch;modeSquadUI.busy=true;repaintModeSquad(mode);
  if (launch) updateStageRunLimits();
  let saved = false;
  try {
    const result = await Store.mutate('mode_squad',{choice:mode,squad:ids});
    saved = !!result && epoch === Store.sessionEpoch;
    if (saved) toast('本活动编队已保存');
  } finally {
    modeSquadUI.busy = false;
    if (epoch === Store.sessionEpoch && Store.ready()) {
      repaintModeSquad(mode);
      if (launch?.isConnected) {
        if (saved || launch.querySelector('[data-stage-skip]').checked) delete launch.dataset.saveFailed;
        else launch.dataset.saveFailed = 'true';
      }
      if (mode === 'voyage' && document.body.dataset.page === 'page-stage') updateStageRunLimits();
    }
  }
}
function swapModeSquad(mode,from,to) {
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=6||to>=6)return;
  const ids=[...modeSquadIds(mode)];if(!ids[from])return;
  if(mode==='adventure'&&(!adventureMemberAlive(ids[from])||ids[to]&&!adventureMemberAlive(ids[to])))return toast('倒下的伙伴不能换到其它阵位，请用替补换下');
  [ids[from],ids[to]]=[ids[to],ids[from]];return saveModeSquad(mode,ids.filter(Boolean));
}
function setModeSquadCard(mode,id) {
  const ids=[...modeSquadIds(mode)], index=modeSquadUI.selection[mode];
  if(!Number.isInteger(index)||index<0||index>=6){toast('先选择一个阵位');return;}
  if(id&&(!SAVE.girls[id]?.star||mode==='adventure'&&!adventureMemberAlive(id))){toast('请选择已拥有且本轮存活的伙伴');return;}
  const prior=ids.indexOf(id);if(id && prior>=0)return swapModeSquad(mode,prior,index);
  ids[index]=id;return saveModeSquad(mode,ids.filter(Boolean));
}


function runeReformPanel(id,own) {
  const name=cultivationRules().engravings[own.weapon_rune]?.name;
  return `<section class="ws-paper"><h4>铭纹研修 ${name?esc(name):'尚未铭刻'}</h4><p>Lv.${own.rune_level||1}/150 · ${own.rune_rank||1}/60阶 · 经验${own.rune_xp||0}/${artifactXPNeed(own.rune_level||1)}</p><p>每级基础主属性增加；每阶额外提升百分比。换铭纹保留研修，重生按实际投入返还。</p><button class="ws-command" onclick="reformRuneAction('rune_feed','${id}')" ${!name||!(SAVE.mats.rune_ink>0)?'disabled':''}>使用1份星纹墨髓 · 100经验</button><button class="ws-command" onclick="reformRuneAction('rune_rank','${id}')" ${!name||(own.rune_rank||1)>=60?'disabled':''}>升阶 · 同名铭纹 ×${Store.profile.artifact_grades.rank_rivets[(own.rune_rank||1)-1] || 0}</button><p>刻制1枚：铭纹母版5、辉星铆钉40、金币1000。</p>${Object.entries(cultivationRules().engravings).map(([key,rune])=>`<button class="ws-command" onclick="reformRuneAction('rune_craft','${id}','${key}')">刻制${esc(rune.name)} · 持有${SAVE.mats['rune_'+key]||0}</button>`).join('')}</section>`;
}
async function reformRuneAction(action,id,choice) {
  const fields={girl_id:id};if(action==='rune_feed')fields.count=1;if(choice)fields.choice=choice;
  const result=await Store.mutate(action,fields);if(result){refreshCultivationViews(id);toast(result.drops.join(' · '));}
}
