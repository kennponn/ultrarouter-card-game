"""Compile card-owned data into the browser display catalog and Go embedded catalog."""
from pathlib import Path
import argparse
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
            for field in ('img', 'battleImg'):
                image = unit.get(field, '')
                path = (root/image).resolve()
                if not image or not path.is_relative_to((directory/'assets').resolve()) or path.suffix != '.webp' or not path.is_file():
                    fail('Missing or unscoped '+field+' for '+identity)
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


def outputs(root=ROOT):
    groups, aliases = load_units(root)
    girls = [unit for unit in groups['cards'] if unit.get('availability') != 'preview']
    previews = [unit for unit in groups['cards'] if unit.get('availability') == 'preview']
    # Preserve the historical normal-enemy-then-boss order consumed by host code.
    enemies = groups['enemies'] + groups['bosses']
    catalog_path = root/'backend/model/catalogs/gacha_catalog.json'
    catalog = read_json(catalog_path)
    catalog['GIRLS'], catalog['ENEMY_TPL'] = girls, enemies
    for stage in catalog['STAGES']:
        if stage['id'].startswith('s'):
            stage.update(cost=5, shardSR=0, shardSSR=0)
        curve = catalog['REPEAT_REWARDS'][stage['id'][0]]
        stage['gold'] = [stage['cost'] * rate for rate in curve['gold_per_stamina']]
        stage['tokenRange'] = [max(1, stage['cost'] * rate // 100) for rate in curve['token_per_100_stamina']]
    source_path = root/'frontend/js/data/data.js'
    source = source_path.read_text(encoding='utf-8')
    source = replace_block(source, 'GIRLS', girls)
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
    result = {catalog_path: encode(catalog)+'\n', source_path: source}
    items_path = root/'backend/model/catalogs/gacha_items.json'
    items = read_json(items_path)
    for chest, rarity in [('s_choice_chest', 'S'), ('sr_choice_chest', 'SR'), ('ssr_choice_chest', 'SSR')]:
        if chest in items['items']:
            items['items'][chest]['choice_chest']['choices'] = [
                girl['id'] for girl in girls if girl['rarity'] == rarity and
                (rarity == 'SR' or 'world' not in girl.get('sources', []))
            ]
            result[items_path] = encode(items)+'\n'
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
        if path.read_text(encoding='utf-8') != content:
            changed.append(path.relative_to(ROOT).as_posix())
            if not args.check:
                newline = '\r\n' if b'\r\n' in path.read_bytes() else '\n'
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
