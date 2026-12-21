// ════════════════════════════════════════════════════════════════════
// Materials Quotation (migration 0127) — the PURE half: dates, price and
// file parsing, catalogue suggestions, warnings, the pick in use, the buy
// list, and every refusal's plain sentence. No DOM, no network.
//
// The screen half is js/materials-quotation.js (Requests › Materials
// Quotation). Words on screen: spec §13
// (docs/superpowers/specs/2026-11-26-materials-quotation-design.md).
//
// Outside the money model: a price, a pick or a buy-list amount is an
// estimate only. Nothing here writes or feeds Spent / Earned / Profit.
//
// Works in a browser (window.MaterialsQuotationCore) and in Node for
// tests/materials-quotation.test.js (module.exports = pure).
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const OLD_DAYS = 60;
    const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

    function peso(n) {
        const x = Number(n);
        if (n === null || n === undefined || n === '' || !isFinite(x)) return '—';
        return '₱' + x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    // ── Dates (Manila, from parts — never toISOString().slice(0,10)) ──
    function manilaToday(now) {
        const d = new Date((now ? now.getTime() : Date.now()) + 8 * 3600 * 1000);
        const p = (n) => String(n).padStart(2, '0');
        return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
    }
    function dayNumber(ymd) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : null;
    }
    function isOld(priceDate, today) {
        const a = dayNumber(priceDate), b = dayNumber(today);
        return a !== null && b !== null && b - a > OLD_DAYS;
    }

    function fmtDate(ymd) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
        if (!m) return '';
        const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1];
    }

    // ── Prices and files ─────────────────────────────────────────────
    // "₱1,450.00", "P 145", "PHP145.5", "145-" → a number; anything else → null.
    function parsePrice(text) {
        if (text === null || text === undefined) return null;
        let t = String(text).trim().replace(/^(₱|php|p)\s*/i, '').replace(/[\s,]/g, '').replace(/-$/, '');
        if (!/^\d+(\.\d+)?$/.test(t)) return null;
        const n = round2(Number(t));
        return n > 0 ? n : null;
    }

    // CSV: commas, "double-quoted" cells with "" inside, CRLF or LF, a leading BOM.
    function csvToRows(text) {
        const s = String(text || '').replace(/^﻿/, '');
        const rows = [];
        let row = [], cell = '', quoted = false;
        for (let i = 0; i < s.length; i++) {
            const ch = s[i];
            if (quoted) {
                if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
                else if (ch === '"') quoted = false;
                else cell += ch;
            } else if (ch === '"') quoted = true;
            else if (ch === ',') { row.push(cell); cell = ''; }
            else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && s[i + 1] === '\n') i++;
                row.push(cell); rows.push(row); row = []; cell = '';
            } else cell += ch;
        }
        if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
        return rows;
    }

    // cols: { item, unit (or null), price, firstRow } — 0-based indexes.
    // row in the result is the sheet's own row number (1-based), for staff.
    function rowsFromSheet(rows, cols) {
        const out = [];
        const cellOf = (r, i) => (i === null || i === undefined || r[i] === null || r[i] === undefined) ? '' : String(r[i]).trim();
        for (let i = Math.max(0, cols.firstRow || 0); i < (rows || []).length; i++) {
            const r = rows[i] || [];
            const item = cellOf(r, cols.item);
            const priceText = cellOf(r, cols.price);
            // No item, or no price at all: a heading ("PLUMBING") or a note, not a price line.
            // A price that is there but can't be read stays, so staff see it flagged.
            if (!item || !priceText) continue;
            out.push({ row: i + 1, supplier_text: item, unit_text: cellOf(r, cols.unit), price_text: priceText, price: parsePrice(priceText) });
        }
        return out;
    }

    // 'excel' for .xlsx / .xls, 'csv' for .csv, null for anything else.
    function sourceOf(fileName) {
        const ext = String(fileName || '').toLowerCase().split('.').pop();
        if (ext === 'xlsx' || ext === 'xls') return 'excel';
        if (ext === 'csv') return 'csv';
        return null;
    }
    // The upload button. The Excel reader (SheetJS, js/vendor) ships with the site and is
    // opened only when an Excel file is picked.
    function fileInput() {
        return { label: 'Upload Excel / CSV', accept: '.csv,.xlsx,.xls' };
    }
    // Sentences for a file that can't be read (spec §13.3); they end with a full stop,
    // so the pop-up shows them as they are.
    const FILE_WORDS = {
        readerFailed: 'The Excel reader didn\'t load. Check the internet connection and try again, or save the file as CSV.',
        cantOpen: 'This Excel file can\'t be opened. If it has a password, remove it and try again, or save it as CSV.',
        empty: 'There\'s nothing to read in this file.',
        wrongKind: 'Pick an Excel or CSV file.',
    };
    // Excel's own column names: 0 → A, 25 → Z, 26 → AA.
    function colLetter(i) {
        let n = Number(i) + 1, s = '';
        while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
        return s;
    }
    const hasCells = (rows) => (rows || []).some(r => (r || []).some(c => String(c == null ? '' : c).trim() !== ''));
    // One sheet as rows of text, read from A1 so row and column numbers match what Excel
    // shows, whatever cell the supplier's list starts in. Prices come as the supplier
    // formatted them (₱1,450.00), which parsePrice reads.
    function sheetRows(X, ws) {
        if (!ws || !ws['!ref'] || ws['!type'] === 'chart') return [];
        const range = X.utils.decode_range(ws['!ref']);
        range.s.r = 0; range.s.c = 0;
        return X.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true, range });
    }
    // Every sheet with something in it, in workbook order: [{ name, rows }].
    function bookSheets(X, wb) {
        return ((wb && wb.SheetNames) || []).map(name => ({ name, rows: sheetRows(X, wb.Sheets[name]) })).filter(s => hasCells(s.rows));
    }
    // A first guess at the item / unit / price columns and the first data row. The
    // stronger header words win: Description over "Item No.", Unit Price over Amount.
    function headerOf(rows) {
        const list = rows || [];
        const find = (cells, res) => {
            for (const re of res) {
                const i = cells.findIndex(c => re.test(String(c || '').trim()));
                if (i >= 0) return i;
            }
            return -1;
        };
        const ITEM = [/^(item\s+)?(description|particulars?)\b/i, /^(materials?|products?)\b/i, /^(items?|name)\b(?!\s*(no\b|#|code\b))/i];
        const PRICE = [/^(unit\s+)?(price|srp)\b/i, /\bprice\b/i, /^(unit\s+)?(cost|rate)\b/i, /^amount\b/i];
        const UNIT = [/^(unit|uom|units|u\/m)$/i, /^(unit|uom|units|u\/m)\b(?!\s*(price|cost)\b)/i];
        for (let i = 0; i < Math.min(list.length, 40); i++) {
            const cells = list[i] || [];
            const item = find(cells, ITEM);
            const price = find(cells, PRICE);
            if (item >= 0 && price >= 0) {
                const unit = find(cells, UNIT);
                return { item, unit: unit >= 0 ? unit : null, price, firstRow: i + 1 };
            }
        }
        return null;
    }
    function guessCols(rows) {
        const list = rows || [];
        const head = headerOf(list);
        if (head) return head;
        // No header: the first text column is the item, the last number column the price.
        const first = list.find(r => (r || []).length >= 2) || [];
        const price = first.length - 1 - [...first].reverse().findIndex(c => parsePrice(c) !== null);
        const okPrice = price >= 0 && price < first.length && parsePrice(first[price]) !== null;
        const unit = first.length >= 3 ? 1 : null;
        return { item: 0, unit: okPrice && unit !== price ? unit : null, price: okPrice ? price : Math.max(1, first.length - 1), firstRow: 0 };
    }
    // Which of a workbook's sheets to start on: the first with an item and a price
    // header (a terms or notes sheet often comes first), else the first sheet.
    function priceSheet(sheets) {
        const i = (sheets || []).findIndex(sh => headerOf(sh && sh.rows));
        return i >= 0 ? i : 0;
    }
    function newOp() {
        const c = root.crypto;
        if (c && c.randomUUID) return c.randomUUID();
        return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
    }
    // supplierPrices/<owner>/<yyyy-mm>/<uuid>.<ext> — the server checks the prefix.
    function uploadPath(owner, today, fileName) {
        const ext = String(fileName || '').toLowerCase().split('.').pop().replace(/[^a-z0-9]/g, '') || 'bin';
        return 'supplierPrices/' + owner + '/' + String(today || manilaToday()).slice(0, 7) + '/' + newOp() + '.' + ext;
    }

    // ── Catalogue suggestions (a suggestion only: staff always confirm) ──
    function tokens(text) {
        const t = String(text || '').toLowerCase()
            .replace(/(\d)\s*("|''|inches|inch)/g, '$1 in ')
            .replace(/(\d)([a-z])/g, '$1 $2')
            .replace(/([a-z])(\d)/g, '$1 $2')
            .replace(/(\d)\s*x\s*(\d)/g, '$1 x $2')
            .replace(/[^a-z0-9./]+/g, ' ');
        return new Set(t.split(' ').map(w => w.replace(/^[./]+|[./]+$/g, '')).filter(Boolean));
    }
    function dice(a, b) {
        if (!a.size || !b.size) return 0;
        let common = 0;
        a.forEach(w => { if (b.has(w)) common++; });
        return (2 * common) / (a.size + b.size);
    }
    // A catalogue item's words are worked out once, not again for every supplier line.
    const itemWords = typeof WeakMap === 'function' ? new WeakMap() : null;
    function wordsOf(it) {
        let w = itemWords && itemWords.get(it);
        if (!w) { w = tokens([it.name, it.spec].concat(it.aliases || []).join(' ')); if (itemWords) itemWords.set(it, w); }
        return w;
    }
    function suggestItems(text, items, kind) {
        const want = tokens(text);
        if (!want.size) return [];
        return (items || [])
            .filter(it => it && it.active !== false && (!kind || it.kind === kind))
            .map(it => ({ item: it, score: dice(want, wordsOf(it)) }))
            .filter(x => x.score > 0.3)
            .sort((a, b) => b.score - a.score)
            .slice(0, 3);
    }
    // The rest of the catalogue for one line's list, by name — filled in only when
    // someone opens that list, so a long price list stays quick to draw.
    function catalogueRest(items, shownIds) {
        const shown = new Set(shownIds || []);
        return (items || []).filter(it => it && !shown.has(it.id))
            .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    }
    const MAX_LINES = 500;   // one price list, as mq_save_price_list allows

    // ── Warnings (never block a save) ────────────────────────────────
    function priceWarning(price, cheapestNow) {
        if (price === null || price === undefined || price === '') return 'Enter a price.';
        const p = Number(price), c = Number(cheapestNow);
        if (cheapestNow === null || cheapestNow === undefined || !(c > 0)) return '';
        if (p > 3 * c) return 'Check this price: over 3× the cheapest now (' + peso(c) + ').';
        if (p < c / 3) return 'Check this price: under a third of the cheapest now (' + peso(c) + ').';
        return '';
    }
    // The same unit written another way (pc, pcs, piece; kgs, kilo) counts as the same.
    const UNIT_SAME = {
        piece: ['pc', 'pcs', 'piece', 'pieces', 'ea', 'each'], bag: ['bag', 'bags'], sack: ['sack', 'sacks'],
        kg: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'], meter: ['m', 'mtr', 'mtrs', 'meter', 'meters', 'metre', 'metres'],
        foot: ['ft', 'foot', 'feet'], liter: ['l', 'ltr', 'ltrs', 'liter', 'liters', 'litre', 'litres'], gallon: ['gal', 'gals', 'gallon', 'gallons'],
        cum: ['cu.m', 'cu. m', 'cu m', 'cum', 'cbm', 'm3', 'cubic meter', 'cubic meters'], sheet: ['sheet', 'sheets', 'sht', 'shts'],
        length: ['length', 'lengths', 'lgth', 'lgths'], roll: ['roll', 'rolls'], box: ['box', 'boxes', 'bx'], pail: ['pail', 'pails'],
        set: ['set', 'sets'], pair: ['pair', 'pairs', 'pr', 'prs'], can: ['can', 'cans'], tube: ['tube', 'tubes'],
        bundle: ['bundle', 'bundles', 'bdl', 'bdls'], bottle: ['bottle', 'bottles', 'btl', 'btls'], drum: ['drum', 'drums'],
    };
    const UNIT_KEY = Object.keys(UNIT_SAME).reduce((m, k) => { UNIT_SAME[k].forEach(w => { m[w] = k; }); return m; }, {});
    function unitKey(unit) {
        const w = String(unit || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/\.$/, '');
        return UNIT_KEY[w] || w;
    }
    function unitWarning(supplierUnit, item) {
        const s = String(supplierUnit || '').trim();
        const u = String((item && item.unit) || '').trim();
        if (!s || !u || unitKey(s) === unitKey(u)) return '';
        return 'The supplier sells per ' + s + '; this item is per ' + u + '. Type the price per ' + u + ', or pick another item.';
    }

    // ── Suppliers, the pick in use, "What to do now" ─────────────────
    const supplierLabel = (s) => (s && s.name ? s.name + (s.branch ? ' – ' + s.branch : '') : '');

    function itemLabel(item) {
        return item.name + (item.spec ? ' · ' + item.spec : '') + ' (' + item.unit + ')';
    }
    // The same without its unit: the PDF has a Unit column of its own.
    const itemName = (item) => item.name + (item.spec ? ' · ' + item.spec : '');
    const lineLabel = (l) => (l.item ? itemLabel(l.item) : '"' + (l.description || '') + '"');

    // The supplier this line is bought from: the saved pick while it has a
    // price, else the cheapest (fellBack = a pick exists but lost its price).
    function effectivePick(line) {
        const top = (line && line.top) || [];
        const pk = line && line.pick;
        if (pk && pk.pick_price !== null && pk.pick_price !== undefined) {
            const t = top.find(x => x.supplier_id === pk.supplier_id);
            return { supplier_id: pk.supplier_id, name: pk.name, branch: pk.branch || '', contact: pk.contact || '',
                     unit_price: Number(pk.pick_price), price_date: t ? t.price_date : null, picked_by_name: pk.picked_by_name || null,
                     saved: true, fellBack: false };
        }
        if (!top.length) return null;
        const c = top[0];
        return { supplier_id: c.supplier_id, name: c.name, branch: c.branch || '', contact: c.contact || '',
                 unit_price: Number(c.unit_price), price_date: c.price_date, picked_by_name: null, saved: false, fellBack: !!pk };
    }

    function nextStepText(line) {
        if (!line.item) return 'A worker typed this. Match it to a catalogue item to see its prices.';
        const eff = effectivePick(line);
        if (!eff) return 'No supplier has a price for it yet. Canvass one, then add the price.';
        if (eff.saved) return supplierLabel(line.pick) + ' is picked. Pick another below if it\'s better.';
        if (eff.fellBack) return 'Your pick (' + supplierLabel(line.pick) + ') has no price now, so the cheapest (' + supplierLabel(eff) + ') is used. Pick again below.';
        return 'Pick where to buy it. Until someone picks, the cheapest (' + supplierLabel(eff) + ') goes on the buy list.';
    }

    // ── The buy list (Can buy now lines only; on-hold lines go to hold) ──
    const isHeld = (l) => !!(l.scope && l.scope.state === 'hold');

    // opts.extras: the items picked by hand (mq_extras_list, 0139), each in its own
    // supplier's box. opts.allLines: every open line, for the "Also requested" words,
    // when `lines` is only one project's. A hand-picked row may have no price.
    function buyList(lines, today, opts) {
        const o = opts || {};
        const bySup = new Map();
        const hold = [];
        const groupOf = (s) => {
            if (!bySup.has(s.supplier_id)) {
                bySup.set(s.supplier_id, { supplier_id: s.supplier_id, name: s.name, branch: s.branch || '', contact: s.contact || '',
                                           supplier_active: s.supplier_active !== false, rows: [], count: 0, subtotal: 0, priced: false });
            }
            return bySup.get(s.supplier_id);
        };
        const put = (g, row) => {
            g.rows.push(row);
            if (row.amount !== null) { g.subtotal = round2(g.subtotal + row.amount); g.priced = true; }
        };
        let notMatched = 0, noPrices = 0;
        for (const l of lines || []) {
            if (isHeld(l)) {
                hold.push({ line_id: l.line_id, label: lineLabel(l), qty: Number(l.still_to_buy), unit: l.unit, scope: l.scope,
                            project_name: l.project_name, pick_name: l.pick ? supplierLabel(l.pick) : null,
                            pick_by: l.pick ? l.pick.picked_by_name || null : null });
                continue;
            }
            if (!l.item) { notMatched++; continue; }
            const eff = effectivePick(l);
            if (!eff) { noPrices++; continue; }
            const qty = Number(l.still_to_buy);
            const amount = l.units_differ ? null : round2(qty * eff.unit_price);
            put(groupOf(eff), { kind: 'request', line_id: l.line_id, catalog_item_id: l.catalog_item_id, item_name: itemName(l.item),
                          label: lineLabel(l), qty, unit: l.unit, unit_price: eff.unit_price, amount,
                          project_name: l.project_name, scope_name: (l.scope && l.scope.scope_name) || null,
                          saved: eff.saved, picked_by_name: eff.picked_by_name, price_date: eff.price_date,
                          old: !!(today && isOld(eff.price_date, today)) });
        }
        for (const x of o.extras || []) {
            const qty = Number(x.quantity);
            const price = x.unit_price === null || x.unit_price === undefined ? null : Number(x.unit_price);
            // The price is per the item's unit now; the quantity is in the unit it was picked in.
            const amount = price === null || unitKey(x.unit) !== unitKey(x.item.unit) ? null : round2(qty * price);
            put(groupOf(x), { kind: 'hand', extra_id: x.id, catalog_item_id: x.catalog_item_id, item_name: itemName(x.item),
                          label: itemName(x.item) + ' (' + x.unit + ')', qty, unit: x.unit, unit_price: price, amount,
                          note: x.note || '', also: alsoRequested(x, o.allLines || lines),
                          added_by_name: x.added_by_name || '', changed_by_name: x.changed_by_name || null,
                          price_date: x.price_date || null, old: !!(today && price !== null && isOld(x.price_date, today)) });
        }
        const suppliers = Array.from(bySup.values())
            .sort((a, b) => supplierLabel(a).localeCompare(supplierLabel(b)));
        suppliers.forEach(g => {
            g.rows.sort((a, b) => a.label.localeCompare(b.label) || (a.kind === b.kind ? 0 : a.kind === 'hand' ? 1 : -1) ||
                String(a.project_name || '').localeCompare(String(b.project_name || '')));
            g.count = g.rows.length;
        });
        const total = round2(suppliers.reduce((s, g) => s + g.subtotal, 0));
        return { suppliers, total, notMatched, noPrices, hold };
    }

    // "Also requested: 50 sheet · 5 sheet (on hold)": the same item on open request
    // lines, so nobody orders it twice. A line in this supplier's own box needs no
    // words after it; any other says where it is.
    function alsoRequested(extra, lines) {
        const sums = new Map();
        for (const l of lines || []) {
            if (!l.item || l.catalog_item_id !== extra.catalog_item_id) continue;
            const eff = effectivePick(l);
            const where = isHeld(l) ? 'on hold' : !eff ? 'no supplier price yet' : eff.supplier_id === extra.supplier_id ? '' : supplierLabel(eff);
            const key = where + '|' + unitKey(l.unit);
            const s = sums.get(key) || { where, unit: l.unit, qty: 0 };
            s.qty += Number(l.still_to_buy);
            sums.set(key, s);
        }
        if (!sums.size) return '';
        return 'Also requested: ' + Array.from(sums.values()).sort((a, b) => (a.where ? 1 : 0) - (b.where ? 1 : 0))
            .map(s => fmtQty(s.qty) + ' ' + s.unit + (s.where ? ' (' + s.where + ')' : '')).join(' · ');
    }

    // ── The supplier's PDF: the only data it may hold ────────────────
    // One box of the buy list, as the supplier sees it: the same item in the same
    // unit is one line. Built field by field, so no price, estimate, project, scope,
    // worker, picker or other supplier can reach js/materials-quotation-pdf.js.
    function pdfModel(group, opts) {
        const o = opts || {};
        const lines = new Map();
        for (const r of group.rows) {
            const key = r.catalog_item_id + '|' + unitKey(r.unit);
            const x = lines.get(key) || { item: r.item_name, qty: 0, unit: r.unit, notes: [] };
            x.qty += r.qty;
            const note = r.kind === 'hand' ? String(r.note || '').trim() : '';
            if (note && !x.notes.some(n => n.toLowerCase() === note.toLowerCase())) x.notes.push(note);
            lines.set(key, x);
        }
        const name = [group.name, group.branch].map(s => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim())
            .filter(Boolean).join(' - ').slice(0, 140).trim();
        return {
            supplier: supplierLabel(group), contact: group.contact || '', date: fmtDate(o.today), preparedBy: o.preparedBy || '',
            fileName: 'Buy list - ' + name + ' - ' + o.today + '.pdf',
            lines: Array.from(lines.values()).sort((a, b) => a.item.localeCompare(b.item) || a.unit.localeCompare(b.unit))
                .map(x => ({ item: x.item, qty: fmtQty(x.qty), unit: x.unit, note: x.notes.join('; ') })),
        };
    }

    // ── Picking by hand ──────────────────────────────────────────────
    // "50", "1,200", "12.125"; null for anything else. "1,5" is refused, never 15.
    function parseQty(text) {
        const s = String(text === null || text === undefined ? '' : text).trim();
        if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,3})?$/.test(s)) return null;
        const n = Number(s.replace(/,/g, ''));
        return n > 0 && n <= 1000000 ? n : null;
    }
    const fmtQty = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 });

    // The catalogue for one supplier: every typed word must be in the item (name, size,
    // unit, category, brand or another name for it). What the supplier has a price for
    // comes first (prices: item id → anything), then by name.
    function searchItems(catalog, prices, text, skipIds, limit) {
        const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
        const skip = new Set(skipIds || []);
        const has = (it) => (prices && prices[it.id] ? 0 : 1);
        const found = (catalog || []).filter(it => {
            if (!it || it.active === false || skip.has(it.id)) return false;
            const hay = [it.name, it.spec, it.unit, it.category, it.brand].concat(it.aliases || []).join(' ').toLowerCase();
            return words.every(w => hay.indexOf(w) >= 0);
        }).sort((a, b) => has(a) - has(b) || String(a.name).localeCompare(String(b.name)) || String(a.spec || '').localeCompare(String(b.spec || '')));
        return { list: found.slice(0, limit), more: Math.max(0, found.length - limit) };
    }

    // "The function isn't there": migration 0139 is not applied yet. Nothing else counts:
    // any other failure must show, or a short list would pass for the complete one.
    const isMissingFunction = (err) => !!(err && err.code === 'PGRST202');

    // "Wall Works 3 · Needs a scope 1": not-started lines by scope name, the
    // rest by Work Readiness's own word for the reason (words = WR.WORDS).
    function holdSummary(holdLines, words) {
        const w = words || {};
        const key = { needs_scope: 'needsScope', pick_scope: 'pickScope', gone: 'gone' };
        const counts = new Map();
        for (const l of holdLines || []) {
            const s = l.scope || {};
            const k = s.why === 'not_started' && s.scope_name ? s.scope_name : (w[key[s.why]] || w.needsScope || 'Needs a scope');
            counts.set(k, (counts.get(k) || 0) + 1);
        }
        return Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([k, n]) => k + ' ' + n).join(' · ');
    }

    // ── The buy list's own sentences (spec §13.4), shared by the tab and the printout ──
    const BUY_WORDS = {
        estimate: 'Estimate — not a purchase',
        banner: 'Still to buy × each supplier\'s latest price. Only items that can be bought now are listed. Nothing is bought or paid until you record the purchase in Purchasing.',
        empty: 'Nothing that can be bought now has prices yet.',
        holdTitle: 'On hold: not on this buy list',
        holdText: 'Their scope hasn\'t started, so they\'re left off. They join the buy list when it starts. You can still buy one early: Record purchase asks why. Their estimates aren\'t added up.',
        total: 'All suppliers, estimate:',
        byHand: 'Picked by hand',
        handBanner: 'Items picked by hand are added with the quantity typed, and stay until someone removes them.',
        handEmpty: 'Press + Pick items by hand to start a supplier\'s list.',
        printSub: 'Estimate — not a purchase · only items that can be bought now',
    };
    function missingLine(b) {
        const parts = [b.notMatched ? b.notMatched + ' not matched to the catalogue' : '', b.noPrices ? b.noPrices + ' with no supplier prices' : ''].filter(Boolean);
        return parts.length ? 'Can buy now, but not on this list: ' + parts.join(' · ') : '';
    }
    function leftOffLine(hold, words) {
        if (!(hold || []).length) return '';
        const n = hold.length;
        return 'Left off: ' + n + (n === 1 ? ' item' : ' items') + ' on hold (' + holdSummary(hold, words) + '). They join the list when their scope starts.';
    }
    function escHtml(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    // The A4 paper of the buy list, shown in the Print preview pop-up and put out on
    // its own for printing (css/materials-quotation.css styles .mq-paper). headerHtml:
    // the office's own print header (window.dacsPrintHeader) when there is one.
    function buyListPaperHtml(b, opts) {
        const o = opts || {};
        const e = escHtml;
        const head = o.headerHtml || ('<h1>' + e('Buy list — ' + (o.dateLabel || '')) + '</h1>');
        const supplierHtml = b.suppliers.map(g =>
            '<h2>' + e(supplierLabel(g) + (g.contact ? ' · ' + g.contact : '') + ' — ' + (g.priced ? 'est. ' + peso(g.subtotal) : 'no estimate')) + '</h2>' +
            '<table><thead><tr><th class="tick">✓</th><th>Item</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Estimate</th><th>Project</th></tr></thead><tbody>' +
            g.rows.map(r => '<tr><td class="tick">☐</td><td>' + e(r.label) + (r.old ? ' <em>(old price)</em>' : '') +
                (r.note ? '<div class="muted">' + e(r.note) + '</div>' : '') + '</td>' +
                '<td class="num">' + e(r.qty + ' ' + r.unit) + '</td><td class="num">' + e(peso(r.unit_price)) + '</td>' +
                '<td class="num">' + (r.amount === null ? 'no estimate' : e(peso(r.amount))) + '</td>' +
                '<td>' + e(r.kind === 'hand' ? BUY_WORDS.byHand : r.project_name) + (r.scope_name ? '<div class="muted">' + e(r.scope_name) + '</div>' : '') + '</td></tr>').join('') +
            '</tbody></table>').join('');
        return '<div class="mq-paper">' + head +
            '<div class="sub">' + e(BUY_WORDS.printSub) + '</div>' +
            (b.suppliers.length ? supplierHtml + '<div class="total">' + e(BUY_WORDS.total + ' ' + peso(b.total)) + '</div>'
                                : '<p>' + e(BUY_WORDS.empty) + '</p>') +
            (missingLine(b) ? '<p class="foot">' + e(missingLine(b)) + '</p>' : '') +
            (b.hold.length ? '<p class="foot"><strong>' + e(leftOffLine(b.hold, o.words)) + '</strong></p>' : '') +
            '</div>';
    }

    // ── Refusals in plain words (spec §13.6) ─────────────────────────
    const ERRORS = {
        OFFICE_ONLY: 'Only office accounts can use Materials Quotation.',
        NOT_FOUND: 'This item or price list is no longer listed. Reload the page.',
        BAD_SUPPLIER: 'Pick a supplier from the list.',
        SUPPLIER_INACTIVE: 'This supplier is no longer active. Pick another supplier.',
        BAD_DATE: 'The price date can\'t be later than today.',
        BAD_SOURCE: 'Something went wrong. Reload the page and try again.',
        NO_LINES: 'Add at least one line with a catalogue item and a price.',
        TOO_MANY_LINES: 'One price list can hold up to 500 prices. Split it into two.',
        BAD_ITEM: 'One of the catalogue items is no longer active. Pick another item.',
        BAD_PRICE: 'Each price must be more than ₱0 and less than ₱10,000,000.',
        BAD_FILE: 'The file couldn\'t be attached. Upload it again.',
        REASON_REQUIRED: 'Type a reason (up to 300 characters).',
        NOT_ALLOWED: 'Only the person who added it, or the main owner, can void it.',
        ALREADY_VOID: 'It\'s already voided.',
        NO_PRICE: 'This supplier has no current price for this item. Pick another supplier.',
        BAD_NAME: 'Type the supplier\'s name (up to 120 characters).',
        BAD_OPERATION: 'Something went wrong. Reload the page and try again.',
        // Items picked by hand (0139)
        NO_ITEMS: 'Pick at least one item.',
        TOO_MANY_ITEMS: 'One save can hold up to 100 items. Take some off, save, then pick the rest.',
        BAD_QTY: 'Each quantity must be more than 0 and up to 1,000,000, with at most 3 decimals.',
        EXTRA_GONE: 'This item is no longer on the buy list. Someone may have removed it.',
        PDF_LIBRARY: 'The PDF couldn\'t be made. Check the internet connection, then try again.',
    };
    function errorText(err) {
        const text = String((err && (err.message || err.details || err.hint)) || err || '');
        for (const code of Object.keys(ERRORS)) {
            if (new RegExp('(^|[^A-Z_])' + code + '($|[^A-Z_])').test(text)) return ERRORS[code];
        }
        return 'Something went wrong: ' + (text || 'unknown error');
    }

    const pure = { OLD_DAYS, round2, peso, manilaToday, isOld, parsePrice, csvToRows, rowsFromSheet, sourceOf, fileInput, FILE_WORDS, colLetter, hasCells,
                   sheetRows, bookSheets, guessCols, priceSheet, unitKey, catalogueRest, MAX_LINES, newOp, uploadPath, suggestItems,
                   priceWarning, unitWarning, supplierLabel, itemLabel, lineLabel, effectivePick, nextStepText,
                   isHeld, buyList, alsoRequested, pdfModel, parseQty, fmtQty, fmtDate, searchItems, isMissingFunction, holdSummary, BUY_WORDS, missingLine, leftOffLine, escHtml, buyListPaperHtml, ERRORS, errorText };

    root.MaterialsQuotationCore = pure;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = pure;
    }
})(typeof window !== 'undefined' ? window : globalThis);
