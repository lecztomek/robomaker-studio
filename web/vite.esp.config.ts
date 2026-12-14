// Builds a page the ESP serves as ONE self-contained HTML file: PAGE=panel | diag
// (docs/device-panel.md, docs/device-diag.md).
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const page = process.env.PAGE ?? "panel";

export default defineConfig({
  plugins: [viteSingleFile()],
  build: {
    outDir: `dist-esp/${page}`,
    emptyOutDir: true,
    rollupOptions: { input: `${page}.html` },
  },
});
