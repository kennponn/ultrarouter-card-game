function gemsRankSteps(item) {
  const late = item.quality === 'stellar' ? Math.max(0, item.rank - 15) : 0;
  return item.rank - 1 + late * .5 + 2 * Math.floor(late / 5);
}
function gemRules() { return Store.profile?.gems; }
function gemIdentity(key) {
  const r=gemRules(); if (!r || typeof key!=="string" || key.length>200) return null;
  const p=key.split(":"); if(p.length!==9 || p[0]!=="g2")return null;
  const [,family,quality,tendency,L,R,X,rolls,C]=p, f=r.families[family], grade=r.qualities.findIndex(q=>q.id===quality);
  if(!f || grade<0 || f.core && grade<3 || !f.tendencies.includes(tendency) || ![L,R,X,C].every(v=>/^(0|[1-9]\d*)$/.test(v)))return null;
  const item={base:family,family,quality,grade,tendency,level:Number(L),rank:Number(R),xp:Number(X),rolls:rolls?rolls.split(","):[],legacy:Number(C),gem2:true,chip:false,standard:"blue"};
  if(item.level<1 || item.level>150 || item.rank<1 || item.rank>60 || item.legacy>100000 || item.xp<0 || (item.level===150 ? item.xp!==0 : item.xp>=gemXPNeed(item)))return null;
  if(item.rolls.length!==Math.max(0,r.qualities[grade].sub_count-2)&&!(f.basic_only&&item.rolls.length===0) || new Set(item.rolls).size!==item.rolls.length || item.rolls.some((s,i)=>!r.subs[s] || r.special_subs.includes(s)!==(i===2)))return null;
  return item;
}
function gemKey(i) { return `g2:${i.family}:${i.quality}:${i.tendency}:${i.level}:${i.rank}:${i.xp||0}:${i.rolls.join(",")}:${i.legacy||0}`; }
function gemXPNeed(i) { return i.level>=150?0:Math.ceil((40+12*(i.level-1)+2*(i.level-1)**2)*gemRules().qualities[i.grade].cost*(gemRules().families[i.family].core?1.5:1)-1e-9); }
function gemRankCost(i) { return i.rank>=1&&i.rank<60?gemRules().rank_copies[i.rank-1]:0; }
function gemDirected(i) {
  const r=gemRules(), used=new Set(i.rolls), pool=Object.keys(r.subs).sort();
  return r.tendencies[i.tendency].directed.map(s=>{const key=used.has(s)?pool.find(k=>!used.has(k)&&!r.special_subs.includes(k)):s;used.add(key);return key;});
}
function gemFixedBase(q,level,rank,scale){
  const l=level-1,k=1+(q.rank_flat??.08)*Math.floor(rank/10);
  return Math.floor((scale*(10*q.base+q.growth*l+.004*q.acceleration*l*l)+9*Math.floor(scale*10*q.base+1e-9))*k+1e-9);
}
function gemFixedStat(grade,level,rank,stat,scale){
  const r=gemRules(),maximum=Math.max(scale,...Object.values(r.families).map(f=>f.flat[stat]||0));let floor=0;
  for(let n=0;n<grade;n++)floor=Math.max(floor,gemFixedBase(r.qualities[n],level,rank,maximum))+1;
  return Math.max(floor,gemFixedBase(r.qualities[grade],level,rank,scale));
}
function gemBonuses(i) {
  const r=gemRules(),q=r.qualities[i.grade],f=r.families[i.family],t=r.tendencies[i.tendency],flat={},bonus={},subs=[];
  const add=(values,scale=1)=>Object.entries(values).forEach(([k,v])=>bonus[k]=(bonus[k]||0)+v*scale);
  const l=i.level-1;
  for(const [stat,scale] of Object.entries(f.flat)){
    flat[stat]=gemFixedStat(i.grade,i.level,i.rank,stat,scale)+Math.floor((i.legacy||0)*scale/4);
  }
  const budget=(q.budget+gemsRankSteps(i) * q.rank_budget)*(f.core?1.4:1);
  for(const [stat,share] of Object.entries(t.shares)){let value=budget*share*r.conversion[stat];if(stat==="rage")value=Math.max(1,Math.round(value));add({[stat]:value});}
  if(f.basic_only)return {flat,bonus,subs};
  [...gemDirected(i),...i.rolls].slice(0,q.sub_count).forEach((key,n)=>{const sub=r.subs[key],unlock=[1,20,50,90,130][n],scale=n===4?1:q.sub_power*(.4+.6*l/149)*(1+.08*Math.floor(i.rank/10)),value=sub.value*scale;subs.push({key,name:sub.name,effect:sub.effect,value,unlock,active:i.level>=unlock,random:n>=2});if(i.level>=unlock)add({[sub.effect]:value});});
  if(i.grade>=3){add(t.effects,1+.5*(i.grade-3));const scale=f.core?1+.25*[6,18,36,60].filter(n=>i.rank>=n).length:1;f.quality.slice(0,i.grade-2).forEach(e=>add(e,scale));}
  f.milestones.forEach((e,n)=>{if(i.rank>=[10,20,40,60][n])add(e);});
  return {flat,bonus,subs};
}
const GEM_EFFECT_NAMES={atk:"攻击",hp:"生命",def:"防御",spd:"速度",cr:"暴击",cd:"暴伤",skill:"怒气技伤",leech:"吸血",counter:"防御反震",reduction:"减伤",heal:"治疗及护盾",shield:"开场护盾",rage:"开场怒气",rage_gain:"怒气获取",crit_reduce:"额外暴伤减免",pierce:"无视防御",normal_extra:"普攻追击",execute:"低血斩杀",regen:"回合回复",first_speed:"首回合速度",crit_rage:"暴击回怒",hit_rage:"受击回怒",kill_heal:"击杀回血",first_guard:"首次受击减伤",overflow:"溢出治疗转盾",overflow_cap:"溢出盾上限",high_skill:"高血目标技伤",crit_follow:"暴击后下次普攻追加",low_leech:"低血额外吸血",hp_counter:"生命反伤",armor_stack:"每层岩甲防御",ally_guard:"最低血友方减伤",shield_break:"破盾回血",low_rage_gain:"低怒回怒效率",wind_rage:"普攻15%概率回怒",crit_pierce:"暴击穿透",vulnerable:"暴击易伤",execute_skill:"低血目标技伤",cast_refund:"每回合施法返怒",low_heal:"低血受治疗",rage_store:"溢出怒气转存",crit_next_skill:"暴击后下次技伤",burn:"灼烧攻击系数",skill_kill_rage:"技能击杀返怒",skill_kill_atk:"技能击杀攻击",ally_shield:"回合友方护盾",heal_cleanse:"治疗净化数量",shield_reduction:"持盾减伤",normal_rage:"普攻回怒",extra_normal:"额外普攻系数",crit_leech:"暴击吸血",crit_round_rage:"每回合暴击回怒",crit_overflow:"溢出暴击转暴伤",crit_scorch:"暴击25%追加系数",skill_cd:"技能暴伤",kill_rage:"击杀回怒",round_shield:"回合护盾",shield_counter:"持盾反震",meteor:"流星普攻系数",meteor_rage:"流星回怒",low_damage:"低血伤害",low_double_leech:"低血吸血翻倍",cast_team_shield:"施法全队护盾",round_rage:"回合回怒",immortal:"全队一次不灭护盾",starfall:"星陨系数",low_atk:"低血攻击",first_skill:"首回合技伤",shield_rage_gain:"持盾怒气获取",first_cast:"首次技伤",first_refund:"首次返怒"};
Object.assign(GEM_EFFECT_NAMES,{"shield_strip": "命中削除当前护盾", "shield_cut": "命中降低目标受盾", "heal_cut": "命中降低目标受治疗", "counter_cut": "命中压制目标反伤"});
const EQUIPMENT_COUNTERPLAY_NOTE="暴伤防护只削减额外暴伤，最高100%；装备灼烧每目标每回合共用24%最大生命额度，熔毁另有12%额度，均在减伤前计算。直接攻击每目标每回合触发一次；削盾上限40%，不算伤害或触发破盾奖励。抑盾/减疗上限80%，反伤压制上限70%；持续当前及下一回合，同类取较强值，较弱效果不延长较强效果。可净化、可被减益免疫；灼烧减疗取较强值，侵蚀减半独立结算；保命设定生命不受减疗影响。追击和持续伤害不触发这些命中特效。";
function equipmentCounterplayNote(values){return ["shield_strip","shield_cut","heal_cut","counter_cut"].some(k=>values[k]>0)?`<p class="art-note">${esc(EQUIPMENT_COUNTERPLAY_NOTE)}</p>`:"";}
const GEM_FAMILY_COLORS={cinder:"#e76f46",verdant:"#42ba8d",tideglass:"#4a8fcb",stormglass:"#5acadd",nightprism:"#a466dc",ruby:"#d6455d",jade:"#2f9e77",sapphire:"#3578d4",wind:"#22a8be",amethyst:"#9158d6",amber:"#df9226",obsidian:"#52649e",moon:"#5f92d9",garnet:"#b83355",orbit:"#369fb5"};
function gemEffectText(values,flat=false) { return Object.entries(values).filter(([,v])=>v>0).map(([k,v])=>`${GEM_EFFECT_NAMES[k]||k} +${Number(v.toFixed(2))}${flat||["rage","crit_rage","hit_rage","normal_rage","kill_rage","cast_refund","round_rage","first_refund","crit_round_rage","wind_rage","meteor_rage","skill_kill_rage","heal_cleanse","low_double_leech","crit_overflow"].includes(k)?"":"%"}`).join(" · "); }
function gemTemplate(family,quality="blue") {
  const r=gemRules(),f=r.families[family],grade=r.qualities.findIndex(q=>q.id===quality),tendency=f.tendencies[0];
  const i={family,base:family,quality,grade,tendency,level:1,rank:1,xp:0,legacy:0,rolls:[],gem2:true};
  if(f.basic_only)return i;
  const pool=Object.keys(r.subs).sort(),used=new Set(r.tendencies[tendency].directed);
  for(let n=0;n<Math.max(0,r.qualities[grade].sub_count-2);n++){const key=pool.find(k=>!used.has(k)&&r.special_subs.includes(k)===(n===2));i.rolls.push(key);used.add(key);}
  return i;
}
function gemWorkshopItems(variants,equipped=[],quality="") {
  const r=gemRules(),stock=SAVE.gem_inventory||{},keys=new Set(variants?[...Object.keys(stock).filter(k=>stock[k]>0),...equipped.filter(Boolean)]:[]);
  for(const [id,f] of Object.entries(r.families))if(variants || !f.core)keys.add(gemKey(gemTemplate(id,quality|| (f.core?"purple":"blue"))));
  return [...keys].map(id=>{
    const i=gemIdentity(id);if(!i)return null;
    const q=r.qualities[i.grade],f=r.families[i.family],b=gemBonuses(i),stat=Object.keys(f.flat)[0];
    const refine={...i,spec:{stat,effects:[]},value:b.flat[stat],baseValue:b.flat[stat],extraHp:0};
    return {id,base:i.family,family:i.family,quality:i.quality,gradeName:q.name,level:i.level,rank:i.rank,refine,count:stock[id]||0,color:GEMS[i.family]?.color||GEM_FAMILY_COLORS[i.family]||"#8876ba",name:`${q.name}·${f.name}·${r.tendencies[i.tendency].name} Lv.${i.level} / ${i.rank}阶`,effect:gemEffectText(b.flat,true),set:{name:f.name}};
  }).filter(Boolean).sort((a,b)=>b.count-a.count||b.refine.grade-a.refine.grade||a.id.localeCompare(b.id));
}
function gemInvestedXP(i) {
  let xp=i.xp||0;
  for(let l=1;l<i.level;l++)xp+=gemXPNeed({...i,level:l});
  return xp;
}
function gemBlankCount(quality,family="") {
  let total=0;
  for(const [k,n] of Object.entries(SAVE?.gem_inventory||{})){
    const g=gemIdentity(k);
    if(n>0&&g&&g.quality===quality&&(!family||g.family===family)&&g.level===1&&g.rank===1&&g.xp===0)total+=n;
  }
  return total;
}
function gemTendencyBrief(key) {
  const r=gemRules(),t=r?.tendencies?.[key];if(!t)return "";
  const shares=Object.entries(t.shares||{}).map(([s,w])=>`${GEM_EFFECT_NAMES[s]||s}${Math.round(w*100)}%`).join("/");
  const dir=(t.directed||[]).map(s=>r.subs[s]?.name||s).join("·");
  const eff=t.effects?gemEffectText(t.effects):"";
  return [shares,dir?`定向 ${dir}`:"",eff].filter(Boolean).join(" ｜ ");
}
function gemItemDetails(key) {
  const i=gemIdentity(key);if(!i)return "";const r=gemRules(),b=gemBonuses(i);
  return `<dl class="ws-values art-stat-dl"><dt>品质与倾向</dt><dd><span class="art-tag" data-artifact-quality="${esc(i.quality)}">${esc(r.qualities[i.grade].name)}</span> · ${esc(r.tendencies[i.tendency].name)}${r.families[i.family].basic_only?' · 基础系列':r.families[i.family].core?' · 星核系':' · 特效系列'}</dd><dt>固定属性</dt><dd>${esc(gemEffectText(b.flat,true))}</dd><dt>累计效果</dt><dd>${esc(gemEffectText(b.bonus)||"基础成长")}</dd><dt>经验</dt><dd>${i.xp}/${gemXPNeed(i)||"已满级"}</dd></dl><ul class="art-sub-list">${b.subs.map(s=>`<li class="${s.active?"is-active":"is-locked"}"><span class="art-sub-kind ${s.random?"is-rng":"is-dir"}">${s.random?"随机":"定向"}</span><b>${esc(s.name)}</b><span>${esc(gemEffectText({[s.effect]:s.value}))}</span><em>Lv.${s.unlock}${s.active?"已解锁":"解锁"}</em></li>`).join("")}</ul>${equipmentCounterplayNote(b.bonus)}${i.legacy?"<p class=\"art-note\">包含旧宝石额外生命折算的固定属性补偿。</p>":""}`;
}
function gemSetLedger(own) {
  const r=gemRules(),counts={},grades=Array(r.qualities.length).fill(0);
  for(const key of own.gems||[]){const i=gemIdentity(key);if(!i)continue;counts[i.family]=(counts[i.family]||0)+1;if(r.families[i.family].basic_only)continue;for(let q=0;q<=i.grade;q++)grades[q]++;}
  const possible=r.qualities.filter((q,i)=>i>=3&&grades[i]>=3),selected=possible.find(q=>q.id===own.gem_resonance)||possible.at(-1);
  const tiers=(list,n,basic=false)=>`<div class="art-tier-rows">${list.map((tier,i)=>{const active=n>=(i+1)*3,values=Object.fromEntries(Object.entries(tier).map(([k,v])=>[k,v*(!basic&&n%3===0&&!r.no_completion_scale.includes(k)?1.2:1)]));return `<p class="${active?"is-active":""}"><b>${active?"✓ ":""}${(i+1)*3}件</b><span>${esc(gemEffectText(values,basic&&Object.keys(values).every(k=>k==="spd")))}</span></p>`;}).join("")}</div>`;
  const grpOff=(counts.cinder||0)+(counts.nightprism||0),grpDef=(counts.verdant||0)+(counts.tideglass||0),grpSpd=(counts.stormglass||0);
  const activeAlliance=grpOff>=3&&grpDef>=3&&grpSpd>=3?"trinity":grpOff>=3&&grpDef>=3?"balance":grpOff>=3&&grpSpd>=3?"rush":grpDef>=3&&grpSpd>=3?"shelter":"";
  const fiveColors=["cinder","verdant","tideglass","stormglass","nightprism"].every(f=>(counts[f]||0)>=1);
  const allianceNames={balance:"攻守同盟",rush:"疾锋",shelter:"迅盾",trinity:"三系合一",colors:"五色"};
  return `<section class="ws-ledger art-resonance-card">
    <div class="art-sec-head"><h4>星阵与品质共鸣</h4><span class="art-pill-meta">已镶 ${(own.gems||[]).filter(Boolean).length} 颗</span></div>
    ${Object.keys(counts).length?`<div class="art-set-grid">${Object.entries(counts).map(([f,n])=>`<details class="art-set-item ${n>=3?"is-lit":""}" ${n>=3?"open":""}><summary><span><b>${esc(r.families[f].name)} · ${n}件${!r.families[f].basic_only&&n%3===0?" · 三合圆满 ×1.2":""}</b></span><i class="art-pips-mini">${[3,6,9].map(t=>`<span class="${n>=t?"on":""}">${t}</span>`).join("")}</i></summary>${tiers(r.sets[f],n,r.families[f].basic_only)}</details>`).join("")}</div>`:`<p class="art-empty-inline">镶嵌同系列宝石满 3 / 6 / 9 颗可激活星阵套装，恰为 3 的倍数触发「三合圆满 ×1.2」。</p>`}
    <div class="art-res-bar">
      <div class="art-choice-cards" role="group" aria-label="品质共鸣">${[["auto","自动选择最高品质"],...possible.map(q=>[q.id,`${q.name} · ${grades[r.qualities.indexOf(q)]}件`])].map(([id,label])=>`<button type="button" class="art-preset-btn" data-gem-resonance-card="${id}" aria-pressed="${(own.gem_resonance||'auto')===id}" onclick="pickGemResonance('${id}')">${esc(label)}</button>`).join("")}</div>
      <button type="button" class="art-selection-summary" data-gem-resonance value="${esc(own.gem_resonance||'auto')}" disabled>当前配置：${esc(r.qualities.find(q=>q.id===own.gem_resonance)?.name||'自动最高品质')}</button>
      ${selected?`<div class="art-res-active"><p class="art-res-badge" data-artifact-quality="${esc(selected.id)}">当前：${esc(selected.name)}${grades[r.qualities.indexOf(selected)]%3===0?" · 三合圆满":""}</p>${tiers(r.resonances[selected.id],grades[r.qualities.indexOf(selected)])}</div>`:"<p class=\"art-note\">装备至少3颗紫色及以上特效系列宝石激活品质共鸣；基础系列不计入。</p>"}
    </div>
    <div class="art-alliance-bar">
      ${activeAlliance?`<span class="art-badge is-ok">✦ 已激活联盟：${allianceNames[activeAlliance]}（${esc(gemEffectText(r.alliances[activeAlliance]))}）</span>`:`<span class="art-badge">联盟未激活（输出${grpOff}/3 · 生存${grpDef}/3 · 节奏${grpSpd}/3）</span>`}
      ${fiveColors?`<span class="art-badge is-gold">✦ 五色齐聚（${esc(gemEffectText(r.alliances.colors))}）</span>`:""}
    </div>
    <details class="art-rule-drawer"><summary>? 联盟与圆满规则</summary><p>输出：烬辉榴晶/幽棱晶；生存：森息碧髓/沉渊青晶；节奏：霆羽晶。基础系列仅计算基础星阵。各组至少3颗触发双组联盟，三组各3颗触发三系合一；只启用最高一条。上述特效五系各1颗的五色另计。</p>${Object.entries(r.alliances).map(([k,v])=>`<p><b>${esc(allianceNames[k])}</b>：${esc(gemEffectText(v))}</p>`).join("")}</details>
  </section>`;
}
function gemCultivationPanel(view,info) {
  const r=gemRules(),i=info.equipped?.refine,dust=SAVE.mats.gem_dust||0,shards=SAVE.mats.gem_shard||0,cores=SAVE.mats.gem_stellar_core||0,bank=SAVE.mats.gem_xp_bank||0;
  const button=(action,label,ready=true)=>`<button type="button" class="ws-command" ${action==='rank'?'data-gem-rank ':''}onclick="gemAction('${action}')" ${ready?"":"disabled"}>${label}</button>`;
  const stock=info.selected,validStock=stock?.count>0&&stock.refine.gem2;
  let cultivateBody=`<div class="art-empty-stage"><b>${info.open?"当前孔位尚未镶嵌宝石":"当前宝石孔尚未开启"}</b><p>${info.open?"直接打开宝石选装子弹窗即可一键对比并镶嵌，无需离开当前培养界面。":`开启第 ${view.slot} 孔需角色 ${info.cost.star} 星、金币 ${info.cost.gold}、${esc(MATS[info.mat].name)} ×${info.cost.mat}。`}</p><div class="ws-actions">${info.open?`<button type="button" class="ws-command is-accent" onclick="openArtifactSubmodal('${view.id}','gems',${view.slot},'equip')">📦 选装背包宝石</button><button type="button" class="ws-command" onclick="openArtifactSubmodal('${view.id}','gems',${view.slot},'draw')">✦ 宝石共鸣召唤</button>`:`<button type="button" class="ws-command is-accent" onclick="workshopSlotAction('gem_socket')" ${info.canSocket?"":"disabled"}>⚡ 立即开启第 ${view.slot} 孔</button>`}</div></div>`;
  if(i?.gem2){
    const b=gemBonuses(i),q=r.qualities[i.grade],f=r.families[i.family],lockVal=view.gemLock&&i.rolls.includes(view.gemLock)?view.gemLock:"";
    const altTendency=view.gemTendency&&f.tendencies.includes(view.gemTendency)?view.gemTendency:(f.tendencies.find(t=>t!==i.tendency)||i.tendency);
    const feedUI=typeof artifactFeedBarHTML==="function"?artifactFeedBarHTML("gems",i,{selectAttr:"data-gem-stone",inputAttr:"data-gem-count",submitHtml:button("feed","投入经验",i.level<150),hint:"仅可投入宝石、万能宝石强化石与宝石经验储备。"}):'<p class="art-note">材料投喂组件暂未就绪。</p>';
    const redBlanks=gemBlankCount("red",i.family),reforgeCost=q.dust*2*(lockVal?2:1);
    cultivateBody=`
      <div class="art-hero-card" data-artifact-quality="${esc(i.quality)}">
        <div class="art-hero-icon">${typeof workshopItemIcon==="function"?workshopItemIcon(info.equipped):""}</div>
        <div class="art-hero-meta">
          <div class="art-hero-badges"><span class="art-tag" data-artifact-quality="${esc(i.quality)}">${esc(q.name)}</span><span class="art-tag">${esc(r.tendencies[i.tendency].name)}</span>${f.core?'<span class="art-tag is-gold">★ 星核系列</span>':''}<span class="art-tag">Lv.${i.level}/150 · ${i.rank}/60阶</span></div>
          <h5>${esc(info.equipped.name)}</h5>
          <div class="art-stat-strip">
            <span><small>固定主属性</small><b>${esc(gemEffectText(b.flat,true))}</b></span>
            <span><small>累计加成</small><b>${esc(gemEffectText(b.bonus)||"随品质与词条提升")}</b></span>
          </div>
          ${i.legacy?'<small class="art-note">包含旧宝石额外生命折算的固定属性补偿。</small>':''}
        </div>
      </div>
      <div class="art-card-block">
        <div class="art-sec-head"><h5>等级强化与升阶突破</h5><span class="art-pill-meta">每10阶基础成长 +${Math.round(100*(q.rank_flat??.08))}%</span></div>
        ${feedUI}
        ${i.quality === 'stellar' ? '<small class="art-note">16 阶起百分比词条每阶增量提高 50%，20 阶起每 5 阶额外增加 2 阶基础增量。</small>' : ''}
        <div class="art-rank-wrap">
          ${i.rank<60?artifactRankPicker("gems",i,gemRankCost(i)):""}
          <div class="ws-actions">${button("rank",i.rank>=60?"阶位已满":`升至${i.rank+1}阶 · 同款宝石 ×${gemRankCost(i)}`,i.rank<60&&!!artifactRankSelection("gems",i,gemRankCost(i)))}</div>
        </div>
      </div>
      ${f.basic_only?'<p class="art-note" data-basic-artifact>基础系列：仅成长基础属性与原有基础星阵，特效由新系列承接。</p>':`<div class="art-card-block">
        <div class="art-sec-head"><h5>五曜词条与保护重铸</h5><span class="art-pill-meta">${i.rolls.length?`随机词条 ${i.rolls.length} 条 · 点击🔒可保护1条`:`紫品以上解锁随机词条`}</span></div>
        <div class="art-affix-grid">
          ${b.subs.map((s,idx)=>{
            const isLocked=s.random&&lockVal===s.key;
            return `<div class="art-affix-card ${s.active?"is-active":"is-locked"} ${isLocked?"is-protected":""}">
              <span class="art-affix-slot">#${idx+1}</span>
              <span class="art-sub-kind ${s.random?"is-rng":"is-dir"}">${s.random?(idx===4?"特质":"随机"):"定向"}</span>
              <div class="art-affix-main"><b>${esc(s.name)}</b><small>${esc(gemEffectText({[s.effect]:s.value}))}</small></div>
              <em class="art-affix-gate">${s.active?"✓ 已生效":`Lv.${s.unlock}解锁`}</em>
              ${s.random?`<button type="button" class="art-lock-btn ${isLocked?"is-on":""}" aria-pressed="${isLocked}" onclick="toggleGemSubLock('${esc(s.key)}')" title="${isLocked?"取消锁定":"重铸时锁定保留此词条"}">${isLocked?"🔒 已锁":"🔓 保护"}</button>`:""}
            </div>`;
          }).join("")||'<p class="art-empty-inline">当前品质暂无词条，提升宝石品质可解锁最多5条词条。</p>'}
        </div>
        <div class="art-inline-bar">
          <button type="button" class="art-selection-summary" data-gem-lock value="${esc(lockVal)}" onclick="syncGemLockSelect('')" ${lockVal?'':'disabled'}>${lockVal?`保护：${esc(r.subs[lockVal].name)} · 点击取消`:'未保护随机词条'}</button>
          <div data-gem-reforge-wrap>${button("reforge",`重铸随机词条 · ${reforgeCost}星屑${lockVal?"（已锁1条）":"，锁1条费用翻倍"}`,i.rolls.length>0&&dust>=reforgeCost)}</div>
        </div>
      </div>
      <div class="art-card-block">
        <div class="art-sec-head"><h5>倾向调谐</h5><span class="art-pill-meta">切换属性分配与定向词条 · ${q.dust*4} 星屑</span></div>
        <div class="art-choice-cards">
          ${f.tendencies.map(t=>{
            const current=t===i.tendency,picked=t===altTendency;
            return `<button type="button" class="art-choice-card ${picked?"is-selected":""} ${current?"is-current":""}" data-gem-tendency-card="${esc(t)}" aria-pressed="${picked}" onclick="pickGemTendency('${esc(t)}')">
              <div class="art-choice-top"><b>${esc(r.tendencies[t].name)}</b>${current?'<span class="art-badge is-ok">当前生效</span>':picked?'<span class="art-badge is-gold">待调谐</span>':''}</div>
              <small>${esc(gemTendencyBrief(t))}</small>
            </button>`;
          }).join("")}
        </div>
        <div class="art-inline-bar">
          <button type="button" class="art-selection-summary" data-gem-tendency value="${esc(altTendency)}" disabled>目标倾向：${esc(r.tendencies[altTendency].name)}</button>
          ${button("tune",`调谐倾向 · ${q.dust*4}星屑`,f.tendencies.length>1&&altTendency!==i.tendency&&dust>=q.dust*4)}
        </div>
      </div>
      `}
      ${i.grade>=6?`<div class="art-card-block art-ascend-block">
        <div class="art-sec-head"><h5>星辉升华</h5><span class="art-pill-meta">${i.quality==="stellar"?"已臻至星辉极境":f.basic_only?"绯红满级晋升星辉，提升基础成长":"绯红满级晋升星辉，解锁第5特质词条"}</span></div>
        ${i.quality==="red"?`<div class="art-req-chips">
          <span class="${i.level===150?"is-met":"is-miss"}">等级 ${i.level}/150</span>
          <span class="${i.rank>=30?"is-met":"is-miss"}">阶位 ${i.rank}/30阶</span>
          <span class="${redBlanks>=2?"is-met":"is-miss"}">未培养同族红宝 ${redBlanks}/2</span>
          <span class="${cores>=1?"is-met":"is-miss"}">星辉核心 ${cores}/1</span>
          <span class="${shards>=500?"is-met":"is-miss"}">升华碎片 ${shards}/500</span>
        </div>`:""}
        ${button("ascend",i.quality==="stellar"?"已完成星辉升华":"星辉升华 · 同族红色副本2颗＋核心1＋碎片500",i.quality==="red"&&i.level===150&&i.rank>=30&&redBlanks>=2&&cores>=1&&shards>=500)}
        <small class="art-note">升华完整保留等级、阶位、倾向与已有随机词条；仅消耗背包内 1级1阶0经验 的同族绯红宝石。</small>
      </div>`:""}`;
  }
  const salvageMax=validStock?stock.count:1,salvageDust=validStock?r.qualities[stock.refine.grade].dust:0,salvageXP=validStock?Math.floor(gemInvestedXP(stock.refine)*.7):0;
  const batchN=view.gemExchangeBatch||1,smeltQ=view.gemSmeltQuality||Object.keys(r.smelt_shards)[0],smeltCore=view.gemSmeltCore||Object.entries(r.families).find(([,f])=>f.core)?.[0]||"amber";
  const smeltBlank=gemBlankCount(smeltQ),smeltNeedShard=r.smelt_shards[smeltQ]||0;
  const mgmt=`<section class="ws-paper art-mgmt-suite" data-artifact-management>
    <div class="art-wallet-strip">
      <span><b>星屑</b><em>${dust.toLocaleString()}</em></span>
      <span><b>升华碎片</b><em>${shards.toLocaleString()}</em></span>
      <span><b>星辉核心</b><em>${cores.toLocaleString()}</em></span>
      <span><b>经验储备</b><em>${bank.toLocaleString()}</em></span>
    </div>
    <div class="art-mgmt-card">
      <div class="art-sec-head"><h4>批量分解回收</h4><span class="art-pill-meta">返还星屑 + 70%投入经验</span></div>
      ${validStock?`<div class="art-selected-mini">${typeof workshopItemIcon==="function"?workshopItemIcon(stock):""}<div><b>${esc(stock.name)}</b><small>背包可分解库存 ×${stock.count}</small></div></div>
      <div class="art-batch-row">
        <label class="art-count-wrap"><span>分解数量 <output data-gem-salvage-amount>1</output> / ${salvageMax}</span><input data-gem-salvage-count aria-label="宝石分解数量" type="range" min="1" max="${salvageMax}" step="1" value="1" oninput="syncGemSalvagePreview(${salvageDust},${salvageXP},${salvageMax})"></label>
        <div class="art-preset-group">
          ${[-1,1].map(delta=>`<button type="button" class="art-preset-btn" aria-label="${delta<0?'减少':'增加'}宝石分解数量" onclick="setGemSalvageCount(Number(document.querySelector('[data-gem-salvage-count]').value)+${delta},${salvageDust},${salvageXP},${salvageMax})">${delta>0?'+1':'−1'}</button>`).join('')}
          ${[1,5,10,salvageMax].filter((v,idx,arr)=>v>=1&&v<=salvageMax&&arr.indexOf(v)===idx).map(v=>`<button type="button" class="art-preset-btn" onclick="setGemSalvageCount(${v},${salvageDust},${salvageXP},${salvageMax})">${v===salvageMax&&v>1?`全部(${v})`:`×${v}`}</button>`).join("")}
        </div>
      </div>
      <output class="art-refund-preview" data-gem-salvage-preview>预计返还：星屑 ×${salvageDust.toLocaleString()} · 宝石经验储备 +${salvageXP.toLocaleString()}</output>`:`<p class="art-empty-inline">请先在左侧库存列表点选有库存的新版宝石（已装备宝石受保护不会分解）。</p>`}
      ${button("salvage",validStock?`分解所选宝石 · 返还星屑与70%经验`:"分解所选背包宝石",validStock)}
    </div>
    <div class="art-mgmt-card">
      <div class="art-sec-head"><h4>星核熔铸台</h4><span class="art-pill-meta">3颗同品质未培养副本 + 碎片 → 指定星核系</span></div>
      <div class="art-core-grid">
        ${Object.entries(r.families).filter(([,f])=>f.core).map(([id,f])=>`<button type="button" class="art-core-card ${smeltCore===id?"is-selected":""}" aria-pressed="${smeltCore===id}" onclick="pickGemSmeltCore('${id}')">${typeof atelierIcon==="function"?atelierIcon(id,"purple","gem"):""}<b>${esc(f.name)}</b><small>${esc(gemEffectText(f.flat,true).replace(/ \+\d+/,""))}</small></button>`).join("")}
      </div>
      <div class="art-inline-bar">
        <button type="button" class="art-selection-summary" data-gem-core value="${esc(smeltCore)}" disabled>目标星核：${esc(r.families[smeltCore].name)}</button>
        <button type="button" class="art-selection-summary" data-gem-quality value="${esc(smeltQ)}" disabled>熔铸品质：${esc(r.qualities.find(q=>q.id===smeltQ).name)}</button>
      </div>
      <div class="art-choice-cards" role="group" aria-label="熔铸品质">${Object.entries(r.smelt_shards).map(([quality,n])=>`<button type="button" class="art-preset-btn" data-gem-quality-card="${quality}" aria-pressed="${smeltQ===quality}" onclick="pickGemSmeltQuality('${quality}')">${esc(r.qualities.find(q=>q.id===quality).name)} · ${n}碎片</button>`).join("")}</div>
      <div class="art-req-chips">
        <span class="${smeltBlank>=3?"is-met":"is-miss"}">可用未培养${esc(r.qualities.find(x=>x.id===smeltQ)?.name||"")}宝石 ${smeltBlank}/3</span>
        <span class="${shards>=smeltNeedShard?"is-met":"is-miss"}">升华碎片 ${shards}/${smeltNeedShard}</span>
      </div>
      ${button("smelt","熔铸星核宝石 · 消耗3颗未培养副本＋碎片",smeltBlank>=3&&shards>=smeltNeedShard)}
    </div>
    <div class="art-mgmt-card">
      <div class="art-sec-head"><h4>星屑与强化石兑换</h4><div class="art-preset-group">${[1,10,50,100].map(n=>`<button type="button" class="art-preset-btn ${batchN===n?"is-accent":""}" onclick="setGemExchangeBatch(${n})">×${n}</button>`).join("")}</div></div>
      <div class="art-shop-grid">
        ${["gem_shard","gem_stellar_core","gem_xp_2","gem_xp_3"].map(k=>{
          const unitCost=k==="gem_shard"?2:k==="gem_stellar_core"?4096:r.stones[k]/r.stones.gem_xp_1;
          const unitName=k==="gem_shard"||k==="gem_stellar_core"?"星屑":"初级石";
          const curBal=k==="gem_shard"||k==="gem_stellar_core"?dust:(SAVE.mats.gem_xp_1||0);
          const canBuy=curBal>=unitCost*batchN;
          return `<div class="art-shop-tile">
            <div class="art-shop-top">${typeof atelierIcon==="function"?atelierIcon(k):""}<div><b>${esc(Store.profile.items.items[k]?.name||k)}</b><small>持有 ×${(SAVE.mats[k]||0).toLocaleString()}</small></div></div>
            <button type="button" class="ws-command" onclick="gemExchange('${k}',${batchN})" ${canBuy?"":"disabled"}>兑换 ×${batchN} · ${(unitCost*batchN).toLocaleString()}${unitName}</button>
          </div>`;
        }).join("")}
      </div>
    </div>
  </section>`;
  return `<section class="ws-paper art-cultivate-suite"><div class="art-sec-head"><h4>星屑工坊</h4><div class="art-wallet-pills"><span>✦ 星屑 <b>${dust.toLocaleString()}</b></span><span>◈ 碎片 <b>${shards.toLocaleString()}</b></span>${bank?`<span>⚡ 储备经验 <b>${bank.toLocaleString()}</b></span>`:""}</div></div>${cultivateBody}${mgmt}</section>`;
}
function toggleGemSubLock(key) {
  const view=currentWorkshop();if(!view)return;
  view.gemLock=view.gemLock===key?"":key;
  if(typeof paintWorkshop==="function")paintWorkshop(`[data-gem-lock]`);
}
function syncGemLockSelect(val) {
  const view=currentWorkshop();if(!view)return;
  view.gemLock=val||"";
  if(typeof paintWorkshop==="function")paintWorkshop(`[data-gem-lock]`);
}
function pickGemTendency(t) {
  const view=currentWorkshop();if(!view)return;
  view.gemTendency=t;
  if(typeof paintWorkshop==="function")paintWorkshop(`[data-gem-tendency]`);
}
function pickGemResonance(quality) {
  const view=currentWorkshop(), input=document.querySelector('[data-gem-resonance]');
  if(!view||view.tab!=='gems'||!input||!Array.from(document.querySelectorAll('[data-gem-resonance-card]')).some(card=>card.dataset.gemResonanceCard===quality))return;
  input.value=quality;
  return gemAction('resonate');
}
function setGemSalvageCount(n,dustUnit,xpUnit,max) {
  const input=document.querySelector('[data-gem-salvage-count]');
  if(!input)return;
  input.value=String(Math.max(1,Math.min(max,n)));
  syncGemSalvagePreview(dustUnit,xpUnit,max);
}
function syncGemSalvagePreview(dustUnit,xpUnit,max) {
  const input=document.querySelector('[data-gem-salvage-count]'),out=document.querySelector('[data-gem-salvage-preview]');
  if(!input||!out)return;
  const n=Math.max(1,Math.min(max,Math.floor(Number(input.value)||1)));
  input.value=String(n);
  const amount=document.querySelector('[data-gem-salvage-amount]');if(amount)amount.textContent=String(n);
  out.textContent=`预计返还：星屑 ×${(dustUnit*n).toLocaleString()} · 宝石经验储备 +${(xpUnit*n).toLocaleString()}`;
}
function pickGemSmeltCore(id) {
  const view=currentWorkshop();if(!view)return;
  view.gemSmeltCore=id;
  if(typeof paintWorkshop==="function")paintWorkshop(`[data-gem-core]`);
}
function pickGemSmeltQuality(q) {
  const view=currentWorkshop();if(!view)return;
  view.gemSmeltQuality=q;
  if(typeof paintWorkshop==="function")paintWorkshop(`[data-gem-quality]`);
}
function setGemExchangeBatch(n) {
  const view=currentWorkshop();if(!view)return;
  view.gemExchangeBatch=n;
  if(typeof paintWorkshop==="function")paintWorkshop();
}
function gemFodder(quality,family,count,tendency="",trained=true) {
  const result={};let remaining=count;
  for(const [key,n] of Object.entries(SAVE.gem_inventory||{}).sort(([a],[b])=>{const x=gemIdentity(a),y=gemIdentity(b);return (x?.rank||0)-(y?.rank||0)||(x?.level||0)-(y?.level||0)||(x?.xp||0)-(y?.xp||0)||a.localeCompare(b)})){const i=gemIdentity(key);if(!i||i.quality!==quality||family&&i.family!==family||tendency&&i.tendency!==tendency||!trained&&(i.level!==1||i.rank!==1||i.xp!==0)||n<1)continue;const used=Math.min(remaining,n);result[key]=used;remaining-=used;if(!remaining)break;}
  return remaining?null:result;
}
let gemPending=false;
async function gemAction(action) {
  const view=currentWorkshop();if(!view||view.tab!=="gems"||!gemRules()||gemPending)return;
  const info=workshopSlotInfo(view),i=info.equipped?.refine,query=s=>document.querySelector(`[data-gem-${s}]`)?.value;
  if(i&&gemRules().families[i.family].basic_only&&["tune","reforge"].includes(action))return;
  let fields={girl_id:view.id,count:view.slot,item_id:info.equipped?.id};
  if(action==="resonate")fields={girl_id:view.id,choice:query("resonance")};
  else if(action==="smelt"){const quality=query("quality"),materials=gemFodder(quality,"",3,"",false);if(!materials){toast("未培养副本不足3颗");return;}fields={item_id:quality,choice:query("core"),materials};}
  else if(action==="salvage"){if(!info.selected?.count || query("salvage-count")==="0")return;const n=Math.max(1,Math.min(10000,info.selected.count,Math.floor(Number(query("salvage-count"))||1)));fields={item_id:info.selected.id,count:n};}
  else {
    if(!i?.gem2)return;
    const picker = action==="feed" && document.querySelector("#ws-submodal .stone-picker");
    if (picker) {
      if (i.level>=150 || !(fields.materials=galleryStoneSelection(picker,fields.item_id))) return;
    } else if(action==="feed"){const n=Number(query("count")),key=query("stone");if(!Number.isInteger(n)||n<1||n>10000||!artifactFeedOptions("gems").some(o=>o.id===key)||artifactMaterialStock("gems",key)<n)return;fields.materials={[key]:n};}
    if(action==="rank"){if(i.rank>=60)return;const materials=artifactRankSelection("gems",i,gemRankCost(i));if(!materials){toast("请选择足量的同系列、同品质、同倾向宝石");return;}fields.materials=materials;}
    if(action==="tune")fields.choice=query("tendency");
    if(action==="reforge"&&query("lock"))fields.choice=query("lock");
    if(action==="ascend"){const materials=gemFodder("red",i.family,2,"",false);if(!materials){toast("同族绯红副本不足2颗");return;}fields.materials=materials;}
  }
  if(["salvage","smelt","ascend"].includes(action)){
    const details=fields.materials?Object.entries(fields.materials).map(([k,n])=>`${gemRules().families[gemIdentity(k).family].name} ×${n}`).join("、"):`${info.selected.name} ×${fields.count||1}`;
    if(!await window.workshopConfirm(`确认${{salvage:"分解",smelt:"熔铸",ascend:"升华"}[action]}？\n${details}\n所需副本与材料将被消耗。`))return;
  }
  if((action==="rank"||action==="feed"&&Object.keys(fields.materials).some(k=>gemIdentity(k)))&&!await confirmArtifactMaterials(fields.materials,action==="rank"?"升阶":"吞噬升级"))return;
  gemPending=true;
  try{const result=await Store.mutate(`gem2_${action}`,fields);if(!result||view.epoch!==Store.sessionEpoch||!Store.ready())return;refreshCultivationViews(view.id);toast((result.drops||[]).join(" · ")||"宝石配置已保存");}finally{gemPending=false;}
}
async function gemExchange(choice,count=1){const view=currentWorkshop();if(!view||!gemRules()||gemPending)return;const n=Math.max(1,Math.min(1000,Math.floor(Number(count)||1)));gemPending=true;try{const result=await Store.mutate("gem2_exchange",{choice,count:n});if(result&&view.epoch===Store.sessionEpoch&&Store.ready()){refreshCultivationViews(view.id);if(typeof toast==="function")toast((result.drops||[]).join(" · ")||`已兑换 ×${n}`);}}finally{gemPending=false;}}
