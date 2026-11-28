// ════════════════════════════════════════════════════════════════════
// Work Readiness (0124) — the words and two pure helpers.
// The only browser file allowed to call wr_* functions (tests/work-readiness.test.js
// fences it). Reads and points only: it moves no money.
// ════════════════════════════════════════════════════════════════════
(function () {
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
        addReason: 'Add reason',
        title: 'Work readiness',
    };

    // state: one line's readiness as the server reports it
    //   { state, why, scope_name } → { text, tone } or null (nothing to show).
    // Tones are the office's existing pill tones (split-view.js PILL): gold, check, red.
    function chip(state) {
        if (!state) return null;
        const key = state.why || state.state;
        if (state.state === 'hold' || key === 'needs_scope' || key === 'pick_scope' || key === 'gone') {
            if (key === 'needs_scope') return { text: WORDS.needsScope, tone: 'gold' };
            if (key === 'pick_scope') return { text: WORDS.pickScope, tone: 'gold' };
            if (key === 'gone') return { text: WORDS.gone, tone: 'red' };
            return { text: WORDS.onHold + (state.scope_name ? ' · ' + state.scope_name : ''), tone: 'gold' };
        }
        if (state.state === 'started') return { text: state.scope_name || WORDS.started, tone: 'check' };
        return null; // off / no_boq / tool
    }

    function reasonLabel(scopeName) {
        return scopeName
            ? 'Why buy it before ' + scopeName + ' starts?'
            : 'Why buy it before it has a scope?';
    }

    window.WR = { WORDS, chip, reasonLabel };
})();
