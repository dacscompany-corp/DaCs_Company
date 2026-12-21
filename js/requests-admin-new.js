// ════════════════════════════════════════════════════════════════════
// Requests → Queue → New request (0136). Owner + active staff.
//
// Some workers post what they need in the Messenger group chat instead of
// sending it from DAC'S WorkMate. The office types it in here, and it is
// saved as an ORDINARY request in the WORKER's name through the office's
// own save step, pr_office_submit_request — never the phone's
// pr_submit_request. It then reaches the Queue, the Shopping list,
// Purchasing, Materials Quotation and the worker's phone like any other.
//
// The first half is pure and runs in Node for tests/office-entry.test.js
// (module.exports = pure half); the second half draws the form in the
// Queue's pop-up. No money: requests hold no price or amount.
// Spec: docs/superpowers/specs/2026-12-14-office-entered-requests-design.md
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';
    const inNode = typeof module !== 'undefined' && module.exports;
    const RA = inNode ? require('./requests-admin-core.js') : root.RequestsAdmin;
    if (!RA) return;

    const MANILA_MS = 8 * 60 * 60 * 1000;
    const DAY_MS = 24 * 60 * 60 * 1000;
    const MAX_LINES = 100;

    // Spec §6.5: one plain sentence per server refusal. Core's sentences are
    // written for other screens (its NOT_IN_TEAM is Setup's "Add this person
    // to the team first."), so this form's own come first.
    const ERRORS = {
        OFFICE_ONLY: 'Only office accounts can enter requests.',
        NOT_A_WORKER: 'Pick an active worker or team leader.',
        DESTINATION_CLOSED: 'That project or work is completed or no longer exists. Pick another.',
        NOT_IN_TEAM: 'This worker is no longer in that team. Pick another team or No team.',
        NO_LINES: 'Add at least one item.',
        TOO_MANY_LINES: 'A request can have up to 100 items. Split it into two.',
        BAD_LINE: 'Each item needs a description and a unit.',
        BAD_QUANTITY: 'Quantities must be more than 0, with up to 3 decimals.',
        URGENT_NEEDS_REASON: 'An urgent item needs a reason and a needed-by day.',
        BAD_CATALOG_ITEM: 'One of the Catalogue items was switched off or changed kind. Pick it again.',
    };

    function errorText(error) {
        const text = String((error && (error.message || error.error_description || error.error)) || (typeof error === 'string' ? error : '') || '');
        for (const code of Object.keys(ERRORS)) {
            if (new RegExp('(^|[^A-Z_])' + code + '($|[^A-Z_])').test(text)) return ERRORS[code];
        }
        return RA.errorMessage(error);
    }

    // The worker's current, active teams (pr_office_teams lists current
    // members only). One team is picked for the office; two are not.
    function teamOptions(teams, workerId) {
        const options = (teams || [])
            .filter(t => t && t.active && (t.members || []).some(m => m.worker_id === workerId))
            .map(t => ({ id: t.id, name: t.name }));
        return { options, picked: options.length === 1 ? options[0].id : null };
    }

    function rowFromItem(item) {
        return { kind: item.kind, catalog_item_id: item.id, description: item.name, spec: item.spec || '', unit: item.unit,
                 category: item.category || '', qty: '', urgent: false, reason: '', neededBy: '' };
    }

    function typedRow(kind) {
        return { kind: kind === 'tool' ? 'tool' : 'material', catalog_item_id: null, description: '', spec: '', unit: '',
                 category: '', qty: '', urgent: false, reason: '', neededBy: '' };
    }

    const trim = (s) => String(s === null || s === undefined ? '' : s).trim();

    // Browser-side checks, in the server's words where it has one. A day key
    // is 'YYYY-MM-DD' in Manila (RA.manilaDayKey), so plain text order works.
    function validate(form, todayKey) {
        const f = form || {};
        const rows = f.rows || [];
        if (!f.workerId) return { ok: false, message: 'Pick who sent it.' };
        if (!f.folderId) return { ok: false, message: 'Pick the project.' };
        if (!rows.length) return { ok: false, message: ERRORS.NO_LINES };
        if (rows.length > MAX_LINES) return { ok: false, message: ERRORS.TOO_MANY_LINES };
        for (const r of rows) {
            if (!trim(r.description) || !trim(r.unit)) return { ok: false, message: ERRORS.BAD_LINE };
            if (RA.parseQty(r.qty) === null) return { ok: false, message: ERRORS.BAD_QUANTITY };
            if (r.urgent) {
                if (!trim(r.reason) || !/^\d{4}-\d{2}-\d{2}$/.test(trim(r.neededBy))) return { ok: false, message: ERRORS.URGENT_NEEDS_REASON };
                if (trim(r.neededBy) < todayKey) return { ok: false, message: 'The needed-by day can\'t be before today.' };
            }
        }
        return { ok: true };
    }

    // The phone's request shape (spec §6.2).
    function payload(form) {
        return {
            folder_id: form.folderId,
            work_id: form.workId || form.folderId,
            team_id: form.teamId || null,
            note: form.note || '',
            lines: (form.rows || []).map(r => {
                const line = { kind: r.kind, catalog_item_id: r.catalog_item_id || null, description: trim(r.description),
                               spec: trim(r.spec), unit: trim(r.unit), category: r.category || '',
                               quantity: RA.parseQty(r.qty), urgent: !!r.urgent };
                if (r.urgent) { line.urgent_reason = trim(r.reason); line.needed_by = trim(r.neededBy); }
                return line;
            }),
        };
    }

    // pr_cutoff_after's rule: the first Saturday 12:00 noon Manila strictly
    // after now. The buying day is that week's batch's own (the office may
    // have moved it); a batch not made yet buys on the Monday after.
    function weekLine(nowMs, batches) {
        const local = nowMs + MANILA_MS;
        const midnight = local - (((local % DAY_MS) + DAY_MS) % DAY_MS);
        const dow = new Date(midnight).getUTCDay();
        let cutLocal = midnight + ((6 - dow + 7) % 7) * DAY_MS + 12 * 60 * 60 * 1000;
        if (cutLocal <= local) cutLocal += 7 * DAY_MS;
        const cutoffMs = cutLocal - MANILA_MS;
        const batch = (batches || []).find(b => Date.parse(b.cutoff_at) === cutoffMs);
        const monday = new Date(cutLocal + 2 * DAY_MS);
        const buy = batch ? batch.purchase_on
            : monday.getUTCFullYear() + '-' + String(monday.getUTCMonth() + 1).padStart(2, '0') + '-' + String(monday.getUTCDate()).padStart(2, '0');
        return 'This week\'s batch: cutoff ' + RA.cutoffLabel(new Date(cutoffMs).toISOString()) + ' · buy ' + RA.formatDay(buy);
    }

    function defaultNote(officeName) {
        const name = trim(officeName);
        return name ? 'Entered by the office (' + name + ') from Messenger.' : 'Entered by the office from Messenger.';
    }

    // The same Catalogue item, or the same typed words and unit, earlier on
    // the list. A blank typed row is never a repeat.
    function rowKey(r) {
        if (r.catalog_item_id) return 'c:' + r.catalog_item_id;
        const d = trim(r.description).toLowerCase();
        return d ? 't:' + d + '|' + trim(r.unit).toLowerCase() : null;
    }
    function duplicateRow(rows, index) {
        const key = rowKey(rows[index]);
        return !!key && rows.slice(0, index).some(r => rowKey(r) === key);
    }

    // The Catalogue search (spec §6.4): active items of both kinds; every
    // typed word must appear somewhere in the name, spec, unit, category,
    // brand or the workers' own words (aliases). RA.catalogMatches searches
    // one kind and no brand or aliases, so the form has its own. Nothing
    // typed lists nothing: 1,900 items are too many to scroll.
    function findItems(items, text, limit) {
        const words = trim(text).toLowerCase().split(/\s+/).filter(Boolean);
        if (!words.length) return [];
        const hay = i => [i.name, i.spec, i.unit, i.category, i.brand].concat(i.aliases || []).join(' ').toLowerCase();
        return (items || [])
            .filter(i => i && i.active && words.every(w => hay(i).includes(w)))
            .sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.spec || '').localeCompare(String(b.spec || '')))
            .slice(0, limit || 30);
    }

    // Did the save reach the server? An error carrying a Postgres code (the
    // P0001 refusals, a timeout inside the database, …) or a PostgREST one
    // is the server's answer: its transaction rolled back, nothing was
    // written, and the same operation id may go again with corrected values.
    // Anything else (no answer, a gateway that gave up) may have saved it.
    function outcomeUnknown(error) {
        const code = String((error && error.code) || '');
        return !(/^[0-9A-Z]{5}$/.test(code) || /^PGRST/.test(code));
    }

    // Catalogue rows whose item is no longer offered as it was picked:
    // gone, switched off, or now of the other kind (BAD_CATALOG_ITEM).
    function staleRows(rows, catalog) {
        const byId = new Map((catalog || []).map(i => [i.id, i]));
        const out = [];
        (rows || []).forEach((r, i) => {
            if (!r.catalog_item_id) return;
            const it = byId.get(r.catalog_item_id);
            if (!it || !it.active || it.kind !== r.kind) out.push(i);
        });
        return out;
    }

    const pure = { ERRORS, errorText, teamOptions, rowFromItem, typedRow, validate, payload, weekLine, defaultNote, duplicateRow, findItems,
                   outcomeUnknown, staleRows };

    if (inNode) {
        module.exports = pure;
        return;
    }

    Object.assign(RA, { newRequest: pure });

    // ── The form, in the Queue's pop-up ─────────────────────────────
    const SV = root.SplitView;
    const esc = RA.esc;
    const DISCARD = 'Discard this request? The items you added will be lost.';
    const UNSURE = 'No answer from the server, so we can\'t tell whether the request was saved. Press Try again: it checks, and never saves it twice.';
    const UNSURE_CLOSE = 'Close without checking? The request may already be saved. Look for it in the Queue before typing it again.';

    function workerLabel(p) {
        const no = p.worker_no === null || p.worker_no === undefined ? '' : 'W-' + String(p.worker_no).padStart(4, '0');
        return [p.name, no && no !== p.name ? no : '', p.role === 'teamLeader' ? 'Team leader' : ''].filter(Boolean).join(' · ');
    }

    // The signed-in office account's own name, for the note. If it can't be
    // read the note goes without it: the server records who typed it anyway.
    async function officeName() {
        try {
            const { data: s } = await root.sbClient.auth.getSession();
            const uid = s && s.session && s.session.user && s.session.user.id;
            if (!uid) return '';
            const { data } = await root.sbClient.from('profiles').select('display_name').eq('id', uid).maybeSingle();
            return (data && data.display_name) || '';
        } catch (e) { return ''; }
    }

    // A project's own open Additional Works (owner/staff may read their
    // folders), as Requests → History's project picker reads them.
    async function openWorks(folderId) {
        const { data, error } = await root.sbClient.from('folders').select('id, name, completed_at')
            .eq('parent_folder_id', folderId).is('completed_at', null).order('name');
        if (error) throw error;
        return (data || []).filter(w => trim(w.name));
    }

    // hooks.onSaved(requestId): the request was saved; the Queue reloads
    // and opens it. The form asks before ✕, Escape, a click outside or
    // Cancel drop typed items (SV.guardClose).
    async function renderNewRequest(panel, hooks) {
        const h = hooks || {};
        const st = { op: crypto.randomUUID(), saving: false, error: '', rows: [], find: '', works: {} };
        const host = SV.page(panel, {
            kicker: 'Request queue', title: 'New request', wide: true, keep: true,
            sub: 'For a request a worker sent another way (Messenger, a call). It is saved in the worker\'s name and shows on their phone.',
        });
        // While a save is unanswered (st.sent) the request may exist, so
        // closing asks differently; the Queue reloads when the form closes.
        const leaveOk = () => st.saving || (st.sent ? root.confirm(UNSURE_CLOSE) : (!st.rows.length || root.confirm(DISCARD)));
        SV.guardClose(panel, leaveOk);
        // Marks this pop-up for its own look (css/requests-admin.css, "New request
        // pop-up look"); every other office pop-up keeps the shared one.
        host.classList.add('nr-host');
        host.innerHTML = '<div class="sv-empty">Loading…</div>';

        let people, projects, teams, catalog, batches, name;
        try {
            [people, projects, teams, catalog, batches, name] = await Promise.all([
                RA.rpc('pr_office_people'), RA.rpc('pr_office_projects'), RA.rpc('pr_office_teams'),
                RA.rpc('pr_office_catalog'), RA.rpc('pr_office_batches'), officeName()]);
        } catch (e) { SV.error(host, errorText(e)); return; }
        if (!host.isConnected) return;
        Object.assign(st, {
            people: people || [],
            projects: (projects || []).filter(p => !p.completed),
            teams: teams || [], catalog: catalog || [], batches: batches || [],
            workerId: '', folderId: '', workId: '', teamId: '',
            note: defaultNote(name),
        });

        const shown = () => panel.isConnected && !panel.closest('.sv-pop').hidden;
        const opt = (value, label, on) => '<option value="' + esc(value) + '"' + (on ? ' selected' : '') + '>' + esc(label) + '</option>';

        function workHtml(p) {
            if (!p || !(Number(p.additional_works) > 0)) return '';
            const w = st.works[p.folder_id] || { loading: true };
            return '<div class="att-field"><label for="nrWork">Work</label>' +
                '<select class="att-input" id="nrWork" data-nr="work"' + (w.loading ? ' disabled' : '') + '>' +
                  (w.loading ? '<option>Loading…</option>'
                    : opt(p.folder_id, 'Main Contract', st.workId === p.folder_id) + (w.list || []).map(x => opt(x.id, x.name, x.id === st.workId)).join('')) +
                '</select>' +
                (w.error ? '<div class="att-hint">Couldn\'t load the Additional Works (' + esc(w.error) + '). Main Contract is still available.</div>' : '') +
                '</div>';
        }

        function teamHtml() {
            if (!st.workerId) return '';
            const t = teamOptions(st.teams, st.workerId);
            return '<div class="att-field"><label for="nrTeam">Team</label>' +
                '<select class="att-input" id="nrTeam" data-nr="team">' + opt('', 'No team', !st.teamId) +
                  t.options.map(x => opt(x.id, x.name, x.id === st.teamId)).join('') + '</select>' +
                (t.options.length ? '' : '<div class="att-hint">Not in a team now.</div>') + '</div>';
        }

        function resultsHtml() {
            if (!trim(st.find)) return '';
            const list = findItems(st.catalog, st.find, 30);
            if (!list.length) return '<div class="sv-empty-inline">No Catalogue item matches. Type it in instead.</div>';
            return '<ul class="nr-results">' + list.map(i =>
                '<li><button type="button" class="nr-pick" data-nr-pick="' + esc(i.id) + '">' +
                  '<span class="nr-pick-t">' + esc(RA.itemLabel(i)) + '</span>' +
                  '<span class="nr-pick-s">' + esc([i.kind === 'tool' ? 'Tool' : 'Material', i.brand, i.category].filter(Boolean).join(' · ')) + '</span>' +
                '</button></li>').join('') + '</ul>';
        }

        function input(f, label, value, extra, cls) {
            return '<label class="nr-f' + (cls ? ' ' + cls : '') + '"><span>' + esc(label) + '</span><input class="att-input" data-f="' + f + '" value="' + esc(value) + '"' + (extra || '') + '></label>';
        }

        function rowHtml(r, i) {
            const typed = !r.catalog_item_id;
            const kind = r.kind === 'tool' ? 'Tool' : 'Material';
            const head = typed
                ? '<div class="sv-line-t">Item not in the Catalogue</div>' +
                  '<div class="sv-line-s">It waits under "Match to the catalogue first" in Materials Quotation, like a worker\'s typed item.</div>'
                : '<div class="sv-line-t">' + esc(r.description) + '</div>' +
                  '<div class="sv-line-s">' + esc([r.spec, r.unit, kind].filter(Boolean).join(' · ')) + '</div>';
            return '<div class="sv-line nr-row" data-row="' + i + '">' +
                '<div class="sv-line-head"><div class="sv-line-title">' + head + '</div>' +
                  '<div class="sv-line-tags">' + SV.lbtn('Remove', 'data-nr-remove="' + i + '"', 'danger') + '</div></div>' +
                (typed ? '<div class="nr-fields">' +
                    '<label class="nr-f"><span>Kind</span><select class="att-input" data-f="kind">' +
                      opt('material', 'Material', r.kind !== 'tool') + opt('tool', 'Tool', r.kind === 'tool') + '</select></label>' +
                    input('description', 'Description', r.description, ' maxlength="200" placeholder="e.g. Tie wire"') +
                    input('spec', 'Size or spec (optional)', r.spec, ' maxlength="200" placeholder="e.g. #16"') +
                    input('unit', 'Unit', r.unit, ' maxlength="20" placeholder="e.g. kg"') + '</div>' : '') +
                '<div class="nr-fields">' +
                  input('qty', 'Quantity' + (typed || !r.unit ? '' : ' (' + r.unit + ')'), r.qty, ' inputmode="decimal" autocomplete="off"', 'nr-f--qty') +
                  '<label class="req-toggle nr-urgent"><input type="checkbox" data-f="urgent"' + (r.urgent ? ' checked' : '') + '> Urgent</label>' +
                '</div>' +
                (r.urgent ? '<div class="nr-fields">' +
                    input('neededBy', 'Needed by', r.neededBy, ' type="date" min="' + esc(RA.manilaDayKey(Date.now())) + '"') +
                    input('reason', 'Why it is urgent', r.reason, ' maxlength="200" placeholder="e.g. Slab pour on Monday"') + '</div>' : '') +
                '<div class="nr-warn"' + (duplicateRow(st.rows, i) ? '' : ' hidden') + '><i data-lucide="copy"></i>Already on this request</div>' +
                (stale.has(i) ? '<div class="nr-warn nr-warn--red"><i data-lucide="ban"></i>Switched off in the Catalogue. Remove it, or type it in as an item not in the Catalogue.</div>' : '') +
                '</div>';
        }

        // Rows the Catalogue no longer offers as picked; filled by html().
        let stale = new Set();

        function html() {
            const proj = st.projects.find(p => p.folder_id === st.folderId);
            stale = new Set(staleRows(st.rows, st.catalog));
            // After an unanswered save nothing may change until Try again
            // has checked: a fieldset switches every box and button off.
            const n = st.rows.length;
            // Three numbered steps: who and where, the items, the note.
            const step = (num, text) => '<span class="nr-num" aria-hidden="true">' + num + '</span>' + text;
            return '<div class="sv-form-body nr-form">' +
                '<fieldset class="nr-lock"' + (st.sent ? ' disabled' : '') + '>' +
                '<section class="nr-sec">' +
                '<div class="nr-sec-t">' + step(1, 'Who and where') + '</div>' +
                '<div class="nr-grid">' +
                  '<div class="att-field"><label for="nrWorker">Who sent it</label>' +
                    '<select class="att-input" id="nrWorker" data-nr="worker">' + opt('', 'Choose who sent it…', !st.workerId) +
                      st.people.map(p => opt(p.id, workerLabel(p), p.id === st.workerId)).join('') + '</select>' +
                    (st.people.length ? '' : '<div class="att-hint">No active workers or team leaders.</div>') + '</div>' +
                  '<div class="att-field"><label for="nrProject">Project</label>' +
                    '<select class="att-input" id="nrProject" data-nr="project">' + opt('', 'Choose a project…', !st.folderId) +
                      st.projects.map(p => opt(p.folder_id, p.name, p.folder_id === st.folderId)).join('') + '</select></div>' +
                  workHtml(proj) + teamHtml() +
                '</div>' +
                '</section>' +
                '<section class="nr-sec">' +
                '<div class="nr-sec-t">' + step(2, 'Items') +
                  '<span class="nr-count' + (n ? ' is-on' : '') + '">' + (n ? n + (n === 1 ? ' item' : ' items') : 'None yet') + '</span></div>' +
                (n ? '<div class="sv-lines">' + st.rows.map(rowHtml).join('') + '</div>' : '') +
                '<div class="nr-add">' +
                  '<div class="att-field"><label for="nrFind">' + (n ? 'Add another item' : 'Search the Catalogue') + '</label>' +
                    '<div class="nr-search"><i data-lucide="search"></i>' +
                    '<input class="att-input" id="nrFind" data-nr="find" type="search" autocomplete="off" placeholder="Name, size, brand or unit…" value="' + esc(st.find) + '"></div>' +
                    '<div data-nr-results>' + resultsHtml() + '</div></div>' +
                  '<div class="nr-or">or ' + SV.lbtn('Type an item not in the Catalogue', 'data-nr="type"') + '</div>' +
                '</div>' +
                '</section>' +
                '<section class="nr-sec">' +
                '<label class="nr-sec-t" for="nrNote">' + step(3, 'Note') + ' <span class="att-hint-inline">(shows on the worker\'s phone)</span></label>' +
                  '<textarea class="att-input" id="nrNote" data-nr="note" rows="2" maxlength="500">' + esc(st.note) + '</textarea>' +
                '</section>' +
                '</fieldset>' +
                '<div class="nr-week"><i data-lucide="calendar"></i><span>' + esc(weekLine(Date.now(), st.batches)) + '</span></div>' +
                (st.error ? '<div class="sv-form-error" role="alert">' + esc(st.error) + '</div>' : '') +
                '<div class="nr-foot">' +
                  '<button type="button" class="att-btn" data-nr="cancel">Cancel</button>' +
                  '<button type="button" class="att-btn att-btn--primary" data-nr="save"' + (st.saving ? ' disabled' : '') + '>' +
                    (st.saving ? 'Saving…' : st.sent ? 'Try again' : 'Save request') + '</button>' +
                '</div>' +
                '</div>';
        }

        // A redraw keeps the focus, the caret and the scroll where they were.
        function paint() {
            const a = document.activeElement;
            const row = a && host.contains(a) ? a.closest('[data-row]') : null;
            const key = a && host.contains(a) ? { nr: a.dataset.nr || '', row: row ? row.dataset.row : '', f: a.dataset.f || '',
                pos: typeof a.selectionStart === 'number' ? a.selectionStart : null } : null;
            const pb = panel.querySelector('.sv-panel-body');
            const top = pb ? pb.scrollTop : 0;
            host.innerHTML = html();
            RA.icons();
            if (pb) pb.scrollTop = top;
            if (!key) return;
            const el = key.row ? host.querySelector('[data-row="' + key.row + '"] [data-f="' + key.f + '"]')
                               : (key.nr ? host.querySelector('[data-nr="' + key.nr + '"]') : null);
            if (!el) return;
            el.focus({ preventScroll: true });
            if (key.pos !== null && typeof el.setSelectionRange === 'function') { try { el.setSelectionRange(key.pos, key.pos); } catch (e) { /* date boxes */ } }
        }

        function focusRow(i, f) {
            const el = host.querySelector('[data-row="' + i + '"] [data-f="' + f + '"]');
            if (el) { el.focus(); if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }
        }

        function showError() {
            const el = host.querySelector('.sv-form-error');
            if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
        }

        // Typing updates the form quietly; only the repeat warnings follow.
        function refreshRepeats() {
            host.querySelectorAll('[data-row]').forEach(el => {
                const w = el.querySelector('.nr-warn');
                if (w) w.hidden = !duplicateRow(st.rows, Number(el.dataset.row));
            });
        }

        function setField(t) {
            const rowEl = t.closest('[data-row]');
            const r = rowEl && st.rows[Number(rowEl.dataset.row)];
            if (!r || !t.dataset.f) return false;
            r[t.dataset.f] = t.type === 'checkbox' ? t.checked : t.value;
            return true;
        }

        async function pickProject(id) {
            st.folderId = id;
            st.workId = id;
            const p = st.projects.find(x => x.folder_id === id);
            if (p && Number(p.additional_works) > 0 && !st.works[id]) {
                st.works[id] = { loading: true };
                paint();
                try { st.works[id] = { list: await openWorks(id) }; }
                catch (e) { st.works[id] = { list: [], error: RA.errorMessage(e) }; }
                if (!host.isConnected) return;
            }
            paint();
        }

        function addItem(id) {
            const item = st.catalog.find(i => i.id === id);
            if (!item) return;
            st.rows.push(rowFromItem(item));
            st.find = '';
            paint();
            focusRow(st.rows.length - 1, 'qty');
        }

        host.addEventListener('change', (e) => {
            const t = e.target;
            const nr = t.dataset.nr;
            if (nr === 'worker') { st.workerId = t.value; st.teamId = teamOptions(st.teams, st.workerId).picked || ''; paint(); return; }
            if (nr === 'project') { pickProject(t.value); return; }
            if (nr === 'work') { st.workId = t.value; return; }
            if (nr === 'team') { st.teamId = t.value; return; }
            // Kind and Urgent change what the row shows; a typed box does not.
            if (setField(t) && (t.dataset.f === 'kind' || t.dataset.f === 'urgent')) paint();
        });
        host.addEventListener('input', (e) => {
            const t = e.target;
            if (t.dataset.nr === 'find') { st.find = t.value; host.querySelector('[data-nr-results]').innerHTML = resultsHtml(); return; }
            if (t.dataset.nr === 'note') { st.note = t.value; return; }
            if (t.type !== 'checkbox' && setField(t)) refreshRepeats();
        });
        host.addEventListener('keydown', (e) => {
            if (e.target.dataset.nr !== 'find') return;
            // Escape empties the search first; the pop-up's own Escape (which
            // asks before closing) waits for the next press.
            if (e.key === 'Escape' && trim(st.find)) {
                e.preventDefault(); e.stopPropagation();
                st.find = ''; e.target.value = '';
                host.querySelector('[data-nr-results]').innerHTML = '';
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                const first = host.querySelector('[data-nr-pick]');
                if (first) addItem(first.dataset.nrPick);
            }
        });
        host.addEventListener('click', (e) => {
            const b = e.target.closest('button');
            if (!b || !host.contains(b)) return;
            if (b.dataset.nrPick) { addItem(b.dataset.nrPick); return; }
            if (b.dataset.nrRemove !== undefined) { st.rows.splice(Number(b.dataset.nrRemove), 1); paint(); return; }
            if (b.dataset.nr === 'type') { st.rows.push(typedRow('material')); paint(); focusRow(st.rows.length - 1, 'description'); return; }
            if (b.dataset.nr === 'cancel') { if (leaveOk()) SV.closePop(); return; }
            if (b.dataset.nr === 'save') save();
        });

        paint();
        const firstBox = host.querySelector('[data-nr="worker"]');
        if (firstBox) firstBox.focus();

        const formNow = () => ({ workerId: st.workerId, folderId: st.folderId, workId: st.workId, teamId: st.teamId, rows: st.rows, note: st.note });

        // One click. The operation id was made when the form opened and is
        // sent again on every retry, so a slow network or a double click
        // never makes two requests (pr_ops). A refusal keeps every row and
        // the form stays editable: the server wrote nothing, so the same id
        // may go again with corrected values. With no answer the request
        // may exist: the form locks, and Try again sends exactly what was
        // sent (st.sent), never the form as it is now.
        async function save() {
            if (st.saving) return;
            if (!st.sent) {
                const check = validate(formNow(), RA.manilaDayKey(Date.now()));
                if (!check.ok) { st.error = check.message; paint(); showError(); return; }
            }
            const call = st.sent || { p_worker: st.workerId, p_request: payload(formNow()),
                                      who: (st.people.find(p => p.id === st.workerId) || {}).name || '' };
            st.saving = true;
            st.error = '';
            paint();
            let result;
            try {
                result = await RA.rpc('pr_office_submit_request', { p_op: st.op, p_worker: call.p_worker, p_request: call.p_request });
            } catch (e) {
                st.saving = false;
                if (outcomeUnknown(e)) {
                    st.sent = call;
                    st.error = UNSURE;
                } else {
                    st.sent = null;
                    st.error = errorText(e);
                    // A switched-off item: fetch the Catalogue again, so the
                    // row says which one and the search stops offering it.
                    if (/BAD_CATALOG_ITEM/.test(String(e && e.message))) {
                        try { st.catalog = (await RA.rpc('pr_office_catalog')) || st.catalog; } catch (e2) { /* keep the old list */ }
                    }
                }
                // Closed while it was saving: say so where the office is.
                if (!shown()) { SV.toast(st.sent ? 'No answer from the server. Look for the request in the Queue before typing it again.' : 'The request was not saved. ' + st.error); return; }
                paint();
                showError();
                return;
            }
            st.sent = null;
            SV.guardClose(panel, null);
            SV.toast(call.who ? 'Request saved in ' + call.who + '\'s name' : 'Request saved');
            if (h.onSaved) h.onSaved(result && result.request_id);
        }
    }

    RA.renderNewRequest = renderNewRequest;
    RA.officeName = officeName;   // also "Prepared by" on Materials Quotation's supplier PDF
})(typeof window !== 'undefined' ? window : globalThis);
