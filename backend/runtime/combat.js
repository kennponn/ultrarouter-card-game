/* Server native encounter bridge: source actions, persistent multi-wave state. */
(function(root){
  'use strict';
  const C=root.FrostServerCombatCore,copy=x=>JSON.parse(JSON.stringify(x)),live=a=>a.filter(u=>u.alive);
  const stats=['hp','maxHp','atk','spAtk','def','spDef','spd','cr','cd','ehr','res','rage','shield'];
  const carryKeys=['actions','casts','hits','crits','shieldUses','brokenUses','reset40','reset50','extraNormals','extraAction','rescued','uses','curioFirst','curioStarted'];
  // Go projects trained multipliers but omits the text read by monster
  // rules. Keep the catalog's skill set (the Go struct has empty slots).
  function trainedSkills(card,projected){
    return Object.fromEntries(Object.entries(card.skills).map(([key,skill])=>
      [key,projected[key]?{...skill,...projected[key]}:skill]));
  }
  function unit(row,side,wave){
    const v=row.unit,card=v.girlId&&root.FrostRoster.getCard(v.girlId);
    if(!v||!Number.isInteger(v.slot)||v.slot<0||v.slot>5||v.girlId&&!card)throw Error('Invalid server unit');
    for(const k of ['hp','maxHp','atk','def','spd','rage','shield'])if(!Number.isFinite(v[k])||v[k]<0)throw Error('Invalid native stat: '+k);
    const u={...C.initial,...copy(v),initialSlot:v.slot,side,pvp:true,native:row,nativeWave:wave};
    u.alive=u.hp>0;
    if(card){u.card={...card,level:v.level,star:row.star||card.star};if(v.girlId.startsWith('c')&&!card.combatProfile&&row.skills)u.card.skills=trainedSkills(card,row.skills);}
    return u;
  }
  // The native engine owns every player action, target, heal, shield and
  // passive. Only the shared enemy's turn and the raid mechanics live here.
  function worldEncounter({config,phase,wingHP,frenzy},ctx,allies,boss,rng){
    const {toughnessBreak:br,blackSunGaze:gaze,starDevourOverload:surge,crimsonEclipseEnrage:rage}=config.specialMechanics;
    const wings=config.parts.map(p=>({...p,hp:wingHP,respawn:0}));
    const [left,right]=wings, events=[], party=()=>live(allies);
    const byId=new Map(allies.map(u=>[u.uid,u]));
    const credit=new Map(), erosion=new Map();
    const baseDef=boss.def, baseSpeed=boss.spd;
    let total=0, cap=phase.toughness, toughness=cap, broken=0, exposed=0;
    let pressure=0, overload=0, crits=0, debuffedCasts=0, marked=null, gazeEnd=0;
    const enraged=()=>ctx.round>=config.enrageRound;
    const emit=(type,data={})=>events.push({
      type,round:ctx.round||0,...data,total_damage:total,
      team_hp:Object.fromEntries(allies.map(u=>[u.uid,Math.max(0,Math.round(u.hp))])),
      boss_toughness:toughness,boss_max_tough:cap,boss_rage:Math.round(boss.rage),
      overload,phase:phase.phase,left_wing_hp:left.hp,right_wing_hp:right.hp,
      broken_rounds:broken,enraged:enraged()
    });
    function drain(u,n){
      if(n>0 && u.alive)ctx.changeRage(u,-Math.min(u.rage,n),'worldBoss');
    }
    function updateBody(){
      const reduction=(broken?br.bossDefDebuff:0)+(exposed?right.onBreak.bossDefDebuff:0);
      boss.spDef=boss.def=Math.round(baseDef*Math.max(.15,1+reduction));
      boss.spd=baseSpeed+(right.hp?right.aura.bossSpeedBonus:0);
    }
    function fracture(n,actor){
      if(broken || !n)return;
      toughness=Math.max(0,toughness-n);
      if(toughness)return;
      broken=br.durationRounds;
      marked=null;
      updateBody();
      for(const u of party())ctx.changeRage(u,br.alliesGainRage,'worldBoss');
      emit('boss_break',{actor:actor.uid,actor_name:actor.name,note:'星骨韧性击破！全队获能，首领陷入易伤。'});
    }
    function breakWing(w,actor){
      w.respawn=ctx.round+w.respawnRounds;
      if(w===left){
        for(const u of party()){
          ctx.changeRage(u,w.onBreak.alliesGainRage,'worldBoss');
          erosion.set(u,Math.max(0,(erosion.get(u)||0)-w.onBreak.alliesCleanseDebuffs));
        }
      }else exposed=w.onBreak.bossDefDebuffRounds;
      updateBody();
      emit('wing_break',{actor:actor.uid,actor_name:actor.name,target:w.id,
        note:w.name+(w===left?' 粉碎！全队获能并净化星蚀。':' 粉碎！首领防御下降。')});
      fracture(w.onBreak.bossToughnessDamage,actor);
    }
    function pickTargets(){
      const team=party(), front=team.filter(u=>u.slot<3);
      const highest=list=>list.sort((a,b)=>Math.max(b.atk,b.spAtk)-Math.max(a.atk,a.spAtk)||a.slot-b.slot)[0];
      switch(phase.normalSkill.target){
        case 'front_row': return front.length?front:team.slice(0,3);
        case 'front_row_and_highest_atk_back': return [...front,highest(team.filter(u=>u.slot>=3))].filter(Boolean);
        case 'lowest_hp_and_highest_atk': {
          const low=team.slice().sort((a,b)=>a.hp-b.hp||a.slot-b.slot)[0];
          return [...new Set([low,highest(team)])].filter(Boolean);
        }
        default: return team;
      }
    }
    const adjust=ctx.adjustDamage;
    ctx.adjustDamage=(a,t,n,o,crit)=>{
      let amount=adjust(a,t,n,o,crit);
      if(t===boss && a.side==='ally'){
        if(left.hp)amount*=1-left.aura.bossFinalDamageReduction;
        if(broken){
          amount*=(1+br.alliesAtkBonus)*(1+(enraged()?br.bossDamageTakenIncreaseEnraged:br.bossDamageTakenIncrease));
          if(crit)amount*=1+br.bossCritDamageTakenIncrease/(1+a.cd/100);
        }
        if(a===marked)amount*=1+gaze.allyDamageBonus;
        if(frenzy)amount*=1+config.frenzyDamageBonus;
      }else if(a===boss && t===marked)amount*=1+gaze.allyDamageTakenIncrease;
      return amount;
    };
    // Bound percent-HP burns to offensive stats, never shared server HP.
    ctx.worldBurn=(a,t,pct)=>t===boss?Math.min(t.maxHp*pct/100,
      Math.max(C.effectiveAttack(a),C.effectiveSpecial(a))*config.percentDamageCapAtkRatio):t.maxHp*pct/100;
    const strike=(t,mult,ignore,skill=false,passive=false)=>
      C.damage(boss,t,mult,rng,0,ctx,{ignoreDefense:ignore,skill,passive});
    const previous=ctx.replaceAction;
    ctx.replaceAction=u=>{
      if(u!==boss)return previous?.(u);
      const event={kind:'action',src:u.uid,skill:false,targets:[],duration_ms:700};
      if(broken){
        C.tickStatuses(u);
        return {...event,skipped:true,reason:'break',worldType:'boss_stunned',skill_name:'星骨破碎 · 硬直'};
      }
      const finale=ctx.round===config.maxRounds, ult=finale||boss.rage>=100;
      const skill=ult?phase.ultimateSkill:phase.normalSkill;
      const targets=ult?party():pickTargets();
      ctx.beginAction(u,ult?'ultimate':'normal',targets);
      event.skill=ult;
      event.skill_name=finale?'第零律令 · 葬星终焉':skill.name;
      event.worldType=ult?'boss_ult':'boss_attack';
      const turns=Math.max(0,ctx.round-config.enrageRound+1);
      const mult=(1+turns*rage.atkBonusPerRound)*(1+pressure*.08);
      const pierce=Math.min(.85,skill.defPenetration+Math.min(rage.defIgnoreCap,turns*rage.defIgnorePerRound));
      if(ult){
        boss.rage=0;
        pressure=Math.min(10,pressure+1);
      }else boss.rage=Math.min(100,boss.rage+35);
      for(const [i,t] of targets.entries()){
        if(!t.alive)continue;
        if(finale){event.targets.push(strike(t,mult*4.5,.7,true));continue;}
        if(ult){
          t.shield=Math.floor(t.shield*(1-skill.shieldShredRatio));
          if(skill.dispelBuffCount && t.atkUp>0){t.atkUpT=0;t.atkUp=0;}
          const stacks=erosion.get(t)||0;
          erosion.set(t,0);
          event.targets.push(strike(t,mult*skill.damageMultiplier*(1+stacks*skill.starErosionDetonatePerStack),pierce,true));
        }else{
          const hit=strike(t,mult*(i&&skill.secondaryMultiplier||skill.damageMultiplier),pierce);
          event.targets.push(hit);
          if(hit.blocked)continue;
          drain(t,skill.rageSteal);
          const stacks=Math.min(8,(erosion.get(t)||0)+(skill.applyStarErosionStacks||0)+(right.hp?right.aura.extraStarErosionPerAttack:0));
          erosion.set(t,stacks);
          if(stacks>=3 && skill.splashTrueDmgIfErosionGe3){
            for(const other of party())if(other!==t)event.targets.push(strike(other,mult*skill.splashTrueDmgIfErosionGe3,.8,false,true));
          }
        }
      }
      C.tickStatuses(boss);
      return event;
    };
    function resolveOverload(actor){
      overload-=surge.hitThreshold;
      if(crits>=4||debuffedCasts>=3){
        const attack=allies.reduce((sum,u)=>sum+Math.max(u.atk,u.spAtk),0)/allies.length;
        const damage=Math.min(boss.hp,Math.round(attack*surge.playerBacklashTrueDamageTeamAtkRatio*4.5));
        boss.hp-=damage;
        boss.alive=boss.hp>0;
        ctx.record({kind:'aura',src:actor.uid,worldType:'overload_backlash',skill_name:'熵逆反噬',targets:[C.impact(boss,{damage})]});
        fracture(surge.playerBacklashToughnessDamage,actor);
      }else{
        const targets=party().map(u=>{
          const hit=strike(u,surge.bossCounterAoeMultiplier,.15,false,true);
          drain(u,surge.bossCounterStealRage);
          return hit;
        });
        ctx.record({kind:'aura',src:boss.uid,worldType:'overload_counter',skill_name:'噬星过载 · 黑日反震',targets});
      }
    }
    const positive=n=>Math.max(0,Math.round(n||0));
    const amount=h=>positive(h.damage)+positive(h.absorbed);
    function record(e){
      const hits=(e.targets||[]).filter(h=>!h.cost);
      const actor=byId.get(e.src), active=actor && e.kind==='action' && !e.skipped && !e.passive;
      if(active && marked===actor && actor.alive)ctx.changeRage(actor,gaze.allyRagePerAction,'worldBoss');
      const direct=hits.filter(h=>h.uid===boss.uid && amount(h)>0);
      const damage=direct.reduce((n,h)=>n+amount(h),0);
      total+=damage;
      if(actor)credit.set(actor,(credit.get(actor)||0)+damage);
      if(e.src===boss.uid){
        const victims=hits.filter(h=>byId.has(h.uid));
        for(const hit of victims){
          const t=byId.get(hit.uid), reflected=positive(hit.reflected);
          total+=reflected;
          credit.set(t,(credit.get(t)||0)+reflected);
        }
        if(victims.length || e.worldType){
          const t=byId.get(victims[0]?.uid);
          emit(e.worldType||'boss_attack',{actor:boss.uid,targets:[...new Set(victims.map(h=>h.uid))],
            skill:e.skill_name,ult:!!e.skill,damage:victims.reduce((n,h)=>n+amount(h),0),
            ...(e.worldType==='gaze_execute'?{target:t.uid,gaze_target:t.uid,actor_name:t.name,
              ally_hp:positive(t.hp),ally_max_hp:positive(t.maxHp),note:t.name+' 遭受日蚀处决！'}:{})});
        }
      }
      const supports=hits.filter(h=>byId.has(h.uid)&&(h.heal>0||h.shield>0));
      if(actor && supports.length){
        emit('ally_support',{actor:actor.uid,actor_name:actor.name,targets:supports.map(h=>h.uid),
          heal:supports.reduce((n,h)=>n+positive(h.heal),0),shield:supports.reduce((n,h)=>n+positive(h.shield),0),
          ally_rage:positive(actor.rage),skill:e.skill_name,note:actor.name+' · '+(e.skill_name||'支援')});
      }
      if(!damage)return;
      const info={actor:actor?.uid,actor_name:actor?.name||'持续效果',target:boss.uid,damage,
        skill:e.skill_name,elem:actor?.elem,ult:!!e.skill,crit:direct.some(h=>h.crit),hits:direct.length,
        ally_hp:positive(actor?.hp),ally_max_hp:positive(actor?.maxHp),ally_rage:positive(actor?.rage)};
      if(!active){
        emit(e.worldType||'ally_attack',info);
        return;
      }
      const wing=actor.slot%2===0&&left.hp?left:right.hp?right:left.hp?left:null;
      if(wing){
        wing.hp=Math.max(0,wing.hp-damage);
        info.target=wing.id;
      }
      crits+=direct.filter(h=>h.crit).length;
      if(e.skill && (broken||exposed||boss.defBreakT>0))debuffedCasts++;
      boss.rage=Math.min(100,boss.rage+4);
      overload+=Math.min(3,direct.length);
      emit('ally_attack',info);
      if(wing && !wing.hp)breakWing(wing,actor);
      fracture(e.skill?3:direct.length>1?2:1,actor);
      if(overload>=surge.hitThreshold)resolveOverload(actor);
    }
    function startRound(){
      crits=debuffedCasts=0;
      for(const w of wings)if(w.respawn===ctx.round){
        w.hp=wingHP;
        w.respawn=0;
        emit('wing_respawn',{target:w.id,note:w.name+' 自星骸重组！'});
      }
      updateBody();
      if(ctx.round===config.enrageRound)emit('boss_enrage',{note:'猩红日蚀降临！烬穹进入狂暴状态。'});
      emit('round_start',{note:phase.name});
      if(gaze.triggerRounds.includes(ctx.round)){
        marked=party().sort((a,b)=>(credit.get(b)||0)-(credit.get(a)||0)||a.slot-b.slot)[0];
        gazeEnd=ctx.round+gaze.durationRounds-1;
        if(marked)emit('black_sun_gaze',{gaze_target:marked.uid,actor_name:marked.name,note:'黑日凝视锁定 '+marked.name});
      }
    }
    function endRound(){
      if(left.hp)for(const u of party())drain(u,left.aura.endOfRoundDrainAlliesRage);
      if(marked && ctx.round>=gazeEnd){
        if(marked.alive && !broken){
          const hit=strike(marked,gaze.executionMultiplierIfNotBroken,.45,false,true);
          ctx.record({kind:'aura',src:boss.uid,worldType:'gaze_execute',skill_name:'黑日凝视 · 日蚀处决',targets:[hit]});
        }
        marked=null;
      }
      exposed=Math.max(0,exposed-1);
      if(broken && !--broken){
        toughness=cap=Math.min(br.toughnessMaxCap,cap+br.toughnessIncrementAfterRecover);
        emit('boss_recover',{actor:boss.uid,note:'烬穹重组星骨韧性！'});
      }
      updateBody();
    }
    return {events,record,startRound,endRound};
  }
  function simulate(input){
    if(!Array.isArray(input.allies)||!input.allies.length||input.allies.length>6||!Array.isArray(input.waves)||!input.waves.length||input.waves.length>8||!Number.isInteger(input.roundLimit)||input.roundLimit<1||input.roundLimit>60)throw Error('Invalid server encounter');
    const allies=input.allies.map(r=>unit(r,'ally',-1)),waves=input.waves.map((rows,i)=>rows.map(r=>unit(r,'enemy',i))),all=[...allies,...waves.flat()];
    for(const team of [allies,...waves])if(!team.length||team.length>6||new Set(team.map(u=>u.slot)).size!==team.length||new Set(team.map(u=>u.uid)).size!==team.length)throw Error('Invalid native formation');
    // Resolve equipment once per side/wave. Native stats already contain all
    // its flat and percentage growth; restore those values before rule setup.
    for(const team of [allies,...waves]){
      const rows=Object.fromEntries(team.filter(u=>u.card).map(u=>[u.slot,u.native.equipment||{}]));
      if(Object.keys(rows).length)root.FrostEquipment.prepare(team,{[team[0].side]:rows});
      for(const u of team){for(const k of stats)u[k]=u.native.unit[k]??0;u.alive=u.hp>0;}
    }
    // The versus engine builds its trigger registry from both teams sorted by
    // card ID. Keep the report and equipment projections in their original slots.
    const versus=input.pvp && waves.length===1;
    const participants=versus?[...all].sort((a,b)=>(a.girlId||'').localeCompare(b.girlId||'')):allies;
    const rng=C.seededRandom(input.seed),ctx=C.createCombat(participants,versus?[[]]:waves,rng),report={version:2,allies:allies.map(C.initialUnit),waves:waves.map(w=>w.map(C.initialUnit)),events:[],win:false,stars:0,rounds:0,alive_n:0,total_n:allies.length,duration_ms:0,material_bonus:0,gold_bonus:0,timed_out:false};
    let current=waves[0],waveIndex=0,derived=false;
    const units=()=>[...allies,...current],team=u=>units().filter(t=>t.side===u.side),foes=u=>live(units().filter(t=>t.side!==u.side));
    const snapshot=u=>{
      const state=C.snapshot(u);
      if(u.bellAwake)state.identity={bellPhase:2};
      return state;
    };
    // Adventure only renders the log. In long 6v6 fights the repeated replay
    // snapshots can exceed the worker frame limit even on a fresh worker.
    // Keep start/end snapshots and the independent, fully validated final state.
    let world;
    const record=e=>{
      const replay = !input.logOnly || e.kind==='wave' || e.kind==='state';
      report.events.push({seq:report.events.length+1,wave:waveIndex,round:report.rounds,src:'',skill:false,skill_name:'',skipped:false,targets:[],duration_ms:0,...e,units:replay ? e.units||units().map(snapshot) : []});
      world?.record(e);
    };
    ctx.record=record;
    // Host encounter silence blocks a cast, while the normal attack still
    // earns a peg. In versus, the source's joinery rules decide the action.
    const filterAction=ctx.filterAction;
    ctx.filterAction=(actor,key)=>{
      const planned=!input.pvp && actor.girlId==='xs039' && actor.silenceT>0 ? 'normal' : key;
      return filterAction?.(actor,planned) || planned;
    };
    for(const u of all){
      const carry=u.native.carry;
      if(carry){u.rescueUsed=!!carry.rescueUsed;if(u.equipment)for(const k of carryKeys)if(carry.equipment?.[k]!=null)u.equipment.state[k]=copy(carry.equipment[k]);}
    }
    const old=Object.fromEntries(['adjustDamage','healingMultiplier','adjustShieldAmount','afterDamage','afterAction','beginAction','startTurn'].map(k=>[k,ctx[k]]));
    ctx.adjustDamage=(a,t,n,o,crit)=>{
      let amount=old.adjustDamage?.(a,t,n,o,crit)??n,s=a.native;
      if(!input.pvp)amount*=1+live(allies).reduce((sum,u)=>sum+(u.native.matBonus||0),0);
      if(s&&!o.passive&&!o.periodic){if(o.skill)amount*=1+(s.skillBoost||0);if(a.card&&(a.card.combatProfile||!a.girlId.startsWith('c'))&&!o.hostAwakening)amount*=1+(o.skill?s.rageTraining||0:s.normalTraining||0);}
      if (!input.pvp && t.side==='enemy' && t.boss && t.native?.bellUnit) {
        const guards = live(team(t)).filter(u=>!u.boss && u.native?.bellUnit);
        amount *= 1 - .15 * Math.min(2, guards.length);
      }
      return amount;
    };
    ctx.healingMultiplier=(a,t,...args)=>(old.healingMultiplier?.(a,t,...args)??1)*(a.native?.healBoost??1);
    ctx.adjustShieldAmount=(a,t,n)=>(old.adjustShieldAmount?.(a,t,n)??n)*(a.native?.healBoost??1);
    const cut=(u,kind,cap)=>{const s=u.equipment?.state.cuts?.[kind];return s&&s.until>=ctx.round?Math.min(cap,s.value)/100:0;};
    function heal(a,t,n){if(!t.alive)return 0;const value=Math.max(0,Math.min(t.maxHp-t.hp,Math.round(n*(t.healBlockT>0?.5:1)*(1-Math.max(cut(t,'heal_cut',80),...(t.equipment?.state.burns||[]).map(b=>Math.min(80,b.healBlock||0)/100))))));t.hp+=value;return value;}
    function raw(a,t,n){if(!t.alive)return 0;const value=Math.min(t.hp,Math.max(0,Math.round(n)));t.hp-=value;if(t.hp<=0)ctx.rescue(t,false);t.alive=t.hp>0;return value;}
    function vigil(u,trigger){
      const n=u.native,v=n.vigilValue||0,id=n.vigilAspect,targets=[],friends=live(team(u));if(!id||!u.alive)return;
      const low=[...friends].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.slot-b.slot)[0]||u;
      if(id==='wick'&&trigger==='ready'||id==='beacon'&&trigger==='cast'){const t=id==='wick'?u:low;targets.push(C.impact(t,{heal:heal(u,t,t.maxHp*v/100)}));}
      else if(id==='anchor'&&trigger==='ready'){const shield=Math.round(low.maxHp*v/100*(1-cut(low,'shield_cut',80)));low.shield+=shield;targets.push(C.impact(low,{shield}));}
      else if(id==='mirror'&&trigger==='ready'){n.counter=(n.counter||0)+v/100;}
      else if(id==='flare'&&trigger==='strike'){const amount=Math.min(100-u.rage,v);u.rage+=amount;targets.push(C.impact(u,{rageDelta:amount}));}
      else if(id==='undertow'&&trigger==='cast'){for(const t of foes(u)){const amount=Math.min(t.rage,v);const delta=ctx.roleDrain?.(u,t,amount)??-amount;if(!ctx.roleDrain)t.rage-=amount;targets.push(C.impact(t,{rageDelta:delta}));}}
      else return;
      n.vigilAspect='';record({kind:'aura',src:u.uid,skill_name:'守夜共鸣',targets,duration_ms:330});
    }
    const mechanics=input.mechanics||{},guild=input.guildAfflictions||[],sourceAlive=()=>!input.dual||waves[0][0].alive;
    ctx.startTurn=u=>{
      const ok=old.startTurn?.(u)??u.alive;
      // Turn-start burns and bleed resolve before regeneration or the cast.
      if(locked(u))changeForms();
      if(!ok||!u.alive)return false;
      if(!input.pvp&&u.side==='enemy'&&!u.card){
        if(mechanics.fury&&(!input.dual||ctx.round>=3)){u.atkUp=Math.round(Math.min(150,ctx.round*12)*mechanics.fury);u.atkUpT=2;}
        if(mechanics.regrowth&&sourceAlive()){
          let amount=u.maxHp*.08*mechanics.regrowth;if(guild.length)amount=Math.min(amount,u.atk*2);if(u.dotT>0)amount/=4;
          const actual=heal(u,u,amount);if(actual)record({kind:'aura',src:u.uid,skill:true,skill_name:'复苏',targets:[C.impact(u,{heal:actual})],duration_ms:350});
        }
        if(mechanics.barrier&&ctx.round%3===0){let shield=Math.max(0,Math.min(u.maxHp-u.shield,Math.round(u.maxHp*.12*mechanics.barrier*(1-cut(u,'shield_cut',80)))));if(guild.length)shield=Math.max(0,Math.min(shield,u.atk*8-u.shield));u.shield+=shield;record({kind:'aura',src:u.uid,skill:true,skill_name:'结界',targets:[C.impact(u,{shield})],duration_ms:350});}
      }
      vigil(u,'ready');return u.alive;
    };
    ctx.afterDamage=(a,t,h,o={})=>{
      old.afterDamage?.(a,t,h,o);if(derived||h.blocked||!(h.damage+h.absorbed))return;
      const n=a.native||{};
      // The hit is recorded after afterDamage returns. Keep its life-steal
      // delta on that same hit so no snapshot can precede the damage it shows.
      if(a.alive&&h.damage&&n.lifeSteal&&!root.FrostStarGrowth?.combinesLifeSteal(a)){const rate=Math.min(n.lifeSteal,Math.max(0,.3*(n.starGrowth?.cap||1)-(a.equipment?.bonus.leech||0)/100));h.self_heal=(h.self_heal||0)+heal(a,a,h.damage*rate);}
      let reflect=t.alive&&h.damage?t.def*(t.native?.counter||0):0;
      if(!input.pvp&&t.side==='enemy'&&mechanics.reflection){let amount=h.damage*.12*mechanics.reflection;if(guild.length)amount=Math.min(amount,Math.max(1,a.maxHp*.06));reflect+=amount;}
      if(reflect&&a.alive&&!o.passive){derived=true;try{h.reflected=(h.reflected||0)+raw(t,a,reflect*(1-cut(t,'counter_cut',70)));}finally{derived=false;}}
      if(a.alive&&t.alive&&n.dotChance&&!o.passive&&rng()<Math.min(1,Math.max(0,n.dotChance+(a.ehr-t.res)/200))){t.dot=Math.max(t.dot,Math.round(Math.min(t.maxHp*n.dotPct,C.effectiveAttack(a)*n.dotCap)));t.dotT=Math.max(t.dotT,2);}
      if(!input.pvp&&a.side==='enemy'&&!a.card&&t.alive&&!o.passive){
        const allowed=()=>rng()*100>=(t.equipment?.chip.bonus.debuff_immune||0);
        if(guild.length&&a.boss)for(const effect of guild){if(rng()>=Math.min(1,Math.max(.1,.8+(a.ehr-t.res)/200)))continue;if(effect==='silence')t.silenceT=Math.max(t.silenceT||0,1);if(effect==='armor_break'){t.defBreak=Math.max(t.defBreak,30);t.defBreakT=Math.max(t.defBreakT,2);}if(effect==='slow'){t.slow=Math.max(t.slow,20);t.slowT=Math.max(t.slowT,2);}if(effect==='venom'){t.dot=Math.max(t.dot,Math.max(1,Math.round(Math.min(t.maxHp*.02,C.effectiveAttack(a)*.35))));t.dotT=Math.max(t.dotT,2);}}
        if(!guild.length&&mechanics.venom&&rng()<Math.max(.1,.8-t.res/150)&&allowed()){if(input.dual)t.poison_layers=Math.min(10,(t.poison_layers||0)+1);t.dot=Math.max(t.dot,Math.max(1,Math.round(Math.min(t.maxHp*.02,C.effectiveAttack(a)*.75)*mechanics.venom)*(input.dual?t.poison_layers:1)));t.dotT=2;}
        if(!guild.length&&mechanics.silence&&sourceAlive()&&ctx.round%2===0){const loss=Math.min(t.rage,Math.round(15*mechanics.silence));const delta=ctx.roleDrain?.(a,t,loss)??-loss;if(!ctx.roleDrain)t.rage-=loss;h.rageDelta=(h.rageDelta||0)+delta;}
      }
    };
    ctx.afterAction=(u,event)=>{
      old.afterAction?.(u,event);if(!u.alive||event.skipped||event.passive)return;
      const gain=event.skill?u.native.castRefund||0:u.native.rageBonus||0;if(gain)ctx.changeRage(u,gain,'cultivation');
      vigil(u,event.skill?'cast':'strike');
      if(u.side==='ally'&&event.skill&&u.card?.skills.skill.goldBonus)report.gold_bonus=Math.max(report.gold_bonus,u.card.skills.skill.goldBonus);
    };
    root.FrostRoleAwakening.install(ctx,allies,waves,rng);
    // Only the scripted clockkeeper has a phase boundary. Keep the entire
    // triggering action (including follow-ups) in the outgoing form.
    const clockkeeper=u=>!input.pvp && u.side==='enemy' && u.boss && !u.card &&
      u.native?.bellUnit==='abyss-lord' && u.native.bellPhase;
    const locked=u=>clockkeeper(u) && !u.bellAwake;
    const boundary=u=>Math.max(1,Math.floor(u.maxHp/2));
    // Counters, bleed and true damage can write HP directly. Enforce the
    // floor only on this encounter's outgoing form, after shield absorption.
    for(const u of all.filter(clockkeeper)){
      let hp=u.hp;
      Object.defineProperty(u,'hp',{configurable:true,enumerable:true,
        get(){return hp;},
        set(value){
          if(value<=boundary(u))u.bellPending=true;
          hp=Math.max(boundary(u),value);
        }
      });
    }
    function ward(u,t,pct,event){
      if(!t?.alive)return;
      const raw=ctx.adjustShieldAmount(u,t,t.maxHp*pct);
      const shield=Math.max(0,Math.min(Math.floor(t.maxHp*.5)-t.shield,Math.round(raw)));
      if(!shield)return;
      t.shield+=shield;
      ctx.onActualShield?.(u,t,shield,false);
      event.targets.push(C.impact(t,{shield}));
    }
    function changeForms(){
      for(const u of current){
        if(!locked(u)||!u.alive||(!u.bellPending && u.hp>boundary(u)))continue;
        Object.defineProperty(u,'hp',{value:u.hp,configurable:true,enumerable:true,writable:true});
        u.bellAwake=true;
        const event={kind:'aura',src:u.uid,skill:true,skill_key:'bell-unwind',variant:'fracture',
          skill_name:'钟盘碎裂 · 黑日降临',targets:[],duration_ms:1000};
        const rageDelta=100-u.rage;
        u.rage=100;
        event.targets.push(C.impact(u,{rageDelta}));
        ward(u,u,.12,event);
        // Steal the next beat only if her regular turn is still in the queue.
        // No additional turn or cleanse. Existing control still applies.
        ctx.promote?.(u);
        record(event);
      }
    }
    const highestRage=(a,b)=>b.rage-a.rage||a.slot-b.slot;
    function drainRage(u,t,hit,n){
      if(!n || hit.blocked || !t.alive)return;
      const taken=Math.min(t.rage,n);
      const delta=ctx.roleDrain?.(u,t,taken)??-taken;
      if(!ctx.roleDrain)t.rage-=taken;
      hit.rageDelta=(hit.rageDelta||0)+delta;
    }
    function clockAttack(u){
      const legal=foes(u).filter(t=>ctx.formation?ctx.formation.targetable(u,t):!t.s?.hidden);
      const target=ctx.formation?.taunter(u)||C.normalTarget(u,legal);
      const second=u.bellAwake;
      const event={kind:'action',src:u.uid,skill:false,targets:[],duration_ms:second?800:540,
        skill_key:second?'bell-split':'bell-needle',skill_name:second?u.native.bellPhase.normalName:u.native.bellNormal};
      ctx.beginAction(u,'normal',target?[target]:[]);
      ctx.changeRage(u,80,'action');
      for(let i=0;i<(second?2:1)&&u.alive&&target?.alive;i++){
        const hit=C.damage(u,target,second?.75:1,rng,0,ctx,{ignoreDefense:second?.2:0});
        if(!second)drainRage(u,target,hit,10);
        event.targets.push(hit);
      }
      C.tickStatuses(u);
      return event;
    }
    // Run after ordinary control checks. Basic attacks and blocked casts
    // continue through the shared engine, including their normal rage gain.
    const replaceAction=ctx.replaceAction;
    ctx.replaceAction=u=>{
      const existing=replaceAction?.(u);
      const id=u.native?.bellUnit;
      if(existing || input.pvp || u.side!=='enemy' || !id || u.card) return existing;
      const ready=u.rage>=100 && !(u.silenceT>0 || u.boundT>0 || u.suppressedT>0);
      if(!ready && !clockkeeper(u))return;
      const action=ctx.filterAction(u,ready?'ultimate':'normal');
      if(!u.alive)return {kind:'action',src:u.uid,skipped:true,reason:'backlash'};
      if(!ready || action==='normal')return clockkeeper(u)?clockAttack(u):undefined;
      const allies=live(team(u)), enemies=foes(u), guards=allies.filter(t=>t!==u && !t.boss && t.native?.bellUnit);
      let targets=enemies, mult=1, drain=0, pierce=0, strip=0, silence;
      const row=front=>{
        const selected=enemies.filter(t=>(t.slot<3)===front);
        return selected.length?selected:enemies;
      };
      switch(id){
        case 'wolf': case 'mage': case 'quill': case 'cinder': {
          const legal=enemies.filter(t=>ctx.formation?ctx.formation.targetable(u,t):!t.s?.hidden);
          const forced=ctx.formation?.taunter(u)||legal.find(t=>t.taunt>0);
          const score=t=>id==='wolf'?t.hp/t.maxHp:id==='quill'?-t.shield:-t.rage;
          targets=[forced||(id==='cinder'?C.normalTarget(u,legal):legal.sort((a,b)=>score(a)-score(b)||a.slot-b.slot)[0])].filter(Boolean);
          if(!targets.length)return;
          mult=id==='wolf'?1.55:id==='mage'?1.15:1.35;
          if(id==='mage')drain=25;
          if(id==='quill')strip=.4;
          break;
        }
        case 'golem': case 'lantern-wisp': targets=[]; break;
        case 'hart': mult=.85; break;
        case 'siren': mult=.95; break;
        case 'kiln': targets=row(true);mult=1.4;pierce=.30;break;
        case 'reef': targets=row(true);mult=1.05;break;
        case 'moth-queen': targets=row(false);mult=1.35;strip=.5;break;
        case 'frost-whale': mult=1.1;break;
        case 'eclipse-colossus': mult=u.hp*2<=u.maxHp?1.45:1.15;pierce=.25;break;
        case 'abyss-lord':
          if(u.bellAwake){mult=1.4;silence=[...enemies].sort(highestRage)[0];}
          else {mult=u.hp*2<=u.maxHp?1.35:1.05;drain=20;}
          break;
        default: return;
      }
      const event={kind:'action',src:u.uid,skill:true,skill_name:u.native.bellSkill,skill_key:'bell-'+id,targets:[],duration_ms:u.boss?1050:750};
      if(u.bellAwake)Object.assign(event,{skill_key:'bell-stillness',skill_name:u.native.bellPhase.skillName,variant:'fracture'});
      const frozen=id==='frost-whale'?new Set(targets.filter(t=>t.slowT>0)):null;
      ctx.beginAction(u,'ultimate',targets);
      u.rage=0;
      for(const t of targets){
        if(!u.alive)break;
        if(!t.alive)continue;
        const hit=C.damage(u,t,frozen?.has(t)?1.6:mult,rng,0,ctx,{skill:true,ignoreDefense:pierce});
        drainRage(u,t,hit,drain);
        if(!hit.blocked && t.alive){
          if(strip && t.shield>0){
            const removed=Math.round(t.shield*strip);
            t.shield-=removed;hit.shieldRemoved=(hit.shieldRemoved||0)+removed;
          }
          if(id==='cinder'){
            // The specialist adapter starts the timer but omits its potency.
            const prior=t.defBreakT, potency=Math.max(t.defBreak,25);
            const applied=ctx.debuff(t,'defBreakT',2,potency);
            if(t.defBreakT>0 && (applied || t.defBreakT>prior))t.defBreak=potency;
          }
          if(id==='reef'||frozen)ctx.debuff(t,'slowT',2,Math.max(t.slow,frozen?25:20));
          if(t===silence){
            const dst=ctx.controlTarget?ctx.controlTarget(u,t,'silenceT'):t;
            if(dst?.alive && !dst.boss && !dst.controlImmune && !dst.controlProtection && !dst.s?.immune &&
               !(dst.s?.protectionUntil>dst.s?.turns) && rng()<Math.min(1,Math.max(.1,1+(u.ehr-(ctx.roleResistance?.(u,dst)??dst.res))/100)))
              ctx.debuff(dst,'silenceT',1);
          }
        }
        event.targets.push(hit);
      }
      if(u.alive && id==='golem'){
        u.taunt=2; ward(u,u,.12,event); ward(u,allies.find(t=>t.boss),.12,event);
      }else if(u.alive && id==='lantern-wisp'){
        const t=allies.sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.slot-b.slot)[0];
        const actual=heal(u,t,t.maxHp*.10*(ctx.receivedHealing?.(t)??1));
        if(actual){event.targets.push(C.impact(t,{heal:actual}));ctx.onActualHeal?.(u,t,actual);}
        ward(u,t,.08,event);
      }else if(u.alive && id==='hart'){
        const actual=heal(u,u,u.maxHp*.05*live(guards).length);
        if(actual)event.targets.push(C.impact(u,{heal:actual}));
      }else if(u.alive && id==='siren'){
        for(const guard of guards)ward(u,guard,.2,event);
      }
      C.tickStatuses(u);
      return event;
    };
    if(input.worldBoss)world=worldEncounter(input.worldBoss,ctx,allies,waves[0][0],rng);
    function step(u){
      if(!u.alive||!live(allies).length||!live(current).length||!ctx.startTurn(u))return;
      const friends=live(team(u)),targets=foes(u);if(!targets.length)return;
      ctx.beginAction(u);const e=C.act(u,friends,targets,rng,0,ctx);ctx.afterAction(u,e);ctx.expireTurn(u);ctx.roleReplay?.(e);record(e);
      if(e.recalled)ctx.releaseSoul(e);
      ctx.flush();ctx.finishTurn(u);ctx.flush();
    }
    for(waveIndex=0;waveIndex<waves.length;waveIndex++){
      current=waves[waveIndex];if(!versus)ctx.setWave(current);record({kind:'wave',duration_ms:600});ctx.flush();changeForms();
      while(live(allies).length&&live(current).length&&report.rounds<input.roundLimit){
        ctx.round=++report.rounds;world?.startRound();ctx.startRound?.();changeForms();
        // Workbench versus assigns RNG tiebreakers in card ID order.
        const tieOrder=versus?participants:units();
        const tie=new Map(tieOrder.map(u=>[u.uid,input.pvp?rng():u.slot+(u.side==='enemy'?6:0)]));
        const order=live(units()).filter(u=>!u.fstate?.banishUntil).sort((a,b)=>ctx.speed(b)-ctx.speed(a)||tie.get(a.uid)-tie.get(b.uid)),remaining=[...order];record({kind:'round',order:order.map(u=>u.uid)});
        ctx.promote=u=>{const i=remaining.indexOf(u);if(i>=0){remaining.splice(i,1);remaining.unshift(u);}};ctx.requestOrdered=ctx.promote;
        ctx.reorderFriendly=list=>{const ordered=[...list.filter(u=>remaining.includes(u)),...remaining.filter(u=>u.side===list[0]?.side&&!list.includes(u))];let i=0;for(let k=0;k<remaining.length;k++)if(remaining[k].side===list[0]?.side)remaining[k]=ordered[i++];};
        ctx.roleOrder?.(remaining);
        ctx.orderRound?.();
        while(remaining.length){
          step(remaining.shift());changeForms();
          for(const recipient of live(units()).filter(u=>u.extra)){
            recipient.extra=false;
            ctx.extraAction=true;
            step(recipient);changeForms();
            ctx.extraAction=false;
          }
          if(!live(allies).length || !live(current).length)break;
        }
        ctx.endRound();ctx.flush();changeForms();
        if(world){world.endRound();ctx.flush();}
      }
      record({kind:'state'});
      if(!live(allies).length)break;
      if(live(current).length){report.timed_out=true;break;}
    }
    report.alive_n=live(allies).length;report.win=!!report.alive_n&&waves.every(w=>!live(w).length)&&!report.timed_out;report.stars=report.win?1+Number(report.alive_n===allies.length)+Number(report.rounds<=input.starRound):0;
    report.material_bonus=live(allies).reduce((sum,u)=>sum+(u.native.matBonus||0),0);
    const final=all.map(u=>({uid:u.uid,wave:u.nativeWave,maxHp:Math.round(u.maxHp),state:root.FrostBattleReport.snapshot(snapshot(u),ctx.round),carry:{continuing:true,...ctx.serverEquipmentCarry?.(u),...ctx.serverRoleCarry?.(u),rescueUsed:!!u.rescueUsed,equipment:Object.fromEntries(carryKeys.filter(k=>u.equipment?.state[k]!==undefined).map(k=>[k,copy(u.equipment.state[k])]))}}));
    for(const u of [...report.allies,...report.waves.flat()]){delete u.native;delete u.nativeWave;delete u.equipment;}
    return {report:root.FrostBattleReport.normalize(report),final,worldEvents:world?.events};
  }
  root.FrostNativeBattle=Object.freeze({simulate,trainedSkills});
})(typeof window==='undefined'?globalThis:window);
