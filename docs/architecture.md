# Architecture

## Overview

```
[Browser: GitHub Pages]                    [Firebase]
 Blockly (PL) -> compiler -> bytecode  -->  Auth, Firestore: users, devices,
 panel designer, simulator, challenges <--  projects (blocks, bytecode, panel)
                                               ^
                                               | HTTPS (REST)
[ESP32]                                        |
 setup portal (Wi-Fi + device pairing) --------+
 deployed project cached in LittleFS (runs offline)
 RoboVM (bytecode) -> HAL -> Clementoni driver -> BLE -> RoboMaker controller(s)
                         -> GPIO / I2C         -> extra electronics
 HTTP + WebSocket server: panel renderer + panel.json  <->  phone / PC (LAN or ESP AP)
```

## Components

### Web app (`web/`)
- Vite + TypeScript, static, hosted on GitHub Pages.
- Blockly editor with Polish locale and custom blocks.
- Compiler: blocks -> bytecode (format in `shared/`).
- TypeScript VM = simulator; runs programs and panels without a robot.
- Panel designer: buttons, joystick, sliders, keyboard, keypad, gauges, charts.
- Challenges: JSON-described tasks with progressive hints.
- Optional phone camera (MediaPipe / TF.js) sending events, never video.

### Backend
- Firebase Auth + Firestore. Collections: `users`, `devices`, `projects`.
- A project stores blocks, compiled bytecode and `panel.json`.
- Device pairing: the ESP shows a short code, the user enters it on the web
  page, the ESP receives its own device token. User passwords never reach the ESP.

### Firmware (`firmware/`)
- ESP32 (needs Wi-Fi + BLE), PlatformIO, Arduino framework, NimBLE-Arduino.
- Setup portal (AP + captive portal) for Wi-Fi and pairing.
- Fetches the deployed project snapshot, caches it in LittleFS, runs it after reboot
  without internet.
- Falls back to its own AP (`RoboMaker-XXXX`) when no known Wi-Fi is around.
- Layers:

```
RoboVM
 ├─ native function table
 ├─ HAL: motors, sensors, sound, GPIO, timers
 ├─ Clementoni driver (lib/clementoni): packet codecs, motor state, refresh
 └─ BLE transport (NimBLE), one connection per controller (identified by MAC)
```

### Live control
The user designs a panel in the web app. It is stored as JSON in the project.
The ESP serves a generic panel renderer from LittleFS plus `panel.json`; the
user opens `http://robot.local` (or `192.168.4.1` on the ESP AP) and the page
talks to the VM over WebSocket:

```json
{"t":"evt","id":"btnForward","v":1}   // panel -> VM event
{"t":"var","id":"speed","v":42}        // VM -> panel value
```

Serving the panel from the ESP avoids HTTPS -> `ws://` mixed-content blocking
and works without internet.

### RoboVM
- Own stack-based bytecode VM (C++ on ESP, TypeScript in the browser).
- Cooperative green threads (event handlers), instruction budget per loop
  tick, never blocks BLE/Wi-Fi.
- Hardware access only through native calls into the HAL.
- Versioned bytecode header; the ESP rejects unsupported versions.
- Opcode/native tables generated from one spec in `shared/` for C++ and TS.
- Full spec and examples: `docs/bytecode.md`.
- Inspired by MicroBlocks and DeviceScript; neither is used directly
  (we need our own BLE driver, panels and Firebase integration).

## Safety rule
A motor command is never sent without a duration. Continuous motion is a lease
(~500 ms) renewed by the ESP (~every 200 ms); if the ESP or BLE link dies the
controller stops the motors by itself. See `docs/robomaker-ble-protocol.md`.
