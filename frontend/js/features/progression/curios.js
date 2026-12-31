function curiosRankSteps(item) {
  const late = item.quality === 'apocalypse' ? Math.max(0, item.rank - 15) : 0;
  return item.rank - 1 + late * .5 + 2 * Math.floor(late / 5);
}
// Presentation and intents. The server owns inventory, candidates and all costs.
const CURIO_STATS={hp:'生命',atk:'攻击',def:'防御',spd:'速度',cr:'暴击',cd:'暴伤',leech:'吸血',rage_gain:'怒气获取',skill:'技伤',heal:'治疗护盾',reduction:'减伤',shield:'开场护盾',rage:'开场怒气',counter:'反震',crit_reduce:'额外暴伤减免',pierce:'无视防御',res:'减益抵抗'};
const CURIO_HALLS={stage:'悬天台',forest:'雾林',sea:'盐海',wood:'长栈',port:'关港',odd:'异闻'};
const CURIO_SEALS={public:'公柜',register:'登记',wax:'黑蜡'};
const CURIO_KINDS={guard:'守御圣物',attack:'锋芒圣物',balance:'天平圣物',swift:'疾行圣物',blood:'血契圣物'};
function curioRules(){return Store.profile?.curios;}
function curioKey(i){return `c2:${i.template}:${i.quality}:${i.level}:${i.rank}:${i.xp||0}:${i.modules.join(',')}:${i.pending||0}:${i.candidates.join(',')}:${i.bound||''}:${i.open?1:0}`;}
function curioXPNeed(i){return i.level>=150?0:Math.ceil(artifactXPNeed(i.level)*curioRules().qualities[i.grade].cost-1e-9);}
function curioIdentity(key){
  const r=curioRules();if(!r||typeof key!=='string'||key.length>240)return null;
  const p=key.split(':');if(p.length!==11||p[0]!=='c2')return null;
  const t=r.templates[p[1]],grade=r.qualities.findIndex(q=>q.id===p[2]);if(!t||grade<0||t.annex&&grade>8)return null;
  const i={curio:true,chip:false,base:p[1],template:p[1],quality:p[2],grade,level:Number(p[3]),rank:Number(p[4]),xp:Number(p[5]),modules:p[6]?p[6].split(','):[],pending:Number(p[7]),candidates:p[8]?p[8].split(','):[],bound:p[9],open:p[10]==='1'};
  if(![i.level,i.rank,i.xp,i.pending].every(Number.isSafeInteger)||i.level<1||i.level>150||i.rank<1||i.rank>60||i.xp<0||(i.level===150?i.xp!==0:i.xp>=curioXPNeed(i))||!['0','1'].includes(p[10]))return null;
  if(i.modules.length!==Math.max(0,r.qualities[grade].lines-2)||i.pending<0||i.pending>i.modules.length||i.candidates.length!==(i.pending?3:0))return null;
  const chosen=i.modules.filter(k=>k!=='_');if(new Set([...t.directed,...chosen]).size!==t.directed.length+chosen.length||chosen.some(k=>!r.conversion[k]))return null;
  if(i.modules.includes('_')&&(!i.pending||i.modules[i.pending-1]!=='_'))return null;
  if(new Set(i.candidates).size!==i.candidates.length||i.candidates.some(k=>!r.conversion[k]||t.directed.includes(k)||i.modules.some((v,n)=>n!==i.pending-1&&v===k)))return null;
  if(grade<7&&(i.open||i.bound)||t.seal!=='wax'&&i.open||t.seal==='public'&&!t.handover&&i.bound)return null;
  if(i.bound&&!GIRLS.some(g=>g.id===i.bound))return null;
  return curioKey(i)===key?i:null;
}
function curioRankCost(i){return i.rank>=60?0:Math.ceil(Math.ceil(i.rank/5)*curioRules().qualities[i.grade].rank_factor-1e-9);}
function curioInvestedXP(i){let xp=i.xp||0;for(let l=1;l<i.level;l++)xp+=curioXPNeed({...i,level:l});return xp;}
function curioFodderXP(i){return curioRules().qualities[i.grade].fodder+Math.floor(curioInvestedXP(i)*7/100);}
function curioName(i){const r=curioRules();return `${r.qualities[i.grade].name}·${r.templates[i.template].name} Lv.${i.level} / ${i.rank}阶 / ${i.xp}经验`;}
function curioItemIcon(target){
  const i=typeof target==='string'?curioIdentity(target):target;if(!i)return '';
  if(typeof itemIcon==='function')return itemIcon(curioKey(i));
  const r=curioRules(),t=r?.templates?.[i.template],q=r?.qualities?.[i.grade],shape=`curio_${t?.kind||'guard'}`;
  const art=typeof atelierIcon==='function'?atelierIcon(shape,i.quality,shape):`<i class="ws-glyph">✧</i>`;
  return q?`<span class="ws-grade-art" data-artifact-quality="${esc(i.quality)}" title="${esc(curioName(i))}">${art}<b class="ws-grade-seal" aria-hidden="true">${esc(q.name.at(-1))}</b></span>`:art;
}
function curioBonuses(i){
  const r=curioRules(),q=r.qualities[i.grade],t=r.templates[i.template],l=i.level-1,flat={},bonus={};
  const value=Math.floor(12*q.base+1.2*q.growth*l+.005*q.acceleration*l*l+1e-9);
  for(const [k,v] of Object.entries(r.bases[t.kind]))flat[k]=Math.floor(value*v*(t.annex?.85:1)*(1+(q.rank_flat??.1)*Math.floor(i.rank/5))+1e-9);
  const shares=[[],[1],[.6,.4],[.5,.3,.2],[.4,.3,.2,.1]][q.lines],keys=[...t.directed,...i.modules];
  const milestone=i.rank>=60?1.7:i.rank>=45?1.4:i.rank>=30?1.2:i.rank>=15?1.1:1,budget=(q.budget+curiosRankSteps(i) * q.step)*milestone;
  for(let n=0;n<q.lines;n++)if(i.level>=[1,50,100,150][n]&&keys[n]!=='_')bonus[keys[n]]=(bonus[keys[n]]||0)+budget*shares[n]*r.conversion[keys[n]];
  return {flat,bonus};
}
function curioEffectText(e){
  const triggers={start:'开战',round:`每${e.every||1}回合`,skill:'释放技能后',normal:'普攻后',hit:'受击后',kill:'击杀后',lethal:'受到致命伤害时'},targets={self:'自身',weak:'己方生命比例最低者',team:'全队',enemy:'敌方当前攻击目标',enemy_shield:'敌方护盾最多者',enemy_weak:'敌方生命比例最低者'};
  const kinds={shield_strip:`失去${e.value}%当前护盾（最多40%，不触发破盾奖励）`,shield_cut:`获得的护盾降低${e.value}%（${e.turns}回合，最多80%）`,heal_cut:`受到的治疗与吸血降低${e.value}%（${e.turns}回合，最多80%）`,counter_cut:`反震与反伤降低${e.value}%（${e.turns}回合，最多70%）`,heal:`回复${e.value}%最大生命`,shield:`获得${e.value}%最大生命护盾`,rage:`获得${e.value}怒气`,atk:`攻击增加${e.value}%（${e.turns}回合）`,def:`防御增加${e.value}%（${e.turns}回合）`,repeat:`追加${e.value}%攻击倍率伤害`,cleanse:'清除1个减益',borrow:`从队友借取${e.value}怒气（每回合最多15）`,rescue:`保命并回复${e.value}%最大生命（每战一次）`};
  return `${triggers[e.trigger]}：${targets[e.target]}${kinds[e.kind]}${e.charges&&e.kind!=='rescue'?`，每战${e.charges+1}次`:''}`;
}
function curioFormatStats(o,percent){
  return Object.entries(o||{}).filter(([,v])=>v>0).map(([k,v])=>`${CURIO_STATS[k]||k} +${Number(v.toFixed(2))}${percent&&!['cd','rage'].includes(k)?'%':''}`).join(' · ');
}
function curioDetails(i){
  const r=curioRules(),t=r.templates[i.template],q=r.qualities[i.grade],stats=curioBonuses(i);
  const cost={hp:`每次触发消耗自身${t.cost}%最大生命（至少保留1点）`,rage:`每次触发消耗${t.cost}怒气（不足扣至0）`,benefit_loss:`赠予增益折损${t.cost}%`}[t.cost_kind];
  const boundName=i.bound?GIRLS_BY_ID.get(i.bound)?.name||i.bound:'';
  return `<div class="art-hero-card" data-artifact-quality="${esc(i.quality)}">
    <div class="art-hero-icon">${curioItemIcon(i)}</div>
    <div class="art-hero-meta">
      <div class="art-hero-badges">
        <span class="art-tag" data-artifact-quality="${esc(i.quality)}">${esc(q.name)}</span>
        <span class="art-tag">${t.annex?'附榜':'正榜'} · #${esc(i.template)}</span>
        <span class="art-tag">${esc(CURIO_HALLS[t.hall])}${i.template==='20'?' / 悬天台':''}</span>
        <span class="art-tag ${t.seal==='wax'&&i.open?'is-warn':''}">${esc(CURIO_SEALS[t.seal])}${t.seal==='wax'&&i.grade>=7?(i.open?' · 已启封':' · 封存中'):''}</span>
        ${boundName?`<span class="art-tag is-gold">绑定：${esc(boundName)}</span>`:''}
      </div>
      <h5>${esc(curioName(i))}</h5>
      <div class="art-stat-strip">
        <span><small>${esc(CURIO_KINDS[t.kind]||'固定底座')}</small><b>${esc(curioFormatStats(stats.flat,false))}</b></span>
        <span><small>模块加成</small><b>${esc(curioFormatStats(stats.bonus,true)||'绛紫起解锁百分比属性')}</b></span>
      </div>
      <small class="art-note">可选模块：${i.modules.map((k,n)=>`#${n+1} ${CURIO_STATS[k]||'待选择'}`).join(' · ')||'此品质无可选模块'} · 下级经验 ${i.xp}/${curioXPNeed(i)||'已满级'}</small>
    </div>
  </div>
  <details class="art-rule-drawer"><summary>? 觉醒效果与封存代价${i.grade<7?' · 星辉解锁':''}</summary>${(t.effects||[]).map(e=>`<p class="${i.grade<e.tier?'curio-locked':'is-active'}"><b>${esc(r.qualities[e.tier].name)}</b>：${esc(curioEffectText(e))}（基数）</p>`).join('')}<p><b>触发代价</b>：${esc(cost||'无额外消耗')}。实际效果随品质、等级、阶位与封存系数结算；单增益最高40%，复活生命最高40%。敌方减益可净化、可被减益免疫；2回合指当前及下一回合，同类取较强值。每种触发每回合最多一次。</p><p>黑蜡需启封才触发觉醒，启封后须重新封存才能卸下。登记与黑蜡在觉醒后绑定当前角色。</p></details>`;
}
function curioBag(){return Object.entries(SAVE.curio_inventory||{}).map(([key,n])=>({key,n,i:curioIdentity(key)})).filter(v=>v.n>0&&v.i).sort((a,b)=>b.i.grade-a.i.grade||a.i.template.localeCompare(b.i.template)||a.i.rank-b.i.rank||a.i.level-b.i.level);}
function curioContext(){const view=currentWorkshop();if(!view||view.tab!=='curios'||!curioRules())return null;const own=SAVE.girls[view.id],item=curioIdentity(own.curio);return {view,own,item,target:own.curio};}
function openCurioFromBag(key){
  if(typeof requireGame==='function'&&!requireGame())return;
  const item=curioBag().find(entry=>entry.key===key);if(!item)return;
  showInventoryInfo(curioRules().templates[item.i.template].name,curioFormatStats(curioBonuses(item.i).flat,false),item.n);
}
function curioBagPanel(){
  const bag=curioBag(),r=curioRules(),total=bag.reduce((s,v)=>s+v.n,0),stubs=SAVE.mats.curio_stub||0,bank=SAVE.mats.curio_xp_bank||0;
  return `<div class="ws-bag-head"><h4>奇物背包 · ${total} 件 <small>存根 ${stubs.toLocaleString()}${bank?` · 储备经验 ${bank.toLocaleString()}`:''}</small></h4></div>
  <div class="ws-artifact-grid ws-bag-grid art-curio-bag-grid">${bag.map(v=>{
    const t=r.templates[v.i.template],stats=curioBonuses(v.i),bound=v.i.bound?GIRLS_BY_ID.get(v.i.bound)?.name||v.i.bound:'';
    return `<button type="button" class="art-bag-card" data-artifact-quality="${esc(v.i.quality)}" data-bag-curio="${esc(v.key)}" onclick="openCurioFromBag(this.dataset.bagCurio)">
      ${curioItemIcon(v.i)}
      <b>${esc(r.qualities[v.i.grade].name)}·${esc(t.name)}</b>
      <strong>×${v.n}</strong>
      <small>Lv.${v.i.level} · ${v.i.rank}阶 · ${esc(CURIO_HALLS[t.hall])} · ${esc(CURIO_SEALS[t.seal])}${bound?` · 绑${esc(bound)}`:''}</small>
      <small>${esc(curioFormatStats(stats.flat,false))}</small>
    </button>`;
  }).join('')||'<p class="art-empty-inline">暂时没有闲置奇物，可前往角色培养工坊的「奇物 · 寄存所」抽取。</p>'}</div>`;
}
function curioSelect(key){const ctx=curioContext();if(!ctx||!curioBag().some(v=>v.key===key))return;ctx.view.curioChoice=key;paintWorkshop();}
function curioLinePreview(i,statKey,slotIndex){
  const r=curioRules(),q=r.qualities[i.grade];
  const shares=[[],[1],[.6,.4],[.5,.3,.2],[.4,.3,.2,.1]][q.lines]||[];
  const share=shares[slotIndex]||0;if(!share||!r.conversion[statKey])return '';
  const milestone=i.rank>=60?1.7:i.rank>=45?1.4:i.rank>=30?1.2:i.rank>=15?1.1:1;
  const budget=(q.budget+curiosRankSteps(i) * q.step)*milestone;
  const val=budget*share*r.conversion[statKey];
  return `+${Number(val.toFixed(2))}${['cd','rage'].includes(statKey)?'':'%'}`;
}
function curioWorkshopPanel(view){
  const r=curioRules();if(!r)return '';
  const own=SAVE.girls[view.id],i=curioIdentity(own.curio),bag=curioBag(),selected=bag.find(v=>v.key===view.curioChoice)||bag[0]||null;
  if(selected&&!view.curioChoice)view.curioChoice=selected.key;
  const q=i&&r.qualities[i.grade],ai=i?i.grade-6:-1;
  const stubs=SAVE.mats.curio_stub||0,bank=SAVE.mats.curio_xp_bank||0,tickets=SAVE.mats.curio_ticket||0;
  const button=(action,label,ready=true,extra='')=>`<button type="button" class="ws-command" data-curio-action="${action}" ${action==='rank'?'data-curio-rank':''} onclick="curioAction('${action}'${extra})" ${ready?'':'disabled'}>${label}</button>`;
  let cultivateBody=`<div class="art-empty-stage"><b>奇物圣匣尚未装配</b><p>每卡一件独立奇物槽（与随身藏具互不占用）。直接打开子弹窗即可选装闲置奇物或现场抽取。</p><div class="ws-actions"><button type="button" class="ws-command is-accent" onclick="openArtifactSubmodal('${view.id}','curios',1,'equip')">📦 选装背包奇物</button><button type="button" class="ws-command" onclick="openArtifactSubmodal('${view.id}','curios',1,'draw')">✦ 奇物寄存抽取</button></div></div>`;
  if(i){
    const t=r.templates[i.template];
    const feedUI=typeof artifactFeedBarHTML==='function'?artifactFeedBarHTML('curios',i,{selectAttr:'data-curio-feed',inputAttr:'data-curio-count',submitHtml:button('feed','投入升级材料',i.level<150),hint:'仅吞噬奇物、万能奇物强化石与奇物经验储备；满级溢出自动转入经验储备。'}):`<label>升级材料<select data-curio-feed>${artifactFeedOptionsHTML('curios')}</select></label><label>数量<input data-curio-count type="number" min="1" max="10000" value="1"></label>${button('feed','投入升级材料',i.level<150)}`;
    const lineKeys=[...t.directed,...i.modules].slice(0,q.lines);
    const redCopies=bag.filter(v=>v.i.template===i.template&&v.i.quality==='red');
    const redTotal=redCopies.reduce((sum,v)=>sum+v.n,0);
    cultivateBody=`
      ${curioDetails(i)}
      ${i.grade>=7&&t.seal==='wax'?`<div class="art-card-block art-wax-banner ${i.open?'is-open':''}">
        <div><b>${i.open?'🕯️ 黑蜡封缄已启封 · 觉醒机制生效中':'🕯️ 黑蜡奇物封存中'}</b><small>${i.open?'启封状态下不可卸下或替换，需先重新封存。':'启封后战斗内触发觉醒效果与对应代价。'}</small></div>
        ${button(i.open?'reseal':'unseal',i.open?'重新封存':'启封黑蜡')}
      </div>`:''}
      <div class="art-card-block">
        <div class="art-sec-head"><h5>等级强化与升阶突破</h5><span class="art-pill-meta">每5阶底座+${Math.round(100*(q.rank_flat??.1))}% · 15/30/45/60阶模块里程碑</span></div>
        ${feedUI}
        ${i.quality === 'apocalypse' ? '<small class="art-note">16 阶起百分比词条每阶增量提高 50%，20 阶起每 5 阶额外增加 2 阶基础增量。</small>' : ''}
        <div class="art-rank-wrap">
          ${i.rank<60?artifactRankPicker('curios',i,curioRankCost(i)):''}
          <div class="ws-actions">${button('rank',i.rank>=60?'阶位已满':`升至${i.rank+1}阶 · 同款副本 ×${curioRankCost(i)}`,i.rank<60&&!!artifactRankSelection('curios',i,curioRankCost(i)))}</div>
        </div>
      </div>
      <div class="art-card-block">
        <div class="art-sec-head"><h5>圣物词条</h5><span class="art-pill-meta">${q.lines?`共 ${q.lines} 条属性线`:'绛紫品质起解锁百分比属性线'}</span></div>
        ${q.lines?`<div class="art-affix-grid">
          ${lineKeys.map((k,idx)=>{
            const unlock=[1,50,100,150][idx],active=i.level>=unlock&&k!=='_',isOpt=idx>=2,optIdx=idx-1;
            return `<div class="art-affix-card ${active?'is-active':'is-locked'}">
              <span class="art-affix-slot">#${idx+1}</span>
              <span class="art-sub-kind ${isOpt?'is-rng':'is-dir'}">${isOpt?'模块':'定向'}</span>
              <div class="art-affix-main">
                <b>${esc(CURIO_STATS[k]||'待三选一确认')}</b>
                <small>${k!=='_'?esc(`当前强度 ${curioLinePreview(i,k,idx)}`):'已生成三选一候选'}</small>
              </div>
              <em class="art-affix-gate">${i.level>=unlock?(k!=='_'?'✓ 已生效':'待选定'):`Lv.${unlock}解锁`}</em>
              ${isOpt&&!i.pending&&window.HarborAccess?.feature("curioReforge")!==false?button('reforge',`重铸 · ${q.dust*2}存根`,stubs>=q.dust*2,`, '', ${optIdx}`):''}
            </div>`;
          }).join('')}
        </div>`:'<p class="art-empty-inline">当前品质仅提供固定属性底座，升华或获取更高品质奇物可解锁百分比模块。</p>'}
        ${i.pending?`<div class="art-offer-panel">
          <div class="art-sec-head"><h5>第 ${i.pending} 可选模块 · 三选一</h5><span class="art-pill-meta">候选已由服务端保存，刷新不会改变</span></div>
          <div class="art-choice-cards">
            ${i.candidates.map(k=>`<button type="button" class="art-choice-card is-selected" data-curio-action="choose" onclick="curioAction('choose', '${k}', ${i.pending})">
              <div class="art-choice-top"><b>${esc(CURIO_STATS[k]||k)}</b><span class="art-badge is-gold">${esc(curioLinePreview(i,k,i.pending+1))}</span></div>
              <small>点击选定写入第 ${i.pending} 模块槽位</small>
            </button>`).join('')}
          </div>
        </div>`:''}
      </div>
      ${ai>=0&&ai<=2&&!(t.annex&&ai===2)?`<div class="art-card-block art-ascend-block">
        <div class="art-sec-head"><h5>品质升华 · 晋升${esc(r.qualities[i.grade+1].name)}</h5><div class="art-rank-quick"><button type="button" class="art-chip-btn" onclick="autoFillCurioAscend(${r.ascend_copies[ai]})" ${redTotal<r.ascend_copies[ai]?'disabled':''}>⚡ 一键选足绯红</button><button type="button" class="art-chip-btn is-ghost" onclick="clearCurioAscend()">清空</button></div></div>
        <div class="art-req-chips">
          <span class="${i.level===150?'is-met':'is-miss'}">等级 ${i.level}/150</span>
          <span class="${i.rank>=r.ascend_ranks[ai]?'is-met':'is-miss'}">阶位 ${i.rank}/${r.ascend_ranks[ai]}阶</span>
          <span class="${!i.pending?'is-met':'is-miss'}">${i.pending?'需先完成模块三选一':'模块状态就绪'}</span>
          <span class="${redTotal>=r.ascend_copies[ai]?'is-met':'is-miss'}">同名绯红副本 ${redTotal}/${r.ascend_copies[ai]}</span>
          <span class="${stubs>=r.ascend_dust[ai]?'is-met':'is-miss'}">奇物存根 ${stubs}/${r.ascend_dust[ai]}</span>
        </div>
        <div class="art-ascend-list">
          ${redCopies.map(v=>`<label class="art-ascend-item">${curioItemIcon(v.i)}<span><b>${esc(curioName(v.i))}</b><small>可用库存 ×${v.n}</small></span><input type="number" min="0" max="${Math.min(v.n,r.ascend_copies[ai])}" value="0" data-curio-ascend="${esc(v.key)}" oninput="syncCurioAscendCount(${r.ascend_copies[ai]})"></label>`).join('')||'<p class="art-empty-inline">背包暂无同名绯红品质奇物副本。</p>'}
        </div>
        <div class="art-inline-bar">
          <output class="art-pill-meta" data-curio-ascend-preview>已选绯红副本 0 / ${r.ascend_copies[ai]} 件（保留等级与阶位，觉醒后按封存类别绑定）</output>
          ${button('ascend',`确认升华至${r.qualities[i.grade+1].name}`,i.level===150&&i.rank>=r.ascend_ranks[ai]&&!i.pending&&stubs>=r.ascend_dust[ai])}
        </div>
      </div>`:''}`;
  }
  const salvageMax=selected?.n||1,salvageDust=selected?r.qualities[selected.i.grade].dust:0,salvageXP=selected?Math.floor(curioInvestedXP(selected.i)*7/10):0;
  const transcodePool=selected?Object.entries(r.templates).filter(([id,t])=>id!==selected.i.template&&t.annex===r.templates[selected.i.template].annex):[];
  const transcodeChoice=view.curioTranscode&&transcodePool.some(([id])=>id===view.curioTranscode)?view.curioTranscode:(transcodePool[0]?.[0]||'');
  const inventorySection=`<section class="ws-list" data-artifact-inventory>
    <small class="ws-kicker">CURIO VAULT</small>
    <h4>奇物库存 · ${bag.reduce((s,v)=>s+v.n,0)} 件</h4>
    <div class="curio-bag ws-inventory">${bag.map(v=>{
      const t=r.templates[v.i.template],bound=v.i.bound?GIRLS_BY_ID.get(v.i.bound)?.name||v.i.bound:'';
      return `<button type="button" data-curio-item="${esc(v.key)}" data-artifact-quality="${esc(v.i.quality)}" class="${selected?.key===v.key?'is-selected':''}" aria-pressed="${selected?.key===v.key}" onclick="curioSelect(this.dataset.curioItem)">${curioItemIcon(v.i)}<span><b>${esc(curioName(v.i))}</b><small>${t.annex?'附榜':'正榜'} · ${esc(CURIO_HALLS[t.hall])} · ${esc(CURIO_SEALS[t.seal])}${bound?` · 已绑定(${esc(bound)})`:''}</small></span><em>×${v.n}</em></button>`;
    }).join('')||'<p class="art-empty-inline">暂时没有闲置奇物，可在右侧寄存所抽取。</p>'}</div>
    ${selected?`<div class="art-selected-preview">${curioDetails(selected.i)}</div>`:'<p class="art-note">点击库存奇物查看属性、装配或分解转码。</p>'}
  </section>`;
  const managementSection=`<section class="ws-paper art-mgmt-suite" data-artifact-management>
    <div class="art-wallet-strip">
      <span><b>奇物存根</b><em>${stubs.toLocaleString()}</em></span>
      <span><b>寄存券</b><em>${tickets.toLocaleString()}</em></span>
      <span><b>经验储备</b><em>${bank.toLocaleString()}</em></span>
      <span><b>代币</b><em>${(SAVE.token||0).toLocaleString()}</em></span>
    </div>
    <div class="art-mgmt-card">
      <div class="art-sec-head"><h4>批量分解回收</h4><span class="art-pill-meta">返还品质存根 + 70%投入经验</span></div>
      ${selected?`<div class="art-selected-mini">${curioItemIcon(selected.i)}<div><b>${esc(curioName(selected.i))}</b><small>背包可分解库存 ×${salvageMax}</small></div></div>
      <div class="art-batch-row">
        <label class="art-count-wrap"><span>分解数量</span><input data-curio-salvage-count type="number" min="1" max="${salvageMax}" value="1" oninput="syncCurioSalvagePreview(${salvageDust},${salvageXP},${salvageMax})"></label>
        <div class="art-preset-group">
          ${[1,5,10,salvageMax].filter((v,idx,arr)=>v>=1&&v<=salvageMax&&arr.indexOf(v)===idx).map(v=>`<button type="button" class="art-preset-btn" onclick="setCurioSalvageCount(${v},${salvageDust},${salvageXP},${salvageMax})">${v===salvageMax&&v>1?`全部(${v})`:`×${v}`}</button>`).join('')}
        </div>
      </div>
      <output class="art-refund-preview" data-curio-salvage-preview>预计返还：存根 ×${salvageDust.toLocaleString()} · 奇物经验储备 +${salvageXP.toLocaleString()}</output>`:'<p class="art-empty-inline">请先在左侧点选一件背包奇物。</p>'}
      ${button('salvage',selected?'分解所选奇物 · 返还存根与70%经验':'分解所选1件',!!selected)}
    </div>
    <div class="art-mgmt-card">
      <div class="art-sec-head"><h4>同榜奇物转码</h4><span class="art-pill-meta">保留等级/阶位/经验 · 未觉醒可用</span></div>
      ${selected?`<div class="art-core-grid">
        ${transcodePool.map(([id,t])=>`<button type="button" class="art-core-card ${transcodeChoice===id?'is-selected':''}" aria-pressed="${transcodeChoice===id}" onclick="pickCurioTranscode('${id}')">${typeof atelierIcon==='function'?atelierIcon('curio_'+t.kind,selected.i.quality,'curio_'+t.kind):''}<b>${esc(t.name)}</b><small>${esc(CURIO_HALLS[t.hall])} · ${esc(CURIO_SEALS[t.seal])}</small></button>`).join('')}
      </div>`:''}
      <div class="art-inline-bar">
        <label class="art-compact-select"><span>转码目标</span><select data-curio-transcode onchange="pickCurioTranscode(this.value)">${transcodePool.map(([id,t])=>`<option value="${id}" ${transcodeChoice===id?'selected':''}>${esc(t.name)}（${esc(CURIO_HALLS[t.hall])}）</option>`).join('')}</select></label>
        ${button('transcode',selected?`转码 · ${r.qualities[selected.i.grade].dust*3}存根`:'转码',!!selected&&selected.i.grade<7&&!selected.i.pending&&stubs>=r.qualities[selected.i.grade].dust*3)}
      </div>
      <small class="art-note">正榜与附榜各自内部互转；第 3 条起可选模块在转码后重新触发三选一。</small>
    </div>
    ${curioDrawPanel()}
  </section>`;
  return `<div class="ws-folio curio-workshop">
    <section class="ws-paper art-cultivate-suite">
      <div class="art-sec-head"><h4>圣物封存舱 <small>每卡一件 · 独立奇物槽</small></h4><div class="art-wallet-pills"><span>✦ 存根 <b>${stubs.toLocaleString()}</b></span>${bank?`<span>⚡ 储备经验 <b>${bank.toLocaleString()}</b></span>`:''}</div></div>
      ${cultivateBody}
      <div class="ws-actions">
        ${button('equip','装配所选奇物',!!selected&&selected.key!==own.curio&&(!selected.i.bound||selected.i.bound===view.id)&&!i?.open)}
        ${button('remove','卸下奇物',!!i&&!i.open)}
      </div>
    </section>
    ${inventorySection}
    ${managementSection}
    ${curioHandoverPanel(view,i)}
    ${curioTeamPanel()}
  </div>`;
}
function curioDrawPanel(){
  const r=curioRules(),view=currentWorkshop(),tickets=SAVE.mats.curio_ticket||0,tokens=SAVE.token||0;
  const busy=!r.enabled;
  return `<div class="art-mgmt-card">
    <div class="art-sec-head"><h4>奇物寄存所</h4><span class="art-pill-meta">寄存券 ×${tickets.toLocaleString()} · 代币 ${tokens.toLocaleString()}</span></div>
    <p class="art-note">全馆 20 款奇物随机抽取。券够整批用券，否则整批用代币，已有券保留。</p>
    <div class="ws-actions">${[1,10].map(n=>{const quote=artifactDrawQuote('curio_ticket',n,r.token_cost);return `<button type="button" class="ws-command" data-curio-draw="${n}" onclick="curioAction('draw','',${n})" ${busy||!quote.available?'disabled':''}>寄存${n}次 · ${quote.amount}${quote.resource==='ticket'?'券':'代币'}</button>`;}).join('')}</div>
    <output class="art-refund-preview" data-curio-loot aria-live="polite">${esc((view?.curioLoot||[]).join(' · ')||'寄存结果将在此实时公示')}</output>
    <details class="art-rule-drawer"><summary>? 寄存概率与升华规则公示</summary><p>全馆 20 款奇物等概率。每抽 80% 产出奇物、20% 产出奇物强化石（初/中/高级分别为 14% / 5% / 1%）。</p><p>${r.qualities.filter(q=>q.weight>0).map(q=>`${q.name} ${(q.weight*.008).toFixed(3)}%`).join(' · ')}</p><p>星辉、银河、天启仅可通过绯红满级升华获得，附榜最高升华至银河。</p></details>
  </div>`;
}
function curioHandoverPanel(view,i){
  if(!i||i.grade<7||!curioRules().templates[i.template].handover)return '';
  const choices=GIRLS.filter(g=>g.id!==view.id&&SAVE.girls[g.id]?.star>0&&!curioIdentity(SAVE.girls[g.id].curio)?.open);
  const picked=view.curioHandoverHero&&choices.some(g=>g.id===view.curioHandoverHero)?view.curioHandoverHero:(choices[0]?.id||'');
  return `<section class="ws-paper art-card-block">
    <div class="art-sec-head"><h4>交班登记处</h4><span class="art-pill-meta">觉醒交班类奇物效果系数 ×1.1</span></div>
    <p class="art-note">变更已绑定携带者须正式办理交班；接班角色原装配奇物将安全归还背包（随身藏具保持不变）。</p>
    ${choices.length?`<div class="art-hero-strip" role="group" aria-label="选择接班伙伴">${choices.map(g=>`<button type="button" class="art-hero-pill ${picked===g.id?'is-selected':''}" aria-pressed="${picked===g.id}" onclick="pickCurioHandoverHero('${g.id}')">${g.img?`<img src="${esc(g.img)}" alt="">`:''}<span><b>${esc(g.name)}</b><small>Lv.${SAVE.girls[g.id].level}</small></span></button>`).join('')}</div>`:''}
    <div class="art-inline-bar">
      <label class="art-compact-select"><span>接班角色</span><select data-curio-handover onchange="pickCurioHandoverHero(this.value)">${choices.map(g=>`<option value="${g.id}" ${picked===g.id?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label>
      <button type="button" class="ws-command" onclick="curioAction('handover')" ${choices.length?'':'disabled'}>办理交班</button>
    </div>
  </section>`;
}
function curioTeamPanel(){
  const r=curioRules(),squadIds=SAVE.squad||[];
  const equipped=squadIds.map(id=>curioIdentity(SAVE.girls?.[id]?.curio)).filter(Boolean);
  const halls={},twins={};
  for(const item of equipped){
    const t=r.templates[item.template];
    if(item.grade>=3){
      halls[t.hall]=(halls[t.hall]||0)+1;
      if(item.template==='20')halls.stage=(halls.stage||0)+1;
    }
    if(['08','09','20'].includes(item.template)&&item.grade>=7&&(t.seal!=='wax'||item.open))twins[item.template]=(twins[item.template]||0)+1;
  }
  const activeHalls=Object.entries(halls).filter(([,n])=>n>=2);
  const activeTwins=Object.entries(twins).filter(([,n])=>n>=2);
  return `<section class="ws-paper art-resonance-card">
    <div class="art-sec-head"><h4>队伍奇物共鸣与馆风</h4><span class="art-pill-meta">当前主编队佩戴 ${equipped.length}/${squadIds.length||6} 件</span></div>
    <div class="art-alliance-bar">
      ${activeHalls.length?activeHalls.map(([h,n])=>`<span class="art-badge is-ok">✦ ${esc(CURIO_HALLS[h])}馆风 · ${n}件</span>`).join(''):'<span class="art-badge">主编队暂未凑齐2件同馆紫品奇物</span>'}
      ${activeTwins.map(([tpl])=>`<span class="art-badge is-gold">★ 双生共鸣：${esc(r.templates[tpl].name)}</span>`).join('')}
    </div>
    <div class="art-inline-bar">
      <label class="art-compact-select"><span>队伍品质共鸣</span><select data-curio-resonance><option value="auto">自动选择满足2件的最高品质</option>${r.qualities.slice(3).map(q=>`<option value="${q.id}" ${SAVE.curio_resonance===q.id?'selected':''}>${esc(q.name)}</option>`).join('')}</select></label>
      <button type="button" class="ws-command" onclick="curioAction('resonate')">保存共鸣</button>
    </div>
    <small class="art-note">不低于所选品质的 2 / 3 / 4 件累计：生命+3%、攻击+3%、防御+3% 与暴伤+4点（乘品质系数）；各独立玩法按锁定队伍实时核算。</small>
    <details class="art-rule-drawer"><summary>? 馆风、榜册与双生共鸣规则</summary><p>馆风按第 2 / 3 / 4 高品质分别激活，绛紫起激活数值、星辉起解锁机制；#20 并窗扇同时计入雾林与悬天台。</p><p>榜册最多生效两条，按正榜、附榜、公柜、黑蜡、登记顺序自动取满足条件的协议。双生（08/09/20）需同队两名角色各佩一件已觉醒同名奇物（黑蜡须启封）。</p><p>单卡奇物百分比上限：攻击/生命/防御 45%，暴击 20%，速度 60%，吸血 30%，减伤 45%。</p></details>
  </section>`;
}
function autoFillCurioAscend(need){
  const inputs=[...document.querySelectorAll('[data-curio-ascend]')];if(!inputs.length)return;
  let left=need;
  const sorted=inputs.map(inp=>({inp,i:curioIdentity(inp.dataset.curioAscend),max:Number(inp.max)||0})).sort((a,b)=>(a.i?.rank||0)-(b.i?.rank||0)||(a.i?.level||0)-(b.i?.level||0)||(a.i?.xp||0)-(b.i?.xp||0));
  for(const {inp} of sorted)inp.value='0';
  for(const {inp,max} of sorted){
    if(left<=0)break;
    const take=Math.min(left,max);
    inp.value=String(take);left-=take;
  }
  syncCurioAscendCount(need);
}
function clearCurioAscend(){
  const inputs=[...document.querySelectorAll('[data-curio-ascend]')];
  for(const inp of inputs)inp.value='0';
  const ctx=curioContext(),ai=ctx?.item?ctx.item.grade-6:-1;
  if(ai>=0)syncCurioAscendCount(curioRules().ascend_copies[ai]);
}
function syncCurioAscendCount(need){
  const total=[...document.querySelectorAll('[data-curio-ascend]')].reduce((s,inp)=>s+(Math.max(0,Number(inp.value))||0),0);
  const out=document.querySelector('[data-curio-ascend-preview]');
  if(out)out.textContent=`已选绯红副本 ${total} / ${need} 件${total===need?' ✓ 数量已就绪':total>need?' ⚠️ 超出所需数量':''}`;
}
function setCurioSalvageCount(n,dustUnit,xpUnit,max){
  const input=document.querySelector('[data-curio-salvage-count]');if(!input)return;
  input.value=String(Math.max(1,Math.min(max,n)));
  syncCurioSalvagePreview(dustUnit,xpUnit,max);
}
function syncCurioSalvagePreview(dustUnit,xpUnit,max){
  const input=document.querySelector('[data-curio-salvage-count]'),out=document.querySelector('[data-curio-salvage-preview]');
  if(!input||!out)return;
  const n=Math.max(1,Math.min(max,Math.floor(Number(input.value)||1)));
  out.textContent=`预计返还：存根 ×${(dustUnit*n).toLocaleString()} · 奇物经验储备 +${(xpUnit*n).toLocaleString()}`;
}
function pickCurioTranscode(tplId){
  const view=currentWorkshop();if(!view)return;
  view.curioTranscode=tplId;
  const sel=document.querySelector('[data-curio-transcode]');if(sel)sel.value=tplId;
  if(typeof paintWorkshop==='function')paintWorkshop('[data-curio-transcode]');
}
function pickCurioHandoverHero(heroId){
  const view=currentWorkshop();if(!view)return;
  view.curioHandoverHero=heroId;
  const sel=document.querySelector('[data-curio-handover]');if(sel)sel.value=heroId;
  if(typeof paintWorkshop==='function')paintWorkshop('[data-curio-handover]');
}
let curioPending=null;
async function curioAction(action,choice='',count=1){
  const ctx=curioContext();if(!ctx||curioPending?.epoch===Store.sessionEpoch)return;const {view,item:i}=ctx,r=curioRules(),query=s=>document.querySelector(`[data-curio-${s}]`)?.value;
  let fields={girl_id:view.id,item_id:ctx.target};
  if(action==='resonate'){fields={choice:query('resonance')};if(fields.choice!=='auto'&&!r.qualities.slice(3).some(q=>q.id===fields.choice))return;}
  else if(action==='draw'){fields={choice:'all',item_id:'auto',count};if(!r.enabled||![1,10].includes(count))return;if(!artifactDrawQuote('curio_ticket',count,r.token_cost).available){toast('寄存材料不足');return;}}
  else if(['equip','salvage','transcode'].includes(action)){
    const selected=curioBag().find(v=>v.key===view.curioChoice);if(!selected)return;fields.item_id=selected.key;
    if(action==='equip'){if(i?.open||selected.i.bound&&selected.i.bound!==view.id||selected.key===ctx.target)return;}
    else {
      delete fields.girl_id;
      if(action==='salvage')fields.count=Math.max(1,Math.min(selected.n,Math.floor(Number(query('salvage-count'))||1)));
      else {if(selected.i.grade>=7||selected.i.pending)return;fields.choice=query('transcode');if(!r.templates[fields.choice]||fields.choice===selected.i.template||r.templates[fields.choice].annex!==r.templates[selected.i.template].annex)return;}
    }
    if(action!=='equip'&&!await window.workshopConfirm(`确认${action==='salvage'?`分解 ${curioName(selected.i)} ×${fields.count}`:`转码 ${curioName(selected.i)}`}？${action==='transcode'?'原可选模块将重新选择。':'该奇物会被消耗，阶位不返还。'}`))return;
  } else {
    if(!i)return;
    if(action==='remove'&&i.open)return;
    if(action==='handover'){
      const target=query('handover');if(i.grade<7||!r.templates[i.template].handover||target===view.id||!SAVE.girls[target]?.star||curioIdentity(SAVE.girls[target].curio)?.open)return;
      fields.choice=target;if(!await window.workshopConfirm('确认交班？目标原奇物将退回背包，此奇物改由接班角色携带。'))return;
    }
    else if(action==='feed'){const key=query('feed'),n=Number(query('count'));if(i.level>=150||!Number.isSafeInteger(n)||n<1||n>10000||!artifactFeedOptions('curios').some(o=>o.id===key)||artifactMaterialStock('curios',key)<n)return;fields.materials={[key]:n};}
    else if(action==='rank'){fields.materials=artifactRankSelection('curios',i,curioRankCost(i));if(i.rank>=60||!fields.materials){toast('请选择足量的同名、同品质奇物');return;}}
    else if(action==='ascend'){
      const ai=i.grade-6;if(ai<0||ai>2||r.templates[i.template].annex&&ai===2||i.level!==150||i.rank<r.ascend_ranks[ai]||i.pending)return;
      fields.materials={};let total=0;for(const input of document.querySelectorAll('[data-curio-ascend]')){const n=Number(input.value),key=input.dataset.curioAscend,copy=curioIdentity(key);if(!Number.isSafeInteger(n)||n<0||!copy||copy.template!==i.template||copy.quality!=='red'||n>(SAVE.curio_inventory[key]||0))return;if(n){fields.materials[key]=n;total+=n;}}
      if(total!==r.ascend_copies[ai]||(SAVE.mats.curio_stub||0)<r.ascend_dust[ai]){toast('升华副本或存根不足');return;}
    }else if(action==='choose'){if(i.pending!==count||!i.candidates.includes(choice))return;fields.count=count;fields.choice=choice;}
    else if(action==='reforge'){if(i.pending||count<1||count>i.modules.length)return;fields.count=count;}
    else if(['unseal','reseal'].includes(action)){if(i.grade<7||r.templates[i.template].seal!=='wax'||i.open===(action==='unseal'))return;}
    else if(action!=='remove')return;
    if(fields.materials&&(action!=='feed'||Object.keys(fields.materials).some(k=>curioIdentity(k)))&&!await confirmArtifactMaterials(fields.materials,{rank:'升阶',ascend:'升华',feed:'吞噬升级'}[action]))return;
  }
  const pending={epoch:Store.sessionEpoch};curioPending=pending;
  try {const result=await Store.mutate(`curio_${action}`,fields);if(!result||view.epoch!==Store.sessionEpoch||!Store.ready())return;if(action==='draw'){view.curioLoot=result.drops||[];if(typeof wsSubmodalState==='object'&&wsSubmodalState?.kind==='curios')wsSubmodalState.lastLoot=result.artifact_loot||[];}refreshCultivationViews(view.id);toast((result.drops||[]).join(' · ')||'奇物配置已保存');return result;}
  finally{if(curioPending===pending)curioPending=null;}
}
