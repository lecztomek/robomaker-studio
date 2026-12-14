// Usage: node tools/asm.ts <file.rasm> [-o out.rbc] [--hex]
// Prints the listing; writes the binary with -o.
import { readFileSync, writeFileSync } from "node:fs";
import { assemble } from "../src/assembler.ts";
import { disassemble, hexDump } from "../src/disassembler.ts";
import { encodeProgram } from "../src/format.ts";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("-") && args[args.indexOf(a) - 1] !== "-o");
if (!file) {
  console.error("usage: node tools/asm.ts <file.rasm> [-o out.rbc] [--hex]");
  process.exit(2);
}
try {
  const { program, symbols } = assemble(readFileSync(file, "utf8"));
  const bin = encodeProgram(program);
  console.log(disassemble(program, symbols));
  console.log(`\n; binary: ${bin.length} bytes (header + tables ${bin.length - program.code.length} B, code ${program.code.length} B)`);
  if (args.includes("--hex")) console.log("\n" + hexDump(bin));
  const o = args.indexOf("-o");
  if (o >= 0) writeFileSync(args[o + 1], bin);
} catch (e) {
  console.error(`${file}: ${(e as Error).message}`);
  process.exit(1);
}
