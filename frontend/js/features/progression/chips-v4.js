function chipsRankSteps(item) {
  const late = item.quality === 'origin' ? Math.max(0, item.rank - 15) : 0;
  return item.rank - 1 + late * .5 + 2 * Math.floor(late / 5);
}
const CHIP_FAMILY_COLORS={nova:"#ed7848",bastion:"#50b59a",flux:"#71c8e8",edge:'#e56f5c',rift:'#d94e6a',melt:'#e8833a',aegis:'#4da886',regen:'#42b883',prism:'#5aa9c4',tempo:'#5c95e0',dash:'#4bb3d4',beacon:'#7c8ce8',quantum:'#c76ee8',phase:'#48c4b5',protocol:'#e6b44c'};
const CHIP_BAND_NAMES={offense:'输出频段',guard:'守护频段',rhythm:'节奏频段'};
function chipRules(){return Store.profile?.chips_v4;}
function chipWorkshopAvailable(){
 return !!chipRules()&&(chipRules().enabled||Object.entries(SAVE?.chip_inventory||{}).some(([key,n])=>n>0&&key.startsWith('c4:'))||Object.values(SAVE?.girls||{}).some(own=>own?.chips?.some(key=>key?.startsWith('c4:'))));
}
function chipKey(i){return `c4:${i.family}:${i.quality}:${i.position}:${i.level}:${i.rank}:${i.xp}:${i.program}:${i.frequencies.join(',')}:${i.modules.join(',')}`;}
function chipIdentity(key){
 const r=chipRules();if(!r||typeof key!=='string'||key.length>400)return null;const p=key.split(':');if(p.length!==10||p[0]!=='c4')return null;
 const [,family,quality,P,L,R,X,program,F,M]=p,grade=r.qualities.findIndex(q=>q.id===quality);if(!r.families[family]||grade<0||r.families[family].core&&grade<3)return null;
 const i={family,base:`${family}_${P}`,quality,grade,position:Number(P),level:Number(L),rank:Number(R),xp:Number(X),program,frequencies:F?F.split(','):[],modules:M?M.split(','):[],chip:true,chip4:true};
 if(![i.position,i.level,i.rank,i.xp].every(Number.isSafeInteger)||i.position<1||i.position>6||i.level<1||i.level>150||i.rank<1||i.rank>60||i.xp<0||i.level===150&&i.xp||i.level<150&&i.xp>=chipXPNeed(i)||program&&!r.families[family].programs.includes(program))return null;
 const q=r.qualities[grade],pool=r.frequencies[i.position-1];if(i.frequencies.length>q.frequencies||new Set(i.frequencies).size!==i.frequencies.length||i.frequencies.some(k=>!pool.includes(k)||grade<6&&k===pool[7])||i.frequencies.filter(k=>pool.indexOf(k)>=6).length>1||i.modules.length>Math.max(0,q.modules-2)||new Set(i.modules).size!==i.modules.length||i.modules.some(k=>!r.modules[k]||r.modules[k].special&&grade<7))return null;
 return chipKey(i)===key?i:null;
}
function chipXPNeed(i){
 if(i.level>=150)return 0;
 const rules=chipRules(), scale=rules.qualities[i.grade].cost*(rules.families[i.family].core?1.5:1);
 return Math.ceil((40+12*(i.level-1)+2*(i.level-1)**2)*scale);
}
function chipRankCost(i){return i.grade>=7||i.rank>=60?0:Math.ceil(Math.ceil(i.rank/5)*chipRules().rank_factors[i.grade]);}
function chipInvestedXP(i){let xp=i.xp||0;for(let l=1;l<i.level;l++)xp+=chipXPNeed({...i,level:l});return xp;}
function chipFodderXP(i){return 10*2**i.grade+Math.floor(chipInvestedXP(i)*7/100);}
function chipName(i){return `${chipRules().qualities[i.grade].name}·${chipRules().families[i.family].name}·${i.position}号`;}
function chipFixedBase(q,level,rank,scale){
 const l=level-1,k=1+(q.rank_flat??.1)*Math.floor(rank/5),reference=Math.floor(12*q.base+1.2*q.growth*l+.005*q.acceleration*l*l);
 return Math.floor((reference*scale+9*Math.floor(Math.floor(12*q.base)*scale))*k);
}
function chipFixedStat(grade,level,rank,stat,scale){
 const r=chipRules(),maximum={atk:1,hp:4,def:.65}[stat];let floor=0;
 for(let n=0;n<grade;n++)floor=Math.max(floor,chipFixedBase(r.qualities[n],level,rank,maximum))+1;
 return Math.max(floor,chipFixedBase(r.qualities[grade],level,rank,scale));
}
function chipFlat(i){
 const flat=Object.fromEntries(Object.entries([{atk:1},{hp:4},{def:.65},{atk:.6,hp:2.4},{hp:2.4,def:.4},{atk:.5,hp:2,def:.33}][i.position-1]).map(([k,n])=>{
  return [k,chipFixedStat(i.grade,i.level,i.rank,k,n)];
 }));
 if(i.family==='tempo'&&chipRules().families[i.family].basic_only)flat.spd=1+i.grade;
 return flat;
}
function chipText(values){return Object.entries(values).filter(([,v])=>v).map(([k,v])=>`${chipRules().effect_names[k]||'协议效果'} +${Number(v.toFixed(2))}${['shield_strip','shield_cut','heal_cut','counter_cut'].includes(k)?'%':''}`).join(' · ');}
function chipSecondaryText(chip) {
 const rules = chipRules(), quality = rules.qualities[chip.grade];
 if (rules.families[chip.family].basic_only) {
  const base = cultivationRules()?.artifacts?.chip_sets?.[chip.family]?.base;
  return base && base.stat !== 'spd' ? workshopEffect(base) : '';
 }
 // Preview one item's active stats using the same inputs as chipItemBonus.
 const program = rules.programs[chip.program], values = {}, traits = [];
 const add = (stat, value) => { values[stat] = (values[stat] || 0) + value; };
 const budget = quality.budget + chipsRankSteps(chip) * quality.rank_budget;
 for (const [stat, share] of Object.entries(program?.shares || {})) {
  add(stat, budget * share / 100 * rules.conversion[stat]);
 }
 const rankMultiplier = [1, 1.15, 1.3, 1.6, 2][Math.floor(chip.rank / 15)];
 const slotMultiplier = [1.3, 1.2, 1.1, 1, 1, 1][chip.position - 1];
 const qualityMultiplier = chip.quality === 'origin' ? 1.1 : 1;
 const programPower = Math.min(20, quality.program_power * (1 + .05 * Math.floor(chip.level / 25)) * rankMultiplier * slotMultiplier * qualityMultiplier);
 for (const [stat, value] of Object.entries(program?.effects || {})) {
  add(stat, value * (['double_crit_leech', 'debuff_immune'].includes(stat) ? 1 : programPower));
 }
 const frequencyPower = quality.frequency_power * (1 + .1 * Math.floor((chip.rank + 5) / 10));
 const frequencyPool = rules.frequencies[chip.position - 1];
 for (const stat of chip.frequencies) {
  const conversion = frequencyPool.indexOf(stat) < 6 ? rules.conversion[stat] : rules.traits[stat];
  if (conversion > 0) add(stat, frequencyPower * conversion);
  else if (rules.effect_names[stat]) traits.push(rules.effect_names[stat]);
 }
 const modules = program ? [...chipDirected(chip), ...chip.modules] : [];
 const modulePower = quality.module_power * (1 + .1 * Math.floor(chip.rank / 10)) * (.4 + .6 * (chip.level - 1) / 149);
 const unlockLevels = [1, 25, 50, 75, 100, 125];
 for (const [index, key] of modules.slice(0, quality.modules).entries()) {
  const module = rules.modules[key];
  if (module && chip.level >= unlockLevels[index]) add(module.effect, module.value * modulePower);
 }
 const points = ['rage', 'random_rage', 'kill_rage', 'rage_store', 'rage_gain', 'rock_guard', 'spd'];
 const stats = Object.entries(values).filter(([, value]) => value > 0).map(([stat, value]) => {
  const label = rules.effect_names[stat] || GEM_EFFECT_NAMES[stat] || '协议效果';
  return `${label} +${Number(value.toFixed(2))}${points.includes(stat) ? '' : '%'}`;
 });
 return [...stats, ...traits].join(' · ');
}
function chipTemplate(family,quality,position){const grade=chipRules().qualities.findIndex(q=>q.id===quality);return {family,base:`${family}_${position}`,quality,grade,position,level:1,rank:1,xp:0,program:'',frequencies:[],modules:[],chip:true,chip4:true};}
function chipWorkshopItems(slot,variants=true,equipped=[],quality='purple'){
 const r=chipRules(),stock=SAVE.chip_inventory||{},keys=new Set(variants?[...Object.keys(stock).filter(k=>stock[k]>0),...equipped.filter(Boolean)]:[]);
 for(const [f,v] of Object.entries(r.families)){if(!variants&&v.core)continue;for(const pos of slot?[slot]:[1,2,3,4,5,6])keys.add(chipKey(chipTemplate(f,v.core&&r.qualities.findIndex(q=>q.id===quality)<3?'purple':quality,pos)));}
 return [...keys].map(id=>{const i=chipIdentity(id);if(!i||slot&&i.position!==slot)return null;const flat=chipFlat(i),stat=Object.keys(flat)[0];return {id,base:i.base,family:i.family,position:i.position,quality:i.quality,gradeName:r.qualities[i.grade].name,level:i.level,rank:i.rank,refine:{...i,spec:{stat,effects:[]},value:flat[stat],baseValue:flat[stat],extraHp:0},name:`${chipName(i)} Lv.${i.level} / ${i.rank}阶`,effect:chipText(flat),color:CHIP_FAMILY_COLORS[i.family]||'#547b86',count:stock[id]||0,set:{name:r.families[i.family].name}};}).filter(Boolean).sort((a,b)=>b.count-a.count||b.refine.grade-a.refine.grade||a.id.localeCompare(b.id));
}
function chipDirected(i){const r=chipRules(),used=[...i.modules],out=[];for(const preferred of r.programs[i.program]?.directed||[]){const key=used.includes(preferred)?Object.keys(r.modules).sort().find(k=>!r.modules[k].special&&!used.includes(k)):preferred;out.push(key);used.push(key);}return out;}
function chipRandomModuleCount(i){return Math.max(0,Math.min(chipRules().qualities[i.grade].modules,1+Math.floor(i.level/25))-2);}
function chipCurrency(i,mult=1){return Math.ceil(chipRules().qualities[i.grade].dust*mult*(chipRules().families[i.family].core?1.5:1));}
function chipBlankCount(base,quality){
 let total=0;
 for(const [key,n] of Object.entries(SAVE?.chip_inventory||{})){
  const c=chipIdentity(key);
  if(n>0&&c&&(!base||c.base===base)&&c.quality===quality&&c.level===1&&c.rank===1&&c.xp===0)total+=n;
 }
 return total;
}
function chipIconMarkup(item){
 if(!item)return '';
 if(typeof workshopItemIcon==='function'){
  const entry=item.gradeName?item:{id:chipKey(item),base:item.base,family:item.family,position:item.position,quality:item.quality,gradeName:chipRules().qualities[item.grade].name,name:chipName(item),color:CHIP_FAMILY_COLORS[item.family]||'#547b86'};
  return workshopItemIcon(entry);
 }
 if(typeof atelierIcon==='function')return atelierIcon(item.base||`${item.family}_${item.position||1}`,item.quality,'chip');
 return `<i class="ws-glyph ws-hex" style="--item:${CHIP_FAMILY_COLORS[item.family]||'#547b86'}" aria-hidden="true">⬡<sub>${item.position||1}</sub></i>`;
}
function chipProgramBrief(key){
 const r=chipRules(),p=r?.programs?.[key];if(!p)return '';
 const shares=Object.entries(p.shares||{}).map(([s,w])=>`${r.effect_names[s]||s}${w}%`).join('/');
 const dir=(p.directed||[]).map(m=>r.modules[m]?.name||m).join('·');
 return [shares?`分配 ${shares}`:'',dir?`定向 ${dir}`:'',p.description||''].filter(Boolean).join(' ｜ ');
}
function chipFrequencyDiagnostics(i,values){
 const r=chipRules(),pool=r.frequencies[i.position-1]||[],chosen=values.filter(Boolean);
 const dup=new Set(chosen).size!==chosen.length;
 const traits=chosen.filter(k=>pool.indexOf(k)>=6).length;
 const empty=chosen.length<r.qualities[i.grade].frequencies;
 return {dup,traits,empty,valid:!dup&&traits<=1&&!empty};
}
function chipLedgerMarkup(view){
 const r=chipRules(),rating=SAVE.card_power?.[view.id],ledger=rating?.chips;
 if(!ledger)return '<p class="art-empty-inline">装备新版芯片后显示服务器实时核算的套装、链路与属性加成。</p>';
 const setBadges=ledger.sets.map(key=>{const [f,n,q]=key.split(':');return `<span class="art-badge is-ok">✦ ${esc(`${r.families[f].name} ${n}件 · ${r.qualities.find(v=>v.id===q).name}`)}</span>`;}).join('');
 const protoBadges=[...ledger.pairs.map(k=>`<span class="art-badge is-gold">◈ 双修：${esc(r.pairs[k].name)}</span>`),ledger.triple?`<span class="art-badge is-gold">★ 三联：${esc(r.triples[ledger.triple].name)}</span>`:'',ledger.resonance?`<span class="art-badge" data-artifact-quality="${esc(ledger.resonance)}">✦ ${esc(r.qualities.find(v=>v.id===ledger.resonance).name)}共鸣</span>`:''].filter(Boolean).join('');
 return `<div class="art-ledger-box">
  <div class="art-sec-head"><h5>当前生效阵列核算</h5><span class="art-pill-meta">生命${rating.stats.hp} · 攻击${rating.stats.atk} · 防御${rating.stats.def} · 速度${rating.stats.spd}</span></div>
  <div class="art-alliance-bar">${setBadges||'<span class="art-badge">尚无系列套装（满2/4/6件激活）</span>'}${protoBadges}</div>
  <div class="art-stat-strip">
   <span><small>固定底座</small><b>${esc(chipText(ledger.flat)||'基础面板')}</b></span>
   <span><small>累计加成</small><b>${esc(chipText(ledger.bonus)||'待激活词条')}</b></span>
  </div>
  <small class="art-note">全队光环随出战编队重新核算，战斗中的条件效果另行触发。宝石与芯片灼烧每目标每回合共用24%最大生命额度，熔毁另有12%额度，均在减伤前计算。制衡模块与程序直接命中时每目标每回合触发一次；削盾最多40%，减疗/抑盾最多80%，反伤压制最多70%。减益持续当前及下一回合，可净化、可免疫；同类取较强值，较弱效果不续强效果；灼烧减疗取较强值，侵蚀减半独立结算；保命不受减疗影响。</small>
 </div>`;
}
function chipExchangePanel(){
 const r=chipRules(),view=typeof currentWorkshop==='function'?currentWorkshop():null,batchN=view?.chipExchangeBatch||1;
 const dust=SAVE.mats.chip_dust||0,stone1=SAVE.mats.chip_xp_1||0;
 const coreFamilies=Object.entries(r.families).filter(([,v])=>v.core);
 const coreSlot=view?.chipExchangeSlot||1;
 const coreChoices=coreFamilies.flatMap(([f,v])=>Array.from({length:6},(_,idx)=>{const item=chipTemplate(f,'purple',idx+1);return {key:chipKey(item),name:`${v.name} ${idx+1}号`,unit:chipCurrency(item,12),cur:'码片'};}));
 const matItems=[
  {key:'chip_shard',name:Store.profile?.items?.items?.chip_shard?.name||'芯片升华碎片',unit:2,cur:'码片',bal:dust,owned:SAVE.mats.chip_shard||0},
  ...r.qualities.slice(7).map((q,n)=>({key:`chip_core_${q.id}`,name:Store.profile?.items?.items?.[`chip_core_${q.id}`]?.name||`${q.name}升华核心`,unit:4096*(n+1),cur:'码片',bal:dust,owned:SAVE.mats[`chip_core_${q.id}`]||0})),
  ...['chip_xp_2','chip_xp_3'].map(key=>({key,name:Store.profile?.items?.items?.[key]?.name||`${r.stones[key]}经验芯片强化石`,unit:r.stones[key]/r.stones.chip_xp_1,cur:'初级石',bal:stone1,owned:SAVE.mats[key]||0}))
 ];
 const choices=[...coreChoices,...matItems],chosen=choices.find(item=>item.key===view?.chipExchangeChoice)||choices[0];
 return `<div class="art-mgmt-card">
  <div class="art-sec-head"><h4>码片与核心兑换台</h4><div class="art-preset-group">${[1,10,50,100].map(n=>`<button type="button" class="art-preset-btn ${batchN===n?'is-accent':''}" onclick="setChipExchangeBatch(${n})">×${n}</button>`).join('')}</div></div>
  <p class="art-note">现有码片 ${dust.toLocaleString()} · 初级芯片石 ${stone1.toLocaleString()}。核心系列从绛紫获取，可聚合至绯红，再升华至太初。</p>
  <div class="art-sub-tabs" role="group" aria-label="核心芯片兑换槽位">${[1,2,3,4,5,6].map(pos=>`<button type="button" class="art-preset-btn ${coreSlot===pos?'is-accent':''}" onclick="setChipExchangeSlot(${pos})">${pos}号核心</button>`).join('')}</div>
  <div class="art-shop-grid">
   ${coreFamilies.map(([f,v])=>{
    const tpl=chipTemplate(f,'purple',coreSlot),k=chipKey(tpl),cost=chipCurrency(tpl,12)*batchN;
    const owned=SAVE.chip_inventory?.[k]||0;
    return `<div class="art-shop-tile">
     <div class="art-shop-top">${chipIconMarkup(tpl)}<div><b>绛紫·${esc(v.name)}·${coreSlot}号</b><small>库存 ×${owned.toLocaleString()}</small></div></div>
     <button type="button" class="ws-command" onclick="chipExchange('${k}',${batchN})" ${r.enabled&&dust>=cost?'':'disabled'}>兑换 ×${batchN} · ${cost.toLocaleString()}码片</button>
    </div>`;
   }).join('')}
   ${matItems.map(m=>`<div class="art-shop-tile">
    <div class="art-shop-top">${typeof atelierIcon==='function'?atelierIcon(m.key):''}<div><b>${esc(m.name)}</b><small>持有 ×${m.owned.toLocaleString()}</small></div></div>
    <button type="button" class="ws-command" onclick="chipExchange('${m.key}',${batchN})" ${r.enabled&&m.bal>=m.unit*batchN?'':'disabled'}>兑换 ×${batchN} · ${(m.unit*batchN).toLocaleString()}${m.cur}</button>
   </div>`).join('')}
  </div>
  <details class="art-rule-drawer" ${view?.chipExchangeChoice?'open':''}><summary>全部兑换目录</summary><div class="art-choice-cards">${choices.map(item=>`<button type="button" class="art-choice-card" data-chip-exchange-card="${esc(item.key)}" aria-pressed="${chosen.key===item.key}" onclick="pickChipExchange(this.dataset.chipExchangeCard)"><b>${esc(item.name)}</b><small>${item.unit.toLocaleString()}${item.cur} / 件</small></button>`).join('')}</div></details>
  <div class="art-inline-bar">
   <button type="button" class="art-selection-summary" data-chip-exchange value="${esc(chosen.key)}" disabled>已选：${esc(chosen.name)}</button>
   <button type="button" class="ws-command" onclick="chipExchange()" ${r.enabled?'':'disabled'}>兑换所选 ×${batchN}</button>
  </div>
 </div>`;
}
function pickChipExchange(key){const view=typeof currentWorkshop==='function'?currentWorkshop():null;if(!view||!Array.from(document.querySelectorAll('[data-chip-exchange-card]')).some(card=>card.dataset.chipExchangeCard===key))return;view.chipExchangeChoice=key;if(typeof paintWorkshop==='function')paintWorkshop();}
function setChipExchangeBatch(n){const view=typeof currentWorkshop==='function'?currentWorkshop():null;if(!view)return;view.chipExchangeBatch=n;if(typeof paintWorkshop==='function')paintWorkshop();}
function setChipExchangeSlot(slot){const view=typeof currentWorkshop==='function'?currentWorkshop():null;if(!view)return;view.chipExchangeSlot=slot;if(typeof paintWorkshop==='function')paintWorkshop();}
async function chipExchange(explicitChoice='',explicitCount=0){
 const view=typeof currentWorkshop==='function'?currentWorkshop():null;
 const choice=explicitChoice||document.querySelector('[data-chip-exchange]')?.value;
 const count=Math.max(1,Math.min(1000,Math.floor(Number(explicitCount||view?.chipExchangeBatch||1))));
 if(choice)return chipMutate('chip4_exchange',{choice,count});
}
function chipWorkshopPanel(view,girl){
 const r=chipRules(),own=SAVE.girls[view.id],info=workshopSlotInfo(view),i=chipIdentity(own.chips?.[view.slot-1]),q=i&&r.qualities[i.grade],selected=chipIdentity(view.item)||info.selected?.refine,stock=SAVE.chip_inventory||{},draft=SAVE.chip_forge;
 const dust=SAVE.mats.chip_dust||0,shards=SAVE.mats.chip_shard||0,bank=SAVE.mats.chip_xp_bank||0,tickets=SAVE.mats.chip_ticket||0;
 const button=(action,label,allowed=true)=>`<button type="button" class="ws-command" data-chip-action="${action}" ${action==='rank'?'data-chip-rank':''} onclick="chipAction('${action}')" ${allowed&&!info.locked&&r.enabled?'':'disabled'}>${esc(label)}</button>`;
 const slots=`<div class="ws-ranks">${[1,2,3,4,5,6].map(pos=>`<button class="${pos===view.slot?'is-selected':''}" onclick="selectWorkshopSlot(${pos})">${pos}号 · ${own.chips?.[pos-1]?chipIdentity(own.chips[pos-1])?esc(r.families[chipIdentity(own.chips[pos-1]).family].name):'旧芯片':'空位'}</button>`).join('')}</div>`;
 const bag=chipWorkshopItems(view.slot,true,own.chips||[]).filter(v=>v.count>0||v.id===own.chips?.[view.slot-1]);
 const inventory=`<section class="ws-list" data-artifact-inventory><small class="ws-kicker">CHIP MATRIX · SLOT ${view.slot}</small><h4>${view.slot}号位芯片背包</h4><div class="ws-inventory">${bag.map(v=>`<button type="button" data-workshop-item="${esc(v.id)}" data-artifact-quality="${esc(v.quality)}" aria-pressed="${info.selected?.id===v.id}" class="${info.selected?.id===v.id?'is-selected':''}" onclick="selectWorkshopItem(this.dataset.workshopItem)">${chipIconMarkup(v)}<span><b>${esc(v.name)}</b><small>${esc(v.effect)}</small></span><em>×${v.count}</em></button>`).join('')||'<p class="art-empty-inline">当前槽位暂无可用新版芯片，可前往随机召唤或转换旧芯片。</p>'}</div>${typeof openArtifactDraw==='function'?`<button type="button" class="ws-link" onclick="openArtifactDraw('chips')">前往芯片随机召唤 ›</button>`:''}</section>`;
 const rawSlotKey=own.chips?.[view.slot-1];
 let details=`<div class="art-empty-stage"><b>${rawSlotKey&&!i?'当前槽位装着旧版芯片':'当前编号槽位尚未装入芯片'}</b><p>${rawSlotKey&&!i?'请先卸下旧芯片并在库存管理页免费转换为 V4 新版芯片，保留原有等级与阶位。':'点击下方按钮或左侧六方矩阵槽位，从背包选装对应编号芯片后即可烧录程序、配置主频与重铸模块。'}</p>${info.open&&typeof workshopInventory==='function'?`<button type="button" class="ws-command" onclick="workshopInventory(true)">前往选装 / 转换芯片 ›</button>`:''}</div>`;
 if(i){
  const fam=r.families[i.family],progChoice=view.chipProgram&&fam.programs.includes(view.chipProgram)?view.chipProgram:(i.program||fam.programs[0]);
  const freqPool=r.frequencies[i.position-1].filter((_,idx)=>idx!==7||i.grade>=6);
 const freqDraft=view.chipFreqDraft?.key===chipKey(i)&&Array.isArray(view.chipFreqDraft.values)?view.chipFreqDraft.values:Array.from({length:q.frequencies},(_,n)=>i.frequencies[n]||'');
  const freqDiag=chipFrequencyDiagnostics(i,freqDraft);
  const lockMod=view.chipLock&&i.modules.includes(view.chipLock)?view.chipLock:'';
  const fillMode=i.modules.length<chipRandomModuleCount(i),reforgeBase=chipCurrency(i,2),reforgeCost=fillMode?0:reforgeBase*(lockMod?2:1);
  const feedUI=typeof artifactFeedBarHTML==='function'?artifactFeedBarHTML('chips',i,{selectAttr:'data-chip-stone',inputAttr:'data-chip-amount',submitHtml:button('feed','投入经验',i.level<150),hint:'仅可投入芯片、万能芯片强化石与芯片经验储备。'}):'<p class="art-note">材料投喂组件暂未就绪。</p>';
  const directed=i.program?chipDirected(i):[],preferred=r.programs[i.program]?.directed||[];
  const allSlots=[...directed.map((k,idx)=>({key:k,unlock:[1,25][idx],random:false,shifted:preferred[idx]&&preferred[idx]!==k})),...Array.from({length:Math.max(0,q.modules-2)},(_,idx)=>({key:i.modules[idx]||'',unlock:[50,75,100,125][idx],random:true,special:idx===q.modules-3&&i.grade>=7}))].slice(0,q.modules);
  const activeDraft=draft&&draft.girl_id===view.id&&draft.slot===view.slot&&draft.item===chipKey(i)?draft:null;
  const draftChoices=activeDraft?(Array.isArray(view.chipDraftPick)&&view.chipDraftPick.length===activeDraft.offers.length?view.chipDraftPick:activeDraft.offers.map(row=>row[0])):null;
  const draftDup=draftChoices?new Set(draftChoices).size!==draftChoices.length:false;
  let ascendHtml='';
  if(i.grade>=6&&i.grade<11){
   const ai=i.grade-6,nextQ=r.qualities[i.grade+1],needRank=r.ascend_ranks[ai],needCopies=r.ascend_copies[ai],needShards=fam.core?Math.floor((r.ascend_shards[ai]*3+1)/2):r.ascend_shards[ai];
   const redBlanks=chipBlankCount(i.base,'red'),coreOwned=SAVE.mats[`chip_core_${nextQ.id}`]||0;
   ascendHtml=`<div class="art-card-block art-ascend-block">
    <div class="art-sec-head"><h5>超限升华 · 晋升${esc(nextQ.name)}</h5><span class="art-pill-meta">继承等级、阶位、程序、主频与已解锁模块</span></div>
    <div class="art-req-chips">
     <span class="${i.level===150?'is-met':'is-miss'}">等级 ${i.level}/150</span>
     <span class="${i.rank>=needRank?'is-met':'is-miss'}">阶位 ${i.rank}/${needRank}阶</span>
     <span class="${redBlanks>=needCopies?'is-met':'is-miss'}">未培养同款绯红 ${redBlanks}/${needCopies}</span>
     <span class="${coreOwned>=1?'is-met':'is-miss'}">${esc(nextQ.name)}核心 ${coreOwned}/1</span>
     <span class="${shards>=needShards?'is-met':'is-miss'}">升华碎片 ${shards}/${needShards}</span>
    </div>
    ${button('ascend',`升华至${nextQ.name} · 绯红副本×${needCopies}＋${nextQ.name}核心×1＋碎片×${needShards}`,i.level===150&&i.rank>=needRank&&redBlanks>=needCopies&&coreOwned>=1&&shards>=needShards)}
   </div>`;
  }
  details=`
   <div class="art-hero-card" data-artifact-quality="${esc(i.quality)}">
    <div class="art-hero-icon">${chipIconMarkup(i)}</div>
    <div class="art-hero-meta">
     <div class="art-hero-badges">
      <span class="art-tag" data-artifact-quality="${esc(i.quality)}">${esc(q.name)}</span>
      <span class="art-tag">${esc(CHIP_BAND_NAMES[fam.band]||fam.band)}</span>
      ${fam.basic_only?'<span class="art-tag">基础系列</span>':fam.core?'<span class="art-tag is-gold">★ 核心芯片</span>':'<span class="art-tag">特效系列</span>'}
      <span class="art-tag">${i.position}号槽 · Lv.${i.level}/150 · ${i.rank}/60阶</span>
      ${info.locked?'<span class="art-tag is-warn">🔒 已锁定保护</span>':''}
     </div>
     <h5>${esc(chipName(i))} · Lv.${i.level} / ${i.rank}阶</h5>
     <div class="art-stat-strip">
      <span><small>固定底座</small><b>${esc(chipText(chipFlat(i)))}</b></span>
      <span><small>搭载程序</small><b>${fam.basic_only?'固定基础属性与原有基础套装':i.program?esc(`${r.programs[i.program].name} · ${r.programs[i.program].description}`):'尚未烧录程序（首次免费）'}</b></span>
     </div>
    </div>
   </div>
   <div class="art-card-block">
    <div class="art-sec-head"><h5>等级强化与升阶突破</h5><span class="art-pill-meta">每5阶固定底座 +${Math.round(100*(q.rank_flat??.1))}% · 经验 ${i.xp}/${chipXPNeed(i)||'满级'}</span></div>
    ${feedUI}
    ${i.quality === 'origin' ? '<small class="art-note">16 阶起百分比词条每阶增量提高 50%，20 阶起每 5 阶额外增加 2 阶基础增量。</small>' : ''}
        <div class="art-rank-wrap">
     ${chipRankCost(i)?`${artifactRankPicker('chips',i,chipRankCost(i))}<div class="ws-actions">${button('rank',`升至${i.rank+1}阶 · 同款副本${chipRankCost(i)}件`,!!artifactRankSelection('chips',i,chipRankCost(i)))}</div>`:'<p class="art-note">此品质或阶位不再继续升阶；星辉及以上高阶品质完整继承绯红阶段的阶位。</p>'}
    </div>
   </div>
   ${fam.basic_only?'<p class="art-note" data-basic-artifact>基础系列：升级、升阶与升华提升基础属性；特殊程序、主频、模块与共鸣由新系列承接。</p>':`<div class="art-card-block">
    <div class="art-sec-head"><h5>核心程序烧录</h5><span class="art-pill-meta">${i.program?`更换消耗 ${chipCurrency(i,4)} 码片`:'首次烧录免费'}</span></div>
    <div class="art-choice-cards">
     ${fam.programs.map(k=>{
      const p=r.programs[k],current=i.program===k,picked=progChoice===k;
      return `<button type="button" class="art-choice-card ${picked?'is-selected':''} ${current?'is-current':''}" data-chip-program-card="${esc(k)}" aria-pressed="${picked}" onclick="pickChipProgram('${esc(k)}')">
       <div class="art-choice-top"><b>${esc(p.name)}</b>${current?'<span class="art-badge is-ok">当前烧录</span>':picked?'<span class="art-badge is-gold">待烧录</span>':''}</div>
       <small>${esc(chipProgramBrief(k))}</small>
      </button>`;
     }).join('')}
    </div>
    <div class="art-inline-bar">
     <button type="button" class="art-selection-summary" data-chip-program value="${esc(progChoice)}" disabled>已选程序：${esc(r.programs[progChoice].name)}</button>
     ${button('program',`烧录程序 · ${i.program?chipCurrency(i,4)+'码片':'首次免费'}`,!!progChoice&&progChoice!==i.program)}
    </div>
   </div>
   <div class="art-card-block">
    <div class="art-sec-head"><h5>主频矩阵 · ${q.frequencies}条</h5><span class="art-pill-meta" data-chip-freq-status>${freqDiag.dup?'⚠️ 存在重复主频，请调整':freqDiag.traits>1?'⚠️ 特质频最多只能选1条':freqDiag.empty?'请选择全部主频槽位':i.frequencies.length?`保留原前序补选免费 · 更换 ${chipCurrency(i,2)} 码片`:'首次配置主频免费'}</span></div>
    <div class="art-freq-matrix">
     ${Array.from({length:q.frequencies},(_,n)=>{
      const curVal=freqDraft[n]||'';
      return `<div class="art-freq-row">
       <button type="button" class="art-selection-summary" data-chip-frequency value="${esc(curVal)}" disabled>第${n+1}条主频：${esc(r.effect_names[curVal]||'待选择')}</button>
       <div class="art-freq-pills" role="group" aria-label="第${n+1}条主频快捷点选">
        ${freqPool.map((k,idx)=>{
         const isTrait=idx>=6,active=curVal===k,usedElsewhere=freqDraft.some((v,m)=>m!==n&&v===k);
         return `<button type="button" class="art-freq-pill ${isTrait?'is-trait':''} ${active?'is-selected':''} ${usedElsewhere?'is-conflict':''}" aria-pressed="${active}" onclick="pickChipFrequency(${n},'${esc(k)}')">${isTrait?'★':''}${esc(r.effect_names[k]||k)}</button>`;
        }).join('')}
       </div>
      </div>`;
     }).join('')}
    </div>
    <div class="art-inline-bar">
     <small class="art-note">各条主频不得重复；带 ★ 的特质频全芯片最多选 1 条（第 2 特质频需绯红品质解锁）。</small>
     ${button('frequency',`确认主频 · ${i.frequencies.length?'更换'+chipCurrency(i,2)+'码片，保留旧选择补选免费':'首次免费'}`,freqDiag.valid)}
    </div>
   </div>
   <div class="art-card-block">
    <div class="art-sec-head"><h5>模块阵列与三选一重铸</h5><span class="art-pill-meta">${!i.program?'请先烧录程序解锁定向与随机模块':`已解锁 ${2+chipRandomModuleCount(i)}/${q.modules} 槽 · 点击🔒可保护1条随机模块`}</span></div>
    <div class="art-affix-grid">
     ${allSlots.map((slot,idx)=>{
      const mod=slot.key?r.modules[slot.key]:null,unlocked=i.level>=slot.unlock,isLocked=slot.random&&slot.key&&lockMod===slot.key;
      return `<div class="art-affix-card ${unlocked&&mod?'is-active':'is-locked'} ${isLocked?'is-protected':''}">
       <span class="art-affix-slot">#${idx+1}</span>
       <span class="art-sub-kind ${slot.random?'is-rng':'is-dir'}">${slot.random?(slot.special?'特质':'随机'):'定向'}</span>
       <div class="art-affix-main">
        <b>${mod?esc(mod.name):unlocked?'待补选模块':'随等级解锁'}</b>
        <small>${mod?esc(`${r.effect_names[mod.effect]||mod.effect}（权重 ${mod.value}）${slot.shifted?' · 顺延替补':''}`):`芯片达到 Lv.${slot.unlock} 解锁`}</small>
       </div>
       <em class="art-affix-gate">${unlocked?(mod?'✓ 已装载':'待免费补选'):`Lv.${slot.unlock}解锁`}</em>
       ${slot.random&&mod?`<button type="button" class="art-lock-btn ${isLocked?'is-on':''}" aria-pressed="${isLocked}" onclick="toggleChipModuleLock('${esc(slot.key)}')">${isLocked?'🔒 已锁':'🔓 保护'}</button>`:''}
      </div>`;
     }).join('')||'<p class="art-empty-inline">素白品质无模块槽位，提升品质后最多可装载 6 条模块。</p>'}
    </div>
    <div class="art-inline-bar">
     <button type="button" class="art-selection-summary" data-chip-lock value="${esc(lockMod)}" onclick="syncChipLockSelect('')" ${lockMod?'':'disabled'}>${lockMod?`保护：${esc(r.modules[lockMod].name)} · 点击取消`:'未保护随机模块'}</button>
     ${button('reforge',fillMode?'补选已解锁模块 · 免费保留现有模块':`重铸三选一 · ${reforgeCost}码片${lockMod?'（已锁1条）':'，保护一条费用翻倍'}`,!!i.program&&chipRandomModuleCount(i)>0&&!draft)}
    </div>
    ${activeDraft?`<div class="art-offer-panel">
     <div class="art-sec-head"><h5>模块三选一候选烧录</h5><span class="art-pill-meta">${draftDup?'⚠️ 不同槽位不能选择同一模块':'候选已由服务端保存，每行点选一项'}</span></div>
     ${activeDraft.offers.map((row,n)=>`<div class="art-offer-row">
      <button type="button" class="art-selection-summary" data-chip-module value="${esc(draftChoices[n])}" disabled>随机模块 ${n+1}：${esc(r.modules[draftChoices[n]].name)}</button>
      <div class="art-choice-cards">
       ${row.map(k=>{
        const m=r.modules[k],picked=draftChoices[n]===k,dupOther=draftChoices.some((v,idx)=>idx!==n&&v===k);
        return `<button type="button" class="art-choice-card ${picked?'is-selected':''} ${dupOther?'is-conflict':''}" data-chip-module-card="${n}:${esc(k)}" aria-pressed="${picked}" onclick="pickChipOfferCard(${n},'${esc(k)}')">
         <div class="art-choice-top"><b>${esc(m.name)}</b>${m.special?'<span class="art-badge is-gold">★ 特质</span>':''}${picked?'<span class="art-badge is-ok">已选</span>':''}</div>
         <small>${esc(r.effect_names[m.effect]||m.effect)} · 基准系数 ${m.value}</small>
        </button>`;
       }).join('')}
      </div>
     </div>`).join('')}
     <div class="ws-actions">
      ${button('choose','确认模块',!draftDup)}
      <button type="button" class="ws-command is-ghost" onclick="chipAction('cancel')">放弃候选（已付费用不退）</button>
     </div>
    </div>`:draft?`<div class="art-offer-panel"><p class="art-note">另一角色或槽位（${esc(draft.girl_id)} · ${draft.slot}号槽）有一份未完成的模块候选，请先处理或放弃。</p><button type="button" class="ws-command is-ghost" onclick="chipAction('cancel')">放弃未完成候选（费用不退）</button></div>`:''}
   </div>
   `}
   ${ascendHtml}
   ${fam.basic_only?'':`<details class="art-rule-drawer"><summary>? ${esc(fam.name)}系列 · 阶位里程碑与品质特效</summary>${(fam.milestone_descriptions||[]).map((v,n)=>`<p class="${i.rank>=[15,30,45,60][n]?'is-active':''}"><b>${[15,30,45,60][n]}阶</b>：${esc(v)}${i.rank>=[15,30,45,60][n]?' ✓ 已达成':''}</p>`).join('')}${(fam.quality_descriptions||[]).map((v,n)=>`<p class="${i.grade>=3+n*2?'is-active':''}"><b>${esc(r.qualities[3+n*2].name)}</b>：${esc(v)}${i.grade>=3+n*2?' ✓ 已解锁':''}</p>`).join('')}</details>`}`;
 }
 const selKey=selected?chipKey(selected):'',selCount=selKey?stock[selKey]||0:0;
 const salvageDustUnit=selected?chipCurrency(selected,1):0,salvageXPUnit=selected?Math.floor(chipInvestedXP(selected)*7/10):0;
 const aggBlanks=selected?chipBlankCount(selected.base,selected.quality):0;
 const transcodePos=view.chipTranscodePos||String(selected?.position||1);
 const legacyEntries=Object.entries(stock).filter(([k,n])=>n>0&&!k.startsWith('c4:'));
 const legacyChoice=legacyEntries.find(([key])=>key===view.chipLegacy)?.[0]||legacyEntries.find(([key])=>key===view.item)?.[0]||legacyEntries[0]?.[0]||'';
 const resonanceChoice=view.chipResonance||own.chip_resonance||'auto';
 const activeProtocols=Array.isArray(view.chipProtocols)?view.chipProtocols:(own.chip_protocols||[]);
 const pool=chipDrawPanel();
 return `<div class="chip-workshop">${!r.enabled?'<p class="ws-condition">新版芯片尚未开放，当前规则正在验收。</p>':''}${slots}<div class="ws-layout">${inventory}<section class="ws-detail art-cultivate-suite"><div class="art-sec-head"><h4>矩阵芯片舱</h4><div class="art-wallet-pills"><span>✦ 码片 <b>${dust.toLocaleString()}</b></span><span>◈ 升华碎片 <b>${shards.toLocaleString()}</b></span>${bank?`<span>⚡ 储备经验 <b>${bank.toLocaleString()}</b></span>`:''}</div></div>${details}<div class="ws-actions">${button('equip','装入所选芯片',info.open&&!!selected&&selCount>0)}${button('remove','卸下当前芯片',!!own.chips?.[view.slot-1])}<button type="button" class="ws-command" data-chip-action="lock" onclick="chipAction('lock')" ${!own.chips?.[view.slot-1]?'disabled':''}>${info.locked?'解除保护':'锁定芯片'}</button></div></section><section class="ws-paper art-mgmt-suite" data-artifact-management>
  <div class="art-wallet-strip">
   <span><b>码片</b><em>${dust.toLocaleString()}</em></span>
   <span><b>升华碎片</b><em>${shards.toLocaleString()}</em></span>
   <span><b>芯片券</b><em>${tickets.toLocaleString()}</em></span>
   <span><b>经验储备</b><em>${bank.toLocaleString()}</em></span>
  </div>
  <div class="art-mgmt-card">
   <div class="art-sec-head"><h4>批量分解回收</h4><span class="art-pill-meta">返还码片 + 70%投入经验</span></div>
   ${selected&&selCount>0?`<div class="art-selected-mini">${chipIconMarkup(selected)}<div><b>${esc(chipName(selected))} · Lv.${selected.level}/${selected.rank}阶</b><small>背包可用库存 ×${selCount}</small></div></div>
   <div class="art-batch-row">
    <label class="art-count-wrap"><span>分解数量 <output data-chip-salvage-amount>1</output> / ${selCount}</span><input data-chip-salvage-count aria-label="芯片分解数量" type="range" min="1" max="${selCount}" step="1" value="1" oninput="syncChipSalvagePreview(${salvageDustUnit},${salvageXPUnit},${selCount})"></label>
    ${[-1,1].map(delta=>`<button type="button" class="art-preset-btn" aria-label="${delta<0?'减少':'增加'}芯片分解数量" onclick="setChipSalvageCount(Number(document.querySelector('[data-chip-salvage-count]').value)+${delta},${salvageDustUnit},${salvageXPUnit},${selCount})">${delta>0?'+1':'−1'}</button>`).join('')}
    <div class="art-preset-group">
     ${[1,5,10,selCount].filter((v,idx,arr)=>v>=1&&v<=selCount&&arr.indexOf(v)===idx).map(v=>`<button type="button" class="art-preset-btn" onclick="setChipSalvageCount(${v},${salvageDustUnit},${salvageXPUnit},${selCount})">${v===selCount&&v>1?`全部(${v})`:`×${v}`}</button>`).join('')}
    </div>
   </div>
   <output class="art-refund-preview" data-chip-salvage-preview>预计返还：码片 ×${salvageDustUnit.toLocaleString()} · 芯片经验储备 +${salvageXPUnit.toLocaleString()}</output>`:`<p class="art-empty-inline">请先在左侧芯片背包点选有库存的新版芯片（已装配芯片受保护不会误拆）。</p>`}
   ${button('salvage',selected&&selCount>0?'分解所选芯片 · 返还码片与70%经验':'分解所选库存芯片',!!selected&&selCount>0)}
  </div>
  <div class="art-mgmt-card">
   <div class="art-sec-head"><h4>编号转码与三合一聚合</h4><span class="art-pill-meta">转码改槽位 · 3件未培养同款升品质</span></div>
   <div class="art-sub-tabs" role="group" aria-label="目标芯片槽位">${[1,2,3,4,5,6].map(n=>`<button type="button" class="art-preset-btn ${String(n)===String(transcodePos)?'is-accent':''}" onclick="pickChipTranscodePos('${n}')" ${selected?.position===n?'disabled':''}>转至${n}号</button>`).join('')}</div>
   <div class="art-inline-bar">
    <button type="button" class="art-selection-summary" data-chip-position value="${esc(transcodePos)}" disabled>新编号：${esc(transcodePos)}号</button>
    ${button('transcode',selected?`转码至${transcodePos}号 · ${chipCurrency(selected,3)}码片`:'转码所选芯片 · 3倍品质码片',!!selected&&selCount>0&&String(transcodePos)!==String(selected.position)&&dust>=chipCurrency(selected,3))}
   </div>
   ${selected?`<div class="art-req-chips"><span class="${aggBlanks>=3?'is-met':'is-miss'}">未培养同款副本 ${aggBlanks}/3</span><span class="${selected.grade<6?'is-met':'is-miss'}">${selected.grade<6?`可聚合晋升 ${esc(r.qualities[selected.grade+1].name)}`:'绯红及以上请通过超限升华晋升'}</span></div>`:''}
   ${button('aggregate','三片同款聚合 · 仅消耗未培养副本',!!selected&&selected.grade<6&&aggBlanks>=3&&selected.level===1&&selected.rank===1&&selected.xp===0)}
  </div>
  <div class="art-mgmt-card">
   <div class="art-sec-head"><h4>旧版芯片无损转换</h4><span class="art-pill-meta">免费继承等级与阶位</span></div>
   <div class="art-inline-bar">
    <div class="art-choice-cards" role="group" aria-label="旧版芯片库存">${legacyEntries.map(([key,n])=>`<button type="button" class="art-choice-card" data-chip-legacy-card="${esc(key)}" aria-pressed="${legacyChoice===key}" onclick="pickChipLegacy(this.dataset.chipLegacyCard)">${esc(typeof artifactMaterialName==='function'?artifactMaterialName(key):key)} ×${n}</button>`).join('')}</div>
    <button type="button" class="art-selection-summary" data-chip-legacy value="${esc(legacyChoice)}" disabled>${legacyChoice?`已选：${esc(typeof artifactMaterialName==='function'?artifactMaterialName(legacyChoice):legacyChoice)}`:'暂无待转换旧芯片'}</button>
    ${button('convert','转换所选旧芯片1件 · 免费',legacyEntries.length>0)}
   </div>
   <small class="art-note">保留原系列、编号、等级与阶位，当前经验按比例换算；已装备旧芯片须先卸下。转换后仍为基础系列。</small>
  </div>
  ${pool}${chipExchangePanel()}
 </section></div>
 <section class="ws-paper art-resonance-card">
  ${chipLedgerMarkup(view)}
  <div class="art-card-block">
   <div class="art-sec-head"><h5>品质共鸣与双修协议配置</h5><span class="art-pill-meta">双修最多选 2 条（已选 ${activeProtocols.length}/2，未选则自动）</span></div>
   <div class="art-inline-bar">
    <div class="art-choice-cards" role="group" aria-label="芯片品质共鸣">${[['auto','自动最高'],...r.qualities.map(q=>[q.id,q.name])].map(([key,label])=>`<button type="button" class="art-preset-btn" data-chip-resonance-card="${key}" aria-pressed="${resonanceChoice===key}" onclick="pickChipResonance('${key}')">${esc(label)}</button>`).join('')}</div>
    <button type="button" class="art-selection-summary" data-chip-resonance value="${esc(resonanceChoice)}" disabled>当前选择：${esc(r.qualities.find(q=>q.id===resonanceChoice)?.name||'自动最高')}</button>
    ${button('resonate','保存品质共鸣')}
   </div>
   <div data-feature="chipProtocol" class="art-protocol-grid" role="group" aria-label="双修协议点选卡">
    ${Object.entries(r.pairs).map(([k,v])=>{
     const picked=activeProtocols.includes(k),fams=(v.families||[]).map(f=>r.families[f]?.name||f).join('＋');
     return `<button type="button" class="art-choice-card ${picked?'is-selected':''}" data-chip-protocol-card="${esc(k)}" aria-pressed="${picked}" onclick="toggleChipProtocolCard('${esc(k)}')">
      <div class="art-choice-top"><b>${esc(v.name)}</b><span class="art-badge ${picked?'is-gold':''}">${esc(fams)}</span></div>
      <small>${esc([chipText(v.bonus||{}),chipText(v.effects||{})].filter(Boolean).join(' · '))}</small>
     </button>`;
    }).join('')}
   </div>
   <div data-feature="chipProtocol" class="art-inline-bar">
    <output class="art-selection-summary" data-chip-protocol>${activeProtocols.length?activeProtocols.map(key=>esc(r.pairs[key].name)).join(' ＋ '):'自动匹配双修协议'}</output>
    ${activeProtocols.length?`<button type="button" class="art-preset-btn" onclick="clearChipProtocolCards()">恢复自动匹配</button>`:''}
    ${button('protocol','保存双修选择（未选则自动）')}
   </div>
   <details class="art-rule-drawer"><summary>? 芯片套装、相邻链路与三联规则</summary><p>系列 2 / 4 / 6 件逐档累计，分别按第 2 / 4 / 6 高品质结算；恰为 2 / 4 / 6 件时数值 ×1.2（机制次数与概率不放大）。</p><p>相邻编号（1-2 / 2-3 / 3-4 / 4-5 / 5-6 / 6-1）同系列形成链路，按两端最低品质结算。三联与三频合谐按六槽组成自动判定。</p></details>
  </div>
 </section></div>`;
}
function pickChipProgram(key){
 const view=typeof currentWorkshop==='function'?currentWorkshop():null;if(!view)return;
 view.chipProgram=key;
 const sel=document.querySelector('[data-chip-program]');if(sel)sel.value=key;
 if(typeof paintWorkshop==='function')paintWorkshop('[data-chip-program]');
}
function syncChipFrequencyDraft(){
 const view=typeof currentWorkshop==='function'?currentWorkshop():null;if(!view)return;
 const own=SAVE?.girls?.[view.id],i=chipIdentity(own?.chips?.[view.slot-1]);if(!i)return;
 view.chipFreqDraft={key:chipKey(i),values:Array.from(document.querySelectorAll('[data-chip-frequency]'),s=>s.value)};
 if(typeof paintWorkshop==='function')paintWorkshop();
}
function pickChipFrequency(slotIndex,freqKey){
 const view=typeof currentWorkshop==='function'?currentWorkshop():null;if(!view)return;
 const own=SAVE?.girls?.[view.id],i=chipIdentity(own?.chips?.[view.slot-1]);if(!i)return;
 const selects=Array.from(document.querySelectorAll('[data-chip-frequency]'));
 if(selects[slotIndex])selects[slotIndex].value=selects[slotIndex].value===freqKey?'':freqKey;
 view.chipFreqDraft={key:chipKey(i),values:selects.map(s=>s.value)};
 if(typeof paintWorkshop==='function')paintWorkshop();
}
function toggleChipModuleLock(modKey){
 const view=typeof currentWorkshop==='function'?currentWorkshop():null;if(!view)return;
 view.chipLock=view.chipLock===modKey?'':modKey;
 const sel=document.querySelector('[data-chip-lock]');if(sel)sel.value=view.chipLock;
 if(typeof paintWorkshop==='function')paintWorkshop('[data-chip-lock]');
}
function syncChipLockSelect(val){
 const view=typeof currentWorkshop==='function'?currentWorkshop():null;if(!view)return;
 view.chipLock=val||'';
 if(typeof paintWorkshop==='function')paintWorkshop('[data-chip-lock]');
}
function pickChipOfferCard(rowIndex,modKey){
 const view=typeof currentWorkshop==='function'?currentWorkshop():null;
 const selects=Array.from(document.querySelectorAll('[data-chip-module]'));
 if(selects[rowIndex])selects[rowIndex].value=modKey;
 if(view)view.chipDraftPick=selects.map(s=>s.value);
 if(typeof paintWorkshop==='function')paintWorkshop();
}
function syncChipModuleOfferSelect(){
 const view=typeof currentWorkshop==='function'?currentWorkshop():null;
 if(view)view.chipDraftPick=Array.from(document.querySelectorAll('[data-chip-module]'),s=>s.value);
 if(typeof paintWorkshop==='function')paintWorkshop();
}
function toggleChipProtocolCard(pairKey){
 const view=typeof currentWorkshop==='function'?currentWorkshop():null;if(!view)return;
 if(!chipRules()?.pairs?.[pairKey])return;
 const own=SAVE?.girls?.[view.id];
 const cur=Array.isArray(view.chipProtocols)?[...view.chipProtocols]:[...(own?.chip_protocols||[])];
 const idx=cur.indexOf(pairKey);
 if(idx>=0)cur.splice(idx,1);
 else{if(cur.length>=2)cur.shift();cur.push(pairKey);}
 view.chipProtocols=cur;
 if(typeof paintWorkshop==='function')paintWorkshop();
}
function clearChipProtocolCards(){
 const view=typeof currentWorkshop==='function'?currentWorkshop():null;if(!view)return;
 view.chipProtocols=[];
 if(typeof paintWorkshop==='function')paintWorkshop();
}
function pickChipLegacy(key){
 const view=currentWorkshop();if(!view||view.tab!=='chips'||!chipLegacyStock().some(([id])=>id===key))return;
 view.chipLegacy=key;if(typeof paintWorkshop==='function')paintWorkshop();
}
function pickChipResonance(quality){
 const view=currentWorkshop();if(!view||view.tab!=='chips'||quality!=='auto'&&!chipRules().qualities.some(q=>q.id===quality))return;
 view.chipResonance=quality;if(typeof paintWorkshop==='function')paintWorkshop();
}
function setChipSalvageCount(n,dustUnit,xpUnit,max){
 const input=document.querySelector('[data-chip-salvage-count]');if(!input)return;
 input.value=String(Math.max(1,Math.min(max,n)));
 syncChipSalvagePreview(dustUnit,xpUnit,max);
}
function syncChipSalvagePreview(dustUnit,xpUnit,max){
 const input=document.querySelector('[data-chip-salvage-count]'),out=document.querySelector('[data-chip-salvage-preview]');
 if(!input||!out)return;
 const n=Math.max(1,Math.min(max,Math.floor(Number(input.value)||1)));
 input.value=String(n);
 const amount=document.querySelector('[data-chip-salvage-amount]');if(amount)amount.textContent=String(n);
 out.textContent=`预计返还：码片 ×${(dustUnit*n).toLocaleString()} · 芯片经验储备 +${(xpUnit*n).toLocaleString()}`;
}
function pickChipTranscodePos(pos){
 const view=typeof currentWorkshop==='function'?currentWorkshop():null;if(!view)return;
 view.chipTranscodePos=String(pos);
 const sel=document.querySelector('[data-chip-position]');if(sel)sel.value=String(pos);
 if(typeof paintWorkshop==='function')paintWorkshop('[data-chip-position]');
}
let chipPending=null;
async function chipMutate(action,fields){const view=currentWorkshop(),epoch=Store.sessionEpoch;if(!view||chipPending?.epoch===epoch)return;const pending={epoch};chipPending=pending;try{const result=await Store.mutate(action,fields);if(!result||epoch!==Store.sessionEpoch||!Store.ready())return;refreshCultivationViews(view.id);toast(result.drops?.join(' · ')||'芯片配置已保存');return result;}finally{if(chipPending===pending)chipPending=null;}}
function chipCopies(i,count,blank=false,quality=i.quality){const result={};let left=count;for(const [key,n] of Object.entries(SAVE.chip_inventory||{}).sort(([a],[b])=>a.localeCompare(b))){const copy=chipIdentity(key);if(!copy||copy.base!==i.base||copy.quality!==quality||blank&&(copy.level!==1||copy.rank!==1||copy.xp!==0)||n<1)continue;const take=Math.min(left,n);result[key]=take;left-=take;if(!left)return result;}return null;}
async function chipAction(action){
 const view=currentWorkshop();if(!view||view.tab!=='chips')return;const info=workshopSlotInfo(view),own=SAVE.girls[view.id],i=chipIdentity(own.chips?.[view.slot-1]),selected=chipIdentity(view.item)||info.selected?.refine,q=s=>document.querySelector(`[data-chip-${s}]`)?.value;
 let fields={girl_id:view.id,count:view.slot,item_id:i&&chipKey(i)};
 if(i&&chipRules().families[i.family].basic_only&&['program','frequency','reforge','choose'].includes(action))return;
 if(action==='cancel')fields={};else if(action==='equip'){if(!selected)return;return chipMutate('chip_equip',{girl_id:view.id,count:view.slot,item_id:chipKey(selected)});}else if(action==='remove')return chipMutate('chip_remove',{girl_id:view.id,count:view.slot});else if(action==='lock')return chipMutate('chip_lock',{girl_id:view.id,count:view.slot,enabled:!info.locked});
 else if(action==='convert'){if(!q('legacy'))return;fields={item_id:q('legacy'),count:1};}
 else if(['salvage','transcode','aggregate'].includes(action)){
  const stockCount=selected?SAVE.chip_inventory?.[chipKey(selected)]||0:0;
  if(!selected||!stockCount)return;
  const count=action==='salvage'?Math.max(1,Math.min(10000,stockCount,Math.floor(Number(q('salvage-count'))||1))):1;
  fields={item_id:chipKey(selected),count};
  if(action==='transcode')fields.choice=q('position');
  if(action==='aggregate'){fields.materials=chipCopies(selected,3,true);if(!fields.materials)return toast('需要3件同款、同品质且未培养的芯片');}
 }
 else if(['protocol','resonate'].includes(action)){fields={girl_id:view.id,choice:action==='resonate'?q('resonance'):(Array.isArray(view.chipProtocols)?view.chipProtocols:own.chip_protocols||[]).join(',')||'auto'};}
 else{
  if(!i||info.locked)return;
  if(action==='feed'){const n=Number(q('amount')),key=q('stone');if(!Number.isSafeInteger(n)||n<1||n>10000||artifactMaterialStock('chips',key)<n)return;fields.materials={[key]:n};}
  if(action==='rank'){fields.materials=artifactRankSelection('chips',i,chipRankCost(i));if(!fields.materials)return toast('请先选足同款芯片材料');}
  if(action==='program')fields.choice=q('program');
  if(action==='frequency')fields.choice=Array.from(document.querySelectorAll('[data-chip-frequency]')).map(s=>s.value).join(',');
  if(action==='reforge'&&q('lock'))fields.choice=q('lock');
  if(action==='choose')fields.choice=Array.from(document.querySelectorAll('[data-chip-module]')).map(s=>s.value).join(',');
  if(action==='ascend'){fields.materials=chipCopies(i,chipRules().ascend_copies[i.grade-6],true,'red');if(!fields.materials)return toast('同款未培养绯红副本不足');}
 }
 if(fields.materials&&(action!=='feed'||Object.keys(fields.materials).some(k=>chipIdentity(k)||typeof artifactIdentity==='function'&&artifactIdentity(k)))&&!await confirmArtifactMaterials(fields.materials,action==='rank'?'升阶':action==='aggregate'?'聚合':action==='feed'?'吞噬升级':'升华'))return;
 if(['salvage','transcode','convert','cancel'].includes(action)&&!await window.workshopConfirm({salvage:`确认分解 ${selected?chipName(selected):'所选芯片'} ×${fields.count||1}？`,transcode:'确认消耗码片转码？主频将清空，需要重新选择。',convert:'确认把所选旧芯片转换为新版？培养保留，底座和套装将按新版计算。',cancel:'确认放弃已保存的模块候选？费用不退。'}[action]))return;
 return chipMutate('chip4_'+action,fields);
}
const CHIP_BANDS={offense:'输出：破阵／燎星／裂隙／熔核',guard:'守护：壁垒／镇岳／再生／棱镜',rhythm:'节奏：流光／时隙／迅驰／信标'};
function chipLegacyStock(){
 return Object.entries(SAVE.chip_inventory||{}).filter(([key,n])=>n>0&&!key.startsWith('c4:')&&artifactIdentity(key)?.chip);
}
function chipLegacyBagPanel(){
 const stock=chipLegacyStock();if(!stock.length)return '';
 return `<section class="ws-paper" data-chip-legacy-bag><h4>旧芯片 · ${stock.reduce((sum,[,n])=>sum+n,0)}件</h4><p>旧芯片仍保留，可前往工坊转换；已装备的旧芯片须先卸下。</p>${stock.map(([key,n])=>`<button class="ws-command" data-legacy-chip="${esc(key)}" onclick="openLegacyChip(this.dataset.legacyChip)">${esc(artifactMaterialName(key))} ×${n}</button>`).join('')}</section>`;
}
function openLegacyChip(key){
 if(!Store.ready())return;
 const entry=chipLegacyStock().find(([id])=>id===key);if(!entry)return;
 showInventoryInfo(artifactMaterialName(key),'旧芯片可在伙伴工坊中转换；已装备的旧芯片须先卸下。',entry[1]);
}
async function syncChipDraw(source='workshop'){
 if(!Store.ready())return;
 const epoch=Store.sessionEpoch,view=currentWorkshop();
 if(!await Store.refresh()||epoch!==Store.sessionEpoch||!Store.ready())return;
 if(source==='pool'){
  if(document.body.dataset.page==='page-gacha'&&drawPoolState().id==='chips')renderArtifactPool();
 }else if(view&&currentWorkshop()===view)refreshCultivationViews(view.id);
}
function chipDrawPanel(source='workshop'){
 const free=artifactFreeToday('chip_ticket'),price=workshopRules().draw_token,tickets=SAVE.mats.chip_ticket||0;
 const busy=!chipRules()?.enabled;
 return `<div class="art-mgmt-card"><div class="art-sec-head"><h4>芯片随机召唤</h4><span class="art-pill-meta">芯片券 ×${tickets.toLocaleString()} · 代币 ${(SAVE.token||0).toLocaleString()}</span></div><small class="art-note">全部频段随机抽取；每日免费单抽独立保留（00:00重置）。券够整批用券，否则整批用代币。80%芯片、20%强化石；新增芯片可出白、绿、蓝、紫，金色及以上仅出原有芯片，高阶五档由升华获得。</small><div class="ws-actions"><button type="button" class="ws-command" data-chip-payment="free" ${busy||free===false?'disabled':''} onclick="${free===null?`syncChipDraw('${source}')`:`chipDraw(1,'free','${source}')`}">${free===null?'同步今日免费次数':free?'✦ 今日免费单抽':'今日免费已用'}</button>${[1,10,100].map(n=>{
  const ticket=tickets>=n,cost=ticket?n:price*n,available=ticket||Number.isSafeInteger(price)&&price>0&&(SAVE.token||0)>=cost;
  return `<button type="button" class="ws-command" data-chip-payment="auto" data-chip-draw="${n}" onclick="chipDraw(${n},'auto','${source}')" ${busy||!available?'disabled':''}>${n}抽 · ${cost}${ticket?'券':'代币'}</button>`;
 }).join('')}</div></div>`;
}
function selectChipBand(band,source='workshop'){
 if(!Store.ready()||!Object.hasOwn(CHIP_BANDS,band))return;
 const context=source==='pool'?drawPoolState():currentWorkshop();
 if(!context)return;
 context.chipBand=band;
 if(source==='pool')renderArtifactPool();
 else if(typeof paintWorkshop==='function')paintWorkshop('[data-chip-band]');
}
function renderChipPool(body){
 const state=drawPoolState(),quality=state.quality||'purple';
 const items=artifactPoolItems('chips',quality);
 const grades=Store.profile.artifact_grades.qualities;
 const origin=artifactReturnOrigin(),ore=SAVE.mats.forge_ore||0,price=workshopRules().ticket_ore;
 const ticketCount=SAVE.mats.chip_ticket||0;
 body.innerHTML=`<div class="ws-draw-head"><div class="ws-draw-head-brand"><img class="ws-draw-emblem" src="assets/ui/stage3/pool-chips.webp" alt="" aria-hidden="true"><div><small class="ws-kicker">✦ CHIP MATRIX · 芯片召唤</small><h2>芯片矩阵</h2><p>先抽品质，再从该品质的${items.length}种芯片中等概率抽取；每种 1/${items.length}。新增芯片可出白、绿、蓝、紫，金色及以上仅出原有芯片。</p></div></div><strong class="at-ticket-count"><span>芯片券 <b>×${ticketCount}</b></span></strong>${origin?'<button type="button" class="ws-command" onclick="returnFromArtifactDraw()">‹ 返回原装配位置</button>':''}</div><div class="ws-draw-layout"><section class="ws-draw-catalog"><fieldset class="ws-pool-qualities"><legend>芯片条件品质概率</legend>${grades.map(q=>`<button type="button" data-pool-quality="${q.id}" aria-pressed="${q.id===quality}" onclick="selectArtifactPoolQuality('${q.id}')"><i aria-hidden="true"></i>${esc(q.name)} · <b>${q.weight/100}%</b></button>`).join('')}</fieldset><div class="ws-artifact-grid">${items.map(i=>`<div data-chip-template="${i.id}" data-artifact-quality="${esc(i.quality)}">${chipIconMarkup(i)}<b>${esc(i.name)}</b><small>${esc(i.effect)}</small></div>`).join('')}</div></section><section class="ws-draw-controls">${chipDrawPanel('pool')}<h4>兑换召唤券</h4><p>星锻矿 ${ore}/${price}</p><button type="button" class="ws-command" ${ore<price?'disabled':''} onclick="convertArtifactTicket()">兑换1张芯片券</button><div class="ws-draw-receipt" aria-live="polite"><h4>本次结果</h4>${workshopDrawReceipt('chips',items)}</div></section></div>`;
}
async function chipDraw(n,method='auto',source='workshop'){
 if(!Store.ready()||!chipRules()?.enabled||![1,10,100].includes(n)||!['auto','free','ticket','token'].includes(method))return;
 const view=currentWorkshop(),pool=source==='pool';
 if(pool?(document.body.dataset.page!=='page-gacha'||drawPoolState().id!=='chips'):view?.tab!=='chips')return;
 const free=artifactFreeToday('chip_ticket'),price=workshopRules().draw_token;
 if(method==='free'){
  if(free!==true||n!==1)return;
 }else{
  method='auto';
  if((SAVE.mats.chip_ticket||0)<n&&(!Number.isSafeInteger(price)||price<1||(SAVE.token||0)<price*n))return;
 }
 const epoch=Store.sessionEpoch;if(chipPending?.epoch===epoch)return;
 const pending={epoch},receipt=pool?drawPoolState():null;chipPending=pending;
 try{
  const result=await Store.mutate('chip4_draw',{item_id:SAVE.daily.date,choice:`all:${method}`,count:n});
  if(!result||epoch!==Store.sessionEpoch||!Store.ready())return;
  if(pool){
   if(drawPoolState()!==receipt||receipt.id!=='chips')return;
   receipt.drops=Array.isArray(result.drops)?result.drops:[];
   receipt.loot=Array.isArray(result.artifact_loot)?result.artifact_loot:[];
   if(document.body.dataset.page==='page-gacha'){
    renderArtifactPool();
    if(typeof playCardSummonAnimation==='function')void playCardSummonAnimation();
   }
   if(typeof renderTopbar==='function')renderTopbar();
  }else if(currentWorkshop()===view){
   if(source==='submodal'&&typeof wsSubmodalState==='object'&&wsSubmodalState?.kind==='chips')wsSubmodalState.lastLoot=result.artifact_loot||[];
   refreshCultivationViews(view.id);
  }
  const paid=result.artifact_payment;
  toast(paid?.resource==='free'?'今日免费芯片已到账':paid?`已扣除${paid.amount}${paid.resource==='token'?'代币':'芯片券'}`:(result.drops||[]).join(' · ')||'芯片召唤已到账');
  return result;
 }finally{if(chipPending===pending)chipPending=null;}
}
