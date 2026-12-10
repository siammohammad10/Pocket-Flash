# How it works

```
 Phone or laptop (Chrome)                            Build server (Docker)
┌─────────────────────────────────┐               ┌─────────────────────────────┐
│ Editor, board picker, projects  │  source code  │ arduino-cli: AVR and ESP32  │
│                                 │ ────────────► │ Pico SDK + arm-none-eabi    │
│ USB                             │               │ msp430-gcc                  │
│  ├ Android: WebUSB with         │ .hex .bin .uf2│ Yosys, nextpnr, icepack     │
│  │  PocketFlash's own drivers   │ ◄──────────── │                             │
│  │  (CDC-ACM, CH340, CP210x,    │               │ 2-minute limit per build,   │
│  │   FTDI)                      │               │ runs as a normal user,      │
│  ├ Laptop: Web Serial           │               │ no secrets in the image     │
│  ├ Pico: PICOBOOT over WebUSB   │               └─────────────────────────────┘
│  └ FPGA: FTDI MPSSE over WebUSB │
│ Serial monitor                  │       GitHub (open and push projects)
└─────────────────────────────────┘
             │ USB cable
             ▼
           Board
```

The app is plain HTML, CSS and JavaScript modules with no build step, so GitHub Pages serves the `web/` folder as it is. Only building needs a server; everything else runs in the browser.

## USB

On Android, Chrome hands the app the raw USB device, so PocketFlash has to speak each USB serial chip's language: the standard CDC-ACM class (Uno R3, a running Pico), WCH CH340 (most Nano clones), Silicon Labs CP210x and FTDI. The request sequences follow the Linux kernel drivers. On a laptop the operating system already drives those chips, so PocketFlash uses Web Serial instead.

iPhones and iPads can't run it. Every browser there uses Safari's engine, which supports neither WebUSB nor Web Serial.

## Flashing

- **Arduino Uno and Nano** use STK500 version 1, the protocol avrdude speaks to the Optiboot bootloader: reset by toggling DTR, sync, check the chip's signature, then load-address and program-page for each 128-byte page, then read every page back.
- **Arduino Mega** uses STK500 version 2, which the Mega's bootloader speaks: framed, checksummed messages, 256-byte pages, and an extended address for flash above 128 KB.
- **ESP32** speaks the ROM bootloader's serial protocol, the one esptool uses. The board's DTR and RTS lines drive EN and IO0 through two transistors, so toggling them restarts the chip into its bootloader. PocketFlash syncs, checks which chip it is, switches to 460800 baud where the USB driver allows it, sends the image zlib-compressed in 1 KB blocks, and compares the flash's MD5 with the image's before restarting the board. The server sends one merged image (bootloader, partition table and app) that goes at address 0.
- **ESP32-S3 and C3** differ in a few places: their ROM takes an extra word when a write begins, and through the chip's own USB port (the USB-Serial/JTAG controller) the reset takes a different DTR/RTS sequence and the watchdogs have to be turned off first, both as esptool does.
- **Pico** uses PICOBOOT, the boot ROM's USB interface: exclusive access, leave XIP mode, erase 4 KB sectors, write 256-byte pages, read back, reboot. It reads the UF2 the Pico SDK makes, and skips the extra block the SDK adds for the RP2350. A running Pico SDK program with USB serial has a small reset interface; PocketFlash sends it the request picotool uses to restart the Pico into BOOTSEL.
- **FPGA boards** follow iceprog: the FTDI chip switches to MPSSE, its SPI engine, holds the FPGA in reset with CRESET, wakes the SPI flash, erases 64 KB blocks, writes 256-byte pages, reads every page back, then releases CRESET and checks CDONE, which the FPGA raises once it has loaded the design.
- **MSP430** uses the FRAM chips' UART bootloader protocol from TI's SLAU550: packets with a CRC-16-CCITT, an ACK byte for each, and the RST/TEST entry sequence driven by DTR and RTS. See [MSP430](msp430.md).

## Builds

There are three ways a program gets built, tried in this order:

1. **Built ahead of time.** When the app is published, CI builds every example for every board (`server/prebuild.mjs`) and puts the files in `prebuilt/` next to the app, with an index of the code's hash. If the code in the editor is an unchanged example, the app flashes that file. It needs no server, and works offline once used.
2. **A build server**, if one is set in Settings.
3. **GitHub Actions**, if a builds repo is set. The app adds a workflow to that repo, starts it with the code, and reads the result from a branch the workflow pushes. The workflow compiles inside the build server's Docker image, which CI publishes to GitHub's container registry, by running `node server.js --build <board>`. See [Building on GitHub](github-builds.md).

The server keeps one ready-made Pico project per board, so a build only recompiles your `main.c` and relinks, which takes well under a second. Arduino builds use arduino-cli with a warm cache. The server's API and settings are in [`server/README.md`](../server/README.md).

## Offline

A service worker keeps the app's own files, so once it has been opened it works with no connection: writing code, projects and flashing files you already have. Building and GitHub need the internet.

## Tests

```sh
npm test
```

The flashers are tested against software models of the Arduino Optiboot and Mega bootloaders, the ESP32's ROM loader, the Pico's boot ROM, an FPGA board's FTDI chip, SPI flash and FPGA, and the MSP430's bootloader. The models, in [`tests/models/`](../tests/models/), check the commands the same way the real ones do: wrong signatures, bad checksums, data that doesn't read back, the wrong ESP32 variant, Pico files on a Pico 2, unerased flash, page alignment. The USB drivers are checked against register values captured from the Linux drivers. The Pico side was also checked with real UF2 files from the Pico SDK.

On GitHub, CI builds the server's Docker image, compiles Blink for every board and every example the app offers, and sends a deliberate compile error to check the error comes back with its line number.

A step closer to real hardware, [`tests/emulators/`](../tests/emulators/README.md) runs the boards' real bootloader code in emulators: Optiboot, ATmegaBOOT and the Mega's bootloader in simavr, the ESP32, C3 and S3 ROMs in Espressif's QEMU, and the RP2040 boot ROM in rp2040js. PocketFlash flashes a program through each, then the program is booted and talked to.

None of this replaces real boards. The emulators don't model the USB-serial chips, the browser or real reset timing. So far one real board has been tried: an Uno R3, from an Android phone.

## Files

```
web/                     the app, published to GitHub Pages as it is
  index.html             the page
  css/app.css            its styles, light and dark
  js/app.js              wires it together: boards, editor, build, flash, monitor
  js/boards.js           the boards and their settings
  js/examples.js         starter programs for each kind of board
  js/editor.js           the code editor
  js/build.js            examples built ahead of time, and talking to the build server
  js/github-build.js     building on GitHub Actions, and the workflow it adds to your repo
  js/projects.js         saved projects
  js/projects-ui.js      the Projects sheet and GitHub dialogs
  js/github.js           reading and writing files through GitHub's API
  js/bytes.js            byte queues and hex helpers
  js/usb/drivers.js      WebUSB drivers: CDC-ACM, CH340, CP210x, FTDI
  js/usb/connect.js      choosing a device; Web Serial on laptops
  js/flash/stk500v1.js   Arduino Uno and Nano bootloader protocol
  js/flash/stk500v2.js   Arduino Mega bootloader protocol
  js/flash/esp32.js      ESP32 ROM bootloader protocol
  js/flash/md5.js        MD5, to check what the ESP32 wrote
  js/flash/picoboot.js   Pico boot ROM protocol
  js/flash/uf2.js        .uf2 files
  js/flash/iceprog.js    iCE40 FPGA boards: MPSSE and the SPI flash
  js/flash/msp430bsl.js  MSP430 FRAM bootloader (BSL)
  js/flash/intelhex.js   .hex files
  sw.js                  keeps the app's files for offline use
  manifest.webmanifest   the name and icons used when it's installed
server/                  the build server and its Docker image
  server.js              the HTTP server and the build steps for each board
  Dockerfile             the toolchains
  pico-template/         the Pico project each build reuses
  ice40/                 pin files for the FPGA boards
  smoke-test.mjs         builds every example, run by CI
  prebuild.mjs           builds every example ahead of time for the app, run by CI on main
tests/                   unit tests
  models/                software models of the bootloaders and of GitHub's API
scripts/serve.js         serves web/ on localhost for trying the app
docs/                    guides, and the demo video in docs/media/
```
