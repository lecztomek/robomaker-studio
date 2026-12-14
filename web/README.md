# Web app

Block editor (Blockly, Polish), compiler to RoboVM bytecode and a simulator.
Static site, published on GitHub Pages from `main`.

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # compiler tests (Node >= 22.18)
npm run build    # -> dist/
```

| File | Contents |
|---|---|
| `src/blocks.ts` | Block definitions and toolbox (see docs/blocks.md) |
| `src/compiler.ts` | Blockly JSON -> RoboVM assembly -> program |
| `src/settings.ts` | Sensor calibration and safety settings |
| `src/examples.ts` | Example projects |
| `src/main.ts` | Editor, simulator, dialogs |

Projects are saved in the browser (localStorage) until accounts (Firebase) arrive.
