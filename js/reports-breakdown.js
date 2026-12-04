// ════════════════════════════════════════════════════════════════════
// REPORTS — Materials / Labor / Overhead bar-graph breakdown
//
// The Project Control → Reports screen. One time window (a day, week, month,
// quarter, half-year, year or all time) and one section (All, Materials, Labor
// or Overhead) at a time, drawn as horizontal bars like the Materials / Labor /
// Overhead PDF reports, and exported to PDF exactly as it is selected.
//
// MONEY: this file never invents a peso. It re-groups the rows
// _pcReportModel() already returned — the same Materials, Labor and Overhead
// the rest of Project Control counts:
//   Materials = expenses            Labor    = payroll that is not Indirect
//   Overhead  = overhead expenses + payroll marked Indirect
// The keyword rules below only decide WHICH BAR a row is drawn in; every row is
// in exactly one bar, so each section's bars always add up to its total.
//
// The top half (everything above "browser half") is pure and runs under Node:
//   node tests/reports-breakdown.test.js
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    // ── Colours: one per section, so a bar says which cost it is ────────
    const COLORS = { materials: '#2f6fdb', labor: '#f07f3c', overhead: '#159a74' };
    const SECTION_LABEL = { materials: 'Materials', labor: 'Labor', overhead: 'Overhead' };
    // Delivery saved inside Materials, by kind (same colours as the PDF).
    const DELIVERY_TYPES = [
        { key: 'delivery',  label: 'Delivery',                        color: '#1fb386' },
        { key: 'pullout',   label: 'Pull-out & Hauling',              color: '#f0a30a' },
        { key: 'transport', label: 'Transport (Grab, Transpo, InDrive)', color: '#e879a6' },
        { key: 'toll',      label: 'Toll & Parking (RFID, Autosweep)', color: '#0c7a2c' }
    ];

    // ════════════════════════════════════════════════════════════
    // Small helpers
    // ════════════════════════════════════════════════════════════
    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, c =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
    function peso(n) {
        const v = round2(n), neg = v < 0;
        const [i, d] = Math.abs(v).toFixed(2).split('.');
        return (neg ? '−' : '') + '₱' + i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + d;
    }
    // Local date helpers. PH is UTC+8: a day key is built from local parts, never from the UTC date string.
    function parseDate(v) {
        if (!v) return null;
        if (v instanceof Date) return isNaN(v) ? null : v;
        const s = String(v);
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
        const d = new Date(s);
        return isNaN(d) ? null : d;
    }
    function dayKey(d) {
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function inWindow(date, start, end) {
        if (!start && !end) return true;            // all time: undated rows count too
        if (!date) return false;
        return (!start || date >= start) && (!end || date < end);
    }
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const MON3 = MONTHS.map(m => m.slice(0, 3));
    const DOW3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    function longDay(d) { return DOW3[d.getDay()] + ' ' + d.getDate() + ' ' + MON3[d.getMonth()] + ' ' + d.getFullYear(); }
    function titleCase(s) {
        return String(s || '').trim().toLowerCase().replace(/\b([a-z])/g, (_, c) => c.toUpperCase());
    }

    // Axis: a round maximum and 4–5 evenly spaced ticks.
    function niceScale(max) {
        max = Number(max) || 0;
        if (max <= 0) return { max: 1, step: 1, ticks: [0, 1] };
        const raw = max / 4;
        const pow = Math.pow(10, Math.floor(Math.log10(raw)));
        const step = [1, 2, 2.5, 5, 10].map(m => m * pow).find(s => s >= raw);
        const top = Math.ceil(max / step) * step;
        const ticks = [];
        for (let v = 0; v <= top + step / 1000; v += step) ticks.push(round2(v));
        return { max: top, step, ticks };
    }
    function axisLabel(v) {
        if (v >= 1e6) return '₱' + (+(v / 1e6).toFixed(2)) + 'M';
        if (v >= 1e3) return '₱' + (+(v / 1e3).toFixed(1)) + 'K';
        return '₱' + v;
    }

    // ════════════════════════════════════════════════════════════
    // Keyword rules — which bar does a row belong in?
    // First match wins, so the specific kinds sit above the general ones.
    // ════════════════════════════════════════════════════════════

    // ── Materials: by item name (the saved category is tried first) ─────
    const NOT_MATERIAL = /penalt|cash\s*advance|\bca\b|down\s*payment|downpayment|allowance|tapal|t-?shirt|credit\s*card|salary|\bsss\b|philhealth|pag-?ibig|\bloan\b/i;
    const DELIVERY_RULES = [
        ['toll',      /rfid|auto\s*sweep|easy\s*trip|\btoll|parking/i],
        ['pullout',   /pull[\s-]?out|pullout|haul/i],
        ['transport', /transpo|\bgrab\b|in-?drive|\bfare\b|taxi/i],
        ['delivery',  /deliver|lalamove|courier|cargo|freight|shipping/i]
    ];
    const MATERIAL_RULES = [
        ['Demolition',                      /demoli|jack\s*hammer|debris/i],
        ['Waterproofing',                   /waterproof|elastomeric|membrane|crystalline/i],
        ['Scaffolding & Safety',            /scaffold|safety|helmet|harness|barricade|hazard|fire\s*ext/i],
        ['Plumbing & Bathroom Fixtures',    /plumb|pipe|faucet|toilet|water\s*closet|\bwc\b|lavatory|\bsink\b|shower|bidet|floor\s*drain|p-?trap|\bpvc\b|bathroom|heater/i],
        ['Electrical & Lighting',           /electr|\bwire|wiring|cable|breaker|outlet|\bswitch|\bled\b|light|lamp|bulb|conduit|panel\s*board|thhn|junction|socket|extension/i],
        ['Glass, Mirror & Aluminum',        /glass|mirror|alumin|tempered|louver/i],
        ['Stainless, Metal & Roofing',      /stainless|metal|roof|gi\s*sheet|steel|angle\s*bar|tubular|weld|purlin|flat\s*bar/i],
        ['Stone, Granite & Countertop',     /granite|marble|quartz|counter\s*top|countertop|\bstone|slab/i],
        ['Ceiling & Drywall',               /ceiling|gypsum|dry\s*wall|furring|metal\s*stud|hardiflex|cement\s*board|fiber\s*cement|partition|cornice/i],
        ['Painting & Finishes',             /paint|primer|thinner|putty|sealer|roller|brush|varnish|lacquer|\bstain\b|skim\s*coat|boysen|davies|wallpaper/i],
        ['Upholstery',                      /upholster|\bfoam|fabric|leather|cushion|sofa/i],
        ['Hardware, Tools & Consumables',   /screw|\bnail|bolt|\bnut\b|washer|drill|\bsaw\b|blade|\btape|\bglue|sand\s*paper|sandpaper|\btool|hinge|handle|\block\b|rivet|silicone|epoxy|consumable|sealant|anchor|bracket|cutting\s*disc|gloves/i],
        ['Tiles, Flooring & Masonry',       /\btile|grout|adhesive|cement|\bsand\b|gravel|hollow\s*block|\bchb\b|rebar|masonry|flooring|vinyl|\bspc\b|plank|mortar|concrete|skirting/i],
        ['Carpentry & Cabinet Works',       /\bply|marine|lumber|\bwood|cabinet|carpent|laminate|formica|edging|\bdoor|\bmdf\b|\bhdf\b|blockboard|veneer|panel|shelf|drawer|baseboard|molding|moulding/i]
    ];
    const MATERIAL_OTHER = 'Other / name not clear';
    const MATERIAL_NOT = 'Not materials - please check';
    const MATERIAL_DELIVERY = 'Delivery, Transport & Toll';

    // → { category, delivery: 'delivery'|'pullout'|'transport'|'toll'|null }
    function materialCategory(row) {
        const name = String((row && (row.expenseName || row.name)) || '');
        const cat = String((row && row.category) || '');
        const all = name + ' ' + cat;
        if (NOT_MATERIAL.test(all)) return { category: MATERIAL_NOT, delivery: null };
        for (const [key, re] of DELIVERY_RULES) {
            if (re.test(name)) return { category: MATERIAL_DELIVERY, delivery: key };
        }
        for (const text of [cat, name]) {
            for (const [label, re] of MATERIAL_RULES) if (re.test(text)) return { category: label, delivery: null };
        }
        return { category: MATERIAL_OTHER, delivery: null };
    }

    // ── Overhead: by the category you typed, then the name / description ─
    const OVERHEAD_RULES = [
        ['Site Supervision',                  /supervis|coordinat|foreman|site\s*inspect/i],
        ['IT Staff',                          /\bit\b|it\s*staff|programmer|developer|software|tech\s*support|system\s*admin/i],
        ['Procurement Staff / Fee',           /procure|purchaser|purchasing/i],
        ['Business Loan',                     /\bloan|amortiz|lending/i],
        ['Delivery (incl. pull-out & hauling)', /deliver|lalamove|pull[\s-]?out|haul|cargo|courier|shipping|freight/i],
        ['RFID / Autosweep / Toll / Parking', /rfid|auto\s*sweep|easy\s*trip|\btoll|parking/i],
        ['Rent & Accommodation',              /\brent|accommodat|lodging|boarding|hotel|bunk|apartment|airbnb/i],
        ['Taxes, Permits & Licenses',         /\btax|permit|licen[sc]e|\bbir\b|barangay|clearance|registration|mayor/i],
        ['Utilities, Internet & Phone Load',  /utilit|electric\s*bill|water\s*bill|internet|wi-?fi|\bload\b|prepaid|globe|\bsmart\b|pldt|phone|meralco/i],
        ['Allowance',                         /allowance|per\s*diem/i],
        ['Training & Seminars',               /training|seminar|workshop/i],
        ['Abono (money advanced)',            /abono|cash\s*advance|\badvance/i],
        ['Food & Snacks',                     /\bfood|snack|\bmeal|lunch|dinner|breakfast|merienda|coffee|water\s*refill/i],
        ['Transportation',                    /transpo|\bfare\b|\bgrab\b|taxi|\bbus\b|jeep|commute|\btrip/i],
        ['Gas & Vehicle',                     /\bgas\b|gasoline|diesel|fuel|vehicle|car\s*wash|\boil\b|\btire/i],
        ['Sponsorship',                       /sponsor|donation|\bgift/i],
        ['Office & Admin',                    /office|\badmin|stationer|printing|bond\s*paper|\bink\b/i],
        ['Tools & Site Supplies',             /\btool|site\s*suppl|suppl(y|ies)|consumable/i],
        ['Services & Fees',                   /service|\bfee|processing|notar|bank\s*charge/i],
        ['Labor recorded as overhead - check', /labou?r|pakyaw|worker|helper|\bmason|carpenter/i],
        ['Materials recorded as overhead - check', /material|cement|plywood|\bpaint|\btile|lumber/i]
    ];
    const OVERHEAD_OTHER = 'Other / not clear';

    function overheadGroup(row) {
        const text = [row.category, row.expenseName, row.description, row.supplier, row.notes, row.role, row.workerName].filter(Boolean).join(' ');
        // The category you typed decides first; the rest of the text only when it is silent.
        for (const t of [String(row.category || ''), text]) {
            for (const [label, re] of OVERHEAD_RULES) if (re.test(t)) return label;
        }
        return OVERHEAD_OTHER;
    }

    // ── Labor: the works a contract names; otherwise the position typed ─
    const WORKS_RULES = [
        ['Signage & Vinyl Sticker',  /signage|vinyl|sticker|tarpaulin/i],
        ['Electrical Works',         /electr/i],
        ['Plumbing Works',           /plumb/i],
        ['Painting Works',           /paint/i],
        ['Cabinet Works',            /cabinet/i],
        ['Carpentry Works',          /carpent|\bwood/i],
        ['Tiling Works',             /\btil(e|ing)/i],
        ['Civil Works',              /civil|\bmason/i],
        ['Ceiling & Drywall',        /ceiling|dry\s*wall|gypsum/i],
        ['Glass & Aluminum Works',   /glass|alumin/i],
        ['Upholstery',               /upholster/i],
        ['Stainless & Metal Works',  /stainless|metal|weld|steel/i],
        ['Scaffolding Erection',     /scaffold/i],
        ['Demolition Works',         /demoli/i],
        ['Stone & Granite Works',    /stone|granite|marble/i],
        ['Wallpaper',                /wallpaper/i],
        ['Pull-out Works',           /pull[\s-]?out/i]
    ];
    const POSITION_RULES = [
        ['Team Lead',                 /team\s*lead|lead\s*man|leadman|team\s*leader|^lead$/i],
        ['Foreman',                   /foreman/i],
        ['Supervisor',                /supervis/i],
        ['Safety Officer',            /safety/i],
        ['Helper',                    /helper/i],
        ['General Works (no job name)', /general\s*works/i],
        ['General Worker',            /general\s*worker|^worker/i],
        ['General Labor',             /general\s*labou?r|^labou?r(er)?$/i]
    ];
    function canonicalWorks(text) {
        const s = String(text || '').trim();
        if (!s) return '';
        for (const [label, re] of WORKS_RULES) if (re.test(s)) return label;
        return titleCase(s);
    }
    function canonicalPosition(role) {
        const s = String(role || '').trim();
        if (!s) return 'Not stated';
        for (const [label, re] of POSITION_RULES) if (re.test(s)) return label;
        return titleCase(s);
    }
    // → { kind: 'works'|'position', label, outsource }
    function laborBucket(row, contract) {
        const outsource = !!(contract && contract.category === 'outsource') || row.laborType === 'outsource';
        if (contract) {
            const list = Array.isArray(contract.works) && contract.works.length ? contract.works : [contract.scope];
            const names = Array.from(new Set(list.map(canonicalWorks).filter(Boolean)));
            if (names.length) return { kind: 'works', label: names.join(' + '), outsource };
        }
        return { kind: 'position', label: canonicalPosition(row.role), outsource };
    }

    // ════════════════════════════════════════════════════════════
    // Aggregation — rows in, bars out
    // ════════════════════════════════════════════════════════════
    // Sum rows into bars: [{label, amount, entries, ...}] high → low.
    function tally(map) {
        return Array.from(map.values()).map(b => Object.assign(b, { amount: round2(b.amount) }))
            .sort((a, b) => b.amount - a.amount || String(a.label).localeCompare(String(b.label)));
    }
    function bump(map, key, amount, extra) {
        let b = map.get(key);
        if (!b) { b = Object.assign({ label: key, amount: 0, entries: 0 }, extra || {}); map.set(key, b); }
        b.amount += amount; b.entries += 1;
        return b;
    }

    // rows: { materials, labor, overhead } — each already inside the window.
    //   materials: { amount, name, category, folderName }
    //   labor:     { amount, role, laborType, workerName, contractId, folderName }
    //   overhead:  { amount, category, expenseName, description, folderName, payroll }
    // contracts: Map id → contract
    function breakdown(rows, contracts) {
        contracts = contracts || new Map();
        const out = { materials: null, labor: null, overhead: null };

        // ── Materials ───────────────────────────────────────────
        const cat = new Map(), proj = new Map(), delProj = new Map(), delType = new Map();
        let matTotal = 0, delTotal = 0, delEntries = 0;
        (rows.materials || []).forEach(r => {
            const amount = Number(r.amount) || 0, c = materialCategory(r);
            matTotal += amount;
            bump(cat, c.category, amount);
            const p = bump(proj, r.folderName || 'No project', amount, { cats: new Map() });
            bump(p.cats, c.category, amount);
            if (c.delivery) {
                delTotal += amount; delEntries += 1;
                bump(delType, c.delivery, amount);
                const d = bump(delProj, r.folderName || 'No project', amount, { types: {} });
                d.types[c.delivery] = round2((d.types[c.delivery] || 0) + amount);
            }
        });
        out.materials = {
            total: round2(matTotal), entries: (rows.materials || []).length,
            categories: tally(cat),
            projects: tally(proj).map(p => Object.assign(p, { top: tally(p.cats).slice(0, 3) })),
            delivery: { total: round2(delTotal), entries: delEntries, projects: tally(delProj),
                types: DELIVERY_TYPES.map(t => ({ key: t.key, label: t.label, color: t.color,
                    entries: (delType.get(t.key) || {}).entries || 0, amount: round2((delType.get(t.key) || {}).amount || 0) })) }
        };

        // ── Labor ───────────────────────────────────────────────
        const works = new Map(), pos = new Map(), laborProj = new Map();
        let labTotal = 0, outTotal = 0;
        (rows.labor || []).forEach(r => {
            const amount = Number(r.amount) || 0;
            const b = laborBucket(r, r.contractId ? contracts.get(r.contractId) : null);
            labTotal += amount;
            if (b.outsource) outTotal += amount;
            const map = b.kind === 'works' ? works : pos;
            const g = bump(map, b.label, amount, { workers: new Map(), kinds: new Set() });
            g.kinds.add(b.outsource ? 'Out Source' : 'Labor');
            bump(g.workers, r.workerName || 'No name', amount, { label: r.workerName || 'No name' });
            const lp = bump(laborProj, r.folderName || 'No project', amount, { own: 0, out: 0 });
            if (b.outsource) lp.out += amount; else lp.own += amount;
        });
        const shape = g => Object.assign(g, {
            kind: Array.from(g.kinds).sort().join(' + '),
            workers: tally(g.workers).slice(0, 6), workerCount: g.workers.size });
        const worksList = tally(works).map(shape), posList = tally(pos).map(shape);
        const sum = list => round2(list.reduce((s, g) => s + g.amount, 0));
        out.labor = {
            total: round2(labTotal), payments: (rows.labor || []).length, outsource: round2(outTotal),
            works: worksList, positions: posList, worksTotal: sum(worksList), positionsTotal: sum(posList),
            projects: tally(laborProj).map(p => Object.assign(p, { own: round2(p.own), out: round2(p.out) }))
        };

        // ── Overhead ────────────────────────────────────────────
        const grp = new Map(), ohProj = new Map();
        let ohTotal = 0, ohPay = 0;
        (rows.overhead || []).forEach(r => {
            const amount = Number(r.amount) || 0;
            ohTotal += amount;
            if (r.payroll) ohPay += amount;
            bump(grp, overheadGroup(r), amount);
            bump(ohProj, r.folderName || 'No project', amount);
        });
        out.overhead = {
            total: round2(ohTotal), entries: (rows.overhead || []).length, payroll: round2(ohPay), expenses: round2(ohTotal - ohPay),
            groups: tally(grp), projects: tally(ohProj)
        };
        return out;
    }

    // ════════════════════════════════════════════════════════════
    // HTML — the same markup is shown on screen and printed
    // ════════════════════════════════════════════════════════════
    function kpiCard(label, value, sub) {
        return '<div class="rptb-kpi"><div class="rptb-kpi-label">' + esc(label) + '</div><div class="rptb-kpi-val">' + esc(value) + '</div>' +
            (sub ? '<div class="rptb-kpi-sub">' + esc(sub) + '</div>' : '') + '</div>';
    }
    function legend(items) {
        return '<div class="rptb-legend">' + items.map(i => '<span><i style="background:' + i.color + '"></i>' + esc(i.label) + '</span>').join('') + '</div>';
    }
    // Horizontal bars, high → low. row: { label, amount, segs?: [{amount,color,label}] }
    function barChart(rows, o) {
        o = o || {};
        const color = o.color || '#2f6fdb';
        if (!rows.length) return '<div class="rptb-empty">' + esc(o.empty || 'Nothing recorded for this selection.') + '</div>';
        // 12% headroom so the longest bar leaves room for its amount.
        const scale = niceScale(Math.max.apply(null, rows.map(r => r.amount)) * 1.12);
        const pct = v => Math.max(0, Math.min(100, v / scale.max * 100));
        const grid = '<span class="rptb-grid">' + scale.ticks.map(t => '<i style="left:' + pct(t) + '%"></i>').join('') + '</span>';
        return '<div class="rptb-chart">' +
            '<div class="rptb-axis"><span class="rptb-axis-pad"></span><span class="rptb-axis-ticks">' +
              scale.ticks.map(t => '<em style="left:' + pct(t) + '%">' + axisLabel(t) + '</em>').join('') + '</span></div>' +
            rows.map(r => {
                const segs = (r.segs && r.segs.length) ? r.segs : [{ amount: r.amount, color }];
                const bar = segs.filter(s => s.amount > 0).map(s => '<b style="width:' + (s.amount / r.amount * 100) + '%;background:' + s.color + '"' +
                    (s.label ? ' title="' + esc(s.label + ' ' + peso(s.amount)) + '"' : '') + '></b>').join('');
                return '<div class="rptb-row"><span class="rptb-label" title="' + esc(r.label) + '">' + esc(r.label) + '</span>' +
                    '<span class="rptb-track">' + grid + '<span class="rptb-fill"><span class="rptb-bar" style="width:' + pct(r.amount) + '%">' + bar + '</span>' +
                    '<span class="rptb-val">' + peso(r.amount) + '</span></span></span></div>';
            }).join('') + '</div>';
    }
    function table(head, rows, o) {
        o = o || {};
        const right = new Set(o.right || []);
        return '<div class="rptb-tablewrap"><table class="rptb-table"><thead><tr>' + head.map((h, i) =>
            '<th' + (right.has(i) ? ' class="r"' : '') + '>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
            rows.map(r => '<tr' + (r.total ? ' class="rptb-total"' : '') + '>' + r.cells.map((c, i) =>
                '<td' + (right.has(i) ? ' class="r"' : '') + '>' + (typeof c === 'object' && c ? c.html : esc(c)) + '</td>').join('') + '</tr>').join('') +
            '</tbody></table></div>';
    }
    function sectionHead(title, sub) {
        return '<div class="rptb-sechead"><h2>' + esc(title) + '</h2><p>' + esc(sub) + '</p></div>';
    }
    function card(title, sub, body) {
        return '<div class="rptb-card"><h3>' + esc(title) + '</h3>' + (sub ? '<p class="rptb-card-sub">' + esc(sub) + '</p>' : '') + body + '</div>';
    }
    function count(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

    function materialsHtml(d, ctx) {
        const m = d.materials, c = COLORS.materials;
        const head = sectionHead('Materials — by category and item', ctx.subtitle);
        if (!m.entries) return '<section class="rptb-sec" data-sec="materials">' + head + '<div class="rptb-empty">No materials were recorded in this period.</div></section>';
        const top = m.categories[0];
        const kpis = '<div class="rptb-kpis">' +
            kpiCard('Total materials', peso(m.total), count(m.entries, 'entry', 'entries') + ' · ' + count(m.categories.length, 'category', 'categories')) +
            kpiCard('Biggest category', top.label, peso(top.amount)) +
            kpiCard('Projects with materials', String(m.projects.length), 'see "Materials per project"') +
            kpiCard('Delivery saved in Materials', peso(m.delivery.total), count(m.delivery.entries, 'entry', 'entries') + ' (delivery, pull-out, transpo, toll)') + '</div>';
        const cats = card('Materials per category, high to low',
            'Grouped by type of work; delivery, transport and toll are pulled out by item name.',
            barChart(m.categories, { color: c }));
        const per = card('Materials per project', 'Each project\'s total and its three biggest categories.',
            barChart(m.projects, { color: c }) +
            table(['Project', 'Biggest 3 categories', 'Entries', 'Total'],
                m.projects.map(p => ({ cells: [p.label,
                    { html: p.top.map(t => esc(t.label) + ' <span class="rptb-mute">' + peso(t.amount) + '</span>').join('<br>') }, String(p.entries), peso(p.amount)] }))
                    .concat([{ total: true, cells: ['Total', '', String(m.entries), peso(m.total)] }]), { right: [2, 3] }));
        const dl = m.delivery;
        const del = dl.entries ? card('Delivery saved inside Materials — per project',
            'Delivery, pull-out, transport and toll entries — counted in Materials, not Overhead.',
            legend(DELIVERY_TYPES) +
            barChart(dl.projects.map(p => ({ label: p.label, amount: p.amount,
                segs: DELIVERY_TYPES.map(t => ({ amount: (p.types || {})[t.key] || 0, color: t.color, label: t.label })) })), { color: DELIVERY_TYPES[0].color }) +
            table(['Type', 'Entries', 'Amount'],
                dl.types.map(t => ({ cells: [{ html: '<i class="rptb-dot" style="background:' + t.color + '"></i>' + esc(t.label) }, String(t.entries), peso(t.amount)] }))
                    .concat([{ total: true, cells: ['Total', String(dl.entries), peso(dl.total)] }]), { right: [1, 2] })) : '';
        return '<section class="rptb-sec" data-sec="materials">' + head + kpis + cats + per + del + '</section>';
    }

    function laborHtml(d, ctx) {
        const l = d.labor, c = COLORS.labor;
        const head = sectionHead('Labor — by works and position', ctx.subtitle);
        if (!l.payments) return '<section class="rptb-sec" data-sec="labor">' + head + '<div class="rptb-empty">No labor was paid in this period.</div></section>';
        const pctOf = v => (l.total ? (v / l.total * 100).toFixed(1) : '0.0') + '% of labor';
        const kpis = '<div class="rptb-kpis">' +
            kpiCard('Total labor', peso(l.total), count(l.payments, 'payment', 'payments') + ' · ' + count(l.works.length, 'work', 'works') + ' · ' + count(l.positions.length, 'position', 'positions')) +
            kpiCard('Paid per works', peso(l.worksTotal), pctOf(l.worksTotal)) +
            kpiCard('Paid per position', peso(l.positionsTotal), l.positionsTotal ? 'no works stated' : '—') +
            kpiCard('Out Source', peso(l.outsource), 'outside suppliers who supply and install') + '</div>';
        const works = card('Paid per works, high to low',
            'Works come from the linked labor contract.',
            barChart(l.works, { color: c, empty: 'No payment names its works.' }));
        const pos = l.positions.length ? card('Paid per position (no works stated), high to low',
            'Payments saved as a position, with no works named.',
            barChart(l.positions, { color: c })) : '';
        const per = card('Labor per project — own workers vs Out Source',
            'Out Source = outside suppliers who supply and install.',
            legend([{ label: 'Own workers', color: c }, { label: 'Out Source', color: '#f6b98f' }]) +
            barChart(l.projects.map(p => ({ label: p.label, amount: p.amount,
                segs: [{ amount: p.own, color: c, label: 'Own workers' }, { amount: p.out, color: '#f6b98f', label: 'Out Source' }] })), { color: c }));
        const rowsOf = (list, n) => list.map((g, i) => ({ cells: [String(n + i), g.label, g.kind || 'Labor',
            { html: g.workers.map(w => esc(w.label) + ' <span class="rptb-mute">' + peso(w.amount) + '</span>').join('<br>') +
                (g.workerCount > g.workers.length ? '<br><span class="rptb-mute">+' + (g.workerCount - g.workers.length) + ' more</span>' : '') },
            peso(g.amount)] }));
        const tbl = card('Table — every works and position, with its workers', '',
            table(['#', 'Works / position', 'Kind', 'Workers (amount)', 'Total'],
                (l.works.length ? [{ total: true, cells: ['', 'Works', '', '', peso(l.worksTotal)] }] : []).concat(rowsOf(l.works, 1))
                    .concat(l.positions.length ? [{ total: true, cells: ['', 'Positions (no works stated)', '', '', peso(l.positionsTotal)] }] : [])
                    .concat(rowsOf(l.positions, l.works.length + 1))
                    .concat([{ total: true, cells: ['', 'Total', '', '', peso(l.total)] }]), { right: [4] }));
        return '<section class="rptb-sec" data-sec="labor">' + head + kpis + works + pos + per + tbl + '</section>';
    }

    function overheadHtml(d, ctx) {
        const o = d.overhead, c = COLORS.overhead;
        const head = sectionHead('Overhead — grouped by keyword', ctx.subtitle);
        if (!o.entries) return '<section class="rptb-sec" data-sec="overhead">' + head + '<div class="rptb-empty">No overhead was recorded in this period.</div></section>';
        const top = o.groups[0];
        const kpis = '<div class="rptb-kpis">' +
            kpiCard('Total overhead', peso(o.total), count(o.entries, 'entry', 'entries') + ' · ' + count(o.groups.length, 'group', 'groups')) +
            kpiCard('Overhead expenses', peso(o.expenses), 'project overhead lines') +
            kpiCard('Indirect payroll', peso(o.payroll), 'payroll marked Indirect') +
            kpiCard('Biggest group', top.label, peso(top.amount)) + '</div>';
        const groups = card('Overhead per group, high to low',
            'Grouped by a keyword in the category you typed.',
            barChart(o.groups, { color: c }));
        const per = card('Overhead per project', '', barChart(o.projects, { color: c }));
        const tbl = card('Table — every group', '',
            table(['Keyword group', 'Entries', 'Total'],
                o.groups.map(g => ({ cells: [g.label, String(g.entries), peso(g.amount)] }))
                    .concat([{ total: true, cells: ['Total overhead', String(o.entries), peso(o.total)] }]), { right: [1, 2] }));
        return '<section class="rptb-sec" data-sec="overhead">' + head + kpis + groups + per + tbl + '</section>';
    }

    // The three-cost overview shown above the sections under "All".
    function overviewHtml(d, ctx) {
        const t = round2(d.materials.total + d.labor.total + d.overhead.total);
        const share = v => (t ? (v / t * 100).toFixed(1) : '0.0') + '% of spent';
        return '<section class="rptb-sec" data-sec="overview">' + sectionHead('Spent — Materials, Labor and Overhead', ctx.subtitle) +
            '<div class="rptb-kpis">' +
            kpiCard('Total spent', peso(t), 'Materials + Labor + Overhead') +
            kpiCard('Materials', peso(d.materials.total), share(d.materials.total)) +
            kpiCard('Labor', peso(d.labor.total), share(d.labor.total)) +
            kpiCard('Overhead', peso(d.overhead.total), share(d.overhead.total)) + '</div></section>';
    }

    const pure = { COLORS, DELIVERY_TYPES, peso, round2, parseDate, dayKey, inWindow, niceScale, axisLabel, longDay, titleCase,
        materialCategory, overheadGroup, canonicalWorks, canonicalPosition, laborBucket, breakdown,
        barChart, materialsHtml, laborHtml, overheadHtml, overviewHtml, MONTHS, MON3 };
    if (typeof module !== 'undefined' && module.exports) { module.exports = pure; return; }
    root.ReportsBreakdown = pure;

    // ════════════════════════════════════════════════════════════
    // browser half — the screen, the pickers, the PDF
    // ════════════════════════════════════════════════════════════
    const $ = id => document.getElementById(id);
    const S = { section: 'all', daily: null, dailyAuto: true, week: null, month: null, quarter: null, half: null, allTime: false };
    let contracts = null;            // Map id → contract; null = not read yet
    let contractsRun = 0;
    let lastRendered = null;         // what the PDF prints

    function nowDate() { return new Date(); }
    function todayKey() { return dayKey(nowDate()); }

    function weeksOf(year) {
        return typeof _getWeeksInYear === 'function' ? _getWeeksInYear(year) : [];
    }
    function currentWeekNum(year) {
        const now = nowDate();
        const w = weeksOf(year).find(x => now >= x.start && now <= new Date(x.end.getFullYear(), x.end.getMonth(), x.end.getDate(), 23, 59, 59, 999));
        return w ? w.num : null;
    }
    // The selected window: { start, end, label, key, buckets, bucketSel, trendTitle }
    function windowFor(period, year) {
        const now = nowDate(), thisYear = now.getFullYear(), sameYear = year === thisYear;
        if (period === 'daily') {
            if (S.dailyAuto || !S.daily) S.daily = todayKey();
            const d = parseDate(S.daily) || parseDate(todayKey());
            const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()), end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
            const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
            const buckets = Array.from({ length: dim }, (_, i) => ({ key: dayKey(new Date(d.getFullYear(), d.getMonth(), i + 1)), label: String(i + 1),
                start: new Date(d.getFullYear(), d.getMonth(), i + 1), end: new Date(d.getFullYear(), d.getMonth(), i + 2) }));
            return { start, end, label: longDay(d), key: dayKey(d), buckets, trendTitle: MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ' — spending by day' };
        }
        if (period === 'weekly') {
            const weeks = weeksOf(year);
            if (S.week == null || !weeks.some(w => w.num === S.week)) S.week = (sameYear && currentWeekNum(year)) || (weeks[0] && weeks[0].num) || 1;
            const w = weeks.find(x => x.num === S.week) || weeks[0];
            const buckets = weeks.map(x => ({ key: String(x.num), label: 'W' + x.num, start: x.start, end: new Date(x.end.getFullYear(), x.end.getMonth(), x.end.getDate() + 1) }));
            const sel = buckets.find(b => b.key === String(S.week)) || buckets[0];
            const fmt = d => MON3[d.getMonth()] + ' ' + d.getDate();
            return { start: sel.start, end: sel.end, label: 'Wk ' + w.num + ' · ' + fmt(w.start) + ' – ' + fmt(w.end) + ', ' + year, key: sel.key, buckets, trendTitle: year + ' — spending by week' };
        }
        if (period === 'monthly') {
            if (S.month == null) S.month = sameYear ? now.getMonth() : 0;
            const buckets = MONTHS.map((m, i) => ({ key: String(i), label: MON3[i], start: new Date(year, i, 1), end: new Date(year, i + 1, 1) }));
            const sel = buckets[S.month];
            return { start: sel.start, end: sel.end, label: MONTHS[S.month] + ' ' + year, key: String(S.month), buckets, trendTitle: year + ' — spending by month' };
        }
        if (period === 'quarterly') {
            if (S.quarter == null) S.quarter = sameYear ? Math.floor(now.getMonth() / 3) : 0;
            const buckets = [0, 1, 2, 3].map(i => ({ key: String(i), label: 'Q' + (i + 1), start: new Date(year, i * 3, 1), end: new Date(year, i * 3 + 3, 1) }));
            const sel = buckets[S.quarter], q = S.quarter;
            return { start: sel.start, end: sel.end, label: 'Q' + (q + 1) + ' ' + year + ' (' + MON3[q * 3] + ' – ' + MON3[q * 3 + 2] + ')', key: String(q), buckets, trendTitle: year + ' — spending by quarter' };
        }
        if (period === 'semi') {
            if (S.half == null) S.half = sameYear ? (now.getMonth() < 6 ? 0 : 1) : 0;
            const buckets = [0, 1].map(i => ({ key: String(i), label: 'H' + (i + 1), start: new Date(year, i * 6, 1), end: new Date(year, i * 6 + 6, 1) }));
            const sel = buckets[S.half], h = S.half;
            return { start: sel.start, end: sel.end, label: 'H' + (h + 1) + ' ' + year + ' (' + MON3[h * 6] + ' – ' + MON3[h * 6 + 5] + ')', key: String(h), buckets, trendTitle: year + ' — spending by half-year' };
        }
        // annual
        const buckets = Array.from({ length: 5 }, (_, i) => year - 4 + i).map(y => ({ key: String(y), label: String(y), start: new Date(y, 0, 1), end: new Date(y + 1, 0, 1) }));
        if (S.allTime) return { start: null, end: null, label: 'All time (up to ' + longDay(now) + ')', key: 'all', buckets, trendTitle: 'Spending by year' };
        const sel = buckets[4];
        return { start: sel.start, end: sel.end, label: 'Year ' + year, key: String(year), buckets, trendTitle: 'Spending by year' };
    }
    // ── Rows for the window ─────────────────────────────────────
    function folderNameOf() {
        const periodFolder = new Map();
        (typeof expProjects !== 'undefined' ? expProjects : []).forEach(p => periodFolder.set(p.id, p.folderId));
        const names = new Map();
        (typeof expFolders !== 'undefined' ? expFolders : []).forEach(f => names.set(f.id, f.name));
        return row => names.get(periodFolder.get(row.projectId) || row.folderId) || 'No project';
    }
    function collect() {
        const model = _pcReportModel(_rptState.folderId, { expenses: _rptState.allExpenses, payroll: _rptState.allPayroll });
        const folderName = folderNameOf();
        const grouped = typeof expGroupSplitRows === 'function' ? expGroupSplitRows(model.expenses) : model.expenses;
        const rows = {
            materials: grouped.map(r => ({ date: parseDate(r.dateTime), amount: Number(r.amount) || 0, name: r.expenseName, category: r.category, folderName: folderName(r) })),
            labor: [], overhead: []
        };
        model.payroll.forEach(p => {
            const date = parseDate(p.paymentDate), amount = Number(p.totalSalary) || 0;
            if (_rptIsOverheadPay(p)) {
                rows.overhead.push({ date, amount, payroll: true, category: p.role, expenseName: p.workerName, folderName: folderName(p) });
            } else {
                rows.labor.push({ date, amount, role: p.role, laborType: p.laborType, workerName: p.workerName, contractId: p.contractId, folderName: folderName(p) });
            }
        });
        model.overheadRows.forEach(e => rows.overhead.push({ date: parseDate(e.date || e.dateTime), amount: Number(e.amount) || 0,
            category: e.category, expenseName: e.expenseName, description: e.description, supplier: e.supplier, notes: e.notes, folderName: folderName(e) }));
        return rows;
    }
    function within(rows, win) {
        const f = list => list.filter(r => inWindow(r.date, win.start, win.end));
        return { materials: f(rows.materials), labor: f(rows.labor), overhead: f(rows.overhead) };
    }

    // Labor contracts name the works. They are read once for the whole company
    // (the Expenses screen only holds the folder in view).
    function ensureContracts(onReady) {
        if (contracts) return false;
        if (typeof db === 'undefined' || typeof _uid !== 'function') { contracts = new Map(); return false; }
        const run = ++contractsRun;
        db.collection('laborContracts').where('userId', '==', _uid()).get().then(snap => {
            if (run !== contractsRun) return;
            contracts = new Map(snap.docs.map(d => [d.id, { id: d.id, ...d.data() }]));
            onReady();
        }).catch(err => {
            if (run !== contractsRun) return;
            console.error('Reports: labor contracts read failed', err);
            contracts = new Map();      // positions only; the works fall back to the role typed
            onReady();
        });
        return true;
    }

    // ── Screen ──────────────────────────────────────────────────
    function message(html) {
        const el = $('rptbRoot');
        if (el) el.innerHTML = '<div class="rptb-msg">' + html + '</div>';
    }
    function scopeLabel() {
        return _rptState.folderId ? ((expFolders.find(f => f.id === _rptState.folderId) || {}).name || 'Folder') : 'All folders';
    }
    function selectHtml(id, options, value) {
        return '<select id="' + id + '" class="rptb-sel">' + options.map(([v, l]) =>
            '<option value="' + esc(v) + '"' + (String(v) === String(value) ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
    }
    function pickerHtml(period, year) {
        if (period === 'daily') {
            return '<button type="button" class="rptb-arrow" data-day="-1" aria-label="Previous day">‹</button>' +
                '<input type="date" id="rptbDate" class="rptb-date" value="' + esc(S.daily) + '">' +
                '<button type="button" class="rptb-arrow" data-day="1" aria-label="Next day">›</button>' +
                '<button type="button" class="rptb-today' + (S.daily === todayKey() ? ' is-on' : '') + '" data-today="1">Today</button>';
        }
        if (period === 'weekly') {
            const fmt = d => MON3[d.getMonth()] + ' ' + d.getDate();
            return selectHtml('rptbPick', weeksOf(year).map(w => [w.num, 'Wk ' + w.num + ' · ' + fmt(w.start) + ' – ' + fmt(w.end)]), S.week);
        }
        if (period === 'monthly') return selectHtml('rptbPick', MONTHS.map((m, i) => [i, m + ' ' + year]), S.month);
        if (period === 'quarterly') return selectHtml('rptbPick', [0, 1, 2, 3].map(i => [i, 'Q' + (i + 1) + ' · ' + MON3[i * 3] + ' – ' + MON3[i * 3 + 2] + ' ' + year]), S.quarter);
        if (period === 'semi') return selectHtml('rptbPick', [[0, 'H1 · Jan – Jun ' + year], [1, 'H2 · Jul – Dec ' + year]], S.half);
        return selectHtml('rptbPick', [['year', 'Year ' + year], ['all', 'All time']], S.allTime ? 'all' : 'year');
    }
    function sectionsFor(which) { return which === 'all' ? ['materials', 'labor', 'overhead'] : [which]; }
    function sectionsHtml(data, which, ctx) {
        const parts = [];
        if (which === 'all') parts.push(overviewHtml(data, ctx));
        sectionsFor(which).forEach(k => parts.push({ materials: materialsHtml, labor: laborHtml, overhead: overheadHtml }[k](data, ctx)));
        return parts.join('');
    }

    function render() {
        const root = $('rptbRoot');
        if (!root) return;
        if (!_pcIsOwner()) { message('Reports show money, so they are for the main owner only.'); return; }
        if (_rptState.noFigures) return;                 // the loading / error message is already shown
        if (ensureContracts(render)) { message('<span class="rpt-spinner"></span> Loading report data…'); return; }
        const period = _rptState.period, year = Number(_rptState.year);
        const yearWrap = $('rptYearSel') && $('rptYearSel').closest('.rpt-year-wrap');
        if (yearWrap) yearWrap.style.display = period === 'daily' ? 'none' : '';
        const win = windowFor(period, year);
        const all = collect();
        const data = breakdown(within(all, win), contracts);
        const ctx = { subtitle: win.label + ' · ' + scopeLabel() + '. Project Control, from the live database, as of ' +
            nowDate().toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) + '.' };
        lastRendered = { data, ctx, win, section: S.section };
        root.innerHTML =
            '<div class="rptb-toolbar"><div class="rptb-picker">' + pickerHtml(period, year) + '</div>' +
              '<div class="rptb-seg" role="tablist" aria-label="Section">' + [['all', 'All'], ['materials', 'Materials'], ['labor', 'Labor'], ['overhead', 'Overhead']].map(([k, l]) =>
                '<button type="button" role="tab" class="rptb-seg-btn' + (S.section === k ? ' is-on' : '') + '" aria-selected="' + (S.section === k) + '" data-sec="' + k + '">' +
                (COLORS[k] ? '<i style="background:' + COLORS[k] + '"></i>' : '') + l + '</button>').join('') + '</div>' +
              '<div class="rptb-actions"><button type="button" class="rptb-btn" data-refresh="1">Refresh</button>' +
              '<button type="button" class="rptb-btn rptb-btn--primary" data-export="1">Export PDF</button></div></div>' +
            sectionsHtml(data, S.section, ctx);
    }

    function wire() {
        const root = $('rptbRoot');
        if (!root || root.dataset.wired) return;
        root.dataset.wired = '1';
        root.addEventListener('click', e => {
            const t = e.target.closest('button');
            if (!t || !root.contains(t)) return;
            if (t.dataset.sec) { S.section = t.dataset.sec; render(); }
            else if (t.dataset.day) {
                const d = parseDate(S.daily) || nowDate();
                S.daily = dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + Number(t.dataset.day))); S.dailyAuto = false; render();
            }
            else if (t.dataset.today) { S.dailyAuto = true; S.daily = todayKey(); render(); }
            else if (t.dataset.refresh) { contracts = null; if (typeof _rptLoadFresh === 'function') _rptLoadFresh(); }
            else if (t.dataset.export) exportPdf();
        });
        root.addEventListener('change', e => {
            const t = e.target;
            if (t.id === 'rptbDate') { if (t.value) { S.daily = t.value; S.dailyAuto = false; render(); } }
            else if (t.id === 'rptbPick') {
                const p = _rptState.period;
                if (p === 'annual') S.allTime = t.value === 'all';
                else if (p === 'weekly') S.week = +t.value;
                else if (p === 'monthly') S.month = +t.value;
                else if (p === 'quarterly') S.quarter = +t.value;
                else if (p === 'semi') S.half = +t.value;
                render();
            }
        });
    }

    // ── PDF: downloads exactly what is selected ────────────────
    // The page is drawn off-screen at A4 width and saved straight to a file by
    // html2pdf.js (off the CDN on first press, like the Acknowledgement Receipt),
    // so no print window, browser header or footer is involved.
    const HTML2PDF_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
    let exporting = false;
    function loadHtml2Pdf() {
        if (window.html2pdf) return Promise.resolve();
        return new Promise((ok, no) => {
            const el = document.createElement('script');
            el.src = HTML2PDF_SRC; el.onload = ok; el.onerror = () => no(new Error('html2pdf did not load'));
            document.head.appendChild(el);
        });
    }
    function sheetCss() {
        try {
            const sheet = Array.from(document.styleSheets).find(x => /reports-breakdown\.css/.test(x.href || ''));
            return sheet ? Array.from(sheet.cssRules).map(r => r.cssText).join('\n') : '';
        } catch (e) { return ''; }
    }
    function exportPdf() {
        if (exporting) return;
        if (typeof _rptFiguresReady === 'function' && !_rptFiguresReady()) return;
        if (!lastRendered) { showExpNotif('Nothing to export yet.', 'error'); return; }
        const { data, ctx, win, section } = lastRendered;
        const names = { all: 'Materials, Labor and Overhead', materials: 'Materials', labor: 'Labor', overhead: 'Overhead' };
        const fileName = (names[section] + ' Report - ' + win.label + ' - ' + scopeLabel()).replace(/[\\/:*?"<>|]+/g, '-') + '.pdf';
        const printedAt = nowDate().toLocaleString('en-PH', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
        const header = typeof window.dacsPrintHeader === 'function' ? window.dacsPrintHeader(esc(names[section] + ' Report'), 'Printed: ' + esc(printedAt)) : '';
        // html2pdf clones what it is given, so the sheet itself must not be positioned off-screen:
        // the off-screen wrapper hides it from the person, the sheet inside is an ordinary block.
        const host = document.createElement('div');
        host.setAttribute('aria-hidden', 'true');
        host.style.cssText = 'position:fixed;left:-10000px;top:0;pointer-events:none';
        const sheet = document.createElement('div');
        // 718px = the 190mm between 10mm margins on A4, so the sheet is not rescaled.
        sheet.style.cssText = 'width:718px;background:#fff;font-family:"IBM Plex Sans",Arial,sans-serif;color:#1d1d1f';
        sheet.innerHTML = '<style>' + sheetCss() + '</style>' + header + '<div class="rptb rptb-print">' + sectionsHtml(data, section, ctx) + '</div>';
        host.appendChild(sheet);
        document.body.appendChild(host);
        exporting = true;
        showExpNotif('Preparing your PDF…', 'success');
        loadHtml2Pdf().then(() => window.html2pdf().set({
            margin: [12, 10, 12, 10],
            filename: fileName,
            image: { type: 'jpeg', quality: 0.98 },
            // scrollX/Y 0: otherwise the picture is shifted down by however far the page is scrolled.
            html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
            pagebreak: { mode: ['css', 'legacy'], before: ['.rptb-sec[data-sec="labor"]', '.rptb-sec[data-sec="overhead"]'],
                avoid: ['.rptb-row', '.rptb-kpi', '.rptb-table tr', '.rptb-card h3', '.rptb-card-sub', '.rptb-legend'] }
        }).from(sheet).save())
            .catch(err => {
                console.error('Reports PDF failed', err);
                showExpNotif('The PDF could not be made. Check the internet connection and try again.', 'error');
            })
            .then(() => { exporting = false; host.remove(); });
    }

    root.rptbRender = function () { wire(); render(); };
    root.rptbMessage = message;
    root.rptbExportPdf = exportPdf;
    console.log('✅ Reports breakdown module loaded');
})(typeof window !== 'undefined' ? window : globalThis);