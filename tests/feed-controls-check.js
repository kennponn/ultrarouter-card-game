const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const { scriptPath } = require('./helpers/game-source.cjs');
const plain = value => JSON.parse(JSON.stringify(value));

function fixture(t, tab) {
  const dom = new JSDOM('<main id="feed-pane"></main>', { runScripts:'outside-only' });
  t.after(() => dom.window.close());
  const profile = Object.fromEntries(['cultivation','equipment','artifact_grades','items','gems','chips_v4','curios'].map(name => [name,JSON.parse(fs.readFileSync(`backend/model/catalogs/gacha_${name}.json`,'utf8'))]));
  const save = { girls:{ c01:{star:6,level:60,sockets:9,gems:[],chips:[]} }, squad:['c01'], gem_inventory:{}, chip_inventory:{}, curio_inventory:{}, mats:{} };
  const view = { id:'c01',tab,slot:1,epoch:1 }, calls = [];
  const store = dom.window.Store = { profile,sessionEpoch:1,ready:()=>true,mutate:async (action,fields) => { calls.push([action,plain(fields)]);return null; } };
  dom.window.workshopConfirm = () => true;
  dom.window.eval(['data','atelier','workshop','gems','chips-v4','curios','reform'].map(name => fs.readFileSync(scriptPath(name),'utf8')).join('\n;') + `
    function esc(value){return String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;')}
    function toast(){} function refreshCultivationViews(){}
    window.feedTest={artifactFeedBarHTML,artifactFeedActiveItem,artifactFeedOptions,pickArtifactFeedTile,stepArtifactFeed,presetArtifactFeed,syncArtifactFeedBar,toggleArtifactFeedChoices,
      gemTemplate,gemKey,gemAction,chipTemplate,chipKey,chipAction,curioKey,curioAction,setup(state,view){SAVE=state;workshopView=view}};`);
  const api = dom.window.feedTest;
  api.setup(save,view);
  if (tab === 'gems') save.girls.c01.gems = [api.gemKey(api.gemTemplate('ruby','white'))];
  if (tab === 'chips') save.girls.c01.chips = [api.chipKey(api.chipTemplate('edge','white',1))];
  if (tab === 'curios') save.girls.c01.curio = api.curioKey({template:'01',quality:'white',level:1,rank:1,xp:0,modules:[],candidates:[]});
  const prefix = {gems:'gem',chips:'chip',curios:'curio'}[tab];
  Object.assign(save.mats,{[`${prefix}_xp_1`]:3,[`${prefix}_xp_2`]:35,[`${prefix}_xp_bank`]:80});
  const cfg = {selectAttr:`data-${prefix}-${tab === 'curios' ? 'feed' : 'stone'}`,inputAttr:`data-${prefix}-${tab === 'chips' ? 'amount' : 'count'}`};
  const document = dom.window.document, pane = document.querySelector('#feed-pane');
  const paint = () => { pane.innerHTML = api.artifactFeedBarHTML(tab,api.artifactFeedActiveItem(tab),cfg); };
  paint();
  return {api,save,store,profile,calls,document,pane,prefix,cfg,paint,action:()=>api[`${prefix}Action`]('feed')};
}

for (const tab of ['gems','chips','curios']) test(`${tab} material cards and sliders send the selected source and clamp to server inventory`, async t => {
  const f = fixture(t,tab), {api,pane,prefix,save,calls} = f;
  assert.equal(pane.querySelector('select,input[type="number"],input[type="hidden"]'),null);
  const source = pane.querySelector(`[${f.cfg.selectAttr}]`), range = pane.querySelector(`[${f.cfg.inputAttr}]`);
  assert.equal(source.tagName,'BUTTON');
  assert.equal(range.type,'range');
  api.toggleArtifactFeedChoices(tab);
  assert.equal(source.getAttribute('aria-expanded'),'false');
  assert.equal(pane.querySelector('[data-feed-choices]').hidden,true);
  api.toggleArtifactFeedChoices(tab);
  assert.equal(pane.querySelector('[data-feed-choices]').hidden,false);
  api.pickArtifactFeedTile(tab,`${prefix}_xp_2`);
  assert.equal(source.value,`${prefix}_xp_2`);
  assert.equal(range.max,'35');
  api.stepArtifactFeed(tab,10);
  assert.equal(range.value,'11');
  api.stepArtifactFeed(tab,-10);
  assert.equal(range.value,'1');
  range.value='7';api.syncArtifactFeedBar(tab);
  assert.equal(pane.querySelector('[data-feed-count-output]').textContent,'×7');
  const before = plain(save);
  await f.action();
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0][1].materials,{[`${prefix}_xp_2`]:7});
  assert.deepEqual(save,before);
  api.pickArtifactFeedTile(tab,`${prefix}_xp_bank`);
  api.presetArtifactFeed(tab,1);
  assert.ok(Number(range.value)>1 && Number(range.value)<=80);
  api.presetArtifactFeed(tab,150);
  assert.equal(range.value,'80');
  api.pickArtifactFeedTile(tab,`${prefix}_xp_1`);
  assert.equal(range.value,'3');
  api.stepArtifactFeed(tab,10);
  assert.equal(range.value,'3');
  save.mats[`${prefix}_xp_1`]=0;
  await f.action();
  assert.equal(calls.length,1,'an inventory change cannot submit an overdrawn selection');
  api.syncArtifactFeedBar(tab);
  assert.equal(range.disabled,true);
  assert.equal(range.value,'0');
  assert.equal(pane.querySelector('[data-feed-count-output]').textContent,'×0');
});

test('material cards keep every owned copy accessible beyond the first twelve options', async t => {
  const f = fixture(t,'gems');
  let last;
  for (let level=2;level<=21;level++) {
    const item=f.api.gemTemplate('ruby','white');item.level=level;
    last=f.api.gemKey(item);f.save.gem_inventory[last]=2;
  }
  f.paint();
  assert.equal(f.pane.querySelectorAll('[data-feed-tile]').length,f.api.artifactFeedOptions('gems').length);
  assert.ok([...f.pane.querySelectorAll('[data-feed-tile]')].some(button=>button.dataset.feedTile===last));
  f.api.pickArtifactFeedTile('gems',last);f.api.stepArtifactFeed('gems',10);
  await f.action();
  assert.deepEqual(f.calls[0][1].materials,{[last]:2});
});

for (const tab of ['gems','chips','curios']) test(`${tab} exposes three rebalanced stones and one-tenth copy XP`, t => {
  const f=fixture(t,tab),{api,save,prefix}=f;
  const item=api.artifactFeedActiveItem(tab),encode=api[`${prefix}Key`];
  const fresh=encode({...item}),trained=encode({...item,level:2,xp:19});
  save[`${prefix}_inventory`][fresh]=2;
  save[`${prefix}_inventory`][trained]=1;
  save.mats[`${prefix}_xp_4`]=5;
  const options=api.artifactFeedOptions(tab);
  const materials=Object.fromEntries(options.filter(o=>o.id.startsWith(`${prefix}_xp_`)).map(o=>[o.id,o.xp]));
  assert.deepEqual(materials,{[`${prefix}_xp_1`]:20,[`${prefix}_xp_2`]:100,[`${prefix}_xp_3`]:400,[`${prefix}_xp_bank`]:1});
  assert.equal(options.find(o=>o.id===fresh).xp,10);
  assert.equal(options.find(o=>o.id===trained).xp,14);
  f.paint();
  assert.equal(f.pane.querySelector(`[data-feed-tile="${prefix}_xp_4"]`),null);
  api.pickArtifactFeedTile(tab,`${prefix}_xp_1`);
  api.presetArtifactFeed(tab,1);
  assert.equal(f.pane.querySelector(`[${f.cfg.inputAttr}]`).value,'2','two 20-XP stones reach level two');
  assert.match(f.profile.items.items[`${prefix}_xp_3`].effect,/400经验/);
});
