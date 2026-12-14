# Clementoni RoboMaker PRO – BLE protocol

Derived from static analysis of the official app (RoboMaker 1.2,
`it.clementoni.robomaker`, Unity 2018.4 / IL2CPP). **Not yet verified on
hardware.** Status markers: ✅ confirmed statically, ⚠️ assumption to verify.

The app binary and decompiled code are not stored in this repository.

## Device

| Item | Value |
|---|---|
| Advertised name | `EVRobot2` ✅ (all controllers share it – identify by MAC) |
| Service UUID | unknown – discover characteristics by UUID across services |

## Characteristics

| Purpose | UUID | Access |
|---|---|---|
| Motors | `165AECF8-ED44-45E7-AAE4-63789234A30F` | write ⚠️ |
| Sensors | `5E366294-5436-4356-A009-7CCD1E03526D` | notify ⚠️ |
| Sound | `CC9151DF-C5EB-477A-A793-287A5500FC81` | write ⚠️ |

UUIDs present in the app ✅; mapping to purpose ⚠️.

## Motors – 9 bytes ✅

Three motors, three bytes each: `[cmd, power, time] x M1, M2, M3`.

| Field | Encoding |
|---|---|
| cmd | `0x00` backward, `0x01` forward, `0x02` brake ⚠️ (names ✅, values ⚠️) |
| power | `uint8(force * 255)`, force 0..1, truncated ✅ |
| time | `uint8(clamp(seconds, 0, 2.55) * 100)` – 10 ms units, max 2550 ms ✅ |

Examples:

```
01 7F 64  02 00 00  02 00 00   M1 forward 50% for 1 s
01 7F 64  00 7F 64  02 00 00   spin in place
02 00 00  02 00 00  02 00 00   stop all
```

The packet always covers all three motors, so the driver keeps per-motor state
and merges changes.

## Sensors – 9 bytes ✅

| Bytes | Field | Type |
|---|---|---|
| 0–1 | IR1, emitter on | uint16 BE |
| 2–3 | IR2, emitter on | uint16 BE |
| 4–5 | IR1, emitter off (ambient) | uint16 BE |
| 6–7 | IR2, emitter off (ambient) | uint16 BE |
| 8 | touch, non-zero = pressed | uint8 |

IR is analog. Basic intensity: `on - off`. The app also uses thresholds
(`ON_LIMIT`, `OFF_LIMIT`, `THRESHOLD_VISIBILITY`) and caching; `IntensityIR`
returns `-1` when limits are exceeded (exact values not recovered yet).

## Sound – 1 byte ✅

`bit7 = loop, bits0-6 = sample id`; negative sample -> `0xFF` (likely stop ⚠️).
Number and content of samples unknown.

## Connection (likely) ⚠️

scan for `EVRobot2` -> connect -> discover services/characteristics ->
subscribe to sensor notifications -> ready.

The app also has real-time and gripper modes (`RealtimeMotorCommand`,
`RealtimePinzaCommand`; *pinza* = gripper). No program-upload protocol found:
the controller is a command executor, logic runs on the ESP32.

## Not found / unknown

Motor encoders, speed, current, stall detection, battery level, IMU, custom
sounds, firmware update, write type (with/without response), pairing
requirement, notification rate, behaviour on BLE loss.

## Function addresses (ARM64 `libil2cpp.so`, app 1.2)

| Function | Address |
|---|---|
| `ClemRobotBLE.Motors` | `0x6DBFC4` |
| `ClemRobotBLE.ScanServices` | `0x6FABB4` |
| `ClemRobotBLE.HandleOnDidReceiveDataEvent` | `0x6FAFC8` |
| `ClemRobotBLE.IRValueON` | `0x6FB164` |
| `ClemRobotBLE.IRValueOFF` | `0x6FB310` |
| `ClemRobotBLE.TouchPressed` | `0x6FB444` |
| `ClemRobotBLE.PlaySound` | `0x6FB76C` |
| `RobotControllerBLE.CheckVisibilityIR` | `0x44D41C` |
| `RobotControllerBLE.IntensityIR` | `0x44D610` |

## Hardware test checklist

| Test | Priority |
|---|---|
| Find `EVRobot2`, dump full GATT, confirm UUIDs and write/notify types | high |
| Single motor, direction values `00`/`01` | high |
| Brake / stop behaviour; does `02 00 00` on one motor affect the others | critical |
| Meaning of time `00` (no move vs. unlimited) | critical |
| Behaviour on BLE disconnect | critical |
| Lease refresh (200 ms / 500 ms) gives smooth continuous motion | high |
| Power 0–255 resolution, minimum power that moves | high |
| All sensor values, notification rate | high |
| RC control latency | high |
| Sound sample list, `0xFF` stops | medium |
| Several controllers at once | later |

## Related work (RoboMaker START – different protocol)

START advertises as `XStRobot`, has 2 motors, 6-byte motor and sensor packets
and supports custom audio. Useful for methodology and test scripts, not as a
drop-in protocol:

- [sergeyzenchenko/lego-robot-controller](https://github.com/sergeyzenchenko/lego-robot-controller) – protocol notes, Python test scripts, LEDs, custom sounds
- [Antonio Valentini – Reverse engineer a Clementoni Robot](https://antoniovalentini.com/blog/reverse-engineer-clementoni-robomaker-start/) – nRF Connect, HCI snoop, Wireshark, ADPCM audio
