// Deterministic scenario runner shared by the TS tests and the C++ parity
// tests. The C++ runner (firmware/test/native) must produce the same trace.
//
// Scenario format (one command per line, '#' comments):
//   program <path.rasm>     source, relative to the scenario file
//   seed <n>                random seed (default 1)
//   step <ms>               tick interval (default 1)
//   until <ms>              last tick time
//   at <ms> ir <sensor> <on> <off>
//   at <ms> touch <controller> <0|1>
//   at <ms> panel <widget> <value>     sets the value and fires the panel event
//
// Run: start(0), tick(0); then for t = step, 2*step .. until: apply the
// actions for t in file order, tick(t).
//
// Trace: one line per host native call: "<t> <name> <args as f32 hex> = <ret>"
// then "state <state> <error>" and "globals <f32 hex...>".
import { NATIVES } from "./spec.ts";
import type { Program } from "./format.ts";
import { RoboVM } from "./vm.ts";
import type { Host } from "./vm.ts";

export interface Action {
  at: number;
  kind: "ir" | "touch" | "panel";
  args: number[];
}

export interface Scenario {
  program: string;
  seed: number;
  step: number;
  until: number;
  actions: Action[];
}

export function parseScenario(text: string): Scenario {
  const s: Scenario = { program: "", seed: 1, step: 1, until: 0, actions: [] };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const [cmd, ...a] = line.split(/\s+/);
    if (cmd === "program") s.program = a[0];
    else if (cmd === "seed") s.seed = Number(a[0]);
    else if (cmd === "step") s.step = Number(a[0]);
    else if (cmd === "until") s.until = Number(a[0]);
    else if (cmd === "at") s.actions.push({ at: Number(a[0]), kind: a[1] as Action["kind"], args: a.slice(2).map(Number) });
    else throw new Error(`bad scenario line: ${raw}`);
  }
  return s;
}

const f32 = new DataView(new ArrayBuffer(4));
export function f32hex(v: number): string {
  f32.setFloat32(0, v);
  return f32.getUint32(0).toString(16).padStart(8, "0");
}

class TraceHost implements Host {
  t = 0;
  irOn = [0, 0, 0, 0, 0, 0, 0, 0];
  irOff = [0, 0, 0, 0, 0, 0, 0, 0];
  touch = [0, 0, 0, 0];
  panel = new Map<number, number>();
  out: string[] = [];

  call(native: number, args: number[]): number {
    const n = NATIVES[native];
    const i = Math.floor(args[0] ?? 0);
    let r = 0;
    switch (n.name) {
      case "ir.intensity":
        r = (this.irOn[i] ?? 0) - (this.irOff[i] ?? 0);
        break;
      case "ir.raw":
        r = this.irOn[i] ?? 0;
        break;
      case "ir.ambient":
        r = this.irOff[i] ?? 0;
        break;
      case "touch.pressed":
        r = this.touch[i] ?? 0;
        break;
      case "panel.get":
        r = this.panel.get(i) ?? 0;
        break;
      case "panel.set":
        this.panel.set(i, args[1]);
        break;
    }
    this.out.push(`${this.t} ${n.name}${args.map((a) => " " + f32hex(a)).join("")} = ${f32hex(r)}`);
    return r;
  }

  onStop(): void {
    this.out.push(`${this.t} stop`);
  }
}

export function runScenario(program: Program, s: Scenario): string {
  const host = new TraceHost();
  const vm = new RoboVM(program, host, s.seed);
  vm.start(0);
  vm.tick(0);
  for (let t = s.step; t <= s.until; t += s.step) {
    host.t = t;
    for (const a of s.actions) {
      if (a.at !== t) continue;
      if (a.kind === "ir") {
        host.irOn[a.args[0]] = a.args[1];
        host.irOff[a.args[0]] = a.args[2];
      } else if (a.kind === "touch") host.touch[a.args[0]] = a.args[1];
      else if (a.kind === "panel") {
        host.panel.set(a.args[0], Math.fround(a.args[1]));
        vm.emit(1, a.args[0], a.args[1]);
      }
    }
    vm.tick(t);
  }
  host.out.push(`state ${vm.state} ${vm.error?.name ?? "-"}`);
  host.out.push(`globals${Array.from(vm.globals, (g) => " " + f32hex(g)).join("")}`);
  return host.out.join("\n") + "\n";
}
