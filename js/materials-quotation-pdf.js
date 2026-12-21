// ════════════════════════════════════════════════════════════════════
// Materials Quotation — the supplier's buy list as a PDF (19 Dec 2026).
// Spec: docs/superpowers/specs/2026-12-19-supplier-buy-list-pdf-design.md
//
// Draws exactly what pdfModel (js/materials-quotation-core.js) hands over:
// supplier, contact, date, who prepared it, and the lines (item, quantity,
// unit, note). Our prices, other suppliers, projects and workers are not in
// that model, so they cannot be printed here. Unit price and Total are
// blank boxes for the supplier to fill in. Nothing is sent or saved.
//
// Text, not a picture, so the supplier can copy it. jsPDF comes from
// _dacsEnsureJsPDF (js/print-utils.js), on first use only. Its built-in
// Helvetica holds Western letters only, hence pdfText.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const W = 210, H = 297, M = 15;             // A4, mm
    const FOOT_Y = H - 10;                      // the footer's baseline
    const BOTTOM = H - 18;                      // rows end here
    const LINE = 4.2, NOTE_LINE = 3.8;          // one line of an item, of a note
    const INK = [26, 26, 46], MUTED = [107, 114, 128], GREEN = [26, 92, 58], RULE = [200, 204, 210];
    const FOOTER = 'This is a request for quotation, not a purchase order.';
    // x: left edge; the item column takes what the others leave.
    const COLS = (() => {
        const widths = [['#', 10, 'left'], ['Item', 0, 'left'], ['Qty', 20, 'right'], ['Unit', 20, 'left'], ['Unit price', 28, 'right'], ['Total', 30, 'right']];
        const free = W - 2 * M - widths.reduce((s, c) => s + c[1], 0);
        let x = M;
        return widths.map(c => { const w = c[1] || free; const col = { title: c[0], x, w, align: c[2] }; x += w; return col; });
    })();

    // What Helvetica in a PDF can show: Latin-1 and the Windows-1252 extras.
    const EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
    const SWAP = { 'Φ': 'Ø', 'φ': 'ø', '⌀': 'Ø', '₱': 'PHP ', '″': '"', '′': '\'', '≤': '<=', '≥': '>=', '−': '-', '‐': '-', '‑': '-', '⁄': '/' };
    function pdfText(v) {
        return Array.from(String(v === null || v === undefined ? '' : v)).map(ch => {
            if (SWAP[ch] !== undefined) return SWAP[ch];
            if (/\s/.test(ch)) return ' ';
            const n = ch.codePointAt(0);
            return (n >= 32 && n <= 126) || (n >= 161 && n <= 255) || EXTRA.indexOf(ch) >= 0 ? ch : '?';
        }).join('');
    }

    function build(JsPDF, model, logo) {
        const doc = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
        const font = (style, size, color) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(color[0], color[1], color[2]); };
        const put = (t, x, y, align) => doc.text(pdfText(t), x, y, align ? { align } : undefined);
        const wrap = (t, w) => doc.splitTextToSize(pdfText(t), w);
        let y = M;

        // ── Letterhead ───────────────────────────────────────────────
        let left = M;
        if (logo) {
            try {
                const p = doc.getImageProperties(logo);
                const h = 16, w = Math.min(40, h * p.width / p.height);
                doc.addImage(logo, 'PNG', M, y, w, h, undefined, 'FAST');
                left = M + w + 5;
            } catch (e) { left = M; }
        }
        font('bold', 12, INK); put('DAC\'S BUILDING DESIGN SERVICES', left, y + 7);
        font('normal', 8, MUTED); put('Professional Building Design & Construction Management', left, y + 12);
        font('bold', 16, GREEN); put('Buy list', W - M, y + 7, 'right');
        font('normal', 9, MUTED); put('Request for quotation', W - M, y + 12, 'right');
        y += 19;
        doc.setDrawColor(GREEN[0], GREEN[1], GREEN[2]); doc.setLineWidth(0.8); doc.line(M, y, W - M, y);
        y += 8;

        // ── To · Date · Prepared by ──────────────────────────────────
        const facts = [['Date', model.date], ['Prepared by', model.preparedBy]].filter(f => f[1]);
        let ry = y;
        facts.forEach(f => {
            font('normal', 8, MUTED); put(f[0], W - M, ry, 'right');
            font('normal', 10, INK);
            wrap(f[1], 60).forEach(t => { ry += 4.6; put(t, W - M, ry, 'right'); });
            ry += 6;
        });
        font('normal', 8, MUTED); put('To', M, y);
        let ly = y;
        font('bold', 11, INK);
        wrap(model.supplier, 110).forEach(t => { ly += 5; put(t, M, ly); });
        if (model.contact) { font('normal', 9, MUTED); wrap(model.contact, 110).forEach(t => { ly += 4.6; put(t, M, ly); }); }
        y = Math.max(ly + 6, ry);

        // ── The table ────────────────────────────────────────────────
        const textX = (c) => (c.align === 'right' ? c.x + c.w - 2 : c.x + 2);
        const grid = (h) => {
            doc.setDrawColor(RULE[0], RULE[1], RULE[2]); doc.setLineWidth(0.2);
            COLS.forEach(c => doc.rect(c.x, y, c.w, h));
        };
        const head = () => {
            doc.setFillColor(240, 244, 241); doc.rect(M, y, W - 2 * M, 8, 'F');
            grid(8);
            font('bold', 8.5, INK);
            COLS.forEach(c => put(c.title, textX(c), y + 5.3, c.align === 'right' ? 'right' : null));
            y += 8;
        };
        head();
        model.lines.forEach((l, i) => {
            font('normal', 9.5, INK);
            const item = wrap(l.item, COLS[1].w - 4);
            font('normal', 8.5, MUTED);
            const note = l.note ? wrap(l.note, COLS[1].w - 4) : [];
            const h = Math.max(8.5, 4 + item.length * LINE + note.length * NOTE_LINE);
            if (y + h > BOTTOM) {
                doc.addPage();
                y = M;
                font('normal', 8.5, MUTED);
                const again = wrap('Buy list · ' + model.supplier + ' · ' + model.date + ' (continued)', W - 2 * M);
                put(again[0], M, y);
                y += 4;
                head();
            }
            grid(h);
            font('normal', 9.5, INK);
            put(String(i + 1), textX(COLS[0]), y + 5.4);
            item.forEach((t, n) => put(t, textX(COLS[1]), y + 5.4 + n * LINE));
            put(l.qty, textX(COLS[2]), y + 5.4, 'right');
            put(l.unit, textX(COLS[3]), y + 5.4);
            font('normal', 8.5, MUTED);
            note.forEach((t, n) => put(t, textX(COLS[1]), y + 5.4 + item.length * LINE + n * NOTE_LINE));
            y += h;
        });

        // ── Footers, once the number of pages is known ───────────────
        const pages = doc.getNumberOfPages();
        for (let p = 1; p <= pages; p++) {
            doc.setPage(p);
            font('normal', 8, MUTED);
            put(FOOTER, M, FOOT_Y);
            put('Page ' + p + ' of ' + pages, W - M, FOOT_Y, 'right');
        }
        return doc;
    }

    // A load that never answers ends too, so the button never stays on "Preparing…".
    function within(p, ms) {
        let timer;
        return Promise.race([
            Promise.resolve(p).finally(() => clearTimeout(timer)),
            new Promise((ok, no) => { timer = setTimeout(() => no(new Error('TIMEOUT')), ms); }),
        ]);
    }

    // Builds the PDF and saves it on this computer. Throws PDF_LIBRARY when the
    // PDF library can't be loaded; a missing logo never stops it.
    async function download(model) {
        let JsPDF, logo = null;
        try {
            JsPDF = await within(root._dacsEnsureJsPDF(), 30000);
        } catch (e) { throw new Error('PDF_LIBRARY'); }
        try {
            logo = await within(root._dacsImgDataUrl(root.location.origin + '/assets/images/DACS-TRANSPARENT.png'), 8000);
        } catch (e) { logo = null; }
        build(JsPDF, model, logo).save(model.fileName);
    }

    root.MaterialsQuotationPdf = { build, download, pdfText };
})(typeof window !== 'undefined' ? window : globalThis);
