// Local acceptance for the real cultivation UI. All requests are fulfilled
// from the game directory, with an in-memory profile and mutation recorder.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const profile = Object.fromEntries([
  'cultivation','equipment','training','items','carry','artifact_grades','gems','chips_v4','curios','vigil','dispatch','cases',
].map(name => [name, JSON.parse(fs.readFileSync(path.join(root,'backend/model/catalogs','gacha_'+name+'.json'),'utf8'))]));

async function openGallery(page,errors) {
  page.setDefaultTimeout(5000);
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',async dialog=>{
    errors.push('Unexpected native '+dialog.type());
    await dialog.dismiss();
  });
  const origin = 'http://workshop.test';
  await page.route('**/*',route=>{
    const url = new URL(route.request().url());
    if (url.origin!==origin || url.pathname.startsWith('/api/')) return route.abort();
    const name=decodeURIComponent(url.pathname);
    const file=path.resolve(root,'.'+name);
    if (!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      if (name.includes('/module-replica/workshop/')) errors.push('Missing '+name);
      return route.fulfill({status:404,body:''});
    }
    if (name==='/frontend/js/core/main.js') {
      const body=fs.readFileSync(file,'utf8').replace(/boot\(\);\s*$/,'');
      return route.fulfill({contentType:'application/javascript; charset=utf-8',body});
    }
    const mime={'.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
      '.html':'text/html; charset=utf-8','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};
    return route.fulfill({body:fs.readFileSync(file),contentType:mime[path.extname(file)]||'application/octet-stream'});
  });
  await page.goto(origin+'/index.html',{timeout:60000});
  return page.evaluate(profile=>{
    Store.profile=profile;
    Store.ready=()=>true;
    Store.sessionEpoch=1;
    Store.authUserId=7;
    Store.serverOK=false;
    Store.refresh=async()=>null;
    window.requests=[];
    Store.mutate=async(action,fields)=>{requests.push([action,fields]);return null;};
    const equipped=gemKey(gemTemplate('amber','purple')), spare=gemKey(gemTemplate('jade','green'));
    const other=gemKey(gemTemplate('ruby','blue'));
    const own={star:5,level:60,exp:0,shards:0,sockets:3,gems:[equipped],chips:[],
      iv_values:[profile.cultivation.individual.max_value,1,1,1,1,1]};
    SAVE={
      girls:{c01:own,c04:{star:5,level:40,exp:0,gems:[],chips:[]}},squad:['c01'],
      captain:{level:100,xp:0},gold:100000,token:10000,stamina:100,staminaMax:120,
      mats:{...Object.fromEntries(Object.keys(profile.items.items).map(id=>[id,20])),gem_xp_2:8},
      gem_inventory:{[spare]:5,[other]:1},curio_inventory:{},chip_inventory:{},carry_inventory:{},
      sigils:{},progression:{reserve_squad:[],trial_wins:{}},cleared:{s1:true},stars:{s1:3},skill_pool:{points:5,tick_at:Date.now()},
      daily:{tokenGained:0,dispatch:{}},dispatch:{},history:[],activity:{},voyage_claims:{},summon_chests:0,summon_points:0,
      card_power:{c01:{total:1000,stats:{hp:3000,atk:200,def:120,spAtk:180,spDef:110,spd:95,cr:10,cd:150,ehr:5,res:5}}},
    };
    document.querySelector('#app').classList.remove('hidden');
    document.querySelector('#title-screen').classList.add('hidden');
    document.body.dataset.page='page-stage';
    document.querySelectorAll('.page').forEach(el=>el.classList.toggle('active',el.id==='page-stage'));
    nav('page-cultivation');
    openWorkshop('c01','weapon');
    return {equipped,spare,other};
  },profile);
}

async function exercise(page,touch,errors) {
  const {equipped,spare,other}=await openGallery(page,errors);
  const choose=async locator=>touch?locator.tap():locator.click();
  const press=selector=>choose(page.locator(selector));
  const escape=()=>page.keyboard.press('Escape');
  const tab=name=>press('[data-workshop-tab="'+name+'"]');
  const calls=()=>page.evaluate(()=>requests);
  const expectCall=async expected=>{
    await page.waitForFunction(()=>requests.length>0);
    assert.deepEqual(await calls(),[expected]);
    await page.evaluate(()=>requests.length=0);
  };
  const checkBounds=async selector=>{
    const rect=await page.locator(selector).boundingBox(), size=page.viewportSize();
    assert.ok(rect && rect.width>0 && rect.height>0 && rect.x>=-1 && rect.y>=-1 &&
      rect.x+rect.width<=size.width+1 && rect.y+rect.height<=size.height+1,selector+' '+JSON.stringify(rect));
  };
  assert.deepEqual(errors,[]);
  await checkBounds('.cp-stats');
  // The first landscape gesture asks the browser to enter fullscreen. Exercise
  // the explicit entry and verify both layouts before tapping the gear tabs.
  const fullscreen=page.locator('#landscape-fullscreen');
  if (touch && page.viewportSize().width>=768 && await fullscreen.isVisible()) {
    await checkBounds('[data-gear-mode=star]');
    await choose(fullscreen);
    await fullscreen.waitFor({state:'hidden'});
    assert.ok(await page.locator('#ws-submodal-mask').isHidden());
    await checkBounds('.cp-stats');
  }
  for (const [mode,element] of [['star','.gear-commands.star'],['awake','.gear-extra .at-signature h4:first-child'],
    ['rune','.gear-extra [data-feature=rune]'],['upgrade','.gear-preview']]) {
    await press('[data-gear-mode="'+mode+'"]');
    await page.locator(element).first().waitFor({state:'visible'});
    assert.equal(await page.locator('[data-gear-mode="'+mode+'"]').getAttribute('aria-pressed'),'true');
  }
  await checkBounds('[data-gear-action=gear_upgrade]');
  await choose(page.locator('.gear-parts button').nth(1));
  assert.ok(await page.locator('[data-gear-mode=awake]').isDisabled());
  await press('[data-atelier-gear=weapon]');
  await press('.gear-cost');
  await page.locator('#ws-submodal-mask:not(.hidden)').waitFor();
  await escape();
  await tab('chips');
  assert.equal(await page.locator('.gallery-display .ws-node').count(),6);
  await press('[data-workshop-slot="6"]');
  assert.match(await page.locator('.gallery-side').innerText(),/6 号槽/);
  await tab('curios');
  await press('.gallery-total');
  const select=page.locator('[data-curio-resonance]');
  await select.evaluate(node=>node.addEventListener('change',()=>node.dataset.changed='yes'));
  await choose(select);
  await page.locator('.gallery-choice[open]').waitFor();
  await escape();
  await page.locator('.gallery-choice').waitFor({state:'detached'});
  assert.equal(await select.inputValue(),'auto');
  await select.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal(await select.getAttribute('data-changed'),'yes');
  assert.equal(await select.inputValue(),profile.curios.qualities[3].id);
  await tab('gems');
  await press('.gallery-footer button:last-child');
  await checkBounds('.art-resonance-card h4');
  await press('.hud-action-btn.is-loadout');
  await checkBounds('#ws-submodal');
  await choose(page.locator('.is-nine .loadout-slot-card').first());
  await checkBounds('.jewel-slots');
  await choose(page.locator('.jewel-slots button').nth(1));
  assert.match(await page.locator('.jewel-current>strong').innerText(),/2 号孔/);
  await choose(page.locator('.jewel-slots button').first());
  assert.equal(await page.locator('.jewel-bag [aria-pressed=true][data-workshop-item]').getAttribute('data-workshop-item'),spare);
  await press('[data-stone=gem_xp_2] [data-step="-1"]');
  await choose(page.locator('.jewel-bag button[data-workshop-item]:visible').nth(1));
  assert.equal(await page.locator('[data-stone=gem_xp_2] output').innerText(),'7/8');
  await press('[data-stone-submit]');
  await expectCall(['gem2_feed',{girl_id:'c01',item_id:equipped,count:1,materials:{gem_xp_1:20,gem_xp_2:7}}]);
  await press('[data-stone-grade]');
  await choose(page.locator('.gallery-options button').first());
  await press('.stone-head button:last-child');
  assert.equal(await page.locator('[data-stone=gem_xp_2] output').innerText(),'0/8');
  await press('.stone-actions button:first-child');
  assert.ok(await page.locator('[data-stone-submit]').isDisabled());
  await choose(page.locator('.jewel-current nav button').nth(1));
  await press('.gem-rank [data-rank-open]');
  await checkBounds('dialog[data-rank-picker]');
  await escape();
  await page.locator('dialog[data-rank-picker]').waitFor({state:'detached'});
  await choose(page.locator('.subm-tab').nth(1));
  await checkBounds('.jewel-manage .jewel-bag');
  assert.equal(await page.locator('[data-gem-salvage-count]').inputValue(),'1');
  const search=page.locator('.jewel-bag input');
  await search.fill('不存在');
  assert.equal(await page.locator('[data-salvage-submit]').count(),0);
  await press('.jewel-manage .bag-bar button:last-child');
  assert.equal(await page.locator('[data-salvage-submit]').count(),0);
  await press('.jewel-manage .bag-bar button:last-child');
  await search.fill('生命翡翠');
  assert.equal(await page.locator('[data-gem-salvage-count]').inputValue(),'5');
  await search.fill('');
  await press('[data-bag-tier]');
  await choose(page.locator('.gallery-options button').filter({hasText:profile.gems.qualities.find(q=>q.id==='blue').name}));
  assert.equal(await page.locator('.jewel-bag [aria-pressed=true][data-workshop-item]').getAttribute('data-workshop-item'),other);
  await press('[data-bag-tier]');
  await choose(page.locator('.gallery-options button').first());
  await choose(page.locator('.jewel-bag button[data-workshop-item]:visible').first());
  await press('.salvage-step button:first-of-type');
  await press('[data-salvage-submit]');
  assert.match(await page.locator('dialog.gallery-confirm p').innerText(),/×4/);
  await press('.gallery-confirm [value=cancel]');
  await page.locator('dialog.gallery-confirm').waitFor({state:'detached'});
  assert.deepEqual(await calls(),[]);
  await press('[data-salvage-submit]');
  await press('.gallery-confirm [value=apply]');
  await expectCall(['gem2_salvage',{item_id:spare,count:4}]);
  await escape();
  await page.locator('#ws-submodal-mask.hidden').waitFor({state:'attached'});
  assert.deepEqual(await page.evaluate(()=>SAVE.gem_inventory),{[spare]:5,[other]:1});
  await page.evaluate(()=>openWorkshop('c01','individual'));
  const roll='[data-workshop-action=iv_roll]';
  await press(roll);
  await checkBounds('#iv-max-confirm');
  await press('[data-iv-cancel]');
  assert.deepEqual(await calls(),[]);
  await press(roll);
  await press('[data-iv-protect]');
  await expectCall(['iv_lock',{girl_id:'c01',choice:profile.cultivation.individual.stats[0].stat,enabled:true}]);
  await press('[data-iv-cancel]');
  await press(roll);
  await press('[data-iv-continue]');
  await expectCall(['iv_roll',{girl_id:'c01'}]);
  await tab('upgrade');
  await press('[data-upgrade-open]');
  await checkBounds('dialog.gallery-books');
  await press('[data-book-grade]');
  await choose(page.locator('.gallery-options button').nth(1));
  await press('[data-book-pick]');
  const amounts=()=>page.locator('[data-feed-material]').evaluateAll(nodes=>nodes.map(node=>node.valueAsNumber));
  assert.deepEqual(await amounts(),[20,20,0,0]);
  await choose(page.locator('[data-feed-step="-1"]').first());
  assert.deepEqual(await amounts(),[19,20,0,0]);
  await press('[data-feed-all]');
  assert.deepEqual(await amounts(),[0,0,0,0]);
  await choose(page.locator('.xp-feed-stepper button:last-child').first());
  await press('[data-upgrade-submit]');
  await expectCall(['card_feed',{girl_id:'c01',materials:{[profile.training.experience.materials[0].id]:20}}]);
  assert.equal(await page.evaluate(()=>SAVE.girls.c01.level),60);
  assert.deepEqual(errors,[]);
}

async function exerciseCompact(page,errors) {
  const {equipped}=await openGallery(page,errors);
  const tap=selector=>page.locator(selector).tap();
  const request=async expected=>{
    await page.waitForFunction(()=>requests.length);
    assert.deepEqual(await page.evaluate(()=>requests.splice(0)),[expected]);
  };
  // First gesture on the workbench itself, before entering fullscreen.
  await tap('[data-gear-mode=star]');
  await page.locator('.gear-commands.star').waitFor();
  assert.ok(await page.locator('#ws-submodal-mask').isHidden());
  const curio=await page.evaluate(()=>{
    const girl=SAVE.girls.c01;
    girl.chips=[chipKey(chipTemplate('edge','red',1))];
    girl.curio=curioKey({template:'01',quality:'white',level:1,rank:1,xp:0,modules:[],candidates:[]});
    openWorkshop('c01','chips');
    return girl.curio;
  });
  const checkPanel=async()=>{
    const panel=page.locator('.gallery-side');
    await panel.scrollIntoViewIfNeeded();
    assert.deepEqual(await panel.evaluate(el=>{
      const body=el.closest('.ws-pane-body');
      const clipped=[...el.querySelectorAll('button')].filter(b=>{
        const r=b.getBoundingClientRect();
        return r.height<27 || !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }).map(b=>b.innerText);
      return [body.scrollWidth<=body.clientWidth+1,clipped];
    }),[true,[]]);
  };
  await checkPanel();
  const lock='.gallery-side [data-quick-slot-action=chip_lock]';
  const remove='.gallery-side [data-quick-slot-action=chip_remove]';
  await tap(lock);
  await request(['chip_lock',{girl_id:'c01',count:1,enabled:true}]);
  await page.evaluate(()=>{SAVE.girls.c01.chip_locks=1;paintWorkshop()});
  assert.ok(await page.locator(remove).isDisabled());
  await tap(lock);
  await request(['chip_lock',{girl_id:'c01',count:1,enabled:false}]);
  await page.evaluate(()=>{SAVE.girls.c01.chip_locks=0;paintWorkshop()});
  await tap(remove);
  await request(['chip_remove',{girl_id:'c01',count:1}]);
  for (const tab of ['chips','curios']) {
    if(tab==='curios') {
      await tap('[data-workshop-tab=curios]');
      await checkPanel();
      await tap('.gallery-side [data-quick-slot-action=curio_remove]');
      await request(['curio_remove',{girl_id:'c01',item_id:curio}]);
    }
    await tap('.gallery-side .gallery-button.amber');
    await page.locator('#ws-submodal[data-kind="'+tab+'"]').waitFor();
    await tap('.subm-close');
  }
  const copy=await page.evaluate(()=>{
    const spare=gemKey({...gemIdentity(SAVE.girls.c01.gems[0]),level:3});
    SAVE.gem_inventory[spare]=50;
    openWorkshop('c01','gems');
    openGemTraining('rank');
    return spare;
  });
  assert.ok(await page.locator('#ws-submodal .subm-head').evaluate(el=>
    el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1));
  await tap('.gem-rank [data-rank-open]');
  assert.equal(await page.locator('[data-rank-pick]').count(),1);
  await tap('[data-rank-pick]');
  await tap('[data-rank-apply]');
  await tap('.gem-rank [data-gem-rank]');
  assert.match(await page.locator('.gallery-confirm p').innerText(),/确认升阶/);
  assert.deepEqual(await page.evaluate(()=>requests),[]);
  await tap('.gallery-confirm [value=apply]');
  await request(['gem2_rank',{girl_id:'c01',item_id:equipped,count:1,materials:{[copy]:profile.gems.rank_copies[0]}}]);
  await tap('.subm-close');
  await page.evaluate(()=>{
    const books=Store.profile.training.experience.materials;
    [0,99999,12345,0].forEach((n,i)=>SAVE.mats[books[i].id]=n);
    openWorkshop('c01','upgrade');
    openUpgradePicker();
  });
  const row=page.locator('.gallery-books [data-feed-row]').nth(1);
  await row.locator('[data-feed-step="-10"]').tap();
  assert.equal(await row.locator('[data-book-amount]').textContent(),'99989/99999');
  assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1));
  await page.locator('.book-source').first().tap();
  await page.locator('dialog.gallery-books').waitFor({state:'detached'});
  assert.match(await page.locator('#ws-submodal-title').innerText(),/获取途径/);
  assert.deepEqual(await page.evaluate(()=>requests),[]);
  assert.deepEqual(errors,[]);
}

(async()=>{
  const browser=await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    args:['--renderer-process-limit=1','--disable-gpu']});
  try {
    for (const [width,height,hasTouch,compact] of [[1440,900,false],[390,844,true],[844,390,true],[320,568,true,true],[667,375,true,true]]) {
      const page=await browser.newPage({viewport:{width,height},hasTouch});
      const errors=[];
      try {
        if(compact) await exerciseCompact(page,errors);
        else await exercise(page,hasTouch,errors);
        console.log('Workshop gallery passed',width,height);
      } finally {
        if(errors.length)console.error(errors);
        await page.close();
      }
    }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
