// ════════════════════════════════════════════════════════════════════
// Attendance on the web (attendance.html) — the pure part: words, dates,
// photo paths, the Terms text, the RPC arguments and the error wording.
//
// WHY THIS PAGE EXISTS: DAC'S WorkMate is Android only. Workers and team
// leaders with an iPhone record Time In / Time Out here instead, in Safari.
// It is the SAME record as WorkMate's: the same server functions
// (attendance_time_in / attendance_time_out), the same private `attendance`
// bucket and paths, the same Terms version. Every rule (one Time In a day,
// the location fence, the Office place for OJT, 3–6 work photos and a 15+
// character note at Time Out) is decided by the server, not by this page.
//
// No DOM and no network here, so tests/attendance-web.test.js can load it in
// node. Plain ES2017 for iPhone Safari.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    // ── The Terms (shared with WorkMate and the old Attendance app) ──────
    // EVIDENCE: accepting stores this exact text and its SHA-256 in the
    // append-only agreement_events table. Copied character for character from
    // WorkMate's lib/terms/attendance_terms.dart; its hash is the live one
    // (80bb9d44…, checked 14 Dec 2026). Changing ANY character needs a new
    // version agreed with the owner, and the same change in WorkMate.
    const TERMS = {
        version: '2026-09-v3',
        title: "DAC's Attendance -- Terms & Conditions",
        sha256: '80bb9d44274b77de8a2d6e11609f1b07d6b73245a6366ed2807b9d981584fbd5',
        clauses: [
            {
                heading: "Recording attendance.",
                english: "You record your own Time In and Time Out using this app. The date and time are set by the system, not typed by you.",
                tagalog: "Ikaw mismo ang magta-Time In at Time Out. Ang petsa at oras ay galing sa sistema, hindi ito tina-type.",
            },
            {
                heading: "Project selection.",
                english: "You choose the project you are working on each time you time in and time out.",
                tagalog: "Pipiliin mo ang project na pinagtatrabahuhan mo sa tuwing magta-Time In at Time Out ka.",
            },
            {
                heading: "Photo documentation.",
                english: "A photo is taken at Time In and at Time Out as proof of attendance and is stored with your record.",
                tagalog: "May kukunang litrato tuwing Time In at Time Out bilang patunay ng pagpasok, at itatago ito kasama ng iyong record.",
            },
            {
                heading: "Location check.",
                english: "Your location is checked when you Time In and Time Out, to confirm you are at the project you selected. It is taken only at those two moments; the app does not follow you at any other time. If your phone cannot get a clear location, your attendance is still recorded and marked for the Admin to check. If it shows you are away from the site, or location is turned off, the attendance cannot be recorded.",
                tagalog: "Titingnan ang lokasyon mo tuwing Time In at Time Out, para makumpirma na nasa project ka na iyong pinili. Sa dalawang sandaling iyon lang ito kinukuha; hindi ka sinusundan ng app sa ibang oras. Kung hindi makakuha ng malinaw na lokasyon ang telepono mo, maitatala pa rin ang pasok mo at mamarkahan para tingnan ng Admin. Kung malayo ka sa site ayon dito, o naka-off ang lokasyon, hindi maitatala ang pasok.",
            },
            {
                heading: "Honest use.",
                english: "Your account is yours alone. Do not let another person time in or out for you.",
                tagalog: "Sa iyo lang ang account mo. Huwag hayaang may ibang tao ang mag-Time In o Time Out para sa iyo.",
            },
            {
                heading: "Who can see your records.",
                english: "Your attendance records, photos and location may be viewed by the Admin and the Owner to check attendance and site activity. These records are not used to compute your pay.",
                tagalog: "Ang iyong mga record, litrato at lokasyon ay maaaring makita ng Admin at ng May-ari para tingnan ang pasok at ang trabaho sa site. Hindi ito ang batayan ng sahod mo.",
            },
            {
                heading: "Weekly attendance reward.",
                english: "The Owner may give a weekly attendance reward for a complete, on-time week. It is based on your Time In on each required day from Monday to Friday, compared against the start time set for your project: one late day, or one required day with no Time In, means no reward for that week, and there is no partial amount. Days the site is closed are not counted against you. This reward is separate from your pay and is not computed from your hours.",
                tagalog: "Maaaring magbigay ang May-ari ng lingguhang reward para sa kumpleto at hindi nahuling pasok. Nakabatay ito sa Time In mo sa bawat araw na kailangan mula Lunes hanggang Biyernes, ayon sa oras ng simula na nakatakda para sa project mo: isang araw na late, o isang araw na walang Time In, ay walang reward para sa linggong iyon, at walang bahagyang halaga. Hindi bibilangin laban sa iyo ang mga araw na sarado ang site. Hiwalay ito sa sahod mo at hindi ito kinukuwenta mula sa oras mo.",
            },
        ],
    };

    /** The exact text hashed and stored (WorkMate's canonicalText()). */
    function termsText() {
        let b = TERMS.title + '\nVersion: ' + TERMS.version + '\n\n';
        TERMS.clauses.forEach((c, i) => {
            b += (i + 1) + '. ' + c.heading + ' ' + c.english + '\n' + c.tagalog + '\n\n';
        });
        return b.replace(/\s+$/, '');
    }

    // ── Manila time (UTC+8, no daylight saving) ─────────────────────────
    // Never toISOString().slice(0, 10): the work date is the MANILA date.
    const MANILA_MS = 8 * 3600 * 1000;
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const pad = (n) => (n < 10 ? '0' : '') + n;

    function manila(ms) {
        const d = new Date(ms + MANILA_MS);
        return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), dow: d.getUTCDay() };
    }
    /** 'YYYY-MM-DD', the work_date the server files a record under. */
    function workDate(ms) {
        const t = manila(ms);
        return t.y + '-' + pad(t.mo) + '-' + pad(t.d);
    }
    /** The Manila date `days` before the one of `ms`. */
    function workDateMinus(ms, days) {
        return workDate(ms - days * 86400000);
    }
    /** '3:05 PM' */
    function timeLabel(ms) {
        const t = manila(ms);
        const h12 = t.h % 12 === 0 ? 12 : t.h % 12;
        return h12 + ':' + pad(t.mi) + ' ' + (t.h < 12 ? 'AM' : 'PM');
    }
    /** '1 Sep 2026 · 3:00 PM' — WorkMate's photo stamp. */
    function stamp(ms) {
        const t = manila(ms);
        return t.d + ' ' + MON[t.mo - 1] + ' ' + t.y + ' · ' + timeLabel(ms);
    }
    /** 'Mon, 14 Dec' for a 'YYYY-MM-DD' work date. */
    function dayLabel(wd) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(wd || ''));
        if (!m) return '';
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
        return DOW[d.getUTCDay()] + ', ' + (+m[3]) + ' ' + MON[+m[2] - 1];
    }
    /** '14 Dec 2026' (Manila), as WorkMate's "Accepted 14 Dec 2026". */
    function shortDate(ms) {
        const t = manila(ms);
        return t.d + ' ' + MON[t.mo - 1] + ' ' + t.y;
    }

    // ── History (WorkMate's rules, attendance/domain/history.dart) ──────
    const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const WEEK_LABELS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
    function wdUtc(wd) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(wd || ''));
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
    }
    function utcWd(ms) {
        const d = new Date(ms);
        return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    }
    const addDays = (wd, n) => utcWd(wdUtc(wd) + n * 86400000);
    /** The Monday of `wd`'s week (Sunday belongs to the week before it). */
    function mondayOf(wd) {
        return addDays(wd, -((new Date(wdUtc(wd)).getUTCDay() + 6) % 7));
    }
    /** 'week' = Monday to today; 'month' = the 1st to today. Never a rolling window. */
    function historyRange(span, todayWd) {
        return { from: span === 'month' ? String(todayWd).slice(0, 8) + '01' : mondayOf(todayWd), to: todayWd };
    }
    /** Every day from `to` back to `from`, WITH the days that have no record: the gaps are the point. */
    function historyDays(from, to, records) {
        const byDate = {};
        (records || []).forEach((r) => { if (r && r.work_date && !byDate[r.work_date]) byDate[r.work_date] = r; });
        const days = [];
        if (isNaN(wdUtc(from)) || isNaN(wdUtc(to))) return days;
        for (let d = to; d >= from; d = addDays(d, -1)) days.push({ wd: d, rec: byDate[d] || null });
        return days;
    }
    /** An open day counts as worked but adds zero minutes: total_minutes is the server's. */
    function historySummary(days) {
        const worked = (days || []).filter((d) => d.rec);
        return { worked: worked.length, minutes: worked.reduce((s, d) => s + (Number(d.rec.total_minutes) || 0), 0) };
    }
    const daysWorkedLabel = (n) => (n === 1 ? '1 day worked' : n + ' days worked');
    /** 'Monday, 14 Dec' */
    function dayHeading(wd) {
        const ms = wdUtc(wd);
        if (isNaN(ms)) return '';
        const d = new Date(ms);
        return DOW_LONG[d.getUTCDay()] + ', ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()];
    }
    /** One line for the day's place: the project, or both when Time In and Time Out differ. */
    function dayPlace(r) {
        if (!r) return null;
        const inP = r.timein_project_name || null;
        const outP = r.timeout_at ? (r.timeout_project_name || null) : null;
        if (!inP && !outP) return null;
        if (!outP || outP === inP) return inP;
        if (!inP) return 'Out: ' + outP;
        return 'In: ' + inP + ' · Out: ' + outP;
    }
    /** Monday to Saturday of today's week: six cells (no Sunday work is scheduled). */
    function weekStrip(todayWd, records) {
        const monday = mondayOf(todayWd);
        const worked = {};
        (records || []).forEach((r) => { if (r && r.timein_at) worked[r.work_date] = true; });
        return WEEK_LABELS.map((label, i) => {
            const wd = addDays(monday, i);
            return { wd: wd, label: label, worked: !!worked[wd], isToday: wd === todayWd, future: wd > todayWd };
        });
    }

    // ── Profile ─────────────────────────────────────────────────────────
    /** 'W-0007' from profiles.worker_no (a number); '' when there is none. */
    function workerId(no) {
        if (no == null || no === '') return '';
        const s = String(no).trim();
        return /^\d+$/.test(s) ? 'W-' + s.padStart(4, '0') : s;
    }
    /** 'JD' for Juan dela Cruz; the email's first letter when there is no name. */
    function initials(name, email) {
        const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return String(email || '?').trim().charAt(0).toUpperCase() || '?';
        return (parts[0].charAt(0) + (parts[1] ? parts[1].charAt(0) : '')).toUpperCase();
    }
    // WorkMate's password rules (profile/password_change.dart): 8 is the project's floor.
    const MIN_PASSWORD = 8;
    function passwordCheck(password, confirmation) {
        const p = String(password || '');
        if (!p.trim() || p.length < MIN_PASSWORD) return 'PW_TOO_SHORT';
        if (p !== String(confirmation || '')) return 'PW_MISMATCH';
        return null;
    }
    function passwordCode(e) {
        if (e && e.attCode && ERRORS[e.attCode]) return e.attCode;
        const t = errText(e).toLowerCase();
        if (/failed to fetch|networkerror|load failed|network connection|the internet connection/.test(t)) return 'NO_CONNECTION';
        if (t.indexOf('should be different') >= 0 || t.indexOf('same_password') >= 0) return 'PW_REUSED';
        if (t.indexOf('reauthentication') >= 0) return 'PW_REAUTH';
        if (t.indexOf('at least') >= 0 || t.indexOf('weak_password') >= 0) return 'PW_TOO_SHORT';
        if (/\b401\b|jwt|session/.test(t)) return 'AUTH_REQUIRED';
        return 'UNEXPECTED';
    }

    /** 'Good morning' / 'Good afternoon' / 'Good evening', Manila hour. */
    function greeting(ms) {
        const h = manila(ms).h;
        return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    }

    // ── The photo caption burned into each photo (WorkMate's rule) ───────
    const MAX_PLACE_CHARS = 32;
    function captionPlace(name) {
        const s = String(name || '');
        return s.length <= MAX_PLACE_CHARS ? s : s.slice(0, MAX_PLACE_CHARS).replace(/\s+$/, '') + '…';
    }

    // ── Photo paths: exactly WorkMate's, so the office finds them ───────
    // The bucket's rules only let a worker write under their own id folder.
    function photoPath(uid, wd, dir, eventId) {
        return uid + '/' + wd + '/' + (dir === 'in' ? 'in' : 'out') + '-' + eventId + '.jpg';
    }
    /** A Time Out's 2nd, 3rd… work photo (0119). */
    function workPhotoPath(uid, wd, eventId, index) {
        return uid + '/' + wd + '/out-' + eventId + '-' + index + '.jpg';
    }

    // ── Time Out: 3–6 work photos and a note of 15+ characters (0119) ───
    const MIN_WORK_PHOTOS = 3;
    const MAX_WORK_PHOTOS = 6;
    const MIN_NOTE_CHARS = 15;
    /** Characters still missing; counted like the server (code points, trimmed). */
    function noteMissing(note) {
        return Math.max(0, MIN_NOTE_CHARS - Array.from(String(note || '').trim()).length);
    }

    // Time In's optional note: WorkMate's "Or tap a common one" chips. Additive:
    // tapping never removes what the worker typed.
    const CHIPS = ['Block A', 'Masonry', 'Concrete pouring', 'Site clearing'];
    const parts = (s) => String(s || '').split(',').map((p) => p.trim()).filter(Boolean);
    function chipOn(desc, chip) {
        return parts(desc).some((p) => p.toLowerCase() === chip.toLowerCase());
    }
    function toggleChip(desc, chip) {
        const all = parts(desc);
        const rest = all.filter((p) => p.toLowerCase() !== chip.toLowerCase());
        return (rest.length === all.length ? all.concat([chip]) : rest).join(', ');
    }

    // ── A photo must be fresh from the camera ───────────────────────────
    // iPhone Safari opens the camera for `capture`, but some browsers offer the
    // gallery anyway. A photo clearly older than 2 minutes is refused. Both
    // times come from the same (phone) clock, so a wrong clock cannot matter.
    // A browser that gives no file time is not refused: a false "old photo"
    // would lock a worker out, and the time recorded is the server's anyway.
    const FRESH_MS = 2 * 60 * 1000;
    function freshShot(lastModified, nowMs) {
        const lm = Number(lastModified);
        if (!isFinite(lm) || lm <= 0) return true;
        return nowMs - lm <= FRESH_MS;
    }

    // ── The clock: the server's, not the phone's ────────────────────────
    // A web page has no trusted clock of its own, so the page asks the sign-in
    // server for a fresh token and reads the time it was made (`iat`). The
    // difference to the phone's clock is applied to every photo time, so a
    // phone set to the wrong time cannot move a Time In.
    function tokenIat(accessToken) {
        try {
            const p = String(accessToken || '').split('.')[1];
            if (!p) return null;
            const b64 = p.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((p.length + 3) % 4);
            const json = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
            const iat = JSON.parse(json).iat;
            return typeof iat === 'number' && isFinite(iat) ? iat : null;
        } catch (e) {
            return null;
        }
    }
    /**
     * Server minus phone, in ms. `sentMs`/`gotMs` bracket the request; the
     * token was made in between. `iat` is whole seconds (rounded down), so
     * half a second is added back.
     */
    function clockOffset(iat, sentMs, gotMs) {
        if (typeof iat !== 'number') return null;
        return Math.round(iat * 1000 + 500 - (sentMs + gotMs) / 2);
    }

    // ── Location → the RPC's location arguments ─────────────────────────
    // fix = { lat, lng, acc } | { denied: true } | { unavailable: true }.
    // The page never judges the fence: the server does (0069 / 0129).
    function locationArgs(fix) {
        const f = fix || {};
        if (typeof f.lat === 'number' && typeof f.lng === 'number') {
            return { p_lat: f.lat, p_lng: f.lng, p_accuracy_m: typeof f.acc === 'number' ? f.acc : null, p_permission_denied: false };
        }
        return { p_lat: null, p_lng: null, p_accuracy_m: null, p_permission_denied: !!f.denied };
    }

    /**
     * The RPC arguments, the live signature (0129). A browser cannot tell a
     * fake-GPS app, so p_is_mock is false; the page sends only while online,
     * so p_was_offline is false and the fence is never softened.
     * p_trusted_at is the server-corrected capture time.
     */
    function rpcParams(o) {
        const p = {
            p_project_system: o.system,
            p_project_id: o.placeId,
            p_captured_at: new Date(o.capturedAt).toISOString(),
            p_photo_path: o.photoPath,
            p_event_id: o.eventId,
            p_description: o.note && String(o.note).trim() ? String(o.note).trim() : null,
            p_was_offline: false,
            p_is_mock: false,
            p_trusted_at: new Date(o.capturedAt).toISOString(),
        };
        const loc = locationArgs(o.fix);
        Object.keys(loc).forEach((k) => { p[k] = loc[k]; });
        if (o.extraPaths && o.extraPaths.length) p.p_extra_photo_paths = o.extraPaths.slice();
        return p;
    }

    // ── Event ids: one per Time In / Time Out, kept across retries ──────
    // The server returns the same row for a repeated id, so a retry after a
    // lost answer never records twice.
    function newEventId(cryptoObj) {
        const c = cryptoObj || root.crypto;
        if (c && typeof c.randomUUID === 'function') return c.randomUUID();
        const b = new Uint8Array(16);
        c.getRandomValues(b);
        b[6] = (b[6] & 0x0f) | 0x40;
        b[8] = (b[8] & 0x3f) | 0x80;
        const h = Array.from(b, (x) => (x < 16 ? '0' : '') + x.toString(16)).join('');
        return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
    }

    // ── Who may use the page ────────────────────────────────────────────
    /** null when the profile may record attendance, else a refusal code. */
    function refusalFor(profile) {
        if (!profile) return 'NOT_A_WORKER';
        if (['worker', 'teamLeader'].indexOf(profile.role) < 0) return 'NOT_A_WORKER';
        if ((profile.status || 'active') !== 'active') return 'ACCOUNT_INACTIVE';
        return null;
    }

    // ── A day's record ──────────────────────────────────────────────────
    function dayState(rec) {
        if (!rec) return 'none';
        const s = String(rec.status || '').toLowerCase();
        if (s === 'working' || s === 'complete' || s === 'abandoned') return s;
        return rec.timeout_at ? 'complete' : rec.timein_at ? 'working' : 'none';
    }
    /** '8h 05m' from total_minutes; '' when unknown. */
    function hoursLabel(totalMinutes) {
        const m = Number(totalMinutes);
        if (!isFinite(m) || m < 0 || totalMinutes == null) return '';
        return Math.floor(m / 60) + 'h ' + pad(Math.round(m % 60)) + 'm';
    }

    // ── Words for each refusal: WorkMate's, English then Tagalog ────────
    // The server raises stable codes; anything else is UNEXPECTED, never a guess.
    const ERRORS = {
        ALREADY_TIMED_IN: ['You already timed in today.', 'Naka-Time In ka na ngayong araw.'],
        NOT_TIMED_IN: ['You have not timed in today yet.', 'Hindi ka pa naka-Time In ngayong araw.'],
        ALREADY_COMPLETE: ['Today is already finished.', 'Tapos na ang record mo ngayong araw.'],
        TIMEOUT_BEFORE_TIMEIN: ['Your phone clock looks wrong. Tell the office.', 'Mali ang oras ng telepono mo. Sabihin sa opisina.'],
        CAPTURED_IN_FUTURE: ['Your phone clock is ahead. Fix the time, then try again.', 'Mauna ang oras ng telepono mo. Ayusin muna ang oras.'],
        SHIFT_TOO_LONG: ['This shift is too long to record. Tell the office.', 'Masyadong mahaba ang shift na ito. Sabihin sa opisina.'],
        PROJECT_UNAVAILABLE: ['That project is no longer available. Pick another.', 'Wala na ang project na iyon. Pumili ng iba.'],
        NO_OWNER_ASSIGNED: ['Your account is not linked to a company yet. Call the office.', 'Hindi pa naka-link ang account mo. Tawagan ang opisina.'],
        ACCOUNT_INACTIVE: ['This account is turned off. Call the office.', 'Naka-off ang account na ito. Tawagan ang opisina.'],
        NOT_A_WORKER: ['This is not a worker account. Use the email of your worker account.', 'Hindi ito worker account. Gamitin ang email ng worker account mo.'],
        OUTSIDE_RADIUS: ['You are too far from the project to record attendance. Move closer to the site and try again.', 'Masyado kang malayo sa proyekto para makapagtala. Lumapit sa site at subukan ulit.'],
        MOCK_LOCATION: ['This phone is reporting a fake location. Turn off any mock location app, then try again.', 'Nagre-report ang telepono na ito ng pekeng lokasyon. I-off ang anumang mock location app, tapos subukan ulit.'],
        // Web wording: on an iPhone the switch is per website, in Safari.
        PERMISSION_DENIED: ['Attendance needs your location. On iPhone: Settings › Privacy & Security › Location Services › Safari Websites › While Using the App. Then tap Try again.', 'Kailangan ng lokasyon mo. Sa iPhone: Settings › Privacy & Security › Location Services › Safari Websites › While Using the App. Tapos i-tap ang Try again.'],
        LOCATION_DISABLED: ['Turn on Location Services on your phone, then try again.', 'I-on ang Location Services sa telepono mo, tapos subukan ulit.'],
        PROJECT_GEOFENCE_UNAVAILABLE: ['This project has no location set yet. Tell your admin.', 'Wala pang nakatakdang lokasyon ang proyektong ito. Sabihan ang admin.'],
        OFFICE_LOCATION_UNSURE: ["Your phone can't confirm you're at the office. Go near a window or outside the door and try again.", 'Hindi makumpirma ng phone mo na nasa opisina ka. Lumapit sa bintana o lumabas sa pinto at subukan ulit.'],
        PLACE_NOT_ALLOWED: ["You can't clock in here. Choose your assigned place.", 'Hindi ka puwedeng mag-time in dito. Piliin ang lugar na naka-assign sa iyo.'],
        APP_UPDATE_REQUIRED: ['The office has turned off this page for now. Call the office.', 'Naka-off muna ng opisina ang page na ito. Tawagan ang opisina.'],
        WORK_PROOF: ['The photos or note for this Time Out did not reach the office correctly. Tell the office.', 'Hindi naipadala nang tama ang mga litrato o note ng Time Out na ito. Sabihan ang office.'],
        PHOTO_NOT_FRESH: ['Take a new photo with the camera now. Old photos cannot be used.', 'Kumuha ng bagong litrato gamit ang camera ngayon. Hindi puwede ang lumang litrato.'],
        PHOTO_UNREADABLE: ["That photo couldn't be opened. Take it again.", 'Hindi mabuksan ang litrato. Kumuha ulit.'],
        AUTH_REQUIRED: ['Please sign in again.', 'Mag-sign in ulit.'],
        NO_CONNECTION: ['No signal right now. Keep this page open and tap Try again when you have signal.', 'Walang signal ngayon. Huwag isara ang page at i-tap ang Try again kapag may signal na.'],
        UNEXPECTED: ['Something went wrong. Try again.', 'May nasira. Subukan ulit.'],
        // Sign-in
        INVALID_CREDENTIALS: ['Wrong email or password.', 'Mali ang email o password.'],
        CAPTCHA: ['Tick the "Verify you are human" box first, then sign in.', 'I-tick muna ang "Verify you are human", tapos mag-sign in.'],
        TOO_MANY_ATTEMPTS: ['Too many tries. Wait a few minutes, then try again.', 'Masyadong maraming subok. Maghintay ng ilang minuto.'],
        // Change password (WorkMate's words, profile/password_change.dart)
        PW_TOO_SHORT: ['Use at least 8 characters.', 'Kailangan ng 8 letra o numero pataas.'],
        PW_MISMATCH: ['The two passwords do not match.', 'Hindi pareho ang dalawang password.'],
        PW_REUSED: ['That is your current password. Pick a different one.', 'Iyan din ang password mo ngayon. Pumili ng iba.'],
        PW_REAUTH: ['For your safety, sign out and sign in again, then change your password.', 'Para sa seguridad, mag-sign out at mag-sign in ulit, tapos palitan ang password.'],
    };
    const SERVER_CODES = ['ALREADY_TIMED_IN', 'NOT_TIMED_IN', 'ALREADY_COMPLETE', 'TIMEOUT_BEFORE_TIMEIN', 'CAPTURED_IN_FUTURE',
        'SHIFT_TOO_LONG', 'PROJECT_GEOFENCE_UNAVAILABLE', 'PROJECT_UNAVAILABLE', 'NO_OWNER_ASSIGNED', 'ACCOUNT_INACTIVE',
        'NOT_A_WORKER', 'AUTH_REQUIRED', 'OUTSIDE_RADIUS', 'MOCK_LOCATION', 'PERMISSION_DENIED', 'LOCATION_DISABLED',
        'OFFICE_LOCATION_UNSURE', 'PLACE_NOT_ALLOWED', 'APP_UPDATE_REQUIRED'];
    const WORK_PROOF_CODES = ['WORK_PHOTOS_REQUIRED', 'WORK_PHOTOS_TOO_MANY', 'WORK_PHOTO_PATH_INVALID', 'WORK_NOTE_REQUIRED'];
    // Codes the worker can fix by trying again (signal, place, location).
    const RETRYABLE = ['NO_CONNECTION', 'UNEXPECTED', 'OUTSIDE_RADIUS', 'PERMISSION_DENIED', 'LOCATION_DISABLED',
        'OFFICE_LOCATION_UNSURE', 'AUTH_REQUIRED'];

    function errText(e) {
        if (!e) return '';
        if (typeof e === 'string') return e;
        return [e.code, e.message, e.details, e.hint, e.error_description, e.error].filter(Boolean).join(' ');
    }
    /** The worker-facing code for anything thrown by a Time In / Time Out. */
    function failureCode(e) {
        if (e && e.attCode && ERRORS[e.attCode]) return e.attCode;
        const t = errText(e);
        for (const c of WORK_PROOF_CODES) if (t.indexOf(c) >= 0) return 'WORK_PROOF';
        for (const c of SERVER_CODES) if (t.indexOf(c) >= 0) return c;
        if (/JWT expired|invalid JWT|not authenticated|refresh token/i.test(t)) return 'AUTH_REQUIRED';
        if (/Failed to fetch|NetworkError|Load failed|network connection|The Internet connection/i.test(t)) return 'NO_CONNECTION';
        return 'UNEXPECTED';
    }
    /** The worker-facing code for a failed sign-in. */
    function signInCode(e) {
        const t = errText(e);
        if (/captcha/i.test(t)) return 'CAPTCHA';
        if (/invalid login credentials|invalid_credentials|invalid grant|email not confirmed/i.test(t)) return 'INVALID_CREDENTIALS';
        if (/rate limit|too many|429/i.test(t)) return 'TOO_MANY_ATTEMPTS';
        if (/Failed to fetch|NetworkError|Load failed|network/i.test(t)) return 'NO_CONNECTION';
        return 'UNEXPECTED';
    }
    function words(code) {
        return ERRORS[code] || ERRORS.UNEXPECTED;
    }
    function canRetry(code) {
        return RETRYABLE.indexOf(code) >= 0;
    }

    const pure = {
        TERMS, termsText,
        workDate, workDateMinus, timeLabel, stamp, dayLabel, shortDate, greeting, captionPlace,
        historyRange, historyDays, historySummary, daysWorkedLabel, dayHeading, dayPlace, weekStrip,
        workerId, initials, MIN_PASSWORD, passwordCheck, passwordCode,
        photoPath, workPhotoPath,
        MIN_WORK_PHOTOS, MAX_WORK_PHOTOS, MIN_NOTE_CHARS, noteMissing,
        CHIPS, chipOn, toggleChip,
        FRESH_MS, freshShot,
        tokenIat, clockOffset,
        locationArgs, rpcParams, newEventId,
        refusalFor, dayState, hoursLabel,
        ERRORS, failureCode, signInCode, words, canRetry,
    };
    root.AttWebCore = pure;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = pure;
    }
})(typeof window !== 'undefined' ? window : globalThis);
