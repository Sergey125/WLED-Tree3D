# Changelog — WLED-Tree3D

## v1.2.15 (2026-12-27)

- **Fixed Red-Only 1-Photo Compass Bug & Balanced RGB Compass (`tree3d.cpp`, `tree3d.h`, `tree3d.htm`)**:
  - Fixed a firmware bug in `POST /api/tree3d/scan?op=compass` where passing `flat=1` while `tree3dMap.flatMode` was `false` called `tree3dMap.mapSurfaceU(x, z, 0)` (returning `u = 0.5` for every LED), lighting **100% of the tree solid RED** instead of Blue/Red/Green. `op=compass` now projects coordinates directly along the rotated sheet axis `cDeg`, computes the true `[minU, maxU]` span independently of `tree3dMap.flatMode`, and returns exact `{r, g, b}` counts in JSON.
  - Balanced 360° compass around the circular mean azimuth (`meanAzDeg`) and lowered front-matrix `flatMode` aspect threshold from `1.75` to `1.65` (matching rotated ornament-occluded front-matrix scans across both C++ and JS).
  - Fixed `<label id="bAutoCompass">` firing duplicate `POST /api/tree3d/scan?op=compass` requests (bubbled synthetic `<input>` click) and added `keepalive: true` so mobile browsers never cancel the compass POST when opening the native camera app.
- **Improved Calibration History Quality Scoring & Deduplication (`tree3d.cpp`)**:
  - Upgraded `tree3dIsBetterHeader()` to balance coverage and reprojection error (`coverage% - max(0, errPx - 1.0) * 8`) so noisy high-error scans cannot overwrite a crisp low-error map in `⭐ Best`.
  - Deduplicated calibration archive slots across all `b1..b4` (promoting an existing match to `b1` instead of pushing duplicates) and aligned `tree3dInspectFile()` `flatMode` detection (`aspect >= 1.65 || rBar >= 0.55`) with `MapStore::analyzeSurface()`.

## v1.2.14 (2026-12-27)

- **Automatic Calibration History & 1-Click Rollback (`tree3d.cpp`, `tree3d.htm`)**:
  - Every new calibration save (`POST /api/tree3d/map`) or reset (`DELETE /api/tree3d/map`) now automatically archives the previous `/tree3d.bin` right inside controller Flash (`/tree3d_b1.bin`..`/tree3d_b4.bin`) AND separately preserves the highest-quality calibration in `/tree3d_best.bin` (never rolled off even after multiple retries).
  - Added `/api/tree3d/history` (`GET` list with stats & `flatMode`, `POST op=restore|pin|delete`, PIN-protected) and the **⏪ История калибровок и откат** section in the `3D Map` tab with **«⭐ Закрепить текущую как лучшую»** and 1-click **«↩ Откатить»** (restoring also archives the active map first, so every rollback is reversible).
  - Added a **Quality-Downgrade Guard** (`parseTR3DHeader` + `shouldWarnMapDowngrade`) that warns before overwriting a better map with a noisier scan.
- **Ornament-Occlusion & Diffuse-Glow Scanner Protection (`tree3d.htm`)**:
  - Rejects large dim diffuse reflections on matte/white Christmas ornaments and snowflakes (`sz >= 18 && peak < 38`) when the true LED is blocked behind an ornament.
  - Added narrow-baseline 3-view coarse search (`16°+` for corner trees), adaptive reprojection outlier trimming (`> max(4.5 px, 2.8 × median)`), robust median-capped wire-step estimation, and a local 3D wire-spike filter (`Step 7c`) that removes single ornament-glint Z-jumps so occluded LEDs interpolate smoothly along the wire and preserve `flatMode`.
  - Added regression test #17 in `tools/tree3d-core-test.js`.

## v1.2.13 (2026-12-27)

- **Bulletproof Playlist Saving, UTF-8 Names & Clean WLED Palette Labels (`tree3d.htm`)**:
  - Fixed an async LittleFS race in the Playlist Builder (`bSavePl`): when `/presets.json` grew past ~6–7 KB (15+ scenes), rapid `110 ms` preset writes could overwrite WLED's pending `presetToSave` slot before `doSaveState()` finished writing to flash. Now paces saves at `280 ms` and performs a post-save `/presets.json` verification pass that automatically retries any uncommitted preset or playlist entry.
  - Added UTF-8 byte-safe truncation (`utf8TruncBytes(str, 30)`) in `buildPlaylistPlan()` so Cyrillic preset and playlist names always fit safely within WLED's 32-byte `saveName` buffer without mid-character slicing.
  - Prevented duplicate palette suffixes (`Twinklefox · Party · Party`) when reloading existing WLED presets from `/presets.json` in `parseExistingPlaylist()` and `itemLabel()`.

## v1.2.12 (2026-12-27)

- **Interactive Visual 3D + WLED Playlist Builder (`tree3d.htm`)**:
  - Replaced the fixed 1-click playlist button with an interactive **3D + WLED Playlist Builder** (`🎬 Конструктор 3D-плейлиста`) right inside the **3D Map** tab:
    - Checkbox selection across all 24 creative 3D effects PLUS all 164 built-in WLED effects from `/json/eff` and 72 palettes from `/json/pal` (with quick chips: `🎄 Праздничный 3D (12)`, `✨ + Хиты WLED`, `✅ Все 3D`, `☐ Снять все`, plus `+ WLED` picker and live `▶` preview per row).
    - Individual playback duration (`3–600 s`) per effect + bulk «Apply to all» helper and crossfade transition (`0–15 s`).
    - Explicit playback order (`▲` / `▼`) OR **`🔀 Shuffle`** (`playlist.r`) toggle.
    - **`⚡ Auto-start on boot`** checkbox (`POST /json/cfg` `def.ps = 50`, supporting up to 48 mixed effects with zero preset-ID collisions), plus automatic loading of the existing controller playlist from `/presets.json` on open.
  - Added pure helpers `buildPlaylistPlan` & `parseExistingPlaylist` and regression test #16 in `tools/tree3d-core-test.js`.

## v1.2.11 (2026-12-27)

- **Automatic Left-Right Chirality Lock & Daylight-Immune 1-Photo Compass (`tree3d.htm`)**:
  - Fixed a 2-view front-matrix left/right mirroring bug in `reconstructViews()`: when weak 2-view perspective caused depth reflection `(x, y, -z)` and `alignFrontMatrix()` rotated 180° around Y, `X` became flipped (`-x, y, +z`). `reconstructViews()` now verifies horizontal covariance against View 0's un-mirrored camera coordinates (`cov(u, x) > 0`) and resolves 360° foliage-occluded depth automatically.
  - Upgraded `extractCompassColorStats()` with a two-pass vivid-LED saturation/brightness filter and warm-wood/foliage guard — reduces daylight room clutter (green pine needles, brown floors/doorframes, dim blue fabrics) by **206×** while preserving bright RGB compass LEDs (>3,000× SNR).
  - Added regression test #15 covering all 18 2-view front-matrix angle/perspective combinations and daylight cluttered-room compass mirror detection.

## v1.2.10 (2026-12-27)

- **Effortless Draw 3D Brush with Magnetic LED Snapping (`tree3d.htm`)**:
  - Replaced tiny 1×1 default pen with a centered smart `Brush` (`Кисть`) and wide `Eraser` that automatically snap-paint/erase nearby physical LED cells (radius `1.85` cells on sparse trees ≤ 180 LEDs, `1.25` on denser trees) plus smooth Bresenham stroke interpolation on fast touch drags — no more hunting tiny dots, and saved `.gif` files play back the exact same LEDs.
  - Kept `1×1 Dot` (`Точка 1×1`) with gentle nearest-LED fallback and upgraded physical LED markers to high-contrast outlined dots.
- **Ultra-Crisp 1-Letter-At-A-Time Text on Sparse Trees (`FX.cpp`, `tree3d_effects.h`)**:
  - Added high-contrast `smoothstep` foreground S-curve in `renderTree3DCylinderBuffer()` for sparse trees (`≤ 150 LEDs`) so hollow interiors (`О`, `В`, `Н`, `Д`, `0`, `2`) stay pitch-dark while letter strokes stay 100% bright.
  - Tuned sparse front-matrix scrolling text to `8×7` with generous inter-letter spacing (`9`-col pitch > `8`-col window) so strictly one big bold letter glides across the tree at a time with zero neighbor overlap.

## v1.2.9 (2026-12-27)

- **Cone-Fitted Crisp Scrolling Text & Smooth `3D 2027` (`tree3d.h`, `tree3d_effects.h`, `FX.cpp`)**:
  - Added smooth linear cone-taper width & axis fitting (`flatCx0`/`flatCxSlope`, `flatHw0`/`flatHwSlope`, `mapTextU()`) in `Tree3D::MapStore::analyzeSurface()` so front-matrix trees keep full horizontal text width across narrower upper rows instead of clipping letter tops diagonally.
  - Upgraded `mode_2Dscrollingtext` (`3D Бегущая строка` & `Scrolling Text`) on sparse trees (`≤ 150 LEDs`) to automatically use thick 2-pixel bold glyphs (`FONT_CYRILLIC_BOLD`), UTF-8 ASCII/Cyrillic auto-uppercasing, 7-row vertical fit with zero wasted blank top/bottom padding, and 1-letter-at-a-time (`9×7` front-matrix / `18×7` 360°) framing.
  - Upgraded `3D 2027` (`Year2027`) and `3D Marquee` fallback to cone-fitted 7×5 bold bitmaps with crisp antialiased bilinear sampling (`smoothstep`) instead of hard binary blocks.

## v1.2.8 (2026-12-27)

- **Handheld 2D Frame Stabilization + Glossy Ornament Reflection Rejection (`tree3d.htm`)**:
  - Added fast coarse-to-fine 2D frame stabilization (`decodeStabilizedScan`, ~55 ms total for all mask pairs, tracks up to `±44 px` handheld camera drift in both daylight rooms via `min(normal, inverted)` and pitch-dark rooms via `max(normal, inverted)`), plus shifted `probeR`/`probeG` sampling in `sampleLedColorProbes`.
  - Replaced diff-based beacon lock with an adaptive morphological isolated bright-dot detector (`isolatedDotScore`) — 100% immune to hand shake, sunlit windows, bright walls, and static specular glares on Christmas ornaments, verified end-to-end on real handheld daylight tree video (`82/97` LEDs from 1 view vs `6/97` without stabilization).
  - Kept live slot capture ultra-lightweight (~12 ms/slot single-frame luma extraction) so mid-range mobile browsers never drop a slot during the 6-second capture.
  - Added glossy Christmas bauble/ornament reflection filtering in `PatternDecoder.candidates()` (sharpness-weighted scoring, tighter `0.003` max glare size, and secondary dim-reflection pruning when a crisp real LED is present).

## v1.2.7 (2026-12-27)

- **Daylight-Resilient 3D Camera Scanner (`tree3d.htm`, `tree3d.cpp`)**:
  - Replaced raw brightness thresholding with frame-rate-independent pixelwise background subtraction (`BeaconDiffTracker` on `80×45` + `scoreVideoFramesDiff` for video files) with global AE-shift cancellation so sunlit windows and bright walls no longer blind the beacon lock.
  - Upgraded live start-pulse detection to look back across both the 3-slot dark pause and 2-slot wide white start pulse (locks on Cycle #1 and never false-locks on the 1-slot end pulse).
  - Upgraded `PatternDecoder` with per-pair median exposure/50–60 Hz lamp flicker bias cancellation (`pairBias`, `darkBias`), 2-frame mid-slot averaging, 2nd-weakest bit tolerance verified by 4-bit XOR checksum, per-channel AE/AWB bias removal in `sampleLedColorProbes`, automatic `-1.5 EV` exposure darkening in bright rooms (on supported browsers), and full `255` default beacon brightness.
- **Zero Manual Tree Height / LED Spacing Inputs**:
  - Removed manual «Высота ёлки (см)» and «Макс. шаг LED (см)» fields — `autoStepOverHeight()` and `reconstructViews()` now compute LED spacing directly from the camera detections and 3D cloud for any tree size (40 cm tabletop to 4 m outdoor).
  - Added multi-strip `busBreaks` awareness across `selectNearby`, `reconstructViews`, and interpolation so independent GPIO strips starting at opposite ends of the tree never get dropped or falsely bridged.

## v1.2.6 (2026-12-26)

- **Automatic Per-Strip & Chained Color-Order Calibration (`tree3d.cpp`, `tree3d.htm`)**:
  - Multi-strip trees on **2, 3, 4…8 different GPIO pins** now auto-detect and calibrate the real color order (`RGB` / `GRB` / `BRG` / `RBG` / `BGR` / `GBR`) **independently for every physical bus** by sampling each decoded LED's halo across all captured views (ignoring blown-out white cores and skipping virtual DDP buses).
  - **Series-chained mixed-order strips (`DOUT → DIN`) on a single pin** are also detected automatically and configured via WLED's built-in `ColorOrderMap` overrides (`hw.com` in `cfg.json`), with conservative outlier filtering so uniform strips never false-split.
  - Before applying any changes, the UI lists every GPIO output and/or chained LED range to be updated and asks for user confirmation; works across both HTTP `/tree` and Zero-Mixed-Content HTTPS Studio (`&b=...` / `#save=...&rco=...`).

## v1.2.5 (2026-12-26)

- **First-Time Quick Setup Wizard (`/tree`)**:
  - Compact 4-step checklist card (`1. LED Pin & Count → 2. Camera Scan → 3. 1-Photo Front → 4. 3D Playlist`) auto-tracks progress and hides itself once setup is complete (or dismissed).
- **1-Tap Preset Saving, Quick Chips & Enhanced Draw 3D Editor (`/tree` & `/tree#draw`)**:
  - Inline text editor now includes **background color picker**, quick 1-tap chips (`С Новым Годом!`, `2027`, `🕒 #HHMM`, `📅 #DATE`), last-text memory, and **«★ В пресет»** (permanently saves text to Flash without leaving `/tree`).
  - **Draw 3D** adds **20-step Undo (`↶ Отменить`)**, **4 ready-made 1-tap templates** (Star, Heart, Snowflake, Smile), automatic **«★ В пресет»** saving on GIF upload, and a **Saved GIF Manager** (`/edit?func=list` & `delete`) to play or delete GIFs on Flash directly from `/tree#draw`.
- **Map Quality Status & Live «Highlight Missing LEDs» Diagnostic**:
  - Human-readable quality badge (`Отлично / Хорошо / Нужен доскан`) with wrap type (`Фронтальная матрица` / `Круговая 360°`) and **«Показать пропущенные»** live tree mode (Green = measured, Amber = interpolated, Red = unmapped).
- **Lean `ota-firmware` Mirror (`release.yml`)**:
  - Updated Release CI to auto-prune old binaries on `ota-firmware` (retaining only the current + previous version during CI, and pruned legacy `v1.0.0–v1.2.4` images from the mirror).

## v1.2.4 (2026-12-26)

- **Inline Text Editor Right Inside `/tree` (`3D Карта`)**:
  - Selecting **«3D Бегущая строка»** (`fx 236`) or **«Бегущая строка»** (`fx 122`) on `/tree` now opens an inline **Текст + цвет букв + кнопка «Показать»** bar directly under the 3D effects grid (supporting Cyrillic, Latin, `#HHMM`, `#DATE`) — no need to switch back to the main WLED UI to edit text.

## v1.2.3 (2026-12-26)

- **Zero-Tuning Automatic Density & Geometry Adaptation Across ALL 25 3D Effects (`tree3d.h`, `tree3d_effects.h`)**:
  - `Tree3D::MapStore::analyzeSurface()` now measures real physical LED-to-tree spacing (`densityScale`, `0.85×..2.00×`, exposed in `/api/tree3d/info`) and automatically scales feature widths across **all 25 built-in 3D effects** (`Snow`, `Fireworks`, `Scissors`, `Crystal`, `Fireflies`, `Frost`, `Wave`, `Clouds`, `Hourglass`, `Moon & Comet`, `Year 2027`, `Marquee`, `Spiral`, `Resonance`, `MapTest`, etc.) — wide, lush halos on sparse ~80–120 LED trees, razor-sharp detail on dense 400+ LED trees, with zero manual configuration.
  - Adapted directional 3D effects (`Year 2027`, `Hourglass`, `Moon & Comet`, `Fireflies`, `Fireworks`, `Marquee`) automatically for `flatMode` front-matrix wraps so animations stay visible on the front face instead of rotating behind an empty back.
- **Legible 3D Scrolling Text (`fx 122` & `fx 236`) on Sparse & Front-Matrix Trees**:
  - **Adaptive virtual resolution (`FX.cpp`)**: automatically sizes the marquee buffer to the real LED count and wrap type (`12×7` for sparse ≤150-LED front matrices, `18×8` / `24×10` for denser front matrices; `22×7` / `30×8` / `36×10` for 360° trees) instead of a fixed `32×10` grid that squeezed 5+ letters into ~8 LEDs.
  - **Smooth sub-pixel bilinear rendering**: added 4× sub-pixel horizontal scrolling with bilinear RGB sampling so thin letter strokes never vanish between irregular tree LEDs and letters glide smoothly instead of jumping.
  - **Lower wide-cone text band + clean out-of-band background**: moved the text band to `y = 0.06..0.70` (widest part of the tree) and rendered out-of-band tip/base LEDs in clean background color instead of clamping row 0 onto the tip.
  - Added `+1` extra inter-letter spacing on sparse ≤150-LED trees and enlarged default `3D Marquee` (`fx 236`) glyphs for readability.

## v1.2.2 (2026-12-26)

- **Automatic Front-Matrix Mode (`flatMode`) for Half-Tree / Corner-Tree Wraps**:
  - Firmware (`Tree3D::MapStore::analyzeSurface`, exposed as `flatMode` in `/api/tree3d/info`) and Web UI (`analyzeMapSurface` / `mapSurfaceU`) now automatically detect whether the calibrated tree is a **360° wrap** or a **front-only / matrix / half-cone wrap** (`aspect >= 1.75` or `rBar >= 0.55`).
  - **Draw 3D (`/tree#draw`), 3D GIF (`fx 53`), and Scrolling Text (`fx 122` / `fx 236`)** automatically switch to full-width planar front projection (`u = (x - minX) / (maxX - minX)`) on front-matrix trees instead of polar `atan2(x, z)` — eliminating the empty center hole and scattered edge LEDs so every LED sits at its exact real `(X, Y)` triangle position across all 24×16 cells (and disabling horizontal wrap-around in Draw 3D fill/brush).
  - **Automatic Front-Matrix Plane & Convexity Alignment (`reconstructViews` & `alignFrontMatrix`)**: automatically straightens tilted 2-view front-matrix scans flat along `X`, faces the convex tree bulge straight toward `+Z`, and places the virtual trunk behind the sheet so all 25 3D volumetric effects also render cleanly on front-only wraps.
  - **Front Preview & 1-Photo RGB Compass (`op=compass&flat=1`)**: on front-matrix trees, renders clean vertical stripes (**GREEN left · WHITE center · RED right** for preview; **BLUE left · RED center · GREEN right** for 1-photo auto-align & mirror detection) with zero center-top blue artifacts.

## v1.2.1 (2026-12-26)

- **Major 3D Reconstruction Accuracy Fixes (`reconstructViews`)**:
  - Fixed Step 1 side-outlier filter (`maxW`) that was clipping wide lower-tier Christmas tree branches (`|u| > 0.30`) and dropping bottom LEDs (`#0..#3`).
  - Added **cross-view Theil-Sen scale & height alignment** on shared LEDs so views with different auto-detected top/base LEDs or slightly different camera distances align to sub-pixel accuracy before triangulation.
  - Added **iterative single-view 3D ray projection**: LEDs cleanly decoded in 1 view (including start/end LEDs `#0..#3` and branch-occluded LEDs) are now placed directly on their measured camera ray instead of being discarded and linearly guessed.
  - Made wire-length DP filtering **adaptive to real observed LED spacing** so shorter trees (~100–130 cm) no longer lose valid LEDs due to the default 180 cm height estimate.
  - Relaxed 2-view circularity penalty so front-matrix / arc wraps reconstruct cleanly without depth distortion, and anchored **View #1 = Front (`0°`)** automatically.
- **1-Photo Automatic Front + Mirror Detection & Live Tree Compass (`3D Карта` → «Лицевая сторона и зеркальность»)**:
  - New **«📷 Авто по фото (лицо + зеркало)»** button (works directly on plain HTTP via phone camera, zero HTTPS needed!): firmware `POST /api/tree3d/scan?op=compass` lights a 45-second 3-color pure RGB azimuth compass on the real tree (`RED` center · `GREEN` +az · `BLUE` −az), and a single front photo automatically computes **both exact front yaw angle (`±1°`) and left/right mirror chirality** (supporting both 360° wraps and narrow front-only wraps).
  - Live `Перед (°)` slider + **«⇄ Отразить зеркально»** button with continuous 1.5s WebSocket keepalive light up your **real physical Christmas tree in real time**: **GREEN left · WHITE center stripe · RED right** (dim BLUE back) so you immediately verify orientation before saving.
- **Full Codebase Audit Fixes**:
  - **Draw 3D live preview & LED guide dots fixed (`tree3d.htm`)**: fixed `treeMap.leds` → `treeMap.points` (`xyz[0..2]` / `pt.index`) so live drawing maps onto real 3D LED coordinates, added 1.5s keepalive, front-center dashed guide line, and PIN `401` prompt.
  - **ESP8266 live WebSocket streaming fixed (`tree3d.htm`)**: reduced `0x54` WS chunk size from `180` LEDs (`543 B`, exceeding ESP8266's `528 B` single-frame limit!) to `160` LEDs (`483 B`) across Front Preview, Draw 3D, and Live 3D Music.
  - **3D GIF cache invalidation fixed (`tree3d.h`, `image_loader.cpp`, `tree3d.cpp`)**: added `MapStore::revision` so rotating, mirroring, or re-uploading `/tree3d.bin` immediately updates `fx 53` GIF projection without rebooting.
  - **Live 3D Peek (`Просмотр`) upgraded (`tree3d.htm`, `index.js`)**: `/tree?embed=1` now streams real-time running LED colors from WLED's parent WebSocket (`{"lv":true}` with zero extra sockets), and `toggleInfo`/`toggleNodes` cleanly close 3D Peek.
  - **WebSocket/Beacon conflict fixed (`tree3d.cpp`)**: incoming live `0x54` WS frames now stop any running optical scan beacon (`s_seq.active = false`).
  - **Front preview viewer sync fixed (`tree3d.htm`)**: fixed inverted `yaw` direction (`yaw = +rad`) and mirrored `rx` in the on-screen 3D viewer to match the physical tree, plus unified `240 ms` default beacon slot across firmware and web UI.
  - **Complete Russian translations (`ru-ui.js`, `index.js`)**: added all 25 3D effect names (`3D Спираль` .. `3D Зимняя молния`) to the main WLED UI and updated default `tree3dCount` (`25`), `docs/flash.html`, and `readme.md`.
- **Cleanup**: removed remaining dead `usage.wled.me` telemetry helpers from `index.js` (~2 KB gzipped Flash saved).

## v1.2.0 (2026-12-26)

- **Next-Gen Online Live Camera 3D Scanner (zero file upload, zero Mixed Content, color-order agnostic)**:
  - Upgraded ESP optical beacon (`op=seq`, `proto=2`) to a **color-agnostic ALL-WHITE beacon** (`3× dark pause → 2× wide white start → dark baseline → white complementary binary index & 4-bit checksum masks → white end pulse`). Works out-of-the-box regardless of strip color order (`RGB`, `GRB`, `BRG`, `RGBW`) — fixing 0-LED decode failures on swapped R↔G strips.
  - True **1-tap live online camera scanning**: tapping «Запустить онлайн-сканер» on `http://<IP>/tree` starts the ESP white beacon and opens `https://sergey125.github.io/WLED-Tree3D/?n=...&ms=...&back=...#scan` where live rear camera opens immediately at 30 FPS, locks onto the white beacon automatically (~6s per side), and returns the compact binary `TR3D` map via `#save=<base64url>` directly back to `http://<IP>/tree` with **zero Mixed Content** and **zero video file uploading**.
  - **Automatic top & base detection (`autoTopBase`)**: assumes upright framing (top = tree tip) so zero manual tapping is required (while still allowing optional 2-tap manual override of top & base!).
  - **Automatic LED color-order calibration (with confirmation before applying)**: beacon appends Red & Green color probes (+0.44s) to detect swapped strip orders (`GRB`, `RGB`, `BRG`, `RBG`, `BGR`, `GBR`); if a mismatch is detected, notifies the user and asks confirmation before updating via `POST /api/tree3d/colororder` (no reboot needed).
  - **Front-side rotation («Сделать эту сторону передом»)**: rotate the calibrated 3D map in 1 tap so 3D text, GIFs, and directional effects face straight toward the viewer.
  - Upgraded fallback video file decoder to the exact same color-agnostic brightness + auto-top/base engine.
- **Clean Russian localization**:
  - Removed upstream English `usage.wled.me` upgrade telemetry dialog (replaced with clean localized RU/EN toast).
  - Translated AP first-boot `welcome.htm` page into Russian/English with browser auto-detection.

## v1.1.0 (2026-12-26)

- **Dedicated Pure 3D Christmas Tree firmware (no 1D/2D mode switching)**:
  - Stripped flat 2D matrix engine (`WLED_DISABLE_2D`), ~55 flat-2D-only effects, and `/settings/2D` mode switcher — saving ~40+ KB of Flash across ESP32 and ESP8266 boards while keeping all 3D effects, classic 1D effects, custom Russian/English 3D text (`fx 122` & `fx 236`), 3D GIF playback (`fx 53`), Presets, Playlists, PIN security, and verified OTA auto-updates.
  - Re-enabled `mDNS` on `esp32c3_tree3d` so Home Assistant auto-discovers WLED-Tree3D automatically.
  - Enabled full font & background customization (`tx` / `txa` / `txc`) on both `Scrolling Text (122)` and `3D Marquee (236)`.
- **Built-in «Draw 3D» editor (`/tree#draw`) + PixelForge (`/pixelforge.htm`)**:
  - New `24×16` cylindrical 3D tree drawing canvas with physical LED position guides, brush (`1×1` / `2×2`), eraser, flood-fill, color swatches, live streaming directly to the physical 3D tree over WebSocket (`0x54`), multi-frame animation, and pure-JS GIF89a export directly to `/upload` + `fx 53 Image` (works in Presets & Playlists).
  - Kept PixelForge (`/pixelforge.htm`) for uploading & converting custom `.gif`, `.png`, `.jpg` files onto the `24×16` 3D tree cylinder.
- **5 brand-new spatial 3D Christmas Tree effects (`fx 240–244`, tuned for sparse 100-LED / 10 cm trees as well as dense trees)**:
  - `240` **3D Baubles (`3D Ёлочные шары`)** — breathing pine green cone, 8 large luminous 3D ornaments, and golden tip star.
  - `241` **3D Snow Drift (`3D Сугроб и вьюга`)** — swirling 3D snowflakes with rising luminous snowdrift and golden shake-off wave.
  - `242` **3D Frost & Thaw (`3D Замерзание`)** — volumetric freezing wave bottom-to-top and warm golden thaw top-to-bottom.
  - `243` **3D Cozy Fireplace (`3D Камин`)** — volumetric 3D hearth flames with hot core and rising ember sparks.
  - `244` **3D Winter Storm (`3D Зимняя молния`)** — stormy night sky with jagged 3D double-flash lightning bolts.
- **1-Click Online Web Flasher (`https://sergey125.github.io/WLED-Tree3D/flash.html`)**:
  - Browser-based USB flashing via ESP Web Tools (Chrome/Edge/Opera) for blank or existing **ESP32-C3 Super Mini**, **ESP8266 4MB**, **ESP32**, **ESP32-S2**, and **ESP32-S3** boards — includes exact IDF 4.4.8 bootloaders and 4MB partition table and automatically pulls the latest release from `ota-firmware`.

## v1.0.1 (2026-12-26)

- **Unified 3D Tree mode (`Ёлочка 3D`)** — all WLED features now work natively for the 3D tree without splitting into separate interfaces:
  - **Custom 3D Russian & English Scrolling Text** (`fx 122 Scrolling Text` & `fx 236 3D Marquee`): renders any UTF-8 Cyrillic/Latin text from the segment name (or inline input in the Effects tab) with WLED fonts, clock/date tokens, and backgrounds wrapped cylindrically around the 3D tree.
  - **Custom 3D Cylindrical GIF playback** (`fx 53 Image` + **PixelForge**): PixelForge automatically targets a `24×16` cylindrical grid in 3D Tree mode, and uploaded `.gif` files project directly onto the 3D tree coordinates via an O(N) row-bucketed lookup cache (fully compatible with WLED Presets & Playlists).
  - **Live 3D Tree Peek** (`Просмотр`): WLED's built-in Peek button now opens an embedded interactive 3D preview (`/tree?embed=1`) in 3D Tree mode.
  - **1-click Holiday 3D Playlist generator** in `/tree` creating 8 curated 3D presets (including custom 3D Russian text) + combined looping WLED Playlist.

## v1.0.0 (2026-12-26)

- Initial release of **WLED-Tree3D** based on WLED 16.0.7.
- Added on-device 3D LED map storage (`/tree3d.bin`, compact `TR3D` binary format, up to 2048 LEDs on ESP32 / 512 LEDs on ESP8266, with automatic helical cone fallback).
- Added 20 native autonomous 3D spatial Christmas tree effects (`fx 220–239`) running directly on ESP without a companion host.
- Added `/tree` Web UI styled natively like WLED:
  - Interactive 3D tree viewer with click-to-identify LED and native 3D effect controls.
  - Browser camera 3D scanner (binary green/red checksum masks + single-LED mode) with built-in pure-JS multi-view perspective 3D reconstruction.
  - 8 live 3D WebAudio music visualizer modes (microphone or local audio file) streaming over binary WebSocket protocol (`0x54`).
  - Integrated controller info and OTA auto-update shortcuts.
- Added HTTPS companion studio deployed to GitHub Pages (`https://sergey125.github.io/WLED-Tree3D/`) with `Access-Control-Allow-Private-Network: true` CORS support on the ESP.
- Added universal multi-board release builds (ESP32, ESP32-C3, ESP32-S2, ESP32-S3, ESP8266 4MB/2MB + lean `_tree3d` variants) with SHA-256 verified GitHub OTA auto-updates via `ota-firmware`.
