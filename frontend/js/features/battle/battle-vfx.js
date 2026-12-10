/* 60fps Canvas VFX Engine & 2.5D Battle Camera Controller for Starfrost Battle System.
   Instance-scoped per FrostBattle mount (supports main stage, Shadow DOM previews, and probes).
   Synced to battle.playbackTime() so 0.5x/1x/2x/4x speed and pause freeze every particle cleanly. */
(function (root) {
  "use strict";

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);

  const ELEM_COLORS = {
    fire: "#ff6454",
    water: "#52b6ff",
    plant: "#5cd882",
    star: "#b182ff",
    dark: "#9da8c4",
    time: "#43d6cc",
    thunder: "#f2c652",
    earth: "#c99862",
    ice: "#76d6f7",
    steel: "#a9b7c4",
  };


  function reducedMotion() {
    return Boolean(root.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  }

  function hexToRgba(hex, alpha) {
    if (!hex || typeof hex !== "string") return `rgba(255,220,150,${alpha})`;
    if (hex.startsWith("rgb")) return hex;
    let h = hex.replace("#", "").trim();
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    if (Number.isNaN(n)) return `rgba(255,220,150,${alpha})`;
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function attach(battle) {
    const sceneEl = document.getElementById("battle-scene");
    const stageEl = sceneEl?.querySelector("#battle-stage");
    if (!stageEl || reducedMotion()) return null;
    const worldCanvas = sceneEl.querySelector("#vfx-canvas");
    const screenCanvas = sceneEl.querySelector("#vfx-screen-canvas");
    if (!worldCanvas || !screenCanvas) return null;
    const worldCtx = worldCanvas.getContext("2d");
    const screenCtx = screenCanvas.getContext("2d");
    if (!worldCtx || !screenCtx) return null;

    const lockCamera = Boolean(battle.report?.training);
    let width = 1;
    let height = 1;
    let dpr = 1;
    let rafId = 0;
    let destroyed = false;
    let lastClock = battlePlaybackTime(battle);
    let wallLast = performance.now();
    let resizeObs = null;

    const cam = {
      scale: lockCamera ? 1 : 1.02,
      tx: 0,
      ty: 0,
      targetScale: lockCamera ? 1 : 1.02,
      targetTx: 0,
      targetTy: 0,
      shakePower: 0,
      shakeDur: 0,
      shakeAge: 0,
      shakeDirX: 0,
      shakeDirY: 0,
      hitStop: 0,
      driftPhase: 0,
    };

    const ambient = [];
    const particles = [];
    const slashes = [];
    const rings = [];
    const magicCircles = [];
    const projectiles = [];
    const bolts = [];
    const fissures = [];
    const screenSpeedlines = [];
    const screenFlashes = [];

    function seedAmbient() {
      if (lockCamera || ambient.length >= 30) return;
      while (ambient.length < 30) {
        const isInk = ambient.length % 5 === 0;
        ambient.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: rand(-10, 12),
          vy: isInk ? rand(-16, -6) : rand(-22, -7),
          size: isInk ? rand(14, 34) : rand(1.4, 3.6),
          alpha: isInk ? rand(0.04, 0.09) : rand(0.24, 0.68),
          phase: Math.random() * Math.PI * 2,
          hue: isInk ? "#56b9c8" : (Math.random() > 0.42 ? "#ffe8a6" : "#8ee5ff"),
          isInk,
        });
      }
    }

    function resize() {
      if (destroyed || !sceneEl.isConnected || !battleCurrent(battle) || battle.skip || battle.playbackComplete) return;
      const rect = sceneEl.getBoundingClientRect();
      width = Math.max(1, Math.round(sceneEl.clientWidth || rect.width));
      height = Math.max(1, Math.round(sceneEl.clientHeight || rect.height));
      dpr = Math.min(root.devicePixelRatio || 1, 2);
      const pw = Math.round(width * dpr);
      const ph = Math.round(height * dpr);
      for (const c of [worldCanvas, screenCanvas]) {
        if (c.width !== pw || c.height !== ph) {
          c.width = pw;
          c.height = ph;
        }
      }
      worldCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      screenCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seedAmbient();
    }

    function clearEffects() {
      particles.length = 0;
      slashes.length = 0;
      rings.length = 0;
      magicCircles.length = 0;
      projectiles.length = 0;
      bolts.length = 0;
      fissures.length = 0;
      screenSpeedlines.length = 0;
      screenFlashes.length = 0;
      worldCtx.clearRect(0, 0, width, height);
      screenCtx.clearRect(0, 0, width, height);
    }

    function focusPoint(px, py, zoom = 1.09) {
      if (destroyed || lockCamera || reducedMotion()) return;
      const z = clamp(zoom, 1.02, 1.16);
      const maxTx = ((z - 1) * width) * 0.42;
      const maxTy = ((z - 1) * height) * 0.4;
      const dx = (width * 0.5 - px) * 0.44;
      const dy = (height * 0.52 - py) * 0.4;
      cam.targetScale = z;
      cam.targetTx = clamp(dx, -maxTx, maxTx);
      cam.targetTy = clamp(dy, -maxTy, maxTy);
    }

    function resetCamera() {
      cam.targetScale = (lockCamera || reducedMotion()) ? 1 : 1.02;
      cam.targetTx = 0;
      cam.targetTy = 0;
      if ((lockCamera || reducedMotion()) && stageEl && stageEl !== sceneEl) {
        stageEl.style.transform = "";
      }
    }

    function shake(power = 7, durationMs = 260, dirX = 0, dirY = 0) {
      if (destroyed || lockCamera || reducedMotion()) return;
      cam.shakePower = Math.max(cam.shakePower, power);
      cam.shakeDur = Math.max(cam.shakeDur - cam.shakeAge, durationMs / 1000);
      cam.shakeAge = 0;
      cam.shakeDirX = dirX;
      cam.shakeDirY = dirY;
    }

    function hitStop(ms = 48) {
      if (destroyed || lockCamera || reducedMotion()) return;
      cam.hitStop = Math.max(cam.hitStop, ms / 1000);
    }

    function spawnFlash(color = "#ffffff", alpha = 0.42, dur = 0.24, radial = false) {
      if (destroyed || reducedMotion()) return;
      screenFlashes.push({ color, alpha, dur, age: 0, radial });
    }

    function spawnUltimateBackdrop(color = "#ff8a5c", accent = "#ffe296", isEnemy = false, dur = 0.72) {
      if (destroyed || reducedMotion()) return;
      screenSpeedlines.push({
        color,
        accent,
        isEnemy,
        dur,
        age: 0,
        lines: Array.from({ length: 40 }, () => ({
          angle: rand(0, Math.PI * 2),
          dist: rand(0.18, 0.52),
          len: rand(0.28, 0.62),
          width: rand(1.2, 4.0),
          speed: rand(1.4, 3.2),
          ink: Math.random() < 0.35,
        })),
      });
      spawnFlash(color, 0.22, 0.34, true);
    }

    function spawnInkSlash(x, y, opts = {}) {
      if (destroyed || reducedMotion()) return;
      const {
        color = "#ff7e47",
        accent = "#fff2c6",
        radius = clamp(width * 0.068, 40, 94),
        angle = rand(-0.65, 0.55),
        sweep = 2.25,
        dir = 1,
        dur = 0.34,
        cross = false,
        claws = 0,
      } = opts;
      if (claws > 0) {
        for (let i = 0; i < claws; i++) {
          slashes.push({
            x: x + (i - (claws - 1) / 2) * 14,
            y: y + (i - (claws - 1) / 2) * 11,
            color,
            accent,
            radius: radius * rand(0.82, 1.02),
            angle: angle + (i - 1) * 0.08,
            sweep: sweep * 0.78,
            dir,
            dur: dur * 0.9,
            age: -i * 0.025,
            thickness: rand(8, 12),
          });
        }
        return;
      }
      slashes.push({ x, y, color, accent, radius, angle, sweep, dir, dur, age: 0, thickness: 15 });
      if (cross) {
        slashes.push({
          x, y, color: accent, accent: "#ffffff",
          radius: radius * 1.08, angle: angle + 1.55, sweep: sweep * 0.95,
          dir: -dir, dur: dur * 1.06, age: -0.045, thickness: 12,
        });
      }
      for (let i = 0; i < 12; i++) {
        const a = angle + rand(-sweep * 0.45, sweep * 0.45);
        const sp = rand(120, 310);
        particles.push({
          x: x + Math.cos(a) * radius * 0.5,
          y: y + Math.sin(a) * radius * 0.5,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - rand(20, 70),
          drag: 0.91,
          gravity: 220,
          size: rand(2.5, 6.2),
          color: i % 3 === 0 ? "#131926" : (i % 2 === 0 ? color : accent),
          shape: i % 3 === 0 ? "ink" : "spark",
          dur: rand(0.26, 0.5),
          age: 0,
        });
      }
    }

    function spawnMagicCircle(x, y, opts = {}) {
      if (destroyed || reducedMotion()) return;
      magicCircles.push({
        x,
        y,
        radius: opts.radius || clamp(width * 0.062, 38, 84),
        color: opts.color || "#ffe296",
        accent: opts.accent || "#ffffff",
        dur: opts.dur || 0.72,
        age: 0,
        squash: opts.squash ?? 0.36,
        spin: opts.spin ?? 2.4,
        pillar: Boolean(opts.pillar),
      });
    }

    function spawnRing(x, y, opts = {}) {
      if (destroyed || reducedMotion()) return;
      rings.push({
        x,
        y,
        r0: opts.r0 ?? 10,
        r1: opts.r1 ?? clamp(width * 0.075, 44, 104),
        color: opts.color || "#ffe296",
        width: opts.lineWidth ?? 5,
        dur: opts.dur ?? 0.38,
        age: 0,
        squash: opts.squash ?? 1,
        ink: Boolean(opts.ink),
      });
    }

    function spawnProjectile(fromX, fromY, toX, toY, durSec, opts = {}) {
      if (destroyed || reducedMotion()) return;
      const dx = toX - fromX, dy = toY - fromY;
      const midX = (fromX + toX) * 0.5;
      const arcLift = opts.arc ?? clamp(Math.hypot(dx, dy) * 0.14, 14, 64);
      const midY = (fromY + toY) * 0.5 - arcLift;
      projectiles.push({
        x0: fromX, y0: fromY,
        cx: midX, cy: midY,
        x1: toX, y1: toY,
        color: opts.color || "#8ee66c",
        accent: opts.accent || "#ffffff",
        style: opts.style || "orb",
        dur: Math.max(0.08, durSec),
        age: 0,
        trail: [],
      });
    }

    function spawnLightning(x0, y0, x1, y1, color = "#3fd2c7", accent = "#f5d7ff", dur = 0.34) {
      if (destroyed || reducedMotion()) return;
      const segs = 9;
      const pts = [];
      const dx = x1 - x0, dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const jitter = (i === 0 || i === segs) ? 0 : rand(-24, 24);
        pts.push({ x: x0 + dx * t + nx * jitter, y: y0 + dy * t + ny * jitter });
      }
      bolts.push({ pts, color, accent, dur, age: 0, width: rand(3, 5.2) });
    }

    function spawnFissure(x, y, color = "#b182ff", dur = 0.72) {
      if (destroyed || reducedMotion()) return;
      const cracks = Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI * 2 * i) / 6 + rand(-0.25, 0.25);
        const len = rand(30, 72);
        const midA = a + rand(-0.25, 0.25);
        return {
          x1: x + Math.cos(midA) * len * 0.55,
          y1: y + Math.sin(midA) * len * 0.25,
          x2: x + Math.cos(a) * len,
          y2: y + Math.sin(a) * len * 0.36,
        };
      });
      fissures.push({ x, y, cracks, color, dur, age: 0 });
    }

    function spawnHitSparks(x, y, color = "#ffe296", crit = false, dirX = 1) {
      if (destroyed || reducedMotion()) return;
      const count = crit ? 20 : 11;
      spawnRing(x, y, { r0: 8, r1: crit ? 74 : 48, color, lineWidth: crit ? 5.5 : 3.2, dur: 0.3 });
      if (crit) {
        spawnRing(x, y, { r0: 14, r1: 98, color: "#141824", lineWidth: 7.5, dur: 0.34, ink: true });
        spawnFlash("#fff3cf", 0.2, 0.16, true);
      }
      particles.push({
        x, y, vx: 0, vy: 0, drag: 1, gravity: 0,
        size: crit ? 40 : 24,
        color: "#ffffff",
        glow: color,
        shape: "star4",
        dur: crit ? 0.28 : 0.2,
        age: 0,
        rot: rand(-0.4, 0.4),
      });
      for (let i = 0; i < count; i++) {
        const baseAngle = dirX >= 0 ? rand(-1.3, 1.3) : rand(Math.PI - 1.3, Math.PI + 1.3);
        const a = Math.random() < 0.65 ? baseAngle : rand(0, Math.PI * 2);
        const sp = rand(crit ? 140 : 85, crit ? 410 : 260);
        particles.push({
          x, y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - rand(10, 60),
          drag: 0.9,
          gravity: 250,
          size: rand(crit ? 2.8 : 2, crit ? 6.5 : 4.8),
          color: i % 4 === 0 ? "#ffffff" : (i % 5 === 0 ? "#151a28" : color),
          shape: i % 5 === 0 ? "ink" : "spark",
          dur: rand(0.24, 0.46),
          age: 0,
        });
      }
    }

    function spawnElementalBurst(x, y, elem = "fire", opts = {}) {
      if (destroyed || reducedMotion()) return;
      const color = opts.color || ELEM_COLORS[elem] || "#ff7e47";
      const accent = opts.accent || "#fff1c2";
      const big = Boolean(opts.skill);
      const crit = Boolean(opts.crit);
      const scale = big ? 1.28 : 0.9;

      spawnHitSparks(x, y, color, crit || big, opts.dirX ?? 1);

      if (elem === "fire") {
        spawnMagicCircle(x, y + 24, { color, accent, radius: 54 * scale, dur: 0.6 });
        spawnRing(x, y, { r0: 12, r1: 82 * scale, color, lineWidth: 4.5, dur: 0.4 });
        for (let i = 0; i < (big ? 22 : 12); i++) {
          const a = rand(0, Math.PI * 2);
          const sp = rand(40, 200 * scale);
          particles.push({
            x: x + rand(-18, 18), y: y + rand(-14, 18),
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(80, 180),
            drag: 0.93, gravity: -140,
            size: rand(4, 9.5) * scale,
            color: i % 3 === 0 ? "#fff5d1" : (i % 2 === 0 ? color : "#ff3f2e"),
            shape: i % 3 === 0 ? "petal" : "ember",
            rot: rand(0, Math.PI * 2), vrot: rand(-6, 6),
            dur: rand(0.36, 0.68), age: 0,
          });
        }
      } else if (elem === "water" || elem === "ice") {
        spawnMagicCircle(x, y + 22, { color, accent: "#ffffff", radius: 54 * scale, dur: 0.6 });
        spawnRing(x, y, { r0: 8, r1: 88 * scale, color: "#c9f0ff", lineWidth: 4, dur: 0.4 });
        for (let i = 0; i < (big ? 20 : 11); i++) {
          const a = rand(0, Math.PI * 2);
          const sp = rand(85, 270 * scale);
          particles.push({
            x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(20, 75),
            drag: 0.92, gravity: 155,
            size: rand(5.5, 12) * scale,
            color: i % 2 === 0 ? "#e6f8ff" : color,
            shape: "shard", rot: a, vrot: rand(-5, 5),
            dur: rand(0.34, 0.62), age: 0,
          });
        }
      } else if (elem === "plant") {
        spawnRing(x, y, { r0: 10, r1: 80 * scale, color, lineWidth: 4, dur: 0.42 });
        for (let i = 0; i < (big ? 20 : 12); i++) {
          const a = rand(0, Math.PI * 2);
          const sp = rand(65, 230 * scale);
          particles.push({
            x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(40, 115),
            drag: 0.92, gravity: 40,
            size: rand(5, 10.5) * scale,
            color: i % 3 === 0 ? "#fff5b8" : color,
            shape: "petal", rot: rand(0, Math.PI * 2), vrot: rand(-8, 8),
            dur: rand(0.42, 0.74), age: 0,
          });
        }
      } else if (elem === "thunder") {
        spawnLightning(x + rand(-42, 42), y - 130, x, y, color, "#ffffff", 0.34);
        if (big) spawnLightning(x + rand(-60, 60), y - 140, x + rand(-18, 18), y + 10, "#93d8ff", "#ffffff", 0.38);
        spawnRing(x, y, { r0: 10, r1: 90 * scale, color, lineWidth: 4.5, dur: 0.38 });
        for (let i = 0; i < (big ? 20 : 12); i++) {
          const a = rand(0, Math.PI * 2);
          const sp = rand(110, 320 * scale);
          particles.push({
            x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(10, 60),
            drag: 0.89, gravity: 180,
            size: rand(3, 7) * scale,
            color: i % 2 === 0 ? "#fffbe0" : color,
            shape: "spark", dur: rand(0.24, 0.5), age: 0,
          });
        }
      } else if (elem === "earth" || elem === "steel" || elem === "star" || opts.atkType === "heavy") {
        spawnFissure(x, y + 30, color, 0.74);
        spawnRing(x, y + 24, { r0: 14, r1: 104 * scale, color, lineWidth: 5.5, dur: 0.46, squash: 0.36 });
        for (let i = 0; i < (big ? 18 : 12); i++) {
          const a = rand(-Math.PI, 0);
          const sp = rand(85, 250 * scale);
          particles.push({
            x: x + rand(-20, 20), y: y + 18,
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 55,
            drag: 0.93, gravity: 400,
            size: rand(4, 8.8) * scale,
            color: i % 2 === 0 ? color : "#ffe5a8",
            shape: "shard", rot: rand(0, Math.PI * 2), vrot: rand(-7, 7),
            dur: rand(0.4, 0.68), age: 0,
          });
        }
      } else {
        spawnMagicCircle(x, y + 22, { color, accent: "#d580ff", radius: 62 * scale, dur: 0.68 });
        spawnRing(x, y, { r0: 14, r1: 92 * scale, color: "#111728", lineWidth: 9, dur: 0.46, ink: true });
        spawnRing(x, y, { r0: 10, r1: 84 * scale, color, lineWidth: 4, dur: 0.44 });
        if (big) spawnLightning(x + rand(-50, 50), y - 130, x, y, color, "#f2d6ff", 0.36);
        for (let i = 0; i < (big ? 22 : 12); i++) {
          const a = rand(0, Math.PI * 2);
          const sp = rand(65, 230 * scale);
          particles.push({
            x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
            drag: 0.9, gravity: -40,
            size: rand(4, 9.5) * scale,
            color: i % 3 === 0 ? "#101424" : (i % 2 === 0 ? color : "#d580ff"),
            shape: i % 3 === 0 ? "ink" : "ember",
            dur: rand(0.38, 0.68), age: 0,
          });
        }
      }
    }

    function spawnHealBlessing(x, y, shield = false) {
      if (destroyed || reducedMotion()) return;
      const color = shield ? "#6cd8ff" : "#78eb9f";
      spawnMagicCircle(x, y + 26, { color, accent: "#fff6c2", radius: 50, dur: 0.76, pillar: true });
      spawnRing(x, y + 20, { r0: 10, r1: 68, color, lineWidth: 3.5, dur: 0.5, squash: 0.38 });
      for (let i = 0; i < 14; i++) {
        particles.push({
          x: x + rand(-26, 26), y: y + rand(-8, 28),
          vx: rand(-18, 18), vy: rand(-135, -52),
          drag: 0.96, gravity: -20,
          size: rand(3.5, 7.2),
          color: i % 3 === 0 ? "#fff5bf" : color,
          shape: i % 2 === 0 ? "petal" : "star4",
          rot: rand(0, Math.PI * 2), vrot: rand(-3, 3),
          dur: rand(0.5, 0.84), age: 0,
        });
      }
    }

    function spawnBossTidal(srcX, srcY, dstPoints, color = "#3fd2c7", accent = "#d580ff") {
      if (destroyed || reducedMotion()) return;
      spawnMagicCircle(srcX, srcY + 32, { color, accent, radius: 108, dur: 0.92, pillar: true });
      spawnFlash(color, 0.24, 0.32, true);
      for (const p of dstPoints) {
        spawnLightning(srcX, srcY - 12, p.x, p.y, color, accent, 0.4);
      }
    }

    function step(dt) {
      if (!lockCamera && stageEl && stageEl !== sceneEl && !reducedMotion()) {
        const k = 1 - Math.exp(-9.5 * dt);
        cam.scale = lerp(cam.scale, cam.targetScale, k);
        cam.tx = lerp(cam.tx, cam.targetTx, k);
        cam.ty = lerp(cam.ty, cam.targetTy, k);
        cam.driftPhase += dt * 0.65;
        let sx = Math.sin(cam.driftPhase) * 2.0;
        let sy = Math.cos(cam.driftPhase * 0.72) * 1.3;
        let rot = 0;
        if (cam.shakePower > 0.05 && cam.shakeAge < cam.shakeDur) {
          cam.shakeAge += dt;
          const decay = Math.pow(Math.max(0, 1 - cam.shakeAge / Math.max(0.001, cam.shakeDur)), 1.6);
          const mag = cam.shakePower * decay;
          sx += Math.sin(cam.shakeAge * 72) * mag + cam.shakeDirX * mag * 0.45;
          sy += Math.cos(cam.shakeAge * 58) * mag * 0.75 + cam.shakeDirY * mag * 0.35;
          rot = Math.sin(cam.shakeAge * 64) * mag * 0.055;
          if (cam.shakeAge >= cam.shakeDur) cam.shakePower = 0;
        } else {
          cam.shakePower = 0;
        }
        stageEl.style.transform = `translate3d(${(cam.tx + sx).toFixed(2)}px, ${(cam.ty + sy).toFixed(2)}px, 0) scale(${cam.scale.toFixed(4)}) rotate(${rot.toFixed(3)}deg)`;
      }

      for (const a of ambient) {
        a.phase += dt * 1.9;
        a.x += (a.vx + Math.sin(a.phase) * 7) * dt;
        a.y += a.vy * dt;
        if (a.y < -40) { a.y = height + 30; a.x = Math.random() * width; }
        if (a.x < -40) a.x = width + 30;
        if (a.x > width + 40) a.x = -30;
      }

      for (let i = magicCircles.length - 1; i >= 0; i--) {
        magicCircles[i].age += dt;
        if (magicCircles[i].age >= magicCircles[i].dur) magicCircles.splice(i, 1);
      }
      for (let i = fissures.length - 1; i >= 0; i--) {
        fissures[i].age += dt;
        if (fissures[i].age >= fissures[i].dur) fissures.splice(i, 1);
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        rings[i].age += dt;
        if (rings[i].age >= rings[i].dur) rings.splice(i, 1);
      }
      for (let i = slashes.length - 1; i >= 0; i--) {
        slashes[i].age += dt;
        if (slashes[i].age >= slashes[i].dur) slashes.splice(i, 1);
      }
      for (let i = bolts.length - 1; i >= 0; i--) {
        bolts[i].age += dt;
        if (bolts[i].age >= bolts[i].dur) bolts.splice(i, 1);
      }
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        p.age += dt;
        const t = clamp(p.age / p.dur, 0, 1);
        const mt = 1 - t;
        const x = mt * mt * p.x0 + 2 * mt * t * p.cx + t * t * p.x1;
        const y = mt * mt * p.y0 + 2 * mt * t * p.cy + t * t * p.y1;
        p.trail.push({ x, y });
        if (p.trail.length > 14) p.trail.shift();
        if (Math.random() < 0.7 && dt > 0) {
          particles.push({
            x: x + rand(-4, 4), y: y + rand(-4, 4),
            vx: rand(-30, 30), vy: rand(-30, 20),
            drag: 0.92, gravity: 20,
            size: rand(2, 4.4), color: Math.random() < 0.4 ? p.accent : p.color,
            shape: p.style === "leaf" ? "petal" : "ember",
            rot: rand(0, Math.PI * 2), vrot: rand(-6, 6),
            dur: rand(0.18, 0.34), age: 0,
          });
        }
        if (p.age >= p.dur + 0.08) projectiles.splice(i, 1);
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.dur) { particles.splice(i, 1); continue; }
        const d = Math.pow(p.drag, dt * 60);
        p.vx *= d;
        p.vy = p.vy * d + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.vrot) p.rot = (p.rot || 0) + p.vrot * dt;
      }
      for (let i = screenSpeedlines.length - 1; i >= 0; i--) {
        screenSpeedlines[i].age += dt;
        if (screenSpeedlines[i].age >= screenSpeedlines[i].dur) screenSpeedlines.splice(i, 1);
      }
      for (let i = screenFlashes.length - 1; i >= 0; i--) {
        screenFlashes[i].age += dt;
        if (screenFlashes[i].age >= screenFlashes[i].dur) screenFlashes.splice(i, 1);
      }
    }

    function drawWorld() {
      const c = worldCtx;
      c.clearRect(0, 0, width, height);

      for (const a of ambient) {
        const pulse = 0.55 + 0.45 * Math.sin(a.phase);
        c.save();
        if (a.isInk) {
          const g = c.createRadialGradient(a.x, a.y, 0, a.x, a.y, a.size);
          g.addColorStop(0, hexToRgba(a.hue, a.alpha * pulse));
          g.addColorStop(1, "rgba(0,0,0,0)");
          c.fillStyle = g;
          c.beginPath();
          c.arc(a.x, a.y, a.size, 0, Math.PI * 2);
          c.fill();
        } else {
          c.fillStyle = hexToRgba(a.hue, a.alpha * pulse);
          c.beginPath();
          c.arc(a.x, a.y, a.size, 0, Math.PI * 2);
          c.fill();
        }
        c.restore();
      }

      for (const f of fissures) {
        const t = clamp(f.age / f.dur, 0, 1);
        const alpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
        c.save();
        c.globalAlpha = alpha;
        c.lineCap = "round";
        for (const cr of f.cracks) {
          c.strokeStyle = "#0a0e19";
          c.lineWidth = 6;
          c.beginPath();
          c.moveTo(f.x, f.y);
          c.lineTo(cr.x1, cr.y1);
          c.lineTo(cr.x2, cr.y2);
          c.stroke();

          c.strokeStyle = f.color;
          c.lineWidth = 2.4;
          c.shadowColor = f.color;
          c.shadowBlur = 10;
          c.stroke();
        }
        c.restore();
      }

      for (const m of magicCircles) {
        const t = clamp(m.age / m.dur, 0, 1);
        const fade = t < 0.2 ? t / 0.2 : Math.pow(1 - (t - 0.2) / 0.8, 1.3);
        const r = m.radius * (0.45 + 0.65 * (1 - Math.pow(1 - Math.min(1, t * 2.5), 3)));
        c.save();
        c.translate(m.x, m.y);
        c.globalAlpha = fade;
        if (m.pillar) {
          const pg = c.createLinearGradient(0, -r * 2.2, 0, 0);
          pg.addColorStop(0, "rgba(255,255,255,0)");
          pg.addColorStop(0.5, hexToRgba(m.color, 0.24));
          pg.addColorStop(1, hexToRgba(m.accent, 0.45));
          c.fillStyle = pg;
          c.fillRect(-r * 0.65, -r * 2.2, r * 1.3, r * 2.2);
        }
        c.scale(1, m.squash);
        c.rotate(m.age * m.spin);
        c.strokeStyle = m.color;
        c.shadowColor = m.color;
        c.shadowBlur = 14;
        c.lineWidth = 2.5;
        c.beginPath();
        c.arc(0, 0, r, 0, Math.PI * 2);
        c.stroke();

        c.setLineDash([8, 6]);
        c.lineWidth = 1.5;
        c.strokeStyle = m.accent;
        c.beginPath();
        c.arc(0, 0, r * 0.78, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);

        c.rotate(-m.age * m.spin * 1.7);
        c.lineWidth = 1.3;
        for (let k = 0; k < 2; k++) {
          c.rotate(Math.PI / 4);
          c.strokeRect(-r * 0.52, -r * 0.52, r * 1.04, r * 1.04);
        }
        c.restore();
      }

      for (const r of rings) {
        const t = clamp(r.age / r.dur, 0, 1);
        const easeOut = 1 - Math.pow(1 - t, 3);
        const rad = lerp(r.r0, r.r1, easeOut);
        c.save();
        c.translate(r.x, r.y);
        c.scale(1, r.squash);
        c.globalAlpha = (1 - t) * (r.ink ? 0.75 : 0.92);
        c.strokeStyle = r.color;
        c.lineWidth = Math.max(1, r.width * (1 - t * 0.75));
        if (!r.ink) {
          c.shadowColor = r.color;
          c.shadowBlur = 12;
        }
        c.beginPath();
        c.arc(0, 0, rad, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }

      for (const s of slashes) {
        if (s.age < 0) continue;
        const t = clamp(s.age / s.dur, 0, 1);
        const head = Math.min(1, t * 2.3);
        const tail = Math.max(0, (t - 0.25) / 0.75);
        const a0 = s.angle + (-s.sweep * 0.5 + s.sweep * tail) * s.dir;
        const a1 = s.angle + (-s.sweep * 0.5 + s.sweep * head) * s.dir;
        const alpha = t < 0.2 ? t / 0.2 : Math.pow(1 - (t - 0.2) / 0.8, 1.3);
        c.save();
        c.translate(s.x, s.y);
        c.globalAlpha = alpha;
        c.lineCap = "round";

        c.strokeStyle = "#0e1320";
        c.lineWidth = s.thickness * 1.55 * (1 - t * 0.35);
        c.beginPath();
        c.arc(0, 0, s.radius, Math.min(a0, a1), Math.max(a0, a1));
        c.stroke();

        c.strokeStyle = s.color;
        c.shadowColor = s.color;
        c.shadowBlur = 16;
        c.lineWidth = s.thickness * (1 - t * 0.45);
        c.beginPath();
        c.arc(0, 0, s.radius, Math.min(a0, a1), Math.max(a0, a1));
        c.stroke();

        c.strokeStyle = s.accent;
        c.shadowBlur = 6;
        c.lineWidth = s.thickness * 0.38 * (1 - t * 0.5);
        c.beginPath();
        c.arc(0, 0, s.radius * 1.03, Math.min(a0, a1), Math.max(a0, a1));
        c.stroke();
        c.restore();
      }

      for (const p of projectiles) {
        if (p.trail.length < 2) continue;
        const fade = p.age > p.dur ? Math.max(0, 1 - (p.age - p.dur) / 0.08) : 1;
        c.save();
        c.globalAlpha = fade;
        c.lineCap = "round";
        for (let i = 1; i < p.trail.length; i++) {
          const frac = i / p.trail.length;
          c.strokeStyle = hexToRgba(p.color, frac * 0.85);
          c.lineWidth = Math.max(1.5, frac * (p.style === "orb" ? 11 : 7));
          c.beginPath();
          c.moveTo(p.trail[i - 1].x, p.trail[i - 1].y);
          c.lineTo(p.trail[i].x, p.trail[i].y);
          c.stroke();
        }
        const head = p.trail[p.trail.length - 1];
        const prev = p.trail[p.trail.length - 2];
        const ang = Math.atan2(head.y - prev.y, head.x - prev.x);
        c.translate(head.x, head.y);
        c.rotate(ang);
        c.shadowColor = p.color;
        c.shadowBlur = 14;
        if (p.style === "arrow" || p.style === "leaf") {
          c.fillStyle = "#ffffff";
          c.beginPath();
          c.moveTo(15, 0);
          c.lineTo(-9, -5.5);
          c.lineTo(-4, 0);
          c.lineTo(-9, 5.5);
          c.closePath();
          c.fill();
          c.strokeStyle = p.color;
          c.lineWidth = 2;
          c.stroke();
        } else {
          const g = c.createRadialGradient(0, 0, 1, 0, 0, 13);
          g.addColorStop(0, "#ffffff");
          g.addColorStop(0.45, p.color);
          g.addColorStop(1, "rgba(0,0,0,0)");
          c.fillStyle = g;
          c.beginPath();
          c.arc(0, 0, 13, 0, Math.PI * 2);
          c.fill();
        }
        c.restore();
      }

      for (const b of bolts) {
        const t = clamp(b.age / b.dur, 0, 1);
        const alpha = Math.pow(1 - t, 1.4);
        c.save();
        c.globalAlpha = alpha;
        c.lineJoin = "round";
        c.lineCap = "round";

        c.strokeStyle = "#0c1220";
        c.lineWidth = b.width * 2.4;
        c.beginPath();
        b.pts.forEach((pt, idx) => idx === 0 ? c.moveTo(pt.x, pt.y) : c.lineTo(pt.x, pt.y));
        c.stroke();

        c.strokeStyle = b.color;
        c.shadowColor = b.color;
        c.shadowBlur = 16;
        c.lineWidth = b.width;
        c.stroke();

        c.strokeStyle = b.accent;
        c.lineWidth = Math.max(1.2, b.width * 0.4);
        c.stroke();
        c.restore();
      }

      for (const p of particles) {
        const t = clamp(p.age / p.dur, 0, 1);
        const alpha = t < 0.14 ? t / 0.14 : Math.pow(1 - (t - 0.14) / 0.86, 1.25);
        c.save();
        c.globalAlpha = alpha;
        c.translate(p.x, p.y);
        if (p.shape === "spark") {
          const ang = Math.atan2(p.vy, p.vx);
          const speed = Math.hypot(p.vx, p.vy);
          c.rotate(ang);
          c.fillStyle = p.color;
          c.shadowColor = p.color;
          c.shadowBlur = 8;
          const len = Math.max(p.size * 2.2, Math.min(26, speed * 0.065));
          c.beginPath();
          c.ellipse(0, 0, len * 0.5, Math.max(1.2, p.size * 0.38 * (1 - t * 0.5)), 0, 0, Math.PI * 2);
          c.fill();
        } else if (p.shape === "star4") {
          const sz = p.size * (0.45 + 0.75 * Math.sin(Math.min(1, t * 2) * Math.PI * 0.5)) * (1 - t * 0.45);
          c.rotate(p.rot || 0);
          c.fillStyle = p.color;
          c.shadowColor = p.glow || p.color;
          c.shadowBlur = 16;
          c.beginPath();
          for (let k = 0; k < 8; k++) {
            const r = k % 2 === 0 ? sz : sz * 0.18;
            const a = (k * Math.PI) / 4;
            k === 0 ? c.moveTo(Math.cos(a) * r, Math.sin(a) * r) : c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          c.closePath();
          c.fill();
        } else if (p.shape === "shard") {
          c.rotate(p.rot || 0);
          c.fillStyle = p.color;
          c.shadowColor = p.color;
          c.shadowBlur = 10;
          const s = p.size * (1 - t * 0.4);
          c.beginPath();
          c.moveTo(s, 0);
          c.lineTo(0, -s * 0.42);
          c.lineTo(-s * 0.85, 0);
          c.lineTo(0, s * 0.42);
          c.closePath();
          c.fill();
        } else if (p.shape === "petal") {
          c.rotate(p.rot || 0);
          c.fillStyle = p.color;
          c.shadowColor = p.color;
          c.shadowBlur = 8;
          const s = p.size * (1 - t * 0.3);
          c.beginPath();
          c.moveTo(s, 0);
          c.quadraticCurveTo(0, -s * 0.65, -s, 0);
          c.quadraticCurveTo(0, s * 0.65, s, 0);
          c.fill();
        } else if (p.shape === "ink") {
          c.fillStyle = p.color;
          c.beginPath();
          c.arc(0, 0, p.size * (1 - t * 0.35), 0, Math.PI * 2);
          c.fill();
        } else {
          c.fillStyle = p.color;
          c.shadowColor = p.color;
          c.shadowBlur = 10;
          c.beginPath();
          c.arc(0, 0, p.size * (1 - t * 0.55), 0, Math.PI * 2);
          c.fill();
        }
        c.restore();
      }
    }

    function drawScreen() {
      const c = screenCtx;
      c.clearRect(0, 0, width, height);

      for (const sl of screenSpeedlines) {
        const t = clamp(sl.age / sl.dur, 0, 1);
        const env = Math.min(1, t * 5.5, (1 - t) * 4.5);
        const cx = width * (sl.isEnemy ? 0.66 : 0.34);
        const cy = height * 0.48;
        const diag = Math.hypot(width, height);
        c.save();
        c.globalAlpha = env * 0.85;
        for (const l of sl.lines) {
          const shift = (sl.age * l.speed) % 1;
          const r0 = diag * (l.dist + shift * 0.25);
          const r1 = r0 + diag * l.len;
          const x0 = cx + Math.cos(l.angle) * r0;
          const y0 = cy + Math.sin(l.angle) * r0;
          const x1 = cx + Math.cos(l.angle) * r1;
          const y1 = cy + Math.sin(l.angle) * r1;
          const g = c.createLinearGradient(x0, y0, x1, y1);
          g.addColorStop(0, "rgba(0,0,0,0)");
          g.addColorStop(0.35, l.ink ? "rgba(8,12,22,0.75)" : hexToRgba(sl.color, 0.55));
          g.addColorStop(0.85, l.ink ? "rgba(8,12,22,0.2)" : hexToRgba(sl.accent, 0.82));
          g.addColorStop(1, "rgba(255,255,255,0)");
          c.strokeStyle = g;
          c.lineWidth = l.width;
          c.beginPath();
          c.moveTo(x0, y0);
          c.lineTo(x1, y1);
          c.stroke();
        }
        c.restore();
      }

      for (const fl of screenFlashes) {
        const t = clamp(fl.age / fl.dur, 0, 1);
        const alpha = fl.alpha * Math.pow(1 - t, 1.8);
        c.save();
        if (fl.radial) {
          const g = c.createRadialGradient(width * 0.5, height * 0.5, width * 0.14, width * 0.5, height * 0.5, width * 0.72);
          g.addColorStop(0, hexToRgba(fl.color, alpha * 0.35));
          g.addColorStop(1, hexToRgba(fl.color, alpha));
          c.fillStyle = g;
        } else {
          c.fillStyle = hexToRgba(fl.color, alpha);
        }
        c.fillRect(0, 0, width, height);
        c.restore();
      }
    }

    function loop(now) {
      if (destroyed || !sceneEl.isConnected || !battleCurrent(battle) || battle.skip || battle.playbackComplete) {
        destroy();
        return;
      }
      rafId = root.requestAnimationFrame(loop);
      const wallDt = Math.min(0.05, Math.max(0, (now - wallLast) / 1000));
      wallLast = now;
      const clock = battlePlaybackTime(battle);
      let dt = Math.min(0.12, Math.max(0, (clock - lastClock) / 1000));
      lastClock = clock;
      if (battle.menuPaused || battle.waitingForStep) return;

      if (cam.hitStop > 0) {
        cam.hitStop = Math.max(0, cam.hitStop - wallDt);
        dt *= 0.12;
      }

      if (dt > 0) step(dt);
      drawWorld();
      drawScreen();
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId) root.cancelAnimationFrame(rafId);
      rafId = 0;
      resizeObs?.disconnect();
      resizeObs = null;
      clearEffects();
      if (stageEl && stageEl !== sceneEl) stageEl.style.transform = "";
    }

    resize();
    if (typeof ResizeObserver !== "undefined") {
      resizeObs = new ResizeObserver(resize);
      resizeObs.observe(sceneEl);
    }
    rafId = root.requestAnimationFrame(loop);

    const api = Object.freeze({
      resize,
      clearEffects,
      focusPoint,
      resetCamera,
      shake,
      hitStop,
      spawnFlash,
      spawnUltimateBackdrop,
      spawnInkSlash,
      spawnMagicCircle,
      spawnRing,
      spawnProjectile,
      spawnLightning,
      spawnFissure,
      spawnHitSparks,
      spawnElementalBurst,
      spawnHealBlessing,
      spawnBossTidal,
      destroy,
    });
    return api;
  }

  root.BattleVFX = Object.freeze({ attach });
})(window);
