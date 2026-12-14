# RoboMaker Studio

An open platform for the Clementoni RoboMaker PRO kit:

- block-based programming in Polish (Blockly),
- user-designed control panels served by the robot itself,
- real-time control and fully autonomous, offline operation,
- multiple RoboMaker controllers and extra electronics on one robot,
- optional phone camera, construction challenges with hints.

An ESP32 talks to the RoboMaker controller(s) over BLE, downloads the deployed
project from the user's account and runs it on our own virtual machine.

## Repository layout

| Path | Contents |
|---|---|
| `docs/` | Architecture, protocol specs, roadmap |
| `firmware/` | ESP32 firmware (PlatformIO) and host-side unit tests |
| `web/` | Web app on GitHub Pages: editor, compiler, simulator, panels |
| `shared/` | Specs shared by firmware and web (bytecode, blocks) |

All code and identifiers are in English; the user interface is in Polish.

Start with [docs/architecture.md](docs/architecture.md), [docs/blocks.md](docs/blocks.md) and [docs/bytecode.md](docs/bytecode.md).
