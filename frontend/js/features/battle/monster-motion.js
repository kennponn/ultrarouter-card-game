/* Original monster action sheets. CSS uses metadata only; no pixel reads. */
(function(root){
  'use strict';
  function frameAt(track,elapsed){
    const time=track.loop?Math.max(0,elapsed)%track.duration:Math.min(track.duration,Math.max(0,elapsed));
    if(track.frameTimes){let f=0;for(let i=1;i<track.frames;i++)if(time>=track.frameTimes[i])f=i;return f;}
    return Math.min(track.frames-1,Math.floor(time/track.duration*track.frames));
  }
  function create(id,key){
    const spec=root.FrostMonsterSequences?.[id],track=spec?.tracks[key];if(!track)return null;
    const node=document.createElement('span');node.className='monster-sequence';node.setAttribute('aria-hidden','true');node.dataset.monster=id;node.dataset.track=key;
    const texture=new root.Image();let disposed=false,ready=false,readyCallback=null;
    node.style.opacity='0';
    texture.onload=()=>{if(disposed)return;ready=true;node.style.opacity='1';readyCallback?.();};
    texture.onerror=()=>{node.style.opacity='0';};
    texture.src=spec.file;
    node.style.backgroundImage=`url("${spec.file}")`;node.style.backgroundSize=`${spec.columns*100}% ${spec.rows*100}%`;
    function draw(elapsed){const frame=frameAt(track,elapsed);node.dataset.frame=String(frame);node.style.backgroundPosition=`${spec.columns>1?frame/(spec.columns-1)*100:0}% ${spec.rows>1?track.row/(spec.rows-1)*100:0}%`;}
    draw(0);return {node,duration:track.duration,draw,onReady(callback){readyCallback=callback;if(ready)callback();},destroy(){disposed=true;texture.onload=texture.onerror=null;readyCallback=null;node.remove();}};
  }
  function cast(battle,source,event,tween){
    const id=source.monsterId, key=event.skill_key, tide=root.FrostMonsterTide;
    const track=root.FrostMonsterSprites?.get(id)?.tracks[key];
    if(!track || !tide?.designs[key] || event.passive || !battle.nodes)return null;
    const stage=battle.stage, face=battle.nodes.get(source.uid)?.button.querySelector('.u-face');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    if(!ctx || !face)return null;
    const units=[...battle.units.values()].map(u=>({
      uid:u.uid, id:u.monsterId||u.girlId, side:u.side, name:u.name, alive:u.alive,
      hp:u.hp, maxHp:u.maxHp, status:Object.fromEntries((u.monsterStates||[]).map(s=>[s.id,s])),
    }));
    const report={units}, sprites=new Map(), portraits=new Map(), opacity=face.style.opacity;
    let closed=false, resolveReady;
    const waiting=new Promise(resolve=>{resolveReady=resolve;});
    const loaded=()=>{
      if(closed || !art.ready || !sprites.get(id)?.stats().ready)return;
      resolveReady(!art.failed.length && !sprites.get(id).stats().failed);
    };
    const art=tide.load(report,loaded);
    sprites.set(id,root.FrostMonsterSprites.create(id,loaded));
    loaded();
    const action={kind:'action',src:source.uid,skill:key,name:event.skill_name||'',
      targets:(event.monsterTargets || event.targets.map(t=>t.uid)).filter(uid=>battle.units.has(uid))};
    const hit=track.hitTime??340,duration=Math.max(track.duration,hit+480);
    const events=[{time:0,event:action},...(event.monsterCues||[]).map(e=>({time:hit,event:e}))];
    const timeline={events,segments:[{start:0,end:duration,duration,action,track,events}]};
    function measure(){
      const field=stage.getBoundingClientRect();
      for(const u of units){
        const button=battle.nodes.get(u.uid)?.button;
        const rect=(button?.closest('.battle-slot')||button||stage).getBoundingClientRect();
        u.anchor={x:1280*(rect.left+rect.width/2-field.left)/Math.max(1,field.width),
          y:720*(rect.bottom-field.top)/Math.max(1,field.height)};
      }
    }
    const observer=root.ResizeObserver && new root.ResizeObserver(measure);
    function paint(time){
      if(closed)return;
      root.FrostTidePaint.draw({ctx,canvas,report,timeline,elapsed:Math.min(time,duration-.01),
        status:'playing',art,reduced:false,sprites,portraits,draws:[],units});
    }
    async function segments(feedback){
      if(closed)return false;
      canvas.className='specialist-action-canvas specialist-front';
      canvas.dataset.monsterCast=key;
      canvas.setAttribute('aria-hidden','true');
      stage.append(canvas);
      measure();observer?.observe(stage);face.style.opacity='0';
      if(!await tween(hit,t=>paint(t*hit)))return false;
      event.targets.forEach((target,i)=>feedback(target,i,true));
      return true;
    }
    function destroy(){
      if(closed)return;
      closed=true;resolveReady(false);observer?.disconnect();
      face.style.opacity=opacity;
      sprites.get(id).destroy();art.destroy();canvas.remove();
    }
    return {ready:()=>waiting,segments,duration,destroy,finish:()=>tween(duration-hit,t=>paint(hit+t*(duration-hit)))};
  }

  root.MonsterMotion=Object.freeze({create,frameAt,cast});
})(window);
