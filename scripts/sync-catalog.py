"""Compile card-owned data into the browser display catalog and Go embedded catalog."""
from pathlib import Path
import argparse
import hashlib
import json
import re
import sys


ROOT = Path(__file__).resolve().parents[1]
GROUPS = {'cards': 'card.json', 'enemies': 'enemy.json', 'bosses': 'boss.json'}


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'), parse_constant=lambda value: fail('Non-finite JSON number: '+value))


def fail(message):
    raise ValueError(message)


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)


def star_route(girl, rarity):
    skill = girl.get('cultivationSkill') or girl['skills']['skill']
    role = girl['role']
    attack = 'spAtk' if girl['atkType'] == 'magic' else 'atk'
    if not girl.get('combatProfile') and (skill.get('healMult') or skill.get('shieldMult')):
        attack = 'atk'
    defense = 'spDef' if girl['base'].get('spDef', 0) > girl['base']['def'] else 'def'
    other = 'def' if defense == 'spDef' else 'spDef'
    if skill.get('healMult') and skill.get('shieldMult'):
        sequence = [(attack, 7), ('hp', 5), ('spd', 3), ('res', 5), (attack, 6), (defense, 4)]
    elif skill.get('extraTurn'):
        sequence = [('spd', 4), (attack, 6), ('res', 4), ('hp', 5), ('spd', 3), (attack, 5)]
    elif skill.get('healMult') or role in ('healer', 'heal'):
        sequence = [(attack, 6), ('spd', 3), ('hp', 5), ('res', 4), (attack, 5), ('spDef', 5)]
    elif skill.get('shieldMult') and not skill.get('taunt'):
        sequence = [(attack, 6), ('spd', 3), ('res', 4), (defense, 5), ('hp', 5), (attack, 5)]
    elif skill.get('shieldMult') or skill.get('taunt'):
        sequence = [('hp', 6), (attack, 5), (defense, 6), ('res', 4), (other, 5), ('spd', 2)]
    elif role == 'tank':
        sequence = [(defense, 6), ('hp', 7), (other, 5), ('res', 4), ('hp', 5), (attack, 4)]
    elif role == 'control' or any(skill.get(k) for k in ('stunChance', 'slow', 'defBreak', 'rageDrain')):
        sequence = [('ehr', 5), ('spd', 4), (attack, 5), ('hp', 4), ('ehr', 4), (defense, 4)]
    elif role == 'support' or skill.get('teamAtkUp'):
        sequence = [('spd', 4), ('res', 4), ('hp', 6), (defense, 5), (attack, 4), (other, 4)]
    elif skill.get('dotPct'):
        sequence = [(attack, 6), ('ehr', 4), ('spd', 3), ('hp', 5), (attack, 5), (defense, 4)]
    elif skill.get('ignoreDefPct'):
        sequence = [(attack, 6), ('cr', 4), ('cd', 7), (attack, 5), ('spd', 3), ('hp', 4)]
    elif skill.get('target') == 'allEnemies':
        sequence = [(attack, 5), ('spd', 3), ('cr', 3), ('hp', 4), (attack, 6), ('cd', 6)]
    elif role == 'sniper' or skill.get('hits', 0) > 1:
        sequence = [('cr', 4), (attack, 5), ('cd', 7), ('spd', 3), (attack, 5), ('hp', 4)]
    else:
        sequence = [(attack, 6), ('cd', 7), ('cr', 3), (defense, 4), (attack, 5), ('spd', 3)]
    start = girl.get('initialStars') or rarity[girl['rarity']]['baseStar']
    if 'starRoute' in girl:
        route = girl['starRoute']
        if len(route) != 12-start or any(node.get('star') != star or node.get('stat') not in ('hp','atk','spAtk','def','spDef','spd','cr','cd','ehr','res') or type(node.get('percent')) != int or not 1 <= node['percent'] <= 9 for star, node in enumerate(route,start+1)):
            fail('Invalid custom star route: '+girl['id'])
        return route
    return [{'star': star, 'stat': stat, 'percent': min(9, value + (star >= 9) + (star == 12))}
            for star in range(start + 1, 13) for stat, value in [sequence[(star-start-1) % len(sequence)]]]


def load_units(root=ROOT):
    groups, aliases, all_ids = {}, {}, set()
    world = read_json(root/'backend/model/catalogs/gacha_world.json')
    reserved_world = {card['id']: card['name'] for card in world.get('next_roster', [])}
    for group, filename in GROUPS.items():
        index = read_json(root/'content'/group/'index.json')
        ids = index.get('ids')
        if index.get('schemaVersion') != 1 or not isinstance(ids, list) or not ids:
            fail('Invalid unit index: '+group)
        units = []
        for identity in ids:
            if not isinstance(identity, str) or not re.fullmatch(r'[a-z][a-z0-9-]*', identity) or identity in all_ids:
                fail('Invalid or duplicate unit ID in '+group)
            all_ids.add(identity)
            directory = root/'content'/group/identity
            unit = read_json(directory/filename)
            if unit.get('id') != identity or not unit.get('name'):
                fail('Unit ID/name does not match its directory: '+identity)
            forms = [unit]
            if group == 'bosses' and 'phase' in unit:
                forms.append(unit['phase'])
            for form in forms:
                for field in ('img', 'battleImg'):
                    image = form.get(field, '')
                    path = (root/image).resolve()
                    if not image or not path.is_relative_to((directory/'assets').resolve()) or path.suffix != '.webp' or not path.is_file():
                        fail('Missing or unscoped '+field+' for '+identity)
                if group != 'cards' and not all(re.fullmatch(r'#[0-9a-fA-F]{6}', form.get(key, '')) for key in ('fxColor', 'fxAccent')):
                    fail('Invalid enemy palette: '+identity)
            for old, target in unit.pop('legacyImages', {}).items():
                if old in aliases or not old.startswith('assets/') or '..' in Path(old).parts or not (root/target).resolve().is_relative_to((directory/'assets').resolve()) or not (root/target).is_file():
                    fail('Invalid legacy image mapping for '+identity)
                aliases[old] = target
            if group == 'cards':
                if unit.get('rarity') not in {'B', 'A', 'R', 'S', 'SR', 'SSR'} or not all(name in unit.get('skills', {}) for name in ('normal', 'skill')):
                    fail('Invalid rarity or skills for '+identity)
                if unit.get('atlas', {}).get('rarity', unit['rarity']) != unit['rarity']:
                    fail('Atlas/gameplay rarity mismatch for '+identity)
                sources = unit.get('sources', ['summon'])
                if unit['rarity'] in {'SR', 'SSR'} and 'voyage' in sources and 'summon' in sources:
                    fail('Farmable high-rarity card cannot enter permanent summon: '+identity)
                preview = unit.get('availability') == 'preview'
                if unit.get('availability') not in {None, 'preview'}:
                    fail('Unknown card availability: '+identity)
                if preview:
                    if sources != [] or unit.get('development', {}).get('status') != 'reference-only':
                        fail('Preview cards must have no acquisition sources: '+identity)
                    units.append(unit)
                    continue
                if identity in reserved_world and (unit['name'] != reserved_world[identity] or unit['rarity'] != 'SSR' or sources != ['world']):
                    fail('Reserved rotation hero must be an exclusive world SSR: '+identity)
                if not isinstance(sources, list) or not sources or not all(isinstance(source, str) and source in {'summon', 'world', 'voyage', 'growth', 'starter', 'crew', 'choice', 'shop'} for source in sources) or len(sources) != len(set(sources)):
                    fail('Invalid acquisition sources for '+identity)
                if 'world' in sources and unit['rarity'] == 'SR' or 'starter' in sources and unit['rarity'] != 'SSR':
                    fail('Invalid acquisition rarity for '+identity)
            elif unit.get('boss') != (group == 'bosses'):
                fail('Enemy/boss folder classification mismatch: '+identity)
            units.append(unit)
        found = {path.parent.name for path in (root/'content'/group).glob('*/'+filename)}
        if found != set(ids):
            fail('Unit index must include every '+filename+' in '+group)
        groups[group] = units
    followers = {unit['id'] for unit in groups['enemies']}
    for boss in groups['bosses']:
        escorts = boss.get('escorts', [])
        if len(escorts) != 2 or len(set(escorts)) != 2 or not set(escorts) <= followers:
            fail('Invalid boss escort pair: '+boss['id'])
    return groups, aliases


def generated_block(name, value):
    return f'// BEGIN GENERATED {name} — run python scripts/sync-catalog.py\nconst {name} = {encode(value)};\n// END GENERATED {name}'


def replace_block(source, name, value):
    pattern = rf'// BEGIN GENERATED {name}[^\n]*\n.*?// END GENERATED {name}'
    block = generated_block(name, value)
    if re.search(pattern, source, re.S):
        return re.sub(pattern, lambda match: block, source, count=1, flags=re.S)
    pattern = rf'^const {name} = \[.*?^\];'
    result, count = re.subn(pattern, lambda match: block, source, count=1, flags=re.S | re.M)
    if count != 1:
        fail('Cannot locate generated catalog section: '+name)
    return result


# Synchronous battle, workshop and training code needs the complete skill
# descriptors. Character prose is read only from the codex's story tab.
ATLAS_INDEX = ('id', 'number', 'name', 'title', 'rarity', 'role', 'roleLabel',
               'element', 'elementLabel', 'color', 'group', 'faction', 'origin',
               'address', 'skills', 'basic', 'highStars', 'counter', 'designNote',
               'implementationNote', 'storyLinks')
STORY_FIELDS = ('biography', 'appearance', 'event', 'abilities', 'stats', 'statNote')


def browser_cards(cards):
    index, stories = [], {}
    for card in cards:
        identity = card['id']
        atlas = card.get('atlas')
        if not isinstance(atlas, dict) or identity in stories:
            fail('Missing or duplicate atlas: '+identity)
        summary = {key: atlas[key] for key in ATLAS_INDEX if key in atlas}
        summary['abilities'] = [{'name': item['name']} for item in atlas.get('abilities', [])]
        # Art production metadata and prior design revisions are not UI inputs.
        entry = {k: v for k, v in card.items() if k not in (
            'art', 'round5Overhaul', 'round6Overhaul', 'round7Overhaul')}
        index.append({**entry, 'atlas': summary})
        stories[identity] = {key: atlas[key] for key in STORY_FIELDS if key in atlas}
    def compact(data):
        return json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    version = hashlib.sha256(compact(stories).encode('utf-8')).hexdigest()[:16]
    payload = compact({'version': version, 'cards': stories})+'\n'
    block = ('// BEGIN GENERATED GIRLS — run python scripts/sync-catalog.py\n'
             'const GIRLS = [\n'+',\n'.join(compact(card) for card in index)+'\n];\n'
             'const CODEX_STORY_VERSION = "'+version+'";\n// END GENERATED GIRLS')
    return block, payload


def outputs(root=ROOT):
    groups, aliases = load_units(root)
    girls = [unit for unit in groups['cards'] if unit.get('availability') != 'preview']
    previews = [unit for unit in groups['cards'] if unit.get('availability') == 'preview']
    # Preserve the historical normal-enemy-then-boss order consumed by host code.
    enemies = groups['enemies'] + groups['bosses']
    catalog_path = root/'backend/model/catalogs/gacha_catalog.json'
    catalog = read_json(catalog_path)
    backend_girls = [{key: value for key, value in girl.items() if key != 'atlas'} for girl in girls]
    catalog['GIRLS'], catalog['ENEMY_TPL'] = backend_girls, enemies
    for stage in catalog['STAGES']:
        if stage['id'].startswith('s'):
            stage.update(cost=5, shardSR=0, shardSSR=0)
        curve = catalog['REPEAT_REWARDS'][stage['id'][0]]
        stage['gold'] = [stage['cost'] * rate for rate in curve['gold_per_stamina']]
        stage['tokenRange'] = [max(1, stage['cost'] * rate // 100) for rate in curve['token_per_100_stamina']]
    source_path = root/'frontend/js/data/data.js'
    source = source_path.read_text(encoding='utf-8')
    index, stories = browser_cards(girls)
    source, count = re.subn(r'// BEGIN GENERATED GIRLS[^\n]*\n.*?// END GENERATED GIRLS',
                            lambda _: index, source, count=1, flags=re.S)
    if count != 1:
        fail('Missing browser card index block')
    if '// BEGIN GENERATED CODEX_PREVIEWS' not in source:
        source = source.replace('// END GENERATED GIRLS', '// END GENERATED GIRLS\n\n'+generated_block('CODEX_PREVIEWS', previews))
    else:
        source = replace_block(source, 'CODEX_PREVIEWS', previews)
    source = replace_block(source, 'STAGES', catalog['STAGES'])
    source = replace_block(source, 'ENEMY_TPL', enemies)
    alias_block = generated_block('UNIT_ASSET_ALIASES', aliases)
    alias_pattern = r'// BEGIN GENERATED UNIT_ASSET_ALIASES[^\n]*\n.*?// END GENERATED UNIT_ASSET_ALIASES'
    if re.search(alias_pattern, source, re.S):
        source = re.sub(alias_pattern, lambda match: alias_block, source, count=1, flags=re.S)
    else:
        source = source.replace('// END GENERATED ENEMY_TPL', '// END GENERATED ENEMY_TPL\n\n'+alias_block+
            '\n\n// Resolve persisted battle-report image paths after the card folder migration.\n'
            'function unitAsset(src) { return UNIT_ASSET_ALIASES[src] || src; }')
    result = {catalog_path: encode(catalog)+'\n', source_path: source, source_path.with_name('atlas-stories.json'): stories}
    cultivation_path = root/'backend/model/catalogs/gacha_cultivation.json'
    routes = {girl['id']: star_route(girl, catalog['RARITY']) for girl in girls}
    compact = '{\n' + ',\n'.join(f'      "{key}": '+json.dumps(steps, separators=(',', ':')) for key, steps in routes.items()) + '\n    }'
    cultivation = cultivation_path.read_text(encoding='utf-8')
    anchor = re.search(r'"star_growth":\s*\{\s*"routes":\s*', cultivation)
    if not anchor:
        fail('Missing star_growth.routes in cultivation catalog')
    _, end = json.JSONDecoder().raw_decode(cultivation, anchor.end())
    result[cultivation_path] = cultivation[:anchor.end()] + compact + cultivation[end:]
    items_path = root/'backend/model/catalogs/gacha_items.json'
    items = read_json(items_path)
    for rarity, card_id in [('S', 'xs220'), ('SR', 'c24'), ('SSR', 'c16')]:
        girl = next((entry for entry in girls if entry['id'] == card_id), None)
        if not girl or girl['rarity'] != rarity:
            fail(f'{rarity} shard chest requires released {rarity} card {card_id}')
        chest = items['items'][rarity.lower() + '_choice_chest']
        chest['name'] = f"{rarity} 碎片箱·{girl['name']}"
        chest['use'] = f"开启后获得 1 枚{girl['name']}碎片。"
        chest['effect'] = f"固定奖励：{girl['name']}碎片 ×1。"
        chest['choice_chest'] = {'kind': 'shards', 'choices': [card_id]}
    items['items']['all_card_choice_chest']['choice_chest']['choices'] = [girl['id'] for girl in girls]
    for rarity in ('A', 'S', 'SR', 'SSR'):
        chest = items['items']['season_' + rarity.lower() + '_choice']
        chest['choice_chest']['choices'] = [g['id'] for g in girls if g['rarity'] == rarity
            and (rarity != 'SSR' or 'world' not in g['sources'])]
    if 'cultivation_choice_chest' in items['items']:
        growth = {'skill_credit', 'effort_stone', 'effort_advanced', 'training_ink', 'break_seal', 'mat_r', 'mat_sr', 'mat_ssr', 'training_manual'}
        choices = [key for key, item in items['items'].items()
                   if not item.get('choice_chest') and key != 'curio_ticket' and
                   (item['category'] in {'forge', 'experience', 'sigil', 'evidence'} or
                    key.startswith('break_') or key in growth or key in {'gem_ticket', 'chip_ticket'})]
        items['items']['cultivation_choice_chest']['choice_chest']['choices'] = choices + ['marks']
    result[items_path] = encode(items)+'\n'
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Fail if generated catalogs need updating; do not write files.')
    args = parser.parse_args()
    changed = []
    for path, content in outputs().items():
        if not path.is_file() or path.read_text(encoding='utf-8') != content:
            changed.append(path.relative_to(ROOT).as_posix())
            if not args.check:
                newline = '\r\n' if path.is_file() and b'\r\n' in path.read_bytes() else '\n'
                path.write_text(content, encoding='utf-8', newline=newline)
    if args.check and changed:
        print('Catalog is out of date: '+', '.join(changed), file=sys.stderr)
        return 1
    print('Unit catalogs verified.' if args.check else 'Unit catalogs synchronized: '+(', '.join(changed) or 'already current'))
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(1)
