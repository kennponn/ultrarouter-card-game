/* Server-only campaign adapter. No client-provided stats or outcomes. */
(function(root){
  'use strict';
  const copy=x=>JSON.parse(JSON.stringify(x));
  function simulate(input){
    if(!Array.isArray(input.nativeUnits)||!input.nativeUnits.length||input.nativeUnits.length>6||input.enemies?.length!==6)throw Error('Invalid campaign roster');
    if(!Object.hasOwn(root.FrostMonsterCombat.environments,input.environment))throw Error('Invalid campaign environment');
    const mixed=root.FrostTowerMixed,roster=mixed.roster(root.FrostRoster);
    const encounter={roster,prepare(all){
      for(const u of all){
        const source=(u.side==='ally'?input.nativeUnits:input.enemies).find(x=>x.unit.slot===u.initialSlot),v=source?.unit;
        if(!v||v.girlId!==u.girlId)throw Error('Campaign slot mismatch');
        for(const k of ['maxHp','atk','spAtk','def','spDef','spd','cr','cd','ehr','res','rage','shield']){const n=v[k]??0;if(!Number.isFinite(n)||n<0)throw Error('Invalid campaign stats');u[k]=n;}
        u.hp=u.maxHp;u.level=v.level;u.native=source;u.card={...u.card,level:v.level,star:source.star??1};
        if(source.skills&&u.girlId.startsWith('c'))u.card={...u.card,skills:copy(source.skills)};
      }
    },extend(ctx,all,rng,H){
      // Equipment descriptors supply triggered effects; native stats already
      // contain all flat/percent equipment growth, so restore before rules enter.
      for(const u of all){const v=u.native.unit;for(const k of ['maxHp','atk','spAtk','def','spDef','spd','cr','cd','ehr','res','rage','shield'])u[k]=v[k]??0;u.rage=Math.min(100,u.rage+(u.sourceOpeningRage||0));u.hp=u.maxHp;}
      const b=mixed.extend(ctx,all,rng,H,input.environment||'daylight');
      const old=Object.fromEntries(['adjustDamage','healingMultiplier','afterAction','afterDamage'].map(k=>[k,ctx[k]]));
      ctx.adjustDamage=(a,t,n,o,crit)=>{let value=old.adjustDamage?.(a,t,n,o,crit)??n;const s=a.native;if(s){if(o.skill)value*=1+(s.skillBoost||0);if(!a.girlId.startsWith('c')&&!o.passive&&!o.hostAwakening)value*=1+(o.skill?s.rageTraining||0:s.normalTraining||0);}return value;};
      ctx.healingMultiplier=(a,t,...args)=>(old.healingMultiplier?.(a,t,...args)??1)*(a.native?.healBoost??1);
      ctx.afterAction=(u,event,...args)=>{old.afterAction?.(u,event,...args);if(u.alive&&!event?.skipped){const gain=event?.skill?u.native?.castRefund||0:u.native?.rageBonus||0;if(gain)ctx.changeRage(u,gain,'cultivation');}};
      let reflecting=false;
      ctx.afterDamage=(a,t,hit,o)=>{
        old.afterDamage?.(a,t,hit,o);
        if(a.native?.lifeSteal&&a.alive&&hit.damage&&!root.FrostStarGrowth?.combinesLifeSteal(a))b.heal(a,a,hit.damage*a.native.lifeSteal);
        if(!reflecting&&t.native?.counter&&t.alive&&a.alive&&hit.damage&&!o.passive){reflecting=true;try{b.rawDamage(t,a,t.def*t.native.counter,{indirect:true,counter:true,reason:'培养反击'});}finally{reflecting=false;}}
        if(a.native?.dotChance&&t.alive&&hit.damage&&!o.passive&&rng()<a.native.dotChance){t.dot=Math.max(t.dot||0,Math.round(Math.min(t.maxHp*a.native.dotPct,H.effectiveAttack(a)*a.native.dotCap)));t.dotT=Math.max(t.dotT||0,3);}
      };
    }};
    const b=root.FrostEngine.simulateVersus({team:input.team,enemyTeam:input.enemies.map(x=>x.unit.girlId),seed:input.seed,statMode:'base',equipment:input.equipment,encounter,roundLimit:30});
    if(b.encounterGaps?.length)throw Error('Unimplemented campaign mechanic: '+b.encounterGaps.join('; '));
    // End-round triggers can change the final state after the last action.
    // Always end the stored replay at the same state used to decide victory.
    b.events.push({seq:b.events.length,kind:'state',wave:0,round:b.rounds,src:'',targets:[],duration_ms:0,units:b.finalUnits.map(u=>({...u,monsterStates:Object.entries(u.status||{}).map(([id,s])=>({id,name:root.FrostMonsterCombat.labels[id]||id,turns:Math.max(0,Math.round(s.turns||0))}))}))});
    for(const u of [...b.allies,...b.waves.flat()]){
      const native=(u.side==='ally'?input.nativeUnits:input.enemies).find(x=>x.unit.slot===u.slot);
      Object.assign(u,{img:native.unit.img,boss:!!native.unit.boss,monsterId:native.unit.monsterId||'',bossRole:native.unit.bossRole||'',level:native.unit.level});
      for(const k of ['hp','maxHp','atk','spAtk','def','spDef','spd','cr','cd','ehr','res','rage','shield'])if(u[k]!==undefined)u[k]=Math.round(u[k]);
    }
    for(const e of b.events){
      // The renderer accepts actions plus passive events, retaining the exact
      // monster skill key for the shared sequence sheet.
      if(e.kind==='monster-cast'){e.kind='action';const sk=root.FrostMonsterCatalog.cards.flatMap(m=>m.skills).find(s=>s.id===e.skill_key);e.skill=sk?.type==='主动';e.duration_ms=e.skill?1680:1070;}
      else if(e.monster&&e.kind==='action'&&!e.passive&&!e.targets?.length){e.kind='monster-settle';e.passive=true;e.skill_key='';e.duration_ms=0;}
      for(const u of e.units||[])for(const k of ['hp','rage','shield','slow','slowT','stunT','silenceT','taunt','defBreak','defBreakT','atkUp','atkUpT','defUp','defUpT','dot','dotT','reflectPct','reflectT'])if(u[k]!==undefined)u[k]=Math.round(u[k]);
      for(const hit of e.targets||[]){
        for(const [from,to]of [['hpSet','hp_set'],['rageDelta','rage_delta']])if(hit[from]!==undefined){hit[to]=hit[from];delete hit[from];}
        for(const k of ['damage','heal','shield','absorbed','hp_set','self_heal','reflected','rage_delta'])if(hit[k]!==undefined)hit[k]=Math.round(hit[k]);
        for(const k of ['blocked','cost','rescued','crit'])if(hit[k]!==undefined)hit[k]=!!hit[k];
      }
    }
    return {version:2,allies:b.allies,waves:b.waves,events:b.events,win:b.win,stars:b.win?1+Number(b.alive_n===b.allies.length)+Number(b.rounds<=input.starRound):0,rounds:b.rounds,alive_n:b.alive_n,total_n:b.allies.length,duration_ms:b.events.reduce((n,e)=>n+(e.duration_ms||0),0),material_bonus:input.materialBonus||0,gold_bonus:input.goldBonus||0,timed_out:!!b.timed_out};
  }
  root.FrostMigrationServer=Object.freeze({simulate});
})(typeof window==='undefined'?globalThis:window);
