const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, '../../..');
const manifest = require(path.join(root, 'frontend/manifest.json'));
const files = new Set(['index.html', ...manifest.scripts, ...manifest.styles, ...manifest.workers]);
const hits = new Map();
const title = 'assets/gen/title-kv.webp';
const icon = 'assets/ui/stage2/nav-voyage.webp?cache-test=css';
const portrait = 'content/cards/c04/assets/portrait.webp?cache-test=img';
const retry = 'assets/gen/title-kv.webp?cache-test=retry';
const api = '/api/user/gacha/profile';
const count = key => hits.get(key) || 0;
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.webp':'image/webp', '.png':'image/png'};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = url.pathname.slice('/gacha/'.length) || 'index.html';
  const key = url.pathname.startsWith('/gacha/') ? file + url.search : url.pathname;
  hits.set(key, count(key) + 1);
  res.setHeader('Cache-Control', 'no-store');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(401, {'Content-Type':'application/json'}).end(JSON.stringify({success:false}));
    return;
  }
  if (!url.pathname.startsWith('/gacha/') || file.includes('..') || !files.has(file) && !/^(assets|content)\/[\w./-]+\.(webp|png)$/.test(file) || key === retry && count(key) === 1) {
    res.writeHead(404).end(); return;
  }
  const input = fs.createReadStream(path.join(root, file));
  input.on('error', () => res.writeHead(404).end());
  input.on('open', () => { res.setHeader('Content-Type', types[path.extname(file)]); input.pipe(res); });
});

async function waitForCache(page, keys) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (await page.evaluate(async keys => (await Promise.all(keys.map(key => caches.match(key)))).every(Boolean), keys)) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for the image cache');
}

async function showArt(page) {
  await page.evaluate(async ({icon,portrait}) => {
    const img = new Image(); img.src = portrait; document.body.append(img); await img.decode();
    const tile = document.createElement('div');
    tile.style.cssText = `width:32px;height:32px;background-image:url("${icon}")`;
    document.body.prepend(tile);
  }, {icon,portrait});
  await waitForCache(page,[title,icon,portrait]);
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const profile = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'starfrost-image-test-'));
  const launch = {executablePath:process.env.CHROMIUM_PATH || undefined};
  let context;
  try {
    context = await chromium.launchPersistentContext(profile.path, launch);
    const version = context.browser().version();
    const page = await context.newPage();
    const url = `http://127.0.0.1:${server.address().port}/gacha/`;
    await page.goto(url);
    await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/game-images-sw.js'));
    await showArt(page);
    const cold = [title,icon,portrait].map(count);
    assert.deepEqual(cold, [1,1,1]);
    await page.reload(); await showArt(page);
    const warm = [title,icon,portrait].map((key,index) => count(key) - cold[index]);
    assert.deepEqual(warm, [0,0,0]);
    const status = key => page.evaluate(async key => (await fetch(key)).status, key);
    assert.equal(await status(retry),404); assert.equal(await status(retry),200);
    await waitForCache(page,[retry]);
    assert.equal(await status(retry),200); assert.equal(count(retry),2);
    assert.equal(await status(api),401); assert.equal(await status(api),401); assert.equal(count(api),2);
    assert.equal(await page.evaluate(async key => Boolean(await caches.match(key)),api),false);
    await context.setOffline(true);
    for (const key of [title,icon,portrait]) assert.equal(await status(key),200);
    await assert.rejects(status(api));
    await context.close();
    context = await chromium.launchPersistentContext(profile.path, launch);
    const reopened = await context.newPage();
    await reopened.goto(url); await showArt(reopened);
    const restart = [title,icon,portrait].map((key,index) => count(key) - cold[index]);
    assert.deepEqual(restart,[0,0,0]);
    await context.close();
    context = await chromium.launchPersistentContext('', {...launch,serviceWorkers:'block'});
    const fallbackPage = await context.newPage();
    await fallbackPage.goto(url);
    await fallbackPage.waitForFunction(() => !document.documentElement.hasAttribute('data-starting-image-cache') && document.querySelector('.ts-bg').naturalWidth > 0);
    console.log(JSON.stringify({browser:version,cold,warm,restart,offlineImages:3,apiNetworkRequests:count(api),retryRequests:count(retry),fallback:true}));
  } finally {
    if (context) await context.close();
    profile.remove();
    server.closeAllConnections(); server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
