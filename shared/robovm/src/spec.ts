// Typed view of spec.json – the single source of truth for the bytecode.
import spec from "../spec.json" with { type: "json" };

export type OperandKind = "i8" | "u8" | "i16" | "f32" | "global" | "local" | "list" | "func" | "native" | "target";

export interface OpcodeSpec {
  code: number;
  name: string;
  operands: OperandKind[];
  pops: number;
  pushes: number;
  doc: string;
}

export interface NativeSpec {
  id: number;
  name: string;
  host: boolean;
  args: string[];
  returns: boolean;
  doc: string;
}

export const SPEC_VERSION: number = spec.version;
export const MAGIC: string = spec.magic;
export const LIMITS = spec.limits;
export const OPCODES = spec.opcodes as OpcodeSpec[];
export const NATIVES = spec.natives as NativeSpec[];
export const EVENTS = spec.events;
export const ERRORS = spec.errors;

export const OPCODE_BY_CODE = new Map<number, OpcodeSpec>(OPCODES.map((o) => [o.code, o]));
export const OPCODE_BY_NAME = new Map<string, OpcodeSpec>(OPCODES.map((o) => [o.name, o]));
export const NATIVE_BY_NAME = new Map<string, NativeSpec>(NATIVES.map((n) => [n.name, n]));
export const EVENT_BY_NAME = new Map<string, number>(EVENTS.map((e) => [e.name, e.code]));

export function op(name: string): number {
  const o = OPCODE_BY_NAME.get(name);
  if (!o) throw new Error(`unknown opcode ${name}`);
  return o.code;
}

export function operandSize(kind: OperandKind): number {
  switch (kind) {
    case "i16":
    case "target":
      return 2;
    case "f32":
      return 4;
    default:
      return 1;
  }
}

export function instructionSize(o: OpcodeSpec): number {
  return 1 + o.operands.reduce((n, k) => n + operandSize(k), 0);
}
