/* Bell tower encounters. Eclipse demo movement, weapon trails and debris sampled
   on the game's report clock. BattleHitHandler owns numbers, statuses and HP. */
window.FrostBellFX = (() => {
  'use strict';
  // Normal / charged techniques. A second form has explicit keys, even for basics.
  const moves = {
    'abyss-lord': ['needle', 'verdict'],
    kiln: ['maul', 'forge'],
    hart: ['seed', 'grove'],
    siren: ['chord', 'breaker'],
    'moth-queen': ['scale', 'shears'],
    'frost-whale': ['ice', 'capsize'],
    'eclipse-colossus': ['fist', 'totality'],
    wolf: ['claw', 'hunt'],
    cinder: ['scorch', 'bite'],
    golem: ['maul', 'wall'],
    mage: ['wisp', 'toll'],
    'lantern-wisp': ['spark', 'harvest'],
    reef: ['tide', 'anchor'],
    quill: ['nib', 'redact'],
  };
  const clock = {'bell-needle':'needle', 'bell-unwind':'eclipse', 'bell-split':'split', 'bell-stillness':'midnight'};
  // First contact, recovery and optional spacing in battle milliseconds.
  const beats = {
    maul:[484,444], claw:[348,410], scorch:[336,364], eclipse:[740,660,0],
    verdict:[680,510,104], midnight:[648,544,116], split:[406,378,268],
    forge:[710,520,112], harvest:[450,360,90], wall:[438,412,90],
    hunt:[404,396], bite:[436,392], anchor:[505,444,75], toll:[485,420],
    grove:[570,560,76], breaker:[590,550,62], shears:[564,516,95],
    capsize:[692,562,80], totality:[704,580,68], redact:[470,444],
  };
  const melee = new Set(['maul','claw','hunt','bite','scorch','forge','fist']);
  const slam = new Set(['maul','forge','fist','capsize','totality','anchor']);
  const damage = t => !t.blocked && (t.damage>0 || t.absorbed>0);
  const sat = v=>Math.min(1,Math.max(0,v)), out = t=>1-(1-sat(t))**3;
  const smooth = x => (x=sat(x), x*x*(3-2*x));
  const tau=Math.PI*2, gold='#ffdb83', white='#fff6e6';
  const noise=Array.from({length:541},(_,i)=>Math.sin(731.21*i+4)*1093.17%1*.5+.5);
  const rnd=i=>noise[i%541];

  function plan(src, event) {
    const id=src.bellEntry?.id, pair=moves[id], key=event.skill_key;
    if (!Array.isArray(pair) || src.girlId || src.monsterId || event.passive || event.skipped || event.waited) return null;
    const phase=id==='abyss-lord' && key==='bell-unwind' && event.kind==='aura';
    if (!phase && event.kind!=='action') return null;
    const type=(id==='abyss-lord' && Object.hasOwn(clock,key) && clock[key]) ||
      (key==='bell-'+id ? pair[1] : !event.skill && (!key || key==='normal') ? pair[0] : null);
    if (!type) return null;
    const [first,recover,gap=72]=beats[type] || [390,338];
    const hits=[];
    for (const [index,t] of (event.targets||[]).entries()) {
      const parts=t.parts?.length ? t.parts : [t];
      parts.forEach((part,i)=>hits.push({target:part===t?t:{...part,uid:t.uid},
        index,last:i===parts.length-1,at:first+index*gap+i*250}));
    }
    hits.sort((a,b)=>a.at-b.at || a.index-b.index);
    const endHit=hits.at(-1)?.at ?? first;
    const big=!!event.skill || phase;
    return {id,type,first,recover,hits,endHit,duration:endHit+recover,big,
      contact:melee.has(type) && hits.some(h=>damage(h.target)),heavy:slam.has(type),
      dir:src.side==='ally'?1:-1, color:src.fxColor||src.bellEntry.fxColor||'#c995ff',
      accent:src.fxAccent||src.bellEntry.fxAccent||gold,
      enraged:id==='eclipse-colossus' && src.hp*2<=src.maxHp};
  }

  const art = {
    'abyss-lord':'verdict clock sickle', kiln:'hammer fault', hart:'tree lantern leaves',
    siren:'harp wave shell', 'moth-queen':'wing', 'frost-whale':'berg fluke ice',
    'eclipse-colossus':'sun fist flare', wolf:'rake', cinder:'jaw', golem:'shield',
    'lantern-wisp':'mote', mage:'bell', reef:'anchor', quill:'quill ink',
  };
  const files = new Map();
  function preload(src) {
    const id=src.bellEntry?.id;
    if (!Array.isArray(moves[id]) || src.girlId || src.monsterId) return;
    const folder=src.bellEntry.boss?'bosses':'enemies';
    const paths=art[id].split(' ').map(name=>[name,
      'content/'+folder+'/'+id+'/assets/fx/battle/'+name+'.webp']);
    paths.push(['impact','content/bosses/kiln/assets/fx/battle/impact.webp'],
               ['ring','content/bosses/siren/assets/fx/battle/ring.webp']);
    for (const [name,path] of paths) {
      if (files.has(name)) continue;
      const im=new Image();
      im.decoding='async';
      im.onerror=()=>files.delete(name);
      files.set(name,im);
      im.src=path;
    }
  }
  const glowCache=new Map();
  function sprite(col){
    if(glowCache.has(col))return glowCache.get(col);
    const canvas=document.createElement('canvas');canvas.width=canvas.height=96;
    const c=canvas.getContext('2d'),g=c.createRadialGradient(48,48,0,48,48,48);
    g.addColorStop(0,col);g.addColorStop(.18,col+'b7');g.addColorStop(.48,col+'46');g.addColorStop(1,col+'00');
    c.fillStyle=g;c.fillRect(0,0,96,96);glowCache.set(col,canvas);return canvas;
  }
  function painter(c,w,h) {
    const u=Math.min(w/1320,h/800), r=Math.max(18,103*u);
    // Pivoted material cutouts can be mirrored or revealed from a planted edge.
    function detail(id,x,y,width,height,opacity=1,rotation=0,ax=.5,ay=.5,reveal=1) {
      const im=files.get(id);
      if (!im?.complete || !im.naturalWidth || opacity<=0 || reveal<=0 || !width || !height) return;
      c.save();
      c.translate(x,y);
      c.rotate(rotation);
      c.scale(Math.sign(width),Math.sign(height));
      const dx=Math.abs(width),dy=Math.abs(height),q=sat(reveal);
      c.globalAlpha*=sat(opacity);
      c.globalCompositeOperation='source-over';
      c.drawImage(im,0,im.naturalHeight*(1-q),im.naturalWidth,im.naturalHeight*q,
        -dx*ax,dy*(1-q-ay),dx,dy*q);
      c.restore();
    }
    function glow(x,y,rx,ry,col,alpha){
      const old=c.globalAlpha;c.globalAlpha=old*sat(alpha);c.drawImage(sprite(col),x-rx,y-ry,2*rx,2*ry);c.globalAlpha=old;
    }
    function line(x,y,X,Y,col,size=1){
      c.strokeStyle=col;c.lineWidth=size;c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.stroke();
    }
    function poly(col,...a){
      c.fillStyle=col;c.beginPath();c.moveTo(a[0],a[1]);for(let i=2;i<a.length;i+=2)c.lineTo(a[i],a[i+1]);c.closePath();c.fill();
    }
    function flash(x,y,d,col){
      glow(x,y,d,d*.35,col,.6);
      poly(white,x-d,y,x-d*.07,y-d*.046,x,y-d*.55,x+d*.07,y-d*.046,x+d,y,x+d*.07,y+d*.046,x,y+d*.55,x-d*.07,y+d*.046);
    }
    // A stroke has a transparent tail, two cutting edges and a hot tapered tip.
    function blade(x,y,X,Y,size,col,bend=0){
      const length=Math.hypot(X-x,Y-y);if(length<.4||size<=.12)return;
      c.save();c.translate(x,y);c.rotate(Math.atan2(Y-y,X-x));
      const g=c.createLinearGradient(0,0,length,0);g.addColorStop(0,col+'00');g.addColorStop(.54,col+'84');g.addColorStop(.85,col);g.addColorStop(1,white);
      c.fillStyle=g;c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(length*.53,bend-size,length,0);c.quadraticCurveTo(length*.59,bend+size,0,0);c.fill();
      c.beginPath();c.moveTo(length*.12,bend*.21);c.quadraticCurveTo(length*.58,bend*.91-size*.32,length,0);c.quadraticCurveTo(length*.55,bend*.88+size*.09,length*.12,bend*.21);c.fillStyle='#fff4d9d4';c.fill();
      c.restore();
    }
    function crystal(x,y,length,width,angle,col){
      c.save();c.translate(x,y);c.rotate(angle);
      const old=c.globalCompositeOperation;c.globalCompositeOperation='source-over';
      poly('#232055cc',0,0,-width,-length*.39,0,-length,width,-length*.61,width*.74,-length*.16);
      poly(col+'c4',0,0,-width,-length*.39,0,-length,width*.22,-length*.42);
      poly('#f3faffde',-width,-length*.39,0,-length,-width*.38,-length*.4);
      poly(col+'aa',width*.22,-length*.42,0,-length,width,-length*.61);
      line(0,-length,width,-length*.61,white,1.2);line(width,-length*.61,0,0,col,.9);
      c.globalCompositeOperation=old;c.restore();
    }
    function leaf(x,y,size,rot,col){
      c.save();c.translate(x,y);c.rotate(rot);
      c.fillStyle=col;c.beginPath();c.moveTo(-size,0);c.quadraticCurveTo(0,-size*.84,size,-size*.2);c.quadraticCurveTo(0,size*.77,-size,0);c.fill();
      line(-size*.87,0,size*.69,-size*.15,white,.9);c.restore();
    }
    function flight(type,x,y,X,Y,f,col,big,side){
      const arc=(type==='seed'?1.48:type==='tide'?-.6:type==='split'?side*.74:.17)*r;
      const px=v=>x+(X-x)*v, py=v=>y+(Y-y)*v-Math.sin(v*Math.PI)*arc;
      const head=px(f),high=py(f),base=Math.max(0,f-.38),size=(big?.33:.19)*r;
      const angle=Math.atan2(py(f)-py(f-.04),px(f)-px(f-.04));
      const bend=arc*Math.sin((f+base)*Math.PI/2)*-.28*(f-base)/.38;
      blade(px(base),py(base),head,high,size,col,bend);
      glow(head,high,r*.57,r*.42,col,.89);
      c.save();c.translate(head,high);c.rotate(angle);
      if(type==='needle'||type==='split'){
        poly(gold,-r*.82,0,-r*.34,-r*.054,0,0,-r*.34,r*.054);
        line(-r*1.25,0,0,0,white,2*u);flash(-r*.31,0,r*.26,col);
        for(let j=0;j<6;j++)line(-r*(.4+.08*j),-.08*r,-r*(.42+.08*j),.08*r,col,1.2*u);
      }else if(type==='seed'){
        for(let i=0;i<5;i++)leaf(-r*.18*i,r*.16*Math.sin(i*2+f*9),r*(.17-i*.014),f*9+i*2,i%2?gold:col);
      }else if(type==='ice')detail('ice',0,0,r*.48,r*1.35,1,-Math.PI/2,.5,.96);
      else if(type==='nib')detail('quill',0,0,r*1.32,r*.68,1,0,.98,.5);
      else if(type==='chord')detail('harp',0,0,r*.87,r,1,0,.78);
      else if(type==='scale')detail('wing',0,0,r,r,1,.67,.95,.08);
      else if(type==='spark')detail('mote',0,0,r,r*.84,1,0,.89);
      else if(type==='tide')detail('wave',0,0,r*1.1,r*.85,1,0,.88);
      else {
        for(let i=0;i<7;i++){
          const dy=Math.sin(i*3.3+f*10);
          blade(-r*(.55+rnd(i)*.85),dy*size,0,0,size*.43,i%2?col:gold,dy*r*.35);
        }
      }
      c.restore();
    }
    // Rear layer. The sky, wake, and winding mechanism recede before impact.
    function charge(a,ms) {
      const {type,first,from,to,hand,body,big,dir,color:col,accent}=a;
      const t=sat(ms/first), pulse=Math.sin(Math.PI*t), fade=sat((a.duration-ms)/a.recover);
      c.save();
      if (big) {
        c.globalAlpha=sat(ms/200)*fade*(from.u.boss?.42:.18);
        c.fillStyle='#100825';
        c.fillRect(0,0,w,h);
        c.globalAlpha=1;
      }
      c.globalCompositeOperation='lighter';
      if(t<1){
        const x=hand.x,y=hand.y;
        glow(x,y,r*(big?1.25:.6),r*.68,col,pulse*.63);
        if(big){
          glow(body.x,body.foot,r*1.92,r*.36,col,pulse*.78);
          for(let i=0;i<12;i++){
            const v=(i*.37+t*1.32)%1, dx=-dir*r*(.6+rnd(i))*v,dy=(rnd(i+40)-.5)*r*1.8*v;
            c.globalAlpha=(1-v)*pulse;
            blade(x+dx*1.6,y+dy*1.55,x+dx,y+dy,r*.04,col,dy*.32);
          }
          c.globalAlpha=1;
        }
      }
      const x=body.x,y=body.y, z=out(t*1.6)*fade;
      if (type==='verdict' || type==='midnight' || type==='eclipse') {
        const turn=type==='midnight'?-1:1;
        const d=r*(type==='eclipse'?4.1:3.5);
        detail('clock',x,y,d,d,z,turn*(t*1.82+ms*.0006));
        for (let j=0;j<12;j++) {
          const angle=j*tau/12-turn*t*1.3;
          const dx=Math.cos(angle),dy=Math.sin(angle);
          const k=d*(.44+(1-out(t))*.33);
          c.globalAlpha=z;
          blade(x+dx*k,y+dy*k,x+dx*d*.35,y+dy*d*.35,r*(j%3?.05:.11),j%2?col:gold);
        }
      } else if (type==='breaker') {
        detail('harp',x,y-r*.3,dir*r*3.3,r*3.65,z,dir*(t-.78)*.35);
      } else if (type==='grove') {
        for (const side of [-1,1]) {
          detail('tree',x+side*r*.32,body.foot,side*r*2.6,r*3.7,z*.87,side*.32,.5,.98,out(t*1.4));
          detail('lantern',x+side*r*1.08,y-r*(.6+.33*Math.sin(ms*.005+side)),r*.55,r*.86,z);
        }
      } else if (type==='shears') {
        for (const side of [-1,1]) {
          const flap=.28+.72*Math.abs(Math.cos(t*4.6));
          detail('wing',x,y+r*.5,side*r*2.75*flap,r*2.94,z,side*(.27-t*.6),.06,.9);
        }
      } else if (type==='capsize') {
        const cx=from.x+(w*.52-from.x)*out(t);
        detail('fluke',cx,body.foot-r*.24,dir*r*4.3,r*4.35,z,-dir*(.46-t*.68),.5,.92,out(t*1.6));
        detail('ring',cx,body.foot,r*(3+t*2),r,z);
      } else if (type==='totality') {
        const d=r*(2+out(t)*2.4)*(a.enraged?1.16:1);
        glow(x,y,d*.8,d*.8,col,z);
        c.globalCompositeOperation='source-over';
        c.fillStyle='#100920';c.globalAlpha=z;c.beginPath();c.arc(x,y,d*.299,0,tau);c.fill();
        c.globalCompositeOperation='lighter';c.globalAlpha=1;
        detail('sun',x,y,d,d,z,ms*.0012);
        for (let j=0;j<24;j++) {
          const angle=j*2.4+ms*.002, k=(ms*.0015+rnd(j))%1, radius=d*(.88-k*.57);
          const X=x+Math.cos(angle)*radius,Y=y+Math.sin(angle)*radius;
          c.globalAlpha=Math.sin(k*Math.PI)*z;
          blade(X,Y,x+(X-x)*.86,y+(Y-y)*.86,r*.045,j%2?col:accent);
        }
      }
      if (a.contact) {
        if(t>.26&&t<1){
          const p=sat((t-.26)/.74);
          c.globalAlpha=Math.sin(p*Math.PI);
          const tail=from.x+(body.x-from.x)*.1;
          for(let j=0;j<(big?12:5);j++){
            const dy=(rnd(j+14)-.5)*body.h*.75;
            const aX=tail+(body.x-tail)*rnd(j+9)*.6;
            blade(aX,from.y+dy,body.x-dir*r*.12,body.y+dy*.52,r*(j%4?.036:.13),j%3?col:gold,dy*.48);
          }
          c.globalAlpha=1;
        }
        if(a.heavy && type!=='fist'){
          const p=sat((ms-first*.56)/(first*.44));
          if(p>0 && ms<=first+200){
            const x=to.x-dir*to.h*.04, y=to.foot, height=big?r*2.85:r*1.82;
            c.globalAlpha=sat((first+200-ms)/200);
            blade(body.x-dir*r,body.y-height*.46,x-dir*r*.95*(1-p),y-height*(1-p),r*(big?.54:.27),col,-r*1.33);
            blade(x-dir*r*.91,y-height,x,y-height*(1-p),r*.12,gold,-r*.47);
          }
        }
      }
      c.restore();
    }

    function approach(a,hit,i,ms) {
      const {type,big,hand,dir,first,color:col,accent}=a;
      const {p,target,at}=hit;
      if (!p || ms>at || type==='eclipse') return;
      const f=sat(1-(at-ms)/(first*.64));
      if (f<=0) return;
      const x=p.x-(target.blocked?dir*p.w*.36:0), y=p.y, foot=p.foot;
      const k=f*f, fade=sat(f*5), arch=Math.sin(f*Math.PI);
      const X=hand.x+(x-hand.x)*f,Y=hand.y+(y-hand.y)*f;
      c.save();
      c.globalCompositeOperation='lighter';
      c.globalAlpha=fade;
      if (target.heal || target.shield) {
        const top=Y-r*.84*arch;
        blade(hand.x,hand.y,X,top,r*.065,col,-r*.55);
        if (type==='grove') {
          for (let j=0;j<6;j++) {
            const angle=j*tau/6+f*2, radius=r*(1-k)*2;
            detail('lantern',x+Math.cos(angle)*radius,y+Math.sin(angle)*radius*.66,r*.34,r*.52,arch);
          }
        } else if (type==='harvest') {
          detail('mote',X,top,dir*r*1.47,r*1.23,1,-dir*.43*Math.cos(f*Math.PI));
        } else if (type!=='eclipse') {
          detail(type==='wall'?'shield':'shell',x,foot-p.h*.5*k,r*f,r*1.35,.7*f);
        }
        flash(X,top,r*.36,accent);
      } else if (type==='verdict' || type==='midnight') {
        const sweep=type==='midnight', drift=dir*r*(sweep?3.6:1.15);
        const height=sweep?r*1.84:Math.min(h*.61,y+r*.3);
        const bx=x-drift*(1-k),by=y-height*(1-k);
        const angle=-Math.atan2(drift,height);
        glow(x,foot,r*1.12,r*.19,col,(1-f)*.68);
        blade(bx-drift*.65,by-height*.65,bx,by,r*.13,col,r*.38*dir);
        detail('verdict',bx,by,r*1.96,r*3.24,1,angle,.5,.99);
        glow(bx,by,r*.48,r*.56,col,.82);
      } else if (type==='forge' || type==='anchor' || type==='capsize') {
        const height=Math.min(foot+r*.42,r*(type==='capsize'?4.3:3.25));
        const bx=x-dir*(1-k)*r*(type==='anchor'?1.8:.62),by=foot-height*(1-k);
        detail('ring',x,foot,r*(2.28-1.14*f),r*.46,.8);
        if (type==='anchor') {
          for (let n=1;n<12;n++) {
            const l=n/12;
            const cx=hand.x+(bx-hand.x)*l,cy=hand.y+(by-r*.9-hand.y)*l+r*Math.sin(l*Math.PI)*.32;
            crystal(cx,cy,r*.16,r*.04,dir*.85,col);
          }
        }
        const size=type==='anchor'?1.55:type==='capsize'?2.15:2.55;
        detail(type==='forge'?'hammer':type==='anchor'?'anchor':'berg',bx,by,dir*r*size,r*size*1.12,1,
          dir*(1-f)*(type==='forge'?1.74:.36),.5,.96);
        blade(bx-dir*r*.36,by-r*1.8,bx,by,r*.096,col,dir*r*.33);
      } else if (type==='totality') {
        const by=y-r*2.9*(1-k),d=r*(a.enraged?2.35:1.84);
        for (let j=-1;j<=1;j++) blade(x+r*j,by-r*1.86,x+r*j*.43,by,r*.14,j?accent:col);
        c.globalCompositeOperation='source-over';
        c.fillStyle='#120d25';c.beginPath();c.arc(x,by,d*.295,0,tau);c.fill();
        detail('sun',x,by,d,d,1,-f*1.82);
      } else if (type==='shears') {
        // The trailing edge folds first. Both cutting tips meet at the reported UID.
        for (const s of [-1,1]) {
          const span=r*(1-k)*1.56;
          detail('wing',x+s*span,y,s*r*(1.63-.93*k),r*1.98,1,s*(.52-.95*k),.12,.67);
          blade(x+s*span*1.67,y-r*.98,x+s*span,y,r*.11,col,-s*r*.32);
        }
      } else if (type==='grove') {
        const cy=hand.y+(foot-hand.y)*f-arch*r*1.65;
        detail('lantern',X,cy,r*.52,r*.86,1,dir*(f-.6)*1.06,.5,.92);
        blade(X-dir*r*.77,cy-r*.54,X,cy,r*.1,accent,r*.28);
        glow(x,foot,r*f,r*.21,col,.86);
      } else if (type==='breaker') {
        const by=Y+r*.46*arch;
        for (let j=-1;j<=1;j++) {
          const dy=r*j*.19;
          blade(hand.x,hand.y+dy,X,by+dy,r*.064,j?col:accent,dir*r*.4*Math.sin(f*7+i+j));
        }
        detail('wave',X,by,dir*r*1.77,r*1.58,1,dir*(f-.84)*.38,.82,.51);
      } else if (type==='redact') {
        const bx=hand.x+(x-hand.x)*k,by=hand.y+(y-hand.y)*k-arch*r*1.72;
        const angle=Math.atan2(y-hand.y+r*2.65,x-hand.x);
        blade(hand.x,hand.y,bx,by,r*.12,col,-r*1.28);
        detail('quill',bx,by,r*2.44,r*1.21,1,angle,.985,.51);
      } else if (type==='toll') {
        detail('bell',hand.x,hand.y,dir*r*1.61,r*1.61,1,dir*Math.sin(f*7)*.49,.5,.25);
        for (let j=0;j<3;j++) {
          const q=Math.max(0,f-j*.155);
          detail('ring',hand.x+(x-hand.x)*q,hand.y+(y-hand.y)*q,r*(.68+q),r*.63,1-j*.22,Math.PI*.5);
        }
      } else if (type==='bite') {
        for (const s of [-1,1]) detail('jaw',x,y+s*r*(1-k)*.7,dir*r*1.65,-s*r*1.04,1,-s*dir*.36*(1-k),.5,.82);
      } else if (type==='fist') {
        detail('fist',hand.x+(x-hand.x)*k,Y,r*1.02,r*1.45,1,-dir*Math.PI*.5,.5,.95);
      } else if (type==='hunt') {
        detail('rake',x-dir*r*(1-k)*1.21,y+r*(1-k),dir*r*1.77,r*1.69,k);
      } else if (!melee.has(type) && type!=='eclipse') {
        flight(type,hand.x,hand.y,x,y,f,type==='split' && i%2?accent:col,big,i%2?-1:1);
      }
      c.restore();
    }
    function fracture(a,ms) {
      const {from,first,color:col,accent}=a;
      const t=sat(ms/first), age=sat((ms-first)/a.recover), v=out(age);
      c.save();c.translate(from.x,from.y);
      c.globalCompositeOperation='lighter';c.globalAlpha=1-age;
      for (let j=0;j<17;j++) {
        const d=(1-out(t))*r*3.7+r*.47+rnd(j)*r*.75+v*r*(1+rnd(j+9)*2.64);
        c.rotate(2.399);
        crystal(d,0,r*(.54+rnd(j))*(1-v*.62),r*.075,-1.15+j*v,j%2?col:accent);
      }
      if (ms>=first) {
        blade(-from.x,0,w-from.x,0,r*.55*(1-v),col);
        detail('impact',0,0,r*(3+v*3),r*2.2,1-v);
        if(ms-first<46) flash(0,0,r*2.1*(1-v),white);
      }
      c.restore();
    }

    function support(type,p,t,d,col,accent,shield) {
      const v=out(t), foot=p.foot-p.y;
      glow(0,foot,d*1.45,d*.31,col,.83);
      if (shield) {
        const open=out(t*2.8), tilt=(1-open)*.6;
        for (let i=-1;i<=1;i++) {
          const x=i*d*(.29+.44*(1-open));
          const y=foot-(.99-.16*Math.abs(i))*p.h*open;
          blade(x,foot,x,y,d*.12,col,i*d*.12);
          flash(x,y,d*.14,accent);
        }
        if (type==='wall') {
          detail('shield',0,foot,d*(.6+.7*open),p.h*1.07,1,0,.5,.95,open);
        } else if (type==='breaker') {
          for (const side of [-1,1]) detail('shell',0,foot,side*d,1.04*p.h,.86,side*(.38+tilt),.26,.94,open);
        } else {
          detail('mote',0,foot-p.h*open*.58,d*1.34,d,.9);
          detail('ring',0,0,p.h,d*1.28,.95,-Math.PI*.5);
        }
      } else {
        for (let i=0;i<12;i++) {
          const q=i*7, x=d*(rnd(q)-.5)*1.45+Math.sin(i+v*5)*d*.12;
          const y=foot-(rnd(q+32)*.39+t*.97)*p.h;
          leaf(x,y,d*(.05+.076*rnd(q+19)),t*6+i,i%3?col:accent);
          if(i%3===0)flash(x,y,d*.11,white);
        }
      }
    }

    function erupt(type,d,t,col,accent) {
      const v=out(t);
      if (type==='forge') {
        detail('fault',0,0,d*(1.74+1.12*v),d*(.46+1.26*out(t*2.7)),sat((1-t)*2),0,.5,.9);
      } else if (type==='capsize') {
        detail('ring',0,0,d*(1+v*1.37),d*.52,1);
        for (let j=-2;j<=2;j++) {
          const k=sat(t*1.45-Math.abs(j)*.115);
          const len=d*(1.71-.32*Math.abs(j))*out(k*3)*sat((1-k)*2.1);
          detail('ice',j*d*.21,0,d*.54,-len,1,j*.23,.5,.04);
          if (k>.24) crystal(j*d*v,-d*(Math.sin(k*Math.PI)+.16),d*.28,d*.07,j+k*8,col);
        }
        return;
      }
      for (let j=0;j<(type==='forge'?7:4);j++) {
        const q=j*7,sign=j%2?1:-1,X=sign*d*(.35+rnd(q)*1.45)*v;
        const Y=(rnd(q+31)-.4)*d*.38;
        let a=0,b=0;
        for(let k=1;k<=5;k++) {
          const x=X*k/5,y=Y*k/5+(rnd(q+14*k)-.5)*d*.14;
          line(a,b,x,y,'#220d20',u*5);
          line(a,b,x,y,k%2?col:accent,Math.max(.7,u*(5-k)));
          a=x;b=y;
        }
        if (j%2===0) glow(X,Y,d*.32,d*.07,accent,1-t);
      }
    }

    function impact(a,hit,seed,ms) {
      const {type,big,dir,accent}=a;
      const {p,target,at}=hit;
      const age=ms-at, life=Math.min(a.duration-at,big?635:418);
      if (!p || age<0 || age>=life || type==='eclipse') return;
      const t=age/life, fall=1-t, v=out(t), side=seed%2?-1:1;
      const col=type==='split' && seed%2?accent:a.color;
      const d=r*(big?1.27:.89)*(target.crit?1.15:1)*(a.enraged?1.12:1);
      const foot=p.foot-p.y, slam=['maul','forge','capsize','anchor','grove'].includes(type);
      const y=slam?foot:0;
      c.save();c.translate(p.x,p.y);c.scale(dir,1);
      c.globalCompositeOperation='lighter';c.globalAlpha=fall;
      if (target.blocked) {
        detail('ring',-p.w*.36,0,d*(1+v),d*.56,sat(1-t*2),Math.PI*.5);
        c.restore();return;
      }
      if (target.heal || target.shield) {
        support(type,p,t,d,col,accent,target.shield>0);
        c.restore();return;
      }
      if (!damage(target)) { c.restore();return; }
      const power=sat(1-t*4.3);
      glow(0,y,d*1.17,d*.8,col,power*.84);
      glow(0,foot,d*(1+v),d*.24,col,fall*.68);
      if (age<48) flash(0,y,d*(.53+.42*power),col);
      detail('impact',0,y,d*(1.39+v),d*(1.23-v*.72),power,slam?-1.48:-.19);
      if (big && (slam || type==='totality') && t<.46) {
        const spread=out(t/.46);
        detail('ring',0,foot,d*(.78+spread*2.42),d*(.22+spread*.44),1-t/.46);
      }
      if (type==='maul' || type==='forge' || type==='capsize') {
        c.save();c.translate(0,foot);erupt(type,d,t,col,accent);c.restore();
      } else if (type==='grove') {
        const k=out(t*2.36);
        detail('tree',0,foot,d*1.87,d*2.39,1,-.08,.48,.94,k);
        detail('lantern',d*.36,foot-d*1.61,d*.43,d*.69,sat((k-.78)*5),Math.sin(t*9)*.3,.5,.05);
        detail('leaves',d*v*.48,foot-d*v*1.43,d*1.56,d,.93,-v*.59);
      } else if (type==='breaker' || type==='anchor' || type==='tide' || type==='chord') {
        if (type==='anchor') detail('anchor',0,foot,d*1.03,d*1.26,sat(1.65-2*t),-.31*v,.5,.93);
        if (type==='breaker') {
          detail('wave',d*(v-.21),foot,d*(1.29+.71*v),d*(1.64-v*.57),1,v*.31,.58,.92);
        }
        detail('ring',0,foot,d*(.43+v*1.52),d*(.28+.28*v),1);
        for (let j=0;j<3;j++) {
          const dy=(j-1)*d*.19;
          blade(-d,dy+d*.63,d*v,dy-d*.72,d*.13*fall,j%2?col:accent,d*.91);
        }
      } else if (type==='shears' || type==='redact' || type==='scale' || type==='nib') {
        if (type==='redact') detail('ink',d*v*.36,0,d*(1.26+1.27*v),d*1.39,1,.64);
        for (const s of [-1,1]) {
          if (type==='shears') detail('wing',s*d*v*.7,0,s*d*(1-v),d*1.51,1,s*(v-.5));
          blade(-d,d*s*.62,d*(.47+v),-d*s*(.57+v*.43),d*fall*.18,s>0?col:accent);
        }
        if (target.shieldRemoved>0 || target.shield_removed>0) {
          for(let j=0;j<9;j++) crystal(d*(rnd(j)-.5)*v*1.8,d*((rnd(j+5)-.8)*v+t*t),d*.28,d*.068,j+t*7,'#93daff');
        }
      } else if (type==='totality') {
        detail('sun',0,0,d*(1.45+v),d*(1.45-1.32*v),1);
        detail('flare',0,0,d*(.6+2.4*v),d*1.58,sat(t*10));
        for (let j=-1;j<=1;j++) blade(-d*1.68,0,d*1.94,d*j*.24*v,d*.18*fall,j?col:accent);
      } else if (type==='claw' || type==='hunt' || type==='split' || type==='scorch' || type==='bite') {
        if(type==='split') detail('sickle',d*v*.42,-side*d*v*.42,d*1.95,side*d*1.62,1,side*(v-.27));
        if(type==='hunt') detail('rake',d*v*.54,-d*v*.64,d*1.82,d*1.86,1,v*.27);
        if(type==='bite') {
          for(const s of [-1,1]) detail('jaw',0,s*d*.17*v,d*1.47,-s*d*.97,1,s*v*.25,.5,.82);
        }
        for (let j=-1;j<=1;j++) {
          const dy=j*d*.23;
          blade(-d*.9,dy+d*side,d*(.35+v),dy-d*side*(.84+v*.55),d*.17*fall,j?col:accent,-side*d*.58);
        }
      } else if (type==='midnight' || type==='verdict') {
        if(type==='midnight') {
          detail('verdict',d*v*1.64,d*v*.73,-d*1.49,d*2.54,1-v,-1.07,.5,.99);
          blade(-d*1.7,-d*.74,d*1.86*v,d*.61*v,d*.21*fall,col,-d*.15);
        } else {
          detail('verdict',d*.24*v,foot*v,-d*1.49,d*2.54,sat(1.6-2.8*t),-.28,.5,.99);
        }
        blade(-d*.34,-d*1.74,d*.17,foot,d*.086*fall,col);
      } else if (type==='ice') {
        for(let j=-1;j<=1;j++) crystal(j*d*.24,foot,d*(1.17+rnd(j+6))*out(t*4)*fall,d*.14,j*.42,col);
      } else if (type==='seed') {
        for(let j=0;j<9;j++)leaf(d*v*(rnd(j)*1.53-.36),d*v*(rnd(j+17)-.6),d*.16,6*t+j,j%2?col:gold);
      } else {
        if (type==='toll' && target.rage_delta<0) {
          const dx=dir*(a.hand.x-p.x),dy=a.hand.y-p.y;
          for(let j=-1;j<=1;j++) blade(0,0,dx*v,dy*v,d*.068,j?col:accent,j*r*1.6);
        }
        for(let j=-1;j<=1;j++) {
          const spread=j*d*.23*v, slope=type==='needle'?-.3:.03;
          blade(-d*1.75,-spread,d*(.91+1.54*v),spread+d*slope,d*fall*(j?.082:.24),j?col:accent,spread*.45);
        }
      }
      // Momentum-driven ballistic spray, with a small backsplash and gravity.
      c.translate(0,y);
      const particles=big?(a.hits.length>3?18:30):12;
      for(let i=0;i<particles;i++){
        const j=i*9+seed*7;
        const vx=(rnd(j+27)*2.1+.43)*(i%6===0?-.65:1)*(slam&&i%2===0?-1:1);
        const vy=slam?-rnd(j+2)*2.4-.34:(rnd(j+2)-.64)*1.66;
        const x=vx*d*v,y=d*(vy*v+t*t*(slam?2.31:.8)),light=i%3?col:accent;
        if(slam&&y>d*.08)continue;
        c.globalAlpha=fall*(.53+rnd(j+54)*.45);
        if(i%3===0){
          c.save();c.translate(x,y);c.rotate(t*7+i);
          poly(light,0,-d*.081,-d*.025,d*.026,d*.047,0);c.restore();
        }else{
          const streak=fall*d*(.04+.15*rnd(j+26));
          line(x,y,x-vx*streak,y-(vy+t*1.27)*streak,light,(.88+rnd(j+33)*2.5)*u);
        }
      }

      c.restore();
    }
    return {charge,approach,impact,fracture};
  }

  function pose(a,ms,body) {
    const {from:p,to,dir,first,endHit,recover,contact:move,heavy}=a;
    const wind=smooth(ms/(first*.39)), thrust=smooth((ms/first-.34)/.64);
    const hold=a.big?130:68;
    const back=smooth((ms-endHit-hold)/(recover-hold));
    const contact=thrust*(1-back), anticipate=wind*(1-thrust);
    const stride=move?to.x-p.x-dir*(p.h*.48+to.h*.075):dir*p.h*.105;
    const rise=move?(to.foot-p.foot)*contact:0;
    const arc=move?(heavy?.46:a.type==='hunt'?.28:.15):.076;
    const air=Math.sin(Math.PI*thrust)*arc+Math.sin(Math.PI*back)*(move?.18:.05);
    const x=contact*stride-dir*anticipate*p.h*.095;
    let y=rise-p.h*(air+(move?0:.08*contact));
    if (move && heavy && ms>=first) y+=p.h*.045*(1-back);
    const z=1+contact*(a.big?.085:.041)-.045*anticipate;
    const tilt=dir*((move?6:3)*Math.sin(thrust*Math.PI)-anticipate*(heavy?13:6)+contact*2.4-Math.sin(back*Math.PI)*5);
    body.style.translate=x.toFixed(2)+'px '+y.toFixed(2)+'px';
    body.style.rotate=tilt.toFixed(2)+'deg';
    body.style.scale=z.toFixed(3);
    a.hand={x:p.x+x+dir*p.h*.24,y:p.foot+y-p.h*.61};
    a.body={x:p.x+x,y:p.y+y,foot:p.foot+y,h:p.h};
  }

  function cast(battle,src,event,sfx) {
    const a=plan(src,event);
    if (!a || !battle.nodes) return null;
    const stage=battle.stage, button=battle.nodes.get(src.uid)?.button;
    const body=button?.querySelector('.u-body'), face=body?.querySelector('.u-face');
    if (!body || !stage.clientWidth || !stage.clientHeight) return null;
    const layers=['back','front'].map(side=>{
      const canvas=document.createElement('canvas');
      canvas.className='specialist-action-canvas specialist-'+side;
      canvas.dataset.bellCast=a.type;
      canvas.setAttribute('aria-hidden','true');
      return {canvas,ctx:canvas.getContext('2d')};
    });
    if (layers.some(layer=>!layer.ctx)) return null;
    preload(src);
    const [back,front]=layers;
    const prior={translate:body.style.translate,rotate:body.style.rotate,scale:body.style.scale};
    const wasDriven=button.classList.contains('action-driven');
    const original=face?.getAttribute('src');
    const next=event.units?.find(u=>u.uid===src.uid)?.identity?.bellPhase===2 && src.bellEntry.phase?.battleImg;
    const banner=a.big && !battle.preview && !battle.report?.training && battle.scene.querySelector('#skill-banner');
    let w,h,start,raf,waiting,observer,dead=false,switched=false,launched=false;
    let lastSound=-Infinity,lastKick=-Infinity;

    function measure() {
      if (dead || !stage.clientWidth || !stage.clientHeight) return;
      w=stage.clientWidth; h=stage.clientHeight;
      const bounds=stage.getBoundingClientRect();
      const sx=w/bounds.width, sy=h/bounds.height;
      const points=new Map();
      for (const [uid,view] of battle.nodes) {
        const box=view.button.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        const u=battle.units.get(uid), im=view.button.querySelector('.u-face');
        const width=box.width*sx, height=box.height*sy;
        // object-fit:contain, bottom aligned. A wide beast's shoulder sits lower.
        const size=im?.naturalWidth?Math.min(height,width*im.naturalHeight/im.naturalWidth):height;
        const foot=(box.bottom-bounds.top)*sy;
        points.set(uid,{u,x:(box.left+box.width*.5-bounds.left)*sx,
          y:foot-size*.46,foot,h:size,w:width,top:foot-height});
      }
      a.from=points.get(src.uid);
      if (!a.from) return;
      for (const hit of a.hits) hit.p=points.get(hit.target.uid);
      a.to=a.hits.find(hit=>hit.p && damage(hit.target))?.p || a.hits.find(hit=>hit.p)?.p || a.from;
      a.actors=points;
      for (const layer of layers) {
        // Keep detail on the contact layer. The larger atmospheric layer can
        // use a smaller buffer, especially on high-density phone screens.
        const budget=layer===front ? 1450000 : 685000;
        const density=Math.min(window.devicePixelRatio||1,1.75,Math.sqrt(budget/(w*h)));
        const width=Math.round(w*density),height=Math.round(h*density);
        if (layer.canvas.width===width && layer.canvas.height===height && layer.paint) continue;
        layer.canvas.width=width;
        layer.canvas.height=height;
        layer.ctx.setTransform(density,0,0,density,0,0);
        layer.paint=painter(layer.ctx,w,h);
      }
    }
    measure();
    if (!a.from) return null;

    function paint(ms) {
      if (!a.from) return;
      pose(a,ms,body);
      for (const layer of layers) layer.ctx.clearRect(0,0,w,h);
      back.paint.charge(a,ms);
      if (a.type==='eclipse') {
        front.paint.fracture(a,ms);
        if (next && original && ms>=a.first && !switched) {
          face.src=next;switched=true;
        }
      }
      a.hits.forEach((hit,i)=>{
        if (ms<hit.at) front.paint.approach(a,hit,i,ms);
        else front.paint.impact(a,hit,i,ms);
      });
      // The number and health bars live inside the unit stacking context.
      // Feather the foreground over their narrow band instead of duplicating UI.
      const c=front.ctx;
      c.save();c.globalCompositeOperation='destination-out';
      for (const p of a.actors.values()) {
        c.globalAlpha=.88;
        c.drawImage(sprite(white),p.x-p.w*1.32,p.top-p.w*.81,p.w*2.64,p.w*1.43);
      }
      c.restore();
      if (banner) banner.style.opacity=String(Math.min(sat(ms/90),sat((a.first+70-ms)/160)));
      if (!launched && ms>=a.first*.39) {
        launched=true;
        if (battle.speed<4) sfx?.play(a.contact?'slash':'magic');
      }
    }

    function soundAndCamera(hit) {
      const {target:t,at,p}=hit;
      if (!p || t.blocked) return;
      const hurt=damage(t);
      if (hurt && at-lastKick>280) {
        lastKick=at;
        const weight=(a.big?7.6:a.heavy?5:2.6)*(t.crit?1.25:1);
        battle.vfx?.shake?.(weight,175,a.dir*(a.heavy?.27:1),a.heavy?1:.21);
        if (a.heavy || t.crit) battle.vfx?.hitStop?.(t.crit?40:28);
      }
      if (at-lastSound<120 && !t.shield && !t.heal) return;
      if (a.type==='eclipse' && lastSound<0) sfx?.play('boss');
      else if (t.heal || t.shield) sfx?.play(t.heal?'heal':'shield');
      else if (hurt) sfx?.bellStrike?.(a.type,!!t.crit,a.big);
      lastSound=at;
    }

    // Clamp the shared playback clock at the next contact. No cumulative
    // rounding per target, even with fractional frame times or speed changes.
    let cursor=0;
    function through(end,feedback) {
      if (dead) return Promise.resolve(false);
      return new Promise((resolve,reject)=>{
        waiting=resolve;
        function tick() {
          if (dead) return;
          try {
            if (!battle.isCurrent()) { destroy();return; }
            if (!battle.menuPaused) {
              const now=battle.playbackTime();
              const ms=now>=start+end?end:Math.max(0,now-start);
              const due=feedback && a.hits[cursor];
              paint(due && now>=start+due.at ? due.at : ms);
              while (feedback && cursor<a.hits.length && now>=start+a.hits[cursor].at) {
                const hit=a.hits[cursor++];
                feedback(hit.target,hit.index,hit.last);
                if (dead) return;
                soundAndCamera(hit);
                battle.contactAt=cursor<a.hits.length?start+a.hits[cursor].at:null;
              }
              if (ms>=end) { waiting=null;resolve(true);return; }
            }
            raf=requestAnimationFrame(tick);
          } catch (error) { waiting=null;reject(error); }
        }
        raf=requestAnimationFrame(tick);
      });
    }
    function segments(feedback) {
      if (dead) return Promise.resolve(false);
      stage.append(back.canvas,front.canvas);
      button.classList.add('action-driven');
      if (window.ResizeObserver) {
        observer=new ResizeObserver(measure);
        observer.observe(stage);
      }
      if (banner) {
        const name=document.createElement('div');
        name.className='sk-name';
        name.style.animation='none';
        banner.style.opacity='0';
        name.textContent=event.skill_name || src.skillName;
        clearTimeout(banner._t);
        banner.replaceChildren(name);
        banner.classList.remove('hidden');
      }
      if (a.big) battle.vfx?.focusPoint?.(a.to.x,a.to.y,1.068);
      start=battle.playbackTime();
      if (a.hits.length) battle.contactAt=start+a.first;
      return through(a.endHit,feedback);
    }
    function destroy() {
      if (dead) return;
      dead=true;
      cancelAnimationFrame(raf);observer?.disconnect();
      waiting?.(false);waiting=null;
      battle.contactAt=null;
      if (!wasDriven) button.classList.remove('action-driven');
      Object.assign(body.style,prior);
      if (switched) face.src=original;
      if (banner) {banner.classList.add('hidden');banner.style.opacity='';banner.replaceChildren();}
      for (const layer of layers) layer.canvas.remove();
    }
    return {segments,finish:()=>through(a.duration),destroy,duration:a.duration};
  }

  return Object.freeze({plan,preload,cast});
})();
