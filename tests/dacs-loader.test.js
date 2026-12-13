'use strict';
// The DAC'S loading screen (js/dacs-loader.js), ported from WorkMate's start-up
// screen ("the house builds as the app loads"): lib/ui/loading_screen.dart and
// lib/ui/wm_build_art.dart. Spec: docs/superpowers/specs/2026-12-11-pm-dacs-loader-design.md
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'js', 'dacs-loader.js'), 'utf8');

// A tiny stand-in DOM: the host keeps the HTML it was given, and the loader's
// root hands out one recording element per data-dl="…" in that HTML.
function fakeHost() {
  const host = { html: '', root: null };
  Object.defineProperty(host, 'innerHTML', {
    get() { return host.html; },
    set(v) {
      host.html = v;
      const els = [...v.matchAll(/data-dl="([^"]+)"/g)].map(m => ({
        name: m[1], attrs: {}, style: {},
        getAttribute(k) { return k === 'data-dl' ? this.name : this.attrs[k]; },
        setAttribute(k, val) { this.attrs[k] = String(val); },
      }));
      host.root = { isConnected: true, els, querySelectorAll: () => els };
    },
  });
  host.querySelector = (sel) => (sel === '.dacs-loader' && /class="dacs-loader"/.test(host.html) ? host.root : null);
  return host;
}

function load({ reduce = false } = {}) {
  const frames = [];
  const ctx = {
    console, Math, Number, String, Object, Array, JSON,
    performance: { now: () => ctx._now },
    _now: 0,
    requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
    cancelAnimationFrame: (id) => { frames[id - 1] = null; },
    matchMedia: (q) => ({ matches: reduce && /reduced-motion/.test(q) }),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: 'dacs-loader.js' });
  // Run the next queued frame at time `ms`; returns false when none is queued.
  const step = (ms) => {
    ctx._now = ms;
    const i = frames.findIndex(Boolean);
    if (i < 0) return false;
    const fn = frames[i]; frames[i] = null; fn(ms); return true;
  };
  return { DL: ctx.DacsLoader, frames, step };
}
const close = (a, b) => Math.abs(a - b) < 1e-6;
const plain = (o) => JSON.parse(JSON.stringify(o));

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.error('  FAIL ' + name + ': ' + (e && e.message)); }
}

console.log('\nA. Timing: build 1.6 s, hold 0.6 s, repeat');
test('state(0) is an empty drawing, still building', () => {
  const { DL } = load();
  const s = DL.state(0);
  assert.strictEqual(s.load, 0); assert.strictEqual(s.built, false); assert.strictEqual(s.tick, 0);
});
test('half way through the build is half drawn (ease in-out)', () => {
  const { DL } = load();
  assert(close(DL.state(0.8).load, 0.5), DL.state(0.8).load);
});
test('after 1.6 s it holds the finished drawing, then starts again at 2.2 s', () => {
  const { DL } = load();
  assert.strictEqual(DL.state(1.7).load, 1); assert.strictEqual(DL.state(1.7).built, true);
  assert.strictEqual(DL.state(2.2).load, 0); assert.strictEqual(DL.state(2.2).built, false);
});
test('the worker clock counts twentieths of a second', () => {
  const { DL } = load();
  assert(close(DL.state(1.5).tick, 30));
});

console.log('\nB. The drawing builds in WorkMate\'s order');
test('the floor comes first', () => {
  const { DL } = load();
  const p = DL.pieces(0.1);
  assert(close(p.floor, 0.5)); assert.strictEqual(p.d, 0); assert.strictEqual(p.cs, 0); assert.strictEqual(p.roof, 0);
  assert(close(p.b1, 0.1 / 0.45 / 0.5)); assert.strictEqual(p.b2, 0); assert.strictEqual(p.door, 0);
});
test('the roof is lifted while it draws and sits down at the end', () => {
  const { DL } = load();
  assert(close(DL.pieces(0.8).roofDrop, -10));
  assert(close(DL.pieces(0.9).roofDrop, -5));
});
test('finished: every piece drawn, roof in place', () => {
  const { DL } = load();
  assert.deepStrictEqual(plain(DL.pieces(1)),
    { floor: 1, d: 1, a: 1, cs: 1, roof: 1, roofDrop: 0, b1: 1, b2: 1, hroof: 1, door: 1 });
});

console.log('\nC. The worker');
test('the hammer strikes at the start of each swing', () => {
  const { DL } = load();
  assert.deepStrictEqual(plain(DL.worker(0, true)), { angle: -45, lean: -4, hit: true });
});
test('mid swing: raised, no strike, upright', () => {
  const { DL } = load();
  const w = DL.worker(8, true);
  assert(Math.abs(w.angle - (-45 + 80 * (0.5 / 0.72))) < 1e-9, w.angle);
  assert.strictEqual(w.hit, false); assert.strictEqual(w.lean, 0);
});
test('once the house is built he stands with the hammer down', () => {
  const { DL } = load();
  assert.deepStrictEqual(plain(DL.worker(8, false)), { angle: 15, lean: 0, hit: false });
});

console.log('\nD. The tick bar');
test('ticks light up with the drawing, the leading one gold', () => {
  const { DL } = load();
  assert.strictEqual(DL.tickColor(0, 32, 0), 'edge');
  assert.strictEqual(DL.tickColor(31, 32, 1), 'on');
  assert.strictEqual(DL.tickColor(10, 32, 0.2), 'off');
  assert.strictEqual(DL.tickColor(5, 32, 0.2), 'on');
  assert.strictEqual(DL.tickColor(6, 32, 0.2), 'edge');
});

console.log('\nE. The panel');
test('it says what it is doing, in DAC\'S words', () => {
  const { DL } = load();
  const h = DL.html({ title: 'Project Management', status: 'Loading projects…' });
  for (const s of ['Project Management', "DAC'S BUILDING DESIGN SERVICES", 'Loading projects…', 'PLEASE WAIT', "DAC'S PORTAL"]) {
    assert(h.includes(s), 'missing: ' + s);
  }
  assert(/class="dacs-loader"[^>]*role="status"/.test(h), 'announced as a status');
  assert.strictEqual((h.match(/data-dl="bar"/g) || []).length, 32);
  for (const n of ['floor', 'd', 'a', 'cs', 'roof', 'roofg', 'b1', 'b2', 'hroof', 'door', 'body', 'arm', 'hit']) {
    assert(h.includes(`data-dl="${n}"`), 'missing part: ' + n);
  }
});
test('it uses WorkMate\'s colours', () => {
  const { DL } = load();
  const h = DL.html({}) + fs.readFileSync(path.join(__dirname, '..', 'css', 'dacs-loader.css'), 'utf8');
  for (const c of ['#1D1B20', '#2E2C31', '#F6F7F4', '#EAF2EC', '#C9A86A', '#2F7350', '#E0BE95', '#7C5E2A', '#A9ABA4']) {
    assert(h.toUpperCase().includes(c.toUpperCase()), 'missing colour ' + c);
  }
});
test('text it is given is escaped', () => {
  const { DL } = load();
  const h = DL.html({ title: '<b>x</b>', status: 'a & "b"' });
  assert(!h.includes('<b>x</b>')); assert(h.includes('&lt;b&gt;x&lt;/b&gt;')); assert(h.includes('a &amp; &quot;b&quot;'));
});

console.log('\nF. Running it');
test('mount draws the first frame at once, then animates', () => {
  const { DL, step } = load();
  const host = fakeHost();
  DL.mount(host, { title: 'Project Management' });
  const part = (n) => host.root.els.find(e => e.name === n);
  assert.strictEqual(part('floor').style.opacity, '0', 'nothing drawn at time 0');
  assert(step(800), 'a next frame is queued');
  assert.strictEqual(part('floor').attrs['stroke-dashoffset'], '0', 'floor finished by half way');
  assert.strictEqual(part('floor').style.opacity, '1');
  assert(/^rotate\(/.test(part('arm').attrs.transform), 'the hammer arm turns');
  const bars = host.root.els.filter(e => e.name === 'bar');
  assert.strictEqual(bars.filter(b => b.style.background === '#EAF2EC').length, 16, 'half the ticks lit');
});
test('it stops by itself once it is taken off the page', () => {
  const { DL, step } = load();
  const host = fakeHost();
  DL.mount(host, {});
  host.root.isConnected = false;
  assert(step(16), 'the queued frame runs');
  assert.strictEqual(step(32), false, 'and queues no more');
});
test('stop() ends it', () => {
  const { DL, step } = load();
  const h = DL.mount(fakeHost(), {});
  h.stop();
  assert.strictEqual(step(16), false);
});
test('reduced motion: the finished drawing, standing still', () => {
  const { DL, frames } = load({ reduce: true });
  const host = fakeHost();
  DL.mount(host, {});
  assert.strictEqual(frames.length, 0, 'no animation scheduled');
  const part = (n) => host.root.els.find(e => e.name === n);
  assert.strictEqual(part('door').attrs['stroke-dashoffset'], '0');
  assert.strictEqual(part('arm').attrs.transform, 'rotate(15 36 41)');
});
test('with no page to draw on it still returns a stop()', () => {
  const { DL } = load();
  const h = DL.mount({ innerHTML: '', querySelector: () => null }, {});
  assert.strictEqual(typeof h.stop, 'function');
  h.stop();
});

console.log(`\nDACS loader: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
