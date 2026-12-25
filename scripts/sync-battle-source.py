"""Import the battle workbench's rules, cards, effects and per-card source files.

Acquisition policy and legacy asset aliases belong to this game. Back up a
working tree before importing; --check compares without modifying anything.
Image imports require Pillow to check battle portrait transparency.
"""
from pathlib import Path
import argparse
import ast
import filecmp
import hashlib
import json
import re
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[1]
CARD_FX_IMAGE = re.compile(r'assets/fx/[a-z][a-z0-9-]*/[a-z0-9-]+\.(?:png|webp|gif|jpg)')
SYNERGIES = 'battle/round5-synergies.js'
SCRIPTS = ['content/cards/catalog.js', 'content/monsters/catalog.js',
           'roster/roster.js', 'battle/growth.js', 'battle/specialists.js',
           'battle/company.js', 'battle/escort.js', 'battle/formation-actions.js',
           'battle/formation-hooks.js', 'battle/formations.js',
           'battle/equipment/catalog.js', 'battle/equipment/rules.js',
           'battle/equipment/combat.js', 'battle/engine.js',
           'battle/monsters/rules.js', 'battle/monsters/combat.js',
           'battle/tower/mixed.js', 'battle/tower/catalog.js',
           'battle/tower/core.js', 'battle/tower/server.js']


def read(path):
    return path.read_text(encoding='utf-8-sig')


def load(path):
    return json.loads(read(path))


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)+'\n'


def encode_compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)+'\n'


def slim_battle_card(card):
    slim = {}
    for key in (
        'id', 'name', 'rarity', 'elem', 'role', 'atkType', 'base', 'skills',
        'combatProfile', 'battleEdition', 'statProfile', 'initialStars',
        'combatStatus', 'round5Overhaul', 'round6Overhaul', 'round7Overhaul',
        'img', 'battleImg', 'fxColor', 'sources', 'dupGain', 'matBonus', 'milestone',
    ):
        if key in card:
            slim[key] = card[key]
    art = card.get('art')
    if isinstance(art, dict) and 'status' in art:
        slim['art'] = {'status': art['status']}
    atlas = card.get('atlas')
    if isinstance(atlas, dict):
        slim_atlas = {}
        for key in ('number', 'role', 'roleLabel', 'elementLabel'):
            if key in atlas:
                slim_atlas[key] = atlas[key]
        expansion = atlas.get('expansion')
        if isinstance(expansion, dict) and 'recommendedSlots' in expansion:
            slim_atlas['expansion'] = {'recommendedSlots': expansion['recommendedSlots']}
        basic = atlas.get('basic')
        if isinstance(basic, dict):
            slim_basic = {}
            if 'id' in basic:
                slim_basic['id'] = basic['id']
            if 'tags' in basic:
                slim_basic['tags'] = basic['tags']
            if slim_basic:
                slim_atlas['basic'] = slim_basic
        atlas_skills = atlas.get('skills')
        if isinstance(atlas_skills, list):
            slim_skills = []
            for item in atlas_skills:
                if not isinstance(item, dict):
                    continue
                entry = {}
                for key in ('id', 'type', 'tags'):
                    if key in item:
                        entry[key] = item[key]
                if entry:
                    slim_skills.append(entry)
            slim_atlas['skills'] = slim_skills
        if slim_atlas:
            slim['atlas'] = slim_atlas
    return slim


def slim_battle_card_catalog_script(script_text):
    anchor = 'const data = '
    start = script_text.index(anchor) + len(anchor)
    data, end = json.JSONDecoder().raw_decode(script_text, start)
    slim_data = dict(data)
    slim_data['cards'] = [slim_battle_card(card) for card in data.get('cards', [])]
    compact_json = json.dumps(slim_data, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    return script_text[:start] + compact_json + script_text[end:]


def slim_battle_monster_catalog_script(script_text):
    anchor = 'const catalog = '
    start = script_text.index(anchor) + len(anchor)
    catalog, end = json.JSONDecoder().raw_decode(script_text, start)
    slim_catalog = dict(catalog)
    slim_cards = []
    for card in catalog.get('cards', []):
        slim = {}
        for key in ('id', 'number', 'name', 'form', 'chapter', 'chapterName', 'trait', 'formType', 'stats', 'img', 'battleImg'):
            if key in card:
                slim[key] = card[key]
        if isinstance(card.get('skills'), list):
            slim_skills = []
            for skill in card['skills']:
                if not isinstance(skill, dict):
                    continue
                entry = {}
                for key in ('id', 'name', 'type', 'annotation', 'cooldown', 'text'):
                    if key in skill:
                        entry[key] = skill[key]
                if entry:
                    slim_skills.append(entry)
            slim['skills'] = slim_skills
        slim_cards.append(slim)
    slim_catalog['cards'] = slim_cards
    compact_json = json.dumps(slim_catalog, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    return script_text[:start] + compact_json + script_text[end:]


def slim_existing_runtime(check=False):
    runtime_path = ROOT/'backend/model/catalogs/gacha_battle_runtime.json'
    bundle = load(runtime_path)
    scripts = list(bundle['scripts'])
    scripts[0] = slim_battle_card_catalog_script(scripts[0])
    scripts[1] = slim_battle_monster_catalog_script(scripts[1])
    bundle['scripts'] = scripts
    bundle['scriptHashes'] = [hashlib.sha256(text.encode()).hexdigest() for text in scripts]
    encoded = encode_compact(bundle)
    if check:
        if read(runtime_path) != encoded:
            raise ValueError('Battle runtime is not slimmed: ' + str(runtime_path))
        print(f'Verified slim battle runtime ({len(encoded.encode("utf-8"))} bytes).')
        return
    runtime_path.write_text(encoded, encoding='utf-8')
    print(f'Slimmed battle runtime to {len(encoded.encode("utf-8"))} bytes.')


def patch(text, old, new):
    if text.count(old) != 1:
        raise ValueError('Source anchor changed: '+old[:100])
    return text.replace(old, new)


def assigned_json(text, anchor):
    return json.JSONDecoder().raw_decode(text, text.index(anchor) + len(anchor))[0]


def transparent_portrait(path):
    from PIL import Image
    try:
        with Image.open(path) as image:
            if 'A' not in image.getbands():
                return False
            alpha = image.getchannel('A')
            low, high = alpha.getextrema()
            corners = (alpha.getpixel((0, 0)), alpha.getpixel((image.width - 1, 0)))
            return low <= 16 < high and max(corners) <= 16
    except OSError:
        return False


def card_effect_sources(source, identity):
    card = Path('content/cards') / identity
    for name in ('card-fx.json', 'direction.json', 'presentation.json'):
        config = card/'effects'/name
        if (source/config).is_file():
            yield config
    for path in (source/card/'assets/fx').glob('*/*'):
        if path.is_file() and CARD_FX_IMAGE.fullmatch(path.relative_to(source/card).as_posix()):
            yield path.relative_to(source)


def import_effects(source, ids, changes, assets, text_only):
    dest = Path('frontend/js/features/battle/fx')
    for name in ['card-fx-overrides.js', 'dream-motifs.js', 'eleven-motifs.js',
                 'layers.js', 'skills.js', 'spell-canvas.js']:
        changes[dest/name] = read(source/'fx'/name)
    # Keep the editable files and alternate takes alongside the active textures.
    files = {path: path for identity in ids for path in card_effect_sources(source, identity)}

    def add_asset(identity, filename):
        if identity not in ids or not CARD_FX_IMAGE.fullmatch(filename):
            raise ValueError(f'Invalid effect asset: {identity}/{filename}')
        path = Path('content/cards')/identity/filename
        files[path] = path

    effects = assigned_json(changes[dest/'card-fx-overrides.js'], 'root.FrostCardFxOverrides = ')
    for effect in effects:
        if effect['mode'] in ('sheet', 'gif'):
            add_asset(effect['cardId'], effect['file'])
        elif effect['mode'] == 'keyframes':
            for frame in effect['keyframes']:
                add_asset(effect['cardId'], frame['file'])
        else:
            raise ValueError('Unknown effect mode: '+effect['mode'])

    # The runtime plan lists only textures enabled by the workbench.
    dream = read(source/'fx/dream-textures.js')
    held = ast.literal_eval(dream.split('const heldSlugs=Object.freeze(', 1)[1].split(');', 1)[0])
    changes[dest/'dream-textures.js'] = patch(dream, 'create(cardId,skillKey,variant,onChange)',
                                              'create(cardId,skillKey,variant = "",onChange)')
    plans = assigned_json(read(source/'fx/eleven-asset-plans.js'), 'const plans = ')
    delivered = {}
    for identity, plan in plans.items():
        images = []
        for item in plan['images']:
            if item['status'] != 'delivered' or (identity == 'xs078' and item['slug'] in held):
                continue
            add_asset(identity, item['file'])
            image = {k: item[k] for k in ['slug', 'file', 'skillKey', 'status']}
            image['delivery'] = {'bounds': item['delivery']['bounds']}
            images.append(image)
        delivered[identity] = {'images': images}
    changes[dest/'eleven-asset-plans.js'] = 'globalThis.FrostElevenAssetPlans = '+encode(delivered).rstrip()+';\n'
    for skill in ['skill', 'xs039-skill-2']:
        for phase in ['cast', 'impact']:
            add_asset('xs039', f'assets/fx/{skill}/{phase}.webp')
    for name in ['status-atlas.png', 'shield-barriers.png']:
        files[Path('assets/battle')/name] = Path('fx/assets')/name
    dummy = Path('content/shared/training-dummy.svg')
    files[dummy] = dummy
    for target, origin in files.items():
        if not (source/origin).is_file():
            raise ValueError('Missing source effect: '+str(origin))
        if text_only and origin.suffix != '.json':
            if not (ROOT/target).is_file():
                raise ValueError('Text-only sync requires an existing asset: '+str(target))
        elif not (ROOT/target).is_file() or not filecmp.cmp(source/origin, ROOT/target, shallow=False):
            assets[target] = origin
    return len(effects), len(files)


def sync(source, check=False, text_only=False, comparison=None):
    changes, assets, report, hashes = {}, {}, [], {}
    cultivation = load(ROOT/'backend/model/catalogs/gacha_cultivation.json')
    roles = {'assault': 'sdps', 'sniper': 'sdps', 'caster': 'adps', 'control': 'support', 'healer': 'heal'}
    templates = {role: load(source/f'content/cards/{identity}/card.json')['skills']['skill'] for role, identity in [('sdps', 'c11'), ('adps', 'c01'), ('tank', 'c07'), ('heal', 'c02'), ('support', 'c03')]}
    ids = load(source/'content/cards/index.json')['ids']
    local_ids = load(ROOT/'content/cards/index.json')['ids']
    scripts = [read(source/f) for f in SCRIPTS]
    # The engine consumes the catalog while the UI imports the individual cards.
    cards = assigned_json(scripts[0], 'const data = ')['cards']
    catalog = {card['id']: card for card in cards}
    if len(catalog) != len(cards) or set(ids) != catalog.keys():
        raise ValueError('Workbench card catalog and index disagree')
    for identity in ids:
        if not re.fullmatch(r'[a-z][a-z0-9-]*', identity):
            raise ValueError('Invalid card ID: '+identity)
        rel = Path('content/cards')/identity/'card.json'
        card, old = load(source/rel), load(ROOT/rel) if (ROOT/rel).exists() else {}
        if card != catalog[identity]:
            raise ValueError('Workbench catalog disagrees with '+str(rel))
        if card['id'] != identity or card.get('combatStatus') != 'configured':
            raise ValueError('Incomplete source card: '+identity)
        hashes[rel.as_posix()] = hashlib.sha256((source/rel).read_bytes()).hexdigest()
        # Preserve the source rarity throughout gameplay and the atlas.
        source_rarity = card['rarity']
        card.pop('sourceRarity', None)
        role = roles.get(card['role'], card['role'])
        card['cultivationRole'] = old.get('cultivationRole', old.get('role', role))
        card['cultivationRole'] = roles.get(card['cultivationRole'], card['cultivationRole'])
        legacy_skill = old.get('skills', {}).get('skill', {})
        if old.get('availability') == 'preview' or not any(legacy_skill.get(k) for k in ['mult', 'healMult', 'shieldMult', 'teamAtkUp']):
            legacy_skill = templates[card['cultivationRole']]
        card['cultivationSkill'] = old.get('cultivationSkill', legacy_skill)
        cultivation['weapons'].setdefault(identity, {'name': card['name']+'·随身器具', 'stat': {'tank': 'def', 'heal': 'hp'}.get(card['cultivationRole'], 'atk')})
        if card['role'] not in cultivation['milestones']:
            cultivation['milestones'][card['role']] = cultivation['milestones'][role]
        for key in ['sources', 'legacyImages', 'matBonus', 'dupGain', 'milestone']:
            if key in old and (key != 'sources' or old[key]):
                card[key] = old[key]
        card.setdefault('sources', ['summon'])
        card.setdefault('dupGain', {'B': 8, 'A': 8, 'R': 8, 'SR': 15, 'S': 15, 'SSR': 25}[card['rarity']])
        if card['rarity'] in {'SR', 'SSR'} and 'voyage' in card.get('sources', []):
            card['sources'] = [s for s in card['sources'] if s != 'summon']
        card.setdefault('matBonus', 0)
        for field in ['img', 'battleImg']:
            relasset = Path(card[field])
            if not relasset.is_relative_to(Path('content/cards')/identity/'assets') or '..' in relasset.parts or relasset.suffix != '.webp':
                raise ValueError('Unscoped art path: '+str(relasset))
            if not (source/relasset).is_file():
                raise ValueError('Missing source asset: '+str(relasset))
            # Keep local artwork, repairing opaque placeholders in battle slots.
            if field == 'battleImg' and not text_only:
                if transparent_portrait(ROOT/relasset):
                    continue
                if not transparent_portrait(source/relasset):
                    raise ValueError('Invalid source battle portrait: '+str(relasset))
                assets[relasset] = relasset
            elif not (ROOT/relasset).is_file():
                if text_only:
                    raise ValueError('Text-only sync requires an existing asset: '+str(relasset))
                assets[relasset] = relasset
        fields = sorted(k for k in card.keys() | old.keys() if card.get(k) != old.get(k))
        changes[rel] = encode(card)
        report.append({'id': identity, 'name': card['name'], 'new': not old,
                       'changedFields': fields, 'promoted': old.get('availability') == 'preview',
                       'profile': card.get('combatProfile', 'legacy'), 'sources': card['sources'],
                       'sourceRarity': source_rarity, 'gameRarity': card['rarity']})
    changes[Path('content/cards/index.json')] = encode({'schemaVersion': 1, 'ids': ids+[i for i in local_ids if i not in ids]})
    cultivation_path = Path('backend/model/catalogs/gacha_cultivation.json')
    if cultivation != load(ROOT/cultivation_path):
        changes[cultivation_path] = encode(cultivation)
    effect_count, asset_count = import_effects(source, catalog, changes, assets, text_only)
    for f, text in zip(SCRIPTS, scripts):
        hashes[f] = hashlib.sha256(text.encode()).hexdigest()
    # Keep the live server equipment economy and the source's legacy base map.
    catalogs = {key: load(ROOT/f'backend/model/catalogs/gacha_{file}.json') for key, file in [('chips', 'chips_v4'), ('gems', 'gems'), ('curios', 'curios')]}
    for catalog in catalogs.values():
        catalog['qualities'] = [grade for grade in catalog['qualities'] if not grade.get('flat_only')]
    scripts[10] += '\nObject.assign(globalThis.FrostEquipmentCatalog,'+json.dumps(catalogs, ensure_ascii=False, separators=(',', ':'))+');\n'
    scripts[12] = patch(scripts[12], 'ctx.equipmentCounterplayHit=', "ctx.equipmentCut=cut;ctx.equipmentStrip=strip;ctx.equipmentCounterFactor=u=>1-cutValue(u,'counter_cut')/100;\n    ctx.equipmentCounterplayHit=")
    # Match-wide equipment counters survive consecutive tournament bouts.
    scripts[12] = patch(scripts[12], 'const immortalUsed={},teamRescueUsed={};', "const immortalUsed={},teamRescueUsed={};for(const u of initialUnits){immortalUsed[u.side]||=!!u.native?.carry?.teamImmortalUsed;teamRescueUsed[u.side]||=!!u.native?.carry?.teamRescueUsed;}\n    ctx.serverEquipmentCarry=u=>({teamImmortalUsed:!!immortalUsed[u.side],teamRescueUsed:!!teamRescueUsed[u.side]});")
    scripts[12] = scripts[12].replace('h.shieldRemoved=strip(t,value)', 'h.shield_removed=strip(t,value)')
    # Periodic damage cannot repeatedly trigger offensive equipment counters.
    scripts[13] = patch(scripts[13], '{special:true, power:pulse.power, noCrit:true}', '{special:true, power:pulse.power, noCrit:true, periodic:true}')
    # Serialise the actual formation slot even when no joinery unit is present.
    scripts[13] = patch(scripts[13], 'if(unit.equipment)result.equipment=', 'result.position=unit.slot;result.poison_layers=unit.dotT>0?(unit.poison_layers||0):0;\n    if(unit.status)result.monsterStates=Object.entries(unit.status).map(([id,s])=>({id,name:globalThis.FrostMonsterCombat?.labels?.[id]||id,turns:Math.max(0,Math.round(s.turns||0))}));\n    if(unit.equipment)result.equipment=')
    scripts[13] = patch(scripts[13], 'host.FrostEngine = api;', 'host.FrostEngine = api;\n  host.FrostServerCombatCore=Object.freeze({createCombat,act,initial,snapshot,initialUnit,impact,damage,tickStatuses,normalTarget,effectiveAttack,effectiveSpecial,seededRandom});')
    # Native PvE waves can contain a named card defender too. Initialise the
    # source modules when either side needs them, while retaining wave scopes.
    scripts[13] = patch(scripts[13], "const company=allies.some", "const participants=[...allies,...waves.flat()];\n    const company=participants.some")
    scripts[13] = patch(scripts[13], "!allies.some(u=>u.pvp||", "!participants.some(u=>u.pvp||")
    scripts[13] = patch(scripts[13], "if(allies.some(u=>u.card?.combatProfile==='formation'))", "if(participants.some(u=>u.card?.combatProfile==='formation'))")
    scripts[13] = patch(scripts[13], 'if(allies.some(u=>u.card?.round5Overhaul', 'if(participants.some(u=>u.card?.round5Overhaul')
    synergies = read(source/SYNERGIES)
    hashes[SYNERGIES] = hashlib.sha256(synergies.encode()).hexdigest()
    synergies = patch(synergies, '!allUnits().some(u => cfgOf(u))', '![...roster, ...waves.flat()].some(u => cfgOf(u))')
    scripts[13] = patch(scripts[13], 'function createCombat(allies,waves,rng,options={}) {', 'function createCombat(allies,waves,rng,options={}) {\n    for(const u of [...allies,...waves.flat()]){u.serverInitialRage=u.rage;u.rage=0;}')
    scripts[13] = patch(scripts[13], 'function equipCombat(context,allies,waves,rng){', 'function equipCombat(context,allies,waves,rng){\n    for(const u of [...allies,...waves.flat()]){u.sourceOpeningRage=u.rage;u.rage=Math.min(100,(u.serverInitialRage||0)+(u.native?.carry?.continuing?0:u.sourceOpeningRage));delete u.serverInitialRage;}')
    # Paid awakening routes also apply when every equipment slot is empty.
    scripts[13] = patch(scripts[13], 'if(![...allies,...waves.flat()].some(u=>u.equipment))return context;', '')
    scripts[16] = patch(scripts[16], 'let insideMonster=false;', 'let insideMonster=false;let activeMonsterSkill=null;')
    scripts[16] = patch(scripts[16], 'monster:true,detail:e', "skill_key:activeMonsterSkill?.id||e.skill||'',monster:true,detail:e")
    scripts[16] = patch(scripts[16], 'passive:true,targets:[hit],monster:true', "passive:true,skill_key:activeMonsterSkill?.id||'',targets:[hit],monster:true")
    scripts[16] = patch(scripts[16], 'const chosen=b.choose(u);const success=chosen&&b.cast(u,chosen.id);', 'const chosen=b.choose(u);let success;activeMonsterSkill=chosen;try{success=chosen&&b.cast(u,chosen.id);}finally{activeMonsterSkill=null;}')
    scripts[16] = patch(scripts[16], "skill:chosen?.type==='主动',skill_name", "skill_key:chosen?.id,skill:chosen?.type==='主动',skill_name")
    scripts[16] = patch(scripts[16], 'const n=R.shareDamage(b,a,t,Math.round(amount*(o.scaled?1:b.copyScale??1)),o);', 'const n=R.shareDamage(b,a,t,Math.round(amount*(o.scaled?1:b.copyScale??1)*(o.counter||o.reflection?(ctx.equipmentCounterFactor?.(a)??1):1)),o);')
    scripts[18] = patch(scripts[18], "if(a.girlId.startsWith('xs'))v*=", "if(a.girlId.startsWith('xs')&&!o.hostAwakening)v*=")
    scripts[18] = patch(scripts[18], "if(u.maxHp<1)throw Error('服务器生命无效');", "u.rage=Math.min(100,u.rage+(u.sourceOpeningRage||0));if(u.maxHp<1)throw Error('服务器生命无效');")
    scripts[18] = patch(scripts[18], "const old=Object.fromEntries(['adjustDamage'", """// Scale the tower's enemies after equipment and floor effects resolve.
      for(const u of all.filter(unit=>unit.side==='enemy')){
        const strength=.8;
        u.hp=u.maxHp=Math.max(1,Math.round(u.maxHp*strength));
        for(const stat of ['atk','spAtk','def','spDef','spd','shield'])u[stat]*=strength;
      }
      const old=Object.fromEntries(['adjustDamage'""")
    # A server-owned adapter is appended after source rules in every runtime.
    adapters = [read(ROOT/'backend/runtime'/name) for name in (
        'migration.js', 'battle-report.js', 'combat.js', 'cultivation.js', 'star-growth.js',
        'role-awakening.js', 'equipment-counterplay.js')]
    from star_growth_runtime import patch as patch_star_growth
    patch_star_growth(scripts)
    import runpy
    patch_equipment = runpy.run_path(str(Path(__file__).with_name('sync-equipment-quality.py')))['patch_rules']
    scripts[11] = patch_equipment(scripts[11])
    scripts[0] = slim_battle_card_catalog_script(scripts[0])
    scripts[1] = slim_battle_monster_catalog_script(scripts[1])
    scripts.extend([synergies, *adapters])
    bundle = {
        'sourceCombatVersion': 'workbench-20261212',
        'hashes': {f: hashes[f] for f in [*SCRIPTS, SYNERGIES]},
        'scripts': scripts,
        'scriptHashes': [hashlib.sha256(text.encode()).hexdigest() for text in scripts],
    }
    changes[Path('backend/model/catalogs/gacha_battle_runtime.json')] = encode_compact(bundle)
    changed = [str(p) for p, value in changes.items() if not (ROOT/p).exists() or read(ROOT/p) != value]
    if check:
        if changed or assets:
            raise ValueError('Battle import out of date: '+', '.join(changed+list(map(str, assets))))
        print(f'Verified {len(ids)} cards, {effect_count} effects, {asset_count} asset paths and the shared battle runtime.')
        return
    for p, origin in assets.items():
        target = ROOT/p
        target.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as temp:
            pending = Path(temp.name)
        try:
            shutil.copyfile(source/origin, pending)
            pending.replace(target)
        finally:
            pending.unlink(missing_ok=True)
    for p, value in changes.items():
        if (ROOT/p).exists() and read(ROOT/p) == value:
            continue
        (ROOT/p).parent.mkdir(parents=True, exist_ok=True)
        (ROOT/p).write_text(value, encoding='utf-8')
    if comparison:
        comparison.parent.mkdir(parents=True, exist_ok=True)
        comparison.write_text(encode({'sourceCount': len(ids), 'previousCount': len(local_ids), 'newCount': sum(c['new'] for c in report), 'promotedCount': sum(c['promoted'] for c in report), 'imagesInspected': not text_only, 'cards': report, 'sourceHashes': hashes}), encoding='utf-8')
    print(f'Synchronized {len(ids)} cards, {effect_count} effects and the shared battle runtime. Copied {len(assets)} assets.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, nargs='?')
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--slim-runtime', action='store_true', help='Slim backend/model/catalogs/gacha_battle_runtime.json in place.')
    parser.add_argument('--comparison', type=Path, help='Write the optional import comparison to this JSON file.')
    parser.add_argument('--text-only', action='store_true', help='Never read or copy image bytes; fail if an asset is missing.')
    args = parser.parse_args()
    if args.slim_runtime:
        slim_existing_runtime(args.check)
    else:
        if args.source is None:
            parser.error('the following arguments are required: source (or pass --slim-runtime)')
        sync(args.source.resolve(), args.check, args.text_only, args.comparison)
