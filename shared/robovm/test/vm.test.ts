import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assemble } from "../src/assembler.ts";
import { decodeProgram, encodeProgram, verifyProgram, FormatError } from "../src/format.ts";
import { RoboVM } from "../src/vm.ts";
import { SimHost, advance, panelInput } from "../src/sim.ts";

function boot(src: string, seed = 1) {
  const { program, symbols } = assemble(src);
  const host = new SimHost();
  host.strings = program.strings;
  const vm = new RoboVM(decodeProgram(encodeProgram(program)), host, seed);
  vm.start(0);
  vm.tick(0);
  const g = (name: string) => vm.globals[symbols.globals.indexOf(name)];
  return { vm, host, g, program };
}

const example = (name: string) => readFileSync(new URL(`../examples/${name}.rasm`, import.meta.url), "utf8");

test("binary round trip and checksum", () => {
  const { program } = assemble(".global a\n.func main\n push 1\n store a\n halt\n.end\n.on start main");
  const bin = encodeProgram(program);
  assert.deepEqual(decodeProgram(bin), program);
  bin[bin.length - 6] ^= 0xff;
  assert.throws(() => decodeProgram(bin), /checksum/);
});

test("verifier rejects bad programs", () => {
  const base = { globals: 0, lists: [], handlers: [], strings: [] };
  // falls off the end
  assert.throws(() => verifyProgram({ ...base, functions: [{ address: 0, nargs: 0, nlocals: 0 }], code: new Uint8Array([0x00]) }), FormatError);
  // jump into the middle of an instruction
  assert.throws(
    () => verifyProgram({ ...base, functions: [{ address: 0, nargs: 0, nlocals: 0 }], code: new Uint8Array([0x10, 0x05, 0x48, 0x01, 0x00]) }),
    /jump target/,
  );
  // local out of range
  assert.throws(() => verifyProgram({ ...base, functions: [{ address: 0, nargs: 0, nlocals: 0 }], code: new Uint8Array([0x22, 0x00, 0x01]) }), /local/);
  // unknown opcode
  assert.throws(() => verifyProgram({ ...base, functions: [{ address: 0, nargs: 0, nlocals: 0 }], code: new Uint8Array([0xee, 0x01]) }), /opcode/);
});

test("arithmetic semantics: float32, div/mod by zero, mod sign, NaN", () => {
  const { g } = boot(`
.global sum div0 mod1 mod2 nan rnd
.func main
  push 0.1
  push 0.2
  add
  store sum
  push 5
  push 0
  div
  store div0
  push -7
  push 3
  mod
  store mod1
  push 7
  push -3
  mod
  store mod2
  push -1
  native math.sqrt
  store nan
  push -2.5
  native math.round
  store rnd
  halt
.end
.on start main`);
  assert.equal(g("sum"), Math.fround(Math.fround(0.1) + Math.fround(0.2)));
  assert.equal(g("div0"), 0);
  assert.equal(g("mod1"), 2);
  assert.equal(g("mod2"), -2);
  assert.equal(g("nan"), 0);
  assert.equal(g("rnd"), -2);
});

test("threads interleave and WAIT sleeps for simulated time", () => {
  const { vm, host, g } = boot(`
.global a b
.func fa
loop:
  load a
  push 1
  add
  store a
  push 100
  wait
  jmp loop
.end
.func fb
loop:
  load b
  push 1
  add
  store b
  push 250
  wait
  jmp loop
.end
.on start fa
.on start fb`);
  assert.equal(g("a"), 1);
  assert.equal(g("b"), 1);
  advance(vm, host, 1000);
  assert.equal(g("a"), 11); // t = 0,100..1000
  assert.equal(g("b"), 5); // t = 0,250,500,750,1000
  assert.equal(vm.activeThreads(), 2);
});

test("a busy loop cannot starve other threads", () => {
  const { vm, g } = boot(`
.global spins ticks
.func busy
loop:
  load spins
  push 1
  add
  store spins
  jmp loop
.end
.func counter
loop:
  load ticks
  push 1
  add
  store ticks
  yield
  jmp loop
.end
.on start busy
.on start counter`);
  for (let t = 1; t <= 10; t++) vm.tick(t);
  assert.equal(g("ticks"), 11);
  assert.ok(g("spins") > 100);
});

test("panel events start handlers with the value; running handler restarts", () => {
  const { vm, host, g } = boot(`
.global last runs
.func onSlider v
  load v
  store last
  load runs
  push 1
  add
  store runs
  push 1000
  wait
  halt
.end
.on panel 7 onSlider`);
  panelInput(vm, host, 7, 42);
  vm.tick(1);
  assert.equal(g("last"), 42);
  panelInput(vm, host, 7, 43); // restarts the sleeping handler
  vm.tick(2);
  assert.equal(g("last"), 43);
  assert.equal(g("runs"), 2);
  assert.equal(vm.activeThreads(), 1);
  panelInput(vm, host, 8, 1); // no handler
  vm.tick(3);
  assert.equal(g("runs"), 2);
});

test("lists are 1-based, bounded and safe", () => {
  const { g } = boot(`
.global len first outside
.list xs 2
.func main
  push 10
  list_add xs
  push 20
  list_add xs
  push 30
  list_add xs      ; full: ignored
  push 5
  push 99
  list_set xs      ; out of range: ignored
  list_len xs
  store len
  push 1
  list_get xs
  store first
  push 3
  list_get xs
  store outside
  halt
.end
.on start main`);
  assert.equal(g("len"), 2);
  assert.equal(g("first"), 10);
  assert.equal(g("outside"), 0);
});

test("functions, recursion and call depth error", () => {
  const fact = `
.global r
.func main
  push 5
  call fact
  store r
  halt
.end
.func fact n
  load n
  push 1
  le
  jz rec
  push 1
  ret
rec:
  load n
  load n
  push 1
  sub
  call fact
  mul
  ret
.end
.on start main`;
  const { g } = boot(fact);
  assert.equal(g("r"), 120);

  const { vm, host } = boot(fact.replace("push 5", "push 100"));
  advance(vm, host, 10);
  assert.equal(vm.state, "error");
  assert.equal(vm.error?.name, "CALL_DEPTH");
  assert.equal(host.stopped, 1);
});

test("stack overflow is an error, not a crash", () => {
  const { vm, host } = boot(`
.func main
loop:
  push 1
  jmp loop
.end
.on start main`);
  advance(vm, host, 5);
  assert.equal(vm.state, "error");
  assert.equal(vm.error?.name, "STACK_OVERFLOW");
});

test("STOP_ALL stops everything and notifies the host", () => {
  const { vm, host } = boot(`
.func main
  push 0
  push 50
  native motor.run
  stop_all
.end
.on start main`);
  assert.equal(vm.state, "stopped");
  assert.equal(host.stopped, 1);
  assert.deepEqual(host.motorPower, [0, 0, 0]);
});

test("broadcast starts message handlers", () => {
  const { g } = boot(`
.message go
.global hit
.func main
  broadcast go
  halt
.end
.func onGo
  push 1
  store hit
  halt
.end
.on start main
.on message go onGo`);
  assert.equal(g("hit"), 1);
});

test("random is deterministic for a seed and within range", () => {
  const src = `
.list xs 50
.func main
.local i
loop:
  push 1
  push 6
  native math.random
  list_add xs
  load i
  push 1
  add
  store i
  load i
  push 50
  lt
  jnz loop
  halt
.end
.on start main`;
  const a = boot(src, 123);
  const b = boot(src, 123);
  advance(a.vm, a.host, 20);
  advance(b.vm, b.host, 20);
  const vals = Array.from(a.vm.listData);
  assert.deepEqual(vals, Array.from(b.vm.listData));
  assert.ok(vals.every((v) => v >= 1 && v <= 6 && Number.isInteger(v)));
  assert.ok(new Set(vals).size > 3);
});

// --- examples -------------------------------------------------------------

test("example: line follower steers toward the darker side", () => {
  const { vm, host } = boot(example("line_follower"));
  host.irOn = [300, 100];
  advance(vm, host, 100);
  assert.ok(host.motorPower[0] > host.motorPower[1]);
  assert.equal(host.motorPower[0], Math.fround(40 + Math.fround(0.3) * 200));
  host.irOn = [100, 100];
  advance(vm, host, 100);
  assert.equal(host.motorPower[0], 40);
  assert.equal(host.motorPower[1], 40);
});

test("example: obstacle avoider backs up when something is near", () => {
  const { vm, host } = boot(example("obstacle_avoider"));
  advance(vm, host, 50);
  assert.deepEqual(host.motorPower.slice(0, 2), [60, 60]);
  host.irOn = [500, 0];
  advance(vm, host, 20);
  const back = host.callsOf("motor.runFor");
  assert.deepEqual(back[0].args, [0, -60, 400]);
  host.irOn = [0, 0];
  advance(vm, host, 1000);
  assert.deepEqual(host.motorPower.slice(0, 2), [60, 60]);
});

test("example: RC car mixes joystick axes", () => {
  const { vm, host } = boot(example("rc_car"));
  panelInput(vm, host, 2, 80); // Y
  vm.tick(1);
  assert.deepEqual(host.motorPower.slice(0, 2), [80, 80]);
  panelInput(vm, host, 1, 20); // X
  vm.tick(2);
  assert.deepEqual(host.motorPower.slice(0, 2), [100, 60]);
  panelInput(vm, host, 3, 1);
  vm.tick(3);
  assert.deepEqual(host.callsOf("sound.play")[0].args, [0, 1, 0]);
});

test("example: learn route records and replays", () => {
  const { vm, host } = boot(example("learn_route"));
  for (const btn of [1, 2, 1]) {
    panelInput(vm, host, btn, 1);
    advance(vm, host, 600);
  }
  assert.equal(host.panel.get(6), 3);
  const recorded = host.callsOf("motor.runFor").length;
  panelInput(vm, host, 4, 1);
  advance(vm, host, 3000);
  const replay = host.callsOf("motor.runFor").slice(recorded).map((c) => c.args);
  assert.deepEqual(replay, [
    [0, 70, 500],
    [1, 70, 500],
    [0, -60, 300],
    [1, 60, 300],
    [0, 70, 500],
    [1, 70, 500],
  ]);
  panelInput(vm, host, 5, 1);
  vm.tick(host.now + 1);
  assert.equal(host.panel.get(6), 0);
});

test("example: reaction game measures time to touch", () => {
  const { vm, host } = boot(example("reaction_game"), 7);
  advance(vm, host, 5000, 1);
  const beep = host.callsOf("sound.play")[0];
  assert.ok(beep && beep.t >= 1000 && beep.t <= 4001);
  host.now = beep.t + 250 - 1;
  host.touch[0] = true;
  advance(vm, host, 2, 1);
  assert.equal(host.panel.get(1), 250);
  assert.equal(host.panel.get(2), 250);
});

test("example: useless machine switches both switches off", () => {
  const { vm, host } = boot(example("useless_machine"));
  // Mechanics: arm position 0 (home) .. 100 (hits its switch), lid 0..100.
  const arm = [0, 0];
  const sw = [false, false];
  let lid = 0;
  let maxLidWhileArmOut = 100;
  const sim = (ms: number) => {
    for (let i = 0; i < ms; i++) {
      host.now++;
      lid = Math.max(0, Math.min(100, lid + host.power(2) * 0.004));
      for (const n of [0, 1]) {
        arm[n] = Math.max(0, Math.min(100, arm[n] + host.power(n) * 0.002));
        if (arm[n] >= 100) sw[n] = false;
        host.irOn[n] = sw[n] ? 500 : 0;
        if (arm[n] > 3) maxLidWhileArmOut = Math.min(maxLidWhileArmOut, lid);
      }
      host.touch[0] = arm[0] < 3 && arm[1] < 3;
      vm.tick(host.now);
    }
  };
  sim(100);
  sw[0] = true; // human flips switch 1
  sim(4000);
  assert.deepEqual(sw, [false, false]);
  sw[1] = true; // switch 2
  sim(4000);
  assert.deepEqual(sw, [false, false]);
  sw[0] = sw[1] = true; // both at once
  sim(8000);
  assert.deepEqual(sw, [false, false]);
  assert.ok(arm[0] < 3 && arm[1] < 3, "arms home");
  assert.equal(lid, 0, "lid closed");
  assert.ok(maxLidWhileArmOut > 90, "arm never moves with the lid closed");
  assert.deepEqual([host.power(0), host.power(1), host.power(2)], [0, 0, 0]);
  assert.equal(host.callsOf("motor.runFor").length, 8); // 4 x open + close
});
