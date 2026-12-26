// ════════════════════════════════════════════════════════════════════
// PHONE ALERTS (0147), the office side:  node tests/phone-alerts-web.test.js
//
// Zero dependencies.
//   A. The dacs-notify worker: wakes wm-alerts, sends the office alerts and
//      the office's answers to site supervisors (0148).
//   B. js/phone-alerts.js: the pure halves (words, card, which pages open).
//   C. The hooks in the other files, and migration 0147.
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const b64url = (bytes) => Buffer.from(bytes).toString('base64url');

let passed = 0, failed = 0;
const failures = [];
// One after another: the worker tests all stub the one globalThis.fetch.
let queue = Promise.resolve();
function section(name) { queue = queue.then(() => console.log('\n' + name)); }
function test(name, fn) {
  queue = queue.then(fn).then(
    () => { passed++; console.log('  ok  ' + name); },
    (e) => { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); });
}
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || '') + ' expected ' + y + ', got ' + x);
}

// ── A. The worker ───────────────────────────────────────────────────
async function loadWorker() {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dacs-notify-')), 'worker.mjs');
  fs.writeFileSync(tmp, read('cloudflare-worker-notify/worker.js'));
  return import(pathToFileURL(tmp).href);
}
async function makeEnv() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  return {
    SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE: 'service-role-key', REPORT_EMAIL_KEY: 'shared', TRIGGER_KEY: 'k',
    VAPID_PUBLIC: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))),
    VAPID_PRIVATE: (await crypto.subtle.exportKey('jwk', kp.privateKey)).d, VAPID_SUBJECT: 'mailto:test@example.com',
  };
}
async function browser(n) {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return { id: 'sub-' + n, endpoint: 'https://push.example.test/' + n,
    p256dh: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))), auth: b64url(crypto.getRandomValues(new Uint8Array(16))) };
}
const PAYLOAD = { title: 'New request', body: 'Juan · 3 items', url: '/admin.html?alview=reqQueue', view: 'reqQueue', tag: 'wm-office' };
// groups: what al_office_claim answers. supers: al_supervisor_claim's. answers: endpoint -> status (0 = no network). down: url parts that answer 500.
function stub({ groups = [], supers = [], answers = {}, down = [] }) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    calls.push({ url, method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    if (down.some((d) => url.includes(d))) return new Response('boom', { status: 500 });
    if (url.includes('/rpc/al_office_claim')) return new Response(JSON.stringify(groups), { status: 200 });
    if (url.includes('/rpc/al_supervisor_claim')) return new Response(JSON.stringify(supers), { status: 200 });
    if (url.includes('/rest/v1/sr_push_subscriptions')) return new Response(null, { status: 204 });
    if (url.includes('/rest/v1/rpc/')) return new Response('{}', { status: 200 });
    if (url.includes('/functions/v1/')) return new Response('{"ok":true}', { status: 200 });
    if (url.startsWith('https://push.example.test/')) {
      const s = answers[url] === undefined ? 201 : answers[url];
      if (s === 0) throw new Error('network');
      return new Response('', { status: s });
    }
    return new Response('unexpected ' + url, { status: 599 });
  };
  const of = (part) => calls.filter((c) => c.url.includes(part));
  return { calls, of, args: (name) => of('/rpc/' + name).map((c) => JSON.parse(c.body)), restore: () => { globalThis.fetch = real; } };
}
async function fiveMinutes(s, env) {
  const worker = await loadWorker();
  const pending = [];
  try {
    await worker.default.scheduled({ cron: '*/5 * * * *' }, env || await makeEnv(), { waitUntil: (p) => pending.push(p) });
    await Promise.all(pending);
  } finally { s.restore(); }
}

section('A. The dacs-notify worker');
test('A1 every five minutes: the report email, then wm-alerts with the shared key, then the office alerts', async () => {
  const s = stub({});
  await fiveMinutes(s);
  eq(s.of('/functions/v1/sr-report-email').length, 1, 'report email');
  const news = s.of('/functions/v1/wm-alerts');
  eq(news.length, 1, 'wm-alerts');
  eq(news[0].headers.Authorization, 'Bearer shared');
  eq(s.args('al_office_claim'), [{ p_limit: 20 }]);
  ok(s.calls.indexOf(news[0]) < s.calls.indexOf(s.of('al_office_claim')[0]), 'wm-alerts queues first');
  eq(s.args('al_supervisor_claim'), [{ p_limit: 5 }]);
  ok(s.calls.indexOf(news[0]) < s.calls.indexOf(s.of('al_supervisor_claim')[0]), 'and before the supervisors');
});
test('A2 one of them failing never stops the others', async () => {
  const mail = stub({ down: ['sr-report-email'] });
  await fiveMinutes(mail);
  eq(mail.of('wm-alerts').length + mail.of('al_office_claim').length, 2, 'the email is down');
  const news = stub({ down: ['wm-alerts'] });
  await fiveMinutes(news);
  eq(news.of('sr-report-email').length + news.of('al_office_claim').length, 2, 'wm-alerts is down');
  const office = stub({ down: ['al_office_claim'] });
  await fiveMinutes(office);
  eq(office.of('sr-report-email').length + office.of('wm-alerts').length + office.of('al_supervisor_claim').length, 3, 'the office claim is down');
  const sup = stub({ down: ['al_supervisor_claim'], groups: [{ ids: [1], subs: [await browser(1)], payload: PAYLOAD }] });   // or 0148 is not there yet
  await fiveMinutes(sup);
  eq([sup.of('sr-report-email').length, sup.of('wm-alerts').length, sup.args('al_done')], [1, 1, [{ p_ids: [1] }]], 'the supervisor claim is down');
});
test('A2b a failure is still written in the worker log', async () => {
  const s = stub({ down: ['sr-report-email', 'al_office_claim'] });
  const real = console.error, said = []; console.error = (m) => said.push(String(m));
  try { await fiveMinutes(s); } finally { console.error = real; }
  ok(said.some((m) => m.includes('sr-report-email 500')), 'report email: ' + said);
  ok(said.some((m) => m.includes('al_office_claim 500')), 'office claim: ' + said);
});
test('A3 each browser gets one encrypted push; one that took it is enough; a dead one is removed', async () => {
  const [a, b, c, d, e] = await Promise.all([1, 2, 3, 4, 5].map(browser));
  const s = stub({
    groups: [
      { ids: [1, 2], subs: [a, b], payload: PAYLOAD }, { ids: [3], subs: [c], payload: PAYLOAD },
      { ids: [4], subs: [d], payload: PAYLOAD }, { ids: [5], subs: [e], payload: PAYLOAD },
    ],
    answers: { [a.endpoint]: 410, [c.endpoint]: 404, [d.endpoint]: 500, [e.endpoint]: 0 },
  });
  await fiveMinutes(s);
  eq(s.of('push.example.test').length, 5, 'pushes');
  eq(s.of('push.example.test')[0].headers['Content-Encoding'], 'aes128gcm');
  eq(s.args('al_office_device_gone'), [{ p_id: a.id }, { p_id: c.id }]);
  eq(s.args('al_done'), [{ p_ids: [1, 2] }, { p_ids: [3] }]);
  eq(s.args('al_failed'), [{ p_ids: [4], p_error: 'push 500' }, { p_ids: [5], p_error: 'push could not be sent' }]);
});
test('A3b a supervisor\'s phone: one push each, answered the same way; a dead phone\'s row is deleted', async () => {
  const [a, b, c] = await Promise.all([1, 2, 3].map(browser));
  const s = stub({
    supers: [{ ids: [7, 8], subs: [a, b], payload: { ...PAYLOAD, view: 'siteNeeds' } }, { ids: [9], subs: [c], payload: PAYLOAD }],
    answers: { [a.endpoint]: 410, [c.endpoint]: 500 },
  });
  await fiveMinutes(s);
  eq(s.of('push.example.test').length, 3, 'pushes');
  eq(s.of('/rest/v1/sr_push_subscriptions').map((x) => [x.method, x.url.split('?')[1]]), [['DELETE', 'id=eq.' + a.id]]);
  eq(s.args('al_office_device_gone'), [], 'not the office table');
  eq(s.args('al_done'), [{ p_ids: [7, 8] }]);
  eq(s.args('al_failed'), [{ p_ids: [9], p_error: 'push 500' }]);
});
test("A4 the alert carries the company's icon and badge", async () => {
  const worker = await loadWorker();
  const p = worker.officePayload(PAYLOAD);
  eq([p.title, p.view, p.icon, p.badge], ['New request', 'reqQueue', '/icons/notif-icon.png', '/icons/notif-bell.png']);
});
test('A5 a database fault while marking one person does not stop the next', async () => {
  const [a, b] = await Promise.all([1, 2].map(browser));
  const s = stub({ groups: [{ ids: [1], subs: [a], payload: PAYLOAD }, { ids: [2], subs: [b], payload: PAYLOAD }], down: ['/rpc/al_done'] });
  await fiveMinutes(s);
  eq(s.of('push.example.test').length, 2);
});
test('A6 without the shared key wm-alerts is not called; the office part still runs', async () => {
  const env = await makeEnv(); delete env.REPORT_EMAIL_KEY;
  const s = stub({});
  await fiveMinutes(s, env);
  eq(s.of('/functions/v1/').length, 0);
  eq(s.of('al_office_claim').length, 1);
});
test('A7 /run?job=alerts runs all three by hand, and only with the key', async () => {
  const worker = await loadWorker(); const env = await makeEnv();
  const s = stub({});
  try {
    const bad = await worker.default.fetch(new Request('https://w.test/run?key=no&job=alerts&debug=1'), env);
    eq(await bad.text(), 'ok'); eq(s.calls.length, 0);
    const res = await worker.default.fetch(new Request('https://w.test/run?key=k&job=alerts&debug=1'), env);
    eq(await res.json(), { news: { ok: true }, office: { claimed: 0, sent: 0, gone: 0, failed: 0 }, supervisors: { claimed: 0, sent: 0, gone: 0, failed: 0 } });
  } finally { s.restore(); }
});
test('A8 still exactly the four crons', () => {
  const CRONS = ['59 15 * * *', '30 8 * * *', '0 10 * * *', '*/5 * * * *'];
  const file = path.join(ROOT, 'cloudflare-worker-notify', 'wrangler.toml');
  if (fs.existsSync(file)) eq(JSON.parse(fs.readFileSync(file, 'utf8').match(/^crons\s*=\s*(\[[^\]]*\])/m)[1]), CRONS);
  CRONS.forEach((c) => ok(read('cloudflare-worker-notify/SETUP.md').includes('`' + c + '`'), 'SETUP.md lists ' + c));
});

// ── B. js/phone-alerts.js, the pure halves ──────────────────────────
const PA = () => require('../js/phone-alerts.js');
const DEF = { in1: '08:50', in2: '09:20', out1: '17:30', out2: '20:00', days: [1, 2, 3, 4, 5], paused: false, can_edit: true };

section('B. js/phone-alerts.js');
test('B1 what the office reads about a phone', () => {
  eq(['ready', 'reminders', 'off', 'none', undefined].map(PA().phoneWords),
     ['Phone ready', 'Reminders only', 'Alerts are off on the phone', 'Not set up yet', 'Not set up yet']);
});
test('B2 the card: four times with a switch each, seven days, pause, save, and when a phone gets it', () => {
  const h = PA().settingsCardHtml(DEF);
  eq([...h.matchAll(/type="time" value="([^"]*)" data-al-time="(\w+)"/g)].map((m) => m[2] + ' ' + m[1]), ['in1 08:50', 'in2 09:20', 'out1 17:30', 'out2 20:00']);
  eq([...h.matchAll(/aria-checked="(\w+)"[^>]*data-al-on="(\w+)"/g)].map((m) => m[2] + ' ' + m[1]), ['in1 true', 'in2 true', 'out1 true', 'out2 true']);
  eq([...h.matchAll(/data-al-day="(\d)" aria-pressed="(\w+)"/g)].map((m) => m[2]), ['true', 'true', 'true', 'true', 'true', 'false', 'false']);
  ok(h.includes('Pause all alerts') && h.includes('data-al-save'));
  ok(h.includes('Phones get a change the next time WorkMate opens with internet.'));
  ok(h.includes('Time In 8:50 AM, 9:20 AM · Time Out 5:30 PM, 8:00 PM · Mon–Fri'), 'closed card says it all');
  ok(!/disabled/.test(h));
});
test('B3 a reminder that is off keeps its row, with no time to type', () => {
  const h = PA().settingsCardHtml({ ...DEF, in2: null, out1: null, out2: null, days: [1, 3, 5] });
  ok(/value="" data-al-time="in2" disabled/.test(h), 'in2 box');
  ok(/aria-checked="false"[^>]*data-al-on="in2"/.test(h), 'in2 switch');
  ok(h.includes('Time In 8:50 AM · No Time Out reminder · Mon, Wed, Fri'), 'summary');
  ok(PA().settingsCardHtml({ ...DEF, paused: true }).includes('Paused. Nobody gets an alert.'));
});
test('B3b a change that is not saved never reads as done: Pause pressed is not "Nobody gets an alert"', async () => {
  const sum = (c) => c.html().match(/data-al-sum>([^<]*)/)[1];
  const c = card({ ...DEF }, async () => ({ ...DEF, paused: true }));
  eq(sum(c), 'Time In 8:50 AM, 9:20 AM · Time Out 5:30 PM, 8:00 PM · Mon–Fri');
  await c.click('data-al-pause');
  eq(sum(c), 'Not saved yet. Press Save.');
  ok(/aria-checked="true"[^>]*data-al-pause/.test(c.html()), 'the switch itself moved');
  await c.click('data-al-save');
  eq(sum(c), 'Paused. Nobody gets an alert.');
  const typed = card({ ...DEF });
  typed.type('in1', '07:30');
  eq(typed.sum.textContent, 'Not saved yet. Press Save.');
  const refused = card({ ...DEF }, async () => { throw new Error('BAD_TIMES'); });
  await refused.click('data-al-pause'); await refused.click('data-al-save');
  eq(sum(refused), 'Not saved yet. Press Save.', 'a save that failed');
});
test('B4 staff read it: every control is disabled and there is no Save', () => {
  const h = PA().settingsCardHtml({ ...DEF, can_edit: false });
  eq((h.match(/<(input|button)/g) || []).length, (h.match(/ disabled/g) || []).length, 'disabled');
  ok(!h.includes('data-al-save'));
  ok(h.includes('Only the main owner can change these.'));
});
test('B5 the office reads a sentence, never a code', () => {
  const w = (m) => PA().errorText({ message: m });
  eq(w('BAD_TIMES'), 'The times must go from earliest to latest.');
  eq(w('BAD_DAYS'), 'Choose at least one day.');
  eq(w('NOT_MAIN_OWNER'), 'Only the main owner can change phone alerts.');
  eq(w('ALERTS_ROLE_NOT_ALLOWED'), 'Phone alerts are only for workers and team leaders.');
  eq(w('USER_NOT_FOUND'), 'That person was not found in your company.');
  eq(w('Failed to fetch'), 'Failed to fetch');
});
test('B6 the device switch: off, on, a problem, and nothing at all where it cannot work', () => {
  const h = PA().deviceSwitchHtml;
  ok(/aria-pressed="false"/.test(h({ on: false })) && !h({ on: false }).includes('is-on') && h({ on: false }).includes('Alert this device'));
  ok(/sv-chip is-on/.test(h({ on: true })) && /aria-pressed="true"/.test(h({ on: true })));
  ok(/disabled/.test(h({ on: true, busy: true })));
  ok(h({ on: false, err: 'A <b>' }).includes('A &lt;b&gt;'));
  eq(h(null), '');
});
test('B7 a tapped alert opens only one of its own pages', () => {
  const known = ['reqQueue', 'wpBoard', 'reqTools', 'dailyReports', 'siteNeeds', 'siteToday'];
  eq(known.concat('userNavigator', 'siteReport', '', null, 'toString').map(PA().alertView), known.concat('', '', '', '', ''));
});
test('B7b the hint names everything the switch covers', () => {
  ok(PA().deviceSwitchHtml({ on: false }).includes('title="An alert on this device when a worker sends a request or reports a problem or a tool, or a supervisor asks for something."'));
});

// The reminder times card on a stand-in page: the real wiring, one listener per event.
function card(s, save = async () => s) {
  const p = page({ rpc: save });
  const c = { sum: {}, html: () => el.outerHTML };
  let on = {};
  const el = { outerHTML: '', open: true, addEventListener: (k, f) => { on[k] = f; }, querySelector: (q) => (q === '[data-al-sum]' ? c.sum : {}) };
  const host = { querySelector: (q) => (q === '[data-al-card]' ? el : null) };
  const button = (attr) => ({ disabled: false, hasAttribute: (a) => a === attr, getAttribute: () => null });
  el.outerHTML = p.PA.settingsCardHtml(s);
  p.PA.wireSettingsCard(host, s);
  c.click = async (attr) => { await on.click({ target: { closest: () => button(attr) } }); };
  c.type = (k, value) => on.input({ target: { value, getAttribute: () => k } });
  return c;
}

// The office pop-up on a stand-in page: the real js/split-view.js, with one item open in it.
function popUp(p, { html = '', guard, confirm = () => true } = {}) {
  const vm = require('vm');
  const node = (extra) => Object.assign({ dataset: {}, style: {}, innerHTML: '', hidden: false, isConnected: true, offsetParent: null,
    classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, removeAttribute() {}, addEventListener() {}, appendChild() {}, focus() {},
    querySelector: () => null, querySelectorAll: () => [] }, extra);
  let panel;
  const newPanel = () => node({ cloneNode: newPanel, replaceWith: (n) => { panel = n; }, querySelector: (q) => (q.split(', ').some((x) => html.includes(x)) ? {} : null) });
  panel = newPanel();
  const box = node();
  Object.assign(p.sb.document, { createElement: () => node({ querySelector: (q) => (q === '.sv-panel' ? panel : box) }), body: node(), documentElement: node(), addEventListener() {} });
  p.asked = 0;
  p.sb.confirm = () => { p.asked++; return confirm(); };
  vm.runInContext(read('js/split-view.js'), p.sb);
  const SV = p.sb.SplitView;
  SV.render(node({ querySelector: (q) => (['.sv', '.sv-body', '.sv-panel'].includes(q) ? node() : null) }), { key: 'q', title: 'Q', groups: [{ rows: [{ id: 'a', title: 'A' }] }], onSelect: (id, el) => { if (guard) SV.guardClose(el, guard); } });
  if (!SV.open('q', 'a')) throw new Error('the pop-up did not open');
  // What syncPortalChrome does on every change of screen.
  p.sb.switchView = (v) => { SV.closePop(); p.log.views.push(v); };
  return SV;
}

// A page with a stand-in browser: runs the real files, no network.
function page({ rpc = async () => null, search = '', perm = 'granted', ready = true, pushed = [] } = {}) {
  const vm = require('vm');
  const log = { rpc: [], views: [], url: null, unsub: 0, asked: 0, order: [] };
  let sub = null;
  const made = { endpoint: 'https://push.test/e1', toJSON: () => ({ endpoint: 'https://push.test/e1', keys: { p256dh: 'P', auth: 'A' } }), unsubscribe: async () => { log.unsub++; return true; } };
  const reg = { pushManager: { getSubscription: async () => sub, subscribe: async () => { log.order.push('subscribe'); sub = made; return sub; } } };
  const on = {}, sw = {};
  const sb = {
    console: { warn() {}, error() {}, log() {} }, URLSearchParams, setTimeout: (f) => setTimeout(f, 0), clearTimeout, atob, Uint8Array, alert() {},
    location: { search, pathname: '/admin.html' }, history: { replaceState: (a, b, u) => { log.url = u; } },
    navigator: { userAgent: 'x', serviceWorker: { register: async () => reg, getRegistration: async () => reg, addEventListener: (k, f) => { (sw[k] = sw[k] || []).push(f); } } },
    PushManager: {}, Notification: { permission: perm, requestPermission: async () => { log.asked++; log.order.push('ask'); return perm; } },
    addEventListener: (k, f) => { (on[k] = on[k] || []).push(f); },
    document: { getElementById: (id) => (id === 'dashboardScreen' ? { style: { display: ready ? 'grid' : 'none' } } : null), querySelectorAll: () => [], querySelector: () => null },
    sbClient: { rpc: async (name, args) => { log.rpc.push([name, args]); try { return { data: await rpc(name, args), error: null }; } catch (e) { return { data: null, error: e }; } } },
    currentUserRole: 'staff', switchView: (v) => log.views.push(v),
  };
  sb.window = sb; sb.globalThis = sb;
  pushed.forEach(() => { sub = made; });
  vm.createContext(sb);
  vm.runInContext(read('js/push-notify.js') + '\n;globalThis.__still = _srEndpointStillUsed;', sb);
  vm.runInContext(read('js/phone-alerts.js'), sb);
  const settle = async () => { for (let i = 0; i < 25; i++) await new Promise((r) => setTimeout(r, 1)); };
  return { sb, log, PA: sb.PhoneAlerts, settle, load: async () => { (on.load || []).forEach((f) => f()); await settle(); }, message: async (d) => { (sw.message || []).forEach((f) => f({ data: d })); await settle(); } };
}
test('B8 turning it on: the question inside the tap, then the browser is saved; off removes it', async () => {
  const p = page();
  await p.PA.toggleDevice(true);
  eq(p.log.order, ['ask', 'subscribe']);
  eq(p.log.rpc, [['al_office_device_save', { p_endpoint: 'https://push.test/e1', p_p256dh: 'P', p_auth: 'A' }]]);
  ok(p.PA.deviceSwitchHtml().includes('is-on'));
  await p.PA.toggleDevice(false);
  eq(p.log.rpc[1], ['al_office_device_remove', { p_endpoint: 'https://push.test/e1' }]);
  eq(p.log.unsub, 0, 'the browser subscription stays: other alerts share it');
  ok(!p.PA.deviceSwitchHtml().includes('is-on'));
});
test('B9 the browser said no: the switch stays off and says what to do', async () => {
  const p = page({ perm: 'denied' });
  await p.PA.toggleDevice(true);
  eq(p.log.rpc, []);
  ok(!p.PA.deviceSwitchHtml().includes('is-on'));
  ok(p.PA.deviceSwitchHtml().includes('Allow notifications for this site in the browser settings.'));
});
test('B10 before 0147 is live the switch is not shown', async () => {
  const p = page({ rpc: async () => { throw new Error('function al_office_device_has does not exist'); } });
  await p.PA.loadDevice();
  eq(p.PA.deviceSwitchHtml(), '');
});
test('B11 this browser is already on: shown on', async () => {
  const p = page({ rpc: async (n) => n === 'al_office_device_has', pushed: [1] });
  await p.PA.loadDevice();
  ok(p.PA.deviceSwitchHtml().includes('is-on'));
});
test('B12 a tapped alert opens its page once the office is signed in, then the address is clean', async () => {
  const cold = page({ search: '?alview=wpBoard' });
  await cold.load();
  eq(cold.log.views, ['wpBoard']); eq(cold.log.url, '/admin.html');
  const warm = page();
  await warm.message({ type: 'al-open', view: 'reqTools' });
  eq(warm.log.views, ['reqTools']);
  const bad = page({ search: '?alview=userNavigator' });
  await bad.load(); await bad.message({ type: 'al-open', view: 'javascript:1' });
  eq(bad.log.views, []);
  const waiting = page({ search: '?alview=wpBoard', ready: false });
  await waiting.load();
  eq(waiting.log.views, [], 'not before sign-in');
});
test('B14 a tapped alert never drops typed work: the pop-up asks its own question first', async () => {
  const tap = async (opts) => { const p = page(); const SV = popUp(p, opts); await p.message({ type: 'al-open', view: 'reqTools' }); return { p, SV }; };
  let asked = 0;
  eq((await tap({ guard: () => { asked++; return false; } })).p.log.views, [], 'New request with items, "Discard?" answered no');
  eq(asked, 1);
  eq((await tap({ guard: () => true })).p.log.views, ['reqTools'], 'nothing typed, or the user agreed');
  for (const html of ['[data-sv-keep]', 'form.sv-form']) {   // Record purchase, and a form in the pop-up: no question of their own
    const no = await tap({ html, confirm: () => false });
    eq([no.p.asked, no.p.log.views], [1, []], html);
    eq((await tap({ html })).p.log.views, ['reqTools'], html);
  }
  const plain = await tap({});
  eq([plain.p.asked, plain.p.log.views], [0, ['reqTools']], 'an item that is only being read');
});
test('B15 a supervisor\'s alert opens their own tab without reopening the page; office and site alerts never cross', async () => {
  const phone = (opts) => { const p = page(opts); p.tabs = []; p.sb.currentUserRole = 'supervisor'; p.sb.SiteReportPhone = { openTab: (t) => p.tabs.push(t) }; return p; };
  const cold = phone({ search: '?alview=siteNeeds' });
  await cold.load();
  eq([cold.tabs, cold.log.views, cold.log.url], [['needs'], [], '/admin.html'], 'switching the page would drop an open report');
  const warm = phone();
  await warm.message({ type: 'al-open', view: 'siteToday' });
  eq(warm.tabs, ['today']);
  await warm.message({ type: 'al-open', view: 'reqQueue' });
  eq([warm.tabs, warm.log.views], [['today'], []], 'an office alert on a supervisor\'s phone opens nothing');
  const office = page();
  await office.message({ type: 'al-open', view: 'siteNeeds' });
  eq(office.log.views, []);
});
test('B16 a site need opens Daily Reports on Needs; typed work there is asked about first', async () => {
  const p = page(); let opened = 0, may = true;
  p.sb.DailyReportsAdmin = { openNeeds: () => opened++, mayLeave: () => may };
  await p.message({ type: 'al-open', view: 'dailyReports' });
  eq([opened, p.log.views], [1, []]);
  may = false;
  await p.message({ type: 'al-open', view: 'reqQueue' });
  eq(p.log.views, [], 'a half-typed need answer, "Leave?" answered no');
  await p.message({ type: 'al-open', view: 'dailyReports' });
  eq(opened, 2, 'the same page keeps it: nothing to ask');
  may = true;
  await p.message({ type: 'al-open', view: 'reqQueue' });
  eq(p.log.views, ['reqQueue']);
});
test('B17 the switch asks the server once, however often its page is drawn', async () => {
  const p = page({ rpc: async () => false });
  const host = { querySelector: () => ({ addEventListener() {} }) };
  p.PA.wireDeviceSwitch(host); p.PA.wireDeviceSwitch(host); p.PA.wireDeviceSwitch(host);
  await p.settle();
  eq(p.log.rpc.length, 1);
});
test('B14b a pop-up that is already closed is never asked about', async () => {
  const p = page();
  const SV = popUp(p, { guard: () => false });
  SV.closePop();
  await p.message({ type: 'al-open', view: 'reqTools' });
  eq(p.log.views, ['reqTools']);
});
test('B13 turning the project bell off keeps the browser while only office alerts use it (Review Focus 5)', async () => {
  eq(await page({ rpc: async () => true }).sb.__still('https://push.test/e1'), true);
  eq(await page({ rpc: async () => false }).sb.__still('https://push.test/e1'), false);
  eq(await page({ rpc: async () => { throw new Error('down'); } }).sb.__still('https://push.test/e1'), true, 'unsure: keep it');
});

// ── C. The hooks and 0147 ───────────────────────────────────────────
section('C. The hooks and migration 0147');
const JS = () => fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js'));
test('C1 only js/phone-alerts.js calls al_*', () => {
  eq(JS().filter((f) => /['"`]al_[a-z_]+['"`]/.test(read('js/' + f))), ['phone-alerts.js']);
});
test('C2 Navigator: main owner, worker and team leader rows, the state under the switch', () => {
  const n = read('js/user-navigator.js');
  ok(/currentUserRole === 'owner' && window\.PhoneAlerts/.test(n), 'owner only');
  ok(/_alertsLoaded && _easyRoles\.indexOf\(user\.role\)/.test(n), 'roles');
  ok(/Phone alerts: \$\{a\.on \? 'On' : 'Off'\}/.test(n), 'words');
  ok(/PhoneAlerts\.phoneWords\(a\.phone\)/.test(n), 'state');
  ok(/PhoneAlerts\.set\(uid, !!on\)/.test(n), 'set');
});
test('C3 Sites & schedule shows the card and the queue shows the switch; both without phone-alerts.js too', () => {
  const a = read('js/attendance-admin.js'), q = read('js/requests-admin-queue.js');
  ok(/PhoneAlerts\.settingsCardHtml\(/.test(a) && /PhoneAlerts\.wireSettingsCard\(/.test(a));
  ok(/window\.PhoneAlerts \? window\.PhoneAlerts\.settings\(\)/.test(a), 'guarded');
  ok(/toolbar: batchSelect\(\) \+ \(root\.PhoneAlerts \? root\.PhoneAlerts\.deviceSwitchHtml\(\) : ''\)/.test(q), 'beside the batch box');
  ok(/PhoneAlerts\.wireDeviceSwitch\(/.test(q));
});
test('C4 the service worker hands the page name over and has a new version', () => {
  const w = read('service-worker.js');
  ok(!/SW_VERSION: 2026-09-23/.test(w), 'SW_VERSION bumped');
  ok(/view: data\.view \|\| ''/.test(w));
  ok(/if \(d\.view\) c\.postMessage\(\{ type: 'al-open', view: d\.view \}\)/.test(w));
  ok(/if \(d\.pid\) c\.postMessage\(\{ type: 'pm-deeplink', pid: d\.pid, tab: d\.tab \}\)/.test(w), 'the old deep link stays');
});
test('C5 admin.html loads the new files, before the screens that use them, and every changed file has a new tag', () => {
  const h = read('admin.html');
  ok(/css\/phone-alerts\.css\?v=/.test(h));
  const at = (f) => { const i = h.indexOf('src="js/' + f + '?v='); ok(i > 0, f + ' has no ?v='); return i; };
  ['attendance-admin.js', 'requests-admin-queue.js', 'user-navigator.js', 'push-notify.js'].forEach((f) => ok(at('phone-alerts.js') < at(f), 'before ' + f));
  ['phone-alerts.js?v=20261223a', 'attendance-admin.js?v=20261116c', 'requests-admin-queue.js?v=20261214a', 'user-navigator.js?v=20261219a', 'src="js/push-notify.js"'].forEach((old) => ok(!h.includes(old), 'old tag: ' + old));
});
test('C6 migration 0147: definer with a search_path everywhere; no allowed_modules, no money', () => {
  const sql = read('supabase/migrations/0147_workmate_phone_alerts.sql').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  const fns = sql.match(/create or replace function [\s\S]*?\$\$/g) || [];
  ok(fns.length > 20, 'functions: ' + fns.length);
  fns.forEach((f) => ok(/set search_path = public, pg_temp/.test(f), f.slice(0, 70)));
  ok(!/allowed_modules/.test(sql));
  ok(!/amount|price|peso|cost|receipt|budget/i.test(sql), 'a money column');
});

queue.then(() => {
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { failures.forEach((f) => console.log(' - ' + f)); process.exit(1); }
});
