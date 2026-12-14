# Firmware

ESP32 firmware (PlatformIO, Arduino framework).

| Path | Contents |
|---|---|
| `lib/clementoni/` | RoboMaker PRO packet codecs + motor controller (pure C++, no hardware deps) |
| `src/` | Firmware entry point |
| `test/native/` | Host unit tests (CMake + doctest) |

Run host tests:

```bash
cmake -S firmware/test/native -B build/native && cmake --build build/native && ctest --test-dir build/native --output-on-failure
```
