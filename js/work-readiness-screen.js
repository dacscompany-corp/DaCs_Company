// ════════════════════════════════════════════════════════════════════
// Requests › Scopes (Work Readiness, 0124) — the office screen.
//
// Which BOQ scopes have started, the items still to tag with a scope, and
// what was bought early. Reads and points only: it moves no money, shows no
// peso, and never changes the BOQ. Every server call goes through WR (js/work-
// readiness.js). Built on the office frame (js/split-view.js).
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const SV = root.SplitView;
    const RA = root.RequestsAdmin;
    const WR = root.WR;
    const esc = SV.esc;

    // Per session: the folder, tab, search and open item survive a re-render.
    const ui = { folder: null, tab: 'scopes', text: '', sel: null };
    let cache = null;   // the last read: { host, folders, folder, view }

    const STATE_WORD = { started: WR.WORDS.started, not_started: WR.WORDS.notStarted };
    const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

    // Every project's enabled folders (the project and its Additional Works).
    async function loadFolders() {
        const projects = (await RA.rpc('pr_office_projects')) || [];
        const per = await Promise.all(projects.filter(p => !p.completed).map(async (p) => {
            try {
                const list = (await WR.rpc('wr_office_folders', { p_project: p.folder_id })) || [];
                return list.filter(f => f.enabled && f.has_boq).map(f => ({
                    id: f.work_folder_id,
                    label: p.name + ' · ' + (f.is_main ? 'Main Contract' : f.name),
                }));
            } catch (e) { return []; }   // one project's failure never hides the others
        }));
        return per.reduce((a, b) => a.concat(b), []);
    }

    function groupTitle(g) {
        return (g.division_no ? g.division_no + ' · ' : '') + (g.label || 'Cost item');
    }

    function scopeCard(sc) {
        const started = sc.state === 'started';
        const who = (sc.teams || []).concat(sc.positions || []).join(' · ') || 'No team or position yet';
        const n = started ? sc.now : sc.hold;
        const by = started
            ? 'started by ' + (sc.changed_by_name || 'the office') + (sc.changed_via === 'phone' ? ' · from phone' : '')
            : 'not started';
        return {
            id: 's:' + sc.sub_item_id,
            title: sc.label,
            sub: who,
            // no BOQ % for this scope: just who started it (never "BOQ started by …")
            meta: sc.pct === null || sc.pct === undefined
                ? by.charAt(0).toUpperCase() + by.slice(1)
                : 'BOQ ' + Math.round(Number(sc.pct)) + '% done · ' + by,
            right: n ? n + (started ? ' can buy now' : ' on hold') : 'nothing requested',
            pill: started ? { text: WR.WORDS.started, tone: 'check' } : { text: WR.WORDS.notStarted, tone: 'gold' },
            nextLabel: started ? '' : WR.WORDS.startIt,
        };
    }

    // One scope switch a team leader made from the phone.
    function phoneRow(p) {
        const word = p.to_state === 'started' ? WR.WORDS.started : WR.WORDS.notStarted;
        return {
            id: 'p:' + p.id,
            title: p.label + ' · ' + word + ' by ' + (p.actor_name || 'a team leader') + ' · ' + RA.formatManila(p.created_at),
            sub: [p.project_name, p.work_name].filter(Boolean).join(' · '),
            meta: p.note ? '“' + p.note + '”' : '',
            pill: { text: word, tone: p.to_state === 'started' ? 'check' : 'gold' },
        };
    }

    // The newest created_at among the rows shown: what Seen marks up to, so a
    // start that arrives after the list loaded stays unseen.
    function newestAt(rows) {
        let best = null;
        for (const r of rows || []) if (r && r.created_at && (!best || new Date(r.created_at) > new Date(best))) best = r.created_at;
        return best;
    }

    function tagRow(l) {
        const c = WR.chip({ state: 'hold', why: l.why });
        return {
            id: 'l:' + l.line_id,
            title: l.description,
            sub: [l.requester_name && 'requested by ' + l.requester_name, l.team_name].filter(Boolean).join(' · '),
            right: RA.formatQty(l.still_to_buy) + ' ' + (l.unit || ''),
            pill: c ? { text: c.text, tone: c.tone } : null,
            nextLabel: 'Choose a scope',
        };
    }

    function earlyRow(e) {
        return {
            id: 'e:' + e.id,
            title: e.description,
            sub: (e.scope_label ? 'for ' + e.scope_label + ' (not started then)' : 'no scope yet') + (e.supplier ? ' · ' + e.supplier : ''),
            meta: (e.recorded_by_name || '') + (e.recorded_at ? ' · ' + RA.formatManila(e.recorded_at) : ''),
            pill: e.reason ? { text: 'Reason given', tone: 'done' } : { text: WR.WORDS.reasonMissing, tone: 'red' },
            chips: [{ text: e.via === 'phone' ? 'From the WorkMate phone' : 'From the office', tone: 'none' }],
        };
    }

    function eventHtml(ev) {
        const from = ev.from_state ? (STATE_WORD[ev.from_state] || ev.from_state) : 'New';
        const to = STATE_WORD[ev.to_state] || ev.to_state;
        return '<strong>' + esc(from + ' → ' + to) + '</strong> · ' + esc((ev.actor_name || 'The office') + ' · ' + (ev.via === 'phone' ? 'from phone' : ev.via || 'office')) +
            (ev.note ? ' — “' + esc(ev.note) + '”' : '');
    }

    async function render(host, opts) {
        if (!host.querySelector('.sv')) host.innerHTML = '<div class="sv"><div class="sv-empty">Loading…</div></div>';
        // A search or a tab between Scopes and Lines to tag redraws what was just read.
        const hit = opts && opts.cached && cache && cache.host === host ? cache : null;
        let folders;
        if (hit) folders = hit.folders;
        else try { folders = await loadFolders(); } catch (e) { RA.fail(host, e); return; }
        const base = {
            key: 'reqScopes',
            title: WR.WORDS.scopes,
            sub: 'Which BOQ scopes have started. Only their materials can be bought now; the rest are on hold until their scope starts.',
        };
        if (!folders.length) {
            SV.render(host, Object.assign(base, { search: false, tabs: [],
                off: { title: 'Work readiness is off for every project.', text: 'Turn it on in Setup › Projects.' } }));
            return;
        }
        if (!folders.some(f => f.id === ui.folder)) { ui.folder = folders[0].id; ui.sel = null; }
        const folder = ui.folder;

        let view;
        if (hit && hit.folder === folder) view = hit.view;
        else try { view = await WR.rpc('wr_scopes_view', { p_folder: folder }); } catch (e) { RA.fail(host, e); return; }
        // Switches made from a phone: null when the server cannot answer yet (group hidden).
        let phone = hit && hit.phone !== undefined ? hit.phone : undefined;
        if (phone === undefined) { try { phone = await WR.phoneStarts(); } catch (e) { phone = null; } }
        cache = { host, folders, folder, view, phone };
        const early = !!view.bought_early_allowed;
        if (ui.tab === 'early' && !early) ui.tab = 'scopes';

        let earlyRows = [];
        let earlyError = null;
        if (ui.tab === 'early') {
            try { earlyRows = (await WR.boughtEarly({ folder })) || []; } catch (e) { earlyError = e; }
        }
        if (!hit) WR.counts().then(c => { if (root.NavCounts && c) root.NavCounts.set('scopes', WR.navCount(c)); }).catch(() => {});

        const reload = (o) => { render(host, Object.assign({ refreshPanel: true }, o || {})); };
        const groupsData = view.groups || [];
        const allScopes = groupsData.reduce((a, g) => a.concat(g.scopes || []), []);
        const toTag = view.to_tag || [];
        const tiles = view.tiles || { now: 0, hold: 0, needs: 0 };

        const text = String(ui.text || '').trim().toLowerCase();
        let groups = [], onSelect;
        if (ui.tab === 'scopes') {
            groups = groupsData.map(g => {
                const scopes = (g.scopes || []);
                const started = scopes.filter(s => s.state === 'started').length;
                const left = scopes.length - started;
                const shown = scopes.filter(s => !text || s.label.toLowerCase().includes(text));
                return { title: groupTitle(g), tone: 'ink', _show: shown.length || !text,
                    meta: scopes.length ? esc(left === 0 ? 'All started' : started + ' of ' + scopes.length + ' started') +
                        (left ? ' <button type="button" class="att-btn att-btn--sm" data-wr-startall="' + esc(g.cost_item_id) + '">' + esc(WR.WORDS.startAll) + '</button>' : '') : '',
                    rows: shown.map(scopeCard), empty: scopes.length ? '' : 'This cost item has no scopes.' };
            }).filter(g => g._show);
            const phoneRows = (phone || []).filter(p => !text || String(p.label || '').toLowerCase().includes(text));
            if (phoneRows.length) {
                groups.unshift({ title: 'Started from a phone (' + phoneRows.length + ')', tone: 'ink',
                    meta: '<button type="button" class="att-btn att-btn--sm" data-wr-seen>Seen</button>',
                    rows: phoneRows.map(phoneRow) });
            }
            onSelect = (id, panel, so) => id.startsWith('p:') ? phonePanel(panel, id.slice(2), phone) : scopePanel(panel, id.slice(2), reload, groupsData, so);
        } else if (ui.tab === 'tag') {
            groups = [{ title: '', rows: toTag.filter(l => !text || l.description.toLowerCase().includes(text)).map(tagRow) }];
            onSelect = (id, panel) => tagPanel(panel, id.slice(2), toTag, reload);
        } else {
            groups = [{ title: '', rows: earlyRows.map(earlyRow), empty: earlyError ? WR.errorMessage(earlyError) : '' }];
            onSelect = (id, panel) => earlyPanel(panel, id.slice(2), earlyRows, reload);
        }

        const tabs = [{ id: 'scopes', label: 'Scopes', count: allScopes.length },
                      { id: 'tag', label: 'Lines to tag', count: toTag.length, needs: true }]
            .concat(early ? [{ id: 'early', label: WR.WORDS.boughtEarly, help: 'Owner accounts and buyers only. Never a peso amount.' }] : []);
        const seg = folders.length > 1 && folders.length <= 5
            ? { options: folders.map(f => ({ id: f.id, label: f.label })), value: folder,
                onChange: (v) => { ui.folder = v; ui.sel = null; ui.tab = 'scopes'; ui.text = ''; render(host); } }
            : null;
        const picker = folders.length > 5
            ? '<label class="req-toggle">Project <select data-wr-folder>' + folders.map(f =>
                '<option value="' + esc(f.id) + '"' + (f.id === folder ? ' selected' : '') + '>' + esc(f.label) + '</option>').join('') + '</select></label>'
            : '';

        SV.render(host, Object.assign(base, {
            seg,
            tiles: [{ n: tiles.now, label: WR.WORDS.canBuy, tone: 'green' },
                    { n: tiles.hold, label: WR.WORDS.onHold, tone: 'gold' },
                    { n: tiles.needs, label: WR.WORDS.needsScope, tone: 'red', tab: 'tag' }],
            how: { title: 'How Scopes fit', rows: [
                [WR.WORDS.canStart, 'One switch per BOQ scope. The office switches any scope.'],
                [WR.WORDS.canBuy, 'Items of a started scope, tools, and projects with work readiness off.'],
                [WR.WORDS.onHold, 'Not blocked. A buyer can still buy an item early, and says why.'],
                ['No pesos here', 'Scopes shows names, counts and BOQ % only. The BOQ is never changed.']] },
            tabs, tab: ui.tab,
            onTab: (id) => { ui.tab = id; ui.sel = null; ui.text = ''; render(host, { cached: id !== 'early' }); },
            search: ui.tab === 'early' ? false : { placeholder: ui.tab === 'tag' ? 'Search items…' : 'Search scopes…', value: ui.text,
                onInput: (v) => { ui.text = v; render(host, { cached: true }); } },
            toolbar: picker,
            onToolbar: (el) => {
                const sel = el.querySelector('[data-wr-folder]');
                if (sel) sel.addEventListener('change', () => { ui.folder = sel.value; ui.sel = null; ui.tab = 'scopes'; ui.text = ''; render(host); });
            },
            groups,
            empty: ui.tab === 'tag' ? 'Every open item has a scope.' : ui.tab === 'early' ? (earlyError ? esc(WR.errorMessage(earlyError)) : 'Nothing has been bought early.') : 'Nothing here.',
            selectedId: ui.sel,
            refreshPanel: !!(opts && opts.refreshPanel),
            onSelect: (id, panel, so) => { ui.sel = id; onSelect(id, panel, so || {}); },
            onClose: () => { ui.sel = null; },
        }));
        host.querySelectorAll('[data-wr-seen]').forEach(b => b.addEventListener('click', async (e) => {
            e.stopPropagation();
            b.disabled = true;
            try {
                await WR.markSeen(WR.newOp(), newestAt(phone));
                cache = null;
                render(host, { refreshPanel: true });
            } catch (err) { b.disabled = false; SV.toast(WR.errorMessage(err)); }
        }));
        host.querySelectorAll('[data-wr-startall]').forEach(b => b.addEventListener('click', (e) => {
            e.stopPropagation();
            const g = groupsData.find(x => x.cost_item_id === b.dataset.wrStartall);
            if (g) startAll(folder, g, reload);
        }));
    }

    // One phone start in the pop-up: facts only; Seen is the group's button.
    function phonePanel(panel, id, rows) {
        const p = (rows || []).find(x => String(x.id) === String(id));
        if (!p) return SV.error(panel, 'This record is no longer listed.');
        const started = p.to_state === 'started';
        SV.fill(panel, SV.panelHtml({
            kicker: 'Started from a phone',
            title: p.label,
            pills: [started ? { text: WR.WORDS.started, tone: 'check' } : { text: WR.WORDS.notStarted, tone: 'gold' }],
            step: '',
            sections: [SV.section('Facts', SV.facts([
                ['Project', esc([p.project_name, p.work_name].filter(Boolean).join(' · '))],
                ['Changed by', esc((p.actor_name || 'A team leader') + ', ' + RA.formatManila(p.created_at))],
                ['Note', p.note ? esc(p.note) : ''],
            ]))],
            nextLabel: 'Next',
        }));
    }

    // "Start all": asks first, then starts every scope of the cost item not started.
    function startAll(folder, g, reload) {
        const left = (g.scopes || []).filter(s => s.state !== 'started').length;
        if (!left) return;
        const op = WR.newOp();
        RA.modal({
            title: (left === 1 ? 'Start 1 scope of ' : 'Start all ' + left + ' scopes of ') + g.label + '?',
            sub: 'Their unbought items move to Can buy now. Scopes already started are left alone.',
            body: '',
            submitLabel: WR.WORDS.startAll,
            errorMessage: WR.errorMessage,
            onSubmit: () => WR.rpc('wr_start_all', { p_op: op, p_folder: folder, p_cost_item: g.cost_item_id }),
            onDone: () => { SV.toast(plural(left, 'scope', 'scopes') + ' of ' + g.label + ' started'); reload(); },
        });
    }

    async function startScope(folder, sub, label, reload) {
        const card = await WR.rpc('wr_set_scope', { p_op: WR.newOp(), p_folder: folder, p_sub_item: sub, p_started: true, p_note: '' });
        SV.toast(label + ' started · ' + plural(card ? card.now : 0, 'item', 'items') + ' can be bought now');
        reload();
    }

    // One scope in the pop-up: What to do now, Facts, its items, History.
    async function scopePanel(panel, sub, reload, groupsData, so) {
        const folder = ui.folder;
        const sid = panel.dataset.svId;
        panel.innerHTML = '<div class="sv-panel-empty">Loading…</div>';
        const group = groupsData.find(g => (g.scopes || []).some(s => s.sub_item_id === sub));
        let d;
        try { d = await WR.rpc('wr_scope_detail', { p_folder: folder, p_sub_item: sub }); }
        catch (e) { if (panel.isConnected && panel.dataset.svId === sid) SV.error(panel, WR.errorMessage(e)); return; }
        if (!panel.isConnected || panel.dataset.svId !== sid) return;   // closed or moved on while this loaded
        const c = d.card;
        if (so && so.start && c.state !== 'started') {
            try { await startScope(folder, sub, c.label, reload); }
            catch (e) { SV.error(panel, WR.errorMessage(e)); }
            return;
        }
        const started = c.state === 'started';
        const n = (d.items || []).length;
        const items = (d.items || []).map(i => ({
            t: i.description,
            s: RA.formatQty(i.still_to_buy) + ' ' + (i.unit || '') + ' still to buy',
            pills: [i.state === 'now' ? { text: WR.WORDS.canBuy, tone: 'done' } : { text: WR.WORDS.onHold, tone: 'gold' }],
        }));
        SV.fill(panel, SV.panelHtml({
            kicker: 'Scope' + (group ? ' · ' + groupTitle(group) : ''),
            title: c.label,
            pills: [started ? { text: WR.WORDS.started, tone: 'check' } : { text: WR.WORDS.notStarted, tone: 'gold' }],
            step: started
                ? SV.nextStep('Started: its ' + plural(n, 'item', 'items') + ' can be bought now.', '')
                : SV.nextStep('Start it when the crew can begin. Its ' + plural(n, 'item', 'items') + ' then move to Can buy now.',
                    '<button type="button" class="att-btn att-btn--primary" data-wr-start>' + esc(WR.WORDS.startIt) + '</button>'),
            sections: [
                SV.section('Facts', SV.facts([
                    ['State', started ? '<strong>' + esc(WR.WORDS.started) + '</strong>' : esc(WR.WORDS.notStarted)],
                    ['Changed by', c.changed_by_name ? esc(c.changed_by_name + (c.changed_at ? ', ' + RA.formatManila(c.changed_at) : '') + (c.changed_via === 'phone' ? ' · from phone' : '')) : ''],
                    ['Teams', esc((c.teams || []).join(', ') || '—')],
                    ['Positions', esc((c.positions || []).join(', ') || '—')],
                    ['BOQ done', c.pct === null || c.pct === undefined ? '' : esc(Math.round(Number(c.pct)) + '%')],
                ])),
                SV.section('Items (' + n + ')', SV.lines(items, 'Nothing requested for this scope yet.')),
                SV.history((d.history || []).map(ev => ({ when: RA.formatManila(ev.created_at), html: eventHtml(ev) })), 4),
            ],
            actions: started ? SV.lbtn('Not started yet…', 'data-wr-back', 'warn') : '',
            nextLabel: 'Next scope',
        }));
        const go = panel.querySelector('[data-wr-start]');
        if (go) go.addEventListener('click', async () => {
            go.disabled = true;
            try { await startScope(folder, sub, c.label, reload); }
            catch (e) { go.disabled = false; SV.toast(WR.errorMessage(e)); }
        });
        const back = panel.querySelector('[data-wr-back]');
        if (back) back.addEventListener('click', () => backForm(panel, folder, c, n, reload));
    }

    // Switch a started scope back to Not started, with an optional note.
    function backForm(panel, folder, c, n, reload) {
        const op = WR.newOp();
        SV.form(panel, {
            kicker: 'Scope',
            title: 'Switch ' + c.label + ' back to Not started?',
            sub: (n ? plural(n, 'unbought item', 'unbought items') + ' go on hold again. ' : '') + 'Bought items stay bought.',
            body: '<label class="att-label att-span">Note (optional)<textarea class="att-input" name="note" rows="3" maxlength="300"></textarea></label>',
            submitLabel: 'Switch back',
            warn: true,
            errorMessage: WR.errorMessage,
            onSubmit: (f) => WR.rpc('wr_set_scope', { p_op: op, p_folder: folder, p_sub_item: c.sub_item_id, p_started: false, p_note: f.note.value.trim() }),
            doneText: c.label + ' is not started · its items are on hold',
            onDone: () => reload(),
            onCancel: () => reload(),
        });
    }

    // One item that needs a scope: pick it in the pop-up.
    async function tagPanel(panel, lineId, toTag, reload) {
        const sid = panel.dataset.svId;
        const l = toTag.find(x => x.line_id === lineId);
        if (!l) return SV.error(panel, 'This item already has a scope.');
        panel.innerHTML = '<div class="sv-panel-empty">Loading…</div>';
        let options;
        try { options = (await WR.rpc('wr_line_options', { p_line: lineId })) || []; }
        catch (e) { if (panel.isConnected && panel.dataset.svId === sid) SV.error(panel, WR.errorMessage(e)); return; }
        if (!panel.isConnected || panel.dataset.svId !== sid) return;
        if (!options.length) return SV.error(panel, 'This project has no scopes in its BOQ.');
        const op = WR.newOp();
        SV.form(panel, {
            kicker: WR.WORDS.pickScope,
            title: l.description,
            sub: RA.formatQty(l.still_to_buy) + ' ' + (l.unit || '') + ' still to buy' + (l.requester_name ? ' · requested by ' + l.requester_name : '') + '. It can be bought once its scope has started.',
            body: WR.choiceHtml(options),
            submitLabel: 'Save scope',
            errorMessage: WR.errorMessage,
            onSubmit: (f) => WR.tagFromForm(f, lineId, op),
            doneText: 'Scope saved',
            onDone: () => { ui.sel = null; SV.closePop(); reload(); },
            onCancel: () => { ui.sel = null; SV.closePop(); },
        });
    }

    // One item bought early: facts and, when allowed, the missing reason.
    function earlyPanel(panel, id, rows, reload) {
        const e = rows.find(x => x.id === id);
        if (!e) return SV.error(panel, 'This record is no longer listed.');
        SV.fill(panel, SV.panelHtml({
            kicker: WR.WORDS.boughtEarly,
            title: e.description,
            pills: [e.reason ? { text: 'Reason given', tone: 'done' } : { text: WR.WORDS.reasonMissing, tone: 'red' }],
            step: !e.reason && e.can_add_reason
                ? SV.nextStep('Say why it was bought before ' + (e.scope_label ? e.scope_label + ' started' : 'it had a scope') + '.',
                    '<button type="button" class="att-btn att-btn--primary" data-wr-reason>' + esc(WR.WORDS.addReason) + '</button>')
                : '',
            sections: [SV.section('Facts', SV.facts([
                ['For scope', esc(e.scope_label || 'No scope yet')],
                ['Supplier', esc(e.supplier || '')],
                ['Bought', e.purchase_date ? esc(RA.formatDay(e.purchase_date)) : ''],
                ['Recorded by', esc((e.recorded_by_name || '') + (e.recorded_at ? ', ' + RA.formatManila(e.recorded_at) : ''))],
                ['From', esc(e.via === 'phone' ? 'The WorkMate phone' : 'The office')],
                ['Reason', e.reason ? esc(e.reason + (e.reason_by_name ? ' — ' + e.reason_by_name : '')) : ''],
            ]))],
            nextLabel: 'Next',
        }));
        const b = panel.querySelector('[data-wr-reason]');
        if (b) b.addEventListener('click', async () => {
            if (await WR.addReason(e.id, e.scope_label)) { SV.toast('Reason saved'); reload(); }
        });
    }

    root.initWorkReadinessScreen = function (host) { return render(host); };
    root.WorkReadinessScreen = { render };
})(typeof window !== 'undefined' ? window : globalThis);
