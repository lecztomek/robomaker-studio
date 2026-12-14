// Generates firmware/lib/robovm/src/robovm_spec.h from spec.json.
// Usage: node tools/gen-cpp.ts [--check]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ERRORS, EVENTS, LIMITS, MAGIC, NATIVES, OPCODES, SPEC_VERSION, instructionSize } from "../src/spec.ts";

const out = fileURLToPath(new URL("../../../firmware/lib/robovm/src/robovm_spec.h", import.meta.url));
const ident = (s: string) => s.replace(/\.(\w)/g, (_, c: string) => c.toUpperCase()).replace(/^\w/, (c) => c.toUpperCase());

const lines = [
  "// GENERATED from shared/robovm/spec.json by shared/robovm/tools/gen-cpp.ts – do not edit.",
  "#pragma once",
  "",
  "#include <cstdint>",
  "",
  "namespace robovm {",
  "",
  `constexpr uint8_t kVersion = ${SPEC_VERSION};`,
  `constexpr char kMagic[5] = "${MAGIC}";`,
  `constexpr uint16_t kStackSize = ${LIMITS.stackSize};`,
  `constexpr uint8_t kCallDepth = ${LIMITS.callDepth};`,
  `constexpr uint8_t kThreads = ${LIMITS.threads};`,
  `constexpr uint16_t kSlice = ${LIMITS.slice};`,
  `constexpr uint16_t kMaxGlobals = ${LIMITS.globals};`,
  `constexpr uint16_t kMaxListElements = ${LIMITS.listElements};`,
  `constexpr uint32_t kMaxCodeSize = ${LIMITS.codeSize};`,
  "",
  "enum class Op : uint8_t {",
  ...OPCODES.map((o) => `  ${o.name} = 0x${o.code.toString(16).padStart(2, "0")},  // ${o.doc}`),
  "};",
  "",
  "// Instruction size in bytes (0 = invalid opcode).",
  "constexpr uint8_t kOpSize[256] = {",
  ...(() => {
    const sizes = new Array(256).fill(0);
    for (const o of OPCODES) sizes[o.code] = instructionSize(o);
    const rows: string[] = [];
    for (let i = 0; i < 256; i += 16) rows.push("  " + sizes.slice(i, i + 16).join(", ") + ",");
    return rows;
  })(),
  "};",
  "",
  "enum class Native : uint8_t {",
  ...NATIVES.map((n) => `  ${ident(n.name)} = ${n.id},  // ${n.name}(${n.args.join(", ")})${n.returns ? " -> number" : ""}`),
  "};",
  "",
  `constexpr uint8_t kNativeCount = ${NATIVES.length};`,
  `constexpr uint8_t kNativeArgc[kNativeCount] = {${NATIVES.map((n) => n.args.length).join(", ")}};`,
  `constexpr bool kNativeReturns[kNativeCount] = {${NATIVES.map((n) => n.returns).join(", ")}};`,
  `constexpr bool kNativeHost[kNativeCount] = {${NATIVES.map((n) => n.host).join(", ")}};`,
  `constexpr const char* kNativeName[kNativeCount] = {${NATIVES.map((n) => `"${n.name}"`).join(", ")}};`,
  "",
  "enum class Event : uint8_t {",
  ...EVENTS.map((e) => `  ${ident(e.name)} = ${e.code},`),
  "};",
  `constexpr uint8_t kEventCount = ${EVENTS.length};`,
  "",
  "enum class Error : uint8_t {",
  "  None = 0,",
  ...ERRORS.map((e) => `  ${e.name.split("_").map((w) => w[0] + w.slice(1).toLowerCase()).join("")} = ${e.code},`),
  "};",
  "",
  "}  // namespace robovm",
  "",
];
const text = lines.join("\n");

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(out, "utf8");
  } catch {}
  if (current !== text) {
    console.error(`${out} is out of date – run: node shared/robovm/tools/gen-cpp.ts`);
    process.exit(1);
  }
  console.log("robovm_spec.h is up to date");
} else {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  console.log(`wrote ${out}`);
}
