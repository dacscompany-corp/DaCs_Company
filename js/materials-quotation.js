// ════════════════════════════════════════════════════════════════════
// Materials Quotation (migration 0127) — Requests › Materials Quotation.
// Supplier prices for requested items: the 3 cheapest per item, a saved
// supplier pick per request line, and a buy list per supplier. Since 0139 the
// office can also pick items by hand for a supplier's list, and download the
// list as a PDF for the supplier to price (js/materials-quotation-pdf.js; spec
// docs/superpowers/specs/2026-12-19-supplier-buy-list-pdf-design.md).
//
// The pure half (dates, parsing, the buy list, plain error sentences) is
// js/materials-quotation-core.js. Every word on screen is spec §13
// (docs/superpowers/specs/2026-11-26-materials-quotation-design.md).
//
// OUTSIDE THE MONEY MODEL: prices, picks and buy-list amounts are
// estimates. Office staff may see supplier prices HERE only (owner
// decision 26 Nov 2026). Work Readiness is read from each line's `scope`
// (mq_list returns wr_line_state) through WR's own helpers — this file
// never calls a wr_ function. Only js/materials-quotation*.js call mq_*.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';
    const C = root.MaterialsQuotationCore;
    const RA = root.RequestsAdmin;
    const SV = root.SplitView;
    if (!C || !RA || !SV) return;
    const esc = (s) => RA.esc(s);
    const KEY = 'reqQuotation';

    // The only way this screen reaches the server.
    const rpc = (name, args) => RA.rpc(name, args);

    const SUB = 'Compare supplier prices for requested materials and tools. See the 3 cheapest for each item, pick where to buy, and print or download a buy list for each supplier.';
    const HOW = { title: 'How Materials Quotation works', rows: [
        ['Where prices come from', 'From supplier price lists the office adds: typed in, or uploaded as an Excel or CSV file. Recorded purchases don\'t add prices.'],
        ['Which price counts', 'Each supplier\'s newest price for the item. If one price list has two brands, the cheaper one counts. The 3 shown are always 3 different suppliers.'],
        ['Can buy now · On hold', 'The same as the Shopping list. On-hold items still show their prices and can be picked. They join the buy list when their scope starts.'],
        ['Picking a supplier', 'Pick where to buy each item. Everyone in the office sees the pick and can change it. If nobody picks, the cheapest is used.'],
        ['Picking items by hand', 'On the Buy list tab, put any catalogue item on a supplier\'s list, with or without a price. It stays until someone removes it. Download PDF makes that supplier\'s whole list, with the prices left blank for them to fill in.'],
        ['Old price', 'A price more than 60 days old. It still counts. Check with the supplier before buying.'],
        ['Not money', 'Prices, picks and the buy list are estimates. Nothing is bought or paid until a purchase is recorded in Purchasing.'],
    ] };
    const GROUP_META = {
        pick: 'Cheapest first. If nobody picks, the cheapest goes on the buy list.',
        hold: 'You can pick now. The item joins the buy list when its scope starts.',
        match: 'A worker typed these. Their prices show once the office matches each one to a catalogue item.',
        none: 'No price list has these items yet. Canvass a supplier, then add the prices.',
    };
    const NO_SCOPE = ['needs_scope', 'pick_scope', 'gone'];

    const ui = { tab: 'items', mode: 'now', text: '', batchId: '', folderId: '', sel: null, scope: null, more: {}, showVoid: false };
    let data = { batches: [], lines: [], extras: [] };
    let handOn = true;         // false: 0139 is not applied, so nothing about picking by hand shows
    let lists = null;          // the Price lists tab, loaded when first shown
    const SRC = { typed: 'Typed', excel: 'Excel', csv: 'CSV' };
    let hostEl = null;

    const WR = () => root.WR || null;
    const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    const qty = (n) => RA.formatQty(n);
    const label = (s) => C.supplierLabel(s);
    const today = () => C.manilaToday();
    const mono = (html) => '<span class="sv-mono">' + html + '</span>';
    const fmtDate = C.fmtDate;
    // RA.fail puts its own "Something went wrong: " before words it doesn't know.
    const failText = (e) => C.errorText(e).replace(/^Something went wrong: /, '');
    function showError(e) {
        const msg = C.errorText(e);
        if (SV.toast) SV.toast(msg);
    }

    // ── Loading and the frame ────────────────────────────────────────
    async function load() {
        const [batches, lines, extras] = await Promise.all([
            rpc('pr_office_batches'),
            rpc('mq_list', { p_batch: ui.batchId || null, p_folder: null }),
            loadExtras(),
        ]);
        data = { batches: batches || [], lines: lines || [], extras: extras || [] };
    }
    // The items picked by hand. Only "0139 is not applied" counts as none: any other
    // failure stops the screen, or a short list would pass for the complete one.
    async function loadExtras() {
        try {
            const list = await rpc('mq_extras_list');
            handOn = true;
            return list;
        } catch (e) {
            if (!C.isMissingFunction(e)) throw e;
            handOn = false;
            return [];
        }
    }

    function tabs() {
        const b = C.buyList(data.lines, today(), { extras: data.extras });
        return [
            { id: 'items', label: 'Items', count: data.lines.length },
            { id: 'buy', label: 'Buy list', count: b.suppliers.length },
            { id: 'lists', label: 'Price lists', count: lists ? lists.filter(l => l.status === 'active').length : null,
              help: 'A wrong price is never edited. Void it with a reason, and it stays on record.' },
        ];
    }

    function frame(extra) {
        const cfg = Object.assign({
            key: KEY,
            title: 'Materials Quotation',
            sub: SUB,
            primary: { label: 'Add supplier prices', onClick: () => openAdd(null) },
            how: handOn ? HOW : { title: HOW.title, rows: HOW.rows.filter(r => !/by hand/i.test(r[0])) },
            tabs: tabs(),
            tab: ui.tab,
            onTab: (id) => { ui.tab = id; ui.sel = null; draw(); },
        }, extra);
        // Add supplier prices opens in the same pop-up, over whichever tab is showing.
        const inner = cfg.onSelect;
        cfg.selectedId = ui.sel;
        cfg.onSelect = (id, panel, o) => {
            if (id === ADD) return addPage(panel);
            if (id === PRINT) return printPage(panel);
            if (id === PICK) return pickPage(panel);
            if (id === CHANGE) return changeForm(panel);
            if (id === REMOVE) return removeForm(panel);
            if (inner) inner(id, panel, o);
        };
        cfg.onClose = (was) => { if (was === ADD) { ui.add = null; ui.addShown = false; } if (was === PRINT) stopPrinting();
            if (was === PICK) { ui.pick = null; ui.pickShown = false; } ui.sel = null; };
        if (ui.sel === ADD && ui.addShown) cfg.refreshPanel = false;
        if (ui.sel === PICK && ui.pickShown) cfg.refreshPanel = false;
        return cfg;
    }

    async function render(host, opts) {
        hostEl = host;
        // Compare prices on a scope (Scopes) hands over its scope once.
        const hand = RA.state && RA.state.mqScope;
        if (hand) {
            RA.state.mqScope = null;
            ui.scope = hand; ui.mode = 'all'; ui.tab = 'items'; ui.folderId = ''; ui.text = ''; ui.sel = null;
        }
        if (!data.lines.length && !(opts && opts.quiet)) host.innerHTML = '<div class="sv"><div class="sv-empty">Loading…</div></div>';
        try { await load(); } catch (e) { RA.fail(host, { message: failText(e) }); return; }
        draw(opts);
    }
    // keepPanel: redraw the open pop-up in place; freshLists: the Price lists changed.
    const reload = (keepPanel, freshLists) => {
        if (freshLists) lists = null;
        return render(hostEl, { quiet: true, refreshPanel: keepPanel !== false });
    };

    function draw(opts) {
        if (!hostEl) return;
        if (ui.tab === 'buy') return drawBuy(opts);
        if (ui.tab === 'lists') return drawLists(opts);
        ui.tab = 'items';
        return drawItems(opts);
    }

    // ── Items tab ────────────────────────────────────────────────────
    function inScope(l) {
        return !ui.scope || (l.work_id === ui.scope.work_id && l.scope && l.scope.sub_item_id === ui.scope.sub_item_id);
    }
    function matchesText(l, text) {
        if (!text) return true;
        const t = text.toLowerCase();
        const hay = [C.lineLabel(l), l.description, l.project_name, l.work_name, l.requester_name, l.scope && l.scope.scope_name,
                     l.pick && l.pick.name].concat((l.top || []).map(x => label(x))).join(' ').toLowerCase();
        return hay.indexOf(t) >= 0;
    }
    function projectsOf(lines) {
        const out = [];
        lines.forEach(l => { if (!out.some(p => p.id === l.project_id)) out.push({ id: l.project_id, name: l.project_name }); });
        return out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    }

    function cardOf(l) {
        const eff = C.effectivePick(l);
        const chips = [];
        const wr = WR() && WR().chip(l.scope);
        if (wr) chips.push(wr);
        if (Number(l.in_warehouse) > 0) chips.push({ text: 'In warehouse', tone: 'check' });
        const base = {
            id: l.line_id,
            sub: l.project_name + ' · ' + l.work_name + ' · ' + qty(l.still_to_buy) + ' ' + l.unit + ' still to buy · requested by ' + l.requester_name,
            tint: C.isHeld(l),
            chips,
        };
        if (!l.item) {
            return Object.assign(base, { title: C.lineLabel(l), pill: { text: 'Not matched', tone: 'gold' },
                meta: 'Typed by a worker. Match it to the catalogue to see prices.', nextLabel: 'Match…' });
        }
        if (!eff) {
            return Object.assign(base, { title: C.itemLabel(l.item), pill: { text: 'No prices', tone: 'gold' },
                meta: 'No supplier\'s price list has it yet.', nextLabel: 'Add prices…' });
        }
        if (C.isOld(eff.price_date, today())) chips.push({ text: 'Old price', tone: 'gold' });
        if (l.units_differ) chips.push({ text: 'Units don\'t match', tone: 'red' });
        const n = (l.top || []).length + Number(l.more || 0);
        return Object.assign(base, {
            title: C.itemLabel(l.item),
            pill: eff.saved ? { text: 'Picked', tone: 'done' } : { text: 'No pick yet', tone: 'none' },
            right: C.peso(eff.unit_price) + ' / ' + l.item.unit,
            meta: eff.saved ? 'Buy from ' + label(eff) + ' · picked by ' + eff.picked_by_name
                            : 'Cheapest: ' + label(eff) + ' · ' + plural(n, 'supplier has a price', 'suppliers have a price'),
            extra: choicesHtml(l, eff),
        });
    }

    // The card's supplier choices (Claude Design layout, 1 Dec 2026): the 3 cheapest,
    // plus the pick when it is not among them; a press picks (wireCards). With no
    // pick, the cheapest is marked as the one the buy list uses.
    function choicesHtml(l, eff) {
        const top = (l.top || []).slice(0, 3);
        const pick = l.pick && eff && eff.saved ? l.pick : null;
        const list = top.map((s, i) => ({ s, rank: String(i + 1) }));
        if (pick && !top.some(s => s.supplier_id === pick.supplier_id)) {
            list.push({ s: { supplier_id: pick.supplier_id, name: pick.name, branch: pick.branch, unit_price: pick.pick_price,
                             picked_by_name: pick.picked_by_name }, rank: '' });
        }
        const opt = (x) => {
            const s = x.s;
            const on = !!pick && s.supplier_id === pick.supplier_id;
            const def = !pick && x.rank === '1';
            const meta = s.price_date ? [fmtDate(s.price_date), s.added_by_name ? 'added by ' + s.added_by_name : ''].filter(Boolean).join(' · ')
                                      : (s.picked_by_name ? 'picked by ' + s.picked_by_name : '');
            const pills = [s.price_date && C.isOld(s.price_date, today()) ? { text: 'Old price', tone: 'gold' } : null,
                           s.brand ? { text: s.brand, tone: 'none' } : null].filter(Boolean);
            return '<button type="button" class="mq-opt' + (on ? ' is-on' : def ? ' is-default' : '') + '" aria-pressed="' + on +
                '" data-mq-opt="' + esc(s.supplier_id) + '" data-line="' + esc(l.line_id) + '">' +
                '<span class="mq-radio" aria-hidden="true"></span><span class="mq-rank">' + esc(x.rank) + '</span>' +
                '<span class="mq-opt-main"><span class="mq-opt-name">' + esc(label(s)) + '</span>' +
                  '<span class="mq-opt-meta">' + esc(meta) + (pills.length ? ' ' + SV.pills(pills) : '') + '</span></span>' +
                '<span class="mq-opt-price">' + esc(C.peso(s.unit_price)) + '<span class="mq-per">/ ' + esc(l.item.unit) + '</span></span>' +
                '</button>';
        };
        const more = Number(l.more || 0);
        const est = !l.units_differ && eff
            ? 'est. ' + qty(l.still_to_buy) + ' ' + l.unit + ' × ' + C.peso(eff.unit_price) + ' = ' + C.peso(C.round2(Number(eff.unit_price) * Number(l.still_to_buy)))
            : '';
        return '<div class="mq-opts" role="group" aria-label="Cheapest suppliers">' + list.map(opt).join('') + '</div>' +
            (more ? '<button type="button" class="mq-link" data-mq-more data-line="' + esc(l.line_id) + '">' +
                esc('+ ' + plural(more, 'more supplier', 'more suppliers')) + '</button>' : '') +
            (est ? '<div class="mq-est">' + esc(est) + '</div>' : '');
    }

    // A press on a card's supplier picks it there; "+ N more" opens the item.
    function wireCards(el) {
        el.addEventListener('click', async (e) => {
            const o = e.target.closest('[data-mq-opt]');
            if (o) {
                const l = data.lines.find(x => x.line_id === o.dataset.line);
                if (!l || (l.pick && l.pick.supplier_id === o.dataset.mqOpt) || o.disabled) return;
                o.disabled = true;
                try {
                    await rpc('mq_pick', { p_line: l.line_id, p_supplier: o.dataset.mqOpt });
                    const s = (l.top || []).find(x => x.supplier_id === o.dataset.mqOpt);
                    SV.toast('Picked ' + label(s || { name: 'the supplier' }) + ' for ' + (l.item ? l.item.name : l.description) + '.');
                    await reload(false);
                } catch (err) { o.disabled = false; showError(err); }
                return;
            }
            const m = e.target.closest('[data-mq-more]');
            if (m) { ui.sel = m.dataset.line; SV.open(KEY, m.dataset.line); }
        });
    }

    function switchHtml(sw, mode) {
        if (!sw.show) return '';
        const w = WR().WORDS;
        return '<div class="sv-seg" role="group" aria-label="Can buy now or on hold">' +
            [['now', w.canBuy, sw.now], ['hold', w.onHold, sw.hold], ['all', 'All', sw.all]].map(o =>
                '<button type="button" class="sv-seg-btn' + (o[0] === mode ? ' is-on' : '') + '" aria-pressed="' + (o[0] === mode) +
                '" data-mq-mode="' + o[0] + '">' + esc(o[1]) + ' · ' + o[2] + '</button>').join('') + '</div>';
    }

    function filtersHtml(projects) {
        return '<select class="sv-select" data-mq-batch aria-label="Weekly batch">' +
              '<option value="">All weekly batches</option>' +
              data.batches.map(b => '<option value="' + esc(b.id) + '"' + (b.id === ui.batchId ? ' selected' : '') + '>' +
                esc('Cutoff ' + RA.cutoffLabel(b.cutoff_at) + ' · Buy ' + RA.formatDay(b.purchase_on)) + '</option>').join('') +
            '</select>' +
            '<select class="sv-select" data-mq-folder aria-label="Project">' +
              '<option value="">All projects</option>' +
              projects.map(p => '<option value="' + esc(p.id) + '"' + (p.id === ui.folderId ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') +
            '</select>';
    }

    function wireFilters(el) {
        const batch = el.querySelector('[data-mq-batch]');
        if (batch) batch.addEventListener('change', (e) => { ui.batchId = e.target.value; ui.sel = null; render(hostEl, { quiet: true }); });
        const folder = el.querySelector('[data-mq-folder]');
        if (folder) folder.addEventListener('change', (e) => { ui.folderId = e.target.value; draw(); });
    }

    function drawItems(opts) {
        const all = data.lines;
        const scoped = all.filter(inScope);
        const wr = WR();
        const sw = wr && wr.shopSwitch ? wr.shopSwitch(scoped) : { show: false };
        const mode = sw.show ? ui.mode : 'all';
        const byMode = sw.show ? wr.filterLines(scoped, mode) : scoped;
        const shown = byMode.filter(l => (!ui.folderId || l.project_id === ui.folderId) && matchesText(l, ui.text));
        const holdView = sw.show && mode === 'hold';
        const ready = [], unmatched = [], none = [];
        shown.forEach(l => (!l.item ? unmatched : (C.effectivePick(l) ? ready : none)).push(l));
        const scopeChip = ui.scope ? '<button type="button" class="mq-chip" data-mq-scope-clear title="Show every item">' +
            esc('Scope: ' + ui.scope.label + ' ✕') + '</button>' : '';
        SV.render(hostEl, frame({
            search: { placeholder: 'Item, scope, project or supplier…', value: ui.text, onInput: (t) => { ui.text = t; draw(); } },
            toolbar: switchHtml(sw, mode) + filtersHtml(projectsOf(all)) + scopeChip,
            onToolbar: (el) => {
                wireFilters(el);
                wireCards(el);
                el.querySelectorAll('[data-mq-mode]').forEach(b => b.addEventListener('click', () => { ui.mode = b.dataset.mqMode; draw(); }));
                const clr = el.querySelector('[data-mq-scope-clear]');
                if (clr) clr.addEventListener('click', () => { ui.scope = null; draw(); });
            },
            showing: shown.length !== all.length ? 'Showing ' + shown.length + ' of ' + all.length : '',
            groups: [
                { title: holdView ? 'Compare now, buy when the scope starts' : 'Pick a supplier', tone: holdView ? 'gold' : 'ink',
                  meta: esc(holdView ? GROUP_META.hold : GROUP_META.pick), rows: ready.map(cardOf) },
                { title: 'Match to the catalogue first', tone: 'gold', meta: esc(GROUP_META.match), rows: unmatched.map(cardOf) },
                { title: 'No supplier prices yet', tone: 'muted', meta: esc(GROUP_META.none), rows: none.map(cardOf) },
            ],
            empty: holdView ? 'Nothing is on hold here.' : 'Nothing still to buy here.',
            selectedId: ui.sel,
            refreshPanel: !!(opts && opts.refreshPanel),
            onSelect: (id, panel, o) => { ui.sel = id; itemPanel(id, panel, o || {}); },
        }));
    }

    // ── The item's pop-up ────────────────────────────────────────────
    function noticesOf(l) {
        const out = [];
        const s = l.scope || {};
        const w = WR();
        if (s.state === 'hold' && s.why === 'not_started') {
            out.push(SV.notice('gold', 'pause-circle', 'On hold · ' + (s.scope_name || '') + ' hasn\'t started',
                esc('Not on the buy list until it starts. You can still pick a supplier now.')));
        } else if (s.state === 'hold' && NO_SCOPE.indexOf(s.why) >= 0) {
            const chip = w && w.chip(s);
            out.push(SV.notice('grey', 'tag', chip ? chip.text : 'Needs a scope', esc('It has no scope yet, so it counts as on hold.')));
        }
        if (Number(l.in_warehouse) > 0) {
            out.push(SV.notice('grey', 'warehouse', 'In warehouse: ' + qty(l.in_warehouse) + ' ' + (l.in_warehouse_unit || l.unit) + ' — check before buying', ''));
        }
        if (l.units_differ && l.item) {
            out.push(SV.notice('red', 'alert-triangle', 'Units don\'t match', esc('Requested in ' + l.unit + ', but prices are per ' + l.item.unit +
                '. Change the request\'s unit, or match it to a catalogue item sold per ' + l.unit + '. Until then there is no estimate.')));
        }
        return out;
    }

    function scopeSection(l) {
        const w = WR();
        const chip = w && w.chip(l.scope);
        if (!chip) return '';
        // A named scope reads "Ceiling Works [Started]" / "Wall Works [Not started]" — the name once,
        // then its state; a line with no scope shows Work Readiness's own chip ("Needs a scope").
        const named = l.scope.why === 'started' || l.scope.why === 'not_started';
        const state = l.scope.why === 'started' ? { text: w.WORDS.started, tone: 'check' } : { text: w.WORDS.notStarted, tone: 'gold' };
        const btn = NO_SCOPE.indexOf(l.scope.why) >= 0 ? 'Pick a scope' : 'Change';
        return SV.section(w.WORDS.scope, '<div class="pur-scope">' +
            (named ? '<strong>' + esc(l.scope.scope_name || '') + '</strong> ' + SV.pills([state]) : SV.pills([chip])) +
            ' ' + SV.lbtn(btn, 'data-mq="scope"') + '</div>');
    }

    // One supplier line in the pop-up.
    function supplierLine(l, s, i, eff, extra) {
        const chosen = !!(eff && eff.saved && eff.supplier_id === s.supplier_id);
        const est = l.units_differ ? 'no estimate' : mono(esc(C.peso(C.round2(Number(s.unit_price) * Number(l.still_to_buy)))));
        return {
            t: (i + 1) + '  ' + label(s),
            s: [fmtDate(s.price_date), s.brand, s.added_by_name ? 'added by ' + s.added_by_name : '', s.supplier_text ? '"' + s.supplier_text + '"' : '']
                .filter(Boolean).join(' · '),
            pills: [i === 0 ? { text: 'Cheapest', tone: 'done' } : null,
                    C.isOld(s.price_date, today()) ? { text: 'Old price', tone: 'gold' } : null,
                    chosen ? { text: 'Picked', tone: 'done' } : null].filter(Boolean),
            facts: [['Per ' + l.item.unit, mono(esc(C.peso(s.unit_price)))], ['Estimate', est]],
            note: extra || '',
            acts: chosen ? '' : SV.lbtn('Pick', 'data-mq="pick" data-sup="' + esc(s.supplier_id) + '"', i === 0 ? 'primary' : ''),
        };
    }

    function itemPanel(id, panel, o, more) {
        const l = data.lines.find(x => x.line_id === id);
        if (!l) { SV.error(panel, 'This item is no longer on the list. It may be bought already.'); return; }
        if (o.start && !l.item) { matchForm(l, panel); return; }
        if (o.start && !C.effectivePick(l)) { openAdd(l.catalog_item_id); return; }
        const extra = more || { prices: [], history: [] };
        const eff = C.effectivePick(l);
        const w = WR();
        const chip = w && w.chip(l.scope);
        const sub = l.project_name + ' · ' + l.work_name + ' · requested by ' + l.requester_name + ' · ' +
            qty(l.still_to_buy) + ' ' + l.unit + ' still to buy' +
            (l.item && l.description && l.description.toLowerCase() !== String(l.item.name).toLowerCase() ? ' · the worker wrote "' + l.description + '"' : '');
        let stepBtn = '';
        if (!l.item) stepBtn = '<button type="button" class="att-btn att-btn--primary" data-mq="match">Match…</button>';
        else if (!eff) stepBtn = '<button type="button" class="att-btn att-btn--primary" data-mq="add">Add prices</button>';
        const sections = noticesOf(l).concat([scopeSection(l)]);
        if (l.item && (l.top || []).length) {
            // Every current supplier (top 3 from mq_list; the rest from mq_item_prices once "+ N more" is opened).
            const cheapest = extra.prices.filter(p => p.current && p.cheapest_of_supplier);
            const list = ui.more[l.line_id] && cheapest.length ? cheapest : l.top;
            const notes = (s) => {
                const others = extra.prices.filter(p => p.current && !p.cheapest_of_supplier && p.supplier_id === s.supplier_id);
                return others.length ? esc('Also on this list: ' + others.map(p => (p.brand || p.supplier_text || 'another line') + ' ' + C.peso(p.unit_price)).join(', ') +
                    ' (the cheaper price counts)') : '';
            };
            const title = list.length >= 3 && !ui.more[l.line_id] ? 'Suppliers (3 cheapest)' : 'Suppliers (' + list.length + ')';
            const moreN = ui.more[l.line_id] ? 0 : Number(l.more || 0);
            sections.push(SV.section(title, SV.lines(list.map((s, i) => supplierLine(l, s, i, eff, notes(s)))) +
                (moreN ? SV.lbtn('+ ' + plural(moreN, 'more supplier', 'more suppliers'), 'data-mq="more"') : '')));
            const older = extra.prices.filter(p => !p.current);
            if (older.length) {
                sections.push(SV.section('Older prices (kept, not counted)', SV.table(['Supplier', 'Price', 'Date', 'Why not counted'],
                    older.map(p => [esc(label(p)), mono(esc(C.peso(p.unit_price))), esc(fmtDate(p.price_date)), esc('A newer price list replaced it')]), { num: [1] })));
            }
        }
        if (extra.history.length) {
            sections.push(SV.section('Pick history', '<ul class="sv-history">' + extra.history.map(h =>
                '<li><div class="sv-history-when">' + esc(RA.formatManila ? RA.formatManila(h.at) : h.at) + '</div><div class="sv-history-text">' +
                esc(h.actor_name + (h.supplier_name ? ' picked ' + h.supplier_name : ' cleared the pick')) + '</div></li>').join('') + '</ul>'));
        }
        SV.fill(panel, SV.panelHtml({
            kicker: 'Requested item',
            title: C.lineLabel(l),
            pills: [chip, eff && eff.saved ? { text: 'Picked', tone: 'done' } : null].filter(Boolean),
            sub,
            step: SV.nextStep(C.nextStepText(l), stepBtn),
            sections,
            actions: (l.item ? SV.lbtn('+ Add prices for this item', 'data-mq="addfor"') : '') + (l.pick ? SV.lbtn('Clear pick', 'data-mq="clear"') : ''),
            nextLabel: 'Next item',
        }));
        panel.onclick = (e) => onPanelClick(e, l, panel);
        if (!more && l.item) loadMore(l, panel);
    }

    // ── Match… (Claude Design layout, 1 Dec 2026): the Queue's own Match, here ──
    // The Queue's catalogue search: active items of the line's kind whose name,
    // size, unit or category hold the words, by name.
    function matchList(items, kind, text) {
        const t = String(text || '').trim().toLowerCase();
        return (items || []).filter(i => i && i.active !== false && i.kind === kind)
            .filter(i => !t || [i.name, i.spec, i.unit, i.category].join(' ').toLowerCase().indexOf(t) >= 0)
            .sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.spec || '').localeCompare(String(b.spec || '')));
    }
    function unitLine(l, it) {
        if (!it) return '';
        return C.unitKey(l.unit) === C.unitKey(it.unit)
            ? 'Units match: requested per ' + l.unit + ', and the item is per ' + it.unit + '.'
            : 'Units don\'t match: requested per ' + l.unit + ', but the item is per ' + it.unit + '. Prices show with no estimate until they match.';
    }
    async function matchForm(l, panel) {
        let cat;
        try { cat = ((await rpc('pr_office_catalog')) || []).filter(i => i && i.active !== false); }
        catch (e) { showError(e); return; }
        const kind = l.kind || 'material';
        const closest = C.suggestItems([l.description, l.spec].filter(Boolean).join(' '), cat, kind).map(x => x.item);
        const choice = (it) => '<label class="mq-opt mq-opt--choice"><input type="radio" name="item" value="' + esc(it.id) + '">' +
            '<span class="mq-radio" aria-hidden="true"></span><span class="mq-opt-main"><span class="mq-opt-name">' + esc(C.itemLabel(it)) + '</span></span></label>';
        const found = (text) => {
            const list = matchList(cat, kind, text).filter(it => !closest.some(c => c.id === it.id)).slice(0, 8);
            return list.length ? list.map(choice).join('') : '<div class="req-muted">No catalogue item matches that.</div>';
        };
        const opts = {
            kicker: 'Requested item',
            title: 'Match to the catalogue',
            sub: '"' + l.description + '" · ' + qty(l.still_to_buy) + ' ' + l.unit + ' still to buy · ' + l.project_name + ' · requested by ' + l.requester_name,
            body: (closest.length ? '<div class="mq-sec">Closest catalogue items</div><div class="mq-opts">' + closest.map(choice).join('') + '</div>' : '') +
                '<label class="att-label mq-find">Or find another catalogue item<input class="att-input" type="search" data-mq-find placeholder="Name, size or unit…"></label>' +
                '<div class="mq-opts" data-mq-found>' + found('') + '</div>' +
                '<div class="mq-unit" data-mq-unit hidden></div>' +
                '<div class="req-muted">' + esc('The worker\'s own words stay on the request. Missing? Add it in Requests → Catalogue.') + '</div>',
            submitLabel: 'Save match',
            errorMessage: (e) => (e && e.message === 'NO_CHOICE' ? 'Pick a catalogue item first.' : (RA.errorMessage ? RA.errorMessage(e) : C.errorText(e))),
            onOpen: (form) => {
                const box = form.querySelector('[data-mq-found]');
                const find = form.querySelector('[data-mq-find]');
                const unit = form.querySelector('[data-mq-unit]');
                if (find && box) find.addEventListener('input', () => { box.innerHTML = found(find.value); });
                form.addEventListener('change', (e) => {
                    if (!e.target || e.target.name !== 'item') return;
                    form.querySelectorAll('.mq-opt--choice').forEach(x => x.classList.toggle('is-on', !!x.querySelector('input:checked')));
                    const it = cat.find(i => i.id === e.target.value);
                    if (unit) { unit.textContent = unitLine(l, it); unit.hidden = !it; unit.classList.toggle('is-warn', !!it && C.unitKey(l.unit) !== C.unitKey(it.unit)); }
                });
            },
            onSubmit: async (form) => {
                const id = form.item ? form.item.value : '';
                if (!id) throw new Error('NO_CHOICE');
                await rpc('pr_office_match_item', { p_line: l.line_id, p_item: id });
                opts.doneText = 'Matched to ' + C.itemLabel(cat.find(i => i.id === id) || { name: 'the catalogue item', unit: '' }) + '.';
            },
            onCancel: () => itemPanel(l.line_id, panel, {}),
            onDone: () => reload(true),
        };
        SV.form(panel, opts);
    }

    // The other prices and the pick history load after the pop-up shows.
    async function loadMore(l, panel) {
        const sid = panel.dataset.svId;
        let prices = [], history = [];
        try {
            [prices, history] = await Promise.all([rpc('mq_item_prices', { p_item: l.catalog_item_id }), rpc('mq_pick_history', { p_line: l.line_id })]);
        } catch (e) { return; }
        if (!panel.isConnected || panel.dataset.svId !== sid || ui.sel !== l.line_id) return;
        itemPanel(l.line_id, panel, {}, { prices: prices || [], history: history || [] });
    }

    async function onPanelClick(e, l, panel) {
        const b = e.target.closest('[data-mq]');
        if (!b) return;
        const act = b.dataset.mq;
        if (act === 'pick' || act === 'clear') {
            const sup = act === 'pick' ? b.dataset.sup : null;
            b.disabled = true;
            try {
                await rpc('mq_pick', { p_line: l.line_id, p_supplier: sup });
                const s = sup ? (l.top || []).concat(l.pick ? [l.pick] : []).find(x => x.supplier_id === sup) : null;
                SV.toast(sup ? 'Picked ' + label(s || { name: 'the supplier' }) + ' for ' + (l.item ? l.item.name : l.description) + '.'
                             : 'Pick cleared. The cheapest will be used.');
                await reload(true);
            } catch (err) { b.disabled = false; showError(err); }
            return;
        }
        if (act === 'scope' && WR()) {
            const st = await WR().pickScope(l.line_id);
            if (st) await reload(true);
            return;
        }
        if (act === 'match') { matchForm(l, panel); return; }
        if (act === 'add' || act === 'addfor') { openAdd(l.catalog_item_id); return; }
        if (act === 'more') { ui.more[l.line_id] = true; itemPanel(l.line_id, panel, {}); }
    }

    // ── Buy list tab (Task 6) ────────────────────────────────────────
    // Same batch and project filters as Items; the Items switch, search and
    // scope chip are not used: the buy list is always Can buy now + On hold.
    function buyOf() {
        return C.buyList(data.lines.filter(l => !ui.folderId || l.project_id === ui.folderId), today(), { extras: data.extras, allLines: data.lines });
    }
    // With a filter on, a supplier's list (and its PDF) holds only part of the
    // requested items: said on the tab and again after a download.
    function filterWords() {
        const on = [ui.folderId ? 'project' : '', ui.batchId ? 'weekly batch' : ''].filter(Boolean);
        if (!on.length) return '';
        return 'The ' + on.join(' and the ') + (on.length > 1 ? ' filters are on' : ' filter is on') + ', so some requested items may be missing from these lists and their PDFs.';
    }
    // mq_list answers with at most 500 requested items (0127), most urgent first.
    const LIST_LIMIT = 500;
    function missingWords() {
        return [filterWords(), data.lines.length >= LIST_LIMIT ? 'Only the first ' + LIST_LIMIT + ' requested items are loaded, so some may be missing from these lists and their PDFs. Choose a weekly batch to see the rest.' : ''].filter(Boolean).join(' ');
    }
    function handRow(r) {
        return [
            esc(r.label) + (r.old ? ' ' + SV.pills([{ text: 'Old price', tone: 'gold' }]) : '') +
                (r.note ? '<div class="req-muted">' + esc(r.note) + '</div>' : '') +
                (r.also ? '<div class="mq-also">' + esc(r.also) + '</div>' : ''),
            esc(qty(r.qty) + ' ' + r.unit),
            r.unit_price === null ? '<span class="req-muted">No price yet</span>' : mono(esc(C.peso(r.unit_price))),
            r.amount === null ? SV.pills([{ text: 'no estimate', tone: 'gold' }]) : mono(esc(C.peso(r.amount))),
            SV.pills([{ text: C.BUY_WORDS.byHand, tone: 'check' }]) +
                '<div class="req-muted">' + esc([r.added_by_name, r.changed_by_name ? 'changed by ' + r.changed_by_name : ''].filter(Boolean).join(' · ')) + '</div>',
            '<div class="mq-hand-acts">' + SV.lbtn('Change', 'data-mq-b="change" data-extra="' + esc(r.extra_id) + '"') +
                SV.lbtn('Remove', 'data-mq-b="remove" data-extra="' + esc(r.extra_id) + '"', 'warn') + '</div>',
        ];
    }
    function supplierBox(g) {
        const rows = g.rows.map(r => r.kind === 'hand' ? handRow(r) : [
            esc(r.label) + (r.old ? ' ' + SV.pills([{ text: 'Old price', tone: 'gold' }]) : ''),
            esc(qty(r.qty) + ' ' + r.unit),
            mono(esc(C.peso(r.unit_price))),
            r.amount === null ? SV.pills([{ text: 'no estimate', tone: 'gold' }]) : mono(esc(C.peso(r.amount))),
            esc(r.project_name) + (r.scope_name ? '<div class="req-muted">' + esc(r.scope_name) + '</div>' : ''),
            r.saved ? esc('Picked by ' + r.picked_by_name) : '<span class="req-muted">' + esc('Cheapest (no pick)') + '</span>',
        ]);
        return '<div class="mq-supbox"><div class="mq-suphead"><strong>' + esc(label(g)) + '</strong>' +
            (g.supplier_active ? '' : SV.pills([{ text: 'Supplier switched off', tone: 'gold' }])) +
            '<span class="req-muted">' + esc([g.contact, plural(g.count, 'item', 'items')].filter(Boolean).join(' · ')) + '</span>' +
            '<span class="sv-mono">' + esc(g.priced ? 'est. ' + C.peso(g.subtotal) : 'no estimate') + '</span>' +
            '<span class="mq-supacts">' +
              (handOn && g.supplier_active ? '<button type="button" class="att-btn" data-mq-b="additem" data-sup="' + esc(g.supplier_id) + '"><i data-lucide="plus"></i> Add item</button>' : '') +
              '<button type="button" class="att-btn att-btn--primary" data-mq-b="pdf" data-sup="' + esc(g.supplier_id) + '"><i data-lucide="download"></i> Download PDF</button>' +
            '</span></div>' +
            SV.table(['Item', 'Qty', 'Price', 'Estimate', 'Project · scope', 'Why this supplier'], rows, { num: [1, 2, 3] }) + '</div>';
    }
    function holdBox(hold) {
        const w = WR();
        const words = w ? w.WORDS : {};
        const rows = hold.map(h => [
            esc(h.label), esc(qty(h.qty) + ' ' + h.unit),
            SV.pills([(w && w.chip(h.scope)) || { text: words.onHold || 'On hold', tone: 'gold' }]),
            h.pick_name ? esc('Picked: ' + h.pick_name + (h.pick_by ? ' · by ' + h.pick_by : '')) : '<span class="req-muted">—</span>',
        ]);
        return '<div class="mq-supbox mq-supbox--hold"><div class="mq-suphead"><strong>' + esc(C.BUY_WORDS.holdTitle) + '</strong>' +
            '<span class="req-muted">' + esc(plural(hold.length, 'item', 'items') + ' · ' + C.holdSummary(hold, words)) + '</span>' +
            '<button type="button" class="att-btn" data-mq-b="seehold">See them</button></div>' +
            '<div class="req-muted mq-hold-text">' + esc(C.BUY_WORDS.holdText) + '</div>' +
            SV.table(['Item', 'Qty', 'Waiting for', 'Pick so far'], rows, { num: [1] }) + '</div>';
    }
    function buyTabHtml(b) {
        let h = SV.notice('gold', 'receipt', C.BUY_WORDS.estimate, esc(C.BUY_WORDS.banner + (handOn ? ' ' + C.BUY_WORDS.handBanner : '')));
        if (missingWords() && b.suppliers.length) h += SV.note(esc(missingWords()));
        if (!b.suppliers.length) h += '<div class="sv-empty">' + esc(C.BUY_WORDS.empty + (handOn ? ' ' + C.BUY_WORDS.handEmpty : '')) + '</div>';
        h += b.suppliers.map(supplierBox).join('');
        if (b.suppliers.length) h += '<div class="mq-grand"><span>' + esc(C.BUY_WORDS.total) + '</span><b>' + esc(C.peso(b.total)) + '</b></div>';
        if (C.missingLine(b)) h += SV.note(esc(C.missingLine(b)));
        if (b.hold.length) h += holdBox(b.hold);
        return '<div class="mq-buy">' + h + '</div>';
    }
    // Print buy list opens an A4 preview in the pop-up (no new window). Print puts
    // only the paper out: it goes into #mqPrintRoot and body.mq-printing hides the
    // rest of the page while the browser prints (css/materials-quotation.css).
    function printBuyList() {
        ui.sel = PRINT;
        draw();
    }
    function paperHtml() {
        const date = fmtDate(today());
        const w = WR();
        return C.buyListPaperHtml(buyOf(), {
            dateLabel: date,
            headerHtml: root.dacsPrintHeader ? root.dacsPrintHeader('Buy list — ' + date, C.BUY_WORDS.estimate) : '',
            words: w ? w.WORDS : {},
        });
    }
    function stopPrinting() {
        const doc = root.document;
        if (doc && doc.body) doc.body.classList.remove('mq-printing');
    }
    function printPaper(html) {
        const doc = root.document;
        let holder = doc.getElementById('mqPrintRoot');
        if (!holder) {
            holder = doc.createElement('div');
            holder.id = 'mqPrintRoot';
            doc.body.appendChild(holder);
        }
        holder.innerHTML = html;
        doc.body.classList.add('mq-printing');
        if (typeof root.addEventListener === 'function') root.addEventListener('afterprint', stopPrinting, { once: true });
        root.print();
    }
    function printPage(panel) {
        const body = SV.page(panel, { kicker: 'Buy list', title: 'Print preview', wide: true, keep: true });
        const html = paperHtml();
        body.innerHTML = '<div class="mq-preview-bar">' +
            '<button type="button" class="att-btn att-btn--primary" data-mq-p="print">Print</button>' +
            '<button type="button" class="att-btn" data-mq-p="close">Close</button></div>' +
            '<div class="mq-preview">' + html + '</div>';
        body.onclick = (e) => {
            const btn = e.target.closest('[data-mq-p]');
            if (!btn) return;
            if (btn.dataset.mqP === 'print') printPaper(html);
            else if (btn.dataset.mqP === 'close') SV.closePop();
        };
    }
    function drawBuy(opts) {
        const b = buyOf();
        SV.render(hostEl, frame({
            search: false, custom: true, groups: [],
            toolbar: filtersHtml(projectsOf(data.lines)) +
                (handOn ? '<button type="button" class="att-btn" data-mq-hand><i data-lucide="plus"></i> Pick items by hand</button>' : '') +
                '<button type="button" class="att-btn" data-mq-print><i data-lucide="printer"></i> Print buy list</button>',
            onToolbar: (el) => {
                wireFilters(el);
                const p = el.querySelector('[data-mq-print]');
                if (p) p.addEventListener('click', printBuyList);
                const hand = el.querySelector('[data-mq-hand]');
                if (hand) hand.addEventListener('click', () => openPick(''));
            },
            refreshPanel: !!(opts && opts.refreshPanel),
            onCustom: (el) => {
                el.innerHTML = buyTabHtml(b);
                el.addEventListener('click', (e) => {
                    const btn = e.target.closest('[data-mq-b]');
                    if (!btn) return;
                    const act = btn.dataset.mqB;
                    if (act === 'seehold') { ui.tab = 'items'; ui.mode = 'hold'; ui.sel = null; ui.scope = null; draw(); }
                    if (act === 'additem') openPick(btn.dataset.sup);
                    if (act === 'change' || act === 'remove') { ui.extraId = btn.dataset.extra; ui.sel = act === 'change' ? CHANGE : REMOVE; draw(); }
                    if (act === 'pdf') return downloadPdf(btn.dataset.sup, btn);
                });
                if (RA.icons) RA.icons();
            },
        }));
    }

    // ── Download PDF: one supplier's whole list, prices left blank ────
    // The list is loaded again first, so a screen left open never sends an old one.
    async function downloadPdf(supplierId, btn) {
        if (ui.pdfBusy) return;
        ui.pdfBusy = true;
        const was = btn.innerHTML;
        btn.disabled = true;
        btn.textContent = 'Preparing…';
        try {
            await load();
            const g = buyOf().suppliers.find(x => x.supplier_id === supplierId);
            if (!g) { SV.toast('Nothing is left on this supplier\'s list.'); draw(); return; }
            const name = RA.officeName ? await RA.officeName() : '';
            await root.MaterialsQuotationPdf.download(C.pdfModel(g, { today: today(), preparedBy: name }));
            SV.toast(['Buy list for ' + label(g) + ' downloaded. Send it to them yourself: the system sends nothing.', missingWords()].filter(Boolean).join(' '));
            draw();
        } catch (e) {
            showError(e);
        } finally {
            ui.pdfBusy = false;
            btn.disabled = false;
            btn.innerHTML = was;
        }
    }

    // ── Pick items by hand (0139) ────────────────────────────────────
    // The pop-up's logic, kept apart from its drawing like AddPrices. The op id is
    // made once per opening. While a save has no answer (st.sent) nothing can be
    // edited and Save sends the very same items again: the server saves them once.
    const noAnswer = (e) => !(e && e.code) && /^Something went wrong: /.test(C.errorText(e));
    const itemText = (it) => it.name + (it.spec ? ' · ' + it.spec : '');
    function PickByHand(opts) {
        const o = opts || {};
        const st = { op: C.newOp(), supplierId: o.supplierId || '', suppliers: [], catalog: [], prices: {}, rows: [], text: '', error: '', saving: false, sent: null };
        let asked = 0;
        const api = {
            st,
            async load() {
                const [sup, cat] = await Promise.all([rpc('mq_suppliers'), rpc('pr_office_catalog'), api.setSupplier(st.supplierId)]);
                st.suppliers = sup || [];
                st.catalog = (cat || []).filter(i => i && i.active !== false);
            },
            async setSupplier(id) {
                if (st.sent) return;
                st.supplierId = id || '';
                st.prices = {};
                const mine = ++asked;
                if (!st.supplierId) return;
                const list = (await rpc('mq_extra_prices', { p_supplier: st.supplierId })) || [];
                if (mine !== asked) return;   // another supplier was chosen meanwhile
                list.forEach(p => { st.prices[p.catalog_item_id] = p; });
            },
            add(itemId) {
                const item = st.catalog.find(i => i.id === itemId);
                if (st.sent || !item || st.rows.some(r => r.item.id === itemId)) return;
                st.rows.push({ item, qty: '', note: '' });
            },
            drop(itemId) { if (!st.sent) st.rows = st.rows.filter(r => r.item.id !== itemId); },
            setRow(itemId, patch) {
                const r = st.rows.find(x => x.item.id === itemId);
                if (r && !st.sent) Object.assign(r, patch);
            },
            // The first thing still to fix, as a sentence; '' when it can be saved.
            problem() {
                if (!st.supplierId) return C.ERRORS.BAD_SUPPLIER;
                if (!st.rows.length) return C.ERRORS.NO_ITEMS;
                if (st.rows.length > 100) return C.ERRORS.TOO_MANY_ITEMS;
                const bad = st.rows.find(r => C.parseQty(r.qty) === null);
                if (!bad) return '';
                return String(bad.qty).trim() ? 'Check the quantity for ' + itemText(bad.item) + '. ' + C.ERRORS.BAD_QTY : 'Type a quantity for ' + itemText(bad.item) + '.';
            },
            async save() {
                const call = st.sent || { p_op: st.op, p_supplier: st.supplierId,
                    p_lines: st.rows.map(r => ({ catalog_item_id: r.item.id, quantity: C.parseQty(r.qty), note: String(r.note || '').trim() })) };
                try {
                    await rpc('mq_extra_add', call);
                } catch (e) {
                    st.sent = noAnswer(e) ? call : null;
                    throw e;
                }
                st.sent = null;
                const s = st.suppliers.find(x => x.id === call.p_supplier);
                return 'Added ' + plural(call.p_lines.length, 'item', 'items') + ' to ' + (s ? label(s) : 'the supplier') + '\'s buy list.';
            },
            said: (e) => (noAnswer(e) ? 'No answer from the server. Press Save again: these items are saved only once.' : C.errorText(e)),
        };
        return api;
    }

    const PICK_SHOWN = 12;
    const NOTE_LABEL = 'Note for the supplier (prints on the PDF)';
    const priceText = (st, it) => (st.prices[it.id] ? C.peso(st.prices[it.id].unit_price) + ' / ' + it.unit : 'No price yet');
    // "On the list now: 70 sheet": what this supplier's list already has of an item.
    function onListText(supplierId, itemId) {
        const g = C.buyList(data.lines, today(), { extras: data.extras }).suppliers.find(x => x.supplier_id === supplierId);
        const sums = new Map();
        (g ? g.rows : []).filter(r => r.catalog_item_id === itemId).forEach(r => {
            const k = C.unitKey(r.unit), x = sums.get(k) || { unit: r.unit, n: 0 };
            x.n += r.qty;
            sums.set(k, x);
        });
        return sums.size ? 'On the list now: ' + Array.from(sums.values()).map(x => qty(x.n) + ' ' + x.unit).join(' · ') : '';
    }
    function pickFoundHtml(ctl) {
        const st = ctl.st;
        const f = C.searchItems(st.catalog, st.prices, st.text, st.rows.map(r => r.item.id), PICK_SHOWN);
        if (!f.list.length) {
            return '<div class="req-muted">' + esc(st.text.trim() ? 'No other catalogue item matches that. Missing? Add it in Requests → Catalogue.' : 'Every catalogue item is picked already.') + '</div>';
        }
        return f.list.map(it => {
            const on = onListText(st.supplierId, it.id);
            return '<button type="button" class="mq-find-row" data-mq-k="add" data-item="' + esc(it.id) + '"' + (st.sent || st.saving ? ' disabled' : '') + '>' +
                '<span class="mq-find-plus" aria-hidden="true">+</span>' +
                '<span class="mq-find-main"><span class="mq-find-name">' + esc(C.itemLabel(it)) + '</span>' + (on ? '<span class="mq-also">' + esc(on) + '</span>' : '') + '</span>' +
                '<span class="mq-find-price' + (st.prices[it.id] ? '' : ' is-none') + '">' + esc(priceText(st, it)) + '</span></button>';
        }).join('') + (f.more ? '<div class="req-muted">' + esc('+ ' + qty(f.more) + ' more. Type another word to narrow it down.') + '</div>' : '');
    }
    function pickRowsHtml(ctl) {
        const st = ctl.st, off = st.sent || st.saving ? ' disabled' : '';
        if (!st.rows.length) return '<div class="req-muted">' + esc('Nothing picked yet. Press an item above to add it.') + '</div>';
        return st.rows.map(r => '<div class="mq-picked">' +
            '<div class="mq-picked-head"><span class="mq-find-name">' + esc(C.itemLabel(r.item)) + '</span>' +
              '<button type="button" class="mq-picked-x" data-mq-k="drop" data-item="' + esc(r.item.id) + '" aria-label="' + esc('Take off ' + r.item.name) + '"' + off + '>✕</button></div>' +
            '<div class="mq-picked-in"><label class="att-label">' + esc('Quantity (' + r.item.unit + ')') +
              '<input class="att-input" type="text" inputmode="decimal" data-row="' + esc(r.item.id) + '" data-f="qty" value="' + esc(r.qty) + '"' + off + '></label>' +
            '<label class="att-label">' + esc(NOTE_LABEL) +
              '<input class="att-input" type="text" maxlength="300" data-row="' + esc(r.item.id) + '" data-f="note" value="' + esc(r.note) + '" placeholder="Colour, brand, size…"' + off + '></label></div></div>').join('');
    }
    function pickPageHtml(ctl) {
        const st = ctl.st, off = st.sent || st.saving ? ' disabled' : '', busy = st.saving ? ' disabled' : '';
        return '<div class="mq-pick">' +
            '<label class="att-label">Supplier<select class="att-input" data-mq-sup' + off + '><option value="">Choose a supplier…</option>' +
              st.suppliers.map(s => '<option value="' + esc(s.id) + '"' + (s.id === st.supplierId ? ' selected' : '') + '>' + esc(label(s)) + '</option>').join('') + '</select>' +
              '<span class="req-muted">' + esc('A new supplier? Add it first in Add supplier prices.') + '</span></label>' +
            '<label class="att-label">Find an item<input class="att-input" type="search" data-mq-search value="' + esc(st.text) + '" placeholder="Name, size or unit…"' + off + '></label>' +
            '<div class="mq-found" data-mq-found>' + pickFoundHtml(ctl) + '</div>' +
            '<div class="mq-picked-title" data-mq-count>' + esc('Picked (' + st.rows.length + ')') + '</div>' +
            '<div class="mq-picked-list" data-mq-rows>' + pickRowsHtml(ctl) + '</div>' +
            '<div class="sv-form-error" data-mq-err role="alert"' + (st.error ? '' : ' hidden') + '>' + esc(st.error) + '</div>' +
            '<div class="mq-pick-foot"><button type="button" class="att-btn" data-mq-k="cancel"' + busy + '>Cancel</button>' +
              '<button type="button" class="att-btn att-btn--primary" data-mq-k="save"' + busy + '>' + (st.saving ? 'Saving…' : 'Save to buy list') + '</button></div></div>';
    }
    function openPick(supplierId) {
        ui.pick = PickByHand({ supplierId });
        ui.sel = PICK;
        draw();
    }
    async function pickPage(panel) {
        const ctl = ui.pick || (ui.pick = PickByHand());
        const st = ctl.st;
        const body = SV.page(panel, { kicker: 'Buy list', title: 'Pick items by hand', wide: true, keep: true,
            sub: 'For items nobody requested, or that a supplier prices by quote. They go on that supplier\'s list and PDF.' });
        ui.pickShown = true;
        const leaveOk = () => st.saving || !st.rows.length ||
            root.confirm(st.sent ? 'Close without checking? These items may already be saved. Look for them on the buy list before picking them again.'
                                 : 'Close without saving? What you picked (' + plural(st.rows.length, 'item', 'items') + ') will be lost.');
        if (SV.guardClose) SV.guardClose(panel, leaveOk);
        body.innerHTML = '<div class="sv-empty">Loading…</div>';
        try { await ctl.load(); } catch (e) { SV.error(body, C.errorText(e)); return; }
        const shown = () => ui.pick === ctl && body.isConnected;
        if (!shown()) return;
        const part = (q, html) => { const el = body.querySelector(q); if (el) el.innerHTML = html; };
        const paint = () => { body.innerHTML = pickPageHtml(ctl); };
        // Only the parts that changed, so the box being typed in keeps its cursor.
        const paintLists = () => {
            part('[data-mq-found]', pickFoundHtml(ctl));
            part('[data-mq-rows]', pickRowsHtml(ctl));
            part('[data-mq-count]', esc('Picked (' + st.rows.length + ')'));
        };
        const setError = (t) => {
            st.error = t || '';
            const el = body.querySelector('[data-mq-err]');
            if (el) { el.textContent = st.error; el.hidden = !st.error; }
        };
        const focusQty = (id) => {
            const el = Array.from(body.querySelectorAll('[data-f="qty"]')).find(x => x.dataset.row === id);
            if (el) el.focus();
        };
        const save = async () => {
            if (st.saving) return;
            const wrong = st.sent ? '' : ctl.problem();
            if (wrong) {
                setError(wrong);
                const bad = st.rows.find(r => C.parseQty(r.qty) === null);
                if (st.supplierId && bad) focusQty(bad.item.id);
                return;
            }
            st.saving = true;
            st.error = '';
            paint();
            let said;
            try { said = await ctl.save(); }
            catch (e) {
                st.saving = false;
                st.error = ctl.said(e);
                if (shown()) paint(); else SV.toast(st.error);
                return;
            }
            st.saving = false;
            if (shown()) {
                if (SV.guardClose) SV.guardClose(panel, null);
                SV.closePop();
                ui.sel = null;
            }
            SV.toast(said);
            await reload(false);
        };
        paint();
        const first = body.querySelector(st.supplierId ? '[data-mq-search]' : '[data-mq-sup]');
        if (first && first.focus) first.focus();
        body.onclick = (e) => {
            const b = e.target.closest('[data-mq-k]');
            if (!b || b.disabled) return;
            const act = b.dataset.mqK;
            if (act === 'add') { ctl.add(b.dataset.item); setError(''); paintLists(); focusQty(b.dataset.item); }
            if (act === 'drop') { ctl.drop(b.dataset.item); setError(''); paintLists(); }
            if (act === 'cancel' && leaveOk()) SV.closePop();
            if (act === 'save') return save();
        };
        body.oninput = (e) => {
            const d = e.target.dataset || {};
            if (d.row) { ctl.setRow(d.row, { [d.f]: e.target.value }); setError(''); }
            else if (d.mqSearch !== undefined) { st.text = e.target.value; part('[data-mq-found]', pickFoundHtml(ctl)); }
        };
        body.onchange = async (e) => {
            if (!e.target.dataset || e.target.dataset.mqSup === undefined) return;
            setError('');
            try { const wait = ctl.setSupplier(e.target.value); part('[data-mq-found]', pickFoundHtml(ctl)); await wait; }
            catch (err) { setError(C.errorText(err)); }
            part('[data-mq-found]', pickFoundHtml(ctl));
        };
        // Escape in a search that has words clears it, as in any search box. Without
        // this the pop-up would take the key and ask to close.
        body.onkeydown = (e) => {
            if (e.key !== 'Escape' || !e.target.dataset || e.target.dataset.mqSearch === undefined || !e.target.value) return;
            e.preventDefault();
            e.stopPropagation();
            e.target.value = '';
            st.text = '';
            part('[data-mq-found]', pickFoundHtml(ctl));
        };
    }

    const extraNow = () => data.extras.find(x => x.id === ui.extraId);
    const closeAndReload = () => { SV.closePop(); ui.sel = null; reload(false); };
    function changeForm(panel) {
        const x = extraNow();
        if (!x) { SV.error(panel, C.ERRORS.EXTRA_GONE); return; }
        let gone = false;
        SV.form(panel, {
            kicker: 'Picked by hand',
            title: itemText(x.item),
            sub: label(x) + ' · picked by ' + x.added_by_name,
            body: '<label class="att-label">' + esc('Quantity (' + x.unit + ')') + '<input class="att-input" type="text" inputmode="decimal" name="qty" value="' + esc(Number(x.quantity)) + '"></label>' +
                '<label class="att-label">' + esc(NOTE_LABEL) + '<input class="att-input" type="text" name="note" maxlength="300" value="' + esc(x.note) + '"></label>',
            submitLabel: 'Save',
            doneText: 'Changed.',
            errorMessage: (e) => { gone = gone || /EXTRA_GONE/.test(String(e && e.message)); return C.errorText(e); },
            onSubmit: async (form) => {
                const n = C.parseQty(form.qty.value);
                if (n === null) throw new Error('BAD_QTY');
                await rpc('mq_extra_change', { p_extra: x.id, p_quantity: n, p_note: String(form.note.value || '').trim() });
            },
            // Someone else removed it: the list behind this pop-up is out of date too.
            onCancel: () => (gone ? closeAndReload() : SV.closePop()),
            onDone: closeAndReload,
        });
    }
    function removeForm(panel) {
        const x = extraNow();
        if (!x) { SV.error(panel, C.ERRORS.EXTRA_GONE); return; }
        SV.form(panel, {
            kicker: 'Picked by hand',
            title: 'Remove from the buy list?',
            sub: itemText(x.item) + ' · ' + qty(x.quantity) + ' ' + x.unit + ' · ' + label(x),
            warn: true,
            body: '<div class="req-muted">' + esc('It comes off this supplier\'s list and PDF for everyone in the office. Who removed it, and when, stays on record.') + '</div>',
            submitLabel: 'Remove',
            doneText: 'Removed from the buy list.',
            errorMessage: (e) => C.errorText(e),
            onSubmit: () => rpc('mq_extra_remove', { p_extra: x.id }),
            onCancel: () => SV.closePop(),
            onDone: closeAndReload,
        });
    }

    // ── Price lists tab: every list, newest first; voids with a reason ─
    const listLabel = (l) => label({ name: l.supplier_name, branch: l.branch });
    function listCard(l) {
        const isVoid = l.status === 'void';
        return {
            id: l.id,
            title: listLabel(l),
            sub: [plural(Number(l.lines), 'price', 'prices'), 'added by ' + l.created_by_name,
                  l.file_path ? (l.source === 'excel' ? 'Excel file' : 'CSV file') : '', l.note].filter(Boolean).join(' · '),
            right: fmtDate(l.price_date),
            pill: { text: SRC[l.source] || l.source, tone: 'check' },
            chips: [isVoid ? { text: 'Voided', tone: 'red' } : null,
                    !isVoid && C.isOld(l.price_date, today()) ? { text: 'Old price', tone: 'gold' } : null].filter(Boolean),
            meta: isVoid ? 'Voided by ' + l.voided_by_name + ': ' + l.void_reason : '',
            dim: isVoid,
        };
    }
    async function drawLists(opts) {
        if (!lists || (opts && opts.freshLists)) {
            try { lists = (await rpc('mq_price_lists_page', { p_limit: 200 })) || []; }
            catch (e) { RA.fail(hostEl, { message: failText(e) }); return; }
            if (ui.tab !== 'lists') return;   // another tab was chosen while this loaded
        }
        const shown = lists.filter(l => ui.showVoid || l.status === 'active');
        SV.render(hostEl, frame({
            search: false,
            toolbar: '<label class="pur-chip"><input type="checkbox" data-mq-void' + (ui.showVoid ? ' checked' : '') + '><span>Show voided</span></label>',
            onToolbar: (el) => {
                const box = el.querySelector('[data-mq-void]');
                if (box) box.addEventListener('change', (e) => { ui.showVoid = !!e.target.checked; draw(); });
            },
            groups: [{ title: '', rows: shown.map(listCard) }],
            empty: esc('No price lists yet. Press + Add supplier prices to add the first one.'),
            refreshPanel: !!(opts && opts.refreshPanel),
            onSelect: (id, panel) => { ui.sel = id; listPanel(id, panel); },
        }));
    }

    async function listPanel(id, panel) {
        const l = (lists || []).find(x => x.id === id);
        if (!l) { SV.error(panel, C.ERRORS.NOT_FOUND); return; }
        const sid = panel.dataset.svId;
        let rows;
        try { rows = (await rpc('mq_price_list_lines', { p_list: id })) || []; }
        catch (e) { SV.error(panel, C.errorText(e)); return; }
        if (!panel.isConnected || panel.dataset.svId !== sid) return;
        const isVoid = l.status === 'void';
        const table = SV.table(['Catalogue item', 'Price', 'Brand', 'As the supplier wrote it', ''], rows.map(r => [
            esc(r.item_label) + (r.status === 'void' ? '<div class="req-muted">' + esc('Voided: ' + r.void_reason) + '</div>' : ''),
            mono(esc(C.peso(r.unit_price))), esc(r.brand), esc(r.supplier_text),
            r.can_void && l.can_void ? SV.lbtn('Void price…', 'data-mq-l="voidprice" data-price="' + esc(r.id) + '"', 'warn') : '',
        ]), { num: [1], rowAttrs: (i) => rows[i].status === 'void' ? 'class="is-dim"' : '' });
        SV.fill(panel, SV.panelHtml({
            kicker: 'Price list',
            title: listLabel(l),
            pills: [{ text: SRC[l.source] || l.source, tone: 'check' }, isVoid ? { text: 'Voided', tone: 'red' } : null].filter(Boolean),
            sub: [fmtDate(l.price_date), 'added by ' + l.created_by_name, l.note].filter(Boolean).join(' · '),
            sections: [
                isVoid ? SV.notice('red', 'ban', 'Voided', esc('Voided by ' + l.voided_by_name + ': ' + l.void_reason)) : '',
                SV.section('Prices (' + rows.length + ')', table),
                l.file_path ? SV.section('File', SV.lbtn('Open file', 'data-mq-l="file"')) : '',
            ],
            actions: l.can_void ? SV.lbtn('Void list…', 'data-mq-l="voidlist"', 'danger') : '',
            nextLabel: 'Next price list',
        }));
        panel.onclick = (e) => {
            const b = e.target.closest('[data-mq-l]');
            if (!b) return;
            if (b.dataset.mqL === 'voidlist') return voidForm('list', l, null, panel);
            if (b.dataset.mqL === 'voidprice') return voidForm('price', l, rows.find(r => r.id === b.dataset.price), panel);
            if (b.dataset.mqL === 'file') return openFile(l.file_path);
        };
    }

    // The void pop-up (Claude Design layout, 1 Dec 2026): what voiding does, then
    // the reason, in the list's own pop-up. Cancel goes back to the list.
    function voidForm(kind, l, row, panel) {
        const isList = kind === 'list';
        if (!isList && !row) return;
        SV.form(panel, {
            kicker: 'Void with a reason',
            title: isList ? 'Void this price list' : 'Void this price',
            sub: isList ? [listLabel(l), fmtDate(l.price_date), plural(Number(l.lines), 'price', 'prices')].filter(Boolean).join(' · ')
                        : [row.supplier_text ? '"' + row.supplier_text + '"' : '', C.peso(row.unit_price), row.item_label].filter(Boolean).join(' · '),
            warn: true,
            body: '<div class="mq-strip mq-strip--gold">' + esc(isList
                    ? 'The whole list stays on record, marked voided, and stops counting. Where this supplier has an older price list with the same item, that older price counts again.'
                    : 'This one price stays on record, marked voided, and stops counting. The rest of the list is unchanged.') + '</div>' +
                '<label class="att-label">Why are you voiding it?<textarea class="att-input" name="reason" rows="3" maxlength="300"></textarea></label>',
            submitLabel: 'Void',
            doneText: 'Voided. It stays on record.',
            errorMessage: (e) => C.errorText(e),
            onSubmit: async (form) => {
                const reason = String(form.reason.value || '').trim();
                if (!reason || reason.length > 300) throw new Error('REASON_REQUIRED');
                if (isList) await rpc('mq_void_price_list', { p_list: l.id, p_reason: reason });
                else await rpc('mq_void_price', { p_price: row.id, p_reason: reason });
            },
            onCancel: () => listPanel(l.id, panel),
            onDone: () => reload(true, true),
        });
    }

    // A private file: a short-lived signed link, opened in a new tab.
    async function openFile(path) {
        const tab = root.open ? root.open('', '_blank') : null;
        try {
            const res = await root.sbClient.storage.from('uploads').createSignedUrl(path, 600);
            if (res.error || !res.data) throw res.error || new Error('no link');
            if (tab) tab.location = res.data.signedUrl;
        } catch (e) {
            if (tab) tab.close();
            SV.toast('The file could not be opened. Try again.');
        }
    }

    // ── Add supplier prices ──────────────────────────────────────────
    // The pop-up's logic, kept apart from its drawing so each step can be
    // driven on its own: pick a supplier, type lines or read a file, choose
    // the columns once per supplier, check each line, save. The op id is made
    // once per opening and kept until a save succeeds, so a retry replays.
    function browserStorage() {
        return {
            get: (k) => { try { return root.localStorage.getItem(k); } catch (_) { return null; } },
            set: (k, v) => { try { root.localStorage.setItem(k, v); } catch (_) { /* private window */ } },
        };
    }
    function AddPrices(opts) {
        const o = opts || {};
        const storage = o.storage || browserStorage();
        const st = { op: C.newOp(), supplierId: '', date: C.manilaToday(), note: '', source: 'typed', file: null, sheet: null,
                     sheets: null, sheetName: '',
                     needCols: false, cols: null, rows: [], suppliers: [], catalog: [], path: null, started: false, cheapest: o.cheapest || {} };
        const blank = (itemId) => ({ supplier_text: '', unit_text: '', price_text: '', price: null, item_id: itemId || '', brand: '', skip: false });
        const colsKey = () => 'mq.cols.' + st.supplierId;
        // A line's closest catalogue items, worked out once per wording of the line.
        const closest = (r) => {
            if (r._sugText !== r.supplier_text || r._sugCat !== st.catalog) {
                r._sug = C.suggestItems(r.supplier_text, st.catalog, null).map(x => x.item);
                r._sugText = r.supplier_text; r._sugCat = st.catalog;
            }
            return r._sug;
        };
        const suggest = (r) => { const s = closest(r); return s.length ? s[0].id : ''; };
        function tryCols() {
            if (!st.supplierId || !st.sheet) return;
            let saved = null;
            try { saved = JSON.parse(storage.get(colsKey()) || 'null'); } catch (_) { saved = null; }
            if (saved && typeof saved.item === 'number' && typeof saved.price === 'number') api.setCols(saved, true);
        }
        const api = {
            st,
            async load() {
                const [sup, cat] = await Promise.all([rpc('mq_suppliers'), rpc('pr_office_catalog')]);
                st.suppliers = sup || [];
                st.catalog = (cat || []).filter(i => i && i.active !== false);
                if (o.itemId && !st.rows.length) { st.rows = [blank(o.itemId)]; st.started = true; }
            },
            setSupplier(id) { st.supplierId = id || ''; if (st.needCols) tryCols(); },
            async addSupplier(name, branch, contact) {
                const r = await rpc('mq_add_supplier', { p_name: name, p_branch: branch || '', p_contact: contact || '' });
                st.suppliers = (await rpc('mq_suppliers')) || st.suppliers;
                api.setSupplier(r.id);
                const s = st.suppliers.find(x => x.id === r.id);
                return r.existing ? label(s || { name }) + ' is already on the list, so it\'s picked.' : null;
            },
            typeIn() {
                st.source = 'typed'; st.file = null; st.sheet = null; st.sheets = null; st.sheetName = ''; st.needCols = false; st.path = null; st.started = true;
                const keep = st.rows.filter(r => r.item_id || r.supplier_text || r.price_text);
                st.rows = keep.concat(Array.from({ length: Math.max(0, 5 - keep.length) }, () => blank()));
            },
            addLine() { st.rows.push(blank()); },
            // rows: the sheet to start with; sheets: every sheet with something in it
            // ([{ name, rows }]) — two or more and the pop-up asks which one.
            useFile(file, rows, sheets) {
                st.file = file; st.path = null; st.source = C.sourceOf(file && file.name) || 'csv'; st.started = true;
                const list = sheets && sheets.length ? sheets : [{ name: '', rows: rows || [] }];
                const start = list[C.priceSheet(list)];
                st.sheets = list.length > 1 ? list : null;
                st.sheetName = st.sheets ? start.name : '';
                st.sheet = start.rows || []; st.rows = []; st.needCols = true; st.cols = C.guessCols(st.sheet);
                tryCols();
            },
            // The supplier changed the layout: ask the column questions again, starting
            // from the remembered choice. The lines are read again from the new answer.
            changeCols() { if (st.sheet) { st.needCols = true; st.rows = []; } },
            setSheet(name) {
                const s = (st.sheets || []).find(x => x.name === name);
                if (!s) return;
                st.sheetName = s.name; st.sheet = s.rows; st.rows = []; st.needCols = true; st.cols = C.guessCols(st.sheet);
                tryCols();
            },
            setCols(cols, fromSaved) {
                st.cols = cols;
                if (st.supplierId && !fromSaved) storage.set(colsKey(), JSON.stringify(cols));
                st.rows = C.rowsFromSheet(st.sheet || [], cols).map(r => {
                    const row = Object.assign(blank(), { supplier_text: r.supplier_text, unit_text: r.unit_text, price_text: r.price_text, price: r.price, row: r.row });
                    row.item_id = suggest(row);
                    return row;
                });
                st.needCols = false;
            },
            setRow(i, patch) {
                const r = st.rows[i];
                if (!r) return;
                Object.assign(r, patch);
                if (Object.prototype.hasOwnProperty.call(patch, 'price_text')) r.price = C.parsePrice(patch.price_text);
                // The closest catalogue item is suggested from the supplier's words until
                // staff choose an item (or Skip) themselves — a suggestion, never a lock.
                if (Object.prototype.hasOwnProperty.call(patch, 'supplier_text') && !r.touched && !r.skip) r.item_id = suggest(r);
            },
            readyRows() { return st.rows.filter(r => !r.skip && r.item_id && r.price); },
            readyCount() { return api.readyRows().length; },
            skippedCount() { return st.rows.filter(r => r.skip || r.item_id || r.supplier_text || r.price_text).length - api.readyCount(); },
            itemOf(id) {
                if (st.byIdOf !== st.catalog) { st.byId = new Map(st.catalog.map(i => [i.id, i])); st.byIdOf = st.catalog; }
                return st.byId.get(id) || null;
            },
            closest,
            async save() {
                const ready = api.readyRows();
                if (!ready.length) throw new Error('NO_LINES');
                if (!st.supplierId) throw new Error('BAD_SUPPLIER');
                if (st.file && !st.path) st.path = await o.upload(st.file, C.uploadPath(o.owner, C.manilaToday(), st.file.name));
                const body = {
                    supplier_id: st.supplierId, price_date: st.date, source: st.source, file_path: st.file ? st.path : null, note: st.note.trim(),
                    lines: ready.map(r => ({ catalog_item_id: r.item_id, unit_price: r.price, supplier_text: String(r.supplier_text || '').trim(),
                                             brand: String(r.brand || '').trim(), note: '' })),
                };
                const res = await rpc('mq_save_price_list', { p_op: st.op, p_body: body });
                const skipped = api.skippedCount();
                const s = st.suppliers.find(x => x.id === st.supplierId);
                return 'Saved ' + plural(Number(res.saved), 'price', 'prices') + ' from ' + label(s || { name: '' }) + '.' +
                    (skipped ? ' ' + plural(skipped, 'line', 'lines') + ' skipped.' : '');
            },
        };
        return api;
    }

    // The pop-up's html, drawn from the controller's state (spec §13.3).
    function addPageHtml(ctl) {
        const st = ctl.st;
        const fi = C.fileInput();
        const sel = (cond) => cond ? ' selected' : '';
        let h = '<div class="mq-add">' +
            '<div class="mq-add-top">' +
              '<div class="mq-field"><label class="att-label">Supplier<select class="att-input" name="mqSupplier"><option value="">Pick a supplier…</option>' +
                st.suppliers.map(s => '<option value="' + esc(s.id) + '"' + sel(s.id === st.supplierId) + '>' + esc(label(s)) + '</option>').join('') +
              '</select></label>' +
              '<button type="button" class="mq-link" data-add="newsup">+ New supplier</button></div>' +
              '<label class="att-label">Price date<input class="att-input" type="date" name="mqDate" max="' + esc(C.manilaToday()) + '" value="' + esc(st.date) + '">' +
                '<span class="req-muted">The date on the supplier\'s quote.</span></label>' +
              '<label class="att-label">Note (optional)<input class="att-input" name="mqNote" maxlength="500" value="' + esc(st.note) + '">' +
                '<span class="req-muted">e.g. valid until 15 Dec, delivery free over ₱10,000</span></label>' +
            '</div>';
        if (st.newSup) {
            h += '<div class="mq-add-box"><div class="mq-add-box-t">New supplier</div>' +
                '<label class="att-label">Name<input class="att-input" name="mqSupName" maxlength="120"></label>' +
                '<label class="att-label">Branch (optional)<input class="att-input" name="mqSupBranch" maxlength="120"></label>' +
                '<label class="att-label">Contact (optional)<input class="att-input" name="mqSupContact" maxlength="200"></label>' +
                '<button type="button" class="att-btn att-btn--primary" data-add="supsave">Add supplier</button></div>';
        }
        h += '<div class="mq-add-src">' +
            '<label class="att-btn mq-file"><input type="file" name="mqFile" accept="' + esc(fi.accept) + '" hidden>' + esc(fi.label) + '</label>' +
            '<button type="button" class="att-btn" data-add="type">Type it in</button>' +
            (st.reading ? '<span class="req-muted">Opening the file…</span>' : st.file ? '<span class="req-muted">' + esc(st.file.name) + '</span>' : '') +
            (st.sheet && !st.needCols && !st.reading ? '<button type="button" class="mq-link" data-add="changecols">Change columns</button>' : '') + '</div>';
        if (st.sheets) {
            h += '<label class="att-label mq-sheet">Which sheet has the prices?<select class="att-input" name="mqSheet">' +
                st.sheets.map(s => '<option value="' + esc(s.name) + '"' + sel(s.name === st.sheetName) + '>' + esc(s.name) + '</option>').join('') +
                '</select></label>';
        }
        if (st.needCols && st.sheet) {
            const width = st.sheet.reduce((m, r) => Math.max(m, (r || []).length), 1);
            const sample = st.sheet[Math.max(0, (st.cols.firstRow || 1) - 1)] || [];
            const colOpts = (val, optional) => (optional ? '<option value=""' + sel(val === null) + '>No unit column</option>' : '') +
                Array.from({ length: width }, (_, i) => '<option value="' + i + '"' + sel(val === i) + '>' +
                    esc('Column ' + C.colLetter(i) + (sample[i] ? ' — ' + String(sample[i]).slice(0, 30) : '')) + '</option>').join('');
            h += '<div class="mq-add-box"><div class="mq-add-box-t">Which columns are which?</div>' +
                '<label class="att-label">Which column has the item name?<select class="att-input" name="mqColItem">' + colOpts(st.cols.item) + '</select></label>' +
                '<label class="att-label">Which column has the unit?<select class="att-input" name="mqColUnit">' + colOpts(st.cols.unit, true) + '</select></label>' +
                '<label class="att-label">Which column has the price?<select class="att-input" name="mqColPrice">' + colOpts(st.cols.price) + '</select></label>' +
                '<label class="att-label">The prices start on row<input class="att-input" type="number" min="1" name="mqColFirst" value="' + esc((st.cols.firstRow || 0) + 1) + '"></label>' +
                '<span class="req-muted">Remembered for this supplier next time.</span>' +
                '<button type="button" class="att-btn att-btn--primary" data-add="cols">Use these columns</button></div>';
        }
        if (st.rows.length) {
            h += '<div class="sv-table-wrap"><table class="sv-table mq-check"><thead><tr><th>As the supplier wrote it</th><th>Unit</th><th>Price</th>' +
                '<th>Catalogue item</th><th>Brand</th></tr></thead>' + st.rows.map((_, i) => lineHtml(ctl, i)).join('') + '</table></div>' +
                (st.source === 'typed' ? '<button type="button" class="att-btn" data-add="line">Add a line</button>' : '');
        }
        if (st.newItemRow !== undefined && st.newItemRow !== null) {
            h += '<div class="mq-add-box"><div class="mq-add-box-t">New catalogue item</div>' +
                '<label class="att-label">Kind<select class="att-input" name="mqNewKind"><option value="material">Material</option><option value="tool">Tool</option></select></label>' +
                '<label class="att-label">Name<input class="att-input" name="mqNewName" maxlength="120"></label>' +
                '<label class="att-label">Size / spec (optional)<input class="att-input" name="mqNewSpec" maxlength="120"></label>' +
                '<label class="att-label">Unit<input class="att-input" name="mqNewUnit" maxlength="30"></label>' +
                '<button type="button" class="att-btn att-btn--primary" data-add="itemsave">Add to the catalogue</button></div>';
        }
        h += (st.error ? '<div class="sv-error"><div>' + esc(st.error) + '</div></div>' : '') + saveHtml(ctl) + '</div>';
        return h;
    }
    // One supplier line (and its warnings) in its own tbody, so a change to it redraws
    // only that line, not a long list's every line.
    function lineHtml(ctl, i) {
        const st = ctl.st, r = st.rows[i];
        if (!r) return '';
        const typed = st.source === 'typed';
        const sel = (cond) => cond ? ' selected' : '';
        const item = ctl.itemOf(r.item_id);
        // Only the closest items (and the line's own) are drawn; the rest of the
        // catalogue is added when someone opens the list (fillList in addPage).
        const shown = ctl.closest(r).slice();
        if (item && !shown.some(x => x.id === item.id)) shown.unshift(item);
        const opt = (c) => '<option value="' + esc(c.id) + '"' + sel(!r.skip && c.id === r.item_id) + '>' + esc(C.itemLabel(c)) + '</option>';
        const warn = [r.supplier_text || r.item_id || r.price_text ? (r.price ? C.priceWarning(r.price, st.cheapest[r.item_id]) : C.priceWarning(null)) : '',
                      item ? C.unitWarning(r.unit_text, item) : ''].filter(Boolean);
        const cell = (f, v, extra) => typed ? '<input class="att-input" data-row="' + i + '" data-f="' + f + '" value="' + esc(v) + '"' + (extra || '') + '>' : esc(v);
        return '<tbody data-line="' + i + '"><tr' + (r.skip ? ' class="is-dim"' : '') + '>' +
            '<td>' + cell('supplier_text', r.supplier_text, ' maxlength="300"') + '</td>' +
            '<td>' + cell('unit_text', r.unit_text, ' maxlength="30"') + '</td>' +
            '<td><input class="att-input mq-price" inputmode="decimal" data-row="' + i + '" data-f="price_text" value="' + esc(r.price_text) + '"></td>' +
            '<td><select class="att-input" data-row="' + i + '" data-f="item_id"><option value=""' + sel(!r.item_id && !r.skip) + '>Pick a catalogue item</option>' +
              shown.map(opt).join('') + '<option disabled>──────────</option>' +
              '<option value="__new">Add new catalogue item…</option><option value="__skip"' + sel(r.skip) + '>Skip this line</option></select></td>' +
            '<td><input class="att-input" data-row="' + i + '" data-f="brand" maxlength="80" value="' + esc(r.brand) + '"></td>' +
            '</tr>' + (warn.length ? '<tr class="mq-warn-row"><td colspan="5">' + warn.map(w => '<div class="mq-warn">' + esc(w) + '</div>').join('') + '</td></tr>' : '') +
            '</tbody>';
    }
    function saveHtml(ctl) {
        const st = ctl.st;
        const n = ctl.readyCount();
        const blocked = !n ? 'Pick a catalogue item and a price for at least one line.'
            : n > C.MAX_LINES ? C.ERRORS.TOO_MANY_LINES : (!st.supplierId ? 'Pick the supplier first.' : '');
        return '<div class="mq-add-save">' + (blocked ? '<span class="req-muted">' + esc(blocked) + '</span>' : '') +
            '<button type="button" class="att-btn att-btn--primary" data-add="save"' + (blocked || st.saving ? ' disabled' : '') + '>' +
              esc('Save ' + plural(n, 'price', 'prices')) + '</button></div>';
    }

    // The Excel reader (SheetJS 0.20.3, js/vendor) is opened only when an Excel file is
    // picked: 930 KB the rest of the office never loads. A failed load can be tried again.
    const EXCEL_READER = 'js/vendor/xlsx.full.min.js?v=0.20.3';
    let readerLoading = null;
    function loadExcelReader() {
        if (root.XLSX) return Promise.resolve(root.XLSX);
        if (!readerLoading) {
            readerLoading = new Promise((ok, no) => {
                const s = root.document.createElement('script');
                s.src = EXCEL_READER;
                s.onload = () => (root.XLSX ? ok(root.XLSX) : no(new Error(C.FILE_WORDS.readerFailed)));
                s.onerror = () => no(new Error(C.FILE_WORDS.readerFailed));
                root.document.head.appendChild(s);
            }).catch((e) => { readerLoading = null; throw e; });
        }
        return readerLoading;
    }
    // A file as its sheets with something in them: [{ name, rows }]. A CSV is one sheet
    // with no name; an Excel file every sheet, in workbook order (spec §6.4).
    async function readSheet(file) {
        const kind = C.sourceOf(file && file.name);
        let sheets;
        if (kind === 'csv') {
            sheets = [{ name: '', rows: C.csvToRows(await file.text()) }].filter(s => C.hasCells(s.rows));
        } else if (kind === 'excel') {
            const X = await loadExcelReader();
            let wb;
            try { wb = X.read(await file.arrayBuffer(), { type: 'array' }); }
            catch (_) { throw new Error(C.FILE_WORDS.cantOpen); }
            sheets = C.bookSheets(X, wb);
        } else throw new Error(C.FILE_WORDS.wrongKind);
        if (!sheets.length) throw new Error(C.FILE_WORDS.empty);
        return sheets;
    }
    async function uploadFile(file, path) {
        const ext = path.split('.').pop();
        const type = ext === 'csv' ? 'text/csv' : ext === 'xls' ? 'application/vnd.ms-excel'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        const { error } = await root.sbClient.storage.from('uploads').upload(path, file, { upsert: false, contentType: type });
        if (error) throw new Error('BAD_FILE');
        return path;
    }
    function cheapestNow() {
        const out = {};
        data.lines.forEach(l => { if (l.catalog_item_id && (l.top || []).length) out[l.catalog_item_id] = Number(l.top[0].unit_price); });
        return out;
    }

    const ADD = '__mqAdd';
    const PRINT = '__mqPrint';
    const PICK = '__mqPick', CHANGE = '__mqChange', REMOVE = '__mqRemove';
    function openAdd(itemId) {
        ui.add = AddPrices({ itemId: itemId || null, owner: root.currentDataUserId, upload: uploadFile, cheapest: cheapestNow() });
        ui.sel = ADD;
        draw();
    }

    async function addPage(panel) {
        const ctl = ui.add || (ui.add = AddPrices({ owner: root.currentDataUserId, upload: uploadFile, cheapest: cheapestNow() }));
        const body = SV.page(panel, { kicker: 'Materials Quotation', title: 'Add supplier prices', wide: true, keep: true });
        ui.addShown = true;
        body.innerHTML = '<div class="sv-empty">Loading…</div>';
        try { if (!ctl.st.loaded) { await ctl.load(); ctl.st.loaded = true; } }
        catch (e) { SV.error(body, C.errorText(e)); return; }
        const paint = () => { body.innerHTML = addPageHtml(ctl); };
        // A refusal code reads as its §13.6 sentence; a sentence of our own as it is.
        const said = (e) => {
            const t = C.errorText(e);
            const m = String((e && e.message) || '');
            return /^Something went wrong: /.test(t) && /\.$/.test(m) ? m : t;
        };
        const run = async (fn) => {
            ctl.st.error = '';
            try { await fn(); } catch (e) { ctl.st.error = said(e); }
            paint();
        };
        paint();
        // A line's catalogue list holds its closest items until it is opened; then the
        // rest of the catalogue is added, by name, before "Add new catalogue item…".
        const fillList = (t) => {
            if (!t || !t.dataset || t.dataset.f !== 'item_id' || t.dataset.full) return;
            const at = t.querySelector('option[value="__new"]');
            const frag = root.document.createDocumentFragment();
            C.catalogueRest(ctl.st.catalog, Array.from(t.options).map(o => o.value)).forEach(it => {
                const o = root.document.createElement('option');
                o.value = it.id; o.textContent = C.itemLabel(it);
                frag.appendChild(o);
            });
            t.insertBefore(frag, at);
            t.dataset.full = '1';
        };
        // One line changed: redraw that line and the Save area only (a 1,000-line list
        // would take seconds to draw again in full). Anything else draws the whole page.
        const redrawLine = (i) => {
            const tb = body.querySelector('tbody[data-line="' + i + '"]');
            const save = body.querySelector('.mq-add-save');
            if (!tb || !save) { paint(); return; }
            tb.outerHTML = lineHtml(ctl, i);
            save.outerHTML = saveHtml(ctl);
        };
        if (!body.mqFillReady) {
            body.mqFillReady = true;
            body.addEventListener('mousedown', (e) => fillList(e.target), true);
            body.addEventListener('focusin', (e) => fillList(e.target));
        }
        body.onchange = (e) => {
            const t = e.target;
            if (t.name === 'mqSupplier') { ctl.setSupplier(t.value); paint(); return; }
            if (t.name === 'mqDate') { ctl.st.date = t.value; return; }
            if (t.name === 'mqNote') { ctl.st.note = t.value; return; }
            if (t.name === 'mqFile' && t.files && t.files[0]) {
                const file = t.files[0];
                ctl.st.reading = true;
                paint();
                run(async () => {
                    try { ctl.useFile(file, null, await readSheet(file)); }
                    finally { ctl.st.reading = false; }
                });
                return;
            }
            if (t.name === 'mqSheet') { ctl.setSheet(t.value); paint(); return; }
            if (t.dataset && t.dataset.row !== undefined) {
                const i = Number(t.dataset.row), f = t.dataset.f;
                if (f === 'item_id') {
                    if (t.value === '__new') { ctl.st.newItemRow = i; paint(); return; }
                    ctl.setRow(i, t.value === '__skip' ? { skip: true, item_id: '', touched: true } : { skip: false, item_id: t.value, touched: true });
                    redrawLine(i);
                    return;
                }
                // A typed field: redraw that line (warnings) and the Save count once the
                // cursor has moved on, and put the cursor back in the field it moved to.
                ctl.setRow(i, { [f]: t.value });
                setTimeout(() => {
                    const a = root.document && root.document.activeElement;
                    const key = a && a.dataset && a.dataset.row !== undefined ? '[data-row="' + a.dataset.row + '"][data-f="' + a.dataset.f + '"]' : null;
                    redrawLine(i);
                    const again = key && body.querySelector(key);
                    if (again && again !== a && again.focus) again.focus();
                }, 0);
            }
        };
        body.oninput = (e) => {
            const t = e.target;
            if (t.dataset && t.dataset.row !== undefined && t.dataset.f !== 'item_id') ctl.setRow(Number(t.dataset.row), { [t.dataset.f]: t.value });
            if (t.name === 'mqNote') ctl.st.note = t.value;
        };
        body.onclick = (e) => {
            const b = e.target.closest('[data-add]');
            if (!b) return;
            const val = (n) => { const el = body.querySelector('[name="' + n + '"]'); return el ? el.value : ''; };
            const act = b.dataset.add;
            if (act === 'newsup') { ctl.st.newSup = !ctl.st.newSup; paint(); return; }
            if (act === 'supsave') {
                run(async () => {
                    const msg = await ctl.addSupplier(val('mqSupName').trim(), val('mqSupBranch').trim(), val('mqSupContact').trim());
                    ctl.st.newSup = false;
                    if (msg) SV.toast(msg);
                });
                return;
            }
            if (act === 'type') { ctl.typeIn(); paint(); return; }
            if (act === 'changecols') { ctl.changeCols(); paint(); return; }
            if (act === 'line') { ctl.addLine(); paint(); return; }
            if (act === 'cols') {
                const unit = val('mqColUnit');
                ctl.setCols({ item: Number(val('mqColItem')), unit: unit === '' ? null : Number(unit), price: Number(val('mqColPrice')),
                              firstRow: Math.max(0, Number(val('mqColFirst') || 1) - 1) });
                paint();
                return;
            }
            if (act === 'itemsave') {
                run(async () => {
                    const r = await rpc('pr_office_save_item', { p_item: null, p_kind: val('mqNewKind') || 'material', p_name: val('mqNewName').trim(),
                        p_spec: val('mqNewSpec').trim(), p_unit: val('mqNewUnit').trim(), p_category: '', p_active: true });
                    ctl.st.catalog = ((await rpc('pr_office_catalog')) || []).filter(i => i && i.active !== false);
                    ctl.setRow(ctl.st.newItemRow, { skip: false, item_id: r && r.id, touched: true });
                    ctl.st.newItemRow = null;
                });
                return;
            }
            if (act === 'save') {
                ctl.st.saving = true;
                run(async () => {
                    try {
                        const msg = await ctl.save();
                        ui.add = null; ui.sel = null;
                        SV.closePop();
                        SV.toast(msg);
                        await reload(false, true);
                    } finally { ctl.st.saving = false; }
                });
            }
        };
    }

    root.MaterialsQuotation = { render, AddPrices, PickByHand, addPageHtml, lineHtml, saveHtml, readSheet, loadExcelReader, matchList, unitLine };
    RA.views.reqQuotation = render;
})(typeof window !== 'undefined' ? window : globalThis);
