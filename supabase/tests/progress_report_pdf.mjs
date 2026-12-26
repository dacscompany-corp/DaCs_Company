// ════════════════════════════════════════════════════════════════════
// MORNING PROGRESS REPORT (0149) — THE SITE PDF AND THE MAIL
//   node supabase/tests/progress_report_pdf.mjs [output-folder]
//
// Draws the PDFs with the same doc.mjs the Edge Function uses and pdf-lib
// 1.17.1, then reads them back, words and photos too. With an output folder it
// also writes them there, to look at by eye. Nothing here talks to the live
// database or sends an email.
// ════════════════════════════════════════════════════════════════════
import * as PDFLib from 'pdf-lib';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { ROOT } from './ll_base.mjs';

const FN = path.join(ROOT, 'supabase/functions/progress-report-email');
const D = await import(pathToFileURL(path.join(FN, 'doc.mjs')).href);
const { LETTERHEAD_JPG_B64 } = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/sr-report-email/letterhead.mjs')).href);
const OUT = process.argv[2] || '';

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + (e.stack || e.message)); }
}
function assert(c, m) { if (!c) throw new Error(m); }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b)); }

const LOGO = new Uint8Array(Buffer.from(LETTERHEAD_JPG_B64, 'base64'));
/** A real JPEG of [size] bytes: the letterhead with filler after its end mark, which every reader skips. */
const jpg = (size) => { const b = new Uint8Array(size); b.set(LOGO); if (size > LOGO.length) b.set(crypto.randomBytes(Math.min(size - LOGO.length, 65536)), LOGO.length); return b; };
const sample = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/morning-report-run.json'), 'utf8'));
const pathsOf = (s) => s.trades.flatMap((t) => t.people.flatMap((p) => p.photos));
const photosFor = (s, bytes) => new Map(pathsOf(s).map((p) => [p, bytes]));
const withPhotos = (n, perPerson = 6) => {
  const run = sample(), s = run.sites[0];
  s.trades = Array.from({ length: Math.ceil(n / perPerson) }, (_, i) => ({ heading: ['Electrical', 'Carpentry', 'Ceiling', 'Painting', 'Tiling', 'Masonry', 'Plumbing'][i % 7],
    people: [{ name: 'Worker ' + (i + 1), position: null, note: 'Work number ' + (i + 1) + ' on the second floor', late: false, work_date: '2026-12-23',
      photos: Array.from({ length: Math.min(perPerson, n - i * perPerson) }, (_, k) => `w${i}/${k}.jpg`) }] }));
  s.photos = n; s.workers = s.trades.length;
  return { run, site: s };
};

/** Each page's words in drawing order, and how many pictures it draws. */
async function readBack(bytes) {
  const doc = await PDFLib.PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const c = page.node.Contents();
    const streams = c instanceof PDFLib.PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
    const src = streams.map((s) => Buffer.from(PDFLib.decodePDFRawStream(s).decode()).toString('latin1')).join('\n');
    const words = [...src.matchAll(/<([0-9A-Fa-f]*)> Tj/g)].map((m) => new TextDecoder('windows-1252').decode(Buffer.from(m[1], 'hex')));
    const ys = [...src.matchAll(/1 0 0 1 [\d.-]+ ([\d.-]+) Tm/g)].map((m) => Number(m[1]));
    return { words, ys, pictures: (src.match(/\/[^\s/]+ Do\b/g) || []).length };
  });
}
async function draw(file, run, site, photos) {
  const bytes = await D.renderSitePdf(run, site, PDFLib, { letterhead: LOGO, photos });
  if (OUT) fs.writeFileSync(path.join(OUT, file + '.pdf'), bytes);
  return { bytes, pages: await readBack(bytes) };
}
const allWords = (r) => r.pages.flatMap((p) => p.words);
const labels = (r) => allWords(r).filter((w) => /^Photo \d+$/.test(w));

console.log('The site PDF');
await test('F1 no photos at all; one that cannot be read; one that is missing; one cut off', async () => {
  const run = sample(), s = run.sites[0];
  s.trades.forEach((t) => t.people.forEach((p) => { p.photos = []; })); s.photos = 0;
  let r = await draw('F1-no-photos', run, s, new Map());
  assert(allWords(r).join(' ').includes('No photos were sent.'), allWords(r).join('|'));
  const one = sample(), so = one.sites[1];
  const [a, b, c] = pathsOf(so);
  r = await draw('F1-bad-photos', one, so, new Map([[a, null], [b, new Uint8Array([1, 2, 3])], [c, new Uint8Array([0xFF, 0xD8, 0, 0])]]));
  eq(allWords(r).filter((w) => w === 'Photo could not be loaded').length, 3);
  eq(labels(r), ['Photo 1', 'Photo 2', 'Photo 3']);
  r = await draw('F1-photo-not-in-map', one, so, new Map());
  eq(allWords(r).filter((w) => w === 'Photo could not be loaded').length, 3, 'a photo nobody fetched');
});
await test('F2 36 photos of 380 KB: all there, numbered, three across, page numbers, well under the 2 second CPU limit', async () => {
  const { run, site } = withPhotos(36);
  const photos = new Map(pathsOf(site).map((p) => [p, jpg(380_000)]));
  await D.renderSitePdf(run, site, PDFLib, { letterhead: LOGO, photos });   // warm up, as a running function is
  const c0 = process.cpuUsage();
  const bytes = await D.renderSitePdf(run, site, PDFLib, { letterhead: LOGO, photos });
  const c = process.cpuUsage(c0), ms = Math.round((c.user + c.system) / 1000);
  console.log(`       ${(bytes.length / 1e6).toFixed(1)} MB in ${ms} ms of CPU`);
  assert(ms < 1000, ms + ' ms');
  if (OUT) fs.writeFileSync(path.join(OUT, 'F2-36-photos.pdf'), bytes);
  const pages = await readBack(bytes);
  eq(pages.flatMap((p) => p.words).filter((w) => /^Photo \d+$/.test(w)), Array.from({ length: 36 }, (_, i) => 'Photo ' + (i + 1)));
  eq(pages.reduce((n, p) => n + p.pictures, 0), 36 + 1, '36 photos and the letterhead');
  pages.forEach((p, i) => assert(p.words.includes(`Page ${i + 1} of ${pages.length}`), 'page number ' + (i + 1)));
  const doc = await PDFLib.PDFDocument.load(bytes);
  assert(doc.getTitle().includes('Site A'), 'title: ' + doc.getTitle());
});
await test('F9 a note that is one word of 5,000 letters is cut into lines, whole, far under the CPU limit', async () => {
  const { run, site } = withPhotos(3);
  const word = Array.from({ length: 5000 }, (_, i) => 'abcdefghij'[i % 10]).join('');
  site.trades[0].people[0].note = 'Fixed ' + word + ' done';
  const c0 = process.cpuUsage();
  const pages = await draw('F9-long-word', run, site, photosFor(site, LOGO));
  const c = process.cpuUsage(c0), ms = Math.round((c.user + c.system) / 1000);
  assert(ms < 1000, ms + ' ms');
  const pieces = allWords(pages).map((w) => w.replace(/ done$/, '')).filter((w) => /^[a-j]{20,}$/.test(w));   // the word's own lines, without headers and footers
  eq(pieces.join(''), word, 'every letter is there, in order');
});
await test('F3 photos past the limit are left out, and it says how many', async () => {
  eq(D.PDF_PHOTO_BYTES, 15_000_000);
  const { run, site } = withPhotos(18);
  const photos = new Map(pathsOf(site).map((p) => [p, jpg(1_000_000)]));
  let r = await draw('F3-too-many', run, site, photos);
  eq(labels(r).length, 15);
  assert(allWords(r).join(' ').includes('3 more photos are in Dacs Web, Attendance, Weekly reports.'), allWords(r).slice(-12).join('|'));
  assert(allWords(r).join(' ').includes('Worker 3'), 'every person is still there');
  const x = withPhotos(16);
  r = await draw('F3-one-more', x.run, x.site, new Map(pathsOf(x.site).map((p) => [p, jpg(1_000_000)])));
  assert(allWords(r).join(' ').includes('1 more photo is in Dacs Web, Attendance, Weekly reports.'));
});
await test('F4 everything the design lists, in its order', async () => {
  const run = sample(), s = run.sites[0];
  const long = 'Installed the outlets. '.repeat(30).trim();           // 689 characters: whole here, cut in the email
  s.trades[0].people[0].note = long;
  const late = run.sites[1].trades[0].people[0];
  s.trades[1].people.push({ ...late, name: 'Worker 9', photos: [] });
  const r = await draw('F4-everything', run, s, photosFor(s, jpg(40_000)));
  const text = allWords(r).join(' ');
  let at = -1;
  for (const w of ['PROGRESS REPORT', 'Site A', 'Wed 23 Dec 2026', '4 workers, 14 photos', '45%, BOQ last saved 20 Dec', 'ELECTRICAL', 'Worker 1', 'Photo 1', 'CARPENTRY', 'Worker 2', 'Fixed the cabinet doors',
    'Worker 3', 'Worker 9', '(late, from Tue 22 Dec)', 'CEILING', 'Worker 4 (Helper)', 'Helped put up the ceiling boards', 'NO TIME OUT', 'Worker 5']) {
    const i = text.indexOf(w, at + 1);
    assert(i > at, 'missing or out of order: ' + w + '\n' + text);
    at = i;
  }
  assert(text.replace(/\s+/g, ' ').includes(long), 'the whole note');
  const b = await draw('F4-site-b', run, run.sites[1], photosFor(run.sites[1], jpg(40_000)));
  assert(allWords(b).join(' ').includes('not recorded') && !allWords(b).join(' ').includes('NO TIME OUT'));
});
await test('D5 emoji, line breaks, HTML and a 60-letter word never stop the PDF', async () => {
  const run = sample(), s = run.sites[0];
  s.name = 'Lot <1> & "2" 水泥'; s.trades[0].people[0].note = 'Tiles 👍🏽 done\nline two <b>x</b> ' + 'W'.repeat(60) + ' ' + 'X'.repeat(300);
  s.trades[0].people[0].name = 'Őrs ' + 'N'.repeat(120); s.trades[0].heading = 'Welder '.repeat(20).trim();
  const r = await draw('D5-odd-words', run, s, photosFor(s, jpg(40_000)));
  assert(allWords(r).join(' ').includes('line two <b>x</b>'), 'the words are there');
});
await test('F6 a trade heading or a name never ends a page alone, and nothing is drawn past the bottom', async () => {
  for (let extra = 0; extra < 14; extra++) {
    const { run, site } = withPhotos(18, 3);
    site.no_time_out = [];                                            // its names would look like a lonely name
    site.trades[0].people[0].note = 'One more line of words for this note, so what follows moves down the page a little. '.repeat(extra);
    const bytes = await D.renderSitePdf(run, site, PDFLib, { letterhead: LOGO, photos: photosFor(site, LOGO) });
    (await readBack(bytes)).forEach((p, i) => {
      const body = p.words.filter((w) => !/^Page \d+ of /.test(w) && !w.includes('· Progress Report ·'));
      const last = body[body.length - 1];
      assert(!/^(ELECTRICAL|CARPENTRY|CEILING|PAINTING|TILING|MASONRY)$/.test(last) && !/^Worker \d+$/.test(last), `extra ${extra}, page ${i + 1} ends with "${last}"`);
      // three photos each, so one row: it is on the same page as the name and note it belongs to
      const first = body.find((w) => !w.endsWith('(continued)'));
      assert(!/^Photo \d+$/.test(first), `extra ${extra}, page ${i + 1} starts with "${first}", away from its worker`);
      const low = Math.min(...p.ys.filter((y) => y !== 28));
      assert(low >= 44, `extra ${extra}, page ${i + 1}: words at ${low}`);
    });
  }
});
await test('F7 no letterhead still draws, and the PDF has no money word', async () => {
  const run = sample();
  const bytes = await D.renderSitePdf(run, run.sites[0], PDFLib, { letterhead: null, photos: new Map() });
  const text = (await readBack(bytes)).flatMap((p) => p.words).join(' ');
  assert(text.includes("DAC'S BUILDING DESIGN SERVICES"));
  assert(!/₱|PHP|\bpesos?\b|\bexpenses?\b|\bpayroll\b|\bprofit\b/i.test(text), text);
});

console.log('The mail (nodemailer, the version index.ts pins)');
await test('F8 two PDFs go out whole; Bcc is only in the envelope', async () => {
  const nodemailer = (await import('nodemailer')).default;
  const run = sample();
  const files = [];
  for (const s of run.sites) files.push({ name: D.siteFileName(run, s), bytes: await D.renderSitePdf(run, s, PDFLib, { letterhead: LOGO, photos: photosFor(s, jpg(40_000)) }) });
  const opts = D.runMail({ kind: 'email', run, to: ['boss@x.test'], part: 1, parts: 1, files: [], failed: [] }, 'dacsapplication@gmail.com', files);
  const t = nodemailer.createTransport({ name: 'smtp-alike', version: '1',
    send: (mail, done) => mail.message.build((err, msg) => err ? done(err) : done(null, { envelope: mail.message.getEnvelope(), messageId: mail.message.messageId(), message: msg })) });
  const info = await t.sendMail(opts);
  const raw = info.message.toString().replace(/\r\n/g, '\n');
  assert(!/^Bcc:/mi.test(raw), 'no Bcc header');
  eq(info.envelope.to.slice().sort(), ['boss@x.test', 'dacsapplication@gmail.com']);
  eq(info.messageId, '<mp-report-7-1@dacs-site-reports>');
  let from = 0;
  for (const f of files) {
    const at = raw.indexOf('Content-Type: application/pdf', from), blank = raw.indexOf('\n\n', at);
    assert(at > 0 && raw.slice(at, blank).replace(/\n[ \t]+/g, ' ').includes(f.name), f.name);
    assert(Buffer.from(raw.slice(blank + 2, raw.indexOf('\n--', blank)).replace(/\s+/g, ''), 'base64').equals(Buffer.from(f.bytes)), f.name + ' is byte-for-byte the drawn one');
    from = blank;
  }
  if (OUT) fs.writeFileSync(path.join(OUT, 'email.html'), opts.html);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log(failures.join('\n')); process.exit(1); }
