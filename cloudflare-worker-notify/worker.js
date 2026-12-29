/**
 * DAC's Admin — nightly Project Management push (Cloudflare Worker, free tier).
 * ----------------------------------------------------------------------------
 * Cron fires at 15:59 UTC = 11:59 PM Philippine time. For every device that
 * opted in (push_subscriptions), it computes that project's numbers from
 * Supabase and sends a Web Push the service worker shows on the device.
 *
 * No npm deps — Web Push (RFC 8291) + VAPID (RFC 8292) via Web Crypto.
 *
 * Secrets/vars (set with `npx wrangler secret put NAME`):
 *   SUPABASE_URL           e.g. https://hqbg...supabase.co   (var is fine)
 *   SUPABASE_SERVICE_ROLE  service-role key (reads all rows; keep secret)
 *   VAPID_PUBLIC           VAPID public key  (base64url)
 *   VAPID_PRIVATE          VAPID private key (base64url)
 *   VAPID_SUBJECT          e.g. mailto:you@yourdomain.com
 *   TRIGGER_KEY            any random string — lets you test via /run?key=...
 *   REPORT_EMAIL_KEY       shared with the sr-report-email Edge Function (0131), wm-alerts and progress-report-email;
 *                          the same value is set there with `supabase secrets set`
 */

export default {
  async scheduled(event, env, ctx) {
    // 16:30 and 18:00 Manila: site report reminder and evening summary.
    if (event.cron === '30 8 * * *') ctx.waitUntil(srRun(env, 'reminder', false));
    else if (event.cron === '0 10 * * *') ctx.waitUntil(srRun(env, 'summary', false));
    // Every 5 minutes: email each new Site Daily Report as a PDF (0131), send the WorkMate and
    // office alerts (0147), and take the Morning Progress Report's next steps (0149).
    // Apart from each other: one failing never stops the others.
    else if (event.cron === '*/5 * * * *') ctx.waitUntil(Promise.all([srEmailRun(env), alRun(env), mpRun(env)].map(logged)));
    else ctx.waitUntil(run(env, false));
  },
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/run' && url.searchParams.get('key') === env.TRIGGER_KEY) {
      const debug = url.searchParams.get('debug') === '1';
      try {
        const job = url.searchParams.get('job');
        const out = job === 'email' ? await srEmailRun(env)
          : job === 'alerts' ? await alRun(env)
          : job === 'progress' ? await mpRun(env)
          : (job === 'reminder' || job === 'summary') ? await srRun(env, job, debug) : await run(env, debug);
        if (debug) return new Response(JSON.stringify(out, null, 2), { headers: { 'Content-Type': 'application/json' } });
        return new Response('ran');
      } catch (e) {
        return new Response('error: ' + e.message + '\n' + (e.stack || ''), { status: 500 });
      }
    }
    return new Response('ok');
  },
};

// For runs that share one cron: a failure is logged, and the others still run.
const logged = (p) => p.catch((e) => { console.error(e.message); });

// ── Main ────────────────────────────────────────────────────────────────
async function run(env, debug) {
  const results = [];
  const subs = await sb(env, 'push_subscriptions?select=*');
  if (!subs.length) return debug ? { subs: 0, note: 'No subscriptions stored.' } : undefined;

  const byProj = {};
  subs.forEach(s => { (byProj[s.project_id] = byProj[s.project_id] || []).push(s); });
  const today = phtDate();
  let lastMessages = null;

  for (const pid in byProj) {
    let data = null;
    try { data = await computeMetrics(env, pid, today); }
    catch (e) { if (debug) results.push({ pid, msgError: e.message }); }

    for (const s of byProj[pid]) {
      const audience = s.audience || 'admin';
      const messages = !data
        ? [{ title: "DAC's — summary unavailable", body: "Couldn't load tonight's numbers.",
             url: audience === 'partner' ? (s.page || '/') : '/admin.html', tag: 'pm-daily-err-' + pid }]
        : (audience === 'partner' ? partnerMessages(data, pid, s) : adminMessages(data, pid));
      lastMessages = messages;
      let dead = false;
      for (const msg of messages) {        // separate notification per metric
        if (dead) break;
        try {
          const r = await sendPush(s, JSON.stringify(msg), env);
          if (debug) results.push({ pid, audience, metric: msg.title, status: r.status, body: r.text });
          if (r.status === 404 || r.status === 410) {
            await sb(env, `push_subscriptions?id=eq.${s.id}`, { method: 'DELETE' });
            dead = true;
          }
        } catch (e) {
          if (debug) results.push({ pid, audience, metric: msg.title, error: e.message });
        }
      }
    }
  }
  return debug ? { subs: subs.length, today, messages: lastMessages, sends: results } : undefined;
}

// ── Site report pushes (Site Supervisor Daily Report) ─────────────────────
// The server (sr_push_targets) decides who gets what and returns nothing on
// Sundays. One failing send never stops the rest; only 404/410 removes a sub.
// ── Site Daily Report email (0131) ──────────────────────────────────────
// The Edge Function does the work (PDF + email) and keeps the queue; this only
// wakes it. Nothing here sees a report.
async function srEmailRun(env) {
  if (!env.REPORT_EMAIL_KEY) return { skipped: 'REPORT_EMAIL_KEY not set' };
  const res = await fetch(`${env.SUPABASE_URL}/functions/v1/sr-report-email`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.REPORT_EMAIL_KEY}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  const text = await res.text();
  if (!res.ok) throw new Error('sr-report-email ' + res.status + ': ' + text.slice(0, 200));
  try { return JSON.parse(text); } catch (e) { return { raw: text.slice(0, 200) }; }
}

// ── Morning Progress Report (0149) ──────────────────────────────────────
// The Edge Function takes one step per call (one site's PDF, or the email), so
// this calls it again while there is more. Six at most: Cloudflare's free plan
// allows about 50 requests in one run, shared with the alerts. What is left is
// done 5 minutes later.
async function mpRun(env) {
  if (!env.REPORT_EMAIL_KEY) return { skipped: 'REPORT_EMAIL_KEY not set' };
  const steps = [];
  while (steps.length < 6) {
    const res = await fetch(`${env.SUPABASE_URL}/functions/v1/progress-report-email`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.REPORT_EMAIL_KEY}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const text = await res.text();
    if (!res.ok) throw new Error('progress-report-email ' + res.status + ': ' + text.slice(0, 200));
    const out = JSON.parse(text);
    steps.push(out.did + (out.failed ? ' failed' : ''));
    if (!out.more) break;
  }
  return { steps };
}
export { mpRun };

async function srRun(env, kind, debug) {
  const targets = await sb(env, 'rpc/sr_push_targets', { method: 'POST', body: JSON.stringify({ p_kind: kind }) });
  const sends = [];
  for (const t of targets) {
    try {
      const r = await sendPush({ endpoint: t.endpoint, p256dh: t.p256dh, auth: t.auth }, JSON.stringify(t.payload), env);
      sends.push({ status: r.status });
      if (r.status === 404 || r.status === 410) {
        try { await sb(env, `sr_push_subscriptions?id=eq.${t.sub_id}`, { method: 'DELETE' }); }
        catch (e) { sends[sends.length - 1].deleteError = e.message; }
      }
    } catch (e) {
      sends.push({ error: e.message });
    }
  }
  return debug ? { kind, targets: targets.length, sends } : undefined;
}
export { srRun };

// ── Phone and office alerts (0147, 0148) ──────────────────────────────────
// wm-alerts queues everything new and sends the workers' part through
// Firebase. Then this worker sends the office's part and the site supervisors'
// part, as web pushes. The server decides who gets what, and when. One part
// failing never stops the others.
async function alRun(env) {
  const step = async (name, fn) => {
    try { return await fn(env); } catch (e) { console.error(name + ': ' + e.message); return { error: e.message }; }
  };
  return {
    news: await step('alNewsRun', alNewsRun),
    office: await step('alOfficeRun', alOfficeRun),
    supervisors: await step('alSupervisorRun', alSupervisorRun),
  };
}

async function alNewsRun(env) {
  if (!env.REPORT_EMAIL_KEY) return { skipped: 'REPORT_EMAIL_KEY not set' };
  const res = await fetch(`${env.SUPABASE_URL}/functions/v1/wm-alerts`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.REPORT_EMAIL_KEY}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  const text = await res.text();
  if (!res.ok) throw new Error('wm-alerts ' + res.status + ': ' + text.slice(0, 200));
  try { return JSON.parse(text); } catch (e) { return { raw: text.slice(0, 200) }; }
}

function officePayload(p) {
  return { ...p, icon: '/icons/notif-icon.png', badge: '/icons/notif-bell.png' };
}

const alRpc = (env, name, args) => sb(env, 'rpc/' + name, { method: 'POST', body: JSON.stringify(args) });
const alOfficeRun = (env) => alSend(env, 'al_office_claim', 20, (id) => alRpc(env, 'al_office_device_gone', { p_id: id }));
// A supervisor's phone is the one the 4:30 PM reminder goes to (0130). Few at a
// time: Cloudflare's free plan allows about 50 requests in one run.
const alSupervisorRun = (env) => alSend(env, 'al_supervisor_claim', 5, (id) => sb(env, `sr_push_subscriptions?id=eq.${id}`, { method: 'DELETE' }));

// One group = one person's waiting alerts in one push, to each of their browsers.
async function alSend(env, claim, limit, gone) {
  // A mark that fails leaves the alert "sending"; the server takes it again after 10 minutes.
  const tell = async (p) => { try { await p; } catch (e) { console.error(e.message); } };
  const mark = (name, args) => tell(alRpc(env, name, args));
  const groups = (await alRpc(env, claim, { p_limit: limit })) || [];
  const out = { claimed: groups.length, sent: 0, gone: 0, failed: 0 };
  for (const g of groups) {
    let took = false, why = '';
    for (const sub of g.subs) {
      try {
        const r = await sendPush(sub, JSON.stringify(officePayload(g.payload)), env);
        if (r.status === 404 || r.status === 410) { await tell(gone(sub.id)); out.gone++; }
        else if (r.status >= 200 && r.status < 300) took = true;
        else why = 'push ' + r.status;
      } catch (e) { why = 'push could not be sent'; }
    }
    if (why && !took) { await mark('al_failed', { p_ids: g.ids, p_error: why }); out.failed++; }
    else { await mark('al_done', { p_ids: g.ids }); if (took) out.sent++; }
  }
  return out;
}
export { alNewsRun, alOfficeRun, alSupervisorRun, officePayload };

// ── Metrics (mirror the admin app's formulas) ─────────────────────────────
const peso   = n => '₱' + Math.round(n).toLocaleString('en-PH');
const signed = n => (n < 0 ? '−' : '+') + peso(Math.abs(n));

async function computeMetrics(env, pid, today) {
  // select=* : a column the database does not have yet never costs the alert its project name
  const [projRow] = await sb(env, `construction_projects?id=eq.${pid}&select=*`).catch(() => []);
  const bills = await sb(env, `weekly_bills?project_id=eq.${pid}&select=*`);
  const reqs  = await sb(env, `payment_requests?construction_project_id=eq.${pid}&select=*`).catch(() => []);
  const ms    = await sb(env, `milestones?project_id=eq.${pid}&select=*`).catch(() => []);
  const funds = await sb(env, `revolving_fund_requests?project_id=eq.${pid}&select=*`).catch(() => []);

  const directCost = bills.reduce((s, b) => s + directCostOf(b), 0);
  const paid       = paidOf(reqs);
  const daily      = bills.filter(b => b.week_ending_date === today).reduce((s, b) => s + directCostOf(b), 0);
  const totalFund  = funds.reduce((s, f) => s + (Number(f.amount) || 0), 0);
  const spentWeeks = funds.reduce((s, f) => s + weekDirectCost(bills, f.week_start), 0);

  return {
    name:       (projRow && (projRow.client_name || projRow.project_name)) || 'Project',
    branch:     !!projRow && projRow.is_branch === true,   // our own job (0152): costs only
    directCost,
    netCash:    paid - directCost,                 // Remaining cash receipt (all-time)
    progress:   progressOf(ms),                    // Progress %
    daily,                                         // Today's expenses (direct cost dated today)
    runBal:     totalFund - spentWeeks,            // Revolving-fund running balance
  };
}
// Nobody is billed for a company branch, so it has no cash receipt and no revolving balance to report.
const metricsFor = (d, metrics) => d.branch ? metrics.filter(m => m.key !== 'money' && m.key !== 'revbal') : metrics;

// ADMIN: 5 metrics, deep-link to the workspace tab, alerts on negatives.
function adminMessages(d, pid) {
  const metrics = [
    { key: 'money',  label: 'Remaining cash receipt', value: signed(d.netCash),  emoji: '💵', tab: 'money',    alert: d.netCash < 0 },
    { key: 'prog',   label: 'Progress',               value: d.progress + '%',   emoji: '📈', tab: 'progress', alert: false },
    { key: 'direct', label: 'Direct cost',            value: peso(d.directCost), emoji: '🏗️', tab: 'overview', alert: false },
    { key: 'today',  label: "Today's expenses",       value: peso(d.daily),      emoji: '🧾', tab: 'week',     alert: false },
    { key: 'revbal', label: 'Revolving balance',      value: signed(d.runBal),   emoji: '🔄', tab: 'money',    alert: d.runBal < 0 },
  ];
  return metricsFor(d, metrics).map(m => ({
    title:   `${m.emoji} ${m.label}${m.alert ? ' ⚠️' : ''}`,
    body:    `${d.name} · ${m.value}`,
    url:     `/admin.html?pmproject=${pid}&pmtab=${m.tab}`,
    pid, tab: m.tab,
    icon:    '/icons/notif-icon.png',    // DAC's logo on solid white (opaque — no blue placeholder box)
    badge:   '/icons/notif-bell.png',   // small monochrome bell shown in the status bar
    tag:     `pm-daily-${pid}-${m.key}`,
    requireInteraction: m.alert,
    vibrate: m.alert ? [200, 100, 200] : [80],
    actions: [{ action: 'open', title: 'Open' }, { action: 'dismiss', title: 'Dismiss' }],
  }));
}

// PARTNER/CLIENT: 4 partner-facing metrics; opens their portal page on tap.
function partnerMessages(d, pid, sub) {
  const url = sub.page || '/';
  const metrics = [
    { key: 'direct', label: 'Direct cost',            value: peso(d.directCost), emoji: '🏗️', alert: false },
    { key: 'money',  label: 'Remaining cash receipt', value: signed(d.netCash),  emoji: '💵', alert: d.netCash < 0 },
    { key: 'prog',   label: 'Progress',               value: d.progress + '%',   emoji: '📈', alert: false },
    { key: 'today',  label: "Today's expenses",       value: peso(d.daily),      emoji: '🧾', alert: false },
  ];
  return metricsFor(d, metrics).map(m => ({
    title:   `${m.emoji} ${m.label}${m.alert ? ' ⚠️' : ''}`,
    body:    `${d.name} · ${m.value}`,
    url,
    icon:    '/icons/notif-icon.png',    // DAC's logo on solid white (opaque — no blue placeholder box)
    badge:   '/icons/notif-bell.png',   // small monochrome bell shown in the status bar
    tag:     `pm-daily-partner-${pid}-${m.key}`,
    requireInteraction: m.alert,
    vibrate: m.alert ? [200, 100, 200] : [80],
    actions: [{ action: 'open', title: 'Open' }, { action: 'dismiss', title: 'Dismiss' }],
  }));
}

function directCostOf(b) {
  const dct = Number(b.direct_cost_total) || 0;
  if (dct) return dct;
  const lm = (Number(b.labor) || 0) + (Number(b.materials) || 0);
  if (lm) return lm;
  return (Number(b.grand_total) || 0) - (Number(b.management_fee) || 0);
}
function paidOf(reqs) {
  return reqs.reduce((s, r) => {
    if (r.status === 'verified') return s + (Number(r.amount_paid) || Number(r.paid_amount) || Number(r.total_amount) || 0);
    return s + (Number(r.amount_paid) || 0);
  }, 0);
}
function progressOf(ms) {
  if (!ms.length) return 0;
  const items = ms.map(m => m.data || m);   // milestones store fields in a `data` jsonb column
  const hasPct = items.some(x => x.percentage != null && x.percentage !== '' && !isNaN(x.percentage));
  if (hasPct) return Math.round(items.filter(x => x.status === 'completed').reduce((s, x) => s + (Number(x.percentage) || 0), 0));
  const done = items.filter(x => x.status === 'completed').length;
  return Math.round(done / items.length * 100);
}
function weekDirectCost(bills, weekStart) {
  if (!weekStart) return 0;
  const start = new Date(weekStart + 'T00:00:00'); const end = new Date(start); end.setDate(end.getDate() + 6);
  const pad = n => String(n).padStart(2, '0');
  const endStr = end.getFullYear() + '-' + pad(end.getMonth() + 1) + '-' + pad(end.getDate());
  return bills.filter(b => b.week_ending_date && b.week_ending_date >= weekStart && b.week_ending_date <= endStr)
              .reduce((s, b) => s + directCostOf(b), 0);
}
function phtDate() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const pad = n => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}

// ── Supabase REST ─────────────────────────────────────────────────────────
async function sb(env, path, opts = {}) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) throw new Error('Supabase ' + path + ' ' + res.status);
  if (opts.method === 'DELETE') return null;
  return res.json();
}

// ── Web Push (RFC 8291 aes128gcm) + VAPID (RFC 8292 ES256) ────────────────
async function sendPush(sub, payloadStr, env) {
  const endpoint = sub.endpoint;
  const aud = new URL(endpoint).origin;
  const jwt = await vapidJWT(aud, env.VAPID_SUBJECT || 'mailto:admin@example.com', env.VAPID_PUBLIC, env.VAPID_PRIVATE);
  const body = await encryptPayload(payloadStr, sub.p256dh, sub.auth);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      TTL: '86400',
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC}`,
    },
    body,
  });
  let text = '';
  if (!(res.status >= 200 && res.status < 300)) { try { text = (await res.text()).slice(0, 300); } catch (_) {} }
  return { status: res.status, text };
}

async function vapidJWT(aud, subject, pubB64, privB64) {
  const enc = o => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const header = { typ: 'JWT', alg: 'ES256' };
  const payload = { aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject };
  const signingInput = enc(header) + '.' + enc(payload);
  const pub = b64urlDecode(pubB64);
  const jwk = {
    kty: 'EC', crv: 'P-256', ext: true,
    x: b64url(pub.slice(1, 33)),
    y: b64url(pub.slice(33, 65)),
    d: b64url(b64urlDecode(privB64)),
  };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(signingInput));
  return signingInput + '.' + b64url(new Uint8Array(sig));
}

async function encryptPayload(payloadStr, p256dhB64, authB64) {
  const te = new TextEncoder();
  const clientPub = b64urlDecode(p256dhB64);  // 65 bytes
  const authSecret = b64urlDecode(authB64);   // 16 bytes
  const serverKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const serverPub = new Uint8Array(await crypto.subtle.exportKey('raw', serverKeys.publicKey)); // 65 bytes
  const clientKey = await crypto.subtle.importKey('raw', clientPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: clientKey }, serverKeys.privateKey, 256));

  const ikmInfo = concat(te.encode('WebPush: info'), new Uint8Array([0]), clientPub, serverPub);
  const ikm = await hkdf(authSecret, shared, ikmInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, concat(te.encode('Content-Encoding: aes128gcm'), new Uint8Array([0])), 16);
  const nonce = await hkdf(salt, ikm, concat(te.encode('Content-Encoding: nonce'), new Uint8Array([0])), 12);

  const plaintext = concat(te.encode(payloadStr), new Uint8Array([2])); // single, last record
  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plaintext));

  const rs = new Uint8Array([0, 0, 0x10, 0]);          // record size 4096
  const idlen = new Uint8Array([serverPub.length]);    // 65
  return concat(salt, rs, idlen, serverPub, ct);
}

async function hkdf(salt, ikm, info, len) {
  const baseKey = await crypto.subtle.importKey('raw', ikm, { name: 'HKDF' }, false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, baseKey, len * 8);
  return new Uint8Array(bits);
}

// ── helpers ───────────────────────────────────────────────────────────────
function concat(...arrs) {
  let len = 0; arrs.forEach(a => len += a.length);
  const out = new Uint8Array(len); let o = 0;
  arrs.forEach(a => { out.set(a, o); o += a.length; });
  return out;
}
function b64url(bytes) {
  let bin = ''; const a = new Uint8Array(bytes);
  for (let i = 0; i < a.length; i++) bin += String.fromCharCode(a[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s + pad);
  const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a;
}
