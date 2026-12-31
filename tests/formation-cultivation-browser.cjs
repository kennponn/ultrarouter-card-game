// DOM/interaction acceptance only: image requests are blocked and no screenshots are taken.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const report = {passed:false, method:'DOM rectangles, computed styles and keyboard/pointer interactions; images blocked', views:[], checks:[], errors:[], blockedImages:0};
const catalog = name => JSON.parse(fs.readFileSync(path.join(root, `backend/model/catalogs/gacha_${name}.json`), 'utf8'));
const profile = Object.fromEntries(['cultivation','equipment','training','items','carry','artifact_grades','gems','chips_v4','curios','vigil','dispatch','cases'].map(name => [name,catalog(name)]));
profile.progression = {rules:{awakening_costs:[80,120,200]},branches:Object.fromEntries(['c01','c04'].map(id => [id,[
  {id:'focus',name:'专注路线',description:'强化单体伤害'}, {id:'sweep',name:'扩散路线',description:'强化群体伤害'},
]]))};
const server = http.createServer((req,res) => {
  const relative = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  const file = path.resolve(root, '.' + (relative === '/' ? '/index.html' : relative));
  if (!file.startsWith(root + path.sep)) {res.writeHead(403);return res.end();}
  if (relative.startsWith('/api/')) {res.writeHead(401,{'Content-Type':'application/json'});return res.end('{"success":false}');}
  if (/\.(png|webp|svg|gif|jpe?g)$/i.test(relative)) {
    report.blockedImages++;
    res.writeHead(204);
    return res.end();
  }
  try {
    let body = fs.readFileSync(file);
    if (relative === '/frontend/js/core/main.js') body = body.toString().replace(/boot\(\);\s*$/,'');
    res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'})[path.extname(file)] || 'application/octet-stream');
    res.end(body);
  } catch {res.writeHead(404);res.end();}
});
async function waitForModalEntry(page) {
  await page.locator('#modal-box').evaluate(async node => {
    await Promise.allSettled(node.getAnimations({subtree:false}).map(animation => animation.finished));
  });
}
async function recordLayout(page, viewport, label, selector = '#modal-box') {
  await waitForModalEntry(page);
  const layout = await page.locator(selector).evaluate((node, context) => {
    const r = node.getBoundingClientRect(), style = getComputedStyle(node);
    const scroll = node.matches('dialog') ? node : node.querySelector('.subm-scroll,.mb-scroll') || node;
    return {...context,bounds:{x:r.x,y:r.y,width:r.width,height:r.height},scrollWidth:scroll.scrollWidth,clientWidth:scroll.clientWidth,
      viewportWidth:innerWidth,viewportHeight:innerHeight,color:style.color,background:style.backgroundColor};
  },{viewport,label});
  report.views.push(layout);
  assert.ok(layout.bounds.x >= -1 && layout.bounds.x + layout.bounds.width <= viewport.width + 1, `${label} exceeds viewport: ${JSON.stringify(layout)}`);
  if (selector !== '#page-squad') assert.ok(layout.bounds.y >= -1 && layout.bounds.y + layout.bounds.height <= viewport.height + 1, `${label} exceeds viewport height: ${JSON.stringify(layout)}`);
  assert.ok(layout.scrollWidth <= layout.clientWidth + 1, `${label} horizontal overflow: ${JSON.stringify(layout)}`);
}
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL || 'msedge',args:['--renderer-process-limit=1','--disable-gpu']});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    page.setDefaultNavigationTimeout(60000);
    page.on('pageerror',error => report.errors.push(error.message));
    await page.route('**/*',route => {
      const request = route.request(), url = new URL(request.url());
      if (url.hostname !== '127.0.0.1') return route.abort();
      return route.continue();
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'load'});
    await page.evaluate(profile => {
      Store.profile=profile;Store.ready=()=>true;Store.sessionEpoch=1;Store.authUserId=7;Store.serverOK=false;
      Store.refresh=async()=>null;window.browserMutationCalls=[];Store.mutate=async(action,fields)=>{browserMutationCalls.push([action,fields]);return null;};
      const own = level => ({star:5,level,exp:0,shards:0,gems:[],chips:[]});
      const rating = total => ({total,offense:400,survival:350,initiative:150,utility:100,
        stats:{hp:3000,atk:200,def:120,spAtk:180,spDef:110,spd:95,cr:10,cd:150,ehr:5,res:5}});
      SAVE={gold:100000,token:10000,stamina:100,staminaMax:120,multi:2,multiOn:false,pity:12,totalPull:42,
        girls:{c01:own(60),c04:own(50)},squad:['c01'],captain:{level:100,xp:0},skill_pool:{points:5,tick_at:Date.now()},
        card_power:{c01:rating(1000),c04:rating(2000)},
        mats:Object.fromEntries(Object.keys(profile.items.items).map(id=>[id,20])),sigils:{},
        gem_inventory:{},chip_inventory:{},curio_inventory:{},carry_inventory:{},cleared:{s1:true},stars:{s1:3},history:[],activity:{},voyage_claims:{},
        daily:{date:'2026-12-06',tokenGained:0,dispatch:{clock:{hints:[],guesses:[],solved:false},route:{tiles:[],track:[],status:'open',light:5,cargo:0},mirror:{roster:profile.dispatch.mirrors[0].pool,scene:0,attempts:0,won:false}}},
        dispatch:{relics:{},mosaic:{week:'2026-W49',cleared:0,marks:[0,4,8]}},casebook:{evidence:{ember:2,echo:2,key:2},endings:{}},
        progression:{marks:400,permits:20,days:[],weeks:[],reserve_squad:[],dual:{},trial_wins:{c01:3,c04:3}},summon_chests:0,summon_points:0};
      document.querySelector('#app').classList.remove('hidden');document.querySelector('#title-screen').classList.add('hidden');
      document.body.dataset.page='page-stage';document.querySelectorAll('.page').forEach(el=>el.classList.toggle('active',el.id==='page-stage'));
      window.browserInitialSave=JSON.stringify(SAVE);
    },profile);
    for (const viewport of [{width:390,height:844},{width:1440,height:900},{width:844,height:390}]) {
      await page.setViewportSize(viewport);
      await page.evaluate(()=>{closeModal();nav('page-squad');});
      await page.locator('#squad-search-input').fill('不存在的伙伴');
      assert.equal(await page.locator('#owned-list .card').count(),0);
      await page.locator('#squad-search-input').fill('');
      assert.equal(await page.locator('#owned-list .card').count(),2);
      await recordLayout(page,viewport,'squad','#page-squad');
      await page.locator('#navbar [data-nav="page-cultivation"]').click();
      await recordLayout(page,viewport,'cultivation','#page-cultivation');
      assert.equal(await page.locator('#page-cultivation [data-workshop-hero]').count(),2);
      assert.equal(await page.locator('#page-cultivation [data-workshop-hero]').allTextContents().then(values => values.join('')),'');
      assert.equal(await page.locator('#page-cultivation [data-workshop-module]').count(),0);
      assert.equal(await page.locator('#page-cultivation .ws-rail [data-workshop-tab]').count(),16);
      const stats=page.locator('#page-cultivation .cp-stage [data-stat]');
      assert.equal(await stats.count(),6);
      assert.ok(await stats.evaluateAll(nodes=>nodes.every(n=>{
        const rect=n.getBoundingClientRect();
        return rect.width>0 && rect.height>0 && rect.y>=0 && rect.bottom<=innerHeight && rect.right<=innerWidth;
      })));
      const portraits=await page.locator('#page-cultivation [data-workshop-hero]').evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().left));
      assert.equal(new Set(portraits).size,1);
      await page.getByRole('button',{name:'养成',exact:true}).click();
      await page.locator('[data-workshop-tab="overview"]').click();
      await page.getByRole('button',{name:'查看星级路线'}).click();
      await recordLayout(page,viewport,'star-path','#ws-submodal');
      await page.keyboard.press('Escape');
      await page.locator('[data-workshop-tab="upgrade"]').click();
      await page.locator('[data-upgrade-open]').click();
      await recordLayout(page,viewport,'book-picker','dialog.xp-picker');
      assert.ok(await page.locator('[data-feed-step]').evaluateAll(nodes=>nodes.length && nodes.every(n=>n.scrollWidth<=n.clientWidth+1)));
      await page.locator('[data-feed-step="-10"]').first().click();
      await page.keyboard.press('Escape');
      await page.locator('[data-workshop-tab="effort"]').click();
      await page.locator('[data-workshop-hero="c04"]').click();
      assert.equal(await page.locator('.hero-workshop').getAttribute('data-tab'),'effort');
      assert.ok(await page.locator('[data-effort-budget]').isVisible());
      if (viewport.width < 768) {
        const relativeY = await page.locator('.cultivation-center').evaluate(center =>
          center.querySelector('.ws-work-pane').getBoundingClientRect().top - center.getBoundingClientRect().top);
        assert.ok(Math.abs(relativeY) <= 2, `switching characters displaced the effort controls by ${relativeY}px`);
      }
      await page.getByRole('button',{name:'技能',exact:true}).click();
      await page.locator('[data-workshop-tab="skills"]').click();
      await page.locator('[data-workshop-hero="c01"]').click();
      assert.equal(await page.locator('[data-skill-line]').count(),3);
      for (const line of ['rage','passive','normal']) {
        await page.locator(`[data-skill-tab="${line}"]`).click();
        assert.equal(await page.locator('[data-skill-line]:visible').getAttribute('data-skill-line'),line);
      }
      await page.getByRole('button',{name:'装备',exact:true}).click();
      await page.locator('[data-workshop-tab="weapon"]').click();
      const gear = page.locator('[data-atelier-gear="weapon"]');
      await gear.scrollIntoViewIfNeeded();
      const bounds = await gear.boundingBox();
      await gear.hover({position:{x:5,y:5}});
      await gear.evaluate(node=>Promise.allSettled(node.getAnimations().map(animation=>animation.finished)));
      assert.deepEqual(await gear.boundingBox(),bounds,'hover must preserve the equipment hitbox');
      await page.locator('.hud-action-btn.is-loadout').click();
      await recordLayout(page,viewport,'loadout-overlay','#ws-submodal');
      await page.locator('.loadout-slot-grid.is-nine button').first().click();
      assert.equal(await page.locator('.hero-workshop').getAttribute('data-tab'),'gems');
      await recordLayout(page,viewport,'gem-picker','#ws-submodal');
      for (const mode of ['manage','draw','equip']) {
        await page.locator(`.subm-tab[onclick="switchArtifactSubmodalMode('${mode}')"]`).click();
        await recordLayout(page,viewport,`gem-${mode}`,'#ws-submodal');
        if(mode==='manage') await page.locator('.cp-management-tabs button').nth(1).click();
      }
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#ws-submodal-mask').evaluate(n=>n.classList.contains('hidden')),true);
      assert.equal(await page.locator('#modal-mask').evaluate(n=>n.classList.contains('hidden')),true);
      assert.equal(await page.locator('#page-cultivation.active').count(),1);
      for (const kind of ['chips','curios']) {
        await page.evaluate(kind=>openArtifactSubmodal('c01',kind,1,'equip'),kind);
        await recordLayout(page,viewport,`${kind}-picker`,'#ws-submodal');
        await page.locator('.subm-tab').nth(1).click();
        await recordLayout(page,viewport,`${kind}-management`,'#ws-submodal');
        await page.locator('.cp-management-tabs button').nth(1).click();
        assert.equal(await page.locator('.subm-manage-ops [data-artifact-management]>.art-mgmt-card:visible').count(),1);
        await page.locator('.subm-tab').nth(2).click();
        await recordLayout(page,viewport,`${kind}-draw`,'#ws-submodal');
        await page.keyboard.press('Escape');
      }
      for(const kind of ['carry','sigil']) {
        await page.evaluate(kind=>kind==='carry'?openCarryPickerSubmodal('c01'):openSigilPicker('c01'),kind);
        await recordLayout(page,viewport,`${kind}-picker`,'#ws-submodal');
        assert.doesNotMatch(await page.locator('#ws-submodal').textContent(),/undefined|NaN|演示补/);
        await page.keyboard.press('Escape');
      }
      await page.evaluate(()=>{
        closeModal();
        nav('page-squad');
        Store.api=async url=>url.includes('bounty')?{day:{day:'2026-12-07'},board:[{rank:1,name:'测试冠军',round:3,status:'champion'}],me:null}
          :{board:'power',entries:[{name:'突破展示',value:1000,team:[{id:'c01',level:70,star:9,training:{grade:6,plus:5}},{id:'c04',level:60,star:6,training:{grade:3,plus:2}}]}]};
        return openFleetRanking('power');
      });
      await recordLayout(page,viewport,'rank-team','#fleet-rank-hall');
      const faces=await page.locator('.rank-row .rank-faces img').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('src')));
      assert.deepEqual(faces,await page.evaluate(()=>['c01','c04'].map(id=>GIRLS.find(g=>g.id===id).img)));
      await page.locator('[data-rank-row]').click();
      assert.deepEqual(await page.locator('#fleet-rank-detail .rank-faces small').allTextContents(),['Lv.70','Lv.60']);
      await page.locator('[data-rank-action="close-detail"]').click();
      await page.locator('[data-fleet-tab="arena"]').click();
      await page.locator('.rank-bounty-row').waitFor();
      await recordLayout(page,viewport,'bounty-list','#fleet-rank-hall');
      assert.equal(await page.evaluate(()=>document.body.dataset.page),'page-squad');
      await page.evaluate(()=>closeFleetRanking());
      report.checks.push(`formation, equipment hover, loadout, gems/chips/curios equip/manage/draw, carry, sigils, ranked teams and bounty list ${viewport.width}x${viewport.height}`);
    }
    assert.deepEqual(await page.evaluate(()=>browserMutationCalls),[]);
    await page.evaluate(()=>{openWorkshop('c01');openQuickLoadoutSubmodal('c01');lockGame('测试会话已退出');});
    assert.equal(await page.locator('#ws-submodal-mask').evaluate(n=>n.classList.contains('hidden')),true);
    assert.equal(await page.locator('#ws-submodal').textContent(),'');
    assert.deepEqual(report.errors,[]);
    assert.ok(report.blockedImages>0);
    report.passed=true;
  } finally {
    await browser.close();await new Promise(resolve=>server.close(resolve));
    const destination=process.env.FORMATION_BROWSER_REPORT;
    if(destination)fs.writeFileSync(path.resolve(destination),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report,null,2));
  }
})().catch(error=>{console.error(error.stack || error.message);server.close();process.exitCode=1;});
