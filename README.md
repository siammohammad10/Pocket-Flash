# PocketFlash

[![CI](https://github.com/siammohammad10/Pocket-Flash/actions/workflows/ci.yml/badge.svg)](https://github.com/siammohammad10/Pocket-Flash/actions/workflows/ci.yml)

Write code for a microcontroller on your phone, plug the board in with a USB-C cable, and flash it. PocketFlash is a web app that talks to boards over USB straight from the browser, so it works in Chrome on Android and on a laptop, with nothing to install.

> **Status:** Phase 1 is written. Building works for Arduino Uno, Nano and Raspberry Pi Pico boards, and the flashers and USB drivers pass tests against software models of the bootloaders. It has **not been tried on real boards yet**; that's the next step.

## What works so far

| | |
| --- | --- |
| **Boards** | Arduino Uno, Arduino Nano (new and old bootloader), Raspberry Pi Pico, Raspberry Pi Pico 2 |
| **Code** | An editor with examples for each board. Arduino sketches, or C with the Pico SDK. Your code is saved in the browser. |
| **Build** | Sends the code to a build server, which compiles it with arduino-cli or the Pico SDK and sends back a `.hex` or `.uf2`. Compiler errors show with their line numbers. |
| **Flash** | Arduino: resets the board into its bootloader and writes the program page by page, then reads it back to check it. Pico: writes straight through the chip's USB boot interface, checks it, and restarts the board. |
| **Flash a file** | Flash a `.hex` or `.uf2` you already have, with no build server needed. |
| **Serial monitor** | Read what the board prints and send it text, at the usual baud rates. |
| **Phone and laptop** | One panel at a time with tabs on a phone, side by side on a wider screen. Light and dark themes follow the device. |

## Using it

You need Chrome on Android, or Chrome or Edge on a computer. Safari and iPhones can't talk to USB devices from a web page.

1. Open the app and pick your board at the top.
2. Tap the settings button and enter your build server's address (see [Running a build server](#running-a-build-server)). Skip this if you only want to flash files you already have.
3. Write code or pick an example, then tap **Build and flash**.
4. Plug the board in when asked:
   - **Arduino:** plug it in normally. On a phone you need a USB-C OTG adapter or cable.
   - **Pico:** hold the BOOTSEL button while you plug it in, then let go.
5. Tap **Choose board** and pick it from the list. After the first time, PocketFlash remembers it.
6. Open the **Monitor** tab and tap **Connect** to see what your program prints. A Pico appears as a new device after it restarts, so you choose it once more.

## How it works

```
 Phone or laptop (Chrome)                          Build server (Docker)
┌───────────────────────────────┐               ┌───────────────────────────┐
│ Editor, board picker          │  source code  │ arduino-cli + AVR core    │
│                               │ ────────────► │ Pico SDK + arm-none-eabi  │
│ USB                           │               │ 2-minute limit per build, │
│  ├ Android: WebUSB with       │   .hex/.uf2   │ runs as a normal user,    │
│  │  PocketFlash's own drivers │ ◄──────────── │ no secrets in the image   │
│  │  (CDC-ACM, CH340, CP210x,  │               └───────────────────────────┘
│  │   FTDI)                    │
│  ├ Laptop: Web Serial         │
│  └ Pico: PICOBOOT over WebUSB │
│ Serial monitor                │
└───────────────────────────────┘
           │ USB cable
           ▼
         Board
```

- **Why its own USB drivers.** On Android, Chrome hands the app the raw USB device, so PocketFlash has to speak each USB-serial chip's language: the standard CDC-ACM class (Uno R3, a running Pico), WCH CH340 (most Nano clones), Silicon Labs CP210x and FTDI. The request sequences follow the Linux kernel drivers. On a laptop the operating system already drives those chips, so PocketFlash uses Web Serial instead.
- **Arduino flashing** uses STK500 version 1, the protocol avrdude speaks to the Optiboot bootloader: reset by toggling DTR, sync, check the chip's signature, then load-address and program-page for each 128-byte page, then read every page back.
- **Pico flashing** uses PICOBOOT, the boot ROM's USB interface: exclusive access, leave XIP mode, erase 4 KB sectors, write 256-byte pages, read back, reboot. It reads the UF2 the Pico SDK makes, and skips the extra block the SDK adds for the RP2350.
- **Builds.** The server keeps one ready-made Pico project per board, so a build only recompiles your `main.c` and relinks, which takes well under a second. Arduino builds use arduino-cli with a warm cache.

## Tests

```sh
npm test
```

The flashers are tested against software models of an Arduino's Optiboot bootloader and the Pico's boot ROM, which check the commands the same way the real ones do: wrong signatures, data that doesn't read back, Pico files on a Pico 2, unerased flash, page alignment. The USB drivers are checked against register values captured from the Linux drivers. The Pico side was also checked with real UF2 files from the Pico SDK.

On GitHub, CI builds the server's Docker image and compiles Blink for every board, including a deliberate compile error to check the error comes back with its line number.

## Running a build server

The server is in [`server/`](server/). It needs Docker.

```sh
docker build -t pocketflash-server server/
docker run -p 8080:8080 pocketflash-server
```

Then set `http://localhost:8080` as the build server in the app (on the same computer), or deploy the image to any host that runs Docker containers and use its `https://` address. Set `ALLOWED_ORIGINS` to the app's address so other sites can't use your server. See [`server/README.md`](server/README.md).

## Running the app on your computer

```sh
npm run serve
```

Then open http://localhost:5173. USB access needs `https://` or `localhost`, so opening `index.html` as a file won't work.

## Files

```
web/                     the app (plain HTML, CSS and JavaScript modules, no build step)
  js/app.js              the page: boards, editor, build, flash, monitor
  js/boards.js           the boards and their settings
  js/usb/drivers.js      WebUSB drivers: CDC-ACM, CH340, CP210x, FTDI
  js/usb/connect.js      choosing a device; Web Serial on laptops
  js/flash/stk500v1.js   Arduino bootloader protocol
  js/flash/intelhex.js   .hex files
  js/flash/picoboot.js   Pico boot ROM protocol
  js/flash/uf2.js        .uf2 files
server/                  the build server and its Docker image
tests/                   unit tests, with models of the bootloaders
```

## Roadmap

**Phase 1: Arduino and Pico**
- [x] App shell: board picker, code editor, build and flash buttons, works at phone width
- [x] WebUSB serial drivers: CDC-ACM, CH340, CP210x, FTDI
- [x] Serial monitor
- [x] Build server with arduino-cli and the Pico SDK
- [x] Arduino Uno and Nano flashing (STK500v1)
- [x] Pico and Pico 2 flashing (PICOBOOT)
- [ ] Tested on real boards from an Android phone

**Phase 2: ESP32 and projects**
- [ ] ESP32 flashing
- [ ] Arduino Mega (STK500v2)
- [ ] Reboot a running Pico into BOOTSEL without pressing the button
- [ ] More examples for each board (PWM, analog input, I²C)
- [ ] Save projects; open and push them to GitHub

**Phase 3: FPGA**
- [ ] Verilog builds for iCE40 (Yosys, nextpnr, icepack)
- [ ] Flashing iCEBreaker and UPduino over FTDI
- [ ] Try building in the browser with YoWASP

**Phase 4: MSP430 and offline**
- [ ] MSP430 flashing through the serial bootloader (BSL)
- [ ] Look into programming through the LaunchPad's eZ-FET
- [ ] Install as an app (PWA) and cache what's possible for offline use

## Risks I already know about

- **Resetting into the bootloader** depends on DTR and RTS timing, which differs between boards and clones.
- **The build server compiles code from strangers.** Builds run as an unprivileged user with a time limit and a per-address rate limit, and nothing secret goes in the image, but a public server should also sit behind a host with memory and CPU limits.
- **MSP430 through the LaunchPad's built-in programmer** may not be possible without TI's closed library.

## License

MIT. See [LICENSE](LICENSE).

## Author

Mohammad Siam, Electrical Engineering, Texas Tech University.
