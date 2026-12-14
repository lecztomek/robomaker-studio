// Panel model: what the user designs and what the ESP serves as panel.json.
// No dependencies – shared by the editor, the simulator and the ESP page.

export type WidgetType = "button" | "toggle" | "slider" | "number" | "lamp" | "display";

// Output widgets can show a sensor directly, without any program.
export type Binding = "" | "ir0.sees" | "ir1.sees" | "touch" | "ir0.brightness" | "ir1.brightness";

export interface Widget {
  id: number; // 0..255, used in panel events and panel.get/set
  type: WidgetType;
  label: string;
  x: number; // grid cell
  y: number;
  w: number;
  h: number;
  key?: string; // KeyboardEvent.key for buttons / toggles, e.g. "ArrowUp", " "
  min?: number; // slider / number
  max?: number;
  step?: number;
  value?: number; // starting value of a slider / number field
  bind?: Binding; // lamp / display
}

export interface Panel {
  cols: number;
  rows: number;
  widgets: Widget[];
}

export const EMPTY_PANEL: Panel = { cols: 12, rows: 7, widgets: [] };

export const WIDGETS: Record<WidgetType, { name: string; input: boolean; w: number; h: number; label: string }> = {
  button: { name: "Przycisk", input: true, w: 2, h: 2, label: "Przycisk" },
  toggle: { name: "Przełącznik", input: true, w: 3, h: 1, label: "Przełącznik" },
  slider: { name: "Suwak", input: true, w: 4, h: 1, label: "Suwak" },
  number: { name: "Pole liczbowe", input: true, w: 3, h: 1, label: "Liczba" },
  lamp: { name: "Lampka", input: false, w: 2, h: 1, label: "Lampka" },
  display: { name: "Wyświetlacz", input: false, w: 3, h: 1, label: "Wynik" },
};

export const BINDINGS: { value: Binding; label: string; for: WidgetType[] }[] = [
  { value: "", label: "— program —", for: ["lamp", "display"] },
  { value: "ir0.sees", label: "IR 1 widzi coś", for: ["lamp"] },
  { value: "ir1.sees", label: "IR 2 widzi coś", for: ["lamp"] },
  { value: "touch", label: "dotyk naciśnięty", for: ["lamp"] },
  { value: "ir0.brightness", label: "jasność IR 1", for: ["display"] },
  { value: "ir1.brightness", label: "jasność IR 2", for: ["display"] },
];

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: Widget) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function fits(panel: Panel, r: { x: number; y: number; w: number; h: number }, ignoreId = -1): boolean {
  if (r.x < 0 || r.y < 0 || r.x + r.w > panel.cols || r.y + r.h > panel.rows) return false;
  return panel.widgets.every((w) => w.id === ignoreId || !overlaps(r, w));
}

// Adds a widget of the given type at the first free place. Returns null when full.
export function addWidget(panel: Panel, type: WidgetType): Widget | null {
  const info = WIDGETS[type];
  const used = new Set(panel.widgets.map((w) => w.id));
  let id = 0;
  while (used.has(id)) id++;
  if (id > 255) return null;
  const same = panel.widgets.filter((w) => w.type === type).length;
  for (let y = 0; y + info.h <= panel.rows; y++)
    for (let x = 0; x + info.w <= panel.cols; x++) {
      const r = { x, y, w: info.w, h: info.h };
      if (fits(panel, r)) {
        const w: Widget = { id, type, label: same ? `${info.label} ${same + 1}` : info.label, ...r };
        if (type === "slider") Object.assign(w, { min: 0, max: 100, step: 1 });
        if (type === "number") Object.assign(w, { min: 0, max: 100, step: 1 });
        if (type === "lamp" || type === "display") w.bind = "";
        panel.widgets.push(w);
        return w;
      }
    }
  return null;
}

export function initialValue(w: Widget): number {
  if (w.type === "slider" || w.type === "number") return Math.max(w.min ?? 0, Math.min(w.max ?? 100, w.value ?? 0));
  return 0;
}

export function keyName(key: string): string {
  const names: Record<string, string> = {
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    " ": "spacja",
    Enter: "Enter",
  };
  return names[key] ?? key.toUpperCase();
}
