// Geometry-only by default; opt into loaded assets with UI_LOAD_IMAGES=1.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = path.resolve(__dirname, '..');
const catalog = name => JSON.parse(fs.readFileSync(path.join(root, `backend/model/catalogs/gacha_${name}.json`), 'utf8'));
const profile = Object.fromEntries(['cultivation','equipment','training','items','carry','artifact_grades','gems','chips_v4','curios','vigil','dispatch','cases','market','tower','tower_design','gold_draw','adventure','captain','festival'].map(name => [name,catalog(name)]));
const loadImages = process.env.UI_LOAD_IMAGES === '1';
const captureDir = process.env.UI_CAPTURE_DIR;
const report = {passed:false, imagesRead:loadImages, screenshots:0, blockedImages:0, imageResponses:0, imageFailures:[], errors:[], views:[], checks:[]};
const imagePattern = /\.(png|webp|svg|gif|jpe?g|avif|ico)$/i;
const server = http.createServer((req,res) => {
  const pathname = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  if (imagePattern.test(pathname) && !loadImages) { res.writeHead(204); return res.end(); }
  if (pathname.startsWith('/api/')) { res.writeHead(401); return res.end('{}'); }
  const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(root + path.sep) || !['.html','.js','.css','.webp','.png','.svg','.jpg','.jpeg','.gif','.avif','.ico'].includes(path.extname(file))) { res.writeHead(403); return res.end(); }
  try {
    if (imagePattern.test(pathname)) {
      res.setHeader('Content-Type', {'.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.avif':'image/avif','.ico':'image/x-icon'}[path.extname(file)]);
      return res.end(fs.readFileSync(file));
    }
    let text = fs.readFileSync(file,'utf8');
    if (pathname === '/frontend/js/core/main.js') text = text.replace(/boot\(\);\s*$/,'');
    res.setHeader('Content-Type', {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'}[path.extname(file)]);
    res.end(text);
  } catch { res.writeHead(404); res.end(); }
});

async function measure(page, label, selector = '.page.active') {
  await page.mouse.move(0, 0);
  await page.evaluate(()=>hideItemTooltip());
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  if (loadImages) {
    const broken = await page.locator(selector).evaluate(async node => {
      const images = [...node.querySelectorAll('img')].filter(image => {
        const r = image.getBoundingClientRect();
        return image.checkVisibility() && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      });
      await Promise.all(images.map(image => image.decode().catch(() => {})));
      return images.filter(image => !image.complete || !image.naturalWidth).map(image => image.getAttribute('src'));
    });
    report.imageFailures.push(...broken.map(src => ({label,src})));
  }
  const result = await page.locator(selector).evaluate(node => {
    const box = el => { const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}; };
    const visible = el => {const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&el.checkVisibility({checkVisibilityCSS:true,checkOpacity:true});};
    const overflow = [], covered = [];
    for (const el of node.querySelectorAll('*')) {
      if (!visible(el) || el.matches('img,svg,svg *,canvas') || el.closest('[aria-hidden="true"]')) continue;
      const r=el.getBoundingClientRect();
      if (r.right > innerWidth+1 || r.left < -1) {
        let clipped=false;
        for(let p=el.parentElement;p&&p!==node.parentElement;p=p.parentElement) {
          const s=getComputedStyle(p);
          if(/auto|scroll|hidden|clip/.test(s.overflowX)&&p.getBoundingClientRect().right<=innerWidth+1&&p!==node){clipped=true;break;}
        }
        if(!clipped)overflow.push({element:el.id||el.className,text:el.textContent.trim().slice(0,45),...box(el)});
      }
      if (!el.matches('button') || el.disabled || r.top<0 || r.bottom>innerHeight || r.left<0 || r.right>innerWidth) continue;
      let clipped=false;
      for(let p=el.parentElement;p;p=p.parentElement){const s=getComputedStyle(p),b=p.getBoundingClientRect();if(/auto|scroll|hidden|clip/.test(s.overflowY)&&(r.bottom>b.bottom+1||r.top<b.top-1)||/auto|scroll|hidden|clip/.test(s.overflowX)&&(r.right>b.right+1||r.left<b.left-1)){clipped=true;break;}}
      if(clipped||getComputedStyle(el).pointerEvents==='none')continue;
      const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      if(hit&&!el.contains(hit))covered.push({element:el.id||el.className,text:el.textContent.trim().slice(0,35),cover:hit.id||hit.className,html:el.outerHTML.slice(0,180),hit:hit.outerHTML.slice(0,180),bounds:box(el)});
    }
    let characterOverlap = false;
    if(node.id==='page-home'&&matchMedia('(max-width: 900px), (max-width: 1000px) and (max-height: 500px)').matches){
      const speech=node.querySelector('.mascot-speech').getBoundingClientRect();
      const portrait=node.querySelector('.mascot-standee-btn').getBoundingClientRect();
      characterOverlap=speech.bottom>portrait.top+1&&speech.top<portrait.bottom-1;
    }
    return {characterOverlap,viewport:{width:innerWidth,height:innerHeight},bounds:box(node),width:node.clientWidth,scrollWidth:node.scrollWidth,
      documentWidth:document.documentElement.scrollWidth,overflow:overflow.slice(0,20),covered:covered.slice(0,20),
      textLength:node.innerText.trim().length,chrome:['topbar','home-tools','home-hero','navbar','subpage-bar','pages'].map(id=>document.getElementById(id)).filter(el=>el&&visible(el)).map(el=>({id:el.id,...box(el)}))};
  });
  report.views.push({label,...result});
  return result;
}

async function seed(page) {
  await page.evaluate(profile => {
    Store.profile=profile;Store.ready=()=>true;Store.sessionEpoch=1;Store.authUserId=7;Store.serverOK=false;
    Store.serverNow=()=>Date.UTC(2026,11,9,4);Store.refresh=async()=>profile;Store.applyState=()=>{};
    Store.mutate=async()=>null;syncSiteAccount=async()=>{};
    SITE_ACCOUNT={id:7,name:'移动端测试船长',quota:500000000};
    profile.adventure_rules=profile.adventure;
    profile.captain_rules=profile.captain;
    profile.festival={week:'2026-W50',events:profile.festival,album:{4:{gold:100}}};
    profile.friends_enabled=true;
    profile.progression={rules:{awakening_costs:[80,120,200]},branches:{}};
    const ids=GIRLS.slice(0,18).map(g=>g.id);
    SAVE={gold:123456789,token:1234567,stamina:100,staminaMax:120,multi:2,multiOn:false,pity:12,totalPull:42,
      girls:Object.fromEntries(ids.map(id=>[id,{star:5,level:60,exp:0,shards:60,gems:[],chips:[]}])),squad:ids.slice(0,6),captain:{level:100,xp:0},
      card_power:Object.fromEntries(ids.map(id=>[id,{total:12345,stats:{hp:3000,atk:200,def:120,spAtk:180,spDef:110,spd:95,cr:10,cd:150,ehr:5,res:5}}])),
      mats:Object.fromEntries(Object.keys(profile.items.items).map(id=>[id,200])),sigils:{},gem_inventory:{},chip_inventory:{},curio_inventory:{},carry_inventory:{},
      cleared:{s1:true},stars:{s1:3},history:[],activity:{},voyage_claims:{},mailbox:{messages:[]},
      daily:{date:'2026-12-09',tokenGained:1234,adventure:{round:1,cleared:2,turn:4,crew:{}},dispatch:{clock:{hints:[],guesses:[],solved:false},route:{tiles:[],track:[],status:'open',light:5,cargo:0},mirror:{roster:profile.dispatch.mirrors[0].pool,scene:0,attempts:0,won:false}}},
      dispatch:{relics:{},mosaic:{week:'2026-W50',cleared:0,marks:[0,4,8]}},casebook:{evidence:{ember:2,echo:2,key:2},endings:{}},
      progression:{marks:400,permits:20,days:[],weeks:[],reserve_squad:[],dual:{},trial_wins:{c01:3}},summon_chests:0,summon_points:0,
      tower:{design_version:profile.tower_design.version,path:[],round:2,cleared:10,best:110,sweep_target:50,sweep_available:false,failed:false,chests:{},claims:{},bought:{}},
      bounty:{squads:[ids.slice(0,6),ids.slice(6,12),ids.slice(12,18)],bought:{}},skill_pool:{points:20,recovered_at:Store.serverNow(),bought:0}};
    SAVE.festival={week:'2026-W50',day:2,stamps:{},claimed:{},tries:{}};
    SAVE.daily.captain_log={date:'2026-12-09',progress:{},claimed:{},supplies:{},chests:{}};
    Store.api=async url=>{
      if(url.includes('/tower'))return {design:profile.tower_design,rules:profile.tower,board:[],rank:8,next_stage:{mechanic:'mixed_tower'},next_trial:profile.tower_design.floors[10],history_rewards:[]};
      if(url.includes('/bounty'))return {day:{day:'2026-12-09',status:'open',round:0,wait_seconds:300},cutoff:Store.serverNow()+3600000,start:Store.serverNow()+5400000,lock_at:Store.serverNow()+5370000,can_edit:true,intent_choice:'2026-12-09:0',history:[],board:[],offers:[],rewards:[]};
      if(url.includes('/guildwar'))return {next:{id:'2026-12-14',start_at:Store.serverNow()+86400000},can_edit:true,guild:null,entries:[],history:[],board:[],matches:[],islands:[]};
      if(url.includes('/ladder'))return {me:{id:7,rank:101,best_rank:20,power:12345,squad:[],cooldown_until:0},best_rank:20,remaining:5,limit:5,total:101,next_settlement:Store.serverNow()+3600000,next_reset:Store.serverNow()+7200000,opponents:[{id:2,rank:50,name:'移动端测试对手',power:12345,squad:[]}],board:[],history:[],rewards:profile.market.ladder_rewards,best_rewards:[],mail:[]};
      if(url.includes('/fleet'))return {board:'directory',entries:[{name:'移动端测试公会',members:3,code:'00000002',value:4}],catalog_size:28,star_limit:156,member_limit:10,my_rank:1,my_value:12345,next:0};
      if(url.includes('/friends'))return {entries:[],friends:[],requests:[],support:'c01',limit:30};
      return {};
    };
    document.querySelector('#app').classList.remove('hidden');document.querySelector('#title-screen').classList.add('hidden');
  }, profile);
}

async function interactions(page, viewport) {
  const check = async (label, run) => {
    try { await run(); report.checks.push({viewport,label,passed:true}); }
    catch(error) { report.errors.push(`${viewport.width}/${label}: ${error.message}`); }
    finally { await page.evaluate(()=>{document.querySelectorAll('dialog[open]').forEach(d=>d.close());closeModal();closeGameDirectory();closeFleetRanking();hideItemTooltip();towerUI.mobilePrepOpen=false;document.querySelector('.tower-scene')?.classList.remove('is-prep-open');}); }
  };
  await check('home-modal-text',async()=>{
    await page.evaluate(()=>{
      nav('page-home');
      Store.profile.online={day:SAVE.daily.date,minutes:125,tiers:[{minutes:10,resources:{gold:50,mat_r:1}}]};
      openOnlineRewards();
    });
    const readShadow = selector => page.locator(selector).evaluate(el=>getComputedStyle(el).textShadow);
    for (const selector of ['#online-rewards > p:first-child b','.online-tier small','#online-rewards > p:last-child']) {
      assert.equal(await readShadow(selector),'none',selector);
    }
    assert.notEqual(await readShadow('.harbor-reminders #home-online b'),'none');
    assert.notEqual(await readShadow('.online-tier b'),'none');
    await page.evaluate(()=>openRuleSheet('codex'));
    assert.equal(await readShadow('.ui-rule-list li:first-child span'),'none');
    await page.evaluate(()=>showModal('<h3>提示</h3><p>操作说明</p>'));
    const [modal,base] = await page.locator('#modal-box .mb-scroll p').evaluate(el=>[el,document.body].map(node=>{
      const {fontFamily,fontSize} = getComputedStyle(node);
      return {fontFamily,fontSize};
    }));
    assert.deepEqual(modal,base,'generic modal text uses the base typography');
  });
  await check('home-mascot-and-formation',async()=>{
    await page.evaluate(()=>{nav('page-home');document.getElementById('pages').scrollTop=0;});
    const before=await page.locator('#home-mascot-name').textContent();
    await page.locator('.mascot-nav-arrow.is-next').click();
    assert.notEqual(await page.locator('#home-mascot-name').textContent(),before);
    await page.locator('#home-mascot-standee-btn').click();
    await page.locator('.mascot-plaque [data-nav="page-squad"]').click();
    assert.equal(await page.locator('body').getAttribute('data-page'),'page-squad');
  });
  await check('home-dialogs',async()=>{
    await page.evaluate(()=>nav('page-home'));
    for(const selector of ['#topbar .harbor-level','#btn-stamina-plus','.stage-switch-btn']){
      await page.locator(selector).click();
      await measure(page,selector+'-dialog','#modal-box');
      await page.locator('#modal-box .mb-close').click();
    }
    await page.locator('[data-home-ranking]').click();
    await measure(page,'rankings','#fleet-rank-hall');
    await page.evaluate(()=>closeFleetRanking());
    await page.locator('[data-home-friends]').click();
    await page.locator('[data-friend-id]').waitFor();
    await measure(page,'friends','#modal-box');
    await page.locator('#modal-box .mb-close').click();
    await page.locator('#directory-toggle').click();
    await measure(page,'quick-directory','#game-directory');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#game-directory').getAttribute('hidden'),'');
  });
  await check('summon-pools',async()=>{
    await page.evaluate(()=>nav('page-gacha'));
    for(const pool of ['heroes','gems','chips','curios','gold']){
      const tab=page.locator(`[data-draw-pool="${pool}"]`).first();
      await tab.click();
      await measure(page,'summon-'+pool);
      await measure(page,'summon-hud-'+pool,'#topbar');
      const action=page.locator('#page-gacha .gacha-btns button:visible, #page-gacha .summon-draw-actions button:visible').last();
      if(await action.count()) {
        // Verify scrolling can expose the action without issuing a summon mutation.
        await action.click({trial:true});
        await measure(page,'summon-actions-'+pool);
      }
    }
  });
  await check('bag-and-cultivation',async()=>{
    await page.evaluate(()=>nav('page-bag'));
    await page.locator('[data-bag-tab="supplies"]').first().click();
    await page.locator('[data-bag-group="packs"]').click();
    await page.locator('[data-bag-item="stamina_pack_30"]').click();
    if(viewport.width<=900)await measure(page,'bag-item-dialog','#modal-box');
    await page.evaluate(()=>{closeModal();openWorkshop('c01');});
    for(const tab of ['overview','upgrade','training','awakening','weapon','carry','curios','potential','gems','chips','skills','archive','talent']){
      await page.evaluate(tab=>selectWorkshopTab(tab),tab);
      await measure(page,'cultivation-'+tab,'#modal-box');
    }
  });
  await check('choice-chests-search-batch-and-close',async()=>{
    await page.evaluate(()=>{nav('page-bag');openChoiceChest('ssr_choice_chest');});
    await page.locator('[data-choice-chest-search]').fill('c04');
    assert.equal(await page.locator('[data-choice-chest-option]:visible').count(),1);
    await page.locator('[data-choice-chest-option="c04"]').click();
    assert.equal(await page.locator('[data-choice-chest-confirm]').isEnabled(),true);
    await measure(page,'ssr-choice','#modal-box');
    await page.evaluate(()=>{closeModal();openChoiceChest('cultivation_choice_chest');});
    await page.locator('[data-choice-chest-search]').fill('forge_ore');
    await page.locator('[data-choice-chest-option="forge_ore"]').click();
    await page.locator('[data-choice-chest-quantity]').fill('20');
    await page.locator('[data-choice-chest-quantity]').blur();
    assert.match(await page.locator('[data-choice-chest-confirm]').textContent(),/20/);
    await page.locator('[data-choice-chest-confirm]').click({trial:true});
    await measure(page,'material-choice','#modal-box');
  });
  await check('bounty-teams-and-tabs',async()=>{
    await page.evaluate(()=>{bountyUI.tab='arena';nav('page-bounty');});
    await page.locator('.team-tools [data-bounty-edit]').first().click();
    await measure(page,'bounty-formation','dialog[open]');
    await page.locator('dialog[open] [data-bounty-close]').first().click();
    for(const tab of ['ranking','rewards','shop','history']){
      await page.locator(`.arena-nav [data-bounty-tab="${tab}"]`).click();
      await measure(page,'bounty-'+tab);
    }
    await page.locator('[data-bounty-rules]').click();
    await measure(page,'bounty-rules','dialog[open]');
  });
  await check('tower-panels',async()=>{
    await page.evaluate(()=>nav('page-tower'));
    for(const panel of ['history','shop','ranking']){
      const control=page.locator(`[data-tower-tab="${panel}"]:visible`).first();
      await control.click();
      await measure(page,'tower-'+panel,'#tower-panel');
      await page.locator('[data-tower-close]').click();
    }
    if(viewport.width<1060){
      await page.locator('[data-tower-open-prep]').click();
      await measure(page,'tower-preparation','#tower-command-deck');
    }
  });
  await check('voyage-map-and-return',async()=>{
    await page.evaluate(()=>{nav('page-home');openVoyage('story');});
    await measure(page,'voyage-story');
    await page.evaluate(()=>openVoyage('resources'));
    await measure(page,'voyage-resources');
    await page.evaluate(()=>nav('page-home'));
  });
  await check('battle-controls',async()=>{
    await page.evaluate(()=>{
      nav('page-battle');
      const unit=(id,slot,side)=>({uid:side+slot,slot,side,girl:GIRLS.find(g=>g.id===id),girlId:id,name:GIRLS.find(g=>g.id===id).name,hp:3000,maxHp:3000,rage:60,alive:true});
      BAT={stage:{name:'移动端战斗布局',type:'主线',waves:1,img:'assets/d06-observatory.webp'},allies:SAVE.squad.map((id,i)=>unit(id,i,'ally')),waves:[SAVE.squad.map((id,i)=>unit(id,i,'enemy'))],waveIdx:0,report:{events:[]},epoch:Store.sessionEpoch,log:[],rounds:1,turnOrder:[],actedUids:[],speed:1};
      renderBattle();
    });
    await measure(page,'battle');
    await page.locator('#battle-speed-cycle').click();
    assert.equal(await page.locator('#battle-speed-cycle').textContent(),'2×');
    await page.locator('#battle-menu-open').click();
    await measure(page,'battle-menu','#battle-menu');
    await page.locator('#battle-menu-resume').click();
    assert.equal(await page.locator('#battle-menu').getAttribute('hidden'),'');
    await page.evaluate(()=>{BAT=null;battleRunning=false;nav('page-home');});
  });
}

async function checkPhoneRotation(page) {
  const session=await page.context().newCDPSession(page);
  const rotate=(width,height,type,angle)=>session.send('Emulation.setDeviceMetricsOverride',{
    width,height,screenWidth:width,screenHeight:height,mobile:true,deviceScaleFactor:2,screenOrientation:{type,angle}
  });
  const geometry=()=>page.evaluate(()=>({layout:document.documentElement.clientWidth,visible:visualViewport.width,scale:visualViewport.scale,
    navbar:getComputedStyle(document.getElementById('navbar')).position,screenWidth:screen.width,
    height:visualViewport.height,app:document.getElementById('app').getBoundingClientRect().toJSON(),
    controls:document.getElementById('landscape-controls').getBoundingClientRect().toJSON()}));
  const fits=async(width)=>{
    const result=await geometry();
    assert.equal(result.layout,width,JSON.stringify(result));
    assert.ok(Math.abs(result.scale-1)<.01,JSON.stringify(result));
    assert.ok(Math.abs(result.visible-width)<2,JSON.stringify(result));
    assert.ok(Math.abs(result.app.width-width)<2,JSON.stringify(result));
    assert.ok(Math.abs(result.app.bottom-result.height)<2,JSON.stringify(result));
    assert.ok(Math.abs(result.app.top-result.controls.height)<2,JSON.stringify(result));
    return result;
  };
  await rotate(390,844,'portraitPrimary',0);
  await page.evaluate(()=>nav('page-home'));
  await page.waitForFunction(()=>document.documentElement.clientWidth===390);
  const portrait=await fits(390);
  await rotate(844,390,'landscapePrimary',90);
  await page.locator('#landscape-fullscreen').waitFor({state:'visible'});
  const landscape=await fits(844);
  assert.ok(landscape.controls.height>=44);
  await page.locator('#navbar button:visible').first().tap();
  await page.waitForFunction(()=>document.fullscreenElement===document.documentElement);
  await fits(844);
  // Back/Escape must not trap the player in fullscreen on their next game action.
  await page.evaluate(()=>document.exitFullscreen());
  await page.locator('#landscape-fullscreen').waitFor({state:'visible'});
  await page.locator('#navbar button:visible').first().tap();
  assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
  await page.locator('#landscape-fullscreen').tap();
  await page.waitForFunction(()=>document.fullscreenElement===document.documentElement);
  await rotate(390,844,'portraitPrimary',0);
  await page.waitForFunction(()=>!document.fullscreenElement && document.documentElement.clientWidth===390 && Math.abs(visualViewport.scale-1)<.01);
  const restored=await fits(390);
  assert.equal(restored.navbar,portrait.navbar);
  // A browser toolbar changing the available height must not scale the game.
  await session.send('Emulation.setDeviceMetricsOverride',{
    width:844,height:300,screenWidth:844,screenHeight:390,mobile:true,deviceScaleFactor:2,
    screenOrientation:{type:'landscapePrimary',angle:90}
  });
  await page.waitForFunction(()=>innerHeight===300);
  const toolbar=await fits(844);
  // Opening the keyboard in portrait is not a device rotation.
  await session.send('Emulation.setDeviceMetricsOverride',{
    width:390,height:280,screenWidth:390,screenHeight:844,mobile:true,deviceScaleFactor:2,
    screenOrientation:{type:'portraitPrimary',angle:0}
  });
  await page.waitForFunction(()=>!document.documentElement.classList.contains('mobile-landscape'));
  await fits(390);
  await page.evaluate(()=>{
    for(const method of ['requestFullscreen','webkitRequestFullscreen']) Object.defineProperty(document.documentElement,method,{configurable:true,value:undefined});
  });
  await rotate(740,360,'landscapePrimary',90);
  await page.waitForFunction(()=>document.documentElement.clientWidth===740);
  const fallback=await fits(740);
  assert.equal(fallback.controls.height,0);
  assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
  // Opening the link while the phone is already horizontal follows the same path.
  await page.reload();await seed(page);
  await page.locator('#landscape-fullscreen').waitFor({state:'visible'});
  await fits(740);
  await page.locator('#landscape-fullscreen').tap();
  await page.waitForFunction(()=>document.fullscreenElement===document.documentElement);
  await fits(740);
  report.checks.push({label:'native phone sizing, rotation, touch fullscreen, manual exit, toolbar, keyboard, unsupported API and landscape load',passed:true,portrait,landscape,restored,toolbar,fallback});
  await session.detach();
}

(async () => {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL||'msedge',args:['--renderer-process-limit=1']});
    const page=await browser.newPage({isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    page.on('pageerror',error=>report.errors.push(error.message));
    page.on('response',response=>{
      const url=new URL(response.url());
      if(url.hostname!=='127.0.0.1'||!imagePattern.test(url.pathname))return;
      report.imageResponses++;
      if(loadImages&&response.status()!==200)report.imageFailures.push({path:url.pathname,status:response.status()});
    });
    await page.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if(!loadImages&&(request.resourceType()==='image'||imagePattern.test(url.pathname))){report.blockedImages++;return route.abort();}
      if(url.hostname!=='127.0.0.1')return route.abort();
      return route.continue();
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await seed(page);
    if(process.argv.includes('--landscape')) {
      await checkPhoneRotation(page);
      assert.deepEqual(report.errors,[]);
      report.passed=true;
      console.log(JSON.stringify(report.checks));
      return;
    }
    const sizes=process.env.UI_QUICK==='1'?[{width:320,height:640},{width:390,height:844},{width:844,height:390}]:[{width:320,height:640},{width:360,height:800},{width:390,height:844},{width:430,height:932},{width:768,height:1024},{width:844,height:390},{width:1440,height:900}];
    const pages=await page.locator('.page').evaluateAll(nodes=>nodes.map(n=>n.id).filter(id=>id!=='page-battle'));
    for(const viewport of sizes){
      await page.setViewportSize(viewport);
      if(viewport!==sizes[0]){await page.reload();await seed(page);}
      for(const id of pages){
        try {
          await page.evaluate(id=>{nav(id);document.getElementById('pages').scrollTop=0;},id);
          await measure(page,id);
        } catch(error){report.errors.push(`${viewport.width}/${id}: ${error.message}`);}
      }
      for(const id of ['topbar','navbar']){
        await page.evaluate(()=>nav('page-home'));
        await measure(page,id,'#'+id);
      }
      if(captureDir){
        fs.mkdirSync(captureDir,{recursive:true});
        await page.evaluate(()=>{nav('page-home');document.getElementById('pages').scrollTop=0;});
        await measure(page,'home-loaded');
        await page.screenshot({path:path.join(captureDir,`home-${viewport.width}.png`)});
        report.screenshots++;
      }
      // Exercise the final content row too: a page can fit initially yet hide its last action.
      for(const id of ['page-home','page-gacha','page-squad','page-stage','page-bounty','page-captain','page-festival','page-growth']){
        await page.evaluate(id=>{nav(id);document.getElementById('pages').scrollTop=1e6;},id);
        await measure(page,id+'-bottom');
      }
      if(process.env.UI_QUICK!=='1')await interactions(page,await page.evaluate(()=>({width:innerWidth,height:innerHeight})));
    }
    const issues=report.views.filter(v=>v.overflow.length||v.documentWidth>v.viewport.width+1||v.covered.length||v.characterOverlap);
    console.log(JSON.stringify({views:report.views.length,errors:report.errors,issues:issues.map(v=>({viewport:v.viewport,label:v.label,overflow:v.overflow.slice(0,3),covered:v.covered.slice(0,3)}))},null,2));
    if(process.env.UI_AUDIT!=='1'){
      assert.deepEqual(report.errors,[],'browser errors');
      assert.deepEqual(issues,[],'mobile layout issues');
      assert.deepEqual(report.imageFailures,[],'loaded image failures');
      if(loadImages)assert.ok(report.imageResponses>0,'no image response was observed');
    }
    report.passed=!report.errors.length&&!issues.length&&!report.imageFailures.length;
  } finally {
    const output=process.env.UI_REPORT_DIR||path.join(root,'docs/pr-ui-fix');fs.mkdirSync(output,{recursive:true});
    fs.writeFileSync(path.join(output,process.env.UI_REPORT||'mobile-browser.json'),JSON.stringify(report,null,2));
    await browser?.close();await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
