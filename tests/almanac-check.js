const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const {JSDOM}=require('jsdom');
const read=p=>fs.readFileSync(p,'utf8');
const catalog=k=>JSON.parse(read('backend/model/catalogs/gacha_'+k+'.json'));
function screen(t,paired=false){
 const dom=new JSDOM(read('index.html'),{url:'https://game.test/',runScripts:'outside-only',pretendToBeVisual:true});
 t.after(()=>dom.window.close());
 const w=dom.window,d=w.document,calls=[];
 w.matchMedia=()=>({matches:false,addEventListener(){}});
 w.eval(JSON.parse(read('frontend/manifest.json')).scripts.filter(p=>!p.endsWith('/main.js')).map(read).join('\n;\n')+'\nrequireGame=()=>true;renderTopbar=()=>{};window.pierTest={Store,renderAlmanac,openChoiceChest,clearAlmanac,set(s){SAVE=s}};');
 const api=w.pierTest,store=api.Store;
 store.profile=Object.fromEntries(['items','almanac','gems','chips_v4','curios','cultivation','equipment','artifact_grades','training'].map(k=>[k,catalog(k)]));
 if(!paired)store.profile.almanac=store.profile.almanac.map(row=>row.slice(0,1));
 const a={xp:3980,day:'2027-01-22',month:'2027-01',end:Date.UTC(2027,0,31,16),duty:50,free:{sail:true,books:true,gear:true},pages:[{tasks:{},done:0,solved:false}],claimed:paired?[38,38,40]:[38],wish:'c28'};
 const s={almanac:a,girls:{c04:{star:3}},mats:{season_harbor_ssr:1,season_sr_choice:1},squad:['c04'],daily:{date:a.day},progression:{}};
 api.set(s);store.serverNow=()=>a.end-864000000;store.ready=()=>true;store.sessionEpoch=1;
 store.mutate=async(action,params)=>{calls.push([action,JSON.parse(JSON.stringify(params))]);return null};
 d.body.dataset.page='page-almanac';api.renderAlmanac();
 const click=k=>d.querySelector('[data-pier="'+k+'"]').click();
 return {api,d,a,s,calls,store,click};
}
test('monthly view scopes rewards and waits for server inventory',async t=>{
 const {d,a,click,calls}=screen(t);
 assert.equal(d.querySelectorAll('.pier-cell').length,5);
 assert.equal(d.querySelectorAll('.pier-seal,.pier-lanes').length,0);
 assert.match(d.querySelector('.pier-caption').textContent,/绛紫芯片/);
 assert.match(d.querySelector('.pier-shell footer').textContent,/130/);
 click('claim');click('claim');assert.deepEqual(calls,[['almanac_claim',{item_id:'2027-01'}]]);assert.deepEqual(a.claimed,[38]);
 await new Promise(resolve=>setImmediate(resolve));click('daily');click('task:practice');
 assert.deepEqual(calls[1],['almanac_trial',{item_id:'2027-01',count:0,choice:'c28'}]);
});
test('trials open the selected allied totals without a replay',async t=>{
 const {d,click,store}=screen(t);
 const fight=damage=>({win:true,rounds:2,stats:{cards:[
  [{name:'甲',damage,taken:5,healing:7}], [{name:'乙',damage:5,taken:damage-3,absorbed:3}]
 ]}});
 store.mutate=async()=>({practice:[fight(40),fight(92)]});
 click('daily');click('task:practice');await new Promise(resolve=>setImmediate(resolve));
 assert.equal(d.querySelectorAll('.pier-record section').length,2);
 assert.doesNotMatch(d.querySelector('.pier-record').textContent,/观看战斗/);
 assert.match(d.querySelector('.pier-record').textContent,/扛伤 5/);
 click('stats:1');
 const panel=d.querySelector('#modal-mask .battle-totals');
 assert.ok(panel.open);
 assert.deepEqual([...panel.querySelectorAll('.bt-damage output')].map(el=>el.textContent),['92']);
 assert.deepEqual([...panel.querySelectorAll('.bt-absorbed output')].map(el=>el.textContent),['0']);
 assert.equal(d.body.dataset.page,'page-almanac');
});
test('star pass milestone previews keep both curio choices and show the gold pouches',t=>{
 const {d,click}=screen(t,true);
 for(const level of [25,45]){
  click('center:'+level);
  const label=d.querySelector('[data-pier="loot:'+level+':1"]').getAttribute('aria-label');
  assert.match(label,/金币袋 ×1/);
  assert.match(label,/金币 ×20000/);
 }
 click('center:35');click('loot:35:1');
 for(const id of ['season_sr_choice','curio_choice_chest_red','curio_choice_chest_apocalypse']){
  assert.ok(d.querySelector('.pier-dialog [data-pier="box:'+id+':35"]'),id);
 }
});
test('account change clears previous track and preview',t=>{
 const {api,d,click}=screen(t,true);
 assert.equal(d.querySelectorAll('.pier-cell').length,10);assert.equal(d.querySelectorAll('.pier-seal').length,5);
 click('loot:40:1');assert.ok(d.querySelector('.pier-dialog'));
 api.clearAlmanac();assert.equal(d.querySelector('#page-almanac').childElementCount,0);assert.ok(d.getElementById('modal-mask').classList.contains('hidden'));
});
test('new month resets navigation and stale reward previews',t=>{
 const {api,d,a,click}=screen(t);
 click('center:55');click('loot:55:0');
 assert.match(d.querySelector('.pier-dialog .item-token').getAttribute('aria-label'),/绛紫奇物/);
 Object.assign(a,{xp:0,month:'2027-02',day:'2027-02-01',claimed:[0],free:{},duty:0});
 api.renderAlmanac();
 assert.equal(d.querySelector('.pier-col.chosen .pier-level').textContent,'1');
 assert.ok(d.getElementById('modal-mask').classList.contains('hidden'));
 assert.equal(d.querySelectorAll('.pier-cell.ready').length,0);
});
test('trial crossing level forty keeps the newly unlocked box selected',async t=>{
 const {d,a,click,store}=screen(t);
 store.mutate=async()=>{a.xp=4010;return {practice:[],drops:['航季经验 +30']}};
 click('daily');click('task:practice');await new Promise(resolve=>setImmediate(resolve));
 click('reward');assert.equal(d.querySelector('.pier-col.chosen .pier-level').textContent,'40');
 assert.match(d.querySelector('.pier-caption').textContent,/绛紫芯片/);
});
test('a changed card requires a new confirmation after refresh',async t=>{
 const {api,d,s,store,calls}=screen(t);
 api.openChoiceChest('season_sr_choice');
 const first=d.querySelector('[data-choice-chest-option]'),id=first.dataset.choiceChestOption;
 store.refresh=async()=>{s.girls[id]={star:3}};
 first.click();d.querySelector('[data-choice-chest-confirm]').click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(d.querySelector('.choice-chest-footer').textContent,/碎片 ×15/);
 assert.equal(calls.length,1);assert.equal(calls[0][1].enabled,false);
 d.querySelector('[data-choice-chest-confirm]').click();assert.equal(calls[1][1].enabled,true);
});
test('wish requires second confirmation and describes duplicate shards',t=>{
 const {d,click,calls,store}=screen(t);store.refresh=async()=>{};click('wish');assert.equal(d.querySelectorAll('.pier-gallery button').length,4);
 click('select:c04');assert.match(d.querySelector('.pier-wish section').textContent,/碎片 ×80/);click('choose');assert.deepEqual(calls,[]);
 click('accept:c04:1');assert.deepEqual(calls,[['choice_chest_open',{item_id:'season_harbor_ssr',choice:'c04',enabled:true}]]);
});
test('universal boxes keep separate pools and show configured duplicate yield',t=>{
 const {api,d,s,calls}=screen(t);const girls=catalog('catalog').GIRLS;
 for(const rank of ['S','SSR','SR']){
  const id='season_'+rank.toLowerCase()+'_choice';api.openChoiceChest(id);
  assert.deepEqual([...d.querySelectorAll('[data-choice-chest-option]')].map(b=>b.dataset.choiceChestOption),girls.filter(g=>g.rarity===rank&&(rank!=='SSR'||!g.sources.includes('world'))).map(g=>g.id));
 }
 const first=d.querySelector('[data-choice-chest-option]'),id=first.dataset.choiceChestOption;s.girls[id]={star:2};first.click();
 assert.match(d.querySelector('.choice-chest-footer').textContent,/碎片 ×15/);
 d.querySelector('[data-choice-chest-confirm]').click();assert.deepEqual(calls,[['choice_chest_open',{item_id:'season_sr_choice',choice:id,enabled:true}]]);
});
