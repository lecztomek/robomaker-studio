import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // works on GitHub Pages under /<repo>/
  server: { fs: { allow: [".."] } }, // shared/robovm lives outside web/
  build: { chunkSizeWarningLimit: 1500 }, // Blockly is big
});
