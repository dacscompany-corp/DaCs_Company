// The office portal's top bar (layout A, owner 28 Dec 2026).
// Spec: docs/superpowers/specs/2026-12-28-top-bar-redesign-design.md
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ADMIN = read('js/admin.js'), HTML = read('admin.html'), CSS = read('css/top-bar.css');
const bare = css => css.replace(/\/\*[\s\S]*?\*\//g, '');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function slice(from, to) {
  const a = ADMIN.indexOf(from), b = ADMIN.indexOf(to, a);
  assert(a >= 0 && b > a, 'SLICE NOT FOUND: ' + from);
  return ADMIN.slice(a, b);
}
const sb = {};
vm.createContext(sb);
vm.runInContext(slice('function _fitPlan(', '\n}\n') + '\n}\nthis.fit = _fitPlan;', sb);
const fit = (...a) => Array.from(sb.fit(...a));

console.log('\ntop bar: which sections stay in the bar');
test('everything fits: nothing folds, and More takes no space', () => {
  assert.deepStrictEqual(fit([100, 100, 100], 300, 70, 1), [true, true, true]);
});
test('one pixel short: the last sections fold, in order', () => {
  assert.deepStrictEqual(fit([100, 100, 100], 299, 70, 0), [true, true, false]);
  assert.deepStrictEqual(fit([100, 100, 100, 40], 339, 70, 0), [true, true, false, false], 'a small one never jumps the queue');
});
test('the open section always stays in the bar, wherever it sits', () => {
  assert.deepStrictEqual(fit([100, 100, 100, 100], 290, 70, 3), [true, false, false, true]);
  assert.deepStrictEqual(fit([100, 100, 100], 50, 70, 2), [false, false, true], 'even with no room at all');
});
test('what stays, with More, never needs more room than there is', () => {
  const w = [119, 152, 97, 107, 86, 91, 112, 105, 106, 60];
  for (let room = 260; room < 1200; room += 7) for (let on = 0; on < w.length; on++) {
    const show = fit(w, room, 74, on);
    const used = w.reduce((n, x, i) => n + (show[i] ? x : 0), 0) + (show.every(Boolean) ? 0 : 74);
    assert(show[on], 'open section shown at ' + room);
    assert(used <= room, room + ' px: used ' + used);
  }
});
test('no section open yet (before sign-in): still folds in order', () => {
  assert.deepStrictEqual(fit([100, 100, 100], 250, 70, -1), [true, false, false]);
});

console.log('\ntop bar: its menus');
test('a menu closes when its button moves, and for no other scroll or resize', () => {
  const m = { Math, closed: 0, _navMenuClose() { m.closed++; }, document: { documentElement: { clientWidth: 390 } } };
  const at = { left: 16, bottom: 116, width: 358 };
  m._navMenuBtn = { getBoundingClientRect: () => at };
  vm.createContext(m);
  vm.runInContext(slice('function _navMenuSpot(', '\n}\n') + '\n}\n' + slice('function _navMenuMoved(', '\n}\n') + '\n}\nvar _navMenuAt = _navMenuSpot(_navMenuBtn);', m);
  m._navMenuMoved(); m._navMenuMoved();
  assert.strictEqual(m.closed, 0, 'the page row sliding into view, or a phone hiding its address bar, leaves it open');
  at.bottom = 40; m._navMenuMoved();
  assert.strictEqual(m.closed, 1, 'the page scrolled: the button moved away from its menu');
  at.bottom = 116; m.document.documentElement.clientWidth = 780; m._navMenuMoved();
  assert.strictEqual(m.closed, 2, 'the phone was turned');
});
test('the bar holds still while More is open, and is fitted again when it closes', () => {
  const fitTabs = slice('function _fitTabs(', '\n}\n');
  assert(fitTabs.indexOf("getAttribute('aria-expanded') === 'true') return;") < fitTabs.indexOf('b.hidden = false'), 'or a section shows in the bar and in the menu at once');
  assert(/_movePtabPill\(\);/.test(slice('function _navMenuClose(', '\n}\n')));
});

console.log('\ntop bar: the green shape and the page row (owner, 28 Dec 2026)');
function pill() {
  const names = new Set(), css = {}, rowCss = {};
  const at = { left: 0, width: 100 };
  const active = { get offsetLeft() { return at.left; }, get offsetWidth() { return at.width; }, offsetHeight: 38, dataset: { primary: 'expenses' } };
  const tabs = {
    clientWidth: 1000, dataset: {}, style: { setProperty: (k, v) => { css[k] = v; } }, getBoundingClientRect: () => ({ left: 196 }),
    classList: { add: c => names.add(c), remove: c => names.delete(c), contains: c => names.has(c), toggle: (c, on) => { on ? names.add(c) : names.delete(c); } },
    querySelector: s => s === '.portal-ptab.active' ? active : { offsetWidth: 1 },
  };
  const row = { style: { setProperty: (k, v) => { rowCss[k] = v; } }, getBoundingClientRect: () => ({ left: 0 }) };
  const m = { Math, parseInt, _fitTabs() {}, document: { getElementById: id => id === 'portalPrimaryTabs' ? tabs : row } };
  vm.createContext(m);
  vm.runInContext(slice('function _movePtabPill(', '\n}\n') + '\n}\n', m);
  return { go(id, left, width) { active.dataset.primary = id; at.left = left; at.width = width; m._movePtabPill(); }, tabs, names, css, rowCss };
}
test('the green shape is held by its two edges, so it always covers the open section', () => {
  const p = pill();
  p.go('expenses', 4, 118);
  assert.deepStrictEqual([p.css['--ptab-l'], p.css['--ptab-r']], ['4px', '878px']);
  p.tabs.clientWidth = 900; p.go('expenses', 4, 118);
  assert.strictEqual(p.css['--ptab-r'], '778px', 'the bar got narrower: the right edge is measured again');
});
test('the edge facing the clicked section leaves first, both ways', () => {
  const p = pill();
  p.go('expenses', 4, 118); p.go('requests', 400, 90);
  assert(!p.names.has('pill-left'), 'going right');
  p.go('pm', 124, 155);
  assert(p.names.has('pill-left'), 'going left');
  assert(/\.pill-left \.portal-ptab-pill \{ transition: left var\(--front\), right var\(--back\)/.test(bare(CSS)));
});
test('the page row starts under the first section, not in the corner', () => {
  const p = pill();
  p.go('expenses', 4, 118);
  assert.strictEqual(p.rowCss['--pages-x'], '196px');
  assert(/\.portal-modules-row \{[^}]*padding: 0 24px 0 calc\(var\(--pages-x, 40px\) \+ 3px\)/.test(bare(CSS)));
});

console.log('\ntop bar: wired into the portal');
test('every section has an icon for More and the phone list', () => {
  vm.runInContext(slice('const PRIMARY_NAV = [', '\n];\n') + '\n];\nthis.nav = PRIMARY_NAV;', sb);
  sb.nav.forEach(p => assert(/^[a-z0-9-]+$/.test(p.icon || ''), p.id + ' has no icon'));
  assert.strictEqual(new Set(Array.from(sb.nav, p => p.icon)).size, sb.nav.length, 'no two sections share an icon');
});
test('a count folded into More is still shown on More', () => {
  const f = slice('function _fitTabs(', '\n}\n');
  assert(/data-nav-total/.test(f) && /data-ptab-badge/.test(f), 'adds up both kinds of mark');
  assert(/more\.hidden = !folded\.length/.test(f), 'More shows only when something is folded');
});
test('the account menu holds the email and Log out, and starts closed', () => {
  const m = /<div class="portal-menu" id="portalAcctMenu"[^>]*hidden>([\s\S]*?)<\/button>\s*<\/div>/.exec(HTML);
  assert(m, 'the menu is in admin.html, closed');
  assert(m[1].includes('id="userEmail"') && m[1].includes('id="logoutBtnTop"'));
  assert(/id="portalAcctBtn"[^>]*aria-label="Your account"/.test(HTML), 'the round button has a name');
  assert(!HTML.includes('portal-user-pill'), 'the old email pill is gone');
});
test('the account button is set up once, however often the bar is redrawn', () => {
  const f = slice('function renderPortalChrome(', '\n}\n');
  assert(/dataset\.ready/.test(f), 'renderPortalChrome runs on load and again at sign-in: a second listener would close what the first opened');
});
test('no scrollbar can show in the bar', () => {
  const css = bare(CSS);
  assert(!/portal-primary-tabs[^{]*\{[^}]*overflow-x: auto/.test(css), 'the sections never scroll');
  assert(/\.portal-modules-track::-webkit-scrollbar \{ display: none; \}/.test(css) && /scrollbar-width: none/.test(css), 'the phone page row swipes without one');
});
test('the bar never makes the page wider than the window', () => {
  assert(/\.portal-topnav, \.portal-modules-row \{ contain: inline-size; \}/.test(bare(CSS)), 'or More never appears: the page grows instead');
});
test('one file holds the bar: linked last, and the old rules are gone', () => {
  const at = HTML.indexOf('css/top-bar.css?v=');
  assert(at > 0, 'linked with a cache-bust');
  for (const f of ['admin-renovation', 'year-view', 'split-view', 'admin-mobile', 'billing-periods'])
    assert(HTML.indexOf('css/' + f + '.css') < at, 'after ' + f + '.css');
  for (const f of ['admin-renovation', 'admin-mobile', 'pm-admin', 'split-view']) {
    const css = bare(read('css/' + f + '.css'));
    const old = css.match(/\.portal-(topnav|primary-tabs|ptab|module-link|modules-track|user-pill|brand)[\w-]*/);
    assert(!old, f + '.css still styles ' + (old && old[0]));
  }
});
test('a supervisor sees no section list, and keeps the account button', () => {
  const css = bare(read('css/site-report.css'));
  assert(css.includes('body.sr-mode #portalSectionPicker'), 'the phone section button is hidden');
  assert(!/portalAcct|portal-acct/.test(css), 'the account button is not');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
