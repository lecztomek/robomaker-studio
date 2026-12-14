# RoboVM bytecode (version 1)

Single source of truth: [`shared/robovm/spec.json`](../shared/robovm/spec.json).
Reference implementation: [`shared/robovm/src/vm.ts`](../shared/robovm/src/vm.ts)
(browser simulator). The C++ VM on the ESP32 (`firmware/lib/robovm`) must
produce identical results; this is enforced by parity vectors
(`shared/robovm/vectors`).

## Pipeline

```
Blockly blocks ──compiler──► program (.rbc) ──Firebase──► ESP32 (LittleFS) ──► RoboVM ──► HAL ──► RoboMaker
                    │                                      ▲
                    └── .rasm (assembly text) ─assembler───┘   used for tests, examples, debugging
```

Users never see bytecode or assembly – they see blocks. Assembly exists so that
we can read, test and debug what the compiler produces.

## Values and memory

- **One value type: 32-bit float.** Booleans are `1`/`0`; any non-zero value is
  true. Integers are exact up to 16 777 216. NaN never exists (becomes `0`).
- **Kid-safe arithmetic:** division or modulo by zero gives `0`; `sqrt` of a
  negative gives `0`; out-of-range list access reads `0` / is ignored.
- **Globals:** up to 256, shared by all threads.
- **Lists:** fixed capacity declared in the program, 1-based (like Blockly),
  2048 elements in total.
- **Strings:** constant table only (for `log.text`, later for displays);
  referenced by index.
- **Per thread:** operand stack of 64 values holding locals and temporaries,
  call depth 16.

## Threads, events and timing

- A program is a set of **handlers**: `start`, `panel <widget>`,
  `message <id>`. Each handler is a function taking 0 or 1 argument (the event
  value, e.g. slider position or `1`/`0` for a button press/release).
- Up to **8 threads** run at the same time. When an event fires for a handler
  that is still running, that thread **restarts** (like Scratch).
- **Scheduling:** `tick(now)` visits thread slots 0..7 in order; each runnable
  thread executes up to **100 instructions** or until `WAIT` / `YIELD` / end.
  A busy loop therefore cannot block other threads, BLE or Wi-Fi.
- `WAIT ms` puts the thread to sleep; time comes from the host (`millis()` on
  the ESP32, simulated time in the browser), wrap-around safe.
- Deterministic: same program + same inputs + same seed = same behaviour on
  the ESP32 and in the simulator.
- Runtime errors (stack overflow, call too deep) stop the program and the
  host stops the motors.

## Instructions

Variable length: 1 opcode byte + operands (little-endian).

| Group | Instructions |
|---|---|
| Control | `NOP`, `HALT` (end thread), `STOP_ALL` (end program), `YIELD`, `WAIT` |
| Constants | `PUSH_I8 i8`, `PUSH_I16 i16`, `PUSH_F32 f32`, `POP`, `DUP` |
| Variables | `LOAD_G g`, `STORE_G g`, `LOAD_L l`, `STORE_L l` |
| Lists | `LIST_GET`, `LIST_SET`, `LIST_LEN`, `LIST_ADD`, `LIST_CLEAR` (operand: list) |
| Arithmetic | `ADD SUB MUL DIV MOD NEG` |
| Comparison | `EQ NE LT LE GT GE` → `1`/`0` |
| Logic | `NOT AND OR` |
| Jumps | `JMP addr`, `JZ addr`, `JNZ addr` (u16 absolute) |
| Functions | `CALL f` (pops args, pushes result), `RET` |
| Natives | `NATIVE id` |
| Events | `BROADCAST msg` |

Opcode numbers, stack effects and descriptions: `spec.json`.

## Native functions

Hardware is addressed by global index so that several RoboMaker controllers
work without new instructions: motor `m` = controller `m / 3`, port `m % 3`;
IR sensor `s` = controller `s / 2`, sensor `s % 2`.

| Group | Natives |
|---|---|
| Motors | `motor.run(motor, power%)`, `motor.runFor(motor, power%, ms)`, `motor.stop(motor)`, `motor.stopAll()` – power −100..100 (the host clamps larger values), sign = direction |
| Sensors | `ir.intensity(s)`, `ir.raw(s)`, `ir.ambient(s)`, `touch.pressed(controller)` |
| Sound | `sound.play(controller, sample, loop)`, `sound.stop(controller)` |
| Panel | `panel.set(widget, value)`, `panel.get(widget)` |
| Time / math | `time.ms`, `math.random(min, max)`, `abs`, `sqrt`, `sin`, `cos`, `atan2` (degrees), `round`, `floor`, `min`, `max` |
| Debug | `log.value(x)`, `log.text(string)` |

Time, math and random are executed by the VM itself (identical on both
platforms); everything else goes to the host (HAL on ESP32, `SimHost` in the
browser). The HAL applies the motor safety lease from `lib/clementoni`.

## Binary format (`.rbc`)

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | magic `RBVM` |
| 4 | 1 | version (1) |
| 5 | 1 | flags (0) |
| 6 | 2 | globals count |
| 8 | 1 | lists count |
| 9 | 1 | functions count |
| 10 | 1 | handlers count |
| 11 | 1 | strings count |
| 12 | 2 | code length |
| 14 | 2 | reserved |
| 16 | 2 × lists | list capacities |
| … | 4 × functions | address u16, nargs u8, nlocals u8 |
| … | 3 × handlers | event u8, param u8, function u8 |
| … | | strings: length u8 + UTF-8 |
| … | | code |
| end | 4 | CRC-32 of everything before |

The loader verifies everything up front (checksum, version, table bounds, every
operand index, jump targets on instruction boundaries, functions end with
`RET`/`HALT`/`STOP_ALL`/`JMP`), so the interpreter loop needs no index checks.

## Assembly (`.rasm`)

```
; comment
.const NAME value          ; named number
.global a b c              ; global variables
.list name capacity
.string name "text"
.message name ...          ; message ids, numbered from 0
.func name [arg ...]       ; function with named arguments
.local name ...            ; extra locals
label:
    push 1.5               ; picks PUSH_I8 / PUSH_I16 / PUSH_F32
    load x / store x       ; local if declared in the function, else global
    native motor.run
    jz label
.end
.on start func
.on panel <widget> func
.on message <name|id> func
```

Tools (Node ≥ 22.18, no dependencies), run in `shared/robovm`:

```bash
node tools/asm.ts examples/line_follower.rasm --hex
```

```bash
npm test
```

```bash
npm run gen
```

## Examples

All examples are in `shared/robovm/examples` and run in the simulator tests.

| Example | Shows | Binary size |
|---|---|---|
| `line_follower` | proportional control on analog IR | 75 B |
| `obstacle_avoider` | functions, timed moves, random | 130 B |
| `rc_car` | user panel: joystick + button | 82 B |
| `learn_route` | lists, recording and replay | 230 B |
| `reaction_game` | sound, touch, timing, panel output | 103 B |
| `useless_machine` | 3 motors, IR as switch detectors, touch as home sensor, timeouts | 172 B |

### Line follower

Blocks (as the user sees them):

```
kiedy program startuje
  ustaw [wzmocnienie] na 0.3
  powtarzaj zawsze
    ustaw [błąd] na (IR 1 − IR 2)
    silnik M1 moc (40 + wzmocnienie × błąd) %
    silnik M2 moc (40 − wzmocnienie × błąd) %
    czekaj 20 ms
```

Compiled (listing from `tools/asm.ts`):

```
main:  ; args 0, locals 1
  0000  12 9a 99 99 3e   PUSH_F32 0.3
  0005  21 00            STORE_G gain
  0007  10 00            PUSH_I8 0
  0009  58 04            NATIVE ir.intensity
  0011  10 01            PUSH_I8 1
  0013  58 04            NATIVE ir.intensity
  0015  31               SUB
  0016  23 00            STORE_L err
  0018  10 00            PUSH_I8 0
  0020  10 28            PUSH_I8 40
  0022  20 00            LOAD_G gain
  0024  22 00            LOAD_L err
  0026  32               MUL
  0027  30               ADD
  0028  58 00            NATIVE motor.run
  0030  10 01            PUSH_I8 1
  0032  10 28            PUSH_I8 40
  0034  20 00            LOAD_G gain
  0036  22 00            LOAD_L err
  0038  32               MUL
  0039  31               SUB
  0040  58 00            NATIVE motor.run
  0042  10 14            PUSH_I8 20
  0044  04               WAIT
  0045  48 07 00         JMP @0007
```

The whole file sent to the ESP32 (75 bytes):

```
0000  52 42 56 4d 01 00 01 00 00 01 01 00 30 00 00 00
0010  00 00 00 01 00 00 00 12 9a 99 99 3e 21 00 10 00
0020  58 04 10 01 58 04 31 23 00 10 00 10 28 20 00 22
0030  00 32 30 58 00 10 01 10 28 20 00 22 00 32 31 58
0040  00 10 14 04 48 07 00 ec 22 33 80
```

### RC car with a user panel

Panel designed in the web app: joystick (widgets 1 = X, 2 = Y) and a "Klakson"
button (widget 3). Every widget change fires a `panel` event.

```
kiedy zmieni się [Joystick]          kiedy naciśnięto [Klakson]
  silnik M1 moc (Y + X) %              zagraj dźwięk 1
  silnik M2 moc (Y − X) %
```

```
; on panel 1 -> drive
; on panel 2 -> drive
; on panel 3 -> horn

drive:  ; args 1, locals 3
  0000  10 01            PUSH_I8 1
  0002  58 16            NATIVE panel.get
  0004  23 01            STORE_L x
  0006  10 02            PUSH_I8 2
  0008  58 16            NATIVE panel.get
  0010  23 02            STORE_L y
  0012  10 00            PUSH_I8 0
  0014  22 02            LOAD_L y
  0016  22 01            LOAD_L x
  0018  30               ADD
  0019  58 00            NATIVE motor.run
  0021  10 01            PUSH_I8 1
  0023  22 02            LOAD_L y
  0025  22 01            LOAD_L x
  0027  31               SUB
  0028  58 00            NATIVE motor.run
  0030  01               HALT

horn:  ; args 1, locals 1
  0031  22 00            LOAD_L pressed
  0033  49 2c 00         JZ @0044
  0036  10 00            PUSH_I8 0
  0038  10 01            PUSH_I8 1
  0040  10 00            PUSH_I8 0
  0042  58 08            NATIVE sound.play
  0044  01               HALT
```

## Compatibility rules

- Adding opcodes/natives at the end keeps old programs valid; changing
  semantics or numbering bumps `version`.
- The ESP32 rejects programs with an unknown version; the web app recompiles
  stored blocks for the version the device reports.
