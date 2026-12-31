const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const root = path.resolve(__dirname,'..');
const source = fs.readFileSync(path.join(root,'frontend/js/features/activities/adventure.js'),'utf8');
const rules = JSON.parse(fs.readFileSync(path.join(root,'backend/model/catalogs/gacha_adventure.json'),'utf8'));

const catalog = JSON.parse(fs.readFileSync(path.join(root,'backend/model/catalogs/gacha_catalog.json'),'utf8'));
assert.equal(rules.shards[15].pool,'non_world_ssr');
rules.shards[15].cards=catalog.GIRLS.filter(g=>g.rarity==='SSR'&&!g.sources?.includes('world')).map(g=>g.id);
test('final island describes one uniform non-world SSR shard bundle',t=>{
  const {dom,w,click}=fixture({cleared:14});t.after(()=>dom.window.close());
  click('.adv-next');
  const note=w.document.querySelector('[data-isle-detail="14"]').textContent;
  assert.match(note,/SSR 碎片 ×4，.*除强者世界外.*等概率抽取 1 位/);
  assert.ok(note.includes('共 '+rules.shards[15].cards.length+' 位'));
});

function fixture(day = {}) {
  const dom = new JSDOM('<body data-page="page-adventure"><div id="adventure-body"></div><div id="modal-box"></div></body>',{runScripts:'outside-only'});
  const w = dom.window;
  w.eval(fs.readFileSync(path.join(root,'frontend/js/shared/ui.js'),'utf8'));
  w.GAME_GOLD_UNIT=1;
  w.modeSquadPanel=mode=>`<section data-mode-formation="${mode}"></section>`;
  const state = {daily:{date:'2026-12-07',adventure:{round:1,cleared:2,turn:4,crew:{},...day}},mats:{adventure_coin:1000},girls:{c01:{star:2,level:10}},squad:['c01']};
  const calls=[], notices=[];
  let refreshes=0;
  Object.assign(w,{SAVE:state,GIRLS:[{id:'c01',name:'测试伙伴',rarity:'SR',img:'portrait.webp'}],
    Store:{ready:()=>true,sessionEpoch:1,profile:{adventure_rules:rules},mutate:async(action,fields)=>{calls.push({action,fields});return null;},refresh:async()=>{refreshes++;return null;}},
    esc:value=>String(value).replaceAll('<','&lt;'),modeSquadIds:()=>state.squad,modeSquadUI:{selection:{},busy:false},adventureMemberAlive:id=>state.daily.adventure.crew[id]?.hp!==0,
    showModal:html=>{w.document.getElementById('modal-box').innerHTML=html;},closeModal:()=>{w.document.getElementById('modal-box').innerHTML='';},renderTopbar:()=>{},toast:msg=>notices.push(msg),requestAnimationFrame:()=>0});
  w.eval(fs.readFileSync(path.join(root,'frontend/js/shared/sunlit-art.js'),'utf8')+'\n'+source);w.renderAdventure();
  const click=selector=>w.document.querySelector(selector).click();
  return {dom,w,state,calls,click,notices,refreshes:()=>refreshes};
}
test('island details use the matched defense, current HP and shared preparation with a round trip',t=>{
  const defense={squad:['c01'],girls:{c01:{level:87,star:4}}};
  const {dom,w,click,calls}=fixture({route:[0,0,1,0],opponents:[{name:'演练队',rank:9,power:1,practice:true,defense},{name:'<b>晨星</b>',rank:8,power:3400,defense}],enemy:{c01:{hp:20,max_hp:50}}});
  t.after(()=>dom.window.close());
  const find=sel=>w.document.querySelector(sel);
  click('.adv-next');
  const detail=find('[data-isle-detail="2"]');
  assert.equal(detail.querySelector('header b').textContent,'<b>晨星</b>');
  assert.equal(detail.querySelector('header b b'),null);
  assert.match(detail.textContent,/排名 #8.*战力 3,400/);
  assert.match(detail.querySelector('.isle-guards').textContent,/测试伙伴Lv.87 · 40%/);
  assert.equal(detail.querySelector('progress').value,40);
  assert.match(detail.querySelector('.stage-reward-rail').textContent,/18–22/);
  click('[data-isle-detail] [data-adv=squad]');
  assert.ok(find('.stage-launch.is-preparing [data-mode-formation=adventure]'));
  click('[data-stage-confirm]');
  assert.ok(find('[data-isle-detail="2"] [data-adv=fight]'));
  w.closeModal();click('[data-adv=island][data-index="3"]');
  assert.match(find('[data-isle-detail]').textContent,/演练守军/);
  assert.equal(find('[data-isle-detail] progress'),null);
  assert.equal(find('[data-isle-detail] [data-adv=fight]'),null);
  assert.deepEqual(calls,[]);
});

test('a recovered adventure receipt can be opened after a retry',t=>{
  const {dom,w}=fixture(); t.after(()=>dom.window.close());
  w.showAdventureResult({adventure:{count:2},drops:['冒险币 +20']});
  assert.match(w.document.getElementById('modal-box').textContent,/扫荡完成 · 2 岛[\s\S]*冒险币 \+20/);
});

const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('a defeated or invalid party stays local until repaired, with a fallen member allowed beside a living reserve',async t=>{
  for(const problem of ['defeated','missing','duplicate','empty']){
    const {dom,w,state,calls,click,notices,refreshes}=fixture(); t.after(()=>dom.window.close());
    click('.adv-next');
    state.girls.c06={star:2,level:30};
    state.daily.adventure.crew.c01={hp:0,max_hp:20};
    if(problem==='missing')state.squad=['c06','missing'];
    if(problem==='duplicate')state.squad=['c06','c06'];
    if(problem==='empty')state.squad=[];
    click('[data-isle-detail] [data-adv=fight]'); await tick();
    assert.equal(calls.length,0); assert.equal(refreshes(),0);
    assert.match(notices.at(-1),/退场|编队|选择/);
    assert.ok(w.document.querySelector('[data-mode-formation=adventure]'));
    state.squad=['c01','c06'];
    click('[data-stage-confirm]'); click('.adv-map-actions [data-adv=fight]'); await tick();
    assert.equal(calls.length,1);assert.equal(calls[0].action,'adventure_fight');
    assert.equal(refreshes(),0,'a confirmed failure does not issue a redundant profile request');
  }
});

test('old map, result, reset and sweep controls cannot submit for a newer island, round, day or account',async t=>{
  for(const action of ['map','detail','result','reset','sweep','account']){
    const {dom,w,state,calls,click,notices,refreshes}=fixture(action==='sweep'?{round:2,first_clear:true}:{});
    t.after(()=>dom.window.close());
    const day=state.daily.adventure;
    let button='.adv-map-actions [data-adv=fight]';
    if(action==='detail'||action==='account'){click('.adv-next');button='[data-isle-detail] [data-adv=fight]';}
    if(action==='result'){
      w.showAdventureResult({adventure:{island:2,report:{win:true,rounds:1,alive_n:1,total_n:1}}});
      button='.adv-dialog [data-adv=fight]';
    }
    if(action==='reset'||action==='sweep'){
      click('[data-adv=confirm-'+action+']');button='[data-adv='+action+']';
    }
    if(action==='account')w.Store.sessionEpoch++;
    else if(action==='reset')state.daily.date='2026-12-08';
    else if(action==='sweep')day.first_clear=false;
    else {day.turn++;day.cleared++;}
    click(button);await tick();
    assert.equal(calls.length,0,action);assert.equal(refreshes(),0);assert.ok(notices.length);
    click('.adv-map-actions [data-adv=fight]');await tick();
    assert.equal(calls.length,1);
    assert.equal(calls[0].fields.choice,[state.daily.date,day.round,day.turn].join('/'));
  }
});

test('stale balance, exhausted stock and an empty selection never become a one-item purchase',async t=>{
  for(const reason of ['balance','stock','empty','date']){
    const {dom,w,state,calls,click,refreshes,notices}=fixture();t.after(()=>dom.window.close());
    const choose=()=>{click('.adv-purse');click('[data-adv=quote][data-offer=ink]');};
    choose();w.document.querySelector('#adventure-buy-count').value=reason==='empty'?'':'3';
    if(reason==='balance')state.mats.adventure_coin=36;
    if(reason==='stock')state.daily.adventure.bought={ink:3};
    if(reason==='date')state.daily.date='2026-12-08';
    click('[data-adv=buy]');await tick();
    assert.equal(calls.length,0);assert.equal(refreshes(),0);assert.ok(notices.length);
    state.daily.adventure.bought={};state.mats.adventure_coin=36;
    w.closeModal();choose();click('[data-adv=buy]');await tick();
    assert.equal(calls.length,1);assert.equal(calls[0].fields.choice,state.daily.date);
  }
});

test('a new account can act while the old request finishes, without unlocking the new request',async t=>{
  const {dom,w,calls,click}=fixture();t.after(()=>dom.window.close());
  w.Store.mutate=()=>new Promise(resolve=>calls.push(resolve));
  const fight=()=>click('.adv-map-actions [data-adv=fight]');
  fight();w.Store.sessionEpoch++;w.renderAdventure();fight();
  assert.equal(calls.length,2);
  calls[0](null);await tick();fight();assert.equal(calls.length,2);
  calls[1](null);await tick();fight();assert.equal(calls.length,3);calls[2](null);await tick();
});

test('adventure supply orders combine the remaining daily stock in one purchase',async t=>{
  const {dom,w,state,calls,click}=fixture({bought:{ink:1}});
  t.after(()=>dom.window.close());
  const before=JSON.stringify(state);
  click('.adv-purse');click('[data-adv="quote"][data-offer="ink"]');
  const field=w.document.getElementById('adventure-buy-count');
  assert.equal(field.options.length,2);
  assert.match(field.options[1].textContent,/16 件 · 72 冒险币/);
  field.value='2';click('[data-adv="buy"]');await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[{action:'adventure_buy',fields:{choice:'2026-12-07',item_id:'ink',count:2}}]);
  assert.equal(JSON.stringify(state),before);
});

test('adventure challenges use the server round/turn quote and do not grant local rewards',async()=>{
  const {dom,w,state,calls,click}=fixture();
  const before=JSON.stringify(state);
  click('.adv-map-actions [data-adv="fight"]');await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[{action:'adventure_fight',fields:{choice:'2026-12-07/1/4'}}]);
  assert.equal(JSON.stringify(state),before);
  assert.equal(w.document.querySelectorAll('.adv-island').length,15);
  dom.window.close();
});

test('an in-flight challenge rejects duplicate clicks and ignores a stale account response',async()=>{
  const {dom,w,state,calls,click}=fixture();let finish;
  w.Store.mutate=(action,fields)=>{calls.push({action,fields});return new Promise(resolve=>{finish=resolve;});};
  const before=JSON.stringify(state);
  click('.adv-map-actions [data-adv="fight"]');click('.adv-map-actions [data-adv="fight"]');
  assert.equal(calls.length,1);
  w.Store.sessionEpoch++;
  finish({adventure:{count:13},drops:['不应展示的旧会话奖励']});await tick();
  assert.equal(w.document.getElementById('modal-box').textContent,'');
  assert.equal(JSON.stringify(state),before);
  dom.window.close();
});

test('sweep and reset remain conditional on the authoritative daily state',()=>{
  const {dom,w,state}=fixture({round:1,cleared:15,first_clear:true});
  assert.ok(w.document.querySelector('.adv-map-actions [data-adv="confirm-reset"]'));
  assert.equal(w.document.querySelector('[data-adv="confirm-sweep"]'),null);
  state.daily.adventure={round:2,cleared:0,turn:0,first_clear:false,crew:{}};w.renderAdventure();
  assert.equal(w.document.querySelector('[data-adv="confirm-sweep"]'),null);
  state.daily.adventure.first_clear=true;w.renderAdventure();
  assert.ok(w.document.querySelector('[data-adv="confirm-sweep"]'));
  state.daily.adventure.cleared=15;w.renderAdventure();
  assert.equal(w.document.querySelector('[data-adv="confirm-reset"]'),null);
  assert.equal(w.document.querySelector('.adv-map-actions .adv-primary').disabled,true);
  dom.window.close();
});
