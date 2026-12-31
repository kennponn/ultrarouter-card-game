function cardExchangeRules() {
  return Store.profile?.market?.card_exchange;
}

function exchangeResourceName(id) {
  if (id.startsWith("shard:")) return (GIRLS_BY_ID.get(id.slice(6))?.name || "") + "碎片";
  if (id.startsWith("evidence:")) return Store.profile?.cases?.evidence?.[id.slice(9)] || "证物";
  return Store.profile?.items?.items?.[id]?.name || {gold:"金币",token:"代币",marks:"契约印"}[id] || id;
}

function exchangeRewardText(items) {
  return Object.entries(items || {}).filter(([, count]) => count > 0)
    .map(([id, count]) => exchangeResourceName(id) + " ×" + count).join("、");
}

function summonChestShelf() {
  const rules = cardExchangeRules();
  if (!rules?.summon_rewards?.length) return "";
  const tiers = rules.summon_rewards, claimed = SAVE.summon_chests || 0;
  const round = Math.floor(claimed / tiers.length), cycle = tiers.at(-1).points;
  const points = Math.max(0, SAVE.totalPull - round * cycle);
  const boxes = SAVE.mats?.summon_sr_choice || 0;
  return `<section class="summon-ledger"><header><div class="summon-ledger-brand"><img class="summon-ledger-ic" src="assets/ui/stage3/milestone-chest.webp" alt="" aria-hidden="true"><div><small class="summon-ledger-kicker">✦ MILESTONE REWARDS</small><h3>常驻招募积分礼匣</h3></div></div><span class="summon-ledger-round">第 ${round+1} 轮 · <b>${Math.min(points,cycle)}</b> / ${cycle} 分</span></header>
    <progress value="${Math.min(points,cycle)}" max="${cycle}" aria-label="本轮招募积分"></progress>
    <div class="summon-tiers">${tiers.map((tier,index) => {
      const order = round*tiers.length+index+1, taken = order<=claimed;
      const ready = order===claimed+1 && points>=tier.points;
      return `<button type="button" class="${ready ? "ready" : taken ? "taken" : ""}" onclick="claimSummonChest(${order})" ${ready ? "" : "disabled"}>
        <b>${tier.points} 分</b><span>${esc(exchangeRewardText((round+1)%5===0 || !tier.items.summon_sr_choice ? tier.items : {mat_sr:3}))}</span><small>${taken ? "✓ 已领取" : ready ? "⚡ 点击领取" : "待达成"}</small></button>`;
    }).join("")}</div><footer><span>每次常驻角色召唤积 1 分 · 每 500 抽终档加赠 SR 自选箱</span><button type="button" class="gbtn gbtn-sm ${boxes ? "gbtn-gold" : ""}" onclick="openSummonChoice()"><span>${boxes ? "打开自选箱 ×"+boxes : "查看自选名单"}</span></button></footer></section>`;
}

let exchangePending = null;
async function submitCardExchange(action, fields, onReceipt) {
  if (!requireGame() || exchangePending?.epoch === Store.sessionEpoch) return;
  const request = {epoch:Store.sessionEpoch, page:document.body.dataset.page, modal:document.getElementById("modal-box")?.firstElementChild};
  exchangePending = request;
  try {
    const result = await Store.mutate(action,fields);
    if (!result || !Store.ready() || Store.sessionEpoch !== request.epoch || document.body.dataset.page !== request.page) return;
    if (request.modal && request.modal !== document.getElementById("modal-box")?.firstElementChild) return;
    onReceipt(result);
  } finally {
    if (exchangePending === request) exchangePending = null;
  }
}

function claimSummonChest(order) {
  return submitCardExchange("summon_chest",{count:order}, result => {
    renderTopbar();
    renderGacha();
    toast((result.drops || []).join(" · ") || "已领取积分奖励");
    if ((SAVE.mats?.summon_sr_choice || 0) > 0) openSummonChoice();
  });
}


function openSummonChoice(selected) {
  const rules = cardExchangeRules();
  if (!rules?.choice?.length || !requireGame()) return;
  const boxes = SAVE.mats?.summon_sr_choice || 0;
  const girls = rules.choice.map(id => GIRLS_BY_ID.get(id)).filter(Boolean);
  if (!girls.length) return;
  const girl = girls.find(g=>g.id===selected) || girls[0];
  showModal(`<h3 data-marina="sr-choice">SR 卡自选箱</h3><section class="sr-choice">
    <strong><img src="assets/ui/items/summon_sr_choice.webp" alt="持有">${boxes.toLocaleString('zh-CN')}</strong>
    <div class="summon-choices">${girls.map(g=>`<button type="button" onclick="openSummonChoice('${esc(g.id)}')" aria-pressed="${g===girl}"><img src="${esc(g.img)}" alt=""><b>${esc(g.name)}</b><i>${esc(g.rarity)}</i></button>`).join('')}</div>
    <p aria-live="polite">${SAVE.girls?.[girl.id]?.star?'已拥有，转为碎片 ×'+RARITY[girl.rarity].shardToUnlock:'获得 '+esc(girl.name)+' 整卡 ×1'}</p>
    <div class="modal-btns"><button class="gbtn" onclick="closeModal()">关闭</button><button class="gbtn gbtn-primary" onclick="confirmSummonChoice('${esc(girl.id)}')" ${boxes?'':'disabled'}>${boxes?'选择伙伴':'暂无宝箱'}</button></div></section>`);
  if(selected)document.querySelector('.summon-choices [aria-pressed=true]')?.focus({preventScroll:true});
}

function confirmSummonChoice(id) {
  const girl = GIRLS_BY_ID.get(id);
  if (!girl || !cardExchangeRules()?.choice.includes(id) || !(SAVE.mats?.summon_sr_choice>0)) return;
  const owned=SAVE.girls?.[id]?.star;
  showModal(`<h3 data-marina="sr-confirm">选择${esc(girl.name)}？</h3><section class="sr-confirm">
    <img class="sr-portrait" src="${esc(girl.img)}" alt="">
    <div class="sr-conversion"><span><img src="assets/ui/items/summon_sr_choice.webp" alt="">SR 自选箱<br>×1</span><strong>➜</strong>
      <span><img src="${esc(girl.img)}" alt="">${esc(girl.name)}${owned?'碎片':'整卡'}<br>×${owned?RARITY[girl.rarity].shardToUnlock:1}</span></div>
    <div class="modal-btns"><button class="gbtn" onclick="openSummonChoice('${esc(id)}')">重新选择</button><button class="gbtn gbtn-primary" onclick="receiveSummonChoice('${esc(id)}')">确认领取</button></div></section>`);
}
function receiveSummonChoice(id) {
  return submitCardExchange("summon_choice",{girl_id:id}, result => {
    closeModal(); renderTopbar();
    if (document.body.dataset.page === "page-gacha") renderGacha();
    if (document.body.dataset.page === "page-bag") renderBag();
    toast((result.drops || []).join(" · ") || "自选伙伴已到账");
  });
}

function cardInSavedTeam(id) {
  const teams = [SAVE.squad, SAVE.progression?.reserve_squad, SAVE.progression?.trial_squad,
    ...Object.values(SAVE.mode_squads || {}), ...(SAVE.teams || [])];
  return teams.some(team => team?.includes(id));
}

function cardExchangeCommands(girl, own) {
  if (window.HarborAccess?.feature("recovery")===false) return "";
  const rules = cardExchangeRules();
  if (!rules || !own?.star) return "";
  const copy = own.copies>0, onTeam = cardInSavedTeam(girl.id);
  return `<section class="ws-paper"><h4>重生与分解</h4><div class="card-salvage">
    <button class="ws-command" onclick="previewCardReset('${girl.id}','rebirth')">重生 · 查看返还</button>
    <button class="ws-command" onclick="previewCardReset('${girl.id}','${copy ? "copy" : "owned"}')" ${!copy && onTeam ? "disabled" : ""}>${copy ? "分解留存副本" : onTeam ? "下阵后可分解" : "分解整卡"} · ${rules.stone_yield[girl.rarity]} ${girl.rarity} 石</button>
    <button class="ws-command" onclick="closeModal();openGameMarket('card')">前往卡牌商店</button></div></section>`;
}

function cardResetPreview(id, mode) {
  const girl=GIRLS_BY_ID.get(id), own=SAVE.girls[id], rules=cardExchangeRules();
  if (!rules || !girl || !own?.star || !["rebirth","copy","owned"].includes(mode)) return;
  const rebirth = mode === "rebirth", copy = mode === "copy";
  const items = exchangeRewardText(own.investment?.paid);
  const initial = girl.initialStars || RARITY[girl.rarity].baseStar;
  const info = copy ? `消耗 1 张留存副本，保留当前角色及其培养进度。现有 ${own.copies || 0} 张副本。`
    : rebirth ? `伙伴回到初始 ${initial} 星、等级 1。已装宝石、芯片、奇物、藏具和灵印回到背包。`
    : "分解后失去该整卡，保留碎片，配装回到背包。";
  const awakening = !copy && (own.talent || own.talent_nodes?.length) ? "<p>角色觉醒的路线和节点将清空，已投入的同卡碎片计入返还清单。</p>" : "";
  const stone = rebirth ? "" : `<p>获得 <b>${rules.stone_yield[girl.rarity]} 枚 ${girl.rarity} 万能石</b>${girl.rarity === 'SSR' ? '。卡牌商店仅提供 B 至 SR 碎片，SSR 万能石将保留在背包。' : ''}</p>`;
  let blocked = "";
  if (copy && !own.copies) blocked = "已无留存副本。";
  else if (mode === "owned" && own.copies) blocked = "请先分解留存副本。";
  else if (mode === "owned" && cardInSavedTeam(id)) blocked = "请先从所有已保存的编队中移除该角色。";
  else if (!copy && SAVE.chip_forge?.girl_id === id) blocked = "请先结束该角色的芯片重铸。";
  else if (!copy && own.curio && curioIdentity(own.curio)?.open) blocked = "请先将已启封的奇物重新封存。";
  else if (rebirth && !items && own.level === 1 && !own.exp && own.star === initial && !own.vigil && !own.training && !own.sockets && !own.potential && !own.weapon_level && !Object.keys(own.equipment || {}).length && !own.awakening && !own.talent && !own.iv_values?.length) blocked = "该角色已处于初始状态。";
  const refund = copy ? "" : `<p>返还培养资源 · ${esc(items || "无可返还材料")}</p>`;
  const icons = !copy && items && typeof itemIcon === "function" ? `<div class="cp-refunds">${Object.entries(own.investment.paid).filter(([,n])=>n>0).map(([key,n])=>`<span>${itemIcon(key)} ×${n.toLocaleString()}</span>`).join('')}</div>` : "";
  return {label:rebirth ? "重生" : copy ? "分解留存副本" : "分解整卡", name:girl.name, blocked,
    html:`<p>${info}</p>${awakening}${stone}${refund}${icons}${blocked ? `<p class="recovery-blocked">${blocked}</p>` : ""}`};
}

function previewCardReset(id, mode) {
  const preview = cardResetPreview(id, mode);
  if (!preview) return;
  const girl = GIRLS_BY_ID.get(id), own = SAVE.girls[id];
  showModal(`<h3>${preview.label} · ${esc(preview.name)}</h3><section class="cp-reset"><div class="recovery-selected"><img class="recovery-portrait" alt="" src="${esc(girl.img)}"><b>${esc(preview.name)} · ${own.star} 星 · Lv.${own.level}</b></div>${preview.html}</section>
    <div class="modal-btns"><button class="gbtn" onclick="closeModal();if(document.body.dataset.page!=='page-cultivation')openWorkshop('${id}')"><span>返回</span></button><button class="gbtn gbtn-primary" onclick="commitCardReset('${id}','${mode}')" ${preview.blocked ? "disabled" : ""}><span>确认${preview.label}</span></button></div>`);
}

function commitCardReset(id,mode) {
  const rebirth=mode==="rebirth";
  return submitCardExchange(rebirth ? "card_rebirth" : "card_dismantle",rebirth ? {girl_id:id} : {girl_id:id,choice:mode},result => {
    closeModal();
    refreshCultivationViews(id);
    if (document.body.dataset.page!=="page-cultivation" && SAVE.girls[id]?.star) openWorkshop(id);
    toast((result.drops || []).join(" · ") || (rebirth ? "已重生" : "已分解"));
  });
}
