(function (root) {
  'use strict';

  // These are visual interpretations of the atlas, never executable battle rules.
  // The explicit per-card motifs preserve the distinction between a card's element
  // and the material actually described by its skills (a thunder card may use stone).
  const motifs = {
    sound: ['铜声共振', 'quake', '#dba45e', '#fff2c5', 'wave', 'scan', '空气先压成细密声纹，明暗铜弧逐圈叠压', '断续音带沿落点向外推开，内外两圈错拍振动', '低平声纹掠过地面，散落铜屑跟随余响沉降'],
    quake: ['承力震纹', 'quake', '#c8a071', '#fff0cb', 'fissure', 'wave', '低处浮尘逆向收拢，承力线逐条点亮', '厚重冲击面从低处翻起，碎片先停顿再沿力向散开', '地面留下分叉裂纹和压尘扇面，亮缝逐层冷却'],
    fire: ['分层焰流', 'fire', '#ee7543', '#fff0bb', 'flare', 'vortex', '低处暖光转为橙红，数层卷焰向掌前收束', '焰流有暗红外沿、橙金中段与局部白热芯，命中处翻成焰冠', '焦色裂边与稀疏余烬下落，地面热光先退、焰尾后熄'],
    ice: ['薄霜折晶', 'ice', '#77cde5', '#e5fbff', 'crystal', 'icefield', '冷雾由脚边向内回卷，薄晶以不同角度分层结出', '透明冰棱沿受力轴展开，近处棱面亮、远处碎晶暗', '地面霜枝沿裂缝爬出，悬晶缓落后化成细白雾'],
    water: ['潮脊回流', 'beam', '#4cb5d3', '#d9fcf4', 'wave', 'vortex', '深蓝倒影沿地面变亮，细水珠在身前汇成弯曲水脊', '宽薄水幕前推，浪头亮青、浪腹深蓝，水珠沿曲线飞散', '交错水纹与镜面反光铺开，回流从外圈收向落点'],
    vine: ['生长枝络', 'poison', '#74b788', '#e3f4be', 'crosscut', 'fissure', '细根在地面交织，嫩绿叶脉从根部顺次发亮', '枝条沿独立弧线生长，带透明空隙的刺栏在目标旁错合', '叶片与种屑低速飘落，根纹由嫩绿退为暗绿'],
    thread: ['牵丝扣影', 'surgery', '#c9bfdf', '#f7eeff', 'crosscut', 'scan', '少数线头先悬停，随后一根根绷紧，挂点各有微弱亮结', '纤细丝线沿折点牵出，紧处亮、松处暗，落点扣成不闭合的线结', '线结先松、长丝后退，地面保留短暂交错针脚'],
    ink: ['流墨留白', 'darkness', '#7d87b0', '#e2e8ec', 'eclipse', 'crosscut', '湿色从暗处慢慢洇开，大片留白保持人物可读', '墨带有浓淡与破笔边缘，目标前形成斜向刷痕和细碎飞白', '墨滴落下扩成浅色晕边，深色先退、干笔纹最后散去'],
    lightning: ['折线导雷', 'lightning', '#8bacef', '#f2fbff', 'crosscut', 'flare', '低云明暗交替，细电丝先连近处锚点再攒向施法点', '主电弧沿折线急行，分叉细且短，落点由蓝紫跃为青白', '地面导电旧痕逐段熄灭，少量带蓝边的火星散开'],
    metal: ['铆片聚锋', 'impact', '#b5baca', '#fff0d1', 'crystal', 'crosscut', '金属片以清晰间距升起，暗面与窄亮边交替转向', '碎片沿承力轴扣紧或张开，撞击时短亮刃线穿过颗粒', '大小不同的金属屑落成扇面，地面留下冷色擦痕'],
    mirror: ['镜面裂光', 'qilin', '#a9d8e8', '#fbf4ff', 'crystal', 'portal', '薄镜分出前后层次，偏冷镜面里映出微弱反向轮廓', '镜片在交错角度闪亮，亮线折射到指定落点后展开棱面', '碎镜边缘逐片转暗，浅虹彩只在最后几条裂面停留'],
    space: ['门隙折影', 'room', '#9cbde2', '#eaf6fa', 'portal', 'dome', '地面两条定位线先对齐，窄门沿从暗处层层立起', '透明门框错位开启，光路从门隙贯过，目标边缘出现短暂折影', '门沿从远到近合拢，地面定位线留一拍后消失'],
    heal: ['回息微光', 'heal', '#8fd6af', '#fff0c9', 'ring', 'scan', '施法者动作放缓，柔绿与浅金光点随呼吸收放', '温光沿弯曲细路送向受益者，目标光纹由紧绷转为舒展', '上浮细光和低亮地纹缓缓淡去，受益者稳住身体'],
    shield: ['通透护面', 'shield', '#99c4d4', '#f1f4da', 'dome', 'crystal', '承重脚稳住地面，分离的护面边角依次亮起', '浅色薄片扣成通透护面，留空中心与分层边线保持身体可见', '护面边沿由亮转暗，脚下锚点最后熄灭'],
    slash: ['错锋断面', 'slash', '#b7c8d7', '#f6f4e9', 'slash', 'crosscut', '重心压低并收腕，细亮刃线从根部走向刃端', '不同厚度的弧刃先后切过，接触点短暂停顿再迸出薄片', '斜向擦痕与细屑沿原刃路散去，出手者收腕归位'],
    gravity: ['压场沉星', 'gravity', '#a49bd9', '#e9e5ff', 'gravity', 'meteorfall', '浮尘向上聚集，地面暗影收紧，悬空碎片出现沉重停顿', '倒悬弧面沿重力方向压下，亮核塌缩后在目标脚边翻出压环', '压陷纹向四周延伸，细石失去悬力后依次坠回'],
    wind: ['薄风折弧', 'beam', '#8ad0c4', '#e6fff4', 'slash', 'wave', '衣边与细尘先逆向摆动，薄风沿起手方向层叠收拢', '宽薄弧风从窄到宽推出，前沿清亮、尾部透明，落点风带分流', '地面尘线绕过目标分为两股，薄风尾迹逐层消散'],
    poison: ['釉雾叠色', 'poison', '#a18bc8', '#d6efb4', 'vortex', 'eclipse', '低处半透明薄雾聚成数层，暗紫内纹与浅绿釉点交替显出', '雾带保持疏密孔洞，落点的双色纹先叠压再向外翻卷', '低亮色斑停留在落点周边，雾层由上到下散净'],
    light: ['折束巡光', 'beam', '#e6bd72', '#fff6dc', 'scan', 'flare', '周围光线压暗一点，窄束亮纹按次序向源点对齐', '光束有暖芯与冷边，细长光路在目标前折开成若干短面', '稀疏光屑顺原路回退，地面反光平缓恢复']
  };

  // normal / minor / ultimate; deliberately based on the described craft/material.
  const authoredMotifs = {
    29:'sound sound quake',30:'slash slash slash',31:'water water lightning',32:'vine vine thread',33:'fire fire fire',34:'quake thread quake',35:'sound wind wind',36:'ice ice mirror',37:'water water water',38:'sound sound sound',
    40:'gravity gravity quake',41:'quake quake quake',42:'fire fire lightning',43:'fire sound fire',44:'shield mirror quake',45:'slash slash slash',46:'fire fire fire',47:'light space light',48:'sound sound sound',49:'gravity gravity gravity',50:'quake slash gravity',51:'ink space gravity',52:'heal heal heal',53:'water space water',54:'wind wind wind',55:'lightning lightning lightning',56:'quake metal quake',57:'sound heal sound',58:'lightning lightning lightning',59:'thread thread thread',60:'slash slash fire',61:'quake quake quake',62:'sound sound metal',63:'slash slash thread',64:'thread thread thread',
    65:'quake shield quake',66:'quake quake sound',67:'lightning lightning lightning',68:'mirror mirror wind',69:'water heal water',70:'sound thread heal',71:'sound ink sound',72:'slash gravity gravity',73:'metal quake gravity',74:'ice ice lightning',75:'ink ink ink',76:'slash slash metal',77:'vine vine vine',78:'ink space gravity',79:'slash slash slash',80:'ink thread thread',81:'ink mirror mirror',82:'gravity heal gravity',83:'light metal light',84:'lightning lightning lightning',85:'slash slash slash',86:'quake gravity quake',87:'quake quake sound',88:'water water water',89:'slash slash slash',90:'slash slash slash',91:'poison poison poison',92:'sound sound sound',93:'water water water',94:'slash slash slash',95:'mirror mirror mirror',96:'quake quake quake',97:'slash slash sound',98:'thread thread slash',99:'thread thread metal',100:'metal metal metal',101:'shield shield thread',
    102:'mirror mirror wind',103:'metal slash slash',104:'vine vine vine',105:'ink ink ink',106:'light light water',107:'water water water',108:'space space space',109:'metal slash slash',110:'sound sound sound',111:'metal metal metal',112:'water water water',113:'poison poison poison',114:'metal shield metal',115:'ice mirror ice',116:'poison poison poison',117:'sound heal heal',118:'shield space metal',119:'vine shield light',120:'sound sound sound',121:'metal metal metal',122:'slash slash slash',123:'shield shield slash',124:'ink slash ink',125:'thread thread thread',126:'poison heal poison',127:'fire wind fire',128:'metal poison metal',129:'ice shield quake',130:'ice ice mirror',131:'slash slash quake',132:'lightning lightning lightning',133:'shield shield heal',134:'ink ink sound',135:'fire fire fire',136:'quake quake fire',137:'ice ice ice',138:'shield shield quake',139:'quake sound quake',140:'heal heal shield',141:'thread thread thread',142:'mirror shield mirror'
  };

  const hash = text => Array.from(text).reduce((n, ch) => (Math.imul(n ^ ch.charCodeAt(0), 16777619) >>> 0), 2166136261);
  // Five volumes: normal, small skill, ultimate. Materials follow the described craft.
  const volumes=[
    'thread thread thread|thread thread shield|quake metal quake|sound sound shield|vine shield poison|sound sound quake|ink ink thread|metal metal metal|metal thread metal|heal metal heal',
    'quake metal shield|metal sound space|metal light lightning|ink thread gravity|water heal quake|quake gravity gravity|thread thread shield|ink ink slash|poison vine poison|vine quake poison',
    'fire fire fire|fire fire shield|thread slash thread|slash slash slash|metal mirror quake|poison poison mirror|sound quake sound|sound ink sound|thread thread thread|slash thread slash',
    'slash slash thread|ink mirror mirror|quake space gravity|wind sound wind|metal metal slash|water water ice|ice ice shield|ink shield shield|mirror shield mirror|quake metal mirror',
    'thread thread sound|heal heal shield|quake thread space|quake metal gravity|metal metal slash|ink ink wind|slash thread slash|sound sound sound|light shield gravity|metal metal thread'];
  volumes.flatMap(v=>v.split('|')).forEach((v,i)=>{authoredMotifs[143+i]=v;});
  const mix = (a, b, amount) => '#' + [1,3,5].map(i => Math.round(parseInt(a.slice(i,i+2),16)*(1-amount)+parseInt(b.slice(i,i+2),16)*amount).toString(16).padStart(2,'0')).join('');
  const layer = (phase, shape, anchor, color, extra = {}) => ({phase,shape,anchor,color,radius:.5,life:.5,delay:0,offsetX:0,offsetY:0,angle:0,squash:1,x:.5,y:.5,branches:6,...extra});

  function targets(skill) {
    const text = skill.target || '';
    // Friendly additions do not enlarge the enemy area of an attack.
    const enemyText = text.replace(/(?:及|与|[／/])(?:自身同列友方|同列友方|我方|己方|友方).*/, '');
    const hostile = /敌|常规|固定对角|被标记/.test(enemyText) && !/固定对角友方/.test(enemyText);
    let targetMode = 'enemy', targetCount = 1, row = null;
    const summon = /召唤位/.test(text) && !/敌方全体/.test(text);
    if (summon) targetMode = 'self';
    else if (hostile) {
      if (/敌(?:方)?全体|敌全体/.test(enemyText)) { targetMode = 'allEnemies'; targetCount = 6; }
      else if (/同列|一列|所在列/.test(enemyText)) { targetMode = 'column'; targetCount = 2; }
      else if (/前排|后排|同排邻格|邻格/.test(enemyText)) {
        row = /后排/.test(enemyText) ? 'back' : 'front';
        if (!/最低|最高/.test(enemyText) || /邻格/.test(enemyText)) { targetMode = 'row'; targetCount = 3; }
      }
    } else if (/友方|我方|己方|商笃|梁荻青|解弦川/.test(text)) {
      if (/最低两名/.test(text)) { targetMode = 'ally'; targetCount = 2; }
      else if (/另一/.test(text)) targetMode = 'ally';
      else if (/全体|后排|前排|一列|同列|两名|自身.*友方/.test(text)) { targetMode = 'team'; targetCount = /同列|一列|两名|自身.*友方/.test(text) ? 2 : /全体/.test(text) ? 6 : 3; row = /后排/.test(text) ? 'back' : /前排/.test(text) ? 'front' : null; }
      else targetMode = 'ally';
    } else if (/自身/.test(text)) targetMode = 'self';
    const secondaryTargetMode = hostile && !summon ? /同列友方/.test(text) ? 'ally' : /我方前排|己方前排/.test(text) ? 'team' : /自身/.test(text) ? 'self' : /友方/.test(text) ? 'ally' : null : null;
    const secondaryKind = /友伤|友方受\s*\d/.test(skill.text || skill.desc || '') ? 'damage' : 'support';
    const targetSelection = /固定对角/.test(enemyText) ? 'diagonal' : /生命.*最低|最低.*生命/.test(text) ? 'lowestHealth' : /攻击最高|最高攻击|物攻最高/.test(text) ? 'highestAttack' : /生命最高/.test(text) ? 'highestHealth' : 'default';
    const targetRelation = !hostile && /对角友方/.test(text) ? 'diagonal' : !hostile && /同列|己方一列/.test(text) ? 'sameColumn' : null;
    const secondaryRelation = hostile && /同列友方/.test(text) ? 'sameColumn' : null;
    const secondaryRow = /我方前排|己方前排/.test(text) ? 'front' : /我方后排|己方后排/.test(text) ? 'back' : null;
    const secondaryTargetCount = secondaryTargetMode==='team' ? secondaryRow ? 3 : 6 : 1;
    const targetIsSummon = /召唤物/.test(text) && /己方|我方/.test(text);
    return {targetMode,targetCount,row,targetRelation,targetIsSummon,secondaryTargetMode,secondaryKind,secondaryRelation,secondaryRow,secondaryTargetCount,targetSelection,summon};
  }

  function motionFor(skill, motif) {
    const text = `${skill.name} ${skill.visual || ''}`;
    if (/锤|槌|石杵|压地|拍实|落足|沉足|踏仓/.test(text)) return 'hammer';
    if (/踢|踵|舞|换步|跳|跃|步法/.test(text)) return 'dance';
    if (/弓|拨弦|弓弦/.test(text)) return 'draw';
    if (/刀|刃|剑|剪|斧|爪/.test(text) && ['slash','metal','ice','fire'].includes(motif)) return 'slash';
    if (/拳|肘|刺|掌|贯|冲/.test(text) && !['heal','thread'].includes(motif)) return 'thrust';
    if (['heal','shield','gravity','thread','sound'].includes(motif)) return 'channel';
    return 'cast';
  }

  function branches(number,skill) {
    if (number===52 && skill.type==='必杀') return [
      {key:'chase',label:'追炎 · 踢击与单体治疗',targetMode:'enemy',targetCount:1,secondaryTargetMode:'ally',secondaryKind:'support',secondaryRow:null,secondaryTargetCount:1},
      {key:'escort',label:'护航 · 踢击与前排余温',targetMode:'enemy',targetCount:1,secondaryTargetMode:'team',secondaryKind:'support',secondaryRow:'front',secondaryTargetCount:3},
      {key:'basic',label:'体力不足 · 仅踢击',targetMode:'enemy',targetCount:1,secondaryTargetMode:null}
    ];
    if (number===121 && skill.key==='skill') return [
      {key:'collect',label:'收集 · 前排聚铁',targetMode:'row',targetCount:3,row:'front'},
      {key:'assign',label:'赋予 · 同列磁极',targetMode:'column',targetCount:2,row:null}
    ];
    if (number===78 && skill.type==='必杀') return [
      {key:'parade',label:'游行 · 全阵暗波',targetMode:'allEnemies',targetCount:6},
      {key:'reclaim',label:'收梦 · 同列梦路',targetMode:'column',targetCount:2,motif:'space'}
    ];
    if (number===82 && skill.type==='必杀') return [
      {key:'charge',label:'蓄力冲击 · 全体',targetMode:'allEnemies',targetCount:6},
      {key:'compress',label:'压缩痛苦 · 一列',targetMode:'column',targetCount:2}
    ];
    if (number===119 && skill.type==='必杀') return [
      {key:'sword',label:'剑签 · 金锋',motif:'slash',secondaryTargetMode:null},
      {key:'tower',label:'塔签 · 暗阶',motif:'gravity',secondaryTargetMode:null},
      {key:'star',label:'星签 · 回息',motif:'light',secondaryTargetMode:'self',secondaryKind:'support'}
    ];
    return [{key:'default',label:skill.name}];
  }

  function build(cards, listSkills) {
    const designs = {};
    for (const card of cards) {
      const number = card.atlas?.number;
      if (number < 29 || number === 39 || !authoredMotifs[number]) continue;
      const design = {revision:1,programmatic:true,guidePath:`content/cards/${card.id}/effects/prompts.md`,recipes:{},profiles:{},sequences:{},sheets:[],variants:{}};
      const assigned = authoredMotifs[number].split(' ');
      for (const skill of listSkills(card)) {
        if (skill.type === '被动') continue;
        const ordinary = skill.key === 'normal', ultimate = skill.type === '必杀';
        const variants=branches(number,skill);
        const target = {...targets(skill),...variants[0]}, seed = hash(`${card.id}/${skill.id}/${skill.name}`);
        delete target.key; delete target.label;
        const support = ['ally','team','self'].includes(target.targetMode);
        let motif = assigned[ordinary ? 0 : ultimate ? 2 : 1];
        // A defensive material can charge on the caster, but an enemy receiving
        // damage must not appear to receive a healing flower or a protective dome.
        if (!support && motif==='heal') motif='light';
        if (!support && motif==='shield') motif='metal';
        if (number===52 && ultimate) motif='wind';
        const [motifLabel,style,material,highlight,hitShape,fieldShape,chargeText,hitText,recoverText] = motifs[motif];
        const base = /^#[a-f\d]{6}$/i.test(card.fxColor) ? card.fxColor : material;
        const main = mix(material,base,.27), light = mix(highlight,base,.08), dark = mix(main,'#101c32',.7);
        const motion = motionFor(skill,motif);
        const timing = ordinary ? [300 + seed % 4 * 30,370 + seed % 3 * 40,550] : ultimate ? [1100 + seed % 4 * 70,850 + seed % 4 * 80,1300] : [680 + seed % 5 * 50,650 + seed % 3 * 80,1000];
        const bursts = /五圈|五道/.test(skill.visual || '') ? 5 : /四次|四拍/.test(skill.visual || '') ? 4 : /三道|三层|三重|三次|第三|三叩/.test(skill.visual || '') ? 3 : /双|两道|两层|两次/.test(skill.visual || '') ? 2 : 1;
        const branchText = variants.length>1 ? `\n预演分支（互斥选择）：${variants.map(v=>v.label).join('；')}。首次载入采用「${variants[0].label}」；切换只改变本次视觉目标与形体，不判定资源或生成战果。` : '';
        const secondaryText = target.secondaryTargetMode ? target.secondaryKind==='damage' ? '同列友方同时承担文案指定的友伤反馈，不显示治疗光。' : `附带${target.secondaryTargetMode==='self'?'自身':target.secondaryRow==='front'?'我方前排':target.secondaryRelation==='sameColumn'?'同列友方':'受益友方'}的光纹与敌方受击分开呈现。` : '';
        const supportText = target.summon ? '造物在侧翼凝成半透明木桩；敌人保持静止，不提前释放造物的后续攻击' : target.targetIsSummon ? '机关木桩的构件亮线重新连接，不把召唤物修复画作人物复活' : support ? '回息或护持，脚下地纹呼应，不播放受伤击退' : '接触停顿、沿来力方向后仰与短距回弹';
        const sequence = `图鉴意象：${skill.visual || skill.desc || skill.name}\n起手与氛围：${chargeText}；${motion === 'hammer' ? '木桩先沉身、抬臂，再带动重心落下' : motion === 'slash' ? '木桩先侧身收腕，停顿后向前挥臂' : motion === 'dance' ? '木桩先侧倾蓄步，再旋身踏向出手方向' : motion === 'thrust' ? '木桩先后收蓄力，再前倾送出手臂' : '木桩抬臂聚拢力量，身体随蓄势轻微后移'}。\n酝酿与施展：主色 ${main} 由暗部 ${dark} 渐亮至局部高光 ${light}；源点细节逐步成形，释放时沿目标方向拖出分层尾迹。\n实施与反馈：${hitText}。只对「${skill.target || '常规单体'}」对应的预演木桩表现${supportText}；${bursts > 1 ? `${bursts} 组纹路错拍展开，仅为视觉层次，不增加结算次数。` : '核心亮点只在接触瞬间达到峰值。'}${secondaryText}\n收势与环境：${recoverText}，动作平缓归位；姓名和木桩轮廓始终可辨。${branchText}`;
        const angle = ((seed % 5)-2)*.2;
        const recipe = {style,colors:[main,light],label:skill.name,subtitle:`${motifLabel} · ${ordinary ? '一式起落' : ultimate ? '蓄势展开' : '引势成形'}`,tuning:{chargeMs:timing[0],travelMs:timing[1],recoveryMs:timing[2],scale:ordinary?.82:ultimate?1.22:1,particleScale:ordinary?.65:ultimate?1.35:1,lunge:support?.25:motion==='thrust'?1.2:motion==='dance'?1.1:.7,shake:support?.08:ordinary?.28:ultimate?.85:.52,flash:ordinary?.28:ultimate?.62:.42,cutin:ultimate},layers:[
          layer('charge','seal','caster',dark,{radius:ordinary?.45:.85,squash:.28,offsetY:.65,life:timing[0]/1000}),
          layer('charge',motif==='gravity'?'gravity':motif==='ice'?'crystal':motif==='thread'?'crosscut':'ring','caster',main,{radius:ordinary?.25:.48,offsetY:-.2,life:timing[0]/1000,delay:80,angle}),
          layer('charge','scan','caster',light,{radius:ordinary?.23:.42,life:.38,delay:Math.max(120,timing[0]-300),squash:.55,offsetY:-.32,branches:3+seed%5}),
          layer('release',motif==='space'?'portal':motif==='gravity'?'gravity':motif==='slash'?'slash':'wave','caster',main,{radius:ordinary?.45:.8,life:.48,squash:.5,angle}),
          layer('release','ring','stage',dark,{x:.5,y:.76,radius:ordinary?.55:1.4,squash:.22,life:.75,delay:80}),
          layer('hit',hitShape,'targets',main,{radius:ordinary?.4:ultimate?.9:.67,life:.58,angle,branches:Math.min(12,4+bursts)}),
          layer('hit','flare','targets',light,{radius:ordinary?.2:.32,life:.18,delay:35}),
          layer('hit',fieldShape,'targets',main,{radius:ordinary?.46:ultimate?1.05:.78,life:.8,delay:100,offsetY:.55,squash:motif==='ice'?.4:.27,branches:Math.min(12,4+bursts)}),
          layer('recover','scan','targets',dark,{radius:ordinary?.45:.8,life:.7,squash:.3,offsetY:.62}),
          layer('recover','ring','caster',main,{radius:.35,life:.45,squash:.35,offsetY:.6,delay:100})
        ]};
        if (!ordinary) recipe.layers.splice(3,0,layer('charge',fieldShape,'caster',main,{radius:.62,life:.65,delay:Math.round(timing[0]*.45),squash:.6,angle:-angle}));
        if (ultimate) recipe.layers.splice(recipe.layers.length-2,0,
          layer('hit',hitShape,'targets',light,{radius:.65,life:.48,delay:160,angle:-angle,branches:3+bursts}),
          layer('recover',fieldShape,'targets',main,{radius:1.1,life:1.1,delay:180,squash:.3,offsetY:.6}));
        design.recipes[skill.key] = recipe;
        design.sequences[skill.key] = sequence;
        design.profiles[skill.key] = {motif,motifLabel,style,palette:[main,light,dark],motion,...target,sequence,visual:skill.visual || `${skill.name}：${chargeText}；${hitText}。`,seed,bursts,ultimate,ordinary,variants:Object.fromEntries(variants.map(({key,label,...values})=>[key,values]))};
        design.variants[skill.key] = variants.map(({key,label})=>({key,label}));
      }
      designs[card.id] = design;
    }
    return designs;
  }

  const api = Object.freeze({build,motifs,authoredMotifs,targets});
  root.FrostAtlasDesigns = api;
  if (typeof GIRLS !== "undefined" && root.FrostFxSkills) {
    root.FrostCardDesigns = root.FrostCardDesigns || {};
    Object.assign(root.FrostCardDesigns, build(GIRLS,root.FrostFxSkills.list));
  }
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
