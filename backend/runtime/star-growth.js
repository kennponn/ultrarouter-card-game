/* Server-owned enemy presets. Account card stats are always supplied by Go. */
(function(root){
  'use strict';
  function stats(card,p,r){
    const q=r.quality[card.rarity]||r.quality.SR,star=p.star||card.star,baseline=Math.max(1,card.initialStars||1),raw=Math.max(0,star-baseline);
    let effective=0;for(let k=baseline+1;k<=star;k++)effective+=1+(k===12?2*q:k>=9?1.5*q:k>=6?q:0);
    const omega=Math.round(r.omega_base[star-1]*q*r.scale*1000)/1000,a=1+omega;
    const phi=Math.round((1+r.radiance_base[star-1]*q*r.scale)*1000)/1000,speed=1+Math.min(.5,.15*r.radiance_base[star-1]*q*r.scale);
    const result={...card.base},gear=root.FrostGrowth.gearFlat(card,p.gear),primary=root.FrostGrowth.gearModel.primary[card.id]||'atk';
    for(const [key,baseKey,levelRate,starRate,earlyStep,earlyGain,lateStep]of [['hp','hp',.06,.10,20,5,20],['atk','atk',.06,.10,20,1,120],['spAtk','atk',.06,.10,20,1,120],['def','def',.05,.08,40,1,160],['spDef','def',.05,.08,40,1,160],['spd','spd',.005,.01,160,1,1100]]){
      const base=card.base[key]??card.base[baseKey]??0,effort=Math.floor(Math.min(960,p.effort)/earlyStep)*earlyGain+Math.floor(Math.max(0,p.effort-960)/lateStep);
      let value=base*(1+levelRate*(p.level-1))*(1+starRate*effective)+(gear[baseKey]||0)*a;
      value=key==='spd'?value+effort*a:value*(1+p.steps*a/100)+effort*a;
      if(baseKey===primary)value*=1+.04*raw;
      value*=key==='spd'?speed:phi;
      if(key!=='spd')value*=1+p.nodes*a/100;
      result[key]=Math.round(value);
    }
    if(result.res!=null)result.res+=Math.round((Math.floor(Math.min(p.effort,960)/160)+Math.floor(Math.max(0,p.effort-960)/1500))*a);
    return result;
  }
  function combinesLifeSteal(unit){
    const growth=unit.equipment?.loadout?.starGrowth;
    return !!growth && (growth.b>1 || growth.cap>1);
  }
  root.FrostStarGrowth=Object.freeze({stats,combinesLifeSteal});
})(typeof window==='undefined'?globalThis:window);
