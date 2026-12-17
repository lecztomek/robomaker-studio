// Example projects as Blockly workspace JSON.
import type { BlockJson, WorkspaceJson } from "./compiler.ts";
import type { Panel } from "./panel/model.ts";

const num = (v: number) => ({ shadow: { type: "math_number", fields: { NUM: v } } as BlockJson });
const blk = (block: BlockJson) => ({ block });

// Link statements with "next".
function chain(...blocks: BlockJson[]): BlockJson {
  for (let i = blocks.length - 2; i >= 0; i--) blocks[i].next = { block: blocks[i + 1] };
  return blocks[0];
}

const motor = (m: number, dir: 1 | -1, power: number): BlockJson => ({
  type: "rm_motor_run",
  fields: { MOTOR: String(m), DIR: String(dir) },
  inputs: { POWER: num(power) },
});
const motorFor = (m: number, dir: 1 | -1, power: number, s: number): BlockJson => ({
  type: "rm_motor_run_for",
  fields: { MOTOR: String(m), DIR: String(dir) },
  inputs: { POWER: num(power), SECONDS: num(s) },
});
const motorUntil = (m: number, dir: 1 | -1, power: number, cond: BlockJson): BlockJson => ({
  type: "rm_motor_run_until",
  fields: { MOTOR: String(m), DIR: String(dir) },
  inputs: { POWER: num(power), COND: blk(cond) },
});
const irSees = (s: number): BlockJson => ({ type: "rm_ir_sees", fields: { SENSOR: String(s) } });
const not = (b: BlockJson): BlockJson => ({ type: "logic_negate", inputs: { BOOL: blk(b) } });
const at = (b: BlockJson, x: number, y: number) => ({ ...b, x, y });

const uselessArm = (n: number): BlockJson =>
  chain(
    { type: "rm_on_ir", fields: { SENSOR: String(n), EDGE: "SEES" } },
    motorFor(2, 1, 60, 0.4),
    motorUntil(n, 1, 70, not(irSees(n))),
    motorUntil(n, -1, 50, { type: "rm_touch_pressed" }),
    motorFor(2, -1, 60, 0.4),
  );

export interface Example {
  title: string;
  description: string;
  blocks: WorkspaceJson;
  panel?: Panel;
}

const button = (WIDGET: number, EDGE: "ON" | "OFF", ...body: BlockJson[]): BlockJson =>
  chain({ type: "rm_on_button", fields: { WIDGET: String(WIDGET), EDGE } }, ...body);
const speed = (): BlockJson => ({ type: "rm_widget_value", fields: { WIDGET: "5" } });
const motorV = (m: number, dir: 1 | -1, power: BlockJson): BlockJson => ({
  type: "rm_motor_run",
  fields: { MOTOR: String(m), DIR: String(dir) },
  inputs: { POWER: blk(power) },
});
const stopAll = (): BlockJson => ({ type: "rm_motor_stop", fields: { MOTOR: "ALL" } });

const rcPanel: Panel = {
  cols: 14,
  rows: 6,
  screen: "phone-landscape",
  widgets: [
    { id: 0, type: "button", label: "▲", key: "ArrowUp", x: 2, y: 0, w: 2, h: 2 },
    { id: 1, type: "button", label: "◀", key: "ArrowLeft", x: 0, y: 2, w: 2, h: 2 },
    { id: 2, type: "button", label: "▶", key: "ArrowRight", x: 4, y: 2, w: 2, h: 2 },
    { id: 3, type: "button", label: "▼", key: "ArrowDown", x: 2, y: 4, w: 2, h: 2 },
    { id: 4, type: "button", label: "Klakson", key: " ", x: 10, y: 4, w: 3, h: 2 },
    { id: 5, type: "slider", label: "Prędkość", x: 8, y: 0, w: 6, h: 1, min: 0, max: 100, step: 5, value: 60 },
    { id: 6, type: "lamp", label: "Przeszkoda", x: 9, y: 2, w: 4, h: 1, bind: "ir0.sees" },
  ],
};

// --- "Auto z kierownicą": M1 drives the rear axle, M2 steers the front axle. ---
const v = (id: string): BlockJson => ({ type: "variables_get", fields: { VAR: { id } } });
const setVar = (id: string, value: BlockJson): BlockJson => ({ type: "variables_set", fields: { VAR: { id } }, inputs: { VALUE: blk(value) } });
const changeVar = (id: string, by: number): BlockJson => ({ type: "math_change", fields: { VAR: { id } }, inputs: { DELTA: num(by) } });
const show = (value: BlockJson): BlockJson => ({ type: "rm_display", fields: { WIDGET: "4" }, inputs: { VALUE: blk(value) } });
const lt = (a: BlockJson, b: number): BlockJson => ({ type: "logic_compare", fields: { OP: "LT" }, inputs: { A: blk(a), B: num(b) } });
const whilePressed = (widget: number, ...body: BlockJson[]): BlockJson => ({
  type: "controls_whileUntil",
  fields: { MODE: "WHILE" },
  inputs: { BOOL: blk({ type: "rm_widget_on", fields: { WIDGET: String(widget) } }), DO: blk(chain(...body)) },
});
// Hold the pedal: power grows from 20 % by 5 % every 0.1 s up to 100 %; release: stop.
const pedal = (widget: number, dir: 1 | -1): BlockJson =>
  button(
    widget,
    "ON",
    setVar("vPower", { type: "math_number", fields: { NUM: 20 } }),
    whilePressed(
      widget,
      motorV(0, dir, v("vPower")),
      show(v("vPower")),
      { type: "controls_if", inputs: { IF0: blk(lt(v("vPower"), 100)), DO0: blk(changeVar("vPower", 5)) } },
      { type: "rm_wait", inputs: { SECONDS: num(0.1) } },
    ),
    { type: "rm_motor_stop", fields: { MOTOR: "0" } },
    show({ type: "math_number", fields: { NUM: 0 } }),
  );

// Reverse: constant power while held.
const reverse = (widget: number): BlockJson =>
  chain(
    button(widget, "ON", motor(0, -1, 50), show({ type: "math_number", fields: { NUM: -50 } })),
  );
// Steering without a position sensor: turn while held (at most STEER_S seconds, to the end
// stop); on release turn back for as long as it turned → wheels back in the middle.
const STEER_S = 0.4;
const steerPower = (): BlockJson => ({ type: "rm_widget_value", fields: { WIDGET: "5" } });
const time = (): BlockJson => ({ type: "rm_time" });
const steerPress = (widget: number, dir: 1 | -1): BlockJson =>
  button(widget, "ON", setVar("vSteer", time()), {
    type: "rm_motor_run_for",
    fields: { MOTOR: "1", DIR: String(dir) },
    inputs: { POWER: blk(steerPower()), SECONDS: num(STEER_S) },
  });
const steerRelease = (widget: number, dir: 1 | -1): BlockJson =>
  button(
    widget,
    "OFF",
    setVar("vSteer", { type: "rm_arith", fields: { OP: "SUB" }, inputs: { A: blk(time()), B: blk(v("vSteer")) } }),
    {
      type: "controls_if",
      inputs: {
        IF0: blk({ type: "logic_compare", fields: { OP: "GT" }, inputs: { A: blk(v("vSteer")), B: num(STEER_S) } }),
        DO0: blk(setVar("vSteer", { type: "math_number", fields: { NUM: STEER_S } })),
      },
    },
    {
      type: "rm_motor_run_for",
      fields: { MOTOR: "1", DIR: String(-dir) },
      inputs: { POWER: blk(steerPower()), SECONDS: blk(v("vSteer")) },
    },
  );

const steerPanel: Panel = {
  cols: 14,
  rows: 6,
  screen: "phone-landscape",
  widgets: [
    { id: 0, type: "button", label: "Gaz", key: "ArrowUp", x: 11, y: 0, w: 3, h: 3 },
    { id: 1, type: "button", label: "Wstecz", key: "ArrowDown", x: 11, y: 3, w: 3, h: 3 },
    { id: 2, type: "button", label: "◀", key: "ArrowLeft", x: 0, y: 2, w: 3, h: 3 },
    { id: 3, type: "button", label: "▶", key: "ArrowRight", x: 3, y: 2, w: 3, h: 3 },
    { id: 4, type: "display", label: "Moc %", x: 7, y: 0, w: 3, h: 1 },
    { id: 5, type: "slider", label: "Skręt", x: 6, y: 5, w: 5, h: 1, min: 20, max: 100, step: 10, value: 60 },
  ],
};

const steerExample: Example = {
  title: "Auto z kierownicą",
  description:
    "M1 – napęd tylnej osi, M2 – skręt przedniej osi. Im dłużej trzymasz „Gaz”, tym szybciej jedzie (20–100 %); „Wstecz” – stała prędkość. Po puszczeniu ◀ ▶ koła wracają na środek (skręt najwyżej 0,4 s – dopasuj do swojego auta). Jeśli coś kręci w złą stronę, zamień „obrót w prawo/lewo”.",
  panel: steerPanel,
  blocks: {
    variables: [
      { name: "moc", id: "vPower" },
      { name: "skręt", id: "vSteer" },
    ],
    blocks: {
      blocks: [
        at(pedal(0, 1), 20, 20),
        at(reverse(1), 20, 600),
        at(button(1, "OFF", { type: "rm_motor_stop", fields: { MOTOR: "0" } }, show({ type: "math_number", fields: { NUM: 0 } })), 20, 770),
        at(steerPress(2, -1), 620, 20),
        at(steerRelease(2, -1), 620, 180),
        at(steerPress(3, 1), 620, 520),
        at(steerRelease(3, 1), 620, 680),
      ],
    },
  },
};

export const EXAMPLES: Example[] = [
  {
    title: "Samochód RC",
    description: "Sterowanie z panelu: strzałki (także na klawiaturze), suwak prędkości, klakson. M1 – lewe koło, M2 – prawe.",
    panel: rcPanel,
    blocks: {
      blocks: {
        blocks: [
          at(button(0, "ON", motorV(0, 1, speed()), motorV(1, 1, speed())), 20, 20),
          at(button(3, "ON", motorV(0, -1, speed()), motorV(1, -1, speed())), 20, 180),
          at(button(1, "ON", motor(0, -1, 40), motor(1, 1, 40)), 20, 340),
          at(button(2, "ON", motor(0, 1, 40), motor(1, -1, 40)), 20, 500),
          at(button(0, "OFF", stopAll()), 640, 20),
          at(button(3, "OFF", stopAll()), 640, 120),
          at(button(1, "OFF", stopAll()), 640, 220),
          at(button(2, "OFF", stopAll()), 640, 320),
          at(button(4, "ON", { type: "rm_sound_play", inputs: { SOUND: num(1) } }), 640, 440),
        ],
      },
    },
  },
  steerExample,
  {
    title: "Useless machine",
    description: "M1, M2 – ramiona, M3 – pokrywa, IR 1/2 – przełączniki, dotyk – ramiona w domu.",
    blocks: { blocks: { blocks: [at(uselessArm(0), 20, 20), at(uselessArm(1), 20, 380)] } },
  },
  {
    title: "Jazda po linii",
    description: "M1 – lewe koło, M2 – prawe, IR 1 – lewy czujnik, IR 2 – prawy.",
    blocks: {
      blocks: {
        blocks: [
          at(
            chain(
              { type: "rm_on_start" },
              {
                type: "rm_forever",
                inputs: {
                  DO: blk({
                    type: "controls_if",
                    extraState: { elseIfCount: 1, hasElse: true },
                    inputs: {
                      IF0: blk(irSees(0)),
                      DO0: blk(chain(motor(0, 1, 20), motor(1, 1, 50))),
                      IF1: blk(irSees(1)),
                      DO1: blk(chain(motor(0, 1, 50), motor(1, 1, 20))),
                      ELSE: blk(chain(motor(0, 1, 50), motor(1, 1, 50))),
                    },
                  }),
                },
              },
            ),
            20,
            20,
          ),
        ],
      },
    },
  },
  {
    title: "Gra na refleks",
    description: "Po losowym czasie robot piszczy – naciśnij czujnik dotyku jak najszybciej.",
    blocks: {
      variables: [
        { name: "start", id: "vStart" },
        { name: "wynik", id: "vScore" },
      ],
      blocks: {
        blocks: [
          at(
            chain(
              { type: "rm_on_start" },
              {
                type: "rm_forever",
                inputs: {
                  DO: blk(
                    chain(
                      { type: "rm_wait", inputs: { SECONDS: blk({ type: "math_random_int", inputs: { FROM: num(1), TO: num(4) } }) } },
                      { type: "rm_sound_play", inputs: { SOUND: num(1) } },
                      { type: "variables_set", fields: { VAR: { id: "vStart" } }, inputs: { VALUE: blk({ type: "rm_time" }) } },
                      { type: "rm_wait_until", inputs: { COND: blk({ type: "rm_touch_pressed" }) } },
                      {
                        type: "variables_set",
                        fields: { VAR: { id: "vScore" } },
                        inputs: {
                          VALUE: blk({
                            type: "rm_arith",
                            fields: { OP: "SUB" },
                            inputs: { A: blk({ type: "rm_time" }), B: blk({ type: "variables_get", fields: { VAR: { id: "vStart" } } }) },
                          }),
                        },
                      },
                      { type: "rm_log", inputs: { VALUE: blk({ type: "variables_get", fields: { VAR: { id: "vScore" } } }) } },
                      { type: "rm_wait_until", inputs: { COND: blk(not({ type: "rm_touch_pressed" })) } },
                    ),
                  ),
                },
              },
            ),
            20,
            20,
          ),
        ],
      },
    },
  },
];
