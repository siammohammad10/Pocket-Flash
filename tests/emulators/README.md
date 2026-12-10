# Testing against real bootloader code, in emulators

The tests in `tests/` check PocketFlash against models of each bootloader that I wrote from the protocol documents. These go a step further: they run the boards' **real bootloader code** in emulators, flash a program through it with PocketFlash's own flashing code, then boot the program and talk to it.

They don't replace real boards. No emulator here models the USB-serial chips (CH340, CP2102, FTDI), Chrome's WebUSB and Web Serial, or real reset timing. But they caught two bugs the models missed (see below).

| Board | Emulator | Real code that runs | What's checked |
| --- | --- | --- | --- |
| Uno | simavr (ATmega328P) | Optiboot, from ArduinoCore-avr 1.8.6 | flash, read back, then the sketch prints, echoes and blinks pin 13 on time |
| Nano (old bootloader) | simavr (ATmega328P) | ATmegaBOOT | the same |
| Mega 2560 | simavr (ATmega2560) | the Mega's STK500v2 bootloader | the same, plus a 200 KB program across the 64 KB and 128 KB boundaries |
| ESP32 | Espressif's QEMU | the ESP32's ROM | flash, MD5 check, then it boots, prints its chip model and echoes |
| ESP32-C3 | Espressif's QEMU | the C3's ROM | the same |
| ESP32-S3 | Espressif's QEMU | the S3's ROM | flash, MD5 check and boot (its sketch prints over the chip's own USB, which QEMU doesn't have) |
| Pico | rp2040js | the RP2040 boot ROM (B1) | enumerates in BOOTSEL, PICOBOOT erase, write, read back and reboot, then the program comes up as USB serial and prints; then restarting it into BOOTSEL |

Not covered: the Pico 2 (no RP2350 emulator), the MSP430 (no emulator runs its BSL ROM), and the FPGA boards (no FTDI emulator).

## Bugs these found

- **Arduino sync.** While Optiboot blinks its LED after a reset, PocketFlash keeps sending sync requests. They wait in the serial buffer and the bootloader answers all of them at once, which put the next command's reply out of step. PocketFlash now waits for those answers, drops them, and syncs once more, as avrdude does.
- **Restarting a Pico into BOOTSEL never worked.** PocketFlash sent the request as a vendor request. TinyUSB hands every vendor request to one app-wide callback, which in the Pico SDK only knows the Microsoft OS descriptor, so the Pico stalled it. picotool sends it as a class request, and now PocketFlash does too.

## What I had to add to the emulators

- **simavr:** a small harness (`avr/avr-sim.c`) that runs in real time, starts every reset in the bootloader (the BOOTRST fuse), turns a DTR edge into a reset, and turns off simavr's naps on UART status reads, which slowed the Mega's bootloader to 50 bytes a second.
- **QEMU:** nothing, but it can't change baud rate in the ROM (esptool fails there too), so these runs stay at 115200.
- **rp2040js** (`pico/pico-emu.mjs`) can run programs but not the boot ROM's USB boot, so this adds:
  - a SPI NOR flash chip behind the SSI, and the chip select override the boot ROM uses;
  - a reset value of 0 for the chip reset register, which reads as all ones and looks like the debugger's "rescue" flag;
  - double-buffered USB endpoints, which the boot ROM uses for PICOBOOT;
  - the watchdog reboot;
  - a minimal USB host that offers the device to PocketFlash the way Chrome's WebUSB does.

## Running them

Each folder has a `run.sh` that fetches what it needs: ArduinoCore-avr, Espressif's QEMU, or rp2040js and the boot ROM. Build the test programs first, from `sketches/` and the Pico example, with the build server's image:

```sh
img=ghcr.io/siammohammad10/pocketflash-server
build() { docker run --rm -i "$img" node /opt/pocketflash-src/server.js --build "$1" < "$2" | node artifact.mjs "$3"; }
build uno sketches/avr-test.ino uno.hex
build mega sketches/avr-test.ino mega.hex
build esp32 sketches/esp32-test.ino esp32.bin
build esp32c3-uart sketches/esp32-test.ino esp32c3.bin
build esp32s3 sketches/esp32-test.ino esp32s3.bin
# the Pico's "Blink and print" example, as the app has it
node -e "import('../../web/js/examples.js').then(async m => { const { boardById } = await import('../../web/js/boards.js'); process.stdout.write(m.exampleCode(m.EXAMPLES.c[0], boardById('pico'))); })" > blink.c
build pico blink.c blink.uf2

./avr/run.sh uno.hex mega.hex
./esp32/run.sh esp32.bin esp32c3.bin esp32s3.bin
./pico/run.sh blink.uf2
```

`avr/run.sh` needs simavr's development files (`libsimavr-dev libelf-dev` on Debian and Ubuntu), and `esp32/run.sh` needs QEMU's libraries (`libslirp0 libsdl2-2.0-0 libpixman-1-0 libgcrypt20`). They're Linux-only.

Last run: 10 December 2026. Every row in the table passed.
