# Progress log

Newest first.

## 2026-12-03: Phase 1 written

- Web app in `web/`: board picker, editor with examples, Build and Build and flash, Flash a file, output log with progress, serial monitor, settings for the build server and connection method. Phone layout with tabs, side by side on desktop, light and dark.
- WebUSB drivers for CDC-ACM, CH340, CP210x and FTDI (`web/js/usb/drivers.js`), and Web Serial for laptops.
- Arduino flashing with STK500v1 and Intel HEX; Pico and Pico 2 flashing with PICOBOOT and UF2.
- Build server in `server/` (Node, no packages) with a Docker image holding arduino-cli, the AVR core, the Pico SDK 2.1.1 and picotool.
- Tests: 35 unit tests, including models of Optiboot and the Pico boot ROM. The Pico server path was run locally: real builds for Pico and Pico 2 in about 0.2 s each, and their UF2 files flashed correctly to the boot ROM model. The Arduino server path couldn't be run here (no access to the Arduino package index); CI builds the image and compiles Blink for every board.

**Next:** try it on real boards from an Android phone (Mohammad), then Phase 2.

**Blocked (needs Mohammad):**
- Turn on GitHub Pages: Settings → Pages → Source: GitHub Actions.
- Host the build server somewhere (see `server/README.md`) and put its address in the app's settings.
- Test with real boards.
