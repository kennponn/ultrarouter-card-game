/* Server replay adapter. Source combat runs only in the server Node worker. */
(function(root){
  'use strict';
  const numeric=['hp','maxHp','atk','spAtk','def','spDef','spd','cr','cd','ehr','res','rage','shield','slow','slowT','stunT','silenceT','taunt','defBreak','defBreakT','atkUp','atkUpT','defUp','defUpT','dot','dotT','reflectPct','reflectT'];
  const keep=new Set([...numeric,'uid','slot','position','side','girlId','name','img','elem','atkType','boss','monsterId','bossRole','level','awakening','branch','alive','extra','poison_layers','joinery','combatState','identity','monsterStates','healCut','healCutT','shieldCut','shieldCutT','counterCut','counterCutT']);
  function compact(value,depth=0,key=''){
    if(depth>5)return undefined;
    if(Array.isArray(value)){const items=value.map(x=>compact(x,depth+1)).filter(x=>x!==undefined);return items.length?items:undefined;}
    if(value&&typeof value==='object'){const pairs=Object.entries(value).filter(([k])=>!['once','used','turn','roundHits'].includes(k)).map(([k,v])=>[k,compact(v,depth+1,k)]).filter(([,v])=>v!==undefined);return pairs.length?Object.fromEntries(pairs):undefined;}
    if(value===0&&['slot','flankSlot','col','column','turns'].includes(key))return 0;
    return value===null||value===false||value===0||value===''?undefined:value;
  }
  function snapshot(u,round){
    for(const k of numeric)if(u[k]!==undefined)u[k]=Math.round(u[k]);
    if(u.slot!==undefined)u.position=u.slot;
    for(const [kind,key]of [['heal_cut','healCut'],['shield_cut','shieldCut'],['counter_cut','counterCut']]){
      const cut=(u.equipment?.state||u.equipment)?.cuts?.[kind],turns=cut?Math.max(0,cut.until-round+1):0;
      u[key]=turns?Math.round(cut.value):0;u[key+'T']=turns;
    }
    if(u.peg!==undefined)u.joinery={peg:u.peg,cooldown:u.skillCooldown,field_until:u.fieldUntilRound,pulses:(u.pulses||[]).map(p=>({id:p.id,owner:p.owner,countdown:p.countdown,power:p.power,derived:!!p.derived})),mark:u.mark,rescue_used:!!u.rescueUsed,guard:u.rescueGuardT,reduction:Math.round(u.reduction||0),suppressed:u.suppressedT,confused:u.confusedT,bound:u.boundT,heavy:u.heavyT,heal_block:u.healBlockT,invulnerable:u.invulnerableT,nullify:u.skillNullify};
    u.combatState={};for(const k of ['s','company','formation','dream','nightmares','dreamMarks','drowsy','sleepT','controlProtection','controlImmune']){const state=compact(u[k]);if(state!==undefined)u.combatState[k]=state;}
    if(u.formation&&u.girlId)u.identity={girlId:u.girlId,name:u.name,img:u.img,maxHp:u.maxHp,level:u.level,elem:u.elem,atkType:u.atkType};
    for(const k of Object.keys(u))if(!keep.has(k))delete u[k];
    return u;
  }
  // Optional presentation cues cross the typed Go boundary. Never transmit
  // mutable combat objects, authoring data or a second source of HP changes.
  const visualKeys=['anchor','banished','beam04','blade','braced','confused','cracks','crane26','delta','echo','encore','grip','intercept',
    'legion27','locked04','lot04','pierced','recalled','rift23','river','soulStrike','summon26','swapped','swapped20','veil24',
    'whaleCount','whaleBite','whaleSummon','taut','dry','shells','alone','asleep','doorClosed'];
  const monsters=new Map((root.FrostMonsterCatalog?.cards||[]).map(m=>[m.id,m]));
  const monsterSkills=new Map([...monsters.values()].flatMap(m=>m.skills.map(s=>[s.id,s])));
  function normalize(b){
    for(const u of [...b.allies,...b.waves.flat()]){
      const monster=monsters.get(u.girlId);
      if(monster && !u.monsterId){u.monsterId=monster.id;u.img=monster.battleImg;}
      snapshot(u,0);
    }
    // Both campaign and tower use a cast, its effects, then an empty turn
    // marker. Present one animation and leave every settlement in order.
    for(const e of b.events){
      if(e.kind==='monster-cast'){
        e.kind='action';e.skill=monsterSkills.get(e.skill_key)?.type==='主动';e.duration_ms=e.skill?1680:1070;
      }else if(e.monster&&e.kind==='action'&&!e.passive&&!e.targets?.length){
        e.kind='monster-settle';e.passive=true;e.skill_key='';e.duration_ms=0;
      }
    }
    for(const [i,e]of b.events.entries()){
      e.seq=i+1;e.wave=Math.max(0,e.wave||0);e.round=Math.max(0,e.round||0);e.duration_ms=Math.max(0,Math.round(e.duration_ms||0));
      e.src||='';e.targets||=[];e.units||=[];e.skill_key||=e.skill?'skill':'normal';
      const cues=Object.fromEntries(visualKeys.filter(k=>e[k]!=null).map(k=>[k,e[k]]));
      if(e.monster && e.kind==='action' && !e.passive){
        cues.monsterTargets=(e.detail?.targets||[]).filter(uid=>typeof uid==='string');
        const records=[];
        for(let j=i+1;j<b.events.length;j++){
          const next=b.events[j];
          if(next.kind==='monster-settle'||(next.kind==='action'&&!next.passive)||next.round!==e.round)break;
          if(!next.monster)continue;
          if(next.detail){
            const item={kind:next.kind};
            for(const k of ['src','target','skill','uid','status','owner','damage','amount','absorbed','x','y','turns','counter','reflection','object','dodged','forced','swap','field','side','reason','indirect']){
              const value=next.detail[k];
              if(['string','number','boolean'].includes(typeof value))item[k]=value;
            }
            records.push(item);
          }else for(const h of next.targets||[])records.push({kind:'damage',src:next.src,target:h.uid,damage:h.damage,absorbed:h.absorbed});
        }
        if(records.length)cues.monsterCues=records;
      }
      if(Object.keys(cues).length)e.fxContext=cues;
      for(const u of e.units)snapshot(u,e.round);
      // The source can move into a fallen unit's tile. The existing player
      // keeps six distinct DOM slots, so park only the fallen display in an
      // unused slot; living combat positions are never changed.
      for(const team of [b.allies,b.waves[e.wave]||[]]){
        const ids=new Set(team.map(u=>u.uid)),group=e.units.filter(u=>ids.has(u.uid)),used=new Set(group.filter(u=>u.alive).map(u=>u.position));
        for(const u of group.filter(u=>!u.alive)){if(used.has(u.position))u.position=[0,1,2,3,4,5].find(slot=>!used.has(slot));used.add(u.position);}
      }
      for(const h of e.targets.flatMap(hit=>[hit,...(hit.parts||[])])){
        for(const k of ['revived','ferryDebt','ravenBite','fox19','summon19','stored26','overheal'])if(k in h)h[k]=!!h[k];
        if(h.cleansed?.length)h.didCleanse=true;
        for(const [from,to]of [['hpSet','hp_set'],['healthSet','hp_set'],['rageDelta','rage_delta'],['shieldRemoved','shield_removed']])if(h[from]!==undefined){h[to]=h[from];delete h[from];}
        for(const k of ['damage','heal','shield','absorbed','hp_set','self_heal','reflected','rage_delta','shield_removed'])if(h[k]!==undefined)h[k]=Math.round(h[k]);
        for(const k of ['blocked','cost','rescued','crit'])if(h[k]!==undefined)h[k]=!!h[k];
      }
    }
    b.duration_ms=b.events.reduce((n,e)=>n+e.duration_ms,0);
    return b;
  }
  root.FrostBattleReport={normalize,snapshot};
  for(const name of ['FrostTowerServer','FrostMigrationServer'])if(root[name]){
    const original=root[name].simulate;root[name]={simulate:input=>normalize(original(input))};
  }
})(typeof window==='undefined'?globalThis:window);
