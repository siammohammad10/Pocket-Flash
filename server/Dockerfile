# PocketFlash build server: Node plus the Arduino AVR and ESP32, Raspberry Pi Pico, iCE40 FPGA and MSP430 toolchains.
# The ESP32 core adds about 1 GB; build with --build-arg WITH_ESP32=0 to leave it out.
#   docker build -t pocketflash-server server/
#   docker run -p 8080:8080 pocketflash-server
FROM node:22-bookworm-slim
LABEL org.opencontainers.image.source=https://github.com/siammohammad10/Pocket-Flash
LABEL org.opencontainers.image.description="PocketFlash build server: compiles Arduino, ESP32, Pico, iCE40 and MSP430 code"

ARG ARDUINO_CLI_VERSION=1.1.1
ARG ARDUINO_AVR_VERSION=1.8.6
ARG ARDUINO_ESP32_VERSION=3.0.7
ARG WITH_ESP32=1
ARG MSP430_GCC_VERSION=9.3.1.11
ARG MSP430_SUPPORT_VERSION=1.212
ARG PICO_SDK_VERSION=2.1.1
ARG PICOTOOL_VERSION=2.1.1

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git cmake make python3 python3-serial bzip2 unzip build-essential pkg-config libusb-1.0-0-dev \
      gcc-arm-none-eabi libnewlib-arm-none-eabi libstdc++-arm-none-eabi-newlib \
      yosys nextpnr-ice40 fpga-icestorm \
    && rm -rf /var/lib/apt/lists/*

# arduino-cli
RUN curl -fsSL "https://github.com/arduino/arduino-cli/releases/download/v${ARDUINO_CLI_VERSION}/arduino-cli_${ARDUINO_CLI_VERSION}_Linux_64bit.tar.gz" \
      | tar -xz -C /usr/local/bin arduino-cli

# Pico SDK (only TinyUSB is needed from its submodules, for printf over USB) and picotool
ENV PICO_SDK_PATH=/opt/pico-sdk
RUN git clone --depth 1 --branch "${PICO_SDK_VERSION}" https://github.com/raspberrypi/pico-sdk.git "$PICO_SDK_PATH" \
    && git -C "$PICO_SDK_PATH" submodule update --init --depth 1 lib/tinyusb \
    && git clone --depth 1 --branch "${PICOTOOL_VERSION}" https://github.com/raspberrypi/picotool.git /tmp/picotool \
    && cmake -S /tmp/picotool -B /tmp/picotool/build -DPICOTOOL_FLAT_INSTALL=1 -DCMAKE_INSTALL_PREFIX=/opt/picotool \
    && cmake --build /tmp/picotool/build -j"$(nproc)" \
    && cmake --install /tmp/picotool/build \
    && rm -rf /tmp/picotool

# TI's msp430-gcc and the device support files (headers and linker scripts for each chip), from TI's site
RUN base=https://dr-download.ti.com/software-development/ide-configuration-compiler-or-debugger/MD-LlCjWuAbzH/9.3.1.2 \
    && curl -fsSL "$base/msp430-gcc-${MSP430_GCC_VERSION}_linux64.tar.bz2" | tar -xj -C /opt \
    && mv "/opt/msp430-gcc-${MSP430_GCC_VERSION}_linux64" /opt/msp430-gcc \
    && curl -fsSL -o /tmp/support.zip "$base/msp430-gcc-support-files-${MSP430_SUPPORT_VERSION}.zip" \
    && unzip -q /tmp/support.zip -d /tmp \
    && cp -r /tmp/msp430-gcc-support-files/include/. /opt/msp430-gcc/include/ \
    && rm -rf /tmp/support.zip /tmp/msp430-gcc-support-files

# Builds run as an unprivileged user. Nothing secret should ever be put in this image.
RUN useradd --create-home --shell /usr/sbin/nologin builder
USER builder
WORKDIR /home/builder

ENV ESP32_INDEX=https://espressif.github.io/arduino-esp32/package_esp32_index.json
RUN arduino-cli core update-index --additional-urls "$ESP32_INDEX" \
    && arduino-cli core install "arduino:avr@${ARDUINO_AVR_VERSION}" \
    && if [ "$WITH_ESP32" = 1 ]; then \
         arduino-cli core install --additional-urls "$ESP32_INDEX" "esp32:esp32@${ARDUINO_ESP32_VERSION}"; \
       fi

COPY --chown=builder:builder pico-template /opt/pocketflash-src/pico-template
COPY --chown=builder:builder prepare-pico.sh /opt/pocketflash-src/prepare-pico.sh
USER root
RUN mkdir -p /opt/pocketflash/pico && chown builder:builder /opt/pocketflash/pico
USER builder
RUN /opt/pocketflash-src/prepare-pico.sh /opt/pocketflash/pico /opt/picotool/picotool

# Warm the Arduino core cache so the first real build is quick.
RUN mkdir -p /tmp/warm/sketch \
    && printf 'void setup(){}\nvoid loop(){}\n' > /tmp/warm/sketch/sketch.ino \
    && arduino-cli compile --fqbn arduino:avr:uno /tmp/warm/sketch \
    && if [ "$WITH_ESP32" = 1 ]; then \
         for fqbn in esp32:esp32:esp32 esp32:esp32:esp32s3:CDCOnBoot=cdc esp32:esp32:esp32c3:CDCOnBoot=cdc esp32:esp32:esp32c3; do \
           arduino-cli compile --fqbn "$fqbn" /tmp/warm/sketch || exit 1; \
         done; \
       fi \
    && rm -rf /tmp/warm

COPY --chown=builder:builder ice40 /opt/pocketflash-src/ice40
COPY --chown=builder:builder server.js /opt/pocketflash-src/server.js
ENV PORT=8080 PICO_WORK=/opt/pocketflash/pico
EXPOSE 8080
CMD ["node", "/opt/pocketflash-src/server.js"]
