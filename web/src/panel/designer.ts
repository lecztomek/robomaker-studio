// Panel designer: palette, grid with drag & drop, properties of the selected widget.
import type { Panel, ScreenId, Widget, WidgetType } from "./model.ts";
import { BINDINGS, SCREENS, WIDGETS, addWidget, fits, keyName, relayout, screenOf, setScreen } from "./model.ts";
import { PanelView } from "./view.ts";

export class Designer {
  private selected: number | null = null;
  private view: PanelView | null = null;
  private readonly gridEl: HTMLElement;
  private readonly paletteEl: HTMLElement;
  private readonly propsEl: HTMLElement;
  private readonly screenEl: HTMLSelectElement | null;
  private readonly getPanel: () => Panel;
  private readonly onChange: () => void;

  constructor(gridEl: HTMLElement, paletteEl: HTMLElement, propsEl: HTMLElement, getPanel: () => Panel, onChange: () => void) {
    this.gridEl = gridEl;
    this.paletteEl = paletteEl;
    this.propsEl = propsEl;
    this.getPanel = getPanel;
    this.onChange = onChange;
    this.screenEl = document.querySelector<HTMLSelectElement>("#screenSelect");
    this.screenEl?.addEventListener("change", () => this.changeScreen(this.screenEl!.value as ScreenId));
    for (const [type, info] of Object.entries(WIDGETS) as [WidgetType, (typeof WIDGETS)[WidgetType]][]) {
      const b = document.createElement("button");
      b.textContent = `+ ${info.name}`;
      b.addEventListener("click", () => {
        const w = addWidget(this.getPanel(), type);
        if (!w) {
          alert("Brak miejsca na panelu – przesuń albo usuń inne elementy.");
          return;
        }
        this.selected = w.id;
        this.changed();
      });
      this.paletteEl.append(b);
    }
  }

  private changeScreen(id: ScreenId): void {
    const panel = this.getPanel();
    const { cols, rows } = SCREENS[id];
    const lost = relayout(panel, cols, rows).dropped;
    if (lost.length && !confirm(`${lost.length} element(y) nie zmieszczą się na tym ekranie i zostaną usunięte: ${lost.map((w) => w.label).join(", ")}. Kontynuować?`)) {
      this.render();
      return;
    }
    setScreen(panel, id);
    if (!panel.widgets.some((w) => w.id === this.selected)) this.selected = null;
    this.changed();
  }

  private renderScreen(): void {
    const sel = this.screenEl;
    if (!sel) return;
    const panel = this.getPanel();
    const current = screenOf(panel);
    sel.innerHTML = "";
    if (!current) sel.append(new Option(`własny ${panel.cols} × ${panel.rows}`, "", false, true));
    for (const [id, s] of Object.entries(SCREENS)) sel.append(new Option(s.name, id, false, id === current));
  }

  render(): void {
    this.renderScreen();
    this.view?.destroy();
    this.view = new PanelView(this.gridEl, this.getPanel(), {
      mode: "edit",
      selected: this.selected,
      onSelect: (id) => {
        // Do not rebuild the view here: a drag is starting on it.
        this.selected = id;
        this.view?.select(id);
        this.renderProps();
      },
      onMove: () => this.onChange(),
    });
    this.renderProps();
  }

  private changed(): void {
    this.onChange();
    this.render();
  }

  private renderProps(): void {
    const p = this.propsEl;
    p.innerHTML = "";
    const w = this.getPanel().widgets.find((x) => x.id === this.selected);
    if (!w) {
      p.innerHTML = `<p class="hint">Kliknij element na panelu, żeby go ustawić. Elementy przesuwasz, przeciągając je.</p>`;
      return;
    }
    const row = (label: string, control: HTMLElement) => {
      const l = document.createElement("label");
      l.className = "row";
      l.append(label, control);
      p.append(l);
    };
    const text = (value: string, onChange: (v: string) => void) => {
      const i = Object.assign(document.createElement("input"), { value });
      i.addEventListener("change", () => onChange(i.value));
      return i;
    };
    const number = (value: number | undefined, onChange: (v: number) => void) => {
      const i = Object.assign(document.createElement("input"), { type: "number", value: String(value ?? 0) });
      i.addEventListener("change", () => onChange(Number(i.value)));
      return i;
    };

    const head = document.createElement("div");
    head.className = "props-head";
    head.textContent = `${WIDGETS[w.type].name} · numer ${w.id}`;
    p.append(head);

    row(
      "Napis",
      text(w.label, (v) => {
        w.label = v;
        this.changed();
      }),
    );

    if (w.type === "button" || w.type === "toggle") {
      const k = document.createElement("button");
      k.textContent = w.key ? `klawisz: ${keyName(w.key)}` : "ustaw klawisz";
      k.addEventListener("click", (e) => {
        e.preventDefault();
        k.textContent = "naciśnij klawisz… (Esc – bez)";
        const once = (ev: KeyboardEvent) => {
          ev.preventDefault();
          window.removeEventListener("keydown", once, true);
          if (ev.key === "Escape") delete w.key;
          else w.key = ev.key;
          this.changed();
        };
        window.addEventListener("keydown", once, true);
      });
      row("Klawiatura", k);
    }

    if (w.type === "slider" || w.type === "number") {
      const set = (k: "min" | "max" | "step" | "value") => (v: number) => {
        w[k] = v;
        this.changed();
      };
      row("Od", number(w.min, set("min")));
      row("Do", number(w.max, set("max")));
      row("Co ile", number(w.step, set("step")));
      row("Na start", number(w.value ?? 0, set("value")));
    }

    if (w.type === "lamp" || w.type === "display") {
      const sel = document.createElement("select");
      for (const b of BINDINGS.filter((b) => b.for.includes(w.type))) sel.append(new Option(b.label, b.value, false, (w.bind ?? "") === b.value));
      sel.addEventListener("change", () => {
        w.bind = sel.value as Widget["bind"];
        this.changed();
      });
      row("Pokazuje", sel);
    }

    const size = (k: "w" | "h") => (v: number) => {
      const r = { x: w.x, y: w.y, w: w.w, h: w.h, [k]: Math.max(1, Math.round(v)) };
      if (fits(this.getPanel(), r, w.id)) w[k] = r[k];
      else alert("Nie mieści się – zrób miejsce obok.");
      this.changed();
    };
    row("Szerokość", number(w.w, size("w")));
    row("Wysokość", number(w.h, size("h")));

    const del = document.createElement("button");
    del.className = "danger";
    del.textContent = "Usuń element";
    del.addEventListener("click", () => {
      const panel = this.getPanel();
      panel.widgets = panel.widgets.filter((x) => x.id !== w.id);
      this.selected = null;
      this.changed();
    });
    p.append(del);
  }
}
