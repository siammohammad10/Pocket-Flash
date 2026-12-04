# PocketFlash

<p>
  <a href="https://siammohammad10.github.io/Pocket-Flash/"><img alt="Open the app" src="https://img.shields.io/badge/Open_the_app-b5602a?style=for-the-badge"></a>
  <a href="#using-it"><img alt="How to use it" src="https://img.shields.io/badge/How_to_use_it-2b2f36?style=for-the-badge"></a>
  <a href="#running-a-build-server"><img alt="Run a build server" src="https://img.shields.io/badge/Run_a_build_server-2b2f36?style=for-the-badge"></a>
  <a href="#fpga-boards"><img alt="FPGA pins and drivers" src="https://img.shields.io/badge/FPGA_pins_and_drivers-2b2f36?style=for-the-badge"></a>
  <a href="#msp430"><img alt="MSP430 wiring" src="https://img.shields.io/badge/MSP430_wiring-2b2f36?style=for-the-badge"></a>
  <a href="PROGRESS.md"><img alt="Progress log" src="https://img.shields.io/badge/Progress_log-2b2f36?style=for-the-badge"></a>
</p>

[![CI](https://github.com/siammohammad10/Pocket-Flash/actions/workflows/ci.yml/badge.svg)](https://github.com/siammohammad10/Pocket-Flash/actions/workflows/ci.yml)

Write code for a microcontroller on your phone, plug the board in with a USB-C cable, and flash it. PocketFlash is a web app that talks to boards over USB straight from the browser, so it works in Chrome on Android and on a laptop, with nothing to install.

> **Status:** All four phases are written. Building works for Arduino Uno, Nano, Mega, ESP32, ESP32-S3, ESP32-C3, Raspberry Pi Pico, the iCEBreaker and UPduino FPGA boards and the MSP430FR6989 LaunchPad, and the flashers and USB drivers pass tests against software models of the bootloaders. It has **not been tried on real boards yet**; that's the next step.

## What works so far

| | |
| --- | --- |
| **Boards** | Arduino Uno, Arduino Nano (new and old bootloader), Arduino Mega 2560, ESP32 Dev Module, ESP32-S3 Dev Module, ESP32-C3 (with its own USB, like the SuperMini, or with a USB-serial chip), Raspberry Pi Pico, Raspberry Pi Pico 2, iCEBreaker and UPduino v3 (iCE40 UP5K FPGAs), MSP430FR6989 LaunchPad |
| **Code** | An editor with examples for each board: blink, serial, PWM, analog input, an I²C scanner, and a Wi-Fi scan on the ESP32. Arduino sketches, C with the Pico SDK or msp430-gcc, or Verilog for the FPGAs. |
| **Projects** | Name and save your code with its board, keep as many projects as you like, and switch between them. They autosave in the browser. |
| **GitHub** | Open a sketch from any GitHub link, push a project to a repo, and pull changes made elsewhere. Arduino projects are saved as `folder/folder.ino`, so the Arduino IDE opens them too. |
| **Build** | Sends the code to a build server, which compiles it with arduino-cli, the Pico SDK, msp430-gcc, or Yosys and nextpnr for the FPGAs, and sends back a `.hex`, `.bin` or `.uf2`. Compiler errors show with their line numbers. |
| **Flash** | Arduino: resets the board into its bootloader and writes the program page by page, then reads it back to check it. ESP32: resets into the ROM bootloader, sends the image compressed, and checks it with MD5. Pico: writes straight through the chip's USB boot interface, checks it, and restarts the board. A Pico already running a PocketFlash program is restarted into BOOTSEL for you. |
| **FPGA** | Builds Verilog with Yosys, nextpnr and icepack, and shows how much of the chip the design uses and how fast it can run. Flashes the bitstream into the board's SPI flash and checks that the FPGA configured. |
| **Flash a file** | Flash a `.hex`, `.bin` (ESP32 merged image or iCE40 bitstream) or `.uf2` you already have, with no build server needed. |
| **Serial monitor** | Read what the board prints and send it text, at the usual baud rates. |
| **Install and offline** | Install it from Chrome's menu and it opens like an app, even with no connection. Writing code, projects and flashing files you already have work offline; building and GitHub need the internet. |
| **Phone and laptop** | One panel at a time with tabs on a phone, side by side on a wider screen. Light and dark themes follow the device. |

## Using it

You need Chrome on Android, or Chrome or Edge on a computer. Safari and iPhones can't talk to USB devices from a web page.

1. Open the app and pick your board at the top.
2. Tap the settings button and enter your build server's address (see [Running a build server](#running-a-build-server)). Skip this if you only want to flash files you already have.
3. Write code or pick an example, then tap **Build and flash**.
4. Plug the board in when asked:
   - **Arduino:** plug it in normally. On a phone you need a USB-C OTG adapter or cable.
   - **ESP32:** plug it in normally. If the bootloader doesn't answer, hold the BOOT button while you tap Flash and let go once it starts writing.
   - **ESP32-S3:** use the port marked USB, not UART. Programs built here send `Serial` over that port, so the Monitor works on the same cable.
   - **MSP430 LaunchPad:** flashing goes through a USB-serial adapter wired to the chip; see [MSP430](#msp430).
   - **iCEBreaker or UPduino:** plug it in normally. On a phone that's all; on a computer, see [FPGA boards](#fpga-boards) first.
   - **Pico:** the first time, hold the BOOTSEL button while you plug it in, then let go. After that, if the Pico is running a program with USB serial on (any example here), PocketFlash restarts it into BOOTSEL by itself.
5. Tap **Choose board** and pick it from the list. After the first time, PocketFlash remembers it.
6. Tap the folder button above the code to save it as a project, or push it to GitHub.
7. Open the **Monitor** tab and tap **Connect** to see what your program prints. A Pico appears as a new device after it restarts, so you choose it once more.

## GitHub

Opening code from a public repo works without signing in: tap the folder button, then **Open from GitHub**, and paste a link to a sketch's folder or file.

To push, PocketFlash needs a GitHub token, because GitHub's normal sign-in can't run from a page with no server behind it:

1. On GitHub, go to Settings → Developer settings → Personal access tokens → [Fine-grained tokens](https://github.com/settings/personal-access-tokens/new).
2. Under **Repository access**, choose **Only select repositories** and pick the repos for your sketches.
3. Under **Permissions → Repository permissions**, set **Contents** to **Read and write**. Nothing else is needed.
4. Pick an expiration, generate the token, and paste it into PocketFlash's settings.

The token is kept in this browser's storage and only sent to `api.github.com`. Anything else running on the same site address could read it, so only use PocketFlash from a site you trust, and give the token access to only the repos it needs. Every push is one commit. If the file changed on GitHub since you last pulled, PocketFlash refuses the push and asks you to pull first, so nothing gets overwritten.

## FPGA boards

Write Verilog with a top module called `top`, and name its ports after the board's pins. The server supplies the pin file, so you don't write one.

| Board | Pins you can use |
| --- | --- |
| iCEBreaker | `CLK` (12 MHz), `BTN_N`, `LEDR_N`, `LEDG_N` (the `_N` ones are on when low), `TX`, `RX`, the PMOD pins `P1A1`–`P1A10` and `P1B1`–`P1B10`, and the snap-off board's `LED1`–`LED5` and `BTN1`–`BTN3`. |
| UPduino v3 | `led_red`, `led_green`, `led_blue` (through the `SB_RGBA_DRV` block, as in the examples) and the header pins as `gpio_<number>`, using the numbers printed on the board, like `gpio_2`. The 12 MHz clock on `gpio_35` needs the OSC jumper closed, so the examples use the FPGA's internal oscillator. |

The full lists are in [`server/ice40/`](server/ice40/).

**Flashing from a computer.** PocketFlash drives the board's FTDI chip directly over WebUSB, the way iceprog does. On a phone that just works. On a computer the system's own FTDI driver usually takes the chip first, and Chrome can't use it until you switch that off:

- **Linux:** let Chrome open the device with a udev rule, then unload the serial driver while you flash:
  ```sh
  echo 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0403", ATTRS{idProduct}=="6010|6014", MODE="0666"' | sudo tee /etc/udev/rules.d/53-pocketflash-ftdi.rules
  sudo udevadm control --reload-rules
  sudo rmmod ftdi_sio   # USB serial adapters come back after `sudo modprobe ftdi_sio` or a restart
  ```
  Unplug and replug the board after adding the rule.
- **Windows:** use [Zadig](https://zadig.akeo.ie/) to give the board's first interface the WinUSB driver: Options → List all devices, pick the board's FTDI device (for the iCEBreaker, the one ending in "Interface 0"), and Replace Driver. This is the same change iceprog needs on Windows. The iCEBreaker's second interface keeps working as a serial port.
- **macOS:** the built-in FTDI driver may keep Chrome from taking the chip. I haven't found a reliable fix yet; use a phone or a Linux machine.

## MSP430

The MSP430FR6989 LaunchPad's own USB port goes to its eZ-FET debugger, which speaks TI's debug protocol and can't start the chip's bootloader. So PocketFlash flashes the MSP430 the way TI's BSL Scripter does: through the bootloader (BSL) in the chip's ROM, over a 3.3 V USB-serial adapter (CP2102, CH340 or FTDI) wired to the chip. The LaunchPad's USB is still what the Monitor tab reads from.

**Wiring** (the adapter must use 3.3 V logic; 5 V will damage the MSP430):

| Adapter | LaunchPad |
| --- | --- |
| GND | GND |
| TX | P2.1 (BSL receive) |
| RX | P2.0 (BSL transmit) |
| DTR | RST: remove the RST jumper on the J101 block and use the pin on the MSP430's side |
| RTS | TEST: remove the TST jumper on J101 and use the pin on the MSP430's side |
| 3.3 V | 3V3, if the LaunchPad isn't powered from its own USB |

P2.0 and P2.1 are the BSL pins in the MSP430FR6989's datasheet; find them by the labels next to the LaunchPad's headers. Put the RST and TST jumpers back to use the LaunchPad's debugger again.

**What happens when you flash:** PocketFlash opens the adapter at 9600 baud with even parity, pulses TEST twice while holding RST low to start the BSL, then unlocks it. The BSL's password is the chip's interrupt vectors, which PocketFlash can't know, so it sends a wrong one on purpose. On FRAM chips that erases the chip, after which the erased chip's password (32 bytes of 0xFF) works. Then it writes the program in 240-byte blocks, compares the BSL's CRC of each range with its own, and resets the chip.

PocketFlash won't write the JTAG and BSL signatures at 0xFF80–0xFF8F, since wrong values there can lock the chip for good.

### Could it flash through the LaunchPad's own USB?

That would skip the adapter and the wiring, so I looked into it. Findings:

- The eZ-FET shows up as USB serial ports (`/dev/ttyACM*` on Linux): one carries the debug protocol, the other is the backchannel UART. So the browser could reach it, through WebUSB or Web Serial.
- What it says on that port is TI's MSP Debug Stack protocol. TI publishes the source, along with the eZ-FET's firmware, as [MSPDS-OPEN-SOURCE](https://www.ti.com/tool/MSPDS), under its TI-TSPA license; the last release was 3.15.1.1 in June 2020. On a computer, mspdebug's `tilib` driver flashes LaunchPads by loading that library, and mspdebug also has a smaller `ezfet` driver of its own.
- Flashing that way means programming the chip over Spy-Bi-Wire through the debug stack, which runs small helper programs on the target. Doing it in the browser would mean porting a large part of the debug stack to JavaScript, and testing it against real hardware at every step, since there's no simple model to test against.
- TI's stand-alone MSP-FET can start a target's bootloader when the host picks the baud rate 9601. TI documents that only for the MSP-FET, not the LaunchPads' eZ-FET.

So the adapter route stays. Porting the debug stack is possible but would be a project of its own, worth it only if the adapter turns out to be a real problem.

## How it works

```
 Phone or laptop (Chrome)                          Build server (Docker)
┌───────────────────────────────┐               ┌───────────────────────────┐
│ Editor, board picker          │  source code  │ arduino-cli + AVR core    │
│                               │ ────────────► │ Pico SDK + arm-none-eabi  │
│ USB                           │               │ ESP32 core (arduino-esp32)│
│                               │ .hex/.bin/.uf2│ 2-minute limit per build, │
│  ├ Android: WebUSB with       │               │ runs as a normal user,    │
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
- **Arduino Mega flashing** uses STK500 version 2, which the Mega's bootloader speaks: framed, checksummed messages, 256-byte pages, and an extended address for flash above 128 KB.
- **ESP32 flashing** speaks the ROM bootloader's serial protocol, the one esptool uses: the board's DTR and RTS lines drive EN and IO0 through two transistors, so toggling them restarts the chip into its bootloader. PocketFlash syncs, checks which chip it is, switches to 460800 baud where the USB driver allows it, sends the image zlib-compressed in 1 KB blocks, and compares the flash's MD5 with the image's before restarting the board. The server sends one merged image (bootloader, partition table and app) that goes at address 0. The S3 and C3 differ in a few places: their ROM takes an extra word when a write begins, and through the chip's own USB port (the USB-Serial/JTAG controller) the reset takes a different DTR/RTS sequence and the watchdogs have to be turned off first, both as esptool does. Each ESP32 example is filled in with the right pins for the chip.
- **FPGA flashing** follows iceprog: the FTDI chip switches to MPSSE, its SPI engine, holds the FPGA in reset with CRESET, wakes the SPI flash, erases 64 KB blocks, writes 256-byte pages, reads every page back, then releases CRESET and checks CDONE, which the FPGA raises once it has loaded the design.
- **MSP430 flashing** uses the FRAM chips' UART bootloader protocol from TI's SLAU550: packets with a CRC-16-CCITT, an ACK byte for each, and the RST/TEST entry sequence driven by DTR and RTS. See [MSP430](#msp430).
- **Pico flashing** uses PICOBOOT, the boot ROM's USB interface: exclusive access, leave XIP mode, erase 4 KB sectors, write 256-byte pages, read back, reboot. It reads the UF2 the Pico SDK makes, and skips the extra block the SDK adds for the RP2350. A running Pico SDK program with USB serial has a small reset interface; PocketFlash sends it the request picotool uses to restart the Pico into BOOTSEL.
- **Builds.** The server keeps one ready-made Pico project per board, so a build only recompiles your `main.c` and relinks, which takes well under a second. Arduino builds use arduino-cli with a warm cache.

## Tests

```sh
npm test
```

The flashers are tested against software models of the Arduino Optiboot and Mega bootloaders, the ESP32's ROM loader, the Pico's boot ROM, and an FPGA board's FTDI chip, SPI flash and FPGA, the MSP430's bootloader, which check the commands the same way the real ones do: wrong signatures, bad checksums, data that doesn't read back, the wrong ESP32 variant, Pico files on a Pico 2, unerased flash, page alignment. The USB drivers are checked against register values captured from the Linux drivers. The Pico side was also checked with real UF2 files from the Pico SDK.

On GitHub, CI builds the server's Docker image, compiles Blink for every board and every example the app offers, and sends a deliberate compile error to check the error comes back with its line number.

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
  js/examples.js         starter programs for each kind of board
  js/projects.js         saved projects
  js/projects-ui.js      the Projects sheet and GitHub dialogs
  js/github.js           reading and writing files through GitHub's API
  sw.js                  keeps the app's files for offline use
  manifest.webmanifest   the name and icons used when it's installed
  js/usb/drivers.js      WebUSB drivers: CDC-ACM, CH340, CP210x, FTDI
  js/usb/connect.js      choosing a device; Web Serial on laptops
  js/flash/stk500v1.js   Arduino Uno and Nano bootloader protocol
  js/flash/stk500v2.js   Arduino Mega bootloader protocol
  js/flash/esp32.js      ESP32 ROM bootloader protocol
  js/flash/md5.js        MD5, to check what the ESP32 wrote
  js/flash/msp430bsl.js  MSP430 FRAM bootloader (BSL)
  js/flash/iceprog.js    iCE40 FPGA boards: MPSSE and the SPI flash
  js/flash/intelhex.js   .hex files
  js/flash/picoboot.js   Pico boot ROM protocol
  js/flash/uf2.js        .uf2 files
server/                  the build server and its Docker image
  ice40/                 pin files for the FPGA boards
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
- [x] ESP32 flashing (original ESP32 with a USB-serial chip)
- [x] Arduino Mega (STK500v2)
- [x] Reboot a running Pico into BOOTSEL without pressing the button
- [x] More examples for each board (PWM, analog input, I²C)
- [x] ESP32-S3 and ESP32-C3
- [x] Save projects; open and push them to GitHub

**Phase 3: FPGA**
- [x] Verilog builds for iCE40 (Yosys, nextpnr, icepack)
- [x] Flashing iCEBreaker and UPduino over FTDI
- [x] Try building in the browser with YoWASP: it works, but downloads about 310 MB, so it isn't in the app (see below)

**Phase 4: MSP430 and offline**
- [x] MSP430 flashing through the serial bootloader (BSL), for the MSP430FR6989 LaunchPad
- [x] Look into programming through the LaunchPad's eZ-FET (possible, but a big port; see [MSP430](#msp430))
- [x] Install as an app (PWA) and cache what's possible for offline use

### Building FPGA designs in the browser

[YoWASP](https://yowasp.org/) packages Yosys, nextpnr and icepack as WebAssembly, which would let FPGA builds run on the phone with no server. I tried it (`@yowasp/yosys` 0.71 and `@yowasp/nextpnr-ice40` 0.12): the iCEBreaker Blink example built to a complete bitstream in about 4 seconds. That was in Node; I haven't run it in a browser yet. The catch is size. Yosys is a 79 MB download, and nextpnr fetches all of its chip databases, 234 MB, even for one chip. That's too much for a phone, so builds stay on the server. A trimmed nextpnr with only the UP5K database would bring it down a lot; that's an idea for later.

## Risks I already know about

- **Resetting into the bootloader** depends on DTR and RTS timing, which differs between boards and clones. Some ESP32 boards need the BOOT button held.
- **The build server compiles code from strangers.** Builds run as an unprivileged user with a time limit and a per-address rate limit, and nothing secret goes in the image, but a public server should also sit behind a host with memory and CPU limits.
- **MSP430 through the LaunchPad's built-in programmer** may not be possible without TI's closed library.

## License

MIT. See [LICENSE](LICENSE).

## Author

Mohammad Siam, Electrical Engineering, Texas Tech University.
