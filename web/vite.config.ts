import { defineConfig } from "vite";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
let commit = "dev";
try {
  commit = execSync("git rev-parse --short HEAD").toString().trim();
} catch {}
const built = new Date().toISOString().slice(0, 10);

export default defineConfig({
  base: "./", // works on GitHub Pages under /<repo>/
  server: { fs: { allow: [".."] } }, // shared/robovm lives outside web/
  build: { chunkSizeWarningLimit: 1500 }, // Blockly is big
  define: { __APP_VERSION__: JSON.stringify(`v${pkg.version} · ${commit} · ${built}`) },
});
