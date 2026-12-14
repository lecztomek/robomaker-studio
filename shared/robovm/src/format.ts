// Binary program format (.rbc): encode, decode, verify. See docs/bytecode.md.
import {
  EVENTS,
  LIMITS,
  MAGIC,
  NATIVES,
  OPCODE_BY_CODE,
  SPEC_VERSION,
  instructionSize,
  operandSize,
} from "./spec.ts";

export interface FunctionInfo {
  address: number;
  nargs: number;
  nlocals: number; // includes args
}

export interface Handler {
  event: number;
  param: number;
  func: number;
}

export interface Program {
  globals: number;
  lists: number[]; // capacities
  functions: FunctionInfo[];
  handlers: Handler[];
  strings: string[];
  code: Uint8Array;
}

export const HEADER_SIZE = 16;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function encodeProgram(p: Program): Uint8Array {
  const enc = new TextEncoder();
  const strings = p.strings.map((s) => enc.encode(s));
  for (const s of strings) if (s.length > 255) throw new Error("string longer than 255 bytes");
  const size =
    HEADER_SIZE +
    p.lists.length * 2 +
    p.functions.length * 4 +
    p.handlers.length * 3 +
    strings.reduce((n, s) => n + 1 + s.length, 0) +
    p.code.length +
    4;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = MAGIC.charCodeAt(i);
  out[4] = SPEC_VERSION;
  out[5] = 0; // flags
  dv.setUint16(6, p.globals, true);
  out[8] = p.lists.length;
  out[9] = p.functions.length;
  out[10] = p.handlers.length;
  out[11] = p.strings.length;
  dv.setUint16(12, p.code.length, true);
  dv.setUint16(14, 0, true);
  let o = HEADER_SIZE;
  for (const cap of p.lists) {
    dv.setUint16(o, cap, true);
    o += 2;
  }
  for (const f of p.functions) {
    dv.setUint16(o, f.address, true);
    out[o + 2] = f.nargs;
    out[o + 3] = f.nlocals;
    o += 4;
  }
  for (const h of p.handlers) {
    out[o] = h.event;
    out[o + 1] = h.param;
    out[o + 2] = h.func;
    o += 3;
  }
  for (const s of strings) {
    out[o++] = s.length;
    out.set(s, o);
    o += s.length;
  }
  out.set(p.code, o);
  o += p.code.length;
  dv.setUint32(o, crc32(out.subarray(0, o)), true);
  return out;
}

export class FormatError extends Error {}

export function decodeProgram(bytes: Uint8Array): Program {
  const fail = (m: string): never => {
    throw new FormatError(m);
  };
  if (bytes.length < HEADER_SIZE + 4) fail("file too short");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < 4; i++) if (bytes[i] !== MAGIC.charCodeAt(i)) fail("bad magic");
  if (bytes[4] !== SPEC_VERSION) fail(`unsupported version ${bytes[4]}`);
  const crcAt = bytes.length - 4;
  if (dv.getUint32(crcAt, true) !== crc32(bytes.subarray(0, crcAt))) fail("bad checksum");

  const globals = dv.getUint16(6, true);
  const nLists = bytes[8];
  const nFuncs = bytes[9];
  const nHandlers = bytes[10];
  const nStrings = bytes[11];
  const codeLen = dv.getUint16(12, true);
  let o = HEADER_SIZE;
  const need = (n: number) => {
    if (o + n > crcAt) fail("truncated file");
  };
  const lists: number[] = [];
  need(nLists * 2 + nFuncs * 4 + nHandlers * 3);
  for (let i = 0; i < nLists; i++, o += 2) lists.push(dv.getUint16(o, true));
  const functions: FunctionInfo[] = [];
  for (let i = 0; i < nFuncs; i++, o += 4)
    functions.push({ address: dv.getUint16(o, true), nargs: bytes[o + 2], nlocals: bytes[o + 3] });
  const handlers: Handler[] = [];
  for (let i = 0; i < nHandlers; i++, o += 3) handlers.push({ event: bytes[o], param: bytes[o + 1], func: bytes[o + 2] });
  const dec = new TextDecoder();
  const strings: string[] = [];
  for (let i = 0; i < nStrings; i++) {
    need(1);
    const len = bytes[o++];
    need(len);
    strings.push(dec.decode(bytes.subarray(o, o + len)));
    o += len;
  }
  if (o + codeLen !== crcAt) fail("code length mismatch");
  const code = bytes.slice(o, o + codeLen);
  const p: Program = { globals, lists, functions, handlers, strings, code };
  verifyProgram(p);
  return p;
}

// Static checks so the VM can trust operands at run time.
export function verifyProgram(p: Program): void {
  const fail = (m: string): never => {
    throw new FormatError(m);
  };
  const { code, functions } = p;
  if (p.globals > LIMITS.globals) fail("too many globals");
  if (p.lists.reduce((a, b) => a + b, 0) > LIMITS.listElements) fail("lists too large");
  if (code.length > LIMITS.codeSize) fail("code too large");
  if (code.length > 0 && functions.length === 0) fail("code without functions");
  if (functions.length > 0 && functions[0].address !== 0) fail("first function must start at 0");
  for (let i = 0; i < functions.length; i++) {
    const f = functions[i];
    if (f.nargs > f.nlocals) fail(`function ${i}: nargs > nlocals`);
    if (f.nlocals > LIMITS.stackSize) fail(`function ${i}: too many locals`);
    if (i > 0 && f.address <= functions[i - 1].address) fail("functions must be in address order");
    if (f.address >= code.length) fail(`function ${i}: address out of code`);
  }
  for (const h of p.handlers) {
    if (h.event >= EVENTS.length) fail("bad handler event");
    if (h.func >= functions.length) fail("bad handler function");
    if (functions[h.func].nargs > 1) fail("handler function takes more than 1 argument");
  }

  const dv = new DataView(code.buffer, code.byteOffset, code.byteLength);
  for (let fi = 0; fi < functions.length; fi++) {
    const start = functions[fi].address;
    const end = fi + 1 < functions.length ? functions[fi + 1].address : code.length;
    const starts = new Set<number>();
    const targets: number[] = [];
    let pc = start;
    let last = -1;
    while (pc < end) {
      const o = OPCODE_BY_CODE.get(code[pc]);
      if (!o) fail(`bad opcode 0x${code[pc].toString(16)} at ${pc}`);
      const size = instructionSize(o!);
      if (pc + size > end) fail(`instruction crosses function end at ${pc}`);
      starts.add(pc);
      let a = pc + 1;
      for (const k of o!.operands) {
        const v1 = code[a];
        if (k === "global" && v1 >= p.globals) fail(`global ${v1} out of range at ${pc}`);
        if (k === "local" && v1 >= functions[fi].nlocals) fail(`local ${v1} out of range at ${pc}`);
        if (k === "list" && v1 >= p.lists.length) fail(`list ${v1} out of range at ${pc}`);
        if (k === "func" && v1 >= functions.length) fail(`function ${v1} out of range at ${pc}`);
        if (k === "native" && v1 >= NATIVES.length) fail(`native ${v1} out of range at ${pc}`);
        if (k === "target") targets.push(dv.getUint16(a, true));
        a += operandSize(k);
      }
      last = o!.code;
      pc += size;
    }
    if (!["RET", "HALT", "STOP_ALL", "JMP"].includes(OPCODE_BY_CODE.get(last)?.name ?? ""))
      fail(`function ${fi} does not end with RET, HALT, STOP_ALL or JMP`);
    for (const t of targets) if (!starts.has(t)) fail(`function ${fi}: bad jump target ${t}`);
  }
}
