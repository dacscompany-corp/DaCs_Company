// ════════════════════════════════════════════════════════════════════
// Site Supervisor Daily Report (migration 0130) — the PURE half: the words
// on screen, Manila time labels, status chips, the draft and its checks, the
// stored body shape, need lines, error sentences, the install guide and the
// photo path. No DOM, no network.
//
// The screens are js/site-report-phone.js (supervisor) and
// js/daily-reports-admin.js (office); the RPC calls are js/site-report-data.js.
// Validation mirrors sr_clean_body in 0130: same limits, same codes. It cannot
// check company membership (workers, crew) — the server does that.
//
// Outside the money model: no peso, no cost, no profit anywhere in here.
//
// Works in a browser (window.SiteReportCore) and in Node for
// tests/site-report.test.js (module.exports = pure).
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    // ── Code → label maps (screens never hard-code a code or a label) ──
    const REASONS = {
        rain: 'Rain', no_materials: 'No materials', waiting_permit: 'Waiting for permit',
        client_change: 'Client change', no_workers: 'No workers', other: 'Other'
    };
    // The buttons a supervisor can pick (Rain and Client change removed, owner
    // 8 Dec 2026). No materials and Waiting for permit each open a required box.
    const PROBLEM_TAGS = { none: 'None', no_materials: 'No materials', waiting_permit: 'Waiting for permit', other: 'Other' };
    // Every label a stored report can carry, so reports sent before 8 Dec still read.
    const PROBLEM_LABELS = {
        none: 'None', rain: 'Rain', no_materials: 'No materials', waiting_permit: 'Waiting for permit',
        client_change: 'Client change', other: 'Other'
    };
    // The box each button opens: draft field, label, and the message when empty.
    const PROBLEM_BOXES = {
        no_materials: { field: 'materials', label: 'Materials needed', message: 'Write the materials needed.' },
        waiting_permit: { field: 'permit', label: 'Permit needed', message: 'Write the permit needed.' }
    };
    const NO_WORK_REASONS = { holiday: 'Holiday', rain: 'Rain', no_crew: 'No crew', other: 'Other' };
    const NEED_TYPES = {
        permit_pullout: 'Permit / pullout', delivery: 'Delivery', materials: 'Materials', tools: 'Tools / equipment',
        manpower: 'Manpower', client_decision: 'Client decision', other: 'Other'
    };
    const NEED_STATUSES = {
        waiting: 'Waiting for someone', handling: 'Being handled', done: 'Done', cant: "Can't", cancelled: 'Cancelled'
    };

    const WORDS = {
        tabs: {
            supervisor: ['Today', 'Needs', 'History'],
            office: ["Today's reports", 'Needs', 'History', 'Supervisors']
        },
        statuses: ['Not sent', 'Sent', 'Late', 'No work', 'No report expected today', 'Not sent: try again'],
        title: "Today's report",
        send: 'Send report',
        noWork: 'No work today',
        startReport: 'Start a report',
        noSite: 'No site assigned to you yet.',
        photo: 'Photo',
        addPhoto: '+ Add a photo',
        sections: ['Work done today', 'Photos', 'Workers today', 'Problems today', 'Deliveries, visitors and inspections', 'Safety',
            'Work planned for tomorrow', 'Who works tomorrow', 'What I need from the office'],
        addOther: '+ Add other work done',
        correct: '✓ Correct',
        change: 'Change',
        safetyQuestion: 'Any accident or near-miss?',
        workStates: ['Done', 'Ongoing', 'Not yet'],
        planWhy: { ongoing: 'still ongoing', not_yet: 'not yet done' },
        askOffice: 'Ask the office for something',
        handleMyself: "I'll handle it",
        doneThisWeek: 'Done this week',
        whatToDoNow: 'What to do now',
        replyToSupervisor: 'Reply to the supervisor',
        printDay: 'Print the day',
        yesterday: '‹ Yesterday',
        tiles: ['Sent', 'Late / not sent', 'Needs waiting', 'Sites with problems', 'Workers tomorrow'],
        siteRemoved: '(site removed)'
    };

    // ── Manila time, never the device's zone ──
    const MANILA_TIME = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', hour12: true
    });
    function timeLabel(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        if (isNaN(d.getTime())) return '';
        const p = {};
        MANILA_TIME.formatToParts(d).forEach((x) => { p[x.type] = x.value; });
        return p.hour + ':' + p.minute + ' ' + String(p.dayPeriod || '').toUpperCase();
    }

    function statusChip(st) {
        st = st || {};
        switch (st.status) {
            case 'sent':
                return { text: 'Sent ' + timeLabel(st.sent_at) + (st.sent_late ? ' · after due' : ''), tone: 'done' };
            case 'late': return { text: 'Late', tone: 'red' };
            case 'not_sent': return { text: 'Not sent', tone: 'gold' };
            case 'no_work': return { text: 'No work', tone: 'none' };
            case 'not_expected': return { text: 'No report expected today', tone: 'none' };
            default: return { text: '', tone: 'none' };
        }
    }

    function plannedVsDone(work) {
        const r = { planned: 0, plannedDone: 0, done: 0, ongoing: 0, notYet: 0 };
        (work || []).forEach((w) => {
            if (w.from_plan) { r.planned++; if (w.state === 'done') r.plannedDone++; }
            if (w.state === 'done') r.done++;
            else if (w.state === 'ongoing') r.ongoing++;
            else if (w.state === 'not_yet') r.notYet++;
        });
        return r;
    }

    // ── The draft ──
    const clone = (x) => JSON.parse(JSON.stringify(x));
    const arr = (x) => (Array.isArray(x) ? x : []);
    const str = (x) => (typeof x === 'string' ? x : '');

    function newDraft(start) {
        start = start || {};
        const body = start.report && start.report.body && start.report.body.kind === 'report' ? start.report.body : null;
        const ids = (list) => arr(list).map((x) => (x && typeof x === 'object' ? (x.worker_id || x.id) : x)).filter(Boolean);
        let work;
        if (body) work = clone(arr(body.work));
        else {
            work = arr(start.plan).map((p) => ({
                text: str(p.text), boq_item_id: p.boq_item_id == null ? null : p.boq_item_id,
                from_plan: true, state: null, reason: null, note: ''
            }));
        }
        const w = (body && body.workers) || {};
        const pr = (body && body.problems) || {};
        const sf = (body && body.safety) || {};
        // A new report starts with the crew of the site's last full report.
        const crew = body ? arr(body.crew).slice() : arr(start.last_crew).slice();
        const d = {
            day: start.day,
            work: work,
            photos: body ? arr(body.photos).slice() : [],
            workers: {
                timed_in: body && w.timed_in ? ids(w.timed_in) : ids(start.timed_in),
                added: clone(arr(w.added)),
                removed: arr(w.removed).slice()
            },
            problems: {
                tags: arr(pr.tags).filter((t) => Object.prototype.hasOwnProperty.call(PROBLEM_TAGS, t)),
                note: str(pr.note), materials: str(pr.materials), permit: str(pr.permit)
            },
            visitors: arr(body && body.visitors).slice(),
            safety: { incident: !!sf.incident, note: str(sf.note) },
            plan: clone(arr(body && body.plan)),
            crew: crew,
            // The day the ticked crew came from, until someone changes it. Phone only.
            crewFrom: !body && crew.length ? start.plan_from || null : null,
            sendOp: null,
            sendSig: null,
            pendingNeeds: []
        };
        if (body) relinkPlan(d);
        return d;
    }

    // ── Tomorrow's plan follows today's work (design 24 Dec 2026, §4) ──
    // Kept in the draft only (toBody drops it): a work line that was marked
    // Ongoing or Not yet has a local id (lid), and its plan line carries
    // from (that id) and why (the state). own: the supervisor changed the plan
    // line by hand, so nothing here touches it again, but it still counts as
    // that work's line.
    const PLAN_MAX = 40;
    const sameText = (a, b) => {
        const n = (x) => str(x).trim().replace(/\s+/g, ' ').toLowerCase();
        return n(a) !== '' && n(a) === n(b);
    };
    const unfinished = (state) => state === 'ongoing' || state === 'not_yet';
    const planOf = (d, w) => (w.lid ? arr(d.plan).findIndex((p) => p.from === w.lid) : -1);
    function lineId(d, w) {
        if (!w.lid) { d.lastLid = (d.lastLid || 0) + 1; w.lid = d.lastLid; }
        return w.lid;
    }
    function planWhy(p) {
        return p && p.from && !p.own ? WORDS.planWhy[p.why] || '' : '';
    }
    // The link is not saved in a report: opened again to edit, an unfinished
    // work line is matched to the plan line with the same words.
    function relinkPlan(d) {
        d.work.forEach((w) => {
            if (!unfinished(w.state)) return;
            const p = d.plan.find((x) => !x.from && sameText(x.text, w.text));
            if (p) { p.from = lineId(d, w); p.why = w.state; }
        });
    }
    function dropPlan(d, w) {
        const k = planOf(d, w);
        if (k >= 0 && !d.plan[k].own) d.plan.splice(k, 1);
    }
    function setWorkState(d, i, state) {
        const w = d.work[i];
        if (!w) return;
        w.state = state;
        if (state !== 'not_yet') w.reason = null;
        if (!unfinished(state)) { dropPlan(d, w); return; }
        const k = planOf(d, w);
        if (k >= 0) d.plan[k].why = state;
        else if (d.plan.length < PLAN_MAX && !d.plan.some((p) => sameText(p.text, w.text))) {
            d.plan.push({ text: w.text, boq_item_id: w.boq_item_id == null ? null : w.boq_item_id, from: lineId(d, w), why: state });
        }
    }
    // Both say whether the plan's own look changed, so the screen knows what to repaint.
    function rewordWork(d, i, text, boqId) {
        const w = d.work[i];
        if (!w) return false;
        w.text = text;
        w.boq_item_id = boqId;
        const p = d.plan[planOf(d, w)];
        if (!p || p.own || p.text === text) return false;
        p.text = text;
        p.boq_item_id = boqId;
        return true;
    }
    function editPlan(d, i, text, boqId) {
        const p = d.plan[i];
        if (!p || p.text === text) return false;
        p.text = text;
        p.boq_item_id = boqId;
        if (!p.from || p.own) return false;
        p.own = true;
        return true;
    }
    function removeWork(d, i) {
        const w = d.work[i];
        if (!w) return;
        dropPlan(d, w);
        d.work.splice(i, 1);
    }
    // Someone switched off, or an OJT intern now, can no longer be picked: the
    // server would refuse the whole report over that one name.
    function keepKnownCrew(d, start) {
        const known = arr(start && start.crew_choices).map((c) => c.id);
        d.crew = arr(d.crew).filter((id) => known.indexOf(id) >= 0);
        if (!d.crew.length) d.crewFrom = null;
    }

    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const PHOTO_RE = /^siteReports\/[0-9a-f-]{36}\/(pc|pm)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/;
    const len = (s) => String(s == null ? '' : s).trim().length;

    const M = {
        state: 'Mark every line Done, Ongoing or Not yet.',
        why: 'Say why it was not done.',
        note: 'Add a short note.',
        photo: 'Add at least one photo.',
        work: 'Add at least one line of work done.',
        both: 'Pick None or the problems, not both.',
        text: 'Write what was done on every line.',
        tooLong: 'That is too long. Make it shorter.',
        tooMany: 'There are too many entries. Remove some.',
        bad: 'Something here is not right. Check it.'
    };

    // The same rules as sr_clean_body. Returns [{field, message}], [] when good.
    function validate(d) {
        d = d || {};
        const out = [];
        const add = (field, message) => {
            if (!out.some((e) => e.field === field && e.message === message)) out.push({ field: field, message: message });
        };

        // A day with no work.
        if (d.noWork) {
            const r = d.noWork.reason;
            if (!Object.prototype.hasOwnProperty.call(NO_WORK_REASONS, r)) add('reason', M.bad);
            if (len(d.noWork.note) > 300) add('note', M.tooLong);
            else if (r === 'other' && !len(d.noWork.note)) add('note', M.note);
            return out;
        }

        // Work done today: 1..40 lines.
        const work = d.work;
        if (!Array.isArray(work) || work.length < 1) add('work', M.work);
        else if (work.length > 40) add('work', M.tooMany);
        else {
            work.forEach((w) => {
                w = w || {};
                if (!len(w.text)) add('work', M.text);
                else if (len(w.text) > 200) add('work', M.tooLong);
                if (len(w.note) > 300) add('work', M.tooLong);
                if (w.state !== 'done' && w.state !== 'ongoing' && w.state !== 'not_yet') { add('work', M.state); return; }
                if (w.state === 'not_yet') {
                    const r = typeof w.reason === 'string' ? w.reason.trim() : '';
                    if (!r || !Object.prototype.hasOwnProperty.call(REASONS, r)) add('work', M.why);
                    else if (r === 'other' && !len(w.note)) add('work', M.note);
                }
            });
        }

        // Photos: 1..6, this site's folder.
        const photos = d.photos;
        if (!Array.isArray(photos) || photos.length === 0) add('photos', M.photo);
        else if (photos.length > 6) add('photos', M.tooMany);
        else if (photos.some((p) => typeof p !== 'string' || !PHOTO_RE.test(p))) add('photos', M.bad);

        // Workers: timed in / removed lists of ids, added by hand up to 30.
        const w = d.workers || {};
        ['timed_in', 'removed'].forEach((k) => {
            const l = w[k];
            if (l == null) return;
            if (!Array.isArray(l) || l.length > 100 || l.some((x) => typeof x !== 'string' || !UUID.test(x))) add('workers', M.bad);
        });
        if (w.added != null) {
            if (!Array.isArray(w.added) || w.added.length > 30) add('workers', M.tooMany);
            else {
                w.added.forEach((a) => {
                    if (!a || typeof a !== 'object' || !len(a.name) || len(a.name) > 80) add('workers', M.bad);
                    else if (a.worker_id != null && !(typeof a.worker_id === 'string' && UUID.test(a.worker_id))) add('workers', M.bad);
                });
            }
        }

        // Problems.
        const pr = d.problems || {};
        const tags = pr.tags == null ? [] : pr.tags;
        if (!Array.isArray(tags) || tags.length > 6 || tags.some((t) => !Object.prototype.hasOwnProperty.call(PROBLEM_TAGS, t))) add('problems', M.bad);
        else {
            if (tags.indexOf('none') >= 0 && new Set(tags).size > 1) add('problems', M.both);
            if (len(pr.note) > 500) add('problems', M.tooLong);
            else if (tags.indexOf('other') >= 0 && !len(pr.note)) add('problems', M.note);
            // A box is checked only while its button is on.
            Object.keys(PROBLEM_BOXES).forEach((tag) => {
                if (tags.indexOf(tag) < 0) return;
                const box = PROBLEM_BOXES[tag], v = pr[box.field];
                if (len(v) > 300) add('problems', M.tooLong);
                else if (!len(v)) add('problems', box.message);
            });
        }

        // Visitors: up to 10, 200 each.
        if (d.visitors != null) {
            if (!Array.isArray(d.visitors) || d.visitors.length > 10) add('visitors', M.tooMany);
            else if (d.visitors.some((v) => typeof v !== 'string' || len(v) > 200)) add('visitors', M.tooLong);
        }

        // Safety.
        const sf = d.safety || {};
        if (len(sf.note) > 500) add('safety', M.tooLong);
        else if (sf.incident && !len(sf.note)) add('safety', M.note);

        // Tomorrow's plan: up to 40, text 1..200.
        if (d.plan != null) {
            if (!Array.isArray(d.plan) || d.plan.length > 40) add('plan', M.tooMany);
            else if (d.plan.some((p) => !p || !len(p.text) || len(p.text) > 200)) add('plan', M.text);
        }

        // Crew: up to 100 ids.
        if (d.crew != null) {
            if (!Array.isArray(d.crew) || d.crew.length > 100 || d.crew.some((x) => typeof x !== 'string' || !UUID.test(x))) add('crew', M.bad);
        }
        return out;
    }

    // The stored shape (what sr_clean_body keeps). UI-only fields are left out.
    function toBody(d) {
        d = d || {};
        const t = (x) => String(x == null ? '' : x).trim();
        if (d.noWork) return { kind: 'no_work', day: d.day, reason: d.noWork.reason, note: t(d.noWork.note) };
        const w = d.workers || {};
        const pr = d.problems || {};
        const sf = d.safety || {};
        return {
            kind: 'report',
            day: d.day,
            work: arr(d.work).map((x) => ({
                text: t(x.text),
                boq_item_id: x.boq_item_id == null ? null : x.boq_item_id,
                from_plan: !!x.from_plan,
                state: x.state,
                reason: x.state === 'not_yet' ? (x.reason == null ? null : t(x.reason)) : null,
                note: t(x.note)
            })),
            photos: arr(d.photos).slice(),
            workers: {
                timed_in: arr(w.timed_in).slice(),
                added: arr(w.added).map((a) => ({ worker_id: a.worker_id == null ? null : a.worker_id, name: t(a.name) })),
                removed: arr(w.removed).slice()
            },
            problems: {
                tags: arr(pr.tags).slice(), note: t(pr.note),
                materials: arr(pr.tags).indexOf('no_materials') >= 0 ? t(pr.materials) : '',
                permit: arr(pr.tags).indexOf('waiting_permit') >= 0 ? t(pr.permit) : ''
            },
            visitors: arr(d.visitors).map(t).filter(Boolean),
            safety: { incident: !!sf.incident, note: t(sf.note) },
            plan: arr(d.plan).map((p) => ({ text: t(p.text), boq_item_id: p.boq_item_id == null ? null : p.boq_item_id })),
            crew: arr(d.crew).slice()
        };
    }

    // One line for screens and prints: each problem with what was typed in its
    // box, then the note. '' when there is nothing to say (callers show "None").
    function problemsText(pr) {
        pr = pr || {};
        const parts = arr(pr.tags).filter((t) => t !== 'none').map((t) => {
            const box = PROBLEM_BOXES[t];
            const typed = box ? String(pr[box.field] == null ? '' : pr[box.field]).trim() : '';
            const label = PROBLEM_LABELS[t] || String(t);
            return typed ? label + ': ' + typed : label;
        });
        const note = String(pr.note == null ? '' : pr.note).trim();
        if (note) parts.push(note);
        return parts.join(' · ');
    }

    // ── Drafts kept on the phone ──
    function draftKey(uid, system, projectId, day) {
        return 'sr-draft:' + [uid, system, projectId, day].join(':');
    }
    function saveDraft(storage, key, draft) {
        try {
            storage.setItem(key, JSON.stringify(draft));
            return true;
        } catch (e) { return false; }
    }
    function loadDraft(storage, key) {
        try {
            const raw = storage.getItem(key);
            if (raw == null) return null;
            const v = JSON.parse(raw);
            return v && typeof v === 'object' ? v : null;
        } catch (e) { return null; }
    }

    // ── Needs ──
    // "YYYY-MM-DD" plus one day, from the date parts (no time zone).
    function nextDay(key) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
        if (!m) return null;
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 1));
        const p2 = (n) => String(n).padStart(2, '0');
        return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
    }
    // Mirrors the server: waiting and needed_by <= today + 1.
    function needDueSoon(need, today) {
        const limit = nextDay(today);
        return !!need && need.status === 'waiting' && !!limit && typeof need.needed_by === 'string' && need.needed_by <= limit;
    }
    function needLine(need) {
        need = need || {};
        const label = NEED_STATUSES[need.status] || '';
        if (need.status === 'handling') {
            const first = need.handler && need.handler.name ? String(need.handler.name).trim().split(/\s+/)[0] : '';
            return first ? label + ' · ' + first + ' is on it' : label;
        }
        if (need.status === 'done' || need.status === 'cant') {
            const reply = need.reply ? String(need.reply).trim() : '';
            return reply ? label + ' · ' + reply : label;
        }
        return label;
    }

    // ── Error sentences (every code 0130 and 0131 raise) ──
    const ERRORS = {
        SUPERVISOR_ONLY: 'This page is for site supervisors.',
        NOT_YOUR_SITE: 'This site is no longer assigned to you. Ask the office.',
        DAY_CLOSED: "That day is over, so this report can't be sent any more. It stays on this phone.",
        PHOTO_REQUIRED: 'Add at least one photo.',
        REASON_REQUIRED: 'Give a reason.',
        NOTE_REQUIRED: 'Add a short note.',
        NEED_NOT_WAITING: 'Someone is already handling this, so it can no longer be cancelled.',
        NEED_NOT_HANDLING: 'Press "I\'ll handle it" first.',
        NEED_CLOSED: 'This need is already closed.',
        MAIN_OWNER_ONLY: 'Only the main owner can do this.',
        OFFICE_ONLY: 'Office accounts only.',
        OWNER_ONLY: 'Owner accounts only.',
        REPLY_EMPTY: 'Write a reply first.',
        BAD_NEED: 'Check the need: title, and a date within 60 days.',
        NOT_A_SITE: 'That site is not open for reports.',
        NOT_A_SUPERVISOR: 'That account is not an active supervisor.',
        BAD_DUE_TIME: 'Pick a due time between 12:00 PM and 11:00 PM.',
        BAD_REPORT: 'Something in the report is not right. Check it and try again.',
        BAD_OP: 'Something went wrong. Reload the page and try again.',
        NOT_FOUND: "That isn't there any more. Reload the page.",
        MATERIALS_REQUIRED: 'Write the materials needed.',
        PERMIT_REQUIRED: 'Write the permit needed.',
        BAD_EMAIL: 'Check this email address.',
        TOO_MANY_EMAILS: 'Up to 5 email addresses.'
    };
    const DEFAULT_ERROR = "Couldn't reach the office. Check your signal and try again.";

    function errorText(err) {
        if (!err) return DEFAULT_ERROR;
        const code = typeof err === 'string' ? '' : err.code;
        const text = typeof err === 'string' ? err : String(err.message || '');
        if (code && Object.prototype.hasOwnProperty.call(ERRORS, code)) return ERRORS[code];
        if (Object.prototype.hasOwnProperty.call(ERRORS, text)) return ERRORS[text];
        for (const c of Object.keys(ERRORS)) {
            if (new RegExp('(^|[^A-Z_])' + c + '($|[^A-Z_])').test(text)) return ERRORS[c];
        }
        return DEFAULT_ERROR;
    }

    // Only iPhone / iPad (iPadOS reports itself as a Mac with a touch screen),
    // not already installed, not dismissed.
    function showInstallGuide(o) {
        o = o || {};
        const ios = /iPhone|iPad|iPod/.test(String(o.ua || '')) || (o.platform === 'MacIntel' && Number(o.maxTouchPoints) > 1);
        return !!ios && !o.standalone && !o.dismissed;
    }

    // ── The report email list (0132): the same address rule as sr_set_email_to ──
    const EMAIL_MAX = 5;
    const EMAIL_DEFAULT = 'dacsapplication@gmail.com';
    const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
    // A trimmed, lower-cased address that the server will take.
    function emailOk(s) {
        return typeof s === 'string' && s.length > 0 && s.length <= 254 && EMAIL_RE.test(s);
    }
    // Typed or pasted text, as separate lower-cased addresses.
    function splitEmails(text) {
        return String(text == null ? '' : text).split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    }
    // Add what was typed to the list. A bad address, or a sixth, leaves the list as it was.
    function addEmails(list, text) {
        const out = (list || []).slice();
        for (const e of splitEmails(text)) {
            if (!emailOk(e)) return { list: (list || []).slice(), bad: e, tooMany: false };
            if (!out.includes(e)) out.push(e);
        }
        if (out.length > EMAIL_MAX) return { list: (list || []).slice(), bad: null, tooMany: true };
        return { list: out, bad: null, tooMany: false };
    }
    const MANILA_DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', weekday: 'short', day: 'numeric', month: 'short' });
    // "Thu 10 Dec, 4:52 PM" in Manila.
    function stampLabel(iso) {
        const d = new Date(iso);
        if (!iso || isNaN(d.getTime())) return '';
        const p = {};
        MANILA_DATE.formatToParts(d).forEach((x) => { p[x.type] = x.value; });
        return p.weekday + ' ' + p.day + ' ' + p.month + ', ' + timeLabel(iso);
    }
    // The card's status line (sr_get_email_setup), first that applies.
    function mailStatus(st, nowIso) {
        st = st || {};
        if (st.ready !== true || !st.last_run_at) return 'Gmail not set up yet';
        if (!(st.to || []).length) return 'Paused: no addresses';
        if (st.problem && Number(st.waiting) > 0) return 'Problem: ' + st.problem + ' · will try again';
        // "now" comes from the caller (the core never reads the device clock).
        const now = new Date(nowIso).getTime();
        if (isFinite(now) && now - new Date(st.last_run_at).getTime() > 30 * 60 * 1000) {
            return 'Problem: the email timer last ran ' + stampLabel(st.last_run_at);
        }
        if (st.last_sent_at) return 'Last sent: ' + stampLabel(st.last_sent_at);
        return 'Not sent yet';
    }

    function photoPath(owner, system, projectId, uuid) {
        return 'siteReports/' + owner + '/' + system + '/' + projectId + '/' + uuid + '.jpg';
    }

    // ── Target completion bar (0134) ──
    // Calendar days only: the site's start_date and target_date ("YYYY-MM-DD",
    // from sr_home) and today's Manila day (home.day). Never the BOQ %.
    // States: none (a date missing or wrong), before (not started), run (more
    // than NEAR_DAYS left), near (NEAR_DAYS or fewer), late (past the target).
    const NEAR_DAYS = 14;
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    // A real "YYYY-MM-DD" as a day number (days since 1970), else null.
    function dayNum(key) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
        if (!m) return null;
        const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
        const d = new Date(t);
        if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
        return t / 86400000;
    }
    function dayShort(key) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
        return m && dayNum(key) != null ? (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] : '';
    }
    function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
    function targetBar(site, today) {
        site = site || {};
        const s = dayNum(site.start_date), t = dayNum(site.target_date), d = dayNum(today);
        const target = t == null ? 'Not set' : dayShort(site.target_date);
        if (s == null || t == null || t < s || d == null) {
            const note = s != null && t != null && t < s ? 'The office needs to check the dates.'
                : s == null && t == null ? 'The office hasn’t set the dates yet.'
                : t == null ? 'The office hasn’t set a target date yet.'
                : s == null ? 'The office hasn’t set a start date yet.'
                : '';
            return { state: 'none', pct: 0, target, note, label: t == null ? 'No target date set' : 'Target ' + target + ', no start date' };
        }
        const total = t - s + 1;
        if (d < s) {
            const left = 'Starts ' + dayShort(site.start_date), right = plural(total, 'day', 'days') + ' total';
            return { state: 'before', pct: 0, target, left, right, label: left + ', ' + right + ', target ' + target };
        }
        const dayNo = d - s + 1, daysLeft = t - d;
        const left = 'Day ' + dayNo + ' of ' + total;
        if (daysLeft < 0) {
            const right = plural(-daysLeft, 'day', 'days') + ' past target';
            return { state: 'late', pct: 100, target, left, right, label: left + ', ' + right };
        }
        const right = daysLeft === 0 ? 'Target is today' : plural(daysLeft, 'day', 'days') + ' left';
        return {
            state: daysLeft <= NEAR_DAYS ? 'near' : 'run', pct: Math.round(dayNo / total * 1000) / 10,
            target, left, right, label: left + ', ' + right + ', target ' + target
        };
    }

    const pure = {
        WORDS, REASONS, PROBLEM_TAGS, PROBLEM_LABELS, PROBLEM_BOXES, NO_WORK_REASONS, NEED_TYPES, NEED_STATUSES, ERRORS,
        timeLabel, statusChip, plannedVsDone, newDraft, validate, toBody, problemsText,
        setWorkState, rewordWork, removeWork, editPlan, planWhy, keepKnownCrew,
        draftKey, saveDraft, loadDraft, needDueSoon, needLine, errorText, showInstallGuide, photoPath,
        EMAIL_MAX, EMAIL_DEFAULT, emailOk, splitEmails, addEmails, stampLabel, mailStatus,
        NEAR_DAYS, targetBar
    };

    root.SiteReportCore = pure;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = pure;
    }
})(typeof window !== 'undefined' ? window : globalThis);
