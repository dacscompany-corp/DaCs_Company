// ════════════════════════════════════════════════════════════════════
// Phone alerts (migration 0147), the website's half — the ONLY file that calls
// the al_* server functions. Used by:
//   user-navigator.js        the Phone alerts switch on a worker's row
//   attendance-admin.js      the reminder times card on Sites & schedule
//   requests-admin-queue.js  "Alert this device" (this browser's own alerts)
//   daily-reports-admin.js   the same switch (site needs, 0148)
//   push-notify.js           asks before it drops the browser's subscription
// It also opens the page a tapped alert points to: the office's, or a site
// supervisor's own tab.
//
// Every function takes only the server's answer or the state given to it, so
// before 0147 is live nothing of this shows. Outside the money model.
//
// The pure half (words, card, switch) also runs in Node for
// tests/phone-alerts-web.test.js.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    // ── 1. Words ────────────────────────────────────────────────────
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const PHONE = {
        ready: 'Phone ready',
        reminders: 'Reminders only',
        off: 'Alerts are off on the phone',
        none: 'Not set up yet',
    };
    const phoneWords = (state) => PHONE[state] || PHONE.none;

    const ERRORS = {
        BAD_TIMES: 'The times must go from earliest to latest.',
        BAD_DAYS: 'Choose at least one day.',
        NOT_MAIN_OWNER: 'Only the main owner can change phone alerts.',
        ALERTS_ROLE_NOT_ALLOWED: 'Phone alerts are only for workers and team leaders.',
        USER_NOT_FOUND: 'That person was not found in your company.',
        NOT_ADMIN: 'This account cannot get office alerts.',
        BAD_DEVICE: 'This browser could not be set up for alerts.',
    };
    function errorText(e) {
        const raw = String((e && e.message) || e || '');
        const code = Object.keys(ERRORS).find((k) => raw.indexOf(k) !== -1);
        return code ? ERRORS[code] : raw;
    }

    // ── 2. The reminder times card ──────────────────────────────────
    // s = al_settings_get's answer. While the card is open it also holds what
    // the owner has changed but not saved, so a redraw of the page keeps it:
    // a time is null when that reminder is off, '' when it is on but empty.
    const KEYS = [
        ['in1', 'First Time In reminder', '08:50'],
        ['in2', 'Second Time In reminder', '09:20'],
        ['out1', 'First Time Out reminder', '17:30'],
        ['out2', 'Second Time Out reminder', '20:00'],
    ];
    const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    function clock(hm) {
        const [h, m] = hm.split(':').map(Number);
        return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM');
    }
    function daysText(days) {
        const d = [...days].sort((a, b) => a - b);
        if (!d.length) return 'No days';
        const run = d.every((v, i) => !i || v === d[i - 1] + 1);
        return run && d.length > 2 ? DAYS[d[0] - 1] + '–' + DAYS[d[d.length - 1] - 1] : d.map((v) => DAYS[v - 1]).join(', ');
    }
    function summaryText(s) {
        if (s.paused) return 'Paused. Nobody gets an alert.';
        const part = (word, a, b) => {
            const t = [a, b].filter(Boolean).map(clock);
            return t.length ? word + ' ' + t.join(', ') : 'No ' + word + ' reminder';
        };
        return [part('Time In', s.in1, s.in2), part('Time Out', s.out1, s.out2), daysText(s.days)].join(' · ');
    }

    // Until Save, phones still follow the old times: the line must not say "Paused".
    const cardLine = (s) => (s._dirty ? 'Not saved yet. Press Save.' : summaryText(s));

    function switchHtml(on, label, attrs) {
        return '<button type="button" class="att-switch" role="switch" aria-checked="' + !!on + '" aria-label="' + esc(label) + '" ' + attrs +
            '><span class="att-switch-track"></span></button>';
    }

    function settingsCardHtml(s) {
        const lock = s.can_edit ? '' : ' disabled';
        return '<details class="sv-how al-card" data-al-card' + (s._open ? ' open' : '') + '>' +
            '<summary><i data-lucide="bell"></i><span class="al-card-t">Phone alerts</span>' +
              '<span class="al-card-sum" data-al-sum>' + esc(cardLine(s)) + '</span></summary>' +
            '<div class="sv-how-body">' +
              '<p class="sv-how-text">WorkMate reminds a worker to Time In or Time Out at these times. Only workers whose Phone alerts switch ' +
                'is on in Users › Navigator get them, and only on a day that counts at their site.</p>' +
              '<div class="al-times">' + KEYS.map(([k, label]) => {
                  const on = s[k] !== null && s[k] !== undefined;
                  return '<div class="al-time"><label for="al-' + k + '">' + esc(label) + '</label>' +
                      '<input class="att-input" id="al-' + k + '" type="time" value="' + esc(s[k] || '') + '" data-al-time="' + k + '"' + (on ? lock : ' disabled') + '>' +
                      switchHtml(on, label, 'data-al-on="' + k + '"' + lock) + '</div>';
              }).join('') + '</div>' +
              '<div class="al-days" role="group" aria-label="Days with reminders">' + DAYS.map((d, i) => {
                  const on = s.days.indexOf(i + 1) !== -1;
                  return '<button type="button" class="sv-chip' + (on ? ' is-on' : '') + '" data-al-day="' + (i + 1) + '" aria-pressed="' + on + '"' + lock + '>' + d + '</button>';
              }).join('') + '</div>' +
              '<div class="al-pause">' + switchHtml(s.paused, 'Pause all alerts', 'data-al-pause' + lock) +
                '<span><strong>Pause all alerts</strong> Nobody gets a reminder or news until you turn this off.</span></div>' +
              (s.can_edit
                  ? '<div class="al-foot"><button type="button" class="att-btn att-btn--primary" data-al-save>Save</button>' +
                    '<span class="al-msg' + (s._bad ? ' is-bad' : '') + '" role="status" data-al-msg>' + esc(s._msg || '') + '</span></div>'
                  : '<p class="sv-how-text">Only the main owner can change these.</p>') +
              '<p class="al-note">Phones get a change the next time WorkMate opens with internet.</p>' +
            '</div></details>';
    }

    // ── 3. "Alert this device" ──────────────────────────────────────
    // state: {on, busy, err}, or null where it cannot work (then nothing shows).
    function deviceInner(state) {
        if (!state) return '';
        return '<button type="button" class="sv-chip' + (state.on ? ' is-on' : '') + '" data-al-device aria-pressed="' + !!state.on + '"' +
              (state.busy ? ' disabled' : '') + ' title="An alert on this device when a worker sends a request or reports a problem or a tool, or a supervisor asks for something.">' +
              '<i data-lucide="bell"></i>Alert this device</button>' +
            (state.err ? '<span class="al-msg is-bad" role="status">' + esc(state.err) + '</span>' : '');
    }
    let device;   // undefined until the server has answered: an empty place waits for the switch
    function deviceSwitchHtml(state = device) {
        return state || (state === undefined && canPush()) ? '<span class="al-device" data-al-slot>' + deviceInner(state) + '</span>' : '';
    }

    // ── 4. The server ───────────────────────────────────────────────
    async function call(name, args) {
        const { data, error } = await root.sbClient.rpc(name, args || {});
        if (error) throw error;
        return data;
    }
    const companyList = () => call('al_company_list');
    const set = (uid, on) => call('al_set', { p_user: uid, p_on: !!on });
    const settings = () => call('al_settings_get');
    const saveSettings = (s) => call('al_settings_save', { p: { in1: s.in1, in2: s.in2, out1: s.out1, out2: s.out2, days: s.days, paused: !!s.paused } });
    const deviceHas = async (endpoint) => !!(await call('al_office_device_has', { p_endpoint: endpoint }));

    // ── 5. The card on the page ─────────────────────────────────────
    function icons() { if (root.lucide) root.lucide.createIcons(); }

    function wireSettingsCard(host, s) {
        const card = host.querySelector('[data-al-card]');
        if (!card) return;
        const redraw = (focus) => {
            card.outerHTML = settingsCardHtml(s);
            wireSettingsCard(host, s);
            icons();
            const el = focus && host.querySelector(focus);
            if (el) el.focus();
        };
        const changed = () => { s._dirty = true; s._msg = ''; s._bad = false; };
        card.addEventListener('toggle', () => { s._open = card.open; });
        card.addEventListener('input', (e) => {
            const k = e.target.getAttribute('data-al-time');
            if (!k) return;
            // No redraw here: it would take the box away while a time is typed.
            s[k] = e.target.value;
            changed();
            card.querySelector('[data-al-sum]').textContent = cardLine(s);
            card.querySelector('[data-al-msg]').textContent = '';
        });
        card.addEventListener('click', async (e) => {
            const b = e.target.closest('button');
            if (!b || b.disabled) return;
            const key = b.getAttribute('data-al-on'), day = Number(b.getAttribute('data-al-day'));
            if (key) {
                s[key] = s[key] === null ? KEYS.find((x) => x[0] === key)[2] : null;
                changed(); redraw('[data-al-on="' + key + '"]');
            } else if (day) {
                s.days = s.days.indexOf(day) === -1 ? s.days.concat(day).sort((x, y) => x - y) : s.days.filter((d) => d !== day);
                changed(); redraw('[data-al-day="' + day + '"]');
            } else if (b.hasAttribute('data-al-pause')) {
                s.paused = !s.paused;
                changed(); redraw('[data-al-pause]');
            } else if (b.hasAttribute('data-al-save')) {
                if (KEYS.some(([k]) => s[k] === '')) {
                    s._msg = 'Type a time, or turn that reminder off.'; s._bad = true;
                    redraw('[data-al-save]');
                    return;
                }
                b.disabled = true;
                try {
                    Object.assign(s, await saveSettings(s));
                    s._dirty = false; s._msg = 'Saved.'; s._bad = false;
                } catch (err) { s._msg = errorText(err); s._bad = true; }
                // The page may have been drawn again while this was saving.
                const now = host.querySelector('[data-al-card]');
                if (now) { now.outerHTML = settingsCardHtml(s); wireSettingsCard(host, s); icons(); }
            }
        });
    }

    // ── 6. The device switch on the page ────────────────────────────
    function canPush() {
        return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in root && typeof Notification !== 'undefined' &&
            typeof _pmSwReg === 'function' && typeof PM_VAPID_PUBLIC_KEY !== 'undefined';
    }
    function paintDevice() {
        document.querySelectorAll('[data-al-slot]').forEach((el) => { el.innerHTML = deviceInner(device); });
        icons();
    }
    async function loadDevice() {
        if (!canPush()) return;
        try {
            const reg = await navigator.serviceWorker.getRegistration();
            const sub = reg && await reg.pushManager.getSubscription();
            // Asked even without a subscription: the answer also says that the server knows office alerts.
            const on = await deviceHas(sub ? sub.endpoint : '');
            device = { on: !!sub && on };
        } catch (e) { device = null; }
        paintDevice();
    }
    async function toggleDevice(want) {
        // iOS only honours the prompt inside the tap itself: ask before any await.
        const asked = want ? Notification.requestPermission() : null;
        device = { on: !want, busy: true };
        paintDevice();
        try {
            const reg = await _pmSwReg();
            if (!reg) throw new Error('BAD_DEVICE');
            let sub = await reg.pushManager.getSubscription();
            if (want) {
                if ((await asked) !== 'granted') throw new Error('Allow notifications for this site in the browser settings.');
                if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: _pmUrlB64ToUint8(PM_VAPID_PUBLIC_KEY) });
                const j = sub.toJSON();
                await call('al_office_device_save', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
            } else if (sub) {
                // The browser keeps its one subscription: the project bell and the daily report may use it.
                await call('al_office_device_remove', { p_endpoint: sub.endpoint });
            }
            device = { on: want };
        } catch (e) { device = { on: !want, err: errorText(e) }; }
        paintDevice();
    }
    function wireDeviceSwitch(host) {
        const slot = host.querySelector('[data-al-slot]');
        if (!slot) return;
        slot.addEventListener('click', (e) => {
            const b = e.target.closest('[data-al-device]');
            if (b && !b.disabled) toggleDevice(b.getAttribute('aria-pressed') !== 'true');
        });
        if (device === undefined && !asking) { asking = true; loadDevice(); }
    }
    let asking = false;   // Daily Reports draws itself several times before the first answer

    // ── 7. Opening the page an alert points to ──────────────────────
    const VIEWS = ['reqQueue', 'wpBoard', 'reqTools', 'dailyReports'];
    const SITE_TABS = { siteNeeds: 'needs', siteToday: 'today' };   // a supervisor's own page (0148)
    const alertView = (v) => (VIEWS.indexOf(v) !== -1 || Object.keys(SITE_TABS).indexOf(v) !== -1 ? v : '');

    // An office alert on a supervisor's phone, or the other way round, opens
    // nothing: someone else was signed in here when it was sent.
    function openAlert(view) {
        const tab = SITE_TABS[view], daily = root.DailyReportsAdmin;
        if ((root.currentUserRole === 'supervisor') !== !!tab) return;
        if (tab) { if (root.SiteReportPhone) root.SiteReportPhone.openTab(tab); return; }
        // The request or problem is still in its list; typed work would be gone.
        if (root.SplitView && !root.SplitView.mayLeave()) return;
        if (view === 'dailyReports' && daily) { daily.openNeeds(); return; }
        if (daily && !daily.mayLeave()) return;
        root.switchView(view);
    }

    // Waits for the sign-in, and then a moment more: the office's own first
    // page opens 160 ms after it (applyRoleBasedUI) and would cover this one.
    function openView(view, tries, settled) {
        const dash = document.getElementById('dashboardScreen');
        const ready = root.currentUserRole && typeof root.switchView === 'function' && dash && dash.style.display === 'grid';
        if (ready && settled) {
            openAlert(view);
            if (new URLSearchParams(location.search).has('alview')) { try { history.replaceState({}, '', location.pathname); } catch (e) { /* the address only */ } }
            return;
        }
        if (tries < 40) setTimeout(() => openView(view, tries + 1, ready), ready ? 400 : 800);
    }

    if (typeof document !== 'undefined') {
        root.addEventListener('load', () => {
            const v = alertView(new URLSearchParams(location.search).get('alview'));
            if (v) openView(v, 0, false);
        });
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.addEventListener('message', (e) => {
                const v = e.data && e.data.type === 'al-open' && alertView(e.data.view);
                if (v) openView(v, 0, false);
            });
        }
    }

    const api = {
        phoneWords, errorText, settingsCardHtml, deviceSwitchHtml, alertView,
        companyList, set, settings, saveSettings, deviceHas,
        wireSettingsCard, wireDeviceSwitch, loadDevice, toggleDevice,
    };
    root.PhoneAlerts = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
