# Changelog — WLED-Tree3D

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
