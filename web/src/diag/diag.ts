// Robot test page served by the ESP at /diag (docs/device-diag.md).
import "./diag.css";

interface Diag {
  fw: string;
  uptimeMs: number;
  wifi: { ssid: string; ip: string; rssi: number; ap: string; apActive: boolean };
  cloud: string;
  robot: { state: string; name: string; addr: string; rssi: number };
  sensors: { ir: number[]; irOn: number[]; irOff: number[]; touch: number; ageMs: number; packets: number };
  raw: { sensors: string; motors: string };
  vm: string;
  program: { title: string; revision: number } | null;
  calib: { ir: { dark: number; light: number }[] } | null;
  test: boolean;
  scan: { name: string; addr: string; rssi: number }[];
  gatt: { service: string; chars: { uuid: string; props: string }[] }[];
  log: string[];
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ROBOT: Record<string, [string, string]> = {
  connected: ["połączony", "ok"],
  scanning: ["szukam robota…", "warn"],
  connecting: ["łączę…", "warn"],
  disconnected: ["rozłączony", "bad"],
  idle: ["nie szuka", "bad"],
};
const VM: Record<string, [string, string]> = {
  running: ["działa", "ok"],
  stopped: ["zatrzymany", "warn"],
  waiting: ["czeka na robota", "warn"],
  idle: ["brak programu", "warn"],
  error: ["błąd programu", "bad"],
};
const maxSeen = [100, 100];
let last: Diag | null = null;

function badge(el: HTMLElement, [text, kind]: [string, string]) {
  el.textContent = text;
  el.className = "badge " + kind;
}

function toast(text: string, bad = false) {
  const t = $("toast");
  t.textContent = text;
  t.className = bad ? "bad" : "";
  t.hidden = false;
  clearTimeout((toast as unknown as { t: number }).t);
  (toast as unknown as { t: number }).t = window.setTimeout(() => (t.hidden = true), 2500);
}

async function post(path: string, body: object = {}) {
  try {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ ok: r.ok }));
    if (!j.ok) toast(j.error || "Nie udało się", true);
    poll();
    return !!j.ok;
  } catch {
    toast("Brak połączenia z robotem", true);
    return false;
  }
}

function render(d: Diag) {
  last = d;
  badge($("robotState"), ROBOT[d.robot.state] ?? [d.robot.state, "warn"]);
  $("robotInfo").textContent = d.robot.state === "connected" ? `${d.robot.name} · sygnał ${d.robot.rssi} dBm` : "";

  for (let i = 0; i < 2; i++) {
    const box = $(`ir${i}`);
    const v = d.sensors.ir[i] ?? 0;
    maxSeen[i] = Math.max(maxSeen[i], v, d.calib?.ir[i]?.light ?? 0);
    box.querySelector(".val")!.textContent = d.sensors.ageMs < 0 ? "–" : String(v);
    (box.querySelector(".bar i") as HTMLElement).style.width = `${Math.max(0, Math.min(100, (v / maxSeen[i]) * 100))}%`;
    const c = d.calib?.ir[i];
    const th = box.querySelector(".th") as HTMLElement;
    const sees = box.querySelector(".sees")!;
    if (c) {
      const t = (c.dark + c.light) / 2;
      th.style.left = `${Math.min(100, (t / maxSeen[i]) * 100)}%`;
      th.hidden = false;
      sees.textContent = v > t ? "widzi" : "nie widzi";
      sees.className = "sees " + (v > t ? "on" : "");
    } else {
      th.hidden = true;
      sees.textContent = "";
    }
  }
  $("touch").querySelector(".val")!.textContent = d.sensors.ageMs < 0 ? "–" : d.sensors.touch ? "✋ wciśnięty" : "puszczony";
  $("sensorAge").textContent =
    d.sensors.ageMs < 0
      ? "Robot nie przysłał jeszcze odczytów."
      : `Odczyt sprzed ${d.sensors.ageMs} ms · pakietów: ${d.sensors.packets}`;

  badge($("vmState"), VM[d.vm] ?? [d.vm, "warn"]);
  $("program").textContent = d.program ? `${d.program.title} · wersja ${d.program.revision}` : "nic nie wgrano";

  const canTest = d.vm !== "running" && d.robot.state === "connected";
  for (const b of $("tests").querySelectorAll<HTMLButtonElement>("button:not(#stopAll)")) b.disabled = !canTest;
  $("testHint").textContent =
    d.robot.state !== "connected"
      ? "Robot nie jest połączony."
      : d.vm === "running"
        ? "Najpierw zatrzymaj program (wyżej), żeby testować silniki."
        : "Robot jest gotowy do testów.";

  $("tech").textContent = [
    `Oprogramowanie: ${d.fw} · działa od ${Math.round(d.uptimeMs / 1000)} s`,
    `WiFi: ${d.wifi.ssid || "—"} ${d.wifi.ip || ""} (${d.wifi.rssi} dBm) · sieć robota: ${d.wifi.ap}${d.wifi.apActive ? " (włączona)" : ""}`,
    `Chmura: ${d.cloud}`,
    `Robot: ${d.robot.name || "—"} ${d.robot.addr || ""}`,
    `IR wł./wył.: ${d.sensors.irOn.join(", ")} / ${d.sensors.irOff.join(", ")}`,
    `Ostatni pakiet czujników: ${d.raw.sensors || "—"}`,
    `Ostatni pakiet silników:  ${d.raw.motors || "—"}`,
  ].join("\n");
  $("scan").textContent = d.scan.length ? d.scan.map((s) => `${s.name || "(bez nazwy)"}  ${s.addr}  ${s.rssi} dBm`).join("\n") : "—";
  $("gatt").textContent = d.gatt.length
    ? d.gatt.map((s) => `${s.service}\n${s.chars.map((c) => `  ${c.uuid}  [${c.props}]`).join("\n")}`).join("\n")
    : "—";
  const log = $("log");
  const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 4;
  log.textContent = d.log.join("\n");
  if (atBottom) log.scrollTop = log.scrollHeight;
}

// ---------------------------------------------------------------- report ---

// The page is plain http on the ESP, where navigator.clipboard is unavailable: copy from a
// selected textarea (works in Safari and Chrome); the text stays visible for manual copying.
$("reportBtn").addEventListener("click", async () => {
  const ta = $<HTMLTextAreaElement>("reportText");
  let body: string;
  try {
    body = JSON.stringify(await (await fetch("/api/diag", { cache: "no-store" })).json(), null, 1);
  } catch (e) {
    body = `nie udało się pobrać /api/diag: ${(e as Error).message}`;
  }
  ta.value = `RoboMaker – raport ESP\n${new Date().toISOString()} · ${location.host} · ${navigator.userAgent}\n\n${body}`;
  ta.hidden = false;
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, ta.value.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    /* manual copy */
  }
  $("reportBtn").textContent = ok ? "✓ Skopiowano – wklej w wiadomości" : "Zaznacz tekst poniżej i skopiuj";
});

let busy = false;
async function poll() {
  if (busy) return;
  busy = true;
  try {
    render(await (await fetch("/api/diag", { cache: "no-store" })).json());
  } catch {
    badge($("robotState"), ["brak połączenia z ESP", "bad"]);
  } finally {
    busy = false;
  }
}

// ---------------------------------------------------------------- controls ---

const power = () => Number($<HTMLInputElement>("power").value);
$("power").addEventListener("input", () => ($("powerVal").textContent = `${power()}%`));
for (let m = 0; m < 3; m++) {
  const row = document.createElement("div");
  row.className = "motor";
  row.innerHTML = `<b>M${m + 1}</b><button data-dir="-1">↺ w lewo</button><button data-dir="1">↻ w prawo</button>`;
  for (const b of row.querySelectorAll<HTMLButtonElement>("button"))
    b.addEventListener("click", () =>
      post("/api/diag/motor", { m, power: power() * Number(b.dataset.dir), ms: Number($<HTMLSelectElement>("ms").value) }),
    );
  $("motors").append(row);
}
$("stopAll").addEventListener("click", () => post("/api/diag/stop"));
$("soundPlay").addEventListener("click", () => post("/api/diag/sound", { id: Number($<HTMLInputElement>("sound").value) }));
$("soundStop").addEventListener("click", () => post("/api/diag/sound", { stop: true }));
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-vm]"))
  b.addEventListener("click", () => post("/api/diag/vm", { action: b.dataset.vm }));
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-post]"))
  b.addEventListener("click", async () => {
    if (b.dataset.post!.endsWith("scan")) toast("Szukam przez ~5 s…");
    await post(b.dataset.post!);
  });

poll();
setInterval(() => !document.hidden && poll(), 250);
export { last };
