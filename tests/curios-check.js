const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const {scriptPath}=require('./helpers/game-source.cjs');
const plain=v=>JSON.parse(JSON.stringify(v));
function setup(t){
  const dom=new JSDOM('<main id="pane"></main>',{runScripts:'outside-only'});t.after(()=>dom.window.close());
  const profile=Object.fromEntries(['cultivation','equipment','artifact_grades','gems','curios','items'].map(k=>[k,JSON.parse(fs.readFileSync(`backend/model/catalogs/gacha_${k}.json`,'utf8'))]));
  const save={girls:{c01:{star:6,level:60,carry:'old_carry',carry_xp:726}},squad:['c01'],curio_inventory:{},gem_inventory:{},chip_inventory:{},mats:{curio_stub:10000},token:10000},calls=[],confirmations=[];
  dom.window.Store={profile,sessionEpoch:1,ready:()=>true,mutate:async(action,fields)=>{calls.push([action,plain(fields)]);return null;}};
  dom.window.workshopConfirm=msg=>{confirmations.push(msg);return true;};
  dom.window.eval(['data','atelier','workshop','gems','curios','reform'].map(n=>fs.readFileSync(scriptPath(n),'utf8')).join('\n;')+`\nfunction esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;')}function toast(){};window.api={curioKey,curioIdentity,curioBonuses,curioWorkshopPanel,curioAction,curioRankCost,artifactFeedOptions,artifactRankSelection,openArtifactRankPicker,closeArtifactRankPicker,workshopTabKeys,setup(s,v){SAVE=s;workshopView=v}};`);
  const api=dom.window.api,view={id:'c01',tab:'curios',slot:1,epoch:1};api.setup(save,view);
  const key=(template='01',quality='white',extra={})=>{const grade=profile.curios.qualities.findIndex(q=>q.id===quality),directed=profile.curios.templates[template].directed,modules=Object.keys(profile.curios.conversion).filter(k=>!directed.includes(k)).slice(0,Math.max(0,profile.curios.qualities[grade].lines-2));return api.curioKey({template,quality,level:1,rank:1,xp:0,modules,candidates:[],...extra});};
  save.girls.c01.curio=key();
  const paint=()=>{dom.window.document.querySelector('#pane').innerHTML=api.curioWorkshopPanel(view);};paint();
  return {dom,document:dom.window.document,api,save,view,profile,calls,confirmations,key,paint};
}
test('curio catalog covers twenty templates, quality ceilings and actual awakening descriptions',t=>{
  const f=setup(t),r=f.profile.curios;
  assert.equal(Object.keys(r.templates).length,20);assert.equal(r.qualities.length,10);
  for(const [id,template] of Object.entries(r.templates))for(const q of r.qualities){
    const item=f.api.curioIdentity(f.key(id,q.id));assert.equal(!!item,!(template.annex&&q.id==='apocalypse'));
    assert.ok(template.effects.length>=2);assert.ok(template.effects.every(e=>e.tier>6&&(!template.annex||e.tier<=8)));
  }
  assert.equal(r.qualities.reduce((sum,q)=>sum+q.weight,0),10000);
  assert.equal(Object.values(r.draw_stones).reduce((a,b)=>a+b),2000);
  assert.ok(f.document.body.textContent.includes('星辉解锁'));
});
test('independent curio tab appears only with server rules and preserves the carry record',t=>{
  const f=setup(t),before=plain(f.save.girls.c01);assert.ok(f.api.workshopTabKeys().includes('curios'));
  assert.match(f.document.body.textContent,/每卡一件/);assert.equal(f.document.querySelectorAll('[data-curio-action="remove"]').length,1);
  assert.deepEqual(plain(f.save.girls.c01),before);delete f.profile.curios;assert.ok(!f.api.workshopTabKeys().includes('curios'));
});
test('feeding lists only curios and their stones, never gems or chips',async t=>{
  const f=setup(t),other=f.key('06','red',{level:150,rank:60});f.save.curio_inventory[other]=1;
  f.save.gem_inventory['ruby']=10;f.save.chip_inventory['edge_1']=10;f.save.mats.gem_xp_1=10;f.save.mats.chip_xp_1=10;f.save.mats.curio_xp_2=2;f.paint();
  const options=plain(f.api.artifactFeedOptions('curios'));assert.ok(options.some(o=>o.id===other&&o.xp>6400));assert.ok(options.every(o=>o.id.startsWith('curio_xp_')||o.id.startsWith('c2:')));
  f.document.querySelector('[data-curio-feed]').value=other;await f.api.curioAction('feed');
  assert.deepEqual(f.calls,[['curio_feed',{girl_id:'c01',item_id:f.save.girls.c01.curio,materials:{[other]:1}}]]);assert.match(f.confirmations[0],/Lv.150 \/ 60阶/);assert.match(f.confirmations[0],/投入经验的7%/);
  f.calls.length=0;f.document.querySelector('[data-curio-feed]').value='chip_xp_1';await f.api.curioAction('feed');assert.equal(f.calls.length,0);
});
test('curio rank socket is empty, filters exact template and quality, and accepts trained copies',async t=>{
  const f=setup(t);f.api.openArtifactRankPicker();assert.equal(f.document.querySelector('.rank-material-empty').textContent,'暂时没有');f.api.closeArtifactRankPicker();
  const same=f.key('01','white',{level:150,rank:60});f.save.curio_inventory={[same]:1,[f.key('02')]:8,[f.key('01','green')]:8};f.paint();const before=plain(f.save);
  assert.equal(f.document.querySelector('[data-curio-rank]').disabled,true);f.api.openArtifactRankPicker();
  const candidates=f.document.querySelectorAll('[data-rank-pick]');assert.equal(candidates.length,1);candidates[0].click();f.document.querySelector('[data-rank-apply]').click();
  assert.equal(f.document.querySelector('[data-curio-rank]').disabled,false);assert.deepEqual(plain(f.save),before);assert.equal(f.calls.length,0);
  await f.api.curioAction('rank');assert.deepEqual(f.calls,[['curio_rank',{girl_id:'c01',item_id:before.girls.c01.curio,materials:{[same]:1}}]]);
});
test('cancel and stale target/session/stock cannot commit a curio rank material',async t=>{
  const f=setup(t),copy=f.key('01','white',{level:80});f.save.curio_inventory[copy]=1;f.paint();
  f.api.openArtifactRankPicker();f.document.querySelector('[data-rank-pick]').click();f.document.querySelector('[data-rank-close]').click();await f.api.curioAction('rank');assert.equal(f.calls.length,0);
  f.api.openArtifactRankPicker();f.document.querySelector('[data-rank-pick]').click();f.save.curio_inventory[copy]=0;f.document.querySelector('[data-rank-apply]').click();assert.equal(f.document.querySelector('[data-rank-apply]').disabled,true);f.api.closeArtifactRankPicker();
  f.save.curio_inventory[copy]=1;f.api.openArtifactRankPicker();f.document.querySelector('[data-rank-pick]').click();f.dom.window.Store.sessionEpoch++;f.document.querySelector('[data-rank-apply]').click();assert.equal(f.document.querySelector('dialog'),null);assert.equal(f.calls.length,0);
});
test('unselected modules provide no bonus and persistent candidates produce only choice intents',async t=>{
  const f=setup(t),key=f.key('06','red',{level:150,modules:['_'],pending:1,candidates:['hp','def','spd']});f.save.girls.c01.curio=key;f.paint();const i=f.api.curioIdentity(key),bonus=plain(f.api.curioBonuses(i).bonus);
  assert.deepEqual(Object.keys(bonus).sort(),['atk','cr']);assert.equal(f.document.querySelectorAll('[data-curio-action="choose"]').length,3);
  const before=plain(f.save);f.paint();assert.deepEqual(plain(f.save),before);await f.api.curioAction('choose','def',1);assert.deepEqual(f.calls,[['curio_choose',{girl_id:'c01',item_id:key,count:1,choice:'def'}]]);
  await f.api.curioAction('reforge','',1);assert.equal(f.calls.length,1);
});
test('black wax open items cannot be removed or replaced and bound items reject a different card',async t=>{
  const f=setup(t);f.save.girls.c01.curio=f.key('10','stellar',{open:true,bound:'c01'});const selected=f.key('06');f.save.curio_inventory[selected]=1;f.view.curioChoice=selected;f.paint();
  assert.equal(f.document.querySelector('[data-curio-action="remove"]').disabled,true);assert.equal(f.document.querySelector('[data-curio-action="equip"]').disabled,true);await f.api.curioAction('remove');await f.api.curioAction('equip');assert.equal(f.calls.length,0);
  await f.api.curioAction('reseal');assert.equal(f.calls[0][0],'curio_reseal');
});
test('ascension requires explicitly chosen red copies and submits their exact trained identities',async t=>{
  const f=setup(t),target=f.key('06','red',{level:150,rank:15}),copy=f.key('06','red',{level:75,rank:40});f.save.girls.c01.curio=target;f.save.curio_inventory[copy]=2;f.paint();
  await f.api.curioAction('ascend');assert.equal(f.calls.length,0);
  f.document.querySelector('[data-curio-ascend]').value='2';await f.api.curioAction('ascend');assert.deepEqual(f.calls,[['curio_ascend',{girl_id:'c01',item_id:target,materials:{[copy]:2}}]]);
});
test('draw uses automatic payment, a random pool and exact batch, checks balance and prevents duplicate in-flight requests',async t=>{
  const f=setup(t);assert.equal(f.document.querySelector('[data-curio-board]'),null);
  let finish;f.dom.window.Store.mutate=(a,b)=>{f.calls.push([a,plain(b)]);return new Promise(r=>finish=r);};
  const pending=f.api.curioAction('draw','',10);await f.api.curioAction('draw','',10);assert.deepEqual(f.calls,[['curio_draw',{choice:'all',item_id:'auto',count:10}]]);finish(null);await pending;
  f.save.token=0;await f.api.curioAction('draw','',1);assert.equal(f.calls.length,1);
});
test('malformed keys and impossible candidate selections fail parsing',t=>{
  const f=setup(t);for(const key of [f.key('01','white',{level:0}),f.key('01','white',{level:150,xp:1}),f.key('01','white',{open:true}),f.key('06','red',{modules:['_']}),f.key('06','red',{pending:1,candidates:['atk','hp','def']}),f.key('06','red',{pending:1,candidates:['hp','hp','def']})])assert.equal(f.api.curioIdentity(key),null,key);
});
test('handover sends one explicit target and leaves both cards unchanged until the server responds',async t=>{
  const f=setup(t);f.save.girls.c02={star:1,level:1,carry:'old_other'};f.save.girls.c01.curio=f.key('08','stellar',{bound:'c01'});f.paint();
  assert.ok(f.document.querySelector('[data-curio-handover]'));f.document.querySelector('[data-curio-handover]').value='c02';const before=plain(f.save);
  await f.api.curioAction('handover');assert.deepEqual(f.calls,[['curio_handover',{girl_id:'c01',item_id:before.girls.c01.curio,choice:'c02'}]]);assert.deepEqual(plain(f.save),before);
});
test('curio pending requests do not block a new account or clear its active request',async t=>{
  const f=setup(t),pending=[];f.dom.window.Store.mutate=(a,b)=>{f.calls.push([a,plain(b)]);return new Promise(done=>pending.push(done));};
  const old=f.api.curioAction('draw','',1);await f.api.curioAction('draw','',1);assert.equal(f.calls.length,1);
  f.dom.window.Store.sessionEpoch=2;const nextView={...f.view,epoch:2};f.api.setup(f.save,nextView);f.document.querySelector('#pane').innerHTML=f.api.curioWorkshopPanel(nextView);
  const current=f.api.curioAction('draw','',1);assert.equal(f.calls.length,2);
  pending[0]({drops:['old-account']});await old;await f.api.curioAction('draw','',1);assert.equal(f.calls.length,2);assert.equal(nextView.curioLoot,undefined);
  pending[1](null);await current;
});
test('S1 curio auto-fill ascension, batch salvage and handover pills submit exact intents',async t=>{
  const f=setup(t),target=f.key('06','red',{level:150,rank:15}),copyA=f.key('06','red',{level:1,rank:1}),copyB=f.key('06','red',{level:20,rank:5});
  f.save.girls.c01.curio=target;f.save.curio_inventory={[copyA]:1,[copyB]:3};f.view.curioChoice=copyB;
  f.dom.window.paintWorkshop=()=>f.paint();f.paint();
  f.dom.window.autoFillCurioAscend(2);
  await f.api.curioAction('ascend');
  assert.deepEqual(f.calls.at(-1),['curio_ascend',{girl_id:'c01',item_id:target,materials:{[copyA]:1,[copyB]:1}}]);
  f.dom.window.setCurioSalvageCount(3,20,0,3);
  const before=plain(f.save);
  await f.api.curioAction('salvage');
  assert.deepEqual(f.calls.at(-1),['curio_salvage',{item_id:copyB,count:3}]);
  assert.deepEqual(plain(f.save),before);
});
