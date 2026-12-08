import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../apps/staff-parking/index.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1].split('// UI')[0];
const model = runInNewContext(script + `
  let d;
  ({ fresh, validateState, project, stat, carDiff, parkingMessage, snapshot, parseRoster, importRoster, savePersonEdit,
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

const roster = [
  ['2026/11月'],
  ['部門','姓名','固定金額'],
  ['管理','測試甲 Ann','2,000'],
  ['iski','⭐測試乙 Ben','1,000'],
  ['iski','測試丙 Chris','1,000'],
  ['人數統計','3'],
  ['本月總計金額（員工負擔）','4,000'],
  ['**iski滑雪俱樂部 停車車號**'],
  ['測試乙 Ben','TEST-02'],
  ['測試甲 Ann','TEST-01'],
  ['測試丙 Chris','TEST-03'],
];
const tsvRoster = roster.map(row => row.join('\t')).join('\n');

test('pasted Markdown and Sheets rosters persist in later months with the same rates and plates', () => {
  const markdown = roster.map(row => '| ' + row.join(' | ') + ' |').join('\n');
  const parsed = model.parseRoster(markdown, month);
  assert.equal(JSON.stringify(parsed), JSON.stringify(model.parseRoster(tsvRoster, month)));
  let id = 0;
  const state = model.importRoster(model.fresh(), month, parsed, () => 'roster-' + (++id));
  assert.equal(parsed.summary.total, 4000);
  assert.equal(state.baseline.cars.length, 3);
  assert.equal(model.carDiff(state, month).added.length, 0);
  assert.equal(state.events[0].person.plates[0].value, 'TEST-01');
  assert.equal(state.events[1].person.discount, true);
  assert.equal(state.events[2].person.special, true);
  const restored = model.validateState(JSON.parse(JSON.stringify(state)));
  assert.equal(model.stat(model.project(restored, '2027-01')).total, 4000);
  assert.throws(() => model.importRoster(restored, month, parsed, () => 'new'), /已有名冊/);
  const closed = model.fresh();
  model.snapshot(closed, month);
  assert.throws(() => model.importRoster(closed, month, parsed, () => 'new'), /尚未結算/);
});

test('pasted roster rejects mismatched names, totals, duplicate plates, and future months', () => {
  for(const [input, error] of [
    [tsvRoster.replace('測試甲 Ann\tTEST-01', '別人 Ann\tTEST-01'), /無法對應車牌/],
    [tsvRoster.replace('4,000', '5,000'), /總計金額/],
    [tsvRoster.replace('TEST-02', 'TEST-01'), /車牌重複/],
    [tsvRoster.replace('2026/11', '2027/01'), /晚於匯入月份/],
  ]) assert.throws(() => model.parseRoster(input, month), error);
});

const january = '2027-01';
const rosterIds = (state, month) => Array.from(model.project(state, month), p => p.id);
function rosterState() {
  return { ...model.fresh(), events: ['A', 'B', 'C'].map(id => ({ month, person: person(id) })) };
}

test('replacing a recurring entry does not move a person in an existing roster without an explicit order', () => {
  const state = rosterState();
  const previous = model.project(state, month)[0];
  const edited = model.savePersonEdit(state, month, person('A', { special: true, plates: [{ value: 'NEW-A' }] }), {
    previous, scope: 'future',
  });
  assert.deepEqual(rosterIds(edited, month), ['A', 'B', 'C']);
  assert.deepEqual(rosterIds(edited, january), ['A', 'B', 'C']);
  assert.deepEqual(rosterIds(model.validateState(JSON.parse(JSON.stringify(edited))), month), ['A', 'B', 'C']);
  assert.equal(model.project(edited, month)[0].amount, 1000);
  assert.equal(model.project(state, month)[0].plates[0].value, 'TEST-A');
});

test('a single-month correction and a profile rename preserve the explicitly arranged order', () => {
  const state = rosterState();
  state.order = ['C', 'A', 'B'];
  const before = model.project(state, month)[0];
  const single = model.savePersonEdit(state, month, person('C', { name: 'Renamed' }), {
    previous: before, scope: 'single', active: false,
  });
  assert.deepEqual(rosterIds(single, month), state.order);
  assert.equal(model.project(single, month)[0].amount, 0);
  assert.equal(model.project(single, january)[0].name, 'Renamed');
  model.snapshot(single, month);
  const closed = model.savePersonEdit(single, month, person('C', { name: 'Again' }), {
    previous: model.project(single, month)[0], scope: 'single', correct: true,
  });
  assert.deepEqual(rosterIds(closed, month), state.order);
  assert.equal(model.project(closed, month)[0].name, 'Again');
});

test('new people are appended instead of reshuffling existing people when added to an earlier month', () => {
  const state = rosterState();
  state.events[0].month = january;
  state.order = ['A', 'B', 'C'];
  const added = model.savePersonEdit(state, month, person('D'), { scope: 'future' });
  assert.deepEqual(rosterIds(added, month), ['B', 'C', 'D']);
  assert.deepEqual(rosterIds(added, january), ['A', 'B', 'C', 'D']);
});
