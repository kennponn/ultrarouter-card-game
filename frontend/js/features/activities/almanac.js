let almanacView = null, almanacTimer;
const pierWishes = ['c04','c07','c16','c28'];
const pierRoles = ['单体输出','防御','辅助','治疗'];
const pierTasks = {
  sail:['出航作战','weapon','主线或资源航线获胜 1 场，扫荡也计入'], books:['伙伴研修','training_manual','为伙伴使用经验书'],
  gear:['装备强化','ore','提升任一件装备的等级'], return:['远征归港','dial','领取一层星穹远征的通关奖励'],
  arena:['竞技切磋','arena_coin','完成一次排名竞技挑战，胜负均可'], practice:['编队练习','season_paper_avatar','完成心愿试用或编队题，胜负均可'],
  story:['主线获胜','weapon','主线作战或扫荡'], resources:['资源航线获胜','ore','资源航线作战或扫荡']
};
const pierGoals={story:5, resources:3, practice:3, return:1, arena:2, books:3};
const pierPuzzles=[
 ['护送早餐船','六选四，第四位随船人须存活并取胜。','首位承受集火，让防御伙伴顶在前排。',['c07','c04','c28','c06','c08','c16']],
 ['沉钟前后','六选四，六回合内释放两次怒气技并取胜。','首位开局满怒，试试织星先手增攻。',['c16','c07','c04','c28','c08','c06']],
 ['雾林换班','分两队各三人。首战持续掉血，次战限六回合。','海璃负责第一场，龙音带队速胜第二场。',['c07','c28','c06','c08','c04','c16']],
 ['两岸灯火','两队各三人，两岸都要取胜。桥加护盾，灯加怒气。','左岸禁魔，右岸集中攻击首位。试试左桥右灯。',['c07','c28','c06','c08','c04','c16']]
];
function clearAlmanac(){
  clearTimeout(almanacTimer);
  almanacView=null;
  document.getElementById('page-almanac')?.replaceChildren();
  document.querySelector('#festival-body .pier-entry')?.remove();
  if(document.querySelector('#modal-box :is(.pier-dialog,.choice-chest-dialog,.choice-chest-result)')) closeModal(true);
}
function almanacReady(a=SAVE?.almanac){return !!a?.claimed?.some((n,i)=>a.xp>=(n+1)*100-(i===2?50:0));}
function almanacEntry(){
  return SAVE?.almanac ? `<button type="button" class="pier-entry ${almanacReady()?'claimable':''}" onclick="nav('page-almanac')"><img src="assets/ui/items/season_paper_avatar.webp" alt="">航季手册</button>` : '';
}
function renderAlmanacBadge(){
  const badge=document.querySelector('[data-almanac-badge]');
  if(!badge)return;
  const ready=Store.ready()&&almanacReady();
  badge.hidden=!ready;
}
function pierGirl(id){return GIRLS_BY_ID.get(id);}
function pierIcon(id){
  const {sprite,quality}=itemInfo(id);
  const art = id.endsWith('_xp_2')?'ice':id.includes('_choice_chest_')?({purple:'violet',red:'scarlet'})[quality]||'prism':'';
  const path=art?'assets/ui/almanac/'+art+'.webp':'assets/ui/items/'+(ITEM_ICON_DATA.sprites[id]?id:sprite)+'.webp';
  return `<img class="pier-icon" src="${esc(path)}" alt="">`;
}
function pierButton(action,label,cls='',disabled=false){return `<button type="button" class="${cls}" data-pier="${esc(action)}" ${disabled?'disabled':''}>${label}</button>`;}
function pierDaily(a){return Math.floor(a.duty/25)*20+Object.keys(a.free).length*30;}
function pierDays(a){return Math.max(0,Math.ceil((a.end-Store.serverNow())/86400000));}
function pierNext(a){return Math.min(60,Math.floor(a.xp/100)+1);}
function pierFeatured(loot){
  const ids=Object.keys(loot);
  return ids.find(id=>id==='season_harbor_ssr')||ids.find(id=>id.includes('choice'))||
    ids.find(id=>id==='permits'||id.endsWith('_ticket')||id.startsWith('season_'))||ids[0];
}
function pierTarget(a){return almanacReady(a)?Math.max(1,Math.floor(a.xp/100)):pierNext(a);}
function pierState(){
  const a=SAVE.almanac;
  if(!almanacView||almanacView.epoch!==Store.sessionEpoch || almanacView.month!==a.month){
    if(almanacView&&document.querySelector('#modal-box :is(.pier-dialog,.choice-chest-dialog)'))closeModal(true);
    almanacView={epoch:Store.sessionEpoch,month:a.month,tab:'reward',center:pierNext(a),selected:a.wish,week:a.focus||a.pages.length,puzzle:a.pages.length,teams:{},bridge:'left'};
  }
  return almanacView;
}
function pierHeader(a,v){
  return `<header>${pierButton('back','↶','pier-back')}<h1>航季手册 · 同舟归港</h1>
    <nav>${[['reward','奖励'],['daily','活跃'],['puzzle','编队题']].map(([k,n])=>pierButton(k,n,(v.tab===k||v.tab==='weekly'&&k==='daily'?'lit ':'')+(k==='reward'&&almanacReady()?'claimable':''))).join('')}</nav>
    <span>剩余 ${pierDays(a)} 天</span>${pierButton('help','?','pier-help')}</header>`;
}
function pierProgress(a){return `<div class="pier-bar"><i style="width:${a.xp===6000?100:a.xp%100}%"></i></div>`;}
function pierCell(a,lane,level,loot){
  const items=Object.keys(loot),id=pierFeatured(loot);
  const done=a.claimed[lane]>=level, ready=a.xp>=100*level-(lane===2?50:0);
  const status=done?'已领取':ready?'可领取':lane===2?`${level-1} 级余 50 经验`:`${level} 级解锁`;
  const label=items.map(k=>itemInfo(k).name+' ×'+loot[k]).join('、');
  return `<button type="button" data-pier="loot:${level}:${lane}" class="${lane===2?'pier-seal':'pier-cell'} ${done?'done':ready?'ready':''}" aria-label="${esc(label+' · '+status)}" title="${esc(label+' · '+status)}">
    ${lane===2?'✉':pierIcon(id)+`<b>${loot[id]}</b>${items.length>1?`<small>+${items.length-1}</small>`:''}`}
    ${done?'<i>✓</i>':''}</button>`;
}
function pierRewards(a,v){
  const rows=Store.profile.almanac, dual=a.claimed.length>1, first=Math.min(56,Math.max(1,v.center-2)),level=Math.floor(a.xp/100);
  const focus=rows[v.center-1],featured=focus.slice(0,2).map(pierFeatured);
  const heading=[...new Set(featured)].map(id=>itemInfo(id).name.replace('自选宝箱','')).join(' ＋ ');
  const copies=focus.slice(0,2).reduce((n,r)=>n+(r[featured[0]]||0),0);
  const chosen=pierGirl(a.wish), next=pierNext(a), n=pierFeatured(rows[next-1][0]);
  const offset=dual&&a.xp%100<50?50:100;
  const cells=Array.from({length:5},(_,i)=>{
    const l=first+i,[base,more,seal]=rows[l-1];
    return `<div class="pier-col ${l===v.center?'chosen':''}">${pierButton('center:'+l,String(l),'pier-level')}${pierCell(a,0,l,base)}${dual?pierCell(a,1,l,more)+pierCell(a,2,l,seal):''}</div>`;
  }).join('');
  const goal=v.track?`${v.track.level}级 · ${esc(v.track.name)}`:a.xp===6000?'六十级已抵达':`下一级 · ${esc(itemInfo(n).name)}`;
  return `<div class="pier-hero"><img src="${esc(chosen.battleImg||chosen.img)}" alt="${esc(chosen.name)}"></div>
   <aside>${pierButton('wish',`<small>60 级心愿　›</small><strong>SSR ${esc(chosen.name)}</strong>`,'pier-portrait')}<div>${pierButton('trial','▶ 试用','lit')}${pierButton('wish',SAVE.mats.season_harbor_ssr?'选一位伙伴':'更换心愿')}</div></aside>
   <div class="pier-board ${dual?'paired':'solo'}">
    <div class="pier-top"><strong>Lv.${level}</strong><div><span>${level===60?'已满级':a.xp%100+' / 100'}</span>${pierProgress(a)}</div>
    ${pierButton('next',level===60?'万灯归港':`再得 <b>${offset-a.xp%100}</b> 经验`,'pier-next')}</div>
    <div class="pier-lightline">${Array.from({length:12},(_,i)=>pierButton('center:'+((i+1)*5),`<span>${(i+1)*5}</span>`,level>=(i+1)*5?'on':'')).join('')}</div>
    <div class="pier-rail">${pierButton('prev','‹','pier-prev',v.center===1)}${dual?'<div class="pier-lanes"><b>普通</b><b>♛<br>进阶</b></div>':''}${cells}${pierButton('forward','›','pier-forward',v.center===60)}</div>
    <div class="pier-caption">${pierButton('loot:'+v.center,`✦　${esc(heading)}${featured[0]===featured[1]||featured.length===1?' ×'+copies:''}　✦`)}<small>${featured.length>1&&featured[0]!==featured[1]&&featured[0].includes('choice')?'各自选一件 · ':''}${pierButton('goal',goal)} </small></div>
   </div>
   <footer><div>今日活跃 <b>${pierDaily(a)}</b> / 180</div>${pierButton('daily','去完成','lit')}${pierButton('styles','装扮','pier-style')}${pierButton('all','奖励总览','pier-style')}
    ${almanacReady()?pierButton('claim','✧ 一键领取','lit pier-claim'):pierButton(level===60?'wish':'daily',level===60?'归港心愿':'去完成','lit pier-claim')}</footer>`;
}
function pierActive(a,v){
  const weekly=v.tab==='weekly',xp=pierDaily(a),free=Object.keys(a.free).length,lv=pierNext(a);
  const page=a.pages[v.week-1],loot=Store.profile.almanac[lv-1][0],id=pierFeatured(loot);
  const choices=weekly?Object.keys(pierGoals):Object.keys(pierTasks).slice(0,6);
  const list=choices.map(k=>{
    const [label,icon,hint]=pierTasks[k],n=page.tasks[k]||0,done=weekly?n===pierGoals[k]:a.free[k];
    const status=done?'<i>✓</i>':weekly?`<span>${n}/${pierGoals[k]} ›</span>`:free===4?'<span>已满</span>':'<span>+30 ›</span>';
    return `<button type="button" data-pier="task:${k}" title="${hint}">${pierIcon(icon)}${label}${status}</button>`;
  }).join('');
  return `<div class="pier-meter"><div class="pier-compass" style="--sweep:${xp*2}deg"><div>今日活跃<span><b>${xp}</b> / 180</span></div></div>
   <div class="pier-stat">Lv.${Math.floor(a.xp/100)} <span>${a.xp===6000?'已满级':a.xp%100+' / 100'}</span>${pierProgress(a)}</div>
   <p>${a.xp===6000?'万灯归港':`再得 <b>${100-a.xp%100}</b> 经验`}</p>${pierButton('loot:'+lv,pierIcon(id)+`<span>${lv}级 · ${esc(itemInfo(id).name.replace('宝箱','箱'))}</span>`,'pier-target')}</div>
   <div class="pier-paper"><nav>${pierButton('daily','今日',weekly?'':'lit')}${pierButton('weekly','本周',weekly?'lit':'')}</nav>
   ${weekly?`<section><h2>✧　周页补做　<small>第 ${v.week} 页还可得 ${(4-page.done)*200} 经验</small></h2><div class="pier-weeks">${pierWeeks(a,v.week,'week')}${pierButton('focus',a.focus===v.week?'恢复自动':'优先本页')}</div></section>`:
   `<section><h2>✧ 航务进度 <b>${a.duty} / 75</b></h2><div class="pier-duties"><div>${[25,50,75].map(n=>`<span class="${n<=a.duty?'on':''}"><b>✧</b>${n}</span>`).join('')}</div>${pierButton('task:duty','去完成 ›','lit')}</div></section>`}
   <section><h2>✧ ${weekly?'本周任务':'自由活动'} <b>${weekly?page.done:free} / 4</b></h2><div class="pier-activities">${list}</div>
    <p>${a.xp===6000?'本月已满级':(weekly?page.done:free)===4?'已完成四项':`任选一项，再得 <b>${weekly?200:30}</b> 经验`} ${weekly?' · '+(a.focus?'优先第 '+a.focus+' 页':'自动补做最早一页'):''}</p></section></div>`;
}
function pierWeeks(a,selected,key){return [1,2,3,4].map(i=>pierButton(key+':'+i,i>a.pages.length?(i*7-6)+'日开':'第'+i+'周',selected===i?'lit':'',i>a.pages.length)).join('');}
function pierWish(a,v){
  const id=v.selected,g=pierGirl(id),held=SAVE.mats.season_harbor_ssr||0;
  const outcome=SAVE.girls[id]?.star?`已拥有，获得${g.name}碎片 ×80`:'首次获得整卡';
  return `<div class="pier-wish"><div>${pierButton('reward','←　同舟归港')}</div><h1>✦　选一位伙伴归港　✦</h1><h2>✦　SSR 四选一　✦</h2>
  <div class="pier-gallery">${pierWishes.map((key,i)=>{
   const girl=pierGirl(key);
   return pierButton('select:'+key,`<img src="${esc(girl.img)}" alt=""><em>SSR</em><span>${esc(girl.name)} <small>· ${pierRoles[i]}</small></span><b>${SAVE.girls[key]?.star?'已拥有':'未拥有'}</b>`,key===id?'chosen':'');
  }).join('')}</div>
  <section><div>${esc(g.name)} · ${pierRoles[pierWishes.indexOf(id)]}<small>${esc(outcome)}</small></div>${pierButton('trial','试用')}
   ${pierButton('wishset',id===a.wish?'已设心愿':'设为心愿','',id===a.wish)}
   ${held?pierButton('choose','确认选择 ×1','lit'):pierButton('reward',a.xp===6000?'返回奖励':'60 级归港','lit')}</section>
  <p>${held?'心愿箱 ×'+held:'已为'+esc(g.name)+'备好星轨秘典 ×'+(SAVE.mats.astral_treatise||0)}</p></div>`;
}
function pierPuzzle(a,v){
  const q=v.puzzle,p=a.pages[q-1], [name,rule,hint,recommend]=pierPuzzles[q-1];
  const team=v.teams[q]||=['c08','c07','c28','c06','c16','c04'];
  return `<div class="pier-puzzle"><nav>${pierWeeks(a,q,'puzzlepage')}</nav><h2>${name}　<small>${p.solved?'已通关':'首通 +200 经验'}</small></h2><p>${rule}　点两张卡交换位置</p>
    <div class="pier-lineup">${team.map((id,i)=>pierButton('swap:'+i,`<img src="${esc(pierGirl(id).img)}" alt=""><b>${q<=2?(i>3?'替补':i===3&&q===1?'随船':i+1+'号'):i<3?'一队':'二队'} · ${esc(pierGirl(id).name)}</b>`,(v.swap===i?'chosen ':'')+(i>3&&q<=2?'reserve':''),i===3&&q===1)).join('')}</div>
    <p>${p.attempts?hint:'使用固定试用阵容，不消耗体力或材料。'}</p><div>${p.attempts>=2?pierButton('suggest','推荐站位'):''}${q===4?pierButton('bridge',v.bridge==='left'?'左桥 · 右灯 ⇄':'左灯 · 右桥 ⇄'):''}${pierButton('fight',p.solved?'再练一次':'开始挑战','lit')}</div></div>`;
}
function pierReport(a,v){
  const {practice,drops}=v.result;
  const detail=practice.map((report,i)=>{
    const cards=report.stats?.cards;
    const stats=(cards?.[0]||[]).map(u=>
      `<li>${esc(u.name)}<span>伤害 ${Number(u.damage)||0}</span><span>扛伤 ${Number(u.taken)||0}</span><span>治疗 ${Number(u.healing)||0}</span></li>`
    ).join('');
    const button=report.events?.length?pierButton('replay:'+i,'战斗回放'):cards?.length===2?pierButton('stats:'+i,'查看双方统计'):'暂无统计';
    return `<section><h3>第 ${i+1} 战 · ${report.win?'胜利':'未胜'} · ${report.rounds} 回合　${button}</h3><ul>${stats}</ul></section>`;
  }).join('');
  return `<div class="pier-record"><h2>${v.drill?pierPuzzles[v.drill-1][0]:esc(pierGirl(v.selected).name)+' · 心愿试用'}</h2><div>${detail}</div><p>${esc((drops||[]).join('　'))}</p>
   ${v.drill&&!a.pages[v.drill-1].solved?`<p>${pierPuzzles[v.drill-1][2]}</p>`:''}
   ${pierButton(v.drill?'puzzle':'wish',v.drill?'调整编队':'换人试用')}${v.drill?'':pierButton('wishset','我想接她回港','lit')}${pierButton('reward','返回奖励','lit')}</div>`;
}
function renderAlmanac(){
  const el=document.getElementById('page-almanac'),a=SAVE?.almanac,rows=Store.profile?.almanac;
  if(!el)return;
  clearTimeout(almanacTimer);
  if(!a||rows?.length!==60||rows[0]?.length!==a.claimed.length){
    el.innerHTML=`<div class="pier-record">航季数据待同步　${pierButton('refresh','同步','lit')}${pierButton('back','返回')}</div>`;return;
  }
  const v=pierState();
  if(v.xp!==undefined&&a.xp!==v.xp)v.center=pierTarget(a);
  v.xp=a.xp;
  const body=({daily:pierActive,weekly:pierActive,puzzle:pierPuzzle,wish:pierWish,report:pierReport,reward:pierRewards})[v.tab](a,v);
  el.innerHTML=`<main class="pier-shell ${v.tab}">${v.tab==='wish'?'':pierHeader(a,v)}${body}</main>`;
  const next=Date.parse(a.day+'T00:00:00+08:00')+86400000;
  almanacTimer=setTimeout(async()=>{
    if(document.body.dataset.page!=='page-almanac'||v!==almanacView)return;
    await Store.refresh();if(v===almanacView)renderAlmanac();
  },Math.max(2000,next-Store.serverNow()+500));
}
function pierShow(title,html){showModal(`<h3>${esc(title)}</h3><div class="pier-dialog">${html}</div>`);}
function pierHelp(a){
  const potential=(pierDays(a)*180-pierDaily(a))+4000-a.pages.reduce((n,p)=>n+p.done*200+Number(p.solved)*200,0);
  const top=Math.min(60,Math.floor((a.xp+potential)/100));
  pierShow('同舟归港 · 航季规则',`<p>北京时间每月 1 日零点重新启航。上月已达未领的奖励会通过邮件补发，已入包的自选箱跨月保留。</p>
    <p>每 100 经验升一级，60 级封顶。${a.claimed.length>1?'每级中途还有一封补给，和整级奖励一起领取。':''}一键领取不会开箱。</p>
    <p>每日航务达 25、50、75 分各得 20 经验，自由活动任选四项各得 30 经验。每月 1、8、15、22 日开放周页和编队题，旧页可补做。每页任选 4 项，每项和每题首通各得 200 经验。</p>
    <p>当前 ${a.xp} / 6000 经验，按剩余任务最多可达 ${top} 级。每周出勤三天、日活 130 并做满四周任务，四周合计 5560 经验。把其中 9 天提高到 180 即可满级。</p>
    ${Object.entries(pierTasks).slice(0,6).map(([,t])=>`<p>${t[0]} · ${t[2]}</p>`).join('')}`);
}
function pierLoot(level,index){
  const a=SAVE.almanac,row=Store.profile.almanac[level-1],both=index==null,parts=both?row.slice(0,2):[row[index]];
  const boxes=[...new Set(parts.flatMap(r=>Object.keys(r)).filter(id=>choiceChestSpec(id)))];
  const rewards=parts.map((r,i)=>`<div>${both&&parts.length>1?(i?'进阶':'普通'):''}${itemRewards(r)}</div>`).join('');
  const limit=parts.reduce((n,r)=>n+(r.limited_ticket||0),0);
  pierShow(index===2?`${level-1} 级余 50 经验`:`第 ${level} 级 · ${a.xp>=level*100?'已达成':'达到 '+level+' 级解锁'}`,rewards+
   boxes.map(key=>pierButton(key==='season_harbor_ssr'?'wish':'box:'+key+':'+level,esc(itemInfo(key).name)+' · 查看名单','gbtn gbtn-gold')).join('')+
   (limit?'<p data-pier-world>正在核对本期积分…</p>':'')+pierButton('track:'+level,'盯住它','gbtn'));
  if(limit)pierWorldPreview(limit);
}
async function pierWorldPreview(limit){
  const el=document.querySelector('[data-pier-world]');
  try{
    const view=await Store.api(SITE.ep.world,'GET');if(!el?.isConnected)return;
    if(!view.open||Store.serverNow()>=view.closes_at){el.textContent='限定券先入背包，强者世界下次开放 '+new Date(view.next_open).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});return;}
    let points=view.me.points+limit,shards=0,bonus=0;
    view.chests.forEach((c,i)=>{if(points>=c.points&&!((view.me.chest_mask||0)&(1<<i))){points+=c.tickets||0;bonus+=c.tickets||0;shards+=c.shards||0;}});
    el.textContent=`按当前积分，使用 ${limit} 张券及返券 ${bonus} 张，预计可领积分箱碎片 ×${shards}。`;
  }catch{if(el)el.textContent='限定券用于强者世界，积分以活动页为准。';}
}
function pierTrack(level,id,choice,slot){
  const v=pierState(),spec=id&&choiceChestSpec(id);
  const name=choice?choiceChestOption(spec,choice,slot).name+(spec.kind==='chips'?' · '+slot+'号位':''):itemInfo(id||pierFeatured(Store.profile.almanac[level-1][0])).name;
  v.track={level,name,id,choice,slot};v.center=level;v.tab='reward';closeModal();renderAlmanac();
}
async function pierMutate(v,action,fields={}){
  if(v.busy)return;
  v.busy=true;
  try{
    const data=await Store.mutate('almanac_'+action,{item_id:v.month,...fields});
    if(!data||!Store.ready()||v!==almanacView||SAVE.almanac?.month!==v.month)return;
    if(action==='claim')v.center=pierNext(SAVE.almanac);
    if(document.body.dataset.page!=='page-almanac')return;
    if(action==='trial'){v.result=data;v.drill=fields.count;v.tab='report';}
    if(action==='wish'){v.tab='reward';toast('已设为归港心愿');}
    if(action==='style'){closeModal();pierStyles();}
    if(action==='claim'){
      const rewards=Object.fromEntries((data.artifact_loot||[]).map(r=>[r.item_id,r.quantity]));
      pierShow('航季奖励已入包',itemRewards(rewards)+Object.keys(rewards).filter(id=>choiceChestSpec(id)).map(id=>pierButton(id==='season_harbor_ssr'?'wish':'box:'+id,'打开'+esc(itemInfo(id).name),'gbtn gbtn-gold')).join(''));
    }
    renderAlmanac();
  }finally{v.busy=false;}
}
function pierStyles(){
 const keys=Object.keys(SAVE.mats).filter(id=>id.startsWith('season_')&&SAVE.mats[id]&&!choiceChestSpec(id));
 pierShow('船长装扮',keys.map(id=>pierButton('style:'+id,pierIcon(id)+esc(itemInfo(id).name)+(SAVE.almanac.styles?.[id]?' · 卸下':' · 装备'),'gbtn')).join('')||'<p>20 级解锁纸船头像，37 级解锁港灯名片，60 级解锁长栈夜景。</p>');
}
function pierOverview(a){
 const rows=Store.profile.almanac;
 pierShow('全月奖励',rows.map((r,i)=>pierButton('center:'+(i+1),`<b>${i+1}级</b> ${r.map((loot,k)=>(k===2?'✉ ':'')+Object.entries(loot).map(([id,n])=>esc(itemInfo(id).name)+' ×'+n).join('、')).join(' / ')}`,'pier-overview')).join(''));
}
function openPierWish(){closeModal();const v=pierState();v.selected=SAVE.almanac.wish;v.tab='wish';nav('page-almanac');}
function pierConfirm(v){
 const id=v.selected,owned=!!SAVE.girls[id]?.star,name=pierGirl(id).name;
 pierShow('确认接回'+name,`<p>消耗 1 个归港心愿箱，${owned?'获得'+esc(name)+'碎片 ×80':'首次获得整卡'}。</p>${pierButton('accept:'+id+':'+Number(owned),'确认选择','gbtn gbtn-gold')}${pierButton('cancel','重新选择','gbtn')}`);
}
async function pierAccept(v,id,owned){
 if(v.busy||id!==v.selected||!pierWishes.includes(id))return;
 if(owned!==!!SAVE.girls[id]?.star)return pierConfirm(v);
 v.busy=true;
 try{
  const result=await Store.mutate('choice_chest_open',{item_id:'season_harbor_ssr',choice:id,enabled:owned});
  if(v!==almanacView||!Store.ready())return;
  if(!result){
   if(Store.pendingAction)return;
   closeModal();await Store.refresh({ force: true });
   if(v===almanacView&&Store.ready()){
    renderAlmanac();
    if(id===v.selected&&SAVE.mats.season_harbor_ssr&&owned!==!!SAVE.girls[id]?.star)pierConfirm(v);
   }
   return;
  }
  renderAlmanac();pierShow('欢迎归港',`<p>${esc(result.drops.join(' · '))}</p>${pierButton('cancel','收下','gbtn gbtn-gold')}`);
 }finally{v.busy=false;}
}
document.addEventListener('click',event=>{
 const b=event.target.closest('[data-pier]');if(!b||b.disabled||!Store.ready())return;
 const [cmd,key,extra]=b.dataset.pier.split(':'),a=SAVE.almanac,n=Number(key);
 if(cmd==='back')return navigateBackFromSubpage();
 if(cmd==='refresh')return Store.refresh().then(renderAlmanac);
 if(!a)return;
 const v=pierState();if(v.busy)return;
 if(cmd==='cancel')return closeModal();
 if(cmd==='help')return pierHelp(a);
 if(cmd==='all')return pierOverview(a);
 if(cmd==='loot')return pierLoot(n,extra==null?null:Number(extra));
 if(cmd==='styles')return pierStyles();
 if(cmd==='style')return pierMutate(v,'style',{choice:key});
 if(cmd==='track')return pierTrack(n);
 if(cmd==='box'){const track=v.track?.id===key?v.track:null;return openChoiceChest(key,{level:Number(extra)||track?.level,choice:track?.choice,slot:track?.slot});}
 if(cmd==='choose')return pierConfirm(v);
 if(cmd==='accept')return pierAccept(v,key,extra==='1');
 if(cmd==='claim')return pierMutate(v,'claim');
 if(cmd==='focus')return pierMutate(v,'focus',{count:a.focus===v.week?0:v.week});
 if(cmd==='wishset')return pierMutate(v,'wish',{choice:v.selected});
 if(cmd==='trial'||cmd==='task'&&key==='practice'){
  if(v.tab!=='wish')v.selected=a.wish;
  return pierMutate(v,'trial',{count:0,choice:v.selected});
 }
 if(cmd==='fight')return pierMutate(v,'trial',{count:v.puzzle,squad:v.teams[v.puzzle].slice(0,v.puzzle<=2?4:6),...(v.puzzle===4?{choice:v.bridge}:{})});
 if(cmd==='replay'){
  const report=v.result?.practice?.[n];
  if(report?.events?.length)return showActivityBattle({mode:'almanac',name:'同舟归港 · 第 '+(n+1)+' 战',report},'almanac-'+n);
  return;
 }
 if(cmd==='stats'){
  const report=v.result?.practice?.[n];
  if(report)return showBattleStats({name:'同舟归港 · 第 '+(n+1)+' 战',result_label:report.win?'胜利':'未胜',report});
  return;
 }
 if(cmd==='task'){
  if((key==='books'||key==='gear')&&typeof openWorkshop==='function'){
   const id=SAVE.squad.find(id=>SAVE.girls[id]?.star)||Object.keys(SAVE.girls).find(id=>SAVE.girls[id].star);
   if(id&&workshopRules())return openWorkshop(id,key==='gear'?'weapon':'upgrade');
  }
  if(key==='resources'&&typeof openVoyage==='function')return openVoyage('resources');
  return nav(({duty:'page-captain',arena:'page-arena',return:'page-modes',gear:'page-cultivation',books:'page-cultivation'})[key]||'page-stage');
 }
 if(cmd==='center'||cmd==='wish')closeModal();
 switch(cmd){
 case 'reward':case 'daily':case 'weekly':case 'puzzle':case 'wish':v.tab=cmd;break;
 case 'select':v.selected=key;break;
 case 'week':v.week=n;break;
 case 'puzzlepage':v.puzzle=n;v.swap=null;break;
 case 'swap':{
   const t=v.teams[v.puzzle];if(v.swap==null)v.swap=n;else{[t[n],t[v.swap]]=[t[v.swap],t[n]];v.swap=null;}break;
 }
 case 'bridge':v.bridge=v.bridge==='left'?'right':'left';break;
 case 'suggest':v.teams[v.puzzle]=[...pierPuzzles[v.puzzle-1][3]];v.swap=null;v.bridge='left';break;
 case 'prev':case 'forward':v.center=Math.min(60,Math.max(1,v.center+(cmd==='prev'?-5:5)));break;
 case 'center':v.center=n;v.tab='reward';break;
 case 'goal':v.center=v.track?.level||pierNext(a);break;
 case 'next':v.center=pierNext(a);break;
 }
 renderAlmanac();
});
