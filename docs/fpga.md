# FPGA boards

PocketFlash builds Verilog for the iCEBreaker and the UPduino v3, both iCE40 UP5K boards, and flashes the bitstream into the board's SPI flash.

## Writing Verilog

Write a top module called `top`, and name its ports after the board's pins. The server supplies the pin file, so you don't write one.

| Board | Pins you can use |
| --- | --- |
| iCEBreaker | `CLK` (12 MHz), `BTN_N`, `LEDR_N`, `LEDG_N` (the `_N` ones are on when low), `TX`, `RX`, the PMOD pins `P1A1`–`P1A10` and `P1B1`–`P1B10`, and the snap-off board's `LED1`–`LED5` and `BTN1`–`BTN3`. |
| UPduino v3 | `led_red`, `led_green`, `led_blue` (through the `SB_RGBA_DRV` block, as in the examples) and the header pins as `gpio_<number>`, using the numbers printed on the board, like `gpio_2`. The 12 MHz clock on `gpio_35` needs the OSC jumper closed, so the examples use the FPGA's internal oscillator. |

The full lists are in [`server/ice40/`](../server/ice40/).

After a build, the output shows how much of the chip the design uses and how fast it can run.

## Flashing from a computer

PocketFlash drives the board's FTDI chip directly over WebUSB, the way iceprog does. On a phone that just works. On a computer the system's own FTDI driver usually takes the chip first, and Chrome can't use it until you switch that off:

- **Linux:** let Chrome open the device with a udev rule, then unload the serial driver while you flash:
  ```sh
  echo 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0403", ATTRS{idProduct}=="6010|6014", MODE="0666"' | sudo tee /etc/udev/rules.d/53-pocketflash-ftdi.rules
  sudo udevadm control --reload-rules
  sudo rmmod ftdi_sio   # USB serial adapters come back after `sudo modprobe ftdi_sio` or a restart
  ```
  Unplug and replug the board after adding the rule.
- **Windows:** use [Zadig](https://zadig.akeo.ie/) to give the board's first interface the WinUSB driver: Options → List all devices, pick the board's FTDI device (for the iCEBreaker, the one ending in "Interface 0"), and Replace Driver. This is the same change iceprog needs on Windows. The iCEBreaker's second interface keeps working as a serial port.
- **macOS:** the built-in FTDI driver may keep Chrome from taking the chip. I haven't found a reliable fix yet; use a phone or a Linux machine.

## Building in the browser

[YoWASP](https://yowasp.org/) packages Yosys, nextpnr and icepack as WebAssembly, which would let FPGA builds run on the phone with no server. I tried it (`@yowasp/yosys` 0.71 and `@yowasp/nextpnr-ice40` 0.12): the iCEBreaker Blink example built to a complete bitstream in about 4 seconds. That was in Node; I haven't run it in a browser yet.

The catch is size. Yosys is a 79 MB download, and nextpnr fetches all of its chip databases, 234 MB, even for one chip. That's too much for a phone, so builds stay on the server. A trimmed nextpnr with only the UP5K database would bring it down a lot; that's an idea for later.
