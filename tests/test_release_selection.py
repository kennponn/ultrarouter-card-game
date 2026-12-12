import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('release_selector', ROOT/'scripts/test-release.py')
selector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(selector)


class ReleaseSelectionTests(unittest.TestCase):
    def test_docs_do_not_trigger_checks(self):
        self.assertEqual(selector.plan(['docs/pr-bag-cultivation-tower-ui/README.md']), [])

    def test_frontend_change_only_audits_release(self):
        self.assertEqual(selector.plan(['frontend/js/features/activities/tower.js']), [['scripts/audit-release.py']])

    def test_preview_change_selects_only_preview_test(self):
        tests = [c for c in selector.plan(['scripts/preview.py']) if '-m' in c]
        self.assertEqual([c[-1] for c in tests], ['test_preview.py'])

    def test_workflow_checks_boundaries_without_full_discovery_or_database_run(self):
        plan = selector.plan(['.github/workflows/game-checks.yml'])
        tests = [c[-1] for c in plan if '-m' in c]
        self.assertEqual(tests, ['test_release_privacy.py', 'test_database_harness.py'])
        self.assertFalse(any('test_*.py' in c or any('database/run' in v for v in c) for c in plan))

    def test_backend_tests_and_image_puller_select_harness_checks(self):
        for path in ['backend/model/gacha_mail_test.go', 'scripts/pull-ci-image.sh', 'scripts/test-release.py']:
            with self.subTest(path=path):
                plan = selector.plan([path])
                self.assertIn(['-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_database_harness.py'], plan)
