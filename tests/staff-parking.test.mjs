import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../apps/staff-parking/index.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1].split('// UI')[0];
const model = runInNewContext(script + `
  let d;
  ({ fresh, validateState, project, stat, carDiff, parkingMessage, snapshot,
    tsv, xlsx, rowsFor(state, month) { d = state; return rows(month, project(d, month)); } });
`, { Blob, TextEncoder });

const month = '2026-12';
const person = (id, overrides = {}) => ({
  id, name: id, english: '', dept: 'Test', start: month, stop: '',
  plates: [{ value: 'TEST-' + id }], pauses: [], discount: false, special: false,
  ...overrides,
});

test('parking starts empty, without a configured worksheet', () => {
  const state = model.fresh();
  assert.equal(model.project(state, month).length, 0);
  assert.equal(Object.keys(state.meta).length, 0);
  assert.equal(state.baseline, undefined);
  assert.doesNotMatch(html, /https:\/\/docs\.google\.com\/spreadsheets\/d\//);
});

test('parking restores rates, first-month car comparison, and report formatting', async () => {
  const state = model.fresh();
  state.events = [
    { month, person: person('A') },
    { month, person: person('B', { discount: true }) },
    { month, person: person('C', { pauses: [{ from: month, to: month }] }) },
  ];
  state.baseline = {
    people: [person('A'), person('C')],
    cars: [{ name: 'A', plate: 'TEST-A' }, { name: 'C', plate: 'TEST-C' }],
  };
  const restored = model.validateState(JSON.parse(JSON.stringify(state)));
  const stats = model.stat(model.project(restored, month));
  assert.equal(stats.count, 2);
  assert.equal(stats.cars, 2);
  assert.equal(stats.total, 3000);
  const { added, removed } = model.carDiff(restored, month);
  assert.equal(added[0].plate, 'TEST-B');
  assert.equal(removed[0].plate, 'TEST-C');
  assert.match(model.parkingMessage(restored, month).text, /TEST-B[\s\S]+TEST-C/);
  const report = model.rowsFor(restored, month);
  assert.match(model.tsv(report), /=SUM\(C3:C\d+\)/);
  const excel = Buffer.from(await model.xlsx(report, month).arrayBuffer());
  assert.equal(excel.readUInt32LE(), 0x04034b50);
  assert.ok(excel.includes('<mergeCell ref="A1:C1"/>'));
  model.snapshot(restored, month);
  assert.equal(model.stat(model.project(restored, month)).total, 3000);
  assert.throws(() => model.validateState({ ...state, baseline: { cars: [] } }));
});
