const ARENA_ART = {
  crest: "assets/ui/module-replica/bounty/crest-bounty-arena.png",
  coin: "assets/ui/module-replica/bounty/icon-bounty-coin.png",
  trophy: "assets/ui/module-replica/bounty/icon-trophy-crown.png",
  swords: "assets/ui/module-replica/bounty/icon-nav-swords.png",
  shop: "assets/ui/module-replica/bounty/icon-nav-shop.png",
  replay: "assets/ui/module-replica/bounty/icon-nav-replay.png",
  medal: "assets/ui/module-replica/bounty/icon-rank-medal.png",
  ticketLimited: "assets/ui/module-replica/bounty/icon-ticket-limited.png",
  ticketGem: "assets/ui/module-replica/bounty/icon-ticket-gem.png",
  ticketChip: "assets/ui/module-replica/bounty/icon-ticket-chip.png",
};

const TEAM_META = [
  { name: "先锋队", sub: "首局出战", tone: "gold", roman: "I" },
  { name: "中坚队", sub: "次局出战", tone: "cyan", roman: "II" },
  { name: "决胜队", sub: "决胜压阵", tone: "violet", roman: "III" },
];

const BOUNTY_RARITIES = ["SSR", "SR", "S", "R", "A", "B"];

const bountyUI = {
  epoch: -1,
  request: 0,
  view: null,
  lastViewSig: "",
  draft: null,
  dirty: false,
  busy: false,
  version: 0,
  choice: "",
  timer: null,
  clock: null,
  read: null,
  failures: 0,
  replayRequest: 0,
  tab: "arena",
  picker: null,
  selectedSlot: null,
  selectedReserve: null,
  flashSlots: [],
  rosterSearch: "",
  rosterRarity: "all",
  rosterOnlyBench: false,
  rosterSort: "power",
  shopFilter: "all",
  confirmAction: null,
};

function stopBountyUpdates() {
  clearTimeout(bountyUI.timer);
  clearTimeout(bountyUI.clock);
  bountyUI.request++;
  bountyUI.replayRequest++;
}

function arenaImg(key, cls = "hud-art", alt = "") {
  const src = ARENA_ART[key] || ARENA_ART.crest;
  return `<img class="${cls}" src="${src}" alt="${esc(alt)}" draggable="false">`;
}

function bountyGirl(id) {
  if (!id) return null;
  if (typeof GIRLS_BY_ID !== "undefined") return GIRLS_BY_ID.get(id) || null;
  if (typeof GIRLS !== "undefined" && Array.isArray(GIRLS)) {
    if (bountyGirl.src !== GIRLS) {
      bountyGirl.src = GIRLS;
      bountyGirl.map = new Map(GIRLS.map(girl => [girl.id, girl]));
    }
    return bountyGirl.map.get(id) || null;
  }
  return null;
}

function bountyName(id) {
  return bountyGirl(id)?.name || id;
}

function bountyGirlPower(id) {
  return id ? SAVE.card_power?.[id]?.total || 0 : 0;
}

function bountyFormatPower(val) {
  const n = Number(val) || 0;
  return n ? n.toLocaleString() : "0";
}

function bountyFormatCompact(val) {
  const n = Number(val) || 0;
  if (n >= 10000) return (n / 10000).toFixed(1) + "万";
  return n.toLocaleString();
}

function bountyTeamDraftPower(team) {
  return (team || []).reduce((sum, id) => sum + bountyGirlPower(id), 0);
}

function bountySavedTeams(v = bountyUI.view) {
  return v?.me?.squads || SAVE.bounty?.squads || [[], [], []];
}

function bountyDisplayTeamPower(v, i) {
  const draftTeam = bountyUI.draft?.[i] || [];
  const draftPow = bountyTeamDraftPower(draftTeam);
  if (!bountyUI.dirty && v?.me?.power?.[i]) return v.me.power[i];
  return draftPow;
}

function bountyTeamPowerDelta(v, i) {
  if (!bountyUI.dirty) return 0;
  const savedTeam = bountySavedTeams(v)?.[i] || [];
  return bountyTeamDraftPower(bountyUI.draft?.[i] || []) - bountyTeamDraftPower(savedTeam);
}

function bountyTotalPower(v = bountyUI.view) {
  return [0, 1, 2].reduce((sum, i) => sum + bountyDisplayTeamPower(v, i), 0);
}

function bountyTotalDelta(v = bountyUI.view) {
  return [0, 1, 2].reduce((sum, i) => sum + bountyTeamPowerDelta(v, i), 0);
}

function bountyOwnedGirls() {
  return GIRLS.filter((g) => SAVE.girls[g.id]?.star > 0);
}

function bountyDeployedMap(teams = bountyUI.draft) {
  const map = new Map();
  (teams || []).forEach((team, ti) => {
    (team || []).forEach((id, si) => {
      if (id) map.set(id, { team: ti, slot: si });
    });
  });
  return map;
}

function bountyDraftLegal(ids = bountyUI.draft?.flat() || []) {
  return (
    ids.length === 18 &&
    ids.every((id) => id && SAVE.girls[id]?.star > 0) &&
    new Set(ids).size === 18
  );
}

function bountyEditable(v = bountyUI.view) {
  if (!v || !v.can_edit || bountyUI.epoch !== Store.sessionEpoch) return false;
  const now = Store.serverNow();
  return v.day.status === "open"
    ? now < v.cutoff
    : v.day.status === "preparing" &&
        v.me?.status === "active" &&
        now < v.lock_at;
}

function bountyDraftCurrent(v = bountyUI.view) {
  return (
    bountyUI.choice === v.intent_choice &&
    bountyUI.version === (v.me?.version || 0)
  );
}

function bountyTime(ms) {
  return new Date(ms).toLocaleTimeString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  });
}

function bountyCountdown(ms) {
  const seconds = Math.max(0, Math.ceil((ms - Store.serverNow()) / 1000));
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}小时${String(mins).padStart(2, "0")}分`;
  return `${mins}分${String(secs).padStart(2, "0")}秒`;
}

function bountyPhaseStep(v) {
  const now = Store.serverNow();
  if (v.day.status === "completed" || v.day.status === "settled") return 4;
  if (v.day.status === "locked" || now >= v.start) return 3;
  if (v.day.status === "preparing" || now >= v.cutoff) return 2;
  return 1;
}

function bountyStatusBadge(v) {
  const me = v.me;
  const now = Store.serverNow();
  if (me?.status === "champion") return { text: "本届冠军", tone: "gold" };
  if (me?.status === "eliminated") return { text: `最终第 ${me.rank} 名`, tone: "violet" };
  if (v.day.status === "completed" || v.day.status === "settled")
    return { text: "已结算", tone: "muted" };
  if (!me) return now < v.cutoff ? { text: "等待报名", tone: "cyan" } : { text: "报名截止", tone: "muted" };
  if (v.day.status === "open") return now < v.cutoff ? { text: "已报名 · 可调整", tone: "emerald" } : { text: "等待抽签", tone: "muted" };
  if (v.day.status === "locked" || now >= v.lock_at) return { text: "阵容已锁定", tone: "crimson" };
  return { text: `第 ${v.day.round} 轮备战`, tone: "gold" };
}

function bountyStatus(v) {
  const now = Store.serverNow();
  const me = v.me;
  if (me?.status === "champion") return "本届冠军 · 最终第 1 名，赏金已锁定";
  if (me?.status === "eliminated")
    return `第 ${me.round} 轮淘汰 · 最终第 ${me.rank} 名已锁定`;
  if (v.day.status === "completed" || v.day.status === "settled")
    return "本届赛事已结束 · 奖励邮件将于 21:00 后发放";
  if (!me)
    return now < v.cutoff
      ? `报名开放中 · 距 19:30 截止还有 ${bountyCountdown(v.cutoff)}`
      : "今日报名已截止";
  if (v.day.status === "open")
    return now < v.cutoff
      ? `已报名参赛 · 距 19:30 抽签配对还有 ${bountyCountdown(v.cutoff)}`
      : "报名已截止 · 等待系统抽签配对";
  if (now >= v.start) return `第 ${v.day.round} 轮正在自动结算对决`;
  if (now >= v.lock_at || v.day.status === "locked")
    return `第 ${v.day.round} 轮阵容已锁定 · ${bountyCountdown(v.start)}后自动开战`;
  return `第 ${v.day.round} 轮${v.match?.right_id === 0 ? "轮空晋级" : "已配对对手"} · ${bountyCountdown(v.lock_at)}后锁阵 · ${bountyTime(v.start)} 开战`;
}

function bountyFlashSlot(positions) {
  bountyUI.flashSlots = positions.map(([t, s]) => `${t},${s}`);
  setTimeout(() => {
    bountyUI.flashSlots = [];
    document
      .querySelectorAll("#page-bounty .unit-card.just-swapped")
      .forEach((n) => n.classList.remove("just-swapped"));
  }, 520);
}

function bountyClearSelection() {
  bountyUI.selectedSlot = null;
  bountyUI.selectedReserve = null;
}

function bountyNextEmptySlot(teams, preferTeam = 0) {
  for (let offset = 0; offset < 3; offset++) {
    const t = (preferTeam + offset) % 3;
    const s = teams[t].findIndex((id) => !id);
    if (s >= 0) return { team: t, slot: s };
  }
  return null;
}

function bountyPlaceInDraft(girlId, targetTeam, targetSlot) {
  if (!bountyEditable() || !bountyDraftCurrent() || bountyUI.busy) return false;
  if (!girlId || !SAVE.girls[girlId]?.star) return false;
  const teams = bountyUI.draft.map((t) => [...t]);
  let src = null;
  teams.forEach((team, ti) => {
    const si = team.indexOf(girlId);
    if (si >= 0) src = [ti, si];
  });
  if (src && src[0] === targetTeam && src[1] === targetSlot) return false;
  const displaced = teams[targetTeam][targetSlot] || "";
  if (src) teams[src[0]][src[1]] = displaced;
  teams[targetTeam][targetSlot] = girlId;
  bountyUI.draft = teams;
  bountyUI.dirty = true;
  const flashed = [[targetTeam, targetSlot]];
  if (src) flashed.push(src);
  bountyFlashSlot(flashed);
  if (displaced) {
    toast(`已互换「${bountyName(girlId)}」↔「${bountyName(displaced)}」`, "gold");
  } else {
    toast(`「${bountyName(girlId)}」已入阵 第${targetTeam + 1}队·${targetSlot < 3 ? "前" : "后"}${targetSlot + 1}`, "cyan");
  }
  return true;
}

function bountySwapSlots(aTeam, aSlot, bTeam, bSlot) {
  if (!bountyEditable() || !bountyDraftCurrent() || bountyUI.busy) return false;
  if (aTeam === bTeam && aSlot === bSlot) return false;
  const teams = bountyUI.draft.map((t) => [...t]);
  const aId = teams[aTeam][aSlot] || "";
  const bId = teams[bTeam][bSlot] || "";
  if (!aId && !bId) return false;
  teams[aTeam][aSlot] = bId;
  teams[bTeam][bSlot] = aId;
  bountyUI.draft = teams;
  bountyUI.dirty = true;
  bountyFlashSlot([
    [aTeam, aSlot],
    [bTeam, bSlot],
  ]);
  if (aId && bId) {
    toast(`已互换「${bountyName(aId)}」↔「${bountyName(bId)}」`, "gold");
  } else {
    const moved = aId || bId;
    toast(`「${bountyName(moved)}」已调换站位`, "cyan");
  }
  return true;
}

function bountyAutoArrange(mode) {
  if (!bountyEditable() || !bountyDraftCurrent() || bountyUI.busy) return;
  const owned = bountyOwnedGirls()
    .sort((a, b) => {
      const diff = bountyGirlPower(b.id) - bountyGirlPower(a.id);
      if (diff !== 0) return diff;
      return BOUNTY_RARITIES.indexOf(a.rarity) - BOUNTY_RARITIES.indexOf(b.rarity);
    })
    .slice(0, 18).map(g => g.id);
  const teams = [
    Array(6).fill(""),
    Array(6).fill(""),
    Array(6).fill(""),
  ];
  if (mode === "balanced") {
    owned.forEach((id, idx) => {
      const round = Math.floor(idx / 3);
      const pos = idx % 3;
      const teamIdx = round % 2 === 0 ? pos : 2 - pos;
      teams[teamIdx][round] = id;
    });
    toast("已完成「三队均衡战力」蛇形分配，记得点击保存", "gold");
  } else {
    owned.forEach((id, idx) => {
      teams[Math.floor(idx / 6)][idx % 6] = id;
    });
    toast("已完成「一键最强三队」编排，记得点击保存", "gold");
  }
  bountyUI.draft = teams;
  bountyUI.dirty = true;
  bountyClearSelection();
  bountyFlashSlot(teams.flatMap((t, ti) => t.map((_, si) => [ti, si])));
  paintBounty();
}

function bountyRotateTeams() {
  if (!bountyEditable() || !bountyDraftCurrent() || bountyUI.busy) return;
  bountyUI.draft = [bountyUI.draft[1], bountyUI.draft[2], bountyUI.draft[0]];
  bountyUI.dirty = true;
  bountyClearSelection();
  toast("三队出场顺序已轮换（2→1 / 3→2 / 1→3）", "cyan");
  paintBounty();
}

function bountySortSingleTeam(teamIdx) {
  if (!bountyEditable() || !bountyDraftCurrent() || bountyUI.busy) return;
  const team = [...(bountyUI.draft[teamIdx] || [])];
  const filled = team.filter(Boolean).sort((a, b) => bountyGirlPower(b) - bountyGirlPower(a));
  const next = Array.from({ length: 6 }, (_, i) => filled[i] || "");
  bountyUI.draft[teamIdx] = next;
  bountyUI.dirty = true;
  bountyClearSelection();
  bountyFlashSlot([0, 1, 2, 3, 4, 5].map((s) => [teamIdx, s]));
  toast(`第 ${teamIdx + 1} 队已按战力完成站位排序`, "cyan");
  paintBounty();
}

function bountyCard(id, slot, team, editable = true, inModal = false) {
  const girl = bountyGirl(id);
  const owned = id ? SAVE.girls[id] : null;
  const elem = girl?.elem ? ELEM[girl.elem] : null;
  const power = bountyGirlPower(id);
  const label = girl?.name || "空缺阵位";
  const canEdit = editable && bountyEditable() && bountyDraftCurrent() && !bountyUI.busy;
  const isSelected =
    !inModal &&
    editable &&
    bountyUI.selectedSlot &&
    bountyUI.selectedSlot.team === team &&
    bountyUI.selectedSlot.slot === slot;
  const isSwapReady =
    !inModal &&
    editable &&
    canEdit &&
    ((bountyUI.selectedSlot &&
      (bountyUI.selectedSlot.team !== team || bountyUI.selectedSlot.slot !== slot)) ||
      Boolean(bountyUI.selectedReserve));
  const isFlashed = !inModal && editable && bountyUI.flashSlots.includes(`${team},${slot}`);
  const rarityCls = girl?.rarity ? `rarity-${girl.rarity.toLowerCase()}` : "empty-card";
  const rowCls = slot < 3 ? "pos-front" : "pos-back";
  const slotAttr = editable
    ? `data-bounty-slot="${slot}" data-bounty-team="${team}" ${inModal ? `data-bounty-edit="${team},${slot}"` : ""} draggable="${canEdit && Boolean(id)}" ${canEdit ? "" : "disabled"}`
    : 'tabindex="-1"';

  return `<button type="button" class="unit-card ${rarityCls} ${isSelected ? "is-selected" : ""} ${isSwapReady ? "is-swap-ready" : ""} ${isFlashed ? "just-swapped" : ""}" ${slotAttr} aria-label="${esc(label)}，第 ${team + 1} 队 ${slot < 3 ? "前排" : "后排"}第 ${(slot % 3) + 1} 位">
    <span class="card-art-wrap">
      ${girl?.img ? `<img class="unit-image" src="${esc(girl.img)}" alt="" loading="lazy" draggable="false">` : '<span class="empty-portrait"><i>＋</i><small>点击上阵</small></span>'}
      <span class="card-vignette"></span>
    </span>
    <span class="unit-pos ${rowCls}">${slot < 3 ? "前" : "后"}${slot + 1}</span>
    ${girl ? `<span class="unit-badges">${elem ? `<span class="unit-elem" style="--el:${elem.color}" title="${elem.name}系">${elem.name}</span>` : ""}<span class="unit-rarity">${esc(girl.rarity || "")}</span></span>` : ""}
    <span class="unit-caption">
      <strong>${esc(label)}</strong>
      <small>${owned ? `★${owned.star} · ${bountyFormatCompact(power)}` : "待选择伙伴"}</small>
    </span>
    ${editable && canEdit ? `<span class="card-hint">${isSelected ? "再点选人" : isSwapReady ? "点击换入" : "点击选中"}</span>` : ""}
  </button>`;
}

function bountyOpponentMiniCard(id, slot) {
  const girl = bountyGirl(id);
  const elem = girl?.elem ? ELEM[girl.elem] : null;
  const rarityCls = girl?.rarity ? `rarity-${girl.rarity.toLowerCase()}` : "";
  return `<div class="opp-mini-card ${rarityCls}" title="${esc(girl?.name || id)} · ${slot < 3 ? "前" : "后"}${slot + 1}">
    ${girl?.img ? `<img src="${esc(girl.img)}" alt="" loading="lazy">` : ""}
    <span class="opp-mini-pos">${slot < 3 ? "前" : "后"}${slot + 1}</span>
    ${elem ? `<span class="opp-mini-elem" style="--el:${elem.color}">${elem.name}</span>` : ""}
    <span class="opp-mini-name">${esc(girl?.name || id)}</span>
  </div>`;
}

function previewBountyTeam(v, index) {
  const other = v.opponent, own = bountyUI.draft?.[index];
  if (!other?.squads?.[index]?.length || !own || !TEAM_META[index]) return;
  previewDuelTeams({
    title:`赏金赛 · 第 ${index + 1} 队阵容对照`,
    opponent:{name:other.name, squad:other.squads[index], power:other.power?.[index], label:'对手战力'},
    player:{name:v.me?.name || '我方', squad:own.filter(Boolean), power:bountyDisplayTeamPower(v,index), label:bountyUI.dirty ? '草稿预估' : '我方战力'},
    note:bountyUI.dirty ? '当前编队有未保存的调整，实际出战以本轮锁定阵容为准。' : '三队按出场顺序逐一对战，先胜两局的船长晋级。',
    back:'返回赏金赛',
  });
}

function bountyTeamsMarkup(v) {
  const editable = bountyEditable(v) && bountyDraftCurrent(v) && !bountyUI.busy;
  return bountyUI.draft
    .map((team, i) => {
      const meta = TEAM_META[i];
      const filled = team.filter(Boolean).length;
      const teamPower = bountyDisplayTeamPower(v, i);
      const delta = bountyTeamPowerDelta(v, i);
      const oppPower = v.opponent?.power?.[i] || 0;
      const vsDiff = v.opponent ? teamPower - oppPower : 0;
      const vsTag = v.opponent
        ? vsDiff >= 2000
          ? { text: `战力优势 +${bountyFormatPower(vsDiff)}`, cls: "adv-win" }
          : vsDiff <= -2000
            ? { text: `战力劣势 ${bountyFormatPower(vsDiff)}`, cls: "adv-lose" }
            : { text: `势均力敌 ${vsDiff >= 0 ? "+" : ""}${bountyFormatPower(vsDiff)}`, cls: "adv-even" }
        : null;

      return `<article class="team-card tone-${meta.tone}">
        <header class="team-card-head">
          <div class="team-id-group">
            <span class="team-roman">${meta.roman}</span>
            <div>
              <div class="team-title-row">
                <h3>第 ${i + 1} 队 · ${meta.name}</h3>
                <span class="team-fill-pill ${filled === 6 ? "ready" : "warn"}">${filled} / 6</span>
              </div>
              <small>${meta.sub} · 前排 1–3 承伤 / 后排 4–6 输出</small>
            </div>
          </div>
          <div class="team-tools">
            <div class="team-power-box">
              <small>${bountyUI.dirty ? "实时战力" : "队伍战力"}</small>
              <strong>${bountyFormatPower(teamPower)}${delta !== 0 ? `<em class="power-delta ${delta > 0 ? "up" : "down"}">${delta > 0 ? "+" : ""}${bountyFormatPower(delta)}</em>` : ""}</strong>
            </div>
            <div class="team-btn-group">
              <button type="button" class="t-icon-btn" data-bounty-swap="${i},${i - 1}" title="第 ${i + 1} 队提前出场" aria-label="第 ${i + 1} 队提前出场" ${i === 0 || !editable ? "disabled" : ""}>↑</button>
              <button type="button" class="t-icon-btn" data-bounty-swap="${i},${i + 1}" title="第 ${i + 1} 队延后出场" aria-label="第 ${i + 1} 队延后出场" ${i === 2 || !editable ? "disabled" : ""}>↓</button>
              <button type="button" class="t-pill-btn" data-bounty-sort-team="${i}" title="按战力自动排位" ${!editable ? "disabled" : ""}>排位</button>
              <button type="button" class="t-pill-btn accent" data-bounty-edit="${i},0" ${!editable ? "disabled" : ""}>名册编队</button>
            </div>
          </div>
        </header>
        <div class="card-row">${team.map((id, j) => bountyCard(id, j, i, true, false)).join("")}</div>
        ${
          v.opponent
            ? `<div class="opponent-strip">
                <div class="opp-strip-head">
                  <span class="opp-tag">VS 对位 · ${esc(v.opponent.name)} 第 ${i + 1} 队</span>
                  <span class="opp-power">对手战力 <b>${bountyFormatPower(oppPower)}</b></span>
                  <span class="opp-adv ${vsTag.cls}">${vsTag.text}</span>
                  ${v.opponent.squads?.[i]?.length ? `<button type="button" class="t-pill-btn accent" data-bounty-compare="${i}">阵容对照</button>` : ''}
                </div>
                <div class="opp-mini-row">${(v.opponent.squads?.[i] || []).map((id, j) => bountyOpponentMiniCard(id, j)).join("")}</div>
              </div>`
            : v.match?.right_id === 0
              ? '<div class="bye-strip">✦ 本轮系统轮空，已锁定自动晋级资格</div>'
              : ""
        }
      </article>`;
    })
    .join("");
}

function bountyRosterDockMarkup(v) {
  const locked = bountyUI.busy || !bountyEditable(v) || !bountyDraftCurrent(v);
  const deployed = bountyDeployedMap(bountyUI.draft);
  const owned = bountyOwnedGirls().sort((a, b) => {
    if (bountyUI.rosterSort === "star") {
      const sd = (SAVE.girls[b.id]?.star || 0) - (SAVE.girls[a.id]?.star || 0);
      if (sd !== 0) return sd;
    }
    return bountyGirlPower(b.id) - bountyGirlPower(a.id);
  });
  const benchCount = owned.filter((g) => !deployed.has(g.id)).length;
  const activeHint = bountyUI.selectedSlot
    ? `点击伙伴 → 立即入驻 第${bountyUI.selectedSlot.team + 1}队·${bountyUI.selectedSlot.slot < 3 ? "前" : "后"}${bountyUI.selectedSlot.slot + 1}`
    : bountyUI.selectedReserve
      ? `已选「${bountyName(bountyUI.selectedReserve)}」→ 点击左侧任意阵位上阵`
      : "点选或拖拽伙伴上阵 · 拖回此处可下阵";

  return `<section class="roster-dock ${bountyUI.selectedSlot ? "awaiting-pick" : ""}" data-formation-bench="bounty" aria-label="伙伴出阵名册">
    <div class="dock-head">
      <div>
        <h3>出阵名册</h3>
        <small>已拥有 ${owned.length} 位 · 待命 ${benchCount} 位</small>
      </div>
      <div class="dock-quick-toggles">
        <button type="button" class="dock-chip ${bountyUI.rosterOnlyBench ? "on" : ""}" data-roster-bench-toggle>仅看替补</button>
        <button type="button" class="dock-chip" data-roster-sort-toggle>${bountyUI.rosterSort === "power" ? "按战力" : "按星级"}</button>
      </div>
    </div>
    <p class="dock-hint">${esc(activeHint)}</p>
    <div class="dock-filters">
      <input type="search" class="dock-search" data-roster-search placeholder="搜索伙伴名称…" aria-label="搜索伙伴名称" value="${esc(bountyUI.rosterSearch)}">
      <div class="rarity-pills" role="group" aria-label="稀有度筛选">
        ${["all", ...BOUNTY_RARITIES]
          .map(
            (r) =>
              `<button type="button" class="r-pill ${bountyUI.rosterRarity === r ? "active" : ""}" data-roster-rarity="${r}">${r === "all" ? "全部" : r}</button>`,
          )
          .join("")}
      </div>
    </div>
    <div class="roster-grid">
      ${owned
        .map((g) => {
          const pos = deployed.get(g.id);
          const elem = ELEM[g.elem];
          const power = bountyGirlPower(g.id);
          const selected = bountyUI.selectedReserve === g.id;
          const rarityCls = `rarity-${(g.rarity || "r").toLowerCase()}`;
          return `<button type="button" class="roster-card ${rarityCls} ${pos ? "is-deployed" : "is-bench"} ${selected ? "is-selected" : ""}" draggable="${!locked}" ${locked ? "disabled" : ""} data-formation-reserve="${esc(g.id)}" data-roster-name="${esc(g.name)}" data-roster-rarity="${esc(g.rarity || "")}" data-roster-deployed="${pos ? "1" : "0"}" aria-label="${esc(g.name)}，战力 ${power}${pos ? `，已在第 ${pos.team + 1} 队` : "，待命可上阵"}">
            <span class="rc-art">
              <img src="${esc(g.img)}" alt="" loading="lazy" draggable="false">
              ${elem ? `<i class="rc-elem" style="--el:${elem.color}">${elem.name}</i>` : ""}
              <span class="rc-state ${pos ? `t-${pos.team + 1}` : "bench"}">${pos ? `${pos.team + 1}队` : "待命"}</span>
            </span>
            <span class="rc-name">${esc(g.name)}</span>
            <small class="rc-power">${bountyFormatCompact(power)}</small>
          </button>`;
        })
        .join("")}
    </div>
  </section>`;
}

function bountyMiniSummaryMarkup(v) {
  const first = v.rewards?.[0];
  const topBoard = (v.board || []).slice(0, 3);
  const recent = (v.history || [])[0];
  return `<section class="dock-summary-card">
    <div class="ds-head">
      <div class="ds-title">${arenaImg("trophy", "ds-icon")}<h3>最新榜单 & 冠军赏金</h3></div>
      <button type="button" class="ds-link" data-bounty-tab="ranking">排行榜 →</button>
    </div>
    <div class="ds-leaders leader-preview">
      ${v.board_day || topBoard[0]?.day ? `<small>${esc(v.board_day || topBoard[0].day)} · 最终排名</small>` : ""}
      ${
        topBoard.length
          ? topBoard
              .map(
                (e) => `<div class="ds-leader-row ${e.user_id === Store.authUserId ? "is-me" : ""}">
                  <span class="ds-rank r-${e.rank <= 3 ? e.rank : "n"}">${e.rank}</span>
                  <div class="ds-leader-info">
                    <strong>${esc(e.name)}</strong>
                    <small>${e.status === "champion" ? "本届冠军" : `第 ${e.round} 轮 · ${e.wins || 0} 胜`}</small>
                  </div>
                  <span class="ds-tag">${e.status === "champion" ? "👑 夺冠" : `第${e.rank}名`}</span>
                </div>`,
              )
              .join("")
          : '<p class="ds-empty">首届比赛结束后公布榜单</p>'
      }
    </div>
    ${
      first
        ? `<div class="ds-prize-strip">
            <span class="ds-prize-label">第 1 名赏金</span>
            <div class="ds-prize-items">
              <span>${arenaImg("ticketLimited", "mini-item-ico")}×${first.tickets}</span>
              <span>${arenaImg("ticketGem", "mini-item-ico")}×${first.tickets}</span>
              <span>${arenaImg("ticketChip", "mini-item-ico")}×${first.tickets}</span>
              <span class="gold">${arenaImg("coin", "mini-item-ico")}${first.coins.toLocaleString()}</span>
            </div>
          </div>`
        : ""
    }
    ${
      recent
        ? `<div class="ds-recent-match">
            <button type="button" data-bounty-history title="查看比赛记录">
              <small>最近战报 · ${esc(recent.day)} 第 ${recent.round} 轮</small>
              <strong>${esc(recent.left_name)} ${recent.status === "bye" ? "轮空晋级" : `<em>${recent.left_score} : ${recent.right_score}</em> ${esc(recent.right_name)}`}</strong>
            </button>
            ${recent.status !== "bye" && recent.left_score + recent.right_score > 0 ? `<button type="button" class="ds-replay-btn" data-bounty-replay="1" data-bounty-day="${esc(recent.day)}" data-bounty-round="${recent.round}">▶ 回放</button>` : ""}
          </div>`
        : ""
    }
  </section>`;
}

function bountyArenaBannerMarkup(v) {
  const me = v.me;
  const editable = bountyEditable(v);
  const current = bountyDraftCurrent(v);
  const canSave = editable && current && !bountyUI.busy;
  const legal = bountyDraftLegal();
  const filledCount = bountyUI.draft.flat().filter(Boolean).length;
  const totalPower = bountyTotalPower(v);
  const totalDelta = bountyTotalDelta(v);
  const badge = bountyStatusBadge(v);
  const step = bountyPhaseStep(v);
  const flagshipGirl = bountyGirl(bountyUI.draft?.[0]?.[0]) || bountyGirl("c04") || GIRLS[0];

  const steps = [
    { id: 1, title: "报名编队", time: "全天开放" },
    { id: 2, title: "抽签配对", time: "19:30" },
    { id: 3, title: "三局两胜", time: "20:00" },
    { id: 4, title: "赏金发奖", time: "21:00" },
  ];

  return `<section class="arena-hero-deck">
    <div class="hero-stage-art" aria-hidden="true">
      <img class="hero-mascot" src="${esc(flagshipGirl?.battleImg || flagshipGirl?.img || "assets/gen/ui-dragon.webp")}" alt="">
      <div class="hero-mascot-glow"></div>
    </div>
    <div class="hero-main-info">
      <div class="hero-meta-row">
        <span class="status-badge tone-${badge.tone}">${esc(badge.text)}</span>
        <span class="day-chip">${esc(v.day.day)} · 每日三队争霸</span>
        ${v.day.round ? `<span class="day-chip accent">当前第 ${v.day.round} 轮</span>` : ""}
        <button type="button" class="rules-pill" data-bounty-refresh aria-label="刷新赛况">⟳ 刷新</button>
      </div>
      <p class="hero-countdown-line" data-bounty-countdown>${esc(bountyStatus(v))}</p>
      <div class="phase-stepper" aria-label="今日赛程阶段">
        ${steps
          .map(
            (s) => `<div class="phase-node ${step === s.id ? "active" : step > s.id ? "done" : ""}">
              <span class="pn-dot"></span>
              <div><strong>${s.title}</strong><small>${s.time}</small></div>
            </div>`,
          )
          .join("")}
      </div>
    </div>
    <div class="hero-action-cluster">
      <div class="hero-power-summary">
        <div>
          <small>三队总战力</small>
          <strong>${bountyFormatPower(totalPower)}${totalDelta !== 0 ? `<em class="power-delta ${totalDelta > 0 ? "up" : "down"}">${totalDelta > 0 ? "+" : ""}${bountyFormatPower(totalDelta)}</em>` : ""}</strong>
        </div>
        <div class="ready-meter ${legal ? "ok" : "warn"}">
          <small>出战人数</small>
          <strong data-bounty-legality>${filledCount} / 18 ${legal ? "就绪" : "未满"}</strong>
        </div>
      </div>
      <div class="hero-cta-row">
        <button type="button" class="btn-gold-cta ${bountyUI.dirty && legal && canSave ? "pulse" : ""}" data-bounty-save ${canSave && legal ? "" : "disabled"}>
          <span>${me ? (bountyUI.dirty ? "保存三队修改" : "保存三队配置") : "保存并立即报名"}</span>
          <i aria-hidden="true">✦</i>
        </button>
        <div class="hero-sub-actions">
          <button type="button" class="btn-ghost-sm" data-bounty-reload ${bountyUI.busy ? "disabled" : ""}>读取配置</button>
          ${
            me && v.day.status === "open" && Store.serverNow() < v.cutoff
              ? `<button type="button" class="btn-ghost-sm danger" data-bounty-cancel ${canSave ? "" : "disabled"}>取消报名</button>`
              : ""
          }
        </div>
      </div>
      ${!current ? '<p class="conflict-alert" role="alert">比赛轮次或服务器阵容已更新，请读取配置后再保存。</p>' : ""}
    </div>
  </section>`;
}

function bountyVsOverviewMarkup(v) {
  if (!v.opponent) return "";
  const myTotal = bountyTotalPower(v);
  const oppTotal = (v.opponent.power || []).reduce((a, b) => a + b, 0);
  let wins = 0;
  const bouts = [0, 1, 2].map((i) => {
    const diff = bountyDisplayTeamPower(v, i) - (v.opponent.power?.[i] || 0);
    if (diff >= 0) wins++;
    return {
      idx: i + 1,
      cls: diff >= 2000 ? "win" : diff <= -2000 ? "lose" : "even",
      label: diff >= 2000 ? "优势" : diff <= -2000 ? "劣势" : "均势",
    };
  });
  return `<section class="vs-overview-bar">
    <div class="vs-side ally">
      <small>我方三队总战力</small>
      <strong>${esc(v.me?.name || Store.profile?.name || "我方")} · ${bountyFormatPower(myTotal)}</strong>
    </div>
    <div class="vs-center">
      <span class="vs-emblem">VS</span>
      <div class="vs-bouts">
        ${bouts.map((b) => `<span class="vs-bout-pill ${b.cls}">第${b.idx}局 ${b.label}</span>`).join("")}
      </div>
      <small>预估 ${wins >= 2 ? "有望 2 胜晋级 · 可微调田忌赛马顺序" : "建议调换三队顺序争取两局优势"}</small>
    </div>
    <div class="vs-side enemy">
      <small>本轮配对对手</small>
      <strong>${esc(v.opponent.name)} · ${bountyFormatPower(oppTotal)}</strong>
    </div>
  </section>`;
}

function bountySelectionBannerMarkup() {
  if (bountyUI.selectedSlot) {
    const { team, slot } = bountyUI.selectedSlot;
    const id = bountyUI.draft?.[team]?.[slot];
    const name = id ? bountyName(id) : "空缺阵位";
    return `<div class="selection-banner active">
      <span class="sb-dot"></span>
      <p>已选中 <strong>第 ${team + 1} 队 · ${slot < 3 ? "前" : "后"}${slot + 1}「${esc(name)}」</strong> — 点击任意阵位即可秒换，或点击右侧名册直接换人</p>
      <div class="sb-actions">
        <button type="button" class="sb-btn accent" data-bounty-edit="${team},${slot}">筛选换人</button>
        <button type="button" class="sb-btn" data-bounty-clear-sel>取消选中</button>
      </div>
    </div>`;
  }
  if (bountyUI.selectedReserve) {
    return `<div class="selection-banner active">
      <span class="sb-dot"></span>
      <p>已选中待命伙伴 <strong>「${esc(bountyName(bountyUI.selectedReserve))}」</strong> — 点击左侧任意阵位即可立即上阵 / 互换</p>
      <div class="sb-actions">
        <button type="button" class="sb-btn" data-bounty-clear-sel>取消选中</button>
      </div>
    </div>`;
  }
  return `<div class="selection-banner idle">
    <span>✦ 便捷布阵：点两张卡秒换位置 · 拖拽跨队调阵 · 点击右侧名册快速替换 · 上方按钮可一键配队</span>
  </div>`;
}

function bountyArenaTabMarkup(v) {
  const editable = bountyEditable(v) && bountyDraftCurrent(v) && !bountyUI.busy;
  return `<div class="arena-tab-wrap">
    ${bountyArenaBannerMarkup(v)}
    ${bountyVsOverviewMarkup(v)}
    <div class="arena-workspace">
      <div class="squads-column">
        <div class="tactics-bar">
          <div class="tactics-group">
            <button type="button" class="tac-btn gold" data-bounty-auto="strongest" ${!editable ? "disabled" : ""}>⚡ 一键最强三队</button>
            <button type="button" class="tac-btn cyan" data-bounty-auto="balanced" ${!editable ? "disabled" : ""}>⚖ 均衡三队</button>
            <button type="button" class="tac-btn" data-bounty-rotate ${!editable ? "disabled" : ""}>↻ 队序轮换</button>
          </div>
          <div class="tactics-group">
            <span class="tac-label">整队互换</span>
            <button type="button" class="tac-swap-pill" data-bounty-swap="0,1" ${!editable ? "disabled" : ""}>1 ↔ 2</button>
            <button type="button" class="tac-swap-pill" data-bounty-swap="1,2" ${!editable ? "disabled" : ""}>2 ↔ 3</button>
            <button type="button" class="tac-swap-pill" data-bounty-swap="0,2" ${!editable ? "disabled" : ""}>1 ↔ 3</button>
            ${bountyUI.dirty && editable ? '<button type="button" class="tac-btn ghost" data-bounty-undo>↺ 撤销修改</button>' : ""}
          </div>
        </div>
        ${bountySelectionBannerMarkup()}
        <div class="teams-list">${bountyTeamsMarkup(v)}</div>
      </div>
      <aside class="dock-column">
        ${bountyRosterDockMarkup(v)}
        ${bountyMiniSummaryMarkup(v)}
      </aside>
    </div>
  </div>`;
}

function bountyBoardMarkup(v) {
  const board = v.board || [];
  const avatars = ["c04", "c03", "c09", "c15", "c07", "c16"];
  const podiumOrder = [1, 0, 2];
  const podiumCards = podiumOrder
    .map((idx) => {
      const place = idx + 1;
      const e = board.find(entry => entry.rank === place);
      const g = bountyGirl(avatars[idx % avatars.length]);
      if (!e) {
        return `<div class="podium-card place-${place} vacant">
          <span class="podium-rank-num">NO.${place}</span>
          <div class="podium-avatar empty">?</div>
          <strong>虚位以待</strong>
          <small>等待决出名次</small>
        </div>`;
      }
      return `<div class="podium-card place-${place} ${e.user_id === Store.authUserId ? "is-me" : ""}">
        ${place === 1 ? `<div class="podium-crown">${arenaImg("trophy", "podium-crown-img")}</div>` : ""}
        <span class="podium-rank-num">NO.${e.rank}</span>
        <div class="podium-avatar"><img src="${esc(g?.img || "")}" alt=""></div>
        <strong class="podium-name">${esc(e.name)}${e.user_id === Store.authUserId ? ' <em class="me-badge">我</em>' : ""}</strong>
        <span class="podium-status">${e.status === "champion" ? "本届冠军" : `第 ${e.round} 轮 · ${e.status === "active" ? "晋级中" : "已锁定"}`}</span>
        <span class="podium-power">胜场 ${e.wins || 0} · 轮空 ${e.byes || 0}</span>
      </div>`;
    })
    .join("");

  return `<section class="panel-stage ranking-stage">
    <header class="stage-heading">
      <div class="stage-heading-left">
        ${arenaImg("trophy", "stage-title-icon")}
        <div>
          <h2>群星荣耀榜 · 最终排名</h2>
          <p>${v.board_day || board[0]?.day ? `${esc(v.board_day || board[0].day)} · ` : ""}同轮淘汰者并列名次 · 展示最近完赛的前 100 位舰长</p>
        </div>
      </div>
      <button type="button" class="btn-outline-gold" data-bounty-tab="rewards">${arenaImg("medal", "btn-ico")} 查看段位赏金</button>
    </header>
    <div class="podium-stage">${podiumCards}</div>
    <div class="rank-list-card">
      <div class="rank-list-head">
        <span>名次</span><span>参赛舰长</span><span>赛事进度</span><span>胜场</span><span>最终状态</span>
      </div>
      <div class="rank-list-body">
        ${
          board.length
            ? board
                .map((e, idx) => {
                  const g = bountyGirl(avatars[idx % avatars.length]);
                  const isMe = e.user_id === Store.authUserId;
                  return `<div class="rank-row ${isMe ? "is-me" : ""} ${e.rank <= 3 ? `top-${e.rank}` : ""}">
                    <span class="rr-rank"><b>#${e.rank}</b></span>
                    <span class="rr-player">
                      <img src="${esc(g?.img || "")}" alt="">
                      <strong>${esc(e.name)}</strong>
                      ${isMe ? '<em class="me-badge">我</em>' : ""}
                    </span>
                    <span class="rr-round">第 ${e.round} 轮</span>
                    <span class="rr-power">${e.wins || 0}</span>
                    <span class="rr-status"><i class="st-pill ${e.status === "champion" ? "champ" : e.status === "active" ? "live" : "done"}">${e.status === "champion" ? "本届冠军" : e.status === "active" ? "激战中" : "名次已锁定"}</i></span>
                  </div>`;
                })
                .join("")
            : '<div class="empty-stage-box">首届比赛结束后公布最终名次。</div>'
        }
      </div>
    </div>
  </section>`;
}

function bountyRewardsMarkup(v) {
  const myRank = v.me?.rank || 0;
  const champion = v.rewards?.[0];
  const tierNames = ["冠军荣耀", "亚军殿堂", "季军赏金"];
  return `<section class="panel-stage rewards-stage">
    <header class="stage-heading">
      <div class="stage-heading-left">
        ${arenaImg("medal", "stage-title-icon")}
        <div>
          <h2>段位赏金奖励</h2>
          <p>每日比赛结束且到达 21:00 后，按最终锁定名次通过游戏邮件自动发放</p>
        </div>
      </div>
      <button type="button" class="btn-outline-gold" data-bounty-tab="shop">${arenaImg("shop", "btn-ico")} 前往赏金商店</button>
    </header>
    <div class="reward-hero-banner">
      <div class="rhb-left">
        ${arenaImg("trophy", "rhb-trophy")}
        <div>
          <h3>${myRank ? `当前已锁定 · 第 ${myRank} 名` : "登顶天空竞技场，赢取丰厚抽卡券与赏金币"}</h3>
          <p>三队三局两胜制${champion ? ` · 冠军可获得三类抽卡券各 ${champion.tickets} 张与 ${champion.coins.toLocaleString()} 赏金币` : ""}</p>
        </div>
      </div>
      <button type="button" class="rhb-badge" data-nav="page-mail">前往奖励邮件 →</button>
    </div>
    <div class="reward-tiers">
      ${(v.rewards || [])
        .map((r, i) => {
          const prevMax = i ? v.rewards[i - 1].max_rank : 0;
          const rangeLabel = r.max_rank
            ? prevMax + 1 === r.max_rank
              ? `第 ${r.max_rank} 名`
              : `第 ${prevMax + 1} – ${r.max_rank} 名`
            : "其余名次";
          const isCurrent =
            myRank > 0 &&
            (r.max_rank ? myRank > prevMax && myRank <= r.max_rank : myRank > prevMax);
          const tierCls = i === 0 ? "tier-1" : i === 1 ? "tier-2" : i === 2 ? "tier-3" : "tier-n";
          return `<article class="reward-tier-card ${tierCls} ${isCurrent ? "is-current" : ""}">
            <div class="rt-rank">
              <span class="rt-label">${rangeLabel}</span>
              <small>${tierNames[i] || "段位赏金"}</small>
              ${isCurrent ? '<em class="rt-me-tag">当前档位</em>' : ""}
            </div>
            <div class="rt-loot-grid">
              <div class="loot-tile tone-crimson">
                ${arenaImg("ticketLimited", "loot-ico")}
                <div><strong>× ${r.tickets}</strong><small>限定券</small></div>
              </div>
              <div class="loot-tile tone-cyan">
                ${arenaImg("ticketGem", "loot-ico")}
                <div><strong>× ${r.tickets}</strong><small>宝石抽卡券</small></div>
              </div>
              <div class="loot-tile tone-violet">
                ${arenaImg("ticketChip", "loot-ico")}
                <div><strong>× ${r.tickets}</strong><small>芯片抽卡券</small></div>
              </div>
              <div class="loot-tile tone-gold">
                ${arenaImg("coin", "loot-ico")}
                <div><strong>${r.coins.toLocaleString()}</strong><small>赏金币</small></div>
              </div>
            </div>
          </article>`;
        })
        .join("")}
    </div>
  </section>`;
}

function bountyShopMarkup(v) {
  const coins = SAVE.mats.bounty_coin || 0;
  const filter = bountyUI.shopFilter;
  const offers = (v.offers || []).filter(o => filter === "all" || (o.resource.startsWith("shard:")
    ? bountyGirl(o.resource.slice(6))?.rarity === filter : filter === "chests"));
  return `<section class="panel-stage shop-stage">
    <header class="stage-heading">
      <div class="stage-heading-left">
        ${arenaImg("shop", "stage-title-icon")}
        <div>
          <h2>赏金兑换商店</h2>
          <p>每周随机上架 6 位伙伴的碎片，每种稀有度各 1 位。自选宝箱可在背包中开启。</p>
        </div>
      </div>
      <div class="shop-wallet-pill">
        ${arenaImg("coin", "wallet-ico")}
        <div>
          <small>当前赏金币</small>
          <strong>${coins.toLocaleString()}</strong>
        </div>
        <span class="reset-tag">每周一 00:00 重置</span>
      </div>
    </header>
    <nav class="rarity-pills shop-filters" aria-label="商品分类">${["all", "chests", ...BOUNTY_RARITIES].map(key => `<button type="button" class="r-pill ${filter === key ? "active" : ""}" data-bounty-shop-filter="${key}" aria-pressed="${key === filter}">${({all:"全部", chests:"自选宝箱"})[key] || key}</button>`).join("")}</nav>
    <div class="shop-grid">
      ${offers
        .map((o) => {
          const shard = o.resource.startsWith("shard:");
          const id = shard ? o.resource.slice(6) : o.resource;
          const g = shard ? bountyGirl(id) : null;
          const label = shard ? bountyName(id) : itemInfo(id).name;
          const elem = g?.elem ? ELEM[g.elem] : null;
          const own = SAVE.girls[id] || { shards: 0, star: 0 };
          const need = RARITY[g?.rarity]?.shardToUnlock || 80;
          const pct = Math.min(100, Math.round(((own.shards || 0) / need) * 100));
          const bought = SAVE.bounty?.bought?.[o.id] || 0;
          const left = Math.max(0, o.limit - bought);
          const maxBuy = Math.min(left, Math.floor(coins / o.price));
          const soldOut = left <= 0;
          const poor = coins < o.price;
          const rarityCls = `rarity-${(g?.rarity || "ssr").toLowerCase()}`;
          return `<article class="shop-card ${rarityCls} ${soldOut ? "is-soldout" : ""}" data-offer-kind="${shard ? "shard" : "chest"}">
            <div class="shop-portrait">
              ${shard ? (g?.img ? `<img src="${esc(g.img)}" alt="" loading="lazy">` : "") : itemIcon(id)}
              <div class="shop-portrait-fade"></div>
              <div class="shop-top-tags">
                ${elem ? `<span class="shop-elem" style="--el:${elem.color}">${elem.name}</span>` : ""}
                <span class="shop-rarity">${shard ? esc(g?.rarity || "") : "自选宝箱"}</span>
              </div>
              <span class="shop-amount-pill">${shard ? "碎片" : "宝箱"} ×${o.amount}</span>
              <div class="shop-name-overlay">
                <h3>${esc(label)}</h3>
                <small>${shard ? (own.star > 0 ? `已入队 · ★${own.star} 星` : "待合成解锁") : "在背包中自选奖励"}</small>
              </div>
            </div>
            <div class="shop-body">
              <div class="shard-progress">
                <div class="sp-label">
                  <span>${shard ? "已持有碎片" : "已持有宝箱"}</span>
                  <strong>${shard ? `${own.shards || 0} / ${need} 片` : `${SAVE.mats[id] || 0} 个`}</strong>
                </div>
                ${shard ? `<div class="sp-track"><i style="width:${pct}%"></i></div>` : ""}
              </div>
              <div class="shop-quota-row">
                <span>本周限购</span>
                <div class="quota-pips" aria-label="已购 ${bought} / ${o.limit}">
                  ${Array.from({ length: o.limit }, (_, k) => `<i class="${k < bought ? "used" : "avail"}"></i>`).join("")}
                  <strong>${left} / ${o.limit} 剩</strong>
                </div>
              </div>
              <div class="shop-price-row">
                <span class="shop-price">${arenaImg("coin", "price-ico")}<b>${o.price.toLocaleString()}</b></span>
                <div class="shop-btn-group">
                  <button type="button" class="shop-buy-btn" data-bounty-buy="${esc(o.id)}" ${bountyUI.busy || soldOut || poor ? "disabled" : ""}>
                    ${soldOut ? "本周已售罄" : poor ? "余额不足" : "兑换 ×1"}
                  </button>
                  ${
                    !soldOut && maxBuy >= 2
                      ? `<button type="button" class="shop-max-btn" data-bounty-buy-max="${esc(o.id)}" title="一次兑换剩余可购 ${maxBuy} 份" ${bountyUI.busy ? "disabled" : ""}>换满 ×${maxBuy}</button>`
                      : ""
                  }
                </div>
              </div>
            </div>
          </article>`;
        })
        .join("") || '<p class="empty-stage-box">此分类暂无商品</p>'}
    </div>
    <p class="shop-footnote">✦ 强者世界角色不参与常规赏金兑换 · 合成与升星碎片门槛依角色稀有度为准</p>
  </section>`;
}

function bountyWonMatch(match) {
  if (match.status === "bye") return true;
  return match.right_id === Store.authUserId ? match.right_score > match.left_score : match.left_score > match.right_score;
}

function bountyHistoryMarkup(history) {
  const list = history || [];
  if (!list.length) {
    return '<div class="empty-stage-box">最近 7 天尚无已结束轮次战报，参与每日 20:00 赛事即可自动收录精彩回放！</div>';
  }
  return list
    .map((m) => {
      const isBye = m.status === "bye";
      const totalBouts = (m.left_score || 0) + (m.right_score || 0);
      const won = bountyWonMatch(m);
      return `<article class="match-card ${isBye ? "is-bye" : won ? "is-win" : "is-lose"}">
        <div class="mc-header">
          <div class="mc-round-meta">
            <span class="mc-result-pill ${isBye ? "bye" : won ? "win" : "lose"}">${isBye ? "轮空晋级" : won ? "对决胜利" : "对决惜败"}</span>
            <strong>${esc(m.day)} · 第 ${m.round} 轮</strong>
          </div>
          <span class="mc-format">三局两胜 · 自动赛程</span>
        </div>
        ${
          isBye
            ? `<div class="mc-bye-body">${esc(m.left_name)} 轮空晋级，直接进入下一轮</div>`
            : `<div class="mc-scoreboard">
                <div class="mc-player left">
                  <small>蓝方</small>
                  <strong>${esc(m.left_name)}</strong>
                </div>
                <div class="mc-score">
                  <b class="${m.left_score > m.right_score ? "lead" : ""}">${m.left_score}</b>
                  <span>:</span>
                  <b class="${m.right_score > m.left_score ? "lead" : ""}">${m.right_score}</b>
                </div>
                <div class="mc-player right">
                  <small>红方</small>
                  <strong>${esc(m.right_name)}</strong>
                </div>
              </div>
              <div class="mc-bouts">
                ${[1, 2, 3]
                  .map((n) => {
                    const played = n <= totalBouts;
                    return `<button type="button" class="bounty-record-button ${played ? "playable" : "unplayed"}" data-bounty-replay="${n}" data-bounty-day="${esc(m.day)}" data-bounty-round="${m.round}" ${played ? "" : "disabled"}>
                      <span class="play-tri">${played ? "▶" : "—"}</span>
                      <span>第 ${n} 局${played ? " 战报回放" : " · 未进行"}</span>
                    </button>`;
                  })
                  .join("")}
              </div>`
        }
      </article>`;
    })
    .join("");
}

function bountyHistoryTabMarkup(v) {
  const list = v.history || [];
  const wins = list.filter(bountyWonMatch).length;
  return `<section class="panel-stage history-stage">
    <header class="stage-heading">
      <div class="stage-heading-left">
        ${arenaImg("replay", "stage-title-icon")}
        <div>
          <h2>对决战报大厅</h2>
          <p>收录最近 7 天全部轮次战绩（超过 7 天自动清理），点击任意已进行局次即可进入实景动画回放</p>
        </div>
      </div>
      <div class="history-stats-pills">
        <span>共 <b>${list.length}</b> 场记录</span>
        <span class="win">胜场 <b>${wins}</b></span>
      </div>
    </header>
    <div class="match-list">${bountyHistoryMarkup(list)}</div>
  </section>`;
}

function bountyMarkup(v) {
  const tab = bountyUI.tab || "arena";
  const coins = SAVE.mats.bounty_coin || 0;
  const canSave = bountyEditable(v) && bountyDraftCurrent(v) && !bountyUI.busy;
  const legal = bountyDraftLegal();
  const filledCount = bountyUI.draft.flat().filter(Boolean).length;
  const shopAffordable = (v.offers || []).filter((o) => {
    const bought = SAVE.bounty?.bought?.[o.id] || 0;
    return bought < o.limit && coins >= o.price;
  }).length;
  const historyCount = (v.history || []).length;

  const navItems = [
    { key: "arena", title: "出战编队", art: "swords", badge: bountyUI.dirty ? "待存" : filledCount < 18 ? `${filledCount}/18` : "" },
    { key: "ranking", title: "荣耀排行", art: "trophy", badge: "" },
    { key: "rewards", title: "段位赏金", art: "medal", badge: "" },
    { key: "shop", title: "赏金商店", art: "shop", badge: shopAffordable ? `${shopAffordable}` : "" },
    { key: "history", title: "对决战报", art: "replay", badge: historyCount ? `${historyCount}` : "" },
  ];

  const panels = { arena: bountyArenaTabMarkup, ranking: bountyBoardMarkup, rewards: bountyRewardsMarkup, shop: bountyShopMarkup, history: bountyHistoryTabMarkup };

  return `<div class="arena-shell">
    <header class="arena-topbar">
      <div class="topbar-brand">
        ${arenaImg("crest", "topbar-crest", "赏金竞技场")}
        <div class="topbar-title">
          <h1>赏金竞技场</h1>
          <small>STARFROST COLOSSEUM</small>
        </div>
      </div>
      <nav class="arena-nav" aria-label="赏金竞技场栏目">
        ${navItems
          .map(
            (item) => `<button type="button" class="nav-pill ${tab === item.key ? "active" : ""}" data-bounty-tab="${item.key}" aria-pressed="${tab === item.key}">
              ${arenaImg(item.art, "nav-pill-ico")}
              <span>${item.title}</span>
              ${item.badge ? `<em class="nav-badge ${item.key === "arena" && bountyUI.dirty ? "warn" : ""}">${esc(item.badge)}</em>` : ""}
            </button>`,
          )
          .join("")}
      </nav>
      <div class="topbar-utilities">
        <button type="button" class="coin-pill" data-bounty-tab="shop" title="前往赏金商店">
          ${arenaImg("coin", "coin-pill-ico")}
          <strong>${coins.toLocaleString()}</strong>
          <small>赏金币</small>
        </button>
        <button type="button" class="rules-pill" data-bounty-back>‹ 返回</button>
        <button type="button" class="rules-pill" data-bounty-rules aria-label="玩法说明">规则</button>
      </div>
    </header>

    <div class="arena-content">
      <div class="tab-panel" id="bounty-${tab}">${panels[tab](v)}</div>
    </div>

    ${
      tab === "arena" && bountyUI.dirty && canSave
        ? `<div class="dirty-float-bar" role="status">
            <div class="dfb-info">
              <span class="dfb-dot"></span>
              <span>三队阵容有未保存变动 · 当前总战力 <strong>${bountyFormatPower(bountyTotalPower(v))}</strong>（${filledCount}/18）</span>
            </div>
            <div class="dfb-actions">
              <button type="button" class="dfb-undo" data-bounty-undo>撤销</button>
              <button type="button" class="dfb-save" data-bounty-save ${legal ? "" : "disabled"}>${legal ? (v.me ? "保存三队配置 ✓" : "保存并报名 ✓") : `还差 ${18 - filledCount} 人`}</button>
            </div>
          </div>`
        : ""
    }
    <dialog class="bounty-dialog" aria-label="赏金竞技场详情"></dialog>
  </div>`;
}

function bountyOpenDialog(content) {
  const dialog = document.querySelector("#bounty-body .bounty-dialog");
  if (!dialog) return;
  dialog.innerHTML = content;
  window.UI?.enhanceContainer?.(dialog);
  dialog.oncancel = () => { bountyUI.picker = null; bountyUI.confirmAction = null; };
  dialog.onclose = () => { if (!dialog.open && dialog.isConnected) { bountyUI.picker = null; bountyUI.confirmAction = null; } };
  if (!dialog.open) dialog.showModal();
}

function bountyCloseDialog() {
  const dialog = document.querySelector("#bounty-body .bounty-dialog");
  if (dialog?.open) dialog.close();
  bountyUI.picker = null;
  bountyUI.confirmAction = null;
}

function bountyDialogHeading(title, subtitle = "") {
  return `<div class="modal-head">
    <div>
      <h2>${title}</h2>
      ${subtitle ? `<p>${subtitle}</p>` : ""}
    </div>
    <button type="button" class="dialog-close-btn" data-bounty-close aria-label="关闭">✕</button>
  </div>`;
}

function bountyConfirmDialog({ title, message, confirmText = "确认", danger = false, onConfirm }) {
  bountyUI.confirmAction = onConfirm;
  bountyOpenDialog(`
    ${bountyDialogHeading(title)}
    <div class="modal-body confirm-body">
      <p>${esc(message)}</p>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn-modal-cancel" data-bounty-close>取消</button>
      <button type="button" class="btn-modal-confirm ${danger ? "danger" : ""}" data-bounty-confirm-ok>${esc(confirmText)}</button>
    </div>
  `);
}

function bountyRenderPicker() {
  const p = bountyUI.picker;
  if (!p) return;
  const deployed = bountyDeployedMap(p.teams);
  const owned = bountyOwnedGirls().sort((a, b) => bountyGirlPower(b.id) - bountyGirlPower(a.id));
  const curTeamPow = bountyTeamDraftPower(p.teams[p.team]);

  bountyOpenDialog(`
    ${bountyDialogHeading(
      `战术编队名册 · 第 ${p.team + 1} 队（${TEAM_META[p.team].name}）`,
      "点击上方阵位选中目标，点击下方伙伴即刻换入（已上阵伙伴将自动互换位置）",
    )}
    <div class="modal-body">
      <div class="modal-team-tabs">
        ${[0, 1, 2]
          .map(
            (ti) => `<button type="button" class="mtt-btn ${p.team === ti ? "active" : ""}" data-picker-team="${ti}">
              <span>第 ${ti + 1} 队 · ${TEAM_META[ti].name}</span>
              <small>${bountyFormatCompact(bountyTeamDraftPower(p.teams[ti]))}</small>
            </button>`,
          )
          .join("")}
        <span class="mtt-power">当前队战力 <b>${bountyFormatPower(curTeamPow)}</b></span>
      </div>
      <div class="modal-team">
        ${p.teams[p.team]
          .map(
            (id, j) => `<div class="${j === p.slot ? "selected" : ""}">
              ${bountyCard(id, j, p.team, true, true)}
            </div>`,
          )
          .join("")}
      </div>
      <div class="picker-tools">
        <input type="search" data-bounty-search placeholder="搜索伙伴名称…" aria-label="搜索角色名称" value="${esc(p.search || "")}">
        <div class="rarity-pills">
          ${["all", ...BOUNTY_RARITIES]
            .map(
              (r) => `<button type="button" class="r-pill ${(p.rarity || "all") === r ? "active" : ""}" data-picker-rarity-btn="${r}">${r === "all" ? "全部" : r}</button>`,
            )
            .join("")}
        </div>
        <button type="button" class="dock-chip ${p.onlyBench ? "on" : ""}" data-picker-bench-toggle>仅看未上阵</button>
      </div>
      <div class="picker-grid" data-formation-bench="bounty">
        ${owned
          .map((g) => {
            const pos = deployed.get(g.id);
            const elem = ELEM[g.elem];
            const power = bountyGirlPower(g.id);
            const rarityCls = `rarity-${(g.rarity || "r").toLowerCase()}`;
            return `<button type="button" class="unit-card ${rarityCls} ${pos ? "in-team" : ""}" draggable="true" data-bounty-pick="${esc(g.id)}" data-picker-name="${esc(g.name)}" data-picker-rarity="${esc(g.rarity || "")}" data-picker-deployed="${pos ? "1" : "0"}">
              <span class="card-art-wrap">
                ${g.img ? `<img class="unit-image" src="${esc(g.img)}" alt="" loading="lazy" draggable="false">` : '<span class="empty-portrait">✦</span>'}
                <span class="card-vignette"></span>
              </span>
              <span class="unit-pos ${pos ? `team-tag-${pos.team + 1}` : "pos-bench"}">${pos ? `${pos.team + 1}队·${pos.slot < 3 ? "前" : "后"}${pos.slot + 1}` : "待命"}</span>
              <span class="unit-badges">${elem ? `<span class="unit-elem" style="--el:${elem.color}">${elem.name}</span>` : ""}<span class="unit-rarity">${esc(g.rarity || "")}</span></span>
              <span class="unit-caption">
                <strong>${esc(g.name)}</strong>
                <small>★${SAVE.girls[g.id]?.star || 1} · ${bountyFormatCompact(power)}</small>
              </span>
            </button>`;
          })
          .join("")}
      </div>
    </div>
    <div class="modal-footer">
      <span class="mf-note">点击确认后应用到草稿，退出后别忘保存三队配置</span>
      <button type="button" class="btn-modal-cancel" data-bounty-close>取消</button>
      <button type="button" class="btn-modal-confirm" data-bounty-apply>确认三队调整 ✓</button>
    </div>
  `);
  bountyPickerFilter();
}

function bountyRosterFilter() {
  const q = (bountyUI.rosterSearch || "").trim().toLocaleLowerCase();
  const r = bountyUI.rosterRarity || "all";
  const onlyBench = bountyUI.rosterOnlyBench;
  const grid = document.querySelector("#page-bounty .roster-grid");
  if (!grid) return;
  let visible = 0;
  grid.querySelectorAll("[data-formation-reserve]").forEach((card) => {
    const matchName = card.dataset.rosterName.toLocaleLowerCase().includes(q);
    const matchRarity = r === "all" || card.dataset.rosterRarity === r;
    const matchBench = !onlyBench || card.dataset.rosterDeployed !== "1";
    card.hidden = !(matchName && matchRarity && matchBench);
    if (!card.hidden) visible++;
  });
  grid.querySelector(".roster-empty")?.remove();
  if (!visible) {
    grid.insertAdjacentHTML("beforeend", '<p class="roster-empty">没有符合筛选条件的伙伴</p>');
  }
}

function bountyPickerFilter(event) {
  const el = event?.target;
  if (el?.hasAttribute("data-roster-search")) {
    bountyUI.rosterSearch = el.value;
    bountyRosterFilter();
    return;
  }
  const p = bountyUI.picker;
  if (!p) return;
  if (el?.hasAttribute("data-bounty-search")) p.search = el.value;
  let count = 0;
  document.querySelectorAll("#page-bounty [data-bounty-pick]").forEach((card) => {
    const matchName = card.dataset.pickerName
      .toLocaleLowerCase()
      .includes((p.search || "").trim().toLocaleLowerCase());
    const matchRarity = !p.rarity || p.rarity === "all" || card.dataset.pickerRarity === p.rarity;
    const matchBench = !p.onlyBench || card.dataset.pickerDeployed !== "1";
    card.hidden = !(matchName && matchRarity && matchBench);
    if (!card.hidden) count++;
  });
  const grid = document.querySelector("#bounty-body .picker-grid");
  if (!grid) return;
  grid.querySelector(".empty")?.remove();
  if (!count) {
    grid.insertAdjacentHTML("beforeend", '<p class="empty" role="status">没有符合条件的伙伴</p>');
  }
}

function paintBounty() {
  const body = document.getElementById("bounty-body");
  if (!body || !bountyUI.view) return;
  const prevRosterScroll = body.querySelector(".roster-grid")?.scrollTop || 0;
  const prevPagesScroll = document.getElementById("pages")?.scrollTop || 0;

  body.innerHTML = bountyMarkup(bountyUI.view);
  body.onclick = bountyClick;
  body.onchange = bountyPickerFilter;
  body.oninput = bountyPickerFilter;
  bountyRosterFilter();
  window.UI?.enhanceContainer?.(body);

  const newRoster = body.querySelector(".roster-grid");
  if (newRoster && prevRosterScroll) newRoster.scrollTop = prevRosterScroll;
  const pages = document.getElementById("pages");
  if (pages && prevPagesScroll) pages.scrollTop = prevPagesScroll;
}

function resetBountyDraft(v) {
  const teams = v.me?.squads || SAVE.bounty?.squads || [];
  bountyUI.draft = Array.from({ length: 3 }, (_, i) =>
    Array.from(
      { length: 6 },
      (_, j) => teams[i]?.[j] || (i === 0 ? SAVE.squad[j] || "" : ""),
    ),
  );
  bountyUI.dirty = false;
  bountyUI.version = v.me?.version || 0;
  bountyUI.choice = v.intent_choice;
  bountyClearSelection();
}

function bountyTick() {
  clearTimeout(bountyUI.clock);
  if (
    bountyUI.epoch !== Store.sessionEpoch ||
    document.body.dataset.page !== "page-bounty" ||
    document.hidden ||
    !bountyUI.view
  )
    return;
  const body = document.getElementById("bounty-body");
  const label = body?.querySelector("[data-bounty-countdown]");
  const statusText = bountyStatus(bountyUI.view);
  if (label && label.textContent !== statusText) label.textContent = statusText;
  if (!bountyEditable() || !bountyDraftCurrent()) {
    body
      ?.querySelectorAll(
        "[data-bounty-team],[data-bounty-edit],[data-bounty-swap],[data-bounty-save],[data-bounty-cancel],[data-bounty-auto],[data-bounty-rotate],[data-bounty-sort-team],[data-formation-reserve],[data-bounty-pick],[data-bounty-apply]",
      )
      .forEach((el) => { if (!el.disabled) el.disabled = true; });
  }
  bountyUI.clock = setTimeout(bountyTick, 1000);
}

function bountyPollInterval(view = bountyUI.view) {
  const now = Store.serverNow();
  const status = view?.day?.status;
  let base = 20000;
  if (!view || status === "completed" || status === "settled") {
    base = 30000;
  } else if (
    status === "locked" ||
    now >= view.lock_at ||
    now >= view.start ||
    (status === "open" && now >= view.cutoff)
  ) {
    base = 8000;
  }
  return bountyUI.failures ? Math.min(60000, base * 2 ** bountyUI.failures) : base;
}

async function renderBounty(discardDraft = false) {
  if (document.body.dataset.page !== "page-bounty" || document.hidden || !requireGame()) return;
  const epoch = Store.sessionEpoch;
  if (bountyUI.epoch !== epoch) {
    stopBountyUpdates();
    Object.assign(bountyUI, {
      epoch,
      view: null,
      lastViewSig: "",
      draft: null,
      dirty: false,
      busy: false,
      version: 0,
      choice: "",
      read: null,
      failures: 0,
      tab: "arena",
      picker: null,
      selectedSlot: null,
      selectedReserve: null,
      confirmAction: null,
      rosterSearch: "", rosterRarity: "all", rosterOnlyBench: false, rosterSort: "power", shopFilter: "all",
    });
  }
  if (bountyUI.busy) return;
  if (bountyUI.read) {
    if (discardDraft) { bountyUI.request++; bountyUI.read.discardDraft = true; }
    if (bountyUI.read.request !== bountyUI.request) bountyUI.read.queued = true;
    return bountyUI.read.promise;
  }
  clearTimeout(bountyUI.timer);
  const read = { epoch, request: ++bountyUI.request, queued: false };
  bountyUI.read = read;
  const body = document.getElementById("bounty-body");
  if (!bountyUI.view) {
    body.innerHTML = '<div class="arena-loading"><p role="status">正在连接星辉竞技场…</p><button class="rules-pill" onclick="navigateBackFromSubpage()">‹ 返回</button></div>';
  }
  const current = () =>
    epoch === Store.sessionEpoch &&
    read.request === bountyUI.request &&
    document.body.dataset.page === "page-bounty" &&
    !document.hidden;
  read.promise = (async () => {
    try {
      const view = await Store.api(SITE.ep.bounty, "GET");
      if (!current()) return;
      if (view.save && Store.applyState(view) === false) return;
      bountyUI.failures = 0;
      const newDay = bountyUI.view?.day.day !== view.day.day;
      // Server time and save revisions advance on polls even while the bracket is unchanged.
      const {save, server_now, revision, ...tournament} = view;
      const sig = JSON.stringify([tournament, SAVE.bounty, SAVE.mats, GIRLS.map(g => [SAVE.girls[g.id]?.star, SAVE.girls[g.id]?.shards, bountyGirlPower(g.id)])]);
      const changed = sig !== bountyUI.lastViewSig;
      bountyUI.view = view;
      if (newDay) bountyCloseDialog();
      if (discardDraft || newDay || !bountyUI.draft || (!bountyUI.dirty && !bountyUI.picker && !bountyDraftCurrent(view))) resetBountyDraft(view);
      const modalOpen = Boolean(body.querySelector("dialog[open]"));
      const typingSearch = document.activeElement?.hasAttribute("data-roster-search");
      if ((changed || discardDraft) && !modalOpen && (!typingSearch || !bountyEditable() || !bountyDraftCurrent() || discardDraft)) {
        bountyUI.lastViewSig = sig;
        paintBounty();
      }
      bountyTick();
      renderTopbar();
    } catch (e) {
      if (current()) {
        bountyUI.failures = Math.min(3, bountyUI.failures + 1);
        if (bountyUI.failures === 1) toast(e.message);
        if (!bountyUI.view) {
          body.innerHTML =
            '<div class="arena-loading"><p role="status">暂时无法连接竞技场，正在等待重连。</p><button class="btn-outline-gold" onclick="renderBounty()">重试连接</button><button class="rules-pill" onclick="navigateBackFromSubpage()">‹ 返回</button></div>';
        }
      }
    } finally {
      if (bountyUI.read === read) {
        bountyUI.read = null;
        if (
          epoch === Store.sessionEpoch &&
          document.body.dataset.page === "page-bounty" &&
          !document.hidden &&
          !bountyUI.busy
        ) {
          if (read.queued) return renderBounty(Boolean(read.discardDraft));
          clearTimeout(bountyUI.timer);
          bountyUI.timer = setTimeout(
            renderBounty,
            bountyPollInterval(),
          );
        }
      }
    }
  })();
  return read.promise;
}

function swapBountyTeams(i, j) {
  if (
    bountyUI.busy ||
    !bountyEditable() ||
    !bountyDraftCurrent() ||
    ![0, 1, 2].includes(i) ||
    ![0, 1, 2].includes(j) ||
    i === j
  )
    return;
  [bountyUI.draft[i], bountyUI.draft[j]] = [bountyUI.draft[j], bountyUI.draft[i]];
  bountyUI.dirty = true;
  bountyClearSelection();
  toast(`已互换 第 ${i + 1} 队 ↔ 第 ${j + 1} 队出场顺序`, "cyan");
  paintBounty();
}

function bountyOpenPickerAt(team, slot) {
  if (!bountyEditable() || !bountyDraftCurrent()) return;
  bountyClearSelection();
  bountyUI.picker = {
    team,
    slot,
    search: "",
    rarity: "all",
    onlyBench: false,
    teams: bountyUI.draft.map((t) => [...t]),
  };
  bountyRenderPicker();
}

async function bountyClick(event) {
  const control = event.target.closest("button");
  if (!control) return;

  if (control.hasAttribute("data-bounty-close")) {
    bountyCloseDialog();
    return;
  }
  if (
    control.disabled ||
    bountyUI.busy ||
    !Store.ready() || document.body.dataset.page !== "page-bounty" ||
    bountyUI.epoch !== Store.sessionEpoch
  )
    return;

  const v = bountyUI.view;
  const epoch = Store.sessionEpoch;

  if (control.hasAttribute("data-bounty-confirm-ok")) {
    const fn = bountyUI.confirmAction;
    bountyCloseDialog();
    if (fn) await fn();
    return;
  }
  if (control.dataset.nav) return nav(control.dataset.nav);
  if (control.hasAttribute("data-bounty-back")) return navigateBackFromSubpage();
  if (control.hasAttribute("data-bounty-refresh")) return renderBounty();
  if (control.hasAttribute('data-bounty-compare')) return previewBountyTeam(v, Number(control.dataset.bountyCompare));
  if (control.hasAttribute("data-bounty-history")) return bountyOpenDialog(`${bountyDialogHeading("我的比赛记录", "最近 7 天")}<div class="modal-body match-list">${bountyHistoryMarkup(v.history)}</div>`);
  if (control.dataset.bountyShopFilter) { bountyUI.shopFilter = control.dataset.bountyShopFilter; paintBounty(); return; }

  if (control.dataset.bountyTab) {
    bountyUI.tab = control.dataset.bountyTab;
    bountyClearSelection();
    paintBounty();
    const pages = document.getElementById("pages");
    if (pages) pages.scrollTop = 0;
    document.querySelector(`#bounty-body .arena-nav [data-bounty-tab="${bountyUI.tab}"]`)?.focus({preventScroll: true});
    return;
  }

  if (control.hasAttribute("data-bounty-clear-sel")) {
    bountyClearSelection();
    paintBounty();
    return;
  }

  if (control.hasAttribute("data-roster-bench-toggle")) {
    bountyUI.rosterOnlyBench = !bountyUI.rosterOnlyBench;
    paintBounty();
    return;
  }

  if (control.hasAttribute("data-roster-sort-toggle")) {
    bountyUI.rosterSort = bountyUI.rosterSort === "power" ? "star" : "power";
    paintBounty();
    return;
  }

  if (control.hasAttribute("data-formation-reserve")) {
    if (!bountyEditable() || !bountyDraftCurrent()) return;
    const id = control.dataset.formationReserve;
    if (bountyUI.selectedSlot) {
      const {team, slot} = bountyUI.selectedSlot;
      if (bountyPlaceInDraft(id, team, slot)) bountyUI.selectedSlot = bountyNextEmptySlot(bountyUI.draft, team);
    } else {
      bountyUI.selectedReserve = bountyUI.selectedReserve === id ? null : id;
    }
    paintBounty();
    return;
  }
  if (control.dataset.rosterRarity) {
    bountyUI.rosterRarity = control.dataset.rosterRarity;
    document.querySelectorAll("#page-bounty .r-pill[data-roster-rarity]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.rosterRarity === bountyUI.rosterRarity);
    });
    bountyRosterFilter();
    return;
  }

  if (control.hasAttribute("data-bounty-auto")) {
    bountyAutoArrange(control.dataset.bountyAuto);
    return;
  }

  if (control.hasAttribute("data-bounty-rotate")) {
    bountyRotateTeams();
    return;
  }

  if (control.dataset.bountySortTeam !== undefined) {
    bountySortSingleTeam(Number(control.dataset.bountySortTeam));
    return;
  }

  if (control.hasAttribute("data-bounty-undo")) {
    resetBountyDraft(v);
    toast("已撤销本地未保存修改");
    paintBounty();
    return;
  }

  if (control.hasAttribute("data-bounty-rules")) {
    return bountyOpenDialog(`
      ${bountyDialogHeading("赏金竞技场 · 赛事规则", "三队博弈 · 每日自动赛程 · 离线无忧参赛")}
      <div class="modal-body rules-body">
        <div class="rule-card"><span>01</span><div><h3>报名与三队编排</h3><p>每日 19:30 截止报名并自动抽签，20:00 首轮开战。三队各 6 人，共 18 位互不重复的伙伴。培养或换装后，请在本轮锁阵前重新保存。</p></div></div>
        <div class="rule-card"><span>02</span><div><h3>三局两胜 · 田忌赛马</h3><p>每轮按第 1/2/3 队顺序进行三局两胜对决，2:0 时第三局不进行。单局达到 20 回合上限前未分胜负时，优先按全队剩余血量比例裁定胜负；战报默认保留最近 7 天，超期自动清理。</p></div></div>
        <div class="rule-card"><span>03</span><div><h3>赛前调阵与 30 秒锁阵</h3><p>每轮开战前 30 秒锁定当前阵容；锁阵前可查看对手三队配置并自由调换站位与队序。轮次间隔 ${Math.round((v.day.wait_seconds || 300) / 60)} 分钟，系统以最后成功保存的配置出战。</p></div></div>
        <div class="rule-card"><span>04</span><div><h3>段位赏金与商店刷新</h3><p>同轮淘汰者并列名次。当日比赛结束且到达 21:00 后通过邮件发放限定券、宝石抽卡券、芯片抽卡券与赏金币。赏金商店每周一 00:00 随机轮换 6 位伙伴的碎片，同时重置限购。</p></div></div>
      </div>
    `);
  }

  if (control.dataset.pickerTeam !== undefined && bountyUI.picker) {
    bountyUI.picker.team = Number(control.dataset.pickerTeam);
    bountyUI.picker.slot = 0;
    bountyRenderPicker();
    return;
  }
  if (control.dataset.pickerRarityBtn && bountyUI.picker) {
    bountyUI.picker.rarity = control.dataset.pickerRarityBtn;
    document.querySelectorAll("#page-bounty [data-picker-rarity-btn]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.pickerRarityBtn === bountyUI.picker.rarity);
    });
    bountyPickerFilter();
    return;
  }
  if (control.hasAttribute("data-picker-bench-toggle") && bountyUI.picker) {
    bountyUI.picker.onlyBench = !bountyUI.picker.onlyBench;
    bountyRenderPicker();
    return;
  }

  if (control.dataset.bountyEdit) {
    if (!bountyEditable() || !bountyDraftCurrent()) return;
    const [team, slot] = control.dataset.bountyEdit.split(",").map(Number);
    if (bountyUI.picker && control.closest("dialog")) {
      bountyUI.picker.team = team;
      bountyUI.picker.slot = slot;
      return bountyRenderPicker();
    }
    return bountyOpenPickerAt(team, slot);
  }

  if (control.hasAttribute("data-bounty-slot") && !control.closest("dialog")) {
    if (!bountyEditable() || !bountyDraftCurrent()) return;
    const team = Number(control.dataset.bountyTeam);
    const slot = Number(control.dataset.bountySlot);

    if (bountyUI.selectedReserve) {
      const pickId = bountyUI.selectedReserve;
      bountyClearSelection();
      bountyPlaceInDraft(pickId, team, slot);
      paintBounty();
      return;
    }

    if (bountyUI.selectedSlot) {
      const prev = bountyUI.selectedSlot;
      if (prev.team === team && prev.slot === slot) {
        return bountyOpenPickerAt(team, slot);
      }
      bountyClearSelection();
      bountySwapSlots(prev.team, prev.slot, team, slot);
      paintBounty();
      return;
    }

    bountyUI.selectedSlot = { team, slot };
    paintBounty();
    return;
  }

  if (control.dataset.bountyPick) {
    const p = bountyUI.picker;
    const id = control.dataset.bountyPick;
    if (!p || !bountyEditable() || !bountyDraftCurrent() || !SAVE.girls[id]?.star) return;
    const old = p.teams[p.team][p.slot];
    for (const team of p.teams) {
      const at = team.indexOf(id);
      if (at >= 0) team[at] = old;
    }
    p.teams[p.team][p.slot] = id;
    const nextEmpty = p.teams[p.team].findIndex((x) => !x);
    if (nextEmpty >= 0) p.slot = nextEmpty;
    return bountyRenderPicker();
  }

  if (control.hasAttribute("data-bounty-apply")) {
    if (!bountyUI.picker || !bountyEditable() || !bountyDraftCurrent()) {
      return toast("本轮已锁定或阵容已更新，请关闭编队并重新读取。");
    }
    bountyUI.draft = bountyUI.picker.teams;
    bountyUI.dirty = true;
    bountyCloseDialog();
    toast("编队调整已同步到草稿，点击保存提交本轮出战阵容", "gold");
    paintBounty();
    return;
  }

  if (control.dataset.bountySwap) {
    const [i, j] = control.dataset.bountySwap.split(",").map(Number);
    return swapBountyTeams(i, j);
  }

  if (control.hasAttribute("data-bounty-reload")) {
    const doReload = () => renderBounty(true);
    if (bountyUI.dirty) {
      return bountyConfirmDialog({
        title: "读取服务器配置",
        message: "当前草稿存在尚未保存的调整。继续读取将放弃本地未保存的改动，是否继续？",
        confirmText: "放弃草稿并读取",
        danger: true,
        onConfirm: doReload,
      });
    }
    return doReload();
  }

  if (control.dataset.bountyReplay) {
    const token = ++bountyUI.replayRequest;
    const isCurrent = () =>
      epoch === Store.sessionEpoch &&
      token === bountyUI.replayRequest &&
      document.body.dataset.page === "page-bounty";
    try {
      const day = control.dataset.bountyDay;
      const round = control.dataset.bountyRound;
      const bout = control.dataset.bountyReplay;
      const replayPath = `${SITE.ep.bountyReplay}?day=${encodeURIComponent(day)}&round=${round}&bout=${bout}`;
      const report = await (typeof Store.fetchReplay === "function"
        ? Store.fetchReplay(replayPath)
        : Store.api(replayPath, "GET"));
      if (isCurrent()) {
        bountyCloseDialog();
        showActivityBattle(report, `bounty-${day}-${round}-${bout}`);
      }
    } catch (e) {
      if (isCurrent()) toast(e.message);
    }
    return;
  }

  const runMutation = async (action, fields) => {
    bountyUI.busy = true;
    const request = ++bountyUI.request;
    clearTimeout(bountyUI.timer);
    paintBounty();
    try {
      const receipt = await Store.mutate(action, fields);
      if (!receipt || request !== bountyUI.request || epoch !== Store.sessionEpoch || document.body.dataset.page !== "page-bounty") return;
      if (action !== "bounty_shop") bountyUI.dirty = false;
      toast(receipt.drops?.join(" · ") || "操作已完成", "gold");
    } finally {
      if (epoch === Store.sessionEpoch) {
        bountyUI.busy = false;
        bountyUI.lastViewSig = "";
        if (document.body.dataset.page === "page-bounty") { paintBounty(); await renderBounty(); }
      }
    }
  };

  const offerId = control.dataset.bountyBuy || control.dataset.bountyBuyMax;
  if (offerId) {
    const offer = v.offers.find(o => o.id === offerId);
    if (!offer) return;
    const remaining = offer.limit - (SAVE.bounty?.bought?.[offerId] || 0);
    const affordable = Math.min(remaining, Math.floor((SAVE.mats.bounty_coin || 0) / offer.price));
    if (affordable < 1) return;
    return runMutation("bounty_shop", {choice: v.day.day, count: control.dataset.bountyBuyMax ? affordable : 1, item_id: offerId});
  }

  if (!bountyEditable() || !bountyDraftCurrent()) return;

  if (control.hasAttribute("data-bounty-save")) {
    if (!bountyDraftLegal()) {
      toast("请填满三队共 18 位互不重复的伙伴后再保存");
      return;
    }
    return runMutation("bounty_save", {
      choice: bountyUI.choice,
      count: bountyUI.version,
      squad: bountyUI.draft.flat(),
    });
  }

  if (control.hasAttribute("data-bounty-cancel")) {
    if (Store.serverNow() >= v.cutoff) {
      toast("今日报名已截止");
      return;
    }
    const choice = bountyUI.choice, version = bountyUI.version;
    return bountyConfirmDialog({
      title: "取消今日报名",
      message: "确定取消今日赏金竞技场报名吗？19:30 报名截止前随时可以重新保存三队并报名。",
      confirmText: "确认取消报名",
      danger: true,
      onConfirm: () => {
        if (epoch !== Store.sessionEpoch || !bountyEditable() || choice !== bountyUI.view.intent_choice || version !== bountyUI.view.me?.version || bountyUI.view.day.status !== "open") return;
        return runMutation("bounty_cancel", {choice, count: version});
      },
    });
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.body.dataset.page === "page-bounty") {
    if (document.hidden) stopBountyUpdates();
    else {
      bountyTick();
      renderBounty();
    }
  }
});

window.addEventListener("online", () => {
  if (document.body.dataset.page === "page-bounty" && !document.hidden) {
    bountyUI.failures = 0;
    renderBounty();
  }
});
