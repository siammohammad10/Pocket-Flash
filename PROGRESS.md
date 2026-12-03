# Progress log

Newest first.

## 2026-12-03: Phase 2 (ESP32, Mega, Pico reboot, examples)

- Arduino Mega 2560 flashing with STK500v2 (`web/js/flash/stk500v2.js`), tested against a model of the Mega's bootloader, including addresses above 128 KB.
- ESP32 flashing through the ROM bootloader (`web/js/flash/esp32.js`): DTR/RTS reset, sync, chip check, faster baud over WebUSB, compressed 1 KB blocks, MD5 check, restart. Tested against a model of the ROM loader that follows the reset circuit, checks block checksums and sequence numbers, and inflates the data with zlib. Only the original ESP32 is accepted for now.
- MD5 in plain JavaScript (`web/js/flash/md5.js`), checked against Node's.
- The server builds for `mega` and `esp32` (arduino-esp32 3.0.7). ESP32 builds return one merged image at 0x0; if the core doesn't make one, the server lays out the pieces itself.
- A running Pico is restarted into BOOTSEL through the Pico SDK's USB reset interface before asking for the button.
- New examples: PWM fade, analog input and an I²C scanner for Arduino and Pico, and the same plus a Wi-Fi scan for the ESP32. The Pico examples were compiled here for Pico and Pico 2; CI compiles every example for every kind of board.
- 52 unit tests pass. The app was checked at 390 px and 1280 px in light and dark with the ESP32 selected.

**Next:** test on real boards (Mohammad). Then saving projects and GitHub sync, or Phase 3 (iCE40 FPGAs).

**Not tested yet:** none of this has run on a real board. The ESP32 and Arduino builds were only compiled in CI, not here (no access to the Arduino package index from this session).

**Blocked (needs Mohammad):**
- Turn on GitHub Pages: Settings → Pages → Source: GitHub Actions.
- Host the build server and put its address in the app's settings.
- Test with real boards: Uno or Nano, Mega, ESP32 and Pico, ideally from an Android phone.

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
