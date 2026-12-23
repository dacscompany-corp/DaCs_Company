// ═══════════════════════════════════════
// wm-alerts: the Firebase half. No Deno and no imports, so the tests run the
// same file in Node (supabase/tests/wm_alerts_fcm.mjs).
//
// FCM HTTP v1. A phone is addressed by its Firebase installation id ("fid");
// the old registration token is deprecated. Messages carry data only:
// WorkMate itself decides whether to show one, after checking that it is for
// the account signed in on that phone.
// ═══════════════════════════════════════
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const MANILA_MS = 8 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

const b64url = (bytes) => {
  let bin = '';
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64urlText = (s) => b64url(new TextEncoder().encode(s));

/** The service account key from the secret. Its error never repeats the input. */
export function readAccount(text) {
  let a = null;
  try { a = JSON.parse(text); } catch (_e) { /* JSON.parse's own message quotes the text */ }
  if (!a || !['project_id', 'client_email', 'private_key', 'token_uri'].every((k) => typeof a[k] === 'string' && a[k])) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT is not a service account key');
  }
  return a;
}

/** A one-hour request for the messaging permission only, signed with the key. */
export async function signedJwt(account, nowSeconds) {
  const der = Uint8Array.from(atob(account.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const input = b64urlText(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: account.private_key_id })) + '.' +
    b64urlText(JSON.stringify({ iss: account.client_email, scope: SCOPE, aud: account.token_uri, iat: nowSeconds, exp: nowSeconds + 3600 }));
  return input + '.' + b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(input)));
}

/** How long Google keeps it for a phone that is off: until 7 PM Manila. */
export function ttlUntilEvening(nowMs) {
  const local = nowMs + MANILA_MS;
  const evening = Math.floor(local / DAY_MS) * DAY_MS + 19 * 3600 * 1000;
  return Math.max(60, Math.floor((evening - local) / 1000));
}

export function messageFor(group, address, ttlSeconds) {
  const s = (v) => (v == null ? '' : String(v));
  return { message: {
    fid: address,
    data: { user: s(group.user_id), title: s(group.title), body: s(group.body), open: s(group.open), tag: s(group.tag) },
    android: { priority: 'HIGH', ttl: ttlSeconds + 's' },
  } };
}

const codeOf = (body) => ((body && body.error && body.error.details) || []).map((d) => d && d.errorCode).find(Boolean) || '';

/** sent, gone (forget this phone) or retry. Only Google's own two codes mean gone. */
export function answerOf(status, body) {
  if (status >= 200 && status < 300) return 'sent';
  const code = codeOf(body);
  if ((status === 404 && code === 'UNREGISTERED') || (status === 403 && code === 'SENDER_ID_MISMATCH')) return 'gone';
  return 'retry';
}

async function accessToken({ account, fetch, now }) {
  const res = await fetch(account.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: await signedJwt(account, Math.floor(now() / 1000)),
    }).toString(),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || !body.access_token) throw new Error('Google sign-in ' + res.status);
  return body.access_token;
}

/**
 * Sends what is due. deps: { account, rpc(name, args), fetch, now() }.
 * A message counts as sent when one of the person's phones took it, and also
 * when every phone is gone (there is nobody left to send it to).
 */
export async function sendDue(deps) {
  const { account, rpc, fetch, now } = deps;
  const groups = (await rpc('al_claim', { p_limit: 20 })) || [];
  const out = { claimed: groups.length, sent: 0, gone: 0, failed: 0 };
  if (!groups.length) return out;
  // Whatever goes wrong with one alert, the others still go out: an alert
  // nobody answers for comes back by itself after 10 minutes.
  const say = async (name, args) => { try { await rpc(name, args); } catch (_e) { console.error('wm-alerts: ' + name + ' failed'); } };

  let token = '', noToken = '';
  try { token = await accessToken(deps); } catch (e) { noToken = /^Google sign-in \d+$/.test(e.message) ? e.message : 'Google sign-in failed'; }

  for (const g of groups) {
    if (noToken) {
      await say('al_failed', { p_ids: g.ids, p_error: noToken });
      out.failed++;
      continue;
    }
    const answers = await Promise.all((g.devices || []).map(async (d) => {
      try {
        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify(messageFor(g, d.address, ttlUntilEvening(now()))),
        });
        const body = await res.json().catch(() => null);
        const answer = answerOf(res.status, body);
        return { d, answer, why: ['FCM', res.status, codeOf(body) || (body && body.error && body.error.status) || ''].join(' ').trim() };
      } catch (_e) {
        return { d, answer: 'retry', why: 'FCM could not be reached' };
      }
    }));
    for (const a of answers.filter((x) => x.answer === 'gone')) {
      await say('al_device_gone', { p_install: a.d.install_id });
      out.gone++;
    }
    const retry = answers.find((x) => x.answer === 'retry');
    if (retry && !answers.some((x) => x.answer === 'sent')) {
      await say('al_failed', { p_ids: g.ids, p_error: retry.why });
      out.failed++;
    } else {
      await say('al_done', { p_ids: g.ids });
      if (answers.some((x) => x.answer === 'sent')) out.sent++;
    }
  }
  return out;
}
