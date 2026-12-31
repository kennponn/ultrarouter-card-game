/* Procedural Web Audio SFX synthesizer for Starfrost Battle System. Zero external assets; offline file:// safe. */
(function (root) {
  "use strict";
  let ctx = null;
  let enabled = true;
  let unlocked = false;

  function ensureContext() {
    if (!enabled) return null;
    try {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) ctx = new AC();
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      return ctx;
    } catch (_) {
      return null;
    }
  }

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    ensureContext();
  }
  root.addEventListener("pointerdown", unlock, { passive: true });
  root.addEventListener("keydown", unlock, { passive: true });

  function noiseBuffer(ac, seconds) {
    const len = Math.max(1, Math.floor(ac.sampleRate * seconds));
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function tone(ac, type, startFreq, endFreq, dur, gainVal, delay = 0) {
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainVal, t0 + Math.min(0.015, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function filteredNoise(ac, dur, filterType, startFreq, endFreq, gainVal, delay = 0, q = 1.6) {
    const t0 = ac.currentTime + delay;
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer(ac, dur);
    const filter = ac.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, startFreq), t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainVal, t0 + Math.min(0.02, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  function play(kind) {
    if (!enabled || !unlocked) return;
    const ac = ensureContext();
    if (!ac || ac.state !== "running") return;
    try {
      switch (kind) {
        case "slash":
          filteredNoise(ac, 0.16, "bandpass", 2400, 460, 0.14, 0, 2.2);
          tone(ac, "sawtooth", 520, 140, 0.13, 0.05);
          break;
        case "arrow":
          tone(ac, "triangle", 980, 320, 0.12, 0.06);
          filteredNoise(ac, 0.12, "highpass", 1800, 4200, 0.08, 0, 1.5);
          break;
        case "magic":
          tone(ac, "sine", 540, 1080, 0.22, 0.07);
          tone(ac, "triangle", 810, 1320, 0.24, 0.05, 0.04);
          break;
        case "heavy":
          tone(ac, "sine", 145, 38, 0.26, 0.18);
          filteredNoise(ac, 0.22, "lowpass", 520, 90, 0.16, 0.01);
          break;
        case "bell":
          tone(ac, "sine", 210, 185, 0.44, 0.14);
          tone(ac, "triangle", 420, 412, 0.38, 0.06, 0.01);
          tone(ac, "sine", 635, 622, 0.28, 0.04, 0.02);
          break;
        case "hit":
          tone(ac, "triangle", 220, 68, 0.11, 0.12);
          filteredNoise(ac, 0.09, "bandpass", 1400, 380, 0.11);
          break;
        case "crit":
          tone(ac, "sine", 160, 48, 0.22, 0.18);
          tone(ac, "triangle", 1180, 620, 0.18, 0.09, 0.01);
          filteredNoise(ac, 0.16, "bandpass", 2800, 720, 0.14, 0, 2.5);
          break;
        case "heal":
          [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
            tone(ac, "sine", f, f * 1.01, 0.28, 0.055, i * 0.045));
          break;
        case "shield":
          tone(ac, "sine", 740, 1180, 0.2, 0.06);
          tone(ac, "triangle", 1110, 1480, 0.22, 0.04, 0.04);
          break;
        case "ult":
          tone(ac, "sine", 130, 44, 0.42, 0.18);
          filteredNoise(ac, 0.34, "bandpass", 420, 1800, 0.11, 0.02, 2.0);
          tone(ac, "triangle", 440, 880, 0.32, 0.06, 0.06);
          break;
        case "boss":
          tone(ac, "sawtooth", 96, 36, 0.55, 0.14);
          tone(ac, "sine", 78, 32, 0.62, 0.2);
          filteredNoise(ac, 0.45, "lowpass", 640, 110, 0.14, 0.03);
          break;
        case "wave":
          tone(ac, "sine", 260, 130, 0.48, 0.12);
          tone(ac, "triangle", 520, 518, 0.55, 0.05, 0.03);
          break;
        case "victory":
          [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
            tone(ac, "triangle", f, f, 0.45, 0.07, i * 0.08));
          break;
        case "defeat":
          [349.23, 311.13, 261.63].forEach((f, i) =>
            tone(ac, "sine", f, f * 0.94, 0.42, 0.07, i * 0.12));
          break;
      }
    } catch (_) {}
  }

  // Contact accents from the Eclipse demo, routed through the game's audio switch.
  function bellStrike(type, crit, big) {
    if (!enabled || !unlocked) return;
    const ac = ensureContext();
    if (!ac || ac.state !== "running") return;
    const deep = ["maul", "forge", "midnight", "verdict", "capsize", "totality", "anchor", "fist"].includes(type);
    const gain = big ? .19 : .12;
    tone(ac, "sine", deep ? 158 : 235, deep ? 37 : 62, deep ? .31 : .145, gain);
    filteredNoise(ac, .078, "bandpass", 4800, 540, gain, 0, .7);
    if (deep) {
      filteredNoise(ac, .32, "lowpass", 1120, 75, .25, .01, .85);
      tone(ac, "triangle", 97, 45, .29, .09, .045);
    }
    if (["claw", "hunt", "split", "shears", "redact", "nib", "scale"].includes(type)) {
      filteredNoise(ac, .19, "highpass", 3800, 890, .08, .015, .6);
      tone(ac, "triangle", 1580, 920, .16, .048, .01);
    } else if (["ice", "capsize", "needle", "toll", "verdict", "midnight", "chord", "breaker", "grove"].includes(type)) {
      const base = type === "ice" || type === "capsize" ? 1450 : type === "needle" ? 922 : 322;
      [1, 1.52, 2.68].forEach((ratio, i) => tone(ac, "sine", base * ratio, base * ratio * .96, big ? .48 : .25, .06 / (1 + i), i * .023));
    } else if (["forge", "bite", "scorch"].includes(type)) {
      filteredNoise(ac, .35, "lowpass", 1950, 144, .17, .014, .64);
    }
    if (crit) tone(ac, "triangle", 1810, 730, .18, .065, .014);
  }

  function setEnabled(flag) {
    enabled = Boolean(flag);
    if (enabled) unlock();
    return enabled;
  }
  function isEnabled() { return enabled; }
  function toggle() { return setEnabled(!enabled); }

  root.BattleSFX = Object.freeze({ play, bellStrike, setEnabled, isEnabled, toggle, unlock });
})(window);
