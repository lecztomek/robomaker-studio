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
# Offsets: ESP32-S3 bootloader 0x0, partition table 0x8000, app 0x10000 (partitions.csv).
cat > "$out/manifest.json" <<JSON
{
  "name": "RoboMaker Studio ESP",
  "version": "$version ($(echo "${GITHUB_SHA:-local}" | cut -c1-7))",
  "new_install_prompt_erase": true,
  "builds": [
    {
      "chipFamily": "ESP32-S3",
      "parts": [
        { "path": "bootloader.bin", "offset": 0 },
        { "path": "partitions.bin", "offset": 32768 },
        { "path": "firmware.bin", "offset": 65536 }
      ]
    }
  ]
}
JSON
echo "web flasher: $out (version $version)"
