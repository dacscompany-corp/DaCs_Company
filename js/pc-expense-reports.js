// ════════════════════════════════════════════════════════════
// PROJECT CONTROL → REPORTS — Materials · Labor · Overhead
// ════════════════════════════════════════════════════════════
// Bar-graph reports following the owner's three sample PDFs of 26 Nov 2026
// (materials / labor / overhead): summary cards, horizontal bars high to low,
// tables and a footnote. One section at a time, for one chosen period (Daily …
// Annual, or All Time) and one project or all. Project Control data only.
//
// Display only: it reads expenses, payroll, labor contracts and overhead, and
// writes nothing. Money rules are the app's own: indirect payroll is Overhead,
// never Labor (_rptIsOverheadPay); company overhead is never charged to a job;
// cover rows count like any other cost.
//
// The top half is pure (no DOM, no globals) and tested by
// tests/pc-expense-reports.test.js; the bottom half is the screen and the PDF.
(function (root) {
    'use strict';

    // ── Grouping rules ──────────────────────────────────────
    // [group, pattern]. First match wins, so ORDER MATTERS.
    const DELIVERY_RULES = [
        ['Pull-out & Hauling', /pull(ed|ing)?[\s-]*out|haul|hualing/i],
        ['Toll & Parking (RFID, Autosweep)', /\brfid\b|autosweep|\btoll|\bparking\b|\bnlex\b/i],
        ['Transport (Grab, Transpo, InDrive)', /transpo|\bgrab\b|in[\s-]?drive|joy[\s-]?ride/i],
        ['Delivery', /deliver|lalamove/i],
    ];
    const DELIVERY_GROUP = 'Delivery, Transport & Toll';

    // Money that is not a material at all, saved in Materials.
    const NOT_MATERIAL = /penalty|cash advance|^\W*(\d+%\s*)?down\s?payment\W*$|allowance|\btapal\b(?! na)|t-?shirt|credit card|^\W*(prado|sulit|barlin|de leon|j\.? apo)( res(idence)?)?\W*$/i;

    // The typed category, when it names a type of work.
    const CATEGORY_WORKS = [
        ['Ceiling & Drywall', /ceiling|dry\s?wall/i],
        ['Carpentry & Cabinet Works', /carpent|cabinet/i],
        ['Tiles, Flooring & Masonry', /\btil(e|es|ing)\b|floor|mason/i],
        ['Electrical & Lighting', /electric|lighting/i],
        ['Painting & Finishes', /paint/i],
        ['Stone, Granite & Countertop', /stone|granite|countertop/i],
        ['Glass, Mirror & Aluminum', /glass|alumin|mirror/i],
        ['Plumbing & Bathroom Fixtures', /plumb/i],
        ['Waterproofing', /water\s?proof/i],
        ['Demolition', /demoli/i],
        ['Upholstery', /upholst/i],
        ['Stainless, Metal & Roofing', /stainless|metal|roof|weld/i],
        ['Scaffolding & Safety', /scaffold|safety/i],
    ];

    // Otherwise the item name decides.
    const ITEM_NAMES = [
        ['Upholstery', /upholst/i],
        ['Waterproofing', /water\s?proof/i],
        ['Demolition', /demoli/i],
        ['Scaffolding & Safety', /scaffold|safety|face\s?mask|gloves|harness|helmet/i],
        ['Stone, Granite & Countertop', /granite|\bstone\b|titanium gold|solid surface|countertop|quartz|marble/i],
        ['Ceiling & Drywall', /ceiling(?! profile)|dry\s?wall|gypsum|metal furring|skim\s?coat/i],
        ['Electrical & Lighting', /electric|light|\blamp|\bled\b|\bwires?\b|wiring|switch|outlet|grounding|\bbulb|exhaust fan|\blan\b|omni|breaker|utility box|alpha\s?lux/i],
        ['Plumbing & Bathroom Fixtures', /plumb|shower set|shower fixture|t\s?&\s?b|bidet|towel rack|water closet|kitchen fixture|angle valve|flexible hose|faucet|lavatory/i],
        ['Glass, Mirror & Aluminum', /glass(?! tile)|mirror|salamin|alumin|shower enclosure|river\s?side/i],
        ['Tiles, Flooring & Masonry', /\btil(e|es|ing)\b|floor|\bspc\b|masonry|cement|adhesive and cement|redifix|buildrite/i],
        ['Painting & Finishes', /paint|primer|thinner|lacquer|fortress|colou?r\b|texturia|plexibond|\brugs?\b|basahan/i],
        ['Stainless, Metal & Roofing', /stainless|metal|roof|steel|\bgi\b|weld/i],
        ['Hardware, Tools & Consumables', /hardware|screw|\bbolt|rivet|blade|\btools?\b|ladder|\btape\b|sako|sack|\bmop\b|garbage|vacuum|consumable|handle|\block\b|knob|hanging rod|mechanism|rugby|contact cement|nail/i],
        ['Carpentry & Cabinet Works', /board|carpent|cabinet|laminat|ply\s?wood|palwood|edge\s?(band|bond)|edging|\bdoor|sliding|sash|felson|unica|unisia|moderno|panel|flut|accent|interior film|\bcnc\b|relamin|\bmica\b|wood/i],
    ];

    const OVERHEAD_GROUPS = [
        ['Business Loan', /\bloan\b/i],
        ['Site Supervision', /supervis|coordinator|foreman/i],
        ['IT Staff', /\bit staff\b|^\s*it\b(?!r)/i],
        ['Procurement Staff / Fee', /procurement/i],
        ['Training & Seminars', /training|seminar/i],
        ['Sponsorship', /sponsor/i],
        ['Abono (money advanced)', /\babono\b/i],
        ['Taxes, Permits & Licenses', /\bbir\b|\bitr\b|\btax|licens|permit|\bpcab\b|approval/i],
        ['Rent & Accommodation', /\brent|accommodation|lodging|boarding/i],
        ['Delivery (incl. pull-out & hauling)', /deliver|lalamove|pull[\s-]*out|haul|hualing/i],
        ['RFID / Autosweep / Toll / Parking', /\brfid\b|autosweep|\btoll|\bparking\b|\bnlex\b/i],
        ['Gas & Vehicle', /gasoline|gas expense|car (wash(?!\s*&)|maint)|\bshell\b|diesel|\bfuel\b/i],
        ['Utilities, Internet & Phone Load', /electricity|electrical utility|water (and|bill|expense)|internet|\bload\b(?! allowance)|globe|utility|postpaid/i],
        ['Food & Snacks', /food (token|bill)|bihon|grab food|meryenda|merienda|snack|pizza/i],
        ['Allowance', /allowance|incentive/i],
        ['Transportation', /transpo|\bgrab\b|joy[\s-]?ride|in[\s-]?drive|site visit/i],
        ['Services & Fees', /smoke detector|\bcnc\b|duplicate key|service fee|relocation/i],
        ['Office & Admin', /s pen|\bai tool|a3 paper|encoding|paper|printing|office|software|sketch/i],
        ['Labor recorded as overhead - check', /helper|labor|labour|worker|safety offic|mobilization/i],
        ['Tools & Site Supplies', /welding|\btools?\b|sako|face mask|accessories|ladder/i],
        ['Materials recorded as overhead - check', /material|carpentry|rugby|laminat|paint/i],
    ];

    // Overhead per project: the six keywords the owner named; the rest is gray.
    const OVERHEAD_KEYS = [
        ['Site Supervision', 'Site Supervision', '#1aaf7a'],
        ['IT Staff', 'IT Staff', '#eca100'],
        ['Procurement Staff', 'Procurement Staff / Fee', '#e87ba4'],
        ['Allowance', 'Allowance', '#0a8a0a'],
        ['Delivery', 'Delivery (incl. pull-out & hauling)', '#6250d6'],
        ['RFID / Autosweep / Toll', 'RFID / Autosweep / Toll / Parking', '#e34a4a'],
    ];
    const OTHER_OVERHEAD = ['All other overhead', null, '#c3c2b7'];

    const DELIVERY_COLORS = {
        'Delivery': '#1aaf7a', 'Pull-out & Hauling': '#eca100',
        'Transport (Grab, Transpo, InDrive)': '#e87ba4', 'Toll & Parking (RFID, Autosweep)': '#0a8a0a',
    };

    // One bar colour per section, so they are never mistaken for each other.
    const SECTIONS = {
        materials: { name: 'Materials', color: '#2a78d6' },
        labor:     { name: 'Labor',     color: '#eb6834' },
        overhead:  { name: 'Overhead',  color: '#1aaf7a' },
    };
    const OUTSOURCE_COLOR = '#eca100';

    // Labor: works first (cabinet before carpentry: "CABINET WORKS" carries the
    // trade "Carpenter"), then positions that name no works.
    const WORKS = [
        ['Cabinet Works', /cabinet/i],
        ['Carpentry Works', /carpent/i],
        ['Signage & Vinyl Sticker', /signage|sticker|vinyl/i],
        ['Electrical Works', /electric|^ele$/i],
        ['Ceiling & Drywall', /ceiling|dry\s?wall/i],
        ['Painting Works', /paint/i],
        ['Civil Works', /civil/i],
        ['Glass & Aluminum Works', /glass|alumin|^gl$/i],
        ['Upholstery', /upholst/i],
        ['Stainless & Metal Works', /stainless|metal|weld/i],
        ['Tiling Works', /\btil(e|es|ing)\b|floor/i],
        ['Scaffolding Erection', /scaffold/i],
        ['Demolition Works', /demoli/i],
        ['Stone & Granite Works', /stone|granite/i],
        ['Wallpaper', /wall\s?paper/i],
        ['Pull-out Works', /pull[\s-]*out/i],
        ['Plumbing Works', /plumb/i],
    ];
    const POSITIONS = [
        ['Team Lead', /team\s?lead/i],
        ['Foreman', /foreman/i],
        ['Supervisor', /supervisor/i],
        ['Safety Officer', /safety/i],
        ['Helper', /helper/i],
        ['General Works (no job name)', /general works/i],
        ['General Labor', /general labor|labor cost/i],
        ['General Worker', /^(general )?workers?$/i],
    ];

    const firstMatch = (rules, text) => {
        const hit = rules.find(r => r[1].test(text));
        return hit ? hit[0] : null;
    };
    const clean = v => String(v == null ? '' : v).trim().replace(/\s+/g, ' ');

    function deliveryType(name) { return firstMatch(DELIVERY_RULES, clean(name)); }

    function materialGroup(category, name) {
        const item = clean(name), cat = clean(category);
        if (deliveryType(item)) return DELIVERY_GROUP;
        if (NOT_MATERIAL.test(item)) return 'Not materials - please check';
        // "Worker (Arturo Quines)" or a payment method names no work.
        return firstMatch(CATEGORY_WORKS, cat) || firstMatch(ITEM_NAMES, item)
            || firstMatch(ITEM_NAMES, cat) || 'Other / name not clear';
    }

    // The typed category first, then the name and notes.
    function overheadGroup(category, description) {
        return firstMatch(OVERHEAD_GROUPS, clean(category))
            || firstMatch(OVERHEAD_GROUPS, clean(description)) || 'Other / not clear';
    }

    // The linked contract's job / scope; without one, the role typed on the payment.
    function laborJob(row, contract) {
        const texts = contract ? [clean(contract.scope), clean(contract.trade)] : [clean(row.role)];
        for (const text of texts) {
            if (!text) continue;
            const works = firstMatch(WORKS, text);
            if (works) return { label: works, kind: 'works' };
            const position = firstMatch(POSITIONS, text);
            if (position) return { label: position, kind: 'position' };
        }
        if (row.laborType === 'liability') return { label: 'Statutory contributions', kind: 'position' };
        // A job this list does not know keeps its own name, as its own bar.
        const own = texts.find(t => t && !/^(n\/?a|downpayment|-+)$/i.test(t));
        return own ? { label: own, kind: 'works' } : { label: 'Not stated', kind: 'position' };
    }

    // ── Periods ─────────────────────────────────────────────
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'];
    const MON = MONTHS.map(m => m.slice(0, 3));
    const PERIODS = [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['quarterly', 'Quarterly'],
        ['semi', 'Semi-Annual'], ['annual', 'Annual'], ['all', 'All Time']];

    const pad = n => String(n).padStart(2, '0');
    // Local parts — never toISOString (PH is UTC+8).
    const dayKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
    const shortDate = d => d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear();

    // The calendar day a saved value stands for, or '' when it names none.
    function rowDay(value) {
        if (!value) return '';
        if (typeof value === 'string') {
            const plain = /^(\d{4}-\d{2}-\d{2})($|[T ](?!.*(Z|[+-]\d{2}:?\d{2})$))/.exec(value);
            if (plain) return plain[1];
        }
        const d = value.toDate ? value.toDate() : new Date(value);
        return isNaN(d) ? '' : dayKey(d);
    }

    // { start, end (exclusive), label } for the period holding the chosen day.
    function periodWindow(period, key) {
        if (period === 'all') return { start: null, end: null, label: 'All time' };
        const d = fromKey(key), y = d.getFullYear(), m = d.getMonth();
        let start, end, label;
        if (period === 'daily') {
            start = d; end = new Date(y, m, d.getDate() + 1); label = shortDate(d);
        } else if (period === 'weekly') {                       // Monday to Sunday
            start = new Date(y, m, d.getDate() - ((d.getDay() + 6) % 7));
            end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
            label = 'Week of ' + shortDate(start) + ' – ' + shortDate(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1));
        } else if (period === 'monthly') {
            start = new Date(y, m, 1); end = new Date(y, m + 1, 1); label = MONTHS[m] + ' ' + y;
        } else if (period === 'quarterly') {
            const q = Math.floor(m / 3);
            start = new Date(y, q * 3, 1); end = new Date(y, q * 3 + 3, 1);
            label = 'Q' + (q + 1) + ' ' + y + ' (' + MON[q * 3] + ' – ' + MON[q * 3 + 2] + ')';
        } else if (period === 'semi') {
            const h = m < 6 ? 0 : 1;
            start = new Date(y, h * 6, 1); end = new Date(y, h * 6 + 6, 1);
            label = 'H' + (h + 1) + ' ' + y + ' (' + MON[h * 6] + ' – ' + MON[h * 6 + 5] + ')';
        } else {
            start = new Date(y, 0, 1); end = new Date(y + 1, 0, 1); label = 'Year ' + y;
        }
        return { start: dayKey(start), end: dayKey(end), label };
    }

    // ── Rows in scope ───────────────────────────────────────
    function folderTree(folders, folderId) {
        const ids = new Set(folderId ? [folderId] : folders.map(f => f.id));
        let added = true;
        while (added) {
            added = false;
            folders.forEach(f => { if (ids.has(f.parentFolderId) && !ids.has(f.id)) { ids.add(f.id); added = true; } });
        }
        return ids;
    }

    // data: { folders, periods (billing periods), expenses, payroll, contracts, overhead }
    // Returns normalised entries of every date: { day, amount, folderId, project, … }.
    function entries(data, folderId, isOverheadPay) {
        const scope = folderTree(data.folders, folderId);
        const folderName = new Map(data.folders.map(f => [f.id, f.name]));
        const billing = new Map(data.periods.map(p => [p.id, p]));
        const contracts = new Map((data.contracts || []).map(c => [c.id, c]));
        // A row with no date of its own falls in its billing period's month.
        const periodDay = p => {
            const m = p ? MONTHS.indexOf(p.month) : -1;
            return m >= 0 && Number(p.year) ? Number(p.year) + '-' + pad(m + 1) + '-01' : '';
        };
        const at = (folder, day, amount) => ({ day, amount: Number(amount) || 0, folderId: folder,
            project: folderName.get(folder) || 'Unnamed project' });
        const out = { materials: [], labor: [], overhead: [], scope };

        data.expenses.forEach(e => {
            const p = billing.get(e.projectId);
            // A purchase with no billing period (0096) is tied to its project.
            const folder = p ? p.folderId : (!e.projectId ? e.folderId : null);
            if (!folder || !scope.has(folder)) return;
            out.materials.push({ ...at(folder, rowDay(e.dateTime) || periodDay(p), e.amount),
                group: materialGroup(e.category, e.expenseName), delivery: deliveryType(e.expenseName) });
        });

        data.payroll.forEach(r => {
            const p = billing.get(r.projectId);
            if (!p || !scope.has(p.folderId)) return;
            const base = at(p.folderId, rowDay(r.paymentDate) || periodDay(p), r.totalSalary);
            if (isOverheadPay(r)) {
                out.overhead.push({ ...base, fromPayroll: true,
                    group: overheadGroup(r.role, [r.workerName, r.notes].filter(Boolean).join(' ')) });
                return;
            }
            const contract = contracts.get(r.contractId);
            const job = laborJob(r, contract);
            out.labor.push({ ...base, group: job.label, jobKind: job.kind,
                outsource: !!contract && contract.category === 'outsource',
                worker: clean(String(r.workerName || '').replace(/\s*\([^)]*\)/g, '')) || 'No name' });
        });

        (data.overhead || []).forEach(e => {
            if (e.deletedAt || e.scope === 'company' || !scope.has(e.folderId)) return;
            out.overhead.push({ ...at(e.folderId, rowDay(e.date || e.dateTime), e.amount), fromPayroll: false,
                group: overheadGroup(e.category, [e.expenseName, e.description].filter(Boolean).join(' ')) });
        });
        return out;
    }

    const inWindow = (w, row) => !w.start || (!!row.day && row.day >= w.start && row.day < w.end);

    // ── Totals ──────────────────────────────────────────────
    // Added in centavos, so a long list never drifts.
    const sum = rows => rows.reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100;

    // [{ key, total, count, rows }] high to low.
    function groupBy(rows, key) {
        const map = new Map();
        rows.forEach(r => {
            const k = key(r);
            if (!map.has(k)) map.set(k, []);
            map.get(k).push(r);
        });
        return Array.from(map, ([k, list]) => ({ key: k, rows: list, count: list.length, total: sum(list) }))
            .sort((a, b) => b.total - a.total || String(a.key).localeCompare(String(b.key)));
    }

    // ── HTML (shared by the screen and the PDF) ─────────────
    const esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const peso = n => (n < 0 ? '−' : '') + '₱' + Math.abs(Number(n) || 0)
        .toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const shortPeso = n => '₱' + (n >= 1e6 ? +(n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? +(n / 1e3).toFixed(2) + 'K' : +n.toFixed(2));
    const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

    function axis(max) {
        if (!(max > 0)) return { top: 1, ticks: [0] };
        const raw = max / 5, mag = Math.pow(10, Math.floor(Math.log10(raw)));
        const step = [1, 2, 2.5, 5, 10].map(s => s * mag).find(s => s >= raw);
        const n = Math.ceil(max / step - 1e-9);
        return { top: step * n, ticks: Array.from({ length: n + 1 }, (_, i) => i * step) };
    }

    // series: [[name, colour]]; rows: [{ label, values: [per series] }], drawn as given.
    function barChart(series, rows) {
        const totals = rows.map(r => r.values.reduce((s, v) => s + v, 0));
        const { top, ticks } = axis(Math.max(0, ...totals));
        const pct = v => Math.max(0, v) / top * 100;
        const legend = series.length > 1 ? '<div class="pcx-legend">' + series.map(s =>
            '<span><i style="background:' + s[1] + '"></i>' + esc(s[0]) + '</span>').join('') + '</div>' : '';
        const grid = ticks.map(t => '<u style="left:' + pct(t) + '%"></u>').join('');
        return legend + '<div class="pcx-chart"><div class="pcx-row pcx-axis"><div></div><div class="pcx-plot">'
            + ticks.map(t => '<span style="left:' + pct(t) + '%">' + shortPeso(t) + '</span>').join('') + '</div></div>'
            + rows.map((r, i) => {
                const drawn = r.values.reduce((s, v) => s + Math.max(0, v), 0);
                const tip = series.length > 1 ? series.map((s, j) => r.values[j] ? s[0] + ': ' + peso(r.values[j]) : '')
                    .filter(Boolean).join(' · ') : peso(totals[i]);
                return '<div class="pcx-row" title="' + esc(r.label + ' — ' + tip) + '"><div class="pcx-label">' + esc(r.label) + '</div>'
                    + '<div class="pcx-plot">' + grid + '<div class="pcx-bar" style="width:' + pct(drawn) + '%">'
                    + r.values.map((v, j) => v > 0 ? '<b style="flex:' + v + ' 1 0;background:' + series[j][1] + '"></b>' : '').join('')
                    + '</div><em style="left:' + pct(drawn) + '%">' + peso(totals[i]) + '</em></div></div>';
            }).join('') + '</div>';
    }

    // head: [[title, 'num'?]]; rows: [{ cells: [html], cls? }]
    function table(head, rows) {
        const cls = i => head[i] && head[i][1] ? ' class="' + head[i][1] + '"' : '';
        return '<div class="pcx-scroll"><table class="pcx-table"><thead><tr>'
            + head.map((h, i) => '<th' + cls(i) + '>' + esc(h[0]) + '</th>').join('') + '</tr></thead><tbody>'
            + rows.map(r => '<tr' + (r.cls ? ' class="' + r.cls + '"' : '') + '>'
                + r.cells.map((c, i) => '<td' + cls(i) + '>' + c + '</td>').join('') + '</tr>').join('')
            + '</tbody></table></div>';
    }

    const card = (label, value, sub) => '<div class="pcx-card"><span>' + esc(label) + '</span><strong>' + esc(value)
        + '</strong><small>' + esc(sub || '') + '</small></div>';
    const heading = (title, text) => '<h3>' + esc(title) + '</h3>' + (text ? '<p class="pcx-sub">' + esc(text) + '</p>' : '');
    const block = html => '<section class="pcx-block">' + html + '</section>';
    const swatch = (name, color) => '<i class="pcx-sw" style="background:' + color + '"></i>' + esc(name);
    const stack = list => list.map(x => esc(x.key) + ' <span class="pcx-dim">' + peso(x.total) + '</span>').join('<br>');

    // Projects in scope that have nothing recorded.
    const missing = (ctx, rows) => {
        const seen = new Set(rows.map(r => r.folderId));
        return ctx.folders.filter(f => ctx.scope.has(f.id) && !seen.has(f.id)).map(f => f.name);
    };
    const missingNote = (ctx, rows, what) => {
        const names = missing(ctx, rows);
        return names.length ? '<p class="pcx-note">No ' + what + ' recorded: ' + esc(names.join(', ')) + '.</p>' : '';
    };

    const perProjectTable = (rows, byProject, topTitle, countTitle) => table(
        [['Project'], [topTitle], [countTitle, 'num'], ['Total', 'num']],
        byProject.map(p => ({ cells: [esc(p.key), stack(groupBy(p.rows, r => r.group).slice(0, 3)), p.count,
            '<strong>' + peso(p.total) + '</strong>'] }))
            .concat([{ cls: 'pcx-total', cells: ['Total', '', rows.length, peso(sum(rows))] }]));

    function materialsHtml(rows, ctx) {
        const color = SECTIONS.materials.color;
        const groups = groupBy(rows, r => r.group), projects = groupBy(rows, r => r.project);
        const delivery = rows.filter(r => r.delivery);
        const types = Object.keys(DELIVERY_COLORS);   // the order of the sample PDF
        const byType = types.map(t => ({ type: t, rows: delivery.filter(r => r.delivery === t) }));
        let html = '<div class="pcx-cards">'
            + card('Total materials', peso(sum(rows)), plural(rows.length, 'entry', 'entries') + ' · ' + plural(groups.length, 'category', 'categories'))
            + card('Biggest category', groups[0].key, peso(groups[0].total))
            + card('Biggest project', projects[0].key, peso(projects[0].total))
            + card('Delivery saved in Materials', peso(sum(delivery)), plural(delivery.length, 'entry', 'entries') + ' (delivery, pull-out, transpo, toll)')
            + '</div>';
        html += block(heading('Materials per category, high to low',
            'Your category is used when it names a type of work; otherwise the item name decides. Delivery, transport and toll are always pulled out by item name.')
            + barChart([['Materials', color]], groups.map(g => ({ label: g.key, values: [g.total] }))));
        html += block(heading('Materials per project, high to low')
            + barChart([['Materials', color]], projects.map(p => ({ label: p.key, values: [p.total] })))
            + perProjectTable(rows, projects, 'Biggest 3 categories', 'Entries')
            + missingNote(ctx, rows, 'materials'));
        if (delivery.length) {
            const per = groupBy(delivery, r => r.project);
            html += block(heading('Delivery saved inside Materials — per project',
                'Every materials entry whose item name says delivery / Lalamove, pull out / hauling, transpo / Grab / InDrive, or RFID / Autosweep / toll / parking. These count as Materials, not Overhead.')
                + barChart(types.map(t => [t, DELIVERY_COLORS[t]]), per.map(p => ({ label: p.key,
                    values: types.map(t => sum(p.rows.filter(r => r.delivery === t))) })))
                + table([['Type'], ['Entries', 'num'], ['Amount', 'num']],
                    byType.map(t => ({ cells: [swatch(t.type, DELIVERY_COLORS[t.type]), t.rows.length, peso(sum(t.rows))] }))
                        .concat([{ cls: 'pcx-total', cells: ['Total', delivery.length, peso(sum(delivery))] }])));
        }
        html += '<p class="pcx-note">"Not materials - please check" holds penalties, cash advances, downpayments, allowance, "tapal" money, T-shirts, credit card and similar entries saved in Materials. "Other / name not clear" holds names that do not say what was bought.</p>';
        return html;
    }

    function laborHtml(rows, ctx) {
        const color = SECTIONS.labor.color;
        const works = rows.filter(r => r.jobKind === 'works'), positions = rows.filter(r => r.jobKind === 'position');
        const byWorks = groupBy(works, r => r.group), byPosition = groupBy(positions, r => r.group);
        const projects = groupBy(rows, r => r.project);
        const out = rows.filter(r => r.outsource);
        const total = sum(rows);
        const bars = list => barChart([['Labor', color]], list.map(g => ({ label: g.key, values: [g.total] })));
        let html = '<div class="pcx-cards">'
            + card('Total labor', peso(total), plural(rows.length, 'payment', 'payments') + ' · ' + byWorks.length + ' works · ' + plural(byPosition.length, 'position', 'positions'))
            + card('Paid per works', peso(sum(works)), total > 0 ? (sum(works) / total * 100).toFixed(1) + '% of labor' : '')
            + card('Paid per position', peso(sum(positions)), 'no works stated')
            + card('Out Source', peso(sum(out)), 'own workers ' + peso(sum(rows.filter(r => !r.outsource))))
            + '</div>';
        if (byWorks.length) html += block(heading('Paid per works, high to low',
            'Works come from the linked labor contract\'s job / scope; without a contract, from the role typed on the payment.') + bars(byWorks));
        if (byPosition.length) html += block(heading('Paid per position (no works stated), high to low',
            'Payments saved as a position — Team Lead, Foreman, Supervisor, General Worker and the rest — do not say which works they were for.') + bars(byPosition));
        html += block(heading('Labor per project — own workers vs Out Source', 'Out Source = payments on a contract marked Outsource.')
            + barChart([['Own workers', color], ['Out Source', OUTSOURCE_COLOR]], projects.map(p => ({ label: p.key,
                values: [sum(p.rows.filter(r => !r.outsource)), sum(p.rows.filter(r => r.outsource))] })))
            + perProjectTable(rows, projects, 'Biggest 3 scopes / jobs', 'Payments')
            + missingNote(ctx, rows, 'labor'));

        let number = 0;
        const tableRows = [];
        [['Works', byWorks, works], ['Positions (no works stated)', byPosition, positions]].forEach(([title, list, all]) => {
            if (!list.length) return;
            tableRows.push({ cls: 'pcx-group', cells: ['', title, '', '', peso(sum(all))] });
            list.forEach(g => {
                const kinds = [g.rows.some(r => !r.outsource) ? 'Labor' : '', g.rows.some(r => r.outsource) ? 'Out Source' : ''];
                tableRows.push({ cells: [++number, '<strong>' + esc(g.key) + '</strong>', kinds.filter(Boolean).join(' + '),
                    stack(groupBy(g.rows, r => r.worker)), '<strong>' + peso(g.total) + '</strong>'] });
            });
        });
        tableRows.push({ cls: 'pcx-total', cells: ['', 'Total', '', '', peso(total)] });
        html += '<section>' + heading('Table — every works and position, with its workers')
            + table([['#'], ['Works / position'], ['Kind'], ['Workers (amount)'], ['Total', 'num']], tableRows) + '</section>';
        html += '<p class="pcx-note">Labor here = payroll that is not Indirect. Indirect payroll is counted as Overhead and is in that section. Workers are listed by the name typed on the payment.</p>';
        return html;
    }

    function overheadHtml(rows, ctx) {
        const color = SECTIONS.overhead.color;
        const groups = groupBy(rows, r => r.group), projects = groupBy(rows, r => r.project);
        const payroll = rows.filter(r => r.fromPayroll), expenses = rows.filter(r => !r.fromPayroll);
        const keys = OVERHEAD_KEYS.concat([OTHER_OVERHEAD]);
        const named = new Set(OVERHEAD_KEYS.map(k => k[1]));
        const ofKey = (list, k) => list.filter(r => k[1] ? r.group === k[1] : !named.has(r.group));
        let html = '<div class="pcx-cards">'
            + card('Total overhead', peso(sum(rows)), plural(rows.length, 'entry', 'entries') + ' · ' + plural(groups.length, 'group', 'groups'))
            + card('Overhead expenses', peso(sum(expenses)), plural(expenses.length, 'entry', 'entries'))
            + card('Indirect payroll', peso(sum(payroll)), plural(payroll.length, 'payment', 'payments'))
            + card('Biggest group', groups[0].key, peso(groups[0].total))
            + '</div>';
        html += block(heading('Overhead per group, high to low',
            'Each entry is grouped by a keyword in the category you typed (then its description).')
            + barChart([['Overhead', color]], groups.map(g => ({ label: g.key, values: [g.total] }))));
        html += block(heading('Overhead per project — your keywords',
            'The six keywords you named, each in its own color; everything else is gray "All other overhead".')
            + barChart(keys.map(k => [k[0], k[2]]), projects.map(p => ({ label: p.key, values: keys.map(k => sum(ofKey(p.rows, k))) })))
            + missingNote(ctx, rows, 'overhead')
            + table([['Keyword group'], ['Entries', 'num'], ['Amount', 'num']],
                keys.map(k => ({ cells: [swatch(k[0], k[2]), ofKey(rows, k).length, peso(sum(ofKey(rows, k)))] }))
                    .concat([{ cls: 'pcx-total', cells: ['Total overhead', rows.length, peso(sum(rows))] }])));
        html += '<p class="pcx-note">Overhead = project overhead expenses + payroll marked Indirect. Company overhead with no project is not included.</p>';
        return html;
    }

    const TITLES = {
        materials: ['Materials — by category and item', materialsHtml, 'materials'],
        labor:     ['Labor — by works and position', laborHtml, 'labor'],
        overhead:  ['Overhead — grouped by keyword', overheadHtml, 'overhead'],
    };

    // One section for one period. data as in entries(); returns { title, html, window, count }.
    function report(data, options) {
        const { section, period, date, folderId, isOverheadPay, asOf } = options;
        const all = entries(data, folderId, isOverheadPay);
        const w = periodWindow(period, date);
        const rows = all[section].filter(r => inWindow(w, r));
        const [title, body, what] = TITLES[section];
        const folder = data.folders.find(f => f.id === folderId);
        const projectLabel = folder ? folder.name : 'All Project Control projects';
        const sub = (period === 'all' ? 'All time' + (asOf ? ', up to ' + shortDate(fromKey(asOf)) : '')
            : PERIODS.find(p => p[0] === period)[1] + ' · ' + w.label)
            + ' · ' + projectLabel + ', from the live database.';
        const latest = all[section].reduce((m, r) => r.day > m ? r.day : m, '');
        const html = '<div class="pcx-report"><h2>' + esc(title) + '</h2><p class="pcx-sub">' + esc(sub) + '</p>'
            + (rows.length ? body(rows, { folders: data.folders, scope: all.scope })
                : '<div class="pcx-empty">No ' + what + ' recorded for ' + esc(period === 'all' ? 'this selection' : w.label) + '.</div>')
            + '</div>';
        return { title, html, window: w, count: rows.length, total: sum(rows), latest };
    }

    const CSS = [
        '.pcx-report{--pcx-line:#e3e2dc;color:#0b0b0b;font:13px/1.45 "Segoe UI",system-ui,sans-serif;background:#fcfcfb;border:1px solid #e7e6e2;border-radius:16px;padding:24px}',
        '.pcx-report h2,.pcx-report h3{font-family:"Segoe UI",system-ui,sans-serif;letter-spacing:0}',
        '.pcx-report h2{font-size:21px;font-weight:700;margin:0 0 2px;color:#0b0b0b}',
        '.pcx-report h3{font-size:15px;font-weight:700;margin:0 0 2px;color:#0b0b0b}',
        '.pcx-sub{color:#52514e;margin:0 0 12px}',
        '.pcx-note{color:#8a897f;font-size:11.5px;margin:10px 0 0}',
        '.pcx-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:14px 0 22px}',
        '.pcx-card{border:1px solid var(--pcx-line);border-radius:10px;background:#fff;padding:10px 12px;min-width:0}',
        '.pcx-card span,.pcx-card strong,.pcx-card small{display:block}',
        '.pcx-card span{color:#52514e;font-size:12px}.pcx-card strong{font-size:19px;margin:2px 0;overflow-wrap:anywhere}',
        '.pcx-card small{color:#8a897f;font-size:11px}',
        '.pcx-report section{margin-bottom:26px}',
        '.pcx-legend{display:flex;flex-wrap:wrap;gap:6px 16px;margin:0 0 10px;color:#52514e;font-size:12px}',
        '.pcx-legend i,.pcx-sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}',
        '.pcx-row{display:grid;grid-template-columns:minmax(110px,28%) 1fr;column-gap:8px;align-items:stretch;break-inside:avoid}',
        '.pcx-label{text-align:right;align-self:center;font-size:12px;padding:3px 0;overflow-wrap:anywhere}',
        '.pcx-plot{position:relative;margin-right:112px;min-height:24px}',
        '.pcx-plot u{position:absolute;top:0;bottom:0;border-left:1px solid var(--pcx-line)}',
        '.pcx-bar{position:absolute;left:0;top:50%;height:14px;margin-top:-7px;display:flex;gap:2px;border-radius:0 4px 4px 0;overflow:hidden}',
        '.pcx-bar b{display:block;min-width:1px}',
        '.pcx-plot em{position:absolute;top:50%;transform:translateY(-50%);margin-left:6px;font-style:normal;font-size:11px;color:#52514e;white-space:nowrap}',
        '.pcx-axis .pcx-plot{min-height:18px}.pcx-axis span{position:absolute;transform:translateX(-50%);font-size:10.5px;color:#8a897f;white-space:nowrap}',
        '.pcx-scroll{overflow-x:auto;margin-top:14px}',
        '.pcx-table{width:100%;border-collapse:collapse;font-size:12px}',
        '.pcx-table th{text-align:left;font-weight:600;color:#52514e;border-bottom:1px solid #bdbcb4;padding:5px 6px}',
        '.pcx-table td{border-bottom:1px solid var(--pcx-line);padding:5px 6px;vertical-align:top;text-align:left}',
        '.pcx-table .num{text-align:right;white-space:nowrap}',
        '.pcx-table tr{break-inside:avoid}',
        '.pcx-table .pcx-total td{font-weight:700}.pcx-table .pcx-group td{font-weight:700;background:#f0efea}',
        '.pcx-dim{color:#6f6e66}',
        '.pcx-empty{border:1px dashed var(--pcx-line);border-radius:10px;padding:32px;text-align:center;color:#6f6e66;margin-top:12px}',
        '@media (max-width:760px){.pcx-report{padding:14px}.pcx-cards{grid-template-columns:repeat(2,minmax(0,1fr))}.pcx-plot{margin-right:92px}.pcx-label{font-size:11px}}',
    ].join('\n');

    const pure = { PERIODS, SECTIONS, materialGroup, deliveryType, overheadGroup, laborJob, rowDay, dayKey,
        periodWindow, entries, report, barChart, axis,
        RULES: { DELIVERY_RULES, NOT_MATERIAL, CATEGORY_WORKS, ITEM_NAMES, OVERHEAD_GROUPS } };
    if (typeof module !== 'undefined' && module.exports) { module.exports = pure; return; }

    // ── Screen ──────────────────────────────────────────────
    const state = { section: 'materials', period: 'daily', date: '', followToday: true, folderId: '' };
    let live = null;        // { unsubs, rows: {…}, errors: Set, updatedAt }
    let timer = null, queued = null, generation = 0;

    const el = id => document.getElementById(id);
    const today = () => dayKey(new Date());
    const owner = () => typeof _pcIsOwner === 'function' && _pcIsOwner();

    const SOURCES = [
        ['expenses', () => ['poImageUrl', 'deliveryReceiptUrl', 'supplierInvoiceUrl', 'paymentReceiptUrl']],
        ['payroll', () => ['receiptImages']],
        ['laborContracts', () => ['agreementSignature', 'agreementSignatureImage', 'agreementTermsSnapshot']],
        ['overheadExpenses', () => ['receiptImages']],
    ];

    function subscribe() {
        unsubscribe();
        const run = ++generation;
        live = { unsubs: [], rows: {}, errors: new Set(), updatedAt: null };
        const uid = _uid();
        SOURCES.forEach(([name, heavy]) => {
            live.unsubs.push(db.collection(name).where('userId', '==', uid).omit(...heavy()).onSnapshot(snap => {
                if (run !== generation) return;
                live.rows[name] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                live.errors.delete(name);
                live.updatedAt = new Date();
                schedule();
            }, err => {
                if (run !== generation) return;
                console.error('Reports read ' + name + ':', err);
                live.errors.add(name);
                schedule();
            }));
        });
    }

    function unsubscribe() {
        generation++;
        if (live) live.unsubs.forEach(u => u());
        live = null;
    }

    function stop() {
        unsubscribe();
        if (timer) clearInterval(timer);
        timer = null;
    }

    const schedule = () => { clearTimeout(queued); queued = setTimeout(render, 60); };
    const ready = () => !!live && !live.errors.size && SOURCES.every(s => live.rows[s[0]]);

    const isOverheadPay = p => _rptIsOverheadPay(p);
    const data = () => ({ folders: expFolders, periods: expProjects, expenses: live.rows.expenses,
        payroll: live.rows.payroll, contracts: live.rows.laborContracts, overhead: live.rows.overheadExpenses });
    const current = () => report(data(), { section: state.section, period: state.period, date: state.date,
        folderId: state.folderId, isOverheadPay, asOf: today() });

    // The stock cost-move note the Reports tab has carried since WorkMate Stage 4.
    const costNote = () => state.section === 'materials' && typeof _pcLateCostMoveHtml === 'function'
        ? _pcLateCostMoveHtml(state.folderId) : '';

    function shell() {
        const host = el('expReportsView');
        if (!host || el('pcxRoot')) return;
        if (!el('pcxStyle')) {
            const style = document.createElement('style');
            style.id = 'pcxStyle';
            style.textContent = CSS + '\n' + [
                '.pcx-controls{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;padding:12px 18px}',
                '.pcx-controls label{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#52514e}',
                '.pcx-controls select,.pcx-controls input{padding:7px 10px;border:1px solid #e7e6e2;border-radius:10px;font:inherit;background:#faf9f7;color:#374151}',
                '.pcx-controls .rpt-export-btn{margin-left:auto}',
                '.pcx-controls .rpt-export-btn:disabled{opacity:.5;cursor:default}',
                '.pcx-live{font-size:11.5px;color:#8a897f}',
                '.pcx-link{border:0;background:none;color:#157a52;font:600 12px inherit;cursor:pointer;text-decoration:underline;padding:0}',
                '.pcx-sections .rpt-tab.active{box-shadow:inset 0 -3px 0 var(--pcx-color),0 1px 2px rgba(0,0,0,.1)!important}',
            ].join('\n');
            document.head.appendChild(style);
        }
        const tab = (attr, key, label, extra) => '<button type="button" class="rpt-tab" data-' + attr + '="' + key + '"' + (extra || '') + '>' + label + '</button>';
        host.innerHTML = '<div id="pcxRoot"><div class="rpt-header-card">'
            + '<div class="rpt-header-row2 pcx-sections"><span class="rpt-viewby">Section</span><div class="rpt-period-tabs">'
            + Object.keys(SECTIONS).map(k => tab('section', k, swatch(SECTIONS[k].name, SECTIONS[k].color), ' style="--pcx-color:' + SECTIONS[k].color + '"')).join('')
            + '</div></div><div class="rpt-header-rule"></div>'
            + '<div class="rpt-header-row2"><span class="rpt-viewby">View By</span><div class="rpt-period-tabs">'
            + PERIODS.map(p => tab('period', p[0], p[1])).join('') + '</div></div><div class="rpt-header-rule"></div>'
            + '<div class="pcx-controls"><label>Project <select id="pcxFolder"></select></label>'
            + '<label id="pcxDateWrap">Date <input type="date" id="pcxDate"></label>'
            + '<button type="button" class="pcx-link" id="pcxToday">Today</button>'
            + '<span class="pcx-live" id="pcxLive" aria-live="polite"></span>'
            + '<button type="button" class="rpt-export-btn" id="pcxExport"></button></div></div>'
            + '<div id="pcxBody"></div></div>';
        el('pcxRoot').addEventListener('click', e => {
            const b = e.target.closest('button');
            if (!b) return;
            if (b.dataset.section) state.section = b.dataset.section;
            else if (b.dataset.period) state.period = b.dataset.period;
            else if (b.id === 'pcxToday') { state.followToday = true; state.date = today(); }
            else if (b.dataset.latest) { state.followToday = false; state.date = b.dataset.latest; }
            else if (b.id === 'pcxExport') return exportPdf();
            else if (b.id === 'pcxRetry') subscribe();
            else return;
            render();
        });
        el('pcxFolder').addEventListener('change', e => { state.folderId = e.target.value; render(); });
        el('pcxDate').addEventListener('change', e => {
            // A cleared box goes back to today.
            state.followToday = !e.target.value || e.target.value === today();
            state.date = e.target.value || today();
            render();
        });
    }

    function render() {
        if (!el('pcxRoot')) return;
        const host = el('pcxRoot');
        host.querySelectorAll('[data-section]').forEach(b => b.classList.toggle('active', b.dataset.section === state.section));
        host.querySelectorAll('[data-period]').forEach(b => b.classList.toggle('active', b.dataset.period === state.period));

        if (state.folderId && !expFolders.some(f => f.id === state.folderId)) state.folderId = '';
        const options = '<option value="">All projects</option>' + expFolders.map(f =>
            '<option value="' + esc(f.id) + '">' + esc(f.name) + '</option>').join('');
        const select = el('pcxFolder');
        if (select.dataset.options !== options) { select.innerHTML = options; select.dataset.options = options; }
        select.value = state.folderId;
        if (el('pcxDate').value !== state.date) el('pcxDate').value = state.date;
        el('pcxDateWrap').style.display = el('pcxToday').style.display = state.period === 'all' ? 'none' : '';

        const button = el('pcxExport');
        button.textContent = 'Export ' + SECTIONS[state.section].name + ' to PDF';
        button.disabled = !owner() || !ready();
        const body = el('pcxBody');
        el('pcxLive').textContent = ready() ? '● Live · updated ' + live.updatedAt.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }) : '';

        if (!owner()) { body.innerHTML = ''; return; }
        if (live && live.errors.size) {
            body.innerHTML = '<div class="pcx-report"><div class="pcx-empty">Could not load the latest figures. Check your connection. '
                + '<button type="button" class="pcx-link" id="pcxRetry">Try again</button></div></div>';
            return;
        }
        if (!ready()) { body.innerHTML = '<div class="pcx-report"><div class="pcx-empty">Loading report data…</div></div>'; return; }
        if (state.section === 'materials' && typeof _pcEnsureCostChanges === 'function' && _pcEnsureCostChanges(render)) return;
        const r = current();
        const jump = !r.count && r.latest && state.period !== 'all'
            ? '<p style="text-align:center"><button type="button" class="pcx-link" data-latest="' + r.latest + '">Show the latest date with '
                + SECTIONS[state.section].name.toLowerCase() + ': ' + shortDate(fromKey(r.latest)) + '</button></p>' : '';
        body.innerHTML = r.html + jump + costNote();
    }

    function exportPdf() {
        if (!owner() || !ready()) return;
        const r = current();
        const win = window.open('', '_blank');
        if (!win) { showExpNotif('Pop-up blocked. Please allow pop-ups for this site.', 'error'); return; }
        const name = state.section + '-' + (state.period === 'all' ? 'all-time-' + today() : state.period + '-' + state.date);
        win.document.write('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>' + esc(name) + '</title><style>'
            + '@page{size:A4;margin:12mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}'
            + 'body{margin:0;background:#fff}\n' + CSS
            + '\n.pcx-report{border:0;border-radius:0;padding:0 2px;font-size:11px}.pcx-cards{grid-template-columns:repeat(4,minmax(0,1fr))}'
            + '.pcx-card strong{font-size:15px}.pcx-scroll{overflow:visible}.pcx-report h3{break-after:avoid}.pcx-sub{break-after:avoid}'
            + '.pc-report-note{font:11px "Segoe UI",sans-serif;color:#6f6e66}'
            + '</style></head><body>' + r.html + costNote()
            + '<script>window.onload=function(){window.print()};<\/script></body></html>');
        win.document.close();
    }

    // The year switch (js/year-view.js). A past year opens on its last day, and Daily, which
    // would show one empty day, becomes Annual until the owner comes back to this year.
    let dailyBefore = false;
    function yearChanged() {
        const yv = root.YearView;
        if (yv.isPast()) {
            state.followToday = false;
            state.date = yv.defaultDay(today());
            if (state.period === 'daily') { state.period = 'annual'; dailyBefore = true; }
        } else {
            state.followToday = true;
            if (dailyBefore && state.period === 'annual') state.period = 'daily';
            dailyBefore = false;
        }
    }
    if (root.YearView) root.YearView.onChange(yearChanged);

    // Called each time the Reports tab is opened.
    function init() {
        shell();
        stop();
        // The date follows the current day until another one is picked.
        if (state.followToday || !state.date) { state.followToday = true; state.date = today(); }
        if (typeof _pcCostChanges !== 'undefined') { _pcCostChanges = null; _pcCostChangesPromise = null; }
        if (owner()) {
            subscribe();
            timer = setInterval(() => {
                if (state.followToday && state.date !== today()) { state.date = today(); render(); }
            }, 30000);
            if (typeof window.registerViewCleanup === 'function') window.registerViewCleanup(stop);
        }
        render();
    }

    // Folders and billing periods arrive on their own; redraw when they change.
    // Called only while the tab is open; starts reading if it could not before.
    const refresh = () => { if (live) schedule(); else init(); };

    root.PCReports = Object.assign({ init, refresh, stop }, pure);
})(typeof window !== 'undefined' ? window : this);
