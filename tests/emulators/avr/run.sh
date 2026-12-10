#!/usr/bin/env bash
# Flashes the AVR test sketch through the real Arduino bootloaders, running in simavr.
# Needs gcc, git, node, and simavr's development files (Debian/Ubuntu: libsimavr-dev libelf-dev).
# Usage: ./run.sh uno.hex mega.hex   (the test sketch built for the Uno and the Mega; see ../README.md)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
uno=$(realpath "$1"); mega=$(realpath "$2")
cd "$here"
[ -d ArduinoCore-avr ] || git clone -q --depth 1 --branch 1.8.6 https://github.com/arduino/ArduinoCore-avr.git
gcc -O2 -o avr-sim avr-sim.c -I/usr/include/simavr -I/usr/include/simavr/parts -lsimavrparts -lsimavr -lelf -lpthread -lutil
boot=ArduinoCore-avr/bootloaders

run() {
  local bootloader=$1 mcu=$2 led_bit=$3 program=$4 board=$5
  echo "===== $board"
  rm -f /tmp/simavr-uart0
  ./avr-sim "$bootloader" "$mcu" B "$led_bit" 2> "sim-$board.log" &
  local pid=$!
  sleep 1
  node flash-avr.mjs "$pid" "$program" "$board" | grep -v '^PocketFlash $' || true
  kill "$pid" 2>/dev/null || true
  echo "LED: $(awk '/reset at/{r=1} r && /^LED/' "sim-$board.log" | tail -8 | awk '{printf "%s %s  ", $2, $4}')"
}

run "$boot/optiboot/optiboot_atmega328.hex" atmega328p 5 "$uno" uno
run "$boot/atmega/ATmegaBOOT_168_atmega328.hex" atmega328p 5 "$uno" nano-old
run "$boot/stk500v2/stk500boot_v2_mega2560.hex" atmega2560 7 "$mega" mega
