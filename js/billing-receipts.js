// ═════════════════════════════════════════════════
// Billing Periods — Acknowledgement Receipts (migration 0114).
//
// Two documents, both owner-only, both opened from Project Control → Billing
// Periods:
//   · Acknowledgement Receipt: one per client billing period. Saved with a
//     permanent AR-YYYYMM-NNN number. The amount is ALWAYS that period's Fund
//     Allocated, and the server reads it: nothing here sends an amount. If
//     Fund Allocated changes, the old receipt is voided with a reason, stays on
//     record, and a new one is issued with a new number.
//   · Overall Billing Acknowledgement: one grand total for the project's client
//     billings. Not saved and not numbered; it always shows the current total.
//
// The Billing Request page is a different document and lives in
// portal-app.compiled.js (_pcBillingRequestHTML). Only its "set the percentage"
// window and the one formula for the requested amount are here.
//
// OUTSIDE THE MONEY MODEL. Nothing here writes an expense, payroll row, invoice,
// payment, budget or billing period, and nothing may feed a receipt into Spent /
// Earned / Profit. This file is the ONLY caller of the bar_* server functions.
//
// Works in a browser (window.BillingReceipts); tests load it in a sandbox with
// a pretend window (tests/billing-receipts.test.js).
// ═════════════════════════════════════════════════
(function (root) {
    'use strict';

    const HOUSE_NAME = "DAC'S Building Design Services";

    // ── Pure half ──────────────────────────────────────────

    const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g,
        (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    const num = (value) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
    const cents = (value) => Math.round(num(value) * 100);
    const money = (value) => '₱' + num(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    // A date key is built from local parts: the Philippines is UTC+8, so a UTC
    // key rolls back a day.
    function todayKey() {
        const d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function formatDate(key) {
        const parts = String(key || '').split('-').map(Number);
        if (parts.length < 3 || parts.some((p) => !p)) return String(key || '');
        return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    }

    function paymentLines(pd) {
        const p = pd || {};
        // 0146: copied from the billing's own payment, which holds no account number or name.
        if (p.from === 'billing') { const via = paidLine({ method: p.method, bank: p.bank }); return via ? [['Payment Via', via]] : []; }
        // 0138 / 0141: cash and cheque have no account to print.
        if (p.method === 'cash') return [['Payment Via', 'Cash']];
        if (p.method === 'cheque') return [['Payment Via', 'Cheque']];
        if (p.method === 'gcash') {
            if (!p.gcashNumber && !p.gcashName) return [];
            return [['Payment Via', 'GCash'], ['GCash No.', p.gcashNumber || '—'], ['Account Name', p.gcashName || '—']];
        }
        if (!p.bank && !p.accountNo && !p.accountName) return [];
        // A bank prints the owner's way (sample of 20 Nov 2026): the bank's name, the transfer
        // account number and the account name. No Branch line.
        return [['Payment Via', p.bank || 'Bank Transfer'], ['Bank Transfer No.', p.accountNo || '—'], ['Account Name', p.accountName || '—']];
    }

    // An amount in words, as a receipt states it: "One Hundred Sixty-Nine Thousand Pesos Only",
    // centavos as "and 50/100".
    const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
        'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    function underThousand(n) {
        const parts = [];
        if (n >= 100) { parts.push(ONES[Math.floor(n / 100)] + ' Hundred'); n %= 100; }
        if (n >= 20) { parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '')); }
        else if (n > 0) parts.push(ONES[n]);
        return parts.join(' ');
    }
    function pesoWords(amount) {
        const total = Math.abs(cents(amount));
        let pesos = Math.floor(total / 100);
        const centavos = total % 100;
        const groups = [];
        ['', ' Thousand', ' Million', ' Billion'].forEach((scale) => {
            const chunk = pesos % 1000;
            if (chunk) groups.unshift(underThousand(chunk) + scale);
            pesos = Math.floor(pesos / 1000);
        });
        const whole = Math.floor(total / 100);
        return (groups.join(' ') || 'Zero') + (whole === 1 ? ' Peso' : ' Pesos')
            + (centavos ? ' and ' + String(centavos).padStart(2, '0') + '/100' : '') + ' Only';
    }

    // The automatic item line (0117 / 0116) carries the payment date and reference
    // ("<billing> · Payment received (Nov 20, 2026) · Ref. X"). Layout C (owner, 22 Nov
    // 2026) prints those as plain rows under Payment Details, so on the PAGE only they
    // are lifted out of the line. A line the owner typed differently prints as typed,
    // and nothing saved changes.
    const AUTO_LINE = /^(?:(.*?) · )?Payment received \(([A-Z][a-z]{2} \d{1,2}, \d{4})\)(?: · Ref\. (.+))?$/;
    function splitLine(label, paidOn, reference) {
        const text = String(label || '');
        const m = text.match(AUTO_LINE);
        const ref = String(reference == null ? '' : reference).trim();
        const date = paidOn ? formatDate(paidOn) : '';
        if (!m || (date && m[2] !== date) || (ref && (m[3] || '') !== ref)) {
            return { item: text, paidText: date, reference: ref };
        }
        return { item: m[1] || 'Payment received', paidText: m[2], reference: m[3] || '' };
    }

    const STYLE = '*{box-sizing:border-box}'
        + "body{margin:0;background:#fff;color:#1a1d1b;font:12.5px/1.55 Inter,Arial,Helvetica,sans-serif}"
        + '.page{position:relative;max-width:210mm;margin:0 auto;padding:15mm 17mm 12mm;display:flex;flex-direction:column;min-height:297mm}'
        + '.noprint{margin:12px;padding:8px 16px;border:1px solid #1a5c3a;border-radius:8px;background:#1a5c3a;color:#fff;font:inherit;font-weight:600;cursor:pointer}'
        // Logo big on the left, company name and address beside it (owner, 22 Nov 2026).
        + '.company-block{display:flex;align-items:center;gap:22px;text-align:left}'
        + '.logo{display:block;flex:none;height:120px;width:auto;object-fit:contain}'
        + '.company-text{display:flex;flex-direction:column;gap:4px;min-width:0}'
        + ".company{margin:0;font:800 19px/1.25 Archivo,Inter,Arial,sans-serif;letter-spacing:.04em;text-transform:uppercase}"
        + '.company-sub{color:#565d59;font-size:11.5px}'
        + '.rule{margin-top:18px;border-top:1px solid #1a1d1b;border-bottom:1px solid #1a1d1b;height:4px}'
        + ".heading h1{margin:20px 0 0;text-align:center;color:#1d6b46;font:800 18px/1.3 Archivo,Inter,Arial,sans-serif;letter-spacing:.18em}"
        + '.meta{display:flex;justify-content:space-between;gap:24px;margin-top:16px}.meta span{color:#565d59}'
        + 'table{width:100%;margin-top:20px;border-collapse:collapse}'
        + 'th{padding:8px 10px;border-top:1px solid #1a1d1b;border-bottom:1px solid #1a1d1b;font-size:10px;font-weight:700;letter-spacing:.1em;text-align:left;text-transform:uppercase;white-space:nowrap}'
        + 'td{padding:11px 10px;border-bottom:1px solid #dfe5e1;vertical-align:top}'
        + '.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.mid{text-align:center}.strong{font-weight:700}'
        + '.total{display:flex;justify-content:flex-end;gap:28px;padding:9px 10px 0;font-weight:700}.total .value{min-width:150px;text-align:right;padding-bottom:4px;border-bottom:3px double #1a1d1b;font-variant-numeric:tabular-nums}'
        + '.words{margin-top:8px;color:#565d59;font-size:11px}.words em{color:#1a1d1b}'
        + '.pay{margin-top:26px}'
        + '.lbl{padding-bottom:6px;border-bottom:1px solid #dfe5e1;color:#3f4642;font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase}'
        + '.pay table{margin-top:0}.pay td{padding:6px 0;border:0}.pay td:first-child{width:170px;color:#565d59}.pay tr:last-child td{border-bottom:1px solid #dfe5e1}'
        + '.spacer{flex:1;min-height:48px}'
        + '.signs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:64px;align-items:end}'
        + '.sign,.payer{text-align:center}'
        + '.sign .stamp{display:block;height:42px;width:auto;max-width:85%;margin:0 auto 2px;object-fit:contain}.payer .blank{height:44px}'
        + '.who{padding-top:6px;border-top:1px solid #1a1d1b;font-weight:700}.sign .stamp+.who{margin-top:0}'
        + '.sign .org{color:#565d59;font-size:10.5px}'
        + '.line{color:#565d59;font-size:10px;letter-spacing:.12em;text-transform:uppercase}'
        + '.foot{margin-top:28px;padding-top:10px;border-top:1px solid #dfe5e1;color:#565d59;font-size:9.5px}'
        + '.void-banner{margin-top:18px;padding:12px 16px;border:2px solid #b4453a;border-radius:9px;color:#b4453a;font-weight:700}'
        + '.void-mark{position:absolute;top:38%;left:0;right:0;text-align:center;color:rgba(180,69,58,.16);font-size:130px;font-weight:800;letter-spacing:.1em;transform:rotate(-24deg);pointer-events:none}'
        // Tighter on paper, so a full list of billings still fits one A4 sheet.
        + '@media print{.noprint{display:none}.page{max-width:none;padding:13mm;min-height:290mm}.logo{height:105px}'
        + 'td{padding:7px 10px}.pay{margin-top:18px}.spacer{min-height:28px}.sign,.total,.pay,tr{break-inside:avoid}@page{size:A4 portrait;margin:0}}'
        // Show / hide the company details and the signature (owner, 20 Nov 2026). The switches never print.
        + '.tools{display:flex;align-items:center;flex-wrap:wrap;gap:16px;margin:12px}.tools .noprint{margin:0}.noprint.ghost{background:#fff;color:#1a5c3a}.noprint:disabled{opacity:.6;cursor:wait}'
        + '.tg{display:inline-flex;align-items:center;gap:6px;font-weight:600;cursor:pointer}'
        + 'body.hide-company .company-block{display:none}body.hide-company .rule{margin-top:0}body.hide-sign .sign{display:none}body.hide-sign .signs{display:none}'
        + '@media print{.tools{display:none}}'
        // While Download PDF captures the page: exactly one A4 sheet wide and a hair under one tall.
        + 'body.pdf .page{width:794px;max-width:none;min-height:1118px;padding:48px 60px 40px}';
    // Download PDF (owner, 22 Nov 2026): saves the page itself as a file, so no browser
    // date, title or address is printed on it. html2pdf.js comes off the CDN on first press.
    // The page's button is #dlPdf and the sheet is .page; body.pdf is set while it is captured.
    // Both Billing Requests (Project Control and Project Management, 11 Dec 2026) use it
    // too, with their own file name; without one the file is named after the window title.
    // scrollX/Y 0: otherwise the picture is shifted down by however far the page is scrolled.
    function downloadScript(fileName) {
        const clean = String(fileName == null ? '' : fileName).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
        const name = clean ? JSON.stringify(clean) : "(document.title||'Acknowledgement Receipt')";
        return "<script>(function(){var b=document.getElementById('dlPdf');if(!b)return;"
            + "function run(){var page=document.querySelector('.page');document.body.classList.add('pdf');"
            + "return window.html2pdf(page,{margin:0,filename:" + name + "+'.pdf',"
            + "image:{type:'jpeg',quality:0.98},html2canvas:{scale:2,useCORS:true,backgroundColor:'#ffffff',scrollX:0,scrollY:0},"
            + "jsPDF:{unit:'mm',format:'a4',orientation:'portrait'}})"
            + ".then(function(){document.body.classList.remove('pdf')},function(e){document.body.classList.remove('pdf');throw e})}"
            + "b.addEventListener('click',function(){b.disabled=true;var t=b.textContent;b.textContent='Preparing…';"
            + "var ready=window.html2pdf?Promise.resolve():new Promise(function(ok,no){var s=document.createElement('script');"
            + "s.src='https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';s.onload=ok;"
            + "s.onerror=function(){no(new Error('load'))};document.head.appendChild(s)});"
            + "ready.then(run).catch(function(){alert('The PDF could not be made. Check the internet connection, or use Print / Save PDF.')})"
            + ".then(function(){b.disabled=false;b.textContent=t})});})();</" + "script>";
    }
    const DOWNLOAD_SCRIPT = downloadScript();
    // Remembered in this browser only; a browser that blocks storage just starts with both shown.
    const TOGGLE_SCRIPT = "<script>(function(){var k='dacs.receipt.hide',v={};"
        + "try{v=JSON.parse(localStorage.getItem(k)||'{}')||{}}catch(e){v={}}"
        + "[['company','tglCompany'],['sign','tglSign']].forEach(function(p){var el=document.getElementById(p[1]);if(!el)return;"
        + "var hide=!!v[p[0]];el.checked=!hide;document.body.classList.toggle('hide-'+p[0],hide);"
        + "el.addEventListener('change',function(){v[p[0]]=!el.checked;document.body.classList.toggle('hide-'+p[0],!el.checked);"
        + "try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}});});})();</" + "script>";

    // The buttons and switches above the sheet; they never print.
    const TOOLS_HTML = '<div class="tools"><button type="button" class="noprint" id="dlPdf">Download PDF</button>'
        + '<button type="button" class="noprint ghost" onclick="window.print()">Print / Save PDF</button>'
        + '<label class="tg"><input type="checkbox" id="tglCompany" checked> Company details</label>'
        + '<label class="tg"><input type="checkbox" id="tglSign" checked> Signature</label></div>';

    // Layout C (owner, 22 Nov 2026): centred letterhead, one receipt sentence, a plain
    // # / Description / Amount table, Payment Details as plain rows (the reference is an
    // ordinary row, never highlighted), then Paid by / Received by.
    const amountCell = (value) => num(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    function pageHTML(o) {
        const business = o.business || {};
        const name = String(business.name || '').trim() || HOUSE_NAME;
        const sub = [business.address, business.tin ? 'TIN: ' + business.tin : ''].filter(Boolean).join(' · ');
        const saved = paymentLines(o.payment);
        // Payment date and Reference No. first, then how it was paid (Payment Via, number, account name).
        const payment = (o.payRows || []).concat(saved.slice(0, 1)).concat(saved.slice(1).reverse());
        const logo = root.location ? root.location.origin + '/assets/images/DACS-TRANSPARENT.png' : '';
        // DAC's e-signature, the same stamp the Invoice module's "e-signature" option prints.
        const stamp = root.location ? root.location.origin + '/assets/images/dacs-signature.png' : '';
        return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + esc(o.windowTitle) + '</title>'
            + '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&amp;family=Archivo:wght@800&amp;display=swap">'
            + '<style>' + STYLE + '</style></head><body>'
            + TOOLS_HTML
            + '<div class="page">' + (o.isVoid ? '<div class="void-mark">VOID</div>' : '')
            + '<div class="company-block">' + (logo ? '<img class="logo" alt="" src="' + esc(logo) + '" onerror="this.style.display=\'none\'">' : '')
            + '<div class="company-text"><h2 class="company">' + esc(name) + '</h2>' + (sub ? '<div class="company-sub">' + esc(sub) + '</div>' : '') + '</div></div>'
            + '<div class="rule"></div>'
            + '<div class="heading"><h1>' + esc(o.heading) + '</h1></div>'
            + '<div class="meta">' + o.meta.map((m) => '<div><span>' + esc(m[0]) + ': </span><strong>' + esc(m[1]) + '</strong></div>').join('') + '</div>'
            + (o.isVoid ? '<div class="void-banner">VOID. Reason: ' + esc(o.voidReason || '') + '</div>' : '')
            + o.tableHtml
            + '<div class="total"><span class="label">' + esc(o.totalLabel) + '</span><span class="value">' + esc(money(o.total)) + '</span></div>'
            + '<div class="words">Amount in words: <em>' + esc(pesoWords(o.total)) + '</em></div>'
            + (payment.length ? '<div class="pay"><div class="lbl">Payment Details</div><table><tbody>'
                + payment.map((row) => '<tr><td>' + esc(row[0]) + '</td><td>' + esc(row[1]) + '</td></tr>').join('') + '</tbody></table></div>' : '')
            + '<div class="spacer"></div>'
            + '<div class="signs"><div class="payer"><div class="blank"></div><div class="who">' + esc(o.receivedFrom) + '</div><div class="line">Paid by</div></div>'
            + '<div class="sign">' + (stamp ? '<img class="stamp" alt="" src="' + esc(stamp) + '" onerror="this.style.display=\'none\'">' : '') + '<div class="who">' + esc(o.receivedBy) + '</div><div class="org">' + esc(name) + '</div><div class="line">Received by</div></div></div>'
            + '<div class="foot">This is an Acknowledgement Receipt and is not valid as an Official Receipt.</div>'
            + '</div>' + TOGGLE_SCRIPT + DOWNLOAD_SCRIPT + '</body></html>';
    }

    function receiptHTML(r) {
        const line = splitLine(r.billing_label, r.paid_on, r.payment_reference);
        const payRows = [];
        if (line.paidText) payRows.push(['Payment Date', line.paidText]);
        if (line.reference) payRows.push(['Reference No.', line.reference]);
        return pageHTML({
            windowTitle: 'Acknowledgement Receipt ' + r.receipt_no,
            heading: 'ACKNOWLEDGEMENT RECEIPT',
            meta: [['AR No.', r.receipt_no], ['Date', formatDate(r.issued_on)]],
            business: r.business, payment: r.payment_details, payRows, receivedFrom: r.received_from, receivedBy: r.received_by,
            isVoid: !!r.voided_at, voidReason: r.void_reason,
            tableHtml: '<table><thead><tr><th style="width:36px">#</th><th>Description</th><th class="num" style="width:150px">Amount (PHP)</th></tr></thead>'
                + '<tbody><tr><td>1</td><td>' + esc(line.item) + '</td><td class="num">' + esc(amountCell(r.amount)) + '</td></tr></tbody></table>',
            totalLabel: 'Total', total: r.amount
        });
    }

    // The server's billing labels end in "(Month Year)"; progress billings and partial downpayments carry their number:
    // that is the date order the page lists them in.
    const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    function billingOrder(label) {
        const text = String(label || '');
        const when = text.match(/\((\w+) (\d{4})\)$/);
        const number = text.match(/(?:Progress Billing|Partial Downpayment) (\d+)/);
        const month = when ? MONTH_NAMES.indexOf(when[1].toLowerCase()) : -1;
        return [when ? Number(when[2]) : 9999, month < 0 ? 99 : month, number ? Number(number[1]) : 0];
    }
    const byBillingDate = (a, b) => {
        const x = billingOrder(a.label), y = billingOrder(b.label);
        return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    };

    // Proof of Payments has its own layout (owner, 20 Dec 2026: Option A of the redesign, without
    // its payment bar): the title, the total in a panel framed like the logo, then the billings,
    // each with how it was paid. The Acknowledgement Receipt keeps layout C above.
    // Montserrat is the logo's own lettering. No font-stretch or blend effects: Download PDF
    // draws the page with html2canvas, which skips them.
    const PROOF_FONTS = 'https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,400;0,600;1,400&amp;family=Montserrat:wght@600;700&amp;display=swap';
    const PROOF_STYLE = '*{box-sizing:border-box}'
        + 'body{margin:0;background:#fff;color:#1a1d1b;font:13.5px/1.5 Inter,Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}'
        + 'h1,h2,dl,dd{margin:0}'
        + '.page{display:flex;flex-direction:column;gap:24px;max-width:210mm;min-height:297mm;margin:0 auto;padding:44px 60px 36px}'
        + '.company-block{display:flex;align-items:center;gap:24px;padding-bottom:20px;border-bottom:1px solid #c9d3cd}'
        + '.logo{display:block;flex:none;height:92px;width:auto}'
        + '.company-text{display:flex;flex-direction:column;gap:4px;min-width:0}'
        + '.company,.title h1,.sum,.pct{font-family:Montserrat,Inter,Arial,sans-serif}'
        + '.company{font-size:18px;line-height:1.3;font-weight:700}.company-sub{color:#565d59;font-size:12.5px}'
        + '.title{display:flex;justify-content:space-between;align-items:flex-end;gap:32px}'
        + '.title h1{flex:none;color:#134428;font-size:34px;line-height:1.2;font-weight:600;letter-spacing:-.01em;white-space:nowrap}'
        + '.title dl{display:grid;grid-template-columns:auto minmax(0,auto);gap:2px 14px;min-width:0}'
        + 'dt{color:#565d59}dd{font-weight:600;overflow-wrap:anywhere}'
        + '.edge{height:16px;border:2px solid #1a5c3a}.edge.top{border-bottom:0;border-radius:4px 4px 0 0}.edge.bottom{border-top:0;border-radius:0 0 4px 4px}'
        + '.panel-in{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;padding:4px 24px}'
        + '.cap{color:#1a5c3a;font-weight:600}.sum{margin-top:2px;font-size:40px;line-height:1.15;font-weight:600;letter-spacing:-.015em;white-space:nowrap}'
        + '.words{margin-top:6px;color:#565d59;font-size:12.5px;font-style:italic}'
        + '.share{flex:none;text-align:right}.pct{color:#1a5c3a;font-size:24px;line-height:1.2;font-weight:600}.of{color:#565d59;font-size:12.5px}'
        + '.billings{width:100%;border-collapse:separate;border-spacing:0}'
        + 'th,td{padding:9px 12px;text-align:left;vertical-align:top}th{font-weight:600;white-space:nowrap}'
        + 'thead th{background:#eaf2ec;color:#134428;font-size:12px}'
        + 'tbody td{border-bottom:1px solid #dfe5e1;overflow-wrap:anywhere}tbody td:first-child{color:#565d59}tbody tr:last-child td{border-bottom:0}'
        + 'tfoot th,tfoot td{padding-top:11px;border-top:2px solid #1a5c3a;font-weight:600}'
        + 'th.num,td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}'
        + '.paid{color:#565d59;font-size:12px;line-height:1.45}'
        // Pushes the signatures and the footer to the bottom of the sheet.
        + '.spacer{flex:1}'
        + '.signs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:56px}'
        + '.role,.org{color:#565d59;font-size:12px}.mark{display:flex;align-items:flex-end;height:42px}.stamp{display:block;height:38px;width:auto}'
        + '.who{padding-top:7px;border-top:1px solid #1a1d1b;font-weight:600;overflow-wrap:anywhere}'
        + '.foot{padding-top:10px;border-top:1px solid #dfe5e1;color:#565d59;font-size:12px}'
        // Longer lists (proofSize): tighter, then tighter still, to stay on one A4 sheet. Past that the
        // signatures go to a second sheet, kept clear of its top edge.
        + '.many{gap:18px}.many th,.many td{padding-top:6px;padding-bottom:6px}.long .signs{padding-top:44px}'
        + '.tight{gap:16px}.tight th,.tight td{padding-top:4px;padding-bottom:4px}.tight .logo{height:76px}'
        + '.panel,.signs,tr{break-inside:avoid}'
        + '.tools{display:flex;align-items:center;flex-wrap:wrap;gap:16px;margin:12px}'
        + '.noprint{padding:8px 16px;border:1px solid #1a5c3a;border-radius:8px;background:#1a5c3a;color:#fff;font:inherit;font-weight:600;cursor:pointer}'
        + '.noprint.ghost{background:#fff;color:#1a5c3a}.noprint:disabled{opacity:.6;cursor:wait}'
        + '.tg{display:inline-flex;align-items:center;gap:6px;font-weight:600;cursor:pointer}'
        + 'body.hide-company .company-block{display:none}body.hide-company .page{padding-top:64px}'
        + 'body.hide-sign .sign{display:none}body.hide-sign .signs{display:none}'
        + '@media print{.page{max-width:none;min-height:290mm}@page{size:A4 portrait;margin:0}}'
        + '@media print{.tools{display:none}}'
        // While Download PDF captures the page: exactly one A4 sheet wide and a hair under one tall.
        // It draws figures at their natural width, so equal-width digits would leave the amounts ragged on the right.
        + 'body.pdf .page{width:794px;max-width:none;min-height:1118px}body.pdf .num{font-variant-numeric:normal}';
    // How the client paid one billing, as recorded on its billing period (0142 / 0143): "BPI bank transfer,
    // Ref. 437904"; '' when neither a method nor a reference is recorded. Words only, never an amount.
    const PAID_BY = { gcash: 'GCash', cash: 'Cash', cheque: 'Cheque' };
    function paidLine(pay) {
        const p = pay || {};
        const bank = String(p.bank || '').trim();
        const method = p.method !== 'bank_transfer' ? PAID_BY[p.method] || ''
            : !bank ? 'Bank transfer' : bank + (/bank$/i.test(bank) ? ' transfer' : ' bank transfer');
        const reference = String(p.reference || '').trim();
        return [method, reference && 'Ref. ' + reference].filter(Boolean).join(', ');
    }
    // The billings Proof of Payments lists: each client billing that has Fund Allocated, in date order.
    const paidBillings = (state) => (state.periods || []).filter((p) => cents(p.amount) > 0).slice().sort(byBillingDate);
    // How tightly the list is set, from the height it needs: a row is 40px, 33px (many) or 29px (tight), and a
    // payment line 17.5px, wrapping at about 50 letters. The limits are what one A4 sheet holds with everything on.
    function proofSize(count, paidLines) {
        const lines = paidLines.reduce((sum, line) => sum + Math.ceil(line.length / 50), 0) * 17.5;
        return count * 40 + lines <= 385 ? '' : count * 33 + lines <= 430 ? ' many' : count * 29 + lines <= 466 ? ' many tight' : ' many long';
    }
    const paidLineOf = (state, period) => paidLine((state.payments || {})[period.id]);

    // Every client billing that has Fund Allocated, then the total. Under each name, how that billing was
    // paid (owner, 20 Dec 2026), from state.payments, which Project Control reads and passes to openOverall.
    // Settings' account is not printed: it said GCash for billings paid by bank transfer.
    // Each line, and the total, also prints its share of the contract (owner, 20 Dec 2026). state.contract is the
    // Project Budget, passed to openOverall; a project with no contract amount prints no such column.
    function overallHTML(state, receivedFrom, receivedBy, dateKey) {
        const business = state.business || {};
        const name = String(business.name || '').trim() || HOUSE_NAME;
        const projectName = (state.folder && state.folder.name) || '';
        const rows = paidBillings(state);
        const total = rows.reduce((sum, p) => sum + cents(p.amount), 0) / 100;
        const withShare = cents(state.contract) > 0;
        const paid = (p) => { const line = paidLineOf(state, p); return line ? '<div class="paid">' + esc(line) + '</div>' : ''; };
        const origin = root.location ? root.location.origin : '';
        const pair = (label, value) => '<dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd>';
        const share = (amount) => withShare ? '<td class="num">' + esc(shareOf(amount, state.contract)) + '</td>' : '';
        return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Proof of Payments</title>'
            + '<link rel="stylesheet" href="' + PROOF_FONTS + '"><style>' + PROOF_STYLE + '</style></head><body>' + TOOLS_HTML
            + '<div class="page' + proofSize(rows.length, rows.map((p) => paidLineOf(state, p))) + '">'
            + '<div class="company-block">' + (origin ? '<img class="logo" alt="" src="' + esc(origin) + '/assets/images/DACS-LETTERHEAD.png" onerror="this.style.display=\'none\'">' : '')
            + '<div class="company-text"><div class="company">' + esc(name) + '</div>'
            + (business.address ? '<div class="company-sub">' + esc(business.address) + '</div>' : '')
            + (business.tin ? '<div class="company-sub">TIN: ' + esc(business.tin) + '</div>' : '') + '</div></div>'
            + '<div class="title"><h1>Proof of Payments</h1><dl>' + (projectName ? pair('Project', projectName) : '') + pair('Date', formatDate(dateKey)) + '</dl></div>'
            + '<div class="panel"><div class="edge top"></div><div class="panel-in"><div><div class="cap">Total received</div>'
            + '<div class="sum">' + esc(money(total)) + '</div><div class="words">' + esc(pesoWords(total)) + '</div></div>'
            + (withShare ? '<div class="share"><div class="pct">' + esc(shareOf(total, state.contract)) + '</div><div class="of">of contract</div></div>' : '')
            + '</div><div class="edge bottom"></div></div>'
            + '<table class="billings"><thead><tr><th style="width:48px">#</th><th>Description</th>'
            + (withShare ? '<th class="num" style="width:130px">% of contract</th>' : '') + '<th class="num" style="width:156px">Amount (PHP)</th></tr></thead><tbody>'
            + rows.map((p, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(p.label) + paid(p) + '</td>' + share(p.amount)
                + '<td class="num">' + esc(amountCell(p.amount)) + '</td></tr>').join('')
            + '</tbody><tfoot><tr><td></td><th scope="row">Total billings</th>' + share(total) + '<td class="num">' + esc(money(total)) + '</td></tr></tfoot></table>'
            + '<div class="spacer"></div>'
            + '<div class="signs"><div class="payer"><div class="role">Paid by</div><div class="mark"></div><div class="who">' + esc(receivedFrom) + '</div></div>'
            + '<div class="sign"><div class="role">Received by</div><div class="mark">'
            + (origin ? '<img class="stamp" alt="" src="' + esc(origin) + '/assets/images/dacs-signature.png" onerror="this.style.display=\'none\'">' : '')
            + '</div><div class="who">' + esc(receivedBy) + '</div><div class="org">' + esc(name) + '</div></div></div>'
            + '<div class="foot">This is an Acknowledgement Receipt and is not valid as an Official Receipt.</div>'
            + '</div>' + TOGGLE_SCRIPT + DOWNLOAD_SCRIPT + '</body></html>';
    }

    // What pressing a billing's button should offer.
    function planFor(state, periodId) {
        const period = (state.periods || []).find((p) => p.id === periodId) || null;
        const own = (state.receipts || []).filter((r) => r.period_id === periodId);
        const live = own.find((r) => !r.voided_at) || null;
        const voided = own.filter((r) => r.voided_at);
        if (!period) return { kind: 'unavailable', live, voided };
        const amount = num(period.amount);
        if (live) return { kind: cents(live.amount) === cents(amount) ? 'issued' : 'changed', period, live, voided, amount };
        if (cents(amount) <= 0) return { kind: 'no_fund', period, voided };
        return { kind: 'new', period, voided, amount };
    }

    // ── Billing Request: where the client pays, and the e-signature ──
    // The owner's layout (14 Dec 2026, from the sample PDF PM-EAA831). Both Billing
    // Requests print these from here: Project Control's (_pcBillingRequestHTML in
    // portal-app.compiled.js) and Project Management's (js/pm-billing-docs.js), so
    // the two pages can never show different accounts.
    // The account is the one every quotation prints (PAYMENT in js/quotation-print.js;
    // tests/pm-billing-docs.test.js keeps the two the same). The card's ?v= tag is the
    // quotation's: bump both when the card is replaced.
    const REQUEST_PAY_TO = {
        bank: 'BDO',
        name: 'CRISTHER DACOME',
        number: '013570037929',
        qr: 'assets/images/bdo-instapay-qr.png?v=20261206a',
        note: 'BDO to BDO transfers are free. Fees may apply for non-BDO transfers.',
        remind: 'Please send proof of payment after every transfer.',
    };
    // Who a Project Management Billing Request comes from, and the InstaPay card printed
    // for each (owner, 15 Dec 2026). Both cards pay into the same BDO account above; only
    // the company name at the top of the card differs. The first is the default, and is
    // what Project Control's request (which passes no company) prints. Each company keeps
    // its own picture: never replace one card with another. Bump a card's ?v= when its
    // picture changes (CV Builders' is the quotation's card: keep its tag in step).
    const REQUEST_FROM = [
        { name: 'CV Builders', qr: REQUEST_PAY_TO.qr },
        { name: 'LACECS', qr: 'assets/images/bdo-instapay-qr-lacecs.png?v=20261215a' },
    ];
    // An unknown or empty name is the default company, so the page never prints a name with no card.
    function requestFrom(name) {
        const wanted = String(name == null ? '' : name).trim().toLowerCase();
        return REQUEST_FROM.find((f) => f.name.toLowerCase() === wanted) || REQUEST_FROM[0];
    }
    // The e-signature printed above the Prepared by name. Bump ?v= when the picture changes.
    const REQUEST_E_SIGN = 'assets/images/E-Sign.jpg?v=20261214a';
    // Screen rules. The page's own .line rule must be position:relative, so the printed
    // name is drawn over the signature's lower edge.
    const REQUEST_EXTRAS_CSS = '.esign{display:block;height:80px;width:auto;max-width:100%;margin:2px auto -24px;mix-blend-mode:multiply}'
        + '.pay{margin-top:20px;border:1px solid #d6dbd8;padding:16px 18px;display:flex;justify-content:space-between;align-items:flex-start;gap:18px}'
        + '.pay-h{font-size:13px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}'
        + '.pay dl{display:grid;grid-template-columns:auto 1fr;column-gap:20px;row-gap:4px;margin:10px 0 0;font-size:12px}'
        + '.pay dt{color:#6b7280;text-transform:uppercase;letter-spacing:.03em}.pay dd{margin:0;font-weight:700}'
        + '.pay-note{margin:12px 0 0;font-size:11px;font-style:italic;color:#4b5563;line-height:1.45}'
        + '.pay-qr{display:block;width:140px;height:auto;flex-shrink:0}';
    // Paper (Print / Save PDF and Download PDF). With many rows (4 or more) the card is
    // smaller, so 7 rows (Project Control, logo letterhead) or 8 (Project Management) still
    // fit one A4 sheet; more continue on a second sheet, never splitting a row or this box.
    function requestExtrasPaperCSS(manyRows) {
        return '.pay{margin-top:12px;padding:10px 14px}.pay-qr{width:' + (manyRows ? 90 : 120) + 'px}'
            + '.esign{height:70px;margin-bottom:-22px}.pay{break-inside:avoid}';
    }
    // Pictures need full addresses (the page is written into a separate, blank window);
    // with no page address (a test window) they are left out and the words stay.
    function requestAsset(rel) {
        return root.location && root.location.origin ? root.location.origin + '/' + rel : '';
    }
    // from: the company the request comes from (REQUEST_FROM); it picks the card only.
    function requestPayBoxHTML(from) {
        const p = REQUEST_PAY_TO;
        const qr = requestAsset(requestFrom(from).qr);
        return '<div class="pay"><div><div class="pay-h">Payment details</div>'
            + '<dl><dt>Bank</dt><dd>' + esc(p.bank) + '</dd><dt>Account name</dt><dd>' + esc(p.name) + '</dd>'
            + '<dt>Account no.</dt><dd>' + esc(p.number) + '</dd></dl>'
            + '<p class="pay-note">' + esc(p.note) + '<br>' + esc(p.remind) + '</p></div>'
            + (qr ? '<img class="pay-qr" alt="BDO InstaPay QR code" src="' + esc(qr) + '" onerror="this.style.display=\'none\'">' : '')
            + '</div>';
    }
    function requestSignHTML() {
        const src = requestAsset(REQUEST_E_SIGN);
        return src ? '<img class="esign" alt="" src="' + esc(src) + '" onerror="this.style.display=\'none\'">' : '';
    }

    // ── Billing Request: the percentage of the contract being requested ──
    function requestAmount(contract, percent) {
        return Math.round(num(contract) * num(percent)) / 100;
    }
    function validPercent(typed) {
        const text = String(typed == null ? '' : typed).trim();
        if (!/^(\d+(\.\d{1,2})?|\.\d{1,2})$/.test(text)) return null;
        const value = Number(text);
        return value > 0 && value <= 100 ? value : null;
    }
    function requestWarning(contract, allocated, amount) {
        const left = cents(contract) - cents(allocated);
        if (cents(amount) <= left) return '';
        if (left <= 0) return 'This project has already billed its full contract, so this request goes over it. You can still continue.';
        return 'This request is over what is left of the contract (' + money(left / 100) + '). You can still continue.';
    }

    // The Prepared by name is kept in this browser only, so it is typed once. A Project
    // Management request's client company (owner, 14 Dec 2026) is kept the same way, one
    // per project, under the key its caller gives (o.companyKey), and so is the company the
    // request is from (o.fromKey, 15 Dec 2026). None of them is saved on the server.
    const PREPARED_BY_KEY = 'dacs.billingRequest.preparedBy';
    function loadKept(key) {
        try { return (root.localStorage && root.localStorage.getItem(key)) || ''; }
        catch (error) { return ''; }
    }
    function saveKept(key, text) {
        const value = String(text == null ? '' : text).trim();
        try {
            if (!root.localStorage) return;
            if (value) root.localStorage.setItem(key, value);
            else root.localStorage.removeItem(key);
        } catch (error) { /* a browser that blocks storage just asks again next time */ }
    }
    function loadPreparedBy() { return loadKept(PREPARED_BY_KEY); }
    function savePreparedBy(name) { saveKept(PREPARED_BY_KEY, name); }

    const MESSAGES = {
        NOT_SIGNED_IN: 'Please sign in again.',
        PROFILE_MISSING: 'Your account could not be found. Please sign in again.',
        INACTIVE: 'This account is switched off.',
        OWNER_ONLY: 'Only owner accounts can do this.',
        NOT_FOUND: 'That billing or project is no longer available. Please refresh.',
        COVER_PERIOD: 'Cover periods do not get an Acknowledgement Receipt.',
        NO_FUND_ALLOCATED: 'This billing has no Fund Allocated yet, so there is nothing to acknowledge.',
        NAME_REQUIRED: 'Please fill in both Received from and Received by.',
        NAME_TOO_LONG: 'That name is too long. Please keep it under 200 characters.',
        REASON_REQUIRED: 'Please write a short reason first.',
        REASON_TOO_LONG: 'That reason is too long. Please keep it under 500 characters.',
        ALREADY_VOID: 'This receipt was already voided. Please press the button again to see the current one.',
        PAID_ON_REQUIRED: 'Please enter the payment date.',
        PAID_ON_FUTURE: 'The payment date cannot be later than today.',
        REFERENCE_TOO_LONG: 'That reference is too long. Please keep it to 100 characters.',
        DESCRIPTION_REQUIRED: 'Please enter a description.',
        DESCRIPTION_TOO_LONG: 'That description is too long. Please keep it to 200 characters.',
        PAID_VIA_REQUIRED: 'Choose how the client paid.',
        PAID_VIA_UNKNOWN: 'That payment account is not on the list. Please refresh and choose again.',
    };
    function refusalText(error) {
        const text = String((error && error.message) || error || '');
        const hit = text.match(/\b(NOT_SIGNED_IN|PROFILE_MISSING|INACTIVE|OWNER_ONLY|NOT_FOUND|COVER_PERIOD|NO_FUND_ALLOCATED|NAME_REQUIRED|NAME_TOO_LONG|REASON_REQUIRED|REASON_TOO_LONG|ALREADY_VOID|PAID_ON_REQUIRED|PAID_ON_FUTURE|REFERENCE_TOO_LONG|DESCRIPTION_TOO_LONG|PAID_VIA_REQUIRED|PAID_VIA_UNKNOWN)\b/);
        if (hit) return MESSAGES[hit[1]];
        if (/_recorded\b/.test(text)) {
            return 'Receipts that print how each billing was paid need database update 0146 applied first.';
        }
        if (/_paid_via\b|\bar_paid_via/.test(text)) {
            return 'Choosing Paid via needs database update 0138 applied first.';
        }
        if (/_described\b|bar_clean_description/.test(text)) {
            return 'Typed receipt descriptions need database update 0118 applied first.';
        }
        if (/_with_payment|payment_reference|\bpaid_on\b/.test(text)) {
            return 'Payment dates on receipts need database update 0117 applied first.';
        }
        if ((error && error.code === 'PGRST202') || /\bbar_[a-z_]+\b|billing_receipt/.test(text)) {
            return 'Acknowledgement Receipts need database update 0114 applied first.';
        }
        return 'Something went wrong: ' + (text || 'unknown error');
    }

    // ── Talking to the server ──────────────────────────────

    const isOwner = () => root.currentUserRole === 'owner';

    async function rpc(name, args) {
        const client = root.sbClient;
        if (!client) throw new Error('Not connected. Please refresh.');
        const { data, error } = await client.rpc(name, args);
        if (error) throw new Error(refusalText(error));
        return data;
    }

    function writeDoc(popup, html) {
        if (!popup || popup.closed) return;
        popup.document.open();
        popup.document.write(html);
        popup.document.close();
    }
    async function guarded(popup, work) {
        try { return await work(); }
        catch (error) { if (popup && !popup.closed) popup.close(); throw error; }
    }

    const actions = {
        // Must run inside the click itself, or the browser blocks the window.
        openWindow() {
            const popup = root.open('', '_blank');
            if (!popup) throw new Error('Please allow pop-ups to open this document.');
            popup.document.write('<p>Preparing…</p>');
            popup.document.close();
            return popup;
        },
        show(popup, receipt) { writeDoc(popup, receiptHTML(receipt)); },
        // payment: { paidOn, reference }, the date the client paid and its reference (0117).
        // description: the item line the owner typed (0118). How it was paid is not sent: the
        // server copies it from the billing period itself (0146), never from Settings.
        issue(popup, periodId, receivedFrom, receivedBy, payment, description) {
            return guarded(popup, async () => {
                const receipt = await rpc('bar_issue_recorded', { p_period: periodId, p_received_from: receivedFrom, p_received_by: receivedBy,
                    p_paid_on: payment.paidOn, p_reference: payment.reference, p_description: description });
                writeDoc(popup, receiptHTML(receipt));
                return receipt;
            });
        },
        reissue(popup, receiptId, reason, receivedFrom, receivedBy, payment, description) {
            return guarded(popup, async () => {
                const receipt = await rpc('bar_reissue_recorded', { p_receipt: receiptId, p_reason: reason, p_received_from: receivedFrom,
                    p_received_by: receivedBy, p_paid_on: payment.paidOn, p_reference: payment.reference, p_description: description });
                writeDoc(popup, receiptHTML(receipt));
                return receipt;
            });
        },
        overall(popup, state, receivedFrom, receivedBy) {
            return guarded(popup, async () => {
                await rpc('bar_set_parties', { p_folder: state.folder.id, p_received_from: receivedFrom, p_received_by: receivedBy });
                writeDoc(popup, overallHTML(state, receivedFrom, receivedBy, todayKey()));
            });
        },
    };

    // ── Dialogs (the app's small lcm- overlay, in the br-dlg look of the Billing Periods
    // screen since 14 Dec 2026: every rule is in css/billing-periods.css) ──

    const OVERLAY_ID = 'brReceiptOverlay';
    const errorLine = '<div data-br-err class="br-err" role="alert" style="display:none;"></div>';

    function notify(message, kind) {
        if (typeof root.showExpNotif === 'function') root.showExpNotif(message, kind);
        else if (kind === 'error') root.alert(message);
    }
    function overlay(title, sub, bodyHtml, footHtml) {
        const old = document.getElementById(OVERLAY_ID);
        if (old) old.remove();
        const ov = document.createElement('div');
        ov.id = OVERLAY_ID;
        ov.className = 'lcm-ov';
        ov.innerHTML = '<div class="lcm-card br-dlg" style="max-width:480px;">'
            + '<div class="lcm-head"><div><h3 class="lcm-title">' + esc(title) + '</h3>'
            + (sub ? '<div class="lcm-sub">' + esc(sub) + '</div>' : '') + '</div>'
            + '<button type="button" class="lcm-x" data-br-close aria-label="Close">&times;</button></div>'
            + '<div class="lcm-body">' + bodyHtml + '</div>'
            + '<div class="lcm-foot">' + footHtml + '</div></div>';
        document.body.appendChild(ov);
        const close = () => ov.remove();
        ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
        ov.querySelectorAll('[data-br-close]').forEach((b) => b.addEventListener('click', close));
        return { ov, close };
    }
    function showErr(ov, message) {
        const el = ov.querySelector('[data-br-err]');
        if (el) { el.textContent = message; el.style.display = ''; }
    }
    const nameField = (id, label, value, placeholder) => '<div><label for="' + id + '" class="br-label">' + esc(label) + '</label>'
        + '<input id="' + id + '" type="text" maxlength="200" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '" class="br-input"></div>';
    // Received from / Received by side by side (one under the other on a phone).
    const nameFields = (state) => '<div class="br-row2">' + nameField('brFrom', 'Received from', state.received_from, 'Client or company name')
        + nameField('brBy', 'Received by', state.received_by, 'Name of the person receiving') + '</div>';
    // Project Control: how this billing was paid, as its receipt will print it (0146).
    function recordedNote(pay) {
        const via = paidLine({ method: (pay || {}).method, bank: (pay || {}).bank });
        return via ? '<div class="br-note">Payment Via on the page: <b>' + esc(via) + '</b>, from this billing. To change it, press Cancel, then the pencil on the billing.</div>'
            : '<div class="br-warn">No payment method is recorded for this billing, so the receipt will not say how it was paid. To add it first, press Cancel, then the pencil on the billing.</div>';
    }
    // The Description box when re-issuing. An old automatic line keeps its billing name but follows
    // the date and reference boxes; a line the owner typed stays as typed.
    function oldLineName(receipt, label) {
        const line = splitLine(receipt.billing_label, receipt.paid_on, receipt.payment_reference);
        if (!receipt.paid_on || line.item === String(receipt.billing_label || '')) return null;
        // "Downpayment" became "Partial Downpayment 1" (0144): the billing's name today.
        const bare = (name) => name.replace(/^Partial Downpayment \d+/, 'Downpayment');
        return bare(line.item) === bare(label) ? label : line.item;
    }
    // Proof of Payments: the billings with no payment recorded, named so the owner can fill them in first.
    function paidNote(state) {
        const rows = paidBillings(state);
        const blank = rows.filter((p) => !paidLineOf(state, p));
        return '<div class="br-note">Each billing prints how it was paid and its reference number, from its billing period.'
            + (blank.length ? ' <b>Nothing recorded for ' + blank.length + ' of ' + rows.length + ':</b> ' + blank.map((p) => esc(p.label)).join(', ')
                + '. To add it, press the pencil on that billing first.' : '') + '</div>';
    }
    // ── Paid via (0138's fixed list; 0141, owner 19 Dec 2026: Project Management only). How the
    // client paid is the payment's own method, chosen on Add payment. The receipt window shows it;
    // a payment without one (older, or sent through the website) is asked once here, and the server
    // saves the pick on the payment. The browser sends only the tag. Nothing is picked at first: a
    // default is how a BDO payment once printed as GCash. ──
    let paidViaCache = null;
    // The list, asked for once a page; a failed ask is asked again next time.
    async function paidViaOptions() {
        if (paidViaCache) return paidViaCache;
        const list = await rpc('ar_paid_via_options', {});
        if (!Array.isArray(list) || !list.length) throw new Error('The list of payment accounts could not be loaded. Please refresh.');
        paidViaCache = list;
        return list;
    }
    const paidViaNumber = (d) => String((d && (d.accountNo || d.gcashNumber)) || '');
    function paidViaFieldHTML(options, selectedKey) {
        return '<fieldset class="br-via"><legend class="br-label">Paid via</legend><div class="br-via-opts">'
            + (options || []).map((o) => {
                const id = 'brVia-' + o.key;
                const number = paidViaNumber(o.details);
                return '<label class="br-via-opt" for="' + esc(id) + '">'
                    + '<input type="radio" name="brVia" id="' + esc(id) + '" value="' + esc(o.key) + '"' + (o.key === selectedKey ? ' checked' : '') + '>'
                    + '<span class="br-via-name">' + esc(o.label) + '</span>'
                    + (number ? '<span class="br-via-no">' + esc(number) + '</span>' : '') + '</label>';
            }).join('') + '</div></fieldset>';
    }
    // via: { options, stored } - stored is the payment's saved method, '' when it has none.
    function paidViaSectionHTML(via) {
        if (via.stored) {
            const o = (via.options || []).find((x) => x.key === via.stored);
            const number = o ? paidViaNumber(o.details) : '';
            return '<div class="br-via-known"><span class="br-label">Paid via</span>'
                + '<span class="br-via-known-v"><b>' + esc(o ? o.label : via.stored) + '</b>' + (number ? ' ' + esc(number) : '') + '</span>'
                + '<span class="br-hint">As recorded on this payment.</span></div>';
        }
        return paidViaFieldHTML(via.options, '')
            + '<div class="br-hint br-via-hint">Saved on this payment, so you won\'t be asked again.</div>';
    }
    function checkPaidVia(key, options) {
        const k = String(key == null ? '' : key);
        return k && (options || []).some((o) => o.key === k) ? { key: k } : { error: MESSAGES.PAID_VIA_REQUIRED };
    }
    // { value } to send: undefined without Paid via (Project Control), null when the payment
    // has its method (the server reads it), else the pick. null (after an error) when nothing is picked.
    function readPaidVia(ov, via) {
        if (!via) return { value: undefined };
        if (via.stored) return { value: null };
        const picked = ov.querySelector('input[name="brVia"]:checked');
        const p = checkPaidVia(picked ? picked.value : '', via.options);
        if (p.error) { showErr(ov, p.error); return null; }
        return { value: p.key };
    }
    // The amount a receipt is for, as one large figure. The colon stays in the text
    // (copy-paste) but is hidden on screen.
    // stale: the receipt's amount no longer matches, so it is shown grey, not green.
    const amountLine = (label, amount, stale) => '<div class="br-amount' + (stale ? ' br-amount-stale' : '') + '"><div class="br-amount-l">' + esc(label) + '<span class="br-colon">:</span></div> '
        + '<div class="br-amount-v">' + esc(money(amount)) + '</div></div>';
    // The payment date (required, never after today) and reference (optional, up to 100 characters).
    function checkPayment(paidOn, reference, today) {
        const date = String(paidOn == null ? '' : paidOn).trim();
        const ref = String(reference == null ? '' : reference).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: MESSAGES.PAID_ON_REQUIRED };
        if (date > today) return { error: MESSAGES.PAID_ON_FUTURE };
        if (ref.length > 100) return { error: MESSAGES.REFERENCE_TOO_LONG };
        return { paidOn: date, reference: ref };
    }
    const paymentFieldsHTML = (paidOn, reference, today) => '<div class="br-row2">'
        + '<div><label for="brPaidOn" class="br-label">Payment date</label>'
        + '<input id="brPaidOn" type="date" value="' + esc(paidOn) + '" max="' + esc(today) + '" class="br-input"></div>'
        + '<div><label for="brRef" class="br-label">Reference no. <span class="br-opt">(optional)</span></label>'
        + '<input id="brRef" type="text" maxlength="100" value="' + esc(reference) + '" placeholder="GCash / bank reference" class="br-input"></div></div>';
    // ops.askPayment (Project Control): the dialog asks for both; otherwise null.
    function readPayment(ov, ops) {
        if (!ops.askPayment) return { skip: true };
        const p = checkPayment(ov.querySelector('#brPaidOn').value, ov.querySelector('#brRef').value, todayKey());
        if (p.error) { showErr(ov, p.error); return null; }
        return p;
    }

    // ── The item line (0118, owner 20 Nov 2026): typed by the owner, pre-filled ──
    // Project Control's automatic line: billing name, payment date, then the reference.
    function paymentLine(label, paidOn, reference) {
        const ref = String(reference == null ? '' : reference).trim();
        return (String(label || '') + ' · Payment received (' + formatDate(paidOn) + ')' + (ref ? ' · Ref. ' + ref : '')).slice(0, 200);
    }
    function checkDescription(text) {
        const v = String(text == null ? '' : text).trim();
        if (!v) return { error: MESSAGES.DESCRIPTION_REQUIRED };
        if (v.length > 200) return { error: MESSAGES.DESCRIPTION_TOO_LONG };
        return { description: v };
    }
    const descriptionFieldHTML = (value) =>
        '<label for="brDesc" class="br-label">Description <span class="br-opt">(prints on the receipt)</span></label>'
        + '<textarea id="brDesc" rows="2" maxlength="200" class="br-input br-textarea">' + esc(value) + '</textarea>';
    // While the box still holds the automatic line, it follows the payment date and reference.
    function bindAutoLine(ov, plan, ops, startAuto) {
        const box = ov.querySelector('#brDesc');
        if (!box || !ops.askPayment) return;
        let last = startAuto;
        const follow = () => {
            const next = ops.autoLine(plan, ov.querySelector('#brPaidOn').value, ov.querySelector('#brRef').value);
            if (box.value === last) box.value = next;
            last = next;
        };
        ['#brPaidOn', '#brRef'].forEach((id) => ov.querySelector(id).addEventListener('input', follow));
    }
    function readDescription(ov) {
        const d = checkDescription(ov.querySelector('#brDesc').value);
        if (d.error) { showErr(ov, d.error); return null; }
        return d.description;
    }
    function readNames(ov) {
        const from = String(ov.querySelector('#brFrom').value || '').trim();
        const by = String(ov.querySelector('#brBy').value || '').trim();
        if (!from || !by) { showErr(ov, MESSAGES.NAME_REQUIRED); return null; }
        return { from, by };
    }
    function voidedList(voided) {
        if (!voided || !voided.length) return '';
        return '<div class="br-voided"><div class="br-section-h">Voided receipts</div>' + voided.map((r) =>
            '<div class="br-voided-row">'
            + '<span><b>' + esc(r.receipt_no) + '</b> · ' + esc(money(r.amount)) + '<br><span class="br-muted">' + esc(r.void_reason) + '</span></span>'
            + '<button type="button" class="lcm-btn" data-br-open="' + esc(r.id) + '">Open</button></div>').join('') + '</div>';
    }
    // Opens the window inside the click, then runs the work; the dialog stays
    // open with the reason if the server refuses.
    function runInWindow(ov, button, close, work) {
        let popup;
        try { popup = actions.openWindow(); } catch (error) { showErr(ov, error.message); return; }
        button.disabled = true;
        Promise.resolve().then(() => work(popup)).then(close).catch((error) => {
            button.disabled = false;
            showErr(ov, error.message);
        });
    }
    function bindVoided(ov, voided) {
        ov.querySelectorAll('[data-br-open]').forEach((button) => button.addEventListener('click', () => {
            const receipt = voided.find((r) => r.id === button.getAttribute('data-br-open'));
            let popup;
            try { popup = actions.openWindow(); } catch (error) { showErr(ov, error.message); return; }
            actions.show(popup, receipt);
        }));
    }
    function messageDialog(title, sub, text) {
        overlay(title, sub, '<div class="br-text">' + esc(text) + '</div>', '<button type="button" class="lcm-btn" data-br-close>Close</button>');
    }

    // 0141: only ops with paidVia (Project Management) show Paid via; Project Control opens at
    // once with no list. The list and the payment's saved method load together first; if either
    // cannot (0138 / 0141 not applied, signed out, offline), the window says why and nothing is sent.
    async function withPaidVia(title, sub, ops, plan, show) {
        if (!ops.paidVia) return show(null);
        let via;
        try {
            const [options, stored] = await Promise.all([paidViaOptions(), ops.paidVia.method(plan)]);
            via = { options, stored: String(stored || '') };
        } catch (error) { messageDialog(title, sub, error.message); return; }
        show(via);
    }

    // ops: who issues and re-issues (Project Control: bar_*; Project Management: js/pm-billing-docs.js)
    // and how the amount is named. Project Control passes PC_OPS, so its wording never changes.
    function issueDialog(state, plan, ops, via) {
        // The reference recorded on the billing starts in the box (Project Control).
        const ref = (plan.pay || {}).reference || '';
        const auto = ops.autoLine(plan, todayKey(), ref);
        const { ov, close } = overlay('Acknowledgement Receipt', plan.period.label,
            amountLine(ops.amountLabel, plan.amount) + nameFields(state)
            + (ops.askPayment ? paymentFieldsHTML(todayKey(), ref, todayKey()) : '')
            + descriptionFieldHTML(auto)
            + (via ? paidViaSectionHTML(via) : recordedNote(plan.pay)) + voidedList(plan.voided) + errorLine,
            '<button type="button" class="lcm-btn" data-br-close>Cancel</button>'
            + '<button type="button" class="lcm-btn primary" id="brGo">Issue Receipt</button>');
        bindVoided(ov, plan.voided);
        bindAutoLine(ov, plan, ops, auto);
        const go = ov.querySelector('#brGo');
        go.addEventListener('click', () => {
            const names = readNames(ov);
            if (!names) return;
            const payment = readPayment(ov, ops);
            if (!payment) return;
            const description = readDescription(ov);
            if (description == null) return;
            const paidVia = readPaidVia(ov, via);
            if (!paidVia) return;
            runInWindow(ov, go, close, async (popup) => {
                const receipt = await ops.issue(popup, plan.period.id, names.from, names.by, payment.skip ? undefined : payment, description, paidVia.value);
                notify('Receipt ' + receipt.receipt_no + ' issued.', 'success');
            });
        });
    }

    function existingDialog(state, plan, ops) {
        const changed = plan.kind === 'changed';
        const canReissue = cents(plan.amount) > 0;
        const note = changed
            ? '<div class="br-warn">This receipt says ' + esc(money(plan.live.amount)) + ', but ' + esc(ops.amountLabel) + ' is now ' + esc(money(plan.amount)) + '. '
              + (canReissue ? 'Void it and issue a new one to match.' : esc(ops.noAmountText)) + '</div>'
            : '';
        const { ov, close } = overlay('Acknowledgement Receipt', plan.period.label,
            '<div class="br-receipt"><div class="br-receipt-no">' + esc(plan.live.receipt_no) + '</div>'
            + '<div class="br-receipt-meta">' + esc(formatDate(plan.live.issued_on)) + ' · Received from ' + esc(plan.live.received_from) + '</div></div>'
            + amountLine('Amount', plan.live.amount, changed) + note + voidedList(plan.voided) + errorLine,
            (canReissue ? '<button type="button" class="lcm-btn' + (changed ? ' primary' : '') + '" id="brReissue">Void and Re-issue</button>' : '')
            + '<button type="button" class="lcm-btn' + (changed ? '' : ' primary') + '" id="brOpen">' + (changed ? 'Open Old Receipt' : 'Open Receipt') + '</button>');
        bindVoided(ov, plan.voided);
        ov.querySelector('#brOpen').addEventListener('click', () => {
            let popup;
            try { popup = actions.openWindow(); } catch (error) { showErr(ov, error.message); return; }
            actions.show(popup, plan.live);
            close();
        });
        const reissue = ov.querySelector('#brReissue');
        if (reissue) reissue.addEventListener('click', () => withPaidVia('Void and Re-issue', plan.live.receipt_no + ' · ' + plan.period.label,
            ops, plan, (via) => reissueDialog(state, plan, ops, via)));
    }

    function reissueDialog(state, plan, ops, via) {
        // Pre-filled from the old receipt, but the billing's own recorded reference comes first: the
        // new receipt prints that billing's payment. The line follows only if it was the automatic one.
        const oldPaidOn = plan.live.paid_on || todayKey();
        const oldRef = (ops.askPayment && (plan.pay || {}).reference) || plan.live.payment_reference || '';
        const oldName = ops.askPayment ? oldLineName(plan.live, plan.period.label) : null;
        const linePlan = oldName ? { ...plan, period: { ...plan.period, label: oldName } } : plan;
        const auto = ops.autoLine(linePlan, oldPaidOn, oldRef);
        const { ov, close } = overlay('Void and Re-issue', plan.live.receipt_no + ' · ' + plan.period.label,
            amountLine('New receipt amount (' + ops.amountLabel + ')', plan.amount)
            + '<label for="brReason" class="br-label">Reason <span class="br-req">(required)</span></label>'
            + '<textarea id="brReason" rows="2" maxlength="500" placeholder="Why is this receipt being replaced?" class="br-input br-textarea"></textarea>'
            + nameFields({ received_from: plan.live.received_from, received_by: plan.live.received_by })
            // Pre-filled from the old receipt; one issued before 0117 has neither, so today and blank.
            + (ops.askPayment ? paymentFieldsHTML(oldPaidOn, oldRef, todayKey()) : '')
            + descriptionFieldHTML(oldName ? auto : plan.live.billing_label || auto)
            // 0141: the payment's method, or the one-time pick (nothing pre-picked) when it has none.
            + (via ? paidViaSectionHTML(via) : recordedNote(plan.pay))
            + '<div class="br-note">The old receipt stays on record, marked void. The new one gets a new number.</div>' + errorLine,
            '<button type="button" class="lcm-btn" data-br-close>Cancel</button>'
            + '<button type="button" class="lcm-btn primary" id="brGo">Void and Issue New Receipt</button>');
        bindAutoLine(ov, linePlan, ops, auto);
        const go = ov.querySelector('#brGo');
        go.addEventListener('click', () => {
            const reason = String(ov.querySelector('#brReason').value || '').trim();
            if (!reason) { showErr(ov, MESSAGES.REASON_REQUIRED); return; }
            const names = readNames(ov);
            if (!names) return;
            const payment = readPayment(ov, ops);
            if (!payment) return;
            const description = readDescription(ov);
            if (description == null) return;
            const paidVia = readPaidVia(ov, via);
            if (!paidVia) return;
            runInWindow(ov, go, close, async (popup) => {
                const receipt = await ops.reissue(popup, plan.live.id, reason, names.from, names.by, payment.skip ? undefined : payment, description, paidVia.value);
                notify('Receipt ' + receipt.receipt_no + ' issued.', 'success');
            });
        });
    }

    // The receipt dialog for a plan of kind new / issued / changed.
    // Opening a receipt already issued needs no list; issuing and re-issuing load it first (Project Management).
    function openReceiptDialog(state, plan, ops) {
        if (plan.kind === 'new') return withPaidVia('Acknowledgement Receipt', plan.period.label, ops, plan, (via) => issueDialog(state, plan, ops, via));
        existingDialog(state, plan, ops);
    }
    const PC_OPS = {
        issue: (...args) => actions.issue(...args),
        reissue: (...args) => actions.reissue(...args),
        amountLabel: 'Fund Allocated',
        noAmountText: 'A new receipt can be issued once this billing has Fund Allocated.',
        // 0117 (owner, 20 Nov 2026): the receipt line gets the payment date and reference.
        askPayment: true,
        // 0118: the Description box starts with this line, which the owner may change.
        autoLine: (plan, paidOn, reference) => paymentLine(plan.period.label, paidOn, reference),
    };

    // ── What the Billing Periods buttons call ──────────────

    async function loadState(project) {
        if (!isOwner()) return null;
        let state;
        try { state = await rpc('bar_state', { p_folder: project.id }); }
        catch (error) { notify(error.message, 'error'); return null; }
        return isOwner() ? state : null;
    }

    // pay: how this billing was paid ({ method, bank, reference } or null), read by Project Control
    // (_pcOpenReceipt) when the button is pressed. For the window only: the server reads its own.
    async function openReceipt(project, periodId, pay) {
        const state = await loadState(project);
        if (!state) return;
        const plan = { ...planFor(state, periodId), pay: pay || null };
        if (plan.kind === 'new' || plan.kind === 'issued' || plan.kind === 'changed') openReceiptDialog(state, plan, PC_OPS);
        else if (plan.kind === 'no_fund') messageDialog('Acknowledgement Receipt', plan.period.label, MESSAGES.NO_FUND_ALLOCATED);
        else messageDialog('Acknowledgement Receipt', '', 'Acknowledgement Receipts are only for client billing periods.');
    }

    // contract: the Project Budget, read by Project Control (_pcOpenOverall) when the button is
    // pressed, for each billing's "% of Contract". payments: how each billing was paid, by billing
    // period id, read with it ({ id: { method, bank, reference } }). This file never reads a table itself.
    async function openOverall(project, contract, payments) {
        const state = await loadState(project);
        if (!state) return;
        const name = state.folder.name || '';
        if (cents(state.total_received) <= 0) {
            messageDialog('Overall Billing Acknowledgement', name, 'None of this project’s client billings has Fund Allocated yet.');
            return;
        }
        state.contract = contract;
        state.payments = payments || {};
        const { ov, close } = overlay('Overall Billing Acknowledgement', name,
            amountLine('Total received', state.total_received) + nameFields(state) + paidNote(state) + errorLine,
            '<button type="button" class="lcm-btn" data-br-close>Cancel</button>'
            + '<button type="button" class="lcm-btn primary" id="brGo">Open Acknowledgement</button>');
        const go = ov.querySelector('#brGo');
        go.addEventListener('click', () => {
            const names = readNames(ov);
            if (!names) return;
            runInWindow(ov, go, close, (popup) => actions.overall(popup, state, names.from, names.by));
        });
    }

    // The share one amount is of another: "50%", "33.33%"; '' when there is no budget.
    function shareOf(part, whole) {
        const w = cents(whole);
        if (!(w > 0)) return '';
        return String(Math.round(cents(part) * 10000 / w) / 100) + '%';
    }
    // What is left of the budget now and after this request, never below zero
    // (o.showRemaining: Project Management's window, owner 18 Nov 2026).
    function requestSummary(contract, allocated, percent) {
        const amount = percent ? requestAmount(contract, percent) : 0;
        const remaining = Math.max(0, cents(contract) - cents(allocated));
        const after = Math.max(0, remaining - cents(amount));
        return { receivedPct: shareOf(allocated, contract), remaining: remaining / 100, remainingPct: shareOf(remaining / 100, contract),
                 amount, after: after / 100, afterPct: shareOf(after / 100, contract) };
    }
    // ── The Billing Request window: restyled 14 Dec 2026 to match the Billing Periods
    // screen (class br-dlg; styles in css/billing-periods.css). Same words and figures
    // as before; only the layout changed. ──
    // One figure row. The colon stays in the text (copy-paste, the tests' reading) but
    // is hidden on screen, where the label and the amount sit apart.
    const figRow = (label, amount, note, extra) => '<div class="br-fig' + (extra ? ' ' + extra : '') + '"><span class="br-fig-l">' + esc(label)
        + '<span class="br-colon">:</span></span> <span class="br-fig-v"><b>' + esc(money(amount)) + '</b>'
        + (note ? ' <small>(' + esc(note) + ')</small>' : '') + '</span></div>';
    // The figures above the percentage box. o.showRemaining adds each figure's share of
    // the budget and what is left of it: Project Management's window ("Remaining", share
    // of the Project Budget), and Project Control's since 14 Dec 2026 (owner), named by
    // the money rules: contract − Fund Allocated is "Contract less allocated funds"
    // (o.remainingLabel), never "Remaining"; o.shareLabel words the share ("the contract").
    function percentWindowTop(o) {
        const contractLabel = o.contractLabel || 'Project Budget (contract)';
        const allocatedLabel = o.allocatedLabel || 'Total Allocated so far';
        if (!o.showRemaining) {
            return '<div class="br-figs">' + figRow(contractLabel, o.contract) + figRow(allocatedLabel, o.allocated) + '</div>';
        }
        const s = requestSummary(o.contract, o.allocated, 0);
        const of = (pct) => (pct ? pct + ' of ' + (o.shareLabel || contractLabel) : '');
        return '<div class="br-figs">' + figRow(contractLabel, o.contract)
            + figRow(allocatedLabel, o.allocated, of(s.receivedPct))
            + figRow(o.remainingLabel || 'Remaining', s.remaining, of(s.remainingPct), 'br-fig-total') + '</div>';
    }
    // What the answer box says once a valid percentage is typed: the amount, the sum
    // behind it, and (Project Management) what is left after it. percentPreviewText is
    // the same words as one line.
    function previewParts(o, percent) {
        if (!percent) return null;
        const s = requestSummary(o.contract, o.allocated, percent);
        const shareLabel = o.shareLabel || o.contractLabel || 'Project Budget (contract)';
        return {
            amount: money(s.amount),
            sum: percent + '% of ' + money(o.contract),
            after: o.showRemaining
                ? (o.remainingLabel || 'Remaining') + ' after this request: ' + money(s.after) + (s.afterPct ? ' (' + s.afterPct + ' of ' + shareLabel + ')' : '')
                : '',
        };
    }
    function percentPreviewText(o, percent) {
        const p = previewParts(o, percent);
        return p ? 'Requested amount: ' + p.amount + (p.after ? '. ' + p.after : '') : '';
    }
    function percentPreviewHTML(o, percent) {
        const p = previewParts(o, percent);
        if (!p) return '';
        return '<div class="br-result-l">Requested amount</div><div class="br-result-v">' + esc(p.amount) + '</div>'
            + '<div class="br-result-n">' + esc(p.sum) + '</div>'
            + (p.after ? '<div class="br-result-n">' + esc(p.after) + '</div>' : '');
    }

    // Billing Request: set the percentage first. onContinue runs inside the click,
    // so the browser allows the page to open.
    function askRequestPercent(o) {
        const contractLabel = o.contractLabel || 'Project Budget (contract)';
        const { ov, close } = overlay('Billing Request', o.projectName,
            percentWindowTop(o)
            + '<label for="brPct" class="br-label">Percentage to request</label>'
            + '<div class="br-pct"><input id="brPct" type="text" inputmode="decimal" autocomplete="off" placeholder="For example 10">'
            + '<span class="br-pct-sign" aria-hidden="true">%</span></div>'
            + '<div class="br-hint">Of the ' + esc(contractLabel) + ', from 0.01 to 100.</div>'
            // The window's one check is the percentage, so its message sits right under the box.
            + errorLine
            + '<div data-br-preview class="br-result" aria-live="polite" hidden></div>'
            + '<div data-br-warn class="br-warn" role="status" hidden></div>'
            + '<div class="br-optional"><div class="br-optional-h">Printed on the page <span>(optional)</span></div>'
            // The company the request is from (Project Management, 15 Dec 2026): its name heads the
            // page and its own BDO card prints. Kept per project under o.fromKey, like the company.
            + (o.fromKey ? '<label for="brFrom" class="br-label">Billing from</label>'
                + '<select id="brFrom" class="br-input">' + REQUEST_FROM.map((f) => '<option'
                    + (f === requestFrom(loadKept(o.fromKey)) ? ' selected' : '') + '>' + esc(f.name) + '</option>').join('') + '</select>'
                + '<div class="br-hint">The company name at the top of the page and on the BDO card.</div>' : '')
            // Printed under the client's name in "Requested to" (Project Management; Project Control since 14 Dec 2026).
            + (o.companyKey ? '<label for="brCompany" class="br-label">Client\'s company</label>'
                + '<input id="brCompany" class="br-input" type="text" maxlength="200" value="' + esc(loadKept(o.companyKey)) + '" placeholder="Printed under the client\'s name">' : '')
            + '<label for="brPreparedBy" class="br-label">Prepared by</label>'
            + '<input id="brPreparedBy" class="br-input" type="text" maxlength="200" value="' + esc(loadPreparedBy()) + '" placeholder="Name to print on the signature line">'
            + '</div>',
            '<button type="button" class="lcm-btn" data-br-close>Cancel</button>'
            + '<button type="button" class="lcm-btn primary" id="brGo">Open Billing Request</button>');
        const input = ov.querySelector('#brPct');
        const preview = ov.querySelector('[data-br-preview]');
        const warn = ov.querySelector('[data-br-warn]');
        const err = ov.querySelector('[data-br-err]');
        const go = ov.querySelector('#brGo');
        input.addEventListener('input', () => {
            const percent = validPercent(input.value);
            const amount = percent ? requestAmount(o.contract, percent) : 0;
            preview.innerHTML = percentPreviewHTML(o, percent);
            preview.hidden = !percent;
            const warning = percent ? (o.warning || requestWarning)(o.contract, o.allocated, amount) : '';
            warn.textContent = warning;
            warn.hidden = !warning;
            err.style.display = 'none';
        });
        // Enter in any box does what the button does.
        ov.querySelectorAll('input').forEach((box) => box.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); go.click(); }
        }));
        go.addEventListener('click', () => {
            const percent = validPercent(input.value);
            if (!percent) { showErr(ov, 'Enter a percentage from 0.01 to 100, with up to 2 decimals.'); return; }
            const preparedBy = String(ov.querySelector('#brPreparedBy').value || '').trim();
            savePreparedBy(preparedBy);
            const companyBox = o.companyKey ? ov.querySelector('#brCompany') : null;
            const company = companyBox ? String(companyBox.value || '').trim() : '';
            if (companyBox) saveKept(o.companyKey, company);
            const fromBox = o.fromKey ? ov.querySelector('#brFrom') : null;
            const from = fromBox ? requestFrom(fromBox.value).name : '';
            if (fromBox) saveKept(o.fromKey, from);
            close();
            o.onContinue(percent, preparedBy, company, from);
        });
        input.focus();
    }

    root.BillingReceipts = { receiptHTML, overallHTML, planFor, refusalText, formatDate, paymentLines, paidLine, paidNote, recordedNote, oldLineName, actions, openReceipt, openOverall,
        paidViaOptions, paidViaFieldHTML, paidViaSectionHTML, checkPaidVia, readPaidVia,
        requestAmount, validPercent, requestWarning, askRequestPercent, loadPreparedBy, savePreparedBy,
        openReceiptDialog, messageDialog, requestSummary, percentWindowTop, percentPreviewText, percentPreviewHTML, checkPayment, paymentFieldsHTML,
        paymentLine, checkDescription, descriptionFieldHTML, pesoWords, splitLine, downloadPdfScript: downloadScript,
        requestExtrasCSS: REQUEST_EXTRAS_CSS, requestExtrasPaperCSS, requestPayBoxHTML, requestSignHTML, requestFrom };
})(typeof window !== 'undefined' ? window : globalThis);
