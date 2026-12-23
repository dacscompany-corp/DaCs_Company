// ════════════════════════════════════════════════════════════════════
// PHONE ALERTS, THE SENDER (wm-alerts):  node supabase/tests/wm_alerts_fcm.mjs
//
// Runs the REAL fcm.mjs the Edge Function uses, with a key pair made here and
// a stand-in for the database and for Google. Nothing leaves this computer.
// ════════════════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FN = path.join(ROOT, 'supabase/functions/wm-alerts');
const F = await import(pathToFileURL(path.join(FN, 'fcm.mjs')).href);

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || '') + ' expected ' + y + ', got ' + x);
}

const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', kp.privateKey)).toString('base64');
const ACCOUNT = {
  project_id: 'dacs-test', private_key_id: 'kid1', client_email: 'sender@dacs-test.iam.gserviceaccount.com',
  token_uri: 'https://oauth2.googleapis.com/token',
  private_key: '-----BEGIN PRIVATE KEY-----\n' + der.match(/.{1,64}/g).join('\n') + '\n-----END PRIVATE KEY-----\n',
};
const GROUP = {
  ids: [1, 2], user_id: 'user-a', devices: [{ install_id: 'i1', address: 'fid-1' }],
  title: 'New task', body: 'Install ceiling frame', open: 'task:t1', tag: 'task:t1',
};
const manila = (s) => Date.parse(s.replace(' ', 'T') + '+08:00');
const unregistered = { error: { code: 404, status: 'NOT_FOUND', details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED' }] } };
const mismatch = { error: { code: 403, status: 'PERMISSION_DENIED', details: [{ errorCode: 'SENDER_ID_MISMATCH' }] } };

console.log('\nPhone alerts sender (wm-alerts)');

await test('F1 the signed key: verifies, and carries exactly the messaging permission for one hour', async () => {
  const jwt = await F.signedJwt(ACCOUNT, 1766450000);
  const [h, p, s] = jwt.split('.');
  const read = (x) => JSON.parse(Buffer.from(x, 'base64url').toString('utf8'));
  eq(read(h), { alg: 'RS256', typ: 'JWT', kid: 'kid1' });
  eq(read(p), { iss: ACCOUNT.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: 1766450000, exp: 1766453600 });
  ok(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', kp.publicKey, Buffer.from(s, 'base64url'), new TextEncoder().encode(h + '.' + p)), 'signature');
});

await test('F2 one message: to the installation id, data only, high priority', () => {
  const m = F.messageFor(GROUP, 'fid-1', 600);
  eq(m, { message: { fid: 'fid-1',
    data: { user: 'user-a', title: 'New task', body: 'Install ceiling frame', open: 'task:t1', tag: 'task:t1' },
    android: { priority: 'HIGH', ttl: '600s' } } });
  ok(Object.values(F.messageFor({ ...GROUP, body: null }, 'x', 60).message.data).every((v) => typeof v === 'string'), 'Google refuses anything but text');
});

await test('F3 a phone that is off gets it until 7 PM, and at least a minute', () => {
  eq(F.ttlUntilEvening(manila('2026-12-23 10:00:00')), 32400);
  eq(F.ttlUntilEvening(manila('2026-12-23 18:59:30')), 60);
  eq(F.ttlUntilEvening(manila('2026-12-23 07:00:00')), 43200);
});

await test('F4 what an answer means', () => {
  eq(F.answerOf(200, { name: 'projects/x/messages/1' }), 'sent');
  eq(F.answerOf(404, unregistered), 'gone');
  eq(F.answerOf(403, mismatch), 'gone');
  eq(F.answerOf(404, { error: { status: 'NOT_FOUND' } }), 'retry', 'a wrong project must not forget every phone');
  eq(F.answerOf(403, { error: { status: 'PERMISSION_DENIED' } }), 'retry');
  for (const s of [400, 401, 429, 500, 503]) eq(F.answerOf(s, null), 'retry', String(s));
});

/** A stand-in database and Google. answers: address -> [status, body]. */
function world({ groups, answers = {}, tokenStatus = 200, rpcFails = {} }) {
  const rpcs = [], sends = [];
  return {
    rpcs, sends,
    deps: {
      account: ACCOUNT, now: () => manila('2026-12-23 10:00:00'),
      rpc: async (name, args) => {
        rpcs.push([name, args]);
        if (rpcFails[name]) throw new Error(name + ' failed');
        return name === 'al_claim' ? groups : {};
      },
      fetch: async (url, init) => {
        if (url === ACCOUNT.token_uri) {
          ok(new URLSearchParams(init.body).get('grant_type') === 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'grant');
          return new Response(JSON.stringify(tokenStatus === 200 ? { access_token: 'tok' } : { error: 'invalid_grant' }), { status: tokenStatus });
        }
        const m = JSON.parse(init.body).message;
        sends.push([url, init.headers.Authorization, m.fid]);
        const [status, body] = answers[m.fid] || [200, { name: 'ok' }];
        if (status === 0) throw new Error('network');
        return new Response(JSON.stringify(body), { status });
      },
    },
  };
}
const g = (n, ...addresses) => ({ ...GROUP, ids: [n], devices: addresses.map((a) => ({ install_id: 'i-' + a, address: a })) });
const calls = (w, name) => w.rpcs.filter((r) => r[0] === name).map((r) => r[1]);

await test('F5 a run: one sent phone is enough; a gone phone is forgotten; a fault is tried again', async () => {
  const w = world({
    groups: [g(1, 'a'), g(2, 'gone', 'b'), g(3, 'gone2'), g(4, 'busy'), g(5, 'net'), g(6, 'c')],
    answers: { gone: [404, unregistered], gone2: [403, mismatch], busy: [503, { error: { status: 'UNAVAILABLE' } }], net: [0] },
  });
  eq(await F.sendDue(w.deps), { claimed: 6, sent: 3, gone: 2, failed: 2 });
  eq(calls(w, 'al_claim'), [{ p_limit: 20 }]);
  eq(calls(w, 'al_done'), [{ p_ids: [1] }, { p_ids: [2] }, { p_ids: [3] }, { p_ids: [6] }]);
  eq(calls(w, 'al_device_gone'), [{ p_install: 'i-gone' }, { p_install: 'i-gone2' }]);
  eq(calls(w, 'al_failed'), [{ p_ids: [4], p_error: 'FCM 503 UNAVAILABLE' }, { p_ids: [5], p_error: 'FCM could not be reached' }]);
  eq(w.sends[0], ['https://fcm.googleapis.com/v1/projects/dacs-test/messages:send', 'Bearer tok', 'a']);
});

await test('F6 no permission from Google: every alert is tried again later, none is lost', async () => {
  const w = world({ groups: [g(1, 'a'), g(2, 'b')], tokenStatus: 400 });
  eq(await F.sendDue(w.deps), { claimed: 2, sent: 0, gone: 0, failed: 2 });
  eq(w.sends.length, 0);
  eq(calls(w, 'al_failed').map((c) => c.p_ids), [[1], [2]]);
  ok(!JSON.stringify(w.rpcs).includes('PRIVATE'), 'the key never reaches the database');
});

await test('F7 nothing due: Google is not asked for anything; one broken answer never stops the rest', async () => {
  let asked = 0;
  const w = world({ groups: [] });
  const f = w.deps.fetch; w.deps.fetch = (...a) => { asked++; return f(...a); };
  eq(await F.sendDue(w.deps), { claimed: 0, sent: 0, gone: 0, failed: 0 });
  eq(asked, 0);
  const bad = world({ groups: [g(1, 'a'), g(2, 'b')], rpcFails: { al_done: true } });
  await F.sendDue(bad.deps);
  eq(bad.sends.length, 2);
});

await test('F8 the secret: read whole, or refused without repeating any of it', () => {
  eq(F.readAccount(JSON.stringify(ACCOUNT)).project_id, 'dacs-test');
  for (const bad of ['-----BEGIN PRIVATE KEY-----SECRETPART', '{}', '{"project_id":"x"}', '[]', 'null']) {
    let m = 'no error';
    try { F.readAccount(bad); } catch (e) { m = e.message; }
    eq(m, 'FIREBASE_SERVICE_ACCOUNT is not a service account key');
  }
});

await test('F9 index.ts: the shared key first, collect always, and nothing claimed before Firebase is set up', () => {
  const src = fs.readFileSync(path.join(FN, 'index.ts'), 'utf8');
  const at = (s) => { const i = src.indexOf(s); ok(i > 0, 'missing: ' + s); return i; };
  ok(at('sameKey(bearer, RUN_KEY)') < at('rpc("al_collect"'), 'key before work');
  ok(at('rpc("al_collect"') < at('FIREBASE_SERVICE_ACCOUNT not set'), 'collect before the Firebase check');
  ok(at('FIREBASE_SERVICE_ACCOUNT not set') < at('sendDue('), 'nothing claimed without Firebase');
  ok(!/console\.\w+\([^)]*(ACCOUNT_JSON|account)/.test(src), 'never log the key');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log('  - ' + f); process.exit(1); }
