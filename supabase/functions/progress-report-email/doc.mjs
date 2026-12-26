// ════════════════════════════════════════════════════════════════════
// Morning Progress Report (0149) — the PURE half: the email's words, the file
// names, the site PDF and the message. No Deno, no network: index.ts (the Edge
// Function) and the Node tests (tests/progress-report-email.test.js,
// supabase/tests/progress_report_pdf.mjs) both import this file. pdf-lib is
// passed in, never imported here.
//
// run  = { run_id, day, from_day, to_day, workers, company, sites, no_work }
// site = { seq, system, project_id, name, same_name_no, finished, workers, photos,
//          trades: [{ heading, people: [{ name, position, note, photos, late, work_date }] }],
//          no_time_out: [{ name, work_date }] }
// as mp_claim (0149) gives them. One example: tests/fixtures/morning-report-run.json.
//
// Text cleaning, dates and the mail error words come from sr-report-email/doc.mjs.
// Outside the money model: names, notes, photos and days only.
// Design: docs/superpowers/specs/2026-12-24-morning-progress-report-design.md
// ════════════════════════════════════════════════════════════════════
import { dayShort, mailError, toBase64, winAnsi } from "../sr-report-email/doc.mjs";
export { mailError };

/** One PDF holds photos up to this many bytes, so it always fits in an email. */
export const PDF_PHOTO_BYTES = 15_000_000;
const EMAIL_NOTE_MAX = 300;
const SIGN_OFF = "Sent automatically by DAC's Web.";

const arr = (x) => (Array.isArray(x) ? x : []);
const oneLine = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// ── Days ──
const noYear = (key) => dayShort(key).replace(/ \d{4}$/, '');          // Wed 23 Dec
const severalDays = (run) => run.from_day !== run.to_day;
const daysCovered = (run) => (severalDays(run) ? noYear(run.from_day) + ' to ' + dayShort(run.to_day) : dayShort(run.to_day));
const workLine = (run) => 'Work done ' + (severalDays(run) ? 'from ' : 'on ') + daysCovered(run);

// ── The words the email and the PDF share ──
export function finishedText(run, site) {
  const f = site.finished;
  if (!f) return 'not recorded';
  const day = dayShort(f.saved).replace(/^\S+ /, '');                  // 20 Dec 2026
  const sameYear = String(f.saved).slice(0, 4) === String(run.day).slice(0, 4);
  return Number(f.pct) + '%, BOQ last saved ' + (sameYear ? day.replace(/ \d{4}$/, '') : day);
}
const personName = (p) => (oneLine(p.name) || 'No name') + (p.position ? ' (' + oneLine(p.position) + ')' : '');
// "(late, from Tue 22 Dec)"; when the report covers several days, everyone's own day.
const dayMark = (run, p) => (p.late ? '(late, from ' + noYear(p.work_date) + ')' : severalDays(run) ? '(' + noYear(p.work_date) + ')' : '');
const noTimeOutText = (run, site) => arr(site.no_time_out)
  .map((p) => (oneLine(p.name) || 'No name') + (severalDays(run) ? ' (' + noYear(p.work_date) + ')' : '')).join(', ');
const sizeText = (site, sep) => plural(site.workers, 'worker', 'workers') + sep + plural(site.photos, 'photo', 'photos');
function shortNote(note) {
  const s = oneLine(note), ch = Array.from(s);                         // by letters, so an emoji is never cut in half
  return ch.length > EMAIL_NOTE_MAX ? ch.slice(0, EMAIL_NOTE_MAX - 1).join('') + '…' : s;
}

export function siteFileName(run, site) {
  const slug = winAnsi(site.name).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'Site';
  return slug + (site.same_name_no > 1 ? '-' + site.same_name_no : '') + '-' + run.day + '.pdf';
}

// ── The email ──
const partMark = (part, parts) => (parts > 1 ? ' (' + part + ' of ' + parts + ')' : '');
export function summarySubject(run, part = 1, parts = 1) {
  const sites = arr(run.sites).filter((s) => s.workers > 0).length;
  return 'Morning Progress Report, ' + dayShort(run.day) + ': ' +
    (sites ? plural(sites, 'site', 'sites') + ', ' + plural(run.workers, 'worker', 'workers') : 'no work recorded') + partMark(part, parts);
}

// What the email says about each site, once for both the plain and the HTML email.
function model(run, failed, opts) {
  const o = opts || {};
  const gone = arr(failed);
  const names = o.names || arr(run.sites).filter((s) => s.workers > 0 && !gone.includes(s.seq)).map((s) => siteFileName(run, s));
  const noWork = arr(run.no_work).map(oneLine);
  return {
    workLine: workLine(run),
    sites: arr(run.sites).map((s) => ({
      name: oneLine(s.name),
      size: s.workers > 0 ? sizeText(s, ' · ') : 'nobody timed out',
      finished: 'Finished (BOQ): ' + finishedText(run, s),
      pdfFailed: gone.includes(s.seq) ? 'The PDF for this site could not be made.' : '',
      trades: arr(s.trades).map((t) => ({ heading: oneLine(t.heading), people: arr(t.people).map((p) => {
        const note = shortNote(p.note);
        return { name: personName(p), note: note ? '"' + note + '"' : 'no note', mark: dayMark(run, p) };
      }) })),
      noTimeOut: noTimeOutText(run, s),
    })),
    nothing: arr(run.sites).some((s) => s.workers > 0) ? '' : 'No work was recorded on any site.',
    noWork: noWork.join(', '),
    attached: names.join(', '),
    more: o.parts > 1 ? 'More PDFs are in the next email (2 of ' + o.parts + ').' : '',
  };
}

export function summaryText(run, failed, opts) {
  const m = model(run, failed, opts);
  const blocks = [m.workLine];
  if (m.nothing) blocks.push(m.nothing);
  for (const s of m.sites) {
    const lines = [s.name.toUpperCase() + ' · ' + s.size, '  ' + s.finished];
    if (s.pdfFailed) lines.push('  ' + s.pdfFailed);
    for (const t of s.trades) {
      t.people.forEach((p, i) => {
        const head = i ? '' : t.heading.toUpperCase();
        lines.push('  ' + head.padEnd(Math.max(13, i ? 0 : head.length + 2)) + p.name + ': ' + p.note + (p.mark ? ' ' + p.mark : ''));
      });
    }
    if (s.noTimeOut) lines.push('  No Time Out: ' + s.noTimeOut);
    blocks.push(lines.join('\n'));
  }
  if (m.noWork) blocks.push('NO WORK RECORDED: ' + m.noWork);
  if (m.attached) blocks.push('Attached: ' + m.attached + (m.more ? '\n' + m.more : ''));
  blocks.push(SIGN_OFF);
  return blocks.join('\n\n') + '\n';
}

const wrapHtml = (inner) => '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1b1b19;line-height:1.5;max-width:640px">' + inner +
  '<p style="color:#6b6b66;font-size:12px">' + esc(SIGN_OFF) + '</p></div>';
export function summaryHtml(run, failed, opts) {
  const m = model(run, failed, opts);
  const GREY = 'color:#6b6b66';
  const sites = m.sites.map((s) =>
    '<div style="border:1px solid #d6d6d1;border-radius:6px;padding:12px 14px;margin:0 0 12px">' +
    '<div style="font-size:16px;font-weight:bold">' + esc(s.name) + '</div>' +
    '<div style="' + GREY + '">' + esc(s.size) + '</div>' +
    '<div>' + esc(s.finished) + '</div>' +
    (s.pdfFailed ? '<div style="color:#b31c1c;font-weight:bold">' + esc(s.pdfFailed) + '</div>' : '') +
    s.trades.map((t) => '<div style="margin-top:10px;font-size:12px;font-weight:bold">' + esc(t.heading.toUpperCase()) + '</div>' +
      t.people.map((p) => '<div style="margin-top:2px"><b>' + esc(p.name) + '</b>: ' + esc(p.note) + (p.mark ? ' <span style="' + GREY + '">' + esc(p.mark) + '</span>' : '') + '</div>').join('')).join('') +
    (s.noTimeOut ? '<div style="margin-top:10px;' + GREY + '">No Time Out: ' + esc(s.noTimeOut) + '</div>' : '') + '</div>').join('');
  return wrapHtml('<p style="font-weight:bold">' + esc(m.workLine) + '</p>' + (m.nothing ? '<p>' + esc(m.nothing) + '</p>' : '') + sites +
    (m.noWork ? '<p><b>No work recorded:</b> ' + esc(m.noWork) + '</p>' : '') +
    (m.attached ? '<p>Attached: ' + esc(m.attached) + (m.more ? '<br>' + esc(m.more) : '') + '</p>' : ''));
}

/** The message for nodemailer. The visible To is the sending inbox itself, so the company always keeps a copy; every
 *  address is in Bcc once, so nobody sees the others. One Message-ID per report and part. files: [{ name, bytes }]. */
export function runMail(step, gmailUser, files) {
  const { run, part, parts } = step;
  const me = String(gmailUser || '').trim().toLowerCase();
  const bcc = [...new Set(arr(step.to).map((a) => String(a == null ? '' : a).trim().toLowerCase()))].filter((a) => a && a !== me);
  const names = arr(files).map((f) => f.name);
  let text, html;
  if (part > 1) {
    const intro = 'More PDFs for the Morning Progress Report of ' + dayShort(run.day) + '. The report itself is in email 1 of ' + parts + '.';
    text = intro + '\n\nAttached: ' + names.join(', ') + '\n\n' + SIGN_OFF + '\n';
    html = wrapHtml('<p>' + esc(intro) + '</p><p>Attached: ' + esc(names.join(', ')) + '</p>');
  } else {
    text = summaryText(run, step.failed, { names, parts });
    html = summaryHtml(run, step.failed, { names, parts });
  }
  return {
    from: '"DAC\'s Site Reports" <' + gmailUser + '>', to: gmailUser, bcc,
    subject: summarySubject(run, part, parts), text, html,
    messageId: '<mp-report-' + run.run_id + '-' + part + '@dacs-site-reports>',
    attachments: arr(files).map((f) => ({ filename: f.name, content: toBase64(f.bytes), encoding: 'base64', contentType: 'application/pdf' })),
  };
}

// ── The PDF for one site (A4) ──
// Page, margins, colours and header follow renderPdf in sr-report-email/doc.mjs.
const isJpg = (b) => b && b.length > 3 && b[0] === 0xFF && b[1] === 0xD8;
export async function renderSitePdf(run, site, PDFLib, assets) {
  const { letterhead, photos } = assets || {};
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const name = oneLine(site.name) || 'Site', covered = daysCovered(run);
  const doc = await PDFDocument.create();
  doc.setTitle(winAnsi('Progress Report, ' + name + ', ' + covered));
  doc.setAuthor(run.company.name);
  doc.setSubject('Progress Report');
  doc.setCreator("DAC's Web");
  doc.setProducer("DAC's Web");
  const F = await doc.embedFont(StandardFonts.Helvetica);
  const FB = await doc.embedFont(StandardFonts.HelveticaBold);
  const INK = rgb(0.106, 0.106, 0.098), GREY = rgb(0.42, 0.42, 0.40), LINE = rgb(0.80, 0.80, 0.78);
  const PW = 595.28, PH = 841.89, MX = 48, TOP = 48, BOTTOM = 56, CW = PW - 2 * MX;

  let page, y;
  const width = (s, f, size) => f.widthOfTextAtSize(winAnsi(s), size);
  function wrap(s, f, size, max) {
    const lines = [];
    let cur = '';
    for (let word of winAnsi(s).split(' ').filter(Boolean)) {
      // A word longer than the line is cut. No line holds 400 letters, so only those are measured, and the place to
      // cut is found by halving: one pasted word of thousands of letters must not use up the CPU limit.
      while (word.length > 400 || f.widthOfTextAtSize(word, size) > max) {
        let n = 1, over = Math.min(word.length, 400) + 1;               // n letters fit, [over] do not
        while (over - n > 1) {
          const mid = (n + over) >> 1;
          if (f.widthOfTextAtSize(word.slice(0, mid), size) <= max) n = mid; else over = mid;
        }
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      const next = cur ? cur + ' ' + word : word;
      if (f.widthOfTextAtSize(next, size) <= max) cur = next;
      else { lines.push(cur); cur = word; }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }
  const text = (s, x, yy, f, size, color) => page.drawText(winAnsi(s), { x, y: yy, size, font: f, color: color || INK });
  const hline = (yy, thick, color) => page.drawLine({ start: { x: MX, y: yy }, end: { x: PW - MX, y: yy }, thickness: thick, color: color || LINE });
  function newPage(first) {
    page = doc.addPage([PW, PH]);
    y = PH - TOP;
    if (first) return;
    text(wrap('Progress Report, ' + name + ', ' + covered + ' (continued)', FB, 9, CW)[0], MX, y - 9, FB, 9, GREY);
    y -= 18;
    hline(y, 0.75);
    y -= 14;
  }
  const room = (h) => { if (y - h < BOTTOM) newPage(false); };
  const LINE_H = 13.5;
  // Lines of text, one after another. [keep]: points that must follow the last line on the same page.
  function para(s, opts) {
    const o = opts || {}, f = o.bold ? FB : F, size = o.size || 10;
    const lines = wrap(s, f, size, CW);
    lines.forEach((l, i) => { room(LINE_H + (i === lines.length - 1 ? o.keep || 0 : 0)); text(l, MX, y - size, f, size, o.color); y -= LINE_H; });
    y -= o.after == null ? 4 : o.after;
  }
  // A heading moves to the next page together with what follows it.
  function heading(title, keep) {
    const lines = wrap(title.toUpperCase(), FB, 10.5, CW);
    room(6 + lines.length * LINE_H + 12 + keep);
    y -= 6;
    lines.forEach((l) => { text(l, MX, y - 10, FB, 10.5); y -= LINE_H; });
    hline(y - 1, 0.75);
    y -= 11;
  }

  // Header: logo, company and address on the left; the title on the right.
  newPage(true);
  const headTop = y;
  let leftY = headTop;
  if (isJpg(letterhead)) {
    try {
      const img = await doc.embedJpg(letterhead);
      const h = 58;
      page.drawImage(img, { x: MX, y: headTop - h, width: h * img.width / img.height, height: h });
      leftY = headTop - h - 8;
    } catch (_e) { /* no logo: the name still prints */ }
  }
  text(run.company.name.toUpperCase(), MX, leftY - 10, FB, 10.5);
  leftY -= 14;
  [run.company.address, [run.company.phone, run.company.email].filter(Boolean).join(' · ')].filter(Boolean).forEach((line) => {
    wrap(line, F, 8.5, CW * 0.55).forEach((l) => { text(l, MX, leftY - 9, F, 8.5, GREY); leftY -= 11; });
  });
  text('PROGRESS REPORT', PW - MX - width('PROGRESS REPORT', FB, 17), headTop - 16, FB, 17);
  y = Math.min(leftY, headTop - 24) - 8;
  hline(y, 2, INK);
  y -= 16;

  // Site, days, crew, finished.
  const info = [['Site', name], ['Work done', covered], ['Crew', sizeText(site, ', ')], ['Finished (BOQ)', finishedText(run, site)]];
  const colW = (CW - 16) / 2;
  for (let i = 0; i < info.length; i += 2) {
    let rowH = 0;
    [info[i], info[i + 1]].forEach(([label, value], c) => {
      const x = MX + c * (colW + 16), lines = wrap(value, F, 10.5, colW);
      text(label.toUpperCase(), x, y - 7, FB, 7, GREY);
      lines.forEach((l, k) => text(l, x, y - 21 - k * 13, F, 10.5));
      rowH = Math.max(rowH, 18 + lines.length * 13);
    });
    y -= rowH + 6;
  }
  y -= 4;

  // Photos, three across, numbered through the whole PDF.
  const GAP = 10, cellW = (CW - 2 * GAP) / 3, cellH = 150;
  let number = 0, used = 0, left = 0;
  async function photoRows(paths) {
    const show = [];
    for (const p of paths) {
      const bytes = (photos && photos.get(p)) || null;
      if (left || used + (bytes ? bytes.length : 0) > PDF_PHOTO_BYTES) { left++; continue; }
      used += bytes ? bytes.length : 0;
      show.push(bytes);
    }
    for (let i = 0; i < show.length; i += 3) {
      room(cellH + 18);
      for (let c = 0; c < 3 && i + c < show.length; c++) {
        const x = MX + c * (cellW + GAP), bytes = show[i + c];
        page.drawRectangle({ x, y: y - cellH, width: cellW, height: cellH, borderColor: LINE, borderWidth: 0.75 });
        let img = null;
        if (isJpg(bytes)) { try { img = await doc.embedJpg(bytes); } catch (_e) { img = null; } }
        if (img) {
          const s = Math.min((cellW - 4) / img.width, (cellH - 4) / img.height), w = img.width * s, h = img.height * s;
          page.drawImage(img, { x: x + (cellW - w) / 2, y: y - cellH + (cellH - h) / 2, width: w, height: h });
        } else text('Photo could not be loaded', x + 10, y - cellH / 2, F, 9, GREY);
        text('Photo ' + (++number), x, y - cellH - 10, F, 8, GREY);
      }
      y -= cellH + 20;
    }
  }

  // A worker's name, note and first row of photos stay on one page, unless the note is very long.
  const together = (p) => {
    const h = LINE_H * (2 + wrap(oneLine(p.note), F, 10, CW).length) + 5 + (arr(p.photos).length ? cellH + 18 : 0);
    return h <= (PH - TOP - BOTTOM) / 2 ? h : 2 * LINE_H;
  };
  for (const t of arr(site.trades)) {
    heading(oneLine(t.heading), arr(t.people).length ? together(t.people[0]) : 0);
    for (const p of arr(t.people)) {
      room(together(p));
      const who = personName(p), mark = dayMark(run, p);
      const beside = mark && width(who + ' ' + mark, FB, 10.5) <= CW;
      const whoY = () => y + LINE_H - 10.5;
      para(who, { bold: true, size: 10.5, after: 0, keep: LINE_H * (mark && !beside ? 2 : 1) });
      if (beside) text(mark, MX + width(who + ' ', FB, 10.5), whoY(), F, 9.5, GREY);
      else if (mark) para(mark, { size: 9.5, color: GREY, after: 0, keep: LINE_H });
      para(oneLine(p.note) || 'No note.', { color: oneLine(p.note) ? INK : GREY, after: 5 });
      await photoRows(arr(p.photos));
      y -= 4;
    }
  }
  if (!site.photos) para('No photos were sent.', { color: GREY });
  if (left) para(plural(left, 'more photo is', 'more photos are') + ' in Dacs Web, Attendance, Weekly reports.', { color: GREY });
  if (arr(site.no_time_out).length) {
    heading('No Time Out', LINE_H);
    para(noTimeOutText(run, site));
  }

  // Footer on every page.
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const rightText = 'Page ' + (i + 1) + ' of ' + pages.length, rw = F.widthOfTextAtSize(rightText, 7.5);
    let l = winAnsi(run.company.name + ' · Progress Report · ' + name + ' · ' + covered);
    if (F.widthOfTextAtSize(l, 7.5) > CW - rw - 16) {
      while (l.length > 4 && F.widthOfTextAtSize(l + '...', 7.5) > CW - rw - 16) l = l.slice(0, -1);
      l = l.trimEnd() + '...';
    }
    p.drawLine({ start: { x: MX, y: 40 }, end: { x: PW - MX, y: 40 }, thickness: 0.5, color: LINE });
    p.drawText(l, { x: MX, y: 28, size: 7.5, font: F, color: GREY });
    p.drawText(rightText, { x: PW - MX - rw, y: 28, size: 7.5, font: F, color: GREY });
  });
  return await doc.save();
}
