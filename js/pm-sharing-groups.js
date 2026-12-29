/* ══════════════════════════════════════════════════════════
   PM PROFIT SHARING — GROUPS (window.PMShareGroups)
   Spec: docs/superpowers/specs/2026-12-28-profit-sharing-groups-design.md

   The Groups tab of the Profit Sharing page: tick several projects,
   completed or not, see ONE combined total, save the set with a name and
   print it. One not completed counts with its figures so far (the same
   PMShare rule as its Overview: a 5% reserve estimate) and is always marked.

   A group is a name and a list of projects, never an amount. Its figures
   are worked out each time from the page's own rows by the dashboard's
   sheetModel (PMShare.combine), so they always equal the same projects on
   the All projects tab (its Overview, if not completed). Adds nothing up. OUTSIDE the money
   model: never a payout, a bill or an amount owed.

   Search, the partner and status filters and the year button change only
   which projects are LISTED. They never untick one and never change the total.

   The ONLY file that names the pm_sg_* server functions (0151;
   tests/pm-sharing-groups.test.js fences it). The main owner saves and
   removes; other owner-role accounts tick, open and print; staff get
   nothing (the dashboard never mounts this and nothing is fetched).
   ══════════════════════════════════════════════════════════ */
(function (root) {
  'use strict';

  const OFF = 'Groups cannot be saved yet: the database update (0151) is not in place. You can still tick projects, see the total and print it.';
  const ERRORS = {
    NAME_REQUIRED: 'Give the group a name.',
    NAME_TOO_LONG: 'Keep the name to 60 characters.',
    NAME_TAKEN: 'Another group already has this name.',
    NO_PROJECTS: 'Tick at least one project.',
    TOO_MANY_PROJECTS: 'A group can hold up to 200 projects.',
    GROUP_CHANGED: 'Someone else saved this group after you opened it. Your changes are still here, not saved.',
    PROJECT_UNMAPPED: 'One of the ticked projects is not linked to your company. Press Refresh, then try again.',
    WRONG_COMPANY: 'One of the ticked projects belongs to another company.',
    OWNER_ONLY: 'Only the main owner can save or remove a group.',
    INACTIVE: 'This account is not active.',
    NOT_SIGNED_IN: 'Sign in again and retry.',
  };
  const GONE = 'NOT_FOUND';
  const codeOf = (e) => {
    const m = String((e && e.message) || '');
    return Object.keys(ERRORS).concat(GONE).find(k => m.indexOf(k) !== -1) || '';
  };
  const notInstalled = (e) => !!e && e.code === 'PGRST202';

  const D = () => root.PMShareDash;
  const P = () => root.PMShare;
  const ui = () => D().ui;
  const esc = (s) => ui().esc(s);
  const $ = (id) => document.getElementById(id);
  const toast = (msg, isErr) => { if (typeof root._pmToast === 'function') root._pmToast(msg, !!isErr); };
  const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const sameSet = (a, b) => a.length === b.length && a.every(x => b.indexOf(x) !== -1);
  function newId() {
    if (root.DacsReceipts && typeof root.DacsReceipts.newId === 'function') return root.DacsReceipts.newId();
    return root.crypto.randomUUID();
  }

  // The set on the screen. `saved` is what the server holds (null = a new group). A form is
  // replaced, never emptied, so a slow answer to an old save cannot touch the one now open.
  const formOf = (g) => ({ id: g ? g.id : null, version: g ? g.version : 0, name: g ? g.name : '',
                           ticks: new Set(g ? g.project_ids : []), saved: g ? { name: g.name, ids: g.project_ids.slice() } : null,
                           saving: false, sent: null, msg: null });
  const S = { ctx: { results: [], canEdit: false }, form: formOf(null), list: null, reading: false, error: null, off: false,
              seq: 0, q: '', partner: 'all', status: 'all', sheet: false };

  // ── what is ticked ─────────────────────────────────────────────────
  const picked = () => S.ctx.results.filter(r => S.form.ticks.has(r.id));
  // In the saved group but no longer on the page: deleted.
  const missing = () => { const on = new Set(S.ctx.results.map(r => r.id)); return Array.from(S.form.ticks).filter(id => !on.has(id)); };
  const asSaved = () => { const f = S.form; return !!f.saved && tidy(f.name) === f.saved.name && sameSet(Array.from(f.ticks), f.saved.ids); };
  // What gets printed. A group's name on paper always means the group as it is saved.
  const source = () => ({ name: asSaved() ? S.form.saved.name : 'Picked projects', rows: picked() });
  // Changes that would be lost. An account that cannot save has nothing to lose.
  function changed() {
    const f = S.form;
    return S.ctx.canEdit && !asSaved() && (!!f.saved || tidy(f.name) !== '' || f.ticks.size > 0);
  }

  // The list: projects completed in the year picked, those not completed, and every ticked one;
  // then search, partner and status.
  function listed() {
    const all = S.ctx.results, f = S.form, q = S.q.trim().toLowerCase();
    const year = ui().inYear(all.filter(r => !f.ticks.has(r.id)), {});
    const shown = new Set(year.shown.map(r => r.id));
    const rows = all.filter(r => {
      if (!f.ticks.has(r.id) && !shown.has(r.id)) return false;
      if (S.partner === 'unassigned' ? r.partnerEmail : S.partner !== 'all' && r.partnerEmail !== S.partner) return false;
      if (S.status !== 'all' && ui().isOpen(r) !== (S.status === 'open')) return false;
      return !q || (r.name + ' ' + (r.address || '') + ' ' + r.clientName).toLowerCase().indexOf(q) !== -1;
    });
    return { rows, year };
  }

  // ── drawing ────────────────────────────────────────────────────────
  const btn = (act, label, cls, off) => '<button type="button" class="' + (cls || 'pms-btn') + '" data-psg-act="' + act + '"' + (off ? ' disabled' : '') + '>' + label + '</button>';

  function savedHtml() {
    const f = S.form, out = [];
    (S.list || []).forEach(g => {
      const on = !!f.saved && f.id === g.id;
      out.push('<button type="button" class="psg-chip' + (on ? ' is-on' : '') + '" aria-pressed="' + on + '" data-psg-open="' + esc(g.id) + '">'
        + '<span>' + esc(g.name) + '</span><span class="psg-chip-n">' + g.project_ids.length + '</span></button>');
    });
    if (!out.length && !S.error && !S.off) out.push('<span class="pms-muted">' + (S.list ? 'None yet' : 'Loading…') + '</span>');
    if (S.ctx.canEdit) out.push('<button type="button" class="psg-chip psg-chip--new" data-psg-act="new">+ New group</button>');
    else if (f.ticks.size) out.push('<button type="button" class="psg-chip psg-chip--new" data-psg-act="new">Clear ticks</button>');
    return '<div class="psg-saved-row"><span class="psg-saved-h">Saved groups</span>' + out.join('') + '</div>'
      + (S.off ? '<div class="pms-notice">' + esc(OFF) + '</div>' : '')
      + (S.error ? '<div class="pms-notice" role="alert">Could not load the saved groups: ' + esc(P().errorText(S.error)) + ' ' + btn('retry', 'Retry') + '</div>' : '');
  }
  function rowHtml(r) {
    const u = ui(), p = P(), on = S.form.ticks.has(r.id), id = 'psgCk-' + r.id;
    const label = u.labelFor(r, S.ctx.results);
    return '<label class="psg-row' + (on ? ' is-on' : '') + '" for="' + esc(id) + '">'
      + '<span class="psg-c-ck"><input type="checkbox" id="' + esc(id) + '" data-psg-tick="' + esc(r.id) + '"' + (on ? ' checked' : '')
      +   ' aria-label="' + esc(label + ', left to share ' + p.pesos(r.balanceCents)) + '"></span>'
      + '<span class="psg-c-proj"><span class="pms-name">' + esc(label) + '</span><span class="pms-sub">' + esc(r.clientName) + ' · ' + esc(u.doneText(r)) + '</span></span>'
      + '<span class="psg-c-partner' + (r.partnerEmail ? '' : ' pms-none') + '" title="' + esc(r.partnerEmail) + '">' + esc(r.partnerEmail || 'No partner assigned') + '</span>'
      + '<span class="psg-c-bal pms-n' + (r.balanceCents < 0 ? ' pms-neg' : '') + '">' + esc(p.pesos(r.balanceCents)) + '</span>'
      + '<span class="psg-c-split">' + esc(p.fmtPct(r.ownerPct)) + ' / ' + esc(p.fmtPct(r.partnerPct)) + '</span>'
      + '<span class="psg-c-status pms-pills">' + u.pillsFor(r) + '</span></label>';
  }
  function listHtml() {
    const { rows, year } = listed(), f = S.form;
    const all = rows.length > 0 && rows.every(r => f.ticks.has(r.id));
    const head = '<div class="psg-row psg-row--head"><span class="psg-c-ck"><input type="checkbox" id="psgAll" data-psg-all aria-label="Tick all shown"' + (all ? ' checked' : '') + (rows.length ? '' : ' disabled') + '></span>'
      + '<span class="psg-c-proj">Project</span><span class="psg-c-partner">Partner</span><span class="psg-c-bal pms-n">Left to share</span><span class="psg-c-split">Split</span><span class="psg-c-status">Status</span></div>';
    const none = () => (!S.ctx.results.length ? 'No projects yet.'
      : S.q.trim() || S.partner !== 'all' || S.status !== 'all' ? 'No project matches. Clear the search, or choose another partner or status.' : 'No projects in ' + root.YearView.year() + '.');
    return '<div class="psg-list">' + head + (rows.length ? rows.map(rowHtml).join('') : '<div class="pms-empty">' + none() + '</div>') + '</div>'
      + (root.YearView ? root.YearView.note(year, 'project', 'projects') : '')
      + '<div class="pms-muted">Split shows your % first, then the partner\'s. A project can be in more than one group.</div>';
  }
  const countText = ({ t, open }) => ui().plural(t.count + t.reviewCount, 'project', 'projects') + (open ? ', ' + open + ' not completed' : '') + (t.reviewCount ? ', ' + t.reviewCount + ' not counted yet' : '');

  // The group's figures: the dashboard's own sheet of these rows, the same one it prints.
  function totalHtml() {
    const f = S.form, u = ui(), p = P(), gone = missing().length;
    const goneText = gone ? '<p>' + (gone === 1 ? '1 project in this group is' : gone + ' projects in this group are') + ' no longer in the list.' : '';
    const remove = S.ctx.canEdit && f.saved ? btn('remove', 'Remove this group', 'psg-remove') : '';
    if (!picked().length) {
      return '<div class="psg-none"><p class="psg-none-t">No projects picked</p><p>Tick two or more projects. Their combined share shows here.</p></div>'
        + (gone ? '<div class="psg-notes">' + goneText + ' Tick other projects' + (remove ? ', or remove the group' : '') + '.</p></div>' : '')
        + (remove ? '<div class="psg-foot">' + remove + '</div>' : '');
    }
    const d = D().sheetModel(source()), t = d.t;
    const peso = (c) => esc(p.pesos(c)), neg = (c) => (c < 0 ? ' pms-neg' : '');
    const pct = (n) => (d.share ? ' · ' + esc(p.fmtPct(n)) + '%' : '');
    const line = (k, c, sign) => '<div class="psg-line"><span>' + k + '</span><span class="pms-n' + neg(c) + '">' + (sign && c > 0 ? '−' : '') + peso(c) + '</span></div>';
    const notes = picked().filter(r => ['reserve_review', 'shortfall', 'unpaid_balance'].indexOf(u.flagsOf(r)[0]) !== -1)
      .map(r => '<p><b>' + esc(u.labelFor(r, S.ctx.results)) + '.</b> ' + esc(u.shortText(r)) + '</p>');
    if (d.open) notes.unshift('<p>' + (d.open === 1 ? '1 project is' : d.open + ' projects are') + ' not completed. '
      + (d.open === 1 ? 'Its' : 'Their') + ' figures are the ones so far, with the warranty reserve estimated at 5%. They change as the client pays and costs come in.</p>');
    if (gone) notes.unshift(goneText + (S.ctx.canEdit ? ' Saving the group takes ' + (gone === 1 ? 'it' : 'them') + ' out.' : '') + '</p>');
    return '<div class="psg-sum">'
      +   '<div class="psg-line"><span class="psg-sum-k">Left to share</span><span>' + esc(countText(d)) + '</span></div>'
      +   '<div class="psg-sum-v' + neg(t.netCents) + '">' + peso(t.netCents) + '</div>'
      +   (d.share ? '<div class="pms-bar pms-bar--lg" role="img" aria-label="Your share ' + esc(p.fmtPct(d.ownPct)) + '%, partners ' + esc(p.fmtPct(d.parPct)) + '%"><div class="pms-bar-own" style="width:' + u.clampPct(d.ownPct) + '%"></div></div>'
                   : '<div class="pms-bar pms-bar--lg psg-bar-none"></div><div class="pms-muted">No positive amount to share</div>')
      +   '<div class="psg-two"><div><div class="psg-two-k">Your share' + pct(d.ownPct) + '</div><div class="psg-two-v' + neg(t.ownerAfterCents) + ' psg-own">' + peso(t.ownerAfterCents) + '</div>' + u.itemsSub(t.ownerItemsCents) + '</div>'
      +   '<div><div class="psg-two-k">Partners\' share' + pct(d.parPct) + '</div><div class="psg-two-v' + neg(t.partnerAfterCents) + '">' + peso(t.partnerAfterCents) + '</div>' + u.itemsSub(t.partnerItemsCents) + '</div></div>'
      + '</div>'
      + '<div class="psg-part">' + line('Client paid', t.paidCents) + line('Project costs', t.costCents, true) + line('Warranty reserve', t.reserveCents, true) + '</div>'
      + '<div class="psg-part"><h3>In this group</h3>' + picked().map(r => {
          const label = u.labelFor(r, S.ctx.results);
          return '<div class="psg-in"><button type="button" class="psg-x" data-psg-drop="' + esc(r.id) + '" aria-label="' + esc('Take out ' + label) + '" title="Take out">'
            + '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>'
            + '<span class="psg-in-n">' + esc(label) + (u.isOpen(r) ? '<span class="pms-sub">' + esc(u.doneText(r)) + '</span>' : '') + '</span>'
            + (r.confirmed ? '<span class="pms-n' + neg(r.balanceCents) + '">' + peso(r.balanceCents) + '</span>' : '<span class="pms-muted">Not counted yet</span>') + '</div>';
        }).join('')
      + (d.partnerLines.length ? '<h3>Share by partner</h3>' + d.partnerLines.map(l => '<div class="psg-line"><span>' + esc(l.label) + '</span><span class="pms-n' + neg(l.cents) + '">' + peso(l.cents) + '</span></div>').join('') : '')
      + '</div>'
      + (notes.length ? '<div class="psg-notes">' + notes.join('') + '</div>' : '')
      + '<div class="psg-foot"><div class="psg-foot-b">' + btn('print', u.icon('printer') + 'Print') + btn('pdf', u.icon('file') + 'PDF') + btn('csv', u.icon('download') + 'CSV') + '</div>'
      +   remove + '<div class="pms-muted">Each project keeps its own split. Internal figures, not a payout or amount owed.</div></div>';
  }
  function put(id, html) { const el = $(id); if (el) el.innerHTML = html; }
  function drawSaved() { put('psgSaved', savedHtml()); }
  // The name box itself is never rebuilt while someone types in it.
  function drawName() {
    const f = S.form, box = $('psgNameBox');
    if (!box) return;
    box.hidden = !S.ctx.canEdit || !(f.ticks.size || f.saved || f.name);
    const dirty = changed(), save = $('psgSave');
    put('psgState', f.saving ? '' : dirty ? 'Not saved yet' : f.saved ? 'Saved' : '');
    if (save) {
      save.textContent = f.saving ? 'Saving…' : 'Save';
      save.disabled = f.saving || !picked().length || !(dirty || missing().length);
    }
    put('psgMsg', f.msg ? '<p class="psg-err" role="alert">' + esc(f.msg.text) + (f.msg.newest ? ' ' + btn('newest', 'Open the saved one', 'pms-link') : '') + '</p>' : '');
  }
  function drawTotal() {
    const n = picked().length;
    put('psgTitle', !S.ctx.canEdit && S.form.saved ? '<h2 class="psg-title">' + esc(S.form.saved.name) + '</h2>' : '');
    put('psgBody', totalHtml());
    put('psgCount', n ? n + ' of ' + S.ctx.results.length + ' ticked' : '');
    const bar = $('psgBar');
    if (bar) bar.hidden = !n && !missing().length;
    if (n) {
      const d = D().sheetModel(source());
      put('psgBarText', '<span>' + esc(countText(d)) + '</span><b>' + esc(P().pesos(d.t.netCents)) + '</b>');
    } else put('psgBarText', '');
    const wrap = $('psgWrap');
    if (wrap) wrap.className = 'psg' + (S.sheet ? ' is-total' : '');
  }
  function drawList() { put('psgList', listHtml()); }
  function draw() { drawSaved(); drawList(); drawName(); drawTotal(); }
  function setNameBox() { const el = $('psgName'); if (el) el.value = S.form.name; }

  function mount(host, ctx) {
    if (!host || !ctx) return;
    S.ctx = { results: ctx.results || [], canEdit: !!ctx.canEdit };
    const emails = Array.from(new Set(S.ctx.results.map(r => r.partnerEmail).filter(Boolean))).sort();
    if (S.partner !== 'all' && S.partner !== 'unassigned' && emails.indexOf(S.partner) === -1) S.partner = 'all';
    const opt = (v, label, now) => '<option value="' + esc(v) + '"' + (now === v ? ' selected' : '') + '>' + esc(label) + '</option>';
    const who = (v, label) => opt(v, label, S.partner), what = (v, label) => opt(v, label, S.status);
    bind(host);
    host.innerHTML = '<div id="psgWrap" class="psg">'
      + '<div id="psgSaved" class="psg-saved"></div>'
      + '<div class="psg-cols"><section class="psg-pick" aria-label="Pick projects">'
      +   '<div class="psg-tools"><h2 class="psg-title">Tick the projects to group <span id="psgCount" class="pms-muted"></span></h2>'
      +     '<label class="pms-search">' + ui().icon('search') + '<input type="search" id="psgSearch" placeholder="Search project or client" aria-label="Search project or client" value="' + esc(S.q) + '"></label>'
      +     '<select id="psgPartner" class="psg-select" aria-label="Partner">' + who('all', 'All partners') + emails.map(e => who(e, e)).join('') + who('unassigned', 'No partner') + '</select>'
      +     '<select id="psgStatus" class="psg-select" aria-label="Completed or not">' + what('all', 'Completed or not') + what('completed', 'Completed only') + what('open', 'Not completed only') + '</select></div>'
      +   '<div id="psgList"></div>'
      +   '<div id="psgBar" class="psg-bar" hidden><div id="psgBarText" class="psg-bar-t"></div>' + btn('sheet', 'See group total', 'psg-bar-b') + '</div>'
      + '</section>'
      + '<div class="psg-side">' + btn('back', ui().icon('left', 16) + 'Change projects', 'pms-back psg-back')
      +   '<section class="psg-total" aria-label="Group total">'
      +     '<div id="psgTitle"></div>'
      +     '<div id="psgNameBox" class="psg-namebox" hidden><div class="psg-line"><label for="psgName">Group name</label><span id="psgState" class="pms-muted" role="status"></span></div>'
      +       '<div class="psg-name-r"><input type="text" id="psgName" maxlength="60" autocomplete="off" placeholder="Example: Bakery branches" value="' + esc(S.form.name) + '">'
      +       '<button type="button" id="psgSave" class="psg-save" data-psg-act="save">Save</button></div><div id="psgMsg"></div></div>'
      +     '<div id="psgBody"></div>'
      +   '</section></div></div></div>';
    draw();
  }
  // A refresh rebuilds the page; this puts the cursor back where it was.
  function holdFocus() {
    const a = document.activeElement, id = a && /^psg/.test(a.id || '') ? a.id : '';
    if (!id) return () => {};
    const at = a.type === 'text' || a.type === 'search' ? [a.selectionStart, a.selectionEnd] : null;
    return () => focusOn(id, at);
  }
  function focusOn(id, at) {
    const el = $(id);
    if (!el || typeof el.focus !== 'function') return;
    el.focus({ preventScroll: true });
    if (at && typeof el.setSelectionRange === 'function') el.setSelectionRange(at[0], at[1]);
  }

  // ── what a person does ─────────────────────────────────────────────
  function toggle(id) {
    const f = S.form;
    if (f.ticks.has(id)) f.ticks.delete(id); else f.ticks.add(id);
    f.msg = null;
    draw();
  }
  function tickShown(on) {
    listed().rows.forEach(r => { if (on) S.form.ticks.add(r.id); else S.form.ticks.delete(r.id); });
    S.form.msg = null;
    draw();
  }
  function setName(v) { S.form.name = String(v == null ? '' : v); S.form.msg = null; drawName(); }
  function setQuery(v) { S.q = String(v || ''); drawList(); }
  function setPartner(v) { S.partner = v || 'all'; drawList(); }
  function setStatus(v) { S.status = v || 'all'; drawList(); }
  function show(form) { S.form = form; draw(); setNameBox(); }
  // Before anything replaces the set on the screen. Yes = the changes are dropped.
  function leaveOk() {
    if (!changed()) return true;
    const f = S.form, name = f.saved ? f.saved.name : tidy(f.name);
    if (!root.confirm((name ? '"' + name + '" has changes that are not saved.' : 'This group is not saved.') + '\n\nLeave without saving?')) return false;
    S.form = formOf(f.saved ? { id: f.id, version: f.version, name: f.saved.name, project_ids: f.saved.ids } : null);
    draw(); setNameBox();
    return true;
  }
  const inList = (id) => (S.list || []).find(g => g.id === id);
  function openGroup(id) {
    const g = inList(id);
    if (!g || (S.form.saved && S.form.id === id && !changed()) || !leaveOk()) return;
    show(formOf(g));
  }
  function newGroup() {
    if (!leaveOk()) return;
    S.sheet = false;
    show(formOf(null));
  }
  function setSheet(on) {
    S.sheet = on; drawTotal();
    const host = $('pmSharingRoot');
    if (host && typeof host.scrollIntoView === 'function') host.scrollIntoView({ block: 'start' });
  }

  // ── the server (it re-checks everything) ───────────────────────────
  async function rpc(name, args) {
    const sb = root.sbClient;
    if (!sb || typeof sb.rpc !== 'function') throw new Error('Not connected');
    const { data, error } = await sb.rpc(name, args);
    if (error) { const e = new Error(error.message || String(error)); e.code = error.code; throw e; }
    return data;
  }
  const byName = (a, b) => { const x = a.name.toLowerCase(), y = b.name.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; };
  // After a save or a remove. A list asked for before it is out of date when it arrives: ask again.
  function listNow(list) { S.list = list; if (S.reading) load(); }
  const keep = (g) => listNow((S.list || []).filter(x => x.id !== g.id).concat(g).sort(byName));

  async function load() {
    if (root.currentUserRole !== 'owner') return;
    const my = ++S.seq;
    S.reading = true; S.error = null; drawSaved();
    try {
      const list = await rpc('pm_sg_list');
      if (my !== S.seq) return;
      S.reading = false; S.list = list || []; S.off = false;
      if (follow()) { draw(); setNameBox(); return; }
    } catch (e) {
      if (my !== S.seq) return;
      S.reading = false;
      if (notInstalled(e)) { S.off = true; S.list = []; } else S.error = e.message || 'Load failed';
    }
    drawSaved();
  }
  // The open group was changed or removed on another computer. Unsaved changes here are kept:
  // the server then refuses the save and the person chooses.
  function follow() {
    const f = S.form;
    if (!f.saved || f.saving || !asSaved()) return false;
    const g = inList(f.id);
    if (g && g.version === f.version) return false;
    S.form = formOf(g || null);
    if (!g) toast('"' + f.saved.name + '" was removed on another computer.', true);
    return true;
  }

  async function save() {
    const f = S.form, rows = picked(), name = tidy(f.name);
    if (!S.ctx.canEdit || f.saving) return;
    const say = (text, more) => { f.msg = { text, ...more }; };
    if (!rows.length || !name || S.off) {
      say(!rows.length ? ERRORS.NO_PROJECTS : !name ? ERRORS.NAME_REQUIRED : OFF);
      drawName();
      if (rows.length && !name) focusOn('psgName');
      return;
    }
    if (!f.id) f.id = newId();                            // kept on a retry, so one group is saved once
    f.saving = true; f.msg = null; drawName();
    const typed = f.name, ids = rows.map(r => r.id).sort();
    const took = (g) => { f.version = g.version; f.saved = { name: g.name, ids: g.project_ids.slice() }; f.sent = null; keep(g); };
    try {
      // The last save got no answer. If it did arrive, carry on from it instead of being refused.
      if (f.sent) {
        const sent = f.sent, g = ((await rpc('pm_sg_list')) || []).find(x => x.id === f.id);
        if (g && g.version === f.version + 1 && g.name === sent.name && sameSet(g.project_ids, sent.ids)) took(g);
      }
      f.sent = { name, ids };
      const gone = missing();
      const g = await rpc('pm_sg_save', { p_id: f.id, p_expected_version: f.version, p_name: name, p_project_ids: ids });
      took(g);
      if (S.form === f) {
        gone.forEach(id => f.ticks.delete(id));
        if (f.name === typed) { f.name = g.name; setNameBox(); }
      }
      toast('Group saved');
    } catch (e) {
      const code = codeOf(e);
      if (code || notInstalled(e)) f.sent = null;         // refused: nothing was saved
      if (notInstalled(e)) { S.off = true; say(OFF); }
      else if (code === 'GROUP_CHANGED') say(ERRORS.GROUP_CHANGED, { newest: true });
      else if (code === GONE) {
        f.id = null; f.version = 0; f.saved = null;
        S.list = null;
        say('This group was removed on another computer. Press Save to add it again.');
      } else say(code ? ERRORS[code] : 'Not saved: ' + (e.message || e) + '. Check your internet connection, then press Save again.');
      if (S.form !== f) toast('"' + name + '" was not saved. ' + f.msg.text, true);
    }
    f.saving = false;
    draw();
    if (S.list === null) load();
  }
  // After "someone else saved it": drop the changes here and open what is saved.
  async function openNewest() {
    const id = S.form.id;
    try { listNow((await rpc('pm_sg_list')) || []); }
    catch (e) { toast('Could not load the saved groups: ' + P().errorText(e.message), true); return; }
    if (S.form.id === id) show(formOf(inList(id) || null));
  }
  async function remove() {
    const f = S.form;
    if (!S.ctx.canEdit || !f.saved || f.saving) return;
    if (!root.confirm('Remove the group "' + f.saved.name + '"?\n\nOnly the group is removed. Its projects stay as they are.')) return;
    f.saving = true; drawName();
    try {
      await rpc('pm_sg_remove', { p_id: f.id, p_expected_version: f.version });
    } catch (e) {
      const code = codeOf(e);
      if (code !== GONE) {                                // already gone is what was asked for
        f.saving = false;
        f.msg = code === 'GROUP_CHANGED' ? { text: ERRORS.GROUP_CHANGED, newest: true }
          : { text: 'Not removed: ' + (code ? ERRORS[code] : (e.message || e)) };
        draw();
        return;
      }
    }
    listNow((S.list || []).filter(g => g.id !== f.id));
    if (S.form === f) { S.sheet = false; show(formOf(null)); } else drawSaved();
    toast('Group removed');
  }

  const ACTS = { new: newGroup, save, remove, retry: load, newest: openNewest, sheet: () => setSheet(true), back: () => setSheet(false),
                 print: () => D().print(source()), pdf: () => D().downloadPdf(source()), csv: () => D().downloadCsv(source()) };
  // One set of listeners on the tab's holder; nothing typed by a person is ever inside a handler.
  function bind(host) {
    if (host.__psgBound) return;
    host.__psgBound = true;
    const at = (ev, sel) => (ev.target && ev.target.closest ? ev.target.closest(sel) : null);
    host.addEventListener('click', (ev) => {
      const act = at(ev, '[data-psg-act]'), open = at(ev, '[data-psg-open]'), drop = at(ev, '[data-psg-drop]');
      if (act) { const fn = ACTS[act.getAttribute('data-psg-act')]; if (fn && !act.disabled) fn(); }
      else if (open) openGroup(open.getAttribute('data-psg-open'));
      else if (drop) toggle(drop.getAttribute('data-psg-drop'));
    });
    host.addEventListener('change', (ev) => {
      const t = ev.target;
      if (!t || !t.getAttribute) return;
      if (t.id === 'psgPartner') setPartner(t.value);
      else if (t.id === 'psgStatus') setStatus(t.value);
      else if (t.getAttribute('data-psg-tick') !== null) { toggle(t.getAttribute('data-psg-tick')); focusOn(t.id); }
      else if (t.getAttribute('data-psg-all') !== null) { tickShown(t.checked); focusOn('psgAll'); }
    });
    host.addEventListener('input', (ev) => {
      if (ev.target.id === 'psgName') setName(ev.target.value);
      else if (ev.target.id === 'psgSearch') setQuery(ev.target.value);
    });
    host.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && ev.target.id === 'psgName') { ev.preventDefault(); save(); }
    });
  }

  root.PMShareGroups = { ERRORS, OFF, mount, holdFocus, leaveOk, load, toggle, tickShown, openGroup, openNewest, newGroup, save, remove,
                         setName, setQuery, setPartner, setStatus, picked, listed, source, changed, _state: S };
})(typeof window !== 'undefined' ? window : globalThis);
