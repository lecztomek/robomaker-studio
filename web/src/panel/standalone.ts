// The control panel page served by the robot (ESP): docs/device-panel.md.
// Built into one gzip'd HTML file and embedded in the firmware (npm run esp-pages).
import "./panel.css";
import "./standalone.css";
import type { Panel } from "./model.ts";
import { PanelView } from "./view.ts";

interface PanelInfo {
  title: string;
  revision: number;
  panel: Panel | null;
  ws?: number;
}

interface State {
  t: "state";
  values: Record<string, number>;
  vm?: string;
  robot?: boolean;
}

const $ = (id: string) => document.getElementById(id)!;
const VM_TEXT: Record<string, string> = { running: "działa", idle: "czeka", stopped: "zatrzymany", waiting: "czeka na robota", error: "błąd programu" };

let view: PanelView | null = null;
let ratio = 12 / 7;
let ws: WebSocket | null = null;
let retry = 0;

function status(text: string, kind: "ok" | "warn" | "bad") {
  const el = $("status");
  el.textContent = text;
  el.className = "st " + kind;
}

function message(text: string) {
  $("msg").hidden = !text;
  $("msg").textContent = text;
}

// The robot's current pairing code: whoever has it can join the robot on the website.
async function pollCode() {
  try {
    const s = await (await fetch("/api/status", { cache: "no-store" })).json();
    const code: string = s.cloud?.code ?? "";
    $("code").textContent = code;
    $("codeBtn").hidden = !code;
  } catch {
    /* keep the last one */
  }
  setTimeout(pollCode, 30000);
}
$("codeBtn").addEventListener("click", () =>
  alert(
    `Kod robota: ${$("code").textContent}\n\nKto chce też używać tego robota, wpisuje ten kod na stronie RoboMaker Studio → 🤖 Roboty. Kod zmienia się co kilkanaście minut.`,
  ),
);
pollCode();

async function load() {
  let info: PanelInfo;
  try {
    info = await (await fetch("/api/panel", { cache: "no-store" })).json();
  } catch {
    status("brak połączenia z robotem", "bad");
    setTimeout(load, 2000);
    return;
  }
  document.title = `${info.title || "Panel"} – RoboMaker`;
  $("title").textContent = info.title ? `${info.title} · wersja ${info.revision}` : "Panel";
  view?.destroy();
  view = null;
  if (!info.panel || !info.panel.widgets.length) {
    message("Ten projekt nie ma panelu. Dodaj przyciski w zakładce 🎛 Panel i wgraj projekt na robota.");
  } else {
    message("");
    view = new PanelView($("grid"), info.panel, { mode: "live", onInput: send });
    ratio = info.panel.cols / info.panel.rows;
    fit();
  }
  connect(info.ws ?? 81);
}

function send(id: number, v: number) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "in", id, v }));
}

function connect(port: number) {
  ws?.close();
  const sock = new WebSocket(`ws://${location.hostname}:${port}/`);
  ws = sock;
  sock.onopen = () => {
    retry = 0;
    status("połączono", "ok");
  };
  // Heartbeat: the robot releases our buttons if it hears nothing for 1.5 s (docs/device-panel.md).
  const hb = setInterval(() => {
    if (sock.readyState === WebSocket.OPEN) sock.send('{"t":"hb"}');
  }, 500);
  sock.onmessage = (e) => {
    let m: State;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (m.t !== "state") return;
    for (const [id, v] of Object.entries(m.values)) view?.set(Number(id), v);
    const vm = VM_TEXT[m.vm ?? ""] ?? m.vm ?? "";
    if (m.robot === false) status(`program ${vm} · robot niepołączony`, "warn");
    else status(`program ${vm}`, m.vm === "running" ? "ok" : m.vm === "error" ? "bad" : "warn");
    // Stopped (e.g. on the test page) or crashed: the panel's buttons do nothing – offer a restart.
    $("startBtn").hidden = !(m.vm === "stopped" || m.vm === "error");
  };
  sock.onclose = () => {
    clearInterval(hb);
    if (ws !== sock) return;
    status("rozłączono – łączę ponownie…", "bad");
    retry = Math.min(retry + 1, 5);
    setTimeout(() => (retry >= 3 ? load() : connect(port)), 500 * retry); // reload panel: maybe a new project
  };
}

/**
 * Fill the screen: cells may stretch slightly away from square, to absorb the differences
 * between phone models (the grid itself is shaped for the screen chosen in the designer). In portrait a wide panel stays
 * fitted and a hint suggests turning the phone.
 */
function fit() {
  const grid = $("grid").firstElementChild as HTMLElement | null;
  if (!grid) return;
  const box = $("grid").getBoundingClientRect();
  const w = box.width - 16, h = box.height - 16;
  const rows = 1, cols = ratio; // only the ratio matters: cell shape = (w / cols) / (h / rows)
  let gw = w, gh = h;
  const shape = gw / cols / (gh / rows);
  if (shape > MAX_STRETCH) gw = gh * ratio * MAX_STRETCH;
  else if (shape < 1 / MAX_STRETCH) gh = gw / ratio * MAX_STRETCH;
  grid.style.maxWidth = "none";
  grid.style.aspectRatio = "auto";
  grid.style.width = `${gw}px`;
  grid.style.height = `${gh}px`;
  const wrong = (ratio > 1.2 && box.height > box.width) || (ratio < 0.83 && box.width > box.height);
  $("rotate").textContent = ratio > 1 ? "↻ Obróć telefon poziomo – panel będzie większy" : "↻ Obróć telefon pionowo – panel będzie większy";
  $("rotate").hidden = !wrong;
}
const MAX_STRETCH = 1.15; // grids are shaped for the screen (designer "Ekran"); only small differences between models are stretched
window.addEventListener("resize", fit);
$("startBtn").addEventListener("click", async () => {
  const b = $("startBtn") as HTMLButtonElement;
  b.disabled = true;
  try {
    await fetch("/api/diag/vm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) });
  } finally {
    b.disabled = false;
  }
});
window.addEventListener("orientationchange", () => setTimeout(fit, 300)); // iOS reports the new size late

// A newly deployed project may change the panel: reload it when the page becomes visible again.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && ws?.readyState !== WebSocket.OPEN) load();
});

load();
