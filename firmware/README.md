# Firmware

ESP32-S3 firmware (PlatformIO, Arduino framework / core 3.x via the pioarduino platform).
Target board: Waveshare ESP32-S3-Zero.

| Path | Contents |
|---|---|
| `lib/clementoni/` | RoboMaker PRO packet codecs + motor controller (pure C++) |
| `lib/robovm/` | RoboVM bytecode interpreter (pure C++) |
| `lib/cloudutil/` | Pairing code, base64, Firestore REST JSON helpers (pure C++ + ArduinoJson) |
| `src/` | Firmware: settings, WiFi portal, Firebase client, device sync, program store, VM runner, BLE robot link, status LED |
| `test/native/` | Host unit tests (CMake + doctest) |

Protocol: `docs/device-cloud.md` (pairing, project download), `docs/robomaker-ble-protocol.md` (robot).

## Flash

**Easiest (no tools):** RoboMaker Studio → 🤖 Roboty → "Wgraj oprogramowanie do ESP"
(Chrome/Edge, Web Serial). CI builds the firmware on every change to `main` and publishes it with
the web app (`tools/make_web_flasher.sh`).

**From source:**

1. Install PlatformIO (VS Code extension).
2. Open the `firmware/` folder, connect the board over USB-C (hold BOOT while plugging in if it is not detected).
3. `PlatformIO: Upload` (`pio run -t upload`). The LittleFS partition is formatted by the firmware on first
   start - no `uploadfs` needed. Partitions (`partitions.csv`) have two app slots, ready for
   over-the-air updates later. `pio device monitor` shows the log (pairing code, VM output).

## First start

1. The LED blinks **blue**: no WiFi configured. Connect your phone to the open network `RoboMaker-XXXX`;
   the setup page opens by itself (or go to `http://192.168.4.1`).
2. Pick your network, enter the password, *Zapisz i połącz*.
3. The LED turns **yellow** and the page shows a pairing code (`ABC-123`). Enter it in RoboMaker Studio →
   Projekty → Moje roboty. The robot downloads the active project and starts it.
4. Later the page is available at `http://robomaker.local` (or the robot's IP).

Hold **BOOT for 3 s** to forget the WiFi and return to setup mode. The cached program keeps running offline.

## LED

| Colour | Meaning |
|---|---|
| blue, blinking | setup access point (no WiFi) |
| yellow | waiting for pairing, code shown on the page |
| red | cloud or program error |
| purple, slow blink | program loaded, robot controller not connected over BLE |
| green | paired and program running (dim green: running offline) |
| cyan | idle, no program running |

## Host tests

```bash
export ARDUINOJSON_DIR=/path/to/ArduinoJson   # optional; enables the Firestore JSON test
cmake -S firmware/test/native -B build/native && cmake --build build/native && ctest --test-dir build/native --output-on-failure
```
