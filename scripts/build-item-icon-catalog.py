"""Build semantic atlas coordinates from catalogs; never inspect image content."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/ui/items'
DOC = ROOT / 'docs/物品图标优化'
PRIMARY = '''gold token stamina permits guild_coin arena_coin dungeon_coin expedition_coin
trial_coin adventure_coin bounty_coin marks skill_credit multi summon_sr_choice chest
crystal leaf core seal ore dust essence training_ink
weapon helm gauntlet armor boots ingot thread rivet
training_manual field_notes expedition_atlas astral_treatise lens reed banner stamp
dial waymark iv_solvent effort_stone card_stone ticket gem_ticket chip_ticket
ruby jade sapphire wind amethyst amber obsidian moon
garnet orbit curio_guard curio_attack curio_balance curio_swift curio_blood shard'''.split()
SECONDARY = '''edge rift melt aegis regen prism tempo dash
beacon quantum phase protocol essence_ember essence_tide essence_grove essence_astral
essence_umbra essence_chrono curio_01 curio_02 curio_03 curio_04 curio_05 curio_06
curio_07 curio_08 curio_09 curio_10 curio_11 curio_12 curio_13 curio_14
curio_15 curio_16 curio_17 curio_18 curio_19 curio_20 curio_ticket curio_stub
gem_xp chip_xp curio_xp stellar_core awakening_alloy awakening_prism rune_ink rune_matrix
rune_edge rune_ward rune_tempo locked open equipped bound awakened
star crown crimson zenith gem_ticket_fragment chip_ticket_fragment sealed active'''.split()
QUALITIES = 'white green blue purple gold orange red azure violet stellar galaxy apocalypse chaos origin locked selected'.split()
SHAPES = dict(head='helm', hands='gauntlet', body='armor', feet='boots', manual='training_manual', coin='gold', supply='chest', scroll='rune_edge', chip='edge', gem='ruby')
assert len(PRIMARY) == len(SECONDARY) == 64
SPRITES = {key: {'sheet': sheet, 'cell': i} for sheet, keys in [('items', PRIMARY), ('families', SECONDARY)] for i, key in enumerate(keys)}
EXPANSION = "cinder verdant tideglass stormglass nightprism nova bastion flux".split()
SPRITES.update({key:{"sheet":"expansion", "cell":i} for i,key in enumerate(EXPANSION)})
catalog = json.loads((ROOT / 'backend/model/catalogs/gacha_items.json').read_text('utf-8'))
CHOICE_CHESTS = [key for key, item in catalog['items'].items() if item.get('choice_chest', {}).get('kind') in ('gems', 'chips', 'curios')]
SPRITES.update({key: {'sheet': 'choice-chests', 'cell': i} for i, key in enumerate([k for k in CHOICE_CHESTS if k not in ('chip_choice_chest_purple', 'curio_choice_chest_purple')])})
for i, key in enumerate(['chip_choice_chest_purple', 'curio_choice_chest_purple'] + [k for k in catalog['items'] if k.startswith('season_')], 6):
    SPRITES[key] = {'sheet': 'standalone', 'cell': i}
SPRITES['ssr_choice_chest'] = {'sheet': 'standalone', 'cell': 0}
SPRITES['cultivation_choice_chest'] = {'sheet': 'standalone', 'cell': 1}
SPRITES['sr_choice_chest'] = {'sheet': 'standalone', 'cell': 2}
SPRITES['gold_pouch'] = {'sheet': 'standalone', 'cell': 3}
SPRITES['s_choice_chest'] = {'sheet': 'standalone', 'cell': 4}
SPRITES['gear_material_box'] = {'sheet': 'standalone', 'cell': sum(s['sheet'] == 'standalone' for s in SPRITES.values()), 'path': 'assets/gen/gear_material_box.png'}
for amount in (60, 120):
    SPRITES[f'stamina_pack_{amount}'] = {'sheet': 'standalone', 'cell': sum(s['sheet'] == 'standalone' for s in SPRITES.values())}
for key in ('potential_xp_1', 'potential_xp_2'):
    SPRITES[key] = {'sheet': 'standalone', 'cell': sum(s['sheet'] == 'standalone' for s in SPRITES.values()), 'path': f'assets/ui/items/{key}.png'}
for key in ('purple_tri_choice', 'red_tri_choice', 'title_harbor_quartermaster', 'frame_seven_forge'):
    SPRITES[key] = {'sheet': 'standalone', 'cell': sum(s['sheet'] == 'standalone' for s in SPRITES.values()), 'path': f'assets/ui/items/{key}.png'}
SPRITES['title_worldboss_slayer'] = {'sheet': 'standalone', 'cell': sum(s['sheet'] == 'standalone' for s in SPRITES.values()), 'path': 'assets/ui/world-boss/slayer-crown.webp'}
SPRITES['frame_eclipse_slayer'] = {'sheet': 'standalone', 'cell': sum(s['sheet'] == 'standalone' for s in SPRITES.values()), 'path': 'assets/ui/world-boss/crest.webp'}
SPRITES['breakthrough_pack_90'] = {'sheet': 'standalone', 'cell': sum(s['sheet'] == 'standalone' for s in SPRITES.values())}
EXTRA = {
    'gold': ('金币', 'gold'), 'token': ('代币', 'blue'), 'stamina': ('体力', 'green'),
    'permits': ('招募券', 'gold'), 'guild_coin': ('公会币', 'gold'), 'marks': ('契约印', 'purple'),
    'multi': ('双倍卡', 'blue'), 'captain_xp': ('船长经验', 'green'), 'guild_xp': ('公会经验', 'green'),
    'site': ('站点余额', 'gold'),
}

def sprite_key(key, item):
    if key == 'all_card_choice_chest': return 'summon_sr_choice'
    if key in SPRITES: return key
    if key.startswith('break_'): return {'sigil':'seal'}.get(key.split('_')[-1], key.split('_')[-1])
    if key.startswith('card_stone_'): return 'card_stone'
    if key.startswith('stamina_pack_'): return 'stamina'
    if key.startswith('gem_xp_'): return 'gem_xp'
    if key.startswith('chip_xp_'): return 'chip_xp'
    if key.startswith('curio_xp_'): return 'curio_xp'
    if key.startswith('chip_core_') or key == 'gem_stellar_core': return 'stellar_core'
    if key in ['gem_shard', 'chip_shard']: return 'shard'
    if key in ['gem_dust', 'chip_dust']: return 'dust'
    if item.get('icon') == 'chip': return key.rsplit('_', 1)[0]
    return SHAPES.get(item.get('icon'), item.get('icon', 'chest'))

entries = {}
for key, item in catalog['items'].items():
    shape = sprite_key(key, item)
    assert shape in SPRITES, (key, shape)
    entries[key] = {**item, 'sprite': shape}
for key, (name, quality) in EXTRA.items():
    entries[key] = {'name': name, 'quality': quality, 'sprite': {'captain_xp':'training_manual','guild_xp':'field_notes','site':'gold'}.get(key,key)}

manifest = {'columns': 8, 'sprites': SPRITES, 'frames': {q:i for i,q in enumerate(QUALITIES)},
            'items': {k:v['sprite'] for k,v in entries.items()}, 'source_count': len(catalog['items'])}
OUT.mkdir(parents=True, exist_ok=True)
(OUT/'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+'\n', 'utf-8')
data = {'sprites': SPRITES, 'items': entries, 'qualities': catalog['qualities'], 'frames': QUALITIES}
(ROOT/'frontend/js/shared/item-icon-data.js').write_text('// Generated by scripts/build-item-icon-catalog.py; server metadata takes precedence.\nconst ITEM_ICON_DATA = '+json.dumps(data,ensure_ascii=False,separators=(',',':'))+';\n','utf-8')
DOC.mkdir(parents=True,exist_ok=True)
(DOC/'目录覆盖.json').write_text(json.dumps({'static_items':len(catalog['items']),'mapped':len(catalog['items']),'missing':[], 'extras':list(EXTRA),'gem_families':15,'chip_families':15,'curio_templates':20,'frame_qualities':QUALITIES,'mapping':manifest['items']},ensure_ascii=False,indent=2)+'\n','utf-8')
print(f'Mapped {len(catalog["items"])} catalog items; {len(SPRITES)} sprites; {len(QUALITIES)} frames. No image opened.')
