// ═════════════════════════════════════════════════
// Project Management — Billing Request and Acknowledgement Receipts (migration 0116).
//
// Both are opened from Project Management → project → Money → Payment, and both
// are owner-only:
//   · Acknowledgement Receipt: one per payment the client has paid. Saved with a
//     permanent AR-YYYYMM-NNN number from the same series as Project Control's
//     receipts. The amount is ALWAYS the payment's paid amount, and the server
//     reads it: nothing here sends an amount. If the paid amount changes, the
//     old receipt is voided with a reason, stays on record, and a new one is
//     issued with a new number. The page and the dialogs are 0114's
//     (js/billing-receipts.js), given Project Management's wording.
//   · Billing Request: a printout asking the client to release the next funds:
//     a percentage of the Project Budget, every payment received so far and the
//     Total Received. Never saved.
//
// OUTSIDE THE MONEY MODEL. Nothing here writes a payment, bill, invoice, budget
// or expense, and nothing may feed a receipt into Spent / Earned / Profit, PM
// profit sharing, the warranty reserve or cash advances. This file is the ONLY
// caller of the pmar_* server functions.
//
// Spec: docs/superpowers/specs/2026-11-18-pm-billing-documents-design.md
// Tests: tests/pm-billing-docs.test.js
// ═════════════════════════════════════════════════
(function (root) {
    'use strict';

    const BR = () => root.BillingReceipts;

    const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g,
        (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    const num = (value) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
    const cents = (value) => Math.round(num(value) * 100);
    const money = (value) => '₱' + num(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const NO_BUDGET = 'This project has no Project Budget yet, so a percentage cannot be worked out.';
    const NOT_PREPARED = 'Could not prepare the billing request. Please refresh and try again.';
    const NOT_PAID = 'This payment is not marked paid, so there is nothing to acknowledge.';
    const NEEDS_0116 = 'Acknowledgement Receipts in Project Management need database update 0116 applied first.';
    const NEEDS_0141 = 'Recording the payment method needs database update 0141 applied first.';
    // Where this browser keeps each project's client company for the Billing Request.
    const COMPANY_KEY_PREFIX = 'dacs.billingRequest.company.pm.';

    // ── Pure half ──────────────────────────────────────────

    // The browser's copy of the server's pmar_paid_amount (the Total cash receipt
    // rule, js/pm-sharing.js paid()), limited to payments the client has paid.
    function paidAmount(row) {
        const r = row || {};
        if (r.status === 'verified') return num(r.amountPaid || r.paidAmount || r.totalAmount);
        if (r.status === 'paid' || r.status === 'partial') return num(r.amountPaid);
        return 0;
    }
    function isPaidRow(row) { return cents(paidAmount(row)) > 0; }

    // What pressing a payment's receipt button should offer. `period` carries the
    // payment, so 0114's dialogs work unchanged.
    function planFor(state, paymentId) {
        const payment = ((state && state.payments) || []).find((p) => p.id === paymentId) || null;
        const own = ((state && state.receipts) || []).filter((r) => r.payment_id === paymentId);
        const live = own.find((r) => !r.voided_at) || null;
        const voided = own.filter((r) => r.voided_at);
        if (live && !payment) return { kind: 'changed', period: { id: paymentId, label: live.billing_label }, live, voided, amount: 0 };
        if (!payment || cents(payment.amount) <= 0) return { kind: 'not_paid', period: null, live, voided };
        const period = { id: payment.id, label: payment.label };
        const amount = num(payment.amount);
        if (live) return { kind: cents(live.amount) === cents(amount) ? 'issued' : 'changed', period, live, voided, amount };
        return { kind: 'new', period, voided, amount };
    }

    function requestWarning(budget, received, amount) {
        const left = cents(budget) - cents(received);
        if (cents(amount) <= left) return '';
        if (left <= 0) return 'This project has already received its full Project Budget, so this request goes over it. You can still continue.';
        return 'This request is over what is left of the Project Budget (' + money(left / 100) + '). You can still continue.';
    }

    // The same formal A4 sheet as Project Control's Billing Request (design 1b,
    // _pcBillingRequestHTML in portal-app.compiled.js), listing payments received.
    const STYLE = 'body{margin:0;background:#e9ebe8;font:13px/1.5 Arial,Helvetica,sans-serif;color:#17251d;-webkit-print-color-adjust:exact;print-color-adjust:exact}'
        + '.toolbar{max-width:794px;margin:24px auto 0;display:flex;justify-content:flex-end;gap:8px}'
        + '.toolbar button{font:700 13px Arial;background:#1a5c3a;color:#fff;border:0;border-radius:6px;padding:9px 16px;cursor:pointer}'
        + '.toolbar .ghost{background:#fff;color:#1a5c3a;box-shadow:inset 0 0 0 1px #1a5c3a}.toolbar button:disabled{opacity:.6;cursor:wait}'
        + '.page{max-width:794px;min-height:1123px;margin:16px auto 40px;background:#fff;box-shadow:0 2px 12px rgba(23,37,29,.12);box-sizing:border-box;padding:48px 56px 44px;display:flex;flex-direction:column}'
        + '.eb{font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#6b7280}.g{color:#1a5c3a}'
        + '.titlebar{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;margin-top:6px}'
        + 'h1{margin:0;font-size:28px;font-weight:700;letter-spacing:-.01em}'
        + '.meta{display:grid;grid-template-columns:auto auto;column-gap:16px;row-gap:3px;font-size:12px;text-align:right}.meta span:nth-child(odd){color:#6b7280}.meta span:nth-child(even){font-weight:700}'
        + '.parties{display:flex;margin-top:24px;border:1px solid #dfe5e1;border-radius:6px}.parties>div{flex:1 1 0;min-width:0;padding:14px 18px}.parties>div:not(:last-child){border-right:1px solid #dfe5e1}'
        + '.n{font-size:15px;font-weight:700;margin-top:6px}.d{color:#4b5563}'
        + '.lead{margin:22px 0 0;color:#374151}'
        + '.req{margin-top:18px;background:#f2f6f3;border:1px solid #cfd9d2;border-radius:6px;padding:16px 18px;display:flex;justify-content:space-between;align-items:center;gap:16px}'
        + '.req .basis{font-size:20px;font-weight:700;margin-top:4px}.req .amt{font-size:26px;font-weight:700;color:#1a5c3a;font-variant-numeric:tabular-nums;white-space:nowrap}'
        + '.sec{margin-top:26px}'
        + 'table{width:100%;border-collapse:collapse;margin-top:8px;font-variant-numeric:tabular-nums}'
        + 'thead th{background:#f2f6f3;text-align:left;padding:9px 12px;font-size:11px;font-weight:700;color:#4b5563;text-transform:uppercase;letter-spacing:.05em;border-bottom:1px solid #cfd9d2}'
        + '.bk tbody td,.bk tbody th{padding:11px 12px;border-bottom:1px solid #e8ece9;text-align:left;vertical-align:top}.bk tbody th{font-weight:600}'
        + '.bk small{display:block;font-weight:400;color:#6b7280;font-size:12px;margin-top:2px}'
        // Billing No. (owner, 14 Dec 2026): the column is as wide as its heading, never wrapped.
        + '.bk td:last-child,.bk thead th:last-child{text-align:right}.bk .no{width:1%;white-space:nowrap}.bk td.no{color:#9ca3af}.bk td.none{text-align:left;color:#6b7280}'
        + '.bk tfoot th,.bk tfoot td{padding:13px 12px;border-top:2px solid #1a5c3a}.bk tfoot th{text-align:right;font-size:12px;text-transform:uppercase;letter-spacing:.05em}.bk tfoot td{text-align:right;font-size:16px;font-weight:700;color:#1a5c3a}'
        + '.spacer{flex:1;min-height:40px}'
        // .line is positioned so the printed name sits on top of the e-signature's lower edge.
        + '.sigs{display:grid;grid-template-columns:minmax(0,320px);justify-content:center;text-align:center}.line{position:relative;border-bottom:1px solid #17251d;height:48px;box-sizing:border-box;padding-bottom:3px;display:flex;align-items:flex-end;justify-content:center;font-weight:700}.cap{display:flex;justify-content:space-between;font-size:11px;color:#6b7280;margin-top:6px}'
        + '.foot{margin-top:28px;padding-top:10px;border-top:1px solid #e8ece9;display:flex;justify-content:space-between;font-size:10px;color:#9ca3af}'
        // The letterhead: the company name in words, no logo (see requestPageHTML's `from`).
        + '.lh{display:flex;align-items:center;justify-content:space-between;gap:18px;padding-bottom:14px;border-bottom:3px solid #1a5c3a;margin-bottom:22px}'
        + '.lh-name{font-size:20px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#17251d}'
        + '.lh-doc{text-align:right;flex-shrink:0}.lh-title{font-size:13px;font-weight:700;color:#1a5c3a;text-transform:uppercase;letter-spacing:.05em}';
    // The company a Project Management Billing Request comes from (owner, 11 Dec 2026):
    // CV Builders, not DAC'S. So the page carries no DAC'S logo, name or tagline, and
    // does not use the DAC'S letterhead (dacsPrintHeader) or the Invoice defaults'
    // Business name (still DAC'S, and still used by the Acknowledgement Receipts).
    // Since 15 Dec 2026 the owner may pick LACECS instead ("Billing from" in the percentage
    // window): its name heads the page and its own BDO card prints. The list, and each
    // company's card, live in js/billing-receipts.js (requestFrom); CV Builders is the default.
    const FROM_KEY_PREFIX = 'dacs.billingRequest.from.pm.';
    // Tighter on paper than on screen, so the whole request fits one A4 sheet.
    // Used by Print / Save PDF and, scoped to body.pdf, by Download PDF.
    const PAPER = '.parties{margin-top:12px}.lead{margin-top:10px}.req{margin-top:10px;padding:10px 14px}.sec{margin-top:12px}table{margin-top:4px}'
        + '.bk tbody td,.bk tbody th{padding:4px 12px}.bk small{margin-top:0}.bk tfoot th,.bk tfoot td{padding:7px 12px}'
        + '.spacer{min-height:14px}.line{height:40px}.foot{margin-top:12px}'
        + '.sigs,.foot,.bk tr{break-inside:avoid}';
    // The same rules for Download PDF: every selector put under body.pdf.
    const forPdf = (css) => css.replace(/(^|\})([^{}]+)\{/g,
        (m, end, sel) => end + sel.split(',').map((s) => 'body.pdf ' + s.trim()).join(',') + '{');
    // Payment details and the e-signature (owner's layout, 14 Dec 2026) come from
    // js/billing-receipts.js, shared with Project Control's Billing Request.
    function pageCSS(manyRows) {
        // Many payments: one line each, and a smaller card, so the sheet still fits one page.
        const paper = PAPER + BR().requestExtrasPaperCSS(manyRows) + (manyRows ? '.bk small{display:inline;margin-left:8px}' : '');
        // On paper the page fills the sheet (A4 less the 10mm margins, 2mm spare so it
        // never spills onto a blank second page), so the spacer pushes Prepared by and
        // the footer to the bottom of the paper.
        return STYLE + BR().requestExtrasCSS + '@media print{body{background:#fff}.toolbar{display:none}.page{margin:0 auto;box-shadow:none;min-height:275mm;padding:0}'
            + paper + '@page{size:A4 portrait;margin:10mm}}'
            // Download PDF captures one A4 sheet (794px wide, a hair under one page tall)
            // with the same 10mm margins, so the file matches the printed page.
            + 'body.pdf .page{width:794px;max-width:none;min-height:1118px;margin:0;padding:38px;box-shadow:none}' + forPdf(paper);
    }

    function requestPageHTML(state, request) {
        const project = (state && state.project) || {};
        const rows = ((state && state.payments) || []).filter((p) => cents(p.amount) > 0);
        const total = rows.reduce((sum, p) => sum + cents(p.amount), 0) / 100;
        const now = request.now || new Date();
        const issued = now.toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
        // Reference, like Project Control's FLD-xxxxxx: PM- and the first six characters of the project id.
        const ref = project.id ? 'PM-' + String(project.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() : '';
        const clientName = project.client_name || project.client_email || '';
        const clientEmail = project.client_name && project.client_email ? project.client_email : '';
        // Under the client's name: the company typed in the percentage window, else the email.
        const clientSub = String(request.company == null ? '' : request.company).trim() || clientEmail;
        // Who the request is from: the letterhead, the footer and the BDO card all follow it.
        const from = BR().requestFrom(request.from);
        const isDefaultFrom = from === BR().requestFrom();
        const letterhead = '<div class="lh"><div class="lh-name">' + esc(from.name) + '</div>'
            + '<div class="lh-doc"><div class="lh-title">Billing Request</div></div></div>';
        const payBox = BR().requestPayBoxHTML(from.name);
        const sign = BR().requestSignHTML();
        // From 4 payments on, one line each (Payment details takes room), so up to 8 still fit one A4 sheet.
        const css = pageCSS(rows.length > 3);
        // Another company's request is saved under its own name, so the two files never clash.
        const fileName = ['Billing Request', project.name || ref, isDefaultFrom ? '' : from.name].filter(Boolean).join(' - ');
        const when = (p) => [BR().formatDate(p.date), p.reference ? 'Ref. ' + p.reference : ''].filter(Boolean).join(' · ');
        const body = rows.length
            ? rows.map((p, i) => '<tr><td class="no">' + String(i + 1).padStart(2, '0') + '</td><th scope="row">Payment received<small>'
                + esc(when(p)) + '</small></th><td>' + esc(money(p.amount)) + '</td></tr>').join('')
            : '<tr><td colspan="3" class="none">No payments received yet</td></tr>';
        return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Billing Request</title><style>' + css + '</style></head><body>'
            + '<div class="toolbar"><button type="button" id="dlPdf">Download PDF</button>'
            + '<button type="button" class="ghost" onclick="window.print()">Print / Save PDF</button></div>'
            + '<div class="page">' + letterhead
            + '<div class="titlebar"><div><h1>Billing Request</h1></div>'
            + '<div class="meta">' + (ref ? '<span>Reference</span><span>' + esc(ref) + '</span>' : '')
            + '<span>Date issued</span><span>' + esc(issued) + '</span></div></div>'
            + '<div class="parties">' + (clientName ? '<div><div class="eb">Requested to</div><div class="n">' + esc(clientName) + '</div>' + (clientSub ? '<div class="d">' + esc(clientSub) + '</div>' : '') + '</div>' : '')
            + '<div><div class="eb">Project</div><div class="n">' + esc(project.name) + '</div>' + (project.address ? '<div class="d">' + esc(project.address) + '</div>' : '') + '</div></div>'
            + '<p class="lead">Please release the next billing funds to support continued project work. The breakdown below lists each payment received so far.</p>'
            + '<div class="req"><div><div class="eb g">Requested this billing</div><div class="basis">' + esc(request.percent) + '% of Project Budget</div></div><div class="amt">' + esc(money(request.amount)) + '</div></div>'
            + '<div class="sec eb g">Payments received</div>'
            + '<table class="bk"><thead><tr><th scope="col" class="no">Billing No.</th><th scope="col">Payment</th><th scope="col">Amount</th></tr></thead><tbody>'
            + body
            + '</tbody><tfoot><tr><th scope="row" colspan="2">Total Received</th><td>' + esc(money(total)) + '</td></tr></tfoot></table>'
            + payBox
            + '<div class="spacer"></div>'
            + '<div class="sigs"><div><div class="eb">Prepared by</div>' + sign + '<div class="line">' + esc(request.preparedBy || '') + '</div><div class="cap"><span>Signature over printed name</span><span>Date</span></div></div></div>'
            + '<div class="foot"><span>' + esc(from.name) + ' · Billing Request</span><span>Generated ' + esc(now.toLocaleString('en-PH')) + '</span></div>'
            + '</div>' + BR().downloadPdfScript(fileName) + '</body></html>';
    }

    function refusalText(error) {
        const text = String((error && error.message) || error || '');
        if (/\bNOT_PAID\b/.test(text)) return NOT_PAID;
        // 0141 / 0118 / 0138 not applied: before the pmar_ test below, or a missing
        // pmar_*_method or pmar_*_paid_via would read as 0116.
        if (/_method\b/.test(text)) return NEEDS_0141;
        if (/_described\b|_paid_via\b/.test(text)) return BR().refusalText(error);
        if ((error && error.code === 'PGRST202') || /\bpmar_[a-z_]+|pm_billing_rec|proof_url/.test(text)) return NEEDS_0116;
        return BR().refusalText(error);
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
        state: (projectId) => rpc('pmar_state', { p_project: projectId }),
        // description (0118): the item line the owner typed. The 5th argument is Project
        // Control's payment date, which Project Management never asks for. paidVia (0141):
        // null when the payment has its method (the server prints it), else the one-time pick,
        // which the server saves on the payment.
        issue(popup, paymentId, receivedFrom, receivedBy, _payment, description, paidVia) {
            return guarded(popup, async () => {
                const args = { p_payment: paymentId, p_received_from: receivedFrom, p_received_by: receivedBy };
                const receipt = paidVia !== undefined
                    ? await rpc('pmar_issue_method', { ...args, p_description: description, p_method: paidVia })
                    : description !== undefined
                    ? await rpc('pmar_issue_described', { ...args, p_description: description })
                    : await rpc('pmar_issue', args);
                writeDoc(popup, BR().receiptHTML(receipt));
                return receipt;
            });
        },
        reissue(popup, receiptId, reason, receivedFrom, receivedBy, _payment, description, paidVia) {
            return guarded(popup, async () => {
                const args = { p_receipt: receiptId, p_reason: reason, p_received_from: receivedFrom, p_received_by: receivedBy };
                const receipt = paidVia !== undefined
                    ? await rpc('pmar_reissue_method', { ...args, p_description: description, p_method: paidVia })
                    : description !== undefined
                    ? await rpc('pmar_reissue_described', { ...args, p_description: description })
                    : await rpc('pmar_reissue', args);
                writeDoc(popup, BR().receiptHTML(receipt));
                return receipt;
            });
        },
    };

    // 0141: the payment's saved method ('' when it has none), for the receipt window.
    async function paymentMethod(plan) {
        const method = await rpc('pmar_payment_method', { p_payment: plan.period.id });
        return method || '';
    }

    const OPS = {
        issue: (...args) => actions.issue(...args),
        reissue: (...args) => actions.reissue(...args),
        amountLabel: 'Amount paid',
        noAmountText: 'This payment is no longer marked paid, so no new receipt can be issued.',
        // 0118: the Description box starts with the payment's own line, which the owner may change.
        autoLine: (plan) => plan.period ? plan.period.label : '',
        // 0141: Paid via comes from the payment (Project Control has none of this).
        paidVia: { method: (plan) => paymentMethod(plan) },
    };

    function notify(message) {
        if (typeof root.showExpNotif === 'function') root.showExpNotif(message, 'error');
        else root.alert(message);
    }

    // ── What the Payment section's buttons call ────────────

    async function openReceipt(projectId, paymentId) {
        if (!isOwner()) return;
        let state;
        try { state = await actions.state(projectId); }
        catch (error) { notify(error.message); return; }
        if (!isOwner()) return;
        const plan = planFor(state, paymentId);
        if (plan.kind === 'not_paid') BR().messageDialog('Acknowledgement Receipt', '', NOT_PAID);
        else BR().openReceiptDialog(state, plan, OPS);
    }

    // Runs inside the click that confirmed the percentage, so the browser allows the window.
    async function printRequest(projectId, percent, preparedBy, company, from) {
        if (!isOwner()) return;
        const popup = root.open('', '_blank');
        if (!popup) { root.alert('Please allow pop-ups to open the billing request.'); return; }
        popup.document.write('<p>Preparing billing request…</p>');
        popup.document.close();
        try {
            const fresh = await actions.state(projectId);
            if (!isOwner()) throw new Error('Owner access is required.');
            const budget = num(fresh && fresh.project && fresh.project.budget);
            if (!(budget > 0)) throw new Error('The project has no Project Budget.');
            if (popup.closed) return;
            writeDoc(popup, requestPageHTML(fresh, { percent, amount: BR().requestAmount(budget, percent), preparedBy, company, from, now: new Date() }));
        } catch (error) {
            popup.close();
            root.alert(NOT_PREPARED);
            if (root.console) root.console.error('Billing request', error);
        }
    }

    async function openBillingRequest(projectId) {
        if (!isOwner()) return;
        let state;
        try { state = await actions.state(projectId); }
        catch (error) { root.alert(NOT_PREPARED); return; }
        if (!isOwner()) return;
        const project = (state && state.project) || {};
        const budget = num(project.budget);
        if (!(budget > 0)) { root.alert(NO_BUDGET); return; }
        BR().askRequestPercent({
            projectName: project.name || '', contract: budget, allocated: num(state.total_received),
            contractLabel: 'Project Budget', allocatedLabel: 'Total received so far', showRemaining: true, warning: requestWarning,
            // The client's company, remembered in this browser for this project (never saved on the server).
            companyKey: COMPANY_KEY_PREFIX + projectId,
            // Who the request is from (CV Builders or LACECS), remembered the same way.
            fromKey: FROM_KEY_PREFIX + projectId,
            onContinue: (percent, preparedBy, company, from) => printRequest(projectId, percent, preparedBy, company, from),
        });
    }

    root.PMBillingDocs = { paidAmount, isPaidRow, planFor, requestWarning, requestPageHTML, refusalText, actions,
        openReceipt, openBillingRequest, paymentMethod };
})(typeof window !== 'undefined' ? window : globalThis);
