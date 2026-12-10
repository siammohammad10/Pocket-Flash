#!/usr/bin/env bash
# Flashes the ESP32 test sketch through the chips' real ROM bootloaders, running in Espressif's QEMU,
# then boots each one and talks to it. Needs curl, node, and QEMU's libraries (Debian/Ubuntu: libslirp0
# libsdl2-2.0-0 libpixman-1-0 libgcrypt20).
# Usage: ./run.sh esp32.bin esp32c3.bin esp32s3.bin   (merged images of the test sketch; see ../README.md)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
esp32=$(realpath "$1"); c3=$(realpath "$2"); s3=$(realpath "$3")
cd "$here"
tag=esp-develop-9.2.2-20261109
version=${tag#esp-develop-}
for arch in xtensa riscv32; do
  [ -x "qemu/bin/qemu-system-$arch" ] && continue
  file=qemu-$arch-softmmu-esp_develop_${version//-/_}-x86_64-linux-gnu.tar.xz
  curl -sSL -o "$file" "https://github.com/espressif/qemu/releases/download/$tag/$file"
  tar -xJf "$file" && rm "$file"
done

run() {
  local qemu=$1 machine=$2 strap=$3 image=$4 board=$5
  echo "===== $board"
  python3 -c "open('flash-$board.bin','wb').write(b'\xff' * 4 * 1024 * 1024)"
  # strap_mode puts the ROM in serial download mode, like holding BOOT
  qemu/bin/$qemu -nographic -machine "$machine" -L qemu/share/qemu -drive "file=flash-$board.bin,if=mtd,format=raw" \
    -global "driver=$machine.gpio,property=strap_mode,value=$strap" -serial tcp::5561,server,nowait -monitor none > /dev/null 2>&1 &
  sleep 2
  # FAST=0: QEMU's UART drops out when the ROM changes baud rate (esptool fails there too), so stay at 115200
  FAST=0 node flash-qemu.mjs 5561 "$image" "$board"
  kill %1; wait %1 2>/dev/null || true
  cmp -n "$(stat -c %s "$image")" "flash-$board.bin" "$image" && echo "The emulated flash chip holds exactly the image."
  qemu/bin/$qemu -nographic -machine "$machine" -L qemu/share/qemu -drive "file=flash-$board.bin,if=mtd,format=raw" \
    -serial tcp::5562,server,wait=on -monitor none > /dev/null 2>&1 &
  sleep 1
  node talk.mjs 5562 5000 | tail -10
  kill %1; wait %1 2>/dev/null || true
}

run qemu-system-xtensa esp32 0x0f "$esp32" esp32
run qemu-system-riscv32 esp32c3 0x02 "$c3" esp32c3-uart
run qemu-system-xtensa esp32s3 0x07 "$s3" esp32s3
