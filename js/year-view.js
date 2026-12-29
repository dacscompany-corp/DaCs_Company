// ══════════════════════════════════════════════════════
// THE YEAR SWITCH: every January the office screens start fresh
// ══════════════════════════════════════════════════════
// One year is picked for all office screens (the button beside the bell).
// A record shows in every year it was active: an expense in the year of its own
// date, a project from the year it started until the year it finished.
//
// Display only. Nothing here moves, deletes or saves anything, and no money
// function may read the year (tests/money-math.test.js fences it): screens ask
// which rows to DRAW and leave the loaded lists whole.
// Spec: docs/superpowers/specs/2026-12-28-year-switch-design.md
(function (root) {
    'use strict';

    const FIRST = 2026;                     // the system's first year
    const MANILA_MS = 8 * 60 * 60 * 1000;   // UTC+8, no daylight saving

    function create(opts) {
        const now = (opts && opts.now) || (() => Date.now());
        const listeners = [];
        let picked = null;                  // null = follow this year
        let last = null;                    // the year the screens were last told about

        const yearAt = ms => new Date(ms + MANILA_MS).getUTCFullYear();
        const thisYear = () => Math.max(FIRST, yearAt(now()));
        const year = () => (picked === null ? thisYear() : picked);
        const isPast = () => year() < thisYear();
        function years() {
            const out = [];
            for (let y = thisYear(); y >= FIRST; y--) out.push(y);
            return out;
        }

        // Milliseconds for anything the app stores as a date, or null.
        // A plain day ('2026-12-31', '2026-12-31T08:00') is read as a Manila day.
        function msOf(v) {
            if (v === null || v === undefined || v === '') return null;
            let ms;
            if (typeof v === 'string') {
                const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
                const zoned = /:\d{2}.*(Z|[+-]\d{2}:?\d{2})$/.test(v);
                ms = m && !zoned ? Date.UTC(+m[1], +m[2] - 1, +m[3]) - MANILA_MS : new Date(v).getTime();
            } else if (typeof v.toMillis === 'function') ms = v.toMillis();
            else if (typeof v.toDate === 'function') ms = v.toDate().getTime();
            else if (typeof v.seconds === 'number') ms = v.seconds * 1000;
            else ms = new Date(v).getTime();
            return Number.isFinite(ms) ? ms : null;
        }
        const yearOf = v => { const ms = msOf(v); return ms === null ? 0 : yearAt(ms); };
        // Never outside the years the button lists, so no record is in no year.
        const clamp = y => Math.min(thisYear(), Math.max(FIRST, y));

        // The first and last year a record shows in. No end = not finished.
        function span(start, end) {
            const s = yearOf(start), e = yearOf(end);
            const from = s ? clamp(s) : FIRST;
            return { from: from, to: e ? Math.max(from, clamp(e)) : thisYear() };
        }
        function shownIn(start, end, y) {
            const at = y || year(), p = span(start, end);
            return p.from <= at && at <= p.to;
        }
        // A one-day record. With no date it shows in every year.
        const shownOn = (date, y) => shownIn(date, date, y);

        function split(list, startOf, endOf) {
            const shown = [], hidden = [];
            let see = 0;
            (list || []).forEach(x => {
                const start = startOf(x), end = endOf ? endOf(x) : start;
                if (shownIn(start, end)) { shown.push(x); return; }
                hidden.push(x);
                const p = span(start, end);
                const near = p.to < year() ? p.to : p.from;
                if (!see || Math.abs(near - year()) < Math.abs(see - year())) see = near;
            });
            return { shown: shown, hidden: hidden, see: see };
        }
        function earliest() {
            let best = null, bestMs = null;
            Array.prototype.forEach.call(arguments, v => {
                const ms = msOf(v);
                if (ms !== null && (bestMs === null || ms < bestMs)) { best = v; bestMs = ms; }
            });
            return best;
        }

        const defaultDay = todayKey => (isPast() ? year() + '-12-31' : todayKey);

        // "4 more projects are in other years.  See 2026"
        function note(s, one, many) {
            const n = s && s.hidden ? s.hidden.length : 0;
            if (!n) return '';
            return '<p class="yv-note">' + n + ' more ' + (n === 1 ? one + ' is in another year.' : many + ' are in other years.')
                + ' <button type="button" class="yv-link" data-yv-year="' + s.see + '">See ' + s.see + '</button></p>';
        }

        // "From 2026" on a project that started before the year picked, else ''.
        function fromTag(start) {
            const s = yearOf(start);
            return s && clamp(s) < year() ? 'From ' + clamp(s) : '';
        }

        // Returns the way to stop listening.
        function onChange(fn) {
            listeners.push(fn);
            return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
        }
        function tell() {
            if (last === null) { last = year(); return false; }
            if (last === year()) return false;
            last = year();
            listeners.slice().forEach(fn => { try { fn(last); } catch (e) { console.error('year switch:', e); } });
            return true;
        }
        function set(y) {
            const want = Number(y);
            if (!years().includes(want)) return false;
            tell();                          // a New Year that passed unnoticed counts first
            picked = want === thisYear() ? null : want;
            return tell();
        }
        last = year();

        return { FIRST: FIRST, thisYear: thisYear, year: year, isPast: isPast, years: years, yearOf: yearOf,
                 shownIn: shownIn, shownOn: shownOn, split: split, earliest: earliest, defaultDay: defaultDay,
                 note: note, fromTag: fromTag, onChange: onChange, set: set, tell: tell };
    }

    // ── The button, the strip and the late-entry line ───────────────
    // Screens the year changes. Anything else shows the button greyed.
    const VIEWS = ['dacsPortal', 'boqBuilder', 'expReports', 'expOverhead', 'reimbursements',
        'pmProjects', 'pmReports', 'pmCashAdvances', 'pmSharing', 'warrantyFund', 'terminationRequests',
        'quoteList', 'attToday', 'attReports', 'attWeekly', 'attRewards', 'dailyReports', 'reqPurchasing'];
    // Release 2: these still show every year.
    const LATER = ['dashboard', 'appointments', 'analytics', 'feedback', 'reqQueue', 'reqBatches',
        'wpBoard', 'wpMeetings', 'consBatch', 'consUrgent', 'consBatchHistory'];
    // These redraw themselves, so an open project or report is left as it is.
    const SOFT = ['dacsPortal', 'boqBuilder'];

    function screen(Y) {
        const doc = root.document;
        let view = '', open = false;
        const $ = id => doc.getElementById(id);
        const CAL = '<svg class="yv-cal" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
        const CHEV = '<svg class="yv-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

        function paint() {
            const host = $('yearViewHost'), strip = $('yearViewStrip');
            const on = VIEWS.includes(view), past = Y.isPast(), y = Y.year();
            if (!on) open = false;
            if (host) {
                const why = on ? 'Change year' : LATER.includes(view) ? 'This screen shows every year for now' : 'Same in every year';
                host.innerHTML = '<button type="button" class="yv-btn' + (past ? ' is-past' : '') + '" data-yv-toggle title="' + why + '"'
                    + ' aria-label="Year ' + y + '. ' + why + '" aria-haspopup="true" aria-expanded="' + open + '"' + (on ? '' : ' disabled') + '>' + CAL + '<span>' + y + '</span>' + CHEV + '</button>'
                    + '<div class="yv-menu"' + (open ? '' : ' hidden') + '>'
                    + Y.years().map(v => '<button type="button" class="yv-opt' + (v === y ? ' is-on' : '') + '" data-yv-year="' + v + '" aria-pressed="' + (v === y) + '">'
                        + v + '<small>' + (v === Y.thisYear() ? 'This year' : 'Past year') + '</small></button>').join('')
                    + '<p class="yv-hint">Every year stays here for good. Late entries are always allowed.</p></div>';
            }
            if (strip) {
                strip.hidden = !(on && past);
                strip.innerHTML = strip.hidden ? '' : '<span>You’re looking at <b>' + y + '</b>, a past year. You can still add or fix ' + y
                    + ' records, and they stay in ' + y + '.</span><button type="button" data-yv-year="' + Y.thisYear() + '">Back to ' + Y.thisYear() + '</button>';
            }
        }
        // switchView calls this for every screen it opens.
        function viewChanged(v) { view = v; open = false; Y.tell(); paint(); }
        function pick(y) {
            open = false;
            // An answer half typed in Daily Reports asks first, as it does on every other way out.
            const dr = view === 'dailyReports' && Number(y) !== Y.year() && root.DailyReportsAdmin;
            if (dr && dr.mayLeave && !dr.mayLeave()) { paint(); return; }
            const changed = Y.set(y);
            paint();
            if (changed && !SOFT.includes(view) && typeof root.switchView === 'function') root.switchView(view);
        }
        doc.addEventListener('click', e => {
            const t = e.target && e.target.closest ? e.target : null;
            const opt = t && t.closest('[data-yv-year]');
            if (opt) { pick(opt.getAttribute('data-yv-year')); return; }
            if (t && t.closest('[data-yv-toggle]')) { open = !open; paint(); return; }
            if (open && !(t && t.closest('.yv-menu'))) { open = false; paint(); }
        });
        doc.addEventListener('keydown', e => {
            if (e.key !== 'Escape' || !open) return;
            open = false; paint();
            const b = doc.querySelector('[data-yv-toggle]'); if (b) b.focus();
        });

        // The line under a new entry's date: which year it will show in.
        function dateLine(value) {
            const y = Y.yearOf(value), at = Y.year();
            if (y && y !== at && y >= Y.FIRST) return 'This will show in ' + y + ', not in ' + at + '.';
            return Y.isPast() ? 'You’re adding to ' + at + '. Change it to the date on the receipt.' : '';
        }
        // afterId: the element the line goes under (the date box itself by default).
        function dateHint(inputId, afterId) {
            const input = $(inputId), anchor = $(afterId || inputId);
            if (!input || !anchor) return;
            let line = $(inputId + 'YearLine');
            if (!line) {
                line = doc.createElement('p');
                line.id = inputId + 'YearLine';
                line.className = 'yv-dateline';
                line.setAttribute('aria-live', 'polite');
                anchor.insertAdjacentElement('afterend', line);
                input.addEventListener('change', () => dateHint(inputId, afterId));
            }
            line.textContent = dateLine(input.value);
            line.hidden = !line.textContent;
        }
        // Editing a saved record: its own date is right, so nothing is said until it is changed.
        function clearHint(inputId) {
            const line = $(inputId + 'YearLine');
            if (line) line.hidden = true;
        }
        return { viewChanged: viewChanged, paint: paint, dateLine: dateLine, dateHint: dateHint, clearHint: clearHint };
    }

    if (typeof module !== 'undefined' && module.exports) { module.exports = { create: create, screen: screen, VIEWS: VIEWS, LATER: LATER }; return; }
    const Y = create();
    root.YearView = Object.assign(Y, screen(Y));
})(typeof window !== 'undefined' ? window : globalThis);
