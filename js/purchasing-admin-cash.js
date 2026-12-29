// ════════════════════════════════════════════════════════════════════
// Requests → Purchasing → Cash (0102, WorkMate 2A-4a).
//
// OUTSIDE THE MONEY MODEL (CLAUDE.md): petty cash, a buyer's own money,
// refunds and supplier credit track who holds or is owed company money.
// Nothing here creates an expense or changes Spent, Earned or Profit.
//
//   The main owner (pur_cash_tracker answers):  every buyer's cash held,
//     returns to confirm, "I did not receive this" flags, own-money payments
//     to accept, Overpaid purchases, supplier credits, the daily report
//     (print and CSV), giving petty cash, cash counts, repayments and the
//     "May use own money" switch.
//   A buyer (the tracker refuses them):  My cash — their own balance,
//     returns, what the company owes them, "I did not receive this" and
//     Report a return.
// Cash held never reads below ₱0: the rest is an "Unreconciled shortfall"
// (Q16). A return lowers the balance when the owner confirms it (Q18).
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';
    const RA = root.RequestsAdmin;
    const PA = root.PurchasingAdmin;
    if (!RA || !PA) return;
    const esc = RA.esc;
    // A return's photo (pettyCash/, R13): opened through the shim, which downloads it (F2) — never a signed link.
    const photoLink = (url) => (url ? ' <a class="att-link" href="#" data-photo="' + esc(url) + '">photo</a>' : '');
    const ui = { report: null, reportGen: 0 };
    const peso = (v) => esc(PA.peso(v));
    const newOp = () => root.DacsReceipts.newId();

    const SV = root.SplitView;
    const NO_BUYER = 'No staff buyer yet. Turn a staff member\'s Buyer switch on in Users.';
    const REPORT = '__report';
    const cui = { sel: null };

    // Office v5: Cash is cards in groups, each opening in the pop-up. The
    // main owner sees every buyer; a buyer sees My cash.
    async function renderCash(host, me, opts) {
        let t;
        try {
            t = await RA.rpc('pur_cash_tracker');
        } catch (e) {
            if (/OWNER_ONLY|NOT_ALLOWED/.test(String((e && (e.message || e.code)) || ''))) return renderMyCash(host, me, opts);
            RA.fail(host, e);
            return;
        }
        return renderTracker(host, me, t, opts);
    }
    PA.renderCash = renderCash;

    // ── The main owner ──────────────────────────────────────────────

    function daysAgo(day, today) {
        if (!day) return '';
        const n = Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(day + 'T00:00:00Z')) / 86400000);
        return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago';
    }

    async function renderTracker(host, me, t, opts) {
        let overpaid = [], credits = [];
        try {
            [overpaid, credits] = await Promise.all([RA.rpc('pur_overpaid'), RA.rpc('pur_credits', { p_supplier: null })]);
        } catch (e) { RA.fail(host, e); return; }
        if (PA.ui.tab !== 'cash') return;   // another tab was chosen while this loaded
        const buyers = t.buyers || [];
        // Accept / reject / resolve change Project Control's payment tags too (F4).
        const reload = () => { if (root.expPurReloadFlags) root.expPurReloadFlags(); renderCash(host, me, { refreshPanel: true }); };
        const openCredits = (credits || []).filter(c => !c.voided_at);
        const help = (text) => esc(text);

        const buyerCard = b => {
            const f = PA.cashFigures(b);
            const lc = b.last_count;
            const chips = [];
            if (f.shortfall > 0) chips.push({ text: 'Unreconciled shortfall ' + PA.peso(f.shortfall), tone: 'red' });
            if (Number(b.open_disputes) > 0) chips.push({ text: 'Not-received flag', tone: 'red' });
            if (f.toReview > 0) chips.push({ text: PA.peso(f.toReview) + ' to review', tone: 'gold' });
            return {
                id: 'b:' + b.buyer_id,
                title: b.name,
                sub: 'Cash held ' + PA.peso(f.held) + (f.pending > 0 ? ' · Returns waiting ' + PA.peso(f.pending) : ''),
                meta: (f.owes > 0 ? 'Company owes ' + PA.peso(f.owes) + ' · ' : '') +
                      'Last given ' + (b.last_given_on ? b.last_given_on + ' (' + daysAgo(b.last_given_on, t.today) + ')' : '—') +
                      ' · Last count ' + (lc ? lc.counted_on : '—') + (b.can_buy ? '' : ' · Buyer switch off'),
                right: PA.peso(f.held),
                pill: b.can_buy ? (b.own_money ? { text: 'May use own money', tone: 'none' } : null) : { text: 'Buyer switch off', tone: 'none' },
                chips: chips,
            };
        };
        const groups = [
            { title: 'Buyers', tone: 'ink', rows: buyers.map(buyerCard) },
            { title: 'Returns waiting for you', tone: 'gold',
              meta: help('The buyer says they handed this back. It lowers their cash held only when you confirm it, on the day you confirm.'),
              rows: (t.pending_returns || []).map(r => ({ id: 'r:' + r.id, title: r.name + ' returned ' + PA.peso(r.amount),
                  sub: 'Handed over ' + r.handed_on + (r.handed_to ? ' to ' + r.handed_to : '') + (r.note ? ' — ' + r.note : ''),
                  right: PA.peso(r.amount), pill: { text: 'To confirm', tone: 'gold' }, nextLabel: 'Confirm received' })) },
            { title: '"I did not receive this"', tone: 'red',
              meta: help('A buyer says petty cash you recorded never reached them. Their balance is unchanged until you settle it.'),
              rows: (t.disputes || []).map(i => ({ id: 'd:' + i.id, title: PA.peso(i.amount) + ' given ' + i.issued_on, sub: i.name,
                  meta: '"' + i.dispute_note + '"', right: PA.peso(i.amount), pill: { text: 'Flagged', tone: 'red' }, nextLabel: 'It was handed over…' })) },
            { title: 'Own money to review', tone: 'gold',
              meta: help('Paid with a buyer\'s own money while "May use own money" was off. Kept as a real payment. ' +
                  'Accept it and the company owes it; reject it, with a reason, and it is never owed (R9).'),
              rows: (t.to_review || []).map(p => ({ id: 'o:' + p.id, title: PA.peso(p.amount) + ' paid by ' + p.person_name,
                  sub: 'on ' + p.paid_on + (p.note ? ' — ' + p.note : ''), right: PA.peso(p.amount), pill: { text: 'To review', tone: 'gold' }, nextLabel: 'Accept' })) },
            { title: 'Overpaid', tone: 'red',
              meta: help('More was paid than the purchase now costs (or it was voided after it was paid). Refund it to the money that paid it, or keep it as supplier credit.'),
              rows: (overpaid || []).map(o => {
                  const pl = PA.payLabel(o.pay);
                  return { id: 'p:' + o.id, title: (o.supplier || 'No supplier') + ' · ' + RA.formatDay(o.purchase_date),
                      sub: pl ? pl.text + (pl.detail ? ' · ' + pl.detail : '') : '',
                      right: PA.peso(o.pay && o.pay.unresolved), pill: { text: 'Overpaid', tone: 'red' },
                      chips: Number(o.pay && o.pay.over_resolved) > 0 ? [{ text: 'Refunded ' + PA.peso(o.pay.over_resolved) + ' more than is over — check', tone: 'red' }] : [],
                      nextLabel: Number(o.pay && o.pay.unresolved) > 0 ? 'Resolve' : '' };
              }) },
            { title: 'Supplier credit', tone: 'ink',
              meta: help('A balance with one supplier, used in parts when paying that supplier, until it is gone. Not cash.'),
              rows: openCredits.map(c => ({ id: 'c:' + c.id, title: c.supplier || 'Supplier', sub: PA.peso(c.left) + ' left of ' + PA.peso(c.amount),
                  meta: c.note || '', right: PA.peso(c.left), pill: { text: 'Credit', tone: 'none' } })) },
        ];
        const toolbar = '<button type="button" class="att-btn att-btn--primary" data-give>Give petty cash…</button>' +
                        '<button type="button" class="att-btn" data-report>Daily report…</button>';

        root.SplitView.render(host, PA.frame(host, me, {
            strips: ['Petty cash, a buyer\'s own money, refunds and supplier credit say who holds or is owed company money. ' +
                     'None of it changes Spent or Profit — a purchase counted once, when it was recorded.'],
            notice: buyers.length ? '' : SV.notice('grey', 'users', NO_BUYER, ''),
            search: false,
            toolbar: toolbar,
            onToolbar: el => {
                el.querySelector('[data-give]').addEventListener('click', () => giveModal(buyers, reload));
                el.querySelector('[data-report]').addEventListener('click', () => SV.open('reqPurchasing', REPORT));
            },
            groups: groups,
            empty: buyers.length ? 'Nothing here.' : NO_BUYER,
            selectedId: cui.sel,
            refreshPanel: !!(opts && opts.refreshPanel),
            onSelect: (id, panel, o) => {
                cui.sel = id;
                const [kind, key] = [id.slice(0, 2), id.slice(2)];
                if (id === REPORT) {
                    const body = SV.page(panel, { kicker: 'Cash', title: 'Daily report', wide: true });
                    return reportPanel(body, buyers, t.today, ui.report);
                }
                if (kind === 'b:') return buyerPanel(panel, buyers.find(x => x.buyer_id === key), t.today, reload, o);
                if (kind === 'r:') return returnPanel(panel, (t.pending_returns || []).find(x => x.id === key), reload, o);
                if (kind === 'd:') return disputePanel(panel, (t.disputes || []).find(x => x.id === key), reload, o);
                if (kind === 'o:') return ownMoneyPanel(panel, (t.to_review || []).find(x => x.id === key), reload, o);
                if (kind === 'p:') return overpaidPanel(panel, (overpaid || []).find(x => x.id === key), reload, o);
                if (kind === 'c:') return creditPanel(panel, openCredits.find(x => x.id === key), reload);
            },
            onClose: was => { cui.sel = null; if (was === REPORT) ui.report = null; },
        }));
    }

    // The links every Cash pop-up shares: a purchase, a photo.
    function wire(panel, handlers) {
        panel.onclick = e => {
            const a = e.target.closest('[data-open]');
            if (a) { e.preventDefault(); PA.openPurchase(a.dataset.open); return; }
            const ph = e.target.closest('[data-photo]');
            if (ph) { e.preventDefault(); root.open(ph.dataset.photo, '_blank'); return; }
            const b = e.target.closest('button');
            if (!b || b.disabled) return;
            for (const [attr, fn] of handlers) if (b.hasAttribute(attr)) { fn(b); return; }
        };
    }
    function start(panel, o) {
        if (o && o.start) { const go = panel.querySelector('.sv-step button'); if (go) go.click(); }
    }
    const missing = panel => SV.error(panel, 'This is no longer waiting. Reload the page.');
    const primary = (label, attrs) => '<button type="button" class="att-btn att-btn--primary" ' + attrs + '>' + esc(label) + '</button>';

    function returnPanel(panel, r, reload, o) {
        if (!r) return missing(panel);
        SV.fill(panel, SV.panelHtml({
            kicker: 'Return waiting for you', title: PA.peso(r.amount) + ' from ' + r.name, pills: [{ text: 'To confirm', tone: 'gold' }],
            step: SV.nextStep('The buyer says they handed this back. Confirm once you have the cash.', primary('Confirm received', 'data-confirm="' + esc(r.id) + '"')),
            sections: [SV.section('Return', SV.facts([['Amount', peso(r.amount)], ['Handed over on', esc(r.handed_on)], ['To whom', esc(r.handed_to || '')],
                ['Note', esc(r.note || '')], ['Photo', r.photo_url ? photoLink(r.photo_url).trim() : '']]))],
            actions: SV.lbtn('Reject…', 'data-reject="' + esc(r.id) + '"', 'warn'),
            nextLabel: 'Next',
        }));
        wire(panel, [
            ['data-confirm', async b => { b.disabled = true;
                try { await RA.rpc('pur_cash_decide_return', { p_op: newOp(), p_return: b.dataset.confirm, p_confirm: true, p_note: null }); SV.toast('Return confirmed'); } catch (e) { PA.notice(e); }
                reload(); }],
            ['data-reject', b => noteModal('Reject this return?', 'The buyer\'s cash held stays as it is. Say why — they see it.', 'Reject', 'pur_cash_decide_return',
                { p_return: b.dataset.reject, p_confirm: false }, 'p_note', reload)],
        ]);
        start(panel, o);
    }

    function disputePanel(panel, i, reload, o) {
        if (!i) return missing(panel);
        SV.fill(panel, SV.panelHtml({
            kicker: '"I did not receive this"', title: PA.peso(i.amount) + ' given ' + i.issued_on, pills: [{ text: 'Flagged', tone: 'red' }],
            sub: i.name,
            step: SV.nextStep('A buyer says petty cash you recorded never reached them. Their balance is unchanged until you settle it.',
                primary('It was handed over…', 'data-clear="' + esc(i.id) + '"')),
            sections: [SV.section('Note from the buyer', '<p class="sv-text">' + esc(i.dispute_note) + '</p>')],
            actions: SV.lbtn('Void the entry…', 'data-void-issue="' + esc(i.id) + '"', 'danger'),
            nextLabel: 'Next',
        }));
        wire(panel, [
            ['data-clear', b => noteModal('The cash was handed over',
                'The flag is cleared and the entry stays. If it was NOT handed over, void the entry instead.', 'Clear the flag', 'pur_cash_clear_dispute',
                { p_issue: b.dataset.clear }, 'p_note', reload)],
            ['data-void-issue', b => PA.voidModal('Void this petty cash entry?', 'It leaves the buyer\'s balance and stays in the history, marked void.',
                'pur_cash_void_issue', { p_issue: b.dataset.voidIssue }, reload)],
        ]);
        start(panel, o);
    }

    function ownMoneyPanel(panel, p, reload, o) {
        if (!p) return missing(panel);
        SV.fill(panel, SV.panelHtml({
            kicker: 'Own money to review', title: PA.peso(p.amount) + ' paid by ' + p.person_name, pills: [{ text: 'To review', tone: 'gold' }],
            sub: 'Paid with a buyer\'s own money while "May use own money" was off. Kept as a real payment.',
            step: SV.nextStep('Accept it and the company owes it; reject it, with a reason, and it is never owed (R9).', primary('Accept', 'data-accept="' + esc(p.id) + '"')),
            sections: [SV.section('Payment', SV.facts([['Amount', peso(p.amount)], ['Paid on', esc(p.paid_on)], ['Note', esc(p.note || '')]]))],
            actions: SV.lbtn('Reject…', 'data-reject-own="' + esc(p.id) + '"', 'warn') + SV.lbtn('Open purchase', 'data-open="' + esc(p.purchase_id) + '"'),
            nextLabel: 'Next',
        }));
        wire(panel, [
            ['data-accept', async b => { b.disabled = true;
                try { await RA.rpc('pur_accept_own_money', { p_op: newOp(), p_payment: b.dataset.accept }); SV.toast('Accepted — the company owes it'); } catch (e) { PA.notice(e); }
                reload(); }],
            ['data-reject-own', b => noteModal('Reject this own-money claim?',
                'The payment stays (the supplier was paid), but the company will not owe it. The buyer sees your reason.', 'Reject',
                'pur_reject_own_money', { p_payment: b.dataset.rejectOwn }, 'p_reason', reload)],
        ]);
        start(panel, o);
    }

    function overpaidPanel(panel, row, reload, o) {
        if (!row) return missing(panel);
        const pay = row.pay || {};
        const n = v => Number(v) || 0;
        const open = n(pay.unresolved) > 0;
        const voided = pay.state === 'void_paid';
        const paidBy = (row.paid_by || []).filter(p => n(p.paid) > 0);
        const who = p => PA.PAY_SOURCE[p.source] + (p.person_name ? ' — ' + p.person_name : '');
        const overPct = n(pay.paid) > 0 ? Math.min(100, Math.max(4, n(pay.excess) / n(pay.paid) * 100)) : 100;
        // Overpaid design A (owner's pick, 10 Dec 2026): why it is over, who paid it,
        // and the two ways to settle it. Resolve opens the same form as before.
        const sum =
            '<div class="pur-op-sum">' +
              '<div class="pur-op-k">Why it is over</div>' +
              '<div class="pur-op-line"><span>Purchase now costs</span><strong>' + peso(pay.due) + (voided ? ' <small>(voided)</small>' : '') + '</strong></div>' +
              '<div class="pur-op-line"><span>Paid</span><strong>' + peso(pay.paid) + '</strong></div>' +
              '<div class="pur-op-bar"><i style="width:' + overPct.toFixed(1) + '%"></i></div>' +
              (n(pay.resolved) > 0 ? '<div class="pur-op-line"><span>Already refunded or kept as credit</span><strong>' + peso(pay.resolved) + '</strong></div>' : '') +
              '<div class="pur-op-line pur-op-total"><span>To recover</span><strong>' + peso(pay.unresolved) + '</strong></div>' +
            '</div>';
        const whoPaid =
            '<div class="pur-op-card">' +
              '<div class="pur-op-h">Who paid it</div>' +
              '<div class="pur-op-s">A refund goes back to the same money.</div>' +
              (paidBy.length ? paidBy.map(p =>
                  '<div class="pur-op-payer"><div><div class="pur-op-payer-name">' + esc(PA.PAY_SOURCE[p.source] || p.source) + '</div>' +
                  '<div class="pur-op-s">' + (p.person_name ? esc(p.person_name) + ' · ' : '') +
                    (n(p.refunded) > 0 ? peso(p.refunded) + ' refunded so far' : 'nothing refunded yet') + '</div></div>' +
                  '<strong>' + peso(p.paid) + '</strong></div>').join('')
                : '<div class="pur-op-s">No payment is on record.</div>') +
            '</div>';
        const refundTo = paidBy.map(who).join(', ');
        const settle = !open ? '' :
            '<div class="pur-op-settle-head"><div class="pur-op-h">How to settle it</div>' +
              '<div class="pur-op-s">Pick one, or split it between the two. Nothing here changes Spent.</div></div>' +
            '<div class="pur-op-opts">' +
              '<div class="pur-op-opt is-on"><div class="pur-op-opt-t"><span class="pur-op-ic"><i data-lucide="undo-2"></i></span>Refund it</div>' +
                '<div>The money comes back to what paid it' + (refundTo ? ' — here, ' + esc(refundTo) : '') + '.</div>' +
                '<div class="pur-op-s">You enter how much came back and the day.</div></div>' +
              '<div class="pur-op-opt' + (row.supplier_id ? '' : ' is-off') + '"><div class="pur-op-opt-t"><span class="pur-op-ic"><i data-lucide="wallet-cards"></i></span>Keep it as supplier credit</div>' +
                '<div>' + (row.supplier ? esc(row.supplier) : 'The supplier') + ' keeps it and you use it on a later purchase from them.</div>' +
                (row.supplier_id ? '<div class="pur-op-s">It stays with this supplier until it is used up. It is not cash.</div>'
                    : '<div class="pur-op-warn">Not possible yet: this purchase has no supplier. Add one on the purchase first.</div>') +
              '</div>' +
            '</div>';
        SV.fill(panel, SV.panelHtml({
            kicker: 'Overpaid', title: open ? PA.peso(pay.unresolved) + ' to recover' : 'Refunded more than is over',
            pills: [{ text: (PA.payLabel(pay) || { text: 'Overpaid' }).text, tone: 'red' }],
            sub: (row.supplier || 'No supplier') + ' · ' + RA.formatDay(row.purchase_date),
            sections: [
                '<div class="pur-op">' +
                  (n(pay.over_resolved) > 0 ? SV.notice('red', 'alert-triangle', 'Refunded ' + PA.peso(pay.over_resolved) + ' more than is over — check', '') : '') +
                  '<div class="pur-op-top">' + sum + whoPaid + '</div>' + settle +
                '</div>',
            ],
            actions: (open ? SV.lbtn('Resolve overpaid', 'data-resolve="' + esc(row.id) + '"', 'primary') : '') +
                     SV.lbtn('Open purchase', 'data-open="' + esc(row.id) + '"'),
            nextLabel: 'Next',
        }));
        const box = panel.closest('.sv-pop-box');
        if (box) box.classList.add('sv-pop-box--wide');
        wire(panel, [['data-resolve', () => PA.openResolve(row, reload)]]);
        if (o && o.start) { const go = panel.querySelector('[data-resolve]'); if (go) go.click(); }
    }

    function creditPanel(panel, c, reload) {
        if (!c) return missing(panel);
        SV.fill(panel, SV.panelHtml({
            kicker: 'Supplier credit', title: (c.supplier || 'Supplier') + ' · ' + PA.peso(c.left) + ' left',
            sections: [
                SV.note(esc('A balance with one supplier, used in parts when paying that supplier, until it is gone. Not cash.')),
                SV.section('Credit', SV.facts([['Left', peso(c.left)], ['Of', peso(c.amount)], ['Note', esc(c.note || '')]])),
            ],
            actions: (Number(c.left) === Number(c.amount) ? SV.lbtn('Void…', 'data-void-credit="' + esc(c.id) + '"', 'danger') : '') +
                     SV.lbtn('From this purchase', 'data-open="' + esc(c.purchase_id) + '"'),
            nextLabel: 'Next',
        }));
        wire(panel, [['data-void-credit', b => PA.voidModal('Void this supplier credit?', 'Only a credit nothing has used yet can be voided.',
            'pur_void_credit', { p_credit: b.dataset.voidCredit }, reload)]]);
    }

    // A decision that needs a note (reject, clear a flag), sent once.
    function noteModal(title, sub, label, fn, args, noteArg, onDone) {
        const opId = newOp();
        RA.modal({
            title, sub, submitLabel: label,
            body: '<label class="att-label">Note<input class="att-input" name="note" maxlength="300" required></label>',
            errorMessage: PA.errorMessage,
            onSubmit: async (form) => {
                if (!form.note.value.trim()) throw new Error('REASON_REQUIRED');
                await RA.rpc(fn, Object.assign({ p_op: opId, [noteArg]: form.note.value.trim() }, args));
            },
            onDone,
        });
    }

    const buyerOptions = (buyers, sel) => buyers.filter(b => b.can_buy || b.buyer_id === sel)
        .map(b => '<option value="' + esc(b.buyer_id) + '"' + (b.buyer_id === sel ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('');

    function giveModal(buyers, onDone) {
        const opId = newOp();
        const today = PA.localDay();
        RA.modal({
            title: 'Give petty cash',
            sub: 'Company money you hand a buyer for purchases. It counts on their balance at once; they return what is left at the end of the buying run.',
            submitLabel: 'Record',
            body: '<label class="att-label">Buyer<select class="att-input" name="buyer" required>' + buyerOptions(buyers) + '</select></label>' +
                  '<div class="pur-rec-row">' +
                    '<label class="att-label">Amount (₱)<input class="att-input" name="amount" inputmode="decimal" required></label>' +
                    '<label class="att-label">Given on<input class="att-input" type="date" name="day" max="' + esc(today) + '" value="' + esc(today) + '" required></label>' +
                    '<label class="att-label">How<select class="att-input" name="method">' +
                      ['cash', 'gcash', 'bank_transfer', 'other'].map(m => '<option value="' + m + '">' + esc(PA.PAY_METHOD[m]) + '</option>').join('') + '</select></label>' +
                  '</div>' +
                  '<label class="att-label">Note (optional)<input class="att-input" name="note" maxlength="300"></label>',
            errorMessage: PA.errorMessage,
            onSubmit: async (form) => {
                if (!(PA.parseMoney(form.amount.value) > 0)) throw new Error('BAD_AMOUNT');
                await RA.rpc('pur_cash_give', { p_op: opId, p_buyer: form.buyer.value, p_amount: String(PA.round2(PA.parseMoney(form.amount.value))),
                                                p_on: form.day.value, p_method: form.method.value, p_note: form.note.value });
            },
            onDone,
        });
    }

    // One labor / overhead payment from petty cash (0122), as a line (t and s are
    // escaped by SV.lines). A spend is voided by editing or deleting its entry in
    // Project Control — never from here, so it carries no button.
    function spendLine(x) {
        return { t: PA.peso(x.amount) + ' · ' + (PA.SPEND_LABEL[x.kind] || x.kind),
                 s: x.spent_on + ' — ' + [x.label, x.place].filter(Boolean).join(' · ') + (x.voided_at ? ' — voided: ' + x.void_reason : ''),
                 dim: !!x.voided_at, pills: x.voided_at ? [{ text: 'Voided', tone: 'red' }] : [] };
    }

    // One buyer's details in the pop-up (90 days), design C (owner's pick,
    // 10 Dec 2026): four tiles (cash held, shortfall, company owes, last
    // given / last count / own-money switch), then one tab per kind of entry
    // — petty cash given, returns, paid labor and overhead, cash counts,
    // repayments — each a table with its total. Voids live here.
    async function buyerPanel(panel, b, today, reload, o) {
        if (!b) return missing(panel);
        const mine = panel.dataset.svId;
        if (!panel.dataset.svRestore) panel.innerHTML = '<div class="sv-panel-empty">Loading…</div>';
        let d;
        try { d = await RA.rpc('pur_cash_buyer', { p_buyer: b.buyer_id }); } catch (e) { SV.error(panel, PA.errorMessage(e)); return; }
        if (!panel.isConnected || panel.dataset.svId !== mine) return;
        const f = PA.cashFigures(d);
        const lc = b.last_count;
        const diff = lc ? PA.round2(Number(lc.counted) - Number(lc.recorded)) : 0;
        const voidBtn = (attr, id) => SV.lbtn('Void', attr + '="' + esc(id) + '"');
        const RET = { reported: 'waiting for you', withdrawn: 'withdrawn by the buyer', confirmed: 'confirmed', rejected: 'rejected' };
        const pill = (text, tone) => '<span class="pur-bt-pill pur-bt-pill--' + tone + '">' + esc(text) + '</span>';
        const voided = pill('Voided', 'red');
        const day = v => esc(v ? RA.formatDay(v) : '—');
        const sum = list => PA.round2(list.reduce((a, x) => a + Number(x.amount || 0), 0));
        // One table row: date, what (html), tag (html), amount, button or Voided.
        const row = (when, what, tag, amount, act, dim) => '<div class="pur-bt-row' + (dim ? ' is-dim' : '') + '">' +
            '<span class="pur-bt-date">' + day(when) + '</span><span class="pur-bt-what">' + (what || '—') + '</span>' +
            '<span class="pur-bt-tag">' + (tag || '') + '</span><strong class="pur-bt-amt">' + amount + '</strong>' +
            '<span class="pur-bt-act">' + (dim ? voided : (act || '')) + '</span></div>';
        const countWord = k => {
            const x = PA.round2(Number(k.counted) - Number(k.recorded));
            return x === 0 ? pill('matched', 'green') : x < 0 ? pill('short ' + PA.peso(-x), 'red') : pill('over ' + PA.peso(x), 'gold');
        };
        const issues = d.issues || [], rets = d.returns || [], spends = PA.groupSpends(d.spends || []),
              counts = d.counts || [], repays = d.repayments || [];
        const live = list => list.filter(x => !x.voided_at);
        const TABS = [
            // Tab: Petty cash given
            { id: 'given', label: 'Petty cash given', n: issues.length, lede: 'Money handed to this buyer in the last 90 days.',
              total: ['Total given', sum(live(issues))], cols: ['Date', 'Note', 'How', 'Amount'],
              rows: issues.map(i => row(i.issued_on, esc((i.note || '') + (i.voided_at ? (i.note ? ' — ' : '') + 'voided: ' + i.void_reason : '')),
                  pill(PA.PAY_METHOD[i.method] || i.method, 'green') + (i.disputed_at && !i.dispute_cleared_at ? ' ' + pill('Not-received flag', 'gold') : ''),
                  peso(i.amount), voidBtn('data-void-issue', i.id), !!i.voided_at)) },
            // Tab: Returns
            { id: 'returns', label: 'Returns', n: rets.length, lede: 'Cash the buyer handed back. Only confirmed returns count.',
              total: ['Total confirmed', sum(live(rets).filter(r => r.status === 'confirmed'))], cols: ['Date', 'Note', 'Status', 'Amount'],
              rows: rets.map(r => row(r.handed_on, esc(r.decision_note || '') + photoLink(r.photo_url),
                  r.voided_at ? '' : pill(RET[r.status] || r.status, r.status === 'reported' ? 'gold' : r.status === 'confirmed' ? 'green' : 'grey'),
                  peso(r.amount), r.status === 'confirmed' ? voidBtn('data-void-return', r.id) : '', !!r.voided_at)) },
            // Tab: Paid labor and overhead (no void here: edited or deleted in Project Control)
            { id: 'spends', label: 'Paid labor and overhead', n: spends.length, lede: 'Labor and overhead paid from this buyer\'s petty cash. Edited or deleted in Project Control, never here.',
              total: ['Total paid', sum(live(spends))], cols: ['Date', 'What and where', 'Kind', 'Amount'],
              rows: spends.map(x => row(x.spent_on, esc([x.label, x.place].filter(Boolean).join(' · ') + (x.voided_at ? ' — voided: ' + x.void_reason : '')),
                  pill(PA.SPEND_LABEL[x.kind] || x.kind, 'grey'), peso(x.amount), '', !!x.voided_at)) },
            // Tab: Cash counts
            { id: 'counts', label: 'Cash counts', n: counts.length, lede: 'What was counted, against the balance recorded that day. A record only: it changes no balance.',
              total: null, cols: ['Date', 'Recorded that day', 'Result', 'Counted'],
              rows: counts.map(k => row(k.counted_on, esc('recorded ' + PA.peso(Math.max(0, Number(k.recorded))) + (k.note ? ' — ' + k.note : '') +
                  (k.voided_at ? ' — voided' + (k.void_reason ? ': ' + k.void_reason : '') : '')),
                  k.voided_at ? '' : countWord(k), peso(k.counted), voidBtn('data-void-count', k.id), !!k.voided_at)) },
            // Tab: Repayments of own money
            { id: 'repays', label: 'Repayments', n: repays.length, lede: 'Repayments of own money: the company paying the buyer back.',
              total: ['Total repaid', sum(live(repays))], cols: ['Date', 'Note', 'How', 'Amount'],
              rows: repays.map(x => row(x.paid_on, esc((x.note || '') + (x.voided_at ? (x.note ? ' — ' : '') + 'voided: ' + (x.void_reason || '') : '')),
                  pill(PA.PAY_METHOD[x.method] || x.method, 'green'), peso(x.amount), voidBtn('data-void-repay', x.id), !!x.voided_at)) },
        ];
        if (!TABS.some(t => t.id === ui.buyerTab)) ui.buyerTab = 'given';
        const tile = (cls, label, value, sub) => '<div class="pur-bt-tile' + cls + '"><div class="pur-bt-tile-k">' + label + '</div>' +
            '<div class="pur-bt-tile-v">' + value + '</div>' + (sub ? '<div class="pur-bt-tile-s">' + sub + '</div>' : '') + '</div>';
        const fact = (k, v) => '<div class="pur-bt-fact"><span>' + esc(k) + '</span><span>' + v + '</span></div>';
        const body = '<div class="pur-bt">' +
            '<div class="pur-bt-tiles">' +
              tile(' is-dark', 'Cash held', peso(f.held), 'by the records') +
              tile(f.shortfall > 0 ? ' is-short' : '', 'Unreconciled shortfall', peso(f.shortfall),
                   f.shortfall > 0 ? 'Spent more than given · not settled' : 'Nothing short') +
              tile('', 'Company owes', peso(f.owes), 'for their own money' + (f.toReview > 0 ? ' · ' + peso(f.toReview) + ' to review' : '')) +
              '<div class="pur-bt-tile is-facts">' +
                fact('Last given', b.last_given_on ? day(b.last_given_on) + ' <small>' + esc(daysAgo(b.last_given_on, today)) + '</small>' : '—') +
                fact('Last count', lc ? day(lc.counted_on) + ' <small>' +
                    (diff === 0 ? 'matched' : diff < 0 ? 'short ' + esc(PA.peso(-diff)) : 'over ' + esc(PA.peso(diff))) + '</small>' : '—') +
                (f.pending > 0 ? fact('Returns waiting', peso(f.pending)) : '') +
              '</div>' +
            '</div>' +
            // A slim row under the tiles (owner, 10 Dec 2026: keeps the tiles short).
            '<div class="pur-bt-own" title="Allowed / Off. While off, own-money payments wait for you to accept or reject.">' +
              '<div><strong>May use own money</strong><span class="pur-bt-own-help"> — while off, own-money payments wait for you to accept or reject.</span></div>' +
              '<label class="att-switch"><input type="checkbox" data-own="' + esc(b.buyer_id) + '"' + (b.own_money ? ' checked' : '') +
                ' aria-label="May use own money"> ' + (b.own_money ? 'Allowed' : 'Off') + '</label>' +
            '</div>' +
            '<div class="pur-bt-tabs" role="tablist">' + TABS.map(t => '<button type="button" role="tab" class="pur-bt-tabbtn' + (t.id === ui.buyerTab ? ' is-on' : '') + '"' +
                ' aria-selected="' + (t.id === ui.buyerTab) + '" data-btab="' + t.id + '">' + esc(t.label) + ' <span class="pur-bt-n">' + t.n + '</span></button>').join('') + '</div>' +
            TABS.map(t => '<div class="pur-bt-pane" role="tabpanel" data-bpane="' + t.id + '"' + (t.id === ui.buyerTab ? '' : ' hidden') + '>' +
                '<div class="pur-bt-lede"><span>' + esc(t.lede) + '</span>' +
                  (t.total ? '<span class="pur-bt-total">' + esc(t.total[0]) + ' <strong>' + peso(t.total[1]) + '</strong></span>' : '') + '</div>' +
                (t.rows.length
                    ? '<div class="pur-bt-table"><div class="pur-bt-row pur-bt-head">' + t.cols.map((c, i) => '<span' + (i === 3 ? ' class="pur-bt-amt"' : '') + '>' + esc(c) + '</span>').join('') +
                        '<span></span></div>' + t.rows.join('') + '</div>' +
                      (t.rows.some(r => /is-dim/.test(r)) ? '<p class="pur-bt-foot">' + (t.total ? 'Voided entries stay on the list, faded, and do not count in the total.' : 'Voided entries stay on the list, faded.') + '</p>' : '')
                    : '<div class="pur-bt-empty">None in the last 90 days.</div>') +
            '</div>').join('') +
        '</div>';
        SV.fill(panel, SV.panelHtml({
            kicker: 'Buyer details',
            title: d.name,
            pills: [].concat(f.shortfall > 0 ? [{ text: 'Unreconciled shortfall', tone: 'red' }] : [],
                Number(b.open_disputes) > 0 ? [{ text: 'Not-received flag', tone: 'red' }] : [],
                f.toReview > 0 ? [{ text: PA.peso(f.toReview) + ' to review', tone: 'gold' }] : [],
                b.can_buy ? [] : [{ text: 'Buyer switch off', tone: 'none' }]),
            sub: (b.can_buy ? 'Staff buyer' : 'Buyer switch off') + ' · last 90 days',
            sections: [body],
            actions: SV.lbtn('Count cash', 'data-count', 'primary') + (f.owes > 0 ? SV.lbtn('Repay own money', 'data-repay') : ''),
            nextLabel: 'Next buyer',
        }));
        // Design C needs the wide pop-up (the tiles and tables). SplitView takes
        // "wide" off again whenever the next item opens.
        const box = panel.closest('.sv-pop-box');
        if (box) box.classList.add('sv-pop-box--wide');
        const again = () => { reload(); };
        const own = panel.querySelector('[data-own]');
        if (own) own.addEventListener('change', async () => {
            try { await RA.rpc('pur_set_own_money', { p_buyer: own.dataset.own, p_on: own.checked }); } catch (e) { PA.notice(e); }
            reload();
        });
        wire(panel, [
            ['data-btab', x => {
                ui.buyerTab = x.dataset.btab;
                panel.querySelectorAll('[data-btab]').forEach(t => { const on = t === x; t.classList.toggle('is-on', on); t.setAttribute('aria-selected', String(on)); });
                panel.querySelectorAll('[data-bpane]').forEach(p => { p.hidden = p.dataset.bpane !== ui.buyerTab; });
            }],
            ['data-count', () => countModal(b, again)],
            ['data-repay', () => repayModal(b, f.owes, again)],
            ['data-void-issue', x => PA.voidModal('Void this petty cash entry?', 'It leaves the buyer\'s balance and stays in the history, marked void.', 'pur_cash_void_issue', { p_issue: x.dataset.voidIssue }, again)],
            ['data-void-return', x => PA.voidModal('Void this confirmed return?', 'The amount goes back on the buyer\'s balance.', 'pur_cash_void_return', { p_return: x.dataset.voidReturn }, again)],
            ['data-void-count', x => PA.voidModal('Void this cash count?', 'A count is a record only; voiding it changes no balance.', 'pur_cash_void_count', { p_count: x.dataset.voidCount }, again)],
            ['data-void-repay', x => PA.voidModal('Void this repayment?', 'The company owes the buyer that amount again.', 'pur_void_repayment', { p_repayment: x.dataset.voidRepay }, again)],
        ]);
    }

    function countModal(b, onDone) {
        const opId = newOp();
        const today = PA.localDay();
        RA.modal({
            title: 'Count cash — ' + b.name,
            sub: 'What you counted, shown against the balance recorded that day. A record only: it changes no balance.',
            submitLabel: 'Record count',
            body: '<div class="pur-rec-row"><label class="att-label">Counted (₱)<input class="att-input" name="amount" inputmode="decimal" required></label>' +
                  '<label class="att-label">On<input class="att-input" type="date" name="day" max="' + esc(today) + '" value="' + esc(today) + '"></label></div>' +
                  '<label class="att-label">Note (optional)<input class="att-input" name="note" maxlength="300"></label>',
            errorMessage: PA.errorMessage,
            onSubmit: async (form) => {
                if (PA.parseMoney(form.amount.value) == null) throw new Error('BAD_AMOUNT');
                await RA.rpc('pur_cash_count', { p_op: opId, p_buyer: b.buyer_id, p_on: form.day.value,
                                                 p_counted: String(PA.round2(PA.parseMoney(form.amount.value))), p_note: form.note.value });
            },
            onDone,
        });
    }

    function repayModal(b, owes, onDone) {
        const opId = newOp();
        const today = PA.localDay();
        RA.modal({
            title: 'Repay ' + b.name,
            sub: 'The company owes ' + PA.peso(owes) + ' for their own money. A repayment is not an expense and not petty cash.',
            submitLabel: 'Record repayment',
            body: '<div class="pur-rec-row"><label class="att-label">Amount (₱)<input class="att-input" name="amount" inputmode="decimal" value="' + esc(String(owes)) + '" required></label>' +
                  '<label class="att-label">Paid on<input class="att-input" type="date" name="day" max="' + esc(today) + '" value="' + esc(today) + '"></label>' +
                  '<label class="att-label">How<select class="att-input" name="method">' +
                    Object.keys(PA.PAY_METHOD).map(m => '<option value="' + m + '">' + esc(PA.PAY_METHOD[m]) + '</option>').join('') + '</select></label></div>' +
                  '<label class="att-label">Note (optional)<input class="att-input" name="note" maxlength="300"></label>',
            errorMessage: PA.errorMessage,
            onSubmit: async (form) => {
                const a = PA.parseMoney(form.amount.value);
                if (!(a > 0)) throw new Error('BAD_AMOUNT');
                if (a > Number(owes)) throw new Error('OVER_OWED');
                await RA.rpc('pur_repay_buyer', { p_op: opId, p_buyer: b.buyer_id, p_amount: String(PA.round2(a)), p_on: form.day.value,
                                                  p_method: form.method.value, p_note: form.note.value });
            },
            onDone,
        });
    }

    if (root.YearView) root.YearView.onChange(() => { ui.report = null; });

    // The daily report (Q18, Q20): one buyer, Philippine days, print and CSV.
    async function reportPanel(host, buyers, today, keep) {
        const last = root.YearView ? root.YearView.defaultDay(today) : today;   // a past year opens on its December
        const st = keep || { buyer: (buyers.find(b => b.can_buy) || buyers[0] || {}).buyer_id || '', from: last.slice(0, 8) + '01', to: last, view: 'kind' };
        ui.report = st;
        host.innerHTML =
            '<div class="pur-report">' +
              '<div class="att-toolbar">' +
                '<label class="att-label">Buyer<select class="att-input" data-r="buyer">' + buyerOptions(buyers.concat([]), st.buyer) +
                  buyers.filter(b => !b.can_buy && b.buyer_id !== st.buyer).map(b => '<option value="' + esc(b.buyer_id) + '">' + esc(b.name) + '</option>').join('') + '</select></label>' +
                '<label class="att-label">From<input class="att-input" type="date" data-r="from" value="' + esc(st.from) + '"></label>' +
                '<label class="att-label">To<input class="att-input" type="date" data-r="to" value="' + esc(st.to) + '"></label>' +
                '<span class="pur-spacer"></span>' +
                '<button type="button" class="att-btn" data-print disabled>Print</button>' +
                '<button type="button" class="att-btn" data-csv disabled>CSV</button>' +
                '<button type="button" class="att-btn att-btn--primary" data-pdf disabled>Download PDF</button>' +
              '</div><div data-r-body><div class="att-empty">Loading…</div></div>' +
            '</div>';
        host.querySelectorAll('[data-r]').forEach(el => el.addEventListener('change', () => { st[el.dataset.r] = el.value; reportPanel(host, buyers, today, st); }));
        if (!st.buyer) { host.querySelector('[data-r-body]').innerHTML = '<div class="att-empty">No buyer.</div>'; return; }
        // Quick Buyer / From / To changes start overlapping calls; only the
        // newest answer may fill the panel and wire its buttons.
        const gen = ++ui.reportGen;
        let rep;
        try { rep = await RA.rpc('pur_cash_report', { p_buyer: st.buyer, p_from: st.from, p_to: st.to }); }
        catch (e) {
            if (gen !== ui.reportGen) return;
            host.querySelector('[data-r-body]').innerHTML = '<div class="att-info att-info--warn"><div>' + esc(PA.errorMessage(e)) + '</div></div>'; return;
        }
        if (gen !== ui.reportGen) return;
        // Print keeps the day-by-day rows; the screen opens grouped by kind (design B, 9 Dec 2026).
        const table = reportTable(rep);
        const waiting = (rep.pending_returns || []).length ? '<p class="req-muted">Returns waiting for your confirmation (not in the balance yet): ' +
               rep.pending_returns.map(r => esc(PA.peso(r.amount) + ' handed over ' + r.handed_on)).join(', ') + '</p>' : '';
        const draw = () => {
            const body = host.querySelector('[data-r-body]');
            const byDay = st.view === 'day';
            // By kind nets out what was voided within these days (owner, 17 Dec 2026); Day by day keeps every row.
            const voidNote = byDay
                ? '<p class="req-muted">A voided entry stays on its own day, marked; the void is a row on the day it was made, so a past day\'s closing never changes.</p>'
                : '<p class="req-muted">An entry voided within these days is crossed out and not counted. Voids lists only entries from before these days. Day by day shows every entry and void.</p>';
            body.innerHTML = '<div class="att-seg pur-dr-view" role="group" aria-label="Show the report">' +
                    '<button type="button" class="att-seg-btn' + (byDay ? '' : ' is-on') + '" data-view="kind" aria-pressed="' + !byDay + '">By kind</button>' +
                    '<button type="button" class="att-seg-btn' + (byDay ? ' is-on' : '') + '" data-view="day" aria-pressed="' + byDay + '">Day by day</button>' +
                '</div>' + (byDay ? table : reportGrouped(rep)) + waiting + voidNote;
            body.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { st.view = b.dataset.view; draw(); }));
        };
        draw();
        const print = host.querySelector('[data-print]'), csv = host.querySelector('[data-csv]');
        print.disabled = false; csv.disabled = false;
        print.addEventListener('click', () => {
            const w = root.open('', '_blank');
            if (!w) return PA.notice('Allow pop-ups for this site to print.');
            w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Petty cash — ' + esc(rep.name) + '</title>' +
                '<style>body{font:13px system-ui,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left}' +
                'td.n{text-align:right}tr.k td{font-weight:600;background:#f6f6f6}</style></head><body>' +
                '<h2>Petty cash — ' + esc(rep.name) + '</h2><p>' + esc(rep.from + ' to ' + rep.to) +
                '. Petty cash is outside Spent and Profit. Returns count on the day the owner confirmed them.</p>' + table + '</body></html>');
            w.document.close();
            w.focus();
            w.print();
        });
        csv.addEventListener('click', () => {
            const blob = new Blob([PA.reportCsv(rep)], { type: 'text/csv;charset=utf-8' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'petty-cash-' + String(rep.name || 'buyer').replace(/[^A-Za-z0-9]+/g, '-') + '-' + rep.from + '-to-' + rep.to + '.csv';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        });
        // Download PDF (owner, 9 Dec 2026): the same report in the petty cash
        // report's design, js/petty-cash-pdf.js. Up to 7 days; read only.
        // Since 17 Dec it leaves out an entry voided within these days, like
        // the summary card, and its balance section holds the card's lines.
        const pdf = host.querySelector('[data-pdf]');
        const PP = root.PettyCashPdf;
        const range = PP ? PP.pcpRange(rep.from, rep.to) : { ok: false };
        const spent = (rep.days || []).some(d => (d.payments || []).length || (d.spends || []).length);
        if (!PP) pdf.title = 'Download PDF is not loaded — refresh the page';
        else if (!range.ok) pdf.title = 'Download PDF works for up to 7 days — use Print or CSV';
        else if (!spent) pdf.title = 'Nothing spent from petty cash in these days';
        else {
            pdf.disabled = false;
            pdf.addEventListener('click', async () => {
                pdf.disabled = true; pdf.textContent = 'Preparing…';
                try {
                    await root.PettyCashPdf.download(rep, { today: today, rpc: (name, args) => RA.rpc(name, args) });
                } catch (e) {
                    PA.notice(e && e.message === 'PDF_LIBRARY'
                        ? 'The PDF could not be made. Check the internet connection, or use Print.' : PA.errorMessage(e));
                } finally {
                    pdf.disabled = false; pdf.textContent = 'Download PDF';
                }
            });
        }
    }

    function reportTable(rep) {
        const rows = PA.reportRows(rep);
        if (!rows.length) return '<div class="att-empty">Nothing in these days. Opening and closing: ' + esc(PA.peso(Math.max(0, Number(rep.opening)))) + '.</div>';
        const money = (v) => v === '' || v == null ? '' : esc(PA.peso(v));
        return '<div class="req-table-wrap"><table class="att-table req-table"><thead><tr><th>Day</th><th>Entry</th><th>Detail</th><th>In</th><th>Out</th><th>Cash held</th></tr></thead><tbody>' +
            rows.map(r => '<tr' + (r.held != null ? ' class="k"' : '') + '><td>' + esc(r.day) + '</td><td>' + esc(r.what) + '</td><td>' + esc(r.detail) + '</td>' +
              '<td class="n">' + money(r.amountIn) + '</td><td class="n">' + money(r.amountOut) + '</td><td class="n">' +
              (r.held == null ? '' : money(r.held) + (r.shortfall > 0 ? ' <span class="att-pill att-pill--abandoned">shortfall ' + esc(PA.peso(r.shortfall)) + '</span>' : '')) +
              '</td></tr>').join('') + '</tbody></table></div>';
    }

    // Design B (owner, 9 Dec 2026): the report grouped by kind, with the
    // balance walk and where the money went beside it (PA.reportGroups).
    // Every word and peso is escaped; nothing here writes.
    const DR_COLOR = { supplier: '#2F5689', labor: '#1F6F6B', overhead: '#B07A12', returned: '#4E3F86', void: '#8E8E93' };
    const DR_SHORT = { supplier: 'Suppliers', labor: 'Labor', overhead: 'Overhead', returned: 'Returned', void: 'Voids' };
    const signedPeso = (v) => (Number(v) > 0 ? '+' : Number(v) < 0 ? '−' : '') + PA.peso(Math.abs(Number(v)));
    function reportGrouped(rep) {
        const g = PA.reportGroups(rep);
        if (!g.groups.length) return '<div class="att-empty">Nothing in these days. Opening and closing: ' + esc(PA.peso(g.openingHeld)) + '.</div>';
        const rail = reportRail(g);
        // A row voided within these days stays listed, crossed out and not counted.
        const row = (x, r) => '<div class="pur-dr-row' + (r.tags.some(t => t.tone === 'gold') ? ' is-flag' : '') + (r.counted === false ? ' is-void' : '') + '">' +
            (g.multiDay ? '<span class="pur-dr-day">' + esc(PA.niceDay(r.day, false)) + '</span>' : '') +
            '<span class="pur-dr-main"><span>' + esc(r.main) + '</span>' + (r.sub ? '<span class="pur-dr-sub">· ' + esc(r.sub) + '</span>' : '') +
                r.tags.map(t => '<span class="pur-dr-tag' + (t.tone === 'gold' ? ' pur-dr-tag--gold' : '') + '">' + esc(t.text) + '</span>').join('') + '</span>' +
            (r.places.length ? '<span class="pur-dr-places">' + r.places.map(p => '<span class="pur-dr-place">' + esc(p) + '</span>').join('') + '</span>' : '') +
            '<span class="pur-dr-amt pur-dr-m">' + esc(x.key === 'void' ? signedPeso(r.amount) : PA.peso(Math.abs(r.amount))) + '</span></div>';
        const groups = '<div class="pur-dr-groups">' + g.groups.map(x => '<section class="pur-dr-grp pur-dr-grp--' + x.key + '">' +
            '<div class="pur-dr-gh"><h3>' + esc(x.title) + '</h3><span class="pur-dr-n">' + x.rows.length + '</span>' +
                '<span class="pur-dr-sum pur-dr-m">' + esc(signedPeso(x.total)) + '</span></div>' +
            x.rows.map(r => row(x, r)).join('') + '</section>').join('') + '</div>';
        return '<div class="pur-dr">' + rail + groups + '</div>';
    }

    // The rail: cash held at the end, the walk from opening to closing and
    // where the money went (g = PA.reportGroups(rep)). The Download PDF's
    // "How much petty cash is left" (js/petty-cash-pdf.js) shows the same
    // lines from the same reportGroups.
    function reportRail(g) {
        const m = (v) => '<span class="pur-dr-m">' + esc(v) + '</span>';
        const walkRow = (label, value, cls) => '<div class="pur-dr-wr' + (cls ? ' ' + cls : '') + '"><span>' + esc(label) + '</span>' + m(value) + '</div>';
        const shortList = g.shortDays.slice(0, 5).map(d => PA.niceDay(d, false)).join(', ') + (g.shortDays.length > 5 ? ' and ' + (g.shortDays.length - 5) + ' more' : '');
        return '<aside class="pur-dr-rail">' +
            '<div><div class="pur-dr-k">Cash held at the end of ' + esc(PA.niceDay(g.lastDay)) + '</div><div class="pur-dr-held pur-dr-m">' + esc(PA.peso(g.held)) + '</div></div>' +
            (g.shortfall > 0 ? '<div class="pur-dr-short"><strong>Unreconciled shortfall ' + esc(PA.peso(g.shortfall)) + '</strong>' +
                '<span>Money out is ' + esc(PA.peso(g.shortfall)) + ' more than this buyer held.</span></div>' : '') +
            (g.shortDays.length ? '<p class="pur-dr-note">Also short at the end of ' + esc(shortList) + '. See Day by day.</p>' : '') +
            '<div class="pur-dr-walk">' +
                walkRow('Opening', PA.peso(g.openingHeld) + (g.openingShort > 0 ? ' (short ' + PA.peso(g.openingShort) + ')' : '')) +
                // A kind whose entries were all voided in these days adds nothing: no line for it.
                g.groups.filter(x => x.live > 0).map(x => walkRow((x.total < 0 ? '− ' : '+ ') + x.title, PA.peso(Math.abs(x.total)), x.key === 'in' ? 'is-in' : '')).join('') +
                walkRow('Closing', PA.peso(g.held), 'is-total') +
                (g.diff !== 0 ? '<p class="pur-dr-diff">These entries differ from the closing by ' + esc(PA.peso(Math.abs(g.diff))) + '. Please report it.</p>' : '') +
            '</div>' +
            (g.totalOut > 0 ? '<div><div class="pur-dr-k">Where the money went</div>' +
                '<div class="pur-dr-bar" role="img" aria-label="' + esc('Money out: ' + g.outs.map(o => DR_SHORT[o.key] + ' ' + o.pctText).join(', ')) + '">' +
                    g.outs.map(o => '<span style="width:' + o.pct.toFixed(2) + '%;background:' + DR_COLOR[o.key] + '"></span>').join('') + '</div>' +
                '<div class="pur-dr-legend">' + g.outs.map(o => '<span><i style="background:' + DR_COLOR[o.key] + '"></i>' +
                    esc(DR_SHORT[o.key] + ' ' + o.pctText) + '</span>').join('') + '</div></div>' : '') +
            '</aside>';
    }

    // ── A buyer: My cash ─────────────────────────────────────────────

    // A buyer (office v5): one "Your cash" card; its pop-up holds the
    // balance, what was given, returns and repayments, and Report a return….
    async function renderMyCash(host, me, opts) {
        let d;
        try { d = await RA.rpc('pur_my_cash'); } catch (e) { RA.fail(host, e); return; }
        if (PA.ui.tab !== 'cash') return;
        const reload = () => renderCash(host, me, { refreshPanel: true });
        const f = d.holder ? PA.cashFigures(d) : null;
        const card = d.holder ? {
            id: 'me',
            title: 'Company money you hold',
            sub: 'Company money you hold for purchases, and what the company owes you for your own money. None of it changes a project\'s costs.',
            meta: 'Company owes you ' + PA.peso(f.owes),
            right: PA.peso(f.held),
            pill: f.pending > 0 ? { text: 'Return waiting', tone: 'gold' } : null,
            chips: f.shortfall > 0 ? [{ text: 'Unreconciled shortfall', tone: 'red' }] : [],
            nextLabel: 'Report a return…',
        } : null;
        root.SplitView.render(host, PA.frame(host, me, {
            search: false,
            groups: [{ title: 'Your cash', tone: 'ink', rows: card ? [card] : [] }],
            empty: 'Petty cash is held by staff buyers. Nothing to show for this account.',
            selectedId: cui.sel,
            refreshPanel: !!(opts && opts.refreshPanel),
            onSelect: (id, panel, o) => {
                cui.sel = id;
                SV.fill(panel, SV.panelHtml({
                    kicker: 'Your cash',
                    title: 'Company money you hold',
                    sub: 'None of it changes a project\'s costs.',
                    sections: [
                        (f.shortfall > 0 ? SV.notice('gold', 'alert-triangle', 'Unreconciled shortfall ' + PA.peso(f.shortfall),
                            'You paid more than the petty cash on record — the owner will check it.') : ''),
                        SV.notice('grey', 'info', d.own_money ? 'You may use your own money when petty cash runs short.' : 'Ask the owner before using your own money.', ''),
                        SV.section('Now', SV.facts([
                            ['Cash held', peso(f.held)],
                            ['Return waiting', f.pending > 0 ? peso(f.pending) + ' <span class="req-muted">Counts once the owner confirms it.</span>' : ''],
                            ['Company owes you', peso(f.owes) + (f.toReview > 0 ? ' <span class="req-muted">' + peso(f.toReview) + ' waiting for the owner\'s OK.</span>' : '')],
                        ])),
                        SV.section('Petty cash you were given (90 days)', SV.note(esc('If an entry never reached you, say so — the owner checks it.')) +
                          SV.lines((d.issues || []).map(i => ({
                            t: PA.peso(i.amount) + ' · ' + (PA.PAY_METHOD[i.method] || i.method), s: 'Given ' + i.issued_on + (i.note ? ' — ' + i.note : '') +
                                (i.voided_at ? ' — voided: ' + i.void_reason : '') +
                                (i.dispute_cleared_at ? ' · Owner: ' + (i.dispute_cleared_note || '') : ''),
                            dim: !!i.voided_at,
                            pills: !i.voided_at && i.disputed_at && !i.dispute_cleared_at ? [{ text: 'You said not received', tone: 'gold' }] : [],
                            acts: !i.voided_at && !(i.disputed_at && !i.dispute_cleared_at) ? SV.lbtn('I did not receive this…', 'data-dispute="' + esc(i.id) + '"') : '',
                          })), 'Nothing here.')),
                        SV.section('Paid labor and overhead (90 days)', SV.note(esc('Labor and overhead you paid from your petty cash. Edited or deleted in Project Control, never here.')) +
                          SV.lines(PA.groupSpends(d.spends || []).map(spendLine), 'Nothing here.')),
                        SV.section('Returns', SV.note(esc('Reported returns wait for the owner.')) + SV.lines((d.returns || []).map(r => ({
                            t: PA.peso(r.amount), s: 'Handed over ' + r.handed_on + (r.decision_note ? ' · ' + r.decision_note : '') + (r.voided_at ? ' — voided by the owner' : ''),
                            pills: [{ text: { reported: 'waiting for the owner', withdrawn: 'withdrawn', confirmed: 'confirmed', rejected: 'rejected' }[r.status] || r.status,
                                      tone: r.status === 'reported' ? 'gold' : r.status === 'confirmed' ? 'done' : 'none' }],
                            facts: r.photo_url ? [['Photo', photoLink(r.photo_url).trim()]] : [],
                            acts: r.status === 'reported' ? SV.lbtn('Withdraw', 'data-withdraw="' + esc(r.id) + '"') : '',
                          })), 'Nothing here.')),
                        SV.section('Repaid to you (90 days)', SV.note(esc('What the company paid back for your own money.')) + SV.lines((d.repayments || []).map(x => ({
                            t: PA.peso(x.amount), s: x.paid_on + (x.voided_at ? ' — voided' : ''), dim: !!x.voided_at,
                          })), 'Nothing here.')),
                    ],
                    actions: SV.lbtn('Report a return…', 'data-return', 'primary'),
                    nextLabel: '',
                }));
                wire(panel, [
                    ['data-return', () => returnModal(f.held, reload)],
                    ['data-dispute', b => noteModal('I did not receive this',
                        'The owner sees your note. Your balance does not change until they settle it.', 'Send', 'pur_cash_dispute', { p_issue: b.dataset.dispute }, 'p_note', reload)],
                    ['data-withdraw', async b => { b.disabled = true;
                        try { await RA.rpc('pur_cash_withdraw_return', { p_op: newOp(), p_return: b.dataset.withdraw }); } catch (e) { PA.notice(e); }
                        reload(); }],
                ]);
                if (o && o.start) returnModal(f.held, reload);
            },
            onClose: () => { cui.sel = null; },
        }));
    }

    function returnModal(held, onDone) {
        const opId = newOp();
        const today = PA.localDay();
        RA.modal({
            title: 'Report a return',
            sub: 'Unused petty cash you handed back. It shows as "waiting" until the owner confirms it.',
            submitLabel: 'Report',
            body: '<div class="pur-rec-row"><label class="att-label">Amount (₱)<input class="att-input" name="amount" inputmode="decimal" value="' + (held > 0 ? esc(String(held)) : '') + '" required></label>' +
                  '<label class="att-label">Handed over on<input class="att-input" type="date" name="day" max="' + esc(today) + '" value="' + esc(today) + '"></label></div>' +
                  '<label class="att-label">To whom (optional)<input class="att-input" name="to" maxlength="120"></label>' +
                  '<label class="att-label">Note (optional)<input class="att-input" name="note" maxlength="300"></label>' +
                  '<label class="att-label">Photo (optional)<input class="att-input" type="file" name="photo" accept="image/*"></label>',
            errorMessage: PA.errorMessage,
            onSubmit: async (form) => {
                const a = PA.parseMoney(form.amount.value);
                if (!(a > 0)) throw new Error('BAD_AMOUNT');
                let photo = '';
                const file = form.photo.files && form.photo.files[0];
                // R13: its own private folder — the owner and this buyer only.
                if (file) photo = await root.DacsReceipts.uploadReceipt('petty_cash', await root.DacsReceipts.compressToBlob(file), root.currentDataUserId);
                await RA.rpc('pur_cash_report_return', { p_op: opId, p_amount: String(PA.round2(a)), p_handed_on: form.day.value,
                                                         p_handed_to: form.to.value, p_photo_url: photo, p_note: form.note.value });
            },
            onDone,
        });
    }
})(typeof window !== 'undefined' ? window : globalThis);