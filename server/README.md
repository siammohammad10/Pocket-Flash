# PocketFlash build server

Compiles code sent from the app and returns a file to flash. Plain Node, no packages. The Docker image holds the toolchains: arduino-cli with the AVR core, and the Pico SDK with the Arm compiler and picotool.

## Run it

```sh
docker build -t pocketflash-server server/
docker run -p 8080:8080 -e ALLOWED_ORIGINS=https://siammohammad10.github.io pocketflash-server
```

Building the image takes several minutes, because it compiles the Pico project once for each board so later builds are fast.

## API

`POST /build` with `{ "board": "uno", "code": "..." }`. Boards: `uno`, `nano`, `nano-old`, `pico`, `pico2`.

- Success: `{ "ok": true, "filename": "sketch.ino.hex", "artifact": "<base64>", "log": "..." }`
- Compile error: `{ "ok": false, "error": "The code didn't compile.", "log": "sketch.ino:3:5: error: ..." }`

`GET /health` returns `{ "ok": true, "boards": [...] }`.

## Settings

| Variable | Default | |
| --- | --- | --- |
| `PORT` | `8080` | |
| `ALLOWED_ORIGINS` | `*` | Comma-separated origins allowed to call the server. Set it to where the app is hosted. |
| `MAX_RUNNING` | `2` | Builds that run at the same time; the rest wait. |

## Hosting

Any host that runs a Docker image from this folder works, for example Render (New → Web Service → Docker, root directory `server`) or Fly.io (`fly launch` in this folder). Give it at least 1 GB of memory. Free plans usually sleep when idle, so the first build after a break can take a minute.

## Safety

The server compiles code written by anyone who can reach it, so:

- builds run as an unprivileged user, with a 2-minute limit, and the whole process group is killed on timeout;
- only a short list of environment variables reaches the compiler;
- each address gets 12 builds a minute, and code is limited to 200 KB;
- nothing secret belongs in the image or its environment. A determined user can read files the build user can read (for example with `#include` or an assembler `.incbin`), so treat everything in the container as public.

Put memory and CPU limits on the container where you host it.
