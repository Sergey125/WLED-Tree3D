# Changelog — WLED-Tree3D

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
