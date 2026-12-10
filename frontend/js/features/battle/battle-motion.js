/* Presentation choreography: 2.5D camera, ink-wash cut-ins, dash trails, lock-on reticles & VFX sync.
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

  function current(battle) {
    if (!battle || battle.abort || battle.skip || battle.settled) return false;
    if (typeof root.battleCurrent === "function") return root.battleCurrent(battle);
    return !root.Store || (battle.epoch === root.Store.sessionEpoch && root.Store.ready());
  }
  const safeEsc = v => typeof root.esc === "function"
    ? root.esc(v)
    : String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function cancelBattleMotion(battle) {
    for (const action of [...active]) if (!battle || action.battle === battle) action.cancel();
  }
  function findUnit(uid) { return document.getElementById("u-" + uid); }

  function createAction(battle, source, event) {
    const scene = document.getElementById("battle-scene");
    const plane = document.getElementById("battle-stage");
    const stage = plane?.getBoundingClientRect().width ? plane : scene;
    const sourceNode = findUnit(source?.uid);
    const sourceBody = sourceNode?.querySelector(".u-body");
    const reduced = Boolean(root.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      || !sourceBody?.getBoundingClientRect().width
      || !scene?.getBoundingClientRect().width;
    const cleanup = [], pending = new Set();
    let monsterSprite = null, monsterStarted = 0;
    let cancelled = false, monitor = 0, actor = null, actorPosition = null;

    const targets = event.targets || [];
    const duration = Math.max(event.skill ? 900 : 620, Number(event.duration_ms) || 0);
    const introShare = event.skill ? 0.48 : 0.36;
    const impactShare = event.skill ? 0.34 : 0.42;
    const attackType = source?.atkType || source?.girl?.atkType || "melee";
    const elem = source?.elem || source?.girl?.elem || "fire";
    const fxColor = source?.girl?.fxColor || source?.fxColor || (source?.side === "ally" ? "#f6cd87" : "#ff6c6c");
    const fxAccent = source?.girl?.fxAccent || source?.fxAccent || "#fff3c8";
    const hostile = targets.filter(target => target.damage > 0 || target.absorbed > 0);
    const supportOnly = hostile.length === 0 && targets.some(t => t.heal > 0 || t.shield > 0);
    const moves = hostile.length > 0 && ["melee", "heavy"].includes(attackType);

    let worldLayer = null;
    let cutinLayer = null;
    let bossWaveFired = false;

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
      battle.vfx?.resetCamera();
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
        height: box.height * sy
      };
    }

    function point(uid) {
      const rect = bounds(findUnit(uid)?.querySelector(".u-body"));
      return rect && { x: rect.x + rect.width / 2, y: rect.y + rect.height * 0.52, footY: rect.y + rect.height * 0.94, rect };
    }

    const origin = bounds(sourceBody);

    function inside(position) {
      const st = stage.getBoundingClientRect();
      const width = stage.clientWidth || st.width, height = stage.clientHeight || st.height;
      return {
        x: clamp(position.x, 0, Math.max(0, width - origin.width)),
        y: clamp(position.y, 0, Math.max(0, height - origin.height))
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
      const overlap = Math.min(origin.width, origin.height, dst.rect.width, dst.rect.height) * 0.2;
      const separation = Math.min(distance, Math.max(12, reach - overlap));
      return inside({
        x: end.x - nx * separation - origin.width / 2,
        y: end.y - ny * separation - origin.height / 2
      });
    }

    function place(position) {
      actorPosition = inside(position);
      actor.style.left = actorPosition.x + "px";
      actor.style.top = actorPosition.y + "px";
    }

    function spawnAfterimage(pos, alpha = 0.42) {
      if (!worldLayer || !actor || !origin) return;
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
      worldLayer.appendChild(ghost);
      setTimeout(() => ghost.remove(), 340);
    }

    function travel(position, milliseconds, jumping = false, leaveTrail = false) {
      if (!actor || !position) return tween(milliseconds);
      const from = { ...actorPosition };
      let nextGhost = 0.22;
      return tween(milliseconds, t => {
        const progress = ease(t);
        const cur = {
          x: from.x + (position.x - from.x) * progress,
          y: from.y + (position.y - from.y) * progress - (jumping ? Math.sin(Math.PI * t) * origin.height * 0.26 : 0)
        };
        place(cur);
        const tilt = (source.side === "enemy" ? -1 : 1) * Math.sin(Math.PI * t) * (jumping ? 8 : 6);
        actor.style.transform = `skewX(${(-tilt * 0.7).toFixed(2)}deg) scale(${(1 + Math.sin(Math.PI * t) * 0.06).toFixed(3)})`;
        if (leaveTrail && t >= nextGhost && t < 0.88) {
          spawnAfterimage(cur, 0.48 - t * 0.28);
          nextGhost += 0.22;
        }
      });
    }

    function cloneActor() {
      const image = sourceBody?.querySelector("img");
      if (!image || !origin || !worldLayer || reduced) return;
      actor = owns(document.createElement("div"));
      actor.className = "bm-actor" + (source.side === "enemy" ? " bm-enemy" : "");
      actor.style.width = origin.width + "px";
      actor.style.height = origin.height + "px";
      const face = document.createElement("img");
      face.className = "bm-avatar";
      face.src = image.currentSrc || image.src;
      face.alt = "";
      actor.appendChild(face);
      worldLayer.appendChild(actor);
      place({ x: origin.x, y: origin.y });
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
      cleanup.push(() => before
        ? sourceBody.style.setProperty("visibility", before, priority)
        : sourceBody.style.removeProperty("visibility"));
    }

    function markTargets() {
      if (!worldLayer || reduced) return;
      const seen = new Set();
      for (const t of targets) {
        if (seen.has(t.uid)) continue;
        seen.add(t.uid);
        const pt = point(t.uid);
        if (!pt) continue;
        const ret = owns(document.createElement("div"));
        const isSupp = !(t.damage > 0 || t.absorbed > 0);
        ret.className = "bm-reticle" + (isSupp ? " is-support" : "") + (t.elemental === "advantage" ? " is-adv" : "");
        ret.style.left = pt.x + "px";
        ret.style.top = pt.y + "px";
        if (t.elemental === "advantage" && !isSupp) {
          ret.innerHTML = `<span class="bm-reticle-tag">克制</span>`;
        }
        worldLayer.appendChild(ret);
      }
    }

    async function portrait(milliseconds) {
      if (!cutinLayer || reduced) return;
      const image = sourceBody?.querySelector("img");
      if (!image) return;
      const elemInfo = typeof ELEM === "undefined" ? null : ELEM[elem];
      const isEnemy = source.side === "enemy";
      const sealText = source.girl?.ultSeal || source.ultSeal || (source.boss ? "灭世" : "奥义");
      const subTitle = source.girl?.title || source.title || source.girl?.atlas?.title || (source.boss ? "首领" : "战魂解放");

      root.BattleSFX?.play(source.boss ? "boss" : "ult");
      battle.vfx?.spawnUltimateBackdrop(fxColor, fxAccent, isEnemy, Math.max(0.55, milliseconds / 1000));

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
          <strong class="bm-cutin-title">${safeEsc(event.skill_name || "")}</strong>
          <div class="bm-cutin-inkbar"></div>
        </div>
        <div class="bm-cutin-seal" aria-hidden="true">${safeEsc(sealText)}</div>
      `;
      cutinLayer.appendChild(cutin);
      cutinLayer.classList.add("bm-cutscene");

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
          const slide = (1 - ease(Math.min(1, t * 1.65))) * 58 * dir;
          const drift = t * -14 * dir;
          const flip = isEnemy ? "scaleX(-1) " : "";
          heroImg.style.transform = `${flip}translateX(${(slide + drift).toFixed(1)}px) scale(${(1.06 + t * 0.08).toFixed(3)})`;
          echoImg.style.transform = `${flip}translateX(${(slide * 1.4 - drift * 1.4).toFixed(1)}px) scale(${(1.24 + t * 0.1).toFixed(3)})`;
          meta.style.transform = `translateX(${((1 - ease(Math.min(1, t * 2.1))) * -42 * dir).toFixed(1)}px)`;
          const st = clamp((t - 0.14) / 0.24, 0, 1);
          const sScale = st <= 0 ? 2.4 : (1 + (1 - easeOutBack(st)) * 0.9);
          seal.style.opacity = String(Math.min(1, st * 4));
          seal.style.transform = `rotate(-12deg) scale(${sScale.toFixed(3)})`;
        });
      } finally {
        cutin.remove();
        cutinLayer.classList.remove("bm-cutscene");
      }
    }

    function joineryArt(phase, position) {
      if (!worldLayer || !position || source.girlId !== "xs039" || !["skill","xs039-skill-2"].includes(event.skill_key) || phase === "impact" && event.variant === "rescue") return null;
      const art = owns(document.createElement("img"));
      art.className = "bm-joinery-art";
      art.src = `content/cards/xs039/assets/fx/${event.skill_key}/${phase}.webp`; art.alt = "";
      art.style.left = position.x + "px"; art.style.top = position.y + "px";
      worldLayer.appendChild(art);
      return art;
    }
    async function begin() {
      if (!valid() || event.skipped || ["round", "wave", "ailment"].includes(event.kind)) { cancel(); return api; }
      active.add(api);
      monitor = frame(watch);
      if (battle.menuPaused && !await tween(0)) return api;

      if (!reduced) {
        worldLayer = owns(document.createElement("div"));
        worldLayer.className = "battle-motion-layer";
        worldLayer.setAttribute("aria-hidden", "true");
        worldLayer.style.setProperty("--motion-color", fxColor);
        worldLayer.style.setProperty("--motion-accent", fxAccent);
        stage.appendChild(worldLayer);

        cutinLayer = owns(document.createElement("div"));
        cutinLayer.className = "battle-cutin-layer";
        cutinLayer.setAttribute("aria-hidden", "true");
        cutinLayer.style.setProperty("--motion-color", fxColor);
        cutinLayer.style.setProperty("--motion-accent", fxAccent);
        scene.appendChild(cutinLayer);

        cssClass(sourceNode, "bm-source");
        if (event.skill) {
          const shade = owns(document.createElement("div"));
          shade.className = "bm-shade" + (source.boss ? " bm-boss-shade" : "");
          cutinLayer.appendChild(shade);
        }
        cloneActor();
        markTargets();

        const sp = point(source.uid);
        if (sp) {
          battle.vfx?.focusPoint(sp.x, sp.y, event.skill ? 1.11 : 1.06);
          if (attackType === "magic" || event.skill || supportOnly) {
            battle.vfx?.spawnMagicCircle(sp.x, sp.footY, {
              color: fxColor,
              accent: fxAccent,
              radius: source.boss ? 98 : 54,
              dur: event.skill ? 1.1 : 0.65,
              pillar: event.skill || supportOnly,
            });
          }
        }
      }

      if (event.skill) {
        await portrait(Math.min(760, duration * 0.38));
      }

      const castArt = joineryArt("cast", origin);
      if (valid()) {
        const preparation = duration * (introShare - (event.skill ? 0.34 : 0));
        if (moves) {
          const firstHostile = point(hostile[0].uid);
          if (firstHostile) battle.vfx?.focusPoint(firstHostile.x, firstHostile.y, event.skill ? 1.13 : 1.08);
          await travel(contact(hostile[0].uid), Math.max(150, preparation), attackType === "heavy", true);
        } else {
          if (attackType === "magic") root.BattleSFX?.play("magic");
          const focusTarget = targets[0] && point(targets[0].uid);
          if (focusTarget && !supportOnly) {
            const sp = point(source.uid);
            const mx = sp ? (sp.x + focusTarget.x) * 0.5 : focusTarget.x;
            const my = sp ? (sp.y + focusTarget.y) * 0.5 : focusTarget.y;
            battle.vfx?.focusPoint(mx, my, event.skill ? 1.09 : 1.05);
          }
          await tween(Math.max(130, preparation), t => {
            if (!actor) return;
            const lift = attackType === "magic" ? -Math.sin(Math.PI * t) * 14 : -Math.sin(Math.PI * t) * 6;
            const lean = attackType === "ranged" ? (source.side === "enemy" ? 1 : -1) * Math.sin(Math.PI * t) * 10 : 0;
            actor.style.transform = `translate(${lean.toFixed(1)}px, ${lift.toFixed(1)}px) scale(${(1 + Math.sin(Math.PI * t) * 0.05).toFixed(3)})`;
          });
        }
      }
      castArt?.remove();
      return api;
    }

    async function presentImpact(target, index = 0, onImpact) {
      if (!valid()) { cancel(); return false; }
      if (battle.menuPaused && !await tween(0)) return false;
      const node = findUnit(target.uid), dst = point(target.uid);
      if (!node) return true;
      const attack = target.damage > 0 || target.absorbed > 0;
      const isAoE = targets.length >= 3;
      const rawBeat = (duration * impactShare) / Math.max(1, targets.length);
      const beat = isAoE ? clamp(rawBeat, 85, 165) : clamp(rawBeat, 180, 380);
      if (reduced) { onImpact?.(); return true; }

      cssClass(node, "bm-target");
      const dirX = source.side === "enemy" ? -1 : 1;

      if (attack && moves && index > 0) {
        await travel(contact(target.uid), Math.max(80, beat * 0.42), false, true);
      } else if (attack && attackType === "ranged" && worldLayer && dst) {
        const sp = point(source.uid);
        if (sp) {
          const flightMs = Math.max(115, beat * 0.48);
          root.BattleSFX?.play("arrow");
          const pStyle = source.girlId === "c06" ? "arrow" : source.girlId === "c02" ? "leaf" : "orb";
          battle.vfx?.spawnProjectile(sp.x, sp.y - 8, dst.x, dst.y, flightMs / 1000, {
            color: fxColor,
            accent: fxAccent,
            style: pStyle,
          });
          if (battle.vfx) await tween(flightMs);
          else {
            const orb = owns(document.createElement("i")); orb.className = "bm-projectile";
            worldLayer.appendChild(orb);
            await tween(flightMs, t => {
              orb.style.left = sp.x + (dst.x - sp.x) * t + "px";
              orb.style.top = sp.y + (dst.y - sp.y) * t - Math.sin(Math.PI * t) * 18 + "px";
            });
            orb.remove();
          }
        }
      } else if (attack && source.boss && !bossWaveFired && isAoE && dst) {
        bossWaveFired = true;
        const sp = point(source.uid);
        const pts = targets.map(t => point(t.uid)).filter(Boolean);
        if (sp && pts.length) {
          battle.vfx?.spawnBossTidal(sp.x, sp.y, pts, fxColor, fxAccent);
          battle.vfx?.shake(14, 420, -1, 0.3);
        }
        await tween(Math.max(70, beat * 0.4));
      } else {
        await tween(Math.max(45, beat * (isAoE && index > 0 ? 0.26 : 0.34)));
      }

      if (!valid()) { cancel(); return false; }
      if (battle.menuPaused && !await tween(0)) return false;

      // Strike pose punch on actor
      if (actor && attack) {
        actor.style.transform = `translateX(${dirX * 14}px) scale(1.07)`;
      }

      // Focus camera toward strike target on single/big hits
      if (dst && (!isAoE || index === 0)) {
        battle.vfx?.focusPoint(dst.x, dst.y, target.crit || event.skill ? 1.13 : 1.07);
      }

      onImpact?.();

      if (dst) {
        if (attack) {
          const crit = Boolean(target.crit);
          if (attackType === "melee") {
            root.BattleSFX?.play(crit ? "crit" : "slash");
            battle.vfx?.spawnInkSlash(dst.x, dst.y, {
              color: fxColor,
              accent: fxAccent,
              dir: dirX,
              cross: crit || event.skill,
              claws: source.id === "wolf" ? 3 : 0,
            });
          } else if (attackType === "heavy") {
            root.BattleSFX?.play("heavy");
          } else {
            root.BattleSFX?.play(crit ? "crit" : "hit");
          }
          battle.vfx?.spawnElementalBurst(dst.x, dst.y, elem, {
            color: fxColor,
            accent: fxAccent,
            skill: event.skill,
            crit,
            atkType: attackType,
            dirX,
          });
          if (crit || event.skill || attackType === "heavy") {
            battle.vfx?.hitStop(crit ? 52 : 28);
            battle.vfx?.shake(crit ? 11 : (event.skill ? 8 : 6), crit ? 300 : 210, dirX, 0.25);
          } else {
            battle.vfx?.shake(3.8, 140, dirX, 0.15);
          }
        } else if (target.heal > 0 || target.shield > 0) {
          if (index === 0) root.BattleSFX?.play(target.heal > 0 ? "heal" : "shield");
          battle.vfx?.spawnHealBlessing(dst.x, dst.y, !(target.heal > 0));
        }
      }

      const hurtUnit = battle.waves?.[battle.waveIdx]?.find(u => u.uid === target.uid);
      const hurt = attack && hurtUnit?.monsterId ? root.MonsterMotion?.create(hurtUnit.monsterId, "hurt") : null;
      if (hurt) { node.querySelector(".u-body")?.appendChild(hurt.node); cleanup.push(() => hurt.destroy()); }
      const impactArt = joineryArt("impact", dst);
      await tween(Math.max(45, beat * (isAoE ? 0.42 : 0.56)), t => hurt?.draw(t * hurt.duration));
      hurt?.destroy();
      impactArt?.remove();
      return valid();
    }

    async function impact(target, index = 0, onImpact) {
      try { return await presentImpact(target, index, onImpact); }
      catch (error) { cancel(); throw error; }
    }

    async function finish() {
      try {
        if (valid()) {
          battle.vfx?.resetCamera();
          const recovery = Math.max(Math.min(260, duration * 0.2), monsterSprite ? monsterSprite.duration - (motionTime() - monsterStarted) : 0);
          if (actor && origin && moves) await travel({ x: origin.x, y: origin.y }, recovery, false, false);
          else await tween(monsterSprite ? recovery : recovery * 0.65);
        }
      } finally { cancel(); }
    }

    const api = { battle, begin, impact, finish, cancel, get active() { return valid(); } };
    return api;
  }

  async function beginBattleAction(battle, source, event) {
    cancelBattleMotion(battle);
    const action = createAction(battle, source, event);
    try { return await action.begin(); }
    catch (error) { action.cancel(); throw error; }
  }

  root.BattleMotion = Object.freeze({ beginBattleAction, cancelBattleMotion });
})(window);
