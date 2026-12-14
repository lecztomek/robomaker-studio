// RoboVM assembler: text (.rasm) -> Program. Used for tests, examples and as
// the compiler's output check. Syntax: docs/bytecode.md#assembly.
import type { FunctionInfo, Handler, Program } from "./format.ts";
import { verifyProgram } from "./format.ts";
import { EVENT_BY_NAME, NATIVE_BY_NAME, OPCODE_BY_NAME, instructionSize } from "./spec.ts";
import type { OpcodeSpec } from "./spec.ts";

export interface Symbols {
  globals: string[];
  lists: string[];
  functions: string[];
  locals: string[][]; // per function
  strings: string[];
}

export interface AssembleResult {
  program: Program;
  symbols: Symbols;
}

export class AsmError extends Error {
  readonly line: number;
  constructor(message: string, line: number) {
    super(`line ${line}: ${message}`);
    this.line = line;
  }
}

interface Insn {
  line: number;
  opcode: OpcodeSpec;
  arg?: string;
  imm?: number; // resolved immediate for PUSH_*
  pseudo?: string; // push / load / store, resolved before layout
}

interface Func {
  name: string;
  line: number;
  args: string[];
  locals: string[];
  body: Insn[];
  labels: Map<string, number>; // label -> instruction index
}

const PSEUDO = new Set(["push", "load", "store"]);

function tokenize(line: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|([^\s,]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] !== undefined ? JSON.stringify(JSON.parse(`"${m[1]}"`)) : m[2]);
  return out;
}

function stripComment(line: string): string {
  let inStr = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' && line[i - 1] !== "\\") inStr = !inStr;
    if (c === ";" && !inStr) return line.slice(0, i);
  }
  return line;
}

export function assemble(source: string): AssembleResult {
  const globals: string[] = [];
  const lists: { name: string; cap: number }[] = [];
  const strings: { name: string; text: string }[] = [];
  const consts = new Map<string, number>();
  const messages: string[] = [];
  const funcs: Func[] = [];
  const handlerSrc: { line: number; event: number; param: string; func: string }[] = [];
  let cur: Func | null = null;

  const number = (tok: string, line: number): number => {
    if (consts.has(tok)) return consts.get(tok)!;
    const mi = messages.indexOf(tok);
    if (mi >= 0) return mi;
    const v = Number(tok);
    if (tok === "" || Number.isNaN(v)) throw new AsmError(`expected a number or constant, got '${tok}'`, line);
    return v;
  };
  const defined = (name: string, line: number) => {
    if (globals.includes(name) || lists.some((l) => l.name === name) || consts.has(name) || strings.some((s) => s.name === name))
      throw new AsmError(`'${name}' already defined`, line);
  };

  source.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    let text = stripComment(raw).trim();
    if (!text) return;
    const label = /^([A-Za-z_][\w.]*):\s*(.*)$/.exec(text);
    if (label) {
      if (!cur) throw new AsmError("label outside .func", line);
      if (cur.labels.has(label[1])) throw new AsmError(`duplicate label '${label[1]}'`, line);
      cur.labels.set(label[1], cur.body.length);
      text = label[2];
      if (!text) return;
    }
    const [head, ...args] = tokenize(text);
    if (head.startsWith(".")) {
      switch (head) {
        case ".global":
          for (const g of args) {
            defined(g, line);
            globals.push(g);
          }
          return;
        case ".list":
          defined(args[0], line);
          lists.push({ name: args[0], cap: number(args[1], line) });
          return;
        case ".string":
          defined(args[0], line);
          strings.push({ name: args[0], text: JSON.parse(args[1] ?? '""') });
          return;
        case ".const":
          defined(args[0], line);
          consts.set(args[0], number(args[1], line));
          return;
        case ".message":
          for (const m of args) messages.push(m);
          return;
        case ".func":
          if (cur) throw new AsmError("nested .func", line);
          if (funcs.some((f) => f.name === args[0])) throw new AsmError(`function '${args[0]}' already defined`, line);
          cur = { name: args[0], line, args: args.slice(1), locals: [], body: [], labels: new Map() };
          return;
        case ".local":
          if (!cur) throw new AsmError(".local outside .func", line);
          cur.locals.push(...args);
          return;
        case ".end":
          if (!cur) throw new AsmError(".end without .func", line);
          funcs.push(cur);
          cur = null;
          return;
        case ".on": {
          const ev = EVENT_BY_NAME.get(args[0]);
          if (ev === undefined) throw new AsmError(`unknown event '${args[0]}'`, line);
          if (ev === 0) handlerSrc.push({ line, event: ev, param: "0", func: args[1] });
          else handlerSrc.push({ line, event: ev, param: args[1], func: args[2] });
          return;
        }
        default:
          throw new AsmError(`unknown directive ${head}`, line);
      }
    }
    if (!cur) throw new AsmError("instruction outside .func", line);
    const mnem = head.toLowerCase();
    if (PSEUDO.has(mnem)) {
      cur.body.push({ line, opcode: OPCODE_BY_NAME.get("NOP")!, arg: args[0], pseudo: mnem });
      return;
    }
    const opcode = OPCODE_BY_NAME.get(mnem.toUpperCase());
    if (!opcode) throw new AsmError(`unknown instruction '${head}'`, line);
    if (opcode.operands.length !== (args.length ? 1 : 0)) throw new AsmError(`'${head}' takes ${opcode.operands.length} operand(s)`, line);
    cur.body.push({ line, opcode, arg: args[0] });
  });
  if (cur) throw new AsmError(`function '${(cur as Func).name}' not closed with .end`, (cur as Func).line);

  // Resolve pseudo instructions (sizes must be known before layout).
  for (const f of funcs) {
    const scope = [...f.args, ...f.locals];
    for (const ins of f.body) {
      const pseudo = ins.pseudo;
      if (!pseudo) continue;
      const a = ins.arg ?? "";
      if (pseudo === "push") {
        const si = strings.findIndex((s) => s.name === a);
        const v = si >= 0 ? si : number(a, ins.line);
        ins.imm = v;
        ins.opcode = OPCODE_BY_NAME.get(
          Number.isInteger(v) && v >= -128 && v <= 127 ? "PUSH_I8" : Number.isInteger(v) && v >= -32768 && v <= 32767 ? "PUSH_I16" : "PUSH_F32",
        )!;
      } else {
        const local = scope.includes(a);
        if (!local && !globals.includes(a)) throw new AsmError(`unknown variable '${a}'`, ins.line);
        ins.opcode = OPCODE_BY_NAME.get(`${pseudo.toUpperCase()}_${local ? "L" : "G"}`)!;
      }
    }
  }

  // Layout.
  const functions: FunctionInfo[] = [];
  const addrOf: number[][] = [];
  let pc = 0;
  for (const f of funcs) {
    functions.push({ address: pc, nargs: f.args.length, nlocals: f.args.length + f.locals.length });
    const addrs: number[] = [];
    for (const ins of f.body) {
      addrs.push(pc);
      pc += instructionSize(ins.opcode);
    }
    addrs.push(pc);
    addrOf.push(addrs);
  }

  // Emit.
  const code = new Uint8Array(pc);
  const dv = new DataView(code.buffer);
  funcs.forEach((f, fi) => {
    const scope = [...f.args, ...f.locals];
    f.body.forEach((ins, ii) => {
      let a = addrOf[fi][ii];
      code[a++] = ins.opcode.code;
      const kind = ins.opcode.operands[0];
      if (!kind) return;
      const arg = ins.arg ?? "";
      const idx = (list: string[], what: string) => {
        const i = list.indexOf(arg);
        if (i < 0) throw new AsmError(`unknown ${what} '${arg}'`, ins.line);
        return i;
      };
      switch (kind) {
        case "i8":
          dv.setInt8(a, ins.imm ?? number(arg, ins.line));
          break;
        case "i16":
          dv.setInt16(a, ins.imm ?? number(arg, ins.line), true);
          break;
        case "f32":
          dv.setFloat32(a, ins.imm ?? number(arg, ins.line), true);
          break;
        case "u8": {
          const v = number(arg, ins.line);
          if (!Number.isInteger(v) || v < 0 || v > 255) throw new AsmError(`operand out of range: ${arg}`, ins.line);
          code[a] = v;
          break;
        }
        case "global":
          code[a] = idx(globals, "global");
          break;
        case "local":
          code[a] = idx(scope, "local");
          break;
        case "list":
          code[a] = idx(
            lists.map((l) => l.name),
            "list",
          );
          break;
        case "func":
          code[a] = idx(
            funcs.map((x) => x.name),
            "function",
          );
          break;
        case "native": {
          const n = NATIVE_BY_NAME.get(arg);
          if (!n) throw new AsmError(`unknown native '${arg}'`, ins.line);
          code[a] = n.id;
          break;
        }
        case "target": {
          const li = f.labels.get(arg);
          if (li === undefined) throw new AsmError(`unknown label '${arg}'`, ins.line);
          dv.setUint16(a, addrOf[fi][li], true);
          break;
        }
      }
    });
  });

  const handlers: Handler[] = handlerSrc.map((h) => {
    const func = funcs.findIndex((f) => f.name === h.func);
    if (func < 0) throw new AsmError(`unknown function '${h.func}'`, h.line);
    const param = number(h.param, h.line);
    if (!Number.isInteger(param) || param < 0 || param > 255) throw new AsmError("event parameter must be 0..255", h.line);
    return { event: h.event, param, func };
  });

  const program: Program = {
    globals: globals.length,
    lists: lists.map((l) => l.cap),
    functions,
    handlers,
    strings: strings.map((s) => s.text),
    code,
  };
  try {
    verifyProgram(program);
  } catch (e) {
    throw new AsmError((e as Error).message, 0);
  }
  return {
    program,
    symbols: {
      globals,
      lists: lists.map((l) => l.name),
      functions: funcs.map((f) => f.name),
      locals: funcs.map((f) => [...f.args, ...f.locals]),
      strings: strings.map((s) => s.name),
    },
  };
}
