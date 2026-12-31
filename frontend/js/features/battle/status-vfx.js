/* Shared Procedural + Atlas Status & Shield Barrier VFX Pool for Starfrost Battle System.
   Reusable across all 271+ cards and extensible via register() / registerShieldStyle().
   Handles:
     1) Persistent unobtrusive edge/overhead overlays on afflicted unit cards (poison, burn, bleed,
        frozen, chill, stun, bound, silence, confused, sleep, defBreak, slow, shock, wet, warmth, marks)
        strictly synchronized with live status lifetime (disappears only when status actually expires/cleanses).
     2) Full-card translucent Shield Barrier wrap (public tinted crystal dome + 5 dedicated elemental/mechanic
        shield barriers from assets/battle/shield-barriers.png), scaling with shield ratio & shattering on break/expiry.
     3) Instant trigger bursts & colored floating labels for healing (+green), shield, shield break,
        cleanse, newly applied statuses, and periodic DoT ticks (poison / burn / bleed / erode). */
(function (root) {
  "use strict";

  const registry = new Map();
  const shieldCardRegistry = new Map();

  function liveMarks(unit, round) {
    const marks = unit?.formation?.marks || unit?.fstate?.marks || [];
    if (!round) return marks;
    return marks.filter(m => m && (m.end === undefined || m.end >= round));
  }

  function hasLiveCompanyDot(unit, types) {
    return (unit?.company?.dots || []).some(d => d && types.includes(d.type) && (d.turns ?? 1) > 0);
  }

  const DEFAULT_DEFS = [
    // ── 通用恢复 / 保护 / 净化 ──
    {
      key: "heal",
      label: "回血",
      category: "heal",
      color: "#47ff94",
      accent: "#d9ffe8",
      floatClass: "heal",
      particleShape: "cross",
      persist: false,
    },
    {
      key: "shield",
      label: "护盾",
      category: "shield",
      color: "#7ae2ff",
      accent: "#e8fbff",
      floatClass: "shield",
      particleShape: "hex",
      persist: true,
      match: unit => (unit.shield || 0) > 0 || (unit.skillNullify || 0) > 0,
    },
    {
      key: "cleanse",
      label: "净化",
      category: "buff",
      color: "#b8fff0",
      accent: "#ffffff",
      floatClass: "cleanse",
      particleShape: "ring",
      persist: false,
    },
    // ── 持续伤害（DoT）──
    {
      key: "poison",
      label: "中毒",
      category: "dot",
      color: "#a75dff",
      accent: "#65f08c",
      floatClass: "dot-poison",
      particleShape: "bubble",
      persist: true,
      match: (unit, round) => Boolean(
        hasLiveCompanyDot(unit, ["poison", "pear"])
        || (unit.company?.labels || []).some(l => /中毒|毒|疫|梨斑/.test(l))
        || liveMarks(unit, round).some(m => /药毒|疫|梨斑/.test(m.key || ""))
      ),
    },
    {
      key: "burn",
      label: "灼烧",
      category: "dot",
      color: "#ff6d36",
      accent: "#ffe074",
      floatClass: "dot-burn",
      particleShape: "flame",
      persist: true,
      match: unit => Boolean(
        (unit.s?.burns || []).some(b => (b.turns ?? 1) > 0)
        || (unit.company?.labels || []).some(l => /灼烧|熔伤/.test(l))
      ),
    },
    {
      key: "bleed",
      label: "流血",
      category: "dot",
      color: "#ff3b5c",
      accent: "#ffb3c1",
      floatClass: "dot-bleed",
      particleShape: "drop",
      persist: true,
      match: unit => Boolean(
        (unit.s?.bleeds || []).some(b => (b.turns ?? 1) > 0)
        || hasLiveCompanyDot(unit, ["bleed"])
        || (unit.company?.labels || []).some(l => /流血|裂伤|旧伤|伤线/.test(l))
      ),
    },
    {
      key: "erode",
      label: "侵蚀",
      category: "dot",
      color: "#c768ff",
      accent: "#f0ccff",
      floatClass: "dot-poison",
      particleShape: "bubble",
      persist: true,
      match: unit => (unit.dotT || 0) > 0,
    },
    // ── 硬控 / 软控 ──
    {
      key: "frozen",
      label: "冰冻",
      category: "control",
      color: "#7be3ff",
      accent: "#f0fcff",
      floatClass: "status-ice",
      particleShape: "shard",
      persist: true,
      match: unit => (unit.s?.frozen || 0) > 0,
    },
    {
      key: "chill",
      label: "寒意",
      category: "debuff",
      color: "#8cd8ff",
      accent: "#e6f8ff",
      floatClass: "status-ice",
      particleShape: "shard",
      persist: true,
      match: unit => (unit.s?.chill || 0) > 0 && !(unit.s?.frozen > 0),
    },
    {
      key: "stun",
      label: "眩晕",
      category: "control",
      color: "#ffd954",
      accent: "#fff7cc",
      floatClass: "status-stun",
      particleShape: "star",
      persist: true,
      match: unit => (unit.stunT || 0) > 0,
    },
    {
      key: "bound",
      label: "捆绑",
      category: "control",
      color: "#57d687",
      accent: "#d6ffe4",
      floatClass: "status-bind",
      particleShape: "vine",
      persist: true,
      match: unit => (unit.boundT || 0) > 0,
    },
    {
      key: "silence",
      label: "沉默",
      category: "control",
      color: "#b49dff",
      accent: "#efe8ff",
      floatClass: "debuff",
      particleShape: "seal",
      persist: true,
      match: unit => (unit.silenceT || 0) > 0,
    },
    {
      key: "confused",
      label: "混乱",
      category: "control",
      color: "#f06bd6",
      accent: "#ffd6f6",
      floatClass: "debuff",
      particleShape: "spiral",
      persist: true,
      match: unit => (unit.confusedT || 0) > 0,
    },
    {
      key: "sleep",
      label: "睡眠",
      category: "control",
      color: "#8ea6ff",
      accent: "#e2e9ff",
      floatClass: "status-ice",
      particleShape: "orb",
      persist: true,
      match: unit => (unit.sleepT || 0) > 0 || (unit.drowsy?.length || 0) > 0,
    },
    {
      key: "defBreak",
      label: "破甲",
      category: "debuff",
      color: "#ff9b52",
      accent: "#ffe6cc",
      floatClass: "dot-burn",
      particleShape: "crack",
      persist: true,
      match: unit => (unit.defBreakT || 0) > 0,
    },
    {
      key: "slow",
      label: "减速",
      category: "debuff",
      color: "#6ec7e8",
      accent: "#dcf6ff",
      floatClass: "status-ice",
      particleShape: "arrow",
      persist: true,
      match: unit => (unit.slowT || 0) > 0,
    },
    // ── 元素与可扩展机制状态 ──
    {
      key: "shock",
      label: "导电",
      category: "element",
      color: "#c084ff",
      accent: "#ffe678",
      floatClass: "status-stun",
      particleShape: "bolt",
      persist: true,
      match: (unit, round) => Boolean(
        (unit.s?.shock || 0) > 0
        || liveMarks(unit, round).some(m => m.key === "导电")
      ),
    },
    {
      key: "wet",
      label: "潮湿",
      category: "element",
      color: "#4ac2f2",
      accent: "#d6f6ff",
      floatClass: "status-ice",
      particleShape: "drop",
      persist: true,
      match: unit => (unit.s?.wet || 0) > 0,
    },
    {
      key: "warmth",
      label: "温养",
      category: "buff",
      color: "#68e6d4",
      accent: "#ffe29c",
      floatClass: "heal",
      particleShape: "cross",
      persist: true,
      match: unit => (unit.s?.warmth || 0) > 0,
    },
    {
      key: "mark",
      label: "印记",
      category: "mechanic",
      color: "#f2c872",
      accent: "#fff4d1",
      floatClass: "buff",
      particleShape: "ring",
      persist: true,
      match: (unit, round) => Boolean(
        (unit.s?.marks?.length || 0) > 0
        || (unit.s?.link)
        || (unit.s?.attracted)
        || liveMarks(unit, round).some(m => m.key === "刻痕")
        || (unit.skillNullify || 0) > 0
      ),
    },
  ];

  const DEFAULT_ATLAS = "assets/battle/status-atlas.png";
  // The original status cells keep their coordinates. Skill buttons and
  // status badges share one texture, including the shield icon.
  const ICON_GRID = [
    ["poison", "burn", "bleed", "erode", "sword", "slash", "arrow", "pierce", "wind", "flame"],
    ["frozen", "chill", "stun", "bound", "inferno", "wave", "frost", "blizzard", "leaf", "lotus"],
    ["silence", "confused", "sleep", "defBreak", "blessing", "mirror", "treasure", "thunder", "bell", "dragon"],
    ["slow", "shock", "heal", "shield", "compass", "cleanse", "wet", "warmth", "mark", "fighting"],
    ["redCord", "moonPact", "vaultDebt", "frostPrison", "barometer", "ferryCandle", "coffinTrace", "shadowStep", "swordBrace", "ferryMirror"],
    ["knellNotice", "ghoulVenom", "defense", "taunt", "weight", "nightmare", "charging", "link", "machine", "attack"],
  ];
  const ATLAS_CELLS = new Map();
  ICON_GRID.forEach((row, y) => row.forEach((key, x) => ATLAS_CELLS.set(key, [x, y])));

  function iconStyle(key) {
    const def = get(key);
    const cell = def?.atlasCell || ATLAS_CELLS.get(key);
    if (!cell) return "";
    const url = def?.atlasUrl || DEFAULT_ATLAS;
    const columns = url === DEFAULT_ATLAS ? ICON_GRID[0].length : 4;
    const rows = url === DEFAULT_ATLAS ? ICON_GRID.length : 4;
    const [x, y] = cell;
    return `background-image:url('${url}');background-size:${columns * 100}% ${rows * 100}%;background-position:${x * 100 / (columns - 1)}% ${y * 100 / (rows - 1)}%`;
  }

  // ── 共享 + 专用护盾包裹图集（3x2：公共灵盾 + 5系专用护盾） ──
  const SHIELD_ATLAS = "assets/battle/shield-barriers.png";

  // Only barriers and the ice fringe need per-cell canvas caching.
  // CSS draws the icon sheet directly on the unmirrored HUD.
  const tiles = new Map();
  let preparing, prepared = false;
  function prepareAtlases() {
    if (preparing || !root.Image || !root.document) return;
    function prepare(url, columns, rows) {
      const image = new root.Image();
      image.decoding = "async";
      image.src = url;
      if (!image.decode) return;
      return image.decode().then(() => {
        const w = image.naturalWidth / columns, h = image.naturalHeight / rows;
        for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
          const tile = root.document.createElement("canvas");
          tile.width = w;
          tile.height = h;
          const ctx = tile.getContext("2d", {willReadFrequently: true});
          if (!ctx) return;
          ctx.drawImage(image, col*w, row*h, w, h, 0, 0, w, h);
          tiles.set(url + ":" + col + "," + row, tile);
          if (col === SHIELD_STYLES.ice.col && row === SHIELD_STYLES.ice.row) {
            // Fade the cut edge once, before any recipient is hit. The live
            // overlay only needs this strip, not a full-height clipped shield.
            const fringe = root.document.createElement("canvas");
            fringe.width = w;
            fringe.height = Math.ceil(h / 3);
            const layer = fringe.getContext("2d", {willReadFrequently: true});
            if (!layer) continue;
            layer.drawImage(tile, 0, fringe.height - h);
            const fade = layer.createLinearGradient(0, 0, 0, fringe.height * .45);
            fade.addColorStop(0, "transparent");
            fade.addColorStop(1, "black");
            layer.globalCompositeOperation = "destination-in";
            layer.fillStyle = fade;
            layer.fillRect(0, 0, w, fringe.height);
            tiles.set("frost", fringe);
          }
        }
      }).catch(() => {}); // Original CSS background remains the fallback.
    }
    preparing = Promise.resolve(prepare(SHIELD_ATLAS, 3, 2))
      .then(() => { prepared = true; });
  }

  function paintSprites(overlay) {
    if (!overlay.querySelectorAll) return;
    for (const sprite of overlay.querySelectorAll("[data-svfx-cell]:not(.svfx-cached)")) {
      const source = tiles.get(sprite.dataset.svfxCell);
      if (!source) continue;
      const tile = root.FrostBatch11Light?.shield(sprite, source) || source;
      const copy = root.document.createElement("canvas");
      copy.width = tile.width;
      copy.height = tile.height;
      const ctx = copy.getContext("2d");
      if (!ctx) continue;
      ctx.drawImage(tile, 0, 0);
      sprite.style.backgroundImage = "none";
      sprite.classList.add("svfx-cached");
      sprite.append(copy);
    }
  }
  const SHIELD_STYLES = Object.freeze({
    common: Object.freeze({ col: 0, row: 0, color: "#7ae2ff", accent: "#e8fbff", label: "灵光护盾" }),
    ice:    Object.freeze({ col: 1, row: 0, color: "#68ccf5", accent: "#f0faff", label: "玄霜冰镜盾" }),
    fire:   Object.freeze({ col: 2, row: 0, color: "#ff7a3d", accent: "#ffe39a", label: "炽焰护盾" }),
    star:   Object.freeze({ col: 0, row: 1, color: "#b894ff", accent: "#ffe8a3", label: "星穹结界盾" }),
    plant:  Object.freeze({ col: 1, row: 1, color: "#5ce092", accent: "#e6fff0", label: "棘木花幕盾" }),
    steel:  Object.freeze({ col: 2, row: 1, color: "#7faed4", accent: "#f0ca7b", label: "玄铁岩甲盾" }),
  });

  const ELEM_TO_SHIELD_STYLE = Object.freeze({
    ice: "ice",
    fire: "fire",
    star: "star",
    plant: "plant",
    steel: "steel",
    earth: "steel",
    water: "common",
    time: "common",
    thunder: "common",
    dark: "star",
  });

  const DEFAULT_CARD_SHIELDS = [
    ["xs130", { style: "ice", color: "#68ccf5", label: "镜山冰甲" }],
    ["xs137", { style: "ice", color: "#76d6f7", label: "霜护冰盾" }],
    ["xs178", { style: "ice", color: "#7be3ff", label: "凝痕冰盾" }],
    ["xs123", { style: "star", color: "#b8d6e6", label: "冷瓷糯壁" }],
    ["c07",   { style: "star", color: "#b894ff", label: "星座壁垒" }],
    ["xs238", { style: "star", color: "#c5a3ff", label: "反律星盾" }],
    ["xs246", { style: "star", color: "#d6b8ff", label: "独奏星幕" }],
    ["xs203", { style: "common", color: "#4ebba8", label: "时光护壁" }],
    ["xs271", { style: "common", color: "#58d4c8", label: "交班护盾" }],
    ["xs175", { style: "steel", color: "#68c7d4", label: "时柜迟盾" }],
    ["xs196", { style: "plant", color: "#5ce092", label: "荆棘壁墙" }],
    ["c08",   { style: "plant", color: "#ff9ec4", label: "樱花铁壁" }],
    ["xs164", { style: "fire", color: "#ff7a3d", label: "窑火披肩" }],
    ["xs261", { style: "fire", color: "#ff6633", label: "留烬火盾" }],
    ["xs202", { style: "fire", color: "#f59e42", label: "薪炉药盾" }],
    ["xs205", { style: "steel", color: "#8fb6d9", label: "衡锤铁壁" }],
    ["xs259", { style: "steel", color: "#d8a657", label: "禁格岩壁" }],
    ["xs184", { style: "common", color: "#4ac2f2", label: "潮息水幕" }],
    ["c24",   { style: "common", color: "#5ec8f2", label: "听雨成垒" }],
    ["c16",   { style: "star", color: "#b182ff", label: "天幕织梦" }],
    ["c17",   { style: "common", color: "#52b6ff", label: "归港潮盾" }],
    ["c18",   { style: "common", color: "#7ad6ff", label: "潮印护盾" }],
    ["c22",   { style: "steel", color: "#c99862", label: "坚果堡垒" }],
    // ── Round 5 (Batch 07-12) 新增专用护盾包裹 ──
    ["xs159", { style: "plant", color: "#5be09d", label: "紧弦护窝盾" }],
    ["xs162", { style: "fire", color: "#ff7e47", label: "晴焰余烬盾" }],
    ["xs035", { style: "steel", color: "#78c8ff", label: "雷腔破壁盾" }],
    ["xs037", { style: "common", color: "#4ac2f2", label: "湿甲海潮盾" }],
    ["xs048", { style: "common", color: "#5ec8f2", label: "铜波水幕盾" }],
    ["xs155", { style: "steel", color: "#88c2ff", label: "两极雷磁盾" }],
    ["xs188", { style: "star", color: "#d8b468", label: "时令收息盾" }],
    ["xs139", { style: "steel", color: "#d6a760", label: "领拳岩壁盾" }],
    ["xs144", { style: "steel", color: "#cfa26a", label: "配袖共防盾" }],
    ["xs145", { style: "steel", color: "#c4985a", label: "立脚山岳盾" }],
    ["xs185", { style: "plant", color: "#5ce092", label: "在座藤甲盾" }],
    ["xs186", { style: "steel", color: "#d49c54", label: "前坡镇岩盾" }],
    ["xs204", { style: "star", color: "#9c78f0", label: "贼鹊赃盾" }],
    ["xs152", { style: "steel", color: "#d5a667", label: "宝瓶岩机盾" }],
    ["xs181", { style: "star", color: "#a474f2", label: "假面影壁盾" }],
    ["xs182", { style: "steel", color: "#c99a5e", label: "空架重盾" }],
    ["xs169", { style: "steel", color: "#dcb06a", label: "尾声铜壁盾" }],
    ["xs191", { style: "common", color: "#5ed6cc", label: "孤灯迟盾" }],
    ["xs212", { style: "fire", color: "#ff7a3d", label: "薪火守烛盾" }],
    ["xs215", { style: "star", color: "#a78bff", label: "分界星穹盾" }],
    ["xs235", { style: "star", color: "#c59eff", label: "拼文符护盾" }],
    ["xs242", { style: "star", color: "#8ca8ff", label: "昼夜星幕盾" }],
    // ── Round 6 (Batch 13-18) 新增专用护盾包裹 ──
    ["xs088", { style: "common", color: "#4ac8f0", label: "走珠潮壁盾" }],
    ["xs057", { style: "common", color: "#58d4cc", label: "铜羽潮息盾" }],
    ["xs227", { style: "common", color: "#42b8e6", label: "满瓢溢流盾" }],
    ["xs091", { style: "plant", color: "#5cd17a", label: "雾牙毒壁盾" }],
    ["xs126", { style: "common", color: "#4ec9b0", label: "返色釉水盾" }],
    ["xs070", { style: "star", color: "#9c78eb", label: "梦结星幕盾" }],
    ["xs073", { style: "steel", color: "#8eb2d4", label: "熨山玄铁盾" }],
    ["xs266", { style: "star", color: "#b591ff", label: "丝响共鸣盾" }],
    ["xs249", { style: "star", color: "#c99cf5", label: "同调星旗盾" }],
    ["xs066", { style: "steel", color: "#85a8cc", label: "滚席铁壁盾" }],
    ["xs129", { style: "ice", color: "#76d4f7", label: "雪足冰壁盾" }],
    ["xs140", { style: "common", color: "#4ec2e6", label: "望实潮护盾" }],
    ["xs258", { style: "common", color: "#58cfc4", label: "换班时幕盾" }],
    ["xs053", { style: "common", color: "#46b0db", label: "潜墙潮甲盾" }],
    ["xs086", { style: "steel", color: "#cfa15e", label: "还山岩壁盾" }],
    ["xs195", { style: "steel", color: "#d68c54", label: "血誓岩甲盾" }],
    ["xs243", { style: "steel", color: "#d9a862", label: "并盾铁门盾" }],
    ["xs248", { style: "steel", color: "#c79a5b", label: "同袍并肩盾" }],
    ["xs087", { style: "steel", color: "#bfa06b", label: "耳石护岩盾" }],
    ["xs114", { style: "steel", color: "#8ba8c4", label: "青节玄甲盾" }],
    ["xs095", { style: "star", color: "#b89cf0", label: "散瓷星壳盾" }],
    ["xs100", { style: "star", color: "#a896eb", label: "腹坊银星盾" }],
    ["xs056", { style: "star", color: "#d9a966", label: "饼炉星甲盾" }],
    ["xs118", { style: "star", color: "#b094e8", label: "檐祖堡壁盾" }],
    ["xs101", { style: "star", color: "#e6ba70", label: "蜡墙星笼盾" }],
    // ── Round 7 (Batch 19-22 · 全XS收官终焉神卡) 新增专用护盾包裹 ──
    ["xs214", { style: "star", color: "#d6b0ff", label: "天镜反照盾" }],
    ["xs119", { style: "star", color: "#c2a8ff", label: "双禾星壁盾" }],
    ["xs127", { style: "fire", color: "#ff7842", label: "飞灯焰甲盾" }],
    ["xs133", { style: "star", color: "#9ec8ff", label: "冬眠掩步盾" }],
    ["xs251", { style: "fire", color: "#ff8c4a", label: "退灯留火盾" }],
    ["xs218", { style: "common", color: "#58d4cc", label: "轮岗时壁盾" }],
    ["xs253", { style: "star", color: "#ffe082", label: "晴空万里盾" }],
    ["xs153", { style: "steel", color: "#d4a65e", label: "生钉岩壁盾" }],
    ["xs241", { style: "steel", color: "#cfa262", label: "护线铁壁盾" }],
    ["xs270", { style: "steel", color: "#d9b06a", label: "动静太极盾" }],
    ["xs180", { style: "plant", color: "#5ce092", label: "立纸青壁盾" }],
    ["xs142", { style: "steel", color: "#88b2d6", label: "刻湾重舱盾" }],
    ["xs208", { style: "plant", color: "#54d68c", label: "同枝花幕盾" }],
    ["xs236", { style: "star", color: "#9c6eff", label: "永夜烟笼盾" }],
    ["xs138", { style: "star", color: "#ffd875", label: "终焉狭壁盾" }],
  ];

  function registerShieldStyle(cardId, def) {
    if (!cardId || !def) return null;
    const style = SHIELD_STYLES[def.style] ? def.style : "common";
    const base = SHIELD_STYLES[style];
    const normalized = Object.freeze({
      style,
      color: def.color || base.color,
      accent: def.accent || base.accent,
      label: def.label || base.label,
    });
    shieldCardRegistry.set(cardId, normalized);
    return normalized;
  }

  for (const [id, def] of DEFAULT_CARD_SHIELDS) registerShieldStyle(id, def);
  const soulMantle = { style:'star', color:'#60f1d8', label:'魂衣' };
  if (root.FrostEditions?.mixed) registerShieldStyle('xs186', soulMantle);

  function resolveShieldStyle(unit, round = 0) {
    if (!unit || unit.alive === false) return null;
    const shieldVal = unit.shield || 0;
    const nullifyVal = unit.skillNullify || 0;
    if (shieldVal <= 0 && nullifyVal <= 0) return null;

    // 1. Mechanic-specific dedicated shields
    if ((unit.s?.iceShield || 0) > 0) {
      return { style: "ice", ...SHIELD_STYLES.ice, label: "玄霜冰盾", dedicated: true };
    }
    if (nullifyVal > 0 && shieldVal <= 0) {
      const own = unit.girlId && shieldCardRegistry.get(unit.girlId);
      const style = own?.style || "star";
      return { style, ...SHIELD_STYLES[style], color: own?.color || "#b8d6e6", label: own?.label || "技能护壁", dedicated: true };
    }
    if ((unit.company?.labels || []).includes("夹层盾")) {
      return { style: "steel", ...SHIELD_STYLES.steel, label: "夹层盾", dedicated: true };
    }

    // 2. Active formation timed shield ledger (most recently applied active shield)
    const activeFormShields = (unit.formation?.shields || unit.fstate?.shields || [])
      .filter(sh => sh && (sh.amount || 0) > 0 && (!round || sh.end === undefined || sh.end >= round));
    if (activeFormShields.length) {
      const latest = activeFormShields[activeFormShields.length - 1];
      const key = String(latest.key || "");
      if (root.FrostEditions?.mixed && key==='魂衣') return { ...SHIELD_STYLES.star, ...soulMantle, dedicated:true };
      if (/藤|棘|花|木/.test(key)) return { style: "plant", ...SHIELD_STYLES.plant, label: key || "藤盾", dedicated: true };
      if (/冰|霜|镜|雪/.test(key)) return { style: "ice", ...SHIELD_STYLES.ice, label: key || "冰盾", dedicated: true };
      if (/火|焰|烬|炉/.test(key)) return { style: "fire", ...SHIELD_STYLES.fire, label: key || "火盾", dedicated: true };
      if (/星|律|穹|瓷/.test(key)) return { style: "star", ...SHIELD_STYLES.star, label: key || "星盾", dedicated: true };
      if (/铁|岩|墙|壁|锤/.test(key)) return { style: "steel", ...SHIELD_STYLES.steel, label: key || "壁垒盾", dedicated: true };
    }

    // 3. Recorded caster metadata when shield was applied during playback
    const meta = unit._shieldMeta;
    if (meta?.sourceGirlId && shieldCardRegistry.has(meta.sourceGirlId)) {
      const reg = shieldCardRegistry.get(meta.sourceGirlId);
      return { ...SHIELD_STYLES[reg.style], ...reg, dedicated: true };
    }
    if (meta?.elem) {
      const style = ELEM_TO_SHIELD_STYLE[meta.elem] || "common";
      const base = SHIELD_STYLES[style];
      return {
        style,
        ...base,
        color: meta.color || base.color,
        label: meta.label || base.label,
        dedicated: style !== "common",
      };
    }

    // 4. Unit's own dedicated shield style (e.g. opening tank shield or self-cast)
    if (unit.girlId && shieldCardRegistry.has(unit.girlId)) {
      const reg = shieldCardRegistry.get(unit.girlId);
      return { ...SHIELD_STYLES[reg.style], ...reg, dedicated: true };
    }

    // 5. Public shield tinted by unit element / skill color
    const style = ELEM_TO_SHIELD_STYLE[unit.elem] || "common";
    const base = SHIELD_STYLES[style];
    return {
      style,
      ...base,
      color: unit.fxColor || base.color,
      label: base.label,
      dedicated: false,
    };
  }

  function register(key, def) {
    if (!key || !def) return null;
    const cell = Array.isArray(def.atlasCell) ? def.atlasCell : (ATLAS_CELLS.get(key) || null);
    const normalized = Object.freeze({
      key,
      label: def.label || key,
      category: def.category || "mechanic",
      color: def.color || "#ffe296",
      accent: def.accent || "#ffffff",
      floatClass: def.floatClass || "debuff",
      particleShape: def.particleShape || "ring",
      atlasCell: cell,
      atlasUrl: def.atlasUrl || (cell ? DEFAULT_ATLAS : null),
      persist: def.persist !== false,
      match: typeof def.match === "function" ? def.match : null,
    });
    registry.set(key, normalized);
    return normalized;
  }

  for (const def of DEFAULT_DEFS) register(def.key, def);
  // Display only live formation marks. Cleansing or cashing in a mark also
  // removes its visual in the same snapshot, including during a replay.
  if(root.FrostEditions?.mixed){
    register('ferryCoin',{label:'冥钱',color:'#ffcc6b',particleShape:'ring',category:'formation',
      atlasCell:[2,2],floatClass:'debuff',match:(unit,round)=>liveMarks(unit,round).some(m=>m.key==='冥钱')});
    for(const [key,label,color,particleShape] of [
      ['redCord','朱绳','#ff8050','ring'],['moonPact','血契','#ff3059','drop'],
      ['vaultDebt','欠契','#ffc862','ring'],['frostPrison','冰狱','#6de0ff','shard'],
      ['barometer','低压','#ffd036','ring'],['ferryCandle','渡烛','#8efeff','flame'],
      ['coffinTrace','棺痕','#5afada','ring'],['shadowStep','寄影','#68e2fa','ring'],
      ['swordBrace','扎马','#ffbc5e','ring'],['ferryMirror','阴关','#8af8ff','shard'],
      ['knellNotice','缝魂','#ff5771','ring'],['ghoulVenom','尸毒','#8fffc3','flame']
    ]){
      register(key,{label,color,particleShape,category:"formation",floatClass:['swordBrace','ferryMirror'].includes(key)?'buff':'debuff',
        match:(unit,round)=>liveMarks(unit,round).some(m=>m.key===label)});
    }
  }

  function get(key) {
    return registry.get(key) || null;
  }

  function list() {
    return [...registry.values()];
  }

  function extractActive(unit, round = 0) {
    if (!unit || unit.alive === false) return [];
    const active = [];
    for (const def of registry.values()) {
      if (def.persist && def.match && def.match(unit, round)) active.push(def.key);
    }
    return active;
  }

  function classifyAilment(event) {
    const name = String(event?.skill_name || "");
    if (/中毒|毒|疫|梨斑/.test(name)) return get("poison");
    if (/灼烧|熔伤|火|焰/.test(name)) return get("burn");
    if (/流血|裂伤|旧伤|伤线/.test(name)) return get("bleed");
    if (/感电|导电|雷/.test(name)) return get("shock");
    if (/冻|霜|寒/.test(name)) return get("frozen");
    return get("erode");
  }

  function renderShieldWrapMarkup(unit, round = 0) {
    const info = resolveShieldStyle(unit, round);
    if (!info) return "";
    const px = `${(info.col * 100 / 2).toFixed(2)}%`;
    const py = `${(info.row * 100).toFixed(2)}%`;
    const ratio = unit.shield > 0
      ? Math.max(0.55, Math.min(1, 0.55 + (unit.shield / Math.max(1, (unit.maxHp || 1000) * 0.35)) * 0.45))
      : 0.85;
    return `<i class="svfx-shield-wrap svfx-shield-${info.style}${info.dedicated ? " is-dedicated" : ""}" data-svfx-cell="${SHIELD_ATLAS}:${info.col},${info.row}" style="--sh-x:${px};--sh-y:${py};--sh-c:${info.color};--sh-a:${info.accent};--sh-op:${ratio.toFixed(2)};background-image:url('${SHIELD_ATLAS}')" aria-hidden="true"></i>`;
  }

  function renderOverlayMarkup(activeKeys, unit = null, round = 0) {
    const html = [];
    // This layer inherits the portrait transform. Only body effects belong
    // here. Directional symbols, text and counters live above the HP bar.
    if (activeKeys.includes("shield")) {
      if (unit) {
        html.push(renderShieldWrapMarkup(unit, round));
      } else {
        html.push(`<i class="svfx-shield-wrap svfx-shield-common" style="--sh-x:0.00%;--sh-y:0.00%;--sh-c:#7ae2ff;--sh-a:#e8fbff;--sh-op:0.90;background-image:url('${SHIELD_ATLAS}')" aria-hidden="true"></i>`);
      }
    }
    if (activeKeys.includes("frozen") || activeKeys.includes("chill")) {
      const frozen = activeKeys.includes("frozen");
      // Use just the painted frost on the bottom edge. A full shield around a
      // frozen unit would incorrectly suggest it has an active barrier.
      html.push(`<i class="svfx-${frozen ? "ice" : "chill"}" data-svfx-cell="frost" aria-hidden="true"></i>`);
    }
    if (activeKeys.includes("bound")) html.push('<i class="svfx-bound" aria-hidden="true"></i>');
    if (activeKeys.includes("poison") || activeKeys.includes("erode")) html.push('<i class="svfx-poison" aria-hidden="true"><b></b><b></b><b></b></i>');
    if (activeKeys.includes("burn")) html.push('<i class="svfx-burn" aria-hidden="true"><b></b><b></b><b></b></i>');
    if (activeKeys.includes("bleed")) html.push('<i class="svfx-bleed" aria-hidden="true"><b></b><b></b></i>');
    if (activeKeys.includes("shock")) html.push('<i class="svfx-shock" aria-hidden="true"><b></b><b></b></i>');
    if (activeKeys.includes("defBreak")) html.push('<i class="svfx-defbreak" aria-hidden="true"></i>');
    if (activeKeys.includes("wet")) {
      html.push('<i class="svfx-wet" aria-hidden="true"><b></b><b></b></i>');
    }
    if (activeKeys.includes("warmth")) {
      html.push('<i class="svfx-warmth" aria-hidden="true"></i>');
    }
    return html.join("");
  }

  function syncUnitOverlay(view, unit, round = 0) {
    if (!view?.button) return [];
    const active = extractActive(unit, round);
    const shieldInfo = active.includes("shield") ? resolveShieldStyle(unit, round) : null;
    const shieldBucket = unit && unit.shield > 0 ? Math.min(4, Math.ceil((unit.shield / Math.max(1, unit.maxHp || 1000)) * 8)) : 0;
    const sig = active.join(",") + (shieldInfo ? `|sh:${shieldInfo.style}:${shieldInfo.color}:${shieldBucket}` : "");
    if (view.statusSig === sig) return active;
    view.statusSig = sig;
    if (view.button.dataset) {
      view.button.dataset.statusVfx = active.join(",");
      if (shieldInfo) {
        view.button.dataset.shieldStyle = shieldInfo.style;
        view.button.style.setProperty("--shield-c", shieldInfo.color);
      } else {
        delete view.button.dataset.shieldStyle;
        view.button.style.removeProperty?.("--shield-c");
      }
    }
    root.FrostBatch11Light?.sync(view);
    if (view.statusOverlay) {
      view.statusOverlay.innerHTML = renderOverlayMarkup(active, unit, round);
      if (active.length) {
        const overlay = view.statusOverlay;
        if (prepared) paintSprites(overlay);
        else preparing?.then(() => {
          if (overlay.isConnected && view.statusSig === sig) paintSprites(overlay);
        });
      }
    }
    return active;
  }

  function bodyCenter(view, sr) {
    const body = view.button.querySelector?.(".u-body") || view.button;
    const br = body.getBoundingClientRect();
    if (!br.width || !sr.width) return null;
    return { x: br.left + br.width * 0.5 - sr.left, y: br.top + br.height * 0.52 - sr.top, view };
  }

  // Batch 11 poses every participant before dispatching the hits on a beat.
  // Read those positions together before more labels and status overlays
  // invalidate layout. Discard them before the next animation tick.
  const beatCenters = new WeakMap();
  function unitCenter(state, unit) {
    const view = state.nodes?.get(unit.uid);
    const scene = state.scene;
    if (!view?.button?.getBoundingClientRect || !scene?.getBoundingClientRect) return null;
    if (!(root.FrostEditions?.mixed || root.FrostBatch11?.active || root.FrostBatch12?.active || root.FrostBatch13?.active || root.FrostBatch14?.active || root.FrostBatch15?.active || root.FrostBatch16?.active || root.FrostBatch17?.active || (root.FrostBatch22?.active || root.FrostBatch21?.active || root.FrostBatch20?.active || root.FrostBatch19?.active || root.FrostBatch18?.active)) ||
        !view.button.matches?.(".lit-portrait.action-driven"))
      return bodyCenter(view, scene.getBoundingClientRect());
    let centers = beatCenters.get(state);
    if (!centers) {
      centers = new Map();
      const rect = scene.getBoundingClientRect();
      for (const actor of state.nodes.values()) {
        if (actor.button.matches(".lit-portrait.action-driven"))
          centers.set(actor, bodyCenter(actor, rect));
      }
      beatCenters.set(state, centers);
      queueMicrotask(() => beatCenters.delete(state));
    }
    return centers.has(view) ? centers.get(view) : bodyCenter(view, scene.getBoundingClientRect());
  }

  function triggerPulse(state, unit, statusKey) {
    const def = get(statusKey);
    if (!def || !state?.vfx || state.report?.training) return;
    const pos = unitCenter(state, unit);
    if (!pos) return;
    const { x, y } = pos;

    if (statusKey === "heal") {
      state.vfx.spawnHealBlessing?.(x, y, false);
      state.vfx.spawnRing?.(x, y + 18, { color: def.color, r0: 10, r1: 68, dur: 0.45, width: 2.8, squash: 0.44 });
    } else if (statusKey === "shield") {
      const sh = resolveShieldStyle(unit, state.round || 0);
      const col = sh?.color || def.color;
      state.vfx.spawnHealBlessing?.(x, y, true);
      state.vfx.spawnRing?.(x, y + 10, { color: col, r0: 16, r1: 76, dur: 0.46, width: 2.8, squash: 0.44 });
    } else if (statusKey === "cleanse") {
      state.vfx.spawnRing?.(x, y + 8, { color: def.color, r0: 8, r1: 78, dur: 0.48, width: 2.5, squash: 0.42 });
    } else if (def.category === "dot") {
      state.vfx.spawnHitSparks?.(x, y, def.color, false, unit.side === "enemy" ? 1 : -1);
      state.vfx.spawnRing?.(x, y + 14, { color: def.color, r0: 10, r1: 58, dur: 0.36, width: 2.4, squash: 0.44 });
    } else {
      state.vfx.spawnRing?.(x, y + 12, { color: def.color, r0: 10, r1: 60, dur: 0.38, width: 2.2, squash: 0.44 });
    }
  }

  function triggerShieldBreak(state, unit, reason = "broken") {
    if (!unit || !state || state.report?.training) return;
    const view = state.nodes?.get(unit.uid);
    if (view?.button) {
      view.button.classList.remove("shield-broken");
      void view.button.offsetWidth;
      view.button.classList.add("shield-broken");
      setTimeout(() => view.button.classList.remove("shield-broken"), 420);
    }
    if (!state.vfx) return;
    const pos = unitCenter(state, unit);
    if (!pos) return;
    const col = unit._shieldMeta?.color || unit.fxColor || "#7ae2ff";
    state.vfx.spawnRing?.(pos.x, pos.y, { color: col, r0: 26, r1: reason === "expired" ? 68 : 86, dur: 0.38, width: reason === "expired" ? 1.8 : 3.0, squash: 0.65 });
    if (reason !== "expired") {
      state.vfx.spawnHitSparks?.(pos.x, pos.y, col, true, unit.side === "enemy" ? 1 : -1);
    }
  }

  const api = Object.freeze({
    prepareAtlases,
    iconStyle,
    register,
    registerShieldStyle,
    resolveShieldStyle,
    get,
    list,
    liveMarks,
    extractActive,
    classifyAilment,
    renderOverlayMarkup,
    renderShieldWrapMarkup,
    syncUnitOverlay,
    triggerPulse,
    triggerShieldBreak,
    SHIELD_STYLES,
  });

  root.FrostStatusVfx = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window === "undefined" ? globalThis : window);
