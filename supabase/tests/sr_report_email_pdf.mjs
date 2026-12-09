// ════════════════════════════════════════════════════════════════════
// SITE DAILY REPORT EMAIL (0131, 0132) — THE PDF AND THE MAIL
//   node supabase/tests/sr_report_email_pdf.mjs [output-folder]
//
// Draws the PDF with the same doc.mjs the Edge Function uses and pdf-lib
// 1.17.1 (the version index.ts loads), then reads each file back. With an
// output folder it also writes the samples there, to look at by eye.
// P7 composes the email with nodemailer (the exact version index.ts pins)
// the way the SMTP transport does, and reads the message back.
// Nothing here talks to the live database or sends an email.
// ════════════════════════════════════════════════════════════════════
import * as PDFLib from 'pdf-lib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.DACS_ROOT || path.join(HERE, '..', '..');
const FN = path.join(ROOT, 'supabase/functions/sr-report-email');
const D = await import(pathToFileURL(path.join(FN, 'doc.mjs')).href);
const { LETTERHEAD_JPG_B64 } = await import(pathToFileURL(path.join(FN, 'letterhead.mjs')).href);
const OUT = process.argv[2] || '';

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + (e.stack || e.message)); }
}
function assert(c, m) { if (!c) throw new Error(m); }

const LOGO = new Uint8Array(Buffer.from(LETTERHEAD_JPG_B64, 'base64'));
const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222';
const base = () => ({
  event_id: 42, action: 'sent', revised: false, version: 1, at: '2026-12-10T08:42:00Z', sent_late: false,
  actor: { name: 'Ramon Cruz' },
  company: { name: "DAC'S BUILDING DESIGN SERVICES", address: '29 MRC ST., St. Martin Village, Talipapa, Quezon City 1116', phone: '', email: '' },
  report: {
    site: { name: 'Sample Residence' }, day: '2026-12-10', kind: 'report', names: { [U1]: 'Juan Dela Cruz', [U2]: 'Pedro Santos' },
    body: {
      kind: 'report', day: '2026-12-10',
      work: [
        { text: 'Wall tiling - CR 1 (second coat)', state: 'done', note: '' },
        { text: 'Ceiling boards - living room', state: 'ongoing', note: 'Half of the boards up' },
        { text: 'Electrical rough-in, 2nd floor', state: 'not_yet', reason: 'waiting_permit', note: 'Barangay office closed' }],
      photos: Array.from({ length: 6 }, (_, i) => 'p' + i + '.jpg'),
      workers: { timed_in: [U1, U2], added: [{ worker_id: null, name: 'Mario (helper)' }], removed: [] },
      problems: { tags: ['no_materials', 'waiting_permit'], note: 'Truck arrived late', materials: '20 bags cement, 3 cu.m sand', permit: 'Barangay hauling permit' },
      visitors: ['Building inspector, 10 AM', 'Hardware delivery: tiles and adhesive'],
      safety: { incident: false, note: '' },
      plan: [{ text: 'Second coat tiles - CR 2' }, { text: 'Ceiling paint, first coat' }],
      crew: [U1, U2]
    },
    needs: [{ title: 'Sand 3 cu.m', need_type: 'delivery', needed_by: '2026-12-11', status: 'waiting' },
      { title: 'Hauling permit for debris pullout', need_type: 'permit_pullout', needed_by: '2026-12-12', status: 'handling' }]
  }
});
async function draw(item, photos) {
  const m = D.buildModel(item);
  const bytes = await D.renderPdf(m, PDFLib, { letterhead: LOGO, photos: photos || m.photos.map(() => LOGO) });
  const back = await PDFLib.PDFDocument.load(bytes);
  if (OUT) fs.writeFileSync(path.join(OUT, item.event_id + '_' + D.fileNameOf(m)), bytes);
  return { m, bytes, pages: back.getPageCount(), title: back.getTitle() };
}

console.log('PDF');
await test('P1 a full report draws, reads back, and carries the subject as its title', async () => {
  const r = await draw(base());
  assert(Buffer.from(r.bytes.slice(0, 5)).toString() === '%PDF-', 'a PDF');
  assert(r.pages >= 1 && r.pages <= 3, 'pages: ' + r.pages);
  assert(r.title === D.subjectOf(r.m), 'title: ' + r.title);
});
await test('P2 a no-work day is one page', async () => {
  const it = base(); it.event_id = 43; it.report.body = { kind: 'no_work', day: '2026-12-10', reason: 'holiday', note: 'Feast of the Immaculate Conception' };
  const r = await draw(it);
  assert(r.pages === 1, 'pages: ' + r.pages);
});
await test('P3 a revised copy draws', async () => {
  const it = base(); it.revised = true; it.version = 2; it.action = 'edited'; it.sent_late = true;
  const r = await draw(it);
  assert(r.pages >= 1, 'drawn');
});
await test('P4 the longest report the server allows flows onto more pages without error', async () => {
  const it = base(); it.event_id = 44;
  const long = (n, c) => (c || 'Plastering of the exterior wall facing the street ').repeat(20).slice(0, n);
  it.report.body.work = Array.from({ length: 40 }, (_, i) => ({ text: long(200), state: ['done', 'ongoing', 'not_yet'][i % 3], reason: 'other', note: long(300) }));
  it.report.body.plan = Array.from({ length: 40 }, () => ({ text: long(200) }));
  it.report.body.visitors = Array.from({ length: 10 }, () => long(200));
  it.report.body.problems = { tags: ['no_materials', 'waiting_permit', 'other'], note: long(500), materials: long(300), permit: long(300) };
  it.report.body.workers.added = Array.from({ length: 30 }, (_, i) => ({ name: 'Helper number ' + i + ' with a long name' }));
  it.report.needs = Array.from({ length: 12 }, () => ({ title: long(200), need_type: 'other', needed_by: '2026-12-12', status: 'waiting' }));
  it.report.site.name = 'A very long site name that goes on and on - Phase 2, Lot 14, Block 7, Sample Subdivision, Quezon City';
  const r = await draw(it);
  assert(r.pages >= 4, 'pages: ' + r.pages);
});
await test('P5 text the font cannot draw, a word longer than a line, and broken photos never stop the PDF', async () => {
  const it = base(); it.event_id = 45;
  it.report.body.work[0].text = 'Tiles 👍🏽 ₱250 水泥 Őr ' + 'X'.repeat(180);
  it.report.body.problems.materials = 'Semento\nat buhangin\t(₱)';
  const photos = [new Uint8Array([1, 2, 3, 4]), null, LOGO, new Uint8Array(0), new Uint8Array([0xFF, 0xD8, 0, 0]), LOGO];
  const r = await draw(it, photos);
  assert(r.pages >= 1, 'drawn');
});
await test('P6 no letterhead still draws (the company name prints)', async () => {
  const m = D.buildModel(base());
  const bytes = await D.renderPdf(m, PDFLib, { letterhead: null, photos: [] });
  assert((await PDFLib.PDFDocument.load(bytes)).getPageCount() >= 1);
});

console.log('Mail (nodemailer, the version index.ts pins)');
await test('P7 the composed message: To is the sender, Bcc only in the envelope, one Message-ID, the PDF attached intact', async () => {
  const nodemailer = (await import('nodemailer')).default;
  const FN_SRC = fs.readFileSync(path.join(FN, 'index.ts'), 'utf8');
  const pin = (FN_SRC.match(/import\("npm:nodemailer@([\d.]+)"\)/) || [])[1];
  const installed = JSON.parse(fs.readFileSync(path.join(HERE, 'node_modules/nodemailer/package.json'), 'utf8')).version;
  assert(pin === installed, 'index.ts pins ' + pin + ', the test runs ' + installed);
  const m = D.buildModel(base());
  const pdf = await D.renderPdf(m, PDFLib, { letterhead: LOGO, photos: [] });
  const opts = D.mailOptionsOf(m, ['Boss@X.com', 'dacsapplication@gmail.com', 'client@y.ph'], 'dacsapplication@gmail.com', pdf);
  // A transport that does what the SMTP transport does with a message (stream
  // transport would keep the Bcc header on purpose): envelope + built message.
  const t = nodemailer.createTransport({
    name: 'smtp-alike', version: '1',
    send: (mail, done) => mail.message.build((err, msg) => err ? done(err)
      : done(null, { envelope: mail.message.getEnvelope(), messageId: mail.message.messageId(), message: msg })),
  });
  const info = await t.sendMail(opts);
  const raw = info.message.toString().replace(/\r\n/g, '\n');
  assert(info.messageId === '<sr-report-42@dacs-site-reports>', 'messageId: ' + info.messageId);
  const head = raw.slice(0, raw.indexOf('\n\n'));
  assert(/^To: dacsapplication@gmail\.com$/m.test(head), 'To header');
  assert(!/^Bcc:/mi.test(raw), 'no Bcc header in the message itself');
  assert(/^Message-ID: <sr-report-42@dacs-site-reports>$/m.test(head), 'Message-ID header');
  assert(/^From: "DAC's Site Reports" <dacsapplication@gmail\.com>$/m.test(head), 'From header: ' + (head.match(/^From:.*$/m) || [''])[0]);
  const env = info.envelope.to.slice().sort();
  assert(JSON.stringify(env) === JSON.stringify(['boss@x.com', 'client@y.ph', 'dacsapplication@gmail.com']), 'envelope: ' + JSON.stringify(env));
  const at = raw.indexOf('Content-Type: application/pdf');
  assert(at > 0, 'a PDF attachment part');
  const blank = raw.indexOf('\n\n', at);
  const partHead = raw.slice(at, blank).replace(/\n[ \t]+/g, ' ');   // unfold, as a mail reader does
  assert(/Content-Transfer-Encoding: base64/.test(partHead), 'base64 part: ' + partHead);
  assert(/Content-Disposition: attachment;/.test(partHead) && partHead.includes(D.fileNameOf(m)), 'file name: ' + partHead);
  const body = raw.slice(blank + 2, raw.indexOf('\n--', blank));
  const back = Buffer.from(body.replace(/\s+/g, ''), 'base64');
  assert(back.equals(Buffer.from(pdf)), 'the attached PDF is byte-for-byte the drawn one');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log(failures.join('\n')); process.exit(1); }
