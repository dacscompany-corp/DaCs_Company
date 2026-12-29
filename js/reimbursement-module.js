/* ══════════════════════════════════════════════════════════════════
   CLIENT REIMBURSEMENT TRACKER — Project Control  (migration 0041)

   The owner/admin (architect) pays a project expense out of personal or
   company funds; this module records that advance and tracks whether the
   CLIENT has paid it back.  Direction is Client → Owner/Admin.  It is NOT
   an employee reimbursement flow.

   ── ISOLATION (the whole point of the module) ───────────────────────
   This file reads and writes exactly TWO things:
     · `reimbursements`  (its own table)
     · `folders`         (read-only, to fill the project picker)
   …plus the `uploads` bucket for the optional receipt image.

   It creates NO invoice, NO payment_request, NO expense, NO payroll row and
   NO journal entry.  Nothing here feeds Labor / Material / Overhead / Spent /
   Earned / Profit — the money invariants in CLAUDE.md never see this data.
   Marking a record 'reimbursed' is a LABEL, not a transaction.
   If a future change makes another module read this table, it stops being a
   tracker: revisit the isolation rule (CLAUDE.md, docs/ARCHITECTURE.md §4)
   before writing that code.

   Owner-only.  RLS is `owner_id = auth.uid()` (staff excluded, like
   folder_budgets), and admin.html blocks the view for staff as well —
   every column here is a peso amount or the context for one.
══════════════════════════════════════════════════════════════════ */

'use strict';

(function () {

    // ── State ──────────────────────────────────────────────────────
    let _rbRows        = [];      // live, non-deleted reimbursement records
    let _rbFolders     = [];      // Project Control folders (id, name, clientEmail)
    let _rbFoldersReady = null;   // in-flight _rbLoadFolders() promise
    let _rbUnsub       = null;
    let _rbInitialized = false;

    // Filters
    let _rbFolderId = '';
    let _rbClient   = '';         // matches clientEmail OR clientName
    let _rbCategory = '';
    let _rbStatus   = '';
    let _rbFrom     = '';         // expense-date range, 'YYYY-MM-DD'
    let _rbTo       = '';
    let _rbSearch   = '';

    let _rbReceiptPending = null; // { file } staged before save
    let _rbStatusTarget   = null; // id of the record the status modal is acting on

    // ── Status vocabulary ──────────────────────────────────────────
    // Tracking labels only. 'reimbursed' means the client has paid the
    // owner/admin back — it triggers no calculation anywhere.
    const RB_STATUS = {
        pending:              { label: 'Pending',              cls: 'rb-b-pending',   hint: 'Advance recorded — not yet sent to the client.' },
        sent_to_client:       { label: 'Sent to Client',       cls: 'rb-b-sent',      hint: 'Reimbursement request has been sent to the client.' },
        partially_reimbursed: { label: 'Partially Reimbursed', cls: 'rb-b-partial',   hint: 'Client has paid back part of the advance.' },
        reimbursed:           { label: 'Reimbursed',           cls: 'rb-b-done',      hint: 'Client has fully paid the owner/admin back.' },
        cancelled:            { label: 'Cancelled',            cls: 'rb-b-cancelled', hint: 'No longer being claimed from the client.' },
    };
    const RB_STATUS_ORDER = ['pending', 'sent_to_client', 'partially_reimbursed', 'reimbursed', 'cancelled'];

    // Suggestions only — the category box is free text, so anything already
    // used is offered from then on (same idea as the Overhead category box).
    const RB_CAT_PRESETS = [
        'Permits & Government Fees', 'Materials', 'Transportation & Delivery',
        'Professional Fees', 'Printing & Documents', 'Labor', 'Equipment Rental',
        'Utilities', 'Meals & Representation', 'Miscellaneous'
    ];

    // ── Small helpers ──────────────────────────────────────────────
    function _rbUid() {
        return (typeof _uid === 'function' ? _uid() : null)
            || window.currentDataUserId
            || (typeof currentUser !== 'undefined' && currentUser && currentUser.uid)
            || null;
    }
    function _rbEmail() {
        return (typeof auth !== 'undefined' && auth.currentUser && auth.currentUser.email) || '';
    }
    function _rbEsc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function _rbAmt(n) {
        const v = parseFloat(n);
        if (isNaN(v)) return '₱0.00';
        return '₱' + v.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    function _rbNum(v) {
        const n = parseFloat(String(v == null ? '' : v).replace(/,/g, ''));
        return isNaN(n) ? 0 : n;
    }
    // Only http(s) URLs (our signed/public uploads links) may reach an href/src.
    function _rbSafeUrl(u) {
        const s = String(u == null ? '' : u).trim();
        return /^https?:\/\//i.test(s) ? s : '';
    }
    // 'YYYY-MM-DD' → local Date. Built from parts on purpose: new Date(str)
    // parses as UTC and PH (UTC+8) would render the previous day.
    function _rbParseDay(s) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
        return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
    }
    // Local date key — never toISOString().slice(0,10) (see CLAUDE.md).
    function _rbTodayKey(d) {
        const t = d || new Date();
        return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
    }
    function _rbDay(s) {
        const d = _rbParseDay(s);
        return d ? d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
    }
    function _rbTs(ts) {
        if (!ts) return '—';
        const d = ts.toDate ? ts.toDate() : new Date(ts);
        if (isNaN(d)) return '—';
        return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
             + ' · ' + d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
    }
    function _rbToast(msg, type) {
        const el = document.getElementById('expNotification');
        if (!el) { if (type === 'error') alert(msg); return; }
        el.textContent = msg;
        el.className = 'exp-notification' + (type === 'error' ? ' error' : '');
        el.style.display = 'block';
        setTimeout(() => { el.style.display = 'none'; }, 3500);
    }
    function _rbVal(id) {
        const el = document.getElementById(id);
        return el ? String(el.value || '').trim() : '';
    }
    function _rbSet(id, html) {
        const el = document.getElementById(id);
        if (el) el.innerHTML = html;
    }
    function _rbRow(id) { return _rbRows.find(r => r.id === id) || null; }
    function _rbStatusMeta(s) { return RB_STATUS[s] || RB_STATUS.pending; }
    function _rbBadge(s) {
        const m = _rbStatusMeta(s);
        return '<span class="rb-badge ' + m.cls + '">' + _rbEsc(m.label) + '</span>';
    }
    // What the client still owes on this record. Cancelled records are not
    // being claimed, and a fully reimbursed one is settled.
    function _rbOutstanding(r) {
        if (r.status === 'reimbursed' || r.status === 'cancelled') return 0;
        return Math.max(0, _rbNum(r.amount) - _rbNum(r.amountReimbursed));
    }
    function _rbPaidBack(r) {
        if (r.status === 'reimbursed') return _rbNum(r.amount);
        if (r.status === 'cancelled')  return 0;
        return Math.min(_rbNum(r.amountReimbursed), _rbNum(r.amount));
    }
    function _rbClientLabel(r) {
        return r.clientName || r.clientEmail || '—';
    }
    function _rbFolder(id) { return _rbFolders.find(f => f.id === id) || null; }

    // Human-readable reference: RB-2026-0001. Derived from the records already
    // loaded, so it is a DISPLAY label — never a key, and two records created
    // in the same second on two devices could collide. `id` stays the identity.
    function _rbNextRefNo() {
        const year = new Date().getFullYear();
        let max = 0;
        _rbRows.forEach(r => {
            const m = /^RB-(\d{4})-(\d+)$/.exec(String(r.refNo || ''));
            if (m && +m[1] === year) max = Math.max(max, +m[2]);
        });
        return 'RB-' + year + '-' + String(max + 1).padStart(4, '0');
    }

    // ── Init ───────────────────────────────────────────────────────
    window.initReimbursementModule = function () {
        if (typeof db === 'undefined' || !_rbUid()) return;

        const t = document.getElementById('rbExpenseDate');
        if (t) t.max = _rbTodayKey();

        _rbFoldersReady = _rbLoadFolders();
        if (!_rbInitialized) {
            _rbInitialized = true;
            _rbSubscribe();
        } else {
            _rbRender();
        }
    };

    // Folders come from Project Control. Prefer the set the Expenses module has
    // already loaded (expFolders) so the picker matches the rest of the tab;
    // fetch them ourselves when the user landed here first.
    async function _rbLoadFolders() {
        const shared = (typeof expFolders !== 'undefined' && Array.isArray(expFolders)) ? expFolders : [];
        if (shared.length) {
            _rbFolders = shared.map(f => ({ id: f.id, name: f.name, clientEmail: f.clientEmail || '' }));
            _rbFillFolderSelects();
            return;
        }
        try {
            const snap = await db.collection('folders').where('userId', '==', _rbUid()).get();
            _rbFolders = snap.docs.map(d => {
                const v = d.data() || {};
                return { id: d.id, name: v.name || 'Untitled', clientEmail: v.clientEmail || '' };
            }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
        } catch (e) {
            console.warn('reimbursement: folders load', e.message || e);
            _rbFolders = [];
        }
        _rbFillFolderSelects();
    }

    function _rbFillFolderSelects() {
        [['rbFilterProject', 'All Projects'], ['rbFolderId', 'Select project…']].forEach(([id, ph]) => {
            const sel = document.getElementById(id);
            if (!sel) return;
            const cur = sel.value;
            sel.innerHTML = '<option value="">' + ph + '</option>'
                + _rbFolders.map(f => '<option value="' + _rbEsc(f.id) + '">' + _rbEsc(f.name) + '</option>').join('');
            if (cur && _rbFolders.some(f => f.id === cur)) sel.value = cur;
        });
    }

    function _rbSubscribe() {
        const uid = _rbUid();
        if (!uid) return;
        if (_rbUnsub) { _rbUnsub(); _rbUnsub = null; }

        const apply = (snap) => {
            _rbRows = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => !r.deletedAt);
            _rbRows.sort((a, b) => {
                const am = a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0;
                const bm = b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0;
                return bm - am;
            });
            _rbFillLookupSelects();
            _rbRender();
        };

        try {
            _rbUnsub = db.collection('reimbursements').where('userId', '==', uid)
                .onSnapshot(apply, (err) => {
                    console.warn('reimbursement onSnapshot error, falling back to .get():', err);
                    db.collection('reimbursements').where('userId', '==', uid).get()
                        .then(apply)
                        .catch(e => {
                            console.error('reimbursement fallback .get() error:', e);
                            _rbRenderError(e.message || String(e));
                        });
                });
        } catch (e) {
            console.error('_rbSubscribe error:', e);
            _rbRenderError(e.message || String(e));
        }
    }

    // Client + category filter options are built from the records themselves,
    // so a client typed by hand is filterable from then on.
    function _rbFillLookupSelects() {
        const clientSel = document.getElementById('rbFilterClient');
        if (clientSel) {
            const cur = clientSel.value;
            const seen = [];
            _rbRows.forEach(r => {
                const v = r.clientEmail || r.clientName;
                if (v && seen.indexOf(v) === -1) seen.push(v);
            });
            seen.sort((a, b) => String(a).localeCompare(String(b)));
            clientSel.innerHTML = '<option value="">All Clients</option>'
                + seen.map(v => '<option value="' + _rbEsc(v) + '">' + _rbEsc(v) + '</option>').join('');
            if (cur && seen.indexOf(cur) !== -1) clientSel.value = cur;
        }

        const catSel = document.getElementById('rbFilterCategory');
        const cats = Array.from(new Set(_rbRows.map(r => r.expenseCategory).filter(Boolean))).sort();
        if (catSel) {
            const cur = catSel.value;
            catSel.innerHTML = '<option value="">All Categories</option>'
                + cats.map(c => '<option value="' + _rbEsc(c) + '">' + _rbEsc(c) + '</option>').join('');
            if (cur && cats.indexOf(cur) !== -1) catSel.value = cur;
        }

        const dl = document.getElementById('rbCategoryList');
        if (dl) {
            const all = Array.from(new Set(RB_CAT_PRESETS.concat(cats))).sort();
            dl.innerHTML = all.map(c => '<option value="' + _rbEsc(c) + '"></option>').join('');
        }
    }

    // ── Filtering (the one set every card and the table read) ──────
    // The year switch (js/year-view.js). _rbRows stays whole: reference numbers count from it.
    // A record not paid back yet follows into the next year. From / To typed by hand win.
    function _rbSettledOn(r) {
        if (r.status !== 'reimbursed' && r.status !== 'cancelled') return null;
        const h = Array.isArray(r.history) ? r.history.filter(x => x && x.status === r.status && x.at) : [];
        return h.length ? h[h.length - 1].at : r.expenseDate;
    }
    function _rbInYear() {
        const yv = window.YearView;
        return yv && !_rbFrom && !_rbTo ? yv.split(_rbRows, r => r.expenseDate, _rbSettledOn) : { shown: _rbRows, hidden: [] };
    }
    function _rbFiltered() {
        return _rbInYear().shown.filter(r => {
            if (_rbFolderId && r.folderId !== _rbFolderId) return false;
            if (_rbClient && r.clientEmail !== _rbClient && r.clientName !== _rbClient) return false;
            if (_rbCategory && r.expenseCategory !== _rbCategory) return false;
            if (_rbStatus && (r.status || 'pending') !== _rbStatus) return false;
            const d = String(r.expenseDate || '');
            if (_rbFrom && (!d || d < _rbFrom)) return false;
            if (_rbTo   && (!d || d > _rbTo))   return false;
            if (_rbSearch) {
                const hay = [r.refNo, r.projectName, r.clientName, r.clientEmail, r.paidByName, r.paidBy,
                             r.expenseCategory, r.description, r.notes, r.remarks]
                    .join(' ').toLowerCase();
                if (hay.indexOf(_rbSearch) === -1) return false;
            }
            return true;
        });
    }

    // ── Filter handlers ────────────────────────────────────────────
    window.rbOnProjectFilter  = function (v) { _rbFolderId = v || ''; _rbRender(); };
    window.rbOnClientFilter   = function (v) { _rbClient   = v || ''; _rbRender(); };
    window.rbOnCategoryFilter = function (v) { _rbCategory = v || ''; _rbRender(); };
    window.rbOnStatusFilter   = function (v) { _rbStatus   = v || ''; _rbRender(); };
    window.rbOnFromFilter     = function (v) { _rbFrom     = v || ''; _rbRender(); };
    window.rbOnToFilter       = function (v) { _rbTo       = v || ''; _rbRender(); };
    window.rbOnSearch         = function (v) { _rbSearch   = String(v || '').trim().toLowerCase(); _rbRender(); };
    window.rbClearFilters = function () {
        _rbFolderId = _rbClient = _rbCategory = _rbStatus = _rbFrom = _rbTo = _rbSearch = '';
        ['rbFilterProject', 'rbFilterClient', 'rbFilterCategory', 'rbFilterStatus',
         'rbFilterFrom', 'rbFilterTo', 'rbSearchInput'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        _rbRender();
    };

    // ── Render ─────────────────────────────────────────────────────
    function _rbRenderError(msg) {
        _rbSet('rbTableBody',
            '<tr><td colspan="12" class="rb-empty">Could not load reimbursements: ' + _rbEsc(msg) + '</td></tr>');
    }

    // Tracking totals for a set of records. The KPI cards and the Print All
    // document both read this, so a printout can never disagree with the screen.
    // Cancelled records are not being claimed: they stay out of Total Advanced.
    function _rbTotals(rows) {
        const t = { advanced: 0, outstanding: 0, back: 0, cancelled: 0, cancelledAmt: 0 };
        rows.forEach(r => {
            if (r.status === 'cancelled') { t.cancelled++; t.cancelledAmt += _rbNum(r.amount); }
            else t.advanced += _rbNum(r.amount);
            t.outstanding += _rbOutstanding(r);
            t.back        += _rbPaidBack(r);
        });
        return t;
    }

    function _rbRender() {
        const rows = _rbFiltered();
        const t = _rbTotals(rows);
        const inYear = _rbInYear(), all = inYear.shown.length;
        const note = window.YearView ? window.YearView.note(inYear, 'record', 'records') : '';
        const noteRow = note ? '<tr><td colspan="12">' + note + '</td></tr>' : '';

        _rbSet('rbKpiAdvanced',    _rbAmt(t.advanced));
        _rbSet('rbKpiOutstanding', _rbAmt(t.outstanding));
        _rbSet('rbKpiBack',        _rbAmt(t.back));
        _rbSet('rbKpiCount',       String(rows.length));
        _rbSet('rbKpiCountSub',    rows.length === all
            ? (inYear.hidden.length ? 'in ' + window.YearView.year() : 'all records')
            : 'of ' + all + ' record' + (all === 1 ? '' : 's'));

        if (!rows.length) {
            _rbSet('rbTableBody', '<tr><td colspan="12" class="rb-empty">'
                + (all
                    ? 'No reimbursement records match these filters.'
                    : 'No reimbursement records yet. Click <strong>+ New Reimbursement</strong> to record an expense you advanced for a client.')
                + '</td></tr>' + noteRow);
            return;
        }

        _rbSet('rbTableBody', rows.map(_rbRowHtml).join('') + noteRow);
        if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
    }

    function _rbRowHtml(r) {
        const id      = _rbEsc(r.id);
        const paid    = _rbPaidBack(r);
        const out     = _rbOutstanding(r);
        const partial = r.status === 'partially_reimbursed' && paid > 0;
        const desc    = String(r.description || '—');
        const receipt = _rbSafeUrl(r.receiptUrl);

        return '<tr>'
            + '<td data-label="Reimbursement ID"><span class="rb-ref">' + _rbEsc(r.refNo || '—') + '</span>'
            +   (receipt ? ' <i data-lucide="paperclip" class="rb-clip" title="Receipt attached"></i>' : '') + '</td>'
            + '<td data-label="Project">' + _rbEsc(r.projectName || (_rbFolder(r.folderId) || {}).name || '—') + '</td>'
            + '<td data-label="Client">' + _rbEsc(_rbClientLabel(r)) + '</td>'
            + '<td data-label="Owner/Admin">' + _rbEsc(r.paidByName || r.paidBy || '—') + '</td>'
            + '<td data-label="Category">' + _rbEsc(r.expenseCategory || '—') + '</td>'
            + '<td data-label="Description"><span class="rb-desc" title="' + _rbEsc(desc) + '">' + _rbEsc(desc) + '</span></td>'
            + '<td data-label="Amount" class="rb-num"><span class="rb-amt">' + _rbAmt(r.amount) + '</span>'
            +   (partial ? '<span class="rb-sub">' + _rbAmt(paid) + ' back · ' + _rbAmt(out) + ' left</span>' : '') + '</td>'
            + '<td data-label="Expense Date">' + _rbEsc(_rbDay(r.expenseDate)) + '</td>'
            + '<td data-label="Date Recorded">' + _rbEsc(_rbTs(r.createdAt)) + '</td>'
            + '<td data-label="Status">' + _rbBadge(r.status) + '</td>'
            + '<td data-label="Remarks"><span class="rb-desc" title="' + _rbEsc(r.remarks || r.notes || '') + '">'
            +   _rbEsc(r.remarks || r.notes || '—') + '</span></td>'
            + '<td data-label="Actions" class="rb-actions-cell">'
            +   '<button class="rb-icon-btn" title="View details" onclick="rbOpenDetail(\'' + id + '\')"><i data-lucide="eye"></i></button>'
            +   '<button class="rb-icon-btn" title="Edit" onclick="rbOpenForm(\'' + id + '\')"><i data-lucide="pencil"></i></button>'
            +   '<button class="rb-icon-btn" title="Update status" onclick="rbOpenStatus(\'' + id + '\')"><i data-lucide="refresh-cw"></i></button>'
            +   '<button class="rb-icon-btn" title="' + (_rbOutstanding(r) > 0 && r.status !== 'cancelled' ? 'Print invoice' : 'Print receipt')
            +     '" onclick="rbPrintInvoice(\'' + id + '\')"><i data-lucide="printer"></i></button>'
            + '</td>'
            + '</tr>';
    }

    // ── Create / Edit form ─────────────────────────────────────────
    window.rbOpenForm = async function (id) {
        const modal = document.getElementById('rbFormModal');
        if (!modal) return;
        const r = id ? _rbRow(id) : null;

        _rbReceiptPending = null;
        // The project picker (and the project-name snapshot taken on save) needs
        // the folder list — wait for the in-flight fetch rather than opening a
        // form with an empty dropdown.
        if (!_rbFolders.length) {
            try { await (_rbFoldersReady || (_rbFoldersReady = _rbLoadFolders())); } catch (e) { /* handled inside */ }
        }
        _rbFillFolderSelects();
        _rbFillLookupSelects();

        document.getElementById('rbEditingId').value = r ? r.id : '';
        _rbSet('rbFormTitle', r ? 'Edit Reimbursement' : 'New Reimbursement');
        _rbSet('rbFormRef', r ? _rbEsc(r.refNo || '') : _rbEsc(_rbNextRefNo()));
        if (window.InputtedBy) InputtedBy.mark('rbFormRef', r || null);   // 0147: who entered it

        const set = (fid, v) => { const el = document.getElementById(fid); if (el) el.value = v == null ? '' : v; };
        set('rbFolderId',        r ? (r.folderId || '') : '');
        set('rbClientName',      r ? (r.clientName || '') : '');
        set('rbClientEmail',     r ? (r.clientEmail || '') : '');
        set('rbExpenseCategory', r ? (r.expenseCategory || '') : '');
        set('rbDescription',     r ? (r.description || '') : '');
        set('rbAmount',          r ? (r.amount != null ? r.amount : '') : '');
        set('rbExpenseDate',     r ? (r.expenseDate || '') : window.YearView ? window.YearView.defaultDay(_rbTodayKey()) : _rbTodayKey());
        if (window.YearView) { if (r) window.YearView.clearHint('rbExpenseDate'); else window.YearView.dateHint('rbExpenseDate'); }
        set('rbNotes',           r ? (r.notes || '') : '');
        set('rbReceiptUrl',      r ? (r.receiptUrl || '') : '');
        set('rbReceiptName',     r ? (r.receiptName || '') : '');

        // Paid by = the owner/admin (architect) who advanced the money. Defaults
        // to the signed-in account; editable because the record is sometimes
        // encoded after the fact.
        set('rbPaidByName', r ? (r.paidByName || '') : ((typeof currentUser !== 'undefined' && currentUser && currentUser.displayName) || ''));
        set('rbPaidBy',     r ? (r.paidBy || '') : _rbEmail());

        // Status is set here only on create (always Pending); afterwards it moves
        // through the Update Status dialog so every change lands in the history.
        const statusBox = document.getElementById('rbInitialStatusBox');
        if (statusBox) statusBox.style.display = r ? 'none' : 'block';

        _rbPaintReceiptPreview(r ? r.receiptUrl : '', r ? r.receiptName : '');
        modal.style.display = 'flex';
        if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
    };

    window.rbCloseForm = function () {
        const modal = document.getElementById('rbFormModal');
        if (modal) modal.style.display = 'none';
        _rbReceiptPending = null;
    };

    // Selecting a project pre-fills the client from the folder (the BOQ contact),
    // without overwriting a client the user already typed.
    window.rbOnFolderChange = function (folderId) {
        const f = _rbFolder(folderId);
        const emailEl = document.getElementById('rbClientEmail');
        if (f && emailEl && !emailEl.value) emailEl.value = f.clientEmail || '';
    };

    window.rbPickReceipt = function (input) {
        const file = input && input.files && input.files[0];
        if (!file) return;
        if (file.size > 10 * 1024 * 1024) {
            _rbToast('Receipt is larger than 10MB — please attach a smaller file.', 'error');
            input.value = '';
            return;
        }
        _rbReceiptPending = { file };
        document.getElementById('rbReceiptName').value = file.name;
        _rbPaintReceiptPreview(URL.createObjectURL(file), file.name, true);
    };

    window.rbClearReceipt = function () {
        _rbReceiptPending = null;
        const f = document.getElementById('rbReceiptFile');
        if (f) f.value = '';
        document.getElementById('rbReceiptUrl').value = '';
        document.getElementById('rbReceiptName').value = '';
        _rbPaintReceiptPreview('', '');
    };

    function _rbIsPdf(url, name) {
        return /\.pdf($|\?)/i.test(String(name || '')) || /\.pdf($|\?)/i.test(String(url || ''));
    }

    function _rbPaintReceiptPreview(url, name, isLocal) {
        const box = document.getElementById('rbReceiptPreview');
        if (!box) return;
        // A blob: URL is our own freshly-picked file; stored URLs go through the
        // http(s) guard and are signed at use time by the shim (§11b).
        const safe = isLocal ? String(url || '') : _rbSafeUrl(url);
        if (!safe) { box.innerHTML = '<span class="rb-hint">No receipt attached.</span>'; return; }
        box.innerHTML = (_rbIsPdf(safe, name)
                ? '<div class="rb-thumb rb-thumb-pdf">PDF</div>'
                : '<img class="rb-thumb" src="' + _rbEsc(safe) + '" alt="receipt">')
            + '<div class="rb-thumb-meta">'
            +   '<span class="rb-thumb-name">' + _rbEsc(name || 'Receipt') + '</span>'
            +   '<button type="button" class="rb-link-btn" onclick="rbClearReceipt()">Remove</button>'
            + '</div>';
    }

    window.rbSaveForm = async function (e) {
        if (e) e.preventDefault();
        if (typeof db === 'undefined' || !_rbUid()) return;

        const editingId  = _rbVal('rbEditingId');
        const folderId   = _rbVal('rbFolderId');
        const clientName = _rbVal('rbClientName');
        const clientEmail= _rbVal('rbClientEmail');
        const category   = _rbVal('rbExpenseCategory');
        const description= _rbVal('rbDescription');
        const amount     = _rbNum(_rbVal('rbAmount'));
        const expenseDate= _rbVal('rbExpenseDate');
        const notes      = _rbVal('rbNotes');
        const paidBy     = _rbVal('rbPaidBy');
        const paidByName = _rbVal('rbPaidByName');

        if (!folderId)   { _rbToast('Please select a project.', 'error'); return; }
        if (!clientName && !clientEmail) { _rbToast('Please enter the client name or email.', 'error'); return; }
        if (!category)   { _rbToast('Please enter an expense category.', 'error'); return; }
        if (!description){ _rbToast('Please enter a description.', 'error'); return; }
        if (!(amount > 0)) { _rbToast('Please enter an amount greater than zero.', 'error'); return; }
        if (!expenseDate){ _rbToast('Please select the expense date.', 'error'); return; }
        if (expenseDate > _rbTodayKey()) { _rbToast('Expense date cannot be in the future.', 'error'); return; }

        // Editing a record that is no longer in the loaded set (deleted elsewhere,
        // or the list reloaded under us) must NOT silently fall through to
        // "create" — that would leave a duplicate advance in the tracker.
        const existing = editingId ? _rbRow(editingId) : null;
        if (editingId && !existing) {
            _rbToast('That record is no longer available — reopen it from the list.', 'error');
            return;
        }

        const btn = document.getElementById('rbSaveBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }

        try {
            let receiptUrl  = _rbVal('rbReceiptUrl');
            let receiptName = _rbVal('rbReceiptName');
            if (_rbReceiptPending && _rbReceiptPending.file) {
                const file = _rbReceiptPending.file;
                const ext  = (file.name.split('.').pop() || 'jpg').toLowerCase();
                const ref  = window.storage.ref('reimbursementReceipts/' + _rbUid() + '_' + Date.now() + '.' + ext);
                await ref.put(file);
                receiptUrl  = await ref.getDownloadURL();
                receiptName = file.name;
            }

            const payload = {
                userId: _rbUid(),
                folderId,
                projectName: (_rbFolder(folderId) || {}).name || (existing && existing.projectName) || '',
                clientName, clientEmail,
                paidBy, paidByName,
                expenseCategory: category,
                description,
                amount,
                expenseDate,
                receiptUrl, receiptName,
                notes,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            };

            if (existing) {
                // Append-only edit trail — same convention as overhead_expenses.history.
                const history = Array.isArray(existing.history) ? existing.history.slice() : [];
                const changed = [];
                ['folderId', 'clientName', 'clientEmail', 'paidBy', 'paidByName',
                 'expenseCategory', 'description', 'amount', 'expenseDate', 'notes', 'receiptUrl'].forEach(f => {
                    const a = existing[f] == null ? '' : existing[f];
                    const b = payload[f]  == null ? '' : payload[f];
                    if (String(a) !== String(b)) changed.push(f);
                });
                if (changed.length) {
                    history.push({ at: new Date().toISOString(), by: _rbEmail(), status: existing.status || 'pending',
                                   note: 'Edited: ' + changed.join(', ') });
                }
                await db.collection('reimbursements').doc(existing.id).update({ ...payload, history });
                _rbToast('Reimbursement record updated.');
            } else {
                const refNo = _rbNextRefNo();
                await db.collection('reimbursements').add({
                    ...payload,
                    refNo,
                    // Every new record starts as Pending — an advance has been
                    // recorded but nothing has been claimed from the client yet.
                    status: 'pending',
                    amountReimbursed: 0,
                    remarks: '',
                    history: [{ at: new Date().toISOString(), by: _rbEmail(), status: 'pending',
                                note: 'Reimbursement recorded' }],
                    createdBy: _rbEmail(),
                    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                });
                _rbToast('Reimbursement ' + refNo + ' recorded.');
            }

            window.rbCloseForm();
        } catch (err) {
            console.error('rbSaveForm:', err);
            _rbToast('Error saving reimbursement: ' + (err.message || err), 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Save Record'; }
        }
    };

    // ── Detail drawer ──────────────────────────────────────────────
    window.rbOpenDetail = function (id) {
        const r = _rbRow(id);
        const drawer = document.getElementById('rbDetailDrawer');
        if (!r || !drawer) return;

        const receipt = _rbSafeUrl(r.receiptUrl);
        const paid    = _rbPaidBack(r);
        const out     = _rbOutstanding(r);

        const line = (label, value) =>
            '<div class="rb-dl-row"><span class="rb-dl-k">' + _rbEsc(label) + '</span>'
            + '<span class="rb-dl-v">' + (value || '—') + '</span></div>';

        const history = (Array.isArray(r.history) ? r.history.slice() : []).reverse();
        const historyHtml = history.length
            ? history.map(h =>
                '<li class="rb-hist-item">'
                + '<span class="rb-hist-dot"></span>'
                + '<div><div class="rb-hist-note">' + _rbEsc(h.note || _rbStatusMeta(h.status).label) + '</div>'
                + '<div class="rb-hist-meta">' + _rbEsc(_rbTs(h.at))
                + (h.by ? ' · ' + _rbEsc(String(h.by).split('@')[0]) : '') + '</div></div>'
                + '</li>').join('')
            : '<li class="rb-hist-item"><span class="rb-hist-dot"></span><div class="rb-hist-note">No history recorded.</div></li>';

        _rbSet('rbDetailBody',
            '<div class="rb-d-head">'
            +   '<div><div class="rb-d-ref">' + _rbEsc(r.refNo || '—') + '</div>'
            +     '<div class="rb-d-amt">' + _rbAmt(r.amount) + '</div></div>'
            +   _rbBadge(r.status)
            + '</div>'
            + '<div class="rb-d-hint">' + _rbEsc(_rbStatusMeta(r.status).hint) + '</div>'

            + '<div class="rb-d-section">Project</div>'
            + line('Project', _rbEsc(r.projectName || (_rbFolder(r.folderId) || {}).name || '—'))

            + '<div class="rb-d-section">Client</div>'
            + line('Name', _rbEsc(r.clientName || '—'))
            + line('Email', _rbEsc(r.clientEmail || '—'))

            + '<div class="rb-d-section">Paid by (Owner/Admin)</div>'
            + line('Name', _rbEsc(r.paidByName || '—'))
            + line('Email', _rbEsc(r.paidBy || '—'))

            + '<div class="rb-d-section">Expense</div>'
            + line('Category', _rbEsc(r.expenseCategory || '—'))
            + line('Description', _rbEsc(r.description || '—'))
            + line('Amount advanced', _rbAmt(r.amount))
            + line('Reimbursed so far', _rbAmt(paid))
            + line('Still to reimburse', _rbAmt(out))
            + line('Expense date', _rbEsc(_rbDay(r.expenseDate)))

            + '<div class="rb-d-section">Receipt / Invoice</div>'
            + (receipt
                ? '<div class="rb-d-receipt">'
                  + (_rbIsPdf(receipt, r.receiptName)
                      ? '<div class="rb-thumb rb-thumb-pdf">PDF</div>'
                      : '<img class="rb-thumb rb-thumb-lg" src="' + _rbEsc(receipt) + '" alt="receipt">')
                  + '<a class="rb-link-btn" href="' + _rbEsc(receipt) + '" target="_blank" rel="noopener">Open '
                  + _rbEsc(r.receiptName || 'receipt') + ' →</a></div>'
                : '<div class="rb-hint">No receipt attached.</div>')

            + '<div class="rb-d-section">Notes</div>'
            + '<div class="rb-d-notes">' + _rbEsc(r.notes || '—') + '</div>'
            + line('Latest remark', _rbEsc(r.remarks || '—'))

            + '<div class="rb-d-section">Record</div>'
            + (window.InputtedBy ? line('Inputted By', _rbEsc(InputtedBy.text(r))) : '')   // 0147
            + line('Created', _rbEsc(_rbTs(r.createdAt)) + (r.createdBy ? ' · ' + _rbEsc(String(r.createdBy).split('@')[0]) : ''))
            + line('Last updated', _rbEsc(_rbTs(r.updatedAt)))

            + '<div class="rb-d-section">Status history</div>'
            + '<ul class="rb-hist">' + historyHtml + '</ul>'
        );

        const editBtn = document.getElementById('rbDetailEditBtn');
        const stBtn   = document.getElementById('rbDetailStatusBtn');
        const prBtn   = document.getElementById('rbDetailPrintBtn');
        if (editBtn) editBtn.onclick = function () { window.rbCloseDetail(); window.rbOpenForm(r.id); };
        if (stBtn)   stBtn.onclick   = function () { window.rbCloseDetail(); window.rbOpenStatus(r.id); };
        // Label follows the document the record will actually produce.
        if (prBtn) {
            prBtn.textContent = (_rbOutstanding(r) > 0 && r.status !== 'cancelled') ? 'Print Invoice' : 'Print Receipt';
            prBtn.onclick = function () { window.rbPrintInvoice(r.id); };
        }

        drawer.style.display = 'flex';
        if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
    };

    window.rbCloseDetail = function () {
        const d = document.getElementById('rbDetailDrawer');
        if (d) d.style.display = 'none';
    };

    // ── Invoice / Receipt document ─────────────────────────────────
    // A PRINT-ONLY document for one advance. It writes nothing: no invoice
    // row, no payment, no accounting entry, no status change — the isolation
    // of this module (CLAUDE.md) is the feature, and a printed page must not
    // become a back door into the money model. Everything below is rendered
    // from the record already on screen.
    //
    // The same button produces one of two documents, because a reimbursement
    // record means different things at different points in its life:
    //   • still owed  → INVOICE  (a claim on the client)
    //   • paid back   → RECEIPT  (an acknowledgement of settlement)
    window.rbPrintInvoice = async function (id) {
        const r = _rbRow(id);
        if (!r) { _rbToast('Record not found.', 'error'); return; }

        const esc = _rbEsc;
        const amount   = _rbNum(r.amount);
        const paidBack = _rbPaidBack(r);
        const balance  = _rbOutstanding(r);
        const settled  = r.status === 'reimbursed' || (balance <= 0 && paidBack > 0);
        const cancelled = r.status === 'cancelled';
        const meta     = _rbStatusMeta(r.status);

        const docKind = cancelled ? 'Cancelled Record' : settled ? 'Reimbursement<br>Receipt' : 'Reimbursement<br>Invoice';
        const kicker  = cancelled ? 'Hindi na sinisingil'
                      : settled   ? 'Resibo ng Bayad-Balik'
                                  : 'Singil para sa Bayad-Balik';

        const bizName = (typeof _defaults !== 'undefined' && _defaults && _defaults.businessName)    || "DAC's Building Design Services";
        const bizAddr = (typeof _defaults !== 'undefined' && _defaults && _defaults.businessAddress) || '';
        const bizTin  = (typeof _defaults !== 'undefined' && _defaults && _defaults.businessTin)     || '';

        const refNo   = r.refNo || '—';
        const today   = new Date().toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });
        const project = r.projectName || (_rbFolder(r.folderId) || {}).name || '—';
        const payer   = r.paidByName || r.paidBy || '—';

        // Sign the stored receipt so it renders inside the popup, which has no
        // access to the signing layer in supabase-config.js. Best-effort: a
        // failure downgrades to a "on file" line rather than a broken image.
        let receiptImg = '';
        const rcptUrl = _rbSafeUrl(r.receiptUrl);
        if (rcptUrl) {
            let shown = '';
            try {
                shown = window.dacsSignedUrl ? await window.dacsSignedUrl(rcptUrl) : rcptUrl;
            } catch (e) { console.warn('receipt sign failed:', e.message || e); }
            const isPdf = /\.pdf($|\?)/i.test(r.receiptName || '') || /\.pdf($|\?)/i.test(rcptUrl);
            receiptImg = '<div class="ws-box" style="margin-top:22px;">'
                + '<div class="ws-lbl ws-sec">Katibayan / Supporting receipt</div>'
                + (shown && !isPdf
                    ? '<img src="' + esc(shown) + '" alt="" style="max-width:100%;max-height:70mm;object-fit:contain;display:block;" onerror="this.style.display=\'none\'">'
                    : '<div class="ws-note-t">' + esc(r.receiptName || 'Receipt') + ' &mdash; on file with this record.</div>')
                + '</div>';
        }

        const w = window.open('', '_blank', 'width=920,height=1180');
        if (!w) { _rbToast('Please allow pop-ups to print the document.', 'error'); return; }

        w.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${settled ? 'Reimbursement Receipt' : 'Reimbursement Invoice'} — ${esc(refNo)}</title>
<style>${window.dacsStatementCSS()}</style>
</head>
<body>
<div class="page">
${window.dacsStatementHead({
    title: docKind,
    kicker: kicker,
    bizName, bizAddr, bizTin,
    meta: [
        { k: 'Reference No.', v: refNo },
        { k: 'Petsa / Date',  v: today }
    ]
})}
  <div class="ws-band" style="grid-template-columns:1.4fr 1.4fr 1.2fr 1fr;">
    <div>
      <div class="ws-lbl">Kliyente / Client</div>
      <div class="ws-band-v">${esc(_rbClientLabel(r))}</div>
      ${r.clientEmail ? `<div class="ws-band-s">${esc(r.clientEmail)}</div>` : ''}
    </div>
    <div>
      <div class="ws-lbl">Proyekto / Project</div>
      <div class="ws-band-v sm">${esc(project)}</div>
    </div>
    <div>
      <div class="ws-lbl">Inunang bayad ni / Advanced by</div>
      <div class="ws-band-v sm">${esc(payer)}</div>
    </div>
    <div>
      <div class="ws-lbl">Katayuan / Status</div>
      <div><span class="${window.dacsStatusPillClass(settled ? 'completed' : cancelled ? 'over' : meta.label)}">${esc(meta.label)}</span></div>
    </div>
  </div>

  <div class="ws-body">
    <div class="ws-lbl ws-sec">Ginastos / Expense advanced for the client</div>
    <table class="ws-tbl">
      <thead>
        <tr>
          <th>Deskripsyon / Description</th>
          <th style="width:150px;">Kategorya / Category</th>
          <th style="width:110px;" class="ws-c">Petsa</th>
          <th style="width:120px;" class="ws-r">Halaga</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>${esc(r.description || '—')}</td>
          <td>${esc(r.expenseCategory || '—')}</td>
          <td class="ws-c">${esc(_rbDay(r.expenseDate))}</td>
          <td class="ws-r ws-amt">${_rbAmt(amount)}</td>
        </tr>
      </tbody>
    </table>

    <div class="ws-tot-wrap">
      <div class="ws-tot">
        <div class="ws-tot-row"><span>Inunang bayad / Total advanced</span><b>${_rbAmt(amount)}</b></div>
        <div class="ws-tot-row rule"><span>Naibalik na / Reimbursed to date</span><b>${_rbAmt(paidBack)}</b></div>
        <div class="ws-grand">
          <span class="l">${cancelled ? 'Hindi sinisingil / Not claimed'
                          : settled   ? 'Bayad na / Fully settled'
                                      : 'Babayaran / Balance due'}</span>
          <span class="v">${_rbAmt(cancelled ? 0 : balance)}</span>
        </div>
      </div>
    </div>
  </div>
${receiptImg}
${(r.remarks || r.notes) ? `
  <div class="ws-box" style="margin-top:22px;">
    <div class="ws-lbl ws-sec">Paalala / Remarks</div>
    <div class="ws-note-t">${esc(r.remarks || r.notes)}</div>
  </div>` : ''}

  <div class="ws-note">
    <div class="ws-note-t">
      <strong>Tracking document only.</strong> This records money the owner/admin advanced on the
      client&rsquo;s behalf and whether it has been paid back. It is not a project billing document:
      it does not form part of the project cost, budget, accomplishment or any accounting entry,
      and issuing it changes nothing in the record.
    </div>
  </div>

  <div style="flex:1;min-height:12px;"></div>
${window.dacsStatementSigns([
    { label: 'Inihanda ni / Prepared by', name: payer === '—' ? '' : payer },
    { label: settled ? 'Kinumpirma ni / Confirmed by' : 'Tinanggap ni / Received by', name: r.clientName || '' }
])}
${window.dacsStatementFoot([bizName, bizAddr].filter(Boolean).join(' · '), refNo + ' · Pahina 1 / 1')}
</div>
${window.dacsStatementPrintScript()}
</body>
</html>`);
        w.document.close();
    };

    // ── Print All — one document for the filtered list ─────────────
    // Prints every record the current filters show: the same set the KPI cards
    // and the table read (_rbFiltered), with the same totals (_rbTotals). Pick a
    // project in the dropdown to print that project alone; on All Projects the
    // records are grouped by project, each with a subtotal.
    //
    // PRINT-ONLY, like rbPrintInvoice above: it writes nothing and is built
    // entirely from the records already loaded. The receipt photos follow the
    // summary on pages of their own (owner, 13 Dec 2026), so the summary page
    // itself still fits one sheet — see _rbReceiptPagesHtml below.
    window.rbPrintAll = async function () {
        const rows = _rbFiltered();
        if (!rows.length) { _rbToast('No records to print — change or clear the filters.', 'error'); return; }

        // Open the window now, while the click still counts: one opened after
        // the photo signing below would be stopped by the pop-up blocker.
        const w = window.open('', '_blank', 'width=920,height=1180');
        if (!w) { _rbToast('Please allow pop-ups to print the document.', 'error'); return; }
        w.document.write('<p style="font:14px Arial,sans-serif;padding:24px;color:#555">Preparing receipts…</p>');

        let html;
        try {
            html = await _rbPrintAllHtml(rows);
        } catch (err) {
            try { w.close(); } catch (_) {}
            _rbToast('Couldn’t prepare the print: ' + ((err && err.message) || err), 'error');
            return;
        }
        if (w.closed) return;
        w.document.open();
        w.document.write(html);
        w.document.close();
    };

    // Same filters, same year → same reference on every reprint (and the same
    // one in the Download PDF's file name).
    function _rbSummaryRef() {
        const seed = [_rbFolderId, _rbClient, _rbCategory, _rbStatus, _rbFrom, _rbTo, _rbSearch].join('|');
        return window.dacsStatementRef('RBS', seed === '||||||' ? 'ALL' : seed);
    }

    // The Print All document. opts.pdf: the same pages for Download PDF — no
    // print dialog, and each sheet exactly one A4 page (body.pdf rules below).
    async function _rbPrintAllHtml(rows, opts) {
        const pdf = !!(opts && opts.pdf);
        const esc = _rbEsc;
        const projectOf = r => r.projectName || (_rbFolder(r.folderId) || {}).name || 'No project';
        const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

        // Group by project. The screen lists newest first; a statement reads
        // oldest first, so each group runs by expense date.
        const groups = [];
        const byKey = {};
        rows.forEach(r => {
            const k = r.folderId || ('~' + projectOf(r));
            if (!byKey[k]) { byKey[k] = { name: projectOf(r), rows: [] }; groups.push(byKey[k]); }
            byKey[k].rows.push(r);
        });
        groups.sort((a, b) => String(a.name).localeCompare(String(b.name)));
        groups.forEach(g => g.rows.sort((a, b) =>
            String(a.expenseDate || '').localeCompare(String(b.expenseDate || ''))
            || String(a.refNo || '').localeCompare(String(b.refNo || ''))));
        const multi = groups.length > 1;

        const clients   = Array.from(new Set(rows.map(_rbClientLabel)));
        const oneClient = clients.length === 1 ? rows[0] : null;
        const tot       = _rbTotals(rows);

        const bizName = (typeof _defaults !== 'undefined' && _defaults && _defaults.businessName)    || "DAC's Building Design Services";
        const bizAddr = (typeof _defaults !== 'undefined' && _defaults && _defaults.businessAddress) || '';
        const bizTin  = (typeof _defaults !== 'undefined' && _defaults && _defaults.businessTin)     || '';

        const refNo = _rbSummaryRef();
        const today = new Date().toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });

        // Period: the date filter when one is set, otherwise the span of the records.
        let period;
        if (_rbFrom || _rbTo) {
            period = (_rbFrom ? _rbDay(_rbFrom) : 'Earliest') + ' – ' + (_rbTo ? _rbDay(_rbTo) : 'Latest');
        } else {
            const days = rows.map(r => String(r.expenseDate || '')).filter(Boolean).sort();
            period = !days.length ? '—'
                   : days[0] === days[days.length - 1] ? _rbDay(days[0])
                   : _rbDay(days[0]) + ' – ' + _rbDay(days[days.length - 1]);
        }

        // Filters the band above doesn't already state.
        const applied = [];
        if (_rbStatus)   applied.push('Status: ' + _rbStatusMeta(_rbStatus).label);
        if (_rbCategory) applied.push('Category: ' + _rbCategory);
        if (_rbSearch)   applied.push('Search: “' + _rbSearch + '”');

        const payers   = Array.from(new Set(rows.map(r => r.paidByName || r.paidBy).filter(Boolean)));
        const preparer = payers.length === 1 ? payers[0]
                       : ((typeof currentUser !== 'undefined' && currentUser && currentUser.displayName) || '');

        const rowHtml = r => {
            const cancelled = r.status === 'cancelled';
            const paid = _rbPaidBack(r);
            const sub  = [r.expenseCategory, oneClient ? '' : _rbClientLabel(r)].filter(Boolean).map(esc).join(' · ');
            return '<tr' + (cancelled ? ' class="rb-x"' : '') + '>'
                + '<td class="rb-ref">' + esc(r.refNo || '—') + '</td>'
                + '<td>' + esc(_rbDay(r.expenseDate)) + '</td>'
                + '<td>' + esc(r.description || '—') + (sub ? '<div class="rb-s">' + sub + '</div>' : '') + '</td>'
                + '<td>' + esc(_rbStatusMeta(r.status).label) + '</td>'
                + '<td class="ws-r ws-amt">' + _rbAmt(r.amount) + '</td>'
                + '<td class="ws-r">' + (cancelled ? '<span class="ws-muted">not claimed</span>' : _rbAmt(_rbOutstanding(r)))
                +   (!cancelled && r.status === 'partially_reimbursed' && paid > 0 ? '<div class="rb-s">' + _rbAmt(paid) + ' back</div>' : '')
                + '</td>'
                + '</tr>';
        };

        const body = groups.map(g => {
            const gt = _rbTotals(g.rows);
            return (multi
                    ? '<tr class="rb-grp"><td colspan="6">' + esc(g.name)
                      + '<span>' + plural(g.rows.length, 'record') + '</span></td></tr>'
                    : '')
                + g.rows.map(rowHtml).join('')
                + (multi
                    ? '<tr class="rb-gtot"><td colspan="4">Subtotal · ' + esc(g.name) + '</td>'
                      + '<td class="ws-r">' + _rbAmt(gt.advanced) + '</td>'
                      + '<td class="ws-r">' + _rbAmt(gt.outstanding) + '</td></tr>'
                    : '');
        }).join('');

        // Same records, same order as the table above.
        const receiptPages = await _rbReceiptPagesHtml(groups.reduce((a, g) => a.concat(g.rows), []), {
            multi, projectOf, refNo, pdf,
            foot: [bizName, bizAddr].filter(Boolean).join(' · ')
        });

        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Reimbursement Summary — ${esc(refNo)}</title>
<style>${window.dacsStatementCSS()}
table.ws-tbl td.rb-ref{font-weight:700;white-space:nowrap;}
.rb-s{font-size:10px;color:#7d7979;margin-top:2px;font-weight:400;}
table.ws-tbl tr.rb-grp td{padding:16px 0 6px;font-size:10px;font-weight:700;letter-spacing:.16em;
                          text-transform:uppercase;border-bottom:1px solid #201e1d;}
table.ws-tbl tr.rb-grp td span{float:right;color:#7d7979;letter-spacing:.1em;}
table.ws-tbl tbody tr.rb-gtot{border-top:1px solid #d7d3d3;border-bottom:none;}
table.ws-tbl tr.rb-gtot td{padding-top:8px;padding-bottom:12px;font-weight:700;}
table.ws-tbl tr.rb-gtot td:first-child{font-size:9px;letter-spacing:.16em;text-transform:uppercase;color:#605d5d;}
table.ws-tbl tr.rb-x td{color:#9b9797;}
table.ws-tbl tr.rb-x td.ws-amt{text-decoration:line-through;}
.rb-filt{font-size:10.5px;color:#605d5d;margin-top:10px;}
.rb-filt .ws-lbl{display:inline;margin-right:8px;}
.rb-rc-hd{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;
          border-bottom:2px solid #201e1d;padding-bottom:10px;margin-bottom:6mm;}
.rb-rc-h{font-size:18px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;line-height:1.1;}
.rb-rc-k{font-size:10px;font-weight:600;letter-spacing:.2em;text-transform:uppercase;color:#ec3013;margin-top:6px;}
.rb-rc-hd .ws-meta{text-align:right;margin-top:0;}
.rb-rc-row{display:grid;grid-template-columns:1fr 1fr;gap:6mm;margin-bottom:6mm;}
.rb-rc-card{border:1px solid #d7d3d3;padding:10px 12px 12px;min-width:0;}
.rb-rc-top{display:flex;justify-content:space-between;align-items:baseline;gap:10px;}
.rb-rc-ref{font-size:11px;font-weight:700;white-space:nowrap;}
.rb-rc-amt{font-size:11.5px;font-weight:700;white-space:nowrap;}
.rb-rc-sub{font-size:10px;color:#605d5d;margin-top:3px;line-height:1.4;
           white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.rb-rc-img{height:84mm;margin-top:8px;background:#f7f6f6;display:flex;align-items:center;
           justify-content:center;overflow:hidden;}
.rb-rc-img img{max-width:100%;max-height:100%;object-fit:contain;display:block;}
.rb-rc-miss{width:100%;height:100%;display:flex;align-items:center;justify-content:center;text-align:center;
            padding:14px;font-size:10.5px;line-height:1.5;color:#605d5d;}
.rb-rc-none{font-size:10.5px;color:#605d5d;line-height:1.6;}
.rb-rc-none .ws-lbl{display:inline;margin-right:8px;}
@media print{
  tr.rb-grp{break-after:avoid;page-break-after:avoid;}
  .rb-rc-page{break-before:page;page-break-before:always;}
  .rb-rc-row{break-inside:avoid;page-break-inside:avoid;}
}
/* Download PDF: each sheet one A4 page wide (794px) and a hair under one page
   tall (1118px), so the PDF maker never puts a blank page in front of the next. */
body.pdf{background:#fff;}
body.pdf .page{width:794px;min-height:1118px;margin:0;padding:72px 64px 56px;box-shadow:none;}
body.pdf .rb-rc-page{height:1118px;min-height:0;overflow:hidden;}
</style>
</head>
<body${pdf ? ' class="pdf"' : ''}>
<div class="page">
${window.dacsStatementHead({
    title: 'Reimbursement<br>Summary',
    kicker: 'Buod ng mga Bayad-Balik',
    bizName, bizAddr, bizTin,
    meta: [
        { k: 'Reference No.', v: refNo },
        { k: 'Petsa / Date',  v: today }
    ]
})}
  <div class="ws-band" style="grid-template-columns:1.4fr 1.4fr 1.3fr .8fr;">
    <div>
      <div class="ws-lbl">Proyekto / Project</div>
      <div class="ws-band-v sm">${multi ? 'All projects' : esc(groups[0].name)}</div>
      ${multi ? `<div class="ws-band-s">${plural(groups.length, 'project')}</div>` : ''}
    </div>
    <div>
      <div class="ws-lbl">Kliyente / Client</div>
      <div class="ws-band-v sm">${oneClient ? esc(_rbClientLabel(oneClient)) : 'Multiple clients'}</div>
      ${oneClient && oneClient.clientEmail && oneClient.clientName
          ? `<div class="ws-band-s">${esc(oneClient.clientEmail)}</div>`
          : (!oneClient ? `<div class="ws-band-s">${plural(clients.length, 'client')}</div>` : '')}
    </div>
    <div>
      <div class="ws-lbl">Saklaw / Period</div>
      <div class="ws-band-v sm">${esc(period)}</div>
    </div>
    <div>
      <div class="ws-lbl">Records</div>
      <div class="ws-band-v">${rows.length}</div>
      ${tot.cancelled ? `<div class="ws-band-s">${tot.cancelled} cancelled</div>` : ''}
    </div>
  </div>
${applied.length ? `  <div class="rb-filt"><span class="ws-lbl">Filtered by</span>${applied.map(esc).join(' · ')}</div>` : ''}

  <div class="ws-body">
    <div class="ws-lbl ws-sec">Mga ginastos / Expenses advanced for the client</div>
    <table class="ws-tbl">
      <thead>
        <tr>
          <th style="width:96px;">Ref. No.</th>
          <th style="width:86px;">Petsa</th>
          <th>Deskripsyon / Description</th>
          <th style="width:92px;">Status</th>
          <th style="width:100px;" class="ws-r">Halaga</th>
          <th style="width:100px;" class="ws-r">Balanse</th>
        </tr>
      </thead>
      <tbody>
${body}
      </tbody>
    </table>

    <div class="ws-tot-wrap">
      <div class="ws-tot">
        <div class="ws-tot-row"><span>Inunang bayad / Total advanced</span><b>${_rbAmt(tot.advanced)}</b></div>
        <div class="ws-tot-row rule"><span>Naibalik na / Reimbursed to date</span><b>${_rbAmt(tot.back)}</b></div>
        <div class="ws-grand">
          <span class="l">Babayaran / Balance due</span>
          <span class="v">${_rbAmt(tot.outstanding)}</span>
        </div>
        ${tot.cancelled ? `<div class="ws-tot-row"><span>Not included: ${plural(tot.cancelled, 'cancelled record')}</span><b class="ws-muted">${_rbAmt(tot.cancelledAmt)}</b></div>` : ''}
      </div>
    </div>
  </div>

  <div class="ws-note">
    <div class="ws-note-t">
      <strong>Tracking document only.</strong> This lists money the owner/admin advanced on the
      client&rsquo;s behalf and whether it has been paid back. It is not a project billing document:
      it does not form part of the project cost, budget, accomplishment or any accounting entry,
      and issuing it changes nothing in the records.
    </div>
  </div>

  <div style="flex:1;min-height:12px;"></div>
${window.dacsStatementSigns([
    { label: 'Inihanda ni / Prepared by', name: preparer },
    { label: 'Tinanggap ni / Received by', name: oneClient ? (oneClient.clientName || '') : '' }
])}
${window.dacsStatementFoot([bizName, bizAddr].filter(Boolean).join(' · '), refNo + ' · ' + plural(rows.length, 'record'))}
</div>
${receiptPages}
${pdf ? '' : window.dacsStatementPrintScript(0.85)}
</body>
</html>`;
    }

    // ── Receipt pages for Print All ────────────────────────────────
    // Each printed record's receipt photo, two to a row and four to a sheet, in
    // the table's order, after the summary page. The print window has no signing
    // layer (§11b), so the stored links are signed here first. A photo that
    // can't be signed or loaded prints as an "on file" line and a PDF receipt as
    // its file name — never a broken image. Records with no receipt are named at
    // the end. Each sheet is a .page of its own: dacsStatementPrintScript fits
    // only the FIRST .page, so these are never shrunk, and Download PDF draws
    // one PDF page per sheet. Returns '' when no record has a receipt.
    // o.pdf: photos are asked for with CORS, so the PDF maker may draw them.
    async function _rbReceiptPagesHtml(list, o) {
        const esc = _rbEsc;
        const items = await Promise.all(list.map(async (r) => {
            const url = _rbSafeUrl(r.receiptUrl);
            if (!url) return { r, url: '' };
            const isPdf = _rbIsPdf(url, r.receiptName);
            let shown = '';
            if (!isPdf) {
                try { shown = window.dacsSignedUrl ? await window.dacsSignedUrl(url) : url; }
                catch (e) { console.warn('receipt sign failed:', (e && e.message) || e); }
            }
            return { r, url, isPdf, shown };
        }));
        const withReceipt = items.filter(i => i.url);
        if (!withReceipt.length) return '';
        const without = items.filter(i => !i.url).map(i => i.r.refNo || '—');

        const card = (i) => {
            const r = i.r;
            const name = r.receiptName || 'Receipt';
            const sub = [_rbDay(r.expenseDate), r.description || '—',
                         o.multi ? o.projectOf(r) : '',
                         r.status === 'cancelled' ? 'Cancelled — not claimed' : '']
                .filter(Boolean).map(esc).join(' · ');
            const onFile = (why, hidden) => '<div class="rb-rc-miss"' + (hidden ? ' style="display:none;"' : '') + '>'
                + esc(name) + ' — on file with this record' + (why ? '<br>' + why : '') + '</div>';
            const body = i.isPdf ? onFile('PDF receipt, not shown on this page.')
                       : !i.shown ? onFile('The photo couldn’t be loaded for printing.')
                       : '<img src="' + esc(i.shown) + '" alt=""' + (o.pdf ? ' crossorigin="anonymous"' : '')
                         + ' onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\';">'
                         + onFile('The photo couldn’t be loaded for printing.', true);
            return '<div class="rb-rc-card">'
                + '<div class="rb-rc-top"><span class="rb-rc-ref">' + esc(r.refNo || '—') + '</span>'
                +   '<span class="rb-rc-amt">' + _rbAmt(r.amount) + '</span></div>'
                + '<div class="rb-rc-sub">' + sub + '</div>'
                + '<div class="rb-rc-img">' + body + '</div>'
                + '</div>';
        };
        const PER_SHEET = 4;
        const n = withReceipt.length, total = items.length;
        const sheetCount = Math.ceil(n / PER_SHEET);
        let out = '';
        for (let s = 0; s < sheetCount; s++) {
            const mine = withReceipt.slice(s * PER_SHEET, (s + 1) * PER_SHEET);
            let grid = '';
            for (let k = 0; k < mine.length; k += 2) {
                grid += '<div class="rb-rc-row">' + card(mine[k]) + (mine[k + 1] ? card(mine[k + 1]) : '') + '</div>';
            }
            const last = s === sheetCount - 1;
            out += `<div class="page rb-rc-page">
  <div class="rb-rc-hd">
    <div>
      <div class="rb-rc-h">Mga Resibo / Receipts</div>
      <div class="rb-rc-k">Katibayan ng mga ginastos</div>
    </div>
    <div class="ws-meta">Reference No. <strong>${esc(o.refNo)}</strong><br>${n} of ${total} record${total === 1 ? '' : 's'} with a receipt</div>
  </div>
${grid}
${last && without.length ? `  <div class="rb-rc-none"><span class="ws-lbl">Walang resibo / No receipt on file</span>${without.map(esc).join(', ')}</div>` : ''}
  <div style="flex:1;min-height:12px;"></div>
${window.dacsStatementFoot(o.foot, o.refNo + ' · Receipts ' + (s + 1) + ' / ' + sheetCount)}
</div>
`;
        }
        return out;
    }

    // ── Download PDF — the Print All document as a file ────────────
    // The same pages as Print All (the summary, then the receipt photos), saved
    // straight to a PDF instead of through the print dialog. Drawn in a hidden
    // same-origin iframe so the office's own CSS never touches them, one canvas
    // and one PDF page per sheet (a single tall picture can pass the browser's
    // canvas limit and come out blank). html2pdf.js is the library and URL the
    // Acknowledgement Receipt and petty-cash PDFs already use. Writes nothing.
    const RB_HTML2PDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
    let _rbPdfBusy = false;

    // A wait that has not answered in ms fails with code, so a hanging network
    // never leaves the button on "Preparing PDF…".
    function _rbWithin(p, ms, code) {
        let timer;
        return Promise.race([
            Promise.resolve(p).finally(() => clearTimeout(timer)),
            new Promise((ok, no) => { timer = setTimeout(() => no(new Error(code)), ms); })
        ]);
    }
    function _rbLoadHtml2pdf(win, doc) {
        if (win.html2pdf) return Promise.resolve();
        return _rbWithin(new Promise((ok, no) => {
            const s = doc.createElement('script');
            s.src = RB_HTML2PDF_URL;
            s.onload = () => (win.html2pdf ? ok() : no(new Error('PDF_LIBRARY')));
            s.onerror = () => no(new Error('PDF_LIBRARY'));
            doc.head.appendChild(s);
        }), 30000, 'PDF_LIBRARY');
    }
    // "Reimbursement Summary - <project> - RBS-2026-5583.pdf"
    function _rbPdfName(rows) {
        const folders = Array.from(new Set(rows.map(r => r.folderId || ('~' + (r.projectName || '')))));
        const project = folders.length === 1
            ? (rows[0].projectName || (_rbFolder(rows[0].folderId) || {}).name || '')
            : 'All projects';
        return ['Reimbursement Summary', project, _rbSummaryRef()].filter(Boolean).join(' - ')
            .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim() + '.pdf';
    }

    window.rbDownloadPdf = async function (btn) {
        if (_rbPdfBusy) return;
        const rows = _rbFiltered();
        if (!rows.length) { _rbToast('No records to download — change or clear the filters.', 'error'); return; }
        _rbPdfBusy = true;
        const label = btn ? btn.innerHTML : '';
        if (btn) { btn.disabled = true; btn.textContent = 'Preparing PDF…'; }
        let frame = null;
        try {
            const html = await _rbPrintAllHtml(rows, { pdf: true });
            frame = document.createElement('iframe');
            frame.setAttribute('aria-hidden', 'true');
            frame.setAttribute('tabindex', '-1');
            frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0';
            // The load event waits for the stylesheet and every photo.
            const loaded = new Promise(ok => frame.addEventListener('load', ok, { once: true }));
            frame.srcdoc = html;
            document.body.appendChild(frame);
            await _rbWithin(loaded, 60000, 'PDF_PAGE');
            const win = frame.contentWindow, doc = frame.contentDocument;
            try { await _rbWithin(doc.fonts.ready, 8000, 'FONTS'); } catch (_) { /* system font then */ }
            await _rbLoadHtml2pdf(win, doc);

            const sheets = [].slice.call(doc.querySelectorAll('.page'));
            if (!sheets.length) throw new Error('PDF_PAGE');
            const name = _rbPdfName(rows);
            // A summary longer than one sheet runs on to the next page without
            // cutting a row; the receipt sheets are one page each already.
            let worker = win.html2pdf().set({
                margin: 0,
                filename: name,
                image: { type: 'jpeg', quality: 0.95 },
                html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 },
                jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
                pagebreak: { mode: ['css'], avoid: ['tr', '.ws-tot-wrap', '.ws-note', '.ws-signs', '.rb-rc-row'] }
            }).from(sheets[0]).toPdf();
            sheets.slice(1).forEach(el => {
                worker = worker.get('pdf').then(p => { p.addPage(); }).from(el).toContainer().toCanvas().toPdf();
            });
            const blob = await worker.outputPdf('blob');

            // Saved from this page (not the iframe), like the petty-cash PDF.
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
            a.download = name;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => { try { URL.revokeObjectURL(a.href); } catch (_) {} }, 1000);
        } catch (err) {
            console.warn('reimbursement PDF failed:', (err && err.message) || err);
            _rbToast('The PDF could not be made. Check the internet connection, or use Print All and save as PDF.', 'error');
        } finally {
            if (frame) frame.remove();
            _rbPdfBusy = false;
            if (btn) { btn.disabled = false; btn.innerHTML = label; }
        }
    };

    // ── Update status (with confirmation) ──────────────────────────
    window.rbOpenStatus = function (id) {
        const r = _rbRow(id);
        const modal = document.getElementById('rbStatusModal');
        if (!r || !modal) return;
        _rbStatusTarget = id;

        _rbSet('rbStatusRef', _rbEsc(r.refNo || '') + ' · ' + _rbAmt(r.amount));
        _rbSet('rbStatusCurrent', _rbBadge(r.status));

        const sel = document.getElementById('rbStatusNew');
        if (sel) {
            sel.innerHTML = RB_STATUS_ORDER
                .map(s => '<option value="' + s + '">' + _rbEsc(RB_STATUS[s].label) + '</option>').join('');
            sel.value = r.status || 'pending';
        }
        const paidEl = document.getElementById('rbStatusPaid');
        if (paidEl) paidEl.value = _rbNum(r.amountReimbursed) || '';
        const remarkEl = document.getElementById('rbStatusRemark');
        if (remarkEl) remarkEl.value = '';

        window.rbOnStatusPick(sel ? sel.value : 'pending');
        modal.style.display = 'flex';
        if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
    };

    window.rbCloseStatus = function () {
        const m = document.getElementById('rbStatusModal');
        if (m) m.style.display = 'none';
        _rbStatusTarget = null;
    };

    // The partial-amount box only makes sense for a partial reimbursement.
    window.rbOnStatusPick = function (status) {
        const box = document.getElementById('rbStatusPaidBox');
        if (box) box.style.display = (status === 'partially_reimbursed') ? 'block' : 'none';
        const r = _rbStatusTarget ? _rbRow(_rbStatusTarget) : null;
        _rbSet('rbStatusHint', _rbEsc(_rbStatusMeta(status).hint)
            + (status === 'reimbursed' && r
                ? ' The full ' + _rbAmt(r.amount) + ' will be marked as paid back.'
                : ''));
        // Say it plainly at the moment of the change: this is a label, nothing more.
        _rbSet('rbStatusIsolation',
            'This only updates the tracking label. No invoice, payment, expense or accounting entry is created.');
    };

    window.rbConfirmStatus = async function () {
        const r = _rbStatusTarget ? _rbRow(_rbStatusTarget) : null;
        if (!r) return;
        const next   = _rbVal('rbStatusNew') || 'pending';
        const remark = _rbVal('rbStatusRemark');
        if (!RB_STATUS[next]) { _rbToast('Please choose a valid status.', 'error'); return; }

        let paidBack = _rbNum(r.amountReimbursed);
        if (next === 'partially_reimbursed') {
            paidBack = _rbNum(_rbVal('rbStatusPaid'));
            if (!(paidBack > 0)) { _rbToast('Enter how much the client has reimbursed so far.', 'error'); return; }
            if (paidBack >= _rbNum(r.amount)) {
                _rbToast('That is the full amount — use "Reimbursed" instead.', 'error'); return;
            }
        } else if (next === 'reimbursed') {
            paidBack = _rbNum(r.amount);
        } else if (next === 'pending' || next === 'sent_to_client' || next === 'cancelled') {
            paidBack = 0;
        }

        const btn = document.getElementById('rbStatusConfirmBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Updating…'; }

        try {
            const history = Array.isArray(r.history) ? r.history.slice() : [];
            history.push({
                at: new Date().toISOString(),
                by: _rbEmail(),
                status: next,
                from: r.status || 'pending',
                note: 'Status: ' + _rbStatusMeta(r.status).label + ' → ' + _rbStatusMeta(next).label
                      + (remark ? ' — ' + remark : ''),
            });
            await db.collection('reimbursements').doc(r.id).update({
                status: next,
                amountReimbursed: paidBack,
                remarks: remark || r.remarks || '',
                history,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            });
            _rbToast('Status updated to ' + _rbStatusMeta(next).label + '.');
            window.rbCloseStatus();
        } catch (err) {
            console.error('rbConfirmStatus:', err);
            _rbToast('Error updating status: ' + (err.message || err), 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Confirm Update'; }
        }
    };

})();
