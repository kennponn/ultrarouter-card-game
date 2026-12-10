const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {scriptPath}=require('./helpers/game-source.cjs');
const catalog=name=>JSON.parse(fs.readFileSync(`backend/model/catalogs/gacha_${name}.json`,'utf8'));
const profile=Object.fromEntries(['gems','chips_v4','equipment','artifact_grades','cultivation','items'].map(k=>[k,catalog(k)]));
const basic=new Set(['atk','hp','def','defense','spd','cr','cd']);
function fixture(){
 const calls=[],view={id:'c01',tab:'gems',slot:1,item:'',epoch:1};
 const save={girls:{c01:{star:6,level:60,sockets:9,gems:[],chips:[]}},mats:{gem_dust:99999,chip_dust:99999},gem_inventory:{},chip_inventory:{}};
 const ctx=vm.createContext({Store:{profile,sessionEpoch:1,ready:()=>true,mutate:async(...a)=>{calls.push(a);return null;}},save,esc:String,window:{confirm:()=>true},document:{querySelector:()=>null,querySelectorAll:()=>[]}});
 const api=vm.runInContext(['data','atelier','workshop','gems','chips-v4','reform'].map(n=>fs.readFileSync(scriptPath(n),'utf8')).join('\n;')+'\n;SAVE=save;({gemTemplate,gemKey,gemIdentity,gemBonuses,gemSetLedger,gemAction,chipTemplate,chipKey,chipIdentity,chipFlat,chipAction,artifactPoolItems,workshopSlotInfo,workshopRefinementInfo,chipWorkshopPanel,artifactIdentity,setView(v){workshopView=v;}})',ctx);
 api.setView(view);return {api,calls,view,save};
}
test('all old gem IDs remain basic at every quality and maximum growth, including stored rolls',()=>{
 const {api}=fixture();
 for(const family of ['ruby','jade','sapphire','wind','amethyst'])for(const q of profile.gems.qualities){
  const i={...api.gemTemplate(family,q.id),level:150,rank:60};
  assert.equal(i.rolls.length,0,'new basic copies have no hidden random identity');
  const b=api.gemBonuses(i);assert.ok(Object.values(b.flat).some(v=>v>0));assert.equal(b.subs.length,0);
  assert.ok(Object.keys(b.bonus).every(k=>basic.has(k)),family);
  assert.ok(api.gemIdentity(api.gemKey(i)));
 }
 const retained='g2:ruby:red:thirst:150:60:0:leech,rage:80';
 const i=api.gemIdentity(retained);assert.ok(i);assert.equal(api.gemKey(i),retained);
 assert.equal(api.gemBonuses(i).bonus.leech,undefined);
 for(const key of ['ruby','ruby@12','ruby~red!150.60','edge_1','aegis_3@12','tempo_6~red!150.60'])assert.ok(api.artifactIdentity(key),key);
});
test('new effect families retain mechanics and original families expose only basic catalog bonuses',()=>{
 for(const [old,fresh,effect] of [['ruby','cinder','cast_refund'],['jade','verdant','overflow'],['sapphire','tideglass','crit_reduce'],['wind','stormglass','rage_store'],['amethyst','nightprism','crit_next_skill']]){
  const {api}=fixture(),i={...api.gemTemplate(fresh,'stellar'),level:150,rank:60};
  assert.ok(api.gemBonuses(i).bonus[effect]>0,fresh);
  assert.notEqual(profile.gems.families[old].name,profile.gems.families[fresh].name);
  assert.ok(profile.gems.sets[old].every(t=>Object.keys(t).every(k=>basic.has(k))));
 }
 for(const [old,fresh] of [['edge','nova'],['aegis','bastion'],['tempo','flux']]){
  assert.ok(profile.chips_v4.families[old].basic_only);
  assert.ok(profile.chips_v4.families[fresh].milestones.some(m=>Object.keys(m).length));
  assert.ok(Object.values(profile.chips_v4.pairs).every(p=>!p.families.includes(old)));
 }
 for(const family of Object.values(profile.artifact_grades.families))assert.ok([family.rank_effect,...family.rare].every(e=>basic.has(e.effect)));
});
test('legacy gems cannot supply resonance, completion or alliance thresholds for new gems',()=>{
 const {api}=fixture(),old=api.gemKey(api.gemTemplate('ruby','red')),fresh=api.gemKey(api.gemTemplate('cinder','red'));
 const html=api.gemSetLedger({gems:[...Array(7).fill(old),fresh,fresh]});
 assert.doesNotMatch(html,/当前：绯红|已激活联盟|三合圆满 ×1.2/);
 const allNew=api.gemSetLedger({gems:[fresh,fresh,fresh]});assert.match(allNew,/当前：绯红/);
});
test('basic equipment hides special cultivation and client refuses inactive paid actions',async()=>{
 const {api,save,view,calls}=fixture();
 save.girls.c01.gems=[api.gemKey({...api.gemTemplate('ruby','red'),level:150,rank:60})];
 const gemHTML=api.workshopRefinementInfo(view,api.workshopSlotInfo(view));
 assert.match(gemHTML,/data-basic-artifact/);assert.doesNotMatch(gemHTML,/data-gem-tendency-card|data-gem-reforge-wrap/);
 await api.gemAction('reforge');await api.gemAction('tune');assert.equal(calls.length,0);
 view.tab='chips';save.girls.c01.chips=[api.chipKey({...api.chipTemplate('edge','red',1),program:'edge_1',modules:['attack','health'],level:150})];
 const chipHTML=api.chipWorkshopPanel(view,{});assert.match(chipHTML,/data-basic-artifact/);assert.doesNotMatch(chipHTML,/data-chip-program-card|data-chip-frequency|data-chip-module-card/);
 for(const a of ['program','frequency','reforge','choose'])await api.chipAction(a);
 assert.equal(calls.length,0);
});
test('expanded pools and icon mappings cover each new family without reusing old identities',()=>{
 assert.equal(Object.values(profile.gems.families).filter(f=>!f.core).length,10);
 for(const band of ['offense','guard','rhythm'])assert.equal(Object.values(profile.chips_v4.families).filter(f=>!f.core&&f.band===band).length*6,24);
 const manifest=JSON.parse(fs.readFileSync('assets/ui/items/manifest.json','utf8'));
 for(const id of ['cinder','verdant','tideglass','stormglass','nightprism','nova','bastion','flux'])assert.equal(manifest.sprites[id].sheet,'expansion');
 assert.ok(fs.statSync('assets/ui/items/expansion-icons.webp').size>0);
});
test('quality floors fix the player report and cross-slot initial inversions',()=>{
 const {api}=fixture();
 assert.equal(api.chipFlat(api.chipTemplate('regen','white',1)).atk,120);
 assert.equal(api.chipFlat(api.chipTemplate('aegis','orange',1)).atk,720);
 assert.equal(api.chipFlat(api.chipTemplate('aegis','green',6)).atk,121);
 const ruby=api.gemTemplate('ruby','purple'),orbit=api.gemTemplate('orbit','gold');
 ruby.level=orbit.level=150;ruby.rank=orbit.rank=60;
 assert.ok(api.gemBonuses(orbit).flat.atk>api.gemBonuses(ruby).flat.atk);
 const fresh=api.gemTemplate('cinder','red');fresh.legacy=80;
 assert.equal(api.gemBonuses(fresh).flat.atk,880,'legacy credit remains additive');
});
test('all families and slots keep every shared fixed stat strictly ordered by quality',()=>{
 const {api}=fixture();
 for(const [level,rank] of [[1,1],[2,1],[20,10],[75,35],[150,60]])for(const kind of ['gems','chips_v4']){
  const r=profile[kind],ranges=[];
  for(const [grade,q] of r.qualities.entries()){
   const current={};
   for(const [family,f] of Object.entries(r.families)){
    if(f.core&&grade<3)continue;
    for(let slot=1;slot<=(kind==='gems'?1:6);slot++){
     const i={...(kind==='gems'?api.gemTemplate(family,q.id):api.chipTemplate(family,q.id,slot)),level,rank};
     const flat=kind==='gems'?api.gemBonuses(i).flat:api.chipFlat(i);
     for(const [stat,value] of Object.entries(flat)){current[stat]??={min:Infinity,max:-Infinity};current[stat].min=Math.min(current[stat].min,value);current[stat].max=Math.max(current[stat].max,value);}
    }
   }
   ranges.push(current);
   if(grade)for(const stat of Object.keys(current))if(ranges[grade-1][stat])assert.ok(current[stat].min>ranges[grade-1][stat].max,`${kind}/${q.id}/${level}/${rank}/${stat}`);
  }
 }
});
test('campaign and tower equipment stats agree with the workshop for every expanded family',()=>{
 const {api}=fixture(),plain=v=>JSON.parse(JSON.stringify(v));
 for(const name of ['tower','migration']){
  const bundle=catalog(`${name}_runtime`),scope=vm.createContext({});
  for(const index of [10,11])vm.runInContext(bundle.scripts[index],scope);
  const rules=scope.FrostEquipmentRules;
  for(const [family,f] of Object.entries(profile.gems.families))for(const q of profile.gems.qualities){
   if(f.core&&['white','green','blue'].includes(q.id))continue;
   for(const [level,rank] of [[1,1],[20,10],[150,60]]){
    const item={...api.gemTemplate(family,q.id),level,rank};
    assert.deepEqual(plain(rules.gemItem(item).flat),plain(api.gemBonuses(item).flat),`${name}/${family}/${q.id}/${level}/${rank}`);
   }
  }
  for(const [family,f] of Object.entries(profile.chips_v4.families))for(const q of profile.chips_v4.qualities){
   if(f.basic_only||f.core&&['white','green','blue'].includes(q.id))continue;
   for(let slot=1;slot<=6;slot++)for(const [level,rank] of [[1,1],[20,10],[150,60]]){
    const item={...api.chipTemplate(family,q.id,slot),level,rank};
    assert.deepEqual(plain(rules.chipItem(item).flat),plain(api.chipFlat(item)),`${name}/${family}/${q.id}/${slot}/${level}/${rank}`);
   }
  }
 }
});
test('fixed stats keep quality order at every level and every distinct rank multiplier',()=>{
 const scope=vm.createContext({Store:{profile}});
 const api=vm.runInContext(['gems','chips-v4'].map(n=>fs.readFileSync(scriptPath(n),'utf8')).join('\n;')+';({gemFixedStat,chipFixedStat})',scope);
 for(const kind of ['gems','chips_v4']){
  const gem=kind==='gems',r=profile[kind],scales={};
  const fields=gem?Object.values(r.families).map(f=>f.flat):[{atk:1},{hp:4},{def:.65},{atk:.6,hp:2.4},{hp:2.4,def:.4},{atk:.5,hp:2,def:.33}];
  for(const flat of fields)for(const [stat,scale] of Object.entries(flat))(scales[stat]??=new Set()).add(scale);
  // Fixed stats use only floor(rank / 10) or floor(rank / 5), so these
  // representatives cover every possible multiplier from rank 1 through 60.
  const ranks=[1,...Array.from({length:60/(gem?10:5)},(_,n)=>(n+1)*(gem?10:5))];
  for(let level=1;level<=150;level++)for(const rank of ranks)for(const [stat,values] of Object.entries(scales)){
   let prior=-Infinity;
   for(let grade=0;grade<r.qualities.length;grade++){
    const current=[...values].map(scale=>(gem?api.gemFixedStat:api.chipFixedStat)(grade,level,rank,stat,scale));
    assert.ok(Math.min(...current)>prior,`${kind}/${r.qualities[grade].id}/${level}/${rank}/${stat}`);
    prior=Math.max(...current);
   }
  }
 }
});
