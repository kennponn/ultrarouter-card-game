"""Sync server equipment catalogs and explicit hooks into both embedded engines.

Only reads text. Each hook accepts its original or already-patched anchor so a
second sync is byte-identical; unexpected engine changes stop the import.
"""
from pathlib import Path
import json
import hashlib
from star_growth_runtime import patch as patch_star_growth

ROOT = Path(__file__).resolve().parents[1]


def replace(source, before, after):
    if after in source:
        return source
    if source.count(before) != 1:
        raise ValueError('Runtime anchor changed: ' + before[:100])
    return source.replace(before, after)


def sync():
    extension = (ROOT/'backend/runtime/equipment-counterplay.js').read_text(encoding='utf-8')
    catalogs = {key: json.loads((ROOT/f'backend/model/catalogs/gacha_{name}.json').read_text(encoding='utf-8')) for key, name in [('chips', 'chips_v4'), ('gems', 'gems'), ('curios', 'curios')]}
    for name in ['tower', 'migration']:
        path = ROOT/f'backend/model/catalogs/gacha_{name}_runtime.json'
        bundle = json.loads(path.read_text(encoding='utf-8'))
        scripts = bundle['scripts']
        if bundle.get('sourceCombatVersion'):
            import re
            scripts[10] = re.sub(r'\nObject.assign\(globalThis.FrostEquipmentCatalog,.*\);\n$', lambda _: '\nObject.assign(globalThis.FrostEquipmentCatalog,'+json.dumps(catalogs, ensure_ascii=False, separators=(',', ':'))+');\n', scripts[10])
            scripts[-1] = extension
            patch_star_growth(scripts, name)
            # Refresh server adapters without importing the external workbench.
            for i, text in enumerate(scripts):
                if text.startswith('/* Server native encounter bridge:'):
                    scripts[i] = (ROOT/'backend/runtime/combat.js').read_text(encoding='utf-8')
                elif text.startswith('/* Server-only campaign adapter.'):
                    scripts[i] = (ROOT/'backend/runtime/migration.js').read_text(encoding='utf-8')
                elif text.startswith('/* Existing game awakening routes.'):
                    scripts[i] = (ROOT/'backend/runtime/cultivation.js').read_text(encoding='utf-8')
            star_extension = (ROOT/'backend/runtime/star-growth.js').read_text(encoding='utf-8')
            scripts[:] = [s for s in scripts if not s.startswith('/* Server-owned enemy presets.')]
            scripts.insert(len(scripts)-1, star_extension)
            bundle['scriptHashes'] = [hashlib.sha256(s.encode()).hexdigest() for s in scripts]
            path.write_text(json.dumps(bundle, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
            continue
        scripts[10] = '/* Server equipment catalogs; synced by scripts/sync-counterplay-runtime.py. */\n(function(root){const data='+json.dumps(catalogs, ensure_ascii=False, separators=(',', ':'))+";root.FrostEquipmentCatalog=data;if(typeof module==='object')module.exports=data;})(typeof window==='undefined'?globalThis:window);\n"
        # Match the live Go and workshop formulas: only expansion families get
        # ten times their rounded initial stats, with unchanged level growth.
        scripts[11] = replace(scripts[11],
            'const ref=Math.floor(12*q.base+1.2*q.growth*l+.005*q.acceleration*l*l)*(1+.1*Math.floor(i.rank/5));',
            'const rankScale=1+.1*Math.floor(i.rank/5),ref=Math.floor(12*q.base+1.2*q.growth*l+.005*q.acceleration*l*l)*rankScale;')
        scripts[11] = replace(scripts[11],
            ']))flat[k]=Math.floor(ref*v);',
            '])){const initialBonus=r.families[i.family].basic_only?0:9*Math.floor(Math.floor(12*q.base)*v);flat[k]=Math.floor(ref*v+initialBonus*rankScale);}')
        scripts[11] = replace(scripts[11],
            'const base=(10*q.base+q.growth*l+.004*q.acceleration*l*l)*(1+.08*Math.floor(i.rank/10));',
            'const rankScale=1+.08*Math.floor(i.rank/10),base=(10*q.base+q.growth*l+.004*q.acceleration*l*l)*rankScale;')
        scripts[11] = replace(scripts[11],
            'for(const [k,v]of Object.entries(f.flat))flat[k]=Math.floor(base*v+1e-9);',
            'for(const [k,v]of Object.entries(f.flat)){const initialBonus=f.basic_only?0:9*Math.floor(v*10*q.base+1e-9);flat[k]=Math.floor(base*v+initialBonus*rankScale+1e-9);}')
        # The live catalog marks legacy families as basic-only. Keep them from
        # gaining random modules when this shared evaluator reads old keys.
        scripts[11] = replace(scripts[11], 'const p=r.programs[i.program];if(p){', 'if(r.families[i.family].basic_only)return {flat,bonus};\n    const p=r.programs[i.program];if(p){')
        scripts[11] = replace(scripts[11], 'const mods=[...directed(t.directed,i.rolls,r.subs,k=>r.special_subs.includes(k)),...i.rolls];', 'if(f.basic_only)return {flat,bonus};\n    const mods=[...directed(t.directed,i.rolls,r.subs,k=>r.special_subs.includes(k)),...i.rolls];')
        scripts[11] = replace(scripts[11], "const q=grade('chips',i.quality);for(let j=0;j<=q;j++)grades[j]++;", "const q=grade('chips',i.quality);if(r.families[i.family].basic_only){prior=null;continue;}for(let j=0;j<=q;j++)grades[j]++;")
        scripts[11] = replace(scripts[11], 'add(bonus,{[f.theme]:', "if(f.basic_only){r.sets[id].forEach((s,n)=>{if(list.length>=(n+1)*2){add(bonus,s.bonus);sets.push(`${id}:${(n+1)*2}:${list[(n+1)*2-1].quality}`);}});continue;}\n      add(bonus,{[f.theme]:")
        scripts[11] = replace(scripts[11], "for(let n=0;n<=grade('gems',i.quality);n++)grades[n]++;", "if(!r.families[i.family].basic_only)for(let n=0;n<=grade('gems',i.quality);n++)grades[n]++;")
        scripts[11] = replace(scripts[11], 'for(const [f,n]of Object.entries(counts))apply(r.sets[f],n);', 'for(const [f,n]of Object.entries(counts)){if(r.families[f].basic_only){r.sets[f].forEach((tier,j)=>{if(n>=(j+1)*3)add(bonus,tier);});}else apply(r.sets[f],n);}')
        scripts[11] = replace(scripts[11], 'const o=(counts.ruby||0)+(counts.amethyst||0),d=(counts.jade||0)+(counts.sapphire||0),w=counts.wind||0;', 'const o=(counts.cinder||0)+(counts.nightprism||0),d=(counts.verdant||0)+(counts.tideglass||0),w=counts.stormglass||0;')
        scripts[11] = replace(scripts[11], "['ruby','jade','sapphire','wind','amethyst'].every(k=>counts[k])", "['cinder','verdant','tideglass','stormglass','nightprism'].every(k=>counts[k])")
        s = scripts[12]
        s = replace(s, 'round(u.maxHp*pct/100)', 'round(u.maxHp*pct/100*(ctx.equipmentShieldReceived?.(u)??1))')
        s = replace(s, '(1-Math.min(100,block)/100)', '(ctx.equipmentHealingReceived?.(u)??(1-Math.min(100,block)/100))')
        s = replace(s, 'while(removed.length<count){if(st.burns.length)', "while(removed.length<count){const cut=ctx.equipmentCleanse?.(u);if(cut){removed.push(cut);}else if(st.burns.length)")
        s = replace(s, "rawHit(t,a,reflect,'装备反震')", "rawHit(t,a,reflect*(ctx.equipmentCounterFactor?.(t)??1),'装备反震')")
        s = replace(s, '*supportRate(a,t);', '*supportRate(a,t)*(ctx.equipmentHealingReceived?.(t)??1);')
        # Preserve the existing weak-support expression while applying the new
        # receiver-side cut only once, after all outgoing shield modifiers.
        s = replace(s, '(1+(t===weak(team(a))?c(a,\'weak_support\'):0)/100);', '(1+(t===weak(team(a))?c(a,\'weak_support\'):0)/100)*(ctx.equipmentShieldReceived?.(t)??1);')
        s = replace(s, "e.target==='team'?alive(team(u)):e.target==='weak'?[weak(team(u))].filter(Boolean):[u]", "e.target==='enemy_shield'?[...foes(u)].sort((a,b)=>b.shield-a.shield||a.slot-b.slot).slice(0,1):e.target==='enemy_weak'?[weak(foes(u))].filter(Boolean):e.target==='enemy'?[target(u)].filter(Boolean):e.target==='team'?alive(team(u)):e.target==='weak'?[weak(team(u))].filter(Boolean):[u]")
        s = replace(s, "case 'heal':h=heal(t,t.maxHp*Math.min(40,value)/100);break;", "case 'shield_strip':h.shield_removed=ctx.equipmentStrip?.(t,value)||0;break;\n        case 'heal_cut':case 'shield_cut':case 'counter_cut':ctx.equipmentCut?.(t,e.kind,value,e.turns);break;\n        case 'heal':h=heal(t,t.maxHp*Math.min(40,value)/100);break;")
        scripts[12] = s
        s = scripts[13]
        s = replace(s, 'const absorbed = Math.min(target.shield, amount);', 'const shieldRemoved=amount>0?(context?.equipmentBeforeHit?.(actor,target,options)||0):0;\n    const absorbed = Math.min(target.shield, amount);')
        s = replace(s, 'absorbed, crit });', 'absorbed, crit, shield_removed:shieldRemoved });')
        s = replace(s, 'if(unit.equipment)result.equipment=', "for(const key of ['healCut','healCutT','shieldCut','shieldCutT','counterCut','counterCutT'])result[key]=unit[key]||0;\n    if(unit.equipment)result.equipment=")
        s = replace(s, 'const strike = (unit, multiplier) => damage(owner, unit, multiplier, rng, 0, context, {special:true, power:pulse.power, noCrit:true});', 'const strike = (unit, multiplier) => damage(owner, unit, multiplier, rng, 0, context, {special:true, power:pulse.power, noCrit:true, periodic:true});')
        scripts[13] = s
        scripts[16] = replace(scripts[16], 'const n=R.shareDamage(b,a,t,Math.round(amount*(o.scaled?1:b.copyScale??1)),o);', 'const n=R.shareDamage(b,a,t,Math.round(amount*(o.scaled?1:b.copyScale??1)*(o.counter||o.reflection?(ctx.equipmentCounterFactor?.(a)??1):1)),o);')
        scripts[16] = replace(scripts[16], 'passive:!!o.indirect,skill:', 'passive:!!(o.indirect||o.counter||o.reflection),skill:')
        if name == 'migration':
            scripts[17] = (ROOT/'backend/runtime/migration.js').read_text(encoding='utf-8')
        marker = '/* Server combat extension shared by tower and campaign.'
        scripts[:] = [s for s in scripts if not s.startswith(marker)]
        scripts.append(extension)
        path.write_text(json.dumps(bundle, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print('Synced counterplay hooks and catalogs for tower and campaign.')


if __name__ == '__main__':
    sync()
