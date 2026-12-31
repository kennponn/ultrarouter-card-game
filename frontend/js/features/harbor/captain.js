let captainBoundaryTimer = null;
let captainClaimBatch = null;

function renderOnlineRewards() {
  const view = Store.profile?.online, summary = document.getElementById('online-summary');
  if (!summary || !view?.tiers?.length || !SAVE) return;
  const claimed = SAVE.daily?.date === view.day ? SAVE.daily.online_claimed || [] : [];
  const pending = view.tiers.filter(tier=>!claimed.includes(tier.minutes));
  const ready = pending.filter(tier=>view.minutes>=tier.minutes).length;
  summary.textContent = ready ? `${ready} 份可领` : pending.length ? `${view.minutes}/${pending[0].minutes} 分钟` : '今日已领完';
  document.getElementById('home-online')?.classList.toggle('is-ready',ready>0);
  const panel = document.getElementById('online-rewards');
  if (!panel || panel.dataset.epoch !== String(Store.sessionEpoch)) return;
  const maxMinutes = view.tiers.at(-1).minutes;
  panel.innerHTML = `<p>今日累计在线 <b>${view.minutes}</b> 分钟</p><progress aria-label="在线礼包进度" max="${maxMinutes}" value="${Math.min(maxMinutes,view.minutes)}"></progress>
    ${view.tiers.map(tier=>{
      const done = claimed.includes(tier.minutes), left = tier.minutes-view.minutes;
      const reward = Object.entries(tier.resources).map(([key,value])=>`${key==='gold'?'金币':Store.profile.items?.items?.[key]?.name || (key==='break_seal'?'晋阶章':key)} ×${key==='gold'?formatCurrency(value):value}`).join(' · ');
      const icon = tier.resources.mat_r ? 'crystal' : tier.resources.gold ? 'gold' : 'seal';
      return `<div class="online-tier"><div><b>${tier.minutes} 分钟</b><img src="assets/ui/items/${icon}.webp" alt=""><small>${esc(reward)}</small></div><button type="button" class="gbtn gbtn-sm" data-online-minutes="${tier.minutes}" ${done||left>0||Store.mutationBusy?'disabled':''}><span>${done?'已领取':left>0?`还差 ${left} 分钟`:'领取'}</span></button></div>`;
    }).join('')}<p>保持游戏在前台，每分钟同步一次。北京时间每日 00:00 重置，未领取的礼包不保留。</p>`;
  panel.onclick = async event=>{
    const button = event.target.closest('[data-online-minutes]');
    if (!button || button.disabled || Store.mutationBusy || Store.pendingAction || panel.dataset.epoch !== String(Store.sessionEpoch)) return;
    button.disabled = true;
    try {
      const receipt = await Store.mutate('online_claim',{item_id:view.day,count:Number(button.dataset.onlineMinutes)});
      if (receipt && panel.dataset.epoch === String(Store.sessionEpoch)) toast(receipt.drops?.join(' · ') || '在线礼包已到账');
    } finally { renderOnlineRewards(); }
  };
}

function openOnlineRewards() {
  if (!requireGame()) return;
  if (!Store.profile?.online?.tiers?.length) return toast('在线时长待同步');
  showModal(`<h3 data-marina="online">在线礼包</h3><section id="online-rewards" class="online-rewards" data-epoch="${Store.sessionEpoch}"></section>`);
  renderOnlineRewards();
}

// Reuse the dated, idempotent server claims. Stop at an uncertain receipt so retry
// keeps the original request ID; never award resources or mark tasks locally.
async function claimAllCaptainRewards() {
  const journal = captainJournal(), epoch = Store.sessionEpoch, owner = captainOwner();
  if (!journal?.current || !Store.ready() || captainClaimBatch?.epoch === epoch || Store.mutationBusy || Store.pendingAction) return;
  const batch = captainClaimBatch = {epoch, owner, day:journal.day};
  const tasks = journal.rules.tasks.filter(task => captainTaskReady(journal, task));
  const chests = (journal.rules.chests || []).filter(chest => captainChestReady(journal, chest));
  const claims = [...tasks.map(task => ['captain_task', task.id]), ...chests.map(chest => ['captain_chest', chest.id])];
  const feedback = typeof beginRewardReceiptBatch === 'function' ? beginRewardReceiptBatch('每日任务收获') : null;
  let count = 0;
  renderCaptain();
  try {
    for (const [action, id] of claims) {
      const current = captainJournal();
      if (!Store.ready() || epoch !== Store.sessionEpoch || owner !== captainOwner() || !current?.current || current.day !== batch.day || document.body.dataset.page !== 'page-captain') break;
      if (Store.pendingAction || Store.mutationBusy) break;
      if (action === 'captain_task' ? current.log.claimed[id] : current.log.chests?.[id]) continue;
      const receipt = await Store.mutate(action, {item_id:`${batch.day}:${id}`});
      if (!receipt || epoch !== Store.sessionEpoch || owner !== captainOwner()) break;
      count++;
    }
  } finally {
    if (typeof finishRewardReceiptBatch === 'function') finishRewardReceiptBatch(feedback);
    if (captainClaimBatch === batch) captainClaimBatch = null;
    if (epoch === Store.sessionEpoch && owner === captainOwner() && Store.ready()) {
      if (document.body.dataset.page === 'page-captain') renderCaptain();
      renderTopbar();
      if (count) toast(`已领取 ${count} 项任务与宝箱奖励${count < claims.length ? '，剩余奖励可稍后继续领取' : ''}`);
    }
  }
}

const captainDestinations = {voyage:["page-stage","去出航"],drill:["page-growth","去训练","#growth-contracts [data-growth-run]"],wish:["page-growth","去许愿","#growth-wish"],outfit:["page-growth","去培养"],ladder:["page-arena","去挑战"],equipment:["page-growth","去强化"],skill:["page-growth","去学技能"],festival:["page-festival","去集章"]};
Object.assign(captainDestinations, {
  recruit:["page-growth","领招募券","#growth-contracts"],
  mentor:["page-growth","去研修"],
  artifact:["page-gacha","去宝芯召唤"],
  bounty:["page-bounty","去报名"],
  supplies:["page-stage","选资源航线"],
  adventure:["page-adventure","去冒险"],
  relic:["page-stage","去元素裂隙"]
});
const captainXPSource = "每实际消耗 1 点体力，获得 1 点船长经验。每日任务还可领取额外经验。每升一级，直接获得 10 点加上新等级对应的体力，可超过自然恢复上限。连续升级逐级累加。";

function captainGrowth() {
  const captain = SAVE?.captain, rules = Store.profile?.captain_rules;
  if (!Number.isSafeInteger(captain?.level) || captain.level < 1) return null;
  const full = captain.level >= GROWTH.maxLevel;
  const xp = Number.isSafeInteger(captain.xp) && captain.xp >= 0 ? captain.xp : null;
  let cost = Number.isSafeInteger(rules?.xp_base) && Number.isSafeInteger(rules?.xp_step) ? rules.xp_base + rules.xp_step * captain.level : 0;
  if (Number.isSafeInteger(rules?.xp_multiplier_level) && captain.level >= rules.xp_multiplier_level && Number.isSafeInteger(rules?.xp_multiplier) && rules.xp_multiplier >= 1) cost *= rules.xp_multiplier;
  return {level:captain.level, xp, full, cost:cost > 0 ? cost : null};
}

function captainMeter(growth) {
  if (!growth) return '<span>船长经验待同步</span>';
  const {full,xp,cost} = growth;
  const amount = full ? 'value="1" max="1"' : cost && xp !== null ? `value="${xp}" max="${cost}"` : "";
  return `<span>${full ? "船长经验 · 已满级" : `船长经验 ${xp ?? "待同步"} / ${cost ?? "门槛待同步"}`}</span><progress aria-label="船长升级进度" ${amount}></progress>`;
}

function captainIdentity() {
  const profile = Store.profile, collection = SAVE?.girls && typeof GIRLS !== "undefined" && GIRLS.length ? GIRLS.filter(girl => SAVE.girls[girl.id]?.star > 0) : null;
  const leader = SAVE?.squad?.length && collection?.find(girl => girl.id === SAVE.squad[0]);
  return {name:profile?.name || "昵称待同步", id:profile?.user_id || "待同步", guild:profile?.guild?.name || (SAVE?.guild || !profile ? "待同步" : "尚未入会"), collection, portrait:leader || collection?.[0]};
}

function captainPortrait(girl) {
  if(SAVE?.almanac?.styles?.season_paper_avatar) return '<img src="assets/ui/items/season_paper_avatar.webp" alt="纸船">';
  return girl ? `<img src="${esc(girl.img)}" alt="">` : '<span class="ui-art" data-art="anchor" aria-hidden="true"></span>';
}

function renderCaptainMast(growth) {
  const mast = document.getElementById("captain-home-profile");
  if (!mast) return;
  const identity = captainIdentity();
  document.getElementById("captain-home-name").textContent = identity.name;
  document.getElementById("captain-home-level").textContent = growth ? `Lv.${growth.level}` : "等级待同步";
  document.getElementById("captain-home-xp").innerHTML = captainMeter(growth);
  const face = document.getElementById("captain-home-face"), portraitKey = SAVE.almanac?.styles?.season_paper_avatar ? 'paper' : identity.portrait?.id || "anchor";
  face.classList.toggle('pier-frame',!!SAVE.almanac?.styles?.season_paper_frame);
  if (face.dataset.portrait !== portraitKey) { face.innerHTML = captainPortrait(identity.portrait); face.dataset.portrait = portraitKey; }
  document.getElementById("captain-home-sync").hidden = !!growth && (growth.full || growth.cost !== null && growth.xp !== null);
  if (typeof renderVoyageSummary === "function") renderVoyageSummary();
}

function openCaptainProfile(opener = document.activeElement) {
  if (!requireGame()) return;
  const identity = captainIdentity(), growth = captainGrowth(), ledger = typeof voyageLedger === "function" ? voyageLedger() : null, epoch = Store.sessionEpoch;
  const count = identity.collection?.length, size = count == null ? null : GIRLS.length;
  const facts = [["玩家 ID",identity.id],...(window.HarborAccess?.feature("fleet")===false ? [] : [["所属公会",identity.guild]]),["伙伴数量",count ?? "待同步"],["图鉴收藏率",size ? `${(count*100/size).toFixed(1)}%（${count}/${size}）` : "待同步"],["编队战力",Number.isSafeInteger(SAVE.power) ? SAVE.power.toLocaleString("zh-CN") : "待同步"],["当前体力",Number.isSafeInteger(SAVE.stamina) && Number.isSafeInteger(SAVE.staminaMax) ? `${SAVE.stamina} / ${SAVE.staminaMax}` : "待同步"],["主线副本星数",ledger ? `${ledger.stars} / ${ledger.maximum}` : "待同步"],["伙伴等级上限",growth ? `Lv.${growth.level}` : "待同步"]];
  const shortcuts = [["story","主线副本"],["chests","副本星级宝箱"],["journal","每日任务与体力"],["inbox","邮箱"],["redeem","兑换码"]];
  showModal(`<h3 data-marina="captain">船长资料</h3><section class="captain-dossier" aria-label="船长个人资料">${identity.portrait ? `<img class="profile-art" src="${esc(identity.portrait.battleImg || identity.portrait.img)}" alt="">` : ""}<header><span class="captain-portrait">${captainPortrait(identity.portrait)}</span><div><small>星霜港 · 船长档案</small><h4>${esc(identity.name)}</h4><b>${growth ? `Lv.${growth.level}` : "等级待同步"}</b></div></header><div class="captain-profile-meter">${captainMeter(growth)}</div><details><summary>经验来源</summary><p>${captainXPSource}</p></details><dl>${facts.map(([label,value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl><nav aria-label="船长快捷入口">${shortcuts.map(([target,label]) => `<button type="button" class="harbor-link" data-captain-dest="${target}"><img src="assets/ui/module-replica/${({story:"marina/ship",chests:"harbor/coffer",journal:"marina/scroll",inbox:"harbor/letter",redeem:"marina/gift"})[target]}.webp" alt="">${label}</button>`).join("")}</nav>${!growth || !growth.full && (!growth.cost || growth.xp === null) ? '<footer>船长资料尚未完整同步。<button type="button" class="harbor-link" data-captain-profile-sync>同步船长资料</button></footer>' : ""}</section>`);
  const panel = document.querySelector("#modal-box .captain-dossier"), close = document.querySelector("#modal-box .mb-close");
  for(const [key,worn] of Object.entries(SAVE.almanac?.styles || {})) if(worn) panel.classList.add(key);
  if(SAVE.almanac?.styles?.season_harbor_title) panel.querySelector('header small').textContent='万灯引航';
  panel.profileOpener = opener;
  close.addEventListener("click", () => { if (Store.sessionEpoch === epoch) opener?.focus?.({preventScroll:true}); },{once:true});
  close.focus();
  panel.onclick = event => {
    const button = event.target.closest("button");
    if (!button || !Store.ready() || epoch !== Store.sessionEpoch || panel !== document.querySelector("#modal-mask:not(.hidden) .captain-dossier")) return;
    if (button.hasAttribute("data-captain-profile-sync")) return syncCaptainProfile(button);
    const destination = button.dataset.captainDest;
    closeModal();
    if (destination === "story") return openVoyage("story");
    if (destination === "chests") return openVoyageChests(opener);
    if (["inbox","redeem"].includes(destination)) return openHarborMail(destination);
    if (destination === "journal") nav("page-captain");
  };
}

async function syncCaptainProfile(button) {
  if (button.disabled || !Store.ready()) return;
  const epoch = Store.sessionEpoch, panel = button.closest(".captain-dossier");
  button.disabled = true;
  try {
    const result = await Store.refresh();
    if (!result || Store.sessionEpoch !== epoch || !Store.ready()) return;
    renderTopbar();
    if (panel && panel === document.querySelector("#modal-mask:not(.hidden) .captain-dossier")) openCaptainProfile(panel.profileOpener);
    if (!captainGrowth()) toast("当前服务器尚未提供船长等级与经验资料");
  } finally { if (button.isConnected && epoch === Store.sessionEpoch) button.disabled = false; }
}

document.addEventListener("keydown", event => {
  const panel = document.querySelector("#modal-mask:not(.hidden) .captain-dossier");
  if (!panel || !Store.ready()) return;
  const close = document.querySelector("#modal-box .mb-close"), last = [...panel.querySelectorAll("button:not(:disabled)")].at(-1);
  if (event.key === "Escape") { event.preventDefault(); close.click(); }
  if (event.key === "Tab" && last && (event.shiftKey && document.activeElement === close || !event.shiftKey && document.activeElement === last)) { event.preventDefault(); (event.shiftKey ? last : close).focus(); }
});

// Mirror only achievable goals. Never rewrite the server log, IDs or rewards.
function captainVisibleTask(task) {
  const access = window.HarborAccess;
  if (!access) return task;
  const open = access.feature;
  const byTask = {drill:"growth",wish:"growth",recruit:"gacha",mentor:"upgrade",outfit:"upgrade",
    ladder:"arena",bounty:"bounty",equipment:"weapon",skill:"skills",festival:"festival",
    artifact:"chips",supplies:"resources",adventure:"adventure",relic:"cases"};
  if (!open(byTask[task.id])) return null;
  const goals = pairs => pairs.filter(([key]) => open(key)).map(([,name]) => name).join("、");
  switch (task.id) {
    case "outfit":
    case "mentor": {
      const paths = [["upgrade","读经验书"],["training","突破"],["effort","努力训练或晋段"]];
      if (task.id === "outfit") paths.push(["skills","技能加点"],["weapon","强化装备"],["carry","强化藏具"]);
      else paths.push(["overview","升星"],["potential","培养潜能"]);
      return {...task,goal:"任选一项完成一次，" + goals(paths)};
    }
    case "recruit":
      if (!open("growth")) return {...task,goal:"用碎片合成伙伴或完成一次常驻角色召唤"};
      break;
    case "artifact":
      if (!open("gems")) return {...task,name:"芯片补给",goal:"召唤一次芯片，或为芯片升级、升阶。每天可免费召唤一次"};
      break;
    case "supplies":
      return {...task,goal:"赢得或扫荡任一已开放的资源航线"};
    case "relic":
      return {...task,goal:goals([["cases","完成异闻结案"],["carry","打造或强化藏具"],["sigil","赢得元素裂缝或打造灵印"]]) + "，任选一项"};
  }
  return task;
}

function captainJournal() {
  const captain = SAVE?.captain, rules = Store.profile?.captain_rules, log = SAVE?.daily?.captain_log;
  if (!captain || !Array.isArray(rules?.tasks) || !Array.isArray(rules?.supplies) || !log?.supplies || !log.claimed || !log.progress) return null;
  const clock = new Date(Store.serverNow() + 8 * 3600000), day = SAVE.daily.date;
  const tasks = rules.tasks.map(captainVisibleTask).filter(Boolean);
  const maxPoints = tasks.reduce((total,task) => total + (task.points || 0), 0);
  const visibleRules = {...rules,tasks,chests:rules.chests?.filter(chest => chest.points <= maxPoints)};
  return { captain, rules:visibleRules, log, day, clock, hour:clock.getUTCHours(), current:day === clock.toISOString().slice(0,10) };
}

function captainSupplyState(journal, supply) {
  if (!journal.current) return "新日待同步";
  if (journal.log.supplies[supply.id]) return "已领取";
  if (journal.hour < supply.start) return "未开餐";
  if (journal.hour >= supply.end) return "已收餐";
  return canReceiveGameResources({stamina:supply.stamina}) ? "领取体力" : "体力已达持有上限";
}

function captainTaskReady(journal, task) {
  return journal.current && !journal.log.claimed[task.id] && (journal.log.progress[task.id] || 0) >= task.target && canReceiveGameResources({gold:task.gold});
}

function captainTasksReady(journal) {
  return journal.current ? journal.rules.tasks.filter(task => captainTaskReady(journal, task)).length : 0;
}

function captainPoints(journal) {
  return journal.rules.tasks.reduce((total,task) => total + ((journal.log.progress[task.id] || 0) >= task.target ? task.points || 0 : 0),0);
}

function captainChestReady(journal, chest) {
  return journal.current && !journal.log.chests?.[chest.id] && captainPoints(journal) >= chest.points && canReceiveGameResources(chest.resources);
}

function captainTaskDestination(id, log) {
  if (id === "equipment" && log.gear_review || id === "skill" && log.skill_review || id === "outfit" && (log.gear_review || log.skill_review)) return ["page-stage","去实战复盘"];
  const open = key => window.HarborAccess?.feature(key) !== false;
  if (id === "recruit" && !open("growth")) return ["page-gacha","去召唤"];
  if (id === "artifact" && !open("gems")) return ["page-gacha","去芯片召唤"];
  if (id === "relic" && !open("sigil")) return open("carry") ? ["page-cultivation","去培养藏具"] : ["page-cases","去调查"];
  return captainDestinations[id];
}

function captainOwner() { return String(Store.authUserId || Store.profile?.user_id || ""); }

function captainOwnedHeroes() {
  const implemented = new Set(GIRLS.map(girl => girl.id));
  return [...new Set([...(SAVE.squad || []),...implemented])].filter(id => implemented.has(id) && SAVE.girls[id]?.star > 0);
}

function captainWorkshopTarget(taskId) {
  const heroes = captainOwnedHeroes(), gear = [], skills = [];
  for (const id of heroes) {
    if (window.HarborAccess?.feature("weapon")!==false && typeof atelierGearQuote === "function") for (const slot of Store.profile?.equipment?.slots || []) {
      const quote = atelierGearQuote(id,slot.id);
      if (quote?.levelCost > 0) gear.push({id,tab:"weapon",slot:slot.id,ready:quote.canUpgrade});
    }
    if (window.HarborAccess?.feature("skills")!==false && typeof trainingSkillQuote === "function") for (const line of ["normal","rage","passive"]) {
      const quote = trainingSkillQuote(id,line);
      if (quote && quote.learned < quote.cap) skills.push({id,tab:"training",panel:"skills",line,ready:quote.count > 0});
    }
  }
  if (taskId === "equipment") return gear.find(target => target.ready) || gear[0] || (heroes[0] && {id:heroes[0],tab:"weapon"});
  if (taskId === "skill") return skills.find(target => target.ready) || skills[0] || (heroes[0] && {id:heroes[0],tab:"training",panel:"skills"});
  if (typeof upgradeRules === "function" && typeof cardLevelLimit === "function" && upgradeRules()?.materials.some(item => SAVE.mats?.[item.id] > 0)) {
    const id = heroes.find(id => SAVE.girls[id].level < cardLevelLimit());
    if (id) return {id,tab:"upgrade"};
  }
  const ready = gear.find(target => target.ready) || skills.find(target => target.ready);
  if (ready) return ready;
  if (typeof trainingQuote === "function") for (const id of heroes) {
    if (window.HarborAccess?.feature("training")!==false && trainingQuote(id)?.canBreak) return {id,tab:"training",panel:"breakthrough"};
    if (window.HarborAccess?.feature("effort")!==false && trainingQuote(id)?.canTrain) return {id,tab:"effort",panel:"effort"};
  }
  return gear[0] || skills[0] || (heroes[0] && {id:heroes[0],tab:window.HarborAccess?.feature("overview")===false?"upgrade":"overview"});
}

function captainFocus(selector) {
  const target = document.querySelector(selector);
  target?.scrollIntoView?.({block:"center"});
  if (target?.matches("button, select, input")) target.focus({preventScroll:true});
}

function captainOpenVoyage() {
  if (typeof openVoyage !== "function") { nav("page-stage"); return; }
  const chapters = Store.profile?.voyage?.chapters;
  if (chapters && typeof voyageStage === "function" && typeof voyageGate === "function" && typeof voyageSession === "function") {
    // Use an open story battle even if the player last viewed a locked difficulty.
    for (const [chapter,entry] of chapters.entries()) for (const id of entry.routes?.story || []) {
      const point = voyageStage(id);
      if (!point || point.cost <= 0 || voyageGate(point)) continue;
      if (typeof voyageRemaining === "function" && voyageRemaining(point) === 0) continue;
      Object.assign(voyageSession(),{chapter,mode:"story"});
      openVoyage("story",id);
      captainFocus("[data-voy-start]");
      return;
    }
  }
  openVoyage("story");
}

function captainNavigateTask(id, journal) {
  if (!journal?.current || !journal.rules.tasks.some(task => task.id === id)) return;
  const visit = captainTaskDestination(id,journal.log);
  if (!visit) return;
  if (id === "relic" && visit[0] !== "page-stage") {
    if (visit[0] === "page-cultivation" && typeof openWorkshop === "function") {
      const hero = captainOwnedHeroes()[0];
      if (hero) return openWorkshop(hero,"carry");
    }
    return nav("page-cases");
  }
  if (id === "artifact" && typeof selectDrawPool === "function") {
    nav("page-gacha");
    selectDrawPool(window.HarborAccess?.feature("gems") === false || SAVE.daily?.artifact_free?.gem_ticket ? "chips" : "gems");
    return;
  }
  if (id === "supplies" || id === "relic") {
    if (typeof openVoyage === "function") openVoyage(id === "supplies" ? "resources" : "rifts");
    else nav("page-stage");
    return;
  }
  if (visit[0] === "page-stage") { captainOpenVoyage(); return; }
  if (["equipment","skill","outfit","mentor"].includes(id) && typeof openWorkshop === "function") {
    const hero = id === "mentor" && captainOwnedHeroes()[0];
    const target = hero ? {id:hero,tab:"upgrade"} : captainWorkshopTarget(id);
    if (target?.panel === "skills") target.tab="skills";
    if (!target) { nav("page-codex"); return; }
    if (typeof workshopRules === "function" && !workshopRules() || typeof workshopTabKeys === "function" && !workshopTabKeys().includes(target.tab)) {
      nav("page-growth");
      toast("角色工坊资料尚未同步，请同步资料后再试");
      return;
    }
    openWorkshop(target.id,target.tab);
    if (target.slot && typeof selectAtelierGear === "function") selectAtelierGear(target.slot);
    if (target.panel && typeof selectTrainingPanel === "function") selectTrainingPanel(target.panel);
    if (target.line) captainFocus(`[data-skill-up="${target.line}"]`);
    else if (target.tab === "weapon") captainFocus('[data-gear-action="gear_upgrade"]');
    else if (target.tab === "upgrade") captainFocus("[data-upgrade-open]");
    return;
  }
  if (id === "festival" && typeof openFestivalToday === "function") { openFestivalToday(); return; }
  nav(visit[0]);
  if (visit[2]) captainFocus(visit[2]);
}

function captainChests(journal) {
  if (!journal.rules.chests?.length) return "";
  const labels = {token:"代币",stamina_pack_30:"30体力礼包",limited_ticket:"限定券",gem_ticket:"宝石券",chip_ticket:"芯片券"};
  const points = captainPoints(journal), maximum = journal.rules.tasks.reduce((sum,task) => sum+(task.points || 0),0);
  return `<section class="log-vault" aria-labelledby="captain-chests">
    <h3 class="port-label" id="captain-chests">任务积分　<b>${points}</b>/${maximum}</h3>
    <progress aria-label="每日任务积分" value="${points}" max="${maximum || 1}"></progress>
    <div class="log-chests" role="group" aria-label="每日积分宝箱">${journal.rules.chests.map((chest,index) => {
    const taken = journal.log.chests?.[chest.id], ready = captainChestReady(journal,chest);
    const rewards = Object.entries(chest.resources).map(([id,count]) => ({name:Store.profile?.items?.items?.[id]?.name || labels[id] || id,count}));
    return journalChest({title:`${chest.points} 积分`,threshold:ready ? "领取" : "",tier:index+1,state:taken ? "claimed" : ready ? "ready" : "locked",rewards,
      status:taken ? "已领取" : ready ? "领取宝箱" : !journal.current ? "待同步" : points < chest.points ? `还差 ${chest.points-points} 积分` : "奖励已达持有上限",attributes:{"data-captain-chest":chest.id}});
  }).join("")}</div></section>`;
}

function captainWatchBoundary(journal) {
  clearTimeout(captainBoundaryTimer);
  if (!journal?.current) return;
  const next = Math.min(24,...journal.rules.supplies.flatMap(slot => [slot.start,slot.end]).filter(hour => hour > journal.hour));
  const clock = journal.clock, delay = ((next-journal.hour)*60-clock.getUTCMinutes())*60000-clock.getUTCSeconds()*1000-clock.getUTCMilliseconds()+50;
  const epoch = Store.sessionEpoch;
  captainBoundaryTimer = setTimeout(() => {
    if (epoch !== Store.sessionEpoch || !Store.ready()) return;
    if (document.body.dataset.page === "page-captain") renderCaptain();
    renderTopbar();
  },delay);
}

function renderCaptainSummary() {
  const display = document.getElementById("res-captain"), summary = document.getElementById("captain-summary");
  const journal = captainJournal(), growth = captainGrowth();
  if (display) display.textContent = growth ? `Lv.${growth.level}` : "—";
  renderCaptainMast(growth);
  if (summary) {
    const entry = summary.closest("button");
    entry?.classList.remove("is-ready");
    if (!journal) summary.textContent = "今日航务待同步";
    else {
      const supply = journal.rules.supplies.find(slot => captainSupplyState(journal,slot) === "领取体力");
      const ready = captainTasksReady(journal), sent = journal.rules.tasks.filter(task => journal.log.claimed[task.id]).length;
      const chests = journal.rules.chests?.filter(chest => captainChestReady(journal,chest)).length || 0;
      if (journal.current && (ready || chests || supply)) entry?.classList.add("is-ready");
      summary.textContent = !journal.current ? "新航日已到 · 同步日志" : `${ready ? `${ready} 项任务可领取` : sent ? `${sent} 项任务奖励已领取` : "今日任务已登记"}${chests ? ` · ${chests} 个宝箱可领` : ""} · ${supply ? `${supply.name}可领` : "查看三餐补给"}`;
    }
  }
  captainWatchBoundary(journal);
}

function renderCaptain() {
  const body = document.getElementById("captain-body");
  if (!body || !Store.ready()) return;
  const journal = captainJournal();
  const syncButton = '<button type="button" class="port-mini" data-captain-sync>同步日志</button>';
  const header = typeof expeditionHeader === 'function' ? expeditionHeader('船长日志', `onclick="nav('page-home')"`, '',
    `<button class="port-level" onclick="openCaptainProfile(this)">Lv.${SAVE.captain?.level || '—'}</button>
    <button class="port-mini" onclick="nav('page-festival')">港口活动 ›</button>`) : '';
  const offset = body.dataset.captainDay === journal?.day ? body.querySelector('.log-list')?.scrollTop || 0 : 0;
  body.onclick = captainJournalClick;
  body.dataset.captainDay = journal?.day || "";
  body.dataset.captainEpoch = String(Store.sessionEpoch);
  body.dataset.captainOwner = captainOwner();
  if (!journal) { body.innerHTML = `${header}<div class="port-wait">当前服务器尚未提供今日任务和时段体力记录。${syncButton}</div>`; return; }
  const {rules,log,current} = journal;
  const claimable = captainTasksReady(journal) + (rules.chests || []).filter(chest => captainChestReady(journal, chest)).length;
  const claiming = captainClaimBatch?.epoch === Store.sessionEpoch;
  const claimed = rules.tasks.filter(task => log.claimed[task.id]).length;
  const completed = rules.tasks.filter(task => (log.progress[task.id] || 0) >= task.target).length;
  const icons = {rollcall:'house',voyage:'blades',drill:'wheel',wish:'crown',outfit:'cargo',ladder:'cup',bounty:'points',equipment:'hammer',skill:'book',festival:'calendar',recruit:'ship',mentor:'journal',artifact:'points',supplies:'cargo',adventure:'castle',relic:'clock'};
  body.innerHTML = `${header}<div class="log-book">
    <section class="log-side port-paper">
      <header><h3 class="port-label">今日补给</h3>${syncButton}</header>
      ${!current ? '<p role="status">已进入新的航海日，同步后可查看今日航务。</p>' : ''}
      <div class="log-meals">${rules.supplies.map(slot => {
        const status = captainSupplyState(journal,slot), open = status === '领取体力';
        return `<button type="button" data-captain-supply="${esc(slot.id)}" ${open ? '' : 'disabled'} title="北京时间 · ${esc(slot.name)} · ${status}">
          ${String(slot.start).padStart(2,'0')}:00–${String(slot.end).padStart(2,'0')}:00
          <img src="assets/ui/items/stamina.webp" alt=""><b>体力 ×${slot.stamina}</b><small>${status}</small></button>`;
      }).join('')}</div>${captainChests(journal)}
    </section>
    <section class="log-orders port-paper" aria-labelledby="captain-orders">
      <h3 id="captain-orders" class="port-label" title="已领奖 ${claimed}/${rules.tasks.length}">每日任务　${completed} / ${rules.tasks.length}</h3>
      <div class="log-list" tabindex="0">${rules.tasks.map(task => {
      const progress = log.progress[task.id] || 0, taken = log.claimed[task.id], ready = captainTaskReady(journal, task);
      const destination = progress < task.target && !taken && current && captainTaskDestination(task.id, log);
      const label = taken ? "已领取" : ready ? "领取奖励" : destination ? destination[1] : !current ? "待同步" : progress >= task.target ? "金币已达持有上限" : "进行中";
      return `<article class="log-duty" data-captain-duty="${esc(task.id)}" data-duty-state="${taken ? 'claimed' : ready ? 'ready' : 'active'}">
        <img src="assets/ui/module-replica/port/${icons[task.id] || 'points'}.webp" alt="">
        <div><h4>${esc(task.name)}　<small>${progress} / ${task.target}</small></h4><p>${esc(task.goal)}</p></div>
        <div class="log-pay"><span><img src="assets/ui/items/gold.webp" alt="金币">${task.gold}</span><small>经验 +${task.xp}<br>积分 +${task.points || 0}</small></div>
        <button type="button" class="port-btn ${ready ? 'sun' : ''}" ${destination ? `data-captain-visit="${esc(task.id)}"` : `data-captain-task="${esc(task.id)}"`} ${ready || destination ? '' : 'disabled'}>${label}</button>
      </article>`;
    }).join('')}</div></section></div>
    <div class="log-foot"><div class="captain-xp" title="${captainXPSource}">${captainMeter(captainGrowth())}</div>
    <button type="button" class="port-btn sun" data-captain-claim-all ${claimable && !claiming ? '' : 'disabled'}><img src="assets/ui/module-replica/port/bolt.webp" alt="">${claiming ? '正在领取…' : `一键领取（${claimable}）`}</button></div>`;
  body.querySelector('.log-list').scrollTop = offset;
  captainWatchBoundary(journal);
  if (claiming) body.querySelectorAll('button').forEach(button => { button.disabled = true; });
}

async function captainJournalClick(event) {
  const button = event.target.closest("button");
  if (!button?.matches('[data-captain-sync],[data-captain-claim-all],[data-captain-visit],[data-captain-chest],[data-captain-supply],[data-captain-task]') || button.disabled || !Store.ready()) return;
  const epoch = Store.sessionEpoch, journal = captainJournal();
  const body = button.closest("#captain-body");
  const owner = captainOwner();
  if (!body || body.dataset.captainEpoch !== String(epoch) || body.dataset.captainOwner !== owner) return;
  if (captainClaimBatch?.epoch === epoch) return;
  if (button.hasAttribute('data-captain-claim-all')) return claimAllCaptainRewards();
  if (button.hasAttribute("data-captain-visit")) {
    if (!journal?.current || body.dataset.captainDay !== journal.day) { renderCaptain(); return; }
    const id = button.dataset.captainVisit, task = journal.rules.tasks.find(task => task.id === id);
    if (task && !journal.log.claimed[id] && (journal.log.progress[id] || 0) < task.target) captainNavigateTask(id,journal);
    else renderCaptain();
    return;
  }
  let receipt = null;
  button.disabled = true;
  try {
    if (button.hasAttribute("data-captain-sync")) await Store.refresh();
    else if (journal?.current && body.dataset.captainDay === journal.day) {
      const taskID = button.dataset.captainTask, supplyID = button.dataset.captainSupply;
      const task = journal.rules.tasks.find(rule => rule.id === taskID), supply = journal.rules.supplies.find(rule => rule.id === supplyID);
      const chest = journal.rules.chests?.find(rule => rule.id === button.dataset.captainChest);
      if (chest && captainChestReady(journal,chest)) {
        receipt = await Store.mutate("captain_chest",{item_id:`${journal.day}:${chest.id}`});
      } else if (task && captainTaskReady(journal, task)) {
        receipt = await Store.mutate("captain_task",{item_id:`${journal.day}:${taskID}`});
      } else if (supply && captainSupplyState(journal,supply) === "领取体力") {
        receipt = await Store.mutate("captain_supply",{item_id:`${journal.day}:${supplyID}`});
      }
    }
  } finally {
    if (epoch === Store.sessionEpoch && owner === captainOwner() && Store.ready()) {
      if (document.body.dataset.page === "page-captain") renderCaptain();
      renderTopbar();
      if (receipt) toast((receipt.drops || []).join(" · ") || "奖励已到账");
    }
  }
}
