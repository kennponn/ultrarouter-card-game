/* The server owns registration, brackets, HP, reports and island accrual. */
const guildWarUI={epoch:-1,request:0,reportRequest:0,view:null,draft:[],dirty:false,busy:false,version:0,next:'',edition:'',filter:'all',report:null,timer:null,clock:null,read:null,failures:0,section:'entry',picker:null,activeSlot:0,benchRarity:'ALL',search:'',drag:null,pages:{history:1,board:1,matches:1}};
function stopGuildWarUpdates(){clearTimeout(guildWarUI.timer);clearTimeout(guildWarUI.clock);guildWarUI.request++;guildWarUI.reportRequest++;}
let guildWarReplayContext=null,guildWarReplayRequest=0;
function cancelGuildWarReplay(){guildWarReplayRequest++;guildWarReplayContext=null;}
function setGuildWarReplayContext(context){guildWarReplayContext=context;}
function guildWarGirlById(id){
  if(!id)return undefined;
  if(typeof GIRLS_BY_ID!=='undefined')return GIRLS_BY_ID.get(id);
  if(typeof GIRLS!=='undefined'&&Array.isArray(GIRLS)){
    if(guildWarGirlById.src!==GIRLS){guildWarGirlById.src=GIRLS;guildWarGirlById.map=new Map(GIRLS.map(girl=>[girl.id,girl]));}
    return guildWarGirlById.map.get(id);
  }
  return undefined;
}
function guildWarFace(id) {
  const g=guildWarGirlById(id);
  return g?.img ? `<img src="${esc(g.img)}" alt="" decoding="async" loading="lazy" draggable="false">` : '';
}

const warMetrics = [
  ['damage','有效伤害'], ['healing','实际治疗'], ['shielding','提供护盾'],
  ['taken','生命受伤'], ['absorbed','护盾吸收'], ['casts','怒气技能']
];

function guildWarCardStatsMarkup(rows, maxima, best) {
  if (!rows?.length) return '';
  // Keep the large roster's secondary stats inexpensive until the user opens them.
  if (!maxima) return `<ul class="gw-combat-list">${rows.map(r=>`<li><b>${esc(r.name || guildWarGirlById(r.girl_id)?.name || r.girl_id)}</b> ${warMetrics.map(([key,label])=>label+' '+(Number(r[key])||0)).join(' · ')}</li>`).join('')}</ul>`;
  return `<ul class="gw-scorecards">${rows.map(r=>`<li>
    ${guildWarFace(r.girl_id)}<strong>${esc(r.name || guildWarGirlById(r.girl_id)?.name || r.girl_id)}</strong>
    ${best===r?'<em title="本场最高有效伤害">MVP</em>':''}
    ${warMetrics.map(([key,label],i)=>{
      const value=Number(r[key])||0;
      return `<span style="--amount:${(value*100/maxima[i]).toFixed(2)}%"><small>${label} </small>${fleetNumber(value)}</span>`;
    }).join('')}</li>`).join('')}</ul>`;
}

function guildWarReplayStatsMarkup(receipt) {
  const cards=receipt.guildwar?.cards;
  if (!cards) return '';
  const rows=cards.flat().filter(Boolean);
  const maxima=warMetrics.map(([key])=>Math.max(1,...rows.map(r=>Number(r[key])||0)));
  const best=rows.find(r=>r.damage===maxima[0]);
  return `<section class="gw-settlement">
    <h4 class="gw-stat-title">双方角色战斗统计</h4>
    ${cards.map((team,n)=>`<section><h4>${n?'右方':'左方'}</h4>
      ${guildWarCardStatsMarkup(team,maxima,best)}
      ${receipt.guildwar.unattributed?.[n]?`<p>无法归属具体角色的持续伤害：${fleetNumber(receipt.guildwar.unattributed[n])}</p>`:''}
    </section>`).join('')}
    <p>有效伤害含护盾吸收，治疗只计实际恢复。自身代价不计伤害，保命生命重设不计治疗。</p>
  </section>`;
}
function guildWarWaitingMarkup(report){
  if(!report.waiting?.length)return '';
  return `<details><summary>按波查看等待队伍</summary>${report.waiting.map(w=>`<p>第 ${w.wave} 波：${['left','right'].map((key,n)=>`${n?'右方':'左方'} ${(w[key]||[]).map(id=>esc(report.stats?.[n]?.roster.find(m=>m.id===id)?.name||id)).join('、')||'无等待成员'}`).join('；')}</p>`).join('')}<p>等待成员保持已有生命，不自动回血。</p></details>`;
}
async function playGuildWarReplay(cursor,automatic,token=++guildWarReplayRequest){
  const epoch=Store.sessionEpoch,origin=document.body.dataset.page;
  try{
    const {edition,round,slot,wave,pair}=cursor;
    const replayPath=`${SITE.ep.guildwarReplay}?edition=${encodeURIComponent(edition)}&round=${round}&slot=${slot}&wave=${wave}&pair=${pair}`;
    const receipt=await (typeof Store.fetchReplay==='function'?Store.fetchReplay(replayPath):Store.api(replayPath,'GET'));
    if(epoch!==Store.sessionEpoch||token!==guildWarReplayRequest||document.body.dataset.page!==origin)return;
    document.querySelectorAll('#guildwar-body dialog[open]').forEach(dialog=>dialog.close());
    const context={cursor,automatic,token,epoch};
    return showActivityBattle(receipt,`guildwar-${edition}-${round}-${slot}-${wave}-${pair}`,context);
  }catch(e){
    if(epoch!==Store.sessionEpoch||token!==guildWarReplayRequest||document.body.dataset.page!==origin)return;
    if(automatic&&origin==='page-battle'){
      showModal(`<h3>连续回放暂时中断</h3><p>${esc(e.message)}</p><button class="fleet-button" onclick="retryGuildWarSequence()">重试下一场</button><button class="fleet-button" onclick="leaveActivityReplay()">返回玩法</button>`);
    }else toast(e.message);
  }
}
async function startGuildWarSequence(){
  const r=guildWarUI.report;if(!r||r.match.status!=='played')return;
  const token=++guildWarReplayRequest,epoch=Store.sessionEpoch,match={...r.match};
  try{
    const first=await Store.api(`${SITE.ep.guildwarReport}?edition=${encodeURIComponent(match.edition)}&round=${match.round}&slot=${match.slot}&page=1`,'GET');
    if(epoch!==Store.sessionEpoch||token!==guildWarReplayRequest||document.body.dataset.page!=='page-guildwar'||guildWarUI.report?.match!==r.match)return;
    const b=first.bouts[0];if(!b)return toast('本场暂无成员回放');
    return playGuildWarReplay({edition:match.edition,round:match.round,slot:match.slot,wave:b.wave,pair:b.pair},true,token);
  }catch(e){if(epoch===Store.sessionEpoch&&token===guildWarReplayRequest)toast(e.message);}
}
function finishGuildWarSequence(battle){
  const c=guildWarReplayContext,next=battle.activityBattle?.guildwar?.next;
  if(battle.activityBattle?.mode!=='guildwar'||!c?.automatic||c.epoch!==Store.sessionEpoch||c.token!==guildWarReplayRequest||!next)return false;
  if(battle.guildWarAdvancing)return true;
  battle.guildWarAdvancing=true;
  c.pending={...c.cursor,...next};
  showModal('<p role="status">正在读取下一场回放…</p><button class="fleet-button" onclick="leaveActivityReplay()">停止连续回放</button>');
  // Let the current playback finish cleanup before installing the next battle.
  setTimeout(()=>retryGuildWarSequence(),0);
  return true;
}
function retryGuildWarSequence(){
  const c=guildWarReplayContext;
  if(!c?.pending||c.epoch!==Store.sessionEpoch||c.token!==guildWarReplayRequest||document.body.dataset.page!=='page-battle')return;
  if(c.loading)return c.loading;
  closeModal(true);
  c.loading=playGuildWarReplay(c.pending,true,c.token).finally(()=>{c.loading=null;});
  return c.loading;
}
function guildWarPager(kind,page){if(!page||page.total<=page.size)return '';const n=page.number,pages=Math.max(1,Math.ceil(page.total/page.size));return `<nav class="fleet-actions" aria-label="${{history:'历届记录',matches:'比赛列表',board:'排行榜',report:'成员战果'}[kind]}分页"><button class="fleet-button" data-gw-page="${kind}" data-gw-number="${n-1}" ${n<=1?'disabled':''}>上一页</button><span>第 ${n} / ${pages} 页 · 共 ${page.total} 条</span><button class="fleet-button" data-gw-page="${kind}" data-gw-number="${n+1}" ${page.more?'':'disabled'}>下一页</button></nav>`;}
function guildWarQueryString(){const fields=[];if(guildWarUI.edition)fields.push('edition='+encodeURIComponent(guildWarUI.edition));for(const [key,n] of Object.entries(guildWarUI.pages))if(n>1)fields.push(key+'_page='+n);if(guildWarUI.filter!=='all')fields.push('filter='+guildWarUI.filter);return fields.length?'?'+fields.join('&'):'';}
function guildWarHealthBar(hp,max) {
  if (!(max>0)) return '';
  const percent=Math.min(100,Math.max(0,Math.round(hp*100/max)));
  return `<span class="gw-hp" title="${percent}%"><i style="width:${percent}%"></i></span>`;
}

function guildWarHealthMarkup(rows) {
  return (rows||[]).map(h=>`${esc(guildWarGirlById(h.girl_id)?.name||h.girl_id)} ${Math.ceil(100*h.hp/Math.max(1,h.max_hp))}%${h.hp===0?'（阵亡）':''}`).join(' · ');
}

function guildWarCrewMember(m) {
  const health=new Map((m.health||[]).map(h=>[h.girl_id,h]));
  const squad=m.squad?.length?m.squad:[...health.keys()];
  return `<article class="gw-sailor">
    <div><strong>${esc(m.name)}</strong><b class="${m.out?'gw-eliminated':''}">${esc(m.out||'可继续参战')}</b></div>
    <div class="gw-squad">${squad.map(id=>{
      const h=health.get(id),name=esc(guildWarGirlById(id)?.name||id);
      return `<span class="${h?.hp===0?'is-fallen':''}" title="${name}">${guildWarFace(id)||name}${h?guildWarHealthBar(h.hp,h.max_hp):''}</span>`;
    }).join('')}</div>
    <details><summary>${m.last_wave?'第 '+m.last_wave+' 波出战':'尚无出战记录'} · 角色明细</summary>
      <p>${squad.map(id=>esc(guildWarGirlById(id)?.name||id)).join('、')}</p>
      <p>${guildWarHealthMarkup(m.health)||'尚无已保存的生命记录'}</p>
      ${m.combat_complete===false?'<p>早期角色统计不完整，仅显示已记录部分</p>':''}
      ${guildWarCardStatsMarkup(m.combat)}
    </details></article>`;
}

function guildWarStatsMarkup(r) {
  if (!r.stats?.length) return '';
  return `<h3 class="gw-section-label">参战成员详情</h3><div class="gw-rosters">${r.stats.map((side,n)=>`
    <section>
      <h4>${esc(n?r.match.right_name:r.match.left_name)}</h4>
      <p>初始 ${side.members} 人 · 可继续参战 ${side.active} · 阵亡 ${side.fallen} · 超时淘汰 ${side.eliminated}</p>
      <p>剩余生命比例 ${side.health_complete===false?'部分早期记录缺失':`${Math.ceil(100*side.hp/Math.max(1,side.max_hp))}%`} · 有效伤害 ${side.damage}</p>
      ${(side.roster||[]).map(guildWarCrewMember).join('')}
    </section>`).join('')}</div>`;
}
function guildWarTime(ms){return new Date(ms).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});}
function guildWarResource(id) {
  const itemName = Store.profile?.items?.items?.[id]?.name;
  if (itemName) return itemName;
  const stone = /^(gem|chip|curio)_xp_([123])$/.exec(id);
  if (stone) return ['','初级','中级','高级'][stone[2]] + {gem:'宝石',chip:'芯片',curio:'奇物'}[stone[1]] + '强化石';
  return ({gold:'金币',gear_material_box:'装备强化随机材料箱',effort_stone:'普通努力值',effort_advanced:'高级努力值',potential_xp_1:'初级潜能石',potential_xp_2:'高级潜能石'})[id] || id;
}
function guildWarCurrent(v=guildWarUI.view){return !!v&&guildWarUI.next===v.next.id&&guildWarUI.version===(v.me?.version||0);}
function guildWarEditable(v=guildWarUI.view){return !!v&&v.can_edit&&Store.serverNow()<v.next.start_at&&guildWarCurrent(v)&&guildWarUI.epoch===Store.sessionEpoch;}
function guildWarLegal(squad = guildWarUI.draft){const ids=squad.filter(Boolean);return ids.length>0&&ids.length<=6&&ids.every(id=>SAVE.girls[id]?.star>0)&&new Set(ids).size===ids.length;}
function resetGuildWarDraft(v){guildWarUI.draft=Array.from({length:6},(_,i)=>(v.me?.squad||SAVE.squad)[i]||'');guildWarUI.version=v.me?.version||0;guildWarUI.next=v.next.id;guildWarUI.dirty=false;}
function guildWarMatchKey(m){return `${m.round},${m.slot}`;}
function guildWarMatchVisible(m,v){const code=guildWarUI.filter==='mine'?v.my_guild_code:guildWarUI.filter==='guild'?v.guild?.code:null;return guildWarUI.filter==='all'||!!code&&(m.left_code===code||m.right_code===code);}
function guildWarCanReport(m,v){return ['played','bye'].includes(m.status)||[v.my_guild_code,v.guild?.code].filter(Boolean).some(code=>code===m.left_code||code===m.right_code);}
function guildWarStars(id) {
  const stars = SAVE.girls[id]?.star;
  return Number.isInteger(stars) && stars > 0 ? `${stars} 星` : '';
}
function guildWarCharacter(id,i,editable=false){const g=guildWarGirlById(id);return `<${editable?'button type="button"':'div'} class="war-character" ${editable && typeof trainingFrame === "function" ? trainingFrame(SAVE.girls[id]) : ""} ${editable?`data-gw-edit="${i}" data-gw-slot="${i}" draggable="${!!id}" ${guildWarEditable()&&!guildWarUI.busy?'':'disabled'}`:''}><span class="war-position">${i<3?'前排':'后排'} ${i%3+1}</span>${g?.img?`<img src="${esc(g.img)}" alt="" loading="lazy">`:'<span class="war-empty-slot">＋</span>'}<strong>${esc(g?.name||'空位待命')}</strong><small>${g?`${esc(g.rarity||'')}${editable ? ' '+guildWarStars(id) : ''}`:'选择伙伴'}</small></${editable?'button':'div'}>`;}
function guildWarMatchesMarkup(matches, v) {
  const code = v.my_guild_code || v.guild?.code;
  return matches.filter(m => m.left_code || m.right_code).map(m => {
    const own = code && (m.left_code === code || m.right_code === code);
    const done = m.status === "played";
    const lost = done && own && m.winner !== code;
    const outcome = m.status === "bye" ? "轮空" : done ? (own ? (lost ? "惜败" : "胜出") : "已完赛") : "激战中";
    return `
      <article class="war-match-card ${lost ? "is-loss" : done && own ? "is-win" : ""}">
        <div class="war-match-main">
          <div class="war-match-meta">
            <span class="sf-kicker">ROUND ${m.round} · 争夺 ${m.low}–${m.high} 名</span>
            <span class="war-outcome-pill ${lost ? "is-loss" : done ? "is-win" : ""}">${outcome}</span>
          </div>
          <div class="war-match-vs">
            <strong class="${m.winner === m.left_code ? "is-winner" : ""}">${esc(m.left_name || "轮空")}</strong>
            <span class="vs-emblem">VS</span>
            <strong class="${m.winner === m.right_code ? "is-winner" : ""}">${esc(m.right_name || "轮空")}</strong>
          </div>
          <p class="sf-desc">${m.status === "bye" ? "轮空自动晋级，不计入真实胜场" : done ? `${esc(m.decision)} · 胜方：${esc(m.winner === m.left_code ? m.left_name : m.right_name)}` : `第 ${(m.wave || 0) + 1} 波舰队接力准备中`}</p>
        </div>
        <button type="button" class="sf-btn sf-btn-cyan" data-gw-report="${guildWarMatchKey(m)}" ${guildWarCanReport(m, v) ? "" : "disabled"}>查看战果 →</button>
      </article>
    `;
  }).join("") || `
    <div class="war-empty-stage">
      <p>当前处于报名备战阶段，尚无已开赛的对战记录。</p>
    </div>
  `;
}
const warResourceOrder = ['gold','gem_xp_1','chip_xp_1','curio_xp_1','gear_material_box','effort_stone','potential_xp_1'];
function warResourceFamily(id) {
  return id === 'effort_advanced' ? 'effort_stone' : id.replace(/_xp_[23]$/, '_xp_1');
}
function warResourceList(amounts) {
  return Object.keys(amounts).sort((a,b) => warResourceOrder.indexOf(warResourceFamily(a)) - warResourceOrder.indexOf(warResourceFamily(b)));
}
function warResourceImage(id, island = false) {
  const family = warResourceFamily(id);
  if (id === 'gear_material_box') return 'assets/gen/gear_material_box.png';
  if (family === 'potential_xp_1') return `assets/ui/items/${id}.png`;
  if (!warResourceOrder.includes(family)) return 'assets/ui/items/chest.webp';
  if (island && family !== 'effort_stone') return `assets/ui/module-replica/port/${family}.webp`;
  return `assets/ui/items/${family.replace(/_1$/, '')}.webp`;
}
function warResourceIcon(id) {
  return `<img src="${warResourceImage(id)}" alt="" title="${esc(guildWarResource(id))}">`;
}

function guildWarRewards(v) {
  const tiers = v.rewards || [];
  const selected = v.islands.find(i=>i.edition===v.edition?.id);
  const rank = selected?.rank || v.board.find(r=>r.code === (v.my_guild_code || v.guild?.code))?.rank;
  const titles = ['冠军','亚军','季军','第 4 名及以后'];
  return `<header class="war-reward-heading port-paper"><div><h3>公会战排名奖励 · 每人每日产出</h3>
    <p>仅当届报名并锁定参战的成员可收取。结算后连续产出 168 小时，到期停止产出，未领取的收益保留。</p></div>
    <button type="button" class="port-btn sun" data-gw-section="islands">前往资源岛</button></header>
    <div class="war-reward-grid">${tiers.map((row,index) => {
      const mine = rank && Math.min(4,rank) === index+1;
      return `<article class="port-paper war-reward-tier ${mine ? 'is-mine' : ''}" data-gw-tier="${index+1}">
        <h4><span>${index < 3 ? `第 ${index+1} 名 · ` : ''}${titles[index]}</span>${mine ? `<small>本会第 ${rank} 名</small>` : ''}</h4>
        <ul>${warResourceList(row).map(id => `<li>${warResourceIcon(id)}<span>${esc(guildWarResource(id))}</span><b>${guildWarAmount(row[id])}</b></li>`).join('')}</ul>
        <p>${['独享高级潜能石','中级强化石 · 高级努力值','初级强化石 · 高级努力值','表中为第 4 名日产量'][index]}</p>
      </article>`;
    }).join('') || '<p>当前暂无排名奖励数据</p>'}</div>
    <p class="war-reward-note">第 5 名起，所有资源按名次等差递减，末名为第 4 名的 50%。不足一份的进度会继续累积。历史资源岛按当届规则结算，实际产量可点岛查看。</p>`;
}

function guildWarDailyProduction(island,id){
  return (island.hourly?.[id]||0)*island.numerator/island.denominator*86400/(island.period_seconds||3600)/(island.rank_scale||1);
}

function guildWarAmount(value) {
  return value >= 1e9 && typeof formatCurrency === 'function' ? formatCurrency(value) : fleetNumber(value);
}

function guildWarIslandCard(island,id){
  const name = ({gold:'星金矿脉岛',gear_material_box:'强化材料岛'})[id] || guildWarResource(id).replace('万能','').replace('强化石','石'), amount = island?.available?.[id] || 0;
  const rate = island ? guildWarDailyProduction(island,id).toLocaleString('zh-CN',{maximumFractionDigits:2}) : '—';
  const panel = `war-island-detail-${esc(island?.edition || 'preview')}-${esc(id)}`;
  return `<article class="resource-island sea-islet">
    <button type="button" data-gw-island aria-expanded="false" aria-controls="${panel}" aria-label="${esc(name)}，查看日产量">
      <img src="${warResourceImage(id,true)}" alt="">
    </button>
    <div class="islet-tip" id="${panel}">${esc(guildWarResource(id))} · ${rate} / 日</div>
    <div class="port-paper"><h4>${esc(name)}</h4><b title="${island ? amount : '—'}">${warResourceIcon(id)}${island ? guildWarAmount(amount) : '—'}</b>
      <button type="button" class="port-btn aqua" ${island ? `data-gw-claim="${esc(island.edition)}" data-gw-resource="${esc(id)}" data-gw-version="${island.version}"` : ''} ${guildWarUI.busy || !amount ? 'disabled':''}>${!island?'等待解锁':amount?'收取':'已收妥'}</button></div>
  </article>`;
}

function guildWarIslandsMarkup(v) {
  return (v.islands.length ? v.islands : [null]).map(i => {
    const expired = i && Store.serverNow() >= i.end_at;
    const mult = i && i.numerator/i.denominator/(i.rank_scale||1);
    const hasAny = Object.values(i?.available || {}).some(n=>n>0);
    const amounts = i?.hourly || v.rewards?.[0];
    const ordered = amounts ? warResourceList(amounts) : warResourceOrder.slice(0,5);
    const wallet = ordered.map(id => {
      const count = (id === 'gold' ? SAVE.gold : SAVE.mats?.[id]) || 0;
      return `<span title="${esc(guildWarResource(id))} ${count}">${warResourceIcon(id)}${guildWarAmount(count)}</span>`;
    }).join('');
    return `<section class="sea-harvest">
      <header><h3 class="port-label">${i ? `${expired ? '已到期 · 收益保留' : '持续产出中'} · 倍率 ×${mult.toFixed(2)}` : '等待本届排位结算 · 冠军奖励预览'}</h3>
        <span>${i ? `${esc(i.edition)} · ${esc(i.guild_name)} 第 ${i.rank} 名 · 至 ${guildWarTime(i.end_at)}` : '仅本届报名并锁定参战的成员可收取 168 小时收益'}</span></header>
      <div class="sea-isles">${ordered.map(id=>guildWarIslandCard(i,id)).join('')}</div>
      <footer><div class="port-paper"><h3>✧ 我的库存</h3>${wallet}</div>
        <button class="port-btn sun" ${i ? `data-gw-claim="${esc(i.edition)}" data-gw-version="${i.version}"` : ''} ${guildWarUI.busy||!hasAny?'disabled':''}>✦ 一键收取全部</button></footer>
    </section>`;
  }).join('');
}

function guildWarPowerBadge(v) {
  const signed = v.me?.status === 'open';
  const power = signed ? v.me.power : null;
  const ids = guildWarUI.draft.filter(Boolean);
  const draft = ids.every(id=>Number.isFinite(SAVE.card_power?.[id]?.total))
    ? ids.reduce((sum,id)=>sum+SAVE.card_power[id].total,0) : null;
  return `<div class="regatta-power" aria-live="polite">
    ${Number.isFinite(power) ? `<span>报名战力 <b data-gw-power>${fleetNumber(power)}</b></span>` : ''}
    ${guildWarUI.dirty || !Number.isFinite(power) ? `<span title="按队员个人战力合计，报名后以保存阵容为准">预估战力 <b data-gw-estimate>${draft === null ? '—' : fleetNumber(draft)}</b></span>` : ''}
  </div>`;
}

function guildWarEntry(v) {
  const edit = guildWarEditable(v) && !guildWarUI.busy;
  const rank = v.board.find(r=>r.code === (v.my_guild_code || v.guild?.code));
  const members = v.entries.map((e,n)=>{
    const squad = (e.squad || []).map(id=>guildWarGirlById(id)).filter(Boolean);
    return `<button type="button" class="regatta-member" data-gw-roster="${n}" title="查看阵容">
      <img loading="lazy" decoding="async" src="${esc(squad[0]?.img || fleetMemberAvatar(e))}" alt=""><span><b>${esc(e.name)}</b>
        <span>${squad.slice(0,6).map(g=>`<img loading="lazy" decoding="async" src="${esc(g.img)}" alt="${esc(g.name)}">`).join('')}</span>
        ${e.power ? `战力 ${fleetNumber(e.power)}` : '查看阵容'}</span></button>`;
  }).join('');
  return `<section class="regatta-deck port-paper">
    <header class="gw-deck-tools">
      <h3>公会战出战队伍</h3><span>先选阵位，再选择角色替换</span>
      <time>截止 ${guildWarTime(v.next.start_at)}</time>
      <button type="button" class="gw-action" data-gw-sync-main ${edit ? '' : 'disabled'}>选择主页编队</button>
    </header>
    ${guildWarPowerBadge(v)}
    <div class="war-six-grid">${guildWarUI.draft.map((id,i)=>guildWarFormationSlot(id,i,true)).join('')}</div>
    ${guildWarBenchMarkup()}
  </section>
  <details class="gw-signed"><summary>已报名队伍 ${v.entries.length}/${v.guild?.member_limit || '—'}</summary>
  <aside class="regatta-side port-paper">
    <div class="regatta-members">${members || (v.guild ? '<p>暂无报名船员</p>' : '<button class="port-btn aqua" data-nav="page-fleet">前往公会</button>')}</div>
    <h3>周奖励状态</h3><button data-gw-section="rewards" class="regatta-prize"><b>♛ 查看排名奖励</b>
    <small>${rank?.rank ? `第 ${rank.rank} 名 · ${rank.wins} 胜 ${rank.losses} 负` : '开战后按公会排名结算'}</small></button>
  </aside></details>
  ${guildWarDraftFooter(v)}`;
}

function guildWarDraftFooter(v) {
  const busy=guildWarUI.busy, edit=guildWarEditable(v) && !busy, signed=v.me?.status==='open';
  return `<footer class="regatta-foot"><b class="port-paper">✓　已选 ${guildWarUI.draft.filter(Boolean).length}/6</b>
    ${guildWarUI.dirty ? `<button class="port-btn pale" data-gw-reload ${busy?'disabled':''}>还原已保存</button>` : ''}
    ${signed ? `<button class="port-btn pale" data-gw-cancel ${edit?'':'disabled'}>取消报名</button>` : ''}
    <span role="status">${busy ? '正在提交…' : guildWarUI.dirty && !guildWarCurrent(v) ? '版本已更新，草稿已保留，请还原后调整' : guildWarUI.dirty ? '尚未保存' : !edit ? '暂不可报名' : ''}</span>
    ${edit && !guildWarUI.dirty ? `<time data-gw-deadline title="截止 ${guildWarTime(v.next.start_at)}">报名剩余 ${Math.ceil((v.next.start_at-Store.serverNow())/60000)} 分钟</time>` : ''}
    <button class="port-btn sun" data-gw-save ${edit && guildWarLegal()?'':'disabled'}>✧ ${signed?'更新并保存阵容':'保存并报名参战'}</button>
  </footer>`;
}

function guildWarRanking(v) {
  const own = v.matches.filter(m=>[v.my_guild_code,v.guild?.code].filter(Boolean).some(c=>m.left_code===c||m.right_code===c));
  const island = v.islands.find(entry=>entry.edition===v.edition?.id);
  const standings = v.board.map(r=>`<article><b>${r.rank || '—'}</b><span>${esc(r.name)}${r.code === v.guild?.code ? ' · 本会':''}
    <small>${r.members} 队 · ${r.wins} 胜 ${r.losses} 负 ${r.byes ? `${r.byes} 轮空` : ''}${!r.rank ? ` · 争夺 ${r.low}–${r.high} 名`:''}</small></span>
    <button class="port-mini" data-gw-section="reports">战果</button></article>`).join('');
  return `<div class="regatta-kpi port-paper"><span>已集结 ${v.entries.length}/${v.guild?.member_limit || '—'}</span>
    <span>${v.me?.status==='open'?'✓ 已报名就绪':'待报名'}</span>
    <span>资源倍率 ${island ? `×${(island.numerator/island.denominator/(island.rank_scale||1)).toFixed(2)}` : '待结算'}</span><button class="port-mini" data-gw-section="rewards">排名奖励</button></div>
    <div class="regatta-route port-paper"><h3 class="port-label">本公会晋级航线</h3>
    ${own.length ? `<div class="regatta-log">${guildWarMatchesMarkup(own,v)}</div>` : `<b>${v.edition ? '本页暂无公会对战' : '周一 20:00 开赛'}</b><div class="regatta-path"><i></i><i></i></div>`}
    </div>
    <div class="regatta-rank port-paper"><h3 class="port-label">本届排名</h3>
      ${standings ? `<div class="regatta-board">${guildWarPager('board',v.pages?.board)}${standings}</div>` : '<img src="assets/ui/module-replica/port/cup.webp" alt=""><b>开赛后公布排名</b>'}
    </div>
    <span data-gw-countdown>截止 ${guildWarTime(v.next.start_at)}</span>
    <button type="button" class="port-btn sun" data-gw-section="entry">✧　查看战备</button>`;
}

function guildWarArchive(v) {
  const matches = v.matches.filter(m=>guildWarMatchVisible(m,v) && (m.left_code||m.right_code));
  const message = v.matches.length || v.edition ? '暂无符合条件的对战记录' : '报名备战中，暂无对战记录';
  return `<div class="regatta-archive port-paper">
    <h3 class="port-label">群岛对战档案</h3>
    <div class="regatta-filters"><button type="button" class="port-mini" data-gw-refresh>⟳ 刷新</button>
    ${Object.entries({guild:'本公会',mine:'我的参战',all:'全部公开'}).map(([key,label])=>`<button type="button" data-gw-filter="${key}" aria-pressed="${guildWarUI.filter===key}">${label}</button>`).join('')}</div>
    <div class="regatta-log">${guildWarPager('matches',v.pages?.matches)}
    ${matches.length ? guildWarMatchesMarkup(matches,v) : `<div class="regatta-empty"><div></div><b>✧　${message}　✧</b><button class="port-btn aqua" data-gw-section="ranking">✦ 查看赛程</button></div>`}</div>
  </div>
  <dialog id="guildwar-report" class="guild-dialog war-report-dialog" aria-label="公会对战战果">${guildWarReportMarkup()}</dialog>`;
}

function guildWarRules() {
  const cards = [
    ['calendar','报名与锁定','周一 20:00 截止报名，自动开战'],
    ['cup','全名次排名赛','每家公会获得唯一名次'],
    ['blades','同场残血接力','同场继承血量，下一轮重置。每局满 20 回合按全队剩余生命比例裁定。'],
    ['castle','168 小时资源岛','仅当届报名并锁定参战者可收取，按名次产出金币、强化石、材料箱、努力值与潜能石，到期保留']
  ];
  return `<dialog class="port-dialog" id="gw-rules" aria-label="公会战航行须知">
    <button type="button" class="port-close" data-gw-close aria-label="关闭">×</button>
    <h2>群岛公会战 · 航行须知</h2>
    <section>${cards.map(([art,title,description])=>`<article><img src="assets/ui/module-replica/port/${art}.webp" alt=""><div><h4>${title}</h4><p>${description}</p></div></article>`).join('')}</section>
    <button type="button" class="port-btn sun" data-gw-section="rewards">查看排名奖励</button>
  </dialog>`;
}

function guildWarMarkup(v) {
  const tab = guildWarUI.section || 'entry';
  const tabs = {entry:'战备编队', ranking:'赛程与排名', reports:'对战战果', rewards:'排名奖励', islands:'资源群岛'};
  const counts = {reports:v.pages?.matches?.total ?? v.matches.length, islands:v.islands.reduce((sum,i)=>sum+Object.values(i.available||{}).filter(n=>n>0).length,0)};
  const nav = `<nav class="regatta-tabs" role="tablist" aria-label="公会战栏目">
    ${Object.entries(tabs).map(([key,name])=>`<button type="button" role="tab" id="gw-tab-${key}" data-gw-section="${key}" aria-controls="gw-panel-${key}" aria-selected="${key===tab}" tabindex="${key===tab?0:-1}">${name}${counts[key]?`<em>${counts[key]}</em>`:''}</button>`).join('')}
    </nav><button type="button" class="port-help" data-gw-rules aria-label="玩法规则">?</button>`;
  const header = typeof expeditionHeader === 'function' ? expeditionHeader('群岛公会战','onclick="navigateBackFromSubpage()"','',nav) : nav;
  const panels = {entry:guildWarEntry, ranking:guildWarRanking, reports:guildWarArchive, rewards:guildWarRewards, islands:guildWarIslandsMarkup};
  return `${header}${guildWarPeriodMarkup(v,tab)}
    <div class="war-hero-stage regatta" style="--hero-art:url('${esc(new window.URL('assets/guild-v2/banner-guildwar.webp',document.baseURI).href)}')">
    ${Object.entries(panels).map(([key,render])=>`<section id="gw-panel-${key}" role="tabpanel" aria-labelledby="gw-tab-${key}" ${tab===key?'':'hidden'}>${render(v)}</section>`).join('')}
    </div>${guildWarRules()}
    <dialog class="guild-dialog war-team-dialog" aria-label="公会战阵容详情"></dialog>`;
}


function guildWarOpenDialog(content){const dialog=document.querySelector('#guildwar-body .war-team-dialog');dialog.innerHTML=`<header class="g-dialog-heading"><div><span class="g-overline">GUILD WAR FORMATION</span><h2>编成你的出战队伍</h2></div><button class="g-icon-button" data-gw-close aria-label="关闭">×</button></header>${content}`;window.UI?.enhanceContainer?.(dialog);if(!dialog.open)dialog.showModal();}
function guildWarRenderPicker(){const p=guildWarUI.picker;if(!p)return;guildWarOpenDialog(`<p class="war-muted">先选择位置，再选择角色替换。截止 ${guildWarTime(guildWarUI.view.next.start_at)}</p><div class="war-editor-toolbar"><span>独立编成你的出战队伍</span><button class="g-text-button" data-gw-copy>选择主页编队</button></div><div class="war-editor-slots">${p.squad.map((id,i)=>`<div class="war-editor-slot ${p.slot===i?'is-selected':''}">${guildWarCharacter(id,i,true)}</div>`).join('')}</div><div class="war-editor-toolbar"><h3>可上阵角色</h3><button class="g-text-button g-danger" data-gw-remove>移除所选位置</button></div><div class="war-card-picker" data-formation-bench="guildwar">${GIRLS.filter(g=>SAVE.girls[g.id]?.star>0).map(g=>`<button class="war-pick-card ${p.squad.includes(g.id)?'is-used':''}" draggable="true" data-gw-pick="${esc(g.id)}">${g.img?`<img src="${esc(g.img)}" alt="" loading="lazy">`:''}<span><strong>${esc(g.name)}</strong><small>${esc(g.rarity||'')} ${guildWarStars(g.id)}</small></span><em>${p.squad.includes(g.id)?'已上阵':'选择'}</em></button>`).join('')}</div><footer class="g-dialog-actions"><span>${p.squad.filter(Boolean).length} / 6 位</span><button class="g-button" data-gw-close>取消</button><button class="g-button g-button-primary" data-gw-apply>保存并报名</button></footer>`);}

function guildWarPairTeams(report, bout) {
  if (!bout) return null;
  const left = report.stats?.[0]?.roster?.find(m=>m.id===bout.left_id);
  const right = report.stats?.[1]?.roster?.find(m=>m.id===bout.right_id);
  if (!left?.squad?.length || !right?.squad?.length) return null;
  return {opponent:{...left,label:report.match.left_name || '左方'}, player:{...right,label:report.match.right_name || '右方'}};
}

function guildWarComparePair(key) {
  const r = guildWarUI.report, dialog = document.getElementById('guildwar-report');
  if (!dialog?.open || !r) return;
  const bout = r.bouts.find(b=>`${b.wave},${b.pair}`===key);
  const sides = guildWarPairTeams(r,bout);
  if (!sides) return;
  const offset = dialog.scrollTop;
  dialog.close();
  previewDuelTeams({title:`公会战 · 第 ${bout.wave} 波阵容对照`,...sides,
    note:'按本场战果的左右顺序展示双方锁定的参战队伍。',back:'返回战果',
    onBack() {
      if (guildWarUI.report !== r || guildWarUI.epoch !== Store.sessionEpoch || document.body.dataset.page !== 'page-guildwar') return;
      const current = document.getElementById('guildwar-report');
      if (current && !current.open) { current.showModal(); current.scrollTop=offset; }
    }});
}

function guildWarDuelSide(b,n) {
  const health=b.end_health?.[n]||[];
  const hp=health.reduce((sum,h)=>sum+h.hp,0),max=health.reduce((sum,h)=>sum+h.max_hp,0);
  const name=n?b.right_name:b.left_name, out=n?b.right_out:b.left_out;
  return `<section class="gw-duelist">
    ${guildWarFace(health[0]?.girl_id)}
    <div><strong>${esc(name)}</strong><small>${esc(out||'残血继续参战')}</small>
    ${max?`<details><summary>${guildWarHealthBar(hp,max)} ${Math.round(hp*100/max)}%</summary>${guildWarHealthMarkup(health)}</details>`:''}</div>
  </section>`;
}

function guildWarReportMarkup() {
  const r=guildWarUI.report;
  if (!r) return '';
  const waves=new Map();
  for (const b of r.bouts) {
    if (!waves.has(b.wave)) waves.set(b.wave,[]);
    waves.get(b.wave).push(b);
  }
  const score=r.stats?.length===2?r.stats.map(s=>s.active).join(' : '):'';
  return `<button class="gw-dismiss" data-gw-close aria-label="关闭公会战果">×</button>
    <header class="gw-duel-banner">
      <h2><span>${esc(r.match.left_name||'轮空')}</span><i>VS</i><span>${esc(r.match.right_name||'轮空')}</span></h2>
      ${score?`<strong>${score}</strong><small>可继续参战人数</small>`:''}
      <b>${esc(r.match.decision||'正在进行')}</b>
    </header>
    <div class="gw-round">第 ${r.match.round} 轮 · 同波队伍同时作战，存活成员残血接力
      ${r.match.status==='played'&&r.bouts.length?'<button class="gw-action" data-gw-sequence>▶ 全场回放</button>':''}
    </div>
    ${[...waves].map(([wave,bouts])=>`<details class="war-wave" open><summary>第 ${wave} 波</summary>
      ${bouts.map(b=>`<article class="war-pair">
        ${guildWarDuelSide(b,0)}
        <section class="gw-duel-actions"><b>${esc(b.decision||'VS')}</b>
          <button class="gw-action" data-gw-replay="${b.round},${b.slot},${b.wave},${b.pair}" data-gw-replay-edition="${esc(b.edition)}">本场回放</button>
          ${guildWarPairTeams(r,b)?`<button class="gw-action" data-gw-compare="${b.wave},${b.pair}">阵容对照</button>`:''}
        </section>
        ${guildWarDuelSide(b,1)}
      </article>`).join('')}</details>`).join('')||'<p class="war-empty">暂无成员战斗，轮空不产生战果。</p>'}
    ${guildWarPager('report',r.page)}${guildWarStatsMarkup(r)}${guildWarWaitingMarkup(r)}
    <button class="gw-action gw-finish" data-gw-close>关闭</button>`;
}
function guildWarViewSig(view) {
  if (!view) return '';
  const { save, server_now, revision, ...rest } = view;
  return JSON.stringify([
    rest,
    guildWarUI.section,
    guildWarUI.edition,
    guildWarUI.filter,
    guildWarUI.draft,
    guildWarUI.dirty,
    guildWarUI.busy,
    guildWarUI.activeSlot,
    guildWarUI.benchRarity,
    guildWarUI.pages,
    guildWarEditable(view),
  ]);
}

function paintGuildWar() {
  const body = document.getElementById('guildwar-body');
  if (!body || !guildWarUI.view) return;
  guildWarUI.lastViewSig = guildWarViewSig(guildWarUI.view);
  const expanded = Array.from(body.querySelectorAll('[data-gw-island][aria-expanded=true]'),el=>el.getAttribute('aria-controls'));
  const scrollers = '.war-bench-grid,.regatta-members,.regatta-log,.regatta-board,#gw-panel-islands,#gw-panel-rewards';
  const offsets = Array.from(body.querySelectorAll(scrollers),el=>el.scrollTop);
  const search = body.querySelector('[data-gw-search]');
  const caret = search && search === document.activeElement ? search.selectionStart : null;
  body.innerHTML = guildWarMarkup(guildWarUI.view);
  window.UI?.enhanceContainer?.(body);
  body.querySelectorAll('[data-gw-island]').forEach(el=>{
    if (expanded.includes(el.getAttribute('aria-controls'))) {
      el.setAttribute('aria-expanded','true');
      el.closest('.resource-island').classList.add('is-expanded');
    }
  });
  body.onclick = guildWarClick;
  body.onchange = guildWarChange;
  body.onkeydown = guildWarReferenceKey;
  body.oninput = event => {
    if (!event.target.hasAttribute('data-gw-search')) return;
    guildWarUI.search = event.target.value;
    filterGuildWarBench(body);
    body.querySelector('.war-bench-grid').scrollTop = 0;
  };
  filterGuildWarBench(body);
  body.querySelectorAll(scrollers).forEach((el,i)=>el.scrollTop=offsets[i] || 0);
  if (caret != null) {
    const input = body.querySelector('[data-gw-search]');
    input.focus({preventScroll:true});
    input.setSelectionRange(caret,caret);
  }
}

function filterGuildWarBench(body) {
  const query = (guildWarUI.search || '').trim().toLowerCase();
  let matches = 0;
  body.querySelectorAll('[data-gw-reserve]').forEach(el=>{
    el.hidden = !el.dataset.name.toLowerCase().includes(query);
    if (!el.hidden) matches++;
  });
  body.querySelector('[data-gw-empty]').hidden = matches > 0;
}
function guildWarTick() {
  clearTimeout(guildWarUI.clock);
  if (guildWarUI.epoch!==Store.sessionEpoch || document.body.dataset.page!=='page-guildwar' || document.hidden || !guildWarUI.view) return;
  const body=document.getElementById('guildwar-body'),v=guildWarUI.view,label=body.querySelector('[data-gw-countdown]');
  const deadline=body.querySelector('[data-gw-deadline]');
  const minutes=Math.ceil((v.next.start_at-Store.serverNow())/60000);
  const deadlineText=minutes>0?`报名剩余 ${minutes} 分钟`:'报名截止';
  const labelText=minutes>0?`截止 ${guildWarTime(v.next.start_at)} · 剩余 ${minutes} 分钟`:'报名截止，正在读取锁定结果…';
  if(deadline && deadline.textContent!==deadlineText)deadline.textContent=deadlineText;
  if(label && label.textContent!==labelText)label.textContent=labelText;
  if (!guildWarEditable()) body.querySelectorAll('[data-gw-slot],[data-gw-save],[data-gw-cancel],[data-gw-reserve],[data-gw-sync-main],[data-gw-clear-slot]').forEach(el=>{
    if (!el.disabled) el.disabled=true;
    if (el.getAttribute('aria-disabled')!=='true') el.setAttribute('aria-disabled','true');
    if (el.draggable) el.draggable=false;
    if (el.hasAttribute('data-gw-slot') && el.tabIndex!==-1) el.tabIndex=-1;
  });
  guildWarUI.clock=setTimeout(guildWarTick,1000);
}
function guildWarPollInterval(view=guildWarUI.view) {
  const now=Store.serverNow();
  const activeMatch=(view?.matches||[]).some(match=>match&&!['played','bye'].includes(match.status));
  const editionActive=['running','active','fighting','locked'].includes(view?.edition?.status);
  const pastStart=Boolean(view?.next?.start_at && now>=view.next.start_at);
  let base=30000;
  if (activeMatch || editionActive || pastStart) base=8000;
  else if (view?.can_edit && view?.next?.start_at && now<view.next.start_at) base=15000;
  return guildWarUI.failures ? Math.min(60000, base * 2 ** guildWarUI.failures) : base;
}
async function renderGuildWar(force=false){
  if(document.body.dataset.page!=='page-guildwar'||document.hidden||!requireGame())return;const epoch=Store.sessionEpoch;
  if(guildWarUI.epoch!==epoch){stopGuildWarUpdates();Object.assign(guildWarUI,{epoch,view:null,lastViewSig:'',draft:[],dirty:false,busy:false,version:0,next:'',edition:'',filter:'all',report:null,read:null,failures:0,section:'entry',picker:null,activeSlot:0,benchRarity:'ALL',search:'',drag:null,pages:{history:1,board:1,matches:1}});}
  if(guildWarUI.busy)return;
  const query=guildWarQueryString();
  if(guildWarUI.read){const read=guildWarUI.read;read.force=read.force||force;if(read.query!==query||read.request!==guildWarUI.request){read.queued=true;guildWarUI.request++;}return read.promise;}
  clearTimeout(guildWarUI.timer);
  const read={epoch,query,request:++guildWarUI.request,queued:false,force};guildWarUI.read=read;
  const body=document.getElementById('guildwar-body');if(!guildWarUI.view)body.innerHTML='<div class="port-wait" role="status">正在读取公会战… <button onclick="navigateBackFromSubpage()">返回</button></div>';
  const current=()=>epoch===Store.sessionEpoch&&read.request===guildWarUI.request&&document.body.dataset.page==='page-guildwar'&&!document.hidden;
  read.promise=(async()=>{try{const view=await Store.api(SITE.ep.guildwar+query,'GET');if(!current())return;guildWarUI.failures=0;if(view.save)Store.applyState(view);guildWarUI.view=view;for(const [k,p] of Object.entries(view.pages||{}))guildWarUI.pages[k]=p.number;if(!guildWarUI.edition&&view.edition)guildWarUI.edition=view.edition.id;if(!guildWarUI.dirty)resetGuildWarDraft(view);if(guildWarUI.report?.match.edition!==view.edition?.id)guildWarUI.report=null;const nextSig=guildWarViewSig(view);const hasBody=body.childElementCount>0&&!body.querySelector('.port-wait');const changed=read.force||!hasBody||nextSig!==guildWarUI.lastViewSig;if(changed&&!body.querySelector('dialog[open]')&&(read.force||!guildWarUI.dirty||!body.contains(document.activeElement)||!guildWarEditable()))paintGuildWar();guildWarTick();renderTopbar();}
  catch(e){if(current()){guildWarUI.failures=Math.min(3,guildWarUI.failures+1);if(guildWarUI.failures===1)toast(e.message);if(!guildWarUI.view)body.innerHTML='<div class="port-wait" role="status">暂时无法读取公会战，正在等待重连。<button class="port-mini" onclick="renderGuildWar(true)">重试</button><button class="port-mini" onclick="navigateBackFromSubpage()">返回</button></div>';}}
  finally{if(guildWarUI.read===read){guildWarUI.read=null;if(epoch===Store.sessionEpoch&&document.body.dataset.page==='page-guildwar'&&!document.hidden&&!guildWarUI.busy){if(read.queued)return renderGuildWar(read.force);clearTimeout(guildWarUI.timer);guildWarUI.timer=setTimeout(()=>renderGuildWar(),guildWarPollInterval());}}}})();
  return read.promise;
}
function guildWarTabKey(event){
  const button=event.target.closest('[role="tab"]');if(!button||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  const tabs=[...button.parentElement.querySelectorAll('[role="tab"]')],index=tabs.indexOf(button);
  const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length;
  event.preventDefault();guildWarUI.section=tabs[next].dataset.gwSection;paintGuildWar();document.getElementById('gw-tab-'+guildWarUI.section)?.focus();
}
function guildWarChange(event){const el=event.target;if(el.hasAttribute('data-gw-edition')){cancelGuildWarReplay();guildWarUI.edition=el.value;guildWarUI.pages.board=1;guildWarUI.pages.matches=1;guildWarUI.report=null;guildWarUI.reportRequest++;return renderGuildWar(true);}if(el.hasAttribute('data-gw-slot')&&!el.disabled&&!guildWarUI.busy&&guildWarEditable()){
    const teams = editFormationSlots([guildWarUI.draft], 0, Number(el.dataset.gwSlot), el.value);
    if (!teams || (el.value && !SAVE.girls[el.value]?.star)) return;
    guildWarUI.draft = teams[0];
    guildWarUI.dirty = true;
    paintGuildWar();
  }}
async function guildWarClick(event){
  const slot=event.target.closest('[data-gw-edit]'),remove=event.target.closest('[data-gw-clear-slot]');
  if(slot && guildWarEditable() && !guildWarUI.busy && Store.ready()){
    const index=Number(slot.dataset.gwEdit);
    if(!Number.isInteger(index)||index<0||index>=6)return;
    if (remove) {
      const teams = editFormationSlots([guildWarUI.draft], 0, index, '');
      if (!teams) return;
      guildWarUI.draft = teams[0];
      guildWarUI.dirty = true;
    }
    guildWarUI.activeSlot=index;refreshGuildWarDraft();return;
  }
  const islandButton=event.target.closest('[data-gw-island]');if(islandButton){const article=islandButton.closest('.resource-island'),expanded=islandButton.getAttribute('aria-expanded')!=='true';article.classList.toggle('is-expanded',expanded);islandButton.setAttribute('aria-expanded',String(expanded));return;}
  const sectionButton=event.target.closest('[data-gw-section]');
  if(sectionButton){guildWarUI.section=sectionButton.dataset.gwSection;paintGuildWar();return;}
  const control=event.target.closest('button');if(control?.hasAttribute('data-gw-close')){control.closest('dialog').close();guildWarUI.picker=null;return;}
  const b=event.target.closest('button');if(!b||b.disabled||guildWarUI.busy||(typeof fleetScreen!=='undefined'&&fleetScreen.busy)||!Store.ready()||guildWarUI.epoch!==Store.sessionEpoch)return;
  if(b.dataset.nav)return nav(b.dataset.nav);const v=guildWarUI.view,epoch=Store.sessionEpoch;
  if(b.dataset.gwFleet){fleetScreen.tab=b.dataset.gwFleet;return nav('page-fleet');}
  if(b.hasAttribute('data-gw-refresh'))return renderGuildWar(true);
  if(b.hasAttribute('data-gw-rules')){const rules=document.getElementById('gw-rules');if(!rules.open)rules.showModal();return;}
  if(b.hasAttribute('data-gw-roster')){const member=v.entries[Number(b.dataset.gwRoster)];if(member)guildWarOpenRosterDialog(member);return;}
  if(b.dataset.gwRarity){guildWarUI.benchRarity=b.dataset.gwRarity;return paintGuildWar();}
  if(b.dataset.gwReserve)return guildWarMove(b.dataset.gwReserve,guildWarUI.activeSlot||0);
  if(b.hasAttribute('data-gw-sync-main')) return chooseHomeSquad(ids=>{
    if(!guildWarEditable() || guildWarUI.busy)return;
    guildWarUI.draft=Array.from({length:6},(_,i)=>ids[i]||'');
    guildWarUI.dirty=true;refreshGuildWarDraft();
  });
  if(b.dataset.gwPick||b.hasAttribute('data-gw-copy')||b.hasAttribute('data-gw-remove')||b.hasAttribute('data-gw-apply')){
    const p=guildWarUI.picker;if(!p||!guildWarEditable())return toast('报名已截止或阵容已更新，请关闭编队并重新读取。');
    if (b.dataset.gwPick || b.hasAttribute('data-gw-remove')) {
      const id = b.dataset.gwPick || '';
      if (id && !SAVE.girls[id]?.star) return;
      const teams = editFormationSlots([p.squad], 0, p.slot, id);
      if (!teams) return;
      p.squad = teams[0];
    }
    if (b.hasAttribute('data-gw-copy')) return chooseHomeSquad(ids=>{
      if(!guildWarEditable() || guildWarUI.busy || p!==guildWarUI.picker)return;
      p.squad=Array.from({length:6},(_,i)=>ids[i]||'');
      guildWarRenderPicker();
    });
    if (b.hasAttribute('data-gw-apply')) {
      if (!guildWarLegal(p.squad)) return toast('请至少选择一名已拥有的角色。');
      guildWarUI.draft = p.squad;
      guildWarUI.dirty = true;
      guildWarUI.picker = null;
      b.closest('dialog').close();
      paintGuildWar();
      return guildWarClick({target:document.querySelector('[data-gw-save]')});
    }
    return guildWarRenderPicker();
  }
  if(b.dataset.gwPage){
    const kind=b.dataset.gwPage,n=Number(b.dataset.gwNumber),page=kind==='report'?guildWarUI.report?.page:v.pages?.[kind];
    if(!page||!Number.isSafeInteger(n)||n<1||n>Math.ceil(page.total/page.size))return;
    if(kind==='report'){const match=guildWarUI.report.match;const proxy=document.createElement('button');proxy.dataset.gwReport=`${match.round},${match.slot}`;proxy.dataset.gwReportPage=String(n);return guildWarClick({target:proxy});}
    guildWarUI.pages[kind]=n;return renderGuildWar(true);
  }
  if(b.dataset.gwFilter){guildWarUI.filter=b.dataset.gwFilter;guildWarUI.pages.matches=1;return v.pages?renderGuildWar(true):paintGuildWar();}
  if(b.hasAttribute('data-gw-reload')){if(guildWarUI.dirty&&!window.confirm('放弃未保存的阵容修改并读取服务器配置？'))return;guildWarUI.dirty=false;return renderGuildWar();}
  if(b.dataset.gwReport){cancelGuildWarReplay();const [round,slot]=b.dataset.gwReport.split(','),edition=v.edition.id,token=++guildWarUI.reportRequest;try{const report=await Store.api(`${SITE.ep.guildwarReport}?edition=${encodeURIComponent(edition)}&round=${round}&slot=${slot}${b.dataset.gwReportPage?'&page='+b.dataset.gwReportPage:''}`,'GET');if(epoch===Store.sessionEpoch&&token===guildWarUI.reportRequest&&document.body.dataset.page==='page-guildwar'&&guildWarUI.view?.edition?.id===edition){guildWarUI.report=report;guildWarUI.section='reports';paintGuildWar();document.getElementById('guildwar-report').showModal();}}catch(e){if(epoch===Store.sessionEpoch)toast(e.message);}return;}
  if(b.dataset.gwCompare)return guildWarComparePair(b.dataset.gwCompare);
  if(b.hasAttribute('data-gw-sequence'))return startGuildWarSequence();
  if(b.dataset.gwReplay){const [round,slot,wave,pair]=b.dataset.gwReplay.split(',').map(Number);return playGuildWarReplay({edition:b.dataset.gwReplayEdition,round,slot,wave,pair});}

  let action,fields;
  if(b.dataset.gwClaim){action='guildwar_claim';fields={choice:b.dataset.gwClaim,count:Number(b.dataset.gwVersion)};if(b.dataset.gwResource)fields.item_id=b.dataset.gwResource;}
  else{if(!guildWarEditable())return;fields={choice:guildWarUI.next,count:guildWarUI.version};if(b.hasAttribute('data-gw-save')){if(!guildWarLegal())return;action='guildwar_save';fields.squad=guildWarUI.draft.filter(Boolean);}else if(b.hasAttribute('data-gw-cancel')){if(!window.confirm('取消下届公会战报名？截止前可重新报名。'))return;action='guildwar_cancel';}else return;}
  guildWarUI.busy=true;guildWarUI.request++;clearTimeout(guildWarUI.timer);paintGuildWar();try{const result=await Store.mutate(action,fields);if(epoch!==Store.sessionEpoch||!result)return;if(action!=='guildwar_claim')guildWarUI.dirty=false;toast(result.drops?.join(' · ')||'公会战记录已更新');}finally{if(epoch===Store.sessionEpoch){guildWarUI.busy=false;if(document.body.dataset.page==='page-guildwar')await renderGuildWar();}}
}
document.addEventListener('visibilitychange',()=>{if(document.body.dataset.page==='page-guildwar'){if(document.hidden)stopGuildWarUpdates();else{guildWarTick();renderGuildWar();}}});
window.addEventListener('online',()=>{if(document.body.dataset.page==='page-guildwar'&&!document.hidden){guildWarUI.failures=0;renderGuildWar();}});


function guildWarFormationSlot(id, i, editable = false, own = editable) {
  const g = guildWarGirlById(id);
  const locked = !guildWarEditable() || guildWarUI.busy;
  const row = `${i<3?'前排':'后排'} ${i%3+1}`;
  const actions = editable ? `data-gw-edit="${i}" role="button" tabindex="${locked?-1:0}" aria-label="${esc(g?.name || '空位')}，${row}" aria-pressed="${guildWarUI.activeSlot===i}" aria-disabled="${locked}" data-gw-slot="${i}" draggable="${Boolean(id && !locked)}"` : '';
  const stars = own && g ? SAVE.girls[id]?.star || 0 : 0;
  return `<div class="regatta-card" data-grade="${esc(g?.rarity||'')}" ${actions}>
    ${g ? guildWarPortrait(g) : '<div class="regatta-face">＋</div>'}
    <span class="regatta-row">${row}</span>
    ${editable && id && !locked ? `<button type="button" data-gw-clear-slot="${i}" title="下阵" aria-label="下阵">×</button>` : ''}
    <strong>${esc(g?.name||'待命空位')}</strong>
    ${stars ? `<small class="slot-stars"><span class="sr-only">${guildWarStars(id)}</span>${stars<=5?'★'.repeat(stars):`★ × ${stars}`}</small>` : ''}
  </div>`;
}

function guildWarPortrait(g) {
  return `<div class="regatta-face">${g.img?`<img src="${esc(g.img)}" alt="${esc(g.name)}" loading="lazy" draggable="false">`:''}<b>${esc(g.rarity || '')}</b></div>`;
}

function guildWarBenchMarkup() {
  const locked = !guildWarEditable() || guildWarUI.busy;
  const owned = GIRLS.filter(g=>SAVE.girls[g.id]?.star>0);
  const rarity = guildWarUI.benchRarity || 'ALL';
  const filtered = rarity==='ALL' ? owned : owned.filter(g=>g.rarity===rarity);
  if (typeof modeCrewOrder === 'function') modeCrewOrder(filtered,'rarity');
  return `<div class="regatta-bench port-paper" data-gw-bench data-formation-bench="guildwar">
    <header><h3>可选伙伴</h3><input type="search" data-gw-search aria-label="搜索伙伴" placeholder="⌕  搜索伙伴…" value="${esc(guildWarUI.search || '')}">
    ${['ALL','SSR','SR','R'].map(r=>`<button type="button" data-gw-rarity="${r}" aria-pressed="${rarity===r}">${r==='ALL'?'全部':r}</button>`).join('')}</header>
    <div class="war-bench-grid">${filtered.map(g=>{
      const used = guildWarUI.draft.includes(g.id);
      return `<button type="button" class="regatta-card" data-grade="${esc(g.rarity||'')}" data-name="${esc(g.name)}" title="${esc(g.name)} · ${guildWarStars(g.id)}" aria-pressed="${used}"
        draggable="${!locked}" ${locked?'disabled':''} data-gw-reserve="${esc(g.id)}" data-gw-pick="${esc(g.id)}">
        ${guildWarPortrait(g)}<span class="sr-only">${guildWarStars(g.id)}</span>${used?'<em>✓</em>':''}</button>`;
    }).join('')}<p data-gw-empty>没有符合条件的伙伴</p></div></div>`;
}

function guildWarMove(id, slot) {
  if (!Store.ready() || !guildWarEditable() || guildWarUI.busy || !SAVE.girls[id]?.star) return;
  const draft = guildWarUI.draft;
  const target = slot === null ? draft.indexOf(id) : slot;
  const teams = editFormationSlots([draft], 0, target, slot === null ? '' : id);
  if (!teams) return;
  const [squad] = teams;
  guildWarUI.draft = squad;
  if (slot !== null) {
    const nextEmpty = squad.findIndex(x => !x);
    guildWarUI.activeSlot = nextEmpty >= 0 ? nextEmpty : (slot + 1) % 6;
  }
  guildWarUI.dirty = true;
  refreshGuildWarDraft();
}

// Keep the bench DOM, decoded portraits, filters and scroll position during replacements.
function refreshGuildWarDraft() {
  const v=guildWarUI.view, entry=document.getElementById('gw-panel-entry');
  if (!entry || !v) return paintGuildWar();
  entry.querySelector('.war-six-grid').innerHTML=guildWarUI.draft.map((id,i)=>guildWarFormationSlot(id,i,true)).join('');
  entry.querySelector('.regatta-power').outerHTML=guildWarPowerBadge(v);
  entry.querySelector('.regatta-foot').outerHTML=guildWarDraftFooter(v);
  entry.querySelectorAll('[data-gw-reserve]').forEach(button=>{
    const active=guildWarUI.draft.includes(button.dataset.gwReserve);
    if (active===button.matches('[aria-pressed="true"]')) return;
    button.setAttribute('aria-pressed',String(active));
    if (active) button.insertAdjacentHTML('beforeend','<em>✓</em>');
    else button.querySelector('em')?.remove();
  });
  guildWarUI.lastViewSig=guildWarViewSig(v);
}

function guildWarOpenRosterDialog(member) {
  const ownerID = Store.authUserId || Store.profile?.user_id || guildWarUI.view?.me?.user_id;
  const own = Number.isSafeInteger(ownerID) && ownerID > 0 && ownerID === member.user_id;
  const dialog = document.querySelector("#guildwar-body .war-team-dialog");
  if (!dialog) return;
  dialog.innerHTML = `
    <header class="gw-roster-title">
      <div>
        <h2>${esc(member.name)} 的出战阵型</h2>
        ${Number.isFinite(member.power) ? `<strong>报名战力 ${fleetNumber(member.power)}</strong>` : ''}
      </div>
      <button type="button" class="gw-dismiss" data-gw-close aria-label="关闭">×</button>
    </header>
    <div class="war-six-grid is-readonly">
      ${Array.from({ length: 6 }, (_, i) => guildWarFormationSlot(member.squad?.[i] || "", i, false, own)).join("")}
    </div>
    <button class="gw-action gw-finish" data-gw-close>关闭</button>
  `;
  if (!dialog.open) dialog.showModal();
}
function guildWarReferenceKey(event){
  const slot=event.target.closest('[data-gw-edit]');
  if(slot && event.target===slot && ['Enter',' '].includes(event.key)){event.preventDefault();return guildWarClick({target:slot});}
  guildWarTabKey(event);
}
function guildWarPeriodMarkup(v,tab){
  const selected=v.edition?.id||'',history=v.history||[];
  const editions=selected&&!history.some(e=>e.id===selected)?[v.edition,...history]:history;
  return `<div class="regatta-period" data-panel="${tab}" ${['entry','islands','rewards'].includes(tab)?'hidden':''}>
    <select aria-label="活动届次" data-gw-edition><option value="">本赛季</option>${editions.map(e=>`<option value="${esc(e.id)}" ${selected===e.id?'selected':''}>${esc(e.id)}</option>`).join('')}</select>
    ${guildWarPager('history',v.pages?.history)}</div>`;
}
