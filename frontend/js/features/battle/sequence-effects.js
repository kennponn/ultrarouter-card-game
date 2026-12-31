(function(root){
  'use strict';
  // The battle clock owns every frame. Supports sheet, keyframes, and native animated GIF overlays.
  let gifNonce=0;
  // A filter on the whole fighter also filters all status sprites and their
  // shadows. Prepare a single light pass from the portrait alpha instead.
  function prepareFlash(body) {
    const portrait=body.querySelector('.u-face');
    if(!portrait?.naturalWidth || !portrait.naturalHeight)return null;
    const canvas=root.document.createElement('canvas');
    const scale=Math.min(1,480/Math.max(portrait.naturalWidth,portrait.naturalHeight));
    canvas.width=Math.round(portrait.naturalWidth*scale);
    canvas.height=Math.round(portrait.naturalHeight*scale);
    const ctx=canvas.getContext('2d');
    if(!ctx)return null;
    ctx.drawImage(portrait,0,0,canvas.width,canvas.height);
    ctx.globalCompositeOperation='source-in';
    ctx.fillStyle='#fff9ed';ctx.fillRect(0,0,canvas.width,canvas.height);
    canvas.className='action-flash';canvas.setAttribute('aria-hidden','true');
    body.insertBefore(canvas,body.querySelector('.u-status-vfx'));
    return canvas;
  }
  // Choreography is painted in the same coordinate system as the fighters. A camera
  // transform must affect the slots and both canvases exactly once.
  function choreography(state,source,event,sequence,canvases,textures,reduced) {
    const api=root.FrostBatch01Choreography, stage=state.stage||state.scene;
    const beats=api.plan(sequence,event), actors=new Map();
    const participants=new Set([source.uid,...beats.filter(b=>!b.blocked).map(b=>b.target.uid)]);
    const planes=canvases.map(canvas=>canvas.getContext('2d'));
    let dirty=true,closed=false,ratio=1,width=0,height=0,scene,rows;
    const observer=root.ResizeObserver && new root.ResizeObserver(()=>{dirty=true;});
    observer?.observe(stage);
    for (const id of participants) {
      const button=state.nodes.get(id)?.button,body=button?.querySelector('.u-body');
      if (!body) continue;
      const slot=button.closest('.battle-slot'), unit=state.units.get(id);
      const base={id,uid:id,side:unit.side,boss:unit.boss,alive:unit.alive,slot:unit.slot};
      const actor={button,body,base,slot,transform:body.style.transform,filter:body.style.filter};
      if(id!==source.uid && !reduced && !sequence.flight.support) {
        actor.flash=prepareFlash(body);
        if(!actor.flash) {
          const face=body.querySelector('.u-face');
          const loaded=()=>{ if(!closed)actor.flash=prepareFlash(body); };
          face?.addEventListener('load',loaded,{once:true});
          actor.unbind=()=>face?.removeEventListener('load',loaded);
        }
      }
      actors.set(id,actor);
      observer?.observe(slot);
      button.classList.add('action-driven');
    }
    const casterBody=actors.get(source.uid)?.body;
    const portrait=casterBody?.querySelector('.u-face');
    const stance=!reduced && api.poseLayer(source.girlId,portrait);
    // The pose layer measures the original portrait's contain box. On cold
    // entry it can still be loading when the smaller WebPs have decoded.
    const portraitDeadline=Date.now()+12000;
    if(stance) {
      const {canvas}=stance;
      canvas.className='action-stance'; canvas.setAttribute('aria-hidden','true');
      canvas.style.cssText='bottom:0;left:50%;transform:translateX(-50%);';
    }
    function showPose(p,elapsed,base) {
      if(!stance) return;
      const {canvas}=stance;
      if(stance.render(p,elapsed,base.h,base.w)) {
        if(canvas.style.width!==stance.width+'px') canvas.style.width=stance.width+'px';
        if(canvas.style.height!==stance.height+'px') canvas.style.height=stance.height+'px';
        if(!canvas.parentNode) {
          casterBody.insertBefore(canvas,casterBody.querySelector('.u-status-vfx'));
          casterBody.classList.add('action-posed');
        }
      } else if(canvas.parentNode) {
        canvas.remove(); casterBody.classList.remove('action-posed');
      }
    }
    function measure() {
      dirty=false;
      width=stage.clientWidth; height=stage.clientHeight;
      ratio=Math.min(root.devicePixelRatio||1,2,2200/Math.max(1,width));
      for (const {slot,base} of actors.values()) {
        base.w=slot.offsetWidth;
        base.x=slot.offsetLeft+base.w/2;
        base.y=slot.offsetTop+slot.offsetHeight;
        base.h=slot.offsetHeight;
      }
      // ResizeObserver also runs after the initial measurement. Resetting a canvas
      // to its existing dimensions discards its backing store and context state.
      const w=Math.round(width*ratio), h=Math.round(height*ratio);
      for (const canvas of canvases) {
        if(canvas.width!==w)canvas.width=w;
        if(canvas.height!==h)canvas.height=h;
      }
      const caster=actors.get(source.uid)?.base;
      const targets=[...actors.values()].map(a=>a.base).filter(u=>u!==caster||sequence.flight.support||sequence.cardId==='xs052');
      scene={caster,targets,swap:event.swapped?.map(s=>actors.get(s.uid)?.base).filter(Boolean)};
      rows=api.contacts(sequence,scene,beats);
    }
    function draw(elapsed) {
      if (closed) return;
      if (dirty) measure();
      if (!scene.caster?.h || !width || !height) return;
      const sample=api.sample(sequence,elapsed,scene,reduced,rows);
      for (const [id,actor] of actors) {
        const {base,body,button,filter,slot}=actor;
        const p=sample.actors.get(id);
        // Targets spend most of the charge and recovery at rest. Restore once
        // after recoil instead of writing the same styles on every frame.
        if (!p && actor.idle) continue;
        actor.idle=!p;
        // merge() reparents the real units at the swap beat. Stop adding that displacement afterwards.
        const moved=button.parentElement!==slot;
        if(id===source.uid) showPose(moved?null:p,elapsed,base);
        const x=moved?0:p?.x||0, y=moved?0:p?.y||0,sign=base.side==='enemy'?-1:1;
        body.style.transform='translate3d('+x+'px,'+y+'px,0) rotate('+(p?.angle||0)+'rad) scale('+sign*(moved?1:p?.sx||1)+','+(moved?1:p?.sy||1)+')';
        if(actor.flash)actor.flash.style.opacity=String(.64*(p?.flash||0));
        else body.style.filter=p?.flash?'brightness('+(1+1.27*p.flash)+') saturate(.74)':filter;
        button.style.setProperty('--action-x',x+'px');
        button.style.setProperty('--action-y',(moved?0:p?.groundY||0)+'px');
      }
      if (!reduced && !state.report?.training && rows.length) {
        const {x,y,zoom}=sample.camera;
        // BattleVFX rests at 1.02. Blend the focus in from its centre instead
        // of switching from the centre to a distant slot at that threshold.
        const focus=Math.min(1,Math.max(0,(zoom-1)/.02))**2;
        state.vfx?.focusPoint(width*.5+(x-width*.5)*focus,height*.52+(y-height*.52)*focus,zoom);
      }
      textures.beginFrame();
      const frame={cardId:source.girlId,skillKey:event.skill_key,variant:event.variant,elapsed,
        duration:sequence.baseDuration,scene,sample,reduced,textures,actual:true,worldWidth:width,worldHeight:height};
      for(const [i,ctx] of planes.entries()) {
        ctx.setTransform(ratio,0,0,ratio,0,0); ctx.clearRect(0,0,width+1,height+1);
        api.draw(ctx,{...frame,layer:i?'front':'back'},sequence);
      }
      const stats=textures.stats(), names=stats.drawnTextures.join(','), index=String(stats.sequenceFrame??'');
      for (const canvas of canvases) {
        canvas.dataset.elapsed=String(Math.round(elapsed));
        if(canvas.dataset.textures!==names) canvas.dataset.textures=names;
        if(canvas.dataset.sequenceFrame!==index)canvas.dataset.sequenceFrame=index;
        if(canvas.dataset.targets===undefined) canvas.dataset.targets=scene.targets.map(u=>u.uid).join(',');
      }
    }
    function destroy() {
      if(closed)return;
      closed=true; observer?.disconnect(); textures.destroy();
      if(stance) {
        stance.canvas.remove(); casterBody.classList.remove('action-posed');
      }
      for (const {body,button,transform,filter,flash,unbind} of actors.values()) {
        unbind?.();flash?.remove();
        body.style.transform=transform; body.style.filter=filter;
        button.classList.remove('action-driven');
        button.style.removeProperty('--action-x'); button.style.removeProperty('--action-y');
      }
      for (const canvas of canvases) canvas.remove();
    }
    return {draw,destroy,beats,ready:()=>(!stance || (stance.settled &&
      (portrait.complete!==false || Date.now()>=portraitDeadline))) && textures.stats().texturesReady,
      loaded:()=>textures.stats().sequenceReady,stats:textures.stats};
  }
  function begin(state,source,event,recipe,sequence){
    // Native C turns may only carry the skill boolean. Use the key already
    // resolved by motion for both texture lookup and drawing, leaving the replay intact.
    if (!event.skill_key && sequence.skillKey) event={...event,skill_key:sequence.skillKey};
    const authored=sequence.mode==='choreography' && root.FrostBatch01Choreography;
    const host=authored && state.stage || state.scene;
    const canvases=['back','front'].map(layer=>{
      const canvas=document.createElement('canvas');canvas.className='specialist-action-canvas specialist-'+layer;
      canvas.dataset.skill=sequence.skillKey;
      canvas.dataset.card=source.girlId;canvas.dataset.variant=event.variant||sequence.variant||'';
      canvas.dataset.sequenceRate=String(sequence.playbackRate||1);canvas.setAttribute('aria-hidden','true');host.append(canvas);return canvas;
    });
    const gifNodes=[];
    const reduced=root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const textures=root.FrostDeliveredTextures.create(source.girlId,event.skill_key,event.variant);
    if(authored)return choreography(state,source,event,sequence,canvases,textures,reduced);
    const beatTargets=(event.targets||[]).flatMap(t=>(t.parts?.length?t.parts:[t]).map(part=>t.blocked||part.blocked?null:t.uid));
    let closed=false,gifMounted=false;
    const persistent=source.girlId==='xs078'?host.querySelector('.dream-live-canvas'):source.girlId==='xs082'?host.querySelector('.specialist-live-canvas'):null;
    const oldVisibility=persistent?.style.visibility;
    if(persistent)persistent.style.visibility='hidden';
    const priorMarks=new Map([...state.allies,...state.enemies].map(u=>[u.uid,(u.formation?.marks||[]).map(m=>JSON.stringify(m))]));
    const priorCopy=JSON.stringify(source.formation?.copy);
    function mountGif(targets,caster,stageBox,scale){
      if(gifMounted||closed)return;
      gifMounted=true;
      const playId=++gifNonce;
      const url=`content/cards/${source.girlId}/${sequence.file}?play=${playId}`;
      const sizeScale=(recipe?.tuning?.scale||1)*(sequence.sizeFactor||1.65);
      const ax=sequence.anchor?.x??.5,ay=sequence.anchor?.y??.72;
      const addNode=(x,y,size)=>{
        const img=document.createElement('img');
        img.className='fx-gif-overlay';
        img.alt='';
        img.setAttribute('aria-hidden','true');
        img.src=url;
        img.style.left=(x*scale)+'px';
        img.style.top=(y*scale)+'px';
        img.style.width=(size*scale)+'px';
        img.style.height=(size*scale)+'px';
        img.style.transform=`translate(${-ax*100}%, ${-ay*100}%)`;
        if(sequence.blend==='screen'||sequence.blend==='lighter')img.style.mixBlendMode='screen';
        host.append(img);
        gifNodes.push(img);
      };
      if(sequence.scope==='flank'&&caster){
        const sign=caster.side==='enemy'?-1:1;
        const x=Math.max(130,Math.min(870,caster.x+sign*150));
        addNode(x,caster.y,280*(recipe?.tuning?.scale||1));
      }else if(sequence.scope==='shared'&&targets.length){
        const x=targets.reduce((sum,u)=>sum+u.x,0)/targets.length,y=Math.max(...targets.map(u=>u.y));
        const spread=Math.max(...targets.map(u=>u.x))-Math.min(...targets.map(u=>u.x));
        addNode(x,y,Math.min(820,Math.max(380,spread+250))*(recipe?.tuning?.scale||1));
      }else{
        for(const u of targets)addNode(u.x,u.y,Math.min(340,Math.max(220,u.h*sizeScale)));
      }
    }
    function draw(elapsed){
      if(closed)return;
      const stage=host.getBoundingClientRect(),scale=stage.width/1000;
      if(!scale||!stage.height)return;
      const view=u=>{const actor=[...host.querySelectorAll('.bm-swap-actor')].find(n=>n.dataset.sequenceUnit===u.uid)||state.nodes.get(u.uid)?.button.querySelector('.u-body');const box=actor?.getBoundingClientRect();return box?{...u,id:u.uid,x:(box.left+box.width/2-stage.left)/scale,y:(box.bottom-stage.top)/scale,h:box.height/scale}:null;};
      const units=[...state.allies,...state.enemies].map(view).filter(Boolean),caster=units.find(u=>u.uid===source.uid);
      if(!caster)return;
      const targets=(event.targets||[]).filter(t=>!t.blocked).map(t=>units.find(u=>u.uid===t.uid)).filter(Boolean);
      const base=root.FrostCardDesigns?.[source.girlId]?.profiles?.[event.skill_key]||{};
      const profile={...base,...base.variants?.[event.variant]};
      const card=root.FrostRoster?.getArchiveCard(source.girlId);
      const skill=root.FrostFxSkills?.list(card)?.find(s=>s.key===event.skill_key);
      const outcome=event.units?.find(u=>u.uid===source.uid)?.formation;
      const exchange=outcome?.exchange;
      const registeredExchange=source.girlId==='xs270'&&event.skill_key==='skill'&&Number.isFinite(exchange)&&exchange===event.round;
      const friendly=registeredExchange||/己方|友方|全队|自身|队友/.test(skill?.target||'')||['self','ally','team'].includes(profile.targetMode);
      if(!targets.length&&!(event.targets||[]).length&&event.skill&&!event.skipped&&!event.waited){
        for(const registration of event.fxRegistrations||[]){
          const unit=units.find(u=>u.uid===registration.uid);
          if(unit&&unit.alive!==false&&!targets.includes(unit))targets.push(unit);
        }
        for(const after of event.units||[]){
          const unit=units.find(u=>u.uid===after.uid);
          if(!unit||unit.alive===false)continue;
          const before=priorMarks.get(unit.uid)||[];
          if(!targets.includes(unit)&&after.formation?.marks?.some(m=>m.owner===source.uid&&m.born===event.round&&!before.includes(JSON.stringify(m))))targets.push(unit);
        }
        const registered=Number.isFinite(outcome?.setupUntil)&&outcome.setupUntil>=event.round;
        const copied=outcome?.copy&&JSON.stringify(outcome.copy)!==priorCopy;
        const beat=outcome?.beat&&outcome.beat.round===event.round;
        const bet=outcome?.bet&&outcome.bet.round===event.round;
        if(!targets.length&&source.girlId==='xs219'&&event.skill_key==='skill'&&outcome?.castRound===event.round){
          const aimed=units.find(u=>u.uid===outcome.aim&&u.alive!==false);if(aimed)targets.push(aimed);
        }
        if(!targets.length&&(friendly||registered||copied||beat||bet))targets.push(caster);
      }
      // Repeated hits and concurrent healing/shield records share one spatial anchor.
      if(sequence.flight)targets.splice(0,targets.length,...new Set(targets));
      const isGif=sequence.mode==='gif';
      if(isGif&&elapsed>0&&elapsed<sequence.baseDuration&&targets.length)mountGif(targets,caster,stage,scale);
      if(isGif&&gifNodes.length){
        const vis=elapsed>0&&elapsed<sequence.baseDuration;
        for(const node of gifNodes)node.style.opacity=vis?'1':'0';
      }
      textures.beginFrame();
      for(const [i,canvas]of canvases.entries()){
        const dpr=Math.min(2,root.devicePixelRatio||1),w=Math.round(stage.width*dpr),h=Math.round(stage.height*dpr);
        if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
        const ctx=canvas.getContext('2d');ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);ctx.setTransform(dpr*scale,0,0,dpr*scale,0,0);
        root.FrostSequenceEffects.draw(ctx,{cardId:source.girlId,skillKey:event.skill_key,variant:event.variant,elapsed,duration:sequence.baseDuration,textures,
          scene:{caster,targets},beatTargets,reduced,worldWidth:1000,layer:i?'front':'back',scale:recipe?.tuning.scale||1,actual:true,gifDomHandled:isGif&&gifMounted});
      }
      const stats=textures.stats();
      for(const canvas of canvases){canvas.dataset.elapsed=String(Math.round(elapsed));canvas.dataset.textures=stats.drawnTextures.join(',');canvas.dataset.sequenceFrame=stats.sequenceFrame==null?'':String(stats.sequenceFrame);canvas.dataset.targets=targets.map(u=>u.uid).join(',');}
    }
    return {
      draw,
      ready:()=>textures.stats().texturesReady,
      loaded:()=>textures.stats().sequenceReady,
      stats:()=>textures.stats(),
      destroy(){
        if(closed)return;
        closed=true;
        textures.destroy();
        canvases.forEach(c=>c.remove());
        gifNodes.forEach(n=>n.remove());
        if(persistent)persistent.style.visibility=oldVisibility;
        state.dreamEffects?.draw();
        state.specialistEffects?.draw();
      }
    };
  }
  root.FrostSequenceBattle=Object.freeze({begin});
})(window);
