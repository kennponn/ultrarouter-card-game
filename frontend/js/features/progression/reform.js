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
  if(typeof paintWorkshop==='function'&&visibleWorkshop())paintWorkshop('[data-rank-open]');
  else refreshArtifactRankSlot();
}
function clearArtifactRankDraft() {
  const ctx=artifactRankContext();if(!ctx)return;
  delete ctx.view.rankMaterials;
  if(typeof paintWorkshop==='function'&&visibleWorkshop())paintWorkshop('[data-rank-open]');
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
  const {view,item,count,target}=ctx,pane=[...document.querySelectorAll('[data-rank-target]')].reverse().find(node=>node.dataset.rankTarget===target);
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
  return window.workshopConfirm(`确认${verb}？\n${Object.entries(materials).map(([key,n])=>`${artifactMaterialName(key)} ×${n}`).join('\n')}\n升阶材料的培养不继承；升级吞噬获得基础经验和已投入经验的7%（向下取整），阶位不转为经验。`);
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

const modeSquadUI = {
  selection:{}, epoch:null, mutation:null,
  get busy() { return !!this.mutation && this.mutation.epoch === Store.sessionEpoch; }
};
const dedicatedSquadModes = new Set(['adventure','voyage','expedition','weekly_boss','world_boss','arena','tower']);
function modeSquadEditable(mode) {
  return Store.ready() && !modeSquadUI.busy && !Store.mutationBusy &&
    (dedicatedSquadModes.has(mode) || usesActiveSquad(mode)) &&
    !(mode === 'tower' && SAVE.tower?.locked);
}
function usesActiveSquad(mode) { return mode === 'cultivation'; }
function modeSquadIds(mode) {
  if (modeSquadUI.epoch !== Store.sessionEpoch) {
    modeSquadUI.epoch = Store.sessionEpoch;
    modeSquadUI.selection = {};
  }
  if (mode === 'tower' && SAVE.tower?.locked) return SAVE.tower.locked.squad || [];
  return usesActiveSquad(mode) ? SAVE.squad : SAVE.mode_squads?.[mode] || SAVE.squad || [];
}
function adventureMemberAlive(id) { return SAVE.daily?.adventure?.crew?.[id]?.hp !== 0; }
function rememberAdventureFormation(ids) {
  const key = `${Store.sessionEpoch}:${SAVE.daily?.date}:${SAVE.daily?.adventure?.round || 0}`;
  if (modeSquadUI.adventureOrigin?.key !== key) modeSquadUI.adventureOrigin = {key,ids:[...ids]};
}
function autofillAdventureFormation() {
  if (!modeSquadEditable('adventure')) return;
  const ids=[...new Set(modeSquadIds('adventure').filter(id=>SAVE.girls[id]?.star&&adventureMemberAlive(id)))];
  const reserves=GIRLS.filter(g=>SAVE.girls[g.id]?.star&&adventureMemberAlive(g.id)&&!ids.includes(g.id)).sort((a,b)=>powerOf(b.id)-powerOf(a.id));
  const next=[...ids,...reserves.map(g=>g.id)].slice(0,6);
  if (!next.length) return toast('暂无存活伙伴，请返回海图查看剩余航程或补充新伙伴');
  if (next.join() === modeSquadIds('adventure').join()) return toast('当前队伍已补齐可用伙伴');
  return saveModeSquad('adventure',next);
}
function resetAdventureFormation() {
  const origin=modeSquadUI.adventureOrigin,key=`${Store.sessionEpoch}:${SAVE.daily?.date}:${SAVE.daily?.adventure?.round||0}`;
  if(!origin||origin.key!==key)return;
  if(origin.ids.some(id=>!SAVE.girls[id]?.star||!adventureMemberAlive(id)))return toast('原编队中有伙伴已退场，请选择存活替补');
  return saveModeSquad('adventure',[...origin.ids]);
}
function modeCrewPower(id) {
  return Number(SAVE.card_power?.[id]?.total) || 0;
}

function modeCrewOrder(own, order) {
  const rarities = Object.keys(RARITY);
  const rank = girl => order === 'power' ? modeCrewPower(girl.id) : order === 'level' ? SAVE.girls[girl.id].level : rarities.indexOf(girl.rarity);
  return own.sort((a,b) => rank(b) - rank(a) || modeCrewPower(b.id) - modeCrewPower(a.id) || SAVE.girls[b.id].level - SAVE.girls[a.id].level);
}

function pickHomeSquadForMode(mode) {
  if (!modeSquadEditable(mode) || !dedicatedSquadModes.has(mode)) return;
  return chooseHomeSquad(ids => {
    if (!modeSquadEditable(mode)) return;
    if (mode === 'adventure' && ids.some(id => !adventureMemberAlive(id))) {
      return toast('该队有本轮已退场的伙伴，请换一支队伍或手动补位');
    }
    if (SAVE.mode_squads?.[mode]?.join() === ids.join()) return toast('当前已是该阵容');
    return saveModeSquad(mode, ids);
  });
}
function recommendModeCrew(mode) {
  if (!modeSquadEditable(mode)) return;
  const crew = modeCrewOrder(GIRLS.filter(g => SAVE.girls[g.id]?.star && (mode !== 'adventure' || adventureMemberAlive(g.id))),'power').slice(0,6);
  if (!crew.length) return toast(mode === 'adventure' ? '暂无存活伙伴，请返回海图查看剩余航程或补充新伙伴' : '暂无可用伙伴');
  crew.sort((a,b) => Number(b.role === 'tank') - Number(a.role === 'tank'));
  const ids = crew.map(g => g.id);
  if (ids.join() === modeSquadIds(mode).join()) return toast('已是推荐阵容');
  delete modeSquadUI.selection[mode];
  return saveModeSquad(mode,ids);
}

function pickModeCrew(mode,id) {
  if (!modeSquadEditable(mode)) return;
  const ids = modeSquadIds(mode);
  if (!Number.isInteger(modeSquadUI.selection[mode])) {
    if (ids.includes(id)) return selectModeSquadSlot(mode,ids.indexOf(id));
    if (ids.length >= 6) return toast('请先选择要替换的阵位');
    modeSquadUI.selection[mode] = ids.length;
  }
  return setModeSquadCard(mode,id);
}

function filterModeCrew(control) {
  const root = control.closest('[data-mode-formation]');
  const list = root.querySelector('.mode-reserves');
  const element = root.querySelector('[data-crew-element]').value;
  const order = root.querySelector('[data-crew-order]').value;
  const query = root.querySelector('input').value.trim().toLowerCase();
  const nodes = new Map([...list.querySelectorAll('[data-mode-reserve]')].map(node => [node.dataset.modeReserve,node]));
  let matches = 0;
  for (const girl of modeCrewOrder(GIRLS.filter(g => nodes.has(g.id)),order)) {
    const node = nodes.get(girl.id);
    node.hidden = !!(element && girl.elem !== element || !girl.name.toLowerCase().includes(query));
    if (!node.hidden) matches++;
    list.append(node);
  }
  list.querySelector('p').hidden = !!matches;
  list.scrollTop = 0;
}

function modeCrewHero(girl,slot,adventure) {
    if (!girl) return '<span class="crew-empty">＋</span>';
    const emblem = typeof crewElement === 'function' ? crewElement(girl) : esc(ELEM[girl.elem]?.name || '✦');
    const health = adventure && SAVE.daily?.adventure?.crew?.[girl.id];
    const hp = health ? Math.max(0,Math.ceil(100*health.hp/Math.max(1,health.max_hp))) : 100;
    return `<span class="crew-figure"><img src="${esc(slot ? girl.battleImg || girl.img : girl.img)}" alt="${esc(girl.name)}" draggable="false" ${slot ? '' : 'loading="lazy"'}></span>
      <span class="crew-level">${emblem}Lv.${SAVE.girls[girl.id]?.level || 1}</span>${adventure ? `<span class="crew-health ${hp?'':'fallen'}">${hp ? `${hp}%` : '已退场'}</span>` : ''}`;
}
function modeCrewSlots(mode,preview = false) {
  const adventure = mode === 'adventure', ids = modeSquadIds(mode), selected = preview ? null : modeSquadUI.selection[mode];
  return Array.from({length:6},(_,i) => {
    const girl = GIRLS_BY_ID.get(ids[i]);
    return `<button type="button" draggable="${!!girl && !preview}" ${adventure ? `class="adv-slot" data-zone="${i<3?'front':'back'}"` : ''} data-mode-slot="${i}" aria-pressed="${selected === i}"
      title="${i < 3 ? '前排' : '后排'} ${i%3+1} · ${esc(girl?.name || '空位')}" onclick="${preview ? `Expedition.open('formation','${mode}')` : `selectModeSquadSlot('${mode}',${i})`}">${modeCrewHero(girl,true,adventure)}</button>`;
  }).join('');
}
function modeSquadPanel(mode) {
  const adventure = mode === 'adventure';
  if (adventure) rememberAdventureFormation(modeSquadIds(mode));
  const ids = modeSquadIds(mode);
  const owned = modeCrewOrder(GIRLS.filter(g => SAVE.girls[g.id]?.star),'rarity');
  const slots = modeCrewSlots(mode);
  const reserves = owned.map(g => `<button type="button" draggable="${!adventure || adventureMemberAlive(g.id)}" ${adventure && !adventureMemberAlive(g.id)?'disabled':''} data-mode-reserve="${g.id}" aria-pressed="${ids.includes(g.id)}" title="${esc(g.name)} · ${g.rarity}"
    onclick="pickModeCrew('${mode}','${g.id}')">${modeCrewHero(g,false,adventure)}</button>`).join('');
  const filters = [...new Set(owned.map(g => g.elem))].map(elem => `<option value="${elem}">${esc(ELEM[elem]?.name || elem)}系</option>`).join('');

  return `<section class="mode-formation sea-formation" data-mode-formation="${mode}" aria-busy="${modeSquadUI.busy}" ${modeSquadUI.busy || (mode === 'tower' && SAVE.tower?.locked) ? 'inert' : ''}>
    ${adventure ? `<div class="crew-tools-extra"><button class="sea-btn ivory" onclick="autofillAdventureFormation()">一键补位</button><button class="sea-btn ivory" onclick="resetAdventureFormation()">还原编队</button></div>` : ''}
    <div class="mode-slots ${adventure?'adv-slots':''}">${slots}</div>
    <div class="sea-paper crew-book"><div class="crew-tools ${dedicatedSquadModes.has(mode) ? 'with-home-squad' : ''}">
      ${dedicatedSquadModes.has(mode) ? `<button class="home-squad-btn" type="button" onclick="pickHomeSquadForMode('${mode}')">主页编队</button>` : ''}
      <select data-crew-element aria-label="筛选元素" onchange="filterModeCrew(this)"><option value="">筛选 ▾</option>${filters}</select>
      <input type="search" placeholder="搜索伙伴…" aria-label="搜索伙伴" oninput="filterModeCrew(this)">
      <select data-crew-order aria-label="排序方式" onchange="filterModeCrew(this)"><option value="rarity">品质 ▾</option><option value="level">等级</option><option value="power">战力</option></select>
    </div><div class="mode-reserves${adventure ? ' adv-bench' : ''}" data-formation-bench="mode">${reserves}<p ${owned.length ? 'hidden' : ''}>没有符合条件的伙伴</p></div></div>
    <div class="crew-summary"><button type="button" class="sea-btn ivory" onclick="recommendModeCrew('${mode}')"><i class="sea-icon si-helm"></i>推荐阵容</button>
      <span>${modeCrewSummary(ids)}</span></div>
    ${modeCrewNote(mode, ids)}
  </section>`;
}

function modeCrewSummary(ids) {
  const power = ids.every(id => SAVE.card_power?.[id]) ? ids.reduce((sum,id) => sum + modeCrewPower(id),0) : null;
  return `已上阵 <b>${ids.length}/6</b><i class="sea-icon si-blades"></i>队伍战力 <b>${power ?? '—'}</b>`;
}
function modeCrewNote(mode, ids) {
  if (modeSquadUI.busy) return '<div class="crew-note" role="status">正在保存编队…</div>';
  const girl = GIRLS_BY_ID.get(ids[modeSquadUI.selection[mode]]);
  return girl && ids.length > 1 ? `<button class="crew-note" type="button" onclick="setModeSquadCard('${mode}','')">${esc(girl.name)} · 下阵</button>` : '';
}

// Keep the book, search, focus and scroll position intact throughout a mutation.
function repaintModeSquad(mode, saved = false) {
  const ids = modeSquadIds(mode), selected = modeSquadUI.selection[mode];
  document.querySelectorAll(`[data-mode-formation="${mode}"]`).forEach(root => {
    root.setAttribute('aria-busy', String(modeSquadUI.busy));
    root.inert = modeSquadUI.busy || (mode === 'tower' && !!SAVE.tower?.locked);
    if (saved) {
      const slots = root.querySelector('.mode-slots');
      slots.innerHTML = modeCrewSlots(mode);
      window.UI?.enhanceContainer?.(slots);
      root.querySelector('.crew-summary > span').innerHTML = modeCrewSummary(ids);
      root.querySelectorAll('[data-mode-reserve]').forEach(button => {
        const next = String(ids.includes(button.dataset.modeReserve));
        if (button.getAttribute('aria-pressed') !== next) button.setAttribute('aria-pressed', next);
      });
    } else {
      root.querySelectorAll('[data-mode-slot]').forEach(button => {
        button.setAttribute('aria-pressed', String(Number(button.dataset.modeSlot) === selected));
      });
    }
    root.querySelector('.crew-note')?.remove();
    root.insertAdjacentHTML('beforeend',modeCrewNote(mode,ids));
  });
}
function selectModeSquadSlot(mode,i) {
  if (!modeSquadEditable(mode) || !Number.isInteger(i) || i < 0 || i >= 6) return;
  const ids = modeSquadIds(mode), previous = modeSquadUI.selection[mode];
  if (Number.isInteger(previous) && previous !== i && (ids[previous] || ids[i])) {
    return ids[previous] ? swapModeSquad(mode,previous,i) : swapModeSquad(mode,i,previous);
  }
  modeSquadUI.selection[mode] = previous === i ? undefined : i;
  repaintModeSquad(mode);
}
async function saveModeSquad(mode,ids) {
  if (!modeSquadEditable(mode)) return;
  if (!ids.length || ids.length>6) return toast('请安排 1 至 6 名出战伙伴');
  if (ids.some(id=>!SAVE.girls[id]?.star)) return toast('请换下已离队的伙伴');
  if (new Set(ids).size!==ids.length) return toast('伙伴不能重复上阵，请选择其他伙伴');
  if ((usesActiveSquad(mode) || SAVE.mode_squads?.[mode]) && ids.join()===modeSquadIds(mode).join()) return;
  const launch = mode === 'voyage' ? document.querySelector('.stage-launch [data-mode-formation="voyage"]')?.closest('.stage-launch') : null;
  const epoch = Store.sessionEpoch, mutation = modeSquadUI.mutation = {epoch};
  repaintModeSquad(mode);
  if (launch) updateStageRunLimits();
  let saved = false;
  try {
    // Explicitly applying the current home squad also creates a separate copy.
    const result = usesActiveSquad(mode) ? await persistSquad(ids,epoch) : await Store.mutate('mode_squad',{choice:mode,squad:ids});
    saved = !!result && epoch === Store.sessionEpoch && Store.ready();
    if (saved) delete modeSquadUI.selection[mode];
    if (saved && mode === 'cultivation' && document.body.dataset.page === 'page-cultivation') paintWorkshop();
    if (saved && mode === 'tower' && document.body.dataset.page === 'page-tower') refreshTowerDeck();
    if (saved && mode === 'arena' && document.body.dataset.page === 'page-arena') {
      paintLadderSummary();
      if (arenaTab === 'queue') paintArenaQueue();
      else if (arenaTab === 'rooms') paintArenaRooms();
      else if (arenaTab === 'ladder' && !ladderData?.me) paintLadder();
      else updateLadderChallengeControls();
      toast('出战编队已保存');
    } else if (saved) toast(mode === 'cultivation' ? '出战编队已保存' : '本活动编队已保存');
  } finally {
    if (modeSquadUI.mutation === mutation) modeSquadUI.mutation = null;
    if (epoch === Store.sessionEpoch && Store.ready()) {
      repaintModeSquad(mode, saved);
      if (launch?.isConnected) {
        if (saved || launch.querySelector('[data-stage-skip]').checked) delete launch.dataset.saveFailed;
        else launch.dataset.saveFailed = 'true';
      }
      if (mode === 'voyage' && document.body.dataset.page === 'page-stage') updateStageRunLimits();
    }
  }
}
// Clicks and drops use the same eligibility rules before saving an ordered squad.
function editModeSquadSlot(mode, slot, id) {
  if (!modeSquadEditable(mode) || !Number.isInteger(slot) || slot < 0 || slot >= 6) return;
  const ids = modeSquadIds(mode);
  if (id && !SAVE.girls[id]?.star) return toast('请选择已拥有的伙伴');
  if (!id && ids.length <= 1) return toast('本活动至少保留一名伙伴');
  if (mode === 'adventure' && id) {
    if (!adventureMemberAlive(id)) return toast('已退场的伙伴本轮不能上阵');
    if (ids.includes(id) && ids[slot] && !adventureMemberAlive(ids[slot])) return toast('请从替补席换下已退场伙伴');
  }
  return editSingleSquad(ids, slot, id, next => saveModeSquad(mode,next));
}
function swapModeSquad(mode,from,to) {
  if (!Number.isInteger(from) || from < 0 || from >= 6) return;
  const id = modeSquadIds(mode)[from];
  if (id) return editModeSquadSlot(mode, to, id);
}
function setModeSquadCard(mode,id) {
  modeSquadIds(mode); // Reset selections on account changes before reading the slot.
  const slot = modeSquadUI.selection[mode];
  if (!Number.isInteger(slot)) return toast('先选择一个阵位');
  return editModeSquadSlot(mode, slot, id);
}

function canReformRune(action, id, choice, count) {
  const own = SAVE.girls?.[id], mats = SAVE.mats || {}, engravings = cultivationRules()?.engravings;
  if (!own?.star || !engravings || globalThis.HarborAccess?.feature("rune") === false) return false;
  if (action === 'rune_craft') {
    return Object.hasOwn(engravings, choice) && count == null && mats.rune_matrix >= 5 && mats.gear_rivet >= 40 &&
      SAVE.gold >= GOLD_COSTS.runeCraft && (mats['rune_'+choice] || 0) < GAME_RESOURCE_LIMIT;
  }
  if (!Object.hasOwn(engravings, own.weapon_rune) || choice != null) return false;
  if (action === 'rune_feed') return (own.rune_level || 1) < 150 && Number.isInteger(count) &&
    count > 0 && count <= 100 && mats.rune_ink >= count;
  const rank = own.rune_rank || 1, cost = Store.profile.artifact_grades?.rank_rivets?.[rank-1];
  return action === 'rune_rank' && count == null && rank < 60 && cost > 0 && mats['rune_'+own.weapon_rune] >= cost;
}
function runeReformPanel(id,own) {
  const name=cultivationRules().engravings[own.weapon_rune]?.name;
  return `<section class="ws-paper"><h4>铭纹研修 ${name?esc(name):'尚未铭刻'}</h4><p>Lv.${own.rune_level||1}/150 · ${own.rune_rank||1}/60阶 · 经验${own.rune_xp||0}/${artifactXPNeed(own.rune_level||1)}</p><p>每级基础主属性增加；每阶额外提升百分比。换铭纹保留研修，重生按实际投入返还。</p><button class="ws-command" onclick="reformRuneAction('rune_feed','${id}')" ${!canReformRune('rune_feed',id,null,1)?'disabled':''}>使用1份星纹墨髓 · 100经验</button><button class="ws-command" onclick="reformRuneAction('rune_rank','${id}')" ${!canReformRune('rune_rank',id)?'disabled':''}>升阶 · 同名铭纹 ×${Store.profile.artifact_grades.rank_rivets[(own.rune_rank||1)-1] || 0}</button><p>刻制1枚：铭纹母版5、辉星铆钉40、金币${formatCurrency(GOLD_COSTS.runeCraft)}。</p>${Object.entries(cultivationRules().engravings).map(([key,rune])=>`<button class="ws-command" onclick="reformRuneAction('rune_craft','${id}','${key}')" ${canReformRune('rune_craft',id,key)?'':'disabled'}>刻制${esc(rune.name)} · 持有${SAVE.mats['rune_'+key]||0}</button>`).join('')}</section>`;
}
async function reformRuneAction(action,id,choice) {
  const fields={girl_id:id};if(action==='rune_feed')fields.count=1;if(choice)fields.choice=choice;
  if (!canReformRune(action,id,fields.choice,fields.count)) return;
  const result=await Store.mutate(action,fields);if(result){refreshCultivationViews(id);toast(result.drops.join(' · '));}
}
