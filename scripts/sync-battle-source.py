"""Import the battle workbench's rules, cards, effects and per-card source files.

Acquisition policy and legacy asset aliases belong to this game. Back up a
working tree before importing; --check compares without modifying anything.
Only effective battle media are imported. Audio and authoring notes stay private.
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
import subprocess
import runpy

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
        'job04', 'job05', 'job06', 'job07', 'job08', 'job09', 'job10', 'job11',
        'job12', 'job19', 'job20', 'job23', 'job24', 'job25', 'sentry26',
        'resonance26', 'legion27', 'roleName', 'codexStat',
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


def apply_battle_contract(bundle):
    """Upgrade both new imports and the embedded server scripts, never player saves."""
    scripts = bundle['scripts']
    max_level = load(ROOT/'backend/model/catalogs/gacha_catalog.json')['GROWTH']['maxLevel']
    if type(max_level) is not int or max_level < 1:
        raise ValueError('Invalid card level cap')

    def upgrade(index, before, after):
        text = scripts[index]
        if text.count(before) + text.count(after) != 1:
            raise ValueError('Battle contract anchor changed: '+before[:90])
        scripts[index] = text.replace(before, after)

    # Only the Go curio projector emits null placeholders. Count them for the
    # slot cap and preserve their positions for the unlock levels and weights.
    upgrade(11, "i.modules=unique(input.modules??[],Object.keys(r.conversion),'奇物模块',Math.max(0,r.qualities[q].lines-2));",
            """const modules=input.modules??[],limit=Math.max(0,r.qualities[q].lines-2);
      if(!Array.isArray(modules)||modules.length>limit)throw Error('奇物模块选择无效');
      unique(modules.filter(k=>k!==null),Object.keys(r.conversion),'奇物模块',limit);
      i.modules=[...modules];""")
    upgrade(11, 'if(i.level>=[1,50,100,150][n])add(bonus,',
            'if(k!==null&&i.level>=[1,50,100,150][n])add(bonus,')
    # Freeze the capped burn at application. Detonation and role awakening
    # both read the stored damage and must not reuse the boss health pool.
    upgrade(12, "targetHP:end?c(a,'burn_target_hp'):0,healBlock:",
            "targetHP:end&&!ctx.worldBurn?c(a,'burn_target_hp'):0,healBlock:")
    upgrade(12, "/100),until:ctx.round+(end?2+c(a,'burn_duration'):3),end,leech:",
            "/100)+(end&&ctx.worldBurn?ctx.worldBurn(a,t,c(a,'burn_target_hp')):0),until:ctx.round+(end?2+c(a,'burn_duration'):3),end,leech:")
    upgrade(18, 'const source=input.nativeUnits.find(x=>x.unit?.slot===u.initialSlot),v=source?.unit;',
            'const source=input.nativeUnits[u.initialSlot],v=source?.unit;')
    upgrade(18, "if(source.skills&&u.girlId.startsWith('c'))", "if(source.skills&&u.girlId.startsWith('c')&&!u.card.combatProfile)")
    upgrade(18, 'skills:copy(source.skills)', 'skills:root.FrostNativeBattle.trainedSkills(u.card,source.skills)')
    # Resolve equipment descriptors first, then restore native stats before
    # initializing the source's passives (e.g. xs049 resistance, xs080 partner).
    upgrade(18, '},extend(ctx,all,rng,H){\n      if(input.nativeUnits){',
            '},prepareNative(all){\n      if(input.nativeUnits){')
    upgrade(18, 'u.rage=Math.min(100,u.rage+(u.sourceOpeningRage||0));',
            '// Opening rage is applied by createCombat.\n          ')
    upgrade(18, '      }\n      const b=mixed.extend(ctx,all,rng,H,stage.environment);',
            '      }\n    },extend(ctx,all,rng,H){\n      const b=mixed.extend(ctx,all,rng,H,stage.environment);')
    # Only legacy C cards take already-trained multipliers from Go. Reworked
    # cards use the module's damage formula and need the separate training bonus.
    upgrade(18, "if(a.girlId.startsWith('xs')&&!o.hostAwakening)",
            "if((a.girlId.startsWith('xs')||a.card?.combatProfile)&&!o.hostAwakening)")
    upgrade(18, '!v||v.girlId!==u.girlId||!Number.isInteger(v.level)||v.level<1||v.level>150',
            f'!v||v.slot!==u.initialSlot||v.girlId!==u.girlId||!Number.isInteger(v.level)||v.level<0||v.level>{max_level}')
    bundle['battleContractVersion'] = 2
    bundle['scriptHashes'] = [hashlib.sha256(text.encode()).hexdigest() for text in scripts]


def refresh_battle_contract(check):
    runtime = ROOT/'backend/model/catalogs/gacha_battle_runtime.json'
    bundle = load(runtime)
    apply_battle_contract(bundle)
    encoded = encode_compact(bundle)
    if check:
        if read(runtime) != encoded:
            raise ValueError('Stale battle input contract or script fingerprints')
    else:
        runtime.write_text(encoded, encoding='utf-8')
    print('Verified battle input contract' if check else 'Updated battle input contract')


def assigned_json(text, anchor):
    return json.JSONDecoder().raw_decode(text, text.index(anchor) + len(anchor))[0]


# The workbench retired equipment and the full tower. Keep the live game
# modules at their existing indices (also consumed by the economy sync tools).
GAME_MODULES = {3, 10, 11, 12, 17, 18}
EDITIONS = ['battle/'+name+'.js' for name in (
    'editions', 'batch19', 'batch05', 'batch20', 'breakwater', 'surge06', 'prism07',
    'zenith08', 'eclipse12', 'abyss10', 'tide11', 'vigil09', 'rift23', 'veil24',
    'recast25', 'resonance26', 'legion27')]


def resolve_cards(source):
    result = subprocess.run(['node', str(ROOT/'scripts/resolve-battle-cards.cjs'),
                             str(source), *EDITIONS], check=True, stdout=subprocess.PIPE)
    return json.loads(result.stdout)


def bridge_engine(scripts):
    # Keep live equipment hooks on the new attack, healing and shield paths.
    def add(index, anchor, extra):
        scripts[index] = patch(scripts[index], anchor, anchor+extra)

    add(4, 'ctx.onActualHeal?.(source,target,gain,false);', 'ctx.equipmentOverflow?.(source,target,full,gain);')
    add(5, 'ctx.onActualHeal?.(a,t,value,false);', '\n      ctx.equipmentOverflow?.(a,t,full,value);')
    scripts[5] = patch(scripts[5], 'if (burn(t))', 'if (burn(t) || ctx.hasEquipmentBurn?.(t))')
    add(9, 'ctx.onActualHeal?.(a,t,value,derived);', 'ctx.equipmentOverflow?.(a,t,full,value);')
    add(13, 'actor.cr+(context?.criticalBonus?.(actor)||0)', '+(context?.equipmentCrit?.(actor,target,options)||0)')
    add(13, 'mitigation * (crit ? ', 'context?.equipmentCritDamage?.(actor,target,options) ?? ')
    add(13, 'context?.onActualHeal?.(actor,target,heal,false);', '\n    context?.equipmentOverflow?.(actor,target,rawHeal,heal);')
    add(13, 'hit.overflow = amount - absorbed - healthDamage;', '\n    if(shieldRemoved)hit.shieldRemoved=shieldRemoved;')
    add(13, 'encounter?.prepare?.(all);', '\n    const loadout=prepareEquipment(all,equipment);\n    encounter?.prepareNative?.(all);')
    add(13, 'const report=metricsOnly?{rounds:0}:makeReport(allies,[rivals]);', '\n    if(loadout)report.equipment=loadout;')
    add(13, 'const waves = buildWaves(preset);', '\n    const loadout=prepareEquipment([...allies,...waves.flat()],equipment);')
    add(13, 'const report = makeReport(allies, waves);', '\n    if(loadout)report.equipment=loadout;')
    for index in (13, 16):
        scripts[index] = scripts[index].replace('adjustDefense', 'equipmentDefense')
    engine = scripts[13]
    for old, new in (
        ('const absorbed = Math.min(target.shield, amount);',
         'const shieldRemoved=amount>0&&!options.skipEquipmentCounterplay?(context?.equipmentCounterplayHit?.(actor,target,options)||0):0;\n    const absorbed = Math.min(target.shield, amount);'),
        ('    return result;\n  }\n\n  function impact', '    if(unit.equipment)result.equipment=JSON.parse(JSON.stringify(unit.equipment.state));\n    return result;\n  }\n\n  function impact'),
        ('const formations=allies.some', 'const participants=[...allies,...waves.flat()];\n    const formations=participants.some'),
        ('const company=formations||allies.some', 'const company=formations||participants.some'),
        ('!allies.some(u=>u.pvp||', '!participants.some(u=>u.pvp||'),
        ('if(allies.some(u=>u.card?.round5Overhaul', 'if(participants.some(u=>u.card?.round5Overhaul'),
        ("u.girlId==='c13'))return context;", "u.girlId==='c13'))return equipCombat(context,allies,waves,rng);"),
        ('formationPlans={}, growthProfiles', 'formationPlans={},equipment, growthProfiles'),
        ('formationPlans,growthProfiles});', 'formationPlans,equipment,growthProfiles});'),
        ('teamLevel,enemyLevel,growthProfiles,encounter', 'teamLevel,enemyLevel,equipment,growthProfiles,encounter'),
        ('    return combat;\n  }', """    return equipCombat(combat,allies,waves,rng);
  }
  function equipCombat(context,allies,waves,rng){
    for(const u of [...allies,...waves.flat()]){
      u.sourceOpeningRage=u.rage;
      u.rage=Math.min(100,(u.serverInitialRage||0)+(u.native?.carry?.continuing?0:u.sourceOpeningRage));
      delete u.serverInitialRage;
    }
    return host.FrostEquipment.extend(context||createJoinery(allies,waves,rng,true),allies,waves,rng,{impact,damage,snapshot,normalTarget,effectiveAttack});
  }
  function prepareEquipment(units,config){
    if(config===undefined)return null;
    const normalized=host.FrostEquipmentRules.normalize(config);
    for(const [side,rows] of Object.entries(normalized))for(const slot of Object.keys(rows))
      if(!units.some(u=>u.side===side&&(u.initialSlot??u.slot)===Number(slot)))throw Error('Invalid equipment position');
    return host.FrostEquipment.prepare(units,normalized);
  }"""),
    ):
        engine = patch(engine, old, new)
    scripts[13] = engine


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
        if effect['mode'] == 'action':
            continue
        if effect['mode'] in ('sheet', 'gif', 'choreography'):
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
    manifest = read(source/'content/monsters/sequences.js')
    changes[Path('content/monsters/sequences.js')] = manifest
    changes[Path('frontend/js/data/monster-sequences.js')] = manifest
    return len(effects), len(files)


def sync(source, check=False, text_only=False, comparison=None):
    changes, assets, report, hashes = {}, {}, [], {}
    cultivation = load(ROOT/'backend/model/catalogs/gacha_cultivation.json')
    roles = {'assault': 'sdps', 'sniper': 'sdps', 'caster': 'adps', 'control': 'support', 'healer': 'heal', 'assassin': 'sdps'}
    templates = {role: load(source/f'content/cards/{identity}/card.json')['skills']['skill'] for role, identity in [('sdps', 'c11'), ('adps', 'c01'), ('tank', 'c07'), ('heal', 'c02'), ('support', 'c03')]}
    ids = load(source/'content/cards/index.json')['ids']
    local_ids = load(ROOT/'content/cards/index.json')['ids']
    previous = load(ROOT/'backend/model/catalogs/gacha_battle_runtime.json')
    scripts = [previous['scripts'][i] if i in GAME_MODULES else read(source/f)
               for i, f in enumerate(SCRIPTS)]
    resolved = resolve_cards(source)
    runpy.run_path(str(ROOT/'scripts/workbench-effects.py'))['build'](source, resolved, changes)
    effective = {c['id']: {k: v for k, v in c.items() if v is not None} for c in resolved['cards']}
    if ids != local_ids or list(effective) != ids or len(ids) != len(set(ids)):
        raise ValueError('Review card ID additions, removals or reordering before release')
    star_route = runpy.run_path(str(ROOT/'scripts/sync-catalog.py'))['star_route']
    rarities = load(ROOT/'backend/model/catalogs/gacha_catalog.json')['RARITY']
    routes = cultivation['star_growth']['routes']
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
        card = effective[identity]
        source_rarity = card['rarity']
        if any(card.get(k) != old.get(k) for k in ('id', 'rarity', 'initialStars', 'name')):
            raise ValueError('Review changed account identity: '+identity)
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
        for key in ['sources', 'legacyImages', 'dupGain', 'starRoute']:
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
        # Preserve purchased routes even when the combat job or attack type changed.
        if star_route(card, rarities) != routes[identity]:
            card['starRoute'] = routes[identity]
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
    for i, (f, text) in enumerate(zip(SCRIPTS, scripts)):
        if i not in GAME_MODULES:
            hashes[f] = hashlib.sha256(text.encode()).hexdigest()
    for f in EDITIONS:
        hashes[f] = hashlib.sha256(read(source/f).encode()).hexdigest()
    # Compile each kit exactly once. The server still needs the action handlers
    # but cannot read a browser URL, select a review variant or redress a kit.
    anchor = 'const data = '
    start = scripts[0].index(anchor)+len(anchor)
    raw, end = json.JSONDecoder().raw_decode(scripts[0], start)
    raw['cards'] = list(effective.values())
    scripts[0] = scripts[0][:start]+encode_compact(raw).strip()+scripts[0][end:]
    rules = '\n'.join(read(source/f) for f in EDITIONS)
    rules = rules.replace('new URLSearchParams(root.location?.search)', '({get:()=>null})')
    roster = patch(scripts[2], 'if (window.FrostEditions?.mixed) return window.FrostEditions.dress(card);',
                   'if (window.FrostEditions?.mixed) return card;')
    scripts[2] = rules+'\n'+roster
    bridge_engine(scripts)
    # Pulse detonations are direct hits for card rules (including xs128's
    # damage reduction), but must not repeatedly trigger equipment counters.
    scripts[13] = patch(scripts[13], '{special:true, power:pulse.power, noCrit:true}', '{special:true, power:pulse.power, noCrit:true, skipEquipmentCounterplay:true}')
    # Serialise the actual formation slot even when no joinery unit is present.
    scripts[13] = patch(scripts[13], 'if(unit.equipment)result.equipment=', 'result.position=unit.slot;result.poison_layers=unit.dotT>0?(unit.poison_layers||0):0;\n    if(unit.status)result.monsterStates=Object.entries(unit.status).map(([id,s])=>({id,name:globalThis.FrostMonsterCombat?.labels?.[id]||id,turns:Math.max(0,Math.round(s.turns||0))}));\n    if(unit.equipment)result.equipment=')
    scripts[13] = patch(scripts[13], 'host.FrostEngine = api;', 'host.FrostEngine = api;\n  host.FrostServerCombatCore=Object.freeze({createCombat,act,initial,snapshot,initialUnit,impact,damage,tickStatuses,normalTarget,effectiveAttack,effectiveSpecial,seededRandom});')
    # Native PvE waves can contain a named card defender too. Initialise the
    # source modules when either side needs them, while retaining wave scopes.
    synergies = read(source/SYNERGIES)
    hashes[SYNERGIES] = hashlib.sha256(synergies.encode()).hexdigest()
    synergies = patch(synergies, '!allUnits().some(u => cfgOf(u))', '![...roster, ...waves.flat()].some(u => cfgOf(u))')
    # Native rows carry equipment/host shields only. Reuse the active source
    # buildTeam condition, including its job exclusions, on fresh encounters.
    shield, = re.findall(r'const shield = (.+?Math\.floor\(stats\.hp \* 4 / 100\) : 0);', scripts[13])
    scripts[13] = patch(scripts[13], 'function createCombat(allies,waves,rng,options={}) {',
                        'function openingShield(card,stats){return '+shield+';}\n  ' + """function createCombat(allies,waves,rng,options={}) {
    for(const u of [...allies,...waves.flat()]){
      if(u.native && u.card && u.alive && !u.native.carry?.continuing)
        u.shield+=openingShield(u.card,{hp:u.maxHp});
      u.serverInitialRage=u.rage;u.rage=0;
    }""")
    scripts[16] = patch(scripts[16], 'let insideMonster=false;', 'let insideMonster=false;let activeMonsterSkill=null;')
    scripts[16] = patch(scripts[16], 'monster:true,detail:e', "skill_key:activeMonsterSkill?.id||e.skill||'',monster:true,detail:e")
    scripts[16] = patch(scripts[16], 'passive:true,targets:[hit],monster:true', "passive:true,skill_key:activeMonsterSkill?.id||'',targets:[hit],monster:true")
    scripts[16] = patch(scripts[16], 'const chosen=b.choose(u);const success=chosen&&b.cast(u,chosen.id);', 'const chosen=b.choose(u);let success;activeMonsterSkill=chosen;try{success=chosen&&b.cast(u,chosen.id);}finally{activeMonsterSkill=null;}')
    scripts[16] = patch(scripts[16], "skill:chosen?.type==='主动',skill_name", "skill_key:chosen?.id,skill:chosen?.type==='主动',skill_name")
    scripts[16] = patch(scripts[16], 'const n=R.shareDamage(b,a,t,Math.round(amount*(o.scaled?1:b.copyScale??1)),o);', 'const n=R.shareDamage(b,a,t,Math.round(amount*(o.scaled?1:b.copyScale??1)*(o.counter||o.reflection?(ctx.equipmentCounterFactor?.(a)??1):1)),o);')
    # A server-owned adapter is appended after source rules in every runtime.
    adapters = [read(ROOT/'backend/runtime'/name) for name in (
        'migration.js', 'battle-report.js', 'combat.js', 'cultivation.js', 'star-growth.js',
        'role-awakening.js', 'equipment-counterplay.js')]
    from star_growth_runtime import patch as patch_star_growth
    patch_star_growth(scripts)
    patch_equipment = runpy.run_path(str(Path(__file__).with_name('sync-equipment-quality.py')))['patch_rules']
    scripts[11] = patch_equipment(scripts[11])
    scripts[0] = slim_battle_card_catalog_script(scripts[0])
    scripts[1] = slim_battle_monster_catalog_script(scripts[1])
    scripts.extend([synergies, *adapters])
    bundle = {
        'sourceCombatVersion': 'workbench-20261229',
        'hashes': {f: value for f, value in hashes.items() if f.endswith('.js')},
        'scripts': scripts,
    }
    apply_battle_contract(bundle)
    changes[Path('backend/model/catalogs/gacha_battle_runtime.json')] = encode_compact(bundle)
    changed = [str(p) for p, value in changes.items() if not (ROOT/p).exists() or read(ROOT/p) != value]
    if not text_only:
        runpy.run_path(str(ROOT/'scripts/workbench-media.py'))['media'](source, check)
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
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--slim-runtime', action='store_true', help='Slim backend/model/catalogs/gacha_battle_runtime.json in place.')
    mode.add_argument('--battle-contract', action='store_true', help='Update the embedded battle input contract without importing assets.')
    parser.add_argument('--comparison', type=Path, help='Write the optional import comparison to this JSON file.')
    parser.add_argument('--text-only', action='store_true', help='Never read or copy image bytes; fail if an asset is missing.')
    args = parser.parse_args()
    if args.battle_contract:
        refresh_battle_contract(args.check)
    elif args.slim_runtime:
        slim_existing_runtime(args.check)
    else:
        if args.source is None:
            parser.error('the following arguments are required: source (or pass --slim-runtime)')
        sync(args.source.resolve(), args.check, args.text_only, args.comparison)
