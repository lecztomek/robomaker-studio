import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_PANEL, fits, relayout, screenOf, setScreen } from "../src/panel/model.ts";
import type { Panel } from "../src/panel/model.ts";

const old = (): Panel => ({
  cols: 12,
  rows: 7,
  widgets: [
    { id: 0, type: "button", label: "A", x: 0, y: 0, w: 2, h: 2 },
    { id: 1, type: "slider", label: "S", x: 7, y: 0, w: 5, h: 1 },
    { id: 2, type: "button", label: "B", x: 8, y: 5, w: 3, h: 2 },
  ],
});

test("screenOf: explicit, matching grid, or own size", () => {
  assert.equal(screenOf(EMPTY_PANEL), "phone-landscape");
  assert.equal(screenOf({ cols: 6, rows: 11, widgets: [] }), "phone-portrait");
  assert.equal(screenOf(old()), null);
});

test("setScreen keeps every widget inside the grid without overlaps", () => {
  for (const id of ["phone-landscape", "phone-portrait", "tablet-landscape", "tablet-portrait"] as const) {
    const p = old();
    const dropped = setScreen(p, id);
    assert.equal(p.widgets.length + dropped.length, 3);
    for (const w of p.widgets) assert.ok(fits(p, w, w.id), `${id}: ${w.label}`);
  }
});

test("relayout drops what cannot fit and does not change the panel", () => {
  const p: Panel = { cols: 4, rows: 2, widgets: [0, 1, 2].map((i) => ({ id: i, type: "button" as const, label: `b${i}`, x: 0, y: 0, w: 2, h: 2 })) };
  const r = relayout(p, 2, 1);
  assert.equal(r.widgets.length, 1);
  assert.equal(r.dropped.length, 2);
  assert.equal(p.cols, 4);
});
