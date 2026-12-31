// Global leaderboards; independent of guild membership and guild screen state.
function rankingNumber(value) { return Number(value || 0).toLocaleString("zh-CN"); }

const fleetRankKinds = {
  power: ["战斗力", "POWER", "战力", "按四支已保存编队中最高的常驻战力排名。公会树当日加成仅影响实战和个人战力显示。"], collection: ["收藏率", "COLLECTION", "收藏率", "已获得的不同整卡占图鉴总数的比例，碎片不计。"],
  guild: ["公会排行", "UNION", "本周航绩", "所有有效公会均可上榜，包括关闭招募和本周零航绩的公会。每 100 点讨伐伤害计 1 航绩，每次共建计 2 航绩，公会树浇灌按档位计 2、4 或 6 航绩。"], arena: ["赏金排行榜", "BOUNTY", "赛事名次", "最近一期已完赛的名次，同轮淘汰者并列。"],
  stars: ["副本星级榜", "ADVENTURE", "副本星数", "四章剧情、困难、噩梦逐关取历史最高星。同一关不重复计数；资源副本与裂隙不计。"],
};
const fleetRank = { mode: "", board: "power", request: 0, view: null, opener: null, detailRow: null, fromLive: false };

function fleetRankExample(board) {
  const cast = [
    ["霁湾来信", "薄荷灯塔", 91, ["c20", "c14", "c03", "c27"], 81670, 25, 1084, 1756, 147],
    ["风笺十七", "纸鸢测候社", 84, ["c12", "c04", "c18", "c24"], 79240, 26, 864, 1682, 132],
    ["银杯听潮", "绒鲸邮局", 79, ["c16", "c21", "c05", "c09"], 76190, 23, 956, 1540, 138],
    ["半枚潮印", "雾屿船票行", 72, ["c08", "c27", "c02", "c25"], 64810, 24, 695, 1492, 121],
    ["栗壳信标", "双弦渡口", 68, ["c17", "c06", "c22", "c13"], 59760, 20, 738, 1324, 105],
    ["蓝檐回声", "砾石巡潮队", 63, ["c09", "c11", "c19", "c01"], 57480, 21, 633, 1266, 95],
    ["墨斗晚钟", "弯月帆铺", 59, ["c22", "c10", "c05", "c14"], 53620, 17, 528, 1130, 86],
    ["曙砂折页", "霜灯图书船", 56, ["c06", "c02", "c16", "c07"], 48950, 19, 436, 1064, 72],
  ];
  const metric = {power:4, collection:5, guild:6, arena:7, stars:8}[board];
  const entries = cast.map((row, index) => ({ name: row[board === "guild" ? 1 : 0], level: row[2], value: row[metric], mine: index === 5, members: 10 - index % 4,
    team: row[3].map((id, slot) => ({ id, level: row[2] - slot * 2, star: 4 + (index + slot) % 2 })) })).sort((left, right) => right.value - left.value);
  const mine = entries.findIndex(entry => entry.mine);
  return { board, entries, catalog_size: 28, star_limit: 156, member_limit: 10, my_name: entries[mine].name, my_level: entries[mine].level, my_value: entries[mine].value, my_rank: mine + 1 };
}

function fleetRankScore(board, value, view) {
  if (board === "collection") return view.catalog_size ? `${(100 * value / view.catalog_size).toFixed(1)}%` : "0.0%";
  return `${rankingNumber(value)}${board === "stars" ? " ★" : board === "arena" ? " 胜" : ""}`;
}

function fleetRankCards(entry) {
  if (!Array.isArray(entry.team) || typeof GIRLS === "undefined") return [];
  return entry.team.slice(0, 6).flatMap(card => {
    const girl = GIRLS_BY_ID.get(card?.id);
    return girl ? [{ girl, level: card.level }] : [];
  });
}

function fleetRankFaces(cards, detail = false) {
  return cards.length ? `<span class="rank-faces">${cards.map(({girl, level}) => `<span>${detail && typeof crewElement === "function" ? crewElement(girl) : ""}<img src="${esc(girl.img)}" alt="${esc(girl.name)}" title="${esc(girl.name)}"><small>Lv.${rankingNumber(level)}</small></span>`).join("")}</span>` : '<span class="rank-unformed">未编队</span>';
}

function fleetBountyRows(view) {
  const day = view.board_day || view.board[0]?.day;
  const user = Store.authUserId ?? Store.profile?.user_id;
  const mine = view.board.find(entry => user != null && String(entry.user_id) === String(user));
  const rows = view.board.map(entry => `<li class="rank-bounty-row${entry === mine ? ' rank-mine' : ''}">
    <span class="rank-medal" data-medal="${entry.rank <= 3 ? entry.rank : 0}">${rankingNumber(entry.rank)}</span>
    <span class="rank-player">${typeof bountyCaptainArt === 'function' ? bountyCaptainArt(entry.user_id, entry.name) : ''}
      <span><b>${esc(entry.name)}</b><small>${entry === mine ? '我 · ' : ''}第 ${rankingNumber(entry.round)} 轮</small></span></span>
    <strong class="rank-score">第 ${rankingNumber(entry.rank)} 名</strong>
    <span>${entry.status === 'champion' ? '本届冠军' : '名次已锁定'}</span></li>`).join('');
  return `<p class="rank-rule">${day ? `${esc(day)} · ` : ''}${fleetRankKinds.arena[3]} 展示前 100 条记录。</p><div class="rank-columns"><span>名次</span><span>船长</span><span>赛事名次</span><span>状态</span></div><div class="rank-scroll" tabindex="0" aria-label="赏金排行榜名单">${rows ? `<ol class="fleet-list rank-list">${rows}</ol>` : '<div class="rank-empty"><b>首届比赛结束后公布榜单</b></div>'}</div><footer class="fleet-standing rank-standing"><span>我的榜单名次</span><b>${mine ? `第 ${rankingNumber(mine.rank)} 名` : '未列入榜单'}</b><span>${esc(mine?.name || '')}</span><button type="button" data-rank-action="retry">刷新榜单</button></footer>`;
}

function fleetRankRows(view) {
  const board = view.board, guild = board === "guild", kind = fleetRankKinds[board];
  const items = view.entries.map((entry, index) => {
    const cards = fleetRankCards(entry), captain = cards[0]?.girl;
    const caption = guild ? `${rankingNumber(entry.members)} / ${rankingNumber(entry.member_limit || 10)} 位成员` : entry.level ? `Lv.${rankingNumber(entry.level)}` : "船长";
    const extra = board === "collection" ? `${rankingNumber(entry.value)} / ${rankingNumber(view.catalog_size)} 张整卡` : board === "stars" ? `上限 ${rankingNumber(view.star_limit)} ★` : "";
    return `<li><button type="button" class="rank-row${entry.mine ? " rank-mine" : ""}" data-rank-row="${index}" aria-haspopup="dialog"><span class="rank-medal" data-medal="${index < 3 ? index + 1 : 0}">${index + 1}</span><span class="rank-player">${captain ? `<img class="rank-avatar" src="${esc(captain.img)}" alt="">` : '<span class="rank-avatar rank-emblem" aria-hidden="true">⚓</span>'}<span><b>${esc(entry.name)}</b><small>${esc(caption)}${entry.mine ? (guild ? " · 本会" : " · 我") : ""}</small></span></span><span class="rank-score">${fleetRankScore(board, entry.value, view)}${extra ? `<small>${extra}</small>` : ""}</span>${fleetRankFaces(cards)}</button></li>`;
  }).join("");
  const standing = view.my_rank ? `第 ${rankingNumber(view.my_rank)} 名` : "暂未上榜";
  return `<div class="rank-columns"><span>排名</span><span>${guild ? "公会" : "船长"}</span><span>${kind[2]}</span><span>${guild ? "会长编队" : "队伍"}</span></div><div class="rank-scroll" tabindex="0" aria-label="排行榜名单">${items ? `<ol class="fleet-list rank-list">${items}</ol>` : `<div class="rank-empty"><b>暂无上榜记录</b><p>${kind[3]}</p><button type="button" data-rank-action="demo">查看演示榜</button></div>`}${view.next ? '<button type="button" class="rank-more" data-rank-action="more">加载更多公会</button>' : ""}</div><footer class="fleet-standing rank-standing"><span>${guild ? "本会名次" : "我的名次"}</span><b>${standing}</b><span>${esc(view.my_name || "")}${view.my_level ? ` · ${guild ? "会长 " : ""}Lv.${rankingNumber(view.my_level)}` : ""}</span><strong>${kind[2]}：${fleetRankScore(board, view.my_value || 0, view)}</strong></footer>`;
}

function fleetOpenDialog(dialog) {
  if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
}

function fleetRemoveDialog(dialog) {
  if (typeof dialog?.close === "function" && dialog.open) dialog.close();
  dialog?.remove();
}

function closeFleetRankDetail() {
  const detail = document.getElementById("fleet-rank-detail");
  if (!detail) return;
  fleetRemoveDialog(detail);
  fleetRank.detailRow?.focus(); fleetRank.detailRow = null;
}

function closeFleetRanking() {
  const hall = document.getElementById("fleet-rank-hall");
  if (!hall) return;
  closeFleetRankDetail(); fleetRank.request++; fleetRank.view = null; fleetRank.mode = "";
  fleetRemoveDialog(hall);
  if (/^#rank-demo(?:-|$)/.test(location.hash)) history.replaceState(history.state, "", location.href.split("#")[0]);
  const fallback = document.querySelector('[data-rank-demo-launch], #title-screen:not(.hidden) [onclick^="openFleetRankDemo"], #app:not(.hidden) .page.active button, #title-screen:not(.hidden) #auth-actions:not(.hidden) button');
  (fleetRank.opener?.isConnected ? fleetRank.opener : fallback)?.focus();
  fleetRank.opener = null;
}

function closeFleetOfficial() {
  if (fleetRank.mode === "live") closeFleetRanking();
  else if (fleetRank.fromLive) {
    fleetRank.fromLive = false;
    const source = document.querySelector('#fleet-rank-hall [data-rank-action="source"]');
    if (source) source.hidden = true;
  }
}

function showFleetRankDetail(row, button) {
  const view = fleetRank.view, entry = view?.entries[row];
  if (!entry || !button || document.getElementById("fleet-rank-detail")) return;
  const dialog = document.createElement("dialog"), kind = fleetRankKinds[view.board], cards = fleetRankCards(entry);
  dialog.id = "fleet-rank-detail"; dialog.className = "rank-detail"; dialog.setAttribute("aria-labelledby", "rank-detail-name");
  const portrait = cards[0]?.girl;
  const heading = view.board === 'guild' ? '会长编队' : view.board === 'power' ? '最高战力编队' : '上阵队伍';
  dialog.innerHTML = `<header>
    <h2>船长档案</h2><small>${fleetRank.mode === 'demo' ? '演示榜 · 虚构档案' : '正式榜 · 公开档案'}</small>
    <strong>第 ${rankingNumber(row + 1)} 名</strong>
  </header>
  <section class="rank-identity">
    ${portrait ? `<img src="${esc(portrait.img)}" alt="">` : ''}
    <div><h3 id="rank-detail-name">${esc(entry.name)}</h3>
    <p>${kind[2]}　<b>${fleetRankScore(view.board, entry.value, view)}</b></p></div>
  </section>
  <h4>${heading}</h4>${fleetRankFaces(cards, true)}
  <p class="rank-rule" tabindex="0">${kind[3]}</p>
  <button type="button" data-rank-action="close-detail">返回排行榜</button>
  <button type="button" class="rank-back" data-rank-action="dismiss" aria-label="关闭船长档案">×</button>`;
  fleetRank.detailRow = button;
  document.getElementById("fleet-rank-hall").append(dialog);
  dialog.addEventListener("cancel", event => { event.preventDefault(); closeFleetRankDetail(); });
  fleetOpenDialog(dialog); dialog.querySelector("button").focus();
}

async function fleetRankLoad(board) {
  if (!Object.hasOwn(fleetRankKinds, board)) return;
  const hall = document.getElementById("fleet-rank-hall");
  if (!hall) return;
  closeFleetRankDetail();
  const demo = fleetRank.mode === "demo", request = ++fleetRank.request, epoch = demo ? null : Store.sessionEpoch;
  const current = () => hall.isConnected && request === fleetRank.request && (demo || (Store.ready() && epoch === Store.sessionEpoch));
  fleetRank.board = board; fleetRank.view = null;
  hall.dataset.rankBoard = board; hall.dataset.rankSource = demo ? "demo" : "live";
  hall.querySelectorAll("[data-fleet-tab]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.fleetTab === board)));
  hall.querySelector('[data-rank-origin]').textContent = demo ? '演示榜' : '正式榜';
  hall.querySelector('[data-rank-origin]').title = demo ? '虚构船长与公会' : '全服排行榜';
  const toggle = hall.querySelector('[data-rank-action="source"]'); toggle.hidden = demo && !fleetRank.fromLive; toggle.textContent = demo ? "返回正式榜" : "查看演示榜";
  const pane = hall.querySelector(".rank-content");
  pane.innerHTML = '<p class="rank-empty" role="status">正在读取榜单…</p>';
  try {
    if (board === 'arena' && !demo) {
      const bounty = await Store.api(SITE.ep.bounty, 'GET');
      if (!current()) return;
      if (!bounty?.day || !Array.isArray(bounty.board)) throw new Error('暂未取得赏金排行榜');
      fleetRank.view = {board:'arena', entries:[], bounty};
      pane.innerHTML = fleetBountyRows(bounty);
      return;
    }
    const view = demo ? fleetRankExample(board) : await Store.api(`${SITE.ep.fleet}?board=${board}&after=0`, "GET");
    if (!current()) return;
    if (!view || view.board !== board || !Array.isArray(view.entries)) throw new Error("暂未取得排行榜");
    fleetRank.view = view; pane.innerHTML = fleetRankRows(view);
  } catch (error) {
    if (current()) pane.innerHTML = `<div class="rank-empty" role="status"><b>暂未取得正式榜</b><p>${esc(error.message)}</p><button type="button" data-rank-action="retry">重新读取</button><button type="button" data-rank-action="demo">查看演示榜</button></div>`;
  }
}

async function fleetRankMore() {
  const view = fleetRank.view, hall = document.getElementById('fleet-rank-hall');
  if (!view?.next || view.loadingMore || fleetRank.mode !== 'live' || !Store.ready() || !hall) return;
  const epoch = Store.sessionEpoch, request = fleetRank.request;
  view.loadingMore = true;
  const button = hall.querySelector('[data-rank-action="more"]');
  if (button) { button.disabled = true; button.textContent = '正在读取…'; }
  try {
    const next = await Store.api(`${SITE.ep.fleet}?board=${view.board}&after=${view.next}`, 'GET');
    if (epoch !== Store.sessionEpoch || request !== fleetRank.request || fleetRank.view !== view || !Store.ready()) return;
    if (next?.board !== view.board || !Array.isArray(next.entries)) throw new Error('暂未取得后续排名');
    view.entries.push(...next.entries); view.next = next.next;
    const scroll = hall.querySelector('.rank-scroll')?.scrollTop || 0;
    hall.querySelector('.rank-content').innerHTML = fleetRankRows(view);
    hall.querySelector('.rank-scroll').scrollTop = scroll;
  } catch (error) {
    if (epoch === Store.sessionEpoch && request === fleetRank.request && button?.isConnected) button.textContent = '读取失败，点击重试';
  } finally { view.loadingMore = false; if (button?.isConnected) button.disabled = false; }
}

function fleetRankClick(event) {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.fleetTab) return fleetRankLoad(button.dataset.fleetTab);
  if (button.hasAttribute("data-rank-row")) return showFleetRankDetail(Number(button.dataset.rankRow), button);
  switch (button.dataset.rankAction) {
    case "back": return closeFleetRanking();
    case "dismiss": case "close-detail": return closeFleetRankDetail();
    case "retry": return fleetRankLoad(fleetRank.board);
    case "more": return fleetRankMore();
    case "demo": case "source": {
      if (fleetRank.mode === "live") { fleetRank.fromLive = true; fleetRank.mode = "demo"; }
      else if (fleetRank.fromLive && Store.ready()) fleetRank.mode = "live";
      else return;
      document.querySelector(`#fleet-rank-hall [data-fleet-tab="${fleetRank.board}"]`).focus();
      return fleetRankLoad(fleetRank.board);
    }
  }
}

function openFleetHall(board, opener, demo) {
  if (!Object.hasOwn(fleetRankKinds, board)) return;
  let hall = document.getElementById("fleet-rank-hall");
  if (!hall) {
    hall = document.createElement("dialog"); hall.id = "fleet-rank-hall"; hall.setAttribute("aria-labelledby", "rank-hall-title");
    hall.innerHTML = `<header class="rank-heading"><button class="rank-back" type="button" data-rank-action="back" aria-label="返回上一页" title="返回上一页">×</button><h2 id="rank-hall-title">航海风云榜</h2><div class="rank-source"><b data-rank-origin></b><button type="button" data-rank-action="source"></button></div></header><div class="rank-layout"><nav class="rank-sidebar" aria-label="排行榜分类">${Object.entries(fleetRankKinds).map(([key, kind]) => `<button type="button" data-fleet-tab="${key}"><b>${kind[0]}</b></button>`).join("")}</nav><section class="rank-content" aria-label="当前排行榜"></section></div>`;
    hall.addEventListener("click", fleetRankClick);
    hall.addEventListener("cancel", event => { if (event.target === hall) { event.preventDefault(); closeFleetRanking(); } });
    hall.addEventListener("keydown", event => {
      const active = event.target.dataset.fleetTab;
      if (!active || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const tabs = Object.keys(fleetRankKinds), index = tabs.indexOf(active), direction = ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 1;
      const next = tabs[event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + direction + tabs.length) % tabs.length];
      hall.querySelector(`[data-fleet-tab="${next}"]`).focus(); fleetRankLoad(next);
    });
    fleetRank.opener = opener?.isConnected ? opener : document.activeElement !== document.body ? document.activeElement : null;
    document.body.append(hall); fleetOpenDialog(hall);
  }
  fleetRank.fromLive = false; fleetRank.mode = demo ? "demo" : "live";
  hall.querySelector(`[data-fleet-tab="${board}"]`).focus();
  return fleetRankLoad(board);
}

function openFleetRanking(board = "power", opener) { return openFleetHall(board, opener, !Store.ready()); }
function openFleetRankDemo(board = "stars", opener) { return openFleetHall(board, opener, true); }

function fleetRankHash() {
  const match = /^#rank-demo(?:-(power|collection|guild|arena|stars))?$/.exec(location.hash);
  if (match) openFleetRankDemo(match[1] || "stars");
}
window.addEventListener("hashchange", fleetRankHash);
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fleetRankHash, {once:true}); else fleetRankHash();
