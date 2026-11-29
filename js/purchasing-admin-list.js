// ════════════════════════════════════════════════════════════════════
// Requests → Purchasing (0097). Buyers only (the nav hides it otherwise;
// the server refuses everyone else).
//
// One view with four tabs:
//   Shopping list    — this file: every open request line with something
//                      still to buy, its portions and who is buying each;
//   Purchases        — js/purchasing-admin-purchases.js;
//   Owner approvals  — js/purchasing-admin-purchases.js;
//   Cash             — js/purchasing-admin-cash.js (0102): the main owner's
//                      petty-cash tracker, or a buyer's own cash;
//   Company stock    — owner accounts, once stock is on (2C, 0105):
//                      js/stock-cost-admin.js.
//   Reconciliation   — owner accounts (Stage 4, 0109): where every purchase
//                      peso is, what is waiting, "Cover is right", money
//                      still out, bills to check — js/reconciliation-admin.js.
// "Record purchase" (js/purchasing-admin-record.js) opens from the list
// with the ticked lines.
// 0104: a line whose catalogue item is in the warehouse says so ("In
// warehouse: 12", a hint — no reservation) and, once stock is on, offers
// "Issue from stock" (js/stock-admin.js). "From stock" counts only issues.
//
// Wording (spec): Needed · Bought · Still to buy; "Unassigned / You /
// <name>"; assigning is NOT "arranged" — that stays its own button.
//
// Office redesign v5: every tab sits in the shared frame (PA.frame: title,
// pill tabs, the Record purchase pop-up). The Shopping list and Purchases
// are cards — a card's tick box adds the line to the purchase, the sticky
// "Record purchase (N)" records it, and a card opens its line (or
// purchase) in the pop-up. Owner approvals, Cash, Company stock and
// Reconciliation are cards too, each drawn by its own file in the same
// frame (PA.frame).
// Record purchase opens in the pop-up, wide, and is never closed by a
// stray click or Escape.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';
    const RA = root.RequestsAdmin;
    const PA = root.PurchasingAdmin;
    if (!RA || !PA) return;
    const esc = RA.esc;
    const SV = root.SplitView;
    const RECORD = '__record';

    // Survives navigation within the session, not a reload.
    const ui = { tab: 'list', lastTab: 'list', batchId: null, folderId: '', text: '', mine: false, unassigned: false, urgent: false, picked: {},
                 lineSel: null, recordOpen: false };
    PA.ui = ui;

    // Work Readiness: the Can buy now · On hold · All switch, remembered per browser.
    const SHOP_KEY = 'dacs.wr.shopFilter';
    PA.shopFilterGet = function () {
        try { const v = root.localStorage.getItem(SHOP_KEY); if (v === 'now' || v === 'hold' || v === 'all') return v; } catch (_) { /* no storage */ }
        return 'now';
    };
    // Every ticked line, shown or hidden by any filter: what Record purchase sends and counts.
    PA.pickedLines = function (lines, picked) { return (lines || []).filter(l => picked && picked[l.line_id]); };
    PA.shopFilterSet = function (v) { try { root.localStorage.setItem(SHOP_KEY, v); } catch (_) { /* no storage */ } };

    function tabs() {
        const t = (id, label) => ({ id, label });
        return [t('list', 'Shopping list'), t('purchases', 'Purchases'), t('approvals', 'Owner approvals'), t('cash', 'Cash'),
            (companyStockTab() ? t('company', 'Company stock') : ''),
            (reconcileTab() ? t('reconcile', 'Reconciliation') : '')].filter(Boolean);
    }

    const TAB_HELP = {
        list: 'Bought something on the list? Tick it, then press Record purchase.',
        purchases: 'Project Control purchases are listed here too — check the Source and the project before you void anything.',
    };

    // The frame every Purchasing tab shares: title, tabs, and the Record
    // purchase pop-up (PA.openRecord → ui.recordOpen), which any tab can show.
    function frame(host, me, extra) {
        const cfg = Object.assign({
            key: 'reqPurchasing',
            title: 'Purchasing',
            sub: 'Who is buying what, what was bought, and what is still to buy. Prices show here only.',
            tabs: tabs().map(t => Object.assign(t, { help: TAB_HELP[t.id] || '' })),
            tab: ui.tab,
            onTab: id => { ui.tab = id; ui.lastTab = id; renderPurchasing(host); },
        }, extra);
        const inner = cfg.onSelect, innerClose = cfg.onClose;
        // Once Record purchase is showing, a redraw behind it never reloads
        // it: what was typed stays.
        if (ui.recordOpen) { cfg.selectedId = RECORD; if (ui.recordShown) cfg.refreshPanel = false; }
        cfg.onSelect = (id, panel, o) => {
            if (id === RECORD) {
                ui.recordShown = true;
                const body = SV.page(panel, { kicker: 'Purchasing', title: 'Record purchase', wide: true, keep: true });
                body.classList.add('pur-tab', 'req-detail');
                return PA.renderRecord(body, me);
            }
            if (inner) inner(id, panel, o);
        };
        cfg.onClose = was => {
            if (was === RECORD) { ui.recordOpen = false; ui.recordShown = false; }
            else if (innerClose) innerClose(was);
        };
        return cfg;
    }
    PA.frame = frame;

    // Stage 4: the owner's checks — owner accounts (the server refuses anyone else).
    function reconcileTab() {
        return !!(root.ReconciliationAdmin && PA.ui.isOwner);
    }

    // 2C: the value of company stock — owner accounts, once stock is on.
    function companyStockTab() {
        return !!(root.StockCostAdmin && root.currentStockOn && PA.ui.isOwner);
    }

    // Needed · Bought · Still to buy — the pop-up's "Figures" (v5 facts).
    function figures(l) {
        const stat = (label, value) => [label, esc(PA.qty(value)) + ' ' + esc(l.unit)];
        return SV.facts([
            stat('Needed', l.needed),
            (Number(l.from_stock) > 0 ? stat('From stock', l.from_stock) : null),
            (l._tools && Number(l._tools.filled) > 0 ? stat('Tools issued', l._tools.filled) : null),
            stat('Bought', l.bought),
            stat('Still to buy', l.still_to_buy),
            (Number(l.extra) > 0 ? stat('Extra', l.extra) : null),
        ]);
    }

    // One weekly portion of the line (v5 "line"): which batch, what is still
    // to buy, who buys it, and its buttons.
    function portionLine(p, me) {
        const a = PA.portionActions(p, me);
        const who = PA.buyerLabel(p, me);
        const btn = (act, label, kind) => SV.lbtn(label, 'data-act="' + act + '" data-portion="' + esc(p.id) + '"', kind);
        return {
            t: 'Cutoff ' + RA.cutoffLabel(p.cutoff_at),
            s: 'To buy: ' + PA.qty(p.quantity - p.pending_reduction) + ' needed · ' +
               (Number(p.from_stock) > 0 ? esc(PA.qty(p.from_stock)) + ' from stock · ' : '') +
               (Number(p._tools) > 0 ? esc(PA.qty(p._tools)) + ' tools issued · ' : '') +
               PA.qty(p.bought) + ' bought · ' + PA.qty(p.still_to_buy) + ' still to buy',
            pills: [{ text: p.buyer_id ? 'Buyer: ' + who : who, tone: p.buyer_id ? 'none' : 'red' }]
                .concat(p.arranged ? [{ text: 'Arranged', tone: 'done' }] : [])
                .concat(p.changed ? [{ text: 'Quantity changed', tone: 'gold' }] : []),
            acts: (a.claim ? btn('claim', 'I\'ll buy this', 'primary') : '') +
                  (a.assign ? btn('assign', p.buyer_id ? 'Reassign…' : 'Assign…') : '') +
                  (a.release ? btn('release', 'Release') : '') +
                  btn(p.arranged ? 'unarrange' : 'arrange', p.arranged ? 'Undo arranged' : 'Mark arranged'),
        };
    }

    // The line's chips, on its card and on top of its pop-up.
    function chipsOf(l) {
        const portions = l.portions || [];
        const chips = [];
        if (l.urgent) chips.push({ text: 'URGENT' + (l.needed_by ? ' · by ' + RA.formatDay(l.needed_by) : ''), tone: 'red' });
        if (Number(l.unit_checks) > 0) chips.push({ text: 'Office check waiting', tone: 'check' });
        if (portions.some(p => p.changed)) chips.push({ text: 'Quantity changed', tone: 'gold' });
        if (Number(l.still_to_buy) > 0 && Number(l.in_warehouse) > 0) chips.push({ text: 'In warehouse', tone: 'check' });
        const wr = root.WR && root.WR.chip(l.scope);
        if (wr) chips.push(wr);
        return chips;
    }

    // A Shopping list card (v5): To buy / Arranged, the line, still to buy, who buys it.
    function cardOf(l, me) {
        const canBuy = Number(l.still_to_buy) > 0;
        const portions = l.portions || [];
        const buyers = portions.map(p => PA.buyerLabel(p, me)).filter((v, i, a) => a.indexOf(v) === i);
        const arranged = portions.length && portions.every(p => p.arranged);
        return {
            id: l.line_id,
            title: l.description + (l.spec ? ' · ' + l.spec : ''),
            sub: l.project_name + ' · ' + l.work_name + ' · requested by ' + l.requester_name,
            meta: 'Buyer: ' + buyers.join(', '),
            right: PA.qty(l.still_to_buy) + ' ' + l.unit,
            pill: !canBuy ? { text: 'Bought', tone: 'done' } : arranged ? { text: 'Arranged', tone: 'done' } : { text: 'To buy', tone: 'gold' },
            chips: chipsOf(l),
            stripe: l.urgent ? 'red' : '',
            nextLabel: canBuy && Number(l.in_warehouse) > 0 && root.StockAdmin && root.currentStockOn ? 'Issue from stock…' : '',
            tick: canBuy ? { on: !!ui.picked[l.line_id], label: 'Add to the purchase' } : null,
        };
    }

    // Cards sit under their weekly batch (the earliest one still to buy).
    function groupsOf(shown, batches, me) {
        const out = [], byKey = {};
        shown.forEach(l => {
            const open = (l.portions || []).filter(p => Number(p.still_to_buy) > 0);
            const first = (open.length ? open : (l.portions || [])).map(p => p.cutoff_at).filter(Boolean).sort()[0] || '';
            if (!byKey[first]) {
                const b = batches.find(x => first && Date.parse(x.cutoff_at) === Date.parse(first));
                byKey[first] = { title: first ? 'Cutoff ' + RA.cutoffLabel(first) + (b ? ' · Buy ' + RA.formatDay(b.purchase_on) : '') : 'No weekly batch',
                                 tone: 'ink', time: first ? Date.parse(first) : Infinity, rows: [] };
                out.push(byKey[first]);
            }
            byKey[first].rows.push(cardOf(l, me));
        });
        return out.sort((x, y) => x.time - y.time);
    }

    // Work Readiness: the pop-up's Scope section — state, source, Change. Nothing
    // without WR, or when the line has no scope to show (off / no BOQ / old server).
    function scopeSection(l) {
        const WR = root.WR, chip = WR && WR.chip(l.scope);
        if (!chip) return '';
        const named = l.scope.why === 'started' || l.scope.why === 'not_started';
        const head = (named ? '<strong>' + esc(l.scope.scope_name || '') + '</strong> ' : '') + SV.pills([chip]);
        return SV.section(WR.WORDS.scope, '<div class="pur-scope">' + head + ' ' +
            SV.lbtn('Change', 'data-scope-change="' + esc(l.line_id) + '"') + '</div>');
    }

    // One request line in the pop-up (v5): what to do now, Figures, the
    // tools issued for it, and its Weekly portions.
    function linePanel(l, me) {
        const canBuy = Number(l.still_to_buy) > 0;
        const stockBtn = root.StockAdmin && root.currentStockOn
            ? '<button type="button" class="att-btn att-btn--primary" data-issue="' + esc(l.line_id) + '">Issue from stock…</button>' : '';
        // 0104: warehouse stock of this catalogue item — a hint to check
        // before buying (no reservation, Q9); issuing is what counts.
        const step = canBuy && Number(l.in_warehouse) > 0
            ? SV.nextStep('In warehouse: ' + PA.qty(l.in_warehouse) + ' ' + (l.in_warehouse_unit || l.unit) + ' — check before buying', stockBtn)
            : canBuy ? SV.nextStep('Bought it? Tick it on its card, then press Record purchase.', '') : '';
        return SV.panelHtml({
            kicker: 'Shopping list · one request line',
            title: l.description + (l.spec ? ' · ' + l.spec : ''),
            pills: chipsOf(l),
            sub: l.project_name + ' · ' + l.work_name + ' · requested by ' + l.requester_name + (l.catalog_name ? ' · ' + l.catalog_name : ''),
            step: step,
            sections: [
                SV.section('Figures', figures(l)),
                // 0107 (Q14): each tool issued for this line — one bought for it
                // counts through its purchase, once.
                (l._tools && l._tools.tools.length
                    ? SV.section('Tools', SV.note('Issued: ' + l._tools.tools.map(t => '<strong>' + esc(t.label) + '</strong> with ' +
                      esc(t.holder_name) + (t.counted ? '' : ', bought for this')).join('; ')))
                    : ''),
                SV.section('Weekly portions', SV.lines((l.portions || []).map(p => portionLine(p, me)), 'No weekly portion.')),
                scopeSection(l),
            ],
            nextLabel: 'Next item',
        });
    }

    // The list's status sentence (it was a row of chips).
    function summaryText(lines, me) {
        const s = PA.listSummary(lines, me.userId);
        const parts = [s.lines + ' item' + (s.lines === 1 ? '' : 's') + ' to buy'];
        [[s.urgent, 'urgent'], [s.changed, 'quantity changed'], [s.unitChecks, 'unit check'], [s.unassigned, 'unassigned'], [s.mine, 'yours']]
            .forEach(([n, text]) => { if (n) parts.push(n + ' ' + text); });
        return parts.join(' · ');
    }

    let listData = null;    // { batches, lines, projects } as last loaded

    async function renderList(host, me, opts) {
        let batches, lines;
        try {
            batches = await RA.rpc('pr_office_batches');
            batches = batches || [];
            if (ui.batchId === null) {
                const now = Date.now();
                const current = batches.find(b => Date.parse(b.cutoff_at) > now);
                ui.batchId = current ? current.id : '';
            }
            if (ui.batchId && !batches.some(b => b.id === ui.batchId)) ui.batchId = '';
            lines = await RA.rpc('pur_shopping_list', { p_batch: ui.batchId || null, p_folder: ui.folderId || null, p_scope: 'open' });
        } catch (e) { RA.fail(host, e); return; }
        if (ui.tab !== 'list') return;    // another tab was chosen while this loaded
        lines = lines || [];
        // 0107 (Q14): the tools issued for these lines, while tools are on.
        let tools = {};
        if (root.currentToolsOn && lines.length) {
            try { tools = (await RA.rpc('tl_line_tools', { p_lines: lines.map(l => l.line_id) })) || {}; } catch (_) { tools = {}; }
        }
        lines.forEach(l => {
            l._tools = tools[l.line_id] || null;
            (l.portions || []).forEach(p => { p._tools = l._tools && l._tools.portions ? Number(l._tools.portions[p.id] || 0) : 0; });
        });
        const projects = [];
        lines.forEach(l => { if (!projects.some(p => p.id === l.project_id)) projects.push({ id: l.project_id, name: l.project_name }); });
        listData = { batches, lines, projects };
        drawList(host, me, opts);
    }

    function drawList(host, me, opts) {
        const { batches, lines, projects } = listData;
        const reload = () => renderList(host, me, { refreshPanel: true });
        const sw = root.WR && root.WR.shopSwitch ? root.WR.shopSwitch(lines) : { show: false };
        const mode = sw.show ? PA.shopFilterGet() : 'all';
        const shown = PA.filterList(sw.show ? root.WR.filterLines(lines, mode) : lines, { text: ui.text, mineOnly: ui.mine, unassignedOnly: ui.unassigned, urgentOnly: ui.urgent, userId: me.userId });
        if (opts && opts.leaveSelection && ui.lineSel && !shown.some(l => l.line_id === ui.lineSel)) ui.lineSel = null;
        const pickedCount = Object.keys(ui.picked).filter(k => ui.picked[k] && lines.some(l => l.line_id === k)).length;
        const wrSwitch = !sw.show ? '' :
            '<div class="sv-seg" role="group" aria-label="Can buy now or on hold">' +
              [['now', root.WR.WORDS.canBuy, sw.now], ['hold', root.WR.WORDS.onHold, sw.hold], ['all', 'All', sw.all]].map(o =>
                '<button type="button" class="sv-seg-btn' + (o[0] === mode ? ' is-on' : '') + '" aria-pressed="' + (o[0] === mode) +
                '" data-wr-shop="' + o[0] + '">' + esc(o[1]) + ' · ' + o[2] + '</button>').join('') +
            '</div>';
        const toolbar = wrSwitch +
            '<select class="sv-select" data-batch aria-label="Weekly batch">' +
              '<option value="">All weekly batches</option>' +
              batches.map(b => '<option value="' + esc(b.id) + '"' + (b.id === ui.batchId ? ' selected' : '') + '>' +
                esc('Cutoff ' + RA.cutoffLabel(b.cutoff_at) + ' · Buy ' + RA.formatDay(b.purchase_on)) + '</option>').join('') +
            '</select>' +
            '<select class="sv-select" data-folder aria-label="Project">' +
              '<option value="">All projects</option>' +
              projects.map(p => '<option value="' + esc(p.id) + '"' + (p.id === ui.folderId ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') +
            '</select>' +
            '<div class="pur-quick" role="group" aria-label="Quick filters">' +
              '<label class="pur-chip"><input type="checkbox" data-mine' + (ui.mine ? ' checked' : '') + '><span>Mine</span></label>' +
              '<label class="pur-chip"><input type="checkbox" data-unassigned' + (ui.unassigned ? ' checked' : '') + '><span>Unassigned</span></label>' +
              '<label class="pur-chip"><input type="checkbox" data-urgent' + (ui.urgent ? ' checked' : '') + '><span>Urgent</span></label>' +
            '</div>' +
            (pickedCount ? '<button type="button" class="att-btn" data-clear-picks>Clear</button>' : '') +
            '<button type="button" class="att-btn" data-unplanned><i data-lucide="plus"></i> Purchase with no request</button>';

        root.SplitView.render(host, frame(host, me, {
            lede: summaryText(lines, me),
            search: { placeholder: 'Search item, project, worker…', value: ui.text, onInput: t => { ui.text = t; drawList(host, me, { leaveSelection: true }); } },
            toolbar: toolbar,
            onToolbar: el => {
                el.querySelector('[data-batch]').addEventListener('change', e => { ui.batchId = e.target.value; ui.picked = {}; renderList(host, me); });
                el.querySelector('[data-folder]').addEventListener('change', e => { ui.folderId = e.target.value; renderList(host, me); });
                el.querySelector('[data-mine]').addEventListener('change', e => { ui.mine = e.target.checked; drawList(host, me, { leaveSelection: true }); });
                el.querySelector('[data-unassigned]').addEventListener('change', e => { ui.unassigned = e.target.checked; drawList(host, me, { leaveSelection: true }); });
                el.querySelector('[data-urgent]').addEventListener('change', e => { ui.urgent = e.target.checked; drawList(host, me, { leaveSelection: true }); });
                el.querySelectorAll('[data-wr-shop]').forEach(b => b.addEventListener('click', () => {
                    PA.shopFilterSet(b.dataset.wrShop); drawList(host, me, { leaveSelection: true });
                }));
                const clr = el.querySelector('[data-clear-picks]');
                if (clr) clr.addEventListener('click', () => { ui.picked = {}; drawList(host, me); });
                el.querySelector('[data-unplanned]').addEventListener('click', () => PA.openRecord({ requestLines: [] }));
            },
            showing: shown.length ? 'Showing ' + shown.length + ' of ' + lines.length : '',
            groups: groupsOf(shown, batches, me),
            empty: lines.length ? 'Nothing matches these filters.' : 'Nothing left to buy in this batch.',
            onTick: (id, on) => { ui.picked[id] = on; drawList(host, me); },
            tickBar: { label: 'Record purchase', count: PA.pickedLines(lines, ui.picked).length, onClick: () => {
                const picked = PA.pickedLines(lines, ui.picked);
                if (picked.length) PA.openRecord({ requestLines: picked, batchId: ui.batchId || '', onDone: () => { ui.picked = {}; } });
            } },
            selectedId: ui.lineSel,
            refreshPanel: !!(opts && opts.refreshPanel),
            onSelect: (id, panel, o) => {
                ui.lineSel = id;
                const l = lines.find(x => x.line_id === id);
                if (!l) { SV.error(panel, 'This item is no longer on the list. It may be bought already.'); return; }
                SV.fill(panel, linePanel(l, me));
                // One handler per panel (assigned, never added): a fresh
                // panel per item, so nothing stacks.
                panel.onclick = e => {
                    const b = e.target.closest('[data-act]');
                    if (b && b.dataset.portion) { act(b.dataset.act, b.dataset.portion, lines, me, reload); return; }
                    const sc = e.target.closest('[data-scope-change]');
                    if (sc && root.WR) {
                        root.WR.pickScope(sc.dataset.scopeChange).then(st => { if (st) reload(); });
                        return;
                    }
                    const issue = e.target.closest('[data-issue]');
                    const line = l;
                    if (issue && root.StockAdmin) root.StockAdmin.openIssue(line, reload);
                };
                // The card's "Issue from stock…" button: start that step.
                if (o && o.start) { const go = panel.querySelector('[data-issue]'); if (go) go.click(); }
            },
            onClose: () => { ui.lineSel = null; },
        }));
    }

    async function act(kind, portionId, lines, me, reload) {
        const line = lines.find(l => (l.portions || []).some(p => p.id === portionId));
        const p = line && line.portions.find(x => x.id === portionId);
        if (!p) return;
        const run = async (name, args) => {
            try { await RA.rpc(name, args); reload(); }
            catch (e) { PA.notice(e); }
        };
        if (kind === 'claim') return run('pur_assign_portion', { p_portion: p.id, p_buyer: me.userId, p_quantity: null, p_note: null });
        if (kind === 'release') return run('pur_assign_portion', { p_portion: p.id, p_buyer: null, p_quantity: null, p_note: null });
        if (kind === 'arrange' || kind === 'unarrange') return run('pr_office_set_arranged', { p_portion: p.id, p_arranged: kind === 'arrange' });
        if (kind === 'assign') {
            let options;
            try { options = await RA.rpc('pur_buyer_options'); } catch (e) { return PA.notice(e); }
            RA.modal({
                title: (p.buyer_id ? 'Reassign' : 'Assign') + ' — ' + line.description,
                sub: 'Still to buy: ' + PA.qty(p.still_to_buy) + ' ' + line.unit + '. What was already bought stays with whoever bought it.',
                body:
                    '<label class="att-label">Buyer<select class="att-input" name="buyer">' +
                      (options || []).map(o => '<option value="' + esc(o.user_id) + '"' + (o.user_id === p.buyer_id ? ' selected' : '') + '>' +
                        esc(o.is_me ? 'You (' + o.name + ')' : o.name) + '</option>').join('') +
                    '</select></label>' +
                    '<label class="att-label">Quantity<input class="att-input" name="qty" inputmode="decimal" value="' + esc(PA.qty(p.still_to_buy)) + '"></label>' +
                    '<p class="req-muted">Less than all of it splits that part off for this buyer; the rest stays as it is.</p>' +
                    '<label class="att-label">Note (optional)<input class="att-input" name="note" maxlength="300"></label>',
                submitLabel: 'Assign',
                errorMessage: PA.errorMessage,
                onSubmit: async (form) => {
                    const q = PA.parseQty(form.qty.value);
                    if (q === null) throw new Error('BAD_QUANTITY');
                    await RA.rpc('pur_assign_portion', { p_portion: p.id, p_buyer: form.buyer.value,
                        p_quantity: q === Number(p.still_to_buy) ? null : q, p_note: form.note.value.trim() || null });
                },
                onDone: reload,
            });
        }
    }

    async function renderPurchasing(host) {
        host.innerHTML = '<div class="sv"><div class="sv-empty">Loading…</div></div>';
        let me;
        try { me = await PA.me(); } catch (e) { RA.fail(host, e); return; }
        ui.isOwner = !!me.isOwner;
        if (!me.canBuy) {
            host.innerHTML = '<div class="att-stack"><div class="att-info att-info--warn"><i data-lucide="lock"></i><div>' +
                esc(PA.ERRORS.BUYER_REQUIRED) + '</div></div></div>';
            RA.icons();
            return;
        }
        // PA.openRecord asked for the Record purchase pop-up over the tab the
        // office was on.
        if (ui.tab === 'record') { ui.recordOpen = true; ui.tab = ui.lastTab || 'list'; }
        if ((ui.tab === 'company' && !companyStockTab()) || (ui.tab === 'reconcile' && !reconcileTab())) ui.tab = 'list';
        if (ui.tab === 'purchases') return PA.renderPurchases(host, me);
        if (ui.tab === 'list') return renderList(host, me, { refreshPanel: true });
        // Office v5: every tab is cards with a pop-up, drawn by its own file
        // inside this frame (PA.frame).
        if (ui.tab === 'approvals') return PA.renderApprovals(host, me);
        if (ui.tab === 'cash' && PA.renderCash) return PA.renderCash(host, me);
        if (ui.tab === 'company' && companyStockTab()) return root.StockCostAdmin.renderCompanyStock(host, me);
        if (ui.tab === 'reconcile' && reconcileTab()) return root.ReconciliationAdmin.render(host, me);
        ui.tab = 'list';
        return renderList(host, me, { refreshPanel: true });
    }

    PA.renderPurchasing = renderPurchasing;
    RA.views.reqPurchasing = renderPurchasing;
})(typeof window !== 'undefined' ? window : globalThis);