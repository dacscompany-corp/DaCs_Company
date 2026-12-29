// ════════════════════════════════════════════════════════════════════
// Site Supervisor Daily Report (0130) — the office's Daily Reports page (v5).
//
//   window.initDailyReports(host)            the page (admin.html switchView)
//   window.DailyReportsAdmin.printDay(day)   one printable page for a day
//   window.DailyReportsAdmin.openNeeds()     a tapped alert: the Needs tab
//   window.DailyReportsAdmin.mayLeave()      false = typed work here, the user stays
//
// Sections: 1 helpers · 2 state and loading · 3 the frame (header, tiles, tabs)
// · 4 Today's reports and the pop-up · 5 Needs · 6 History · 7 Supervisors
// · 8 Evening summary switch · 9 Print · 10 actions and wiring.
//
// Words and labels come from SiteReportCore; every server call goes through
// SiteReportData (this file never touches the database). Names, sites and
// photos only: nothing here draws an amount, so staff see the same page.
// Plain strings from the server are escaped before they reach HTML.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const C = () => root.SiteReportCore;
    const D = () => root.SiteReportData;
    const SV = () => root.SplitView;
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const arr = (x) => (Array.isArray(x) ? x : []);
    const errText = (e) => C().errorText(e);
    // The WorkMate building loader (js/wm-loader.js) when it is on the page; plain words otherwise.
    const loader = (text) => (root.WmLoader ? root.WmLoader.block(text, { solo: true, bars: 32 }) : '<div class="sv-empty">Loading…</div>');
    const svg = (d, w) => '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2.4) +
        '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + '</svg>';

    // ── 1. Helpers ──────────────────────────────────────────────────
    const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const parts = (key) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(key || ''));
        return m ? { y: +m[1], m: +m[2], d: +m[3], dow: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay() } : null;
    };
    function dayLabel(key) { const p = parts(key); return p ? DOW[p.dow] + ' ' + p.d + ' ' + MON[p.m - 1] : ''; }
    function dayLong(key) { const p = parts(key); return p ? DOW_LONG[p.dow] + ', ' + p.d + ' ' + MON[p.m - 1] + ' ' + p.y : ''; }
    // "YYYY-MM-DD" plus n days, from the date parts (never toISOString).
    function addDays(key, n) {
        const p = parts(key);
        if (!p) return '';
        const d = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
        const p2 = (x) => String(x).padStart(2, '0');
        return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
    }
    const MANILA_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' });
    function manilaDay(iso) {
        const t = new Date(iso);
        if (!iso || isNaN(t.getTime())) return '';
        const o = {};
        MANILA_DAY.formatToParts(t).forEach((x) => { o[x.type] = x.value; });
        return o.year + '-' + o.month + '-' + o.day;
    }
    const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
    const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    const nameOf = (rep, id) => (rep.names && rep.names[id]) || '';
    // The site itself (same on every day); rowId is the card, which changes with the day's report.
    const siteKey = (s) => 'site:' + s.system + ':' + s.project_id;
    const rowId = (s) => s.report_id || ('site:' + s.system + ':' + s.project_id);

    // ── 2. State and loading ────────────────────────────────────────
    let S = null;

    function freshState(host) {
        return {
            host: host, day: null, today: null, tab: 'today', data: null, board: null, sup: null, loadError: '',
            hist: { day: '', site: '', data: null, error: '' }, sel: null, el: null,
            ops: {}, busy: {}, needForm: null, needsMsg: '', supMsg: '', push: null,
            mail: null, mailErr: '', mailDraft: null, mailText: '', mailMsg: ''
        };
    }

    async function load(opts) {
        const mine = S;
        try {
            const res = await Promise.all([D().day(S.day, true), D().needsBoard()]);
            if (S !== mine) return;
            S.data = res[0]; S.board = res[1]; S.loadError = '';
            S.day = S.data.day;
            if (!S.today) S.today = S.data.day;
        } catch (e) {
            if (S !== mine) return;
            S.loadError = errText(e);
            // The day did not change: show the day we still have.
            if (S.data) S.day = S.data.day;
        }
        S.loadingDay = false;
        draw(opts);
    }

    // Only the main owner may read the supervisors; a refusal hides the tab.
    async function loadSup() {
        const mine = S;
        let res = null, err = null;
        try { res = await D().supervisorList(); } catch (e) { err = e || {}; }
        if (S !== mine) return;
        // Only a refusal means "not the main owner"; any other error keeps what we had.
        const refused = err && /(^|[^A-Z_])(MAIN_OWNER_ONLY|OFFICE_ONLY)($|[^A-Z_])/.test(String(err.code || '') + ' ' + String(err.message || err));
        if (!err) { S.sup = res; S.supLoadErr = ''; }
        else if (refused) { S.sup = null; S.supLoadErr = ''; }
        else { S.supLoadErr = errText(err); S.supMsg = S.supLoadErr; }
        if (!S.sup && S.tab === 'supervisors') S.tab = 'today';
        if (S.data) draw();
        if (S.sup) loadMail();
    }

    // The report email list (0132). A failure shows inside the email card only.
    async function loadMail() {
        const mine = S;
        let res = null, err = null;
        try { res = await D().emailSetup(); } catch (e) { err = e || {}; }
        if (S !== mine) return;
        if (!err) { S.mail = res; S.mailErr = ''; } else { S.mailErr = errText(err); }
        paintSup();
    }

    async function loadHist() {
        const mine = S;
        if (!S.hist.day) S.hist.day = addDays(S.today || S.day, -1);
        S.hist.data = null; S.hist.error = '';
        draw();
        try {
            const data = await D().day(S.hist.day, true);
            if (S !== mine) return;
            S.hist.data = data;
            if (S.hist.site && !arr(data.sites).some((x) => siteKey(x) === S.hist.site)) S.hist.site = '';
        } catch (e) {
            if (S !== mine) return;
            S.hist.error = errText(e);
        }
        draw();
    }

    // ── 3. The frame ────────────────────────────────────────────────
    function tilesOf(d) {
        const W = C().WORDS.tiles, t = (d && d.tiles) || {};
        const keys = ['sent', 'late_or_not_sent', 'needs_waiting', 'sites_with_problems', 'workers_tomorrow'];
        return keys.map((k, i) => ({
            n: t[k] == null ? 0 : t[k], label: W[i], tab: k === 'needs_waiting' ? 'needs' : 'today',
            tone: k === 'late_or_not_sent' && t[k] > 0 ? 'red' : (k === 'needs_waiting' && t[k] > 0 ? 'gold' : 'ink')
        }));
    }

    function tabsOf() {
        const T = C().WORDS.tabs.office, sites = S.data ? S.data.sites : [];
        const tabs = [
            { id: 'today', label: T[0], count: sites.filter((s) => s.status !== 'not_expected').length },
            { id: 'needs', label: T[1], count: S.board ? arr(S.board.waiting).length : 0, needs: true },
            { id: 'history', label: T[2], count: null }
        ];
        if (S.sup) tabs.push({ id: 'supervisors', label: T[3], count: null });
        return tabs;
    }

    // The day switcher (‹ day ›), Today when looking at another day, Print the day, Evening summary.
    // The Supervisors tab is not about a day: it keeps the Evening summary switch alone.
    function headHtml() {
        const W = C().WORDS, day = S.day || S.today, isToday = !S.today || day === S.today;
        if (S.tab === 'supervisors' && S.sup) return switchesHtml();
        let h = '<div class="dr-day" role="group" aria-label="Day">' +
            '<button type="button" data-dr-act="yesterday" aria-label="Yesterday" title="Yesterday">' + svg('<path d="m15 18-6-6 6-6"/>') + '</button>' +
            '<span class="dr-day-label" aria-live="polite">' + esc(isToday ? 'Today · ' + dayLabel(day) : dayLabel(day)) + '</span>' +
            '<button type="button" data-dr-act="nextday" aria-label="Next day" title="Next day"' + (isToday ? ' disabled' : '') + '>' + svg('<path d="m9 18 6-6-6-6"/>') + '</button></div>';
        if (!isToday) h += '<button type="button" class="dr-hbtn" data-dr-act="today">Today</button>';
        h += '<button type="button" class="dr-hbtn" data-dr-act="print">' + svg('<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M6 14h12v8H6z"/>', 2) + esc(W.printDay) + '</button>';
        return h + switchesHtml();
    }
    // "Alert this device" is the same switch as on Requests (js/phone-alerts.js).
    function switchesHtml() { return (root.PhoneAlerts ? root.PhoneAlerts.deviceSwitchHtml() : '') + pushHtml(); }
    function pushHtml() {
        if (!pushOk()) return '';
        return '<label class="dr-switch"><input type="checkbox" role="switch" data-dr-f="push"' + (S.push && S.push.on ? ' checked' : '') + '><span class="dr-track" aria-hidden="true"></span>Evening summary</label>' +
            (S.push && S.push.err ? '<span class="dr-why">' + esc(S.push.err) + '</span>' : '');
    }

    function draw(opts) {
        const host = S.host;
        if (!S.data) {
            host.innerHTML = '<div class="sv"><div class="sv-head"><div class="sv-head-text"><h2 class="sv-title">Daily Reports</h2></div></div>' + (S.loadError
                ? '<div class="sv-empty">' + esc(S.loadError) + ' <button type="button" class="att-btn" data-dr-act="reload">Reload</button></div>' : loader('Preparing the day…')) + '</div>';
            return;
        }
        const d = S.data;
        const cfg = {
            key: 'dailyReports', title: 'Daily Reports',
            sub: dayLong(S.loadingDay ? (S.day || S.today) : d.day) + ' · every site sends one report a day by ' + C().timeLabel(d.due_at),
            headHtml: headHtml(), notice: S.loadError || S.supLoadErr ? '<div class="dr-why">' + esc(S.loadError || S.supLoadErr) + '</div>' : '',
            // The Supervisors tab draws its own coverage tiles under the tabs, so the day's tiles step aside.
            tiles: S.tab === 'supervisors' && S.sup ? [] : S.loadingDay ? tilesOf(null).map((t) => Object.assign(t, { n: '–', tone: 'muted' })) : tilesOf(d), tabs: tabsOf(), tab: S.tab, search: false,
            onTab: (id) => { S.tab = id; S.sel = null; S.needForm = null; S.move = null; if (id === 'history' && !S.hist.data) loadHist(); else draw(); },
            selectedId: S.tab === 'today' || S.tab === 'history' ? S.sel : null,
            refreshPanel: !!(opts && opts.refreshPanel),
            onSelect: onSelect, onClose: () => { S.sel = null; }
        };
        const loading = (el) => { el.innerHTML = loader('Preparing the day…'); };
        if (S.loadingDay && S.tab === 'today') { cfg.custom = true; cfg.onCustom = loading; }
        else if (S.tab === 'needs') { cfg.custom = true; cfg.onCustom = (el) => { S.el = el; paintNeeds(); }; }
        else if (S.tab === 'supervisors' && S.sup) { cfg.custom = true; cfg.onCustom = (el) => { S.el = el; paintSup(); }; }
        else if (S.tab === 'history') {
            const hd = S.hist.data;
            cfg.toolbar = histToolbar();
            cfg.groups = hd ? groupsOf(S.hist.site ? Object.assign({}, hd, { sites: arr(hd.sites).filter((s) => siteKey(s) === S.hist.site) }) : hd) : [];
            cfg.empty = esc(S.hist.error || (hd ? emptyText(hd) : 'Loading…'));
            if (!hd && !S.hist.error && root.WmLoader) { cfg.custom = true; cfg.onCustom = loading; }
        } else {
            cfg.groups = groupsOf(d);
            cfg.empty = esc(emptyText(d));
        }
        SV().render(host, cfg);
        if (root.PhoneAlerts) root.PhoneAlerts.wireDeviceSwitch(host);
    }

    // A tapped alert about a site need (js/phone-alerts.js). Already on this
    // page: a half-typed answer to a need stays, and the list is asked again.
    const LEAVE = 'Leave this page? What you typed here will be lost.';
    const isOpen = () => !!S && S.host.style.display !== 'none';
    let openOn = '';
    function openNeeds() {
        if (isOpen()) {
            SV().closePop();
            S.tab = 'needs'; S.sel = null; S.move = null;
            draw();
            return load();
        }
        openOn = 'needs';
        root.switchView('dailyReports');
        openOn = '';
    }
    // May another page open? The answer typed in a need's card and an unsaved email list are not in the pop-up.
    function mayLeave() {
        const typed = isOpen() && ((S.needForm && String(S.needForm.text).trim()) || S.mailDraft || String(S.mailText).trim());
        return !typed || root.confirm(LEAVE);
    }

    // ── 4. Today's reports (cards) and the pop-up ───────────────────
    const emptyText = (d) => (d.expected ? 'No sites have a supervisor yet.' : 'No reports expected today');

    function problemChips(s) {
        const P = C().PROBLEM_LABELS;
        const tags = arr(s.problems).filter((t) => t !== 'none');
        const chips = tags.map((t) => ({ text: P[t] || t, tone: 'red' }));
        if (s.safety && s.safety.incident) chips.push({ text: 'Safety incident', tone: 'red' });
        if (s.status === 'sent' && !chips.length) chips.push({ text: 'No problems', tone: 'done' });
        if (s.needs_waiting > 0) chips.push({ text: plural(s.needs_waiting, 'need', 'needs') + ' waiting', tone: 'gold' });
        return chips;
    }

    function barsHtml(work) {
        const r = C().plannedVsDone(work), total = r.done + r.ongoing + r.notYet;
        if (!total) return '';
        const seg = (n, cls) => (n ? '<i class="' + cls + '" style="width:' + Math.round(n * 100 / total) + '%"></i>' : '');
        return '<div class="dr-bars" aria-hidden="true">' + seg(r.done, 'd') + seg(r.ongoing, 'o') + seg(r.notYet, 'n') + '</div>';
    }

    function rowOf(s, due) {
        const ch = C().statusChip(s), late = s.status === 'late';
        const row = { id: rowId(s), title: s.name, pill: { text: ch.text, tone: late ? 'solidRed' : ch.tone }, chips: problemChips(s) };
        if (late) { row.stripe = 'red'; row.tint = true; }
        const sup = s.supervisor && s.supervisor.name ? 'Supervisor: ' + s.supervisor.name : 'No supervisor';
        if (s.status === 'sent') {
            const pv = C().plannedVsDone(s.report && s.report.body && s.report.body.work);
            row.right = plural(s.timed_in_count || 0, 'worker', 'workers');
            row.sub = 'Plan: ' + pv.done + ' done · ' + pv.ongoing + ' ongoing · ' + pv.notYet + ' not yet';
            row.extra = barsHtml(s.report && s.report.body && s.report.body.work);
            const plan = arr(s.plan).slice(0, 3).join(', ');
            row.meta = 'Tomorrow: ' + plural(s.crew_count || 0, 'worker', 'workers') + (plan ? ' · ' + plan : '');
        } else if (s.status === 'no_work') {
            const nw = s.no_work || {};
            row.sub = (C().NO_WORK_REASONS[nw.reason] || '') + (nw.note ? ' · ' + nw.note : '');
            row.meta = sup;
        } else {
            row.right = 'due ' + C().timeLabel(due);
            row.sub = sup + ' · ' + (s.timed_in_count || 0) + ' timed in today';
            row.meta = 'Last report: ' + (s.last_report_day ? dayLabel(s.last_report_day) : 'none yet');
        }
        return row;
    }

    // Not sent yet (late first), Sent, No work today. A site not expected
    // today has no card.
    function groupsOf(d) {
        const sites = arr(d.sites), W = C().WORDS;
        const rows = (list) => list.map((s) => rowOf(s, d.due_at));
        const late = sites.filter((s) => s.status === 'late'), notSent = sites.filter((s) => s.status === 'not_sent');
        const g = [
            { title: 'Not sent yet', tone: 'red', rows: rows(late.concat(notSent)) },
            { title: 'Sent', tone: 'green', rows: rows(sites.filter((s) => s.status === 'sent')) },
            { title: W.noWork, tone: 'muted', rows: rows(sites.filter((s) => s.status === 'no_work')) }
        ];
        return g.filter((x) => x.rows.length);
    }

    const shown = () => (S.tab === 'history' ? S.hist.data : S.data);
    const findSite = (id) => arr((shown() || {}).sites).find((s) => rowId(s) === id);

    function waitingNeed(rep) { return arr(rep.needs).find((n) => n.status === 'waiting'); }
    function needStep(n) {
        const text = (C().NEED_TYPES[n.need_type] || '') + ': ' + n.title + ' by ' + dayLabel(n.needed_by) + '. Nobody has taken it yet.';
        return SV().nextStep(text, '<button type="button" class="att-btn att-btn--primary" data-dr-act="take" data-id="' + esc(n.id) + '">' + esc(C().WORDS.handleMyself) + '</button>');
    }

    function onSelect(id, panel) {
        S.sel = id;
        const site = findSite(id);
        panel.onclick = (e) => {
            const b = e.target && e.target.closest ? e.target.closest('[data-dr-act]') : null;
            if (b) act(b.dataset.drAct, b, panel);
        };
        if (!site) { SV().error(panel, 'This site is no longer on the list. Reload the page.'); return; }
        if (!site.report_id) { SV().fill(panel, notSentPanel(site)); return; }
        D().report(site.report_id).then((rep) => {
            if (panel.dataset.svId !== id) return;
            SV().fill(panel, reportPanel(site, rep));
            SV().guardClose(panel, () => {
                const ta = panel.querySelector('[data-dr-reply]');
                return !(ta && ta.value.trim()) || root.confirm(LEAVE);
            });
            signPhotos(panel, id);
        }).catch((e) => { if (panel.dataset.svId === id) SV().error(panel, errText(e)); });
    }

    function notSentPanel(s) {
        const ch = C().statusChip(s);
        return SV().panelHtml({
            kicker: 'Daily report', title: s.name, pills: [{ text: ch.text, tone: s.status === 'late' ? 'red' : ch.tone }],
            sub: dayLong(shown().day),
            sections: [SV().section('', '<div>' + esc(s.supervisor && s.supervisor.name ? 'Supervisor: ' + s.supervisor.name : 'No supervisor') + ' · ' +
                esc(plural(s.timed_in_count || 0, 'worker', 'workers') + ' timed in today') + '</div><div class="dr-meta">Last report: ' +
                esc(s.last_report_day ? dayLabel(s.last_report_day) : 'none yet') + '</div>')]
        });
    }

    const WORK_TONE = { done: 'done', ongoing: 'check', not_yet: 'red' };
    function workLines(rep) {
        const W = C().WORDS, R = C().REASONS, st = ['done', 'ongoing', 'not_yet'];
        return SV().lines(arr(rep.body.work).map((w) => {
            const i = st.indexOf(w.state);
            const why = [w.state === 'not_yet' && w.reason ? R[w.reason] || w.reason : '', w.note || ''].filter(Boolean).join(': ');
            return { t: w.text, pills: i >= 0 ? [{ text: W.workStates[i], tone: WORK_TONE[w.state] }] : [], note: why ? esc(why) : '' };
        }), 'No work lines.');
    }
    function peopleLine(rep, ids, added) {
        const names = arr(ids).map((i) => nameOf(rep, i)).filter(Boolean).concat(arr(added).map((a) => a.name).filter(Boolean));
        return names.length ? names.join(', ') : '';
    }

    function reportPanel(site, rep) {
        const W = C().WORDS, b = rep.body || {}, sb = SV(), who = rep.sent_by && rep.sent_by.name ? rep.sent_by.name : '';
        const chip = rep.kind === 'no_work' ? { text: W.statuses[3], tone: 'none' }
            : C().statusChip({ status: 'sent', sent_at: rep.sent_at, sent_late: rep.sent_late });
        const sub = dayLong(rep.day) + (rep.edited_at ? ' · edited ' + C().timeLabel(rep.edited_at) : '');
        const secs = ['<div data-dr-msg></div>'];
        if (rep.kind === 'no_work') {
            secs.push(sb.section(W.noWork, '<div>' + esc((C().NO_WORK_REASONS[b.reason] || '') + (b.note ? ' · ' + b.note : '')) + '</div>'));
        } else {
            const pr = esc(C().problemsText(b.problems) || 'None');
            const workers = peopleLine(rep, b.workers && b.workers.timed_in, b.workers && b.workers.added);
            const photos = arr(b.photos).slice(0, 6);
            secs.push(sb.section('Today', workLines(rep) +
                (photos.length ? '<div class="dr-ph">' + photos.map((p) => '<span class="dr-phi" data-dr-path="' + esc(p) + '"></span>').join('') + '</div>' : '') +
                '<div class="dr-meta"><b>Problems:</b> ' + pr + '</div>' +
                (b.safety && b.safety.incident ? '<div class="dr-meta"><b>Safety:</b> ' + esc(b.safety.note || 'Incident') + '</div>' : '') +
                (arr(b.visitors).length ? '<div class="dr-meta"><b>Visitors:</b> ' + esc(b.visitors.join(' · ')) + '</div>' : '') +
                '<div class="dr-meta"><b>Workers:</b> ' + esc(workers || '-') + '</div>'));
            const crew = peopleLine(rep, b.crew);
            secs.push(sb.section('Tomorrow', (arr(b.plan).length ? '<div>' + esc(b.plan.map((p) => p.text).join(' · ')) + '</div>' : '<div class="dr-meta">No plan.</div>') +
                '<div class="dr-meta">' + esc(plural(arr(b.crew).length, 'worker', 'workers') + (crew ? ': ' + crew : '')) + '</div>'));
        }
        secs.push(sb.section('Needs', sb.lines(arr(rep.needs).map((n) => ({
            t: n.title, s: (C().NEED_TYPES[n.need_type] || '') + ' · ' + dayLabel(n.needed_by),
            pills: [{ text: C().needLine(n), tone: n.status === 'waiting' ? 'gold' : (n.status === 'handling' ? 'check' : 'none') }]
        })), 'No needs raised.')));
        secs.push(sb.section(W.replyToSupervisor,
            arr(rep.replies).map((y) => '<div class="dr-meta">' + esc((y.author && y.author.name) || '') + ' · ' + esc(C().timeLabel(y.at)) + ': ' + esc(y.text) + '</div>').join('') +
            '<textarea class="att-input" rows="2" maxlength="500" data-dr-reply placeholder="Reply to ' + esc(firstName(who) || 'the supervisor') + '…"></textarea>' +
            '<div class="dr-gap"><button type="button" class="att-btn att-btn--primary" data-dr-act="reply" data-id="' + esc(rep.id) + '">Send reply</button></div>'));
        const need = rep.kind === 'report' ? waitingNeed(rep) : null;
        return sb.panelHtml({
            kicker: 'Daily report', title: site.name, pills: [{ text: chip.text + (who ? ' by ' + who : ''), tone: chip.tone }],
            sub: sub, step: need ? needStep(need) : '', sections: secs
        });
    }

    // Photos are signed when the pop-up opens, never on the list: at most 6.
    function signPhotos(panel, id) {
        const spans = panel.querySelectorAll ? Array.prototype.slice.call(panel.querySelectorAll('[data-dr-path]'), 0, 6) : [];
        spans.forEach((sp) => {
            D().signedUrl(sp.dataset.drPath).then((u) => {
                if (panel.dataset.svId === id && u) sp.innerHTML = '<img src="' + esc(u) + '" alt="">';
            }).catch(() => {});
        });
    }

    // ── 5. Needs ────────────────────────────────────────────────────
    function needCard(n, col) {
        const W = C().WORDS, soon = n.due_soon || C().needDueSoon(n, S.today || (S.data && S.data.day));
        const f = S.needForm && S.needForm.id === n.id ? S.needForm : null;
        let acts = '';
        const b = (act, label, cls) => '<button type="button" class="att-btn' + (cls ? ' ' + cls : '') + '" data-dr-act="' + act + '" data-id="' + esc(n.id) + '">' + esc(label) + '</button>';
        if (col === 'waiting') acts = b('take', W.handleMyself, 'att-btn--primary');
        else if (col === 'handling' && !f) acts = b('done-open', 'Done') + b('cant-open', "Can't");
        if (f) {
            acts = '<input class="att-input" data-dr-f="need.text" maxlength="300" value="' + esc(f.text) + '" placeholder="' +
                esc(f.kind === 'cant' ? "Why can't it be done? (required)" : 'Reply to the supervisor (optional)') + '">' +
                (f.error ? '<div class="dr-why">' + esc(f.error) + '</div>' : '') +
                '<div class="dr-gap">' + b('need-go', f.kind === 'cant' ? "Can't" : 'Done', 'att-btn--primary') + b('need-cancel', 'Back') + '</div>';
        }
        const kind = C().NEED_TYPES[n.need_type] || '';
        return '<div class="dr-card' + (soon ? ' late' : '') + (col === 'done' ? ' dr-dim' : '') + '" data-need="' + esc(n.id) + '">' +
            '<div class="dr-top">' + (kind ? '<span class="pl k">' + esc(kind) + '</span>' : '') +
            (soon ? '<span class="pl rs">Due soon</span>' : '') + '<span class="dr-right">' + esc(dayLabel(n.needed_by)) + '</span></div>' +
            '<div class="dr-t">' + esc(n.title) + '</div>' +
            '<div class="dr-sub">' + esc((n.site && n.site.name) || '') + ' · asked by ' + esc((n.raised_by && n.raised_by.name) || '') + '</div>' +
            (n.note ? '<div class="dr-meta">' + esc(n.note) + '</div>' : '') +
            (n.photo_path ? '<div class="dr-meta"><button type="button" class="att-btn" data-dr-act="need-photo" data-path="' + esc(n.photo_path) + '">' + esc(W.photo) + '</button></div>' : '') +
            (col !== 'waiting' ? '<div class="dr-meta">' + esc(C().needLine(n)) + '</div>' : '') +
            (acts ? '<div class="dr-acts">' + acts + '</div>' : '') + '</div>';
    }

    function paintNeeds() {
        if (!S.el) return;
        const W = C().WORDS, B = S.board || {};
        const col = (title, list, key) => '<div class="dr-col"><div class="dr-gh">' + esc(title) + ' <span>· ' + arr(list).length + '</span></div>' +
            (arr(list).length ? arr(list).map((n) => needCard(n, key)).join('') : '<div class="dr-meta">Nothing here.</div>') + '</div>';
        S.el.innerHTML = (S.needsMsg ? '<div class="dr-why" role="alert">' + esc(S.needsMsg) + '</div>' : '') +
            '<div class="dr-cols">' + col(C().NEED_STATUSES.waiting, B.waiting, 'waiting') + col(C().NEED_STATUSES.handling, B.handling, 'handling') +
            col(W.doneThisWeek, B.done_week, 'done') + '</div>';
    }

    // Site pickers group by system (0133: a Project Management project can be a site too, and a name
    // may exist in both). Project Control first; an empty group is not drawn; server order kept.
    const SITE_GROUPS = [['pc', 'Project Control'], ['pm', 'Project Management']];
    // labelOf (optional) words each option; the Supervisors cards add who has the site now.
    function siteOptions(sites, valueOf, selectedValue, labelOf) {
        return SITE_GROUPS.map(([sys, label]) => {
            const mine = arr(sites).filter((s) => s.system === sys);
            if (!mine.length) return '';
            return '<optgroup label="' + esc(label) + '">' + mine.map((s) => {
                const v = valueOf(s);
                return '<option value="' + esc(v) + '"' + (selectedValue != null && selectedValue !== '' && v === selectedValue ? ' selected' : '') + '>' + esc(labelOf ? labelOf(s) : s.name) + '</option>';
            }).join('') + '</optgroup>';
        }).join('');
    }

    // ── 6. History ──────────────────────────────────────────────────
    function histToolbar() {
        const h = S.hist, sites = arr(h.data && h.data.sites);
        return '<label class="sv-date">Day <input type="date" data-dr-f="hist.day" value="' + esc(h.day) + '" max="' + esc(S.today || '') + '"></label>' +
            '<select class="sv-select" data-dr-f="hist.site" aria-label="Site"><option value="">All sites</option>' +
            siteOptions(sites, siteKey, h.site) + '</select>';
    }

    // ── 7. Supervisors (main owner only) ────────────────────────────
    const LOG = { created: 'Account created', site_assigned: 'Site assigned', site_removed: 'Site removed' };
    function timeOptions(cur) {
        let o = '';
        for (let m = 12 * 60; m <= 23 * 60; m += 30) {
            const v = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
            const h12 = Math.floor(m / 60) % 12 || 12;
            o += '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + h12 + ':' + String(m % 60).padStart(2, '0') + ' PM</option>';
        }
        return o;
    }

    // Redesign (owner, 9 Dec 2026; canvas "Daily Reports — Supervisor redesign"): coverage tiles, the
    // sites with no supervisor first, a card per supervisor, the due time and email copy in a side
    // column, the log as a table, and the Move box in place of the browser's pop-up.
    const SYS_TAG = { pc: 'PC', pm: 'PM' };
    const SYS_NAME = { pc: 'Project Control', pm: 'Project Management' };
    const LOG_TONE = { created: 'k', site_assigned: 'g', site_removed: 'r' };
    const ic = (d, size, w) => '<svg width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2) +
        '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + '</svg>';
    const ICON = {
        warn: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
        plus: '<path d="M12 5v14M5 12h14"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
        move: '<path d="M7 7h13l-4-4M17 17H4l4 4"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>'
    };
    const isActive = (p) => (p.status || 'active') === 'active';
    const initialsOf = (name) => {
        const w = String(name || '').trim().split(/\s+/).filter(Boolean);
        return ((w[0] || '').charAt(0) + (w.length > 1 ? w[w.length - 1].charAt(0) : '')).toUpperCase();
    };
    // "17:00" → "5:00 PM".
    function hm12(v) {
        const m = /^(\d{1,2}):(\d{2})/.exec(String(v || ''));
        return m ? ((+m[1] % 12) || 12) + ':' + m[2] + ' ' + (+m[1] < 12 ? 'AM' : 'PM') : '';
    }
    // "Since 2 Dec" from assigned_at, in Manila.
    function sinceLabel(iso) { const p = parts(manilaDay(iso)); return p ? 'Since ' + p.d + ' ' + MON[p.m - 1] : ''; }
    const skey = (s) => s.system + ':' + s.project_id;

    function supTiles(L) {
        const sups = arr(L.supervisors), sites = arr(L.sites);
        const on = sups.filter(isActive).length, off = sups.length - on;
        const covered = sites.filter((s) => s.supervisor_id).length, gaps = sites.length - covered;
        const pct = sites.length ? Math.round(covered / sites.length * 100) : 0;
        const tile = (cls, label, n, sub) => '<div class="dr-sum-t' + cls + '"><div class="dr-sum-l">' + esc(label) + '</div><div class="dr-sum-n">' + n + '</div>' + sub + '</div>';
        return '<div class="dr-sum">' +
            tile('', 'Supervisors', esc(sups.length), '<div class="dr-sum-s">' + esc(off ? on + ' active · ' + off + ' switched off' : (sups.length ? 'All active' : 'No accounts yet')) + '</div>') +
            tile('', 'Sites with a supervisor', esc(covered) + ' <span>of ' + esc(sites.length) + '</span>',
                '<div class="dr-sum-bar" role="img" aria-label="' + esc(pct + '% of sites have a supervisor') + '"><i style="width:' + pct + '%"></i></div>') +
            tile(gaps ? ' is-warn' : '', 'No supervisor', esc(gaps), '<div class="dr-sum-s">' + esc(gaps ? 'No report expected from these sites' : 'Every site has one') + '</div>') +
            tile('', 'Report due', esc(hm12(L.due_time)), '<div class="dr-sum-s">Monday to Saturday</div>') + '</div>';
    }

    // Sites with no supervisor: no daily report is expected from them, so they come first.
    function gapsPanel(L) {
        const gaps = arr(L.sites).filter((s) => !s.supervisor_id);
        if (!gaps.length) return '';
        const active = arr(L.supervisors).filter(isActive);
        const pick = S.uassign || {};
        const rows = gaps.map((s) => {
            const k = skey(s), nm = s.name || C().WORDS.siteRemoved;
            return '<div class="dr-gap-row"><div class="dr-gap-n"><div class="dr-gap-t">' + esc(nm) + '</div><div class="dr-sys">' + esc(SYS_NAME[s.system] || s.system) + '</div></div>' +
                (active.length
                    ? '<select class="sv-select" data-dr-f="uassign" data-site="' + esc(k) + '" aria-label="' + esc('Assign ' + nm + ' to') + '"><option value="">Choose a supervisor…</option>' +
                        active.map((p) => '<option value="' + esc(p.id) + '"' + (pick[k] === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select>' +
                        '<button type="button" class="dr-btn" data-dr-act="site-assign" data-site="' + esc(k) + '">Assign</button>'
                    : '') + '</div>';
        }).join('');
        return '<section class="dr-gaps"><div class="dr-gaps-h"><span class="dr-gaps-ic">' + ic(ICON.warn, 22, 2.2) + '</span><div>' +
            '<h3>' + esc(plural(gaps.length, 'site has', 'sites have') + ' no supervisor') + '</h3>' +
            '<div class="dr-gaps-s">No daily report is expected from a site until someone is assigned to it.' + (active.length ? '' : ' Make a supervisor account first.') + '</div></div></div>' +
            '<div class="dr-gaps-b">' + rows + '</div></section>';
    }

    function supCard(p, L) {
        const mine = arr(p.sites), on = isActive(p), sups = arr(L.supervisors);
        const free = arr(L.sites).filter((s) => s.supervisor_id !== p.id);
        const holder = (s) => { const o = s.supervisor_id ? sups.find((x) => x.id === s.supervisor_id) : null; return o ? ' · with ' + o.name : (s.supervisor_id ? '' : ' · no supervisor'); };
        const picked = (S.assign || {})[p.id] || null;
        const siteRows = mine.map((s) => {
            const nm = s.name || C().WORDS.siteRemoved;
            return '<div class="dr-site"><span class="dr-tag dr-tag-' + esc(s.system) + '">' + esc(SYS_TAG[s.system] || s.system) + '</span>' +
                '<div class="dr-site-t"><div class="dr-site-n">' + esc(nm) + '</div>' + (s.assigned_at ? '<div class="dr-site-s">' + esc(sinceLabel(s.assigned_at)) + '</div>' : '') + '</div>' +
                '<button type="button" class="dr-soft" data-dr-act="sup-remove" data-sys="' + esc(s.system) + '" data-pid="' + esc(s.project_id) + '" aria-label="' +
                esc('Remove ' + nm + ' from ' + p.name) + '">Remove</button></div>';
        }).join('');
        const foot = on
            ? '<div class="dr-sup-foot"><select class="sv-select" data-dr-f="assign" data-sup="' + esc(p.id) + '" aria-label="' + esc('Assign a site to ' + p.name) + '"><option value="">Assign a site…</option>' +
                siteOptions(free, skey, picked, (s) => s.name + holder(s)) + '</select>' +
                '<button type="button" class="dr-btn" data-dr-act="sup-assign" data-sup="' + esc(p.id) + '">Assign</button></div>'
            : '';
        return '<article class="dr-sup' + (on ? '' : ' is-off') + '"><div class="dr-sup-h"><span class="dr-av" aria-hidden="true">' + esc(initialsOf(p.name)) + '</span>' +
            '<div class="dr-sup-who"><div class="dr-sup-n">' + esc(p.name) + '</div><div class="dr-sup-e">' + esc(p.email || '') + '</div></div>' +
            '<span class="dr-pill ' + (on ? 'g' : 'k') + '">' + (on ? 'Active' : 'Switched off') + '</span></div>' +
            (mine.length ? '<div class="dr-sup-k">' + esc(plural(mine.length, 'site', 'sites')) + '</div><div class="dr-sites">' + siteRows + '</div>'
                : '<div class="dr-sup-none">' + (on ? 'No sites yet.' : 'No sites. A switched-off account can\'t be given a site.') + '</div>') +
            (!on && mine.length ? '<div class="dr-sup-none">A switched-off account can\'t be given a site.</div>' : '') + foot + '</article>';
    }

    function dueCard(L) {
        return '<section class="dr-side"><h3 class="dr-side-k">Due time</h3>' +
            '<div class="dr-due-big"><span class="dr-due-ic">' + ic(ICON.clock, 22) + '</span>' + esc(hm12(L.due_time)) + '</div>' +
            '<p class="dr-side-p">Every site with a supervisor sends one report a day, Monday to Saturday. A report after this time shows as Late.</p>' +
            '<div class="dr-row"><select class="sv-select" data-dr-f="due" aria-label="Due time">' + timeOptions(S.dueValue || L.due_time) + '</select>' +
            '<button type="button" class="dr-btn ghost" data-dr-act="due-save">Save</button></div></section>';
    }

    function logTable(L) {
        const rows = arr(L.log);
        const head = '<div class="dr-log-h"><h3 class="dr-side-k">Log</h3><span>The last 50 changes</span></div>';
        if (!rows.length) return '<section class="dr-log">' + head + '<div class="dr-meta">Nothing yet.</div></section>';
        const td = (h, cls) => '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + h + '</td>';
        return '<section class="dr-log">' + head + '<div class="dr-log-box"><table class="dr-log-t"><thead><tr>' +
            '<th scope="col" style="width:20%">When</th><th scope="col" style="width:17%">What</th><th scope="col" style="width:20%">Supervisor</th>' +
            '<th scope="col" style="width:25%">Site</th><th scope="col" style="width:18%">By</th></tr></thead><tbody>' +
            rows.map((e) => '<tr>' +
                td(esc(dayLabel(manilaDay(e.at)) + ' · ' + C().timeLabel(e.at)), 'dr-log-when') +
                td('<span class="dr-pill ' + (LOG_TONE[e.action] || 'k') + '">' + esc(LOG[e.action] || String(e.action || '').replace(/_/g, ' ')) + '</span>') +
                td(esc(e.user_name || '—'), 'dr-log-who') + td(esc(e.site_name || '—')) + td(esc(e.by_name || '—'), 'dr-log-by') + '</tr>').join('') +
            '</tbody></table></div></section>';
    }

    // The Move box: a site that already has a supervisor is moved only after a yes here.
    function moveBox() {
        const m = S.move;
        if (!m) return '';
        const who = (name, k, cls) => '<div class="dr-mv-p"><span class="dr-av' + cls + '" aria-hidden="true">' + esc(initialsOf(name)) + '</span>' +
            '<div><div class="dr-mv-k">' + k + '</div><div class="dr-mv-n">' + esc(name) + '</div></div></div>';
        return '<div class="dr-modal" data-dr-act="move-cancel"><div class="dr-mv" data-dr-act="move-stay" role="dialog" aria-modal="true" aria-labelledby="drMoveT">' +
            '<span class="dr-mv-ic">' + ic(ICON.move, 24, 2.2) + '</span>' +
            '<div><h3 id="drMoveT">' + esc('Move ' + m.site + '?') + '</h3><div class="dr-mv-s">This site already has a supervisor.</div></div>' +
            '<div class="dr-mv-ft">' + who(m.fromName, 'NOW', ' is-off') + '<span class="dr-mv-arr">' + ic(ICON.arrow, 22, 2.4) + '</span>' + who(m.toName, 'FROM NOW ON', '') + '</div>' +
            '<p class="dr-mv-p2">' + esc(m.fromName + ' stops seeing this site on the phone. Reports already sent stay on record.') + '</p>' +
            '<div class="dr-mv-acts"><button type="button" class="dr-btn ghost" data-dr-act="move-cancel">Cancel</button>' +
            '<button type="button" class="dr-btn" data-dr-act="move-go" data-dr-move-go>Move site</button></div></div></div>';
    }

    // "New supervisor account" opens User Navigator's own Add form (admin-create-user), Supervisor picked.
    function canCreate() {
        return typeof root.unOpenAddEmployeeModal === 'function' && !!(root.document && root.document.getElementById('unAddEmployeeModal'));
    }
    function openNewSupervisor() {
        const doc = root.document;
        root.unOpenAddEmployeeModal();
        const role = doc.getElementById('emp-create-role');
        if (role && role.querySelector('option[value="supervisor"]')) {
            role.value = 'supervisor';
            if (typeof root.Event === 'function') role.dispatchEvent(new root.Event('change', { bubbles: true }));
        }
        // When the form closes (saved or not), read the list again so a new account shows.
        const modal = doc.getElementById('unAddEmployeeModal');
        if (modal && typeof root.MutationObserver === 'function') {
            const mine = S;
            const ob = new root.MutationObserver(() => { if (modal.style.display === 'none') { ob.disconnect(); if (S === mine) loadSup(); } });
            ob.observe(modal, { attributes: true, attributeFilter: ['style'] });
        }
    }

    function paintSup() {
        // S.el is whichever tab drew last: never paint the Supervisors tab over another one.
        if (!S.el || !S.sup || S.tab !== 'supervisors') return;
        const L = S.sup, sups = arr(L.supervisors);
        const cards = sups.map((p) => supCard(p, L)).join('') || '<div class="dr-meta">No supervisor accounts yet.</div>';
        S.el.innerHTML = (S.supMsg ? '<div class="dr-why" role="alert">' + esc(S.supMsg) + '</div>' : '') + supTiles(L) +
            '<div class="dr-sup-grid"><div class="dr-sup-main">' + gapsPanel(L) +
            '<div class="dr-sec-h"><h3 class="dr-side-k">' + esc('Supervisors · ' + sups.length) + '</h3>' +
            (canCreate() ? '<button type="button" class="dr-hbtn" data-dr-act="sup-new">' + ic(ICON.plus, 18, 2.4) + 'New supervisor account</button>' : '') + '</div>' +
            '<div class="dr-sups">' + cards + '</div></div>' +
            '<aside class="dr-sup-aside">' + dueCard(L) + mailCard() + '</aside></div>' + logTable(L) + moveBox();
        if (S.move && S.el.querySelector) {
            const go = S.el.querySelector('[data-dr-move-go]');
            if (go && go.focus) go.focus();
        }
    }

    // The addresses every report PDF is emailed to (0132): the draft while editing, else the saved list.
    function mailList() { return S.mailDraft || arr(S.mail && S.mail.to); }
    function mailCard() {
        const head = (n) => '<div class="dr-side-hd"><h3 class="dr-side-k">Email copy of every report</h3>' + (n != null ? '<span>' + esc(n + ' of ' + C().EMAIL_MAX) + '</span>' : '') + '</div>' +
            '<p class="dr-side-p">Each address gets the full report, photos included. No addresses = no emails.</p>';
        if (!S.mail) {
            return '<section class="dr-side dr-mail">' + head(null) +
                (S.mailErr ? '<div class="dr-why" role="alert">' + esc(S.mailErr) + '</div>' : '<div class="dr-meta">Loading…</div>') + '</section>';
        }
        const list = mailList();
        const status = C().mailStatus(S.mail, new Date().toISOString());
        const tone = /^Last sent/.test(status) ? 'g' : /^Problem/.test(status) ? 'r' : 'k';
        const rows = list.length
            ? list.map((e, i) => '<div class="dr-addr">' + ic(ICON.mail, 18) + '<span>' + esc(e) + '</span><button type="button" class="dr-x" data-dr-act="mail-remove" data-i="' + i +
                '" aria-label="Remove ' + esc(e) + '">' + ic(ICON.x, 14, 2.6) + '</button></div>').join('')
            : '<div class="dr-meta">No addresses: reports are not emailed.</div>';
        const add = list.length < C().EMAIL_MAX
            ? '<div class="dr-row"><input type="text" inputmode="email" class="att-input" data-dr-f="mail.add" maxlength="254" autocomplete="email" placeholder="Type an email…" aria-label="Email address" value="' +
                esc(S.mailText) + '"><button type="button" class="dr-btn ghost" data-dr-act="mail-add">Add</button></div>'
            : '<div class="dr-meta">' + esc(C().ERRORS.TOO_MANY_EMAILS) + '</div>';
        return '<section class="dr-side dr-mail">' + head(list.length) +
            '<div class="dr-mail-st ' + tone + '"><i aria-hidden="true"></i>' + esc(status) + '</div>' +
            (S.mailMsg ? '<div class="dr-why" role="alert">' + esc(S.mailMsg) + '</div>' : '') +
            '<div class="dr-addrs">' + rows + '</div>' + add +
            '<button type="button" class="dr-btn wide" data-dr-act="mail-save">Save email list</button></section>';
    }
    // Add what is typed to a list; on a bad address or a sixth, say so on the card and return null.
    function mailAdd(list) {
        const r = C().addEmails(list, S.mailText);
        if (r.bad) { S.mailMsg = 'Check this email address: ' + r.bad; paintSup(); return null; }
        if (r.tooMany) { S.mailMsg = C().ERRORS.TOO_MANY_EMAILS; paintSup(); return null; }
        return r.list;
    }

    // ── 8. Evening summary switch (owner role) ──────────────────────
    function pushOk() {
        return typeof currentUserRole !== 'undefined' && currentUserRole === 'owner' &&
            typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in root && typeof Notification !== 'undefined' &&
            typeof _pmSwReg === 'function' && typeof PM_VAPID_PUBLIC_KEY !== 'undefined';
    }
    async function loadPush() {
        if (!pushOk()) return;
        const mine = S;
        try {
            const reg = await navigator.serviceWorker.getRegistration();
            const sub = reg && await reg.pushManager.getSubscription();
            const on = !!sub && await D().pushHas(sub.endpoint, 'summary');
            if (S === mine) { S.push = { on: !!on }; if (S.data) draw(); }
        } catch (e) { /* the switch stays off */ }
    }
    async function togglePush(want) {
        S.push = { on: !want };
        // iOS only honours the prompt inside the tap itself: ask before any await.
        const asked = want ? Notification.requestPermission() : null;
        try {
            const reg = await _pmSwReg();
            if (!reg) throw new Error('no worker');
            if (want) {
                if ((await asked) !== 'granted') throw new Error('denied');
                const key = _pmUrlB64ToUint8(PM_VAPID_PUBLIC_KEY);
                let sub = await reg.pushManager.getSubscription();
                if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
                await D().pushSave(sub.toJSON(), 'summary');
                S.push = { on: true };
            } else {
                const sub = await reg.pushManager.getSubscription();
                if (sub) await D().pushRemove(sub.endpoint, 'summary');
                S.push = { on: false };
            }
        } catch (e) {
            S.push = { on: !want, err: e && e.message === 'denied' ? 'Allow notifications for this site in the browser settings.' : errText(e) };
        }
        draw();
    }

    // ── 9. Print the day ────────────────────────────────────────────
    const PRINT_CSS =
        '@page { size: A4 portrait; margin: 14mm 12mm; }\n* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }\n' +
        'body { font: 12px/1.45 Arial, Helvetica, sans-serif; color: #1a1a1a; margin: 0; }\nh1 { font-size: 20px; margin: 4px 0 2px; }\n' +
        'h2 { font-size: 15px; margin: 0 0 2px; } h3 { font-size: 11px; margin: 8px 0 3px; text-transform: uppercase; color: #444; }\n' +
        '.sub { color: #444; margin: 0 0 4px; } .site { break-inside: avoid-page; border-top: 2px solid #1A5C3A; padding: 8px 0 10px; margin-top: 10px; }\n' +
        'ul { margin: 2px 0; padding-left: 18px; } .ph { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }\n' +
        '.ph img { width: 110px; height: 82px; object-fit: cover; border: 1px solid #ccc; } .miss { color: #666; font-style: italic; }\n';
    const PRINT_SCRIPT =
        '(function(){var imgs=[].slice.call(document.images);var waits=imgs.map(function(i){return new Promise(function(res){' +
        'if(i.complete){res();return;}i.addEventListener("load",res);i.addEventListener("error",res);});});' +
        'Promise.all(waits).then(function(){setTimeout(function(){window.print();},50);});})();';

    function siteBlock(s, urls) {
        const ch = C().statusChip(s), rep = s.report, b = (rep && rep.body) || {}, W = C().WORDS;
        let h = '<section class="site"><h2>' + esc(s.name || W.siteRemoved) + '</h2><div class="sub">' + esc(ch.text || 'No report') +
            (s.supervisor && s.supervisor.name ? ' · Supervisor: ' + esc(s.supervisor.name) : '') +
            (rep && rep.sent_by && rep.sent_by.name ? ' · by ' + esc(rep.sent_by.name) : '') +
            (s.edited_at ? ' · edited ' + esc(C().timeLabel(s.edited_at)) : '') + '</div>';
        if (!rep) return h + '</section>';
        if (rep.kind === 'no_work') return h + '<div>' + esc(W.noWork + ': ' + (C().NO_WORK_REASONS[b.reason] || '') + (b.note ? ' · ' + b.note : '')) + '</div></section>';
        const li = (list) => (list.length ? '<ul>' + list.map((x) => '<li>' + x + '</li>').join('') + '</ul>' : '<div class="miss">None</div>');
        const st = { done: W.workStates[0], ongoing: W.workStates[1], not_yet: W.workStates[2] };
        h += '<h3>Work done</h3>' + li(arr(b.work).map((w) => esc(w.text + ' - ' + (st[w.state] || '') + (w.state === 'not_yet' && w.reason ? ' (' + (C().REASONS[w.reason] || w.reason) + (w.note ? ': ' + w.note : '') + ')' : ''))));
        h += '<h3>Problems</h3><div>' + esc(C().problemsText(b.problems) || 'None') + '</div>';
        if (b.safety && b.safety.incident) h += '<h3>Safety</h3><div>' + esc(b.safety.note || 'Incident') + '</div>';
        h += '<h3>Tomorrow</h3>' + li(arr(b.plan).map((p) => esc(p.text))) + '<div>' + esc(plural(arr(b.crew).length, 'worker', 'workers') + ' planned') + '</div>';
        if (arr(rep.needs).length) h += '<h3>Needs</h3>' + li(rep.needs.map((n) => esc(n.title + ' · ' + C().needLine(n))));
        const photos = arr(b.photos).slice(0, 6);
        if (photos.length) h += '<div class="ph">' + photos.map((p) => (urls.get(p) ? '<img src="' + esc(urls.get(p)) + '" alt="">' : '<span class="miss">Photo unavailable</span>')).join('') + '</div>';
        return h + '</section>';
    }

    // Opens the window first (a press must open it), then reads the day.
    async function printDay(dayKey) {
        const w = root.open ? root.open('', '_blank') : null;
        if (!w) return 'blocked';
        const wr = (html) => { if (w.document.open) w.document.open(); w.document.write(html); if (w.document.close) w.document.close(); };
        try { w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Preparing…</title></head><body><p style="font:14px Arial;padding:24px">Preparing the day…</p></body></html>'); } catch (e) { return 'error'; }
        try {
            const data = await D().day(dayKey || null, true);
            const sites = arr(data.sites), paths = [], urls = new Map();
            sites.forEach((s) => arr(s.report && s.report.body && s.report.body.photos).slice(0, 6).forEach((p) => { if (paths.indexOf(p) < 0) paths.push(p); }));
            let next = 0;
            const worker = async () => {
                while (next < paths.length) {
                    const p = paths[next++];
                    try { urls.set(p, await D().signedUrl(p)); } catch (e) { urls.set(p, null); }
                }
            };
            await Promise.all([worker(), worker(), worker(), worker()]);
            const title = 'Daily Reports - ' + dayLong(data.day);
            wr('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>' + PRINT_CSS + '</style></head><body><h1>' + esc(title) +
                '</h1><div class="sub">' + esc(plural(sites.length, 'site', 'sites')) + '</div>' + (sites.map((s) => siteBlock(s, urls)).join('') || '<p>No reports expected today</p>') +
                '<script>' + PRINT_SCRIPT + '</scr' + 'ipt></body></html>');
            return 'printed';
        } catch (e) {
            try { wr('<!doctype html><html><head><meta charset="utf-8"><title>Daily Reports</title></head><body><p style="font:14px Arial;padding:24px">' + esc(errText(e)) + ' Close this window and try again.</p></body></html>'); } catch (e2) { /* closed */ }
            return 'error';
        }
    }

    // ── 10. Actions and wiring ──────────────────────────────────────
    // One write at a time per key; the op is kept until the server answers, so a retry records once.
    async function write(key, sig, fn, onErr) {
        if (S.busy[key]) return false;
        S.busy[key] = true;
        const mine = S, ent = S.ops[key];
        const op = ent && ent.sig === sig ? ent.op : D().newOp();
        S.ops[key] = { sig: sig, op: op };
        try {
            await fn(op);
            delete mine.ops[key];
            return true;
        } catch (e) {
            if (S === mine) onErr(errText(e));
            return false;
        } finally { delete mine.busy[key]; }
    }
    function panelMsg(panel, text) {
        const el = panel && panel.querySelector ? panel.querySelector('[data-dr-msg]') : null;
        if (el) SV().error(el, text); else if (panel) SV().error(panel, text);
    }

    async function act(name, b, panel) {
        const ds = b.dataset || {}, id = ds.id;
        if (name === 'yesterday') { S.day = addDays(S.day || S.today, -1); S.sel = null; S.loadingDay = true; draw(); return load(); }
        if (name === 'nextday') {
            if (!S.day || !S.today || S.day >= S.today) return;
            const next = addDays(S.day, 1);
            S.day = next >= S.today ? null : next; S.sel = null; S.loadingDay = true; draw(); return load();
        }
        if (name === 'today') { S.day = null; S.sel = null; S.loadingDay = true; draw(); return load(); }
        if (name === 'print') { const r = await printDay(S.day); if (r === 'blocked') SV().toast('Allow pop-ups to print the day.'); return; }
        if (name === 'reload') { S.loadError = ''; return load(); }
        if (name === 'take') {
            const ok = await write('take:' + id, '', (op) => D().takeNeed(op, id), (m) => { if (panel) panelMsg(panel, m); else { S.needsMsg = m; paintNeeds(); } });
            if (ok) { S.needsMsg = ''; await load({ refreshPanel: !!panel }); }
            return;
        }
        if (name === 'done-open' || name === 'cant-open') { S.needForm = { id: id, kind: name === 'cant-open' ? 'cant' : 'done', text: '', error: '' }; return paintNeeds(); }
        if (name === 'need-photo') {
            try {
                const u = await D().signedUrl(ds.path);
                if (u && b.parentNode) b.outerHTML = '<a class="dr-phi" href="' + esc(u) + '" target="_blank" rel="noopener"><img src="' + esc(u) + '" alt="' + esc(C().WORDS.photo) + '"></a>';
            } catch (e) { S.needsMsg = errText(e); paintNeeds(); }
            return;
        }
        if (name === 'need-cancel') { S.needForm = null; return paintNeeds(); }
        if (name === 'need-go') {
            const f = S.needForm;
            if (!f) return;
            const text = String(f.text || '').trim();
            if (f.kind === 'cant' && !text) { f.error = C().ERRORS.REASON_REQUIRED; return paintNeeds(); }
            const ok = await write(f.kind + ':' + f.id, text, (op) => (f.kind === 'cant' ? D().needCant(op, f.id, text) : D().needDone(op, f.id, text || null)),
                (m) => { f.error = m; paintNeeds(); });
            if (ok) { S.needForm = null; await load(); }
            return;
        }
        if (name === 'reply') {
            const ta = panel && panel.querySelector ? panel.querySelector('[data-dr-reply]') : null;
            const text = ta ? String(ta.value || '').trim() : '';
            if (!text) return panelMsg(panel, C().ERRORS.REPLY_EMPTY);
            const ok = await write('reply:' + id, text, (op) => D().reply(op, id, text), (m) => panelMsg(panel, m));
            if (ok) { SV().toast('Reply sent.'); await load({ refreshPanel: true }); }
            return;
        }
        if (name === 'mail-add') {
            const list = mailAdd(mailList());
            if (!list) return;
            S.mailDraft = list; S.mailText = ''; S.mailMsg = '';
            return paintSup();
        }
        if (name === 'mail-remove') {
            const list = mailList().slice(), i = Number(ds.i);
            if (i >= 0 && i < list.length) list.splice(i, 1);
            S.mailDraft = list; S.mailMsg = '';
            return paintSup();
        }
        if (name === 'mail-save') {
            // An address typed but not added is saved too.
            const list = String(S.mailText || '').trim() ? mailAdd(mailList()) : mailList();
            if (!list) return;
            if (!list.length && !(root.confirm ? root.confirm('Stop emailing reports? Reports sent while the list is empty are not emailed later.') : true)) return;
            const ok = await write('mail', JSON.stringify(list), () => D().setEmailTo(list), (m) => { S.mailMsg = m; paintSup(); });
            if (ok) { S.mailDraft = null; S.mailText = ''; S.mailMsg = ''; SV().toast('Email list saved.'); await loadMail(); }
            return;
        }
        if (name === 'due-save') {
            const v = S.dueValue || (S.sup && S.sup.due_time);
            const ok = await write('due', v, () => D().setDueTime(v), (m) => { S.supMsg = m; paintSup(); });
            if (ok) { S.supMsg = ''; await loadSup(); await load(); }
            return;
        }
        if (name === 'sup-assign') {
            const pick = S.assign && S.assign[ds.sup];
            if (!pick) { S.supMsg = 'Pick a site first.'; return paintSup(); }
            const pr = pick.split(':'), sys = pr[0], pid = pr.slice(1).join(':');
            const site = arr(S.sup.sites).find((s) => s.system === sys && s.project_id === pid);
            const sups = arr(S.sup.supervisors), from = site && site.supervisor_id ? sups.find((p) => p.id === site.supervisor_id) : null;
            if (from && from.id !== ds.sup) {
                // Already someone's site: the Move box asks first (it replaced the browser's pop-up).
                const to = sups.find((p) => p.id === ds.sup);
                S.move = { sup: ds.sup, pick: pick, site: site.name || C().WORDS.siteRemoved, fromName: from.name, toName: to ? to.name : '' };
                return paintSup();
            }
            return assignNow(ds.sup, pick);
        }
        if (name === 'move-go') { const m = S.move; if (!m) return; S.move = null; paintSup(); return assignNow(m.sup, m.pick); }
        if (name === 'move-cancel') { S.move = null; return paintSup(); }
        if (name === 'move-stay') return;
        if (name === 'site-assign') {
            const sup = S.uassign && S.uassign[ds.site];
            if (!sup) { S.supMsg = 'Pick a supervisor first.'; return paintSup(); }
            return assignNow(sup, ds.site);
        }
        if (name === 'sup-new') { if (canCreate()) openNewSupervisor(); return; }
        if (name === 'sup-remove') {
            const ok = await write('unassign:' + ds.sys + ':' + ds.pid, '', (op) => D().unassignSite(op, ds.sys, ds.pid), (m) => { S.supMsg = m; paintSup(); });
            if (ok) { S.supMsg = ''; await loadSup(); await load(); }
        }
    }

    // Give a site ("system:project id") to a supervisor: the cards and the no-supervisor list share it.
    async function assignNow(sup, pick) {
        const pr = String(pick).split(':'), sys = pr[0], pid = pr.slice(1).join(':');
        const ok = await write('assign:' + pick, sup, (op) => D().assignSite(op, sup, sys, pid), (m) => { S.supMsg = m; paintSup(); });
        if (ok) { S.supMsg = ''; S.assign = {}; S.uassign = {}; await loadSup(); await load(); }
    }

    function field(name, t, type) {
        if (name === 'need.text') { if (S.needForm) S.needForm.text = t.value; return; }
        if (name === 'due') { S.dueValue = t.value; return; }
        if (name === 'mail.add') { S.mailText = t.value; return; }
        if (name === 'assign') { S.assign = S.assign || {}; S.assign[t.dataset.sup] = t.value; return; }
        if (name === 'uassign') { S.uassign = S.uassign || {}; S.uassign[t.dataset.site] = t.value; return; }
        if (type !== 'change') return;
        if (name === 'push') { togglePush(!!t.checked); return; }
        if (name === 'hist.day') { if (t.value) { S.hist.day = t.value; S.sel = null; loadHist(); } return; }
        if (name === 'hist.site') { S.hist.site = t.value; S.sel = null; draw(); }
    }

    function bind(host) {
        if (host.__drBound) return;
        host.__drBound = true;
        const closest = (e, sel) => (e.target && e.target.closest ? e.target.closest(sel) : null);
        host.addEventListener('click', (e) => {
            const b = closest(e, '[data-dr-act]');
            if (b && S) act(b.dataset.drAct, b, null);
        });
        ['input', 'change'].forEach((type) => host.addEventListener(type, (e) => {
            const t = closest(e, '[data-dr-f]');
            if (t && S) field(t.dataset.drF, t, type);
        }));
        // Enter in the email box acts like Add; Escape closes the Move box.
        host.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && S && S.move) { S.move = null; paintSup(); return; }
            const t = closest(e, '[data-dr-f]');
            if (!t || !S || t.dataset.drF !== 'mail.add' || e.key !== 'Enter') return;
            if (e.preventDefault) e.preventDefault();
            S.mailText = t.value;
            act('mail-add', t, null);
        });
    }

    function initDailyReports(host) {
        if (!host) return;
        S = freshState(host);
        if (openOn) S.tab = openOn;
        // A past year (js/year-view.js) opens on History, at its last day.
        const past = !openOn && root.YearView && root.YearView.isPast();
        if (past) { S.tab = 'history'; S.hist.day = root.YearView.defaultDay(''); }
        bind(host);
        draw();
        load();
        if (past) loadHist();
        loadSup();
        loadPush();
    }

    root.initDailyReports = initDailyReports;
    root.DailyReportsAdmin = { printDay: printDay, openNeeds: openNeeds, mayLeave: mayLeave };
})(typeof window !== 'undefined' ? window : globalThis);
