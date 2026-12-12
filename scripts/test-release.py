"""Select lightweight release checks from changed paths; never launch combat/DB jobs."""
import argparse
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def plan(files, all_checks=False):
    checks = []
    paths = set(files)
    workflow = '.github/workflows/game-checks.yml' in paths
    selector = 'scripts/test-release.py' in paths
    backend_tests = any(p.startswith('backend/') and p.endswith('_test.go') for p in paths)
    def changed(*prefixes):
        return any(p.startswith(prefixes) for p in paths)
    if all_checks or changed('content/', 'frontend/js/data/data.js', 'backend/model/catalogs/gacha_catalog.json', 'scripts/sync-catalog.py'):
        checks.append(['scripts/sync-catalog.py', '--check'])
    suites = {
        'test_preview.py': changed('scripts/preview.py', 'tests/test_preview.py'),
        'test_release_privacy.py': selector or workflow or changed('scripts/audit-release.py', 'scripts/package-release.py', 'tests/test_release_privacy.py', 'frontend/manifest.json', 'release-review.json', 'backend/model/gacha_sealed_gift', 'backend/model/catalogs/gacha_mail.json'),
        'test_database_harness.py': selector or workflow or backend_tests or changed('tests/database/', 'tests/test_database_harness.py', 'scripts/audit-release.py', 'scripts/pull-ci-image.sh'),
        'test_expansion_evidence.py': changed('scripts/analyze-expansion-evidence.py', 'tests/test_expansion_evidence.py'),
        'test_release_selection.py': selector or changed('tests/test_release_selection.py'),
    }
    for suite, affected in suites.items():
        if all_checks or affected:
            checks.append(['-m', 'unittest', 'discover', '-s', 'tests', '-p', suite])
    if all_checks or any(not p.startswith(('docs/', 'tests/')) and p not in ('README.md', 'CONTRIBUTING.md') for p in paths):
        checks.append(['scripts/audit-release.py'])
    return checks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--files', type=Path)
    parser.add_argument('--all', action='store_true', help='Explicitly run every release check')
    parser.add_argument('--list', action='store_true')
    args = parser.parse_args()
    if args.all:
        files = []
    elif args.files:
        files = json.loads(args.files.read_text(encoding='utf-8'))
    else:
        files = []
        for command in (['diff', '--name-only', '-z', 'HEAD'], ['ls-files', '--others', '--exclude-standard', '-z']):
            files.extend(subprocess.check_output(['git', *command], cwd=ROOT).decode('utf-8').split('\0'))
        files = sorted(set(filter(None, files)))
    if not isinstance(files, list) or any(not isinstance(p, str) for p in files):
        parser.error('changed files must be an array of paths')
    checks = plan(files, args.all)
    print(json.dumps({'mode': 'all-release' if args.all else 'changed', 'checks': checks}, indent=2), flush=True)
    if not args.list:
        for check in checks:
            subprocess.run([sys.executable, *check], cwd=ROOT, check=True)


if __name__ == '__main__':
    main()
