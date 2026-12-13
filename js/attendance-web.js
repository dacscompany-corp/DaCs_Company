// ════════════════════════════════════════════════════════════════════
// Attendance on the web (attendance.html) — the screens.
//
// Sign in → Terms (once) → Today → Time In / Time Out → Recorded.
// Time In:  place → face photo → optional note → send.
// Time Out: place → 3–6 work photos → note (15+ characters) → send.
//
// Words, dates, paths and refusals come from AttWebCore; every server call
// goes through AttWebData (this file never touches the database). The page
// only records while online: nothing is saved on the phone, and a record is
// never shown as saved until the server answers.
//
// One state object S, one draw(). Text boxes update S in place (no redraw,
// so the keyboard stays up); taps redraw. Events are delegated on the host:
// data-act on buttons, data-f on fields. Plain ES2017 for iPhone Safari.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const C = () => root.AttWebCore;
    const D = () => root.AttWebData;
    const W = () => root.WmLoader;
    const doc = root.document;
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const SITEKEY = '0x4AAAAAADgIAGT-ZrooN5eY';
    const TIP_KEY = 'aw-tip-hidden';

    // Line icons. Plain strings: nothing from the server is ever put in here.
    const ICON = {
        in: '<path d="M17 7 7 17"/><path d="M16 17H7V8"/>',
        out: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
        back: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
        camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.5-2h4.4l1.5 2h1.8A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.5" r="3.6"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        x: '<path d="M18 6 6 18M6 6l12 12"/>',
        check: '<path d="m5 12 5 5L20 7"/>',
        dots: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
        pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
        share: '<path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
        eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
        arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    };
    const ico = (name) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[name] + '</svg>';

    const S = {
        view: 'boot',           // boot | bootError | signin | terms | refused | home | flow | done
        bootText: 'Loading…',
        bootErr: null,
        uid: null,
        prof: null,
        refusal: null,
        signin: { busy: false, err: null },
        terms: { busy: false, err: null },
        rec: undefined,         // today's record: undefined = not loaded yet, null = none
        days: [],
        wd: null,
        homeBusy: false,
        homeErr: null,
        menu: false,
        places: [],
        flow: null,
        done: null,
    };
    let host = null;
    let captchaId = null;
    let lastScreen = '';

    // ── Clock ───────────────────────────────────────────────────────────
    const nowMs = () => (D().clockReady() ? D().serverNow() : Date.now());

    // ── Draw ────────────────────────────────────────────────────────────
    function draw() {
        if (!host) return;
        const screen = S.view + (S.flow ? ':' + S.flow.step : '');
        if (S.view === 'signin') {
            if (!host.querySelector('[data-form="signin"]')) {
                host.innerHTML = signInHTML();
                fillArt();
                renderCaptcha();
            }
            paintSignIn();
        } else {
            captchaId = null;
            host.innerHTML = ({
                boot: bootHTML, bootError: bootErrorHTML, terms: termsHTML, refused: refusedHTML,
                home: homeHTML, flow: flowHTML, done: doneHTML,
            }[S.view] || bootHTML)();
            fillArt();
        }
        if (screen !== lastScreen) {
            lastScreen = screen;
            try { root.scrollTo(0, 0); } catch (e) { /* old browsers */ }
        }
    }
    function fillArt() { if (W()) W().fill(host); }

    function bootHTML() {
        return '<div class="aw-boot">' + (W() ? W().block(S.bootText, { bars: 20 }) : esc(S.bootText)) + '</div>';
    }
    function errBox(code) {
        const w = C().words(code);
        return '<div class="aw-err" role="alert">' + esc(w[0]) + '<span class="aw-tl">' + esc(w[1]) + '</span></div>';
    }
    function bootErrorHTML() {
        return '<div class="aw-wrap">' + topHTML(false) +
            errBox(S.bootErr) +
            '<button class="aw-go" data-act="retry-enter">Try again</button>' +
            '<button class="aw-go is-quiet" data-act="signout">Sign out</button></div>';
    }
    function topHTML(withMenu) {
        let h = '<div class="aw-top"><span data-wm="logo" data-wm-mode="rest"></span><span class="aw-top-name">Attendance</span><span class="aw-top-sp"></span>';
        if (withMenu) {
            h += '<div class="aw-menu"><button class="aw-iconbtn" data-act="menu" aria-label="Menu" aria-expanded="' + (S.menu ? 'true' : 'false') + '">' + ico('dots') + '</button>';
            if (S.menu) {
                const p = S.prof || {};
                h += '<div class="aw-menu-pop"><div class="aw-menu-who">' + esc(p.display_name || '') + (p.email ? '<br>' + esc(p.email) : '') + '</div>' +
                    '<button data-act="reload">Refresh</button><button data-act="signout">Sign out</button></div>';
            }
            h += '</div>';
        }
        return h + '</div>';
    }

    // ── Sign in (drawn once; the captcha widget must survive) ───────────
    function signInHTML() {
        return '<div class="wm-login">' +
            '<section class="wm-brand wm-green" aria-hidden="true">' +
            '<span data-wm="logo" data-wm-mode="once"></span>' +
            '<div class="wm-brand-art"><span data-wm="art" data-wm-mode="once"></span></div>' +
            '<div><div class="wm-brand-name">DAC\'S Attendance</div><div class="wm-brand-tag">TIME IN · TIME OUT</div></div>' +
            '</section>' +
            '<div class="wm-login-main">' +
            '<form class="wm-card" data-form="signin" novalidate>' +
            '<div class="wm-card-top"><div><h1>Welcome back</h1>' +
            '<p class="wm-card-sub">Use the email your admin gave you. It is the <b>same account as WorkMate</b>.</p></div></div>' +
            '<div class="wm-error" id="awSignErr" role="alert"></div>' +
            '<label class="wm-field" for="awEmail">Email<span class="wm-input">' +
            '<svg class="wm-ico" viewBox="0 0 24 24" fill="none" stroke="#6B6B66" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/></svg>' +
            '<input type="email" id="awEmail" class="wm-f" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Enter your email"></span></label>' +
            '<label class="wm-field" for="awPassword">Password<span class="wm-input">' +
            '<svg class="wm-ico" viewBox="0 0 24 24" fill="none" stroke="#6B6B66" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>' +
            '<input type="password" id="awPassword" class="wm-f wm-pw" autocomplete="current-password" placeholder="Enter your password">' +
            '<button type="button" class="wm-eye" data-act="eye" aria-label="Show or hide the password">' + ico('eye') + '</button></span></label>' +
            '<div class="wm-check"><div id="awCaptcha"></div></div>' +
            '<button type="submit" class="wm-go" id="awSignBtn">Sign in ' + ico('arrow') + '</button>' +
            '</form>' +
            '<div class="aw-help">No account? Call the office.</div>' +
            '</div></div>';
    }
    function paintSignIn() {
        const err = doc.getElementById('awSignErr');
        const btn = doc.getElementById('awSignBtn');
        if (err) {
            if (S.signin.err) {
                const w = C().words(S.signin.err);
                err.textContent = w[0] + ' ' + w[1];
                err.classList.add('show');
            } else {
                err.textContent = '';
                err.classList.remove('show');
            }
        }
        if (btn) {
            btn.disabled = S.signin.busy;
            btn.firstChild.nodeValue = S.signin.busy ? 'Signing in… ' : 'Sign in ';
        }
    }
    function renderCaptcha() {
        const el = doc.getElementById('awCaptcha');
        if (!el || captchaId != null || !root.turnstile || typeof root.turnstile.render !== 'function') return;
        try { captchaId = root.turnstile.render(el, { sitekey: SITEKEY, theme: 'light' }); } catch (e) { captchaId = null; }
    }
    function captchaToken() {
        try { return captchaId != null ? root.turnstile.getResponse(captchaId) || '' : ''; } catch (e) { return ''; }
    }
    function captchaReset() {
        try { if (captchaId != null) root.turnstile.reset(captchaId); } catch (e) { /* a fresh render will follow */ }
    }
    root.attTurnstileReady = function () { if (S.view === 'signin') renderCaptcha(); };

    async function doSignIn() {
        if (S.signin.busy) return;
        const email = (doc.getElementById('awEmail') || {}).value || '';
        const password = (doc.getElementById('awPassword') || {}).value || '';
        if (!email.trim() || !password) { S.signin.err = 'INVALID_CREDENTIALS'; return draw(); }
        const token = captchaToken();
        if (!token) { S.signin.err = 'CAPTCHA'; return draw(); }
        S.signin = { busy: true, err: null };
        draw();
        try {
            const session = await D().signIn(email, password, token);
            S.signin = { busy: false, err: null };
            await enter(session.user.id);
        } catch (e) {
            captchaReset();
            S.signin = { busy: false, err: C().signInCode(e) };
            if (S.signin.err === 'UNEXPECTED') D().report('signin', e && e.message, e && e.stack);
            draw();
        }
    }
    function toSignIn() {
        S.view = 'signin';
        S.uid = null; S.prof = null; S.rec = undefined; S.days = []; S.flow = null; S.done = null; S.menu = false;
        draw();
    }

    // ── After sign-in: who, then the Terms ──────────────────────────────
    async function enter(uid) {
        S.uid = uid;
        S.view = 'boot';
        S.bootText = 'Loading your account…';
        draw();
        try {
            const prof = await D().profile(uid);
            const why = C().refusalFor(prof);
            if (why) { S.refusal = why; S.view = 'refused'; return draw(); }
            S.prof = prof;
            if (!(await D().termsAccepted(uid))) { S.terms = { busy: false, err: null }; S.view = 'terms'; return draw(); }
            S.view = 'home';
            draw();
            loadHome();
        } catch (e) {
            const code = C().failureCode(e);
            if (code === 'AUTH_REQUIRED') return toSignIn();
            if (code === 'UNEXPECTED') D().report('enter', e && e.message, e && e.stack);
            S.bootErr = code;
            S.view = 'bootError';
            draw();
        }
    }
    function refusedHTML() {
        return '<div class="aw-wrap">' + topHTML(false) +
            '<div class="aw-hello">This page is for workers</div>' + errBox(S.refusal) +
            '<button class="aw-go is-quiet" data-act="signout">Sign out</button></div>';
    }
    function termsHTML() {
        const T = C().TERMS;
        let h = '<div class="aw-wrap aw-terms">' + topHTML(false) +
            '<h2>Before you start</h2><p class="aw-sub">Please read and accept the attendance rules. Basahin at tanggapin ang mga patakaran.</p>' +
            '<div class="aw-card"><b>' + esc(T.title) + '</b><div class="aw-muted">Version ' + esc(T.version) + '</div>';
        T.clauses.forEach((c, i) => {
            h += '<div class="aw-clause"><b>' + (i + 1) + '. ' + esc(c.heading) + '</b><p>' + esc(c.english) + '</p><p class="aw-tl">' + esc(c.tagalog) + '</p></div>';
        });
        h += '</div>' + (S.terms.err ? errBox(S.terms.err) : '') +
            '<button class="aw-go" data-act="terms-yes"' + (S.terms.busy ? ' disabled' : '') + '>' + (S.terms.busy ? 'Saving…' : 'I agree') + '</button>' +
            '<button class="aw-go is-quiet" data-act="signout">Not now, sign out</button></div>';
        return h;
    }
    async function acceptTerms() {
        if (S.terms.busy || !S.prof) return;
        S.terms = { busy: true, err: null };
        draw();
        try {
            await D().acceptTerms(S.prof);
            S.view = 'home';
            draw();
            loadHome();
        } catch (e) {
            const code = C().failureCode(e);
            if (code === 'AUTH_REQUIRED') return toSignIn();
            if (code === 'UNEXPECTED') D().report('terms', e && e.message, e && e.stack);
            S.terms = { busy: false, err: code };
            draw();
        }
    }

    // ── Today ───────────────────────────────────────────────────────────
    async function loadHome() {
        if (S.homeBusy) return;
        S.homeBusy = true;
        S.homeErr = null;
        draw();
        try {
            try { await D().syncClock(); } catch (e) {
                if (C().failureCode(e) === 'AUTH_REQUIRED') throw e;   // signal trouble: the reads below say so
            }
            const now = nowMs();
            const wd = C().workDate(now);
            const both = await Promise.all([D().today(S.uid, wd), D().recent(S.uid, C().workDateMinus(now, 13), wd)]);
            S.wd = wd;
            S.rec = both[0];
            S.days = both[1];
        } catch (e) {
            const code = C().failureCode(e);
            S.homeBusy = false;
            if (code === 'AUTH_REQUIRED') return toSignIn();
            if (code === 'UNEXPECTED') D().report('home', e && e.message, e && e.stack);
            S.homeErr = code;
        }
        S.homeBusy = false;
        if (S.view === 'home') draw();
    }
    const firstName = (p) => String((p && p.display_name) || '').trim().split(/\s+/)[0] || 'there';
    const isIOS = () => /iPhone|iPad|iPod/.test(root.navigator.userAgent) || (root.navigator.platform === 'MacIntel' && root.navigator.maxTouchPoints > 1);
    const isStandalone = () => root.navigator.standalone === true || (root.matchMedia && root.matchMedia('(display-mode: standalone)').matches);
    function tipHidden() { try { return root.localStorage.getItem(TIP_KEY) === '1'; } catch (e) { return false; } }

    function statusCardHTML() {
        if (S.homeErr) return errBox(S.homeErr) + '<button class="aw-go is-quiet" data-act="reload">Try again</button>';
        if (S.rec === undefined) return '<div class="aw-card"><span class="aw-pill aw-mono">Checking</span><div class="aw-big">Checking today…</div></div>';
        const r = S.rec;
        const st = C().dayState(r);
        const tin = r && r.timein_at ? C().timeLabel(Date.parse(r.timein_at)) : '';
        if (st === 'none') {
            return '<div class="aw-card"><span class="aw-pill aw-mono">Not timed in</span>' +
                '<div class="aw-big">You haven\'t timed in today.</div>' +
                '<button class="aw-go" data-act="start-in"' + (S.homeBusy ? ' disabled' : '') + '>' + ico('in') + 'Time In</button></div>';
        }
        if (st === 'working') {
            return '<div class="aw-card"><span class="aw-pill is-green aw-mono">Working</span>' +
                '<div class="aw-big">Timed in at ' + esc(tin) + '</div><div class="aw-line">at ' + esc(r.timein_project_name) + '</div>' +
                '<button class="aw-go is-brown" data-act="start-out"' + (S.homeBusy ? ' disabled' : '') + '>' + ico('out') + 'Time Out</button></div>';
        }
        if (st === 'complete') {
            const tout = r.timeout_at ? C().timeLabel(Date.parse(r.timeout_at)) : '';
            const hrs = C().hoursLabel(r.total_minutes);
            return '<div class="aw-card"><span class="aw-pill is-green aw-mono">Done for today</span>' +
                '<div class="aw-big">' + esc(tin) + ' – ' + esc(tout) + '</div>' +
                '<div class="aw-line">' + esc([hrs, r.timeout_project_name || r.timein_project_name].filter(Boolean).join(' · ')) + '</div>' +
                '<div class="aw-muted" style="margin-top:10px">See you tomorrow.</div></div>';
        }
        return '<div class="aw-card"><span class="aw-pill is-red aw-mono">Closed</span>' +
            '<div class="aw-big">Today was closed by the office.</div><div class="aw-line">Call the office if this is wrong.</div></div>';
    }
    function daysHTML() {
        const list = (S.days || []).filter((d) => d && d.timein_at);
        if (!list.length) return '<div class="aw-days"><div class="aw-empty">No attendance in the last 14 days.</div></div>';
        return '<div class="aw-days">' + list.map((d) => {
            const st = C().dayState(d);
            const tin = C().timeLabel(Date.parse(d.timein_at));
            const tout = d.timeout_at ? C().timeLabel(Date.parse(d.timeout_at)) : (st === 'working' ? 'still in' : 'no Time Out');
            const place = d.timeout_project_name && d.timeout_project_name !== d.timein_project_name
                ? d.timein_project_name + ' → ' + d.timeout_project_name : d.timein_project_name;
            return '<div class="aw-day"><div class="aw-day-d">' + esc(C().dayLabel(d.work_date)) + '</div>' +
                '<div class="aw-day-t"><div>' + esc(tin + ' – ' + tout) + '</div><div class="aw-muted">' + esc(place || '') + '</div></div>' +
                '<div class="aw-day-h">' + esc(C().hoursLabel(d.total_minutes)) + '</div></div>';
        }).join('') + '</div>';
    }
    function homeHTML() {
        const p = S.prof || {};
        const now = nowMs();
        let h = '<div class="aw-wrap">' + topHTML(true) +
            '<div class="aw-hello">' + esc(C().greeting(now)) + ', ' + esc(firstName(p)) + '</div>' +
            '<div class="aw-sub">' + esc(C().dayLabel(S.wd || C().workDate(now))) + (p.worker_no ? ' · ' + esc(p.worker_no) : '') + '</div>' +
            statusCardHTML();
        if (isIOS() && !isStandalone() && !tipHidden()) {
            h += '<div class="aw-tip">' + ico('share') + '<div><b>Put this on your Home Screen.</b> In Safari tap Share, then <b>Add to Home Screen</b>. Open it from there next time.' +
                '<br><button class="aw-link" data-act="hide-tip">Got it</button></div></div>';
        }
        h += '<div class="aw-h aw-mono">Last 14 days</div>' + daysHTML() +
            '<button class="aw-link" data-act="reload">' + (S.homeBusy ? 'Refreshing…' : 'Refresh') + '</button></div>';
        return h;
    }

    // ── Time In / Time Out ──────────────────────────────────────────────
    const placeKey = (p) => p.system + ':' + p.id;
    const placeByKey = (k) => (S.places || []).filter((p) => placeKey(p) === k)[0] || null;
    function timeInPlaceKey(r) {
        if (!r) return null;
        const id = r.timein_folder_id || r.timein_pm_project_id || r.timein_office_id;
        return r.timein_project_system && id ? r.timein_project_system + ':' + id : null;
    }

    async function startFlow(dir) {
        const st = C().dayState(S.rec);
        if ((dir === 'in' && st !== 'none') || (dir === 'out' && st !== 'working')) return loadHome();
        S.menu = false;
        S.flow = { dir: dir, step: 1, placeKey: null, shotPlaceKey: null, selfie: null, photos: [], note: '',
            eventId: C().newEventId(), loading: true, loadErr: null, prep: false, sending: false, phase: '', err: null };
        S.view = 'flow';
        draw();
        const f = S.flow;
        try {
            await D().syncClock();
            S.places = await D().places();
            const keep = dir === 'out' ? timeInPlaceKey(S.rec) : null;
            if (keep && placeByKey(keep)) f.placeKey = keep;
            else if (S.places.length === 1) f.placeKey = placeKey(S.places[0]);
        } catch (e) {
            const code = C().failureCode(e);
            if (code === 'AUTH_REQUIRED') return toSignIn();
            if (code === 'UNEXPECTED') D().report('flow-start', e && e.message, e && e.stack);
            f.loadErr = code;
        }
        f.loading = false;
        if (S.flow === f) draw();
    }
    function dropShots(f) {
        if (f.selfie) { try { URL.revokeObjectURL(f.selfie.url); } catch (e) { /* gone */ } }
        f.photos.forEach((p) => { try { URL.revokeObjectURL(p.url); } catch (e) { /* gone */ } });
        f.selfie = null;
        f.photos = [];
    }
    function leaveFlow() {
        if (S.flow) dropShots(S.flow);
        S.flow = null;
        S.view = 'home';
        draw();
        loadHome();
    }

    function flowHead(f, title, sub) {
        const out = f.dir === 'out';
        return '<div class="aw-flow-head">' +
            '<button class="aw-iconbtn" data-act="back" aria-label="Back"' + (f.sending ? ' disabled' : '') + '>' + ico('back') + '</button>' +
            '<span class="aw-pill ' + (out ? 'is-brown' : 'is-green') + ' aw-mono">' + ico(out ? 'out' : 'in').replace('<svg ', '<svg width="14" height="14" ') + (out ? 'Time Out' : 'Time In') + '</span>' +
            '<span class="aw-step aw-mono">Step ' + f.step + ' of 3</span></div>' +
            '<div class="aw-bar"><span style="width:' + Math.round(f.step / 3 * 100) + '%"></span></div>' +
            '<div class="aw-q">' + esc(title) + '</div>' + (sub ? '<div class="aw-qsub">' + esc(sub) + '</div>' : '');
    }
    function flowHTML() {
        const f = S.flow;
        const out = f.dir === 'out';
        let h = '<div class="aw-wrap ' + (out ? 'is-out' : 'is-in') + '">';
        if (f.loading) return h + flowHead(f, 'Getting ready…', '') + '<div class="aw-sending">' + W().art('work') + '</div></div>';
        if (f.loadErr) {
            return h + flowHead(f, out ? 'Time Out' : 'Time In', '') + errBox(f.loadErr) +
                '<button class="aw-go" data-act="retry-flow">Try again</button><button class="aw-go is-quiet" data-act="back">Back</button></div>';
        }
        if (f.sending) {
            return h + flowHead(f, out ? 'Sending your Time Out' : 'Sending your Time In', '') +
                '<div class="aw-sending">' + W().art('work') + '<b>' + esc(f.phase) + '</b><span class="aw-muted">Keep this page open.</span></div></div>';
        }
        if (f.step === 1) h += stepPlaceHTML(f);
        else if (f.step === 2) h += out ? stepWorkPhotosHTML(f) : stepSelfieHTML(f);
        else h += stepNoteHTML(f);
        return h + '</div>';
    }
    function stepPlaceHTML(f) {
        const out = f.dir === 'out';
        let h = flowHead(f, out ? 'Where are you ending today?' : 'Where are you working today?', 'Choose the place you are at now.');
        if (!S.places.length) {
            return h + errBox('PROJECT_UNAVAILABLE') + '<p class="aw-muted">No place is open for you. Call the office.</p>';
        }
        h += '<div class="aw-places" role="radiogroup">';
        S.places.forEach((p) => {
            const on = f.placeKey === placeKey(p);
            h += '<button class="aw-place' + (on ? ' is-on' : '') + '" role="radio" aria-checked="' + on + '" data-act="place" data-key="' + esc(placeKey(p)) + '">' +
                '<span class="aw-dot"></span><span>' + esc(p.name) + (p.system === 'office' ? '<small>Office</small>' : '') + '</span></button>';
        });
        return h + '</div><button class="aw-go' + (out ? ' is-brown' : '') + '" data-act="next"' + (f.placeKey ? '' : ' disabled') + '>Next</button>';
    }
    function stepSelfieHTML(f) {
        let h = flowHead(f, 'Take a photo of your face', 'Use the front camera. The time and place are added to the photo.');
        h += f.err ? errBox(f.err) : '';
        if (f.prep) return h + '<div class="aw-sending">' + W().art('work') + '<b>Preparing the photo…</b></div>';
        if (!f.selfie) {
            return h + '<label class="aw-cam">' + ico('camera') + 'Open the camera<small>Face the camera, in good light.</small>' +
                '<input class="aw-file" type="file" accept="image/*" capture="user" data-f="selfie"></label>';
        }
        return h + '<div class="aw-shot"><img src="' + esc(f.selfie.url) + '" alt="Your Time In photo"></div>' +
            '<div class="aw-row"><label class="aw-go is-quiet">Retake<input class="aw-file" type="file" accept="image/*" capture="user" data-f="selfie"></label>' +
            '<button class="aw-go" data-act="next">Use photo</button></div>';
    }
    function stepWorkPhotosHTML(f) {
        const MIN = C().MIN_WORK_PHOTOS, MAX = C().MAX_WORK_PHOTOS;
        let h = flowHead(f, 'Take ' + MIN + ' to ' + MAX + ' photos of today\'s work', 'Show what you did today. Use the back camera — no selfies.');
        h += f.err ? errBox(f.err) : '';
        h += '<div class="aw-grid">';
        f.photos.forEach((p, i) => {
            h += '<div class="aw-thumb"><img src="' + esc(p.url) + '" alt="Work photo ' + (i + 1) + '">' +
                '<button data-act="drop-photo" data-i="' + i + '" aria-label="Remove photo ' + (i + 1) + '">' + ico('x') + '</button></div>';
        });
        if (f.prep) h += '<div class="aw-add">…</div>';
        else if (f.photos.length < MAX) {
            h += '<label class="aw-add">' + ico('camera') + (f.photos.length ? 'Add photo' : 'Take photo') +
                '<input class="aw-file" type="file" accept="image/*" capture="environment" data-f="work"></label>';
        }
        h += '</div>';
        const n = f.photos.length;
        h += '<div class="aw-count' + (n >= MIN ? ' is-ok' : '') + '">' + n + ' of ' + MAX + ' photos' +
            (n < MIN ? ' — ' + (MIN - n) + ' more needed' : '') + '</div>';
        return h + '<button class="aw-go is-brown" data-act="next"' + (n >= MIN && !f.prep ? '' : ' disabled') + '>Next</button>';
    }
    function noteLeftHTML(f) {
        const left = C().noteMissing(f.note);
        return left > 0 ? left + ' more character' + (left === 1 ? '' : 's') + ' needed' : 'Looks good.';
    }
    function canSend(f) {
        return f.dir === 'in' ? !!f.selfie : f.photos.length >= C().MIN_WORK_PHOTOS && C().noteMissing(f.note) === 0;
    }
    function stepNoteHTML(f) {
        const out = f.dir === 'out';
        const place = placeByKey(f.placeKey);
        let h = flowHead(f, out ? 'What did you work on today?' : 'Anything to add?', out ? 'Write at least ' + C().MIN_NOTE_CHARS + ' characters.' : 'Optional.');
        h += '<textarea class="aw-note" data-f="note" maxlength="500" placeholder="' + (out ? 'e.g. Laid hollow blocks on the 2nd floor wall' : 'e.g. Masonry, Block A') + '">' + esc(f.note) + '</textarea>';
        if (out) {
            h += '<div class="aw-left' + (C().noteMissing(f.note) === 0 ? ' is-ok' : '') + '" id="awLeft">' + esc(noteLeftHTML(f)) + '</div>';
        } else {
            h += '<div class="aw-chips">' + C().CHIPS.map((c) => '<button class="aw-chip' + (C().chipOn(f.note, c) ? ' is-on' : '') + '" data-act="chip" data-chip="' + esc(c) + '">' + esc(c) + '</button>').join('') + '</div>';
        }
        h += '<div class="aw-loc">' + ico('pin') + '<div>Your location is checked only when you tap ' + (out ? 'Time Out' : 'Time In') + ' at <b>' + esc(place ? place.name : '') + '</b>. If Safari asks, tap <b>Allow</b>.</div></div>';
        if (f.err) {
            h += errBox(f.err);
            if (f.err === 'AUTH_REQUIRED') return h + '<button class="aw-go is-quiet" data-act="signout">Sign in again</button>';
            if (!C().canRetry(f.err)) return h + '<button class="aw-go is-quiet" data-act="leave">Back to today</button>';
        }
        return h + '<button class="aw-go' + (out ? ' is-brown' : '') + '" id="awSend" data-act="send"' + (canSend(f) ? '' : ' disabled') + '>' +
            ico(out ? 'out' : 'in') + (f.err ? 'Try again' : (out ? 'Time Out now' : 'Time In now')) + '</button>';
    }

    function flowBack() {
        const f = S.flow;
        if (!f || f.sending) return;
        f.err = null;
        if (f.step > 1 && !f.loadErr) { f.step--; return draw(); }
        leaveFlow();
    }
    function flowNext() {
        const f = S.flow;
        if (!f) return;
        f.err = null;
        if (f.step === 1) {
            if (!placeByKey(f.placeKey)) return;
            // Photos carry the place in their stamp: a new place needs new photos.
            if (f.shotPlaceKey && f.shotPlaceKey !== f.placeKey) dropShots(f);
            f.step = 2;
        } else if (f.step === 2) {
            if (f.dir === 'in' ? !f.selfie : f.photos.length < C().MIN_WORK_PHOTOS) return;
            f.step = 3;
        }
        draw();
    }

    // ── Photos: fresh from the camera, resized, stamped ─────────────────
    function loadImage(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => resolve({ img: img, url: url });
            img.onerror = () => { URL.revokeObjectURL(url); reject(Object.assign(new Error('PHOTO_UNREADABLE'), { attCode: 'PHOTO_UNREADABLE' })); };
            img.src = url;
        });
    }
    function roundRect(g, x, y, w, h, r) {
        g.beginPath();
        g.moveTo(x + r, y);
        g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
        g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
        g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
        g.closePath();
    }
    /** The DAC'S house mark (the WorkMate badge), `size` px square. */
    function drawMark(g, x, y, size) {
        g.save();
        g.translate(x, y);
        g.scale(size / 100, size / 100);
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.strokeStyle = '#1A5C3A';
        g.lineWidth = 9;
        ['M14 42 L14 36 L50 12 L86 36 L86 42', 'M14 60 L14 86 L38 86', 'M62 86 L86 86 L86 60'].forEach((d) => g.stroke(new Path2D(d)));
        g.strokeStyle = '#C9A86A';
        g.lineWidth = 8;
        g.stroke(new Path2D('M40 86 L40 64 L60 64 L60 86'));
        g.restore();
    }
    /** WorkMate's caption card, top left: mark | place / '1 Sep 2026 · 3:00 PM'. */
    function drawStamp(g, w, h, placeName, at) {
        const base = Math.max(14, Math.round(Math.min(w, h) * 0.034));
        const small = Math.round(base * 0.86);
        const pad = Math.round(base * 0.7);
        const mark = Math.round(base * 2.1);
        const line1 = C().captionPlace(placeName);
        const line2 = C().stamp(at);
        g.font = '700 ' + base + 'px Barlow, system-ui, sans-serif';
        const w1 = g.measureText(line1).width;
        g.font = '500 ' + small + 'px Barlow, system-ui, sans-serif';
        const w2 = g.measureText(line2).width;
        const boxW = Math.min(w - pad * 2, pad * 3 + mark + Math.max(w1, w2));
        const boxH = pad * 2 + Math.max(mark, base * 1.2 + small * 1.2);
        g.fillStyle = 'rgba(255,255,255,0.93)';
        roundRect(g, pad, pad, boxW, boxH, Math.round(base * 0.6));
        g.fill();
        drawMark(g, pad * 2, pad + (boxH - mark) / 2, mark);
        const tx = pad * 3 + mark;
        const ty = pad + (boxH - (base * 1.2 + small * 1.2)) / 2;
        g.textBaseline = 'top';
        g.fillStyle = '#1B1B19';
        g.font = '700 ' + base + 'px Barlow, system-ui, sans-serif';
        g.fillText(line1, tx, ty);
        g.fillStyle = '#3A3A37';
        g.font = '500 ' + small + 'px Barlow, system-ui, sans-serif';
        g.fillText(line2, tx, ty + base * 1.2);
    }
    async function preparePhoto(file, placeName, at) {
        const loaded = await loadImage(file);
        try {
            const img = loaded.img;
            const w0 = img.naturalWidth, h0 = img.naturalHeight;
            if (!w0 || !h0) throw Object.assign(new Error('PHOTO_UNREADABLE'), { attCode: 'PHOTO_UNREADABLE' });
            const k = Math.min(1, 1600 / Math.max(w0, h0));
            const w = Math.round(w0 * k), h = Math.round(h0 * k);
            const cv = doc.createElement('canvas');
            cv.width = w;
            cv.height = h;
            const g = cv.getContext('2d');
            g.drawImage(img, 0, 0, w, h);
            drawStamp(g, w, h, placeName, at);
            return await new Promise((resolve, reject) => cv.toBlob((b) => (b ? resolve(b)
                : reject(Object.assign(new Error('PHOTO_UNREADABLE'), { attCode: 'PHOTO_UNREADABLE' }))), 'image/jpeg', 0.82));
        } finally {
            URL.revokeObjectURL(loaded.url);
        }
    }
    async function onPhoto(input) {
        const f = S.flow;
        const file = input.files && input.files[0];
        const kind = input.getAttribute('data-f');
        input.value = '';
        if (!f || !file || f.prep) return;
        f.err = null;
        if (!C().freshShot(file.lastModified, Date.now())) { f.err = 'PHOTO_NOT_FRESH'; return draw(); }
        // The shutter moment, on the server's clock: this is the time recorded.
        const at = nowMs();
        const place = placeByKey(f.placeKey);
        f.prep = true;
        draw();
        try {
            const blob = await preparePhoto(file, place ? place.name : '', at);
            const shot = { blob: blob, url: URL.createObjectURL(blob), at: at };
            f.shotPlaceKey = f.placeKey;
            if (kind === 'selfie') {
                if (f.selfie) URL.revokeObjectURL(f.selfie.url);
                f.selfie = shot;
            } else if (f.photos.length < C().MAX_WORK_PHOTOS) {
                f.photos.push(shot);
            }
        } catch (e) {
            f.err = 'PHOTO_UNREADABLE';
            D().report('photo', e && e.message, e && e.stack);
        }
        f.prep = false;
        if (S.flow === f) draw();
    }
    function dropPhoto(i) {
        const f = S.flow;
        if (!f || f.sending || !f.photos[i]) return;
        try { URL.revokeObjectURL(f.photos[i].url); } catch (e) { /* gone */ }
        f.photos.splice(i, 1);
        draw();
    }

    // ── Location: read once, when the worker taps send ──────────────────
    function locate() {
        return new Promise((resolve) => {
            const geo = root.navigator.geolocation;
            if (!geo) return resolve({ unavailable: true });
            let settled = false;
            const finish = (v) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
            const timer = setTimeout(() => finish({ unavailable: true }), 30000);
            geo.getCurrentPosition(
                (p) => finish({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
                (err) => finish(err && err.code === 1 ? { denied: true } : { unavailable: true }),
                { enableHighAccuracy: true, timeout: 25000, maximumAge: 0 });
        });
    }

    // ── Send ────────────────────────────────────────────────────────────
    async function send() {
        const f = S.flow;
        if (!f || f.sending || !canSend(f)) return;
        const place = placeByKey(f.placeKey);
        if (!place) { f.step = 1; return draw(); }
        f.sending = true;
        f.err = null;
        f.phase = 'Checking your location…';
        draw();
        try {
            const fix = await locate();
            // Location refused never records (the server says the same, 0069).
            if (fix.denied) throw Object.assign(new Error('PERMISSION_DENIED'), { attCode: 'PERMISSION_DENIED' });
            f.phase = f.dir === 'in' ? 'Sending your photo…' : 'Sending your photos…';
            draw();
            const out = f.dir === 'out';
            // Time In: the face photo's moment. Time Out: the last work photo's (WorkMate's rule).
            const at = out ? f.photos[f.photos.length - 1].at : f.selfie.at;
            const row = await D().send({
                dir: f.dir,
                uid: S.uid,
                wd: C().workDate(at),
                eventId: f.eventId,
                mainBlob: out ? f.photos[0].blob : f.selfie.blob,
                extraBlobs: out ? f.photos.slice(1).map((p) => p.blob) : [],
                args: { system: place.system, placeId: place.id, capturedAt: at, note: f.note, fix: fix },
            });
            const savedAt = row && (out ? row.timeout_at : row.timein_at);
            S.done = { dir: f.dir, at: savedAt ? Date.parse(savedAt) : at, place: place.name, minutes: row ? row.total_minutes : null };
            dropShots(f);
            S.flow = null;
            S.view = 'done';
            draw();
        } catch (e) {
            const code = C().failureCode(e);
            if (code === 'UNEXPECTED' || code === 'WORK_PROOF') D().report('send-' + f.dir, e && (e.message || e.code), e && e.stack);
            f.sending = false;
            f.err = code;
            draw();
        }
    }
    function doneHTML() {
        const d = S.done;
        const out = d.dir === 'out';
        const hrs = out ? C().hoursLabel(d.minutes) : '';
        return '<div class="aw-wrap ' + (out ? 'is-out' : 'is-in') + '"><div class="aw-done">' +
            '<div class="aw-done-ico">' + ico('check') + '</div>' +
            '<div class="aw-q">Your ' + (out ? 'Time Out' : 'Time In') + ' has been recorded</div>' +
            '<div class="aw-done-time">' + esc(C().timeLabel(d.at)) + '</div>' +
            '<div class="aw-line">' + esc(C().dayLabel(C().workDate(d.at))) + ' · ' + esc(d.place) + '</div>' +
            (hrs ? '<div class="aw-muted" style="margin-top:6px">' + esc(hrs) + ' today</div>' : '') +
            '<button class="aw-go' + (out ? ' is-brown' : '') + '" data-act="leave">Back to today</button></div></div>';
    }

    // ── Events ──────────────────────────────────────────────────────────
    async function signOut() {
        S.menu = false;
        S.view = 'boot';
        S.bootText = 'Signing out…';
        draw();
        await D().signOut();
        toSignIn();
    }
    function onClick(e) {
        const el = e.target.closest('[data-act]');
        if (!el || !host.contains(el)) {
            if (S.menu && !e.target.closest('.aw-menu')) { S.menu = false; draw(); }
            return;
        }
        const act = el.getAttribute('data-act');
        if (act === 'eye') {
            const pw = doc.getElementById('awPassword');
            if (pw) pw.type = pw.type === 'password' ? 'text' : 'password';
            return;
        }
        if (el.disabled) return;
        if (act === 'menu') { S.menu = !S.menu; return draw(); }
        if (act === 'reload') { S.menu = false; return loadHome(); }
        if (act === 'signout') return signOut();
        if (act === 'retry-enter') return S.uid ? enter(S.uid) : root.location.reload();
        if (act === 'terms-yes') return acceptTerms();
        if (act === 'hide-tip') { try { root.localStorage.setItem(TIP_KEY, '1'); } catch (x) { /* private mode */ } return draw(); }
        if (act === 'start-in') return startFlow('in');
        if (act === 'start-out') return startFlow('out');
        if (act === 'retry-flow') { const dir = S.flow && S.flow.dir; S.flow = null; return startFlow(dir || 'in'); }
        if (act === 'back') return flowBack();
        if (act === 'next') return flowNext();
        if (act === 'leave') { S.done = null; return leaveFlow(); }
        if (act === 'place' && S.flow) { S.flow.placeKey = el.getAttribute('data-key'); return draw(); }
        if (act === 'chip' && S.flow) { S.flow.note = C().toggleChip(S.flow.note, el.getAttribute('data-chip')); return draw(); }
        if (act === 'drop-photo') return dropPhoto(+el.getAttribute('data-i'));
        if (act === 'send') return send();
    }
    function onInput(e) {
        const t = e.target;
        if (t.getAttribute('data-f') === 'note' && S.flow) {
            S.flow.note = t.value;
            const left = doc.getElementById('awLeft');
            if (left) {
                left.textContent = noteLeftHTML(S.flow);
                left.classList.toggle('is-ok', C().noteMissing(S.flow.note) === 0);
            }
            const btn = doc.getElementById('awSend');
            if (btn) btn.disabled = !canSend(S.flow);
        }
    }
    function onChange(e) {
        const t = e.target;
        const f = t.getAttribute('data-f');
        if (f === 'selfie' || f === 'work') onPhoto(t);
    }
    function onSubmit(e) {
        if (e.target.getAttribute('data-form') === 'signin') {
            e.preventDefault();
            doSignIn();
        }
    }

    // ── Start ───────────────────────────────────────────────────────────
    async function boot() {
        host = doc.getElementById('att');
        if (!host) return;
        host.addEventListener('click', onClick);
        host.addEventListener('input', onInput);
        host.addEventListener('change', onChange);
        host.addEventListener('submit', onSubmit);
        root.addEventListener('error', (e) => D().report('error', e.message, e.error && e.error.stack));
        root.addEventListener('unhandledrejection', (e) => {
            const r = e.reason;
            D().report('unhandledrejection', (r && r.message) || String(r), r && r.stack);
        });
        draw();
        if (!root.supabase || !D()) {
            S.bootErr = 'NO_CONNECTION';
            S.view = 'bootError';
            return draw();
        }
        D().onSignedOut(() => { if (S.view !== 'signin') toSignIn(); });
        let session = null;
        try { session = await D().currentSession(); } catch (e) { session = null; }
        if (!session || !session.user) return toSignIn();
        await enter(session.user.id);
    }

    root.AttWeb = { boot: boot, _state: S };
    if (doc && doc.getElementById) {
        if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
        else boot();
    }
})(typeof window !== 'undefined' ? window : globalThis);
