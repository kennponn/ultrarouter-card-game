# Game Artwork

On 2026-12-09, the guild interface imported the 21 existing files in `assets/guild-v2/` from the supplied standalone guild UI demo. They provide the harbor background, banners, building icons, emblem, coin, chest and island artwork. The brighter palette is implemented in scoped CSS; the supplied artwork was copied without editing. Verification for this integration checks code, file paths, DOM layout and interactions with image requests blocked; no images were opened or visually analyzed.

On 2026-12-06, two 16-frame UI animation sheets were generated through Magpie with `llm-lyzm-xyz-406/gpt-image-2.6`: `assets/ui/stage3/fx-summon-sheet.webp` and `assets/ui/stage3/fx-reward-sheet.png`. Runtime playback advances through a 4×4 grid for summons and confirmed loot/reward claims. The tool reported 1254×1254 output dimensions. At the user's request, no image was opened or visually analyzed; verification covers file existence, hashes, frame progression, skipping, reduced motion, and cancellation. Exact prompts and file hashes are recorded under `stage3_sequences_20261206` in `assets/PROVENANCE.json`.

On 2026-12-03, the maintainer stated that all 67 card portraits and all 67 transparent battle cutouts imported from the referenced battle system were generated with GPT Image 2.6, and authorized their use in this game project. Character IDs, paths, hashes, tool attribution and permission scope are recorded in `assets/PROVENANCE.json`.

Character artwork now lives alongside its definitions under `content/cards/<id>/assets/`; normal enemies use `content/enemies/` and bosses use `content/bosses/`. Shared scenes and UI artwork remain under `assets/`. See [content maintenance](content/README.md). Image bytes were preserved during the move; legacy report paths are resolved through the generated unit asset aliases.

The maintainer authorized use of the imported battle-system card artwork in this game project. This records that project-specific permission without asserting broader license or commercial-use terms. Background and UI artwork provenance remains unconfirmed.

Background and UI artwork provenance still needs confirmation. The code's AGPL license does not automatically establish an artwork license.

The previous asset inspection found no EXIF or XMP metadata in the 95 WebP files; animation/playback metadata is not a licensing review. The source ZIP is checked again for known private markers, including binary metadata.

On 2026-12-06, Starfrost Harbor's shared interface adopted Magpie-generated raster art for Strong World, activity scenes, maps, borders, and inventory. The runtime images are in `assets/gen/`, alongside the existing generated art. The SVG compositions and rendered copies from 2026-11-29 were retired. Their AGPL-3.0-only attribution and checksums are retained as historical entries in `assets/PROVENANCE.json`. The same file records the new runtime artwork, tool and hashes under `graphic_transition_20261206`.

The six `xs039` runtime WebP files retain their original pixels and hashes: the card portrait, transparent battle portrait, and cast/impact images for `skill` and `xs039-skill-2`. On **2026-11-29**, the project maintainer confirmed that they personally generated all six using the tool they identify as **“GPT Image 2.6”**, and explicitly authorized **public redistribution, modification and commercial use**. Their statement was: “我本人生成，允许公开再分发、修改和商用”, followed by “使用gpt image 2.6生成”. This is the maintainer's express artwork permission for these six files, not an inferred permission from supplying files or hashes. Retain this source/permission record when redistributing them.

The tool name and creator identity are maintainer declarations; the repository does not independently certify that tool's vendor/version, service terms, exclusivity or third-party rights. The permission declaration, six exact paths and SHA-256 hashes are recorded under `xs039_runtime_art` in `assets/PROVENANCE.json`. No replacement portrait was adopted. Review screenshots are stored separately from runtime artwork.

On 2026-12-04 the maintainer supplied 53 original images for 48 more characters and requested their use in this project and its public PR. Five folders have a separate transparent battle image, identified by actual alpha data. For 43 single-image folders, the supplied portrait was losslessly converted once and copied to both runtime filenames at the maintainer's explicit request; those battle images retain the card background and are not cutouts. At import time, all 96 output files preserved source dimensions and decoded RGBA. See `character_art_20261204` in `assets/PROVENANCE.json` for the original source hashes and current runtime hashes; historical import reports retain the pre-compression hashes.

## Runtime WebP Optimization

On 2026-12-04, 172 previously lossless WebP images for 86 characters were recompressed with libwebp 1.6.0, method 6, RGB quality 82, and alpha quality 100. This is **lossy RGB compression**, not pixel-identical RGBA preservation. Every image retains its original dimensions and byte-identical decoded alpha channel; nothing was stretched, cropped or redrawn. The 43 shared portrait/battle pairs still use identical image bytes and retain their original card backgrounds.

The optimized files decreased from 295,912,954 to 40,692,314 bytes (86.2% smaller). The other 152 runtime WebP files were left untouched to avoid repeated lossy encoding or needless changes to compact UI art. The six `xs039` files and their permission records are unchanged. Full pre/post hashes, sizes, selected qualities and quality measurements are recorded under `runtime_webp_compression` in `assets/PROVENANCE.json`. Historical import documents describe the original lossless import, not the subsequently optimized runtime bytes. Compression does not alter the source artwork attribution or permission scope.

## Item icons and quality borders (2026-12-06)

`assets/ui/items/` contains three original AI-generated atlases from Magpie / 生图小站 (`llm-lyzm-xyz-406/gpt-image-2.6`), 128 fixed-grid item/family/status icon crops and 16 quality border crops. The server catalog maps 155 static items plus dynamic gems, chips, curios and currencies onto this artwork. `manifest.json` records coordinates and `PROVENANCE.json` records generation IDs. Borders use nine-slice rendering with no center fill. No input or output images were visually inspected, in accordance with the request.

Rebuild metadata with `python scripts/build-item-icon-catalog.py`; reproduce crops with `python scripts/slice-item-icons.py`. Detailed local task notes and generation prompts are in `docs/物品图标优化/`.

## Gold lottery (2026-12-06)

`assets/ui/gold-lottery/` contains a Magpie / 生图小站 generated lottery machine and a 3×3 reward atlas (`llm-lyzm-xyz-406/gpt-image-2.6`). Ten WebP exports are used for the machine, seven reward tiers, a coin and a capsule. Exact fixed crop coordinates are recorded in its `manifest.json`; generation IDs and hashes are under `gold_lottery_20261206` in `assets/PROVENANCE.json`. No image was opened or visually analyzed. Reproduce the exports with `python scripts/slice-gold-lottery.py`. Detailed prompts and DOM-only acceptance records are in `docs/金币抽奖优化/`.

## 芯片与宝石扩展系列图标（2026-12-07）

`assets/ui/items/expansion-icons.png` 由 Magpie 生图小站 `llm-lyzm-xyz-406/gpt-image-2.6` 按本次用户请求生成。8 个静态图标通过 CSS 网格定位接入；名称与映射见 `docs/chips-gems-compatibility.md`，哈希和提示词摘要记录于 `assets/PROVENANCE.json`。遵照用户要求未进行读图或视觉验收。

## Module reference artwork (2026-12-07)

`assets/ui/module-replica/` contains the supplied adventure background and summon 4×4 animation sheet, copied unchanged for the requested UI replication. No images were generated or edited. Source purpose and hashes are recorded under `module_reference_20261207` in `assets/PROVENANCE.json`.

## 2026-12-07 自选宝箱与晴风UI

新增 `assets/gen/choice-chests-atlas.png`、`adventure-islands-atlas.png`、`sunlit-ui-icons-atlas.png`、`sunlit-buttons-atlas.png`，均通过Magpie生图小站 `llm-lyzm-xyz-406/gpt-image-2.6` 生成静态图集。按用户要求没有读取或视觉分析图片，直接通过CSS格位接入。完整提示词、格位和任务ID见 [docs/choice-chests-prompts.md](docs/choice-chests-prompts.md)，资产记录见 `assets/PROVENANCE.json` 的 `choice_chests_sunlit_ui_20261207`。

## 2026-12-07 竞技图标与资源岛

`assets/ui/final-polish/competition-icons.png` 与 `resource-islands.png` 为 Magpie 生图小站 `llm-lyzm-xyz-406/gpt-image-2.6` 生成的 1536×1024 静态图集，均使用 3×2 CSS 格位。前者包含问号、奖杯、交叉剑、赏金币、公会旗、奖励箱；后者包含六种岛屿外观，其中金矿、宝石、芯片与奇物岛接入资源群岛。全程未读取、打开或视觉分析图片。任务、提示词及无图验证记录见 `docs/最终优化/`，来源记录见 `assets/PROVENANCE.json` 的 `competition_polish_20261207`。


## Runtime WebP Optimization (2026-12-09)

Before deployment, 188 runtime PNG files were converted to WebP and five large
lossless WebP files were recompressed. The 969 runtime images decrease from
620,630,251 to 270,783,162 bytes (56.4% smaller). No image is resized, cropped,
stretched or redrawn; decoded alpha channels are byte-identical. RGB compression
is lossy unless a file is explicitly marked lossless. Previously compact or
lossy WebPs and the six specially licensed `xs039` images remain unchanged.

The encoder is libwebp 1.6.0, method 4, with alpha quality 100. RGB quality is
selected per file against measured native/display PSNR gates, with a lossless
fallback. Current delivery paths, hashes, dimensions and metrics are recorded
under `runtime_webp_compression_20261209` in `assets/PROVENANCE.json`. Earlier
import records still describe original source bytes and their permission scope.

## 2026-12-09 背包、角色培养与试炼之塔参考素材

`assets/ui/bag/`、`assets/ui/anime/`、`assets/ui/tower-v2/`、`assets/ui/tower-v3/` 原样复制自用户提供的三个独立 UI 模块。此次只复制文件和核对 SHA256，没有生成、转码、裁切、打开或视觉分析图片。参考模块说明将这些界面素材记录为 Magpie 生图小站生成；沿用原素材的权利与许可范围，不额外声明新的授权。逐文件来源及哈希见 [本次素材清单](docs/pr-bag-cultivation-tower-ui/data/reference-assets.json)。


## PR 16 Runtime WebP Delivery (2026-12-09)

The 24 new guild/tower PNG references are delivered as WebP at their original
dimensions, with byte-identical decoded alpha channels. Lossy RGB quality 85,
method 6 reduces 52,074,887 bytes to 8,816,090 bytes. This does not redraw, crop,
stretch or grant new rights to the artwork. Historical reference hashes still
identify the original supplied files; current delivery hashes are under
`pr16_runtime_webp_20261209` in `assets/PROVENANCE.json`.
The preexisting supply-chart WebP is a distinct transparency variant and remains
unchanged; the PNG reference has its own `-reference.webp` delivery path.

## Unused artwork cleanup (2026-12-10)

After checking 1,044 images against frontend code, CSS, server catalogs, content
definitions and maintenance scripts, 29 unused images (15,023,657 bytes) were
removed. Dynamic item sprites, quality borders, bag tabs, lottery rewards,
chest states and skill effects were checked separately and retained, together
with source atlases used by slicing scripts. Every removed file was backed up
locally and verified with SHA-256 before deletion.

The exact paths, final hashes, sizes and removal reasons are recorded under
`unused_image_cleanup_20261210` in `assets/PROVENANCE.json`. Earlier generation,
permission and compression records remain as historical provenance; their
presence does not imply that retired images are still shipped.
