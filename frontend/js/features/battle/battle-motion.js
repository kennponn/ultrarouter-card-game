/* Presentation choreography: 2.5D camera, ink-wash cut-ins, dash trails, lock-on reticles,
   VFX/SFX sync, plus full compatibility with card-specific sequence/dream/specialist/joinery/recipe FX.
   The battle report remains authoritative for targets, damage, order and snapshots. */
(function (root) {
  "use strict";
  const active = new Set();
  const frame = callback => root.requestAnimationFrame(callback);
  const stopFrame = id => root.cancelAnimationFrame(id);
  const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
  const ease = value => 1 - Math.pow(1 - value, 3);
  const easeOutBack = value => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(value - 1, 3) + c1 * Math.pow(value - 1, 2);
  };
  const safeEsc = v => String(v ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);

  function hitTimeFor(hitTimes, targetIndex, partIndex = 0, partCount = 1) {
    if (!Array.isArray(hitTimes) || hitTimes.length === 0) return null;
    const index = partCount > 1 ? partIndex : targetIndex;
    return hitTimes[Math.min(index, hitTimes.length - 1)];
  }

  const ELEM_INFO = {
    fire: { name: "焰", color: "#ff6454" },
    water: { name: "水", color: "#52b6ff" },
    plant: { name: "木", color: "#5cd882" },
    star: { name: "星", color: "#b182ff" },
    dark: { name: "暗", color: "#9da8c4" },
    time: { name: "时", color: "#43d6cc" },
    earth: { name: "岩", color: "#c99862" },
    thunder: { name: "雷", color: "#f2c652" },
    ice: { name: "霜", color: "#76d6f7" },
    steel: { name: "钢", color: "#a9b7c4" },
  };
  const BATCH02_CARDS = new Set(["xs137", "xs136", "xs072", "xs059", "xs080", "xs077", "xs134", "xs030", "xs076", "xs113", "xs042", "xs039"]);
  const BATCH03_CARDS = new Set(["xs049", "xs040", "xs082", "xs141", "xs052", "xs121", "xs123", "xs078", "xs193", "xs194", "xs203", "xs130"]);

  function current(battle) {
    if (!battle || battle.abort || battle.skip || battle.settled) return false;
    if (battle.preview) return battle.scene.isConnected;
    if (typeof root.battleCurrent === "function") return root.battleCurrent(battle);
    return !root.Store || (battle.epoch === root.Store.sessionEpoch && root.Store.ready());
  }
  function cancelBattleMotion(battle) {
    for (const action of [...active]) if (!battle || action.battle === battle) action.cancel();
  }

  function deriveSeal(source, skillName) {
    if (source?.girl?.ultSeal) return source.girl.ultSeal;
    if (source?.ultSeal) return source.ultSeal;
    if (source?.boss) return "灭世";
    const clean = String(skillName || "").replace(/[·\s\-—、，。!！?？【】「」]/g, "");
    if (clean.length >= 2) return clean.slice(0, 2);
    return source?.side === "enemy" ? "敌袭" : "奥义";
  }

  function createAction(battle, source, event) {
    const scene = battle.scene || document.getElementById("battle-scene");
    const plane = scene?.querySelector("#battle-stage, [data-battle-stage]");
    const stage = plane?.getBoundingClientRect().width ? plane : scene;
    const vfx = battle.vfx || null;
    const sfx = battle.preview || battle.report?.training ? null : (root.BattleSFX || null);
    const findUnit = uid => battle.nodes?.get(uid)?.button || document.getElementById("u-" + uid);
    const sourceNode = findUnit(source?.uid);
    const sourceBody = sourceNode?.querySelector(".u-body");
    const reduced = Boolean(root.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      || !sourceBody?.getBoundingClientRect().width
      || !scene?.getBoundingClientRect().width;
    const cleanup = [], pending = new Set();
    let cancelled = false, monitor = 0, actor = null, actorPosition = null;
    let monsterSprite = null, monsterStarted = 0;
    let bossWaveFired = false;

    const duration = Math.max(event.skill ? 960 : 520, Number(event.duration_ms) || 0);
    const introShare = event.skill ? 0.5 : 0.38;
    const impactShare = event.skill ? 0.32 : 0.42;
    const targets = event.targets || [];
    const attackType = source?.atkType || source?.girl?.atkType || "melee";
    const elem = source?.elem || source?.girl?.elem || "star";
    const skillKey = event.skill_key || (event.skill ? "skill" : "normal");
    const hasProfile = !reduced && skillKey !== "normal" && root.FrostCardDesigns?.[source.girlId]?.profiles?.[skillKey];
    const specialist = hasProfile && source.girl?.combatProfile === "specialist" && Boolean(battle.specialistEffects);
    const dream = specialist || (source?.girlId === "xs078" && hasProfile && Boolean(battle.dreamEffects));
    const joinery = source?.girlId === "xs039";
    const rescue = joinery && event.variant === "rescue";
    const ultimate = joinery && skillKey === "xs039-skill-2";
    const isUltimateSkill = Boolean(
      event.skill && (
        skillKey.endsWith("-skill-2")
        || (!source?.girlId?.startsWith("xs") && skillKey === "skill")
        || source?.boss
      )
    );
    const batch02Skill = event.kind === "action" && event.skill && BATCH02_CARDS.has(source?.girlId);
    const batch03Skill = event.kind === "action" && event.skill && BATCH03_CARDS.has(source?.girlId);
    const playUltimateCutin = isUltimateSkill || batch02Skill || (batch03Skill && isUltimateSkill);
    let finisherShatterPlayed = false;
    const recipe = source.girl && root.FrostFxModel?.createPack(source.girl).skills[skillKey];
    const tuning = recipe?.tuning;
    const chargeMs = tuning?.chargeMs ?? duration * introShare;
    const travelMs = tuning?.travelMs ?? duration * impactShare;
    const recoveryMs = tuning?.recoveryMs ?? duration * 0.2;
    const isAttack = target => battle.preview ? target.hostile : target.damage > 0 || target.absorbed > 0;
    const hostile = targets.filter(isAttack);
    const supportOnly = hostile.length === 0 && (battle.preview || targets.some(t => t.heal > 0 || t.shield > 0));
    const moves = hostile.length > 0 && ["melee", "heavy"].includes(attackType);
    const stride = tuning?.lunge ?? 1;

    let layer = null, cutinLayer = null, effects = null, joineryCanvas = null, dreamAction = null;
    const dreamProfile = dream
      ? { ...root.FrostCardDesigns[source.girlId].profiles[skillKey], ...root.FrostCardDesigns[source.girlId].profiles[skillKey].variants[event.variant] }
      : null;
    const dreamHit = dream ? dreamProfile.hitTimes[0] || 2200 : 0;
    let dreamTime = dreamHit;
    const dreamBaseTune = dream ? root.FrostCardDesigns[source.girlId].recipes[skillKey].tuning : null;
    const sequence = root.FrostSequenceEffects?.get(source.girlId, skillKey, event.variant);
    const fxColor = sequence?.palette?.primary || recipe?.colors?.[0] || source?.girl?.fxColor || source?.fxColor || ELEM_INFO[elem]?.color || "#f6cd87";
    const fxAccent = sequence?.palette?.accent || recipe?.colors?.[1] || source?.girl?.fxAccent || source?.fxAccent || "#fff3c8";
    const sequenceRate = sequence?.playbackRate || 1;
    const dreamTempo = (dream && tuning
      ? (chargeMs + travelMs + recoveryMs) / Math.max(1, dreamBaseTune.chargeMs + dreamBaseTune.travelMs + dreamBaseTune.recoveryMs)
      : 1) / sequenceRate;
    const sequenceBaseTune = root.FrostCardDesigns?.[source.girlId]?.recipes?.[skillKey]?.tuning || tuning;
    const sequenceTempo = sequence && sequenceBaseTune
      ? (chargeMs + travelMs + recoveryMs) / Math.max(1, sequenceBaseTune.chargeMs + sequenceBaseTune.travelMs + sequenceBaseTune.recoveryMs) / sequenceRate
      : 1;
    let sequenceAction = null, sequenceActive = false;
    let sequenceTime = sequence?.hitTimes?.[0] ?? Math.min(sequence?.baseDuration || 0, chargeMs + travelMs * 0.66);

    const swapActors = [];
    const swapUnits = rescue ? (event.units || []).filter(next => {
      const cur = battle.units.get(next.uid);
      return cur && cur.slot !== next.slot && Number.isInteger(next.slot);
    }) : [];

    const owns = node => {
      cleanup.push(() => node.remove());
      return node;
    };
    const cssClass = (node, name) => {
      if (!node || node.classList.contains(name)) return;
      node.classList.add(name);
      cleanup.push(() => node.classList.remove(name));
    };
    const valid = () => !cancelled && current(battle) && scene?.isConnected && sourceNode?.isConnected;

    function cancel() {
      if (cancelled) return;
      cancelled = true;
      stopFrame(monitor);
      for (const finish of [...pending]) finish(false);
      for (const restore of cleanup.reverse()) restore();
      active.delete(api);
      vfx?.resetCamera();
    }

    function watch() {
      if (!valid()) { cancel(); return; }
      if (monsterSprite && !battle.menuPaused) monsterSprite.draw(motionTime() - monsterStarted);
      monitor = frame(watch);
    }

    function motionTime() {
      return typeof root.battlePlaybackTime === "function" ? root.battlePlaybackTime(battle) : root.performance.now();
    }

    function tween(milliseconds, draw) {
      if (!valid()) { cancel(); return Promise.resolve(false); }
      if ((reduced || milliseconds <= 0) && !battle.menuPaused) { draw?.(1); return Promise.resolve(true); }
      return new Promise(resolve => {
        const sharedClock = typeof root.battlePlaybackTime === "function";
        const now = () => sharedClock ? root.battlePlaybackTime(battle) : root.performance.now();
        let elapsed = 0, previous = now(), raf = 0, done = false;
        const finish = result => {
          if (done) return;
          done = true;
          stopFrame(raf);
          pending.delete(finish);
          resolve(result);
        };
        pending.add(finish);
        if (!battle.menuPaused) draw?.(0);
        const tick = () => {
          if (!valid()) { cancel(); finish(false); return; }
          const currentTime = now();
          if (!battle.menuPaused) {
            elapsed += Math.max(0, currentTime - previous) * (sharedClock ? 1 : clamp(Number(battle.speed) || 1, 1, 4));
          }
          previous = currentTime;
          if (battle.menuPaused) { raf = frame(tick); return; }
          const progress = reduced || milliseconds <= 0 ? 1 : Math.min(1, elapsed / milliseconds);
          draw?.(progress);
          if (progress >= 1) finish(true);
          else raf = frame(tick);
        };
        raf = frame(tick);
      });
    }

    function bounds(body) {
      if (!body || !stage) return null;
      const box = body.getBoundingClientRect(), st = stage.getBoundingClientRect();
      if (!box.width || !box.height || !st.width || !st.height) return null;
      const sx = (stage.clientWidth || st.width) / st.width;
      const sy = (stage.clientHeight || st.height) / st.height;
      return {
        x: (box.left - st.left) * sx,
        y: (box.top - st.top) * sy,
        width: box.width * sx,
        height: box.height * sy,
      };
    }

    function point(uid) {
      const rect = bounds(findUnit(uid)?.querySelector(".u-body"));
      return rect && {
        x: rect.x + rect.width / 2,
        y: rect.y + rect.height * 0.55,
        footY: rect.y + rect.height * 0.94,
        rect,
      };
    }

    const origin = bounds(sourceBody);
    const rescueDestinations = new Map(swapUnits.map(next => [
      next.uid,
      point([...battle.units.values()].find(unit => unit.side === source.side && unit.slot === next.slot)?.uid),
    ]));
    const effectPoint = uid => rescueDestinations.get(uid) || point(uid);

    function screenEffectPoint(uid) {
      const body = findUnit(uid)?.querySelector(".u-body");
      const rect = body?.getBoundingClientRect();
      const sceneRect = scene?.getBoundingClientRect();
      if (!rect?.width || !rect.height || !sceneRect?.width || !sceneRect.height) return null;
      const sx = (scene.clientWidth || sceneRect.width) / sceneRect.width;
      const sy = (scene.clientHeight || sceneRect.height) / sceneRect.height;
      return {
        x: (rect.left + rect.width * 0.5 - sceneRect.left) * sx,
        y: (rect.top + rect.height * 0.55 - sceneRect.top) * sy,
      };
    }

    function actorPoint() {
      if (!actorPosition || !origin) return point(source.uid);
      const rect = { ...origin, ...actorPosition };
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height * 0.55, footY: rect.y + rect.height * 0.94, rect };
    }

    function ensureCutinLayer() {
      if (cutinLayer || reduced) return cutinLayer;
      cutinLayer = owns(document.createElement("div"));
      cutinLayer.className = "battle-cutin-layer";
      cutinLayer.setAttribute("aria-hidden", "true");
      cutinLayer.style.setProperty("--motion-color", fxColor);
      cutinLayer.style.setProperty("--motion-accent", fxAccent);
      scene.appendChild(cutinLayer);
      return cutinLayer;
    }

    function markTargets() {
      if (!layer || reduced || battle.report?.training) return;
      const seen = new Set();
      for (const t of targets) {
        if (seen.has(t.uid)) continue;
        seen.add(t.uid);
        const pt = effectPoint(t.uid);
        if (!pt) continue;
        const ret = owns(document.createElement("div"));
        const isSupp = !isAttack(t);
        ret.className = "bm-reticle" + (isSupp ? " is-support" : "") + (t.elemental === "advantage" ? " is-adv" : "");
        ret.style.left = pt.x + "px";
        ret.style.top = pt.y + "px";
        if (t.elemental === "advantage" && !isSupp) {
          ret.innerHTML = `<span class="bm-reticle-tag">克制</span>`;
        }
        layer.appendChild(ret);
      }
    }

    function spawnAfterimage(pos, alpha = 0.42) {
      if (!layer || !actor || !origin || battle.report?.training) return;
      const img = actor.querySelector("img");
      if (!img) return;
      const ghost = document.createElement("div");
      ghost.className = "bm-afterimage" + (source.side === "enemy" ? " bm-enemy" : "");
      ghost.style.left = pos.x + "px";
      ghost.style.top = pos.y + "px";
      ghost.style.width = origin.width + "px";
      ghost.style.height = origin.height + "px";
      ghost.style.opacity = String(alpha);
      const gi = document.createElement("img");
      gi.src = img.currentSrc || img.src;
      gi.alt = "";
      ghost.appendChild(gi);
      layer.appendChild(ghost);
      setTimeout(() => ghost.remove(), 340);
    }

    function sticker(phase, position) {
      if (!position || !layer || !source.girlId) return;
      if (!joinery || !["skill", "xs039-skill-2"].includes(skillKey)) return;
      const asset = root.FrostCardDesigns.xs039.assets?.[skillKey]?.[phase];
      const image = owns(document.createElement("img"));
      image.className = "bm-sticker";
      image.alt = "";
      const subjectSize = position.rect.width * (tuning?.scale ?? 1) * (joinery ? (phase === "cast" ? ultimate ? 1.25 : 0.95 : ultimate ? 1.55 : 1.02) : 1);
      const delivered = asset?.delivered, box = delivered?.contentBox;
      const imageSize = joinery && box ? subjectSize * delivered.width / Math.max(box[2], box[3]) : subjectSize;
      image.style.left = position.x - (joinery && box ? (box[0] + box[2] / 2 - delivered.width / 2) * imageSize / delivered.width : 0) + "px";
      image.style.top = position.y - (joinery && box ? (box[1] + box[3] / 2 - delivered.height / 2) * imageSize / delivered.height : 0) + "px";
      image.style.width = imageSize + "px";
      if (joinery) { image.classList.add("bm-joinery-sticker"); image.dataset.phase = phase; }
      image.style.mixBlendMode = asset?.blend === "screen" ? "screen" : "normal";
      image.addEventListener("error", () => image.remove(), { once: true });
      image.src = `content/cards/xs039/assets/fx/${skillKey}/${phase}.webp`;
      layer.append(image);
      return image;
    }

    function ground(uid) {
      const p = point(uid);
      return p && { x: p.x, y: p.rect.y + p.rect.height - 2, rect: p.rect };
    }

    function joineryDrawing(phase, progress, destination) {
      if (!joineryCanvas || !valid()) return;
      const ctx = joineryCanvas.getContext("2d"), width = stage.clientWidth, height = stage.clientHeight;
      const dpr = Math.min(root.devicePixelRatio || 1, 2);
      if (joineryCanvas.width !== Math.ceil(width * dpr) || joineryCanvas.height !== Math.ceil(height * dpr)) {
        joineryCanvas.width = Math.ceil(width * dpr);
        joineryCanvas.height = Math.ceil(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const from = point(source.uid), tint = recipe?.colors[0] || "#8edbd0", bone = recipe?.colors[1] || "#e7dfc8";
      if (!from) return;
      const t = clamp(progress, 0, 1), size = from.rect.width * (tuning?.scale || 1);
      const alpha = phase === "recover" ? 1 - t : 1;
      const line = (a, b, strength = 1, wide = 1.4) => {
        ctx.save(); ctx.globalAlpha = alpha * strength; ctx.lineCap = "round";
        ctx.shadowColor = tint; ctx.shadowBlur = 8; ctx.strokeStyle = tint; ctx.lineWidth = wide;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.shadowBlur = 0; ctx.strokeStyle = bone; ctx.lineWidth = 0.45; ctx.stroke(); ctx.restore();
      };
      const peg = (p, length, angle = 0, strength = 1) => {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(angle); ctx.globalAlpha = alpha * strength;
        ctx.fillStyle = bone; ctx.beginPath(); ctx.moveTo(-length * 0.1, -length * 0.4); ctx.lineTo(length * 0.1, -length * 0.4);
        ctx.lineTo(length * 0.08, length * 0.3); ctx.lineTo(0, length * 0.52); ctx.lineTo(-length * 0.08, length * 0.3); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#927955"; ctx.fillRect(-length * 0.12, -length * 0.3, length * 0.24, length * 0.1);
        ctx.fillStyle = tint; ctx.shadowColor = tint; ctx.shadowBlur = 10; ctx.beginPath(); ctx.arc(0, -length * 0.29, 2.1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      };
      const ring = (p, r, strength = 1, squash = 0.45) => {
        if (!p) return;
        ctx.save(); ctx.globalAlpha = alpha * strength; ctx.strokeStyle = tint; ctx.lineWidth = 1.4; ctx.shadowColor = tint; ctx.shadowBlur = 7;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, r, r * squash, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      };
      const glow = (p, r, strength) => {
        if (r <= 0 || strength <= 0) return;
        ctx.save(); ctx.globalAlpha = alpha * strength;
        const gradient = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        gradient.addColorStop(0, bone); gradient.addColorStop(0.22, tint); gradient.addColorStop(1, "#8edbd000");
        ctx.fillStyle = gradient; ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2); ctx.restore();
      };
      const cast = { x: from.x + from.rect.width * 0.12, y: from.y - from.rect.height * 0.13 };
      if (phase === "charge") {
        const count = ultimate ? 3 : 1, radius = size * (ultimate ? 0.28 : 0.08);
        for (let i = 0; i < count; i++) {
          const a = -Math.PI / 2 + i * Math.PI * 2 / 3, lit = ultimate ? clamp(t * 3 - i, 0, 1) : t;
          const p = { x: cast.x + Math.cos(a) * radius, y: cast.y + Math.sin(a) * radius };
          peg(p, size * 0.24, a + Math.PI / 2, lit); ring(p, size * (0.08 + 0.1 * lit), lit * 0.5, 1);
          if (ultimate) line(cast, p, lit * 0.6, 0.8);
        }
        ring(ground(source.uid), size * (0.15 + 0.2 * t), t * 0.65);
      } else if (rescue) {
        const endpoints = swapActors.map(item => ({ x: item.from.x + item.from.width / 2, y: item.from.y + item.from.height }));
        if (endpoints.length === 2) {
          line(endpoints[0], endpoints[1], 0.8); endpoints.forEach(p => ring(p, size * 0.32, 0.65));
        }
        const recipient = effectPoint(targets.find(hit => hit.heal > 0 || hit.cleansed?.length)?.uid || targets[0]?.uid);
        if (phase === "hit" && recipient) ring(recipient, size * (0.2 + 0.22 * t), Math.sin(t * Math.PI), 1.35);
      } else {
        const destinationPoint = destination || point(targets[0]?.uid);
        if (destinationPoint && phase === "release") {
          const reach = ease(t), offset = ultimate ? size * 0.035 : 0;
          const hitPoints = targets.map(hit => point(hit.uid)).filter(Boolean);
          const at = hitPoints.findIndex(p => Math.hypot(p.x - destinationPoint.x, p.y - destinationPoint.y) < 2);
          const start = ultimate && at > 0 ? hitPoints[at - 1] : cast;
          for (let i = 0; i < (ultimate ? 3 : 1); i++) {
            const y = (i - 1) * offset, a = { x: start.x, y: start.y + y }, b = { x: start.x + (destinationPoint.x - start.x) * reach, y: start.y + (destinationPoint.y - start.y) * reach + y };
            if (ultimate && at > 0) line({ x: cast.x, y: cast.y + y }, a, 0.55, 2.2);
            line(a, b, 1, ultimate ? 2.7 : 2.2); peg(b, size * (ultimate ? 0.17 : 0.22), Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2);
          }
        }
        if (destinationPoint && phase === "hit") {
          const force = ultimate ? 1 : event.skill ? 0.8 : 0.35, front = Math.pow(1 - t, 2), burst = ease(clamp(t * 2.4, 0, 1));
          glow(destinationPoint, size * (ultimate ? 0.65 : 0.43), front * (tuning?.flash ?? 0.4) * force);
          ring(destinationPoint, size * (0.18 + 0.52 * burst), (1 - t) * 0.95 * force, 0.62);
          ring(destinationPoint, size * (0.1 + 0.37 * burst), (1 - t) * 0.65 * force, 0.88);
          for (let i = 0; i < Math.round((ultimate ? 18 : 12) * (tuning?.particleScale ?? 1)); i++) {
            const angle = (i * 2.39996) + (event.seq || 1), r = size * (0.1 + 0.53 * ease(t)), p = { x: destinationPoint.x + Math.cos(angle) * r, y: destinationPoint.y + Math.sin(angle) * r * 0.7 };
            line(p, { x: p.x + Math.cos(angle) * size * 0.09 * (1 - t), y: p.y + Math.sin(angle) * size * 0.09 * (1 - t) }, (1 - t) * force, ultimate ? 1.6 : 1.2);
          }
        }
      }
      if (phase === "recover" && event.variant === "field") {
        const hitPoints = targets.map(hit => ground(hit.uid)).filter(Boolean), floor = ground(source.uid);
        if (hitPoints.length && floor) {
          const center = hitPoints.reduce((a, p) => ({ x: a.x + p.x / hitPoints.length, y: a.y + p.y / hitPoints.length }), { x: 0, y: 0 });
          const r = Math.max(size * 0.65, 35), points = [{ x: center.x - r, y: center.y + size * 0.15 }, { x: center.x + r, y: center.y + size * 0.15 }, { x: center.x, y: center.y - size * 0.65 }];
          points.forEach((p, i) => { line(p, points[(i + 1) % 3], 0.75, 1.5); peg(p, size * 0.22, 0, 0.8); });
        }
      }
    }

    function prepareSwap() {
      if (!rescue || reduced || swapActors.length || swapUnits.length !== 2 || !layer) return;
      for (const next of swapUnits) {
        const body = findUnit(next.uid)?.querySelector(".u-body"), image = body?.querySelector("img"), from = bounds(body);
        const other = swapUnits.find(item => item.uid !== next.uid), to = bounds(findUnit(other?.uid)?.querySelector(".u-body"));
        if (!body || !image || !from || !to) continue;
        const copy = owns(document.createElement("div")); copy.className = "bm-actor bm-swap-actor"; copy.dataset.sequenceUnit = next.uid;
        copy.style.width = from.width + "px"; copy.style.height = from.height + "px";
        const portraitImg = document.createElement("img"); portraitImg.className = "bm-avatar"; portraitImg.src = image.currentSrc || image.src; portraitImg.alt = ""; copy.append(portraitImg); layer.append(copy);
        const shadow = owns(document.createElement("i")); shadow.className = "bm-swap-shadow"; layer.append(shadow);
        const before = body.style.visibility; body.style.visibility = "hidden"; cleanup.push(() => { body.style.visibility = before; });
        cssClass(findUnit(next.uid), "bm-swapping");
        swapActors.push({ copy, shadow, from, to });
      }
    }

    function animateSwap(t) {
      prepareSwap();
      for (const item of swapActors) {
        const s = ease(clamp(t / 0.45, 0, 1)), p = ease(clamp((t - 0.32) / 0.68, 0, 1));
        const { from, to, copy, shadow } = item;
        copy.style.left = from.x + (to.x - from.x) * p + "px";
        copy.style.top = from.y + (to.y - from.y) * p + "px";
        copy.style.transform = `scale(${1 + (to.width / from.width - 1) * p},${1 + (to.height / from.height - 1) * p})`;
        shadow.style.left = from.x + from.width / 2 + (to.x + to.width / 2 - from.x - from.width / 2) * s + "px";
        shadow.style.top = from.y + from.height + (to.y + to.height - from.y - from.height) * s + "px";
        shadow.style.width = from.width * 0.6 + "px";
      }
    }

    function inside(position) {
      const st = stage.getBoundingClientRect();
      const width = stage.clientWidth || st.width, height = stage.clientHeight || st.height;
      return {
        x: clamp(position.x, 0, Math.max(0, width - origin.width)),
        y: clamp(position.y, 0, Math.max(0, height - origin.height)),
      };
    }

    function contact(uid) {
      const dst = point(uid);
      if (!dst || !origin) return null;
      const start = { x: origin.x + origin.width / 2, y: origin.y + origin.height / 2 };
      const end = { x: dst.rect.x + dst.rect.width / 2, y: dst.rect.y + dst.rect.height / 2 };
      const dx = end.x - start.x, dy = end.y - start.y, distance = Math.hypot(dx, dy);
      if (distance < 1) return inside({ x: origin.x, y: origin.y });
      const nx = dx / distance, ny = dy / distance;
      const reach = (Math.abs(nx) * (origin.width + dst.rect.width) + Math.abs(ny) * (origin.height + dst.rect.height)) / 2;
      const overlap = Math.min(origin.width, origin.height, dst.rect.width, dst.rect.height) * 0.18;
      const separation = Math.min(distance, Math.max(12, reach - overlap));
      return inside({
        x: origin.x + (dx - nx * separation) * stride,
        y: origin.y + (dy - ny * separation) * stride,
      });
    }

    function place(position) {
      actorPosition = inside(position);
      actor.style.left = actorPosition.x + "px";
      actor.style.top = actorPosition.y + "px";
    }

    function travel(position, milliseconds, jumping = false, leaveTrail = false) {
      if (!actor || !position) return tween(milliseconds);
      const from = { ...actorPosition };
      let nextGhost = 0.24;
      return tween(milliseconds, t => {
        const progress = ease(t);
        const cur = {
          x: from.x + (position.x - from.x) * progress,
          y: from.y + (position.y - from.y) * progress - (jumping ? Math.sin(Math.PI * t) * origin.height * 0.22 * stride : 0),
        };
        place(cur);
        const tilt = (source.side === "enemy" ? -1 : 1) * Math.sin(Math.PI * t) * (jumping ? 7 : 5);
        actor.style.transform = `skewX(${(-tilt * 0.65).toFixed(2)}deg) scale(${(1 + Math.sin(Math.PI * t) * 0.05).toFixed(3)})`;
        if (leaveTrail && t >= nextGhost && t < 0.88) {
          spawnAfterimage(cur, 0.44 - t * 0.26);
          nextGhost += 0.24;
        }
      });
    }

    function cloneActor() {
      const image = sourceBody?.querySelector("img");
      if (!image || !origin || !layer || reduced) return;
      actor = owns(document.createElement("div"));
      actor.className = "bm-actor" + (source.side === "enemy" ? " bm-enemy" : "");
      actor.style.width = origin.width + "px";
      actor.style.height = origin.height + "px";
      const face = document.createElement("img");
      face.className = "bm-avatar"; face.src = image.currentSrc || image.src; face.alt = "";
      actor.appendChild(face); layer.appendChild(actor); place({ x: origin.x, y: origin.y });
      if (source.monsterId && event.skill_key && !event.passive) {
        monsterSprite = root.MonsterMotion?.create(source.monsterId, event.skill_key);
        if (monsterSprite) {
          monsterSprite.onReady(() => { face.hidden = true; });
          actor.appendChild(monsterSprite.node);
          monsterStarted = motionTime();
          cleanup.push(() => monsterSprite.destroy());
        }
      }
      const before = sourceBody.style.getPropertyValue("visibility");
      const priority = sourceBody.style.getPropertyPriority("visibility");
      sourceBody.style.setProperty("visibility", "hidden");
      cleanup.push(() => before ? sourceBody.style.setProperty("visibility", before, priority) : sourceBody.style.removeProperty("visibility"));
    }

    async function portrait(milliseconds) {
      if (reduced) return;
      const hostLayer = ensureCutinLayer();
      const image = sourceBody?.querySelector("img");
      if (!hostLayer || !image) return;
      const elemInfo = ELEM_INFO[elem];
      const isEnemy = source.side === "enemy";
      const skillTitle = event.skill_name || recipe?.label || source.girl?.skills?.skill?.name || "奥义";
      const subTitle = recipe?.subtitle || source.girl?.roleName || source.title || (source.boss ? "终末首领 · BOSS" : "战魂解放");
      const sealText = deriveSeal(source, skillTitle);

      sfx?.play(source.boss ? "boss" : "ult");
      vfx?.spawnUltimateBackdrop(fxColor, fxAccent, isEnemy, Math.max(0.5, milliseconds / 1000));

      // ── 全屏色效层：环境异色 + 边缘暗角 + 元素光环潮汐（按元素配色）
      const TONE_MAP = {
        fire:   { tone: "#8c3a24", vig: "#c2401e" },
        water:  { tone: "#1e4a7a", vig: "#2e6fb8" },
        ice:    { tone: "#2a5a80", vig: "#4a9fd6" },
        plant:  { tone: "#2a6a34", vig: "#3f9e52" },
        star:   { tone: "#4a2a7a", vig: "#7a4fc0" },
        dark:   { tone: "#26202e", vig: "#4a3a5e" },
        time:   { tone: "#1a5a54", vig: "#2a8a80" },
        thunder:{ tone: "#6a5a1a", vig: "#c0a02e" },
        earth:  { tone: "#5a4426", vig: "#94743e" },
        steel:  { tone: "#3a424c", vig: "#5e6e80" },
      };
      const toneInfo = sequence?.env
        ? { tone: sequence.env.tone || fxColor, vig: sequence.env.vignette || fxColor }
        : source.bellEntry ? { tone: fxColor, vig: fxAccent } : (TONE_MAP[elem] || { tone: "#3a3a4a", vig: "#6a6a8a" });
      const ultDur = Math.max(0.5, milliseconds / 1000);
      const sourceScreenPoint = screenEffectPoint(source.uid);
      const sceneWidth = scene.clientWidth || scene.getBoundingClientRect().width;
      const sceneHeight = scene.clientHeight || scene.getBoundingClientRect().height;
      vfx?.spawnToneShift?.(toneInfo.tone, 0.4, ultDur * 0.85, 0.05);
      vfx?.spawnVignette?.(toneInfo.vig, 0.52, ultDur * 0.95, 0.08);
      vfx?.spawnAuraPulse?.(
        sourceScreenPoint ? sourceScreenPoint.x / sceneWidth : (isEnemy ? 0.68 : 0.32),
        sourceScreenPoint ? sourceScreenPoint.y / sceneHeight : 0.5,
        fxColor,
        fxAccent,
        3,
        ultDur * 0.8,
        0.1,
      );

      const cutin = owns(document.createElement("div"));
      cutin.className = "bm-cutin" + (isEnemy ? " bm-enemy" : "") + (source.boss ? " bm-boss" : "");
      cutin.style.setProperty("--motion-color", fxColor);
      cutin.style.setProperty("--motion-accent", fxAccent);
      cutin.innerHTML = `
        <div class="bm-cutin-ribbon"></div>
        <div class="bm-cutin-brush bm-brush-top"></div>
        <div class="bm-cutin-brush bm-brush-bot"></div>
        <img class="bm-cutin-echo" src="${safeEsc(image.currentSrc || image.src)}" alt="">
        <img class="bm-cutin-hero" src="${safeEsc(image.currentSrc || image.src)}" alt="">
        <div class="bm-cutin-meta">
          <div class="bm-cutin-kicker">
            ${elemInfo ? `<span class="bm-cutin-elem" style="--ec:${elemInfo.color}">${elemInfo.name}</span>` : ""}
            <span>${safeEsc(source.name || "")} · ${safeEsc(subTitle)}</span>
          </div>
          <strong class="bm-cutin-title">${safeEsc(skillTitle)}</strong>
          <div class="bm-cutin-inkbar"></div>
        </div>
        <div class="bm-cutin-seal" aria-hidden="true">${safeEsc(sealText)}</div>`;
      hostLayer.appendChild(cutin);
      hostLayer.classList.add("bm-cutscene");

      const heroImg = cutin.querySelector(".bm-cutin-hero");
      const echoImg = cutin.querySelector(".bm-cutin-echo");
      const meta = cutin.querySelector(".bm-cutin-meta");
      const seal = cutin.querySelector(".bm-cutin-seal");

      try {
        await tween(milliseconds, t => {
          const fadeIn = Math.min(1, t * 7.5);
          const fadeOut = Math.min(1, (1 - t) * 5.8);
          cutin.style.opacity = String(Math.min(fadeIn, fadeOut));
          const dir = isEnemy ? 1 : -1;
          const slide = (1 - ease(Math.min(1, t * 1.65))) * 54 * dir;
          const drift = t * -12 * dir;
          const flip = isEnemy ? "scaleX(-1) " : "";
          heroImg.style.transform = `${flip}translateX(${(slide + drift).toFixed(1)}px) scale(${(1.05 + t * 0.08).toFixed(3)})`;
          echoImg.style.transform = `${flip}translateX(${(slide * 1.35 - drift * 1.35).toFixed(1)}px) scale(${(1.22 + t * 0.1).toFixed(3)})`;
          meta.style.transform = `translateX(${((1 - ease(Math.min(1, t * 2.1))) * -38 * dir).toFixed(1)}px)`;
          const st = clamp((t - 0.14) / 0.24, 0, 1);
          const sScale = st <= 0 ? 2.3 : (1 + (1 - easeOutBack(st)) * 0.85);
          seal.style.opacity = String(Math.min(1, st * 4));
          seal.style.transform = `rotate(-12deg) scale(${sScale.toFixed(3)})`;
        });
      } finally {
        cutin.remove();
        hostLayer.classList.remove("bm-cutscene");
      }
    }

    function playBespokeHitFeel(target) {
      const dst = effectPoint(target.uid);
      if (!dst || battle.report?.training) return;
      const attack = isAttack(target);
      const dirX = source.side === "enemy" ? -1 : 1;
      if (attack) {
        const crit = Boolean(target.crit);
        sfx?.play(crit ? "crit" : (source?.girlId === "xs029" ? "bell" : "hit"));
        vfx?.spawnHitSparks(dst.x, dst.y, fxColor, crit, dirX);
        if (sequence?.env || batch03Skill) {
          vfx?.spawnRing?.(dst.x, dst.y + 18, { color: fxAccent, r0: 14, r1: isUltimateSkill ? 132 : 94, dur: 0.42, width: isUltimateSkill ? 4.2 : 3.0, squash: 0.42 });
          vfx?.spawnRing?.(dst.x, dst.y + 18, { color: fxColor, r0: 8, r1: isUltimateSkill ? 96 : 68, dur: 0.34, width: 2.2, squash: 0.42 });
        }
        vfx?.shake(crit ? 9 : (isUltimateSkill && batch03Skill ? 7.5 : 5.5), crit ? 260 : 190, dirX, 0.2);
        if (crit || (isUltimateSkill && sequence?.env?.hitStopOnUlt)) vfx?.hitStop(crit ? 40 : 28);
      } else if (target.heal > 0 || target.shield > 0) {
        sfx?.play(target.heal > 0 ? "heal" : "shield");
        vfx?.spawnHealBlessing(dst.x, dst.y, !(target.heal > 0));
        if (sequence?.env || batch03Skill) {
          vfx?.spawnRing?.(dst.x, dst.y + 16, { color: fxAccent, r0: 12, r1: 88, dur: 0.48, width: 2.6, squash: 0.42 });
        }
      }
    }

    function playFinisherShatter(target) {
      if (reduced || battle.report?.training || !playUltimateCutin || finisherShatterPlayed || !(target.damage > 0 || target.absorbed > 0)) return;
      const killed = battle.units?.get(target.uid)?.alive === false;
      const envForce = Boolean(isUltimateSkill && sequence?.env?.shatterOnUlt);
      if (!target.crit && !killed && !envForce) return;
      const dst = screenEffectPoint(target.uid);
      if (!dst) return;
      finisherShatterPlayed = true;
      vfx?.spawnScreenShatter?.(dst.x, dst.y, target.crit ? fxAccent : fxColor, 0.9);
    }

    function authoredAction(action) {
      const {beats,draw}=action, duration=sequence.baseDuration;
      const first=sequence.hitTimes[0],last=beats.at(-1)?.time??first;
      const heavy=['mallet','kiln','hull'].includes(sequence.choreography.kind);
      let start, previous=0;
      async function through(end) {
        if(!valid()) return false;
        const from=Math.min(end,Math.max(previous,motionTime()-start));
        // The previous paint snapped to an exact contact, possibly partway through
        // a display frame. Spread that small remainder over the next interval so
        // the first frame after a hit doesn't jump twice as far. Keep deadlines
        // on the battle clock even after a stall, pause, or speed change.
        const visibleFrom=Math.max(previous,from-(1000/60)*(battle.speed||1));
        const result=await tween(end-from,t=>{
          // Keep the preceding impact visible for this paint. A swap needs an
          // immediate redraw because merge() has already moved the real buttons.
          if(t || previous===0 || event.swapped?.length) draw(t===1?end:visibleFrom+(end-visibleFrom)*t);
        },true);
        previous=end;
        return result && valid();
      }
      async function segments(onImpact) {
        start=motionTime();
        // The portrait is part of the opening motion. End it by release,
        // without an extra cut-in clock before the character can move.
        const release=sequence.flight.releaseMs;
        const intro=isUltimateSkill && !battle.report?.training && !reduced
          ? portrait(release,true) : null;
        const [launched]=await Promise.all([through(release),intro]);
        if(!launched || !valid()) return false;
        if(battle.markPhase && !await battle.markPhase('release')) return false;
        if(sequence.flight.sound) sfx?.play(sequence.flight.sound);
        for(let i=0;i<beats.length;) {
          const at=beats[i].time;
          if(!await through(at)) return false;
          let accent=null;
          do {
            const beat=beats[i++];
            if(!beat.blocked && (beat.target.damage || beat.target.absorbed || beat.target.heal || beat.target.shield)) {
              if(!accent || beat.target.crit) accent=beat.target;
            }
            onImpact(beat.target,beat.index,beat.last);
          } while(i<beats.length && beats[i].time===at);
          if(accent && !battle.report?.training) {
            const final=at===last;
            if(accent.damage || accent.absorbed) {
              // One accent for the entire column, including mixed critical hits.
              const slam=sequence.skillKey==='xs029-skill-2';
              sfx?.play(slam?'bronze-slam':accent.crit?'crit':source.girlId==='xs029'?'bell':'hit');
              if(!reduced) {
                vfx?.shake((final?(isUltimateSkill?7:4):2.1)*(accent.crit?1.17:1),final?170:78,
                  (source.side==='enemy'?-1:1)*(heavy?.22:1),heavy?1:.15);
                // Contact compression lives in the sampled pose. Slowing only the
                // camera here made it fall behind the cast and jump on recovery.
              }
            } else sfx?.play(accent.heal?'heal':'shield');
          }
          if (battle.markPhase && !await battle.markPhase('hit')) return false;
        }
        if (!beats.length) return through(first);
        return true;
      }
      async function finish() {
        if(!valid() || (battle.markPhase && !await battle.markPhase('recover'))) return;
        await through(duration);
      }
      return {duration,segments,finish};
    }

    let directed=null;
    async function begin() {
      const reaction = !reduced && (root.Legion27FX?.reaction(source,event) || root.Resonance26FX?.reaction(source,event));
      const fracture = event.kind === "aura" && event.skill_key === "bell-unwind";
      if (!valid() || event.skipped || (!reaction && !fracture && (!["action", "summon"].includes(event.kind) || event.passive))) { cancel(); return api; }
      active.add(api);
      monitor = frame(watch);
      if (battle.menuPaused && !await tween(0)) return api;

      // The game uses battle.stage for the map. The painter needs its DOM plane.
      const view = Object.create(battle, {
        stage: {value: stage}, isCurrent: {value: valid}, playbackTime: {value: motionTime},
        contactAt: {get: () => battle.contactAt, set: time => { battle.contactAt = time; }},
      });
      if (!reduced && source.bellEntry && root.FrostBellFX) {
        directed = root.FrostBellFX.cast(view, source, event, sfx);
        if (directed) {
          cleanup.push(directed.destroy);
          return api;
        }
      }
      if (fracture) { cancel(); return api; }
      if (!reduced && source.monsterId && root.MonsterMotion?.cast) {
        const cast = root.MonsterMotion.cast(view, source, event, tween);
        if (cast) {
          cleanup.push(cast.destroy);
          if (await cast.ready() && valid()) { directed=cast; return api; }
          cast.destroy();
          if (!valid()) return api;
        }
      }
      const track = !reduced && (reaction || root.FrostActionTracks?.select(sequence));
      if (track && root.FrostActionBattle && (event.kind === "action" || reaction)) {
        const assets = root.FrostActionTracks.preload(source.girlId,track.action);
        await assets?.ready;
        if (!valid()) return api;
        if (assets?.failures) scene.dataset.sequenceFailure = source.girlId + "/" + skillKey;
        directed = root.FrostActionBattle.begin(view,source,event,track,reduced,sfx);
        cleanup.push(directed.destroy);
        return api;
      }
      if (!reduced && sequence && (recipe || sequence.mode === "choreography") && root.FrostSequenceBattle) {
        sequenceAction = root.FrostSequenceBattle.begin(view, source, event, recipe, sequence);
        cleanup.push(() => sequenceAction.destroy());
        while (valid() && !sequenceAction.ready()) await new Promise(resolve => setTimeout(resolve, 16));
        if (!valid()) return api;
        if (sequenceAction.beats) {
          directed = authoredAction(sequenceAction);
          return api;
        }
        sequenceActive = sequenceAction.loaded();
        if (sequenceActive) {
          if (!battle.report?.training && !reduced) {
            if (playUltimateCutin && event.kind === "action") {
              await portrait(540);
              if (!valid()) return api;
            }
            const sp = point(source.uid);
            if (sp) {
              vfx?.focusPoint(sp.x, sp.y, playUltimateCutin ? 1.08 : 1.05);
              vfx?.spawnMagicCircle(sp.x, sp.footY, { color: fxColor, accent: fxAccent, radius: isUltimateSkill ? 64 : 52, dur: isUltimateSkill ? 0.92 : 0.72, pillar: playUltimateCutin || batch03Skill });
            }
            if (sequence?.env && vfx?.spawnEnvironment) {
              const firstTargetPt = targets[0] ? screenEffectPoint(targets[0].uid) : null;
              const srcScreenPt = screenEffectPoint(source.uid);
              const poolPt = supportOnly ? srcScreenPt : (firstTargetPt || srcScreenPt);
              const sw = Math.max(1, scene.clientWidth || scene.getBoundingClientRect().width);
              const sh = Math.max(1, scene.clientHeight || scene.getBoundingClientRect().height);
              vfx.spawnEnvironment({
                ...sequence.env,
                mood: sequence.mood || sequence.env.mood || "normal",
                rim: sequence.env.rim || fxColor,
                accent: sequence.env.accent || fxAccent,
                dur: Math.max(1.2, (sequence.baseDuration || 2600) * sequenceTempo / 1000),
                poolX: poolPt ? poolPt.x / sw : (source.side === "enemy" ? 0.34 : 0.66),
                poolY: poolPt ? Math.min(0.84, (poolPt.y / sh) + 0.14) : 0.72,
              });
            }
          }
          if (rescue && !reduced) {
            layer = owns(document.createElement("div"));
            layer.className = "battle-motion-layer";
            stage.append(layer);
            prepareSwap();
          }
          await tween(sequenceTime * sequenceTempo, t => {
            sequenceAction.draw(t * sequenceTime);
            if (rescue) animateSwap(t);
          });
          if (battle.markPhase && !await battle.markPhase("hit")) return api;
          return api;
        }
        sequenceAction.destroy();
        scene.dataset.sequenceFailure = source.girlId + "/" + skillKey + "/" + (event.variant || "default");
      }

      if (dream) {
        if (!battle.report?.training && !reduced && playUltimateCutin && event.kind === "action") {
          await portrait(540);
          if (!valid()) return api;
        }
        dreamAction = (specialist ? battle.specialistEffects : battle.dreamEffects).begin(
          { ...source, s: source.s ? JSON.parse(JSON.stringify(source.s)) : undefined, nightmares: JSON.parse(JSON.stringify(source.nightmares || [])) },
          event,
          recipe,
        );
        cleanup.push(() => dreamAction.destroy());
        while (valid() && !dreamAction.ready()) await new Promise(resolve => setTimeout(resolve, 16));
        await tween(dreamHit * dreamTempo, t => dreamAction.draw(t * dreamHit));
        if (battle.markPhase && !await battle.markPhase("hit")) return api;
        return api;
      }

      if (!reduced) {
        layer = owns(document.createElement("div"));
        layer.className = "battle-motion-layer";
        layer.setAttribute("aria-hidden", "true");
        layer.style.setProperty("--motion-color", fxColor);
        layer.style.setProperty("--motion-light", fxAccent);
        layer.style.setProperty("--motion-accent", fxAccent);
        if (recipe) layer.dataset.style = recipe.style;
        if (joinery) layer.dataset.card = "xs039";
        stage.appendChild(layer);
        cssClass(sourceNode, "bm-source");
        if (event.skill) {
          const shadeHost = ensureCutinLayer() || layer;
          const shade = owns(document.createElement("div"));
          shade.className = "bm-shade" + (source.boss ? " bm-boss-shade" : "");
          shadeHost.appendChild(shade);
        }
        if (!joinery) cloneActor();
        markTargets();
        if (joinery) {
          joineryCanvas = owns(document.createElement("canvas"));
          joineryCanvas.className = "battle-spell-canvas bm-joinery-canvas";
          layer.append(joineryCanvas);
        }
        if (recipe && root.FrostFxLayers) {
          effects = root.FrostFxLayers.attach({
            host: layer, recipe, actorPoint, point: effectPoint, targets: targets.map(target => target.uid),
            speed: () => battle.menuPaused ? 0 : battle.speed, wait: tween, valid, seed: event.seq,
          });
          cleanup.push(effects.destroy);
        }

        const sp = point(source.uid);
        if (sp && !battle.report?.training) {
          vfx?.focusPoint(sp.x, sp.y, event.skill ? 1.1 : 1.05);
          if (attackType === "magic" || event.skill || supportOnly) {
            vfx?.spawnMagicCircle(sp.x, sp.footY, {
              color: fxColor,
              accent: fxAccent,
              radius: source.boss ? 94 : 52,
              dur: event.skill ? 1.05 : 0.62,
              pillar: Boolean(event.skill || supportOnly),
            });
          }
        }
      }

      effects?.emit("charge");
      const cast = sticker("cast", point(source.uid));
      if (battle.markPhase && !await battle.markPhase("charge")) return api;
      const cutin = tuning ? (tuning.cutin || batch02Skill) : event.skill;
      if (joinery) {
        await Promise.all([
          cutin ? portrait(Math.min(720, chargeMs * 0.72)) : Promise.resolve(),
          tween(chargeMs, t => {
            joineryDrawing("charge", t);
            if (cast) {
              cast.style.opacity = String(Math.min(1, t * 4));
              cast.style.transform = `translate(-50%, -50%) scale(${0.78 + 0.22 * ease(t)})`;
            }
          }),
        ]);
        cast?.remove();
        return api;
      }
      const portraitMs = cutin ? Math.min(720, Math.max(380, chargeMs * 0.72)) : 0;
      if (cutin) await portrait(portraitMs);
      if (valid()) {
        const preparation = tuning ? Math.max(120, chargeMs * (cutin ? 0.32 : 1)) : Math.max(0, chargeMs - portraitMs);
        if (moves) {
          const firstHostile = point(hostile[0].uid);
          if (firstHostile && !battle.report?.training) vfx?.focusPoint(firstHostile.x, firstHostile.y, event.skill ? 1.12 : 1.07);
          await travel(contact(hostile[0].uid), preparation, attackType === "heavy", true);
        } else {
          if (attackType === "magic") sfx?.play("magic");
          const focusTarget = targets[0] && point(targets[0].uid);
          if (focusTarget && !supportOnly && !battle.report?.training) {
            const sp = point(source.uid);
            const mx = sp ? (sp.x + focusTarget.x) * 0.5 : focusTarget.x;
            const my = sp ? (sp.y + focusTarget.y) * 0.5 : focusTarget.y;
            vfx?.focusPoint(mx, my, event.skill ? 1.08 : 1.04);
          }
          await tween(preparation, t => {
            if (!actor) return;
            const lift = attackType === "magic" ? -Math.sin(Math.PI * t) * 12 * stride : -Math.sin(Math.PI * t) * 5 * stride;
            const lean = attackType === "ranged" ? (source.side === "enemy" ? 1 : -1) * Math.sin(Math.PI * t) * 9 * stride : 0;
            actor.style.transform = `translate(${lean.toFixed(1)}px, ${lift.toFixed(1)}px) scale(${(1 + Math.sin(Math.PI * t) * 0.04).toFixed(3)})`;
          });
        }
      }
      cast?.remove();
      return api;
    }

    // Bell motifs share the card renderer's clock and reduced-motion path.
    // Each strike is driven by one recorded target, including the two cuts.
    function bellImpact(dst, index, attack) {
      if (!vfx || !source.bellEntry || (!event.skill && skillKey !== 'bell-split')) return;
      const {x, y} = dst;
      if (!attack) {
        vfx.spawnAuraPulse?.(x, y, fxColor, fxAccent, 2, .55);
        return;
      }
      switch (source.motif) {
        case 'ink':
          vfx.spawnInkSlash?.(x, y, {color:fxColor, accent:fxAccent, angle:-.85, cross:true, radius:68});
          break;
        case 'forge':
          vfx.spawnFissure?.(x, y + 20, fxColor, .58);
          break;
        case 'tide': case 'chime': case 'eclipse': {
          const flat = source.motif === 'tide', inward = source.motif === 'eclipse';
          for (let i=0;i<2;i++) vfx.spawnRing?.(x, y + (flat ? 18 : 0), {
            color:i ? fxAccent : fxColor, r0:inward ? 84-i*18 : 6, r1:inward ? 2 : 86-i*22,
            squash:flat ? .38 : 1, dur:.42+.16*i, lineWidth:3,
          });
          break;
        }
        case 'frost':
          vfx.spawnLightning?.(x-18, y-78, x, y+16, fxColor, fxAccent, .36);
          vfx.spawnMagicCircle?.(x, y+16, {color:fxColor, accent:fxAccent, radius:50, dur:.52, pillar:true});
          break;
        case 'fracture':
          vfx.spawnInkSlash?.(x, y, {color:index%2 ? fxAccent : fxColor, accent:fxAccent, angle:index%2 ? .85 : -.85, cross:event.skill});
          break;
      }
    }

    async function presentImpact(target, index = 0, onImpact) {
      if (!valid()) { cancel(); return false; }
      if (battle.menuPaused && !await tween(0)) return false;
      const hitTime = hitTimeFor(sequence?.hitTimes || dreamProfile?.hitTimes, index);
      if (Number.isFinite(hitTime) && sequenceActive && hitTime > sequenceTime) {
        const from = sequenceTime;
        await tween((hitTime - from) * sequenceTempo, t => sequenceAction.draw(from + t * (hitTime - from)));
        sequenceTime = hitTime;
      } else if (Number.isFinite(hitTime) && dream && hitTime > dreamTime) {
        const from = dreamTime;
        await tween((hitTime - from) * dreamTempo, t => dreamAction.draw(from + t * (hitTime - from)));
        dreamTime = hitTime;
      }
      if (sequenceActive || dream) {
        playBespokeHitFeel(target);
        onImpact?.();
        playFinisherShatter(target);
        return valid();
      }
      const node = findUnit(target.uid), dst = effectPoint(target.uid);
      if (!node) return true;
      const attack = isAttack(target);
      const isAoE = targets.length >= 3;
      const beat = travelMs / Math.max(1, targets.length);
      if (index === 0) effects?.emit("release");
      if (!joinery) effects?.release(dst, beat * 0.35);
      if (battle.markPhase && !await battle.markPhase("release")) return false;
      if (reduced) {
        onImpact?.();
        playFinisherShatter(target);
        return !battle.markPhase || await battle.markPhase("hit");
      }

      cssClass(node, "bm-target");
      const dirX = source.side === "enemy" ? -1 : 1;

      if (joinery) {
        await tween(beat * 0.35, t => {
          joineryDrawing("release", t, dst);
          if (rescue && index === 0) animateSwap(t);
        });
      } else if (attack && moves && index > 0) {
        await travel(contact(target.uid), Math.max(70, beat * 0.35), false, true);
      } else if (attack && source.boss && !bossWaveFired && isAoE && dst && !battle.report?.training) {
        bossWaveFired = true;
        const sp = point(source.uid);
        const pts = hostile.map(t => effectPoint(t.uid)).filter(Boolean);
        if (sp && pts.length) {
          if (source.bellEntry) vfx?.spawnAuraPulse?.(sp.x, sp.y, fxColor, fxAccent, 2, .6);
          else vfx?.spawnBossTidal(sp.x, sp.y, pts, fxColor, fxAccent);
          vfx?.shake(12, 380, -1, 0.3);
        }
        await tween(Math.max(60, beat * 0.35));
      } else if (attack && attackType === "ranged" && layer && dst) {
        const sp = point(source.uid);
        if (sp) {
          const flightMs = Math.max(95, beat * 0.38);
          sfx?.play("arrow");
          const pStyle = elem === "plant" ? "leaf" : "arrow";
          vfx?.spawnProjectile(sp.x, sp.y - 8, dst.x, dst.y, flightMs / 1000, {
            color: fxColor, accent: fxAccent, style: pStyle,
          });
          if (battle.vfx) await tween(flightMs);
          else {
            const orb = owns(document.createElement("i")); orb.className = "bm-projectile";
            layer.appendChild(orb);
            await tween(flightMs, t => {
              orb.style.left = sp.x + (dst.x - sp.x) * t + "px";
              orb.style.top = sp.y + (dst.y - sp.y) * t - Math.sin(Math.PI * t) * 18 + "px";
            });
            orb.remove();
          }
        }
      } else if (!effects && attack && attackType === "magic" && layer && dst) {
        const sp = point(source.uid);
        if (sp) {
          const flightMs = Math.max(95, beat * 0.38);
          vfx?.spawnProjectile(sp.x, sp.y - 8, dst.x, dst.y, flightMs / 1000, {
            color: fxColor, accent: fxAccent, style: "orb",
          });
          await tween(flightMs);
        }
      } else {
        await tween(beat * 0.35);
      }

      if (!valid()) { cancel(); return false; }
      if (battle.menuPaused && !await tween(0)) return false;

      if (actor && attack) {
        actor.style.transform = `translateX(${dirX * 12}px) scale(1.06)`;
      }
      if (dst && (!isAoE || index === 0) && !battle.report?.training) {
        vfx?.focusPoint(dst.x, dst.y, target.crit || event.skill ? 1.12 : 1.06);
      }

      onImpact?.();
      playFinisherShatter(target);
      if (!layer || !dst) return true;

      bellImpact(dst, index, attack);
      effects?.emit("hit", target.uid);
      if (!joinery) effects?.impact(dst, index, beat * 0.65);

      if (attack) {
        const crit = Boolean(target.crit);
        if (attackType === "melee") {
          sfx?.play(crit ? "crit" : "slash");
          vfx?.spawnInkSlash(dst.x, dst.y, {
            color: fxColor,
            accent: fxAccent,
            dir: dirX,
            cross: crit || Boolean(event.skill),
            claws: source.img?.includes("wolf") ? 3 : 0,
          });
        } else if (attackType === "heavy") {
          sfx?.play("heavy");
        } else {
          sfx?.play(crit ? "crit" : "hit");
        }
        vfx?.spawnElementalBurst(dst.x, dst.y, elem, {
          color: fxColor,
          accent: fxAccent,
          skill: event.skill,
          crit,
          atkType: attackType,
          dirX,
        });
        if (crit || event.skill || attackType === "heavy") {
          vfx?.hitStop(crit ? 48 : 26);
          vfx?.shake(crit ? 10 : (event.skill ? 7.5 : 5.5), crit ? 280 : 200, dirX, 0.24);
        } else {
          vfx?.shake(3.5, 130, dirX, 0.14);
        }
      } else if (target.heal > 0 || target.shield > 0) {
        if (index === 0) sfx?.play(target.heal > 0 ? "heal" : "shield");
        vfx?.spawnHealBlessing(dst.x, dst.y, !(target.heal > 0));
      }

      const pulse = owns(document.createElement("i"));
      pulse.className = "bm-impact" + (attack ? "" : " bm-support");
      pulse.style.left = dst.x + "px"; pulse.style.top = dst.y + "px";
      layer.appendChild(pulse);
      const hurtUnit = battle.waves?.[battle.waveIdx]?.find(u => u.uid === target.uid);
      const hurt = attack && hurtUnit?.monsterId ? root.MonsterMotion?.create(hurtUnit.monsterId, "hurt") : null;
      if (hurt) { node.querySelector(".u-body")?.appendChild(hurt.node); cleanup.push(() => hurt.destroy()); }
      const hit = sticker("impact", dst);
      if (battle.markPhase && !await battle.markPhase("hit")) return false;
      const oldTranslate = node.style.translate;
      cleanup.push(() => { node.style.translate = oldTranslate; });
      const hitHold = joinery && event.skill && !rescue ? recoveryMs * 0.4 / Math.max(1, targets.length) : 0;
      await tween(beat * 0.65 + hitHold, t => {
        hurt?.draw(t * hurt.duration);
        if (joinery) joineryDrawing("hit", t, dst);
        pulse.style.opacity = String((1 - t) * (tuning?.flash ?? 1));
        pulse.style.transform = `translate(-50%, -50%) scale(${(0.35 + t * 1.2) * (tuning?.scale ?? 1)}) rotate(${attack ? -24 : 0}deg)`;
        if (attack && tuning?.shake) {
          const force = joinery ? ultimate ? 15 : event.skill ? 12 : 5 : 5;
          const recoil = joinery ? Math.sin(Math.PI * t) * force * 0.45 * Math.sign(dst.x - point(source.uid).x) : 0;
          node.style.translate = `${recoil + Math.sin(4 * Math.PI * t) * (1 - t) * force * tuning.shake}px`;
        }
        if (hit) {
          hit.style.opacity = String(Math.min(1, (1 - t) * 4));
          if (joinery) {
            hit.style.transform = `translate(-50%, -50%) scale(${ultimate ? 0.62 + 0.62 * ease(clamp(t * 1.8, 0, 1)) : t < 0.4 ? 1.18 - 0.18 * ease(t / 0.4) : 1 - 0.18 * ease((t - 0.4) / 0.6)})`;
          }
        }
      });
      node.style.translate = oldTranslate;
      hurt?.destroy();
      hit?.remove();
      pulse.remove();
      return valid();
    }

    async function impact(target, index = 0, onImpact) {
      try { return await presentImpact(target, index, onImpact); }
      catch (error) { cancel(); throw error; }
    }

    async function segments(onImpact) {
      const hitTimes = sequenceActive ? sequence.hitTimes || [] : dreamProfile.hitTimes;
      const beats = targets.flatMap((target, index) => {
        const parts = target.parts?.length ? target.parts : [target];
        return parts.map((part, i) => ({
          target: { ...part, uid: target.uid },
          index,
          last: i === parts.length - 1,
          time: hitTimeFor(hitTimes, index, i, parts.length) ?? (sequenceActive ? sequenceTime : dreamHit),
        }));
      }).sort((a, b) => a.time - b.time || a.index - b.index);
      for (const beat of beats) {
        if (!valid()) return false;
        if (sequenceActive) {
          if (beat.time > sequenceTime) {
            const from = sequenceTime;
            await tween((beat.time - from) * sequenceTempo, t => sequenceAction.draw(from + t * (beat.time - from)));
            sequenceTime = beat.time;
          }
        } else if (beat.time > dreamTime) {
          const from = dreamTime;
          await tween((beat.time - from) * dreamTempo, t => dreamAction.draw(from + t * (beat.time - from)));
          dreamTime = beat.time;
        }
        if (battle.menuPaused && !await tween(0)) return false;
        playBespokeHitFeel(beat.target);
        onImpact?.(beat.target, beat.index, beat.last);
        playFinisherShatter(beat.target);
      }
      return true;
    }

    async function finish() {
      try {
        if (valid()) {
          vfx?.resetCamera();
          if (directed) { await directed.finish(); return; }
          if (sequenceActive) {
            await tween(Math.max(0, sequence.baseDuration - sequenceTime) * sequenceTempo, t =>
              sequenceAction.draw(sequenceTime + t * (sequence.baseDuration - sequenceTime)));
            return;
          }
          if (dream) {
            await tween((dreamProfile.durationMs - dreamTime) * dreamTempo, t =>
              dreamAction.draw(dreamTime + t * (dreamProfile.durationMs - dreamTime)));
            return;
          }
          effects?.emit("recover");
          if (battle.markPhase && !await battle.markPhase("recover")) return;
          if (actor && origin && moves) await travel({ x: origin.x, y: origin.y }, recoveryMs, false, false);
          else await tween(recoveryMs * (joinery && event.skill && !rescue ? 0.6 : 1), joinery ? t => joineryDrawing("recover", t) : undefined);
          if (monsterSprite) await tween(monsterSprite.duration - (motionTime() - monsterStarted));
          await effects?.drain();
        }
      } finally { cancel(); }
    }

    const api = {
      battle, begin, impact, get segments() { return directed ? directed.segments : (sequenceActive || dream) && targets.some(t => t.parts?.length) ? segments : null; }, finish, cancel,
      get durationMs() {
        if (directed) return directed.duration;
        return sequenceActive ? sequence.baseDuration * sequenceTempo
          : dream ? dreamProfile.durationMs * dreamTempo
            : chargeMs + travelMs + recoveryMs;
      },
      get active() { return valid(); },
    };
    return api;
  }

  async function beginBattleAction(battle, source, event) {
    cancelBattleMotion(battle);
    const action = createAction(battle, source, event);
    try { return await action.begin(); }
    catch (error) { action.cancel(); throw error; }
  }

  root.BattleMotion = Object.freeze({ beginBattleAction, cancelBattleMotion, hitTimeFor });
})(window);
