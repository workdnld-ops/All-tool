import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { departureForShift, bindDeparturePreview } from "../apps/schedule-record/view/departure-time.mjs";
import { overlayManualLeaves } from "../apps/schedule-record/manual-leave.mjs";

test("departure always uses the actual shift start minus ninety minutes", () => {
  for (const [time, expected, previousDay] of [
    ["10:00-19:00", "08:30", false],
    ["11:30-20:30", "10:00", false],
    ["13:05-22:05", "11:35", false],
    ["01:30-09:30", "00:00", false],
    ["00:15-08:15", "22:45", true],
  ]) {
    assert.deepEqual(departureForShift({ type: "shift", time }), { time: expected, previousDay });
  }
});

test("departure ignores leave, missing time, and invalid shift data", () => {
  const shift = { type: "shift", source: "schedule", year: 2026, month: 12, day: 5, time: "10:00-19:00" };
  const manual = overlayManualLeaves([shift], new Set(["2026-12-05"]), "2026-12")[0];
  for (const record of [
    manual, undefined, { type: "leave", time: shift.time }, { type: "empty" },
    ...["", "10:00", "10:60-19:00", "24:00-19:00", "10:00-19:99"].map(time => ({ ...shift, time })),
  ]) assert.equal(departureForShift(record), null);
});

test("a new tap replaces the preview and restarts its two-second timer, including during fade", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const listeners = {};
  const rect = { left: 50, top: 100, width: 50, height: 60, bottom: 160 };
  const calendar = { addEventListener: (type, fn) => { listeners[type] = fn; }, contains: cell => !!cell };
  const value = { textContent: "" }, previous = { hidden: true }, classes = new Set();
  const popover = {
    hidden: true,
    style: {},
    classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
    querySelector: selector => selector === "[data-departure-value]" ? value : previous,
    getBoundingClientRect: () => rect,
  };
  globalThis.window = { innerHeight: 800, addEventListener() {} };
  globalThis.document = { documentElement: { clientWidth: 390 }, addEventListener() {} };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  bindDeparturePreview(calendar, popover);
  const click = time => listeners.click({ target: { closest: () => time ? {
    dataset: { departure: time, previousDay: "false" },
    getBoundingClientRect: () => rect,
  } : null } });
  click("08:30");
  assert.equal(popover.hidden, false);
  assert.equal(value.textContent, "08:30");
  t.mock.timers.tick(1500);
  click("11:30");
  assert.equal(value.textContent, "11:30");
  t.mock.timers.tick(1999);
  assert.equal(classes.has("fading"), false);
  t.mock.timers.tick(1);
  assert.equal(classes.has("fading"), true);
  click("08:30");
  assert.equal(classes.has("fading"), false);
  t.mock.timers.tick(300);
  assert.equal(popover.hidden, false);
  t.mock.timers.tick(1700);
  assert.equal(classes.has("fading"), true);
  t.mock.timers.tick(300);
  assert.equal(popover.hidden, true);
  click("11:30");
  click(null);
  assert.equal(popover.hidden, true);
});

test("viewer alone enables departure preview, and both pages and app metadata use the new name", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const viewer = read("../apps/schedule-record/view/index.html");
  const editor = read("../apps/schedule-record/index.html");
  const manifest = JSON.parse(read("../apps/schedule-record/view/manifest.json"));
  assert.match(viewer, /bindDeparturePreview\(output,/);
  assert.match(viewer, /departurePreview\.hide\(\)/);
  assert.match(viewer, /departureForShift\(shift\)/);
  assert.doesNotMatch(editor, /bindDeparturePreview/);
  assert.match(viewer, /<title>我的班表<\/title>/);
  assert.match(editor, /<title>我的班表<\/title>/);
  assert.equal(manifest.name, "我的班表");
  assert.equal(manifest.short_name, "我的班表");
  assert.equal(manifest.start_url, "./index.html");
  assert.match(read("../index.html"), /<h2>我的班表<\/h2>/);
});
