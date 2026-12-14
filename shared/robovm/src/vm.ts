// RoboVM reference implementation (TypeScript). The C++ VM on the ESP32 must
// behave identically; semantics are defined in docs/bytecode.md.
import type { Program } from "./format.ts";
import { ERRORS, LIMITS, NATIVES, OPCODE_BY_NAME } from "./spec.ts";

export interface Host {
  // Called for natives with host = true. Return value is used only if the
  // native returns one.
  call(native: number, args: number[]): number | void;
  // Program stopped (STOP_ALL, stop() or a runtime error). Must stop motors.
  onStop(): void;
}

export type VMState = "idle" | "running" | "stopped" | "error";

export interface VMError {
  code: number;
  name: string;
  func: number;
  pc: number;
}

const O = Object.fromEntries([...OPCODE_BY_NAME].map(([n, o]) => [n, o.code])) as Record<string, number>;
const ERR = Object.fromEntries(ERRORS.map((e) => [e.name, e.code])) as Record<string, number>;
const NATIVE_ID = Object.fromEntries(NATIVES.map((n) => [n.name, n.id])) as Record<string, number>;
const DEG = Math.PI / 180;

class Thread {
  active = false;
  handler = -1;
  func = 0;
  pc = 0;
  sp = 0;
  fp = 0;
  depth = 0;
  sleeping = false;
  wakeAt = 0;
  readonly stack = new Float32Array(LIMITS.stackSize);
  readonly frames = new Int32Array(LIMITS.callDepth * 3); // retPc, fp, func
}

// MurmurHash3 fmix32: spreads small seeds so the first random numbers are
// not correlated (plain xorshift32 starts badly from seeds like 1, 2, 3).
export function mixSeed(seed: number): number {
  let h = seed >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0 || 1;
}

// NaN never enters the VM.
const num = (x: number) => (x !== x ? 0 : x);

export class RoboVM {
  state: VMState = "idle";
  error: VMError | null = null;
  readonly globals: Float32Array;
  readonly listData: Float32Array;
  readonly listLength: Int32Array;
  private readonly listOffset: number[] = [];
  private readonly threads: Thread[] = [];
  private startMs = 0;
  private now = 0;
  private rng = 1;
  private readonly dv: DataView;
  private stopRequested = false;

  readonly program: Program;
  private readonly host: Host;
  private readonly seed: number;

  constructor(program: Program, host: Host, seed = 1) {
    this.program = program;
    this.host = host;
    this.seed = seed;
    this.globals = new Float32Array(program.globals);
    let total = 0;
    for (const cap of program.lists) {
      this.listOffset.push(total);
      total += cap;
    }
    this.listData = new Float32Array(total);
    this.listLength = new Int32Array(program.lists.length);
    for (let i = 0; i < LIMITS.threads; i++) this.threads.push(new Thread());
    this.dv = new DataView(program.code.buffer, program.code.byteOffset, program.code.byteLength);
  }

  start(nowMs: number): void {
    this.globals.fill(0);
    this.listData.fill(0);
    this.listLength.fill(0);
    for (const t of this.threads) t.active = false;
    this.rng = mixSeed(this.seed);
    this.startMs = nowMs >>> 0;
    this.now = this.startMs;
    this.error = null;
    this.stopRequested = false;
    this.state = "running";
    this.emit(0, 0, 0);
  }

  stop(): void {
    if (this.state !== "running") return;
    this.state = "stopped";
    this.halt();
  }

  // Fire an event (start = 0, panel = 1, message = 2). Handlers of a running
  // thread are restarted.
  emit(event: number, param: number, value = 0): void {
    if (this.state !== "running") return;
    const hs = this.program.handlers;
    for (let h = 0; h < hs.length; h++) {
      if (hs[h].event === event && (event === 0 || hs[h].param === param)) this.startThread(h, value);
    }
  }

  activeThreads(): number {
    return this.threads.filter((t) => t.active).length;
  }

  tick(nowMs: number): void {
    if (this.state !== "running") return;
    this.now = nowMs >>> 0;
    for (const t of this.threads) {
      if (!t.active) continue;
      if (t.sleeping) {
        if (((this.now - t.wakeAt) | 0) < 0) continue;
        t.sleeping = false;
      }
      this.run(t);
      if (this.state !== "running") return;
    }
  }

  private halt(): void {
    for (const t of this.threads) t.active = false;
    this.host.onStop();
  }

  private fail(name: string, t: Thread): void {
    this.state = "error";
    this.error = { code: ERR[name], name, func: t.func, pc: t.pc };
    this.halt();
  }

  private startThread(handler: number, value: number): void {
    let t = this.threads.find((x) => x.active && x.handler === handler);
    if (!t) t = this.threads.find((x) => !x.active);
    if (!t) return; // no free thread: event dropped
    const h = this.program.handlers[handler];
    const f = this.program.functions[h.func];
    t.active = true;
    t.handler = handler;
    t.func = h.func;
    t.pc = f.address;
    t.fp = 0;
    t.depth = 0;
    t.sleeping = false;
    t.stack.fill(0, 0, f.nlocals);
    if (f.nargs === 1) t.stack[0] = num(value);
    t.sp = f.nlocals;
  }

  private nextRandom(): number {
    let x = this.rng;
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    this.rng = x;
    return x;
  }

  private native(id: number, a: Float32Array, base: number): number {
    switch (id) {
      case NATIVE_ID["time.ms"]:
        return (this.now - this.startMs) >>> 0;
      case NATIVE_ID["math.random"]: {
        let lo = Math.floor(a[base]);
        let hi = Math.floor(a[base + 1]);
        if (lo > hi) [lo, hi] = [hi, lo];
        const range = hi - lo + 1;
        return lo + (this.nextRandom() % range);
      }
      case NATIVE_ID["math.abs"]:
        return Math.abs(a[base]);
      case NATIVE_ID["math.sqrt"]:
        return a[base] < 0 ? 0 : Math.sqrt(a[base]);
      case NATIVE_ID["math.sin"]:
        return Math.sin(a[base] * DEG);
      case NATIVE_ID["math.cos"]:
        return Math.cos(a[base] * DEG);
      case NATIVE_ID["math.atan2"]:
        return Math.atan2(a[base], a[base + 1]) / DEG;
      case NATIVE_ID["math.round"]:
        return Math.floor(a[base] + 0.5);
      case NATIVE_ID["math.floor"]:
        return Math.floor(a[base]);
      case NATIVE_ID["math.min"]:
        return Math.min(a[base], a[base + 1]);
      case NATIVE_ID["math.max"]:
        return Math.max(a[base], a[base + 1]);
      default: {
        const n = NATIVES[id];
        const args = Array.from(a.subarray(base, base + n.args.length));
        const r = this.host.call(id, args);
        return typeof r === "number" ? r : 0;
      }
    }
  }

  private run(t: Thread): void {
    const code = this.program.code;
    const fns = this.program.functions;
    const dv = this.dv;
    const s = t.stack;
    const max = LIMITS.stackSize;

    for (let budget = LIMITS.slice; budget > 0; budget--) {
      const base = t.fp + fns[t.func].nlocals;
      const need = (n: number) => {
        if (t.sp - n < base) {
          this.fail("STACK_UNDERFLOW", t);
          return false;
        }
        return true;
      };
      const room = (n: number) => {
        if (t.sp + n > max) {
          this.fail("STACK_OVERFLOW", t);
          return false;
        }
        return true;
      };
      const opPc = t.pc;
      const opc = code[t.pc++];
      switch (opc) {
        case O.NOP:
          break;
        case O.HALT:
          t.active = false;
          return;
        case O.STOP_ALL:
          this.stop();
          return;
        case O.YIELD:
          return;
        case O.WAIT: {
          if (!need(1)) return;
          const ms = Math.floor(s[--t.sp]);
          if (ms > 0) {
            t.sleeping = true;
            t.wakeAt = (this.now + Math.min(ms, 0x7fffffff)) >>> 0;
          }
          return;
        }
        case O.PUSH_I8:
          if (!room(1)) return;
          s[t.sp++] = dv.getInt8(t.pc);
          t.pc += 1;
          break;
        case O.PUSH_I16:
          if (!room(1)) return;
          s[t.sp++] = dv.getInt16(t.pc, true);
          t.pc += 2;
          break;
        case O.PUSH_F32:
          if (!room(1)) return;
          s[t.sp++] = dv.getFloat32(t.pc, true);
          t.pc += 4;
          break;
        case O.POP:
          if (!need(1)) return;
          t.sp--;
          break;
        case O.DUP:
          if (!need(1) || !room(1)) return;
          s[t.sp] = s[t.sp - 1];
          t.sp++;
          break;
        case O.LOAD_G:
          if (!room(1)) return;
          s[t.sp++] = this.globals[code[t.pc++]];
          break;
        case O.STORE_G:
          if (!need(1)) return;
          this.globals[code[t.pc++]] = s[--t.sp];
          break;
        case O.LOAD_L:
          if (!room(1)) return;
          s[t.sp++] = s[t.fp + code[t.pc++]];
          break;
        case O.STORE_L:
          if (!need(1)) return;
          s[t.fp + code[t.pc++]] = s[--t.sp];
          break;
        case O.LIST_GET: {
          if (!need(1)) return;
          const l = code[t.pc++];
          const i = Math.floor(s[t.sp - 1]);
          s[t.sp - 1] = i >= 1 && i <= this.listLength[l] ? this.listData[this.listOffset[l] + i - 1] : 0;
          break;
        }
        case O.LIST_SET: {
          if (!need(2)) return;
          const l = code[t.pc++];
          const v = s[--t.sp];
          const i = Math.floor(s[--t.sp]);
          if (i >= 1 && i <= this.listLength[l]) this.listData[this.listOffset[l] + i - 1] = v;
          break;
        }
        case O.LIST_LEN:
          if (!room(1)) return;
          s[t.sp++] = this.listLength[code[t.pc++]];
          break;
        case O.LIST_ADD: {
          if (!need(1)) return;
          const l = code[t.pc++];
          const v = s[--t.sp];
          if (this.listLength[l] < this.program.lists[l]) this.listData[this.listOffset[l] + this.listLength[l]++] = v;
          break;
        }
        case O.LIST_CLEAR:
          this.listLength[code[t.pc++]] = 0;
          break;
        case O.NEG:
          if (!need(1)) return;
          s[t.sp - 1] = -s[t.sp - 1];
          break;
        case O.NOT:
          if (!need(1)) return;
          s[t.sp - 1] = s[t.sp - 1] === 0 ? 1 : 0;
          break;
        case O.ADD:
        case O.SUB:
        case O.MUL:
        case O.DIV:
        case O.MOD:
        case O.EQ:
        case O.NE:
        case O.LT:
        case O.LE:
        case O.GT:
        case O.GE:
        case O.AND:
        case O.OR: {
          if (!need(2)) return;
          const b = s[--t.sp];
          const a = s[t.sp - 1];
          s[t.sp - 1] = num(binary(opc, a, b));
          break;
        }
        case O.JMP:
          t.pc = dv.getUint16(t.pc, true);
          break;
        case O.JZ:
        case O.JNZ: {
          if (!need(1)) return;
          const target = dv.getUint16(t.pc, true);
          const v = s[--t.sp];
          t.pc = (v === 0) === (opc === O.JZ) ? target : t.pc + 2;
          break;
        }
        case O.CALL: {
          const fi = code[t.pc++];
          const f = fns[fi];
          if (!need(f.nargs)) return;
          if (t.depth >= LIMITS.callDepth) {
            t.pc = opPc;
            this.fail("CALL_DEPTH", t);
            return;
          }
          const fp = t.sp - f.nargs;
          if (fp + f.nlocals > max) {
            this.fail("STACK_OVERFLOW", t);
            return;
          }
          s.fill(0, t.sp, fp + f.nlocals);
          const fr = t.depth * 3;
          t.frames[fr] = t.pc;
          t.frames[fr + 1] = t.fp;
          t.frames[fr + 2] = t.func;
          t.depth++;
          t.fp = fp;
          t.sp = fp + f.nlocals;
          t.func = fi;
          t.pc = f.address;
          break;
        }
        case O.RET: {
          if (!need(1)) return;
          const v = s[--t.sp];
          if (t.depth === 0) {
            t.active = false;
            return;
          }
          t.depth--;
          const fr = t.depth * 3;
          t.sp = t.fp;
          t.pc = t.frames[fr];
          t.fp = t.frames[fr + 1];
          t.func = t.frames[fr + 2];
          s[t.sp++] = v;
          break;
        }
        case O.NATIVE: {
          const id = code[t.pc++];
          const n = NATIVES[id];
          if (!need(n.args.length)) return;
          t.sp -= n.args.length;
          const r = this.native(id, s, t.sp);
          if (this.state !== "running") return; // host may stop the VM
          if (n.returns) {
            if (!room(1)) return;
            s[t.sp++] = num(r);
          }
          break;
        }
        case O.BROADCAST:
          this.emit(2, code[t.pc++], 0);
          break;
        default:
          // Unreachable for verified programs.
          t.pc = opPc;
          this.fail("BAD_OPCODE", t);
          return;
      }
      if (!t.active) return;
    }
  }
}

function binary(opc: number, a: number, b: number): number {
  switch (opc) {
    case O.ADD:
      return a + b;
    case O.SUB:
      return a - b;
    case O.MUL:
      return a * b;
    case O.DIV:
      return b === 0 ? 0 : a / b;
    case O.MOD: {
      if (b === 0) return 0;
      let r = a % b;
      if (r !== 0 && r < 0 !== b < 0) r += b;
      return r;
    }
    case O.EQ:
      return a === b ? 1 : 0;
    case O.NE:
      return a !== b ? 1 : 0;
    case O.LT:
      return a < b ? 1 : 0;
    case O.LE:
      return a <= b ? 1 : 0;
    case O.GT:
      return a > b ? 1 : 0;
    case O.GE:
      return a >= b ? 1 : 0;
    case O.AND:
      return a !== 0 && b !== 0 ? 1 : 0;
    case O.OR:
      return a !== 0 || b !== 0 ? 1 : 0;
  }
  return 0;
}
