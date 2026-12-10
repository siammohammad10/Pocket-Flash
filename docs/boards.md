# Boards

What each board needs the first time you flash it. For the steps that are the same on every board, see [Using it](../README.md#using-it).

## What's been tested

Building works for every board below, and the flashers and USB drivers pass tests against software models of the bootloaders. On real hardware, flashing has worked on an **Arduino Uno R3 from an Android phone**, checked by reading the program back. The Uno, Nano, Mega, ESP32, ESP32-C3, ESP32-S3 and Pico also flash and run through their **real bootloader code in emulators** ([tests/emulators](../tests/emulators/README.md)), which found two bugs. The other boards **haven't been tried on real hardware yet**.

| Board | Code | How PocketFlash flashes it |
| --- | --- | --- |
| Arduino Uno, Nano, Nano (old bootloader) | Arduino sketch | The Optiboot bootloader (STK500v1), over the board's USB serial chip |
| Arduino Mega 2560 | Arduino sketch | The Mega's bootloader (STK500v2) |
| ESP32 Dev Module | Arduino sketch | The ESP32's ROM bootloader |
| ESP32-S3, ESP32-C3 | Arduino sketch | The ROM bootloader, through the chip's own USB port or a USB serial chip |
| Raspberry Pi Pico, Pico 2 | C with the Pico SDK | The boot ROM's USB interface (PICOBOOT) |
| iCEBreaker, UPduino v3 | Verilog | The board's SPI flash, through its FTDI chip |
| MSP430FR6989 LaunchPad | C with msp430-gcc | The chip's ROM bootloader (BSL), through a USB serial adapter |

On a phone you need a USB-C OTG adapter or cable for any of them.

## Arduino

Plug it in normally. PocketFlash resets the board into its bootloader by itself.

## ESP32

Plug it in normally. If the bootloader doesn't answer, hold the BOOT button while you tap Flash and let go once it starts writing.

**ESP32-S3:** use the port marked USB, not UART. Programs built here send `Serial` over that port, so the Monitor works on the same cable.

**ESP32-C3:** pick "USB on the chip" for boards with no USB serial chip, like the SuperMini, and "USB-serial chip" for the rest. Each ESP32 example is filled in with the right pins for the chip you pick.

## Raspberry Pi Pico

The first time, hold the BOOTSEL button while you plug it in, then let go. After that, if the Pico is running a program with USB serial on (any example here), PocketFlash restarts it into BOOTSEL by itself.

A Pico shows up as a new device after it restarts, so in the Monitor tab you choose it once more.

## iCEBreaker and UPduino

On a phone, plug it in normally. On a computer, the system's FTDI driver usually has to be switched off first. See [FPGA boards](fpga.md) for that and for the pin names to use in your Verilog.

## MSP430FR6989 LaunchPad

The LaunchPad's own USB port can't start the chip's bootloader, so flashing goes through a 3.3 V USB serial adapter wired to the chip. See [MSP430](msp430.md) for the wiring.
