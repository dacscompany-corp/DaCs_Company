// ============================================================
// EXPENSES TRACKER MODULE — DAC's Building Design Services
// ============================================================

// ── Data UID helper — returns owner UID when staff is logged in ──
function _uid() {
    return window.currentDataUserId || (currentUser && currentUser.uid) || null;
}

// ── Custom delete confirmation modal (replaces browser confirm()) ──
window._deleteConfirmResolve = null;
window._deleteConfirmReject  = null;
function showConfirm(message, opts) {
    const o = opts || {};
    // Destructive by default — every caller that predates `opts` is a delete.
    const danger  = o.tone !== 'ok';
    const title   = document.getElementById('deleteConfirmTitle');
    const icon    = document.getElementById('deleteConfirmIcon');
    const okBtn   = document.getElementById('deleteConfirmOk');
    if (title) title.textContent = o.title || 'Confirm Delete';
    if (okBtn) {
        okBtn.textContent = o.confirm || 'Delete';
        okBtn.className   = 'exp-btn ' + (danger ? 'exp-btn-danger' : 'exp-btn-primary');
    }
    // A reversible action in a red trash-can dialog reads as destructive, so the
    // GLYPH moves with the tone, not just its colour: a green trash can is
    // still a trash can.
    if (icon) {
        icon.style.background = danger ? '#fee2e2' : '#dcfce7';
        const svg = icon.querySelector('svg');
        if (svg) {
            svg.setAttribute('stroke', danger ? '#dc2626' : '#15803d');
            svg.innerHTML = danger
                ? '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'
                : '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>';
        }
    }
    return new Promise((resolve) => {
        document.getElementById('deleteConfirmMsg').textContent = message;
        openExpModal('deleteConfirmModal');
        window._deleteConfirmResolve = () => { closeExpModal('deleteConfirmModal'); resolve(true);  };
        window._deleteConfirmReject  = () => { closeExpModal('deleteConfirmModal'); resolve(false); };
    });
}
function showDeleteConfirm(message) { return showConfirm(message); }
window.showConfirm       = showConfirm;
window.showDeleteConfirm = showDeleteConfirm;


// ── Formats a number value as a comma-separated string ──
function fmtBudgetVal(num) {
    if (num === null || num === undefined || isNaN(num)) return '0';
    var parts = parseFloat(num).toFixed(2).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    // Strip trailing .00 for cleaner display
    return parts[1] === '00' ? parts[0] : parts.join('.');
}

// ── Global State ─────────────────────────────────────────────
let expProjects       = [];
let expFolders        = [];   // { id, name, description, totalBudget }
// Confidential financials live in separate owner-only collections
// (folderBudgets / projectBudgets) so staff cannot read them. These maps
// hold the merged values for owner sessions; for staff they stay empty,
// so totalBudget / monthlyBudget resolve to 0 everywhere.
let _folderBudgetMap  = {};   // folderId  -> totalBudget
let _projectBudgetMap = {};   // projectId -> monthlyBudget
let _bpPayMap         = {};   // projectId -> { method, bank, reference, receiptPath } (0142/0143, owner only)
// Allocation percentages include the confidential target margin reserve, so
// they must never be loaded into staff-visible folder or period objects.
let _pcPolicyMap      = {};   // folderId  -> allocation policy
let _pcAllocationMap  = {};   // projectId -> immutable billing snapshot
let _pcAdjustmentRows = [];   // owner-only adjustment history
let _folderBudgetsUnsub  = null;
let _projectBudgetsUnsub = null;
let _pcPoliciesUnsub     = null;
let _pcAllocationsUnsub  = null;
let _pcAdjustmentsUnsub  = null;
let _foldersUnsub     = null;
let _expandedFolders  = new Set(); // folder ids currently expanded
let expCurrentProject = null;
let expCurrentFolder  = null; // folder-level view
let expExpenses       = [];
let expPayroll        = [];
let expCharts         = {};
let expUnsubscribers  = [];
let expCategories     = []; // { id, name, color } stored in Firestore

// ── Search / filter state ─────────────────────────────────
let _expCoverExpensesMode = false; // true when no remaining budget — next expense flagged as cover
let _expSearch = { name: '', category: '', amtMin: '', amtMax: '', month: '' };
let _paySearch = { name: '' };
let _projectsUnsub = null;

function _pcIsOwner() {
    return window.currentUserRole === 'owner';
}

function _pcDefaultPolicy() {
    const defaults = typeof PC_ALLOCATION_DEFAULTS !== 'undefined'
        ? PC_ALLOCATION_DEFAULTS
        : { directPct: 70, indirectPct: 20, targetMarginPct: 10 };
    return {
        directPct: Number(defaults.directPct),
        indirectPct: Number(defaults.indirectPct),
        targetMarginPct: Number(defaults.targetMarginPct)
    };
}

function _pcPolicyData(policy) {
    const value = {
        directPct: Number(policy?.directPct),
        indirectPct: Number(policy?.indirectPct),
        targetMarginPct: Number(policy?.targetMarginPct)
    };
    const validation = pcValidateAllocationPolicy(value);
    if (!validation.valid) throw new Error(validation.message);
    return value;
}

function _pcMergeAllocationPolicies() {
    if (!_pcIsOwner()) return;
    expFolders.forEach(folder => { folder.allocationPolicy = _pcPolicyMap[folder.id] || null; });
    expProjects.forEach(period => {
        period.allocationPolicy = period.fundingType === 'president' ? null : (_pcAllocationMap[period.id] || null);
    });
}

function pcFolderPolicy(folderId) {
    return _pcPolicyMap[folderId] ? { ..._pcPolicyMap[folderId] } : _pcDefaultPolicy();
}

function pcPeriodPolicy(projectId) {
    const period = expProjects.find(item => item.id === projectId);
    if (period?.fundingType === 'president') return null;
    return _pcRawPeriodPolicy(projectId);
}

function _pcRawPeriodPolicy(projectId) {
    return _pcAllocationMap[projectId] ? { ..._pcAllocationMap[projectId] } : null;
}

async function pcSaveAllocationAdjustment(projectId, policy, reason) {
    const value = _pcPolicyData(policy);
    const result = await window.sbClient.rpc('update_project_control_billing_allocation', {
        p_project_id: projectId,
        p_direct_pct: value.directPct,
        p_indirect_pct: value.indirectPct,
        p_target_margin_pct: value.targetMarginPct,
        p_reason: reason
    });
    if (result.error) throw result.error;
    return result.data;
}

async function _pcInsertInitialAllocation(projectId, policy) {
    const value = _pcPolicyData(policy);
    const result = await window.sbClient.from('project_control_billing_allocations').insert({
        project_id: projectId,
        owner_id: _uid(),
        direct_pct: value.directPct,
        indirect_pct: value.indirectPct,
        target_margin_pct: value.targetMarginPct
    });
    if (result.error) throw result.error;
}

async function _pcSaveFolderPolicy(folderId, policy) {
    const value = _pcPolicyData(policy);
    await db.collection('projectControlAllocationPolicies').doc(folderId).set({
        userId: _uid(), ...value,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
}

function _pcRequestedPolicy(prefix, fallback) {
    if (typeof window.pcReadPolicyInputs !== 'function') return fallback;
    return window.pcReadPolicyInputs(prefix) || fallback;
}

const _pcAllocationFields = ['DirectPct', 'IndirectPct', 'TargetMarginPct'];
let _pcEditAllocationState = { projectId: null, existingPolicy: null, legacy: false };

function _pcPolicyInputs(prefix) {
    const fields = _pcAllocationFields.map(field => document.getElementById(prefix + field));
    return fields.every(Boolean) ? fields : null;
}

function _pcPolicyFromInputs(prefix) {
    const fields = _pcPolicyInputs(prefix);
    if (!fields || fields.some(field => field.value.trim() === '')) return null;
    return {
        directPct: Number(fields[0].value),
        indirectPct: Number(fields[1].value),
        targetMarginPct: Number(fields[2].value)
    };
}

function pcReadPolicyInputs(prefix) {
    if (!_pcIsOwner()) return null;
    const policy = _pcPolicyFromInputs(prefix);
    return policy && pcValidateAllocationPolicy(policy).valid ? policy : null;
}

function _pcSetPolicyInputs(prefix, policy) {
    const fields = _pcPolicyInputs(prefix);
    if (!fields) return;
    const value = policy || _pcDefaultPolicy();
    fields[0].value = Number(value.directPct);
    fields[1].value = Number(value.indirectPct);
    fields[2].value = Number(value.targetMarginPct);
}

function _pcSetOwnerOnlyVisible(id, visible) {
    const element = document.getElementById(id);
    if (element) element.hidden = !visible;
}

function _pcFormatAllocationAmount(value) {
    return '₱' + Number(value || 0).toLocaleString('en-PH', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function _pcAllocationChanged(existingPolicy, policy) {
    return !existingPolicy || _pcAllocationFields.some(field => {
        const key = field.charAt(0).toLowerCase() + field.slice(1);
        return Number(existingPolicy[key]) !== Number(policy[key]);
    });
}

function _pcUpdateEditAllocationReason(policy, suppressReason) {
    const state = _pcEditAllocationState;
    const needsReason = !suppressReason && (state.legacy || (!!state.existingPolicy && policy && _pcAllocationChanged(state.existingPolicy, policy)));
    const group = document.getElementById('editProjAllocationReasonGroup');
    const input = document.getElementById('editProjAllocationReason');
    if (group) group.hidden = !_pcIsOwner() || !needsReason;
    if (input) input.required = !!needsReason;
    if (!needsReason && input) input.value = '';
}

// Stacked proportion bar beside the percentage inputs. Widths are drawn from the
// raw entries (normalised), so an off-100 total still shows the shape being typed.
// No-op for the forms whose markup has no bar.
function _pcRenderAllocationBar(prefix, fields) {
    const bar = document.getElementById(prefix + 'AllocationBar');
    if (!bar) return;
    const values = fields.map(field => Math.max(0, Number(field.value) || 0));
    const sum = values.reduce((carry, value) => carry + value, 0);
    bar.querySelectorAll('.epr-bar-seg').forEach((segment, index) => {
        segment.style.width = sum > 0 ? (values[index] / sum * 100).toFixed(4) + '%' : '0%';
    });
}

function pcRenderPolicyTotal(prefix) {
    const fields = _pcPolicyInputs(prefix);
    const total = document.getElementById(prefix + 'AllocationTotal');
    if (!fields || !total) return null;
    const policy = _pcPolicyFromInputs(prefix);
    const validation = pcValidateAllocationPolicy(policy);
    const valid = _pcIsOwner() && validation.valid;
    const rawTotal = fields.reduce((sum, field) => sum + (Number(field.value) || 0), 0);
    total.textContent = 'Total: ' + rawTotal.toFixed(2) + '%' + (valid ? '' : ' — must equal 100.00%');
    fields.forEach(field => {
        field.setCustomValidity(valid ? '' : 'Allocation percentages must total 100.00%.');
        field.setAttribute('aria-invalid', valid ? 'false' : 'true');
    });
    _pcRenderAllocationBar(prefix, fields);
    const saveButton = document.getElementById(prefix + 'Btn');
    if (saveButton) saveButton.disabled = _pcIsOwner() && !valid;
    if (prefix === 'editProject') _pcUpdateEditAllocationReason(policy);
    pcRenderBillingPreview(prefix === 'editProject' ? 'editProject' : null);
    return valid ? policy : null;
}

function pcRenderBillingPreview(mode) {
    if (!mode) return;
    const preview = document.getElementById(mode + 'AllocationPreview');
    if (!preview) return;
    const fundingName = mode === 'editProject' ? 'editFundingType' : 'fundingType';
    const isPresident = document.querySelector('input[name="' + fundingName + '"]:checked')?.value === 'president';
    const controls = mode === 'editProject' ? document.getElementById('editProjectAllocationControls') : null;
    const isVisible = _pcIsOwner() && !isPresident;
    preview.hidden = !isVisible;
    if (controls) {
        controls.hidden = !isVisible;
        (_pcPolicyInputs('editProject') || []).forEach(field => { field.disabled = !isVisible; });
    }
    if (!isVisible) {
        const saveButton = document.getElementById(mode + 'Btn');
        if (saveButton) saveButton.disabled = false;
        if (mode === 'editProject') _pcUpdateEditAllocationReason(null, true);
        return;
    }
    const budgetInput = document.getElementById(mode === 'editProject' ? 'editProjBudget' : 'projBudget');
    const base = Number((budgetInput?.value || '').replace(/,/g, '')) || 0;
    const policy = mode === 'editProject'
        ? pcReadPolicyInputs('editProject')
        : pcFolderPolicy(_pendingFolderId);
    const amounts = pcAllocationAmounts(base, policy);
    if (!amounts) return;
    const ids = ['DirectAmount', 'IndirectAmount', 'ReserveAmount'];
    const values = [amounts.directBudget, amounts.indirectBudget, amounts.targetMarginReserve];
    ids.forEach((id, index) => {
        const value = document.getElementById(mode + 'Allocation' + id);
        if (value) value.textContent = _pcFormatAllocationAmount(values[index]);
    });
    // Add shows the project's own percentages as text; Edit has its input boxes for them.
    if (mode === 'createProject') {
        const pcts = [policy.directPct, policy.indirectPct, policy.targetMarginPct].map(Number);
        ['DirectPct', 'IndirectPct', 'ReservePct'].forEach((id, index) => {
            const text = document.getElementById('createProjectAllocation' + id);
            if (text) text.textContent = pcts[index] + '%';
        });
        _pcRenderAllocationBar('createProject', pcts.map(value => ({ value })));
    }
}

function _pcPrepareCreateFolderAllocation() {
    _pcSetOwnerOnlyVisible('createFolderAllocationControls', _pcIsOwner());
    if (_pcIsOwner()) {
        _pcSetPolicyInputs('createFolder', _pcDefaultPolicy());
        pcRenderPolicyTotal('createFolder');
    }
}

function _pcPrepareEditProjectAllocation(project) {
    if (!_pcIsOwner()) return;
    const existingPolicy = _pcRawPeriodPolicy(project.id);
    _pcEditAllocationState = {
        projectId: project.id,
        existingPolicy,
        legacy: !existingPolicy && project.fundingType !== 'president'
    };
    _pcSetPolicyInputs('editProject', existingPolicy || pcFolderPolicy(project.folderId));
    const reason = document.getElementById('editProjAllocationReason');
    if (reason) reason.value = '';
    const saveButton = document.getElementById('editProjectBtn');
    if (saveButton) {
        const label = _pcEditAllocationState.legacy ? 'Apply Allocation Policy' : 'Save Changes';
        saveButton.textContent = label;
        saveButton.dataset.label = label;
    }
    pcRenderPolicyTotal('editProject');
}

// "Reset to 70 / 20 / 10" — puts the standard split back without retyping it.
// Still goes through pcRenderPolicyTotal, so validity/audit state stays honest.
function pcResetAllocationDefaults(prefix) {
    _pcSetPolicyInputs(prefix, _pcDefaultPolicy());
    pcRenderPolicyTotal(prefix);
}

window.pcReadPolicyInputs = pcReadPolicyInputs;
window.pcRenderPolicyTotal = pcRenderPolicyTotal;
window.pcRenderBillingPreview = pcRenderBillingPreview;
window.pcResetAllocationDefaults = pcResetAllocationDefaults;

// ── Payroll payment method ───────────────────────────────────
// Stored lowercase (payroll.payment_method, migrations 0037 + 0038); '' / null
// only on rows saved before the field existed — the form now requires one.
const PAY_METHOD_LABELS = { cash: 'Cash', gcash: 'GCash', bank_transfer: 'Bank Transfer', cheque: 'Cheque' };
function payMethodLabel(v) { return PAY_METHOD_LABELS[v] || '—'; }

// ── Payroll period attribution ───────────────────────────────
// Payment date is OPTIONAL — payments get logged before the voucher date is
// known. A dateless row still belongs to the billing period it was charged
// to (its projectId), so period views resolve the date from the project when
// the row has none. Without this a dateless entry vanishes from the payroll
// table and its cost silently drops out of the period's Spent total.
const _PAY_MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
function _payPeriodDate(pr) {
    if (pr && pr.paymentDate) return new Date(pr.paymentDate);
    const proj = expProjects.find(p => p.id === (pr || {}).projectId);
    if (!proj || !proj.month || !proj.year) return null;
    const mi = _PAY_MONTH_NAMES.indexOf(proj.month);
    return mi < 0 ? null : new Date(Number(proj.year), mi, 1);
}
// True when a payroll row falls in the given billing month/year.
function _payInPeriod(pr, month, year) {
    const d = _payPeriodDate(pr);
    return !!d && _PAY_MONTH_NAMES[d.getMonth()] === month && d.getFullYear() === Number(year);
}


// Formats a budget text input with commas as the user types
function fmtBudgetInput(el) {
    var pos   = el.selectionStart;
    var raw   = el.value.replace(/[^0-9.]/g, '');
    // Allow only one decimal point
    var parts = raw.split('.');
    var int   = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    var fmt   = parts.length > 1 ? int + '.' + parts[1] : int;
    var diff  = fmt.length - el.value.length;
    el.value  = fmt;
    try { el.setSelectionRange(pos + diff, pos + diff); } catch(e) {}
}

// ── Overview: global all-expenses/payroll cache (keeps folder grid live) ──
let _ovAllExpenses  = [];
let _ovAllPayroll   = [];
// The shared copy never holds photos: nothing that reads it shows one (the worker
// receipt summary fetches a row's photos itself, _fillLazyPayroll), and they are
// 14.5 MB of the two tables' 15 MB. It can also be old: see _ovReadPayroll.
const _EXP_PHOTO_FIELDS = ['poImageUrl', 'deliveryReceiptUrl', 'supplierInvoiceUrl', 'paymentReceiptUrl'];
let _ovExpRead = 0, _ovPayRead = 0;   // only the newest read of a table may replace the copy
let _ovPayLatest = null;
let _ovExpUnsub     = null;
let _ovPayUnsub     = null;

// ── Bootstrap ────────────────────────────────────────────────
function initExpensesModule() {
    _pcPrepareCreateFolderAllocation();
    setupExpenseFormListeners();
    setupPayrollFormListeners();
    setupEditExpenseFormListeners();
    setupEditPayrollFormListeners();
    loadCategories();
    setupDocUploadListeners();
    setupLaborContractFormListeners();
}

// Wire all .doc-upload inputs (Add + Edit expense modals) so the state label
// reflects the selected filename. Also adds the `attached` class for styling.
function setupDocUploadListeners() {
    document.querySelectorAll('.doc-upload input[type="file"][data-state-id]').forEach(input => {
        if (input.dataset.docWired === '1') return;
        input.dataset.docWired = '1';
        input.addEventListener('change', () => {
            const stateEl = document.getElementById(input.dataset.stateId);
            const file = input.files?.[0];
            if (!stateEl) return;
            if (file) {
                const niceName = file.name.length > 24 ? file.name.slice(0, 21) + '…' : file.name;
                stateEl.textContent = '✓ ' + niceName;
                input.parentElement?.classList.add('attached');
            } else {
                stateEl.textContent = 'Tap to attach';
                input.parentElement?.classList.remove('attached');
            }
        });
    });
}

// ════════════════════════════════════════════════════════════
// CATEGORY MANAGEMENT
// ════════════════════════════════════════════════════════════
async function loadCategories() {
    if (!currentUser) return;
    try {
        const snap = await db.collection('categories')
            .where('userId', '==', _uid())
            .orderBy('createdAt', 'asc')
            .get();
        expCategories = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        populateExpSearchCategories();
        refreshCategoryDropdown();
        renderCategoryManager();
    } catch (e) {
        // If index not ready, fallback without orderBy
        try {
            const snap = await db.collection('categories')
                .where('userId', '==', _uid())
                .get();
            expCategories = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        populateExpSearchCategories();
            refreshCategoryDropdown();
            renderCategoryManager();
        } catch(e2) { console.error('loadCategories:', e2); }
    }
}

// ── Category options: labor-contract roles + the manual list ──────────
// A material is tagged with the JOB it was bought for, so the primary source is
// the active folder's labor contracts (`scope` = "the job, e.g. Tiling & masonry").
// The hand-managed `categories` list stays below it, so nothing that was already
// in use disappears and ⚙ Manage keeps working.
//
// `current` is ALWAYS included, even when it matches neither group. That is not
// cosmetic: the save paths read the <select>'s .value straight back, so an option
// that isn't rendered would be saved as "" and silently wipe the category of an
// older expense. Never drop this.
function _expCatEsc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
// Category choices come from the folder's labor contracts. The category IS the
// role/job (scope), with the worker's name in parentheses so several contracts
// sharing a generic scope like "Worker" stay tellable apart → "Worker (Aeee)".
// Scope-only when a contract has no name; name-only if it somehow has no scope.
function _expContractLabels() {
    const set = new Set();
    // Labor contracts only — Out Source jobs (migration 0057) are vendor
    // subcontracts and have no business being an expense category.
    (typeof lcLaborOnly === 'function' ? lcLaborOnly() : (expLaborContracts || [])).forEach(c => {
        const name  = (c && c.workerName != null ? String(c.workerName) : '').trim();
        const scope = (c && c.scope      != null ? String(c.scope)      : '').trim();
        // A LUMPSUM contract (migration 0062) is ONE row covering several works,
        // so offering only its container title would collapse the choices a
        // worker's separate jobs used to give: five options like "Plumbing Works
        // (Francis)" became the single "General Works Package (Francis)", and a
        // materials cost could no longer say which work it was for. Each work is
        // therefore its own category, and the container is kept alongside them
        // for a cost that belongs to the package as a whole.
        //
        // This is LABELLING only. Categories are free text stamped on the expense
        // row — they never tag a contract or draw anything down, so nothing here
        // can touch the one cap the lumpsum is paid from.
        const parts = (typeof lcWorksList === 'function' ? lcWorksList(c) : []).slice();
        if (scope) parts.push(scope);
        parts.forEach(p => {
            // "Francis Febra (Francis Febra)" reads as a mistake — when the two
            // halves say the same thing, say it once.
            const label = (p && name && p !== name) ? p + ' (' + name + ')' : (p || name);
            if (label) set.add(label);
        });
        if (!parts.length && name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
}
// The hand-managed `categories` list (⚙ Manage). Names only, de-duplicated
// against the contract labels so a category that matches a job isn't offered
// twice.
function _expManualLabels(workers) {
    const seen = new Set(workers);
    const out = [];
    (expCategories || []).forEach(c => {
        const name = (c && c.name != null ? String(c.name) : '').trim();
        if (!name || seen.has(name)) return;
        seen.add(name);
        out.push(name);
    });
    return out.sort((a, b) => a.localeCompare(b));
}
function _expCategoryOptionsHtml(current, placeholder) {
    const cur     = (current == null ? '' : String(current)).trim();
    const workers = _expContractLabels();
    const manual  = _expManualLabels(workers);
    const opt = name =>
        '<option value="' + _expCatEsc(name) + '"' + (name === cur ? ' selected' : '') + '>'
        + _expCatEsc(name) + '</option>';

    let html = '<option value="">' + _expCatEsc(placeholder || 'Select category…') + '</option>';
    if (workers.length) {
        html += '<optgroup label="Labor contract workers">' + workers.map(opt).join('') + '</optgroup>';
    }
    // The hand-managed list was hidden here for a while, because it had filled up
    // with payment methods (Cash, Gcash, Downpayment…) rather than material
    // categories. Hiding it made ⚙ Manage a dead end: you could add "Painting
    // Materials", get a success toast, and never be able to pick it. It is offered
    // again — delete the stale payment-method chips in ⚙ Manage rather than
    // suppressing the whole list.
    if (manual.length) {
        html += '<optgroup label="Custom categories">' + manual.map(opt).join('') + '</optgroup>';
    }
    // Whatever this row already had is still rendered and selected, so opening an old
    // expense cannot blank a category recorded before this change — the save paths read
    // .value straight back, so an unrendered option would be written as "". Keep this:
    // it is what preserves every already-input value ("Worker", "Others", …).
    if (cur && workers.indexOf(cur) === -1 && manual.indexOf(cur) === -1) {
        html += '<optgroup label="Currently set">' + opt(cur) + '</optgroup>';
    }
    return html;
}

function refreshCategoryDropdown() {
    const sel = document.getElementById('expCategory');
    if (!sel) return;
    sel.innerHTML = _expCategoryOptionsHtml(sel.value);
    window.AddExpenseUI && window.AddExpenseUI.refresh();   // Add Expense's category buttons (js/add-expense-ui.js)
}

function renderCategoryManager() {
    const container = document.getElementById('expCategoryList');
    if (!container) return;
    if (!expCategories.length) {
        container.innerHTML = '<span style="color:#aaa;font-size:0.8rem;">No categories yet. Add one above.</span>';
        return;
    }
    container.innerHTML = expCategories.map(cat => `
        <div class="exp-cat-chip" style="--cat-color:${cat.color}">
            <span class="exp-cat-dot" style="background:${cat.color}"></span>
            <span>${cat.name}</span>
            <button type="button" class="exp-cat-del" onclick="deleteCategory('${cat.id}')" title="Delete">✕</button>
        </div>`).join('');
}

async function addCategory() {
    const nameInput  = document.getElementById('catNameInput');
    const colorInput = document.getElementById('catColorInput');
    const name  = nameInput?.value.trim();
    const color = colorInput?.value || '#059669';
    if (!name) { showExpNotif('Enter a category name.', 'error'); return; }
    if (expCategories.find(c => c.name.toLowerCase() === name.toLowerCase())) {
        showExpNotif('Category already exists.', 'error'); return;
    }
    try {
        const ref = await db.collection('categories').add({
            userId: _uid(),
            name, color,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        expCategories.push({ id: ref.id, name, color });
        refreshCategoryDropdown();
        renderCategoryManager();
        if (nameInput) nameInput.value = '';
        showExpNotif(`"${name}" added!`, 'success');
    } catch (e) { showExpNotif('Error: ' + e.message, 'error'); }
}

function toggleCatManager() {
    const panel = document.getElementById('catManagerPanel');
    if (!panel) return;
    const isOpen = panel.style.display !== 'none';
    panel.style.display = isOpen ? 'none' : 'block';
}

async function deleteCategory(id) {
    if (!await showDeleteConfirm('Delete this category?')) return;
    try {
        await db.collection('categories').doc(id).delete();
        expCategories = expCategories.filter(c => c.id !== id);
        refreshCategoryDropdown();
        renderCategoryManager();
        showExpNotif('Category deleted.', 'success');
    } catch (e) { showExpNotif('Error: ' + e.message, 'error'); }
}

// ════════════════════════════════════════════════════════════
// LOAD PROJECTS
// ════════════════════════════════════════════════════════════
function loadProjects() {
    // Cancel previous listeners
    if (_projectsUnsub) { _projectsUnsub(); _projectsUnsub = null; }
    if (_foldersUnsub)  { _foldersUnsub();  _foldersUnsub  = null; }
    if (_folderBudgetsUnsub)  { _folderBudgetsUnsub();  _folderBudgetsUnsub  = null; }
    if (_projectBudgetsUnsub) { _projectBudgetsUnsub(); _projectBudgetsUnsub = null; }
    if (_pcPoliciesUnsub) { _pcPoliciesUnsub(); _pcPoliciesUnsub = null; }
    if (_pcAllocationsUnsub) { _pcAllocationsUnsub(); _pcAllocationsUnsub = null; }
    if (_pcAdjustmentsUnsub) { _pcAdjustmentsUnsub(); _pcAdjustmentsUnsub = null; }
    if (_pcReportOverheadUnsub) { _pcReportOverheadUnsub(); _pcReportOverheadUnsub = null; }
    _pcReportOverheadGeneration++;
    _pcReportOverheadPromise = null;
    _rptOvhdRows = null;
    _rptForgetFresh();
    if (typeof PCReports !== 'undefined') PCReports.stop();   // never keep reading for the old account
    _pcPolicyMap = {};
    _pcAllocationMap = {};
    _pcAdjustmentRows = [];
    // Start global overview subscription
    subscribeOvAllData();
    _purLoadReviewFlags();

    // Confidential financials are owner-only. Subscribe to them only when the
    // current user is NOT staff; staff sessions keep empty maps so contract
    // value / fund allocated read as 0 (and are hidden in the UI).
    if (window.currentUserRole !== 'staff') {
        _folderBudgetsUnsub = db.collection('folderBudgets')
            .where('userId', '==', _uid())
            .onSnapshot(snap => {
                _folderBudgetMap = {};
                snap.docs.forEach(d => { _folderBudgetMap[d.id] = d.data().totalBudget || 0; });
                expFolders.forEach(f => { f.totalBudget = _folderBudgetMap[f.id] || 0; });
                _renderAllPanels();
            }, err => console.error('folderBudgets listener:', err));

        _projectBudgetsUnsub = db.collection('projectBudgets')
            .where('userId', '==', _uid())
            .onSnapshot(snap => {
                _projectBudgetMap = {};
                _bpPayMap = {};
                snap.docs.forEach(d => {
                    _projectBudgetMap[d.id] = d.data().monthlyBudget || 0;
                    _bpPayMap[d.id] = window.bpPaymentOf(d.data());
                });
                expProjects.forEach(p => { p.monthlyBudget = _projectBudgetMap[p.id] || 0; });
                _renderAllPanels();
            }, err => console.error('projectBudgets listener:', err));
    }

    // Target-margin policies, snapshots and their audit trail are stricter
    // than ordinary budgets: only the owner may ever request them.
    if (window.currentUserRole === 'owner') {
        _pcPoliciesUnsub = db.collection('projectControlAllocationPolicies')
            .where('userId', '==', _uid())
            .onSnapshot(snap => {
                _pcPolicyMap = {};
                snap.docs.forEach(d => { _pcPolicyMap[d.id] = d.data(); });
                _pcMergeAllocationPolicies();
                _renderAllPanels();
            }, err => console.error('projectControlAllocationPolicies listener:', err));

        _pcAllocationsUnsub = db.collection('projectControlBillingAllocations')
            .where('userId', '==', _uid())
            .onSnapshot(snap => {
                _pcAllocationMap = {};
                snap.docs.forEach(d => { _pcAllocationMap[d.id] = d.data(); });
                _pcMergeAllocationPolicies();
                _renderAllPanels();
            }, err => console.error('projectControlBillingAllocations listener:', err));

        _pcAdjustmentsUnsub = db.collection('billingAllocationAdjustments')
            .where('userId', '==', _uid())
            .onSnapshot(snap => {
                _pcAdjustmentRows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                _renderAllPanels();
            }, err => console.error('billingAllocationAdjustments listener:', err));
    }

    // Listen to folders
    _foldersUnsub = db.collection('folders')
        .where('userId', '==', _uid())
        .onSnapshot(snap => {
            expFolders = snap.docs
                .map(d => ({ id: d.id, ...d.data(), totalBudget: _folderBudgetMap[d.id] || 0,
                    ...(_pcIsOwner() ? { allocationPolicy: _pcPolicyMap[d.id] || null } : {}) }))
                .sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
            _renderAllPanels();
        }, err => console.error('folders listener:', err));

    // Listen to projects
    _projectsUnsub = db.collection('projects')
        .where('userId', '==', _uid())
        .onSnapshot(snap => {
            expProjects = pfNumberDownpayments(snap.docs
                .map(d => ({ id: d.id, ...d.data(), monthlyBudget: _projectBudgetMap[d.id] || 0,
                    ...(_pcIsOwner() ? { allocationPolicy: d.data().fundingType === 'president' ? null : (_pcAllocationMap[d.id] || null) } : {}) })))
                .sort((a, b) => {
                    const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
                    if (b.year !== a.year) return (b.year||0) - (a.year||0);
                    return months.indexOf(b.month) - months.indexOf(a.month);
                });

            if (expCurrentProject) {
                const updated = expProjects.find(p => p.id === expCurrentProject.id);
                if (updated) expCurrentProject = updated;
            }

            _renderAllPanels();

            if (expProjects.length > 0 && !expCurrentProject && !expCurrentFolder) {
                selectProject(expProjects[0].id);
            } else if (expCurrentFolder) {
                _updateBudgetOverviewFolder();
            } else if (expCurrentProject) {
                updateBudgetOverview();
                updateExpCharts();
            } else {
                _setOverviewEmpty(true);
                updateBudgetOverview();
            }
        }, err => console.error('projects listener:', err));
}

// One-time fetch of ALL expenses + payroll for folder grid totals.
// Called once on init and manually after any write — no permanent listener.
function subscribeOvAllData() {
    if (!currentUser) return;
    // Tear down any old listeners (legacy cleanup)
    if (_ovExpUnsub) { _ovExpUnsub(); _ovExpUnsub = null; }
    if (_ovPayUnsub) { _ovPayUnsub(); _ovPayUnsub = null; }

    function _updateSpent() {
        expProjects.forEach(function(p) {
            var e = _ovAllExpenses.filter(function(x) { return x.projectId === p.id; })
                       .reduce(function(s, x) { return s + (parseFloat(x.amount) || 0); }, 0);
            var l = _ovAllPayroll.filter(function(x) { return x.projectId === p.id; })
                       .reduce(function(s, x) { return s + (parseFloat(x.totalSalary) || 0); }, 0);
            p._spent = e + l;
        });
        if (typeof mvpRenderOverviewFolderGrid === 'function') mvpRenderOverviewFolderGrid();
        if (typeof mvpPayRenderFolderGrid === 'function') mvpPayRenderFolderGrid();
        var payDetail = document.getElementById('mvpPayDetailState');
        if (payDetail && payDetail.style.display !== 'none' && typeof mvpPayRenderTable === 'function') mvpPayRenderTable();
        updateDashboardBudget();
        _pcRefreshReportViews();
    }

    // Single fetch — no live listener
    var expRead = ++_ovExpRead;
    db.collection('expenses')
        .where('userId', '==', _uid())
        .omit(_EXP_PHOTO_FIELDS)
        .get()
        .then(function(snap) {
            if (expRead !== _ovExpRead) return;
            _ovAllExpenses = snap.docs.map(function(d) { return Object.assign({ id: d.id }, d.data()); });
            _updateSpent();
        })
        .catch(function(err) { console.error('ov expenses fetch:', err); });

    _ovReadPayroll()
        .then(function() { _updateSpent(); })
        .catch(function(err) { console.error('ov payroll fetch:', err); });
}

// Read payroll now, for whoever must not use an old copy: other accounts, tabs and
// devices change it without telling this page. Resolves with the rows, which become
// the shared copy; rejects if the read fails, so the caller stops instead of falling
// back. A read overtaken by a newer one waits for it and hands over the newer rows.
function _ovReadPayroll() {
    const run = ++_ovPayRead;
    _ovPayLatest = db.collection('payroll')
        .where('userId', '==', _uid())
        .omit('receiptImages')
        .get()
        .then(snap => {
            if (run !== _ovPayRead) return _ovPayLatest;
            _ovAllPayroll = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            return _ovAllPayroll;
        });
    return _ovPayLatest;
}

// Call this after any expense/payroll write to keep folder grid totals fresh.
function refreshOvAllData() {
    subscribeOvAllData();
    // Reports reads its own copy (_rptLoadFresh), so a save lands there by reading again.
    const reports = document.getElementById('expReportsView');
    // The Reports tab (js/pc-expense-reports.js) listens for changes itself.
    if (reports && reports.style.display !== 'none' && typeof PCReports === 'undefined') _rptLoadFresh();
}

function _renderAllPanels() {
    renderProjectPanel('expOverviewList');
    renderProjectPanel('expExpensesList');
    renderProjectPanel('expPayrollList');
    updateDashboardBudget();
    // MVP: refresh folder grids
    if (typeof mvpRenderFolderGrid === 'function') mvpRenderFolderGrid();
    if (typeof mvpRenderOverviewFolderGrid === 'function') mvpRenderOverviewFolderGrid();
    if (typeof mvpRenderAllProjectsTable === 'function') mvpRenderAllProjectsTable();
    if (typeof mvpPayRenderFolderGrid === 'function') mvpPayRenderFolderGrid();
    _pcRefreshReportViews();
}

function _pcRefreshReportViews() {
    const visible = id => { const el = document.getElementById(id); return el && el.style.display !== 'none'; };
    if (visible('expReportsView')) {
        if (typeof PCReports !== 'undefined') PCReports.refresh();
        else loadRptData();
    }
    if (_mvpOvCurrentFolderId && visible('mvpOvDetailState')) mvpRenderOvFolderDetail(_mvpOvCurrentFolderId);
    const modal = document.getElementById('mvpPeriodDetailModal');
    if (modal && modal.style.display === 'flex' && modal.dataset.projectId) {
        mvpOvOpenPeriodDetail(null, modal.dataset.projectId);
    }
}

function updateDashboardBudget() {
    const totalContract  = expFolders.reduce((s, f) => s + (f.totalBudget || 0), 0);
    const totalAllocated = expProjects.reduce((s, p) => s + (p.monthlyBudget || 0), 0);
    // …plus purchases on projects with no billing period (0096).
    const totalSpent     = expProjects.reduce((s, p) => s + (p._spent || 0), 0) + _expNoPeriodSpent(null);
    const remaining      = totalAllocated - totalSpent;
    const spentPct       = totalAllocated > 0 ? (totalSpent / totalAllocated) * 100 : 0;
    const remPct         = totalAllocated > 0 ? Math.max(0, 100 - spentPct) : 0;

    const el = id => document.getElementById(id);
    if (!el('dashTotalContract')) return;

    el('dashTotalContract').textContent  = '₱' + formatNum(totalContract);
    el('dashFolderCount').textContent    = expFolders.length + ' project folder' + (expFolders.length !== 1 ? 's' : '');
    el('dashTotalAllocated').textContent = '₱' + formatNum(totalAllocated);
    el('dashMonthCount').textContent     = expProjects.length + ' month' + (expProjects.length !== 1 ? 's' : '') + ' across all projects';
    el('dashTotalSpent').textContent     = '₱' + formatNum(totalSpent);
    el('dashSpentPct').textContent       = spentPct.toFixed(1) + '% of allocated';
    el('dashRemaining').textContent      = '₱' + formatNum(Math.abs(remaining));
    el('dashRemainingPct').textContent   = remaining >= 0
        ? remPct.toFixed(1) + '% remaining'
        : 'Over budget by ₱' + formatNum(Math.abs(remaining));

    // ── MVP Overview Summary Cards ──────────────────────────
    const _mvpFolders  = el('mvpTotalFolders');
    const _mvpMonths   = el('mvpTotalMonths');
    const _mvpBudget   = el('mvpTotalBudget');
    const _mvpBudgSub  = el('mvpBudgetSub');
    const _mvpSpent    = el('mvpTotalSpent');
    const _mvpSpentSub = el('mvpSpentSub');
    const _mvpPct      = el('mvpHealthPct');
    const _mvpBadge    = el('mvpHealthBadge');

    if (_mvpFolders) _mvpFolders.textContent = expFolders.length;
    if (_mvpMonths)  _mvpMonths.textContent  = expProjects.length + ' billing period' + (expProjects.length !== 1 ? 's' : '');
    if (_mvpBudget)  _mvpBudget.textContent  = '₱' + formatNum(totalContract);
    if (_mvpBudgSub) _mvpBudgSub.textContent = 'allocated: ₱' + formatNum(totalAllocated);
    if (_mvpSpent)   _mvpSpent.textContent   = '₱' + formatNum(totalSpent);
    if (_mvpSpentSub) _mvpSpentSub.textContent = spentPct.toFixed(1) + '% of allocated';
    if (_mvpPct)     _mvpPct.textContent     = spentPct.toFixed(1) + '%';

    if (_mvpBadge) {
        _mvpBadge.className = 'mvp-health-badge ';
        const remPctDash = 100 - spentPct;
        if (remPctDash < 0) {
            _mvpBadge.className += 'mvp-health-danger';
            _mvpBadge.textContent = 'OVER BUDGET';
        } else if (remPctDash < 10) {
            _mvpBadge.className += 'mvp-health-critical';
            _mvpBadge.textContent = 'CRITICAL';
        } else if (remPctDash < 20) {
            _mvpBadge.className += 'mvp-health-warning';
            _mvpBadge.textContent = 'WARNING';
        } else {
            _mvpBadge.className += 'mvp-health-healthy';
            _mvpBadge.textContent = 'HEALTHY';
        }
    }

    // ── MVP Dashboard Stacked Bar ────────────────────────────
    // We need mat/lab breakdown; use totals from expProjects
    const _totalMat = expProjects.reduce((s, p) => s + (p._matSpent || 0), 0) + _expNoPeriodSpent(null);
    const _totalLab = expProjects.reduce((s, p) => s + (p._labSpent || 0), 0);
    const _base = totalAllocated > 0 ? totalAllocated : 1;
    const _matP = Math.min((_totalMat / _base) * 100, 100);
    const _labP = Math.min((_totalLab / _base) * 100, Math.max(0, 100 - _matP));
    const _remP = Math.max(0, 100 - _matP - _labP);
    const _setW = (id, w) => { const e = el(id); if (e) e.style.width = w.toFixed(1) + '%'; };
    _setW('mvpDashStackMat', _matP);
    _setW('mvpDashStackLab', _labP);
    _setW('mvpDashStackRem', _remP);
    const _setTxt = (id, v) => { const e = el(id); if (e) e.textContent = v; };
    _setTxt('mvpDashPctMat', _matP.toFixed(1) + '%');
    _setTxt('mvpDashPctLab', _labP.toFixed(1) + '%');
    _setTxt('mvpDashPctRem',  (100 - spentPct > 0 ? (100 - spentPct) : 0).toFixed(1) + '% remaining');
    _setTxt('mvpDashPctRemLeg', _remP.toFixed(1) + '%');

    // ── MVP All Projects Table ───────────────────────────────
    if (typeof mvpRenderAllProjectsTable === 'function') mvpRenderAllProjectsTable();
}

// ── Render one panel's project list (folder-aware) ───────────
function renderProjectPanel(containerId) {
    var el = document.getElementById(containerId);
    if (!el) return;
    var isOverview = containerId === 'expOverviewList';
    var unfiledProjects = expProjects.filter(function(p){ return !p.folderId; });

    if (expFolders.length === 0 && unfiledProjects.length === 0) {
        el.innerHTML = '<p class="exp-empty">No folders yet.<br>Click <strong>+ New Folder</strong> above.</p>';
        return;
    }

    var html = '';

    expFolders.forEach(function(folder) {
        var fid          = folder.id;
        var fname        = (folder.name || 'Unnamed').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
        var fdesc        = (folder.description || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
        var folderBudget = folder.totalBudget || 0;
        var isExpanded   = _expandedFolders.has(fid);
        var folderProjs        = expProjects.filter(function(p){ return p.folderId === fid; });
        var totalMonthlyBudget = folderProjs.reduce(function(s,p){ return s+(p.monthlyBudget||0); }, 0);
        var totalSpent   = folderProjs.reduce(function(s,p){ return s+(p._spent||0); }, 0) + _expNoPeriodSpent(fid);
        var usedPct      = folderBudget > 0 ? Math.min((totalSpent/folderBudget)*100, 100) : 0;
        var barColor     = usedPct>90?'#ef4444':usedPct>70?'#f59e0b':'#059669';
        var chevCls      = isExpanded ? 'exp-folder-chevron expanded' : 'exp-folder-chevron';
        var emoji        = isExpanded ? '📂' : '📁';

        html += '<div class="exp-folder-block">'
            + '<div class="exp-folder-header" onclick="' + (isOverview ? 'toggleFolder(\'' + fid + '\')' : 'selectFolderAutoProject(\'' + fid + '\')') + '">'
                + '<div class="exp-folder-header-left">'
                +   (isOverview ? '<span class="' + chevCls + '">&#9654;</span>' : '')

                +   '<div class="exp-folder-info exp-folder-tooltip" data-tip="' + fname + (fdesc ? '\n' + fdesc : '') + '\n\nContract: \u20b1' + formatNum(folderBudget) + '\nMonths: ' + folderProjs.length + '">'
                +     '<strong>' + fname + '</strong>'
                +     (fdesc ? '<span>' + fdesc + '</span>' : '')
                +   '</div>'
                + '</div>'
                + '<div class="exp-folder-header-right">'
                +   '<div class="exp-folder-budget-wrap">'
                +     '<span class="exp-folder-budget">&#8369;' + formatNum(folderBudget) + '</span>'
                +     (totalMonthlyBudget > 0 ? '<span class="exp-folder-monthly-total"><svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#047857" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>&#8369;' + formatNum(totalMonthlyBudget) + ' &middot; ' + folderProjs.length + ' mos</span>' : '')
                +   '</div>'
                +   '<div class="exp-folder-actions">'
                +     '<button class="exp-icon-btn exp-icon-btn-add" title="Add Month" onclick="event.stopPropagation();openCreateMonthModal(\'' + fid + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg></button>'
                +     (isOverview ? '<button class="exp-icon-btn exp-icon-btn-edit" title="Edit" onclick="event.stopPropagation();openEditFolderModal(\'' + fid + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>'
                +     '<button class="exp-icon-btn exp-icon-btn-danger" title="Delete" onclick="event.stopPropagation();deleteFolder(\'' + fid + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>' : '')
                +   '</div>'
                + '</div>'
            + '</div>';

        if (folderBudget > 0) {
            html += '<div class="exp-folder-progress-bar">'
                  + '<div class="exp-folder-progress-fill" style="width:' + usedPct.toFixed(1) + '%;background:' + barColor + '"></div>'
                  + '</div>';
        }

        if (isExpanded && isOverview) {
            if (folderProjs.length === 0) {
                html += '<div class="exp-folder-empty">No months yet — click <strong>+</strong> to add one.</div>';
            } else {
                folderProjs.forEach(function(p) {
                    var active = (expCurrentProject && expCurrentProject.id === p.id) ? 'active' : '';
                    var isPresCover = p.fundingType === 'president';
                    var _ft = p.fundingType;
                    var fundingTag = _ft === 'president'
                        ? '<span class="exp-funding-tag exp-funding-president">🏦 Cover Expenses</span>'
                        : _ft === 'progress'
                            ? '<span class="exp-funding-tag exp-funding-progress">📋 Progress Billing #' + (p.billingNumber || '?') + '</span>'
                            : _ft === 'final'
                                ? '<span class="exp-funding-tag exp-funding-final">🏁 Final Payment</span>'
                                : _ft === 'mobilization'
                                    ? '<span class="exp-funding-tag exp-funding-mobilization">🚧 Mobilization</span>'
                                    : '<span class="exp-funding-tag exp-funding-client">💰 ' + pfDownpaymentName(p) + '</span>';
                    var budgetDisplay = isPresCover
                        ? (p._spent > 0
                            ? '<span class="exp-proj-cover-amount">&#8369;' + formatNum(p._spent) + '</span>'
                            : '<span class="exp-proj-cover-label">covers expenses</span>')
                        : '<span class="exp-proj-meta-amount">&#8369;' + formatNum(p.monthlyBudget) + '</span>';
                    if (isOverview) {
                        html += '<div class="exp-proj-row exp-proj-row-selectable exp-proj-row-child ' + active + '" onclick="selectProject(\'' + p.id + '\')">'
                              +   '<div class="exp-proj-row-info">'
                              +     '<div class="exp-proj-row-name-wrap">'
                              +       '<span class="exp-proj-select-dot"></span>'
                              +       '<strong>' + p.month + ' ' + p.year + '</strong>'
                              +     '</div>'
                              +     '<div class="exp-proj-row-meta">' + fundingTag + budgetDisplay + '</div>'
                              +   '</div>'
                              +   '<div class="exp-proj-row-actions">'
                              +     '<button class="exp-icon-btn exp-icon-btn-view" title="View this month" onclick="event.stopPropagation();selectProject(\'' + p.id + '\');openProjectModal(\'' + p.id + '\')"><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></svg></button>'
                              +     '<button class="exp-icon-btn exp-icon-btn-edit" title="Edit" onclick="event.stopPropagation();openEditProjectModal(\'' + p.id + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>'
                              +   '</div>'
                              + '</div>';
                    } else {
                        html += '<div class="exp-proj-row exp-proj-row-child ' + active + '" onclick="selectProject(\'' + p.id + '\')">'
                              +   '<div class="exp-proj-row-info">'
                              +     '<strong>' + p.month + ' ' + p.year + '</strong>'
                              +     '<span>&#8369;' + formatNum(p.monthlyBudget) + '</span>'
                              +   '</div>'
                              +   '<div class="exp-proj-row-actions">'
                              +     '<button class="exp-icon-btn exp-icon-btn-edit" title="Edit" onclick="event.stopPropagation();openEditProjectModal(\'' + p.id + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>'
                              +   '</div>'
                              + '</div>';
                    }
                });
            }
        }

        html += '</div>';
    });

    if (unfiledProjects.length > 0) {
        html += '<div class="exp-unfiled-label">Unfiled Months</div>';
        unfiledProjects.forEach(function(p) {
            var active = (expCurrentProject && expCurrentProject.id === p.id) ? 'active' : '';
            if (isOverview) {
                html += '<div class="exp-proj-row exp-proj-row-selectable ' + active + '" onclick="selectProject(\'' + p.id + '\')">'
                      +   '<div class="exp-proj-row-info">'
                      +     '<div class="exp-proj-row-name-wrap">'
                      +       '<span class="exp-proj-select-dot"></span>'
                      +       '<strong>' + p.month + ' ' + p.year + '</strong>'
                      +     '</div>'
                      +     '<span>&#8369;' + formatNum(p.monthlyBudget) + '</span>'
                      +   '</div>'
                      +   '<div class="exp-proj-row-actions">'
                      +     '<button class="exp-icon-btn exp-icon-btn-view" title="View this month" onclick="event.stopPropagation();selectProject(\'' + p.id + '\');openProjectModal(\'' + p.id + '\')"><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></svg></button>'
                      +     '<button class="exp-icon-btn exp-icon-btn-add" title="Move to Folder" onclick="event.stopPropagation();openMoveToFolderModal(\'' + p.id + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg></button>'
                      +     '<button class="exp-icon-btn exp-icon-btn-edit" title="Edit" onclick="event.stopPropagation();openEditProjectModal(\'' + p.id + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>'
                      +   '</div>'
                      + '</div>';
            } else {
                html += '<div class="exp-proj-row ' + active + '" onclick="selectProject(\'' + p.id + '\')">'
                      +   '<div class="exp-proj-row-info">'
                      +     '<strong>' + p.month + ' ' + p.year + '</strong>'
                      +     '<span>&#8369;' + formatNum(p.monthlyBudget) + '</span>'
                      +   '</div>'
                      +   '<div class="exp-proj-row-actions">'
                      +     '<button class="exp-icon-btn exp-icon-btn-add" title="Move to Folder" onclick="event.stopPropagation();openMoveToFolderModal(\'' + p.id + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg></button>'
                      +     '<button class="exp-icon-btn exp-icon-btn-edit" title="Edit" onclick="event.stopPropagation();openEditProjectModal(\'' + p.id + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>'
                      +   '</div>'
                      + '</div>';
            }
        });
    }

    el.innerHTML = html;
}

function toggleFolder(folderId) {
    if (_expandedFolders.has(folderId)) {
        _expandedFolders.delete(folderId);
        _renderAllPanels();
    } else {
        _expandedFolders.add(folderId);
        selectFolder(folderId);
    }
}

function selectFolder(folderId) {
    expCurrentFolder  = expFolders.find(f => f.id === folderId) || null;
    expCurrentProject = null;
    _setOverviewEmpty(false);

    // Show Billing Summary + folder KPIs; hide Total Fund Allocated Remaining + Budget Status cards — folder view
    const _bsCardSF = document.getElementById('expBillingSummaryCard');
    if (_bsCardSF) _bsCardSF.style.display = '';
    const _folderKpis = document.getElementById('expKpiFolderCards');
    if (_folderKpis) _folderKpis.style.display = 'contents';
    const _varCardSF = document.getElementById('expVarianceCard');
    if (_varCardSF) _varCardSF.style.display = 'none';
    const _statusCardSF = document.getElementById('expKpiStatusCard');
    if (_statusCardSF) _statusCardSF.style.display = 'none';

    // Unsubscribe from any month-level listeners
    expUnsubscribers.forEach(u => u());
    expUnsubscribers = [];
    expExpenses = [];
    expPayroll  = [];

    const label = expCurrentFolder ? expCurrentFolder.name : 'No project selected';
    ['expBadgeOverview','expBadgeExpenses','expBadgePayroll','expBadgeReports']
        .forEach(bid => setText(bid, label));

    renderProjectPanel('expOverviewList');
    renderProjectPanel('expExpensesList');
    renderProjectPanel('expPayrollList');
    populateMonthDropdown();
    renderExpensesTable();
    renderPayrollTable();
    subscribeFolderData(folderId);
}

// ════════════════════════════════════════════════════════════
// EDIT PROJECT
// ════════════════════════════════════════════════════════════
function openEditProjectModal(projectId) {
    const p = expProjects.find(p => p.id === projectId);
    if (!p) return;
    document.getElementById('editProjectId').value  = p.id;
    document.getElementById('editProjMonth').value  = p.month;
    document.getElementById('editProjYear').value   = p.year;
    // Funding source
    const funding = p.fundingType || 'mobilization';
    const radio = document.querySelector(`input[name="editFundingType"][value="${funding}"]`);
    if (radio) radio.checked = true;
    // Budget — formatted with commas
    const isPresident = funding === 'president';
    const budgetEl = document.getElementById('editProjBudget');
    if (budgetEl) budgetEl.value = isPresident ? '' : (p.monthlyBudget ? Number(p.monthlyBudget).toLocaleString('en-PH', {minimumFractionDigits:2, maximumFractionDigits:2}) : '');
    _pcPrepareEditProjectAllocation(p);
    _bpPayOpen('editProject', _bpPayMap[p.id]);
    const firstBox = document.getElementById('editProjectFirst');
    if (firstBox) firstBox.checked = false;
    const numberBox = document.getElementById('editProjectNumber');
    if (numberBox) numberBox.value = '';   // refilled with this billing's own number
    onEditFundingTypeChange();
    window.InputtedBy && InputtedBy.mark('editProjectForm', p, 'prepend');   // 0147
    openExpModal('editProjectModal');
}

// ── How the client paid a billing (0142, owner 20 Dec 2026) ──────────────
// Payment method, reference number and a receipt photo, in Add and Edit billing period
// (mode = 'createProject' / 'editProject'). Saved on project_budgets beside the amount they
// describe: owner accounts only, all optional. Labels only, outside the money model: they never
// change an amount, Spent, Earned or Profit. A Cover period has no client payment, so it asks for none.
const BP_PAY_METHODS = [['bank_transfer', 'Bank Transfer'], ['gcash', 'GCash'], ['cash', 'Cash'], ['cheque', 'Cheque']];
// 0143: a bank transfer names its bank — Add Expense's list; any other bank is typed.
const BP_PAY_BANKS = ['BDO', 'BPI', 'Metrobank'];
window.bpPayMethodLabel = function (tag, bank) {
    const m = BP_PAY_METHODS.find(x => x[0] === tag);
    if (!m) return '';
    return tag === 'bank_transfer' && bank ? m[1] + ' (' + bank + ')' : m[1];
};
// A budget row's payment details, or null when none is recorded.
window.bpPaymentOf = function (row) {
    const pay = { method: (row && row.paymentMethod) || '', bank: (row && row.paymentBank) || '', reference: (row && row.paymentReference) || '', receiptPath: (row && row.paymentReceiptPath) || '' };
    return pay.method || pay.reference || pay.receiptPath ? pay : null;
};
// Per window: what was saved when it opened, the photo chosen since, and where that photo was stored.
const _bpPay = {};
const _bpPayEl = (mode, id) => document.getElementById(mode + 'Pay' + id);

function _bpPayOpen(mode, saved) {
    const old = _bpPay[mode];
    if (old && old.preview) URL.revokeObjectURL(old.preview);
    _bpPay[mode] = { saved: saved || { method: '', bank: '', reference: '', receiptPath: '' }, file: null, preview: '', storedPath: '', removed: false };
    const box = _bpPayEl(mode, '');
    if (box) box.hidden = !_pcIsOwner();
    BP_PAY_METHODS.forEach(([k]) => { const r = _bpPayEl(mode, 'Method-' + k); if (r) r.checked = k === _bpPay[mode].saved.method; });
    const bank = _bpPay[mode].saved.bank || '', listed = BP_PAY_BANKS.includes(bank);
    [...BP_PAY_BANKS, 'other'].forEach(b => { const r = _bpPayEl(mode, 'Bank-' + b); if (r) r.checked = b === (listed ? bank : bank && 'other'); });
    const typed = _bpPayEl(mode, 'BankOther');
    if (typed) typed.value = listed ? '' : bank;
    const ref = _bpPayEl(mode, 'Ref');
    if (ref) ref.value = _bpPay[mode].saved.reference;
    const input = _bpPayEl(mode, 'Photo');
    if (input) input.value = '';
    _bpPayError(mode, '');
    window.bpPayMethodChanged(mode);
    _bpPayShowPhoto(mode);
}
// where: 'Err' under the photo, 'BankErr' under the banks.
function _bpPayError(mode, text, where) {
    const el = _bpPayEl(mode, where || 'Err');
    if (!el) return;
    el.textContent = text; el.hidden = !text;
    if (text && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });   // the window's body scrolls
}
function _bpPayPicked(mode) {
    const m = BP_PAY_METHODS.find(([k]) => { const r = _bpPayEl(mode, 'Method-' + k); return !!(r && r.checked); });
    return m ? m[0] : '';
}
window.bpPayMethodChanged = function (mode) {
    const picked = _bpPayPicked(mode);
    const clear = _bpPayEl(mode, 'MethodClear');
    if (clear) clear.hidden = !picked;
    const banks = _bpPayEl(mode, 'BankBox');
    if (banks) banks.hidden = picked !== 'bank_transfer';
    window.bpPayBankChanged(mode);
};
// "Other bank" opens the name box; byHand moves the cursor there.
window.bpPayBankChanged = function (mode, byHand) {
    const other = _bpPayEl(mode, 'Bank-other'), typed = _bpPayEl(mode, 'BankOther');
    if (typed) typed.hidden = !(other && other.checked);
    if (byHand && typed && !typed.hidden) typed.focus();
    _bpPayError(mode, '', 'BankErr');
};
// The bank of a bank transfer, '' for any other method.
function _bpPayBank(mode) {
    if (_bpPayPicked(mode) !== 'bank_transfer') return '';
    const listed = BP_PAY_BANKS.find(b => _bpPayEl(mode, 'Bank-' + b)?.checked);
    if (listed) return listed;
    return _bpPayEl(mode, 'Bank-other')?.checked ? String(_bpPayEl(mode, 'BankOther')?.value || '').trim().slice(0, 60) : '';
}
window.bpPayClearMethod = function (mode) {
    BP_PAY_METHODS.forEach(([k]) => { const r = _bpPayEl(mode, 'Method-' + k); if (r) r.checked = false; });
    window.bpPayMethodChanged(mode);
};
// The photo now in the window: the one just chosen, else the saved one, else the Upload button.
function _bpPayShowPhoto(mode) {
    const s = _bpPay[mode];
    const savedPath = s.removed ? '' : s.saved.receiptPath;
    const url = s.preview || (savedPath ? window.DacsReceipts.publicUrl(savedPath) : '');
    const row = _bpPayEl(mode, 'Receipt'), upload = _bpPayEl(mode, 'Upload');
    if (row) row.hidden = !url;
    if (upload) upload.hidden = !!url;
    const link = _bpPayEl(mode, 'ReceiptLink'), img = _bpPayEl(mode, 'ReceiptImg'), name = _bpPayEl(mode, 'ReceiptName');
    if (link) { if (url) link.href = url; else link.removeAttribute('href'); }
    if (img) { if (url) img.src = url; else img.removeAttribute('src'); }
    if (name) name.textContent = s.file ? s.file.name : (url ? 'Receipt saved' : '');
}
window.bpPayPhotoChanged = function (mode, input) {
    const s = _bpPay[mode];
    const file = (input && input.files && input.files[0]) || null;
    if (!s || !file) return;   // the file picker was cancelled: keep what is there
    input.value = '';          // choosing the same file again still counts as a change
    if (!/^image\//.test(file.type || '')) { _bpPayError(mode, 'Please choose a photo or screenshot (JPG or PNG).'); return; }
    if (s.preview) URL.revokeObjectURL(s.preview);
    s.file = file; s.preview = URL.createObjectURL(file); s.storedPath = '';
    _bpPayError(mode, '');
    _bpPayShowPhoto(mode);
};
// Takes away the photo just chosen, or marks the saved one to be removed on Save.
window.bpPayRemovePhoto = function (mode) {
    const s = _bpPay[mode];
    if (!s) return;
    if (s.preview) URL.revokeObjectURL(s.preview);
    if (!s.file) s.removed = true;
    s.file = null; s.preview = ''; s.storedPath = '';
    _bpPayError(mode, '');
    _bpPayShowPhoto(mode);
};
// The payment fields to save with the amount: only the ones that changed, so a billing saved
// without touching them sends nothing. The photo is stored first; if that fails, nothing is saved.
async function _bpPayPatch(mode) {
    const s = _bpPay[mode];
    if (!s || !_pcIsOwner()) return {};
    const method = _bpPayPicked(mode), bank = _bpPayBank(mode);
    if (method === 'bank_transfer' && !bank) {
        const other = _bpPayEl(mode, 'Bank-other')?.checked;
        throw Object.assign(new Error(other ? 'Type the bank\'s name.' : 'Choose which bank.'), { where: 'BankErr' });
    }
    const reference = String(_bpPayEl(mode, 'Ref')?.value || '').trim().slice(0, 100);
    if (s.file && !s.storedPath) {
        const R = window.DacsReceipts;
        const path = R.receiptPath('billing', _uid());
        const { error } = await window.sbClient.storage.from('uploads')
            .upload(path, await R.compressToBlob(s.file), { upsert: false, contentType: 'image/jpeg' });
        if (error) throw new Error('Couldn\'t upload the receipt photo: ' + (error.message || error));
        s.storedPath = path;   // kept, so pressing Save again does not upload it twice
    }
    const receiptPath = s.storedPath || (s.removed ? '' : s.saved.receiptPath);
    const patch = {};
    // The database checks the two together, so a changed bank always travels with its method.
    const savedBank = s.saved.bank || '';
    if (method !== s.saved.method || bank !== savedBank) patch.paymentMethod = method || null;
    if (bank !== savedBank) patch.paymentBank = bank || null;
    if (reference !== s.saved.reference) patch.paymentReference = reference || null;
    if (receiptPath !== s.saved.receiptPath) patch.paymentReceiptPath = receiptPath || null;
    return patch;
}
// A plain reason when the columns are not there yet, else ''.
function _bpPayNeedsUpdate(err) {
    return /payment_(method|bank|reference|receipt_path)/.test(String((err && err.message) || err || ''))
        ? 'Saving payment details needs database update 0143 applied first.' : '';
}
// A bank reference names one transfer, so the same one on two billings of a project is one payment
// entered twice. Returns why the save stops, else ''. Only a reference typed here is checked (one
// saved before is left alone), and only for owner accounts, who alone hold the saved ones. This
// replaced "one progress billing a month", which also stopped a real second payment (owner, 21 Dec 2026).
function _bpPayDupe(mode, folderId, selfId) {
    const s = _bpPay[mode];
    if (!s || !_pcIsOwner()) return '';
    const norm = (v) => String(v || '').replace(/\s+/g, '').toLowerCase();
    const ref = norm(_bpPayEl(mode, 'Ref')?.value);
    if (!ref || ref === norm(s.saved.reference)) return '';
    const other = expProjects.find(p => p.id !== selfId && p.folderId === (folderId || null)
        && p.fundingType !== 'president' && norm(_bpPayMap[p.id] && _bpPayMap[p.id].reference) === ref);
    return other ? 'This reference number is already on ' + _pcFundingLabel(other) + ' (' + other.month + ' ' + other.year
        + ') of this project, so this payment is already recorded. To change it, edit that billing.' : '';
}

// The amount box's label, shared by Add and Edit billing period.
// No "(₱)" here — the field carries its own peso glyph.
const _FUNDING_AMOUNT_LABELS = { mobilization:'Mobilization amount', downpayment:'Downpayment amount',
                                 progress:'Progress billing amount', final:'Final payment amount' };
// What a Downpayment will be called with the month and year now in the window: "Downpayment" when it is
// the project's first, else "Partial Downpayment 1", 2, … (pfNumberDownpayments). Named on the choice
// itself and on the amount box, in both windows. "Make this one the Downpayment" (0145) swaps them.
function _bpDownpaymentNames(mode) {
    const add = mode === 'createProject';
    const own = add ? null : expProjects.find(p => p.id === document.getElementById('editProjectId').value);
    const month = document.getElementById(add ? 'projMonth' : 'editProjMonth').value;
    const year  = Number(document.getElementById(add ? 'projYear' : 'editProjYear').value) || 0;
    const me = { id: own ? own.id : '', folderId: add ? _pendingFolderId : (own && own.folderId), fundingType: 'downpayment',
                 createdAt: own && own.createdAt, downpaymentFirstAt: own && own.downpaymentFirstAt,
                 month, year: month && year ? year : 9999 };   // no date yet = the latest
    const all = pfNumberDownpayments([...expProjects.filter(p => p !== own).map(p => ({ ...p })), me]);
    const name = pfDownpaymentName(me);
    // What the present Downpayment becomes if this one takes its place.
    const first = name === 'Downpayment' ? null : all.find(p => p.folderId === me.folderId && p.fundingType === 'downpayment' && !p.partialNo);
    me.downpaymentFirstAt = '9999-12-31T00:00:00Z';
    pfNumberDownpayments(all);
    return { name, first, firstBecomes: first && pfDownpaymentName(first) };
}
window.bpNameDownpayment = function (mode) {
    const add = mode === 'createProject', el = id => document.getElementById(mode + id);
    const names = _bpDownpaymentNames(mode), box = el('First'), wrap = el('FirstWrap'), note = el('FirstNote');
    const picked = document.querySelector('input[name="' + (add ? 'fundingType' : 'editFundingType') + '"]:checked')?.value;
    const offer = picked === 'downpayment' && !!names.first;
    if (wrap) wrap.hidden = !offer;
    if (box && !offer) box.checked = false;
    if (note && offer) {
        const f = names.first, amount = _pcIsOwner() && Number(f.monthlyBudget) > 0
            ? ' (₱' + Number(f.monthlyBudget).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ')' : '';
        note.textContent = 'The ' + [f.month, f.year].filter(Boolean).join(' ') + ' one' + amount + ' becomes ' + names.firstBecomes + '.';
    }
    const name = box && box.checked ? 'Downpayment' : names.name, partial = name !== 'Downpayment';
    const title = el('DownName'), sub = el('DownSub');
    if (title) title.textContent = name;
    if (sub) sub.textContent = partial ? 'Another part of the downpayment' : "Client's first payment";
    const label = document.getElementById(add ? 'projBudgetLabel' : 'editProjBudgetLabel');
    if (label && picked === 'downpayment') label.textContent = name + ' amount';
};
// Saved only when ticked: the time of the choice, and the newest choice wins (pfNumberDownpayments).
function _bpFirstPatch(mode) {
    return document.getElementById(mode + 'First')?.checked
        ? { downpaymentFirstAt: firebase.firestore.FieldValue.serverTimestamp() } : {};
}
function _bpFirstNeedsUpdate(err) {
    return /downpayment_first_at/.test(String(err?.message || '')) ? 'Choosing the Downpayment needs database update 0145 first.' : '';
}
// ── Progress billing number (owner, 21 Dec 2026) ─────────────────────────
// The Billing # box in both windows, on a Progress Billing only. It starts at the next number (Add) or the
// billing's own (Edit). Another number moves the ones in the way (pfPlaceProgressBilling), and the note under the
// box says which before anything is saved. A number is a name, not money, so staff see it too.
function _bpNumberPlace(mode) {
    const add = mode === 'createProject';
    const selfId = add ? null : document.getElementById('editProjectId').value;
    const own = add ? null : expProjects.find(p => p.id === selfId);
    return pfPlaceProgressBilling(expProjects, add ? _pendingFolderId : own && own.folderId, selfId,
        document.getElementById(mode + 'Number')?.value);
}
function _bpNumberText(place) {
    if (place.error) return place.error;
    const moves = place.changes.map(c => '#' + c.from + (c.month ? ' (' + [c.month, c.year].filter(Boolean).join(' ') + ')' : '') + ' becomes #' + c.to);
    return 'This will be Progress Billing #' + place.number + (moves.length ? '. Saving also changes ' + moves.join(', ') + '.' : '');
}
// fill: the window just opened or the choice changed, so an empty box takes the suggested number.
// Typing never refills it, so the box can be cleared and retyped.
window.bpNumberChanged = function (mode, fill) {
    const add = mode === 'createProject';
    const on = document.querySelector('input[name="' + (add ? 'fundingType' : 'editFundingType') + '"]:checked')?.value === 'progress';
    const wrap = document.getElementById(mode + 'NumberWrap'), box = document.getElementById(mode + 'Number');
    const note = document.getElementById(add ? 'progressBillingHint' : 'editProjectNumberNote');
    if (wrap) wrap.hidden = !on;
    if (note) note.style.display = on ? '' : 'none';
    if (!on) return;
    let place = _bpNumberPlace(mode);
    if (fill && box && !String(box.value || '').trim()) { box.value = String(place.next); place = _bpNumberPlace(mode); }
    if (note) {
        note.textContent = _bpNumberText(place);
        if (note.classList) note.classList.toggle('epr-hint--err', !!place.error);
    }
};
// Moves the ones in the way after the billing itself is saved, the furthest first. Never throws: the billing
// is kept, and one that could not move is named, since it now shares a number (the Billing Periods list flags it).
async function _bpMoveNumbers(place) {
    const order = place.changes.slice().sort((a, b) => Math.abs(b.from - place.number) - Math.abs(a.from - place.number));
    for (const c of order) {
        try { await db.collection('projects').doc(c.id).update({ billingNumber: c.to }); }
        catch (err) {
            return 'Saved, but Progress Billing #' + c.from + (c.month ? ' (' + [c.month, c.year].filter(Boolean).join(' ') + ')' : '')
                + ' could not change to #' + c.to + ': ' + ((err && err.message) || err) + '. Two billings now share a number: edit one to fix it.';
        }
    }
    return '';
}
function onEditFundingTypeChange() {
    const sel = document.querySelector('input[name="editFundingType"]:checked');
    const type = sel ? sel.value : 'mobilization';
    const isPresident = type === 'president';
    const grp   = document.getElementById('editProjBudgetGroup');
    const label = document.getElementById('editProjBudgetLabel');
    const input = document.getElementById('editProjBudget');
    if (grp)   grp.style.display   = isPresident ? 'none' : '';
    if (input) input.required      = !isPresident;
    if (label) label.textContent = _FUNDING_AMOUNT_LABELS[type] || 'Total monthly budget';
    window.bpNameDownpayment('editProject');
    window.bpNumberChanged('editProject', true);
    pcRenderBillingPreview('editProject');
}

async function handleEditProject(e) {
    e.preventDefault();
    const id      = document.getElementById('editProjectId').value;
    const month   = document.getElementById('editProjMonth').value;
    const year    = parseInt(document.getElementById('editProjYear').value);
    const sel     = document.querySelector('input[name="editFundingType"]:checked');
    const funding = sel ? sel.value : 'mobilization';
    const isPresident = funding === 'president';
    const budget  = isPresident ? 0 : parseFloat((document.getElementById('editProjBudget').value||'').replace(/,/g,'')) || 0;
    const previous = expProjects.find(project => project.id === id);
    let existingPolicy = null;
    let requestedPolicy = null;
    let reason = '';
    if (!id || !month || !year) return;
    if (_pcIsOwner() && previous?.fundingType === 'president' && !isPresident && budget <= 0) {
        showExpNotif('A billing amount is required when switching from Cover Expenses.', 'error');
        return;
    }
    if (_pcIsOwner() && !isPresident) {
        // Validate the allocation gate before changing the period itself so a
        // missing reason cannot leave a partly-applied edit behind.
        existingPolicy = _pcAllocationMap[id] ? { ..._pcAllocationMap[id] } : null;
        requestedPolicy = typeof window.pcReadPolicyInputs === 'function'
            ? window.pcReadPolicyInputs('editProject')
            : null;
        reason = document.getElementById('editProjAllocationReason')?.value?.trim() || '';
        if (!requestedPolicy) {
            showExpNotif('Allocation percentages must total 100.00%.', 'error');
            return;
        }
        if (!existingPolicy && previous?.fundingType !== 'president' && !reason) {
            showExpNotif('A reason is required to apply the allocation policy.', 'error');
            return;
        }
        if (existingPolicy && _pcAllocationChanged(existingPolicy, requestedPolicy) && !reason) {
            showExpNotif('A reason is required when allocation percentages change.', 'error');
            return;
        }
    }
    const sameRef = !isPresident && _bpPayDupe('editProject', previous && previous.folderId, id);
    if (sameRef) { _bpPayError('editProject', sameRef); return; }
    // A progress billing's number: sent only when it changes (or the billing becomes one).
    const place = funding === 'progress' ? _bpNumberPlace('editProject') : null;
    if (place && place.error) { showExpNotif(place.error, 'error'); return; }
    const numberPatch = place && (previous?.fundingType !== 'progress' || place.number !== Number(previous.billingNumber))
        ? { billingNumber: place.number } : {};

    try {
        showExpLoading('editProjectBtn', true);
        let pay = {};
        if (!isPresident) {
            try { pay = await _bpPayPatch('editProject'); }
            catch (err) { _bpPayError('editProject', err.message, err.where); return; }   // nothing saved yet
        }
        // `isPresident` used to be written here and there is NO is_president
        // column on `projects` (see 0001: month, year, funding_type,
        // billing_number…), so every edit failed the whole update — including
        // the month, year and funding type the user actually changed.
        //
        // It is not re-added as a column on purpose: it is derived, not stored.
        // "President-funded" means exactly `fundingType === 'president'`, which
        // is how all six readers already decide it. A second copy could drift
        // out of step with the funding type it duplicates.
        await db.collection('projects').doc(id).update({
            month, year, fundingType: funding, ...numberPatch, ..._bpFirstPatch('editProject')
        });
        // Right after its own number, so a later failure here cannot leave two billings sharing one.
        const moveError = place ? await _bpMoveNumbers(place) : '';
        // Update confidential fund allocated in the owner-only collection.
        if (window.currentUserRole !== 'staff') {
            await db.collection('projectBudgets').doc(id)
                .set({ userId: _uid(), monthlyBudget: budget, ...pay }, { merge: true });
        }
        if (_pcIsOwner() && !isPresident) {
            // A cover period keeps its snapshot dormant. Read the raw map here
            // so switching it back can reuse that historical snapshot.
            if (!existingPolicy && previous?.fundingType === 'president') {
                await _pcInsertInitialAllocation(id, requestedPolicy);
            } else if (!existingPolicy) {
                await pcSaveAllocationAdjustment(id, requestedPolicy, reason);
            } else if (_pcAllocationChanged(existingPolicy, requestedPolicy)) {
                await pcSaveAllocationAdjustment(id, requestedPolicy, reason);
            }
        }
        if (moveError) showExpNotif(moveError, 'error');
        else showExpNotif('Project updated! ✓', 'success');
        closeExpModal('editProjectModal');
    } catch(err) {
        console.error('handleEditProject:', err);
        showExpNotif(_bpPayNeedsUpdate(err) || _bpFirstNeedsUpdate(err) || 'Failed to update project.', 'error');
    } finally {
        showExpLoading('editProjectBtn', false);
    }
}

// ════════════════════════════════════════════════════════════
// SELECT PROJECT
// ════════════════════════════════════════════════════════════
function selectProject(id) {
    expCurrentFolder  = null;
    expCurrentProject = expProjects.find(p => p.id === id) || null;
    _setOverviewEmpty(false);

    // Hide Billing Summary + folder KPIs; show Total Fund Allocated Remaining + Budget Status cards — month view
    const _bsCardSP = document.getElementById('expBillingSummaryCard');
    if (_bsCardSP) _bsCardSP.style.display = 'none';
    const _folderKpisSP = document.getElementById('expKpiFolderCards');
    if (_folderKpisSP) _folderKpisSP.style.display = 'none';
    const _varCardSP = document.getElementById('expVarianceCard');
    if (_varCardSP) _varCardSP.style.display = '';
    const _statusCardSP = document.getElementById('expKpiStatusCard');
    if (_statusCardSP) _statusCardSP.style.display = '';

    renderProjectPanel('expOverviewList');
    renderProjectPanel('expExpensesList');
    renderProjectPanel('expPayrollList');

    const label = expCurrentProject
        ? `Active: ${expCurrentProject.month} ${expCurrentProject.year}`
        : 'No project selected';
    ['expBadgeOverview','expBadgeExpenses','expBadgePayroll','expBadgeReports']
        .forEach(bid => setText(bid, label));

    expUnsubscribers.forEach(u => u());
    expUnsubscribers = [];

    if (!expCurrentProject) {
        expExpenses = [];
        expPayroll  = [];
        renderExpensesTable();
        renderPayrollTable();
        updateBudgetOverview();
        return;
    }

    const _folderId = expCurrentProject?.folderId;
    if (_folderId) {
        subscribeFolderData(_folderId);
    } else {
        subscribeExpenses();
        subscribePayroll();
    }
}

function subscribeFolderData(folderId) {
    if (!currentUser) return;
    subscribeLaborContracts(folderId);   // pakyaw / capped labor contracts (folder-level)
    const projectIds = expProjects
        .filter(p => p.folderId === folderId)
        .map(p => p.id);

    // A purchase on a project with NO billing period is tied to the project
    // itself (expenses.folderId, no projectId — migration 0096). It matches no
    // period id below, so it is loaded on its own — even with no period at all.
    let allExpenses = [];
    let folderRows  = [];
    const unsubFolderRows = db.collection('expenses')
        .where('folderId', '==', folderId)
        .where('userId', '==', _uid())
        .onSnapshot(snap => {
            folderRows = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(e => !e.projectId);
            expExpenses = allExpenses.concat(folderRows);
            updateBudgetOverview(); populateMonthDropdown(); renderExpensesTable();
        }, err => console.error('folder expenses:', err));
    expUnsubscribers.push(unsubFolderRows);
    if (projectIds.length === 0) { updateBudgetOverview(); return; }

    // Firestore 'in' supports up to 30 values; chunk if needed
    const chunks = [];
    for (let i = 0; i < projectIds.length; i += 30)
        chunks.push(projectIds.slice(i, i + 30));

    let allPayroll  = [];
    let expDone = 0, payDone = 0;
    const total = chunks.length;

    chunks.forEach(chunk => {
        const unsubExp = db.collection('expenses')
            .where('projectId', 'in', chunk)
            .where('userId', '==', _uid())
            .onSnapshot(snap => {
                const ids = new Set(chunk);
                allExpenses = allExpenses.filter(e => !ids.has(e.projectId));
                snap.docs.forEach(d => allExpenses.push({ id: d.id, ...d.data() }));
                expExpenses = allExpenses.concat(folderRows);
                expDone++;
                if (expDone >= total) { updateBudgetOverview(); populateMonthDropdown(); renderExpensesTable(); }
            });
        expUnsubscribers.push(unsubExp);

        const unsubPay = db.collection('payroll')
            .where('projectId', 'in', chunk)
            .where('userId', '==', _uid())
            .onSnapshot(snap => {
                const ids = new Set(chunk);
                allPayroll = allPayroll.filter(p => !ids.has(p.projectId));
                snap.docs.forEach(d => allPayroll.push({ id: d.id, ...d.data() }));
                expPayroll = allPayroll;
                payDone++;
                if (payDone >= total) { updateBudgetOverview(); renderPayrollTable(); }
            });
        expUnsubscribers.push(unsubPay);
    });
}

// ════════════════════════════════════════════════════════════
// REAL-TIME FIRESTORE LISTENERS
// ════════════════════════════════════════════════════════════
function subscribeExpenses() {
    if (!expCurrentProject || !currentUser) return;
    const unsub = db.collection('expenses')
        .where('projectId', '==', expCurrentProject.id)
        .where('userId', '==', _uid())
        .onSnapshot(snap => {
            expExpenses = snap.docs
                .map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => new Date(b.dateTime || 0) - new Date(a.dateTime || 0));
            populateMonthDropdown();
            renderExpensesTable();
            updateBudgetOverview();
            updateExpCharts();
        }, err => console.error('expenses listener:', err));
    expUnsubscribers.push(unsub);
}

function subscribePayroll() {
    if (!expCurrentProject || !currentUser) return;
    const unsub = db.collection('payroll')
        .where('projectId', '==', expCurrentProject.id)
        .where('userId', '==', _uid())
        .onSnapshot(snap => {
            expPayroll = snap.docs
                .map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => new Date(b.paymentDate || 0) - new Date(a.paymentDate || 0));
            renderPayrollTable();
            updateBudgetOverview();
            updateExpCharts();
        }, err => console.error('payroll listener:', err));
    expUnsubscribers.push(unsub);
}

// ════════════════════════════════════════════════════════════
// BUDGET OVERVIEW STATS
// ════════════════════════════════════════════════════════════
function _setPeriodVisibility(showCard, showVarianceRow, showAllocated, cardLabel, showPresident) {
    const periodCard     = document.getElementById('expKpiPeriodCard');
    const periodRow      = document.getElementById('expVariancePeriodRow');
    const allocatedCard  = document.getElementById('expKpiAllocatedCard');
    const presidentCard  = document.getElementById('expKpiPresidentCard');
    const periodLabel    = document.getElementById('expPeriodCardLabel');
    if (periodCard)    periodCard.style.display    = showCard                  ? '' : 'none';
    if (periodRow)     periodRow.style.display     = showVarianceRow           ? '' : 'none';
    if (allocatedCard) allocatedCard.style.display = (showAllocated !== false) ? '' : 'none';
    if (presidentCard) presidentCard.style.display = (showPresident !== false) ? '' : 'none';
    if (periodLabel)   periodLabel.textContent     = cardLabel || 'Period Budget';
}

function _updateBillingSummary(projects) {
    const statsEl     = document.getElementById('expBsStats');
    const listEl      = document.getElementById('expBillingSummaryList');
    const totalBlock  = document.getElementById('expBsTotalBlock');
    if (!listEl) return;

    // These elements live in admin.html's hidden legacy block: other code still
    // writes to and toggles them, so the ids and this signature stay. What they
    // SAY is corrected (Financial MVP Phase 1, spec 2026-11-14 §3.4): every
    // figure is named for what it measures, never "Profit" or "P&L".
    const typeOrder = ['mobilization','downpayment','progress','final','president'];
    const typeInfo  = {
        mobilization: { icon: '🚧', label: 'Mobilization' },
        downpayment:  { icon: '💰', label: 'Downpayment' },
        progress:     { icon: '📋', label: 'Progress Billing' },
        final:        { icon: '🏁', label: 'Final Payment' },
        president:    { icon: '🏦', label: 'Cover Expenses' },
    };

    const sorted = [...projects].sort((a, b) => {
        const ai = typeOrder.indexOf(a.fundingType || 'downpayment');
        const bi = typeOrder.indexOf(b.fundingType || 'downpayment');
        if (ai !== bi) return ai - bi;
        return (a.billingNumber || 0) - (b.billingNumber || 0) || (a.partialNo || 0) - (b.partialNo || 0);
    });

    // Fund balance per billing = Fund Allocated − cost CHARGED to that billing,
    // matched by period id (js/project-finance.js) — never by calendar month,
    // and never by billing number (two billings can share one). Month-by-date
    // activity is a different measure and is not used here. Project overhead
    // comes from the owner's overhead read: until it is loaded, every figure
    // that needs it says Unavailable rather than leave overhead out.
    const _bsFolder   = expCurrentFolder || (expCurrentProject?.folderId ? expFolders.find(f => f.id === expCurrentProject.folderId) : null);
    const folderId    = _bsFolder ? _bsFolder.id : (sorted[0] && sorted[0].folderId);
    const ovhLoaded   = Array.isArray(_rptOvhdRows);
    const fb = pfFundBalances({ periods: sorted, payroll: expPayroll, expenses: expExpenses,
        overhead: ovhLoaded ? _rptOvhdRows : [], folderIds: new Set([folderId]) });
    const byId        = new Map(fb.rows.map(r => [r.id, r]));
    const contractCts = pfCents(_bsFolder?.totalBudget || 0);
    const money  = c => '&#8369;' + formatNum(Math.abs(c) / 100);
    const signed = c => (c > 0 ? '+' : c < 0 ? '-' : '') + money(c);
    const tone   = c => c > 0 ? 'pos' : c < 0 ? 'neg' : 'zero';
    const NA     = PF_LABELS.unavailable;

    // ── Summary stats row ──────────────────────────────────────
    if (statsEl) {
        const clc = contractCts - fb.spentCents;
        statsEl.innerHTML =
            '<div class="exp-bs-stat">'
            +   '<div class="exp-bs-stat-val">' + money(contractCts || fb.clientBaseCents) + '</div>'
            +   '<div class="exp-bs-stat-label">' + (contractCts > 0 ? 'Total Contract' : 'Total Fund Allocated') + '</div>'
            + '</div>'
            + '<div class="exp-bs-stat">'
            +   '<div class="exp-bs-stat-val spent">' + (ovhLoaded ? money(fb.spentCents) : NA) + '</div>'
            +   '<div class="exp-bs-stat-label">Cost to date</div>'
            + '</div>'
            + '<div class="exp-bs-stat">'
            +   '<div class="exp-bs-stat-val ' + (ovhLoaded && contractCts > 0 ? tone(clc) : '') + '">'
            +     (ovhLoaded && contractCts > 0 ? signed(clc) : NA) + '</div>'
            +   '<div class="exp-bs-stat-label">' + PF_LABELS.contractLessCost + '</div>'
            + '</div>';
    }

    // ── Entry rows ─────────────────────────────────────────────
    let listHtml = pfDuplicateBillingNumbers(sorted).map(g =>
        '<p class="exp-bs-duplicate" role="note">&#9888; ' + _mvpEsc(pfDuplicateText(g)) + '</p>').join('');

    sorted.forEach(p => {
        const ft      = p.fundingType || 'downpayment';
        const info    = typeInfo[ft] || { icon: '💸', label: ft };
        const row     = byId.get(p.id);
        const isCover = row.cover;
        const label   = ft === 'progress'
            ? info.icon + ' ' + info.label + ' #' + (p.billingNumber || '?')
            : info.icon + ' ' + (ft === 'downpayment' ? pfDownpaymentName(p) : info.label);
        const chip    = isCover
            ? PF_LABELS.companyFronted + ' ' + money(row.companyFrontedCents)
            : PF_LABELS.fundBalance + ' ' + signed(row.balanceCents);

        // Bar: allocated width + charged width (relative to the larger)
        const maxRef  = Math.max(row.baseCents, row.chargedCents, 1);
        const recW    = Math.min((row.baseCents    / maxRef) * 100, 100).toFixed(1);
        const sptW    = Math.min((row.chargedCents / maxRef) * 100, 100).toFixed(1);

        listHtml +=
            '<div class="exp-bs-entry' + (isCover ? ' exp-bs-entry-cover' : '') + '" data-period-id="' + _mvpEsc(p.id) + '">'
            +   '<div class="exp-bs-entry-top">'
            +     '<div class="exp-bs-entry-info">'
            +       '<span class="exp-bs-entry-label">' + label + '</span>'
            +       '<span class="exp-bs-entry-period">' + _mvpEsc(p.month) + ' ' + _mvpEsc(p.year) + '</span>'
            +     '</div>'
            +     '<div class="exp-bs-entry-amounts">'
            +       '<span class="exp-bs-entry-received">' + money(isCover ? row.chargedCents : row.baseCents) + '</span>'
            +       '<span class="exp-bs-entry-bal ' + (isCover ? 'neg' : tone(row.balanceCents)) + '">' + chip + '</span>'
            +     '</div>'
            +   '</div>'
            +   '<div class="exp-bs-bar-track">'
            +     (isCover
                    ? '<div class="exp-bs-bar-cover" style="width:' + sptW + '%"></div>'
                    : '<div class="exp-bs-bar-rec" style="width:' + recW + '%"></div>'
                    +  '<div class="exp-bs-bar-spent" style="width:' + sptW + '%"></div>')
            +   '</div>'
            +   '<div class="exp-bs-bar-labels">'
            +     (isCover
                    ? '<span>Covers ' + money(row.chargedCents) + ' of cost charged to it</span>'
                    : '<span style="color:#3b82f6">' + money(row.baseCents) + ' allocated</span>'
                    +  '<span style="color:#f59e0b">' + money(row.chargedCents) + ' charged</span>')
            +   '</div>'
            + '</div>';
    });

    // Cost with no billing period is still Spent: it is listed, so the list
    // adds up to the total below.
    if (fb.notChargedRows.expenses || fb.notChargedRows.overhead || !ovhLoaded) {
        listHtml +=
            '<div class="exp-bs-entry exp-bs-entry-cover">'
            +   '<div class="exp-bs-entry-top">'
            +     '<div class="exp-bs-entry-info"><span class="exp-bs-entry-label">' + PF_LABELS.notCharged + '</span>'
            +       '<span class="exp-bs-entry-period">' + fb.notChargedRows.expenses + ' expense'
            +         (fb.notChargedRows.expenses === 1 ? '' : 's') + ' · ' + fb.notChargedRows.overhead + ' overhead row'
            +         (fb.notChargedRows.overhead === 1 ? '' : 's') + '</span></div>'
            +     '<div class="exp-bs-entry-amounts"><span class="exp-bs-entry-received">'
            +       (ovhLoaded ? money(fb.notChargedCents) : NA) + '</span></div>'
            +   '</div>'
            + '</div>';
    }

    listEl.innerHTML = listHtml || '<p class="exp-empty" style="padding:1rem 0">No billing data yet.</p>';

    // ── Grand total block: Fund Allocated − Spent, the reserve included ──
    if (totalBlock) {
        const t = fb.totalRemainingCents;
        totalBlock.innerHTML =
            '<div class="exp-bs-total-row">'
            +   '<div class="exp-bs-total-label"><i data-lucide="sigma" class="inline-icon"></i> ' + PF_LABELS.totalRemaining + '</div>'
            +   '<div class="exp-bs-total-val" style="color:' + (!ovhLoaded ? '#6b7280' : t > 0 ? '#059669' : t < 0 ? '#ef4444' : '#6b7280') + '">'
            +     (ovhLoaded ? signed(t) : NA) + '</div>'
            + '</div>';
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }
}

function _updateBudgetOverviewFolder() {
    const folder      = expCurrentFolder;
    const folderProjs = expProjects.filter(p => p.folderId === folder.id);
    const hasPresident = folderProjs.some(p => p.fundingType === 'president');
    const hasClient    = folderProjs.some(p => p.fundingType !== 'president');
    // folder view: hide period card + row; show president/allocated cards only if relevant months exist
    _setPeriodVisibility(false, false, hasClient, 'Period Budget', hasPresident);
    const contractVal = folder.totalBudget || 0;
    const totalAlloc  = folderProjs.reduce((s, p) => s + (p.monthlyBudget || 0), 0);
    const mCount      = folderProjs.length;

    // Badge
    ['expBadgeOverview','expBadgeExpenses','expBadgePayroll','expBadgeReports']
        .forEach(bid => setText(bid, folder.name + ' — All Months'));

    // KPI top row
    const clientProjs  = folderProjs.filter(p => p.fundingType !== 'president');
    const presProjs    = folderProjs.filter(p => p.fundingType === 'president');
    const clientAlloc  = clientProjs.reduce((s, p) => s + (p.monthlyBudget || 0), 0);
    // Cover expenses: sum all expenses flagged as coverExpense or charged to a president-type project
    const _presProjIds = new Set(presProjs.map(p => p.id));
    const presSpent    = expExpenses.filter(e => e.coverExpense || _presProjIds.has(e.projectId))
                                    .reduce((s, e) => s + (e.amount || 0), 0)
                       + expPayroll.filter(pr => _presProjIds.has(pr.projectId))
                                   .reduce((s, pr) => s + (pr.totalSalary || 0), 0);

    setText('expFolderBudget',  contractVal > 0 ? '₱' + formatNum(contractVal) : '—');
    setText('expTotalMonthlyAllocations', clientAlloc > 0 ? '₱' + formatNum(clientAlloc) : '—');
    setText('expAllocatedMonthCount', clientProjs.length + ' billing month' + (clientProjs.length !== 1 ? 's' : ''));

    // ── Delta: Total Contract − Total Fund Allocated ──────────
    const _totalCost = expExpenses.reduce((s, e) => s + (e.amount || 0), 0)
                     + expPayroll.reduce((s, p) => s + (p.totalSalary || 0), 0);

    const _setDelta = (valId, badgeId, delta, labels) => {
        const el = document.getElementById(valId);
        const be = document.getElementById(badgeId);
        if (el) { el.textContent = (delta < 0 ? '-' : '+') + '₱' + formatNum(Math.abs(delta)); el.style.color = delta >= 0 ? '#059669' : '#ef4444'; }
        if (be) { const s = delta > 0 ? labels[0] : delta < 0 ? labels[1] : labels[2];
            be.textContent = s.text; be.style.background = s.bg; be.style.color = s.col; }
    };

    // Contract − Fund Allocated is what is left of the contract to allocate —
    // never profit, and not "unbilled" either: Project Control has no verified billings yet.
    const _cla = { text: PF_LABELS.contractLessAllocated, bg: '#e5e7eb', col: '#374151' };
    _setDelta('expContractDeltaVal', 'expContractDeltaBadge', contractVal - clientAlloc, [_cla, _cla, _cla]);

    // ── Delta: Total Contract − Total Cost (contract variance) ──
    _setDelta('expContractVsSpentVal', 'expContractVsSpentBadge', contractVal - _totalCost, [
        { text: 'Under Budget', bg: '#d1fae5', col: '#065f46' },
        { text: 'Over Budget',  bg: '#fee2e2', col: '#991b1b' },
        { text: 'On Budget',    bg: '#e5e7eb', col: '#374151' }
    ]);

    // ── Delta: Total Fund Allocated − Total Cost ───────────────
    {
        const delta2   = clientAlloc - _totalCost;
        const pct2     = clientAlloc > 0 ? (_totalCost / clientAlloc) * 100 : 0;
        const deltaEl2 = document.getElementById('expReceivedDeltaVal');
        const badgeEl2 = document.getElementById('expReceivedDeltaBadge');
        if (deltaEl2) { deltaEl2.textContent = (delta2 < 0 ? '-' : '+') + '₱' + formatNum(Math.abs(delta2)); deltaEl2.style.color = delta2 >= 0 ? '#059669' : '#ef4444'; }
        if (badgeEl2) {
            if (pct2 > 100)     { badgeEl2.textContent = 'Negative'; badgeEl2.style.background = '#fee2e2'; badgeEl2.style.color = '#991b1b'; }
            else if (pct2 > 80) { badgeEl2.textContent = 'Warning';  badgeEl2.style.background = '#fef3c7'; badgeEl2.style.color = '#92400e'; }
            else                { badgeEl2.textContent = 'Good';     badgeEl2.style.background = '#d1fae5'; badgeEl2.style.color = '#065f46'; }
        }
    }

    // ── Inline Budget Status: Total Contract ────────────────────
    {
        const pct    = contractVal > 0 ? (_totalCost / contractVal) * 100 : 0;
        const isOver = pct > 100, isWarn = pct > 80;
        const label  = isOver ? 'BAD' : isWarn ? 'WARNING' : 'HEALTHY';
        const col    = isOver ? { bg:'#fee2e2', c:'#991b1b' } : isWarn ? { bg:'#fef3c7', c:'#92400e' } : { bg:'#d1fae5', c:'#065f46' };
        const pctEl  = document.getElementById('expFolderContractStatusPct');
        const badEl  = document.getElementById('expFolderContractStatusBadge');
        const subEl  = document.getElementById('expFolderContractStatusSub');
        if (pctEl)  pctEl.textContent  = pct.toFixed(1) + '%';
        if (badEl)  { badEl.textContent = label; badEl.style.background = col.bg; badEl.style.color = col.c; }
        if (subEl)  subEl.textContent  = 'utilized of contract';
    }

    // ── Inline Budget Status: Cover Expenses (0-4%=NONE, 5-9%=WARNING, ≥10%=CRITICAL) ──
    {
        const coverPct = contractVal > 0 ? (presSpent / contractVal) * 100 : 0;
        const label    = coverPct >= 10 ? 'CRITICAL' : coverPct >= 5 ? 'WARNING' : 'NONE';
        const col      = coverPct >= 10 ? { bg:'#fee2e2', c:'#991b1b' }
                       : coverPct >= 5  ? { bg:'#fef3c7', c:'#92400e' }
                       :                  { bg:'#e5e7eb', c:'#374151' };
        const pctEl = document.getElementById('expFolderCoverStatusPct');
        const badEl = document.getElementById('expFolderCoverStatusBadge');
        if (pctEl) pctEl.textContent = coverPct.toFixed(1) + '%';
        if (badEl) { badEl.textContent = label; badEl.style.background = col.bg; badEl.style.color = col.c; }
    }

    // ── Inline Budget Status: Total Fund Allocated ─────────────
    {
        const pct2   = clientAlloc > 0 ? (_totalCost / clientAlloc) * 100 : 0;
        const isOver = pct2 > 100, isWarn = pct2 > 80;
        const label  = isOver ? 'BAD' : isWarn ? 'WARNING' : 'HEALTHY';
        const col    = isOver ? { bg:'#fee2e2', c:'#991b1b' } : isWarn ? { bg:'#fef3c7', c:'#92400e' } : { bg:'#d1fae5', c:'#065f46' };
        const pctEl  = document.getElementById('expFolderReceivedStatusPct');
        const badEl  = document.getElementById('expFolderReceivedStatusBadge');
        const subEl  = document.getElementById('expFolderReceivedStatusSub');
        if (pctEl)  pctEl.textContent  = pct2.toFixed(1) + '%';
        if (badEl)  { badEl.textContent = label; badEl.style.background = col.bg; badEl.style.color = col.c; }
        if (subEl)  subEl.textContent  = 'utilized of budget received';
    }
    setText('expTotalPresidentCover',       presSpent > 0 ? '₱' + formatNum(presSpent) : '—');
    setText('expPresidentCoverCount',       presProjs.length + ' month' + (presProjs.length !== 1 ? 's' : '') + ' covered');
    setText('expFolderTotalPresidentCover', presSpent > 0 ? '₱' + formatNum(presSpent) : (presProjs.length > 0 ? '₱0.00' : '—'));
    setText('expFolderPresidentCoverCount', presProjs.length + ' month' + (presProjs.length !== 1 ? 's' : '') + ' covered');
    setText('expTotalBudget',   '₱' + formatNum(totalAlloc));
    setText('expPeriodLabel',   mCount + ' months · all periods');

    // Update _spent per project so president-month rows show actual totals in sidebar
    folderProjs.forEach(p => {
        const projExp = expExpenses.filter(e => e.projectId === p.id).reduce((s, e) => s + (e.amount || 0), 0);
        const projPay = expPayroll.filter(r => r.projectId === p.id).reduce((s, r) => s + (r.totalSalary || 0), 0);
        p._spent = projExp + projPay;
    });
    renderProjectPanel('expOverviewList');

    // Cost breakdown — use real aggregated expenses & payroll
    const exps    = expExpenses.reduce((s, e) => s + (e.amount || 0), 0);
    const pay     = expPayroll.reduce((s, p) => s + (p.totalSalary || 0), 0);
    const spent   = exps + pay;
    // When all months are president-covered, totalAlloc=0 — fall back to contractVal
    const budgetRef = totalAlloc > 0 ? totalAlloc : contractVal;
    const expPct  = budgetRef > 0 ? (exps / budgetRef) * 100 : 0;
    const payPct  = budgetRef > 0 ? (pay  / budgetRef) * 100 : 0;

    setText('expTotalExpenses', '₱' + formatNum(exps));
    setText('expExpenseCount',  expExpenses.length + ' transaction' + (expExpenses.length !== 1 ? 's' : ''));
    const pctLabel = totalAlloc > 0 ? '% of budget' : '% of contract';
    setText('expExpPct',        expPct.toFixed(1) + pctLabel);
    setBar('expExpBar', expPct);

    setText('expTotalPayroll',  '₱' + formatNum(pay));
    const workerSet = new Set(expPayroll.map(p => p.workerName || p.id));
    setText('expPayrollCount',  workerSet.size + ' worker' + (workerSet.size !== 1 ? 's' : ''));
    setText('expPayPct',        payPct.toFixed(1) + pctLabel);
    setBar('expPayBar', payPct);

    setText('expTotalSpent',    '₱' + formatNum(spent));
    setText('expSpentOfContract', contractVal > 0 ? (spent / contractVal * 100).toFixed(1) + '% of contract value' : '');
    setBar('expSpentBar', contractVal > 0 ? Math.min((spent / contractVal) * 100, 100) : 0);

    // Budget Status card (uses real spent data)
    const folderRemain  = budgetRef - spent;
    const folderUsedPct = budgetRef > 0 ? (spent / budgetRef) * 100 : 0;
    setText('expUsedPct', folderUsedPct.toFixed(1) + '%');
    const statusCard  = document.getElementById('expKpiStatusCard');
    const healthBadge = document.getElementById('expHealthBadge');
    const healthSub   = document.getElementById('expHealthSub');
    const healthIco   = document.getElementById('expHealthIcon');
    if (statusCard && healthBadge && healthSub && healthIco) {
        statusCard.classList.remove('status-warning','status-danger');
        if (folderUsedPct > 100) {
            statusCard.classList.add('status-danger');
            healthBadge.textContent = 'OVER BUDGET';
            healthSub.textContent   = 'utilized — OVER BUDGET';
            healthIco.setAttribute('data-lucide', 'shield-x');
        } else if (folderUsedPct > 85) {
            statusCard.classList.add('status-warning');
            healthBadge.textContent = 'NEAR LIMIT';
            healthSub.textContent   = 'utilized — NEAR LIMIT';
            healthIco.setAttribute('data-lucide', 'shield-alert');
        } else {
            healthBadge.textContent = folderUsedPct > 60 ? 'ON TRACK' : 'HEALTHY';
            healthSub.textContent   = 'utilized — ' + (folderUsedPct > 60 ? 'ON TRACK' : 'HEALTHY');
            healthIco.setAttribute('data-lucide', 'shield-check');
        }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    // Variance
    setText('expRemaining', '₱' + formatNum(Math.abs(folderRemain)));

    const varianceCard = document.getElementById('expVarianceCard');
    const varianceIcon = document.getElementById('expVarianceIcon');
    const varianceMeta = document.getElementById('expVarianceMeta');
    if (varianceCard) {
        if (folderRemain < 0) {
            varianceCard.classList.add('is-over');
            if (varianceIcon) varianceIcon.setAttribute('data-lucide', 'trending-down');
            if (varianceMeta) varianceMeta.textContent = 'Over budget — immediate review needed';
            setBar('expRemBar', 100);
        } else {
            varianceCard.classList.remove('is-over');
            if (varianceIcon) varianceIcon.setAttribute('data-lucide', 'trending-up');
            if (varianceMeta) varianceMeta.textContent = 'Remaining available';
            setBar('expRemBar', Math.max(0, 100 - folderUsedPct));
        }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    const contractVarEl  = document.getElementById('expContractVariance');
    const contractVarBar = document.getElementById('expContractVarBar');
    if (contractVarEl && contractVal > 0) {
        const cRemain = contractVal - spent;
        contractVarEl.textContent = (cRemain < 0 ? '-' : '') + '₱' + formatNum(Math.abs(cRemain));
        contractVarEl.style.color = cRemain < 0 ? '#ef4444' : '#059669';
        if (contractVarBar) {
            contractVarBar.style.width      = Math.max(Math.min((cRemain / contractVal) * 100, 100), 2).toFixed(1) + '%';
            contractVarBar.style.background = cRemain < 0 ? '#ef4444' : '#059669';
        }
    }

    // Net Balance: Total Fund Allocated (clientAlloc) − President Covers (presSpent)
    const netBal    = clientAlloc - presSpent;
    const netBalEl  = document.getElementById('expNetBalance');
    const netBarEl  = document.getElementById('expNetBalanceBar');
    const netMetaEl = document.getElementById('expNetBalanceMeta');
    if (netBalEl) {
        netBalEl.textContent = (netBal < 0 ? '-' : '') + '₱' + formatNum(Math.abs(netBal));
        netBalEl.style.color = netBal < 0 ? '#ef4444' : '#8b5cf6';
    }
    if (netBarEl && clientAlloc > 0) {
        netBarEl.style.width      = Math.max(Math.min((Math.abs(netBal) / clientAlloc) * 100, 100), 2).toFixed(1) + '%';
        netBarEl.style.background = netBal < 0 ? '#ef4444' : '#8b5cf6';
    }
    if (netMetaEl) netMetaEl.textContent = netBal < 0 ? 'Cover expenses exceeded billing received' : 'net available from client';

    // Utilization bar
    const matW = Math.min(expPct, 100);
    const payW = Math.min(payPct, Math.max(0, 100 - matW));
    const remW = Math.max(0, 100 - matW - payW);
    setBarWidth('expStackMaterials', matW);
    setBarWidth('expStackPayroll',   payW);
    setBarWidth('expStackRemaining', remW);
    setText('expRemPct',    remW.toFixed(1) + '% remaining');
    setText('expLegMatPct', expPct.toFixed(1) + '%');
    setText('expLegPayPct', payPct.toFixed(1) + '%');
    setText('expLegRemPct', remW.toFixed(1) + '%');

    // Show Billing Summary in folder view
    const _bsCard = document.getElementById('expBillingSummaryCard');
    if (_bsCard) _bsCard.style.display = '';
    _updateBillingSummary(folderProjs);

    // ── MVP Overview: refresh folder detail if currently visible ─
    if (typeof mvpRenderOvFolderDetail === 'function') {
        var _ovDetail = document.getElementById('mvpOvDetailState');
        if (_ovDetail && _ovDetail.style.display !== 'none') {
            mvpRenderOvFolderDetail(folder.id);
        }
    }
    // ── MVP Expenses: refresh detail KPIs + tables if visible ───
    var _expDetail = document.getElementById('mvpDetailState');
    if (_expDetail && _expDetail.style.display !== 'none') {
        if (typeof mvpUpdateDetail === 'function') mvpUpdateDetail();
    }
}

// ════════════════════════════════════════════════════════════
function updateBudgetOverview() {
    if (expCurrentFolder) { _updateBudgetOverviewFolder(); return; }
    const _isPresMonth  = expCurrentProject?.fundingType === 'president';
    const _fid          = expCurrentProject?.folderId;
    const _folderMonths = _fid ? expProjects.filter(p => p.folderId === _fid) : (expCurrentProject ? [expCurrentProject] : []);
    const _hasPresident = _folderMonths.some(p => p.fundingType === 'president');
    const _hasClient    = _folderMonths.some(p => p.fundingType !== 'president');
    // Show president/cover card always for folder months; only based on data for standalone
    const _showCoverCard = _fid ? true : _hasPresident;
    _setPeriodVisibility(true, !_isPresMonth, _hasClient,
        _isPresMonth ? 'Total Month Expenses' : 'Period Budget', _showCoverCard);
    const budget       = expCurrentProject?.monthlyBudget || 0;
    const _periodMonth = expCurrentProject?.month;
    const _periodYear  = expCurrentProject?.year;
    const _monthNames  = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    let periodExpenses = expExpenses;
    let periodPayroll  = expPayroll;
    if (_fid && _periodMonth && _periodYear) {
        periodExpenses = expExpenses.filter(e => {
            if (!e.dateTime) return false;
            // A no-period purchase (0096) belongs to no period; the panels add it separately.
            if (!e.projectId && e.folderId) return false;
            const d = new Date(e.dateTime);
            return _monthNames[d.getMonth()] === _periodMonth && d.getFullYear() === Number(_periodYear);
        });
        periodPayroll = expPayroll.filter(pr => _payInPeriod(pr, _periodMonth, _periodYear));
    }
    const exps    = periodExpenses.reduce((s, e) => s + (e.amount || 0), 0);
    const pay     = periodPayroll.reduce((s, p) => s + (p.totalSalary || 0), 0);
    const spent   = exps + pay;

    // Update _spent locally so president-covered months show the total in the list
    if (expCurrentProject) {
        const proj = expProjects.find(p => p.id === expCurrentProject.id);
        if (proj) proj._spent = spent;
        renderProjectPanel('expOverviewList');
    }
    const isPresidentMonth = expCurrentProject?.fundingType === 'president';
    // For president months: treat actual spent as the effective budget
    const effectiveBudget = isPresidentMonth ? spent : budget;
    const usedPct = effectiveBudget > 0 ? (spent / effectiveBudget) * 100 : 0;
    const expPct  = effectiveBudget > 0 ? (exps  / effectiveBudget) * 100 : 0;
    const payPct  = effectiveBudget > 0 ? (pay   / effectiveBudget) * 100 : 0;
    const remPct  = Math.max(0, 100 - expPct - payPct);

    if (isPresidentMonth) {
        setText('expTotalBudget', spent > 0 ? '₱' + formatNum(spent) : '₱0.00');
        setText('expPeriodLabel', '🏦 Cover Expenses · ' + (expCurrentProject?.month || '') + ' ' + (expCurrentProject?.year || ''));
    } else {
        setText('expTotalBudget', '₱' + formatNum(budget));
        if (expCurrentProject?.month && expCurrentProject?.year) {
            setText('expPeriodLabel', expCurrentProject.month + ' ' + expCurrentProject.year + ' allocation');
        }
    }

    // Total Fund Allocated (client downpayments) + President Covers cards
    const fid = expCurrentProject?.folderId;
    const folderProjs       = fid ? expProjects.filter(p => p.folderId === fid) : [];
    const clientMonthsTotal = folderProjs.filter(p => p.fundingType !== 'president')
                                         .reduce((s, p) => s + (p.monthlyBudget || 0), 0);
    const clientMonthCount  = folderProjs.filter(p => p.fundingType !== 'president').length;
    const presMonths        = folderProjs.filter(p => p.fundingType === 'president');
    const presTotal         = presMonths.reduce((s, p) => s + (p._spent || 0), 0);
    const totalMonthlyEl    = document.getElementById('expTotalMonthlyAllocations');
    const allocCountEl      = document.getElementById('expAllocatedMonthCount');
    if (totalMonthlyEl) {
        totalMonthlyEl.textContent = clientMonthsTotal > 0 ? '₱' + formatNum(clientMonthsTotal) : '—';
        if (allocCountEl) allocCountEl.textContent = clientMonthCount + ' billing month' + (clientMonthCount !== 1 ? 's' : '');
    }
    setText('expTotalPresidentCover', presTotal > 0 ? '₱' + formatNum(presTotal) : (presMonths.length > 0 ? '₱0.00' : '—'));
    setText('expPresidentCoverCount', presMonths.length + ' month' + (presMonths.length !== 1 ? 's' : '') + ' covered');
    setText('expUsedPct', usedPct.toFixed(1) + '%');
    const statusCard  = document.getElementById('expKpiStatusCard');
    const healthBadge = document.getElementById('expHealthBadge');
    const healthSub   = document.getElementById('expHealthSub');
    const healthIco   = document.getElementById('expHealthIcon');
    if (statusCard && healthBadge && healthSub && healthIco) {
        statusCard.classList.remove('status-warning', 'status-danger');
        if (usedPct > 100) {
            statusCard.classList.add('status-danger');
            healthBadge.textContent = 'OVER BUDGET';
            healthSub.textContent   = 'utilized — OVER BUDGET';
            healthIco.setAttribute('data-lucide', 'shield-x');
        } else if (usedPct > 85) {
            statusCard.classList.add('status-warning');
            healthBadge.textContent = 'NEAR LIMIT';
            healthSub.textContent   = 'utilized — NEAR LIMIT';
            healthIco.setAttribute('data-lucide', 'shield-alert');
        } else if (usedPct > 60) {
            healthBadge.textContent = 'ON TRACK';
            healthSub.textContent   = 'utilized — ON TRACK';
            healthIco.setAttribute('data-lucide', 'shield-check');
        } else {
            healthBadge.textContent = 'HEALTHY';
            healthSub.textContent   = 'utilized — HEALTHY';
            healthIco.setAttribute('data-lucide', 'shield-check');
        }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    const folderBudgetEl = document.getElementById('expFolderBudget');
    if (folderBudgetEl) {
        const folderId = expCurrentProject?.folderId;
        const folder   = folderId ? expFolders.find(f => f.id === folderId) : null;
        folderBudgetEl.textContent = folder ? '₱' + formatNum(folder.totalBudget) : '—';

        const totalMonthlyEl   = document.getElementById('expTotalMonthlyAllocations');
        const allocatedCountEl = document.getElementById('expAllocatedMonthCount');
        if (totalMonthlyEl) {
            if (folderId) {
                const folderProjs  = expProjects.filter(p => p.folderId === folderId);
                const totalMonthly = folderProjs.reduce((s, p) => s + (p.monthlyBudget || 0), 0);
                const monthCount   = folderProjs.length;
                totalMonthlyEl.textContent = totalMonthly > 0 ? '₱' + formatNum(totalMonthly) : '—';
                if (allocatedCountEl) allocatedCountEl.textContent = monthCount + ' month' + (monthCount !== 1 ? 's' : '') + ' allocated';
            } else {
                totalMonthlyEl.textContent = '—';
                if (allocatedCountEl) allocatedCountEl.textContent = 'across all months';
            }
        }
    }

    setText('expTotalExpenses', '₱' + formatNum(exps));
    setText('expExpenseCount',  periodExpenses.length + ' transaction' + (periodExpenses.length !== 1 ? 's' : ''));
    setText('expExpPct',        expPct.toFixed(1) + '% of budget');
    setBar('expExpBar', expPct);

    setText('expTotalPayroll', '₱' + formatNum(pay));
    const workerSet = new Set(periodPayroll.map(p => p.workerName || p.id));
    setText('expPayrollCount', workerSet.size + ' worker' + (workerSet.size !== 1 ? 's' : ''));
    setText('expPayPct', payPct.toFixed(1) + '% of budget');
    setBar('expPayBar', payPct);

    // Total Cost = current period spending only
    const folderId2   = expCurrentProject?.folderId;
    const folder2     = folderId2 ? expFolders.find(f => f.id === folderId2) : null;
    const contractVal = folder2?.totalBudget || 0;
    setText('expTotalSpent', '₱' + formatNum(spent));
    const spentOfContract = contractVal > 0 ? (spent / contractVal) * 100 : 0;
    setText('expSpentOfContract', spentOfContract.toFixed(1) + '% of contract value');
    setBar('expSpentBar', Math.min(spentOfContract, 100));

    // ── Total Fund Allocated Remaining: Period Budget − Cover Expenses & Period Budget − Total Cost ──
    const _presProjIds = new Set(expProjects.filter(p => p.fundingType === 'president').map(p => p.id));
    const coverAmt     = periodExpenses.filter(e => _presProjIds.has(e.projectId) || e.coverExpense)
                                       .reduce((s, e) => s + (e.amount || 0), 0);

    // Populate Cover Expenses KPI card with period-specific cover amount
    setText('expTotalPresidentCover', '₱' + formatNum(coverAmt));
    setText('expPresidentCoverCount', coverAmt > 0 ? 'this period' : 'no cover expenses this period');

    const periodMinusCover = budget - coverAmt;   // Row 1
    const periodMinusTotal = budget - spent;       // Row 2

    // Row 1: Period Budget − Cover Expenses
    setText('expRemaining', (periodMinusCover < 0 ? '-' : '') + '₱' + formatNum(Math.abs(periodMinusCover)));
    const remBarPct = budget > 0 ? Math.min(Math.max((Math.abs(periodMinusCover) / budget) * 100, 0), 100) : 100;
    setBar('expRemBar', remBarPct);

    // Row 2: Period Budget − Total Cost
    const contractVarEl  = document.getElementById('expContractVariance');
    const contractVarBar = document.getElementById('expContractVarBar');
    if (contractVarEl) {
        contractVarEl.textContent = (periodMinusTotal < 0 ? '-' : '') + '₱' + formatNum(Math.abs(periodMinusTotal));
        contractVarEl.style.color = periodMinusTotal < 0 ? '#ef4444' : '#059669';
    }
    if (contractVarBar) {
        const pct = budget > 0 ? Math.min(Math.max((Math.abs(periodMinusTotal) / budget) * 100, 0), 100) : 0;
        contractVarBar.style.width      = pct.toFixed(1) + '%';
        contractVarBar.style.background = periodMinusTotal < 0 ? '#ef4444' : '#059669';
    }

    // Variance card status (driven by total cost)
    const varianceCard = document.getElementById('expVarianceCard');
    const varianceIcon = document.getElementById('expVarianceIcon');
    const varianceMeta = document.getElementById('expVarianceMeta');
    if (varianceCard) {
        if (periodMinusTotal < 0) {
            varianceCard.classList.add('is-over');
            if (varianceIcon) varianceIcon.setAttribute('data-lucide', 'trending-down');
            if (varianceMeta) varianceMeta.textContent = 'Over budget — immediate review needed';
        } else {
            varianceCard.classList.remove('is-over');
            if (varianceIcon) varianceIcon.setAttribute('data-lucide', 'trending-up');
            if (varianceMeta) varianceMeta.textContent = 'Remaining available';
        }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    const matW = Math.min(expPct, 100);
    const payW = Math.min(payPct, Math.max(0, 100 - matW));
    const remW = Math.max(0, 100 - matW - payW);
    setBarWidth('expStackMaterials', matW);
    setBarWidth('expStackPayroll',   payW);
    setBarWidth('expStackRemaining', remW);
    setText('expRemPct',    remPct.toFixed(1) + '% remaining');
    setText('expLegMatPct', expPct.toFixed(1) + '%');
    setText('expLegPayPct', payPct.toFixed(1) + '%');
    setText('expLegRemPct', remPct.toFixed(1) + '%');

    // Hide Billing Summary in month view
    const _bsCard = document.getElementById('expBillingSummaryCard');
    if (_bsCard) _bsCard.style.display = 'none';

    // ── MVP: Update detail cards and payroll tab ─────────────
    if (typeof mvpUpdateDetail === 'function') mvpUpdateDetail();
    // ── MVP Overview: refresh folder detail if it is currently visible ──
    if (typeof mvpRenderOvFolderDetail === 'function') {
        var ovDetail = document.getElementById('mvpOvDetailState');
        if (ovDetail && ovDetail.style.display !== 'none') {
            mvpRenderOvFolderDetail(_mvpOvCurrentFolderId);
        }
    }
}

function setBar(id, pct) {
    const el = document.getElementById(id);
    if (el) el.style.width = Math.min(Math.max(pct, 0), 100).toFixed(1) + '%';
}
function setBarWidth(id, pct) {
    const el = document.getElementById(id);
    if (el) el.style.width = Math.min(Math.max(pct, 0), 100).toFixed(1) + '%';
}

// ════════════════════════════════════════════════════════════
// EXPENSE TABLE
// ════════════════════════════════════════════════════════════
function renderExpensesTable() {
    const tbody = document.getElementById('expensesTbody');
    if (!tbody) return;
    if (!expCurrentProject && !expCurrentFolder) {
        tbody.innerHTML = '<tr><td colspan="7" class="exp-empty-row">👈 Select a project from the list.</td></tr>';
        return;
    }
    if (!expExpenses.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="exp-empty-row">No expenses yet. Click ＋ Add Expense.</td></tr>';
        return;
    }

    // When a specific month/project is selected (not folder view), restrict to that period's expenses.
    // For split expenses, also show sibling records charged to other billing periods in the same split.
    const _tblPeriodSource = expCurrentProject && !expCurrentFolder ? (() => {
        if (!expCurrentProject.folderId) return expExpenses; // standalone project — show all
        const myExpenses  = expExpenses.filter(e => e.projectId === expCurrentProject.id);
        const splitGroups = new Set(myExpenses.filter(e => e.splitGroup).map(e => e.splitGroup));
        return expExpenses.filter(e =>
            e.projectId === expCurrentProject.id ||
            (e.splitGroup && splitGroups.has(e.splitGroup))
        );
    })() : expExpenses;

    const { name, category, amtMin, amtMax, month } = _expSearch;
    const filtered = _tblPeriodSource.filter(e => {
        if (name && !(e.expenseName || '').toLowerCase().includes(name.toLowerCase())) return false;
        if (category && e.category !== category) return false;
        if (amtMin !== '' && (e.amount || 0) < parseFloat(amtMin)) return false;
        if (amtMax !== '' && (e.amount || 0) > parseFloat(amtMax)) return false;
        if (month && e.dateTime) {
            const d = new Date(e.dateTime);
            const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
            if (key !== month) return false;
        }
        return true;
    });

    if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="exp-empty-row">🔍 No expenses match your filters.</td></tr>';
        _updateExpSearchCount(0, expExpenses.length);
        return;
    }

    // Retroactively detect cover expenses: sort each project's expenses by date,
    // accumulate spend, and flag any expense that pushed the project over budget.
    const _projExpMap = {};
    expExpenses.forEach(e => {
        if (!_projExpMap[e.projectId]) _projExpMap[e.projectId] = [];
        _projExpMap[e.projectId].push(e);
    });
    const _coverSet = new Set();
    // Staff cannot read budgets — every budget reads 0 to them — so this guess
    // would tag every row Cover. Purchase rows (0096) carry their real Cover
    // flag from the server and are never guessed.
    if (window.currentUserRole !== 'staff') Object.keys(_projExpMap).forEach(pid => {
        const proj = expProjects.find(p => p.id === pid);
        if (!proj || proj.fundingType === 'president') return;
        const budget = proj.monthlyBudget || 0;
        const sorted = _projExpMap[pid].slice().sort((a, b) => new Date(a.dateTime) - new Date(b.dateTime));
        let cum = 0;
        sorted.forEach(e => {
            cum += (e.amount || 0);
            if (e.purchaseLineId || e.purchaseChargeId || e.stkCostMoveId) return;
            if (e.coverExpense || cum > budget) _coverSet.add(e.id);
        });
    });

    // Render a single expense row. In flat (All Categories) mode we prepend a
    // small category badge next to the name so mixed categories stay readable.
    const _renderExpRow = (e, showCategoryBadge) => {
        const srcProj = expProjects.find(p => p.id === e.projectId);
        const fundingBadge = (_coverSet.has(e.id) || e.coverExpense) ? _fundingBadgeHTML(null, true) : (srcProj ? _fundingBadgeHTML(srcProj, false) : '');
        const catBadge = showCategoryBadge ? getCategoryPillHTML(e.category) : '';
        const invBadge = e.inInventory ? '<span style="display:inline-flex;align-items:center;gap:3px;margin-left:6px;padding:1px 7px;border-radius:999px;background:#ecfdf5;color:#15803d;font-size:10.5px;font-weight:700;border:1px solid #a7f3d0;">📦 In Inventory</span>' : '';
        const purBadge = e.stkCostMoveId
            ? '<span title="Moved from stock — the main owner approved where its cost goes. Only the main owner reverses it (Requests → Stock)." style="display:inline-flex;align-items:center;margin-left:6px;padding:1px 7px;border-radius:999px;background:#f0f9ff;color:#0369a1;font-size:10.5px;font-weight:700;border:1px solid #bae6fd;">Stock cost move</span>'
            : (e.purchaseLineId || e.purchaseChargeId)
            ? '<span title="Recorded as a purchase — edit or void it to change it" style="display:inline-flex;align-items:center;margin-left:6px;padding:1px 7px;border-radius:999px;background:#eef2ff;color:#3730a3;font-size:10.5px;font-weight:700;border:1px solid #c7d2fe;">From purchase</span>'
              + (_purReviewLines.has(e.purchaseLineId) ? '<span title="No billing period for its month — charged to Cover until the office reviews it" style="display:inline-flex;align-items:center;margin-left:6px;padding:1px 7px;border-radius:999px;background:#fff7ed;color:#c2410c;font-size:10.5px;font-weight:700;border:1px solid #fed7aa;">Office review</span>' : '')
              + (window.expPurPendingChange(e.purchaseLineId || e.purchaseChargeId) ? '<span title="You sent a change of this purchase to the owner — open the row to withdraw it" style="display:inline-flex;align-items:center;margin-left:6px;padding:1px 7px;border-radius:999px;background:#fefce8;color:#a16207;font-size:10.5px;font-weight:700;border:1px solid #fde68a;">Waiting for the owner</span>' : '')
              // 2A-4a (0102): how it was paid — owner accounts only; never part of Spent.
              + ((st => st ? '<span title="How this purchase was paid (Requests → Purchasing). Payments never change Spent." style="display:inline-flex;align-items:center;margin-left:6px;padding:1px 7px;border-radius:999px;background:' + (st === 'paid' ? '#f0fdf4;color:#15803d;border:1px solid #bbf7d0' : st === 'partial' ? '#fefce8;color:#a16207;border:1px solid #fde68a' : '#fef2f2;color:#b91c1c;border:1px solid #fecaca') + ';font-size:10.5px;font-weight:700;">' + ({ unpaid: 'Unpaid', partial: 'Partially paid', paid: 'Paid', overpaid: 'Overpaid' })[st] + '</span>' : '')(window.expPurPayBadge && window.expPurPayBadge(e.purchaseLineId || e.purchaseChargeId)))
            : '';
        return `
        <tr class="exp-group-row">
            <td>${formatDate(e.dateTime)}</td>
            <td><strong>${_highlightMatch(e.expenseName || '—', name)}</strong>${catBadge}${fundingBadge}${invBadge}${purBadge}</td>
            <td class="exp-notes-cell">${e.notes ? '<span class="exp-notes-text">' + e.notes + '</span>' : '<span class="exp-notes-empty">—</span>'}</td>
            <td>${e.quantity || 1}</td>
            <td>₱${formatNum(e.amount)}</td>
            <td>${getReceiptThumbsHTML(e)}</td>
            <td class="exp-action-cell">
                <button class="exp-icon-btn exp-icon-btn-edit" title="Edit" onclick="openEditExpenseModal('${e.id}')"><i data-lucide="pencil"></i></button>
                <button class="exp-icon-btn exp-icon-btn-danger" title="Delete" onclick="deleteExpense('${e.id}')"><i data-lucide="trash-2"></i></button>
            </td>
        </tr>`;
    };

    let html = '';
    if (!category) {
        // "All Categories" → flat list, latest first, all categories mixed.
        const flat = filtered.slice().sort((a, b) => new Date(b.dateTime || 0) - new Date(a.dateTime || 0));
        flat.forEach(e => { html += _renderExpRow(e, true); });
    } else {
        // A specific category is selected → keep the grouped view.
        const groups = {};
        filtered.forEach(e => {
            const key = e.category || 'Uncategorized';
            if (!groups[key]) groups[key] = [];
            groups[key].push(e);
        });
        Object.entries(groups).forEach(([category, items]) => {
            const cat = expCategories.find(c => c.name === category);
            const color = cat ? cat.color : '#9ca3af';
            const subtotal = items.reduce((s, e) => s + (e.amount || 0), 0);
            const r = parseInt((color.replace('#','')).substring(0,2),16);
            const g = parseInt((color.replace('#','')).substring(2,4),16);
            const b = parseInt((color.replace('#','')).substring(4,6),16);
            html += `
        <tr class="exp-group-header">
            <td colspan="7">
                <div class="exp-group-header-inner" style="--cat-color:${color};--cat-bg:rgba(${r},${g},${b},0.08);border-left-color:${color}">
                    <span class="exp-group-dot" style="background:${color}"></span>
                    <span class="exp-group-name" style="color:${color}">${category}</span>
                    <span class="exp-group-count">${items.length} item${items.length > 1 ? 's' : ''}</span>
                    <span class="exp-group-subtotal">₱${formatNum(subtotal)}</span>
                </div>
            </td>
        </tr>`;
            items.sort((a, b) => new Date(b.dateTime || 0) - new Date(a.dateTime || 0));
            items.forEach(e => { html += _renderExpRow(e, false); });
        });
    }
    const grandTotal = filtered.reduce((s, e) => s + (e.amount || 0), 0);
    html += `
        <tr class="exp-total-row">
            <td colspan="4"></td>
            <td class="exp-total-label">TOTAL</td>
            <td class="exp-total-value">₱${formatNum(grandTotal)}</td>
            <td></td>
        </tr>`;

    tbody.innerHTML = html;
    _updateExpSearchCount(filtered.length, expExpenses.length);
    if (window.lucide) lucide.createIcons();
}

// ════════════════════════════════════════════════════════════
// SEARCH HELPERS
// ════════════════════════════════════════════════════════════
function applyExpenseSearch() {
    _expSearch.name     = document.getElementById('expSearchName')?.value     || '';
    _expSearch.category = document.getElementById('expSearchCategory')?.value || '';
    _expSearch.amtMin   = document.getElementById('expSearchAmtMin')?.value   || '';
    _expSearch.amtMax   = document.getElementById('expSearchAmtMax')?.value   || '';
    _expSearch.month    = document.getElementById('expSearchMonth')?.value    || '';

    const hasFilter = Object.values(_expSearch).some(v => v !== '');
    const clearBtn = document.getElementById('expSearchClearBtn');
    if (clearBtn) clearBtn.style.display = hasFilter ? 'inline-flex' : 'none';
    _renderFilterChips();
    renderExpensesTable();
}

function clearExpenseSearch() {
    _expSearch = { name: '', category: '', amtMin: '', amtMax: '', month: '' };
    ['expSearchName','expSearchCategory','expSearchAmtMin','expSearchAmtMax',
     'expSearchMonth'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    const clearBtn = document.getElementById('expSearchClearBtn');
    if (clearBtn) clearBtn.style.display = 'none';
    _renderFilterChips();
    renderExpensesTable();
}

function _updateExpSearchCount(shown, total) {
    const count = document.getElementById('expSearchCount');
    const bar   = document.getElementById('expFilterBar');
    if (!count || !bar) return;
    const hasFilter = Object.values(_expSearch).some(v => v !== '');
    if (total > 0) {
        bar.style.display = 'flex';
        if (hasFilter && shown < total) {
            count.textContent = `Showing ${shown} of ${total} expenses`;
            count.className = 'exp-filter-count filtered';
        } else {
            count.textContent = `${total} expense${total !== 1 ? 's' : ''}`;
            count.className = 'exp-filter-count';
        }
    } else {
        bar.style.display = 'none';
    }
    _renderFilterChips();
}

function _renderFilterChips() {
    const wrap = document.getElementById('expFilterChips');
    if (!wrap) return;
    const chips = [];
    const monthNames = ['January','February','March','April','May','June',
                        'July','August','September','October','November','December'];
    if (_expSearch.name)
        chips.push({ label: `Name: "${_expSearch.name}"`, clear: () => { document.getElementById('expSearchName').value=''; _expSearch.name=''; }});
    if (_expSearch.category)
        chips.push({ label: `📂 ${_expSearch.category}`, clear: () => { document.getElementById('expSearchCategory').value=''; _expSearch.category=''; }});
    if (_expSearch.amtMin || _expSearch.amtMax) {
        const lo = _expSearch.amtMin ? `₱${_expSearch.amtMin}` : '₱0';
        const hi = _expSearch.amtMax ? `₱${_expSearch.amtMax}` : '∞';
        chips.push({ label: `Amount: ${lo}–${hi}`, clear: () => {
            ['expSearchAmtMin','expSearchAmtMax'].forEach(id => { const el = document.getElementById(id); if(el) el.value=''; });
            _expSearch.amtMin=''; _expSearch.amtMax='';
        }});
    }
    if (_expSearch.month) {
        const [yr, mo] = _expSearch.month.split('-');
        chips.push({ label: `📅 ${monthNames[parseInt(mo)-1]} ${yr}`, clear: () => { document.getElementById('expSearchMonth').value=''; _expSearch.month=''; }});
    }
    if (!chips.length) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = chips.map((c, i) => `<span class="exp-chip" onclick="_clearChip(${i})">${c.label} <span class="exp-chip-x">×</span></span>`).join('');
    wrap._chipClears = chips.map(c => c.clear);
}

function _clearChip(i) {
    const wrap = document.getElementById('expFilterChips');
    if (wrap && wrap._chipClears && wrap._chipClears[i]) {
        wrap._chipClears[i]();
        applyExpenseSearch();
    }
}

function _highlightMatch(text, query) {
    if (!query || !text) return text;
    const idx = text.toLowerCase().indexOf(query.toLowerCase());
    if (idx === -1) return text;
    return text.slice(0, idx)
        + `<mark class="exp-search-highlight">${text.slice(idx, idx + query.length)}</mark>`
        + text.slice(idx + query.length);
}

function populateExpSearchCategories() {
    const sel = document.getElementById('expSearchCategory');
    if (!sel) return;
    // Same two groups as the entry form, so a role you can tag with is also a role
    // you can filter by.
    sel.innerHTML = _expCategoryOptionsHtml(sel.value, 'All Categories');
}

function populateMonthDropdown() {
    const sel = document.getElementById('expSearchMonth');
    if (!sel) return;
    const current = sel.value;
    const monthSet = new Set();
    expExpenses.forEach(e => {
        if (!e.dateTime) return;
        const d = new Date(e.dateTime);
        monthSet.add(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`);
    });
    const months = Array.from(monthSet).sort().reverse();
    const names = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    sel.innerHTML = '<option value="">📅 All Months</option>' +
        months.map(key => {
            const [yr, mo] = key.split('-');
            return `<option value="${key}" ${key===current?'selected':''}>${names[parseInt(mo)-1]} ${yr}</option>`;
        }).join('');
}

// ════════════════════════════════════════════════════════════
// PAYROLL TABLE
// ════════════════════════════════════════════════════════════
function renderPayrollTable() {
    const tbody = document.getElementById('payrollTbody');
    if (!tbody) return;
    if (!expCurrentProject && !expCurrentFolder) {
        tbody.innerHTML = '<tr><td colspan="8" class="exp-empty-row">👈 Select a project from the list.</td></tr>';
        return;
    }
    // When a specific month/project is selected (not folder view), restrict to that period's payroll
    const _payPeriodSource = expCurrentProject && !expCurrentFolder ? expPayroll.filter(pr => {
        if (!expCurrentProject.folderId) return true;
        return _payInPeriod(pr, expCurrentProject.month, expCurrentProject.year);
    }) : expPayroll;

    const name = _paySearch.name || '';
    const filtered = name
        ? _payPeriodSource.filter(p => (p.workerName || '').toLowerCase().includes(name.toLowerCase()))
        : _payPeriodSource;

    if (!_payPeriodSource.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="exp-empty-row">No payroll entries yet. Click ＋ Add Payroll Entry.</td></tr>';
        return;
    }
    if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="exp-empty-row">🔍 No workers match your search.</td></tr>';
        _updatePaySearchCount(0, _payPeriodSource.length);
        return;
    }

    const grandTotal = filtered.reduce((s, p) => s + (p.totalSalary || 0), 0);

    tbody.innerHTML = filtered.map(p => `
        <tr>
            <td>${formatDate(p.paymentDate)}</td>
            <td><strong>${_highlightMatch(p.workerName || '—', name)}</strong></td>
            <td>${p.role || '—'}</td>
            <td class="exp-notes-cell">${p.notes ? '<span class="exp-notes-text">' + p.notes + '</span>' : '<span class="exp-notes-empty">—</span>'}</td>
            <td>${p.daysWorked || 0}</td>
            <td>${_payRecIsLamsam(p) ? 'Lump Sum' : '₱'+formatNum(p.dailyRate)}</td>
            <td>₱${formatNum(p.totalSalary)}</td>
            <td>${getReceiptThumbsHTML(p)}</td>
            <td class="exp-action-cell">
                <button class="exp-icon-btn exp-icon-btn-view" title="View All Receipts" onclick="openWorkerSummaryModal('${(p.workerName||'').replace(/'/g,"\\'")}')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg></button>
                <button class="exp-icon-btn exp-icon-btn-invoice" title="Acknowledge Invoice" onclick="printSinglePayrollInvoice('${p.id}')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg></button>
                <button class="exp-icon-btn exp-icon-btn-edit" title="Edit" onclick="openEditPayrollModal('${p.id}')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
                <button class="exp-icon-btn exp-icon-btn-danger" title="Delete" onclick="deletePayroll('${p.id}')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>
            </td>
        </tr>`).join('') + `
        <tr class="exp-total-row">
            <td colspan="6"></td>
            <td class="exp-total-label">TOTAL</td>
            <td class="exp-total-value">₱${formatNum(grandTotal)}</td>
            <td></td>
        </tr>`;

    _updatePaySearchCount(filtered.length, expPayroll.length);
    if (window.lucide) lucide.createIcons();

}

function applyPayrollSearch() {
    _paySearch.name = document.getElementById('paySearchName')?.value || '';
    const hasFilter = !!_paySearch.name;
    const clearBtn  = document.getElementById('paySearchClearBtn');
    if (clearBtn) clearBtn.style.display = hasFilter ? 'inline-flex' : 'none';
    renderPayrollTable();
}

function clearPayrollSearch() {
    _paySearch.name = '';
    const el = document.getElementById('paySearchName');
    if (el) el.value = '';
    const clearBtn = document.getElementById('paySearchClearBtn');
    if (clearBtn) clearBtn.style.display = 'none';
    const count = document.getElementById('paySearchCount');
    if (count) count.style.display = 'none';
    renderPayrollTable();
}

function _updatePaySearchCount(shown, total) {
    const count = document.getElementById('paySearchCount');
    if (!count) return;
    if (_paySearch.name) {
        count.textContent = `Showing ${shown} of ${total} entries`;
        count.style.display = 'inline-block';
    } else {
        count.style.display = 'none';
    }
}

// ════════════════════════════════════════════════════════════
// PROJECT CRUD
// ════════════════════════════════════════════════════════════
let _pendingFolderId = null;

function openCreateFolderModal() {
    document.getElementById('createFolderForm')?.reset();
    _pcPrepareCreateFolderAllocation();
    openExpModal('createFolderModal');
}

// Called from the "New Billing Period" button in the folder detail header.
// Reads the active folder from state so folderId is always correct.
function openNewBillingPeriodModal() {
    const folderId = expCurrentFolder?.id || _mvpCurrentFolderId || null;
    openCreateMonthModal(folderId);
}

function openCreateMonthModal(folderId, defaultFundingType) {
    _pendingFolderId = folderId;
    const folder = expFolders.find(f => f.id === folderId);
    const label  = document.getElementById('createProjectFolderLabel');
    if (label) label.textContent = folder ? folder.name : '';
    document.getElementById('createProjectForm').reset();
    const numberBox = document.getElementById('createProjectNumber');
    if (numberBox) numberBox.value = '';   // refilled with the next number when Progress is chosen
    _bpPayOpen('createProject', null);
    if (defaultFundingType) {
        const radio = document.querySelector(`input[name="fundingType"][value="${defaultFundingType}"]`);
        if (radio) radio.checked = true;
    }
    // Always: reset() puts the choice back but not what follows from it, so the amount's label was
    // wrong on the first open, and its box stayed hidden after Cover Expenses was picked last time.
    onFundingTypeChange();

    // Load payment requests for the folder's client into the selector
    const wrap   = document.getElementById('pmPrSelectWrap');
    const select = document.getElementById('pmPrSelect');
    if (wrap && select && folder && folder.clientEmail) {
        wrap.style.display = '';
        select.innerHTML = '<option value="">— Select a payment request —</option>';
        db.collection('paymentRequests')
            .where('clientEmail', '==', folder.clientEmail)
            .get()
            .then(snap => {
                const statusLabel = { pending:'Pending', submitted:'Under Review', verified:'Paid', rejected:'Rejected', partial_pending:'Partial Pending', partial_approved:'Partial Approved' };
                // Sort: pending/submitted first, then others
                const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                    .sort((a, b) => {
                        const pri = s => (s === 'pending' || s === 'submitted') ? 0 : 1;
                        return pri(a.status) - pri(b.status) || (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);
                    });
                docs.forEach(r => {
                    const opt = document.createElement('option');
                    opt.value = r.id;
                    const st  = statusLabel[r.status] || r.status;
                    const amt = '₱' + Number(r.amount || 0).toLocaleString('en-PH');
                    opt.textContent = `${r.billingPeriod || '—'}  ·  ${amt}  [${st}]`;
                    opt.dataset.period = r.billingPeriod || '';
                    opt.dataset.amount = r.amount || '';
                    select.appendChild(opt);
                });
            })
            .catch(() => { wrap.style.display = 'none'; });
    } else if (wrap) {
        wrap.style.display = 'none';
    }

    pcRenderBillingPreview('createProject');
    openExpModal('createProjectModal');
}

window.onFillFromPaymentRequest = function () {
    const select = document.getElementById('pmPrSelect');
    if (!select || !select.value) return;
    const opt    = select.options[select.selectedIndex];
    const period = opt.dataset.period || '';
    const amount = opt.dataset.amount || '';

    const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];

    // Fill month only if the user has not already picked one.
    // Supports exact match ("March") or embedded match ("March 2026").
    const monthSel = document.getElementById('projMonth');
    if (monthSel && !monthSel.value) {
        const foundMonth = months.find(m => period.includes(m));
        if (foundMonth) monthSel.value = foundMonth;
    }

    // Fill year only if the user has not already entered one.
    const yearInput = document.getElementById('projYear');
    if (yearInput && !yearInput.value) {
        const yearMatch = period.match(/\b(20\d{2})\b/);
        if (yearMatch) yearInput.value = yearMatch[1];
    }

    window.bpNameDownpayment('createProject');

    // Always fill amount (this is the main purpose of the feature)
    const budgetInput = document.getElementById('projBudget');
    if (budgetInput && amount) {
        budgetInput.value = Number(amount).toLocaleString('en-PH');
        pcRenderBillingPreview('createProject');
    }
};

function onFundingTypeChange() {
    const val = document.querySelector('input[name="fundingType"]:checked')?.value || 'downpayment';
    const isCover     = val === 'president';
    const budgetGroup = document.getElementById('projBudgetGroup');
    const budgetLabel = document.getElementById('projBudgetLabel');
    const budgetInput = document.getElementById('projBudget');

    if (budgetGroup) budgetGroup.style.display = isCover ? 'none' : '';
    if (budgetInput) { budgetInput.required = !isCover; if (isCover) budgetInput.value = ''; }

    if (budgetLabel) budgetLabel.textContent = _FUNDING_AMOUNT_LABELS[val] || 'Amount';
    window.bpNameDownpayment('createProject');
    window.bpNumberChanged('createProject', true);   // the Billing # box and "This will be Progress Billing #N"
    pcRenderBillingPreview('createProject');
}

async function handleCreateProject(e) {
    e.preventDefault();
    const month       = document.getElementById('projMonth').value;
    const year        = parseInt(document.getElementById('projYear').value);
    const fundingType = document.querySelector('input[name="fundingType"]:checked')?.value || 'downpayment';
    const isPresident = fundingType === 'president';
    const budget      = isPresident ? 0 : parseFloat(document.getElementById('projBudget').value.replace(/,/g, '')) || 0;
    const folderId    = _pendingFolderId;
    if (!month || !year) return;
    if (!isPresident && (isNaN(budget) || budget < 0)) return;

    // A progress billing's number: the Billing # box, the next one when left as it is.
    const place = fundingType === 'progress' ? _bpNumberPlace('createProject') : null;
    if (place && place.error) { showExpNotif(place.error, 'error'); return; }
    const billingNumber = place ? place.number : null;

    const sameRef = !isPresident && _bpPayDupe('createProject', folderId);
    if (sameRef) { _bpPayError('createProject', sameRef); return; }

    // A client may pay two parts of a downpayment, or two progress billings, in one month: each has its
    // own name or number. Mobilization and Final Payment stay one a month.
    const dupe = fundingType !== 'downpayment' && fundingType !== 'progress' && expProjects.find(p =>
        p.month === month && p.year === year && p.folderId === (folderId || null)
        && p.fundingType === fundingType
    );
    if (dupe) {
        showExpNotif(`${month} ${year} already has a ${fundingType} period in this folder.`, 'error'); return;
    }
    let createdProjectId = null;
    let createdBudget = false;
    try {
        showExpLoading('createProjectBtn', true);
        let pay = {};
        if (!isPresident) {
            try { pay = await _bpPayPatch('createProject'); }
            catch (err) { _bpPayError('createProject', err.message, err.where); return; }   // nothing created yet
        }
        const data = {
            userId: _uid(), month, year,
            fundingType: fundingType,
            ...(billingNumber !== null && { billingNumber }),
            ..._bpFirstPatch('createProject'),
            folderId: folderId || null,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        };
        const ref = await db.collection('projects').add(data);
        createdProjectId = ref.id;
        // Fund allocated is confidential — stored in the owner-only
        // projectBudgets collection, never on the staff-readable project doc.
        if (_pcIsOwner()) {
            await db.collection('projectBudgets').doc(ref.id).set({ userId: _uid(), monthlyBudget: budget, ...pay });
            createdBudget = true;
            if (!isPresident) await _pcInsertInitialAllocation(ref.id, pcFolderPolicy(folderId));
        }
        // Only once the billing is fully saved (a failure above deletes it again), so the others never move
        // to make room for a billing that is not there. Never throws.
        const moveError = place ? await _bpMoveNumbers(place) : '';
        if (folderId) _expandedFolders.add(folderId);
        if (moveError) showExpNotif(moveError, 'error');
        else showExpNotif('Billing period added!', 'success');
        document.getElementById('createProjectForm').reset();
        _pendingFolderId = null;
        closeExpModal('createProjectModal');
        selectProject(ref.id);
    } catch (err) {
        if (createdProjectId) {
            if (createdBudget) await db.collection('projectBudgets').doc(createdProjectId).delete().catch(() => {});
            // Snapshot rows cascade when their newly-created parent period is deleted.
            await db.collection('projects').doc(createdProjectId).delete().catch(() => {});
        }
        showExpNotif(_bpPayNeedsUpdate(err) || _bpFirstNeedsUpdate(err) || 'Error: ' + err.message, 'error');
    } finally {
        showExpLoading('createProjectBtn', false);
    }
}

// ════════════════════════════════════════════════════════════
// FOLDER CRUD
// ════════════════════════════════════════════════════════════
// 0134: Start date / Target completion (optional) feed the site supervisor's
// target completion bar. Days only ('YYYY-MM-DD' from <input type="date">), no
// clock, so no time-zone shift. Outside the money model.
function _folderDatesRead(startId, targetId) {
    const s = document.getElementById(startId), t = document.getElementById(targetId);
    const day = (el) => { const v = el ? String(el.value || '').trim() : ''; return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; };
    const start = day(s), target = day(t);
    const bad = !!(start && target && target < start);
    if (t) t.setAttribute('aria-invalid', bad ? 'true' : 'false');
    return { start, target, error: bad ? 'Target completion can’t be before the start date.' : '' };
}
// The date keys to save. A blank pair is left out so a folder that never had
// dates saves exactly as before; once set, clearing a box saves null.
function _folderDatesPatch(d, had) {
    if (!d.start && !d.target && !had) return {};
    return { startDate: d.start || null, targetEndDate: d.target || null };
}

async function handleCreateFolder(e) {
    e.preventDefault();
    const name   = document.getElementById('folderName').value.trim();
    const desc   = document.getElementById('folderDesc').value.trim();
    const budget = parseFloat((document.getElementById('folderBudget').value || '').replace(/,/g, '')) || 0;
    const policy = _pcIsOwner() ? pcReadPolicyInputs('createFolder') : null;
    const dates  = _folderDatesRead('folderStartDate', 'folderTargetDate');
    if (!name) return;
    if (dates.error) {
        showExpNotif(dates.error, 'error');
        return;
    }
    if (_pcIsOwner() && !policy) {
        showExpNotif('Allocation percentages must total 100.00%.', 'error');
        return;
    }
    let createdFolderId = null;
    let createdBudget = false;
    let createdPolicy = false;
    try {
        showExpLoading('createFolderBtn', true);
        const ref = await db.collection('folders').add(Object.assign({
            userId: _uid(), name, description: desc,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        }, _folderDatesPatch(dates, false)));
        createdFolderId = ref.id;
        // Contract value is confidential — stored in the owner-only folderBudgets
        // collection, never on the staff-readable folder doc.
        if (_pcIsOwner()) {
            await db.collection('folderBudgets').doc(ref.id).set({ userId: _uid(), totalBudget: budget });
            createdBudget = true;
            await _pcSaveFolderPolicy(ref.id, policy);
            createdPolicy = true;
        }
        _expandedFolders.add(ref.id);
        showExpNotif('Project folder created!', 'success');
        document.getElementById('createFolderForm').reset();
        closeExpModal('createFolderModal');
    } catch (err) {
        if (createdFolderId) {
            if (createdBudget) await db.collection('folderBudgets').doc(createdFolderId).delete().catch(() => {});
            if (createdPolicy) await db.collection('projectControlAllocationPolicies').doc(createdFolderId).delete().catch(() => {});
            await db.collection('folders').doc(createdFolderId).delete().catch(() => {});
        }
        showExpNotif('Error: ' + err.message, 'error');
    } finally {
        showExpLoading('createFolderBtn', false);
    }
}

let _editingFolderId = null;
function openEditFolderModal(id) {
    const f = expFolders.find(x => x.id === id);
    if (!f) return;
    _editingFolderId = id;
    document.getElementById('editFolderName').value   = f.name        || '';
    document.getElementById('editFolderDesc').value   = f.description || '';
    document.getElementById('editFolderBudget').value = f.totalBudget ? Number(f.totalBudget).toLocaleString('en-PH', {minimumFractionDigits:2, maximumFractionDigits:2}) : '';
    const sd = document.getElementById('editFolderStartDate'), td = document.getElementById('editFolderTargetDate');
    if (sd) sd.value = String(f.startDate || '').slice(0, 10);
    if (td) { td.value = String(f.targetEndDate || '').slice(0, 10); td.setAttribute('aria-invalid', 'false'); }
    _pcSetOwnerOnlyVisible('editFolderAllocationControls', _pcIsOwner());
    if (_pcIsOwner()) {
        _pcSetPolicyInputs('editFolder', pcFolderPolicy(id));
        pcRenderPolicyTotal('editFolder');
    }
    window.InputtedBy && InputtedBy.mark('editFolderForm', f, 'prepend');   // 0147
    openExpModal('editFolderModal');
}

async function handleEditFolder(e) {
    e.preventDefault();
    if (!_editingFolderId) return;
    const name   = document.getElementById('editFolderName').value.trim();
    const desc   = document.getElementById('editFolderDesc').value.trim();
    const budget = parseFloat((document.getElementById('editFolderBudget').value || '').replace(/,/g, '')) || 0;
    const policy = _pcIsOwner() ? pcReadPolicyInputs('editFolder') : null;
    const dates  = _folderDatesRead('editFolderStartDate', 'editFolderTargetDate');
    if (dates.error) {
        showExpNotif(dates.error, 'error');
        return;
    }
    if (_pcIsOwner() && !policy) {
        showExpNotif('Allocation percentages must total 100.00%.', 'error');
        return;
    }
    const was = expFolders.find(x => x.id === _editingFolderId) || {};
    try {
        showExpLoading('editFolderBtn', true);
        await db.collection('folders').doc(_editingFolderId).update(Object.assign({
            name, description: desc
        }, _folderDatesPatch(dates, !!(was.startDate || was.targetEndDate))));
        // Update confidential contract value in the owner-only collection.
        if (window.currentUserRole !== 'staff') {
            await db.collection('folderBudgets').doc(_editingFolderId)
                .set({ userId: _uid(), totalBudget: budget }, { merge: true });
        }
        if (_pcIsOwner()) {
            await _pcSaveFolderPolicy(_editingFolderId, policy);
        }
        showExpNotif('Folder updated!', 'success');
        closeExpModal('editFolderModal');
        _editingFolderId = null;
    } catch (err) {
        showExpNotif('Error: ' + err.message, 'error');
    } finally {
        showExpLoading('editFolderBtn', false);
    }
}

async function deleteFolder(id) {
    const folder = expFolders.find(f => f.id === id);
    // WorkMate requests (0085) keep their project as history, so a project
    // with requests is completed, never deleted. Checked BEFORE the confirm
    // and before anything is removed: the loop below deletes expenses and
    // payroll first, and only then would the folder delete fail on the
    // requests' foreign key — leaving the project half-deleted.
    try {
        const { data: reqCount, error: reqErr } = await window.sbClient.rpc('pr_folder_request_count', { p_folder: id });
        if (reqErr) throw reqErr;
        if (reqCount > 0) {
            showExpNotif(`"${folder?.name}" has ${reqCount} WorkMate request(s), so it cannot be deleted. Mark the project completed instead.`, 'error');
            return;
        }
    } catch (err) {
        showExpNotif('Could not check this project for WorkMate requests, so nothing was deleted. ' + (err.message || err), 'error');
        return;
    }
    // Purchases (0096): a project with a LIVE purchase — even one discounted to
    // zero — cannot be deleted; the database refuses it too. Asked here, before
    // anything is removed, so the loop below can never stop half-way.
    try {
        const { data: purCount, error: purErr } = await window.sbClient.rpc('pur_live_purchases', { p_folder: id, p_period: null });
        if (purErr) throw purErr;
        if (purCount > 0) {
            showExpNotif(`"${folder?.name}" has ${purCount} purchase(s), so it cannot be deleted. Void them first, or mark the project completed.`, 'error');
            return;
        }
    } catch (err) {
        showExpNotif('Could not check this project for purchases, so nothing was deleted. ' + _purErrorText(err), 'error');
        return;
    }
    const count  = expProjects.filter(p => p.folderId === id).length;
    const msg    = count > 0
        ? `Delete folder "${folder?.name}" and its ${count} month(s)? All expenses & payroll inside will also be deleted.`
        : `Delete folder "${folder?.name}"?`;
    if (!await showDeleteConfirm(msg)) return;
    try {
        const uid = _uid();
        const projsInFolder = expProjects.filter(p => p.folderId === id);
        for (const p of projsInFolder) {
            const [eSnap, paySnap] = await Promise.all([
                db.collection('expenses').where('projectId','==',p.id).where('userId','==',uid).get(),
                db.collection('payroll').where('projectId','==',p.id).where('userId','==',uid).get()
            ]);
            const batch = db.batch();
            eSnap.docs.forEach(d => batch.delete(d.ref));
            paySnap.docs.forEach(d => batch.delete(d.ref));
            batch.delete(db.collection('projects').doc(p.id));
            // Confidential budget doc is owner-only — only the owner can delete it.
            if (window.currentUserRole !== 'staff') batch.delete(db.collection('projectBudgets').doc(p.id));
            await batch.commit();
        }
        await db.collection('folders').doc(id).delete();
        if (window.currentUserRole !== 'staff') {
            await db.collection('folderBudgets').doc(id).delete().catch(() => {});
        }
        _expandedFolders.delete(id);
        if (expCurrentProject && expProjects.find(p => p.id === expCurrentProject.id)?.folderId === id) {
            expCurrentProject = null;
            updateBudgetOverview();
        }
        showExpNotif('Folder deleted.', 'success');
    } catch (err) {
        showExpNotif('Error: ' + err.message, 'error');
    }
}

async function deleteProject(id) {
    // A billing period carrying a LIVE purchase cannot be deleted (0096); asked
    // before the confirm and before anything is removed.
    try {
        const { data: purCount, error: purErr } = await window.sbClient.rpc('pur_live_purchases', { p_folder: null, p_period: id });
        if (purErr) throw purErr;
        if (purCount > 0) {
            showExpNotif(`This billing period carries ${purCount} purchase(s), so it cannot be deleted. Void them first.`, 'error');
            return;
        }
    } catch (err) {
        showExpNotif('Could not check this billing period for purchases, so nothing was deleted. ' + _purErrorText(err), 'error');
        return;
    }
    if (!await showDeleteConfirm('Delete this project and ALL its expenses & payroll?')) return;
    try {
        const uid = _uid();
        const [eSnap, pSnap] = await Promise.all([
            db.collection('expenses').where('projectId','==',id).where('userId','==',uid).get(),
            db.collection('payroll').where('projectId','==',id).where('userId','==',uid).get()
        ]);
        const batch = db.batch();
        eSnap.docs.forEach(d => batch.delete(d.ref));
        pSnap.docs.forEach(d => batch.delete(d.ref));
        batch.delete(db.collection('projects').doc(id));
        // Confidential budget doc is owner-only — only the owner can delete it.
        if (window.currentUserRole !== 'staff') batch.delete(db.collection('projectBudgets').doc(id));
        await batch.commit();
        if (expCurrentProject?.id === id) {
            expCurrentProject = null; expExpenses = []; expPayroll = [];
        }
        showExpNotif('Project deleted.', 'success');
        await loadProjects();
    } catch (err) {
        showExpNotif('Error: ' + err.message, 'error');
    }
}

// ════════════════════════════════════════════════════════════
// EXPENSE FORM
// ════════════════════════════════════════════════════════════
function setupExpenseFormListeners() {
    const form = document.getElementById('addExpenseForm');
    if (!form) return;
    const qty  = document.getElementById('expQty');
    const cost = document.getElementById('expUnitCost');
    const amt  = document.getElementById('expAmount');
    const recalc = () => { if (amt) { amt.value = fmtBudgetVal((parseFloat(qty?.value) || 1) * (parseFloat((cost?.value||'').replace(/,/g,'')) || 0)); _updateExpSplitPreview(); } };
    qty?.addEventListener('input', recalc);
    cost?.addEventListener('input', recalc);
    form.addEventListener('submit', handleAddExpense);
}

let _stagedPayReceipts = [];

// ── Receipt photos as FILES (spec 2026-10-08) ─────────────────────────
// Photos are uploaded to the private `uploads` bucket BEFORE anything is
// saved; the row keeps the file's public-format URL. A failed upload stops
// the save and the form keeps its picks, so pressing Save again retries —
// reusing files already uploaded (cache keyed by the File object).
const _receiptUploadCache = new WeakMap();
async function _uploadReceiptFile(kind, file) {
    const hit = _receiptUploadCache.get(file);
    if (hit) return hit;
    const blob = await DacsReceipts.compressToBlob(file);
    const url  = await DacsReceipts.uploadReceipt(kind, blob, _uid());
    _receiptUploadCache.set(file, url);
    return url;
}

// One id per Save press, kept until the save succeeds, so a retry after a
// lost response can never create a second copy (0089 unique index). Add
// Expense keeps its id AND body in js/expense-pending-save.js instead — across
// closing the form and reloading — until the server answers (Stage 4 review).
let _paySubmissionId = null;

// ── A save that may already be on the server (js/expense-pending-save.js) ──
function _expPendingStore() { try { return window.localStorage; } catch (e) { return null; } }
// One save at a time per account across tabs and windows (Web Locks).
function _expLocks() { try { return navigator.locks || null; } catch (e) { return null; } }
// The account that pressed Save (pur_ops is per account), never the data owner.
function _expActor() { return (typeof currentUser !== 'undefined' && currentUser && currentUser.uid) || null; }
// Every request of one save carries the sign-in of the account that pressed
// Save (R121): a client bound to that account's token — never the shared
// client, whose session follows whoever signed in last, in any tab. null:
// someone else is signed in now, so nothing is sent.
let _expBound = null;   // {token, calls} — reused while the token is the same
async function _expBoundCalls(actor) {
    let token = null;
    try {
        const { data } = await window.sbClient.auth.getSession();
        const s = data && data.session;
        if (actor && s && s.user && s.user.id === actor) token = s.access_token;
    } catch (e) { token = null; }
    if (!token) return null;
    if (_expBound && _expBound.token === token) return _expBound.calls;
    const c = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: 'Bearer ' + token } },
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'dacs.addExpense.bound' },
    });
    const calls = { reserve: (args) => c.rpc('pur_op_reserve', args), record: (args) => c.rpc('pur_record', args),
                    cancelOp: (args) => c.rpc('pur_op_cancel', args), stateOp: (args) => c.rpc('pur_op_state', args),
                    recoverOps: () => c.rpc('pur_op_recover') };
    _expBound = { token, calls };
    return calls;
}
// Who is signed in now — asked before every request of a save.
async function _expAccountNow() {
    try {
        const { data } = await window.sbClient.auth.getSession();
        return (data && data.session && data.session.user && data.session.user.id) || null;
    } catch (e) { return null; }
}
function _expPendingState() { return DacsPendingSave.inspect(_expPendingStore(), _expActor()); }
// What the box says for each state of DacsPendingSave.inspect().
function _expPendingText(s) {
    if (s.status === 'pending') {
        const p = s.pending, when = new Date(p.at);
        return 'A save from ' + (isNaN(when) ? 'earlier' : when.toLocaleString('en-PH',
            { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + (p.label ? ' — ' + p.label : '') +
            ' — may already be on the server: there was no answer. Settle it first; nothing in this form changes until then.';
    }
    if (s.status === 'damaged' && s.op) return 'A save kept in this browser can no longer be read whole, so it cannot be sent again. ' +
        'Cancel it: the server says whether it had been saved, or makes sure it never will be. Nothing new is sent until then.';
    if (s.status === 'damaged') return 'A save kept in this browser is damaged and its ID cannot be read — and a missing row in the list ' +
        'does not prove it will not still arrive. Check with the server: every Add Expense save of your account that has not reached it ' +
        'is cancelled for good; anything that did is in the list once. Nothing new is sent until then.';
    if (s.status === 'no_account') return 'Sign in again to add an expense.';
    return 'This browser is not letting Project Control keep a save (site storage is blocked, full, or in a private window), so nothing ' +
        'is sent: a save it cannot keep could be recorded twice. Allow site storage, then open this form again.';
}
// Why a press sent nothing (DacsPendingSave's 'blocked' codes).
function _expNotSentText(code) {
    if (code === 'SAVE_IN_PROGRESS') return 'Another tab or window is saving an expense for this account — wait for it to finish, then try again.';
    if (code === 'LOCKS_UNAVAILABLE') return 'This browser cannot keep two tabs from saving the same expense (it needs updating), so nothing is sent.';
    if (code === 'ACCOUNT_CHANGED') return 'The signed-in account changed (in another tab or window), so nothing more is sent. The save stays with ' +
        'the account that pressed Save — sign in as that account again to settle it.';
    const now = _expPendingState();
    return _expPendingText(now.status === 'none' ? { status: 'blocked' } : now);
}
// Locks the form while a save may be on the server — or while this browser
// cannot keep one (blocked or damaged storage): nothing can be edited and no
// new entry starts; only the box's choices (and closing).
function _expShowPending(s) {
    const box = document.getElementById('expPendingBox');
    if (!box || !s || s.status === 'none') return;
    document.getElementById('expPendingText').textContent = _expPendingText(s);
    const choice = (id, on) => { const b = document.getElementById(id); if (b) b.style.display = on ? '' : 'none'; };
    choice('expPendingResend', s.status === 'pending');
    choice('expPendingCancel', s.status === 'pending' || (s.status === 'damaged' && !!s.op));
    choice('expPendingRecover', s.status === 'damaged' && !s.op);
    box.style.display = '';
    document.querySelectorAll('#addExpenseForm .aer-body input, #addExpenseForm .aer-body select, #addExpenseForm .aer-body textarea, ' +
        '#addExpenseForm .aer-body button, #addExpenseBtn').forEach(el => {
        if (el.closest('#expPendingBox') || el.disabled) return;
        el.disabled = true;
        el.dataset.pendingLock = '1';
    });
}
function _expHidePending() {
    const box = document.getElementById('expPendingBox');
    if (box) box.style.display = 'none';
    document.querySelectorAll('[data-pending-lock]').forEach(el => { el.disabled = false; delete el.dataset.pendingLock; });
}
// Shows what this browser holds now (unlocked only when nothing is waiting).
function _expRefreshPending() { _expHidePending(); _expShowPending(_expPendingState()); }
// "Send it again" or "Cancel it" in a window whose save another tab of this
// account already settled: nothing to send — the form's values may already
// be in the list, so the form is cleared, never saved as a new entry.
function _expSettledElsewhere() {
    _expHidePending();
    showExpNotif('That save was already settled in another tab or window — check the list before entering it again.', 'error');
    document.getElementById('addExpenseForm').reset();
    closeExpModal('addExpenseModal');
    refreshOvAllData();
}
// When Add Expense opens: a save from before (this page or an earlier one)?
// Ask the server whether it was recorded meanwhile; otherwise keep it locked.
async function _expCheckPending() {
    const store = _expPendingStore(), uid = _expActor();
    const s = DacsPendingSave.inspect(store, uid);
    _expHidePending();
    if (s.status === 'none') return;
    _expShowPending(s);
    const calls = await _expBoundCalls(uid);
    if (!calls) return;                       // someone else is signed in now: shown, not asked
    const r = await DacsPendingSave.check({ store, uid, locks: _expLocks(), account: _expAccountNow, stateOp: calls.stateOp });
    if (r.state === 'recorded') {
        showExpNotif('Your earlier save had reached the server — it is in the list, once.', 'success');
        refreshOvAllData();
    } else if (r.state === 'cancelled') {
        showExpNotif('Your earlier save was cancelled — it was never recorded, and never will be. Enter it again if it is still needed.', 'success');
    }
    if (r.state === 'recorded' || r.state === 'cancelled') _expRefreshPending();
}
window.expResendPending = function () { return handleAddExpense(null, { resend: true }); };
window.expCancelPending = async function () {
    const uid = _expActor(), calls = await _expBoundCalls(uid);
    if (!calls) { showExpNotif('Nothing changed — ' + _expNotSentText('ACCOUNT_CHANGED'), 'error'); return; }
    const r = await DacsPendingSave.cancel({ store: _expPendingStore(), uid, locks: _expLocks(), account: _expAccountNow,
                                             cancelOp: calls.cancelOp });
    if (r.state === 'none') { _expSettledElsewhere(); return; }
    if (r.state !== 'recorded' && r.state !== 'cancelled') {
        showExpNotif(r.state === 'unknown' ? 'Still no answer from the server — nothing changed. Try again when the connection is back.'
                                           : 'Nothing changed — ' + _expNotSentText(r.code), 'error');
        _expRefreshPending();
        return;
    }
    _expRefreshPending();
    if (r.state === 'recorded') {
        showExpNotif('It had been saved — it is in the list once, exactly as first entered.', 'success');
        document.getElementById('addExpenseForm').reset();
        closeExpModal('addExpenseModal');
    } else {
        showExpNotif('Cancelled — the server will never record it. Enter it again if it is still needed.', 'success');
    }
    refreshOvAllData();
};
// A damaged save with no readable id: the server settles every Add Expense
// save of this account it has no answer for (pur_op_recover) — cancelled for
// good, or found recorded — and only then does the form unlock (R120).
window.expRecoverPending = async function () {
    const yes = await showConfirm('Check with the server? Every Add Expense save of your account that has not reached the server — in this ' +
        'browser or another — is cancelled for good, so it can never be recorded later. Anything that did reach it stays in the list, once.',
        { title: 'Check with the server', confirm: 'Check with the server', tone: 'ok' });
    if (!yes) return;
    const uid = _expActor(), calls = await _expBoundCalls(uid);
    if (!calls) { showExpNotif('Nothing changed — ' + _expNotSentText('ACCOUNT_CHANGED'), 'error'); return; }
    const r = await DacsPendingSave.recover({ store: _expPendingStore(), uid, locks: _expLocks(), account: _expAccountNow,
                                              recoverOps: calls.recoverOps });
    _expRefreshPending();
    if (r.state === 'settled') {
        showExpNotif('Settled with the server: ' + r.cancelled + ' save(s) that had not reached it are cancelled for good — they can never be ' +
            'recorded. Anything that did reach it is in the list once; enter again only what is missing.', 'success');
        refreshOvAllData();
    } else if (r.state === 'unknown') {
        showExpNotif('No answer from the server — nothing changed; the form stays locked. Try again when the connection is back.', 'error');
    } else if (r.state !== 'refused') {
        showExpNotif('Nothing changed — ' + _expNotSentText(r.code), 'error');
    }
};

// ════════════════════════════════════════════════════════════
// PURCHASES (migration 0096) — one server operation records them
// ════════════════════════════════════════════════════════════
// Add expense records a one-line purchase through pur_record. The SERVER
// picks the billing periods from the actual purchase month — earliest
// billing number first, any shortage to Cover, no period that month → Cover
// flagged for office review, no Cover period and no period that month → a Cover row
// tied to the project itself (expenses.folder_id, no period), flagged;
// Additional Works in full on their own period — for owner and staff alike
// (staff cannot read the budgets, the server can). Nothing is split in the
// browser, and the stock update ("track in inventory") is the server's too.
// Rows made by a purchase change only through pur_correct / pur_refund /
// pur_void; the database refuses any other write.

// "YYYY-MM-DD" from LOCAL date parts (PH is UTC+8 — never toISOString).
function _purLocalDateKey(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// Server refusals in plain words. Unknown errors keep their own message.
function _purErrorText(err) {
    const m = String((err && (err.message || err.code)) || err || '');
    if (err && err.code === 'PGRST202') return 'The server is not updated for purchases yet (migration 0096) — nothing was changed.';
    const known = {
        AW_NO_PERIOD:          'This Additional Works job has no billing period yet — add one first.',
        COMPLETED_PROJECT:     'This project is marked completed — only the owner can add or change its costs.',
        OWNER_APPROVAL_NEEDED: 'Moving a cost to another project needs the owner.',
        NOT_OFFICE:            'Only office accounts can record expenses.',
        NOT_ALLOWED:           'This account is not set up for Expenses.',
        BUYER_REQUIRED:        'This needs an account that may buy (the owner, or staff with the Buyer switch).',
        // "Paid now?" (0102): the payment is saved with the purchase — both or neither.
        BAD_PAY_SOURCE:        'Choose where the money came from.',
        PERSON_REQUIRED:       'Petty cash and own money belong to a staff buyer — choose whose money paid, or "Company (paid directly)".',
        PERSON_NOT_ALLOWED:    'Only the main owner can record another buyer\'s petty cash or own money.',
        NOT_A_BUYER:           'Only a staff buyer holds petty cash or own money.',
        BAD_METHOD:            'Choose how it was paid.',
        BAD_SUPPLIER:          'That supplier is no longer on the list — type the name again.',
        BAD_PAY:               'Check the payment: more than zero, and not more than the total.',
        OP_CANCELLED:          'That earlier save was cancelled, so it was never recorded — enter it again.',
        BAD_DOCS:              'A receipt photo link is not valid — attach the photo again.',
        EXTRA_REASON_REQUIRED: 'This purchase covers a request and would now be more than the request needs — correct it in Requests → Purchasing, where you can give the reason.',
        BAD_REQUEST_LINK:      'This purchase is linked to a request for another project — correct it in Requests → Purchasing.',
        ALREADY_PENDING:       'A change to this purchase is already waiting for the owner.',
        PURCHASES_LIVE:        'It has purchases — void them first.',
        REASON_REQUIRED:       'Please give a reason.',
        BAD_STATE:             'This purchase was already voided.',
        LINES_CHANGED:         'This purchase has several items — it cannot be changed from here.',
        BAD_DATE:              'Check the date.',
        BAD_AMOUNT:            'Check the amount (pesos and centavos only).',
        BAD_NAME:              'Give the expense a name.',
        BAD_QUANTITY:          'Quantity must be more than zero.',
        BAD_PROJECT:           'This project no longer exists or belongs to another account — refresh the page.',
        NOT_FOUND:             'That purchase or project was not found — refresh the page.',
        PURCHASE_ROW:          'This row was made by a purchase — use Edit or Void on it instead.',
        // Stock (0104) and stock cost moves (0105): a purchase whose goods are stock, or whose cost the owner moved.
        STOCK_COST_IN_USE:     'The owner approved stock cost moves that rely on this purchase line\'s price and quantity — the main owner reverses them first (Requests → Stock).',
        STOCK_COST_FUNDING:    'The owner approved stock cost moves that rely on where this purchase\'s cost sits (its billing periods and Cover) — the main owner reverses them first (Requests → Stock).',
        STOCK_IN_USE:          'This purchase line has stock records — reverse them first (Requests → Stock), or keep its destination, project, unit and enough quantity.',
        STOCK_COST_ROW:        'This row is a stock cost move the owner approved — only the main owner reverses it (Requests → Stock).',
        STOCK_LIVE:            'It has stock records or stock cost moves — mark the project completed instead.',
        TOTAL_MISMATCH:        'The items and fees do not add up to the receipt total.',
        BAD_LINES:             'Check the item lines.',
    };
    const code = Object.keys(known).find(k => m.includes(k));
    return code ? known[code] : (err && err.hint) || m;
}

// A short reason dialog (correction or void). Resolves the trimmed text, or
// null when cancelled. Same look as the labor-contract dialogs (.lcm-*).
function _purAskReason(title, sub, okLabel) {
    return new Promise(resolve => {
        const old = document.getElementById('purReasonOverlay');
        if (old) old.remove();
        const ov = document.createElement('div');
        ov.id = 'purReasonOverlay';
        ov.className = 'lcm-ov';
        ov.innerHTML = `
            <div class="lcm-card" style="max-width:420px;">
              <div class="lcm-head"><div><h3 class="lcm-title">${_mvpEsc(title)}</h3><div class="lcm-sub">${_mvpEsc(sub)}</div></div>
                <button type="button" class="lcm-x" data-pr-close aria-label="Close">&times;</button></div>
              <div class="lcm-body">
                <label for="purReasonInput" style="font-size:12.5px;font-weight:600;color:#3A3A3C;">Reason (kept in the purchase history)</label>
                <textarea id="purReasonInput" rows="3" maxlength="500" style="width:100%;margin-top:6px;border:1.5px solid #d1d5db;border-radius:8px;padding:8px 10px;font:inherit;"></textarea>
              </div>
              <div class="lcm-foot"><button type="button" class="lcm-btn" data-pr-close>Cancel</button>
                <button type="button" class="lcm-btn primary" id="purReasonOk">${_mvpEsc(okLabel)}</button></div>
            </div>`;
        const done = (v) => { ov.remove(); resolve(v); };
        ov.onclick = e => { if (e.target === ov) done(null); };
        ov.querySelectorAll('[data-pr-close]').forEach(b => b.onclick = () => done(null));
        ov.querySelector('#purReasonOk').onclick = () => {
            const v = ov.querySelector('#purReasonInput').value.trim();
            if (!v) { ov.querySelector('#purReasonInput').focus(); return; }
            done(v);
        };
        document.body.appendChild(ov);
        ov.querySelector('#purReasonInput').focus();
    });
}

// Staff: a change the server keeps for the owner (a completed project, or a
// cost moved to another project) can be SENT to the owner instead (0097).
function _purNeedsOwner(err) {
    return window.currentUserRole === 'staff' && /OWNER_APPROVAL_NEEDED|COMPLETED_PROJECT/.test(String((err && (err.message || err)) || ''));
}
function _purConfirm(title, sub, okLabel) {
    return new Promise(resolve => {
        const ov = document.createElement('div');
        ov.className = 'lcm-ov';
        ov.innerHTML = `
            <div class="lcm-card" style="max-width:420px;">
              <div class="lcm-head"><div><h3 class="lcm-title">${_mvpEsc(title)}</h3><div class="lcm-sub">${_mvpEsc(sub)}</div></div>
                <button type="button" class="lcm-x" data-pc-close aria-label="Close">&times;</button></div>
              <div class="lcm-foot"><button type="button" class="lcm-btn" data-pc-close>Cancel</button>
                <button type="button" class="lcm-btn primary" data-pc-ok>${_mvpEsc(okLabel)}</button></div>
            </div>`;
        const done = (v) => { ov.remove(); resolve(v); };
        ov.onclick = e => { if (e.target === ov) done(false); };
        ov.querySelectorAll('[data-pc-close]').forEach(b => b.onclick = () => done(false));
        ov.querySelector('[data-pc-ok]').onclick = () => done(true);
        document.body.appendChild(ov);
    });
}
async function _purSendToOwner(purchaseId, kind, body, reason) {
    const ok = await _purConfirm('Send to the owner?',
        'Only the owner can make this change. The owner sees exactly this version and approves or rejects it in Requests → Purchasing → Owner approvals.',
        'Send for approval');
    if (!ok) return false;
    const { error } = await window.sbClient.rpc('pur_request_change', { p_op: DacsReceipts.newId(), p_purchase: purchaseId,
        p_kind: kind, p_body: body, p_reason: reason });
    if (error) throw error;
    showExpNotif('Sent to the owner for approval.', 'success');
    // The row's "Waiting for the owner" pill, now — not after a refresh.
    _purLoadReviewFlags();
    return true;
}

// The purchase behind a purchase-made expense row, with its one line.
// Null when the row is not from a purchase. `simple` = one line, no charges:
// the only shape the Expenses form can correct. Read through pur_entry_row
// (0097): purchase tables are readable by buyers only, and this is all the
// edit form needs — staff without the Buyer switch read nothing more.
async function _purForRow(e) {
    if (!e || (!e.purchaseLineId && !e.purchaseChargeId)) return null;
    const { data, error } = await window.sbClient.rpc('pur_entry_row', {
        p_line: e.purchaseLineId || null, p_charge: e.purchaseLineId ? null : e.purchaseChargeId });
    if (error) throw error;
    const lineCount = Number(data.line_count) || 0;
    return { purchase: data.purchase, line: data.line, lineCount,
             simple: !!data.line && lineCount === 1 && (Number(data.charge_count) || 0) === 0 };
}

// A purchase on a project with NO billing period (0096) is tied to the project
// itself (folderId, no projectId) — it belongs to no period, so the period-
// by-period sums (p._spent) never see it. It is spent, though: every folder-
// and company-level total adds it, once. folderId null = every project.
function _expNoPeriodRows(folderId) {
    const src = _ovAllExpenses.length ? _ovAllExpenses : expExpenses;
    return src.filter(e => !e.projectId && e.folderId && (folderId == null || e.folderId === folderId));
}
function _expNoPeriodSpent(folderId) {
    return _expNoPeriodRows(folderId).reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
}

// Lines the server charged to Cover because their month had no billing
// period (Q23) — shown as "Office review" in the Expenses list and in
// Project Control's Materials list (which listens for the event below).
// Also (2A-3a, Q16) the changes THIS account sent to the owner and the owner
// has not decided: "Waiting for the owner", with Withdraw. Staff without the
// Buyer switch read no purchase rows, so both come through the server as ids
// (pur_review_lines, pur_my_pending_changes — no amounts).
let _purReviewLines = new Set();
let _purPending = new Map();   // purchase line / charge id → my pending change request
let _purPayBadges = {};        // 0102: purchase line / charge id → unpaid / partial / paid / overpaid (owner only)
async function _purLoadReviewFlags() {
    try {
        // Ids only, through the server (0097: purchase tables are buyers-only).
        const { data, error } = await window.sbClient.rpc('pur_review_lines');
        if (error) throw error;
        _purReviewLines = new Set(data || []);
    } catch (err) { console.warn('purchase review flags:', err); }
    try {
        const { data, error } = await window.sbClient.rpc('pur_my_pending_changes');
        if (error) throw error;
        const byId = new Map();
        (data || []).forEach(r => (r.line_ids || []).concat(r.charge_ids || []).forEach(id => byId.set(id, r)));
        _purPending = byId;
    } catch (err) { console.warn('purchase changes waiting for the owner:', err); }
    // 2A-4a (0102): Unpaid / Partially paid / Paid — owner accounts only (the
    // server refuses everyone else). How a purchase was paid never changes Spent.
    if (window.currentUserRole === 'owner') {
        try {
            const { data, error } = await window.sbClient.rpc('pur_payment_badges');
            if (error) throw error;
            _purPayBadges = data || {};
        } catch (err) { _purPayBadges = {}; console.warn('purchase payment badges:', err); }
    }
    window.dispatchEvent(new Event('dacs:pur-review-flags'));
}
window.expPurNeedsReview = id => !!id && _purReviewLines.has(id);
// The words for Cover material with no billing period (0096): "office review"
// only while one of its lines still waits — "Cover is right" (Stage 4, Q6)
// clears it like every other Office review mark. Words only; no total reads it.
function _pcNoPeriodStatus(rows) {
    return (rows || []).some(e => !e.projectId && e.purchaseLineId && _purReviewLines.has(e.purchaseLineId))
        ? 'No billing period — office review' : 'No billing period — Cover';
}
window.expPurPendingChange = id => (id && _purPending.get(id)) || null;
window.expPurPayBadge = id => (id && window.currentUserRole === 'owner' && _purPayBadges[id]) || null;
// The Purchasing tab sends changes to the owner too; it re-reads the flags.
window.expPurReloadFlags = _purLoadReviewFlags;

// Q16: a purchase-made row whose purchase has a change this account sent to
// the owner. Changing it now would make that request out of date, so offer
// to withdraw it first. true = nothing is waiting, or it was withdrawn (go on).
async function _purOfferWithdraw(e) {
    const r = window.expPurPendingChange(e && (e.purchaseLineId || e.purchaseChargeId));
    if (!r) return true;
    const ok = await _purConfirm('Waiting for the owner',
        'You sent this purchase to the owner to ' + (r.kind === 'void' ? 'void' : 'change') + ' it. Your reason: "' + (r.reason || '') +
        '". Withdraw that request to change the purchase yourself?', 'Withdraw request');
    if (!ok) return false;
    const { error } = await window.sbClient.rpc('pur_withdraw_change', { p_request: r.id });
    if (error) { showExpNotif('Error: ' + _purErrorText(error), 'error'); return false; }
    showExpNotif('Request withdrawn.', 'success');
    await _purLoadReviewFlags();
    return true;
}

// Set while the Edit Expense modal is correcting a purchase (else null).
let _editingPurchase = null;
let _purEditOpId = null;
// The correction last sent, so staff can forward it to the owner (0097).
let _purLastBody = null;

// All rows in ONE insert (all-or-nothing). If this submission already landed
// (a retry after the response was lost), the unique index answers 23505 —
// confirm the rows exist and report 'already' instead of saving twice.
async function _saveRowsOnce(collection, rows, submissionId) {
    try {
        await db.collection(collection).addMany(rows);
        return 'saved';
    } catch (err) {
        if (err && err.code === '23505' && String(err.message || '').includes('client_submission')) {
            let snap;
            try { snap = await db.collection(collection).where('clientSubmissionId', '==', submissionId).get(); }
            catch (_) { throw new Error('This entry may already be saved — check the list before trying again.'); }
            if (snap.size > 0) return 'already';
        }
        throw err;
    }
}

async function handleAddExpense(e, opts = {}) {
    if (e && e.preventDefault) e.preventDefault();

    // A save that may already be on the server is settled first (Stage 4
    // review): Save only shows it; "Send it again" resends it EXACTLY — the
    // same operation id and body, never the form's fields. Storage that is
    // blocked or damaged sends nothing new (R119).
    const pendingStore = _expPendingStore(), actor = _expActor();
    const state = DacsPendingSave.inspect(pendingStore, actor);
    const pending = state.status === 'pending' ? state.pending : null;
    if (opts.resend && state.status === 'none') { _expSettledElsewhere(); return; }
    if (state.status !== 'none' && !(pending && opts.resend)) { _expShowPending(state); return; }
    let build = null, label = '';
    if (!pending) {
        // The project this expense belongs to. The SERVER picks its billing
        // periods (see "PURCHASES (migration 0096)" above); nothing is split here.
        const folderId = expCurrentProject ? (expCurrentProject.folderId || null) : (expCurrentFolder ? expCurrentFolder.id : null);
        if (!folderId) { showExpNotif('Open a project first — this expense needs one.', 'error'); return; }

        const totalAmt   = Math.round((parseFloat((document.getElementById('expAmount').value || '').replace(/,/g, '')) || 0) * 100) / 100;
        const expName    = document.getElementById('expName').value.trim();
        const category   = document.getElementById('expCategory').value;
        const qty        = Math.round((parseFloat(document.getElementById('expQty').value) || 1) * 1000) / 1000 || 1;
        const dateTime   = _buildDateTime('expDate', 'expTime');
        const notes      = document.getElementById('expNotes').value.trim();
        const paymentMethod = (document.getElementById('expPaymentMethod')?.value || '').trim();
        // "Paid now?" (Stage 4, Q7): accounts that may record payments, and only what the person chose.
        const paidNow  = window.currentCanBuy ? (document.getElementById('expPaidNow')?.value || 'none') : 'none';
        const paidPart = document.getElementById('expPaidAmount')?.value || '';
        // Inventory toggle — when on, this material is also tracked as a stock item.
        // Once Stock is on (0104, Q29) the old tick is retired: the server refuses it,
        // and the form hides it (openExpModal). Stock lives in Requests → Stock.
        const toInventory = !window.currentStockOn && !!document.getElementById('expToInventory')?.checked;
        const invUnit     = document.getElementById('expInvUnit')?.value || 'pcs';
        const invMinStock = Math.round(Math.max(0, parseFloat(document.getElementById('expInvMinStock')?.value) || 0) * 1000) / 1000;
        // The ACTUAL purchase date decides the billing month (spec §3.3).
        const purchaseDate = dateTime ? dateTime.slice(0, 10) : _purLocalDateKey(new Date());
        const paidProblem = _expPaidNowProblem(paidNow, totalAmt, paidPart);
        if (paidProblem) { showExpNotif(paidProblem, 'error'); return; }
        label = (expName || 'Expense') + ' · ₱' + formatNum(totalAmt) + (paidNow !== 'none' ? ' (paid now)' : '');

        // The body is built ONCE (uploads included) and kept with its operation id
        // until the server answers.
        build = async () => {
            // Supporting docs (PO/DR/SI/PR): uploaded as files first — a failure
            // stops here with nothing saved and the form untouched.
            const _docMap = { po: 'expDocPO', dr: 'expDocDR', si: 'expDocSI', pay: 'expDocPR' };
            const docUrls = {};
            for (const [key, inputId] of Object.entries(_docMap)) {
                const file = document.getElementById(inputId)?.files?.[0];
                if (file) docUrls[key] = await _uploadReceiptFile('expense', file);
            }

            const body = {
                source: 'expenses_form',
                purchase_date: purchaseDate,
                date_time: dateTime || purchaseDate,
                receipt_total: totalAmt,
                notes,
                payment_method: paymentMethod,
                ...(window.currentCanBuy ? _expSupplierBody(document.getElementById('expSupplier')?.value, _expSuppliers) : {}),
                docs: {
                    ...(docUrls.po  ? { po_image_url:         docUrls.po  } : {}),
                    ...(docUrls.dr  ? { delivery_receipt_url: docUrls.dr  } : {}),
                    ...(docUrls.si  ? { supplier_invoice_url: docUrls.si  } : {}),
                    ...(docUrls.pay ? { payment_receipt_url:  docUrls.pay } : {}),
                },
                lines: [{ destination: 'project', folder_id: folderId, item_name: expName, category,
                          quantity: qty, unit: toInventory ? invUnit : '', amount: totalAmt,
                          in_inventory: toInventory, min_stock: toInventory ? invMinStock : 0 }],
                charges: [],
            };
            const payments = _expPaidNowPayments(paidNow, totalAmt, paidPart, document.getElementById('expPaidFrom')?.value,
                                                 document.getElementById('expPaidHow')?.value, purchaseDate,
                                                 document.getElementById('expPaidPerson')?.value);
            if (payments.length) body.payments = payments;
            return body;
        };
    }

    try {
        showExpLoading('addExpenseBtn', true);
        // One operation id and one body per save (pur_ops records an id once),
        // kept until the server answers — js/expense-pending-save.js — and bound
        // to the account that pressed Save through every request (R121).
        const calls = await _expBoundCalls(actor);
        if (!calls) { showExpNotif('Not sent — ' + _expNotSentText('ACCOUNT_CHANGED'), 'error'); return; }
        const res = await DacsPendingSave.submit({ store: pendingStore, uid: actor, locks: _expLocks(), account: _expAccountNow,
                                                   resend: !!opts.resend, newId: () => DacsReceipts.newId(), build, label,
                                                   reserve: calls.reserve, record: calls.record });
        if (res.outcome === 'blocked') {
            // Nothing was sent or uploaded: this browser cannot keep the save, or one still waits.
            if (res.error.message === 'NOTHING_PENDING') { _expSettledElsewhere(); return; }
            showExpNotif('Not sent — ' + _expNotSentText(res.error.message), 'error');
            return;
        }
        if (res.outcome === 'unknown') {
            _expShowPending({ status: 'pending', pending: res.pending });
            showExpNotif('No answer from the server — this expense may already be saved. Send it again or cancel it; the form is locked until then.', 'error');
            return;
        }
        if (res.outcome === 'refused' && res.kept) {
            // A later attempt refused for another reason: the first request may have
            // been recorded, so the save stays until "Cancel it" settles it.
            _expShowPending({ status: 'pending', pending: res.pending });
            showExpNotif('The server refused this attempt (' + _purErrorText(res.error) + '). Your earlier save may already be on the ' +
                         'server — Cancel it to settle it; the form stays locked until then.', 'error');
            return;
        }
        // The server answered — saved, or refused (nothing saved) — so the save is
        // settled and forgotten: the form unlocks either way.
        _expRefreshPending();
        if (res.error) throw res.error;
        const data = res.data;

        // The stock update ("track in inventory") happens on the SERVER, inside
        // the same transaction and once per purchase line — never here, so a
        // retry or an overlapping save can never add the stock twice.
        const rows = (data && data.rows) || [];
        const review = (data && data.needs_review) || [];
        const noPeriod = rows.some(r => !r.period_id);
        // A replayed answer (a retry of a press that had already saved) is the
        // FIRST press's result: edits made to the form since were not applied.
        const msg = res.resent
            ? (data && data.replayed ? 'Your earlier save had reached the server — it is recorded once, exactly as first entered.'
                                     : 'Your earlier save is recorded now — once, exactly as first entered.')
            : (data && data.replayed)
            ? 'An earlier attempt of this expense was already saved — check the list; changes made since were not applied.'
            : noPeriod
            ? 'Saved ✓ — this project has no billing period for that month yet, so it was charged to Cover for office review'
            : review.length
                ? 'Saved ✓ — no billing period for that month, so it was charged to Cover for office review'
                : (data && data.stock_moves)
                    ? 'Expense added & sent to inventory ✓'
                    : (rows.length > 1 ? `Split into ${rows.length} records across funding sources ✓` : 'Expense added! ✓');
        showExpNotif(msg + (data && data.pay ? ' · payment recorded (' + ({ paid: 'Paid', partial: 'Partly paid' }[data.pay.state] || data.pay.state) + ')' : ''),
                     'success');
        refreshOvAllData();
        if (review.length) _purLoadReviewFlags().then(refreshOvAllData);

        document.getElementById('addExpenseForm').reset();
        document.getElementById('expSplitPreview').style.display = 'none';
        if (typeof window.expToggleInventoryFields === 'function') window.expToggleInventoryFields();
        closeExpModal('addExpenseModal');
    } catch (err) {
        showExpNotif('Error saving expense: ' + _purErrorText(err), 'error');
        console.error(err);
    } finally {
        showExpLoading('addExpenseBtn', false);
        const still = DacsPendingSave.inspect(pendingStore, actor);
        if (still.status !== 'none') _expShowPending(still);
    }
}

async function deleteExpense(id) {
    // A purchase-made row is VOIDED through its purchase: it leaves Spent, the
    // receipt and history stay. The database refuses a plain delete of it.
    let pe = expExpenses.find(x => x.id === id);
    if (!pe) {
        try { const snap = await db.collection('expenses').doc(id).get(); if (snap.exists) pe = { id: snap.id, ...snap.data() }; }
        catch (err) { console.error('deleteExpense fetch:', err); }
    }
    // 2C (0105): a stock cost move's row — the database refuses it too (STOCK_COST_ROW).
    if (pe && pe.stkCostMoveId) { showExpNotif('This is a stock cost move the main owner approved. It is never edited or deleted here — the main owner reverses it in Requests → Stock.', 'error'); return; }
    if (pe && (pe.purchaseLineId || pe.purchaseChargeId)) {
        if (!await _purOfferWithdraw(pe)) return;
        let pur;
        try { pur = await _purForRow(pe); } catch (err) { showExpNotif('Error: ' + _purErrorText(err), 'error'); return; }
        if (pur.purchase.status !== 'recorded') { showExpNotif('This purchase was already voided.', 'error'); return; }
        const many = pur.lineCount > 1 ? ' — all ' + pur.lineCount + ' items on its receipt' : '';
        const reason = await _purAskReason('Void this purchase?', 'It leaves Spent' + many + '. The receipt and its history are kept.', 'Void purchase');
        if (!reason) return;
        try {
            const { error } = await window.sbClient.rpc('pur_void', { p_op: DacsReceipts.newId(), p_purchase: pur.purchase.id, p_reason: reason });
            if (error) throw error;
            showExpNotif('Purchase voided.', 'success');
            refreshOvAllData();
            _purLoadReviewFlags();
        } catch (err) {
            if (_purNeedsOwner(err)) {
                try { await _purSendToOwner(pur.purchase.id, 'void', null, reason); }
                catch (e2) { showExpNotif('Error: ' + _purErrorText(e2), 'error'); }
                return;
            }
            showExpNotif('Error: ' + _purErrorText(err), 'error');
        }
        return;
    }
    if (!await showDeleteConfirm('Delete this expense?')) return;
    try { await db.collection('expenses').doc(id).delete(); showExpNotif('Deleted.', 'success'); refreshOvAllData(); }
    catch (err) { showExpNotif('Error: ' + err.message, 'error'); }
}

// Show/hide the Unit + Min Stock fields based on the "Add to Inventory" toggle.
window.expToggleInventoryFields = function () {
    const on  = !!document.getElementById('expToInventory')?.checked;
    const box = document.getElementById('expInventoryFields');
    if (box) box.style.display = on ? 'block' : 'none';
};

// ════════════════════════════════════════════════════════════
// "PAID NOW?" AND SUPPLIER ON ADD EXPENSE (WorkMate Stage 4, Q7)
// For accounts that may record payments — owner accounts and Buyer staff
// (window.currentCanBuy) — the payment goes WITH the purchase and the server
// saves both or neither (pur_record, 2A-4 Q3). "Paid with" alone never marks
// anything paid: only "Paid in full" / "Paid part", chosen by the person. A
// payment never changes Spent. Staff without the Buyer switch see none of
// this and record as before (Unpaid until a payment is recorded).
// ════════════════════════════════════════════════════════════
const _EXP_PAY_HOW = { cash: 'Cash', gcash: 'GCash', bank_transfer: 'Bank transfer', check: 'Check', other: 'Other' };
// "Paid with" → how the payment was made: a starting value for "How" only.
function _expPayHowOf(paidWith) {
    const m = String(paidWith || '').trim().toLowerCase();
    if (m === 'cash' || m === 'gcash') return m;
    if (m === 'cheque' || m === 'check') return 'check';
    if (['bank transfer', 'bdo', 'bpi', 'metrobank'].includes(m)) return 'bank_transfer';
    return 'other';
}
// The payments to send with the purchase: none unless the person chose
// "Paid in full" or "Paid part". personId: whose petty cash or own money —
// picked by the main owner; a staff buyer's own is filled in by the server.
function _expPaidNowPayments(choice, total, partAmount, source, how, paidOn, personId) {
    if (choice !== 'full' && choice !== 'part') return [];
    const amount = choice === 'full' ? total : Math.round((parseFloat(String(partAmount || '').replace(/,/g, '')) || 0) * 100) / 100;
    const src = ['company', 'petty_cash', 'own_money'].includes(source) ? source : 'company';
    const pay = { amount: String(amount), paid_on: paidOn, method: _EXP_PAY_HOW[how] ? how : 'other', source: src, note: '' };
    if ((src === 'petty_cash' || src === 'own_money') && personId) pay.person_id = String(personId);
    return [pay];
}
// What the form refuses before sending (the server checks again).
function _expPaidNowProblem(choice, total, partAmount) {
    if (choice !== 'full' && choice !== 'part') return '';
    if (!(total > 0)) return 'Enter the total first.';
    if (choice === 'part') {
        const a = parseFloat(String(partAmount || '').replace(/,/g, '')) || 0;
        if (!(a > 0)) return 'Enter the amount paid.';
        if (a >= total) return 'A part payment is less than the total — choose "Paid in full".';
    }
    return '';
}
let _expSuppliers = [];
function _expSupplierLabel(s) { return s.name + (s.branch ? ' · ' + s.branch : ''); }
// The supplier part of the purchase: one from the list by its id, else the typed name.
function _expSupplierBody(typed, suppliers) {
    const text = String(typed || '').trim();
    const hit = text && (suppliers || []).find(s => _expSupplierLabel(s).toLowerCase() === text.toLowerCase());
    return hit ? { supplier: '', supplier_id: hit.id } : { supplier: text.slice(0, 200) };
}
// The active suppliers for the Supplier box — Add and Edit Expense share one
// list (#expSupplierList). Buyers only: pur_suppliers refuses everyone else.
async function _expLoadSuppliers() {
    try {
        const { data, error } = await window.sbClient.rpc('pur_suppliers');
        if (error) throw error;
        _expSuppliers = (data || []).filter(s => s.active);
        const list = document.getElementById('expSupplierList');
        if (list) list.innerHTML = _expSuppliers.map(s => '<option value="' + _mvpEsc(_expSupplierLabel(s)) + '"></option>').join('');
    } catch (err) { _expSuppliers = []; console.warn('suppliers:', err); }
}
window.expTogglePaidNow = function () {
    const choice = document.getElementById('expPaidNow')?.value || 'none';
    const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? '' : 'none'; };
    show('expPaidAmountWrap', choice === 'part');
    const paying = choice === 'full' || choice === 'part';
    show('expPaidFromRow', paying);
    // "Whose money": only when the main owner chose a buyer's petty cash or own money.
    const src = document.getElementById('expPaidFrom')?.value;
    const people = document.getElementById('expPaidPerson');
    show('expPaidPersonRow', paying && (src === 'petty_cash' || src === 'own_money') && !!(people && people.options.length));
    const how = document.getElementById('expPaidHow');
    if (how && !how.dataset.touched) how.value = _expPayHowOf(document.getElementById('expPaymentMethod')?.value);
    // Add Expense's buttons and summary (js/add-expense-ui.js) — also after _expSetupPaidNow fills "Whose money".
    window.AddExpenseUI && window.AddExpenseUI.refresh();
};
let _expPaidNowSeq = 0;
// Each time Add Expense opens: shown only to accounts that may record payments, set back to "Not paid yet".
async function _expSetupPaidNow() {
    const wrap = document.getElementById('expPaidNowWrap');
    if (!wrap) return;
    const seq = ++_expPaidNowSeq;   // a later opening wins over this one's slow answers
    const can = !!window.currentCanBuy;
    wrap.style.display = can ? '' : 'none';
    const choice = document.getElementById('expPaidNow'); if (choice) choice.value = 'none';
    const part = document.getElementById('expPaidAmount'); if (part) part.value = '';
    const how = document.getElementById('expPaidHow'); if (how) delete how.dataset.touched;
    const from = document.getElementById('expPaidFrom');
    const people = document.getElementById('expPaidPerson'); if (people) people.innerHTML = '';
    // A staff buyer may pay from their own petty cash or own money (the server fills in who);
    // an owner account pays as the company — and the main owner may also enter a staff
    // buyer's petty cash or own money, choosing whose (as Record payment does; 0102).
    if (from) from.innerHTML = '<option value="company">Company (paid directly)</option>' + (window.currentUserRole === 'staff'
        ? '<option value="petty_cash">My petty cash</option><option value="own_money">My own money</option>' : '');
    const sup = document.getElementById('expSupplier'); if (sup) sup.value = '';
    window.expTogglePaidNow();
    if (!can) return;
    await _expLoadSuppliers();
    // The main owner: the staff buyers whose petty cash or own money may have paid
    // (the same list as Record payment). The server checks it again on save.
    if (window.currentUserRole === 'staff' || !window.currentStockMainOwner || !from || !people) return;
    try {
        const { data, error } = await window.sbClient.rpc('pur_cash_tracker');
        if (error) throw error;
        if (seq !== _expPaidNowSeq) return;
        const buyers = ((data && data.buyers) || []).filter(b => b.can_buy || Number(b.recorded) !== 0);
        if (!buyers.length) return;
        from.insertAdjacentHTML('beforeend', '<option value="petty_cash">Petty cash</option><option value="own_money">Own money</option>');
        people.innerHTML = buyers.map(b => '<option value="' + _mvpEsc(b.buyer_id) + '">' + _mvpEsc(b.name) + '</option>').join('');
        window.expTogglePaidNow();
    } catch (err) { console.warn('petty cash buyers:', err); }
}

// ════════════════════════════════════════════════════════════
// "PAID FROM" ON PAYROLL (0122): Labor paid from a staff buyer's petty cash
// A staff buyer may pick their own ("My petty cash"); the main owner picks
// whose. Everyone else sees nothing here — and an Edit by someone who cannot
// choose it shows a note and never sends pettyCashBy, so it cannot clear it.
// The server's triggers check it all again; the row still counts once in
// Labor and Spent — petty cash only says how it was paid.
// ════════════════════════════════════════════════════════════
let _paySetupSeq = {};
window.payTogglePettyCash = function (prefix) {
    const sel = document.getElementById(prefix + 'PaidFrom');
    const wrap = document.getElementById(prefix + 'PaidPersonRow');
    if (wrap) wrap.style.display = sel && sel.value === 'petty_cash' ? '' : 'none';
};
// Each time a payroll form opens. current: the row's pettyCashBy (Edit), else null.
async function _paySetupPettyCash(prefix, current) {
    const row = document.getElementById(prefix + 'PaidFromRow');
    const sel = document.getElementById(prefix + 'PaidFrom');
    const who = document.getElementById(prefix + 'PaidPerson');
    const note = document.getElementById(prefix + 'PettyNote');
    if (!row || !sel || !who || !sel.dataset) return;
    const seq = _paySetupSeq[prefix] = (_paySetupSeq[prefix] || 0) + 1;   // a later opening wins
    row.style.display = 'none'; delete sel.dataset.shown; delete sel.dataset.current; sel.innerHTML = ''; who.innerHTML = '';
    if (note) { note.style.display = 'none'; note.textContent = ''; }
    const P = window.DacsPettyCash;
    if (!P) return;
    const me = _expActor();
    const buyers = await P.loadBuyers();
    if (seq !== _paySetupSeq[prefix]) return;
    const opts = P.choices({ role: window.currentUserRole, mainOwner: !!window.currentStockMainOwner,
                             canBuy: !!window.currentCanBuy, buyers });
    const isMine = !!current && current === me && opts.some(o => o.value === 'mine');
    const canPick = !current || isMine || (opts.some(o => o.value === 'petty_cash') && buyers.some(b => b.buyer_id === current));
    if (!canPick) {
        if (note) { note.textContent = 'Paid from ' + P.tag(current) + ' — only the main owner can change this.'; note.style.display = ''; }
        return;
    }
    if (opts.length < 2) return;   // Company only: nothing to choose
    sel.innerHTML = opts.map(o => '<option value="' + o.value + '">' + _mvpEsc(o.label) + '</option>').join('');
    who.innerHTML = buyers.map(b => '<option value="' + _mvpEsc(b.buyer_id) + '">' + _mvpEsc(b.name) + '</option>').join('');
    sel.value = !current ? 'company' : isMine ? 'mine' : 'petty_cash';
    if (current && !isMine) who.value = current;
    sel.dataset.current = current || '';   // what the form opened with: an unchanged save sends nothing
    sel.dataset.shown = '1';
    row.style.display = '';
    window.payTogglePettyCash(prefix);
}
// What the save sends: shown (the choice was offered), whose petty cash, what to refuse first,
// and changed — pettyCashBy goes only when it differs from what the form opened with.
function _payPettyChoice(prefix, dayText) {
    const sel = document.getElementById(prefix + 'PaidFrom');
    if (!sel || !sel.dataset || sel.dataset.shown !== '1' || !window.DacsPettyCash) return { shown: false, holder: null, problem: '', changed: false };
    const choice = sel.value || 'company';
    const holder = window.DacsPettyCash.holderFor(choice, (document.getElementById(prefix + 'PaidPerson') || {}).value, _expActor());
    return { shown: true, holder, problem: window.DacsPettyCash.problem(choice, holder, dayText), changed: holder !== (sel.dataset.current || null) };
}

// ════════════════════════════════════════════════════════════
// PAYROLL FORM
// ════════════════════════════════════════════════════════════
// ── Lamsam (lump-sum) payroll ──────────────────────────────
// A lamsam entry is paid as a fixed total with NO daily rate. It is stored as
// dailyRate = 0 + a manually-entered total (no DB column needed — a real
// daily-rate entry always has a rate > 0, so dailyRate==0 marks a lamsam).
function _payIsLamsam()     { return ((document.querySelector('input[name="payMode"]:checked')     || {}).value) === 'lamsam'; }
function _editPayIsLamsam() { return ((document.querySelector('input[name="editPayMode"]:checked') || {}).value) === 'lamsam'; }
function _payRecIsLamsam(p) { return p && !parseFloat(p.dailyRate) && (parseFloat(p.totalSalary) || 0) > 0; }

// Sync the form UI to the selected mode. UI only — never recomputes the total
// (so opening an existing entry preserves its saved total, incl. split rows).
function _applyPayMode(isLamsam, ids) {
    const rateGroup = document.getElementById(ids.rateGroup);
    const rate      = document.getElementById(ids.rate);
    const tot       = document.getElementById(ids.total);
    const hint      = document.getElementById(ids.hint);
    if (rateGroup) rateGroup.style.display = isLamsam ? 'none' : '';
    if (rate)      { rate.required = !isLamsam; if (isLamsam) rate.value = ''; }
    if (tot)       tot.readOnly = !isLamsam;
    if (hint)      hint.textContent = isLamsam ? '' : '(auto-computed)';
}
function _recomputePayTotal(ids) {
    const tot = document.getElementById(ids.total);
    if (!tot) return;
    const d = parseFloat((document.getElementById(ids.days) || {}).value) || 0;
    const r = parseFloat(((document.getElementById(ids.rate) || {}).value || '').replace(/,/g, '')) || 0;
    tot.value = fmtBudgetVal(d * r);
}
window.payToggleMode = function () {
    const ids = { rateGroup: 'payRateGroup', rate: 'payDailyRate', total: 'payTotal', hint: 'payTotalHint', days: 'payDays' };
    const lam = _payIsLamsam();
    _applyPayMode(lam, ids);
    if (!lam) _recomputePayTotal(ids);          // user switched back to Daily Rate
    if (typeof _updatePaySplitPreview === 'function') _updatePaySplitPreview();
};
window.editPayToggleMode = function () {
    const ids = { rateGroup: 'editPayRateGroup', rate: 'editPayDailyRate', total: 'editPayTotal', hint: 'editPayTotalHint', days: 'editPayDays' };
    const lam = _editPayIsLamsam();
    _applyPayMode(lam, ids);
    if (!lam) _recomputePayTotal(ids);
};
// Add Payroll redesign — milestone segmented buttons drive the hidden #payMilestone input.
window.paySetMilestone = function (el, val) {
    const row = document.getElementById('payMilestoneRow');
    const inp = document.getElementById('payMilestone');
    if (!row) return;
    const wasOn = el.classList.contains('on');
    row.querySelectorAll('.apr-mile').forEach(b => b.classList.remove('on'));
    if (wasOn) { if (inp) inp.value = ''; }          // click the active one again → clear
    else { el.classList.add('on'); if (inp) inp.value = val; }
};
window.payResetMilestone = function () {
    const row = document.getElementById('payMilestoneRow');
    if (row) row.querySelectorAll('.apr-mile').forEach(b => b.classList.remove('on'));
    const inp = document.getElementById('payMilestone');
    if (inp) inp.value = '';
};
// Edit Payroll redesign — milestone segmented buttons → hidden #editPayMilestone.
window.editPaySetMilestone = function (el, val) {
    const row = document.getElementById('editPayMilestoneRow');
    const inp = document.getElementById('editPayMilestone');
    if (!row) return;
    const wasOn = el.classList.contains('on');
    row.querySelectorAll('.apr-mile').forEach(b => b.classList.remove('on'));
    if (wasOn) { if (inp) inp.value = ''; }
    else { el.classList.add('on'); if (inp) inp.value = val; }
};
// Set the milestone buttons + hidden value from a record (used when opening the edit modal).
window.editPayMileFromValue = function (val) {
    const row = document.getElementById('editPayMilestoneRow');
    const inp = document.getElementById('editPayMilestone');
    if (inp) inp.value = val || '';
    if (row) row.querySelectorAll('.apr-mile').forEach(b => b.classList.toggle('on', (b.getAttribute('data-mile') || '') === (val || '')));
};

function setupPayrollFormListeners() {
    const form = document.getElementById('addPayrollForm');
    if (!form) return;
    const days = document.getElementById('payDays');
    const rate = document.getElementById('payDailyRate');
    const tot  = document.getElementById('payTotal');
    const recalc = () => { if (_payIsLamsam()) { _updatePaySplitPreview(); return; } if (tot) { tot.value = fmtBudgetVal((parseFloat(days?.value) || 0) * (parseFloat((rate?.value||'').replace(/,/g,'')) || 0)); _updatePaySplitPreview(); } };
    days?.addEventListener('input', recalc);
    rate?.addEventListener('input', recalc);
    tot?.addEventListener('input', () => { if (_payIsLamsam()) _updatePaySplitPreview(); });
    form.addEventListener('submit', handleAddPayroll);

    // Wire up receipt image picker
    const receiptInput = document.getElementById('payReceipt');
    receiptInput?.addEventListener('change', (ev) => {
        const files = Array.from(ev.target.files);
        files.forEach(file => {
            if (file.size > 5 * 1024 * 1024) {
                showExpNotif(`"${file.name}" is over 5 MB and was skipped.`, 'error');
                return;
            }
            addPayReceiptPreviewItem(file);
        });
        ev.target.value = '';
    });
}

function addPayReceiptPreviewItem(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
        const dataURL = e.target.result;
        const index = _stagedPayReceipts.length;
        _stagedPayReceipts.push({ file, dataURL });

        const grid = document.getElementById('payReceiptGrid');
        if (!grid) return;
        grid.style.display = 'grid';

        const item = document.createElement('div');
        item.className = 'exp-receipt-thumb';
        item.dataset.index = index;
        item.innerHTML = `
            <img src="${dataURL}" alt="Receipt ${index + 1}">
            <button type="button" class="exp-receipt-remove" onclick="removePayReceiptPreview(${index})">✕</button>
            <span class="exp-receipt-num">${index + 1}</span>`;
        grid.appendChild(item);
    };
    reader.readAsDataURL(file);
}

function removePayReceiptPreview(index) {
    _stagedPayReceipts[index] = null;
    const grid = document.getElementById('payReceiptGrid');
    if (!grid) return;
    const item = grid.querySelector(`[data-index="${index}"]`);
    if (item) item.remove();
    const remaining = _stagedPayReceipts.filter(r => r !== null);
    if (!remaining.length) grid.style.display = 'none';
}

function clearPayReceiptPreview() {
    _stagedPayReceipts = [];
    const grid = document.getElementById('payReceiptGrid');
    if (grid) { grid.innerHTML = ''; grid.style.display = 'none'; }
    const input = document.getElementById('payReceipt');
    if (input) input.value = '';
}

// Rebuild the list of billing periods this folder can charge to. There is no
// longer a picker to render — the "Charge to billing period" checkboxes were
// removed from the Add Payroll modal, mirroring the same removal in the
// expenses modal — but handleAddPayroll still needs the periods and their
// remaining budget to auto-pick one, so the list is kept up to date on open.
function _refreshPayFundingSources() {
    const p   = expCurrentProject;
    const fid = p?.folderId || expCurrentFolder?.id;
    if (!p && !fid) { _expSources = []; return; }

    const folderMonths = expProjects.filter(m => m.folderId === fid && m.fundingType !== 'president' && (m.monthlyBudget || 0) > 0);
    // Re-use _expSources so the split logic works off the same shape the
    // expenses modal builds.
    _expSources = folderMonths.map(m => {
        const spent = expExpenses.filter(e => e.projectId === m.id).reduce((s, e) => s + (parseFloat(e.amount) || 0), 0)
                    + expPayroll.filter(pr => pr.projectId === m.id).reduce((s, pr) => s + (parseFloat(pr.totalSalary) || 0), 0);
        return { id: m.id, label: m.month + ' ' + m.year + ' · ' + _fundingLabel(m), remain: (m.monthlyBudget || 0) - spent, budget: m.monthlyBudget || 0 };
    });
    _updatePaySplitPreview();
}

// "Split" here now means the CONTRACT split only (one payment across several
// pakyaw contracts). The funding-source split preview went with the picker.
function _updatePaySplitPreview() {
    if (typeof _updatePayContractPreview === 'function') _updatePayContractPreview();
}

// Staff can't read billing budgets — every period reads ₱0 to them — so to
// them nothing is fundable and the payment falls back to the "active" period,
// which is just the latest month and can be the Cover period. For staff, pick
// the client-funded period of the payment's month, else the latest
// client-funded one. The owner's path is unchanged (it never reaches here
// while a period still has budget).
function _payStaffPeriodId() {
    const cur = expCurrentProject;
    if (window.currentUserRole !== 'staff' || !cur || !cur.folderId) return cur && cur.id;
    const periods = expProjects.filter(p => p.folderId === cur.folderId && p.fundingType !== 'president');
    if (!periods.length) return cur.id;
    const order = p => Number(p.year || 0) * 100 + _PAY_MONTH_NAMES.indexOf(p.month) * 1 + (Number(p.billingNumber) || 0) / 1000;
    const paid = (document.getElementById('payDate') || {}).value;   // 'YYYY-MM-DD' or ''
    if (paid) {
        const [y, m] = paid.split('-').map(Number);
        const sameMonth = periods.filter(p => Number(p.year) === y && _PAY_MONTH_NAMES.indexOf(p.month) === m - 1);
        if (sameMonth.length) return sameMonth.sort((a, b) => order(b) - order(a))[0].id;
    }
    return periods.sort((a, b) => order(b) - order(a))[0].id;
}

async function handleAddPayroll(e) {
    e.preventDefault();

    // Auto-pick the billing period this payment is charged to (the "Charge to
    // billing period" picker was removed). Preference mirrors what that picker
    // defaulted to, so behaviour is unchanged in the common case:
    //   1. the active period      → if it still has remaining budget
    //   2. the first fundable one → otherwise
    //   3. nothing fundable left  → the active period at remain: Infinity, so
    //      payroll never silently becomes a Cover Expense. This is what the old
    //      no-checkbox fallback did, and it is what keeps Additional Works
    //      (whose auto-period has no budget, so it is never a source) clean.
    if (!expCurrentProject) { showExpNotif('Select a project first.', 'error'); return; }
    const _fundable = (_expSources || []).filter(s => s.remain > 0);
    const _active   = _fundable.find(s => s.id === expCurrentProject.id);
    const checkedSources = [_active || _fundable[0] || { id: _payStaffPeriodId(), remain: Infinity, label: 'Current Period' }];

    const _payLamsam = _payIsLamsam();
    const d = parseFloat((document.getElementById('payDays') || {}).value) || 0;
    const r = _payLamsam ? 0 : (parseFloat(((document.getElementById('payDailyRate') || {}).value || '').replace(/,/g, '')) || 0);
    const totalSalary = _payLamsam
        ? (parseFloat((document.getElementById('payTotal').value || '').replace(/,/g, '')) || 0)
        : (d * r);
    if (totalSalary <= 0) { showExpNotif(_payLamsam ? 'Enter the lump-sum total amount.' : 'Enter days worked and daily rate.', 'error'); return; }
    const workerName  = document.getElementById('payWorkerName').value.trim();
    const role        = document.getElementById('payRole').value.trim();
    const paymentDate = document.getElementById('payDate').value;   // optional
    const paymentMethod = (document.getElementById('payMethod') || {}).value || null;
    const notes       = document.getElementById('payNotes').value.trim();
    // "Paid from" (0122): petty cash needs whose and a day — the server checks again.
    const _pc = _payPettyChoice('pay', paymentDate);
    if (_pc.problem) { showExpNotif(_pc.problem, 'error'); return; }
    const laborType   = (document.querySelector('input[name="payLaborType"]:checked') || {}).value || 'direct';
    // Statutory burden follows the worker class it was paid for (see payToggleContractForType).
    const liabilityFor = laborType === 'liability'
        ? ((document.querySelector('input[name="payLiabilityFor"]:checked') || {}).value || 'direct')
        : null;
    // Overhead / indirect pay — and an indirect worker's burden — can't be charged
    // against a pakyaw contract.
    const contractIds  = lcIsOverheadPay(laborType, liabilityFor) ? [] : lcCheckedContractIds();
    const payMilestone = contractIds.length ? ((document.getElementById('payMilestone') || {}).value || null) : null;

    // One payment, several contracts: split it pro-rata by what each still owes.
    // Each leg becomes its own payroll row, because the drawdown (lcPaid) sums
    // rows by contractId — a single row could only ever credit one contract.
    const contractAlloc = lcAllocateAcrossContracts(contractIds, totalSalary);
    // Pakyaw/capped contract: warn (but allow) if this draws a contract over its cap.
    if (contractAlloc.length && !lcConfirmOverCapMulti(contractAlloc)) return;

    // Priority split: lowest remaining first; overflow → Cover Expenses.
    // `remain` is decremented as each leg is charged, so two contract legs can't
    // both spend the same period's last peso.
    const sortedSources = [...checkedSources].sort((a, b) => a.remain - b.remain)
        .map(s => ({ id: s.id, remain: s.remain }));
    const fid = expCurrentProject?.folderId;
    const coverProj = fid ? expProjects.find(p => p.folderId === fid && p.fundingType === 'president') : null;
    const splits = [];
    const chargeToSources = (amount, contractId) => {
        let left = amount;
        for (const s of sortedSources) {
            if (left <= 0) break;
            const charge = s.remain > 0 ? Math.min(s.remain, left) : 0;
            if (charge > 0) { s.remain -= charge; left -= charge; splits.push({ projectId: s.id, amount: charge, coverExpense: false, contractId }); }
        }
        if (left > 0) {
            const coverId = coverProj?.id || expCurrentProject?.id || sortedSources[0]?.id;
            splits.push({ projectId: coverId, amount: left, coverExpense: true, contractId });
        }
    };
    if (contractAlloc.length) contractAlloc.forEach(a => chargeToSources(a.amount, a.contractId));
    else chargeToSources(totalSalary, null);

    try {
        showExpLoading('addPayrollBtn', true);
        const validReceipts = _stagedPayReceipts.filter(r => r !== null);
        const receiptImages = [];
        for (const item of validReceipts) receiptImages.push(await _uploadReceiptFile('payroll', item.file));

        if (!_paySubmissionId) _paySubmissionId = DacsReceipts.newId();
        const _splitStamp = String(Date.now());
        const rows = splits.map((sp, idx) => ({
            projectId: sp.projectId, userId: _uid(),
            workerName, role, laborType,
            ...(liabilityFor && { liabilityFor }),
            daysWorked: splits.length > 1 ? 0 : d, dailyRate: r,
            totalSalary: sp.amount,
            paymentDate, notes,
            ...(paymentMethod && { paymentMethod }),
            ...(_pc.holder && { pettyCashBy: _pc.holder }),
            receiptImages: idx === 0 ? receiptImages : [],
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            clientSubmissionId: _paySubmissionId,
            ...(sp.contractId && { contractId: sp.contractId }),
            ...(payMilestone && { payMilestone }),
            ...(sp.coverExpense && { coverExpense: true }),
            // Dates are optional, so a dateless split falls back to the save
            // timestamp — otherwise two dateless splits for the same worker
            // would share one splitGroup key.
            ...(splits.length > 1 && { splitGroup: (paymentDate || _splitStamp) + '_' + workerName, splitIndex: idx + 1, splitTotal: splits.length })
        }));
        const outcome = await _saveRowsOnce('payroll', rows, _paySubmissionId);
        _paySubmissionId = null;
        if (outcome === 'already') {
            showExpNotif('An earlier attempt of this payroll entry was already saved — check the list; changes made since were not applied.', 'success');
            refreshOvAllData();
            document.getElementById('addPayrollForm').reset();
            lcResetContractPicks();
            if (typeof payResetMilestone === 'function') payResetMilestone();
            if (typeof payToggleMode === 'function') payToggleMode();
            clearPayReceiptPreview();
            closeExpModal('addPayrollModal');
            return;
        }

        const msg = contractAlloc.length > 1
            ? `Split across ${contractAlloc.length} contracts (${splits.length} records) ✓`
            : (splits.length > 1 ? `Split into ${splits.length} records ✓` : 'Payroll entry added! ✓');
        showExpNotif(msg, 'success');
        refreshOvAllData();
        document.getElementById('addPayrollForm').reset();
        lcResetContractPicks();   // untick the contracts + clear hint/preview
        if (typeof payResetMilestone === 'function') payResetMilestone();
        if (typeof payToggleMode === 'function') payToggleMode(); // reset Daily/Lamsam UI to default
        clearPayReceiptPreview();
        closeExpModal('addPayrollModal');
    } catch (err) {
        showExpNotif('Error: ' + (window.DacsPettyCash && window.DacsPettyCash.errorText(err) || err.message), 'error');
    } finally {
        showExpLoading('addPayrollBtn', false);
    }
}

async function deletePayroll(id) {
    if (!await showDeleteConfirm('Delete this payroll entry?')) return;
    try { await db.collection('payroll').doc(id).delete(); showExpNotif('Deleted.', 'success'); refreshOvAllData(); }
    catch (err) { showExpNotif('Error: ' + err.message, 'error'); }
}

// ════════════════════════════════════════════════════════════
// CHARTS
// ════════════════════════════════════════════════════════════
function updateExpCharts() {
    renderCategoryPieChart();
    renderBudgetBarChart();
    renderReportsSummaryTable();
}

function renderCategoryPieChart() {
    const ctx = document.getElementById('expCategoryChart');
    if (!ctx) return;
    const cats = {};
    expCategories.forEach(c => { cats[c.name] = 0; });
    cats['Payroll'] = 0;
    expExpenses.forEach(e => {
        const k = e.category || 'Others';
        if (!(k in cats)) cats[k] = 0;
        cats[k] += (e.amount || 0);
    });
    cats['Payroll'] = expPayroll.reduce((s, p) => s + (p.totalSalary || 0), 0);
    const labels = Object.keys(cats).filter(k => cats[k] > 0);
    const data   = labels.map(k => cats[k]);
    const bgColors = labels.map(k => {
        if (k === 'Payroll') return '#f97316';
        const cat = expCategories.find(c => c.name === k);
        return cat ? cat.color + 'cc' : '#a78bfa';
    });
    if (expCharts.pie) expCharts.pie.destroy();
    expCharts.pie = new Chart(ctx, {
        type: 'doughnut',
        data: { labels, datasets: [{ data, backgroundColor: bgColors, borderWidth: 2, borderColor: '#fff' }] },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom', labels: { font: { size: 11 }, padding: 12 } },
                tooltip: { callbacks: { label: c => ` ₱${formatNum(c.parsed)} (${((c.parsed / c.chart.getDatasetMeta(0).total) * 100).toFixed(1)}%)` } }
            }
        }
    });
}

function renderBudgetBarChart() {
    const ctx = document.getElementById('expBudgetChart');
    if (!ctx || !expCurrentProject) return;
    const budget = expCurrentProject.monthlyBudget || 0;
    const spent  = expExpenses.reduce((s, e) => s + (e.amount || 0), 0)
                 + expPayroll.reduce((s, p) => s + (p.totalSalary || 0), 0);
    if (expCharts.bar) expCharts.bar.destroy();
    expCharts.bar = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Budget', 'Actual Spend'],
            datasets: [{ data: [budget, spent],
                backgroundColor: ['rgba(5,150,105,0.2)', spent > budget ? 'rgba(239,68,68,0.2)' : 'rgba(79,172,254,0.2)'],
                borderColor: ['#059669', spent > budget ? '#ef4444' : '#4facfe'],
                borderWidth: 2, borderRadius: 8
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, ticks: { callback: v => '₱' + formatNum(v), font: { size: 11 } }, grid: { color: 'rgba(0,0,0,0.05)' } },
                x: { grid: { display: false } }
            }
        }
    });
}

function renderReportsSummaryTable() {
    const tbody = document.getElementById('expSummaryTbody');
    if (!tbody) return;
    const cats = {};
    expCategories.forEach(c => { cats[c.name] = 0; });
    cats['Payroll'] = 0;
    expExpenses.forEach(e => {
        const k = e.category || 'Others';
        if (!(k in cats)) cats[k] = 0;
        cats[k] += (e.amount || 0);
    });
    cats['Payroll'] = expPayroll.reduce((s, p) => s + (p.totalSalary || 0), 0);
    const total = Object.values(cats).reduce((a, b) => a + b, 0);
    const colorMap = {};
    expCategories.forEach(c => { colorMap[c.name] = c.color; });
    colorMap['Payroll'] = '#f97316';
    const colors = colorMap;
    const rows = Object.entries(cats).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    if (!rows.length) { tbody.innerHTML = '<tr><td colspan="3" class="exp-empty-row">No data yet.</td></tr>'; return; }
    tbody.innerHTML = rows.map(([cat, amt]) => `
        <tr>
            <td><span style="display:inline-block;width:10px;height:10px;background:${colors[cat]};border-radius:2px;margin-right:6px;vertical-align:middle"></span>${cat}</td>
            <td>₱${formatNum(amt)}</td>
            <td>${total > 0 ? ((amt / total) * 100).toFixed(1) : 0}%</td>
        </tr>`).join('');
}

// ════════════════════════════════════════════════════════════
// PROJECT DETAIL MODAL
// ════════════════════════════════════════════════════════════
let _pm = null, _pmExp = [], _pmPay = [], _pmUnsubs = [], _pmCharts = {};

function openProjectModal(id) {
    _pm = expProjects.find(p => p.id === id);
    if (!_pm || !currentUser) return;

    _pmUnsubs.forEach(u => u()); _pmUnsubs = [];
    Object.values(_pmCharts).forEach(c => { try { c.destroy(); } catch(e){} }); _pmCharts = {};

    setText('pmTitle',  _pm.month + ' ' + _pm.year);
    setText('pmBudget', '₱' + formatNum(_pm.monthlyBudget));

    ['pmTotalExp','pmTotalPay','pmTotalSpent','pmRemaining'].forEach(i => setText(i, '₱0.00'));
    setText('pmUsedPct', '0%'); setText('pmRemPct', '100% remaining');
    const bar = document.getElementById('pmProgressBar');
    if (bar) { bar.style.width = '0%'; bar.style.background = '#059669'; }

    const et = document.getElementById('pmExpTbody');
    const pt = document.getElementById('pmPayTbody');
    if (et) et.innerHTML = '<tr><td colspan="6" class="exp-empty-row">Loading…</td></tr>';
    if (pt) pt.innerHTML = '<tr><td colspan="5" class="exp-empty-row">Loading…</td></tr>';

    openExpModal('projectDetailModal');

    const _pmFolderId   = _pm.folderId;
    const _pmMonthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    const _pmMonth      = _pm.month;
    const _pmYear       = Number(_pm.year);

    const _filterByPeriod = (items, dateField) => items.filter(item => {
        // Payroll dates are optional — a dateless row falls back to the period
        // of the project it was charged to (see _payInPeriod).
        if (dateField === 'paymentDate') return _payInPeriod(item, _pmMonth, _pmYear);
        const raw = item[dateField];
        if (!raw) return false;
        const d = new Date(raw);
        return _pmMonthNames[d.getMonth()] === _pmMonth && d.getFullYear() === _pmYear;
    });

    if (_pmFolderId) {
        // Query all folder expenses then filter by dateTime month/year
        const folderIds = expProjects.filter(p => p.folderId === _pmFolderId).map(p => p.id);
        const chunks = [];
        for (let i = 0; i < folderIds.length; i += 30) chunks.push(folderIds.slice(i, i + 30));

        let _allPmExp = [], _allPmPay = [];
        chunks.forEach(chunk => {
            _pmUnsubs.push(
                db.collection('expenses')
                  .where('projectId', 'in', chunk)
                  .where('userId', '==', _uid())
                  .onSnapshot(snap => {
                      const ids = new Set(chunk);
                      _allPmExp = _allPmExp.filter(e => !ids.has(e.projectId));
                      snap.docs.forEach(d => _allPmExp.push({ id: d.id, ...d.data() }));
                      _pmExp = _filterByPeriod(_allPmExp, 'dateTime')
                                  .sort((a, b) => new Date(b.dateTime||0) - new Date(a.dateTime||0));
                      _pmRenderStats(); _pmRenderExpTable(); _pmRenderCharts();
                  }, err => console.error('pm expenses:', err))
            );
            _pmUnsubs.push(
                db.collection('payroll')
                  .where('projectId', 'in', chunk)
                  .where('userId', '==', _uid())
                  .onSnapshot(snap => {
                      const ids = new Set(chunk);
                      _allPmPay = _allPmPay.filter(p => !ids.has(p.projectId));
                      snap.docs.forEach(d => _allPmPay.push({ id: d.id, ...d.data() }));
                      _pmPay = _filterByPeriod(_allPmPay, 'paymentDate')
                                  .sort((a, b) => new Date(b.paymentDate||0) - new Date(a.paymentDate||0));
                      _pmRenderStats(); _pmRenderPayTable(); _pmRenderCharts();
                  }, err => console.error('pm payroll:', err))
            );
        });
    } else {
        // Standalone project — keep original projectId-based query
        _pmUnsubs.push(
            db.collection('expenses')
              .where('projectId', '==', id)
              .where('userId', '==', _uid())
              .onSnapshot(snap => {
                  _pmExp = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                              .sort((a, b) => new Date(b.dateTime||0) - new Date(a.dateTime||0));
                  _pmRenderStats(); _pmRenderExpTable(); _pmRenderCharts();
              }, err => console.error('pm expenses:', err))
        );
        _pmUnsubs.push(
            db.collection('payroll')
              .where('projectId', '==', id)
              .where('userId', '==', _uid())
              .onSnapshot(snap => {
                  _pmPay = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                              .sort((a, b) => new Date(b.paymentDate||0) - new Date(a.paymentDate||0));
                  _pmRenderStats(); _pmRenderPayTable(); _pmRenderCharts();
              }, err => console.error('pm payroll:', err))
        );
    }
}

function closeProjectModal() {
    closeExpModal('projectDetailModal');
    _pmUnsubs.forEach(u => u()); _pmUnsubs = [];
    Object.values(_pmCharts).forEach(c => { try { c.destroy(); } catch(e){} }); _pmCharts = {};
}

function _pmRenderStats() {
    const budget = _pm?.monthlyBudget || 0;
    const exps   = _pmExp.reduce((s,e) => s+(e.amount||0), 0);
    const pay    = _pmPay.reduce((s,p) => s+(p.totalSalary||0), 0);
    const spent  = exps + pay;
    const remain = budget - spent;
    const pct    = budget > 0 ? (spent/budget)*100 : 0;
    setText('pmTotalExp',   '₱'+formatNum(exps));
    setText('pmTotalPay',   '₱'+formatNum(pay));
    setText('pmTotalSpent', '₱'+formatNum(spent));
    setText('pmRemaining',  '₱'+formatNum(remain));
    setText('pmUsedPct',    pct.toFixed(1)+'%');
    setText('pmRemPct',     (100-pct).toFixed(1)+'% remaining');
    const bar = document.getElementById('pmProgressBar');
    if (bar) {
        const w = Math.min(pct,100);
        bar.style.width = w+'%';
        bar.style.background = w>90?'#ef4444':w>70?'#f59e0b':'#059669';
    }
}

function _pmRenderExpTable() {
    const tbody = document.getElementById('pmExpTbody');
    if (!tbody) return;
    if (!_pmExp.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="exp-empty-row">No expenses yet.</td></tr>';
        return;
    }

    const groups = {};
    _pmExp.forEach(e => {
        const key = e.category || 'Uncategorized';
        if (!groups[key]) groups[key] = [];
        groups[key].push(e);
    });

    let html = '';
    Object.entries(groups).forEach(([category, items]) => {
        const cat = expCategories.find(c => c.name === category);
        const color = cat ? cat.color : '#9ca3af';
        const subtotal = items.reduce((s, e) => s + (e.amount || 0), 0);
        const r = parseInt((color.replace('#','')).substring(0,2),16);
        const g = parseInt((color.replace('#','')).substring(2,4),16);
        const b = parseInt((color.replace('#','')).substring(4,6),16);
        html += `
        <tr class="exp-group-header">
            <td colspan="6">
                <div class="exp-group-header-inner" style="--cat-color:${color};--cat-bg:rgba(${r},${g},${b},0.08);border-left-color:${color}">
                    <span class="exp-group-dot" style="background:${color}"></span>
                    <span class="exp-group-name" style="color:${color}">${category}</span>
                    <span class="exp-group-count">${items.length} item${items.length > 1 ? 's' : ''}</span>
                    <span class="exp-group-subtotal">₱${formatNum(subtotal)}</span>
                </div>
            </td>
        </tr>`;
        items.sort((a, b) => new Date(b.dateTime || 0) - new Date(a.dateTime || 0));
        items.forEach(e => {
            const srcProj = expProjects.find(p => p.id === e.projectId);
            const fundingBadge = e.coverExpense ? _fundingBadgeHTML(null, true) : (srcProj ? _fundingBadgeHTML(srcProj, false) : '');
            html += `
        <tr class="exp-group-row">
            <td>${formatDate(e.dateTime)}</td>
            <td><strong>${e.expenseName||'—'}</strong>${fundingBadge}</td>
            <td class="exp-notes-cell">${e.notes ? '<span class="exp-notes-text">'+e.notes+'</span>' : '<span class="exp-notes-empty">—</span>'}</td>
            <td>${e.quantity||1}</td>
            <td>₱${formatNum(e.amount)}</td>
            <td>${getReceiptThumbsHTML(e)}</td>
        </tr>`;
        });
    });

    const grandTotal = _pmExp.reduce((s, e) => s + (e.amount || 0), 0);
    html += `
        <tr class="exp-total-row">
            <td colspan="3"></td>
            <td class="exp-total-label">TOTAL</td>
            <td class="exp-total-value">₱${formatNum(grandTotal)}</td>
            <td></td>
        </tr>`;

    tbody.innerHTML = html;
}

function _pmRenderPayTable() {
    const tbody = document.getElementById('pmPayTbody');
    if (!tbody) return;
    if (!_pmPay.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="exp-empty-row">No payroll yet.</td></tr>';
        return;
    }

    const roleColors = ['#f97316','#3b82f6','#10b981','#8b5cf6','#ef4444','#f59e0b','#06b6d4','#ec4899'];
    const roleColorMap = {};
    let colorIdx = 0;

    const groups = {};
    _pmPay.forEach(p => {
        const key = p.role || 'Uncategorized';
        if (!groups[key]) groups[key] = [];
        groups[key].push(p);
    });

    let html = '';
    Object.entries(groups).forEach(([role, items]) => {
        if (!(role in roleColorMap)) roleColorMap[role] = roleColors[colorIdx++ % roleColors.length];
        const color = roleColorMap[role];
        const subtotal = items.reduce((s, p) => s + (p.totalSalary || 0), 0);
        const r = parseInt(color.replace('#','').substring(0,2),16);
        const g = parseInt(color.replace('#','').substring(2,4),16);
        const b = parseInt(color.replace('#','').substring(4,6),16);
        html += `
        <tr class="exp-group-header">
            <td colspan="7">
                <div class="exp-group-header-inner" style="--cat-color:${color};--cat-bg:rgba(${r},${g},${b},0.08);border-left-color:${color}">
                    <span class="exp-group-dot" style="background:${color}"></span>
                    <span class="exp-group-name" style="color:${color}">${role}</span>
                    <span class="exp-group-count">${items.length} item${items.length > 1 ? 's' : ''}</span>
                    <span class="exp-group-subtotal">₱${formatNum(subtotal)}</span>
                </div>
            </td>
        </tr>`;
        items.forEach(p => {
            html += `
        <tr class="exp-group-row">
            <td>${formatDate(p.paymentDate)}</td>
            <td><strong>${p.workerName||'—'}</strong></td>
            <td>${p.role||'—'}</td>
            <td class="exp-notes-cell">${p.notes ? '<span class="exp-notes-text">'+p.notes+'</span>' : '<span class="exp-notes-empty">—</span>'}</td>
            <td>${_payRecIsLamsam(p) ? ('Lump Sum' + ((p.daysWorked||0) ? ' · '+(p.daysWorked||0)+'d' : '')) : (p.daysWorked||0)+' days × ₱'+formatNum(p.dailyRate)}</td>
            <td>₱${formatNum(p.totalSalary)}</td>
            <td>${getReceiptThumbsHTML(p)}</td>
        </tr>`;
        });
    });

    const grandTotal = _pmPay.reduce((s, p) => s + (p.totalSalary || 0), 0);
    html += `
        <tr class="exp-total-row">
            <td colspan="5"></td>
            <td class="exp-total-label">TOTAL</td>
            <td class="exp-total-value">₱${formatNum(grandTotal)}</td>
        </tr>`;

    tbody.innerHTML = html;
}

function _pmRenderCharts() {
    const pieCtx = document.getElementById('pmCategoryChart');
    if (pieCtx) {
        const cats = {};
        expCategories.forEach(c => { cats[c.name] = 0; });
        cats['Payroll'] = 0;
        _pmExp.forEach(e => {
            const k = e.category||'Others';
            if (!(k in cats)) cats[k] = 0;
            cats[k] += (e.amount||0);
        });
        cats['Payroll'] = _pmPay.reduce((s,p) => s+(p.totalSalary||0), 0);
        const labels = Object.keys(cats).filter(k => cats[k]>0);
        const data   = labels.map(k => cats[k]);
        const bgColors = labels.map(k => {
            if (k==='Payroll') return '#f97316';
            const cat = expCategories.find(c => c.name===k);
            return cat ? cat.color+'cc' : '#a78bfa';
        });
        if (_pmCharts.pie) _pmCharts.pie.destroy();
        _pmCharts.pie = new Chart(pieCtx, {
            type: 'doughnut',
            data: { labels, datasets: [{ data, backgroundColor: bgColors, borderWidth:2, borderColor:'#fff' }] },
            options: { responsive:true, maintainAspectRatio:false,
                plugins: { legend:{position:'right',labels:{font:{size:11},padding:10}},
                    tooltip:{callbacks:{label:c=>` ₱${formatNum(c.parsed)} (${((c.parsed/c.chart.getDatasetMeta(0).total)*100).toFixed(1)}%)`}} }
            }
        });
    }
    const barCtx = document.getElementById('pmBudgetChart');
    if (barCtx && _pm) {
        const budget = _pm.monthlyBudget||0;
        const spent  = _pmExp.reduce((s,e)=>s+(e.amount||0),0)+_pmPay.reduce((s,p)=>s+(p.totalSalary||0),0);
        if (_pmCharts.bar) _pmCharts.bar.destroy();
        _pmCharts.bar = new Chart(barCtx, {
            type: 'bar',
            data: { labels:['Budget','Actual Spend'], datasets:[{ data:[budget,spent],
                backgroundColor:['rgba(5,150,105,0.15)',spent>budget?'rgba(239,68,68,0.15)':'rgba(79,172,254,0.15)'],
                borderColor:['#059669',spent>budget?'#ef4444':'#4facfe'], borderWidth:2, borderRadius:8 }]},
            options: { responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}},
                scales:{ y:{beginAtZero:true,ticks:{callback:v=>'₱'+formatNum(v),font:{size:10}},grid:{color:'rgba(0,0,0,0.05)'}}, x:{grid:{display:false}} }
            }
        });
    }
}

// ════════════════════════════════════════════════════════════
// RECEIPT / LIGHTBOX
// ════════════════════════════════════════════════════════════
function getReceiptThumbsHTML(e) {
    const images = e.receiptImages?.length
        ? e.receiptImages
        : (e.receiptURL ? [e.receiptURL] : []);
    if (!images.length) return '<span class="exp-no-receipt">—</span>';

    _receiptStore[e.id] = { images, name: e.expenseName || 'Expense' };

    const thumbsHTML = images.slice(0, 3).map((src, i) =>
        `<img src="${src}" class="exp-inline-thumb" onclick="openLightbox('${e.id}',${i})" alt="receipt">`
    ).join('');
    const more = images.length > 3
        ? `<span class="exp-thumb-more" onclick="openLightbox('${e.id}',0)">+${images.length - 3}</span>`
        : '';
    return `<div class="exp-thumb-row">${thumbsHTML}${more}</div>`;
}

const _receiptStore = {};
// Expose on window so the React portal (admin.html) can stage images for the
// shared lightbox — `const` does not auto-attach to window like a function decl does.
window._receiptStore = _receiptStore;

// ── Worker Receipt Summary Modal ──────────────────────────────
// Merge current-project payroll + global cache by id. Prefers a FULL copy over
// Project Control's photo-free one (`_lazy`, via lcSyncFromPortal) so the
// receipts don't vanish from the worker summary.
const _payFullCache = new Map();
function _mergePayrollPools() {
    const byId = new Map();
    for (const p of [...(expPayroll || []), ...(_ovAllPayroll || [])]) {
        const cur = byId.get(p.id);
        if (!cur || (cur._lazy && !p._lazy)) byId.set(p.id, p);
    }
    for (const [id, p] of byId) if (p._lazy && _payFullCache.has(id)) byId.set(id, _payFullCache.get(id));
    return [...byId.values()];
}
// Fetch the full rows for any photo-free entries that have receipts.
async function _fillLazyPayroll(entries) {
    return Promise.all(entries.map(async p => {
        if (!(p._lazy && p._lazy.receiptImages)) return p;
        try {
            const snap = await db.collection('payroll').doc(p.id).get();
            if (!snap.exists) return p;
            const full = { id: snap.id, ...snap.data() };
            _payFullCache.set(p.id, full);
            return full;
        } catch (err) { console.error('_fillLazyPayroll:', err); return p; }
    }));
}

async function openWorkerSummaryModal(workerName) {
    const pool = _mergePayrollPools();

    const entries = await _fillLazyPayroll(pool
        .filter(p => (p.workerName || '').toLowerCase() === (workerName || '').toLowerCase())
        .sort((a, b) => new Date(b.paymentDate || 0) - new Date(a.paymentDate || 0)));

    if (!entries.length) {
        showExpNotif('No payroll entries found for "' + workerName + '".', 'error');
        return;
    }

    const totalPaid     = entries.reduce((s, p) => s + (p.totalSalary || 0), 0);
    const totalDays     = entries.reduce((s, p) => s + (Number(p.daysWorked) || 0), 0);
    const totalReceipts = entries.reduce((s, p) => {
        const imgs = p.receiptImages?.length ? p.receiptImages : (p.receiptURL ? [p.receiptURL] : []);
        return s + imgs.length;
    }, 0);
    const role    = entries[0].role || '—';
    const fmtAmt  = n => '₱' + Number(n||0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    // Payment date is optional — no date (or a junk one) reads as '—', never "Invalid Date".
    const fmtDate = d => { if (!d) return '—'; const t = new Date(d); return isNaN(t) ? (d||'—') : t.toLocaleDateString('en-PH', { year:'numeric', month:'short', day:'numeric' }); };
    const esc     = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

    const _projs   = (typeof expProjects !== 'undefined' ? expProjects : []);
    const _folders = (typeof expFolders  !== 'undefined' ? expFolders  : []);

    const entriesHTML = entries.map((p, idx) => {
        const imgs     = p.receiptImages?.length ? p.receiptImages : (p.receiptURL ? [p.receiptURL] : []);
        const storeKey = 'wrs_' + p.id;
        _receiptStore[storeKey] = { images: imgs, name: `${p.workerName} — ${fmtDate(p.paymentDate)}` };

        // Resolve project/folder name
        const proj      = _projs.find(pr => pr.id === p.projectId) || null;
        const folder    = proj && proj.folderId ? _folders.find(f => f.id === proj.folderId) || null : null;
        const projLabel = folder ? esc(folder.name) : (proj ? esc((proj.month||'') + ' ' + (proj.year||'')) : '—');
        const periodLabel = proj ? esc((proj.month||'') + ' ' + (proj.year||'')) : '—';

        const thumbsHTML = imgs.length
            ? `<div class="wrs-receipt-row">${imgs.slice(0, 6).map((src, i) =>
                `<img src="${esc(src)}" class="wrs-receipt-thumb" onclick="openLightbox('${storeKey}',${i})" alt="receipt ${i+1}">`
              ).join('') + (imgs.length > 6 ? `<span class="wrs-more-badge" onclick="openLightbox('${storeKey}',0)">+${imgs.length - 6}</span>` : '')}</div>`
            : '<div class="wrs-no-receipt-row"><span class="wrs-no-receipt">No receipt attached</span></div>';

        const hasReceipt = imgs.length > 0;

        return `
        <div class="wrs-entry">
            <div class="wrs-entry-topbar">
                <div class="wrs-entry-num">#${entries.length - idx}</div>
                <div class="wrs-entry-project">
                    <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
                    ${projLabel}${folder ? `<span class="wrs-entry-period">${periodLabel}</span>` : ''}
                </div>
                <div class="wrs-entry-receipt-badge ${hasReceipt ? 'has-receipt' : 'no-receipt'}">
                    <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${hasReceipt ? '<polyline points="20 6 9 17 4 12"/>' : '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'}</svg>
                    ${hasReceipt ? imgs.length + ' receipt' + (imgs.length > 1 ? 's' : '') : 'No receipt'}
                </div>
                <button class="wrs-inv-btn" title="Print Invoice" onclick="printSinglePayrollInvoice('${p.id}')">
                    <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                    Invoice
                </button>
            </div>
            <div class="wrs-entry-body">
                <div class="wrs-entry-info-row">
                    <div class="wrs-entry-info-cell">
                        <span class="wrs-info-label">Payment Date</span>
                        <span class="wrs-info-value">${fmtDate(p.paymentDate)}</span>
                    </div>
                    <div class="wrs-entry-info-cell">
                        <span class="wrs-info-label">Role</span>
                        <span class="wrs-info-value">${esc(p.role||'—')}</span>
                    </div>
                    <div class="wrs-entry-info-cell">
                        <span class="wrs-info-label">Days Worked</span>
                        <span class="wrs-info-value">${p.daysWorked||0} days</span>
                    </div>
                    <div class="wrs-entry-info-cell">
                        <span class="wrs-info-label">Daily Rate</span>
                        <span class="wrs-info-value">${_payRecIsLamsam(p) ? 'Lump Sum' : fmtAmt(p.dailyRate)}</span>
                    </div>
                    <div class="wrs-entry-info-cell">
                        <span class="wrs-info-label">Paid Via</span>
                        <span class="wrs-info-value">${esc(payMethodLabel(p.paymentMethod))}</span>
                    </div>
                </div>
                ${p.notes ? `<div class="wrs-entry-notes-row"><svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>${esc(p.notes)}</div>` : ''}
                <div class="wrs-entry-total-row">
                    <span class="wrs-entry-total-formula">${_payRecIsLamsam(p) ? ('Lump Sum' + ((p.daysWorked||0) ? ' · '+(p.daysWorked||0)+' days' : '')) : (p.daysWorked||0)+' days × '+fmtAmt(p.dailyRate)+'/day'}</span>
                    <span class="wrs-entry-total-amt">${fmtAmt(p.totalSalary)}</span>
                </div>
            </div>
            ${thumbsHTML}
        </div>`;
    }).join('');

    document.getElementById('wrsWorkerName').textContent   = workerName;
    document.getElementById('wrsRole').textContent         = role;
    document.getElementById('wrsEntryCount').textContent   = entries.length + (entries.length === 1 ? ' entry' : ' entries');
    document.getElementById('wrsTotalDays').textContent    = totalDays + ' days';
    document.getElementById('wrsReceiptCount').textContent = totalReceipts + (totalReceipts === 1 ? ' receipt' : ' receipts');
    document.getElementById('wrsTotalPaid').textContent    = fmtAmt(totalPaid);
    document.getElementById('wrsEntriesList').innerHTML    = entriesHTML;
    document.getElementById('workerSummaryModal').dataset.worker = workerName;

    openExpModal('workerSummaryModal');
    if (window.lucide) lucide.createIcons();
}
window.openWorkerSummaryModal = openWorkerSummaryModal;

function printWorkerReceiptSummary(workerName) {
    // window.open stays synchronous at the top (pop-up blockers); signing happens after.
    // The summary modal already fetched any photo-free rows into _payFullCache.
    const allPay = _mergePayrollPools();

    const entries = allPay
        .filter(p => (p.workerName || '').toLowerCase() === (workerName || '').toLowerCase())
        .sort((a, b) => new Date(a.paymentDate || 0) - new Date(b.paymentDate || 0));

    if (!entries.length) return;

    const w = window.open('', '_blank', 'width=820,height=1050');
    if (!w) { alert('Please allow pop-ups to print.'); return; }
    w.document.write('<p style="font:14px Arial,sans-serif;padding:24px;color:#555">Preparing receipts…</p>');
    let html;
    try {

    const totalPaid   = entries.reduce((s, p) => s + (p.totalSalary || 0), 0);
    const totalDays   = entries.reduce((s, p) => s + (Number(p.daysWorked) || 0), 0);
    const fmtAmt      = n => '&#8369;&nbsp;' + Number(n||0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    // Payment date is optional — no date (or a junk one) reads as '—', never "Invalid Date".
    const fmtDate     = d => { if (!d) return '—'; const t = new Date(d); return isNaN(t) ? (d||'—') : t.toLocaleDateString('en-PH', { year:'numeric', month:'long', day:'numeric' }); };
    const fmtDateSh   = d => { if (!d) return '—'; const t = new Date(d); return isNaN(t) ? (d||'—') : t.toLocaleDateString('en-PH', { year:'numeric', month:'short', day:'numeric' }); };
    const esc         = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

    const _projs   = (typeof expProjects !== 'undefined' ? expProjects : []);
    const _folders = (typeof expFolders  !== 'undefined' ? expFolders  : []);
    const bizName  = (typeof _defaults !== 'undefined' && _defaults && _defaults.businessName) ? _defaults.businessName : "DAC's Building Design Services";
    const bizAddr  = (typeof _defaults !== 'undefined' && _defaults && _defaults.businessAddress) ? _defaults.businessAddress : '';
    const bizTin   = (typeof _defaults !== 'undefined' && _defaults && _defaults.businessTin) ? _defaults.businessTin : '';
    const today    = new Date().toLocaleDateString('en-PH',{year:'numeric',month:'long',day:'numeric'});
    const docRef   = window.dacsStatementRef('PS', workerName);

    // Project / period label for one payroll row.
    const _projLabel = (p) => {
        const proj   = _projs.find(pr => pr.id === p.projectId) || null;
        const folder = proj && proj.folderId ? _folders.find(f => f.id === proj.folderId) || null : null;
        if (!proj)   return '—';
        const period = ((proj.month || '') + ' ' + (proj.year || '')).trim();
        return folder ? esc(folder.name) + (period ? ' — ' + esc(period) : '') : esc(period || '—');
    };

    // ── All payments, one row each, with a ruled TOTAL row ──
    const summaryTableHTML = `
        <table class="ws-tbl">
            <thead>
                <tr>
                    <th style="width:28px;">#</th>
                    <th style="width:92px;">Petsa</th>
                    <th>Proyekto / Panahon</th>
                    <th style="width:124px;">Bayad sa / Paid via</th>
                    <th style="width:116px;" class="ws-r">Halaga</th>
                </tr>
            </thead>
            <tbody>
                ${entries.map((p, i) => `<tr>
                        <td class="ws-muted">${i+1}</td>
                        <td>${fmtDateSh(p.paymentDate)}</td>
                        <td>${_projLabel(p)}</td>
                        <td>${esc(window.dacsPayMethodLabel(p.paymentMethod))}</td>
                        <td class="ws-amt">${fmtAmt(p.totalSalary)}</td>
                    </tr>`).join('')}
                <tr class="ws-tbl-total">
                    <td colspan="3">Kabuuan / Total</td>
                    <td></td>
                    <td class="ws-r">${fmtAmt(totalPaid)}</td>
                </tr>
            </tbody>
        </table>`;

    // ── Three figures under the table ──
    const avgPay   = entries.length ? totalPaid / entries.length : 0;
    const projCount = new Set(entries.map(p => {
        const pr = _projs.find(x => x.id === p.projectId);
        return (pr && pr.folderId) || p.projectId;
    }).filter(Boolean)).size;
    const lastDated = [...entries].reverse().find(p => p.paymentDate);
    const statsHTML = `
        <div class="ws-stats">
            <div class="ws-stat"><div class="l">Average bawat bayad</div><div class="v">${fmtAmt(avgPay)}</div></div>
            <div class="ws-stat"><div class="l">Bilang ng proyekto</div><div class="v">${projCount}</div></div>
            <div class="ws-stat"><div class="l">Huling bayad</div><div class="v">${lastDated ? fmtDateSh(lastDated.paymentDate) : '—'}</div></div>
        </div>`;

    // ── Receipt appendix — the images are the proof the summary rests on, so
    // they stay even though the design sheet shows only the ledger. ──
    const withReceipts = entries.filter(p => (p.receiptImages && p.receiptImages.length) || p.receiptURL);
    const receiptsHTML = entries.map((p, idx) => {
        const imgs = p.receiptImages?.length ? p.receiptImages : (p.receiptURL ? [p.receiptURL] : []);
        return `
        <div class="ws-rcpt-card">
            <div class="ws-rcpt-hd">
                <span class="ws-rcpt-no">Entry ${idx+1} · ${fmtAmt(p.totalSalary)}</span>
                <span class="ws-rcpt-meta">${_projLabel(p)} · ${fmtDate(p.paymentDate)}</span>
            </div>
            ${imgs.length
                ? `<div class="ws-rcpt-imgs">${imgs.map(src => `<img src="${esc(src)}" alt="resibo">`).join('')}</div>`
                : '<div class="ws-rcpt-none">Walang nakalakip na resibo / No receipt attached</div>'}
        </div>`;
    }).join('');

    html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>Payroll Summary — ${esc(workerName)}</title>
<style>${window.dacsStatementCSS()}</style>
</head><body>
<div class="page">
${window.dacsStatementHead({
    title: 'Payroll<br>Summary',
    kicker: 'Buong Talaan ng Manggagawa',
    bizName, bizAddr, bizTin,
    meta: [{ k: 'Reference', v: docRef }, { k: 'Naprint / Printed', v: today }]
})}
  <div class="ws-band" style="grid-template-columns:2fr 1fr 1.2fr;">
    <div>
      <div class="ws-lbl">Manggagawa</div>
      <div class="ws-band-v">${esc(workerName)}</div>
      <div class="ws-band-s">${esc(entries[0].role || 'Payroll')} · ${totalDays} araw</div>
    </div>
    <div>
      <div class="ws-lbl">Mga Entry</div>
      <div class="ws-band-v sm">${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}</div>
    </div>
    <div>
      <div class="ws-lbl">Kabuuang Bayad</div>
      <div class="ws-band-v sm">${fmtAmt(totalPaid)}</div>
    </div>
  </div>
  <div class="ws-body">
    <div class="ws-lbl ws-sec">Lahat ng bayad / All payments</div>
    ${summaryTableHTML}
    ${statsHTML}
    <div class="ws-panel" style="grid-template-columns:1fr 1fr;">
      <div>
        <div class="ws-lbl">Paraan ng Bayad / Paid via</div>
        ${window.dacsPayMethodSplit(entries, fmtAmt) || '<div class="ws-modes">Hindi nakatala / Not recorded</div>'}
      </div>
      <div>
        <div class="ws-lbl">Patunay / Proof</div>
        <div class="ws-kv">
          <span class="k">May resibo</span><span class="v">${withReceipts.length} / ${entries.length}</span>
          <span class="k">Kabuuang araw</span><span class="v">${totalDays}</span>
        </div>
      </div>
    </div>
    <div class="ws-lbl ws-sec" style="margin-top:26px;">Mga Resibo / Receipts</div>
    ${receiptsHTML}
  </div>
${window.dacsStatementSigns([
    { label: 'Inihanda ni / Prepared by' },
    { label: 'Nagsuri / Checked by' },
    { label: 'Inaprubahan ni / Approved by' }
])}
${window.dacsStatementFoot([bizName, bizAddr].filter(Boolean).join(' · '), docRef + ' · Naprint ' + today)}
</div>
${window.dacsStatementPrintScript()}
</body></html>`;
    } catch (err) {
        try { w.close(); } catch (_) {}
        showExpNotif('Couldn’t prepare the print: ' + (err.message || err), 'error');
        return;
    }

    // A separate window doesn't run supabase-config §11b — sign the stored
    // photo links first, then write the page (its print script waits for load).
    DacsReceipts.signHtml(html).catch(() => html).then((signed) => {
        w.document.open();
        w.document.write(signed);
        w.document.close();
    });
}
window.printWorkerReceiptSummary = printWorkerReceiptSummary;

let _lbImages = [], _lbCurrent = 0, _lbTitle = '';
let _lbZoom = 1, _lbDragging = false, _lbTranslate = { x: 0, y: 0 };

function openLightbox(expenseId, startIndex = 0) {
    const data = _receiptStore[expenseId];
    if (!data) return;
    _lbImages  = data.images;
    _lbCurrent = startIndex;
    _lbTitle   = data.name;

    const lb = document.getElementById('receiptLightbox');
    if (!lb) return;
    document.getElementById('lbTitle').textContent = `📎 ${_lbTitle}`;
    _lbRender();
    lb.classList.add('active');
    document.body.style.overflow = 'hidden';
    setTimeout(_lbSetupZoom, 60);
}

function _lbRender() {
    const img     = document.getElementById('lbMainImg');
    const counter = document.getElementById('lbCounter');
    const thumbs  = document.getElementById('lbThumbs');
    if (img) { img.src = _lbImages[_lbCurrent]; _lbResetZoom(false); }
    if (counter) counter.textContent = `${_lbCurrent + 1} / ${_lbImages.length}`;
    if (thumbs) {
        // Built as elements, never as HTML: a stored URL holding a quote would
        // otherwise break out of src="" and add its own attributes (onerror=…).
        thumbs.textContent = '';
        _lbImages.forEach((src, i) => {
            const t = document.createElement('img');
            t.src = String(src == null ? '' : src);
            t.className = 'lb-thumb' + (i === _lbCurrent ? ' active' : '');
            t.alt = 'receipt ' + (i + 1);
            t.addEventListener('click', () => lbGoto(i));
            thumbs.appendChild(t);
        });
        thumbs.style.display = _lbImages.length > 1 ? 'flex' : 'none';
    }
    const prev = document.getElementById('lbPrev');
    const next = document.getElementById('lbNext');
    if (prev) prev.style.display = _lbImages.length > 1 ? 'flex' : 'none';
    if (next) next.style.display = _lbImages.length > 1 ? 'flex' : 'none';
    _lbUpdateZoomUI();
}

function _lbClampTranslate() {
    const img  = document.getElementById('lbMainImg');
    const wrap = document.getElementById('lbImgWrap');
    if (!img || !wrap || _lbZoom <= 1) { _lbTranslate = { x: 0, y: 0 }; return; }
    const iw = img.offsetWidth  * _lbZoom;
    const ih = img.offsetHeight * _lbZoom;
    const ww = wrap.offsetWidth;
    const wh = wrap.offsetHeight;
    const maxX = Math.max(0, (iw - ww) / 2);
    const maxY = Math.max(0, (ih - wh) / 2);
    _lbTranslate.x = Math.min(maxX, Math.max(-maxX, _lbTranslate.x));
    _lbTranslate.y = Math.min(maxY, Math.max(-maxY, _lbTranslate.y));
}

function _lbApplyTransform() {
    const img = document.getElementById('lbMainImg');
    if (!img) return;
    _lbClampTranslate();
    img.style.transform = `scale(${_lbZoom}) translate(${_lbTranslate.x / _lbZoom}px, ${_lbTranslate.y / _lbZoom}px)`;
    img.style.cursor = _lbZoom > 1 ? (_lbDragging ? 'grabbing' : 'grab') : 'zoom-in';
}

function _lbResetZoom(apply = true) {
    _lbZoom = 1;
    _lbTranslate = { x: 0, y: 0 };
    if (apply) { _lbApplyTransform(); _lbUpdateZoomUI(); }
}

function _lbUpdateZoomUI() {
    const btn  = document.getElementById('lbZoomBtn');
    const pct  = document.getElementById('lbZoomPct');
    if (btn) btn.textContent = _lbZoom > 1 ? '↩ Reset' : '🔍';
    if (pct) {
        pct.textContent = _lbZoom > 1 ? `${Math.round(_lbZoom * 100)}%` : '';
        pct.style.display = _lbZoom > 1 ? 'inline' : 'none';
    }
}

function lbZoomIn()  { _lbZoom = Math.min(5, _lbZoom + 0.5); _lbApplyTransform(); _lbUpdateZoomUI(); }
function lbZoomOut() {
    _lbZoom = Math.max(1, _lbZoom - 0.5);
    if (_lbZoom === 1) _lbTranslate = { x: 0, y: 0 };
    _lbApplyTransform(); _lbUpdateZoomUI();
}
function lbZoomToggle() { _lbZoom > 1 ? _lbResetZoom() : lbZoomIn(); }

function _lbSetupZoom() {
    const img  = document.getElementById('lbMainImg');
    const wrap = document.getElementById('lbImgWrap');
    if (!img || !wrap || wrap._zoomReady) return;
    wrap._zoomReady = true;

    img.addEventListener('click', () => {
        if (_lbDragging) return;
        _lbZoom > 1 ? _lbResetZoom() : (() => { _lbZoom = 2.5; _lbApplyTransform(); _lbUpdateZoomUI(); })();
    });

    wrap.addEventListener('wheel', (e) => {
        e.preventDefault();
        _lbZoom = Math.min(5, Math.max(1, _lbZoom + (e.deltaY < 0 ? 0.3 : -0.3)));
        if (_lbZoom === 1) _lbTranslate = { x: 0, y: 0 };
        _lbApplyTransform(); _lbUpdateZoomUI();
    }, { passive: false });

    img.addEventListener('mousedown', (e) => {
        if (_lbZoom <= 1) return;
        e.preventDefault();
        const ox = e.clientX - _lbTranslate.x;
        const oy = e.clientY - _lbTranslate.y;
        _lbDragging = false;
        img.style.cursor = 'grabbing';
        const onMove = (e) => {
            _lbDragging = true;
            _lbTranslate.x = e.clientX - ox;
            _lbTranslate.y = e.clientY - oy;
            _lbApplyTransform();
        };
        const onUp = () => {
            img.style.cursor = 'grab';
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            setTimeout(() => { _lbDragging = false; }, 50);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    });

    let _touches = [];
    let _initDist = 0, _initZoom = 1;
    wrap.addEventListener('touchstart', (e) => {
        _touches = Array.from(e.touches);
        if (_touches.length === 2) {
            _initDist = Math.hypot(_touches[1].clientX - _touches[0].clientX, _touches[1].clientY - _touches[0].clientY);
            _initZoom = _lbZoom;
        }
    }, { passive: true });
    wrap.addEventListener('touchmove', (e) => {
        if (e.touches.length === 2) {
            e.preventDefault();
            const dist = Math.hypot(e.touches[1].clientX - e.touches[0].clientX, e.touches[1].clientY - e.touches[0].clientY);
            _lbZoom = Math.min(5, Math.max(1, _initZoom * (dist / _initDist)));
            if (_lbZoom === 1) _lbTranslate = { x: 0, y: 0 };
            _lbApplyTransform(); _lbUpdateZoomUI();
        }
    }, { passive: false });
}

function lbGoto(i) { _lbCurrent = i; _lbRender(); }
function lbPrev()  { _lbCurrent = (_lbCurrent - 1 + _lbImages.length) % _lbImages.length; _lbRender(); }
function lbNext()  { _lbCurrent = (_lbCurrent + 1) % _lbImages.length; _lbRender(); }

function closeLightbox() {
    const lb = document.getElementById('receiptLightbox');
    if (lb) lb.classList.remove('active');
    document.body.style.overflow = '';
    _lbResetZoom();
    const wrap = document.getElementById('lbImgWrap');
    if (wrap) wrap._zoomReady = false;
}

function viewReceipt(expenseId) {
    if (!_receiptStore[expenseId]) {
        const expense = expExpenses.find(e => e.id === expenseId)
                     || _pmExp.find(e => e.id === expenseId);
        if (!expense) return;
        const images = expense.receiptImages?.length
            ? expense.receiptImages
            : (expense.receiptURL ? [expense.receiptURL] : []);
        _receiptStore[expenseId] = { images, name: expense.expenseName || 'Expense' };
    }
    openLightbox(expenseId, 0);
}

// ════════════════════════════════════════════════════════════
// EDIT EXPENSE
// ════════════════════════════════════════════════════════════
let _editingExpenseId = null;
let _editExpSeq = 0;   // a later opening wins over an earlier one's slow payment read

// Edit Expense → "Payment (read only)": how a purchase-made row was paid, from
// pur_purchase_payments (the same read as Purchasing's Payments card). Owner
// accounts only, like the Unpaid / Paid tags. Words only: nothing here records,
// changes or totals a payment, and a payment never changes Spent.
async function _editExpLoadPayment(purchaseId, seq) {
    const box = document.getElementById('editExpPayBox');
    if (!box) return;
    let data;
    try {
        const res = await window.sbClient.rpc('pur_purchase_payments', { p_purchase: purchaseId });
        if (res.error) throw res.error;
        data = res.data || {};
    } catch (err) {
        if (seq !== _editExpSeq) return;
        console.warn('edit expense payment:', err);
        box.innerHTML = '<div class="eer-pay-detail">Couldn’t load the payment. Open this purchase in Requests → Purchasing to see it.</div>';
        return;
    }
    if (seq !== _editExpSeq) return;
    const PA = window.PurchasingAdmin || {};
    const esc = _mvpEsc;
    const pay = data.pay || {};
    const label = PA.payLabel ? PA.payLabel(pay) : null;
    const tone = { paid: 'ok', partial: 'part', unpaid: 'bad', overpaid: 'bad', void_paid: 'bad' }[pay.state] || '';
    const day = s => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
        return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    };
    const source = p => {
        const name = p.person_name || '';
        if (p.source === 'company') return 'Company (paid directly)' + (name ? ', handed over by ' + name : '');
        const base = (PA.PAY_SOURCE && PA.PAY_SOURCE[p.source]) || p.source || '';
        const review = p.source === 'own_money' && !p.authorized
            ? (p.accepted_at ? ' (accepted by the owner)' : p.rejected_at ? ' (rejected by the owner — not owed)' : ' (owner review)') : '';
        return base + (name ? ' — ' + name : '') + review;
    };
    const live = (data.payments || []).filter(p => !p.voided_at);
    const purchase = _editingPurchase && _editingPurchase.purchase;
    const canPayNow = ['unpaid', 'partial', 'not_tracked'].includes(pay.state) && !!purchase && purchase.id === purchaseId;
    // Already paid (or overpaid): "Paid now?" still shows, locked on "Paid in full".
    const paidLocked = ['paid', 'overpaid'].includes(pay.state) && !!purchase && purchase.id === purchaseId;
    box.innerHTML =
        '<div class="eer-pay-state"><span class="eer-pay-pill ' + tone + '">' + esc(label ? label.text : (pay.state || 'Unknown')) + '</span>' +
            (label && label.detail ? '<span class="eer-pay-detail">' + esc(label.detail) + '</span>' : '') + '</div>' +
        (live.length ? '<ul class="eer-pay-list">' + live.map(p =>
            '<li>₱' + esc(formatNum(p.amount)) + ' · ' + esc(p.source === 'credit' ? 'Credit' : ((PA.PAY_METHOD && PA.PAY_METHOD[p.method]) || p.method || '')) +
            ' · ' + esc(source(p)) + '<small>Paid on ' + esc(day(p.paid_on)) + '</small></li>').join('') + '</ul>' : '') +
        '<div class="eer-pay-hint">' + (canPayNow ? 'To change or void a payment' : 'To record or change a payment') +
            ', open this purchase in Requests → Purchasing.</div>';
    _editPayPaid = Number(pay.paid) || 0;
    _editExpSetupPaidNow(canPayNow || paidLocked, pay.state, data, seq, paidLocked);
}

// ── "Paid now?" on Edit Expense (owner, 27 Nov 2026) ─────────────────────
// The same choice as Add, for owner accounts on a purchase-made row that still
// has something to pay. A correction never carries a payment (pur_header_ok:
// BAD_PAY), so Save changes corrects the purchase first, then records the payment
// with pur_pay — Purchasing's own Record payment. Only the person's choice
// records one ("Paid with" alone never does), and a payment never changes Spent.
let _editPayPaid  = 0;      // already paid on this purchase (pur_pay_state.paid)
let _editPayOpId  = null;   // pur_pay operation id, kept until the server answers
function _expLocalToday() {
    const n = new Date();   // local parts — toISOString() rolls back a day in UTC+8
    return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
}
window.editExpTogglePaidNow = function () {
    const sel = document.getElementById('editExpPaidNow');
    const locked = !!(sel && sel.disabled);   // already paid: nothing to fill in
    const choice = locked ? 'none' : (sel?.value || 'none');
    const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? '' : 'none'; };
    show('editExpPaidAmountWrap', choice === 'part');
    const paying = choice === 'full' || choice === 'part';
    show('editExpPaidFromRow', paying);
    show('editExpPaidOnRow', paying);
    // "Whose money": only when the main owner chose a buyer's petty cash or own money.
    const src = document.getElementById('editExpPaidFrom')?.value;
    const people = document.getElementById('editExpPaidPerson');
    show('editExpPaidPersonWrap', paying && (src === 'petty_cash' || src === 'own_money') && !!(people && people.options.length));
    const how = document.getElementById('editExpPaidHow');
    if (how && !how.dataset.touched) how.value = _expPayHowOf(document.getElementById('editExpPaymentMethod')?.value);
    // Edit Expense's buttons and summary (js/add-expense-ui.js) — also after the payment is read.
    window.AddExpenseUI && window.AddExpenseUI.refresh();
};
// Every opening: hidden and back to "Not paid yet" until the payment is read.
function _editExpResetPaidNow() {
    _editPayPaid = 0;
    _editPayOpId = null;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    const sel = document.getElementById('editExpPaidNow'); if (sel) sel.disabled = false;
    set('editExpPaidNow', 'none');
    set('editExpPaidAmount', '');
    set('editExpPaidOn', _expLocalToday());
    const on = document.getElementById('editExpPaidOn'); if (on) on.max = _expLocalToday();
    const how = document.getElementById('editExpPaidHow'); if (how) delete how.dataset.touched;
    const wrap = document.getElementById('editExpPaidNowWrap'); if (wrap) wrap.style.display = 'none';
    const hint = document.getElementById('editExpReasonPayHint'); if (hint) hint.style.display = 'none';
    window.editExpTogglePaidNow();
}
async function _editExpSetupPaidNow(show, state, data, seq, locked) {
    const wrap = document.getElementById('editExpPaidNowWrap');
    if (!wrap) return;
    wrap.style.display = show ? '' : 'none';
    const hint = document.getElementById('editExpReasonPayHint'); if (hint) hint.style.display = show && !locked ? '' : 'none';
    const payHint = document.getElementById('editExpPaidNowHint'); if (payHint) payHint.style.display = locked ? 'none' : '';
    const lockNote = document.getElementById('editExpPaidLockedNote'); if (lockNote) lockNote.style.display = locked ? '' : 'none';
    const full = document.querySelector('#editExpPaidNow option[value="full"]');
    if (full) full.textContent = state === 'partial' ? 'Paid the rest' : 'Paid in full';
    const sel = document.getElementById('editExpPaidNow');
    if (sel) { sel.value = locked ? 'full' : 'none'; sel.disabled = !!locked; }
    window.editExpTogglePaidNow();
    if (!show || locked) return;
    const from = document.getElementById('editExpPaidFrom');
    const people = document.getElementById('editExpPaidPerson');
    if (from) from.innerHTML = '<option value="company">Company (paid directly)</option>';
    if (people) people.innerHTML = '';
    window.editExpTogglePaidNow();
    // The main owner may also enter a staff buyer's petty cash or own money, choosing
    // whose (the same list as Record payment; 0102). The server checks it again.
    if (!(data && data.me && data.me.main_owner) || !from || !people) return;
    try {
        const { data: cash, error } = await window.sbClient.rpc('pur_cash_tracker');
        if (error) throw error;
        if (seq !== _editExpSeq) return;
        const buyers = ((cash && cash.buyers) || []).filter(b => b.can_buy || Number(b.recorded) !== 0);
        if (!buyers.length) return;
        from.insertAdjacentHTML('beforeend', '<option value="petty_cash">Petty cash</option><option value="own_money">Own money</option>');
        people.innerHTML = buyers.map(b => '<option value="' + _mvpEsc(b.buyer_id) + '">' + _mvpEsc(b.name) + '</option>').join('');
        window.editExpTogglePaidNow();
    } catch (err) { console.warn('petty cash buyers:', err); }
}
// The payment chosen in Edit's "Paid now?", checked before anything is sent:
// null (none chosen), { problem } or { body } for pur_pay. `total` is the
// form's total — Paid in full pays what is left of it.
function _editExpPaidNowPayment(total) {
    const wrap = document.getElementById('editExpPaidNowWrap');
    const sel = document.getElementById('editExpPaidNow');
    // Hidden, or locked on "Paid in full" because it is already paid → no payment.
    const choice = wrap && wrap.style.display !== 'none' && sel && !sel.disabled ? (sel.value || 'none') : 'none';
    if (choice !== 'full' && choice !== 'part') return null;
    const left = Math.round(((Number(total) || 0) - _editPayPaid) * 100) / 100;
    if (!(left > 0)) return { problem: 'Nothing is left to pay at this total.' };
    const part = document.getElementById('editExpPaidAmount')?.value || '';
    const problem = _expPaidNowProblem(choice, left, part);
    if (problem) return { problem };
    const paidOn = document.getElementById('editExpPaidOn')?.value || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return { problem: 'Enter the date it was paid.' };
    if (paidOn > _expLocalToday()) return { problem: 'The payment date cannot be in the future.' };
    const body = _expPaidNowPayments(choice, left, part, document.getElementById('editExpPaidFrom')?.value,
                                     document.getElementById('editExpPaidHow')?.value, paidOn,
                                     document.getElementById('editExpPaidPerson')?.value)[0];
    return { body };
}
// Did the person change the purchase itself? A payment chosen with nothing else
// changed records only the payment — no correction, so no reason and no
// "corrected" entry in the purchase's history.
function _purEditChanged(pur, v) {
    const n = s => String(s == null ? '' : s).trim();
    const when = s => { const t = n(s).replace(' ', 'T'); return (t.length === 10 ? t + 'T00:00' : t).slice(0, 16); };
    return v.docs || v.supplierChanged
        || n(v.name) !== n(pur.line.item_name) || n(v.category) !== n(pur.line.category)
        || Math.abs(v.quantity - (Number(pur.line.quantity) || 0)) > 0.0005
        || Math.abs(v.amount - (Number(pur.line.gross_amount) || 0)) > 0.005
        || when(v.dateTime) !== when(pur.purchase.date_time || pur.purchase.purchase_date)
        || n(v.notes) !== n(pur.purchase.notes) || n(v.paymentMethod) !== n(pur.purchase.payment_method);
}

async function openEditExpenseModal(id) {
    // Try the in-memory cache first; if missing (e.g. user came from Project Control
    // without ever opening the standalone Expenses module), fetch from Firestore.
    let e = expExpenses.find(x => x.id === id);
    if (!e) {
        try {
            const snap = await db.collection('expenses').doc(id).get();
            if (snap.exists) e = { id: snap.id, ...snap.data() };
        } catch (err) { console.error('openEditExpenseModal fetch:', err); }
    }
    if (!e) { showExpNotif('Expense not found.', 'error'); return; }

    // A purchase-made row is corrected through its purchase: the form shows the
    // purchase's FULL amount (not one funding split), the server re-funds it,
    // and a reason is required. The billing period is the server's to choose.
    _editingPurchase = null;
    _purEditOpId = null;
    if (e.stkCostMoveId) { showExpNotif('This is a stock cost move the main owner approved. It is never edited or deleted here — the main owner reverses it in Requests → Stock.', 'error'); return; }
    if (e.purchaseLineId || e.purchaseChargeId) {
        if (!await _purOfferWithdraw(e)) return;
        let pur;
        try { pur = await _purForRow(e); } catch (err) { showExpNotif('Error: ' + _purErrorText(err), 'error'); return; }
        if (pur.purchase.status !== 'recorded') { showExpNotif('This purchase was voided.', 'error'); return; }
        if (!pur.simple) { showExpNotif('This expense is part of a purchase with several items or a shared fee — it cannot be changed from here yet.', 'error'); return; }
        _editingPurchase = pur;
        const d = { ...(pur.purchase.docs || {}) };
        // A non-buyer cannot open a receipt kept in purchases/ (Storage refuses it) — leave those out.
        // The correction body sends only re-attached photos, so nothing stored is cleared.
        if (!window.currentCanBuy) Object.keys(d).forEach(k => {
            if (/^purchases\//.test(DacsReceipts.storagePathOf(d[k]) || '')) delete d[k];
        });
        e = { ...e, expenseName: pur.line.item_name, category: pur.line.category, quantity: Number(pur.line.quantity),
              amount: Number(pur.line.gross_amount), dateTime: pur.purchase.date_time, notes: pur.purchase.notes,
              paymentMethod: pur.purchase.payment_method, poImageUrl: d.po_image_url, deliveryReceiptUrl: d.delivery_receipt_url,
              supplierInvoiceUrl: d.supplier_invoice_url, paymentReceiptUrl: d.payment_receipt_url };
    }
    const _fsGroup = document.getElementById('editExpFundingGroup');
    if (_fsGroup) _fsGroup.style.display = _editingPurchase ? 'none' : '';
    const _reasonGroup = document.getElementById('editExpReasonGroup');
    if (_reasonGroup) _reasonGroup.style.display = _editingPurchase ? '' : 'none';
    const _reasonEl = document.getElementById('editExpReason');
    if (_reasonEl) _reasonEl.value = '';
    _editingExpenseId = id;

    // Supplier (owner accounts + Buyer staff, as in Add) and the read-only payment
    // (owner accounts) — a purchase-made row only; the supplier lives on the purchase.
    const _seq = ++_editExpSeq;
    const _canSupplier = !!_editingPurchase && !!window.currentCanBuy;
    const _canPayment  = !!_editingPurchase && window.currentUserRole === 'owner';
    const _supWrap = document.getElementById('editExpSupplierWrap');
    if (_supWrap) _supWrap.style.display = _canSupplier ? '' : 'none';
    const _supEl = document.getElementById('editExpSupplier');
    if (_supEl) _supEl.value = _canSupplier ? (_editingPurchase.purchase.supplier || '') : '';
    const _payWrap = document.getElementById('editExpPayWrap');
    if (_payWrap) _payWrap.style.display = _canPayment ? '' : 'none';
    const _payBox = document.getElementById('editExpPayBox');
    if (_payBox) _payBox.innerHTML = _canPayment ? '<div class="eer-pay-detail">Loading…</div>' : '';
    _editExpResetPaidNow();   // "Paid now?" stays hidden until the payment is read

    // Populate funding source dropdown (with remaining budget like Add Expense)
    const fsSel = document.getElementById('editExpFundingSource');
    if (fsSel) {
        const proj   = expProjects.find(p => p.id === e.projectId);
        const fid    = proj ? proj.folderId : (expCurrentFolder ? expCurrentFolder.id : null);
        const fProjs = fid ? expProjects.filter(p => p.folderId === fid) : expProjects;
        fsSel.innerHTML = fProjs.map(p => {
            const spent   = expExpenses.filter(ex => ex.projectId === p.id && ex.id !== id)
                                .reduce((s, ex) => s + (parseFloat(ex.amount) || 0), 0)
                          + expPayroll.filter(pr => pr.projectId === p.id)
                                .reduce((s, pr) => s + (parseFloat(pr.totalSalary) || 0), 0);
            const budget  = parseFloat(p.monthlyBudget) || 0;
            const remain  = budget - spent;
            const fundLbl = _fundingLabel(p);
            // Staff never see billing budgets (CLAUDE.md) — the period name only.
            const remTxt  = budget > 0 && window.currentUserRole !== 'staff' ? ' — ₱' + formatNum(remain) + ' left' : '';
            const lbl     = (p.month || '') + ' ' + (p.year || '') + ' · ' + fundLbl + remTxt;
            return `<option value="${p.id}"${p.id === e.projectId ? ' selected' : ''}>${lbl.trim()}</option>`;
        }).join('');
    }

    document.getElementById('editExpName').value     = e.expenseName || '';
    const _editExpDT = e.dateTime ? new Date(e.dateTime) : null;
    // Local date parts — toISOString (UTC) shows the previous day for expenses
    // logged 00:00–07:59 PH, silently shifting the date back a day on save.
    document.getElementById('editExpDate').value = _editExpDT
        ? `${_editExpDT.getFullYear()}-${String(_editExpDT.getMonth()+1).padStart(2,'0')}-${String(_editExpDT.getDate()).padStart(2,'0')}`
        : '';
    // No time entered is stored as midnight — show it as blank, not "12:00 AM".
    // A blank time saves as T00:00:00 again (_buildDateTime), so nothing moves.
    const _editExpHM = _editExpDT ? _editExpDT.toTimeString().slice(0,5) : '';
    document.getElementById('editExpTime').value = _editExpHM === '00:00' ? '' : _editExpHM;
    document.getElementById('editExpQty').value      = e.quantity || 1;
    var _unitCost = e.quantity && e.amount ? (e.amount / e.quantity) : (e.amount || 0);
    document.getElementById('editExpUnitCost').value = fmtBudgetVal(_unitCost);
    document.getElementById('editExpAmount').value   = fmtBudgetVal(e.amount || 0);
    document.getElementById('editExpNotes').value    = e.notes  || '';
    const _editPmEl = document.getElementById('editExpPaymentMethod');
    if (_editPmEl) _editPmEl.value = e.paymentMethod || '';
    // Pass the stored category through so it stays selected even if it is neither a
    // current contract role nor still in the manual list — otherwise saving this
    // form would write "" over a category recorded before either list changed.
    const sel = document.getElementById('editExpCategory');
    sel.innerHTML = _expCategoryOptionsHtml(e.category);
    // Pre-populate Supporting Documents state labels (PO / DR / SI / PR)
    const _editDocFields = {
        editExpDocPOState: e.poImageUrl,
        editExpDocDRState: e.deliveryReceiptUrl,
        editExpDocSIState: e.supplierInvoiceUrl,
        editExpDocPRState: e.paymentReceiptUrl,
    };
    Object.entries(_editDocFields).forEach(([stateId, url]) => {
        const stateEl = document.getElementById(stateId);
        if (stateEl) {
            stateEl.textContent = url ? '✓ Attached — tap to replace' : 'Tap to attach';
            stateEl.parentElement?.parentElement?.classList?.toggle('attached', !!url);
        }
    });
    // Clear any previously-selected file inputs so old picks don't sneak in
    ['editExpDocPO','editExpDocDR','editExpDocSI','editExpDocPR'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });

    window.InputtedBy && InputtedBy.mark(document.querySelector('#editExpenseModal .aec-hd-sub'), e);   // 0147
    openExpModal('editExpenseModal');
    window.AddExpenseUI && window.AddExpenseUI.opened('editExpenseModal');   // buttons + summary for this expense
    if (_canSupplier) _expLoadSuppliers();
    if (_canPayment) _editExpLoadPayment(_editingPurchase.purchase.id, _seq);
}

function setupEditExpenseFormListeners() {
    const form = document.getElementById('editExpenseForm');
    if (!form) return;
    const qty  = document.getElementById('editExpQty');
    const cost = document.getElementById('editExpUnitCost');
    const amt  = document.getElementById('editExpAmount');
    const recalc = () => {
        if (amt) amt.value = fmtBudgetVal((parseFloat(qty?.value) || 1) * (parseFloat((cost?.value||'').replace(/,/g,'')) || 0));
    };
    qty?.addEventListener('input', recalc);
    cost?.addEventListener('input', recalc);
    form.addEventListener('submit', handleEditExpense);
}

// Edit Expense on a purchase-made row → pur_correct with the full amount.
// The project stays the same; the server recomputes the billing periods.
async function _purSaveCorrection() {
    const pur = _editingPurchase;
    const reason = (document.getElementById('editExpReason')?.value || '').trim();
    const amount   = Math.round((parseFloat((document.getElementById('editExpAmount').value || '').replace(/,/g, '')) || 0) * 100) / 100;
    const dateTime = _buildDateTime('editExpDate', 'editExpTime');
    const purchaseDate = dateTime ? dateTime.slice(0, 10) : pur.purchase.purchase_date;
    const quantity = Math.round((parseFloat(document.getElementById('editExpQty').value) || 1) * 1000) / 1000 || 1;
    const itemName = document.getElementById('editExpName').value.trim();
    const category = document.getElementById('editExpCategory').value;
    const notes    = document.getElementById('editExpNotes').value.trim();
    const paymentMethod = (document.getElementById('editExpPaymentMethod')?.value || '').trim();
    // "Paid now?" (owner): checked first — nothing is sent while it is wrong.
    const payNow = _editExpPaidNowPayment(amount);
    if (payNow && payNow.problem) { showExpNotif(payNow.problem, 'error'); return; }
    // Supplier: unchanged (or not shown) → sent as stored, and the server keeps its
    // supplier link (pur_inherit). Changed → the list's supplier by id, else the typed
    // name with supplier_id null — without it pur_inherit would keep the OLD link
    // under the new name.
    const supEl = document.getElementById('editExpSupplier');
    const supShown = document.getElementById('editExpSupplierWrap')?.style.display !== 'none';
    const supTyped = window.currentCanBuy && supEl && supShown ? supEl.value.trim() : null;
    let supplierPart = { supplier: pur.purchase.supplier || '' };
    const supplierChanged = supTyped !== null && supTyped !== (pur.purchase.supplier || '').trim();
    if (supplierChanged) {
        const sb = _expSupplierBody(supTyped, _expSuppliers);
        supplierPart = sb.supplier_id ? sb : { supplier: sb.supplier, supplier_id: null };
    }
    // Supporting docs: only the ones re-attached are replaced.
    const _map = { po_image_url: 'editExpDocPO', delivery_receipt_url: 'editExpDocDR', supplier_invoice_url: 'editExpDocSI', payment_receipt_url: 'editExpDocPR' };
    const newDocs = Object.values(_map).some(id => document.getElementById(id)?.files?.[0]);
    // Only a payment chosen, nothing else changed → record the payment alone.
    const correct = !payNow || _purEditChanged(pur, { docs: newDocs, supplierChanged, name: itemName, category, quantity,
                                                      amount, dateTime: dateTime || purchaseDate, notes, paymentMethod });
    if (correct && !reason) { showExpNotif('Please give a reason for the change.', 'error'); document.getElementById('editExpReason')?.focus(); return; }
    let corrected = false;
    try {
        showExpLoading('editExpenseBtn', true);
        let replayed = false;
        if (correct) {
            const docs = {};
            for (const [field, inputId] of Object.entries(_map)) {
                const file = document.getElementById(inputId)?.files?.[0];
                if (file) docs[field] = await _uploadReceiptFile('expense', file);
            }
            if (!_purEditOpId) _purEditOpId = DacsReceipts.newId();
            const body = {
                purchase_date: purchaseDate,
                date_time: dateTime || purchaseDate,
                ...supplierPart,
                receipt_total: amount,
                notes,
                payment_method: paymentMethod,
                docs,
                lines: [{ destination: 'project', folder_id: pur.line.folder_id, item_name: itemName,
                          category,
                          quantity,
                          unit: pur.line.unit || '', amount, in_inventory: !!pur.line.in_inventory,
                          min_stock: Number(pur.line.min_stock) || 0 }],
                charges: [],
            };
            _purLastBody = body;
            const { data, error } = await window.sbClient.rpc('pur_correct', { p_op: _purEditOpId, p_purchase: pur.purchase.id, p_body: body, p_reason: reason });
            if (error) throw error;
            _purEditOpId = null;
            corrected = true;
            replayed = !!(data && data.replayed);
        }
        // The payment, after the correction (the purchase id stays the same). Not after a
        // replayed correction: what was saved then is not what this form shows now.
        let payMsg = '', payFailed = false;
        if (payNow && replayed) {
            payMsg = ' The payment was not recorded — record it in Requests → Purchasing.'; payFailed = true;
        } else if (payNow) {
            if (!_editPayOpId) _editPayOpId = DacsReceipts.newId();
            const r = await window.sbClient.rpc('pur_pay', { p_op: _editPayOpId, p_purchase: pur.purchase.id, p_payment: payNow.body });
            if (r.error) {
                if (!corrected) throw r.error;   // nothing saved yet: the form stays open to retry
                payMsg = ' But the payment was NOT recorded (' + _purErrorText(r.error) + ') — record it in Requests → Purchasing.'; payFailed = true;
            } else {
                _editPayOpId = null;
                payMsg = (r.data && r.data.replayed) ? ' The payment was already recorded by an earlier press.' : '';
            }
        }
        _editingPurchase = null;
        _editingExpenseId = null;
        const head = replayed
            ? 'An earlier attempt of this correction was already saved — check the list; changes made since were not applied.'
            : !correct ? 'Payment recorded ✓'
            : payNow && !payFailed ? 'Purchase corrected and payment recorded ✓'
            : 'Purchase corrected ✓';
        showExpNotif(head + payMsg, payFailed ? 'error' : 'success', payFailed ? 12000 : 3500);
        refreshOvAllData();
        _purLoadReviewFlags();
        closeExpModal('editExpenseModal');
    } catch (err) {
        if (_purNeedsOwner(err) && _purLastBody) {
            try {
                if (await _purSendToOwner(pur.purchase.id, 'correct', _purLastBody, reason)) {
                    _purEditOpId = null; _editingPurchase = null; _editingExpenseId = null;
                    closeExpModal('editExpenseModal');
                }
            } catch (e2) { showExpNotif('Error: ' + _purErrorText(e2), 'error'); }
            return;
        }
        showExpNotif('Error: ' + _purErrorText(err), 'error'); console.error(err);
    }
    finally { showExpLoading('editExpenseBtn', false); }
}

async function handleEditExpense(ev) {
    ev.preventDefault();
    if (!_editingExpenseId) return;
    if (_editingPurchase) return _purSaveCorrection();
    try {
        showExpLoading('editExpenseBtn', true);
        const editFsSel = document.getElementById('editExpFundingSource');
        const newProjectId = editFsSel && editFsSel.value ? editFsSel.value : null;
        const updateData = {
            expenseName:   document.getElementById('editExpName').value.trim(),
            category:      document.getElementById('editExpCategory').value,
            quantity:      parseFloat(document.getElementById('editExpQty').value) || 1,
            amount:        parseFloat((document.getElementById('editExpAmount').value || '').replace(/,/g, '')) || 0,
            dateTime:      _buildDateTime('editExpDate', 'editExpTime'),
            notes:         document.getElementById('editExpNotes').value.trim(),
            paymentMethod: (document.getElementById('editExpPaymentMethod')?.value || '').trim(),
        };
        if (newProjectId) updateData.projectId = newProjectId;

        // Supporting docs: only overwrite the fields the user re-attached
        const _editDocMap = {
            poImageUrl:         'editExpDocPO',
            deliveryReceiptUrl: 'editExpDocDR',
            supplierInvoiceUrl: 'editExpDocSI',
            paymentReceiptUrl:  'editExpDocPR',
        };
        for (const [field, inputId] of Object.entries(_editDocMap)) {
            const file = document.getElementById(inputId)?.files?.[0];
            if (file) updateData[field] = await _uploadReceiptFile('expense', file);
        }

        await db.collection('expenses').doc(_editingExpenseId).update(updateData);
        showExpNotif('Expense updated! ✓', 'success');
        refreshOvAllData();
        closeExpModal('editExpenseModal');
        _editingExpenseId = null;
    } catch (err) { showExpNotif('Error: ' + err.message, 'error'); console.error(err); }
    finally { showExpLoading('editExpenseBtn', false); }
}

// ════════════════════════════════════════════════════════════
// EDIT PAYROLL
// ════════════════════════════════════════════════════════════
let _editingPayrollId = null;
let _editPayStaged    = [];
let _editPayKept      = [];

async function openEditPayrollModal(id) {
    let p = expPayroll.find(x => x.id === id);
    // `_lazy` = Project Control's photo-free copy (lcSyncFromPortal). Editing it
    // would save receiptImages back empty and wipe the receipts — load the full row.
    if (!p || p._lazy) {
        try {
            const snap = await db.collection('payroll').doc(id).get();
            if (snap.exists) p = { id: snap.id, ...snap.data() };
        } catch (err) { console.error('openEditPayrollModal fetch:', err); }
    }
    if (!p) { showExpNotif('Payroll entry not found.', 'error'); return; }
    if (p._lazy) { showExpNotif('Couldn’t load this payroll entry — check your connection and try again.', 'error'); return; }
    _editingPayrollId = id; _editPayStaged = []; _editPayKept = [];
    document.getElementById('editPayWorkerName').value = p.workerName  || '';
    document.getElementById('editPayRole').value       = p.role        || '';
    const _laborType = p.laborType || 'direct';
    const _radio = document.querySelector('input[name="editPayLaborType"][value="' + _laborType + '"]');
    if (_radio) _radio.checked = true;
    const _burden = p.liabilityFor === 'indirect' ? 'indirect' : 'direct';
    const _bRadio = document.querySelector('input[name="editPayLiabilityFor"][value="' + _burden + '"]');
    if (_bRadio) _bRadio.checked = true;
    const _eDays = document.getElementById('editPayDays'); if (_eDays) _eDays.value = p.daysWorked || '';
    const _eRate = document.getElementById('editPayDailyRate'); if (_eRate) _eRate.value = p.dailyRate || '';
    document.getElementById('editPayTotal').value      = p.totalSalary || '';
    // Edit modal is lump-sum only now (days/rate fields removed) — always make the
    // "Amount paid" field editable and keep the saved total (legacy daily-rate entries
    // keep their total and convert to lump-sum on save).
    _applyPayMode(true, { rateGroup: 'editPayRateGroup', rate: 'editPayDailyRate', total: 'editPayTotal', hint: 'editPayTotalHint', days: 'editPayDays' });
    // Ensure paymentDate is in datetime-local format (YYYY-MM-DDTHH:mm)
    const _payDt = p.paymentDate || '';
    document.getElementById('editPayDate').value = _payDt.includes('T') ? _payDt : (_payDt ? _payDt + 'T00:00' : '');
    const _eMethod = document.getElementById('editPayMethod'); if (_eMethod) _eMethod.value = p.paymentMethod || '';
    _paySetupPettyCash('editPay', p.pettyCashBy || null);
    document.getElementById('editPayNotes').value      = p.notes       || '';
    if (typeof lcPopulatePayrollPicker === 'function') lcPopulatePayrollPicker();
    const _ecSel = document.getElementById('editPayContract');
    if (_ecSel) _ecSel.value = p.contractId || '';
    lcUpdateRemainingHint('editPayContract', 'editPayContractRemaining');
    payToggleContractForType('edit');   // an indirect row shows no contract picker
    if (typeof editPayMileFromValue === 'function') editPayMileFromValue(p.payMilestone || '');
    const imgs = p.receiptImages?.length ? p.receiptImages : (p.receiptURL ? [p.receiptURL] : []);
    _editPayKept = [...imgs];
    _renderEditPayGrid();
    window.InputtedBy && InputtedBy.mark(document.querySelector('#editPayrollModal .apr-hd-sub'), p);   // 0147
    openExpModal('editPayrollModal');
}

function _renderEditPayGrid() {
    const grid = document.getElementById('editPayReceiptGrid');
    if (!grid) return;
    grid.innerHTML = '';
    let count = 0;
    _editPayKept.forEach((src, i) => {
        count++;
        const d = document.createElement('div');
        d.className = 'exp-receipt-thumb';
        d.innerHTML = `<img src="${src}" alt="Receipt ${count}">
            <button type="button" class="exp-receipt-remove" onclick="_removeEditPayKept(${i})">✕</button>
            <span class="exp-receipt-num">${count}</span>`;
        grid.appendChild(d);
    });
    _editPayStaged.forEach((item, i) => {
        if (!item) return; count++;
        const d = document.createElement('div');
        d.className = 'exp-receipt-thumb exp-receipt-thumb-new';
        d.innerHTML = `<img src="${item.dataURL}" alt="New ${count}">
            <button type="button" class="exp-receipt-remove" onclick="_removeEditPayStaged(${i})">✕</button>
            <span class="exp-receipt-num">${count}</span>
            <span class="exp-receipt-new-badge">NEW</span>`;
        grid.appendChild(d);
    });
    grid.style.display = count > 0 ? 'grid' : 'none';
}
function _removeEditPayKept(i)   { _editPayKept.splice(i, 1); _renderEditPayGrid(); }
function _removeEditPayStaged(i) { _editPayStaged[i] = null;  _renderEditPayGrid(); }

function setupEditPayrollFormListeners() {
    const form = document.getElementById('editPayrollForm');
    if (!form) return;
    const days = document.getElementById('editPayDays');
    const rate = document.getElementById('editPayDailyRate');
    const tot  = document.getElementById('editPayTotal');
    const recalc = () => {
        if (_editPayIsLamsam()) return;
        if (tot) tot.value = fmtBudgetVal((parseFloat(days?.value) || 0) * (parseFloat((rate?.value||'').replace(/,/g,'')) || 0));
    };
    days?.addEventListener('input', recalc);
    rate?.addEventListener('input', recalc);
    document.getElementById('editPayReceiptInput')?.addEventListener('change', ev => {
        Array.from(ev.target.files).forEach(file => {
            const reader = new FileReader();
            reader.onload = e => { _editPayStaged.push({ file, dataURL: e.target.result }); _renderEditPayGrid(); };
            reader.readAsDataURL(file);
        });
        ev.target.value = '';
    });
    form.addEventListener('submit', handleEditPayroll);
}

async function handleEditPayroll(ev) {
    ev.preventDefault();
    if (!_editingPayrollId) return;
    try {
        showExpLoading('editPayrollBtn', true);
        // "Paid from" (0122): sent only when this account was offered the choice and
        // changed it — an edit by anyone else never clears a row's petty cash, and an
        // unchanged save sends no new field.
        const _ePc = _payPettyChoice('editPay', document.getElementById('editPayDate').value);
        if (_ePc.problem) { showExpNotif(_ePc.problem, 'error'); return; }
        const _eLamsam = _editPayIsLamsam();
        const d = parseFloat((document.getElementById('editPayDays') || {}).value) || 0;
        const r = _eLamsam ? 0 : (parseFloat(((document.getElementById('editPayDailyRate') || {}).value||'').replace(/,/g,'')) || 0);
        const eTotal = _eLamsam ? (parseFloat((document.getElementById('editPayTotal').value||'').replace(/,/g,'')) || 0) : (d * r);
        const newImgs = [];
        for (const item of _editPayStaged.filter(x => x !== null))
            newImgs.push(await _uploadReceiptFile('payroll', item.file));
        const finalImages = [..._editPayKept, ...newImgs];
        const laborType = (document.querySelector('input[name="editPayLaborType"]:checked') || {}).value || 'direct';
        const liabilityFor = laborType === 'liability'
            ? ((document.querySelector('input[name="editPayLiabilityFor"]:checked') || {}).value || 'direct')
            : null;
        // Re-tagging a row as Overhead / indirect (or as an indirect worker's burden)
        // also unlinks it from the contract, so the worker's agreed amount is credited back.
        const editContractId = lcIsOverheadPay(laborType, liabilityFor) ? null : ((document.getElementById('editPayContract') || {}).value || null);
        const editMilestone = editContractId ? ((document.getElementById('editPayMilestone') || {}).value || null) : null;
        // Over-cap warning excludes THIS row's current contribution so editing isn't double-counted.
        if (editContractId && !lcConfirmOverCap(editContractId, eTotal, _editingPayrollId)) {
            showExpLoading('editPayrollBtn', false); return;
        }
        await db.collection('payroll').doc(_editingPayrollId).update({
            workerName:    document.getElementById('editPayWorkerName').value.trim(),
            role:          document.getElementById('editPayRole').value.trim(),
            laborType,
            liabilityFor,   // null unless laborType === 'liability'
            daysWorked:    d, dailyRate: r, totalSalary: eTotal,
            paymentDate:   document.getElementById('editPayDate').value,   // optional
            paymentMethod: (document.getElementById('editPayMethod') || {}).value || null,
            ...(_ePc.changed && { pettyCashBy: _ePc.holder }),
            notes:         document.getElementById('editPayNotes').value.trim(),
            receiptImages: finalImages,
            contractId:    editContractId,
            payMilestone:  editMilestone,
        });
        showExpNotif('Payroll updated! ✓', 'success');
        refreshOvAllData();
        closeExpModal('editPayrollModal');
        _editingPayrollId = null; _editPayStaged = []; _editPayKept = [];
    } catch (err) { showExpNotif('Error: ' + (window.DacsPettyCash && window.DacsPettyCash.errorText(err) || err.message), 'error'); console.error(err); }
    finally { showExpLoading('editPayrollBtn', false); }
}

// ════════════════════════════════════════════════════════════
// MODAL HELPERS
// ════════════════════════════════════════════════════════════
// True only while the legacy Expenses-tab "guard" path is opening a modal.
// Lets openExpModal tell apart a legacy open (uses the file-scoped current
// project) from a React Project-Control open (provides window.expCurrentProject).
let _legacyModalOpen = false;

function openExpModal(id)  {
    // The React "Add Payroll / Add Expense" buttons live in portal-app and set the
    // chosen billing period on window.expCurrentProject — a DIFFERENT binding from the
    // file-scoped expCurrentProject that the save handlers read. Sync it here so the
    // entry is charged to the period the user is actually viewing (otherwise it falls
    // back to a stale period and silently never appears in that folder's list).
    if (!_legacyModalOpen && (id === 'addPayrollModal' || id === 'addExpenseModal')
        && window.expCurrentProject && window.expCurrentProject.id) {
        expCurrentProject = window.expCurrentProject;
        expCurrentFolder  = null;
        // Rebuild the funding-source list for THIS period (same as the legacy guard path),
        // so the save has a valid source to charge instead of erroring or using a stale one.
        if (id === 'addPayrollModal') _refreshPayFundingSources();
        else                          _updateExpBudgetBanner();
    }
    _legacyModalOpen = false;
    if (id === 'addExpenseModal') {
        // Default the date to today — the date input is `required`, so it never opens empty.
        // (Payment, date and notes are always shown — no "More details" fold since 27 Nov 2026.)
        const d = document.getElementById('expDate');
        if (d && !d.value) {
            // Build from local parts — toISOString() would roll back a day in UTC+8.
            const n = new Date();
            d.value = n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
        }
        // One stock path (0104, Q29): no "Add to inventory" once Stock is on.
        const inv = document.getElementById('expToInventory');
        const box = inv && inv.closest('.aer-inv');
        if (box) box.style.display = window.currentStockOn ? 'none' : '';
        if (inv && window.currentStockOn) { inv.checked = false; window.expToggleInventoryFields(); }
        window.AddExpenseUI && window.AddExpenseUI.refresh();   // the date filled in above
        _expSetupPaidNow();
        _expCheckPending();
    }
    if (id === 'addPayrollModal' && typeof payToggleMode === 'function') payToggleMode(); // sync Daily/Lamsam UI
    if (id === 'addPayrollModal') _paySetupPettyCash('pay', null);
    if (id === 'addPayrollModal' && typeof lcPopulatePayrollPicker === 'function') {
        lcPopulatePayrollPicker();
        lcResetContractPicks();   // a fresh entry never inherits the last one's ticks
        payToggleContractForType('add');   // keep the picker in sync with the labor category
        if (typeof payResetMilestone === 'function') payResetMilestone();
    }
    const m = document.getElementById(id); if (m) m.classList.add('active');
}
function closeExpModal(id) {
    // A submission id belongs to ONE open form (spec 2026-10-08 §4.3): closing
    // the form forgets it, so a later, different entry can never be mistaken
    // for an earlier save whose response was lost.
    // Add Expense: a save that may be on the server is NOT forgotten on close
    // (js/expense-pending-save.js keeps it until the server answers).
    if (id === 'addPayrollModal') _paySubmissionId = null;
    const m = document.getElementById(id);
    if (m) m.classList.remove('active');
    // Clear staged payroll receipts when closing that modal
    if (id === 'addPayrollModal') clearPayReceiptPreview();
    // Reset the inventory toggle so it doesn't stay on for the next expense
    if (id === 'addExpenseModal') {
        const cb = document.getElementById('expToInventory');
        if (cb) cb.checked = false;
        if (typeof window.expToggleInventoryFields === 'function') window.expToggleInventoryFields();
    }
}
function guardExpModal(modalId) {
    if (!expCurrentProject && !expCurrentFolder) { showExpNotif('Please select a project first.', 'error'); return; }
    if (modalId === 'addExpenseModal') _updateExpBudgetBanner();
    if (modalId === 'addPayrollModal') _refreshPayFundingSources();
    _legacyModalOpen = true;   // legacy path: keep the file-scoped current project
    openExpModal(modalId);
}

function selectFolderAutoProject(folderId) {
    selectFolder(folderId);
}

// Holds the available sources for the current Add Expense session
var _expSources = [];

// Additional Works child folders (parentFolderId set) have no monthly budget
// and no Cover Expenses concept — entries are recorded straight against the
// (hidden) auto-provisioned period as normal labor/material.
function _expIsAdditionalWorks() {
    const fid = expCurrentProject ? (expCurrentProject.folderId || null) : (expCurrentFolder ? expCurrentFolder.id : null);
    if (!fid) return false;
    const folder = expFolders.find(f => f.id === fid);
    return !!(folder && folder.parentFolderId);
}

function _updateExpBudgetBanner() {
    const banner  = document.getElementById('expBudgetBanner');
    const fsWrap  = document.getElementById('expFundingSourceWrap');
    if (!banner) return;

    const p   = expCurrentProject;
    const fid = p ? (p.folderId || null) : (expCurrentFolder ? expCurrentFolder.id : null);
    if (!p && !fid) { banner.style.display = 'none'; if (fsWrap) fsWrap.style.display = 'none'; return; }

    if (_expIsAdditionalWorks()) {
        _expCoverExpensesMode = false;
        banner.style.display = 'none';
        if (fsWrap) fsWrap.style.display = 'none';
        return;
    }

    // Staff cannot read billing budgets, so every period looks empty here and
    // this banner would wrongly promise Cover. The server (pur_record, 0096)
    // reads the budgets and funds the expense; show staff nothing.
    if (window.currentUserRole === 'staff') {
        _expCoverExpensesMode = false;
        banner.style.display = 'none';
        if (fsWrap) fsWrap.style.display = 'none';
        return;
    }

    const folderMonths = expProjects.filter(m => m.folderId === fid && m.fundingType !== 'president' && (m.monthlyBudget || 0) > 0);
    _expSources = folderMonths.map(m => {
        const spent = expExpenses.filter(e => e.projectId === m.id).reduce((s, e) => s + (parseFloat(e.amount) || 0), 0)
                    + expPayroll.filter(pr => pr.projectId === m.id).reduce((s, pr) => s + (parseFloat(pr.totalSalary) || 0), 0);
        return { id: m.id, label: m.month + ' ' + m.year + ' · ' + _fundingLabel(m), remain: (m.monthlyBudget || 0) - spent, budget: m.monthlyBudget || 0 };
    });

    const hasSources = _expSources.some(s => s.remain > 0);

    if (!hasSources) {
        // No remaining budget — Cover Expenses mode
        _expCoverExpensesMode = true;
        if (fsWrap) fsWrap.style.display = 'none';
        const fallbackId = p ? p.id : (folderMonths.length > 0 ? folderMonths[folderMonths.length - 1].id : '');
        const fsSel = document.getElementById('expFundingSourceSelect');
        if (fsSel) fsSel.innerHTML = '<option value="' + fallbackId + '" selected></option>';
        banner.style.cssText = 'display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;padding:0.65rem 0.9rem;border-radius:10px;font-size:0.88rem;font-weight:600;background:#fce7f3;color:#be185d;border:1px solid #fbcfe8;';
        banner.innerHTML = '<span>🏦 No remaining budget — expense will be recorded as <strong>Cover Expenses</strong></span>';
        return;
    }

    _expCoverExpensesMode = false;
    banner.style.display = 'none';
    // The funding-source picker was removed — the billing period is auto-selected at
    // save time (see handleAddExpense). `_expSources` built above is exactly what that
    // auto-pick reads; there is no checklist to render here anymore.
    if (fsWrap) fsWrap.style.display = 'none';
}

function expFundingCheckChanged(cb) {
    // Update is-checked class
    const item = cb.closest('.exp-funding-check-item');
    if (item) item.classList.toggle('is-checked', cb.checked);
    _updateExpSplitPreview();
}

function _updateExpSplitPreview() {
    const preview  = document.getElementById('expSplitPreview');
    if (!preview) return;

    const amtRaw   = (document.getElementById('expAmount') || {}).value || '0';
    const total    = parseFloat(amtRaw.replace(/,/g, '')) || 0;
    const checked  = Array.from(document.querySelectorAll('input[name="expFundingSrc"]:checked'))
                        .map(cb => _expSources.find(s => s.id === cb.value))
                        .filter(Boolean);

    if (!checked.length || total <= 0) { preview.style.display = 'none'; return; }

    const totalAvailable = checked.reduce((s, src) => s + Math.max(src.remain, 0), 0);
    const overBudget     = total > totalAvailable;

    // Hide preview only when single source AND amount fits within its budget
    if (checked.length === 1 && !overBudget) { preview.style.display = 'none'; return; }

    // Priority split: lowest remaining first; true overflow → Cover Expenses row
    const sorted = [...checked].sort((a, b) => a.remain - b.remain);
    let left = total;
    const splits = [];
    for (const s of sorted) {
        if (left <= 0) break;
        const charge = Math.min(s.remain > 0 ? s.remain : 0, left);
        if (charge > 0) { left -= charge; splits.push({ label: s.label, charge, remain: s.remain, isCover: false }); }
    }
    if (left > 0) splits.push({ label: '🏦 Cover Expenses', charge: left, remain: -1, isCover: true });

    preview.style.display = 'block';
    preview.innerHTML = '<div class="exp-split-preview">'
        + '<div class="exp-split-preview__header">' + (overBudget ? '⚠️ Over Budget' : '💡 Split Preview') + '</div>'
        + splits.map(sp => '<div class="exp-split-preview__row">'
            + '<span class="exp-split-preview__name">' + sp.label + '</span>'
            + '<span class="exp-split-preview__amt' + (sp.isCover ? ' is-over' : '') + '">₱' + formatNum(sp.charge) + '</span>'
            + '</div>').join('')
        + '<div class="exp-split-preview__total"><span>Total</span><span>₱' + formatNum(total) + '</span></div>'
        + (overBudget ? '<div class="exp-split-preview__warn">⚠ ₱' + formatNum(total - totalAvailable) + ' over budget — excess will be charged to Cover Expenses</div>' : '')
        + '</div>';
}

function _fundingLabel(m) {
    const map = { mobilization: '🚧 Mobilization', downpayment: '💰 ' + pfDownpaymentName(m), progress: '📋 Billing #' + (m.billingNumber || '?'), final: '🏁 Final Payment', president: '🏦 Cover Expenses' };
    return map[m.fundingType] || m.fundingType || '';
}

function _fundingBadgeHTML(m, isCover) {
    const styles = {
        mobilization: 'background:#fff7ed;color:#c2410c;border:1px solid #fed7aa;',
        downpayment:  'background:#fefce8;color:#a16207;border:1px solid #fde68a;',
        progress:     'background:#f5f3ff;color:#6d28d9;border:1px solid #ddd6fe;',
        final:        'background:#f0fdf4;color:#15803d;border:1px solid #bbf7d0;',
        president:    'background:#fce7f3;color:#be185d;border:1px solid #fbcfe8;',
    };
    if (isCover || (m && m.fundingType === 'president')) {
        return '<br><span style="font-size:0.72rem;font-weight:600;padding:1px 6px;border-radius:4px;background:#fce7f3;color:#be185d;border:1px solid #fbcfe8;">Charged to 🏦 Cover Expenses</span>';
    }
    const label = _fundingLabel(m);
    const style = styles[m.fundingType] || 'background:#f3f4f6;color:#6b7280;border:1px solid #e5e7eb;';
    return '<br><span style="font-size:0.72rem;font-weight:600;padding:1px 6px;border-radius:4px;' + style + '">Charged to ' + label + '</span>';
}

function _updateFundingBannerFromSelect(sources) {
    const fsSel  = document.getElementById('expFundingSourceSelect');
    const banner = document.getElementById('expBudgetBanner');
    if (!fsSel || !banner) return;
    const s = sources.find(x => x.id === fsSel.value);
    if (!s) return;
    banner.innerHTML = '<span>💰 Remaining: <strong style="font-size:1rem">₱' + formatNum(s.remain) + '</strong> <span style="font-weight:400;color:#86efac;font-size:0.8rem">of ₱' + formatNum(s.budget) + '</span></span>';
}

// ════════════════════════════════════════════════════════════
// UTILITIES
// ════════════════════════════════════════════════════════════
function getCategoryBadgeHTML(category) {
    if (!category) return '<span class="exp-badge" style="background:#f3f4f6;color:#6b7280">—</span>';
    const cat = expCategories.find(c => c.name === category);
    const color = cat ? cat.color : '#a78bfa';
    const hex = color.replace('#','');
    const r = parseInt(hex.substring(0,2),16);
    const g = parseInt(hex.substring(2,4),16);
    const b = parseInt(hex.substring(4,6),16);
    return `<span class="exp-badge" style="background:rgba(${r},${g},${b},0.15);color:${color};border:1px solid rgba(${r},${g},${b},0.3)">${category}</span>`;
}

// Compact category pill for the flat "All Categories" list — small and subtle
// so it sits cleanly next to the expense name without bloating the row.
function getCategoryPillHTML(category) {
    if (!category) return '';
    const cat = expCategories.find(c => c.name === category);
    const color = cat ? cat.color : '#a78bfa';
    const hex = color.replace('#','');
    const r = parseInt(hex.substring(0,2),16);
    const g = parseInt(hex.substring(2,4),16);
    const b = parseInt(hex.substring(4,6),16);
    return `<span class="exp-cat-pill" style="color:${color};background:rgba(${r},${g},${b},0.12)">${category}</span>`;
}

function formatNum(n) {
    if (n === undefined || n === null) return '0.00';
    return Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function formatDate(d) {
    if (!d) return '—';
    const dt = new Date(d);
    const datePart = dt.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
    // Only show time if the value includes a time component (not midnight exactly from date-only input)
    const hasTime = typeof d === 'string' && d.includes('T') && !d.endsWith('T00:00') && !d.endsWith('T00:00:00');
    if (hasTime) {
        const timePart = dt.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', hour12: true });
        return datePart + ' · ' + timePart;
    }
    return datePart;
}
function _setOverviewEmpty(isEmpty) {
    const pairs = [
        ['expOverviewEmptyState',  'expOverviewContent'],
        ['expExpensesEmptyState',  'expExpensesContent'],
        ['expPayrollEmptyState',   'expPayrollContent'],
        ['expReportsEmptyState',   'expReportsContent'],
    ];
    pairs.forEach(([emptyId, contentId]) => {
        const e = document.getElementById(emptyId);
        const c = document.getElementById(contentId);
        if (e) e.style.display = isEmpty ? 'flex' : 'none';
        if (c) c.style.display = isEmpty ? 'none' : 'block';
    });
}

function _syncAllEmptyStates() {
    const hasSelection = !!(expCurrentProject || expCurrentFolder);
    _setOverviewEmpty(!hasSelection);
}

function setText(id, v) { const el = document.getElementById(id); if (el) el.textContent = v; }
function setStyle(id, prop, val) { const el = document.getElementById(id); if (el) el.style[prop] = val; }
function _buildDateTime(dateId, timeId) {
    const dateVal = (document.getElementById(dateId)?.value || '').trim();
    if (!dateVal) return '';
    const timeVal = (document.getElementById(timeId)?.value || '').trim();
    return timeVal ? dateVal + 'T' + timeVal : dateVal + 'T00:00:00';
}
function showExpNotif(msg, type = 'success', ms = 3500) {
    const n = document.getElementById('expNotification');
    if (!n) return;
    n.textContent = msg;
    n.className = 'exp-notification ' + type + ' show';
    clearTimeout(showExpNotif._t);   // a newer message keeps its own full time
    showExpNotif._t = setTimeout(() => n.classList.remove('show'), ms);
}
function showExpLoading(btnId, loading) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.disabled = loading;
    // Keep the button's own markup (its ✓ icon) to put back after "Saving…" — taken
    // fresh at each save, since some labels change between saves (editProjectBtn).
    if (loading) {
        if (!btn._expBusy) btn._expIdleHtml = btn.innerHTML;
        btn._expBusy = true;
        btn.textContent = 'Saving…';
    } else {
        btn._expBusy = false;
        if (btn._expIdleHtml !== undefined) btn.innerHTML = btn._expIdleHtml;
        else btn.textContent = btn.dataset.label || 'Save';
    }
}

console.log('✅ Expenses Tracker Module Loaded');
// ════════════════════════════════════════════════════════════
// REPORTS DASHBOARD — Weekly / Monthly / Quarterly / Semi / Annual
// ════════════════════════════════════════════════════════════
let _rptState = {
    period:      'monthly',
    year:        new Date().getFullYear(),
    folderId:    '',
    projects:    [],
    allExpenses: [],
    allPayroll:  [],
    loading:     false,
    noFigures:   null     // 'loading' or 'failed': nothing current to show, print or export
};
let _rptCharts = {};

function initReportsDashboard() {
    // Populate year selector
    const yearSel = document.getElementById('rptYearSel');
    if (yearSel) {
        const cy = new Date().getFullYear();
        const prev = yearSel.value ? parseInt(yearSel.value) : _rptState.year;
        yearSel.innerHTML = '';
        for (let y = cy + 1; y >= cy - 4; y--) {
            const o = document.createElement('option');
            o.value = y; o.textContent = y;
            if (y === prev) o.selected = true;
            yearSel.appendChild(o);
        }
        _rptState.year = parseInt(yearSel.value) || cy;
    }

    // Populate folder selector
    const folderSel = document.getElementById('rptFolderSel');
    if (folderSel) {
        const prevFid = folderSel.value || _rptState.folderId;
        folderSel.innerHTML = '<option value="">All Folders</option>';
        expFolders.forEach(f => {
            const o = document.createElement('option');
            o.value = f.id; o.textContent = f.name;
            if (f.id === prevFid) o.selected = true;
            folderSel.appendChild(o);
        });
        _rptState.folderId = folderSel.value || '';
    }

    // Sync period tabs
    document.querySelectorAll('.rpt-tab').forEach(t =>
        t.classList.toggle('active', t.dataset.period === _rptState.period)
    );
    if (typeof lucide !== 'undefined') lucide.createIcons();
    _rptUpdateAxisHint(_rptState.period);
    _rptLoadFresh();
}

function onRptYearChange() {
    _rptState.year = parseInt(document.getElementById('rptYearSel')?.value) || new Date().getFullYear();
    _rptLoadFresh();
}

function onRptFolderChange() {
    _rptState.folderId = document.getElementById('rptFolderSel')?.value || '';
    _rptLoadFresh();
}

function setRptPeriod(period) {
    _rptState.period = period;
    document.querySelectorAll('.rpt-tab').forEach(t =>
        t.classList.toggle('active', t.dataset.period === period)
    );
    _rptUpdateAxisHint(period);
    renderReportsDashboard();
}

function _rptUpdateAxisHint(period) {
    const el = document.getElementById('rptAxisHintText');
    if (!el) return;
    const hints = {
        weekly:    'X-axis: <strong>W1, W2, W3…</strong> — W = Week number. W1 is the 1st week of January, up to W52/W53 in December.',
        monthly:   'X-axis: <strong>Jan, Feb, Mar…</strong> — Each bar represents one calendar month.',
        quarterly: 'X-axis: <strong>Q1 – Q4</strong> — Q = Quarter. Q1=Jan–Mar · Q2=Apr–Jun · Q3=Jul–Sep · Q4=Oct–Dec',
        semi:      'X-axis: <strong>H1, H2</strong> — H = Half-year. H1=Jan–Jun (first 6 months) · H2=Jul–Dec (last 6 months)',
        annual:    'X-axis: <strong>Full Year</strong> — One combined bar showing total spending for the entire year.'
    };
    el.innerHTML = hints[period] || '';
}

// Reports reads expenses and payroll itself when it is opened or its folder or
// year changes. _ovAllExpenses is a copy from page load that Stock, Purchasing,
// the phone and other accounts never refresh, so it can still hold a row that is
// gone. The cost-move note ("changed after the month ended") is read with the
// figures, so it can't be newer than they are.
let _rptFresh = null;     // { expenses, payroll } from the latest read
let _rptFreshRun = 0;     // only the newest read may land
function _rptLoadFresh() {
    if (!currentUser) return;
    _rptShowScope(_rptScopePeriods());
    const run = ++_rptFreshRun;
    _rptState.noFigures = 'loading';
    _pcCostChanges = null;
    _pcCostChangesPromise = null;
    _rptClearFigures('Loading report data…');
    _rptShowLoading();
    const rowsOf = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));
    Promise.all([
        db.collection('expenses').where('userId', '==', _uid()).omit(_EXP_PHOTO_FIELDS).get(),
        db.collection('payroll').where('userId', '==', _uid()).omit('receiptImages').get()
    ]).then(([expenses, payroll]) => {
        if (run !== _rptFreshRun) return;
        _rptFresh = { expenses: rowsOf(expenses), payroll: rowsOf(payroll) };
        _rptState.noFigures = null;
        loadRptData();
    }).catch(err => {
        if (run !== _rptFreshRun) return;
        console.error('Reports fetch error:', err);
        _rptState.noFigures = 'failed';
        _rptClearFigures('Could not load the latest figures. Check your connection, then open Reports again.');
    });
}

function _rptForgetFresh() {
    _rptFreshRun++;
    _rptFresh = null;
    _rptState.noFigures = null;
}

// Print and CSV never run from figures that aren't on screen.
function _rptFiguresReady() {
    if (!_rptState.noFigures) return true;
    showExpNotif(_rptState.noFigures === 'loading'
        ? 'The latest figures are still loading. Try again in a moment.'
        : 'The latest figures did not load. Open Reports again first.', 'error');
    return false;
}

function _rptScopePeriods() {
    // Specific folder → ALL billing periods for that folder (any year).
    // All Folders → ALL billing periods across all years; year dropdown only affects chart labels.
    if (!_rptState.folderId) return expProjects; // all billing periods, all years
    const folderIds = _pcReportFolderIds(_rptState.folderId);
    return expProjects.filter(p => folderIds.has(p.folderId));
}

// Names what was chosen, whether or not its figures have arrived: a failed read
// must not sit beside the last folder's name.
function _rptShowScope(folderProjects) {
    const folderCount = _rptState.folderId ? 1 : new Set(folderProjects.map(p => p.folderId).filter(Boolean)).size;
    const projCount   = folderProjects.length;
    const folderLabel = _rptState.folderId
        ? (expFolders.find(f => f.id === _rptState.folderId)?.name || 'Folder')
        : 'Company-Wide';
    // Scope reads as a chip (COMPANY-WIDE / the folder name); the counts sit
    // beside it as quiet meta text.
    setText('rptScopeChip', folderLabel.toUpperCase());
    setText('rptCompanySub',
        `${projCount} project period${projCount!==1?'s':''} · ${folderCount} folder${folderCount!==1?'s':''}`);
}

function loadRptData() {
    if (!currentUser) return;
    if (_rptState.noFigures) return;
    _rptState.loading = true;
    _rptShowLoading();

    const folderProjects = _rptScopePeriods();
    const idSet = new Set(folderProjects.map(p => p.id));
    const ids   = Array.from(idSet);

    _rptShowScope(folderProjects);

    _rptState.projects = folderProjects;

    // Use Reports' own read (_rptLoadFresh); before one, the global cache or a fetch.
    // For specific folder: filter by projectId only.
    // For All Folders: same — no year filtering on expenses (all-time totals).
    const scopeFolders = _rptState.folderId ? _pcReportFolderIds(_rptState.folderId) : null;
    const inScope = e => idSet.has(e.projectId) || (!e.projectId && !!e.folderId && (!scopeFolders || scopeFolders.has(e.folderId)));
    const cachedExp = (_rptFresh ? _rptFresh.expenses : _ovAllExpenses).filter(inScope);
    const cachedPay = (_rptFresh ? _rptFresh.payroll : _ovAllPayroll).filter(p => idSet.has(p.projectId));

    if (_rptFresh || cachedExp.length || cachedPay.length) {
        _rptState.allExpenses = cachedExp;
        _rptState.allPayroll  = cachedPay;
        _rptState.loading = false;
        renderReportsDashboard();
        return;
    }

    // Cache empty — fetch from Firestore.
    // For All Folders: fetch ALL user expenses (avoids missing data in other-year billing periods).
    // For specific folder: fetch by billing period IDs.
    const allExp = [], allPay = [];
    const uid = _uid();
    const promises = [];

    if (!_rptState.folderId) {
        // All Folders: fetch all user expenses (no projectId restriction)
        promises.push(
            db.collection('expenses').where('userId', '==', uid).get()
              .then(snap => snap.docs.forEach(d => allExp.push({ id: d.id, ...d.data() })))
        );
        promises.push(
            db.collection('payroll').where('userId', '==', uid).get()
              .then(snap => snap.docs.forEach(d => allPay.push({ id: d.id, ...d.data() })))
        );
    } else {
        // Specific folder: fetch by billing period IDs (chunked)
        const chunks = [];
        for (let i = 0; i < ids.length; i += 30) chunks.push(ids.slice(i, i + 30));
        // …and the no-period rows tied to these projects themselves (0096).
        const fChunks = [];
        const fIds = Array.from(scopeFolders || []);
        for (let i = 0; i < fIds.length; i += 30) fChunks.push(fIds.slice(i, i + 30));
        fChunks.forEach(fChunk => promises.push(
            db.collection('expenses').where('folderId', 'in', fChunk).where('userId', '==', uid).get()
              .then(snap => snap.docs.forEach(d => { const e = { id: d.id, ...d.data() }; if (!e.projectId) allExp.push(e); }))
        ));
        chunks.forEach(chunk => {
            promises.push(
                db.collection('expenses').where('projectId', 'in', chunk).where('userId', '==', uid).get()
                  .then(snap => snap.docs.forEach(d => allExp.push({ id: d.id, ...d.data() })))
            );
            promises.push(
                db.collection('payroll').where('projectId', 'in', chunk).where('userId', '==', uid).get()
                  .then(snap => snap.docs.forEach(d => allPay.push({ id: d.id, ...d.data() })))
            );
        });
    }

    Promise.all(promises).then(() => {
        // Merge into global cache so future calls are instant
        allExp.forEach(e => { if (!_ovAllExpenses.find(x => x.id === e.id)) _ovAllExpenses.push(e); });
        allPay.forEach(p => { if (!_ovAllPayroll.find(x => x.id === p.id)) _ovAllPayroll.push(p); });

        _rptState.allExpenses = allExp;
        _rptState.allPayroll  = allPay;
        _rptState.loading = false;
        renderReportsDashboard();
    }).catch(err => {
        console.error('Reports fetch error:', err);
        _rptShowEmpty('Error loading report data. Please try again.');
        _rptState.loading = false;
    });
}

function _rptShowLoading() {
    const row = document.getElementById('rptKpiRow');
    if (row) row.innerHTML = '<div class="rpt-loading"><span class="rpt-spinner"></span>Loading report data…</div>';
    if (typeof rptbMessage === 'function') rptbMessage('<span class="rpt-spinner"></span> Loading report data…');
}

function _rptShowEmpty(msg) {
    const row = document.getElementById('rptKpiRow');
    if (row) row.innerHTML = `<div class="rpt-empty-state"><i data-lucide="bar-chart-2" class="rpt-empty-ico"></i><p>${msg}</p></div>`;
    const tbody = document.getElementById('rptSummaryTbody');
    if (tbody) tbody.innerHTML = `<tr><td colspan="8" class="exp-empty-row">${msg}</td></tr>`;
    Object.values(_rptCharts).forEach(c => { try { c.destroy(); } catch(e){} }); _rptCharts = {};
    if (typeof rptbMessage === 'function') rptbMessage(msg);
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// Everything the last visit drew: old figures must not sit under a loading or error message.
function _rptClearFigures(msg) {
    _rptShowEmpty(msg);
    ['rptAllocationReport', 'rptExpDetailTbody', 'rptPayDetailTbody'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = '';
    });
    if (expCharts.pie) { expCharts.pie.destroy(); delete expCharts.pie; }
}

function _rptAllTimeGroups() {
    // Build a single all-time group (no year filter) to match Budget Overview totals
    const allProjs = _rptState.folderId
        ? expProjects.filter(p => p.folderId === _rptState.folderId)
        : expProjects;
    const allProjIdSet  = new Set(allProjs.map(p => p.id));
    const _src2Exp = _ovAllExpenses.length ? _ovAllExpenses : expExpenses;
    const _src2Pay = _ovAllPayroll.length  ? _ovAllPayroll  : expPayroll;
    const allFolderSet  = _rptState.folderId ? _pcReportFolderIds(_rptState.folderId) : null;
    const allExps       = _src2Exp.filter(e => allProjIdSet.has(e.projectId)
        || (!e.projectId && !!e.folderId && (!allFolderSet || allFolderSet.has(e.folderId))));
    const allPay        = _src2Pay.filter(p => allProjIdSet.has(p.projectId));
    const clientProjs   = allProjs.filter(p => p.fundingType !== 'president');

    const budget     = clientProjs.reduce((s, p) => s + (parseFloat(p.monthlyBudget) || 0), 0);
    // Cover money is SPENDING — it is the same work, paid out of the company's own
    // pocket instead of the client's allocation, so it belongs in Materials and in
    // Labor like any other cost. The Cover figure is a SUBSET of these, reported
    // separately to answer "how much did we have to front", never a fourth bucket
    // added on top. `budget` above deliberately stays client-funded only, so
    // utilisation reads as "spend against what the client allocated".
    const mats       = allExps.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
    const labor      = allPay.reduce((s, p) => s + (parseFloat(p.totalSalary) || 0), 0);
    const totalSpent = mats + labor;
    const remaining  = budget - totalSpent;
    const usedPct    = budget > 0 ? (totalSpent / budget) * 100 : 0;
    const workers    = new Set(allPay.map(p => p.workerName || p.id));
    const totalContract = _rptState.folderId
        ? (expFolders.find(f => f.id === _rptState.folderId)?.totalBudget || 0)
        : expFolders.reduce((s, f) => s + (f.totalBudget || 0), 0);

    function _st(pct) {
        if (pct > 100) return 'danger';
        if (pct > 85)  return 'warning';
        if (pct > 60)  return 'ontrack';
        return 'healthy';
    }

    return [{ label: 'All Time', shortLabel: 'All', months: _MONTHS,
        contractValue: totalContract, budget, mats, labor, totalSpent, remaining, usedPct,
        txCount: allExps.length, workerCount: workers.size, status: _st(usedPct) }];
}

// Every report surface consumes these actuals and the shared allocation engine.
let _pcReportOverheadPromise = null;
let _pcReportOverheadUnsub = null;
let _pcReportOverheadGeneration = 0;
function _pcEnsureReportOverhead(onReady) {
    if (!_pcIsOwner() || _rptOvhdRows !== null) return false;
    const generation = _pcReportOverheadGeneration;
    if (!_pcReportOverheadPromise) {
        _pcReportOverheadPromise = new Promise((resolve, reject) => {
            _pcReportOverheadUnsub = db.collection('overheadExpenses').where('userId', '==', _uid()).onSnapshot(snap => {
                if (generation !== _pcReportOverheadGeneration) return;
                const loaded = _rptOvhdRows !== null;
                _rptOvhdRows = snap.docs.map(d => ({ id:d.id, ...d.data() }));
                resolve();
                if (loaded) {
                    mvpRenderOverviewFolderGrid();
                    _pcRefreshReportViews();
                }
            }, err => {
                if (generation !== _pcReportOverheadGeneration) return;
                if (_pcReportOverheadUnsub) _pcReportOverheadUnsub();
                _pcReportOverheadUnsub = null;
                _pcReportOverheadPromise = null;
                reject(err);
            });
        });
    }
    _pcReportOverheadPromise.then(() => { if (generation === _pcReportOverheadGeneration) onReady(); }).catch(err => {
        console.error('Report overhead fetch:', err);
        showExpNotif('Could not load project overhead. Try again before exporting.', 'error');
    });
    return true;
}

function _pcReportFolderIds(folderId) {
    const ids = new Set(folderId ? [folderId] : expFolders.map(f => f.id));
    let added = true;
    while (added) {
        added = false;
        expFolders.forEach(f => {
            if (ids.has(f.parentFolderId) && !ids.has(f.id)) { ids.add(f.id); added = true; }
        });
    }
    return ids;
}

function _pcReportModel(folderId, options = {}) {
    const folders = _pcReportFolderIds(folderId);
    const periods = expProjects.filter(p => options.projectId ? p.id === options.projectId : folders.has(p.folderId));
    const owner = _pcIsOwner();
    const label = p => p.name || [p.month, p.year].filter(Boolean).join(' ');
    const sum = (rows, key) => rows.reduce((s, r) => s + (Number(r[key]) || 0), 0);
    const periodDate = p => new Date(Number(p.year), _MONTHS.indexOf(p.month), 1);
    const inWindow = date => !options.start || (date >= options.start && date < options.end);
    const belongs = (row, key) => {
        const p = periods.find(p => p.id === row.projectId);
        return p && inWindow(row[key] ? new Date(row[key]) : periodDate(p));
    };
    const expSource = options.expenses || (_ovAllExpenses.length ? _ovAllExpenses : expExpenses);
    const expenses = expSource.filter(e => belongs(e, 'dateTime'));
    // A purchase on a project with NO billing period (0096): tied to the project,
    // Cover material, in no period's envelope — like Unallocated Indirect.
    const noPeriodRows = options.projectId ? [] : expSource.filter(e => !e.projectId && folders.has(e.folderId)
        && inWindow(new Date(e.dateTime || '')));
    const payroll = (options.payroll || (_ovAllPayroll.length ? _ovAllPayroll : expPayroll)).filter(p => belongs(p, 'paymentDate'));
    const overheadSource = _rptOvhdRows || [];
    const overheadRows = overheadSource.filter(e => !e.deletedAt && e.scope !== 'company' && folders.has(e.folderId)
        && inWindow(new Date(e.date || e.dateTime || '')));
    const assignedTo = (e, p) => e.billingPeriodId === p.id && e.folderId === p.folderId;
    const rows = periods.map(p => {
        const assigned = overheadRows.filter(e => assignedTo(e, p));
        const exps = expenses.filter(e => e.projectId === p.id);
        const pay = payroll.filter(r => r.projectId === p.id);
        const actual = pcActualsForPeriod(p.id, pay, exps, assigned, _rptIsOverheadPay);
        const mats = sum(exps, 'amount');
        const labor = sum(pay.filter(r => !_rptIsOverheadPay(r)), 'totalSalary');
        const overhead = actual.indirectActual;
        const cover = p.fundingType === 'president';
        let base = inWindow(periodDate(p)) ? (Number(p.monthlyBudget) || 0) : 0;
        if (options.prorate && options.start) {
            const start = periodDate(p), end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
            const days = Math.max(0, (Math.min(end, options.end) - Math.max(start, options.start)) / 86400000);
            base = (Number(p.monthlyBudget) || 0) * days / new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
        }
        const budget = cover ? 0 : base;
        const allocation = cover || !owner ? null : pcPeriodAllocationView(budget, _pcAllocationMap[p.id], actual.directActual, actual.indirectActual);
        const totalSpent = mats + labor + overhead;
        return { id:p.id, folderId:p.folderId, label:label(p), budget, mats, labor, overhead, totalSpent,
            remaining:budget - totalSpent, usedPct:budget > 0 ? totalSpent / budget * 100 : 0,
            cover:cover ? totalSpent : sum(exps.filter(e => e.coverExpense), 'amount'), allocation,
            status:cover ? 'Cover Expenses' : allocation ? 'Configured' : 'Allocation not configured',
            txCount:exps.length, workerCount:new Set(pay.map(r => r.workerName || r.id)).size,
            included:!options.start || inWindow(periodDate(p)) || budget > 0 || totalSpent !== 0 };
    }).filter(r => r.included);
    if (!owner) return { rows:rows.map(r => ({ id:r.id, label:r.label, folderId:r.folderId,
        status:r.status === 'Cover Expenses' ? r.status : 'Billing Period' })), totals:null, allocation:null,
        expenses:[], payroll:[], overheadRows:[] };
    // A stale or cross-folder link remains on its job, but consumes no period envelope.
    const unallocatedRows = options.projectId ? [] : overheadRows.filter(e =>
        !expProjects.some(p => assignedTo(e, p)));
    const unallocatedIndirect = sum(unallocatedRows, 'amount');
    const noPeriodMaterial = sum(noPeriodRows, 'amount');
    const totals = { label:'TOTAL', budget:sum(rows, 'budget'), mats:sum(rows, 'mats') + noPeriodMaterial, labor:sum(rows, 'labor'),
        overhead:sum(rows, 'overhead') + unallocatedIndirect, totalSpent:sum(rows, 'totalSpent') + unallocatedIndirect + noPeriodMaterial,
        unallocatedIndirect, noPeriodMaterial, cover:sum(rows, 'cover') + noPeriodMaterial, txCount:expenses.length + noPeriodRows.length,
        workerCount:new Set(payroll.map(p => p.workerName || p.id)).size };
    totals.remaining = totals.budget - totals.totalSpent;
    totals.usedPct = totals.budget > 0 ? totals.totalSpent / totals.budget * 100 : 0;
    const allocation = pcProjectAllocationRollup(rows.map(r => r.allocation), unallocatedIndirect, 0, true);
    allocation.configuredCount = rows.filter(r => r.allocation).length;
    allocation.legacyCount = rows.filter(r => r.status === 'Allocation not configured').length;
    // byDate: the model is windowed (a year or shorter) — its costs are counted by
    // date and its allocations by the month raised, so a row's balance is not the
    // billing's Fund balance and contract − allocated is not cumulative.
    return { byDate: !!options.start, rows, totals, allocation, expenses: expenses.concat(noPeriodRows), payroll, overheadRows: options.projectId
        ? overheadRows.filter(e => periods.some(p => assignedTo(e, p))) : overheadRows };
}

function _pcDashboardReport() {
    const year = Number(_rptState.year);
    const allTime = _rptState.period === 'annual';
    const scope = { start:allTime ? null : new Date(year, 0, 1), end:new Date(year + 1, 0, 1),
        expenses:_rptState.allExpenses, payroll:_rptState.allPayroll };
    const model = _pcReportModel(_rptState.folderId, scope);
    let windows;
    if (allTime) windows = [{ label:'All Time', shortLabel:'All', months:_MONTHS, start:null, end:null }];
    else if (_rptState.period === 'weekly') windows = _getWeeksInYear(year).map(w => ({
        label:'Wk ' + w.num + ' · ' + _fmtDateShort(w.start), shortLabel:'W' + w.num, months:[], start:w.start,
        end:new Date(w.end.getFullYear(), w.end.getMonth(), w.end.getDate() + 1), prorate:true }));
    else {
        const size = _rptState.period === 'semi' ? 6 : _rptState.period === 'quarterly' ? 3 : 1;
        windows = Array.from({ length:12 / size }, (_, i) => ({
            label:(size === 1 ? _MONTHS[i] : (size === 3 ? 'Q' : 'H') + (i + 1)) + ' ' + year,
            shortLabel:size === 1 ? _MON3[i] : (size === 3 ? 'Q' : 'H') + (i + 1),
            months:_MONTHS.slice(i * size, (i + 1) * size), start:new Date(year, i * size, 1), end:new Date(year, (i + 1) * size, 1) }));
    }
    const groups = windows.map(w => {
        const groupModel = allTime ? model : _pcReportModel(_rptState.folderId, { ...scope, ...w });
        const t = groupModel.totals || {};
        return { ...w, ...t, label:w.label, model:groupModel,
            status:t.usedPct > 100 ? 'danger' : t.usedPct > 85 ? 'warning' : t.usedPct > 60 ? 'ontrack' : 'healthy' };
    });
    return { model, groups, label:allTime ? 'All Time' : String(year) };
}

function _pcReportMoney(value) { return value == null ? '' : '₱' + formatNum(value); }
// Allocated − Spent on the Reports dashboard: on All Time it is the project's
// Total Allocation Remaining; for a year or a shorter
// window the costs are counted BY DATE, so it is named that way — kept apart
// from the billing-period Fund balance (by period id). Spec 2026-11-14 §3.4.
function _pcReportBalanceLabel() {
    return _rptState.period === 'annual' ? PF_LABELS.totalRemaining : PF_LABELS.byDateRemaining;
}
function _pcReportCells(row) {
    const a = row.allocation;
    return [row.label, row.budget, row.mats, row.labor, row.overhead, row.totalSpent, row.remaining,
        a ? a.directBudget : null, a ? a.directActual : null, a ? a.directRemaining : null,
        a ? a.indirectBudget : null, a ? a.indirectActual : null, a ? a.indirectRemaining : null,
        a ? a.targetMarginReserve : null, row.status || ''];
}
const _PC_REPORT_HEADERS = ['Billing Period','Fund Allocated','Materials','Labor','Overhead','Spent','Fund balance',
    'Planned Direct','Actual Direct','Direct Variance','Planned Indirect','Actual Indirect','Indirect Variance','Target Margin Reserve','Allocation Status'];
// The balance column is a billing's Fund balance only when the report covers all
// time; in a windowed (by-date) report it is named for what it is.
function _pcReportHeaders(byDate) {
    return _PC_REPORT_HEADERS.map((h, i) => i === 6 && byDate ? PF_LABELS.byDateRemaining : h);
}

function _pcReportTable(headers, rows, caption) {
    return '<div class="pc-report-scroll" role="region" aria-label="' + _mvpEsc(caption) + '" tabindex="0"><table class="pc-report-table">'
        + '<caption>' + _mvpEsc(caption) + '</caption><thead><tr>' + headers.map(h => '<th scope="col">' + _mvpEsc(h) + '</th>').join('')
        + '</tr></thead><tbody>' + rows.map(cells => '<tr>' + cells.map((v, i) => (i ? '<td>' : '<th scope="row">')
            + _mvpEsc(typeof v === 'number' ? _pcReportMoney(v) : v == null ? '' : v) + (i ? '</td>' : '</th>')).join('') + '</tr>').join('')
        + '</tbody></table></div>';
}

function _pcAllocationReportHtml(model) {
    if (!_pcIsOwner() || !model.totals) return '';
    const totalAllocation = model.allocation.configuredCount ? { ...model.allocation,
        directRemaining:model.allocation.directBudget - model.allocation.directActual,
        indirectRemaining:model.allocation.indirectBudget - model.allocation.indirectActual } : null;
    const rows = model.rows.map(_pcReportCells);
    if (model.totals.unallocatedIndirect) rows.push(_pcReportCells({ label:'Unallocated Indirect',
        overhead:model.totals.unallocatedIndirect, totalSpent:model.totals.unallocatedIndirect,
        remaining:-model.totals.unallocatedIndirect, allocation:null, status:'Unallocated Indirect' }));
    if (model.totals.noPeriodMaterial) rows.push(_pcReportCells({ label:'No billing period (Cover)',
        mats:model.totals.noPeriodMaterial, totalSpent:model.totals.noPeriodMaterial,
        remaining:-model.totals.noPeriodMaterial, allocation:null, status:_pcNoPeriodStatus(model.expenses) }));
    rows.push(_pcReportCells({ ...model.totals, allocation:totalAllocation, status:model.allocation.legacyCount ? 'Allocation not configured: ' + model.allocation.legacyCount : '' }));
    return _pcReportTable(_pcReportHeaders(model.byDate), rows, 'Billing Allocation Performance')
        + '<p class="pc-report-note">Target Margin Reserve: planning only. Variance = planned minus actual. Cover Expenses are included above.</p>';
}

function _pcPeriodAllocationHtml(row) {
    if (!_pcIsOwner()) return '';
    const a = row.allocation;
    if (!a) return '<p class="pc-report-note">' + _mvpEsc(row.status) + '</p>';
    return _pcReportTable(['Allocation','Planned','Actual','Variance'], [
        ['Direct',a.directBudget,a.directActual,a.directRemaining], ['Indirect',a.indirectBudget,a.indirectActual,a.indirectRemaining],
        ['Target Margin Reserve',a.targetMarginReserve,null,null]], 'Billing Allocation');
}

// A billing period changed by a stock cost move AFTER its month ended
// (WorkMate Stage 4, Q11) — approvals AND reversals. They come from the
// server's lasting log of cost-move rows (0109's rec_cost_row_log, through
// rec_bills in js/reconciliation-admin.js): a reversal deletes its expense
// rows, so the rows alone could never say that a month changed again. The
// figures stay today's; the note says what changed later and when, so an
// older printout can be matched. Display only: no total reads it.
let _pcCostChanges = null;          // null until loaded for this Reports visit
let _pcCostChangesPromise = null;
function _pcEnsureCostChanges(onReady) {
    if (!_pcIsOwner() || _pcCostChanges !== null || !window.ReconciliationAdmin || !window.ReconciliationAdmin.costChanges) return false;
    if (!_pcCostChangesPromise) {
        _pcCostChangesPromise = window.ReconciliationAdmin.costChanges().then(list => { _pcCostChanges = list || []; }).catch(err => {
            console.warn('Report cost-move history:', err);
            _pcCostChanges = [];
            showExpNotif('Could not load the stock cost-move history for the Reports notes.', 'error');
        });
    }
    _pcCostChangesPromise.then(onReady);
    return true;
}
// changes: rec_bills' items ({cost_move_id, change, at, item, from, to,
// sides: [{period_id, amount}]}); periods: the report's billing periods.
function _pcLateCostMoveNotes(changes, periods) {
    const byId = new Map((periods || []).map(p => [p.id, p]));
    const out = new Map();
    (changes || []).forEach(b => (b.sides || []).forEach(s => {
        const p = byId.get(s.period_id);
        const m = p ? _MONTHS.indexOf(p.month) : -1;
        if (m < 0 || !Number(p.year) || !b.at) return;
        const at = new Date(b.at);
        if (isNaN(at) || at < new Date(Number(p.year), m + 1, 1)) return;
        // Local parts — PH is UTC+8.
        const day = at.getFullYear() + '-' + String(at.getMonth() + 1).padStart(2, '0') + '-' + String(at.getDate()).padStart(2, '0');
        const key = p.id + '|' + b.cost_move_id + '|' + b.change + '|' + day;
        const n = out.get(key) || { period: p.name || [p.month, p.year].filter(Boolean).join(' '), day, at, change: b.change, amount: 0,
                                    what: [b.item, (b.from || '') + ' → ' + (b.to || '')].filter(Boolean).join(': ') };
        n.amount = Math.round((n.amount + (Number(s.amount) || 0)) * 100) / 100;
        out.set(key, n);
    }));
    return [...out.values()].sort((a, b) => a.at - b.at);
}
function _pcLateCostMoveHtml(folderId) {
    if (!_pcIsOwner()) return '';
    const folders = _pcReportFolderIds(folderId);
    const notes = _pcLateCostMoveNotes(_pcCostChanges, expProjects.filter(p => folders.has(p.folderId)));
    if (!notes.length) return '';
    return '<div class="pc-report-note"><strong>Changed after the month ended</strong> — the figures above are today\'s.'
        + notes.map(n => '<div>' + _mvpEsc(n.period) + ': changed ' + (n.change === 'reversed' ? 'again ' : '')
            + _mvpEsc(n.at.toLocaleDateString('en-PH', { year:'numeric', month:'short', day:'numeric' }))
            + (n.change === 'reversed' ? ' — a stock cost move was reversed: ' : ' by a stock cost move: ')
            + _mvpEsc((n.amount < 0 ? '−' : '+') + '₱' + formatNum(Math.abs(n.amount))) + (n.what ? ' (' + _mvpEsc(n.what) + ')' : '')
            + '</div>').join('') + '</div>';
}

function renderReportsDashboard() {
    if (_pcEnsureReportOverhead(renderReportsDashboard)) return;
    if (_pcEnsureCostChanges(renderReportsDashboard)) return;
    if (_rptState.noFigures) return;
    const report = _pcDashboardReport();
    _rptRenderKPIs(report.model);
    _rptRenderTable(report.groups, report.model);
    const allocation = document.getElementById('rptAllocationReport');
    if (allocation) allocation.innerHTML = _pcAllocationReportHtml(report.model) + _pcLateCostMoveHtml(_rptState.folderId);
    const owner = _pcIsOwner();
    ['rptTrendChart', 'rptBudgetVsActualChart', 'expCategoryChart'].forEach(id => {
        const canvas = document.getElementById(id);
        if (canvas) canvas.style.display = owner ? '' : 'none';
    });
    if (owner) {
        _rptRenderTrendChart(report.groups);
        _rptRenderBvaChart(report.groups);
        _rptRenderCompositionChart(report.model);
        _rptRenderCategoryChart(report.model);
    } else {
        Object.values(_rptCharts).forEach(c => { try { c.destroy(); } catch (e) {} });
        _rptCharts = {};
        if (expCharts.pie) { expCharts.pie.destroy(); delete expCharts.pie; }
    }
    _rptRenderDetailTables(report.model);
    // The screen the person sees (js/reports-breakdown.js); the code above keeps the totals, print and CSV.
    if (typeof rptbRender === 'function') rptbRender();
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// ════════════════════════════════════════════════════════════
// PERIOD GROUPING ENGINE
// ════════════════════════════════════════════════════════════
const _MONTHS = ['January','February','March','April','May','June',
                 'July','August','September','October','November','December'];
const _MON3   = _MONTHS.map(m => m.substring(0,3));

function _computePeriodGroups(period, year, projects, expenses, payroll) {
    // Group projects by month name — support multiple billing periods per month
    const projsByMonth = {};
    projects.forEach(p => {
        if (!projsByMonth[p.month]) projsByMonth[p.month] = [];
        projsByMonth[p.month].push(p);
    });

    const expByProj = {}, payByProj = {};
    projects.forEach(p => { expByProj[p.id] = []; payByProj[p.id] = []; });
    expenses.forEach(e => { if (expByProj[e.projectId]) expByProj[e.projectId].push(e); });
    payroll.forEach(p => { if (payByProj[p.projectId]) payByProj[p.projectId].push(p); });

    function _sumMonths(monthNames) {
        let budget = 0, mats = 0, labor = 0, tx = 0;
        const workers = new Set();
        monthNames.forEach(mo => {
            (projsByMonth[mo] || []).forEach(proj => {
                budget += proj.monthlyBudget || 0;
                (expByProj[proj.id] || []).forEach(e => { mats += e.amount || 0; tx++; });
                (payByProj[proj.id] || []).forEach(p => { labor += p.totalSalary || 0; workers.add(p.workerName || p.id); });
            });
        });
        const totalSpent = mats + labor;
        const remaining  = budget - totalSpent;
        const usedPct    = budget > 0 ? (totalSpent / budget) * 100 : 0;
        return { budget, mats, labor, totalSpent, remaining, usedPct, txCount: tx, workerCount: workers.size };
    }

    function _status(pct) {
        if (pct > 100) return 'danger';
        if (pct > 85)  return 'warning';
        if (pct > 60)  return 'ontrack';
        return 'healthy';
    }

    switch (period) {

        case 'annual': {
            const d = _sumMonths(_MONTHS);
            const totalContract = expFolders.reduce((s, f) => s + (f.totalBudget || 0), 0);
            return [{ label: `FY ${year}`, shortLabel: `${year}`, months: _MONTHS,
                contractValue: totalContract, ...d, status: _status(d.usedPct) }];
        }

        case 'semi': {
            return [
                { label:`H1 ${year}`, shortLabel:'H1', months:_MONTHS.slice(0,6)  },
                { label:`H2 ${year}`, shortLabel:'H2', months:_MONTHS.slice(6,12) }
            ].map(h => ({ ...h, ..._sumMonths(h.months), status: _status(_sumMonths(h.months).usedPct) }));
        }

        case 'quarterly': {
            return [
                { label:`Q1 ${year}`, shortLabel:'Q1', months:_MONTHS.slice(0,3) },
                { label:`Q2 ${year}`, shortLabel:'Q2', months:_MONTHS.slice(3,6) },
                { label:`Q3 ${year}`, shortLabel:'Q3', months:_MONTHS.slice(6,9) },
                { label:`Q4 ${year}`, shortLabel:'Q4', months:_MONTHS.slice(9,12) }
            ].map(q => ({ ...q, ..._sumMonths(q.months), status: _status(_sumMonths(q.months).usedPct) }));
        }

        case 'monthly': {
            return _MONTHS.map((mo, i) => {
                const d = _sumMonths([mo]);
                return { label:`${mo} ${year}`, shortLabel:_MON3[i], months:[mo], ...d, status:_status(d.usedPct) };
            });
        }

        case 'weekly': {
            const weeks = _getWeeksInYear(year);
            return weeks.map(wk => {
                let budget = 0, mats = 0, labor = 0, tx = 0;
                const workers = new Set();

                expenses.forEach(e => {
                    if (!e.dateTime) return;
                    const d = new Date(e.dateTime);
                    if (d >= wk.start && d <= wk.end) { mats += e.amount || 0; tx++; }
                });
                payroll.forEach(p => {
                    if (!p.paymentDate) return;
                    const d = new Date(p.paymentDate);
                    if (d >= wk.start && d <= wk.end) { labor += p.totalSalary || 0; workers.add(p.workerName || p.id); }
                });

                // Prorate monthly budget across this week's days
                for (let day = new Date(wk.start); day <= wk.end; day.setDate(day.getDate() + 1)) {
                    const mo = _MONTHS[day.getMonth()];
                    const monthProjs = projsByMonth[mo] || [];
                    if (!monthProjs.length) continue;
                    const daysInMo = new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
                    monthProjs.forEach(proj => { budget += (proj.monthlyBudget || 0) / daysInMo; });
                }

                const totalSpent = mats + labor;
                const remaining  = Math.round(budget) - totalSpent;
                const usedPct    = budget > 0 ? (totalSpent / budget) * 100 : 0;
                return {
                    label: `Wk ${wk.num} · ${_fmtDateShort(wk.start)}`,
                    shortLabel: `W${wk.num}`,
                    months: [],
                    budget: Math.round(budget), mats, labor, totalSpent,
                    remaining, usedPct, txCount: tx, workerCount: workers.size,
                    status: _status(usedPct)
                };
            }).filter(w => w.budget > 0 || w.totalSpent > 0);
        }

        default: return [];
    }
}

function _getWeeksInYear(year) {
    const weeks = [];
    // Monday of the first ISO week that contains Jan 4
    let d = new Date(year, 0, 4);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    let num = 1;
    while (true) {
        const start = new Date(d);
        const end   = new Date(d); end.setDate(end.getDate() + 6);
        // Only include weeks that overlap with the target year
        if (start.getFullYear() > year) break;
        if (end.getFullYear() >= year && start.getFullYear() <= year) {
            const cs = start.getFullYear() < year ? new Date(year, 0, 1) : start;
            const ce = end.getFullYear()   > year ? new Date(year, 11,31) : end;
            weeks.push({ num, start: cs, end: ce });
        }
        d.setDate(d.getDate() + 7); num++;
        if (num > 55) break;
    }
    return weeks;
}

function _fmtDateShort(d) {
    return new Date(d).toLocaleDateString('en-PH', { month:'short', day:'numeric' });
}

// ════════════════════════════════════════════════════════════
// REPORT KPI CARDS
// ════════════════════════════════════════════════════════════
// Overhead expenses cache for the report (fetched once per session).
// null = not fetched yet; the KPI renderer kicks off the fetch and re-renders
// itself when the rows arrive.
let _rptOvhdRows = null;
let _rptOvhdFetching = false;

// A payroll row that belongs to OVERHEAD, not Labor: indirect pay, or the
// statutory burden of an indirect worker. Delegates to overhead-module's
// classifier (single source of truth, incl. the legacy keyword fallback).
function _rptIsOverheadPay(p) {
    if (typeof _ovhdIsIndirectPay === 'function') return _ovhdIsIndirectPay(p);
    if (p.laborType === 'indirect') return true;
    if (p.laborType === 'liability') return p.liabilityFor === 'indirect';
    return false;
}

function _rptRenderKPIs(model) {
    const row = document.getElementById('rptKpiRow');
    if (!row) return;
    if (!_pcIsOwner() || !model.totals) { row.innerHTML = ''; row.style.display = 'none'; return; }
    row.style.display = '';
    const t = model.totals;
    const contract = expFolders.filter(f => _pcReportFolderIds(_rptState.folderId).has(f.id))
        .reduce((s, f) => s + (Number(f.totalBudget) || 0), 0);
    const cards = [['Project Budget',contract], ['Fund Allocated',t.budget], ['Materials',t.mats],
        ['Labor',t.labor], ['Overhead',t.overhead], ['Total Fund Spent',t.totalSpent],
        [_pcReportBalanceLabel(),t.remaining], ['Cover Expenses',t.cover]];
    row.innerHTML = '<div class="rpt-grid rpt-grid-4">' + cards.map(([label, value]) =>
        '<div class="rpt-kpi-card"><div class="rpt-kpi-label">' + label + '</div><div class="rpt-kpi-val">'
        + _pcReportMoney(value) + '</div>' + (label === 'Cover Expenses'
            ? '<div class="rpt-kpi-sub">included above</div>' : '') + '</div>').join('') + '</div>';
}

// ════════════════════════════════════════════════════════════
// REPORT CHARTS
// ════════════════════════════════════════════════════════════
function _rptRenderTrendChart(groups) {
    const ctx = document.getElementById('rptTrendChart');
    if (!ctx) return;
    const labels     = groups.map(g => g.shortLabel);
    const matsData   = groups.map(g => g.mats);
    const laborData  = groups.map(g => g.labor);
    const budgetData = groups.map(g => g.budget);

    const titleMap = { weekly:'Weekly Spending Trend', monthly:'Monthly Spending Trend',
        quarterly:'Quarterly Spending Trend', semi:'Semi-Annual Spending Trend', annual:'Annual Overview' };
    setText('rptTrendTitle',    titleMap[_rptState.period] || 'Spending Trend');
    setText('rptTrendSubtitle', 'Materials, Labor and Overhead · dashed line = allocated budget');

    if (_rptCharts.trend) _rptCharts.trend.destroy();
    _rptCharts.trend = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [
                { label:'Materials & Costs', data:matsData,
                  backgroundColor:'#157a52', borderWidth:0,
                  borderRadius:5, stack:'spend' },
                { label:'Labor & Payroll',   data:laborData,
                  backgroundColor:'#7f9cb0', borderWidth:0,
                  borderRadius:5, stack:'spend' },
                { label:'Overhead', data:groups.map(g => g.overhead),
                  backgroundColor:'#c8a45a', borderWidth:0,
                  borderRadius:5, stack:'spend' },
                { label:'Budget Allocated',  data:budgetData, type:'line',
                  borderColor:'#c39e8b', backgroundColor:'transparent',
                  borderWidth:2, borderDash:[6,4], pointBackgroundColor:'#c39e8b',
                  pointRadius:3, tension:0.35 }
            ]
        },
        options: {
            responsive:true, maintainAspectRatio:false,
            font:{ family:"'IBM Plex Sans', system-ui, sans-serif" },
            plugins: {
                legend:{ position:'bottom', labels:{ font:{size:11}, padding:12, usePointStyle:true, pointStyle:'rectRounded' }},
                tooltip:{ callbacks:{ label: c => ` ${c.dataset.label}: ₱${formatNum(c.parsed.y)}` }}
            },
            scales: {
                x:{ stacked:true, grid:{display:false}, ticks:{ font:{size:11}, color:'#9b9a94' } },
                y:{ stacked:false, beginAtZero:true,
                    ticks:{ callback: v => '₱'+formatNum(v), font:{size:10}, color:'#9b9a94' },
                    grid:{ color:'rgba(0,0,0,0.04)' }, border:{display:false} }
            }
        }
    });
}

function _pcReportCategories(expenses, labor, overhead) {
    const categories = new Map();
    expenses.forEach(e => {
        const label = e.category || 'Uncategorized';
        categories.set(label, (categories.get(label) || 0) + (Number(e.amount) || 0));
    });
    // Synthetic cost buckets must never overwrite a user's expense category.
    return Array.from(categories, ([label, amount]) => ({ label, amount }))
        .concat([{ label:'Labor', amount:labor }, { label:'Overhead', amount:overhead }])
        .filter(item => item.amount !== 0);
}

function _rptRenderCompositionChart(model) {
    const ctx = document.getElementById('rptCompositionChart');
    if (!ctx) return;
    const categories = _pcReportCategories(model.expenses, model.totals.labor, model.totals.overhead);
    const labels = categories.map(item => item.label);
    const data = categories.map(item => item.amount);
    const RPT_DONUT = ['#157a52','#7f9cb0','#c8a45a','#9fb98a','#d3cdc2','#b0907f','#a8a79f'];
    const colors = labels.map((k,i) => k==='Payroll' ? '#7f9cb0' : RPT_DONUT[i % RPT_DONUT.length]);
    if (_rptCharts.comp) _rptCharts.comp.destroy();
    _rptCharts.comp = new Chart(ctx, {
        type:'doughnut',
        data:{ labels, datasets:[{ data, backgroundColor:colors, borderWidth:3, borderColor:'#fff' }]},
        options:{
            responsive:true, maintainAspectRatio:false, cutout:'64%',
            font:{ family:"'IBM Plex Sans', system-ui, sans-serif" },
            plugins:{
                legend:{position:'bottom',labels:{font:{size:11},padding:10,usePointStyle:true,pointStyle:'rectRounded'}},
                tooltip:{callbacks:{label:c=>` ₱${formatNum(c.parsed)} (${((c.parsed/c.chart.getDatasetMeta(0).total)*100).toFixed(1)}%)`}}
            }
        }
    });
}

function _rptRenderBvaChart(groups) {
    const ctx = document.getElementById('rptBudgetVsActualChart');
    if (!ctx) return;
    const filtered = groups.filter(g => g.budget > 0 || g.totalSpent > 0);
    if (_rptCharts.bva) _rptCharts.bva.destroy();
    _rptCharts.bva = new Chart(ctx, {
        type:'bar',
        data:{
            labels: filtered.map(g => g.shortLabel),
            datasets:[
                { label:'Budget',       data:filtered.map(g => g.budget),
                  backgroundColor:'#cdd7cf', borderWidth:0, borderRadius:4 },
                { label:'Actual Spend', data:filtered.map(g => g.totalSpent),
                  backgroundColor:filtered.map(g => g.totalSpent > g.budget ? '#c0564a' : '#157a52'),
                  borderWidth:0, borderRadius:4 }
            ]
        },
        options:{
            responsive:true, maintainAspectRatio:false,
            font:{ family:"'IBM Plex Sans', system-ui, sans-serif" },
            plugins:{
                legend:{position:'bottom',labels:{font:{size:11},padding:12,usePointStyle:true,pointStyle:'rectRounded'}},
                tooltip:{callbacks:{label:c=>` ${c.dataset.label}: ₱${formatNum(c.parsed.y)}`}}
            },
            scales:{
                x:{grid:{display:false}, ticks:{font:{size:11},color:'#9b9a94'}},
                y:{beginAtZero:true, ticks:{callback:v=>'₱'+formatNum(v),font:{size:10},color:'#9b9a94'}, grid:{color:'rgba(0,0,0,0.04)'}, border:{display:false}}
            }
        }
    });
}

function _rptRenderCategoryChart(model) {
    const ctx = document.getElementById('expCategoryChart');
    if (!ctx) return;
    const categories = _pcReportCategories(model.expenses, model.totals.labor, model.totals.overhead);
    const labels = categories.map(item => item.label);
    const data = categories.map(item => item.amount);
    const RPT_DONUT = ['#157a52','#7f9cb0','#c8a45a','#9fb98a','#d3cdc2','#b0907f','#a8a79f'];
    const bgColors = labels.map((k,i) => k==='Payroll' ? '#7f9cb0' : RPT_DONUT[i % RPT_DONUT.length]);
    if (expCharts.pie) expCharts.pie.destroy();
    expCharts.pie = new Chart(ctx, {
        type:'doughnut',
        data:{ labels, datasets:[{ data, backgroundColor:bgColors, borderWidth:3, borderColor:'#fff' }]},
        options:{
            responsive:true, maintainAspectRatio:false, cutout:'64%',
            font:{ family:"'IBM Plex Sans', system-ui, sans-serif" },
            plugins:{
                legend:{position:'bottom',labels:{font:{size:11},padding:12,usePointStyle:true,pointStyle:'rectRounded'}},
                tooltip:{callbacks:{label:c=>` ₱${formatNum(c.parsed)} (${((c.parsed/c.chart.getDatasetMeta(0).total)*100).toFixed(1)}%)`}}
            }
        }
    });
}

// ════════════════════════════════════════════════════════════
// REPORT TABLE
// ════════════════════════════════════════════════════════════
function _rptRenderTable(groups, model) {
    const tbody = document.getElementById('rptSummaryTbody');
    if (!tbody) return;
    const owner = _pcIsOwner();
    const rows = owner ? groups.filter(g => g.budget || g.totalSpent).concat([model.totals]) : groups;
    const headers = ['Period','Fund Allocated','Materials','Labor','Overhead','Spent',PF_LABELS.byDateRemaining,'Utilized'];
    const head = document.getElementById('rptSummaryHead');
    if (head) head.innerHTML = '<tr>' + (owner ? headers : ['Period']).map(h => '<th scope="col">' + h + '</th>').join('') + '</tr>';
    tbody.innerHTML = rows.map(g => '<tr><th scope="row">' + _mvpEsc(g.label) + '</th>'
        + (owner ? [g.budget,g.mats,g.labor,g.overhead,g.totalSpent,g.remaining].map(n => '<td>' + _pcReportMoney(n) + '</td>').join('')
            + '<td>' + g.usedPct.toFixed(1) + '%</td>' : '') + '</tr>').join('');
}

// ════════════════════════════════════════════════════════════
// CSV EXPORT
// ════════════════════════════════════════════════════════════
// One expense split across billing periods is ONE line in the Reports detail,
// CSV and print (expense-split-rows.js). Display only — the period summaries
// above them still add every part.
function _expListRows(rows) {
    return typeof expGroupSplitRows === 'function' ? expGroupSplitRows(rows) : rows;
}
function _expPeriodCell(r, labelOf) {
    return typeof expSplitPeriodLabel === 'function' ? expSplitPeriodLabel(r, labelOf) : (labelOf(r.projectId) || '');
}

function exportRptTable() {
    if (!_rptFiguresReady()) return;
    if (_pcEnsureReportOverhead(exportRptTable)) return;
    const report = _pcDashboardReport();
    const model = report.model;
    const csvRow = values => values.map(v => {
        let text = v == null ? '' : typeof v === 'number' ? v.toFixed(2) : String(v);
        if (typeof v !== 'number' && /^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
    }).join(',');
    const rows = [['PERIOD SUMMARY']];
    if (_pcIsOwner()) {
        rows.push(['Period','Fund Allocated','Materials','Labor','Overhead','Spent',PF_LABELS.byDateRemaining,'Utilized']);
        report.groups.filter(g => g.budget || g.totalSpent).concat([model.totals]).forEach(g => rows.push([
            g.label,g.budget,g.mats,g.labor,g.overhead,g.totalSpent,g.remaining,g.usedPct.toFixed(1) + '%']));
        rows.push([], ['BILLING ALLOCATION PERFORMANCE'], _pcReportHeaders(model.byDate));
        model.rows.forEach(r => rows.push(_pcReportCells(r)));
        if (model.totals.unallocatedIndirect) rows.push(_pcReportCells({ label:'Unallocated Indirect',
            overhead:model.totals.unallocatedIndirect,totalSpent:model.totals.unallocatedIndirect,
            remaining:-model.totals.unallocatedIndirect,status:'Unallocated Indirect' }));
        if (model.totals.noPeriodMaterial) rows.push(_pcReportCells({ label:'No billing period (Cover)',
            mats:model.totals.noPeriodMaterial,totalSpent:model.totals.noPeriodMaterial,
            remaining:-model.totals.noPeriodMaterial,status:_pcNoPeriodStatus(model.expenses) }));
        const a = model.allocation;
        rows.push(_pcReportCells({ ...model.totals, allocation:a.configuredCount ? { ...a,
            directRemaining:a.directBudget-a.directActual, indirectRemaining:a.indirectBudget-a.indirectActual } : null }));
        rows.push([], ['EXPENSE DETAIL'], ['Date','Period','Expense Name','Category','Notes','Qty','Amount']);
        const expLabel = id => model.rows.find(p => p.id === id)?.label || '';
        _expListRows(model.expenses).forEach(e => rows.push([e.dateTime || '',_expPeriodCell(e, expLabel),
            e.expenseName || '',e.category || '',e.notes || '',e._qtyUnknown ? '' : String(e.quantity || 1),Number(e.amount) || 0]));
        rows.push([], ['PAYROLL DETAIL'], ['Date','Period','Worker Name','Role','Notes','Days','Daily Rate','Total Salary']);
        model.payroll.forEach(p => rows.push([p.paymentDate || '',model.rows.find(r => r.id === p.projectId)?.label || '',
            p.workerName || '',p.role || '',p.notes || '',String(p.daysWorked || 0),Number(p.dailyRate) || 0,Number(p.totalSalary) || 0]));
        rows.push([], ['PROJECT OVERHEAD'], ['Date','Billing Period','Category','Description','Amount']);
        model.overheadRows.forEach(e => rows.push([e.date || '',model.rows.find(p => p.id === e.billingPeriodId && p.folderId === e.folderId)?.label || 'Unallocated Indirect',
            e.category || '',e.description || '',Number(e.amount) || 0]));
    } else {
        rows.push(['Billing Period','Status']);
        model.rows.forEach(r => rows.push([r.label,r.status]));
    }
    const csv = '\uFEFF' + rows.map(csvRow).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type:'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'DACs-Report_' + _rptState.period + '_' + report.label + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
    showExpNotif('CSV exported successfully!', 'success');
}


// ──────────────────────────────────────────────────────────
// PRINT FUNCTIONS
// ──────────────────────────────────────────────────────────
function printTransactionReceipt(type, id) {
    const record = type === 'expense'
        ? (expExpenses.find(e => e.id === id) || _pmExp.find(e => e.id === id))
        : (expPayroll.find(p => p.id === id)  || _pmPay.find(p => p.id === id));
    if (!record) { showExpNotif('Record not found.', 'error'); return; }

    const win = window.open('', '_blank', 'width=600,height=800');
    if (!win) { showExpNotif('Pop-up blocked. Please allow pop-ups for this site.', 'error'); return; }
    win.document.write('<p style="font:14px Arial,sans-serif;padding:24px;color:#555">Preparing receipts…</p>');
    let html;
    try {

    const project = expProjects.find(p => p.id === record.projectId);
    const folder  = project?.folderId ? expFolders.find(f => f.id === project.folderId) : null;

    const receiptNo = 'RCP-' + Date.now().toString(36).toUpperCase();
    const printDate = new Date().toLocaleString('en-PH', {
        year: 'numeric', month: 'long', day: 'numeric',
        hour: 'numeric', minute: '2-digit', hour12: true
    });

    let detailsHTML = '';
    let amountLabel = '';
    let amountValue = '';

    if (type === 'expense') {
        const txDate = record.dateTime
            ? new Date(record.dateTime).toLocaleString('en-PH', { year:'numeric', month:'long', day:'numeric', hour:'numeric', minute:'2-digit', hour12:true })
            : '—';
        detailsHTML = `
            <tr><td class="rc-label">Expense Name</td><td class="rc-value"><strong>${record.expenseName || '—'}</strong></td></tr>
            <tr><td class="rc-label">Category</td><td class="rc-value">${record.category || '—'}</td></tr>
            <tr><td class="rc-label">Quantity</td><td class="rc-value">${record.quantity || 1}</td></tr>
            <tr><td class="rc-label">Transaction Date</td><td class="rc-value">${txDate}</td></tr>
            ${record.notes ? `<tr><td class="rc-label">Notes</td><td class="rc-value">${record.notes}</td></tr>` : ''}`;
        amountLabel = 'Total Amount';
        amountValue = '₱' + formatNum(record.amount);
    } else {
        const payDate = record.paymentDate
            ? new Date(record.paymentDate).toLocaleString('en-PH', { year:'numeric', month:'long', day:'numeric', hour:'numeric', minute:'2-digit', hour12:true })
            : '—';
        detailsHTML = `
            <tr><td class="rc-label">Worker Name</td><td class="rc-value"><strong>${record.workerName || '—'}</strong></td></tr>
            <tr><td class="rc-label">Role / Position</td><td class="rc-value">${record.role || '—'}</td></tr>
            <tr><td class="rc-label">Days Worked</td><td class="rc-value">${record.daysWorked || 0} days</td></tr>
            <tr><td class="rc-label">Daily Rate</td><td class="rc-value">₱${formatNum(record.dailyRate)}</td></tr>
            <tr><td class="rc-label">Payment Date</td><td class="rc-value">${payDate}</td></tr>
            <tr><td class="rc-label">Mode of Payment</td><td class="rc-value">${payMethodLabel(record.paymentMethod)}</td></tr>
            ${record.pettyCashBy ? `<tr><td class="rc-label">Paid from</td><td class="rc-value">${_mvpEsc(window.DacsPettyCash ? window.DacsPettyCash.tag(record.pettyCashBy) : 'Petty cash')}</td></tr>` : ''}
            ${record.notes ? `<tr><td class="rc-label">Notes</td><td class="rc-value">${record.notes}</td></tr>` : ''}`;
        amountLabel = 'Total Salary';
        amountValue = '₱' + formatNum(record.totalSalary);
    }

    const images = (record.receiptImages?.length ? record.receiptImages : (record.receiptURL ? [record.receiptURL] : []));
    const imagesHTML = images.length
        ? `<div class="rc-imgs-label">Attached Receipt Images</div>
           <div class="rc-imgs">${images.map((src, i) => `<img src="${src}" alt="Receipt ${i+1}">`).join('')}</div>`
        : '';

    html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Receipt — ${receiptNo}</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; background:#f5f5f5; color:#1a1a1a; }
  .rc-page { max-width:520px; margin:24px auto; background:#fff; border-radius:12px; overflow:hidden; box-shadow:0 4px 24px rgba(0,0,0,0.12); }
  .rc-header { background:linear-gradient(135deg,#059669,#047857); padding:28px 28px 20px; color:#fff; }
  .rc-header-top { display:flex; align-items:center; gap:14px; margin-bottom:14px; }
  .rc-logo-circle { width:52px; height:52px; background:rgba(255,255,255,0.2); border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:1.5rem; font-weight:900; letter-spacing:-1px; flex-shrink:0; }
  .rc-company { flex:1; }
  .rc-company-name { font-size:1.1rem; font-weight:800; letter-spacing:0.04em; }
  .rc-company-sub  { font-size:0.75rem; opacity:0.85; margin-top:2px; }
  .rc-type-badge { background:rgba(255,255,255,0.25); border:1px solid rgba(255,255,255,0.4); border-radius:20px; padding:4px 14px; font-size:0.78rem; font-weight:700; letter-spacing:0.06em; text-transform:uppercase; white-space:nowrap; }
  .rc-meta { display:flex; justify-content:space-between; align-items:flex-end; }
  .rc-receipt-no { font-size:1.35rem; font-weight:900; letter-spacing:0.02em; }
  .rc-print-date { font-size:0.72rem; opacity:0.8; text-align:right; }
  .rc-body { padding:24px 28px; }
  .rc-section-title { font-size:0.68rem; font-weight:800; letter-spacing:0.1em; text-transform:uppercase; color:#9ca3af; margin-bottom:10px; }
  .rc-project-box { background:#f8fffe; border:1px solid #a7f3d0; border-radius:10px; padding:12px 16px; margin-bottom:20px; }
  .rc-project-name { font-size:1rem; font-weight:700; color:#1a1a1a; }
  .rc-project-sub  { font-size:0.78rem; color:#6b7280; margin-top:3px; }
  .rc-details { width:100%; border-collapse:collapse; margin-bottom:20px; }
  .rc-details tr { border-bottom:1px solid #f3f4f6; }
  .rc-details tr:last-child { border-bottom:none; }
  .rc-label { padding:9px 0; font-size:0.8rem; color:#6b7280; font-weight:600; width:42%; vertical-align:top; }
  .rc-value { padding:9px 0; font-size:0.88rem; color:#1a1a1a; }
  .rc-amount-box { background:linear-gradient(135deg,#f0fdf8,#ecfdf5); border:2px solid #a7f3d0; border-radius:12px; padding:16px 20px; display:flex; justify-content:space-between; align-items:center; margin-bottom:20px; }
  .rc-amount-label { font-size:0.78rem; font-weight:700; color:#059669; text-transform:uppercase; letter-spacing:0.06em; }
  .rc-amount-value { font-size:1.75rem; font-weight:900; color:#047857; letter-spacing:-0.02em; }
  .rc-imgs-label { font-size:0.68rem; font-weight:800; letter-spacing:0.1em; text-transform:uppercase; color:#9ca3af; margin-bottom:8px; }
  .rc-imgs { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:20px; }
  .rc-imgs img { width:100px; height:100px; object-fit:cover; border-radius:8px; border:1px solid #e5e7eb; }
  .rc-footer { background:#f8fafc; border-top:1px dashed #e5e7eb; padding:16px 28px; text-align:center; }
  .rc-footer-text { font-size:0.75rem; color:#9ca3af; line-height:1.6; }
  .rc-footer-brand { font-size:0.8rem; font-weight:700; color:#047857; margin-top:4px; }
  @media print {
    body { background:#fff; }
    .rc-page { box-shadow:none; margin:0; border-radius:0; max-width:100%; }
    .rc-no-print { display:none !important; }
  }
</style>
</head>
<body>
<div class="rc-page">
  <div class="rc-header">
    <div class="rc-header-top">
      <div class="rc-logo-circle">D</div>
      <div class="rc-company">
        <div class="rc-company-name">DAC'S BUILDING DESIGN SERVICES</div>
        <div class="rc-company-sub">Official Transaction Receipt</div>
      </div>
      <div class="rc-type-badge">${type === 'expense' ? '🧾 Expense' : '👷 Payroll'}</div>
    </div>
    <div class="rc-meta">
      <div>
        <div style="font-size:0.7rem;opacity:0.8;margin-bottom:2px;">RECEIPT NO.</div>
        <div class="rc-receipt-no">${receiptNo}</div>
      </div>
      <div class="rc-print-date">Printed on<br>${printDate}</div>
    </div>
  </div>
  <div class="rc-body">
    <div class="rc-section-title">Project</div>
    <div class="rc-project-box">
      <div class="rc-project-name">${folder ? folder.name : (project ? project.month + ' ' + project.year : '—')}</div>
      <div class="rc-project-sub">${folder && project ? project.month + ' ' + project.year + (folder.description ? ' · ' + folder.description : '') : (folder?.description || '')}</div>
    </div>
    <div class="rc-section-title">Transaction Details</div>
    <table class="rc-details">${detailsHTML}</table>
    <div class="rc-amount-box">
      <div class="rc-amount-label">${amountLabel}</div>
      <div class="rc-amount-value">${amountValue}</div>
    </div>
    ${imagesHTML}
  </div>
  <div class="rc-footer">
    <div class="rc-footer-text">This is an official transaction receipt generated by the DAC's Admin System.<br>Keep this for your records.</div>
    <div class="rc-footer-brand">DAC's Building Design Services</div>
  </div>
</div>
<script>window.onload = () => { window.print(); window.onafterprint = () => window.close(); };<\/script>
</body>
</html>`;
    } catch (err) {
        try { win.close(); } catch (_) {}
        showExpNotif('Couldn’t prepare the print: ' + (err.message || err), 'error');
        return;
    }

    DacsReceipts.signHtml(html).catch(() => html).then((signed) => {
        win.document.open();
        win.document.write(signed);
        win.document.close();
    });
}

// ─────────────────────────────────────────────────────────-----------------------------------------------------------
// FULL BILLING SUMMARY PRINTER
// ─────────────────────────────────────────────────────────-----------------------------------------------------------
// folderId — the folder to print. Project Control passes the folder it has open;
// the Expenses module's own print buttons pass nothing and fall back to whatever
// that module has selected. Without the argument a print launched from Project
// Control used the Expenses selection instead, so it reported a different job.
function _pcReportDetails(model) {
    if (!_pcIsOwner()) return '';
    const period = id => _pcPrintPeriodLabel(expProjects.find(p => p.id === id));
    const date = value => value ? new Date(value).toLocaleDateString('en-PH', {month:'short',day:'numeric',year:'numeric'}) : '';
    const total = (rows, key) => rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0);
    const expenses = _expListRows([...model.expenses].sort((a,b) => new Date(b.dateTime || 0) - new Date(a.dateTime || 0)));
    const payroll = [...model.payroll].sort((a,b) => new Date(b.paymentDate || 0) - new Date(a.paymentDate || 0));
    return _pcReportTable(['Date','Billing Period','Expense','Category','Notes','Qty','Amount'], expenses.map(e => [
        date(e.dateTime),_expPeriodCell(e, period),e.expenseName || '',e.category || '',e.notes || '',e._qtyUnknown ? '' : String(e.quantity || 1),Number(e.amount) || 0])
        .concat([['Expenses Subtotal','','','','','',model.totals.mats]]), 'Expense Detail - ' + expenses.length + (expenses.length === 1 ? ' transaction' : ' transactions'))
        + _pcReportTable(['Date','Billing Period','Worker','Role','Notes','Days','Daily Rate','Salary'], payroll.map(p => [
            date(p.paymentDate),period(p.projectId),p.workerName || '',p.role || '',p.notes || '',String(p.daysWorked || 0),
            _payRecIsLamsam(p) ? 'Lump Sum' : Number(p.dailyRate) || 0,Number(p.totalSalary) || 0])
            .concat([['Payroll Subtotal','','','','','','',total(payroll,'totalSalary')]]), 'Payroll Detail - ' + payroll.length + (payroll.length === 1 ? ' entry' : ' entries'))
        + _pcReportTable(['Date','Billing Period','Category','Description','Amount'], model.overheadRows.map(e => [
            date(e.date),model.rows.some(p => p.id === e.billingPeriodId && p.folderId === e.folderId) ? period(e.billingPeriodId) : 'Unallocated Indirect',
            e.category || '',e.description || '',Number(e.amount) || 0])
            .concat([['Project Overhead Subtotal','','','',total(model.overheadRows,'amount')]]), 'Project Overhead');
}

function _pcPrintPeriodLabel(project) {
    if (!project) return '';
    const month = [project.month,project.year].filter(Boolean).join(' ');
    return [project.name,month].filter((value, i, values) => value && values.indexOf(value) === i).join(' · ');
}

function _pcFundingLabel(project, index) {
    const labels = { mobilization:'Mobilization', downpayment:'Downpayment', progress:'Progress Billing',
        final:'Final Payment', president:'Cover Expenses' };
    const type = project.fundingType || 'downpayment';
    if (type === 'downpayment') return pfDownpaymentName(project);
    return (labels[type] || type) + (type === 'progress' ? ' #' + (project.billingNumber || index || '?') : '');
}

function _pcPrintFundingSummary(model) {
    const sections = new Map();
    model.rows.forEach(row => {
        const project = expProjects.find(p => p.id === row.id);
        const type = project?.fundingType || 'downpayment';
        if (!sections.has(type)) sections.set(type, []);
        sections.get(type).push({ row, project });
    });
    const order = ['mobilization','downpayment','progress','final','president'];
    let html = '';
    let itemNumber = 1;
    const headers = ['Item No.','Description','Billing Period','Qty','Unit','Received','Material & Consumables','Labor & Equipment','Overhead','Spent','Balance'];
    [...sections].sort(([a],[b]) => order.indexOf(a) - order.indexOf(b)).forEach(([type, items]) => {
        items.sort((a,b) => (a.project.billingNumber || 0) - (b.project.billingNumber || 0) || (a.project.partialNo || 0) - (b.project.partialNo || 0));
        const label = _pcFundingLabel({fundingType:type}).replace(/ #\?$/, '');
        const keys = ['budget','mats','labor','overhead','totalSpent','remaining'];
        const rows = items.map(({row,project}, i) => [String(itemNumber++),_pcFundingLabel(project, i + 1),_pcPrintPeriodLabel(project),'1','lot',...keys.map(key => row[key])]);
        rows.push(['Subtotal - ' + label,'','','','',...keys.map(key => items.reduce((sum,item) => sum + item.row[key], 0))]);
        html += _pcReportTable(headers, rows, label);
    });
    if (model.totals.unallocatedIndirect) {
        const amount = model.totals.unallocatedIndirect;
        html += _pcReportTable(headers, [['','Unallocated Indirect','','','',0,0,0,amount,amount,-amount]], 'Unallocated Indirect');
    }
    if (model.totals.noPeriodMaterial) {
        const amount = model.totals.noPeriodMaterial;
        const words = _pcNoPeriodStatus(model.expenses) === 'No billing period — office review' ? ' — office review' : '';
        html += _pcReportTable(headers, [['','No billing period (Cover)' + words,'','','',0,amount,0,0,amount,-amount]], 'No billing period');
    }
    return html + _pcReportTable(['Materials','Labor','Overhead','Grand Total Balance'],
        [[model.totals.mats,model.totals.labor,model.totals.overhead,model.totals.remaining]], 'Grand Total Balance');
}

function _pcPrintReport(title, model, groups, options = {}) {
    const owner = _pcIsOwner();
    const folder = expFolders.find(f => f.id === options.folderId);
    const printedAt = new Date().toLocaleString('en-PH', { year:'numeric',month:'long',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true });
    const docTitle = options.kind === 'receipt' ? 'Billing Period Summary' : options.kind === 'dashboard' ? options.periodLabel + ' Report' : 'Billing Summary';
    const receiptNo = options.kind === 'receipt' ? 'SUM-' + Date.now().toString(36).toUpperCase() : '';
    let metadata = '<p>' + _mvpEsc(folder?.description || '') + '</p>';
    if (options.project) metadata += '<p>' + _mvpEsc(_pcFundingLabel(options.project)) + ' · '
        + _mvpEsc(_pcPrintPeriodLabel(options.project)) + '</p>';
    if (receiptNo) metadata += '<p>SUMMARY NO. <strong>' + receiptNo + '</strong></p>';
    else metadata += '<p>' + model.rows.length + ' billing periods' + (groups ? ' · ' + _mvpEsc(options.periodLabel) + ' breakdown · ' + _mvpEsc(options.dateLabel) : '') + '</p>';
    let body = '';
    if (owner && model.totals) {
        const t = model.totals;
        const folderIds = _pcReportFolderIds(options.folderId);
        const contract = options.kind === 'full' && !options.folderId ? 0
            : expFolders.filter(f => folderIds.has(f.id)).reduce((sum,f) => sum + (Number(f.totalBudget) || 0), 0);
        if (options.kind !== 'receipt') body += _pcReportTable(['Total Contract',PF_LABELS.contractLessAllocated,'Cover Expenses (included above)'],
            [[contract,model.byDate ? PF_LABELS.allTimeOnly : contract - t.budget,t.cover]], 'Project Summary');
        const isCover = options.project?.fundingType === 'president';
        const firstLabel = options.kind === 'receipt' ? (isCover ? 'Covered' : 'Received')
            : options.kind === 'full' ? 'Total Billed (Fund Allocated)' : 'Fund Allocated';
        const balanceLabel = options.kind === 'receipt' && isCover ? 'Total Covered'
            : options.kind === 'dashboard' ? _pcReportBalanceLabel() : 'Net Balance';
        body += _pcReportTable([firstLabel,'Materials','Labor','Overhead','Current Fund Spent',balanceLabel],
            [[options.kind === 'receipt' && isCover ? t.totalSpent : t.budget,t.mats,t.labor,t.overhead,t.totalSpent,
                options.kind === 'receipt' && isCover ? t.totalSpent : t.remaining]], 'Actual Costs');
        if (options.kind === 'full') body += _pcPrintFundingSummary(model);
        if (groups) {
            const status = pct => pct > 100 ? 'Over Budget' : pct > 85 ? 'Near Limit' : pct > 60 ? 'On Track' : 'Healthy';
            body += _pcReportTable(['Period','Fund Allocated','Materials','Labor','Overhead','Spent',PF_LABELS.byDateRemaining,'Used','Status','Transactions','Workers'],
                groups.filter(g => g.budget || g.totalSpent).concat([t]).map(g => [g.label,g.budget,g.mats,g.labor,g.overhead,g.totalSpent,g.remaining,
                    g.usedPct.toFixed(1) + '%',status(g.usedPct),String(g.txCount),String(g.workerCount)]), options.periodLabel + ' Period Breakdown · ' + PF_LABELS.byDateCaption);
            const empty = groups.filter(g => !g.budget && !g.totalSpent);
            if (empty.length) body += '<p>' + empty.length + (empty.length === 1 ? ' period' : ' periods')
                + ' with no activity: ' + _mvpEsc(empty.map(g => g.shortLabel).join(', ')) + '</p>';
            const categories = _pcReportCategories(model.expenses,t.labor,t.overhead);
            body += _pcReportTable(['Category','Amount','% of Total'], categories.map(item => [item.label,item.amount,
                (t.totalSpent ? item.amount / t.totalSpent * 100 : 0).toFixed(1) + '%'])
                .concat([['TOTAL',t.totalSpent,t.totalSpent ? '100.0%' : '0.0%']]), 'Category Breakdown');
        }
        body += _pcAllocationReportHtml(model);
        if (options.kind === 'dashboard') body += _pcLateCostMoveHtml(options.folderId);
        if (options.kind !== 'dashboard' || options.folderId) body += _pcReportDetails(model);
    } else body = _pcReportTable(['Billing Period','Status'], model.rows.map(r => [r.label,r.status]), 'Billing Summary');
    const html = '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>' + _mvpEsc(title + (receiptNo ? ' - ' + receiptNo : ''))
        + '</title><style>body{font:12px Arial,sans-serif;color:#17251e;margin:24px}header{border-bottom:2px solid #157a52;margin-bottom:20px}'
        + 'h1{font-size:20px;overflow-wrap:anywhere}h2{font-size:15px}.pc-report-table{width:100%;border-collapse:collapse;table-layout:fixed;margin:18px 0}'
        + 'caption{text-align:left;font-size:15px;font-weight:700;margin-bottom:8px}th,td{padding:6px 4px;border-bottom:1px solid #cbd5d1;text-align:right;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}'
        + 'th:first-child,td:first-child{text-align:left}thead{display:table-header-group}thead th{background:#edf4ef;font-size:10px}tr{break-inside:avoid}'
        + '.pc-report-note{font-size:11px}button{margin:12px 0;padding:8px 14px}@page{size:A4 landscape;margin:12mm}'
        + '@media print{body{margin:0;font-size:9px}button{display:none}.pc-report-scroll{overflow:visible}thead th{font-size:8px}caption{break-after:avoid}}</style></head><body>'
        + '<header>' + window.dacsPrintHeader(_mvpEsc(docTitle), 'Printed: ' + _mvpEsc(printedAt))
        + '<h1>' + _mvpEsc(title) + '</h1>' + metadata + '</header>' + body
        + '<footer><p>Official ' + (options.kind === 'receipt' ? 'billing period summary' : options.kind === 'full' ? 'billing summary' : 'report')
        + ' generated by the DAC\'s Admin System. For internal use only.</p><strong>DAC\'s Building Design Services</strong></footer>'
        + '<button onclick="window.print()">Print</button></body></html>';
    const win = window.open('', '_blank');
    if (!win) { showExpNotif('Allow pop-ups to print this report.', 'error'); return; }
    win.document.write(html); win.document.close();
    win.onload = () => { win.focus(); win.print(); };
}

function printFullBillingSummary(folderId) {
    const fid = folderId || expCurrentFolder?.id || expCurrentProject?.folderId;
    if (!fid && !expCurrentProject) { showExpNotif('No billing data to print.', 'error'); return; }
    if (_pcEnsureReportOverhead(() => printFullBillingSummary(folderId))) return;
    const model = _pcReportModel(fid, !fid && expCurrentProject ? { projectId:expCurrentProject.id } : {});
    _pcPrintReport(expFolders.find(f => f.id === fid)?.name || model.rows[0]?.label || 'Billing Summary', model, null,
        {kind:'full',folderId:fid});
}

// ─────────────────────────────────────────────────────────-----------------------------------------------------------
// BILLING SUMMARY RECEIPT PRINTER (Budget Overview)
// ─────────────────────────────────────────────────────────-----------------------------------------------------------
function printBillingSummaryReceipt(projectId) {
    if (_pcEnsureReportOverhead(() => printBillingSummaryReceipt(projectId))) return;
    const project = expProjects.find(p => p.id === projectId);
    if (!project) { showExpNotif('Project not found.', 'error'); return; }
    const model = _pcReportModel(project.folderId, { projectId });
    _pcPrintReport(expFolders.find(f => f.id === project.folderId)?.name || model.rows[0]?.label || 'Billing Summary', model, null,
        {kind:'receipt',folderId:project.folderId,project});
}

// ════════════════════════════════════════════════════════════
// REPORT DETAIL TABLES (Expense & Payroll)
// ════════════════════════════════════════════════════════════
function _rptRenderDetailTables(model) {
    const owner = _pcIsOwner();
    for (const [id, rows, kind] of [['rptExpDetail', _expListRows(model.expenses), 'expense'], ['rptPayDetail', model.payroll, 'payroll']]) {
        const card = document.getElementById(id + 'Card');
        if (card) card.style.display = owner && _rptState.folderId ? '' : 'none';
        const tbody = document.getElementById(id + 'Tbody');
        if (tbody) tbody.innerHTML = owner ? rows.map(r => {
            const period = model.rows.find(p => p.id === r.projectId) || (!r.projectId && r.folderId ? { label:'No billing period' } : null);
            const cells = kind === 'expense'
                ? [r.dateTime || '', r._parts ? _expPeriodCell(r, pid => model.rows.find(p => p.id === pid)?.label || '') : period?.label || '',
                   r.expenseName || '', r.category || '', r.notes || '', r._qtyUnknown ? '' : String(r.quantity || 1), Number(r.amount) || 0]
                : [r.paymentDate || '', period?.label || '', r.workerName || '', r.role || '', String(r.daysWorked || 0), Number(r.dailyRate) || 0, Number(r.totalSalary) || 0];
            return '<tr>' + cells.map(v => '<td>' + _mvpEsc(typeof v === 'number' ? _pcReportMoney(v) : v) + '</td>').join('') + '</tr>';
        }).join('') : '';
    }
}

// ════════════════════════════════════════════════════════════
// PRINT REPORTS DASHBOARD
// ════════════════════════════════════════════════════════════
function printReportsDashboard() {
    if (!_rptFiguresReady()) return;
    if (_pcEnsureReportOverhead(printReportsDashboard)) return;
    if (_pcEnsureCostChanges(printReportsDashboard)) return;
    const report = _pcDashboardReport();
    _pcPrintReport((expFolders.find(f => f.id === _rptState.folderId)?.name || 'Company-Wide Report')
        + ' · ' + report.label, report.model, report.groups, {kind:'dashboard',folderId:_rptState.folderId,dateLabel:report.label,
            periodLabel:({weekly:'Weekly',monthly:'Monthly',quarterly:'Quarterly',semi:'Semi-Annual',annual:'Annual'})[_rptState.period] || _rptState.period});
}

console.log('✅ Reports Dashboard Module Loaded');

// ════════════════════════════════════════════════════════════
// MVP 3-STATE NAVIGATION
// ════════════════════════════════════════════════════════════
let _mvpCurrentFolderId = null;

function mvpNavigate(state, folderId) {
    const s1 = document.getElementById('mvpFolderState');
    const s2 = document.getElementById('mvpProjectState');
    const s3 = document.getElementById('mvpDetailState');
    if (!s1) return;
    s1.style.display = 'none';
    if (s2) s2.style.display = 'none';
    s3.style.display = 'none';

    if (state === 'folders') {
        s1.style.display = '';
        mvpRenderFolderGrid();
    } else if (state === 'detail') {
        if (folderId) _mvpCurrentFolderId = folderId;
        s3.style.display = '';
        const folder = expFolders.find(f => f.id === _mvpCurrentFolderId);
        setText('mvpDetailFolderCrumb', folder ? folder.name : 'Folder');
        mvpSwitchTab('materials');
        // selectFolder loads all expenses/payroll for the folder
        if (typeof selectFolder === 'function') selectFolder(_mvpCurrentFolderId);
        if (window.expenseInboxRenderPC) expenseInboxRenderPC(_mvpCurrentFolderId, folder ? folder.name : '');
    }
}

function mvpSwitchTab(tabName) {
    const map = {
        materials: { btn: 'mvpTabBtnMaterials', panel: 'mvpTabMaterials' },
        payroll:   { btn: 'mvpTabBtnPayroll',   panel: 'mvpTabPayroll'   },
        cover:     { btn: 'mvpTabBtnCover',     panel: 'mvpTabCover'     },
    };
    Object.keys(map).forEach(t => {
        const btn   = document.getElementById(map[t].btn);
        const panel = document.getElementById(map[t].panel);
        if (btn)   btn.classList.toggle('mvp-tab-active', t === tabName);
        if (panel) panel.style.display = t === tabName ? '' : 'none';
    });
    // Refresh payroll tab when switching to it
    if (tabName === 'payroll') mvpRenderPayrollInDetail();
}

function _mvpHealthClass(remPct) {
    if (remPct < 0)  return 'mvp-health-danger';
    if (remPct < 10) return 'mvp-health-critical';
    if (remPct < 20) return 'mvp-health-warning';
    return 'mvp-health-healthy';
}
function _mvpHealthLabel(remPct) {
    if (remPct < 0)  return 'OVER BUDGET';
    if (remPct === 0) return 'AT LIMIT';
    if (remPct < 10) return 'CRITICAL';
    if (remPct < 20) return 'WARNING';
    return 'HEALTHY';
}
function _mvpFmt(n) { return '₱' + formatNum(n); }

function mvpRenderFolderGrid() {
    var grid = document.getElementById('mvpFolderGrid');
    if (!grid) return;

    if (!expFolders.length) {
        grid.innerHTML = '<div class="ov-empty-state">'
            + '<svg viewBox="0 0 24 24" fill="none" stroke="#d1d5db" stroke-width="1.5" width="56" height="56"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>'
            + '<h3 style="margin:0.75rem 0 0.25rem;font-size:1rem;color:#374151;">No Project Folders</h3>'
            + '<p style="color:#9ca3af;font-size:0.875rem;margin:0 0 1rem;">Create your first project folder to start tracking expenses.</p>'
            + '<button class="ov-btn-new ov-btn-new--center" onclick="openCreateFolderModal()">+ New Project Folder</button>'
            + '</div>';
        return;
    }

    var _useOvCache = _ovAllExpenses.length > 0 || _ovAllPayroll.length > 0;

    var fmtD = function(n) {
        n = parseFloat(n) || 0;
        return '&#8369;' + n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    };
    var fmtDate = function(ts) {
        if (!ts) return null;
        var d = ts && ts.toDate ? ts.toDate() : ts && ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts);
        if (isNaN(d)) return null;
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    };
    var progressColor = function(remPct) {
        if (remPct <= 0) return '#ef4444';
        if (remPct < 10) return '#f97316';
        if (remPct < 20) return '#f59e0b';
        return '#10b981';
    };

    grid.innerHTML = expFolders.map(function(folder) {
        var fProjs         = expProjects.filter(function(p) { return p.folderId === folder.id; });
        var contract       = folder.totalBudget || 0;
        var budgetReceived = fProjs.reduce(function(s, p) { return s + (p.monthlyBudget || 0); }, 0);
        var totalCost      = _useOvCache
            ? fProjs.reduce(function(s, p) {
                var e = _ovAllExpenses.filter(function(x) { return x.projectId === p.id; }).reduce(function(s2, x) { return s2 + (parseFloat(x.amount) || 0); }, 0);
                var l = _ovAllPayroll.filter(function(x)  { return x.projectId === p.id; }).reduce(function(s2, x) { return s2 + (parseFloat(x.totalSalary) || 0); }, 0);
                return s + e + l;
              }, 0)
            : fProjs.reduce(function(s, p) { return s + (p._spent || 0); }, 0);
        totalCost += _expNoPeriodSpent(folder.id);   // no-period purchases (0096)
        var variance   = budgetReceived - totalCost;
        var remPct     = budgetReceived > 0 ? ((budgetReceived - totalCost) / budgetReceived) * 100 : 100;
        var spentPct   = budgetReceived > 0 ? Math.min((totalCost / budgetReceived) * 100, 100) : 0;
        var hClass     = _mvpHealthClass(remPct);
        var hLabel     = _mvpHealthLabel(remPct);
        var barClr     = progressColor(remPct);
        var fid        = folder.id;
        var desc       = folder.description || 'No description';
        var createdStr = fmtDate(folder.createdAt);
        var footerMeta = fProjs.length + ' billing period' + (fProjs.length !== 1 ? 's' : '')
                       + (createdStr ? ' &bull; Created ' + createdStr : '');
        var varClass   = variance >= 0 ? 'ov-folder-card__stat-value--positive' : 'ov-folder-card__stat-value--negative';
        var _presPIds  = fProjs.filter(function(p) { return p.fundingType === 'president'; }).map(function(p) { return p.id; });
        // No-period purchases (0096) are Cover material: inside the cost above and here.
        var coverCost  = _expNoPeriodSpent(folder.id) + (_useOvCache
            ? _ovAllExpenses.filter(function(x) { return fProjs.some(function(p){ return p.id === x.projectId; }) && (x.coverExpense || _presPIds.indexOf(x.projectId) !== -1); }).reduce(function(s,x){ return s+(parseFloat(x.amount)||0); }, 0)
              + _ovAllPayroll.filter(function(x) { return _presPIds.indexOf(x.projectId) !== -1; }).reduce(function(s,x){ return s+(parseFloat(x.totalSalary)||0); }, 0)
            : 0);

        return '<div class="ov-folder-card">'
            + '<div class="ov-folder-card__title-row">'
            +   '<div class="ov-folder-card__name">' + _mvpEsc(folder.name || 'Unnamed') + '</div>'
            +   '<div style="display:flex;gap:0.35rem;align-items:center;">'
            +     '<button class="ov-folder-card__edit-icon" onclick="openEditFolderModal(\'' + fid + '\')" title="Edit folder">'
            +       '<svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>'
            +     '</button>'
            +     '<button class="ov-folder-card__del-icon" onclick="confirmDeleteFolder(\'' + fid + '\')" title="Delete folder">'
            +       '<svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>'
            +     '</button>'
            +   '</div>'
            + '</div>'
            + '<div class="ov-folder-card__desc">' + _mvpEsc(desc) + '</div>'
            + '<div class="ov-folder-card__stat-list">'
            + (window.currentUserRole !== 'staff' ? '<div class="ov-folder-card__stat-row"><span class="ov-folder-card__stat-label">Total Contract</span><span class="ov-folder-card__stat-value">' + fmtD(contract) + '</span></div>' : '')
            + (window.currentUserRole !== 'staff' ? '<div class="ov-folder-card__stat-row"><span class="ov-folder-card__stat-label">Total Fund Allocated</span><span class="ov-folder-card__stat-value">' + fmtD(budgetReceived) + '</span></div>' : '')
            + (window.currentUserRole === 'staff' ? '<div class="ov-folder-card__stat-row"><span class="ov-folder-card__stat-label">Cover Expenses</span><span class="ov-folder-card__stat-value">' + fmtD(coverCost) + '</span></div>' : '')
            +   '<div class="ov-folder-card__stat-row"><span class="ov-folder-card__stat-label">Current Fund Spent</span><span class="ov-folder-card__stat-value ov-folder-card__stat-value--positive">' + fmtD(totalCost) + '</span></div>'
            + (window.currentUserRole !== 'staff' ? '<div class="ov-folder-card__stat-row"><span class="ov-folder-card__stat-label">Total Fund Allocated Remaining</span><span class="ov-folder-card__stat-value ' + varClass + '">' + fmtD(variance) + '</span></div>' : '')
            + '</div>'
            + '<div class="ov-folder-card__health-row">'
            +   '<span class="mvp-health-badge ' + hClass + '">' + hLabel + '</span>'
            +   '<span style="font-size:0.82rem;color:#6b7280;">' + spentPct.toFixed(1) + '%</span>'
            + '</div>'
            + '<div class="ov-folder-card__progress" style="margin:0.5rem 0 0.75rem;">'
            +   '<div style="height:7px;background:#f3f4f6;border-radius:999px;overflow:hidden;">'
            +     '<div style="height:100%;width:' + spentPct.toFixed(1) + '%;background:' + barClr + ';border-radius:999px;transition:width 0.4s;"></div>'
            +   '</div>'
            + '</div>'
            + '<div class="ov-folder-card__footer-meta">' + footerMeta + '</div>'
            + '<button class="ov-folder-card__view-btn" onclick="mvpNavigate(\'detail\',\'' + fid + '\')">'
            +   'View Details'
            +   '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-left:0.4rem;"><path d="M5 12h14"/><polyline points="12 5 19 12 12 19"/></svg>'
            + '</button>'
            + '</div>';
    }).join('');
}

function mvpRenderProjectGrid(folderId) {
    const grid = document.getElementById('mvpProjectGrid');
    if (!grid) return;
    const fProjs = expProjects.filter(function(p){ return p.folderId === folderId; });
    if (fProjs.length === 0) {
        grid.innerHTML = '<div class="mvp-empty-state"><div class="mvp-empty-icon">&#128203;</div><h3>No Projects Yet</h3><p>Add a project to this folder to start tracking expenses.</p></div>';
        return;
    }
    const folder     = expFolders.find(function(f){ return f.id === folderId; });
    const folderName = folder ? _mvpEsc(folder.name) : '';
    const barColor   = function(remPct) {
        if (remPct <= 0) return '#ef4444';
        if (remPct < 10) return '#f97316';
        if (remPct < 20) return '#f59e0b';
        return '#3b82f6';
    };
    grid.innerHTML = fProjs.map(function(proj) {
        const budget    = proj.monthlyBudget || 0;
        const spent     = proj._spent || 0;
        const remaining = budget - spent;
        const spentPct  = budget > 0 ? Math.min((spent / budget) * 100, 100) : 0;
        const remPct    = budget > 0 ? (remaining / budget) * 100 : 100;
        const hClass    = _mvpHealthClass(remPct);
        const hLabel    = _mvpHealthLabel(remPct);
        const color     = barColor(remPct);
        const pid       = proj.id;
        return '<div class="mvp-project-card">'
            + '<div class="mvp-project-card__header">'
            +   '<div>'
            +     '<div class="mvp-project-card__name">' + _mvpEsc(proj.month || '') + ' ' + (proj.year || '') + '</div>'
            +     '<div class="mvp-project-card__period">' + folderName + '</div>'
            +   '</div>'
            +   '<span class="mvp-health-badge ' + hClass + '">' + hLabel + '</span>'
            + '</div>'
            + '<div class="mvp-project-card__progress">'
            +   '<div class="mvp-project-card__progress-fill" style="width:' + spentPct.toFixed(1) + '%;background:' + color + '"></div>'
            + '</div>'
            + '<div class="mvp-project-card__stats">'
            +   '<div class="mvp-project-card__stat"><div class="mvp-project-card__stat-label">Budget</div><div class="mvp-project-card__stat-value">' + _mvpFmt(budget) + '</div></div>'
            +   '<div class="mvp-project-card__stat"><div class="mvp-project-card__stat-label">Spent</div><div class="mvp-project-card__stat-value">' + _mvpFmt(spent) + '</div></div>'
            +   '<div class="mvp-project-card__stat"><div class="mvp-project-card__stat-label">Remaining</div><div class="mvp-project-card__stat-value">' + _mvpFmt(remaining) + '</div></div>'
            + '</div>'
            + '<div class="mvp-project-card__actions">'
            +   '<button class="mvp-btn-view" onclick="mvpNavigate(\'detail\',\'' + folderId + '\',\'' + pid + '\')">View Details</button>'
            +   '<button class="mvp-btn-delete" onclick="confirmDeleteProject(\'' + pid + '\')">Delete</button>'
            + '</div>'
            + '</div>';
    }).join('');
}

function mvpRenderAllProjectsTable() {
    const tbody = document.getElementById('mvpAllProjectsTbody');
    if (!tbody) return;
    if (expProjects.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="exp-empty-row">No projects found. Create a folder and add projects to get started.</td></tr>';
        return;
    }
    tbody.innerHTML = expProjects.map(function(proj) {
        const folder     = expFolders.find(function(f){ return f.id === proj.folderId; });
        const folderName = folder ? _mvpEsc(folder.name) : '—';
        const budget     = proj.monthlyBudget || 0;
        const spent      = proj._spent || 0;
        const remaining  = budget - spent;
        const remPct     = budget > 0 ? (remaining / budget) * 100 : 100;
        const hClass     = _mvpHealthClass(remPct);
        const hLabel     = _mvpHealthLabel(remPct);
        return '<tr>'
            + '<td>' + folderName + '</td>'
            + '<td>' + _mvpEsc(proj.month || '') + ' ' + (proj.year || '') + '</td>'
            + '<td>' + _mvpFmt(budget) + '</td>'
            + '<td>' + _mvpFmt(spent) + '</td>'
            + '<td>' + _mvpFmt(remaining) + '</td>'
            + '<td><span class="mvp-health-badge ' + hClass + '">' + hLabel + '</span></td>'
            + '<td><button class="exp-btn exp-btn-sm" onclick="mvpNavigate(\'detail\',\'' + (proj.folderId||'') + '\',\'' + proj.id + '\')">View</button></td>'
            + '</tr>';
    }).join('');
}

function mvpUpdateDetail() {
    // Works at folder level — aggregates all billing periods
    var _fid = (expCurrentFolder && expCurrentFolder.id) ? expCurrentFolder.id : _mvpCurrentFolderId;
    const folder = expFolders.find(function(f){ return f.id === _fid; });
    if (!folder) return;

    const fProjs   = expProjects.filter(function(p){ return p.folderId === folder.id; });
    const contract = folder.totalBudget || 0;
    const budget   = fProjs.reduce(function(s,p){ return s + (p.monthlyBudget||0); }, 0);
    const matSpent = expExpenses.reduce(function(s,e){ return s + (parseFloat(e.amount)||0); }, 0);
    const labSpent = expPayroll.reduce(function(s,e){ return s + (parseFloat(e.totalSalary)||0); }, 0);
    const totalSpent = matSpent + labSpent;
    const remaining  = budget - totalSpent;
    const remPct     = budget > 0 ? (remaining / budget) * 100 : 100;
    const matPct     = budget > 0 ? (matSpent / budget) * 100 : 0;
    const labPct     = budget > 0 ? (labSpent / budget) * 100 : 0;

    const el     = function(id){ return document.getElementById(id); };
    const setTxt = function(id, v){ const e = el(id); if (e) e.textContent = v; };

    // Cover Expenses card
    var presProjs   = fProjs.filter(function(p){ return p.fundingType === 'president'; });
    var presProjIds = presProjs.map(function(p){ return p.id; });
    var coverCost   = expExpenses.filter(function(e){ return e.coverExpense || presProjIds.indexOf(e.projectId) !== -1; })
                        .reduce(function(s,e){ return s+(parseFloat(e.amount)||0); }, 0)
                    + expPayroll.filter(function(p){ return presProjIds.indexOf(p.projectId) !== -1; })
                        .reduce(function(s,p){ return s+(parseFloat(p.totalSalary)||0); }, 0);
    var coverPctOfRcv = budget > 0 ? (coverCost / budget) * 100 : 0;
    setTxt('mvpDetailCoverVal',  coverCost > 0 ? _mvpFmt(coverCost) : '—');
    setTxt('mvpDetailCoverSub',  presProjs.length + ' month' + (presProjs.length !== 1 ? 's' : '') + ' covered');
    setTxt('mvpDetailCoverPct',  coverPctOfRcv.toFixed(1) + '%');
    var coverBadgeEl = el('mvpDetailCoverBadge');
    if (coverBadgeEl) {
        var cLbl, cCls;
        if (coverCost <= 0)          { cLbl = 'NONE';    cCls = 'mvp-health-badge mvp-health-healthy'; }
        else if (coverPctOfRcv >= 5) { cLbl = 'BAD';     cCls = 'mvp-health-badge mvp-health-danger'; }
        else if (coverPctOfRcv >= 2) { cLbl = 'WARNING'; cCls = 'mvp-health-badge mvp-health-warning'; }
        else                         { cLbl = 'HEALTHY'; cCls = 'mvp-health-badge mvp-health-healthy'; }
        coverBadgeEl.className   = cCls;
        coverBadgeEl.textContent = cLbl;
    }

    setTxt('mvpDetailTotalCost',  _mvpFmt(totalSpent));
    setTxt('mvpDetailTotalMat',   _mvpFmt(matSpent));
    setTxt('mvpDetailTotalLab',   _mvpFmt(labSpent));

    setTxt('mvpDetailBudget',     _mvpFmt(budget));
    setTxt('mvpDetailBudgetSub',  fProjs.length + ' billing period' + (fProjs.length !== 1 ? 's' : ''));
    setTxt('mvpDetailHealthPct',  Math.max(0, remPct).toFixed(1) + '%');
    setTxt('mvpDetailHealthSub',  'remaining of budget');
    setTxt('mvpDetailRemPct',     Math.max(0, remPct).toFixed(1) + '% remaining');

    const badge = el('mvpDetailHealthBadge');
    if (badge) {
        const hClass = _mvpHealthClass(remPct);
        const hLabel = _mvpHealthLabel(remPct);
        badge.className   = 'mvp-health-badge ' + hClass;
        badge.textContent = hLabel;
        const colors = { 'mvp-health-healthy':'#10b981','mvp-health-warning':'#f59e0b','mvp-health-critical':'#f97316','mvp-health-danger':'#ef4444' };
        const hCard = el('mvpDetailHealthCard');
        if (hCard) hCard.style.borderLeftColor = colors[hClass] || '#10b981';
    }

    const matW = Math.min(matPct, 100);
    const labW = Math.min(labPct, Math.max(0, 100 - matPct));
    const remW = Math.max(0, 100 - matW - labW);
    const setW = function(id, w){ const e = el(id); if (e) e.style.width = w.toFixed(1) + '%'; };
    setW('mvpDetailStackMat', matW);
    setW('mvpDetailStackLab', labW);
    setW('mvpDetailStackRem', remW);
    setTxt('mvpDetailPctMat', matPct.toFixed(1) + '%');
    setTxt('mvpDetailPctLab', labPct.toFixed(1) + '%');
    setTxt('mvpDetailPctRem', Math.max(0, remPct).toFixed(1) + '%');

    const tbody = el('mvpBreakdownTbody');
    if (tbody) {
        const rows = [
            { cat:'Materials & Costs', amt:matSpent,              pct:matPct, cls:'mvp-bar-mat' },
            { cat:'Labor & Payroll',   amt:labSpent,              pct:labPct, cls:'mvp-bar-lab' },
            ...(window.currentUserRole !== 'staff' ? [{ cat:'Remaining Budget', amt:Math.max(0,remaining), pct:Math.max(0,remPct), cls:'mvp-bar-cov' }] : []),
        ];
        tbody.innerHTML = rows.map(function(r){
            return '<tr>'
                + '<td>' + r.cat + '</td>'
                + '<td>' + _mvpFmt(r.amt) + '</td>'
                + '<td>' + r.pct.toFixed(1) + '%</td>'
                + '<td><div class="mvp-bar-wrap"><div class="mvp-bar-fill ' + r.cls + '" style="width:' + Math.min(r.pct,100).toFixed(1) + '%"></div></div></td>'
                + '</tr>';
        }).join('');
    }

    mvpRenderPayrollInDetail();
}

function mvpRenderPayrollInDetail() {
    const tbody = document.getElementById('mvpPayrollTbody');
    if (!tbody) return;
    const searchVal = (document.getElementById('mvpPaySearchName')||{}).value || '';
    const filtered  = searchVal
        ? expPayroll.filter(function(w){ return (w.workerName||'').toLowerCase().includes(searchVal.toLowerCase()); })
        : expPayroll;
    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" class="exp-empty-row">No payroll entries' + (searchVal ? ' matching "'+_mvpEsc(searchVal)+'"' : ' for this project') + '.</td></tr>';
        return;
    }
    tbody.innerHTML = filtered.map(function(w) {
        return '<tr>'
            + '<td>' + formatDate(w.paymentDate) + '</td>'
            + '<td>' + _mvpEsc(w.workerName||'—') + '</td>'
            + '<td>' + _mvpEsc(w.role||'—') + '</td>'
            + '<td>' + _mvpEsc(w.notes||'—') + '</td>'
            + '<td>' + (w.daysWorked||0) + '</td>'
            + '<td>' + _mvpFmt(w.dailyRate||0) + '</td>'
            + '<td>' + _mvpFmt(w.totalSalary||0) + '</td>'
            + '<td>—</td>'
            + '<td class="exp-action-cell">'
            +   '<button class="exp-icon-btn exp-icon-btn-view" title="View All Receipts" onclick="openWorkerSummaryModal(\'' + (w.workerName||'').replace(/'/g,"\\'") + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg></button>'
            +   '<button class="exp-icon-btn exp-icon-btn-invoice" title="Acknowledge Invoice" onclick="printSinglePayrollInvoice(\'' + w.id + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg></button>'
            +   '<button class="exp-icon-btn exp-icon-btn-edit" title="Edit" onclick="openEditPayrollModal(\'' + w.id + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>'
            +   '<button class="exp-icon-btn exp-icon-btn-danger" title="Delete" onclick="deletePayroll(\'' + w.id + '\')"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>'
            + '</td>'
            + '</tr>';
    }).join('');
    if (window.lucide) lucide.createIcons();
}

function mvpApplyPayrollSearch() {
    mvpRenderPayrollInDetail();
    const val = (document.getElementById('mvpPaySearchName')||{}).value || '';
    const btn = document.getElementById('mvpPaySearchClearBtn');
    if (btn) btn.style.display = val ? '' : 'none';
}

function mvpClearPayrollSearch() {
    const inp = document.getElementById('mvpPaySearchName');
    if (inp) { inp.value = ''; }
    const btn = document.getElementById('mvpPaySearchClearBtn');
    if (btn) btn.style.display = 'none';
    mvpRenderPayrollInDetail();
}

function _mvpEsc(str) {
    if (!str) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ════════════════════════════════════════════════════════════
// MVP OVERVIEW — Project Folders Grid (Budget Overview tab)
// ════════════════════════════════════════════════════════════
function mvpRenderOverviewFolderGrid() {
    if (_pcEnsureReportOverhead(mvpRenderOverviewFolderGrid)) return;
    const grid = document.getElementById('mvpOverviewFolderGrid');
    if (!grid) return;

    if (expFolders.length === 0) {
        grid.innerHTML =
            '<div class="bo-empty">'
            + '<div class="bo-empty-icon">📁</div>'
            + '<h3 class="bo-empty-title">No project folders yet</h3>'
            + '<p class="bo-empty-sub">Create your first project folder to start tracking budgets, billing periods, and receivables.</p>'
            + '<button class="bo-btn-primary" onclick="openCreateFolderModal()">+ New Project Folder</button>'
            + '</div>';
        return;
    }

    const fmtD = function(n) {
        if (!_pcIsOwner()) return '';
        return '₱ ' + (n || 0).toLocaleString('en-PH', {minimumFractionDigits:2, maximumFractionDigits:2});
    };
    const fmtDate = function(ts) {
        if (!ts) return null;
        var d;
        if (ts && ts.toDate) { d = ts.toDate(); }
        else if (ts && ts.seconds) { d = new Date(ts.seconds * 1000); }
        else { d = new Date(ts); }
        if (isNaN(d)) return null;
        return d.toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric'});
    };

    grid.innerHTML = expFolders.map(function(folder) {
        const scopeIds = _pcReportFolderIds(folder.id);
        const fProjs = expProjects.filter(p => scopeIds.has(p.folderId));
        const model = _pcReportModel(folder.id);
        const totals = model.totals || { budget:0, totalSpent:0, cover:0 };
        const contract = _pcIsOwner() ? expFolders.filter(f => scopeIds.has(f.id)).reduce((s,f) => s + (Number(f.totalBudget) || 0), 0) : 0;
        const budgetReceived = totals.budget;
        const totalCost = totals.totalSpent;
        const variance      = budgetReceived - totalCost;
        const remPct        = budgetReceived > 0 ? ((budgetReceived - totalCost) / budgetReceived) * 100 : 100;
        const spentPct      = budgetReceived > 0 ? Math.min((totalCost / budgetReceived) * 100, 100) : 0;
        const hClass        = _mvpHealthClass(remPct);
        const hLabel        = _mvpHealthLabel(remPct);
        const fid           = folder.id;
        const desc          = folder.description || '';
        const createdStr    = fmtDate(folder.createdAt);
        const footerMeta    = fProjs.length + ' billing period' + (fProjs.length !== 1 ? 's' : '')
                            + (createdStr ? ' · Created ' + createdStr : '');
        const varClass      = variance >= 0 ? 'bo-fld-stat-accent' : 'bo-fld-stat-warn';
        const coverCost = totals.cover;
        var barClr = remPct <= 0 ? '#c0392b' : (remPct < 10 ? '#c0392b' : (remPct < 20 ? '#A86B00' : '#1A5C3A'));
        var isStaff = window.currentUserRole === 'staff';

        return '<div class="bo-fld-card">'
            + '<div class="bo-fld-card-head">'
            +   '<div class="bo-fld-card-title">'
            +     '<div class="bo-fld-card-name">' + _mvpEsc(folder.name || 'Unnamed') + '</div>'
            +     (desc ? '<div class="bo-fld-card-desc">' + _mvpEsc(desc) + '</div>' : '')
            +   '</div>'
            +   '<div class="bo-fld-card-actions">'
            +     '<button class="bo-icon-btn" onclick="event.stopPropagation();openEditFolderModal(\'' + fid + '\')" title="Edit folder">'
            +       '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>'
            +     '</button>'
            +     '<button class="bo-icon-btn bo-icon-btn-danger" onclick="event.stopPropagation();confirmDeleteFolder(\'' + fid + '\')" title="Delete folder">'
            +       '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/></svg>'
            +     '</button>'
            +   '</div>'
            + '</div>'
            + '<div class="bo-fld-card-stats">'
            + (!isStaff ? '<div class="bo-fld-stat"><span class="lbl">Total Contract</span><span class="val">' + fmtD(contract) + '</span></div>' : '')
            + (!isStaff ? '<div class="bo-fld-stat"><span class="lbl">Total Fund Allocated</span><span class="val">' + fmtD(budgetReceived) + '</span></div>' : '')
            + (isStaff ? '<div class="bo-fld-stat"><span class="lbl">Cover Expenses</span><span class="val">' + fmtD(coverCost) + '</span></div>' : '')
            +   '<div class="bo-fld-stat"><span class="lbl">Current Fund Spent</span><span class="val bo-fld-stat-accent">' + fmtD(totalCost) + '</span></div>'
            + (!isStaff ? '<div class="bo-fld-stat"><span class="lbl">Remaining</span><span class="val ' + varClass + '">' + fmtD(variance) + '</span></div>' : '')
            + '</div>'
            + '<div class="bo-fld-card-health">'
            +   '<span class="mvp-health-badge ' + hClass + '">' + hLabel + '</span>'
            +   '<span class="bo-fld-card-pct">' + spentPct.toFixed(1) + '% used</span>'
            + '</div>'
            + '<div class="bo-fld-card-progress"><div class="bo-fld-card-progress-fill" style="width:' + spentPct.toFixed(1) + '%;background:' + barClr + '"></div></div>'
            + '<div class="bo-fld-card-meta">' + footerMeta + '</div>'
            + '<button class="bo-fld-card-cta" onclick="mvpOvNavigate(\'detail\',\'' + fid + '\')">'
            +   'Open Project <span style="margin-left:6px">→</span>'
            + '</button>'
            + '</div>';
    }).join('');
}

// Opens the Expenses tab and navigates to a folder's project list
function mvpOpenFolderInExpenses(folderId) {
    if (typeof switchView === 'function') switchView('expExpenses');
    setTimeout(function() { mvpNavigate('detail', folderId); }, 50);
}

/* ── Overview Tab — 2-state navigation ────────────────── */
let _mvpOvCurrentFolderId = null;

function mvpOvNavigate(state, folderId) {
    var s1 = document.getElementById('mvpOvFolderState');
    var s2 = document.getElementById('mvpOvDetailState');
    if (!s1 || !s2) return;
    s1.style.display = 'none';
    s2.style.display = 'none';

    if (state === 'folders') {
        s1.style.display = '';
        mvpRenderOverviewFolderGrid();
    } else if (state === 'detail') {
        if (folderId) _mvpOvCurrentFolderId = folderId;
        s2.style.display = '';
        // Subscribe folder data, then render once data arrives
        if (typeof selectFolder === 'function') selectFolder(_mvpOvCurrentFolderId);
        mvpRenderOvFolderDetail(_mvpOvCurrentFolderId);
    }
}

function _ovSetDelta(amtId, badgeId, delta, label) {
    var amtEl   = document.getElementById(amtId);
    var badgeEl = document.getElementById(badgeId);
    if (amtEl) {
        amtEl.textContent = _pcIsOwner() ? (delta >= 0 ? '+' : '-') + _mvpFmt(Math.abs(delta)) : '';
        amtEl.className = 'ov-kpi-lg__delta-amt ' + (delta >= 0 ? 'is-positive' : 'is-negative');
    }
    if (badgeEl) {
        badgeEl.textContent = label;
        badgeEl.className = 'ov-kpi-lg__delta-badge ' + (delta >= 0 ? 'badge--green' : 'badge--red');
    }
}

function _ovSetStatusBadge(id, usedPct) {
    var el = document.getElementById(id);
    if (!el) return;
    if (usedPct > 100) {
        el.className = 'ov-kpi-lg__status-badge badge--danger';
        el.textContent = 'BAD';
    } else if (usedPct > 80) {
        el.className = 'ov-kpi-lg__status-badge badge--warning';
        el.textContent = 'WARNING';
    } else {
        el.className = 'ov-kpi-lg__status-badge';
        el.textContent = usedPct > 60 ? 'ON TRACK' : 'HEALTHY';
    }
}

function mvpRenderOvFolderDetail(folderId) {
    if (_pcEnsureReportOverhead(() => mvpRenderOvFolderDetail(folderId))) return;
    var fid    = folderId || _mvpOvCurrentFolderId;
    var folder = expFolders.find(function(f) { return f.id === fid; });
    if (!folder) return;

    var fmt = n => _pcIsOwner() ? _mvpFmt(n) : '';

    // Folder header
    setText('mvpOvDetailName',    folder.name    || 'Unnamed Folder');
    setText('mvpOvDetailDesc',    folder.description || '');
    var createdStr = '';
    if (folder.createdAt) {
        var ts = folder.createdAt.toDate ? folder.createdAt.toDate() : new Date(folder.createdAt);
        createdStr = 'Created ' + ts.toLocaleDateString('en-PH', { year:'numeric', month:'long', day:'numeric' });
    }
    setText('mvpOvDetailCreated', createdStr);

    // Aggregate data
    var scopeIds = _pcReportFolderIds(fid);
    var fProjs     = expProjects.filter(function(p) { return scopeIds.has(p.folderId); });
    var clientProjs = fProjs.filter(function(p) { return p.fundingType !== 'president'; });
    var presProjs   = fProjs.filter(function(p) { return p.fundingType === 'president'; });
    var presProjIds = presProjs.map(function(p) { return p.id; });

    var model = _pcReportModel(fid);
    var totals = model.totals || { budget:0, mats:0, labor:0, cover:0, totalSpent:0 };
    var contract = _pcIsOwner() ? expFolders.filter(f => scopeIds.has(f.id)).reduce((s, f) => s + (Number(f.totalBudget) || 0), 0) : 0;
    var budgetRcv = totals.budget;
    var matCost = totals.mats;
    var labCost = totals.labor;
    var coverCost = totals.cover;
    var totalSpent = totals.totalSpent;
    var remaining  = budgetRcv - totalSpent;
    var spentPct   = budgetRcv > 0 ? Math.min((totalSpent / budgetRcv) * 100, 100) : 0;
    var remPct     = 100 - spentPct;
    var matPct     = budgetRcv > 0 ? Math.min((matCost  / budgetRcv) * 100, 100) : 0;
    var labPct     = budgetRcv > 0 ? Math.min((labCost  / budgetRcv) * 100, 100) : 0;
    var totalOfContract = contract > 0 ? Math.min((totalSpent / contract) * 100, 100) : 0;
    var coverOfContract = contract > 0 ? Math.min((coverCost / contract) * 100, 100) : 0;
    var hClass     = _mvpHealthClass(remPct);
    var hLabel     = _mvpHealthLabel(remPct);

    // ── Health badge (section header)
    var badge = document.getElementById('mvpOvHealthBadge');
    if (badge) { badge.className = 'mvp-health-badge ' + hClass; badge.textContent = hLabel; }

    // ── Row 1: TOTAL CONTRACT card
    setText('mvpOvKpiContractVal', fmt(contract));
    var cDelta1 = contract - budgetRcv;
    var cDelta2 = contract - totalSpent;
    // Contract − Fund Allocated: Contract less allocated funds, never profit.
    _ovSetDelta('mvpOvKpiContractDelta1', 'mvpOvKpiContractDelta1Badge', cDelta1, PF_LABELS.contractLessAllocated);
    _ovSetDelta('mvpOvKpiContractDelta2', 'mvpOvKpiContractDelta2Badge', cDelta2,
        cDelta2 >= 0 ? 'Under Budget' : 'Over Budget');
    _ovSetStatusBadge('mvpOvKpiContractStatusBadge', totalOfContract);
    setText('mvpOvKpiContractPct', totalOfContract.toFixed(1) + '%');

    // ── Row 1: TOTAL FUND ALLOCATED card
    setText('mvpOvKpiReceivedVal', fmt(budgetRcv));
    setText('mvpOvKpiReceivedSub', clientProjs.length + ' billing month' + (clientProjs.length !== 1 ? 's' : ''));
    var rDelta = budgetRcv - totalSpent;
    _ovSetDelta('mvpOvKpiReceivedDelta', 'mvpOvKpiReceivedDeltaBadge', rDelta,
        rDelta >= 0 ? 'Good' : 'Deficit');
    _ovSetStatusBadge('mvpOvKpiReceivedStatusBadge', spentPct);
    setText('mvpOvKpiReceivedPct', spentPct.toFixed(1) + '%');

    // ── Row 1: COVER EXPENSES card
    setText('mvpOvKpiCoverVal', coverCost > 0 ? fmt(coverCost) : '—');
    setText('mvpOvKpiCoverSub', presProjs.length + ' month' + (presProjs.length !== 1 ? 's' : '') + ' covered');
    // Budget Status = cover expenses as % of 10% allowance (10% of budget received = 100%)
    // Budget Status = cover expenses as % of contract value (original)
    var coverBadge = document.getElementById('mvpOvKpiCoverStatusBadge');
    if (coverBadge) {
        coverBadge.className = 'ov-kpi-lg__status-badge ov-kpi-lg__status-badge--none';
        if (coverCost > 0) {
            var cp = coverOfContract;
            coverBadge.className   = 'ov-kpi-lg__status-badge' + (cp >= 5 ? ' badge--danger' : cp >= 2 ? ' badge--warning' : '');
            coverBadge.textContent = cp >= 5 ? 'BAD' : cp >= 2 ? 'WARNING' : 'HEALTHY';
        } else {
            coverBadge.textContent = 'NONE';
        }
    }
    setText('mvpOvKpiCoverPct', coverOfContract.toFixed(1) + '%');

    // ── Row 2: MATERIALS card
    var expCount = expExpenses.filter(function(e) { return fProjs.some(function(p) { return p.id === e.projectId; }); }).length
        + _expNoPeriodRows(null).filter(function(e) { return scopeIds.has(e.folderId); }).length;
    setText('mvpOvKpiMatVal', fmt(matCost));
    setText('mvpOvKpiMatSub', expCount + ' transaction' + (expCount !== 1 ? 's' : '') + ' · ' + matPct.toFixed(1) + '% of budget');
    setText('mvpOvKpiMatSub2', expCount + ' transaction' + (expCount !== 1 ? 's' : ''));
    setText('mvpOvKpiMatPct', matPct.toFixed(1) + '%');
    setStyle('mvpOvKpiMatBar', 'width', Math.min(matPct, 100).toFixed(1) + '%');

    // ── Row 2: LABOR card
    var workerSet = new Set(expPayroll.map(function(p) { return p.workerName || p.id; }));
    setText('mvpOvKpiLabVal', fmt(labCost));
    setText('mvpOvKpiLabSub', workerSet.size + ' worker' + (workerSet.size !== 1 ? 's' : '') + ' · ' + labPct.toFixed(1) + '% of budget');
    setText('mvpOvKpiLabSub2', workerSet.size + ' worker' + (workerSet.size !== 1 ? 's' : ''));
    setText('mvpOvKpiLabPct', labPct.toFixed(1) + '%');
    setStyle('mvpOvKpiLabBar', 'width', Math.min(labPct, 100).toFixed(1) + '%');

    // ── Row 2: TOTAL COST card
    setText('mvpOvKpiTotalVal', fmt(totalSpent));
    setText('mvpOvKpiTotalSub', totalOfContract.toFixed(1) + '% of contract value');
    setText('mvpOvKpiTotalPct', totalOfContract.toFixed(1) + '%');
    setStyle('mvpOvKpiTotalBar', 'width', Math.min(totalOfContract, 100).toFixed(1) + '%');

    // ── Staff card mirrors (same data, card style matching Expenses module) ──
    setText('staffOvTotalVal',   fmt(totalSpent));
    setText('staffOvMatVal',     fmt(matCost));
    setText('staffOvLabVal',     fmt(labCost));
    setText('staffOvCoverVal',   coverCost > 0 ? fmt(coverCost) : '—');
    setText('staffOvCoverSub',   presProjs.length + ' month' + (presProjs.length !== 1 ? 's' : '') + ' covered');
    setText('staffOvCoverPct',   coverOfContract.toFixed(1) + '%');
    setText('staffOvMatCardVal', fmt(matCost));
    setText('staffOvMatPct',     matPct.toFixed(1) + '%');
    setText('staffOvLabCardVal', fmt(labCost));
    setText('staffOvLabPct',     labPct.toFixed(1) + '%');
    var staffCoverBadge = document.getElementById('staffOvCoverBadge');
    if (staffCoverBadge) {
        var scLbl, scCls;
        if (coverCost <= 0)              { scLbl = 'NONE';    scCls = 'mvp-health-badge mvp-health-healthy'; }
        else if (coverOfContract >= 5)   { scLbl = 'BAD';     scCls = 'mvp-health-badge mvp-health-danger'; }
        else if (coverOfContract >= 2)   { scLbl = 'WARNING'; scCls = 'mvp-health-badge mvp-health-warning'; }
        else                             { scLbl = 'HEALTHY'; scCls = 'mvp-health-badge mvp-health-healthy'; }
        staffCoverBadge.className   = scCls;
        staffCoverBadge.textContent = scLbl;
    }

    // ── Row 3: Percentage KPI cards
    var rcvPct  = contract > 0 ? ((contract - budgetRcv) / contract) * 100 : 0;
    var remBPct = contract > 0 ? ((contract - totalSpent) / contract) * 100 : 0;
    var rcvColor  = rcvPct  < 0 ? '#dc2626' : '#0891b2';
    var remBColor = remBPct < 0 ? '#dc2626' : '#059669';
    setText('mvpOvKpiRcvPctVal',  rcvPct.toFixed(1)  + '%');
    setText('mvpOvKpiRcvPctAmt',  fmt(Math.abs(contract - budgetRcv)));
    setText('mvpOvKpiRcvPctSub',  'of contract remaining to bill');
    setStyle('mvpOvKpiRcvPctBar',  'width',      Math.min(Math.abs(rcvPct), 100).toFixed(1) + '%');
    setStyle('mvpOvKpiRcvPctBar',  'background', rcvColor);
    setText('mvpOvKpiRemPctVal',  remBPct.toFixed(1) + '%');
    setText('mvpOvKpiRemPctAmt',  fmt(Math.abs(contract - totalSpent)));
    setText('mvpOvKpiRemPctSub',  'of contract remaining');
    setStyle('mvpOvKpiRemPctBar',  'width',      Math.min(Math.abs(remBPct), 100).toFixed(1) + '%');
    setStyle('mvpOvKpiRemPctBar',  'background', remBColor);

    // ── Variance card
    var varEl = document.getElementById('mvpOvVarianceAmt');
    if (varEl) {
        varEl.textContent = fmt(Math.abs(remaining));
        var amtEl = varEl.closest('.ov-variance-amount');
        if (amtEl) amtEl.classList.toggle('is-negative', remaining < 0);
    }
    setText('mvpOvUtilizedPct', spentPct.toFixed(1) + '%');

    // Stacked bar
    var remBarPct = Math.max(0, remPct);
    setStyle('mvpOvStackMat', 'width', matPct.toFixed(2) + '%');
    setStyle('mvpOvStackLab', 'width', labPct.toFixed(2) + '%');
    setStyle('mvpOvStackRem', 'width', remBarPct.toFixed(2) + '%');
    setText('mvpOvLegMat', matPct.toFixed(1) + '%');
    setText('mvpOvLegLab', labPct.toFixed(1) + '%');
    setText('mvpOvLegRem', remBarPct.toFixed(1) + '%');

    // Billing periods
    mvpRenderOvBillingPeriods(fid);

}

function mvpRenderOvBillingPeriods(folderId) {
    if (_pcEnsureReportOverhead(() => mvpRenderOvBillingPeriods(folderId))) return;
    var grid = document.getElementById('mvpOvPeriodGrid');
    if (!grid) return;
    var fid = folderId || _mvpOvCurrentFolderId;
    var model = _pcReportModel(fid);
    var owner = _pcIsOwner();
    setText('mvpOvPeriodCount', model.rows.length + ' periods');
    var summary = document.getElementById('mvpOvAllocationReport');
    if (summary) summary.innerHTML = _pcAllocationReportHtml(model);
    grid.innerHTML = model.rows.map(function(row) {
        var pid = _mvpEsc(row.id);
        var stats = owner ? [['Materials',row.mats],['Labor',row.labor],['Overhead',row.overhead],
            ['Current Fund Spent',row.totalSpent],['Remaining',row.remaining]] : [];
        return '<div class="bo-period-card"><div class="bo-period-card-head"><div class="bo-period-card-title">'
            + '<div class="bo-period-card-name">' + _mvpEsc(row.label) + '</div>'
            + '<div class="bo-period-card-funding">' + _mvpEsc(row.status) + '</div></div>'
            + '<div class="bo-fld-card-actions">'
            + '<button class="bo-icon-btn" onclick="mvpOvOpenPeriodDetail(\'' + _mvpEsc(fid) + '\',\'' + pid + '\')" aria-label="View period details" title="View period details"><i data-lucide="eye"></i></button>'
            + '<button class="bo-icon-btn" onclick="openEditProjectModal(\'' + pid + '\')" aria-label="Edit period" title="Edit period"><i data-lucide="pencil"></i></button>'
            + '<button class="bo-icon-btn bo-icon-btn-danger" onclick="confirmDeleteProject(\'' + pid + '\')" aria-label="Delete period" title="Delete period"><i data-lucide="trash-2"></i></button>'
            + '</div></div><dl class="pc-period-actuals">' + stats.map(function(pair) {
                return '<div><dt>' + pair[0] + '</dt><dd>' + _pcReportMoney(pair[1]) + '</dd></div>';
            }).join('') + '</dl>' + _pcPeriodAllocationHtml(row) + '</div>';
    }).join('') || '<p class="pc-report-note">No billing periods yet.</p>';
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// ─── (Client Payments Panel removed) ──────────────────────────────────────────

async function _ovRenderPayments(folder) {
    var listEl = document.getElementById('mvpOvPaymentList');
    if (!listEl) return;

    var clientEmail = folder ? folder.clientEmail : null;

    if (!clientEmail) {
        listEl.innerHTML = '<div style="color:#9ca3af;font-size:13px;padding:16px 0;">No client assigned to this project folder.</div>';
        return;
    }

    listEl.innerHTML = '<div style="color:#9ca3af;font-size:13px;padding:16px 0;">Loading…</div>';

    try {
        var snap = await db.collection('paymentRequests')
            .where('clientEmail', '==', clientEmail)
            .get();

        var docs = snap.docs.slice().sort(function(a, b) {
            var at = a.data().createdAt, bt = b.data().createdAt;
            var am = at ? (at.seconds || 0) : 0, bm = bt ? (bt.seconds || 0) : 0;
            return bm - am;
        });

        if (snap.empty) {
            listEl.innerHTML = '<div style="color:#9ca3af;font-size:13px;padding:20px 0;text-align:center;">No payment requests yet. Click <strong>Add Payment</strong> to create one.</div>';
            return;
        }

        var statusMap = {
            pending:         { label: 'Pending',        bg: '#fffbeb', color: '#d97706' },
            submitted:       { label: 'Under Review',   bg: '#eff6ff', color: '#1d4ed8' },
            partial_pending: { label: 'Partial Pending', bg: '#ffedd5', color: '#c2410c' },
            partial_approved:{ label: 'Partial Approved', bg: '#ecfdf5', color: '#059669' },
            verified:        { label: 'Paid',           bg: '#d1fae5', color: '#065f46' },
            rejected:        { label: 'Rejected',       bg: '#fee2e2', color: '#b91c1c' },
        };

        function _fmtTs(ts) {
            if (!ts) return '—';
            var d = ts.toDate ? ts.toDate() : new Date(ts.seconds ? ts.seconds * 1000 : ts);
            return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
        }

        function _fmtAmt(n) {
            return '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }

        var rows = docs.map(function(doc) {
            var r  = doc.data();
            var st = statusMap[r.status] || { label: r.status, bg: '#f3f4f6', color: '#6b7280' };
            return '<div style="display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #f3f4f6;">'
                + '<div style="flex:1;min-width:0;">'
                +   '<div style="font-size:13.5px;font-weight:600;color:#111827;">' + (r.billingPeriod || r.description || '—') + '</div>'
                +   '<div style="font-size:12px;color:#6b7280;margin-top:2px;">' + (r.projectName || '') + (r.projectName && r.createdAt ? ' · ' : '') + _fmtTs(r.createdAt) + '</div>'
                + '</div>'
                + '<div style="text-align:right;white-space:nowrap;">'
                +   '<div style="font-size:13.5px;font-weight:700;color:#111827;">' + _fmtAmt(r.amount) + '</div>'
                +   '<span style="display:inline-block;margin-top:3px;padding:2px 8px;border-radius:99px;font-size:11px;font-weight:600;background:' + st.bg + ';color:' + st.color + ';">' + st.label + '</span>'
                + '</div>'
                + '</div>';
        }).join('');

        listEl.innerHTML = '<div style="padding:0 2px;">' + rows + '</div>';

    } catch (e) {
        listEl.innerHTML = '<div style="color:#b91c1c;font-size:13px;padding:16px 0;">Could not load payments: ' + e.message + '</div>';
    }
}

// ─── Billing Period Detail Modal ─────────────────────────────────────────────
var _pdDonutChart = null;
var _pdBarChart   = null;

function mvpOvOpenPeriodDetail(_folderId, projectId) {
    var modal = document.getElementById('mvpPeriodDetailModal');
    if (!modal) return;

    var proj = expProjects.find(function(p) { return p.id === projectId; });
    if (!proj) { mvpClosePeriodDetail(); return; }
    if (_pcEnsureReportOverhead(() => mvpOvOpenPeriodDetail(_folderId, projectId))) return;
    modal.dataset.projectId = projectId;

    var model = _pcReportModel(proj.folderId, { projectId });
    var row = model.rows[0];
    if (!row) return;
    var allocationEl = document.getElementById('pdAllocation');
    if (allocationEl) allocationEl.innerHTML = _pcPeriodAllocationHtml(row);
    var owner = _pcIsOwner();
    modal.querySelectorAll('.pd-charts-row, .pd-util-section').forEach(el => { el.style.display = owner ? '' : 'none'; });
    if (!owner) {
        ['pdKpiRow','pdExpensesSection','pdPayrollSection','pdDonutLegend'].forEach(id => { document.getElementById(id).innerHTML = ''; });
        document.getElementById('pdBudgetAmt').textContent = '';
        document.getElementById('pdTitle').textContent = row.label;
        document.getElementById('pdUtilPct').textContent = '';
        document.getElementById('pdUtilFill').style.width = '0';
        if (_pdDonutChart) { _pdDonutChart.destroy(); _pdDonutChart = null; }
        if (_pdBarChart) { _pdBarChart.destroy(); _pdBarChart = null; }
        modal.style.display = 'flex'; document.body.style.overflow = 'hidden';
        return;
    }
    var budget   = row.budget;
    var pName    = ((proj.month || '') + ' ' + (proj.year || '')).trim();
    var projExps = model.expenses;
    var projPay  = model.payroll;
    var matTotal = row.mats;
    var labTotal = row.labor;
    var total    = row.totalSpent;
    var remain   = budget - total;
    var usedPct  = budget > 0 ? (total / budget) * 100 : 0;

    function fmtM(n) {
        return '₱' + (n||0).toLocaleString('en-PH', {minimumFractionDigits:2, maximumFractionDigits:2});
    }

    // Header
    document.getElementById('pdTitle').textContent      = pName || '—';
    document.getElementById('pdBudgetAmt').textContent  = fmtM(budget);

    // Colour header based on health
    var hdr = document.getElementById('pdHeader');
    hdr.style.background = usedPct > 100 ? '#7f1d1d' : usedPct > 80 ? '#78350f' : '#1a4731';

    // KPI Badges
    var remCls  = remain < 0 ? 'pd-kpi--remaining' : 'pd-kpi--remaining positive';
    var usedCls = usedPct > 100 ? 'pd-kpi--used' : 'pd-kpi--used good';
    document.getElementById('pdKpiRow').innerHTML =
        '<div class="pd-kpi-badge pd-kpi--expenses"><div class="pd-kpi-badge__label">Expenses</div><div class="pd-kpi-badge__value">' + fmtM(matTotal) + '</div></div>'
      + '<div class="pd-kpi-badge pd-kpi--payroll"><div class="pd-kpi-badge__label">Labor</div><div class="pd-kpi-badge__value">' + fmtM(labTotal) + '</div></div>'
      + '<div class="pd-kpi-badge"><div class="pd-kpi-badge__label">Overhead</div><div class="pd-kpi-badge__value">' + fmtM(row.overhead) + '</div></div>'
      + '<div class="pd-kpi-badge pd-kpi--total"><div class="pd-kpi-badge__label">Current Fund Spent</div><div class="pd-kpi-badge__value">' + fmtM(total) + '</div></div>'
      + '<div class="pd-kpi-badge ' + remCls + '"><div class="pd-kpi-badge__label">Remaining</div><div class="pd-kpi-badge__value">' + fmtM(remain) + '</div></div>'
      + '<div class="pd-kpi-badge ' + usedCls + '"><div class="pd-kpi-badge__label">Used %</div><div class="pd-kpi-badge__value">' + usedPct.toFixed(1) + '%</div></div>';

    // Utilization bar
    var remPct = 100 - usedPct;
    document.getElementById('pdUtilPct').textContent = remPct.toFixed(1) + '% remaining';
    var fillPct = Math.min(usedPct, 100);
    var fillClr = usedPct > 100 ? '#ef4444' : usedPct > 80 ? '#f97316' : usedPct > 60 ? '#f59e0b' : '#10b981';
    var fill = document.getElementById('pdUtilFill');
    fill.style.width      = fillPct + '%';
    fill.style.background = fillClr;

    // ── Charts ──────────────────────────────────────────────────────────────
    // Destroy old charts
    if (_pdDonutChart) { _pdDonutChart.destroy(); _pdDonutChart = null; }
    if (_pdBarChart)   { _pdBarChart.destroy();   _pdBarChart   = null; }

    // Category Breakdown (donut)
    var categories = _pcReportCategories(projExps, labTotal, row.overhead);
    var catLabels = categories.map(item => item.label);
    var catVals = categories.map(item => item.amount);
    var palette   = ['#3b82f6','#10b981','#f59e0b','#ef4444','#8b5cf6','#06b6d4','#f97316','#ec4899','#84cc16','#6366f1'];
    var catColors = catLabels.map(function(_, i) { return palette[i % palette.length]; });

    var donutCtx = document.getElementById('pdDonutChart').getContext('2d');
    if (catVals.length === 0) catLabels = ['No data'], catVals = [0], catColors = ['#e5e7eb'];
    _pdDonutChart = new Chart(donutCtx, {
        type: 'doughnut',
        data: { labels: catLabels, datasets: [{ data: catVals, backgroundColor: catColors, borderWidth: 2, borderColor: '#fff' }] },
        options: {
            cutout: '62%', responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: { callbacks: {
                label: function(ctx) { return ' ' + fmtM(ctx.raw); }
            }}}
        }
    });
    // Legend
    var legend = document.getElementById('pdDonutLegend');
    legend.innerHTML = catLabels.map(function(lbl, i) {
        return '<div class="pd-legend-item"><div class="pd-legend-dot" style="background:' + catColors[i] + '"></div><span>' + _mvpEsc(lbl) + '</span></div>';
    }).join('');

    // Budget vs Actual (bar)
    var barCtx = document.getElementById('pdBarChart').getContext('2d');
    _pdBarChart = new Chart(barCtx, {
        type: 'bar',
        data: {
            labels: ['Budget', 'Materials', 'Labor', 'Overhead', 'Total'],
            datasets: [{
                label: '₱',
                data: [budget, matTotal, labTotal, row.overhead, total],
                backgroundColor: ['#3b82f6','#f97316','#ef4444','#c8a45a', total > budget ? '#ef4444' : '#10b981'],
                borderRadius: 6, borderSkipped: false
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: { callbacks: {
                label: function(ctx) { return ' ' + fmtM(ctx.raw); }
            }}},
            scales: {
                y: { ticks: { callback: function(v) { return '₱' + (v/1000).toFixed(0) + 'k'; } }, grid: { color: '#f3f4f6' } },
                x: { grid: { display: false } }
            }
        }
    });

    // ── Grouped Expenses Table — grouped by category (payment method) ────────
    var expSection = document.getElementById('pdExpensesSection');
    if (!projExps.length) {
        expSection.innerHTML = '<div class="pd-empty">No expenses for this period.</div>';
    } else {
        // Group by category (which stores the payment method: Cash, GCash, Bank, Lalamove…)
        var groups = {};
        projExps.forEach(function(e) {
            var grp = (e.category || 'Uncategorized').toUpperCase();
            if (!groups[grp]) groups[grp] = [];
            groups[grp].push(e);
        });
        var grpColors = ['#1d4ed8','#065f46','#7c3aed','#b45309','#b91c1c','#0f766e','#1e3a5f'];
        var gi = 0;
        var html = '';
        Object.keys(groups).forEach(function(grp) {
            var items  = groups[grp];
            var subttl = items.reduce(function(s,e) { return s+(parseFloat(e.amount)||0); }, 0);
            var clr    = grpColors[gi % grpColors.length]; gi++;
            html += '<div class="pd-group-header" style="background:' + clr + '">'
                  +   '<span>' + _mvpEsc(grp) + ' <small style="opacity:.7;font-weight:400">(' + items.length + ' item' + (items.length!==1?'s':'') + ')</small></span>'
                  +   '<span>Subtotal: ' + fmtM(subttl) + '</span>'
                  + '</div>'
                  + '<table class="pd-group-table"><thead><tr>'
                  +   '<th>#</th><th>Item Name</th><th>Qty</th><th>Date</th><th style="text-align:right">Amount</th>'
                  + '</tr></thead><tbody>';
            items.forEach(function(e, idx) {
                var dt = e.dateTime ? e.dateTime.split('T')[0] : (e.date || '—');
                html += '<tr>'
                      + '<td>' + (idx+1) + '</td>'
                      + '<td>' + _mvpEsc(e.expenseName || '—') + '</td>'
                      + '<td>' + (e.quantity || 1) + '</td>'
                      + '<td>' + _mvpEsc(dt) + '</td>'
                      + '<td style="text-align:right;font-weight:600">' + fmtM(parseFloat(e.amount)||0) + '</td>'
                      + '</tr>';
            });
            html += '<tr class="pd-group-subtotal"><td colspan="4">Subtotal</td><td style="text-align:right">' + fmtM(subttl) + '</td></tr>';
            html += '</tbody></table>';
        });
        expSection.innerHTML = html;
    }

    // ── Payroll Table ───────────────────────────────────────────────────────
    var paySection = document.getElementById('pdPayrollSection');
    if (!projPay.length) {
        paySection.innerHTML = '<div class="pd-empty">No payroll entries for this period.</div>';
    } else {
        var pHtml = '<table class="pd-payroll-table"><thead><tr>'
                  + '<th>#</th><th>Worker</th><th>Role</th><th>Days</th><th>Daily Rate</th><th style="text-align:right">Total</th>'
                  + '</tr></thead><tbody>';
        projPay.forEach(function(p, idx) {
            pHtml += '<tr>'
                   + '<td>' + (idx+1) + '</td>'
                   + '<td>' + _mvpEsc(p.workerName || '—') + '</td>'
                   + '<td>' + _mvpEsc(p.role || '—') + '</td>'
                   + '<td>' + (p.daysWorked || 0) + '</td>'
                   + '<td>' + fmtM(parseFloat(p.dailyRate)||0) + '</td>'
                   + '<td style="text-align:right;font-weight:600">' + fmtM(parseFloat(p.totalSalary)||0) + '</td>'
                   + '</tr>';
        });
        pHtml += '<tr class="pd-group-subtotal"><td colspan="5">Total Payroll</td><td style="text-align:right">' + fmtM(projPay.reduce((sum, p) => sum + (Number(p.totalSalary) || 0), 0)) + '</td></tr>';
        pHtml += '</tbody></table>';
        paySection.innerHTML = pHtml;
    }

    // Show modal
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function mvpClosePeriodDetail(e) {
    if (e && e.target !== document.getElementById('mvpPeriodDetailModal')) return;
    var modal = document.getElementById('mvpPeriodDetailModal');
    if (modal) { modal.style.display = 'none'; delete modal.dataset.projectId; }
    ['pdAllocation','pdKpiRow','pdExpensesSection','pdPayrollSection','pdDonutLegend'].forEach(id => {
        var el = document.getElementById(id); if (el) el.innerHTML = '';
    });
    ['pdTitle','pdBudgetAmt','pdUtilPct'].forEach(id => {
        var el = document.getElementById(id); if (el) el.textContent = '';
    });
    var fill = document.getElementById('pdUtilFill');
    if (fill) fill.style.width = '0';
    document.body.style.overflow = '';
    if (_pdDonutChart) { _pdDonutChart.destroy(); _pdDonutChart = null; }
    if (_pdBarChart)   { _pdBarChart.destroy();   _pdBarChart   = null; }
}

// ═══════════════════════════════════════════════════════════
// MVP PAYROLL VIEW — 3-state navigation
// ═══════════════════════════════════════════════════════════
var _mvpPayCurrentFolderId  = null;
var _mvpPayCurrentProjectId = null;

function mvpPayNavigate(state, folderId) {
    var s1 = document.getElementById('mvpPayFolderState');
    var s2 = document.getElementById('mvpPayProjectState');
    var s3 = document.getElementById('mvpPayDetailState');
    if (!s1) return;
    s1.style.display = 'none';
    if (s2) s2.style.display = 'none';
    s3.style.display = 'none';

    if (state === 'folders') {
        s1.style.display = '';
        mvpPayRenderFolderGrid();
    } else if (state === 'detail') {
        _mvpPayCurrentFolderId  = folderId || null;
        _mvpPayCurrentProjectId = null; // folder-level: all periods
        s3.style.display = '';
        // Breadcrumb
        var folder = expFolders.find(function(f) { return f.id === folderId; });
        var bf2 = document.getElementById('mvpPayBreadFolder2');
        if (bf2) bf2.textContent = folder ? folder.name : 'Folder';
        // Badge showing folder name + all months
        var badge = document.getElementById('mvpPayFolderBadge');
        if (badge) badge.textContent = (folder ? folder.name : 'Folder') + ' \u2014 All Months';
        mvpPayRenderTable();
    }
}

function mvpPayRenderFolderGrid() {
    var grid = document.getElementById('mvpPayFolderGrid');
    if (!grid) return;

    if (!expFolders.length) {
        grid.innerHTML = '<div class="mvp-empty-state">'
            + '<svg viewBox="0 0 24 24" fill="none" stroke="#d1d5db" stroke-width="1.5" width="52" height="52"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>'
            + '<p style="color:#9ca3af;margin-top:0.75rem;font-size:0.9rem;">No project folders yet.</p>'
            + '</div>';
        return;
    }

    grid.innerHTML = expFolders.map(function(folder) {
        var fProjs    = expProjects.filter(function(p) { return p.folderId === folder.id; });
        var totalPay  = fProjs.reduce(function(s, p) {
            return s + _ovAllPayroll.filter(function(x) { return x.projectId === p.id; })
                .reduce(function(s2, x) { return s2 + (parseFloat(x.totalSalary) || 0); }, 0);
        }, 0);
        // unique workers
        var workerSet = {};
        _ovAllPayroll.filter(function(x) {
            return fProjs.some(function(p) { return p.id === x.projectId; });
        }).forEach(function(x) { if (x.workerName) workerSet[x.workerName] = 1; });
        var workerCount = Object.keys(workerSet).length;
        var fid = folder.id;

        return '<div class="mvp-folder-card">'
            + '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:0.25rem;">'
            +   '<div style="font-size:1.0625rem;font-weight:700;color:#111827;">' + _mvpEsc(folder.name || 'Unnamed') + '</div>'
            + '</div>'
            + '<div style="font-size:0.8125rem;color:#9ca3af;margin-bottom:1rem;">' + _mvpEsc(folder.description || 'No description') + '</div>'
            + '<div style="display:flex;flex-direction:column;gap:0;">'
            +   '<div style="display:flex;justify-content:space-between;padding:0.35rem 0;border-bottom:1px solid #f3f4f6;font-size:0.85rem;">'
            +     '<span style="color:#6b7280;">Total Payroll</span>'
            +     '<span style="font-weight:700;color:#111827;">&#8369;' + _fmtD(totalPay) + '</span>'
            +   '</div>'
            +   '<div style="display:flex;justify-content:space-between;padding:0.35rem 0;border-bottom:1px solid #f3f4f6;font-size:0.85rem;">'
            +     '<span style="color:#6b7280;">Billing Periods</span>'
            +     '<span style="font-weight:600;color:#374151;">' + fProjs.length + '</span>'
            +   '</div>'
            +   '<div style="display:flex;justify-content:space-between;padding:0.35rem 0;font-size:0.85rem;">'
            +     '<span style="color:#6b7280;">Workers</span>'
            +     '<span style="font-weight:600;color:#374151;">' + workerCount + '</span>'
            +   '</div>'
            + '</div>'
            + '<button class="ov-folder-card__view-btn" style="margin-top:1.1rem;" onclick="mvpPayNavigate(\'detail\',\'' + fid + '\')">'
            +   'Open &rarr;'
            + '</button>'
            + '</div>';
    }).join('');
}

function mvpPayRenderProjectGrid(folderId) {
    var grid = document.getElementById('mvpPayProjectGrid');
    var bf   = document.getElementById('mvpPayBreadFolder');
    var folder = expFolders.find(function(f) { return f.id === folderId; });
    if (bf) bf.textContent = folder ? folder.name : 'Folder';
    if (!grid) return;

    var fProjs = expProjects.filter(function(p) { return p.folderId === folderId; });
    if (!fProjs.length) {
        grid.innerHTML = '<div class="mvp-empty-state"><p style="color:#9ca3af;">No billing periods in this folder.</p></div>';
        return;
    }

    grid.innerHTML = fProjs.map(function(p) {
        var payTotal = _ovAllPayroll.filter(function(x) { return x.projectId === p.id; })
            .reduce(function(s, x) { return s + (parseFloat(x.totalSalary) || 0); }, 0);
        var entries  = _ovAllPayroll.filter(function(x) { return x.projectId === p.id; }).length;
        var workerSet = {};
        _ovAllPayroll.filter(function(x) { return x.projectId === p.id; })
            .forEach(function(x) { if (x.workerName) workerSet[x.workerName] = 1; });
        var workers = Object.keys(workerSet).length;
        var label   = (p.month || '') + ' ' + (p.year || '');
        var pid = p.id;
        var fid = folderId;

        return '<div class="mvp-project-card">'
            + '<div style="font-size:1rem;font-weight:700;color:#111827;margin-bottom:0.15rem;">' + _mvpEsc(label) + '</div>'
            + '<div style="font-size:0.8rem;color:#9ca3af;margin-bottom:0.85rem;">' + _mvpEsc(p.name || folder ? (folder.name || '') : '') + '</div>'
            + '<div style="font-size:1.3rem;font-weight:800;color:#111827;margin-bottom:0.2rem;">&#8369;' + _fmtD(payTotal) + '</div>'
            + '<div style="font-size:0.8rem;color:#6b7280;margin-bottom:0.85rem;">' + workers + ' worker' + (workers !== 1 ? 's' : '') + ' &bull; ' + entries + ' entr' + (entries !== 1 ? 'ies' : 'y') + '</div>'
            + '<button class="ov-folder-card__view-btn" onclick="mvpPayNavigate(\'detail\',\'' + fid + '\',\'' + pid + '\')">'
            +   'View Payroll &rarr;'
            + '</button>'
            + '</div>';
    }).join('');
}

function mvpPayRenderTable() {
    var tbody = document.getElementById('mvpPayTbody');
    if (!tbody) return;

    var search = (document.getElementById('mvpPaySearchInput') || {}).value || '';
    // Use global cache filtered to current project
    // Show all payroll for the current folder (all billing periods combined)
    var folderProjectIds = expProjects
        .filter(function(p) { return p.folderId === _mvpPayCurrentFolderId; })
        .map(function(p) { return p.id; });
    var rows = _ovAllPayroll.filter(function(x) { return folderProjectIds.indexOf(x.projectId) !== -1; });

    if (search) {
        rows = rows.filter(function(r) {
            return (r.workerName || '').toLowerCase().includes(search.toLowerCase());
        });
    }

    if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="exp-empty-row">'
            + (search ? 'No workers match your search.' : 'No payroll entries yet. Click + Add Payroll Entry.')
            + '</td></tr>';
        return;
    }

    var grandTotal = rows.reduce(function(s, r) { return s + (parseFloat(r.totalSalary) || 0); }, 0);

    tbody.innerHTML = rows.map(function(r) {
        return '<tr>'
            + '<td>' + (typeof formatDate === 'function' ? formatDate(r.paymentDate) : (r.paymentDate || '—')) + '</td>'
            + '<td><strong>' + _mvpEsc(r.workerName || '—') + '</strong></td>'
            + '<td>' + _mvpEsc(r.role || '—') + '</td>'
            + '<td class="exp-notes-cell">' + (r.notes ? '<span class="exp-notes-text">' + _mvpEsc(r.notes) + '</span>' : '<span class="exp-notes-empty">—</span>') + '</td>'
            + '<td>' + (r.daysWorked || 0) + '</td>'
            + '<td>&#8369;' + (typeof formatNum === 'function' ? formatNum(r.dailyRate) : (r.dailyRate || 0)) + '</td>'
            + '<td>&#8369;' + (typeof formatNum === 'function' ? formatNum(r.totalSalary) : (r.totalSalary || 0)) + '</td>'
            + '<td>' + (typeof getReceiptThumbsHTML === 'function' ? getReceiptThumbsHTML(r) : '—') + '</td>'
            + '<td class="exp-action-cell">'
            +   '<button class="exp-icon-btn exp-icon-btn-edit" title="Edit" onclick="openEditPayrollModal(\'' + r.id + '\')"><i data-lucide="pencil"></i></button>'
            +   '<button class="exp-icon-btn exp-icon-btn-danger" title="Delete" onclick="deletePayroll(\'' + r.id + '\')"><i data-lucide="trash-2"></i></button>'
            + '</td>'
            + '</tr>';
    }).join('') + '<tr class="exp-total-row">'
        + '<td colspan="6"></td>'
        + '<td class="exp-total-label">TOTAL</td>'
        + '<td class="exp-total-value">&#8369;' + (typeof formatNum === 'function' ? formatNum(grandTotal) : grandTotal.toFixed(2)) + '</td>'
        + '<td></td>'
        + '</tr>';

    if (window.lucide) lucide.createIcons();
}

function mvpPayApplySearch() {
    mvpPayRenderTable();
}

// Helper: format number with 2 decimals (reuse fmtD pattern)
function _fmtD(n) {
    n = parseFloat(n) || 0;
    return n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ── Missing alias functions ───────────────────────────────────

function confirmDeleteFolder(id) { deleteFolder(id); }

// ── Project completion (migration 0064) ───────────────────────────────
// Marking a folder finished writes ONE timestamp. It is a view state: the
// project leaves Project Control's picker and carousel and moves into the
// collapsed "Completed" strip. Nothing is deleted, no money moves, and
// re-opening writes null back.
//
// Deliberately NOT the warranty reserve. Migration 0043 triggers off
// `construction_projects.status = 'completed'` — a different project system
// with a different id space (folders.id != construction_projects.id). Closing
// a folder here creates no warranty_retentions row.
//
// Owner-only. The UI hides the button from staff; this is the second lock, so
// a stale console call cannot change a project's lifecycle.
function _folderName(id) {
    const f = expFolders.find(x => x.id === id);
    return (f && f.name) || 'this project';
}
// Tools (0107, Q20): completing is never blocked, but the confirm names the
// tools still out on the project and its Additional Works jobs — they stay
// in Requests → Tools → Out until returned or handed over.
async function _toolsOutNote(id) {
    if (!window.currentToolsOn) return '';
    let out = [];
    try {
        const { data, error } = await window.sbClient.rpc('tl_project_out', { p_folder: id });
        if (!error && Array.isArray(data)) out = data;
    } catch (_) { out = []; }
    if (!out.length) return '';
    return '\n\n' + out.length + (out.length === 1 ? ' tool is' : ' tools are') + ' still out on this project: '
        + out.map(t => t.label + ' with ' + t.holder_name).join(', ')
        + '. They stay in Requests → Tools → Out until returned or handed over.';
}
async function markFolderComplete(id) {
    if (window.currentUserRole === 'staff') return;
    const ok = await showConfirm(
        'Mark "' + _folderName(id) + '" as complete? It leaves the project selector and moves into the '
        + 'Completed section. Nothing is deleted, its costs still count, and you can re-open it any time.'
        + await _toolsOutNote(id),
        { title: 'Mark as Complete', confirm: 'Mark Complete', tone: 'ok' });
    if (!ok) return;
    try {
        await db.collection('folders').doc(id).update({ completedAt: new Date() });
        showExpNotif('Project marked complete.', 'success');
    } catch (err) {
        showExpNotif('Error: ' + err.message, 'error');
    }
}
async function reopenFolder(id) {
    if (window.currentUserRole === 'staff') return;
    const ok = await showConfirm(
        'Re-open "' + _folderName(id) + '"? It goes back into the project selector as active work.',
        { title: 'Re-open Project', confirm: 'Re-open', tone: 'ok' });
    if (!ok) return;
    try {
        // NULL is the active state — this is an undo, not a second flag.
        await db.collection('folders').doc(id).update({ completedAt: null });
        showExpNotif('Project re-opened.', 'success');
    } catch (err) {
        showExpNotif('Error: ' + err.message, 'error');
    }
}
function confirmCompleteFolder(id) { markFolderComplete(id); }
function confirmReopenFolder(id)   { reopenFolder(id); }
function confirmDeleteProject(id) { deleteProject(id); }

// Opens the "Move to Folder" modal for a given project
function openMoveToFolderModal(projectId) {
    var project = expProjects.find(function(p) { return p.id === projectId; });
    if (!project) return;
    var label = document.getElementById('moveProjectLabel');
    if (label) label.textContent = project.name || projectId;
    var select = document.getElementById('moveFolderSelect');
    if (select) {
        select.innerHTML = '<option value="">— Select folder —</option>'
            + expFolders.map(function(f) {
                return '<option value="' + f.id + '">' + (f.name || f.id) + '</option>';
            }).join('');
    }
    var form = document.getElementById('moveToFolderForm');
    if (form) form.dataset.projectId = projectId;
    var modal = document.getElementById('moveToFolderModal');
    if (modal) modal.style.display = 'flex';
}

// Handles form submission for moving a project to a folder
async function handleMoveToFolder(e) {
    e.preventDefault();
    var form = document.getElementById('moveToFolderForm');
    var projectId = form && form.dataset.projectId;
    var folderId = document.getElementById('moveFolderSelect').value;
    if (!projectId || !folderId) return;
    try {
        await db.collection('projects').doc(projectId).update({ folderId: folderId });
        closeExpModal('moveToFolderModal');
    } catch (err) {
        console.error('Error moving project to folder:', err);
        alert('Error moving project. Please try again.');
    }
}

window.confirmDeleteFolder    = confirmDeleteFolder;
window.confirmCompleteFolder  = confirmCompleteFolder;
window.confirmReopenFolder    = confirmReopenFolder;
window.confirmDeleteProject   = confirmDeleteProject;
window.openMoveToFolderModal  = openMoveToFolderModal;
window.handleMoveToFolder     = handleMoveToFolder;

console.log('✅ MVP Navigation Module Loaded');

// ════════════════════════════════════════════════════════════
// LABOR CONTRACTS (PAKYAW / IN-HOUSE CAPPED PAY)
// A capped agreement (worker + scope + agreed amount) on a folder. Payroll rows
// draw it down via payroll.contractId. Admin-only; rides on the payroll pipeline.
// Drawdown math reads expPayroll (folder-wide), so paid/remaining stay live.
// ════════════════════════════════════════════════════════════
let expLaborContracts = [];
let _lcPortalFolderId = null;   // set by the React Project Control portal (see lcSyncFromPortal)

// The folder currently in view (React portal, folder view, or a period inside a folder).
function lcActiveFolderId() {
    return _lcPortalFolderId
        || _mvpCurrentFolderId
        || (expCurrentFolder && expCurrentFolder.id)
        || (expCurrentProject && expCurrentProject.folderId)
        || null;
}

// Bridge for the React Project Control portal (portal-app.compiled.js): it owns its
// own data pipeline, so it pushes the active folder's contracts + folder-wide payroll
// in here. This lets the shared contract modal / save / picker / over-cap functions
// work identically whether opened from the React portal or the legacy Expenses screen.
window.lcSyncFromPortal = function(folderId, contracts, payroll) {
    _lcPortalFolderId = folderId || null;
    expLaborContracts = Array.isArray(contracts) ? contracts : [];
    if (Array.isArray(payroll)) expPayroll = payroll;   // raw payroll docs (have totalSalary + contractId)
    if (typeof lcPopulatePayrollPicker === 'function') lcPopulatePayrollPicker();
    // Linked Labor (0113): fetch linked accounts' worker numbers for the labels,
    // then redraw the picker once they are known.
    const linked = expLaborContracts.filter(c => c && c.workerId).map(c => c.workerId);
    if (linked.length && window.LinkedLabor) {
        window.LinkedLabor.people(linked).then(() => { if (typeof lcPopulatePayrollPicker === 'function') lcPopulatePayrollPicker(); });
    }
    // Contract roles feed the expense Category dropdown — rebuild it now that the
    // active folder's contracts are known.
    if (typeof refreshCategoryDropdown === 'function') refreshCategoryDropdown();
    if (typeof populateExpSearchCategories === 'function') populateExpSearchCategories();
};

// Subscribe to the active folder's contracts (called from subscribeFolderData).
function subscribeLaborContracts(folderId) {
    if (!currentUser || !folderId) { expLaborContracts = []; return; }
    const unsub = db.collection('laborContracts')
        .where('folderId', '==', folderId)
        .where('userId', '==', _uid())
        .onSnapshot(snap => {
            expLaborContracts = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (a.workerName || '').localeCompare(b.workerName || '')
                             || (a.scope || '').localeCompare(b.scope || ''));
            lcPopulatePayrollPicker();
            // Roles drive the expense Category dropdown; this is a live listener, so
            // adding a contract makes its job selectable without a reload.
            refreshCategoryDropdown();
            populateExpSearchCategories();
        }, err => console.error('laborContracts listener:', err));
    expUnsubscribers.push(unsub);
}

// ── Drawdown math ──────────────────────────────────────────
// Overhead / indirect pay (coordination, site supervision, procurement) is a
// company cost, NOT progress against the worker's agreed pakyaw amount — so it
// never draws down a contract, even if an old row still carries a contractId.
//
// That includes the statutory BURDEN of an indirect worker (a coordinator's SSS):
// it is Overhead too — the same rule as _isOverheadPay in portal-app.compiled.js.
// Until 2026-09-27 only laborType 'indirect' was excluded here and in the save
// paths, so indirect burden saved against a contract was counted as Overhead AND
// subtracted from the worker's pakyaw balance. One predicate, used by the drawdown,
// both save paths and the picker, so they cannot disagree again.
//
// Deliberately NO keyword fallback (unlike _ovhdIsIndirectPay): drawdown reads the
// explicit tag only, so no legacy row's contract balance moves because of its role
// name. A legacy liability row with no liabilityFor stays DIRECT burden, as before.
function lcDrawsDown(p) { return !lcIsOverheadPay(p.laborType, p.liabilityFor); }
// Kept directly BELOW lcDrawsDown on purpose: tests/money-math.test.js slices this
// file from `function lcDrawsDown`, so the predicate has to live inside that slice.
function lcIsOverheadPay(laborType, liabilityFor) {
    return laborType === 'indirect' || (laborType === 'liability' && liabilityFor === 'indirect');
}
// Paid-to-date = sum of every payroll row linked to the contract (splits included).
function lcPaid(contractId, excludeRowId) {
    if (!contractId) return 0;
    return expPayroll
        .filter(p => p.contractId === contractId && p.id !== excludeRowId && lcDrawsDown(p))
        .reduce((s, p) => s + (parseFloat(p.totalSalary) || 0), 0);
}
function lcStats(c) {
    const paid = lcPaid(c.id);
    // DAILY (migration 0063): no ceiling exists, so there is nothing to be
    // remaining OF and nothing to be a percentage OF. Reporting 0 here would be
    // a claim ("nothing left to pay"), not an absence — `remaining` and `pct`
    // are inert placeholders and `daily` tells every reader to ignore them.
    // Status stays Ongoing: a daily hire is never "Completed" by arithmetic.
    if (lcIsDaily(c)) return { agreed: 0, paid, remaining: 0, pct: 0, status: 'Ongoing', daily: true };
    const agreed = parseFloat(c.agreedAmount) || 0;
    const remaining = agreed - paid;
    const pct = agreed > 0 ? (paid / agreed) * 100 : 0;
    let status = 'Ongoing';
    if (agreed > 0 && paid >= agreed) status = paid > agreed ? 'Over' : 'Completed';
    return { agreed, paid, remaining, pct, status, daily: false };
}
// ── Out Source vs in-house labor (migration 0057) ─────────────
// `labor_contracts` holds BOTH kinds, split only by `category`. The array stays
// MIXED on purpose: every `.find(x => x.id === id)` lookup in this file addresses
// a contract by id and must keep resolving either kind. Only the places that
// RENDER A LIST filter — miss one and vendor contracts leak into a labor screen.
// A missing column (migration 0057 not applied) reads as undefined, which falls
// to the 'labor' side, so the old behaviour survives an unapplied migration.
function lcIsOutsource(c) { return !!c && c.category === 'outsource'; }
// DAILY BASIS (migration 0063) — an UNCAPPED contract. `agreedAmount` is
// meaningless on one of these, so nothing may report a remaining, a percentage
// or an "over agreed": paid-to-date is the only honest figure. A missing column
// (migration not applied) reads as 'fixed', i.e. the old capped behaviour.
// The PC twin of _pmIsDaily (pm-admin.js) — the two must stay in step.
function lcIsDaily(c) { return !!c && c.payBasis === 'daily'; }
function lcListByCategory(cat) {
    return (expLaborContracts || []).filter(c => cat === 'outsource' ? lcIsOutsource(c) : !lcIsOutsource(c));
}
function lcLaborOnly()     { return lcListByCategory('labor'); }
function lcOutsourceOnly() { return lcListByCategory('outsource'); }
// The React portal (portal-app.compiled.js) splits the same way for its toggle.
// Guarded: money-math.test.js extracts this slice and evals it headless, where
// there is no `window`.
if (typeof window !== 'undefined') window.lcIsOutsource = lcIsOutsource;
// portal-app.compiled.js reads this to render uncapped worker cards. Exported
// rather than duplicated so the two files can never disagree about what "daily"
// means (it falls back to the same field check if the export is missing).
if (typeof window !== 'undefined') window.lcIsDaily = lcIsDaily;

// ── Lumpsum contracts (migration 0062) ────────────────────────
// A LUMPSUM contract is ONE capped agreement covering SEVERAL works. Instead of
// five contract rows for a worker's five jobs — which forces every payment to be
// split five ways — it is one row at the full amount that LISTS its works, paid
// by a single payment stream.
//
// It is NOT a third `category`. A lumpsum is a SHAPE either category can take,
// and a NON-EMPTY `works` array is the whole discriminator — no second flag to
// drift out of sync with it. That is what lets lcListByCategory, the portal's
// segment tabs and every `.find(x => x.id === id)` above keep working untouched.
//
// MONEY: nothing moves. `works` holds NAMES, never pesos, so lcStats below never
// reads it — a lumpsum draws down its one cap through the same payroll rows as
// any other contract. §M of money-math.test.js fences that a worker's five jobs
// and one lumpsum of the same total give the identical agreed/paid/remaining.
//
// A missing column (migration 0062 not applied) reads as undefined → an empty
// list → the old single-job behaviour, so nothing breaks before it is applied.
function lcWorksList(c) {
    const raw = c && c.works;
    if (!Array.isArray(raw)) return [];
    return raw.map(w => String(typeof w === 'string' ? w : ((w && w.name) || '')).trim()).filter(Boolean);
}
function lcIsLumpsum(c) { return lcWorksList(c).length > 0; }
// Guarded like lcIsOutsource above: money-math.test.js evals this slice headless,
// where there is no `window`.
if (typeof window !== 'undefined') {
    window.lcWorksList = lcWorksList;
    window.lcIsLumpsum = lcIsLumpsum;
}

// Worker names seen on this folder (payroll + contracts) — for autocomplete.
function lcWorkerNames() {
    const set = new Set();
    expPayroll.forEach(p => { if (p.workerName) set.add(String(p.workerName).trim()); });
    lcLaborOnly().forEach(c => { if (c.workerName) set.add(String(c.workerName).trim()); });
    return [...set].filter(Boolean).sort((a, b) => a.localeCompare(b));
}
// Vendor names seen on this folder's OUT SOURCE contracts — a separate list, so
// suggesting "Aluminum Supplier Co." while naming a mason never happens.
function lcVendorNames() {
    const set = new Set();
    lcOutsourceOnly().forEach(c => { if (c.workerName) set.add(String(c.workerName).trim()); });
    return [...set].filter(Boolean).sort((a, b) => a.localeCompare(b));
}


// ── Create / edit modal ────────────────────────────────────
function lcFillWorkerDatalist() {
    const names = lcWorkerNames();
    const opts = names.map(n => '<option value="' + _mvpEsc(n) + '">').join('');
    ['lcWorkerNames', 'payWorkerNames', 'editPayWorkerNames'].forEach(id => {
        const dl = document.getElementById(id); if (dl) dl.innerHTML = opts;
    });
    // Trades already used on this folder — typing "Mason" once is enough.
    // Labor contracts only: an Out Source contract carries no trade.
    const trades = [...new Set(lcLaborOnly().map(c => (c.trade || '').trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b));
    const tdl = document.getElementById('lcTradeNames');
    if (tdl) tdl.innerHTML = trades.map(t => '<option value="' + _mvpEsc(t) + '">').join('');
    // Vendor autocomplete for the Out Source side of the same modal.
    const vdl = document.getElementById('lcVendorNames');
    if (vdl) vdl.innerHTML = lcVendorNames().map(n => '<option value="' + _mvpEsc(n) + '">').join('');
}
// ── Worker Agreement (piecework rates + company rules) ─────────────
// Template lives in settings/workerAgreement { text, pdfUrl, pdfName } and is
// signed by the worker on the admin's device when the contract is created.
const LC_AGR_DEFAULT =
`WORKER AGREEMENT — PIECEWORK (PAKYAW) TERMS & COMPANY RULES

1. Scope & Rate. The worker agrees to complete the scope of work stated in this contract for the agreed amount (piecework/pakyaw rate). No additional charges beyond the agreed cap unless approved in writing.

2. Quality of Work. Work must meet the company's quality standards. Rework due to poor workmanship is at the worker's expense.

3. Site Rules. The worker agrees to follow all site safety rules and company regulations, keep the work area safe and orderly, and use protective equipment where required.

4. Schedule. The worker will complete the work within the agreed timeframe and coordinate absences with the site supervisor.

5. Tools & Materials. Unless otherwise stated, the worker provides their own hand tools; materials are supplied by the company and must be used responsibly.

6. Payment. Payments are released against completed work and draw down from the agreed contract amount.

7. Termination. The company may end this contract for violation of these terms; completed work will be assessed and paid accordingly.

By signing, the worker confirms they understood and accept these terms.`;

// ── Out Source: a VENDOR subcontract, not an employment policy ──────
// An Out Source contract is a company supplying and installing, so it gets its
// own template (settings/outsourceAgreement) rather than the worker manual.
// The employee manual's pages — grace periods, official tools, orientation,
// per-page employee sign-offs — are meaningless to a supplier and were the
// reason the two were kept apart (owner's call, 2026-09-05).
const LC_OS_AGR_DEFAULT =
`VENDOR SUBCONTRACT AGREEMENT — SUPPLY & INSTALL TERMS

1. Scope & Contract Price. The vendor agrees to supply and install the scope of work stated in this contract for the agreed contract amount. No additional charges beyond the agreed cap unless approved in writing.

2. Materials & Workmanship. Materials supplied by the vendor must be new, of the specification agreed, and installed to the company's quality standards. Defective materials or workmanship are replaced or reworked at the vendor's expense.

3. Own Personnel. The vendor's crew are the vendor's own personnel. The vendor is responsible for their wages, statutory contributions, tools and conduct on site; they are not employees of the company.

4. Site Rules & Safety. The vendor and its crew follow all site safety rules and company regulations, keep the work area safe and orderly, and use protective equipment where required.

5. Schedule. The vendor completes delivery and installation within the agreed timeframe and coordinates access and sequencing with the site supervisor.

6. Payment. Payments are released against delivered and accepted work and draw down from the agreed contract amount.

7. Warranty. The vendor warrants its supply and installation against defects for the period agreed in writing, and attends to warranty calls at its own cost.

8. Termination. The company may end this contract for violation of these terms; delivered and accepted work will be assessed and paid accordingly.

By signing, the vendor's authorised signatory confirms they understood and accept these terms.`;

// Which settings doc + storage folder each kind of contract reads. The doc id
// for labor is unchanged, so every worker agreement already saved keeps working.
const LC_AGR_TPL = {
    labor:     { doc: 'workerAgreement',    store: 'workerAgreementGlobal',    contracts: 'workerAgreements',    fallback: LC_AGR_DEFAULT,
                 title: 'Worker Agreement Template',    saved: 'Worker agreement template saved ✓',    file: 'Worker Agreement.pdf' },
    outsource: { doc: 'outsourceAgreement', store: 'outsourceAgreementGlobal', contracts: 'outsourceAgreements', fallback: LC_OS_AGR_DEFAULT,
                 title: 'Out Source Agreement Template', saved: 'Out Source agreement template saved ✓', file: 'Vendor Subcontract.pdf' }
};
// `settings` is a key/value collection in the shim (REG.settings, kv: true), so
// the new `outsourceAgreement` doc is just another key — no migration needed.
function lcAgrTplCfg(cat) { return LC_AGR_TPL[cat === 'outsource' ? 'outsource' : 'labor']; }

// Cached per kind — the two templates are different documents and must never
// share a slot, or opening one editor would show the other's text.
const _lcAgrTemplates = { labor: null, outsource: null };

async function lcLoadAgrTemplate(cat, force) {
    const kind = cat === 'outsource' ? 'outsource' : 'labor';
    const cfg  = lcAgrTplCfg(kind);
    if (_lcAgrTemplates[kind] && !force) return _lcAgrTemplates[kind];
    try {
        const doc = await db.collection('settings').doc(cfg.doc).get();
        const d = doc && doc.exists ? doc.data() : null;
        _lcAgrTemplates[kind] = {
            text  : (d && typeof d.text === 'string' && d.text.trim()) ? d.text : cfg.fallback,
            pdfUrl : (d && d.pdfUrl)  || '',
            pdfName: (d && d.pdfName) || ''
        };
    } catch (_) { _lcAgrTemplates[kind] = { text: cfg.fallback, pdfUrl: '', pdfName: '' }; }
    return _lcAgrTemplates[kind];
}

// ── Per-contract signed-agreement PDF upload (no on-screen e-signature) ──
let _lcAgrFile = null, _lcAgrUrl = '', _lcAgrName = '';

function _lcAgrRenderState() {
    const nameEl = document.getElementById('lcAgrPdfName');
    const rmEl   = document.getElementById('lcAgrPdfRemoveBtn');
    const link   = document.getElementById('lcAgrPdfLink');
    if (link) { if (_lcAgrUrl && !_lcAgrFile) { link.href = _lcAgrUrl; link.style.display = ''; } else link.style.display = 'none'; }
    if (!nameEl) return;
    if (_lcAgrFile)     { nameEl.textContent = _lcAgrFile.name + ' (new — will upload on save)'; nameEl.style.color = '#111827'; if (rmEl) rmEl.style.display = ''; }
    else if (_lcAgrUrl) { nameEl.textContent = _lcAgrName || 'Signed agreement attached.'; nameEl.style.color = '#111827'; if (rmEl) rmEl.style.display = ''; }
    else                { nameEl.textContent = 'No PDF attached.'; nameEl.style.color = '#6b7280'; if (rmEl) rmEl.style.display = 'none'; }
}

window.lcAgrPdfPick = function (input) {
    const f = input && input.files && input.files[0];
    if (!f) return;
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) { alert('Please choose a PDF file.'); input.value = ''; return; }
    _lcAgrFile = f; _lcAgrRenderState();
};
window.lcAgrPdfRemove = function () {
    _lcAgrFile = null; _lcAgrUrl = ''; _lcAgrName = '';
    const input = document.getElementById('lcAgrPdfInput'); if (input) input.value = '';
    _lcAgrRenderState();
};

// Fill the agreement section for a new / existing contract. Shows the worker
// name and the current uploaded signed PDF (if any).
function lcAgrPopulate(contract) {
    _lcAgrFile = null;
    _lcAgrUrl  = (contract && (contract.agreementPdfUrl || '')) || '';
    _lcAgrName = (contract && (contract.agreementPdfName || '')) || '';
    const input = document.getElementById('lcAgrPdfInput'); if (input) input.value = '';
    const wn = document.getElementById('lcAgrWorkerName');
    if (wn) wn.textContent = ((contract && contract.workerName) || (document.getElementById('lcWorker')?.value || '')) || '—';
    const cn = document.getElementById('lcAgrCompanyName');
    if (cn) cn.textContent = (typeof _defaults !== 'undefined' && _defaults && _defaults.businessName) ? _defaults.businessName : "DAC's Building Design Services";
    _lcAgrRenderState();
}

// Keep the worker's printed name live as the admin types it (new contracts).
window.lcAgrSyncWorkerName = function () {
    const wn = document.getElementById('lcAgrWorkerName');
    if (wn) wn.textContent = (document.getElementById('lcWorker')?.value || '') || '—';
};

// ── Agreement template editor (settings/workerAgreement) ──
let _lcTplFile = null, _lcTplUrl = '', _lcTplName = '';

function _lcTplRender() {
    const nameEl = document.getElementById('lc-tpl-pdf-name');
    const rmEl   = document.getElementById('lc-tpl-pdf-remove');
    if (!nameEl) return;
    if (_lcTplFile)     { nameEl.textContent = _lcTplFile.name + ' (new — will upload on save)'; nameEl.style.color = '#111827'; if (rmEl) rmEl.style.display = ''; }
    else if (_lcTplUrl) { nameEl.textContent = _lcTplName || 'Attached PDF'; nameEl.style.color = '#111827'; if (rmEl) rmEl.style.display = ''; }
    else                { nameEl.textContent = 'No PDF attached.'; nameEl.style.color = '#6b7280'; if (rmEl) rmEl.style.display = 'none'; }
}

window.lcTplPickPdf = function (input) {
    const f = input && input.files && input.files[0];
    if (!f) return;
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) { alert('Please choose a PDF file.'); input.value = ''; return; }
    _lcTplFile = f; _lcTplRender();
};
window.lcTplRemovePdf = function () {
    _lcTplFile = null; _lcTplUrl = ''; _lcTplName = '';
    const input = document.getElementById('lc-tpl-pdf-input'); if (input) input.value = '';
    _lcTplRender();
};

// Which kind the open editor is editing. Held here rather than passed to the
// save handler through the DOM: the Save button is markup built as a string, and
// threading a category through an onclick attribute is how the wrong document
// gets overwritten.
let _lcTplCat = 'labor';

async function lcOpenAgrTemplate(cat) {
    _lcTplFile = null;
    _lcTplCat = cat === 'outsource' ? 'outsource' : 'labor';
    const cfg = lcAgrTplCfg(_lcTplCat);
    let modal = document.getElementById('lcAgrTemplateModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'lcAgrTemplateModal';
        modal.className = 'exp-modal';
        document.body.appendChild(modal);
    }
    modal.innerHTML =
      '<div class="exp-modal-box">'
      + '<div class="exp-modal-header"><h2>' + _mvpEsc(cfg.title) + '</h2><button class="exp-modal-close" aria-label="Close" onclick="closeExpModal(\'lcAgrTemplateModal\')">&times;</button></div>'
      + '<div style="padding:0 4px;">'
      +   '<div class="exp-form-group"><label>Agreement PDF <span style="color:#9ca3af;font-weight:400;">(optional — the comprehensive agreement form)</span></label>'
      +     '<input type="file" id="lc-tpl-pdf-input" accept="application/pdf,.pdf" onchange="lcTplPickPdf(this)" style="display:none;">'
      +     '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">'
      +       '<button type="button" onclick="document.getElementById(\'lc-tpl-pdf-input\').click()" class="exp-btn exp-btn-secondary" style="padding:8px 14px;">Upload PDF</button>'
      +       '<span id="lc-tpl-pdf-name" style="font-size:12.5px;color:#6b7280;">No PDF attached.</span>'
      +       '<button type="button" id="lc-tpl-pdf-remove" onclick="lcTplRemovePdf()" style="display:none;font-size:12px;font-weight:600;color:#dc2626;background:none;border:none;cursor:pointer;font-family:inherit;">Remove</button>'
      +     '</div></div>'
      +   '<div class="exp-form-group"><label>Agreement text <span style="color:#9ca3af;font-weight:400;">(shown in the contract form; used when no PDF)</span></label>'
      +     '<textarea id="lc-tpl-text" rows="12" style="line-height:1.6;">Loading…</textarea></div>'
      +   '<div class="exp-modal-footer">'
      +     '<button type="button" class="exp-btn exp-btn-secondary" onclick="closeExpModal(\'lcAgrTemplateModal\')">Cancel</button>'
      +     '<button type="button" id="lc-tpl-save" class="exp-btn exp-btn-primary" onclick="lcSaveAgrTemplate()">Save Template</button>'
      +   '</div>'
      + '</div></div>';
    openExpModal('lcAgrTemplateModal');
    const tpl = await lcLoadAgrTemplate(_lcTplCat, true);
    const ta = document.getElementById('lc-tpl-text'); if (ta) ta.value = tpl.text;
    _lcTplUrl = tpl.pdfUrl; _lcTplName = tpl.pdfName;
    _lcTplRender();
}

async function lcSaveAgrTemplate() {
    const ta   = document.getElementById('lc-tpl-text');
    const text = (ta?.value || '').trim();
    if (!text) { showExpNotif('The agreement text cannot be empty.', 'error'); return; }
    const btn = document.getElementById('lc-tpl-save');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    // The kind being edited was captured when the modal opened. Reading it back
    // here (rather than defaulting) is what stops a vendor template save from
    // landing on settings/workerAgreement and wiping the worker manual.
    const kind = _lcTplCat === 'outsource' ? 'outsource' : 'labor';
    const cfg  = lcAgrTplCfg(kind);
    try {
        let pdfUrl = _lcTplUrl, pdfName = _lcTplName;
        if (_lcTplFile) {
            if (btn) btn.textContent = 'Uploading…';
            const safe = String(_lcTplFile.name || 'agreement.pdf').replace(/[^\w.\-]+/g, '_');
            const ref  = storage.ref(cfg.store + '/' + Date.now() + '_' + safe);
            await ref.put(_lcTplFile);
            pdfUrl  = await ref.getDownloadURL();
            pdfName = _lcTplFile.name || cfg.file;
        }
        await db.collection('settings').doc(cfg.doc).set({
            text, pdfUrl: pdfUrl || '', pdfName: pdfName || '', updatedAt: new Date().toISOString()
        });
        _lcAgrTemplates[kind] = { text, pdfUrl: pdfUrl || '', pdfName: pdfName || '' };
        closeExpModal('lcAgrTemplateModal');
        showExpNotif(cfg.saved, 'success');
    } catch (err) {
        showExpNotif('Error: ' + err.message, 'error');
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Save Template'; }
    }
}

// View the worker's agreement. If a signed PDF was uploaded, open it directly
// (that IS the signed document). Otherwise fall back to the generated policy sheet.
async function lcOpenAgreement(id) {
    const c = expLaborContracts.find(x => x.id === id); if (!c) return;
    // Always route through lcViewAgreement: it fills the contract details onto
    // the PDF's "Detalye ng Pakyaw Labor Contract" page. A signed SCAN attached
    // to the contract passes through unchanged (image pages have no text
    // anchors to fill), so nothing is ever drawn over a real signature.
    await lcViewAgreement(c);
}

function lcViewAgreementCurrent() {
    const id = document.getElementById('lcId')?.value;
    const c = expLaborContracts.find(x => x.id === id) ||
              (_lcAgrUrl ? { agreementPdfUrl: _lcAgrUrl } : null);
    if (c) lcViewAgreement(c);
}

// ── ONE agreement per WORKER, not per job ─────────────────────
// A worker hired for five capped jobs signs ONE pakyaw contract, not five
// sheets: the form's "SAKLAW NG TRABAHO / SCOPE OF WORK" lists every job under
// that name and "NAPAGKASUNDUANG HALAGA / AGREED CONTRACT AMOUNT" is the SUM of
// their caps. Nothing about the money model changes — each job still draws down
// its own cap (lcPaid / lcStats); only the printed sheet is combined.
//
// Two filters, and BOTH are load-bearing:
//   · `expLaborContracts` is already scoped to the open folder, so a worker's
//     jobs on another project can never be swept in.
//   · The array is MIXED across categories (see lcIsOutsource) — without the
//     category filter a vendor's subcontract would land on a worker's sheet.
// The name is matched on the TRIMMED name exactly, the same key the portal
// groups its worker cards by (_lcByWorker in portal-app.compiled.js).
// Deliberately case-SENSITIVE: a job typed "francis febra" renders as its own
// second worker card, and a sheet that silently swept it in would contradict
// the screen it was printed from. A blank name groups with nothing — nameless
// contracts are not all the same person.
function lcWorkerContracts(c) {
    // Linked Labor (migration 0113): a LINKED contract's worker is its account,
    // so two linked people who share a typed name never share an agreement
    // sheet, a merge or a card. Unlinked contracts group by trimmed name exactly
    // as before. (The same key as LinkedLabor.identityKey, written out here so
    // the money tests can run this slice headless.)
    const keyOf = (x) => (x && x.workerId) ? 'acct:' + x.workerId : String((x && x.workerName) || '').trim();
    const key = keyOf(c);
    if (!key) return c ? [c] : [];
    const os = lcIsOutsource(c);
    const cs = (expLaborContracts || [])
        .filter(x => keyOf(x) === key && lcIsOutsource(x) === os)
        .sort((a, b) => String(a.scope || '').localeCompare(String(b.scope || '')));
    return cs.length ? cs : [c];
}

// The manual's page 4 — "10% DOWNPAYMENT / UNANG BAYAD" — states the worker's
// FIRST payment: halaga, petsa, paraan. Owner's call (2026-09-05): the earliest
// recorded drawdown IS that payment, whatever it is, so the block can print a
// figure that is not 10% of the cap (a 50,000 first payment on a 55,000 job
// prints 50,000). The heading is fixed text in the uploaded PDF, so the sheet
// can state a first payment the heading calls 10% — accepted deliberately.
//
// This is the ONE place the sheet reads payments, and it stays outside the money
// model: it restates a single recorded payment as a fact, it never totals what
// was paid (that is lcPaid's job) and it feeds nothing into Spent / Earned /
// Profit. §M of tests/money-math.test.js fences that distinction.
function lcFirstPayment(cs) {
    const ids = new Set((cs || []).map(c => c && c.id).filter(Boolean));
    if (!ids.size) return null;
    const rows = (typeof expPayroll !== 'undefined' ? expPayroll : [])
        .filter(p => p && ids.has(p.contractId) && lcDrawsDown(p));
    if (!rows.length) return null;
    // Earliest by payment date. The date is optional, and an undated row must
    // NOT win the slot just because '' sorts before every date — undated rows
    // fall to the back and are used only when nothing is dated at all.
    const first = rows.slice().sort((a, b) => {
        const da = a.paymentDate || '', db = b.paymentDate || '';
        if (!da !== !db) return da ? -1 : 1;      // undated goes last, never first
        return da.localeCompare(db);
    })[0];
    // One payment split across several of the worker's jobs is saved as one row
    // per job sharing a splitGroup. The manual states the PAYMENT, not one leg
    // of it, so the legs are re-added — this recovers a single payment's amount,
    // it never adds separate payments together.
    const legs = first.splitGroup ? rows.filter(p => p.splitGroup === first.splitGroup) : [first];
    const amount = legs.reduce((s, p) => s + (parseFloat(p.totalSalary) || 0), 0);
    return {
        amount: amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        date  : lcPayDateLabel(first.paymentDate),
        // Blank, never the '—' the on-screen tables show: a dash printed onto a
        // contract's blank line reads as an answer, an empty line reads as unfilled.
        mode  : ({ cash: 'Cash', gcash: 'GCash', bank_transfer: 'Bank Transfer', cheque: 'Cheque' })[first.paymentMethod] || ''
    };
}

// A payroll paymentDate ('YYYY-MM-DD') as it prints on the manual. Parsed from
// LOCAL parts via the T00:00:00 suffix, never bare — PH is UTC+8, and a bare
// 'YYYY-MM-DD' parses as UTC midnight, which can render as the day before.
function lcPayDateLabel(s) {
    if (!s) return '';
    const t = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T00:00:00' : s);
    return isNaN(t) ? String(s) : t.toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
}

// Everything the combined sheet states. `cs` is one worker's whole job list.
function lcWorkerAgreementDetails(cs) {
    const first = cs[0] || {};
    const total = cs.reduce((s, c) => s + (parseFloat(c.agreedAmount) || 0), 0);
    // What the sheet's SAKLAW NG TRABAHO / SCOPE OF WORK actually lists. A
    // LUMPSUM contract (migration 0062) expands to its own works: "General Works
    // Package" is a container the worker never agreed to — the five works inside
    // it are. A plain job contributes its scope, exactly as before.
    const parts = cs.reduce((a, c) => {
        const works = lcWorksList(c);
        return a.concat(works.length ? works : [c.scope || 'Untitled job']);
    }, []);
    // Numbered when there is more than one work, so the scope line reads as the
    // list of works it is rather than one run-on job title.
    const scope = parts.map((s, i) => (parts.length > 1 ? (i + 1) + ') ' : '') + s).join('  ');
    // Pay type only belongs on the sheet when every job agrees; otherwise it
    // would state one job's terms as if they covered all of them.
    const types = [...new Set(cs.map(c => c.payType === 'inhouse' ? 'In-house' : 'Pakyaw'))];
    const folder = (typeof expFolders !== 'undefined' ? expFolders : []).find(f => f.id === first.folderId);
    const dp = lcFirstPayment(cs) || {};
    return {
        // The ref is the FIRST job's id, so the same worker always prints the
        // same reference no matter which of their jobs it was opened from.
        ref     : 'LC-' + String(first.id || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase(),
        project : folder ? (folder.name || '') + (folder.code ? ' · ' + folder.code : '') : '',
        worker  : first.workerName || '',
        scope   : scope,
        trade   : (cs.find(c => c.trade) || {}).trade || '',
        orientationDate: lcOrientationDateLabel(),
        // Today, for the cover's PETSA NG BISA and every PETSA over a signature
        // line. Same value as orientationDate today, but kept as its own field:
        // if orientation ever gets a real date picker, the signature dates must
        // NOT follow it — they are the day the paper was printed.
        printDate: lcOrientationDateLabel(),
        payType : types.length === 1 ? types[0] : 'Mixed',
        amount  : total.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        printedName: first.workerName || '',
        total   : total,
        // Which kind of agreement this is. Read from the CONTRACT, never from
        // the tab on screen, so a sheet opened from anywhere states the truth.
        isOutsource: lcIsOutsource(first),
        // Page 4's UNANG BAYAD block. Blank when the worker has not been paid
        // yet — the lines then print empty, to be filled by hand.
        dpAmount: dp.amount || '',
        dpDate  : dp.date   || '',
        dpMode  : dp.mode   || '',
    };
}

// Orientation date as it prints on the manual: always TODAY, read fresh on every
// print — the manual is handed over on the day it is printed, so the owner's
// call was to drop the date picker rather than keep a field to maintain.
// LOCAL date, never toISOString(): PH is UTC+8, so a print before 08:00 would
// otherwise carry yesterday's date.
function lcOrientationDateLabel() {
    return new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
}

// Build + auto-print the agreement PDF (contract + company policy). Serves BOTH
// kinds: a worker gets the employee manual, a vendor gets the Out Source
// template — lcWorkerContracts already keeps the two kinds on separate sheets.
async function lcViewAgreement(c) {
    const esc = _mvpEsc;
    // ONE sheet for the WORKER (or vendor), covering every capped job they hold
    // on this folder (see lcWorkerContracts). `d` carries the combined scope
    // list and the summed agreed amount; `cs` is kept for the per-job breakdown
    // the generated sheet prints below.
    const cs = lcWorkerContracts(c);
    const d  = lcWorkerAgreementDetails(cs);
    // Vendor or worker decides which template, which wording, and which storage
    // folder. Taken from the CONTRACT, never from whichever tab is on screen.
    const isOS = lcIsOutsource(c);
    // "Signed" is a property of the AGREEMENT, not of one job: the worker signs
    // the sheet once, so whichever job row captured that signature stands for
    // all of them. Falls back to the job this was opened from.
    const sigSrc = cs.find(x => x.agreementSigned) || c;
    const signed = !!sigSrc.agreementSigned;

    // Uploaded template (settings/workerAgreement or settings/outsourceAgreement):
    // fill its details page with the worker's / vendor's COMBINED details.
    let _tpl = null;
    try { _tpl = await lcLoadAgrTemplate(isOS ? 'outsource' : 'labor'); } catch (_) { _tpl = null; }
    // Base document: an attached PDF wins over the global template — the one on
    // the job this was opened from first, else any other job of theirs, since
    // they all stamp from the same blank manual. Both get the details stamped
    // onto the form page.
    const _basePdf = c.agreementPdfUrl
        || (cs.find(x => x.agreementPdfUrl) || {}).agreementPdfUrl
        || (_tpl && _tpl.pdfUrl) || '';
    if (_basePdf && typeof window.dacsWorkerAgreementView === 'function') {
        // Details ONLY — signature lines stay BLANK on every page. The worker
        // signs the printed manual by hand (owner's call: the on-screen signature
        // captured at contract creation must NOT be replicated onto the pages).
        await window.dacsWorkerAgreementView(_basePdf, d);
        return;
    }

    // Policy text: the snapshot the worker signed, or the current template if unsigned.
    let policy = sigSrc.agreementTermsSnapshot || c.agreementTermsSnapshot || '';
    if (!policy) { try { policy = (await lcLoadAgrTemplate(isOS ? 'outsource' : 'labor')).text || ''; } catch (_) {} }

    let when = '';
    try {
        const at = sigSrc.agreementSignedAt;
        // `dt`, not `d` — `d` is the combined agreement details above, and
        // shadowing it here is a trap waiting for the next edit.
        const dt = at && at.toDate ? at.toDate() : (at ? new Date(at) : null);
        if (dt && !isNaN(dt)) when = dt.toLocaleString('en-PH', { dateStyle: 'long', timeStyle: 'short' });
    } catch (_) {}
    const today = new Date().toLocaleDateString('en-PH', { dateStyle: 'long' });

    const w = window.open('', '_blank');
    if (!w) { alert('Please allow pop-ups to print the agreement.'); return; }

    // A vendor signs through an authorised signatory, not "the worker".
    const sigWho = isOS ? 'Authorised signatory' : 'Worker’s signature';
    const signatureBlock = signed
        ? (sigSrc.agreementSignatureImage
            ? '<img class="sig-img" src="' + esc(sigSrc.agreementSignatureImage) + '" alt="signature">'
            : '<div class="sig-line"></div>')
          + '<div class="sig-name">' + esc(sigSrc.agreementSignature || d.worker || '') + '</div>'
          + '<div class="sig-cap">' + sigWho + ' · Signed' + (when ? ' on ' + esc(when) : '') + '</div>'
        : '<div class="sig-line"></div>'
          + '<div class="sig-name">' + esc(d.worker || '') + '</div>'
          + '<div class="sig-cap">' + sigWho + ' over printed name · Date: _______________</div>';

    // The fuller wording the generated sheet has always used. "Mixed" only ever
    // appears when the worker's jobs genuinely disagree, and then the breakdown
    // table below is what states each job's own terms.
    const payTypeLbl = d.payType === 'Mixed' ? 'Mixed — see the jobs below'
        : d.payType === 'In-house' ? 'In-house (capped)' : 'Pakyaw (piecework)';
    // Notes are per job, so they are numbered the same way the scope list is.
    const notesLbl = cs.map((j, i) => j.notes ? ((cs.length > 1 ? (i + 1) + ') ' : '') + j.notes) : '')
        .filter(Boolean).join('  ');
    // What each job contributes to the agreed total. Printed only when there is
    // more than one — a single job is already fully stated by the row above.
    const jobsTable = cs.length > 1
        ? '<h2>Jobs Covered by This Agreement</h2><table>'
          + cs.map((j, i) => '<tr><td class="k">' + (i + 1) + '. ' + esc(j.scope || 'Untitled job') + '</td>'
              + '<td>₱ ' + (parseFloat(j.agreedAmount) || 0).toLocaleString('en-PH') + '</td></tr>').join('')
          + '<tr><td class="k">Total agreed</td><td><b>₱ ' + d.total.toLocaleString('en-PH') + '</b></td></tr>'
          + '</table>'
        : '';

    const html =
      '<!DOCTYPE html><html><head><meta charset="utf-8"><title>'
      + (isOS ? 'Vendor Subcontract Agreement' : 'Worker Agreement') + ' — ' + esc(d.worker || '') + '</title>'
      + '<style>'
      + '*{box-sizing:border-box;}'
      + 'body{font-family:Georgia,\'Times New Roman\',serif;max-width:760px;margin:0 auto;padding:44px 40px;color:#1a1a1a;line-height:1.65;}'
      + '.doc-head{text-align:center;border-bottom:2px solid #1a1a1a;padding-bottom:16px;margin-bottom:22px;}'
      + '.doc-head .co{font-size:20px;font-weight:700;letter-spacing:.5px;}'
      + '.doc-head .co-sub{font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:#666;margin-top:2px;}'
      + '.doc-title{font-size:22px;font-weight:700;text-align:center;margin:6px 0 2px;}'
      + '.doc-date{text-align:center;font-size:12px;color:#666;margin-bottom:24px;}'
      + '.status{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.05em;padding:3px 12px;border-radius:20px;}'
      + '.status.signed{background:#e7f7ee;color:#15803d;}'
      + '.status.draft{background:#fff4e5;color:#b45309;}'
      + '.status-wrap{text-align:center;margin-bottom:24px;}'
      + 'h2{font-size:12.5px;letter-spacing:.1em;text-transform:uppercase;color:#444;border-bottom:1px solid #ddd;padding-bottom:5px;margin:28px 0 12px;}'
      + 'table{width:100%;border-collapse:collapse;margin:6px 0 4px;}'
      + 'td{padding:8px 12px;border:1px solid #e2e2e2;font-size:14px;vertical-align:top;}'
      + 'td.k{width:36%;font-weight:700;background:#f7f7f7;}'
      + '.policy{white-space:pre-wrap;font-size:13px;line-height:1.7;}'
      + '.sig-area{margin-top:34px;display:flex;gap:48px;flex-wrap:wrap;}'
      + '.sig-col{flex:1;min-width:220px;}'
      + '.sig-img{max-height:80px;display:block;margin-bottom:2px;}'
      + '.sig-line{border-bottom:1.5px solid #1a1a1a;height:56px;margin-bottom:4px;}'
      + '.sig-name{font-weight:700;font-size:14px;}'
      + '.sig-cap{font-size:11.5px;color:#666;margin-top:2px;}'
      + '.foot{margin-top:40px;font-size:10.5px;color:#999;text-align:center;border-top:1px solid #eee;padding-top:10px;}'
      + '@media print{.noprint{display:none;}body{padding:0;}}'
      + '</style></head><body>'
      + '<div class="doc-head"><div class="co">DAC’s Building Design Services</div><div class="co-sub">Construction · '
          + (isOS ? 'Vendor Subcontract' : 'Labor Agreement') + '</div></div>'
      + '<div class="doc-title">' + (isOS ? 'Vendor Subcontract Agreement' : 'Worker Agreement') + '</div>'
      + '<div class="doc-date">' + esc(today) + '</div>'
      + '<div class="status-wrap"><span class="status ' + (signed ? 'signed' : 'draft') + '">' + (signed ? '✓ SIGNED' : 'FOR SIGNATURE') + '</span></div>'

      + '<h2>Contract Details</h2><table>'
      + '<tr><td class="k">' + (isOS ? 'Vendor / Crew' : 'Worker') + '</td><td>' + esc(d.worker || '—') + '</td></tr>'
      + '<tr><td class="k">Scope of work</td><td>' + esc(d.scope || '—') + '</td></tr>'
      + (d.trade ? '<tr><td class="k">Position / Trade</td><td>' + esc(d.trade) + '</td></tr>' : '')
      // Orientation is an EMPLOYEE step. A vendor is a company that was hired,
      // not a worker who was inducted, so the row is dropped rather than filled
      // with today's date and left to read as something that happened.
      + (isOS ? '' : '<tr><td class="k">Orientation date</td><td>' + esc(d.orientationDate) + '</td></tr>')
      + '<tr><td class="k">Agreed amount (cap)</td><td>₱ ' + d.total.toLocaleString('en-PH')
          + (cs.length > 1 ? ' <span style="color:#666;font-size:12px;">(' + cs.length + ' jobs)</span>' : '') + '</td></tr>'
      + '<tr><td class="k">Pay type</td><td>' + esc(payTypeLbl) + '</td></tr>'
      // The generated sheet is the no-PDF fallback, so it states the same first
      // payment the uploaded manual's page 4 does — otherwise the two versions
      // of one agreement would disagree. Omitted entirely when nothing is paid.
      + (d.dpAmount ? '<tr><td class="k">Downpayment (first payment)</td><td>₱ ' + esc(d.dpAmount)
          + (d.dpDate ? ' · ' + esc(d.dpDate) : '') + (d.dpMode ? ' · ' + esc(d.dpMode) : '') + '</td></tr>' : '')
      + (notesLbl ? '<tr><td class="k">Notes</td><td>' + esc(notesLbl) + '</td></tr>' : '')
      + '</table>'
      + jobsTable

      + '<h2>' + (isOS ? 'Vendor Terms — Supply &amp; Install' : 'Worker Policy — Piecework Rates &amp; Company Rules') + '</h2>'
      + '<div class="policy">' + esc(policy) + '</div>'
      + (_basePdf ? '<p style="font-size:12px;color:#555;margin-top:10px;">Full policy document on file: ' + esc(_basePdf) + '</p>' : '')

      + '<h2>Acknowledgement &amp; Signature</h2>'
      + '<p style="font-size:13px;">The worker confirms they have read (or been read) this agreement — including the piecework rates and company rules &amp; regulations above — understood it, and agree to be bound by it.</p>'
      + '<div class="sig-area">'
      +   '<div class="sig-col">' + signatureBlock + '</div>'
      +   '<div class="sig-col"><div class="sig-line"></div><div class="sig-name">DAC’s Building Design Services</div><div class="sig-cap">Company representative · Date: _______________</div></div>'
      + '</div>'

      + '<div class="foot">Generated by DAC’s Portal · This document reflects the agreement ' + (signed ? 'signed by the worker.' : 'to be signed.') + '</div>'
      + '<div class="noprint" style="text-align:center;margin-top:20px;"><button onclick="window.print()" style="padding:11px 26px;font-size:14px;font-family:inherit;cursor:pointer;border:1px solid #1a1a1a;background:#1a1a1a;color:#fff;border-radius:8px;">Print / Save as PDF</button></div>'
      + '<scr' + 'ipt>window.onload=function(){setTimeout(function(){window.print();},350);};</scr' + 'ipt>'
      + '</body></html>';

    w.document.write(html);
    w.document.close();
}

// One modal serves both kinds. This flips its chrome: an OUT SOURCE contract is
// a VENDOR subcontract, so Position / Trade — an employee field — stays hidden.
// The signed-agreement row is NOT hidden any more (owner's call, 2026-09-05):
// vendors sign their own Out Source agreement, so the signed copy is attached
// to the contract exactly as a worker's is, and lands in its own storage folder.
function lcApplyCategoryMode(cat) {
    const os = cat === 'outsource';
    const hidden = document.getElementById('lcCategory');
    if (hidden) hidden.value = os ? 'outsource' : 'labor';

    const tradeRow = document.getElementById('lcTradeRow');
    if (tradeRow) tradeRow.style.display = os ? 'none' : '';
    const agrRow = document.getElementById('lcAgreementRow');
    if (agrRow) agrRow.style.display = '';
    const agrLbl = document.getElementById('lcAgreementLabel');
    if (agrLbl) agrLbl.textContent = os ? 'Signed Out Source agreement (PDF)' : 'Signed Worker Agreement (PDF)';

    // Field labels + placeholders follow the vocabulary of the kind being edited.
    const wLbl = document.getElementById('lcWorkerLabel');
    if (wLbl) wLbl.textContent = os ? 'Vendor / Crew' : 'Worker Name';
    const wIn = document.getElementById('lcWorker');
    if (wIn) {
        wIn.placeholder = os ? 'e.g. Aluminum Supplier Co.' : 'Full name';
        wIn.setAttribute('list', os ? 'lcVendorNames' : 'lcWorkerNames');
    }
    const sIn = document.getElementById('lcScope');
    if (sIn) sIn.placeholder = os ? 'e.g. Windows supply & install' : 'e.g. Tiling & masonry';
    const box = document.getElementById('laborContractModal');
    if (box) box.classList.toggle('lc-modal-outsource', os);
}

// ── Lumpsum works editor (migration 0062) ─────────────────────────────
// The rows the user builds in the modal. Kept as plain DOM rather than a state
// array: the list is short, reordering is not a feature, and the input values
// ARE the truth — lcWorksCollect() reads them straight back at save time, so
// there is no second copy to drift.
function lcWorksRow(value) {
    const list = document.getElementById('lcWorksList');
    if (!list) return;
    const row = document.createElement('div');
    row.className = 'lc-work-row';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'lc-work-input';
    input.placeholder = 'e.g. Plumbing Works';
    input.value = value || '';
    // Enter adds the next work instead of submitting the form half-filled.
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); lcWorksRow(''); lcWorksFocusLast(); }
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'lc-work-del';
    del.title = 'Remove this work';
    del.textContent = '×';
    del.onclick = () => { row.remove(); lcWorksRenumber(); };
    row.appendChild(input); row.appendChild(del);
    list.appendChild(row);
    lcWorksRenumber();
}
function lcWorksFocusLast() {
    const rows = document.querySelectorAll('#lcWorksList .lc-work-input');
    if (rows.length) rows[rows.length - 1].focus();
}
// Numbers are decoration, drawn from position — never stored, so removing the
// second of five works can't leave a gap.
function lcWorksRenumber() {
    const rows = [...document.querySelectorAll('#lcWorksList .lc-work-row')];
    rows.forEach((r, i) => r.style.setProperty('--n', JSON.stringify(String(i + 1))));
    const hint = document.getElementById('lcWorksCount');
    if (hint) hint.textContent = rows.length ? rows.length + (rows.length === 1 ? ' work' : ' works') : 'No works added yet.';
}
function lcWorksCollect() {
    // Single-job mode collects nothing: an empty array is what makes a contract
    // NOT a lumpsum (see lcIsLumpsum), so this is the whole switch at save time.
    if (!lcIsLumpsumMode()) return [];
    return [...document.querySelectorAll('#lcWorksList .lc-work-input')]
        .map(i => i.value.trim()).filter(Boolean);
}
function lcIsLumpsumMode() {
    const r = document.querySelector('input[name="lcShape"]:checked');
    return !!r && r.value === 'lumpsum';
}
function lcIsDailyMode() {
    const r = document.querySelector('input[name="lcShape"]:checked');
    return !!r && r.value === 'daily';
}
// Flip the form between the two shapes. Single job keeps today's form exactly;
// Lumpsum swaps the one Scope field's meaning for a container TITLE and reveals
// the works list. The agreed amount is untouched either way — a lumpsum has ONE
// cap, which is the entire point.
function lcApplyShapeMode() {
    const lump  = lcIsLumpsumMode();
    const daily = lcIsDailyMode();
    // DAILY has no cap, so the amount field is hidden rather than left showing a
    // box that means nothing — a greyed field still reads as one somebody
    // forgot to fill in. Mirrors pmLcApplyShape().
    const amtRow = document.getElementById('lcAmountRow');
    if (amtRow) amtRow.style.display = daily ? 'none' : '';
    const dailyNote = document.getElementById('lcDailyNote');
    if (dailyNote) dailyNote.style.display = daily ? '' : 'none';
    // A hidden `required` input makes the browser refuse to submit the form and
    // then fail to focus the field to explain why ("not focusable"), so the Save
    // button would just do nothing. The flag has to come off with the field.
    const amtIn = document.getElementById('lcAmount');
    if (amtIn) { if (daily) amtIn.removeAttribute('required'); else amtIn.setAttribute('required', ''); }
    const box = document.getElementById('lcWorksBox');
    if (box) box.style.display = lump ? '' : 'none';
    const lbl = document.getElementById('lcScopeLabel');
    if (lbl) lbl.textContent = lump ? 'Contract Title' : 'Scope / Job';
    const sIn = document.getElementById('lcScope');
    if (sIn && lump) sIn.placeholder = 'e.g. General Works Package';
    else if (sIn) sIn.placeholder = (document.getElementById('lcCategory') || {}).value === 'outsource'
        ? 'e.g. Windows supply & install' : 'e.g. Tiling & masonry';
    const amtHint = document.getElementById('lcAmountHint');
    if (amtHint) amtHint.textContent = lump
        ? 'ONE cap for every work listed above — payments draw down this single total.'
        : '';
    if (lump && !document.querySelectorAll('#lcWorksList .lc-work-row').length) lcWorksRow('');
}
// Load a contract's works into the editor (or reset it for a new one).
function lcWorksPopulate(c) {
    const list = document.getElementById('lcWorksList');
    if (list) list.innerHTML = '';
    const works = lcWorksList(c);
    // The three shapes are mutually exclusive. Lumpsum is checked first because
    // `works` is the older, stronger discriminator — a row that somehow carries
    // both must not read as uncapped when it has a cap and a works list.
    const shape = works.length ? 'lumpsum' : (lcIsDaily(c) ? 'daily' : 'single');
    const r = document.querySelector('input[name="lcShape"][value="' + shape + '"]');
    if (r) r.checked = true;
    works.forEach(w => lcWorksRow(w));
    lcApplyShapeMode();
    lcWorksRenumber();
}

function lcOpenNew(category) {
    if (!lcActiveFolderId()) { showExpNotif('Open a project folder first.', 'error'); return; }
    const os = category === 'outsource';
    document.getElementById('lcId').value = '';
    document.getElementById('lcWorker').value = '';
    document.getElementById('lcScope').value = '';
    const tNew = document.getElementById('lcTrade'); if (tNew) tNew.value = '';
    document.getElementById('lcAmount').value = '';
    document.getElementById('lcNotes').value = '';
    const pk = document.querySelector('input[name="lcPayType"][value="pakyaw"]'); if (pk) pk.checked = true;
    const t = document.getElementById('lcModalTitle'); if (t) t.textContent = os ? 'New Out Source Contract' : 'New Labor Contract';
    lcApplyCategoryMode(os ? 'outsource' : 'labor');
    lcWorksPopulate(null);                 // resets to Single job, empty works
    window.InputtedBy && InputtedBy.mark('laborContractForm', null, 'prepend');   // 0147: a new contract has none yet
    lcFillWorkerDatalist();
    openExpModal('laborContractModal');
    lcAgrPopulate(null);
    // Linked Labor (0113): the main owner's optional WorkMate account picker.
    if (window.LinkedLabor) window.LinkedLabor.formOpened(null);
}
function lcOpenEdit(id) {
    const c = expLaborContracts.find(x => x.id === id); if (!c) return;
    document.getElementById('lcId').value = c.id;
    document.getElementById('lcWorker').value = c.workerName || '';
    document.getElementById('lcScope').value = c.scope || '';
    const tEdit = document.getElementById('lcTrade'); if (tEdit) tEdit.value = c.trade || '';
    document.getElementById('lcAmount').value = c.agreedAmount ? Number(c.agreedAmount).toLocaleString('en-PH') : '';
    document.getElementById('lcNotes').value = c.notes || '';
    const r = document.querySelector('input[name="lcPayType"][value="' + (c.payType === 'inhouse' ? 'inhouse' : 'pakyaw') + '"]'); if (r) r.checked = true;
    const os = lcIsOutsource(c);
    const t = document.getElementById('lcModalTitle');
    if (t) t.textContent = os ? 'Edit Out Source Contract'
        : (lcIsLumpsum(c) ? 'Edit Lumpsum Contract' : 'Edit Labor Contract');
    lcApplyCategoryMode(os ? 'outsource' : 'labor');
    lcWorksPopulate(c);                    // opens in whichever shape it was saved as
    lcFillWorkerDatalist();
    window.InputtedBy && InputtedBy.mark('laborContractForm', c, 'prepend');   // 0147
    openExpModal('laborContractModal');
    lcAgrPopulate(c);
    // Linked Labor (0113): the reason box, and daily↔fixed locked once signed or paid.
    if (window.LinkedLabor) window.LinkedLabor.formOpened(c, expPayroll);
}
function setupLaborContractFormListeners() {
    const form = document.getElementById('laborContractForm');
    if (form) form.addEventListener('submit', handleSaveLaborContract);
}
async function handleSaveLaborContract(e) {
    e.preventDefault();
    const id = document.getElementById('lcId').value;
    const folderId = lcActiveFolderId();
    if (!folderId) { showExpNotif('No project folder selected.', 'error'); return; }
    // 'labor' | 'outsource' (migration 0057). An Out Source contract is a vendor
    // subcontract: no trade, and no Worker Agreement PDF.
    const category = ((document.getElementById('lcCategory') || {}).value === 'outsource') ? 'outsource' : 'labor';
    const isOutsource = category === 'outsource';
    const workerName = document.getElementById('lcWorker').value.trim();
    const scope = document.getElementById('lcScope').value.trim();
    // Lumpsum works (migration 0062) — names only, never amounts. Read from the
    // rows the user built in the modal; a Single-job contract collects none, so
    // it saves an empty array and stays exactly what it was.
    const works = lcWorksCollect();
    const trade = isOutsource ? '' : ((document.getElementById('lcTrade') || {}).value || '').trim();
    // DAILY BASIS (migration 0063): uncapped. The amount box is hidden in this
    // mode, so whatever it still holds is stale — the cap is forced to 0 rather
    // than read, or reopening a daily contract that used to be capped would
    // quietly restore its old ceiling. Mirrors pmLcSave.
    const daily = lcIsDailyMode();
    const payBasis = daily ? 'daily' : 'fixed';
    const agreedAmount = daily ? 0
        : (parseFloat((document.getElementById('lcAmount').value || '').replace(/,/g, '')) || 0);
    const notes = document.getElementById('lcNotes').value.trim();
    const payType = (document.querySelector('input[name="lcPayType"]:checked') || {}).value || 'pakyaw';
    if (!workerName) { showExpNotif(isOutsource ? 'Enter the vendor / crew name.' : 'Enter the worker name.', 'error'); return; }
    // The cap is required for every shape EXCEPT daily, which has none by
    // definition — the old unconditional guard is what made this impossible.
    if (!daily && agreedAmount <= 0) { showExpNotif('Enter the agreed amount (the cap).', 'error'); return; }

    try {
        showExpLoading('lcSaveBtn', true);

        // ── Signed agreement PDF ──
        // Upload a newly-picked signed PDF; keep an existing one; or clear if removed.
        // A contract with an attached PDF counts as "signed".
        // BOTH kinds store one (owner's call, 2026-09-05): a vendor signs the Out
        // Source agreement the same way a worker signs the manual. The two land
        // in DIFFERENT storage folders so a vendor subcontract is never mistaken
        // for an employee record — the DB columns are shared and unchanged.
        const agrCfg = lcAgrTplCfg(category);
        let agrFields = null;
        if (_lcAgrFile) {
            showExpLoading('lcSaveBtn', true);
            const safe = String(_lcAgrFile.name || 'agreement.pdf').replace(/[^\w.\-]+/g, '_');
            const ref  = storage.ref(agrCfg.contracts + '/' + folderId + '_' + Date.now() + '_' + safe);
            await ref.put(_lcAgrFile);
            const url = await ref.getDownloadURL();
            agrFields = {
                agreementSigned    : true,
                agreementSignedAt  : new Date(),
                agreementSignature : workerName,
                agreementPdfUrl    : url,
                agreementPdfName   : _lcAgrFile.name || agrCfg.file
            };
        } else if (!_lcAgrUrl) {
            // No file picked and none kept → clear any previous agreement.
            agrFields = { agreementSigned: false, agreementPdfUrl: '', agreementPdfName: '', agreementSignedAt: null };
        }

        if (id) {
            const existing = expLaborContracts.find(x => x.id === id);
            const update = { workerName, scope, trade, agreedAmount, payType, notes, category, works, payBasis,
                             updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
            if (existing && (parseFloat(existing.agreedAmount) || 0) !== agreedAmount) {
                const hist = Array.isArray(existing.capHistory) ? existing.capHistory.slice() : [];
                hist.push({ amount: agreedAmount, at: new Date().toISOString(), note: 'Edited cap' });
                update.capHistory = hist;
            }
            if (agrFields) Object.assign(update, agrFields);   // attach/replace/clear PDF
            // Linked Labor (0113): one server step (lc_edit) that keeps the old
            // terms and, once the contract is signed or paid, needs the reason.
            if (window.LinkedLabor) {
                await window.LinkedLabor.edit(id, update, window.LinkedLabor.formReason());
            } else try {
                await db.collection('laborContracts').doc(id).update(update);
            } catch (colErr) {
                // Fallback if the DB doesn't have the newer agreement_pdf_name column
                // yet: retry without it so remove/edit still persists.
                if (/agreement_pdf_name|trade|category|works|pay_basis|column/i.test(colErr.message || '')) {
                    const u2 = { ...update }; delete u2.agreementPdfName;
                    if (/trade/i.test(colErr.message || '')) delete u2.trade;   // migration 0039 not applied yet
                    if (/category/i.test(colErr.message || '')) {               // migration 0057 not applied yet
                        delete u2.category;
                        if (isOutsource) { showExpNotif('Out Source needs migration 0057 — saved as a labor contract.', 'error'); }
                    }
                    if (/works/i.test(colErr.message || '')) {                  // migration 0062 not applied yet
                        delete u2.works;
                        if (works.length) { showExpNotif('Lumpsum needs migration 0062 — the works list was not saved.', 'error'); }
                    }
                    if (/pay_basis|payBasis/i.test(colErr.message || '')) {     // migration 0063 not applied yet
                        delete u2.payBasis;
                        if (daily) { showExpNotif('Daily basis needs migration 0063 — saved as a capped contract.', 'error'); }
                    }
                    await db.collection('laborContracts').doc(id).update(u2);
                } else { throw colErr; }
            }
        } else {
            // Linked Labor (0113): the main owner may choose the WorkMate account
            // now; the server checks who is choosing and that the account is an
            // active worker of this company. Staff never see the picker.
            const workerId = (!isOutsource && window.LinkedLabor) ? window.LinkedLabor.formAccountId() : null;
            const addDoc = {
                userId: _uid(), folderId, workerName, scope, trade, agreedAmount, payType, notes, category, works, payBasis,
                status: 'ongoing',
                capHistory: [{ amount: agreedAmount, at: new Date().toISOString(), note: 'Initial cap' }],
                ...(agrFields || { agreementSigned: false }),
                ...(workerId ? { workerId } : {}),
                createdAt: firebase.firestore.FieldValue.serverTimestamp()
            };
            try {
                await db.collection('laborContracts').add(addDoc);
            } catch (colErr) {
                if (/agreement_pdf_name|trade|category|works|pay_basis|column/i.test(colErr.message || '')) {
                    if (/worker_id/i.test(colErr.message || '')) {              // migration 0113 not applied yet
                        delete addDoc.workerId;
                        if (workerId) { showExpNotif('Linking needs migration 0113 — saved without the WorkMate account.', 'error'); }
                    }
                    delete addDoc.agreementPdfName;
                    if (/trade/i.test(colErr.message || '')) delete addDoc.trade;   // migration 0039 not applied yet
                    if (/category/i.test(colErr.message || '')) {                   // migration 0057 not applied yet
                        delete addDoc.category;
                        if (isOutsource) { showExpNotif('Out Source needs migration 0057 — saved as a labor contract.', 'error'); }
                    }
                    if (/works/i.test(colErr.message || '')) {                      // migration 0062 not applied yet
                        delete addDoc.works;
                        if (works.length) { showExpNotif('Lumpsum needs migration 0062 — the works list was not saved.', 'error'); }
                    }
                    if (/pay_basis|payBasis/i.test(colErr.message || '')) {         // migration 0063 not applied yet
                        delete addDoc.payBasis;
                        if (daily) { showExpNotif('Daily basis needs migration 0063 — saved as a capped contract.', 'error'); }
                    }
                    await db.collection('laborContracts').add(addDoc);
                } else { throw colErr; }
            }
        }
        showExpNotif((agrFields && agrFields.agreementSigned) ? 'Contract saved — agreement PDF attached ✓' : 'Contract saved ✓', 'success');
        closeExpModal('laborContractModal');
    } catch (err) {
        // LinkedLabor's own errors are already in plain words (err.raw); a
        // refusal from the contract guard on a direct save is translated here.
        const LL = window.LinkedLabor;
        showExpNotif(LL && !(err && err.raw) ? LL.errorText(err) : (err && err.raw ? err.message : 'Error: ' + err.message), 'error');
    } finally { showExpLoading('lcSaveBtn', false); }
}
// Raise cap. Was a native browser prompt() — no branding, no sense of what the
// change actually does, and no view of what the cap has been before. Now an
// on-brand modal that previews the delta and the resulting remaining balance,
// and lists the cap history. Design: "Labor Modals.dc.html" → 1a.
function lcOpenRaiseCap(id) {
    const c = expLaborContracts.find(x => x.id === id); if (!c) return;
    const st  = lcStats(c);
    const cur = parseFloat(c.agreedAmount) || 0;

    const existing = document.getElementById('lcCapOverlay');
    if (existing) existing.remove();
    // Linked Labor (0113): once signed or paid, a cap change needs a reason.
    const _lcCapEst = window.LinkedLabor ? window.LinkedLabor.isEstablished(c, expPayroll) : false;

    // Cap history = entries carrying an amount (file uploads share capHistory).
    const hist = (Array.isArray(c.capHistory) ? c.capHistory : []).filter(h => h && h.amount != null);
    const histHtml = hist.length
        ? hist.map(h => `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid #F0F0F0;">
               <span style="font-size:12.5px;font-weight:500;color:#3A3A3C;">${_mvpEsc(h.note || 'Cap change')}</span>
               <span style="font-size:12px;font-weight:400;color:#A1A1A6;">${h.at ? new Date(h.at).toLocaleDateString('en-PH',{month:'short',day:'numeric',year:'numeric'}) : ''}</span>
               <span class="num" style="font:500 12.5px var(--mono,'IBM Plex Mono',monospace);color:#1C1C1E;">₱${formatNum(parseFloat(h.amount) || 0)}</span>
             </div>`).join('')
        : `<div style="padding:8px 0;border-top:1px solid #F0F0F0;font-size:12.5px;font-weight:400;color:#A1A1A6;">No cap changes yet — this is the original agreed amount.</div>`;

    const ov = document.createElement('div');
    ov.id = 'lcCapOverlay';
    ov.className = 'lcm-ov';
    ov.onclick = e => { if (e.target === ov) ov.remove(); };
    ov.innerHTML = `
        <div class="lcm-card" style="max-width:440px;">
          <div class="lcm-head">
            <div>
              <h3 class="lcm-title">Raise cap</h3>
              <div class="lcm-sub">${_mvpEsc(c.workerName || 'Worker')} · ${_mvpEsc(c.scope || 'job')}</div>
            </div>
            <button type="button" class="lcm-x" data-cap-close aria-label="Close">&times;</button>
          </div>
          <div class="lcm-body">
            <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:#FAFBFA;border:1px solid #EEEEEE;border-radius:10px;">
              <span style="font-size:12.5px;font-weight:600;color:#6C6C70;">Current agreed</span>
              <span class="num" style="font-size:18px;color:#1C1C1E;font-variant-numeric:tabular-nums;">₱ ${formatNum(cur)}</span>
            </div>
            <div style="font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#A1A1A6;margin:18px 0 8px;">New agreed amount</div>
            <div style="display:flex;align-items:center;gap:8px;border:1.5px solid #1A5C3A;border-radius:10px;padding:11px 14px;box-shadow:0 0 0 3px rgba(26,90,58,.12);">
              <span style="font-size:18px;color:#6C6C70;">₱</span>
              <input id="lcCapInput" class="num" type="text" inputmode="decimal" value="${formatNum(cur)}"
                style="flex:1;border:0;outline:none;background:transparent;font-size:18px;color:#1C1C1E;font-variant-numeric:tabular-nums;width:100%;">
            </div>
            <div id="lcCapDelta" style="margin-top:12px;"></div>
            <div style="font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#A1A1A6;margin:18px 0 6px;">Reason${_lcCapEst ? ' <span style="color:#B4453A;">(required: signed or paid)</span>' : ' <span style="font-weight:500;text-transform:none;letter-spacing:0;">(optional)</span>'}</div>
            <textarea id="lcCapReason" rows="2" maxlength="500" placeholder="e.g. Added the rear wall"
              style="width:100%;border:1.5px solid #D1D5DB;border-radius:10px;padding:10px 12px;font:inherit;font-size:14px;"></textarea>
            <div style="font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#A1A1A6;margin:22px 0 2px;">Cap history</div>
            <div>${histHtml}</div>
          </div>
          <div class="lcm-foot">
            <button type="button" class="lcm-btn" data-cap-close>Cancel</button>
            <button type="button" class="lcm-btn primary" id="lcCapSave">Update cap</button>
          </div>
        </div>`;
    document.body.appendChild(ov);

    const input = ov.querySelector('#lcCapInput');
    const delta = ov.querySelector('#lcCapDelta');
    const parse = () => parseFloat(String(input.value).replace(/,/g, '')) || 0;

    // Live preview: how much the cap moves, and what that leaves after payments
    // already made. Silent when unchanged so it never nags.
    const renderDelta = () => {
        const next = parse();
        if (!next || next === cur) { delta.innerHTML = ''; return; }
        const diff = next - cur;
        const up   = diff > 0;
        const rem  = next - st.paid;
        const tone = up ? { bg: '#EAF2EC', fg: '#1A5C3A' } : { bg: '#FBECEB', fg: '#B4453A' };
        const arrow = up
            ? '<polyline points="5 12 12 5 19 12"/><line x1="12" y1="19" x2="12" y2="5"/>'
            : '<polyline points="19 12 12 19 5 12"/><line x1="12" y1="5" x2="12" y2="19"/>';
        delta.innerHTML =
            `<span style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:${tone.fg};background:${tone.bg};padding:5px 11px;border-radius:999px;">`
          + `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${arrow}</svg>`
          + `${up ? '+' : '−'}₱${formatNum(Math.abs(diff))} · new remaining ₱${formatNum(rem)}</span>`
          + (rem < 0
              ? `<div style="margin-top:8px;font-size:12px;font-weight:600;color:#B4453A;">This is below the ₱${formatNum(st.paid)} already paid — the contract would be over its cap.</div>`
              : '');
    };
    input.addEventListener('input', renderDelta);

    const close = () => ov.remove();
    ov.querySelectorAll('[data-cap-close]').forEach(b => b.addEventListener('click', close));

    const save = async () => {
        const next = parse();
        if (next <= 0) { showExpNotif('Enter a valid amount.', 'error'); return; }
        const reason = String((ov.querySelector('#lcCapReason') || {}).value || '').trim();
        if (_lcCapEst && !reason) { showExpNotif('This contract is signed or paid. Give a reason for the change.', 'error'); return; }
        const btn = ov.querySelector('#lcCapSave');
        btn.disabled = true; btn.textContent = 'Saving…';
        try {
            const h = Array.isArray(c.capHistory) ? c.capHistory.slice() : [];
            h.push({ amount: next, at: new Date().toISOString(), note: next >= cur ? 'Raised cap' : 'Lowered cap' });
            if (window.LinkedLabor) {
                await window.LinkedLabor.edit(id, { agreedAmount: next, capHistory: h }, reason);
            } else {
                await db.collection('laborContracts').doc(id).update({
                    agreedAmount: next, capHistory: h,
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                });
            }
            close();
            showExpNotif('Cap updated ✓', 'success');
        } catch (err) {
            btn.disabled = false; btn.textContent = 'Update cap';
            showExpNotif(err && err.raw ? err.message : 'Error: ' + err.message, 'error');
        }
    };
    ov.querySelector('#lcCapSave').addEventListener('click', save);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });

    // Esc closes, matching every other modal in the module.
    const onKey = e => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } };
    document.addEventListener('keydown', onKey);

    input.focus();
    input.select();
}
// Linked Labor (0113): a linked contract is never deleted (end it, or unlink
// it first); a signed or paid one needs a reason and its terms stay in its
// history (lc_delete). A draft deletes as before.
async function lcDelete(id) {
    const c = (expLaborContracts || []).find(x => x.id === id) || null;
    const LL = window.LinkedLabor;
    if (c && c.workerId) { showExpNotif(LL ? LL.MESSAGES.LC_LINKED : 'This contract is linked to a WorkMate account.', 'error'); return; }
    const paid = lcPaid(id);
    const unlinkNote = paid > 0
        ? 'This contract has ₱' + formatNum(paid) + ' in linked payments. Deleting it unlinks them (the payroll rows stay). '
        : '';
    let reason = '';
    if (LL && c && LL.isEstablished(c, expPayroll)) {
        reason = await LL.askReason({
            title: 'Delete this contract', sub: (c.workerName || '') + ' · ' + (c.scope || 'job'), action: 'Delete',
            body: unlinkNote + 'It is signed or paid, so its terms are kept in its history.',
            placeholder: 'e.g. Entered twice' });
        if (reason === null) return;
    } else {
        const msg = paid > 0 ? unlinkNote + 'Continue?' : 'Delete this labor contract?';
        if (!await showDeleteConfirm(msg)) return;
    }
    try {
        if (LL) await LL.remove(id, reason);
        else await db.collection('laborContracts').doc(id).delete();
        showExpNotif('Contract deleted', 'success');
    } catch (err) { showExpNotif(err && err.raw ? err.message : 'Error: ' + err.message, 'error'); }
}

// ── Merge a worker's jobs into ONE lumpsum contract ────────────────────
// Turns the five rows a worker holds ("Plumbing Works", "Civil Works", …) into
// ONE capped contract that LISTS those five as its `works` (migration 0062), so
// the next payment is tagged once instead of split five ways.
//
// ONE SERVER STEP (lc_merge, migration 0113), all or nothing: the keeper takes
// the summed cap, the works and the title, every payroll row of the others is
// repointed to it, then the others are deleted, with each one's terms kept in
// its history. It used to be four browser saves in a careful order; a failure
// part-way can no longer leave half a merge.
//
// Only ONE PERSON's contracts on ONE PROJECT: all linked to the same WorkMate
// account, or all unlinked with the same typed name (lcWorkerContracts); never
// across projects (Additional Works is a project of its own) and never across
// daily and fixed. A reason is needed if any of them is signed or paid.
//
// The money does not move. The new cap is the SUM of the old caps and every
// payroll row is preserved (only its contract_id changes), so agreed / paid /
// remaining read exactly as they did before — which is what §M of
// money-math.test.js asserts about the two shapes in the first place.
// `arg` is a contract id (the card passes its first job) or, as before, a
// typed name. `preconfirmed` is set by lcOpenMerge, whose own dialog already
// spells out the works, the cap and the deletions.
function lcMergeSeed(arg) {
    const list = expLaborContracts || [];
    const byId = list.find(c => c.id === arg);
    if (byId) return byId;
    const key = String(arg || '').trim();
    return list.find(c => !c.workerId && String(c.workerName || '').trim() === key) || null;
}
async function lcMergeToLumpsum(arg, title, preconfirmed, reason) {
    if (_staff()) return;                       // a money action, like the amounts themselves
    const seed = lcMergeSeed(arg);
    if (!seed) { showExpNotif('No contracts found for ' + (String(arg || '').trim() || 'this worker') + '.', 'error'); return; }
    const LL = window.LinkedLabor;
    const label = LL ? LL.labelOf(seed) : String(seed.workerName || '').trim();

    // Exactly the jobs the WORKER CARD shows — the same person and the same
    // category (lcWorkerContracts), so the merge can never sweep in a vendor
    // subcontract, a differently-cased second card or a same-name other person.
    const cs = lcWorkerContracts(seed);
    if (cs.length < 2) { showExpNotif('Nothing to merge — ' + label + ' has only one contract.', 'error'); return; }
    const problem = LL ? LL.mergeProblem(cs) : null;
    if (problem === 'BASIS') { showExpNotif(LL.MESSAGES.LC_MERGE_BASIS, 'error'); return; }
    if (problem === 'FOLDER') { showExpNotif(LL.MESSAGES.LC_MERGE_FOLDER, 'error'); return; }
    if (problem) { showExpNotif(LL.MESSAGES.LC_MERGE_MIXED, 'error'); return; }

    // The keeper carries the signed agreement if one of them does — the sheet is
    // per worker, so losing the PDF to a delete would lose the whole agreement.
    const keeper = cs.find(c => c.agreementPdfUrl && String(c.agreementPdfUrl).trim()) || cs[0];
    if (!preconfirmed) {
        const total = cs.reduce((s, c) => s + (parseFloat(c.agreedAmount) || 0), 0);
        const msg = 'Merge ' + cs.length + ' jobs into ONE lumpsum contract for ' + label + '?\n\n'
            + '₱' + formatNum(total) + ' agreed · ₱' + formatNum(cs.reduce((s, c) => s + lcPaid(c.id), 0)) + ' paid.\n\n'
            + 'The ' + (cs.length - 1) + ' extra contracts are then deleted. This cannot be undone.';
        if (!await showDeleteConfirm(msg)) return;
    }
    try {
        if (!LL) throw new Error('Linked Labor is not loaded.');
        await LL.merge(cs.map(c => c.id), keeper.id, title, reason || '');
        showExpNotif('Merged ' + cs.length + ' jobs into one lumpsum ✓', 'success');
    } catch (err) {
        // lc_merge is one transaction: a failure leaves every contract and payment as it was.
        showExpNotif((err && err.raw ? err.message : 'Merge failed: ' + err.message) + ' Nothing was changed.', 'error');
    }
}
// Confirm-and-name dialog. The title becomes the contract's visible name for
// good, so it is asked for once here rather than defaulted silently.
function lcOpenMerge(arg) {
    const seed = lcMergeSeed(arg);
    if (!seed) return;
    const LL = window.LinkedLabor;
    const label = LL ? LL.labelOf(seed) : String(seed.workerName || '').trim();
    const cs = lcWorkerContracts(seed);
    const total = cs.reduce((s, c) => s + (parseFloat(c.agreedAmount) || 0), 0);
    const jobs = cs.map(c => {
        const w = lcWorksList(c);
        return w.length ? w : [c.scope || 'Untitled job'];
    }).reduce((a, b) => a.concat(b), []);
    // Linked Labor (0113): a reason is needed if any of them is signed or paid.
    const needReason = !!LL && cs.some(c => LL.isEstablished(c, expPayroll));

    const existing = document.getElementById('lcMergeOverlay');
    if (existing) existing.remove();
    const ov = document.createElement('div');
    ov.id = 'lcMergeOverlay';
    ov.className = 'lcm-ov';
    ov.onclick = e => { if (e.target === ov) ov.remove(); };
    ov.innerHTML = `
        <div class="lcm-card" style="max-width:460px;">
          <div class="lcm-head">
            <div>
              <h3 class="lcm-title">Merge into one lumpsum</h3>
              <div class="lcm-sub">${_mvpEsc(label)} · ${cs.length} jobs</div>
            </div>
            <button type="button" class="lcm-x" data-merge-close aria-label="Close">&times;</button>
          </div>
          <div class="lcm-body">
            <div style="font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#A1A1A6;margin:0 0 8px;">Contract title</div>
            <input id="lcMergeTitle" type="text" value="General Works Package"
              style="width:100%;border:1.5px solid #1A5C3A;border-radius:10px;padding:11px 14px;font-size:15px;font-family:inherit;color:#1C1C1E;outline:none;box-shadow:0 0 0 3px rgba(26,90,58,.12);">
            <div style="font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#A1A1A6;margin:20px 0 8px;">Works it will cover — ${jobs.length}</div>
            <div style="max-height:190px;overflow:auto;">
              ${jobs.map((j, i) => `<div style="display:flex;align-items:center;gap:9px;padding:6px 0;border-top:1px solid #F0F0F0;font-size:13px;color:#3A3A3C;">
                   <span style="flex:none;width:19px;height:19px;border-radius:5px;background:#ECEFF1;color:#6C6C70;font-size:10.5px;font-weight:700;display:flex;align-items:center;justify-content:center;">${i + 1}</span>
                   ${_mvpEsc(j)}</div>`).join('')}
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-top:18px;padding:12px 14px;background:#FAFBFA;border:1px solid #EEEEEE;border-radius:10px;">
              <span style="font-size:12.5px;font-weight:600;color:#6C6C70;">One agreed cap</span>
              <span class="num" style="font-size:18px;color:#1C1C1E;font-variant-numeric:tabular-nums;">₱ ${formatNum(total)}</span>
            </div>
            <div style="font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#A1A1A6;margin:18px 0 6px;">Reason${needReason ? ' <span style="color:#B4453A;">(required: signed or paid)</span>' : ' <span style="font-weight:500;text-transform:none;letter-spacing:0;">(optional)</span>'}</div>
            <textarea id="lcMergeReason" rows="2" maxlength="500" placeholder="e.g. One agreement for the whole job"
              style="width:100%;border:1.5px solid #D1D5DB;border-radius:10px;padding:10px 12px;font:inherit;font-size:14px;"></textarea>
            <div style="margin-top:12px;font-size:12px;color:#8A8A8E;line-height:1.55;">
              Every payment stays exactly where it is — it is only re-tagged onto the one
              contract, so paid and remaining do not change. The ${cs.length - 1} extra
              contracts are then deleted, and their terms kept in their history. <b>This cannot be undone.</b>
            </div>
          </div>
          <div class="lcm-foot">
            <button type="button" class="lcm-btn" data-merge-close>Cancel</button>
            <button type="button" class="lcm-btn primary" id="lcMergeGo">Merge into lumpsum</button>
          </div>
        </div>`;
    document.body.appendChild(ov);
    ov.querySelectorAll('[data-merge-close]').forEach(b => b.onclick = () => ov.remove());
    const go = ov.querySelector('#lcMergeGo');
    if (go) go.onclick = async () => {
        const title = (ov.querySelector('#lcMergeTitle') || {}).value || '';
        const reason = String((ov.querySelector('#lcMergeReason') || {}).value || '').trim();
        if (needReason && !reason) { showExpNotif('Some of these contracts are signed or paid. Give a reason for the merge.', 'error'); return; }
        ov.remove();
        await lcMergeToLumpsum(seed.id, title, true, reason);   // this dialog IS the confirmation
    };
}

// ── Payroll-form contract picker ───────────────────────────
// ADD form: a checkbox list, because one payment often covers SEVERAL contracts
// (a "10% DP" across a worker's ceiling + demolition + drywall + pullout jobs).
// EDIT form keeps a single select — an existing payroll row IS one contract's
// drawdown, and lcPaid() sums rows by contractId, so a row can only carry one.
function lcPopulatePayrollPicker() {
    lcFillWorkerDatalist();
    // Staff record payments but never learn a contract's total: what is "left",
    // with the pesos paid beside it, IS the total (owner decision 2026-11-09).
    // A daily job has no total, so what it has been paid stays.
    const staff = window.currentUserRole === 'staff';

    // BOTH kinds are offered here: a payroll row is what draws down an Out Source
    // contract too (migration 0057), so filtering them out would make a vendor
    // contract impossible to pay. Labor first, then Out Source, each badged.
    const ordered = lcLaborOnly().concat(lcOutsourceOnly());

    const sel = document.getElementById('editPayContract');
    if (sel) {
        const cur = sel.value;
        sel.innerHTML = ['<option value="">— None (normal payroll) —</option>'].concat(
            ordered.map(c => '<option value="' + c.id + '">'
                + (lcIsOutsource(c) ? '[Out Source] ' : '') + _mvpEsc(lcPickerLabel(c))
                + (staff ? '' : ' (remaining ₱' + formatNum(lcStats(c).remaining) + ')') + '</option>')).join('');
        if (cur && ordered.some(c => c.id === cur)) sel.value = cur;
    }

    const list = document.getElementById('payContractList');
    if (list) {
        const keep = new Set(lcCheckedContractIds());   // survive a live-data refresh mid-entry
        list.innerHTML = ordered.map(c => {
            const st = lcStats(c);
            const on = keep.has(c.id);
            const os = lcIsOutsource(c);
            // A DAILY job has no cap, so it can state what it has been paid but
            // never what is "left". `data-daily` is what the tick handler reads
            // to enforce the tags-alone rule (see payContractCheckChanged).
            return '<label class="exp-funding-check-item' + (on ? ' is-checked' : '') + (st.daily ? ' is-daily' : '') + '">'
                + '<input type="checkbox" name="payContractPick" value="' + c.id + '"' + (on ? ' checked' : '')
                + ' data-daily="' + (st.daily ? '1' : '0') + '"'
                + ' onchange="payContractCheckChanged(this)">'
                + '<span class="exp-funding-check-item__label">'
                + (os ? '<span class="lc-oc-badge">OUT SOURCE</span> ' : '')
                + _mvpEsc(lcPickerLabel(c)) + '</span>'
                + (st.daily
                    ? '<span class="exp-funding-check-item__remain is-daily">₱' + formatNum(st.paid) + ' paid · daily</span>'
                    : staff ? ''
                    : '<span class="exp-funding-check-item__remain' + (st.remaining <= 0 ? ' is-settled' : '')
                      + '">₱' + formatNum(st.remaining) + ' left</span>')
                + '</label>';
        }).join('');
        // The list was just rebuilt, so every disabled state went with it.
        lcApplyDailyPickLock();
    }
}
function lcPickerLabel(c) {
    // A lumpsum offers ONE tick covering several works — saying how many is what
    // tells the user this single line is the whole package, so they don't go
    // hunting for the four jobs that used to be listed beside it.
    const n = lcWorksList(c).length;
    // Linked Labor (0113): a linked contract carries its worker number, so two
    // people with one typed name are told apart here too.
    const tag = (typeof window !== 'undefined' && window.LinkedLabor) ? window.LinkedLabor.tagOf(c) : '';
    return (c.workerName || 'Worker') + tag + ' · ' + (c.scope || 'job')
        + (n ? ' (' + n + ' works)' : '')
        + (lcIsDaily(c) ? ' — daily' : '');
}
function lcCheckedContractIds() {
    return Array.from(document.querySelectorAll('input[name="payContractPick"]:checked')).map(cb => cb.value);
}
function lcResetContractPicks() {
    document.querySelectorAll('input[name="payContractPick"]').forEach(cb => {
        cb.checked = false;
        const item = cb.closest('.exp-funding-check-item'); if (item) item.classList.remove('is-checked');
    });
    lcApplyDailyPickLock();
    lcUpdateRemainingHint('payContract', 'payContractRemaining');
}
// A DAILY job is TAGGED ALONE (owner's call, 2026-09-05). The pro-rata splitter
// weights each job by what it still owes, and an uncapped job owes an undefined
// amount — mixing the two would hand it either nothing or the whole remainder
// depending on tick order. Rather than invent a weight, the pairing is blocked:
// ticking a daily job unticks and disables every other, and ticking any capped
// job disables the daily ones. Untick to get the rest back.
// The PC twin of _pmApplyDailyPickLock (pm-admin.js).
function lcApplyDailyPickLock() {
    const boxes = Array.from(document.querySelectorAll('input[name="payContractPick"]'));
    const isDaily = cb => cb.dataset.daily === '1';
    const dailyOn  = boxes.some(cb => cb.checked && isDaily(cb));
    const cappedOn = boxes.some(cb => cb.checked && !isDaily(cb));
    boxes.forEach(cb => {
        const block = cb.checked ? false : (dailyOn || (cappedOn && isDaily(cb)));
        cb.disabled = block;
        const item = cb.closest('.exp-funding-check-item');
        if (item) item.classList.toggle('is-locked', block);
    });
}

window.payContractCheckChanged = function(cb) {
    const item = cb.closest('.exp-funding-check-item');
    if (item) item.classList.toggle('is-checked', cb.checked);
    // Ticking a daily job clears every other pick outright — disabling alone
    // would leave already-ticked capped jobs silently in the split.
    if (cb.checked && cb.dataset.daily === '1') {
        document.querySelectorAll('input[name="payContractPick"]').forEach(o => {
            if (o === cb || !o.checked) return;
            o.checked = false;
            const oi = o.closest('.exp-funding-check-item'); if (oi) oi.classList.remove('is-checked');
        });
    }
    lcApplyDailyPickLock();
    lcUpdateRemainingHint('payContract', 'payContractRemaining');
};

// Split ONE payment across the ticked contracts, pro-rata by what is still owed
// on each: ₱13,000 against ₱130,000 of remaining work gives every contract its
// 10%. Contracts already paid out carry no weight, so an all-settled pick falls
// back to an even split rather than silently dropping the payment. The last leg
// absorbs the rounding so the legs always re-add to the exact amount paid.
function lcAllocateAcrossContracts(ids, total) {
    const picked = (ids || []).map(id => expLaborContracts.find(c => c.id === id)).filter(Boolean);
    if (!picked.length || !(total > 0)) return [];
    const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
    // A DAILY job is tagged alone (owner's call, 2026-09-05). Weighting an
    // uncapped job by "what it still owes" is meaningless — it would silently
    // take 0 or the whole remainder by tick order — so it takes the payment
    // whole and nothing is split. Mirrors _pmAllocateAcrossContracts.
    const dailyPick = picked.find(c => lcIsDaily(c));
    if (dailyPick) return [{ contract: dailyPick, contractId: dailyPick.id, amount: r2(total) }];
    const weights = picked.map(c => Math.max(0, lcStats(c).remaining));
    const sum = weights.reduce((s, w) => s + w, 0);
    let assigned = 0;
    return picked.map((c, i) => {
        const amount = (i === picked.length - 1)
            ? r2(total - assigned)
            : r2(sum > 0 ? total * weights[i] / sum : total / picked.length);
        if (i < picked.length - 1) assigned += amount;
        return { contract: c, contractId: c.id, amount };
    });
}

// Show the per-contract breakdown before saving — the same preview the funding
// -source split uses, so a wrong tick is caught before it becomes payroll rows.
function _updatePayContractPreview() {
    const box = document.getElementById('payContractSplitPreview');
    if (!box) return;
    const ids   = lcCheckedContractIds();
    const total = parseFloat((((document.getElementById('payTotal') || {}).value) || '').replace(/,/g, '')) || 0;
    const alloc = ids.length > 1 ? lcAllocateAcrossContracts(ids, total) : [];
    if (!alloc.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
    box.style.display = 'block';
    box.innerHTML = '<div class="exp-split-preview">'
        + '<div class="exp-split-preview__header">💡 Split across ' + alloc.length + ' contracts</div>'
        + alloc.map(a => '<div class="exp-split-preview__row">'
            + '<span class="exp-split-preview__name">' + _mvpEsc(a.contract.scope || a.contract.workerName || 'Contract') + '</span>'
            + '<span class="exp-split-preview__amt">₱' + formatNum(a.amount) + '</span></div>').join('')
        + '<div class="exp-split-preview__total"><span>Total</span><span>₱' + formatNum(total) + '</span></div>'
        + '</div>';
}

function lcUpdateRemainingHint(selId, hintId) {
    const hint = document.getElementById(hintId);
    const isEdit = selId === 'editPayContract';
    // Milestone row shows only when at least one contract is picked.
    const msRow = document.getElementById(isEdit ? 'editPayMilestoneRow' : 'payMilestoneRow');
    if (!hint) return;
    const ids = isEdit
        ? [((document.getElementById(selId) || {}).value) || ''].filter(Boolean)
        : lcCheckedContractIds();
    const picked = ids.map(id => expLaborContracts.find(x => x.id === id)).filter(Boolean);
    if (!picked.length) {
        hint.style.display = 'none'; hint.innerHTML = '';
        if (msRow) msRow.style.display = 'none';
        if (!isEdit) _updatePayContractPreview();
        return;
    }
    hint.style.display = '';
    if (window.currentUserRole === 'staff') {
        // No balance for staff (see lcPopulatePayrollPicker). The milestone row
        // below still shows: they choose it when they record the payment.
        if (picked.length === 1) { hint.style.display = 'none'; hint.innerHTML = ''; }
        else hint.innerHTML = 'Splitting across <strong>' + picked.length + ' contracts</strong>';
    } else if (picked.length === 1) {
        const st = lcStats(picked[0]);
        hint.innerHTML = 'Remaining on this contract: <strong class="' + (st.remaining < 0 ? 'lc-neg' : '')
            + '">₱' + formatNum(st.remaining) + '</strong> of ₱' + formatNum(st.agreed) + ' agreed';
    } else {
        const rem = picked.reduce((s, c) => s + lcStats(c).remaining, 0);
        hint.innerHTML = 'Splitting across <strong>' + picked.length + ' contracts</strong> · <strong class="'
            + (rem < 0 ? 'lc-neg' : '') + '">₱' + formatNum(rem) + '</strong> remaining in total';
    }
    if (msRow) msRow.style.display = '';
    if (!isEdit) _updatePayContractPreview();
}
// Overhead / indirect pay — or an indirect worker's statutory burden — never draws
// down a pakyaw contract, so the picker is hidden (and any earlier pick discarded)
// the moment either is chosen. The burden radios call this too, so switching a
// liability row between "direct" and "indirect worker" re-checks it.
window.payToggleContractForType = function(which) {
    const isEdit = which === 'edit';
    const selId  = isEdit ? 'editPayContract' : 'payContract';
    const hintId = isEdit ? 'editPayContractRemaining' : 'payContractRemaining';
    const rowId  = isEdit ? 'editPayContractRow' : 'payContractRow';
    const name   = isEdit ? 'editPayLaborType' : 'payLaborType';
    const type = (document.querySelector('input[name="' + name + '"]:checked') || {}).value || 'direct';
    const burdenName = isEdit ? 'editPayLiabilityFor' : 'payLiabilityFor';
    const burdenFor = (document.querySelector('input[name="' + burdenName + '"]:checked') || {}).value || 'direct';
    const row = document.getElementById(rowId);
    // Same predicate the save paths and the drawdown use (lcIsOverheadPay).
    if (lcIsOverheadPay(type, burdenFor)) {
        if (isEdit) {
            const sel = document.getElementById(selId);
            if (sel) sel.value = '';
            lcUpdateRemainingHint(selId, hintId);   // also hides the milestone row
        } else {
            lcResetContractPicks();                 // untick every contract + hide the milestone row
        }
        if (row) row.style.display = 'none';
    } else if (row) {
        row.style.display = '';
    }
    // Statutory contributions are labor BURDEN — they belong with the worker they were
    // paid for. A coordinator's SSS is overhead, not labor. Ask only when it matters.
    const burdenRow = document.getElementById(isEdit ? 'editPayLiabilityForRow' : 'payLiabilityForRow');
    if (burdenRow) burdenRow.style.display = (type === 'liability') ? '' : 'none';
};
// Over-cap guard for a split payment: ONE confirm listing every contract the
// split pushes over its cap, instead of a dialog per contract.
function lcConfirmOverCapMulti(alloc) {
    const over = alloc.map(a => {
        const agreed = parseFloat(a.contract.agreedAmount) || 0;
        const after  = lcPaid(a.contractId) + a.amount;
        return (agreed > 0 && after > agreed) ? { name: lcPickerLabel(a.contract), agreed, after } : null;
    }).filter(Boolean);
    if (!over.length) return true;
    return confirm('This payment takes ' + over.length + (over.length === 1 ? ' contract' : ' contracts')
        + ' over the agreed cap:\n\n'
        // Staff get the same stop without the figures: "of ₱X" is the contract's total.
        + over.map(o => '· ' + o.name + (window.currentUserRole === 'staff' ? ''
            : ' — ₱' + formatNum(o.after) + ' of ₱' + formatNum(o.agreed)
              + ' (over by ₱' + formatNum(o.after - o.agreed) + ')')).join('\n')
        + '\n\nSave anyway?');
}
// Over-cap guard — returns true to proceed. excludeRowId lets edits ignore their own old amount.
function lcConfirmOverCap(contractId, addAmount, excludeRowId) {
    const c = expLaborContracts.find(x => x.id === contractId);
    if (!c) return true;
    const agreed = parseFloat(c.agreedAmount) || 0;
    const after = lcPaid(contractId, excludeRowId) + (parseFloat(addAmount) || 0);
    if (agreed > 0 && after > agreed) {
        if (window.currentUserRole === 'staff') {
            return confirm('This payment takes the contract over its agreed amount.\n\nSave anyway?');
        }
        const over = after - agreed;
        return confirm('This payment brings the contract total to ₱' + formatNum(after)
            + ', which exceeds the agreed ₱' + formatNum(agreed) + ' by ₱' + formatNum(over) + '.\n\nSave anyway?');
    }
    return true;
}

// ── Per-contract payment ledger (wallet view) ──────────────
window.lcOpenLedger = function(contractId) {
    const c = expLaborContracts.find(x => x.id === contractId);
    if (!c) { showExpNotif('Contract not found.', 'error'); return; }
    const st = lcStats(c);
    const rows = expPayroll
        .filter(p => p.contractId === contractId && lcDrawsDown(p))
        .sort((a, b) => (a.paymentDate || '').localeCompare(b.paymentDate || ''));
    const titleEl = document.getElementById('lcLedgerTitle');
    if (titleEl) titleEl.textContent = (c.workerName || 'Worker') + ' — ' + (c.scope || 'Contract');
    const body = document.getElementById('lcLedgerBody');
    if (!body) return;
    const mlabel = m => m === 'advance' ? 'Advance' : m === 'progress' ? 'Progress' : m === 'final' ? 'Final' : '—';
    // Payment date is optional — no date (or a junk one) reads as '—', never "Invalid Date".
    const fmtD = d => { if (!d) return '—'; const t = new Date(d); return isNaN(t) ? (d || '—') : t.toLocaleDateString('en-PH', { year:'numeric', month:'short', day:'numeric' }); };
    let running = st.agreed;
    const rowsHtml = rows.length ? rows.map(p => {
        const amt = parseFloat(p.totalSalary) || 0;
        running -= amt;
        const imgs = Array.isArray(p.receiptImages) ? p.receiptImages.filter(Boolean) : [];
        const rcpt = imgs.length || (p._lazy && p._lazy.receiptImages) ? `<button class="lc-led-rcpt" onclick="lcLedgerViewReceipt('${p.id}')">View</button>` : '<span style="color:#c4c9d4;">—</span>';
        return `<tr>
            <td>${fmtD(p.paymentDate)}</td>
            <td style="color:#A1A1A6;">${mlabel(p.payMilestone)}</td>
            <td class="num amt">₱${formatNum(amt)}</td>
            <td class="num ${running < 0 ? 'lc-neg' : ''}">₱${formatNum(running)}</td>
            <td class="num">${rcpt}</td>
        </tr>`;
    }).join('') : '<tr><td colspan="5" style="text-align:center;color:#A1A1A6;padding:22px;">No payments linked to this contract yet.</td></tr>';
    const badge = st.status === 'Completed' ? 'lc-badge-done' : st.status === 'Over' ? 'lc-badge-over' : 'lc-badge-ongoing';
    // Drawn-down share of the cap, clamped so an overpaid contract shows a full
    // (red) bar rather than overflowing its track.
    const pctPaid = st.agreed > 0 ? Math.min(100, Math.max(0, st.paid / st.agreed * 100)) : 0;
    body.innerHTML = `
        <div class="lc-led-head">
            <span class="lc-type lc-type-${c.payType === 'inhouse' ? 'in' : 'pk'}">${c.payType === 'inhouse' ? 'In-house' : 'Pakyaw'}</span>
            <span class="lc-badge ${badge}">${st.status}</span>
        </div>
        <div class="lc-led-sum">
            <div><span>Agreed</span><strong>₱${formatNum(st.agreed)}</strong></div>
            <div><span>Paid</span><strong>₱${formatNum(st.paid)}</strong></div>
            <div><span>Remaining</span><strong class="${st.remaining < 0 ? 'lc-neg' : ''}">₱${formatNum(st.remaining)}</strong></div>
        </div>
        <div class="lc-led-bar"><i class="${st.remaining < 0 ? 'over' : ''}" style="width:${pctPaid}%;"></i></div>
        <div class="lc-led-scroll"><table class="lc-led-table">
            <thead><tr><th>Date</th><th>Milestone</th><th class="num">Amount</th><th class="num">Remaining after</th><th class="num">Receipt</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
        </table></div>`;
    openExpModal('laborLedgerModal');
};
window.lcLedgerViewReceipt = async function(payId) {
    let p = expPayroll.find(x => x.id === payId);
    if (p && p._lazy) {   // photo-free copy from Project Control — fetch the receipts
        try {
            const snap = await db.collection('payroll').doc(payId).get();
            if (snap.exists) p = { id: snap.id, ...snap.data() };
        } catch (err) { console.error('lcLedgerViewReceipt fetch:', err); showExpNotif('Couldn’t load the receipt — try again.', 'error'); return; }
    }
    const imgs = p && Array.isArray(p.receiptImages) ? p.receiptImages.filter(Boolean) : [];
    if (!imgs.length) return;
    if (window._receiptStore && typeof window.openLightbox === 'function') {
        window._receiptStore['lcled_' + payId] = { images: imgs, name: 'Payment receipt' };
        window.openLightbox('lcled_' + payId, 0);
    } else {
        window.open(imgs[0], '_blank');
    }
};

// ── Contract file attachments (photos / PDFs, stored on capHistory) ──
async function lcUploadFile(contractId, file) {
    const c = expLaborContracts.find(x => x.id === contractId);
    if (!c || !file) return;
    try {
        const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
        const path = `laborContractFiles/${contractId}_${Date.now()}.${ext}`;
        const ref = window.storage.ref(path);
        await ref.put(file);
        const url = await ref.getDownloadURL();
        const hist = Array.isArray(c.capHistory) ? c.capHistory.slice() : [];
        hist.push({ fileUrl: url, fileName: file.name, at: new Date().toISOString(), note: 'File uploaded' });
        await db.collection('laborContracts').doc(contractId).update({
            capHistory: hist, updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        c.capHistory = hist;
        showExpNotif('File uploaded ✓', 'success');
        window.lcViewFiles(contractId);
    } catch (err) { showExpNotif('Upload failed: ' + err.message, 'error'); }
}

window.lcAddFile = function(contractId, btn) {
    const existing = document.getElementById('lcAddFileDropdown');
    if (existing) { existing.remove(); return; }
    const c = expLaborContracts.find(x => x.id === contractId);
    if (!c) { showExpNotif('Contract not found.', 'error'); return; }

    // Hidden inputs live directly on <body> (not inside the dropdown), and are
    // triggered via input.click() from a real tap handler. Some mobile browsers
    // (notably iOS Safari) won't honor capture="environment" when the input is
    // reached through label-click-forwarding on a display:none element inside a
    // menu that gets removed/re-created — calling .click() directly is reliable.
    const galleryInput = document.createElement('input');
    galleryInput.type = 'file';
    galleryInput.accept = 'image/*,.pdf';
    galleryInput.style.cssText = 'position:fixed;top:-9999px;left:-9999px;';

    const cameraInput = document.createElement('input');
    cameraInput.type = 'file';
    cameraInput.accept = 'image/*';
    cameraInput.capture = 'environment';
    cameraInput.style.cssText = 'position:fixed;top:-9999px;left:-9999px;';

    document.body.appendChild(galleryInput);
    document.body.appendChild(cameraInput);

    const cleanupInputs = () => { galleryInput.remove(); cameraInput.remove(); };
    const handlePick = (input) => {
        input.onchange = () => {
            const file = input.files && input.files[0];
            cleanupInputs();
            if (file) lcUploadFile(contractId, file);
        };
    };
    handlePick(galleryInput);
    handlePick(cameraInput);

    const menu = document.createElement('div');
    menu.id = 'lcAddFileDropdown';
    menu.style.cssText = 'position:fixed;z-index:9999;background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,0.15);overflow:hidden;min-width:170px;';
    menu.innerHTML = `
        <button type="button" data-pick="gallery" style="display:flex;align-items:center;gap:10px;padding:11px 16px;width:100%;border:0;background:none;cursor:pointer;font:500 13px 'IBM Plex Sans',sans-serif;color:#111827;text-align:left;" onmouseover="this.style.background='#f3f4f6'" onmouseout="this.style.background=''">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            Upload from gallery
        </button>
        <button type="button" data-pick="camera" style="display:flex;align-items:center;gap:10px;padding:11px 16px;width:100%;border:0;background:none;cursor:pointer;font:500 13px 'IBM Plex Sans',sans-serif;color:#111827;border-top:1px solid #f3f4f6;text-align:left;" onmouseover="this.style.background='#f3f4f6'" onmouseout="this.style.background=''">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
            Take a photo
        </button>`;
    menu.querySelector('[data-pick="gallery"]').onclick = () => { menu.remove(); galleryInput.click(); };
    menu.querySelector('[data-pick="camera"]').onclick = () => { menu.remove(); cameraInput.click(); };

    document.body.appendChild(menu);
    const r = (btn || event.target).getBoundingClientRect();
    menu.style.top = (r.bottom + 6) + 'px';
    menu.style.left = r.left + 'px';
    const dismiss = e => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('click', dismiss, true); cleanupInputs(); } };
    setTimeout(() => document.addEventListener('click', dismiss, true), 0);
};

window.lcViewFiles = function(contractId) {
    const c = expLaborContracts.find(x => x.id === contractId);
    if (!c) { showExpNotif('Contract not found.', 'error'); return; }
    const files = (Array.isArray(c.capHistory) ? c.capHistory : []).filter(h => h.fileUrl);
    const isImg = url => /\.(jpg|jpeg|png|gif|webp)(\?|$)/i.test(url);
    const existing = document.getElementById('lcFilesOverlay');
    if (existing) existing.remove();

    // Empty state explains what belongs here and offers the upload directly,
    // instead of the old bare "No files uploaded yet." line.
    const itemsHtml = !files.length
        ? `<div class="lcm-empty">
               <div class="lcm-empty-icon">
                 <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
               </div>
               <div class="lcm-empty-title">No files yet</div>
               <div class="lcm-empty-sub">Attach receipts, permits, or the signed agreement to keep this contract's paperwork in one place.</div>
               <button type="button" class="lcm-btn primary" data-files-upload style="margin-top:18px;">
                 <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>Upload file
               </button>
             </div>`
        : files.map((h, i) => {
            const url = h.fileUrl;
            const name = h.fileName || ('File ' + (i + 1));
            const img = isImg(url);
            return `<div style="display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid #F0F0F0;">
                ${ img
                    ? `<a href="${_mvpEsc(url)}" target="_blank" rel="noopener" style="flex:none;line-height:0;">
                         <img src="${_mvpEsc(url)}" alt="${_mvpEsc(name)}" style="width:56px;height:56px;object-fit:cover;border-radius:10px;border:1px solid #E5E5E5;">
                       </a>`
                    : `<a href="${_mvpEsc(url)}" target="_blank" rel="noopener" style="flex:none;width:56px;height:56px;border-radius:10px;border:1px solid #E5E5E5;background:#FAFBFA;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;color:#6C6C70;">PDF</a>`
                }
                <div style="flex:1;min-width:0;">
                    <div style="font-size:13px;font-weight:600;color:#1C1C1E;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${_mvpEsc(name)}</div>
                    <div style="font-size:11.5px;font-weight:400;color:#A1A1A6;margin-top:3px;">${h.at ? new Date(h.at).toLocaleDateString('en-PH',{month:'short',day:'numeric',year:'numeric'}) : ''}</div>
                </div>
                <a href="${_mvpEsc(url)}" target="_blank" rel="noopener" class="lc-led-rcpt" style="text-decoration:none;">Open</a>
            </div>`;
        }).join('');

    const ov = document.createElement('div');
    ov.id = 'lcFilesOverlay';
    ov.className = 'lcm-ov';
    ov.onclick = e => { if (e.target === ov) ov.remove(); };
    ov.innerHTML = `
        <div class="lcm-card" style="max-width:480px;">
            <div class="lcm-head">
                <div>
                    <h3 class="lcm-title">Files</h3>
                    <div class="lcm-sub">${_mvpEsc(c.workerName || 'Contract')} · ${_mvpEsc(c.scope || 'job')}</div>
                </div>
                <button type="button" class="lcm-x" data-files-close aria-label="Close">&times;</button>
            </div>
            <div class="lcm-body"${files.length ? '' : ' style="padding:0;"'}>${itemsHtml}</div>
            <div class="lcm-foot">
                <button type="button" class="lcm-btn primary" data-files-close>Close</button>
            </div>
        </div>`;
    document.body.appendChild(ov);

    ov.querySelectorAll('[data-files-close]').forEach(b => b.addEventListener('click', () => ov.remove()));
    // Empty-state upload reuses the existing Add file picker. The rect must be
    // read BEFORE the overlay is removed — lcAddFile positions its menu from
    // getBoundingClientRect(), and a detached node reports all zeros, which
    // would pin the picker to the top-left corner. Pass a stand-in holding the
    // captured rect (that method is all lcAddFile uses of the anchor).
    const up = ov.querySelector('[data-files-upload]');
    if (up) up.addEventListener('click', e => {
        const rect = e.currentTarget.getBoundingClientRect();
        ov.remove();
        window.lcAddFile(contractId, { getBoundingClientRect: () => rect });
    });
};

window.lcOpenNew            = lcOpenNew;
// Lumpsum works editor (migration 0062) — the modal's inline handlers call these.
window.lcWorksRow           = lcWorksRow;
window.lcApplyShapeMode     = lcApplyShapeMode;
window.lcOpenMerge          = lcOpenMerge;
window.lcMergeToLumpsum     = lcMergeToLumpsum;
window.lcOpenEdit           = lcOpenEdit;
window.lcOpenRaiseCap       = lcOpenRaiseCap;
window.lcOpenAgrTemplate    = lcOpenAgrTemplate;
// pm-admin.js reads the SAME two templates (admin.html loads expenses-module.js
// first, so this is defined by the time PM runs). One source of truth: an
// Out Source agreement printed from Project Management and from Project Control
// must be the same document.
window.lcLoadAgrTemplate    = lcLoadAgrTemplate;
window.lcSaveAgrTemplate    = lcSaveAgrTemplate;
window.lcOpenAgreement      = lcOpenAgreement;
// The React portal asks which jobs one agreement will cover, so its header
// button can state an honest count and total instead of guessing from the
// card (the two differ for nameless contracts, which never group together).
window.lcWorkerContracts    = lcWorkerContracts;
window.lcViewAgreementCurrent = lcViewAgreementCurrent;
window.lcDelete            = lcDelete;
window.handleSaveLaborContract = handleSaveLaborContract;
window.lcUpdateRemainingHint = lcUpdateRemainingHint;