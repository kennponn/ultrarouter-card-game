(function(){
  // Reference presentation only; account state and mutations remain server-owned.
  const adventurePageUI = {view: "map", epoch: null};
  const uiIcon = sunlitIcon;

  const today = () => SAVE.daily?.adventure || {round:0,cleared:0,turn:0};
  const rules = () => Store.profile?.adventure_rules;
  const balance = () => SAVE.mats?.adventure_coin || 0;
  let partnerMapSrc = null, partnerMap = null;
  const partner = id => {
    if (!id) return undefined;
    if (typeof GIRLS_BY_ID !== "undefined") return GIRLS_BY_ID.get(id);
    if (typeof GIRLS !== "undefined" && Array.isArray(GIRLS)) {
      if (partnerMapSrc !== GIRLS) {
        partnerMapSrc = GIRLS;
        partnerMap = new Map(GIRLS.map(girl => [girl.id, girl]));
      }
      return partnerMap.get(id);
    }
    return undefined;
  };
  const active = () => Store.ready() && document.body.dataset.page === "page-adventure";
  const actionQuote = day => `${SAVE.daily.date}/${day.round}/${day.turn}`;
  const opponent = (day, i) => day.opponents?.[day.route?.[i]];
  const sailing = day => day.round > 0 && day.cleared < 15;
  function teamProblem(day) {
    const ids = modeSquadIds("adventure");
    if (!ids.length) return '请先选择至少一名出战伙伴';
    if (ids.length > 6 || new Set(ids).size !== ids.length || ids.some(id => !SAVE.girls[id]?.star))
      return '编队中有重复或已离队的伙伴，请调整队伍或一键补位';
    if (ids.some(id => !day.crew?.[id] || day.crew[id].hp > 0)) return '';
    if (Object.keys(SAVE.girls).some(id => SAVE.girls[id]?.star && day.crew?.[id]?.hp !== 0))
      return '当前队伍已全部退场，请换上存活的替补伙伴';
    if (day.round === 1) return '伙伴已全部退场，可返回海图重新启程，恢复全队生命';
    return day.first_clear ? '伙伴已全部退场，可返回海图一键扫荡' : '本轮已无存活伙伴，可补充新伙伴或明日再出航';
  }
  const canFight = day => !teamProblem(day);
  const offerById = id => rules().offers.find(item => item.id === id);
  const buyLimit = offer => Math.min(offer.limit - (today().bought?.[offer.id] || 0), Math.floor(balance() / offer.price));
  let busyEpoch = null;

  // Bind the confirmation to what the player actually saw. A refreshed save
  // must never silently retarget an old button to the next island or day.
  const confirmations = new WeakMap();
  function bindActions(panel) {
    panel.onclick = onClick;
    const day = today();
    const snapshot = {epoch:Store.sessionEpoch, date:SAVE.daily.date, quote:actionQuote(day), island:day.cleared};
    for (const button of panel.querySelectorAll('[data-adv]')) {
      const offer = button.dataset.offer && offerById(button.dataset.offer);
      confirmations.set(button, offer ? {...snapshot, price:offer.price, amount:offer.amount, resource:offer.resource} : snapshot);
    }
  }

  function actButton(label, action, fields = "") {
    return `<button type="button" class="adv-button" data-adv="${action}" ${fields}>${esc(label)}</button>`;
  }
  function richButton(label, action, icon, fields = '', className = '') {
    return `<button type="button" class="adv-button ${className}" data-adv="${action}" ${fields}>${icon?uiIcon(icon):''}<span>${esc(label)}</span></button>`;
  }
  function roster(ids, reserve, health) {
    return `<ul class="isle-guards" aria-label="守岛阵容">${ids.map(id => {
      const girl = partner(id), hp = health?.[id], owned = reserve[id];
      if (!girl || !owned) return "";
      const pct = hp ? Math.ceil(100 * hp.hp / Math.max(1,hp.max_hp)) : 100;
      return `<li class="${pct ? "" : "adv-fallen"}"><img src="${esc(girl.img)}" alt=""><div><b>${esc(girl.name)}</b><small>Lv.${owned.level}${health ? ' · '+(pct ? pct+'%' : '退场') : ''}</small>${health?`<progress max="100" value="${pct}" aria-label="${esc(girl.name)}剩余生命"></progress>`:''}</div></li>`;
    }).join("")}</ul>`;
  }
  function island(i, day, name) {
    const done=day.cleared>i, next=day.cleared===i, tier=rules().shards[i+1];
    const row=Math.floor(i/3),column=row%2 ? 3-i%3 : 1+i%3;
    return `<button type="button" class="adv-island ${next?'adv-next':done?'adv-done':'adv-future'}" data-adv="island" data-index="${i}" style="grid-area:${row+1}/${column}" ${next?'aria-current="step"':''} aria-label="第 ${i+1} 岛 ${esc(name)}，${done?'已通过':next?day.round?'当前可挑战':'起航点':'通过前岛后解锁'}${tier?`，${tier.rarity}碎片奖励`:''}">
      <span class="adv-marker" data-island-art="${i}" style="background-position:${(i%5)*25}% ${Math.floor(i/5)*50}%">${done?uiIcon('check'):next?'':'<img src="assets/ui/module-replica/port/lock.webp" alt="">'}</span>
      <strong><b>${i+1}</b>${esc(name)}${tier?uiIcon('chest'):''}</strong></button>`;
  }
  function expeditionParty(day) {
    const ids=modeSquadIds('adventure');
    return `<aside class="isle-party sea-paper"><h2>当前进度 <span><b>${day.cleared}</b> / 15</span></h2><h3>✧　出战队伍　✧</h3>
      <div class="isle-members">${Array.from({length:6},(_,i)=>{
        const id=ids[i],g=partner(id),own=SAVE.girls[id],health=day.crew?.[id];
        const hp=health?Math.ceil(100*health.hp/Math.max(1,health.max_hp)):100;
        return `<button class="${hp?'':'adv-fallen'}" data-adv="view-crew" aria-label="${g?esc(g.name)+' 剩余生命 '+hp+'%':'空位'}">${g&&own?`<img src="${esc(g.img)}" alt="">${typeof ELEM!=='undefined'?`<i style="background:${ELEM[g.elem]?.color}">${esc(ELEM[g.elem]?.name||'✦')}</i>`:''}<small>${hp?'Lv.'+own.level:'已退场'}</small><progress max="100" value="${hp}"></progress>`:'＋'}</button>`;
      }).join('')}</div>
      <button class="sea-btn blue" data-adv="view-crew">⚙　调整队伍</button><div class="adv-map-actions">${departureContent()}</div></aside>`;
  }

  let mapObserver = null;
  function showMap() {
    const root=document.getElementById("adventure-body");
    if (!root || !active()) return;
    if (typeof hideItemTooltip === "function") hideItemTooltip();
    const day=today(), spec=rules();
    if (!spec?.islands?.length) {root.innerHTML='<p class="adv-empty">冒险航线暂无配置。</p><button class="sea-btn" onclick="navigateBackFromSubpage()">返回</button>';return;}
    if (adventurePageUI.epoch !== Store.sessionEpoch) {adventurePageUI.epoch=Store.sessionEpoch;adventurePageUI.view='map';}
    if(adventurePageUI.view==='map')delete root.dataset.returnIsland;
    root.dataset.view=adventurePageUI.view;
    mapObserver?.disconnect();
    if (root.dataset.view==='crew') {
      root.onclick=onClick;
      root.innerHTML = '<div class="stage-launch is-preparing">' + stagePreparationHTML('adventure','冒险之路','data-adv="view-map"') +
        `<button class="sea-btn" data-stage-confirm data-adv="view-map">${root.dataset.returnIsland===undefined?'返回海图':'返回岛屿'}</button></div>`;
      window.UI?.enhanceContainer?.(root);
      return;
    }
    root.innerHTML=`<header class="isle-head"><button class="sea-btn ivory" onclick="nav('page-home')">返回港湾</button><h1>冒险之路</h1><button data-adv="guide" aria-label="航行指南">?</button>
      <button class="adv-purse" data-adv="shop"><img src="assets/ui/items/adventure_coin.webp" alt="冒险币">${balance().toLocaleString('zh-CN')}　|　冒险商店</button></header>
      <div class="isle-scroll" role="region" aria-label="十五岛蛇形航线" tabindex="0"><div class="isle-chart"><svg class="isle-route" aria-hidden="true"><path class="adv-route-base"/><path class="adv-route-done"/></svg>${spec.islands.map((name,i)=>island(i,day,name)).join('')}</div></div>
      <div class="isle-navigate"><button data-adv="prev" aria-label="前一段航线">▲</button><button data-adv="locate">回到当前岛</button><button data-adv="next" aria-label="后一段航线">▼</button></div>${expeditionParty(day)}`;
    bindActions(root);
    window.UI?.enhanceContainer?.(root);
    if(typeof ResizeObserver!=='undefined') {
      mapObserver=new ResizeObserver(()=>drawRoute(root));
      mapObserver.observe(root.querySelector('.isle-chart'));
    }
    requestAnimationFrame(()=>{drawRoute(root);if(day.cleared>=6)placeMap(root,day.cleared,false);});
  }
  function departureContent() {
    const day=today(),next=Math.min(14,day.cleared);
    const finished=day.cleared>=15,alive=canFight(day);
    const action=!day.round?'start':!finished?alive?'fight':'squad':day.round===1?'confirm-reset':'close';
    const label=!day.round?'开始冒险':!finished?alive?`挑战第 ${next+1} 岛`:'更换伙伴':day.round===1?'开启新航程':'今日航程已完成';
    return `<div class="adv-inline-actions">${day.round===1&&!finished?richButton('重新启程','confirm-reset','refresh','','adv-reset'):''}${day.round===2&&day.first_clear&&!finished?richButton('一键扫荡','confirm-sweep','bolt','','adv-sweep'):''}${richButton(label,action,finished&&day.round===2?'check':'arrow',finished&&day.round===2?'disabled':'','adv-primary')}</div>`;
  }
  function drawRoute(root) {
    const chart=root.querySelector('.isle-chart'),svg=root.querySelector('.isle-route');
    if(!chart||!svg||!chart.clientWidth)return;
    const chartRect=chart.getBoundingClientRect();
    const points=[...chart.querySelectorAll('.adv-marker')].map(node=>{const rect=node.getBoundingClientRect();return {x:rect.left-chartRect.left+rect.width/2,y:rect.top-chartRect.top+rect.height/2};});
    const path=points=>points.map((point,i)=>{
      if(!i)return `M ${point.x} ${point.y}`;
      const previous=points[i-1];
      if(Math.abs(point.y-previous.y)<5)return `L ${point.x} ${point.y}`;
      const bend=point.x>chartRect.width/2?34:-34;
      return `C ${previous.x+bend} ${previous.y+36}, ${point.x+bend} ${point.y-36}, ${point.x} ${point.y}`;
    }).join(' ');
    svg.setAttribute('viewBox',`0 0 ${chart.clientWidth} ${chart.clientHeight}`);
    svg.querySelector('.adv-route-base').setAttribute('d',path(points));
    svg.querySelector('.adv-route-done').setAttribute('d',path(points.slice(0,Math.min(15,today().cleared+1))));
  }
  function switchView(view) {
    adventurePageUI.view=view;
    showMap();
  }
  function motionBehavior() {return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';}
  function placeMap(root,i,smooth) {
    const island=root.querySelector(`.adv-island[data-index="${Math.min(14,i)}"]`);
    if(root.dataset.view!=='map') switchView('map');
    const scroll=root.querySelector('.isle-scroll');
    if (island && scroll) scroll.scrollTo({top:island.offsetTop-scroll.clientHeight*.2,behavior:smooth?motionBehavior():'instant'});
    if(island) {
      island.classList.remove('is-located');
      requestAnimationFrame(()=>island.classList.add('is-located'));
      setTimeout(()=>island.classList.remove('is-located'),1200);
    }
  }
  function modal(title, body) {
    showModal(`<h3>${esc(title)}</h3><section class="adv-dialog">${body}</section>`);
    const panel=document.querySelector("#modal-box .adv-dialog");
    if(!panel)return;
    bindActions(panel);
    const box=panel.closest('#modal-box'),titleNode=box?.querySelector('h3');
    if(titleNode){titleNode.id='adventure-dialog-title';box.setAttribute('aria-labelledby',titleNode.id);}
    box?.querySelector('.mb-close')?.focus({preventScroll:true});
  }
  function preview(i) {
    if(!Number.isInteger(i)||i<0||i>=15)return;
    const day=today(), guard=opponent(day,i), chest=rules().shards[i+1], current=sailing(day)&&i===day.cleared;
    const pool=chest?.pool==='non_world_ssr'
      ? '除强者世界外的全部 SSR 中等概率抽取 1 位（共 '+chest.cards.length+' 位）'
      : (chest?.cards?.map(id=>partner(id)?.name).filter(Boolean).join("、")||'')+'中抽取';
    const r=rules().rewards, tokens=Math.floor(i/r.token_every);
    const range=(base,step,unit=1)=>{
      const low=base+step*(i+1);
      return r.random_range===1?low*unit:`${low*unit}–${(low+r.random_range-1)*unit}`;
    };
    const rewards=stageItemReward('adventure_coin',range(r.coin_base,r.coin_per_island))+
      stageItemReward('gold',range(r.gold_base,r.gold_per_island,GAME_GOLD_UNIT))+(tokens?stageItemReward('token',tokens):'');
    const alive = canFight(day);
    const action = current ? (alive?actButton('挑战守军','fight'):'')
      : i<day.cleared ? '<span>本岛奖励已领取</span>' : i>day.cleared ? '<span>通过前一座岛后开启</span>' : actButton('扬帆出航','start');
    showModal(stageBriefHTML({
      attributes:`data-isle-detail="${i}"`, title:`第 ${i+1} 岛 · ${rules().islands[i]}`,
      subtitle:guard ? guard.name : '出航后锁定本轮守军',
      badge:guard ? `<span class="sea-best">${guard.practice?'演练守军':'排名 #'+guard.rank} · 战力 ${Number(guard.power||0).toLocaleString('zh-CN')} ${actButton('阵容对照','compare',`data-index="${i}"`)}</span>` : '',
      info:guard ? roster(guard.defense.squad,guard.defense.girls,current?day.enemy||{}:null) : '',
      launch:`<div class="stage-launch">${actButton(current&&!alive?'换上存活伙伴':'调整队伍','squad')}${action}</div>`,
      rewards, rewardTitle:'开箱奖励',
      note:`<p>另获随机培养材料。${chest?`必得 ${esc(chest.rarity)} 碎片 ×${chest.amount}，从${esc(pool)}。`:''}${day.champion?'当前为榜首，本轮迎战最接近你的排名对手。':''}</p>`
    }));
    const panel=document.querySelector('#modal-box [data-isle-detail]');
    bindActions(panel);
    panel.querySelector('[data-adv="fight"],[data-adv="start"],[data-adv="squad"]')?.focus({preventScroll:true});
  }
  function offerName(offer) {
    const [kind,id]=offer.resource.split(":");
    if (id) return (partner(id)?.name||id)+(kind==="shard"?"碎片":"");
    return Store.profile.items?.items?.[kind]?.name || kind;
  }
  function shop() {
    const day=today();
    modal("冒险商店",`<div class="adv-shop-head"><b><img src="assets/ui/items/adventure_coin.webp" alt=""> ${balance().toLocaleString()} 冒险币</b><small>每日 00:00 补货</small></div><div class="adv-stock">${rules().offers.map(offer=>{
      const id=offer.resource.split(":")[1], face=partner(id), remaining=offer.limit-(day.bought?.[offer.id]||0);
      const image=face?`<img class="adv-stock-face" src="${esc(face.img)}" alt="">`:(typeof workshopResourceIcon==="function"?workshopResourceIcon(offer.resource):uiIcon("chest"));
      return `<article>${image}<div><b>${esc(offerName(offer))} ×${offer.amount}</b><small>${offer.resource.startsWith("card:")?"SR 整卡 · ":""}剩余 ${remaining}</small></div>${actButton(offer.price.toLocaleString(),"quote",`data-offer="${esc(offer.id)}" ${remaining<=0||offer.price>balance()?"disabled":""}`)}</article>`;
    }).join("")}</div>`);
  }
  function showResult(result) {
    const r=result?.adventure;if(!r)return;const report=r.report;
    const detail=(result.drops||[]).map(drop=>`<li>${uiIcon("chest")}<span>${esc(drop)}</span></li>`).join("");
    const lost=report&&!report.win,needsCrew=lost&&!canFight(today());
    modal(report?(report.win?"岛屿宝箱已开启":"守军仍在驻防"):`扫荡完成 · ${r.count} 岛`,`
      <div class="adv-result-emblem ${report&&!report.win?'is-loss':''}">${uiIcon(report&&!report.win?'flag':'chest')}</div>
      ${report?`<p>第 ${r.island} 岛 · ${report.rounds} 回合 · 我方 ${report.alive_n}/${report.total_n} 存活</p>`:""}
      ${detail?`<ul class="adv-loot">${detail}</ul>`:"<p>已保存双方生命和怒气，可调整队伍后再次挑战。</p>"}
      ${report?.events?.length ? '<button class="home-squad-btn" type="button" data-island-replay>战斗回放</button>' : ""}
      ${report?.stats ? battleStatsMarkup(report) : ""}
      <div class="adv-modal-actions">${lost?richButton(needsCrew?'换上替补伙伴':'再次挑战守军',needsCrew?'squad':'fight',needsCrew?'crew':'arrow','','adv-primary'):report&&today().cleared<15?richButton(`继续挑战第 ${today().cleared+1} 岛`,'fight','arrow','','adv-primary'):richButton('收好宝藏，返回海图','close','check','','adv-primary')}${report&&(lost||today().cleared<15)?actButton('先回海图','close'):''}</div>`);
    const replay = document.querySelector("[data-island-replay]"), epoch = Store.sessionEpoch;
    if (replay) replay.onclick = () => {
      if (epoch !== Store.sessionEpoch || !Store.ready()) return;
      closeModal(true);
      showActivityBattle({mode:"adventure",name:`第 ${r.island} 岛`,report,drops:result.drops}, "adventure-"+r.island);
    };
  }
  function rejectAction(message, view = 'map') {
    closeModal();
    switchView(view === 'crew' ? 'crew' : 'map');
    if (view === 'shop') shop();
    toast(message);
  }
  function checkAction(button, action) {
    const seen = confirmations.get(button), day = today();
    if (!seen || seen.epoch !== Store.sessionEpoch || seen.date !== SAVE.daily.date)
      return rejectAction('账号或日期已变化，请查看当前海图后重新选择');
    if (action === 'buy' || action === 'quote') {
      const offer = offerById(button.dataset.offer);
      if (!offer || offer.price !== seen.price || offer.amount !== seen.amount || offer.resource !== seen.resource)
        return rejectAction('商品已变化，请重新选择', 'shop');
      return true;
    }
    if (seen.quote !== actionQuote(day) || seen.island !== day.cleared)
      return rejectAction('航程进度已变化，请确认当前岛屿后再操作');
    if (action === 'start' && day.round !== 0) return rejectAction('本日已启程，请挑战当前岛屿');
    if (action === 'reset' && day.round !== 1) return rejectAction('仅第一轮航程可以重置');
    if (action === 'sweep' && (day.round !== 2 || !day.first_clear || !sailing(day)))
      return rejectAction('首轮通关后，可在第二轮扫荡剩余岛屿');
    if (action === 'fight') {
      if (!sailing(day)) return rejectAction(day.round ? '本轮已通关，请返回海图' : '请先开始冒险');
      const problem = teamProblem(day);
      if (problem) return rejectAction(problem, 'crew');
    }
    return true;
  }
  async function send(action,fields={}) {
    const epoch=Store.sessionEpoch, quote=action==="buy"?SAVE.daily.date:actionQuote(today());
    busyEpoch=epoch;
    try {
      const result=await Store.mutate("adventure_"+action,{choice:quote,...fields});
      if (!active() || epoch!==Store.sessionEpoch) return;
      if (!result) {
        // Store already starts a sync on a stale quote. A rollback needs no
        // extra GET, and an uncertain result owns the original retry dialog.
        if (Store.pendingAction) return;
        if (Store.profilePromise) await Store.profilePromise;
        if (active() && epoch===Store.sessionEpoch && !Store.pendingAction) {
          closeModal(); showMap(); renderTopbar();
        }
        return;
      }
      closeModal();showMap();renderTopbar();
      if (result.adventure) showResult(result);
      if (action==="buy") {shop();toast((result.drops||[]).join(" · ")||"兑换成功");}
    } finally {if (busyEpoch===epoch) busyEpoch=null;}
  }
  function onClick(event) {
    const button=event.target.closest("[data-adv]");
    if (!button || button.disabled || !active()) return;
    if (busyEpoch===Store.sessionEpoch) return toast('正在处理航程，请稍候');
    if (modeSquadUI.busy) return toast('正在保存编队，请稍候');
    const action=button.dataset.adv, day=today(), root=document.getElementById("adventure-body");
    if (['start','reset','sweep','fight','buy','quote','confirm-reset','confirm-sweep'].includes(action)) {
      if (Store.pendingAction) return showPendingAction('请先确认上次操作结果');
      if (Store.mutationBusy || Store.isHydrating) return toast('正在同步档案，请稍候再操作');
      if (!checkAction(button, action.replace('confirm-', ''))) return;
    }
    switch(action) {
      case "view-map":{
        const index=root.dataset.returnIsland;
        switchView('map');
        if(index!==undefined)preview(Number(index));
        return;
      }
      case "view-crew":return switchView('crew');
      case "guide":return modal('晴风群岛 · 航行指南',`<div class="adv-guide"><div>${uiIcon('map')}<section><h4>沿着航线，一座座探索</h4><p>点击岛屿查看守军和奖励。「开始冒险」开启航程，之后可以直接挑战当前岛。</p></section></div><div>${uiIcon('crew')}<section><h4>让合适的伙伴上阵</h4><p>点选伙伴后，点另一个阵位换位；选中阵位后，点替补伙伴换人。电脑可直接拖动，触屏先点选再拖动。</p></section></div><div>${uiIcon('heart')}<section><h4>照顾好你的伙伴</h4><p>战后生命与怒气会继承。退场伙伴本轮不能再次上阵，可以让替补接棒。</p></section></div><div>${uiIcon('refresh')}<section><h4>每天，再出发一次</h4><p>每日可重置一次航程并恢复全队生命。首轮通关后，第二轮可以一键扫荡。冒险币可在商店兑换物品。</p></section></div></div>${richButton('准备好了','close','arrow','','adv-primary')}`);
      case "island":return preview(Number(button.dataset.index));
      case "compare":{
        const index=Number(button.dataset.index), guard=opponent(day,index), ids=modeSquadIds('adventure');
        if (!guard?.defense?.squad) return;
        const cards=(team,girls)=>team.map(id=>({id,level:girls[id]?.level}));
        const power=ids.every(id=>SAVE.card_power?.[id]) ? ids.reduce((total,id)=>total+SAVE.card_power[id].total,0) : null;
        return previewDuelTeams({title:`第 ${index+1} 岛 · 阵容对照`,
          opponent:{name:guard.name, power:guard.power, squad:cards(guard.defense.squad,guard.defense.girls),label:'守军战力'},
          player:{name:'我的冒险队',power,squad:cards(ids,SAVE.girls),label:power===null?'冒险编队':'预估战力'},
          note:'本轮守军已锁定，伙伴的剩余生命和怒气会延续至下一战。',back:'返回岛屿',
          onBack:()=>{ if(active() && today().round===day.round) preview(index); }});
      }
      case "shop":return shop();
      case "quote":{
        const offer=offerById(button.dataset.offer);
        const girl=offer.resource.startsWith("card:")&&partner(offer.resource.slice(5)), dup=girl&&SAVE.girls[girl.id]?.star>0;
        const max=buyLimit(offer);
        if(max<1)return rejectAction('冒险币不足或今日已兑完，请重新选择','shop');
        const quantity=max>1?`<p><label>兑换份数 <select id="adventure-buy-count">${Array.from({length:max},(_,i)=>`<option value="${i+1}">${i+1} 份 · 共 ${offer.amount*(i+1)} 件 · ${offer.price*(i+1)} 冒险币</option>`).join("")}</select></label></p>`:"";
        return modal("确认兑换",`<p>每份使用 ${offer.price} 冒险币兑换${esc(offerName(offer))} ×${offer.amount}。${dup?`已拥有该伙伴，将转为 ${RARITY[girl.rarity].shardToUnlock} 枚同名碎片。`:""}</p>${quantity}${actButton("确认购买","buy",`data-offer="${esc(offer.id)}"`)} ${actButton("返回商店","shop")}`);
      }
      case "buy":{
        const count=Number(document.getElementById("adventure-buy-count")?.value ?? 1);
        const max=buyLimit(offerById(button.dataset.offer));
        if (!Number.isSafeInteger(count) || count<1 || count>max)
          return rejectAction(max>0 ? `当前最多可兑换 ${max} 份，请重新选择数量` : '冒险币不足或今日已兑完，请重新选择','shop');
        return send("buy",{item_id:button.dataset.offer,...(count>1?{count}:{})});
      }
      case "confirm-reset":return modal("重置航程",`<p>今日剩余 1 次重置。全队恢复，重新匹配第 1 岛的守军。${day.first_clear?"首轮已通关，可扫荡第二轮。":"首轮尚未通关，第二轮需要亲自挑战。"}</p>${actButton("确认重置","reset")} ${actButton("保留当前航程","close")}`);
      case "confirm-sweep":return modal("扫荡群岛",`<p>一次打开余下 ${15-day.cleared} 座岛的宝箱，按各岛奖励分别抽取。</p>${actButton("确认扫荡","sweep")} ${actButton("返回海图","close")}`);
      case "start":case "reset":case "sweep":case "fight":return send(action);
      case "close":return closeModal();
      case "squad":{
        const problem = sailing(day) && teamProblem(day);
        if (problem) toast(problem);
        const index = button.closest('[data-isle-detail]')?.dataset.isleDetail;
        closeModal();
        if(index!==undefined)root.dataset.returnIsland=index;
        switchView('crew');
        return;
      }
      case "locate":return placeMap(root,day.cleared,true);
      case "prev":case "next":{const scroll=root.querySelector(".isle-scroll");scroll.scrollBy({top:(action==="prev"?-1:1)*scroll.clientHeight*.86,behavior:"smooth"});break;}
    }
  }
  window.showAdventureResult=showResult;
  window.renderAdventure=showMap;
})();
