#!/usr/bin/env bash
# Flashes a UF2 through the real RP2040 boot ROM (B1) running in rp2040js, boots what was written and reads
# its USB serial output, then asks the running program to restart in BOOTSEL. Needs git and node.
# Usage: ./run.sh blink.uf2   (the Pico "Blink and print" example; see ../README.md)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
uf2=$(realpath "$1")
cd "$here"
[ -d node_modules/rp2040js ] || npm install --silent
if [ ! -f bootrom.mjs ]; then
  # the B1 boot ROM, as rp2040js ships it for its demos (built from raspberrypi/pico-bootrom)
  git clone -q --depth 1 https://github.com/wokwi/rp2040js.git rp2040js-src
  cp rp2040js-src/demo/bootrom.ts bootrom.mjs
  rm -rf rp2040js-src
fi
RUN_MS=5000 node flash-pico.mjs "$uf2" | head -16
node bootsel.mjs flashed.bin
