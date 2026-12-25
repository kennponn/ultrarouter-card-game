const fleetTabs = {
  crew: "总览大厅",
  growth: "每日成长",
  raid: "协力讨伐",
  shop: "补给商店",
  members: "船员名册",
  directory: "招募航录"
};
const fleetScreen = { tab: "directory", epoch: -1, request: 0, pages: [0], next: 0, raidStage: 0, raidOwner: "", busy: false, shopQty: {}, memberFilter: "all", memberSort: "role", memberQuery: "" };

// Guild war renders its own navigation, including during background guild updates.
function renderGuildChrome() {
  const page = document.getElementById(document.body.dataset.page);
  if (page?.id !== "page-fleet") return;
  const content = page.querySelector("#fleet-body");
  if (!content) return;
  if (fleetScreen.epoch !== Store.sessionEpoch) {
    Object.assign(fleetScreen, {epoch:Store.sessionEpoch, tab:Store.profile?.guild ? "crew" : "directory",
      pages:[0], busy:false, shopQty:{}, memberFilter:"all", memberQuery:"", memberSort:"role"});
  }
  let shell = page.querySelector(".guild-harbor-shell");
  if (!shell) {
    shell = document.createElement("div");
    shell.className = "guild-harbor-shell";
    shell.innerHTML = '<div class="harbor-scene-bg" aria-hidden="true"><div class="harbor-scene-art"></div><div class="harbor-scene-glow"></div><div class="harbor-scene-vignette"></div></div><header class="guild-topbar" aria-label="母港状态栏"></header><div class="guild-stage-layout"><nav class="guild-dock" aria-label="公会建筑导航"></nav><div class="guild-viewport"></div></div>';
    content.before(shell);
    shell.querySelector(".guild-viewport").append(content);
    shell.querySelector(".guild-dock").onclick = event => {
      const button = event.target.closest("[data-guild-target]");
      if (!button || button.disabled) return;
      if(fleetScreen.busy || (typeof guildWarUI !== "undefined" && guildWarUI.busy)) return;
      const target = button.dataset.guildTarget;
      if (target === "war") return nav("page-guildwar");
      if (!Object.hasOwn(fleetTabs, target)) return;
      // Preserve the clicked destination when first entering from guild war.
      fleetScreen.epoch = Store.sessionEpoch;
      fleetScreen.tab = target;
      fleetScreen.pages = [0];
      return document.body.dataset.page === "page-fleet" ? fleetLoad() : nav("page-fleet");
    };
    shell.querySelector(".guild-dock").onkeydown = event => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
      const buttons = [...event.currentTarget.querySelectorAll("[data-guild-target]")];
      const index = buttons.indexOf(event.target);
      if (index < 0) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
        (index + (["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next].focus();
    };
  }
  const guild = Store.profile?.guild;
  const current = fleetScreen.tab || (guild ? "crew" : "directory");
  const counts = fleetCountClaimables(guild);
  const raidLeft = guild ? Math.max(0, (guild.attempt_limit || 2) - (guild.attempts_today || 0)) : 0;
  const warBadge = fleetWarBadgeCount();
  const topbar = shell.querySelector(".guild-topbar");
  const dock = shell.querySelector(".guild-dock");

  const onlineCount = guild ? (guild.members || []).filter(m => m.online).length : 0;
  const totalCount = guild ? (guild.members || []).length : 0;
  const xpPct = guild ? Math.min(100, Math.round(100 * (guild.xp || 0) / Math.max(1, guild.next_xp || guild.xp || 1))) : 0;

  topbar.innerHTML = `
    <div class="topbar-brand"><button type="button" class="guild-harbor-back sf-btn sf-btn-ghost" onclick="nav('page-home')" aria-label="返回主页">‹</button>
      <div class="topbar-crest">
        <img src="assets/guild-v2/emblem-crest.webp" alt="" width="40" height="40">
      </div>
      <div class="topbar-identity">
        <div class="topbar-title-row">
          <strong>${guild ? esc(guild.name) : "星霜夜港"}</strong>
          ${guild
            ? `<span class="sf-lv-pill">Lv.${guild.level || 1}</span><span class="sf-online-pill"><i></i>${onlineCount}/${totalCount} 在港</span>`
            : `<span class="sf-lv-pill is-guest">旅人模式</span>`}
        </div>
        ${guild
          ? `<div class="topbar-xp-row" title="母港经验 ${fleetNumber(guild.xp)} / ${fleetNumber(guild.next_xp || guild.xp)}">
               <span class="topbar-sub">母港成长 ${fleetNumber(guild.xp)}/${fleetNumber(guild.next_xp || guild.xp)}</span>
               <span class="topbar-xp-track"><i style="width:${xpPct}%"></i></span>
             </div>`
          : `<span class="topbar-sub">星海为途，寻一处母港与同伴共赴远航</span>`}
      </div>
    </div>

    <div class="topbar-controls">

      <div class="topbar-wallets"><button type="button" class="sf-btn sf-btn-ghost" data-chrome-refresh aria-label="刷新公会">↻</button>
        <div class="wallet-chip" title="当前体力（用于共建与协力讨伐）">
          <img src="assets/ui/items/stamina.webp" alt="" width="24" height="24">
          <div><small>体力</small><b>${fleetNumber(SAVE?.stamina || 0)}</b></div>
        </div>
        ${guild ? `
          <div class="wallet-chip is-gold" title="我的个人公会币">
            <img src="assets/guild-v2/icon-guild-coin.webp" alt="" width="26" height="26">
            <div><small>公会币</small><b>${fleetNumber(guild.coins)}</b></div>
          </div>` : ""}
        ${counts.total > 0 ? `
          <button type="button" class="topbar-claim-btn" data-chrome-claim-all ${fleetScreen.busy ? "disabled" : ""} title="一键领取所有已达成福利">
            <span class="claim-spark">✦</span>
            <span>一键领奖</span>
            <b>${counts.total}</b>
          </button>` : ""}
      </div>
    </div>
  `;

  topbar.onclick = event => {
    if (event.target.closest("[data-chrome-refresh]")) return fleetLoad(true);
    if (event.target.closest("[data-chrome-claim-all]")) {
      fleetClaimAllFromChrome();
    }
  };

  const dockItems = [
    { key: "crew", label: "总览大厅", icon: "assets/guild-v2/icon-hall.webp", badge: counts.crew + (counts.supplyReady ? 1 : 0), tone: counts.crew ? "gold" : "cyan" },
    { key: "growth", label: "每日成长", icon: "assets/guild-v2/icon-quest.webp", badge: counts.growth, tone: "gold" },
    { key: "raid", label: "协力讨伐", icon: "assets/guild-v2/icon-raid.webp", badge: counts.raid || raidLeft, tone: counts.raid ? "gold" : "cyan" },
    { key: "shop", label: "补给商店", icon: "assets/guild-v2/icon-shop.webp", badge: 0, tone: "cyan" },
    { key: "members", label: "船员名册", icon: "assets/guild-v2/icon-crew.webp", badge: guild?.can_review ? guild.applicants?.length || 0 : 0, tone: "cyan" },
    { key: "directory", label: "招募航录", icon: "assets/guild-v2/icon-directory.webp", badge: 0, tone: "cyan" },
    { key: "war", label: "群岛公会战", icon: "assets/guild-v2/icon-war.webp", badge: warBadge, tone: "gold", accent: true }
  ];

  dock.innerHTML = dockItems.map(item => `
    <button type="button"
      class="guild-dock-button ${item.accent ? "is-war" : ""}"
      data-guild-target="${item.key}" ${item.key === "war" ? "" : `data-fleet-tab="${item.key}"`}
      aria-controls="${item.key === "war" ? "page-guildwar" : "page-fleet"}"
      ${current === item.key ? 'aria-current="page"' : ""}>
      <span class="dock-icon-wrap">
        <img src="${item.icon}" alt="" width="40" height="40">
        ${item.badge > 0 ? `<em class="dock-badge tone-${item.tone}">${item.badge > 9 ? "9+" : item.badge}</em>` : ""}
      </span>
      <span class="dock-label">${item.label}</span>
    </button>
  `).join("");

}


function fleetNumber(value) {
  return (Number.isSafeInteger(value) && value >= 0 ? value : Number(value) || 0).toLocaleString("zh-CN");
}

function fleetButton(label, command, value = "", disabled = false, variant = "") {
  const cls = ["sf-btn", variant ? `sf-btn-${variant}` : ""].filter(Boolean).join(" ");
  return `<button type="button" class="${cls}" data-fleet-act="${command}" ${command === "tab" ? `data-fleet-tab="${esc(value)}"` : ""} data-value="${esc(value)}" ${disabled ? "disabled" : ""}>${esc(label)}</button>`;
}

function fleetEnrollment() {
  const pending = SAVE.guild_request;
  if (pending) return `<section class="sf-card guild-admission"><div class="admission-row"><div><h3>入会申请 · 等待审核</h3><p class="sf-desc">${esc(pending.name)} · ${esc(pending.code)}　撤回后可申请其他公会。</p></div><div class="fleet-actions">${fleetButton('刷新状态','refresh')}${fleetButton('撤回申请','withdraw',pending.id,false,'ghost')}</div></div></section>`;
  return `
    <div class="enroll-grid">
      <section class="sf-card enroll-card">
        <header class="sf-card-head">
          <div>
            <span class="sf-kicker">INVITATION CODE</span>
            <h3>持邀请码加入公会</h3>
          </div>
        </header>
        <p class="sf-desc">输入 8 位邀请码。默认自动入会，开启手动审批的公会需等待审核。</p>
        <form class="sf-form" data-fleet-form="join">
          <div class="sf-input-row">
            <input name="code" class="sf-input" placeholder="如 A0B0C007" minlength="8" maxlength="8" pattern="[a-fA-F0-9]{8}" autocapitalize="characters" required>
            <button class="sf-btn sf-btn-gold" type="submit">加入公会</button>
          </div>
        </form>
      </section>

      <section class="sf-card enroll-card">
        <header class="sf-card-head">
          <div>
            <span class="sf-kicker">FOUND A GUILD</span>
            <h3>创立全新星港公会</h3>
          </div>
        </header>
        <p class="sf-desc">以你之名升起灯塔，招募志同道合的船员共同开拓星海。</p>
        <form class="sf-form" data-fleet-form="create">
          <div class="sf-input-row">
            <input name="name" class="sf-input" placeholder="输入 2–12 字公会名称" minlength="2" maxlength="12" required>
            <button class="sf-btn sf-btn-cyan" type="submit">成立公会</button>
          </div>
          <label class="sf-check">
            <input name="listed" type="checkbox" checked>
            <span>公开招募并展示在星港航录</span>
          </label>
        </form>
      </section>
    </div>
  `;
}

function fleetNoGuild() {
  return `
    <section class="hero-stage no-guild-hero" style="--hero-art:url('${esc(new window.URL('assets/guild-v2/banner-crew-hall.webp', document.baseURI).href)}')">
      <div class="hero-overlay"></div>
      <div class="hero-content">
        <div class="hero-left">
          <span class="sf-kicker">STARFROST HARBOR · SAIL TOGETHER</span>
          <h2>让每一次远航，都有归港的灯火</h2>
          <p class="hero-lead">加入公会即可每日收获公会币、与伙伴合击十阶深海首领、兑换稀有培养物资，并在每周一的群岛争夺战中赢得 168 小时资源岛权益。</p>
          <div class="welcome-pillars">
            <article>
              <img src="assets/guild-v2/icon-raid.webp" alt="">
              <div><b>十阶深海讨伐</b><small>公会升级逐阶解锁，首通重赏直入仓库</small></div>
            </article>
            <article>
              <img src="assets/guild-v2/icon-shop.webp" alt="">
              <div><b>每日三轮补给</b><small>星屑、觉醒棱芯、召唤券按需批量兑换</small></div>
            </article>
            <article>
              <img src="assets/guild-v2/icon-war.webp" alt="">
              <div><b>群岛星海争霸</b><small>六人独立编队残血接力，赢取 168 小时资源岛产出</small></div>
            </article>
          </div>
          <div class="hero-actions">
            ${fleetButton("浏览公开招募航录", "tab", "directory", false, "gold")}
          </div>
        </div>
      </div>
    </section>
    ${fleetEnrollment()}
  `;
}
function fleetRoleName(role) {
  return ({ leader: "会长", deputy: "副会长", elder: "长老", member: "船员" })[role] || "船员";
}
function fleetResourceName(id) {
  return Store.profile?.items?.items?.[id]?.name || ({
    token: "代币",
    gold: "金币",
    guild_coin: "公会币",
    mat_sr: "元素结晶",
    mat_ssr: "星屑",
    forge_ore: "星锻矿",
    training_manual: "历练手记",
    expedition_atlas: "远征图鉴",
    training_ink: "研训墨",
    break_seal: "晋阶章",
    weapon_core: "觉醒棱芯",
    gem_ticket: "宝石召唤券",
    chip_ticket: "芯片召唤券",
    gem_xp_1: "初级万能宝石强化石",
    chip_xp_1: "初级万能芯片强化石"
  })[id] || id;
}
function fleetPrizeIcon(id, sizeClass = "") {
  const item = fleetItemMeta(id);
  const quality = item.quality || "white";
  const src = id === "guild_coin"
    ? "assets/guild-v2/icon-guild-coin.webp"
    : `assets/ui/items/${item.sprite || "chest"}.webp`;
  const tip = [item.name || fleetResourceName(id), item.use, item.effect].filter(Boolean).join(" · ");
  return `<span class="guild-reward-icon q-${esc(quality)} ${sizeClass}" role="img" aria-label="${esc(item.name || fleetResourceName(id))}" title="${esc(tip)}" style="--item-frame:url('assets/ui/items/frame-${esc(quality)}.webp')"><img src="${src}" alt="" loading="lazy"></span>`;
}
function fleetPrizes(resources, coins = 0) {
  const rewards = { ...(resources || {}), ...(coins ? { guild_coin: coins } : {}) };
  const entries = Object.entries(rewards).filter(([, count]) => count > 0);
  if (!entries.length) return "";
  return `<div class="guild-materials">${entries.map(([id, count]) => `<span class="guild-reward" title="${esc(fleetResourceName(id))} ×${fleetNumber(count)}">${fleetPrizeIcon(id)}<b class="guild-reward-count">${fleetNumber(count)}</b></span>`).join("")}</div>`;
}
function fleetWarTask(war) {
  if (!war?.edition) return "";
  return `<section class="sf-card fleet-war-task">
    <img class="head-art-icon" src="assets/guild-v2/icon-war.webp" alt="">
    <div>
      <h3>公会战报名 · ${war.registered ? "已报名" : "待报名"}${war.registered && war.power > 0 ? ' · 战力 ' + fleetNumber(war.power) : ''}</h3>
      <p class="sf-desc">${esc(war.edition)} 20:00 截止 · ${war.rewarded
        ? `本届个人贡献 +${fleetNumber(war.contribution)} 已到账`
        : `首次保存参战阵容，自动获得 ${fleetNumber(war.contribution)} 点个人贡献`}</p>
    </div>
    <button type="button" class="sf-btn ${war.registered ? "sf-btn-ghost" : "sf-btn-gold"}" data-nav="page-guildwar">${war.registered ? (war.rewarded ? "查看阵容" : "更新阵容") : "前往报名"} →</button>
  </section>`;
}

function fleetGuildTree(guild) {
  const tree = guild.activity?.tree;
  if (!tree) return "";
  const percent = bp => `+${bp / 100}%`;
  return `<section class="sf-card guild-tree">
    <div class="guild-tree-canopy">
      <div>
        <span class="sf-kicker">公会 Lv.${guild.level} · 每日浇灌</span>
        <h3>公会树${tree.bonus_bp ? ` · 全队 ${percent(tree.bonus_bp)}` : ""}</h3>
        <p class="sf-desc">${!tree.unlocked ? "公会达到 3 级后开放浇灌，等级越高，加成越高。" :
          "每天任选一档，提高全队生命、双攻和双防。公会等级越高，加成越高。北京时间零点或退会后失效。"}</p>
      </div>
    </div>
    ${tree.unlocked ? `<div class="guild-tree-options">
      <div class="guild-tree-balance">
        <strong>${tree.watered ? "✓ 今日已浇灌" : "选择浇灌方式"}</strong>
        <span>持有金币 ${fleetNumber(SAVE.gold)}</span>
      </div>
      <div class="guild-tree-tiers">${tree.tiers.map(tier => `
        <article>
          <div><h4>${esc(tier.name)} <b>${percent(tier.bonus_bp)}</b></h4>
            <small>航绩 +${fleetNumber(tier.score)} · 个人贡献 +${fleetNumber(tier.contribution)}</small></div>
          ${fleetButton(`${tree.watered ? "已结束" : tier.eligible ? "浇灌" : "需"} · ${fleetNumber(tier.gold)} 金币`, "water", tier.id,
            tree.watered || !tier.eligible, !tree.watered && tier.eligible ? "cyan" : "muted")}
        </article>`).join("")}
      </div>
    </div>` : ""}
  </section>`;
}

function fleetGrowth(guild) {
  if (!guild) return fleetNoGuild();
  const activity = guild.activity;
  if (!activity) return `<section class="sf-card"><p class="sf-empty-note">成长任务正在同步，请稍后刷新。</p></section>`;
  const counts = fleetCountClaimables(guild);
  const taskIcons = {
    checkin: "assets/guild-v2/icon-hall.webp",
    sortie: "assets/guild-v2/icon-supply-chart-reference.webp",
    training: "assets/guild-v2/icon-quest.webp",
    arena: "assets/guild-v2/icon-war.webp"
  };

  return `
    <section class="subpage-banner growth-banner">
      <div class="subpage-banner-left">
        <span class="sf-kicker">DAILY & WEEKLY COMMISSION · ${esc(activity.day)}</span>
        <h2>每日成长与全会周目标</h2>
        <p>每日零点刷新个人委派，全会周目标达标即可共享养成物资；本周个人贡献 <b>${fleetNumber(activity.contribution)}</b>。</p>
      </div>
      <div class="subpage-banner-right">
        ${counts.total > 0
          ? `<button type="button" class="sf-btn sf-btn-gold sf-btn-lg" data-fleet-act="claimAll">✦ 一键收妥全部奖励 (${counts.total})</button>`
          : `<span class="sf-status-pill is-done">✓ 当前可领奖励已全部收妥</span>`}
      </div>
    </section>

    ${fleetWarTask(activity.war)}
    <section class="sf-card">
      <header class="sf-card-head">
        <div>
          <span class="sf-kicker">DAILY DUTIES</span>
          <h3>每日协力委派</h3>
        </div>
        <span class="sf-muted-pill">北京时间 00:00 更新 · 换会不重置</span>
      </header>
      <div class="daily-quest-grid">
        ${activity.tasks.map(task => {
          const pct = Math.min(100, Math.round(100 * task.progress / Math.max(1, task.target)));
          const state = task.claimed ? "claimed" : task.can_claim ? "ready" : "pending";
          return `
            <article class="quest-card state-${state}">
              <div class="quest-head">
                <img class="quest-icon" src="${taskIcons[task.id] || "assets/guild-v2/icon-quest.webp"}" alt="">
                <div class="quest-title">
                  <h4>${esc(task.name)}</h4>
                  <small>${esc(task.goal)}</small>
                </div>
                <span class="quest-step">${task.claimed ? "✓" : `${task.progress}/${task.target}`}</span>
              </div>
              <div class="sf-bar ${state === "ready" ? "is-gold" : "is-cyan"}"><i style="width:${pct}%"></i></div>
              <div class="quest-rewards">
                <span class="loot-chip"><img src="assets/guild-v2/icon-guild-coin.webp" alt="">+${task.coins}</span>
                <span class="loot-chip is-xp">母港经验 +${task.xp}</span>
              </div>
              ${fleetButton(
                task.claimed ? "今日已领" : task.can_claim ? (task.id === "checkin" ? "签到领取" : "领取贡献") : "未达成",
                task.id === "checkin" ? "checkin" : "activityClaim",
                task.id,
                !task.can_claim,
                task.can_claim ? "gold" : "muted"
              )}
            </article>
          `;
        }).join("")}
      </div>
    </section>

    ${fleetGuildTree(guild)}
    <section class="sf-card">
      <header class="sf-card-head">
        <div>
          <span class="sf-kicker">WEEKLY ALLIANCE GOALS · ${esc(activity.week)}</span>
          <h3>全会协力周目标</h3>
        </div>
        <span class="sf-muted-pill">全会达标自动加经验 · 参与成员皆可领奖</span>
      </header>
      <div class="weekly-mission-grid">
        ${activity.missions.map(task => {
          const pct = Math.min(100, Math.round(100 * task.progress / Math.max(1, task.target)));
          const state = task.claimed ? "claimed" : task.can_claim ? "ready" : "pending";
          return `
            <article class="mission-card state-${state}">
              <div class="mission-top">
                <div>
                  <span class="sf-kicker">进度 ${task.progress} / ${task.target}</span>
                  <h4>${esc(task.name)}</h4>
                </div>
                <span class="loot-chip is-xp">经验 +${task.xp}</span>
              </div>
              <div class="sf-bar is-gold"><i style="width:${pct}%"></i></div>
              <div class="mission-footer">
                ${fleetPrizes(task.resources, task.coins)}
                ${fleetButton(
                  task.claimed ? "本周已领" : task.can_claim ? "领取协力奖励" : activity.contribution ? "等待达标" : "参与后可领",
                  "missionClaim",
                  task.id,
                  !task.can_claim,
                  task.can_claim ? "gold" : "muted"
                )}
              </div>
            </article>
          `;
        }).join("")}
      </div>
    </section>

    <section class="sf-card compact-rules-strip">
      <div class="rules-strip-items">
        ${(activity.sources || []).map(s => `
          <div class="xp-source-pill">
            <strong>${esc(s.name)}</strong>
            <span>${esc(s.detail)}</span>
            <b>经验 +${s.xp}${s.coins ? ` · 公会币 +${s.coins}` : ""}</b>
          </div>
        `).join("")}
        <button type="button" class="sf-btn sf-btn-ghost" data-fleet-act="roadmap">查看 Lv.1–10 成长解锁路线 ↗</button>
      </div>
    </section>
  `;
}

function fleetFilterMembers(filter) {
  const root = document.getElementById("guild-members");
  const guild = Store.profile?.guild;
  if (!root || !guild) return;
  if (filter) fleetScreen.memberFilter = filter;
  const searchEl = document.getElementById("member-search");
  const sortEl = document.getElementById("member-sort");
  if (searchEl) fleetScreen.memberQuery = searchEl.value.trim().toLowerCase();
  if (sortEl) fleetScreen.memberSort = sortEl.value;

  const selected = fleetScreen.memberFilter || "all";
  const query = fleetScreen.memberQuery || "";
  const sort = fleetScreen.memberSort || "role";
  const rows = [...root.querySelectorAll("[data-member-row]")];
  const get = row => guild.members.find(m => m.user_id === Number(row.dataset.memberRow));
  const roles = { leader: 0, deputy: 1, elder: 2, member: 3 };

  rows.sort((a, b) => {
    const x = get(a), y = get(b);
    if (!x || !y) return 0;
    if (sort === "active") return Number(y.online) - Number(x.online) || (y.last_seen_at || 0) - (x.last_seen_at || 0);
    if (sort === "power") return (y.power || 0) - (x.power || 0);
    if (sort === "contribution") return (y.contribution || 0) - (x.contribution || 0);
    return (roles[x.role] ?? 3) - (roles[y.role] ?? 3) || (y.power || 0) - (x.power || 0);
  });

  let visible = 0;
  for (const row of rows) {
    const m = get(row);
    const hide = !m || !m.name.toLowerCase().includes(query) || (selected === "online" && !m.online);
    row.hidden = hide;
    if (!hide) visible++;
    root.append(row);
  }
  document.querySelectorAll("[data-member-filter]").forEach(b => {
    b.setAttribute("aria-pressed", String(b.dataset.memberFilter === selected));
  });
  const empty = document.querySelector("[data-member-empty]");
  if (empty) empty.hidden = visible > 0;
}

function fleetManageMember(id) {
  const guild=Store.profile?.guild,member=guild?.members.find(m=>m.user_id===id);
  if(!member||!guild.can_assign&&!member.can_kick)return;
  const epoch=Store.sessionEpoch,code=guild.code;
  showModal(`<h3>管理成员</h3><section class="guild-manage-panel"><p>${esc(member.name)} · ${esc(fleetRoleName(member.role))}</p><div class="guild-role-controls">${guild.can_assign&&id!==guild.leader_id?['deputy','elder','member'].map(role=>fleetButton(role==='member'?'设为成员':'任命'+fleetRoleName(role),'role',`${id}:${role}`,member.role===role)).join(''):''}</div>${member.can_kick?fleetButton('移出公会','kick',String(id)):''}<button type="button" class="sf-btn sf-btn-cyan" onclick="closeModal()">完成</button></section>`);
  document.querySelector('.guild-manage-panel').onclick=async event=>{
    if(epoch!==Store.sessionEpoch||Store.profile?.guild?.code!==code)return;
    const act=event.target.closest('[data-fleet-act]')?.dataset.fleetAct;
    if(!act)return;
    await fleetClick(event);
    if(act==='role'&&epoch===Store.sessionEpoch&&Store.profile?.guild?.code===code)fleetManageMember(id);
  };
}

function fleetCrew(guild) {
  if (!guild) return fleetNoGuild();
  const level = guild.level || 1;
  const members = guild.members || [];
  const online = members.filter(m => m.online);
  const harbor = guild.harbor;
  const counts = fleetCountClaimables(guild);
  const raidLeft = Math.max(0, (guild.attempt_limit || 2) - (guild.attempts_today || 0));
  const unlockedRaids = (guild.raid_stages || []).filter(s => s.unlocked).length;
  const xpPct = Math.min(100, Math.round(100 * (guild.xp || 0) / Math.max(1, guild.next_xp || guild.xp || 1)));
  const warView = typeof guildWarUI !== "undefined" && guildWarUI.epoch === Store.sessionEpoch ? guildWarUI.view : null;
  const warEntries = warView?.guild?.code === guild.code ? warView.entries.length : null;
  const supplyIcons = {
    charts: "assets/guild-v2/icon-supply-chart-reference.webp",
    lamps: "assets/guild-v2/icon-supply-lighthouse.webp",
    supplies: "assets/guild-v2/icon-supply-cargo.webp"
  };

  return `
    <section class="hero-stage hall-hero" style="--hero-art:url('${esc(new window.URL('assets/guild-v2/banner-crew-hall.webp', document.baseURI).href)}')">
      <div class="hero-overlay"></div>
      <div class="hall-hero-inner">
        <div class="hall-hero-left">
          <div class="hall-emblem-badge">
            <img src="assets/guild-v2/emblem-crest.webp" alt="">
            <span>Lv.${level}</span>
          </div>
          <div class="hall-title-block">
            <div class="hall-meta-chips">
              <span class="sf-kicker">STARFROST HARBOR</span>
              <button type="button" class="code-copy-chip" data-fleet-act="copy" data-value="${esc(guild.code)}" title="点击复制邀请码">
                邀请码 <b>${esc(guild.code)}</b> ⧉
              </button>
              <span class="role-chip role-${esc(guild.role || "member")}">${esc(fleetRoleName(guild.role))}</span>
            </div>
            <h1>${esc(guild.name)}</h1>
            <p class="hall-motto">星海为途，同伴为岸 · 当前 ${members.length}/${guild.member_limit || 30} 名船员，${online.length} 人在港</p>
            <div class="hall-xp-box">
              <div class="hall-xp-labels">
                <span>母港建设度 <b>Lv.${level}${guild.next_xp ? ` → Lv.${level + 1}` : " · 满级"}</b></span>
                <span><b>${fleetNumber(guild.xp)}</b> / ${fleetNumber(guild.next_xp || guild.xp)}</span>
              </div>
              <div class="sf-bar is-gold"><i style="width:${xpPct}%"></i></div>
              <div class="hall-xp-foot">
                <small>${guild.next_xp ? `再获 ${fleetNumber(Math.max(0, guild.next_xp - guild.xp))} 经验解锁下一阶副本与 +5 船员席位` : "母港已满级，全部十阶讨伐开放"}</small>
                <button type="button" class="sf-link-btn" data-fleet-act="roadmap">查看 Lv.1–10 路线 ↗</button>
              </div>
            </div>
          </div>
        </div>

        <div class="hall-hero-right">
          ${counts.total > 0 ? `
            <button type="button" class="hero-claim-banner" data-fleet-act="claimAll">
              <span class="hero-claim-glow"></span>
              <img src="assets/guild-v2/icon-chest-closed.webp" alt="">
              <div>
                <small>待收港务福利</small>
                <strong>一键收妥 ${counts.total} 项奖励</strong>
              </div>
              <em>领取 →</em>
            </button>
          ` : `
            <div class="hero-claim-done">
              <span>✦</span>
              <div><strong>今日可领福利已全部收妥</strong><small>继续推进讨伐或前往商店兑换物资</small></div>
            </div>
          `}

          <div class="hero-portals">
            <button type="button" class="portal-tile is-war" data-nav="page-guildwar">
              <img src="assets/guild-v2/icon-war.webp" alt="">
              <div>
                <small>周一 20:00 开战</small>
                <strong>群岛公会战</strong>
                <em>${warEntries === null ? "进入战备大厅" : `已集结 ${warEntries} 支小队`}</em>
              </div>
              <span class="portal-arrow">→</span>
            </button>
            <button type="button" class="portal-tile is-raid" data-fleet-act="tab" data-value="raid">
              <img src="assets/guild-v2/icon-raid.webp" alt="">
              <div>
                <small>十阶深海首领</small>
                <strong>协力讨伐</strong>
                <em>剩 ${raidLeft}/${guild.attempt_limit || 2} 次 · 开 ${unlockedRaids} 关</em>
              </div>
              <span class="portal-arrow">→</span>
            </button>
          </div>
        </div>
      </div>
    </section>

    <div class="bento-two-col">
      <div class="bento-main">
        ${harbor ? `
          <section class="sf-card harbor-build-card">
            <header class="sf-card-head">
              <div>
                <span class="sf-kicker">HARBOR CO-CONSTRUCTION</span>
                <h3>母港共建 · 三工位交付</h3>
              </div>
              <span class="sf-status-pill ${harbor.supplied ? "is-done" : "is-ready"}">
                ${harbor.supplied ? "✓ 今日已交付" : "今日任选 1 项 · 经验+40 公会币+35"}
              </span>
            </header>

            <div class="supply-lane-grid">
              ${harbor.lines.map((line, index) => {
                const pct = Math.min(100, Math.round(100 * line.done / Math.max(1, harbor.line_limit)));
                return `
                  <article class="supply-lane-card ${line.eligible ? "is-ready" : "is-done"}">
                    <div class="supply-lane-top">
                      <img src="${supplyIcons[line.id] || "assets/guild-v2/icon-supply-cargo.webp"}" alt="" class="supply-lane-art">
                      <span class="supply-slot-tag">工位 0${index + 1}</span>
                    </div>
                    <h4>${esc(line.name)}</h4>
                    <div class="supply-progress-meta">
                      <span>周进度</span>
                      <b>${fleetNumber(line.done)} / ${fleetNumber(harbor.line_limit)}</b>
                    </div>
                    <div class="sf-bar is-cyan"><i style="width:${pct}%"></i></div>
                    <div class="supply-cost-row">
                      <small>消耗：<b>${esc(line.cost)}</b></small>
                    </div>
                    ${fleetButton(
                      harbor.supplied ? "今日已完成" : `交付 · ${line.cost}`,
                      "supply",
                      line.id,
                      !line.eligible,
                      line.eligible ? "cyan" : "muted"
                    )}
                  </article>
                `;
              }).join("")}
            </div>

            <div class="milestone-block">
              <div class="milestone-head">
                <div>
                  <h4>共建里程宝箱</h4>
                  <small>三工位同时达标即解锁，本周已交付 ${fleetNumber(harbor.my_cargo)} 次可直接领取</small>
                </div>
                <span class="milestone-min-pill">当前最低工位 ${Math.min(...harbor.lines.map(l => l.done))} 份</span>
              </div>
              <div class="milestone-grid" role="group" aria-label="共建里程宝箱">
                ${(harbor.beacons || []).map(fleetBeaconCard).join("")}
              </div>
            </div>
          </section>
        ` : ""}

        <div class="quick-strip-grid">
          <button type="button" class="quick-strip-card" data-fleet-act="tab" data-value="growth">
            <img src="assets/guild-v2/icon-quest.webp" alt="">
            <div>
              <strong>每日成长${guild.activity?.tree ? "与公会树" : "与周目标"}</strong>
              <small>${counts.growth > 0 ? `有 ${counts.growth} 项任务奖励可领取` : "查看每日签到与全会协力进度"}</small>
            </div>
            <span>前往 →</span>
          </button>
          <button type="button" class="quick-strip-card" data-fleet-act="tab" data-value="shop">
            <img src="assets/guild-v2/icon-shop.webp" alt="">
            <div>
              <strong>星港军需补给商店</strong>
              <small>持有 ${fleetNumber(guild.coins)} 公会币 · 每日三轮补货</small>
            </div>
            <span>前往 →</span>
          </button>
        </div>
      </div>

      <aside class="bento-side">
        ${fleetNotice(guild)}

        <section class="sf-card online-crew-card">
          <header class="sf-card-head">
            <div>
              <span class="sf-kicker">AT THE PIER</span>
              <h3>此刻在港伙伴</h3>
            </div>
            <span class="sf-online-pill"><i></i>${online.length} 人在线</span>
          </header>
          <div class="mini-crew-list">
            ${online.slice(0, 5).map(m => `
              <div class="mini-crew-row">
                <div class="crew-avatar-ring is-online">
                  <img src="${esc(fleetMemberAvatar(m))}" alt="">
                </div>
                <div class="mini-crew-info">
                  <strong>${esc(m.name)}${m.user_id === Store.profile.user_id ? ' <em class="me-tag">我</em>' : ""}</strong>
                  <small>${esc(fleetRoleName(m.role))} · ${esc(fleetPresenceLabel(m, guild.server_now))}</small>
                </div>
                <span class="role-chip role-${esc(m.role || "member")}">${esc(fleetRoleName(m.role))}</span>
              </div>
            `).join("") || `<p class="sf-empty-note">伙伴们正在外海巡航，稍后归港。</p>`}
          </div>
          <button type="button" class="sf-btn sf-btn-ghost sf-btn-full" data-fleet-act="tab" data-value="members">
            查看全部 ${members.length} 名船员名册 →
          </button>
        </section>

        <section class="sf-card invite-mini-card">
          <span class="sf-kicker">RECRUITMENT</span>
          <h3>为新伙伴留一座灯塔</h3>
          <p class="sf-desc">当前状态：<b>${guild.listed ? "公开招募中" : "仅凭邀请码加入"}</b></p>
          <div class="invite-mini-actions">
            ${fleetButton(`复制 ${guild.code}`, "copy", guild.code, false, "gold")}
            ${guild.can_manage ? fleetButton(guild.listed ? "暂停公开" : "开启公开", "listing", guild.listed ? "off" : "on", false, "ghost") : fleetButton("招募航录", "tab", "directory", false, "ghost")}
          </div>
        </section>
      </aside>
    </div>
  `;
}
function fleetSelectedRaid(guild) {
  const owner = `${Store.sessionEpoch}:${guild.code || guild.leader_id}`;
  if (fleetScreen.raidOwner !== owner) { fleetScreen.raidOwner=owner; fleetScreen.raidStage=0; }
  const stages = guild.raid_stages || [];
  const selected = stages.find(stage=>stage.stage===fleetScreen.raidStage) || stages.find(stage=>stage.active) || stages.find(stage=>stage.unlocked&&!stage.cleared) || stages[0];
  fleetScreen.raidStage = selected?.stage || 0;
  return selected;
}
function fleetRaidCanAttack(guild, stage) {
  return Boolean(stage?.unlocked && !stage.cleared && (guild.attempts_today || 0) < (guild.attempt_limit || 2) && SAVE.stamina >= 10 && SAVE.squad?.length);
}
function fleetRaidAfflictions(stage) {
  const labels = {silence:"禁魔",armor_break:"破甲",slow:"迟滞",venom:"侵蚀"};
  return (stage.afflictions || []).map(id=>labels[id] ? `<span data-guild-affliction="${id}">${labels[id]}</span>` : "").join("");
}
function fleetRaid(guild) {
  if (!guild) return fleetNoGuild();
  const stages = guild.raid_stages || [];
  const active = fleetSelectedRaid(guild);
  const attempts = guild.attempts_today || 0;
  const limit = guild.attempt_limit || 2;
  const remaining = Math.max(0, limit - attempts);
  if (!active) return `<section class="sf-card"><p class="sf-empty-note">副本资料正在同步，请刷新。</p></section>`;

  const canAttack = fleetRaidCanAttack(guild, active);
  const canSweep = canAttack && remaining > 1 && SAVE.stamina >= 20;
  const ranking = active.damage_ranking || (guild.raid_damage_ranking?.stage === active.stage ? guild.raid_damage_ranking.entries : []) || [];
  const mine = ranking.find(e => e.user_id === Store.profile.user_id);
  const totalDmg = ranking.reduce((n, e) => n + e.damage, 0);
  const hpPct = Math.max(0, Math.min(100, (100 * active.hp) / Math.max(1, active.max_hp)));
  const dealtPct = (100 - hpPct).toFixed(1);
  const backdrop = fleetRaidStageBackdrop(active.stage);

  const btnLabel = active.cleared
    ? "本周已讨伐通关"
    : !active.unlocked
      ? `公会 Lv.${active.required_level} 解锁`
      : attempts >= limit
        ? "今日挑战次数已用完"
        : !SAVE.squad?.length
          ? "请先配置出战编队"
          : SAVE.stamina < 10
            ? "体力不足 (需 10)"
            : "单次讨伐 · 10 体力";

  return `
    <section class="hero-stage raid-boss-stage" data-guild-raid-focus="${active.stage}" style="--hero-art:url('${backdrop}')">
      <div class="raid-stage-scrim"></div>
      <div class="raid-stage-inner">
        <div class="raid-stage-top">
          <div class="raid-stage-badges">
            <span class="sf-stage-tag">第 ${String(active.required_level).padStart(2, "0")} 阶讨伐</span>
            <span class="sf-lv-pill">公会 Lv.${active.required_level} 开放</span>
            <span class="sf-muted-pill">${esc(guild.boss_week)} · 周一 00:00 重置</span>
            ${fleetRaidAfflictions(active)}
          </div>
          <div class="raid-crystals" title="今日剩余挑战次数">
            <span>今日讨伐晶体</span>
            <div class="crystal-dots">
              ${Array.from({ length: limit }, (_, i) => `<i class="${i < remaining ? "is-lit" : "is-spent"}">✦</i>`).join("")}
            </div>
            <b>${remaining} / ${limit}</b>
          </div>
        </div>

        <div class="raid-boss-center">
          <div class="raid-boss-headline">
            <h2>${esc(active.name)}</h2>
            <p>${esc(active.description || "全体船员协力削减首领生命，自动战斗 20 回合，本周伤害持续保留。")}</p>
          </div>

          <div class="boss-hp-panel">
            <div class="boss-hp-meta">
              <span class="boss-hp-label">首领剩余生命</span>
              <strong class="boss-hp-numbers">${fleetNumber(active.hp)} <small>/ ${fleetNumber(active.max_hp)}</small></strong>
              <span class="boss-hp-pct">已削减 ${dealtPct}%</span>
            </div>
            <div class="boss-hp-track">
              <div class="boss-hp-fill" style="width:${hpPct.toFixed(2)}%"></div>
            </div>
          </div>
        </div>

        <div class="raid-stage-bottom">
          <div class="raid-kpi-strip">
            <div><small>我的本周伤害</small><b>${fleetNumber(guild.my_damage || 0)}</b></div>
            <div><small>本首领排名</small><b>${mine?.rank ? `第 ${mine.rank} 名` : "未上榜"}</b></div>
            <div><small>参战船员</small><b>${ranking.length} 人</b></div>
            <div><small>单次参战收益</small><b>${Store.profile?.market?.guild ? `公会币 ${fleetNumber(Store.profile.market.guild.raid)}、公会经验 ${fleetNumber(Store.profile.market.guild.raid_xp)}、研训墨 ${fleetNumber(Store.profile.market.guild.raid_ink)}` : "以讨伐结算为准"}</b></div>
          </div>

          <div class="raid-cta-group">
            ${fleetButton(btnLabel, "attack", String(active.stage), !canAttack, canAttack ? "gold" : "muted")}
            ${canSweep ? `<button type="button" class="sf-btn sf-btn-cyan" data-fleet-act="sweep" data-value="${active.stage}">⚡ 连战剩余 ${remaining} 次</button>` : ""}
          </div>
        </div>

        <div class="raid-firstclear-bar">
          <div class="firstclear-left">
            <span class="sf-kicker">FIRST CLEAR BOUNTY</span>
            <strong>本周阶段首通赏金</strong>
          </div>
          ${fleetPrizes(active.resources || active.rewards, active.coins)}
          ${fleetButton(
            active.claimed ? "✓ 本周已领" : active.can_claim ? "✦ 领取首通赏金" : !active.participated ? "参战通关可领" : "等待击破",
            "bossClaim",
            String(active.stage),
            !active.can_claim,
            active.can_claim ? "gold" : "ghost"
          )}
        </div>
      </div>
    </section>

    <div class="raid-lower-grid">
      <section class="sf-card raid-catalog-panel">
        <header class="sf-card-head">
          <div>
            <span class="sf-kicker">TEN-TIER EXPEDITION</span>
            <h3>十阶深海首领星图</h3>
          </div>
          <span class="sf-muted-pill">已开放 ${stages.filter(e => e.unlocked).length} / ${stages.length} 关 · 点击卡片切换</span>
        </header>
        <div class="raid-stage-grid">
          ${stages.map(e => {
            const pct = Math.max(0, Math.min(100, Math.round(100 * e.hp / Math.max(1, e.max_hp))));
            const isActive = e.stage === active.stage;
            const thumb = fleetRaidStageBackdrop(e.stage);
            return `
              <button type="button"
                data-guild-raid-stage="${e.stage}"
                data-fleet-act="raidSelect"
                data-value="${e.stage}"
                class="raid-stage-card ${isActive ? "is-active" : ""} ${!e.unlocked ? "is-locked" : ""} ${e.cleared ? "is-cleared" : ""}"
                style="--stage-thumb:url('${thumb}')">
                <div class="raid-card-bg"></div>
                <div class="raid-card-content">
                  <div class="raid-card-top">
                    <span class="raid-card-num">${String(e.required_level).padStart(2, "0")}</span>
                    <span class="raid-card-state">${e.can_claim ? "✦ 首通奖励待领取" : e.cleared ? "已通关" : e.unlocked ? (isActive ? "当前选定" : "可讨伐") : `Lv.${e.required_level} 解锁`}</span>
                  </div>
                  <h4>${esc(e.name)}</h4>
                  <div class="sf-bar is-crimson"><i style="width:${pct}%"></i></div>
                  <small>${fleetNumber(e.hp)} / ${fleetNumber(e.max_hp)}</small>
                </div>
              </button>
            `;
          }).join("")}
        </div>
      </section>

      <aside class="sf-card raid-rank-panel guild-damage-board" data-guild-raid-rank="${active.stage}">
        <header class="sf-card-head">
          <div>
            <span class="sf-kicker">DAMAGE LEADERBOARD</span>
            <h3>${esc(active.name)} · 伤害榜</h3>
          </div>
          <span class="sf-muted-pill">总伤害 ${fleetNumber(totalDmg)}</span>
        </header>
        <p class="sf-desc">统计本副本实际伤害，含本周已离会成员；每周一 00:00（北京时间）随副本重置。</p>
        <ol class="damage-rank-list">
          ${ranking.map((e, n) => {
            const pct = Math.round(100 * e.damage / Math.max(1, ranking[0]?.damage || 1));
            const share = totalDmg ? ((e.damage / totalDmg) * 100).toFixed(1) : "0.0";
            return `
              <li class="damage-rank-row rank-pos-${n + 1} ${e.user_id === Store.profile.user_id ? "is-mine" : ""}">
                <span class="rank-medal">${e.rank || n + 1}</span>
                <div class="crew-avatar-ring is-sm">
                  <img src="${esc(fleetMemberAvatar(e))}" alt="">
                </div>
                <div class="rank-detail">
                  <div class="rank-name-row">
                    <b>${esc(e.name)}${e.user_id === Store.profile.user_id ? ' <em class="me-tag">我</em>' : ""}</b>
                    <strong>${fleetNumber(e.damage)}</strong>
                  </div>
                  <div class="sf-bar is-gold is-thin"><i style="width:${pct}%"></i></div>
                  <div class="rank-sub-row">
                    <small>${e.attempts || 0} 次出击${e.member === false ? " · 已离会" : ""}</small>
                    <small>${share}%</small>
                  </div>
                </div>
              </li>
            `;
          }).join("") || `<li class="sf-empty-note">本首领尚无讨伐记录，率先发起第一击吧！</li>`}
        </ol>
      </aside>
    </div>
  `;
}
function fleetShop(guild) {
  if (!guild) return fleetNoGuild();
  const items = guild.shop || [];
  return `
    <section class="hero-stage shop-hero" style="--hero-art:url('assets/guild-v2/banner-shop.webp')">
      <div class="hero-overlay"></div>
      <div class="shop-hero-inner">
        <div>
          <span class="sf-kicker">HARBOR QUARTERMASTER · 每日三轮补给</span>
          <h2>星港军需补给站</h2>
          <p>用每日协力与首领讨伐积累的公会币兑换核心养成材料。支持一键批量兑换，物资直入个人仓库，换会不重置限购。</p>
        </div>
        <div class="shop-wallet-showcase">
          <img src="assets/guild-v2/icon-guild-coin.webp" alt="">
          <div>
            <small>可用公会币</small>
            <strong>${fleetNumber(guild.coins)}</strong>
          </div>
        </div>
      </div>
    </section>

    <section class="shop-shelf-grid">
      ${items.map(item => {
        const meta = fleetItemMeta(item.resource);
        const quality = meta.quality || "blue";
        const maxAfford = Math.floor(guild.coins / Math.max(1, item.cost));
        const maxBuy = Math.max(1, Math.min(item.remaining || 0, Math.max(1, maxAfford)));
        const savedQty = Number(fleetScreen.shopQty[item.id]) || 1;
        const qty = item.remaining > 0 ? Math.max(1, Math.min(savedQty, item.remaining)) : 1;
        fleetScreen.shopQty[item.id] = qty;
        const totalCost = item.cost * qty;
        const soldOut = item.remaining <= 0;
        const canBuy = Boolean(item.unlocked && item.can_buy && !soldOut && guild.coins >= totalCost);

        return `
          <article class="sf-card shop-item-card q-${esc(quality)} ${soldOut ? "is-soldout" : ""}">
            <div class="shop-item-head">
              <span class="shop-lv-tag">公会 Lv.${item.level}</span>
              <span class="shop-stock-pill ${soldOut ? "is-empty" : ""}">本期剩 ${item.remaining}/${item.limit}</span>
            </div>

            <div class="shop-item-body">
              <div class="shop-icon-pedestal">
                ${fleetPrizeIcon(item.resource, "is-lg")}
                <span class="shop-bundle-tag">×${item.amount}</span>
              </div>
              <div class="shop-item-info">
                <h4>${esc(item.name)}</h4>
                <p class="shop-item-use">${esc(meta.use || `每份含 ${fleetResourceName(item.resource)} ×${item.amount}`)}</p>
              </div>
            </div>

            <div class="shop-buy-panel">
              <div class="qty-stepper" aria-label="兑换份数">
                <button type="button" class="qty-btn" data-fleet-act="shopQty" data-value="${esc(item.id)}:-1" ${soldOut || qty <= 1 ? "disabled" : ""}>−</button>
                <span class="qty-val">${qty} 份</span>
                <button type="button" class="qty-btn" data-fleet-act="shopQty" data-value="${esc(item.id)}:+1" ${soldOut || qty >= item.remaining ? "disabled" : ""}>+</button>
                <button type="button" class="qty-max" data-fleet-act="shopQtyMax" data-value="${esc(item.id)}:${maxBuy}" ${soldOut || maxAfford < 1 ? "disabled" : ""}>MAX</button>
              </div>
              <button type="button"
                class="sf-btn ${canBuy ? "sf-btn-gold" : "sf-btn-muted"} shop-buy-btn"
                data-fleet-act="shop"
                data-value="${esc(item.id)}"
                ${canBuy ? "" : "disabled"}>
                ${!item.unlocked
                  ? `Lv.${item.level} 解锁`
                  : soldOut
                    ? "本期已售罄"
                    : guild.coins < totalCost
                      ? `公会币不足 (${fleetNumber(totalCost)})`
                      : `<img src="assets/guild-v2/icon-guild-coin.webp" alt=""> 兑换 ×${item.amount * qty} · ${fleetNumber(totalCost)}`}
              </button>
            </div>
          </article>
        `;
      }).join("")}
    </section>
  `;
}
function fleetPresenceLabel(member, now) {
  if(member.online) return '在线';
  if(!Number.isFinite(member.last_seen_at) || member.last_seen_at<=0 || !Number.isFinite(now)) return '暂无记录';
  const seconds=Math.max(0,Math.floor((now-member.last_seen_at)/1000));
  if(seconds<60)return '刚刚';
  if(seconds<3600)return `${Math.floor(seconds/60)} 分钟前`;
  if(seconds<86400)return `${Math.floor(seconds/3600)} 小时前`;
  return `${Math.floor(seconds/86400)} 天前`;
}
function fleetNotice(guild) {
  const n = guild.notice;
  const updated = n?.updated_at
    ? new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short" }).format(n.updated_at)
    : "";
  const isLong = (n?.text || "").length > 68;
  return `
    <section class="sf-card notice-plaque guild-notice">
      <header class="sf-card-head">
        <div class="head-with-art">
          <img class="head-art-icon" src="assets/guild-v2/icon-notice.webp" alt="">
          <div>
            <span class="sf-kicker">HARBOR BULLETIN</span>
            <h3>港务公告</h3>
          </div>
        </div>
        ${fleetCanReview(guild) ? fleetButton(n?.text ? "编辑" : "发布", "notice", "", false, "ghost") : ""}
      </header>
      <div class="notice-scroll-body">
        <p id="guild-announcement-text" class="announcement-text guild-notice-text">${esc(n?.text || "暂无公会公告，会长、副会长或长老可发布出航安排。")}</p>
        ${isLong ? `<button type="button" class="sf-link-btn" data-fleet-act="noticeExpand" aria-controls="guild-announcement-text" aria-expanded="false">展开全文 ↓</button>` : ""}
      </div>
      <footer class="notice-footer">
        <span class="notice-sig">✦ ${n ? `${esc(n.editor_name)} · ${esc(fleetRoleName(n.editor_role))}` : "星霜母港"}</span>
        <small>${updated ? `${esc(updated)} 更新` : "欢迎归港"}</small>
      </footer>
    </section>
  `;
}
async function refreshFleetPresence() {
  const epoch=Store.sessionEpoch, request=fleetScreen.request, previousGuild=Store.profile?.guild;
  if(!await Store.refresh() || !fleetCurrent(request,epoch)) return;
  const guild=Store.profile?.guild;
  if (!previousGuild && guild) { fleetScreen.tab='crew'; return fleetLoad(); }
  if(!guild)return fleetLoad();
  const nodes=[...document.querySelectorAll('[data-member-presence]')];
  const admissionChanged = previousGuild.role !== guild.role || previousGuild.manual_approval !== guild.manual_approval ||
    JSON.stringify(previousGuild.applicants) !== JSON.stringify(guild.applicants);
  if(nodes.length && (admissionChanged || nodes.length!==guild.members.length || nodes.some(node=>!guild.members.some(m=>String(m.user_id)===node.dataset.memberPresence)))) {
    const pane=document.getElementById('fleet-pane'), viewport=pane.closest('.guild-viewport')||pane, scroll=viewport.scrollTop;
    pane.innerHTML=fleetMembers(guild);fleetFilterMembers();viewport.scrollTop=scroll;
  } else for(const node of nodes) {
    const member=guild.members.find(m=>String(m.user_id)===node.dataset.memberPresence);
    if(member) {
      node.textContent=fleetPresenceLabel(member,guild.server_now);
      node.classList.toggle('is-online', !!member.online);
      const row=node.closest('[data-member-row]');
      if(row) {
        const stats=row.querySelector('.crew-card-stats');
        stats.innerHTML=fleetMemberStats(member,guild);
        const ring=row.querySelector('.crew-avatar-ring'), image=ring.querySelector('img'), portrait=fleetMemberAvatar(member);
        ring.classList.toggle('is-online', !!member.online);
        ring.classList.toggle('is-offline', !member.online);
        if(image.getAttribute('src')!==portrait) image.src=portrait;
      }
    }
  }
  if(nodes.length) fleetFilterMembers();
  const notice=document.querySelector('#fleet-pane .guild-notice');
  if(notice && !notice.querySelector('[aria-expanded="true"]'))notice.outerHTML=fleetNotice(guild);
  renderGuildChrome();
}
function openGuildNotice() {
  const guild=Store.profile?.guild;
  if(!Store.ready() || !fleetCanReview(guild) || document.getElementById('guild-notice-editor'))return;
  const epoch=Store.sessionEpoch, code=guild.code;
  let version=guild.notice?.version||0, original=guild.notice?.text||'', busy=false;
  const dialog=document.createElement('dialog');dialog.id='guild-notice-editor';dialog.className='guild-notice-editor guild-dialog';dialog.setAttribute('aria-labelledby','guild-editor-heading');
  dialog.innerHTML='<form><header class="sf-dialog-head"><div><span class="sf-kicker">A LETTER TO THE CREW</span><h2 id="guild-editor-heading">编辑公会公告</h2></div></header><p class="sf-desc">将活动安排与想说的话，留给每一位归港的伙伴。</p><label class="sf-field-label" for="guild-notice-input">公告内容</label><textarea class="sf-textarea" id="guild-notice-input" rows="8" aria-describedby="guild-notice-count"></textarea><p id="guild-notice-count"></p><p data-notice-status role="status"></p><section data-notice-conflict hidden><h4>最新公告</h4><p class="guild-notice-text"></p><button type="button" class="sf-btn sf-btn-cyan" data-notice-review>已查看，继续提交我的草稿</button></section><div class="fleet-actions"><button type="button" class="sf-btn sf-btn-cyan" data-notice-clear>清空公告</button><button type="button" class="sf-btn sf-btn-cyan" data-notice-cancel>取消</button><button class="sf-btn sf-btn-cyan" type="submit">保存</button></div></form>';
  (document.getElementById('page-fleet')||document.body).append(dialog);
  const text=dialog.querySelector('textarea'), count=dialog.querySelector('#guild-notice-count'), status=dialog.querySelector('[data-notice-status]'), conflict=dialog.querySelector('[data-notice-conflict]'), save=dialog.querySelector('[type=submit]');
  text.value=original;
  function updateCount(){const n=Array.from(text.value).length;count.textContent=`${n} / 500 个字符（按 Unicode 码点计数）`;save.disabled=busy||n>500||!text.value.trim()||!conflict.hidden;}
  function close(){if(busy)return;if(text.value!==original&&!window.confirm('公告尚未保存，确定放弃修改？'))return;dialog.close();dialog.remove();}
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.querySelector('[data-notice-cancel]').onclick=close;text.oninput=updateCount;
  async function submit(clear=false) {
    if(busy||epoch!==Store.sessionEpoch||!Store.ready()||code!==Store.profile?.guild?.code)return;
    if(!fleetCanReview(Store.profile.guild)){status.textContent='你的公会职务已变更，暂时无法编辑公告';return;}
    if(!clear&&(!text.value.trim()||Array.from(text.value).length>500))return;
    busy=true;updateCount();status.textContent='正在保存…';
    try {
      const fields={item_id:clear?'':text.value,count:version};if(clear)fields.enabled=true;
      const result=await Store.mutate('guild_notice',fields);
      if(epoch!==Store.sessionEpoch){dialog.close();dialog.remove();return;}
      if(result){dialog.close();dialog.remove();toast('公会公告已更新');await fleetLoad(result.guild === undefined);return;}
      status.textContent='保存未完成，本次输入已保留。';
      if(await Store.refresh({ force: true })) {
        const latest=Store.profile?.guild;
        if(latest?.code!==code||!fleetCanReview(latest)){status.textContent='你的公会职务已变更，暂时无法编辑公告';return;}
        if((latest.notice?.version||0)!==version){
          conflict.hidden=false;conflict.querySelector('p').textContent=latest.notice?.text||'暂无公会公告';
          status.textContent='公告已更新，请查看最新内容后再保存。';
          dialog.querySelector('[data-notice-review]').onclick=()=>{version=latest.notice?.version||0;conflict.hidden=true;status.textContent='已采用最新版本，请检查草稿后保存。';updateCount();};
        }
      }
    } finally {busy=false;if(dialog.isConnected)updateCount();}
  }
  dialog.querySelector('form').onsubmit=event=>{event.preventDefault();submit();};
  dialog.querySelector('[data-notice-clear]').onclick=()=>{if(!busy&&window.confirm('确定清空当前公会公告？'))submit(true);};
  updateCount();dialog.showModal();text.focus();
}

function fleetMemberStats(member,guild) {
  const contribution=member.contribution ?? (member.user_id===Store.profile.user_id ? guild.activity?.contribution : null);
  return `<div class="stat-pill"><small>船长等级</small><b>${Number.isFinite(member.level) ? `Lv.${member.level}` : '—'}</b></div>
    <div class="stat-pill"><small>舰队战力</small><b>${Number.isFinite(member.power) ? fleetNumber(member.power) : '—'}</b></div>
    <div class="stat-pill"><small>本周贡献</small><b>${Number.isFinite(contribution) ? fleetNumber(contribution) : '—'}</b></div>`;
}

function fleetCanReview(guild) {
  return guild?.can_review ?? guild?.can_manage ?? false;
}

function fleetAdmission(guild) {
  const leader = guild.leader_id === Store.profile.user_id;
  if (!fleetCanReview(guild)) return '';
  const manual = guild.manual_approval, pending = guild.applicants || [];
  const full = guild.members.length >= guild.member_limit;
  return `<section class="sf-card guild-admission">
    <div class="admission-row"><div><span class="sf-kicker">入会审批 · ${esc(fleetRoleName(guild.role))}</span>
      <h3>${manual ? '手动审批' : '自动审批'}${pending.length ? ` · ${pending.length} 人待审核` : ''}</h3>
      <p class="sf-desc">${manual ? '招募航录和邀请码均需会长、副会长或长老审核。' : '新申请自动入会。切换前提交的申请仍由管理成员审核。'}</p></div>
      <div class="fleet-actions">${fleetButton('刷新','refresh','',false,'ghost')}${leader ? fleetButton(manual ? '切换为自动审批' : '切换为手动审批','approval',manual ? 'auto' : 'manual',false,'cyan') : ''}</div>
    </div>
    ${pending.map(a=>`<div class="admission-row applicant"><strong>${esc(a.name)}</strong><div class="fleet-actions">${fleetButton('拒绝','decline',a.id,false,'ghost')}${fleetButton(full ? '已满员' : '同意','approve',a.id,full,'gold')}</div></div>`).join('')}
  </section>`;
}

function fleetMembers(guild) {
  if (!guild) return fleetNoGuild();
  const members = guild.members || [];
  const onlineCount = members.filter(m => m.online).length;
  const leader = Store.profile.user_id === guild.leader_id;
  const occPct = Math.min(100, Math.round(100 * members.length / Math.max(1, guild.member_limit || 30)));
  const roles = { leader: 0, deputy: 1, elder: 2, member: 3 };
  const sorted = [...members].sort((a, b) => {
    if (fleetScreen.memberSort === "active") return Number(b.online) - Number(a.online) || (b.last_seen_at || 0) - (a.last_seen_at || 0);
    if (fleetScreen.memberSort === "power") return (b.power || 0) - (a.power || 0);
    if (fleetScreen.memberSort === "contribution") return (b.contribution || 0) - (a.contribution || 0);
    return (roles[a.role] ?? 3) - (roles[b.role] ?? 3) || (b.power || 0) - (a.power || 0);
  });

  return `
    <section class="subpage-banner members-banner">
      <div class="subpage-banner-left">
        <span class="sf-kicker">CREW ROSTER · ${esc(guild.name)}</span>
        <h2>同航船员名册 <span class="banner-count">${members.length} / ${guild.member_limit || 30}</span></h2>
        <div class="roster-cap-bar">
          <div class="sf-bar is-cyan"><i style="width:${occPct}%"></i></div>
          <small>${onlineCount} 位伙伴此刻在港 · 副会长限 2 位、长老限 4 位</small>
        </div>
      </div>
      <div class="subpage-banner-right">
        ${fleetButton(`复制邀请码 ${guild.code}`, "copy", guild.code, false, "gold")}
        ${guild.can_manage ? fleetButton(guild.listed ? "招募中 · 点击关闭" : "已关闭 · 开启招募", "listing", guild.listed ? "off" : "on", false, "ghost") : ""}
        <button type="button" class="sf-btn sf-btn-danger-ghost" data-fleet-act="confirmLeave" ${leader && members.length > 1 ? 'title="会长需先移交或仅剩 1 人时方可退出"' : ""}>退出公会</button>
      </div>
    </section>

    ${fleetAdmission(guild)}
    <section class="roster-toolbar">
      <div class="roster-filter-pills" role="group" aria-label="成员筛选">
        <button type="button" class="filter-pill" onclick="fleetFilterMembers('all')" data-member-filter="all" aria-pressed="${fleetScreen.memberFilter !== "online"}">全部船员 ${members.length}</button>
        <button type="button" class="filter-pill" onclick="fleetFilterMembers('online')" data-member-filter="online" aria-pressed="${fleetScreen.memberFilter === "online"}">此刻在线 ${onlineCount}</button>
      </div>
      <div class="roster-search-sort">
        <input type="search" id="member-search" class="sf-input is-sm" aria-label="搜索船员名称" placeholder="搜索船员昵称…" value="${esc(fleetScreen.memberQuery)}" oninput="fleetFilterMembers()">
        <select id="member-sort" class="sf-select" aria-label="成员排序" onchange="fleetFilterMembers()">
          <option value="role" ${fleetScreen.memberSort === "role" ? "selected" : ""}>按职位排序</option>
          ${members.some(m=>Number.isFinite(m.power)) ? `<option value="power" ${fleetScreen.memberSort === "power" ? "selected" : ""}>按战力排序</option>` : ""}
          ${members.some(m=>Number.isFinite(m.contribution)) ? `<option value="contribution" ${fleetScreen.memberSort === "contribution" ? "selected" : ""}>按贡献排序</option>` : ""}
          <option value="active" ${fleetScreen.memberSort === "active" ? "selected" : ""}>按最近活跃</option>
        </select>
      </div>
    </section>

    <div id="guild-members" class="crew-card-grid" role="list">
      ${sorted.map(m => {
        const canManage = (guild.can_assign && m.user_id !== guild.leader_id) || m.can_kick;
        const isMe = m.user_id === Store.profile.user_id;
        return `
          <article class="sf-card crew-member-card role-border-${esc(m.role || "member")} ${isMe ? "is-me" : ""}" role="listitem" data-member-row="${m.user_id}">
            <div class="crew-card-avatar">
              <div class="crew-avatar-ring is-lg ${m.online ? "is-online" : "is-offline"}">
                <img src="${esc(fleetMemberAvatar(m))}" alt="">
              </div>
              <span class="presence-dot-label ${m.online ? "is-online" : ""}" data-member-presence="${m.user_id}">${esc(fleetPresenceLabel(m, guild.server_now))}</span>
            </div>

            <div class="crew-card-main">
              <div class="crew-card-head">
                <h4>${esc(m.name)}${isMe ? ' <em class="me-tag">我</em>' : ""}</h4>
                <span class="role-chip role-${esc(m.role || "member")}">${esc(fleetRoleName(m.role))}</span>
              </div>
              <div class="crew-card-stats">${fleetMemberStats(m,guild)}</div>
            </div>

            <div class="crew-card-act">
              ${canManage ? fleetButton("任免管理", "member", String(m.user_id), false, "ghost") : `<span class="crew-self-mark">${isMe ? "本人" : "同航"}</span>`}
            </div>
          </article>
        `;
      }).join("")}
    </div>
    <p data-member-empty class="sf-empty-note" hidden>没有符合筛选条件的船员。</p>
  `;
}
function fleetBoardMarkup(view) {
  const guild = Store.profile?.guild;
  const isMember = Boolean(guild);
  const cards = (view.entries || []).map(entry => {
    const limit = entry.member_limit || view.member_limit || 30;
    const occPct = Math.min(100, Math.round(100 * entry.members / Math.max(1, limit)));
    const canJoin = !isMember && !SAVE.guild_request && entry.members < limit && /^[0-9A-F]{8}$/.test(entry.code || "");
    return `
      <article class="sf-card directory-guild-card ${entry.mine ? "is-mine" : ""}">
        <div class="dir-crest">
          <img src="assets/guild-v2/emblem-crest.webp" alt="">
          <span>Lv.${fleetNumber(entry.guild_level || entry.level || 1)}</span>
        </div>
        <div class="dir-info">
          <div class="dir-title-row">
            <h4>${esc(entry.name)}</h4>
            ${entry.mine ? `<span class="sf-lv-pill">我的母港</span>` : `<span class="sf-muted-pill">港口号 ${esc(entry.code)}</span>`}
          </div>
          <p class="sf-desc">${esc(entry.description || "星海为途，同伴为岸。欢迎热爱讨伐与群岛公会战的船员加入。")}</p>
          <div class="dir-metrics">
            <span>船员 <b>${fleetNumber(entry.members)}/${fleetNumber(limit)}</b></span>
            <span>航绩 <b>${fleetNumber(entry.value)}</b></span>
          </div>
          <div class="sf-bar is-cyan is-thin"><i style="width:${occPct}%"></i></div>
        </div>
        <div class="dir-action">
          ${canJoin
            ? fleetButton(entry.manual_approval ? "申请登港" : "直接加入", "recruit", entry.code, false, "gold")
            : entry.mine && guild
              ? fleetButton("分享邀请码", "copy", guild.code, false, "cyan")
              : `<span class="sf-status-pill is-done">${SAVE.guild_request?.code===entry.code?'等待审核':entry.manual_approval?'手动审批':'自动审批'}</span>`}
        </div>
      </article>
    `;
  }).join("");

  return `
    ${!isMember ? fleetNoGuild() : `
      <section class="subpage-banner directory-banner">
        <div class="subpage-banner-left">
          <span class="sf-kicker">STARFROST PORT DIRECTORY</span>
          <h2>星港公开招募航录</h2>
          <p>一览星霜海域正在招贤纳士的活跃公会，你也可以随时切换本会的公开招募状态。</p>
        </div>
        <div class="subpage-banner-right">
          ${fleetButton(`复制本会代码 ${guild.code}`, "copy", guild.code, false, "gold")}
          ${guild.can_manage ? fleetButton(guild.listed ? "关闭公开招募" : "开启公开招募", "listing", guild.listed ? "off" : "on", false, "ghost") : ""}
        </div>
      </section>
    `}
    <section class="sf-card">
      <header class="sf-card-head">
        <div>
          <span class="sf-kicker">OPEN HARBORS</span>
          <h3>公开招募中的公会 (${view.entries.length})</h3>
        </div>
        <span class="sf-muted-pill">按航绩推荐 · 未满员</span>
      </header>
      <div class="directory-grid">
        ${cards || `<p class="sf-empty-note">暂无公开招募中的公会，可持邀请码加入或亲自创立新港。</p>`}
      </div><footer class="directory-pager"><span>第 ${fleetScreen.pages.length} 页</span>${fleetButton("‹ 上一页", "previous", "", fleetScreen.pages.length < 2)}${fleetButton("下一页 ›", "next", "", !view.next)}</footer>
    </section>
  `;
}

function fleetCurrent(request, epoch) {
  return request === fleetScreen.request && Store.sessionEpoch === epoch && Store.ready() && document.body.dataset.page === "page-fleet";
}

async function fleetLoad(syncProfile = false) {
  const pane = document.getElementById("fleet-pane"), tab = fleetScreen.tab;
  if (!pane) return;
  renderGuildChrome();
  const epoch = Store.sessionEpoch, request = ++fleetScreen.request;
  document.querySelectorAll("#fleet-body [data-fleet-tab]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.fleetTab === tab)));
  const viewport = pane.closest(".guild-viewport") || pane;
  const sameTab = pane.dataset.loadedTab === tab;
  const prior = sameTab ? pane.innerHTML : "", scroll = sameTab ? viewport.scrollTop : 0;
  if (!sameTab) viewport.scrollTop = 0;
  if (!prior) pane.innerHTML = '<p class="fleet-empty" role="status">正在读取港务记录…</p>';
  try {
    const shouldSync = syncProfile === true ||
      (syncProfile === "stale" && tab !== "directory") ||
      (tab !== "directory" && !Store.profile?.guild);
    if (shouldSync) {
      const refreshed = syncProfile === "stale" && typeof Store.refreshIfStale === "function"
        ? await Store.refreshIfStale(30000)
        : await Store.refresh();
      if (!refreshed) throw new Error("暂未取得最新公会记录");
      if (!fleetCurrent(request, epoch)) return;
      renderTopbar();
      renderGuildChrome();
      if (tab === 'directory' && Store.profile?.guild && pane.querySelector('[data-fleet-act="withdraw"]')) {
        fleetScreen.tab = 'crew';
        return fleetLoad(false);
      }
    }
    if (tab !== "directory") { pane.innerHTML = ({crew:fleetCrew,growth:fleetGrowth,raid:fleetRaid,shop:fleetShop,members:fleetMembers})[tab](Store.profile?.guild); pane.dataset.loadedTab=tab; window.UI?.enhanceContainer?.(pane); if(tab === "members") fleetFilterMembers(); viewport.scrollTop=scroll; return; }
    const after = tab === "directory" ? fleetScreen.pages.at(-1) : 0;
    const data = await Store.api(`${SITE.ep.fleet}?board=${tab}&after=${after}`, "GET");
    if (!fleetCurrent(request, epoch)) return;
    if (data?.board !== tab || !Array.isArray(data.entries)) throw new Error("榜单记录暂不可用");
    fleetScreen.next = data.next || 0;
    pane.innerHTML = fleetBoardMarkup(data);
    pane.dataset.loadedTab=tab; window.UI?.enhanceContainer?.(pane); viewport.scrollTop=scroll;
  } catch (error) {
    if (fleetCurrent(request, epoch)) {
      if(prior){pane.innerHTML=prior;viewport.scrollTop=scroll;toast(error.message);}
      else pane.innerHTML = `<div class="fleet-empty"><p>${esc(error.message)}</p>${fleetButton("重新读取", "refresh")}</div>`;
    }
  }
}

async function fleetMutate(action, fields, message) {
  const epoch = Store.sessionEpoch, request = fleetScreen.request;
  if (!Store.ready() || fleetScreen.busy || fleetScreen.mutationEpoch === epoch) return;
  fleetScreen.mutationEpoch = epoch;
  try {
    const result = await Store.mutate(action, fields);
    if (!result || !fleetCurrent(request, epoch)) return;
    if (["guild_join", "guild_create", "guild_leave"].includes(action)) {
      fleetScreen.tab = action === "guild_leave" || SAVE.guild_request ? "directory" : "crew";
      fleetScreen.pages = [0];
    }
    renderTopbar();
    toast((result.drops || []).join(" · ") || message);
    if (action === "guild_attack" && result.guild_battle?.report) {
      const receipt = result.guild_battle;
      return await resumeBattle({ id: "guild-" + Date.now(), stage: "guild_raid", guild_battle: receipt, result: receipt.report, ready_at: Store.serverNow() + receipt.report.duration_ms }, false);
    }
    await fleetLoad(result.guild === undefined);
  } finally { if (fleetScreen.mutationEpoch === epoch) fleetScreen.mutationEpoch = null; }
}

// The production API accepts one intent per request. Batch controls consume only
// confirmed receipts and stop when the account, guild, page or eligibility changes.
async function fleetRunBatch(nextIntent, limit, message, summarize) {
  if (!Store.ready() || fleetScreen.busy || fleetScreen.mutationEpoch === Store.sessionEpoch) return;
  const epoch = Store.sessionEpoch, code = Store.profile?.guild?.code;
  const page = document.body.dataset.page;
  if (!code || !["page-fleet", "page-guildwar"].includes(page)) return;
  const current = () => Store.ready() && Store.sessionEpoch === epoch &&
    Store.profile?.guild?.code === code && document.body.dataset.page === page;
  const receipts = [];
  const feedback = typeof beginRewardReceiptBatch === "function" ? beginRewardReceiptBatch(message) : null;
  fleetScreen.busy = true;
  fleetScreen.mutationEpoch = epoch;
  renderGuildChrome();
  try {
    for (let index = 0; index < limit && current(); index++) {
      const intent = nextIntent(Store.profile.guild, index);
      if (!intent) break;
      const receipt = await Store.mutate(intent.action, intent.fields);
      if (!current() || !receipt) break;
      receipts.push(receipt);
    }
    if (current() && receipts.length) {
      renderTopbar();
      toast(`${message} · 已完成 ${receipts.length} 项`);
    }
  } catch (error) {
    if (current()) toast(error.message);
  } finally {
    if (typeof finishRewardReceiptBatch === "function") finishRewardReceiptBatch(feedback);
    if (Store.sessionEpoch === epoch) {
      fleetScreen.busy = false;
      fleetScreen.mutationEpoch = null;
      if (current()) {
        if (page === "page-fleet") await fleetLoad(receipts.length === 0 || receipts.some(item => item?.guild === undefined));
        else await renderGuildWar(true);
        if (current() && receipts.length && summarize) summarize(receipts);
      }
    }
  }
  return receipts;
}

function fleetClaimAllFromChrome() {
  const guild = Store.profile?.guild;
  if (!guild) return;
  const intents = [];
  for (const task of guild.activity?.tasks || []) {
    if (task.can_claim && !task.claimed) intents.push({
      action: task.id === "checkin" ? "guild_checkin" : "guild_activity_claim",
      fields: task.id === "checkin" ? {} : {item_id: task.id},
      eligible: g => g.activity?.tasks?.some(t => t.id === task.id && t.can_claim && !t.claimed)
    });
  }
  for (const task of guild.activity?.missions || []) {
    if (task.can_claim && !task.claimed) intents.push({action:"guild_mission_claim", fields:{item_id:task.id},
      eligible:g => g.activity?.missions?.some(t => t.id === task.id && t.can_claim && !t.claimed)});
  }
  for (const beacon of guild.harbor?.beacons || []) {
    if (beacon.eligible && !beacon.claimed) intents.push({action:"guild_supply_claim", fields:{count:beacon.tier},
      eligible:g => g.harbor?.beacons?.some(b => b.tier === beacon.tier && b.eligible && !b.claimed)});
  }
  for (const stage of guild.raid_stages || []) {
    if (stage.can_claim && !stage.claimed) intents.push({action:"guild_claim", fields:{count:stage.stage},
      eligible:g => g.raid_stages?.some(s => s.stage === stage.stage && s.can_claim && !s.claimed)});
  }
  return fleetRunBatch(g => {
    while (intents.length) {
      const intent = intents.shift();
      if (intent.eligible(g)) return intent;
    }
  }, intents.length, "福利已收入仓库");
}

function fleetBuyQuantity(id) {
  const offer = Store.profile?.guild?.shop?.find(item => item.id === id);
  if (!offer?.can_buy || !offer.unlocked || offer.remaining <= 0) return;
  const count = Math.min(offer.remaining, Math.max(1, Math.floor(Number(fleetScreen.shopQty[id]) || 1)));
  if (fleetScreen.busy || fleetScreen.mutationEpoch === Store.sessionEpoch || Store.profile.guild.coins < count * offer.cost) return;
  fleetScreen.shopQty[id] = 1;
  return fleetMutate('guild_shop', {item_id:id, ...(count > 1 ? {count} : {})}, '补给兑换完成');
}

function fleetSweep(stageId) {
  const guild = Store.profile?.guild;
  if (!guild || !Number.isSafeInteger(stageId)) return;
  const limit = Math.max(0, (guild.attempt_limit || 2) - (guild.attempts_today || 0));
  return fleetRunBatch(g => {
    const stage = g.raid_stages?.find(item => item.stage === stageId);
    if (!stage || !fleetRaidCanAttack(g, stage)) return;
    return {action:"guild_attack", fields:{count:stageId}};
  }, limit, "连续讨伐完成", receipts => {
    const battles = receipts.map(r => r.guild_battle).filter(Boolean);
    if (!battles.length) return;
    showGuildRaidResult({...battles.at(-1), runs:battles.length,
      damage:battles.reduce((sum,b) => sum + (Number(b.damage) || 0), 0),
      drops:receipts.flatMap(r => r.drops || r.guild_battle?.drops || [])});
  });
}
function finishGuildReplay(battle) {
  if (!battleCurrent(battle) || !battle.guildBattle) return;
  battle.settled = true; battleRunning = false;
  renderBattleControls(battle, "协力挑战已结算");
  const receipt = battle.guildBattle;
  showBattleScroll(battle, {title:receipt.cleared ? "阶段首领已击败" : "协力挑战完成", win:receipt.cleared, seal:receipt.cleared ? "胜" : "战",
    details:`<p>本次伤害 ${fleetNumber(receipt.damage)} · 首领生命 ${fleetNumber(receipt.boss_hp)} / ${fleetNumber(receipt.boss_max_hp)}</p>`,
    drops:receipt.drops, actions:'<button type="button" onclick="leaveGuildReplay()">返回公会副本</button>'});
}
function leaveGuildReplay() {
  if (!BAT?.guildBattle) return;
  const previous = BAT; previous.abort = true;
  if (typeof dismissBattleMenu === "function") dismissBattleMenu(previous, false);
  window.BattleMotion?.cancelBattleMotion(previous);
  BAT = null; battleRunning = false; closeModal(true);
  fleetScreen.tab = "raid"; nav("page-fleet");
}

function fleetClick(event) {
  const button = event.target.closest("button");
  if (!button || button.disabled || fleetScreen.busy) return;
  const command = button.dataset.fleetAct, value = button.dataset.value || "";
  if(button.dataset.nav)return nav(button.dataset.nav);
  const tab = button.dataset.fleetTab || (command === "tab" && value);
  if (tab && Object.hasOwn(fleetTabs, tab)) {
    fleetScreen.tab = tab; fleetScreen.pages = [0]; return fleetLoad();
  }
  switch (command) {
    case "claimAll": return fleetClaimAllFromChrome();
    case "roadmap": return openGuildRoadmap();
    case "confirmLeave": return confirmFleetLeave();
    case "sweep": return fleetSweep(Number(value));
    case "shopQty": {
      const [id, delta] = value.split(":");
      const offer = Store.profile?.guild?.shop?.find(o => o.id === id);
      if (!offer) return;
      const next = Math.max(1, Math.min(offer.remaining || 1, (fleetScreen.shopQty[id] || 1) + Number(delta)));
      fleetScreen.shopQty[id] = next;
      return fleetLoad();
    }
    case "shopQtyMax": {
      const [id, maxVal] = value.split(":");
      fleetScreen.shopQty[id] = Math.max(1, Number(maxVal) || 1);
      return fleetLoad();
    }

    case "noticeExpand": {
      const text=button.closest('.guild-notice')?.querySelector('.announcement-text');
      if(!text)return;
      const expanded=text.classList.toggle('is-expanded');
      button.setAttribute('aria-expanded',String(expanded));button.textContent=expanded?'收起公告 ↑':'展开全文 ↓';
      break;
    }
    case "member": return fleetManageMember(Number(value));
    case "notice": return openGuildNotice();
    case "approval": {
      const guild=Store.profile?.guild;
      if (guild && guild.leader_id===Store.profile.user_id && value===(guild.manual_approval?'auto':'manual')) {
        return fleetMutate('guild_approval',{enabled:value==='manual'},'入会审批方式已更新');
      }
      break;
    }
    case "approve":
    case "decline": {
      const guild=Store.profile?.guild, applicant=guild?.applicants?.find(a=>a.id===value);
      if (applicant && fleetCanReview(guild) && (command==='decline' || guild.members.length<guild.member_limit)) {
        return fleetMutate('guild_review',{opponent_id:applicant.user_id,item_id:applicant.id,enabled:command==='approve'},'入会申请已处理');
      }
      break;
    }
    case "withdraw": {
      const pending=SAVE.guild_request;
      if (pending && pending.id===value) return fleetMutate('guild_withdraw',{item_id:pending.code,choice:pending.id},'已撤回入会申请');
      break;
    }
    case "refresh": return fleetLoad(true);
    case "previous": if (fleetScreen.pages.length > 1) { fleetScreen.pages.pop(); return fleetLoad(); } break;
    case "next": if (fleetScreen.next) { fleetScreen.pages.push(fleetScreen.next); return fleetLoad(); } break;
    case "recruit": if (/^[0-9A-F]{8}$/.test(value)) return fleetMutate("guild_join", { item_id: value }, "已加入公会"); break;
    case "water": {
      const tree = Store.profile?.guild?.activity?.tree;
      if (tree?.unlocked && !tree.watered && tree.tiers.some(tier => tier.id === value && tier.eligible)) {
        return fleetMutate("guild_water", { item_id: value }, "浇灌完成");
      }
      break;
    }
    case "supply": return fleetMutate("guild_supply", { item_id: value }, "交付完成");
    case "claim": return fleetMutate("guild_supply_claim", { count: Number(value) }, "里程奖励已领取");
    case "listing": return fleetMutate("guild_listing", { enabled: value === "on" }, "招募状态已更新");
    case "raidSelect": {
      const guild=Store.profile?.guild, stage=guild?.raid_stages?.find(entry=>entry.stage===Number(value));
      if (!stage || !Number.isSafeInteger(stage.stage)) return;
      fleetSelectedRaid(guild); fleetScreen.raidStage=stage.stage;
      return fleetLoad();
    }
    case "attack": {
      const guild=Store.profile?.guild, stage=guild?.raid_stages?.find(entry=>entry.stage===Number(value));
      if (stage && Number.isSafeInteger(stage.stage) && fleetRaidCanAttack(guild,stage)) return fleetMutate("guild_attack", {count:stage.stage}, "讨伐完成");
      break;
    }
    case "bossClaim": {
      const stage=Store.profile?.guild?.raid_stages?.find(entry=>entry.stage===Number(value));
      if (stage?.can_claim && Number.isSafeInteger(stage.stage)) return fleetMutate("guild_claim", {count:stage.stage}, "讨伐奖励已领取");
      break;
    }
    case "checkin": if (Store.profile?.guild?.activity?.tasks?.some(task=>task.id === "checkin" && task.can_claim)) return fleetMutate("guild_checkin", {}, "签到奖励已到账"); break;
    case "activityClaim": if (["sortie","training","arena"].includes(value) && Store.profile?.guild?.activity?.tasks?.some(task=>task.id === value && task.can_claim)) return fleetMutate("guild_activity_claim", {item_id:value}, "成长贡献已到账"); break;
    case "missionClaim": if (["supply","raid","active"].includes(value) && Store.profile?.guild?.activity?.missions?.some(task=>task.id === value && task.can_claim)) return fleetMutate("guild_mission_claim", {item_id:value}, "协力奖励已到账"); break;
    case "kick": return confirmFleetKick(Number(value));
    case "shop": return fleetBuyQuantity(value);
    case "role": {
      const [id,role]=value.split(":"),guild=Store.profile?.guild,target=guild?.members.find(member=>member.user_id===Number(id));
      if(guild?.can_assign && target && target.user_id!==guild.leader_id && /^[1-9][0-9]*$/.test(id) && ["deputy","elder","member"].includes(role) && target.role!==role) return fleetMutate("guild_role", {opponent_id:Number(id),item_id:role}, "职位已更新");
      break;
    }
    case "leave": return fleetMutate("guild_leave", {}, "已退出公会");
    case "copy": return copyGuildCode(value);
  }
}

function confirmFleetKick(id) {
  const member = Store.profile?.guild?.members?.find(entry=>entry.user_id === id);
  if (!member?.can_kick || !Store.ready() || document.body.dataset.page !== "page-fleet") return;
  const epoch=Store.sessionEpoch, code=Store.profile.guild.code;
  showModal(`<h3>移出公会成员</h3><p>确定将 <b>${esc(member.name)}</b>（${esc(fleetRoleName(member.role))} · ID ${id}）移出公会？</p><p class="fleet-note">对方的公会币和已获得物资保留，移出后不再属于本会。</p><div class="modal-btns"><button class="sf-btn sf-btn-cyan" data-fleet-kick-cancel>取消</button><button class="sf-btn sf-btn-danger" data-fleet-kick-confirm>确认移出</button></div>`);
  document.querySelector('[data-fleet-kick-cancel]').onclick=()=>closeModal();
  const confirm=document.querySelector('[data-fleet-kick-confirm]');
  confirm.onclick=async()=>{
    if(confirm.disabled || !confirm.isConnected || epoch!==Store.sessionEpoch || !Store.ready() || document.body.dataset.page!=="page-fleet" || code!==Store.profile?.guild?.code || !Store.profile.guild.members.some(entry=>entry.user_id===id&&entry.can_kick))return;
    confirm.disabled=true;
    closeModal();
    await fleetMutate("guild_kick",{opponent_id:id},"成员已移出公会");
  };
}

function fleetSubmit(event) {
  const form = event.target;
  if (!form.dataset.fleetForm) return;
  event.preventDefault();
  const data = new FormData(form);
  if (form.dataset.fleetForm === "join") {
    const code = String(data.get("code") || "").trim().toUpperCase();
    if (!/^[0-9A-F]{8}$/.test(code)) return toast("请输入 8 位邀请码");
    return fleetMutate("guild_join", { item_id: code }, "已加入公会");
  }
  const name = String(data.get("name") || "").trim();
  if (Array.from(name).length < 2 || Array.from(name).length > 12) return toast("公会名称需为 2 至 12 个字");
  return fleetMutate("guild_create", { item_id: name, enabled: data.has("listed") }, "公会已成立");
}

function renderFleet() {
  if (!requireGame()) return;
  if (fleetScreen.epoch !== Store.sessionEpoch) {
    fleetScreen.epoch = Store.sessionEpoch;
    fleetScreen.tab = Store.profile?.guild ? "crew" : "directory";
    fleetScreen.pages = [0];
    Object.assign(fleetScreen, {shopQty:{},memberFilter:"all",memberQuery:"",memberSort:"role",busy:false});
  }
  renderGuildChrome();
  const root = document.getElementById("fleet-body");
  root.innerHTML = `<div id="fleet-pane" class="harbor-canvas"></div>`;
  root.onclick = fleetClick;
  root.onsubmit = fleetSubmit;
  return fleetLoad("stale");
}



function fleetMemberAvatar(memberOrId) {
  const uid = typeof memberOrId === "object" ? memberOrId?.user_id : Number(memberOrId);
  const catalog = typeof GIRLS === "undefined" ? [] : GIRLS;
  let girl = memberOrId?.portrait_id && catalog.find(card=>card.id===memberOrId.portrait_id);
  if (!girl && catalog.length) {
    const idx = Math.abs(Number(uid) || 0) % Math.min(28, catalog.length);
    girl = catalog[idx];
  }
  return girl?.img || "content/cards/c03/assets/portrait.webp";
}

function fleetItemMeta(id) {
  return Store.profile?.items?.items?.[id] || {};
}

function fleetCountClaimables(guild) {
  if (!guild) return { total: 0, growth: 0, crew: 0, raid: 0, supplyReady: false };
  const daily = (guild.activity?.tasks || []).filter(t => t.can_claim && !t.claimed).length;
  const missions = (guild.activity?.missions || []).filter(m => m.can_claim && !m.claimed).length;
  const beacons = (guild.harbor?.beacons || []).filter(b => b.eligible && !b.claimed).length;
  const raidClaims = (guild.raid_stages || []).filter(s => s.can_claim && !s.claimed).length;
  const supplyReady = Boolean(guild.harbor && !guild.harbor.supplied && (guild.harbor.lines || []).some(l => l.eligible));
  return {
    total: daily + missions + beacons + raidClaims,
    growth: daily + missions,
    crew: beacons,
    raid: raidClaims,
    supplyReady
  };
}

function fleetWarBadgeCount() {
  const gw = (typeof guildWarUI !== "undefined" ? guildWarUI.view : null);
  if (!gw || gw.guild?.code !== Store.profile?.guild?.code || guildWarUI.epoch !== Store.sessionEpoch) return Store.profile?.guild?.activity?.war?.registered === false ? 1 : 0;
  const islandReady = (gw.islands || []).reduce((sum, i) => sum + Object.values(i.available || {}).filter(v => v > 0).length, 0);
  if (islandReady > 0) return islandReady;
  if (gw.guild && gw.can_edit && gw.me?.status !== "open") return 1;
  return 0;
}

function fleetRaidStageBackdrop(stageNum) {
  const map = {
    1: "assets/guild-v2/banner-raid-boss.webp",
    2: "assets/d05-tide.webp",
    3: "assets/d02-sky.webp",
    4: "assets/d06-observatory.webp",
    5: "assets/d01-volcano.webp",
    6: "content/bosses/abyss-lord/assets/portrait.webp",
    7: "assets/d03-ice.webp",
    8: "assets/d04-forest.webp",
    9: "content/bosses/abyss-lord/assets/portrait.webp",
    10: "assets/guild-v2/banner-raid-boss.webp"
  };
  return map[stageNum] || "assets/guild-v2/banner-raid-boss.webp";
}

function fleetBeaconCard(beacon) {
  const state = beacon.claimed ? "claimed" : beacon.eligible ? "ready" : "locked";
  const tier = Math.max(1, Math.min(3, beacon.tier));
  const art = beacon.claimed
    ? `assets/gen/ui-box-${tier}-open.webp`
    : "assets/guild-v2/icon-chest-closed.webp";
  return `
    <button type="button"
      class="milestone-chest-card state-${state}"
      data-fleet-act="claim"
      data-value="${beacon.tier}"
      ${beacon.eligible && !beacon.claimed ? "" : "disabled"}>
      <span class="chest-goal-pill">三工位各 ${beacon.goal} 份</span>
      <span class="chest-art-stage">
        <img src="${art}" alt="" width="76" height="76">
      </span>
      <strong class="chest-title">${esc(beacon.name)}</strong>
      <div class="chest-loot-line">
        <span>金币 ×${fleetNumber(beacon.gold)}</span>
        <span>星锻矿 ×${fleetNumber(beacon.ore)}</span>
      </div>
      <span class="chest-state-tag">${beacon.claimed ? "✓ 已领妥" : beacon.eligible ? "✦ 点击开启" : "待达成"}</span>
    </button>
  `;
}

function openGuildRoadmap() {
  const guild = Store.profile?.guild;
  if (!guild) return;
  const currentLv = guild.level || 1;
  showModal(`
    <h3>母港成长路线 · Lv.1–10</h3>
    <p class="modal-lead">母港每升 1 级增加 5 个船员席位，并永久开放一阶全新深海首领副本。已有等级不会因成员减少而下降。</p>
    <div class="roadmap-grid">
      ${Array.from({ length: 10 }, (_, idx) => {
        const lv = idx + 1;
        const stage = guild.raid_stages?.find(s => s.required_level === lv);
        const reached = lv <= currentLv;
        return `
          <div class="roadmap-node ${reached ? "is-reached" : ""} ${lv === currentLv ? "is-current" : ""}">
            <span class="roadmap-lv">Lv.${lv}</span>
            <div>
              <strong>${stage ? esc(stage.name) : `开放第 ${lv} 阶副本`}</strong>
              <small>船员上限 ${10 + idx * 5} 人${lv === 3 ? " · 公会树浇灌" : ""} · ${reached ? "已解锁" : "待升级"}</small>
            </div>
          </div>
        `;
      }).join("")}
    </div>
    <div class="modal-btns">
      <button type="button" class="sf-btn sf-btn-gold" onclick="closeModal()">知晓了</button>
    </div>
  `);
}

function confirmFleetLeave() {
  const guild = Store.profile?.guild;
  if (!guild) return;
  const epoch = Store.sessionEpoch, code = guild.code;
  const leader = Store.profile.user_id === guild.leader_id;
  const blocked = leader && (guild.members?.length || 0) > 1;
  showModal(`
    <h3>退出当前公会</h3>
    <p class="modal-lead">${blocked ? "你当前是会长，且公会仍有其他船员，暂不可直接退出。" : `确定离开「${esc(guild.name)}」？`}</p>
    <p class="sf-desc">退会后公会树加成失效，今日浇灌次数、挑战次数、公会币、已领福利与商店限购记录保留。</p>
    <div class="modal-btns">
      <button type="button" class="sf-btn sf-btn-ghost" onclick="closeModal()">再想想</button>
      <button type="button" class="sf-btn sf-btn-danger" data-confirm-leave-go ${blocked ? "disabled" : ""}>确认退出</button>
    </div>
  `);
  const goBtn = document.querySelector("[data-confirm-leave-go]");
  if (goBtn && !blocked) {
    goBtn.onclick = async () => {
      if(goBtn.disabled || !goBtn.isConnected || epoch !== Store.sessionEpoch || code !== Store.profile?.guild?.code) return;
      goBtn.disabled = true;
      closeModal();
      await fleetMutate("guild_leave", {}, "已离开公会");
    };
  }
}

function showGuildRaidResult(receipt) {
  const hpPct = Math.max(0, Math.min(100, Math.round(100 * receipt.boss_hp / Math.max(1, receipt.boss_max_hp))));
  showModal(`
    <h3>${receipt.cleared ? "✦ 阶段首领已击破" : receipt.runs > 1 ? `⚡ 连战 ${receipt.runs} 次讨伐战果` : "⚔ 协力讨伐战果"}</h3>
    <section class="raid-receipt-panel">
      <div class="receipt-damage-hero">
        <small>${esc(receipt.stage_name)}</small>
        <strong>${fleetNumber(receipt.damage)}</strong>
        <span>本次累计有效伤害</span>
      </div>
      <div class="receipt-hp-box">
        <div class="receipt-hp-head">
          <span>首领剩余生命</span>
          <b>${fleetNumber(receipt.boss_hp)} / ${fleetNumber(receipt.boss_max_hp)}</b>
        </div>
        <div class="sf-bar is-crimson"><i style="width:${hpPct}%"></i></div>
      </div>
      <ul class="drop-list">
        ${(receipt.drops || []).map(line => `<li>✦ ${esc(line)}</li>`).join("")}
      </ul>
      <div class="modal-btns">
        <button type="button" class="sf-btn sf-btn-gold" onclick="closeModal()">返回深海战场</button>
      </div>
    </section>
  `);
}
