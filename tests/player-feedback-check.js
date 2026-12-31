const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const read = p => fs.readFileSync(p, 'utf8');
const plain = v => JSON.parse(JSON.stringify(v));
const catalog = JSON.parse(read('backend/model/catalogs/gacha_catalog.json'));

function fixture(t) {
  const dom = new JSDOM(read('index.html'), {url:'https://game.test/gacha/',runScripts:'outside-only', pretendToBeVisual:true});
  t.after(() => dom.window.close());
  const w = dom.window, calls = [];
  w.eval(JSON.parse(read('frontend/manifest.json')).scripts.filter(p => !p.endsWith('/main.js')).map(read).join('\n;') + `
    requireGame=()=>Store.ready(); toast=()=>{}; renderTopbar=()=>{};
    window.feedback={Store,GIRLS,renderSquad,autoBuildSquad,openMaterialSources,curioBonuses,curioIdentity,curioKey,refreshFormationSelects,modeSquadPanel,
      get save(){return SAVE},set save(v){SAVE=v}, get mode(){return modeSquadIds('adventure')},
      setSources(v){materialSources=()=>v},
      selectDraft(){updateGrowthTeams=()=>{};rememberDualDraft=()=>{};},
      prepare(kind,teams){
        if(kind==='bounty'){bountyUI.draft=teams;bountyEditable=()=>true;bountyDraftCurrent=()=>true;paintBounty=()=>{};}
        if(kind==='guildwar'){guildWarUI.draft=teams[0];guildWarEditable=()=>true;guildWarCurrent=()=>true;paintGuildWar=()=>{};}
      },
      teams(kind){return kind==='bounty'?bountyUI.draft:[guildWarUI.draft]}
    };`);
  const a = w.feedback;
  a.Store.ready = () => true; a.Store.sessionEpoch = 1; a.Store.authUserId = 7;
  a.Store.profile = Object.fromEntries(['curios','cultivation','equipment','training'].map(k => [k,JSON.parse(read(`backend/model/catalogs/gacha_${k}.json`))]));
  const ids = catalog.GIRLS.slice(0,10).map(c => c.id);
  a.save = {squad:ids.slice(0,3),teams:[ids.slice(0,3),[ids[9]],[],[]],team_on:1,
    girls:Object.fromEntries(ids.map(id => [id,{star:2,level:1,gems:[],chips:[]} ])),
    card_power:Object.fromEntries(ids.map((id,i) => [id,{total:100*(i+1)}])),mode_squads:{adventure:ids.slice(0,3)},
    mats:{},gold:100,curio_inventory:{},daily:{adventure:{round:0,cleared:0,members:{}}},progression:{}};
  a.Store.mutate = async (action, fields) => { calls.push([action,plain(fields)]); return null; };
  w.document.body.dataset.page = 'page-squad'; a.renderSquad();
  function drag(from,to) {
    for (const [node,type] of [[from,'dragstart'],[to,'dragover'],[to,'drop']]) {
      assert.ok(node, type+' target exists');
      const e = new w.MouseEvent(type,{bubbles:true,cancelable:true,clientX:20,clientY:20});
      Object.defineProperty(e,'dataTransfer',{value:{setData(){}}}); node.dispatchEvent(e);
    }
  }
  return {w,d:w.document,a,ids,calls,drag};
}

test('shared drag supports main roster replacement, removal and stale session rejection',async t => {
  const {w,d,a,ids,calls,drag}=fixture(t);
  drag(d.querySelector(`#owned-list [data-id="${ids[5]}"]`),d.querySelector('[data-squad-slot="1"]'));
  assert.deepEqual(calls[0],['squad',{squad:[ids[0],ids[5],ids[2]]}]);
  await new Promise(setImmediate);
  drag(d.querySelector('[data-squad-id]'),d.querySelector('#owned-list'));
  assert.deepEqual(calls[1],['squad',{squad:ids.slice(1,3)}]);
  await new Promise(setImmediate);
  const e=new w.MouseEvent('dragstart',{bubbles:true,cancelable:true});
  d.querySelector('[data-squad-id]').dispatchEvent(e);a.Store.sessionEpoch++;
  d.querySelector('[data-squad-slot="2"]').dispatchEvent(new w.MouseEvent('drop',{bubbles:true,cancelable:true}));
  assert.equal(calls.length,2);assert.deepEqual(plain(a.save.squad),ids.slice(0,3));
});

test('full automatic lineup preserves all members; partial lineup fills only vacancies by server power',async t => {
  const {a,ids,calls}=fixture(t);
  await a.autoBuildSquad();
  assert.deepEqual(calls[0],['squad',{squad:[...ids.slice(0,3),ids[9],ids[8],ids[7]]}]);
  a.save.squad=ids.slice(0,6);a.save.teams[0]=a.save.squad;
  await a.autoBuildSquad();assert.equal(calls.length,1);
});

test('shared tournament drag swaps across teams, adds reserves and removes without duplicates',t => {
  const {a,d,ids,drag}=fixture(t);
  for(const kind of ['bounty','guildwar']) {
    d.body.dataset.page='page-'+kind;
    const body=d.getElementById(kind==='bounty'?'bounty-body':'guildwar-body');
    const teams=[ids.slice(0,6),ids.slice(6,9)];a.prepare(kind,teams);
    const slot=(id,n,team=0)=>`<button draggable="true" ${kind==='bounty'?`data-bounty-team="${team}" data-bounty-slot="${n}"`:`data-gw-slot="${n}" data-gw-edit="${n}"`}>${id}</button>`;
    body.innerHTML=slot(ids[0],0)+slot(ids[1],1)+`<div data-formation-bench="${kind}"><button draggable="true" data-formation-reserve="${ids[8]}">reserve</button></div>`+(kind==='bounty'?slot(ids[6],0,1):'');
    const slots=body.querySelectorAll(kind==='bounty'?'[data-bounty-slot]':'[data-gw-slot]');
    drag(slots[0],kind==='bounty'?slots[2]:slots[1]);
    assert.equal(a.teams(kind)[0][0],kind==='bounty'?ids[6]:ids[1]);
    drag(body.querySelector('[data-formation-reserve]'),slots[1]);
    assert.equal(a.teams(kind)[0][1],ids[8]);
    const all=plain(a.teams(kind)).flat().filter(Boolean);assert.equal(new Set(all).size,all.length);
    drag(slots[1],body.querySelector('[data-formation-bench]'));
    assert.equal(a.teams(kind)[0][1],'');
  }
});

test('touch drag can change front/back rows directly without selecting first',t => {
  const {w,d,ids,calls}=fixture(t),node=d.querySelector('[data-squad-id]'),target=d.querySelector('[data-squad-slot="2"]');
  d.elementFromPoint=()=>target;
  // Initiate horizontally so a vertical swipe can still scroll the page.
  for(const [type,x,y] of [['pointerdown',20,20],['pointermove',40,20],['pointermove',40,120],['pointerup',40,120]]) {
    const e=new w.MouseEvent(type,{bubbles:true,cancelable:true,button:0,clientX:x,clientY:y});
    Object.defineProperties(e,{pointerType:{value:'touch'},pointerId:{value:1},isPrimary:{value:true}});node.dispatchEvent(e);
  }
  assert.deepEqual(calls,[['squad',{squad:[ids[2],ids[1],ids[0]]}]]);
  assert.equal(d.querySelector('.formation-ghost'),null);
});

test('moving touch capture from a nested caption to its card does not cancel the drag',t => {
  const {w,d,ids,calls}=fixture(t),node=d.querySelector('[data-squad-id]'),caption=node.querySelector('.tn-name'),target=d.querySelector('[data-squad-slot="2"]');
  d.elementFromPoint=()=>target;
  const send=(element,type,y,x=40)=>{const e=new w.MouseEvent(type,{bubbles:true,cancelable:true,button:0,clientX:x,clientY:y});Object.defineProperties(e,{pointerType:{value:'touch'},pointerId:{value:7},isPrimary:{value:true}});element.dispatchEvent(e);};
  send(caption,'pointerdown',20,20);send(caption,'pointermove',20);send(caption,'pointermove',120);
  send(caption,'lostpointercapture',120);
  assert.ok(d.querySelector('.formation-ghost'),'child capture loss is a normal handoff');
  send(node,'pointerup',120);
  assert.deepEqual(calls,[['squad',{squad:[ids[2],ids[1],ids[0]]}]]);
  assert.equal(d.querySelector('.formation-ghost'),null);
});

test('mouse pointer gestures submit once and removing a card suppresses the following bench click',t=>{
  const {w,d,ids,calls}=fixture(t),node=d.querySelector('[data-squad-id]');
  d.elementFromPoint=()=>d.querySelector('#owned-list .card');
  for(const [type,y] of [['pointerdown',20],['pointermove',160],['pointerup',160]]){
    const e=new w.MouseEvent(type,{bubbles:true,cancelable:true,button:0,clientX:20,clientY:y});
    Object.defineProperties(e,{pointerType:{value:'mouse'},pointerId:{value:9},isPrimary:{value:true}});node.dispatchEvent(e);
  }
  assert.deepEqual(calls,[['squad',{squad:ids.slice(1,3)}]]);
  const click=new w.MouseEvent('click',{bubbles:true,cancelable:true});d.querySelector('#owned-list').dispatchEvent(click);
  assert.equal(click.defaultPrevented,true);
});

test('activity formations support reserve drag and reject fallen adventure members',async t => {
  const {a,d,ids,calls,drag}=fixture(t);
  d.body.dataset.page='page-adventure';const body=d.getElementById('adventure-body');
  body.innerHTML=a.modeSquadPanel('adventure');
  drag(body.querySelector(`[data-mode-reserve="${ids[5]}"]`),body.querySelector('[data-mode-slot="1"]'));
  assert.deepEqual(calls[0],['mode_squad',{choice:'adventure',squad:[ids[0],ids[5],ids[2]]}]);
  await new Promise(setImmediate);
  a.save.daily.adventure.crew={[ids[5]]:{hp:0,max_hp:100}};
  body.innerHTML=a.modeSquadPanel('adventure');
  drag(body.querySelector(`[data-mode-reserve="${ids[5]}"]`),body.querySelector('[data-mode-slot="1"]'));
  assert.equal(calls.length,1);
  drag(body.querySelector('[data-mode-slot="0"]'),body.querySelector('.adv-bench'));
  assert.deepEqual(calls[1],['mode_squad',{choice:'adventure',squad:ids.slice(1,3)}]);
});

test('select-based trial formations swap across teams and reject disabled candidates',t => {
  const {a,d,ids,drag}=fixture(t);a.selectDraft();
  const editor=d.createElement('div');editor.dataset.formationSelects='growth';
  editor.innerHTML=[0,1].map(team=>`<fieldset>${Array.from({length:6},(_,slot)=>`<label><select><option value=""></option>${ids.map((id,i)=>`<option value="${id}" ${i===team*3+slot&&slot<3?'selected':''} ${i===9?'disabled':''}>${id}</option>`).join('')}</select></label>`).join('')}</fieldset>`).join('');
  d.getElementById('app').append(editor);a.refreshFormationSelects(editor);
  const at=(team,slot)=>editor.querySelector(`[data-formation-slot="${team},${slot}"]`);
  drag(at(0,0),at(1,1));
  assert.equal(editor.querySelectorAll('select')[0].value,ids[4]);assert.equal(editor.querySelectorAll('select')[7].value,ids[0]);
  assert.equal(editor.querySelector(`[data-formation-reserve="${ids[9]}"]`),null);
  drag(at(0,0),editor.querySelector('[data-formation-bench]'));
  assert.equal(editor.querySelector('select').value,'');
});

test('one or many acquisition paths always open a chooser before navigation',t => {
  const {a,d}=fixture(t);
  for(const count of [0,1,3]) {
    a.setSources(Array.from({length:count},(_,i)=>({key:'test'+i,name:'路径'+i,note:'来源说明',target:'page',value:'page-stage'})));
    a.openMaterialSources('gold');
    assert.equal(d.querySelectorAll('[data-material-destination]').length,count);
    assert.equal(d.body.dataset.page,'page-squad');
    assert.match(d.getElementById('modal-box').textContent,/获取途径/);
  }
});

test('card rarities retain the original source across the shared battle engine, browser and owned files',() => {
  const vm=require('node:vm'),h=vm.createContext({}),browser=vm.createContext({});
  const bundle=JSON.parse(read('backend/model/catalogs/gacha_battle_runtime.json'));
  vm.runInContext(bundle.scripts[0],h);
  vm.runInContext(read('frontend/js/data/data.js')+';globalThis.cards=GIRLS;',browser);
  const source=new Map(h.STARFROST_CARD_CATALOG.cards.map(c=>[c.id,c.rarity]));
  for(const card of catalog.GIRLS) {
    assert.equal(card.rarity,source.get(card.id),card.id);
    const owned=JSON.parse(read(`content/cards/${card.id}/card.json`));
    assert.equal(owned.rarity,source.get(card.id),card.id+' owned');
    assert.equal(browser.cards.find(c=>c.id===card.id).rarity,card.rarity,card.id+' browser');
    assert.ok(catalog.RARITY[card.rarity],card.id+' has rarity metadata');
    if(['SR','SSR'].includes(card.rarity)&&card.sources?.includes('voyage'))assert.ok(!card.sources.includes('summon'),card.id+' must not be summoned');
  }
  assert.ok(catalog.GIRLS.some(c=>c.rarity==='B'));
});

test('higher curio qualities improve both the initial percentage and rank growth of the same primary stat',t => {
  const {a}=fixture(t),r=a.Store.profile.curios;
  for(const [template,tpl] of Object.entries(r.templates)) {
    let previous=null;
    for(const q of r.qualities.filter(q=>q.lines&&(!tpl.annex||q.id!=='apocalypse'))) {
      const modules=Object.keys(r.conversion).filter(k=>!tpl.directed.includes(k)).slice(0,Math.max(0,q.lines-2));
      const item=rank=>a.curioIdentity(a.curioKey({template,quality:q.id,level:1,rank,xp:0,modules,pending:0,candidates:[],bound:'',open:false}));
      const first=a.curioBonuses(item(1)).bonus[tpl.directed[0]],next=a.curioBonuses(item(2)).bonus[tpl.directed[0]];
      if(previous){assert.ok(first>previous.first,`${template} ${q.id} initial`);assert.ok(next-first>previous.growth,`${template} ${q.id} growth`);}
      previous={first,growth:next-first};
    }
  }
});
