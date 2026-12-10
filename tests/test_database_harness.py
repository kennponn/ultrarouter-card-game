"""Keep automatic database CI and its isolated host fixtures runnable."""
from pathlib import Path
import hashlib
import importlib.util
import json
import re
import subprocess
import sys
import tempfile
import unittest


PROJECT = Path(__file__).resolve().parents[1]


class DatabaseHarnessTests(unittest.TestCase):
    def test_ci_entry_points_and_fixtures_are_published(self):
        spec = importlib.util.spec_from_file_location('release_audit', PROJECT / 'scripts/audit-release.py')
        audit = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(audit)
        published = {path.relative_to(PROJECT).as_posix() for path in audit.release_files()}
        workflow = (PROJECT / '.github/workflows/game-checks.yml').read_text(encoding='utf-8')
        entry_points = set(re.findall(r'sh /src/(\S+\.sh)', workflow))
        self.assertIn('tests/database/ci.sh', entry_points)
        for entry in entry_points:
            self.assertIn(entry, published)
            for dependency in re.findall(r'sh /src/(\S+\.sh)', (PROJECT / entry).read_text(encoding='utf-8')):
                self.assertIn(dependency, published)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / 'source'
            for name in published:
                if name.startswith(('backend/', 'tests/database/')):
                    target = source / name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes((PROJECT / name).read_bytes())
            manifest = root / 'hashes.json'
            workspace = root / 'workspace'
            subprocess.run([
                sys.executable, str(source / 'tests/database/setup.py'),
                str(source), str(source / 'tests/database'), str(workspace), str(manifest),
            ], check=True, capture_output=True, text=True)
            hashes = json.loads(manifest.read_text(encoding='utf-8'))
            self.assertTrue(hashes)
            for name, digest in hashes.items():
                self.assertEqual(hashlib.sha256((workspace / name.removeprefix('backend/')).read_bytes()).hexdigest(), digest)
            for name in ['go.mod', 'common/common.go', 'middleware/session.go',
                         'model/adapter.go', 'model/review_upgrade_test.go',
                         'model/bootstrap.go', 'model/review_worker.go']:
                self.assertTrue((workspace / name).is_file(), name)


    def test_automatic_database_job_retains_matrix_and_upgrade_phases(self):
        workflow = (PROJECT / '.github/workflows/game-checks.yml').read_text(encoding='utf-8')
        job = workflow.split('  consolidated-database:', 1)[1]
        self.assertNotIn('workflow_dispatch', job)
        self.assertNotIn('GACHA_REVIEW_TESTS_ONLY', job)
        self.assertNotIn('GACHA_REVIEW_UPGRADE_ONLY', job)
        self.assertIn('sh scripts/build-half-cpu.sh --run --rm', job)
        self.assertIn('-e GACHA_REVIEW_TEST_FILTER', job)
        runner = (PROJECT / 'tests/database/run.sh').read_text(encoding='utf-8')
        self.assertIn('${GACHA_REVIEW_PHASES:-baseline candidate}', runner)
        for name in ('TestReviewProduceLegacy', 'TestReviewUpgradeLegacy'):
            self.assertIn(name, runner)
        self.assertIn('[ -z "${GACHA_REVIEW_TEST_FILTER:-}" ]', runner)

    def test_database_filter_keeps_authority_and_rewards_without_combat_suites(self):
        workflow = (PROJECT / '.github/workflows/game-checks.yml').read_text(encoding='utf-8')
        expression = next(line.split(": ", 1)[1].strip("'") for line in workflow.splitlines() if 'GACHA_REVIEW_TEST_FILTER:' in line)
        selected = re.compile(expression)
        names = set()
        for path in (PROJECT / 'backend').rglob('*_test.go'):
            names.update(re.findall(r'^func (Test\w+)\(', path.read_text(encoding='utf-8'), re.M))
        expected = {'TestGachaAuthorityDatabaseMatrix', 'TestGachaIntentDecoder',
                    'TestGachaFixedVoyageShards', 'TestGachaFixedVoyageShardFailureDoesNotGrant',
                    'TestGachaEveryHardNightmareStageAwardsFarmableCardShards', 'TestGachaHighSeasProgressionAndCardSources',
                    'TestGachaMobileUIMaintenanceMailDateRewardsAndDurableReceipt',
                    'TestGachaMobileUIMaintenanceMailRetriesFullInboxAndRepairsReceipt',
                    'TestChoiceChestEveryQualityMatchesReward', 'TestChoiceChestInvalidChoicesAndFields', 'TestChoiceChestFailureDoesNotConsumeInventory',
                    'TestChoiceChestCardPoolsUseWholeCardUnlockCost', 'TestChoiceChestAllCultivationMaterialsAndAtomicBatch',
                    'TestGachaRedeemCodeLengthAndCatalogLookup',
                    'TestGachaChoiceSupplyCalendarAndDurableMarkers', 'TestGachaChoiceSupplyCapacityDoesNotConsumeEligibility',
                    'TestGachaOneTimeGiftRewardsAndDurableConsumption', 'TestGachaOneTimeGiftCapacityFailureKeepsRewardsAndEligibility',
                    'TestGachaOneTimeGiftPlayerEligibility'}
        self.assertEqual({name for name in names if selected.fullmatch(name)}, expected)
        for name in ('TestGachaHighSeasCombatMatrix', 'TestGachaHighSeasAllRouteCombatCoverage',
                     'TestGachaBattleDeterministicAndReadOnly', 'TestReviewUpgradeLegacy'):
            self.assertIsNone(selected.fullmatch(name))

    def test_upgrade_fixture_retains_gift_delivery_and_receipt_coverage(self):
        fixture = (PROJECT / 'tests/database/upgrade_test.go.example').read_text(encoding='utf-8')
        for marker in ('GiftDelivery', 'GiftRequestID', 'gift:welcome-2026',
                       "the baseline's original gift receipt remains replayable",
                       'replay and duplicate gift attempts cannot reissue assets'):
            self.assertIn(marker, fixture)

if __name__ == '__main__':
    unittest.main()
