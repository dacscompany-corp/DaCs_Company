// ════════════════════════════════════════════════════════════════════
// WORK READINESS (0124) — JS fences:  node tests/work-readiness.test.js
//
// Zero dependencies. Loads the REAL js/work-readiness.js in a vm sandbox.
//   F1. Only js/work-readiness*.js may call a wr_ function.
//   F2. No word in a user-visible string says "Waiting" or a bare "work".
//   F3. WR.chip words and tones.
//   F4. WR.reasonLabel words.
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const JS_DIR = path.join(ROOT, 'js');
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function ok(c, m) { if (!c) throw new Error(m || 'expected truthy'); }
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || '') + ' expected ' + y + ', got ' + x);
}

const allJs = fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js'));
const wrFiles = allJs.filter(f => /^work-readiness.*\.js$/.test(f));

console.log('\nWR-F1: wr_ functions are called only from js/work-readiness*.js');
test('no other js file mentions a wr_ function', () => {
  for (const f of allJs) {
    if (wrFiles.includes(f)) continue;
    const src = read(path.join(JS_DIR, f));
    ok(!/rpc\(\s*['"`]wr_/.test(src) && !/["'`]wr_/.test(src), f + ' mentions a wr_ function');
  }
});

console.log('\nWR-F2: no "Waiting" or bare "work" in a visible string');
// Strip comments, then read string literals only.
function stringLiterals(src) {
  const noComments = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
  const out = [];
  const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  let m;
  while ((m = re.exec(noComments))) out.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]);
  return out;
}
test('work-readiness*.js strings never say Waiting or a bare work', () => {
  ok(wrFiles.length > 0, 'js/work-readiness.js is missing');
  for (const f of wrFiles) {
    for (const s of stringLiterals(read(path.join(JS_DIR, f)))) {
      ok(!/\bWaiting\b/.test(s), f + ': "' + s + '" says Waiting');
      ok(!/\bwork\b(?! readiness)/i.test(s), f + ': "' + s + '" says work');
    }
  }
});

// ── load the real file ───────────────────────────────────────────────
function load() {
  const sandbox = { window: {} };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(read(path.join(JS_DIR, 'work-readiness.js')), sandbox, { filename: 'work-readiness.js' });
  return sandbox.window.WR;
}

console.log('\nWR-F3: WR.chip');
test('chip words and tones', () => {
  const WR = load();
  eq(WR.chip({ state: 'hold', why: 'not_started', scope_name: 'Wall Works' }), { text: 'On hold · Wall Works', tone: 'gold' }, 'hold');
  eq(WR.chip({ state: 'hold', why: 'needs_scope' }).text, 'Needs a scope', 'needs_scope');
  eq(WR.chip({ state: 'hold', why: 'pick_scope' }).text, 'Pick a scope', 'pick_scope');
  eq(WR.chip({ state: 'hold', why: 'gone' }).text, 'Scope no longer in the BOQ', 'gone');
  eq(WR.chip({ state: 'needs_scope' }).text, 'Needs a scope', 'state needs_scope');
  eq(WR.chip({ state: 'pick_scope' }).text, 'Pick a scope', 'state pick_scope');
  eq(WR.chip({ state: 'gone' }).text, 'Scope no longer in the BOQ', 'state gone');
  eq(WR.chip({ state: 'started', scope_name: 'Wall Works' }), { text: 'Wall Works', tone: 'check' }, 'started');
  for (const st of ['off', 'no_boq', 'tool']) eq(WR.chip({ state: st }), null, st);
  eq(WR.chip(null), null, 'null state');
});

console.log('\nWR-F4: WR.reasonLabel');
test('reason label words', () => {
  const WR = load();
  eq(WR.reasonLabel('Wall Works'), 'Why buy it before Wall Works starts?');
  eq(WR.reasonLabel(null), 'Why buy it before it has a scope?');
});

test('WORDS holds the agreed copy', () => {
  const W = load().WORDS;
  const have = Object.values(W);
  for (const w of ['Scope', 'Scopes', 'Can start now', 'Started', 'Not started', 'Start it', 'Start all', 'Can buy now', 'On hold', 'Needs a scope', 'Pick a scope', 'Scope no longer in the BOQ', 'Bought early', 'Reason missing', 'Add reason', 'Work readiness']) {
    ok(have.includes(w), 'WORDS lacks "' + w + '"');
  }
});

console.log('\n──────────────────────────────────────');
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) {
  console.log('\nFAILED:');
  failures.forEach(f => console.log('  ✗ ' + f));
  process.exit(1);
}
