// ════════════════════════════════════════════════════════════════════
// MORNING PROGRESS REPORT EMAIL (0149):  node tests/progress-report-email.test.js
//
// Zero dependencies. The PDF is drawn in supabase/tests/progress_report_pdf.mjs
// (it needs pdf-lib); here: the subject, the email's words, the file names, the
// message, and source fences on the Edge Function, the worker and the money rules.
// tests/fixtures/morning-report-run.json is one saved report, in the shape mp_claim
// (0149) returns; supabase/tests/morning_report.pglite.mjs keeps the shape true.
// Design: docs/superpowers/specs/2026-12-24-morning-progress-report-design.md
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || '') + '\n         expected ' + y + '\n         got      ' + x);
}
const sample = () => JSON.parse(read('tests/fixtures/morning-report-run.json'));

(async () => {
  const D = await import(pathToFileURL(path.join(__dirname, '..', 'supabase/functions/progress-report-email/doc.mjs')).href);

  const code = (s) => s.replace(/^\s*\/\/.*$/gm, '').replace(/^\s*--.*$/gm, '');

  console.log('\nD. The words');
  await test('D1 the subject: sites with a Time Out, different people, one of each, no work, two parts', () => {
    const r = sample();
    eq(D.summarySubject(r), 'Morning Progress Report, Thu 24 Dec 2026: 2 sites, 5 workers');
    r.sites[1].workers = 0; r.sites[1].trades = []; r.workers = 1;
    eq(D.summarySubject(r), 'Morning Progress Report, Thu 24 Dec 2026: 1 site, 1 worker', 'a site where nobody timed out is not counted');
    eq(D.summarySubject(r, 1, 2), 'Morning Progress Report, Thu 24 Dec 2026: 1 site, 1 worker (1 of 2)');
    r.sites = []; r.workers = 0;
    eq(D.summarySubject(r, 1, 1), 'Morning Progress Report, Thu 24 Dec 2026: no work recorded');
  });
  await test('D2 the whole email, as in the design', () => {
    eq(D.summaryText(sample(), []).split('\n'), [
      'Work done on Wed 23 Dec 2026',
      '',
      'SITE A · 4 workers · 14 photos',
      '  Finished (BOQ): 45%, BOQ last saved 20 Dec',
      '  ELECTRICAL   Worker 1: "Installed the kitchen outlets"',
      '  CARPENTRY    Worker 2: "Fixed the cabinet doors"',
      '               Worker 3: "Installed two wall cabinets"',
      '  CEILING      Worker 4 (Helper): "Helped put up the ceiling boards"',
      '  No Time Out: Worker 5',
      '',
      'SITE B · 1 worker · 3 photos',
      '  Finished (BOQ): not recorded',
      '  PAINTING     Worker 6: "First coat, second floor bedroom" (late, from Tue 22 Dec)',
      '',
      'NO WORK RECORDED: Site C, Site D',
      '',
      'Attached: Site-A-2026-12-24.pdf, Site-B-2026-12-24.pdf',
      '',
      "Sent automatically by DAC's Web.",
      '']);
  });
  await test('D3 a site whose PDF could not be made says so and is not in the attached list', () => {
    const t = D.summaryText(sample(), [2]);
    const b = t.slice(t.indexOf('SITE B'));
    ok(b.includes('  The PDF for this site could not be made.\n'), t);
    ok(!t.slice(0, t.indexOf('SITE B')).includes('could not be made'), 'site A is fine');
    ok(t.includes('Attached: Site-A-2026-12-24.pdf\n'), t);
    ok(D.summaryHtml(sample(), [2]).includes('The PDF for this site could not be made.'));
  });
  await test('D4 a note over 300 characters is cut in the email', () => {
    const r = sample();
    r.sites[0].trades[0].people[0].note = 'a'.repeat(299) + ' bcd';
    ok(D.summaryText(r, []).includes('"' + 'a'.repeat(299) + '…"'));
    r.sites[0].trades[0].people[0].note = 'a'.repeat(300);
    ok(D.summaryText(r, []).includes('"' + 'a'.repeat(300) + '"'), '300 is whole');
  });
  await test('D5 odd words are shown safely: line breaks become spaces, HTML is escaped, an emoji is never cut in half', () => {
    const r = sample();
    r.sites[0].name = 'Lot <1> & "2"';
    r.sites[0].trades[0].people[0].note = 'Line one\nline two <b>x</b> 👍';
    ok(D.summaryText(r, []).includes('"Line one line two <b>x</b> 👍"'));
    const h = D.summaryHtml(r, []);
    ok(h.includes('Line one line two &lt;b&gt;x&lt;/b&gt; 👍') && !h.includes('<b>x'), 'escaped note');
    ok(/LOT &lt;1&gt; &amp; &quot;2&quot;/i.test(h), 'escaped site');
    r.sites[0].trades[0].people[0].note = 'a'.repeat(298) + '👍👍👍';
    const line = D.summaryText(r, []).split('\n').find((l) => l.includes('aaa'));
    ok(line.endsWith('a👍…"') && line.isWellFormed(), 'no half emoji: ' + JSON.stringify(line.slice(-6)));
  });
  await test('D6 file names: safe letters, the day, and a number for a second site with the same name', () => {
    const r = sample(), s = r.sites[0];
    eq(D.siteFileName(r, s), 'Site-A-2026-12-24.pdf');
    eq(D.siteFileName(r, { ...s, same_name_no: 2 }), 'Site-A-2-2026-12-24.pdf');
    eq(D.siteFileName(r, { ...s, name: 'Peña / Lot 4 "B"' }), 'Pena-Lot-4-B-2026-12-24.pdf');
    eq(D.siteFileName(r, { ...s, name: '水泥' }), 'Site-2026-12-24.pdf');
  });
  await test('D7 the message: from and to the sender, each address in Bcc once, one Message-ID per report and part', () => {
    const files = [{ name: 'Site-A-2026-12-24.pdf', bytes: new Uint8Array([1, 2, 3]) }];
    const step = { kind: 'email', run: sample(), to: ['A@x.test', 'dacsapplication@gmail.com', 'a@x.test ', 'b@x.test'], part: 1, parts: 1, files: [], failed: [2] };
    const o = D.runMail(step, 'dacsapplication@gmail.com', files);
    eq([o.from, o.to, o.bcc], ['"DAC\'s Site Reports" <dacsapplication@gmail.com>', 'dacsapplication@gmail.com', ['a@x.test', 'b@x.test']]);
    eq([o.subject, o.text, o.html], [D.summarySubject(step.run, 1, 1), D.summaryText(step.run, [2]), D.summaryHtml(step.run, [2])]);
    eq(o.messageId, '<mp-report-7-1@dacs-site-reports>');
    eq(D.runMail(step, 'dacsapplication@gmail.com', files).messageId, o.messageId, 'the same again');
    eq(o.attachments.map((a) => [a.filename, a.contentType, a.encoding, Buffer.from(a.content, 'base64').length]), [['Site-A-2026-12-24.pdf', 'application/pdf', 'base64', 3]]);
  });
  await test('D8 two emails: the first has the report and its own files; the second only says what it is', () => {
    const step = (part) => ({ kind: 'email', run: sample(), to: ['a@x.test'], part, parts: 2, failed: [] });
    const a = D.runMail(step(1), 'me@x.test', [{ name: 'Site-A-2026-12-24.pdf', bytes: new Uint8Array(3) }]);
    const b = D.runMail(step(2), 'me@x.test', [{ name: 'Site-B-2026-12-24.pdf', bytes: new Uint8Array(3) }]);
    ok(a.subject.endsWith('(1 of 2)') && b.subject.endsWith('(2 of 2)'));
    ok(a.text.includes('SITE A · 4 workers') && a.text.includes('Attached: Site-A-2026-12-24.pdf\nMore PDFs are in the next email (2 of 2).\n'), a.text);
    eq(b.text, "More PDFs for the Morning Progress Report of Thu 24 Dec 2026. The report itself is in email 1 of 2.\n\nAttached: Site-B-2026-12-24.pdf\n\nSent automatically by DAC's Web.\n");
    ok(b.html.includes('email 1 of 2') && b.html.includes('Site-B-2026-12-24.pdf'));
    ok(a.messageId !== b.messageId);
  });
  await test('D9 a report over two days shows each person\'s day', () => {
    const r = sample();
    Object.assign(r, { day: '2026-12-28', from_day: '2026-12-26', to_day: '2026-12-27' });
    r.sites[0].trades[0].people[0].work_date = '2026-12-26';
    r.sites[0].no_time_out[0].work_date = '2026-12-27';
    const t = D.summaryText(r, []);
    ok(t.startsWith('Work done from Sat 26 Dec to Sun 27 Dec 2026\n'), t.split('\n')[0]);
    ok(t.includes('Worker 1: "Installed the kitchen outlets" (Sat 26 Dec)'), t);
    ok(t.includes('No Time Out: Worker 5 (Sun 27 Dec)'), t);
  });
  await test('D10 a site where nobody timed out, a whole day with no work, and a BOQ saved last year', () => {
    const r = sample();
    r.sites = [{ ...r.sites[0], workers: 0, photos: 0, trades: [], finished: { pct: 45.3, saved: '2025-11-02' } }]; r.workers = 0;
    let t = D.summaryText(r, []);
    ok(t.includes('SITE A · nobody timed out\n  Finished (BOQ): 45.3%, BOQ last saved 2 Nov 2025\n  No Time Out: Worker 5\n'), t);
    ok(!t.includes('Attached:'), 'nothing attached');
    r.sites = []; r.no_work = [];
    t = D.summaryText(r, []);
    eq(t, "Work done on Wed 23 Dec 2026\n\nNo work was recorded on any site.\n\nSent automatically by DAC's Web.\n");
    ok(D.summaryHtml(r, []).includes('No work was recorded on any site.'));
  });
  await test('D11 the HTML email says everything the plain one says', () => {
    const h = D.summaryHtml(sample(), []).replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
    for (const w of ['Work done on Wed 23 Dec 2026', 'Site A', '4 workers · 14 photos', 'Finished (BOQ): 45%, BOQ last saved 20 Dec', 'Electrical', 'Worker 1', 'Installed the kitchen outlets',
      'Worker 4 (Helper)', 'No Time Out: Worker 5', 'Finished (BOQ): not recorded', 'late, from Tue 22 Dec', 'No work recorded: Site C, Site D', 'Attached: Site-A-2026-12-24.pdf, Site-B-2026-12-24.pdf'])
      ok(h.toLowerCase().includes(w.toLowerCase()), 'missing: ' + w + '\n' + h);
  });

  // ── E. One step of the Edge Function (step.mjs), with a fake server ──
  console.log('\nE. One step');
  const S = await import(pathToFileURL(path.join(__dirname, '..', 'supabase/functions/progress-report-email/step.mjs')).href);
  /** next: what mp_claim answers. files: bucket/path -> bytes. fail: { rpc or 'upload' or 'mail': error }. */
  function server({ next = null, files = {}, fail = {}, old = [] } = {}) {
    const log = [], sent = [];
    const admin = {
      rpc: async (name, args) => {
        log.push(args === undefined ? name : [name, args]);
        if (fail[name]) return { data: null, error: { message: fail[name] } };
        return { data: name === 'mp_claim' ? next : name === 'mp_old_files' ? old : null, error: null };
      },
      storage: { from: (bucket) => ({
        download: async (p) => {
          log.push('download ' + bucket + '/' + p);
          const f = files[bucket + '/' + p], v = Array.isArray(f) ? f.shift() : f;
          return v ? { data: new Blob([v]), error: null } : { data: null, error: { message: 'not found' } };
        },
        upload: async (p, bytes, opts) => { log.push(['upload ' + bucket + '/' + p, opts]); if (fail.upload) return { error: { message: fail.upload } }; files[bucket + '/' + p] = bytes; return { error: null }; },
        remove: async (paths) => { log.push(['remove ' + bucket, paths]); return { error: fail.remove ? { message: fail.remove } : null }; },
      }) },
    };
    const deps = { admin, gmailUser: 'me@x.test',
      drawSite: async (run, site, photos) => { log.push(['draw', site.seq, [...photos].map(([p, b]) => [p, b && b.length])]); if (fail.draw) throw new Error(fail.draw); return new Uint8Array([37, 80, 68, 70, site.seq]); },
      openMail: async () => { if (fail.open) throw new Error(fail.open); return { sendMail: async (m) => { if (fail.mail) throw fail.mail; sent.push(m); }, close: () => log.push('mail closed') }; } };
    return { deps, log, sent, files };
  }
  const runOnly = () => { const { sites, no_work, ...r } = sample(); return r; };
  const names = (log) => log.map((x) => Array.isArray(x) ? x[0] : x);

  await test('E2a a site step: open, claim, fetch its photos, draw, keep the PDF, mark it done', async () => {
    const site = sample().sites[1], P = site.trades[0].people[0].photos;
    const s = server({ next: { kind: 'site', run: runOnly(), site, attempt: 3 }, files: { ['attendance/' + P[0]]: new Uint8Array(5), ['attendance/' + P[2]]: [null, new Uint8Array(7)] } });
    eq(await S.oneStep(s.deps), { did: 'site', more: true });
    eq(names(s.log).filter((n) => n.startsWith('mp_')), ['mp_open', 'mp_claim', 'mp_site_done'], 'one step only');
    eq(s.log.find((x) => x[0] === 'draw'), ['draw', 2, [[P[0], 5], [P[1], null], [P[2], 7]]], 'a photo is tried twice, then drawn as missing');
    eq(s.log.find((x) => x[0] === 'upload mp-reports/7/2.pdf'), ['upload mp-reports/7/2.pdf', { contentType: 'application/pdf', upsert: true }]);
    eq(s.log.at(-1), ['mp_site_done', { p_run: 7, p_seq: 2, p_path: '7/2.pdf', p_name: 'Site-B-2026-12-24.pdf', p_bytes: 5 }]);
  });
  await test('E2e a photo that cannot be fetched: the site is tried again twice before a photo is left blank', async () => {
    const site = sample().sites[1], P = site.trades[0].people[0].photos, files = () => ({ ['attendance/' + P[0]]: new Uint8Array(5) });
    for (const attempt of [1, 2]) {
      const s = server({ next: { kind: 'site', run: runOnly(), site, attempt }, files: files() });
      eq(await S.oneStep(s.deps), { did: 'site', more: true, failed: true });
      eq(s.log.at(-1), ['mp_site_failed', { p_run: 7, p_seq: 2, p_error: '2 photos could not be loaded' }]);
      ok(!names(s.log).includes('draw'), 'no PDF with blank photos yet');
    }
    for (const attempt of [3, 4]) eq(names((await (async () => { const s = server({ next: { kind: 'site', run: runOnly(), site, attempt }, files: files() }); await S.oneStep(s.deps); return s; })()).log).at(-1), 'mp_site_done');
  });
  await test('E2b a site step that fails is marked failed, with the reason', async () => {
    for (const fail of [{ draw: 'broken picture' }, { upload: 'storage is full' }, { mp_site_done: 'database busy' }]) {
      const s = server({ next: { kind: 'site', run: runOnly(), site: sample().sites[1], attempt: 3 }, fail });
      eq(await S.oneStep(s.deps), { did: 'site', more: true, failed: true });
      const [name, args] = s.log.at(-1);
      eq([name, args.p_run, args.p_seq], ['mp_site_failed', 7, 2]);
      ok(args.p_error.includes(Object.values(fail)[0]), args.p_error);
    }
  });
  const emailStep = (more) => ({ kind: 'email', run: sample(), to: ['boss@x.test'], part: 1, parts: 1, failed: [],
    files: [{ seq: 1, name: 'Site-A-2026-12-24.pdf', path: '7/1.pdf', bytes: 3 }, { seq: 2, name: 'Site-B-2026-12-24.pdf', path: '7/2.pdf', bytes: 4 }], ...more });
  const kept = () => ({ 'mp-reports/7/1.pdf': new Uint8Array(3), 'mp-reports/7/2.pdf': new Uint8Array(4) });
  await test('E2c an email step: the kept PDFs go out in one email, then it is marked sent', async () => {
    const s = server({ next: emailStep({ part: 2, parts: 3 }), files: kept() });
    eq(await S.oneStep(s.deps), { did: 'email', more: true });
    eq(s.sent.length, 1);
    eq([s.sent[0].to, s.sent[0].bcc, s.sent[0].attachments.map((a) => a.filename)], ['me@x.test', ['boss@x.test'], ['Site-A-2026-12-24.pdf', 'Site-B-2026-12-24.pdf']]);
    eq(s.log.filter((x) => Array.isArray(x)).at(-1), ['mp_sent', { p_run: 7, p_part: 2, p_parts: 3 }]);
    ok(s.log.includes('mail closed'));
    const none = server({ next: emailStep({ files: [], run: { ...sample(), sites: [], workers: 0 } }) });
    await S.oneStep(none.deps);
    eq([none.sent[0].subject, none.sent[0].attachments], ['Morning Progress Report, Thu 24 Dec 2026: no work recorded', []]);
  });
  await test('E2d an email step that fails is marked failed and never sent; the card gets plain words', async () => {
    const cases = [[{ mail: Object.assign(new Error('Invalid login: 535'), { code: 'EAUTH' }) }, kept(), 'Gmail refused the app password'],
      [{ open: 'no module' }, kept(), 'Could not load the mail sender: no module'], [{}, { 'mp-reports/7/1.pdf': new Uint8Array(3) }, 'Could not read the PDF Site-B-2026-12-24.pdf']];
    for (const [fail, files, why] of cases) {
      const s = server({ next: emailStep(), files, fail });
      eq(await S.oneStep(s.deps), { did: 'email', more: true, failed: true });
      eq(s.sent.length, 0);
      eq(s.log.filter((x) => Array.isArray(x)).at(-1), ['mp_failed', { p_run: 7, p_error: why }]);
      ok(!names(s.log).includes('mp_sent'));
    }
  });
  await test('E3 nothing to do: old PDFs are removed; one that cannot be removed is kept for next time and stops nothing', async () => {
    const old = [{ run_id: 3, paths: ['3/1.pdf', '3/2.pdf'] }, { run_id: 4, paths: ['4/1.pdf'] }];
    let s = server({ old });
    eq(await S.oneStep(s.deps), { did: 'nothing', more: false });
    eq(s.log, ['mp_open', 'mp_claim', 'mp_old_files', ['remove mp-reports', ['3/1.pdf', '3/2.pdf']], ['mp_files_removed', { p_run: 3 }], ['remove mp-reports', ['4/1.pdf']], ['mp_files_removed', { p_run: 4 }]]);
    s = server({ old, fail: { remove: 'storage busy' } });
    const said = console.error; console.error = () => {};
    try { eq(await S.oneStep(s.deps), { did: 'nothing', more: false }); } finally { console.error = said; }
    ok(!names(s.log).includes('mp_files_removed'));
    eq(names(server({ old: [] }).log), []);
  });
  await test('E4 a database that does not answer stops the step with an error, not in silence', async () => {
    for (const name of ['mp_open', 'mp_claim']) {
      let why = '';
      try { await S.oneStep(server({ fail: { [name]: 'down' } }).deps); } catch (e) { why = e.message; }
      eq(why, name + ': down');
    }
  });

  await test('E1 the Edge Function: key first; no app password means nothing taken; Gmail as in the Site Daily Report; no secret logged', () => {
    const FN = read('supabase/functions/progress-report-email/index.ts'), src = code(FN), old = code(read('supabase/functions/sr-report-email/index.ts'));
    ok(/if \(!sameKey\(bearer, RUN_KEY\)\) return json\(\{ error: "AUTH_REQUIRED" \}, 401\)/.test(src), 'key checked');
    ok(src.indexOf('sameKey(bearer, RUN_KEY)') < src.indexOf('createClient('), 'before any server call');
    const pass = src.indexOf('if (!GMAIL_PASS) return json({ ok: true, did: "skipped", more: false });');
    ok(pass > src.indexOf('sameKey(bearer, RUN_KEY)') && pass < src.indexOf('oneStep('), 'no password: nothing taken');
    eq((src.match(/oneStep\(/g) || []).length, 1, 'one call, one step');
    ok(!/^import [^\n]*nodemailer/m.test(src) && src.includes('await import("npm:nodemailer@10.6.4")'), 'nodemailer on demand, one exact version');
    const smtp = /host: "smtp\.gmail\.com", port: 465, secure: true,\s*auth: \{ user: GMAIL_USER, pass: GMAIL_PASS \},\s*connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 30000,/;
    ok(smtp.test(src) && smtp.test(old), 'the same Gmail settings and timeouts');
    for (const line of ['(Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\\s+/g, "")', 'Deno.env.get("GMAIL_USER") || "dacsapplication@gmail.com"', 'Deno.env.get("REPORT_EMAIL_KEY") || ""'])
      ok(src.includes(line) && old.includes(line), line);
    ok(!/console\.(log|error|warn)\([^)]*(GMAIL_PASS|RUN_KEY|SERVICE_KEY|bearer)/.test(src + code(read('supabase/functions/progress-report-email/step.mjs'))), 'no secret logged');
  });

  // ── M. The 5-minute timer ──
  console.log('\nM. The timer');
  const tmp = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'dacs-notify-')), 'worker.mjs');
  fs.writeFileSync(tmp, read('cloudflare-worker-notify/worker.js'));
  const worker = await import(pathToFileURL(tmp).href);
  const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE: 'service', REPORT_EMAIL_KEY: 'shared', TRIGGER_KEY: 'k' };
  /** answers: what progress-report-email says, one per call ('down' = 500). Everything else answers an empty list. */
  async function timer(answers, fn) {
    const real = globalThis.fetch, said = console.error, calls = [], errors = [];
    globalThis.fetch = async (url, init = {}) => {
      const name = String(url).split('/v1/')[1];
      calls.push([name, init.headers && init.headers.Authorization, init.body]);
      if (name !== 'progress-report-email') return new Response(name === 'sr-report-email' ? '{"ok":true}' : '[]');
      const a = answers.length > 1 ? answers.shift() : answers[0];
      return a === 'down' ? new Response('{"error":"SERVER_ERROR"}', { status: 500 }) : new Response(JSON.stringify(a));
    };
    console.error = (m) => errors.push(String(m));
    try { return { out: await fn(), calls, errors, mine: calls.filter((c) => c[0] === 'progress-report-email') }; }
    finally { globalThis.fetch = real; console.error = said; }
  }
  const more = (did) => ({ ok: true, did, more: true }), end = { ok: true, did: 'nothing', more: false };
  await test('M1 mpRun: one step per call until there is no more, 6 at most, and it stops at an error', async () => {
    let r = await timer([more('site'), more('email'), end], () => worker.mpRun(env));
    eq([r.mine.length, r.out], [3, { steps: ['site', 'email', 'nothing'] }]);
    eq(r.mine[0], ['progress-report-email', 'Bearer shared', '{}']);
    r = await timer([more('site')], () => worker.mpRun(env));
    eq([r.mine.length, r.out.steps.length], [6, 6]);
    let why = '';
    r = await timer([more('site'), 'down', end], () => worker.mpRun(env).catch((e) => { why = e.message; }));
    eq(r.mine.length, 2);
    ok(why.startsWith('progress-report-email 500'), why);
    r = await timer([end], () => worker.mpRun({ ...env, REPORT_EMAIL_KEY: '' }));
    eq([r.mine.length, r.out], [0, { skipped: 'REPORT_EMAIL_KEY not set' }]);
  });
  await test('M2 the 5-minute run: report emails, alerts and this one, none stops the others; by hand with job=progress', async () => {
    const fire = async (cron) => { const wait = []; await worker.default.scheduled({ cron }, env, { waitUntil: (p) => wait.push(p) }); await Promise.all(wait); };
    let r = await timer([end], () => fire('*/5 * * * *'));
    for (const n of ['sr-report-email', 'wm-alerts', 'progress-report-email']) ok(r.calls.some((c) => c[0] === n), n + ' was not called');
    r = await timer(['down'], () => fire('*/5 * * * *'));
    for (const n of ['sr-report-email', 'wm-alerts', 'rpc/al_office_claim']) ok(r.calls.some((c) => c[0] === n), n + ' was stopped');
    ok(r.errors.some((m) => m.includes('progress-report-email 500')), 'the failure is logged');
    r = await timer([end], () => fire('30 8 * * *'));
    eq(r.mine.length, 0, 'only the 5-minute cron');
    r = await timer([end], async () => (await worker.default.fetch(new Request('https://w.test/run?key=k&job=progress&debug=1'), env)).json());
    eq([r.out, r.calls.length], [{ steps: ['nothing'] }, 1]);
    const setup = read('cloudflare-worker-notify/SETUP.md');
    ok(setup.includes('supabase functions deploy progress-report-email --no-verify-jwt') && setup.includes('job=progress'), 'SETUP.md');
  });

  console.log('\nF. Fences');
  const MONEY = /₱|\bpesos?\b|\bexpenses?\b|\bpayroll\b|\bpurchases?\b|\bprofit\b|\bsalar(y|ies)\b|billing_period|_projSpent/i;
  await test('F5 outside the money model: no peso sign or money word in the code or in what it writes', () => {
    const src = code([read('supabase/functions/progress-report-email/doc.mjs'), read('supabase/functions/progress-report-email/step.mjs'),
      read('supabase/functions/progress-report-email/index.ts'), read('supabase/migrations/0149_morning_progress_report.sql')].join('\n'));
    ok(!MONEY.test(src), 'code: ' + (src.match(MONEY) || [])[0]);
    ok(!MONEY.test(D.summaryText(sample(), [1]) + D.summaryHtml(sample(), [1])), 'email');
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { console.log('\nFailures:\n  ' + failures.join('\n  ')); process.exit(1); }
})();
