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
    // busy: the scopes whose switch is waiting for the server (one call each).
    const ui = { folder: null, tab: 'scopes', text: '', sel: null, busy: {}, picking: {}, shop: 'now' };
    let cache = null;   // the last read: { host, folders, folder, view, phone, counts, early }

    const STATE_WORD = { started: WR.WORDS.started, not_started: WR.WORDS.notStarted };
    const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    const KEY = 'reqScopes';
    // Full reads are numbered: only the newest one draws, so an older answer that
    // lands late never covers a newer one (a quick second switch).
    let readSeq = 0;
    // A switch that answered keeps ui.busy[sub] = 'reload' until the next full read draws.
    function clearReloaded() { Object.keys(ui.busy).forEach(k => { if (ui.busy[k] === 'reload') delete ui.busy[k]; }); }

    // Every open project's folders (the project and its Additional Works), on or off.
    async function loadFolders() {
        const projects = (await RA.rpc('pr_office_projects')) || [];
        const per = await Promise.all(projects.filter(p => !p.completed).map(async (p) => {
            try {
                const list = (await WR.rpc('wr_office_folders', { p_project: p.folder_id })) || [];
                return list.map(f => ({
                    id: f.work_folder_id,
                    label: p.name + ' · ' + (f.is_main ? 'Main Contract' : f.name),
                    enabled: !!f.enabled, has_boq: !!f.has_boq, row: f, project: p.folder_id,
                }));
            } catch (e) { return []; }   // one project's failure never hides the others
        }));
        return per.reduce((a, b) => a.concat(b), []);
    }

    // The toast after a scope starts (the row's switch and the pop-up's Start it).
    const startedToast = (label, n) => label + ' started · ' + plural(Number(n || 0), 'item', 'items') + ' can be bought now';

    // One scope switch a team leader made from the phone, as a pop-up line.
    function phoneLine(p) {
        const word = p.to_state === 'started' ? WR.WORDS.started : WR.WORDS.notStarted;
        return {
            t: p.label + ' · ' + word + ' by ' + (p.actor_name || 'a team leader') + ' · ' + RA.formatManila(p.created_at),
            s: [p.project_name, p.work_name].filter(Boolean).join(' · ') + (p.note ? ' — “' + p.note + '”' : ''),
            pills: [{ text: word, tone: p.to_state === 'started' ? 'check' : 'gold' }],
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
        // A search, a tab or a failed switch redraws what was just read.
        const hit = opts && opts.cached && cache && cache.host === host ? cache : null;
        const seq = hit ? readSeq : ++readSeq;
        const stale = () => !hit && seq !== readSeq;
        const failed = (e) => { if (stale()) return; clearReloaded(); RA.fail(host, e); };
        let folders;
        if (hit) folders = hit.folders;
        else try { folders = await loadFolders(); } catch (e) { failed(e); return; }
        const base = {
            key: KEY,
            title: WR.WORDS.scopes,
            sub: 'Which BOQ scopes have started. Only their materials can be bought now; the rest are on hold until their scope starts.',
        };
        if (stale()) return;
        if (!folders.length) {
            SV.render(host, Object.assign(base, { search: false, tabs: [], off: { title: 'No open projects.' } }));
            return;
        }
        // The project chosen this session, else the first one that is on, else the first.
        if (!folders.some(f => f.id === ui.folder)) { ui.folder = (folders.find(f => f.enabled && f.has_boq) || folders[0]).id; ui.sel = null; }
        const folder = ui.folder;
        const folderRow = folders.find(f => f.id === folder);
        const owner = root.currentUserRole === 'owner';
        const isOn = folderRow.enabled && folderRow.has_boq;
        // Switches made from a phone: null when the server cannot answer yet (button hidden).
        // The reads that don't depend on each other run together (a switch's reload is quicker).
        const readCounts = hit && hit.counts !== undefined ? null : WR.counts().then(c => {
            if (root.NavCounts && c) root.NavCounts.set('scopes', WR.navCount(c));
            return c;
        }, () => null);
        const [phone, counts] = await Promise.all([
            hit && hit.phone !== undefined ? hit.phone : Promise.resolve().then(() => WR.phoneStarts()).catch(() => null),
            readCounts || hit.counts]);
        const pick = (v) => { ui.folder = v; ui.sel = null; ui.tab = 'scopes'; ui.text = ''; render(host); };
        const seg = folders.length > 1 && folders.length <= 5
            ? { options: folders.map(f => ({ id: f.id, label: f.label })), value: folder, onChange: pick } : null;
        const unseen = counts && Number(counts.phone_unseen) > 0 ? Number(counts.phone_unseen) : 0;
        // The head: the project picker (more than 5), Recently started, and Setup (owner accounts, a project that is on).
        const headHtml = (folders.length > 5
                ? '<label class="req-toggle">Project <select data-wr-folder>' + folders.map(f =>
                    '<option value="' + esc(f.id) + '"' + (f.id === folder ? ' selected' : '') + '>' + esc(f.label) + '</option>').join('') + '</select></label>'
                : '') +
            (phone === null ? '' :
                '<button type="button" class="att-btn wrs-head-btn" data-wr-recent><i data-lucide="bell"></i>Recently started' +
                (unseen ? '<span class="sv-tab-n is-needs">' + esc(unseen) + '</span>' : '') + '</button>') +
            (owner && isOn ? '<button type="button" class="att-btn wrs-head-btn" data-wr-setup><i data-lucide="settings-2"></i>Setup</button>' : '');
        const wireHead = () => {
            host.querySelectorAll('[data-wr-recent]').forEach(b => b.addEventListener('click', (e) => { if (e && e.stopPropagation) e.stopPropagation(); SV.open(KEY, 'recent'); }));
            host.querySelectorAll('[data-wr-setup]').forEach(b => b.addEventListener('click', (e) => { if (e && e.stopPropagation) e.stopPropagation(); SV.open(KEY, 'setup'); }));
            host.querySelectorAll('[data-wr-folder]').forEach(sel => sel.addEventListener('change', () => pick(sel.value)));
        };
        const setupHere = (panel) => {
            panel.innerHTML = '<div class="sv-panel-empty">Loading…</div>';
            return WR.openSetupPage(folderRow.row || { work_folder_id: folder, name: folderRow.label, enabled: folderRow.enabled, has_boq: folderRow.has_boq },
                { panel, label: folderRow.label, onChange: () => { SV.closePop(); cache = null; ui.sel = null; render(host); },
                  onError: (e) => SV.error(panel, e ? WR.errorMessage(e) : WR.ERRORS.NOT_FOUND) });
        };

        if (!isOn) {
            // A project that is off: say so; an owner can turn it on right here.
            const off = !folderRow.has_boq
                ? { title: 'This project has no BOQ yet, so Work readiness can\'t be set up.' }
                : owner ? { title: 'Work readiness is off for this project.', button: { label: 'Turn it on', onClick: () => SV.open(KEY, 'setup') } }
                : { title: 'Work readiness is off for this project.', text: 'An owner can turn it on in Setup › Projects.' };
            if (stale()) return;
            cache = { host, folders, folder, view: null, phone, counts, early: undefined };
            SV.render(host, Object.assign(base, { kicker: folderRow.label, headHtml: '<span class="wrs-off-chip">Work readiness: Off</span>' + headHtml, seg, search: false, tabs: [], off,
                groups: [], selectedId: ui.sel,
                onSelect: (id, panel) => { ui.sel = id; if (id === 'setup') setupHere(panel); else if (id === 'recent') recentPanel(panel, phone, () => { cache = null; render(host); }); },
                onClose: () => { ui.sel = null; } }));
            if (!hit) clearReloaded();
            wireHead();
            return;
        }

        // May this account buy? Then the Shopping list tab (prices stay in Record purchase).
        const PA = root.PurchasingAdmin;
        const readMe = hit && hit.me !== undefined ? Promise.resolve(hit.me)
            : (PA && PA.me ? Promise.resolve().then(() => PA.me()).catch(() => null) : Promise.resolve(null));
        let view;
        if (hit && hit.folder === folder && hit.view) view = hit.view;
        else try { view = await WR.rpc('wr_scopes_view', { p_folder: folder }); } catch (e) { failed(e); return; }
        const me = await readMe;
        const earlyOk = !!view.bought_early_allowed;
        if (ui.tab === 'early' && !earlyOk) ui.tab = 'scopes';
        const canBuy = !!(me && me.canBuy);
        if (ui.tab === 'shop' && !canBuy) ui.tab = 'scopes';
        // Items bought early, per scope (owner accounts and buyers): one read.
        // undefined = not read yet (read on the Scopes tab); null = the read failed.
        let early = hit && hit.folder === folder ? hit.early : undefined;
        let shop = hit && hit.folder === folder ? hit.shop : undefined;
        let shopError = null;
        await Promise.all([
            early === undefined && earlyOk && ui.tab === 'scopes'
                ? WR.boughtEarly({ folder }).then(r => { early = r || []; }, () => { early = null; }) : null,
            // The server filters by the request's project: ask for the project, keep this folder's lines
            // (Main Contract and each Additional Works are folders of one project).
            ui.tab === 'shop' && shop === undefined
                ? RA.rpc('pur_shopping_list', { p_batch: null, p_folder: folderRow.project || folder, p_scope: 'open' })
                    .then(r => { shop = (r || []).filter(l => l.work_id === folder); }, (e) => { shop = undefined; shopError = e; }) : null]);
        if (stale()) return;
        cache = { host, folders, folder, view, phone, counts, early, me, shop };

        let earlyRows = [];
        let earlyError = null;
        if (ui.tab === 'early') {
            try { earlyRows = (await WR.boughtEarly({ folder })) || []; } catch (e) { earlyError = e; }
        }

        if (stale()) return;
        const reload = (o) => { cache = null; render(host, Object.assign({ refreshPanel: true }, o || {})); };
        const redraw = () => render(host, { cached: true });
        const groupsData = view.groups || [];
        const allScopes = groupsData.reduce((a, g) => a.concat(g.scopes || []), []);
        const toTag = view.to_tag || [];
        const tiles = view.tiles || { now: 0, hold: 0, needs: 0 };
        const hints = WR.page.TILE_HINTS;

        const text = String(ui.text || '').trim().toLowerCase();
        let groups = [], onSelect, custom = null;
        if (ui.tab === 'scopes') {
            // The video's layout: one table per cost item, a switch per scope.
            const shown = groupsData.map(g => ({ g, scopes: (g.scopes || []).filter(s => !text || s.label.toLowerCase().includes(text)) }))
                .filter(x => x.scopes.length || !text);
            const earlyBy = early ? WR.page.earlyCounts(early) : {};
            // The frame still gets every row's id, in table order: the open item and Next keep working.
            groups = [{ title: '', rows: shown.reduce((a, x) => a.concat(x.scopes.map(s => ({ id: 's:' + s.sub_item_id, title: s.label }))), []) }];
            custom = (el) => {
                el.innerHTML = shown.length
                    ? shown.map(x => WR.page.costItemHtml(x.g, x.scopes.map(s => WR.page.scopeRowHtml(s,
                        { earlyCount: earlyBy[s.label] || 0, busy: !!ui.busy[s.sub_item_id] })).join(''))).join('')
                    : '<div class="sv-empty"><div>' + esc(text ? 'No scope matches the search.' : 'This project has no scopes in its BOQ.') + '</div></div>';
                el.addEventListener('click', (e) => onScopesClick(e, { folder, groupsData, allScopes, reload, redraw }));
            };
            onSelect = (id, panel, so) => scopePanel(panel, id.slice(2), reload, groupsData, so);
        } else if (ui.tab === 'shop') {
            // The video's simple list: Can buy now · On hold · All, one list, and Record purchase per line.
            const all = WR.page.shopOrder((shop || []).filter(l => !text || String(l.description || '').toLowerCase().includes(text)));
            const n = WR.page.shopCounts(all);
            const mode = ui.shop || 'now';
            const rows = mode === 'all' ? all : WR.filterLines(all, mode);
            groups = [{ title: '', rows: rows.reduce((a, l) => a.concat([{ id: 'rec:' + l.line_id, title: l.description }, { id: 'l:' + l.line_id, title: l.description }]), []) }];
            custom = (el) => {
                const segBtn = (id, label) => '<button type="button" class="sv-seg-btn' + (mode === id ? ' is-on' : '') + '" aria-pressed="' + (mode === id) + '" data-wr-shopseg="' + id + '">' + esc(label) + '</button>';
                el.innerHTML = shopError ? '<div class="sv-empty"><div>' + esc(WR.errorMessage(shopError)) + '</div></div>' :
                    '<div class="wrs-shopbar"><div class="sv-seg" role="group">' +
                        segBtn('now', WR.WORDS.canBuy + ' (' + n.now + ')') + segBtn('hold', WR.WORDS.onHold + ' (' + n.hold + ')') + segBtn('all', 'All, one list (' + n.all + ')') +
                    '</div><span class="req-muted">Items of started scopes, plus tools. Tools never wait.</span></div>' +
                    (rows.length ? rows.map(WR.page.shopRowHtml).join('') : '<div class="sv-empty"><div>Nothing here.</div></div>');
                el.addEventListener('click', (e) => onShopClick(e, redraw));
            };
            onSelect = (id, panel) => {
                if (!id.startsWith('rec:')) return tagPanel(panel, id.slice(2), shop || [], reload);
                if (ui.recordShown === id) return;   // already open: what was typed stays
                ui.recordShown = id;
                return recordHere(panel, (shop || []).find(l => l.line_id === id.slice(4)), me, host);
            };
        } else if (ui.tab === 'tag') {
            // The video's cards: why each line has no scope, and one button per scope that fits.
            const lines = toTag.filter(l => !text || l.description.toLowerCase().includes(text));
            groups = [{ title: '', rows: lines.map(tagRow) }];
            custom = (el) => {
                el.innerHTML = lines.length ? lines.map(WR.page.tagCardHtml).join('')
                    : '<div class="sv-empty"><div>' + esc(text ? 'No item matches the search.' : 'Every open item has a scope.') + '</div></div>';
                el.addEventListener('click', (e) => onTagClick(e, el, reload));
            };
            onSelect = (id, panel) => tagPanel(panel, id.slice(2), toTag, reload);
        } else {
            groups = [{ title: '', rows: earlyRows.map(earlyRow), empty: earlyError ? WR.errorMessage(earlyError) : '' }];
            onSelect = (id, panel) => earlyPanel(panel, id.slice(2), earlyRows, reload);
        }

        const tabs = [{ id: 'scopes', label: 'Scopes', count: allScopes.length }]
            .concat(canBuy ? [{ id: 'shop', label: 'Shopping list' }] : [])
            .concat([
                      { id: 'tag', label: 'Lines to tag', count: toTag.length, needs: true }])
            .concat(earlyOk ? [{ id: 'early', label: WR.WORDS.boughtEarly, help: 'Owner accounts and buyers only. Never a peso amount.',
                count: ui.tab === 'early' ? (earlyError ? undefined : earlyRows.length) : (Array.isArray(early) ? early.length : undefined) }] : []);
        if (!hit) clearReloaded();
        SV.render(host, Object.assign(base, {
            kicker: folderRow.label,
            live: 'Work readiness: On',
            headHtml,
            seg,
            tiles: [{ n: tiles.now, label: WR.WORDS.canBuy, tone: 'green', hint: hints.now },
                    { n: tiles.hold, label: WR.WORDS.onHold, tone: 'gold', hint: hints.hold },
                    { n: tiles.needs, label: WR.WORDS.needsScope, tone: 'red', tab: 'tag', hint: hints.needs }],
            how: { title: 'How Scopes fit', rows: [
                [WR.WORDS.canStart, 'One switch per BOQ scope. The office switches any scope.'],
                [WR.WORDS.canBuy, 'Items of a started scope, tools, and projects with work readiness off.'],
                [WR.WORDS.onHold, 'Not blocked. A buyer can still buy an item early, and says why.'],
                ['No pesos here', 'Scopes shows names, counts and BOQ % only. The BOQ is never changed.']] },
            tabs, tab: ui.tab,
            onTab: (id) => { ui.tab = id; ui.sel = null; ui.text = ''; if (id === 'shop') ui.shop = 'now'; render(host, { cached: id !== 'early' }); },
            search: ui.tab === 'early' ? false : { placeholder: ui.tab === 'scopes' ? 'Search scopes…' : 'Search items…', value: ui.text,
                onInput: (v) => { ui.text = v; render(host, { cached: true }); } },
            custom: !!custom,
            onCustom: custom || undefined,
            groups,
            empty: ui.tab === 'tag' ? 'Every open item has a scope.' : ui.tab === 'early' ? (earlyError ? esc(WR.errorMessage(earlyError)) : 'Nothing has been bought early.') : 'Nothing here.',
            selectedId: ui.sel,
            refreshPanel: !!(opts && opts.refreshPanel),
            onSelect: (id, panel, so) => {
                ui.sel = id;
                if (id === 'setup') return setupHere(panel);
                if (id === 'recent') return recentPanel(panel, phone, reload);
                onSelect(id, panel, so || {});
            },
            onClose: () => { ui.sel = null; ui.recordShown = null; },
        }));
        wireHead();
    }

    // A press in the Scopes tables: a switch, Start all, a scope's name or History.
    function onScopesClick(e, c) {
        const at = (sel) => e.target && e.target.closest ? e.target.closest(sel) : null;
        const sw = at('[data-wr-toggle]');
        if (sw) {
            if (e.stopPropagation) e.stopPropagation();
            const sub = sw.dataset.wrToggle;
            const sc = c.allScopes.find(s => s.sub_item_id === sub);
            if (!sc || ui.busy[sub] || sw.disabled) return;
            if (sw.getAttribute('aria-checked') === 'true') return switchOff(c.folder, sc, c.reload);
            return switchOn(sw, c.folder, sc, c.reload, c.redraw);
        }
        const all = at('[data-wr-startall]');
        if (all) {
            if (e.stopPropagation) e.stopPropagation();
            const g = c.groupsData.find(x => x.cost_item_id === all.dataset.wrStartall);
            if (g) startAll(c.folder, g, c.reload);
            return;
        }
        const hist = at('[data-wr-history]');
        const name = hist || at('[data-wr-open]');
        if (name) {
            if (e.stopPropagation) e.stopPropagation();
            const sub = hist ? hist.dataset.wrHistory : name.dataset.wrOpen;
            ui.history = hist ? sub : null;
            SV.open(KEY, 's:' + sub);
        }
    }

    // A press in the Shopping list tab: the segment, Record purchase or Change.
    function onShopClick(e, redraw) {
        const at = (sel) => e.target && e.target.closest ? e.target.closest(sel) : null;
        const seg = at('[data-wr-shopseg]');
        if (seg) { if (e.stopPropagation) e.stopPropagation(); ui.shop = seg.dataset.wrShopseg; ui.sel = null; redraw(); return; }
        const rec = at('[data-wr-record]');
        if (rec) { if (e.stopPropagation) e.stopPropagation(); SV.open(KEY, 'rec:' + rec.dataset.wrRecord); return; }
        const ch = at('[data-wr-change]');
        if (ch) { if (e.stopPropagation) e.stopPropagation(); SV.open(KEY, 'l:' + ch.dataset.wrChange); }
    }

    // Record purchase drawn over the Scopes page; Cancel and Save come back here.
    function recordHere(panel, row, me, host) {
        const PA = root.PurchasingAdmin;
        if (!row || !PA || !PA.recordIn) return SV.error(panel, WR.ERRORS.NOT_FOUND);
        const body = SV.page(panel, { kicker: 'Purchasing', title: 'Record purchase', wide: true, keep: true });
        if (body.classList) body.classList.add('pur-tab', 'req-detail');
        return PA.recordIn(body, me, { requestLines: [row], back: () => { SV.closePop(); cache = null; ui.sel = null; ui.recordShown = null; render(host); } });
    }

    // A press on a Lines-to-tag card: one scope (one call per line at a time), or Other scope… / Choose a scope.
    async function onTagClick(e, el, reload) {
        const at = (sel) => e.target && e.target.closest ? e.target.closest(sel) : null;
        const pick = at('[data-wr-pick]');
        if (pick) {
            if (e.stopPropagation) e.stopPropagation();
            const line = pick.dataset.wrPick;
            if (ui.picking[line]) return;
            ui.picking[line] = true;
            const btns = el.querySelectorAll('[data-wr-pick="' + line + '"], [data-wr-other="' + line + '"]');
            btns.forEach(b => { b.disabled = true; });
            try {
                await WR.tagLine(WR.newOp(), line, pick.dataset.sub);
                delete ui.picking[line];
                SV.toast('Scope saved');
                reload();
            } catch (err) {
                delete ui.picking[line];
                btns.forEach(b => { b.disabled = false; });
                SV.toast(WR.errorMessage(err));
            }
            return;
        }
        const other = at('[data-wr-other]');
        if (other) {
            if (e.stopPropagation) e.stopPropagation();
            SV.open(KEY, 'l:' + other.dataset.wrOther);
        }
    }

    // Switch on: start the scope at once. One call per scope; a failure puts the switch back.
    async function switchOn(btn, folder, sc, reload, redraw) {
        ui.busy[sc.sub_item_id] = true;
        btn.disabled = true;
        try {
            const card = await WR.rpc('wr_set_scope', { p_op: WR.newOp(), p_folder: folder, p_sub_item: sc.sub_item_id, p_started: true, p_note: '' });
            ui.busy[sc.sub_item_id] = 'reload';
            SV.toast(startedToast(sc.label, card && card.now));
            reload();
        } catch (e) {
            delete ui.busy[sc.sub_item_id];
            SV.toast(WR.errorMessage(e));
            redraw();
        }
    }

    // Switch off: asks first, with an optional note; unbought items go on hold again.
    function switchOff(folder, sc, reload) {
        const op = WR.newOp();
        const n = Number(sc.now || 0);
        RA.modal({
            title: 'Switch ' + sc.label + ' back to Not started?',
            sub: (n ? plural(n, 'unbought item goes', 'unbought items go') + ' on hold again. ' : '') + 'Bought items stay bought.',
            body: '<label class="att-label att-span">Note (optional)<textarea class="att-input" name="note" rows="3" maxlength="300"></textarea></label>',
            submitLabel: 'Switch back',
            warn: true,
            errorMessage: WR.errorMessage,
            onSubmit: (f) => WR.rpc('wr_set_scope', { p_op: op, p_folder: folder, p_sub_item: sc.sub_item_id, p_started: false,
                p_note: String((f && f.note && f.note.value) || '').trim() }),
            onDone: () => { SV.toast(sc.label + ' is not started · its items are on hold'); reload(); },
        });
    }

    // Recently started: the phone starts (newest 100) and their Seen button.
    function recentPanel(panel, rows, reload) {
        const list = rows || [];
        const body = SV.page(panel, { kicker: 'Recently started', title: 'Started from a phone' });
        const capped = list.length >= WR.PHONE_STARTS_MAX;
        body.innerHTML = (capped ? '<p class="req-muted">' + esc('Newest ' + WR.PHONE_STARTS_MAX + ' shown') + '</p>' : '') +
            SV.lines(list.map(phoneLine), 'No scope was started from a phone lately.') +
            (list.length ? '<p><button type="button" class="att-btn att-btn--primary" data-wr-seen>Seen</button></p>' : '');
        body.addEventListener('click', async (e) => {
            const b = e.target && e.target.closest ? e.target.closest('[data-wr-seen]') : null;
            if (!b || b.disabled) return;
            b.disabled = true;
            try {
                await WR.markSeen(WR.newOp(), newestAt(list));
                SV.closePop();
                reload();
            } catch (err) { b.disabled = false; SV.toast(WR.errorMessage(err)); }
        });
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
        SV.toast(startedToast(label, card && card.now));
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
        if (!d || !d.card) return SV.error(panel, WR.ERRORS.NOT_FOUND);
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
            kicker: 'Scope' + (group ? ' · ' + WR.page.costItemTitle(group) : ''),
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
            // Compare prices (Materials Quotation, 0127): opens that screen on
            // this scope's items. Only the hand-off — Scopes never reads a price.
            actions: (n && RA.views && RA.views.reqQuotation ? SV.lbtn('Compare prices', 'data-wr-compare') : '') +
                (started ? SV.lbtn('Not started yet…', 'data-wr-back', 'warn') : ''),
            nextLabel: 'Next scope',
        }));
        const cmp = panel.querySelector('[data-wr-compare]');
        if (cmp) cmp.addEventListener('click', () => {
            RA.state.mqScope = { work_id: folder, sub_item_id: sub, label: c.label };
            SV.closePop();
            root.switchView('reqQuotation');
        });
        // History (n) on the row: open on the history part.
        if (ui.history === sub) {
            ui.history = null;
            const h = panel.querySelector('.sv-hist');
            if (h) { h.open = true; if (h.scrollIntoView) h.scrollIntoView({ block: 'start' }); }
        }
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
            sub: (n ? plural(n, 'unbought item goes', 'unbought items go') + ' on hold again. ' : '') + 'Bought items stay bought.',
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
