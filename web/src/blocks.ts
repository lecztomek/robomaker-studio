// Block definitions (Polish labels) and the toolbox. See docs/blocks.md.
// Kept free of Blockly imports so the compiler and tests can share the ids.
import type { Panel, WidgetType } from "./panel/model.ts";
import { EMPTY_PANEL } from "./panel/model.ts";

// Panel widget dropdowns read the current panel through this provider.
let panelProvider: () => Panel = () => EMPTY_PANEL;
export function setPanelProvider(p: () => Panel): void {
  panelProvider = p;
}
const widgets =
  (...types: WidgetType[]) =>
  (): [string, string][] => {
    const ws = panelProvider().widgets.filter((w) => types.includes(w.type));
    return ws.length ? ws.map((w) => [w.label || `#${w.id}`, String(w.id)]) : [["(dodaj w Panelu)", "-1"]];
  };

export const COLORS = {
  events: "#d9a21b",
  motors: "#3b7dd8",
  sensors: "#1f9e89",
  control: "#e07b24",
  numbers: "#5b67a5",
  variables: "#a55b80",
  functions: "#995ba5",
  sound: "#8e5bd8",
  messages: "#c94f6d",
  panel: "#2c9cc4",
};

const IR = [
  ["IR 1", "0"],
  ["IR 2", "1"],
];
const MOTOR = [
  ["M1", "0"],
  ["M2", "1"],
  ["M3", "2"],
];
const DIR = [
  ["↻ obrót w prawo", "1"],
  ["↺ obrót w lewo", "-1"],
];

const hat = (o: object) => ({ nextStatement: null, ...o });
const stmt = (o: object) => ({ previousStatement: null, nextStatement: null, ...o });

export const BLOCK_DEFS = [
  // --- events ---
  hat({ type: "rm_on_start", message0: "kiedy start", colour: COLORS.events }),
  hat({
    type: "rm_on_ir",
    message0: "kiedy %1 %2",
    args0: [
      { type: "field_dropdown", name: "SENSOR", options: IR },
      {
        type: "field_dropdown",
        name: "EDGE",
        options: [
          ["zobaczy coś", "SEES"],
          ["przestanie widzieć", "LOST"],
        ],
      },
    ],
    colour: COLORS.events,
  }),
  hat({
    type: "rm_on_touch",
    message0: "kiedy dotyk %1",
    args0: [
      {
        type: "field_dropdown",
        name: "EDGE",
        options: [
          ["naciśnięty", "PRESSED"],
          ["puszczony", "RELEASED"],
        ],
      },
    ],
    colour: COLORS.events,
  }),
  hat({
    type: "rm_on_message",
    message0: "kiedy dostanę wiadomość %1",
    args0: [{ type: "field_input", name: "MESSAGE", text: "start" }],
    colour: COLORS.events,
  }),

  // --- panel ---
  hat({
    type: "rm_on_button",
    message0: "kiedy %1 %2",
    args0: [
      { type: "field_dropdown", name: "WIDGET", options: widgets("button") },
      {
        type: "field_dropdown",
        name: "EDGE",
        options: [
          ["naciśnięty", "ON"],
          ["puszczony", "OFF"],
        ],
      },
    ],
    colour: COLORS.panel,
  }),
  hat({
    type: "rm_on_toggle",
    message0: "kiedy %1 %2",
    args0: [
      { type: "field_dropdown", name: "WIDGET", options: widgets("toggle") },
      {
        type: "field_dropdown",
        name: "EDGE",
        options: [
          ["zaznaczony", "ON"],
          ["odznaczony", "OFF"],
        ],
      },
    ],
    colour: COLORS.panel,
  }),
  hat({
    type: "rm_on_change",
    message0: "kiedy zmieni się %1",
    args0: [{ type: "field_dropdown", name: "WIDGET", options: widgets("slider", "number") }],
    colour: COLORS.panel,
  }),
  {
    type: "rm_widget_on",
    message0: "%1 włączony",
    args0: [{ type: "field_dropdown", name: "WIDGET", options: widgets("button", "toggle") }],
    output: "Boolean",
    colour: COLORS.panel,
    tooltip: "Przycisk jest wciśnięty albo przełącznik zaznaczony",
  },
  {
    type: "rm_widget_value",
    message0: "wartość %1",
    args0: [{ type: "field_dropdown", name: "WIDGET", options: widgets("slider", "number") }],
    output: "Number",
    colour: COLORS.panel,
  },
  stmt({
    type: "rm_lamp",
    message0: "lampka %1 %2",
    args0: [
      { type: "field_dropdown", name: "WIDGET", options: widgets("lamp") },
      {
        type: "field_dropdown",
        name: "STATE",
        options: [
          ["zapal", "1"],
          ["zgaś", "0"],
        ],
      },
    ],
    colour: COLORS.panel,
  }),
  stmt({
    type: "rm_lamp_set",
    message0: "lampka %1 świeci, gdy %2",
    args0: [
      { type: "field_dropdown", name: "WIDGET", options: widgets("lamp") },
      { type: "input_value", name: "COND", check: "Boolean" },
    ],
    colour: COLORS.panel,
  }),
  stmt({
    type: "rm_display",
    message0: "pokaż %1 na %2",
    args0: [
      { type: "input_value", name: "VALUE" },
      { type: "field_dropdown", name: "WIDGET", options: widgets("display") },
    ],
    inputsInline: true,
    colour: COLORS.panel,
  }),

  // --- motors ---
  stmt({
    type: "rm_motor_run",
    message0: "silnik %1 %2 %3 %%",
    args0: [
      { type: "field_dropdown", name: "MOTOR", options: MOTOR },
      { type: "field_dropdown", name: "DIR", options: DIR },
      { type: "input_value", name: "POWER", check: "Number" },
    ],
    inputsInline: true,
    colour: COLORS.motors,
    tooltip: "Włącza silnik i od razu przechodzi dalej.",
  }),
  stmt({
    type: "rm_motor_run_for",
    message0: "silnik %1 %2 %3 %% przez %4 s",
    args0: [
      { type: "field_dropdown", name: "MOTOR", options: MOTOR },
      { type: "field_dropdown", name: "DIR", options: DIR },
      { type: "input_value", name: "POWER", check: "Number" },
      { type: "input_value", name: "SECONDS", check: "Number" },
    ],
    inputsInline: true,
    colour: COLORS.motors,
    tooltip: "Kręci silnikiem przez podany czas i czeka, aż skończy.",
  }),
  stmt({
    type: "rm_motor_run_until",
    message0: "silnik %1 %2 %3 %% aż %4",
    args0: [
      { type: "field_dropdown", name: "MOTOR", options: MOTOR },
      { type: "field_dropdown", name: "DIR", options: DIR },
      { type: "input_value", name: "POWER", check: "Number" },
      { type: "input_value", name: "COND", check: "Boolean" },
    ],
    inputsInline: true,
    colour: COLORS.motors,
    tooltip: "Kręci silnikiem aż warunek będzie spełniony (najwyżej kilka sekund), potem go zatrzymuje.",
  }),
  stmt({
    type: "rm_motor_stop",
    message0: "zatrzymaj %1",
    args0: [{ type: "field_dropdown", name: "MOTOR", options: [...MOTOR, ["wszystkie", "ALL"]] }],
    colour: COLORS.motors,
  }),

  // --- sensors ---
  {
    type: "rm_ir_sees",
    message0: "%1 widzi coś",
    args0: [{ type: "field_dropdown", name: "SENSOR", options: IR }],
    output: "Boolean",
    colour: COLORS.sensors,
  },
  {
    type: "rm_ir_brightness",
    message0: "jasność %1",
    args0: [{ type: "field_dropdown", name: "SENSOR", options: IR }],
    output: "Number",
    colour: COLORS.sensors,
    tooltip: "0 = nic nie widzi, 100 = widzi wyraźnie",
  },
  { type: "rm_touch_pressed", message0: "dotyk naciśnięty", output: "Boolean", colour: COLORS.sensors },
  { type: "rm_time", message0: "czas (s)", output: "Number", colour: COLORS.sensors, tooltip: "Sekundy od startu programu" },

  // --- control ---
  stmt({
    type: "rm_wait",
    message0: "czekaj %1 s",
    args0: [{ type: "input_value", name: "SECONDS", check: "Number" }],
    inputsInline: true,
    colour: COLORS.control,
  }),
  stmt({
    type: "rm_wait_until",
    message0: "czekaj aż %1",
    args0: [{ type: "input_value", name: "COND", check: "Boolean" }],
    colour: COLORS.control,
  }),
  {
    type: "rm_forever",
    message0: "powtarzaj zawsze %1 %2",
    args0: [{ type: "input_dummy" }, { type: "input_statement", name: "DO" }],
    previousStatement: null,
    colour: COLORS.control,
  },
  { type: "rm_stop_program", message0: "zatrzymaj program", previousStatement: null, colour: COLORS.control },

  // --- numbers ---
  {
    type: "rm_arith",
    message0: "%1 %2 %3",
    args0: [
      { type: "input_value", name: "A", check: "Number" },
      {
        type: "field_dropdown",
        name: "OP",
        options: [
          ["+", "ADD"],
          ["−", "SUB"],
          ["×", "MUL"],
          ["÷", "DIV"],
        ],
      },
      { type: "input_value", name: "B", check: "Number" },
    ],
    inputsInline: true,
    output: "Number",
    colour: COLORS.numbers,
  },

  // --- sound ---
  stmt({
    type: "rm_sound_play",
    message0: "zagraj dźwięk %1",
    args0: [{ type: "input_value", name: "SOUND", check: "Number" }],
    inputsInline: true,
    colour: COLORS.sound,
  }),
  stmt({ type: "rm_sound_stop", message0: "zatrzymaj dźwięk", colour: COLORS.sound }),

  // --- messages and debugging ---
  stmt({
    type: "rm_broadcast",
    message0: "wyślij wiadomość %1",
    args0: [{ type: "field_input", name: "MESSAGE", text: "start" }],
    colour: COLORS.messages,
  }),
  stmt({
    type: "rm_log",
    message0: "pokaż w konsoli %1",
    args0: [{ type: "input_value", name: "VALUE" }],
    inputsInline: true,
    colour: COLORS.messages,
  }),
];

const num = (n: number) => ({ shadow: { type: "math_number", fields: { NUM: n } } });

export const TOOLBOX = {
  kind: "categoryToolbox",
  contents: [
    {
      kind: "category",
      name: "Zdarzenia",
      colour: COLORS.events,
      contents: [
        { kind: "block", type: "rm_on_start" },
        { kind: "block", type: "rm_on_ir" },
        { kind: "block", type: "rm_on_touch" },
        { kind: "block", type: "rm_on_message" },
      ],
    },
    {
      kind: "category",
      name: "Panel",
      colour: COLORS.panel,
      contents: [
        { kind: "block", type: "rm_on_button" },
        { kind: "block", type: "rm_on_toggle" },
        { kind: "block", type: "rm_on_change" },
        { kind: "block", type: "rm_widget_on" },
        { kind: "block", type: "rm_widget_value" },
        { kind: "block", type: "rm_lamp" },
        { kind: "block", type: "rm_lamp_set", inputs: { COND: { block: { type: "rm_touch_pressed" } } } },
        { kind: "block", type: "rm_display", inputs: { VALUE: num(0) } },
      ],
    },
    {
      kind: "category",
      name: "Silniki",
      colour: COLORS.motors,
      contents: [
        { kind: "block", type: "rm_motor_run", inputs: { POWER: num(50) } },
        { kind: "block", type: "rm_motor_run_for", inputs: { POWER: num(50), SECONDS: num(1) } },
        {
          kind: "block",
          type: "rm_motor_run_until",
          inputs: { POWER: num(50), COND: { block: { type: "rm_touch_pressed" } } },
        },
        { kind: "block", type: "rm_motor_stop" },
      ],
    },
    {
      kind: "category",
      name: "Czujniki",
      colour: COLORS.sensors,
      contents: [
        { kind: "block", type: "rm_ir_sees" },
        { kind: "block", type: "rm_ir_brightness" },
        { kind: "block", type: "rm_touch_pressed" },
        { kind: "block", type: "rm_time" },
      ],
    },
    {
      kind: "category",
      name: "Sterowanie",
      colour: COLORS.control,
      contents: [
        { kind: "block", type: "rm_wait", inputs: { SECONDS: num(1) } },
        { kind: "block", type: "rm_wait_until" },
        { kind: "block", type: "controls_repeat_ext", inputs: { TIMES: num(10) } },
        { kind: "block", type: "rm_forever" },
        { kind: "block", type: "controls_whileUntil", fields: { MODE: "UNTIL" } },
        { kind: "block", type: "controls_if" },
        { kind: "block", type: "controls_if", extraState: { hasElse: true } },
        { kind: "block", type: "rm_stop_program" },
      ],
    },
    {
      kind: "category",
      name: "Liczby i logika",
      colour: COLORS.numbers,
      contents: [
        { kind: "block", type: "math_number" },
        { kind: "block", type: "rm_arith", inputs: { A: num(1), B: num(1) } },
        { kind: "block", type: "math_modulo", inputs: { DIVIDEND: num(10), DIVISOR: num(3) } },
        { kind: "block", type: "math_random_int", inputs: { FROM: num(1), TO: num(6) } },
        { kind: "block", type: "math_round", inputs: { NUM: num(3.5) } },
        { kind: "block", type: "logic_compare", inputs: { A: num(0), B: num(0) } },
        { kind: "block", type: "logic_operation" },
        { kind: "block", type: "logic_negate" },
        { kind: "block", type: "logic_boolean" },
      ],
    },
    { kind: "category", name: "Zmienne", colour: COLORS.variables, custom: "VARIABLE" },
    { kind: "category", name: "Moje bloczki", colour: COLORS.functions, custom: "PROCEDURE" },
    {
      kind: "category",
      name: "Dźwięk",
      colour: COLORS.sound,
      contents: [
        { kind: "block", type: "rm_sound_play", inputs: { SOUND: num(1) } },
        { kind: "block", type: "rm_sound_stop" },
      ],
    },
    {
      kind: "category",
      name: "Wiadomości",
      colour: COLORS.messages,
      contents: [
        { kind: "block", type: "rm_broadcast" },
        { kind: "block", type: "rm_log", inputs: { VALUE: num(0) } },
      ],
    },
  ],
};
