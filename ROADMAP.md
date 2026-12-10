# Roadmap

What's done and what's left. Progress notes for each session are in [PROGRESS.md](PROGRESS.md).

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
