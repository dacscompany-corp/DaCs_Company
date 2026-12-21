// ════════════════════════════════════════════════════════════════════
// PETTY CASH — DOWNLOAD PDF (Requests › Purchasing › Cash › Daily report).
// Spec: docs/superpowers/specs/2026-12-09-petty-cash-pdf-design.md
//
// OUTSIDE THE MONEY MODEL (CLAUDE.md): this file only READS. It is given the
// Daily report's own answer (pur_cash_report) and reads each petty-cash
// purchase's lines with pur_purchase — nothing else on the server, and it
// never writes. Every peso on the PDF agrees with the Daily report table:
// a day's spent = its purchase payments + labor/overhead paid from petty
// cash; petty cash left = the report's closing.
//
// Owner, 17 Dec 2026: an entry voided within these days is left out, with
// its void (pcpLive — the summary card's rule), and "How much petty cash is
// left" holds the summary card's lines (PA.reportGroups), not every entry.
//
// Pure parts (node-testable): pcpRange, pcpLive, pcpPurchaseIds, pcpModel.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    let PA = root.PurchasingAdmin;
    if (!PA && typeof require === 'function') PA = require('./purchasing-admin-core.js');
    const round2 = (n) => PA.round2(Number(n) || 0);
    const peso = (n) => PA.peso(n);

    const MAX_DAYS = 7;
    // Where the money went: the summary card's colours and words for each kind
    // of money out (purchasing-admin-cash.js DR_COLOR / DR_SHORT).
    const KIND_COLOR = { supplier: '#2F5689', labor: '#1F6F6B', overhead: '#B07A12', returned: '#4E3F86', void: '#8E8E93' };
    const KIND_SHORT = { supplier: 'Suppliers', labor: 'Labor', overhead: 'Overhead', returned: 'Returned', void: 'Voids' };
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    // A 'YYYY-MM-DD' day as a local Date (never through UTC), or null.
    function dateOf(day) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
        if (!m) return null;
        const d = new Date(+m[1], +m[2] - 1, +m[3]);
        return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
    }
    function dayKey(d) {
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    // '18 Nov'
    function shortDay(day) {
        const d = dateOf(day);
        return d ? d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3) : String(day || '');
    }
    // 'Saturday 21 Nov'
    function weekdayDay(day) {
        const d = dateOf(day);
        return d ? WEEKDAYS[d.getDay()] + ' ' + shortDay(day) : String(day || '');
    }

    // The days From..To (both included), at most 7 for a PDF.
    function pcpRange(from, to) {
        const a = dateOf(from), b = dateOf(to);
        if (!a || !b || b < a) return { ok: false, days: [], reason: 'BAD_RANGE' };
        const days = [];
        for (const d = new Date(a); d <= b && days.length <= MAX_DAYS; d.setDate(d.getDate() + 1)) days.push(dayKey(d));
        if (days.length > MAX_DAYS) return { ok: false, days: [], reason: 'TOO_LONG' };
        return { ok: true, days: days, reason: '' };
    }

    // Owner, 17 Dec 2026: an entry voided within these days is left out, and so
    // is its void — the rule PA.reportGroups applies to the Daily report's
    // summary card, so the PDF never counts a peso the card does not. A void of
    // an entry from before these days stays (the Voids line); an entry voided
    // after them stays, marked Voided. left_out: how many entries were dropped.
    function pcpLive(rep) {
        const days = (rep && rep.days) || [];
        const firstDay = (rep && rep.from) || (days.length ? days[0].day : '');
        const lastDay = days.length ? days[days.length - 1].day : ((rep && rep.to) || '');
        const keep = (x) => !(x && x.voided_on && lastDay && x.voided_on <= lastDay);
        let leftOut = 0;
        const only = (list) => { const kept = (list || []).filter(keep); leftOut += (list || []).length - kept.length; return kept; };
        const live = Object.assign({}, rep, { days: days.map(d => Object.assign({}, d, {
            received: only(d.received), refunds_in: only(d.refunds_in), payments: only(d.payments),
            spends: only(d.spends), returns: only(d.returns),
            reversals: (d.reversals || []).filter(x => !(firstDay && x.entry_day >= firstDay)),
        })) });
        live.left_out = leftOut;
        return live;
    }

    // Each purchase paid from petty cash in the report and still counted, once.
    function pcpPurchaseIds(rep) {
        const seen = [];
        pcpLive(rep).days.forEach(d => (d.payments || []).forEach(x => {
            if (x.purchase_id && !seen.includes(x.purchase_id)) seen.push(x.purchase_id);
        }));
        return seen;
    }

    // 'Wednesday 18 – Saturday 21 November 2026' (and its cross-month / cross-year forms).
    function rangeText(from, to) {
        const a = dateOf(from), b = dateOf(to);
        if (!a || !b) return String(from || '') + ' – ' + String(to || '');
        const full = (d, month, year) => WEEKDAYS[d.getDay()] + ' ' + d.getDate() + (month ? ' ' + MONTHS[d.getMonth()] : '') + (year ? ' ' + d.getFullYear() : '');
        if (from === to) return full(b, true, true);
        if (a.getFullYear() !== b.getFullYear()) return full(a, true, true) + ' – ' + full(b, true, true);
        if (a.getMonth() !== b.getMonth()) return full(a, true, false) + ' – ' + full(b, true, true);
        return full(a, false, false) + ' – ' + full(b, true, true);
    }

    const methodWord = (m) => (PA.PAY_METHOD && PA.PAY_METHOD[m]) || (m ? String(m) : 'Cash');

    // One day's cards: a card per place (project by name, Company stock,
    // Company overhead), in order of first appearance.
    function dayCards(d, purchases, missing) {
        const cards = [], byKey = {};
        const sum = { materials: 0, overhead: 0, labor: 0 };
        function cardFor(name, kind) {
            const key = kind === 'stock' ? 'stock' : kind === 'company' ? 'company' : 'n:' + String(name || '').trim().toLowerCase();
            if (!byKey[key]) {
                byKey[key] = { key: key, name: kind === 'stock' ? 'Company stock' : kind === 'company' ? 'Company overhead' : String(name || '').trim(),
                               tag: kind === 'stock' ? 'Company stock' : kind === 'company' ? 'Company overhead' : 'Project Control',
                               subs: [], notes: [], total: 0, items: [] };
                cards.push(byKey[key]);
            }
            return byKey[key];
        }
        const addSub = (c, s) => { if (!c.subs.includes(s)) c.subs.push(s); };

        // One purchase paid more than once on the day: its items are listed
        // once, with the payments' sum. A voided payment stays apart (marked).
        const pays = [], payByKey = {};
        (d.payments || []).forEach(x => {
            const known = x.purchase_id && purchases && purchases[x.purchase_id];
            const key = known ? x.purchase_id + '|' + (x.voided_on || '') : null;
            const g = key && payByKey[key];
            if (g) {
                g.amount = round2(g.amount + round2(x.amount)); g.count += 1; g.methods.push(x.method);
                if (x.proof_url) g.proof = true;
                return;
            }
            const n = { x: x, amount: round2(x.amount), count: 1, methods: [x.method], proof: !!x.proof_url };
            pays.push(n);
            if (key) payByKey[key] = n;
        });

        pays.forEach(p => {
            const x = p.x;
            const doc = purchases ? purchases[x.purchase_id] : null;
            const amount = p.amount;
            const supplier = x.supplier || (doc && doc.supplier) || 'No supplier';
            // docs is the server's object of stored files (0096: jsonb_object_agg), never a list.
            const stored = (v) => Object.keys(PA.storedDocs(v)).length > 0;
            const docs = stored(x.docs) || stored(doc && doc.docs);
            const flags = (docs ? ' · receipt attached' : p.proof ? ' · payment proof attached' : '') +
                          (x.purchase_status === 'void' ? ' · purchase voided' : '');
            const sub = 'Materials · ' + supplier + flags;
            const paidBy = p.methods.map(mt => 'Paid by ' + methodWord(mt));
            const voided = x.voided_on || null;
            sum.materials = round2(sum.materials + amount);

            if (!doc || !(doc.lines || []).length) {
                missing.push('Item detail could not be loaded for ' + supplier + ' on ' + shortDay(d.day) + '; shown as one line.');
                const c = (x.projects || []).length ? cardFor(x.projects[0], 'project') : cardFor('', 'stock');
                c.items.push({ name: (x.items || []).join(', ') || supplier, sub: sub, qty: '—', amount: amount, voided: voided });
                c.total = round2(c.total + amount);
                paidBy.forEach(w => addSub(c, w));
                return;
            }

            // The purchase's lines by place, in line order, each with its charge shares.
            const groups = [], byPlace = {}, lineGroup = {};
            (doc.lines || []).slice().sort((p, q) => Number(p.line) - Number(q.line)).forEach(l => {
                const c = l.destination === 'warehouse' ? cardFor('', 'stock') : cardFor(l.folder_name || 'Project', 'project');
                if (!byPlace[c.key]) { byPlace[c.key] = { card: c, lines: [], net: 0, delivery: 0, discount: 0 }; groups.push(byPlace[c.key]); }
                const g = byPlace[c.key];
                g.lines.push(l);
                g.net = round2(g.net + Number(l.amount || 0));
                lineGroup[l.line] = g;
            });
            (doc.charges || []).forEach(ch => (ch.shares || []).forEach(s => {
                const g = lineGroup[s.line];
                if (!g) return;
                if (ch.kind === 'discount') { g.discount = round2(g.discount + Number(s.amount)); g.net = round2(g.net - Number(s.amount)); }
                else { g.delivery = round2(g.delivery + Number(s.amount)); g.net = round2(g.net + Number(s.amount)); }
            }));
            const total = round2(groups.reduce((t, g) => t + g.net, 0));
            let given = 0;
            groups.forEach((g, i) => {
                const share = i === groups.length - 1 ? round2(amount - given)
                            : total > 0 ? round2(amount * g.net / total) : 0;
                given = round2(given + share);
                const c = g.card;
                g.lines.forEach(l => c.items.push({ name: l.item_name, sub: sub,
                    qty: PA.qty(l.quantity) + (l.unit ? ' ' + l.unit : ''), amount: round2(l.amount), voided: voided }));
                if (g.delivery) c.items.push({ name: 'Delivery fee', sub: 'Materials · ' + supplier, qty: '—', amount: g.delivery, voided: voided });
                if (g.discount) c.items.push({ name: 'Discount', sub: 'Materials · ' + supplier, qty: '—', amount: -g.discount, voided: voided });
                c.total = round2(c.total + share);
                paidBy.forEach(w => addSub(c, w));
                const times = p.count > 1 ? ' in ' + p.count + ' payments' : '';
                if (amount > total) c.notes.push('Paid ' + peso(amount) + ', more than the purchase total of ' + peso(total) + ' · ' + supplier);
                else if (amount !== total) c.notes.push('Part payment ' + peso(share) + ' of ' + peso(total) + times + ' · ' + supplier);
                else if (p.count > 1) c.notes.push('Paid' + times + ' · ' + supplier);
            });
        });

        PA.groupSpends(d.spends).forEach(s => {
            const payroll = s.kind === 'payroll';
            const c = !s.place || s.place === 'Company overhead' ? cardFor('', 'company') : cardFor(s.place, 'project');
            c.items.push({ name: s.label || (payroll ? 'Labor' : 'Overhead'), sub: payroll ? 'Labor payroll' : 'Overhead',
                           qty: '—', amount: round2(s.amount), voided: s.voided_on || null });
            c.total = round2(c.total + Number(s.amount));
            addSub(c, payroll ? 'Labor' : 'Overhead');
            if (payroll) sum.labor = round2(sum.labor + Number(s.amount));
            else sum.overhead = round2(sum.overhead + Number(s.amount));
        });

        return {
            cards: cards.map(c => ({ key: c.key, name: c.name, tag: c.tag, sub: c.subs.join(' · '), total: c.total,
                                     items: c.items, note: c.notes.join('; ') })),
            breakdown: sum,
        };
    }

    // The report (pur_cash_report) + its purchases (pur_purchase by id; null =
    // could not be read) → everything the PDF shows. today: 'YYYY-MM-DD'.
    function pcpModel(rep, purchases, today) {
        // "How much petty cash is left" holds the summary card's lines: its own
        // figures, from the whole report (reportGroups does the leaving out).
        const g = PA.reportGroups(rep);
        rep = pcpLive(rep);
        const spentDays = [], asc = [], missing = [], receivedOn = [];
        let received = 0, refunds = 0, returns = 0, paidOut = 0, markedVoid = false;

        rep.days.forEach(d => {
            (d.received || []).forEach(x => { received = round2(received + Number(x.amount)); receivedOn.push(d.day); });
            (d.refunds_in || []).forEach(x => { refunds = round2(refunds + Number(x.amount)); });
            const spent = round2((d.payments || []).reduce((t, x) => t + Number(x.amount), 0) +
                                 (d.spends || []).reduce((t, x) => t + Number(x.amount), 0));
            if ((d.payments || []).length || (d.spends || []).length) {
                const built = dayCards(d, purchases, missing);
                // Still here with a void date: it was voided after these days.
                if ((d.payments || []).some(x => x.voided_on) || (d.spends || []).some(x => x.voided_on)) markedVoid = true;
                paidOut = round2(paidOut + spent);
                spentDays.push({ day: d.day, spent: spent });
                asc.push({ day: d.day, spent: spent, cards: built.cards, breakdown: built.breakdown });
            }
            (d.returns || []).forEach(x => { returns = round2(returns + Number(x.amount)); });
        });
        // The card's lines: + Money in, − Paid to suppliers / labor / overhead,
        // − Returned to the owner, ± Voids — a kind whose entries were all voided has none.
        const walk = g.groups.filter(x => x.live > 0).map(x => ({ key: x.key, sign: x.total < 0 ? '−' : '+', label: x.title,
                                                                  amount: round2(Math.abs(x.total)) }));

        // By project: a row per card key across the days, largest first.
        const rows = [], byKey = {};
        asc.forEach(s => s.cards.forEach(c => {
            if (!byKey[c.key]) { byKey[c.key] = { key: c.key, name: c.name, tag: c.tag, byDay: {}, total: 0 }; rows.push(byKey[c.key]); }
            const r = byKey[c.key];
            r.byDay[s.day] = round2((r.byDay[s.day] || 0) + c.total);
            r.total = round2(r.total + c.total);
        }));
        rows.sort((p, q) => q.total - p.total);
        const totals = { byDay: {}, total: paidOut };
        spentDays.forEach(d => { totals.byDay[d.day] = d.spent; });

        const opening = round2(rep && rep.opening), closing = round2(rep && rep.closing);
        const left = Math.max(0, closing);
        // The bar and ring: what is left, then where the money went (the card's kinds).
        const outs = g.outs.map(o => ({ key: o.key, label: KIND_SHORT[o.key] || o.key, color: KIND_COLOR[o.key] || '#8E8E93', amount: o.amount }));
        const whole = round2(left + g.totalOut);
        const to = rep && rep.to;
        const lastSection = asc.find(s => s.day === to);

        const sections = asc.slice().reverse().map((s, i) => ({
            day: s.day, spent: s.spent, cards: s.cards,
            heading: (s.day === today ? 'Today · ' : '') + weekdayDay(s.day),
            breakdown: i === 0 ? s.breakdown : null,
        }));

        const notes = missing.slice();
        if (rep.left_out) notes.push('Entries voided within these days are left out, and so are their voids.');
        if (markedVoid) notes.push('An entry voided after these days still counts here, marked Voided.');
        if (walk.some(w => w.key === 'void')) notes.push('Voids are entries from before these days that were voided within them.');
        if (g.diff !== 0) notes.push('These entries differ from the closing by ' + peso(Math.abs(g.diff)) + '. Please report it.');
        const waiting = (rep && rep.pending_returns) || [];
        if (waiting.length) notes.push('Returns waiting for your confirmation (not in the balance yet): ' +
            waiting.map(r => peso(r.amount) + ' handed over ' + shortDay(r.handed_on)).join(', ') + '.');
        ((rep && rep.counts) || []).forEach(k => notes.push('Cash count ' + shortDay(k.counted_on) + ': counted ' + peso(k.counted) + ', app ' + peso(k.recorded)));

        return {
            buyer: (rep && rep.name) || '', from: rep && rep.from, to: to, rangeText: rangeText(rep && rep.from, to),
            opening: opening, received: received, refunds: refunds, paidOut: paidOut, returns: returns,
            left: left, shortfall: Math.max(0, -closing),
            pctLeft: whole > 0 ? Math.round(100 * left / whole) : 0,
            walk: walk, outs: outs, whole: whole, receivedOn: receivedOn,
            spentDays: spentDays,
            last: { day: to, label: to === today ? 'Spent today' : 'Spent on ' + shortDay(to),
                    spent: lastSection ? lastSection.spent : 0, places: lastSection ? lastSection.cards.length : 0,
                    placesText: placesText(lastSection ? lastSection.cards : []) },
            projects: rows, totals: totals, sections: sections, notes: notes,
        };
    }

    // ── The pages: HTML pieces ("units") and A4 sheets ──────────────
    // A sheet is 794 px wide and a hair under one A4 page tall: html2pdf pads
    // (page − top % page) before each sheet, so a sheet exactly one page tall
    // (1122 px) would get a whole blank page in front of it. Every unit
    // carries its own spacing as padding, so its height is all the room it takes.
    const SHEET_W = 794, SHEET_H = 1118, FOOT_H = 44;
    const PCP_USABLE = SHEET_H - FOOT_H;
    const PCP_TOP_PAD = 30;   // a sheet with no hero or band starts this far down

    const PCP_CSS = [
        '*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
        'html,body{margin:0;padding:0;background:#fff}',
        'body{font:13px/1.45 Inter,"Segoe UI",system-ui,sans-serif;color:#334155}',
        '.pcp-nofont{font-family:"Segoe UI",system-ui,sans-serif}',
        '.pcp-sheet{width:' + SHEET_W + 'px;height:' + SHEET_H + 'px;position:relative;overflow:hidden;background:#fff}',
        '.pcp-measure{width:' + SHEET_W + 'px;position:absolute;left:0;top:0}',
        '.pcp-body{padding:0 53px}.pcp-body-top{padding-top:' + PCP_TOP_PAD + 'px}',
        '.pcp-foot{position:absolute;left:53px;right:53px;bottom:14px;height:22px;display:flex;justify-content:space-between;align-items:flex-end;font-size:10px;color:#64748b;border-top:1px solid #e2e8f0}',
        // Hero + four cards
        '.pcp-hero{background:linear-gradient(135deg,#0b4a33 0%,#0f5c3f 55%,#15803d 100%);color:#fff;padding:38px 53px 80px;position:relative;overflow:hidden}',
        '.pcp-hero:after{content:"";position:absolute;right:-113px;top:-113px;width:416px;height:416px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.12),rgba(255,255,255,0) 70%)}',
        '.pcp-brand{display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:.02em;font-size:12px;opacity:.92}',
        '.pcp-logo{width:26px;height:26px;border-radius:7px;background:#fff;color:#0f5c3f;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:13px}',
        '.pcp-hero h1{font-size:32px;line-height:1.1;margin:19px 0 6px;color:#fff;font-weight:800;letter-spacing:-.02em}',
        '.pcp-sub{font-size:13px;opacity:.85}',
        '.pcp-chips{margin-top:13px;display:flex;gap:6px;flex-wrap:wrap}',
        '.pcp-chip{background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.22);border-radius:999px;padding:3px 10px;font-size:11px;font-weight:500}',
        '.pcp-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:15px;margin:-60px 53px 0;position:relative;z-index:2}',
        '.pcp-kpi{background:#fff;border-radius:12px;padding:15px 17px;box-shadow:0 6px 18px rgba(15,23,42,.08),0 1px 2px rgba(15,23,42,.06);border:1px solid #e2e8f0}',
        '.pcp-kpi .lbl{font-size:9.5px;text-transform:uppercase;letter-spacing:.04em;color:#64748b;font-weight:600;white-space:nowrap}',
        '.pcp-kpi .val{font-size:20px;font-weight:800;color:#0f172a;margin-top:6px;letter-spacing:-.01em;white-space:nowrap}',
        '.pcp-kpi .note{font-size:10px;color:#64748b;margin-top:4px}',
        '.pcp-kpi.hl{background:linear-gradient(160deg,#f0faf4,#fff);border-color:#d1ecdd}.pcp-kpi.hl .val{color:#0f5c3f}',
        '.pcp-kpi .in{color:#15803d}.pcp-kpi .out{color:#b91c1c}.pcp-red{color:#b91c1c;font-weight:600}',
        // Sections
        '.pcp-sec{padding-top:20px}',
        '.pcp-sec-head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px}',
        '.pcp-sec-head h2{font-size:17px;color:#0f172a;margin:0;font-weight:700;letter-spacing:-.01em}',
        '.pcp-meta{font-size:11px;color:#64748b}',
        '.pcp-meter{background:#f6f8f7;border:1px solid #e2e8f0;border-radius:12px;padding:13px 19px;display:grid;grid-template-columns:1fr 196px;gap:22px;align-items:center}',
        '.pcp-bar{height:12px;border-radius:999px;background:#e2e8f0;overflow:hidden;display:flex}',
        '.pcp-bar>div{height:100%}.pcp-bar-left{background:linear-gradient(90deg,#15803d,#22c55e)}',
        '.pcp-legend{display:flex;flex-wrap:wrap;gap:4px 19px;margin:11px 0 6px;font-size:11px}',
        '.pcp-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px;vertical-align:middle}.pcp-dot.g{background:#16a34a}',
        '.pcp-flow{font-size:11.5px}',
        '.pcp-flow div{display:flex;justify-content:space-between;gap:10px;padding:3px 0;border-bottom:1px dashed #e2e8f0}',
        '.pcp-flow .in b{color:#15803d;font-weight:600}.pcp-flow .out b{color:#b91c1c;font-weight:600}',
        '.pcp-flow .end{border-bottom:0;font-weight:700;color:#0f172a}',
        '.pcp-ring{display:flex;justify-content:center}',
        // Spent per day
        '.pcp-strip{display:grid;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden}',
        '.pcp-strip>div{padding:11px 17px;border-right:1px solid #e2e8f0;border-top:1px solid #e2e8f0;margin-top:-1px}',
        '.pcp-strip>div.hot{background:#0f5c3f;color:#fff}',
        '.pcp-strip .lbl{font-size:10px;text-transform:uppercase;letter-spacing:.06em;font-weight:600;opacity:.75}',
        '.pcp-strip .v{font-size:20px;font-weight:800;margin-top:4px;color:#0f172a;white-space:nowrap}.pcp-strip .hot .v{color:#fff}',
        // Tables (by project, card rows) as grids, one unit per row
        '.pcp-grid{display:grid;align-items:start}',
        '.pcp-grid>span{padding:6px 11px;min-width:0;overflow-wrap:anywhere}.pcp-grid>span.n{text-align:right;white-space:nowrap}',
        '.pcp-th{background:#f6f8f7;border:1px solid #e2e8f0;border-radius:12px 12px 0 0;font-size:9.5px;text-transform:uppercase;letter-spacing:.06em;color:#64748b;font-weight:600}',
        '.pcp-tr{border:1px solid #e2e8f0;border-top:0;font-size:11.5px}.pcp-tr small{display:block;font-size:10px;color:#64748b}',
        '.pcp-tot{font-weight:700;color:#0f172a;background:#fbfcfb;border-radius:0 0 12px 12px}',
        '.pcp-dense .pcp-grid>span{padding:6px 6px;font-size:10.5px}',
        '.pcp-notes-u{padding-top:16px}.pcp-notes{background:#f6f8f7;border-radius:12px;padding:12px 19px;font-size:10.5px;color:#64748b}.pcp-notes p{margin:3px 0}',
        // Day band
        '.pcp-band{background:linear-gradient(135deg,#0b4a33,#15803d);color:#fff;padding:22px 53px;display:flex;justify-content:space-between;align-items:center}',
        '.pcp-band-t{font-weight:800;font-size:18px}.pcp-band-s{font-size:11px;opacity:.85}.pcp-band-r{font-size:12px;opacity:.95}.pcp-band-r b{font-size:20px;font-weight:800;margin-left:4px}',
        // Cards: head, rows, foot stacked as one box
        '.pcp-ch-u{padding-top:12px}',
        '.pcp-ch{border:1px solid #e2e8f0;border-bottom:0;border-radius:12px 12px 0 0;overflow:hidden}',
        '.pcp-ch-top{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 17px}',
        '.pcp-ch-t{font-weight:700;color:#0f172a;font-size:14px}.pcp-ch-s{font-size:10.5px;color:#64748b}',
        '.pcp-ch-amt{font-size:17px;font-weight:800;color:#0f172a;white-space:nowrap}',
        '.pcp-tag{display:inline-block;font-size:9px;font-weight:700;letter-spacing:.05em;padding:2px 7px;border-radius:999px;margin-left:6px;vertical-align:2px}',
        '.pcp-tag.pc{background:#e8f5ee;color:#0f5c3f}.pcp-tag.cash{background:#fef3c7;color:#b45309}',
        '.pcp-row{display:grid;grid-template-columns:minmax(0,1fr) 90px 120px;border-left:1px solid #e2e8f0;border-right:1px solid #e2e8f0;border-top:1px solid #e2e8f0;font-size:11.5px}',
        '.pcp-row>span{padding:6px 17px;min-width:0;overflow-wrap:anywhere}.pcp-row>span.n{text-align:right;white-space:nowrap}',
        '.pcp-row small{display:block;font-size:10px;color:#64748b}',
        '.pcp-row-h{background:#f6f8f7;border-left:0;border-right:0;font-size:9.5px;text-transform:uppercase;letter-spacing:.06em;color:#64748b;font-weight:600}',
        '.pcp-void{font-style:normal;color:#b91c1c;font-weight:700;margin-left:6px}',
        '.pcp-cf{border:1px solid #e2e8f0;border-radius:0 0 12px 12px;min-height:6px;font-size:10.5px;color:#b45309;padding:0 17px}',
        '.pcp-cf:not(:empty){padding:6px 17px}',
        '.pcp-cut{border-top:1px solid #e2e8f0}',
        // Breakdown
        '.pcp-total{margin-top:14px;background:#0f5c3f;color:#fff;border-radius:12px;padding:15px 19px;display:flex;justify-content:space-between;align-items:center;font-size:13px}',
        '.pcp-total b{font-size:20px;font-weight:800}',
    ].join('\n');

    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    const money = (n) => (Number(n) < 0 ? '−' + peso(-Number(n)) : peso(n));
    const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

    // '2 projects + company stock & overhead', 'Company overhead', 'nothing spent':
    // Company stock and Company overhead are places, never counted as projects.
    function placesText(cards) {
        const keys = (cards || []).map(c => c.key);
        const n = keys.filter(k => /^n:/.test(k)).length;
        const st = keys.includes('stock'), co = keys.includes('company');
        const company = st && co ? 'company stock & overhead' : st ? 'company stock' : co ? 'company overhead' : '';
        if (!n && !company) return 'nothing spent';
        if (!n) return company.charAt(0).toUpperCase() + company.slice(1);
        return plural(n, 'project') + (company ? ' + ' + company : '');
    }

    // '18–21 Nov 2026', '30 Nov – 2 Dec 2026', '30 Dec 2026 – 2 Jan 2027', '21 Nov 2026'.
    function shortRange(from, to) {
        const a = dateOf(from), b = dateOf(to);
        if (!a || !b) return String(from || '') + ' – ' + String(to || '');
        const mon = (d) => MONTHS[d.getMonth()].slice(0, 3);
        if (from === to) return b.getDate() + ' ' + mon(b) + ' ' + b.getFullYear();
        if (a.getFullYear() !== b.getFullYear()) return a.getDate() + ' ' + mon(a) + ' ' + a.getFullYear() + ' – ' + b.getDate() + ' ' + mon(b) + ' ' + b.getFullYear();
        if (a.getMonth() !== b.getMonth()) return a.getDate() + ' ' + mon(a) + ' – ' + b.getDate() + ' ' + mon(b) + ' ' + b.getFullYear();
        return a.getDate() + '–' + b.getDate() + ' ' + mon(b) + ' ' + b.getFullYear();
    }

    // The ring: green for what is left, then each kind of money out in the
    // bar's colours, clockwise from the top; the share left in the middle.
    function ringSvg(m) {
        const r = 40, c = 2 * Math.PI * r;
        let at = 0;
        const arc = (amount, color) => {
            const len = m.whole > 0 ? c * amount / m.whole : 0;
            const s = len > 0 ? '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="' + esc(color) + '" stroke-width="16" stroke-dasharray="' +
                len.toFixed(2) + ' ' + c.toFixed(2) + '" stroke-dashoffset="' + (-at).toFixed(2) + '" transform="rotate(-90 60 60)"/>' : '';
            at += len;
            return s;
        };
        const pct = m.pctLeft;
        return '<svg width="120" height="120" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">' +
            '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="#e2e8f0" stroke-width="16"/>' +
            arc(m.left, '#16a34a') + m.outs.map(o => arc(o.amount, o.color)).join('') +
            '<text x="60" y="61" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="20" font-weight="800" fill="#0f5c3f">' + pct + '%</text>' +
            '<text x="60" y="78" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="9" fill="#64748b" letter-spacing="1">LEFT</text></svg>';
    }

    function unit(kind, section, card, html, contHtml) {
        const u = { kind: kind, section: section, card: card, html: html };
        if (contHtml != null) u.contHtml = contHtml;
        return u;
    }

    function summaryUnits(m) {
        const us = [];
        const isToday = m.last.label === 'Spent today';
        const receipts = m.receivedOn;
        const rDays = receipts.map(shortDay).filter((d, i, a) => a.indexOf(d) === i);
        const nDays = m.spentDays.length;
        const kpi = (cls, label, val, valCls, note) => '<div class="pcp-kpi' + (cls ? ' ' + cls : '') + '"><div class="lbl">' + esc(label) +
            '</div><div class="val' + (valCls ? ' ' + valCls : '') + '">' + esc(val) + '</div><div class="note">' + note + '</div></div>';

        us.push(unit('hero', 0, null,
            '<div class="pcp-u"><div class="pcp-hero"><div class="pcp-brand"><span class="pcp-logo">D</span>DAC\'S BUILDING DESIGN · DAILY REPORT</div>' +
            '<h1>Petty Cash &amp; Expenses</h1><div class="pcp-sub">' + esc(m.rangeText) + ' · Project Control</div>' +
            '<div class="pcp-chips"><span class="pcp-chip">Petty cash holder: ' + esc(m.buyer) + '</span>' +
            '<span class="pcp-chip">' + esc(placesText(m.projects) + ' · ' + plural(nDays, 'day')) + '</span></div></div>' +
            '<div class="pcp-kpis">' +
            kpi('', 'Petty cash received', peso(m.received), 'in', esc(receipts.length ? plural(receipts.length, 'time') + ' · ' + rDays.join(' & ') : 'None in these days')) +
            kpi('', 'Paid out · ' + plural(nDays, 'day'), peso(m.paidOut), 'out', esc(nDays ? shortRange(m.spentDays[0].day, m.spentDays[nDays - 1].day) : 'Nothing spent')) +
            kpi('hl', 'Petty cash left', peso(m.left), '', m.shortfall > 0
                ? '<span class="pcp-red">Unreconciled shortfall ' + esc(peso(m.shortfall)) + '</span>' : esc(m.pctLeft + '% left')) +
            kpi('', m.last.label, peso(m.last.spent), '', esc(shortDay(m.last.day) + ' · ' + m.last.placesText)) +
            '</div></div>'));

        // The summary card's lines (owner, 17 Dec 2026): Opening, each kind's
        // total, Petty cash left — never every receipt and correction.
        const lines = ['<div><span>Opening</span><b>' + esc(money(m.opening)) + '</b></div>']
            .concat(m.walk.map(w => '<div class="' + (w.sign === '+' ? 'in' : 'out') + '"><span>' + esc(w.sign + ' ' + w.label) + '</span><b>' +
                                    esc((w.sign === '−' ? '−' : '') + peso(w.amount)) + '</b></div>'));
        const ends = ['<div class="end"><span>Petty cash left</span><b>' + esc(peso(m.left)) + '</b></div>']
            .concat(m.shortfall > 0 ? ['<div class="end"><span class="pcp-red">Unreconciled shortfall ' + esc(peso(m.shortfall)) + '</span><b></b></div>'] : []);
        // The bar: what is left, then where the money went, one colour per kind.
        const share = (n) => (m.whole > 0 ? 100 * n / m.whole : 0).toFixed(2) + '%';
        const meterTop = m.whole > 0 ? '<div class="pcp-bar">' +
            (m.left > 0 ? '<div class="pcp-bar-left" style="width:' + share(m.left) + '"></div>' : '') +
            m.outs.map(o => '<div style="width:' + share(o.amount) + ';background:' + esc(o.color) + '"></div>').join('') + '</div>' +
            '<div class="pcp-legend"><span><i class="pcp-dot g"></i>Left ' + esc(peso(m.left)) + '</span>' +
            m.outs.map(o => '<span><i class="pcp-dot" style="background:' + esc(o.color) + '"></i>' + esc(o.label + ' ' + peso(o.amount)) + '</span>').join('') +
            '</div>' : '';
        us.push(unit('block', 0, null,
            '<div class="pcp-u pcp-sec"><div class="pcp-sec-head"><h2>How much petty cash is left</h2><span class="pcp-meta">Opening ' +
            esc(money(m.opening)) + ' → Closing ' + esc(peso(m.left)) + '</span></div>' +
            '<div class="pcp-meter"><div>' + meterTop + '<div class="pcp-flow">' + lines.concat(ends).join('') + '</div></div>' +
            '<div class="pcp-ring">' + ringSvg(m) + '</div></div></div>'));

        if (nDays) {
            const cols = Math.min(nDays, 4);
            us.push(unit('block', 0, null,
                '<div class="pcp-u pcp-sec"><div class="pcp-sec-head"><h2>Spent per day</h2><span class="pcp-meta">petty cash only</span></div>' +
                '<div class="pcp-strip" style="grid-template-columns:repeat(' + cols + ',minmax(0,1fr))">' +
                m.spentDays.map((d, i) => '<div' + (i === nDays - 1 ? ' class="hot"' : '') + '><div class="lbl">' +
                    esc((isToday && d.day === m.to ? 'Today · ' : '') + shortDay(d.day)) + '</div><div class="v">' + esc(peso(d.spent)) + '</div></div>').join('') +
                '</div></div>'));

            const grid = 'grid-template-columns:minmax(0,2.3fr) repeat(' + nDays + ',minmax(0,1fr)) minmax(0,1.15fr)';
            const dense = nDays > 4 ? ' pcp-dense' : '';
            const head = (title) => '<div class="pcp-u pcp-sec' + dense + '"><div class="pcp-sec-head"><h2>' + title + '</h2><span class="pcp-meta">' +
                esc(shortRange(m.from, m.to)) + '</span></div><div class="pcp-grid pcp-th" style="' + grid + '"><span>Project</span>' +
                m.spentDays.map(d => '<span class="n">' + esc(shortDay(d.day)) + '</span>').join('') + '<span class="n">Total</span></div></div>';
            us.push(unit('cardHead', 0, 'projects', head('By project'), head('By project · continued')));
            m.projects.forEach(p => us.push(unit('row', 0, 'projects',
                '<div class="pcp-u' + dense + '"><div class="pcp-grid pcp-tr" style="' + grid + '"><span>' + esc(p.name) + '<small>' +
                esc(p.tag === 'Company stock' ? 'Warehouse' : p.tag === 'Company overhead' ? 'Not a project' : p.tag) + '</small></span>' +
                m.spentDays.map(d => '<span class="n">' + (p.byDay[d.day] ? esc(peso(p.byDay[d.day])) : '—') + '</span>').join('') +
                '<span class="n">' + esc(peso(p.total)) + '</span></div></div>')));
            us.push(unit('cardFoot', 0, 'projects',
                '<div class="pcp-u' + dense + '"><div class="pcp-grid pcp-tr pcp-tot" style="' + grid + '"><span>Total</span>' +
                m.spentDays.map(d => '<span class="n">' + esc(peso(m.totals.byDay[d.day])) + '</span>').join('') +
                '<span class="n">' + esc(peso(m.totals.total)) + '</span></div></div>'));
        }
        if (m.notes.length) {
            us.push(unit('block', 0, null, '<div class="pcp-u pcp-notes-u"><div class="pcp-notes">' +
                m.notes.map(n => '<p>' + esc(n) + '</p>').join('') + '</div></div>'));
        }
        return us;
    }

    function dayUnits(m, s, k) {
        const us = [];
        const today = /^Today · /.test(s.heading);
        const band = (heading) => '<div class="pcp-u pcp-band"><div><div class="pcp-band-t">' + esc(heading) +
            '</div><div class="pcp-band-s">Petty Cash &amp; Expenses · details</div></div><div class="pcp-band-r">' +
            esc(today ? 'Spent today' : 'Spent on ' + shortDay(s.day)) + ' <b>' + esc(peso(s.spent)) + '</b></div></div>';
        us.push(unit('band', k, null, band(s.heading), band(s.heading + ' · continued')));

        s.cards.forEach(c => {
            const id = 's' + k + ':' + c.key;
            const tags = (c.tag === 'Project Control' ? '<span class="pcp-tag pc">PROJECT CONTROL</span>' : '') + '<span class="pcp-tag cash">PETTY CASH</span>';
            const head = (name) => '<div class="pcp-u pcp-ch-u"><div class="pcp-ch"><div class="pcp-ch-top"><div><div class="pcp-ch-t">' + esc(name) + tags +
                '</div><div class="pcp-ch-s">' + esc(c.sub) + '</div></div><div class="pcp-ch-amt">' + esc(peso(c.total)) + '</div></div>' +
                '<div class="pcp-row pcp-row-h"><span>Item</span><span>Qty</span><span class="n">Amount</span></div></div></div>';
            us.push(unit('cardHead', k, id, head(c.name), head(c.name + ' · continued')));
            c.items.forEach(it => us.push(unit('row', k, id,
                '<div class="pcp-u"><div class="pcp-row"><span>' + esc(it.name) + '<small>' + esc(it.sub) +
                (it.voided ? '<em class="pcp-void">VOIDED ' + esc(shortDay(it.voided).toUpperCase()) + '</em>' : '') + '</small></span>' +
                '<span>' + esc(it.qty) + '</span><span class="n">' + esc(money(it.amount)) + '</span></div></div>')));
            us.push(unit('cardFoot', k, id, '<div class="pcp-u"><div class="pcp-cf">' + esc(c.note || '') + '</div></div>'));
        });

        if (s.breakdown) {
            const b = s.breakdown;
            const d = dateOf(s.day);
            const entries = s.cards.reduce((n, c) => n + c.items.length, 0);
            const tile = (label, v, hot) => '<div' + (hot ? ' class="hot"' : '') + '><div class="lbl">' + label + '</div><div class="v">' + esc(peso(v)) + '</div></div>';
            us.push(unit('block', k, null,
                '<div class="pcp-u pcp-sec"><div class="pcp-sec-head"><h2>' + esc(today ? 'Today\'s expense breakdown' : 'Expense breakdown · ' + shortDay(s.day)) +
                '</h2><span class="pcp-meta">' + esc(plural(entries, 'entry').replace('entrys', 'entries') + ' · ' + placesText(s.cards)) + '</span></div>' +
                '<div class="pcp-strip" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
                tile('MATERIALS', b.materials) + tile('OVERHEAD', b.overhead) + tile('LABOR PAYROLL', b.labor, true) + '</div>' +
                '<div class="pcp-total"><span>Total petty cash spent · ' + esc(d ? d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear() : s.day) +
                '</span><b>' + esc(peso(s.spent)) + '</b></div></div>'));
        }
        return us;
    }

    // The model as units: section 0 is the summary, then a section per day
    // (newest first, matching model.sections).
    function pcpUnits(m) {
        let us = summaryUnits(m);
        m.sections.forEach((s, i) => { us = us.concat(dayUnits(m, s, i + 1)); });
        return us;
    }

    // Which unit goes on which sheet. heights[i] = units[i]'s measured
    // height; usable = room above the footer. Returns sheets of
    // { i, cont }: cont = render the unit's "continued" twin.
    function pcpPaginate(units, heights, usable) {
        const sheets = [], bandOf = {}, headOf = {};
        units.forEach((u, i) => {
            if (u.kind === 'band' && bandOf[u.section] == null) bandOf[u.section] = i;
            if (u.kind === 'cardHead' && u.card != null && headOf[u.card] == null) headOf[u.card] = i;
        });
        const h = (i) => Number(heights[i]) || 0;
        let cur = null, used = 0, cap = usable, section = null;
        const open = (first) => {
            cur = []; sheets.push(cur); used = 0;
            cap = first && (first.kind === 'hero' || first.kind === 'band') ? usable : usable - PCP_TOP_PAD;
        };
        const put = (i, cont) => { cur.push({ i: i, cont: !!cont }); used += h(i); };
        units.forEach((u, i) => {
            if (cur === null || u.section !== section) { section = u.section; open(u); put(i); return; }
            const next = units[i + 1];
            let need = h(i);
            // A band or card head keeps its next unit; a card's last row keeps the card's foot.
            if ((u.kind === 'band' || u.kind === 'cardHead') && next && next.section === u.section) {
                need += h(i + 1);
                // A one-row card: that row keeps the foot, so the head needs room for all three.
                const after = units[i + 2];
                if (u.kind === 'cardHead' && next.kind === 'row' && after && after.kind === 'cardFoot' && after.card === u.card) need += h(i + 2);
            }
            if (u.kind === 'row' && next && next.kind === 'cardFoot' && next.card === u.card) need += h(i + 1);
            if (used + need <= cap || cur.length === 0) { put(i); return; }
            const band = bandOf[u.section];
            open(band != null ? units[band] : u);
            if (band != null && band !== i) put(band, true);
            if ((u.kind === 'row' || u.kind === 'cardFoot') && u.card != null && headOf[u.card] != null) put(headOf[u.card], true);
            put(i);
        });
        return sheets;
    }

    // One A4 sheet: its hero or band full width, the rest inside the margins,
    // and the footer.
    function pcpSheetHtml(units, sheet, pageNo, pageCount, m) {
        const parts = sheet.map(x => { const u = units[x.i]; return { u: u, html: x.cont && u.contHtml ? u.contHtml : u.html }; });
        const top = parts.length && (parts[0].u.kind === 'hero' || parts[0].u.kind === 'band') ? parts.shift().html : '';
        const last = parts.length ? parts[parts.length - 1].u : null;
        return '<div class="pcp-sheet">' + top + '<div class="pcp-body' + (top ? '' : ' pcp-body-top') + '">' +
            parts.map(p => p.html).join('') + (last && last.kind === 'row' ? '<div class="pcp-cut"></div>' : '') + '</div>' +
            '<div class="pcp-foot"><span>DAC\'s Building Design · Petty Cash &amp; Expenses · ' + esc(shortRange(m.from, m.to)) + '</span>' +
            '<span>Page ' + pageNo + ' of ' + pageCount + '</span></div></div>';
    }

    // ── The download (browser only) ─────────────────────────────────
    // Rendered in a hidden same-origin iframe so the office's own CSS never
    // touches the pages; html2pdf.js is loaded INSIDE that iframe (same
    // library and URL as the Acknowledgement Receipt's Download PDF).
    const HTML2PDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
    const FONT_URL = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap';

    function fileName(rep) {
        return 'petty-cash-' + String((rep && rep.name) || 'buyer').replace(/[^A-Za-z0-9]+/g, '-') + '-' + rep.from + '-to-' + rep.to + '.pdf';
    }

    // Inter is requested only when text needs it, so fonts.ready read before
    // any text is laid out waits for nothing (the trap noted in
    // js/pm-sharing-dashboard.js). Ask for every weight the page uses, with the
    // peso sign (it sits in a second part of the font), and check it loaded.
    const FONT_WEIGHTS = ['400', '500', '600', '700', '800'];
    const FONT_TEXT = 'Aa₱−';
    async function loadFonts(doc) {
        try {
            await Promise.race([
                Promise.all(FONT_WEIGHTS.map(w => doc.fonts.load(w + ' 13px Inter', FONT_TEXT))),
                new Promise(r => setTimeout(r, 8000))]);
            return FONT_WEIGHTS.every(w => doc.fonts.check(w + ' 13px Inter', FONT_TEXT));
        } catch (e) { return false; }
    }

    // A load that has not answered in ms fails with code, so a hanging
    // network never leaves the button on "Preparing…".
    function pcpWithin(p, ms, code) {
        let timer;
        return Promise.race([
            Promise.resolve(p).finally(() => clearTimeout(timer)),
            new Promise((ok, no) => { timer = setTimeout(() => no(new Error(code)), ms); }),
        ]);
    }

    function loadLibrary(win, doc) {
        if (win.html2pdf) return Promise.resolve();
        return pcpWithin(new Promise((ok, no) => {
            const s = doc.createElement('script');
            s.src = HTML2PDF_URL;
            s.onload = () => (win.html2pdf ? ok() : no(new Error('PDF_LIBRARY')));
            s.onerror = () => no(new Error('PDF_LIBRARY'));
            doc.head.appendChild(s);
        }), 30000, 'PDF_LIBRARY');
    }

    // Each purchase's lines (pur_purchase). One that cannot be read is null
    // (shown as one line, with a note); when none can be read (e.g. the
    // sign-in expired) it stops with the first error instead of a PDF of
    // one-line guesses.
    async function pcpFetchPurchases(ids, rpc) {
        const out = {}, errors = [];
        await Promise.all((ids || []).map(id => Promise.resolve()
            .then(() => rpc('pur_purchase', { p_purchase: id }))
            .then(doc => { out[id] = doc || null; }, e => { out[id] = null; errors.push(e); })));
        if ((ids || []).length && errors.length === ids.length) throw errors[0];
        return out;
    }

    // rep: the Daily report's pur_cash_report answer. opts.today: Manila
    // 'YYYY-MM-DD'; opts.rpc(name, args): the office's RPC caller.
    async function download(rep, opts) {
        const purchases = await pcpFetchPurchases(pcpPurchaseIds(rep), opts.rpc);
        const model = pcpModel(rep, purchases, opts.today);
        const units = pcpUnits(model);

        const frame = document.createElement('iframe');
        frame.setAttribute('aria-hidden', 'true');
        frame.setAttribute('tabindex', '-1');
        frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + SHEET_W + 'px;height:' + SHEET_H + 'px;border:0';
        const loaded = new Promise(ok => frame.addEventListener('load', ok, { once: true }));
        frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="' + FONT_URL + '">' +
            '<style>' + PCP_CSS + '</style></head><body><div class="pcp-measure"></div><div class="pcp-out"></div></body></html>';
        document.body.appendChild(frame);
        try {
            await pcpWithin(loaded, 15000, 'PDF_LIBRARY');
            const win = frame.contentWindow, doc = frame.contentDocument;
            // Measured and drawn in the same font: Inter once loaded; if it does
            // not load in time, the system font for both, so no row is cut off.
            if (!(await loadFonts(doc))) doc.body.classList.add('pcp-nofont');

            // Each unit's height as it will sit on the sheet: hero and bands full
            // width, the rest inside the margins. A "continued" twin may wrap
            // differently, so the taller of the two counts.
            const measure = doc.querySelector('.pcp-measure');
            const heightOf = (html, full) => {
                const holder = doc.createElement('div');
                if (!full) holder.className = 'pcp-body';
                holder.innerHTML = html;
                measure.appendChild(holder);
                const h = holder.firstElementChild ? holder.firstElementChild.getBoundingClientRect().height : 0;
                measure.removeChild(holder);
                return Math.ceil(h);
            };
            const heights = units.map(u => {
                const full = u.kind === 'hero' || u.kind === 'band';
                return Math.max(heightOf(u.html, full), u.contHtml ? heightOf(u.contHtml, full) : 0);
            });
            measure.remove();

            const sheets = pcpPaginate(units, heights, PCP_USABLE);
            const out = doc.querySelector('.pcp-out');
            out.innerHTML = sheets.map((s, n) => pcpSheetHtml(units, s, n + 1, sheets.length, model)).join('');

            // Each sheet is drawn on its own canvas and page. One tall picture of
            // the whole report passes the browser's canvas limit on a busy week
            // (about 4 sheets on an iPhone) and comes out blank.
            await loadLibrary(win, doc);
            const els = [].slice.call(out.querySelectorAll('.pcp-sheet'));
            let worker = win.html2pdf().set({
                margin: 0,
                filename: fileName(rep),
                image: { type: 'jpeg', quality: 0.95 },
                html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
                jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
                pagebreak: { mode: [], before: [], after: [], avoid: [] },
            }).from(els[0]).toPdf();
            els.slice(1).forEach(el => {
                worker = worker.get('pdf').then(pdf => { pdf.addPage(); }).from(el).toContainer().toCanvas().toPdf();
            });
            const blob = await worker.outputPdf('blob');

            // Saved from this page (not the iframe), like the Daily report's CSV.
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
            a.download = fileName(rep);
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        } finally {
            frame.remove();
        }
    }

    const api = { pcpRange: pcpRange, pcpLive: pcpLive, pcpPurchaseIds: pcpPurchaseIds, pcpModel: pcpModel,
                  KIND_COLOR: KIND_COLOR, KIND_SHORT: KIND_SHORT,
                  pcpUnits: pcpUnits, pcpPaginate: pcpPaginate, pcpSheetHtml: pcpSheetHtml,
                  PCP_CSS: PCP_CSS, PCP_USABLE: PCP_USABLE, PCP_TOP_PAD: PCP_TOP_PAD, PCP_SHEET_H: SHEET_H,
                  shortDay: shortDay, weekdayDay: weekdayDay, shortRange: shortRange,
                  fileName: fileName, download: download, pcpWithin: pcpWithin, pcpFetchPurchases: pcpFetchPurchases };
    root.PettyCashPdf = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
