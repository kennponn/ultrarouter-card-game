const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
function calendarFixture(t,day='2026-12-16') {
  const dom = new JSDOM('<body><button data-home-checkin><i data-checkin-badge></i></button><div id="modal-mask"></div></body>', {runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w = dom.window, d = w.document, calls = [];
  w.SAVE = {daily:{date:day,gold_spent:1045},festival:{day:2},checkins:{}};
  w.Store = {ready:()=>true,sessionEpoch:7,serverNow:()=>Date.parse(day+'T08:00:00+08:00'),refresh:async()=>null};
  Object.assign(w,{battleRunning:false,requireGame:()=>w.Store.ready(),itemRewards:items=>JSON.stringify(items),
    showModal:html=>{d.getElementById('modal-mask').innerHTML=html;},renderTopbar:()=>w.renderCheckinBadge()});
  w.eval(read('frontend/js/shared/reward-chests.js')+'\n'+read('frontend/js/features/activities/calendar.js'));
  w.Store.mutate=(action,fields)=>new Promise(resolve=>calls.push({action,fields:JSON.parse(JSON.stringify(fields)),resolve}));
  w.openCheckinCalendar();
  return {w,d,calls};
}

test('check-in history displays only the rewards received on the selected day', t=>{
  const {w,d}=calendarFixture(t);
  const panel=d.querySelector('#checkin-calendar');
  w.SAVE.mailbox={redeemed:{'limited:star_pass_unique':true}};
  w.renderCheckinCalendar(panel);
  assert.doesNotMatch(panel.textContent,/曜星核|stellar_core/);
  assert.match(panel.textContent,/90级专属突破礼包 ×1 · 星锻矿 ×100/);
  const today={gold:1100,gear_material_box:160,gem_xp_3:110,chip_xp_3:110,curio_xp_3:110,stellar_core:15,astral_treatise:55,potential_xp_2:33,
    gem_choice_chest_stellar:5,chip_choice_chest_origin:5,curio_choice_chest_apocalypse:5,
    season_ssr_choice:11,season_sr_choice:22,season_s_choice:22};
  w.SAVE.checkins={'2026-12-16':today,'2026-12-15':{gold:1000,gear_material_box:1}};
  w.renderCheckinCalendar(panel);
  const detail=()=>panel.querySelector('[data-checkin-detail]').textContent;
  assert.equal(detail(),'今日已领'+JSON.stringify(today));
  assert.doesNotMatch(panel.textContent,/90级专属突破礼包/,'legacy receipts only show the original rewards');
  panel.querySelector('[data-checkin-day="2026-12-15"]').click();
  assert.equal(detail(),'15 日已领'+JSON.stringify(w.SAVE.checkins['2026-12-15']));
});

test('streak rewards use the daily preview before claiming and the recorded total afterwards', t=>{
  const {w,d}=calendarFixture(t,'2028-03-01');
  const panel=d.querySelector('#checkin-calendar');
  const gold=()=>panel.querySelector('.checkin-gold strong').textContent;
  const streak=()=>panel.querySelector('.checkin-streak').textContent;
  assert.match(streak(),/1 天.*断签重计/);
  assert.equal(panel.querySelector('.checkin-pass'),null);
  w.SAVE.mailbox={redeemed:{'limited:star_pass_unique':true}};
  w.SAVE.checkin_streak=1;
  w.SAVE.daily.checkin_bonus=25;
  w.renderCheckinCalendar(panel);
  assert.match(panel.querySelector('.checkin-pass').textContent,/各 6 个.*连签 \+1/);
  w.SAVE.checkin_streak=99;
  w.SAVE.daily.checkin_bonus=658;
  w.renderCheckinCalendar(panel);
  assert.equal(gold(),'1,658');
  assert.match(panel.querySelector('.checkin-pass').textContent,/各 9 个/);
  assert.match(streak(),/100 天.*658 金币/);
  assert.match(panel.querySelector('header').textContent,/本月已签 0 天/);
  w.SAVE.checkin_streak=100;
  w.SAVE.checkins['2028-03-01']={gold:1658,forge_ore:7};
  w.renderCheckinBadge();
  assert.equal(gold(),'1,658');
  assert.match(streak(),/已连签 100 天.*658 金币/);
  assert.match(panel.querySelector('header').textContent,/本月已签 1 天/);
});

test('monthly chests send only the server date and wait for a single accepted receipt', async t=>{
  const {w,d,calls}=calendarFixture(t);
  const cell=()=>d.querySelector('[aria-current="date"]');
  assert.equal(d.querySelectorAll('[data-checkin-day]').length,31);
  assert.equal(d.querySelectorAll('[data-checkin-day]:enabled').length,1);
  assert.equal(d.querySelector('.checkin-gold strong').textContent,'1,000');
  assert.equal(d.querySelectorAll('[data-state="missed"]:disabled').length,15);
  assert.match(d.querySelector('[data-checkin-detail]').textContent,/10%.*暴击.*翻倍/);
  assert.match(d.querySelector('.rebate-banner').textContent,/1,045.*522/);
  const claim=()=>d.querySelector('[data-checkin-claim]');
  claim().click();cell().click();claim().click();
  assert.equal(claim().disabled,true);
  assert.equal(calls.length,1);assert.equal(calls[0].action,'checkin_claim');
  assert.deepEqual(calls[0].fields,{item_id:'2026-12-16'});
  assert.equal(cell().dataset.state,'ready');assert.equal(cell().disabled,true);
  assert.deepEqual(w.SAVE.checkins,{});
  w.SAVE.checkins['2026-12-16']={gold:1000,chip_xp_1:5};
  calls[0].resolve({save:w.SAVE});await new Promise(setImmediate);
  assert.equal(cell().dataset.state,'claimed');assert.match(cell().textContent,/✓/);
  assert.equal(d.querySelector('[data-checkin-badge]').hidden,true);
  assert.equal(claim().disabled,true);
  assert.equal(cell().getAttribute('aria-pressed'),'true');
  cell().click();assert.equal(calls.length,1);
  assert.match(d.querySelector('[data-checkin-detail]').textContent,/chip_xp_1/);
});

test('a received chest and older gold totals come from the recorded date', t=>{
  const {w,d,calls}=calendarFixture(t);
  w.SAVE.checkins={'2026-12-15':{gold:200,forge_ore:5},'2026-12-16':{gold:1000,chip_xp_1:6,chip_choice_chest_origin:1}};
  w.renderCheckinBadge();
  const detail=()=>d.querySelector('[data-checkin-detail]').textContent;
  assert.match(detail(),/chip_choice_chest_origin/);
  d.querySelector('[data-checkin-day="2026-12-15"]').click();
  assert.match(detail(),/200/);
  assert.doesNotMatch(detail(),/chip_choice_chest_origin/);
  assert.equal(d.querySelector('.checkin-gold strong').textContent,'1,000');
  d.querySelector('[aria-current="date"]').click();
  assert.match(detail(),/chip_choice_chest_origin/);
  assert.equal(calls.length,0);
});

test('account changes discard late check-in results and a stale month never sends the old date',async t=>{
  const {w,d,calls}=calendarFixture(t,'2028-02-29');
  assert.equal(d.querySelectorAll('[data-checkin-day]').length,29);
  d.querySelector('[aria-current="date"]').click();
  w.Store.sessionEpoch++;calls[0].resolve({drops:['旧账号']});await new Promise(setImmediate);
  assert.doesNotMatch(d.getElementById('modal-mask').textContent,/已签到|旧账号/);
  w.Store.serverNow=()=>Date.parse('2028-02-29T16:00:00Z');
  await w.openCheckinCalendar();assert.equal(d.querySelector('[data-checkin-day]'),null);
  w.Store.refresh=async()=>{w.SAVE={daily:{date:'2028-03-01'},festival:{day:2}};};
  d.querySelector('[data-checkin-sync]').click();await new Promise(setImmediate);
  assert.equal(d.querySelector('[aria-current="date"]').dataset.checkinDay,'2028-03-01');
  assert.equal(calls.length,1);
});

test('a rejected claim does not mark a chest, and a previous day opens its existing receipt only',async t=>{
  const {w,d,calls}=calendarFixture(t);
  w.SAVE.checkins['2026-12-15']={gold:200,forge_ore:5};
  d.querySelector('[aria-current="date"]').click();
  calls[0].resolve(null);await new Promise(setImmediate);
  assert.equal(d.querySelector('[aria-current="date"]').disabled,false);
  assert.equal(d.querySelector('[data-checkin-claim]').disabled,false);
  d.querySelector('[data-checkin-day="2026-12-15"]').click();
  assert.match(d.querySelector('[data-checkin-detail]').textContent,/forge_ore/);
  assert.equal(calls.length,1);
});
