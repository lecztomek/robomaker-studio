# Robot test page ("🔧 Czujniki i test")

Served by the ESP at `/diag` (linked from the status page and from the panel
page header). For everyone: live sensor values for calibration, motor/sound
tests, connection state. For development: raw BLE bytes, scan, GATT dump.

The page is built in `web/diag.html` into one gzip'd file
`firmware/src/diag_page.h` (`npm run esp-pages`), symbols
`DIAG_PAGE_GZ[]` / `DIAG_PAGE_GZ_LEN`, served like `/panel`.

## `GET /api/diag` (page polls every 250 ms)

```json
{
  "fw": "0.1.0",
  "uptimeMs": 123456,
  "wifi": {"ssid": "Dom", "ip": "192.168.1.23", "rssi": -61, "ap": "RoboMaker-AB12", "apActive": false},
  "cloud": "paired",
  "robot": {"state": "connected", "name": "EVRobot2", "addr": "aa:bb:cc:dd:ee:ff", "rssi": -55},
  "sensors": {
    "ir": [432, 87],          // ambient-corrected (irOn - irOff) = what blocks/calibration use
    "irOn": [470, 120], "irOff": [38, 33],
    "touch": 0,
    "ageMs": 40,              // time since the last sensor packet (-1 = never)
    "packets": 1234           // sensor packets received since connect
  },
  "raw": {"sensors": "01d6007800260021 00", "motors": "010000 010000 020000"},
  "vm": "running",            // idle | running | stopped | error
  "program": {"title": "Samochód RC", "revision": 5},
  "calib": {"ir": [{"dark": 50, "light": 600}, {"dark": 50, "light": 600}]},
  "test": false,              // true while a motor/sound test owns the robot
  "scan": [{"name": "EVRobot2", "addr": "…", "rssi": -55}],
  "gatt": [{"service": "…", "chars": [{"uuid": "…", "props": "rwn"}]}],
  "log": ["[ble] connected", "…"]   // last ~30 serial log lines
}
```

`robot.state`: `idle | scanning | connecting | connected | disconnected`.
`raw.sensors` / `raw.motors`: hex of the last sensor packet received and the
last motor packet written. `gatt` is filled after connecting; `scan` after a
scan. `props`: r=read, w=write, W=write without response, n=notify, i=indicate.

## Actions (`POST`, JSON body, reply `{"ok":true}` or `{"ok":false,"error":"…"}` (Polish))

| Path | Body | Effect |
|---|---|---|
| `/api/diag/vm` | `{"action":"stop"}` / `{"action":"start"}` | stop / restart the program |
| `/api/diag/motor` | `{"m":0,"power":50,"ms":1000}` | run motor m (0–2), power −100…100, for ms (≤ 5000) – only when the program is stopped, else error "Najpierw zatrzymaj program" |
| `/api/diag/stop` | `{}` | stop all motors (always allowed) |
| `/api/diag/sound` | `{"id":1}` / `{"stop":true}` | play / stop a sound – only when the program is stopped |
| `/api/diag/scan` | `{}` | BLE scan ~5 s (disconnects the robot during the scan), results in `scan` |
| `/api/diag/reconnect` | `{}` | drop and re-establish the robot connection |

Motor tests use the normal lease (`MotorController`), so a test stops by
itself even if the page is closed.
