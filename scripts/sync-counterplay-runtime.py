"""Refresh equipment catalogs and server adapters in the shared battle runtime."""
import re
from pathlib import Path
import json
import runpy
from star_growth_runtime import patch as patch_star_growth

ROOT = Path(__file__).resolve().parents[1]


def sync():
    extension = (ROOT/'backend/runtime/equipment-counterplay.js').read_text(encoding='utf-8')
    catalogs = {key: json.loads((ROOT/f'backend/model/catalogs/gacha_{name}.json').read_text(encoding='utf-8')) for key, name in [('chips', 'chips_v4'), ('gems', 'gems'), ('curios', 'curios')]}
    for catalog in catalogs.values():
        catalog['qualities'] = [grade for grade in catalog['qualities'] if not grade.get('flat_only')]
    path = ROOT/'backend/model/catalogs/gacha_battle_runtime.json'
    bundle = json.loads(path.read_text(encoding='utf-8'))
    scripts = bundle['scripts']
    payload = json.dumps(catalogs, ensure_ascii=False, separators=(',', ':'))
    scripts[10], count = re.subn(r'\nObject.assign\(globalThis.FrostEquipmentCatalog,.*\);\n$',
                                 lambda _: '\nObject.assign(globalThis.FrostEquipmentCatalog,'+payload+');\n', scripts[10])
    if count != 1:
        raise ValueError('Equipment catalog anchor changed')
    patch_star_growth(scripts)
    for i, text in enumerate(scripts):
        for prefix, filename in [('/* Server native encounter bridge:', 'combat.js'),
                                 ('/* Server-only campaign adapter.', 'migration.js'),
                                 ('/* Server replay adapter.', 'battle-report.js'),
                                 ('/* Existing game awakening routes.', 'cultivation.js'),
                                 ('/* Server-owned enemy presets.', 'star-growth.js')]:
            if text.startswith(prefix):
                scripts[i] = (ROOT/'backend/runtime'/filename).read_text(encoding='utf-8')
    role = (ROOT/'backend/runtime/role-awakening.js').read_text(encoding='utf-8')
    if scripts[-2].startswith('/* Twelve-star role awakening.'):
        scripts[-2] = role
    else:
        scripts.insert(-1, role)
    scripts[-1] = extension
    runtime = runpy.run_path(str(Path(__file__).with_name('sync-battle-source.py')))
    runtime['apply_battle_contract'](bundle)
    path.write_text(runtime['encode_compact'](bundle), encoding='utf-8')
    print('Synced counterplay hooks and catalogs for all battles.')


if __name__ == '__main__':
    sync()
