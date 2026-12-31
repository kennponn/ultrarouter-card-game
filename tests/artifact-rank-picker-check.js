const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const {scriptPath}=require('./helpers/game-source.cjs');
const plain=x=>JSON.parse(JSON.stringify(x));
function setup(t,tab='chips',v4=false){
  const dom=new JSDOM('<main id="pane"></main>',{runScripts:'outside-only'});t.after(()=>dom.window.close());
  const profile=Object.fromEntries(['cultivation','equipment','artifact_grades','items','gems','chips_v4'].map(k=>[k,JSON.parse(fs.readFileSync(`backend/model/catalogs/gacha_${k}.json`,'utf8'))]));
  profile.chips_v4.enabled=v4;
  const save={girls:{c01:{star:6,level:60,sockets:2,gems:[],chips:['edge_1~red!20.3.6']}},gem_inventory:{},chip_inventory:{},mats:{},daily:{date:'2026-12-06',artifact_free:{}}};
  const calls=[],confirmations=[];dom.window.Store={profile,sessionEpoch:1,ready:()=>true,mutate:async(action,fields)=>{calls.push([action,plain(fields)]);return null;}};
  dom.window.window.workshopConfirm=s=>{confirmations.push(s);return true;};
  dom.window.eval(['data','atelier','workshop','gems','chips-v4','reform'].map(n=>fs.readFileSync(scriptPath(n),'utf8')).join('\n;')+`\nwindow.pickerTest={artifactIdentity,artifactProgressKey,artifactFeedOptions,gemTemplate,gemKey,chipTemplate,chipKey,chipAction,chipWorkshopPanel,artifactRankPicker,artifactRankSelection,openArtifactRankPicker,applyArtifactRankMaterials,closeArtifactRankPicker,activeArtifactRankPicker,workshopSlotAction,gemAction,workshopSlotControls,workshopSlotInfo,setup(save,view){SAVE=save;workshopView=view},setView(view){workshopView=view}};function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;')}function toast(){}`);
  const api=dom.window.pickerTest,view={id:'c01',tab,slot:1,epoch:1};api.setup(save,view);
  if(tab==='gems'){save.girls.c01.gems=[api.gemKey({...api.gemTemplate('ruby','red'),rank:3})];}
  if(v4)save.girls.c01.chips=[api.chipKey({...api.chipTemplate('edge','red',1),level:150,rank:59})];
  const target=save.girls.c01[tab][0],item=api.artifactIdentity(target),pane=dom.window.document.querySelector('#pane');
  pane.innerHTML=api.artifactRankPicker(tab,item,2)+`<button ${tab==='gems'?'data-gem-rank':v4?'data-chip-rank':'data-workshop-action="chip_rank"'} disabled>升阶</button>`;
  pane.querySelector('[data-rank-open]').onclick=api.openArtifactRankPicker;
  return {dom,document:dom.window.document,api,save,view,target,item,calls,confirmations,open(){pane.querySelector('[data-rank-open]').click();return pane.querySelector('dialog');}};
}
test('rank socket opens an empty picker with the exact empty-state text',t=>{
  const f=setup(t);const before=plain(f.save),slot=f.document.querySelector('[data-rank-open]');
  assert.equal(slot.disabled,false);assert.match(slot.textContent,/0 \/ 2/);
  const dialog=f.open();assert.ok(dialog.hasAttribute('open'));assert.equal(dialog.querySelector('.rank-material-empty').textContent,'暂时没有');
  assert.equal(dialog.querySelectorAll('[data-artifact-rank-material]').length,0);
  dialog.querySelector('[data-rank-close]').click();assert.equal(f.document.querySelector('dialog'),null);
  assert.equal(f.document.activeElement,slot);assert.deepEqual(plain(f.save),before);assert.deepEqual(f.calls,[]);
});
test('chip picker filters same name, quality and slot, retaining trained copies',async t=>{
  const f=setup(t),trained='edge_1~red!150.60',blank='edge_1~red';
  f.save.chip_inventory={[trained]:1,[blank]:1,'edge_2~red':5,'edge_1~gold':5,'tempo_1~red':5,'ruby~red':5};
  const before=plain(f.save),dialog=f.open(),inputs=[...dialog.querySelectorAll('[data-artifact-rank-material]')];
  assert.deepEqual(inputs.map(i=>i.dataset.artifactRankMaterial),[blank,trained]);assert.ok(inputs.every(i=>i.value==='0'));
  dialog.querySelector('[data-rank-pick="0"]').click();dialog.querySelector('[data-rank-pick="1"]').click();
  assert.match(dialog.querySelector('output').textContent,/已选 2 \/ 2/);dialog.querySelector('[data-rank-apply]').click();
  assert.equal(f.document.querySelector('dialog'),null);assert.match(f.document.querySelector('[data-rank-open]').textContent,/Lv.150 \/ 60阶/);
  assert.equal(f.document.querySelector('[data-workshop-action]').disabled,false);assert.equal(f.calls.length,0);
  await f.api.workshopSlotAction('chip_rank');assert.deepEqual(f.calls,[['chip_rank',{girl_id:'c01',count:1,item_id:f.target,materials:{[blank]:1,[trained]:1}}]]);
  assert.deepEqual(plain(f.save),before);assert.match(f.confirmations[0],/Lv.150 \/ 60阶/);
});
test('gem picker excludes other tendencies and accepts any level/rank of the same gem',async t=>{
  const f=setup(t,'gems'),gem=(family,quality,extra={})=>f.api.gemKey({...f.api.gemTemplate(family,quality),...extra});
  const trained=gem('ruby','red',{level:150,rank:60});
  f.save.gem_inventory={[trained]:2,[gem('ruby','red',{tendency:'keen'})]:9,[gem('jade','red')]:9,[gem('ruby','gold')]:9};
  const dialog=f.open();assert.equal(dialog.querySelectorAll('[data-artifact-rank-material]').length,1);
  dialog.querySelector('[data-rank-pick]').click();dialog.querySelector('[data-rank-apply]').click();
  assert.equal(f.document.querySelector('[data-gem-rank]').disabled,false);await f.api.gemAction('rank');
  assert.deepEqual(f.calls,[['gem2_rank',{girl_id:'c01',count:1,item_id:f.target,materials:{[trained]:2}}]]);
});
test('closing cancels draft edits; clear and partial choices cannot promote',async t=>{
  const f=setup(t);f.save.chip_inventory['edge_1~red']=3;
  let dialog=f.open();dialog.querySelector('[data-rank-pick]').click();dialog.querySelector('[data-rank-close]').click();
  assert.equal(f.api.artifactRankSelection('chips',f.item,2),null);
  dialog=f.open();const input=dialog.querySelector('input');input.value='1';input.dispatchEvent(new f.dom.window.Event('input'));
  dialog.querySelector('[data-rank-apply]').click();assert.match(f.document.querySelector('[data-rank-open]').textContent,/1 \/ 2/);
  assert.equal(f.document.querySelector('[data-workshop-action]').disabled,true);await f.api.workshopSlotAction('chip_rank');assert.equal(f.calls.length,0);
  dialog=f.open();dialog.querySelector('[data-rank-clear]').click();dialog.querySelector('[data-rank-apply]').click();
  assert.match(f.document.querySelector('[data-rank-open]').textContent,/0 \/ 2/);
});
test('stale inventory and target/session changes cannot commit material choices',async t=>{
  const f=setup(t);f.save.chip_inventory['edge_1~red']=2;
  let dialog=f.open();dialog.querySelector('[data-rank-pick]').click();f.save.chip_inventory['edge_1~red']=1;
  dialog.querySelector('[data-rank-apply]').click();assert.equal(dialog.querySelector('[data-rank-apply]').disabled,true);assert.equal(f.view.rankMaterials,undefined);
  f.api.closeArtifactRankPicker();f.save.chip_inventory['edge_1~red']=2;dialog=f.open();dialog.querySelector('[data-rank-pick]').click();dialog.querySelector('[data-rank-apply]').click();
  f.save.chip_inventory['edge_1~red']=1;await f.api.workshopSlotAction('chip_rank');assert.equal(f.calls.length,0);
  f.save.chip_inventory['edge_1~red']=2;dialog=f.open();f.view.slot=2;dialog.querySelector('[data-rank-apply]').click();assert.equal(f.document.querySelector('dialog'),null);
  f.view.slot=1;dialog=f.open();f.dom.window.Store.sessionEpoch++;dialog.querySelector('[data-rank-apply]').click();assert.equal(f.document.querySelector('dialog'),null);
  assert.equal(f.api.artifactRankSelection('chips',f.item,2),null);
});
test('locked and fully promoted items cannot open a material picker',t=>{
  const f=setup(t);f.save.girls.c01.chip_locks=1;assert.equal(f.open(),null);
  f.save.girls.c01.chip_locks=0;f.save.girls.c01.chips[0]='edge_1~red!150.60';assert.equal(f.open(),null);
});
test('V4 rank picker preserves the canonical identity and enables promotion after selection',async t=>{
  const f=setup(t,'chips',true);
  const trained=f.api.chipKey({...f.api.chipTemplate('edge','red',1),level:150,rank:60});
  const otherSlot=f.api.chipKey(f.api.chipTemplate('edge','red',2));
  f.save.chip_inventory={[trained]:2,[otherSlot]:5,'edge_1~red!150.60':5};
  assert.equal(f.api.artifactProgressKey(f.item),f.target);
  const dialog=f.open();assert.ok(dialog?.hasAttribute('open'));
  assert.deepEqual([...dialog.querySelectorAll('[data-artifact-rank-material]')].map(input=>input.dataset.artifactRankMaterial),[trained]);
  const before=plain(f.save);
  dialog.querySelector('[data-rank-pick]').click();dialog.querySelector('[data-rank-apply]').click();
  assert.equal(f.document.querySelector('[data-chip-rank]').disabled,false);
  assert.deepEqual(plain(f.save),before);assert.deepEqual(f.calls,[]);
  await f.api.chipAction('rank');
  assert.deepEqual(f.calls,[['chip4_rank',{girl_id:'c01',count:1,item_id:f.target,materials:{[trained]:2}}]]);
  assert.deepEqual(plain(f.save),before);
  assert.match(f.api.chipWorkshopPanel(f.view,{}),/data-chip-rank/);
});
test('V4 rank selection is invalidated by program changes and inventory changes',async t=>{
  const f=setup(t,'chips',true),copy=f.api.chipKey(f.api.chipTemplate('edge','red',1));
  f.save.chip_inventory[copy]=2;
  let dialog=f.open();assert.ok(dialog);
  dialog.querySelector('[data-rank-pick]').click();dialog.querySelector('[data-rank-apply]').click();
  f.save.chip_inventory[copy]=1;await f.api.chipAction('rank');assert.deepEqual(f.calls,[]);
  f.save.chip_inventory[copy]=2;dialog=f.open();assert.ok(dialog);
  f.save.girls.c01.chips[0]=f.api.chipKey({...f.item,program:'edge_1'});
  dialog.querySelector('[data-rank-apply]').click();assert.equal(f.document.querySelector('dialog'),null);
  await f.api.chipAction('rank');assert.deepEqual(f.calls,[]);
});
test('V4 feed choices accept both chip generations and exclude gems and gem stones',t=>{
  const f=setup(t,'chips',true),gem=f.api.gemKey(f.api.gemTemplate('ruby','red'));
  f.save.chip_inventory={[f.target]:1,'edge_1~red!150.60':1,[gem]:5};
  f.save.mats.gem_xp_1=100;
  const choices=plain(f.api.artifactFeedOptions('chips')).map(option=>option.id);
  assert.ok(choices.includes(f.target));assert.ok(choices.includes('edge_1~red!150.60'));
  assert.ok(!choices.includes(gem));assert.ok(!choices.includes('gem_xp_1'));
});
