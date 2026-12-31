"""Deliver only battle media. No review pages, prompts, voice or music."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[1]
MEDIA = re.compile(
    r'content/(?:cards/(?:c\d{2}|xs\d{3})/assets/(?:'
    r'portrait(?:-cut)?\.webp|battle/[a-z0-9-]+\.webp|fx/[a-z0-9-]+/[a-z0-9-]+\.(?:png|webp|gif|jpg))'
    r'|monsters/m\d{3}/(?:portrait\.(?:png|webp)|sequence/actions\.(?:png|webp)|effects/[a-z0-9-]+\.webp))'
)


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def media(source, check, output=None):
    pairs = {}
    for folder in ('cards', 'monsters'):
        for src in (source/'content'/folder).rglob('*'):
            if src.suffix.lower() not in {'.png', '.webp', '.gif', '.jpg'}:
                continue
            path = src.relative_to(source).as_posix()
            if not MEDIA.fullmatch(path) or not src.resolve().is_relative_to(source):
                raise ValueError('Unexpected battle media '+path)
            pairs[path] = src
    for path in (source/'battle/assets/monster-tide').glob('*.webp'):
        pairs['assets/battle/monster-tide/'+path.name] = path
    for name in ('shield-barriers.png', 'status-atlas.png'):
        pairs['assets/battle/'+name] = source/'fx/assets'/name
    for path in (source/'fx/assets/shield-parts').glob('*.png'):
        pairs['assets/battle/shield-parts/'+path.name] = path
    index = {}
    mismatches = []
    for path, src in sorted(pairs.items()):
        dst = ROOT/path
        if not dst.resolve().is_relative_to(ROOT):
            raise ValueError(path)
        index[path] = digest(src)
        if dst.is_file() and digest(dst) == index[path]:
            continue
        mismatches.append(path)
        if check:
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=dst.parent, delete=False) as handle:
            pending = Path(handle.name)
        try:
            shutil.copyfile(src, pending)
            if digest(pending) != index[path]:
                raise ValueError('Changed during import '+path)
            pending.replace(dst)
        finally:
            pending.unlink(missing_ok=True)
    if check and mismatches:
        raise ValueError(f'{len(mismatches)} stale images: {mismatches[:5]}')
    if output:
        output.write_text(json.dumps(index, indent=1), encoding='utf-8')
    print(f'Checked {len(index)} images by SHA-256, replaced {len(mismatches)}.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    media(args.source.resolve(), args.check, args.output)
