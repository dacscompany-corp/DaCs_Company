// ════════════════════════════════════════════════════════════════════
// Attendance → Weekly reports: the Morning progress report card (0149).
//
// The main owner turns the 7:00 AM email on or off and picks who gets it.
// Nothing changes on the server until Save. The email itself is made by the
// Edge Function progress-report-email; this card only reads and writes the
// settings (mp_setup, mp_save) and says how the last one went.
//
// Everyone else never sees the card: the server refuses them. Before 0149 is
// live nobody does. Any other error shows inside the card, and the reports
// below it work as usual.
//
// Address rules, times and refusal words come from js/site-report-core.js,
// day names from js/weekly-report-data.js.
// Outside the money model. Design: docs/superpowers/specs/
// 2026-12-24-morning-progress-report-design.md §6
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const C = () => root.SiteReportCore;
    const NEED_EMAIL = 'Add an email address first.';

    function esc(v) {
        return String(v === null || v === undefined ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    async function call(name, args) {
        const { data, error } = await (args ? root.sbClient.rpc(name, args) : root.sbClient.rpc(name));
        if (error) throw error;
        return data;
    }
    // Not the main owner, or 0149 is not on the server yet: no card at all.
    function notForThem(e) {
        const code = e && e.code, text = String((e && e.message) || e);
        return code === 'PGRST202' || code === '42883' || /(^|[^A-Z_])(MAIN_OWNER_ONLY|OFFICE_ONLY)($|[^A-Z_])/.test(text);
    }

    /** What the last line says, first that applies. The server decides what is late (late_day). */
    function statusLine(s) {
        if (s.gmail_ready !== true) return 'Gmail not set up yet';
        const why = s.problem || (s.late_day ? 'the report of ' + root.WeeklyReportData.wrDayLabel(s.late_day) + ' is not sent yet' : '');
        if (s.on && why) return 'Problem: ' + why + ' · will try again';
        return s.last_sent_at ? 'Last sent: ' + C().stampLabel(s.last_sent_at) : 'Not sent yet';
    }

    // s = { setup, on, list, text, msg, bad, busy, error }: setup is what the server has, on and list what the card shows.
    function changed(s) { return s.on !== !!s.setup.on || s.list.join() !== s.setup.to.join(); }

    function cardHtml(s) {
        const max = C().EMAIL_MAX;
        const head = '<h3 class="mr-t">Morning progress report</h3>';
        if (!s.setup) {
            return '<section class="dr-side mr-card">' + head + '<div class="dr-why" role="alert">' + esc(s.error) + '</div>' +
                '<button type="button" class="dr-btn ghost" data-mr="retry">Try again</button></section>';
        }
        const status = statusLine(s.setup);
        const tone = /^Last sent/.test(status) ? 'g' : /^Problem/.test(status) ? 'r' : 'k';
        const rows = s.list.length
            ? s.list.map((e, i) => '<div class="dr-addr"><span>' + esc(e) + '</span><button type="button" class="dr-x" data-mr="remove" data-i="' + i +
                '" aria-label="Remove ' + esc(e) + '">✕</button></div>').join('')
            : '<div class="dr-meta">No addresses yet.</div>';
        const add = s.list.length < max
            ? '<div class="dr-row"><input type="text" inputmode="email" class="att-input" data-mr="text" maxlength="254" autocomplete="email" placeholder="Type an email…" ' +
                'aria-label="Email address" value="' + esc(s.text) + '"><button type="button" class="dr-btn ghost" data-mr="add">Add</button></div>'
            : '<div class="dr-meta">' + esc(C().ERRORS.TOO_MANY_EMAILS) + '</div>';
        const note = s.msg || (changed(s) ? 'Not saved yet. Press Save.' : '');
        return '<section class="dr-side mr-card" aria-label="Morning progress report">' + head +
            '<div class="mr-on"><button type="button" class="att-switch" role="switch" aria-checked="' + s.on + '" aria-label="Send the morning progress report" data-mr="switch">' +
              '<span class="att-switch-track"></span><strong>' + (s.on ? 'On' : 'Off') + '</strong></button>' +
              '<span>Every morning at 7:00, Monday-Saturday</span></div>' +
            '<div class="dr-side-hd mr-to"><strong>Send to</strong><span>' + s.list.length + ' of ' + max + '</span></div>' +
            '<div class="dr-addrs">' + rows + '</div>' + add +
            '<p class="dr-side-p">Each address gets worker names and site photos.</p>' +
            '<div class="mr-msg' + (s.bad ? ' is-bad' : '') + '" role="' + (s.bad ? 'alert' : 'status') + '">' + esc(note) + '</div>' +
            '<div class="mr-foot"><div class="dr-mail-st ' + tone + '"><i aria-hidden="true"></i><span>' + esc(status) + '</span></div>' +
            '<button type="button" class="dr-btn" data-mr="save"' + (s.busy ? ' disabled' : '') + '>' + (s.busy ? 'Saving…' : 'Save') + '</button></div></section>';
    }

    /** Draws the card in el. Resolves true when there is a card to show, false when it is not for this account. */
    async function mount(el) {
        const s = { setup: null, on: false, list: [], text: '', msg: '', bad: false, busy: false, error: '' };
        const paint = (focus) => {
            el.innerHTML = cardHtml(s);
            const at = focus && el.querySelector('[data-mr="' + focus + '"]');
            if (at) at.focus();
        };
        const say = (msg, bad) => { s.msg = msg; s.bad = !!bad; };

        async function load() {
            try {
                const d = await call('mp_setup');
                s.setup = Object.assign({}, d, { to: d.to || [] });
                s.on = !!d.on; s.list = s.setup.to.slice(); s.error = '';
            } catch (e) {
                if (notForThem(e)) { el.innerHTML = ''; return false; }
                console.error('morning report card:', e);
                s.error = C().errorText(e);
            }
            paint();
            return true;
        }
        // What is typed in the box joins the list. false: it cannot, and the card says why.
        function takeTyped() {
            const r = C().addEmails(s.list, s.text);
            if (r.bad || r.tooMany) { say(r.bad ? 'Check this email address: ' + r.bad : C().ERRORS.TOO_MANY_EMAILS, true); return false; }
            s.list = r.list; s.text = '';
            return true;
        }
        async function save() {
            say('');
            if (!takeTyped()) { paint('text'); return; }
            if (s.on && !s.list.length) { say(NEED_EMAIL, true); paint('text'); return; }
            s.busy = true; paint();
            try {
                const r = await call('mp_save', { p_on: s.on, p_emails: s.list });
                s.setup = Object.assign({}, s.setup, { on: r.on, to: r.to, saved: true });
                s.on = r.on; s.list = r.to.slice();
                say('Saved.');
            } catch (e) {
                console.error('morning report card: save', e);
                say(/EMAIL_NEEDED/.test(String(e && e.message)) ? NEED_EMAIL : C().errorText(e) + ' Not saved yet.', true);
            }
            s.busy = false; paint('save');
        }

        el.addEventListener('input', (e) => { if (e.target.dataset.mr === 'text') s.text = e.target.value; });
        el.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' || e.target.dataset.mr !== 'text' || s.busy) return;
            e.preventDefault();
            say(''); takeTyped(); paint('text');
        });
        el.addEventListener('click', (e) => {
            const b = e.target.closest('button[data-mr]');
            if (!b || b.disabled || s.busy) return undefined;
            const what = b.dataset.mr;
            if (what === 'retry') return load();
            if (what === 'save') return save();
            say('');
            if (what === 'switch') s.on = !s.on;
            else if (what === 'remove') s.list.splice(Number(b.dataset.i), 1);
            else if (what === 'add') takeTyped();
            paint(what === 'switch' ? 'switch' : 'text');
            return undefined;
        });
        return load();
    }

    const api = { mount, statusLine };
    root.MorningReport = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
