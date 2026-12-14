// Simulated robot host for the browser simulator and tests.
import type { Host } from "./vm.ts";
import { RoboVM } from "./vm.ts";
import { NATIVES } from "./spec.ts";

export interface HostCall {
  t: number;
  name: string;
  args: number[];
}

export class SimHost implements Host {
  now = 0;
  readonly calls: HostCall[] = [];
  readonly log: string[] = [];
  irOn = [0, 0];
  irOff = [0, 0];
  touch = [false];
  readonly panel = new Map<number, number>();
  readonly motorPower = [0, 0, 0];
  readonly motorUntil = [Infinity, Infinity, Infinity]; // end of a motor.runFor
  stopped = 0;
  strings: string[] = [];

  call(native: number, args: number[]): number | void {
    const n = NATIVES[native];
    this.calls.push({ t: this.now, name: n.name, args });
    switch (n.name) {
      case "motor.run":
      case "motor.runFor":
        this.motorPower[args[0]] = Math.max(-100, Math.min(100, args[1]));
        this.motorUntil[args[0]] = n.name === "motor.runFor" ? this.now + args[2] : Infinity;
        return;
      case "motor.stop":
        this.motorPower[args[0]] = 0;
        return;
      case "motor.stopAll":
        this.motorPower.fill(0);
        return;
      case "ir.intensity":
        return (this.irOn[args[0]] ?? 0) - (this.irOff[args[0]] ?? 0);
      case "ir.raw":
        return this.irOn[args[0]] ?? 0;
      case "ir.ambient":
        return this.irOff[args[0]] ?? 0;
      case "touch.pressed":
        return this.touch[args[0]] ? 1 : 0;
      case "panel.set":
        this.panel.set(args[0], args[1]);
        return;
      case "panel.get":
        return this.panel.get(args[0]) ?? 0;
      case "log.value":
        this.log.push(String(args[0]));
        return;
      case "log.text":
        this.log.push(this.strings[args[0]] ?? "");
        return;
    }
  }

  onStop(): void {
    this.stopped++;
    this.motorPower.fill(0);
  }

  // Effective motor power now (a motor.runFor has ended by itself).
  power(motor: number): number {
    return this.now < this.motorUntil[motor] ? this.motorPower[motor] : 0;
  }

  callsOf(name: string): HostCall[] {
    return this.calls.filter((c) => c.name === name);
  }
}

// Advance simulated time in fixed steps, calling vm.tick each step.
export function advance(vm: RoboVM, host: SimHost, ms: number, step = 1): void {
  const end = host.now + ms;
  while (host.now < end) {
    host.now += step;
    vm.tick(host.now);
  }
}

// Panel widget change as the ESP would deliver it: store value, fire event.
export function panelInput(vm: RoboVM, host: SimHost, widget: number, value: number): void {
  host.panel.set(widget, value);
  vm.emit(1, widget, value);
}
