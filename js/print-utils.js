// ════════════════════════════════════════════════════════════════════
// GLOBAL: normalize EVERY printed document — A4 portrait, uniform margins,
// full colour.
// All print/PDF outputs in the app open a blank popup via window.open() and
// write their own HTML. We wrap window.open once here (this file loads on every
// page) so any such popup gets the shared @media print rules injected — no need
// to touch each of the ~10 print generators.
//
// Printing is IN COLOUR. There used to be a `filter:grayscale(100%)` here that
// desaturated every document; it was removed on request. Do not reintroduce it —
// `print-color-adjust:exact` below is what makes background fills, brand green
// and status colours actually reach the paper instead of being dropped by the
// browser's ink-saving default.
(function () {
    if (window.__dacsBwPrintPatched) return;
    window.__dacsBwPrintPatched = true;

    const BW_STYLE_ID = 'dacs-bw-print-style';
    // One global print stylesheet injected into EVERY print popup, so all PDFs come
    // out consistently positioned/presentable, with their colours intact, without
    // editing each of the ~20 document generators. Uses !important so it layers
    // over their own CSS.
    const BW_TAG =
        '<style id="' + BW_STYLE_ID + '">' +
        '@media print{' +
          // Print colours as authored — no grayscale filter, no ink-saving drop-out.
          'html{-webkit-filter:none!important;filter:none!important;}' +
          '*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important;box-shadow:none!important;}' +
          // A4 with comfortable, uniform margins so nothing is jammed to the edge.
          '@page{size:A4 portrait;margin:14mm 12mm;}' +
          'html,body{background:#fff!important;margin:0!important;padding:0!important;}' +
          // Common page/sheet wrappers: center, cap width, drop screen chrome.
          'body>.page,body>.sheet,body>.doc,body>.invoice,body>.a4,.print-page{' +
            'margin:0 auto!important;box-shadow:none!important;border:none!important;' +
            'border-radius:0!important;max-width:186mm!important;width:100%!important;}' +
          // Don't slice rows, cards, or signature blocks across pages.
          'tr,.sig-row,.sig-block,.pay-box,.totals-wrap,.cm-bd-box,.card,.box{break-inside:avoid;page-break-inside:avoid;}' +
          'thead{display:table-header-group;}' +          // repeat table headers per page
          'tfoot{display:table-footer-group;}' +
          '.noprint,.no-print{display:none!important;}' +
        '}' +
        '</style>';

    // Inject the grayscale <style> into any markup that lacks it. Prefer inside
    // <head>; fall back to prepending so it always applies.
    function withBw(markup) {
        const s = String(markup == null ? '' : markup);
        if (s.indexOf(BW_STYLE_ID) !== -1) return s;
        if (/<\/head>/i.test(s)) return s.replace(/<\/head>/i, BW_TAG + '</head>');
        if (/<head[^>]*>/i.test(s)) return s.replace(/(<head[^>]*>)/i, '$1' + BW_TAG);
        // No <head> in this chunk — only prepend if it looks like the doc start.
        if (/^\s*(<!doctype|<html)/i.test(s)) return BW_TAG + s;
        return s;
    }

    function injectStyleEl(win) {
        try {
            const doc = win.document;
            if (!doc || doc.getElementById(BW_STYLE_ID)) return;
            const head = doc.head || doc.getElementsByTagName('head')[0] || doc.documentElement;
            if (!head) return;
            const style = doc.createElement('style');
            style.id = BW_STYLE_ID;
            style.textContent = BW_TAG.replace(/^<style[^>]*>/, '').replace(/<\/style>$/, '');
            head.appendChild(style);
        } catch (e) { /* ignore */ }
    }

    const _open = window.open.bind(window);
    window.open = function (url, name, features) {
        const win = _open(url, name, features);
        if (win && (!url || url === '' || url === 'about:blank')) {
            try {
                // Patch this popup's write/writeln so the grayscale rule is baked
                // into whatever HTML the generator writes (guaranteed before print).
                const d = win.document;
                if (d && !d.__dacsBwWrap) {
                    d.__dacsBwWrap = true;
                    const _w = d.write.bind(d), _wl = d.writeln.bind(d);
                    d.write   = function (m) { return _w(withBw(m)); };
                    d.writeln = function (m) { return _wl(withBw(m)); };
                }
            } catch (e) { /* ignore */ }
            // Belt-and-suspenders for popups that set innerHTML/srcdoc instead.
            setTimeout(() => injectStyleEl(win), 60);
            setTimeout(() => injectStyleEl(win), 300);
        }
        return win;
    };
})();

/**
 * Standardized print header for all DAC's admin documents.
 *
 * @param {string} [docTitle]    – Document type label  (e.g. "Weekly Billing Report")
 * @param {string} [docSubtitle] – Secondary descriptor (e.g. "Generated: May 5, 2026")
 * @returns {string} Inline-styled HTML string ready to embed in any print window.
 */
window.dacsPrintHeader = function(docTitle, docSubtitle) {
    const logoUrl = window.location.origin + '/assets/images/DACS-TRANSPARENT.png';
    const rightCol = docTitle
        ? `<div style="text-align:right;flex-shrink:0;min-width:160px;">
    <div style="font-size:13px;font-weight:700;color:#1a5c3a;text-transform:uppercase;letter-spacing:0.05em;">${docTitle}</div>
    ${docSubtitle ? `<div style="font-size:11px;color:#9ca3af;margin-top:4px;line-height:1.5;">${docSubtitle}</div>` : ''}
  </div>`
        : '';
    return `<div style="display:flex;align-items:center;gap:18px;padding-bottom:14px;border-bottom:3px solid #1a5c3a;margin-bottom:22px;">
  <img src="${logoUrl}" alt="DAC's Logo" style="height:64px;width:auto;object-fit:contain;flex-shrink:0;" onerror="this.style.display='none'">
  <div style="flex:1;">
    <div style="font-size:16px;font-weight:800;color:#1a1a2e;letter-spacing:0.06em;text-transform:uppercase;">DAC'S BUILDING DESIGN SERVICES</div>
    <div style="font-size:11px;color:#6b7280;margin-top:3px;">Professional Building Design &amp; Construction Management</div>
  </div>
  ${rightCol}
</div>`;
};

/**
 * Project Control — "Print Summary" on the folder overview.
 *
 * Prints what Project Control actually tracks: the contract, the three cost
 * modules and the profit line. It deliberately does NOT print billing periods —
 * the old document was built from them and read as empty on jobs that don't use
 * billing.
 *
 * This function does no money maths. Every figure is computed by the portal
 * (_projSpent / _projMargin in portal-app.compiled.js) and passed in already
 * settled, so the printed page can never disagree with the screen.
 *
 * d = {
 *   name, code, location, printedAt,
 *   contract, labor, material, overhead, spent,
 *   laborDirect, laborLiability,            // Labor breakdown
 *   materialCount, docsAttached, docsExpected,
 *   overheadIndirect, overheadExpenses,     // Overhead breakdown
 *   earned, profit, marginPct, isForecast, completePct,
 *   allocated, coverCost, periodCount, additionalWorks,
 *   allocationSummary // owner-only, precomputed budgets, profit, variance and counts
 * }
 */
window.dacsPrintProjectCostSummary = function (d) {
    if (window.currentUserRole === 'staff') return;
    const peso = (n) => (Number(n) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const esc  = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const num  = (v) => Number(v) || 0;

    const contract = num(d.contract);
    const spent    = num(d.spent);

    // Share of contract — the same basis as the on-screen formula chip.
    const share = (v) => contract > 0 ? (num(v) / contract * 100).toFixed(1) + '%' : '—';
    // Share of the money actually spent — drives each module's bar and pill.
    const mix   = (v) => spent > 0 ? num(v) / spent * 100 : 0;

    // Profit is labelled exactly as on screen (js/project-finance.js, spec
    // 2026-11-14 §3.2): Earned − Spent is a BOQ-based ESTIMATE, the headline only
    // while the BOQ is approved and current; otherwise "Profit not confirmed".
    // Recognized Project Profit is Unavailable. Under a date filter the
    // cumulative figures print as "All Time only", like the screen.
    const fin = d.finance || null;
    const pv = fin ? fin.profit : null;
    const L = window.PF_LABELS || {};
    const centsTxt = (c) => c == null ? (L.allTimeOnly || 'All Time only') : (c < 0 ? '-' : '') + '₱' + peso(Math.abs(c) / 100);
    const hl = pv ? pv.headline : { kind: 'notConfirmed', label: 'Profit not confirmed', cents: null, reasons: ['Profit figures unavailable'] };
    const boq = pv ? pv.boq : null;
    const basis = boq ? boq.basis : null;
    const pctTxt = (p) => typeof window.pfPct === 'function' ? window.pfPct(p) : (p == null ? '—' : num(p).toFixed(2) + '%');
    const logo      = window.location.origin + '/assets/images/DACS-TRANSPARENT.png';
    // Date the project was started, when the folder carries one.
    const started   = d.startedAt || d.dateStarted || d.startDate || '';

    // ── A headline figure in the "Where does the money stand?" grid ──
    const big = (label, value, sub, color) =>
        '<div style="padding-bottom:12px;border-bottom:1px solid #e3e6ea">'
        + '<div class="k">' + label + '</div>'
        + '<div style="font-size:27px;font-weight:700;margin-top:7px;font-variant-numeric:tabular-nums;letter-spacing:-0.015em;' + (color ? 'color:' + color : '') + '">' + value + '</div>'
        + '<div style="font-size:10.5px;color:#8a919c;margin-top:4px">' + sub + '</div>'
        + '</div>';

    // ── One spending row: share pill, name, proportional bar, amount ──
    const spendRow = (label, sub, amount, color, detail, last) => {
        const pct = mix(amount);
        return '<div style="display:grid;grid-template-columns:190px 1fr 140px;align-items:center;gap:18px;padding:14px 0;'
            + (last ? 'border-bottom:1.5px solid #14181f' : 'border-bottom:1px solid #eceef1') + '">'
            + '<div style="display:flex;align-items:center;gap:10px">'
            +   '<div><div style="font-size:12.5px;font-weight:700">' + label + '</div>'
            +     '<div style="font-size:9.5px;color:#8a919c;margin-top:2px">' + sub + '</div></div>'
            +   '<span class="sw" style="flex:none;margin-left:auto;display:inline-flex;align-items:center;justify-content:center;min-width:46px;padding:4px 8px;border-radius:9px;background:' + color + ';color:#fff;font-size:12px;font-weight:700;font-variant-numeric:tabular-nums">' + pct.toFixed(1) + '%</span>'
            + '</div>'
            + '<div style="display:flex;flex-direction:column;gap:5px">'
            +   '<div style="height:12px;background:#eceef1"><div class="sw" style="width:' + pct.toFixed(1) + '%;height:12px;background:' + color + '"></div></div>'
            +   '<div style="font-size:10.5px;color:#5b636f">' + detail + '</div>'
            + '</div>'
            + '<div style="text-align:right;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums">₱' + peso(amount) + '</div>'
            + '</div>';
    };

    const metaField = (label, value) =>
        '<div><div style="font-size:8.5px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#a4abb4">' + label + '</div>'
        + '<div style="font-size:11.5px;font-weight:600;margin-top:3px">' + value + '</div></div>';

    const headHtml =
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:24px">'
        + '<div style="display:flex;flex-direction:column;gap:18px">'
        +   '<div style="display:flex;align-items:center;gap:11px">'
        +     '<img src="' + logo + '" alt="DAC&#39;s" style="height:38px;width:auto;object-fit:contain">'
        +     '<div style="font-size:10px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#5b636f">DAC&#39;s Building Design Services</div>'
        +   '</div>'
        +   '<div style="display:flex;flex-direction:column;gap:6px">'
        +     '<div style="font-size:30px;font-weight:700;letter-spacing:-0.015em;line-height:1.05">' + esc(d.name || '') + '</div>'
        +     '<div style="font-size:11px;color:#6b7280">Project cost summary'
        +       (d.code ? ' · ' + esc(d.code) : '') + (d.location ? ' · ' + esc(d.location) : '') + '</div>'
        +   '</div>'
        + '</div>'
        + '<div style="display:flex;flex-direction:column;gap:9px;align-items:flex-end;text-align:right;padding-top:2px">'
        +   (started ? metaField('Project started', esc(started)) : '')
        +   metaField('Printed', esc(d.printedAt || ''))
        + '</div>'
        + '</div>'
        + '<div class="sw" style="height:3px;background:#14181f;margin-top:20px"></div>';

    const isLoss = hl.kind === 'boq' && hl.cents < 0;
    const accent = hl.kind !== 'boq' ? '#4b5563' : isLoss ? '#991b1b' : '#1a5c3a';
    const headSub = hl.kind === 'boq'
        ? num(basis.completePct).toFixed(1) + '% complete · ' + basis.savedText
        : (hl.reasons || []).join(' · ');
    const clc = pv ? pv.contractLessCost : null;
    const standHtml =
        '<div style="display:flex;flex-direction:column;gap:14px;margin-top:22px">'
        + (d.periodLabel && d.periodLabel !== 'All Time'
            ? '<div style="font-size:11px;color:#5b636f">Costs: ' + esc(d.periodLabel) + ' · cumulative figures print as All Time only</div>' : '')
        + '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:14px 40px">'
        +   big('Total contract', '₱' + peso(contract), 'Approved contract value')
        +   big('Fund spent', '₱' + peso(spent), share(spent) + ' of the contract')
        +   big(esc(hl.label), hl.cents == null ? '—' : centsTxt(hl.cents), esc(headSub), accent)
        +   (hl.kind === 'boq'
              ? big('That is a margin of', pctTxt(boq.marginPct), 'Of BOQ-earned revenue', accent)
              : big(esc(clc ? clc.label : 'Contract value minus costs'), clc ? centsTxt(clc.cents) : '—', 'What is left of the contract after cost so far — not profit'))
        + '</div></div>';

    // Every profit figure, each named for what it is — the screen's breakdown.
    // When the estimate IS the headline it is not repeated here (printed once).
    const figRows = pv ? [
        hl.kind === 'boq' ? null : [boq.label, !boq.available ? (L.noBoqProgress || 'No BOQ progress recorded') : centsTxt(boq.profitCents),
            boq.available ? [num(basis.completePct).toFixed(1) + '% complete', basis.savedText]
                .concat(boq.marginPct != null ? [pctTxt(boq.marginPct) + ' of BOQ-earned revenue'] : [])
                .concat(basis.badges.map(b => '⚠ ' + b)).join(' · ') : ''],
        pv.projected ? [pv.projected.label, pv.projected.text, ''] : null,
        [pv.recognized.label, pv.recognized.text, pv.recognized.note],
        [pv.contractLessCost.label, centsTxt(pv.contractLessCost.cents), 'What is left of the contract after cost so far — not profit']
    ].filter(Boolean) : [];
    const figuresHtml = figRows.length ? '<section style="margin-top:20px;break-inside:avoid">'
        + '<h2 class="q">Profit figures</h2>'
        + '<table style="width:100%;border-collapse:collapse;font-size:11px;margin-top:8px"><tbody>'
        + figRows.map(([label, value, note]) => '<tr><th scope="row" style="text-align:left;padding:4px 0;font-weight:500;vertical-align:top">' + esc(label)
            + (note ? '<div style="font-size:9.5px;color:#6b7280;font-weight:400">' + esc(note) + '</div>' : '')
            + '</th><td style="text-align:right;vertical-align:top;font-variant-numeric:tabular-nums">' + esc(value) + '</td></tr>').join('')
        + '</tbody></table>'
        + (boq && boq.available && !basis.isUndated ? '<p style="font-size:9.5px;color:#6b7280;margin-top:6px">' + esc(L.boqSaveNote || '') + '</p>' : '')
        + '</section>' : '';

    const spendHtml =
        '<div style="display:flex;flex-direction:column;gap:12px;margin-top:24px">'
        + '<div class="q">What was the money spent on?</div>'
        + '<div style="display:flex;flex-direction:column">'
        +   spendRow('Labor', 'Wages on site', d.labor, '#1a5c3a',
                'direct ' + peso(d.laborDirect) + ' · liability ' + peso(d.laborLiability), false)
        +   spendRow('Materials', 'Purchases with documents', d.material, '#5f7a6c',
                (d.materialCount || 0) + ' transactions · ' + (d.docsAttached || 0) + ' of ' + (d.docsExpected || 0) + ' files attached', false)
        +   spendRow('Overhead', 'Support &amp; site running costs', d.overhead, '#8d97a2',
                'indirect ' + peso(d.overheadIndirect) + ' · operating ' + peso(d.overheadExpenses), true)
        +   '<div class="sw" style="display:grid;grid-template-columns:190px 1fr 140px;align-items:center;gap:18px;padding:13px 14px;margin:0 -14px;background:#e2f3ff">'
        +     '<div style="font-size:14px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase">Total spent</div>'
        +     '<div style="font-size:11.5px;color:#3c434e">' + share(spent) + ' of the contract value</div>'
        +     '<div style="text-align:right;font-size:19px;font-weight:700;font-variant-numeric:tabular-nums">₱' + peso(spent) + '</div>'
        +   '</div>'
        + '</div></div>';

    const allocation = window.currentUserRole === 'owner' ? d.allocationSummary : null;
    // The estimate row reads from the same finance view as the screen; the
    // reserve variance prints only against a CURRENT estimate on All Time.
    const allTime = !fin || fin.allTime !== false;
    const current = allocation && allocation.profitBasis === 'current';
    const estimateLbl = (L.boqEstimate || 'BOQ-based profit estimate')
        + (boq && boq.available && !basis.current ? ' (' + basis.badges.join(' · ') + ')' : '');
    const estimateVal = !boq || !boq.available ? (L.noBoqProgress || 'No BOQ progress recorded') : centsTxt(boq.profitCents);
    const rem = fin ? fin.remaining : null;
    const missing = rem ? rem.missing : 0;
    const allocationRows = allocation ? [
        ['Direct Budget', allocation.directBudget],
        ['Indirect Budget', allocation.indirectBudget],
        ['Target Margin Reserve', allocation.targetMarginReserve],
        ['Unallocated Indirect Cost', allocation.unallocatedIndirect],
        [estimateLbl, estimateVal]
    ] : [];
    if (allocation && current && allTime && allocation.configuredCount) allocationRows.push(['Target Variance', allocation.targetMarginVariance]);
    if (allocation) {
        allocationRows.push([L.operatingRemaining || 'Operating allocation remaining', !rem ? (L.unavailable || 'Unavailable')
            : !allTime ? (L.allTimeOnly || 'All Time only')
            : rem.incomplete ? (L.incomplete || 'Incomplete') + ' — ' + missing + ' billing period' + (missing === 1 ? ' has' : 's have') + ' no allocation'
            : centsTxt(rem.operatingCents)]);
        allocationRows.push([L.totalRemaining || 'Total Allocation Remaining',
            !rem ? (L.unavailable || 'Unavailable') : centsTxt(rem.totalCents)]);
    }
    const allocationHtml = allocation ? '<section style="margin-top:20px;break-inside:avoid">'
        + '<h2 class="q">Billing Allocations</h2>'
        + '<table style="width:100%;border-collapse:collapse;font-size:11px;margin-top:8px"><caption style="text-align:left;font-size:10px;margin-bottom:6px">Target Margin Reserve: planning only</caption><tbody>'
        + allocationRows.map(([label, value]) => '<tr><th scope="row" style="text-align:left;padding:4px 0;font-weight:500">' + esc(label) + '</th><td style="text-align:right;font-variant-numeric:tabular-nums">'
            + (typeof value === 'number' ? '&#8369; ' + peso(value) : esc(value)) + '</td></tr>').join('')
        + '</tbody></table>'
        + (allocation.legacyCount ? '<p style="font-size:10px;margin-top:6px">Allocation not configured: ' + esc(allocation.legacyCount) + ' billing period(s)</p>' : '')
        + '</section>' : '';

    const signHtml =
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:56px;margin-top:26px">'
        + '<div><div style="height:26px;border-bottom:1px solid #14181f"></div>'
        +   '<div style="font-size:8.5px;letter-spacing:0.12em;text-transform:uppercase;color:#8a919c;margin-top:6px">Prepared by — Signature over printed name</div></div>'
        + '<div><div style="height:26px;border-bottom:1px solid #14181f"></div>'
        +   '<div style="font-size:8.5px;letter-spacing:0.12em;text-transform:uppercase;color:#8a919c;margin-top:6px">Reviewed by — Authorized representative</div></div>'
        + '</div>';

    const footHtml =
        '<div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:20px;padding-top:10px;border-top:1px solid #d9dce1">'
        + '<div style="font-size:8.5px;color:#9aa1ab">Official project cost summary generated by the DAC&#39;s Admin System · Confidential, internal use only</div>'
        + '<div style="font-size:9.5px;font-weight:700;color:#1a5c3a">DAC&#39;s Building Design Services</div>'
        + '</div>';

    const css = [
        '* { margin:0; padding:0; box-sizing:border-box; }',
        'body { font-family:"Helvetica Neue",Helvetica,Arial,sans-serif; background:#eceef0; color:#14181f; }',
        '.sheet { width:210mm; min-height:297mm; margin:16px auto; background:#fff; box-shadow:0 3px 22px rgba(0,0,0,0.14); padding:13mm 13mm 8mm; display:flex; flex-direction:column; }',
        '.k { font-size:9px; font-weight:700; letter-spacing:0.14em; text-transform:uppercase; color:#8a919c; }',
        '.q { font-size:13.5px; font-weight:700; }',
        '@media print {',
        '  body { background:#fff; }',
        '  .sheet { margin:0; box-shadow:none; width:auto; min-height:0; }',
        '  .sw { -webkit-print-color-adjust:exact; print-color-adjust:exact; }',
        '  @page { size:A4; margin:0; }',
        '}'
    ].join('\n');

    const html = '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">'
        + '<title>Project Cost Summary — ' + esc(d.name || '') + '</title>'
        + '<style>' + css + '</style></head><body>'
        + '<div class="sheet">'
        +   headHtml + standHtml + figuresHtml + spendHtml + allocationHtml
        +   '<div style="flex:1"></div>'
        +   signHtml + footHtml
        + '</div>'
        + '<script>window.onload = () => { window.print(); window.onafterprint = () => window.close(); };<\/script>'
        + '</body></html>';

    const win = window.open('', '_blank', 'width=900,height=1000');
    if (!win) { alert('Pop-up blocked. Please allow pop-ups for this site.'); return; }
    win.document.write(html);
    win.document.close();
};

/**
 * ONE shared, formal letterhead-style AGREEMENT PDF used by every agreement /
 * terms-and-conditions document across the whole app, so they all look identical.
 * Opens a print window and auto-prints.
 *
 * opts = {
 *   title,            // e.g. "Project Partnership Agreement"
 *   subtitle,         // e.g. "Cost-Plus Terms & Conditions"
 *   ref,              // reference no. (optional)
 *   preamble,         // opening legal paragraph (HTML-safe text)
 *   parties,          // [{label, value}, ...] — the metadata grid
 *   sections,         // [{heading, body}, ...] — the T&C clauses
 *   signature,        // typed/printed name
 *   signatureImage,   // drawn signature image URL (optional)
 *   dateStr,          // formatted date/time signed
 *   signerLabel,      // e.g. "Client" or "Partner"
 *   ip,               // optional IP note
 *   footerNote,       // optional closing line
 * }
 */
// Build the agreement document HTML. Pass noPrint:true to omit the auto-print
// script — used to EMBED the document (iframe srcdoc) in the partner signing
// stepper instead of opening a print window.
window.dacsAgreementHtml = function(opts) {
    const o = opts || {};
    const esc = s => String(s == null ? '' : s)
        .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    const logo = window.location.origin + '/assets/images/DACS-TRANSPARENT.png';

    // (Uploaded-PDF agreements never reach this HTML builder — dacsAgreementPdf
    // routes them to dacsAgreementViewSigned: one native PDF tab containing the
    // agreement pages + the signature certificate as the last page.)
    const parties = (o.parties || []).map(p =>
        `<div><b>${esc(p.label)}:</b> ${esc(p.value)}</div>`).join('');
    const sections = (o.sections || []).map(s =>
        `<h2>${esc(s.heading)}</h2><div class="body">${esc(s.body)}</div>`).join('');
    const signerLabel = esc(o.signerLabel || 'Client');
    const html = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(o.title || 'Agreement') + '</title>'
      + '<style>'
      + '*{box-sizing:border-box;margin:0;padding:0}'
      + 'body{font-family:"Georgia","Times New Roman",serif;color:#20242e;background:#e9eaee;padding:26px;font-size:13px;line-height:1.75;}'
      + '.page{width:210mm;min-height:297mm;margin:0 auto;background:#fff;padding:30mm 26mm;box-shadow:0 4px 26px rgba(0,0,0,.14);position:relative;}'
      + '.wm{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;}'
      + '.wm img{width:360px;opacity:.05;}'
      + '.lh{display:flex;flex-direction:column;align-items:center;text-align:center;border-bottom:2.5px solid #0f5d3d;padding-bottom:16px;margin-bottom:24px;position:relative;}'
      + '.lh img{height:66px;margin-bottom:8px;}'
      + '.lh .co{font-size:19px;font-weight:700;letter-spacing:.3px;color:#111827;}'
      + '.lh .tag{font-size:10.5px;letter-spacing:3px;text-transform:uppercase;color:#0f5d3d;margin-top:2px;}'
      + '.title{text-align:center;font-size:20px;font-weight:700;letter-spacing:.5px;margin:6px 0 4px;}'
      + '.refline{text-align:center;font-size:11px;color:#6b7280;letter-spacing:1px;text-transform:uppercase;margin-bottom:26px;}'
      + '.preamble{margin-bottom:20px;text-align:justify;}'
      + '.parties{display:grid;grid-template-columns:1fr 1fr;gap:6px 30px;margin:0 0 22px;font-size:12.5px;border:1px solid #e5e7eb;border-radius:8px;padding:14px 18px;background:#fafbfc;}'
      + '.parties b{color:#374151;}'
      + 'h2{font-size:13.5px;font-weight:700;margin:20px 0 7px;color:#0f5d3d;text-transform:uppercase;letter-spacing:.6px;}'
      + '.body{white-space:pre-wrap;text-align:justify;color:#2b2f39;}'
      + '.exec{margin-top:26px;font-size:12.5px;color:#374151;}'
      + '.sign-block{margin-top:46px;display:grid;grid-template-columns:1fr 1fr;gap:56px;align-items:end;}'
      + '.sign-col{display:flex;flex-direction:column;justify-content:flex-end;min-height:104px;}'
      + '.sig-img{max-width:100%;max-height:66px;object-fit:contain;align-self:flex-start;margin-bottom:2px;}'
      + '.sig-line{border-bottom:1.4px solid #111;padding-bottom:5px;font-family:Georgia,serif;font-style:italic;font-size:21px;min-height:34px;}'
      + '.sig-lbl{font-size:10.5px;color:#6b7280;margin-top:7px;text-transform:uppercase;letter-spacing:1px;}'
      + '.foot{margin-top:40px;border-top:1px dashed #cfd3da;padding-top:12px;font-size:10.5px;color:#9aa0ab;text-align:center;}'
      + '.dl-bar{position:fixed;top:0;left:0;right:0;z-index:50;display:flex;gap:8px;justify-content:flex-end;align-items:center;flex-wrap:wrap;padding:10px 16px;background:#fff;border-bottom:1px solid #e5e7eb;box-shadow:0 2px 10px rgba(0,0,0,.06);}'
      + 'body.has-bar{padding-top:88px;}'
      + '.dl-btn{display:inline-flex;align-items:center;gap:7px;padding:11px 18px;border:none;border-radius:10px;background:#0f5d3d;color:#fff;font-family:Arial,sans-serif;font-size:13.5px;font-weight:700;cursor:pointer;box-shadow:0 4px 14px rgba(15,93,61,.35);}'
      + '.dl-btn.alt{background:#fff;color:#0f5d3d;border:1.5px solid #0f5d3d;box-shadow:none;}'
      + '@media print{body{background:#fff;padding:0!important;}.page{box-shadow:none;margin:0;width:auto;min-height:auto;padding:18mm 16mm;}.dl-bar{display:none!important;}}'
      + '</style></head><body' + (o.noPrint ? '' : ' class="has-bar"') + '>'
      + (o.noPrint ? '' :
          '<div class="dl-bar">'
        + (o.docLinkUrl ? '<button class="dl-btn alt" data-url="' + esc(o.docLinkUrl) + '" onclick="window.open(this.dataset.url,\'_blank\')">&#128196; Open Agreement PDF</button>' : '')
        + '<button class="dl-btn" onclick="try{window.opener._dacsAgrDl();}catch(e){window.print();}">&#11015;&#65039; Download PDF</button>'
        + '<button class="dl-btn alt" onclick="window.print()">&#128424; Print</button>'
        + '</div>')
      + '<div class="page">'
      + '<div class="wm"><img src="' + logo + '" onerror="this.style.display=\'none\'"></div>'
      + '<div class="lh"><img src="' + logo + '" onerror="this.style.display=\'none\'"><div class="co">DAC’s Building Design Services</div><div class="tag">Building Design &amp; Project Management</div></div>'
      + '<div class="title">' + esc(o.title || 'Agreement') + '</div>'
      + '<div class="refline">' + (o.ref ? 'Ref. ' + esc(o.ref) + ' &nbsp;·&nbsp; ' : '') + esc(o.subtitle || '') + '</div>'
      + (o.preamble ? '<div class="preamble">' + esc(o.preamble) + '</div>' : '')
      + (parties ? '<div class="parties">' + parties + '</div>' : '')
      + sections
      + '<div class="exec"><b>IN WITNESS WHEREOF,</b> the ' + signerLabel + ' has electronically signed this document on the date and time indicated below.</div>'
      + '<div class="sign-block"><div class="sign-col">' + (o.signatureImage ? '<img class="sig-img" src="' + esc(o.signatureImage) + '" alt="signature"/>' : '') + '<div class="sig-line">' + esc(o.signature || '') + '</div><div class="sig-lbl">' + signerLabel + ' — Signature over Printed Name</div></div>'
      + '<div class="sign-col"><img class="sig-img" src="' + window.location.origin + '/assets/images/dacs-signature.png" alt="" onerror="this.style.display=\'none\'" style="align-self:center;margin:0 auto 2px;"/><div class="sig-line"></div><div class="sig-lbl">DAC’s Building Design Services — Authorized Representative</div></div></div>'
      + '<div class="sign-block" style="margin-top:20px;"><div class="sign-col" style="min-height:auto;"><div class="sig-line">' + esc(o.dateStr || '') + '</div><div class="sig-lbl">Date &amp; Time Signed</div></div><div></div></div>'
      + '<div class="foot">' + (o.footerNote ? esc(o.footerNote) + ' ' : 'This document was electronically executed and is legally retained by DAC’s Building Design Services. ') + (o.ip ? 'Signed from IP ' + esc(o.ip) + '. ' : '') + 'A binding confirmation equivalent to a written signature.</div>'
      + '</div>'
      + '</body></html>';
    return html;
};

window.dacsAgreementPdf = function(opts) {
    // Uploaded-PDF agreements: show ONE native PDF tab (agreement + certificate
    // page) instead of a wrapper page — nothing custom to clutter the viewer.
    if (opts && opts.pdfEmbedUrl) return window.dacsAgreementViewSigned(opts);
    // Remember the document so the popup's "Download PDF" button can hand it
    // back to dacsAgreementDownloadPdf (a REAL file download via jsPDF — the
    // print dialog is unreliable for saving: it defaults to the last printer).
    window._dacsLastAgrOpts = opts;
    window._dacsAgrDl = function () { window.dacsAgreementDownloadPdf(window._dacsLastAgrOpts); };
    const html = window.dacsAgreementHtml(opts);
    const w = window.open('', '_blank', 'width=900,height=1160');
    if (!w) { alert('Please allow pop-ups to open the agreement.'); return; }
    w.document.write(html);
    w.document.close();
};

// Lazy-load pdf-lib (for merging the signed agreement PDF + certificate page).
function _dacsEnsurePdfLib() {
    return new Promise((resolve, reject) => {
        if (window.PDFLib && window.PDFLib.PDFDocument) return resolve(window.PDFLib);
        const s = document.createElement('script');
        s.src = 'https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js';
        s.onload = () => (window.PDFLib && window.PDFLib.PDFDocument) ? resolve(window.PDFLib) : reject(new Error('pdf-lib failed to initialise'));
        s.onerror = () => reject(new Error('Could not load the PDF merge library'));
        document.head.appendChild(s);
    });
}

// Lazy-load jsPDF (same CDN + pattern as boq-module.js).
function _dacsEnsureJsPDF() {
    return new Promise((resolve, reject) => {
        if (window.jspdf && window.jspdf.jsPDF) return resolve(window.jspdf.jsPDF);
        const s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
        s.onload = () => (window.jspdf && window.jspdf.jsPDF) ? resolve(window.jspdf.jsPDF) : reject(new Error('jsPDF failed to initialise'));
        s.onerror = () => reject(new Error('Could not load the PDF library (offline?)'));
        document.head.appendChild(s);
    });
}

// Best-effort image URL → dataURL (for the drawn signature / logo).
async function _dacsImgDataUrl(url) {
    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const blob = await res.blob();
        return await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = () => r(null); fr.readAsDataURL(blob); });
    } catch (_) { return null; }
}

// Build the letterhead document/certificate as a jsPDF doc (shared by the
// download and the signed-PDF viewer). Throws if the library can't load.
async function _dacsAgrCertDoc(o) {
    const jsPDF = await _dacsEnsureJsPDF();

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const W = 210, ML = 20, MR = 20, CW = W - ML - MR;   // content width 170mm
    const BOTTOM = 277;
    let y = 18;
    const guard = (need) => { if (y + (need || 0) > BOTTOM) { doc.addPage(); y = 18; } };
    const writeWrapped = (text, size, style, color, lineH, extraGapAfter) => {
        doc.setFont('times', style || 'normal'); doc.setFontSize(size);
        doc.setTextColor(color[0], color[1], color[2]);
        // honour explicit blank lines (pre-wrap bodies like Partnership §8)
        String(text || '').split('\n').forEach(par => {
            if (!par.trim()) { y += lineH * 0.7; return; }
            doc.splitTextToSize(par, CW).forEach(line => { guard(lineH); doc.text(line, ML, y); y += lineH; });
        });
        y += (extraGapAfter || 0);
    };

    // Letterhead: logo (best-effort) + company + tagline + green rule
    const logo = await _dacsImgDataUrl(window.location.origin + '/assets/images/DACS-TRANSPARENT.png');
    if (logo) { try { doc.addImage(logo, 'PNG', W / 2 - 11, y, 22, 22); y += 25; } catch (_) { y += 2; } }
    doc.setFont('times', 'bold'); doc.setFontSize(15); doc.setTextColor(17, 24, 39);
    doc.text('DAC’s Building Design Services', W / 2, y, { align: 'center' }); y += 5.5;
    doc.setFont('times', 'normal'); doc.setFontSize(8); doc.setTextColor(15, 93, 61);
    doc.text('B U I L D I N G   D E S I G N   &   P R O J E C T   M A N A G E M E N T', W / 2, y, { align: 'center' }); y += 4;
    doc.setDrawColor(15, 93, 61); doc.setLineWidth(0.8); doc.line(ML, y, W - MR, y); y += 9;

    // Title + ref line
    doc.setFont('times', 'bold'); doc.setFontSize(14); doc.setTextColor(17, 24, 39);
    doc.text(String(o.title || 'Agreement'), W / 2, y, { align: 'center' }); y += 6;
    const refline = (o.ref ? 'Ref. ' + o.ref + '   ·   ' : '') + (o.subtitle || '');
    if (refline.trim()) { doc.setFont('times', 'normal'); doc.setFontSize(8.5); doc.setTextColor(107, 114, 128); doc.text(refline.toUpperCase(), W / 2, y, { align: 'center' }); }
    y += 9;

    if (o.preamble) writeWrapped(o.preamble, 10, 'normal', [32, 36, 46], 4.6, 3);

    // Parties box (two columns)
    const parties = o.parties || [];
    if (parties.length) {
        const rows = Math.ceil(parties.length / 2);
        const boxH = rows * 5.6 + 7;
        guard(boxH + 4);
        doc.setDrawColor(229, 231, 235); doc.setFillColor(250, 251, 252); doc.setLineWidth(0.3);
        doc.roundedRect(ML, y, CW, boxH, 2, 2, 'FD');
        doc.setFontSize(9.5);
        parties.forEach((p2, i) => {
            const col = i % 2, row = Math.floor(i / 2);
            const px = ML + 5 + col * (CW / 2), py = y + 6.5 + row * 5.6;
            doc.setFont('times', 'bold'); doc.setTextColor(55, 65, 81);
            const lbl = String(p2.label || '') + ': ';
            doc.text(lbl, px, py);
            doc.setFont('times', 'normal'); doc.setTextColor(32, 36, 46);
            doc.text(String(p2.value || ''), px + doc.getTextWidth(lbl) + 1, py);
        });
        y += boxH + 7;
    }

    // Sections
    (o.sections || []).forEach(s => {
        guard(16);   // keep heading with at least a couple of body lines
        doc.setFont('times', 'bold'); doc.setFontSize(10.5); doc.setTextColor(15, 93, 61);
        doc.text(String(s.heading || '').toUpperCase(), ML, y); y += 5.2;
        writeWrapped(s.body, 10, 'normal', [43, 47, 57], 4.6, 4);
    });

    // Execution + signature block
    guard(52);
    y += 3;
    const signerLabel = String(o.signerLabel || 'Client');
    writeWrapped('IN WITNESS WHEREOF, the ' + signerLabel + ' has electronically signed this document on the date and time indicated below.', 9.5, 'normal', [55, 65, 81], 4.4, 8);
    guard(58);
    const colW = (CW - 16) / 2, x1 = ML, x2 = ML + colW + 16;
    let sigY = y + 22;
    if (o.signatureImage) {
        const sig = await _dacsImgDataUrl(o.signatureImage);
        if (sig) { try { doc.addImage(sig, 'PNG', x1, sigY - 20, 46, 17); } catch (_) {} }
    }
    // Company countersignature (assets/images/dacs-signature.png; skipped if
    // absent) — centered over the company column's line.
    const compSig = await _dacsImgDataUrl(window.location.origin + '/assets/images/dacs-signature.png');
    if (compSig) { try { doc.addImage(compSig, 'PNG', x2 + (colW - 34) / 2, sigY - 16, 34, 13); } catch (_) {} }
    doc.setFont('times', 'italic'); doc.setFontSize(13); doc.setTextColor(17, 24, 39);
    doc.text(String(o.signature || ''), x1, sigY - 1);
    doc.setDrawColor(17, 17, 17); doc.setLineWidth(0.4);
    doc.line(x1, sigY + 1, x1 + colW, sigY + 1); doc.line(x2, sigY + 1, x2 + colW, sigY + 1);
    doc.setFont('times', 'normal'); doc.setFontSize(7.5); doc.setTextColor(107, 114, 128);
    doc.text(signerLabel.toUpperCase() + ' — SIGNATURE OVER PRINTED NAME', x1, sigY + 5.5);
    doc.text('DAC’S BUILDING DESIGN SERVICES — AUTHORIZED REPRESENTATIVE', x2, sigY + 5.5);
    // Date line on its own row below the two signatures
    let dateY = sigY + 20;
    doc.setFont('times', 'italic'); doc.setFontSize(13); doc.setTextColor(17, 24, 39);
    doc.text(String(o.dateStr || ''), x1, dateY - 1);
    doc.setDrawColor(17, 17, 17); doc.line(x1, dateY + 1, x1 + colW, dateY + 1);
    doc.setFont('times', 'normal'); doc.setFontSize(7.5); doc.setTextColor(107, 114, 128);
    doc.text('DATE & TIME SIGNED', x1, dateY + 5.5);
    y = dateY + 12;

    // Footer note
    guard(12);
    doc.setDrawColor(207, 211, 218); doc.setLineDashPattern([1.2, 1.2], 0); doc.line(ML, y, W - MR, y); doc.setLineDashPattern([], 0);
    y += 4.5;
    const foot = (o.footerNote ? o.footerNote + ' ' : 'This document was electronically executed and is legally retained by DAC’s Building Design Services. ')
        + (o.ip ? 'Signed from IP ' + o.ip + '. ' : '') + 'A binding confirmation equivalent to a written signature.';
    doc.setFontSize(7.5);
    doc.splitTextToSize(foot, CW).forEach(line => { doc.text(line, W / 2, y, { align: 'center' }); y += 3.6; });

    const fname = (String(o.title || 'Agreement') + (o.signature ? ' - ' + o.signature : '') + '.pdf').replace(/[\\/:*?"<>|]+/g, '');
    return { doc, fname };
}

// Lazy-load Mozilla pdf.js (to READ text positions inside the uploaded PDF —
// pdf-lib can only draw, it cannot find where the signature lines are).
function _dacsEnsurePdfJs() {
    return new Promise((resolve, reject) => {
        if (window.pdfjsLib) return resolve(window.pdfjsLib);
        const s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
        s.onload = () => {
            if (!window.pdfjsLib) return reject(new Error('pdf.js failed to initialise'));
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
            resolve(window.pdfjsLib);
        };
        s.onerror = () => reject(new Error('Could not load the PDF text reader'));
        document.head.appendChild(s);
    });
}

// ── Worker Agreement (pakyaw) PDF stamping ─────────────────────────────────
// The admin uploads the Employee Policy Manual PDF whose "Detalye ng Pakyaw
// Labor Contract" page has blank lines for: Contract Ref No., Project, Worker,
// Scope of Work, Pay Type, Agreed Contract Amount — plus a worker-signature
// line ("Pirma ng Manggagawa…") and per-policy lines ("Pirma ng Empleyado…").
// This fills those lines from the contract record (anchor-text positioning),
// and — when the worker signed digitally — stamps the signature + date on
// EVERY signature line of the manual.
// Fill the pakyaw contract page when the template is a real fillable PDF —
// named AcroForm fields (contract_ref_no, project, worker, pay_type,
// scope_of_work_1..3, contract_amount, downpayment_amount/date/mode,
// worker_name, date). Returns false when
// the template has no such form, so the caller can fall back to text stamping.
// The values are FLATTENED into the page: a printed contract must not stay
// editable, and flattened text renders in every viewer and on paper.
function _dacsFillWorkerForm(pdf, d, font) {
    let form, fields;
    try { form = pdf.getForm(); fields = form.getFields(); } catch (_) { return false; }
    if (!fields || !fields.length) return false;

    const names = new Set();
    fields.forEach(f => { try { names.add(f.getName()); } catch (_) {} });
    // Only OUR form — never touch an unrelated PDF that happens to have fields.
    if (!names.has('worker') && !names.has('contract_ref_no')) return false;

    const set = (name, value) => {
        if (!value || !names.has(name)) return;
        try { form.getTextField(name).setText(String(value)); } catch (_) {}
    };
    set('contract_ref_no', d.ref);
    set('project',         d.project);
    set('worker',          d.worker);
    set('pay_type',        d.payType);
    set('contract_amount', d.amount);
    // Page 4 — "10% DOWNPAYMENT / UNANG BAYAD": halaga, petsa, paraan of the
    // worker's FIRST recorded payment (lcFirstPayment / _pmFirstPayment). The
    // heading's "10%" is fixed text in the uploaded PDF and the first payment
    // is whatever was actually paid, so the two can disagree — the owner's
    // call. Blank values are skipped by `set`, leaving the line to be filled in
    // by hand, which is what happens when nothing has been paid yet.
    //
    // The exact field names differ between template revisions, so each value is
    // tried under its canonical name AND by suffix — the same trick
    // orientation_date uses below, so a template that calls the box
    // `dp_amount` or `unang_bayad_halaga` still fills.
    const setBySuffix = (re, value) => {
        if (!value) return;
        names.forEach(n => { if (re.test(n)) set(n, value); });
    };
    set('downpayment_amount', d.dpAmount);
    set('downpayment_date',   d.dpDate);
    set('downpayment_mode',   d.dpMode);
    setBySuffix(/(?:down_?payment|unang_?bayad|dp)_?(?:amount|halaga)$/i, d.dpAmount);
    setBySuffix(/(?:down_?payment|unang_?bayad|dp)_?(?:date|petsa)$/i,    d.dpDate);
    setBySuffix(/(?:down_?payment|unang_?bayad|dp)_?(?:mode|paraan)$/i,   d.dpMode);
    // Page 13 acknowledgement block.
    set('ack_employee_name',   d.worker);
    set('ack_project_branch',  d.project);
    set('ack_position_trade',  d.trade);
    // Orientation date — the contract's own date, or today (resolved by the
    // caller). Matched by suffix too, so a template that names it
    // `orientation_date` instead of `ack_orientation_date` still fills.
    if (d.orientationDate) {
        names.forEach(n => { if (/orientation_date$/i.test(n)) set(n, d.orientationDate); });
    }

    // The worker signs EVERY policy page over their printed name, so fill every
    // sign-off line the manual has: p03_printed_name, p05..p11_printed_name,
    // ack_printed_name — and `worker_name` from the first fillable revision.
    // Matching by suffix means pages added later fill themselves.
    names.forEach(n => { if (/_printed_name$/.test(n)) set(n, d.printedName); });
    set('worker_name', d.printedName);

    // ── The cover page (page 1) ──
    // cover_project / cover_effective_date sat blank because nothing ever wrote
    // them. The project is the same one the details page states; the effective
    // date is the day the manual is handed over, i.e. the day it is printed.
    set('cover_project',        d.project);
    set('cover_effective_date', d.printDate);

    // ── Every "PETSA" over a signature line ──
    // Owner's call (2026-09-05): these print with TODAY's date rather than being
    // dated by hand. That REVERSES the earlier rule — the manual has 12 of these
    // (p03_date…p12_date, ack_date), all reading "PETSA" under a signature, and
    // hand-dating twelve lines per worker was the thing being fixed.
    //
    // Know what this asserts: a printed date next to an unsigned line states
    // when the document was signed. Print today, sign Thursday, and the paper
    // says today. To go back to hand-dating any subset, narrow this one regex —
    // every date field is matched here and nowhere else.
    if (d.printDate) {
        names.forEach(n => { if (/^(?:p\d{2}|ack)_date$/i.test(n)) set(n, d.printDate); });
    }

    // Left blank ON PURPOSE:
    //   grace_period_minutes, official_tools — company policy blanks, not
    //     contract data; nothing in a labor contract supplies them.
    // ack_position_trade comes from labor_contracts.trade (migration 0039) —
    // it stays blank only when the contract itself has no trade recorded.
    // ack_orientation_date is filled above from the contract's own orientation
    // date, which is a different thing from the signature dates handled here.

    // Scope of work flows across the three lines the form provides.
    const scopeNames = ['scope_of_work_1', 'scope_of_work_2', 'scope_of_work_3'].filter(n => names.has(n));
    if (d.scope && scopeNames.length) {
        const size = 10;
        const widths = scopeNames.map(n => {
            try {
                const r = form.getTextField(n).acroField.getWidgets()[0].getRectangle();
                return Math.max(40, r.width - 8);
            } catch (_) { return 420; }
        });
        const parts = new Array(scopeNames.length).fill('');
        let slot = 0;
        String(d.scope).split(/\s+/).forEach(word => {
            if (slot >= parts.length) { parts[parts.length - 1] += ' ' + word; return; }   // overflow: keep it on the last line
            const t = parts[slot] ? parts[slot] + ' ' + word : word;
            if (font.widthOfTextAtSize(t, size) > widths[slot] && parts[slot]) { slot++; if (slot < parts.length) parts[slot] = word; else parts[parts.length - 1] += ' ' + word; }
            else parts[slot] = t;
        });
        scopeNames.forEach((n, i) => { if (parts[i]) { try { form.getTextField(n).setText(parts[i]); } catch (_) {} } });
    }

    try { form.flatten(); }
    catch (e) {
        // Flattening can fail if a field's appearance can't be regenerated; the
        // values are still set, so leave them as live form fields rather than
        // losing them.
        try { console.warn('[worker-agreement] filled the form but could not flatten it:', e.message || e); } catch (_) {}
    }
    return true;
}

async function _dacsWorkerAgrStampBlob(pdfUrl, d) {
    const PDFLib = await _dacsEnsurePdfLib();
    // The storage bucket is private (migration 0027) — an unsigned fetch comes
    // back as a JSON error body, which then fails to parse as a PDF and drops
    // the whole print through to the "show the blank template" fallback. The
    // error path already signed; this one never did.
    const src = (typeof window.dacsMaybeSignUrl === 'function') ? await window.dacsMaybeSignUrl(pdfUrl) : pdfUrl;
    const resp = await fetch(src);
    if (!resp.ok) throw new Error('Could not download the agreement PDF (HTTP ' + resp.status + ')');
    const bytes = await resp.arrayBuffer();
    const pdf = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
    const pages = pdf.getPages();
    const font  = await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
    const fontB = await pdf.embedFont(PDFLib.StandardFonts.HelveticaBold);
    const fontI = await pdf.embedFont(PDFLib.StandardFonts.TimesRomanItalic);

    // ── Preferred path: the template is a real fillable PDF form ──────────
    // Named AcroForm fields beat every kind of anchor hunting: no text to read,
    // no coordinates to guess, and it keeps working if the page is redesigned.
    if (_dacsFillWorkerForm(pdf, d, font)) {
        return { blob: new Blob([await pdf.save()], { type: 'application/pdf' }), noText: false, missed: [] };
    }

    // ── Fallback: stamp onto a flat template by reading its text ──────────
    const geom = await _dacsScanPdfGeom(bytes);
    const lines = geom.lines.slice().sort((a, b) => (a.page - b.page) || (b.y - a.y));  // reading order
    const rules = geom.rules;
    const ink = PDFLib.rgb(0.08, 0.10, 0.16);

    // The details form lives on the page titled "Detalye ng Pakyaw Labor Contract".
    const formLine = lines.find(L => /DETALYENGPAKYAW/i.test(L.flat));
    const formPage = formLine ? formLine.page : -1;

    // The blank fill-in lines of the form page, top-to-bottom.
    const formRules = rules
        .filter(r => formPage < 0 || r.page === formPage)
        .sort((a, b) => b.y - a.y);

    // The rule a label points at: nearest one BELOW the label whose span covers
    // the label's x (two-column layout — the left label must not grab the right
    // column's line). `after` walks further down for wrapped values.
    const ruleFor = (page, lx, ly, after) => {
        const top = after ? after.y : ly - 1;
        return formRules.find(r => r.page === page && r.y < top && r.y > top - 46
            && lx >= r.x - 8 && lx <= r.x + r.w) || null;
    };

    // Write a value onto the form's blank line for a label. The redesigned
    // manual (bilingual, Tagalog first) puts that line UNDERNEATH the label, so
    // the rule is located and written on directly; when no rule is found this
    // falls back to the old manual's layout — value to the RIGHT of the label,
    // on the same baseline. `res` is tried in order, so the Tagalog anchor wins
    // over a loose English word that could also appear in body text.
    const put = (res, value, opts = {}) => {
        if (!value) return false;
        for (const re of [].concat(res)) {
            for (const L of lines) {
                if (formPage >= 0 && L.page !== formPage) continue;
                if (/PIRMA|LAGDA/i.test(L.flat)) continue;             // signature lines are not fields
                const m = L.flat.match(re);
                if (!m) continue;
                const pg = pages[L.page]; if (!pg) return false;
                const pw = pg.getSize().width;
                const size = opts.size || 10;
                const lx = L.xAt(L.flatIdx[m.index]);                  // label's own left edge
                const endRaw = (L.flatIdx[m.index + m[0].length - 1] ?? L.flatIdx[m.index]) + 1;
                let rule = ruleFor(L.page, lx, L.y, null);

                let x, yy, maxW, step = 15.5;
                if (rule) { x = rule.x + 3; yy = rule.y + 3.5; maxW = rule.w - 6; }
                else {
                    x = Math.max(L.xAt(endRaw) + 10, pw * 0.40);
                    yy = L.y + 2; maxW = pw - x - 46;
                }

                let cur = '';
                const flush = () => {
                    if (!cur) return;
                    pg.drawText(cur, { x, y: yy, size, font: fontB, color: ink });
                    cur = '';
                };
                String(value).split(/\s+/).forEach(wd => {
                    const t = cur ? cur + ' ' + wd : wd;
                    if (fontB.widthOfTextAtSize(t, size) > maxW && cur) {
                        flush();
                        if (rule) {                                    // continue on the next ruled line
                            const next = ruleFor(L.page, lx, L.y, rule);
                            if (next) { rule = next; x = rule.x + 3; yy = rule.y + 3.5; maxW = rule.w - 6; }
                            else yy -= step;
                        } else yy -= step;
                        cur = wd;
                    } else cur = t;
                });
                flush();
                return true;
            }
        }
        return false;
    };

    // Bilingual anchors: the redesigned manual labels every field in Tagalog
    // first ("PROYEKTO PROJECT"), which the old `^`-anchored English patterns
    // could never match — they only ever saw the start of the row.
    // NOTE: matched against `L.flat` — the row with ALL whitespace stripped —
    // so no pattern here may contain a space.
    const missed = [];
    const field = (name, res, value) => { if (value && !put(res, value)) missed.push(name); };
    // English anchor FIRST, Tagalog as the fallback — the two manuals differ:
    //   old : "Contract Ref No." with the blank line to its RIGHT, and
    //         "Blg. ng Kontrata" on a SEPARATE row below it. Anchoring on the
    //         Tagalog row there would write a full line too low.
    //   new : "BLG. NG KONTRATA CONTRACT REF NO." on ONE row, line underneath —
    //         both anchors land on that same row, so either works.
    field('ref',     [/CONTRACTREF\.?NO/i,      /BLG\.?NGKONTRATA/i],      d.ref);
    field('project', [/PROJECT/i,               /PROYEKTO/i],              d.project);
    field('worker',  [/WORKER/i,                /MANGGAGAWA/i],            d.worker);
    field('scope',   [/SCOPEOFWORK/i,           /SAKLAWNGTRABAHO/i],       d.scope);
    field('payType', [/PAYTYPE/i,               /URINGBAYAD/i],            d.payType);
    field('amount',  [/AGREEDCONTRACTAMOUNT/i,  /NAPAGKASUNDUANGHALAGA/i], d.amount);

    // When a field can't be placed the page prints blank with no other clue, so
    // dump what the scan actually saw — that is the only way to tell a renamed
    // label apart from a PDF whose text can't be read at all.
    if (missed.length) {
        try {
            console.warn('[worker-agreement] could not fill: ' + missed.join(', ')
                + ' · formPage=' + formPage + ' · rules=' + formRules.length
                + ' · textRows=' + lines.filter(L => formPage < 0 || L.page === formPage).length);
            console.warn('[worker-agreement] rows on the form page:',
                lines.filter(L => formPage < 0 || L.page === formPage).map(L => L.raw));
        } catch (_) {}
    }

    // PRINTED NAME on every signature line — the labels read "…sa Ibabaw ng
    // Nakalimbag na Pangalan" (signature over printed name), so the name is
    // typeset on the line and the worker SIGNS BY HAND over it. No drawn
    // signature and no date are ever stamped (owner's call).
    if (d.printedName) {
        lines.forEach(L => {
            if (!/(PIRMA|LAGDA)NG(MANGGAGAWA|EMPLEYADO)/i.test(L.flat)) return;
            const pg = pages[L.page]; if (!pg) return;
            // The caption sits UNDER its line: prefer the real rule just above it
            // (the redesign moved the gap), else the old fixed offset.
            const above = rules
                .filter(r => r.page === L.page && r.y > L.y && r.y < L.y + 26
                    && L.xAt(0) >= r.x - 8 && L.xAt(0) <= r.x + r.w)
                .sort((a, b) => a.y - b.y)[0];
            pg.drawText(String(d.printedName), {
                x: (above ? above.x : L.xAt(0)) + 10,
                y: above ? above.y + 3.5 : L.y + 16,
                size: 10.5, font: fontB, color: ink,
            });
        });
    }

    // A PDF exported through "Microsoft Print to PDF" (or any flatten-to-outlines
    // export) has NO text layer — every letter is a vector path. Nothing can be
    // located on it, so the form prints blank with no error. Say so out loud
    // rather than handing the user an empty contract.
    const formRows = lines.filter(L => formPage < 0 || L.page === formPage).length;
    return {
        blob: new Blob([await pdf.save()], { type: 'application/pdf' }),
        noText: lines.length === 0 || (formPage < 0 && formRows === 0),
        missed,
    };
}

// Open the filled worker agreement in ONE native PDF tab (same UX as the
// signed partnership agreement). Falls back to the raw template on failure.
window.dacsWorkerAgreementView = async function (pdfUrl, d) {
    // Which file is actually being stamped: a contract's OWN attached PDF wins
    // over the global template, so swapping the template does nothing for a
    // contract that carries its own — the usual "I changed it and nothing
    // happened" cause.
    try { console.log('[worker-agreement] base PDF:', pdfUrl, '· details:', d); } catch (_) {}
    const w = window.open('', '_blank');
    if (!w) { alert('Please allow pop-ups to open the agreement.'); return; }
    try {
        w.document.write('<title>Worker Agreement — ' + String((d && d.worker) || '').replace(/</g, '&lt;') + '</title>'
            + '<body style="font-family:Arial,sans-serif;padding:44px;color:#374151;font-size:15px;">Preparing the agreement…</body>');
        w.document.close();
    } catch (_) {}
    try {
        const res = await _dacsWorkerAgrStampBlob(pdfUrl, d || {});
        w.location.href = URL.createObjectURL(res.blob);
        if (res.noText) {
            alert('This agreement PDF has no text layer — it was exported with the text '
                + 'flattened into images/outlines (e.g. "Microsoft Print to PDF"), so the '
                + 'contract details cannot be placed on the form and it prints blank.\n\n'
                + 'Re-export the manual with Chrome/Edge → Print → "Save as PDF", then '
                + 're-upload it under Worker Agreement Template.');
        }
    } catch (e) {
        console.warn('Worker agreement stamping failed — opening the template:', e.message || e);
        // Bucket is private (migration 0027) — resolve to a signed URL before navigating.
        const raw = (typeof window.dacsMaybeSignUrl === 'function') ? await window.dacsMaybeSignUrl(pdfUrl) : pdfUrl;
        try { w.location.href = raw; } catch (_) {}
    }
};

// Render a PDF's pages as clean white CANVASES inside a container — looks
// like a document on paper (no dark viewer chrome, no iframe toolbar).
// Used by the signing screens for uploaded-PDF agreements.
window.dacsRenderPdfInto = async function (container, url) {
    const pdfjs = await _dacsEnsurePdfJs();
    const doc = await pdfjs.getDocument({ url }).promise;
    container.innerHTML = '';
    const cssWidth = container.clientWidth || 700;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const base = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: (cssWidth / base.width) * dpr });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        canvas.style.width = '100%';
        canvas.style.display = 'block';
        if (p > 1) { canvas.style.borderTop = '1px dashed #e5e7eb'; canvas.style.marginTop = '14px'; canvas.style.paddingTop = '14px'; }
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        container.appendChild(canvas);
        try { page.cleanup(); } catch (_) {}
    }
    try { doc.destroy(); } catch (_) {}
};

// Extract the SECTION TEXT of an uploaded agreement PDF (numbered headings +
// their paragraphs), so the signing screens can render it in the elegant
// paper design instead of showing raw PDF pages. Letterhead, title, parties
// blanks, signature lines and footer are skipped — the paper design
// regenerates those (filled in). Cached per URL.
window._dacsAgrSecCache = {};
window.dacsAgrPdfSections = async function (url) {
    if (window._dacsAgrSecCache[url]) return window._dacsAgrSecCache[url];
    const bytes = await (await fetch(url)).arrayBuffer();
    const lines = await _dacsScanPdfLines(bytes);
    lines.sort((a, b) => (a.page - b.page) || (b.y - a.y));   // reading order
    const secs = [];
    let cur = null;
    const isDrop = (s) =>
        /^_+$/.test(s)
        || (/_{3,}/.test(s) && s.replace(/_/g, '').trim().length < 8)
        || /SIGNATURE\s*OVER\s*PRINTED|DATE\s*&?\s*TIME\s*SIGNED|AUTHORIZED\s*REPRESENTATIVE|SIGNED\s+ELECTRONICALLY/i.test(s)
        || /^(Partner|Client|Company|Project|Start\s*Date|Contract\s*Value)\s*:/i.test(s)
        || /electronically\s+executed\s+and\s+is\s+legally\s+retained/i.test(s)
        || /BUILDING\s+DESIGN\s+&\s+PROJECT\s+MANAGEMENT/i.test(s);
    lines.forEach(L => {
        const s = L.raw.replace(/\s+/g, ' ').trim();
        if (!s || isDrop(s)) return;
        if (/^\d{1,2}\.\s+\S/.test(s) && s.length < 90) {     // numbered heading
            cur = { heading: s, body: '' };
            secs.push(cur);
            return;
        }
        if (!cur) return;    // title/preamble before first heading → regenerated by the paper design
        if (/IN\s+WITNESS\s+WHEREOF/i.test(s)) { cur = null; return; }   // end of body text
        if (/^\([a-z]\)\s/i.test(s) && cur.body) cur.body += '\n\n' + s; // keep (a)/(b) paragraph breaks
        else cur.body += (cur.body ? ' ' : '') + s;
    });
    if (secs.length) window._dacsAgrSecCache[url] = secs;
    return secs;
};

// Matrix helpers for the path scan below (PDF "cm" concatenates onto the CTM).
function _dacsMulM(A, B) {
    return [
        A[0] * B[0] + A[1] * B[2],            A[0] * B[1] + A[1] * B[3],
        A[2] * B[0] + A[3] * B[2],            A[2] * B[1] + A[3] * B[3],
        A[4] * B[0] + A[5] * B[2] + B[4],     A[4] * B[1] + A[5] * B[3] + B[5],
    ];
}
function _dacsApplyM(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }

// Collect a page's blank fill-in RULES — the thin horizontal lines a form puts
// under (or after) a label. Needed because the redesigned policy manual draws
// the rule BELOW the label instead of to its right, so anchor text alone can no
// longer say where a value goes. Handles both stroked segments and the hairline
// rectangles an HTML→PDF renderer emits for `border-bottom`.
// Returns [{ x, w, y }] in page user space (same space as the text items).
async function _dacsPageRules(pdfjs, page) {
    const out = [];
    const OPS = pdfjs.OPS; if (!OPS) return out;
    let ops; try { ops = await page.getOperatorList(); } catch (_) { return out; }
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    const add = (x1, y1, x2, y2) => {
        if (Math.abs(y2 - y1) > 1.5) return;                 // not horizontal
        if (Math.abs(x2 - x1) < 35) return;                  // too short to be a fill-in line
        out.push({ x: Math.min(x1, x2), w: Math.abs(x2 - x1), y: (y1 + y2) / 2 });
    };
    for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        if (fn === OPS.save)      { stack.push(ctm.slice()); continue; }
        if (fn === OPS.restore)   { ctm = stack.pop() || [1, 0, 0, 1, 0, 0]; continue; }
        if (fn === OPS.transform) { ctm = _dacsMulM(ops.argsArray[i], ctm); continue; }
        if (fn !== OPS.constructPath) continue;
        const pathOps = ops.argsArray[i][0], co = ops.argsArray[i][1];
        let k = 0, cx = 0, cy = 0;
        for (const op of pathOps) {
            if (op === OPS.moveTo)        { cx = co[k++]; cy = co[k++]; }
            else if (op === OPS.lineTo)   {
                const nx = co[k++], ny = co[k++];
                const a = _dacsApplyM(ctm, cx, cy), b = _dacsApplyM(ctm, nx, ny);
                add(a[0], a[1], b[0], b[1]);
                cx = nx; cy = ny;
            }
            else if (op === OPS.curveTo)  { k += 6; }
            else if (op === OPS.curveTo2 || op === OPS.curveTo3) { k += 4; }
            else if (op === OPS.rectangle) {
                const rx = co[k++], ry = co[k++], rw = co[k++], rh = co[k++];
                const a = _dacsApplyM(ctm, rx, ry), b = _dacsApplyM(ctm, rx + rw, ry + rh);
                if (Math.abs(b[1] - a[1]) <= 3) add(a[0], (a[1] + b[1]) / 2, b[0], (a[1] + b[1]) / 2);
            }
        }
    }
    return out;
}

// Scan the PDF's text into LINES with per-character x positions, so labels
// that share one row (e.g. "PARTNER — SIGNATURE…" and "DATE & TIME SIGNED"
// side by side) each get their own precise anchor x — plus the page's blank
// rules, for forms whose value line sits under the label.
// Each line: { page (0-based), y, raw, xAt(charIdx) }.
async function _dacsScanPdfGeom(bytes) {
    const pdfjs = await _dacsEnsurePdfJs();
    const doc = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;   // slice: pdf.js consumes the buffer
    const lines = [], rules = [];
    for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        try { (await _dacsPageRules(pdfjs, page)).forEach(r => rules.push({ page: p - 1, x: r.x, w: r.w, y: r.y })); }
        catch (_) {}
        const tc = await page.getTextContent();
        const rows = new Map();   // rounded y → parts
        tc.items.forEach(it => {
            if (!it.str || !it.str.trim()) return;
            const y = Math.round(it.transform[5]);
            let e = rows.get(y); if (!e) { e = []; rows.set(y, e); }
            e.push({ x: it.transform[4], w: it.width || 0, s: it.str });
        });
        rows.forEach((parts, y) => {
            parts.sort((a, b) => a.x - b.x);
            let raw = '';
            const ranges = [];
            parts.forEach(pt => {
                if (raw) raw += ' ';
                ranges.push({ start: raw.length, end: raw.length + pt.s.length, x: pt.x, w: pt.w, len: pt.s.length });
                raw += pt.s;
            });
            // Whitespace-free twin of the row + a map back to raw indices.
            // Letter-spaced headings and labels come out of pdf.js as one item
            // PER GLYPH ("B L G . N G K O N T R A T A"), which defeats any
            // regex written against normal words — matching happens on `flat`.
            let flat = '';
            const flatIdx = [];
            for (let i = 0; i < raw.length; i++) {
                if (/\s/.test(raw[i])) continue;
                flatIdx.push(i); flat += raw[i];
            }
            lines.push({
                page: p - 1, y, raw, flat, flatIdx,
                // x of a character index — interpolates inside an item using its width
                xAt(idx) {
                    for (const r of ranges) {
                        if (idx <= r.end) {
                            const off = Math.max(0, idx - r.start);
                            return r.x + (r.len ? (r.w * off / r.len) : 0);
                        }
                    }
                    const last = ranges[ranges.length - 1];
                    return last ? last.x + last.w : 0;
                }
            });
        });
        try { page.cleanup(); } catch (_) {}
    }
    try { doc.destroy(); } catch (_) {}
    return { lines, rules };
}
async function _dacsScanPdfLines(bytes) { return (await _dacsScanPdfGeom(bytes)).lines; }

// ══════════════════════════════════════════════════════════════════════════
// QUOTATION-PDF IMPORT — read a quotation PDF this app exported back into a
// plain tree, so a PM Accomplishment Report can be built from it instead of
// retyping fifty rows by hand.
//
// WHY A FILE AND NOT A DATABASE READ: migration 0045's isolation contract
// says only quotation-module.js / quotation-print.js may read the `quotations`
// tables, and that turning a quote into project work is a MANUAL admin action.
// An admin picking a PDF off disk IS that manual action — the FILE crosses the
// boundary, not the code. Never "improve" this into a quotation picker that
// queries the table; that would break the contract in CLAUDE.md.
//
// Nothing here knows what an accomplishment report is. It returns neutral
// sections → groups → lines; js/pm-admin.js maps that onto cost items.
// ══════════════════════════════════════════════════════════════════════════

// Cell-level twin of _dacsScanPdfGeom. That one joins a row's text items into
// one `raw` string, which throws away the per-item x — and here the COLUMN a
// value sits in is the whole identification. So keep every item separate.
async function _dacsScanPdfCells(bytes) {
    const pdfjs = await _dacsEnsurePdfJs();
    const doc = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;   // slice: pdf.js consumes the buffer
    const rows = [];
    for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const tc = await page.getTextContent();
        const byY = new Map();                       // rounded y → cells on that row
        tc.items.forEach(it => {
            if (!it.str || !it.str.trim()) return;
            const y = Math.round(it.transform[5]);
            let e = byY.get(y); if (!e) { e = []; byY.set(y, e); }
            e.push({ x: it.transform[4], w: it.width || 0, s: it.str });
        });
        // PDF y grows UPWARD, so descending y is top-to-bottom reading order.
        Array.from(byY.keys()).sort((m, n) => n - m).forEach(y => {
            rows.push({ page: p - 1, y, cells: byY.get(y).sort((c, d) => c.x - d.x) });
        });
        try { page.cleanup(); } catch (_) {}
    }
    try { doc.destroy(); } catch (_) {}
    return rows;
}

// ==== QT PDF IMPORT ENGINE START ====
// Pure — no DOM, no pdf.js, no network. The input is already plain data
// ([{ page, y, cells:[{x,w,s}] }]), which is what lets
// tests/quotation-pdf-import.test.js drive the whole classifier without a
// browser or a fixture PDF. Keep it that way.

// '1,250.00' → 1250 · '' / 'WAIVED' / 'cu.m' → null
function qtpNum(s) {
    const t = String(s == null ? '' : s).replace(/,/g, '').trim();
    if (!t || !/^-?\d*\.?\d+$/.test(t)) return null;
    const n = Number(t);
    return isNaN(n) ? null : n;
}

function qtpRowText(row) {
    return ((row && row.cells) || []).map(c => c.s).join(' ').replace(/\s+/g, ' ').trim();
}

// The itemized table's head row (js/quotation-print.js:845). Autotable repeats
// it on every page, and its cell x's are what anchor the columns — so this is
// both the "we found the table" signal and the geometry source.
// `price` is null for a quotation exported with line pricing hidden (0047).
function qtpAnchors(row) {
    const at = {};
    ((row && row.cells) || []).forEach(c => {
        const k = String(c.s || '').replace(/\s+/g, ' ').trim().toUpperCase();
        if      (k === '#')           at.num    = c.x;
        else if (k === 'DESCRIPTION') at.desc   = c.x;
        else if (k === 'QTY')         at.qty    = c.x;
        else if (k === 'UNIT')        at.unit   = c.x;
        else if (k === 'UNIT PRICE')  at.price  = c.x;
        else if (k === 'AMOUNT')      at.amount = c.x;
    });
    if (at.num == null || at.desc == null || at.qty == null ||
        at.unit == null || at.amount == null) return null;
    return { num: at.num, desc: at.desc, qty: at.qty, unit: at.unit,
             price: at.price == null ? null : at.price, amount: at.amount };
}

// Which VALUE column a cell belongs to — qty / unit / price / amount — by
// nearest head anchor.
//
// Only the four right-hand columns, deliberately. They are narrow (12-26mm),
// so a value never drifts near its neighbour's anchor even though the head is
// centred and the values under UNIT PRICE / AMOUNT are right-aligned. The '#'
// and DESCRIPTION anchors are useless for this: DESCRIPTION's column is the
// wide auto-width one and its centred head text sits ~50mm right of the column
// edge, so any boundary drawn from it lands in the middle of the descriptions.
// The description column's real left edge comes from the body — see qtpTree.
function qtpColOf(x, a) {
    const cols = [['qty', a.qty], ['unit', a.unit]];
    if (a.price != null) cols.push(['price', a.price]);
    cols.push(['amount', a.amount]);
    let best = cols[0][0], bestD = Infinity;
    cols.forEach(([name, ax]) => {
        const d = Math.abs(x - ax);
        if (d < bestD) { bestD = d; best = name; }
    });
    return best;
}

// A row's first cell is always its label; the rest are the value columns.
function qtpSplitRow(row, a) {
    const cells = row.cells;
    const rest = {};
    for (let i = 1; i < cells.length; i++) {
        const k = qtpColOf(cells[i].x, a);
        if (!rest[k] || cells[i].x < rest[k].x) rest[k] = cells[i];
    }
    return { label: cells[0], rest };
}

// A numbered section header: "1. CIVIL WORKS" plus, at most, its amount.
// Sections are one merged cell, so they never carry qty / unit / unit price.
function qtpIsSectionHead(label, rest) {
    return /^\d+\.\s/.test(String(label.s).trim()) && !rest.qty && !rest.unit && !rest.price;
}

// A wrapped cell's extra visual lines sit ~fontSize×1.15 apart; two separate
// table rows are that PLUS twice the cell padding — about 8pt versus 15pt in a
// real quotation. Anything tighter than this fraction of the measured row pitch
// is a wrap, not a new row.
var QTP_WRAP_RATIO = 0.8;

// The totals block that follows the table (js/quotation-print.js:881-886).
// ALL of its labels end the table, not just the last one: "Project Cost:",
// "Sub-total:" and "Plus: VAT:" come BEFORE "TOTAL PROJECT COST:", so
// stopping only at the total would import the first three as line items.
// They price at zero, so the checksum would still have matched — the junk
// rows would only have shown up in the admin's face.
var QTP_TOTALS_RE = /^\s*(project cost|less\s*:\s*discount|sub-?total|plus\s*:\s*vat|total project cost)\s*:/i;

// Rows → { sections:[{ label, amount, groups:[{ label, qty, unit, lines:[…] }] }] }.
//
// INDENT IS THE LEVEL, and the indents come from the BODY, not the head row:
// js/quotation-print.js left-aligns a group label at the DESCRIPTION column's
// edge and a line label three spaces further right (':830'), but the head text
// above them is CENTRED in a wide auto-width column and so marks nothing. So
// pass 1 finds the real column edge — the leftmost label in the table — and
// pass 2 measures every row against it:
//   label at the column edge         → GROUP
//   label right of it, or priced     → LINE
//   numbered, with only an amount    → SECTION
// The price check is the belt to that braces: a row carrying a UNIT PRICE is a
// line whatever its indent says.
//
// A WRAPPED label is a row with a label and nothing else, and it continues the
// thing above it. Indent CANNOT identify one: jsPDF puts the three leading
// spaces on a line's first visual line only, so the second visual line of a
// wrapped description starts at exactly the group indent and is otherwise
// indistinguishable from a new sub-item. What separates them is the VERTICAL
// GAP — a wrap is a line-height, a new row is a line-height plus two cell
// paddings — so the parser measures the table's row pitch and compares.
function qtpTree(rows) {
    const sections = [], warnings = [];
    const stats = { sections: 0, groups: 0, lines: 0, skippedRemoved: 0, optional: 0 };
    let printedTotal = null;

    // ── Pass 1: isolate the itemized table and find the description edge ──
    const band = [];
    let a = null, collecting = false, sawHead = false;
    for (const row of (rows || [])) {
        const text = qtpRowText(row);
        if (!text) continue;

        // The head row starts the table and re-anchors it on page 2+
        // (autotable repeats it); it is never data.
        const head = qtpAnchors(row);
        if (head) { a = head; collecting = true; sawHead = true; band.push({ head: true }); continue; }

        // The totals block ends the table; its last row is the checksum.
        if (QTP_TOTALS_RE.test(text)) {
            collecting = false;
            if (/^\s*total project cost\s*:/i.test(text)) {
                printedTotal = qtpNum(row.cells[row.cells.length - 1].s);
            }
            continue;
        }
        if (/^GENERAL\s+TERMS/i.test(text)) { collecting = false; continue; }
        if (!collecting || !a) continue;
        band.push({ row, a });
    }

    if (!sawHead) {
        throw new Error('This doesn’t look like a DAC’s quotation PDF — the itemized estimate ' +
                        'table wasn’t found. Export the quotation from the Quotations module and try again.');
    }
    if (a && a.price == null) {
        throw new Error('This quotation was exported with line pricing hidden, so it carries no unit ' +
                        'prices to import. Re-export it with pricing shown, then import again.');
    }

    let descLeft = Infinity;
    band.forEach(b => {
        if (!b.row) return;
        const { label, rest } = qtpSplitRow(b.row, b.a);
        if (qtpIsSectionHead(label, rest)) return;      // centred — would skew the edge
        if (label.x < descLeft) descLeft = label.x;
    });
    if (!isFinite(descLeft)) descLeft = 0;

    // The row pitch, measured rather than guessed: the median gap between
    // consecutive rows. Most rows in a quotation are ordinary single-line rows,
    // so the median IS the pitch, and a wrap comes in well under it.
    const gaps = [];
    for (let i = 1; i < band.length; i++) {
        const p = band[i - 1].row, c = band[i].row;
        if (!p || !c || p.page !== c.page) continue;
        const g = p.y - c.y;
        if (g > 0) gaps.push(g);
    }
    gaps.sort((m, n) => m - n);
    const wrapMax = (gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0) * QTP_WRAP_RATIO;

    // ── Pass 2: classify ──
    let sec = null, grp = null, prevKind = null, prevLine = null, prevRow = null;
    const curSec = () => {
        if (!sec) { sec = { label: '', amount: null, groups: [] }; sections.push(sec); stats.sections++; }
        return sec;
    };
    const curGrp = () => {
        if (!grp) { grp = { label: '', qty: '', unit: '', lines: [] }; curSec().groups.push(grp); stats.groups++; }
        return grp;
    };

    for (const b of band) {
        if (b.head) { prevKind = null; prevLine = null; prevRow = null; continue; }
        const { label, rest } = qtpSplitRow(b.row, b.a);
        const text    = String(label.s).trim();
        const amtCell = rest.amount;
        const amtN    = amtCell ? qtpNum(amtCell.s) : null;
        const waived  = !!(amtCell && /WAIVED/i.test(amtCell.s));
        const priceN  = rest.price ? qtpNum(rest.price.s) : null;
        const bare    = !rest.qty && !rest.unit && !rest.price && !rest.amount;
        const tight   = !!(prevRow && prevRow.page === b.row.page &&
                           (prevRow.y - b.row.y) > 0 && (prevRow.y - b.row.y) < wrapMax);
        prevRow = b.row;

        // ── Section ──
        if (qtpIsSectionHead(label, rest)) {
            sec = { label: text.replace(/^\d+\.\s*/, ''), amount: amtN, groups: [] };
            sections.push(sec); stats.sections++;
            grp = null; prevKind = 'section'; prevLine = null;
            continue;
        }

        // ── A wrapped label — continue whatever is above, keep prevKind ──
        if (bare && tight) {
            if (prevKind === 'line' && prevLine) {
                prevLine.description = (prevLine.description + ' ' + text).trim();
                continue;
            }
            if (prevKind === 'group' && grp) { grp.label = (grp.label + ' ' + text).trim(); continue; }
            if (prevKind === 'section' && sec) { sec.label = (sec.label + ' ' + text).trim(); continue; }
        }

        // ── Line ──
        if (label.x > descLeft + 2 || priceN != null || amtN != null || waived) {
            // A removed line keeps its price in the PDF only so the revision
            // diff can value the deletion — it is not scope. Drop it.
            if (/\[REMOVED\]/i.test(text)) {
                stats.skippedRemoved++; prevKind = 'line'; prevLine = null;
                continue;
            }
            // An optional line is quoted but NOT bought: the PDF shows its unit
            // price and an amount of 0.00, and qtLineAmount excludes it from
            // every total. Import the scope, not the money — otherwise the
            // report's contract value would exceed the quotation the client
            // signed. The admin types a rate in if the option is taken.
            const optional = /\(optional\)/i.test(text);
            if (optional) stats.optional++;
            const qtyN = rest.qty ? qtpNum(rest.qty.s) : null;
            const li = {
                description: text,
                qty:  qtyN == null ? 0 : qtyN,
                unit: rest.unit ? String(rest.unit.s).trim() : '',
                // WAIVED, optional and lump-sum lines carry no rate — zero, never NaN.
                unitPrice: (waived || optional || priceN == null) ? 0 : priceN
            };
            curGrp().lines.push(li); stats.lines++;
            prevLine = li; prevKind = 'line';
            continue;
        }

        // ── Group ── (a wrapped group label was already absorbed above)
        grp = { label: text, qty: rest.qty ? String(rest.qty.s).trim() : '',
                unit: rest.unit ? String(rest.unit.s).trim() : '', lines: [] };
        curSec().groups.push(grp); stats.groups++;
        prevKind = 'group'; prevLine = null;
    }

    if (!stats.lines) throw new Error('No line items were found in this quotation PDF.');

    // A lump-sum section prices the whole section, not its lines, so every line
    // under it imports at zero and the report's total would silently under-read.
    // Say so rather than let the admin discover it in the totals.
    sections.forEach(s => {
        const lines = s.groups.reduce((acc, g) => acc.concat(g.lines), []);
        if (!lines.length || lines.some(l => l.unitPrice > 0)) return;
        if (!(s.amount > 0)) return;
        // Flag it so the importer can carry the section total across as an
        // allocation target. It is the ONLY money a lump section puts on the
        // page, and without it the whole section would import as zero.
        s.lump = true;
        warnings.push('Section “' + (s.label || 'Untitled') + '” is priced as a lump sum (₱' +
            s.amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
            ') — the quotation prices it by LOT, so its lines carry no rates. The section total ' +
            'comes in as an allocation target; spread it across the lines as you go.');
    });
    if (stats.optional) {
        warnings.push(stats.optional + ' optional line' + (stats.optional === 1 ? '' : 's') +
            ' imported at zero, the way the quotation itself totals them. Enter a rate only if the ' +
            'client took the option.');
    }

    return { sections, printedTotal, stats, warnings };
}

// The document info box above the table (js/quotation-print.js:721-734) — two
// columns of label/value. Scanning STOPS at the head row, so the totals block's
// "Project Cost:" can never be mistaken for the PROJECT label.
function qtpHeaderBox(rows) {
    const out = { quoteNo: '', clientName: '', projectName: '', location: '', area: '' };
    const LBL = { 'CLIENT': 'clientName', 'PROJECT': 'projectName', 'LOCATION': 'location',
                  'AREA': 'area', 'QUOTE NO.': 'quoteNo' };
    for (const row of (rows || [])) {
        if (qtpAnchors(row)) break;
        const cells = ((row && row.cells) || []).slice().sort((p, q) => p.x - q.x);
        cells.forEach((c, i) => {
            const field = LBL[String(c.s || '').replace(/\s+/g, ' ').trim().toUpperCase()];
            const next = cells[i + 1];
            if (field && next && !out[field]) out[field] = String(next.s).trim();
        });
    }
    return out;
}
// ==== QT PDF IMPORT ENGINE END ====

window.dacsScanPdfCells = _dacsScanPdfCells;

// Read a quotation PDF into { header, sections, printedTotal, stats, warnings }.
// Throws a plain-language Error the caller can alert() verbatim.
window.dacsParseQuotationPdf = async function (bytes) {
    const rows = await _dacsScanPdfCells(bytes);
    if (!rows.length) {
        throw new Error('This PDF has no text layer — it looks scanned, photographed, or printed to ' +
                        'an image. Export the quotation from the Quotations module instead.');
    }
    const t = qtpTree(rows);
    t.header = qtpHeaderBox(rows);
    return t;
};

// STAMP the e-signature onto the uploaded agreement PDF itself — ON the
// template's own signature lines (found by anchor text). The name and drawn
// signature land above "PARTNER — SIGNATURE OVER PRINTED NAME", the date
// above "DATE & TIME SIGNED", the company signature above "AUTHORIZED
// REPRESENTATIVE" (if the template has one). If no anchors are found, falls
// back to a signature block at the bottom of the last page.
async function _dacsAgrStampBlob(o) {
    const PDFLib = await _dacsEnsurePdfLib();
    const bytes = await (await fetch(o.pdfEmbedUrl)).arrayBuffer();
    let lines = [];
    try { lines = await _dacsScanPdfLines(bytes); } catch (e) { console.warn('Text scan failed (using fallback position):', e.message || e); }

    // Anchor labels — the LAST match in the document wins (signature blocks
    // live at the end); each gets its own x even when labels share a row.
    const findLast = (re) => {
        let hit = null;
        lines.forEach(L => { const m = L.raw.match(re); if (m) hit = { page: L.page, y: L.y, x: L.xAt(m.index) }; });
        return hit;
    };
    const findLastSpan = (re) => {
        let hit = null;
        lines.forEach(L => {
            const m = L.raw.match(re);
            if (m) hit = { page: L.page, y: L.y, x: L.xAt(m.index), xEnd: L.xAt(m.index + m[0].length) };
        });
        return hit;
    };
    const anchors = {
        signer : findLast(/(PARTNER|CLIENT)?\s*[—–-]*\s*SIGNATURE\s*OVER\s*PRINTED/i),
        date   : findLast(/DATE\s*&?\s*(AND\s*)?TIME\s*SIGNED/i),
        company: findLastSpan(/AUTHORIZED\s*REPRESENTATIVE/i)
    };

    const pdf = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
    const pages = pdf.getPages();
    const fontIt = await pdf.embedFont(PDFLib.StandardFonts.TimesRomanItalic);
    const fontSm = await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
    const ink  = PDFLib.rgb(0.07, 0.09, 0.15);
    const gray = PDFLib.rgb(0.42, 0.45, 0.50);

    let sigImg = null;
    if (o.signatureImage) {
        try {
            const sb = await (await fetch(o.signatureImage)).arrayBuffer();
            try { sigImg = await pdf.embedPng(sb); } catch (_) { sigImg = await pdf.embedJpg(sb); }
        } catch (_) { sigImg = null; }
    }
    let compImg = null;
    try {
        const cb = await (await fetch(window.location.origin + '/assets/images/dacs-signature.png')).arrayBuffer();
        compImg = await pdf.embedPng(cb);
    } catch (_) { compImg = null; }

    // ── Fill the template's detail blanks ("Partner: ____", "Project: ____",
    // "Start Date: ____", "Contract Value: ____") — first match wins.
    (o.fillFields || []).forEach(f => {
        if (!f || !f.value) return;
        const re = new RegExp(String(f.label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:', 'i');
        for (const L of lines) {
            const m = L.raw.match(re);
            if (!m) continue;
            const pg = pages[L.page];
            if (pg) pg.drawText(String(f.value), {
                x: L.xAt(m.index + m[0].length) + 6, y: L.y + 1.5, size: 10.5, font: fontIt, color: ink
            });
            break;
        }
    });

    // ── Fill the PREAMBLE blanks:
    //   "entered into on ________"          → the signing date
    //   "________ (the “Partner/Client”)"   → the signer's name
    const dayOnly = String(o.dateStr || '').split(' at ')[0];
    [
        { re: /entered\s+into\s+on\s*_+/i,                     value: dayOnly },
        { re: /_+\s*\(\s*the\s*[“”"']*\s*(Partner|Client)/i,   value: String(o.signature || '') }
    ].forEach(f => {
        if (!f.value) return;
        for (const L of lines) {
            const m = L.raw.match(f.re);
            if (!m) continue;
            const uIdx = m.index + m[0].search(/_/);   // start of the underscore run
            const pg = pages[L.page];
            if (pg) pg.drawText(f.value, { x: L.xAt(uIdx) + 4, y: L.y + 1.5, size: 10.5, font: fontIt, color: ink });
            break;
        }
    });

    if (anchors.signer && pages[anchors.signer.page]) {
        // ── On the template's own signature lines ───────────────────────────
        const sp = pages[anchors.signer.page];
        const a  = anchors.signer;
        sp.drawText(String(o.signature || ''), { x: a.x + 4, y: a.y + 16, size: 13, font: fontIt, color: ink });
        if (sigImg) {
            // The drawn scrawl sits over the typed name, like ink on a real
            // contract — kept low so it can't collide with the text above.
            const s = Math.min(110 / sigImg.width, 26 / sigImg.height, 1);
            sp.drawImage(sigImg, { x: a.x + 34, y: a.y + 18, width: sigImg.width * s, height: sigImg.height * s });
        }
        const note = 'SIGNED ELECTRONICALLY' + (o.ip ? ' · IP ' + String(o.ip) : '');
        sp.drawText(note, { x: a.x, y: a.y - 9, size: 5.8, font: fontSm, color: gray });

        if (anchors.date && pages[anchors.date.page]) {
            pages[anchors.date.page].drawText(String(o.dateStr || ''), {
                x: anchors.date.x + 4, y: anchors.date.y + 16, size: 11.5, font: fontIt, color: ink
            });
        }
        if (anchors.company && pages[anchors.company.page] && compImg) {
            const c2 = Math.min(110 / compImg.width, 26 / compImg.height, 1);
            const cw = compImg.width * c2;
            // centered over the label's span
            const spanW = Math.max(0, (anchors.company.xEnd || anchors.company.x) - anchors.company.x);
            pages[anchors.company.page].drawImage(compImg, {
                x: anchors.company.x + Math.max(0, (spanW - cw) / 2), y: anchors.company.y + 18, width: cw, height: compImg.height * c2
            });
        }
    } else {
        // ── Fallback: bottom of the last page ───────────────────────────────
        const page = pages[pages.length - 1];
        const width = page.getSize().width;
        const yBase = 58, colW = 175, leftX = 58;
        const rightX = Math.max(width / 2 + 24, width - colW - 58);
        if (sigImg) {
            const s = Math.min(130 / sigImg.width, 40 / sigImg.height, 1);
            page.drawImage(sigImg, { x: leftX, y: yBase + 24, width: sigImg.width * s, height: sigImg.height * s });
        }
        page.drawText(String(o.signature || ''), { x: leftX, y: yBase + 11, size: 14, font: fontIt, color: ink });
        page.drawLine({ start: { x: leftX, y: yBase + 7 }, end: { x: leftX + colW, y: yBase + 7 }, thickness: 0.8, color: ink });
        page.drawText(String(o.signerLabel || 'Partner').toUpperCase() + ' — SIGNED ELECTRONICALLY' + (o.dateStr ? ' · ' + String(o.dateStr).toUpperCase() : ''),
            { x: leftX, y: yBase - 3, size: 6.5, font: fontSm, color: gray });
        if (o.ip) page.drawText('IP ' + String(o.ip), { x: leftX, y: yBase - 12, size: 6, font: fontSm, color: gray });
        if (compImg) {
            const c2 = Math.min(110 / compImg.width, 34 / compImg.height, 1);
            const cw = compImg.width * c2;
            page.drawImage(compImg, { x: rightX + Math.max(0, (colW - cw) / 2), y: yBase + 24, width: cw, height: compImg.height * c2 });
        }
        page.drawLine({ start: { x: rightX, y: yBase + 7 }, end: { x: rightX + colW, y: yBase + 7 }, thickness: 0.8, color: ink });
        page.drawText('DAC’S BUILDING DESIGN SERVICES — AUTHORIZED REPRESENTATIVE',
            { x: rightX, y: yBase - 3, size: 6.5, font: fontSm, color: gray });
    }

    return new Blob([await pdf.save()], { type: 'application/pdf' });
}

// TRUE one-click download of the agreement as a PDF file. For uploaded-PDF
// agreements (opts.pdfEmbedUrl) the file is the document ITSELF with the
// signature stamped onto its last page — nothing else added.
window.dacsAgreementDownloadPdf = async function (opts) {
    const o = opts || {};
    if (o.pdfEmbedUrl) {
        const fname = (String(o.title || 'Agreement') + (o.signature ? ' - ' + o.signature : '') + ' (signed).pdf').replace(/[\\/:*?"<>|]+/g, '');
        try {
            const blob = await _dacsAgrStampBlob(o);
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob); a.download = fname;
            document.body.appendChild(a); a.click();
            setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
        } catch (e) {
            console.warn('Signature stamping failed — opening the raw document instead:', e.message || e);
            window.open(o.pdfEmbedUrl, '_blank');
        }
        return;
    }
    let built;
    try { built = await _dacsAgrCertDoc(o); }
    catch (e) { alert(e.message || 'PDF library unavailable.'); return; }
    built.doc.save(built.fname);
};

// View a signed uploaded-PDF agreement: opens ONE native browser PDF tab
// showing the document itself with the signature stamped on its last page.
// Unsigned review copies open the raw document unstamped.
window.dacsAgreementViewSigned = async function (opts) {
    const o = opts || {};
    const w = window.open('', '_blank');
    if (!w) { alert('Please allow pop-ups to open the agreement.'); return; }
    try {
        w.document.write('<title>' + String(o.title || 'Agreement').replace(/</g, '&lt;') + '</title>'
            + '<body style="font-family:Arial,sans-serif;padding:44px;color:#374151;font-size:15px;">Preparing the signed document…</body>');
        w.document.close();
    } catch (_) {}
    // Bucket is private (migration 0027) — resolve the stored URL to a signed one
    // before any direct navigation (the fetch inside _dacsAgrStampBlob is covered
    // by the global fetch wrapper; these two direct navigations are not).
    const _signedEmbed = async () =>
        (typeof window.dacsMaybeSignUrl === 'function') ? await window.dacsMaybeSignUrl(o.pdfEmbedUrl) : o.pdfEmbedUrl;
    if (o.unsigned || (!o.signature && !o.signatureImage)) {
        try { w.location.href = await _signedEmbed(); } catch (_) {}
        return;
    }
    try {
        const blob = await _dacsAgrStampBlob(o);
        w.location.href = URL.createObjectURL(blob);
    } catch (e) {
        console.warn('Signature stamping failed — opening the raw document:', e.message || e);
        try { w.location.href = await _signedEmbed(); } catch (_) {}
    }
};

// ── Editable agreement templates (versioned) ────────────────────────────────
// The section text of the two canonical documents below is the STANDARD text.
// Admins can edit it in User Navigator → "Agreements": edits are saved to
// settings/agreementDoc_client + settings/agreementDoc_partner as a NEW
// version with the previous versions kept in `history`. Signing records the
// version signed (profiles.*_doc_version + agreement_events.doc_version), and
// every reprint renders the SIGNED version's text — editing the template
// never rewrites an already-signed document.
window._dacsAgrTpl = null;   // { client:{sections,version,history}, partner:{...} }

window.dacsLoadAgreementTemplates = async function (force) {
    if (window._dacsAgrTpl && !force) return window._dacsAgrTpl;
    const out = { client: { sections: null, version: 1, history: [] },
                  partner: { sections: null, version: 1, history: [] } };
    try {
        if (typeof db !== 'undefined') {
            const [c, p] = await Promise.all([
                db.collection('settings').doc('agreementDoc_client').get().catch(() => null),
                db.collection('settings').doc('agreementDoc_partner').get().catch(() => null)
            ]);
            const read = (snap, k) => {
                const d = snap && snap.exists ? snap.data() : null;
                if (!d) return;
                if (d.mode === 'pdf' && d.pdfUrl) {
                    out[k] = { mode: 'pdf', pdfUrl: d.pdfUrl, pdfName: d.pdfName || 'Agreement.pdf',
                               sections: null, version: d.version || 2, history: Array.isArray(d.history) ? d.history : [] };
                } else if (Array.isArray(d.sections) && d.sections.length) {
                    out[k] = { mode: 'sections', sections: d.sections, version: d.version || 2,
                               history: Array.isArray(d.history) ? d.history : [] };
                }
            };
            read(c, 'client'); read(p, 'partner');
        }
    } catch (e) { console.warn('Agreement templates load failed (using standard text):', e.message || e); }
    window._dacsAgrTpl = out;
    return out;
};

// Current template for a document kind ('client' | 'partner').
// mode 'sections' → editable/standard text; mode 'pdf' → admin-uploaded PDF.
window.dacsAgrTemplate = function (kind) {
    const t = (window._dacsAgrTpl && window._dacsAgrTpl[kind]) || {};
    if (t.mode === 'pdf' && t.pdfUrl)
        return { mode: 'pdf', pdfUrl: t.pdfUrl, pdfName: t.pdfName || 'Agreement.pdf', sections: null, version: t.version || 2 };
    return { mode: 'sections', sections: t.sections || window.DACS_AGR_DEFAULT_SECTIONS[kind], version: t.sections ? (t.version || 2) : 1 };
};

// The document of a SPECIFIC signed version (for reprints). Version 1 = the
// standard hardcoded text; later versions come from the settings history.
// Returns { mode, sections?, pdfUrl?, pdfName? }; falls back to the current
// template when the version can't be resolved.
window.dacsAgrVersionDoc = function (kind, version) {
    const cur = window.dacsAgrTemplate(kind);
    if (!version || version === cur.version) return cur;   // legacy signature or current
    if (version <= 1) return { mode: 'sections', sections: window.DACS_AGR_DEFAULT_SECTIONS[kind], version: 1 };
    const t = (window._dacsAgrTpl && window._dacsAgrTpl[kind]) || {};
    const h = (t.history || []).find(x => x && x.version === version);
    if (h && h.mode === 'pdf' && h.pdfUrl) return { mode: 'pdf', pdfUrl: h.pdfUrl, pdfName: h.pdfName || 'Agreement.pdf', version };
    if (h && Array.isArray(h.sections) && h.sections.length) return { mode: 'sections', sections: h.sections, version };
    return cur;
};

// Back-compat wrapper: sections of a signed version (null when that version
// is an uploaded PDF — callers then handle pdf-mode via dacsAgrVersionDoc).
window.dacsAgrVersionSections = function (kind, version) {
    const d = window.dacsAgrVersionDoc(kind, version);
    return d.mode === 'pdf' ? null : d.sections;
};

// ── Cost-Plus CLIENT Agreement — the ONE canonical document definition ──────
// Used by: the client portal's first-login agreement modal (Client
// Management.html — sections rendered from here), the client's signed-PDF
// download (client-management-app.js), and the admin's Agreement print
// (user-navigator.js). Section TEXT is the v1 standard — current text may be
// admin-edited (see dacsLoadAgreementTemplates above).
// A company branch (js/company-branch.js, on the pages that load it) has no contract value to print.
const _dacsHasContract = (p) => p.budget != null && !(window.CompanyBranch && window.CompanyBranch.is(p));
window.dacsClientAgreementDoc = function(clientName, proj, dayStr, sectionsOverride) {
    const p = proj || {};
    const feePct = (p.managementFeePct != null ? p.managementFeePct : 15) + '%';
    return {
        title: 'Cost-Plus Project Management Agreement',
        subtitle: 'Client Agreement',
        preamble: 'This Agreement is entered into on ' + (dayStr || '____________') + ' between DAC’s Building Design Services (the “Manager”) and ' + (clientName || '____________') + ' (the “Client”) for the construction project identified below. By electronically signing this Agreement, the Client acknowledges having read, understood, and voluntarily accepted all terms and conditions herein.',
        parties: [
            { label: 'Client', value: clientName || '—' },
            ...(p.projectName ? [{ label: 'Project', value: p.projectName }] : []),
            ...(_dacsHasContract(p) ? [{ label: 'Contract Value', value: '₱' + Number(p.budget).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }] : []),
            ...(p.projectName ? [{ label: 'Management Fee', value: feePct + ' on direct costs' }] : []),
            ...(p.startDate ? [{ label: 'Start Date', value: p.startDate }] : []),
            ...(p.plannedEndDate ? [{ label: 'Planned Completion', value: p.plannedEndDate }] : [])
        ],
        sections: sectionsOverride || window.dacsAgrTemplate('client').sections || window.DACS_AGR_DEFAULT_SECTIONS.client,
        signerLabel: 'Client'
    };
};

// ── DAC's Partnership Agreement — the ONE canonical document definition ──────
// Used by: the partner signing stepper (Dacs Partnership.html), the partner's
// own signed-PDF download (client-management-app.js), and the admin's Partner
// Agreement print (user-navigator.js). Edit the terms HERE so what the partner
// reads, signs, and later reprints is always the same document.
window.dacsPartnerAgreementDoc = function(partnerName, proj, dayStr, sectionsOverride) {
    const p = proj || {};
    return {
        title: 'DAC’s Partnership Agreement',
        subtitle: 'Partner Agreement',
        preamble: 'This Agreement is entered into on ' + (dayStr || '____________') + ' between DAC’s Building Design Services (the “Company”) and ' + (partnerName || '____________') + ' (the “Partner”). By electronically signing this Agreement, the Partner acknowledges having read, understood, and voluntarily accepted all terms and conditions herein, including the handling of client collections held in trust for the partnership.',
        parties: [
            { label: 'Partner', value: partnerName || '—' },
            { label: 'Company', value: 'DAC’s Building Design Services' },
            ...(p.projectName ? [{ label: 'Project', value: p.projectName }] : []),
            ...(_dacsHasContract(p) ? [{ label: 'Contract Value', value: '₱' + Number(p.budget).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }] : []),
            ...(p.startDate ? [{ label: 'Start Date', value: p.startDate }] : []),
            ...(p.plannedEndDate ? [{ label: 'Planned Completion', value: p.plannedEndDate }] : [])
        ],
        sections: sectionsOverride || window.dacsAgrTemplate('partner').sections || window.DACS_AGR_DEFAULT_SECTIONS.partner,
        signerLabel: 'Partner'
    };
};

// ── The STANDARD (v1) section text of both documents ────────────────────────
window.DACS_AGR_DEFAULT_SECTIONS = {
    client: [
        { heading: '1. Parties', body: 'This Cost-Plus Project Management Agreement is between DAC’s Building Design Services (the “Manager”) — responsible for all construction management activities including labor, procurement, and site supervision — and the Client, the registered account holder, responsible for funding all direct costs and the management fee as defined herein. Each project must be formally linked to both a Manager and a Client account within the system; one account may be linked to several projects, and these terms apply to each linked project.' },
        { heading: '2. Scope of Services', body: 'The Manager provides, on behalf of the Client: labor management (adding, assigning, and scheduling workers; tracking daily labor entries and payroll, including fixed-price/pakyaw job contracts); procurement management (recording material requests, supplier canvassing, purchases, delivery status, and quality checks); out source works (engaging and recording third-party supply-and-install packages as their own cost category); and site supervision (monitoring project progress; uploading site reports, images, milestones, and accomplishment reports accessible by the Client).' },
        { heading: '3. Cost-Plus Fee Structure', body: 'This agreement operates under a Cost-Plus model. Direct costs — labor, materials & supplies, and out source (supply & install) works — are recorded daily as individual entries and grouped into weekly (Sunday–Saturday) summaries. The management fee is the percentage agreed for the Client’s project (projects can have different rates, including 0%), automatically computed on each week’s direct costs and displayed on the dashboard and in every billing report. Total weekly amount = direct costs + the management fee at the project’s agreed rate.' },
        { heading: '4. Payment Terms', body: 'The Manager records project costs daily; entries roll into a weekly summary (Sunday–Saturday) visible in the Client’s portal. The Client is notified, and payment for each week’s bill is due by Friday, per the billing schedule shown in the portal. Payment covers labor, materials, out source works, and the management fee at the project’s agreed rate. The Client may pay suppliers directly or fund the system’s revolving fund for petty purchases.' },
        { heading: '5. Revolving Fund', body: 'An optional revolving fund (petty cash) may be established by the Client for minor and urgent site purchases. The system tracks deductions from the fund with receipts as proof, calculates the remaining balance weekly, and prompts the Client to replenish the fund when the balance falls below the required threshold.' },
        { heading: '6. Responsibilities & System Rules', body: 'Quality control: the Manager logs defective materials, and the system records return and replacement actions. Labor: all workers are managed by the Manager, and payroll is funded and approved by the Client. Price variability: material and labor costs are subject to market fluctuations — quoted estimates are not guaranteed fixed prices. Records & privacy: portal views are convenience summaries of the Company’s official electronic records, supporting documents are available on request, and client data is handled in accordance with the Data Privacy Act of 2012 (R.A. 10173); account credentials are personal.' },
        { heading: '7. Project Closeout — Completion & Termination', body: 'A project is closed out in the system by the Manager, in one of two ways. COMPLETION: the agreed works are finished and the project is marked completed. EARLY TERMINATION: the project is stopped before the works are finished. The Client may request an early end to the project in writing to the Manager, but termination takes effect only once the Manager confirms and records it. Under either closeout, and consistent with the Cost-Plus model in Section 3, the system computes the total labor costs and materials actually consumed plus the management fee at the project’s agreed rate; a final invoice is issued for any remaining balance, which must be settled in full before the project is officially closed. Because costs are billed as incurred, no portion of the project budget is charged for works that were never performed.' },
        { heading: '8. Agreement Confirmation', body: 'By accepting this Agreement, the Client confirms having fully read, understood, and voluntarily agreed to all terms and conditions set forth in this Cost-Plus Project Management Agreement with DAC’s Building Design Services. This digital acceptance serves as a binding confirmation equivalent to a written signature.' }
    ],
    partner: [
        { heading: '1. Parties & Status', body: 'The Company owns and operates the projects and the partnership portal. The Partner is the registered account holder, granted monitoring access to assigned construction projects and entrusted with client collections as set out herein. Portal access is a monitoring convenience: it does not by itself create, evidence, or limit partnership status or rights under the signed Partnership Agreement.' },
            { heading: '2. Partnership Portal Scope', body: 'The portal gives the Partner a live monitoring view of each assigned project: the direct-cost breakdown (Labor, Materials, Out Source) with weekly summaries; total and remaining cash receipts; and materials procurement, milestones, and accomplishment reports. This view is a summary only — it excludes the Company’s management-fee and client-payment records; complete books remain available from the Company upon reasonable request.' },
            { heading: '3. Handling of Client Collections', body: 'The Partner is authorized to receive payments from clients of assigned projects. Every collection must be recorded in the Company system within forty-eight (48) hours of receipt. From each collection, the portions due the Company — the agreed REVOLVING FUND contribution for project operations and the Company’s COMMISSION at the agreed rate — are Company funds held in trust by the Partner from the moment of collection (Civil Code Art. 1891); they are not the Partner’s money at any time. Project disbursements drawn from collections must be supported by receipts recorded in the system.' },
            { heading: '4. Weekly Remittance & Reconciliation', body: 'On the Company’s weekly schedule the Partner shall remit: (i) the revolving fund contribution for the project, and (ii) the Company’s commission on collections at the agreed rate — each remittance accompanied by an accounting of gross collections, the fund contribution, the commission computation, and the balance retained. The Partner retains the balance of collections as their share only after (i) and (ii) are fully settled. Each week is reconciled against the receipts and disbursements recorded in the system; any deficiency is settled in the weekly reconciliation, late remittances bear interest at the agreed rate, and willful failure to remit amounts held in trust constitutes a breach of fiduciary duty.' },
            { heading: '5. Confidentiality & Data Privacy', body: 'All project, client, and financial information visible in the portal is confidential. The Partner shall handle client data in accordance with the Data Privacy Act of 2012 (R.A. 10173), keep account credentials personal, and report any suspected security incident to the Company within one (1) hour of discovery.' },
            { heading: '6. Company Policies & Conduct', body: 'The Company’s professional-conduct, anti-discrimination, and anti-harassment standards apply to Partners in full, together with the IT-usage and social-media policies governing use of the portal and project information. Actions taken in the portal are recorded with date and time. Unremitted client funds and unrecorded receipts are treated as outstanding partner liabilities in the weekly reconciliation.' },
            { heading: '7. Access Changes & Offboarding', body: 'Portal access follows the Partner’s project assignments and may be updated by the Company. Upon separation or withdrawal, all pending collections must be remitted and reconciled in full, Company accounts and portal access are deactivated as part of offboarding, and confidentiality obligations survive the end of portal access.' },
            { heading: '8. Commitment, Transition & Abandonment', body: '(a) Commitment Period. The Partner commits to remain engaged for the FULL DURATION of each assigned project; this engagement is an agreed term under Article 1785 of the Civil Code. Abandonment — ceasing to perform or to respond regarding assigned projects without justifiable cause — is a breach of this Agreement and a withdrawal in contravention thereof (Art. 1837): the Company may continue the business, deactivate access immediately, and recover damages.\n\n(b) Transition Duty (No Walk-Off). Voluntary withdrawal requires at least sixty (60) days’ prior written notice and a complete turnover: remittance and reconciliation of ALL client collections, handover of records, documents, and credentials, and — where the Partner holds responsible charge under R.A. 9266 — formal transfer to another duly licensed professional accepted by the Company. NO amount is payable to a departing Partner until the Company certifies the turnover complete.\n\n(c) Deferred Holdback. The Company may retain twenty percent (20%) of each distribution or payout due the Partner, releasing it twelve (12) months later; retained amounts are FORFEITED to the Company as partial liquidated damages if the Partner abandons or departs in breach of this Section.\n\n(d) Settlement. Unremitted funds, project deficits, and resulting damages are offset against any amounts due the Partner. Amounts payable to an abandoning Partner exclude goodwill and become due only after all assigned projects are fully reconciled and turned over.' },
            { heading: '9. Agreement Confirmation', body: 'By accepting this Agreement, the Partner confirms having fully read, understood, and voluntarily agreed to all terms and conditions set forth herein, including the handling of client collections held in trust and the commitment and abandonment terms above. This digital acceptance serves as a binding confirmation equivalent to a written signature.' }
    ]
};

// Warm the template cache as soon as the shim is up, so signing modals and
// prints render the current admin-edited text (falls back to standard).
try { if (typeof db !== 'undefined') window.dacsLoadAgreementTemplates(); } catch (_) {}


// ════════════════════════════════════════════════════════════════════
// WORKER STATEMENTS — shared "Modernist" document theme
// ════════════════════════════════════════════════════════════════════
// One visual language for the three worker-facing printouts:
//   Statement of Account   → printWorkerLaborSOA        (invoice-module.js)
//   Acknowledge Invoice    → printSinglePayrollInvoice  (invoice-module.js)
//   Payroll Summary        → printWorkerReceiptSummary  (expenses-module.js)
//
// Flat ink-on-paper: no rounded corners, no fills except one grey panel, rules
// instead of boxes, wide-tracked uppercase micro-labels, tabular figures, and
// bilingual Tagalog/English headings (the workers read the Tagalog).
//
// The palette is deliberately restrained — the only colour is the small red
// kicker and the status pill. That was chosen back when printing was forced to
// grayscale; it now prints in colour, and both elements read correctly either way.

window.DACS_WS_INK = '#201e1d';

// Payment method → printable label. Self-contained here (this file loads on
// every page); expenses-module.js has its own copy for on-screen use.
window.dacsPayMethodLabel = function (v) {
    return ({ cash: 'Cash', gcash: 'GCash', bank_transfer: 'Bank Transfer', cheque: 'Cheque' })[v] || '—';
};

/** The whole stylesheet, as the inner text of a <style> tag. */
window.dacsStatementCSS = function () {
    return `
@import url('https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700;800&display=swap');
*{box-sizing:border-box;margin:0;padding:0;}
body{font-family:'Archivo',system-ui,'Segoe UI',Arial,Helvetica,sans-serif;background:#f3f2f2;color:#201e1d;
     font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased;}
.page{width:210mm;min-height:297mm;margin:24px auto;padding:19mm 17mm 15mm;background:#fff;
      box-shadow:0 2px 16px rgba(32,30,29,.14);display:flex;flex-direction:column;}

/* ── letterhead ── */
/* Vertical rhythm note: A4 at 96dpi is ~1123px tall, and .page reserves 19mm +
   15mm of padding, leaving ~994px of content. The spacing below is tuned so a
   statement with a full letterhead, the contract band and ~12 entry rows still
   lands on ONE page. Loosen these and the signature block drops to page 2. */
.ws-hd{display:flex;justify-content:space-between;align-items:flex-start;gap:32px;
       border-bottom:2px solid #201e1d;padding-bottom:14px;}
.ws-hd-l{display:flex;flex-direction:column;gap:9px;}
/* Uses DACS-LETTERHEAD.png, not DACS-TRANSPARENT.png.
   The original is a 2048x2048 square whose artwork only fills the middle 62.5%
   vertically — 298px of empty canvas above it and 471px below. Raising the CSS
   height on that file just scales the emptiness: at 88px the visible mark was
   only 55px. DACS-LETTERHEAD.png is the same artwork trimmed to its ink bounds
   (1862x1311), so the full 88px is mark. Same CSS height, 1.6x the logo.
   The square original is untouched — ~40 other places use it (favicons, portal
   headers, other print templates) and are laid out for its 1:1 ratio.
   Shared by all five statements (SOA, payroll, expenses, PM, reimbursement). */
.ws-logo{height:88px;width:auto;max-width:240px;object-fit:contain;object-position:left center;display:block;}
.ws-biz{font-size:14px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;line-height:1.3;}
.ws-biz-sub{font-size:10.5px;color:#605d5d;line-height:1.6;margin-top:4px;}
.ws-hd-r{text-align:right;flex-shrink:0;}
.ws-title{font-size:26px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;line-height:1;}
.ws-kicker{font-size:10px;font-weight:600;letter-spacing:.2em;text-transform:uppercase;color:#ec3013;margin-top:8px;}
.ws-meta{font-size:10.5px;color:#605d5d;line-height:1.9;margin-top:12px;}
.ws-meta strong{color:#201e1d;}

/* ── micro label ── */
.ws-lbl{font-size:9px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:#7d7979;}

/* ── info band: cells divided by hairlines, flush to the text edges ── */
.ws-band{display:grid;border-bottom:1px solid #d7d3d3;}
.ws-band>div{padding:13px 20px;border-right:1px solid #d7d3d3;}
.ws-band>div:first-child{padding-left:0;}
.ws-band>div:last-child{padding-right:0;border-right:none;}
.ws-band .ws-lbl{margin-bottom:6px;}
.ws-band-v{font-size:15px;font-weight:700;}
.ws-band-v.sm{font-size:12.5px;font-weight:600;line-height:1.4;}
.ws-band-s{font-size:10.5px;color:#605d5d;margin-top:3px;}
/* Status pill — the same three tints the on-screen badges use (.lc-badge-* in
   expenses-mvp.css): blue while running, green for a clean finish, red only for
   the over-cap alert. All three are filled tints so they read at one weight. */
.ws-pill{display:inline-block;font-size:10px;font-weight:700;letter-spacing:.14em;
         text-transform:uppercase;padding:5px 10px;
         color:#1D4ED8;background:#DBEAFE;}
.ws-pill-ok{color:#157A52;background:#E7F3EC;}
.ws-pill-alert{color:#B4453A;background:#FBECEB;}

.ws-body{flex:1;display:flex;flex-direction:column;margin-top:18px;}
.ws-sec{margin-bottom:8px;}

/* ── entry table ── */
table.ws-tbl{width:100%;border-collapse:collapse;font-size:11.5px;}
table.ws-tbl thead tr{border-bottom:2px solid #201e1d;}
table.ws-tbl th{text-align:left;padding:0 8px 8px;font-size:9px;font-weight:700;
                letter-spacing:.16em;text-transform:uppercase;color:#605d5d;}
table.ws-tbl tbody tr{border-bottom:1px solid #eae9e9;}
/* Row padding is the single biggest lever on total height — every 1px here
   costs ~2px per entry. 7px keeps 11.5px text comfortable while buying back
   ~54px on a nine-row statement. */
table.ws-tbl td{padding:7px 8px;vertical-align:top;}
table.ws-tbl th:first-child,table.ws-tbl td:first-child{padding-left:0;}
table.ws-tbl th:last-child,table.ws-tbl td:last-child{padding-right:0;}
table.ws-tbl tr.ws-tbl-total td{padding:14px 8px;border-top:2px solid #201e1d;border-bottom:none;
                                font-size:10px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;}
table.ws-tbl tr.ws-tbl-total td.ws-r{font-size:17px;letter-spacing:0;text-transform:none;}
.ws-muted{color:#7d7979;}
/* The alignment helpers must out-specify \`table.ws-tbl th\`'s text-align:left,
   or a right-aligned amount column keeps a left-aligned header. */
.ws-r,table.ws-tbl th.ws-r,table.ws-tbl td.ws-r{text-align:right;}
.ws-c,table.ws-tbl th.ws-c,table.ws-tbl td.ws-c{text-align:center;}
.ws-amt,table.ws-tbl td.ws-amt{text-align:right;font-weight:600;}

/* ── totals stack ── */
.ws-tot-wrap{display:flex;justify-content:flex-end;margin-top:14px;}
.ws-tot{width:320px;}
.ws-tot-row{display:flex;justify-content:space-between;font-size:11.5px;padding:5px 0;color:#605d5d;}
.ws-tot-row b{color:#201e1d;font-weight:600;}
.ws-tot-row.rule{border-bottom:1px solid #d7d3d3;}
.ws-grand{display:flex;justify-content:space-between;align-items:baseline;padding:11px 0;
          border-top:2px solid #201e1d;border-bottom:2px solid #201e1d;margin-top:4px;}
.ws-grand .l{font-size:10px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;}
.ws-grand .v{font-size:19px;font-weight:700;}

/* ── contract band (highlighted, sits directly under the info band) ──
   The worker's capped (pakyaw) contract position, mirroring the Worker
   Tracker row in Project Control: agreed total, paid to date, and what is
   STILL TO PAY. The entries table below only ever lists money already paid,
   so without this the statement cannot answer "how much is left?" — which is
   the first thing the payee wants to know, hence the placement and weight.
   Rendered only when the worker actually has a capped contract.

   Colour-coded to the SAME three states as the status pill above it
   (.ws-pill / -ok / -alert), driven by one set of --c* custom properties per
   state: blue while running, green for a clean finish, red for over cap. Tying
   it to the pill means the sheet never shows two different colours for one
   status, and adds no fourth hue to the document.                            */
.ws-contract{--cInk:#1D4ED8; --cBg:#F2F6FE; --cEdge:#CBDDF9; --cTrack:#DBEAFE;
             margin-top:14px;background:var(--cBg);border:1px solid var(--cEdge);
             border-left:5px solid var(--cInk);padding:13px 20px 14px;}
.ws-contract.st-done{--cInk:#157A52; --cBg:#EFF7F2; --cEdge:#C9E3D4; --cTrack:#DCEDE4;}
.ws-contract.st-over{--cInk:#B4453A; --cBg:#FBECEB; --cEdge:#F0D5D2; --cTrack:#F6DEDB;}

.ws-contract-top{display:flex;justify-content:space-between;align-items:baseline;gap:16px;}
.ws-contract .ws-lbl{color:var(--cInk);}
.ws-contract-jobs{font-size:10.5px;color:var(--cInk);font-weight:700;white-space:nowrap;opacity:.85;}
.ws-contract-bar{height:8px;background:var(--cTrack);margin:9px 0 11px;overflow:hidden;}
.ws-contract-fill{height:100%;background:var(--cInk);}
.ws-contract-grid{display:grid;grid-template-columns:1fr 1fr 1.15fr;gap:16px;align-items:end;}
.ws-contract-cell .k{font-size:9px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;
                     color:#7d7979;display:block;margin-bottom:5px;}
.ws-contract-cell .v{font-size:14px;font-weight:700;color:#201e1d;white-space:nowrap;
                     font-variant-numeric:tabular-nums;}
/* The balance is the headline of this band — set apart, larger, and the only
   figure carrying the state colour, so it reads before the two it derives from. */
.ws-contract-cell.due{border-left:1px solid var(--cEdge);padding-left:16px;}
.ws-contract-cell.due .k{color:var(--cInk);}
.ws-contract-cell.due .v{font-size:20px;letter-spacing:-.01em;color:var(--cInk);}

/* ── grey summary panel ── */
.ws-panel{display:grid;grid-template-columns:1fr 1fr;gap:28px;background:#eae9e9;padding:14px 22px;margin-top:16px;}
.ws-panel .ws-lbl{margin-bottom:8px;}
.ws-kv{display:grid;grid-template-columns:auto 1fr;gap:5px 14px;font-size:11.5px;}
.ws-kv .k{color:#7d7979;}
.ws-kv .v{font-weight:600;}
.ws-split{display:grid;grid-template-columns:1fr auto auto;gap:5px 14px;font-size:11.5px;}
.ws-split .k{color:#7d7979;}
.ws-split .n{color:#7d7979;text-align:right;}
.ws-split .v{font-weight:600;text-align:right;}
.ws-modes{font-size:11.5px;line-height:1.9;color:#605d5d;}
.ws-modes .on{color:#201e1d;font-weight:700;text-decoration:underline;}
.ws-modes .sep{color:#bab6b6;}

/* ── note, boxed acknowledgement ── */
.ws-note{border-left:2px solid #ec3013;padding:2px 0 2px 16px;margin-top:24px;}
.ws-note-t{font-size:11.5px;line-height:1.6;color:#444141;}
.ws-box{border:1px solid #d7d3d3;padding:20px 22px;margin-top:24px;}
.ws-box p{font-size:12px;line-height:1.65;color:#444141;}
.ws-box strong{color:#201e1d;}

/* ── stat tiles ── */
.ws-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:28px;}
.ws-stat{border-top:2px solid #201e1d;padding-top:12px;}
.ws-stat .l{font-size:9px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:#7d7979;}
.ws-stat .v{font-size:17px;font-weight:700;margin-top:6px;}

/* ── signature row ── */
.ws-signs{display:grid;grid-template-columns:repeat(3,1fr);gap:32px;margin-top:26px;}
.ws-sign-sp{height:26px;}
.ws-sign-l{border-top:1px solid #201e1d;padding-top:8px;font-size:9.5px;letter-spacing:.14em;
           text-transform:uppercase;color:#7d7979;}
.ws-sign-n{font-size:11px;font-weight:600;margin-top:2px;}

/* ── footer rule ── */
.ws-foot{border-top:1px solid #d7d3d3;margin-top:14px;padding-top:10px;display:flex;
         justify-content:space-between;gap:16px;font-size:9px;letter-spacing:.12em;
         text-transform:uppercase;color:#9b9797;}

/* ── receipt appendix (kept from the old summary — proof of payment) ── */
.ws-rcpt-card{border:1px solid #d7d3d3;padding:14px 16px;margin-top:12px;}
.ws-rcpt-hd{display:flex;justify-content:space-between;align-items:baseline;gap:12px;
            border-bottom:1px solid #eae9e9;padding-bottom:8px;margin-bottom:10px;}
.ws-rcpt-no{font-size:10px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;}
.ws-rcpt-meta{font-size:10.5px;color:#605d5d;}
.ws-rcpt-imgs{display:flex;flex-wrap:wrap;gap:8px;}
.ws-rcpt-imgs img{width:148px;height:110px;object-fit:cover;border:1px solid #d7d3d3;display:block;}
.ws-rcpt-none{font-size:10.5px;color:#ae1800;}

@media print{
  body{background:#fff;}
  /* @page (print-utils' global rule) supplies the sheet margin — the page box
     itself goes edge to edge so the inset isn't applied twice. */
  .page{width:100%;min-height:0;margin:0;padding:0;box-shadow:none;}
  tr,.ws-signs,.ws-panel,.ws-box,.ws-stats,.ws-tot-wrap,.ws-note,.ws-rcpt-card,.ws-contract{
      break-inside:avoid;page-break-inside:avoid;}
  thead{display:table-header-group;}
}`;
};

/**
 * Letterhead: logo + business block on the left, document title + reference on
 * the right.  o = { title, kicker, bizName, bizAddr, bizTin, meta:[{k,v}] }
 * Everything is escaped EXCEPT `title`, which takes raw HTML so the document
 * name can break across two lines ('Payroll<br>Summary') — pass a literal, never
 * a database value.
 */
window.dacsStatementHead = function (o) {
    const e = s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const sub = [o.bizAddr, o.bizTin ? 'TIN ' + o.bizTin : ''].filter(Boolean).map(e).join('<br>');
    const meta = (o.meta || []).map(m => e(m.k) + ' <strong>' + e(m.v) + '</strong>').join('<br>');
    return `<div class="ws-hd">
  <div class="ws-hd-l">
    <img class="ws-logo" src="${window.location.origin}/assets/images/DACS-LETTERHEAD.png" alt="DAC'S Building Design Services" onerror="this.src='${window.location.origin}/assets/images/DACS-TRANSPARENT.png'">
    <div>
      <div class="ws-biz">${e(o.bizName)}</div>
      ${sub ? `<div class="ws-biz-sub">${sub}</div>` : ''}
    </div>
  </div>
  <div class="ws-hd-r">
    <div class="ws-title">${o.title}</div>
    ${o.kicker ? `<div class="ws-kicker">${e(o.kicker)}</div>` : ''}
    ${meta ? `<div class="ws-meta">${meta}</div>` : ''}
  </div>
</div>`;
};

/** Pill classes for a contract status label: green for a clean finish, red for
 *  the over-cap alert, neutral outline for anything still in progress. */
window.dacsStatusPillClass = function (label) {
    const s = String(label || '').toLowerCase();
    if (s.indexOf('over') >= 0)      return 'ws-pill ws-pill-alert';
    if (s.indexOf('completed') >= 0) return 'ws-pill ws-pill-ok';
    return 'ws-pill';
};

// ── Contract position, shared by BOTH Statements of Account ────────────
// Project Control's SOA (printWorkerLaborSOA, invoice-module.js) and Project
// Management's (_pmContractSOA, pm-admin.js) are the same document for two
// different ledgers. The contract band and its status pill live here so the two
// can never drift into stating a worker's position differently.
//
// `daily` is a DAILY BASIS contract (migration 0063): UNCAPPED. There is no
// ceiling to be remaining of and none to be a percentage of, so the band states
// paid-to-date alone. It must never print an "Over cap" — the bug this replaced
// showed "Lampas / Over cap ₱2,000.00" under "Napagkasunduan ₱0.00", which is a
// contract document claiming a worker was overpaid against nothing.
//
//   st = { jobs, agreed, paid, daily }
window.dacsContractStat = function (st) {
    const jobs   = Number((st && st.jobs) || 0);
    const daily  = !!(st && st.daily);
    const agreed = daily ? 0 : Number((st && st.agreed) || 0);
    const paid   = Number((st && st.paid) || 0);
    const remaining = daily ? 0 : agreed - paid;
    const pct = (!daily && agreed > 0) ? Math.min(100, Math.max(0, paid / agreed * 100)) : 0;
    let label = '';
    if (daily && jobs)              label = 'Daily basis';
    else if (agreed > 0 && paid >= agreed) label = paid > agreed ? 'Over cap' : 'Completed';
    else if (agreed > 0)            label = 'Ongoing · ' + Math.round(pct) + '%';
    return { jobs, agreed, paid, remaining, pct, daily, label,
             over: !daily && remaining < 0,
             done: !daily && agreed > 0 && paid >= agreed && remaining >= 0 };
};

/** The Kontrata / Contract band. '' when there is nothing honest to state. */
window.dacsContractBand = function (st) {
    const s = window.dacsContractStat(st);
    // A plain payroll worker has no contract at all: no agreed total, no balance,
    // so the band is omitted rather than printed with zeros.
    if (!s.jobs || (!s.daily && !(s.agreed > 0))) return '';
    const fmt = n => '&#8369;&nbsp;' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const jobsLbl = s.jobs + ' ' + (s.jobs === 1 ? 'trabaho / job' : 'trabaho / jobs');
    if (s.daily) {
        // No bar: a bar implies a target. Uncapped work has none, so the band
        // reports the running total and says plainly that no total was agreed.
        return `
  <div class="ws-contract">
    <div class="ws-contract-top">
      <div class="ws-lbl">Kontrata / Contract</div>
      <div class="ws-contract-jobs">${jobsLbl} · arawan / daily basis</div>
    </div>
    <div class="ws-contract-grid">
      <div class="ws-contract-cell"><span class="k">Kabuuang kontrata / Contract</span><span class="v">Walang takda / No agreed total</span></div>
      <div class="ws-contract-cell"><span class="k">Nabayaran na / Paid to date</span><span class="v">${fmt(s.paid)}</span></div>
      <div class="ws-contract-cell due"><span class="k">Batayan / Basis</span><span class="v">Arawan / Daily</span></div>
    </div>
  </div>`;
    }
    // Colour state is keyed off the SAME numbers the pill uses, so the band and
    // the pill above it can never show two colours for one status.
    const bandState = s.over ? ' st-over' : (s.done ? ' st-done' : '');
    const dueLabel  = s.over ? 'Lumampas / Over cap'
                    : s.done ? 'Wala nang bayarin / Nothing left'
                    : 'Natitira / Still to pay';
    const bandNote  = s.over ? 'lumampas / over cap' : 'nabayaran / paid';
    return `
  <div class="ws-contract${bandState}">
    <div class="ws-contract-top">
      <div class="ws-lbl">Kontrata / Contract</div>
      <div class="ws-contract-jobs">${jobsLbl} · ${Math.round(s.pct)}% ${bandNote}</div>
    </div>
    <div class="ws-contract-bar"><div class="ws-contract-fill" style="width:${s.pct.toFixed(1)}%;"></div></div>
    <div class="ws-contract-grid">
      <div class="ws-contract-cell"><span class="k">Kabuuang kontrata / Contract</span><span class="v">${fmt(s.agreed)}</span></div>
      <div class="ws-contract-cell"><span class="k">Nabayaran na / Paid to date</span><span class="v">${fmt(s.paid)}</span></div>
      <div class="ws-contract-cell due"><span class="k">${dueLabel}</span><span class="v">${fmt(Math.abs(s.remaining))}</span></div>
    </div>
  </div>`;
};

/** Three ruled signature blocks. items = [{label, name}] */
window.dacsStatementSigns = function (items) {
    const e = s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    return '<div class="ws-signs">' + (items || []).map(it =>
        '<div><div class="ws-sign-sp"></div><div class="ws-sign-l">' + e(it.label) + '</div>'
        + (it.name ? '<div class="ws-sign-n">' + e(it.name) + '</div>' : '')
        + '</div>').join('') + '</div>';
};

/** Footer rule: business on the left, document reference on the right. */
window.dacsStatementFoot = function (left, right) {
    const e = s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    return '<div class="ws-foot"><span>' + e(left) + '</span><span>' + e(right) + '</span></div>';
};

/** The print trigger for every statement — replaces a bare
 *  `window.onload = () => window.print()`.
 *
 *  Statements must come out as ONE page. The spacing in dacsStatementCSS is
 *  tuned for that, but the entry table is unbounded: a worker with twenty
 *  payments will always outgrow a fixed sheet no matter how tight the padding.
 *  So before opening the print dialog this measures the flowed content and, only
 *  if it genuinely overruns A4, shrinks the sheet just enough to fit.
 *
 *  Measured by removing min-height and reading scrollHeight, which is the real
 *  content height including the sheet's own padding — summing children instead
 *  would be wrong, because adjacent margins collapse.
 *
 *  `zoom` (not `transform:scale`) because it reflows the layout, so the print
 *  engine still paginates correctly rather than clipping a scaled layer.
 *  Clamped at MIN so a pathological document degrades to two readable pages
 *  instead of one unreadable one. */
window.dacsStatementPrintScript = function (minScale) {
    const MIN = Number(minScale) || 0.72;
    return '<scr' + 'ipt>(function(){function fit(){try{' +
        'var p=document.querySelector(".page");if(!p){window.print();return;}' +
        'var prev=p.style.minHeight;p.style.minHeight="0";' +
        'var need=p.scrollHeight;p.style.minHeight=prev;' +
        'var avail=Math.round((297/25.4)*96);' +
        'if(need>avail+1){var k=Math.max(' + MIN + ',avail/need);' +
        'p.style.zoom=k;p.setAttribute("data-fit",k.toFixed(3));}' +
        '}catch(e){}window.print();}' +
        'if(document.readyState==="complete")fit();' +
        'else window.addEventListener("load",fit);})();</scr' + 'ipt>';
};

/**
 * "Paraan ng Bayad / Paid via" breakdown — count and peso total per payment
 * method, in the fixed Cash → GCash → Bank Transfer → Cheque order the form
 * offers. Entries saved before migration 0037 have no method and group under
 * "Hindi nakatala"; the block is omitted entirely when none of them do.
 */
window.dacsPayMethodSplit = function (entries, fmtAmt) {
    const order = ['cash', 'gcash', 'bank_transfer', 'cheque', ''];
    const tally = {};
    (entries || []).forEach(p => {
        const k = order.indexOf(p.paymentMethod) >= 0 ? (p.paymentMethod || '') : '';
        if (!tally[k]) tally[k] = { n: 0, sum: 0 };
        tally[k].n++;
        tally[k].sum += Number(p.totalSalary) || 0;
    });
    const rows = order.filter(k => tally[k]).map(k =>
        '<span class="k">' + (k ? window.dacsPayMethodLabel(k) : 'Hindi nakatala') + '</span>'
        + '<span class="n">' + tally[k].n + ' entry</span>'
        + '<span class="v">' + fmtAmt(tally[k].sum) + '</span>');
    return rows.length ? '<div class="ws-split">' + rows.join('') + '</div>' : '';
};

/** Deterministic document reference — same worker, same year → same number on
 *  every reprint. Not a database sequence; the SOA/invoice numbers that ARE
 *  sequential come from _generateInvoiceNo() in invoice-module.js. */
window.dacsStatementRef = function (prefix, seed) {
    let h = 0;
    String(seed || '').toUpperCase().split('').forEach(c => { h = (h * 31 + c.charCodeAt(0)) >>> 0; });
    return prefix + '-' + new Date().getFullYear() + '-' + String(h % 10000).padStart(4, '0');
};
