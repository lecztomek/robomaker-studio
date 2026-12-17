// Renders a panel. "live" mode: widgets work (touch, mouse, keyboard) and
// report input; "edit" mode: widgets can be selected and dragged on the grid.
// Plain DOM, no dependencies – reused later by the page the ESP serves.
import type { Panel, Widget } from "./model.ts";
import { fits, initialValue, keyName } from "./model.ts";

export interface PanelViewOptions {
  mode: "live" | "edit";
  onInput?: (id: number, value: number) => void;
  onSelect?: (id: number | null) => void;
  onMove?: (id: number, x: number, y: number) => void;
  selected?: number | null;
}

interface Item {
  widget: Widget;
  el: HTMLElement;
  set: (v: number) => void;
}

export class PanelView {
  readonly values = new Map<number, number>();
  private readonly items = new Map<number, Item>();
  private readonly grid: HTMLElement;
  private readonly keysDown = new Set<string>();
  private readonly cleanup: (() => void)[] = [];
  private readonly panel: Panel;
  private readonly opts: PanelViewOptions;

  constructor(container: HTMLElement, panel: Panel, opts: PanelViewOptions) {
    this.panel = panel;
    this.opts = opts;
    container.innerHTML = "";
    this.grid = document.createElement("div");
    this.grid.className = `panel-grid ${opts.mode}`;
    this.grid.style.gridTemplateColumns = `repeat(${panel.cols}, 1fr)`;
    this.grid.style.gridTemplateRows = `repeat(${panel.rows}, 1fr)`;
    this.grid.style.aspectRatio = `${panel.cols} / ${panel.rows}`;
    // Tall (portrait) panels must not grow past the window height.
    this.grid.style.maxWidth = `min(900px, calc((100vh - 230px) * ${panel.cols / panel.rows}))`;
    if (opts.mode === "edit") this.grid.style.backgroundSize = `calc(100% / ${panel.cols}) calc(100% / ${panel.rows})`;
    container.append(this.grid);
    for (const w of panel.widgets) this.add(w);
    if (opts.mode === "live") this.bindKeys();
    else this.bindEditing();
  }

  destroy(): void {
    for (const c of this.cleanup) c();
  }

  // Value from the program or a sensor binding (outputs) or from outside.
  set(id: number, value: number): void {
    const item = this.items.get(id);
    if (!item || this.values.get(id) === value) return;
    this.values.set(id, value);
    item.set(value);
  }

  private input(id: number, value: number): void {
    if (this.values.get(id) === value) return;
    this.values.set(id, value);
    this.items.get(id)?.set(value);
    this.opts.onInput?.(id, value);
  }

  private add(w: Widget): void {
    const el = document.createElement("div");
    el.className = `widget ${w.type}`;
    el.dataset.id = String(w.id);
    el.style.gridColumn = `${w.x + 1} / span ${w.w}`;
    el.style.gridRow = `${w.y + 1} / span ${w.h}`;
    if (this.opts.selected === w.id) el.classList.add("selected");
    const live = this.opts.mode === "live";
    const label = `<span class="label">${escapeHtml(w.label)}</span>`;
    const key = w.key ? `<span class="key">${escapeHtml(keyName(w.key))}</span>` : "";
    let set: (v: number) => void = () => {};

    switch (w.type) {
      case "button": {
        el.innerHTML = `<button type="button">${label}${key}</button>`;
        const btn = el.querySelector("button")!;
        set = (v) => btn.classList.toggle("on", v !== 0);
        if (live) {
          btn.addEventListener("pointerdown", (e) => {
            btn.setPointerCapture(e.pointerId);
            this.input(w.id, 1);
          });
          for (const ev of ["pointerup", "pointercancel"]) btn.addEventListener(ev, () => this.input(w.id, 0));
        }
        break;
      }
      case "toggle": {
        el.innerHTML = `<label><span class="switch"><span></span></span>${label}${key}</label>`;
        const sw = el.querySelector(".switch")!;
        set = (v) => sw.classList.toggle("on", v !== 0);
        if (live) el.addEventListener("click", () => this.input(w.id, this.values.get(w.id) ? 0 : 1));
        break;
      }
      case "slider": {
        el.innerHTML = `${label}<input type="range" min="${w.min ?? 0}" max="${w.max ?? 100}" step="${w.step ?? 1}"><span class="out"></span>`;
        const r = el.querySelector("input")!;
        const out = el.querySelector(".out")!;
        r.disabled = !live;
        set = (v) => {
          r.value = String(v);
          out.textContent = String(v);
        };
        r.addEventListener("input", () => this.input(w.id, Number(r.value)));
        break;
      }
      case "number": {
        el.innerHTML = `${label}<input type="number" min="${w.min ?? 0}" max="${w.max ?? 100}" step="${w.step ?? 1}">`;
        const n = el.querySelector("input")!;
        n.disabled = !live;
        set = (v) => {
          if (document.activeElement !== n) n.value = String(v);
        };
        n.addEventListener("change", () => {
          const v = Math.max(w.min ?? -Infinity, Math.min(w.max ?? Infinity, Number(n.value) || 0));
          n.value = String(v);
          this.input(w.id, v);
        });
        break;
      }
      case "lamp": {
        el.innerHTML = `<span class="bulb"></span>${label}`;
        const bulb = el.querySelector(".bulb")!;
        set = (v) => bulb.classList.toggle("on", v !== 0);
        break;
      }
      case "display": {
        el.innerHTML = `${label}<span class="digits">0</span>`;
        const d = el.querySelector(".digits")!;
        set = (v) => (d.textContent = formatNumber(v));
        break;
      }
    }
    this.grid.append(el);
    this.items.set(w.id, { widget: w, el, set });
    const v0 = initialValue(w);
    this.values.set(w.id, v0);
    set(v0);
  }

  private bindKeys(): void {
    const byKey = (k: string) => this.panel.widgets.filter((w) => w.key && w.key.toLowerCase() === k.toLowerCase());
    const down = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest?.("input, textarea, select, .blocklyWidgetDiv, .blocklyHtmlInput")) return;
      const ws = byKey(e.key);
      if (!ws.length) return;
      e.preventDefault();
      if (this.keysDown.has(e.key)) return; // auto-repeat
      this.keysDown.add(e.key);
      for (const w of ws) {
        if (w.type === "button") this.input(w.id, 1);
        if (w.type === "toggle") this.input(w.id, this.values.get(w.id) ? 0 : 1);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (!this.keysDown.delete(e.key)) return;
      for (const w of byKey(e.key)) if (w.type === "button") this.input(w.id, 0);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    this.cleanup.push(() => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    });
  }

  /** Edit mode: highlight the selected widget. */
  select(id: number | null): void {
    for (const [wid, it] of this.items) it.el.classList.toggle("selected", wid === id);
  }

  private bindEditing(): void {
    let drag: { id: number; dx: number; dy: number; el: HTMLElement } | null = null;
    const cell = (e: PointerEvent) => {
      const r = this.grid.getBoundingClientRect();
      return {
        x: Math.floor(((e.clientX - r.left) / r.width) * this.panel.cols),
        y: Math.floor(((e.clientY - r.top) / r.height) * this.panel.rows),
      };
    };
    this.grid.addEventListener("pointerdown", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".widget");
      if (!el) {
        this.opts.onSelect?.(null);
        return;
      }
      e.preventDefault();
      const w = this.items.get(Number(el.dataset.id))!.widget;
      const c = cell(e);
      drag = { id: w.id, dx: c.x - w.x, dy: c.y - w.y, el };
      this.grid.setPointerCapture(e.pointerId);
      this.opts.onSelect?.(w.id);
    });
    this.grid.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const w = this.items.get(drag.id)!.widget;
      const c = cell(e);
      const x = c.x - drag.dx;
      const y = c.y - drag.dy;
      if ((x !== w.x || y !== w.y) && fits(this.panel, { x, y, w: w.w, h: w.h }, w.id)) {
        w.x = x;
        w.y = y;
        drag.el.style.gridColumn = `${x + 1} / span ${w.w}`;
        drag.el.style.gridRow = `${y + 1} / span ${w.h}`;
      }
    });
    this.grid.addEventListener("pointerup", () => {
      if (!drag) return;
      const w = this.items.get(drag.id)!.widget;
      this.opts.onMove?.(w.id, w.x, w.y);
      drag = null;
    });
  }
}

function formatNumber(v: number): string {
  if (Number.isInteger(v)) return String(v);
  return String(Math.round(v * 100) / 100);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
