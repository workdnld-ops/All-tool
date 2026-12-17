import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { departureForShift } from "../apps/schedule-record/view/departure-time.mjs";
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

test("viewer alone enables departure hold, and both pages and app metadata use the new name", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const viewer = read("../apps/schedule-record/view/index.html");
  const editor = read("../apps/schedule-record/index.html");
  const manifest = JSON.parse(read("../apps/schedule-record/view/manifest.json"));
  assert.match(viewer, /bindDepartureHold\(output,/);
  assert.match(viewer, /departureHold\.hide\(\)/);
  assert.match(viewer, /departureForShift\(shift\)/);
  assert.doesNotMatch(editor, /bindDepartureHold/);
  assert.match(viewer, /<title>我的班表<\/title>/);
  assert.match(editor, /<title>我的班表<\/title>/);
  assert.equal(manifest.name, "我的班表");
  assert.equal(manifest.short_name, "我的班表");
  assert.equal(manifest.start_url, "./index.html");
  assert.match(read("../index.html"), /<h2>我的班表<\/h2>/);
});
