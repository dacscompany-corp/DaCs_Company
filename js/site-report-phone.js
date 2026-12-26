// ════════════════════════════════════════════════════════════════════
// Site Supervisor Daily Report (0130) — the supervisor's phone screens:
// Home, the report page, the No-work sheet, the Needs tab and History.
//
// Words, labels, validation, the draft and the stored body all come from
// SiteReportCore; every server call goes through SiteReportData (this file
// never touches the database). Outside the money model: no peso anywhere.
//
// One state object S, one draw(). Text boxes update the draft in place (no
// redraw, so the keyboard stays up); taps redraw. Events are delegated on the
// host: data-act on buttons, data-f on fields. Plain ES2017 for iPhone Safari.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const C = () => root.SiteReportCore;
    const D = () => root.SiteReportData;
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const arr = (x) => (Array.isArray(x) ? x : []);

    const NO_SIGNAL = "No signal: this photo wasn't added. Try again when you have signal.";
    const BANNER = "This phone can't save drafts right now. Keep the page open until you send.";
    const INSTALL = 'Add to Home Screen: tap Share, then Add to Home Screen. Open it from the Home Screen and sign in once.';
    const STATES = ['done', 'ongoing', 'not_yet'];
    const TONE = { done: 'p-green', red: 'p-red', gold: 'p-amber', none: 'p-gray' };
    const NEED_TONE = { waiting: 'p-amber', handling: 'p-blue', done: 'p-green', cant: 'p-red', cancelled: 'p-gray' };
    const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const MON_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    // Line icons (WorkMate look). Plain strings: no <img>, nothing from the server.
    const ICONS = {
        doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
        check: '<path d="m5 12 5 5L20 7"/>',
        rain: '<path d="M20 17.6A5 5 0 0 0 18 8h-1.3A8 8 0 1 0 4 16.3"/><path d="M8 19v2M8 13v2M16 19v2M16 13v2M12 21v2M12 15v2"/>',
        clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
        back: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
        home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
        needs: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
        history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
        camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
        users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>'
    };
    const icon = (name, size, sw) => '<svg width="' + (size || 22) + '" height="' + (size || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
        (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + ICONS[name] + '</svg>';
    // The WorkMate building loader when js/wm-loader.js is on the page; a plain "…" otherwise.
    const WM = () => root.WmLoader;
    const loader = (text) => (WM() ? WM().block(text) : '<div class="sr-sub">…</div>');
    const artOf = (mode) => (WM() ? WM().art(mode) : '');

    let S = null;

    // ── small helpers ──
    function dayLabel(key) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(key || ''));
        if (!m) return '';
        return DOW[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()] + ' ' + (+m[3]) + ' ' + MON[+m[2] - 1];
    }
    // "Tuesday, 8 December 2026", from the date parts (never the device's zone).
    function dayLong(key) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(key || ''));
        if (!m) return '';
        return DOW_LONG[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()] + ', ' + (+m[3]) + ' ' + MON_LONG[+m[2] - 1] + ' ' + m[1];
    }
    function initials(name) {
        const p = String(name || '').trim().split(/\s+/).filter(Boolean);
        return ((p[0] || '').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
    }
    // "YYYY-MM-DD" plus n days, from the date parts (never toISOString).
    function addDays(key, n) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
        if (!m) return '';
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
        const p2 = (x) => String(x).padStart(2, '0');
        return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
    }
    function storage() { try { return root.localStorage; } catch (e) { return null; } }
    function isNetwork(e) {
        return !!e && (e.name === 'TypeError' || (typeof navigator !== 'undefined' && navigator.onLine === false));
    }
    function isClosed(e) {
        return !!e && (e.code === 'DAY_CLOSED' || errText(e) === C().ERRORS.DAY_CLOSED);
    }
    function errText(e) { return C().errorText(e); }
    function greeting() {
        const m = /^(\d+):\d+ (AM|PM)$/.exec(C().timeLabel(S.home.now));
        let h = m ? (+m[1] % 12) + (m[2] === 'PM' ? 12 : 0) : 12;
        return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    }
    const pill = (text, cls) => '<span class="sr-pill ' + cls + '">' + esc(text) + '</span>';
    const btn = (act, label, extra, cls) =>
        '<button type="button" class="sr-btn' + (cls ? ' ' + cls : '') + '" data-act="' + act + '"' + (extra || '') + '>' + esc(label) + '</button>';
    const attrs = (o) => Object.keys(o).map((k) => ' data-' + k + '="' + esc(o[k]) + '"').join('');
    const errs = (field) => (S.rep ? S.rep.errors : []).filter((e) => e.field === field).map((e) => '<div class="sr-why">' + esc(e.message) + '</div>').join('');
    const chip = (act, label, on, data) =>
        '<button type="button" class="sr-chip' + (on ? ' sel' : '') + '" data-act="' + act + '"' + attrs(data || {}) + '>' + esc(label) + '</button>';

    // ── drawing ──
    function draw() {
        const doc = root.document;
        let f = null, pos = null;
        try {
            const a = doc && doc.activeElement;
            if (a && a.getAttribute) f = a.getAttribute('data-f');
            if (f) pos = a.selectionStart;
        } catch (e) { /* a date box has no selection */ }
        const y = root.scrollY || 0;
        S.host.innerHTML = '<div class="sr-app sr-v-' + (S.home ? S.view : 'home') + '">' + html() + '</div>';
        try {
            if (f) {
                const el = S.host.querySelector('[data-f="' + f + '"]');
                if (el) { el.focus(); if (pos != null && el.setSelectionRange) el.setSelectionRange(pos, pos); }
            }
            if (y && root.scrollTo) root.scrollTo(0, y);
        } catch (e) { /* focus is a nicety */ }
        fillThumbs();
    }
    function html() {
        if (!S.home && S.loadError) return '<div class="sr-card sr-why">' + esc(S.loadError) + '</div>' + btn('reload', 'Reload');
        if (!S.home) return loader('Getting today ready…');
        if (S.view === 'report') return reportHTML();
        if (S.view === 'read') return readHTML();
        return homeHTML();
    }
    // The report and read-back pages: a round Back button, the title, one line under it.
    function pageHead(backAct, title, sub) {
        return '<div class="sr-ph"><button type="button" class="sr-back" data-act="' + backAct + '" aria-label="Back"><span>' + icon('back', 20, 2.2) + '</span></button>' +
            '<div class="sr-ph-t"><h1>' + esc(title) + '</h1>' + (sub ? '<div class="sr-ph-sub">' + esc(sub) + '</div>' : '') + '</div></div>';
    }

    // ═══ Home ═══
    function homeHTML() {
        const h = S.home, T = C().WORDS.tabs.supervisor;
        const name = String((h.me && h.me.name) || '').trim();
        const first = name.split(/\s+/)[0];
        let body;
        if (S.tab === 'needs') body = needsTab();
        else if (S.tab === 'history') body = historyTab();
        else body = todayTab();
        const open = arr(h.needs).filter((n) => n.status === 'waiting' || n.status === 'handling').length;
        const tabIcon = { today: 'home', needs: 'needs', history: 'history' };
        const tabs = T.map((t, i) => {
            const k = ['today', 'needs', 'history'][i];
            return '<button type="button" data-act="tab"' + attrs({ v: k }) + ' class="' + (S.tab === k ? 'on' : '') + '"' + (S.tab === k ? ' aria-current="page"' : '') + '>' +
                '<span class="sr-tab-ic">' + icon(tabIcon[k], 24) + (k === 'needs' && open ? '<span class="sr-badge">' + open + '</span>' : '') + '</span>' + esc(t) + '</button>';
        }).join('');
        const top = (name ? '<div class="sr-top"><span class="sr-av" aria-hidden="true">' + esc(initials(name)) + '</span>' +
            '<div><div class="sr-me">' + esc(name) + '</div><div class="sr-role">Site Supervisor</div></div></div>' : '') +
            '<div class="sr-hello">' + esc(greeting() + (first ? ', ' + first : '')) + '</div>' +
            '<h1 class="sr-date">' + esc(dayLong(h.day)) + '</h1>';
        return top + (S.msg ? '<div class="sr-card sr-why">' + esc(S.msg) + '</div>' : '') + body +
            '<nav class="sr-tabs" aria-label="Site Report">' + tabs + '</nav>' + (S.sheet ? noWorkSheet() : '') + (S.nf && S.nfCtx === 'home' ? '<div class="sr-sheet">' + needForm('home') + '</div>' : '');
    }
    // ── Target completion bar (0134) ──
    // Calendar days from the site's start to its target date, never the BOQ %;
    // the numbers and words come from C().targetBar. Plain strings, nothing from
    // the server inside the SVG. The animation stops for reduced motion (CSS).
    const CW_BODY = '<path d="M13 21 L10.5 28" stroke="#E07A1F" stroke-width="3.2" stroke-linecap="round"/>' +
        '<path d="M15 31 L13.5 41 M20 31 L22 41" stroke="#33414F" stroke-width="3.6" stroke-linecap="round"/>' +
        '<rect x="10.5" y="40.5" width="6" height="3.5" rx="1.2" fill="#1B1B19"/><rect x="19.5" y="40.5" width="6.5" height="3.5" rx="1.2" fill="#1B1B19"/>' +
        '<rect x="11" y="18" width="13" height="14.5" rx="3.5" fill="#F28C28"/><path d="M11.5 26 H23.5" stroke="#FFF3D6" stroke-width="1.6"/>' +
        '<circle cx="18" cy="13" r="4.4" fill="#E2B48A"/><path d="M12.6 11.6 a5.4 5.4 0 0 1 10.8 0 z" fill="#F2C46B"/>' +
        '<rect x="11.6" y="10.8" width="13.6" height="2" rx="1" fill="#F2C46B"/>';
    const CW_ARM = '<path d="M22 20.5 L29 21" stroke="#E07A1F" stroke-width="3.2" stroke-linecap="round"/>' +
        '<path d="M29.5 22.5 L29.5 12" stroke="#8A5A2B" stroke-width="1.8" stroke-linecap="round"/>' +
        '<circle cx="29.5" cy="21" r="1.9" fill="#E2B48A"/><rect x="26" y="9" width="8" height="4" rx="1" fill="#D9DCD3"/>';
    const CW_POST = '<rect x="29.5" y="30.5" width="4" height="13.5" rx="1" fill="#B07A45"/>';
    const CW_HIT = '<path d="M35.5 28 L38.5 25.5 M36 30.5 L39.5 30.5 M34.5 26.5 L35 23.5"/>';
    const CW_SWEAT = '<path class="sr-cw-sweat" d="M10 9 q-1.8 2.6 0 3.6 q1.8 -1 0 -3.6z" fill="#CFE8FF"/>';
    const TB_FLAG = '<svg class="sr-tb-flag" width="12" height="22" viewBox="0 0 12 22" aria-hidden="true" focusable="false">' +
        '<path d="M1.5 1 V22" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><path d="M2.3 1.5 L11 5 L2.3 8.5 z" fill="#fff"/></svg>';
    const TB_CONE = '<svg class="sr-tb-cone" width="16" height="20" viewBox="0 0 16 20" aria-hidden="true" focusable="false">' +
        '<path d="M8 1 L13.5 17 H2.5 Z" fill="#F28C28"/><path d="M5.6 8 H10.4 L11.3 10.6 H4.7 Z" fill="#fff"/><rect x="0.5" y="17" width="15" height="3" rx="1" fill="#F28C28"/></svg>';
    function tbWorker(state, pct) {
        const svg = (pos, inner) => '<svg class="sr-cw" width="40" height="44" viewBox="0 0 40 44" aria-hidden="true" focusable="false" style="' + pos + '">' + inner + '</svg>';
        if (state === 'before') return svg('left:-4px', '<g class="sr-cw-idle">' + CW_BODY + '</g><g class="sr-cw-rest">' + CW_ARM + '</g>');
        const fast = state === 'run' ? '' : ' sr-cw-fast';
        const pos = state === 'late' ? 'right:18px' : 'left:clamp(0px, calc(' + Number(pct || 0) + '% - 34px), calc(100% - 54px))';
        return svg(pos, '<g class="sr-cw-bob' + fast + '">' + CW_BODY + '</g>' + (state === 'late' ? CW_SWEAT : '') + CW_POST +
            '<g class="sr-cw-arm' + fast + '">' + CW_ARM + '</g>' +
            '<g class="sr-cw-hit' + fast + '" stroke="#FFF3D6" stroke-width="1.4" stroke-linecap="round" fill="none">' + CW_HIT + '</g>');
    }
    function targetBarHtml(s) {
        const b = C().targetBar(s, S.home && S.home.day);
        const head = '<div class="sr-tb-head"><span class="sr-tb-k">Target completion</span><span class="sr-tb-d">' + esc(b.target) + '</span></div>';
        if (b.state === 'none') {
            return '<div class="sr-tb is-none" data-tb="none">' + head +
                '<div class="sr-tb-stage" role="img" aria-label="' + esc(b.label) + '"><div class="sr-tb-track"></div>' + TB_CONE + '</div>' +
                '<div class="sr-tb-note">' + esc(b.note) + '</div></div>';
        }
        const fill = b.state === 'before' ? '' : '<div class="sr-tb-fill' + (b.state === 'late' ? ' is-stopped' : '') + '" style="width:' + Number(b.pct) + '%"></div>';
        return '<div class="sr-tb is-' + b.state + '" data-tb="' + b.state + '">' + head +
            '<div class="sr-tb-stage" role="img" aria-label="' + esc(b.label) + '"><div class="sr-tb-track">' + fill + '</div>' + TB_FLAG + tbWorker(b.state, b.pct) + '</div>' +
            '<div class="sr-tb-foot"><span>' + esc(b.left) + '</span><span class="sr-tb-left">' + esc(b.right) + '</span></div></div>';
    }
    // A report still to send is the big green card; any other site is a white row.
    function siteCard(s, i) {
        const ch = C().statusChip(s);
        const W = C().WORDS;
        if (s.status === 'not_sent' || s.status === 'late') {
            return '<div class="sr-hero" data-site-card="' + i + '">' +
                '<button type="button" class="sr-hero-go" data-act="open"' + attrs({ site: i }) + '>' +
                '<span class="sr-hero-ic">' + icon('doc', 26, 2.2) + '</span>' +
                '<span class="sr-hero-t"><span class="sr-hero-k">' + esc(W.title) + '</span><span class="sr-hero-s">' + esc(s.name) + '</span></span>' + icon('arrow', 22, 2.4) + '</button>' +
                targetBarHtml(s) +
                '<div class="sr-hero-foot">' + pill(ch.text, TONE[ch.tone] || 'p-gray') + '<span>' + esc('Due ' + C().timeLabel(S.home.due_at)) + '</span>' +
                '<a href="#" class="sr-hero-nw" data-act="nowork"' + attrs({ site: i }) + '>' + esc(W.noWork) + '</a></div></div>';
        }
        const ic = s.status === 'sent' ? '<span class="sr-row-ic">' + icon('check', 22, 2.6) + '</span>'
            : '<span class="sr-row-ic is-off">' + icon(s.status === 'no_work' ? 'rain' : 'clock', 22) + '</span>';
        const go = s.status === 'not_expected' ? W.startReport : 'Open';
        return '<div class="sr-row" data-site-card="' + i + '">' + ic +
            '<div class="sr-row-t"><div class="sr-row-n">' + esc(s.name) + '</div>' + (ch.text ? '<div class="sr-row-s">' + esc(ch.text) + '</div>' : '') + '</div>' +
            (s.status === 'sent' || s.status === 'no_work' || s.status === 'not_expected' ? '<button type="button" class="sr-row-go" data-act="open"' + attrs({ site: i }) + '>' + esc(go) + '</button>' : '') + '</div>';
    }
    function needRow(n, cancel, showSite) {
        const W = C();
        const sub = [n.needed_by ? 'Needed ' + dayLabel(n.needed_by) : '', W.needLine(n)].filter(Boolean).join(' · ');
        return '<div class="sr-need"><div class="sr-r"><span>' + esc(n.title) + '</span>' +
            pill(W.NEED_STATUSES[n.status] || '', NEED_TONE[n.status] || 'p-gray') + '</div>' +
            '<div class="sr-sub">' + (showSite && n.site ? esc(n.site.name) + ' · ' : '') + esc(sub) + '</div>' +
            (cancel && n.status === 'waiting' ? '<button type="button" class="sr-link-btn" data-act="cancel-need"' + attrs({ id: n.id }) + '>Cancel</button>' : '') + '</div>';
    }
    function todayTab() {
        const h = S.home, W = C().WORDS;
        const sites = arr(h.sites);
        let out = '';
        const guide = C().showInstallGuide({
            ua: typeof navigator !== 'undefined' ? navigator.userAgent : '', platform: typeof navigator !== 'undefined' ? navigator.platform : '',
            maxTouchPoints: typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0, standalone: standalone(), dismissed: dismissed()
        });
        if (guide) out += '<div class="sr-card sr-guide"><div class="sr-r"><span>' + esc(INSTALL) + '</span><button type="button" class="sr-x" aria-label="Dismiss" data-act="install-x">✕</button></div></div>';
        out += sites.length ? sites.map(siteCard).join('') : '<div class="sr-card sr-sub">' + esc(C().WORDS.noSite) + '</div>';
        const open = arr(h.needs).filter((n) => n.status === 'waiting' || n.status === 'handling');
        out += '<div class="sr-label">My needs from the office</div>';
        out += open.length ? '<div class="sr-card">' + open.map((n) => needRow(n, false, sites.length > 1)).join('<div class="sr-line"></div>') + '</div>' : '<div class="sr-none">None open.</div>';
        const reps = arr(h.replies);
        if (reps.length) {
            out += '<div class="sr-label">Office replies</div><div class="sr-card">' + reps.map((r) =>
                '<div class="sr-need"><div class="sr-sub">' + esc((r.site && r.site.name) || '') + ' · ' + esc(dayLabel(r.day)) + '</div><div>' + esc(r.text || r.body || '') + '</div></div>'
            ).join('<div class="sr-line"></div>') + '</div>';
        }
        out += btn('ask', W.askOffice, '', 'ghost');
        if (pushSupported()) {
            out += '<label class="sr-switch"><input type="checkbox" data-act="push"' + (S.push && S.push.on ? ' checked' : '') + '>' +
                '<span>Alerts on this phone<small>The 4:30 PM reminder and the office’s answers</small></span></label>' +
                (S.push && S.push.err ? '<div class="sr-why">' + esc(S.push.err) + '</div>' : '');
        }
        return out;
    }
    function needsTab() {
        const needs = arr(S.home.needs);
        const open = needs.filter((n) => n.status === 'waiting' || n.status === 'handling');
        const recent = needs.filter((n) => !(n.status === 'waiting' || n.status === 'handling'));
        const many = arr(S.home.sites).length > 1;
        let out = '<div class="sr-label">Open</div>';
        out += open.length ? '<div class="sr-card">' + open.map((n) => needRow(n, true, many)).join('<div class="sr-line"></div>') + '</div>' : '<div class="sr-none">None open.</div>';
        out += '<div class="sr-label">Recent</div>';
        out += recent.length ? '<div class="sr-card">' + recent.map((n) => needRow(n, false, many)).join('<div class="sr-line"></div>') + '</div>' : '<div class="sr-none">Nothing yet.</div>';
        return out + btn('ask', C().WORDS.askOffice, '', 'ghost');
    }

    // ── install guide and push ──
    function standalone() {
        try { return navigator.standalone === true || (root.matchMedia && root.matchMedia('(display-mode: standalone)').matches); } catch (e) { return false; }
    }
    function dismissed() { try { return !!S.dismissed || !!storage().getItem('sr-install-dismissed'); } catch (e) { return !!S.dismissed; } }
    function pushSupported() {
        return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in root && typeof Notification !== 'undefined' &&
            standalone() && typeof _pmSwReg === 'function' && typeof PM_VAPID_PUBLIC_KEY !== 'undefined';
    }
    async function loadPush() {
        if (!pushSupported()) return;
        const mine = S;
        try {
            const reg = await navigator.serviceWorker.getRegistration();
            const sub = reg && await reg.pushManager.getSubscription();
            const on = !!sub && await D().pushHas(sub.endpoint, 'reminder');
            if (S === mine) { S.push = { on: !!on }; draw(); }
        } catch (e) { /* the switch stays off */ }
    }
    async function togglePush(want) {
        S.push = { on: !want };
        // iOS only honours the prompt inside the tap itself: ask before any await.
        const asked = want ? Notification.requestPermission() : null;
        try {
            let reg = await _pmSwReg();
            if (!reg) throw new Error('no worker');
            if (want) {
                if ((await asked) !== 'granted') throw new Error('denied');
                const key = _pmUrlB64ToUint8(PM_VAPID_PUBLIC_KEY);
                let sub = await reg.pushManager.getSubscription();
                if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
                await D().pushSave(sub.toJSON(), 'reminder');
                S.push = { on: true };
            } else {
                const sub = await reg.pushManager.getSubscription();
                if (sub) await D().pushRemove(sub.endpoint, 'reminder');
                S.push = { on: false };
            }
        } catch (e) {
            S.push = { on: !want, err: e && e.message === 'denied' ? 'Allow notifications for this app in Settings.' : errText(e) };
        }
        draw();
    }

    // ═══ No work today (sheet) ═══
    function noWorkSheet() {
        const sh = S.sheet, N = C().NO_WORK_REASONS;
        const er = (f) => sh.errors.filter((e) => e.field === f).map((e) => '<div class="sr-why">' + esc(e.message) + '</div>').join('');
        return '<div class="sr-sheet"><div class="sr-label">' + esc(C().WORDS.noWork) + '</div><div class="sr-chips">' +
            Object.keys(N).map((k) => chip('nw-reason', N[k], sh.reason === k, { v: k })).join('') + '</div>' + er('reason') +
            '<textarea class="sr-text" data-f="nw.note" placeholder="Note" rows="2">' + esc(sh.note) + '</textarea>' + er('note') +
            (sh.error ? '<div class="sr-why">' + esc(sh.error) + '</div>' : '') +
            '<div class="sr-two">' + btn('nw-close', 'Cancel', '', 'ghost') + btn('nw-send', 'Send', sh.busy ? ' disabled' : '') + '</div></div>';
    }
    async function sendNoWork() {
        const sh = S.sheet;
        if (!sh || sh.busy) return;
        const d = { day: S.home.day, noWork: { reason: sh.reason, note: sh.note } };
        sh.errors = C().validate(d);
        sh.error = null;
        if (sh.errors.length) return draw();
        sh.busy = true; sh.op = sh.op || D().newOp(); draw();
        try {
            await D().send(sh.op, sh.system, sh.projectId, C().toBody(d));
            S.sheet = null;
            await loadHome();
        } catch (e) { sh.busy = false; sh.error = errText(e); draw(); }
    }

    // ═══ Need form (Home: raise at once; report page: kept in the draft) ═══
    function openNeedForm(ctx) {
        S.nf = { type: 'permit_pullout', title: '', neededBy: addDays(S.home.day, 1), note: '', site: '0', error: null };
        S.nfCtx = ctx;
        draw();
    }
    function needForm(ctx) {
        const f = S.nf, N = C().NEED_TYPES, sites = arr(S.home.sites);
        const act = ctx === 'home' ? ['ask-send', 'ask-close'] : ['need-add', 'need-form'];
        return '<div class="sr-card sr-form">' +
            (ctx === 'home' && sites.length > 1 ? '<select class="sr-text" data-f="nf.site">' +
                sites.map((s, i) => '<option value="' + i + '"' + (String(f.site) === String(i) ? ' selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</select>' : '') +
            '<select class="sr-text" data-f="nf.type">' + Object.keys(N).map((k) => '<option value="' + k + '"' + (f.type === k ? ' selected' : '') + '>' + esc(N[k]) + '</option>').join('') + '</select>' +
            '<input class="sr-text" data-f="nf.title" value="' + esc(f.title) + '" placeholder="What do you need?">' +
            '<label class="sr-sub">Needed by <input class="sr-text" type="date" data-f="nf.neededBy" value="' + esc(f.neededBy) + '" min="' + esc(S.home.day) + '" max="' + esc(addDays(S.home.day, 60)) + '"></label>' +
            '<textarea class="sr-text" data-f="nf.note" rows="2" placeholder="Note (optional)">' + esc(f.note) + '</textarea>' +
            '<label class="sr-add sr-nfphoto">' + esc(f.file ? f.file.name || C().WORDS.photo : C().WORDS.addPhoto) + '<input type="file" accept="image/*" hidden data-act="nf-photo"></label>' +
            (f.error ? '<div class="sr-why">' + esc(f.error) + '</div>' : '') +
            '<div class="sr-two">' + btn(act[1], 'Cancel', '', 'ghost') + btn(act[0], ctx === 'home' ? 'Ask' : 'Add', S.nfBusy ? ' disabled' : '') + '</div></div>';
    }
    function nfCheck() {
        const f = S.nf;
        const inRange = /^\d{4}-\d{2}-\d{2}$/.test(f.neededBy) && f.neededBy >= S.home.day && f.neededBy <= addDays(S.home.day, 60);
        if (!String(f.title).trim() || !inRange) { f.error = C().ERRORS.BAD_NEED; draw(); return false; }
        f.error = null;
        return true;
    }
    async function askSend() {
        if (!nfCheck() || S.nfBusy) return;
        const f = S.nf, site = arr(S.home.sites)[+f.site || 0];
        if (!site) return;
        S.nfBusy = true; f.op = f.op || D().newOp(); draw();
        try {
            if (f.file && !f.photo) f.photo = await D().uploadPhoto(S.home.owner_id, site.system, site.project_id, f.file);
            await D().raiseNeed(f.op, site.system, site.project_id, { type: f.type, title: f.title.trim(), neededBy: f.neededBy, note: f.note.trim() || null, photo: f.photo || null });
            S.nf = null; S.nfBusy = false;
            await loadHome();
        } catch (e) { S.nfBusy = false; f.error = errText(e); draw(); }
    }
    async function addPending() {
        if (!nfCheck() || S.nfBusy) return;
        const f = S.nf, rep = S.rep, d = rep.draft;
        let photo = f.photo || null;
        if (f.file && !photo) {
            S.nfBusy = true; draw();
            try { photo = f.photo = await D().uploadPhoto(S.home.owner_id, rep.system, rep.projectId, f.file); }
            catch (e) { S.nfBusy = false; f.error = isNetwork(e) ? NO_SIGNAL : errText(e); return draw(); }
            S.nfBusy = false;
        }
        d.pendingNeeds.push({ op: D().newOp(), type: f.type, title: f.title.trim(), neededBy: f.neededBy, note: f.note.trim(), photo: photo });
        S.nf = null;
        persist();
        draw();
    }

    // ═══ The report page ═══
    async function openReport(i) {
        const site = arr(S.home.sites)[i];
        if (!site) return;
        S.view = 'report';
        S.rep = { system: site.system, projectId: site.project_id, name: site.name, loading: true, errors: [], urls: {}, tried: {} };
        draw();
        await loadStart();
    }
    async function loadStart(edit) {
        const rep = S.rep;
        try {
            rep.start = await D().start(rep.system, rep.projectId);
        } catch (e) { rep.loading = false; rep.loadError = errText(e); return draw(); }
        const st = rep.start;
        rep.key = C().draftKey(S.home.me.id, rep.system, rep.projectId, st.day);
        rep.loading = false;
        rep.sent = null; rep.closed = false; rep.sendError = null; rep.errors = []; rep.draft = null;
        if (st.report && !edit) rep.sentView = true;
        else {
            rep.sentView = false;
            const d = C().loadDraft(storage(), rep.key) || C().newDraft(st);
            d.pendingNeeds = arr(d.pendingNeeds);
            C().keepKnownCrew(d, st);
            rep.draft = d;
            // Who stays on screen without "+ Add": everyone ticked since the page opened.
            rep.crewShown = d.crew.slice();
            rep.crewAll = !d.crew.length;
            persist();
        }
        draw();
    }
    function persist() {
        const rep = S.rep;
        if (!rep || !rep.draft) return;
        if (!C().saveDraft(storage(), rep.key, rep.draft) && !rep.banner) { rep.banner = true; draw(); }
    }
    function boqMatch(text) {
        const t = String(text).trim();
        const b = arr(S.rep.start.boq_items).find((x) => x.label === t);
        return b ? b.id : null;
    }
    function nameOf(id) {
        const st = S.rep.start;
        const p = arr(st.timed_in).find((x) => x.worker_id === id) || arr(st.crew_choices).find((x) => x.id === id);
        return (p && p.name) || 'Worker';
    }
    function workerList(d) {
        const gone = arr(d.workers.removed);
        const list = arr(d.workers.timed_in).filter((id) => gone.indexOf(id) < 0).map((id) => ({ kind: 'timed_in', id: id, name: nameOf(id) }));
        arr(d.workers.added).forEach((a, i) => list.push({ kind: 'added', id: i, name: a.name }));
        return list;
    }

    function reportHTML() {
        const rep = S.rep, W = C().WORDS;
        const top = pageHead('to-home', W.title, rep.name + (rep.start ? ' · ' + dayLabel(rep.start.day) : ''));
        if (rep.loading) return top + loader('Opening the report…');
        if (rep.loadError) return top + '<div class="sr-card sr-why">' + esc(rep.loadError) + '</div>';
        if (rep.sent || rep.sentView) return sentHTML(rep);
        const d = rep.draft, st = rep.start;
        const dl = '<datalist id="sr-boq">' + arr(st.boq_items).map((b) => '<option value="' + esc(b.label) + '" label="' + esc(b.group || '') + '"></option>').join('') + '</datalist>';
        return top + (rep.banner ? '<div class="sr-card sr-why" role="alert">' + esc(BANNER) + '</div>' : '') + dl +
            workSection(d) + photosSection(d) + workersSection(d) + problemsSection(d) + visitorsSection(d) + safetySection(d) +
            tomorrowSection(d) + needsSection(d) + sendBlock() + (rep.sending ? sendingHTML(rep) : '');
    }
    // Sent (or opened after it was sent): the worker cheers in front of the finished house.
    function sentHTML(rep) {
        const W = C().WORDS;
        const r = rep.sent ? { sent_at: rep.sent.at, kind: 'report' } : rep.start.report;
        const noWork = r.kind === 'no_work';
        const sub = rep.name + ' · ' + (noWork ? W.statuses[3] : W.statuses[1] + ' ' + C().timeLabel(r.sent_at));
        return '<div class="sr-done"><div class="sr-done-hero" role="status">' + artOf(rep.sent ? 'cheer' : 'rest') +
            '<div><h1>' + esc(noWork ? W.noWork : 'Report sent') + '</h1><div class="sr-done-sub">' + esc(sub) + '</div>' +
            (noWork && r.body ? '<div class="sr-done-sub">' + esc((C().NO_WORK_REASONS[r.body.reason] || '') + (r.body.note ? ' · ' + r.body.note : '')) + '</div>' : '') +
            '</div></div><div class="sr-done-acts">' + btn('to-home', 'Back to Today') +
            btn('edit', noWork ? "Start today's report" : 'Edit report', '', 'ghost') + '</div></div>';
    }
    // While the report goes to the office: the loader over the page (the form stays underneath).
    function sendingHTML(rep) {
        return '<div class="sr-sending wm-green" role="status" aria-live="polite"><div class="sr-sending-card">' + artOf('work') +
            '<div class="sr-sending-t">Sending your report</div><div class="sr-sending-s">' + esc(rep.name) + '</div>' +
            (WM() ? WM().bars(24) : '') + '</div></div>';
    }
    function workSection(d) {
        const S_ = C().WORDS.workStates, R = C().REASONS, W = C().WORDS;
        const rows = d.work.map((w, i) => {
            const seg = STATES.map((s, k) => '<button type="button" data-act="ws"' + attrs({ i: i, v: s }) + ' class="' + (w.state === s ? 'sel' + (s === 'not_yet' ? ' bad' : '') : '') + '"' +
                ' aria-pressed="' + (w.state === s) + '">' + esc(S_[k]) + '</button>').join('');
            return '<div class="sr-work"><div class="sr-r"><input class="sr-in" list="sr-boq" data-f="work.' + i + '.text" value="' + esc(w.text) + '" placeholder="What was done?">' +
                '<button type="button" class="sr-x" aria-label="Remove" data-act="work-del"' + attrs({ i: i }) + '>✕</button></div>' +
                '<div class="sr-seg" role="group">' + seg + '</div>' +
                (w.state === 'not_yet' ? '<div class="sr-chips">' + Object.keys(R).map((k) => chip('wr', R[k], w.reason === k, { i: i, v: k })).join('') + '</div>' +
                    '<input class="sr-in" data-f="work.' + i + '.note" value="' + esc(w.note) + '" placeholder="Why? (short note)">' : '') + '</div>';
        }).join('<div class="sr-line"></div>');
        return '<div class="sr-label">' + esc(W.sections[0]) + (S.rep.start.plan_from ? ' <em>· from ' + esc(dayLabel(S.rep.start.plan_from)) + "'s plan</em>" : '') + '</div>' +
            '<div class="sr-card">' + rows + (rows ? '<div class="sr-line"></div>' : '') +
            '<button type="button" class="sr-link-btn sr-plus" data-act="work-add">' + esc(W.addOther) + '</button>' + errs('work') + '</div>';
    }
    function photosSection(d) {
        const rep = S.rep;
        const tiles = d.photos.map((p, i) => '<span class="sr-photo" data-path="' + esc(p) + '">' +
            (rep.urls[p] ? '<img src="' + esc(rep.urls[p]) + '" alt="">' : '') + '<button type="button" class="sr-x" aria-label="Remove" data-act="photo-del"' + attrs({ i: i }) + '>✕</button></span>').join('');
        return '<div class="sr-label">' + esc(C().WORDS.sections[1]) + '</div><div class="sr-photos">' + tiles +
            (d.photos.length < 6 ? '<label class="sr-add" aria-label="Add photo">' + icon('camera', 24) + 'Add<input type="file" accept="image/*" multiple hidden data-act="photo"></label>' : '') + '</div>' +
            (rep.photoMsg ? '<div class="sr-why">' + esc(rep.photoMsg) + '</div>' : '') + errs('photos');
    }
    function workersSection(d) {
        const rep = S.rep, W = C().WORDS, list = workerList(d);
        const names = list.slice(0, 4).map((x) => x.name.split(' ')[0]).join(', ') + (list.length > 4 ? ' +' + (list.length - 4) : '');
        let out = '<div class="sr-label">' + esc(W.sections[2]) + '</div><div class="sr-card"><div class="sr-workers"><span class="sr-row-ic">' + icon('users', 22) + '</span>' +
            '<div class="sr-workers-t"><div class="sr-workers-n">' + list.length + ' timed in</div>' +
            '<div class="sr-sub">' + esc(names) + (names ? ' · ' : '') + '<button type="button" class="sr-link-btn" data-act="change-workers">' + esc(W.change) + '</button></div></div>' +
            '<button type="button" class="sr-pill ' + (rep.workersOk ? 'p-green' : 'p-gray') + '" data-act="wcorrect" aria-pressed="' + !!rep.workersOk + '">' + esc(W.correct) + '</button></div>';
        if (rep.changing) {
            const have = {};
            list.forEach((x) => { if (x.kind === 'timed_in') have[x.id] = 1; });
            arr(d.workers.added).forEach((a) => { if (a.worker_id) have[a.worker_id] = 1; });
            out += '<div class="sr-line"></div>' + list.map((x) => '<div class="sr-r"><span>' + esc(x.name) + '</span><button type="button" class="sr-x" aria-label="Remove" data-act="w-del"' + attrs({ k: x.kind, id: x.id }) + '>✕</button></div>').join('');
            const gone = arr(d.workers.removed);
            out += gone.map((id) => '<div class="sr-r sr-sub"><span>' + esc(nameOf(id)) + '</span><button type="button" class="sr-link-btn" data-act="w-back"' + attrs({ id: id }) + '>Add back</button></div>').join('');
            out += '<div class="sr-r"><select class="sr-in" data-f="wsel"><option value="">Add a crew member</option>' +
                arr(rep.start.crew_choices).filter((c) => !have[c.id]).map((c) => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join('') + '</select>' +
                '<button type="button" class="sr-link-btn" data-act="w-add">Add</button></div>' +
                '<div class="sr-r"><input class="sr-in" data-f="wname" placeholder="Or type a name" value="' + esc(rep.wname || '') + '"><button type="button" class="sr-link-btn" data-act="w-addname">Add</button></div>';
        }
        return out + errs('workers') + '</div>';
    }
    function problemsSection(d) {
        const P = C().PROBLEM_TAGS, B = C().PROBLEM_BOXES, pr = d.problems;
        // No materials / Waiting for permit each open a required box (owner, 8 Dec 2026).
        const boxes = Object.keys(B).filter((t) => pr.tags.indexOf(t) >= 0).map((t) =>
            '<label class="sr-pbox-l" for="sr-pb-' + B[t].field + '">' + esc(B[t].label) + '</label>' +
            '<input class="sr-in sr-pbox" id="sr-pb-' + B[t].field + '" data-f="problems.' + B[t].field + '" maxlength="300" value="' + esc(pr[B[t].field] || '') + '" placeholder="' +
            esc(t === 'no_materials' ? 'What materials, how many?' : 'Which permit?') + '">').join('');
        return '<div class="sr-label">' + esc(C().WORDS.sections[3]) + '</div><div class="sr-chips">' +
            Object.keys(P).map((k) => chip('ptag', P[k], pr.tags.indexOf(k) >= 0, { v: k })).join('') + '</div>' + boxes +
            '<textarea class="sr-text" data-f="problems.note" rows="2" placeholder="Note (optional)">' + esc(pr.note) + '</textarea>' + errs('problems');
    }
    function visitorsSection(d) {
        return '<div class="sr-label">' + esc(C().WORDS.sections[4]) + '</div>' +
            '<textarea class="sr-text" data-f="visitors" rows="2" placeholder="One per line">' + esc(d.visitors.join('\n')) + '</textarea>' + errs('visitors');
    }
    function safetySection(d) {
        return '<div class="sr-label">' + esc(C().WORDS.sections[5]) + '</div><div class="sr-sub sr-q">' + esc(C().WORDS.safetyQuestion) + '</div><div class="sr-chips">' +
            chip('safe', 'No', !d.safety.incident, { v: 'no' }) + chip('safe', 'Yes', d.safety.incident, { v: 'yes' }) + '</div>' +
            (d.safety.incident ? '<textarea class="sr-text" data-f="safety.note" rows="2" placeholder="What happened?">' + esc(d.safety.note) + '</textarea>' : '') + errs('safety');
    }
    function planRows(d) {
        return d.plan.map((p, i) => {
            const why = C().planWhy(p);
            return '<div class="sr-r sr-plan"><div class="sr-plan-t"><input class="sr-in" list="sr-boq" data-f="plan.' + i + '.text" value="' + esc(p.text) + '" placeholder="Work planned">' +
                (why ? '<span class="sr-plan-why" data-plan-why="' + i + '">' + esc(why) + '</span>' : '') +
                '</div><button type="button" class="sr-x" aria-label="Remove" data-act="plan-del"' + attrs({ i: i }) + '>✕</button></div>';
        }).join('');
    }
    // "4 workers · same as Tue 23 Dec" until the crew is changed.
    function crewLine(d) {
        if (!d.crew.length) return '';
        return d.crew.length + (d.crew.length === 1 ? ' worker' : ' workers') + (d.crewFrom ? ' · same as ' + dayLabel(d.crewFrom) : '');
    }
    function tomorrowSection(d) {
        const W = C().WORDS, rep = S.rep, line = crewLine(d);
        const all = arr(rep.start.crew_choices), first = all.filter((c) => rep.crewShown.indexOf(c.id) >= 0);
        const rest = all.filter((c) => rep.crewShown.indexOf(c.id) < 0);
        const who = (c) => chip('crew', c.name, d.crew.indexOf(c.id) >= 0, { id: c.id });
        return '<div class="sr-label">' + esc(W.sections[6]) + '</div><div class="sr-card"><div data-sr-plan>' + planRows(d) + '</div>' +
            '<button type="button" class="sr-link-btn sr-plus" data-act="plan-add">+ Add work</button>' + errs('plan') + '</div>' +
            '<div class="sr-label">' + esc(W.sections[7]) + '</div>' + (line ? '<div class="sr-sub sr-q">' + esc(line) + '</div>' : '') + '<div class="sr-chips">' + first.map(who).join('') +
            (rep.crewAll ? rest.map(who).join('') : rest.length ? '<button type="button" class="sr-chip sr-chip-add" data-act="crew-more">+ Add</button>' : '') + '</div>' + errs('crew');
    }
    function needsSection(d) {
        const rep = S.rep, today = arr(rep.start.needs_today);
        return '<div class="sr-label">' + esc(C().WORDS.sections[8]) + '</div>' +
            (today.length ? '<div class="sr-card">' + today.map((n) => needRow(n, false, false)).join('<div class="sr-line"></div>') + '</div>' : '') +
            (d.pendingNeeds.length ? '<div class="sr-card">' + d.pendingNeeds.map((n, i) => '<div class="sr-r"><span>' + esc(n.title) + '</span><button type="button" class="sr-x" aria-label="Remove" data-act="need-del"' + attrs({ i: i }) + '>✕</button></div>' +
                '<div class="sr-sub">' + esc(C().NEED_TYPES[n.type] || '') + ' · ' + esc(dayLabel(n.neededBy)) + '</div>').join('<div class="sr-line"></div>') + '</div>' : '') +
            (S.nf && S.nfCtx === 'report' ? needForm('report') : '<button type="button" class="sr-link-btn sr-plus" data-act="need-form">+ ' + esc(C().WORDS.askOffice) + '</button>');
    }
    // The send bar stays at the bottom of the screen: what stops the send, then the button.
    function sendBlock() {
        const rep = S.rep;
        return '<div class="sr-sendbar">' +
            (rep.errors.length ? '<div class="sr-card sr-why" role="alert">' + rep.errors.map((e) => esc(e.message)).join('<br>') + '</div>' : '') +
            (rep.sendError ? '<div class="sr-card sr-why" role="alert"><b>' + esc(C().WORDS.statuses[5]) + '</b><br>' + esc(rep.sendError) + '</div>' : '') +
            btn('send', rep.sending ? 'Sending…' : C().WORDS.send, rep.closed || rep.sending ? ' disabled' : '') +
            (rep.banner ? '' : '<div class="sr-saved">Saved on this phone</div>') + '</div>';
    }

    function repaint(sel, html) {
        const el = S.host.querySelector(sel);
        if (el) el.innerHTML = html;
    }
    function setField(f, v) {
        const d = S.rep.draft, p = f.split('.');
        // Only the plan card is repainted while a work line is typed: a full redraw
        // would close the keyboard, or swallow the tap that ended the typing.
        if (p[0] === 'work' && p[2] === 'text') {
            if (C().rewordWork(d, +p[1], v, boqMatch(v))) repaint('[data-sr-plan]', planRows(d));
        } else if (p[0] === 'work') {
            const row = d.work[+p[1]];
            if (row) row[p[2]] = v;
        } else if (p[0] === 'plan') {
            if (C().editPlan(d, +p[1], v, boqMatch(v))) repaint('[data-plan-why="' + (+p[1]) + '"]', '');
        } else if (p[0] === 'problems') {
            if (p[1] === 'materials' || p[1] === 'permit') d.problems[p[1]] = v;
            else d.problems.note = v;
        }
        else if (p[0] === 'safety') d.safety.note = v;
        else if (p[0] === 'visitors') d.visitors = String(v).split('\n');
    }

    async function addPhotos(files) {
        const rep = S.rep, d = rep.draft;
        for (const file of Array.from(files || [])) {
            if (d.photos.length >= 6) break;
            try {
                d.photos.push(await D().uploadPhoto(S.home.owner_id, rep.system, rep.projectId, file));
                rep.photoMsg = null;
                persist();
            } catch (e) { rep.photoMsg = isNetwork(e) ? NO_SIGNAL : errText(e); }
        }
        draw();
    }

    async function sendReport() {
        const rep = S.rep, d = rep.draft;
        if (rep.sending || rep.closed) return;
        rep.errors = C().validate(d);
        rep.sendError = null;
        if (rep.errors.length) return draw();
        // The op follows the body: an edit after a lost answer is a new send, so the server records it.
        const sig = JSON.stringify(C().toBody(d));
        if (!d.sendOp || d.sendSig !== sig) { d.sendOp = D().newOp(); d.sendSig = sig; }
        persist();
        rep.sending = true; draw();
        try {
            for (const n of d.pendingNeeds) {
                await D().raiseNeed(n.op, rep.system, rep.projectId, { type: n.type, title: n.title, neededBy: n.neededBy, note: n.note || null, photo: n.photo || null });
            }
            const res = await D().send(d.sendOp, rep.system, rep.projectId, C().toBody(d));
            try { storage().removeItem(rep.key); } catch (e) { /* nothing to remove */ }
            rep.sending = false;
            rep.sent = { at: (res && res.sent_at) || new Date().toISOString() };
        } catch (e) {
            rep.sending = false;
            rep.sendError = errText(e);
            if (isClosed(e)) rep.closed = true;
        }
        draw();
    }

    // ═══ History ═══
    async function loadHistory(before) {
        try {
            const r = await D().myHistory(before || null);
            const days = arr(r && r.days);
            S.hist = { days: (before && S.hist ? S.hist.days : []).concat(days), error: null };
        } catch (e) { S.hist = { days: S.hist ? S.hist.days : [], error: errText(e) }; }
        draw();
    }
    function historyTab() {
        const W = C().WORDS, hs = S.hist;
        if (!hs) return loader('Loading your reports…');
        const stWord = { sent: W.statuses[1], late: W.statuses[2], not_sent: W.statuses[0], no_work: W.statuses[3] };
        const days = hs.days.map((d) => ({ day: d.day, sites: arr(d.sites).filter((s) => s.status && s.status !== 'not_expected') })).filter((d) => d.sites.length);
        let out = hs.error ? '<div class="sr-card sr-why">' + esc(hs.error) + '</div>' : '';
        out += days.map((d) => '<div class="sr-label">' + esc(dayLabel(d.day)) + '</div>' + d.sites.map((s) => {
            const body = '<div class="sr-r"><span>' + esc(s.name) + '</span>' + pill(stWord[s.status] || '', s.status === 'sent' ? 'p-green' : s.status === 'late' || s.status === 'not_sent' ? 'p-red' : 'p-gray') + '</div>' +
                (arr(s.work).length ? '<div class="sr-sub">' + esc(arr(s.work).slice(0, 3).join(' · ')) + '</div>' : '') +
                (arr(s.problems).filter((t) => t !== 'none').length ? '<div class="sr-sub">' + esc(arr(s.problems).filter((t) => t !== 'none').map((t) => C().PROBLEM_LABELS[t] || t).join(', ')) + '</div>' : '');
            return s.report_id ? '<button type="button" class="sr-card sr-hist" data-act="hist-open"' + attrs({ id: s.report_id }) + '>' + body + '</button>' : '<div class="sr-card">' + body + '</div>';
        }).join('')).join('');
        if (!days.length && !hs.error) out += '<div class="sr-sub">Nothing yet.</div>';
        const last = hs.days.length ? hs.days[hs.days.length - 1].day : null;
        return out + (last ? btn('hist-more', 'Earlier', attrs({ before: last }), 'ghost') : '');
    }
    async function openRead(id) {
        try {
            S.read = { rep: await D().report(id), urls: {}, tried: {} };
            S.view = 'read';
        } catch (e) { S.msg = errText(e); }
        draw();
    }
    function readHTML() {
        const r = S.read.rep, b = r.body || {}, W = C().WORDS, SW = W.workStates;
        let out = pageHead('read-back', W.title, ((r.site && r.site.name) || '') + ' · ' + dayLabel(r.day));
        if (r.kind === 'no_work') {
            return out + '<div class="sr-card"><div class="sr-r"><span>' + esc(W.noWork) + '</span></div><div class="sr-sub">' + esc((C().NO_WORK_REASONS[b.reason] || '') + (b.note ? ' · ' + b.note : '')) + '</div></div>';
        }
        out += '<div class="sr-label">' + esc(W.sections[0]) + '</div><div class="sr-card">' + arr(b.work).map((w) =>
            '<div class="sr-r"><span>' + esc(w.text) + '</span>' + pill(SW[STATES.indexOf(w.state)] || '', w.state === 'done' ? 'p-green' : w.state === 'not_yet' ? 'p-red' : 'p-amber') + '</div>' +
            (w.state === 'not_yet' ? '<div class="sr-sub">' + esc((C().REASONS[w.reason] || '') + (w.note ? ' · ' + w.note : '')) + '</div>' : '')).join('<div class="sr-line"></div>') + '</div>';
        if (arr(b.photos).length) out += '<div class="sr-label">' + esc(W.sections[1]) + '</div><div class="sr-photos">' + arr(b.photos).map((p) =>
            '<span class="sr-photo" data-path="' + esc(p) + '">' + (S.read.urls[p] ? '<img src="' + esc(S.read.urls[p]) + '" alt="">' : '') + '</span>').join('') + '</div>';
        const w = b.workers || {};
        out += '<div class="sr-label">' + esc(W.sections[2]) + '</div><div class="sr-card">' + (arr(w.timed_in).length - arr(w.removed).length + arr(w.added).length) + ' timed in</div>';
        const pr = b.problems || {};
        out += '<div class="sr-label">' + esc(W.sections[3]) + '</div><div class="sr-card">' + esc(C().problemsText(pr) || C().PROBLEM_LABELS.none) + '</div>';
        if (arr(b.visitors).length) out += '<div class="sr-label">' + esc(W.sections[4]) + '</div><div class="sr-card">' + esc(arr(b.visitors).join(' · ')) + '</div>';
        if (b.safety && b.safety.incident) out += '<div class="sr-label">' + esc(W.sections[5]) + '</div><div class="sr-card">' + esc(b.safety.note) + '</div>';
        if (arr(b.plan).length) out += '<div class="sr-label">' + esc(W.sections[6]) + '</div><div class="sr-card">' + arr(b.plan).map((p) => esc(p.text)).join('<br>') + '</div>';
        return out;
    }

    // Signed photo links, fetched once per path, then one redraw.
    async function fillThumbs() {
        const holder = S.view === 'read' ? S.read : S.view === 'report' ? S.rep : null;
        if (!holder || !holder.urls) return;
        const paths = S.view === 'read' ? arr(S.read.rep.body && S.read.rep.body.photos) : (holder.draft ? holder.draft.photos : []);
        const todo = paths.filter((p) => !holder.urls[p] && !holder.tried[p]);
        if (!todo.length) return;
        const mine = S;
        todo.forEach((p) => { holder.tried[p] = true; });
        let any = false;
        for (const p of todo) {
            try { holder.urls[p] = await D().signedUrl(p); any = true; } catch (e) { /* the tile stays empty */ }
        }
        if (any && S === mine) draw();
    }

    // ═══ Loading and events ═══
    async function loadHome() {
        try {
            S.home = await D().home();
            S.loadError = null;
            S.msg = null;
        } catch (e) { S.loadError = errText(e); }
        S.view = 'home'; S.rep = null; S.read = null;
        draw();
        if (S.home && !S.push) loadPush();
    }

    async function onClick(e) {
        const el = e.target.closest && e.target.closest('[data-act]');
        if (!el) return;
        const a = el.dataset.act, v = el.dataset.v, i = +el.dataset.i;
        const rep = S.rep, d = rep && rep.draft;
        if (a === 'photo' || a === 'push' || a === 'nf-photo') return;   // handled on change
        if (e.preventDefault) e.preventDefault();
        switch (a) {
            case 'reload': return loadHome();
            case 'tab': S.tab = v; S.msg = null; draw(); if (v === 'history' && !S.hist) return loadHistory(); return;
            case 'open': return openReport(+el.dataset.site);
            case 'to-home': return loadHome();
            case 'nowork': {
                const s = arr(S.home.sites)[+el.dataset.site];
                if (s) { S.sheet = { system: s.system, projectId: s.project_id, reason: null, note: '', errors: [], error: null }; draw(); }
                return;
            }
            case 'nw-reason': S.sheet.reason = v; return draw();
            case 'nw-close': S.sheet = null; return draw();
            case 'nw-send': return sendNoWork();
            case 'ask': return openNeedForm('home');
            case 'ask-close': S.nf = null; return draw();
            case 'ask-send': return askSend();
            case 'cancel-need':
                try { await D().cancelNeed(D().newOp(), el.dataset.id); S.home = await D().home(); S.msg = null; } catch (err) { S.msg = errText(err); }
                return draw();
            case 'install-x': try { storage().setItem('sr-install-dismissed', '1'); } catch (err) { /* stays visible */ } S.dismissed = true; return draw();
            case 'hist-more': return loadHistory(el.dataset.before);
            case 'hist-open': return openRead(el.dataset.id);
            case 'read-back': S.view = 'home'; S.read = null; return draw();
            default: break;
        }
        if (!d) {
            if (a === 'edit') { rep.errors = []; return loadStart(true); }
            return;
        }
        switch (a) {
            case 'ws': C().setWorkState(d, i, v); break;
            case 'wr': d.work[i].reason = v; break;
            case 'work-add': d.work.push({ text: '', boq_item_id: null, from_plan: false, state: null, reason: null, note: '' }); break;
            case 'work-del': C().removeWork(d, i); break;
            case 'plan-add': d.plan.push({ text: '', boq_item_id: null }); break;
            case 'plan-del': d.plan.splice(i, 1); break;
            case 'photo-del': d.photos.splice(i, 1); break;
            case 'wcorrect': rep.workersOk = !rep.workersOk; rep.changing = false; break;
            case 'change-workers': rep.changing = !rep.changing; break;
            case 'w-del':
                if (el.dataset.k === 'added') d.workers.added.splice(+el.dataset.id, 1);
                else d.workers.removed.push(el.dataset.id);
                break;
            case 'w-back': d.workers.removed = d.workers.removed.filter((x) => x !== el.dataset.id); break;
            case 'w-add': {
                const c = arr(rep.start.crew_choices).find((x) => x.id === rep.wsel);
                if (c) { d.workers.added.push({ worker_id: c.id, name: c.name }); rep.wsel = ''; }
                break;
            }
            case 'w-addname': {
                const n = String(rep.wname || '').trim();
                if (n) { d.workers.added.push({ worker_id: null, name: n }); rep.wname = ''; }
                break;
            }
            case 'ptag': {
                const t = d.problems.tags, k = t.indexOf(v);
                if (k >= 0) t.splice(k, 1);
                else if (v === 'none') d.problems.tags = ['none'];
                else { t.push(v); const n = t.indexOf('none'); if (n >= 0) t.splice(n, 1); }
                break;
            }
            case 'safe': d.safety.incident = v === 'yes'; break;
            case 'crew': {
                const k = d.crew.indexOf(el.dataset.id);
                if (k >= 0) d.crew.splice(k, 1); else d.crew.push(el.dataset.id);
                if (rep.crewShown.indexOf(el.dataset.id) < 0) rep.crewShown.push(el.dataset.id);
                d.crewFrom = null;
                break;
            }
            case 'crew-more': rep.crewAll = true; break;
            case 'need-form': if (S.nf) S.nf = null; else openNeedForm('report'); return draw();
            case 'need-add': addPending(); return;
            case 'need-del': d.pendingNeeds.splice(i, 1); break;
            case 'send': return sendReport();
            case 'edit': return loadStart(true);
            default: return;
        }
        persist();
        draw();
    }

    async function onField(e) {
        const t = e.target;
        const act = t.closest && t.closest('[data-act]');
        if (act && act.dataset.act === 'photo') { const files = t.files; return S.rep && S.rep.draft ? addPhotos(files) : undefined; }
        if (act && act.dataset.act === 'nf-photo') { if (S.nf) { S.nf.file = (t.files && t.files[0]) || null; S.nf.photo = null; draw(); } return; }
        if (act && act.dataset.act === 'push') return togglePush(!!t.checked);
        const el = t.closest && t.closest('[data-f]');
        if (!el) return;
        const f = el.dataset.f, v = t.value;
        if (f.indexOf('nf.') === 0) { if (S.nf) S.nf[f.slice(3)] = v; return; }
        if (f === 'nw.note') { if (S.sheet) S.sheet.note = v; return; }
        if (!S.rep) return;
        if (f === 'wsel' || f === 'wname') { S.rep[f] = v; return; }
        if (!S.rep.draft) return;
        setField(f, v);
        persist();
    }

    function initSiteReport(host) {
        S = { host: host, home: null, tab: 'today', view: 'home', rep: null, read: null, sheet: null, nf: null, hist: null, push: null, msg: null };
        if (!host.__srBound) {
            host.__srBound = true;
            host.addEventListener('click', (e) => onClick(e));
            host.addEventListener('input', (e) => onField(e));
            host.addEventListener('change', (e) => onField(e));
        }
        draw();
        return loadHome();
    }

    // A tapped alert (js/phone-alerts.js). A report that is open stays open: only
    // the tab behind it changes, for when the supervisor goes back.
    async function openTab(tab) {
        if (!S) return;
        S.tab = tab;
        const rep = S.rep;
        if (!S.home || (S.view === 'report' && rep && !rep.sent && !rep.sentView)) return;
        const mine = S;
        S.view = 'home'; S.rep = null; S.read = null;
        try {
            const home = await D().home();
            if (S !== mine) return;
            S.home = home; S.msg = null;
        } catch (e) { S.msg = errText(e); }
        if (S.view === 'home') draw();
    }

    root.initSiteReport = initSiteReport;
    root.SiteReportPhone = { openTab: openTab };
})(typeof window !== 'undefined' ? window : globalThis);
