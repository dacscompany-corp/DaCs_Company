// ════════════════════════════════════════════════════════════════════
// SITE REPORT PUSHES (Task 12):  node tests/site-report-push.test.js
//
// Zero dependencies. Imports the dacs-notify Worker (an ES module) with
// a stubbed globalThis.fetch that records every call and answers by URL.
//   P1 cron 30 8 * * *  -> sr_push_targets {"p_kind":"reminder"}
//   P2 one aes128gcm POST per target, with a vapid Authorization
//   P3 a 410 deletes the subscription; other statuses do not
//   P4 cron 59 15 * * * is still the old run, never sr_push_targets
//   P5 wrangler.toml has exactly the four crons (SETUP.md lists them where the file is absent)
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
// Async tests run one after another: they all stub the one globalThis.fetch.
let asyncTests = Promise.resolve();
function atest(name, fn) {
  asyncTests = asyncTests.then(fn).then(
    () => { passed++; console.log('  ok  ' + name); },
    (e) => { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); });
}
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || '') + ' expected ' + y + ', got ' + x);
}

const ROOT = path.join(__dirname, '..');
const WORKER = path.join(ROOT, 'cloudflare-worker-notify', 'worker.js');
const b64url = (bytes) => Buffer.from(bytes).toString('base64url');

// Import a private .mjs copy so this works whatever "type" package.json has.
async function loadWorker() {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dacs-notify-')), 'worker.mjs');
  fs.writeFileSync(tmp, fs.readFileSync(WORKER, 'utf8'));
  return import(pathToFileURL(tmp).href);
}

async function makeEnv() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE: 'service-role-key',
    VAPID_PUBLIC: b64url(pub),
    VAPID_PRIVATE: jwk.d,
    VAPID_SUBJECT: 'mailto:test@example.com',
    TRIGGER_KEY: 'k',
  };
}

async function makeTarget(n, endpointStatus) {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const p256dh = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
  const auth = b64url(crypto.getRandomValues(new Uint8Array(16)));
  return {
    sub_id: '00000000-0000-0000-0000-00000000000' + n,
    endpoint: 'https://push.example.test/send/' + n,
    p256dh, auth,
    payload: { title: 'Daily report', body: 'Reminder ' + n, url: '/admin.html' },
    status: endpointStatus,
  };
}

// Stub fetch; answers by URL. Returns the call log and a restore function.
function stubFetch(targets, opts = {}) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    calls.push({ url, method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    if (url.includes('/rest/v1/rpc/sr_push_targets')) {
      if (opts.rpcFails) return new Response('boom', { status: 500 });
      return new Response(JSON.stringify(targets.map(({ status, ...row }) => row)), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/rest/v1/sr_push_subscriptions')) return new Response('', { status: 204 });
    if (url.includes('/rest/v1/push_subscriptions')) return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    const t = targets.find(x => x.endpoint === url);
    if (t) return new Response('', { status: t.status || 201 });
    return new Response('unexpected ' + url, { status: 599 });
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}

async function fireCron(worker, cron, env) {
  const pending = [];
  await worker.default.scheduled({ cron }, env, { waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
}

console.log('\nSite report pushes (dacs-notify)');

atest('P1 cron 30 8 * * * posts {"p_kind":"reminder"} to rpc/sr_push_targets', async () => {
  const worker = await loadWorker(); const env = await makeEnv();
  const stub = stubFetch([await makeTarget(1, 201)]);
  try { await fireCron(worker, '30 8 * * *', env); } finally { stub.restore(); }
  const rpc = stub.calls.filter(c => c.url.includes('/rest/v1/rpc/sr_push_targets'));
  eq(rpc.length, 1, 'one rpc call');
  eq(rpc[0].method, 'POST', 'method');
  eq(JSON.parse(rpc[0].body), { p_kind: 'reminder' }, 'body');
  ok(String(rpc[0].headers.Authorization).includes('service-role-key'), 'service-role header');
  // the 10:00 UTC cron is the evening summary
  const stub2 = stubFetch([]);
  try { await fireCron(worker, '0 10 * * *', env); } finally { stub2.restore(); }
  const rpc2 = stub2.calls.filter(c => c.url.includes('/rest/v1/rpc/sr_push_targets'));
  eq(JSON.parse(rpc2[0].body), { p_kind: 'summary' }, 'summary body');
});

atest('P2 each target gets one aes128gcm POST to its endpoint with a vapid Authorization', async () => {
  const worker = await loadWorker(); const env = await makeEnv();
  const targets = [await makeTarget(1, 201), await makeTarget(2, 201)];
  const stub = stubFetch(targets);
  try { await fireCron(worker, '30 8 * * *', env); } finally { stub.restore(); }
  for (const t of targets) {
    const sends = stub.calls.filter(c => c.url === t.endpoint);
    eq(sends.length, 1, 'one send to ' + t.endpoint);
    eq(sends[0].method, 'POST', 'method');
    eq(sends[0].headers['Content-Encoding'], 'aes128gcm', 'Content-Encoding');
    ok(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/.test(sends[0].headers.Authorization), 'vapid Authorization: ' + sends[0].headers.Authorization);
    ok(sends[0].body && sends[0].body.length > 86, 'encrypted body present');
  }
});

atest('P3 a 410 deletes sr_push_subscriptions?id=eq.<sub_id>', async () => {
  const worker = await loadWorker(); const env = await makeEnv();
  const gone = await makeTarget(1, 410), kept = await makeTarget(2, 500), good = await makeTarget(3, 201);
  const stub = stubFetch([gone, kept, good]);
  let out;
  try { out = await worker.srRun(env, 'summary', true); } finally { stub.restore(); }
  const dels = stub.calls.filter(c => c.method === 'DELETE');
  eq(dels.length, 1, 'only the 410 is deleted');
  ok(dels[0].url.endsWith('/rest/v1/sr_push_subscriptions?id=eq.' + gone.sub_id), 'delete url ' + dels[0].url);
  eq(out.kind, 'summary', 'debug kind');
  eq(out.targets, 3, 'debug targets');
  eq(out.sends.map(s => s.status), [410, 500, 201], 'a failing send does not stop the next');
});

atest('P4 cron 59 15 * * * still calls the old run (push_subscriptions), never sr_push_targets', async () => {
  const worker = await loadWorker(); const env = await makeEnv();
  const stub = stubFetch([]);
  try { await fireCron(worker, '59 15 * * *', env); } finally { stub.restore(); }
  ok(stub.calls.some(c => c.url.includes('/rest/v1/push_subscriptions?')), 'reads push_subscriptions');
  ok(!stub.calls.some(c => c.url.includes('sr_push_targets')), 'never sr_push_targets');
});

test('P5 wrangler.toml has exactly the four crons (SETUP.md lists them where the file is absent)', () => {
  const CRONS = ['59 15 * * *', '30 8 * * *', '0 10 * * *', '*/5 * * * *'];
  const file = path.join(ROOT, 'cloudflare-worker-notify', 'wrangler.toml');
  // wrangler.toml is git-ignored, so a fresh checkout (CI) has none: then the setup notes must list every cron.
  if (!fs.existsSync(file)) {
    const setup = fs.readFileSync(path.join(ROOT, 'cloudflare-worker-notify', 'SETUP.md'), 'utf8');
    for (const c of CRONS) ok(setup.includes('`' + c + '`'), 'SETUP.md lists ' + c);
    return;
  }
  const m = fs.readFileSync(file, 'utf8').match(/^crons\s*=\s*\[([^\]]*)\]/m);
  ok(m, 'crons line');
  eq(m[1].split(',').map(s => s.trim().replace(/"/g, '')), CRONS, 'crons');
});

// ── Minor 6: turning Project Management push off must keep a browser subscription the Site Report summary still uses ──
async function pmTurnOff(srHas) {
  const vm = require('vm');
  const calls = { unsub: 0, pushHas: [] };
  let rows = [{ id: 'r1' }];
  const q = { where() { return q; }, get: async () => ({ empty: rows.length === 0, docs: rows }), doc() { return { delete: async () => { rows = []; } }; } };
  const sub = { endpoint: 'https://push.test/e1', unsubscribe: async () => { calls.unsub++; return true; } };
  const reg = { pushManager: { getSubscription: async () => sub } };
  const sb = { console, setTimeout, alert() {}, history: {}, location: { search: '', pathname: '/' } };
  sb.window = sb; sb.globalThis = sb;
  sb.PushManager = {}; sb.Notification = { permission: 'granted' };
  sb.navigator = { userAgent: 'x', serviceWorker: { register: async () => reg, getRegistration: async () => reg, addEventListener() {} } };
  sb.document = { getElementById: () => null };
  sb.addEventListener = () => {};
  sb.db = { collection: () => q };
  if (srHas) sb.SiteReportData = { pushHas: async (ep, kind) => { calls.pushHas.push(kind); return srHas.indexOf(kind) >= 0; } };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'push-notify.js'), 'utf8'), sb, { filename: 'push-notify.js' });
  await sb.pmPushRefreshBell('p1', 'Project');
  await sb.pmPushToggle();
  return calls;
}
atest('P6 PM turn-off keeps the browser subscription while a Site Report summary or reminder uses it', async () => {
  const a = await pmTurnOff(['summary']);
  eq(a.unsub, 0, 'summary subscription: no unsubscribe()');
  const b = await pmTurnOff(['reminder']);
  eq(b.unsub, 0, 'reminder subscription: no unsubscribe()');
  const c = await pmTurnOff([]);
  eq(c.unsub, 1, 'no Site Report use: unsubscribes as before');
  eq(c.pushHas, ['summary', 'reminder'], 'both kinds are checked');
  const d = await pmTurnOff(null);
  eq(d.unsub, 1, 'no SiteReportData on the page: unsubscribes as before');
});
test('P7 push-notify.js never calls sr_* itself', () => {
  ok(!/sr_push|rpc\(\s*['"]sr_/.test(fs.readFileSync(path.join(ROOT, 'js', 'push-notify.js'), 'utf8')), 'goes through SiteReportData');
});

asyncTests.then(() => {
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { console.log('\nFailures:\n  ' + failures.join('\n  ')); process.exit(1); }
});
