// ════════════════════════════════════════════════════════════════════
// Work Readiness (0124) — window.WR: the words, the pure helpers, and the
// only browser calls to the wr_* server functions (tests/work-readiness.test.js
// fences it). Reads and points only: it moves no money, shows no peso.
// The Scopes screen itself is js/work-readiness-screen.js.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const WORDS = {
        scope: 'Scope',
        scopes: 'Scopes',
        canStart: 'Can start now',
        started: 'Started',
        notStarted: 'Not started',
        startIt: 'Start it',
        startAll: 'Start all',
        canBuy: 'Can buy now',
        onHold: 'On hold',
        needsScope: 'Needs a scope',
        pickScope: 'Pick a scope',
        gone: 'Scope no longer in the BOQ',
        boughtEarly: 'Bought early',
        reasonMissing: 'Reason missing',
        noScopeYet: 'no scope yet',
        addReason: 'Add reason',
        title: 'Work readiness',
    };

    // The wr_* functions' own refusals, in the office's words. Purchasing's
    // codes are not here: a purchase's refusal is worded by Purchasing.
    const ERRORS = {
        BAD_SCOPE: 'That scope is no longer in the BOQ. Reload the page.',
        BAD_LINE: 'That item cannot be given a scope.',
        BAD_NOTE: 'The note can be up to 300 characters.',
        BAD_REASON: 'The reason must be 1 to 300 characters.',
        BAD_OPERATION: 'Something went wrong. Reload the page and try again.',
        BAD_SETUP: 'The setup is not valid. Check it and try again.',
        REASON_SET: 'A reason has already been added. It cannot be changed.',
        NOT_FOUND: 'This record is no longer listed. Reload the page.',
        NOT_ALLOWED: 'Your account cannot do this.',
        NOT_OFFICE: 'Only the office can do this.',
        OFFICE_REQUIRED: 'Only the office can do this.',
        OWNER_REQUIRED: 'Only an owner account can do this.',
        BUYER_OR_OWNER: 'Only an owner account or a buyer can see this.',
        FOLDER_NOT_FOUND: 'That project was not found. Reload the page.',
        NO_BOQ: 'This project has no saved BOQ yet.',
    };

    // The server has no wr_* functions yet (0124 not applied): PostgREST's
    // "Could not find the function", or Postgres's undefined function.
    function serverMissing(error) {
        const code = error && error.code;
        const text = String((error && (error.message || error.details)) || (typeof error === 'string' ? error : '') || '');
        return code === 'PGRST202' || code === '42883' || /could not find the function/i.test(text);
    }

    function errorMessage(error) {
        const text = String((error && (error.message || error.error_description || error.error)) || (typeof error === 'string' ? error : '') || '');
        for (const code of Object.keys(ERRORS)) {
            if (new RegExp('(^|[^A-Z_])' + code + '($|[^A-Z_])').test(text)) return ERRORS[code];
        }
        const RA = root.RequestsAdmin;
        if (RA && RA.errorMessage) return RA.errorMessage(error);
        return 'Something went wrong: ' + (text || 'unknown error');
    }

    // state: one line's readiness as the server reports it
    //   { state: 'now'|'hold', why, scope_name } → { text, tone } or null (nothing to show).
    // The reason is read from state.why only. Tones are split-view's pill tones:
    // check (started), gold (not started), none (the three "no scope" reasons).
    function chip(state) {
        if (!state) return null;
        switch (state.why) {
            case 'started': return { text: state.scope_name || WORDS.started, tone: 'check' };
            case 'not_started': return { text: WORDS.onHold + (state.scope_name ? ' · ' + state.scope_name : ''), tone: 'gold' };
            case 'needs_scope': return { text: WORDS.needsScope, tone: 'none' };
            case 'pick_scope': return { text: WORDS.pickScope, tone: 'none' };
            case 'gone': return { text: WORDS.gone, tone: 'none' };
            default: return null; // off / no_boq / tool
        }
    }

    function reasonLabel(scopeName) {
        return scopeName
            ? 'Why buy it before ' + scopeName + ' starts?'
            : 'Why buy it before it has a scope?';
    }

    // The warning above Record purchase's reason box: a warning, not a block.
    function earlyWarning(scopeName) {
        return (scopeName ? scopeName + ' hasn\'t started yet.' : 'It has no scope yet.') +
            ' You can still buy it. The owner will see who bought early and why.';
    }

    // lines: items that may carry scope = { state: 'now'|'hold' }. A line with
    // no scope counts as now (nothing holds it).
    function filterLines(lines, mode) {
        const list = lines || [];
        if (mode !== 'now' && mode !== 'hold') return list.slice();
        return list.filter(l => ((l && l.scope && l.scope.state) || 'now') === mode);
    }

    // The Shopping list's Can buy now · On hold · All switch: shown only when some
    // line is held or released by a real scope (a reason other than off / no_boq /
    // tool: wr_line_state answers 'tool' before it reads the project's switch).
    const NO_SCOPE_WHY = ['off', 'no_boq', 'tool'];
    function shopSwitch(lines) {
        const list = lines || [];
        const show = list.some(l => {
            const why = l && l.scope && l.scope.why;
            return !!why && NO_SCOPE_WHY.indexOf(why) < 0;
        });
        return { show, now: filterLines(list, 'now').length, hold: filterLines(list, 'hold').length, all: list.length };
    }

    // ── Server calls (browser only) ─────────────────────────────────

    const newOp = () => (root.crypto && root.crypto.randomUUID) ? root.crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

    // The only place a wr_ function is called.
    function rpc(name, args) {
        return root.RequestsAdmin.rpc(name, args);
    }

    async function lineStates(lineIds) {
        const ids = (lineIds || []).filter(Boolean);
        if (!ids.length) return {};
        return (await rpc('wr_lines_state', { p_lines: ids })) || {};
    }

    const record = (op, body, reasons) => rpc('wr_pur_record', { p_op: op, p_body: body, p_reasons: reasons || {} });
    const correct = (op, purchaseId, body, reason, reasons) =>
        rpc('wr_pur_correct', { p_op: op, p_purchase: purchaseId, p_body: body, p_reason: reason, p_reasons: reasons || {} });
    const replace = (op, purchaseId, body, reason, reasons) =>
        rpc('wr_pur_replace', { p_op: op, p_purchase: purchaseId, p_body: body, p_reason: reason, p_reasons: reasons || {} });

    function boughtEarly(opts) {
        const o = opts || {};
        return rpc('wr_bought_early', { p_folder: o.folder || null, p_purchase: o.purchase || null });
    }

    async function counts() {
        return rpc('wr_counts');
    }

    // The Scopes nav count: items needing a scope plus phone starts not yet Seen.
    // An older server answers only needs_scope; the missing number counts as 0.
    function navCount(c) {
        return c ? (Number(c.needs_scope) || 0) + (Number(c.phone_unseen) || 0) : null;
    }

    // Scope switches team leaders made from the phone since this account's Seen:
    // the server lists the newest PHONE_STARTS_MAX only (phone_unseen counts them
    // all). null when the server has no such function yet (0126 not applied): the
    // office hides the group quietly. Any other failure is thrown.
    const PHONE_STARTS_MAX = 100;
    async function phoneStarts() {
        try { return (await rpc('wr_phone_starts')) || []; }
        catch (e) { if (serverMissing(e)) return null; throw e; }
    }

    // Mark the phone starts up to p_upto Seen; one op id per press.
    const markSeen = (op, upto) => rpc('wr_mark_seen', { p_op: op, p_upto: upto || null });

    // A pop-up form that settles a promise: the answer when it saves, null when
    // it is closed any other way (Cancel, ✕, Escape, a click outside).
    function askModal(opts) {
        const RA = root.RequestsAdmin;
        return new Promise(resolve => {
            let settled = false;
            const done = (v) => { if (!settled) { settled = true; if (obs) obs.disconnect(); resolve(v); } };
            let answer = null;
            const host = root.document && root.document.getElementById('reqModalHost');
            let obs = null;
            RA.modal(Object.assign({}, opts, {
                errorMessage,
                onSubmit: async (form) => { answer = await opts.onSubmit(form); },
                onDone: () => done(answer),
            }));
            const h = root.document.getElementById('reqModalHost') || host;
            if (h && root.MutationObserver) {
                obs = new root.MutationObserver(() => { if (!h.firstChild) done(null); });
                obs.observe(h, { childList: true });
            }
        });
    }

    // The scope choices as radio buttons: "fits" first, then BOQ order (the
    // server's order is kept within each group).
    function choiceHtml(options) {
        const esc = root.SplitView.esc;
        const list = (options || []).filter(o => o.fits).concat((options || []).filter(o => !o.fits));
        return list.map(o => '<label class="att-label att-span"><span><input type="radio" name="scope" value="' + esc(o.sub_item_id) + '"> ' +
            esc(o.label) + '</span><span class="req-muted"> ' + esc(o.cost_label || '') + (o.fits ? ' · fits this request' : '') + '</span></label>').join('');
    }

    // Tag a line with one scope (the Lines-to-tag cards' one-click picks).
    const tagLine = (op, lineId, subItemId) => rpc('wr_tag_line', { p_op: op, p_line: lineId, p_sub_item: subItemId });

    // Tag a line with the scope chosen in a form made by choiceHtml; throws if none.
    async function tagFromForm(form, lineId, op) {
        const pick = form.querySelector('input[name=scope]:checked');
        if (!pick) throw new Error('Pick a scope first.');
        await rpc('wr_tag_line', { p_op: op, p_line: lineId, p_sub_item: pick.value });
        const states = await lineStates([lineId]);
        return states[lineId] || null;
    }

    // Pick the scope an item is for and tag the line. Resolves with the line's
    // new state, or null if the pop-up is closed without saving.
    async function pickScope(lineId) {
        let options;
        try { options = (await rpc('wr_line_options', { p_line: lineId })) || []; }
        catch (e) { root.alert(errorMessage(e)); return null; }
        if (!options.length) { root.alert('This project has no scopes in its BOQ.'); return null; }
        const op = newOp();
        return askModal({
            title: WORDS.pickScope,
            sub: 'Pick the scope this item is for. It can be bought once that scope has started.',
            body: choiceHtml(options),
            submitLabel: 'Save scope',
            onSubmit: (form) => tagFromForm(form, lineId, op),
        });
    }

    // The missing reason, added once. Resolves true when saved.
    async function addReason(earlyId, scopeName) {
        const esc = root.SplitView.esc;
        const op = newOp();
        const saved = await askModal({
            title: WORDS.addReason,
            sub: 'Added once and logged. It is never edited afterwards.',
            body: '<label class="att-label att-span">' + esc(reasonLabel(scopeName || null)) +
                '<textarea class="att-input" name="reason" rows="3" maxlength="300"></textarea></label>',
            submitLabel: 'Save reason',
            onSubmit: async (form) => {
                const reason = form.reason.value.trim();
                if (reason.length < 1 || reason.length > 300) throw new Error('BAD_REASON');
                await rpc('wr_add_reason', { p_op: op, p_early: earlyId, p_reason: reason });
                return true;
            },
        });
        return saved === true;
    }

    root.WR = { WORDS, ERRORS, errorMessage, serverMissing, chip, reasonLabel, earlyWarning, filterLines, shopSwitch, newOp, rpc, lineStates,
                choiceHtml, tagFromForm, tagLine, pickScope, record, correct, replace, boughtEarly, addReason, counts, navCount, phoneStarts, PHONE_STARTS_MAX, markSeen };

    // The red "needs you" count on Requests › Scopes: items that still need a scope.
    if (root.NavCounts) {
        root.NavCounts.register('scopes', async () => {
            const c = await counts();
            return navCount(c);
        });
    }
})(typeof window !== 'undefined' ? window : globalThis);
