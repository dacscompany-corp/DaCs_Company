// ════════════════════════════════════════════════════════════════════
// SITE DAILY REPORT EMAIL (0131, 0132):  node tests/site-report-email.test.js
//
// Zero dependencies. The PDF itself is drawn in supabase/tests/sr_report_email_pdf.mjs
// (it needs pdf-lib); here: the words, the model, subject, file name, email body,
// and source fences on the Edge Function, the worker and the money rules.
//   A. Labels match the phone and office screens (js/site-report-core.js).
//   B. The model of one report version.
//   C. Subject, file name, email body, text cleaning.
//   D. Fences: Edge Function, worker, docs, money.
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || '') + ' expected ' + y + ', got ' + x);
}

const CORE = require('../js/site-report-core.js');
const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222', U3 = '33333333-3333-4333-8333-333333333333';
const item = (over) => Object.assign({
  event_id: 42, action: 'sent', revised: false, version: 1, at: '2026-12-10T08:42:00Z', sent_late: false,
  actor: { id: U3, name: 'Ramon Cruz' },
  company: { name: "DAC'S BUILDING DESIGN SERVICES", address: '29 MRC ST., St. Martin Village, Talipapa, Quezon City 1116', phone: '', email: '' },
  report: {
    id: 'r1', site: { system: 'pc', project_id: 'p1', name: 'Sample Residence' }, day: '2026-12-10', kind: 'report',
    sent_by: { id: U3, name: 'Ramon Cruz' }, sent_at: '2026-12-10T08:42:00Z',
    names: { [U1]: 'Juan Dela Cruz', [U2]: 'Pedro Santos' },
    body: {
      kind: 'report', day: '2026-12-10',
      work: [
        { text: 'Wall tiling - CR 1', from_plan: true, state: 'done', reason: null, note: '' },
        { text: 'Ceiling boards', from_plan: true, state: 'ongoing', reason: null, note: 'Half done' },
        { text: 'Electrical rough-in', from_plan: false, state: 'not_yet', reason: 'waiting_permit', note: 'Barangay' }],
      photos: Array.from({ length: 8 }, (_, i) => 'siteReports/o/pc/p1/' + i + '.jpg'),
      workers: { timed_in: [U1, U2], added: [{ worker_id: null, name: 'Mario (helper)' }], removed: [U2] },
      problems: { tags: ['no_materials', 'waiting_permit'], note: '', materials: '20 bags cement', permit: 'Barangay permit' },
      visitors: ['Building inspector, 10 AM'],
      safety: { incident: false, note: '' },
      plan: [{ text: 'Second coat tiles' }, { text: 'Ceiling paint' }],
      crew: [U1, U2]
    },
    needs: [{ title: 'Sand 3 cu.m', need_type: 'delivery', needed_by: '2026-12-11', status: 'waiting' }]
  }
}, over || {});

(async () => {
  const D = await import(pathToFileURL(path.join(__dirname, '..', 'supabase/functions/sr-report-email/doc.mjs')).href);

  console.log('\nA. Labels match the screens');
  test('A1 every label map equals site-report-core.js', () => {
    eq(D.REASONS, CORE.REASONS, 'REASONS');
    eq(D.PROBLEM_LABELS, CORE.PROBLEM_LABELS, 'PROBLEM_LABELS');
    eq(D.NO_WORK_REASONS, CORE.NO_WORK_REASONS, 'NO_WORK_REASONS');
    eq(D.NEED_TYPES, CORE.NEED_TYPES, 'NEED_TYPES');
    eq(D.NEED_STATUSES, CORE.NEED_STATUSES, 'NEED_STATUSES');
    eq(Object.values(D.STATE_LABELS), CORE.WORDS.workStates, 'work states');
    eq(D.PROBLEM_BOX_FIELDS, Object.fromEntries(Object.entries(CORE.PROBLEM_BOXES).map(([k, v]) => [k, v.field])), 'problem boxes');
  });
  test('A2 problemsText says what the screens say', () => {
    const cases = [
      { tags: ['no_materials', 'waiting_permit'], note: 'n', materials: 'Sand', permit: 'Pass' },
      { tags: ['rain', 'client_change'], note: '' }, { tags: ['none'] }, null, { tags: [], note: 'Only a note' },
      { tags: ['no_materials'], materials: ' ', note: '' }, { tags: ['none'], materials: 'stale' }];
    for (const c of cases) eq(D.problemsText(c), CORE.problemsText(c), JSON.stringify(c));
  });

  console.log('\nB. The model');
  test('B1 a full report: work, crew on site, problems, safety, plan, needs, photos (6 at most)', () => {
    const m = D.buildModel(item());
    eq([m.site, m.day, m.dayLong, m.supervisor, m.kind, m.revised, m.version], ['Sample Residence', '2026-12-10', 'Thursday, 10 December 2026', 'Ramon Cruz', 'report', false, 1]);
    eq(m.sentLabel, 'Thu 10 Dec 2026, 4:42 PM', 'Manila time of this version');
    eq(m.ref, 'SDR-20261210-42');
    eq(m.work, [
      { text: 'Wall tiling - CR 1', state: 'Done', remarks: '' },
      { text: 'Ceiling boards', state: 'Ongoing', remarks: 'Half done' },
      { text: 'Electrical rough-in', state: 'Not yet', remarks: 'Waiting for permit: Barangay' }]);
    eq(m.crewLine, '2 workers: Juan Dela Cruz, Mario (helper)', 'timed in, less taken off, plus added');
    eq(m.plannedLine, '2 workers: Juan Dela Cruz, Pedro Santos');
    eq(m.problems, 'No materials: 20 bags cement · Waiting for permit: Barangay permit');
    eq(m.safety, 'No accident or near-miss.');
    eq(m.visitors, ['Building inspector, 10 AM']);
    eq(m.plan, ['Second coat tiles', 'Ceiling paint']);
    eq(m.needs, [{ title: 'Sand 3 cu.m', type: 'Delivery', neededBy: 'Fri 11 Dec 2026', status: 'Waiting for someone' }]);
    eq(m.photos.length, 6, 'six photos at most');
  });
  test('B2 empty parts read plainly; an incident shows its note; an unknown name reads Worker', () => {
    const it = item();
    Object.assign(it.report.body, { work: [], workers: { timed_in: ['44444444-4444-4444-8444-444444444444'] }, problems: { tags: ['none'] },
      visitors: [], plan: [], crew: [], photos: [], safety: { incident: true, note: 'Cut finger, first aid given' } });
    it.report.needs = [];
    const m = D.buildModel(it);
    eq(m.crewLine, '1 worker: Worker');
    eq(m.problems, 'None');
    eq(m.safety, 'Accident or near-miss: Cut finger, first aid given');
    eq(m.plannedLine, 'No crew planned.');
    eq([m.work, m.plan, m.needs, m.photos], [[], [], [], []]);
  });
  test('B3 a no-work day and a revised version', () => {
    const nw = item({ revised: true, version: 3, action: 'edited' });
    nw.report.body = { kind: 'no_work', day: '2026-12-10', reason: 'holiday', note: 'Immaculate Conception' };
    const m = D.buildModel(nw);
    eq(m.kind, 'no_work');
    eq(m.noWork, { reason: 'Holiday', note: 'Immaculate Conception' });
    eq([m.revised, m.version], [true, 3]);
  });
  test('B4 a late send says so; a missing site reads (site removed)', () => {
    const it = item({ sent_late: true });
    it.report.site = null;
    const m = D.buildModel(it);
    eq(m.late, true);
    eq(m.site, '(site removed)');
  });

  console.log('\nC. Subject, file name, email, text');
  test('C1 subject: site and date; (No work) and (Revised) when they apply', () => {
    eq(D.subjectOf(D.buildModel(item())), 'Site Daily Report — Sample Residence — Thu 10 Dec 2026');
    eq(D.subjectOf(D.buildModel(item({ revised: true, version: 2 }))), 'Site Daily Report — Sample Residence — Thu 10 Dec 2026 (Revised)');
    const nw = item(); nw.report.body = { kind: 'no_work', reason: 'rain', note: '' };
    eq(D.subjectOf(D.buildModel(nw)), 'Site Daily Report — Sample Residence — Thu 10 Dec 2026 (No work)');
  });
  test('C2 file name: safe characters only, version on a revised copy', () => {
    eq(D.fileNameOf(D.buildModel(item())), 'Site-Daily-Report_Sample-Residence_2026-12-10.pdf');
    const it = item({ revised: true, version: 2 }); it.report.site.name = 'Peñafrancia / Lot 4 "B"';
    eq(D.fileNameOf(D.buildModel(it)), 'Site-Daily-Report_Penafrancia-Lot-4-B_2026-12-10_rev2.pdf');
  });
  test('C3 email body: the summary, the Revised line, the reference; HTML is escaped', () => {
    const txt = D.emailText(D.buildModel(item({ revised: true, version: 2, sent_late: true })));
    ok(txt.includes('Site: Sample Residence') && txt.includes('Date: Thursday, 10 December 2026') && txt.includes('Supervisor: Ramon Cruz'));
    ok(txt.includes('Sent: Thu 10 Dec 2026, 4:42 PM (after the due time)'), 'late');
    ok(txt.includes('Revised: version 2. It replaces the earlier copy for this day.'));
    ok(txt.includes('Reference: SDR-20261210-42'));
    ok(txt.includes("This email is the company's record of the report."));
    const it = item(); it.report.site.name = '<b>Bad</b> & "x"';
    const html = D.emailHtml(D.buildModel(it));
    ok(!html.includes('<b>Bad') && html.includes('&lt;b&gt;Bad&lt;/b&gt; &amp; &quot;x&quot;'), 'escaped');
  });
  test('C4 winAnsi: what the PDF font cannot draw is cleaned, never thrown', () => {
    eq(D.winAnsi('Señor Ñino'), 'Señor Ñino', 'Filipino letters kept');
    eq(D.winAnsi('Cement ₱250'), 'Cement PHP 250');
    eq(D.winAnsi('Done 👍🏽 ok'), 'Done ok', 'emoji removed');
    eq(D.winAnsi('Line one\nline two\ttab'), 'Line one line two tab');
    eq(D.winAnsi('Őr ő'), 'Or o', 'accent the font lacks is dropped');
    eq(D.winAnsi('水泥'), '??');
    eq(D.winAnsi('“quoted” – dash · dot'), '“quoted” – dash · dot', 'Windows-1252 punctuation kept');
    eq(D.winAnsi(null), '');
  });
  test('C5 days read from their parts (no time zone shift); times in Manila', () => {
    eq(D.dayLong('2026-12-31'), 'Thursday, 31 December 2026');
    eq(D.dayShort('2027-01-01'), 'Fri 1 Jan 2027');
    eq(D.manilaStamp('2026-12-10T16:05:00Z'), 'Fri 11 Dec 2026, 12:05 AM', 'past midnight in Manila is the next day');
    eq(D.dayLong('nope'), '');
    eq(D.manilaTime('garbage'), '');
  });
  test('C6 toBase64 round-trips bytes larger than one chunk', () => {
    const b = new Uint8Array(70000).map((_, i) => i % 256);
    eq(Buffer.from(D.toBase64(b), 'base64').equals(Buffer.from(b)), true);
  });
  test('C7 mailOptionsOf: To is the sender, every address in Bcc once (not the sender), one Message-ID per version', () => {
    const m = D.buildModel(item());
    const bytes = new Uint8Array([1, 2, 3]);
    const o = D.mailOptionsOf(m, ['A@x.com', 'dacsapplication@gmail.com', 'a@x.com'], 'dacsapplication@gmail.com', bytes);
    eq(o.from, '"DAC\'s Site Reports" <dacsapplication@gmail.com>');
    eq(o.to, 'dacsapplication@gmail.com');
    eq(o.bcc, ['a@x.com']);
    eq(o.subject, D.subjectOf(m));
    eq(o.text, D.emailText(m));
    eq(o.html, D.emailHtml(m));
    eq(o.messageId, '<sr-report-42@dacs-site-reports>');
    eq(o.attachments.length, 1);
    eq([o.attachments[0].filename, o.attachments[0].contentType, o.attachments[0].encoding], [D.fileNameOf(m), 'application/pdf', 'base64']);
    eq(o.attachments[0].content, D.toBase64(bytes), 'the PDF, as base64');
    eq(D.mailOptionsOf(m, ['b@y.ph', ' B@Y.ph '], 'dacsapplication@gmail.com', bytes).bcc, ['b@y.ph'], 'trimmed too');
  });
  test('C8 mailError: plain reasons for the card, never the raw error object', () => {
    eq(D.mailError({ code: 'EAUTH' }), 'Gmail refused the app password');
    eq(D.mailError({ responseCode: 535 }), 'Gmail refused the app password');
    for (const code of ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS']) eq(D.mailError({ code }), 'Could not reach Gmail', code);
    eq(D.mailError(new Error('x'.repeat(300))).length, 200);
    eq(D.mailError({}), 'unknown error');
    eq(D.mailError(null), 'unknown error');
    eq(D.mailError('plain words'), 'plain words');
  });

  console.log('\nD. Fences');
  const FN = read('supabase/functions/sr-report-email/index.ts');
  test('D1 the Edge Function: shared key first, preview sends nothing, Gmail over 465, no password means nothing taken', () => {
    const code = FN.replace(/^\s*\/\/.*$/gm, '');
    ok(/if \(!sameKey\(bearer, RUN_KEY\)\) return json\(\{ error: "AUTH_REQUIRED" \}, 401\)/.test(code), 'key checked');
    ok(code.indexOf('sameKey(bearer, RUN_KEY)') < code.indexOf('admin.rpc('), 'before any server call');
    const claimAt = code.indexOf('admin.rpc("sr_email_claim"');
    ok(claimAt > 0, 'claims through sr_email_claim');
    ok(code.indexOf('body.preview_event != null') < claimAt, 'preview returns before taking anything');
    ok(code.indexOf('if (!GMAIL_PASS)') > 0 && code.indexOf('if (!GMAIL_PASS)') < claimAt, 'no password: queue untouched');
    eq((code.match(/admin\.rpc\("sr_email_seen"/g) || []).length, 2, 'the run marker in both branches');
    ok(!/^import [^\n]*nodemailer/m.test(code), 'nodemailer is not a static import (a load failure must not stop the run before sr_email_seen)');
    const nm = code.match(/await import\("npm:nodemailer@(\d+)\.(\d+)\.(\d+)"\)/);
    ok(nm && Number(nm[1]) >= 10, 'nodemailer loaded on demand, pinned to one exact version, 10 or later (6.x and 7.x have known advisories)');
    ok(code.indexOf('admin.rpc("sr_email_seen", { p_ready: true })') < code.indexOf('await import("npm:nodemailer@'), 'loaded after the run marker');
    ok(/catch \(e\) \{[^}]*Could not load the mail sender[\s\S]{0,300}?sr_email_failed/.test(code), 'a load failure marks the taken reports failed (the card shows Problem)');
    ok(/connectionTimeout: 20000/.test(code) && /greetingTimeout: 20000/.test(code) && /socketTimeout: 30000/.test(code), 'SMTP timeouts, so a blocked port fails fast instead of hanging');
    ok(JSON.parse(read('supabase/tests/package.json')).dependencies.nodemailer === nm.slice(1).join('.'), 'the compose test uses the same version');
    ok(/host: "smtp\.gmail\.com"/.test(code) && /port: 465/.test(code) && /secure: true/.test(code), 'Gmail over TLS on 465');
    ok(code.includes('(Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\\s+/g, "")'), 'spaces (only) removed from the app password');
    ok(/Deno\.env\.get\("GMAIL_USER"\) \|\| "dacsapplication@gmail\.com"/.test(code), 'default sender');
    ok(code.includes('mailOptionsOf(') && code.includes('mailError('), 'uses the tested helpers');
    ok(code.includes('sr_email_done') && code.includes('sr_email_failed'), 'marks each one');
    ok(/const PER_RUN = 3;/.test(code));
    ok(!/api\.resend\.com|RESEND_API_KEY|REPORT_EMAIL_TO|REPORT_EMAIL_FROM/.test(FN), 'Resend is gone');
    ok(!/console\.(log|error|warn)\([^)]*(GMAIL_PASS|RUN_KEY|SERVICE_KEY)/.test(code), 'no secret logged');
  });
  test('D2 the worker calls it every 5 minutes; every other unknown cron still runs the nightly push', () => {
    const W = read('cloudflare-worker-notify/worker.js');
    // Beside the phone and office alerts (0147) and the Morning Progress Report (0149); tests/phone-alerts-web.test.js and
    // tests/progress-report-email.test.js prove none stops the others.
    ok(/event\.cron === '\*\/5 \* \* \* \*'\) ctx\.waitUntil\(Promise\.all\(\[srEmailRun\(env\), alRun\(env\), mpRun\(env\)\]\.map\(logged\)\)\)/.test(W), 'the 5-minute branch');
    ok(/else ctx\.waitUntil\(run\(env, false\)\);/.test(W), 'the nightly push stays the default');
    ok(/functions\/v1\/sr-report-email/.test(W) && /Bearer \$\{env\.REPORT_EMAIL_KEY\}/.test(W), 'calls the function with the shared key');
    ok(/job === 'email'/.test(W), '/run?job=email for a manual run');
    const S = read('cloudflare-worker-notify/SETUP.md');
    ok(S.includes('*/5 * * * *') && S.includes('REPORT_EMAIL_KEY'), 'SETUP.md: cron and secret');
  });
  test('D3 outside the money model: no peso, expense, payroll, purchase or profit', () => {
    const code = (s) => s.replace(/^\s*\/\/.*$/gm, '').replace(/^\s*--.*$/gm, '');
    const src = code([read('supabase/functions/sr-report-email/doc.mjs'), FN, read('supabase/migrations/0131_site_report_problem_boxes_email.sql'),
      read('supabase/migrations/0132_site_report_email_recipients.sql')].join('\n'));
    ok(!/₱|\bexpenses?\b|\bpayroll\b|\bpurchases?\b|\bprofit\b|billing_period|_projSpent/i.test(src.replace(/PHP /g, '')), 'no money word');
  });
  test('D4 docs: schema, architecture, CLAUDE.md, migrations README, design', () => {
    ok(read('docs/DATABASE_SCHEMA.md').includes('sr_report_emails'), 'DATABASE_SCHEMA.md');
    ok(read('docs/ARCHITECTURE.md').includes('sr-report-email'), 'ARCHITECTURE.md');
    ok(read('CLAUDE.md').includes('sr-report-email'), 'CLAUDE.md');
    ok(read('supabase/migrations/README.md').includes('0131'), 'migrations README');
    ok(read('supabase/migrations/README.md').includes('0132_site_report_email_recipients'), 'migrations README: 0132');
    const schema = read('docs/DATABASE_SCHEMA.md');
    eq((schema.match(/^# DAC's — Database Schema/gm) || []).length, 1, 'DATABASE_SCHEMA.md has one title (not pasted into itself)');
    eq((schema.match(/^### 0131: /gm) || []).length, 1, 'one 0131 section');
    eq((schema.match(/^### 0132: /gm) || []).length, 1, 'one 0132 section');
    ok(schema.includes('`^[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$`) and `TOO_MANY_EMAILS`'), 'the 0132 address rule, intact');
    ok(fs.existsSync(path.join(__dirname, '..', 'docs/superpowers/specs/2026-12-08-site-report-email-recipients-design.md')), 'recipients design doc');
    ok(read('cloudflare-worker-notify/SETUP.md').includes('GMAIL_APP_PASSWORD') && !read('cloudflare-worker-notify/SETUP.md').includes('RESEND_API_KEY'), 'SETUP.md: Gmail, not Resend');
    ok(fs.existsSync(path.join(__dirname, '..', 'docs/superpowers/specs/2026-12-08-site-report-email-design.md')), 'design doc');
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { console.log('\nFailures:\n  ' + failures.join('\n  ')); process.exit(1); }
})();
