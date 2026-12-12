const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'frontend/js/core/viewport.js'), 'utf8');
const settle = async () => { await new Promise(resolve => setImmediate(resolve)); };

function fixture(t, { supported = true, enabled = true, standalone = false, touch = true, webkit = false } = {}) {
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const w = dom.window, doc = w.document, html = doc.documentElement;
  const original = doc.querySelector('meta[name="viewport"]').content;
  const state = { allow: false, calls: 0, exits: 0, element: null };
  w.matchMedia = query => ({ matches: query === '(any-pointer: coarse)' ? touch : query === '(display-mode: standalone)' ? standalone : false });
  Object.defineProperty(w.screen, 'orientation', { value: { type: 'portrait-primary' } });
  const event = webkit ? 'webkitfullscreenchange' : 'fullscreenchange';
  Object.defineProperty(doc, webkit ? 'webkitFullscreenElement' : 'fullscreenElement', { get: () => state.element });
  Object.defineProperty(doc, webkit ? 'webkitFullscreenEnabled' : 'fullscreenEnabled', { value: enabled });
  state.enter = () => { state.element = html; doc.dispatchEvent(new w.Event(event)); };
  if (supported) {
    html[webkit ? 'webkitRequestFullscreen' : 'requestFullscreen'] = () => {
      state.calls++;
      if (!state.allow) return Promise.reject(new Error('User activation required'));
      if (webkit) { setImmediate(state.enter); return; }
      state.enter();
      return Promise.resolve();
    };
  }
  doc[webkit ? 'webkitExitFullscreen' : 'exitFullscreen'] = () => {
    state.exits++;
    state.element = null;
    doc.dispatchEvent(new w.Event(event));
    return Promise.resolve();
  };
  w.eval(source);
  const rotate = horizontal => {
    w.screen.orientation.type = horizontal ? 'landscape-primary' : 'portrait-primary';
    w.dispatchEvent(new w.Event('orientationchange'));
  };
  const gesture = (type, target = doc.body) => target.dispatchEvent(new w.Event(type, { bubbles: true, cancelable: true }));
  const nativeScale = () => assert.equal(doc.querySelector('meta[name="viewport"]').content, original);
  return { w, doc, html, state, rotate, gesture, nativeScale, controls: doc.getElementById('landscape-controls') };
}

test('a rejected automatic request retries on touchend even when game controls suppress clicks', async t => {
  const { w, doc, html, state, rotate, gesture, nativeScale, controls } = fixture(t);
  rotate(true);
  await settle();
  assert.equal(state.calls, 1);
  assert.equal(controls.hidden, false);
  nativeScale();
  state.allow = true;
  doc.body.addEventListener('touchend', event => event.stopImmediatePropagation());
  gesture('touchend');
  await settle();
  assert.equal(state.element, html);
  assert.equal(controls.hidden, true);
  const calls = state.calls;
  w.dispatchEvent(new w.Event('resize'));
  assert.equal(state.calls, calls);
  rotate(false);
  await settle();
  assert.equal(state.element, null);
  assert.equal(state.exits, 1);
  assert.equal(controls.hidden, true);
  nativeScale();
});

test('manual fullscreen exit stays exited until the explicit entry is used', async t => {
  const { doc, html, state, rotate, gesture, controls } = fixture(t);
  state.allow = true;
  rotate(true);
  await settle();
  await doc.exitFullscreen();
  gesture('pointerup');
  await settle();
  assert.equal(state.element, null);
  assert.equal(controls.hidden, false);
  gesture('click', doc.getElementById('landscape-fullscreen'));
  await settle();
  assert.equal(state.element, html);
});

test('unavailable or policy-blocked fullscreen and standalone mode retain native phone sizing', async t => {
  for (const options of [{ supported: false }, { enabled: false }, { standalone: true }, { touch: false }]) {
    const { html, state, rotate, gesture, nativeScale, controls } = fixture(t, options);
    rotate(true);
    gesture('touchend');
    await settle();
    assert.equal(state.calls, 0, JSON.stringify(options));
    assert.equal(controls.hidden, true, JSON.stringify(options));
    assert.equal(html.classList.contains('mobile-landscape'), options.touch !== false);
    nativeScale();
  }
});

test('legacy WebKit fullscreen events arriving after the request still exit on portrait', async t => {
  const { html, state, rotate, gesture, controls } = fixture(t, { webkit: true });
  rotate(true);
  await settle();
  state.allow = true;
  gesture('touchend');
  await settle();
  assert.equal(state.element, html);
  assert.equal(controls.hidden, true);
  rotate(false);
  await settle();
  assert.equal(state.element, null);
  assert.equal(state.exits, 1);
});

test('a delayed fullscreen request cannot leave portrait stuck in fullscreen', async t => {
  const { html, state, rotate, controls } = fixture(t);
  let finish;
  html.requestFullscreen = () => new Promise(resolve => { finish = () => { state.enter(); resolve(); }; });
  rotate(true);
  rotate(false);
  finish();
  await settle();
  assert.equal(state.element, null);
  assert.equal(controls.hidden, true);
});
