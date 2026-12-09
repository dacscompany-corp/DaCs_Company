// ════════════════════════════════════════════════════════════════════
// Work Readiness — the Scopes page's pure parts (WR.page), 1 Dec 2026.
//
// The video's layout: one table per cost item with a "Can start now"
// switch per scope, the Shopping list rows and the Lines-to-tag cards.
// Pure HTML builders only: no server call, no DOM, no peso. The screen
// (js/work-readiness-screen.js) draws them and wires their buttons.
// Spec: docs/superpowers/specs/2026-12-01-scopes-page-video-layout-design.md
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';
    const WR = root.WR;
    if (!WR) return;

    const esc = (v) => root.SplitView.esc(v);
    const W = WR.WORDS;
    const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    const qty = (n) => (root.RequestsAdmin && root.RequestsAdmin.formatQty) ? root.RequestsAdmin.formatQty(n) : String(n);

    // A pill in the frame's own colours (SplitView.pillClass: done / gold / red / check).
    const pill = (text, tone) => '<span class="' + esc(root.SplitView.pillClass ? root.SplitView.pillClass(tone) : 'att-pill att-pill--' + tone) + '">' + esc(text) + '</span>';

    const TILE_HINTS = {
        now: 'items of started scopes, plus tools',
        hold: 'can still be bought, with a reason',
        needs: 'tag them once, then they follow their scope',
    };

    // "27 Nov", in Manila time.
    function shortDay(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        if (isNaN(d)) return '';
        try { return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Manila' }); }
        catch (e) { return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }
    }

    function switchHtml(sub, label, on, busy) {
        return '<button type="button" class="att-switch wrs-switch" role="switch" aria-checked="' + (on ? 'true' : 'false') + '"' +
            ' data-wr-toggle="' + esc(sub) + '" aria-label="' + esc(W.canStart + ': ' + label) + '"' + (busy ? ' disabled' : '') + '>' +
            '<span class="att-switch-track"></span><span>' + esc(W.canStart) + '</span></button>';
    }

    // One scope as a table row. sc: a wr_scopes_view scope; opts.earlyCount:
    // its items bought early (0 when the account may not see Bought early).
    function scopeRowHtml(sc, opts) {
        const o = opts || {};
        const started = sc.state === 'started';
        const who = (sc.teams || []).concat(sc.positions || []).join(' · ') || 'No team or position yet';
        const hasPct = sc.pct !== null && sc.pct !== undefined && sc.pct !== '';
        const pct = hasPct ? Math.max(0, Math.min(100, Math.round(Number(sc.pct)))) : null;
        const n = started ? Number(sc.now || 0) : Number(sc.hold || 0);
        const count = n ? n + (started ? ' can buy now' : ' on hold') : 'Nothing requested yet';
        const countTone = n ? (started ? 'now' : 'hold') : 'none';
        const early = Number(o.earlyCount || 0);
        const by = started
            ? (sc.changed_by_name ? 'by ' + sc.changed_by_name + (sc.changed_via === 'phone' ? ' · phone' : (sc.changed_at ? ', ' + shortDay(sc.changed_at) : '')) : '')
            : 'not started yet';
        return '<div class="wrs-row' + (started ? ' is-started' : '') + '" data-wr-scope="' + esc(sc.sub_item_id) + '">' +
            '<div class="wrs-row-main">' +
              '<button type="button" class="wrs-row-name" data-wr-open="' + esc(sc.sub_item_id) + '">' + esc(sc.label) + '</button>' +
              '<div class="wrs-row-sub">' + esc(who) +
                (sc.changed_at ? ' <button type="button" class="att-link wrs-row-history" data-wr-history="' + esc(sc.sub_item_id) + '">History</button>' : '') +
              '</div>' +
            '</div>' +
            '<div class="wrs-row-boq">' + (hasPct
                ? '<div class="wrs-row-pct">BOQ ' + pct + '% done</div><div class="wrs-bar"><span style="width:' + pct + '%"></span></div>'
                : '') + '</div>' +
            '<div class="wrs-row-count">' +
              '<div class="wrs-count wrs-count--' + countTone + '">' + esc(count) + '</div>' +
              (early ? '<div class="wrs-row-early">' + esc(plural(early, 'item', 'items') + ' bought early') + '</div>' : '') +
            '</div>' +
            '<div class="wrs-row-state">' +
              '<div class="wrs-state wrs-state--' + (started ? 'started' : 'not') + '">' +
                '<i data-lucide="' + (started ? 'check' : 'clock') + '"></i>' + esc(started ? W.started : W.notStarted) + '</div>' +
              (by ? '<div class="wrs-row-by">' + esc(by) + '</div>' : '') +
            '</div>' +
            '<div class="wrs-row-switch">' + switchHtml(sc.sub_item_id, sc.label, started, !!o.busy) + '</div>' +
        '</div>';
    }

    // A cost item's title: "II · Architectural / Interior Finishing Works".
    function costItemTitle(g) {
        return (g && g.division_no ? g.division_no + ' · ' : '') + ((g && g.label) || 'Cost item');
    }

    // One cost item: its head ("1 of 4 started" + Start all) and its rows.
    function costItemHtml(g, rowsHtml) {
        const scopes = g.scopes || [];
        const started = scopes.filter(s => s.state === 'started').length;
        const left = scopes.length - started;
        const title = costItemTitle(g);
        const meta = scopes.length
            ? '<span class="wrs-ci-meta">' + esc(left === 0 ? 'All started' : started + ' of ' + scopes.length + ' started') + '</span>' +
              (left ? '<button type="button" class="att-btn att-btn--sm" data-wr-startall="' + esc(g.cost_item_id) + '">' + esc(W.startAll) + '</button>' : '')
            : '';
        return '<section class="wrs-table">' +
            '<header class="wrs-ci"><h3 class="wrs-ci-title">' + esc(title) + '</h3><div class="wrs-ci-right">' + meta + '</div></header>' +
            (scopes.length ? (rowsHtml || '') : '<div class="wrs-ci-empty">Nothing to buy. This cost item has no materials.</div>') +
        '</section>';
    }

    // Bought-early rows → { scope label: how many }. The rows carry the
    // scope's name only, so a scope is matched by its label.
    function earlyCounts(rows) {
        const out = {};
        (rows || []).forEach(r => { if (r && r.scope_label) out[r.scope_label] = (out[r.scope_label] || 0) + 1; });
        return out;
    }

    // The Shopping list segment: on hold = held for any reason (not started,
    // or no scope yet); no scope and tools = can buy now (WR.filterLines).
    function shopCounts(lines) {
        const list = lines || [];
        return { now: WR.filterLines(list, 'now').length, hold: WR.filterLines(list, 'hold').length, all: list.length };
    }

    // Purchasing's order: by each line's earliest open weekly cutoff (a portion still to
    // buy, else any), lines with no batch last; ties keep the server's order.
    function firstCutoff(l) {
        const ps = (l && l.portions) || [];
        const open = ps.filter(p => Number(p.still_to_buy) > 0);
        const first = (open.length ? open : ps).map(p => p.cutoff_at).filter(Boolean).sort()[0];
        const t = first ? Date.parse(first) : NaN;
        return isNaN(t) ? Infinity : t;
    }
    function shopOrder(lines) {
        return (lines || []).map((l, i) => ({ l, i, t: firstCutoff(l) }))
            .sort((a, b) => (a.t === b.t ? a.i - b.i : a.t < b.t ? -1 : 1)).map(x => x.l);
    }

    function shopChip(scope) {
        const held = scope && scope.state === 'hold';
        if (!held) return { text: W.canBuy, tone: 'done' };
        const c = WR.chip(scope);
        return c ? { text: c.text, tone: c.tone === 'none' ? 'red' : c.tone } : { text: W.onHold, tone: 'gold' };
    }

    // One Shopping list line: item, scope (or Tool), chip, Record purchase.
    function shopRowHtml(line) {
        const l = line || {};
        const tool = l.kind === 'tool';
        const sc = l.scope || {};
        const scopeName = tool ? 'Tool' : (sc.scope_name || (sc.state === 'hold' ? W.noScopeYet : ''));
        const chip = shopChip(sc);
        const sub = [qty(l.still_to_buy) + ' ' + (l.unit || ''), l.requester_name].filter(x => String(x || '').trim()).join(' · ');
        return '<div class="wrs-shoprow" data-wr-line="' + esc(l.line_id) + '">' +
            '<div class="wrs-shop-item"><div class="wrs-shop-name">' + esc(l.description + (l.spec ? ' ' + l.spec : '')) + '</div>' +
              '<div class="wrs-row-sub">' + esc(sub) + '</div></div>' +
            '<div class="wrs-shop-scope"><span>' + esc(scopeName) + '</span>' +
              (tool ? '' : ' <button type="button" class="att-link" data-wr-change="' + esc(l.line_id) + '">Change</button>') + '</div>' +
            '<div class="wrs-shop-chip">' + pill(chip.text, chip.tone) + '</div>' +
            '<div class="wrs-shop-act"><button type="button" class="att-btn att-btn--sm" data-wr-record="' + esc(l.line_id) + '">Record purchase</button></div>' +
        '</div>';
    }

    // The plain line under a Lines-to-tag card: why it has no scope.
    function whyLine(l) {
        const x = l || {};
        if (x.why === 'pick_scope') {
            const n = (x.pick_from || []).length;
            return n + ' scopes fit' + (x.team_name ? ' ' + x.team_name : '') + '. Pick the one this is for.';
        }
        if (x.why === 'gone') return 'Its scope is no longer in the BOQ.';
        return 'No contract, team or position gives it a scope.';
    }

    // One line to tag: chip, why, one button per candidate scope.
    function tagCardHtml(l) {
        const x = l || {};
        const c = WR.chip({ state: 'hold', why: x.why }) || { text: W.needsScope };
        const sub = [x.still_to_buy !== undefined && x.still_to_buy !== null ? qty(x.still_to_buy) + ' ' + (x.unit || '') : '', x.requester_name]
            .filter(v => String(v || '').trim()).join(' · ');
        const picks = x.pick_from || [];
        const buttons = picks.length
            ? picks.map(p => '<button type="button" class="att-btn att-btn--sm wrs-pick" data-wr-pick="' + esc(x.line_id) + '" data-sub="' + esc(p.sub_item_id) + '">' +
                esc(p.label) + '</button>').join('') +
              '<button type="button" class="att-btn att-btn--sm" data-wr-other="' + esc(x.line_id) + '">Other scope…</button>'
            : '<button type="button" class="att-btn att-btn--sm" data-wr-other="' + esc(x.line_id) + '">Choose a scope</button>';
        return '<div class="wrs-tagcard" data-wr-line="' + esc(x.line_id) + '">' +
            '<div class="wrs-tag-main">' +
              '<div class="wrs-tag-title"><strong>' + esc(x.description) + '</strong> ' + pill(c.text, 'red') + '</div>' +
              (sub ? '<div class="wrs-row-sub">' + esc(sub) + '</div>' : '') +
              '<div class="wrs-tag-why">' + esc(whyLine(x)) + '</div>' +
            '</div>' +
            '<div class="wrs-tag-act">' + buttons + '</div>' +
        '</div>';
    }

    WR.page = { TILE_HINTS, scopeRowHtml, costItemTitle, costItemHtml, shopOrder, earlyCounts, shopCounts, shopRowHtml, tagCardHtml, whyLine, shortDay };
})(typeof window !== 'undefined' ? window : globalThis);
