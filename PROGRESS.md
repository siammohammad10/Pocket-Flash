# Progress log

Newest first.

## 2026-12-10: shorter README

- Done: at Mohammad's request, the status note and the roadmap are out of the README. The roadmap is now in `ROADMAP.md`, and what's been tested is in the board guide (`docs/boards.md`).
- Next: test real boards, starting with a Pico.

## 2026-12-10: new walkthrough video

- Done: the demo video is now a 1:46 walkthrough. An Uno program is typed out and explained, built on GitHub in `pf-builds` (the first build really fails on a missing semicolon, the second really succeeds: 2240 bytes, 119.8 s), then flashed (Mohammad's real Uno R3 screenshot from December 4) and run (the same program on simavr with Optiboot, with the LED and serial output at their recorded times). The voice is Kokoro, an AI voice. The poster in the README is new too.
- Next: try a more natural voice if huggingface.co can be reached from the build session.
- Blocked: nothing.

## 2026-12-10: first build on GitHub from Mohammad's account

- Mohammad set up building on GitHub: a private repo (`pf-builds`) and a fine-grained token in the app's Settings. The first build added the workflow and compiled a changed Blink for the Uno: 2611 bytes, in 139 s. The earlier test build took 88 s, so the app and docs now say "a minute or two" instead of "about a minute".
- Snags on the way, worth making easier later: GitHub's name check failed while creating the repo, and the first try used a repo name the token couldn't see, which GitHub reports as "not found".

## 2026-12-10: testing against real bootloader code in emulators

With no boards at hand, I ran each board's real bootloader code in an emulator and flashed it with PocketFlash's own code (`tests/emulators/`):

- **Uno, old Nano, Mega 2560** (simavr, with Optiboot, ATmegaBOOT and STK500v2 from ArduinoCore-avr 1.8.6): flash, read back, then the test sketch prints, counts, echoes and blinks pin 13 on time. The Mega also took a 200 KB program across the 64 KB and 128 KB boundaries.
- **ESP32, ESP32-C3, ESP32-S3** (Espressif's QEMU, with the chips' ROMs): flash, MD5 check, and the emulated flash chip holds exactly the image. The ESP32 and C3 boot and run the sketch; the S3 boots, but its sketch prints over USB, which QEMU doesn't have. QEMU can't change baud rate in the ROM (esptool fails there too), so the switch to 460800 wasn't tested.
- **Pico** (rp2040js with the RP2040 B1 boot ROM, plus a flash chip, double-buffered USB endpoints and the watchdog reboot I added): enumerates in BOOTSEL, PocketFlash erases 9 sectors, writes 129 pages, reads them back and reboots; the program comes up as USB serial and prints. Then restarting it into BOOTSEL works.

Two bugs found and fixed:
- After a reset, syncs sent while Optiboot was still starting were all answered at once and put the next reply out of step. PocketFlash now drops those answers and syncs again, as avrdude does.
- Restarting a running Pico into BOOTSEL never worked: the request went out as a vendor request, which TinyUSB sends to an app-wide callback that the Pico SDK uses only for the Microsoft OS descriptor, so the Pico stalled it. It's a class request now, as picotool sends it, and a stall is reported as a refusal.

Not covered by emulators: the USB-serial chips, the browser, real reset timing, the Pico 2, the MSP430 and the FPGA boards.

**Next:** real boards when Mohammad has them.

## 2026-12-04: building without a server

- Examples flash with no build server. On main, CI builds every example for every board (`server/prebuild.mjs`, 69 of them), and the Pages workflow, which now runs after CI passes, publishes them in `prebuilt/` with an index of code hashes. The app uses that file when the editor holds an unchanged example. The service worker keeps them once used, so they flash offline too.
- Your own code builds on GitHub Actions in a private repo of yours (`web/js/github-build.js`, `docs/github-builds.md`). The app adds a workflow to the repo, dispatches it with the board and the code, polls for a result branch, reads it and deletes it. The workflow runs `node server.js --build <board>` in the build server's image, which CI now publishes to ghcr.io, with no network. Settings has a new field for the repo; the token needs Actions, Contents and Workflows.
- Checked: 109 tests pass, including a model of the Actions API (dispatch, runs, branch deletes, missing permissions, a failed run, a time limit). In Chromium, the app used a prebuilt Pico example with no server, and built changed Uno code and a compile error through the GitHub path against that model. The pre-builder ran locally for the boards whose toolchains are here (17 of 69).
- On GitHub: CI built all 69 examples and published the image, and the Pages deploy picked up the examples. A real build of the Uno test sketch through the workflow (dispatched in this repo) took 88 s from dispatch to result, pulled the image without signing in, and gave 4042 bytes, the same size as the copy built by hand; the files differ only where the sketch prints its build time.
- The app's own branch delete wasn't exercised for real; the session's GitHub access can't delete branches, so the test's result branch `pocketflash-builds/real1796379226test` is still in this repo. It's safe to delete.

**Next:** Mohammad sets up his builds repo and token (`docs/github-builds.md`) and builds from his phone.

## 2026-12-04: first real board, an Arduino Uno R3

- Mohammad flashed a test sketch to his Uno R3 from Chrome on his Android phone, through PocketFlash's own WebUSB drivers, using Flash a file (no build server is running yet). The log: reset into the bootloader, chip signature 1E 95 0F (ATmega328P), 4042 bytes written in 32 pages, read back and matched.
- The test sketch blinks 3 times then pauses, prints a count every second at 9600 baud, and echoes what's sent to it. It was built with avr-gcc 7.3 and ArduinoCore-avr 1.8.6, and run in simavr before flashing. Whether the LED pattern and the Monitor work on the board hasn't been reported yet.

**Next:** the Monitor on the Uno, then the other boards. Building needs a build server running somewhere the phone can reach over https.

## 2026-12-04: demo video and a tidier repo

- Added the 85-second demo video (`docs/media/pocketflash-demo.mp4`, 9 MB) and a poster for the README. The Pages workflow publishes it at `/demo.mp4` next to the app, and the README's poster and "Watch the demo" badge link there.
- The service worker now only handles the app's own files, so the video and anything else on the site isn't cached with the app. Checked in Chromium: the app still opens offline, and other files are left alone.
- The README is shorter. Board setup, GitHub, FPGA, MSP430 and how-it-works details moved to `docs/`. The how-it-works diagram now includes the FPGA and MSP430 toolchains, and the file list covers every file.
- Bootloader models moved to `tests/models/`; the local web server moved from `server/dev-static.js` to `scripts/serve.js` (still `npm run serve`). Tests: 92 pass.

**Next:** real board tests (Mohammad).

## 2026-12-03: eZ-FET write-up

- CI built all four MSP430FR6989 examples with TI's msp430-gcc, and a compile error came back as `main.c:2`.
- Looked into flashing through the LaunchPad's eZ-FET instead of an adapter; findings are in the README under MSP430. Short version: the eZ-FET is reachable from the browser, but it speaks TI's debug stack protocol, and supporting it means porting a large part of MSPDS. Not worth it unless the adapter proves a problem.
- mspdebug's man page wires its flash BSL driver the same way PocketFlash does (DTR to RST, RTS to TEST).

**Next:** Phase 4 is done. Real board tests (Mohammad); after that, whatever he picks: STM32 (he uses them), saving the Monitor log, or more examples.

## 2026-12-03: MSP430FR6989 through the bootloader

- Board: MSP430FR6989 LaunchPad (the one Mohammad has). Code is C with TI's msp430-gcc 9.3.1.11 and support files 1.212, installed in the server image from TI's download site; four examples (blink, buttons, a timer interrupt, printing over the LaunchPad's USB serial port).
- Flashing (`web/js/flash/msp430bsl.js`): the FRAM UART BSL from SLAU550 at 9600 8E1 through a USB-serial adapter (DTR to RST, RTS to TEST). Entry sequence, unlock by a deliberate wrong password (which mass-erases an FRAM chip) and then the erased chip's password, 240-byte RX_DATA blocks, CRC_CHECK per range, reset. It refuses to write the security signatures at 0xFF80–0xFF8F and anything outside the chip's FRAM, and refuses the LaunchPad's own USB port (TI, 0x2047) when picking the adapter.
- All four USB-serial drivers and Web Serial now take a parity setting; tests check the register values for even parity on each chip.
- `parseIntelHex` also returns the ranges a file fills, so only those are written.
- Tests: 92 pass. The new model follows SLAU550's entry sequence, packets, CRCs, password and wrong-password erase, and checks memory ranges.

**Next:** CI compiles the MSP430 examples with the real toolchain (it can't be downloaded in this session). Then the eZ-FET write-up, the last Phase 4 item.

**Not tested yet:** the BSL on a real chip, and the wiring. The board's BSL pins (P2.0, P2.1) come from the FR6989 datasheet; where they sit on the LaunchPad's headers wasn't confirmed here.

## 2026-12-03: Install as an app, offline

- `web/manifest.webmanifest`, PNG and maskable icons, and `web/sw.js`, a service worker that keeps every app file and refreshes them in the background, so a new version appears on the next open. Requests to the build server and GitHub aren't touched.
- A test checks the service worker lists every file in `web/`, and that the manifest's icons exist.
- Checked in Chromium: no installability or manifest errors, and after going offline the app reloads and works (board picker, examples).

**Next:** MSP430, once Mohammad says which FR LaunchPad he has and says go on the plan (serial bootloader through a USB-serial adapter, msp430-gcc on the server).

## 2026-12-03: Phase 3, iCE40 FPGAs

- Boards: iCEBreaker and UPduino v3 (iCE40 UP5K). Verilog with a top module `top`, ports named after the board's pins; the pin files are in `server/ice40/` (the iCEBreaker's from its published pcf, the UPduino's RGB pins from a published UPduino v3 pcf).
- Build server: Yosys, nextpnr-ice40 and icepack. A build returns the bitstream and a short summary (logic cells, IO, fastest clock). Errors keep their line numbers, and a missing top module or a port with no pin gets a plain explanation.
- Flashing (`web/js/flash/iceprog.js`): iceprog's sequence over WebUSB. `FtdiMpsse` in `usb/drivers.js` switches port A of the FT2232H or FT232H to MPSSE; then CRESET low, wake the flash, read its ID, erase 64 KB blocks, program 256-byte pages, read back, power down, release CRESET and check CDONE.
- Examples: four for the iCEBreaker (blink, PWM breathing, a debounced button toggle, a counter on the snap-off LEDs) and three for the UPduino (rainbow, breathing, a button), using SB_HFOSC and SB_RGBA_DRV where the board needs them.
- Projects and GitHub handle `.v` files (`folder/top.v`).
- Tests: 81 pass. The new model covers the MPSSE engine, a 25-series SPI flash (write enable, busy, AND-only programming, page wrap, power-down) and the FPGA's CRESET/CDONE, and checks the flasher never touches the bus while the FPGA is running. Every Verilog example was built here with Yosys 0.33 and nextpnr 0.6; CI builds them with the versions in the Docker image.

- Tried YoWASP for building in the browser, in Node: Yosys + nextpnr + icepack built the iCEBreaker Blink in about 4 s, but the packages download 79 MB and 234 MB (nextpnr loads every chip database). Not added to the app; the README explains why.

**Next:** Phase 4 (MSP430). Needs a plan first.

**Not tested yet:** flashing a real FPGA board. On computers, the system FTDI driver has to be switched off first; the README says how, but those steps weren't tried here.

## 2026-12-03: ESP32-S3 and ESP32-C3

- Boards: ESP32-S3 Dev Module, ESP32-C3 with USB on the chip (SuperMini and similar) and ESP32-C3 with a USB-serial chip (DevKitM-1 and similar). The S3 and the first C3 are built with `CDCOnBoot=cdc`, so `Serial` goes over the chip's own USB port and the Monitor works on the flashing cable.
- `web/js/flash/esp32.js`: the five-word FLASH_DEFL_BEGIN on the newer ROMs; the USB-Serial/JTAG reset sequence, picked by the port's USB IDs (303a:1001); the RTC watchdog and super watchdog turned off before flashing over that port, with register addresses checked against the esp32s3 and esp32c3 register crates; a second, longer reset for boards with a slow EN pin; no baud change over native USB.
- Examples have pin placeholders filled from each board, and an untouched example is redone with the new board's pins when you switch boards.
- The server builds all four ESP32 boards; CI builds Blink and every example for the ESP32, S3 and C3.
- Tests: 73 pass. The ESP32 model now covers the S3 and C3, both kinds of port, a watchdog that resets the chip partway through a write if it wasn't turned off, and a board that comes out of reset slowly.

**Next:** real board tests (Mohammad). Then Phase 3 (iCE40 FPGAs).

**Not tested yet:** the USB-Serial/JTAG reset and watchdog handling only ran against the model. The model follows esptool's sequence; it can't prove the silicon behaves the same.

## 2026-12-03: Projects and GitHub

- Projects (`web/js/projects.js`): name and save code with its board, list, open, rename, delete. They autosave as you type and follow you between boards that use the same language (Uno to ESP32), and close when you pick a board that doesn't (Uno to Pico).
- GitHub (`web/js/github.js`): open a sketch from a link to a repo, folder or file (public repos need no token), push a project as one commit, and pull. Pushes send the sha from the last pull, so GitHub refuses them if the file changed in the meantime. A first push never overwrites an existing file. Arduino sketches go in `folder/folder.ino`, Pico code in `folder/main.c`.
- Pushing uses a fine-grained token kept in the browser, set in Settings. The README says how to make one with access to only the needed repos.
- The Projects sheet replaces the Save and Open buttons; opening and saving files moved into it.
- Tests: 65 pass, including a model of GitHub's contents API (`tests/fake-github.js`) that checks tokens and shas. The whole flow was also run in Chromium against that model: save, reload, switch boards, open from a link, push, a refused push after a change on GitHub, pull, push a new project, rename, delete. Checked at 390 px and 1280 px in light and dark.

**Next:** real board tests (Mohammad). Then Phase 3 (iCE40 FPGAs), or ESP32-S3 and C3.

**Tested against the real GitHub:** opening a folder link and a file path from this repo. **Not yet:** pushing to the real GitHub. That was only tested against the model, since it needs a token for a repo of Mohammad's.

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
