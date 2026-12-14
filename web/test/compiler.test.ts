import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "../src/compiler.ts";
import type { WorkspaceJson } from "../src/compiler.ts";
import { EXAMPLES } from "../src/examples.ts";
import { DEFAULT_SETTINGS } from "../src/settings.ts";
import { RoboVM } from "../../shared/robovm/src/vm.ts";
import { SimHost } from "../../shared/robovm/src/sim.ts";

function run(ws: WorkspaceJson) {
  const c = compile(ws, DEFAULT_SETTINGS);
  assert.deepEqual(c.errors, [], c.asm);
  const host = new SimHost();
  const vm = new RoboVM(c.result!.program, host, 3);
  vm.start(0);
  vm.tick(0);
  const step = (ms: number, each?: () => void) => {
    for (let i = 0; i < ms; i++) {
      host.now++;
      each?.();
      vm.tick(host.now);
    }
  };
  return { vm, host, step, asm: c.asm };
}

const example = (title: string) => EXAMPLES.find((e) => e.title === title)!.blocks;

test("all examples compile", () => {
  for (const e of EXAMPLES) {
    const c = compile(e.blocks, DEFAULT_SETTINGS);
    assert.deepEqual(c.errors, [], `${e.title}\n${c.asm}`);
  }
});

test("empty workspace asks for an event block", () => {
  const c = compile({}, DEFAULT_SETTINGS);
  assert.equal(c.result, null);
  assert.match(c.errors[0], /kiedy start/);
});

test("useless machine from blocks: both switches are switched off", () => {
  const { host, step, vm } = run(example("Useless machine"));
  const arm = [0, 0];
  const sw = [false, false];
  const mech = () => {
    for (const n of [0, 1]) {
      arm[n] = Math.max(0, Math.min(100, arm[n] + host.power(n) * 0.002));
      if (arm[n] >= 100) sw[n] = false;
      host.irOn[n] = sw[n] ? 500 : 0;
    }
    host.touch[0] = arm[0] < 3 && arm[1] < 3;
  };
  step(100, mech);
  sw[0] = true;
  step(4000, mech);
  assert.deepEqual(sw, [false, false]);
  sw[0] = sw[1] = true;
  step(6000, mech);
  assert.deepEqual(sw, [false, false]);
  assert.ok(arm[0] < 3 && arm[1] < 3);
  assert.deepEqual([host.power(0), host.power(1), host.power(2)], [0, 0, 0]);
  assert.equal(vm.state, "running");
});

test("line follower from blocks steers by IR", () => {
  const { host, step } = run(example("Jazda po linii"));
  host.irOn = [500, 0];
  step(20);
  assert.deepEqual(host.motorPower.slice(0, 2), [20, 50]);
  host.irOn = [0, 500];
  step(20);
  assert.deepEqual(host.motorPower.slice(0, 2), [50, 20]);
  host.irOn = [0, 0];
  step(20);
  assert.deepEqual(host.motorPower.slice(0, 2), [50, 50]);
});

test("reaction game from blocks logs the reaction time", () => {
  const { host, step } = run(example("Gra na refleks"));
  step(5000);
  const beep = host.callsOf("sound.play")[0];
  assert.ok(beep, "beeped");
  host.now = beep.t + 300;
  host.touch[0] = true;
  step(5);
  assert.equal(host.log.length, 1);
  assert.ok(Math.abs(Number(host.log[0]) - 0.3) < 0.01, host.log[0]);
});

test("motor until stops after the hidden timeout", () => {
  const { host, step } = run({
    blocks: {
      blocks: [
        {
          type: "rm_on_start",
          next: {
            block: {
              type: "rm_motor_run_until",
              fields: { MOTOR: "0", DIR: "1" },
              inputs: { POWER: { shadow: { type: "math_number", fields: { NUM: 80 } } }, COND: { block: { type: "rm_touch_pressed" } } },
            },
          },
        },
      ],
    },
  });
  step(100);
  assert.equal(host.motorPower[0], 80);
  step(DEFAULT_SETTINGS.untilTimeoutS * 1000);
  assert.equal(host.motorPower[0], 0);
});

test("my blocks: function with a parameter and a return value", () => {
  const { host } = run({
    variables: [{ name: "x", id: "vx" }],
    blocks: {
      blocks: [
        {
          type: "procedures_defreturn",
          fields: { NAME: "podwój" },
          extraState: { params: [{ name: "x", id: "vx" }] },
          inputs: {
            RETURN: {
              block: {
                type: "rm_arith",
                fields: { OP: "MUL" },
                inputs: {
                  A: { block: { type: "variables_get", fields: { VAR: { id: "vx" } } } },
                  B: { shadow: { type: "math_number", fields: { NUM: 2 } } },
                },
              },
            },
          },
        },
        {
          type: "rm_on_start",
          next: {
            block: {
              type: "rm_log",
              inputs: {
                VALUE: {
                  block: {
                    type: "procedures_callreturn",
                    extraState: { name: "podwój", params: ["x"] },
                    inputs: { ARG0: { shadow: { type: "math_number", fields: { NUM: 21 } } } },
                  },
                },
              },
            },
          },
        },
      ],
    },
  });
  assert.deepEqual(host.log, ["42"]);
});

test("messages start their handlers", () => {
  const { host } = run({
    blocks: {
      blocks: [
        { type: "rm_on_start", next: { block: { type: "rm_broadcast", fields: { MESSAGE: "hop" } } } },
        { type: "rm_on_message", fields: { MESSAGE: "hop" }, next: { block: { type: "rm_log", inputs: { VALUE: { shadow: { type: "math_number", fields: { NUM: 7 } } } } } } },
      ],
    },
  });
  assert.deepEqual(host.log, ["7"]);
});
