const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{spawnSync}=require('node:child_process');
const bundle=JSON.parse(fs.readFileSync('backend/model/catalogs/gacha_tower_runtime.json','utf8'));
const go=fs.readFileSync('backend/model/gacha_tower_runtime.go','utf8');
const bootstrap=go.match(/const towerNodeBootstrap\s*=\s*`([^`]+)`/)[1];
const team=['c24','c11','c05','c14','xs078','c26'];
const request={team,floor:150,seed:196613,blessing:'edge',path:Array(10).fill('blade'),equipment:{},nativeUnits:team.map((girlId,slot)=>({star:12,unit:{girlId,slot,level:80,hp:50000,maxHp:50000,atk:12000,spAtk:8000,def:3000,spDef:2500,spd:1000,cr:40,cd:100,ehr:0,res:60,rage:20,shield:5000,img:'assets/test.webp'}}))};
test('the exact server subprocess bootstrap executes the embedded calibrated engine and produces replay-safe types',()=>{
  const r=spawnSync(process.execPath,['--max-old-space-size=256','-e',bootstrap],{input:JSON.stringify({scripts:bundle.scripts,request}),encoding:'utf8',timeout:25000,maxBuffer:32*1024*1024});
  assert.equal(r.status,0,r.stderr);const report=JSON.parse(r.stdout);assert.equal(report.version,2);assert.equal(report.allies.length,6);assert.equal(report.waves[0].length,6);assert(report.events.length);assert(report.rounds<=30);
  for(const u of [...report.allies,...report.waves.flat()])for(const k of ['hp','maxHp','atk','def','spd','rage','shield','level','cr','cd','ehr','res'])assert(Number.isInteger(u[k]),k);
  for(const e of report.events){assert(Number.isInteger(e.seq));assert(Number.isInteger(e.round));for(const hit of e.targets||[]){if(hit.blocked!==undefined)assert.equal(typeof hit.blocked,'boolean');assert(!('hpSet'in hit));assert(!('rageDelta'in hit));for(const k of ['damage','heal','shield','absorbed','hp_set','self_heal','reflected','rage_delta'])if(hit[k]!==undefined)assert(Number.isInteger(hit[k]),k);}}
});
test('current tower snapshots grow enemies while native allies and historical snapshots keep their own stats',()=>{
  const starGrowthRules=JSON.parse(fs.readFileSync('backend/model/catalogs/gacha_cultivation.json','utf8')).star_growth;
  const simulate=input=>{
    const r=spawnSync(process.execPath,['--max-old-space-size=256','-e',bootstrap],{input:JSON.stringify({scripts:bundle.scripts,request:input}),encoding:'utf8',timeout:25000,maxBuffer:32*1024*1024});
    assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
  };
  const old=simulate(request),current=simulate({...request,starGrowthRules});
  assert.deepEqual(current.allies,old.allies,'account card stats are supplied by Go and must not be amplified again');
  for(const [i,u]of current.waves[0].entries()){
    const previous=old.waves[0][i];assert.equal(u.girlId,previous.girlId);
    for(const stat of ['maxHp','atk','spAtk','def','spDef','spd'])assert(u[stat]>previous[stat],`${u.girlId} ${stat}`);
  }
  assert.deepEqual(simulate(request),old,'historical snapshots remain deterministic after a current-rule battle');
});
test('embedded tower retains all 500 generated floors, exact 80/90 boundary and no client-executable scripts',()=>{
  assert.equal(bundle.version,'tower-2');assert.equal(bundle.floors.length,500);assert.equal(bundle.floors[149].targetLevel,80);assert.equal(bundle.floors[150].targetLevel,90);
  assert(go.includes('gachaSquadUnits(t.Locked.state()'));assert(go.includes('cryptorand.Read(seed[:]'));assert(go.includes('gachaTowerDesign.Scripts'));assert(!go.includes('in.Config'));
});
test('tower encounters apply 80 percent to enemy stats after the floor modifiers',()=>{
  const previousScripts=bundle.scripts.map(script=>script.replace('const strength=.8;','const strength=1;'));
  assert.ok(previousScripts.some((script,i)=>script!==bundle.scripts[i]));
  const run=scripts=>{
    const result=spawnSync(process.execPath,['--max-old-space-size=256','-e',bootstrap],{input:JSON.stringify({scripts,request}),encoding:'utf8',timeout:25000,maxBuffer:32*1024*1024});
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout);
  };
  const previous=run(previousScripts),current=run(bundle.scripts);
  assert.deepEqual(current.allies,previous.allies);
  for(const [slot,enemy] of current.waves[0].entries()){
    const old=previous.waves[0][slot];
    for(const stat of ['maxHp','atk','spAtk','def','spDef','spd','shield']){
      assert.ok(Math.abs(enemy[stat]-old[stat]*.8)<=1,`${stat} on slot ${slot}`);
    }
  }
});
