# PocketFlash

<p>
  <a href="https://siammohammad10.github.io/Pocket-Flash/"><img alt="Open the app" src="https://img.shields.io/badge/Open_the_app-b5602a?style=for-the-badge"></a>
  <a href="https://siammohammad10.github.io/Pocket-Flash/demo.mp4"><img alt="Watch the demo" src="https://img.shields.io/badge/Watch_the_demo-2b2f36?style=for-the-badge"></a>
  <a href="#using-it"><img alt="How to use it" src="https://img.shields.io/badge/How_to_use_it-2b2f36?style=for-the-badge"></a>
  <a href="docs/boards.md"><img alt="Board setup" src="https://img.shields.io/badge/Board_setup-2b2f36?style=for-the-badge"></a>
  <a href="server/README.md"><img alt="Run a build server" src="https://img.shields.io/badge/Run_a_build_server-2b2f36?style=for-the-badge"></a>
  <a href="PROGRESS.md"><img alt="Progress log" src="https://img.shields.io/badge/Progress_log-2b2f36?style=for-the-badge"></a>
</p>

[![CI](https://github.com/siammohammad10/Pocket-Flash/actions/workflows/ci.yml/badge.svg)](https://github.com/siammohammad10/Pocket-Flash/actions/workflows/ci.yml)

Write code for a microcontroller on your phone, plug the board in with a USB-C cable, and flash it. PocketFlash is a web app that talks to boards over USB straight from the browser, so it works in Chrome on Android and on a laptop, with nothing to install.

<a href="https://siammohammad10.github.io/Pocket-Flash/demo.mp4"><img src="docs/media/demo-poster.jpg" alt="The PocketFlash walkthrough video: an Uno program typed out in the app, with a play button" width="100%"></a>

> **Status:** Building works for every board below, and the flashers and USB drivers pass tests against software models of the bootloaders. On real hardware, flashing has worked on an **Arduino Uno R3 from an Android phone**, checked by reading the program back. The Uno, Nano, Mega, ESP32, ESP32-C3, ESP32-S3 and Pico also flash and run through their **real bootloader code in emulators** ([tests/emulators](tests/emulators/README.md)), which found two bugs. The other boards **haven't been tried on real hardware yet**.

## What it does

| | |
| --- | --- |
| **Code** | An editor with examples for each board: blink, serial, PWM, analog input, an I²C scanner, and a Wi-Fi scan on the ESP32. Arduino sketches, C with the Pico SDK or msp430-gcc, or Verilog for the FPGAs. |
| **Build** | Examples are built ahead of time, so they flash right away. Your own code is compiled for free by GitHub Actions in a private repo of yours, or by a build server if you run one. Compiler errors show with their line numbers. |
| **Flash** | Resets the board into its bootloader, writes the program, and reads it back or checks its checksum. A Pico already running a PocketFlash program is restarted into BOOTSEL for you. |
| **Flash a file** | Flash a `.hex`, `.bin` or `.uf2` you already have, with no build server needed. |
| **Serial monitor** | Read what the board prints and send it text, at the usual baud rates. |
| **Projects** | Name and save your code with its board, and switch between projects. They autosave in the browser. |
| **GitHub** | Open a sketch from any GitHub link, push a project to a repo, and pull changes made elsewhere. |
| **Install and offline** | Install it from Chrome's menu and it opens like an app, even with no connection. |
| **Phone and laptop** | One panel at a time with tabs on a phone, side by side on a wider screen. Light and dark themes follow the device. |

## Boards

| Board | Code |
| --- | --- |
| Arduino Uno, Nano (new and old bootloader), Mega 2560 | Arduino sketch |
| ESP32 Dev Module, ESP32-S3, ESP32-C3 | Arduino sketch |
| Raspberry Pi Pico, Pico 2 | C with the Pico SDK |
| iCEBreaker, UPduino v3 (iCE40 UP5K FPGAs) | Verilog |
| MSP430FR6989 LaunchPad | C with msp430-gcc |

What each one needs the first time, like the Pico's BOOTSEL button or the MSP430's wiring, is in [Board setup](docs/boards.md).

## Using it

You need Chrome on Android, or Chrome or Edge on a computer. iPhones and iPads can't run it: every browser there uses Safari's engine, which can't talk to USB devices from a web page.

1. Open the app and pick your board at the top.
2. Pick an example and tap **Build and flash**. Examples need no setup.
3. To build your own code, set up building on GitHub once (below). Then write code and tap **Build and flash**; GitHub compiles it in one to three minutes.
4. Plug the board in when asked. On a phone you need a USB-C OTG adapter or cable. Check [Board setup](docs/boards.md) the first time.
5. Tap **Choose board** and pick it from the list. After the first time, PocketFlash remembers it.
6. Tap the folder button above the code to save it as a project, or push it to GitHub.
7. Open the **Monitor** tab and tap **Connect** to see what your program prints.

### Building your own code, free

Examples come ready to flash. For your own code, GitHub compiles it in a private repo of yours. Set it up once, in about five minutes:

1. **Make a private repo:** at [github.com/new](https://github.com/new), name it `pocketflash-builds`, choose **Private**, turn on **Add README**, and click **Create repository**.
2. **Make a token:** at [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new), choose **Only select repositories** and pick that repo, then set **Actions**, **Contents** and **Workflows** to **Read and write**. Click **Generate token** and copy it.
3. **Tell PocketFlash:** in the app, tap the settings button (two sliders, top right). Paste the token into **GitHub token**, type `your-name/pocketflash-builds` under **Build with GitHub**, and tap **Save**.
4. **Try it:** change something in an example and tap **Build**. After one to three minutes, the Output tab ends with **Built**.

Your settings stay in your browser, and the token only reaches that one repo. The full guide, with what to do if something goes wrong, is in [Building on GitHub](docs/github-builds.md).

## Guides

- [Building on GitHub](docs/github-builds.md): compiling your own code for free, with no server
- [Board setup](docs/boards.md): what each board needs the first time you flash it
- [Projects and GitHub](docs/github.md): saving projects, and making a token to push
- [FPGA boards](docs/fpga.md): pin names, drivers on a computer, and building in the browser
- [MSP430](docs/msp430.md): wiring the adapter, and why not the LaunchPad's own USB
- [How it works](docs/how-it-works.md): the USB drivers, each flashing protocol, tests, and every file
- [Build server](server/README.md): running and hosting it, its API and settings

## Running it yourself

You don't need a build server: examples come built, and GitHub can compile the rest. A build server is faster, though, a few seconds per build instead of a minute. It needs Docker:

```sh
docker build -t pocketflash-server server/
docker run -p 8080:8080 pocketflash-server
```

Then set `http://localhost:8080` as the build server in the app, or deploy the image to any host that runs Docker containers and use its `https://` address. Set `ALLOWED_ORIGINS` to the app's address so other sites can't use your server.

To run the app on your computer:

```sh
npm run serve
```

Then open http://localhost:5173. USB access needs `https://` or `localhost`, so opening `index.html` as a file won't work.

To run the tests:

```sh
npm test
```

## Layout

```
web/          the app (plain HTML, CSS and JavaScript modules, no build step)
server/       the build server and its Docker image
tests/        unit tests, with software models of the bootloaders in tests/models/
docs/         guides, and the demo video
scripts/      serve.js, for running the app on localhost
```

Every file is described in [How it works](docs/how-it-works.md#files).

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
- [x] Try building in the browser with YoWASP: it works, but downloads about 310 MB, so it isn't in the app (see [FPGA boards](docs/fpga.md#building-in-the-browser))

**Phase 4: MSP430 and offline**
- [x] MSP430 flashing through the serial bootloader (BSL), for the MSP430FR6989 LaunchPad
- [x] Look into programming through the LaunchPad's eZ-FET (possible, but a big port; see [MSP430](docs/msp430.md#could-it-flash-through-the-launchpads-own-usb))
- [x] Install as an app (PWA) and cache what's possible for offline use

**Since then**
- [x] Flash examples with no build server: CI builds every example ahead of time
- [x] Build your own code with no server, on GitHub Actions in a private repo

## Risks I already know about

- **Resetting into the bootloader** depends on DTR and RTS timing, which differs between boards and clones. Some ESP32 boards need the BOOT button held.
- **The build server compiles code from strangers.** Builds run as an unprivileged user with a time limit and a per-address rate limit, and nothing secret goes in the image, but a public server should also sit behind a host with memory and CPU limits.
- **MSP430 through the LaunchPad's built-in programmer** may not be possible without TI's closed library.

## License

MIT. See [LICENSE](LICENSE).

## Author

Mohammad Siam, Electrical Engineering, Texas Tech University.
