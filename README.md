# Starfrost Card Game

## Whale Night Market (鲸背灯市)

Captains at level 90 or above who have cleared the first Star Sand Convoy tier (`res_caravan`) can enter from the harbor, the game directory or the convoy screen. Daily voyages trade with account gold. Free voyages use 240 simulated gold. The fixed four-port tutorial is available for practice.

Version 8 issues one ticket per Beijing date and keeps up to three. Eight ports trade 24 local goods. Confirming departure debits purchases and freight by occupied slot and distance. The server records origin and cost for each crate, draws the tide and quotes the destination. Players can sell any subset at the first two ports. Each additional sale of the same family lowers the next bid. The final port settles all remaining cargo. Net gold equals actual sales less purchases and freight. Each action runs in the existing player transaction with replay protection. The old batch allocator is a compatibility no-op. Earlier voyages and outstanding credits retain their original settlement terms.

On Windows, a workspace with the private local comparison harness can rebuild its local test backend by double-clicking update-local.cmd. The updater builds from the current worktree, preserves both SQLite saves, backs up the previous executable, and restarts the local game pages if they were already running. It requires Docker Desktop in Linux-container mode and Node.js 24 or newer.

This repository contains **only the card game**, not the maintainer's website or the complete new-api platform.

Included: the browser game, 37 character definitions (29 existing characters and 8 draft adapters awaiting final card content), game artwork, server-owned game rules, dungeon battles, progression, inventory, token shop, rankings, voluntary PvP matchmaking, custom rooms, and game regression tests.



剧情共创从[「葬星之野」背景设定](backstory/README.md)开始：包含世界、29 名已入库角色的故事提案、人物关系和故事图鉴。该目录是创作文档，不增加可用卡牌，也不修改战斗、掉落或账号数据。

## 代码维护目录

浏览器资源集中在 `frontend/`：CSS 按基础、布局、功能分类，JS 按核心、公共组件、数据、玩法分类。参见 [前端维护入口](frontend/README.md)。主页左侧固定工具栏依次提供商店、公会、排行榜，鼠标悬停显示中文；其余主菜单不再重复这三个入口。

后端保持兼容宿主的 `model` 包，原 `gacha_game.go` 已按数据模型、状态、存储、协议、动作、奖励、结算拆分，规则 JSON 集中到 `backend/model/catalogs/`。参见 [后端职责说明](backend/model/README.md) 与 [接入约定](backend/INTEGRATION.md)。



## What Can Run Locally

Use Node.js 24+ and Python 3.10+:

```sh
npm ci
npm test
python scripts/preview.py
```

`npm test` runs UI tests affected by your local changes. `npm run test:plan` prints the selection; `npm run test:module-ui` checks the bag, cultivation and tower interfaces. Use `npm run test:all-ui` only when a complete UI regression is intended. Combat tests are not automatically appended. Preview/release changes can be checked separately with `npm run test:release`.

Open `http://localhost:8080/gacha/` for a **read-only frontend preview**. The preview does not log anyone in, create a wallet, or simulate payable rewards. Playing requires your own authenticated backend. Editing browser storage never creates valid game assets.

The Go files are a **game extension**, not a standalone server. They currently use the host's authenticated sessions, wallet transaction/cache helpers, and database connection. The host implementation is deliberately not bundled. See `backend/INTEGRATION.md` for the required integration points; copying the files into an arbitrary new-api release without adapting those dependencies is not a supported one-click installation.

## Source Layout

| Path | Game Content |
| --- | --- |
| `index.html`, `frontend/css/base/style.css`, `frontend/css/base/mobile.css`, `js/` | Game interface, server-state synchronization, battle playback |
| `content/`, `assets/` | Unit definitions and artwork; shared scenes, UI artwork, original SVG sources and provenance |
| `backend/model/gacha*.go` | Game state, rewards, battles, progression, guilds, matchmaking and settlement |
| `backend/model/catalogs/gacha_catalog.json` | Authoritative character and stage configuration |
| `backend/model/catalogs/gacha_cultivation.json` | Card-specific fellowships, star passives, shard recycling, weapons, potential, individual values and artifact sets |
| `backend/model/catalogs/gacha_equipment.json`, `backend/model/catalogs/gacha_items.json` | Five-slot gear costs, progression and resonance; item qualities, categories, uses and sources |
| `backend/model/catalogs/gacha_training.json`, `backend/model/catalogs/gacha_carry.json` | Breakthrough colours/sublevels, effort and skill costs; held-item recipes, passives and team sets |
| `backend/controller/gacha*.go` | Session-gated game endpoints and intent validation |
| `backend/integration/` | Game-only route and migration examples for your own host |
| `tests/` | Browser authority/readability checks, preview and release-boundary checks |
| `scripts/` | Read-only preview, source audit, packaging and shared CPU-budget tooling |

All browser endpoints are same-origin relative paths. This project does not need or provide access to the original maintainer's server. Contributors supply their own test accounts and databases.

## Development And Release

Gameplay, rewards, inventory, E balances and settlement remain server-authoritative. Keep the host session guard, transaction boundaries, escrow, cache consistency and idempotency when adapting the backend. See `CONTRIBUTING.md`.

```sh
python scripts/audit-release.py
python scripts/package-release.py --name starfrost-game
```

The packager includes only game source and checks the game-only backend allowlist. Local data, secrets, dependencies and Git history are excluded. Private deployment-marker checks are described in `SECURITY.md`. Publish only the reviewed source allowlist or ZIP, never an entire host working directory. A new public repository should start with fresh Git history so private deployment history cannot be included.

Publishing this source does not deploy or connect to any production service. Check `VALIDATION.md` for the checks actually performed and the external-host limitation. The GitHub Actions workflow checks game source and frontend behavior; it does not deploy the game or prove compatibility with an arbitrary host backend.

## Attribution And Artwork

The existing game backend is based on [new-api / QuantumNous](https://github.com/QuantumNous/new-api). Its original identifiers and license/notice files are retained; preserving attribution does not mean the complete platform is included. Code follows the bundled GNU AGPLv3 terms and notices.

Character artwork provenance and the maintainer's permission for the six xs039 runtime images are recorded in `assets/PROVENANCE.json`. Shared interface artwork uses generated raster art. The source files also record the attribution and checksums for earlier artwork. See [ASSETS.md](ASSETS.md).

发布检查同样按改动选择：`npm run test:release`；只有显式执行 `npm run test:all-release` 才运行完整发布检查。默认检查不附带战斗套件。
