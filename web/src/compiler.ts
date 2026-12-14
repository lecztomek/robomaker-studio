// Blocks (Blockly serialization JSON) -> RoboVM assembly -> program.
// Works on plain JSON, so it runs in the browser and in Node tests.
import { assemble } from "../../shared/robovm/src/assembler.ts";
import type { AssembleResult } from "../../shared/robovm/src/assembler.ts";
import type { ProjectSettings } from "./settings.ts";
import type { Panel, WidgetType } from "./panel/model.ts";
import { EMPTY_PANEL } from "./panel/model.ts";
import { irThreshold } from "./settings.ts";

export interface BlockJson {
  type: string;
  id?: string;
  fields?: Record<string, unknown>;
  inputs?: Record<string, { block?: BlockJson; shadow?: BlockJson }>;
  next?: { block?: BlockJson };
  extraState?: unknown;
  enabled?: boolean;
}

export interface WorkspaceJson {
  blocks?: { blocks?: BlockJson[] };
  variables?: { name: string; id: string }[];
}

export interface CompileResult {
  asm: string;
  result: AssembleResult | null;
  errors: string[];
  warnings: string[];
}

class CompileError extends Error {}

// Hidden polling period for sensor events, ms.
const WATCH_MS = 10;

const field = (b: BlockJson, name: string): string => {
  const v = b.fields?.[name];
  if (v && typeof v === "object" && "id" in (v as object)) return String((v as { id: string }).id);
  return String(v ?? "");
};
const input = (b: BlockJson, name: string): BlockJson | undefined => b.inputs?.[name]?.block ?? b.inputs?.[name]?.shadow;
const fmt = (n: number) => (Number.isFinite(n) ? String(n) : "0");

interface FnCtx {
  params: Map<string, string>; // variable id -> local name
  temps: number;
  isFunction: boolean; // "Moje bloczki" (RET) vs event handler (HALT)
}

export function compile(ws: WorkspaceJson, settings: ProjectSettings, panel: Panel = EMPTY_PANEL): CompileResult {
  const warnings: string[] = [];
  const out: string[] = [];
  const globals = new Map<string, string>(); // variable id -> global name
  (ws.variables ?? []).forEach((v, i) => globals.set(v.id, `v${i}`));
  const messages = new Map<string, string>(); // user message name -> asm name
  const procs = new Map<string, { asm: string; params: string[] }>(); // proc name -> info
  let labelNo = 0;
  const label = (p: string) => `${p}${labelNo++}`;

  const msg = (name: string) => {
    if (!messages.has(name)) messages.set(name, `m${messages.size}`);
    return messages.get(name)!;
  };

  const top = (ws.blocks?.blocks ?? []).filter((b) => b.enabled !== false);

  // Panel widget referenced by a block; must exist and have the right type.
  const widget = (b: BlockJson, ...types: WidgetType[]): number => {
    const id = Number(field(b, "WIDGET"));
    const w = panel.widgets.find((x) => x.id === id);
    if (!w) throw new CompileError("Wybierz element panelu w bloczku (może został usunięty z Panelu?).");
    if (!types.includes(w.type)) throw new CompileError(`„${w.label}” to inny rodzaj elementu panelu.`);
    return id;
  };

  // Pass 1: procedure signatures.
  for (const b of top) {
    if (b.type !== "procedures_defnoreturn" && b.type !== "procedures_defreturn") continue;
    const name = field(b, "NAME");
    const params = ((b.extraState as { params?: { id: string }[] })?.params ?? []).map((p) => p.id);
    procs.set(name, { asm: `f${procs.size}`, params });
  }

  // --- code generation ---
  let body: string[] = [];
  let ctx: FnCtx = { params: new Map(), temps: 0, isFunction: false };
  const emit = (...lines: string[]) => body.push(...lines.map((l) => (l.endsWith(":") ? l : "    " + l)));
  const temp = () => `t${ctx.temps++}`;
  const varName = (id: string) => {
    const p = ctx.params.get(id);
    if (p) return p;
    const g = globals.get(id);
    if (!g) throw new CompileError("Nieznana zmienna.");
    return g;
  };

  const expr = (b: BlockJson | undefined, fallback = 0): void => {
    if (!b) {
      emit(`push ${fallback}`);
      return;
    }
    switch (b.type) {
      case "math_number":
        emit(`push ${fmt(Number(field(b, "NUM")))}`);
        return;
      case "logic_boolean":
        emit(`push ${field(b, "BOOL") === "TRUE" ? 1 : 0}`);
        return;
      case "rm_arith":
        expr(input(b, "A"));
        expr(input(b, "B"));
        emit(({ ADD: "add", SUB: "sub", MUL: "mul", DIV: "div" } as Record<string, string>)[field(b, "OP")] ?? "add");
        return;
      case "math_arithmetic": {
        const op = ({ ADD: "add", MINUS: "sub", MULTIPLY: "mul", DIVIDE: "div" } as Record<string, string>)[field(b, "OP")];
        if (!op) throw new CompileError("Potęgowanie nie jest dostępne.");
        expr(input(b, "A"));
        expr(input(b, "B"));
        emit(op);
        return;
      }
      case "math_modulo":
        expr(input(b, "DIVIDEND"));
        expr(input(b, "DIVISOR"), 1);
        emit("mod");
        return;
      case "math_random_int":
        expr(input(b, "FROM"));
        expr(input(b, "TO"));
        emit("native math.random");
        return;
      case "math_round": {
        const op = field(b, "OP");
        if (op === "ROUNDUP") {
          expr(input(b, "NUM"));
          emit("neg", "native math.floor", "neg");
        } else {
          expr(input(b, "NUM"));
          emit(op === "ROUNDDOWN" ? "native math.floor" : "native math.round");
        }
        return;
      }
      case "logic_compare":
        expr(input(b, "A"));
        expr(input(b, "B"));
        emit(({ EQ: "eq", NEQ: "ne", LT: "lt", LTE: "le", GT: "gt", GTE: "ge" } as Record<string, string>)[field(b, "OP")] ?? "eq");
        return;
      case "logic_operation":
        expr(input(b, "A"));
        expr(input(b, "B"));
        emit(field(b, "OP") === "OR" ? "or" : "and");
        return;
      case "logic_negate":
        expr(input(b, "BOOL"));
        emit("not");
        return;
      case "variables_get":
        emit(`load ${varName(field(b, "VAR"))}`);
        return;
      case "procedures_callreturn":
        call(b);
        return;
      case "rm_ir_sees": {
        const s = Number(field(b, "SENSOR"));
        emit(`push ${s}`, "native ir.intensity", `push ${fmt(irThreshold(settings.ir[s]))}`, "gt");
        return;
      }
      case "rm_ir_brightness": {
        const s = Number(field(b, "SENSOR"));
        const { dark, light } = settings.ir[s];
        const range = light - dark || 1;
        emit(`push ${s}`, "native ir.intensity", `push ${fmt(dark)}`, "sub", `push ${fmt(100 / range)}`, "mul");
        emit("push 0", "native math.max", "push 100", "native math.min");
        return;
      }
      case "rm_touch_pressed":
        emit("push 0", "native touch.pressed");
        return;
      case "rm_widget_on":
        emit(`push ${widget(b, "button", "toggle")}`, "native panel.get", "push 0", "ne");
        return;
      case "rm_widget_value":
        emit(`push ${widget(b, "slider", "number")}`, "native panel.get");
        return;
      case "rm_time":
        emit("native time.ms", "push 1000", "div");
        return;
      default:
        throw new CompileError(`Bloczek „${b.type}” nie może być tu użyty.`);
    }
  };

  // Seconds -> milliseconds on the stack; folded when the input is a number.
  const millis = (b: BlockJson | undefined, fallback: number) => {
    if (!b) emit(`push ${fmt(fallback * 1000)}`);
    else if (b.type === "math_number") emit(`push ${fmt(Math.round(Number(field(b, "NUM")) * 1000))}`);
    else {
      expr(b);
      emit("push 1000", "mul");
    }
  };

  const call = (b: BlockJson) => {
    const name = (b.extraState as { name?: string })?.name ?? "";
    const p = procs.get(name);
    if (!p) throw new CompileError(`Brak definicji bloczka „${name}”.`);
    p.params.forEach((_, i) => expr(input(b, `ARG${i}`)));
    emit(`call ${p.asm}`);
  };

  const motorPower = (b: BlockJson) => {
    expr(input(b, "POWER"), 50);
    if (field(b, "DIR") === "-1") emit("neg");
  };

  const stmts = (b: BlockJson | undefined): void => {
    for (let cur = b; cur; cur = cur.next?.block) {
      if (cur.enabled === false) continue;
      stmt(cur);
    }
  };

  const stmt = (b: BlockJson): void => {
    switch (b.type) {
      case "rm_motor_run":
        emit(`push ${field(b, "MOTOR")}`);
        motorPower(b);
        emit("native motor.run");
        return;
      case "rm_motor_run_for": {
        const t = temp();
        millis(input(b, "SECONDS"), 1);
        emit(`store ${t}`, `push ${field(b, "MOTOR")}`);
        motorPower(b);
        emit(`load ${t}`, "native motor.runFor", `load ${t}`, "wait");
        return;
      }
      case "rm_motor_run_until": {
        const t0 = temp();
        const loop = label("until");
        const done = label("done");
        const m = field(b, "MOTOR");
        emit(`push ${m}`);
        motorPower(b);
        emit("native motor.run", "native time.ms", `store ${t0}`);
        emit(`${loop}:`);
        expr(input(b, "COND"), 1);
        emit(`jnz ${done}`, "native time.ms", `load ${t0}`, "sub", `push ${fmt(settings.untilTimeoutS * 1000)}`, "gt", `jnz ${done}`);
        emit("yield", `jmp ${loop}`, `${done}:`, `push ${m}`, "native motor.stop");
        return;
      }
      case "rm_motor_stop": {
        const m = field(b, "MOTOR");
        if (m === "ALL") emit("native motor.stopAll");
        else emit(`push ${m}`, "native motor.stop");
        return;
      }
      case "rm_wait":
        millis(input(b, "SECONDS"), 1);
        emit("wait");
        return;
      case "rm_wait_until": {
        const loop = label("wait");
        const done = label("done");
        emit(`${loop}:`);
        expr(input(b, "COND"), 1);
        emit(`jnz ${done}`, "yield", `jmp ${loop}`, `${done}:`);
        return;
      }
      case "rm_forever": {
        const loop = label("forever");
        emit(`${loop}:`);
        stmts(input(b, "DO"));
        emit("yield", `jmp ${loop}`);
        return;
      }
      case "controls_repeat_ext": {
        const t = temp();
        const loop = label("repeat");
        const done = label("done");
        expr(input(b, "TIMES"), 10);
        emit(`store ${t}`, `${loop}:`, `load ${t}`, "push 0", "gt", `jz ${done}`);
        stmts(input(b, "DO"));
        emit(`load ${t}`, "push 1", "sub", `store ${t}`, "yield", `jmp ${loop}`, `${done}:`);
        return;
      }
      case "controls_whileUntil": {
        const loop = label("while");
        const done = label("done");
        emit(`${loop}:`);
        expr(input(b, "BOOL"));
        emit(`${field(b, "MODE") === "UNTIL" ? "jnz" : "jz"} ${done}`);
        stmts(input(b, "DO"));
        emit("yield", `jmp ${loop}`, `${done}:`);
        return;
      }
      case "controls_if": {
        const st = (b.extraState ?? {}) as { elseIfCount?: number; hasElse?: boolean };
        const end = label("endif");
        const n = 1 + (st.elseIfCount ?? 0);
        for (let i = 0; i < n; i++) {
          const next = label("else");
          expr(input(b, `IF${i}`));
          emit(`jz ${next}`);
          stmts(input(b, `DO${i}`));
          emit(`jmp ${end}`, `${next}:`);
        }
        if (st.hasElse) stmts(input(b, "ELSE"));
        emit(`${end}:`);
        return;
      }
      case "rm_stop_program":
        emit("stop_all");
        return;
      case "variables_set":
        expr(input(b, "VALUE"));
        emit(`store ${varName(field(b, "VAR"))}`);
        return;
      case "math_change": {
        const v = varName(field(b, "VAR"));
        emit(`load ${v}`);
        expr(input(b, "DELTA"), 1);
        emit("add", `store ${v}`);
        return;
      }
      case "procedures_callnoreturn":
        call(b);
        emit("pop");
        return;
      case "procedures_ifreturn": {
        if (!ctx.isFunction) throw new CompileError("„jeśli zwróć” może być tylko w Moich bloczkach.");
        const skip = label("noret");
        expr(input(b, "CONDITION"));
        emit(`jz ${skip}`);
        expr(input(b, "VALUE"));
        emit("ret", `${skip}:`);
        return;
      }
      case "rm_sound_play":
        emit("push 0");
        expr(input(b, "SOUND"), 1);
        emit("push 0", "native sound.play");
        return;
      case "rm_sound_stop":
        emit("push 0", "native sound.stop");
        return;
      case "rm_broadcast":
        emit(`broadcast ${msg(field(b, "MESSAGE"))}`);
        return;
      case "rm_log":
        expr(input(b, "VALUE"));
        emit("native log.value");
        return;
      case "rm_lamp":
        emit(`push ${widget(b, "lamp")}`, `push ${field(b, "STATE") === "1" ? 1 : 0}`, "native panel.set");
        return;
      case "rm_lamp_set":
        emit(`push ${widget(b, "lamp")}`);
        expr(input(b, "COND"));
        emit("native panel.set");
        return;
      case "rm_display":
        emit(`push ${widget(b, "display")}`);
        expr(input(b, "VALUE"));
        emit("native panel.set");
        return;
      default:
        throw new CompileError(`Bloczek „${b.type}” nie może być tu użyty.`);
    }
  };

  const fn = (name: string, args: string[], gen: () => void, isFunction: boolean, params = new Map<string, string>()) => {
    body = [];
    ctx = { params, temps: 0, isFunction };
    gen();
    const locals = Array.from({ length: ctx.temps }, (_, i) => `t${i}`);
    out.push(`.func ${name}${args.length ? " " + args.join(" ") : ""}`);
    if (locals.length) out.push(`.local ${locals.join(" ")}`);
    out.push(...body, ".end", "");
  };

  const handlers: string[] = [];
  const watches: { cond: (b?: undefined) => void; rising: boolean; message: string }[] = [];
  const errors: string[] = [];
  let handlerNo = 0;
  // Button / toggle edges: widget -> messages to send on 1 / on 0.
  const edges = new Map<number, { on: string[]; off: string[] }>();
  const eventHandler = (b: BlockJson) => {
    const name = `h${handlerNo++}`;
    fn(name, [], () => {
      stmts(b.next?.block);
      emit("halt");
    }, false);
    return name;
  };

  for (const b of top) {
    try {
      switch (b.type) {
        case "rm_on_start": {
          const name = `h${handlerNo++}`;
          fn(name, [], () => {
            stmts(b.next?.block);
            emit("halt");
          }, false);
          handlers.push(`.on start ${name}`);
          break;
        }
        case "rm_on_message": {
          const name = `h${handlerNo++}`;
          fn(name, [], () => {
            stmts(b.next?.block);
            emit("halt");
          }, false);
          handlers.push(`.on message ${msg(field(b, "MESSAGE"))} ${name}`);
          break;
        }
        case "rm_on_ir":
        case "rm_on_touch": {
          const name = `h${handlerNo++}`;
          const message = `_w${watches.length}`;
          fn(name, [], () => {
            stmts(b.next?.block);
            emit("halt");
          }, false);
          handlers.push(`.on message ${message} ${name}`);
          const isIr = b.type === "rm_on_ir";
          const s = Number(field(b, "SENSOR") || 0);
          const rising = isIr ? field(b, "EDGE") === "SEES" : field(b, "EDGE") === "PRESSED";
          watches.push({
            cond: () =>
              isIr
                ? emit(`push ${s}`, "native ir.intensity", `push ${fmt(irThreshold(settings.ir[s]))}`, "gt")
                : emit("push 0", "native touch.pressed"),
            rising,
            message,
          });
          break;
        }
        case "rm_on_button":
        case "rm_on_toggle": {
          const id = widget(b, b.type === "rm_on_button" ? "button" : "toggle");
          const message = `_p${id}_${field(b, "EDGE") === "ON" ? "on" : "off"}_${handlerNo}`;
          const name = eventHandler(b);
          handlers.push(`.on message ${message} ${name}`);
          if (!edges.has(id)) edges.set(id, { on: [], off: [] });
          edges.get(id)![field(b, "EDGE") === "ON" ? "on" : "off"].push(message);
          messages.set(message, message);
          break;
        }
        case "rm_on_change": {
          const id = widget(b, "slider", "number");
          handlers.push(`.on panel ${id} ${eventHandler(b)}`);
          break;
        }
        case "procedures_defnoreturn":
        case "procedures_defreturn": {
          const p = procs.get(field(b, "NAME"))!;
          const params = new Map(p.params.map((id, i) => [id, `a${i}`]));
          fn(
            p.asm,
            p.params.map((_, i) => `a${i}`),
            () => {
              stmts(input(b, "STACK"));
              if (b.type === "procedures_defreturn") expr(input(b, "RETURN"));
              else emit("push 0");
              emit("ret");
            },
            true,
            params,
          );
          break;
        }
        default:
          // Loose blocks outside an event do nothing (like in Scratch).
          if (b.type !== "procedures_defnoreturn") warnings.push("Bloczki poza zdarzeniem są pomijane.");
      }
    } catch (e) {
      if (e instanceof CompileError) errors.push(e.message);
      else throw e;
    }
  }

  // A tiny dispatcher per button / toggle turns its value into press / release
  // messages, so a release never interrupts a running "pressed" script.
  for (const [id, e] of edges) {
    fn(`p${id}`, ["value"], () => {
      emit("load value", "jz off");
      for (const m of e.on) emit(`broadcast ${m}`);
      emit("halt", "off:");
      for (const m of e.off) emit(`broadcast ${m}`);
      emit("halt");
    }, false);
    handlers.push(`.on panel ${id} p${id}`);
  }

  // One watcher thread for all sensor events: fires the handler on the edge.
  if (watches.length) {
    fn("watch", [], () => {
      const prev = watches.map(() => temp());
      watches.forEach((w, i) => {
        // "sees"/"pressed" fires also when already true at start; "lost" only on a change.
        if (w.rising) emit("push 0", `store ${prev[i]}`);
        else {
          w.cond();
          emit(`store ${prev[i]}`);
        }
      });
      emit("loop:");
      watches.forEach((w, i) => {
        const cur = temp();
        const skip = label("noedge");
        w.cond();
        emit(`store ${cur}`);
        if (w.rising) emit(`load ${cur}`, `load ${prev[i]}`, "not", "and");
        else emit(`load ${cur}`, "not", `load ${prev[i]}`, "and");
        emit(`jz ${skip}`, `broadcast ${w.message}`, `${skip}:`, `load ${cur}`, `store ${prev[i]}`);
      });
      emit(`push ${WATCH_MS}`, "wait", "jmp loop");
    }, false);
    handlers.push(".on start watch");
  }

  const header: string[] = ["; generated by RoboMaker Studio"];
  if (globals.size) header.push(`.global ${[...globals.values()].join(" ")}`);
  const allMessages = [...messages.values(), ...watches.map((w) => w.message)];
  if (allMessages.length) header.push(`.message ${allMessages.join(" ")}`);
  const asm = [...header, "", ...out, ...handlers, ""].join("\n");

  if (errors.length) return { asm, result: null, errors, warnings };
  if (!handlers.length) return { asm, result: null, errors: ["Dodaj bloczek z Zdarzeń, np. „kiedy start”."], warnings };
  try {
    return { asm, result: assemble(asm), errors, warnings };
  } catch (e) {
    return { asm, result: null, errors: [`Błąd kompilacji: ${(e as Error).message}`], warnings };
  }
}
