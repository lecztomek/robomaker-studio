// Program -> readable listing with addresses and bytes.
import type { Program } from "./format.ts";
import type { Symbols } from "./assembler.ts";
import { EVENTS, NATIVES, OPCODE_BY_CODE, instructionSize, operandSize } from "./spec.ts";

const hex = (b: number) => b.toString(16).padStart(2, "0");

export function disassemble(p: Program, sym?: Symbols): string {
  const out: string[] = [];
  const dv = new DataView(p.code.buffer, p.code.byteOffset, p.code.byteLength);
  const name = (list: string[] | undefined, i: number, prefix: string) => list?.[i] ?? `${prefix}${i}`;

  out.push(`; globals: ${p.globals}  lists: ${p.lists.length}  functions: ${p.functions.length}  code: ${p.code.length} B`);
  for (const h of p.handlers) {
    const ev = EVENTS[h.event].name;
    out.push(`; on ${ev}${h.event ? ` ${h.param}` : ""} -> ${name(sym?.functions, h.func, "f")}`);
  }
  p.functions.forEach((f, fi) => {
    const end = fi + 1 < p.functions.length ? p.functions[fi + 1].address : p.code.length;
    out.push("");
    out.push(`${name(sym?.functions, fi, "f")}:  ; args ${f.nargs}, locals ${f.nlocals}`);
    for (let pc = f.address; pc < end; ) {
      const o = OPCODE_BY_CODE.get(p.code[pc])!;
      const size = instructionSize(o);
      let a = pc + 1;
      const parts: string[] = [];
      for (const k of o.operands) {
        const v = p.code[a];
        switch (k) {
          case "i8":
            parts.push(String(dv.getInt8(a)));
            break;
          case "i16":
            parts.push(String(dv.getInt16(a, true)));
            break;
          case "f32":
            parts.push(String(Math.round(dv.getFloat32(a, true) * 1e6) / 1e6));
            break;
          case "u8":
            parts.push(String(v));
            break;
          case "global":
            parts.push(name(sym?.globals, v, "g"));
            break;
          case "local":
            parts.push(name(sym?.locals[fi], v, "l"));
            break;
          case "list":
            parts.push(name(sym?.lists, v, "list"));
            break;
          case "func":
            parts.push(name(sym?.functions, v, "f"));
            break;
          case "native":
            parts.push(NATIVES[v].name);
            break;
          case "target":
            parts.push(`@${dv.getUint16(a, true).toString().padStart(4, "0")}`);
            break;
        }
        a += operandSize(k);
      }
      const bytes = Array.from(p.code.subarray(pc, pc + size), hex).join(" ");
      out.push(`  ${pc.toString().padStart(4, "0")}  ${bytes.padEnd(15)}  ${o.name}${parts.length ? " " + parts.join(" ") : ""}`);
      pc += size;
    }
  });
  return out.join("\n");
}

export function hexDump(bytes: Uint8Array, width = 16): string {
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += width)
    lines.push(`${i.toString(16).padStart(4, "0")}  ${Array.from(bytes.subarray(i, i + width), hex).join(" ")}`);
  return lines.join("\n");
}
