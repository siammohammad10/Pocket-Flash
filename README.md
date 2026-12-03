# PocketFlash

Write code for a microcontroller or FPGA on your phone, plug the board in with a USB-C cable, and flash it. PocketFlash is a web app that talks to boards over USB straight from the browser, so it works in Chrome on Android and on a laptop, with nothing to install.

> **Status:** planning. Nothing is built yet. This README is the plan.

## Why

Sometimes the only computer around is a phone: at a lab bench, in a club meeting, or when a laptop is dead. Apps like ArduinoDroid already flash Arduinos from Android, but only Arduinos. PocketFlash aims to cover the boards an electrical engineering student actually uses, FPGAs included, in one place.

## Boards

| Board | How PocketFlash will program it |
| --- | --- |
| Arduino Uno, Nano, Mega | Talk to the board's USB-serial chip (ATmega16U2, CH340 or FTDI), reset it into the bootloader, and send the program with the STK500 protocol, like `avrdude` does |
| Raspberry Pi Pico, Pico 2 | Use the chip's built-in USB bootloader interface (PICOBOOT) directly, instead of dragging a file onto a drive |
| ESP32 | The esptool serial protocol, which Espressif documents and also publishes in JavaScript (`esptool-js`) |
| iCE40 FPGA (iCEBreaker, UPduino) | Drive the board's FTDI chip in SPI mode and write the bitstream to its flash, like `iceprog` does |
| MSP430 (FR6989 LaunchPad) | The hardest one: the LaunchPad's eZ-FET programmer uses TI's closed debug stack. First try the chip's serial bootloader (BSL) through a USB-UART adapter |

Every board also gets a serial monitor.

## How it will work

```
 Phone or laptop (Chrome)                          Build server
┌───────────────────────────────┐               ┌───────────────────────────┐
│ Code editor + board picker    │  source code  │ One container per build:  │
│                               │ ────────────► │  arduino-cli (AVR, ESP32) │
│ Flashing over WebUSB          │               │  Pico SDK (arm-none-eabi) │
│  ├ USB-serial drivers in JS   │   binary      │  msp430-gcc               │
│  │  (CDC-ACM, CH340, CP210x,  │ ◄──────────── │  Yosys + nextpnr (iCE40)  │
│  │   FTDI)                    │               │ Time and memory limits,   │
│  ├ STK500, PICOBOOT, esptool, │               │ no network while building │
│  │  iceprog, BSL              │               └───────────────────────────┘
│ Serial monitor                │
└───────────────────────────────┘
           │ USB-C OTG cable
           ▼
         Board
```

- **WebUSB** is how the browser reaches the board. Chrome on Android supports it, so the same code runs on a phone and on a laptop. The USB-serial drivers are written in JavaScript, because the browser has to talk to each bridge chip itself.
- **Building happens on a server at first.** Compilers for every board are too big to ship to a phone. Each build runs in its own container with time and memory limits and no network, and only the binary comes back. FPGA builds can move into the browser later, since Yosys and nextpnr already run in WebAssembly (the YoWASP project).
- **Projects are saved in the browser** at first, with GitHub sync later.

## What you'll need

- An Android phone with USB-C that supports OTG (most do), and Chrome. On a laptop, Chrome or Edge.
- A USB-C OTG adapter or a USB-C to USB-A/micro/C cable that fits the board.
- Internet for building. Flashing a binary you already have works offline.

## Roadmap

**Phase 1: Arduino and Pico**
- [ ] App shell: board picker, code editor, build and flash buttons, works at phone width
- [ ] WebUSB serial drivers: CDC-ACM, CH340, CP210x, FTDI
- [ ] Serial monitor
- [ ] Build server with arduino-cli and the Pico SDK
- [ ] Arduino Uno and Nano flashing (STK500v1)
- [ ] Pico and Pico 2 flashing (PICOBOOT)
- [ ] Tested on real boards from an Android phone

**Phase 2: ESP32 and projects**
- [ ] ESP32 flashing
- [ ] Example sketches for each board (blink, serial echo, PWM)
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

- **Some USB bridge chips will need their own drivers** written in JavaScript (CH340 and CP210x especially), since the browser can't use the operating system's drivers.
- **Resetting into the bootloader** depends on DTR and RTS timing, which differs between boards and clones.
- **The build server compiles code from strangers,** so it has to be sandboxed and rate-limited from day one.
- **MSP430 through the LaunchPad's built-in programmer** may not be possible without TI's closed library.

## License

MIT. See [LICENSE](LICENSE).

## Author

Mohammad Siam, Electrical Engineering, Texas Tech University.
