# firmloop compiler image: AWS Lambda Python base + arduino-cli + ESP32 core + common sensor libraries.
# The same image runs on AWS Lambda (arm64) and locally: the base image ships the Lambda runtime
# emulator, so `docker run -p 9000:8080 firmloop-compiler` gives you the compiler on localhost:9000.
FROM public.ecr.aws/lambda/python:3.12

ARG LIBRARIES='"Adafruit BME280 Library" "Adafruit Unified Sensor" "Adafruit BusIO" "Adafruit NeoPixel" "DHT sensor library" "Adafruit SSD1306" "Adafruit GFX Library"'
ENV ARDUINO_DIRECTORIES_DATA=/opt/arduino/data \
    ARDUINO_DIRECTORIES_USER=/opt/arduino/user \
    ARDUINO_DIRECTORIES_DOWNLOADS=/opt/arduino/staging \
    ARDUINO_UPDATER_ENABLE_NOTIFICATION=false \
    DEFAULT_FQBN=esp32:esp32:XIAO_ESP32S3

RUN dnf install -y tar gzip && dnf clean all \
 && mkdir -p /opt/arduino/bin \
 && ARCH=$(uname -m | sed 's/aarch64/ARM64/;s/x86_64/64bit/') \
 && curl -fsSL "https://downloads.arduino.cc/arduino-cli/arduino-cli_latest_Linux_${ARCH}.tar.gz" \
    | tar -xz -C /opt/arduino/bin arduino-cli \
 && /opt/arduino/bin/arduino-cli core update-index \
    --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json \
 && /opt/arduino/bin/arduino-cli core install esp32:esp32 \
    --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json \
 && eval /opt/arduino/bin/arduino-cli lib install $LIBRARIES \
 && rm -rf /opt/arduino/staging \
 && cd /opt/arduino/data/packages/esp32/tools \
 && for d in esp-rv32 riscv32-esp-elf-gdb xtensa-esp-elf-gdb esp32-libs esp32s2-libs esp32c3-libs \
             esp32h2-libs esp32c6-libs esp32s31-libs esp32c5-libs esp32p4-libs esp32p4_es-libs; do \
      if [ -d "$d" ]; then rm -rf "$d"/*/*; fi; done \
 && du -sh /opt/arduino/data
# ^ Only ESP32-S3 boards are targeted: empty the other chips' toolchains and libraries (about 5 GB)
#   but keep their version folders, so arduino-cli still sees the platform as complete.
#   For C3/C6 boards, drop the matching entries from this list.

# Build-time check and pre-built core: compile the reference sketch at the exact paths the handler
# uses for the default board (/tmp/sketch, /tmp/build), then keep the build folder. On a cold start
# the handler copies it back, so arduino-cli reuses the compiled core and only rebuilds the sketch.
COPY warm/warm.ino /opt/warm/sketch.ino
RUN mkdir -p /tmp/sketch && cp /opt/warm/sketch.ino /tmp/sketch/sketch.ino \
 && HOME=/tmp /opt/arduino/bin/arduino-cli compile --no-color \
      --fqbn "$DEFAULT_FQBN" --build-path /tmp/build /tmp/sketch \
 && ls -la /tmp/build/*.bin && mv /tmp/build /opt/prebuilt && rm -rf /tmp/sketch \
 && chmod -R a+rX /opt/arduino /opt/prebuilt

COPY app.py ${LAMBDA_TASK_ROOT}/
CMD ["app.handler"]
