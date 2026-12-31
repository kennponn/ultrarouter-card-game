const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

function setup(context, reduced = false) {
  const dom = new JSDOM('<div id="battle-scene"><div id="u-a0"><div class="u-body"><img src="ally.webp"></div></div><div id="u-e0"><div class="u-body"><img src="enemy.webp"></div></div></div>', { runScripts: "outside-only", url: "https://example.invalid/gacha/" });
  context.after(() => dom.window.close());
  const w = dom.window, document = w.document;
  let time = 0, serial = 0;
  const callbacks = new Map();
  Object.defineProperty(w.performance, "now", { value: () => time });
  w.requestAnimationFrame = callback => { callbacks.set(++serial, callback); return serial; };
  w.cancelAnimationFrame = id => callbacks.delete(id);
  w.matchMedia = () => ({ matches: reduced });
  w.Store = { sessionEpoch: 9, ready: () => true };
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  document.getElementById("battle-scene").getBoundingClientRect = () => rect(100, 50, 800, 500);
  document.querySelector("#u-a0 .u-body").getBoundingClientRect = () => rect(130, 210, 100, 160);
  document.querySelector("#u-e0 .u-body").getBoundingClientRect = () => rect(580, 130, 120, 180);
  w.eval(fs.readFileSync(path.join(__dirname, "../frontend/js/features/battle/battle-motion.js"), "utf8"));
  const battle = { epoch: 9, speed: 1, abort: false, skip: false };
  const src = { uid: "a0", side: "ally", atkType: "melee", name: "伙伴", hp: 900 };
  const event = { kind: "action", src: "a0", skill: false, duration_ms: 500,
    targets: [{ uid: "e0", damage: 80 }, { uid: "e0", damage: 65 }], units: [{ uid: "a0", hp: 900 }, { uid: "e0", hp: 100 }] };
  async function tick(ms = 16) {
    time += ms;
    const batch = [...callbacks.values()]; callbacks.clear();
    batch.forEach(callback => callback(time));
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }
  async function settle(promise) {
    let done = false, value, error;
    promise.then(result => { value = result; done = true; }, reason => { error = reason; done = true; });
    let ticks = 0;
    while (!done && ticks++ < 200) await tick();
    assert.ok(done, "animation promise must settle");
    if (error) throw error;
    return { value, ticks };
  }
  return { w, document, battle, src, event, tick, settle, callbacks };
}

test("melee reaches the opposite body geometry, presents repeated hits and returns without changing the report", async context => {
  const { w, document, battle, src, event, settle, callbacks } = setup(context);
  const before = JSON.stringify({ src, event });
  const action = (await settle(w.BattleMotion.beginBattleAction(battle, src, event))).value;
  const actor = document.querySelector(".bm-actor");
  const x = parseFloat(actor.style.left), y = parseFloat(actor.style.top);
  assert.ok(x > 300 && x < 440, "contact comes from both body widths, not a fixed dash");
  assert.ok(y < 160 && y > 80, "approach follows the diagonal between the two figures");
  assert.ok(Math.abs((x - 30) / 460 - (y - 160) / -70) < .001, "figure centres share the approach vector");
  assert.equal(document.querySelector("#u-a0 .u-body").style.visibility, "hidden");
  const hits = [];
  for (const [index, target] of event.targets.entries()) await settle(action.impact(target, index, () => hits.push(target.damage)));
  assert.deepEqual(hits, [80, 65], "same-target hits remain separate and ordered");
  await settle(action.finish());
  assert.equal(document.querySelector(".battle-motion-layer"), null);
  assert.equal(document.querySelector("#u-a0 .u-body").style.visibility, "");
  assert.equal(document.querySelector(".bm-target"), null);
  assert.equal(callbacks.size, 0);
  assert.equal(JSON.stringify({ src, event }), before);
});

test('clockkeeper double cut alternates the two form colors at the recorded hits', async context => {
  const {w,battle,src,event,settle}=setup(context);
  const slashes=[];
  battle.vfx=new Proxy({spawnInkSlash(x,y,opts){slashes.push(opts);}}, {get:(target,key)=>target[key]||(()=>{})});
  Object.assign(src,{boss:true,atkType:'magic',bellEntry:{},motif:'fracture',fxColor:'#71ebff',fxAccent:'#f98aff'});
  event.skill_key='bell-split';
  const action=(await settle(w.BattleMotion.beginBattleAction(battle,src,event))).value;
  for (const [index,target] of event.targets.entries()) await settle(action.impact(target,index));
  await settle(action.finish());
  assert.deepEqual(slashes.map(s=>s.color),['#71ebff','#f98aff']);
  assert.ok(slashes[0].angle*slashes[1].angle<0);
});

test("ranged skill stays in its slot and safely renders a portrait before the projectile", async context => {
  const { w, document, battle, src, event, settle, tick } = setup(context);
  src.atkType = "ranged"; event.skill = true; event.skill_name = "<img src=x onerror=alert(1)>";
  const starting = w.BattleMotion.beginBattleAction(battle, src, event);
  assert.equal(document.querySelector(".bm-cutin strong").textContent, event.skill_name);
  assert.equal(document.querySelector(".bm-cutin strong img"), null);
  const action = (await settle(starting)).value;
  assert.equal(document.querySelector(".bm-actor").style.left, "30px");
  const impact = action.impact(event.targets[0], 0);
  await tick();
  assert.ok(document.querySelector(".bm-projectile"));
  await settle(impact); await settle(action.finish());
  assert.equal(document.querySelector(".bm-shade"), null);
});

test("monster skill sheet follows the replay clock, freezes with the menu and releases on skip", async context => {
  const {w,document,battle,src,event,tick,settle,callbacks}=setup(context);
  w.eval(fs.readFileSync(path.join(__dirname,'../frontend/js/data/monster-sequences.js'),'utf8'));
  w.eval(fs.readFileSync(path.join(__dirname,'../frontend/js/features/battle/monster-motion.js'),'utf8'));
  let clock=0,previous=0;
  w.battlePlaybackTime=()=>{const now=w.performance.now();if(!battle.menuPaused)clock+=(now-previous)*battle.speed;previous=now;return clock;};
  src.monsterId='m060';event.skill_key='m060-s3';event.skill=true;event.duration_ms=1680;
  const starting=w.BattleMotion.beginBattleAction(battle,src,event);
  await tick(100);const sheet=document.querySelector('.monster-sequence');assert(sheet);
  const before=sheet.dataset.frame;battle.menuPaused=true;
  await tick(3000);assert.equal(sheet.dataset.frame,before);
  battle.menuPaused=false;battle.speed=4;await tick(200);assert(+sheet.dataset.frame>+before);
  battle.skip=true;await settle(starting);
  assert.equal(document.querySelector('.monster-sequence'),null);assert.equal(document.querySelector('.bm-actor'),null);assert.equal(callbacks.size,0);
});

test("speed changes affect running motion and skip resolves promises with complete cleanup", async context => {
  const { w, document, battle, src, event, tick, settle, callbacks } = setup(context);
  const starting = w.BattleMotion.beginBattleAction(battle, src, event);
  await tick(32);
  const before = parseFloat(document.querySelector(".bm-actor").style.left);
  battle.speed = 4;
  await tick(32);
  assert.ok(parseFloat(document.querySelector(".bm-actor").style.left) > before);
  battle.skip = true;
  const action = (await settle(starting)).value;
  assert.equal(action.active, false);
  assert.equal(document.querySelector(".battle-motion-layer"), null);
  assert.equal(document.querySelector("#u-a0 .u-body").style.visibility, "");
  assert.equal(callbacks.size, 0);
});

test("session changes cancel between impact calls and preserve prior inline visibility", async context => {
  const { w, document, battle, src, event, tick, settle, callbacks } = setup(context);
  const body = document.querySelector("#u-a0 .u-body");
  body.style.setProperty("visibility", "visible", "important");
  const action = (await settle(w.BattleMotion.beginBattleAction(battle, src, event))).value;
  w.Store.sessionEpoch++;
  await tick();
  assert.equal(action.active, false);
  assert.equal(body.style.visibility, "visible");
  assert.equal(body.style.getPropertyPriority("visibility"), "important");
  assert.equal(callbacks.size, 0);
  assert.equal(await action.impact(event.targets[0]), false);
});

test("reduced motion leaves portraits in place and still runs each impact callback", async context => {
  const { w, document, battle, src, event, settle, callbacks } = setup(context, true);
  event.skill = true;
  const action = (await settle(w.BattleMotion.beginBattleAction(battle, src, event))).value;
  let hits = 0;
  for (const [index, target] of event.targets.entries()) await action.impact(target, index, () => hits++);
  assert.equal(hits, 2);
  assert.equal(document.querySelector(".battle-motion-layer"), null);
  assert.equal(document.querySelector("#u-a0 .u-body").style.visibility, "");
  await action.finish();
  assert.equal(callbacks.size, 0);
});

test("a failed impact callback restores the hidden actor and releases the action", async context => {
  const { w, document, battle, src, event, settle, callbacks } = setup(context);
  const action = (await settle(w.BattleMotion.beginBattleAction(battle, src, event))).value;
  const failed = action.impact(event.targets[0], 0, () => { throw new Error("interrupted effect"); });
  await assert.rejects(settle(failed), /interrupted effect/);
  assert.equal(document.querySelector(".battle-motion-layer"), null);
  assert.equal(document.querySelector("#u-a0 .u-body").style.visibility, "");
  assert.equal(callbacks.size, 0);
});

test("portrait contact approaches vertically and stays inside the battlefield", async context => {
  const { w, document, battle, src, event, settle } = setup(context);
  const box = (left, top, width, height) => ({ left, top, width, height });
  document.getElementById("battle-scene").getBoundingClientRect = () => box(0, 0, 320, 540);
  document.querySelector("#u-a0 .u-body").getBoundingClientRect = () => box(100, 360, 100, 150);
  document.querySelector("#u-e0 .u-body").getBoundingClientRect = () => box(100, 60, 100, 150);
  let action = (await settle(w.BattleMotion.beginBattleAction(battle, src, event))).value;
  let actor = document.querySelector(".bm-actor");
  assert.equal(parseFloat(actor.style.left), 100);
  assert.ok(parseFloat(actor.style.top) > 60 && parseFloat(actor.style.top) < 220, "actor approaches from below its target");
  await settle(action.finish());
  // Extreme diagonal geometry must never carry the clone outside the scene.
  document.querySelector("#u-e0 .u-body").getBoundingClientRect = () => box(-20, -45, 240, 220);
  action = (await settle(w.BattleMotion.beginBattleAction(battle, src, event))).value;
  actor = document.querySelector(".bm-actor");
  assert.ok(parseFloat(actor.style.left) >= 0 && parseFloat(actor.style.left) <= 220);
  assert.ok(parseFloat(actor.style.top) >= 0 && parseFloat(actor.style.top) <= 390);
  await settle(action.finish());
});

test("short skill reports keep a readable portrait without altering their duration", async context => {
  const { w, document, battle, src, event, tick, settle } = setup(context);
  event.skill = true; event.duration_ms = 420;
  const beginning = w.BattleMotion.beginBattleAction(battle, src, event);
  await tick(200);
  assert.ok(document.querySelector(".bm-cutin"), "normal-speed cut-in remains visible after 200 ms");
  const action = (await settle(beginning)).value;
  for (const [index, target] of event.targets.entries()) await settle(action.impact(target, index));
  await settle(action.finish());
  assert.equal(event.duration_ms, 420, "readability never mutates the server deadline or report");
  assert.ok(w.performance.now() >= 900 && w.performance.now() < 1100);
});

test("menu pause also holds reduced-motion callbacks and cancellation releases the waiter", async context => {
  const { w, battle, src, event, settle, tick } = setup(context, true);
  const action = (await settle(w.BattleMotion.beginBattleAction(battle, src, event))).value;
  battle.menuPaused = true;
  const hits = [];
  let done = false;
  const impact = action.impact(event.targets[0], 0, () => hits.push(80)).then(value => { done = true; return value; });
  await tick(2000);
  assert.equal(done, false);
  assert.deepEqual(hits, []);
  battle.menuPaused = false;
  assert.equal((await settle(impact)).value, true);
  assert.deepEqual(hits, [80]);
  battle.menuPaused = true;
  const pending = action.impact(event.targets[1], 1, () => hits.push(65));
  action.cancel();
  assert.equal((await settle(pending)).value, false);
  assert.deepEqual(hits, [80]);
});

test("moving figures own their ground shadow and skill portraits cover elevated slots", async context => {
  const { w, document, battle, src, event, settle, tick } = setup(context);
  const style = document.createElement("style");
  style.textContent = fs.readFileSync(path.join(__dirname, "../frontend/css/features/battle-motion.css"), "utf8");
  document.head.appendChild(style);
  event.skill = true;
  const beginning = w.BattleMotion.beginBattleAction(battle, src, event);
  await tick(80);
  const source = document.getElementById("u-a0"), layer = document.querySelector(".battle-motion-layer");
  assert.ok(source.classList.contains("bm-source"), "home-slot shadows are suppressed while the figure is cloned");
  assert.ok(document.querySelector(".bm-actor > .bm-avatar"), "the traveling actor supplies a foot-anchored CSS ellipse");
  const cutinLayer = document.querySelector('.battle-cutin-layer');
  assert.ok(cutinLayer.contains(document.querySelector('.bm-cutin')));
  assert.ok(Number(w.getComputedStyle(cutinLayer).zIndex) > Number(w.getComputedStyle(layer).zIndex), "screen-space cut-in clears the moving actors");
  const action = (await settle(beginning)).value;
  assert.equal(w.getComputedStyle(layer).zIndex, "35", "normal impacts return below the target labels");
  await settle(action.finish());
  assert.equal(document.querySelector('.battle-cutin-layer'), null);
  assert.equal(source.classList.contains("bm-source"), false, "return restores the original ground shadows");
  assert.equal(document.querySelector(".bm-actor"), null);
});

test("bell roster uses report keys, preserves support, blocks and repeated contacts, and excludes other actors", t => {
  const {w}=setup(t);
  w.eval(fs.readFileSync(path.join(__dirname, "../frontend/js/features/battle/bell-effects.js"), "utf8"));
  const {plan}=w.FrostBellFX;
  const roster=require("../backend/model/catalogs/gacha_catalog.json").ENEMY_TPL;
  const skills=new Set();
  for (const entry of roster) {
    const src={bellEntry:entry,side:"enemy"};
    const skill={kind:"action",skill:true,skill_key:"bell-"+entry.id,targets:[]};
    if (entry.worldBoss) {
      assert.equal(plan(src,skill),null);
      continue;
    }
    const basic=plan(src,{kind:"action",skill:false,skill_key:entry.id==="abyss-lord"?"bell-needle":"normal"});
    const charge=plan(src,skill);
    assert.ok(basic && charge,entry.id);
    assert.notEqual(basic.type,charge.type);
    assert.ok(!skills.has(charge.type),"each enemy has a signature cast");
    skills.add(charge.type);
    assert.equal(charge.hits.length,0);
    assert.equal(charge.contact,false);
    for (const extra of [{passive:true},{skipped:true},{waited:true},{skill_key:"future-skill"}]) {
      assert.equal(plan(src,{...skill,...extra}),null);
    }
    for (const extra of [{girlId:"c01"},{monsterId:"m001"}]) assert.equal(plan({...src,...extra},skill),null);
  }
  assert.equal(skills.size,14);
  const src={bellEntry:{id:"abyss-lord"},side:"enemy"};
  const phase=plan(src,{kind:"aura",skill:true,skill_key:"bell-unwind",targets:[{uid:"e2",rage_delta:55},{uid:"e2",shield:42}]});
  assert.equal(phase.type,"eclipse");
  assert.equal(phase.hits[0].at,phase.hits[1].at);
  assert.equal(plan(src,{kind:"action",skill_key:"bell-stillness",skill:true}).type,"midnight");
  const blocked=plan({bellEntry:{id:"wolf"}},{kind:"action",skill_key:"bell-wolf",skill:true,targets:[{uid:"a4",blocked:true}]});
  assert.equal(blocked.contact,false);
  const action={kind:"action",skill_key:"bell-split",targets:[{uid:"a4",parts:[{damage:13},{damage:14}]},{uid:"a4",absorbed:5}]};
  const original=JSON.stringify(action);
  assert.deepEqual(Array.from(plan(src,action).hits,h=>[h.at,h.target.uid,h.index,h.last]),[
    [406,"a4",0,false],[656,"a4",0,true],[674,"a4",1,true],
  ]);
  assert.equal(JSON.stringify(action),original);
});

test("bell cast holds the contact frame for numbers, freezes on pause and releases both canvases on skip", async t => {
  const {w,document,battle,event,tick,callbacks,settle}=setup(t);
  w.eval(fs.readFileSync(path.join(__dirname, "../frontend/js/features/battle/bell-effects.js"), "utf8"));
  const canvas=new Proxy({}, {get:(obj,k)=>obj[k] || (()=>canvas)});
  w.HTMLCanvasElement.prototype.getContext=()=>canvas;
  const scene=battle.scene=document.getElementById("battle-scene");
  Object.defineProperties(scene,{clientWidth:{value:800},clientHeight:{value:500}});
  const actor={uid:"e0",side:"enemy",bellEntry:{id:"abyss-lord",boss:true},boss:true,atkType:"magic"};
  battle.units=new Map([["e0",actor],["a0",{uid:"a0",side:"ally"}]]);
  battle.nodes=new Map();
  for (const [uid] of battle.units) {
    const button=document.getElementById("u-"+uid);
    button.getBoundingClientRect=button.querySelector(".u-body").getBoundingClientRect;
    battle.nodes.set(uid,{button});
  }
  let clock=0,prev=0;
  w.battlePlaybackTime=b=>{
    const now=w.performance.now();
    if (!b.menuPaused) clock=Math.min(b.contactAt??Infinity,clock+(now-prev)*b.speed);
    prev=now;
    return clock;
  };
  Object.assign(event,{src:"e0",skill_key:"bell-split",targets:[{uid:"a0",damage:37},{uid:"a0",damage:30}]});
  const hits=[],sounds=[];
  w.BattleSFX={play(){},bellStrike(){sounds.push(clock);}};
  const motion=await w.BattleMotion.beginBattleAction(battle,actor,event);
  const playing=motion.segments((t,i,last)=>hits.push([clock,i,t.damage,last]));
  assert.equal(scene.querySelectorAll("[data-bell-cast=split]").length,2);
  await tick(121);
  const body=document.querySelector("#u-e0 .u-body"), pose=body.style.translate;
  battle.menuPaused=true;
  await tick(620);
  assert.equal(body.style.translate,pose);
  assert.equal(hits.length,0);
  prev=w.performance.now();
  battle.menuPaused=false;
  battle.speed=4;
  await tick(100);
  await tick(100);
  assert.equal(await playing,true);
  assert.deepEqual(hits,[[406,0,37,true],[674,1,30,true]]);
  assert.deepEqual(sounds,[406,674]);
  await settle(motion.finish());
  assert.equal(scene.querySelectorAll("[data-bell-cast]").length,0);
  const retry=await w.BattleMotion.beginBattleAction(battle,actor,event);
  const stopped=retry.segments(()=>assert.fail("skip must not invent a hit"));
  battle.skip=true;
  w.BattleMotion.cancelBattleMotion(battle);
  assert.equal(await stopped,false);
  assert.equal(battle.contactAt,null);
  assert.equal(scene.querySelectorAll("[data-bell-cast]").length,0);
  assert.ok(!body.style.translate);
  assert.equal(callbacks.size,0);
});
