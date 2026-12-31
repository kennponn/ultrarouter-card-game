from pathlib import Path
import argparse
import hashlib
import json
import os
import re
import sys


ROOT = Path(__file__).resolve().parents[1]
FRONTEND = json.loads((ROOT/'frontend/manifest.json').read_text(encoding='utf-8'))
ROOT_FILES = {
    'index.html', 'game-images-sw.js', 'package.json', 'package-lock.json',
    '.gitignore', '.gitattributes',
    'README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'ASSETS.md',
    'LICENSE', 'NOTICE', 'THIRD-PARTY-LICENSES.md', 'SOURCE.lock.json',
    'release-review.json', 'VALIDATION.md', 'AGENTS.md',
}
ROOT_DIRECTORIES = {'backend', 'frontend', 'assets', 'content', 'tests', 'scripts', '.github'}
NON_GAME_ROOT_FILES = {'Dockerfile', 'compose.yml', 'compose.yaml', 'docker-compose.yml', 'docker-compose.yaml'}
SCOPED_FILES = {
    'backend': {
        'backend/model/gacha_almanac.go', 'backend/model/gacha_almanac_trial.go',
        'backend/model/gacha_whale.go', 'backend/model/gacha_whale_market.go',
        'backend/model/gacha_whale_ledger.go', 'backend/model/gacha_whale_test.go',
        'backend/model/gacha_almanac_test.go', 'backend/model/catalogs/gacha_almanac.json',
        'backend/model/gacha_seven_day.go', 'backend/model/gacha_seven_day_test.go', 'backend/model/catalogs/gacha_seven_day.json',
        'backend/model/gacha_balance_sync_test.go',
        'backend/model/gacha_calendar.go', 'backend/model/gacha_calendar_test.go',
        'backend/model/gacha_carry_fusion_test.go', 'backend/model/gacha_choice_chests.go',
        'backend/model/gacha_quality.go',
        'backend/model/gacha_online.go', 'backend/model/gacha_online_test.go',
        'backend/model/gacha_limited_codes.go', 'backend/model/catalogs/gacha_limited_codes.json',
        'backend/model/gacha_choice_chests_test.go', 'backend/model/gacha_daily_dungeons.go',
        'backend/model/gacha_daily_dungeons_test.go', 'backend/model/gacha_draw_batch_test.go',
        'backend/model/gacha_equipment_effects_test.go', 'backend/model/gacha_fleet_visibility_test.go',
        'backend/model/gacha_review_regression_test.go', 'backend/model/gacha_tower_runtime.go',
        'backend/model/catalogs/gacha_daily_dungeons.json', 'backend/model/catalogs/gacha_tower_design.json',
        'backend/model/gacha_tower_shop_test.go', 'backend/model/gacha_tower_shop_database_test.go',
        'backend/model/gacha_battle_runtime.go', 'backend/model/gacha_battle_runtime_test.go',
        'backend/model/gacha_month_test.go',
        'backend/runtime/combat.js', 'backend/runtime/battle-report.js', 'backend/runtime/cultivation.js', 'backend/runtime/star-growth.js',
        'backend/COUNTERPLAY.md', 'backend/model/gacha_counterplay.go', 'backend/model/gacha_counterplay_test.go',
        'backend/runtime/equipment-counterplay.js',
        'backend/model/gacha_curios.go', 'backend/model/gacha_curio_actions.go',
        'backend/model/gacha_curio_combat.go', 'backend/model/gacha_curio_combat_test.go',
        'backend/model/gacha_guild_war_views.go',
        'backend/model/gacha_secondary.go', 'backend/model/gacha_secondary_test.go',
        'backend/model/gacha_contract_shop.go', 'backend/model/gacha_contract_shop_test.go',
        'backend/model/gacha_curios_test.go', 'backend/model/catalogs/gacha_curios.json',
        'backend/model/gacha_gems.go', 'backend/model/catalogs/gacha_gems.json',
        'backend/model/gacha_gem_actions.go', 'backend/model/gacha_gem_combat.go',
        'backend/model/gacha_gems_test.go',
        'backend/model/gacha_artifact_compatibility_test.go',
        'backend/model/gacha_artifact_experience.go', 'backend/model/gacha_artifact_experience_test.go',
        'backend/model/gacha_gold_draw.go', 'backend/model/catalogs/gacha_gold_draw.json',
        'backend/model/gacha_guild_notice.go', 'backend/model/gacha_expansion_test.go',
        'backend/model/gacha_competitions.go', 'backend/model/gacha_competition_combat.go',
        'backend/model/gacha_tower.go', 'backend/model/gacha_tower_test.go', 'backend/model/catalogs/gacha_tower.json',
        'backend/model/gacha_contracts_v2.go', 'backend/model/gacha_contracts_v2_test.go',
        'backend/model/gacha_contract_preview.go', 'backend/model/gacha_contract_preview_test.go',
        'backend/model/gacha_contract_orders.go', 'backend/model/gacha_contract_orders_test.go',
        'backend/model/gacha_contract_diagnosis.go',
        'backend/model/gacha_contract_terms.go', 'backend/model/gacha_contract_terms_test.go', 'backend/model/gacha_contract_terms_database_test.go',
        'backend/model/gacha_bounty.go', 'backend/model/gacha_bounty_tournament.go', 'backend/model/catalogs/gacha_bounty.json',
        'backend/model/gacha_bounty_test.go', 'backend/model/gacha_bounty_database_test.go',
        'backend/model/gacha_guild_war.go', 'backend/model/gacha_guild_war_tournament.go',
        'backend/model/gacha_guild_war_test.go', 'backend/model/gacha_guild_war_database_test.go',
        'backend/model/gacha_chips_v4_test.go', 'backend/model/gacha_chip_combat.go', 'backend/model/gacha_chips_v4.go', 'backend/model/gacha_chip_actions.go', 'backend/model/catalogs/gacha_chips_v4.json',
        'backend/model/gacha_friends.go', 'backend/model/gacha_dual_friends.go', 'backend/model/gacha_friends_test.go', 'backend/model/gacha_friends_database_test.go', 'backend/model/gacha_dual_wings.go', 'backend/model/gacha_dual_wings_test.go',
        'backend/model/gacha_awakening_preview.go', 'backend/model/gacha_awakening_preview_test.go',
        'backend/model/gacha_adventure.go', 'backend/model/catalogs/gacha_adventure.json',
        'backend/model/gacha_adventure_test.go', 'backend/model/gacha_adventure_database_test.go',
        'backend/model/gacha_card_exchange.go', 'backend/model/catalogs/gacha_card_exchange.json',
        'backend/model/gacha_card_exchange_test.go', 'backend/model/gacha_card_exchange_database_test.go',
        'backend/model/gacha_migration.go', 'backend/model/gacha_migration_test.go', 'backend/model/catalogs/gacha_migration.json', 'backend/model/catalogs/gacha_battle_runtime.json', 'backend/runtime/migration.js',
        'backend/model/gacha_voyage_shards.go', 'backend/model/gacha_voyage_shards_test.go', 'backend/model/catalogs/gacha_voyage_shards.json',
        'backend/model/gacha_high_seas.go', 'backend/model/catalogs/gacha_high_seas.json', 'backend/model/catalogs/gacha_high_seas_scale.json',
        'backend/model/gacha_high_seas_test.go',
        'backend/model/gacha_high_seas_playable_test.go',
        'backend/AGENTS.md', 'backend/model/README.md', 'backend/INTEGRATION.md',
        'backend/model/gacha_unlocks.go', 'backend/model/gacha_unlocks_test.go',
        'backend/model/gacha_world_boss.go', 'backend/model/gacha_world_boss_combat.go', 'backend/model/gacha_world_boss_test.go',
        'backend/model/gacha_player_view.go', 'backend/model/gacha_player_view_test.go', 'backend/model/gacha_public_battle.go', 'backend/model/catalogs/gacha_world_boss.json',
        'backend/model/gacha.go', 'backend/model/gacha_builds.go',
        'backend/model/gacha_models.go', 'backend/model/gacha_state.go', 'backend/model/gacha_catalog.go', 'backend/model/gacha_errors.go', 'backend/model/gacha_protocol.go', 'backend/model/gacha_repository.go', 'backend/model/gacha_random.go', 'backend/model/gacha_actions.go', 'backend/model/gacha_runs.go', 'backend/model/gacha_rewards.go', 'backend/model/gacha_settlement.go', 'backend/model/gacha_game_battle.go',
        'backend/model/gacha_joinery.go', 'backend/model/gacha_joinery_test.go',
        'backend/model/gacha_difficulty.go', 'backend/model/catalogs/gacha_difficulty.json', 'backend/model/gacha_difficulty_test.go',
        'backend/model/gacha_issue6_database_test.go', 'backend/model/gacha_daily_economy_database_test.go',
        'backend/model/gacha_matchmaking.go', 'backend/model/gacha_modes.go',
        'backend/model/gacha_progression.go', 'backend/model/gacha_rooms.go',
        'backend/model/gacha_social.go', 'backend/model/catalogs/gacha_catalog.json',
        'backend/model/gacha_ladder.go', 'backend/model/gacha_ladder_test.go', 'backend/model/gacha_contract_database_test.go',
        'backend/model/gacha_game_test.go', 'backend/model/gacha_game_battle_test.go',
        'backend/model/gacha_formation_test.go',
        'backend/model/gacha_world.go', 'backend/model/catalogs/gacha_world.json', 'backend/model/gacha_world_test.go', 'backend/model/gacha_world_database_test.go',
        'backend/model/gacha_market.go', 'backend/model/catalogs/gacha_market.json', 'backend/model/gacha_market_test.go',
        'backend/model/gacha_market_daily_database_test.go', 'backend/model/catalogs/gacha_captain.json',
        'backend/model/gacha_exchange.go',
        'backend/model/gacha_exchange_database_test.go',
        'backend/model/gacha_cultivation.go', 'backend/model/catalogs/gacha_cultivation.json',
        'backend/model/gacha_role_awakening.go', 'backend/model/gacha_role_awakening_test.go',
        'backend/model/gacha_potential_test.go',
        'backend/model/catalogs/gacha_role_awakening_legacy.json', 'backend/runtime/role-awakening.js',
        'backend/model/gacha_cultivation_test.go', 'backend/model/gacha_artifacts.go', 'backend/model/gacha_artifacts_test.go',
        'backend/model/gacha_items.go', 'backend/model/catalogs/gacha_items.json',
        'backend/model/gacha_power.go', 'backend/model/gacha_power_test.go', 'backend/model/gacha_star_growth.go', 'backend/model/gacha_star_growth_test.go', 'backend/model/gacha_reform.go', 'backend/model/catalogs/gacha_reform_legacy.json', 'backend/model/gacha_reform_test.go', 'backend/model/gacha_reform_database_test.go',
        'backend/model/gacha_equipment.go', 'backend/model/catalogs/gacha_equipment.json', 'backend/model/gacha_equipment_test.go',
        'backend/model/gacha_training.go', 'backend/model/catalogs/gacha_training.json', 'backend/model/gacha_training_test.go',
        'backend/model/gacha_carry.go', 'backend/model/catalogs/gacha_carry.json', 'backend/model/gacha_carry_test.go',
        'backend/model/gacha_refinement.go', 'backend/model/gacha_refinement_test.go',
        'backend/model/gacha_artifact_grades.go', 'backend/model/catalogs/gacha_artifact_grades.json', 'backend/model/gacha_artifact_grades_test.go',
        'backend/model/gacha_experience.go', 'backend/model/gacha_experience_test.go',
        'backend/model/gacha_cases.go', 'backend/model/catalogs/gacha_cases.json', 'backend/model/gacha_cases_test.go',
        'backend/model/gacha_vigil.go', 'backend/model/catalogs/gacha_vigil.json', 'backend/model/gacha_vigil_test.go',
        'backend/model/gacha_dispatch.go', 'backend/model/gacha_dispatch_boards.go', 'backend/model/catalogs/gacha_dispatch.json', 'backend/model/gacha_dispatch_test.go',
        'backend/model/gacha_cipher.go', 'backend/model/gacha_cipher_test.go',
        'backend/model/gacha_captain.go', 'backend/model/gacha_captain_test.go',
        'backend/model/gacha_voyage.go', 'backend/model/gacha_voyage_test.go',
        'backend/model/gacha_voyage_sweep.go', 'backend/model/gacha_voyage_sweep_test.go',
        'backend/model/gacha_fleet.go', 'backend/model/gacha_fleet_test.go',
        'backend/model/gacha_cache.go', 'backend/model/gacha_readonly_etag_test.go', 'backend/model/gacha_indexes_cache_test.go',
        'backend/model/gacha_battle_pool.go', 'backend/model/gacha_static_catalog.go', 'backend/model/gacha_static_catalog_test.go',
        'backend/model/gacha_patch.go', 'backend/model/gacha_patch_test.go',
        'backend/model/gacha_lock_decouple_test.go', 'backend/model/gacha_perf_benchmark_test.go', 'backend/model/gacha_replay_cleanup.go',
        'backend/model/gacha_cleanup_test.go', 'backend/model/gacha_guilds_migration.go', 'backend/model/gacha_guilds_migration_test.go',
        'backend/model/gacha_guild_succession.go', 'backend/model/gacha_guild_succession_test.go',
        'backend/model/gacha_guild_progression.go', 'backend/model/gacha_guild_progression_test.go',
        'backend/model/gacha_guild_activity.go', 'backend/model/gacha_guild_activity_test.go',
        'backend/model/gacha_guild_growth_repair_test.go', 'backend/model/gacha_guild_growth_repair_database_test.go',
        'backend/model/gacha_guild_afflictions.go', 'backend/model/gacha_guild_afflictions_test.go',
        'backend/model/gacha_guild_raid_v4_test.go', 'backend/model/gacha_guild_raid_v4_database_test.go',
        'backend/model/gacha_guild_trained_calibration_test.go',
        'backend/model/gacha_guild_weekly_cooperation_test.go',
        'backend/model/gacha_festival.go', 'backend/model/catalogs/gacha_festival.json', 'backend/model/gacha_festival_test.go',
        'backend/model/gacha_mail.go', 'backend/model/catalogs/gacha_mail.json', 'backend/model/gacha_mail_test.go', 'backend/model/gacha_mail_database_test.go',
        'backend/model/gacha_sealed_gift.go', 'backend/model/gacha_sealed_gift_test.go', 'backend/model/gacha_signed_gift_test.go',
        'backend/model/gacha_one_time_gift_test.go',
        'backend/controller/gacha.go', 'backend/controller/gacha_authority_test.go',
        'backend/integration/gacha-routes.go.example', 'backend/integration/gacha-database.go.example',
        'backend/integration/gacha-ladder-worker.go.example',
    },
    'scripts': {
        'scripts/slice-gold-lottery.py', 'scripts/slice-item-icons.py', 'scripts/bounty-portraits.py',
        'scripts/sync-battle-source.py', 'scripts/workbench-media.py', 'scripts/workbench-effects.py', 'scripts/resolve-battle-cards.cjs', 'scripts/star_growth_runtime.py', 'scripts/sync-equipment-quality.py',
        'scripts/audit-release.py', 'scripts/package-release.py',
        'scripts/build-half-cpu.sh', 'scripts/check-battle-image.sh', 'scripts/pull-ci-image.sh', 'scripts/preview.py', 'scripts/sync-catalog.py', 'scripts/sync-migration.cjs', 'scripts/sync-counterplay-runtime.py',
        'scripts/simulate-economy.js', 'scripts/analyze-expansion-evidence.py',
        'scripts/build-item-icon-catalog.py', 'scripts/test-ui.cjs', 'scripts/test-release.py',
    },
    'tests': {
        'tests/database/ci.sh', 'tests/database/run.sh', 'tests/database/setup.py',
        'tests/database/adapter.go.example', 'tests/database/common.go.example',
        'tests/database/session.go.example', 'tests/database/go.mod.example',
        'tests/database/upgrade_test.go.example', 'tests/test_database_harness.py',
        'tests/choice-chests-browser.cjs', 'tests/mobile-ui-browser.cjs', 'tests/choice-chests-check.js', 'tests/feed-controls-check.js',
        'tests/guild-demo-check.js', 'tests/voyage-shards-check.js', 'tests/three-module-ui-browser.cjs', 'tests/test-selection-check.js',
        'tests/final-polish-browser.cjs', 'tests/formation-cultivation-browser.cjs',
        'tests/formation-cultivation-reference-check.js', 'tests/gold-draw-browser.cjs',
        'tests/gold-draw-check.js', 'tests/harbor-duty-check.js', 'tests/item-icons-browser.cjs',
        'tests/optimization-check.js', 'tests/summon-reference-browser.cjs',
        'tests/tower-formation-browser.cjs', 'tests/tower-runtime-check.js',
        'tests/tower-simulation-check.cjs', 'tests/workshop-browser.cjs', 'tests/workshop-gallery-browser.cjs', 'tests/workshop-shell-check.js',
        'tests/bag-reference-check.js', 'tests/adventure-reference-check.js', 'tests/summon-reference-check.js',
        'tests/player-feedback-check.js',
        'tests/battle-source-sync-check.js', 'tests/battle-balance-sync-check.js', 'tests/workbench-parity.cjs',
        'tests/counterplay-check.js',
        'tests/artifact-rank-picker-check.js', 'tests/migration-check.js',
        'tests/tower-check.js', 'tests/bounty-check.js', 'tests/guildwar-check.js',
        'tests/chips-v4-check.js', 'tests/awakening-preview-check.js', 'tests/dual-wings-check.js', 'tests/friends-check.js',
        'tests/battle-image-check.cjs',
        'tests/gems-check.js',
        'tests/artifact-compatibility-check.js', 'tests/item-icons-check.js', 'tests/artifact-controls-check.js',
        'tests/curios-check.js',
        'tests/reform-check.js', 'tests/star-growth-check.js',
        'tests/navigation-check.js', 'tests/helpers/game-source.cjs', 'tests/layout-check.js', 'tests/stage3-check.js',
        'tests/unlocks-check.js', 'tests/world-boss-check.js', 'tests/world-boss-native-check.js', 'tests/battle-totals-check.js', 'tests/market-check.js', 'tests/seven-day-check.js',
        'tests/server-ui-check.js', 'tests/server-authority-check.js',
        'tests/detail-contrast-check.js', 'tests/cultivation-check.js',
        'tests/refinement-check.js', 'tests/training-check.js',
        'tests/artifact-grades-check.js', 'tests/cases-check.js', 'tests/vigil-check.js', 'tests/dispatch-check.js', 'tests/cipher-check.js',
        'tests/test_release_privacy.py', 'tests/test_preview.py', 'tests/test_expansion_evidence.py', 'tests/test_release_selection.py', 'tests/viewport-check.js',
        'tests/almanac-check.js', 'tests/festival-check.js', 'tests/calendar-check.js', 'tests/captain-check.js', 'tests/voyage-check.js', 'tests/fleet-check.js', 'tests/mail-check.js',
        'tests/whale-check.js',
        'tests/ladder-rewards-check.js', 'tests/squad-drag-check.js', 'tests/guild-growth-check.js',
        'tests/unit-catalog-check.js', 'tests/battle-formation-check.js', 'tests/battle-motion-check.js', 'tests/battle-menu-check.js',
        'tests/world-check.js', 'tests/economy-check.js', 'tests/codex-check.js', 'tests/xs039-check.js',
        'tests/static-catalog-idb-check.js',
        'tests/delta-patch-swr-check.js', 'tests/perf-cache-e2e-check.cjs',
        'tests/request-storm-check.js', 'tests/runtime-dom-opt-check.js',
    },
    'frontend': set(FRONTEND['styles'] + FRONTEND['scripts']) | {'frontend/manifest.json', 'frontend/README.md', 'frontend/js/data/atlas-stories.json'},
    '.github': {'.github/workflows/game-checks.yml'},
}
IGNORED_PARTS = {'node_modules', 'dist', '__pycache__', '.git', '.local', '.cache'}
# This host-side helper is deliberately kept out of the published card-game
# source. It is ignored locally and contains private service paths.
LOCAL_ONLY_FILES = {'scripts/update-local.ps1'}
PRIVATE_SUFFIXES = {'.pem', '.key', '.pfx', '.p12', '.db', '.sqlite', '.sqlite3', '.dump', '.log'}
PATTERNS = {
    'private_key': re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----'),
    'aws_key': re.compile(r'\b(?:AKIA|ASIA)[A-Z0-9]{16}\b'),
    'github_token': re.compile(r'\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{20,}'),
    'api_key': re.compile(r'\bsk-[A-Za-z0-9_-]{20,}'),
    'credential_url': re.compile(r'\b(?:https?|postgres(?:ql)?|mysql|redis)://[^\s/:\'"`]+:[^\s/@\'"`]+@'),
    'quoted_secret': re.compile(
        r'(?i)\b(?:api[_-]?key|access[_-]?token|session[_-]?secret|jwt[_-]?secret|'
        r'crypto[_-]?secret|client[_-]?secret|password|passwd|authorization)\b[\s\"\']*'
        r'(?:=|:)[\s]*(?:[\"\'])([^\"\'\r\n]{8,})(?:[\"\'])'
    ),
}


def release_files():
    files = []
    for path in sorted(ROOT.rglob('*')):
        relative = path.relative_to(ROOT)
        if IGNORED_PARTS.intersection(relative.parts):
            continue
        if relative.as_posix() in LOCAL_ONLY_FILES:
            continue
        if relative.as_posix() in NON_GAME_ROOT_FILES:
            raise RuntimeError('File is not card-game source: '+relative.as_posix())
        if relative.parts[0] not in ROOT_DIRECTORIES and relative.as_posix() not in ROOT_FILES:
            continue
        if path.is_symlink():
            raise RuntimeError('Publication does not support symbolic links: '+relative.as_posix())
        if not path.is_file():
            continue
        allowed = SCOPED_FILES.get(relative.parts[0])
        if allowed is not None and relative.as_posix() not in allowed:
            raise RuntimeError('File is not card-game source: '+relative.as_posix())
        if relative.parts[0] == 'assets' and path.suffix.lower() != '.webp':
            generated_png = path.suffix == '.png' and (
                relative.parts[:2] == ('assets', 'gen')
                or re.fullmatch(r'assets/battle/shield-parts/[a-z0-9-]+\.png', relative.as_posix())
                or relative.as_posix() in {'assets/battle/status-atlas.png', 'assets/battle/shield-barriers.png'}
                or relative.parts[:3] == ('assets', 'maps', 'migration')
                or relative.parts[:4] == ('assets', 'ui', 'module-replica', 'bounty')
                or relative.parts[:3] in {('assets', 'ui', 'stage2'), ('assets', 'ui', 'stage3')}
                or relative.parts[:3] == ('assets', 'ui', 'seven-day')
                or relative.as_posix() in {
                    'assets/ui/items/frame_seven_forge.png',
                    'assets/ui/items/potential_xp_1.png',
                    'assets/ui/items/potential_xp_2.png',
                    'assets/ui/items/purple_tri_choice.png',
                    'assets/ui/items/red_tri_choice.png',
                    'assets/ui/items/title_harbor_quartermaster.png',
                }
                or relative.as_posix() == 'assets/ui/items/expansion-icons.webp'
                or relative.as_posix() in {'assets/ui/module-replica/adventure/sunlit-archipelago.webp', 'assets/ui/module-replica/summon/astral-summon-16.webp'}
                or relative.as_posix() in {
                    'assets/ui/feedback/sunlit-reward-sheet.webp', 'assets/ui/feedback/sunlit-summon-sheet.webp',
                    'assets/ui/final-polish/competition-icons.webp', 'assets/ui/final-polish/resource-islands.webp',
                    'assets/ui/gold-lottery/machine-source.webp', 'assets/ui/gold-lottery/rewards-source.webp',
                    'assets/ui/items/families-atlas.webp', 'assets/ui/items/frames-atlas.webp', 'assets/ui/items/items-atlas.webp',
                    'assets/ui/tower/tower-actions.webp',
                }
            )
            if not (generated_png or relative.as_posix() in {'assets/PROVENANCE.json', 'assets/ui/items/manifest.json', 'assets/ui/items/PROVENANCE.json', 'assets/ui/gold-lottery/manifest.json'}):
                raise RuntimeError('File is not card-game source: '+relative.as_posix())
        if relative.parts[0] == 'content':
            unit_source = re.fullmatch(r'content/(cards|enemies|bosses)/[a-z][a-z0-9-]*/(card|enemy|boss)\.json', relative.as_posix())
            unit_art = re.fullmatch(r'content/(cards|enemies|bosses)/[a-z][a-z0-9-]*/assets/(?:fx/[a-z][a-z0-9-]*/|battle/)?[a-z][a-z0-9-]*\.webp', relative.as_posix())
            unit_fx = re.fullmatch(r'content/cards/[a-z][a-z0-9-]*/assets/fx/[a-z][a-z0-9-]*/[a-z0-9-]+\.(?:png|webp|gif|jpg)', relative.as_posix())
            fx_config = re.fullmatch(r'content/cards/[a-z][a-z0-9-]*/effects/(?:card-fx|direction|presentation)\.json', relative.as_posix())
            unit_index = relative.as_posix() in {'content/README.md', 'content/ART-SPEC.md', 'content/cards/index.json', 'content/enemies/index.json', 'content/bosses/index.json'}
            monster_art = re.fullmatch(r'content/monsters/m\d{3}/(?:portrait\.(?:png|webp)|sequence/actions\.(?:png|webp)|effects/(?:rain|glint|estuary|night|tide)-[0-3]\.webp)', relative.as_posix())
            monster_index = relative.as_posix() in {'content/monsters/catalog.js', 'content/monsters/sequences.js'}
            if not (unit_source or unit_art or unit_fx or fx_config or unit_index or monster_art or monster_index or relative.as_posix() == 'content/shared/training-dummy.svg'):
                raise RuntimeError('File is not card-game content: '+relative.as_posix())
        if path.suffix.lower() in PRIVATE_SUFFIXES or '.bak' in path.name:
            raise RuntimeError('Private or backup file in a source directory: '+relative.as_posix())
        if path.name.startswith('.env') and path.name != '.env.example':
            raise RuntimeError('Environment file in a source directory: '+relative.as_posix())
        if path.name.endswith(('.old', '.orig', '.tmp', '.tar', '.tgz', '.zip')) or any(part in {'logs', '_codex_backups'} for part in relative.parts):
            raise RuntimeError('Unexpected generated file: '+relative.as_posix())
        files.append(path)
    return files


def load_private_markers(path, files):
    if path is None:
        path = os.environ.get('GACHA_RELEASE_PRIVATE_MARKERS')
        if not path:
            default = ROOT/'.local/release-private-markers.json'
            if not default.exists():
                return ()
            path = default
    try:
        source = Path(path).resolve()
        if source in {file.resolve() for file in files}:
            raise RuntimeError('Private marker configuration must stay outside published files.')
        markers = json.loads(source.read_text(encoding='utf-8'))
    except (OSError, ValueError) as error:
        raise RuntimeError('Cannot read a valid private marker JSON file.') from error
    if not isinstance(markers, list) or not markers or any(
        not isinstance(marker, str) or len(marker.strip()) < 4 or any(ord(character) < 32 for character in marker)
        for marker in markers
    ):
        raise RuntimeError('Private markers must be a non-empty JSON list of strings of at least four characters.')
    return tuple(dict.fromkeys(marker.strip().replace('\\', '/').casefold() for marker in markers))


def scan(files, private_markers=None):
    if private_markers is None:
        private_markers = load_private_markers(None, files)
    needles = {}
    for marker in private_markers:
        variants = {marker, marker.replace('/', '\\'), marker.replace('/', '\\\\')}
        needles[marker] = tuple(variant.encode(encoding).lower() for variant in variants for encoding in ('utf-8', 'utf-16-le', 'utf-16-be'))
    reviews = json.loads((ROOT/'release-review.json').read_text(encoding='utf-8'))['files']
    findings = []
    reviewed_matches = 0
    for path in files:
        content = path.read_bytes()
        relative = path.relative_to(ROOT).as_posix()
        if needles:
            folded = content.lower()
            matched = [marker for marker, values in needles.items() if marker in relative.casefold() or any(value in folded for value in values)]
            if matched:
                display_path = relative
                for marker in matched:
                    display_path = re.sub(re.escape(marker), '[private marker]', display_path, flags=re.IGNORECASE)
                findings.append({'category': 'private_marker', 'path': display_path, 'line': 1})
        try:
            text = content.decode('utf-8')
        except UnicodeDecodeError:
            continue
        review = reviews.get(relative, {})
        # Git checks text out as CRLF on Windows and LF on Linux. Accept the
        # reviewed LF form as well as legacy byte hashes; content changes still
        # invalidate the review. Binary artwork never enters this text scan.
        approved_hash = review.get('sha256') in {
            hashlib.sha256(content).hexdigest(),
            hashlib.sha256(content.replace(b'\r\n', b'\n')).hexdigest(),
        }
        for category, pattern in PATTERNS.items():
            for match in pattern.finditer(text):
                if approved_hash and category in review.get('categories', []):
                    reviewed_matches += 1
                    continue
                findings.append({
                    'category': category, 'path': relative,
                    'line': text.count('\n', 0, match.start())+1,
                })
    return findings, reviewed_matches


def main():
    parser = argparse.ArgumentParser(description='Check source boundaries, credential patterns and private deployment markers.')
    parser.add_argument('--private-markers', help='Private JSON marker list, kept outside the published files.')
    arguments = parser.parse_args()
    files = release_files()
    markers = load_private_markers(arguments.private_markers, files)
    findings, reviewed = scan(files, markers)
    for finding in findings:
        print(f"REVIEW {finding['category']} {finding['path']}:{finding['line']}")
    if findings:
        print('Publication requires manual review; credential values were not printed.', file=sys.stderr)
        return 1
    print(f'Release scan passed: {len(files)} files; {reviewed} previously reviewed fixture/label matches; {len(markers)} private markers checked.')
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except (RuntimeError, OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(1)
