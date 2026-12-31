(() => {
  if (!window.matchMedia) return;
  const orientation = matchMedia('(orientation: landscape)');
  const touch = matchMedia('(any-pointer: coarse)');
  const standalone = matchMedia('(display-mode: standalone)');
  const root = document.documentElement;
  let landscape = false, pending = false, requested = false, owned = false;
  const fullscreen = () => document.fullscreenElement || document.webkitFullscreenElement;
  const canFullscreen = () => !!(root.requestFullscreen || root.webkitRequestFullscreen) &&
    (document.fullscreenEnabled ?? document.webkitFullscreenEnabled ?? true);

  function renderControls() {
    const controls = document.getElementById('landscape-controls');
    const visible = landscape && !fullscreen() && canFullscreen() && !standalone.matches && !navigator.standalone;
    root.classList.toggle('mobile-landscape', landscape);
    root.classList.toggle('landscape-fullscreen-prompt', !!controls && visible);
    if (controls) controls.hidden = !visible;
  }

  function leaveFullscreen() {
    if (owned && fullscreen() === root) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      try { Promise.resolve(exit?.call(document)).catch(() => {}); } catch { /* Older WebKit may throw synchronously. */ }
    }
  }

  async function enterFullscreen() {
    const request = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!landscape || !requested || pending || fullscreen() || !canFullscreen() || standalone.matches || navigator.standalone) return;
    pending = true;
    try {
      // Android can hide its navigation bar as well as the browser toolbar.
      await (root.requestFullscreen ? request.call(root, { navigationUI: 'hide' }) : request.call(root));
      if (fullscreen() === root) {
        owned = true;
        requested = false;
        if (!landscape) leaveFullscreen();
      }
    } catch { /* A browser may require the next tap to authorize fullscreen. */ }
    finally { pending = false; renderControls(); }
  }

  function sync() {
    const horizontal = screen.orientation?.type?.startsWith('landscape') ??
      (typeof window.orientation === 'number' ? Math.abs(window.orientation) === 90 : orientation.matches);
    const active = (touch.matches || navigator.maxTouchPoints > 0) && horizontal;
    if (active === landscape) { renderControls(); return; }
    landscape = active;
    requested = active;
    // Keep width=device-width and scale=1 in both orientations. A 1280px desktop
    // viewport shrinks text and touch targets even when fullscreen is denied.
    renderControls();
    if (active) enterFullscreen();
    else leaveFullscreen();
  }

  const changed = () => {
    if (fullscreen() === root && (pending || requested)) {
      owned = true;
      requested = false;
      if (!landscape) leaveFullscreen();
    } else if (!fullscreen()) {
      // Respect Back/Escape: only the explicit button or another rotation retries.
      if (owned) requested = false;
      owned = false;
    }
    renderControls();
  };

  function gesture(event) {
    const target = event.target instanceof Element ? event.target : null;
    // On the cultivation page, hiding the fullscreen toolbar moves every
    // action under the finger. Wait for the trusted click to fix its target.
    if (document.body?.dataset?.page === 'page-cultivation' && event.type !== 'click') return;
    if (target?.closest('#landscape-fullscreen')) requested = true;
    else if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
    // Run inside the trusted gesture, before a game handler can consume activation
    // or prevent the synthetic click (drag controls commonly do the latter).
    enterFullscreen();
  }
  document.addEventListener('fullscreenchange', changed);
  document.addEventListener('webkitfullscreenchange', changed);
  document.addEventListener('pointerup', gesture, { capture: true, passive: true });
  document.addEventListener('touchend', gesture, { capture: true, passive: true });
  document.addEventListener('click', gesture, true);
  document.addEventListener('DOMContentLoaded', renderControls, { once: true });
  window.addEventListener('orientationchange', sync);
  window.addEventListener('resize', sync);
  screen.orientation?.addEventListener?.('change', sync);
  orientation.addEventListener?.('change', sync);
  touch.addEventListener?.('change', sync);
  standalone.addEventListener?.('change', sync);
  window.addEventListener('pageshow', sync);
  sync();
})();
