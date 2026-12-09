// ════════════════════════════════════════════════════════════════════
// Work Readiness (0124) — turning it on, per project: the switch in
// Requests › Setup › Projects and the 4-step setup (scopes, who does each
// scope, already started, preview → Turn on). Extends window.WR; the only
// calls it makes are the wr_* setup functions through WR.rpc. No money.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';
    const WR = root.WR;
    if (!WR) return;

    // ── The setup object (pure) ─────────────────────────────────────
    // state = { teams: {subId: [teamId]}, positions: {subId: [text]},
    //           links: {contractId: {workName: subId}}, started: {subId: true} }
    // → exactly { assign, contracts, started }, the three keys the server reads.
    function buildSetup(state) {
        const st = state || {};
        const assign = [];
        Object.keys(st.teams || {}).forEach(sub => (st.teams[sub] || []).forEach(t => assign.push({ sub_item_id: sub, team_id: t })));
        Object.keys(st.positions || {}).forEach(sub => (st.positions[sub] || []).forEach(p => assign.push({ sub_item_id: sub, position: p })));
        const contracts = [];
        Object.keys(st.links || {}).forEach(cid => Object.keys(st.links[cid] || {}).forEach(w => {
            if (st.links[cid][w]) contracts.push({ labor_contract_id: cid, work_name: w, sub_item_id: st.links[cid][w] });
        }));
        const started = Object.keys(st.started || {}).filter(k => st.started[k]);
        return { assign, contracts, started };
    }

    // The starting state from wr_setup's answer.
    function stateFrom(data) {
        const st = { teams: {}, positions: {}, links: {}, started: {} };
        ((data && data.scopes) || []).forEach(s => {
            if ((s.teams || []).length) st.teams[s.sub_item_id] = s.teams.slice();
            if ((s.positions || []).length) st.positions[s.sub_item_id] = s.positions.slice();
            if (s.started) st.started[s.sub_item_id] = true;
        });
        ((data && data.contracts) || []).forEach(c => {
            (c.links || []).forEach(l => {
                if (!st.links[c.id]) st.links[c.id] = {};
                st.links[c.id][l.work_name || ''] = l.sub_item_id;
            });
        });
        return st;
    }

    // The rows a contract offers: one per named work, or one for a single job.
    function contractRows(c) {
        const works = (c.works || []).map(w => String(w)).filter(Boolean);
        return works.length ? works : [''];
    }

    const previewLine = (c) => c.now + ' can be bought now · ' + c.hold + ' will be on hold · ' + c.needs + ' need a scope';

    function toggle(list, v) {
        const a = (list || []).slice(), i = a.indexOf(v);
        if (i >= 0) a.splice(i, 1); else a.push(v);
        return a;
    }

    // The 4 setup steps for one project, drawn in a pop-up panel. Setup › Projects
    // and the Scopes page both open it. f: a wr_office_folders row
    // { work_folder_id, name, is_main, enabled, has_boq }; ctx: { panel, onChange }
    // — onChange runs after Turn on / Save setup / Cancel; ctx.onError(e), when given,
    // gets a failed read instead of an alert.
    async function openSetupPage(f, ctx) {
        const c = ctx || {};
        let data;
        // c.onError (the Scopes page): show the failure where the setup would be; else an alert, as always.
        try { data = await WR.rpc('wr_setup', { p_folder: f.work_folder_id }); }
        catch (e) { if (c.onError) c.onError(e); else root.alert(WR.errorMessage(e)); return; }
        if (!data) { if (c.onError) c.onError(null); return; }
        runSetup(f, data, c);
    }

    function runSetup(f, data, c) {
        const SV = root.SplitView, esc = SV.esc;
        const st = stateFrom(data);
        const sv = { step: 1, preview: null, previewBody: null, op: null, opKey: null, err: '', busy: false };
        const wasOn = !!data.enabled;
        const groups = [];
        (data.scopes || []).forEach(s => {
            let g = groups.find(x => x.key === s.cost_item_id);
            if (!g) { g = { key: s.cost_item_id, n: groups.length + 1, name: s.cost_label || 'Cost item', scopes: [] }; groups.push(g); }
            g.scopes.push(s);
        });
        const names = ['Scopes from the BOQ', 'Who does each scope', 'Already started', 'Preview'];
        const panel = c.panel;
        // The video's setup frame (1 Dec 2026): the project in the head, a step bar, cards per cost item.
        const body = SV.page(panel, { kicker: 'Setup · Owner accounts', title: c.label || f.name, wide: true, keep: true });
        // Clear order (owner, 1 Dec 2026): cost items numbered 1, 2…, scopes 1.1, 1.2… in BOQ order; a scope's
        // requested items in bold, none as a light dash; one summary line; a nameless scope says so.
        const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
        const idx = {};
        groups.forEach(g => g.scopes.forEach((x, i) => { idx[x.sub_item_id] = g.n + '.' + (i + 1); }));
        const nameHtml = (x) => '<span class="wrs-setup-idx">' + esc(idx[x.sub_item_id] || '') + '</span>' +
            (String(x.label || '').trim() ? esc(x.label) : '<span class="wrs-setup-noname">(no name in the BOQ)</span>');
        const countHtml = (n) => Number(n) > 0
            ? '<strong class="wrs-setup-n is-some">' + esc(plural(Number(n), 'item', 'items')) + '</strong>'
            : '<span class="wrs-setup-n is-none" title="No items requested yet">–</span>';
        const totalItems = (data.scopes || []).reduce((a, x) => a + (Number(x.open_items) || 0), 0);
        const summary = '<p class="wrs-setup-sum">' + esc(plural(groups.length, 'cost item', 'cost items') + ' · ' +
            plural((data.scopes || []).length, 'scope', 'scopes') + ' · ' +
            (totalItems ? plural(totalItems, 'item', 'items') + ' requested' : 'nothing requested yet')) + '</p>';
        const cards = (row) => '<div class="wrs-setup-grid">' + groups.map(g => '<div class="wrs-setup-card"><div class="wrs-setup-card-title">' +
            '<span class="wrs-setup-num">' + g.n + '</span>' + esc(g.name) + '</div>' +
            g.scopes.map(row).join('') + '</div>').join('') + '</div>';
        const stepHead = (title, sub) => '<h3 class="wrs-setup-title">' + esc(title) + '</h3>' + (sub ? '<p class="wrs-setup-sub">' + esc(sub) + '</p>' : '');

        const chip = (on, attrs, text) => '<button type="button" class="wr-chip' + (on ? ' is-on' : '') + '" aria-pressed="' + on + '" ' + attrs + '>' + esc(text) + '</button> ';
        const scopeOpt = (sel) => '<option value="">— not linked —</option>' + (data.scopes || []).map(s =>
            '<option value="' + esc(s.sub_item_id) + '"' + (sel === s.sub_item_id ? ' selected' : '') + '>' + esc(s.label) + '</option>').join('');

        function stepHtml() {
            if (sv.step === 1) {
                return stepHead('The scopes, from the BOQ', 'In BOQ order. Read only: nothing here changes the BOQ.') + summary +
                    cards(s => '<div class="wrs-setup-line"><span class="wrs-setup-name">' + nameHtml(s) + '</span>' + countHtml(s.open_items) + '</div>');
            }
            if (sv.step === 2) {
                const scopeRows = (data.scopes || []).map(s =>
                    '<div class="wr-row wrs-setup-who"><div class="wrs-setup-who-name"><strong>' + nameHtml(s) + '</strong>' + countHtml(s.open_items) + '</div>' +
                    '<div class="wrs-setup-who-chips"><div class="req-muted">Teams</div>' +
                    ((data.teams || []).length ? data.teams.map(t => chip((st.teams[s.sub_item_id] || []).includes(t.id), 'data-wr-team="' + esc(s.sub_item_id) + '" data-id="' + esc(t.id) + '"', t.name)).join('') : '<span class="req-muted">No teams yet (Setup › Teams).</span>') +
                    '<div class="req-muted">Positions</div>' +
                    ((data.positions || []).length ? data.positions.map(p => chip((st.positions[s.sub_item_id] || []).includes(p), 'data-wr-pos="' + esc(s.sub_item_id) + '" data-id="' + esc(p) + '"', p)).join('') : '<span class="req-muted">No positions on record.</span>') +
                    '</div></div>').join('');
                const cons = (data.contracts || []).map(k => contractRows(k).map(w =>
                    '<div class="wr-row' + (k.ended ? ' req-muted' : '') + '"><strong>' + esc(k.worker_name) + '</strong> <span class="req-muted">' +
                    (w ? 'Contract: ' + esc(w) : 'Single job' + (k.scope ? ': ' + esc(k.scope) : '')) + (k.ended ? ' · Ended' : '') + '</span>' +
                    (k.ended ? '' : '<label class="att-label">Scope<select class="att-input" data-wr-link="' + esc(k.id) + '" data-wname="' + esc(w) + '">' +
                        scopeOpt((st.links[k.id] || {})[w]) + '</select></label>') + '</div>').join('')).join('');
                return stepHead('Who does each scope', 'Pick the teams (Setup › Teams) and positions that do each scope. New request lines get their scope from the requester\'s linked contract first, then the request\'s team, then the position.') +
                    '<div class="wrs-setup-who-list">' + scopeRows + '</div>' +
                    SV.section('Linked labor contracts on this project', cons || '<p class="req-muted">No labor contract on this project is linked to a worker yet.</p>');
            }
            if (sv.step === 3) {
                // A scope the server already has as Started stays ticked: the setup never
                // switches one back (that is done on the Scopes screen, with a note).
                return stepHead('Which scopes already started?', 'Tick the scopes under way today. Their items can be bought as soon as you turn this on.') + summary +
                    cards(s => '<label class="wrs-setup-line wrs-setup-tick"><span class="wrs-setup-name"><input type="checkbox" data-wr-start="' + esc(s.sub_item_id) + '"' + (st.started[s.sub_item_id] ? ' checked' : '') + (s.started ? ' disabled' : '') + '> ' + nameHtml(s) + '</span>' +
                        countHtml(s.open_items) +
                        (s.started ? '<span class="wrs-setup-locked">Started. Switch it back on the Scopes screen.</span>' : '') + '</label>');
            }
            const pv = sv.preview;
            const tile = (n, label, tone) => '<div class="wrs-setup-tile"><div class="wrs-setup-tile-n sv-tone-' + tone + '">' + esc(n) + '</div><div class="wrs-setup-tile-l">' + esc(label) + '</div></div>';
            return stepHead('Preview', 'What the Shopping list shows the moment you press ' + (wasOn ? 'Save setup' : 'Turn on') + '. Nothing is saved yet.') +
                (pv ? '<div class="wrs-setup-tiles">' + tile(pv.now, 'can be bought now', 'green') + tile(pv.hold, 'will be on hold', 'gold') + tile(pv.needs, 'need a scope', 'red') + '</div>'
                    : '<p class="req-muted">' + (sv.err ? '' : 'Counting…') + '</p>');
        }

        function draw() {
            body.innerHTML = '<ol class="wrs-steps">' + names.map((n, i) => '<li class="' + (sv.step > i + 1 ? 'is-done' : sv.step === i + 1 ? 'is-on' : '') + '"' + (sv.step === i + 1 ? ' aria-current="step"' : '') + '>' +
                    '<span class="wrs-step-n">' + (sv.step > i + 1 ? '✓' : (i + 1)) + '</span>' + esc(n) + '</li>').join('') + '</ol>' +
                stepHtml() +
                (sv.err ? '<div class="att-err att-err--general">' + esc(sv.err) + '</div>' : '') +
                '<div class="wrs-setup-foot"><button type="button" class="att-btn" data-wr-cancel>Cancel</button><div class="wrs-setup-foot-right">' +
                (sv.step > 1 ? '<button type="button" class="att-btn" data-wr-back>Back</button>' : '') +
                (sv.step < 4 ? '<button type="button" class="att-btn att-btn--primary" data-wr-next>Next</button>'
                    : '<button type="button" class="att-btn att-btn--primary" data-wr-apply' + ((!sv.preview || sv.busy) ? ' disabled' : '') + '>' + (wasOn ? 'Save setup' : 'Turn on') + '</button>') + '</div></div>';
        }

        async function loadPreview() {
            sv.preview = null; sv.err = ''; sv.previewBody = buildSetup(st);
            draw();
            const sent = sv.previewBody;
            try {
                const pv = await WR.rpc('wr_setup_preview', { p_folder: f.work_folder_id, p_setup: sent });
                if (sv.step !== 4 || sv.previewBody !== sent) return;
                sv.preview = pv || { now: 0, hold: 0, needs: 0 };
            } catch (e) { sv.err = WR.errorMessage(e); }
            draw();
        }

        async function apply() {
            // Exactly what the preview counted, never a rebuild.
            const sent = sv.previewBody, key = JSON.stringify(sent);
            if (sv.opKey !== key) { sv.op = WR.newOp(); sv.opKey = key; }
            sv.busy = true; sv.err = ''; draw();
            try {
                await WR.rpc('wr_turn_on', { p_op: sv.op, p_folder: f.work_folder_id, p_setup: sent });
            } catch (e) { sv.busy = false; sv.err = WR.errorMessage(e); draw(); return; }
            if (SV.toast) SV.toast(wasOn ? 'Setup saved' : 'Work readiness is on for ' + f.name);
            if (c.onChange) c.onChange();
        }

        body.addEventListener('change', e => {
            const t = e.target;
            if (t.dataset.wrStart) { if (t.checked) st.started[t.dataset.wrStart] = true; else delete st.started[t.dataset.wrStart]; }
            else if (t.dataset.wrLink) {
                const id = t.dataset.wrLink, w = t.dataset.wname || '';
                if (!st.links[id]) st.links[id] = {};
                if (t.value) st.links[id][w] = t.value; else delete st.links[id][w];
            }
        });
        body.addEventListener('click', e => {
            const b = e.target.closest('button');
            if (!b || !body.contains(b)) return;
            if (b.dataset.wrTeam) { st.teams[b.dataset.wrTeam] = toggle(st.teams[b.dataset.wrTeam], b.dataset.id); draw(); }
            else if (b.dataset.wrPos) { st.positions[b.dataset.wrPos] = toggle(st.positions[b.dataset.wrPos], b.dataset.id); draw(); }
            else if (b.hasAttribute('data-wr-next')) { sv.step++; if (sv.step === 4) loadPreview(); else draw(); }
            else if (b.hasAttribute('data-wr-back')) { sv.step--; sv.preview = null; sv.err = ''; draw(); }
            else if (b.hasAttribute('data-wr-cancel')) { if (c.onChange) c.onChange(); }
            else if (b.hasAttribute('data-wr-apply')) { if (sv.preview && !sv.busy) apply(); }
        });
        draw();
    }

    // ── The section in the project pop-up (browser) ─────────────────
    // ctx: { panel, onChange } — the pop-up's panel (the setup page replaces
    // it) and what to call once something changed or the setup is closed.
    function setupSection(project, ctx) {
        const SV = root.SplitView, esc = SV.esc, c = ctx || {};
        const owner = root.currentUserRole === 'owner';
        const folderId = project.folder_id;
        const hostId = 'wrSetup-' + String(folderId).replace(/[^a-z0-9-]/gi, '');
        let rows = [];
        let busy = false;

        function rowHtml(f) {
            const noBoq = !f.has_boq;
            const label = f.is_main ? 'Work readiness' : 'Work readiness · ' + f.name;
            const text = noBoq ? 'No BOQ saved: nothing can be on hold, so it stays off.'
                : f.enabled ? 'On: items are on hold until their scope starts (Requests › Scopes). ' + previewLine(f)
                : 'Off: everything requested can be bought, like today.';
            const state = noBoq ? 'No BOQ saved' : f.enabled ? 'On' : 'Off';
            return '<div class="req-pswitch"><div><strong>' + esc(label) + '</strong> <span class="req-th-hint">BOQ scopes</span>' +
                '<div class="req-muted">' + esc(text) + (owner ? '' : ' Owner accounts turn it on or off.') + '</div>' +
                (owner && f.enabled ? '<button type="button" class="att-link" data-wr-edit="' + esc(f.work_folder_id) + '">Edit setup</button>' : '') +
                '</div>' +
                '<button class="att-switch" type="button" role="switch" aria-checked="' + (f.enabled ? 'true' : 'false') + '"' +
                ' data-wr-switch="' + esc(f.work_folder_id) + '"' + ((noBoq || !owner) ? ' disabled' : '') +
                ' aria-label="Work readiness: ' + esc(f.name) + '"><span class="att-switch-track"></span><span>' + esc(state) + '</span></button></div>';
        }

        function draw() {
            const host = root.document.getElementById(hostId);
            if (host) host.innerHTML = rows.map(rowHtml).join('');
        }

        async function load() {
            try { rows = (await WR.rpc('wr_office_folders', { p_project: folderId })) || []; }
            catch (e) {
                const host = root.document.getElementById(hostId);
                if (!host) return;
                if (WR.serverMissing(e)) {
                    // The server has no Work readiness yet (0124 not applied): no section, no error text.
                    host.innerHTML = '';
                    const slot = host.parentElement;
                    if (slot && slot.classList && slot.classList.contains('req-pswitches') && slot.children.length === 1) slot.hidden = true;
                    else host.hidden = true;
                    return;
                }
                host.innerHTML = '<div class="req-muted">' + esc(WR.errorMessage(e)) + '</div>';
                return;
            }
            draw();
        }

        async function turnOff(f) {
            const RA = root.RequestsAdmin, op = WR.newOp();
            RA.modal({
                title: 'Turn off Work readiness',
                body: '<p class="att-span">' + esc('Turn off Work readiness for ' + f.name + '? Everything can be bought again; switches and tags are kept.') + '</p>',
                submitLabel: 'Turn off', warn: true,
                errorMessage: WR.errorMessage,
                onSubmit: () => WR.rpc('wr_turn_off', { p_op: op, p_folder: f.work_folder_id }),
                onDone: () => { if (c.onChange) c.onChange(); },
            });
        }

        async function openSetup(f) {
            busy = true;
            try { await openSetupPage(f, Object.assign({}, c, { label: project.name + ' · ' + (f.is_main ? 'Main Contract' : f.name) })); }
            finally { busy = false; }
        }

        function onClick(el) {
            const sw = el && el.closest && el.closest('[data-wr-switch]');
            const ed = el && el.closest && el.closest('[data-wr-edit]');
            const hit = sw || ed;
            if (!hit || !owner || hit.disabled || busy) return false;
            const id = hit.dataset.wrSwitch || hit.dataset.wrEdit;
            const f = rows.find(r => r.work_folder_id === id);
            if (!f) return false;
            if (sw && f.enabled) turnOff(f); else openSetup(f);
            return true;
        }

        return { html: '<div id="' + hostId + '"><div class="req-muted">Loading Work readiness…</div></div>', mount: load, onClick };
    }

    WR.buildSetup = buildSetup;
    WR.setupSection = setupSection;
    WR.openSetupPage = openSetupPage;
})(typeof window !== 'undefined' ? window : globalThis);
