import "./style.css";
import "./panel/panel.css";
import * as Blockly from "blockly";
import * as pl from "blockly/msg/pl";
import { BLOCK_DEFS, TOOLBOX, setPanelProvider } from "./blocks.ts";
import type { Panel } from "./panel/model.ts";
import { EMPTY_PANEL, WIDGETS } from "./panel/model.ts";
import { PanelView } from "./panel/view.ts";
import { Designer } from "./panel/designer.ts";
import { compile } from "./compiler.ts";
import type { CompileResult, WorkspaceJson } from "./compiler.ts";
import { EXAMPLES } from "./examples.ts";
import { DEFAULT_SETTINGS, irThreshold } from "./settings.ts";
import type { ProjectSettings } from "./settings.ts";
import { RoboVM } from "../../shared/robovm/src/vm.ts";
import { SimHost } from "../../shared/robovm/src/sim.ts";
import { CloudUi } from "./cloud/ui.ts";
import type { ProjectData } from "./cloud/cloud.ts";
import { encodeProgram } from "../../shared/robovm/src/format.ts";
import { disassemble, hexDump } from "../../shared/robovm/src/disassembler.ts";

// ---------------------------------------------------------------- state ---

interface Project {
  id?: string; // cloud project id (when signed in)
  title: string;
  blocks: WorkspaceJson;
  panel: Panel;
  settings: ProjectSettings;
}

const STORAGE_KEY = "robomaker.project";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function loadProject(): Project {
  try {
    const p = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "");
    if (p?.blocks)
      return {
        id: p.id,
        title: p.title ?? "Mój projekt",
        blocks: p.blocks,
        panel: p.panel ?? structuredClone(EMPTY_PANEL),
        settings: { ...structuredClone(DEFAULT_SETTINGS), ...p.settings },
      };
  } catch {}
  const e = EXAMPLES[0];
  return { title: e.title, blocks: e.blocks, panel: structuredClone(e.panel ?? EMPTY_PANEL), settings: structuredClone(DEFAULT_SETTINGS) };
}

let project = loadProject();
let cloudUi: CloudUi | null = null; // created at the end
declare const __APP_VERSION__: string;
document.getElementById("appVersion")!.textContent = __APP_VERSION__;
let compiled: CompileResult | null = null;
let runningAsm = ""; // program currently in the simulator

// --------------------------------------------------------------- editor ---

Blockly.setLocale(pl as unknown as Record<string, string>);
Blockly.defineBlocksWithJsonArray(BLOCK_DEFS);
setPanelProvider(() => project.panel);

// Phones: categories in a row above the blocks (a side column eats a third of the width), smaller blocks.
const PHONE = matchMedia("(max-width: 760px)").matches;
const workspace = Blockly.inject("blockly", {
  toolbox: TOOLBOX as Blockly.utils.toolbox.ToolboxDefinition,
  horizontalLayout: PHONE,
  renderer: "zelos",
  media: "./blockly-media/", // bundled, no external requests
  trashcan: true,
  zoom: { controls: true, wheel: true, startScale: PHONE ? 0.6 : 0.8 },
  move: { scrollbars: true, drag: true, wheel: true },
  grid: { spacing: 24, length: 2, colour: "#e3e7f0", snap: true },
});

function loadBlocks(blocks: WorkspaceJson) {
  workspace.clear();
  Blockly.serialization.workspaces.load(blocks as object, workspace);
}

function save() {
  project.blocks = Blockly.serialization.workspaces.save(workspace) as WorkspaceJson;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
  cloudUi?.changed();
}

function recompile() {
  compiled = compile(Blockly.serialization.workspaces.save(workspace) as WorkspaceJson, project.settings, project.panel);
  const box = $("problems");
  box.innerHTML = "";
  for (const e of compiled.errors) box.append(Object.assign(document.createElement("div"), { textContent: "⚠ " + e }));
  for (const w of compiled.warnings)
    box.append(Object.assign(document.createElement("div"), { className: "warn", textContent: "ℹ " + w }));
  if (vm && vm.state === "running")
    setStatus(compiled.asm === runningAsm ? "Działa" : "Działa (zmieniono bloczki – uruchom ponownie)", "running");
}

let changeTimer = 0;
workspace.addChangeListener((e) => {
  if (e.isUiEvent) return;
  clearTimeout(changeTimer);
  changeTimer = window.setTimeout(() => {
    save();
    recompile();
  }, 250);
});

const titleInput = $<HTMLInputElement>("title");
titleInput.value = project.title;
titleInput.addEventListener("input", () => {
  project.title = titleInput.value;
  save();
});

const examples = $<HTMLSelectElement>("examples");
EXAMPLES.forEach((e, i) => examples.append(new Option(e.title, String(i))));
examples.addEventListener("change", () => {
  const e = EXAMPLES[Number(examples.value)];
  examples.value = "";
  if (!e) return;
  const signedIn = cloudUi?.signedIn() ?? false;
  const q = signedIn
    ? `Otworzyć przykład „${e.title}” jako nowy projekt?`
    : `Wczytać przykład „${e.title}”? Obecne bloczki zostaną zastąpione.`;
  if (!confirm(`${q}\n\n${e.description}`)) return;
  const data = { blocks: e.blocks, panel: structuredClone(e.panel ?? EMPTY_PANEL), settings: structuredClone(DEFAULT_SETTINGS) };
  if (signedIn) cloudUi!.openNew(e.title, data);
  else openProject(e.title, data, undefined);
});

// ------------------------------------------------------------ simulator ---

let host = new SimHost();
let vm: RoboVM | null = null;
let timer = 0;
let t0 = 0;
const irValue = [0, 0];
let touchHeld = false;

const ERROR_TEXT: Record<string, string> = {
  STACK_OVERFLOW: "za dużo danych naraz (przepełnienie stosu)",
  STACK_UNDERFLOW: "błąd wewnętrzny programu",
  CALL_DEPTH: "za głębokie wywołania Moich bloczków (czy bloczek nie wywołuje sam siebie?)",
  BAD_OPCODE: "uszkodzony program",
};

function setStatus(text: string, cls = "") {
  const s = $("status");
  s.textContent = text;
  s.className = "status " + cls;
}

function log(text: string) {
  const c = $("console");
  c.textContent += text + "\n";
  c.scrollTop = c.scrollHeight;
}

function run() {
  stop();
  recompile();
  if (!compiled?.result) {
    setStatus("Nie można uruchomić – popraw bloczki", "error");
    return;
  }
  $("console").textContent = "";
  runningAsm = compiled.asm;
  host = new SimHost();
  const seen = { log: 0, sound: 0 };
  for (const [id, v] of livePanel.values) host.panel.set(id, v);
  vm = new RoboVM(compiled.result.program, host, (Math.random() * 0xffffffff) >>> 0);
  t0 = performance.now();
  vm.start(0);
  setStatus("Działa", "running");
  $<HTMLButtonElement>("run").disabled = true;
  $<HTMLButtonElement>("stop").disabled = false;
  timer = window.setInterval(() => {
    if (!vm) return;
    const now = Math.floor(performance.now() - t0);
    host.now = now;
    host.irOn = [...irValue];
    host.touch[0] = touchHeld || $<HTMLInputElement>("touchLock").checked;
    vm.tick(now);
    for (; seen.log < host.log.length; seen.log++) log(host.log[seen.log]);
    const sounds = host.calls.filter((c) => c.name === "sound.play");
    for (; seen.sound < sounds.length; seen.sound++) log(`🔊 dźwięk ${sounds[seen.sound].args[1]}`);
    if (host.calls.length > 5000) host.calls.splice(0, host.calls.length - 1000), (seen.sound = 0);
    if (vm.state === "error") {
      setStatus(`Błąd: ${ERROR_TEXT[vm.error!.name] ?? vm.error!.name}`, "error");
      finish();
    } else if (vm.state === "stopped") {
      setStatus("Program zakończony");
      finish();
    }
  }, 4);
}

function finish() {
  clearInterval(timer);
  vm = null;
  $<HTMLButtonElement>("run").disabled = false;
  $<HTMLButtonElement>("stop").disabled = true;
}

function stop() {
  if (!vm) return;
  vm.stop();
  setStatus("Zatrzymany");
  finish();
}

$("run").addEventListener("click", run);
$("stop").addEventListener("click", stop);

// Motors view.
const motorsBox = $("motors");
const motorEls = [0, 1, 2].map((i) => {
  const row = document.createElement("div");
  row.className = "meter";
  row.innerHTML = `<span>M${i + 1}</span><div class="bar"><div class="fill"></div></div><span class="value">0 %</span>`;
  motorsBox.append(row);
  return { fill: row.querySelector<HTMLElement>(".fill")!, value: row.querySelector<HTMLElement>(".value")! };
});

// Sensors view.
const sensorsBox = $("sensors");
const sensorEls = [0, 1].map((i) => {
  const el = document.createElement("div");
  el.className = "sensor";
  el.innerHTML = `<div class="head"><span>IR ${i + 1} <span class="badge">nie widzi</span></span><span class="value">0</span></div>
    <input type="range" min="0" max="1000" value="0" aria-label="IR ${i + 1}">`;
  sensorsBox.append(el);
  const range = el.querySelector<HTMLInputElement>("input")!;
  range.addEventListener("input", () => (irValue[i] = Number(range.value)));
  return { badge: el.querySelector<HTMLElement>(".badge")!, value: el.querySelector<HTMLElement>(".value")!, range };
});

const touchBtn = $<HTMLButtonElement>("touch");
const press = (v: boolean) => {
  touchHeld = v;
  touchBtn.classList.toggle("pressed", v);
};
touchBtn.addEventListener("pointerdown", () => press(true));
for (const ev of ["pointerup", "pointerleave", "pointercancel"]) touchBtn.addEventListener(ev, () => press(false));

function render() {
  for (let i = 0; i < 3; i++) {
    const p = vm ? Math.round(host.power(i)) : 0;
    const w = Math.min(50, Math.abs(p) / 2);
    motorEls[i].fill.style.left = p >= 0 ? "50%" : `${50 - w}%`;
    motorEls[i].fill.style.width = `${w}%`;
    motorEls[i].value.textContent = `${p} %`;
  }
  sensorEls.forEach((s, i) => {
    const sees = irValue[i] > irThreshold(project.settings.ir[i]);
    s.badge.textContent = sees ? "widzi" : "nie widzi";
    s.badge.classList.toggle("on", sees);
    s.value.textContent = String(irValue[i]);
  });
  for (const w of project.panel.widgets) {
    if (WIDGETS[w.type].input) continue;
    livePanel.set(w.id, outputValue(w.id, w.bind ?? ""));
  }
  requestAnimationFrame(render);
}
requestAnimationFrame(render);

// --------------------------------------------------------------- panel ---

// Value shown by an output widget: a sensor it is linked to, or the program.
function outputValue(id: number, bind: string): number {
  const touch = touchHeld || $<HTMLInputElement>("touchLock").checked;
  switch (bind) {
    case "ir0.sees":
    case "ir1.sees": {
      const i = bind === "ir0.sees" ? 0 : 1;
      return irValue[i] > irThreshold(project.settings.ir[i]) ? 1 : 0;
    }
    case "ir0.brightness":
    case "ir1.brightness": {
      const i = bind === "ir0.brightness" ? 0 : 1;
      const { dark, light } = project.settings.ir[i];
      return Math.round(Math.max(0, Math.min(100, ((irValue[i] - dark) * 100) / (light - dark || 1))));
    }
    case "touch":
      return touch ? 1 : 0;
  }
  return vm ? (host.panel.get(id) ?? 0) : 0;
}

let livePanel = new PanelView($("liveGrid"), project.panel, { mode: "live", onInput: panelInput });

function panelInput(id: number, value: number) {
  host.panel.set(id, value);
  vm?.emit(1, id, value);
}

const designer = new Designer($("designerGrid"), $("palette"), $("props"), () => project.panel, () => panelChanged());

function panelChanged() {
  save();
  livePanel.destroy();
  livePanel = new PanelView($("liveGrid"), project.panel, { mode: "live", onInput: panelInput });
  designer.render();
  // Refresh widget names shown in blocks.
  for (const b of workspace.getAllBlocks(false)) {
    const f = b.getField("WIDGET") as (Blockly.Field & { forceRerender?: () => void }) | null;
    f?.forceRerender?.();
  }
  recompile();
}

$("openPanel").addEventListener("click", () => $<HTMLDialogElement>("liveDialog").show());
$("closePanel").addEventListener("click", () => $<HTMLDialogElement>("liveDialog").close());

document.querySelectorAll<HTMLButtonElement>(".maintabs button[data-view]").forEach((b) =>
  b.addEventListener("click", () => {
    const view = b.dataset.view;
    document.querySelectorAll(".maintabs button[data-view]").forEach((x) => x.classList.toggle("active", x === b));
    $("blockly").hidden = view !== "program";
    $("designer").hidden = view !== "panel";
    $("calibration").hidden = view !== "calib";
    $("codeview").hidden = view !== "code";
    if (view === "panel") designer.render();
    else if (view === "calib") showCalibration();
    else if (view === "code") showCode();
    else Blockly.svgResize(workspace);
  }),
);

// ---------------------------------------------------------- code dialog ---

let codeTab = "listing";
function showCode() {
  recompile();
  const view = $("codeView");
  const info = $("codeInfo");
  if (!compiled?.result) {
    info.textContent = "Program ma błędy:";
    view.textContent = compiled?.errors.join("\n") ?? "";
    return;
  }
  const { program, symbols } = compiled.result;
  const bin = encodeProgram(program);
  info.textContent = `Do robota trafi ${bin.length} bajtów (kod: ${program.code.length} B).`;
  view.textContent =
    codeTab === "asm" ? compiled.asm : codeTab === "hex" ? hexDump(bin) : disassemble(program, symbols);
}
document.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((b) =>
  b.addEventListener("click", () => {
    codeTab = b.dataset.tab!;
    document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x === b));
    showCode();
  }),
);

// ------------------------------------------------------ settings dialog ---

function renderSettings() {
  const box = $("irSettings");
  box.innerHTML = "";
  project.settings.ir.forEach((s, i) => {
    const el = document.createElement("div");
    el.className = "irset";
    el.innerHTML = `<b>IR ${i + 1}</b>
      <label class="row">nie widzi: <input type="number" data-k="dark" value="${s.dark}"><button data-teach="dark">naucz</button></label>
      <label class="row">widzi: <input type="number" data-k="light" value="${s.light}"><button data-teach="light">naucz</button></label>`;
    el.querySelectorAll<HTMLInputElement>("input").forEach((inp) =>
      inp.addEventListener("change", () => {
        s[inp.dataset.k as "dark" | "light"] = Number(inp.value);
        save();
        recompile();
      }),
    );
    el.querySelectorAll<HTMLButtonElement>("button").forEach((btn) =>
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        s[btn.dataset.teach as "dark" | "light"] = irValue[i];
        save();
        recompile();
        renderSettings();
      }),
    );
    box.append(el);
  });
  const timeout = $<HTMLInputElement>("timeout");
  timeout.value = String(project.settings.untilTimeoutS);
  timeout.onchange = () => {
    project.settings.untilTimeoutS = Math.max(1, Number(timeout.value) || 5);
    save();
    recompile();
  };
}
function showCalibration() {
  $("settingsProject").textContent = `„${project.title}”`;
  renderSettings();
}

// ---------------------------------------------------------------- start ---

// ---------------------------------------------------------------- cloud ---

function programBase64(): string {
  recompile();
  if (!compiled?.result) return "";
  let s = "";
  for (const b of encodeProgram(compiled.result.program)) s += String.fromCharCode(b);
  return btoa(s);
}

function openProject(title: string, data: ProjectData, id?: string) {
  stop();
  project = {
    id,
    title,
    blocks: data.blocks as WorkspaceJson,
    panel: (data.panel as Panel) ?? structuredClone(EMPTY_PANEL),
    settings: { ...structuredClone(DEFAULT_SETTINGS), ...(data.settings as ProjectSettings) },
  };
  titleInput.value = title;
  loadBlocks(project.blocks);
  panelChanged();
  if (!$("calibration").hidden) showCalibration();
}

cloudUi = new CloudUi({
  current: () => ({
    id: project.id,
    title: project.title,
    data: { blocks: project.blocks, panel: project.panel, settings: project.settings },
  }),
  open: openProject,
  program: programBase64,
  setId: (id) => {
    project.id = id;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
  },
});

loadBlocks(project.blocks);
recompile();
