// fx/monster-sprites.js
(function(root){
  'use strict';
  // One texture per monster, shared by preview and replay. No pixel reads.
  const cache=new Map();
  const get=id=>root.FrostMonsterSequences?.[id]||null;
  function frameAt(track,elapsed,timing){
    let time=Math.max(0,Number(elapsed)||0);
    if(timing&&track.frameTimes){
      const charge=track.frameTimes[2],travel=track.frameTimes[5]-charge,recover=track.duration-charge-travel;
      const c=timing.chargeMs,t=timing.travelMs,r=timing.recoveryMs;
      time=time<c?time/Math.max(1,c)*charge:time<c+t?charge+(time-c)/Math.max(1,t)*travel:charge+travel+(time-c-t)/Math.max(1,r)*recover;
    }
    if(track.loop)time%=track.duration;
    if(track.frameTimes){
      // Subtracting a late segment start from a fractional hit key loses a few ULPs.
      let frame=0;for(let i=1;i<track.frames;i++)if(time+1e-7>=track.frameTimes[i])frame=i;
      return frame;
    }
    return Math.min(track.frames-1,Math.floor(time/track.duration*track.frames));
  }
  function create(id,onChange){
    const spec=get(id),notify=()=>onChange?.();let disposed=false,last=null;
    if(!spec)return {draw:()=>false,stats:()=>({status:'absent',ready:true,failed:0,frame:null,track:null}),destroy(){disposed=true;}};
    let entry=cache.get(id);
    if(!entry){
      entry={image:new root.Image(),status:'pending',users:new Set(),timer:null};cache.set(id,entry);
      const settle=status=>{if(entry.status!=='pending')return;entry.status=status;root.clearTimeout(entry.timer);entry.image.onload=entry.image.onerror=null;for(const notify of [...entry.users])notify?.();};
      entry.image.onload=()=>settle(entry.image.naturalWidth&&entry.image.naturalHeight?'loaded':'failed');
      entry.image.onerror=()=>settle('failed');
      entry.timer=root.setTimeout(()=>settle('failed'),12000);
      entry.image.src=spec.file;
    }
    entry.users.add(notify);
    return {
      draw(ctx,key,elapsed,x,y,height,options={}){
        last=null;
        const track=spec.tracks[key];
        if(disposed||entry.status!=='loaded'||!track||height<=0)return false;
        const frame=frameAt(track,elapsed,options.timing),sw=entry.image.naturalWidth/spec.columns,sh=entry.image.naturalHeight/spec.rows;
        const width=height*sw/sh,anchor=spec.anchor;
        ctx.save();ctx.translate(x,y);if(options.flipX)ctx.scale(-1,1);
        // A two-turn action can revisit the same timing key in a different pose.
        const column=options.poseColumns?.[frame]??frame;
        ctx.drawImage(entry.image,column*sw,track.row*sh,sw,sh,-width*anchor.x,-height*anchor.y,width,height);ctx.restore();
        last={track:key,frame,row:track.row,file:spec.file};return true;
      },
      stats(){return {status:disposed?'disposed':entry.status,ready:entry.status!=='pending',failed:entry.status==='failed'?1:0,frame:last?.frame??null,track:last?.track??null,row:last?.row??null,file:spec.file,drawn:!!last};},
      destroy(){if(disposed)return;disposed=true;last=null;entry.users.delete(notify);if(!entry.users.size){root.clearTimeout(entry.timer);entry.image.onload=entry.image.onerror=null;cache.delete(id);}}
    };
  }
  root.FrostMonsterSprites=Object.freeze({get,create,frameAt,inspect:()=>({textures:cache.size,pending:[...cache.values()].filter(e=>e.status==='pending').length})});
})(typeof window==='undefined'?globalThis:window);
;
// fx/monster-night.js
(function(root){
  'use strict';
  const preset = {
    title:'怪物第二批 · 逆钟鲸落', environment:'wetland', seed:1,
    team:['m012','m022','m049','m058','m035','m041'],
    enemyTeam:['m006','m045','m033','m031','m047','m051']
  };
  // Side length, clearance above water, foley material, reflected light.
  const forms={
    m006:[156,0,'thorn','#ffb751'], m012:[161,0,'steel','#99daff'],
    m022:[200,25,'wyrm','#49ffcf'],m031:[153,0,'paper','#ff7155'],
    m033:[156,0,'steel','#ffd997'],m035:[140,30,'mirror','#ffcb62'],
    m041:[149,0,'thorn','#90ffa6'],m045:[179,4,'rook','#ffc872'],
    m047:[145,3,'silk','#cbadff'],m049:[162,0,'rock','#ffdf91'],
    m051:[156,36,'rime','#83f6ff'],m058:[155,0,'paper','#ff7953']
  };
  const labels={untargetable:'潜水',algae:'小谷',boneLight:'照骨',sharedHeal:'共苦',entangle:'缠绕',
    swapDefense:'翻面',nextNormal:'反咬',borrowed:'借刀',order:'倒钟'};
  const designs={
    'm006-s1':['rakeRoot','前爪','守住果核，腕下三道爪锋翻起湿土，碎根比爪尖晚半拍落下。'],
    'm006-s2':['kernel','果核','吐核，果壳磕开，回音从壳缝里追上回头的猎物。'],
    'm012-s1':['peck','喙尖','白羽压低，喙尖钉实，羽梢还在顺势向前。'],
    'm012-s2':['mortise','目标榫口','喙沿缝插入，借短边撬开木榫，断面受光后才崩出木刺。'],
    'm022-s1':['breach','水面','第一次沉入冷水层，下一次破水。浪墙从前排背后翻过，落水晚于撞击。'],
    'm022-s2':['valley','鲸背','旧藻瓦整片滑落，铺成同伴身后的浅谷，场地结束才退去。'],
    'm022-s3':['kelp','友方潮面','松藻浮至伤者身侧，随上涌的水线舒展。只在实际恢复处亮起。'],
    'm022-s4':['soundings','深水','鲸鸣压低整片水面，层层暗涌越过敌阵，水柱倒卷。'],
    'm031-s1':['tongue','舌尖','长舌弹出，舌尖反卷，钩住的印纸沿原路抽回。'],
    'm031-s2':['swallow','敌方符印','墨囊先黑，封住的符才从对方身上揭起折入喉中。'],
    'm031-s3':['recast','喉囊','纸符离口碎成墨点，沿复制结果辨认真正的受力者。'],
    'm033-s1':['scrape','爪垫','贴水蹿进，白爪错身刮过，借到刀后才有银刃补光。'],
    'm033-s2':['filch','对方持物处','布带兜紧，一柄银刀脱手回旋，刀柄先落进獭爪。'],
    'm035-s1':['grain','腹中砂线','鞘翅把砂粒压成一枚棱针，破风时留下一缕金砂。'],
    'm035-s2':['siphon','对方漏斗','漏斗高悬，细砂逆着重力从对方腰际抽向虫腹。'],
    'm035-s3':['hourglass','目标上方','铜框沙漏立起，掠过最薄的侧面后倒扣，落砂骤停。'],
    'm041-s1':['snare','根部','钩须在目标下方穿出，先兜背，再收紧前襟。'],
    'm041-s2':['equalize','两处心脉','两叶相背，红脉横贯两体，合拢的一刻均分生命比例。'],
    'm045-s1':['owl','喙尖','滑翔中突然拢翼，喙先至，点金羽沿俯冲方向掠过。'],
    'm045-s2':['late','敌方头顶','沉钟斜摆，钟舌落下的瞬间，时针被齿隙卡住。'],
    'm045-s3':['rewind','高空','三声振翅，倒悬的机芯反拨。只照亮本轮尚未出手的对方。'],
    'm047-s1':['brush','藤尖','柔须荡成下垂的弧，末梢轻扫，花瓣迟一步散开。'],
    'm047-s2':['cradle','目标两侧','托叶从左右合拢，垂铃的余摆越发轻微。入睡后留下花灯。'],
    'm049-s1':['snap','上下颚','肩缩入壳，颈部弹出。咬实的一刻两面玉齿闭合。'],
    'm049-s2':['turn','目标甲面','一青一白两块甲片绕轴翻换，侧面露金边，合位后反光交接。'],
    'm051-s1':['caustic','额珠','银珠聚光，折射线穿过棱镜才落在敌身。'],
    'm051-s2':['radiograph','目标内部','冷光从上向下扫过。仅有骨相的目标才透出一排银肋。'],
    'm058-s1':['leaf','嘴角','咬住的柳叶骤然脱口，先走侧弧再翻刃，落点留下短切线。'],
    'm058-s2':['letters','目标两侧','两封叶帖沿交叉的红线换位，反转生效时绳结收紧。']
  };
  root.FrostMonsterNight=Object.freeze({preset,forms,labels,designs});
})(typeof window==='undefined'?globalThis:window);
;
// fx/monster-night-paint.js
(function(root){
  'use strict';
  // The first pass sets the depth behind the creatures. The second crosses their silhouettes.
  const outlets={
    m006:[.34,.44],m012:[.39,.58],m022:[.38,.46],m031:[.27,.41],m033:[.3,.43],m035:[.34,.4],
    m041:[.12,.66],m045:[.19,.54],m047:[.23,.52],m049:[.35,.34],m051:[.33,.55],m058:[.31,.55]
  };
  const PI=Math.PI;
  function cast({front,c,a,t,kind,rising,records,points,victims,struck,dir,color,p,r,dt,charge,flash,local,end,
    put,light,burst,grad,has,missed,phase,pulse,clamp,mix,lerp,angle,distance,noise,reduced,out}){
    const id=a.u.id,[ox,oy]=outlets[id],cos=Math.cos(a.rot),sin=Math.sin(a.rot);
    const src={x:a.bx+a.height*(dir*ox*cos+oy*sin),y:a.by+a.height*(dir*ox*sin-oy*cos)};
    const evade=missed(t),x=t.x,y=t.cy-(evade?89:0),dest={x,y};
    const release=phase(p,.52,1),show=phase(p,.07,.54)*end,land=phase(p,.66,1)*end;
    const impact=dt>=0,fade=1-phase(r,.15,.85),after=phase(r,0,.71),hit=struck.includes(t);
    const flight=phase(p,.41,1),swing=reduced?0:Math.sin(local*.009),spin=reduced?0:1;
    const sprite=(part,...args)=>put(id+part,...args);
    const spray=(part,b,n,w,size,g,bias=0)=>burst(id+part,b.x,b.y,n,w,size,dt/530,g,bias);
    const result=records.filter(e=>e.src===a.u.uid&&e.target&&['status','damage','heal','shield'].includes(e.kind));
    const targetPoints=[...new Set(result.map(e=>points.get(e.target)).filter(Boolean))];
    // Open, tapered filaments and pressure cuts. No closed ground contours.
    function thread(b,d,bend,width,tint,alpha){
      if(alpha<=.005||distance(b,d)<1)return;
      const m=lerp(b,d,.5);
      c.save();c.globalCompositeOperation='screen';c.globalAlpha=clamp(alpha);
      c.strokeStyle=grad(b.x,b.y,d.x,d.y,[tint+'30',tint,'#fff9dc',tint+'80']);
      c.lineCap='round';c.beginPath();c.moveTo(b.x,b.y);c.quadraticCurveTo(m.x,m.y+bend,d.x,d.y);
      c.lineWidth=width;c.stroke();c.lineWidth=width*3.4;c.globalAlpha*=.16;c.stroke();c.restore();
    }
    function line(b,d,width,alpha,tint=color){thread(b,d,0,width,tint,alpha);}
    function arc(b,d,q,h){const v=lerp(b,d,q);v.y-=4*q*(1-q)*h;return v;}
    function glint(v,amount,w=93,tint=color){
      light(v.x,v.y,w,w*.57,tint,amount*.8);
      light(v.x,v.y,w*1.45,5,'#fff9d9',amount*.95);
      light(v.x,v.y,9,w*.71,'#fffede',amount*.85);
    }
    function fan(v,span=114,count=11,tint=color){
      if(!impact||reduced||dt>405)return;
      const f=dt/405;
      for(let j=0;j<count;j++){
        const th=noise(4+j)*PI*2,rad=span*(.44+.76*noise(31+j));
        const edge=q=>({x:v.x+Math.cos(th)*rad*q,y:v.y+Math.sin(th)*rad*q+q*q*63});
        line(edge(Math.max(0,f-.19)),edge(f+.09),1+noise(j)*2,1-f,tint);
      }
    }
    // The trigger is allowed to glow before contact. Result-specific light is tied to the trace.
    if(!front){
      light(src.x,src.y,93,75,color,.62*charge);
      if(impact)for(const v of struck)glint({x:v.x,y:v.cy},flash,136);
    }
    switch(kind){
      case 'rakeRoot':{
        if(!front){
          sprite(0,a.x,a.y-11,45,35,.33,show);
          if(hit&&impact)sprite(2,x,t.y-20,203,106,-dir*.14,fade,dir);
          break;
        }
        sprite(1,x-dir*(99*(1-release)-53*after),y-43+59*release,194,135,dir*(.8-.87*release),land*fade,dir);
        if(hit){spray(2,{x,y:t.y},9,131,52,246,dir*53);fan(dest);}
        break;
      }
      case 'kernel':{
        if(!front)break;
        const stone=arc(src,dest,flight,99);
        sprite(0,stone.x,stone.y,55,42,flight*dir*5,show*(1-after));
        if(impact&&has('taunt')){
          for(const side of [-1,1])sprite(3,x+side*(23+after*67),y+after*22,59,71,side*after*2,fade,side);
          for(let j=0;j<3;j++){
            const w=28+j*17+after*92;
            thread({x:x-w,y:y-22},{x:x+w,y:y-22},-w*.8,3,'#ffce79',fade*.81);
          }
        }
        break;
      }
      case 'peck':case 'mortise':case 'owl':{
        const pry=kind==='mortise',owl=kind==='owl',tip=lerp(src,dest,release);
        if(!front){
          if(pry)sprite(2,x,y,146,159,-dir*.24,show*.83,dir);
          for(let j=0;j<(owl?5:2);j++){
            const v=arc({x:a.x,y:a.cy},src,.16+j*.15,48);
            sprite(owl?3:0,v.x-dir*j*18,v.y-21+j*12,88,32,dir*(.6-j*.32),show*.81,dir);
          }
          break;
        }
        if(pry)sprite(1,tip.x-dir*24,tip.y,142,42,dir*(.16-.81*after),land*fade,dir,.77);
        else line({x:tip.x-119*dir,y:tip.y-(owl?92:31)},tip,6,land*fade);
        if(hit&&impact){
          fan(dest,owl?154:114);
          spray(pry?3:owl?3:0,dest,pry?10:5,129,pry?61:42,193,dir*41);
          if(pry&&records.some(e=>e.kind==='remove'&&e.status==='shield'))glint(dest,fade,158,'#9ddfff');
        }
        break;
      }
      case 'breach':{
        out.stage=rising?'surface':'dive';
        if(!rising){
          const depth=phase(p,.38,1);
          if(!front)sprite(0,a.x-dir*36,a.y-22,312,152,0,show*.74,-dir);
          else{
            sprite(3,a.x+dir*63,a.y,229,75+65*depth,0,show,dir,.5,.89);
            put('wash',a.x,a.y,214+134*depth,44,0,show*.8);
            if(impact)spray(3,{x:a.x,y:a.y},7,166,32,226);
          }
          break;
        }
        if(!front){
          const edge=mix(a.x,640+dir*99,phase(p,.16,1));
          light(edge,346,280,463,'#54fff4',show*.55);
          for(let i=0;i<3;i++){
            const q=phase(p,.17+i*.084,1);
            sprite(0,edge+dir*(i-1)*47,227+i*206+103*(1-q),342+115*q,112+276*q,
              dir*(.24-q*.33),show*(.8-.17*i),dir,.58,.82);
          }
        }else{
          sprite(3,a.bx,a.by+16,337,137,0,show,dir,.5,.86);
          for(const v of victims){
            sprite(0,v.x-dir*87*(1-release),v.y+9,260,103+117*release,0,land*.47,dir,.5,1);
            if(impact&&struck.includes(v)){
              spray(3,{x:v.x,y:v.y},8,148,66,311,dir*82);
              put('crest',v.x+dir*after*89,v.y-26,225,103,0,fade,dir);
            }
          }
        }
        break;
      }
      case 'valley':{
        if(!front){
          sprite(1,a.bx-dir*125*release,a.by-96-108*charge+48*after,214+112*release,131,
            -dir*(.32+.87*release),show*fade,dir);
          light(a.x-dir*123,a.cy,291,227,'#77fdbb',show*.48);
        }else for(let j=0;j<5;j++){
          const q=phase(p,.23+j*.07,1),v=arc(src,{x:a.x-dir*(j*54+25),y:a.y},q,131-j*17);
          sprite(2,v.x,v.y,61,92,.7*Math.sin(q*5+j),show*fade,dir);
        }
        break;
      }
      case 'kelp':{
        if(!front)sprite(2,src.x,src.y,97,92,-.34*dir,show,dir);
        for(const v of victims){
          const good=records.some(e=>e.kind==='heal'&&e.target===v.u.uid&&e.amount>0);
          if(!front)put('wash',v.x,v.y,183,32,0,.71*show);
          else if(impact&&good){
            for(const side of [-1,1])sprite(2,v.x+side*47,v.y-14,85,93+48*after,side*.21,fade,side,.5,1);
            glint({x:v.x,y:v.cy},fade,116,'#a4ffb0');
          }
        }
        break;
      }
      case 'soundings':{
        if(!front){
          for(let j=0;j<4;j++){
            const q=phase(p,.06+j*.13,1),edge=mix(a.x,640+dir*(425-j*83),q);
            const b={x:edge-dir*115,y:35},d={x:edge-dir*95,y:682};
            c.save();c.globalAlpha=show*.57;c.globalCompositeOperation='screen';
            c.strokeStyle=grad(0,35,0,682,['#59aaff00','#c1fff1','#56d7ff00']);c.lineWidth=3+j*3;
            c.beginPath();c.moveTo(b.x,b.y);c.quadraticCurveTo(edge+dir*(188+j*46),340,d.x,d.y);c.stroke();c.restore();
            sprite(3,edge,155+j*151,276,94,.37*dir,show*.57,dir);
          }
        }else for(const v of victims){
          if(impact&&has('mute',v))sprite(0,v.x,v.y,133,170,0,.65*fade,-dir,.5,.95);
          if(impact&&has('slow',v))put('wash',v.x,v.y,166,36,0,fade*.91);
        }
        break;
      }
      case 'tongue':{
        if(!front)break;
        const q=phase(p,.53,1)*(1-phase(r,.08,.46)),v=lerp(src,dest,q);
        sprite(1,src.x,src.y,Math.max(24,distance(src,v)+15),36,angle(src,dest),show,1,0,.5);
        if(hit&&impact){
          fan(dest,65,6);
          if(records.some(e=>e.kind==='remove'&&e.reason==='dispel'))sprite(0,v.x,v.y,32,48,-r*4,fade);
        }
        break;
      }
      case 'swallow':{
        if(!front)sprite(2,src.x,src.y,159,143,spin*local*.005,show);
        else{
          const q=phase(r,0,.54),v=arc(dest,src,q,63);
          if(has('seal')&&impact){
            sprite(0,v.x,v.y,74-58*q,103-81*q,dir*(q*4-.34),fade);
            thread(src,v,62,5,'#ff8265',fade);
          }
          if(impact&&hit)spray(2,dest,8,102,47,197);
        }
        break;
      }
      case 'recast':{
        if(!front)sprite(2,src.x,src.y,179,158,1.3*flight,show);
        else{
          const marks=targetPoints.length?targetPoints:[a];
          for(const v of marks){
            const mark={x:v.x,y:v.cy},pos=arc(src,mark,flight,71);
            sprite(0,pos.x,pos.y,48,89,-.38+dir*flight*2.2,show*fade);
            if(impact&&targetPoints.includes(v)){
              sprite(2,v.x,v.cy,174,130,-dir*after*3,.52*fade);
              spray(3,mark,5,107,42,153);
            }
          }
        }
        break;
      }
      case 'scrape':case 'filch':{
        if(!front){
          sprite(2,a.bx,a.ground??a.y,226,82,0,show,-dir,.5,.94);
          if(kind==='filch')sprite(3,x,y,172,93,.61*dir,land,dir);
          break;
        }
        if(kind==='scrape'){
          const blade=a.u.status.borrowed;
          for(let i=0;i<3;i++)thread({x:x-dir*86,y:y-87+i*16},{x:x+dir*76,y:y+44+i*14},54,4,'#c4f7ff',land*fade);
          if(blade)sprite(0,x,y,157,49,dir*(release-.6+after),land*fade,dir);
          if(hit)fan(dest);
        }else if(impact&&has('disarm')){
          const q=phase(r,0,.68),v=arc(dest,src,q,108);
          sprite(0,v.x,v.y,128-58*q,47,dir*(q*6.28-.46),fade,dir);
          spray(1,dest,4,131,29,279);
        }
        break;
      }
      case 'grain':{
        if(!front)sprite(3,src.x-dir*42,src.y-24,137,79,-dir*.46,show*.8,dir);
        else{
          const v=lerp(src,dest,release),th=angle(src,dest);
          line(lerp(src,dest,clamp(release-.43)),v,4,land*fade);
          sprite(0,v.x,v.y,113,29,th,show*fade,1,.91);
          if(hit)spray(2,dest,8,111,39,183);
        }
        break;
      }
      case 'siphon':case 'hourglass':{
        const reverse=kind==='hourglass',top={x,y:Math.max(102,y-84)};
        if(!front){
          const th=reverse?PI*phase(p,.19,.96):-.12*dir;
          sprite(1,top.x,top.y,reverse?157:118,reverse?213:148,th,show*.88);
          light(x,top.y,132,159,'#ffc859',land*.4);
        }else{
          if(reverse)sprite(2,x,top.y+53,93,155,PI*release,land*.89);
          else for(let j=0;j<9;j++){
            const q=(local/710+j/9)%1,v=arc(dest,src,q,131);
            sprite(2,v.x,v.y,17+22*noise(j),34,angle(dest,src)+PI*.5,show*Math.sin(PI*q),dir);
          }
          if(impact)glint(top,flash,81);
        }
        break;
      }
      case 'snare':{
        const q=phase(p,.33,1),w=159-49*after;
        sprite(0,x+(front?1:-1)*(61-q*52),t.y+10,w,(front?95:174)*q,
          (front?1:-1)*(.58-.51*q),show*(evade?1-release:1),front?1:-1,.5,.96);
        if(front&&impact&&has('entangle'))spray(3,dest,5,92,39,188);
        break;
      }
      case 'equalize':{
        const pair=(records.find(e=>e.kind==='health-set')?.targets||[]).map(k=>points.get(k)).filter(Boolean);
        if(!front)sprite(1,src.x,src.y,84,83,.41*dir,show*.9);
        if(pair.length<2)break;
        const [b,d]=pair.map(v=>({x:v.x,y:v.cy}));
        if(!front){
          for(const side of [-1,1])thread(b,d,side*(91-60*release),6,'#ff5c75',show);
          break;
        }
        for(const [i,v] of [b,d].entries()){
          const q=lerp(v,i?b:d,release*.5);
          sprite(1,v.x+(i?1:-1)*49,v.y+9,92,127,(i?1:-1)*.4,show*.8,i?1:-1);
          sprite(2,q.x,q.y,56,72,i?PI:0,show*fade);
          if(impact)glint(v,flash,107,'#91f59e');
        }
        break;
      }
      case 'late':case 'rewind':{
        const full=kind==='rewind',center=full?{x:640,y:307}:{x,y:Math.max(95,y-87)};
        if(!front){
          if(full){
            const turn=spin*(charge*.23-release*2.3-after*.29);
            for(let j=0;j<6;j++){
              const th=turn+j*PI/3;
              sprite(2,640+Math.cos(th)*218,326+Math.sin(th)*177,225,124,th+PI*.5,show*.77);
            }
            for(let j=0;j<3;j++){
              const q=clamp(p*3-j);
              light(center.x,center.y,311,209,'#ffe2a0',Math.sin(q*PI)*.49);
            }
          }
          sprite(0,center.x,center.y-(full?57:0),full?293:148,full?297:168,spin*.24*swing,show*.92);
        }else{
          const L=full?236:99,th=full?-.71-4.37*release:.59*phase(p,.34,.94)-.86;
          sprite(1,center.x,center.y,L,full?46:27,th,show,1,.12);
          if(full&&impact){
            const order=records.find(e=>e.kind==='order')?.order||[];
            const pending=order.map(k=>points.get(k)).filter(v=>v&&v.side!==a.side);
            pending.forEach((v,j)=>{
              const q=phase(dt,j*38,180+j*38);
              sprite(3,v.x,v.cy-43*q,89,45,-dir*(.26+q),q*end);
              light(v.x,v.cy,92,67,color,.51*q*end);
            });
          }else if(!full&&impact&&has('delay'))spray(2,dest,6,121,58,209);
        }
        break;
      }
      case 'brush':{
        if(!front)break;
        const q=release*(1-phase(r,.1,.73)),tip=arc(src,dest,q,-63*(1-q));
        thread(src,tip,97*(1-q),5,'#b896ff',show);
        sprite(2,tip.x,tip.y,107,66,angle(src,dest)+1-q,show,dir);
        if(hit)spray(3,dest,7,143,61,84);
        break;
      }
      case 'cradle':{
        const sleep=has('sleep'),shut=release*(sleep?1:1-after);
        if(!front){
          for(const side of [-1,1])sprite(2,x+side*(83-shut*36),y+18,114,213,side*(.74-.51*shut),show,side);
          sprite(1,x,t.y-14,220,116,.1*swing,show);
        }else if(!impact||sleep){
          for(const side of [-1,1])sprite(0,x+side*(94-shut*48),y-52+14*swing,74,97,side*.24+.21*swing,show,side);
          if(impact)spray(3,dest,7,116,51,86);
        }
        break;
      }
      case 'snap':{
        const gap=15+66*(1-release)+45*after;
        sprite(2,x,y+(front?gap:-gap),174,85,front?PI:0,land*fade,front?-dir:dir);
        if(front&&hit){spray(3,dest,7,101,45,223);fan(dest,93);}
        break;
      }
      case 'turn':{
        const th=PI*phase(p,.17,1),s=Math.sin(th);
        for(const i of [0,1]){
          const side=i?1:-1;
          if(front!==(side>0))continue;
          const pos=x+side*Math.cos(th)*79;
          sprite(i,pos,y+side*s*16,143*(1-.69*s),154,side*.28,show*.9);
          light(pos,y,41,156,'#ffe07d',s*.63*show);
        }
        if(front&&impact&&has('swapDefense'))glint(dest,flash,96);
        break;
      }
      case 'caustic':case 'radiograph':{
        const scan=kind==='radiograph',prism=lerp(src,dest,.32);
        prism.y-=54;
        if(!front){
          line(src,prism,4,show);
          sprite(2,prism.x,prism.y,94,86,release*1.1,show);
          const v=lerp(prism,dest,release);
          for(let i=-1;i<=1;i++)line(prism,{x:v.x,y:v.y+9*i*(1-release)},i?2:5,land,
            ['#9d76ff','#efffff','#65ecff'][i+1]);
          sprite(0,src.x,src.y,54,57,charge,show);
        }else if(scan){
          const scanY=y-104+phase(p,.32,1)*85+after*139;
          light(x,scanY,151,14,'#adffff',show);
          if(impact&&has('boneLight')){
            c.save();c.beginPath();c.rect(x-122,y-136,244,scanY-y+174);c.clip();
            sprite(1,x,y,124,143,.12*dir,fade*.94,dir,.5,.5,'screen');c.restore();
            spray(3,dest,6,93,32,147);
          }
        }else if(hit&&impact){glint(dest,flash,126);fan(dest,132);spray(3,dest,6,119,28,208);}
        break;
      }
      case 'leaf':{
        if(!front)break;
        const q=flight,v=arc(src,dest,q,103),prev=arc(src,dest,clamp(q-.2),103);
        const th=angle(prev,v);
        thread(prev,v,-7,4,'#b7ff9f',show*fade);
        sprite(0,v.x,v.y,102,32,th,show*fade,1,.86);
        if(hit&&impact){
          line({x:x-dir*101,y:y-87},{x:x+dir*112,y:y+84},5,fade,'#e4ff94');
          spray(0,dest,6,124,49,187,dir*61);
        }
        break;
      }
      case 'letters':{
        const q=phase(p,.22,1);
        for(const i of [-1,1]){
          if(front!==(i===1))continue;
          const b={x:x-i*112,y:y-69},d={x:x+i*95,y:y+29};
          thread(b,d,i*81*(1-q),4,'#ff524a',show);
          const v=arc(b,d,q,i*49);
          sprite(i===1?2:3,v.x,v.y,91,73,i*(q*2-.59),show);
        }
        if(front&&impact&&has('invert'))sprite(1,x,y,115,119,.23*swing,fade);
        break;
      }
    }
  }
  root.FrostNightPaint=Object.freeze({cast});
})(window);
;
// fx/monster-estuary.js
(function(root){
  'use strict';
  // A jammed harness is an encounter flag. The existing rule still requires HP < 50%.
  const preset={
    title:'怪物第三批 · 倒悬晴川', environment:'daylight', seed:2,
    team:['m008',{id:'m010',traits:{collar:true}},'m002','m014','m039','m055'],
    enemyTeam:['m007','m027','m040','m052','m003','m050']
  };
  const forms={
    m002:[156,10,'paper','#ff9254'],m003:[173,0,'mirror','#ff96ca'],
    m007:[169,0,'lantern','#ffca59'],m008:[156,5,'rime','#67ecff'],
    m010:[173,0,'peak','#70dcff'],m014:[182,0,'rock','#efac6a'],
    m027:[139,25,'lantern','#ff9935'],m039:[162,0,'mist','#b8ff71'],
    m040:[151,0,'thorn','#65ffc0'],m050:[178,0,'steel','#77ffdf'],
    m052:[142,29,'silk','#fff19b'],m055:[162,0,'rook','#ff6355']
  };
  const labels={waterway:'倒坡',calm:'禁浪',warmLight:'聚光',echo:'后响',carried:'驮行',
    regeneration:'缓回',promise:'许诺',flammable:'易燃',tail:'断尾',cannotDie:'不倒'};
  const designs={
    'm002-s1':['barge','筐沿','肩缝扯紧，筐口抢先顶住阻挡者，篾片沿旧路飞出。'],
    'm002-s2':['repeatOrder','目标旧位置','两块错开的工牌在对方肩头重合，红带倒卷，钉住刚才那一步。'],
    'm002-s3':['unload','腰下承托','筐把从低处托起，腾出一格才卸货，路被占时扁担原地回弹。'],
    'm003-s1':['spit','蚌唇','珠子先在唇边变圆，脱口拖出细尾，落点溅起一小捧碎光。'],
    'm003-s2':['antiphon','两片贝壳之间','第一次震颤在壳腔，第二次在对方身后，两道褶纹迎面压合。'],
    'm003-s3':['splice','目标耳侧','两股错拍的紫声缠到一起，在耳侧猝然勒紧，余音散成珠屑。'],
    'm007-s2':['daybreak','背甲与天空','三列蜜甲次第翻开，天光越过头顶，从每个被晃到的敌人背后倾下。'],
    'm007-s3':['rootCare','伤者脚边','根须探出地缝，嫩叶披着昼光举起最后一点露。'],
    'm008-s1':['upstream','浅滩底面','银鳍咬住前鱼的尾流，贴底的水带一段段向高处铺开。'],
    'm008-s2':['undertow','目标下游','水皮先往回抽，立浪从背后卷起，只有位置改变才拖出第二股白线。'],
    'm010-s1':['saltStomp','前蹄','双峰里的水仍向前涌，前蹄已砸开盐壳，碎晶越过肩线再落下。'],
    'm010-s4':['packLamp','两峰之间','背灯亮起，鞍毯在同伴身下兜住重量，流苏摆过最低点。'],
    'm014-s1':['sting','尾根与尾针','尾根慢转，尖端忽然追上，切开一条逆着水走的铜砂。'],
    'm014-s3':['stillwater','魟腹下方','翼缘同时压下，细砂先被挤走，远处的碎浪跟着伏成一面水镜。'],
    'm027-s1':['hearth','己方暖源','几片烬翅趁热升起，折回时各带一簇小火，在同伴身后聚亮。'],
    'm027-s2':['soot','目标上风口','蝶群逆风翻面，重的翅粉先沉，轻灰绕过肩头才落。'],
    'm039-s1':['tongue','口角','舌根骤然展开，舌端先触身，绷紧的湿线比头部更早弹回。'],
    'm039-s2':['resonate','目标胸前','喉囊鼓足才震动，对面只留一层薄膜。等战报出现后响伤害才破开。'],
    'm040-s1':['leafPrint','叶脉受压处','叶脉如折扇逐节拍下，叶子掀起，金色脉络还留在对方身上。'],
    'm040-s2':['rubbing','增益所在处','叶背贴上原纹，揭起一层反色薄印。原纹留在原处，成功才有拓本归身。'],
    'm040-s3':['spores','蕨背孢囊','孢囊从梢头排开，细金点在真正得到增益的同伴身后复成一叶。'],
    'm050-s1':['snapJaw','上下颚','后足发力，颌尖上下错开，咬合后鳞光由前向后抖过。'],
    'm050-s3':['regrow','尾椎','尾根透出青光，新鳞像开锁一样逐片扣上，白尾最后舒开。'],
    'm052-s1':['lancet','腹针','薄翼突然收拢，腹针借俯冲的速度刺下，金屑落在针尖之后。'],
    'm052-s2':['lifespan','腹节与受赠者','金线从腹部解开，越过两者之间的低处，受赠者背后合拢一对透明翅。'],
    'm055-s1':['bill','喙尖','单足锁住重心，颈弯蓄足再伸直，朱喙只留一道短而硬的红光。'],
    'm055-s2':['vow','目标头顶','一黑一白两枚羽毛落下交叠，赤结扣住约定，流苏迟一步垂直。']
  };
  root.FrostMonsterEstuary=Object.freeze({preset,forms,labels,designs});
})(typeof window==='undefined'?globalThis:window);
;
// fx/monster-estuary-paint.js
(function(root){
  'use strict';
  const PI=Math.PI;
  // Tail objects do not have roster slots. Reconstruct their lifetimes when seeking backwards.
  function tails(timeline,time,points,gridX,gridY,done,action){
    const list=new Map();
    if(done)return [];
    for(const {event:e,time:at} of timeline.events){
      if(at>time)break;
      if(e.kind==='tail')list.set(e.uid,{...e,born:at});
      const hit=list.get(e.target);
      if(e.kind==='object-damage'&&hit){
        hit.hp-=e.damage;hit.struck=at;hit.damage=e.damage;
        if(hit.hp<=0)hit.broken=at;
      }
      for(const [id,item] of list){
        if(item.broken!=null){
          if(time-item.broken>=490&&!action?.targets.includes(id))list.delete(id);
        }else if(at>item.born&&e.kind==='state'&&item.owner===e.src&&!--item.turns)list.delete(id);
      }
    }
    const result=[];
    for(const u of list.values()){
      const owner=points.get(u.owner);
      if(!owner)continue;
      const side=owner.side,x=gridX(u.x,u.y)+53*side,y=gridY(u.y)-3;
      const spot={u,x,y,bx:x,by:y,cy:y-20,side,height:52,object:true};
      // Finish the swing at the last known position even once the pieces are gone.
      points.set(u.uid,spot);
      if(u.broken==null||time-u.broken<490)result.push(spot);
    }
    return result;
  }
  function motion({a,t,kind,close,dir,charge,flash,phase,pulse,p,r,rush,records}){
    const heave=pulse(r,0,.22,.86);
    switch(kind){
      case 'barge':close(86,9,.15);a.bx-=22*dir*charge;break;
      case 'unload':close(102,11,-.13);a.by+=17*charge-18*flash;break;
      case 'saltStomp':close(89,58,.13);a.rot-=.25*dir*charge;a.by+=8*flash;break;
      case 'snapJaw':close(81,24,.06,phase(p,.46,1)*(1-phase(r,.14,.87)));break;
      case 'bill':close(119,33,.23);a.rot-=dir*.19*charge;break;
      case 'sting':close(161,6,-.11);a.rot+=dir*.26*charge;break;
      case 'lancet':close(104,Math.min(70,a.cy*.38),.31);break;
      case 'tongue':a.by+=13*charge;a.bx+=dir*(44*rush-15*charge);a.rot-=dir*.09*heave;break;
      case 'upstream':a.bx+=dir*54*rush;a.rot-=dir*.19*charge;break;
      case 'undertow':a.bx+=dir*(58*charge-35*flash);a.rot-=dir*.22*rush;break;
      case 'stillwater':a.by-=29*charge-6*flash;a.rot+=dir*.10*charge;break;
      case 'packLamp':a.by+=15*charge-7*flash;a.rot+=dir*(.13*charge-.06*heave);break;
      case 'daybreak':a.by+=8*charge-16*flash;a.rot-=dir*.13*rush;break;
      case 'hearth':case 'soot':case 'lifespan':a.by-=Math.min(35,a.cy*.28)*rush;a.bx+=dir*(24*charge-14*heave);break;
      case 'rubbing':case 'leafPrint':case 'spores':a.rot+=dir*(.26*rush-.17*charge-.12*heave);break;
      case 'spit':case 'antiphon':case 'resonate':a.bx-=dir*19*flash;a.rot-=dir*(.1*charge+.09*flash);break;
      default:a.rot+=dir*(.16*charge-.10*rush);a.by-=9*rush;
    }
  }
  function sun({c,grad,light,noise,clock}){
    c.fillStyle=grad(0,0,1000,720,['#f9c0774c','#3dadbb22','#0633406b']);c.fillRect(0,0,1280,720);
    light(440,0,600,345,'#ffe1a6',.21);
    for(let i=0;i<12;i++){
      const x=130+noise(i+7)*1040+Math.sin(clock*.00036+i)*18;
      c.fillStyle=grad(x,0,x-270,530,['#ffeebe14','#c6ebf500']);
      c.beginPath();c.moveTo(x,0);c.lineTo(x+11+noise(i)*76,0);
      c.lineTo(x-210,550);c.lineTo(x-350,550);c.fill();
    }
  }
  // A shallow fractured ledge with bevels on the lit side. Keep the footprint asymmetric.
  function bank({c,o,light,grad,u,accent,clock}){
    const edge=[[-78,-3],[-46,-14],[11,-12],[54,-16],[76,-5],[62,4],[26,9],[-14,8],[-59,5]];
    const face=(verts,fill)=>{
      c.beginPath();for(const [x,y] of verts)c.lineTo(x,y);c.closePath();c.fillStyle=fill;c.fill();
    };
    const h=5+o.rank*2;
    light(0,h+3,107,18,'#00101b',.74,'source-over');
    if(!['m008','m014','m027','m052'].includes(o.u.id)){
      face(edge.map(([x,y])=>[x,y+h]),'#0b1e2b');
      for(let i=4;i<edge.length;i++){
        const [x,y]=edge[i],[X,Y]=edge[(i+1)%edge.length];
        face([[x,y],[X,Y],[X,Y+h],[x,y+h]],grad(x,y,x,y+h,['#6b897e',i%2?'#1d3843':'#142932','#081e2c']));
      }
      face(edge,grad(-66,-13,54,18,['#8aa99b','#395c62','#233c42','#619082']));
      face([[-77,-3],[-46,-14],[11,-12],[-41,-11]],'#fff0c7a8');
      face([[26,9],[62,4],[43,8],[31,11]],accent);
    }
    for(let i=0;i<3;i++){
      const x=Math.sin(clock*.0012+o.i+i*4.2)*52,y=6+i*3.6;
      c.fillStyle=grad(x-24,y,x+24,y,['#ffffff00',i===1?accent+'aa':'#fff6d685','#ffffff00']);
      c.fillRect(x-24,y,48,1.4);
    }
    light(-24,1,66,9,u?o.color:accent,.18+u*.32);
  }
  function field({fields,points,bench,put,light,time,phase,clock,gridX,gridY}){
    for(const {event:e,time:start} of fields.values()){
      const owner=points.get(e.owner),f=phase(time-start,130,510);
      if(!owner||!f)continue;
      if(e.kind==='warmLight'){
        for(const o of bench)if(o.u.alive&&o.side===owner.side){
          const q=Math.sin(clock*.005+o.i);
          light(o.x-31,o.y-32,59,60,'#ffa440',f*(.24+q*.07));
          put('m0270',o.x-39,o.y-46+q*5,23,21,.2*q,.76*f);
        }
      }
      if(e.kind==='waterway'||e.kind==='calm')for(const cell of e.cells){
        const x=gridX(cell.x,cell.y),y=gridY(cell.y);
        if(e.kind==='waterway')put('m0080',x+13*Math.sin(clock*.002+cell.x),y-3,206,32,0,.42*f,owner.side,.5,.5,'screen');
        else put('m0141',x,y-1,179,17,0,.35*f,1,.5,.5,'screen');
      }
    }
  }
  function aftermath({bench,tails,points,recent,impact,clock,time,put,light,burst,phase,pulse,reduced,word,out}){
    out.objects=[];
    for(const {u,x,y,cy,side} of tails){
      const life=time-u.born,age=time-u.struck,fade=u.broken==null?1:1-phase(time-u.broken,0,170);
      out.objects.push({id:u.uid,hp:u.hp,x,y});
      put('m0502',x,cy-(reduced?0:22*pulse(life,0,108,301)),79,49,.29*Math.sin(clock*.022),fade,side);
      if(u.broken!=null)burst('m0503',x,cy,15,118,24,(time-u.broken)/490,189);
      if(age<470)word('断尾 −'+u.damage,x,cy-30-(reduced?0:age*.09),19,'#ffe2ac');
    }
    for(const o of bench){
      const {u,x,y,bx,by,side,height}=o;
      if(!u.alive)continue;
      if(u.status.echo)put('m0391',bx+side*height*.22,by-height*.4,33+5*o.wave,32,.14,.72);
      if(u.status.promise)put('m0552',bx-side*height*.29,by-height*.61,27,50,.15*o.wave,.91);
      if(u.status.carried)put('m0101',x+side*56,y-19,24,35,.13*o.wave,.95);
      if(u.status.cannotDie)put('m0522',bx,by-height*.45,98,46,.16,.72,side,.5,.5,'screen');
    }
    for(const {event:e,age,target:v,source:b} of impact){
      if(!e.indirect||!b)continue;
      const f=phase(age,0,386),op=1-phase(age,76,475);
      if(e.reason==='echo'){
        light(v.x,v.cy,180,175,'#caff67',.86*op);
        for(const d of [-1,1])put('m0392',v.x+d*(13+f*112),v.cy,91+f*46,146+f*122,.22*d,op,d);
        burst('m0393',v.x,v.cy,16,158,30,age/530,189);
      }else if(b.u.id==='m008')put('m0082',v.x,v.y,220,151+75*f,0,op,b.side,.5,1);
      else if(b.u.id==='m050')burst('m0503',v.x,v.cy,8,85,27,age/439,160);
    }
    for(const {event:e,time:start} of recent){
      const src=points.get(e.src),v=points.get(e.target),age=time-start;
      const f=phase(age,0,550),op=1-phase(age,174,530);
      if(e.kind==='leave'&&src?.u.id==='m052'){
        for(const d of [-1,1])put('m0521',src.x+d*f*78,src.cy-88*f,84,114,d*(.3+.54*f),op,d);
        burst('m0523',src.x,src.cy,21,126,19,age/540,-22);
      }
      if(e.kind==='heal'&&e.amount>0&&v&&src){
        light(v.x,v.cy,100,115,'#91ffbe',.41*op);
        if(src.u.id==='m052')put('m0523',v.x,v.cy-63*f,19,39,.4,op);
      }
    }
  }
  function cast({front,c,a,t,kind,records,points,dir:d,color,p,r,dt,charge,flash,local,end,
    put,light,burst,grad,has,missed,phase,pulse,clamp,mix,lerp,angle,distance,noise,reduced,out,bench}){
    const go=phase(p,.35,1),show=phase(p,.08,.53)*end,hold=go*end;
    const short=1-phase(r,.11,.59),snap=phase(p,.77,1)*short,fall=phase(r,.02,.72);
    const hit=records.some(e=>e.src===a.u.uid&&e.target===t.u.uid&&
      ((e.kind==='damage'&&!e.indirect&&(e.damage||e.absorbed))||e.kind==='object-damage'));
    const dodged=records.some(e=>e.kind==='tail'&&e.owner===t.u.uid);
    const X=a.bx,Y=a.by,x=t.x,y=dodged?t.y-23:missed(t)?Math.max(34,t.cy-89):t.cy;
    const dest={x:x+(dodged?53*t.side:0),y};
    const origin=(dx,dy)=>({x:X+a.height*(d*dx*Math.cos(a.rot)+dy*Math.sin(a.rot)),
      y:Y+a.height*(d*dx*Math.sin(a.rot)-dy*Math.cos(a.rot))});
    const img=(i,...args)=>put(a.u.id+i,...args);
    const lit=(i,x,y,w,h,rot,op,flip=d,ax=.5,ay=.5)=>img(i,x,y,w,h,rot,op,flip,ax,ay,'screen');
    const pieces=(i,cx,cy,n,span,size,g=192,bias=0)=>burst(a.u.id+i,cx,cy,n,span,size,dt/525,g,bias);
    const contact=(i,n=10,size=23)=>{
      if(!front||!hit)return;
      light(dest.x,y,125,106,color,flash*.85);
      pieces(i,dest.x,y,n,115,size,161,38*d);
    };
    const glide=(from,to,q,arc)=>({x:mix(from.x,to.x,q),y:mix(from.y,to.y,q)-4*q*(1-q)*arc});
    const outcome=(filter)=>[...new Set(records.filter(filter).map(e=>points.get(e.target)).filter(Boolean))];
    const states=outcome(e=>e.kind==='status'&&e.src===a.u.uid);
    const moved=records.some(e=>e.kind==='move'&&e.target===t.u.uid);
    // Each strip follows the tangent of a quadratic arc with its own head and taper.
    function stream(i,from,to,q,arc,w,op,tail=.38){
      for(let j=0;j<6;j++){
        const b=clamp(q-tail*(6-j)/6),f=clamp(q-tail*(5-j)/6);
        if(f<=b)continue;
        const l=glide(from,to,b,arc),h=glide(from,to,f,arc);
        lit(i,l.x,l.y,distance(l,h)+12,w*(j+1)/6,angle(l,h),op*(.26+.11*j),1,.08);
      }
    }
    out.destination=dest;
    out.origin=origin(.24,.43);
    out.result=missed(t)?'miss':dodged?'tail':t.object?'object':hit?'hit':'cast';
    out.moved=moved;
    switch(kind){
      case 'barge':{
        if(!front)img(1,X-d*72,Y-71,174,79,.26*d,show,d);
        else img(0,X+d*61,Y-51,110+27*go,99,-d*(.21+.25*charge),show*short,d);
        contact(3,13,33);break;
      }
      case 'repeatOrder':{
        out.origin={x,y};
        const q=phase(p,.23,1);
        if(!front)img(1,x,y,230,156,d*(-.9+q*1.9),show,d);
        else{
          for(const s of [-1,1])img(2,x+s*72*(1-q),y-38*(1-q),68,103,s*(1-q)*.7,show*(s<0?.57:1),s);
          if(has('repeat'))lit(1,x,y+30,176,66,-.12*d,snap);
        }break;
      }
      case 'unload':{
        out.origin={x,y:t.y-21};
        const f=phase(p,.16,.9),lift=moved?49*phase(r,0,.14)*(1-phase(r,.14,.38)):0;
        if(!front)img(0,x,t.y-21-lift,165,86,.26*d*(1-f),f*end,d);
        else{
          img(1,x,t.y-14-lift,172,58,d*(moved?.22:-.25*fall),f*end,d);
          if(moved&&dt>250)burst('m0023',x,t.y,6,69,19,(dt-250)/301,138);
        }break;
      }
      case 'spit':{
        const b=origin(.27,.41),q=phase(p,.48,1),h=glide(b,dest,q,74);
        out.origin=b;
        if(front){
          const rot=angle(glide(b,dest,Math.max(0,q-.03),74),glide(b,dest,Math.min(1,q+.03),74));
          stream(0,b,dest,q,74,30,show*short);
          img(0,h.x,h.y,46+q*51,43+12*q,rot,show*(1-phase(r,0,.21)),1,.76);
          light(h.x,h.y,54,47,'#88faff',show*short*.6);
        }contact(3);break;
      }
      case 'antiphon':{
        const b=origin(.24,.5);
        out.origin=b;
        if(!front)for(let i=0;i<4;i++){
          const q=phase(p,.13+i*.12,1),v=lerp(b,dest,q);
          lit(1,v.x,v.y,68+90*q,62+155*q,angle(b,dest),show*short*(.75-i*.11),1);
        }
        else img(1,x+d*(104*(1-go)+46*fall),y,113,189,d*(-.28+fall*.63),show*short,-d);
        contact(3,17,25);break;
      }
      case 'splice':{
        out.origin={x,y};
        const s=front?1:-1;
        lit(2,x+s*(119*(1-go)+19),y-s*23,192,88,s*(.26+.57*go),show,s);
        if(front&&has('silence')){img(3,x,y,51,80,.26,snap,d);pieces(3,x,y,7,91,19);}
        break;
      }
      case 'daybreak':{
        out.origin={x:X,y:Y-94};
        if(!front){
          for(let j=-2;j<=2;j++){
            const f=phase(p,.12+Math.abs(j)*.09,.91);
            img(1,X+j*23,Y-82-43*f+4*j*j,48,83,j*f*.39,f*end,j<0?-1:1);
            lit(0,X+j*23,Y-94,92+f*68,Math.min(598,Y+140),j*f*.33,f*end*.83,1,.5,1);
          }
          for(const v of states){
            if(!has('blind',v))continue;
            const f=phase(p,.48+v.rank*.09,1);
            lit(0,v.x,v.y,163,v.y+110,-.21,f*short*.61,1,.5,1);
            light(v.x,v.cy,102,171,'#ffb84d',flash*.67);
          }
        }else for(const v of states)if(has('blind',v)){
          lit(3,v.x,v.cy,143,47,-.13,snap);
          pieces(3,v.x,v.cy,5,94,21,-4);
        }
        break;
      }
      case 'rootCare':{
        out.origin={x,y:t.y};
        const lift=phase(p,.19,1);
        if(!front)for(const j of [-1,1])img(2,x+j*52,t.y,126,172*lift,j*.32,show,j,.5,1);
        else{
          lit(1,x,t.y-68*lift,54,75,.2,show);
          if(has('regeneration'))pieces(3,x,t.y-21,15,92,26,-49);
        }break;
      }
      case 'upstream':{
        out.origin={x:X,y:a.y};
        for(let row=0;row<3;row++){
          const f=phase(p,.09+row*.12,1),head=X+d*(670*f),base=203+row*212;
          if(!front)img(0,X-d*135,base,154+670*f,54+17*flash,-.03*d,show,d,0,.79);
          else for(let j=0;j<3;j++){
            const h=PI*clamp((f-.11*j)*1.44);
            img(1,head-d*j*82,base-17-59*Math.sin(h),81-j*8,44,-d*Math.cos(h)*.56,show,d);
          }
          if(front)pieces(3,head,base-3,8,102,15,168,51*d);
        }break;
      }
      case 'undertow':{
        out.origin={x:dest.x+d*77,y:t.y};
        if(!front)img(2,dest.x+d*77*(1-go),t.y+6,259,35+213*go*(1-.6*fall),-.14*d,show,-d,.5,1);
        else{
          img(0,dest.x,t.y-19,216,52+45*flash,-.11*d,show,d);
          if(moved)lit(0,dest.x-d*72,t.y-12,238,56,.07*d,snap);
        }contact(3,18,24);break;
      }
      case 'saltStomp':{
        out.origin=origin(.33,.05);
        if(!front)img(1,X,Y-103-20*charge,82,96,-.23*d,show,d);
        else{
          img(2,X-d*47,Y-66,122,65,d*.28,show*short,d);
          if(hit){
            light(dest.x,t.y,191,53,'#7fdbff',flash*.96);
            for(let j=-1;j<=1;j++){
              const lag=Math.abs(j)*35;
              const h=(j===0?174:121)*phase(dt-lag,-27,65)*(1-.54*fall);
              img(0,dest.x+j*48,t.y,104,h,j*.46,snap,j<0?-1:1,.5,1);
            }
            pieces(3,dest.x,t.y-28,20,171,39,236,70*d);
          }
        }break;
      }
      case 'packLamp':{
        const b=origin(-.1,.67),v=states.find(o=>has('carried',o))||t;
        out.origin=b;
        if(!front)img(2,v.x,v.y+17-41*go,185,112,d*(.32-.48*go),show,d);
        else{
          const h=glide(b,{x:v.x+49*d,y:v.cy},go,89);
          img(1,h.x,h.y,72,89,-.42*d*Math.sin(PI*p),show,d);
          light(h.x,h.y,105,109,'#72deff',show*.64);
        }break;
      }
      case 'sting':{
        const b=origin(-.15,.36),q=phase(p,.53,1)*(1-phase(r,.14,.52));
        out.origin=b;
        const v=glide(b,dest,q,114);
        if(!front)img(2,X,Y-27,226,81,-.18*d,show,-d);
        else{
          stream(2,b,dest,q,114,41,show);
          img(0,v.x,v.y,139,37,angle(glide(b,dest,Math.max(0,q-.15),114),v),show,1,.94);
        }contact(3,9,29);break;
      }
      case 'stillwater':{
        out.origin={x:X,y:Y-19};
        if(!front)for(let j=0;j<3;j++){
          const f=phase(p,j*.13+.18,1),yy=194+j*212;
          lit(1,640,yy,1120*f,119-89*f,.01,show*.71,1);
          light(640,yy,540*f,43,'#7bfbf4',flash*.36);
        }
        else for(const j of [-1,1])img(2,X+j*133*go,Y-16,176,70-51*go,0,show,j);
        break;
      }
      case 'hearth':{
        out.origin={x:X,y:Y-69};
        if(!front){
          for(const v of bench)if(v.side===d&&v.u.alive){
            const f=phase(p,.32+v.i*.063,1);
            lit(1,v.x,v.y,123,162*f,0,show*.78,1,.5,1);
            light(v.x,v.cy,91,110,'#ff922c',flash*.42);
          }
        }else for(let i=0;i<6;i++){
          const q=i*PI/3+p*3.2,w=1-go;
          img(0,X+Math.cos(q)*(94*w+11),Y-69+Math.sin(q)*61*w,48,42,Math.sin(q),show,d);
        }
        break;
      }
      case 'soot':{
        out.origin={x:x-46*d,y:y-93};
        if(!front)img(0,x-46*d,y-48,144,139,d*(.41-go*.92),show,d);
        else{
          img(2,x,y-93+114*go+72*fall,216,186,-.36*d,show*.83,d);
          if(has('flammable'))pieces(3,x,y-16,19,126,14,226,d*32);
        }break;
      }
      case 'tongue':{
        const b=origin(.21,.55),q=phase(p,.62,1)*(1-phase(r,.04,.36)),v=lerp(b,dest,q);
        out.origin=b;
        if(front)img(0,b.x,b.y,distance(b,v)+13,24+12*flash,angle(b,v),show*short,1,0);
        else lit(1,b.x-d*27,b.y+11,75,65,0,charge);
        contact(3,6,14);break;
      }
      case 'resonate':{
        out.origin={x,y};
        if(!front){
          img(1,X+26*d,Y-51,56+106*charge,58+81*charge,.13,show,d);
          // Press the membrane inward. Fractured glass only appears on a recorded echo.
          for(const j of [-1,1])lit(1,x+j*78*(1-go),y,65-41*go,98-64*go,j*.2,show*.53,j);
        }else if(has('echo')){
          img(1,x,y,102-62*go,112-71*go,0,show*.85,d);
        }else if(hit)contact(3,7,18);
        break;
      }
      case 'leafPrint':{
        out.origin={x:x-d*68,y};
        if(!front)img(0,x-d*68*(1-go),y,192,138,d*(-1.4+1.54*go-.5*fall),show,d);
        else lit(1,dest.x,y,174,104,d*.19,snap,d);
        contact(3,13,19);break;
      }
      case 'rubbing':{
        out.origin={x,y};
        const copied=states.includes(a);
        if(!front)img(0,x,y,177,149,d*(-.35+go*.46),show*short,d);
        else{
          const q=copied?phase(r,0,.69):0;
          const h=glide({x,y},{x:X,y:Y-62},q,97);
          lit(1,h.x,h.y,139,116,d*(.16+q*PI),hold,d);
          if(copied)stream(3,{x,y},{x:X,y:Y-62},q,97,29,hold);
        }break;
      }
      case 'spores':{
        out.origin=origin(.08,.72);
        if(!front)for(const j of [-1,1])img(2,X+j*44,Y,87,188*phase(p,.09,.75),j*.23,show,j,.5,1);
        else for(const v of states){
          const b=out.origin,to={x:v.x,y:v.cy};
          for(let i=0;i<13;i++){
            const q=phase(p,.16+noise(i)*.51,1),h=glide(b,to,q,35+111*noise(i+7));
            img(3,h.x,h.y,21,22,i,show*short,d);
          }
          lit(1,v.x,v.cy,164,127,.18,snap,d);
        }break;
      }
      case 'snapJaw':{
        const gap=55*(1-phase(p,.61,1))+33*fall;
        img(front?1:0,dest.x-18*d,y+(front?1:-1)*(gap+14),138,58,(front?1:-1)*d*gap*.012,show*short,d);
        contact(3,9,21);break;
      }
      case 'regrow':{
        const base=origin(-.19,.21);
        out.origin=base;
        if(!front)img(2,base.x,base.y,121*go,76,-.52*d*fall,show,-d,.12,.68);
        else for(let i=0;i<8;i++){
          const f=phase(p,.08+i*.086,1);
          img(3,base.x-d*i*12*f,base.y-32*Math.sin(i*.48)*f,29,24,i*.36,show*f,d);
        }break;
      }
      case 'lancet':{
        out.origin=origin(.08,.35);
        if(!front)img(1,X-51*d,Y-80,102,151,-.59*d,show,d);
        else{
          const b=out.origin,v=lerp(b,dest,phase(p,.62,1));
          img(0,v.x,v.y,128,25,angle(b,dest),show*short,1,.93);
        }contact(3,9,18);break;
      }
      case 'lifespan':{
        const v=states.find(o=>has('cannotDie',o))||t,b=origin(-.13,.32),to={x:v.x,y:v.cy};
        out.origin=b;
        if(!front)for(const j of [-1,1])img(1,v.x+j*21,v.cy+39,115,179,j*(.36+.59*go),hold,j,.5,.91);
        else{
          const q=phase(p,.23,1),h=glide(b,to,q,-57);
          stream(2,b,to,q,-57,45,show,.77);lit(3,h.x,h.y,45,66,.1,show);
          light(h.x,h.y,87,69,'#ffe773',show*.68);
        }break;
      }
      case 'bill':{
        const b=origin(.23,.62),h=lerp(b,dest,phase(p,.61,1));
        out.origin=b;
        if(!front)img(1,X-d*54,Y-64,150,72,.39*d,show,d);
        else img(0,h.x,h.y,Math.min(154,42+distance(b,h)),29,angle(b,dest),show*short,1,.98);
        contact(3,8,31);break;
      }
      case 'vow':{
        out.origin={x,y:y-111};
        const f=phase(p,.18,1);
        if(!front)for(const j of [-1,1]){
          img(j>0?1:3,x+j*(96-67*f),y-111+99*f,144,67,j*(1.4-.6*f),show,j);
        }else if(has('promise')){
          img(2,x,y-33+19*pulse(r,.02,.18,.6),76,127,Math.sin(r*10)*.24*end,hold,1);
          light(x,y-38,73,90,'#ff5836',flash*.67);
        }break;
      }
    }
  }
  root.FrostEstuaryPaint=Object.freeze({tails,motion,sun,bank,field,aftermath,cast});
})(window);
;
// fx/monster-rain.js
(function(root){
  'use strict';
  const preset={
    title:'怪物第四批 · 雨汀惊弦', environment:'wetland', seed:22,
    team:['m044','m029','m037','m048','m053','m057'],
    enemyTeam:['m001','m026','m036','m013','m059','m042']
  };
  // Scale at the middle depth plane, clearance, sound material and reflected light.
  const forms={
    m001:[157,0,'mirror','#ff7162'],m013:[159,4,'steel','#ff7861'],
    m026:[149,24,'silk','#ffc956'],m029:[166,10,'rime','#8eeaff'],
    m036:[173,0,'rook','#ffc58d'],m037:[176,3,'mist','#53e8df'],
    m042:[167,0,'thorn','#c4ff75'],m044:[177,0,'rock','#ffac57'],
    m048:[164,0,'silk','#ff5784'],m053:[172,0,'peak','#96cdff'],
    m057:[157,0,'mist','#db8aff'],m059:[158,0,'lantern','#ffb94a']
  };
  const labels={redRing:'半红',wetLine:'湿线',glow:'腹红',scattered:'散开',retreat:'退身',link:'连心',
    dodgeSingle:'迁窝',countdown:'数更',decoy:'空影',seed:'籽',sprout:'幼荚',locked:'锁定',accuracy:'命中'};
  const designs={
    'm001-s1':['glue','软足与踝侧','足缘后缩，黏液在甩出的途中拖成细线，收足时才溅开一排水珠。'],
    'm001-s2':['vermilion','两个受印者的肩侧','双壳相背而开，朱红半月贴在两处肩头，等到潮时已尽才碎瓷见光。'],
    'm013-s1':['prong','成对针螯','长须先分开，两枚玻璃针斜错而过，细屑跟在钳尖之后。'],
    'm013-s2':['comb','同伴的鳞沟','银须沿鳞隙逆梳，有东西脱落时带起碎屑，虾腹的两道红筋依次亮起。'],
    'm013-s4':['skitter','原来的水沟','腹尾击水，虾群侧跃向空处，原位只剩向后折叠的水痕。'],
    'm026-s1':['lance','烟翅下方','翅面合成刀背，蜂腹翻过头顶，针尖俯冲后向斜上方拔出。'],
    'm026-s2':['graft','枝丫的接口','在接缝上投下两扇烟翅的影，光沿嫁接面走过，认出伪装才将它剥开。'],
    'm026-s3':['resin','目标伤处','蜂足下垂一滴翠脂，末端拉细，压在伤处摊成琉璃薄封。'],
    'm029-s1':['shoal','鱼群的侧线','鱼阵同时露出银腹，最前一尾斜切水皮，后排踏上翻起的浪刃。'],
    'm029-s2':['mooring','空出的泊位','鱼群左右错游，在原泊位留下一尾冷蓝重影。撞上空影时，真鱼从下方散开。'],
    'm036-s1':['awl','长喙尖端','长腿撑住身体，蓄在颈弯里的力只用一瞬送到喙尖，褐羽稍迟落下。'],
    'm036-s3':['skip','三次足尖落水处','足尖连掠三次，水向相反方向立起，最后一点比收翼晚半拍落定。'],
    'm037-s1':['sandfan','受力点下层的湿沙','鲽鱼侧翻，靛色浅水向内塌陷，扇形沙幕从受力点翻上肩头。'],
    'm037-s2':['parallax','两处水中倒像','两片水面同时竖起，白腹翻过分界，近景与远景沿相反的弧线错身。'],
    'm042-s1':['pellet','绷紧的荚缝','荚壳反弓蓄力，象牙白籽弹出，硬壳裂片只飞向实受波及的邻位。'],
    'm042-s2':['sow','泥滩的落点','荚缝弹开，两粒籽走不同高度的弧线，落土后各自等候发芽。'],
    'm044-s1':['rakePaw','前爪','脊背压低，三痕随手腕拐过一个急弯，白尾比前爪更晚收回。'],
    'm044-s2':['snatch','对方的增益','鼬身擦过衣角，红绳一紧。真有东西被摘走，金扣才随白尾倒飞。'],
    'm048-s1':['lash','绒藻末端','两簇绒枝相背，绷出的软鞭根部已经收回，最后一节才抽响。'],
    'm048-s2':['bond','两个受力端','两端各长出一股红丝，垂到最低处时绞合，分伤那一刻整根丝突然绷直。'],
    'm053-s1':['valves','壳口铰链','厚重的壳缘相向咬合，先断水，再传来一阵钝响，边上迸开几片珠母。'],
    'm053-s2':['reflux','伤者旧潮线','低处的浪头向上倒卷，银色潮线重新漫过旧处，水滴逆着重力归入壳内。'],
    'm057-s1':['pollen','伞褶下风口','伞盖下压，深紫孢云沿风翻卷，沉重的金色孢粒单独坠落。'],
    'm057-s2':['scent','原有减益和相邻者之间','原有气味留在身上，一缕紫烟在近邻间打了个卷，传染成功才绽出第二团。'],
    'm059-s1':['chirp','两翅摩擦处','铜翅斜错，三束鸣音由密到疏切开雨帘，最尖的一束在对面折断。'],
    'm059-s2':['watch','目标头上的更筹','雨中竖起一架铜筹，珠子按剩余行动落下。治疗可推迟末响，倒数耗尽才崩鸣。']
  };
  root.FrostMonsterRain=Object.freeze({preset,forms,labels,designs});
})(typeof window==='undefined'?globalThis:window);
;
// fx/monster-rain-paint.js
(function(root){
  'use strict';
  const PI=Math.PI, clamp=x=>Math.max(0,Math.min(1,x)),mix=(a,b,t)=>a+(b-a)*t;
  const wet=new Set(['m013','m029','m037','m048','m053']);
  const beats={m001:.51,m013:1.12,m026:1.62,m029:.91,m036:.69,m037:.54,m042:.64,m044:.89,m048:.73,m053:.39,m057:.56,m059:1.27};
  // Reserve separate footholds in a cell. The flight and the sprout use the
  // same berth as their seed, including on a backward seek through germination.
  const berths=new WeakMap();
  function layout(timeline,gridX,gridY){
    if(berths.has(timeline))return;
    const slots=new Map(),dying=new Map();
    let germinating;
    for(const {event:e,time} of timeline.events){
      if(e.kind==='death')dying.set(e.src,time);
      if(e.kind==='object-end'||e.kind==='object-damage'){
        const old=slots.get(e.target);
        if(old&&(e.kind==='object-end'||(old.hp-=e.damage)<=0)){
          slots.delete(e.target);
          if(e.reason==='expire'&&old.kind==='seed')germinating={...old,time};
        }
      }
      if(!e.object||!['sprout','seed','decoy'].includes(e.kind))continue;
      const cell=e.x+','+e.y,fish=e.kind==='decoy',d=e.side==='ally'?1:-1;
      let index=0;
      if(e.kind==='sprout'&&germinating?.time===time&&germinating.cell===cell&&germinating.owner===e.owner){
        index=germinating.index;germinating=null;
      }else{
        const busy=new Set([...slots.values()].filter(o=>o.cell===cell&&o.fish===fish).map(o=>o.index));
        while(busy.has(index))index++;
      }
      slots.set(e.uid,{cell,index,fish,hp:e.hp,owner:e.owner,kind:e.kind});
      const x=gridX(e.x,e.y)+d*(fish?73:44+24*(index%3)),y=gridY(e.y)+(fish?-12:4-25*Math.floor(index/3));
      berths.set(e,{x,y,scattered:e.kind==='seed'&&dying.get(e.owner)===time});
    }
    berths.set(timeline,true);
  }
  // Seekable objects. Keep a broken echo at its own berth through the recovery, even if its owner moved.
  function objects(timeline,time,points,gridX,gridY,done,act){
    if(done)return [];
    layout(timeline,gridX,gridY);
    const map=new Map();
    for(const {event:e,time:at} of timeline.events){
      if(at>time)break;
      if(e.object&&['decoy','sprout','seed'].includes(e.kind)){
        const owner=points.get(e.owner),d=owner.side;
        const fish=e.kind==='decoy',{x,y,scattered}=berths.get(e);
        const o={u:e,object:true,kind:e.kind,side:d,x,y,bx:x,by:y,cy:y-(fish?55:14),height:fish?110:32,depth:1,
          scattered,born:at,hp:e.hp,age:time-at,color:owner.color};
        map.set(e.uid,o);
      }
      const o=map.get(e.target);
      if(!o)continue;
      if(e.kind==='object-damage'){o.hp-=e.damage;o.strike=at;}
      if(o.hp<=0||e.kind==='object-end')o.end??=at;
    }
    const current=[...map.values()].filter(o=>o.end==null||time-o.end<550||act?.targets.includes(o.u.uid));
    for(const o of current)points.set(o.u.uid,o);
    return current;
  }

  function sky({c,grad,light,noise,clock,reduced}){
    c.fillStyle=grad(0,0,1280,720,['#26244891','#16445266','#08172fd9']);c.fillRect(0,0,1280,720);
    // Gaps in a low cloud ceiling catch light. A distant plane moves slower than the near rain.
    light(735,6,613,406,'#ffd39d',.36);
    for(let i=0;i<6;i++){
      const x=270+i*142+Math.sin(i*4+clock*.00013)*26;
      c.fillStyle=grad(x,0,x-171,560,['#fff2b734','#8beaff09','#91e7ff00']);
      c.beginPath();c.moveTo(x,0);c.lineTo(x+24+noise(i)*104,0);c.lineTo(x-119,600);c.lineTo(x-347,600);c.fill();
    }
    for(let i=0;i<76;i++){
      const z=noise(i+82),x=noise(i+7)*1340-22,y=125+z*565;
      const w=17+noise(i+32)*104, edge=x+Math.cos(i+clock*.0011)*14;
      c.fillStyle=grad(edge,y,edge+w,y,['#75bbd000',i%4?'#a1edfa39':'#ffe4ac55','#6fadc000']);
      c.fillRect(edge,y,w,1+z*1.6);
    }
    if(reduced)return;
    c.save();c.lineWidth=1;c.strokeStyle='#c8f7ff43';c.beginPath();
    for(let i=0;i<93;i++){
      const z=noise(i*5),v=clock*(.29+z*.52),y=(noise(i+4)*810+v)%810-37;
      const x=(noise(i+77)*1450-y*.19+1450)%1450;
      c.moveTo(x,y);c.lineTo(x-2-z*4,y+10+z*22);
    }
    c.stroke();c.restore();
  }
  function support({o,c,grad,light,accent,u,clock}){
    const afloat=wet.has(o.u.id)||o.lift>5;
    if(!afloat){
      // Broken shale facets occupy the bearing surface only. The front edge shades the shallows.
      const top=[[-66,1],[-44,-8],[8,-11],[52,-7],[67,-1],[26,6],[15,4],[-35,7]];
      const slab=(dy,colors)=>{
        c.fillStyle=grad(-46,-7,46,10,colors);c.beginPath();
        top.forEach(([x,y])=>c.lineTo(x,y+dy));c.closePath();c.fill();
      };
      slab(7,['#0e1928','#365268','#081929','#25495c']);
      slab(0,['#426074','#8aa0a0','#587681','#243b50']);
      c.fillStyle='#d0f4ee99';c.fillRect(-36,6,35,1.2);
    }
    light(0,3,afloat?77:58,afloat?9:7,'#000913',.72,'source-over');
    light(0,-2,103,20,o.color,.12+.32*u);
    for(let k=0;k<(afloat?6:3);k++){
      const x=-73+(k*41)%114+Math.sin(clock*.002+k)*6,y=7+k*2.2;
      c.fillStyle=grad(x,y,x+38,y,[accent+'00',k%2?o.color+'8a':accent+'9a',accent+'00']);c.fillRect(x,y,38,1.4);
    }
  }

  function motion({a,t,kind,close,charge,flash,dir,rush,p,r,dt,phase,pulse,records}){
    const lean=dir*charge,scale=phase(p,.34,1)*(1-phase(r,.13,.93));
    switch(kind){
      case 'prong': close(87,18,.074);a.rot-=lean*.17;break;
      case 'lance': case 'graft': case 'resin':
        close(kind==='lance'?66:92,kind==='lance'?92:48,.22,scale);
        a.by-=Math.min(38,a.cy*.26)*pulse(r,.08,.32,.78);a.rot-=lean*.29;break;
      case 'shoal': close(80,17,-.12);a.rot+=dir*(charge*.3-.19*flash);break;
      case 'awl': close(72,33,.18);a.bx-=14*lean;a.rot-=.17*lean;break;
      case 'rakePaw':case 'snatch': close(69,kind==='snatch'?44:21,.11,scale);
        a.rot+=dir*(.18*charge-.28*pulse(r,.07,.26,.7));break;
      case 'valves':close(99,9,-.05,phase(p,.48,1)*(1-phase(r,.2,.89)));
        a.by+=flash*9;a.rot-=lean*.19;break;
      case 'skip':case 'skitter':{
        const move=records.some(e=>e.kind==='move'&&e.target===a.u.uid);
        const hops=kind==='skip'?2:1;
        const hop=dt<0?pulse(dt,-225,-83,0):Math.abs(Math.sin(PI*hops*clamp(dt/355)));
        a.by-=hop*(move?34:13)+charge*9;a.rot-=lean*.12;break;
      }
      case 'sandfan':case 'parallax':a.rot+=dir*(.31*rush-.56*charge);a.by-=33*charge;break;
      case 'mooring':a.bx-=32*lean;a.by-=40*charge;a.rot-=.27*lean;break;
      case 'lash':case 'glue':a.bx+=dir*(20*rush-17*charge);a.rot+=.15*dir*flash-.16*lean;break;
      case 'sow':case 'pellet':a.rot-=.22*lean;a.by+=charge*11-flash*9;break;
      case 'reflux':a.rot-=.09*lean;a.by+=9*charge;break;
      case 'comb':a.bx+=21*lean;a.by-=21*charge;break;
      case 'watch':case 'chirp':a.rot-=lean*.16;a.by-=16*rush;break;
      default:a.by+=8*charge-7*flash;a.rot+=.11*lean;
    }
  }
  // A tapered, two-sided filament follows the local normal. It can bend through several depth planes.
  function ribbon(c,path,width,color,alpha){
    if(alpha<.004)return;
    const sides=[[],[]];
    for(let i=0;i<=26;i++){
      const q=i/26,{x,y}=path(q),a=path(q-.005),b=path(q+.005);
      const angle=Math.atan2(b.y-a.y,b.x-a.x)+PI/2,w=(.13+.87*Math.sin(PI*q)**.65)*width;
      for(const k of [0,1])sides[k].push([x+Math.cos(angle)*w*(k-.44),y+Math.sin(angle)*w*(k-.44)]);
    }
    c.save();c.globalAlpha*=clamp(alpha);
    c.fillStyle=color;c.beginPath();for(const pt of [...sides[0],...sides[1].reverse()])c.lineTo(...pt);c.closePath();c.fill();
    c.strokeStyle='#fff6cb';c.lineWidth=1.2;c.beginPath();for(const pt of sides[0])c.lineTo(...pt);c.stroke();c.restore();
  }
  const curve=(a,b,bow,bend=0)=>q=>({x:mix(a.x,b.x,q)+bend*Math.sin(PI*q),y:mix(a.y,b.y,q)+bow*Math.sin(PI*q)});
  const center=o=>({x:o.bx,y:o.by-o.height*.43});


  function aftermath({c,bench,objects,points,recent,impact,clock,time,put,light,burst,phase,pulse,reduced,word,out,done}){
    out.objects=[];out.secondary=[];out.beads=[];out.flights=[];
    if(done)return;
    for(const o of objects){
      const {kind,x,y,side,cy,age,end}=o,fade=end==null?1:1-phase(time-end,0,310);
      if(!fade)continue;
      out.objects.push({uid:o.u.uid,kind,x,y,hp:o.hp});
      if(kind==='decoy'){
        put('m0292',x,cy+5*Math.sin(clock*.004),113,73,-.12*side,.69*fade,side);
        light(x,cy,92,63,'#79e9ff',.34*fade);
        if(o.strike!=null)burst('m0293',x,cy,16,137,23,(time-o.strike)/480,180);
      }else{
        const grown=kind==='sprout';
        if(o.scattered&&age<515&&!reduced){
          const owner=points.get(o.u.owner),start={x:owner.x,y:owner.cy};
          const q=age/515,pos=curve(start,{x,y:y-10},-120,side*41)(q);
          put('m0420',pos.x,pos.y,32-12*q,31-9*q,q*6,fade,side);
          out.flights.push({uid:o.u.uid,...pos});
          continue;
        }
        const rise=phase(age,0,310);
        put(grown?'m0422':'m0420',x,y,grown?45:20,grown?15+37*rise:22,side*.15,fade,side,.5,.95);
        light(x,y-9,34,19,'#d3ff83',.38*fade);
      }
    }
    const pairs=new Map();
    for(const o of bench){
      if(!o.u.alive)continue;
      const s=o.u.status,d=o.side,{x,y}=center(o);
      if(s.glow)put('m0131',x,y+4,68,35,-.22*d,.67,d);
      if(s.wetLine)put('m0011',x,o.by-17,60,18,.1,.73);
      if(s.redRing){
        put('m0010',x-43*d,y-20,35,53,.27,.95,d);
        if(s.redRing.value>1.2)put('m0010',x+43*d,y-20,35,53,-.27,.95,-d);
      }
      if(s.countdown){
        const n=Math.min(5,s.countdown.turns);
        const extra=recent.find(v=>v.event.target===o.u.uid&&v.event.reason==='extend');
        const fall=extra&&!reduced?1-phase(time-extra.time,0,260):0;
        out.beads.push({uid:o.u.uid,n});
        for(let j=0;j<n;j++)put('m0591',x-d*54,y+16-17*j-(j===n-1?fall*38:0),23,17,0,.96);
      }
      if(s.link){
        const key=s.link.owner;
        if(!pairs.has(key))pairs.set(key,[]);
        pairs.get(key).push(o);
      }
    }
    for(const group of pairs.values())for(const o of group){
      const b=o.u.status.link.partner?points.get(o.u.status.link.partner):group.find(v=>v!==o);
      if(!b||!b.u.alive||!b.u.status.link||o.u.uid>b.u.uid)continue;
      const kick=impact.find(q=>q.event.shared&&[o,b].includes(q.target));
      const slack=kick?phase(kick.age,45,385):1;
      ribbon(c,curve(center(o),center(b),slack*(38+7*Math.sin(clock*.005))),5+5*(1-slack),'#e83367',.57);
    }
    for(const h of impact){
      const {event:e,source,target,age}=h,alpha=1-phase(age,90,480),q=clamp(age/480);
      if(!source||!e.indirect)continue;
      const {x,y}=center(target);
      const src=e.expiredStatus==='redRing'?'m001':e.expiredStatus==='countdown'?'m059':source.u.id;
      if(e.shared){
        const other=points.get(e.sharedFrom);
        if(other)ribbon(c,curve(center(other),{x,y},q*28),12,'#ff3971',alpha);
        put('m0482',x,y,55,61,0,alpha);
      }else if(e.sprout){
        const obj=points.get(e.sprout);
        if(obj)ribbon(c,curve(center(obj),{x,y},-54),3,'#ddff8c',alpha*.54);
        burst('m0423',x,y,5,53,22,q,102);
      }else if(src==='m001'){
        for(const side of [-1,1])put('m0010',x+side*26*(1-q),y,89,141,-side*q,alpha,-side);
        burst('m0013',x,y,17,159,29,q,253);
      }else if(src==='m059'){
        for(const d of [-1,1])put('m0593',x+d*q*126,y,155+q*105,98,.28*d,alpha,d);
        burst('m0591',x,y,13,141,28,q,255);
      }else if(src==='m048'){
        burst('m0483',x,y,13,126,57,q,180);
      }else continue;
      light(x,y,114,107,e.shared?'#ff618a':source.color,alpha*.8);
      out.secondary.push({seq:e.seq,kind:e.shared?'share':e.sprout?'sprout':src,origin:e.sprout||e.sharedFrom||e.src});
    }
    for(const {event:e,time:at} of recent){
      const o=points.get(e.src),age=time-at,q=age/515;
      if(e.kind==='rule'&&e.skill==='m001-s3'&&o)put('m0010',o.bx,o.by-49,111,96,o.side*.18,.64*(1-phase(q,.14,.85)),o.side);
      if(e.reason==='used'&&e.status==='dodgeSingle'){
        const shrimp=points.get(e.target);
        if(shrimp)word('闪避',shrimp.bx,shrimp.cy-39,22,'#b9f6ff');
      }
      if(e.dodged&&o){
        const alpha=1-phase(q,.15,.8);
        if(o.u.id==='m026')for(let j=0;j<4;j++)put('m0261',o.x+(j-1.5)*52*q,o.cy-q*78,66,48,j-q,alpha);
        if(o.u.id==='m013')put('wash',o.x,o.y,125,35,.04,alpha);
        if(o.u.id==='m044')put('m0443',o.bx-o.side*63,o.cy,66,59,o.side*.42,alpha,o.side);
        word('闪避',o.bx,o.cy-39,22,'#b9f6ff');
      }
    }
  }
  function cast({front,c,a,t,kind,records,points,victims,dir:d,color,p,r,dt,charge,flash,end,
    put,light,burst,grad,has,missed,phase,pulse,lerp,angle,distance,noise,reduced,out,bench,gridX,gridY}){
    const id=a.u.id,go=phase(p,.38,1),rise=phase(p,.04,.73)*end,after=clamp(dt/525);
    const tail=1-phase(r,.16,.83),show=phase(p,.18,.89)*tail;
    const to=center(t),from=center(a);
    const origin={x:from.x+d*a.height*.25,y:from.y};
    const good=records.some(e=>e.src===a.u.uid&&e.target===t.u.uid&&
      (e.kind==='damage'&&!e.indirect&&(e.damage>0||e.absorbed>0)||e.kind==='object-damage'&&e.damage>0));
    const lost=!good&&missed(t),x=lost?(t.fromX??t.x)-d*59:to.x,y=lost?(t.fromY??t.y)-t.height*.43-46:to.y;
    const at={x,y};
    const part=(j,X,Y,w,h,turn=0,alpha=show,flip=d,ax=.5,ay=.5)=>put(id+j,X,Y,w,h,turn,alpha,flip,ax,ay);
    const chips=(j,n,span,size,bias=0,gravity=236)=>{
      if(dt<0||!good||reduced||after>=1)return;
      out.fragments=id+j;
      burst(id+j,x,y,n,span,size,after,gravity,bias);
    };
    const wake=(X,Y,w,h,turn,alpha=show)=>put('wash',X,Y,w,h,turn,alpha,d);
    const result=records.filter(e=>e.src===a.u.uid);
    const locs=status=>result.filter(e=>e.kind==='status'&&e.status===status).map(e=>points.get(e.target)).filter(Boolean);
    if(!front){
      light(from.x,from.y,115,135,color,charge*.4);
      if(good&&dt>=0)light(x,y,149,115,color,flash*.72);
    }
    if(front){
      out.result=lost?'miss':t.object?'object':good?'hit':'support';
      out.origin=origin;out.destination={x,y};
    }
    switch(kind){
      case 'glue':case 'lash':{
        const lash=kind==='lash', tip=lerp(origin,{x,y:lash||lost?y:t.by-25},go*(1-phase(r,.13,.78)));
        const f=q=>({x:mix(origin.x,tip.x,q),y:mix(origin.y,tip.y,q)+Math.sin(q*PI)*(lash?65:35)*Math.sin(q*7-p*6+r*9)});
        if(!front){
          ribbon(c,f,lash?13:8,color,show);
          part(lash?0:1,origin.x,origin.y,107,66,d*(-.42+go*.51),rise);
        }else{
          const z=f(.92);part(lash?3:1,tip.x,tip.y,lash?93:67,lash?47:29,angle(z,tip),show,1,.8,.5);
          chips(2,11,105,20,d*47);
        }break;
      }
      case 'vermilion':{
        const targets=t.object?[t]:locs('redRing');
        if(!front){
          for(const side of [-1,1])part(0,from.x+side*(18+39*p),from.y-43*go,59,89,-side*.42,rise,-side);
        }else for(const [i,o] of targets.entries()){
          const pos=center(o),full=targets.length===1;
          for(const j of full?[-1,1]:[i?-1:1]){
            const X=pos.x+j*(44+(1-go)*67),Y=pos.y-17;
            light(X,Y,86,128,'#ff334e',show*.67);
            part(0,X,Y,72,124,j*(1-go)*1.7,show,-j);
          }
        }break;
      }
      case 'prong':{
        const side=front?1:-1;
        part(0,x-d*(34+51*(1-go)),y+side*(1-go)*42,153,43,d*side*(.7-.53*go+.5*r),show,d,.77,.5);
        if(front)chips(2,10,133,24,57*d);
        break;
      }
      case 'comb':case 'skitter':{
        if(!front){
          part(1,from.x,from.y,133,69,.17*d,rise);
          for(let j=0;j<3;j++)wake(a.x-d*j*33,a.y+j*4,165-j*21,39,-.07*d,show*(1-j*.21));
        }else if(kind==='comb'){
          for(let j=0;j<3;j++)part(3,x-35*d+j*27*d,y+52-102*go,97,76,d*(.7-.81*go),show);
          if(dt>=0&&records.some(e=>e.kind==='remove'&&e.reason==='cleanse'))burst(id+2,x,y,9,114,20,after);
        }else{
          part(3,a.bx-d*48,a.by-32,113,43,-.37*d,rise);
          if(a.fromX!=null)wake(a.fromX,a.fromY,186,31,-.12*d,tail);
        }
        break;
      }
      case 'lance':{
        if(!front)part(1,from.x-19*d,from.y-21,129,73,-d*(.73+charge),rise);
        else{part(0,x-d*37,y-26,153,37,.59*d,show,d,.66,.5);chips(2,7,96,19,d*59);}
        break;
      }
      case 'graft':case 'resin':{
        if(!front){
          part(1,from.x,from.y-24,121,74,-.4*d,rise);
          light(x,y,105,126,'#65ffc6',show*.6);
        }else if(kind==='graft'){
          part(3,x,y,115,134,-d*.27,show);
          const Y=y-74+go*131;
          ribbon(c,curve({x:x-67,y:Y},{x:x+67,y:Y-19},9),6,'#7efcbd',show);
          if(dt>=0&&records.some(e=>['reveal','dispel'].includes(e.reason)))burst(id+1,x,y,7,128,41,after);
        }else{
          const flat=phase(r,0,.25);
          part(2,x,y-(1-go)*82,36+flat*86,61-flat*43,d*.14,show);
          if(has('antiheal')&&dt>=0)light(x,y,89,38,'#73ffd6',tail*.84);
        }break;
      }
      case 'shoal':case 'mooring':{
        const moor=kind==='mooring';
        if(!front){
          part(1,a.bx-d*51,a.by-37,238,126,d*.19,rise);
          wake(a.bx-d*36,a.by,227,51,-.05*d);
        }else{
          for(let j=0;j<5;j++){
            const z=go-j*.053,X=moor?a.x+d*(z*156-80):x+d*(-128+z*136-j*19);
            const Y=(moor?a.cy:y)-Math.sin(z*PI+j*.85)*(moor?67:44);
            part(0,X,Y,73+j*7,29+j*2,d*Math.cos(z*PI+j*.85)*.54,show*.89);
          }
          if(moor){
            const berth=berths.get(records.find(e=>e.kind==='decoy'&&e.owner===a.u.uid));
            if(berth&&dt<0)part(2,berth.x,berth.y-55,113,73,-.12*a.side,go*.69,a.side);
          }
          else chips(3,22,167,22,d*68,267);
        }break;
      }
      case 'awl':{
        if(!front)part(1,from.x-d*58,from.y-27,94,105,d*.49,rise);
        else{
          part(0,x-d*(29+53*(1-go)),y-10,126,29,.22*d,show,d,.76,.5);
          chips(1,6,94,39,-d*22);
        }break;
      }
      case 'skip':{
        const move=records.find(e=>e.kind==='move'&&e.target===a.u.uid);
        const first=a.fromX??a.x,last=move?gridX(move.x,move.y):a.x;
        if(!front)part(1,a.bx+d*35,a.by-90,93,100,d*.59,rise);
        else{
          out.taps=[];
          for(let j=0;j<3;j++){
            const age=dt-j*355/2;
            if(age<0)continue;
            const k=pulse(age,0,48,274),X=move?mix(first,last,j/2):first+d*(1-j)*21;
            out.taps.push({x:X,age});
            part(2,X,a.y+4,82,80*k,-.16*d,k,d,.5,1);
            burst(id+3,X,a.y,7,62,18,age/410,135,36*d);
          }
        }break;
      }
      case 'sandfan':{
        if(!front)part(0,from.x,from.y,152,108,-.66*d*charge,rise);
        const h=phase(p,.75,1)*(1-phase(r,.21,.78)),Y=t.y+6;
        if(!front)wake(x,Y,294,57,0,show);
        if(good&&dt>=0){
          const side=front?1:-1;
          part(1,x+side*39,Y,front?158:249,h*(front?111:229),side*(.14+after*.36),tail,side,.5,.98);
          if(front)chips(3,18,165,23,d*18,313);
        }break;
      }
      case 'parallax':{
        const pair=records.filter(e=>e.kind==='move'&&e.swap).map(e=>points.get(e.target)).filter(Boolean);
        if(!front)part(0,from.x,from.y,177,99,-d*.83*charge,rise);
        for(const [i,o] of pair.entries()){
          const X=o.bx,Y=o.by-59,side=i?1:-1;
          if(!front){
            light(X,Y,146,199,'#65fff3',show*.73);
            part(2,X,Y,138*(1-.71*flash),242*rise,side*.25,show,side);
          }else{
            part(2,X+side*57,Y,36,196*rise,-side*.25,.79*show,-side);
            wake(X,Y+57,226,53,-side*.12);
          }
        }
        if(!front&&pair.length===2)for(const side of [-1,1])ribbon(c,curve(center(pair[0]),center(pair[1]),side*79),12,side>0?'#6edfdc':'#ffdfad',show*.7);
        break;
      }

      case 'pellet':case 'sow':{
        if(!front){
          for(const j of [-1,1])part(1,origin.x,origin.y,114,55,d*j*(.15+go*.65),rise,d,.17,.5);
          break;
        }
        const sow=kind==='sow';
        const seeds=sow?records.filter(e=>e.kind==='seed'&&e.owner===a.u.uid).map(e=>({...berths.get(e),uid:e.uid})):[at];
        for(const [i,v] of seeds.entries()){
          const dest={x:v.x,y:v.y-(kind==='sow'?10:0)},bend=-Math.min(188,Math.min(origin.y,dest.y)*.66+23+i*51);
          const u=clamp((p-.38-i*.11)/(.62-i*.11)),path=curve(origin,dest,bend,i?36:-17);
          const pos=path(u),fade=1-phase(dt,0,96);
          ribbon(c,q=>path(Math.max(0,u-(1-q)*.39)),9,'#bde874',show*fade);
          if(dt<0){
            const settle=sow?phase(u,.74,1):0;
            part(0,pos.x,pos.y,33-13*settle,28-6*settle,u*(2*PI+a.side*.15),phase(p,.22,.42));
            if(sow)out.flights.push({uid:v.uid,...pos});
          }
          light(pos.x,pos.y,39,42,'#fff7af',show*fade*.8);
        }
        if(dt>=0&&kind==='pellet'){
          chips(3,14,161,57,38*d);
          for(const e of result.filter(e=>e.kind==='damage'&&e.aoe&&!e.indirect&&(e.damage>0||e.absorbed>0))){
            const v=points.get(e.target);if(!v)continue;
            ribbon(c,curve(at,center(v),-15),12,'#d9fa66',.8*tail);
            burst(id+3,v.x,v.cy,6,91,24,after);
          }
        }break;
      }
      case 'rakePaw':case 'snatch':{
        if(!front)part(3,from.x-66*d,from.y-31,126,73,d*(-.49+charge*.6),rise);
        else if(kind==='rakePaw'){
          part(0,x-d*(1-go)*49,y-73*(1-go),147,144,d*(.91-go*.62),show);
          chips(3,6,99,29,25*d);
        }else{
          part(2,x,y,131,77,d*(go*.91-.68),show);
          if(records.some(e=>e.reason==='steal')&&dt>=0){
            const pos=curve(at,from,-71)(phase(r,.03,.68));
            part(1,pos.x,pos.y,55,56,r*PI*3,end);
            light(pos.x,pos.y,74,78,'#ffd683',end*.75);
          }
        }break;
      }
      case 'bond':{
        const pair=locs('link');
        if(!front){
          part(0,from.x,from.y,161,149,-.14*d,rise);
          if(pair.length===2){
            const path=curve(center(pair[0]),center(pair[1]),76-66*flash);
            for(const j of [0,1])ribbon(c,q=>path(j+(1-2*j)*q*go*.5),14,'#ff4a80',show);
            const mid=path(.5);
            part(1,mid.x,mid.y,91,93,.21*charge,show*go);
          }
        }else for(const o of pair){
          const u=center(o);
          part(2,u.x,u.y,59+17*flash,69+17*flash,.16,show);
          if(records.some(e=>e.kind==='shield'&&e.target===o.u.uid))part(3,u.x,u.y,161,144,.08,show*.86);
        }break;
      }
      case 'valves':{
        const j=front?1:-1;
        part(0,x,y+j*(14+72*(1-go)),179,78,d*j*(.13+.59*(1-go))+(front?PI:0),show);
        if(front){chips(3,18,148,29,d*42);wake(x,y,228,36,d*.09,flash);}
        break;
      }
      case 'reflux':{
        const restore=records.some(e=>e.kind==='health-set'&&e.target===t.u.uid);
        if(!front){
          part(1,from.x,from.y,164,119,.07*d,rise);
          for(let j=0;j<3;j++){
            const k=phase(p,.14+j*.13,.74+j*.13),X=x+(j-1)*71;
            part(2,X,t.y+5,144,Math.min(254,t.y-6)*k*(j===1?1:.74),d*(j-1)*.14,show*.82,j===2?-1:1,.5,.97);
          }
        }else{
          part(1,x,t.by-125*go,171,54,.1*d,show);
          if(restore&&!reduced)for(let j=0;j<15;j++){
            const q=phase(p,noise(j)*.52,1),X=x+Math.sin(j*4.3)*119*(1-q*.5);
            part(3,X,t.y-q*q*(92+noise(j+4)*85),11+noise(j)*17,21,q*4,show);
          }
          light(x,y,143,159,'#a4eeff',flash*.89);
        }break;
      }
      case 'pollen':case 'scent':{
        const copy=kind==='scent',next=points.get(result.find(e=>e.kind==='status')?.target);
        if(!front){
          part(0,from.x,from.y-34*charge,153,91,.13*d,rise);
          part(1,x,y,197,161,go*.47,.6*show);
        }else{
          const path=copy?curve(at,next?center(next):{x:x+39*d,y:y-23},-64):curve(origin,at,-41);
          const layers=reduced?3:9;
          for(let j=0;j<layers;j++){
            const q=clamp(go-j*.067),pos=path(q);
            part(j%3===0?3:2,pos.x,pos.y+Math.sin(j*2+r*6)*24,j%3===0?88:20,35+j*3,q*2+j,show*(1-j*.06));
          }
          if(copy&&next&&dt>=0){
            out.transfer=next.u.uid;
            part(1,next.bx,next.cy,135,130,-.21,tail);
          }
          if(!copy)chips(2,19,112,21,d*16,171);
        }break;
      }
      case 'chirp':case 'watch':{
        if(!front){
          for(const j of [-1,1])part(0,from.x,from.y,138,60,j*(.06+charge*.79),rise,j,.17,.5);
        }else if(kind==='chirp'){
          for(let j=0;j<3;j++){
            const pos=lerp(origin,at,clamp(go-j*.09)),tilt=angle(origin,at);
            part(3,pos.x,pos.y+(j-1)*24,133+go*87,46-j*8,tilt+.12*(j-1),show*(1-j*.21),1);
          }
          chips(1,8,99,20,d*51);
        }else{
          const X=x-t.side*54,Y=Math.max(97,y-9);
          part(2,X,Y,94,160,.04,show);
          for(let j=0;j<3;j++){
            const fall=phase(p,.18+j*.16,.63+j*.18),settle=phase(p,.78,1);
            if(dt<0)part(1,X,y+16-17*j-(1-fall*fall)*71,43-20*settle,31-14*settle,(1-fall)*1.6,show);
          }
        }break;
      }
    }
  }
  root.FrostRainPaint=Object.freeze({beats,objects,sky,support,motion,cast,aftermath});
})(typeof window==='undefined'?globalThis:window);
;
// fx/monster-glint.js
(function(root){
  'use strict';
  const preset={
    title:'怪物第五批 · 寸羽惊山',environment:'daylight',seed:141,
    team:['m017',{id:'m023',traits:{environment:{lastInstar:true,fed:true}}},'m032','m020','m011','m009'],
    enemyTeam:['m025',{id:'m030',traits:{environment:{mossInsects:true}}},'m046','m028','m024','m034']
  };
  // Water and an individual small insect are absent from the normal lineup.
  const supplement={
    title:'第五批条件战 · 截雾回涌',environment:'daylight',seed:2,
    team:['m032','m030','m011','m025','m023','m024'],
    enemyTeam:['m037','m008','m009',{id:'m020',traits:{smallInsect:true}},'m028','m034']
  };
  const forms={
    m009:[176,0,'mist','#5bf3e5'],m011:[161,0,'mist','#cf93ff'],
    m017:[175,0,'steel','#ff6c36'],m020:[181,0,'rook','#b2ceff'],
    m023:[155,0,'silk','#81ffcf'],m024:[157,0,'rime','#ff9a6f'],
    m025:[159,0,'mirror','#639fff'],m028:[179,0,'rock','#ffbf40'],
    m030:[157,0,'thorn','#ffcc75'],m032:[163,0,'silk','#ff4169'],
    m034:[158,23,'paper','#bda2ff'],m046:[162,0,'lantern','#ffe1a3']
  };
  const labels={illusion:'幻手',absorbWater:'截雾',waterSeal:'封水',physicalWeak:'薄铁',pits:'啄坑',
    suck:'吮缝',cold:'失温',cocoon:'结茧',quiet:'掩声',egg:'斑卵',redShell:'红壳',moss:'湿苔'};
  const designs={
    'm009-s1':['gallery','受术者两侧的视野','长凳下亮起一道青褶，远处先举起一只手，近处跟着立起两排，最后一只从眼前掠过。'],
    'm011-s1':['lashes','外睫与花心','细睫从露珠下面兜起，水珠悬到睫尖，逆着弧面一粒粒滑回花心。'],
    'm011-s2':['drought','对方周围的湿空气','风忽然倒抽，悬在对方身边的水滴被拉成尖梭。水汽退出的地方，一茎干草打了个死结。'],
    'm011-s3':['flytrap','实际离场的小虫','两列长睫拢成窄缝，花口迎着小虫合住，再颤一下，最后一滴露才落下。'],
    'm017-s1':['porters','护甲搭接处','蚁列分两股攀上甲缝，相向一扳。剥下来的甲片顺着蚁背逐级传走。'],
    'm017-s2':['assay','薄铁背面','大颚从两面轻叩，贴着薄铁走过一线橙光，在最薄的地方透出来。'],
    'm020-s1':['stiletto','白关节下的针尖','膝节收成锐角，针足突然撑直。只见瓷白一闪，针已经缩回了暗处。'],
    'm020-s2':['wick','蜡痕与口器','伏低掠过，四足并排刮出四条干痕，若有蜡油，最后一滴才被挑起。'],
    'm020-s4':['midnight','目标两侧的白节','两根白节从相反方向逼近子夜，合缝时冷光竖起，碎晶停在半空，余力才把它们震落。'],
    'm023-s1':['filature','丝口与实际受丝者','桑叶折进嘴里，丝头先垂再绷紧。春青缝合，霜丝锁足，灰丝截断回暖。'],
    'm024-s1':['velvet','贴附处的暖层','红足一节接一节按下，暖色退到足尖，白绒迎风倒伏。第三层失温骤然凝成冰花。'],
    'm025-s2':['undertow','来水留下的靛痕','深蓝先沉入石缝，水皮朝低处收紧，一道向内倒卷的高浪从对面湿痕下翻起。'],
    'm025-s3':['carpet','湿苔所在格','石隙渗出暗蓝，银白苔片从缝里铺开。最后那层水膜薄得能照见上面的亮边。'],
    'm028-s1':['mallet','头甲前沿','虫足咬住骨缝，额甲掀高，垂直落下一记。重屑贴地跳，薄片越过甲背。'],
    'm028-s2':['resonate','连续承重的骨梁','两记短叩，梁上的细屑先后跳起。第三声长震抵达脚下，整条骨梁自内透亮，震出白浪。'],
    'm030-s1':['quarry','短喙接触的凹点','翅尖急收，短喙点进石面，崩屑只朝喙背一侧落。旧坑叠满后再啄，厚片才会剥离。'],
    'm030-s3':['glean','附着物下缘','雀翼向后拍，短喙紧贴苔面从下往上撬，转身时尾羽才扫过去。'],
    'm032-s1':['stitch','伤缘与针口','身躯弓成一弯，银针沿旧缝扎下，背线随后绷紧，饱吸后整段脱落。'],
    'm032-s2':['reversal','受术者的愈合处','两枚逆瓣在伤缘错向扣住。此刻只留下暗红缝线，等治疗真正到来才有赤露倒流。'],
    'm034-s1':['dust','翅下与发声处','银翅一错，最轻的粉先贴住口边，重鳞顺风压下，原本外散的声纹忽然短了一截。'],
    'm034-s3':['damper','两阵上空的绞缆','三股长缆从远到近绷起。细浪从螟翅传到两端，回波相遇，整片林岸只剩簌簌落粉。'],
    'm046-s1':['sandbill','喙尖下方的浮沙','低身刹步，短喙斜切进沙皮，一扇金砂贴脸上扬，粗砾很快回到地面。'],
    'm046-s2':['brood','亲鸟身侧的卵位','羽尖合成避风处，一枚斑卵露出。等它自己裂开，暖羽才依次覆上同伴的肩背。']
  };
  // Selection and resolution may differ. Use the same rule for the chapter title and the animation.
  function recipient(skill,records,selected,actor){
    const own=e=>e.src===actor;
    if(skill==='m011-s3')return records.find(e=>e.kind==='leave')?.src;
    if(skill==='m011-s2')return records.find(e=>own(e)&&['damage','miss','status'].includes(e.kind))?.target??selected;
    if(skill==='m023-s1')return records.find(e=>own(e)&&['heal','heal-blocked','status','immune'].includes(e.kind))?.target??selected;
    return selected;
  }
  root.FrostMonsterGlint=Object.freeze({preset,supplement,forms,labels,designs,recipient});
})(typeof window==='undefined'?globalThis:window);
;
// fx/monster-glint-paint.js
(function(root){
  'use strict';
  const {sin,cos,PI}=Math,clamp=t=>Math.min(1,Math.max(0,t)),mix=(a,b,q)=>a+(b-a)*q;
  const beats={m009:.46,m011:.69,m017:1.19,m020:.62,m023:.66,m024:.85,m025:.49,m028:.76,m030:1.24,m032:.71,m034:1.58,m046:.88};
  const center=o=>({x:o.bx,y:o.by-o.height*.43});
  const arc=(a,b,bow,side=0)=>q=>({x:mix(a.x,b.x,q)+sin(q*PI)*side,y:mix(a.y,b.y,q)+sin(q*PI)*bow});
  // Sample both sides of a tapered stroke, with the highlight on one edge only.
  function stroke(c,path,width,ink,alpha){
    if(alpha<.005||width<.15)return;
    const near=[],far=[];
    for(let i=0;i<=28;i++){
      const t=i/28,{x,y}=path(t),a=path(t-.003),b=path(t+.003);
      const normal=Math.atan2(b.y-a.y,b.x-a.x)+PI*.5,w=width*(.035+.47*sin(PI*t));
      near.push([x+cos(normal)*w,y+sin(normal)*w]);far.push([x-cos(normal)*w,y-sin(normal)*w]);
    }
    c.save();c.globalAlpha*=clamp(alpha);c.fillStyle=ink;
    c.beginPath();for(const point of near.concat(far.reverse()))c.lineTo(...point);c.closePath();c.fill();
    c.strokeStyle='#fff6d8db';c.lineWidth=Math.min(width*.3,1.25);
    c.beginPath();for(const point of near)c.lineTo(...point);c.stroke();c.restore();
  }
  function sky({c,grad,light,noise,clock,reduced}){
    c.fillStyle=grad(120,0,337,760,['#14353383','#20322f49','#171830b8']);c.fillRect(0,0,1280,720);
    light(489,-62,687,505,'#ffbd65',.49);light(986,406,532,353,'#30e4d4',.14);
    for(let i=0;i<7;i++){
      const X=480+(i-3)*78+sin(i*83+clock*.00014)*14;
      c.fillStyle=grad(X,0,X+237,537,['#ffefa72e','#ffeb9a0e','#fff1bd00']);
      c.beginPath();c.moveTo(X,0);c.lineTo(X+noise(9+i)*76+9,0);c.lineTo(X+418,610);c.lineTo(X+166,610);c.fill();
    }
    // Sunlit floating motes have two different depths and drift speeds.
    if(!reduced)for(let i=0;i<53;i++){
      const z=noise(i+35),x=noise(i+271)*1340-30+sin(i*7+clock*.0006)*21,y=710-(noise(i+77)*710+clock*(.005+.018*z))%730;
      c.fillStyle=z>.45?'#ffe5a68c':'#c8fffa84';
      c.fillRect(x,y,1+z*2.4,1+z*1.5);
      if(z>.87)light(x,y,10,10,'#ffc769',.35);
    }
  }
  function support({o,c,grad,light,accent,u,clock}){
    const d=o.side,k=o.i,n=sin(k*79+d)*7;
    light(7,8,106,15,'#080f18',.96,'source-over');
    if(o.lift>8){
      for(let j=0;j<4;j++){
        const x=-63+j*28+cos(j+clock*.0015)*6;
        c.fillStyle=grad(x,0,x+39,0,[accent+'00',accent+'89',accent+'00']);c.fillRect(x,3+sin(j*5)*4,39,1.3);
      }
      return;
    }
    const face=(p,fill)=>{c.fillStyle=fill;c.beginPath();for(const pt of p)c.lineTo(...pt);c.closePath();c.fill();};
    // A broken shelf in perspective. Only the small, bevelled inlay carries team colour.
    const top=[[-74+n,-4],[-43,-11],[27+n,-12],[66,-7],[78-n,0],[55,7],[9,6],[-3,9],[-61-n,6]];
    for(let i=4;i<9;i++){
      const a=top[i],b=top[(i+1)%top.length];
      face([a,b,[b[0]*.93,b[1]+8],[a[0]*.93,a[1]+8]],grad(a[0],a[1],b[0],b[1]+8,
        i%2?['#735a41','#302e36','#10212b']:['#607370','#263843','#081425']));
    }
    face(top,grad(-53,-18,28,12,['#827954','#b7a378','#5c756c','#384755']));
    face([[-47,-8],[18+n,-10],[-6,6]],'#fffcc41c');
    face([[-29,8],[-8,9],[-13,12],[-36,11]],accent);
    face([[8,6],[55,7],[73-n,1],[48,8]],'#ffdda1bd');
    face([[n-4,-4],[n+11,-8],[n+2,-3],[n+17,6]],'#1c273226');
    light(0,0,86,10,o.color,.13+.28*u);
    light(-45,5,31,5,'#ffdf9e',.39);
  }
  function motion({a,t,kind,close,charge,flash,dir:d,rush,p,r,phase,pulse}){
    const lean=charge*d,returning=phase(r,.16,.94);
    switch(kind){
      case 'gallery':a.by+=charge*8;a.rot-=lean*.06;break;
      case 'lashes':a.rot+=lean*.11;a.by+=charge*10-flash*7;break;
      case 'drought':a.bx-=lean*22;a.rot-=lean*.19;break;
      case 'flytrap':
        if(t!==a)close(85,28,-.16,phase(p,.48,1)*(1-returning));
        a.rot+=d*flash*.15;break;
      case 'porters':case 'assay':a.bx+=d*(21*rush-10*charge);a.rot-=lean*.13;break;
      case 'stiletto':close(91,42,.05,phase(p,.4,.975)*(1-phase(r,.06,.72)));a.rot-=lean*.23;break;
      case 'wick':close(75,12,.16);a.by+=8*flash;break;
      case 'midnight':a.by+=10*charge-17*flash;break;
      case 'filature':a.rot-=lean*.15;a.bx+=d*16*rush;break;
      case 'velvet':a.rot-=lean*.14;a.bx+=d*rush*25;break;
      case 'undertow':a.by+=12*charge-10*flash;break;
      case 'carpet':a.rot+=d*.12*rush;break;
      case 'mallet':close(74,21,.23);a.by-=charge*28;a.rot-=lean*.31;break;
      case 'resonate':{
        const tap=pulse(p,.16,.29,.42)+pulse(p,.42,.55,.65),high=pulse(p,.56,.82,1);
        a.by+=tap*9-high*29+8*flash;a.rot+=d*(.12*tap-.38*high+.16*flash);break;
      }
      case 'quarry':case 'glean':case 'sandbill':{
        const forage=kind==='glean';
        if(t!==a)close(forage?93:73,forage?72:kind==='sandbill'?14:44,.22,phase(p,.32,1)*(1-returning));
        a.rot+=d*(flash*.13-charge*.17);
        if(forage)a.by-=60*pulse(r,.07,.34,.87);break;
      }
      case 'stitch':close(92,4,-.08);a.rot+=.19*lean;break;
      case 'reversal':a.rot-=lean*.17;a.by-=13*charge;break;
      case 'dust':a.by-=26*rush;a.bx-=lean*24;a.rot-=lean*.28;break;
      case 'damper':a.by-=Math.min(48,a.cy*.28)*rush;a.rot+=lean*.15;break;
      case 'brood':a.by+=11*charge;a.bx-=d*16*rush;a.rot+=lean*.14;break;
    }
  }
  // Read actual creation, breakage and expiry events. Seeking backwards rebuilds the same object list.
  function objects(timeline,time,points,gridX,gridY,done,act){
    if(done)return [];
    const map=new Map();
    for(const {event:e,time:at} of timeline.events){
      if(at>time)break;
      if(e.object&&['moss','redShell','egg'].includes(e.kind)){
        const owner=points.get(e.owner),d=owner.side,egg=e.kind==='egg';
        const solo=owner.depth===1.42;
        const x=egg?(solo?owner.x:gridX(e.x,e.y))+64*d:gridX(e.x,e.y),y=egg?(solo?owner.y:gridY(e.y))-4:gridY(e.y);
        map.set(e.uid,{u:e,object:true,kind:e.kind,x,y,side:d,bx:x,by:y,height:egg?54:23,cy:y-(egg?24:9),
          hp:e.hp,born:at,age:time-at,color:owner.color});
      }
      const o=map.get(e.target);
      if(!o)continue;
      if(e.kind==='object-damage'){o.hp-=e.damage;o.strike=at;}
      if(o.hp<=0||e.kind==='object-end'){o.end??=at;o.reason=e.reason||'broken';}
    }
    const items=[...map.values()].filter(o=>o.end==null||time-o.end<550||act?.targets.includes(o.u.uid));
    for(const o of items)points.set(o.u.uid,o);
    return items;
  }
  function floor({props,c,put,light,fields,clock,time,phase,reduced}){
    for(const o of props){
      const {x,y,end,kind,age}=o,alpha=end==null?1:1-phase(time-end,0,380);
      if(kind==='moss'){
        const growth=phase(age,-140,280);
        for(let i=-1;i<=1;i++)put('m0251',x+45*i*growth,y+2,87*growth,26+i*3,.08*i,.9*alpha,i<0?-1:1,.5,.87);
        light(x,y-5,103,18,'#609aff',alpha*.43);
      }else if(kind==='redShell'){
        for(let i=0;i<6;i++)put('m0172',x+(i-2.5)*23,y-8-Math.abs(sin(i*9))*9,26,19,i*2.4,.95*alpha);
      }
    }
    if([...fields.values()].some(v=>v.event.kind==='quiet')){
      for(const y of [91,312,525]){
        const line=q=>({x:60+q*1160,y:y+sin(PI*q)*41+sin(q*48-clock*.003)*3});
        stroke(c,line,3,'#d9afff',.44);
        for(let i=1;i<=8;i++){
          const pt=line((i+(reduced?0:.4*sin(clock*.001+i)))/9);
          put('m0342',pt.x,pt.y,22,12,sin(i+clock*.003)*.6,.58,i%2?1:-1);
        }
      }
    }
  }
  function aftermath({props,c,bench,points,recent,clock,time,put,light,burst,phase,pulse,out,done}){
    out.props=[];out.responses=[];
    if(done)return;
    for(const o of props){
      const {x,y,side:d,end,kind,age}=o;
      if(end==null)out.props.push({kind,uid:o.u.uid,x,y,hp:o.hp});
      if(kind!=='egg')continue;
      if(end==null){
        const rise=phase(age,-100,180),rock=o.strike==null?0:pulse(time-o.strike,0,52,246);
        light(x,y,43,10,'#201419',.8,'source-over');
        put('m0460',x,y,38,50*rise,d*(.12+.29*rock),1,d,.5,1);
        if(o.hp<o.u.maxHp)put('m0282',x,y-24,24,32,.15,.82,d);
      }else{
        const q=clamp((time-end)/515),fade=1-phase(q,.4,1),hatch=o.reason==='hatch';
        if(!fade)continue;
        out.responses.push({seq:o.u.seq,kind:hatch?'hatch':'broken',uid:o.u.uid});
        for(const j of [-1,1])put('m0461',x+j*(12+q*52),y-17-47*sin(q*PI),43,37,j*(q*2+.3),fade,j);
        if(hatch){
          light(x,y-42,145,182,'#ffbf61',.91*fade);
          for(const {event:e} of recent)if(e.kind==='shield'&&e.src===o.u.owner&&e.amount>0){
            const v=points.get(e.target);if(!v)continue;
            for(const j of [-1,1])put('m0462',v.bx+j*(51-26*q),v.by-42-56*q,58,94,j*(.78-.58*q),fade,j);
          }
        }else burst('m0461',x,y-26,22,216,43,q,283);
      }
    }
    for(const o of bench){
      if(!o.u.alive)continue;
      const s=o.u.status,d=o.side,{x,y}=center(o);
      if(s.illusion)for(const j of [-1,1])put('m0090',x+j*51,y+3*sin(clock*.005+j),32,62,j*.18,.56,j);
      if(s.absorbWater)put('m0111',x-d*48,y-17,21,33,.23*d,.92);
      if(s.physicalWeak)put('m0171',x-37*d,y,40,45,.16*d,.79);
      if(s.cocoon)put('m0232',x,y,111,143,-.24*d,.81,d);
      if(s.reverseHeal)put('m0322',x+44*d,y-17,43,51,.15*d,.98,d);
      if(s.freezeCooldown)put('m0201',x+52*d,y,19,84,0,.88);
      for(const [name,key] of [['suck','m0321'],['cold','m0243'],['pits','m0301']]){
        for(let j=0;j<(s[name]?.value||0);j++)put(key,x+(j-1)*14,y+26-(j%2)*5,14,16,.28*j,.91);
      }
    }
    for(const {event:e,time:at} of recent){
      const o=points.get(e.target),source=points.get(e.src),q=clamp((time-at)/505),fade=1-phase(q,.34,1);
      if(!o||!fade)continue;
      const {x,y}=center(o);
      let kind;
      if(e.reason==='reverseHeal'&&e.kind==='damage'){
        kind='reverseHeal';
        for(const j of [-1,1]){
          put(j<0?'m0323':'m0321',x+j*(17+47*q),y+j*66*q,35,48,j*.44,fade);
          stroke(c,arc({x,y},{x:x+j*74,y:y+j*81},-29*j),12,j<0?'#71ffec':'#fd315b',fade);
        }
        light(x,y,130,114,'#f22c5e',fade*.74);
      }else if(e.kind==='damage'&&e.indirect&&source?.u.id==='m046'){
        kind='blast';burst('m0461',x,y,8,103,34,q,167);
        light(x,y,123,102,'#ff8037',fade*.86);
      }else if(e.kind==='remove'&&e.status==='cold'&&recent.some(h=>h.event.target===e.target&&h.event.status==='antiheal'&&h.event.kind==='status'&&h.time===at)){
        kind='freeze';burst('m0243',x,y,14,133,38,q,208);put('m0243',x,y,77,98,.28,fade);
      }else if(e.kind==='remove'&&e.status==='suck'){
        kind='release';burst('m0321',x,y,8,94,32,q);
      }else if(e.kind==='remove'&&e.status==='absorbWater'&&e.reason==='used'){
        kind='absorb';put('m0111',x,y,58-45*q,83-71*q,0,fade);
      }else if(e.kind==='remove'&&e.status==='illusion'){
        kind='vanish';for(const j of [-1,1])put('m0093',x+j*(32+79*q),y-q*36,96,62,j*q,.72*fade,j);
      }else if(e.kind==='status'&&e.status==='taunt'&&source?.u.id==='m046'){
        kind='drag';put('m0462',source.bx-54*source.side,source.by-22,92,45,-.34*source.side,fade);
      }else if(e.kind==='status'&&e.status==='silence'&&source?.u.id==='m034'){
        kind='mute';put('m0341',x,y-6,101,69,.13,fade*.57);
      }
      if(kind)out.responses.push({seq:e.seq,kind,uid:e.target});
    }
  }
  function cast({front,c,a,t,kind,records,dir:d,color,p,r,dt,charge,flash,end,put,light,burst,has,
    missed,phase,pulse,lerp,angle,noise,reduced,out,gridX,gridY}){
    const id=a.u.id,from=center(a),to=center(t),go=phase(p,.33,1),rise=phase(p,.04,.58)*end;
    const q=clamp(dt/545),tail=1-phase(r,.16,.86),show=phase(p,.14,.84)*tail;
    const connected=records.some(e=>e.src===a.u.uid&&e.target===t.u.uid&&
      (e.kind==='damage'&&!e.indirect||e.kind==='object-damage'));
    const lost=missed(t),at={x:to.x-(lost?d*69:0),y:to.y-(lost?58:0)};
    const {x,y}=at,origin={x:from.x+d*a.height*.28,y:from.y-5};
    const part=(j,X,Y,w,h,turn=0,alpha=show,flip=d,ax=.5,ay=.5)=>put(id+j,X,Y,w,h,turn,alpha,flip,ax,ay);
    const chips=(j,n,span,size,bias=0,gravity=228)=>{
      if(dt>=0&&connected){burst(id+j,x,y,n,span,size,q,gravity,bias);out.fragments=true;}
    };
    const removed=(...keys)=>records.some(e=>e.target===t.u.uid&&e.kind==='remove'&&keys.includes(e.status));
    const sparks=(point,n,ink,size,timing)=>{
      if(reduced)return;
      c.save();c.globalCompositeOperation='lighter';
      for(let i=0;i<n;i++){
        const v=timing(i),z=noise(i*91),pos=point(i,v,z);
        c.globalAlpha=clamp(show*(1-v*v)*(.4+.6*z));c.fillStyle=ink;
        c.beginPath();c.ellipse(pos.x,pos.y,size*(.7+z),size*.46,i+v*4,0,2*PI);c.fill();
      }
      c.restore();
    };
    if(!front){
      light(from.x,from.y,124,123,color,charge*.56);
      if(connected&&dt>=0)light(x,y,154,129,color,flash*.77);
    }else{
      out.result=lost?'miss':t.object?'object':connected?'hit':'support';
      out.receiver=t.u.uid;out.origin=origin;out.destination=at;
    }
    switch(kind){
      case 'gallery':{
        if(!front){
          part(1,from.x,from.y-22*charge,168,121,-.16*d,rise);
          light(x,y,198,165,'#42ffe0',.58*show);
        }
        for(let i=0;i<(front?3:5);i++){
          const j=i-(front?1:2),u=phase(p,.15+.08*i+(front?.23:0),.65+i*.08);
          const X=x+j*(front?89:55)+sin(i*9)*14+(1-u)*47*d;
          const H=(front?137:173)*(1-.1*Math.abs(j))*u;
          const Y=t.by+(front?15:-16)-H*.48+q*19;
          part(0,X,Y,H*.56,H,.18*j+.28*(1-u)*d,(front?.68:.89)*tail*u,j<0?-1:1);
          if(front)part(3,X,Y+H*.34,91,68,.29*j,.55*show);
        }
        if(front&&dt>=0&&has('illusion'))burst(id+2,x,y,15,167,22,q,263);
        break;
      }
      case 'lashes':case 'drought':case 'flytrap':{
        const closed=kind==='flytrap',dry=kind==='drought',base=closed&&t!==a?at:from;
        if(!front){
          part(3,base.x,base.y,147+36*charge,139,.16*d,rise);
          light(base.x,base.y,153,138,'#c488ff',show*.53);
          if(dry)light(x,y,157,182,'#ffad44',go*tail*.58);
        }
        if(closed&&t===a)break;
        if(!dry){
          const sign=front?1:-1;
          for(let j=-1;j<=1;j++){
            const opening=closed?1-phase(p,.66,1):1-go*.67;
            const X=base.x+j*43,Y=base.y+sign*(15+opening*57);
            part(0,X,Y,100,68,sign*(.35*j+.55*opening)+(front?PI:0),show*.87,sign);
          }
          if(closed){
            if(front&&dt>=0)burst(id+1,x,y,9,96,20,q,221);
            break;
          }
        }
        if(!front)break;
        for(let i=0;i<(reduced?4:13);i++){
          const start=dry?{x:x+cos(i*4)*104,y:y+sin(i*4)*87}:{x:base.x+cos(i*4)*113,y:base.y-82+sin(i*4)*64};
          const path=arc(start,from,-Math.min(84,from.y*.49)*sin(i*7),27*cos(i*3));
          const v=phase(p,.19+noise(i)*.35,.94+noise(i)*.06);
          const pos=path(v),tilt=angle(path(v-.02),pos);
          stroke(c,s=>path(v-.21*v*(1-s)),3.8,'#86eaff',show*.62);
          part(1,pos.x,pos.y,11+noise(i)*9,20+sin(v*PI)*23,tilt+PI/2,show,1);
        }
        if(dry){
          part(2,x,y,126,143,d*(1-go)*.71,show*.88);
          chips(2,7,117,45,-d*31,132);
        }
        break;
      }
      case 'porters':case 'assay':{
        const strip=kind==='porters',lift=strip&&removed('shield','defUp','spDefUp');
        const hand=front?1:-1;
        const track=arc({x:a.x+d*34,y:a.y-13},{x:x+hand*26,y:y+hand*26},hand*42);
        for(let i=0;i<(reduced?4:9);i++){
          const u=clamp(go*1.29-i*.104),pos=track(u),tilt=angle(track(u-.01),pos);
          part(0,pos.x,pos.y,39-i,27-i*.7,tilt,show*(1-i*.056),1);
        }
        if(!front){
          light(x,y,118,126,'#ff7729',.74*show);
          part(1,x,y,112,128,-d*.13,show);
        }else{
          for(const j of [-1,1])part(3,x+j*(41+48*(1-go)),y,63,98,j*(.31+1.3*(1-go)),show,-j);
          if(strip&&dt>=0&&lift){
            const chip=track(1-phase(r,.01,.78));part(1,chip.x,chip.y,71,75,q*4,tail);out.stripped=true;
          }else if(!strip){
            const k=go*138-69;
            stroke(c,arc({x:x-72,y:y+k-13},{x:x+72,y:y+k+11},5),10,'#ff6a21',show);
            light(x,y+k,98,14,'#ffcf6e',show);
          }
        }
        break;
      }
      case 'stiletto':case 'wick':{
        const jab=kind==='stiletto',k=phase(p,.58,1)*(1-phase(r,.01,.43));
        if(!front){
          part(0,origin.x,origin.y-32,109,119,-d*(.43+.53*charge),rise);
          break;
        }
        if(jab){
          const tip=lerp({x:origin.x,y:origin.y-62},at,k);
          const knee={x:origin.x-21*d,y:origin.y-72+24*k};
          stroke(c,arc(knee,tip,-4),10,'#daeaff',show);
          part(0,tip.x-49*d,tip.y-37,119,101,-.12*d,show);
          light(tip.x,tip.y,85,21,'#a7ddff',flash*.87);
          chips(3,11,118,32,93*d,189);
        }else{
          for(let j=0;j<4;j++){
            const h=y+(j-1.5)*14;
            stroke(c,arc({x:x-74*d,y:h-16},{x:x+d*(144*go-74),y:h+12},4),6,'#e2bf86',show);
          }
          if(dt>=0&&removed('wax','oil','burn')){
            const drop=arc(at,from,-61)(phase(r,0,.71));part(2,drop.x,drop.y,32,43,r,tail);
          }
        }
        break;
      }
      case 'midnight':{
        const h=Math.min(196,y+35),X=x,Y=y+59,lock=phase(p,.47,.99);
        if(!front){
          for(const j of [-1,1]){
            part(1,X,Y,39,h,j*(1-lock)*1.36,show,j,.5,.96);
            light(X+j*19,Y-h*.51,68,151,'#97b2ff',show*.63);
          }
          part(0,from.x,from.y,126,122,d*.24,rise);
        }else{
          const settle=phase(r,.29,.79),fall=settle*settle;
          for(let j=0;j<13;j++){
            const az=j*2.4,rad=74+39*noise(j);
            part(3,X+cos(az)*rad,y+sin(az)*rad*.8+fall*107,11+noise(j)*14,33,az+go*1.1+fall*2,show);
          }
          if(has('freezeCooldown')){
            stroke(c,arc({x:X,y:Y+15},{x:X,y:Y-h-12},0),10+flash*11,'#d9f2ff',flash);
            light(X,y,44,179,'#daefff',flash);
          }
        }
        break;
      }
      case 'filature':{
        const frost=has('root'),ash=has('antiheal'),blocked=records.some(e=>e.kind==='heal-blocked'&&e.src===a.u.uid);
        const dye=frost?'#a7cbff':ash?'#a395a8':'#6dffb9';
        const target={x,y:frost?t.by-18:y};
        if(!front){
          part(0,origin.x,origin.y,97,79,d*(.29+go*.44),rise);
          light(x,target.y,156,147,dye,show*(blocked?.16:.57));
        }
        for(let i=0;i<3;i++){
          const j=i-1,bow=(front?1:-1)*(65-54*go)+j*26;
          const thread=arc(origin,target,bow);
          const path=s=>{
            const u=s*go,pos=thread(u);
            return {x:pos.x,y:pos.y+sin(u*PI)*sin(u*13-5*p+3*r)*13};
          };
          stroke(c,path,i===1?6:2.8,dye,show*.84);
          if(front&&i===1){const tip=path(1);part(1,tip.x,tip.y,81,43,angle(path(.96),tip),show,1);}
          if(!front||!blocked){
            const sign=front?1:-1;
            stroke(c,arc({x:x-76,y:target.y+j*25-22},{x:x+76,y:target.y+j*25+22},sign*28),8,dye,show*go);
          }
        }
        if(front&&dt>=0&&!blocked)burst(id+(frost?3:0),x,target.y,10,116,32,q,ash?198:85);
        break;
      }
      case 'velvet':{
        if(!front){
          part(2,origin.x,origin.y,135,83,.23*d,rise);
          light(x,y,120,136,'#91d5ff',.6*show);
        }
        for(let j=-1;j<=1;j++){
          const tip={x:x+d*16*j,y:y+27*j};
          const u=phase(p,.28+(j+1)*.13,1)*(1-phase(r,.11,.76));
          const line=arc(origin,tip,(front?37:-39)+j*29);
          if(!front)stroke(c,s=>line(s*u),10,'#be3850',show);
          else{
            const pos=line(u);
            part(0,pos.x,pos.y,65,46,angle(line(u-.02),pos),show,1,.82,.5);
            if(removed('warm','fireUp')&&dt>=0){
              const bead=line(1-phase(r,.03,.67));part(1,bead.x,bead.y,28,29,q,tail);
            }
          }
        }
        if(front)chips(2,11,109,32,-17*d,122);
        break;
      }
      case 'undertow':case 'carpet':{
        const wave=kind==='undertow',moss=records.find(e=>e.kind==='moss'&&e.owner===a.u.uid);
        const X=wave?x:moss?gridX(moss.x,moss.y):a.x,Y=wave?t.y:moss?gridY(moss.y):a.y;
        if(!front){
          part(1,from.x,from.y,153,79,d*.07,rise);
          light(X,Y-9,191,36,'#5996ff',.84*show);
          put('wash',X,Y-4,280*go,44,.01,show,d);
        }
        if(wave){
          if(lost){if(front)part(3,x,y,112,57,d*.26,show);break;}
          const h=phase(p,.71,1)*(1-phase(r,.19,.72)),side=front?1:-1;
          const tall=Math.min(Y-6,front?133:265);
          if(front||!reduced)part(0,X+side*51*d,Y+7,front?173:254,tall*h,side*d*(.09+.27*q),show,side*d,.5,.99);
          if(front&&connected&&dt>=0){
            burst(id+3,X,Y-61,19,194,51,q,315,32*d);burst(id+2,X,Y-11,9,129,34,q,228);
          }
        }else if(moss){
          for(let j=0;j<5;j++){
            const k=phase(p,.31+j*.091,.63+j*.091),left=X+(j-2)*32*d;
            const turn=(1-k)*.47*d,fade=1-phase(r,.05,.61);
            part(front?1:2,left,Y-(front?5:15),62,(front?42:26)*k,turn,show*fade,j%2?1:-1,.5,.93);
          }
        }
        if(front)out.ground={x:X,y:Y};
        break;
      }
      case 'mallet':case 'resonate':{
        if(kind==='mallet'){
          if(!front)part(0,from.x+d*47,from.y-27*(1-go),93,76,.54*d*go,rise);
          else{
            part(1,x,y-54*(1-go),121,41,.41*d,show);chips(3,17,107,24,49*d,311);
          }
          break;
        }
        const heavy=connected||has('stun'),floor={x:t.x,y:t.y-4};
        if(!front){
          const line=arc({x:a.x,y:a.y-5},floor,26);
          for(const [i,beat] of [.29,.55,.995].entries()){
            const hit=pulse(p,beat-.12,beat,beat+.1)*tail,tip=line(phase(p,beat-.13,beat));
            const z=clamp((p-beat+.07)/.32);
            part(0,a.x+d*39,a.y-48+32*hit,86,65,.15*d,hit);
            if(i===2||!reduced){
              stroke(c,s=>line(s*phase(p,beat-.2,beat)),i===2?13:4,'#ed9d32',hit);
              part(1,tip.x,tip.y,166,26+hit*15,.1*d,hit);
              if(i<2)burst(id+3,a.x,a.y-12,7,71,19,z,99);
            }
          }
          if(heavy){
            light(x,t.y-47,177,141,color,show*.72);
            for(let j=-2;j<=2;j++){
              const h=phase(p,.72+.049*Math.abs(j),1),w=1-.19*Math.abs(j);
              part(2,x+j*49,t.y+7,91,Math.min(t.y,223)*w*h,j*.21,show,j>0?1:-1,.5,.99);
            }
          }
        }else{
          part(0,a.x+42*d,a.y-32,86,66,.26*d,rise);
          if(heavy){
            part(2,x,t.y-9,188,82*go,-.1*d,tail*go);
            if(dt>=0)burst(id+3,x,t.y-45,23,190,36,q,361);
          }else if(!lost)part(1,x,t.y-14,133,27,-.06,show);
          out.resonance=heavy?'fracture':lost?'miss':'slow';
        }
        break;
      }
      case 'quarry':case 'glean':case 'sandbill':{
        const sand=kind==='sandbill',feed=kind==='glean';
        if(!front){
          part(sand?2:0,from.x-d*54,from.y-12,110,84,-d*(.19+.54*charge),rise);
          if(feed)part(2,x,y,95,69,-d*.1,show);
          break;
        }
        if(sand){
          const h=phase(p,.64,1)*(1-phase(r,.12,.75));
          part(3,x+d*(27+q*46),y+43,178,h*131,d*(-.17+.51*q),show,d,.42,.88);
          if(connected&&dt>=0)sparks((i,v,z)=>({x:x+d*v*(57+z*137),y:y-189*v*(.43+noise(i+7))+v*v*294}),
            37,'#ffbc5d',3.4,i=>clamp(q*(1+noise(i+1)*.41)));
          chips(2,5,96,46,-73*d,138);
        }else{
          part(3,x-33*d,y-(1-go)*57,122,54,d*.35,show);
          if(feed){
            const taken=records.some(e=>e.kind==='remove'&&['cleanse','dispel'].includes(e.reason)&&e.target===t.u.uid);
            if(taken&&dt>=0){
              const b=arc(at,origin,-45)(phase(r,0,.45));
              part(2,b.x,b.y,41,32,q*4,tail);out.plucked=true;
            }
          }else{
            const broken=removed('pits');
            chips(1,broken?23:9,broken?159:116,broken?51:26,-d*83,293);
          }
        }break;
      }
      case 'stitch':{
        const reach=phase(p,.39,1)*(1-phase(r,.09,.68)),tip=lerp(origin,at,reach);
        if(!front){
          stroke(c,arc({x:from.x-d*52,y:from.y+16},tip,-79),19,'#b3234d',show);
          light(tip.x,tip.y,86,51,'#f33b77',show*.53);
        }else{
          part(0,tip.x,tip.y,154,68,angle(origin,at),show,1,.88,.45);
          if(connected&&dt>=0){
            const pos=arc(at,from,-31)(phase(r,0,.58));part(1,pos.x,pos.y,22,31,q*2,tail);
          }
        }break;
      }
      case 'reversal':{
        const sign=front?1:-1;
        if(!front)light(x,y,118,148,'#ff325b',.7*show);
        part(2,x+sign*(83-62*go),y,98,146,sign*(1-go)*1.8,show,sign);
        if(front){
          for(let i=-2;i<=2;i++){
            const offset=i*23;
            stroke(c,arc({x:x-28,y:y+offset+14},{x:x+34,y:y+offset-8},8*(1-go)),6,'#db2e56',show);
          }
        }break;
      }
      case 'dust':{
        if(!front){
          for(const j of [-1,1])part(2,from.x,from.y,112,92,j*(.67+charge*.83),rise,j,.16,.6);
          part(1,x,y,211,149,-.26*d,.58*show);
        }else{
          for(let i=0;i<(reduced?5:22);i++){
            const off=sin(i*47.8),v=clamp(go*1.22-i*.023);
            const path=arc(origin,{x:x+off*41,y:y+noise(i)*54-35},85*off);
            const pos=path(v),large=i%6===0;
            part(large?1:2,pos.x,pos.y+q*q*93,large?112:21,large?76:15,off*4+q*3,show*(large?.42:.93));
          }
          chips(2,15,106,32,73*d,148);
        }break;
      }
      case 'damper':{
        if(!front){
          part(0,from.x,from.y-42*charge,158,122,.21*d,rise);
          light(640,271,639,427,color,.21*show);
        }
        for(let i=0;i<3;i++){
          if((i===2)!==front)continue;
          const z=phase(p,.09+i*.12,.81+i*.09),Y=91+i*217;
          const cable=s=>({x:60+1160*s,y:Y+sin(s*PI)*(41+120*(1-z))+
            sin(PI*s)*sin(32*s-18*p+11*r)*(51-41*z)*tail});
          stroke(c,cable,i*2+6,'#8665be',show);
          for(const j of [0,1]){
            const pos=cable(.5+(j-.5)*z);
            part(3,pos.x,pos.y,157,26,.056*(j?1:-1),show,j?1:-1);
          }
          for(let j=0;j<(reduced?4:11);j++){
            const pos=cable((j+.5)/(reduced?4:11)),stride=sin(j*8+i);
            part(j%4?2:0,pos.x,pos.y+stride*(1-z)*72+q*q*84,40+i*13,22+i*12,stride*1.5+q,show*.87,j%2?1:-1);
          }
        }break;
      }
      case 'brood':{
        const egg=records.find(e=>e.kind==='egg'&&e.owner===a.u.uid);
        if(!egg)break;
        const X=a.x+64*d,Y=a.y-4,open=phase(r,.06,.66);
        if(!front){
          light(X,Y-24,129,107,'#ffc05b',.84*show);
          if(dt<0)part(0,X,Y,39,50*go,.11*d,show,d,.5,1);
        }
        const j=front?1:-1;
        for(let i=0;i<4;i++){
          const v=i/3;
          part(2,X+j*(18+v*34+open*46),Y-4,41,87+v*37,j*(.37+v*.72+open*.67),show,j,.5,.96);
        }
        if(front)out.egg=egg.uid;
        break;
      }
    }
  }
  root.FrostGlintPaint=Object.freeze({beats,objects,sky,support,floor,motion,aftermath,cast});
})(typeof window==='undefined'?globalThis:window);
;
// fx/monster-tide.js
(function(root){
  'use strict';
  const preset = Object.freeze({
    title:'怪物第一批 · 山海压境', environment:'daylight', seed:17,
    team:['m004','m021','m043','m054','m056','m018'],
    enemyTeam:['m060','m019','m005','m016','m038','m015']
  });
  // Width at the middle rank, natural suspension, material response, rim light.
  const night=root.FrostMonsterNight,estuary=root.FrostMonsterEstuary,rain=root.FrostMonsterRain,glint=root.FrostMonsterGlint;
  const forms={
    ...night?.forms,...estuary?.forms,...rain?.forms,...glint?.forms,
    m004:[158,18,'rook','#a4e6ff'], m005:[150,15,'paper','#f1b976'],
    m015:[156,0,'thorn','#76f7b5'], m016:[153,7,'silk','#fbd698'],
    m018:[187,0,'peak','#ffb553'], m019:[160,19,'rime','#79d3ff'],
    m021:[180,0,'rock','#92e8c6'], m038:[151,0,'mirror','#ffbde3'],
    m043:[142,0,'lantern','#ff864b'], m054:[158,0,'steel','#cc8aff'],
    m056:[180,0,'mist','#9edfff'], m060:[192,0,'wyrm','#b9ed98']
  };
  const labels={...root.FrostMonsterCombat?.labels,...night?.labels,nextAttack:'借势',counterBoost:'蓄反',reduction:'减伤',areaGuard:'护阵',
    wax:'烛泪',mirror:'开镜',specialWeaken:'留白',extinguished:'熄火',silk:'丝结',closedLeaf:'合叶',
    rain:'雨幕',fog:'云雾',bridge:'蟒桥',web:'静网',step:'假阶','field-end':'散场'};
  const designs={
    ...night?.designs,...estuary?.designs,...rain?.designs,...glint?.designs,
    'm004-s1':['swoop','翼下','翼尖压低贴着同路掠过，黑羽脱离气流后才回旋。'],
    'm004-s2':['beak','喙尖','弯喙挑起目标甲缘，实际剥下的鳞片逆飞回胸前。'],
    'm005-s1':['flock','群落','前锋掩眼，纸翅分两路乱飞，在背后重新汇合。'],
    'm005-s2':['ink','目标表面','墨胶沿纸边被蚕食，留白处纸屑飘落。'],
    'm015-s1':['kick','后蹄','前足撑地，后蹄蹬开一弧碎叶，脚跟先收。'],
    'm015-s2':['branch','树荫','枝影接上斜面，蹄下叶片逐级翻转，位移成功才借势。'],
    'm015-s3':['pin','敌影','蹄先压住影子的交叉点，泥土从分趾间裂开。'],
    'm016-s1':['web','风口','斜风先把网面兜起，再向两侧拉直，风口失声。'],
    'm016-s2':['silk','丝端','粘丝悬垂后绷直，丝结逐层收紧，缠足时才合茧。'],
    'm018-s1':['plough','肩甲','沉肩拱动岩层，前缘先顶起，土浪追着断石滚过。'],
    'm018-s2':['quake','落脚面','趾垫落地，敌阵承重点同时透出热隙，浮空者脚下无裂。'],
    'm019-s1':['fin','翼刃','翻出冷亮翼面，掠线切开一层凝露。'],
    'm019-s2':['rake','腹齿','倒齿紧贴目标擦过，风带被扯成数股向后拖曳。'],
    'm021-s1':['pincer','螯口','两片重钳逆向闭合，钳根一顿才松开。'],
    'm021-s2':['shelter','甲背','松碎石从两侧翻进甲缝，末块岩板扣紧。'],
    'm021-s4':['step','敌侧地面','碎石从崖下拼出一道假阶，悬在断口的砂最后坠落。'],
    'm038-s1':['prism','叶尖','先接天光，再由叶面折转一束偏色光楔。'],
    'm038-s2':['mirror','叶心','背侧叶片先翻起，水银反光横掠过镜叶。'],
    'm038-s3':['bloom','根部','水花上托，外瓣合拢成盏，承接回落的水珠。'],
    'm043-s1':['ember','头芯','纤维升温，火绒弧飞，燃屑受热上扬。'],
    'm043-s2':['wax','目标上空','蜡线因自重变细，泪滴加速落脚，摊开凝固。'],
    'm043-s3':['snuff','头芯','火头倒伏只剩一线灰烟，熄火后隐入暗面。'],
    'm054-s1':['hook','尾节','尾节逐段向前翻，末钩抢先扎落。'],
    'm054-s3':['brace','背甲','黑钩贴甲藏入低位，蓄反时尾节仍绷紧。'],
    'm054-s4':['venom','尾尖','钩尖悬毒，刺下后毒滴沿切向飞离。'],
    'm056-s1':['sweep','肩背','云背一卷，侧风压出一层低矮云墙。'],
    'm056-s2':['rain','高空','云底相接，近雨粗长，远雨细密，冷光落满两阵。'],
    'm056-s3':['fog','场地低处','薄雾沿地漫开，远排先隐，近处仍见足影。'],
    'm056-s4':['inhale','场地回流','两侧云气回流到背脊，最后一缕压进护盾。'],
    'm060-s1':['tail','蛇尾','尾根先转，末端弹出，石鳞带一线苔砂掠过。'],
    'm060-s2':['bridge','腹鳞','石鳞逐节咬合抬高，拱顶最后承重。'],
    'm060-s3':['heave','桥腹','长拱反弯崩落，失去支撑的目标与碎鳞分别落地。']
  };
  Object.assign(labels,estuary?.labels,rain?.labels,glint?.labels);
  // A mixed encounter still uses the original renderer for unsupported species.
  const owns=report=>report.units.length>0&&report.units.every(u=>forms[u.id]);
  function load(report,notify){
    const images=new Map(), pending=new Set(),failed=[];
    let disposed=false;
    function add(key,path){
      const img=new root.Image();
      images.set(key,img);pending.add(key);
      const settle=ok=>{
        if(disposed||!pending.delete(key))return;
        img.onload=img.onerror=null;
        if(!ok){images.delete(key);failed.push(path);}
        if(!pending.size){root.clearTimeout(timer);notify();}
      };
      img.onload=()=>settle(!!img.naturalWidth);img.onerror=()=>settle(false);
      img.src=path;
    }
    const timer=root.setTimeout(()=>{for(const k of [...pending])images.get(k).onerror();},15000);

    const allNight=report.units.every(u=>night?.forms[u.id]||estuary?.forms[u.id]||rain?.forms[u.id]||glint?.forms[u.id]);
    for(const k of allNight?['crest','wash']:['jade','amber','crest','wash'])add(k,'assets/battle/monster-tide/'+k+'.webp');
    for(const id of new Set(report.units.map(u=>u.id)))if(forms[id]){
      const prefix=glint?.forms[id]?'glint-':rain?.forms[id]?'rain-':estuary?.forms[id]?'estuary-':night?.forms[id]?'night-':'tide-';
      for(let i=0;i<4;i++)add(id+i,'content/monsters/'+id+'/effects/'+prefix+i+'.webp');
    }
    return {images,failed,get ready(){return !pending.size;},destroy(){
      disposed=true;root.clearTimeout(timer);for(const img of images.values())img.onload=img.onerror=null;
      images.clear();pending.clear();
    }};
  }
  root.FrostMonsterTide=Object.freeze({preset,forms,designs,labels,owns,load});
})(typeof window==='undefined'?globalThis:window);
;
// fx/monster-tide-paint.js
(function(root){
  'use strict';
  const {forms,designs,labels}=root.FrostMonsterTide;
  const night=root.FrostMonsterNight;
  const glint=root.FrostMonsterGlint,grove=root.FrostGlintPaint;
  const rain=root.FrostMonsterRain,marsh=root.FrostRainPaint;
  const estuary=root.FrostMonsterEstuary,river=root.FrostEstuaryPaint;
  const W=1280,H=720,PI=Math.PI,clamp=x=>Math.min(1,Math.max(0,x)),mix=(a,b,t)=>a+(b-a)*t;
  const smooth=t=>(t=clamp(t),t*t*(3-2*t));
  const phase=(x,a,b)=>smooth((x-a)/(b-a));
  const pulse=(x,a,b,c)=>phase(x,a,b)*(1-phase(x,b,c));
  const noise=i=>{const k=Math.sin(i*73.119+42.98)*17783;return k-Math.floor(k);};
  const lerp=(a,b,t)=>({x:mix(a.x,b.x,t),y:mix(a.y,b.y,t)});
  const distance=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
  const angle=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x);
  const hurt=e=>e.kind==='damage'&&(e.damage>0||e.absorbed>0);
  const positions=[107,291,475,805,989,1173];
  const gridX=(column,row)=>640+(positions[column]-640)*(.947+.0265*row);
  const gridY=row=>203+row*212;
  // Local origins for the beak, swarm, spinnerets, leaf and wick in the art frames.
  const outlets={m004:[.29,.62],m005:[.11,.46],m016:[.23,.39],m038:[.17,.59],m043:[.12,.72]};
  const groundHeavy=new Set(['quake','heave','plough','pin','saltStomp']);
  const surfaces=new WeakMap();
  // Keep at most one idle frame per sprite instance. Replays can be released as a unit.
  const idleTiles=new WeakMap();
  function surface(canvas){
    if(!surfaces.has(canvas)){
      const tile=canvas.ownerDocument.createElement('canvas');
      tile.width=tile.height=288;
      surfaces.set(canvas,tile.getContext('2d'));
    }
    return surfaces.get(canvas);
  }
  function draw({ctx:c,canvas,report,timeline,elapsed:time,status,art,reduced,sprites,portraits,draws,units}){
    const dpr=Math.min(1.5,Math.max(1,(canvas.clientWidth||W)*devicePixelRatio/W));
    const w=Math.round(W*dpr),h=Math.round(H*dpr);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    c.setTransform(w/W,0,0,h/H,0,0);
    const s=timeline.segments.find(x=>x.start<=time&&time<x.end);
    const act=s?.action,skill=act?.skill,design=designs[skill],kind=design?.[0];
    const local=s?time-s.start:0,hit=s?.track?.hitTime||340,dt=s?time-(s.start+hit):0,duration=s?.duration||1070;
    const p=clamp(local/hit),r=clamp(dt/(duration-hit)),charge=pulse(p,0,.56,1),end=1-phase(r,.46,1);
    const flash=pulse(dt,-32,0,224),after=phase(dt,0,435),clock=reduced?0:time;
    const fx=art.images,done=status==='finished';
    const tiny=grove&&units.some(u=>glint?.forms[u.id]);
    const tinyCast=tiny&&!!glint.designs[skill];
    const rainy=marsh&&units.some(u=>rain?.forms[u.id]);
    const records=s?.events.map(x=>x.event)||[],recent=[],fields=new Map(),moves=new Map(),steps=new Map();
    const out={skill:skill||null,kind:kind||null,local,hit,phase:!act?'idle':dt<0?'windup':dt<165?'contact':'recover',parts:[],castParts:[],contacts:[],fields:[]};
    const resolved=tinyCast?glint.recipient(skill,records,act.targets[0],act.src):null;
    let drawingCast=false;
    for(const row of timeline.events){
      if(row.time>time)break;
      const e=row.event;
      if(!done&&time-row.time<560)recent.push(row);
      if(e.kind==='move'){
        const previous=moves.get(e.target);
        moves.set(e.target,{...e,time:row.time,prior:previous?.time===row.time?previous.prior:previous?.x,priorY:previous?.time===row.time?previous.priorY:previous?.y});
      }
      if(['rain','fog','bridge','web','algae','waterway','warmLight','calm','quiet'].includes(e.kind))fields.set(e.uid,row);
      if(e.kind==='field-end')fields.delete(e.field);
      if(e.kind==='step')steps.set(e.uid,{...e,time:row.time});
      for(const [uid,step] of steps){
        if(e.kind==='state'&&e.src===step.owner&&row.time>step.time)step.turns--;
        if(step.turns<=0||e.kind==='death'&&e.src===step.owner||e.kind==='object-damage'&&e.target===uid||
          e.kind==='move'&&e.x===step.x&&e.y===step.y)steps.delete(uid);
      }
    }
    if(done){fields.clear();steps.clear();}
    out.fields=Array.from(fields.values(),x=>x.event.kind);
    const narrow=canvas.clientWidth>0&&canvas.clientWidth<620;
    const points=new Map(),nSide=side=>units.filter(u=>u.side===side).length;
    for(const u of units){
      const side=u.side==='ally'?1:-1,i=units.filter(x=>x.side===u.side).indexOf(u),row=i%3;
      const single=nSide(u.side)===1,base=side>0?(i<3?2:1):(i<3?3:4),move=moves.get(u.uid);
      const slide=move?(rainy&&reduced?1:phase(time-move.time,0,move?.swap?422:move.forced?270:355)):0;
      const rank=single?1:rainy&&move?mix(move.priorY??row,move.y,slide):row,depth=single?1.42:.92+rank*.063;
      const {x,y}=u.anchor;
      const [size,flight,,color]=forms[u.id]||[145,0,'','#97e6ee'];
      const wave=Math.sin(clock*.0036+i*1.4+side);
      const height=size*depth;
      const took=recent.filter(({event:e})=>e.target===u.uid&&hurt(e)).at(-1);
      const death=recent.find(({event:e})=>e.src===u.uid&&['death','leave'].includes(e.kind));
      const age=took?time-took.time:999,knock=age<420?Math.exp(-age/137)*Math.sin(age*.017):0;
      const target=(tinyCast?resolved===u.uid:act?.targets.includes(u.uid))||records.some(e=>hurt(e)&&e.target===u.uid&&!e.counter),active=act?.src===u.uid;
      const lift=flight*(1+.26*wave)*(u.id==='m004'&&u.hp<u.maxHp*.5?.45:1);
      const heavy=groundHeavy.has(kind)&&!took?.event.counter&&!took?.event.reflection;
      const displacement=reduced?0:knock*(heavy?29:18);
      const spot={u,x,y,side,i,depth,height,rank,color,active,target,took,death,age,knock,lift,wave,
        bx:x-displacement*side,by:y-lift+displacement*(heavy?-.85:.16),
        cy:y-lift-height*.46,rot:-side*displacement*.005,alpha:u.alive?1:death?1-phase(time-death.time,80,475):0};
      if(!reduced&&move?.forced)spot.by-=Math.sin(PI*slide)*(move.swap?(side>0?64:-27):39);
      if((tiny||rainy)&&u.status.hidden)spot.alpha*=.56;
      if(rainy){
        spot.facing=x<640?1:x>640?-1:side;
        if(move&&move.time>=s?.start){
          spot.fromX=gridX(move.prior??base,move.priorY??row);
          spot.fromY=gridY(move.priorY??row);
        }
      }
      if(rainy&&!reduced){
        const dodge=recent.find(({event:e})=>e.src===u.uid&&e.dodged||e.target===u.uid&&e.status==='dodgeSingle'&&e.reason==='used');
        if(dodge){const evade=pulse(time-dodge.time,0,99,385);spot.by-=evade*39;spot.rot-=side*.28*evade;}
      }
      if(death)spot.by+=phase(time-death.time,100,465)*22;
      if(u.status.extinguished)spot.alpha*=.48;
      points.set(u.uid,spot);
    }
    const shoal=river&&units.some(u=>estuary?.forms[u.id]);
    const tails=shoal?river.tails(timeline,time,points,gridX,gridY,done,act):[];
    const objects=rainy?marsh.objects(timeline,time,points,gridX,gridY,done,act):[];
    const props=tiny?grove.objects(timeline,time,points,gridX,gridY,done,act):[];
    const a=points.get(act?.src),victims=act?.targets.map(uid=>points.get(uid)).filter(Boolean)||[];
    const squall=!!rain?.forms[a?.u.id];
    const tidal=!!estuary?.forms[a?.u.id];
    const nocturne=!!night?.forms[a?.u.id],isNight=!!night?.forms[report.units[0]?.id];
    const rising=kind==='breach'&&act.name.includes('浮出');
    const t=(tinyCast?points.get(resolved):victims[0])||a,dir=tinyCast?Math.sign(t.x-a.x)||a.side:squall?Math.sign((t.fromX??t.x)-(a.fromX??a.x))||a.facing:a?.side||1,color=a?.color||'#8eead7';
    if(squall||tinyCast)a.facing=dir;
    const has=(name,unit=t)=>records.some(e=>e.kind==='status'&&e.status===name&&e.target===unit?.u.uid);
    const missed=unit=>records.some(e=>squall&&(e.dodged&&e.src===unit.u.uid||
      e.target===unit.u.uid&&e.status==='dodgeSingle'&&e.reason==='used')||
      e.kind==='miss'&&e.target===unit.u.uid&&e.src===act?.src);
    const struck=records.filter(e=>hurt(e)&&e.src===act?.src&&!e.counter&&!e.reflection&&!e.indirect).map(e=>points.get(e.target)).filter(Boolean);
    const impact=recent.filter(({event:e})=>hurt(e)).map(row=>({...row,target:points.get(row.event.target),source:points.get(row.event.src),age:time-row.time})).filter(x=>x.target);
    out.contacts=impact.map(x=>({uid:x.event.target,seq:x.event.seq,age:x.age,damage:x.event.damage,absorbed:x.event.absorbed}));
    function grad(x,y,X,Y,colors){
      const g=c.createLinearGradient(x,y,X,Y);colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g;
    }
    function light(x,y,rx,ry,col,alpha,mode='screen'){
      if(alpha<=.002||rx<=0||ry<=0)return;
      c.save();c.translate(x,y);c.scale(rx,ry);c.globalAlpha*=clamp(alpha);c.globalCompositeOperation=mode;
      const g=c.createRadialGradient(0,0,0,0,0,1);
      g.addColorStop(0,col);g.addColorStop(.4,col+'80');g.addColorStop(1,col+'00');
      c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore();
    }
    function put(key,x,y,width,height,rotation=0,opacity=1,flip=1,ax=.5,ay=.5,blend='source-over'){
      const img=fx.get(key);
      if(!img?.naturalWidth||opacity<=.004||width<.1)return;
      const fullHeight=height??width*img.naturalHeight/img.naturalWidth;
      if(fullHeight<.1)return;
      c.save();c.translate(x,y);c.rotate(rotation);c.scale(flip,1);c.globalAlpha*=clamp(opacity);
      c.globalCompositeOperation=blend;c.drawImage(img,-ax*width,-ay*fullHeight,width,fullHeight);c.restore();
      if(!out.parts.includes(key))out.parts.push(key);
      if(drawingCast&&!out.castParts.includes(key))out.castParts.push(key);
    }
    function word(str,x,y,size,fill='#fff6d7',align='center',bold=700){
      c.save();c.textAlign=align;c.textBaseline='middle';c.font=bold+' '+size+'px "Microsoft YaHei",sans-serif';
      c.lineWidth=3;c.lineJoin='round';c.strokeStyle='#06131eca';c.strokeText(str,x,y);c.fillStyle=fill;c.fillText(str,x,y);c.restore();
    }
    function burst(key,x,y,n,span,size,progress,gravity=230,bias=0,alpha=1){
      if(progress<0||progress>=1||reduced)return;
      for(let i=0;i<n;i++){
        const z=noise(i+25),life=clamp(progress*(1+noise(i)*.33)),f=(noise(i+87)-.5)*2;
        const dx=(bias+f*span)*life,dy=-Math.abs(span)*(.28+noise(i+4)*.89)*life+gravity*life*life;
        put(key,x+dx,y+dy,size*(.28+z*.72),undefined,life*(z*16-8)+f*1.3,alpha*(1-phase(life,.45,1)),f<0?-1:1);
      }
    }
    function actorMotion(){
      if(!a||!t||!kind||reduced)return;
      const rush=phase(p,.31,1)*(1-phase(r,.19,.94)),lean=charge*dir;
      function close(gap,lift,turn,speed=rush){
        const progress=missed(t)?speed*.78:speed;
        const X=squall&&missed(t)?t.fromX??t.x:t.x,Y=squall&&missed(t)?t.fromY??t.y:t.y;
        a.bx+=(X-dir*gap-a.x)*progress;a.by+=(Y-a.y)*progress-lift*Math.sin(progress*PI);
        a.ground=mix(a.y,Y,progress);
        a.rot+=dir*turn*speed;
      }
      if(tinyCast)return grove.motion({a,t,kind,close,charge,flash,dir,rush,p,r,dt,phase,pulse,records});
      if(squall)return marsh.motion({a,t,kind,close,charge,flash,dir,rush,p,r,dt,phase,pulse,records});
      if(tidal)return river.motion({a,t,kind,close,dir,charge,flash,phase,pulse,p,r,rush,records});
      switch(kind){
        case 'rakeRoot':close(91,16,.13);break;
        case 'peck':case 'mortise':close(94,44,.17-.32*pulse(r,0,.27,.81));break;
        case 'scrape':case 'filch':close(87,24,.14);a.rot-=.35*dir*pulse(r,.1,.34,.77);break;
        case 'snap':close(103,6,-.06);break;
        case 'owl':close(83,89,.28);break;
        case 'breach':{
          const surge=phase(p,.28,1)*(1-phase(r,.15,.85));
          a.by+=rising?75*(1-p)-Math.min(87,a.cy*.46)*surge:68*surge;
          a.bx+=rising?dir*137*surge:0;
          a.rot+=dir*(rising?-.36:.48)*surge;
          a.alpha*=rising?.24+.76*phase(p,.15,.88):1-.81*phase(p,.58,1);
          break;
        }
        case 'valley':case 'soundings':a.rot-=.29*lean;a.by-=24*charge;break;
        case 'late':case 'rewind':case 'hourglass':a.by-=Math.min(43,a.cy*.36)*rush;break;
        case 'turn':a.rot+=dir*.29*charge;a.by-=21*charge;break;
        case 'letters':case 'leaf':a.by-=34*charge;a.rot+=dir*(.13*rush-.19*charge);break;
        case 'tongue':case 'swallow':case 'recast':a.by+=charge*12;a.bx+=dir*(28*rush-17*charge);break;
        default:if(nocturne){a.rot+=dir*(.09*rush-.14*charge);a.by-=10*charge;}break;
        case 'swoop':case 'fin':case 'rake':{
          const far=victims.at(-1);
          const f=phase(p,.22,1)*(1-phase(r,.20,.96));
          a.bx+=f*(mix(t.x,far.x,phase(r,0,.2))-a.x-dir*(46-108*phase(r,0,.2)));
          a.ground=mix(a.y,t.y,f);
          a.by+=(t.y-a.y)*f-44*charge-61*pulse(r,0,.43,1)-(missed(t)?92*f:0);
          a.rot+=dir*(-.23*charge+.24*f-.22*phase(r,.19,.48)*end);break;
        }
        case 'beak':close(125,49,.17);break;
        case 'kick':close(85,37,-.2);break;
        case 'pin':if(struck.length)close(82,63,.12);else a.by-=7*charge;break;
        case 'pincer':close(166,5,.025);break;
        case 'plough':close(101,-6,-.095,phase(p,.38,1)*(1-phase(r,.17,.93)));break;
        case 'hook':case 'venom':close(176,9,.04);break;
        case 'sweep':case 'tail':close(185,9,.08);break;
        case 'branch':if(records.some(e=>e.kind==='move')){a.by-=49*pulse(dt,-130,143,359);a.rot-=lean*.12;}break;
        case 'quake':a.by+=-36*charge+10*flash;a.rot+=dir*(flash*.11-charge*.16);break;
        case 'flock':a.alpha*=1-.72*rush;break;
        case 'brace':a.rot+=.17*dir*rush;break;
        case 'web':case 'silk':a.by-=17*charge;a.bx+=14*rush*dir;break;
        case 'inhale':a.by-=15*rush;break;
        case 'snuff':a.rot+=dir*.16*rush;break;
        case 'bridge':case 'heave':a.by-=12*charge;a.rot+=dir*(.1*charge-.14*flash);break;
        case 'ember':case 'wax':a.rot-=dir*(.18*charge-.09*flash);break;
        case 'ink':a.bx+=dir*(31*charge-14*flash);a.by-=22*charge;break;
        case 'mirror':case 'bloom':case 'prism':a.rot+=dir*(.105*charge-.065*flash);break;
        case 'rain':case 'fog':a.by+=8*charge-14*flash;a.rot-=dir*.14*charge;break;
        case 'step':case 'shelter':a.by+=9*charge;a.rot+=dir*.08*charge;break;
      }
    }
    actorMotion();
    for(const o of points.values())if(!o.object&&o.u.status.untargetable&&!(o.active&&kind==='breach'))o.alpha*=.22;
    // Project the two rows of each side onto three depth planes. Shadows stay on the support plane.
    c.clearRect(0,0,W,H);
    const focus=kind&&!reduced?phase(local,0,150)*end:0;
    if(focus){
      c.fillStyle='rgba(3,10,22,'+((groundHeavy.has(kind)?.35:.24)*focus)+')';c.fillRect(0,0,W,H);
      light(a.x,a.cy,254,199,color,.22*charge);
      if(t&&t!==a)light(t.x,t.cy,265,173,color,.24*flash);
    }
    const bench=[...points.values()].filter(o=>!o.object).sort((a,b)=>a.y-b.y);
    if(tiny||shoal||rainy)out.positions=bench.map(o=>({uid:o.u.uid,x:o.x,y:o.y,bx:o.bx,by:o.by,facing:o.facing}));
    if(tiny)grove.floor({props,c,put,light,fields,clock,time,phase,reduced});
    if(shoal)river.field({fields,points,bench,put,light,time,phase,clock,gridX,gridY});
    for(const step of steps.values()){
      const elapsed=time-step.time;
      put('m0213',gridX(step.x,step.y),gridY(step.y)+8,144,79,0,.74*phase(elapsed,310,636),1,.5,.93);
    }
    for(const {event:e,time:start} of fields.values()){
      const age=time-start,alpha=phase(age,0,320);
      const holder=points.get(e.owner);
      if(e.kind==='algae'&&holder){
        for(const v of bench)if(v.u.side===holder.u.side&&v.u.alive){
          put('m0222',v.x-36*v.side,v.y,118,72+7*v.wave,.08*v.wave,.43*alpha,v.side,.5,1);
          light(v.x,v.y-3,86,17,'#65fbb1',.26*alpha);
        }
      }
      if(e.kind==='web'){
        const side=e.side==='ally'?1:-1;
        put('m0160',640+side*303,327,578,535,.09*side,.28*alpha,side);
      }
      if(e.kind==='bridge'&&holder)bridge(holder,.74,.29*alpha*(kind==='heave'?1-end:1),0);
      if(e.kind==='fog')for(let i=0;i<5;i++){
        put('m0562',120+i*255+Math.sin(clock*.00052+i)*57,235+(i%3)*157,630,215,0,.38*alpha);
      }
      if(e.kind==='rain'){
        c.fillStyle='#1a456433';c.fillRect(0,0,W,H);
        for(let i=0;i<4;i++)put('m0560',145+i*350,19,580,185,0,.56*alpha);
        for(const v of bench)if(v.u.alive){
          const f=(clock/943+noise(v.i+v.side*16))%1;
          put('wash',v.x,v.y+8,94+61*f,23-17*f,0,.58*(1-f)*alpha,v.side);
        }
        if(!reduced)for(let i=0;i<14;i++){
          const y=(clock*(.56+noise(i)*.36)+noise(i+3)*900)%950-140;
          put('m0561',47+i*94-y*.085,y,225,310,0,.32*alpha);
        }
      }
    }
    function bridge(o,amount,opacity,surge){
      const n=16;
      for(let i=0;i<=n;i++){
        const v=i/n,arch=Math.sin(PI*v),wave=Math.sin(PI*v*3-surge*4)*surge;
        const x=mix(o.x,640+o.side*468,v);
        const y=mix(o.y,552,v)-arch*amount*227+wave*39;
        const slope=Math.atan2(552-o.y-PI*Math.cos(PI*v)*amount*227,Math.abs(640+o.side*468-o.x))*.83*o.side;
        put('m0600',x,y-12,112,69,slope,opacity*phase(amount+.45,0,v+.14),o.side);
      }
    }
    // Only colour the occupied pixels of a single frame. The rear rim, face light and
    // strike reflection use different normals, so the silhouette stays legible at contact.
    function litFrame(pool,key,at,o){
      const ctx=surface(canvas),size=270,foot=273;
      const idle=key==='idle'&&!o.took&&!o.active;
      const number=idle?root.FrostMonsterSprites.frameAt(root.FrostMonsterSprites.get(o.u.id).tracks.idle,at):-1;
      const cached=idleTiles.get(pool);
      const k=o.height/size;
      const facing=o.facing??o.side;
      if(idle&&cached?.number===number&&cached.side===facing&&pool.stats().track==='idle'){
        c.save();c.scale(k,k);
        c.drawImage(cached.tile,0,0,288,288,-144,-foot,288,288);
        c.globalAlpha*=.46;c.globalCompositeOperation='screen';
        c.drawImage(cached.tile,0,288,288,288,-144,-foot,288,288);
        c.restore();
        return true;
      }
      ctx.clearRect(0,0,288,288);
      const poseColumns=key==='m022-s1'&&rising?[4,3,2,5,5,6,1,0]:undefined;
      if(!pool.draw(ctx,key,at,144,foot,size,{flipX:(o.facing??o.side)<0,poseColumns}))return false;
      const glow=o.active?charge*.32:0;
      const reaction=1-phase(o.age,0,238);
      const keyLight=ctx.createLinearGradient(54,24,207,269);
      keyLight.addColorStop(0,'#ffe6b744');
      keyLight.addColorStop(.39,'#ffd79708');
      keyLight.addColorStop(.87,'#0e193130');
      keyLight.addColorStop(1,'#47d7ff42');
      ctx.save();ctx.globalCompositeOperation='source-atop';
      ctx.fillStyle=keyLight;ctx.fillRect(0,0,288,288);
      if(glow+reaction>.005){
        const source=o.took?points.get(o.took.event.src):o;
        const front=o.took?(source?.bx>o.bx?1:-1):rain?.forms[o.u.id]||tiny?facing:-1;
        const glint=ctx.createLinearGradient(144+front*116,210,144-front*70,72);
        glint.addColorStop(0,'#fffad7');glint.addColorStop(.43,source?.color||color);glint.addColorStop(1,'#00000000');
        ctx.globalAlpha=clamp(glow+reaction*.72);ctx.fillStyle=glint;ctx.fillRect(0,0,288,288);
      }
      ctx.restore();
      // A displaced, silhouette-shaped rim instead of a blur around the whole tile.
      const rim=o.took?points.get(o.took.event.src)?.color||color:o.color;
      let store=null;
      if(idle){
        const tile=cached?.tile||canvas.ownerDocument.createElement('canvas');
        if(!cached){tile.width=288;tile.height=576;}
        store=tile.getContext('2d');
        store.clearRect(0,0,288,576);
        store.drawImage(ctx.canvas,0,0);
        idleTiles.set(pool,{tile,number,side:facing});
      }
      c.save();c.scale(k,k);
      c.drawImage(ctx.canvas,-144,-foot);
      ctx.save();ctx.globalCompositeOperation='source-in';ctx.fillStyle=rim;ctx.fillRect(0,0,288,288);
      ctx.globalCompositeOperation='destination-out';ctx.drawImage(ctx.canvas,-facing*2,3);ctx.restore();
      if(store)store.drawImage(ctx.canvas,0,288);
      c.globalAlpha*=clamp(.46+glow+reaction*.22);c.globalCompositeOperation='screen';
      c.drawImage(ctx.canvas,-144,-foot);
      c.restore();
      return true;
    }
    function body(o){
      const {u,side,bx,by,active,alpha,height,age}=o;
      if(alpha<=.001)return;
      const ground=o.ground??o.y,shade=clamp(1-(ground-by)/135);
      light(bx,ground,height*(.31+.19*shade),height*.079,'#00060d',alpha*(.49+.5*shade),'source-over');
      if(active)light(bx,by-height*.36,height*1.01,height*.72,color,focus*(.38+.4*flash));
      if(age<260)light(bx,by-height*.44,height*.84,height*.9,points.get(o.took.event.src)?.color||color,.69*(1-age/260));
      let key='idle',at=reduced?0:time;
      if(glint?.forms[u.id]&&!reduced)at=(time*grove.beats[u.id]+o.i*197+(side<0?463:0))%1200;
      if(rain?.forms[u.id]&&!reduced)at=(time*marsh.beats[u.id]+o.i*217+(side<0?319:0))%1200;
      if(estuary?.forms[u.id]&&!reduced){
        // A wing beat, the weight shift of a hoof and opening a shell have different periods.
        const beat=({m052:1.76,m027:1.43,m008:1.18,m010:.62,m003:.54,m014:.65})[u.id]??.84;
        at=(time*beat+o.i*277+(side<0?419:0))%1200;
      }
      if(night?.forms[u.id]&&!reduced){
        // Keep fins and hovering bodies moving independently. Large silhouette changes
        // belong to the wind-up, never to a simultaneous idle cut across both teams.
        at=['m006','m012','m041','m045','m047','m049'].includes(u.id)?
          (time*(.61+.09*noise(o.i))+o.i*247+(side<0?361:0))%1200:0;
      }
      // A simultaneous counter may colour the attack but cannot erase its contact pose.
      const locked=active&&dt>=0&&dt<108;
      const dodge=rainy&&recent.find(({event:e})=>e.src===u.uid&&e.dodged&&e.skill==='m013-s4');
      if(dodge&&!active){key='m013-s4';at=675+(time-dodge.time)*1.75;}
      else if(o.took&&!locked&&age<480){key='hurt';at=age;}
      else if(active&&local<(s.track?.duration||1070)){key=skill;at=local;}
      const pool=sprites.get(u.id);
      c.save();c.globalAlpha=alpha*(active||o.target||o.took?1:1-.17*focus);c.translate(bx,by);c.rotate(o.rot);
      const compress=reduced?0:(active&&groundHeavy.has(kind)?.068*flash:0)+.036*o.knock;
      if(key==='idle'&&(night?.forms[u.id]||estuary?.forms[u.id]||rain?.forms[u.id]||glint?.forms[u.id])&&!reduced){
        c.rotate(side*o.wave*(o.lift>.1?.031:.014));
        if(o.lift>10)c.translate(4*o.wave,2*Math.cos(time*.002+o.i));
      }
      const dim=1+.011*o.wave*(reduced?0:1);
      c.scale(1+compress*.46,dim-compress);
      const painted=litFrame(pool,key,at,o);
      if(painted)draws.push({uid:u.uid,...pool.stats()});
      else{
        const portrait=portraits.get(u.id);c.scale(side,1);
        if(portrait?.status==='loaded')c.drawImage(portrait.image,-height*.34,-height,height*.68,height);
        draws.push({uid:u.uid,track:key,frame:null,status:pool.stats().status,fallback:true});
      }
      c.restore();
      if(u.status.sleep)put('m0470',bx-side*34,by-height*.68,36,46,.13*o.wave,.88);
      if(u.status.borrowed)put('m0330',bx+side*31,by-48,71,29,-side*.48,.93,side);
      if(u.status.seal)put('m0310',bx-side*37,by-53,27,48,.14*side,.87);
      if(u.status.invert)put('m0581',bx-side*29,by-54,48,56,-.14*side,.87);
      if(u.status.mirror)put('m0381',bx+side*39,by-62,107,83,-.22*side,.57,side);
      if(u.status.silk)put('m0163',bx,by-35,18+9*(u.status.silk.value||1),70,.13,.86);
      if(u.status.wax)put('m0432',bx,by-1,82,31,0,.92);
      if(u.status.poison)put('m0543',bx-side*34,by-33+o.wave*7,13,34,.12,.93);
      if(u.status.counterBoost)light(bx-side*27,by-87,35,43,'#dd8cff',.57);
      if(u.status.shield?.value>0)light(bx,by-37,height*.67,51,'#80defa',.38);
    }
    // The cast is drawn twice by depth, not by colour. The far jaw, web, root or cloud can pass behind the victim.
    if(kind&&a&&t){drawingCast=true;cast(false);drawingCast=false;}
    if(a)body(a);
    if(tiny)grove.aftermath({props,c,bench,points,recent,impact,clock,time,put,light,burst,phase,pulse,reduced,word,out,done});
    if(rainy)marsh.aftermath({c,bench,objects,points,recent,impact,clock,time,put,light,burst,phase,pulse,reduced,word,out,done});
    if(shoal)river.aftermath({bench,tails,points,recent,impact,clock,time,put,light,burst,phase,pulse,reduced,word,out});
    if(kind&&a&&t){drawingCast=true;cast(true);drawingCast=false;}
    function cast(front){
      if(tinyCast)return grove.cast({front,c,a,t,kind,records,points,dir,color,p,r,dt,charge,flash,end,
        put,light,burst,grad,has,missed,phase,pulse,lerp,angle,distance,noise,reduced,out,gridX,gridY});
      if(squall)return marsh.cast({front,c,a,t,kind,records,points,victims,dir,color,p,r,dt,charge,flash,end,
        put,light,burst,grad,has,missed,phase,pulse,lerp,angle,distance,noise,reduced,out,bench,gridX,gridY});
      if(tidal)return river.cast({front,c,a,t,kind,records,points,dir,color,p,r,dt,charge,flash,local,end,
        put,light,burst,grad,has,missed,phase,pulse,clamp,mix,lerp,angle,distance,noise,reduced,out,bench});
      if(nocturne)return root.FrostNightPaint.cast({front,c,a,t,kind,rising,records,points,victims,struck,dir,color,
        p,r,dt,charge,flash,local,end,put,light,burst,grad,has,missed,phase,pulse,clamp,mix,lerp,angle,distance,noise,reduced,out});
      const release=phase(p,.44,1),go=phase(p,.34,1),hold=go*end;
      const show=phase(p,.06,.58)*end,impactAlpha=phase(p,.76,1)*(1-phase(r,.18,.85));
      const [ox,oy]=outlets[a.u.id]||[.22,.58];
      const source={x:a.bx+a.height*(dir*ox*Math.cos(a.rot)+oy*Math.sin(a.rot)),
        y:a.by+a.height*(dir*ox*Math.sin(a.rot)-oy*Math.cos(a.rot))};
      const dest={x:t.x,y:t.cy-(missed(t)?95:0)};
      const x=dest.x,y=dest.y,X=a.bx,Y=a.by,early=pulse(p,.24,.7,1);
      const img=(i,...args)=>put(a.u.id+i,...args);
      const from=(b,d,part,thick,q,op,mode='source-over')=>{
        const v=lerp(b,d,q);
        put(a.u.id+part,b.x,b.y,distance(b,v),thick,angle(b,v),op,1,0,.5,mode);
      };
      const pack=(j,rx,ry,n,wide,sz,push=0,gravity=220)=>burst(a.u.id+j,rx,ry,n,wide,sz,dt/520,gravity,push);
      if(!front){
        if(['plough','swoop'].includes(kind))for(const v of victims){
          img(1,v.x,v.y-6,203,kind==='plough'?48:63,0,.51*early,dir);
        }
        if(kind==='web'){
          for(let i=0;i<3;i++){
            const h=phase(p,i*.12,.75+i*.09);
            img(0,640+dir*(150+i*173),245+i*86,375*h,340*h,.4*(i-1),.76*show,dir);
          }
        }
        if(kind==='branch'||kind==='pin'){
          const anchor=kind==='branch'?a:t;
          if(kind==='branch'||struck.length)img(1,anchor.x-dir*15,anchor.y+6,345,237,-.21*dir,show*.78,dir,.5,.92);
        }
        if(kind==='quake'){
          light(a.x,a.y,251,56,'#ffba60',flash+.39*charge);
          // Water pulls back from the pressure line. Only confirmed ground contacts open.
          for(const v of struck){
            const swell=pulse(dt,-375,-91,28);
            for(const side of [-1,1])put('wash',v.x+side*(94-52*swell),v.y+6,100,44*swell,0,.72*swell,side,.5,.89);
          }
          for(const v of struck){
            img(1,v.x,v.y,215*(.35+.65*go),64,.04*v.rank,.95*show,dir);
            light(v.x,v.y,139,62,color,go*end*.8);
            const rise=phase(dt,-36,85)*(1-phase(r,.3,.9));
            img(0,v.x,v.y,175,128*rise,0,.95*impactAlpha,dir,.5,.96);
          }
        }
        if(kind==='rain'||kind==='fog'){
          for(let i=0;i<5;i++){
            const f=phase(p,i*.05,.62+i*.075);
            img(kind==='rain'?0:2,mix(a.x,136+i*256,f),mix(a.cy,kind==='rain'?55:232+(i%3)*163,f),495*f,kind==='rain'?198:236,0,.86*show,dir);
          }
          if(kind==='rain')light(650,58,715,235,'#b1e7ff',.5*flash);
        }
        if(kind==='bridge'||kind==='heave'){
          const load=kind==='bridge'?go:.89+.31*charge-.51*flash;
          bridge(a,load,.87*show,kind==='heave'?pulse(local,120,hit,hit+385):0);
          const baseX=640+dir*468;
          for(const edge of [-1,1]){
            const splash=pulse(dt,-65,111,534);
            put('crest',baseX+edge*32,563,172,146*splash,0,.82*splash,edge,.48,.94);
          }
          if(kind==='heave')for(const v of struck)img(3,v.x,v.y,211,94,0,impactAlpha,dir,.5,.83);
        }
        if(kind==='mirror'||kind==='bloom'){
          for(let i=-3;i<=3;i++){
            const theta=i*(kind==='mirror'?.4*go:.55-.45*go);
            img(0,X+Math.sin(theta)*73,Y-8,94,190*phase(p,.07,.88),theta,.87*show,dir,.5,1);
          }
        }
        if(kind==='pincer')img(1,x-dir*144,y+20,196,91,dir*(.66*(1-release)-.11+.38*after),show,dir,.1,.34);
        if(kind==='shelter'){
          for(let i=0;i<4;i++)img(2,X+(i-1.5)*46,Y-12,91,155*phase(p,.12*i,.63+.115*i),(i-1.5)*.32,show,1,.5,.95);
        }
        if(kind==='brace')scorpion(a,a,go,show,true);
        return;
      }
      switch(kind){
        case 'swoop':
          for(const v of victims){
            img(1,v.x-dir*(1-go)*165+dir*135*r,v.cy,300,131,.11*dir,impactAlpha*.88,dir);
            if(!missed(v))pack(0,v.x,v.cy,7,155,57,dir*85,132);
          }
          img(0,X-dir*71,Y-111,81,86,-.71*dir,charge,dir);
          for(const v of struck)put('wash',v.x-dir*94+dir*after*158,v.y-1,227,51,0,impactAlpha*.84,dir,.5,.91);
          break;
        case 'beak':{
          const value=records.find(e=>e.kind==='shield')?.amount;
          img(3,x-dir*119,y-71*(1-go)-21,150,86,dir*(go*.78-.41),show,dir,.1,.42);
          if(value>0)for(let i=0;i<4;i++){
            const f=phase(r,.05*i,.7+.06*i);
            img(2,mix(x,X,f),mix(y,Y-87,f)-Math.sin(PI*f)*(63+18*i),59-6*i,undefined,dir*f*5,phase(dt,-20,60)*end);
          }
          break;
        }
        case 'flock':case 'ink':{
          if(kind==='ink'){
            img(2,x,y,162,137,-.16*dir,show*(1-.88*after),dir);
            img(3,x-dir*72*after,y,230*go,106,.22,impactAlpha,dir);
            pack(2,x,y,8,97,28,-dir*69,198);
          }
          const count=reduced?4:kind==='flock'?24:10;
          for(let i=0;i<count;i++){
            const v=noise(i+14),q=phase(p,.13+v*.44,1)*(1-phase(r,.24+v*.21,1));
            const m=lerp(source,dest,q),theta=PI*2*noise(i+34)+local*.0052;
            const radius=20+v*74+Math.sin(q*PI)*49;
            const dx=Math.cos(theta)*radius,dy=Math.sin(theta)*radius*(i%2?.52:1.1);
            img(Math.sin(local*.036+i)>0?0:1,m.x+dx,m.y+dy,21+39*v,undefined,Math.sin(theta)*.74,show,dir);
          }
          break;
        }
        case 'kick':
          img(0,x-48*dir,y+15,243,168,dir*(-.75+go*.85+.6*after),show,dir);
          if(struck.length)pack(3,x,y,11,182,35,dir*85,138);break;
        case 'branch':case 'pin':{
          const pin=kind==='pin',o=pin?t:a,ok=pin?struck.length:has('nextAttack',a);
          if(!ok)break;
          img(2,o.x,o.y-4,pin?178:105,pin?89:46,-dir*.12,impactAlpha,dir);
          for(let i=0;i<7;i++){
            const f=phase(p,i*.054,.48+i*.07);
            img(3,o.x-dir*(120-31*i),o.y-(18+i*12)*f+after*33,14+i*3,undefined,dir*(i+go*4),f*end);
          }
          pack(3,o.x,o.y,10,158,28,0,178);break;
        }
        case 'web':
          for(let i=0;i<4;i++){
            const b={x:640+dir*(120+121*i),y:150+i*132};
            from(source,b,2,47+34*charge,go,.93*show);
            img(3,b.x,b.y,20,49,.23*i,hold);
          }
          break;
        case 'silk':
          for(let i=-1;i<=1;i++){
            const b={x:x+12*i,y:y+i*32};
            from(source,b,2,(1-go)*116+28+5*i,release,.89*show);
          }
          if(struck.length){
            img(3,x,y,53,118,.21,impactAlpha);
            if(has('root'))img(1,x,y,152,200,.12,impactAlpha*.83);
          }
          break;
        case 'plough':
          for(const v of victims){
            const lift=phase(dt,-156,42)*(1-phase(dt,100,518));
            img(0,v.x-dir*37,v.y+8,210,157*lift,dir*(-.13+.33*after),show,dir,.52,.95);
            img(3,v.x+dir*after*96,v.y-8,238,98,0,impactAlpha,dir,.5,.8);
            if(!missed(v))pack(2,v.x,v.y-52,10,151,41,dir*96);
          }
          break;
        case 'quake':
          img(3,X,Y-14,353,81,0,impactAlpha,dir);
          for(const v of struck){
            pack(2,v.x,v.y-21,reduced?0:7,129,38,0,178);
            img(3,v.x,v.y-3,214,68,0,.84*impactAlpha,dir,.5,.96);
          }
          break;
        case 'fin':case 'rake':{
          const blade=phase(p,.42,1);
          const leading=mix(X,x,blade),cut=mix(Y-67,y,blade);
          img(0,leading+dir*91*after,cut,317,119,dir*(-.47+.25*go),show,dir);
          if(kind==='rake'){
            img(1,x+dir*(93*after-54),y-13,213,85,.21*dir,impactAlpha,dir);
            img(3,x-dir*128*after,y+42,220,73,-.05*dir,.81*impactAlpha,dir);
          }
          if(struck.length)pack(2,x,y,7,155,58,dir*116,94);break;
        }
        case 'pincer':
          img(0,x-dir*144,y-17,204,106,dir*(-.69*(1-release)+.11-.43*after),show,dir,.1,.64);
          if(struck.length){
            light(x,y,69,20,'#fffcc0',flash);
            pack(2,x,y,6,113,17,dir*53,210);
          }
          break;
        case 'shelter':
          for(let i=0;i<5;i++){
            const f=phase(p,.08*i,.62+.09*i),side=i%2?1:-1;
            img(2,X+side*(158*(1-f)+i*14),Y-38-i*10+52*(1-f),87,66,side*(1-f+.18*i),show*.84,side);
          }
          break;
        case 'step':{
          const placed=records.find(e=>e.kind==='step');
          if(!placed)break;
          const px=gridX(placed.x,placed.y),py=gridY(placed.y);
          img(3,px,py+12,176,118*go,0,show,dir,.5,.95);
          pack(2,px,py,6,91,18,0,163);break;
        }
        case 'prism':{
          const leaf=source;
          from({x:leaf.x-dir*115,y:4},leaf,2,54,phase(p,0,.49),show*.77,'screen');
          img(1,leaf.x,leaf.y,133,72,-.54*dir,show,dir);
          from(leaf,dest,2,32+flash*53,release,show,'screen');
          if(struck.length)light(x,y,61,111,'#fff3ba',flash);break;
        }
        case 'mirror':
          img(1,X+dir*18,Y-81,224*go,157*go,dir*(.69-.88*go),.83*show,dir);
          light(X+dir*(go*210-105),Y-96,27,142,'#ffebca',show*.87);
          break;
        case 'bloom':
          for(const sign of [-1,1]){
            img(3,X+sign*(106-57*go),Y-26,146,140*go,sign*.14,.84*show,sign,.5,.81);
            img(0,X+sign*(64-31*go),Y-13,88,142,sign*(.98-.69*go),show,sign,.5,1);
          }
          put('wash',X,Y,210,39+49*flash,0,hold,dir,.5,.89);
          pack(0,X,Y-65,7,112,37,0,146);break;
        case 'ember':{
          const f=clamp((p-.46)/.54),b=lerp(source,dest,f),arc=-Math.sin(f*PI)*Math.min(92,source.y*.56);
          // The head crosses the miss plane without exploding. The tail cools along the tangent.
          const drift=missed(t)?dir*after*137:0;
          b.x+=drift;
          light(b.x,b.y+arc,89,55,color,show*.8);
          img(0,b.x,b.y+arc,63+101*f,59,angle(source,dest)-dir*Math.cos(f*PI)*.25,show*(1-phase(dt,0,191)),1,.92,.5,'screen');
          if(struck.length)pack(0,x,y,13,107,56,dir*74,-42);break;
        }
        case 'wax':{
          const f=clamp((p-.38)/.62)**2,start=Math.max(14,t.y-285);
          const drop=mix(start,t.y-11,f);
          light(x,start,78,32,color,charge*.88);
          img(1,x,drop,26+15*f,34+81*f+42*charge,0,show*(1-phase(dt,0,96)),1,.5,1);
          light(x,drop,61,77,color,show*.75);
          if(has('wax'))img(2,x,t.y,156*(.4+.6*after),57,0,impactAlpha,dir,.5,.91);
          break;
        }
        case 'snuff':
          img(0,source.x,source.y,101*(1-go),58,-dir*1.28,charge,dir);
          img(3,source.x-dir*(66*r),source.y-36*r,65,139,dir*.21,hold,dir,.5,.85);break;
        case 'hook':case 'venom':
          scorpion(a,t,go*(1-phase(r,.16,.82)),show,false);
          if(kind==='venom'&&struck.length){
            img(2,x,y,151,104,.23,impactAlpha,dir);
            pack(3,x,y,10,99,14,dir*49,171);
          }
          break;
        case 'sweep':
          img(0,mix(X,x,go),mix(Y-95,y,go),294,125,dir*.18,show,dir);
          img(2,x+dir*(154*after-22),y+35,354,120,0,impactAlpha,dir);
          break;
        case 'rain':
          for(let i=0;i<8;i++){
            const f=phase(p,.32+.035*i,1);
            img(1,108+i*154,51+f*317,263,625*f,0,.56*show,1);
          }
          break;
        case 'fog':
          for(let i=0;i<3;i++)img(2,640+dir*(go-.5)*475,203+212*i,807,135,0,.43*show,dir);
          break;
        case 'inhale':
          for(let i=0;i<7;i++){
            const f=phase(p,i*.04,.74+i*.043);
            img(2,mix(114+i*173,X,f),mix(116+73*i,Y-91,f)-Math.sin(f*PI)*67,359-261*f,95,i*.27*f,.72*show);
          }
          img(3,X,Y-86,236,181,dir*go*2.4,hold*.8,dir);
          break;
        case 'tail':{
          const base={x:X-dir*40,y:Y-66};
          const swing=clamp((p-.32)/.68)**2;
          const tip={x:mix(X+dir*34,x,swing)+dir*after*92,y:mix(Y-136,y,swing)+after*63};
          // The heavier root turns first, the narrow tip trails it.
          for(let i=0;i<5;i++){
            const bend=v=>({x:mix(base.x,tip.x,v),y:mix(base.y,tip.y,v)-Math.sin(PI*v)*(51-86*after)});
            const left=bend(i/5),right=bend((i+1)/5);
            img(1,left.x,left.y,distance(left,right)+26,83-10*i,angle(left,right),show,1,.15,.5);
          }
          if(struck.length){img(3,x+dir*97*after,t.y-47,237,119,0,impactAlpha,dir);pack(2,x,y,8,168,45,dir*66);}
          break;
        }
        case 'bridge':
          for(let i=0;i<8;i++)img(2,mix(X,640+dir*450,i/8),mix(Y,552,i/8)-214*go*Math.sin(PI*i/8),65,54,dir*.35,charge*.86);
          break;
        case 'heave':
          for(const v of struck){
            const moved=records.some(e=>e.kind==='move'&&e.target===v.u.uid);
            const land=pulse(dt,moved?203:-15,moved?293:80,moved?561:366);
            put('wash',v.x,v.y,168+47*land,57*land,0,.92*land,dir,.5,.94);
            pack(2,v.x,v.y-81,7,151,46,dir*52,201);
          }
          break;
      }
    }
    function scorpion(owner,victim,f,alpha,low){
      const d=owner.side,b={x:owner.bx-d*42,y:owner.by-48};
      const finish={x:mix(owner.bx+d*64,victim.x,f),y:low?owner.by-55:mix(owner.by-91,victim.cy,f)};
      const path=q=>({x:mix(b.x,finish.x,q)-d*28*Math.sin(q*PI*2)*(1-f),
        y:mix(b.y,finish.y,q)-Math.sin(q*PI)*(low?44:Math.min(138,Math.max(62,owner.by-102)))});
      for(let i=0;i<6;i++){
        const p=path(i/7),q=path((i+1)/7);
        put('m0541',p.x,p.y,distance(p,q)+12,31-2*i,angle(p,q),alpha,1,.09,.5);
      }
      const hook=path(6/7);
      put('m0540',finish.x,finish.y,79,77,(angle(hook,finish)-.73)*(d===1?1:0),alpha,d,.88,.88);
    }
    // Secondary contacts are effects of the recorded hit. They never consume another action.
    for(const row of impact){
      const {event:e,source:b,target:v,age}=row;
      if(!b)continue;
      const q=clamp(age/465),alpha=1-phase(q,.12,.98);
      if(e.counter)scorpion(b,v,1-phase(q,0,.85),alpha,false);
      if(e.reflection){
        put('m0381',b.x,b.cy,157,91,-b.side*.51,alpha,b.side);
        const vx=v.bx,vy=v.by-v.height*.46;
        put('m0382',b.x,b.cy,Math.hypot(b.x-vx,b.cy-vy),64,Math.atan2(vy-b.cy,vx-b.x),alpha,1,0,.5,'screen');
      }
      if(e.indirect&&b.u.id==='m021'){
        put('m0212',v.x,v.cy,69,66,q*3,alpha);
        burst('m0212',v.x,v.cy,4,103,41,q,139);
      }
      if(e.indirect&&b.u.id==='m054')put('m0542',v.x,v.cy,118,118,q,alpha*.83);
      if(e.absorbed)light(v.x,v.cy,89,91,'#9afaff',alpha*.67);
    }
    for(const {event:e,time:start} of recent){
      if(e.skill==='m043-s4'){
        const v=points.get(e.src),q=(time-start)/560;
        if(!v)continue;
        light(v.x,v.cy,104,138,'#ff7624',1-q);
        put('m0430',v.x,v.y,214,96,-1.54,1-q,1,0,.5,'screen');
        burst('m0430',v.x,v.cy,13,133,43,q,-44);
      }
    }
    // HUD is last in camera space, independent of tremor, airborne height and foreground mist.
    return out;
  }
  root.FrostTidePaint=Object.freeze({draw});
})(window);
