// Builds the panel page the ESP serves as ONE self-contained HTML file (docs/device-panel.md).
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  plugins: [viteSingleFile()],
  build: {
    outDir: "dist-panel",
    emptyOutDir: true,
    rollupOptions: { input: "panel.html" },
  },
});
