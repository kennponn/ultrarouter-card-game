"""Synchronize fixed-stat quality floors into embedded and optional local views."""
import argparse
import hashlib
import json
import re
import runpy
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def patch_rules(text):
    if 'function qualityFixedStat(' not in text:
        marker = '  function chipItem(i){'
        assert text.count(marker) == 1
        text = text.replace(marker, '''  function qualityFixedBase(kind,q,level,rank,scale){
    const l=level-1,k=1+(kind==='gems'?.08:.1)*Math.floor(rank/(kind==='gems'?10:5));
    if(kind==='gems')return Math.floor((scale*(10*q.base+q.growth*l+.004*q.acceleration*l*l)+9*Math.floor(scale*10*q.base+1e-9))*k+1e-9);
    const ref=Math.floor(12*q.base+1.2*q.growth*l+.005*q.acceleration*l*l);
    return Math.floor((ref*scale+9*Math.floor(Math.floor(12*q.base)*scale))*k);
  }
  function qualityFixedStat(kind,i,stat,scale){
    const r=D[kind],g=grade(kind,i.quality),maximum=kind==='gems'?Math.max(scale,...Object.values(r.families).map(f=>f.flat[stat]||0)):{atk:1,hp:4,def:.65}[stat];let floor=0;
    for(let n=0;n<g;n++)floor=Math.max(floor,qualityFixedBase(kind,r.qualities[n],i.level,i.rank,maximum))+1;
    return Math.max(floor,qualityFixedBase(kind,r.qualities[g],i.level,i.rank,scale));
  }
''' + marker)
        text, n = re.subn(r'flat\[k\]=Math.floor\(ref\*v\+\(basic\?0:9\*Math.floor\(Math.floor\(12\*q.base\)\*v\)\)\*rankScale\);', "flat[k]=qualityFixedStat('chips',i,k,v);", text)
        assert n == 1, 'chip rule anchor changed'
        text, n = re.subn(r'flat\[k\]=Math.floor\(base\*v[^;]+;', "flat[k]=qualityFixedStat('gems',i,k,v);", text)
        assert n == 1, 'gem rule anchor changed'
        text = text.replace('{[base.stat]:base.value}', "{[base.stat]:base.value+(base.stat==='spd'?grade('chips',i.quality):0)}")
    if 'function equipmentQuality(' not in text:
        marker = '  function qualityFixedBase('
        assert text.count(marker) == 1
        text = text.replace(marker, """  function equipmentQuality(i,q){
    return i.previousGrowth && q.previous ? {...q,...q.previous,rank_flat:undefined} : q;
  }
""" + marker)
        for before, after in [
            ('const i={quality,level:integer(', 'const i={quality,previousGrowth:input.previousGrowth===true,level:integer('),
            ("k=1+(kind==='gems'?.08:.1)*", "k=1+(q.rank_flat??(kind==='gems'?.08:.1))*"),
            ('qualityFixedBase(kind,r.qualities[g],', 'qualityFixedBase(kind,equipmentQuality(i,r.qualities[g]),'),
            ("q=r.qualities[grade('chips',i.quality)]", "q=equipmentQuality(i,r.qualities[grade('chips',i.quality)])"),
            ("n=grade('gems',i.quality),q=r.qualities[n]", "n=grade('gems',i.quality),q=equipmentQuality(i,r.qualities[n])"),
            ("q=r.qualities[grade('curios',i.quality)]", "q=equipmentQuality(i,r.qualities[grade('curios',i.quality)])"),
            ('(1+.1*Math.floor(i.rank/5))', '(1+(q.rank_flat??.1)*Math.floor(i.rank/5))'),
        ]:
            assert before in text, before
            text = text.replace(before, after)
    if 'function equipmentRankSteps(' not in text:
        text = text.replace('previousGrowth:input.previousGrowth===true,', 'previousGrowth:input.previousGrowth===true,previousRankGrowth:input.previousRankGrowth===true,')
        text = text.replace('  function equipmentQuality(', """  function equipmentRankSteps(i,top){
    const late=!i.previousGrowth&&!i.previousRankGrowth&&i.quality===top?Math.max(0,i.rank-15):0;
    return i.rank-1+late*.5+2*Math.floor(late/5);
  }
  function equipmentQuality(""")
        for top, step in [('origin','rank_budget'), ('stellar','rank_budget'), ('apocalypse','step')]:
            old = '(i.rank-1)*q.' + step
            assert old in text
            text = text.replace(old, "equipmentRankSteps(i,'" + top + "')*q." + step, 1)
    return text


def backed_write(path, text):
    before = path.read_bytes()
    after = text.encode('utf-8')
    if before == after:
        return
    backups = path.parent / '.backups'
    backups.mkdir(exist_ok=True)
    backup = backups / (path.name + '.before-quality-' + hashlib.sha256(before).hexdigest()[:12])
    if not backup.exists():
        backup.write_bytes(before)
    path.write_bytes(after)


def patch_archive(path):
    text = path.read_text(encoding='utf-8')
    if 'function archiveQualityFixed(' not in text:
        marker = '        function calculate(entry, cfg) {'
        helper = '''        function archiveQualityBase(type,q,level,rank,scale){
          const l=level-1,k=1+(type==='gem'?.08:.1)*Math.floor(rank/(type==='gem'?10:5));
          if(type==='gem')return Math.floor((scale*(10*q.base+q.growth*l+.004*q.acceleration*l*l)+9*Math.floor(scale*10*q.base+1e-9))*k+1e-9);
          const ref=Math.floor(12*q.base+1.2*q.growth*l+.005*q.acceleration*l*l);
          return Math.floor((ref*scale+9*Math.floor(Math.floor(12*q.base)*scale))*k);
        }
        function archiveQualityFixed(entry,cfg,stat,scale){
          const r=DATA[entry.type],g=r.qualities.indexOf(cfg.q),maximum=entry.type==='gem'?Math.max(scale,...Object.values(r.families).map(f=>f.flat[stat]||0)):{atk:1,hp:4,def:.65}[stat];let floor=0;
          for(let n=0;n<g;n++)floor=Math.max(floor,archiveQualityBase(entry.type,r.qualities[n],cfg.level,cfg.rank,maximum))+1;
          return Math.max(floor,archiveQualityBase(entry.type,cfg.q,cfg.level,cfg.rank,scale));
        }
'''
        assert text.count(marker) == 1
        text = text.replace(marker, helper + marker)
        text, n = re.subn(r'const initialBonus = f.basic_only\s*\? 0\s*: 9 \* Math.floor\(v \* 10 \* q.base \+ 1e-9\);\s*flat\[k\] = Math.floor\(base \* v \+ initialBonus \* scale \+ 1e-9\);', 'flat[k] = archiveQualityFixed(entry,cfg,k,v);', text)
        assert n == 1
        text, n = re.subn(r'const initialBonus = basic\s*\? 0\s*: 9 \* Math.floor\(Math.floor\(12 \* q.base\) \* v\);\s*flat\[k\] = Math.floor\(ref \* v \+ initialBonus \* rankScale\);', 'flat[k] = archiveQualityFixed(entry,cfg,k,v);', text)
        assert n == 1
        text = text.replace('flat.spd = (flat.spd || 0) + 1;', 'flat.spd = (flat.spd || 0) + 1 + d.qualities.indexOf(q);')
        text = text.replace('基础流光芯片另加 1 点速度', '基础流光芯片另加（1＋品质序号）点速度')
        text = text.replace('初始加成 = 基础系列 ? 0 : 9×floor', '初始加成 = 9×floor')
        text = text.replace('初始加成 = 基础系列 ? 0 : 9 × floor', '初始加成 = 9 × floor')
        text = text.replace('`初始加成 = 0（基础系列）`', '`初始加成 = 9 × floor(floor(12 × base) × 槽位系数)`')
        text = text.replace('return `<div class="formula">${escape(lines.join("\\n"))}</div>`;', '''if(entry.type!=='curio')lines.push('品质保底：逐品质取 max(上一档保底, 上一品质所有系列／槽位该属性原值最大值) + 1；最终固定属性取原值与保底的较大值。历史迁移补偿另计。');
          return `<div class="formula">${escape(lines.join("\\n"))}</div>`;''')
        text = text.replace('固定属性 = floor(系列属性系数×底座 + 初始加成×阶位系数 + 1e−9)', '固定原值 = floor(系列属性系数×底座 + 初始加成×阶位系数 + 1e−9)\n固定属性 = max(固定原值, 同等级同阶位上一品质该属性最大值+1)；历史补偿另计')
        text = text.replace('固定属性 = floor(底座×槽位属性系数 + 初始加成×阶位系数)', '固定原值 = floor(底座×槽位属性系数 + 初始加成×阶位系数)\n固定属性 = max(固定原值, 同等级同阶位上一品质所有槽该属性最大值+1)')
    text = text.replace('`固定属性 = floor(成长底座 × 系列系数 + 初始加成 × k + 1e−9)`', '`固定原值 = floor(成长底座 × 系列系数 + 初始加成 × k + 1e−9)`')
    text = text.replace('`固定属性 = floor(成长底座 × 槽位系数 + 初始加成 × k)`', '`固定原值 = floor(成长底座 × 槽位系数 + 初始加成 × k)`')
    text = re.sub(r'chipBasicOnly\(entry\)\s*\? (`初始加成 = 9 × floor\(floor\(12 × base\) × 槽位系数\)`)\s*: \1', r'\1', text)
    text = text.replace('获取途径、抽奖概率及系列目录已对照当前代码更新；完整战斗属性以新版数据页为准。', '宝石与芯片固定属性已按当前代码同步；<a href="equipment-comparison.html">打开新老装备对比与品质检查 →</a>')
    text = re.sub(r'\$\("snapshot-date"\)\.textContent = DATA.acquisition_updated[\s\S]*?: DATA.date;', '$("snapshot-date").textContent = `基础属性 ${DATA.quality_updated || DATA.gem_updated} · 获取 ${DATA.acquisition_updated}`;', text, count=1)
    match = re.search(r'(<script type="application/json" id="encyclopedia-data">)([\s\S]*?)(</script>)', text)
    data = json.loads(match[2])
    data['quality_updated'] = '2026-12-10'
    for record in data['sources']:
        source = ROOT / record['path']
        if source.exists():
            record.update(sha256=hashlib.sha256(source.read_bytes()).hexdigest(), snapshot_date='2026-12-10')
    text = text[:match.start(2)] + '\n' + json.dumps(data,ensure_ascii=False,indent=2) + '\n' + text[match.end(2):]
    backed_write(path, text)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--workbench', type=Path)
    args = parser.parse_args()
    source = args.workbench / 'battle/equipment/rules.js' if args.workbench else None
    rules = patch_rules(source.read_text(encoding='utf-8-sig')) if source else None
    if source:
        backed_write(source, rules)
        patch_archive(args.workbench / '宝石资料/equipment-encyclopedia.html')
        current = args.workbench / '宝石资料/equipment-current.html'
        html = current.read_text(encoding='utf-8')
        html = html.replace('2026-12-08 · 当前目录与本地规则', '2026-12-10 · 当前目录与基础属性品质保底')
        if 'href="equipment-comparison.html"' not in html:
            html = html.replace('奇物品质预算与成长已同步。', '宝石和芯片的新老系列统一初始增强，同等级同阶位的高品质固定属性按跨系列、跨槽位保底。<a href="equipment-comparison.html">打开双栏对比与品质检查 →</a> 奇物品质预算与成长已同步。')
        backed_write(current, html)
    path = ROOT / 'backend/model/catalogs/gacha_battle_runtime.json'
    bundle = json.loads(path.read_text(encoding='utf-8'))
    bundle['scripts'][11] = rules or patch_rules(bundle['scripts'][11])
    if source:
        from star_growth_runtime import patch as patch_star_growth
        patch_star_growth(bundle['scripts'])
    sync = runpy.run_path(str(Path(__file__).with_name('sync-battle-source.py')))
    sync['apply_battle_contract'](bundle)
    path.write_text(sync['encode_compact'](bundle), encoding='utf-8')
    print('Synchronized quality floors in the shared battle runtime.')


if __name__ == '__main__':
    main()
