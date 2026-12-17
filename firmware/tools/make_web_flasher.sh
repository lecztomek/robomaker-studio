#!/usr/bin/env bash
# Copies the built firmware into the web app for the browser flasher (ESP Web Tools).
# Usage: firmware/tools/make_web_flasher.sh <output dir>   (after `pio run -d firmware`)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
out="$1"
build="$here/.pio/build/esp32s3zero"
version="$(sed -n 's/.*FW_VERSION "\(.*\)".*/\1/p' "$here/src/config.h")"
mkdir -p "$out"
cp "$build/bootloader.bin" "$build/partitions.bin" "$build/firmware.bin" "$out/"
# boot_app0.bin resets otadata so the board boots app0 after a (re)install.
boot_app0="$(find "${PLATFORMIO_CORE_DIR:-$HOME/.platformio}/packages" -path '*framework-arduinoespressif32*' -name boot_app0.bin | head -1)"
cp "$boot_app0" "$out/boot_app0.bin"
# Offsets: ESP32-S3 bootloader 0x0, partition table 0x8000, otadata 0xe000, app0 0x10000 (partitions.csv).
v="$(echo "${GITHUB_SHA:-dev}" | cut -c1-7)"  # ?v= busts the browser cache of the .bin files
cat > "$out/manifest.json" <<JSON
{
  "name": "RoboMaker Studio ESP",
  "version": "$version$v",
  "new_install_prompt_erase": true,
  "builds": [
    {
      "chipFamily": "ESP32-S3",
      "parts": [
        { "path": "bootloader.bin?v=$v", "offset": 0 },
        { "path": "partitions.bin?v=$v", "offset": 32768 },
        { "path": "boot_app0.bin?v=$v", "offset": 57344 },
        { "path": "firmware.bin?v=$v", "offset": 65536 }
      ]
    }
  ]
}
JSON
echo "web flasher: $out (version $version)"
