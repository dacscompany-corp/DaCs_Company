// "Inputted By" (0147) — who entered a record, and when.
//
// The database stamps the three columns; this fences the two browser legs:
//   1. the shim never SENDS them (so a doc read and saved back cannot overwrite
//      the original inputter), and the jsonb-blob tables still READ them;
//   2. the label (js/inputted-by.js) says who and when, Manila time, and
//      "Not recorded" for rows saved before 0147 — never a guess;
//   3. the migration keeps the original on UPDATE.
// Live functions are extracted from the source at run time, never copied.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function eq(a, b, label) {
  if (a !== b) throw new Error((label || 'value') + ': expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a));
}
function ok(v, label) { if (!v) throw new Error(label || 'expected true'); }
function slice(src, start, end, file) {
  const i = src.indexOf(start);
  if (i === -1) throw new Error('SLICE NOT FOUND: "' + start + '" in ' + file + ' — update tests/inputted-by.test.js markers');
  const j = src.indexOf(end, i);
  if (j === -1) throw new Error('SLICE NOT FOUND: end "' + end + '" in ' + file);
  return src.slice(i, j);
}

// ── 1. The shim ──────────────────────────────────────────────────────
const F = 'js/supabase-config.js';
const src = read(F);
const engine =
  slice(src, 'const camelToSnake', '// ── 3. Timestamp', F) +
  slice(src, 'const SERVER_TS', '\n', F) + '\n' +
  slice(src, 'function wrapTs', '// ── 4.', F) +
  slice(src, 'function fieldToCol', '// ── 6. Snapshot wrappers', F);
const ctx = { TS: class TS { constructor(ms) { this._ms = ms; } toDate() { return new Date(this._ms); } } };
const { toRow, fromRow } = new Function('ctx', 'with(ctx){' + engine + '\n; return { toRow, fromRow };}')(ctx);

const STAMP = { inputtedBy: 'u-1', inputtedByName: 'Maria Santos', inputtedAt: '2026-12-22T07:42:00Z' };

console.log('\nshim — the browser never sends Inputted By');
test('a plain table: the three fields are left out of the row', () => {
  const row = toRow({ table: 'expenses', rename: { userId: 'owner_id' } }, { userId: 'o', amount: 5, ...STAMP });
  eq(row.amount, 5, 'amount kept');
  eq(row.owner_id, 'o', 'owner kept');
  ok(!('inputted_by' in row) && !('inputted_by_name' in row) && !('inputted_at' in row), 'no inputted_* column sent');
});
test('a jsonb-blob table: not stored in the blob either', () => {
  const row = toRow({ table: 'milestones', jsonbData: true, ts: ['createdAt'] }, { title: 'Roof', ...STAMP });
  eq(row.data.title, 'Roof', 'blob kept');
  ok(!('inputtedBy' in row.data) && !('inputtedByName' in row.data) && !('inputtedAt' in row.data), 'blob free of it');
});

console.log('\nshim — it reads back');
test('a plain table reads the columns as camelCase', () => {
  const d = fromRow({ table: 'expenses' }, { id: 'e', inputted_by: 'u-1', inputted_by_name: 'Maria Santos', inputted_at: STAMP.inputtedAt });
  eq(d.inputtedByName, 'Maria Santos', 'name');
  eq(d.inputtedAt, STAMP.inputtedAt, 'when');
});
test('a jsonb-blob table reads the real columns too', () => {
  const d = fromRow({ table: 'milestones', jsonbData: true, ts: [] },
    { id: 'm', data: { title: 'Roof' }, inputted_by: 'u-1', inputted_by_name: 'Maria Santos', inputted_at: STAMP.inputtedAt });
  eq(d.title, 'Roof', 'blob');
  eq(d.inputtedByName, 'Maria Santos', 'name');
  eq(d.inputtedBy, 'u-1', 'id');
});

// ── 2. The label ─────────────────────────────────────────────────────
console.log('\nthe label');
const win = {};
new Function('window', 'document', read('js/inputted-by.js'))(win, {});
const IB = win.InputtedBy;
test('who and when, in Manila time', () => {
  eq(IB.text(STAMP), 'Maria Santos · 22 Dec 2026, 3:42 PM', 'text');   // 07:42 UTC = 3:42 PM Manila
});
test('a row saved before 0147 says Not recorded — never a guess', () => {
  eq(IB.text({ amount: 5 }), 'Not recorded', 'old row');
  eq(IB.text(null), 'Not recorded', 'no doc');
});
test('a name is escaped in the HTML line', () => {
  const h = IB.html({ inputtedBy: 'u', inputtedByName: '<b>x</b>' });
  ok(h.includes('&lt;b&gt;x&lt;/b&gt;') && !h.includes('<b>x</b>'), 'escaped');
  ok(h.includes('Inputted By:'), 'label');
});

// ── 3. The migration ─────────────────────────────────────────────────
console.log('\nthe migration');
const MIG = read('supabase/migrations/0147_inputted_by.sql');
test('an UPDATE copies the original inputter back', () => {
  ok(/new\.inputted_by\s*:=\s*old\.inputted_by;/.test(MIG), 'by');
  ok(/new\.inputted_by_name\s*:=\s*old\.inputted_by_name;/.test(MIG), 'name');
  ok(/new\.inputted_at\s*:=\s*old\.inputted_at;/.test(MIG), 'at');
});
test('an INSERT takes the signed-in account, never a value the browser sent', () => {
  ok(/new\.inputted_by\s*:=\s*auth\.uid\(\);/.test(MIG), 'auth.uid()');
  ok(/new\.inputted_at\s*:=\s*now\(\);/.test(MIG), 'now()');
});
test('it moves no money: no expense, payroll amount or Spent written', () => {
  ok(!/\bamount\b\s*=/.test(MIG.replace(/--.*$/gm, '')), 'no amount set');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('FAILURES:\n  ' + failures.join('\n  ')); process.exit(1); }
