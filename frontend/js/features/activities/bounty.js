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
  etag: "",
  viewSig: "",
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
  rosterPage: 0,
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

function arenaImg(key) {
  return `<i class="ba-icon ico-${key}" aria-hidden="true"></i>`;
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
  const draft = bountyUI.draft;
  const displaced = draft[targetTeam]?.[targetSlot];
  if (displaced === girlId) return false;
  const teams = editFormationSlots(draft, targetTeam, targetSlot, girlId);
  if (!teams) return false;
  const sourceTeam = draft.findIndex(team => team.includes(girlId));
  const src = sourceTeam < 0 ? null : [sourceTeam, draft[sourceTeam].indexOf(girlId)];
  bountyUI.draft = teams;
  bountyUI.dirty = true;
  const flashed = [[targetTeam, targetSlot]];
  if (src) flashed.push(src);
  bountyFlashSlot(flashed);
  if (displaced) {
    toast(`已互换「${bountyName(girlId)}」↔「${bountyName(displaced)}」`, "gold");
  } else {
    toast(`「${bountyName(girlId)}」已入阵 第${targetTeam + 1}队·${targetSlot < 3 ? "前" : "后"}${targetSlot % 3 + 1}`, "cyan");
  }
  return true;
}

function bountySwapSlots(aTeam, aSlot, bTeam, bSlot) {
  if (!bountyEditable() || !bountyDraftCurrent() || bountyUI.busy) return false;
  if (aTeam === bTeam && aSlot === bSlot) return false;
  const draft = bountyUI.draft;
  const aId = draft[aTeam]?.[aSlot], bId = draft[bTeam]?.[bSlot];
  if (!aId && !bId) return false;
  const teams = aId ? editFormationSlots(draft, bTeam, bSlot, aId)
                    : editFormationSlots(draft, aTeam, aSlot, bId);
  if (!teams) return false;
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

// The roster uses 160 × 180 crops. Keep original art as a fallback for future cards.
function bountyPortrait(girl) {
  if (!girl) return '<span class="ba-vacancy">＋</span>';
  const number = Number(girl.id.replace(/^(?:xs|c)/, ""));
  if (number > 0 && number <= 271 && girl.img === `content/cards/${girl.id}/assets/portrait.webp`) {
    const slot = number - 1;
    return `<span class="ba-face" aria-hidden="true" style="background-image:url('assets/bounty-day/crew-${Math.floor(slot / 16)}.webp');background-position:${slot % 4 * 100 / 3}% ${Math.floor(slot / 4) % 4 * 100 / 3}%"></span>`;
  }
  return girl.img ? `<img class="ba-face" src="${esc(girl.img)}" alt="" loading="lazy" decoding="async" draggable="false">` : "";
}

function bountyCard(id, slot, team, editable, picker = false) {
  const girl = bountyGirl(id);
  const star = SAVE.girls[id]?.star || 0;
  const pos = (slot < 3 ? "前" : "后") + (slot % 3 + 1);
  const name = girl?.name || "空缺阵位";
  const selected = picker ? bountyUI.picker.slot === slot :
    bountyUI.selectedSlot?.team === team && bountyUI.selectedSlot.slot === slot;
  const flash = !picker && bountyUI.flashSlots.includes(`${team},${slot}`);
  const description = `${name} · ${pos} · ${girl ? "★" + star + " · 战力 " + bountyFormatPower(bountyGirlPower(id)) : "点击上阵"}`;
  return `<button class="unit-card ba-unit ${flash ? 'just-swapped' : ''}" type="button"
    data-bounty-slot="${slot}" data-bounty-team="${team}" ${picker ? `data-bounty-edit="${team},${slot}"` : ''}
    aria-pressed="${selected}" title="${esc(description)}" aria-label="第${team + 1}队 ${esc(description)}"
    draggable="${editable && Boolean(id)}" ${editable ? '' : 'disabled'}>
    ${bountyPortrait(girl)}<span class="ba-pos">${pos}</span>
    ${picker ? `<b class="ba-grade">${esc(girl?.rarity || "")}</b><span class="ba-caption">${esc(name)}
      <small>${girl ? `★${star} · ${bountyFormatCompact(bountyGirlPower(id))}` : '点击上阵'}</small></span>` : ''}
  </button>`;
}

function bountyCanArrange() {
  return !bountyUI.busy && bountyEditable() && bountyDraftCurrent();
}

function bountyTeamsMarkup(v) {
  const editable = bountyCanArrange();
  const other = v.opponent;
  return bountyUI.draft.map((team, i) => {
    const meta = TEAM_META[i], total = bountyDisplayTeamPower(v, i), opp = other?.power?.[i] || 0;
    const slots = team.map((id, j) => bountyCard(id, j, i, editable)).join("");
    const count = team.filter(Boolean).length;
    const tune = `<div class="team-tools">
      <button type="button" data-bounty-home="${i}" ${editable ? '' : 'disabled'}>主页编队</button>
      <button type="button" data-bounty-sort-team="${i}" title="按战力排位" ${editable ? '' : 'disabled'}>排位</button>
      <button type="button" data-bounty-edit="${i},0" ${editable ? '' : 'disabled'}>编辑</button>
      ${other?.squads?.[i]?.length ? `<button type="button" data-bounty-compare="${i}">阵容对照</button>` : ""}
    </div>`;
    return `<article class="ba-team tone-${meta.tone}">
      <header><em>${meta.roman}</em><div><h3>${other ? `第${i + 1}队 · ` : ""}${meta.name}</h3>
      <small>${count}/6 ${!other ? ` · ${bountyFormatPower(total)}` : ""}</small></div></header>
      <div class="ba-six">${slots}</div>${tune}
      ${other ? `<b class="ba-versus">VS</b><div class="ba-six ba-red">${Array.from({length:6}, (_, j) => {
        const girl = bountyGirl(other.squads?.[i]?.[j]);
        return `<span class="ba-unit" title="${esc(girl?.name || '未公布')}">${girl ? bountyPortrait(girl) : '—'}</span>`;
      }).join("")}</div>
      <div class="ba-powers"><b>${bountyFormatPower(total)}</b><i style="--share:${total + opp ? 100 * total / (total + opp) : 50}%"></i><b>${bountyFormatPower(opp)}</b></div>` : ""}
    </article>`;
  }).join("");
}

function bountyRosterMarkup(picker = false) {
  const state = picker ? bountyUI.picker : bountyUI;
  const rarity = picker ? state.rarity : state.rosterRarity;
  const bench = picker ? state.onlyBench : state.rosterOnlyBench;
  const search = picker ? state.search : state.rosterSearch;
  return `<section class="ba-roster ${picker ? 'picker-roster' : 'roster-dock'}" data-formation-bench="bounty" aria-label="伙伴名册">
    <div class="ba-filters">
      <h3>伙伴名册</h3>
      ${picker ? "" : `<button type="button" data-roster-sort-toggle>${state.rosterSort === "power" ? "按战力" : "按星级"}</button>`}
      <input type="search" ${picker ? "data-bounty-search" : "data-roster-search"} placeholder="搜索伙伴" aria-label="搜索伙伴名称" value="${esc(search || '')}">
      <div class="ba-rarities">${["all", ...BOUNTY_RARITIES].map(r => `<button type="button" class="r-pill ${r === rarity ? "active" : ""}" ${picker ? 'data-picker-rarity-btn' : 'data-roster-rarity'}="${r}">${r === "all" ? "全部" : r}</button>`).join("")}</div>
      <button type="button" ${picker ? "data-picker-bench-toggle" : "data-roster-bench-toggle"} aria-pressed="${!!bench}">仅看未上阵</button>
    </div>
    <div class="${picker ? 'picker-grid' : 'roster-grid'}"></div>
    <div class="ba-pager"><button type="button" data-roster-page="-1" aria-label="上一页">‹</button><span></span><button type="button" data-roster-page="1" aria-label="下一页">›</button></div>
  </section>`;
}

// Limit both DOM size and image decoding. Filter the entire collection before paging.
function bountyRosterFilter(picker = false, reset = false) {
  const grid = document.querySelector(picker ? "#bounty-body .picker-grid" : "#bounty-body .roster-grid");
  const state = picker ? bountyUI.picker : bountyUI;
  if (!grid || !state) return;
  const query = ((picker ? state.search : state.rosterSearch) || "").trim().toLowerCase();
  const rarity = picker ? state.rarity : state.rosterRarity;
  const bench = picker ? state.onlyBench : state.rosterOnlyBench;
  const placed = bountyDeployedMap(picker ? state.teams : bountyUI.draft);
  const owned = bountyOwnedGirls().filter(g =>
    (!query || g.name.toLowerCase().includes(query)) && (!rarity || rarity === "all" || rarity === g.rarity) && (!bench || !placed.has(g.id))
  ).sort((a,b) => (state.rosterSort === "star" && SAVE.girls[b.id].star - SAVE.girls[a.id].star) || bountyGirlPower(b.id) - bountyGirlPower(a.id));
  const size = picker ? 20 : 24;
  const pages = Math.max(1, Math.ceil(owned.length / size));
  const page = state.rosterPage = reset ? 0 : Math.max(0, Math.min(state.rosterPage || 0, pages - 1));
  const editable = bountyCanArrange();
  const markup = owned.slice(page * size, (page + 1) * size).map(g => {
    const pos = placed.get(g.id), grade = esc(g.rarity || "");
    const title = `${g.name} · ★${SAVE.girls[g.id].star} · ${bountyFormatPower(bountyGirlPower(g.id))}${pos ? ' · 第' + (pos.team + 1) + '队' : ' · 待命'}`;
    return `<button type="button" class="ba-reserve" ${picker ? 'data-bounty-pick' : 'data-formation-reserve'}="${esc(g.id)}"
      title="${esc(title)}" aria-label="${esc(title)}" aria-pressed="${!picker && state.selectedReserve === g.id}"
      draggable="${editable}" ${editable ? "" : "disabled"}>
      ${bountyPortrait(g)}<b class="ba-grade">${grade}</b>${pos ? `<i>${pos.team + 1}队</i>` : ""}<span class="ba-name">${esc(g.name)}</span>
    </button>`;
  }).join("") || '<p class="ba-empty" role="status">没有符合条件的伙伴</p>';
  if (grid.bountyMarkup !== markup) {
    grid.innerHTML = markup;
    grid.bountyMarkup = markup;
  }
  if (reset) grid.scrollTop = 0;
  const pager = grid.nextElementSibling;
  pager.hidden = pages === 1;
  pager.firstElementChild.disabled = page === 0;
  pager.lastElementChild.disabled = page + 1 >= pages;
  pager.querySelector("span").textContent = `${page + 1} / ${pages} · ${owned.length} 位`;
}

function bountyPickerFilter(event) {
  const input = event?.target;
  if (input?.hasAttribute("data-roster-search")) {
    bountyUI.rosterSearch = input.value;
    return bountyRosterFilter(false, true);
  }
  if (input?.hasAttribute("data-bounty-search") && bountyUI.picker) bountyUI.picker.search = input.value;
  bountyRosterFilter(true, true);
}

function bountyArenaTabMarkup(v) {
  const editable = bountyCanArrange(), legal = bountyDraftLegal(), disabled = editable ? "" : "disabled";
  const filled = bountyUI.draft.flat().filter(Boolean).length;
  const recent = v.history?.[0], top = v.board?.[0];
  const delta = bountyTotalDelta(v);
  const badge = bountyStatusBadge(v);
  const duel = v.opponent;
  const status = `<div class="ba-status"><span data-bounty-countdown>${esc(bountyStatus(v))}</span>
    <button type="button" data-bounty-refresh aria-label="刷新赛况">↻ 刷新</button></div>`;
  return `<div class="ba-formation ${duel ? 'paired' : ''}">
    ${duel ? `<div class="ba-duel">
      <div><b>${esc(v.me?.name || '我方')}</b>${bountyFormatPower(bountyTotalPower(v))}</div>
      <div><b>${esc(duel.name)}</b>${bountyFormatPower((duel.power || []).reduce((a,b) => a+b,0))}</div>
      <strong>${bountyTime(v.start)} 开战</strong></div>${status}` :
      `<div class="ba-sign"><div class="ba-ribbon">
        <b>${arenaImg("trophy")}${badge.text}</b><span>19:30 抽签</span><span>20:00 开战</span>
        <span>三队战力 <strong>${bountyFormatPower(bountyTotalPower(v))}</strong>${delta ? `<small> (${delta > 0 ? '+' : ''}${bountyFormatPower(delta)})</small>` : ''}</span>
        <strong data-bounty-legality>${filled}/18</strong>
      </div>${status}</div>`}
    ${!bountyDraftCurrent(v) ? '<p class="ba-conflict" role="alert">比赛轮次或服务器阵容已更新，请读取配置后再保存。</p>' : ''}
    <div class="ba-workspace">
      <div class="ba-teams">${bountyTeamsMarkup(v)}</div>
      ${bountyRosterMarkup()}
    </div>
    <div class="ba-actions">
      <button type="button" data-bounty-auto="strongest" ${disabled}>${arenaImg("swords")}一键最强</button>
      <button type="button" data-bounty-auto="balanced" ${disabled}>均衡三队</button>
      <button type="button" data-bounty-rotate ${disabled}>↻ 队序轮换</button>
      <button type="button" data-bounty-reload ${bountyUI.busy ? 'disabled' : ''}>读取配置</button>
      ${v.me && v.day.status === "open" && Store.serverNow() < v.cutoff ?
        `<button type="button" data-bounty-cancel ${disabled}>取消报名</button>` : ""}
      <button type="button" class="ba-gold" data-bounty-save ${editable && legal ? '' : 'disabled'}>${v.me ? '保存三队配置' : '保存并报名'}</button>
    </div>
    <div class="ba-extras"><b>整队互换</b>
      ${["0,1","1,2","0,2"].map(pair => `<button type="button" data-bounty-swap="${pair}" ${disabled}>${pair.split(",").map(i=>Number(i)+1).join(" ↔ ")}</button>`).join("")}
      ${bountyUI.dirty ? '<button type="button" data-bounty-undo>撤销修改</button>' : ''}
      <span class="ba-hint">${!legal && editable ? "请选满 18 位不同伙伴" : "点选或拖拽换人，拖回名册下阵"}</span>
    </div>
    <footer class="ba-summary">
      <button type="button" class="leader-preview" data-bounty-tab="ranking">荣耀排行　${top ? `${esc(v.board_day || top.day || '')} · ${esc(top.name)}` : '等待首届完赛'}</button>
      <button type="button" data-bounty-history>我的比赛记录　${recent ? `${esc(recent.left_name)} ${recent.status === "bye" ? "轮空晋级" : `${recent.left_score} : ${recent.right_score} ${esc(recent.right_name)}`}` : ''}</button>
      ${recent && recent.status !== "bye" && recent.left_score + recent.right_score > 0 ? `<button type="button" data-bounty-replay="1" data-bounty-day="${esc(recent.day)}" data-bounty-round="${recent.round}">回放</button>` : ""}
    </footer>
  </div>`;
}


// Public records contain names and IDs only. These portraits decorate the list.
function bountyCaptainArt(id, name) {
  const key = Number(id) || String(name || " ").charCodeAt(0) || 0;
  const girl = bountyGirl(["c04","c03","c09","c15","c07","c16"][key % 6]);
  return `<span class="ba-avatar" aria-hidden="true">${girl ? bountyPortrait(girl) : arenaImg("crest")}</span>`;
}

function bountyBoardMarkup(v) {
  const board = v.board || [];
  const day = v.board_day || board[0]?.day;
  const mine = e => e.user_id != null && String(e.user_id) === String(Store.authUserId ?? Store.profile?.user_id);
  return `<section class="ba-board">
    <div class="ba-podium">
      <button type="button" class="ba-gold" data-bounty-tab="rewards">查看段位赏金</button>
      ${[2,1,3].map(rank => {
        const entry = board.find(e => e.rank === rank);
        return `<div class="ba-place place-${rank}"><b>NO.${rank}</b><strong>${entry ? esc(entry.name) : '虚位以待'}</strong></div>`;
      }).join("")}
    </div>
    <div class="ba-heading"><p>${day ? esc(day) + ' · ' : ''}最近完赛前 100 位 · 同轮淘汰并列</p><button type="button" data-bounty-board>航海风云榜 ›</button></div>
    <div class="ba-sheet"><div class="ba-rank-row ba-label"><span>名次</span><span>船长</span><span>轮次</span><span>胜场</span><span>状态</span></div>
    ${board.map(e => `<div class="ba-rank-row ${mine(e) ? 'is-me' : ''}">
      <b>#${e.rank}</b><div>${bountyCaptainArt(e.user_id, e.name)}<strong>${esc(e.name)}</strong>${mine(e) ? '<em>我</em>' : ''}</div>
      <span>第 ${e.round} 轮</span><span>${e.wins || 0}</span><span>${e.status === 'champion' ? '本届冠军' : e.status === 'active' ? '晋级中' : '名次已锁定'}</span>
    </div>`).join("") || '<p class="ba-empty">首届比赛结束后公布榜单</p>'}</div>
  </section>`;
}

function bountyRewardsMarkup(v) {
  const rank = v.me?.rank || 0;
  const rewards = v.rewards || [];
  return `<section>
    <div class="ba-rewards">
      <div><h2>段位赏金奖励</h2><strong>${rank ? `当前已锁定 · 第 ${rank} 名` : "当前名次待定"}</strong><p>完赛后 21:00 起邮件发放</p></div>
      <div><button type="button" class="ba-gold" data-bounty-tab="shop">前往赏金商店</button><button type="button" data-nav="page-mail">查看邮件</button></div>
    </div>
    <div class="ba-sheet">
      <div class="ba-loot ba-label"><span>名次</span><span>限定券</span><span>宝石券</span><span>芯片券</span><span>赏金币</span></div>
      ${rewards.map((r,i) => {
        const first = (rewards[i-1]?.max_rank || 0) + 1;
        const label = !r.max_rank ? "其余名次" : `第 ${first}${first === r.max_rank ? "" : "–" + r.max_rank} 名`;
        const current = rank >= first && (!r.max_rank || rank <= r.max_rank);
        return `<div class="ba-loot ${current ? 'is-me' : ''}"><b>${label}</b>
          ${["ticketLimited","ticketGem","ticketChip","coin"].map((key,j) => `<span>${arenaImg(key)}${j === 3 ? bountyFormatPower(r.coins) : '×' + r.tickets}</span>`).join("")}</div>`;
      }).join("") || '<p class="ba-empty">暂无奖励信息</p>'}
    </div>
  </section>`;
}

const BOUNTY_CHESTS = ["gem_choice_chest_purple", "gem_choice_chest_gold", "gem_choice_chest_orange", "gem_choice_chest_red", "chip_choice_chest_orange", "chip_choice_chest_red"];

function bountyShopMarkup(v) {
  const coins = SAVE.mats.bounty_coin || 0;
  const filter = bountyUI.shopFilter;
  const offers = (v.offers || []).filter(o => filter === "all" || (o.resource.startsWith("shard:")
    ? bountyGirl(o.resource.slice(6))?.rarity === filter : filter === "chests"));
  return `<section class="ba-shop">
    <div class="ba-market"><div><h2>赏金商店</h2><b>天空集市</b></div>
      <strong>${arenaImg("coin")} ${bountyFormatPower(coins)}</strong><span>每周一 00:00 刷新</span></div>
    <nav class="ba-rarities" aria-label="商品分类">${["all","chests",...BOUNTY_RARITIES].map(key =>
      `<button type="button" class="r-pill ${key === filter ? 'active' : ''}" data-bounty-shop-filter="${key}" aria-pressed="${key === filter}">${({all:"全部", chests:"自选宝箱"})[key] || key}</button>`).join("")}</nav>
    <div class="ba-goods">${offers.map(o => {
      const shard = o.resource.startsWith("shard:");
      const id = shard ? o.resource.slice(6) : o.resource;
      const g = shard ? bountyGirl(id) : null;
      const label = shard ? bountyName(id) + "碎片" : itemInfo(id).name;
      const left = Math.max(0, o.limit - (SAVE.bounty?.bought?.[o.id] || 0));
      const max = Math.min(left, Math.floor(coins / o.price));
      const chest = BOUNTY_CHESTS.indexOf(id);
      return `<article class="ba-offer">
        <div class="shop-portrait ${shard ? 'shard' : ''}">
          ${shard ? `<div class="ba-fragment">${bountyPortrait(g)}</div>` : itemIcon(id)}
          ${chest >= 0 ? `<span aria-hidden="true" class="ba-coffer" style="background-position:${chest%3*50}% ${Math.floor(chest/3)*100}%"></span>` : ''}
          <b>${shard ? esc(g?.rarity || '伙伴') : '自选宝箱'}</b><small>${shard ? '碎片' : '宝箱'} ×${o.amount}</small>
        </div>
        <h3>${esc(label)}</h3>
        <div class="ba-price"><strong>${arenaImg("coin")}${bountyFormatPower(o.price)}</strong><span>剩余 ${left}/${o.limit}</span></div>
        <div class="ba-buy">
          <button type="button" class="ba-gold" data-bounty-buy="${esc(o.id)}" ${bountyUI.busy || !max ? "disabled" : ""}>${!left ? '已售罄' : !max ? '余额不足' : '兑换 ×1'}</button>
          ${max >= 2 ? `<button type="button" data-bounty-buy-max="${esc(o.id)}" ${bountyUI.busy ? 'disabled' : ''}>换满 ×${max}</button>` : ""}
        </div>
        <small>${shard ? `持有 ${SAVE.girls[id]?.shards || 0} / ${RARITY[g?.rarity]?.shardToUnlock || 80} 片` : `已持有 ${SAVE.mats[id] || 0} 个 · 背包中开启`}</small>
      </article>`;
    }).join("") || '<p class="ba-empty">此分类暂无商品</p>'}</div>
  </section>`;
}

function bountyWonMatch(m) {
  const mine = Store.authUserId ?? Store.profile?.user_id;
  return m.status !== "bye" && (mine != null && String(m.right_id) === String(mine)
    ? m.right_score > m.left_score : m.left_score > m.right_score);
}

function bountyHistoryMarkup(history, modal = false) {
  return (history || []).map(m => {
    const bye = m.status === "bye", win = bountyWonMatch(m);
    const total = (m.left_score || 0) + (m.right_score || 0);
    const captain = (name,id) => `<div class="ba-captain">${bountyCaptainArt(id,name)}<b>${esc(name)}</b></div>`;
    return `<article class="ba-match ${bye ? 'bye' : win ? 'won' : 'lost'}">
      <div class="ba-players">${captain(m.left_name, m.left_id)}${bye ? "" : `<i>VS</i>${captain(m.right_name,m.right_id)}`}</div>
      <small>${esc(m.day)} · 第 ${m.round} 轮</small>
      <em>${bye ? "轮空晋级" : win ? "胜利" : "惜败"}</em>
      ${bye ? '<b class="ba-advance">直接进入下一轮</b>' :
        `<strong>${m.left_score} : ${m.right_score}</strong>
        <div class="ba-bouts">${[1,2,3].map(n => `<button type="button" data-bounty-replay="${n}" data-bounty-day="${esc(m.day)}" data-bounty-round="${m.round}" ${n <= total ? "" : "disabled"}>${n <= total ? `▶ 第${n}局${modal ? '回放' : ''}` : '未进行'}</button>`).join("")}</div>`}
    </article>`;
  }).join("") || '<p class="ba-empty">最近 3 天暂无战果，完赛后可在此查看回放。</p>';
}

function bountyHistoryTabMarkup(v) {
  const list = v.history || [];
  return `<section>
    <div class="ba-reports"><h2>对决战果大厅</h2><p>最近 3 天 · 共 ${list.length} 场　胜场 ${list.filter(bountyWonMatch).length}</p>
    <button type="button" data-bounty-history>${arenaImg('replay')}比赛记录</button></div>
    <div class="ba-sheet">${bountyHistoryMarkup(list)}</div>
  </section>`;
}

function bountyMarkup(v) {
  const tab = bountyUI.tab;
  const panels = { arena: bountyArenaTabMarkup, ranking: bountyBoardMarkup, rewards: bountyRewardsMarkup, shop: bountyShopMarkup, history: bountyHistoryTabMarkup };
  const navItems = [
    ["arena","出战编队","swords"],["ranking","荣耀排行","trophy"],["rewards","段位赏金","medal"],["shop","赏金商店","shop"],["history","对决战果","replay"]
  ];
  return `<div class="ba-shell">
    <header class="arena-topbar">
      <div class="ba-brand"><button type="button" data-bounty-back title="返回" aria-label="返回">‹</button>
        ${arenaImg("crest")}<h1>赏金竞技场</h1></div>
      <nav class="arena-nav" aria-label="赏金竞技场栏目">
        ${navItems.map(([key,title,art]) => `<button type="button" data-bounty-tab="${key}" aria-pressed="${tab === key}">${arenaImg(art)}<span>${title}</span></button>`).join("")}
      </nav>
      <div class="ba-help">
        <button type="button" data-bounty-rules>规则</button>
        <button type="button" data-bounty-guide aria-label="赏金竞技场说明">?</button>
      </div>
    </header>
    <div class="tab-panel" id="bounty-${tab}">${panels[tab](v)}</div>
    <dialog class="bounty-dialog" aria-label="赏金竞技场详情"></dialog>
  </div>`;
}


function bountyOpenDialog(content, kind) {
  const dialog = document.querySelector("#bounty-body .bounty-dialog");
  if (!dialog) return;
  dialog.dataset.kind = kind;
  dialog.innerHTML = content;
  dialog.setAttribute("aria-label", dialog.querySelector("h2")?.textContent || "赏金竞技场详情");
  window.UI?.enhanceContainer?.(dialog);
  dialog.oncancel = () => { bountyUI.picker = null; bountyUI.confirmAction = null; };
  dialog.onclose = () => {
    if (!dialog.open && dialog.isConnected) {
      bountyUI.picker = null;
      bountyUI.confirmAction = null;
      dialog.replaceChildren();
    }
  };
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

function bountyCloseDialog() {
  const dialog = document.querySelector("#bounty-body .bounty-dialog");
  if (dialog?.open) {
    dialog.close();
    dialog.replaceChildren();
  }
  bountyUI.picker = null;
  bountyUI.confirmAction = null;
}

function bountyDialogHeading(title, subtitle = "") {
  return `<header class="ba-dialog-head"><div><h2>${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ""}</div>
    <button type="button" data-bounty-close aria-label="关闭">×</button></header>`;
}

function bountyConfirmDialog({ title, message, confirmText, cancelText = "取消", onConfirm }) {
  bountyUI.confirmAction = onConfirm;
  bountyOpenDialog(`${bountyDialogHeading(esc(title))}
    <p>${esc(message)}</p>
    <div class="ba-dialog-actions">
      <button type="button" data-bounty-close>${esc(cancelText)}</button>
      <button type="button" class="ba-danger" data-bounty-confirm-ok>${esc(confirmText)}</button>
    </div>`, "confirm");
}

function bountyGuide(v) {
  const coins = v.rewards?.[0]?.coins;
  bountyOpenDialog(`${bountyDialogHeading("赏金竞技场说明","三队争霸 · 三局两胜")}
    <ol><li>19:30 截止报名，<br>20:00 自动开战</li>
      <li>三队各 6 人，阵容不重复，<br>开战前 30 秒锁阵</li>
      <li>完赛后 21:00 起邮件发奖${coins ? `，<br>冠军可获 ${bountyFormatPower(coins)} 赏金币` : ""}</li>
    </ol><button type="button" data-bounty-close class="ba-gold">知道了</button>`, "guide");
}

function bountyRules(v) {
  const rules = [
    ["报名编队", "三队各 6 人，18 名伙伴不得重复。19:30 截止，20:00 开战。"],
    ["三局两胜", "按队序出战，2:0 时不打第三局。单局满 20 回合按全队剩余生命比例裁定。同轮淘汰者并列名次。"],
    ["赛前调阵", `每轮开战前 30 秒锁定阵容，轮次间隔 ${Math.round((v.day.wait_seconds || 300) / 60)} 分钟。培养或换装后请重新保存。`],
    ["奖励结算", "完赛且到达 21:00 后邮件发奖，商店每周一 00:00 刷新。"]
  ];
  bountyOpenDialog(`${bountyDialogHeading("赏金竞技场","赛事规则")}
    <div class="ba-rules">${rules.map(([title,info],i) =>
      `<article><b>0${i+1}</b><h3>${title}</h3><p>${info}</p><i style="background-position:${i*100/3}% 50%"></i></article>`).join("")}</div>`, "rules");
}

function bountyRenderPicker() {
  const p = bountyUI.picker;
  if (!p) return;
  if (!document.querySelector("#bounty-body .picker-grid")) {
    bountyOpenDialog(`${bountyDialogHeading("战术编队","FORMATION")}
      <div class="ba-pick-tabs"></div>
      <div class="ba-pick-team"></div>
      ${bountyRosterMarkup(true)}
      <div class="ba-dialog-actions"><p>先点阵位，再选伙伴。已上阵角色自动互换。</p>
        <button type="button" data-bounty-close>取消</button>
        <button type="button" class="ba-gold" data-bounty-apply>确认三队调整</button>
      </div>`, "picker");
  }
  const body = document.querySelector("#bounty-body .bounty-dialog");
  body.querySelector(".ba-pick-tabs").innerHTML = TEAM_META.map(({name},i) =>
    `<button type="button" data-picker-team="${i}" aria-pressed="${p.team === i}">${name}</button>`).join("") +
    `<strong>当前队战力　${bountyFormatPower(bountyTeamDraftPower(p.teams[p.team]))}</strong>`;
  const editable = bountyCanArrange();
  body.querySelector(".ba-pick-team").innerHTML = p.teams[p.team].map((id,i) => bountyCard(id,i,p.team,editable,true)).join("");
  bountyRosterFilter(true);
}

function bountySelection() {
  const body = document.getElementById("bounty-body");
  const slot = bountyUI.selectedSlot, reserve = bountyUI.selectedReserve;
  body.querySelectorAll(".ba-teams [data-bounty-slot],.roster-grid [data-formation-reserve]").forEach(card => {
    const selected = card.hasAttribute("data-bounty-slot")
      ? slot?.team === Number(card.dataset.bountyTeam) && slot.slot === Number(card.dataset.bountySlot)
      : card.dataset.formationReserve === reserve;
    if (card.getAttribute("aria-pressed") !== String(selected)) card.setAttribute("aria-pressed", String(selected));
  });
  const hint = body.querySelector(".ba-hint");
  if (hint) hint.textContent = slot ? `${TEAM_META[slot.team].name} · 请选择伙伴，再点阵位打开名册` :
    reserve ? `已选${bountyName(reserve)}，请点阵位` : "点选或拖拽换人，拖回名册下阵";
}

function paintBounty() {
  const body = document.getElementById("bounty-body");
  if (!body || !bountyUI.view) return;
  const prevRosterScroll = body.querySelector(".roster-grid")?.scrollTop || 0;
  const pages = document.getElementById("pages");
  const prevPagesScroll = pages?.scrollTop || 0;
  body.innerHTML = bountyMarkup(bountyUI.view);
  body.onclick = bountyClick;
  body.oninput = bountyPickerFilter;
  bountyRosterFilter();
  window.UI?.enhanceContainer?.(body);
  const grid = body.querySelector(".roster-grid");
  if (grid && prevRosterScroll) grid.scrollTop = prevRosterScroll;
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
  if (label) {
    const statusText = bountyStatus(bountyUI.view);
    if (label.textContent !== statusText) label.textContent = statusText;
  }
  // Apply the lock once, even if the server poll has not caught up yet.
  if ((!bountyEditable() || !bountyDraftCurrent()) && body?.querySelector("[data-bounty-team]:enabled,[data-bounty-apply]:enabled")) {
    body
      ?.querySelectorAll(
        "[data-bounty-team],[data-bounty-edit],[data-bounty-swap],[data-bounty-save],[data-bounty-cancel],[data-bounty-auto],[data-bounty-rotate],[data-bounty-sort-team],[data-bounty-home],[data-formation-reserve],[data-bounty-pick],[data-bounty-apply]",
      )
      .forEach((el) => { if (!el.disabled) el.disabled = true; });
  }
  if (label && !["settled", "completed"].includes(bountyUI.view.day.status)) bountyUI.clock = setTimeout(bountyTick, 1000);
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

// A response may arrive while a picker or search field owns the DOM. Keep
// the received signature separate from the one that actually reached it.
function paintPendingBounty(body, discardDraft = false) {
  const view = bountyUI.view;
  if (!discardDraft && bountyUI.viewSig === bountyUI.lastViewSig && body.querySelector(".ba-shell")) return;
  if (body.querySelector("dialog[open]")) return;
  if (!discardDraft && document.activeElement?.hasAttribute("data-roster-search") &&
      bountyEditable() && bountyDraftCurrent()) return;
  if (!bountyUI.dirty && !bountyUI.picker && !bountyDraftCurrent(view)) resetBountyDraft(view);
  paintBounty();
  bountyUI.lastViewSig = bountyUI.viewSig;
}

async function renderBounty(discardDraft = false) {
  if (document.body.dataset.page !== "page-bounty" || document.hidden || !requireGame()) return;
  const epoch = Store.sessionEpoch;
  if (bountyUI.epoch !== epoch) {
    stopBountyUpdates();
    Object.assign(bountyUI, {
      epoch,
      view: null,
      etag: "",
      viewSig: "",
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
      rosterPage: 0, rosterSearch: "", rosterRarity: "all", rosterOnlyBench: false, rosterSort: "power", shopFilter: "all",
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
    body.innerHTML = '<div class="arena-loading"><p role="status">正在连接赏金竞技场…</p><button class="rules-pill" onclick="navigateBackFromSubpage()">‹ 返回</button></div>';
  }
  const current = () =>
    epoch === Store.sessionEpoch &&
    read.request === bountyUI.request &&
    document.body.dataset.page === "page-bounty" &&
    !document.hidden;
  read.promise = (async () => {
    try {
      const base = Store.revision;
      const headers = {};
      const previous = bountyUI.view;
      if (Number.isSafeInteger(base) && base >= 0) {
        headers["X-Gacha-Base-Revision"] = String(base);
        if (previous?.revision === base && bountyUI.etag && !discardDraft) {
          headers["If-None-Match"] = bountyUI.etag;
        }
      }
      const response = typeof Store.apiWithMeta === "function"
        ? await Store.apiWithMeta(SITE.ep.bounty, "GET", null, headers)
        : { data: await Store.api(SITE.ep.bounty, "GET") };
      if (!current()) return;
      if (Number.isSafeInteger(base) && base !== Store.revision) {
        read.queued = true;
        return;
      }
      if (response.status === 304) {
        if (!previous || !headers["If-None-Match"]) throw new Error("赏金竞技场数据需要刷新");
        bountyUI.failures = 0;
        paintPendingBounty(body);
        bountyTick();
        return;
      }
      const view = response.data;
      if (!view?.day || (!view.save && Number.isSafeInteger(base) && view.revision !== base)) {
        throw new Error("赏金竞技场档案版本不匹配");
      }
      if (view.save && Store.applyState(view) === false) return;
      bountyUI.etag = response.etag || "";
      bountyUI.failures = 0;
      const newDay = bountyUI.view?.day.day !== view.day.day;
      // Server time and save revisions advance on polls even while the bracket is unchanged.
      const {save, server_now, revision, ...tournament} = view;
      bountyUI.viewSig = JSON.stringify([tournament, SAVE.bounty, SAVE.mats, GIRLS.map(g => [SAVE.girls[g.id]?.star, SAVE.girls[g.id]?.shards, bountyGirlPower(g.id)])]);
      bountyUI.view = view;
      if (newDay) bountyCloseDialog();
      if (discardDraft || newDay || !bountyUI.draft || (!bountyUI.dirty && !bountyUI.picker && !bountyDraftCurrent(view))) resetBountyDraft(view);
      paintPendingBounty(body, discardDraft);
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
  bountySelection();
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
  if (control.hasAttribute("data-bounty-board")) return openFleetRanking("arena", control);
  if (control.hasAttribute("data-bounty-rules")) return bountyRules(v);
  if (control.hasAttribute("data-bounty-guide")) return bountyGuide(v);
  if (control.hasAttribute("data-bounty-history")) return bountyOpenDialog(`${bountyDialogHeading("我的比赛记录", "最近 3 天")}<div class="ba-sheet">${bountyHistoryMarkup(v.history, true)}</div>`, "history");
  if (control.dataset.rosterPage) {
    const picker = Boolean(control.closest("dialog"));
    const state = picker ? bountyUI.picker : bountyUI;
    state.rosterPage = (state.rosterPage || 0) + Number(control.dataset.rosterPage);
    bountyRosterFilter(picker);
    control.closest(".ba-roster").querySelector(".roster-grid,.picker-grid").scrollTop = 0;
    return;
  }
  if (control.dataset.bountyShopFilter) { bountyUI.shopFilter = control.dataset.bountyShopFilter; paintBounty(); return; }

  if (control.dataset.bountyTab) {
    bountyUI.tab = control.dataset.bountyTab;
    bountyClearSelection();
    paintBounty();
    bountyTick();
    const pages = document.getElementById("pages");
    if (pages) pages.scrollTop = 0;
    document.querySelector(`#bounty-body .arena-nav [data-bounty-tab="${bountyUI.tab}"]`)?.focus({preventScroll: true});
    return;
  }

  if (control.hasAttribute("data-roster-bench-toggle") || control.hasAttribute("data-picker-bench-toggle")) {
    const picker = Boolean(control.closest("dialog"));
    const state = picker ? bountyUI.picker : bountyUI;
    const key = picker ? "onlyBench" : "rosterOnlyBench";
    state[key] = !state[key];
    control.setAttribute("aria-pressed", String(state[key]));
    return bountyRosterFilter(picker, true);
  }
  if (control.hasAttribute("data-roster-sort-toggle")) {
    bountyUI.rosterSort = bountyUI.rosterSort === "power" ? "star" : "power";
    control.textContent = bountyUI.rosterSort === "star" ? "按星级" : "按战力";
    return bountyRosterFilter(false, true);
  }
  if (control.hasAttribute("data-formation-reserve")) {
    if (!bountyEditable() || !bountyDraftCurrent()) return;
    const id = control.dataset.formationReserve;
    if (bountyUI.selectedSlot) {
      const {team, slot} = bountyUI.selectedSlot;
      if (bountyPlaceInDraft(id, team, slot)) bountyUI.selectedSlot = bountyNextEmptySlot(bountyUI.draft, team);
    } else {
      bountyUI.selectedReserve = bountyUI.selectedReserve === id ? null : id;
      return bountySelection();
    }
    paintBounty();
    return;
  }
  if (control.dataset.rosterRarity) {
    bountyUI.rosterRarity = control.dataset.rosterRarity;
    document.querySelectorAll("#page-bounty .r-pill[data-roster-rarity]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.rosterRarity === bountyUI.rosterRarity);
    });
    bountyRosterFilter(false, true);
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
    bountySelection();
    return;
  }

  if (control.dataset.bountyPick) {
    const p = bountyUI.picker;
    const id = control.dataset.bountyPick;
    if (!p || !bountyEditable() || !bountyDraftCurrent() || !SAVE.girls[id]?.star) return;
    const teams = editFormationSlots(p.teams, p.team, p.slot, id);
    if (!teams) return;
    p.teams = teams;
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
        onConfirm: doReload,
      });
    }
    return doReload();
  }

  if (control.hasAttribute("data-bounty-home")) {
    const team = Number(control.dataset.bountyHome), draft = bountyUI.draft;
    if (!bountyCanArrange()) return;
    return chooseHomeSquad(ids => {
      if (!bountyCanArrange() || draft !== bountyUI.draft || !draft[team]) return;
      bountyUI.draft = draft.map((row, i) => i === team ? Array.from({length:6},(_,j)=>ids[j] || "") :
        row.map(id => ids.includes(id) ? "" : id));
      bountyUI.dirty = true;
      bountyClearSelection();
      paintBounty();
    });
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
      title: "确定取消今日报名？",
      cancelText: "保留报名",
      message: "19:30 截止前，可重新保存三队并报名。",
      confirmText: "确认取消报名",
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
