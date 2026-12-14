// Builds parity test vectors: for every vectors/*.scenario writes
// <name>.rbc (program binary) and <name>.trace (expected trace from the TS VM).
// Usage: node tools/gen-vectors.ts [--check]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assemble } from "../src/assembler.ts";
import { encodeProgram } from "../src/format.ts";
import { parseScenario, runScenario } from "../src/trace.ts";

const dir = fileURLToPath(new URL("../vectors/", import.meta.url));
const check = process.argv.includes("--check");
let stale = 0;

for (const f of readdirSync(dir).filter((x) => x.endsWith(".scenario")).sort()) {
  const name = f.replace(/\.scenario$/, "");
  const scenario = parseScenario(readFileSync(join(dir, f), "utf8"));
  const { program } = assemble(readFileSync(join(dirname(join(dir, f)), scenario.program), "utf8"));
  const bin = encodeProgram(program);
  const trace = runScenario(program, scenario);
  const outputs: [string, Uint8Array | string][] = [
    [`${name}.rbc`, bin],
    [`${name}.trace`, trace],
  ];
  for (const [file, data] of outputs) {
    const path = join(dir, file);
    if (check) {
      let cur: Buffer | null = null;
      try {
        cur = readFileSync(path);
      } catch {}
      const want = typeof data === "string" ? Buffer.from(data) : Buffer.from(data);
      if (!cur || !cur.equals(want)) {
        console.error(`stale: ${file}`);
        stale++;
      }
    } else writeFileSync(path, data);
  }
  if (!check) console.log(`${name}: ${bin.length} B, ${trace.split("\n").length - 1} trace lines`);
}
if (check && stale) {
  console.error("run: node shared/robovm/tools/gen-vectors.ts");
  process.exit(1);
}
