# PocketFlash build server

Compiles code sent from the app and returns a file to flash. Plain Node, no packages. The Docker image holds the toolchains: arduino-cli with the AVR and ESP32 cores, the Pico SDK with the Arm compiler and picotool, Yosys, nextpnr-ice40 and icestorm for the iCE40 FPGA boards, and TI's msp430-gcc with its device files.

## Run it

```sh
docker build -t pocketflash-server server/
docker run -p 8080:8080 -e ALLOWED_ORIGINS=https://siammohammad10.github.io pocketflash-server
```

Building the image takes several minutes, because it compiles the Pico project once for each board and warms the Arduino caches, so later builds are fast. The ESP32 core makes the image about 1 GB bigger; leave it out with `--build-arg WITH_ESP32=0` if you don't need it.

## API

`POST /build` with `{ "board": "uno", "code": "..." }`. Boards: `uno`, `nano`, `nano-old`, `mega`, `esp32`, `esp32s3`, `esp32c3`, `esp32c3-uart`, `icebreaker`, `upduino3`, `msp430fr6989`, `pico`, `pico2`. ESP32 builds return `sketch.ino.merged.bin`, one image to write at address 0. FPGA builds take Verilog with a top module called `top` and return `top.bin`. MSP430 builds return `app.hex`.

- Success: `{ "ok": true, "filename": "sketch.ino.hex", "artifact": "<base64>", "log": "..." }`
- Compile error: `{ "ok": false, "error": "The code didn't compile.", "log": "sketch.ino:3:5: error: ..." }`

`GET /health` returns `{ "ok": true, "boards": [...] }`.

`node server.js --build <board> < code` builds once with no HTTP server and prints the same JSON. Builds on GitHub use this inside the image, which CI publishes as `ghcr.io/siammohammad10/pocketflash-server`.

## Settings

| Variable | Default | |
| --- | --- | --- |
| `PORT` | `8080` | |
| `ALLOWED_ORIGINS` | `*` | Comma-separated origins allowed to call the server. Set it to where the app is hosted. |
| `MAX_RUNNING` | `2` | Builds that run at the same time; the rest wait. |
| `BUILDS_PER_MINUTE` | `12` | Builds one address may start in a minute. |

## Hosting

Any host that runs a Docker image from this folder works, for example Render (New → Web Service → Docker, root directory `server`) or Fly.io (`fly launch` in this folder). Give it at least 1 GB of memory, or 2 GB with the ESP32 core, whose builds are heavier. Free plans usually sleep when idle, so the first build after a break can take a minute.

## Safety

The server compiles code written by anyone who can reach it, so:

- builds run as an unprivileged user, with a 2-minute limit, and the whole process group is killed on timeout;
- only a short list of environment variables reaches the compiler;
- each address gets 12 builds a minute, and code is limited to 200 KB;
- nothing secret belongs in the image or its environment. A determined user can read files the build user can read (for example with `#include` or an assembler `.incbin`), so treat everything in the container as public.

Put memory and CPU limits on the container where you host it.
