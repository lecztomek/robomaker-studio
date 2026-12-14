# Live panel served by the ESP

The robot serves the control panel of the deployed project on its local
network: `http://robomaker.local/panel` at home, or `http://192.168.4.1/panel`
when the phone is connected to the robot's own WiFi `RoboMaker-XXXX`
(works without internet). The ESP status page links to it.

## HTTP (port 80, existing WebServer)

| Path | Response |
|---|---|
| `GET /panel` | The panel page: one self-contained HTML file (JS+CSS inlined), gzip, `Content-Encoding: gzip`. Generated from `web/panel.html` into `firmware/src/panel_page.h` (`npm run esp-panel` in `web/`). |
| `GET /api/panel` | `{"title": "...", "revision": 5, "panel": {cols, rows, widgets:[...]}, "ws": 81}` – the deployed panel (`panel` = `null` when nothing is deployed). Widget format: `web/src/panel/model.ts`. |

## WebSocket (port 81, `links2004/WebSockets`)

JSON text messages.

Client → robot:

```json
{"t":"in","id":0,"v":1}
```
Input widget `id` changed to `v` (button 1/0, toggle 1/0, slider/number value).

```json
{"t":"hb"}
```
Heartbeat, sent by the page every 500 ms.
The ESP sets the VM panel value and fires the VM event `panel id v`
(same as `vm.emit(1, id, v)` in the simulator).

Robot → client:

```json
{"t":"state","values":{"0":0,"5":60,"6":1},"vm":"running","robot":true}
```
Sent on connect and then whenever something changed, at most 10× per second:
current value of **every** widget (so several phones stay in sync):
inputs = last value, outputs = VM `panel.set` value, or for outputs with
`bind` the sensor value computed with the deployed calibration
(`ir0.sees`/`ir1.sees` → 1/0 using the threshold midpoint of `settings.ir[i]`,
`ir0.brightness`/`ir1.brightness` → 0–100 % between dark and light,
`touch` → 1/0) – same rules as `outputValue()` in `web/src/main.ts`.
`vm`: `idle | running | stopped | error`, `robot`: BLE connected.

## Safety

- When a WebSocket client disconnects, **or a client holding a button sends
  nothing for 1.5 s** (no heartbeat: phone lost WiFi, screen locked), every
  button it holds is released (value 0 + event), so a motor never keeps
  running because a phone went away. (TCP alone would notice only after ~20 s.)
- Panel values start from each widget's initial value (`initialValue()` in
  `model.ts`) whenever a program is (re)started.
