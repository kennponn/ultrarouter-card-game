(function(root){
  'use strict';
  // Grid, keyframes and GIF timing are authoring contracts; supports sheet / keyframes / gif modes.
  const entries=new Map(),defaults=new Map();
  // Battle and the studio share one clock. Keep the original artwork curves
  // in authored milliseconds, including short recoil and particle lifetimes.
  function ultimateTimeline(entry) {
    const {action,flight}=entry;
    const firstBatch=entry.mode==='choreography' && entry.skillKey.endsWith('-skill-2');
    // Batches 21/22 use "skill" for a finisher. Veil already authors at half speed.
    if ((!firstBatch && !action?.ultimate) || action?.river25 || action?.veil24 || entry.timeScale) return entry;
    const timeScale=2, scale=ms=>ms*timeScale;
    const hitTimes=(action||entry).hitTimes.map(scale);
    const releaseMs=scale(action?.releaseMs??flight.releaseMs);
    const recoveryMs=action && scale(action.recoveryMs);
    const baseDuration=action ? hitTimes.at(-1)+recoveryMs : scale(entry.baseDuration);
    // Batch 02 also carries an older sheet timeline. Its action track takes precedence.
    const recoverMs=action ? hitTimes.at(-1)+scale(90) : scale(flight.recoverMs);
    const timing={releaseMs,recoverMs};
    timing.tuning={...flight.tuning,chargeMs:releaseMs,
      travelMs:recoverMs-releaseMs,recoveryMs:baseDuration-recoverMs};
    const timelineMarkers=action ? [{id:'cast-start',at:0},{id:'release',at:releaseMs},
      ...hitTimes.map((at,i)=>({id:'hit-'+String(i+1).padStart(2,'0'),at})),
      {id:'recover-start',at:recoverMs},{id:'recover-end',at:baseDuration}] :
      entry.timelineMarkers?.map(m=>({...m,at:scale(m.at)}));
    return {...entry,timeScale,baseDuration,hitTimes,timelineMarkers,flight:{...flight,...timing},
      ...(action ? {action:{...action,timeScale,releaseMs,hitTimes,recoveryMs}} : {authored:entry})};
  }
  function register(entry){
    if(!entry||!entry.cardId||!entry.skillKey)return;
    if(root.FrostEditions?.mixed && root.FrostEditions.number(entry.cardId)===25 && !entry.action?.river25)return;
    if(root.FrostRift23?.owns(entry.cardId) && !entry.action?.rift23)return;
    if(root.FrostEditions?.mixed && root.FrostEditions.number(entry.cardId)===24 && !entry.action?.veil24)return;
    entry=ultimateTimeline(entry);
    const variant=entry.variant||'default';
    const key=entry.cardId+'/'+entry.skillKey;
    const normalized=Object.freeze({...entry,variant,mode:entry.mode||'sheet'});
    entries.set(key+'/'+variant,normalized);
    if(normalized.defaultVariant||!defaults.has(key))defaults.set(key,normalized);
  }
  for(const entry of root.FrostSequenceManifest||[])register(entry);
  for(const entry of root.FrostCardFxOverrides||[])register(entry);
  // Resolve once after overrides. An explicit normal always wins, and an old
  // sheet-only installation should retain its original attack.
  const batch=root.FrostBatch01Choreography;
  if(batch?.normalSequence) for(const id of Object.keys(batch.kinds)) {
    if(!defaults.has(id+'/normal')) register(batch.normalSequence(defaults.get(id+'/skill')));
  }
  function get(cardId,key,variant){
    const token=cardId+'/'+key;
    const found=variant?entries.get(token+'/'+variant)||entries.get(token+'/default'):defaults.get(token);
    return found||null;
  }
  // A sheet supplies the evolving silhouette. The 60 Hz layer follows live
  // anchors and routes contact accents to the recipients of this beat only.
  function drawFlight(ctx, frame, sequence, units) {
    const {caster}=frame.scene, rig=sequence.flight, hits=sequence.hitTimes;
    if(!caster||!units.length||frame.elapsed<=0||frame.elapsed>=frame.duration)return true;
    const t=frame.elapsed*sequence.baseDuration/frame.duration;
    const release=rig.releaseMs, first=hits[0], origin={x:caster.x,y:caster.y};
    const group=sequence.scope==='shared', flank=sequence.scope==='flank';
    const targets=flank?[{x:Math.max(115,Math.min(frame.worldWidth-115,caster.x+(caster.side==='enemy'?-145:145))),y:caster.y,h:caster.h}]:units;
    const mean=key=>targets.reduce((sum,v)=>sum+v[key],0)/targets.length;
    const span=Math.max(...targets.map(u=>u.x))-Math.min(...targets.map(u=>u.x));
    const center={x:mean('x'),y:Math.max(...targets.map(u=>u.y)),h:mean('h')};
    const scale=Math.max(.84,Math.min(1.14,frame.scale||1));
    const clamp=x=>Math.min(1,Math.max(0,x));
    const p=clamp((t-release)/(first-release)), travel=p*p*(3-2*p);
    const bodies=group?[center]:targets;
    const destinations=t<=release?[bodies[0]]:bodies;
    for(const u of destinations){
      const size=group?Math.min(frame.worldWidth*.72,Math.max(372,span+245)):Math.min(315,Math.max(235,u.h*1.62));
      const lift=rig.arc*4*p*(1-p);
      const x=origin.x+(u.x-origin.x)*travel,y=origin.y+(u.y-origin.y)*travel-lift;
      const radius=(186+(size*sequence.sizeFactor-186)*travel)*scale;
      frame.textures.drawSequence(ctx,frame.elapsed,frame.duration,x,y,radius,frame.layer);
    }
    if(frame.layer!=='back')return true;
    const {primary,accent}=sequence.palette;
    const low=frame.motionScale<.5||frame.reduced;
    const kind=rig.motif, support=rig.support;
    const path=(points,color,width,alpha)=>{
      ctx.beginPath();ctx.moveTo(...points[0]);
      for(let j=1;j<points.length;j++)ctx.lineTo(...points[j]);
      ctx.globalAlpha=clamp(alpha);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
    };
    ctx.save();ctx.lineCap='round';ctx.lineJoin='round';ctx.globalCompositeOperation='lighter';
    if(!low&&p>0&&p<1){
      for(const dst of bodies){
        const points=[];
        for(let j=0;j<17;j++){
          const z=clamp(p-(16-j)*.018), k=z*z*(3-2*z);
          let wave=Math.sin(Math.PI*z)*Math.sin(z*13+p*6)*rig.wave;
          if(kind==='bolt') wave+=Math.sin(j*71+Math.floor(t/65))*11;
          points.push([origin.x+(dst.x-origin.x)*k,origin.y+(dst.y-origin.y)*k-45-4*rig.arc*z*(1-z)+wave]);
        }
        const a=Math.sin(p*Math.PI);
        path(points,primary,7,a*.24);path(points.slice(5),accent,1.6,a*.84);
      }
    }
    const beatTargets=frame.beatTargets;
    for(const [index,hit] of hits.entries()){
      const dt=t-hit;
      if(dt<0||dt>380)continue;
      let contacts=targets;
      if(rig.hitMode==='ordered'){
        if(beatTargets){const uid=beatTargets[index];contacts=uid?targets.filter(u=>u.uid===uid):[];}
        else contacts=[targets[kind==='lantern'&&group?index%targets.length:0]];
      }else if(beatTargets&&rig.hitMode==='perTarget'){
        contacts=targets.filter(u=>beatTargets.filter(id=>id===u.uid).length>index);
      }
      const q=dt/380, alpha=(1-q)**2;
      for(const unit of contacts){
        const x=unit.x, y=unit.y-Math.min(57,unit.h*.31);
        const dir=index%2===0?-1:1;
        if(!support&&!low){
          const vx=kind==='steel'?62:kind==='lantern'?18:30;
          const vy=kind==='steel'?31:66;
          const line=[[x-dir*vx*(1-q),y-vy],[x+dir*vx*q,y],[x+dir*vx*(.55+q),y+vy*.53]];
          path(line,primary,8,alpha*.56);path(line,accent,dt<50?3:1.2,alpha);
        }
        ctx.strokeStyle=accent;ctx.lineWidth=low?1.3:2.2;ctx.globalAlpha=alpha*.9;
        ctx.beginPath();const r=17+57*(1-(1-q)**3);
        ctx.ellipse(x,unit.y-4,r,r*.28,0,0,2*Math.PI);ctx.stroke();
        if(low)continue;
        for(let j=0;j<7;j++){
          const a=j*2.399+index, vx=Math.cos(a)*(18+j*7), vy=(support?-1:Math.sin(a))*(24+j*7);
          const px=x+vx*(.4+q),py=y+vy*q+(support?-5:30)*q*q;
          path([[px,py],[px+.1*vx,py+.1*vy]],j%2?accent:primary,2.4*(1-q),alpha);
        }
      }
    }
    ctx.restore();
    return true;
  }
  function draw(ctx,frame){
    const sequence=get(frame.cardId,frame.skillKey,frame.variant),pool=frame.textures;
    if(!sequence||!pool)return false;
    if(sequence.mode!=='choreography'&&!pool.stats().sequenceReady)return false;
    if(frame.blocked)return true;
    const targets=(frame.scene.targets||[]).filter(u=>u&&u.alive!==false);
    const mode=sequence.mode||'sheet';
    if(mode==='choreography')return root.FrostBatch01Choreography?.draw(ctx,frame,sequence)||false;
    if(mode==='keyframes'){
      if(!targets.length&&!(sequence.keyframes||[]).some(k=>k.anchor==='caster'||k.anchor==='stage'))return true;
      return pool.drawKeyframes(ctx,frame.elapsed,frame.duration,frame.scene.caster,targets,frame.worldWidth,frame.layer,frame.scale||1);
    }
    if(!targets.length)return true;
    if(sequence.flight) return drawFlight(ctx,frame,sequence,targets);
    if(mode==='gif'){
      // Native GIF playback is rendered via DOM <img> overlay in FrostSequenceBattle / preview;
      // on canvas fallback (e.g. static seek), draw the loaded image cleanly.
      if(frame.gifDomHandled)return true;
      const scale=frame.scale||1;
      if(sequence.scope==='shared'){
        const x=targets.reduce((sum,u)=>sum+u.x,0)/targets.length,y=Math.max(...targets.map(u=>u.y));
        const spread=Math.max(...targets.map(u=>u.x))-Math.min(...targets.map(u=>u.x));
        const size=Math.min(frame.worldWidth*.82,Math.max(380,spread+250))*scale;
        pool.drawSequence(ctx,frame.elapsed,frame.duration,x,y,size,frame.layer);
      }else for(const u of targets)pool.drawSequence(ctx,frame.elapsed,frame.duration,u.x,u.y,Math.min(340,Math.max(220,u.h*1.65))*scale,frame.layer);
      return true;
    }
    const scale=frame.scale||1;
    const sizeFactor=sequence.sizeFactor||1;
    if(sequence.scope==='flank'){
      const caster=frame.scene.caster,sign=caster.side==='enemy'?-1:1;
      const x=Math.max(130,Math.min(frame.worldWidth-130,caster.x+sign*150));
      pool.drawSequence(ctx,frame.elapsed,frame.duration,x,caster.y,280*sizeFactor*scale,frame.layer);
    }else if(sequence.scope==='shared'){
      // One scene effect per action, anchored to the actual eligible group.
      const x=targets.reduce((sum,u)=>sum+u.x,0)/targets.length,y=Math.max(...targets.map(u=>u.y));
      const spread=Math.max(...targets.map(u=>u.x))-Math.min(...targets.map(u=>u.x));
      const size=Math.min(frame.worldWidth*.82,Math.max(380,spread+250))*sizeFactor*scale;
      pool.drawSequence(ctx,frame.elapsed,frame.duration,x,y,size,frame.layer);
    }else for(const u of targets)pool.drawSequence(ctx,frame.elapsed,frame.duration,u.x,u.y,Math.min(340,Math.max(220,u.h*1.65))*sizeFactor*scale,frame.layer);
    return true;
  }
  root.FrostSequenceEffects=Object.freeze({get,draw,register});
})(typeof window==='undefined'?globalThis:window);
