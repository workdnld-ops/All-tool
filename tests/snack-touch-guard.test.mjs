import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { protectPageGestures } from "../apps/snack-ledger/touch-guard.mjs";

test("snack touch guard blocks zoom and page selection while preserving editing and normal scroll", t => {
  const listeners = new Map();
  globalThis.document = { addEventListener: (name, handler, options) => listeners.set(name, { handler, options }) };
  t.after(() => { delete globalThis.document; });
  let resets = 0;
  protectPageGestures(() => resets++);
  const dispatch = (name, fields = {}) => {
    let prevented = false;
    const { handler, options } = listeners.get(name);
    assert.equal(options.passive, false);
    handler({ cancelable: true, target: { closest: () => null }, preventDefault: () => { prevented = true; }, ...fields });
    return prevented;
  };
  for (const name of ["gesturestart", "gesturechange", "gestureend"]) assert.equal(dispatch(name), true);
  assert.equal(dispatch("touchstart", { touches: [{}, {}] }), true);
  assert.equal(dispatch("touchmove", { touches: [{}] }), false);
  assert.equal(dispatch("touchmove", { touches: [{}, {}] }), true);
  assert.equal(resets, 5);
  for (const name of ["dblclick", "contextmenu", "selectstart"]) {
    assert.equal(dispatch(name), true);
    assert.equal(dispatch(name, { target: { closest: () => ({}) } }), false);
  }
  assert.equal(dispatch("wheel", { ctrlKey: true }), true);
  assert.equal(dispatch("wheel", { ctrlKey: false }), false);
});

test("snack page declares no page scaling and no pinch-zoom in its gesture styles", () => {
  const html = readFileSync(new URL("../apps/snack-ledger/index.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("../apps/snack-ledger/styles.css", import.meta.url), "utf8");
  const app = readFileSync(new URL("../apps/snack-ledger/app.mjs", import.meta.url), "utf8");
  assert.match(html, /maximum-scale=1, user-scalable=no/);
  assert.doesNotMatch(css, /touch-action:[^;}]*pinch-zoom/);
  assert.match(css, /input,textarea\{[^}]*user-select:text/);
  assert.match(app, /protectPageGestures\(entrySwipe\.reset\)/);
});
