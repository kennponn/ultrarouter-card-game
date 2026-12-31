/* Text/data import only. Images are copied as opaque files, never decoded. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),source=process.argv[2],atlas=process.argv[3];
if(!source||!atlas)throw Error('Usage: node scripts/sync-migration.cjs BATTLE_SOURCE ATLAS_SOURCE');
const read=p=>fs.readFileSync(p,'utf8'),json=p=>JSON.parse(read(p));
const write=(p,s)=>{p=path.join(root,p);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s);};
const output=(p,v)=>write(p,JSON.stringify(v,null,2)+'\n');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const h={};h.window=h;h.globalThis=h;vm.createContext(h);
for(const f of ['catalog.js','sequences.js'])vm.runInContext(read(path.join(source,'content/monsters',f)),h);
const monsters=h.FrostMonsterCatalog.cards,sequences=h.FrostMonsterSequences;
const rankingText=read(path.join(atlas,'怪物强度/data/ranking.csv'));
const ranks=rankingText.trim().split(/\r?\n/).slice(1).map(line=>{const a=line.split(',');return {id:a[1],rank:+a[0],score:+a[4]};});
// The shared engine explicitly reports gaps for copying unique card resources,
// replaying card actions and reversing/randomizing their target selection.
// Keep those four creatures in the source bestiary, but do not issue incomplete
// encounters. The remaining candidates retain their original ranking order.
const deferred={m002:'人物行动复演',m003:'人物随机指向',m031:'人物独有资源技能复制',m058:'人物指向反转'};
const weak=ranks.filter(r=>!deferred[r.id]).sort((a,b)=>b.rank-a.rank),byId=Object.fromEntries(monsters.map(m=>[m.id,m]));
const doc=read(path.join(atlas,'data/source/60级之后副本地图重设计.md'));
const summaries=[...doc.matchAll(/^\| (c\d+) \| (\d+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm)];
const sections=[...doc.matchAll(/^### \d+｜Lv\.(\d+) ([^\n]+)\n([\s\S]*?)(?=^### |^## |$(?![\s\S]))/gm)];
if(summaries.length!==19||sections.length!==19)throw Error('Expected 19 complete chapters');
const legacy=json(path.join(root,'backend/model/catalogs/gacha_high_seas.json'));
const environments=['daylight','wetland','daylight','wetland','open','night','night','daylight','daylight','wetland','wetland','wetland','night','night','night','night','daylight','daylight','daylight'];
const chapters=sections.map((s,index)=>{
  const summary=summaries[index],body=s[3],field=name=>body.match(new RegExp('\\*\\*'+name+'：\\*\\* ([^\\n]+)'))?.[1]||'';
  const level=+s[1],maxIndex=Math.round(8+index*(weak.length-9)/18),boss=weak[maxIndex],deputy=weak[maxIndex-1];
  const locale=s[2].split('·')[0],pool=weak.slice(0,Math.max(6,maxIndex-1)).map(r=>({...r,habitat:byId[r.id].habitat.includes(locale)}));
  pool.sort((a,b)=>Number(b.habitat)-Number(a.habitat)||a.rank-b.rank);
  const rows=[...body.matchAll(/^\| (普通|困难|噩梦)(\d+) \| ([^|]+) \| ([^|]+) \|$/gm)];
  if(rows.length!==8)throw Error('Incomplete chapter '+s[2]);
  const routes={story:[],hard:[],nightmare:[]},nodes={};
  for(const row of rows){
    const tier=['普通','困难','噩梦'].indexOf(row[1]),mode=['story','hard','nightmare'][tier],n=+row[2],final=n===[3,3,2][tier];
    const team=Array.from({length:6},(_,slot)=>pool[(index+n+tier*2+slot)%pool.length].id);
    if(final){team[1]=boss.id;team[4]=deputy.id;for(const slot of [0,2,3,5]){const used=team.slice(0,slot);let p=(index+n+tier+slot)%pool.length;while(used.includes(pool[p].id)||[boss.id,deputy.id].includes(pool[p].id))p=(p+1)%pool.length;team[slot]=pool[p].id;}}
    if(new Set(team).size!==6)throw Error('Duplicate formation');
    const id=`v${index+5}${['s','h','n'][tier]}${n}`;
    routes[mode].push(row[3].trim());nodes[id]={name:row[3].trim(),description:row[4].trim(),team,boss:final?boss.id:'',deputy:final?deputy.id:'',level:Math.min(150,level+n-1+tier*3)};
  }
  return {id:summary[1],image:`assets/maps/migration/${summary[1]}.webp`,level,name:s[2].trim(),landmark:summary[5].trim(),theme:summary[6].trim(),description:field('地图短描述'),story:field('地图长描述'),route:field('地图动线'),encounter:field('遭遇与机制'),outcome:field('本章成果'),art:index,environment:environments[index],boss:boss.id,deputy:deputy.id,bossRank:boss.rank,deputyRank:deputy.rank,nodes,routes,card:legacy[index].card};
});
// The upstream atlas has three ordinary nodes. The game owns the eight-node
// scripts and formations from Lv105 onward. Never truncate them on reimport.
const localBook=json(path.join(root,'backend/model/catalogs/gacha_migration.json'));
for(const chapter of chapters.filter(c=>c.level>=105)){
  const local=localBook.chapters.find(c=>c.id===chapter.id);
  if(local?.routes.story.length!==8)throw Error('Missing extended story '+chapter.id);
  const prefix='v'+chapter.id.slice(1)+'s';
  const story=Object.fromEntries(local.routes.story.map((name,index)=>{
    const id=prefix+(index+1),node=local.nodes[id];
    if(node?.name!==name || node.team.some(m=>!byId[m]||deferred[m]))throw Error('Invalid local node '+id);
    if(index===7&&(node.boss!==chapter.boss||node.deputy!==chapter.deputy))throw Error('Review changed finale '+id);
    return [id,node];
  }));
  chapter.nodes={...story,...Object.fromEntries(Object.entries(chapter.nodes).filter(([id])=>!id.startsWith(prefix)))};
  chapter.routes.story=local.routes.story;
  for(const key of ['theme','description','route','story','outcome'])chapter[key]=local[key];
}
const manifest={version:'migration-1',title:'百骸迁居录',atlas:'assets/maps/migration/chapters-atlas.webp',columns:5,rows:4,chapters,monsters:Object.fromEntries(monsters.map(m=>[m.id,{...m,rank:ranks.find(r=>r.id===m.id)?.rank,portrait:m.battleImg}]))};
output('backend/model/catalogs/gacha_migration.json',manifest);
// The voyage popover only displays the active move (or a normal attack).
// Keep the full monster definition and artwork notes out of startup JS.
function migrationDisplay(book) {
  const monsters = Object.fromEntries(Object.entries(book.monsters).map(([id, m]) => {
    const active = m.skills.find(s => s.type === '主动') || m.skills.find(s => s.type === '普攻');
    const skills = active ? [{name:active.name, type:active.type, description:active.description || active.text}] : [];
    return [id, {id, name:m.name, portrait:m.portrait, rank:m.rank, mechanic:m.mechanic, skills}];
  }));
  return {...book, monsters};
}
write('frontend/js/data/migration.js',`/* Generated text catalog; server still owns unlocks, formations and results. */\nglobalThis.MigrationCatalog = ${JSON.stringify(migrationDisplay(manifest))};\n`);
for(const f of ['catalog.js','sequences.js'])write('content/monsters/'+f,read(path.join(source,'content/monsters',f)));
write('frontend/js/data/monster-sequences.js',read(path.join(source,'content/monsters/sequences.js')));
const used=new Set(chapters.flatMap(c=>Object.values(c.nodes).flatMap(n=>n.team)));
for(const id of used){if(!sequences[id])throw Error('Missing sequence: '+id);for(const relative of [byId[id].battleImg,sequences[id].file]){if(!relative.startsWith(`content/monsters/${id}/`)||relative.includes('..'))throw Error('Invalid asset path');const dest=path.join(root,relative);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(source,relative),dest);}}
// Combat scripts are imported by sync-battle-source.py for all modes.
const sources={1:'content/monsters/catalog.js',14:'battle/monsters/rules.js',15:'battle/monsters/combat.js',16:'battle/tower/mixed.js'};
const hashes=Object.fromEntries(Object.values(sources).map(f=>[f,hash(read(path.join(source,f)))]));
output('docs/地图扩展设计/导入记录.json',{date:'2026-12-06',version:manifest.version,chapters:19,stages:chapters.reduce((n,c)=>n+Object.keys(c.nodes).length,0),usedMonsters:[...used].sort(),deferredMonsters:deferred,documentSha256:hash(doc),rankingSha256:hash(rankingText),sourceTextHashes:hashes,imagesInspected:false,balanceSimulations:0,notes:['排名只用于选怪，未当作属性倍率','每关一场六单位战斗，普通／困难／噩梦收官关均为双Boss','保留原关卡ID、奖励来源和解锁依赖','未完整桥接人物交互的四种怪物不编入本次关卡，其余候选保持原强度顺序']});
write('docs/地图扩展设计/章节与Boss.md','# 章节与 Boss\n\n排名数字越小表示原图鉴测得的综合强度越高。各怪按对应等级培养，排名不参与伤害乘算。\n\n|章节|等级|地图|正 Boss（排名）|副 Boss（排名）|\n|---|---|---|---|---|\n'+chapters.map(c=>`|${c.id}|${c.level}|${c.name}|${byId[c.boss].name}（${c.bossRank}）|${byId[c.deputy].name}（${c.deputyRank}）|`).join('\n')+'\n');
console.log(JSON.stringify({chapters:chapters.length,stages:chapters.reduce((n,c)=>n+Object.keys(c.nodes).length,0),monsters:used.size}));
