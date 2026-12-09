// ════════════════════════════════════════════════════════════════════
// Site Daily Report email (0131) — the PURE half: the words, the model of one
// report version, the subject, the file name, the email body and the PDF.
// No Deno, no network: index.ts (the Edge Function) and the Node tests
// (tests/site-report-email.test.js, supabase/tests/sr_report_email_pdf.mjs)
// both import this file. pdf-lib is passed in, never imported here.
//
// The labels copy js/site-report-core.js (a test keeps them equal), so the
// PDF says exactly what the phone and the office screens say.
//
// Outside the money model: no peso, no cost, no profit anywhere in here.
// Design: docs/superpowers/specs/2026-12-08-site-report-email-design.md
// ════════════════════════════════════════════════════════════════════

export const STATE_LABELS = { done: 'Done', ongoing: 'Ongoing', not_yet: 'Not yet' };
export const REASONS = {
  rain: 'Rain', no_materials: 'No materials', waiting_permit: 'Waiting for permit',
  client_change: 'Client change', no_workers: 'No workers', other: 'Other',
};
export const PROBLEM_LABELS = {
  none: 'None', rain: 'Rain', no_materials: 'No materials', waiting_permit: 'Waiting for permit',
  client_change: 'Client change', other: 'Other',
};
export const PROBLEM_BOX_FIELDS = { no_materials: 'materials', waiting_permit: 'permit' };
export const NO_WORK_REASONS = { holiday: 'Holiday', rain: 'Rain', no_crew: 'No crew', other: 'Other' };
export const NEED_TYPES = {
  permit_pullout: 'Permit / pullout', delivery: 'Delivery', materials: 'Materials', tools: 'Tools / equipment',
  manpower: 'Manpower', client_decision: 'Client decision', other: 'Other',
};
export const NEED_STATUSES = {
  waiting: 'Waiting for someone', handling: 'Being handled', done: 'Done', cant: "Can't", cancelled: 'Cancelled',
};

const arr = (x) => (Array.isArray(x) ? x : []);
const str = (x) => (x == null ? '' : String(x)).trim();

// ── Text the standard PDF fonts can draw (Windows-1252) ──
const CP1252_EXTRA = new Set([0x20AC, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152,
  0x017D, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x017E, 0x0178]);
const drawable = (cp) => (cp >= 0x20 && cp <= 0x7E) || (cp >= 0xA0 && cp <= 0xFF) || CP1252_EXTRA.has(cp);
const SWAP = { 0x20B1: 'PHP ', 0x2212: '-', 0x2010: '-', 0x2011: '-', 0x00A0: ' ', 0x2009: ' ', 0x202F: ' ', 0x2032: "'", 0x2033: '"' };
// One line of drawable text: tabs and line breaks become spaces, accents the
// font lacks are dropped from their letter, emoji are removed, anything else
// becomes "?".
export function winAnsi(s) {
  let out = '';
  for (const ch of String(s == null ? '' : s)) {
    const cp = ch.codePointAt(0);
    if (cp === 0x09 || cp === 0x0A || cp === 0x0D) { out += ' '; continue; }
    if (drawable(cp)) { out += ch; continue; }
    if (SWAP[cp] != null) { out += SWAP[cp]; continue; }
    if (cp > 0xFFFF || (cp >= 0x2600 && cp <= 0x27BF) || (cp >= 0xFE00 && cp <= 0xFE0F) || cp === 0x200D) continue;
    if (cp < 0x20 || (cp >= 0x7F && cp < 0xA0)) continue;
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (base && [...base].every((c) => drawable(c.codePointAt(0)))) { out += base; continue; }
    out += '?';
  }
  return out.replace(/ {2,}/g, ' ');
}

// ── Dates and times (Manila; a day key is read from its parts) ──
const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function dayParts(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(key || ''));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return { y: +m[1], mo: +m[2] - 1, d: +m[3], dow: d.getUTCDay() };
}
export function dayLong(key) {
  const p = dayParts(key);
  return p ? DOW_LONG[p.dow] + ', ' + p.d + ' ' + MONTH_LONG[p.mo] + ' ' + p.y : '';
}
export function dayShort(key) {
  const p = dayParts(key);
  return p ? DOW_LONG[p.dow].slice(0, 3) + ' ' + p.d + ' ' + MONTH_LONG[p.mo].slice(0, 3) + ' ' + p.y : '';
}
const MANILA = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true,
});
function manilaParts(iso) {
  const d = new Date(iso);
  if (!iso || isNaN(d.getTime())) return null;
  const p = {};
  MANILA.formatToParts(d).forEach((x) => { p[x.type] = x.value; });
  return { key: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute + ' ' + String(p.dayPeriod || '').toUpperCase() };
}
export function manilaTime(iso) { const p = manilaParts(iso); return p ? p.time : ''; }
export function manilaStamp(iso) { const p = manilaParts(iso); return p ? dayShort(p.key) + ', ' + p.time : ''; }

// ── The problems line, as the screens show it ──
export function problemsText(pr) {
  pr = pr || {};
  const parts = arr(pr.tags).filter((t) => t !== 'none').map((t) => {
    const f = PROBLEM_BOX_FIELDS[t];
    const typed = f ? str(pr[f]) : '';
    const label = PROBLEM_LABELS[t] || String(t);
    return typed ? label + ': ' + typed : label;
  });
  const note = str(pr.note);
  if (note) parts.push(note);
  return parts.join(' · ');
}

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

// ── One report version (sr_email_item) → what the PDF and the email show ──
export function buildModel(item) {
  item = item || {};
  const rep = item.report || {};
  const b = rep.body || {};
  const names = rep.names || {};
  const nameOf = (id) => str(names[id]) || 'Worker';
  const co = item.company || {};
  const kind = (b.kind || rep.kind) === 'no_work' ? 'no_work' : 'report';
  const day = str(rep.day).slice(0, 10);
  const w = b.workers || {};
  const gone = arr(w.removed);
  const onSite = arr(w.timed_in).filter((id) => gone.indexOf(id) < 0).map(nameOf)
    .concat(arr(w.added).map((a) => str(a && a.name)).filter(Boolean));
  const planned = arr(b.crew).map(nameOf);
  const site = str(rep.site && rep.site.name) || '(site removed)';
  const m = {
    eventId: item.event_id == null ? '' : String(item.event_id),
    ref: 'SDR-' + day.replace(/-/g, '') + '-' + (item.event_id == null ? '0' : String(item.event_id)),
    revised: !!item.revised,
    version: Number(item.version) || 1,
    company: { name: str(co.name) || "DAC'S BUILDING DESIGN SERVICES", address: str(co.address), phone: str(co.phone), email: str(co.email) },
    site: site,
    day: day,
    dayLong: dayLong(day),
    dayShort: dayShort(day),
    supervisor: str(item.actor && item.actor.name) || str(rep.sent_by && rep.sent_by.name) || 'Supervisor',
    sentAt: str(item.at) || str(rep.sent_at),
    sentLabel: manilaStamp(str(item.at) || str(rep.sent_at)),
    late: !!item.sent_late,
    kind: kind,
    noWork: kind === 'no_work' ? { reason: NO_WORK_REASONS[b.reason] || str(b.reason) || 'No reason given', note: str(b.note) } : null,
    work: arr(b.work).map((x) => {
      x = x || {};
      const why = x.state === 'not_yet' ? [REASONS[x.reason] || str(x.reason), str(x.note)].filter(Boolean).join(': ') : str(x.note);
      return { text: str(x.text), state: STATE_LABELS[x.state] || '', remarks: why };
    }),
    crew: { names: onSite, total: onSite.length },
    problems: problemsText(b.problems) || 'None',
    safety: b.safety && b.safety.incident ? 'Accident or near-miss: ' + (str(b.safety.note) || 'no details given') : 'No accident or near-miss.',
    visitors: arr(b.visitors).map(str).filter(Boolean),
    plan: arr(b.plan).map((p) => str(p && p.text)).filter(Boolean),
    planned: { names: planned, total: planned.length },
    needs: arr(rep.needs).map((n) => ({
      title: str(n.title), type: NEED_TYPES[n.need_type] || str(n.need_type), neededBy: dayShort(n.needed_by), status: NEED_STATUSES[n.status] || str(n.status),
    })),
    photos: arr(b.photos).filter((p) => typeof p === 'string').slice(0, 6),
  };
  m.crewLine = m.crew.total ? plural(m.crew.total, 'worker', 'workers') + ': ' + m.crew.names.join(', ') : 'No workers recorded.';
  m.plannedLine = m.planned.total ? plural(m.planned.total, 'worker', 'workers') + ': ' + m.planned.names.join(', ') : 'No crew planned.';
  return m;
}

export function subjectOf(m) {
  return 'Site Daily Report — ' + m.site + ' — ' + m.dayShort + (m.kind === 'no_work' ? ' (No work)' : '') + (m.revised ? ' (Revised)' : '');
}

export function fileNameOf(m) {
  const slug = winAnsi(m.site).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'Site';
  return 'Site-Daily-Report_' + slug + '_' + (m.day || 'undated') + (m.revised ? '_rev' + m.version : '') + '.pdf';
}

function summaryLines(m) {
  const lines = [
    'Site: ' + m.site,
    'Date: ' + m.dayLong,
    'Supervisor: ' + m.supervisor,
    'Sent: ' + m.sentLabel + (m.late ? ' (after the due time)' : ''),
  ];
  if (m.kind === 'no_work') lines.push('No work today: ' + m.noWork.reason + (m.noWork.note ? ' · ' + m.noWork.note : ''));
  if (m.revised) lines.push('Revised: version ' + m.version + '. It replaces the earlier copy for this day.');
  lines.push('Reference: ' + m.ref);
  return lines;
}
export function emailText(m) {
  return 'The Site Daily Report is attached as a PDF.\n\n' + summaryLines(m).join('\n') +
    "\n\nThis email is the company's record of the report. It was sent automatically by DAC's Web.\n";
}
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function emailHtml(m) {
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1b1b19;line-height:1.5">' +
    '<p>The Site Daily Report is attached as a PDF.</p>' +
    '<p>' + summaryLines(m).map(esc).join('<br>') + '</p>' +
    '<p style="color:#6b6b66;font-size:12px">This email is the company&#39;s record of the report. It was sent automatically by DAC&#39;s Web.</p></div>';
}

// Base64 for the attachment, in chunks (works in Deno and Node).
export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const isJpg = (b) => b && b.length > 3 && b[0] === 0xFF && b[1] === 0xD8;
const isPng = (b) => b && b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;

// ── The PDF (A4) ──
// assets: { letterhead: Uint8Array JPEG or null, photos: [Uint8Array or null] in model.photos order }
export async function renderPdf(m, PDFLib, assets) {
  assets = assets || {};
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const doc = await PDFDocument.create();
  doc.setTitle(subjectOf(m));
  doc.setAuthor(m.company.name);
  doc.setSubject('Site Daily Report');
  doc.setCreator("DAC's Web");
  doc.setProducer("DAC's Web");
  const F = await doc.embedFont(StandardFonts.Helvetica);
  const FB = await doc.embedFont(StandardFonts.HelveticaBold);
  const INK = rgb(0.106, 0.106, 0.098), GREY = rgb(0.42, 0.42, 0.40), LINE = rgb(0.80, 0.80, 0.78), RED = rgb(0.70, 0.11, 0.11);
  const PW = 595.28, PH = 841.89, MX = 48, TOP = 48, BOTTOM = 56, CW = PW - 2 * MX;

  let page, y;
  const t = (s) => winAnsi(s);
  const width = (s, f, size) => f.widthOfTextAtSize(t(s), size);
  function wrap(s, f, size, max) {
    const words = t(s).split(' ').filter((x) => x !== '');
    const lines = [];
    let cur = '';
    for (let word of words) {
      while (f.widthOfTextAtSize(word, size) > max) {        // a word longer than the line: cut it
        let n = word.length;
        while (n > 1 && f.widthOfTextAtSize(word.slice(0, n), size) > max) n--;
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      const next = cur ? cur + ' ' + word : word;
      if (f.widthOfTextAtSize(next, size) <= max) cur = next;
      else { if (cur) lines.push(cur); cur = word; }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }
  const text = (s, x, yy, f, size, color) => page.drawText(t(s), { x: x, y: yy, size: size, font: f, color: color || INK });
  const hline = (yy, thick, color) => page.drawLine({ start: { x: MX, y: yy }, end: { x: PW - MX, y: yy }, thickness: thick, color: color || LINE });

  function newPage(first) {
    page = doc.addPage([PW, PH]);
    y = PH - TOP;
    if (!first) {
      text('Site Daily Report — ' + m.site + ' — ' + m.dayShort + ' (continued)', MX, y - 9, FB, 9, GREY);
      y -= 18;
      hline(y, 0.75);
      y -= 14;
    }
  }
  const room = (h) => { if (y - h < BOTTOM) newPage(false); };

  // Header: logo, company and address on the left; title and reference on the right.
  newPage(true);
  const headTop = y;
  let leftY = headTop;
  if (assets.letterhead && (isJpg(assets.letterhead) || isPng(assets.letterhead))) {
    try {
      const img = isJpg(assets.letterhead) ? await doc.embedJpg(assets.letterhead) : await doc.embedPng(assets.letterhead);
      const h = 58, w = h * img.width / img.height;
      page.drawImage(img, { x: MX, y: headTop - h, width: w, height: h });
      leftY = headTop - h - 8;
    } catch (e) { /* no logo: the name still prints */ }
  }
  text(m.company.name.toUpperCase(), MX, leftY - 10, FB, 10.5);
  leftY -= 14;
  [m.company.address, [m.company.phone, m.company.email].filter(Boolean).join(' · ')].filter(Boolean).forEach((line) => {
    wrap(line, F, 8.5, CW * 0.55).forEach((l) => { text(l, MX, leftY - 9, F, 8.5, GREY); leftY -= 11; });
  });
  const right = (s, yy, f, size, color) => text(s, PW - MX - width(s, f, size), yy, f, size, color);
  let rightY = headTop;
  right('SITE DAILY REPORT', rightY - 16, FB, 17);
  rightY -= 24;
  if (m.revised) { right('REVISED — version ' + m.version, rightY - 10, FB, 10, RED); rightY -= 15; }
  right('Ref. ' + m.ref, rightY - 9, F, 8.5, GREY); rightY -= 12;
  y = Math.min(leftY, rightY) - 8;
  page.drawLine({ start: { x: MX, y: y }, end: { x: PW - MX, y: y }, thickness: 2, color: INK });
  y -= 16;

  // Site, date, supervisor, sent.
  const info = [['Site', m.site], ['Date', m.dayLong], ['Supervisor', m.supervisor], ['Sent', m.sentLabel + (m.late ? ' (after the due time)' : '')]];
  const colW = (CW - 16) / 2;
  for (let i = 0; i < info.length; i += 2) {
    let rowH = 0;
    [info[i], info[i + 1]].forEach((cell, c) => {
      if (!cell) return;
      const x = MX + c * (colW + 16);
      text(cell[0].toUpperCase(), x, y - 7, FB, 7, GREY);
      const lines = wrap(cell[1], F, 10.5, colW);
      lines.forEach((l, k) => text(l, x, y - 21 - k * 13, F, 10.5));
      rowH = Math.max(rowH, 18 + lines.length * 13);
    });
    y -= rowH + 6;
  }
  y -= 4;

  // A heading never ends a page alone: it moves with at least `keep` points of what follows.
  function heading(n, title, keep) {
    room(40 + (keep == null ? 30 : keep));
    y -= 6;
    text((n ? n + '   ' : '') + title.toUpperCase(), MX, y - 10, FB, 10.5);
    y -= 15;
    hline(y, 0.75);
    y -= 10;
  }
  function para(s, opts) {
    opts = opts || {};
    const f = opts.bold ? FB : F, size = opts.size || 10, x = MX + (opts.indent || 0);
    wrap(s, f, size, CW - (opts.indent || 0)).forEach((l) => { room(14); text(l, x, y - size, f, size, opts.color); y -= size + 3.5; });
    y -= opts.after == null ? 4 : opts.after;
  }
  // A simple table: cols [{title, w (share of CW)}], rows of strings.
  function table(cols, rows) {
    const ws = cols.map((c) => c.w * CW);
    const xs = ws.map((_, i) => MX + ws.slice(0, i).reduce((a, b) => a + b, 0));
    const head = () => {
      room(30);
      cols.forEach((c, i) => text(c.title.toUpperCase(), xs[i] + 3, y - 8, FB, 7.5, GREY));
      y -= 13;
      hline(y, 0.5);
      y -= 3;
    };
    head();
    rows.forEach((r) => {
      const cells = r.map((v, i) => wrap(v, F, 9.5, ws[i] - 8));
      const h = Math.max.apply(null, cells.map((c) => c.length)) * 12.5 + 6;
      if (y - h < BOTTOM) { newPage(false); head(); }
      cells.forEach((lines, i) => lines.forEach((l, k) => text(l, xs[i] + 3, y - 11 - k * 12.5, F, 9.5)));
      y -= h;
      hline(y, 0.4);
    });
    y -= 8;
  }

  if (m.kind === 'no_work') {
    heading('', 'No work today');
    para('Reason: ' + m.noWork.reason, { bold: true, size: 11 });
    if (m.noWork.note) para('Note: ' + m.noWork.note);
    para('No work was done on this site today, so there is no work, crew or photo report for this day.', { color: GREY, size: 9.5 });
  } else {
    heading('1', 'Work done today');
    if (m.work.length) table([{ title: '#', w: 0.05 }, { title: 'Work', w: 0.5 }, { title: 'Status', w: 0.13 }, { title: 'Remarks', w: 0.32 }],
      m.work.map((x, i) => [String(i + 1), x.text, x.state, x.remarks]));
    else para('No work lines.', { color: GREY });

    heading('2', 'Crew on site');
    para(m.crewLine);

    heading('3', 'Problems and safety');
    para('Problems: ' + m.problems);
    para('Safety: ' + m.safety);

    heading('4', 'Visitors, deliveries and inspections');
    if (m.visitors.length) m.visitors.forEach((v) => para('• ' + v, { after: 1 }));
    else para('None.', { color: GREY });
    y -= 3;

    heading('5', "Tomorrow's plan");
    if (m.plan.length) m.plan.forEach((p, i) => para((i + 1) + '.  ' + p, { after: 1 }));
    else para('No plan written.', { color: GREY });
    y -= 3;
    para('Crew planned: ' + m.plannedLine);

    heading('6', 'Needs raised');
    if (m.needs.length) table([{ title: 'What', w: 0.42 }, { title: 'Type', w: 0.2 }, { title: 'Needed by', w: 0.16 }, { title: 'Status', w: 0.22 }],
      m.needs.map((n) => [n.title, n.type, n.neededBy, n.status]));
    else para('No needs raised today.', { color: GREY });

    // 0.68 high: three rows of photos and the signature lines share one page.
    const gap = 12, cellW = (CW - gap) / 2, cellH = cellW * 0.68;
    heading('7', 'Site photos', m.photos.length ? cellH + 20 : 30);
    if (!m.photos.length) para('No photos.', { color: GREY });
    for (let i = 0; i < m.photos.length; i += 2) {
      room(cellH + 18);
      for (let c = 0; c < 2 && i + c < m.photos.length; c++) {
        const x = MX + c * (cellW + gap), bytes = (assets.photos || [])[i + c];
        page.drawRectangle({ x: x, y: y - cellH, width: cellW, height: cellH, borderColor: LINE, borderWidth: 0.75 });
        let drawn = false;
        if (isJpg(bytes) || isPng(bytes)) {
          try {
            const img = isJpg(bytes) ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
            const s = Math.min((cellW - 4) / img.width, (cellH - 4) / img.height);
            const w = img.width * s, h = img.height * s;
            page.drawImage(img, { x: x + (cellW - w) / 2, y: y - cellH + (cellH - h) / 2, width: w, height: h });
            drawn = true;
          } catch (e) { drawn = false; }
        }
        if (!drawn) text('Photo could not be loaded', x + 10, y - cellH / 2, F, 9, GREY);
        text('Photo ' + (i + c + 1), x, y - cellH - 11, F, 8, GREY);
      }
      y -= cellH + 20;
    }
  }

  // Signatures.
  room(80);
  y -= 22;
  const sigW = (CW - 40) / 2;
  [['Prepared by', m.supervisor, 'Site Supervisor'], ['Noted by', '', 'Signature over printed name']].forEach((s, c) => {
    const x = MX + c * (sigW + 40);
    text(s[0] + ':', x, y - 8, FB, 9, GREY);
    page.drawLine({ start: { x: x, y: y - 38 }, end: { x: x + sigW, y: y - 38 }, thickness: 0.75, color: INK });
    if (s[1]) text(s[1], x, y - 34, F, 10);
    text(s[2], x, y - 50, F, 8, GREY);
  });
  y -= 60;

  // Footer on every page.
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const left = winAnsi(m.company.name + ' · Site Daily Report · ' + m.site + ' · ' + m.dayShort + ' · Ref. ' + m.ref);
    const rightText = 'Page ' + (i + 1) + ' of ' + pages.length;
    const maxLeft = CW - F.widthOfTextAtSize(rightText, 7.5) - 16;
    let l = left;
    if (F.widthOfTextAtSize(l, 7.5) > maxLeft) {
      while (l.length > 4 && F.widthOfTextAtSize(l + '...', 7.5) > maxLeft) l = l.slice(0, -1);
      l = l.trimEnd() + '...';
    }
    p.drawLine({ start: { x: MX, y: 40 }, end: { x: PW - MX, y: 40 }, thickness: 0.5, color: LINE });
    p.drawText(l, { x: MX, y: 28, size: 7.5, font: F, color: GREY });
    p.drawText(rightText, { x: PW - MX - F.widthOfTextAtSize(rightText, 7.5), y: 28, size: 7.5, font: F, color: GREY });
  });
  return await doc.save();
}

// ── Sending through Gmail (0132) ──
// The message for nodemailer. The visible To is the sending inbox itself (so the
// company always keeps a copy); every chosen address is in Bcc, once, so no
// recipient sees another's address. One Message-ID per report version.
export function mailOptionsOf(m, to, user, bytes) {
  const me = String(user || '').trim().toLowerCase();
  const bcc = [];
  for (const a of (to || [])) {
    const e = String(a == null ? '' : a).trim().toLowerCase();
    if (e && e !== me && !bcc.includes(e)) bcc.push(e);
  }
  return {
    from: '"DAC\'s Site Reports" <' + user + '>',
    to: user,
    bcc,
    subject: subjectOf(m),
    text: emailText(m),
    html: emailHtml(m),
    messageId: '<sr-report-' + m.eventId + '@dacs-site-reports>',
    attachments: [{ filename: fileNameOf(m), content: toBase64(bytes), encoding: 'base64', contentType: 'application/pdf' }],
  };
}

// A short reason for the office card, from a nodemailer error.
export function mailError(e) {
  if (e && typeof e === 'object') {
    if (e.code === 'EAUTH' || e.responseCode === 535) return 'Gmail refused the app password';
    if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS'].includes(e.code)) return 'Could not reach Gmail';
  }
  const msg = e == null ? '' : (typeof e === 'string' ? e : String(e.message || ''));
  return msg.trim() ? msg.trim().slice(0, 200) : 'unknown error';
}
