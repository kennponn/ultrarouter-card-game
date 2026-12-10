// DOM, computed styles and server-intent checks. Image requests are blocked before file reads.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ROOT=path.resolve(__dirname,'..'),imagePattern=/\.(png|webp|svg|gif|jpe?g|avif|ico)(\?|$)/i;
const {Game}=require('../.local/simulator/game.cjs'),game=new Game(),profile=game.profile();
const economics=require('../.local/simulator/final-economy.cjs').bounty();
const tower=JSON.parse(fs.readFileSync(path.join(ROOT,'backend/model/catalogs/gacha_tower.json'),'utf8'));
const server=http.createServer((req,res)=>{
  const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  if(imagePattern.test(pathname)){res.writeHead(204);return res.end();}
  const file=path.resolve(ROOT,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(ROOT+path.sep)){res.writeHead(403);return res.end();}
  try{let text=fs.readFileSync(file,'utf8');if(file.endsWith('index.html'))text=text.replace(/<script src="frontend\/js\/core\/main\.js[^>]*><\/script>/,'');res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(text);}catch{res.writeHead(404);res.end();}
});
function contrast(a,b){const lum=s=>{const c=s.match(/[\d.]+/g).slice(0,3).map(Number).map(n=>(n/=255)<=.04045?n/12.92:((n+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true,channel:'msedge'}),checks=[],errors=[];
  try{
    const page=await browser.newPage({viewport:{width:1366,height:900}});
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>route.request().resourceType()==='image'||imagePattern.test(route.request().url())||new URL(route.request().url()).hostname!=='127.0.0.1'?route.abort():route.continue());
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(({profile,economics,tower})=>{
      requireGame=()=>true;Store.profile=profile;SAVE=profile.save;Store.ready=()=>true;Store.sessionEpoch=1;Store.serverNow=()=>Date.UTC(2026,11,8,12);renderTopbar=()=>{};
      window.calls=[];Store.mutate=async(action,fields)=>{window.calls.push({action,fields});return null;};
      // Isolate rendering from automatic network refreshes after mocked mutations.
      renderBounty=async()=>{};renderGuildWar=async()=>{};
      document.querySelector('#title-screen')?.remove();document.querySelector('#app').classList.remove('hidden');
      window.showPage=id=>{document.querySelectorAll('dialog[open]').forEach(d=>d.close());hideItemTooltip();document.body.dataset.page=id;document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id===id));};
      SAVE.mats.bounty_coin=1000000;
      bountyUI.epoch=1;bountyUI.view={day:{day:'2026-12-08',status:'open',round:0,wait_seconds:300},cutoff:Store.serverNow()+3600000,start:Store.serverNow()+5400000,lock_at:Store.serverNow()+5370000,can_edit:true,intent_choice:'2026-12-08:0',history:[],board:[],...economics};resetBountyDraft(bountyUI.view);
      guildWarUI.epoch=1;guildWarUI.view={next:{id:'2026-12-14',start_at:Store.serverNow()+86400000},can_edit:true,guild:profile.guild,entries:[],history:[],board:[],matches:[],islands:[{edition:'2026-12-07',guild_name:'测试公会',rank:1,numerator:3,denominator:1,version:1,end_at:Store.serverNow()+86400000,hourly:{gold:20000,gem_xp_1:20,chip_xp_1:20,curio_xp_1:20},period_seconds:86400,rank_scale:3,available:{gold:20000,gem_xp_1:20,chip_xp_1:20,curio_xp_1:20}}]};resetGuildWarDraft(guildWarUI.view);
      towerUI.view={rules:tower,rank:1,board:[]};window.polishTower=tower;
    },{profile,economics,tower});
    for(const width of [1366,768,390]){
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>{showPage('page-bounty');bountyUI.tab='shop';bountyUI.shopFilter='chests';paintBounty();});
      assert.equal(await page.locator('#bounty-body [data-bounty-buy]').count(),6);
      assert.equal(await page.locator('#bounty-body .item-choice-chest-symbol').count(),6);
      const shopLayout=await page.locator('#bounty-body .shop-portrait').first().evaluate(el=>{const p=el.getBoundingClientRect(),i=el.querySelector('.item-icon').getBoundingClientRect();return {centerOffset:Math.abs(p.x+p.width/2-i.x-i.width/2),iconWidth:i.width,client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth};});
      assert.ok(shopLayout.centerOffset<3&&shopLayout.iconWidth>=48&&shopLayout.scroll<=shopLayout.client+2,JSON.stringify(shopLayout));
      await page.locator('[data-bounty-buy="bounty_gem_purple"]').click();
      assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{action:'bounty_shop',fields:{choice:'2026-12-08',count:1,item_id:'bounty_gem_purple'}});
      await page.evaluate(()=>{bountyUI.tab='arena';paintBounty();});
      await page.locator('[data-bounty-rules]').click();assert.equal(await page.locator('.bounty-dialog').evaluate(el=>el.open),true);await page.locator('[data-bounty-close]').click();
      await page.evaluate(()=>{showPage('page-guildwar');guildWarUI.section='islands';paintGuildWar();});
      assert.equal(await page.locator('.resource-island').count(),4);
      const island=page.locator('[data-gw-island]').last();await island.click();
      assert.equal(await island.getAttribute('aria-expanded'),'true');
      assert.match(await page.locator('.resource-island').last().textContent(),/20 \/ 日/);
      await page.locator('[data-gw-claim][data-gw-resource="curio_xp_1"]').click();
      assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{action:'guildwar_claim',fields:{choice:'2026-12-07',count:1,item_id:'curio_xp_1'}});
      const dims=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
      assert.ok(dims.scroll<=dims.client+2,`guildwar overflow ${width}: ${JSON.stringify(dims)}`);
      await page.evaluate(()=>{showPage('page-tower');document.getElementById('tower-body').innerHTML='';towerOpenPanel('ranking');showItemTooltip(document.querySelector('#tower-panel [data-item-tip="gem_xp_1"]'));});
      const colors=await page.locator('#item-hover-details').evaluate(el=>({background:getComputedStyle(el).backgroundColor,name:getComputedStyle(el.querySelector('strong')).color,grade:getComputedStyle(el.querySelector('.item-tip-grade')).color,body:getComputedStyle(el).color}));
      for(const key of ['name','grade','body'])assert.ok(contrast(colors[key],colors.background)>=4.5,`${key} contrast: ${JSON.stringify(colors)}`);
      await page.evaluate(()=>{hideItemTooltip();towerOpenPanel('shop');});
      assert.equal(await page.locator('#tower-panel .item-choice-chest-symbol').count(),2);
      assert.match(await page.locator('#tower-panel').textContent(),/60000/);assert.match(await page.locator('#tower-panel').textContent(),/300000/);
      await page.evaluate(()=>{showPage('page-stage');document.getElementById('page-stage').innerHTML='<div class="map-screen" style="position:relative;width:100%;height:600px"><nav class="map-chapter-controls"><button class="chapter-step chapter-step-next" aria-label="下一章">›</button><button class="chapter-step chapter-step-prev" aria-label="上一章">‹</button></nav></div>';});
      const boxes=await page.locator('.chapter-step').evaluateAll(els=>els.map(el=>({next:el.classList.contains('chapter-step-next'),x:el.getBoundingClientRect().x,width:el.getBoundingClientRect().width})));
      assert.ok(boxes.find(b=>b.next).x>boxes.find(b=>!b.next).x+width/2);
      checks.push({width,shopChests:6,islands:4,tooltipContrast:colors,nextChapterOnRight:true});
    }
    // The same tooltip serves inventory, cultivation, mail and all material icons.
    await page.evaluate(()=>{showPage('page-bag');document.getElementById('page-bag').innerHTML='<div id="quality-probes">'+Object.keys(ITEM_QUALITY_TEXT_COLORS).map(q=>itemToken('gold',1,{quality:q})).join('')+'</div>';});
    for(const token of await page.locator('#quality-probes>.item-token').all()){
      await token.evaluate(el=>showItemTooltip(el));const c=await page.locator('#item-hover-details').evaluate(el=>[getComputedStyle(el.querySelector('.item-tip-grade')).color,getComputedStyle(el).backgroundColor]);assert.ok(contrast(...c)>=4.5,c.join(' / '));
    }
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({checks,qualityTextContrasts:14,errors,imageReading:false},null,2));
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;server.close();});
