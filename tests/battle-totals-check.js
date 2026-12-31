const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const {JSDOM} = require("jsdom");
const read = f => fs.readFileSync(f, "utf8");

test("both teams share a scale, keep exact labels and handle empty categories safely", t => {
  const dom = new JSDOM("<body></body>");
  t.after(() => dom.window.close());
  const {document} = dom.window;
  const ctx = {window:dom.window,document,esc:s=>String(s).replaceAll("<","&lt;")};
  const render = vm.runInNewContext(read("frontend/js/features/battle/battle.js")+";battleStatsMarkup",ctx);
  const report = {stats:{cards:[[{name:"<svg>",damage:200,taken:15,healing:1000,shielding:5}], [{name:"乙",damage:100,wave:2}]]}};
  document.body.innerHTML = render(report,true,["我方","敌方"]);
  assert.ok(document.querySelector("details").open);
  assert.equal(document.querySelector("svg"),null);
  assert.equal(document.querySelectorAll(".bt-line").length,10);
  assert.deepEqual([...document.querySelectorAll(".bt-damage b")].map(el=>el.style.width),["100%","50%"]);
  assert.equal(document.querySelector(".bt-healing output").textContent,"1,000");
  assert.equal(document.querySelector(".bt-absorbed b").style.width,"0%");
  assert.doesNotMatch(document.body.textContent,/第 2 波/);
  assert.equal(render({}),"");
  assert.doesNotMatch(read("index.html"),/battle-log|toggleBattleLog/);
});

test("PvE merges all waves before scaling and excludes the other team's rows and totals", t => {
  const dom = new JSDOM("<body></body>");
  t.after(() => dom.window.close());
  const {document} = dom.window;
  const render = vm.runInNewContext(read("frontend/js/features/battle/battle.js")+";battleStatsMarkup",{window:dom.window,document,esc:String});
  const report = {stats:{unattributed:[3,17],cards:[[
    {girl_id:"hero",name:"甲",wave:1,damage:40,taken:5,healing:6,absorbed:7,shielding:8},
    {girl_id:"hero",name:"甲",wave:2,damage:60,taken:4,healing:3,absorbed:2,shielding:1},
    {girl_id:"other",name:"甲",wave:2,damage:50}
  ],[{uid:"e1",name:"守卫",wave:1,damage:600},{uid:"e1",name:"首领",wave:2,damage:800}]]}};
  const before = JSON.stringify(report);
  document.body.innerHTML = render(report,true);
  assert.equal(document.querySelectorAll(".bt-teams section").length,1);
  assert.doesNotMatch(document.body.textContent,/第\s*\d+\s*波|守卫|首领|双方|敌方/);
  assert.match(document.querySelector("h4").textContent,/总伤害 153/);
  assert.deepEqual([...document.querySelectorAll(".bt-damage b")].map(el=>el.style.width),["100%","50%"]);
  assert.deepEqual([...document.querySelectorAll("li:first-child output")].map(el=>el.textContent),["100","9","9","9","9"]);
  document.body.innerHTML = render(report,true,["进攻方","防守方"]);
  assert.equal(document.querySelectorAll(".bt-teams section").length,2);
  assert.match(document.body.textContent,/防守方 总伤害 1,417/);
  assert.equal(document.querySelectorAll("li").length,4);
  assert.equal(JSON.stringify(report),before);
});

test("rank percentage curves only accelerate the top grade after 15",()=>{
  for(const [kind,top,lower] of [["gems","stellar","red"],["chips-v4","origin","chaos"],["curios","apocalypse","galaxy"]]){
    const fn=vm.runInNewContext(read("frontend/js/features/progression/"+kind+".js")+";"+kind.split("-")[0]+"RankSteps",{window:{},document:{addEventListener(){}}});
    assert.deepEqual([15,16,19,20,25,60].map(rank=>fn({quality:top,rank})),[14,15.5,20,23.5,33,99.5]);
    assert.equal(fn({quality:lower,rank:60}),59);
  }
});
