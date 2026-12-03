#!/usr/bin/env sh
# Configures and builds the Pico project once per board, so later builds only recompile main.c.
# Usage: PICO_SDK_PATH=... prepare-pico.sh <work dir> [picotool cmake dir]
set -eu
work=${1:?work dir}
picotool_dir=${2:-}
here=$(cd "$(dirname "$0")" && pwd)

for board in pico pico2; do
  project="$work/$board"
  mkdir -p "$project/src"
  cp "$here/pico-template/CMakeLists.txt" "$project/"
  cp "$here/pico-template/main.c" "$project/src/main.c"
  extra=""
  if [ -n "$picotool_dir" ]; then extra="-Dpicotool_DIR=$picotool_dir"; fi
  cmake -S "$project" -B "$project/build" -DPICO_BOARD="$board" -DCMAKE_BUILD_TYPE=Release $extra
  cmake --build "$project/build" -- -j"$(nproc)"
  test -f "$project/build/app.uf2"
  echo "Prepared $board"
done
