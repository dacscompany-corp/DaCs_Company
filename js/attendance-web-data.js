// ════════════════════════════════════════════════════════════════════
// Attendance on the web (attendance.html) — every server call.
//
// The only web file that calls attendance_time_in / attendance_time_out
// (tests/attendance-web.test.js fences that). It talks to exactly what
// WorkMate talks to:
//   attendance_projects_for_worker()  the places this account may choose
//   attendance_records                 own rows only (RLS: worker_id = uid)
//   storage `attendance`               own folder only (<uid>/<date>/…)
//   attendance_time_in / _time_out     the server decides every rule
//   attendance_terms_acceptances + agreement_events   the Terms gate
//   auth.updateUser({ password })      Profile's Change password (WorkMate's call)
//
// Its OWN Supabase client and storage key ('dacs-attendance-web'): signing in
// here never touches an office session of admin.html in the same browser.
// Sign-in goes through the normal website sign-in, captcha included (the
// WorkMate route, attendance-signin, is closed to browsers on purpose).
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const SUPABASE_URL = 'https://hqbgduyonlbbsvjuapre.supabase.co';
    const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhxYmdkdXlvbmxiYnN2anVhcHJlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA2Mjc3NDEsImV4cCI6MjA5NjIwMzc0MX0.sDKSroNIm-1Lip6ueq2lN1VTsvO1g4mT7Rf_WZ5AxWo';
    const STORAGE_KEY = 'dacs-attendance-web';
    const BUCKET = 'attendance';
    const RECORD_COLUMNS = 'id,work_date,status,timein_at,timeout_at,timein_project_name,timeout_project_name,'
        + 'timein_project_system,timein_folder_id,timein_pm_project_id,timein_office_id,total_minutes,'
        + 'timein_photo_path,timeout_photo_path,timeout_extra_photo_paths';
    const PHOTO_LINK_SECONDS = 3600;   // WorkMate's: a link lasts an hour, reused until near its end

    const C = () => root.AttWebCore;
    let client = null;
    let offsetMs = 0;          // server minus phone (see AttWebCore.clockOffset)
    let offsetKnown = false;

    function sb() {
        if (!client) {
            client = root.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
                auth: { persistSession: true, autoRefreshToken: true, storageKey: STORAGE_KEY },
            });
        }
        return client;
    }

    /** Rejects with NO_CONNECTION after `ms`: a dead signal must not spin forever. */
    function within(ms, promise) {
        let t;
        const timeout = new Promise((_, reject) => {
            t = setTimeout(() => reject(Object.assign(new Error('NO_CONNECTION'), { attCode: 'NO_CONNECTION' })), ms);
        });
        return Promise.race([promise, timeout]).then((v) => { clearTimeout(t); return v; }, (e) => { clearTimeout(t); throw e; });
    }
    /** supabase-js answers { data, error }; turn the error into a throw. */
    function must(res) {
        if (res && res.error) throw res.error;
        return res ? res.data : null;
    }

    // ── Sign-in ─────────────────────────────────────────────────────────
    async function currentSession() {
        const { data } = await sb().auth.getSession();
        return data ? data.session : null;
    }
    async function signIn(email, password, captchaToken) {
        const sent = Date.now();
        const res = await within(30000, sb().auth.signInWithPassword({
            email: String(email || '').trim().toLowerCase(),
            password: String(password || ''),
            options: captchaToken ? { captchaToken } : undefined,
        }));
        const data = must(res);
        noteToken(data && data.session, sent, Date.now());
        return data.session;
    }
    /** This browser only: WorkMate and other devices stay signed in. */
    async function signOut() {
        try { await sb().auth.signOut({ scope: 'local' }); } catch (e) { /* signed out locally anyway */ }
        offsetKnown = false;
    }
    function onSignedOut(fn) {
        sb().auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') fn(); });
    }

    // ── The clock ───────────────────────────────────────────────────────
    function noteToken(session, sent, got) {
        const iat = C().tokenIat(session && session.access_token);
        const off = C().clockOffset(iat, sent, got);
        if (off != null) { offsetMs = off; offsetKnown = true; }
    }
    /** A fresh token, whose making time sets the server clock. Also proves the session still works. */
    async function syncClock() {
        const sent = Date.now();
        const res = await within(20000, sb().auth.refreshSession());
        const data = must(res);
        if (!data || !data.session) throw Object.assign(new Error('AUTH_REQUIRED'), { attCode: 'AUTH_REQUIRED' });
        noteToken(data.session, sent, Date.now());
        return offsetMs;
    }
    /** Server time now, in ms (the phone's clock corrected). */
    function serverNow() { return Date.now() + offsetMs; }
    function clockReady() { return offsetKnown; }

    // ── Who is signed in ────────────────────────────────────────────────
    async function profile(uid) {
        return must(await within(15000, sb().from('profiles')
            .select('id,role,status,display_name,position,worker_no,email,owner_id')
            .eq('id', uid).maybeSingle()));
    }

    // ── The Terms gate (same version and evidence as WorkMate) ─────────
    async function termsAccepted(uid) {
        const rows = must(await within(15000, sb().from('attendance_terms_acceptances')
            .select('terms_version').eq('worker_id', uid).eq('terms_version', C().TERMS.version).limit(1)));
        return Array.isArray(rows) && rows.length > 0;
    }
    async function sha256Hex(text) {
        const buf = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.from(new Uint8Array(buf), (b) => (b < 16 ? '0' : '') + b.toString(16)).join('');
    }
    /** Evidence FIRST (append-only), then the flag the gate reads — WorkMate's order. */
    async function acceptTerms(prof) {
        const text = C().termsText();
        const hash = await sha256Hex(text);
        if (hash !== C().TERMS.sha256) throw new Error('TERMS_TEXT_CHANGED');
        must(await within(15000, sb().from('agreement_events').insert({
            user_id: prof.id,
            email: prof.email || null,
            audience: 'worker',
            doc_type: 'attendance_terms',
            doc_title: C().TERMS.title,
            doc_sha256: hash,
            doc_text: text,
            user_agent: String(root.navigator && root.navigator.userAgent || '').slice(0, 300),
        })));
        const res = await within(15000, sb().from('attendance_terms_acceptances')
            .insert({ worker_id: prof.id, terms_version: C().TERMS.version }));
        if (res.error && !(res.error.code === '23505' || /duplicate key/i.test(res.error.message || ''))) throw res.error;
    }

    // ── Places, today, recent days ──────────────────────────────────────
    async function places() {
        const rows = must(await within(15000, sb().rpc('attendance_projects_for_worker')));
        return (Array.isArray(rows) ? rows : [])
            .filter((r) => ['pc', 'pm', 'office'].indexOf(r.project_system) >= 0 && r.project_id && r.project_name)
            .map((r) => ({ system: r.project_system, id: String(r.project_id), name: String(r.project_name) }));
    }
    async function today(uid, wd) {
        const rows = must(await within(15000, sb().from('attendance_records').select(RECORD_COLUMNS)
            .eq('worker_id', uid).eq('work_date', wd).order('session_seq', { ascending: true }).limit(1)));
        return Array.isArray(rows) && rows.length ? rows[0] : null;
    }
    async function recent(uid, fromWd, toWd) {
        const rows = must(await within(15000, sb().from('attendance_records').select(RECORD_COLUMNS)
            .eq('worker_id', uid).gte('work_date', fromWd).lte('work_date', toWd)
            .order('work_date', { ascending: false }).order('session_seq', { ascending: true })));
        return Array.isArray(rows) ? rows : [];
    }

    // ── History photos: links asked for when a day is opened ────────────
    const links = {};   // path → { url, until }
    /** A link to one of this worker's own photos (private bucket), or null: no photo, or no signal. */
    async function photoUrl(path) {
        if (!path) return null;
        const hit = links[path];
        if (hit && Date.now() < hit.until) return hit.url;
        try {
            const data = must(await within(15000, sb().storage.from(BUCKET).createSignedUrl(path, PHOTO_LINK_SECONDS)));
            const url = data && data.signedUrl;
            if (!url) return null;
            links[path] = { url: url, until: Date.now() + (PHOTO_LINK_SECONDS - 300) * 1000 };
            return url;
        } catch (e) {
            return null;
        }
    }

    // ── Profile ─────────────────────────────────────────────────────────
    /** When the current Terms were accepted (ms), or null. */
    async function termsAcceptedAt(uid) {
        const rows = must(await within(15000, sb().from('attendance_terms_acceptances')
            .select('accepted_at').eq('worker_id', uid).eq('terms_version', C().TERMS.version).limit(1)));
        const at = Array.isArray(rows) && rows.length ? Date.parse(rows[0].accepted_at) : NaN;
        return isNaN(at) ? null : at;
    }
    /** WorkMate's call: the signed-in account sets its own new password. */
    async function changePassword(newPassword) {
        const session = await currentSession();
        // Without a session the server's refusal would read like a password problem.
        if (!session || !session.user) throw Object.assign(new Error('AUTH_REQUIRED'), { attCode: 'AUTH_REQUIRED' });
        must(await within(20000, sb().auth.updateUser({ password: String(newPassword) })));
    }

    // ── Sending a Time In / Time Out ────────────────────────────────────
    /** Upload over the same path on a retry (upsert), never a second file. */
    async function upload(path, blob) {
        must(await within(60000, sb().storage.from(BUCKET).upload(path, blob, { upsert: true, contentType: 'image/jpeg' })));
    }
    /**
     * Photos FIRST, then the record: a record must never point at a photo
     * that did not upload. `job` = { dir, uid, wd, eventId, mainBlob,
     * extraBlobs, params-without-paths } built by the screens.
     */
    async function send(job) {
        const session = await currentSession();
        if (!session || !session.user || session.user.id !== job.uid) {
            throw Object.assign(new Error('AUTH_REQUIRED'), { attCode: 'AUTH_REQUIRED' });
        }
        const main = C().photoPath(job.uid, job.wd, job.dir, job.eventId);
        await upload(main, job.mainBlob);
        const extraPaths = [];
        for (let i = 0; i < (job.extraBlobs || []).length; i++) {
            const p = C().workPhotoPath(job.uid, job.wd, job.eventId, i + 2);
            await upload(p, job.extraBlobs[i]);
            extraPaths.push(p);
        }
        const params = C().rpcParams(Object.assign({}, job.args, { photoPath: main, eventId: job.eventId, extraPaths }));
        const fn = job.dir === 'in' ? 'attendance_time_in' : 'attendance_time_out';
        const row = must(await within(25000, sb().rpc(fn, params)));
        return Array.isArray(row) ? row[0] : row;
    }

    // ── Errors the page did not expect → client_errors (0028) ──────────
    let budget = 10;
    const seen = {};
    function report(kind, message, stack) {
        try {
            const msg = String(message || '').slice(0, 500);
            if (!msg || msg === 'Script error.' || budget <= 0 || seen[kind + msg]) return;
            seen[kind + msg] = true;
            budget--;
            currentSession().then((s) => sb().from('client_errors').insert({
                kind, message: msg, source: 'attendance-web', line: 0, col: 0,
                stack: String(stack || '').slice(0, 4000),
                page: String(root.location && root.location.pathname || '').slice(0, 300),
                ua: String(root.navigator && root.navigator.userAgent || '').slice(0, 300),
                uid: s && s.user ? s.user.id : null,
            })).then(() => {}, () => {});
        } catch (e) { /* the reporter never throws */ }
    }

    root.AttWebData = {
        currentSession, signIn, signOut, onSignedOut,
        syncClock, serverNow, clockReady,
        profile, termsAccepted, acceptTerms,
        places, today, recent, send, report,
        photoUrl, termsAcceptedAt, changePassword,
    };
})(typeof window !== 'undefined' ? window : globalThis);
