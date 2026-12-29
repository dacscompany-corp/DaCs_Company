/* ══════════════════════════════════════════════════════════
   Project Management — Admin Module
   Handles: Weekly Summary, Procurement List, Revolving Fund, Payment
══════════════════════════════════════════════════════════ */

'use strict';

// ── State ────────────────────────────────────────────────
let _pmCurrentView    = null;
let _pmProjects       = [];   // { id, clientName, projectName, ... }
let _pmActiveProject  = null;
let _pmWeeklyEntries  = [];
let _pmProcItems      = [];
let _pmMilestones     = [];
let _pmReports        = [];
let _pmFundRequests   = [];       // weekly fund-to-collect-from-partner entries
let _pmFundBills      = [];       // weeklyBills, for the per-week fund-vs-spent compare
let _pmPayRequests    = [];
let _pmCompanyBuyItemData = null;
let _pmCompanyReceiptFile = null;
let _pmTermsPdfFile   = null;     // newly-picked Terms & Conditions PDF (pending upload)
let _pmTermsPdfUrl    = '';       // existing Terms PDF url when editing (kept if not replaced)
let _pmTermsPdfName   = '';       // existing Terms PDF display name when editing
let _pmProcFilter     = 'all';   // materials status filter: all | pending | bought
let _pmOvBills        = [];       // weekly bills for the active project (overview date filter)
let _pmOvReqs         = [];       // payment requests for the active project (overview date filter)
let _pmOvShare        = null;     // sharing split + recorded reserve for the active project (owner-role only)
let _pmOvContractVal  = 0;        // contract value (range-independent) for the KPI refresh
let _pmOvProgressVal  = 0;        // milestone progress % (range-independent) for the KPI refresh
// ── This-week inline bill builder ──
let _pmWeekBills      = [];       // all weeklyBills docs for the active project
let _pmWeekEntries    = [];       // current draft line entries {id,type,details,amount}
let _pmWeekDate       = null;     // selected Friday (YYYY-MM-DD)
let _pmWeekEditingId  = null;     // doc id when the selected week already has a saved bill
let _pmWeekCat        = 'labor';  // active category tab: 'labor' | 'materials' | 'both' | 'overhead'
// The daily-expense entry types. Anything unrecognised falls back to 'labor',
// which is how every one of these checks behaved before 'overhead' was added.
const PM_ENTRY_TYPES = ['labor', 'materials', 'both', 'overhead'];
function _pmEntryType(v) { return PM_ENTRY_TYPES.indexOf(v) >= 0 ? v : 'labor'; }
let _pmWeekStagedReceipts = [];  // [{ file, dataUrl, url }] staged in the add-row, attached to the next line
let _pmWeekEditEntryId   = null;  // id of the entry currently loaded into the add-row for editing
let _pmWeekViewFilter    = 'all'; // kind shown on an open past bill: 'all' or one of PM_ENTRY_TYPES
let _pmWeekViewDay       = null;  // null = editable builder; a bill id = read-only past view

// ── Init ────────────────────────────────────────────────
window.initPMModule = async function(view) {
    _pmCurrentView = view;
    // The Projects grid reads the projects itself (fresh every time), so it
    // must not wait for this identical read first: that was a whole extra
    // round trip on every first open (11 Dec 2026).
    if (view !== 'pmProjects') await _pmLoadProjects();
    if (!_pmActiveProject) {
        const savedId = localStorage.getItem('pm_selected_project');
        if (savedId) {
            const found = _pmProjects.find(p => p.id === savedId);
            if (found) _pmActiveProject = found;
        }
    }
    _pmRenderCurrentView();
};

async function _pmLoadProjects() {
    if (_pmProjects.length) return; // already loaded
    if (typeof db === 'undefined') return;
    try {
        const snap = await db.collection('constructionProjects').orderBy('clientName').get();
        _pmProjects = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch(e) {
        console.warn('PM: load projects', e.message);
    }
}

function _pmRenderCurrentView() {
    switch(_pmCurrentView) {
        case 'pmProjects':   _pmLoadProjectsList(); break;
        case 'pmWorkspace':  _pmInitWorkspace();    break;
    }
}

// ── Workspace init ────────────────────────────────────
function _pmInitWorkspace() {
    if (!_pmActiveProject) { switchView('pmProjects'); return; }
    const p = _pmActiveProject;
    _pmSet('ws-client-name', p.clientName || '—');
    _pmSet('ws-project-name', p.projectName || '');
    // Job-site address. The projects list shows it on each card; the workspace
    // dropped it, so once you were inside a project nothing said where it is.
    // Hidden entirely when the project has no address on record.
    const locEl = document.getElementById('ws-project-loc');
    if (locEl) {
        const addr = (p.address || '').trim();
        locEl.style.display = addr ? '' : 'none';
        locEl.title = addr;                       // full text when the line is ellipsised
        locEl.innerHTML = '<i data-lucide="map-pin"></i><span></span>';
        locEl.querySelector('span').textContent = addr;
    }
    const statusBadge = { pending_agreement:'pm-badge-pending', ready:'pm-badge-client', active:'pm-badge-paid', 'on-hold':'pm-badge-partial', completed:'pm-badge-client', terminated:'pm-badge-terminated' };
    const statusLabel = { pending_agreement:'Pending Agreement', ready:'Ready to Start', active:'Active', 'on-hold':'On Hold', completed:'Completed', terminated:'Terminated' };
    const el = document.getElementById('ws-status-badge');
    const branch = CompanyBranch.is(p);
    if (el) el.innerHTML = (branch ? _pmBranchTag() : '') + `<span class="pm-badge ${statusBadge[p.status]||'pm-badge-paid'}">${statusLabel[p.status]||'Active'}</span>`;
    // Our own branch: hides every [data-pm-client-only] part of the workspace (the Money tab, "By client").
    document.getElementById('pmWorkspaceView').classList.toggle('is-branch', branch);
    // Reflect this project's nightly-notification state on the bell toggle.
    if (window.pmPushRefreshBell) pmPushRefreshBell(p.id, p.clientName || p.projectName || 'this project');
    // Load the active tab's data
    const openTab = (document.querySelector('.pm-ws-panel.active') || { id: '' }).id.replace('ws-panel-', '');
    if (_pmWsTabFor(openTab, p) !== openTab) _pmWsShowTab(_pmWsTabFor(openTab, p));
    const activePanel = document.querySelector('.pm-ws-panel.active');
    if (activePanel) _pmLoadWsPanel(activePanel.id);
    if (window.lucide) lucide.createIcons();
}

// A branch has no Money tab: every way in (an old link, the project switcher, a page
// left open on it) lands on Overview instead.
function _pmWsTabFor(tab, p) { return tab === 'money' && CompanyBranch.is(p) ? 'overview' : tab; }

// Mark one tab as the open one: the computer's tabs, the phone's bottom bar and the panel.
function _pmWsShowTab(tab) {
    document.querySelectorAll('.pm-ws-tab, .pm-mnav-item').forEach(t =>
        t.classList.toggle('active', t.id === 'pm-ws-tab-' + tab || t.id === 'pm-mnav-' + tab));
    document.querySelectorAll('.pm-ws-panel').forEach(pn =>
        pn.classList.toggle('active', pn.id === 'ws-panel-' + tab));
}

window.pmWsTab = function(tab, btn) {
    if (!_pmWeekLeaveOk()) return;
    tab = _pmWsTabFor(tab, _pmActiveProject);
    // Sync the active highlight on BOTH the desktop top tabs and the mobile bottom nav.
    document.querySelectorAll('.pm-ws-tab, .pm-mnav-item').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.pm-ws-panel').forEach(p => p.classList.remove('active'));
    const top = document.getElementById('pm-ws-tab-' + tab);
    const mnav = document.getElementById('pm-mnav-' + tab);
    if (top) top.classList.add('active');
    if (mnav) mnav.classList.add('active');
    const panel = document.getElementById('ws-panel-' + tab);
    if (panel) { panel.classList.add('active'); _pmLoadWsPanel(panel.id); }
    // On mobile, jump back to the top of the panel when switching tabs.
    if (window.innerWidth <= 700) window.scrollTo({ top: 0, behavior: 'auto' });
};

// The redesigned workspace groups the six functional areas under five tabs.
function _pmLoadWsPanel(panelId) {
    switch(panelId) {
        case 'ws-panel-overview':  _pmLoadOverview();                    break;
        case 'ws-panel-week':      _pmLoadWeekBuilder();
                                   if (window.expenseInboxRenderPM && _pmActiveProject) expenseInboxRenderPM(_pmActiveProject.id, _pmActiveProject.name || '');
                                   break;
        case 'ws-panel-contracts': _pmLoadContractsTab();                 break;
        case 'ws-panel-materials': _pmLoadProcItems();                    break;
        case 'ws-panel-progress':  _pmLoadMilestones(); _pmLoadReports(); break;
        case 'ws-panel-money':     _pmLoadPayments();   _pmLoadRevolving(); break;
    }
}


// ══════════════════════════════════════════════════════════
// 0a. OVERVIEW — per-project dashboard (default workspace tab)
//   Lively redesign (from the PM Workspace design): gradient hero
//   with a progress ring, 5 KPI tiles, a CSS bar chart + donut,
//   and pill-badged milestone / payment-request lists. Rendered
//   as one self-contained HTML string into #pm-ov-root.
// ══════════════════════════════════════════════════════════

const _PM_OV_PILLS = {
    green:   { bg: '#eaf4ef', color: '#0f6342', border: '#c6e6d5', dot: '#157a52' },
    yellow:  { bg: '#fbf3e2', color: '#8a6310', border: '#f0e2c5', dot: '#c79024' },
    red:     { bg: '#f8ecea', color: '#8f352c', border: '#f0cdc8', dot: '#b4453a' },
    neutral: { bg: '#f3f2ef', color: '#6f6e69', border: '#e2e1dc', dot: '#b3b1a8' },
};
function _pmOvPill(tone, label) {
    const p = _PM_OV_PILLS[tone] || _PM_OV_PILLS.neutral;
    return `<span style="display:inline-flex;align-items:center;gap:6px;font:700 10px 'IBM Plex Sans';padding:4px 11px;border-radius:99px;background:${p.bg};color:${p.color};border:1px solid ${p.border};"><span style="width:6px;height:6px;border-radius:50%;background:${p.dot};"></span>${label}</span>`;
}
// Compact peso (₱1.2M / ₱94k / ₱500) for chart labels & subtitles.
function _pmOvShort(n) {
    n = Number(n) || 0; const sign = n < 0 ? '-' : ''; n = Math.abs(n);
    if (n >= 1000000) return sign + '₱' + (n / 1000000).toFixed(n % 1000000 ? 1 : 0) + 'M';
    if (n >= 1000)    return sign + '₱' + Math.round(n / 1000) + 'k';
    return sign + '₱' + Math.round(n);
}
async function _pmLoadOverview() {
    if (!_pmActiveProject) { switchView('pmProjects'); return; }
    const root = document.getElementById('pm-ov-root');
    if (!root || typeof db === 'undefined') return;
    const pid = _pmActiveProject.id;
    const branch = CompanyBranch.is(_pmActiveProject);   // no payments, no sharing: not even read
    try {
        const base = db.collection('constructionProjects').doc(pid);
        const [msSnap, billsSnap, paySnap, share] = await Promise.all([
            base.collection('milestones').get(),
            base.collection('weeklyBills').get(),
            branch ? Promise.resolve({ docs: [] }) : db.collection('paymentRequests').where('constructionProjectId', '==', pid).get(),
            _pmCanSeeShare() && !branch ? _pmLoadShareFor(pid) : Promise.resolve(null),
        ]);
        const ms    = msSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        const bills = billsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        const reqs  = paySnap.docs.map(d => ({ id: d.id, ...d.data() }));
        _pmOvBills = bills;
        _pmOvReqs  = reqs;
        _pmOvShare = share;
        _pmOvContractVal = branch ? 0 : Number(_pmActiveProject.budget) || 0;
        _pmOvProgressVal = _pmOvProgress(ms);
        root.innerHTML = _pmOvHtml(_pmActiveProject, ms, bills, reqs);
    } catch(e) {
        console.warn('PM: overview load failed', e.message);
        root.innerHTML = `<div class="pm-empty-row" style="color:#9b9a94;padding:40px 0;text-align:center;">Could not load overview: ${_esc(e.message)}</div>`;
    }
    if (window.lucide) lucide.createIcons();
}

// Progress % — weighted by completed milestone `percentage`, else completed/total.
function _pmOvProgress(ms) {
    if (!ms.length) return 0;
    const hasPct = ms.some(x => x.percentage != null && x.percentage !== '' && !isNaN(x.percentage));
    let pct;
    if (hasPct) pct = ms.filter(x => x.status === 'completed').reduce((s, x) => s + (Number(x.percentage) || 0), 0);
    else        pct = Math.round(ms.filter(x => x.status === 'completed').length / ms.length * 100);
    return Math.max(0, Math.min(100, Math.round(pct)));
}
function _pmOvOutstanding(reqs) {
    return window.PMShare.outstanding(reqs);
}
function _pmOvPaid(reqs) {
    return window.PMShare.paid(reqs);
}

// ── Profit sharing (spec 2026-10-18) ─────────────────────────────────
// Owner-role accounts only. Staff never receive these figures: the cards
// are not rendered for them at all (CLAUDE.md staff rule; spec §6.2).
function _pmCanSeeShare() { return window.currentUserRole === 'owner'; }

// The split + recorded reserve for ONE project. Never throws: a failed read
// comes back as { error } so the cards say "Unavailable", never ₱0.
async function _pmLoadShareFor(projectId) {
    try {
        const [read, reserves] = await Promise.all([
            window.PMShare.load([projectId]),
            window.WF.reserveFor([projectId]),
        ]);
        const row = (read.projects || []).find(x => x.project_id === projectId);
        if (!row) return { error: 'PROJECT_UNMAPPED' };
        return { partnerPct: Number(row.partner_pct), isDefault: !!row.is_default, version: row.version,
                 canEdit: !!read.can_edit, reserveRow: reserves[projectId] || null,
                 history: (read.history || []).filter(h => h.project_id === projectId),
                 items: (read.items || []).filter(i => i.project_id === projectId) };
    } catch (e) {
        console.warn('PM: sharing read failed', e.message);
        return { error: e.message || 'failed' };
    }
}

// Lifetime sharing figures for one project, from the shared calculation.
function _pmShareModel(p, bills, reqs, share) {
    if (!share || share.error) return null;
    return window.PMShare.project({
        id: p.id, name: p.projectName, clientName: p.clientName, partnerEmail: p.partnerEmail,
        status: p.status, terminatedAt: p.terminatedAt, bills, reqs,
        reserveRow: share.reserveRow, partnerPct: share.partnerPct,
        items: share.items || [],
    });
}

// Display text for the reserve + sharing cards (screen and print share it).
function _pmShareTexts(m, share) {
    if (!m) {
        const why = _esc(share && share.error ? window.PMShare.errorText(share.error) : 'Could not load sharing data');
        return { unavailable: true, reserveValue: 'Unavailable', reserveSub: why, balanceLabel: 'Sharing balance',
                 balanceValue: 'Unavailable', balanceColor: '#8f352c', splitLine: why, caption: '', floorNote: '', itemsNote: '' };
    }
    const P = window.PMShare;
    const kind = m.reserve.kind;
    const reserveSub = (kind === 'recorded' ? 'Recorded at closeout'
                     : kind === 'provisional' ? 'Provisional · Not counted yet'
                     : 'Estimate · 5% of remaining cash')
                     + (m.reserve.changedSinceCloseout ? ' · Collections/costs changed since closeout' : '');
    const shortfall = m.balanceCents < 0;
    return {
        unavailable: false,
        reserveValue: P.pesos(m.reserve.cents),
        reserveSub,
        balanceLabel: shortfall ? 'Loss to split' : 'Sharing balance',
        balanceValue: P.pesos(m.balanceCents),
        balanceColor: shortfall ? '#8f352c' : '#0f6342',
        splitLine: 'You ' + P.pesos(m.ownerAfterCents) + ' (' + P.fmtPct(m.ownerPct) + '%'
                 + (m.ownerItemsCents ? ', after ' + P.pesos(m.ownerItemsCents) + ' items' : '') + ') · Partner '
                 + P.pesos(m.partnerAfterCents) + ' (' + P.fmtPct(m.partnerPct) + '%'
                 + (m.partnerItemsCents ? ', after ' + P.pesos(m.partnerItemsCents) + ' items' : '') + ')',
        itemsNote: m.flags.includes('items_exceed_share') ? 'Items exceed share' : '',
        caption: 'Internal allocation — not a payout.',
        floorNote: m.reserve.floored ? 'Retention is floored at ₱0 when costs exceed collections.' : '',
    };
}

function _pmOvHtml(p, ms, bills, reqs) {
    // Our own branch (js/company-branch.js): one figure, Total cost so far, with the cost
    // breakdown, the cost trend and the recent days. No budget, payment, reserve or sharing part.
    const branch = CompanyBranch.is(p);
    const dayCost = b => window.PMShare.directCost([b]);
    // ── metrics ──
    const progress    = _pmOvProgress(ms);
    const paid        = _pmOvPaid(reqs);

    // Payment-status donut uses the contract basis: Outstanding = Project Budget
    // (contract value) − Total cash receipt. Clamp at 0 so an over-collection
    // doesn't render a negative slice.
    const donutContract    = Number(_pmActiveProject?.budget) || 0;
    const donutOutstanding = Math.max(0, donutContract - paid);
    const donutTotal       = donutContract > 0 ? donutContract : paid;
    const donutPaidPct     = donutTotal > 0 ? Math.round(paid / donutTotal * 100) : 0;

    // Direct cost = cumulative labor + materials across all weekly bills
    // (the grand total before the management fee). Falls back to
    // grandTotal − managementFee for older bills missing the split.
    // Treat 0 as "missing" too: a `default 0` column or the legacy weekly-entry
    // modal can leave directCostTotal at 0 on bills that really have labor/materials.
    const directCost = window.PMShare.directCost(bills);
    const feeTotal = bills.reduce((s, b) => s + (b.managementFee || 0), 0);

    // Direct-cost breakdown. The stored `materials` field is client-facing and
    // already includes any 'Materials & Labor' (supply & install) amount, so the
    // pure materials figure subtracts the separately-tracked `combined` bucket.
    const bd = _pmOvBreakdown(bills);

    // Remaining cash receipt = what the client has paid minus the TOTAL PROJECT
    // COST. directCost already includes overhead, so it equals the total spend —
    // i.e. this is paid − Total. Positive = cash buffer; negative = costs have
    // outrun collections (real exposure).
    const netCash  = paid - directCost;
    const netColor = netCash >= 0 ? '#0f6342' : '#8f352c';
    const netSub   = netCash >= 0 ? 'paid over direct cost' : 'over by ' + _pmOvShort(-netCash);

    const initial = (p.clientName || p.projectName || '?').trim().charAt(0).toUpperCase() || '?';
    const subBits = [p.projectName, (p.budget ? _pmOvShort(p.budget) + ' contract' : '')].filter(Boolean);

    // ── charts: weekly billing trend (bars) + payment-status donut ──
    const weeks = bills.filter(b => b.weekEndingDate)
        .sort((a, b) => a.weekEndingDate.localeCompare(b.weekEndingDate))
        .slice(-8);
    const barAmt = w => branch ? dayCost(w) : (w.grandTotal || 0);   // a branch: the cost, never a fee
    const maxAmt = Math.max(1, ...weeks.map(barAmt));
    const bars = weeks.length
        ? weeks.map(w => {
            const amt = barAmt(w);
            const h = Math.max(6, Math.round(amt / maxAmt * 118));
            return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:7px;height:100%;justify-content:flex-end;">
              <span class="num" style="font:600 9.5px 'IBM Plex Sans';color:#9b9a94;">${_pmOvShort(amt)}</span>
              <div title="${_fmt(amt)}" style="width:100%;max-width:30px;height:${h}px;border-radius:6px 6px 0 0;background:#157a52;"></div>
              <span style="font:500 10px 'IBM Plex Sans';color:#9b9a94;">${_esc(_pmShortDate(w.weekEndingDate))}</span>
            </div>`;
          }).join('')
        : `<div style="flex:1;text-align:center;align-self:center;font:400 12px 'IBM Plex Sans';color:#a8a79f;">${branch ? 'No costs yet.' : 'No weekly bills yet.'}</div>`;

    const donutBg = donutTotal > 0
        ? `conic-gradient(#157a52 0% ${donutPaidPct}%, #b4453a ${donutPaidPct}% 100%)`
        : '#eeede9';
    const charts = `
    <div class="pm-ov-charts" style="display:flex;gap:16px;flex-wrap:wrap;align-items:stretch;margin-bottom:16px;">
      <div style="flex:1.6;min-width:360px;border:1px solid #e7e6e2;border-radius:16px;background:#fff;padding:18px 20px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:2px;">
          <div style="font:600 14px 'IBM Plex Sans';">Weekly billing trend</div>
          <span style="font:400 11.5px 'IBM Plex Sans';color:#9b9a94;">Grand total per week</span>
        </div>
        <div style="font:400 11.5px 'IBM Plex Sans';color:#9b9a94;margin-bottom:18px;">Last ${weeks.length} billing period${weeks.length === 1 ? '' : 's'}</div>
        <div style="display:flex;align-items:flex-end;gap:10px;height:140px;padding-bottom:2px;">${bars}</div>
      </div>
      <div style="flex:1;min-width:260px;border:1px solid #e7e6e2;border-radius:16px;background:#fff;padding:18px 20px;">
        <div style="font:600 14px 'IBM Plex Sans';margin-bottom:2px;">Payment status</div>
        <div style="font:400 11.5px 'IBM Plex Sans';color:#9b9a94;margin-bottom:14px;">Paid vs outstanding</div>
        <div style="display:flex;align-items:center;gap:18px;">
          <div style="position:relative;width:118px;height:118px;flex:none;">
            <div style="position:absolute;inset:0;border-radius:50%;background:${donutBg};"></div>
            <div style="position:absolute;inset:17px;border-radius:50%;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;">
              <span class="num" style="font:700 19px 'IBM Plex Sans';color:#0f6342;">${donutPaidPct}%</span>
              <span style="font:500 9px 'IBM Plex Sans';color:#9b9a94;text-transform:uppercase;letter-spacing:.04em;">paid</span>
            </div>
          </div>
          <div style="flex:1;">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:11px;">
              <span style="width:11px;height:11px;border-radius:3px;background:#157a52;flex:none;"></span>
              <div style="flex:1;"><div style="font:500 11.5px 'IBM Plex Sans';color:#3a3a36;">Paid</div><div class="num" style="font:700 13px 'IBM Plex Sans';color:#1c1c1a;">${_fmt(paid)}</div></div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span style="width:11px;height:11px;border-radius:3px;background:#b4453a;flex:none;"></span>
              <div style="flex:1;"><div style="font:500 11.5px 'IBM Plex Sans';color:#3a3a36;">Outstanding</div><div class="num" style="font:700 13px 'IBM Plex Sans';color:#1c1c1a;">${_fmt(donutOutstanding)}</div></div>
            </div>
          </div>
        </div>
      </div>
    </div>`;

    // ── milestones + recent requests ──
    const msTone = { completed: 'green', 'in-progress': 'yellow', pending: 'neutral' };
    const msLabel = { completed: 'Done', 'in-progress': 'In progress', pending: 'Pending' };
    const msRows = ms.length
        ? ms.slice().sort((a, b) => (a.order || 0) - (b.order || 0)).slice(0, 5).map(m => `
          <div style="display:flex;align-items:center;gap:12px;padding:13px 20px;border-bottom:1px solid #f3f2ef;">
            <div style="flex:1;min-width:0;">
              <div style="font:600 12.5px 'IBM Plex Sans';color:#1c1c1a;">${_esc(m.name || 'Milestone')}</div>
              <div style="font:400 11px 'IBM Plex Sans';color:#9b9a94;margin-top:1px;">${(m.percentage != null && m.percentage !== '') ? _esc(m.percentage) + '% weight' : '—'}</div>
            </div>
            ${_pmOvPill(msTone[m.status] || 'neutral', msLabel[m.status] || _esc(m.status || '—'))}
          </div>`).join('')
        : '<div style="padding:24px 20px;text-align:center;font:400 12px \'IBM Plex Sans\';color:#a8a79f;">No milestones yet.</div>';

    const reqTone = { paid: 'green', verified: 'green', partial: 'red', unpaid: 'yellow', submitted: 'yellow', rejected: 'red' };
    const reqLabel = { paid: 'Paid', verified: 'Paid', partial: 'Partial', unpaid: 'Unpaid', submitted: 'Pending', rejected: 'Rejected' };
    const reqSorted = reqs.slice().sort((a, b) => (b.weekEndingDate || '').localeCompare(a.weekEndingDate || '')).slice(0, 5);
    const reqRows = reqSorted.length
        ? reqSorted.map(r => `
          <div style="display:flex;align-items:center;gap:12px;padding:13px 20px;border-bottom:1px solid #f3f2ef;">
            <div style="flex:1;min-width:0;">
              <div style="font:600 12.5px 'IBM Plex Sans';color:#1c1c1a;">Week of ${_esc(r.weekEndingDate ? _pmShortDate(r.weekEndingDate) : '—')}</div>
              <div class="num" style="font:400 11px 'IBM Plex Sans';color:#9b9a94;margin-top:1px;">${_fmt(r.totalAmount || ((r.amount || 0) + (r.carryover || 0)))}</div>
            </div>
            ${_pmOvPill(reqTone[r.status] || 'neutral', reqLabel[r.status] || _esc(r.status || '—'))}
          </div>`).join('')
        : '<div style="padding:24px 20px;text-align:center;font:400 12px \'IBM Plex Sans\';color:#a8a79f;">No payment requests yet.</div>';

    const vall = (tab, tabBtnId) => `<button onclick="pmWsTab('${tab}', document.getElementById('${tabBtnId}'))" class="pm-ov-vall" style="background:#fff;border:1px solid #e2e1dc;border-radius:8px;padding:6px 12px;font:600 11.5px 'IBM Plex Sans';color:#5b5a55;cursor:pointer;">View all</button>`;
    // A branch's second list: its last five days of costs.
    const dayRows = bills.filter(b => b.weekEndingDate)
        .sort((a, b) => b.weekEndingDate.localeCompare(a.weekEndingDate)).slice(0, 5).map(b => `
          <div style="display:flex;align-items:center;gap:12px;padding:13px 20px;border-bottom:1px solid #f3f2ef;">
            <div style="flex:1;min-width:0;font:600 12.5px 'IBM Plex Sans';color:#1c1c1a;">${_esc(_pmOvWeekLabel(b.weekEndingDate))}</div>
            <div class="num" style="font:700 12.5px 'IBM Plex Sans';color:#1c1c1a;">${_fmt(dayCost(b))}</div>
          </div>`).join('')
        || '<div style="padding:24px 20px;text-align:center;font:400 12px \'IBM Plex Sans\';color:#a8a79f;">No costs yet.</div>';
    const lists = `
    <div class="pm-ov-lists" style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start;">
      <div style="flex:1;min-width:320px;border:1px solid #e7e6e2;border-radius:16px;background:#fff;overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:17px 20px 13px;">
          <div style="font:600 14px 'IBM Plex Sans';">Milestones</div>${vall('progress', 'pm-ws-tab-progress')}
        </div>
        <div style="border-top:1px solid #f0efec;">${msRows}</div>
      </div>
      <div style="flex:1;min-width:320px;border:1px solid #e7e6e2;border-radius:16px;background:#fff;overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:17px 20px 13px;">
          <div style="font:600 14px 'IBM Plex Sans';">${branch ? 'Recent days' : 'Recent payment requests'}</div>${branch ? vall('week', 'pm-ws-tab-week') : vall('money', 'pm-ws-tab-money')}
        </div>
        <div style="border-top:1px solid #f0efec;">${branch ? dayRows : reqRows}</div>
      </div>
    </div>`;

    // ── direct-cost breakdown (segmented bar + legend boxes) + date filter ──
    const selStyle  = "font:600 11.5px 'IBM Plex Sans';color:#3a3a36;border:1px solid #d8ded8;border-radius:8px;padding:6px 10px;background:#fff;cursor:pointer;";
    const _ovWeeks = bills.filter(b => b.weekEndingDate)
        .slice().sort((a, b) => b.weekEndingDate.localeCompare(a.weekEndingDate));
    const _ovWeekOpts = _ovWeeks.map(b =>
        `<option value="${_esc(b.weekEndingDate)}">Week ending ${_esc(_pmOvWeekLabel(b.weekEndingDate))}</option>`).join('');
    const legendBox = (label, swatch, amtColor, bg, border, subColor, amtId, pctId, val, pct) => `
      <div class="pm-bd-box" style="flex:1;min-width:200px;display:flex;align-items:center;gap:13px;padding:14px 16px;background:${bg};border:1px solid ${border};border-radius:13px;">
        <span style="width:11px;height:11px;border-radius:3px;background:${swatch};flex:none;"></span>
        <div style="flex:1;min-width:0;">
          <div style="font:600 12.5px 'IBM Plex Sans';color:#1c1c1a;">${label}</div>
          <div style="font:400 10.5px 'IBM Plex Sans';color:${subColor};margin-top:1px;"><span id="${pctId}">${pct}</span>% of direct cost</div>
        </div>
        <div style="text-align:right;">
          <div class="num" id="${amtId}" style="font:700 16px 'IBM Plex Sans';color:${amtColor};line-height:1;white-space:nowrap;">${_fmt(val)}</div>
        </div>
      </div>`;
    const breakdown = `
    <div class="pm-bd-card" style="border:1px solid #e7e6e2;border-radius:16px;background:#fff;padding:20px 22px;margin-bottom:16px;">
      <div class="pm-bd-head" style="display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:18px;">
        <div>
          <div style="font:600 14.5px 'IBM Plex Sans';">Direct cost breakdown</div>
          <div id="pm-ov-range-note" style="font:400 11.5px 'IBM Plex Sans';color:#9b9a94;margin-top:2px;">All time · ${bills.length} week${bills.length === 1 ? '' : 's'} · management fee excluded</div>
        </div>
        <div class="pm-bd-head-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:11px;">
          <div style="display:flex;align-items:baseline;gap:7px;">
            <span class="num" id="pm-ov-direct" style="font:700 21px 'IBM Plex Sans';color:#1c1c1a;line-height:1;white-space:nowrap;">${_fmt(bd.direct)}</span>
            <span style="font:600 11px 'IBM Plex Sans';color:#9b9a94;">total</span>
          </div>
          <select id="pm-ov-range" onchange="pmOvApplyRange()" style="${selStyle}">
            <option value="all">All time</option>
            <option value="month">This month</option>
            <option value="latest">This week</option>
            <option value="last4">Last 4 weeks</option>
            ${_ovWeeks.length ? '<option disabled>──────────</option>' + _ovWeekOpts : ''}
          </select>
        </div>
      </div>

      <!-- segmented proportion bar -->
      <div style="display:flex;height:16px;gap:3px;margin-bottom:16px;">
        <div id="pm-ov-seg-labor"     style="width:${bd.laborPct}%;background:#157a52;border-radius:99px;${bd.labor    > 0 ? 'min-width:6px;' : ''}transition:width .25s ease;"></div>
        <div id="pm-ov-seg-materials" style="width:${bd.matPct}%;background:#c79024;border-radius:99px;${bd.materials > 0 ? 'min-width:6px;' : ''}transition:width .25s ease;"></div>
        <div id="pm-ov-seg-combined"  style="width:${bd.combinedPct}%;background:#8b6fc4;border-radius:99px;${bd.combined > 0 ? 'min-width:6px;' : ''}transition:width .25s ease;"></div>
      </div>

      <!-- legend stat boxes -->
      <div class="pm-bd-legend" style="display:flex;gap:13px;flex-wrap:wrap;">
        ${legendBox('Labor',             '#157a52', '#0f6342', '#f3faf6', '#d8ebe0', '#7c9d8b', 'pm-ov-labor',     'pm-ov-labor-pct',     bd.labor,     bd.laborPct)}
        ${legendBox('Materials',         '#c79024', '#8a6310', '#fdf8ec', '#f0e2c5', '#a98f5f', 'pm-ov-materials', 'pm-ov-materials-pct', bd.materials, bd.matPct)}
        ${legendBox('Out Source', '#8b6fc4', '#6b4ea8', '#f5f2fc', '#ddd5ef', '#9a86c4', 'pm-ov-combined',  'pm-ov-combined-pct',  bd.combined,  bd.combinedPct)}
      </div>
    </div>`;

    // ════════════════════════════════════════════════════════════
    // Redesigned Overview layout (desktop design · brand green)
    // 5 KPI tiles → breakdown bars + payment donut → billing trend. (The Friday
    // next-payment-due card went with the Friday payment request, 18 Nov 2026.)
    // Reuses the existing data + the #pm-ov-* IDs so pmOvApplyRange keeps working.
    // ════════════════════════════════════════════════════════════
    // Custom date-range dropdown (native <select> can't style its option list).
    const _ddChevron = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
    const _ddFixed = [['all', 'All time'], ['month', 'This month'], ['latest', 'This week'], ['last4', 'Last 4 weeks']]
        .map(([v, l], i) => `<button class="pmw-dd-opt${i === 0 ? ' active' : ''}" onclick="pmOvPickRange(this,'${v}','${l}')"><span>${l}</span><span class="pmw-dd-check">✓</span></button>`).join('');
    // Per-week rows: each calendar week (Sun–Sat) present in the bills, so a whole
    // week of the month can be viewed at once. Mode is "wk:<sunday>".
    const _ddWeekGroups = _pmOvWeekGroups().map(ws => {
        const l = _pmWeekRangeLabel(ws);
        return `<button class="pmw-dd-opt" onclick="pmOvPickRange(this,'wk:${_esc(ws)}','${_esc(l)}')"><span>${_esc(_pmWeekOfMonthLabel(ws))}</span><span class="num">${_esc(l)}</span></button>`;
    }).join('');
    const ovHeader = `
    <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:16px;">
      <div>
        <div style="font:800 23px 'IBM Plex Sans';letter-spacing:-.02em;color:#1c1c1a;">Overview</div>
        <div style="font:400 13px 'IBM Plex Sans';color:#8a8983;margin-top:3px;">${branch ? 'Company branch · costs only' : `Cost-Plus contract · ${_pmFeePct()}% management fee`}</div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;">
        <button type="button" onclick="pmOvPrintReport()" style="display:inline-flex;align-items:center;gap:7px;background:#fff;color:#3a3a36;border:1.5px solid #d8d7d0;border-radius:9px;padding:9px 14px;font:700 12.5px 'IBM Plex Sans';cursor:pointer;white-space:nowrap;" title="Print this Overview as a report">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
          Print report</button>
        <div class="pmw-dd" id="pm-ov-dd">
          <button class="pmw-dd-btn" onclick="pmOvToggleRange(event)"><span id="pm-ov-dd-label">All time</span>${_ddChevron}</button>
          <div class="pmw-dd-menu" id="pm-ov-dd-menu" style="display:none;">
            ${_ddFixed}
            ${_ddWeekGroups ? '<div class="pmw-dd-sep"></div>' + _ddWeekGroups : ''}
          </div>
          <input type="hidden" id="pm-ov-range" value="all">
        </div>
      </div>
    </div>`;

    // Contract value (confidential) lives on the construction-project doc itself.
    const contractValue = branch ? 0 : Number(p.budget) || 0;
    // Both Direct cost and Remaining cash receipt are shown as a % of the
    // Project Budget — always the SAME denominator (contractValue), so the two
    // percentages track how much of the budget has been spent vs. is still
    // outstanding to collect, and both climb together as billing progresses.
    const _kpiBudgetPct = (val) => contractValue > 0 ? Math.abs(Number(val) || 0) / contractValue * 100 : 0;
    const _kpiPctText = (val) => {
        const pct = _kpiBudgetPct(val);
        return (pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)) + '% of budget';
    };
    // Warranty reserve + sharing balance — lifetime figures from the shared
    // calculation (js/pm-sharing.js). Owner-role only: staff get neither card.
    const showShare = _pmCanSeeShare() && !branch;
    const shareTx = showShare ? _pmShareTexts(_pmShareModel(p, bills, reqs, _pmOvShare), _pmOvShare) : null;

    // ── KPI strip: design layout (gauge + icon cards) on TINTED colour cards ───
    // Circular budget gauge on the LEFT (Total Project Cost as a % of contract);
    // a 3×2 grid of colour cards on the right, each with a white icon chip and
    // either a progress bar (% of budget) or a fixed pill.
    // Total Project Cost = ALL spend counted once (labor + materials + overhead).
    // directCost already includes overhead, so it IS the total; the Direct-cost card
    // shows only the PURE labor+materials slice, so Direct + Indirect = Total exactly.
    const totalCost  = directCost;
    const pureDirect = Math.max(0, directCost - bd.overhead);
    const _heroPct  = _kpiBudgetPct(totalCost);
    const _heroTurn = Math.max(0, Math.min(_heroPct / 100, 1));
    const _ico = {
        budget:   '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0f6342" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1v22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
        direct:   '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#44525f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 20h20"/><rect x="4" y="10" width="4" height="8"/><rect x="10" y="6" width="4" height="12"/><rect x="16" y="13" width="4" height="5"/></svg>',
        indirect: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#7a5a48" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
        cash:     '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0f6342" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>',
        shield:   '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9a6c12" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
        trend:    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0f6342" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 6l-9.5 9.5-5-5L1 18"/><path d="M17 6h6v6"/></svg>',
    };
    // card shell — tinted background, white icon chip for contrast, caller footer.
    const card = (icon, label, valColor, value, valId, footer, cardBg, cardBorder) => `
      <div style="background:${cardBg};border:1px solid ${cardBorder};border-radius:16px;padding:16px 17px 15px;display:flex;flex-direction:column;">
        <div style="display:flex;align-items:center;gap:9px;margin-bottom:12px;">
          <span style="width:31px;height:31px;border-radius:9px;background:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 1px 2px rgba(0,0,0,.06);">${icon}</span>
          <span style="font:600 11.5px 'IBM Plex Sans';color:#7c7b75;">${label}</span>
        </div>
        <div class="num"${valId ? ` id="${valId}"` : ''} style="font:700 21px 'IBM Plex Sans';color:${valColor};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${value}</div>
        ${footer || ''}
      </div>`;
    const barFooter = (barId, pctId, val, color) => {
        const pct = _kpiBudgetPct(val);
        return `<div style="height:6px;background:rgba(0,0,0,.06);border-radius:99px;margin-top:12px;overflow:hidden;"><div id="${barId}" style="width:${Math.min(pct, 100)}%;height:100%;background:${color};border-radius:99px;min-width:${pct > 0 ? '4px' : '0'};"></div></div>`
             + `<div id="${pctId}" style="font:600 10.5px 'IBM Plex Sans';color:${color};margin-top:7px;">${_kpiPctText(val)}</div>`;
    };
    // On a tinted card the pill is a translucent-white chip so it still reads.
    const pillFooter = (pillId, text, color) =>
        `<div id="${pillId}" style="display:inline-flex;align-items:center;gap:5px;font:700 10.5px 'IBM Plex Sans';color:${color};background:rgba(255,255,255,.75);border-radius:999px;padding:4px 10px;margin-top:12px;align-self:flex-start;white-space:nowrap;">${text}</div>`;
    const subFooter = (text) =>
        `<div style="font:500 11px 'IBM Plex Sans';color:#9a9992;margin-top:7px;">${text}</div>`;

    const ovTiles = branch ? `
    <div style="background:#eef2f6;border:1px solid #dbe3ea;border-radius:18px;padding:22px 24px;margin-bottom:14px;">
      <div id="pm-ov-branch-label" style="font:600 13px 'IBM Plex Sans';color:#5b6b7e;">Total cost so far</div>
      <div class="num" id="pm-ov-kpi-totalcost" style="font:700 28px 'IBM Plex Sans';color:#334155;margin-top:8px;">${_fmt(totalCost)}</div>
    </div>` : `
    <style>@media (max-width:820px){.pm-ov-kpigrid{grid-template-columns:1fr!important;}.pm-ov-metricgrid{grid-template-columns:repeat(2,1fr)!important;}}@media (max-width:520px){.pm-ov-metricgrid{grid-template-columns:1fr!important;}}</style>
    <div class="pm-ov-kpigrid" style="display:grid;grid-template-columns:236px 1fr;gap:14px;align-items:stretch;margin-bottom:14px;">
      <div style="background:#eef2f6;border:1px solid #dbe3ea;border-radius:18px;padding:26px 22px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;">
        <div style="font:600 11.5px 'IBM Plex Sans';color:#5b6b7e;letter-spacing:.05em;text-transform:uppercase;">Total Project Cost</div>
        <div id="pm-ov-hero-gauge" style="width:140px;height:140px;border-radius:50%;margin:20px 0 18px;background:conic-gradient(#334155 0turn ${_heroTurn}turn,#dce3ea ${_heroTurn}turn 1turn);display:flex;align-items:center;justify-content:center;box-shadow:inset 0 1px 3px rgba(51,65,85,.12);">
          <div style="width:104px;height:104px;border-radius:50%;background:#eef2f6;display:flex;flex-direction:column;align-items:center;justify-content:center;">
            <div id="pm-ov-hero-pct" style="font:700 24px 'IBM Plex Sans';color:#334155;line-height:1;">${Math.round(_heroPct)}%</div>
            <div style="font:500 9.5px 'IBM Plex Sans';color:#8794a3;letter-spacing:.06em;margin-top:3px;">OF BUDGET</div>
          </div>
        </div>
        <div class="num" id="pm-ov-kpi-totalcost" style="font:700 25px 'IBM Plex Sans';color:#334155;white-space:nowrap;">${_fmt(totalCost)}</div>
        <div id="pm-ov-hero-sub" style="font:500 11.5px 'IBM Plex Sans';color:#8794a3;margin-top:5px;">of ${_fmt(contractValue)} budget</div>
      </div>
      <div class="pm-ov-metricgrid" style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;">
        ${card(_ico.budget, 'Project Budget', '#0f6342', contractValue > 0 ? _fmt(contractValue) : '—', 'pm-ov-kpi-contract', subFooter('Contract value'), '#eaf4ef', '#c6e6d5')}
        ${card(_ico.direct, 'Direct cost', '#44525f', _fmt(pureDirect), 'pm-ov-kpi-direct', barFooter('pm-ov-bar-direct', 'pm-ov-kpi-direct-pct', pureDirect, '#44525f'), '#eef0f3', '#d6dde4')}
        ${card(_ico.indirect, 'Indirect cost', '#7a5a48', _fmt(bd.overhead), 'pm-ov-kpi-indirect', barFooter('pm-ov-bar-indirect', 'pm-ov-kpi-indirect-pct', bd.overhead, '#7a5a48'), '#f7f1ed', '#e6d7cd')}
        ${card(_ico.cash, 'Remaining cash receipt', netColor, (netCash < 0 ? '−' : '+') + _fmt(Math.abs(netCash)), 'pm-ov-kpi-net', barFooter('pm-ov-bar-net', 'pm-ov-kpi-net-pct', netCash, netColor), '#fbf3e2', '#f0e2c5')}
        ${showShare ? card(_ico.shield, 'Warranty reserve', shareTx.unavailable ? '#8f352c' : '#9a6c12', shareTx.reserveValue, 'pm-ov-kpi-retention', subFooter(shareTx.reserveSub), '#fbf2dc', '#ecd8a6') : ''}
        ${showShare ? card(_ico.trend, shareTx.balanceLabel, shareTx.balanceColor, shareTx.balanceValue, 'pm-ov-kpi-sharing', subFooter([shareTx.splitLine, shareTx.itemsNote ? '<span style="color:#8f352c;font-weight:700;">' + shareTx.itemsNote + '</span>' : '', shareTx.caption, shareTx.floorNote].filter(Boolean).join('<br>')), '#eaf4ef', '#c6e6d5') : ''}
      </div>
    </div>`;

    // % of the project budget consumed by this category (categoryAmount / budget).
    const _budgetPctText = (val) => {
        if (contractValue <= 0) return '';
        const p = (Number(val) || 0) / contractValue * 100;
        return (p >= 10 ? p.toFixed(0) : p.toFixed(1)) + '% of budget';
    };
    // Rendered as a colored pill so the budget % stands out. `color` = the
    // category bar color; `bg`/`bd` are its soft tint + border.
    const _budgetPctLabel = (val, id, color, bg, bd) => {
        if (branch) return '';
        color = color || '#0f6342'; bg = bg || '#eaf4ef'; bd = bd || '#c6e6d5';
        return `<span id="${id}" style="display:inline-block;font:700 11px 'IBM Plex Sans';color:${color};background:${bg};border:1px solid ${bd};border-radius:999px;padding:2px 9px;margin-left:10px;white-space:nowrap;">${_budgetPctText(val)}</span>`;
    };

    // Direct-cost breakdown — one bar per category (keeps the #pm-ov-* IDs).
    // `pct` still drives the BAR width (relative to the largest category); the
    // budget % (categoryAmount / project budget) is shown next to the amount.
    // Each row is a BUTTON into the Data View, filtered to its own category
    // (`filterKey`): clicking Labor lands on the Labor entries. Keyboard-operable
    // and announced as a button, since it is a real navigation and a div with an
    // onclick is reachable by mouse only.
    const bdRow = (label, color, amtId, pctId, segId, val, pct, count, countId, pillColor, pillBg, pillBd, filterKey) => `
      <div class="pm-ov-bdrow" role="button" tabindex="0"
           title="View the ${label} entries"
           onclick="pmOvViewData('${filterKey}')"
           onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();pmOvViewData('${filterKey}');}">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
          <span style="font:600 12.5px 'IBM Plex Sans';color:#3a3a36;">${label}<span id="${countId}" style="font:500 11px 'IBM Plex Sans';color:#9b9a94;margin-left:7px;">${count} ${count === 1 ? 'entry' : 'entries'}</span></span>
          <span style="display:inline-flex;align-items:center;">
            <span class="num" id="${amtId}" style="font:700 12.5px 'IBM Plex Sans';color:#1c1c1a;">${_fmt(val)}</span>
            ${_budgetPctLabel(val, amtId + '-bpct', pillColor, pillBg, pillBd)}
          </span>
        </div>
        <div style="height:9px;background:#f0efec;border-radius:99px;overflow:hidden;">
          <div id="${segId}" style="width:${pct}%;${val > 0 ? 'min-width:6px;' : ''}height:100%;background:${color};border-radius:99px;transition:width .25s ease;"></div>
        </div>
        <span id="${pctId}" style="display:none;">${pct}</span>
      </div>`;
    const ovBreakdown = `
    <div style="flex:1.6;min-width:340px;border:1px solid #e7e6e2;border-radius:16px;background:#fff;padding:20px 22px;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
        <div style="font:600 14.5px 'IBM Plex Sans';">Cost breakdown</div>
        <div style="display:flex;align-items:center;gap:12px;">
          <span id="pm-ov-range-note" style="font:400 11px 'IBM Plex Sans';color:#9b9a94;">All time · ${_pmOvWeekGroups().length} week${_pmOvWeekGroups().length === 1 ? '' : 's'}</span>
          <button onclick="pmOvViewData()" style="display:inline-flex;align-items:center;gap:5px;font:600 11.5px 'IBM Plex Sans';color:#0f6342;background:#eaf4ef;border:1px solid #c6e6d5;border-radius:8px;padding:5px 11px;cursor:pointer;">View</button>
        </div>
      </div>
      ${bdRow('Labor', '#157a52', 'pm-ov-labor', 'pm-ov-labor-pct', 'pm-ov-seg-labor', bd.labor, bd.laborPct, bd.laborCount, 'pm-ov-labor-cnt', '#0f6342', '#eaf4ef', '#c6e6d5', 'labor')}
      ${bdRow('Materials', '#c79024', 'pm-ov-materials', 'pm-ov-materials-pct', 'pm-ov-seg-materials', bd.materials, bd.matPct, bd.matCount, 'pm-ov-materials-cnt', '#9a6c12', '#fbf2dc', '#ecd8a6', 'materials')}
      ${bdRow('Out Source', '#8b6fc4', 'pm-ov-combined', 'pm-ov-combined-pct', 'pm-ov-seg-combined', bd.combined, bd.combinedPct, bd.combinedCount, 'pm-ov-combined-cnt', '#6b4fa8', '#f1ecfa', '#ddd0f0', 'both')}
      ${bdRow('Indirect Cost', '#7a5a48', 'pm-ov-indirect', 'pm-ov-indirect-pct', 'pm-ov-seg-indirect', bd.overhead, bd.overheadPct, bd.overheadCount, 'pm-ov-indirect-cnt', '#7a5a48', '#f7f1ed', '#e6d7cd', 'overhead')}
      <div class="pm-ov-bdrow pm-ov-bdtotal" role="button" tabindex="0"
           title="View every entry"
           onclick="pmOvViewData('all')"
           onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();pmOvViewData('all');}"
           style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid #f0efec;">
        <span style="font:600 12.5px 'IBM Plex Sans';color:#3a3a36;">Total cost</span>
        <span style="display:inline-flex;align-items:baseline;">
          <span class="num" id="pm-ov-direct" style="font:800 16px 'IBM Plex Sans';color:#1c1c1a;">${_fmt(bd.direct)}</span>
          ${_budgetPctLabel(bd.direct, 'pm-ov-direct-bpct', '#ffffff', '#1c1c1a', '#1c1c1a')}
        </span>
      </div>
    </div>`;

    const ovDonutBg = donutTotal > 0 ? `conic-gradient(#157a52 0% ${donutPaidPct}%, #e6c878 ${donutPaidPct}% 100%)` : '#eeede9';
    const ovDonut = `
    <div style="flex:1;min-width:240px;border:1px solid #e7e6e2;border-radius:16px;background:#fff;padding:20px 22px;">
      <div style="font:600 14.5px 'IBM Plex Sans';margin-bottom:16px;">Payment status</div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:36px;">
        <div style="position:relative;width:150px;height:150px;flex:none;">
          <div style="position:absolute;inset:0;border-radius:50%;background:${ovDonutBg};"></div>
          <div style="position:absolute;inset:22px;border-radius:50%;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;">
            <span class="num" style="font:700 26px 'IBM Plex Sans';color:#0f6342;">${donutPaidPct}%</span>
            <span style="font:500 10px 'IBM Plex Sans';color:#9b9a94;text-transform:uppercase;letter-spacing:.04em;">paid</span>
          </div>
        </div>
        <div style="flex:1;min-width:0;">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:22px;"><span style="width:10px;height:10px;border-radius:3px;background:#157a52;flex:none;"></span><div><div style="font:500 11px 'IBM Plex Sans';color:#3a3a36;">Paid</div><div class="num" style="font:700 12.5px 'IBM Plex Sans';">${_fmt(paid)}</div></div></div>
          <div style="display:flex;align-items:center;gap:10px;"><span style="width:10px;height:10px;border-radius:3px;background:#c79024;flex:none;"></span><div><div style="font:500 11px 'IBM Plex Sans';color:#3a3a36;">Outstanding</div><div class="num" style="font:700 12.5px 'IBM Plex Sans';">${_fmt(donutOutstanding)}</div></div></div>
        </div>
      </div>
    </div>`;

    const ovTrend = `
    <div style="flex:1.6;min-width:340px;border:1px solid #e7e6e2;border-radius:16px;background:#fff;padding:20px 22px;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:18px;">
        <div style="font:600 14.5px 'IBM Plex Sans';">${branch ? 'Cost trend' : 'Billing trend'}</div>
        <span style="font:400 11px 'IBM Plex Sans';color:#9b9a94;">last ${weeks.length} ${branch ? 'day' : 'week'}${weeks.length === 1 ? '' : 's'}</span>
      </div>
      <div style="display:flex;align-items:flex-end;gap:10px;height:130px;">${bars}</div>
    </div>`;

    return ovHeader + ovTiles
        + `<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:stretch;margin-bottom:14px;">${ovBreakdown}${branch ? '' : ovDonut}</div>`
        + `<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:stretch;margin-bottom:16px;">${ovTrend}</div>`
        + lists;
}

// Sum a bill list into the direct-cost breakdown buckets. `materials` is stored
// client-inclusive of any combined (supply & install) amount, so pure materials
// = materials − combined; the combined bucket is reported on its own.
function _pmOvBreakdown(bills) {
    let labor = 0, materials = 0, combined = 0, overhead = 0;
    // Per-category ENTRY counts. Prefer the per-line `entries` array (each line is
    // one entry, typed labor/materials/both); else fall back to counting a bill as
    // one entry per category it has a nonzero amount in.
    let laborCount = 0, matCount = 0, combinedCount = 0, overheadCount = 0;
    bills.forEach(b => {
        // Overhead is a billable direct cost in its own field; bills saved before
        // it existed contribute 0 and fall back to their 'overhead' line entries.
        let ov = Number(b.overhead) || 0;
        if (!ov && Array.isArray(b.entries)) {
            ov = b.entries.filter(e => e.type === 'overhead').reduce((s, e) => s + (Number(e.amount) || 0), 0);
        }
        overhead += ov || 0;
        if (Array.isArray(b.entries) && b.entries.length) {
            overheadCount += b.entries.filter(e => e.type === 'overhead').length;
        } else if (ov > 0) { overheadCount++; }
        // Prefer the stored `combined` field; for bills saved before it existed,
        // derive it from the 'both' line entries (the stored `materials` folds it in).
        // 0 is treated as "missing" (a `default 0` column leaves old bills at 0),
        // so we still derive the supply & install portion from the 'both' entries.
        let c = Number(b.combined) || 0;
        if (!c && Array.isArray(b.entries)) {
            c = b.entries.filter(e => e.type === 'both').reduce((s, e) => s + (Number(e.amount) || 0), 0);
        }
        c = c || 0;
        const matPure = Math.max(0, (b.materials || 0) - c);
        labor     += b.labor || 0;
        combined  += c;
        materials += matPure;

        if (Array.isArray(b.entries) && b.entries.length) {
            laborCount    += b.entries.filter(e => e.type === 'labor').length;
            matCount      += b.entries.filter(e => e.type === 'materials').length;
            combinedCount += b.entries.filter(e => e.type === 'both').length;
        } else {
            // Legacy bills with no line items: count the bill once per nonzero category.
            if ((b.labor || 0) > 0) laborCount++;
            if (matPure > 0)        matCount++;
            if (c > 0)              combinedCount++;
        }
    });
    const direct = labor + materials + combined + overhead;
    const pct = v => direct > 0 ? Math.round(v / direct * 100) : 0;
    return { labor, materials, combined, overhead, overheadPct: pct(overhead), overheadCount, direct,
             laborPct: pct(labor), matPct: pct(materials), combinedPct: pct(combined),
             laborCount, matCount, combinedCount };
}

// Format a week-ending date for the breakdown filter, e.g. "Jun 26, 2026".
function _pmOvWeekLabel(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + 'T00:00:00');
    return isNaN(d) ? dateStr : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

// ── Weekly grouping for the range dropdown ───────────────────────────────
// The daily bills are grouped into calendar weeks (Sun–Sat). Each group is
// addressable by the mode "wk:<YYYY-MM-DD of that Sunday>" so a whole week can
// be viewed at once, alongside the per-day rows.
function _pmWeekStart(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d)) return dateStr;
    const day = d.getDay();                 // 0=Sun … 6=Sat
    d.setDate(d.getDate() - day);           // back to the week's Sunday
    // Serialize from LOCAL parts, NOT toISOString(): toISOString() converts to
    // UTC, and in PH (UTC+8) local midnight becomes the previous day, which
    // shifted every Sun–Sat week a day early (showing "Jun 20 – Jun 26" for the
    // Jun 21–27 week, and "3rd week of June" against the wrong dates).
    const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
}
function _pmWeekRangeLabel(sundayStr) {
    const start = new Date(sundayStr + 'T00:00:00');
    if (isNaN(start)) return sundayStr;
    const end = new Date(start); end.setDate(end.getDate() + 6);
    const o = { month: 'short', day: 'numeric' };
    const sameYear = start.getFullYear() === end.getFullYear();
    return start.toLocaleDateString('en-PH', o) + ' – ' +
        end.toLocaleDateString('en-PH', sameYear ? o : { ...o, year: 'numeric' });
}
function _pmOrdinal(n) {
    const suffix = (n % 10 === 1 && n !== 11) ? 'st'
        : (n % 10 === 2 && n !== 12) ? 'nd'
        : (n % 10 === 3 && n !== 13) ? 'rd' : 'th';
    return n + suffix;
}
// "1st Week" — which week OF THE PROJECT this Sun–Sat week is, counting from the
// week the project's start date falls in (so the first billed week reads "1st Week"
// instead of a calendar position like "3rd week of June"). Falls back to the
// calendar label if the project has no start date / the week predates it.
function _pmWeekOfMonthLabel(sundayStr) {
    const start = new Date(sundayStr + 'T00:00:00');
    if (isNaN(start)) return 'Per week';
    const startRaw = _pmActiveProject && _pmActiveProject.startDate;
    if (startRaw) {
        const projSun = new Date(_pmWeekStart(startRaw) + 'T00:00:00');
        if (!isNaN(projSun)) {
            const weeks = Math.round((start - projSun) / (7 * 24 * 60 * 60 * 1000)) + 1;
            if (weeks >= 1) return _pmOrdinal(weeks) + ' Week';
        }
    }
    // Fallback: calendar "Nth week of <Month>".
    return _pmOrdinal(Math.ceil(start.getDate() / 7)) + ' week of '
        + start.toLocaleDateString('en-PH', { month: 'long' });
}
// Distinct week-starts present in the bills, newest first.
function _pmOvWeekGroups() {
    const set = new Set((_pmOvBills || [])
        .filter(b => b.weekEndingDate)
        .map(b => _pmWeekStart(b.weekEndingDate)));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
}

// Filter the stored bills by the selected billing-week mode.
function _pmOvFilterBills(mode) {
    if (mode === 'all') return _pmOvBills;
    if (mode === 'month') {
        const now = new Date();
        const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        return _pmOvBills.filter(b => (b.weekEndingDate || '').startsWith(ym));
    }
    // "wk:<monday>" → every bill whose date falls in that Mon–Sun week.
    if (mode && mode.indexOf('wk:') === 0) {
        const ws = mode.slice(3);
        return _pmOvBills.filter(b => b.weekEndingDate && _pmWeekStart(b.weekEndingDate) === ws);
    }
    const dated = _pmOvBills.filter(b => b.weekEndingDate)
        .slice().sort((a, b) => b.weekEndingDate.localeCompare(a.weekEndingDate));
    if (mode === 'latest') return dated.slice(0, 1);
    if (mode === 'last4')  return dated.slice(0, 4);
    return _pmOvBills.filter(b => b.weekEndingDate === mode);   // a specific week
}

// Filter payment requests by the same billing-week range (keyed on weekEndingDate),
// so the cash KPIs match the selected period. For 'latest' / 'last4' we reuse the
// bills' week set so requests align with the same weeks shown in the breakdown.
function _pmOvFilterReqs(mode) {
    if (mode === 'all') return _pmOvReqs;
    if (mode === 'month') {
        const now = new Date();
        const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        return _pmOvReqs.filter(r => (r.weekEndingDate || '').startsWith(ym));
    }
    if (mode && mode.indexOf('wk:') === 0) {
        const ws = mode.slice(3);
        return _pmOvReqs.filter(r => r.weekEndingDate && _pmWeekStart(r.weekEndingDate) === ws);
    }
    if (mode === 'latest' || mode === 'last4') {
        const weeks = new Set(_pmOvFilterBills(mode).map(b => b.weekEndingDate).filter(Boolean));
        return _pmOvReqs.filter(r => weeks.has(r.weekEndingDate));
    }
    return _pmOvReqs.filter(r => r.weekEndingDate === mode);    // a specific week
}

// Custom date-range dropdown (Overview) — open/close + pick.
window.pmOvToggleRange = function(ev) {
    if (ev) ev.stopPropagation();
    const dd = document.getElementById('pm-ov-dd');
    const menu = document.getElementById('pm-ov-dd-menu');
    if (!dd || !menu) return;
    if (menu.style.display !== 'none') { menu.style.display = 'none'; dd.classList.remove('open'); return; }
    menu.style.display = 'block'; dd.classList.add('open');
    const close = (e) => { if (!dd.contains(e.target)) { menu.style.display = 'none'; dd.classList.remove('open'); document.removeEventListener('click', close); } };
    setTimeout(() => document.addEventListener('click', close), 0);
};
window.pmOvPickRange = function(el, val, label) {
    const input = document.getElementById('pm-ov-range');
    if (input) input.value = val;
    const lbl = document.getElementById('pm-ov-dd-label');
    if (lbl) lbl.textContent = label;
    document.querySelectorAll('#pm-ov-dd-menu .pmw-dd-opt').forEach(o => o.classList.remove('active'));
    if (el) el.classList.add('active');
    const menu = document.getElementById('pm-ov-dd-menu');
    const dd = document.getElementById('pm-ov-dd');
    if (menu) menu.style.display = 'none';
    if (dd) dd.classList.remove('open');
    pmOvApplyRange();
};

// Recompute the breakdown tiles for the selected date range.
window.pmOvApplyRange = function() {
    const sel = document.getElementById('pm-ov-range');
    if (!sel) return;
    const mode = sel.value;
    const bills = _pmOvFilterBills(mode);
    const reqs  = _pmOvFilterReqs(mode);
    const bd = _pmOvBreakdown(bills);
    const setAmt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = _fmt(val); };
    const setSeg = (id, pct, show) => { const el = document.getElementById(id); if (el) { el.style.width = pct + '%'; el.style.minWidth = show ? '6px' : '0'; } };

    // ── Top KPI cards (recomputed for the selected range) ──
    // Direct cost = labor + materials for the bills in range (matches the breakdown).
    const directCost = window.PMShare.directCost(bills);
    // Paid is intentionally all-time (matches the Payment status donut, which
    // isn't range-filtered) so the tile doesn't flip negative just because the
    // selected week happened to collect no payment. Direct cost stays per-range.
    const paid    = _pmOvPaid(_pmOvReqs);
    const netCash = paid - directCost;
    const netColor = netCash >= 0 ? '#0f6342' : '#8f352c';
    // Contract value is range-independent — re-set so it stays correct.
    _pmSet('pm-ov-branch-label', mode === 'all' ? 'Total cost so far' : 'Cost in this period');   // a branch's one figure
    const cv = document.getElementById('pm-ov-kpi-contract');
    if (cv) cv.textContent = _pmOvContractVal > 0 ? _fmt(_pmOvContractVal) : '—';

    // Cost cards + Total.
    setAmt('pm-ov-kpi-indirect', bd.overhead);
    const pureDirect = Math.max(0, directCost - bd.overhead);   // labor + materials
    setAmt('pm-ov-kpi-direct', pureDirect);
    const totalCost = directCost;   // all spend, counted once (= pureDirect + overhead)
    setAmt('pm-ov-kpi-totalcost', totalCost);

    // Progress bars (share of Project Budget), width clamped to 100%.
    const _bpNum = (val) => (_pmOvContractVal > 0 ? Math.abs(Number(val) || 0) / _pmOvContractVal * 100 : 0);
    const setBar = (id, val, color) => {
        const el = document.getElementById(id);
        if (!el) return;
        const p = _bpNum(val);
        el.style.width = Math.min(p, 100) + '%';
        el.style.minWidth = p > 0 ? '4px' : '0';
        if (color) el.style.background = color;
    };
    setBar('pm-ov-bar-direct',   pureDirect);
    setBar('pm-ov-bar-indirect', bd.overhead);
    setBar('pm-ov-bar-net',      netCash, netColor);

    // Hero gauge — Total Project Cost as a % of budget (donut + centre figure).
    const heroPct  = _bpNum(totalCost);
    const heroTurn = Math.max(0, Math.min(heroPct / 100, 1));
    const gauge = document.getElementById('pm-ov-hero-gauge');
    if (gauge) gauge.style.background = 'conic-gradient(#334155 0turn ' + heroTurn + 'turn,#dce3ea ' + heroTurn + 'turn 1turn)';
    const heroPctEl = document.getElementById('pm-ov-hero-pct');
    if (heroPctEl) heroPctEl.textContent = Math.round(heroPct) + '%';
    const heroSub = document.getElementById('pm-ov-hero-sub');
    if (heroSub) heroSub.textContent = 'of ' + (_pmOvContractVal > 0 ? _fmt(_pmOvContractVal) : '₱0.00') + ' budget';

    // Remaining cash receipt — value + its bar-caption colour follow the sign.
    const netEl = document.getElementById('pm-ov-kpi-net');
    if (netEl) {
        netEl.textContent = (netCash < 0 ? '−' : '+') + _fmt(Math.abs(netCash));
        netEl.style.color = netColor;
    }
    const netPctEl = document.getElementById('pm-ov-kpi-net-pct');
    if (netPctEl) netPctEl.style.color = netColor;

    // Warranty reserve + sharing balance are LIFETIME figures (all bills, all
    // payments) and are deliberately not range-filtered (plan D5): a split of
    // all-time paid minus in-range cost would mean nothing.

    setAmt('pm-ov-direct',    bd.direct);
    setAmt('pm-ov-labor',     bd.labor);
    setAmt('pm-ov-materials', bd.materials);
    setAmt('pm-ov-combined',  bd.combined);
    setAmt('pm-ov-indirect',  bd.overhead);
    // Keep the "% of budget" labels in sync with the range-filtered amounts.
    // Math.abs so a negative Remaining-cash-receipt (over-collected) still
    // reads as a plain positive percentage, matching the KPI cards' own render.
    const _bpct = (val) => (_pmOvContractVal > 0 ? (() => { const p = Math.abs(Number(val) || 0) / _pmOvContractVal * 100; return (p >= 10 ? p.toFixed(0) : p.toFixed(1)) + '% of budget'; })() : '');
    const setBpct = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = _bpct(val); };
    setBpct('pm-ov-labor-bpct',     bd.labor);
    setBpct('pm-ov-materials-bpct', bd.materials);
    setBpct('pm-ov-combined-bpct',  bd.combined);
    setBpct('pm-ov-indirect-bpct',  bd.overhead);
    setBpct('pm-ov-direct-bpct',    bd.direct);
    // The three progress-bar captions (Total shown by the hero gauge instead).
    setBpct('pm-ov-kpi-direct-pct',   pureDirect);
    setBpct('pm-ov-kpi-net-pct',      netCash);
    setBpct('pm-ov-kpi-indirect-pct', bd.overhead);
    const setCnt = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = n + ' ' + (n === 1 ? 'entry' : 'entries'); };
    setCnt('pm-ov-labor-cnt',     bd.laborCount);
    setCnt('pm-ov-materials-cnt', bd.matCount);
    setCnt('pm-ov-combined-cnt',  bd.combinedCount);
    setCnt('pm-ov-indirect-cnt',  bd.overheadCount);
    _pmSet('pm-ov-labor-pct',     String(bd.laborPct));
    _pmSet('pm-ov-materials-pct', String(bd.matPct));
    _pmSet('pm-ov-combined-pct',  String(bd.combinedPct));
    _pmSet('pm-ov-indirect-pct',  String(bd.overheadPct));
    setSeg('pm-ov-seg-labor',     bd.laborPct,    bd.labor > 0);
    setSeg('pm-ov-seg-materials', bd.matPct,      bd.materials > 0);
    setSeg('pm-ov-seg-combined',  bd.combinedPct, bd.combined > 0);
    setSeg('pm-ov-seg-indirect',  bd.overheadPct, bd.overhead > 0);

    const note = document.getElementById('pm-ov-range-note');
    if (note) {
        const isWeek = mode && mode.indexOf('wk:') === 0;
        const unit = isWeek ? 'day' : 'week';
        const wk = bills.length + ' ' + unit + (bills.length === 1 ? '' : 's');
        const label = mode === 'all'    ? 'All time'
            : mode === 'month'  ? 'This month'
            : mode === 'latest' ? 'This week'
            : mode === 'last4'  ? 'Last 4 weeks'
            : isWeek            ? 'Week of ' + _pmWeekRangeLabel(mode.slice(3))
            : 'Daily ' + _pmOvWeekLabel(mode);
        note.textContent = label + ' · ' + wk;
    }
};

// ══════════════════════════════════════════════════════════════════════════
// Project costs — sub-page of the Overview (was "Direct-cost data input").
// Redesigned 19 Dec 2026 from the owner-approved canvas "Project cost report
// redesign": the five category boxes are the filter, one ledger table lists
// the entries (each date once, a Day total on the day's last row), and Print
// report opens a formal A4 report in its own window (_pmDvReportHtml).
// ══════════════════════════════════════════════════════════════════════════
let _pmDvFilter = 'all';      // all | labor | materials | both | overhead
let _pmDvQuery  = '';         // search text
let _pmDvResizeBound = false; // one-time resize listener guard
let _pmDvBusy = false;        // a Download PDF is being made

// ── Project costs: pure helpers (tests/money-math.test.js §T reads this block) ──
// Entries of a bill (synthesize from labor/materials totals for legacy bills).
function _pmBillEntries(b) {
    if (Array.isArray(b.entries) && b.entries.length) return b.entries;
    const synth = [];
    if (b.labor)     synth.push({ type: 'labor',     details: 'Labor total',     amount: Number(b.labor) });
    if (b.materials) synth.push({ type: 'materials', details: 'Materials total', amount: Number(b.materials) });
    return synth;
}
function _pmDvCat(e)      { return _pmEntryType(e.type); }
// The words on screen and on paper. 'both' is the supply-and-install line the
// office calls Out Source; 'overhead' reads Indirect Cost, as on the Overview.
const PM_DV_NAMES = { all: 'All costs', labor: 'Labor', materials: 'Materials', both: 'Out Source', overhead: 'Indirect Cost' };
const PM_DV_KEYS  = ['all', 'labor', 'materials', 'both', 'overhead'];
function _pmDvCatName(k)  { return PM_DV_NAMES[k] || PM_DV_NAMES.all; }
function _pmDvDateLabel(s){ const d = new Date(s + 'T00:00:00'); return isNaN(d) ? (s || '—') : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }); }
function _pmDvWeekday(s)  { const d = new Date(s + 'T00:00:00'); return isNaN(d) ? '' : d.toLocaleDateString('en-PH', { weekday: 'long' }); }
function _pmDvRangeLabel(mode) {
    if (mode === 'month')  return 'This month';
    if (mode === 'latest') return 'This week';
    if (mode === 'last4')  return 'Last 4 weeks';
    if (mode && mode.indexOf('wk:') === 0) return _pmWeekOfMonthLabel(mode.slice(3));
    return 'All time';
}
// "41%". A share too small to round to 1% reads "<1%", never a flat 0%.
function _pmDvPct(v, total) {
    if (!total || !v) return '0%';
    const p = v / total * 100;
    return (p > 0 && p < 1) ? '<1%' : Math.round(p) + '%';
}
function _pmDvBarW(v, total) { return total > 0 ? Math.min(100, Math.max(0, v / total * 100)).toFixed(1) + '%' : '0%'; }
function _pmDvCountText(n, days) {
    return n + (n === 1 ? ' entry' : ' entries') + ' on ' + days + (days === 1 ? ' day' : ' days');
}
// "Nov 18 to Dec 17, 2026" — first to last date shown (days come newest first).
function _pmDvSpanText(days) {
    const dated = (days || []).filter(d => d.date && !isNaN(new Date(d.date + 'T00:00:00')));
    if (!dated.length) return '';
    const last = dated[0].date, first = dated[dated.length - 1].date;
    if (first === last) return _pmDvDateLabel(first);
    const firstTxt = first.slice(0, 4) === last.slice(0, 4)
        ? new Date(first + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })
        : _pmDvDateLabel(first);
    return firstTxt + ' to ' + _pmDvDateLabel(last);
}

// Everything the page and the printed report show, from one pass over the
// bills: the category totals for the period (search ignored, so the boxes do
// not shrink while typing) and the days of the entries shown (category and
// search applied), newest first. Indirect cost counts like the other three:
// leaving it out printed "TOTAL · UNDEFINED ₱0.00" under Overhead and left
// "All" short by the indirect amount (fixed 19 Dec 2026).
function _pmDvModel(bills, filter, query) {
    const f = PM_DV_KEYS.indexOf(filter) >= 0 ? filter : 'all';
    const cats = { labor: { amount: 0, count: 0 }, materials: { amount: 0, count: 0 },
                   both: { amount: 0, count: 0 }, overhead: { amount: 0, count: 0 } };
    const q = String(query || '').trim().toLowerCase();
    // "15,000" and "₱15000" both find an entry of 15000.
    const qNum = q.replace(/[₱,\s]/g, '');
    const days = [], byDate = {};
    let shownTotal = 0, shownCount = 0;
    (bills || []).slice()
        .sort((a, b) => (b.weekEndingDate || '').localeCompare(a.weekEndingDate || ''))
        .forEach(b => _pmBillEntries(b).forEach(e => {
            const t = _pmDvCat(e), a = Number(e.amount) || 0;
            cats[t].amount += a; cats[t].count++;
            if (f !== 'all' && t !== f) return;
            if (q) {
                const inText = String(e.details || '').toLowerCase().indexOf(q) >= 0;
                const inAmt  = !!qNum && /^[\d.]+$/.test(qNum)
                    && (String(a).indexOf(qNum) >= 0 || a.toFixed(2).indexOf(qNum) >= 0);
                if (!inText && !inAmt) return;
            }
            const key = b.weekEndingDate || '';
            let day = byDate[key];
            if (!day) { day = byDate[key] = { date: key, entries: [], total: 0 }; days.push(day); }
            day.entries.push({ cat: t, details: e.details || '', amount: a, entry: e });
            day.total += a; shownTotal += a; shownCount++;
        }));
    const grand = cats.labor.amount + cats.materials.amount + cats.both.amount + cats.overhead.amount;
    const grandCount = cats.labor.count + cats.materials.count + cats.both.count + cats.overhead.count;
    const catTotal = f === 'all' ? grand : cats[f].amount;
    return { filter: f, query: q, cats, grand, grandCount, catTotal, days, shownTotal, shownCount };
}

// The report's look, shared by Print report and Download PDF so the two never
// drift apart. Print adds the A4 page rules (PM_DV_PRINT_CSS); the PDF adds its
// fixed sheets (PM_DV_PDF_CSS). table-layout:fixed keeps the columns in the
// same place on every sheet of the PDF. No object-fit: html2canvas ignores it, so
// the (square) logo came out stretched in the downloaded file.
const PM_DV_REPORT_FONT = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&display=swap';
const PM_DV_REPORT_CSS = `
  *{box-sizing:border-box;margin:0;padding:0;}
  body{color:#1c1c1a;font-family:'IBM Plex Sans',Helvetica,Arial,sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased;}
  body.nofont{font-family:Helvetica,Arial,sans-serif;}
  .hd{display:flex;align-items:center;gap:16px;padding-bottom:16px;border-bottom:2px solid #0f6342;}
  .hd img{width:56px;height:56px;margin:0 12px;}
  .co{font-size:16px;font-weight:600;color:#0f6342;}
  .titlerow{display:flex;justify-content:space-between;align-items:flex-end;gap:32px;margin-top:24px;}
  h1{font-size:30px;line-height:36px;font-weight:700;letter-spacing:-.01em;}
  .proj{font-size:16px;line-height:24px;color:#5c605b;margin-top:4px;}
  .meta{display:flex;flex-direction:column;gap:2px;font-size:13px;line-height:20px;flex:none;max-width:55%;}
  .meta div{display:grid;grid-template-columns:64px 1fr;column-gap:12px;}
  .meta dt{color:#5c605b;} .meta dd{font-weight:500;}
  .sum{display:grid;grid-template-columns:224px minmax(0,1fr);column-gap:32px;margin-top:24px;padding:18px 20px;border:1px solid #d9ddd8;border-radius:4px;background:#f6f8f5;}
  .sum-l{display:flex;flex-direction:column;justify-content:center;}
  .sum-k{font-size:14px;font-weight:600;}
  .sum-v{font-size:32px;line-height:40px;font-weight:700;letter-spacing:-.02em;margin-top:2px;}
  .sum-s{font-size:13px;line-height:19px;color:#5c605b;margin-top:4px;}
  .bar-row{display:grid;grid-template-columns:96px minmax(0,1fr) 40px 104px;column-gap:12px;align-items:center;height:26px;font-size:14px;color:#5c605b;}
  .bar-row.on{font-weight:700;color:#1c1c1a;}
  .track{height:8px;background:#e6e9e5;} .fill{height:8px;background:#a9b0a8;} .on .fill{background:#0f6342;}
  .bar-tot{display:grid;grid-template-columns:minmax(0,1fr) 40px 104px;column-gap:12px;align-items:center;margin-top:6px;padding-top:8px;border-top:1px solid #b9bfb8;font-size:14px;font-weight:600;}
  .r{text-align:right;}
  h2{margin:26px 0 12px;font-size:18px;line-height:24px;font-weight:600;}
  table{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;font-size:14px;line-height:20px;}
  th{padding:0 0 8px;text-align:left;font-size:13px;font-weight:600;color:#5c605b;border-bottom:1px solid #1c1c1a;}
  th.r{text-align:right;}
  td{padding:8px 0;vertical-align:top;overflow-wrap:anywhere;}
  td+td,th+th{padding-left:8px;}
  td.r{overflow-wrap:normal;}
  table.tight tbody.day td{padding-top:5px;padding-bottom:5px;}
  tbody.day + tbody.day tr:first-child td{border-top:1px solid #d9ddd8;}
  .date{font-weight:600;} .wd{color:#5c605b;font-size:13px;}
  .tag{color:#5c605b;font-size:12px;margin-left:8px;white-space:nowrap;}
  .dt{font-weight:600;}
  .empty td{padding:18px 0;color:#5c605b;}
  tbody.tot td{border-top:1px solid #1c1c1a;padding:12px 0 8px;font-size:15px;font-weight:700;}
  tbody.tot td.g{border-bottom:3px double #1c1c1a;}
  .spacer{flex:1 1 auto;min-height:44px;}
  .sign{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:40px;}
  .sign>div{border-top:1px solid #1c1c1a;padding-top:8px;}
  .sign b{display:block;font-size:14px;font-weight:600;}
  .sign span{display:block;font-size:12px;color:#5c605b;margin-top:2px;}
  .foot{margin-top:20px;font-size:12px;color:#5c605b;}
  .sum,.track,.fill{-webkit-print-color-adjust:exact;print-color-adjust:exact;}
`;
const PM_DV_PRINT_CSS = `
  body{background:#e9ebe8;}
  .sheet{width:210mm;margin:18px auto;background:#fff;padding:12mm 15mm;box-shadow:0 3px 20px rgba(0,0,0,.12);}
  .fit{min-height:272mm;display:flex;flex-direction:column;}
  .sum,.close,tbody.day,tr{break-inside:avoid;}
  @page{size:A4 portrait;margin:12mm 15mm;
    @bottom-right{content:"Page " counter(page) " of " counter(pages);font:400 9pt 'IBM Plex Sans',Helvetica,Arial,sans-serif;color:#5c605b;}}
  @media print{body{background:#fff;} .sheet{margin:0;padding:0;width:auto;box-shadow:none;}}
`;
// Download PDF: A4 sheets at 96 dpi (1118, not 1123, so rounding never spills a
// sheet onto a second PDF page), 12 mm top, 15 mm sides, and a footer band for
// "Page X of Y". PM_DV_PDF_USABLE is the height the content may fill.
const PM_DV_PDF_W = 794, PM_DV_PDF_H = 1118, PM_DV_PDF_TOP = 45, PM_DV_PDF_SIDE = 57, PM_DV_PDF_FOOT = 62;
const PM_DV_PDF_USABLE = PM_DV_PDF_H - PM_DV_PDF_TOP - PM_DV_PDF_FOOT;
const PM_DV_PDF_CSS = `
  body{background:#fff;}
  .pdf-sheet{width:${PM_DV_PDF_W}px;height:${PM_DV_PDF_H}px;padding:${PM_DV_PDF_TOP}px ${PM_DV_PDF_SIDE}px 0;position:relative;overflow:hidden;background:#fff;}
  .pdf-body{height:${PM_DV_PDF_USABLE}px;display:flex;flex-direction:column;}
  .pdf-body>*{flex:none;}
  .pdf-body>.spacer{flex:1 1 auto;}
  .pdf-foot{position:absolute;right:${PM_DV_PDF_SIDE}px;bottom:24px;font-size:12px;color:#5c605b;}
  .pdf-measure{position:absolute;left:0;top:0;width:${PM_DV_PDF_W - 2 * PM_DV_PDF_SIDE}px;}
  .pdf-measure>div{display:flow-root;}
`;

// The report in pieces. One title per category ("Out Source Report"; "Project
// Cost Report" for all of them), a summary box of how big this cost is beside
// the others, the entries by date and the Overview report's sign-off lines.
// dayHtml(i, from, to) is one day's <tbody>, or part of a long day (its first
// row then reads "<date> continued"). Over 8 entries the rows tighten (as the
// canvas's 12-entry Indirect Cost page does), so a short list stays on one
// page. ctx: { project, rangeLabel, isAllTime, printed, logo }.
function _pmDvReportParts(m, ctx) {
    const esc = _esc, money = n => esc(_fmt(n));
    const f = m.filter, name = _pmDvCatName(f), q = m.query;
    const title = f === 'all' ? 'Project Cost Report' : name + ' Report';
    const whole = ctx.isAllTime ? 'the total project cost' : 'all costs in this period';
    const wholeLabel = ctx.isAllTime ? 'Total project cost' : 'All costs in this period';
    const span = _pmDvSpanText(m.days);
    const period = ctx.rangeLabel + (span ? ', ' + span : '');
    const entriesTxt = m.shownCount ? m.shownCount + ', across ' + m.days.length + (m.days.length === 1 ? ' day' : ' days') : 'None';
    const metaRow = (k, v) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`;

    const sumKey = f === 'all' ? wholeLabel : name + ' total';
    const sumSub = f === 'all' ? 'Labor, materials, out source and indirect cost'
        : _pmDvPct(m.catTotal, m.grand) + ' of ' + whole;
    const barRow = k => {
        const v = m.cats[k].amount;
        return `<div class="bar-row${k === f ? ' on' : ''}"><div>${esc(_pmDvCatName(k))}</div>`
            + `<div class="track" aria-hidden="true"><div class="fill" style="width:${_pmDvBarW(v, m.grand)}"></div></div>`
            + `<div class="r">${_pmDvPct(v, m.grand)}</div><div class="r">${money(v)}</div></div>`;
    };

    const head = `
  <div class="hd">
    <img src="${esc(ctx.logo)}" alt="DAC&rsquo;s logo" onerror="this.style.display='none'">
    <div class="co">DAC&rsquo;s Building Design Services</div>
  </div>
  <div class="titlerow">
    <div><h1>${esc(title)}</h1>${ctx.project ? `<div class="proj">${esc(ctx.project)}</div>` : ''}</div>
    <dl class="meta">
      ${metaRow('Period', period)}
      ${metaRow('Entries', entriesTxt)}
      ${q ? metaRow('Search', '“' + q + '”') : ''}
      ${metaRow('Printed', ctx.printed)}
    </dl>
  </div>
  <div class="sum">
    <div class="sum-l">
      <div class="sum-k">${esc(sumKey)}</div>
      <div class="sum-v">${money(m.catTotal)}</div>
      <div class="sum-s">${esc(sumSub)}</div>
    </div>
    <div>
      ${['labor', 'materials', 'both', 'overhead'].map(barRow).join('')}
      <div class="bar-tot"><div>${esc(wholeLabel)}</div><div class="r">${m.grand > 0 ? '100%' : '0%'}</div><div class="r">${money(m.grand)}</div></div>
    </div>
  </div>
  <h2>Entries by date</h2>`;

    const tableOpen = `<table${m.shownCount > 8 ? ' class="tight"' : ''}>
    <colgroup><col style="width:29%"><col style="width:35%"><col style="width:18%"><col style="width:18%"></colgroup>
    <thead><tr><th scope="col">Date</th><th scope="col">Description</th><th scope="col" class="r">Amount</th><th scope="col" class="r">Day total</th></tr></thead>`;

    // One <tbody> per day, so a day's entries stay on the same page.
    const dayHtml = (di, from, to) => {
        const day = m.days[di], n = day.entries.length;
        const a = from || 0, b = to == null ? n : to;
        return '<tbody class="day">' + day.entries.slice(a, b).map((e, k) => {
            const i = a + k, last = i === n - 1;
            const dateCell = k === 0
                ? `<span class="date">${esc(_pmDvDateLabel(day.date))}</span> <span class="wd">${i === 0 ? esc(_pmDvWeekday(day.date)) : 'continued'}</span>` : '';
            const tag = f === 'all' ? `<span class="tag">${esc(_pmDvCatName(e.cat))}</span>` : '';
            return `<tr><td>${dateCell}</td><td>${esc(e.details || '—')}${tag}</td>`
                + `<td class="r">${money(e.amount)}</td><td class="r dt">${last ? money(day.total) : ''}</td></tr>`;
        }).join('') + '</tbody>';
    };
    const empty = `<tbody><tr class="empty"><td colspan="4">${q ? 'No entries match the search.' : 'No entries in this period.'}</td></tr></tbody>`;
    const totalLabel = (f === 'all' ? 'All costs total' : name + ' total') + (q ? ', search results only' : '');
    const total = `<tbody class="tot"><tr><td colspan="3">${esc(totalLabel)}</td><td class="r g">${money(m.shownTotal)}</td></tr></tbody>`;
    const close = `<div class="close">
    <div class="sign">
      <div><b>DACS System</b><span>Prepared by, Finance Department</span></div>
      <div><b>${ctx.branch ? 'Partner' : 'Client / Partner'}</b><span>Received by, sign and date</span></div>
    </div>
    <div class="foot">All amounts are in Philippine pesos.</div>
  </div>`;
    return { title, docTitle: esc(title) + (ctx.project ? ' — ' + esc(ctx.project) : ''),
             head, tableOpen, dayHtml, days: m.days.length, empty, total, close };
}

// Print report: the whole report as one page, opened in its own window by
// pmDvPrint. Many entries run onto more pages: the table header repeats, the
// total row does not (it is not a <tfoot>), a day's entries stay together and
// the sign-off lines never split from the footer note.
function _pmDvReportHtml(m, ctx) {
    const p = _pmDvReportParts(m, ctx);
    const rows = p.days ? m.days.map((d, i) => p.dayHtml(i)).join('') : p.empty;
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<title>${p.docTitle}</title>
<link rel="stylesheet" href="${PM_DV_REPORT_FONT}">
<style>${PM_DV_REPORT_CSS}${PM_DV_PRINT_CSS}</style></head><body>
<div class="sheet"><div class="fit">
  ${p.head}
  ${p.tableOpen}
    ${rows}
    ${p.total}
  </table>
  <div class="spacer"></div>
  ${p.close}
</div></div>
<script>
(function(){
  // Print once the page and its font are ready (never wait more than 2 s).
  var done = false;
  function go(){ if (done) return; done = true; setTimeout(function(){ window.print(); }, 120); }
  function ready(){
    if (document.fonts && document.fonts.ready) { document.fonts.ready.then(go, go); setTimeout(go, 2000); }
    else go();
  }
  if (document.readyState === 'complete') ready(); else window.addEventListener('load', ready);
})();
<\/script>
</body></html>`;
}

// Download PDF: which rows go on which A4 sheet. h (px, as measured): head =
// letterhead to "Entries by date", thead, total, close = sign-off with its gap,
// rows = [[height of each row of day 0], …]. A day stays whole when it fits
// on the sheet, or on the next one; a day too long for any sheet, or the first
// day after the summary, fills the sheet and goes on "continued". The total and
// the sign-off share the last sheet, and bring the last whole day with them
// rather than stand alone. Returns [{ head, segs: [{ day, from, to }], end }].
function _pmDvPaginate(h, usable) {
    const sheets = [];
    let cur = { head: true, segs: [], end: false }, used = h.head + h.thead;
    const next = () => { sheets.push(cur); cur = { head: false, segs: [], end: false }; used = h.thead; };
    const add = (day, i, ht) => {
        const s = cur.segs[cur.segs.length - 1];
        if (s && s.day === day && s.to === i) s.to = i + 1;
        else cur.segs.push({ day, from: i, to: i + 1 });
        used += ht;
    };
    const sum = (rows, a, b) => rows.slice(a, b).reduce((t, x) => t + x, 0);
    (h.rows || []).forEach((rows, day) => {
        const dayH = sum(rows, 0, rows.length);
        if (used + dayH <= usable) { rows.forEach((ht, i) => add(day, i, ht)); return; }
        if (cur.segs.length && dayH <= usable - h.thead) { next(); rows.forEach((ht, i) => add(day, i, ht)); return; }
        rows.forEach((ht, i) => { if (cur.segs.length && used + ht > usable) next(); add(day, i, ht); });
    });
    if (used + h.total + h.close > usable) {
        const s = cur.segs[cur.segs.length - 1];
        const whole = s && cur.segs.length > 1 && s.from === 0 && s.to === h.rows[s.day].length;
        const sH = whole ? sum(h.rows[s.day], 0, s.to) : 0;
        if (whole && h.thead + sH + h.total + h.close <= usable) {
            cur.segs.pop(); next(); cur.segs.push(s); used += sH;
        } else {
            next();
        }
    }
    cur.end = true;
    sheets.push(cur);
    return sheets;
}

// One A4 sheet of the PDF: the parts _pmDvPaginate put on it, and its number.
function _pmDvSheetHtml(p, sheet, pageNo, pageCount) {
    const rows = sheet.segs.map(s => p.dayHtml(s.day, s.from, s.to)).join('') || (sheet.end && !p.days ? p.empty : '');
    return '<div class="pdf-sheet"><div class="pdf-body">'
        + (sheet.head ? p.head : '')
        + p.tableOpen + rows + (sheet.end ? p.total : '') + '</table>'
        + (sheet.end ? '<div class="spacer"></div>' + p.close : '')
        + '</div><div class="pdf-foot">Page ' + pageNo + ' of ' + pageCount + '</div></div>';
}

// "Out-Source-Report-Sample-Residence-2026-12-19.pdf". today: a local
// 'YYYY-MM-DD' (never toISOString — PH is UTC+8).
function _pmDvFileName(m, project, today) {
    const slug = s => String(s || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const title = m.filter === 'all' ? 'Project Cost Report' : _pmDvCatName(m.filter) + ' Report';
    return [slug(title), slug(project), today].filter(Boolean).join('-') + '.pdf';
}
// ── end of Project costs helpers ──

// Printable PDF-style report of the whole Overview screen — one A4 page,
// plain-language labels, sans-serif ("Option D — Simple"): what came in, what
// went out, what is left, and what happens to what is left. Same data as the
// live dashboard (always all-time, regardless of whatever range filter happens
// to be selected on screen, so a printed report is always a complete record).
window.pmOvPrintReport = function() {
    if (!_pmActiveProject) { _pmToast('Open a project first.', true); return; }
    const p = _pmActiveProject;
    const bills = _pmOvBills || [];
    const reqs  = _pmOvReqs  || [];
    const esc = _esc;
    const peso  = n => '&#8369;' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const round = n => '&#8369;' + Math.round(Number(n) || 0).toLocaleString('en-PH');

    const branch = CompanyBranch.is(p);         // our own branch: its costs and nothing else
    const contractValue = branch ? 0 : Number(p.budget) || 0;
    const paid = _pmOvPaid(reqs);
    // Total spend — same figure the on-screen KPI uses (directCostTotal already
    // folds in overhead, so this is every peso spent, counted once).
    const directCost = window.PMShare.directCost(bills);
    const bd = _pmOvBreakdown(bills);
    const netCash = paid - directCost;
    // Same lifetime sharing figures as the on-screen cards (owner-role only).
    const showShare = _pmCanSeeShare() && !branch;
    const shareTx = showShare ? _pmShareTexts(_pmShareModel(p, bills, reqs, _pmOvShare), _pmOvShare) : null;
    const entries = (bd.laborCount || 0) + (bd.matCount || 0) + (bd.combinedCount || 0) + (bd.overheadCount || 0);
    const weeks = _pmOvWeekGroups().length;

    // Two denominators: the budget bar measures spend against the contract,
    // the category bars measure each category against total spend.
    const pctBudget = v => contractValue > 0 ? Math.min(100, Math.abs(Number(v) || 0) / contractValue * 100) : 0;
    const pctCost   = v => directCost > 0 ? Math.abs(Number(v) || 0) / directCost * 100 : 0;
    // "% of budget" — the old report's wording, and its one-decimal rule for
    // anything under 10% so a small line never reads as a flat 0%.
    const pctText   = v => contractValue > 0
        ? ((pctBudget(v) >= 10 ? pctBudget(v).toFixed(0) : pctBudget(v).toFixed(1)) + '% of budget')
        : '&mdash;';
    const pctOfCost = v => (pctCost(v) >= 10 ? pctCost(v).toFixed(0) : pctCost(v).toFixed(1)) + '% of total cost';

    const projectLbl = p.projectName || p.clientName || 'Project';
    const today = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
    const logo = window.location.origin + '/assets/images/DACS-TRANSPARENT.png';
    const sig  = window.location.origin + '/assets/images/dacs-signature.png';

    // "Remaining Cash Receipt" flips red when costs have outrun collections.
    const leftPos    = netCash >= 0;
    const leftCol    = leftPos ? '#0f6342' : '#8f352c';
    const pureDirect = Math.max(0, directCost - (bd.overhead || 0));

    const S = { h2: 'font:700 17px Helvetica,Arial,sans-serif;' };

    // One KPI card. The settlement pair (retention / sharing balance — per-project split) passes
    // `small` so the second row reads as a footnote to the four figures above it.
    const kpi = (label, val, bg, border, valCol, sub, small) => `
      <div style="border:1px solid ${border};background:${bg};border-radius:16px;padding:${small ? '18px 18px 16px' : '20px 20px 18px'};">
        <div style="font:600 12px Helvetica,Arial,sans-serif;color:#7c7b75;">${label}</div>
        <div style="font:700 ${small ? '21px' : '27px'} Helvetica,Arial,sans-serif;color:${valCol};margin-top:${small ? '8px' : '9px'};font-variant-numeric:tabular-nums;">${val}</div>
        <div style="font:400 11.5px Helvetica,Arial,sans-serif;color:#9a9992;margin-top:7px;">${sub}</div>
      </div>`;

    // One cost row: category, share pill, amount, proportional bar. Rows with
    // nothing spent are dropped; min-width keeps a fraction-of-a-percent line
    // visible as a stub instead of an empty track.
    const costRow = (name, amount, barCol, pillFg, pillBg) => (Number(amount) || 0) === 0 ? '' : `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:14px;">
          <div style="font:700 14.5px Helvetica,Arial,sans-serif;">${esc(name)}</div>
          <div style="display:flex;align-items:center;gap:12px;">
            <span style="font:700 11.5px Helvetica,Arial,sans-serif;color:${pillFg};background:${pillBg};border-radius:999px;padding:4px 11px;white-space:nowrap;">${pctOfCost(amount)}</span>
            <div style="font:700 16px Helvetica,Arial,sans-serif;font-variant-numeric:tabular-nums;">${round(amount)}</div>
          </div>
        </div>
        <div style="height:12px;border-radius:99px;background:#eef0ec;overflow:hidden;margin-top:9px;">
          <div style="height:100%;width:${Math.min(100, pctCost(amount)).toFixed(1)}%;min-width:4px;background:${barCol};border-radius:99px;"></div>
        </div>
      </div>`;

    const w = window.open('', '_blank', 'width=900,height=1180');
    if (!w) { alert('Please allow pop-ups to print the report.'); return; }
    const reportName = branch ? 'Branch Cost Report' : 'Project Financial Overview Report';

    w.document.write(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<title>${reportName} — ${esc(projectLbl)}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;}
  body{background:#eceeec;color:#1f2420;font-family:Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;}
  /* One A4 sheet, never more. The margin lives on @page (NOT on the sheet) so
     the printable area the browser gives us and the box we lay out into are the
     same 186 x 273mm — a sheet padded to a full 297mm is taller than the
     printable area and always breaks onto a second page. .fit is that box, and
     is what the auto-shrink below scales. */
  .sheet{width:210mm;margin:18px auto;background:#fff;padding:12mm;
         box-shadow:0 3px 20px rgba(0,0,0,.12);}
  .fit{min-height:273mm;display:flex;flex-direction:column;}
  @media print{
    body{background:#fff;}
    .sheet{margin:0;padding:0;width:auto;box-shadow:none;}
    @page{size:A4 portrait;margin:12mm;}
  }
</style></head><body>
<div class="sheet"><div class="fit" id="fit">

  <div style="display:flex;justify-content:space-between;align-items:center;">
    <div style="display:flex;align-items:center;gap:12px;">
      <img src="${logo}" alt="" style="height:42px;width:auto;object-fit:contain;" onerror="this.style.display='none'">
      <div style="font:700 14px Helvetica,Arial,sans-serif;color:#0f6342;">DAC&rsquo;s Building Design Services</div>
    </div>
    <div style="font:400 12px Helvetica,Arial,sans-serif;color:#7d7f7a;">${esc(today)}</div>
  </div>

  <div style="margin-top:20px;">
    <div style="font:700 30px Helvetica,Arial,sans-serif;letter-spacing:-.01em;">${reportName}</div>
    <div style="font:400 14px Helvetica,Arial,sans-serif;color:#6b6d68;margin-top:8px;">${esc(projectLbl)} &middot; ${branch ? 'Company branch' : `Cost-Plus Contract &bull; ${esc(_pmFeePct())}% Management Fee`}</div>
  </div>

  ${branch ? `<div style="margin-top:18px;">${kpi('Total Cost So Far', round(directCost), '#eef0f3', '#d6dde4', '#44525f', 'Everything recorded on this branch')}</div>` : `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:18px;">
    ${kpi('Paid', round(paid), '#eaf4ef', '#c6e6d5', '#1f2420', pctText(paid))}
    ${kpi('Total Cost', round(directCost), '#eef0f3', '#d6dde4', '#44525f', 'Direct ' + round(pureDirect) + ' + indirect ' + round(bd.overhead || 0))}
    ${kpi('Indirect Cost', round(bd.overhead || 0), '#f7f1ed', '#e6d7cd', '#7a5a48', 'Site running &amp; support costs')}
    ${kpi('Remaining Cash Receipt', (leftPos ? '' : '&minus;') + round(Math.abs(netCash)), '#fbf3e2', '#f0e2c5', leftCol, pctText(netCash))}
    ${showShare ? kpi('Warranty Reserve', shareTx.reserveValue, '#fbf2dc', '#ecd8a6', '#9a6c12', shareTx.reserveSub, true) : ''}
    ${showShare ? kpi(shareTx.balanceLabel, shareTx.balanceValue, '#eaf4ef', '#c6e6d5', shareTx.balanceColor, [shareTx.splitLine, shareTx.itemsNote, shareTx.caption].filter(Boolean).join(' · '), true) : ''}
  </div>`}
  ${showShare && _pmOvShare && !_pmOvShare.error && (_pmOvShare.items || []).length ? `
  <div style="margin-top:14px;">
    <div style="font:700 12px 'IBM Plex Sans';color:#1f2420;margin-bottom:4px;">Personal items (come off one person's share only)</div>
    ${window.PMShareItems ? window.PMShareItems.panelHtml(_pmOvShare.items, false, { print: true }) : ''}
  </div>` : ''}

  ${branch ? '' : contractValue > 0 ? `
  <div style="display:flex;align-items:center;gap:14px;margin-top:16px;">
    <div style="flex:1;height:22px;border-radius:6px;background:#eef0ec;display:flex;overflow:hidden;">
      <div style="width:${pctBudget(directCost).toFixed(1)}%;background:#157a52;"></div>
    </div>
    <div style="font:400 12.5px Helvetica,Arial,sans-serif;color:#6b6d68;white-space:nowrap;">
      <b style="color:#1f2420;">${Math.round(pctBudget(directCost))}%</b> of budget
    </div>
  </div>` : `
  <div style="font:400 12.5px Helvetica,Arial,sans-serif;color:#8a8c86;margin-top:16px;">No project budget recorded &mdash; % of budget is not available.</div>`}

  <div style="${S.h2}margin:28px 0 4px;">Direct-Cost Breakdown</div>
  <div style="font:400 12.5px Helvetica,Arial,sans-serif;color:#6b6d68;">${entries} recorded ${entries === 1 ? 'entry' : 'entries'} over ${weeks} ${weeks === 1 ? 'week' : 'weeks'}.</div>

  <div style="display:flex;flex-direction:column;gap:15px;margin-top:16px;">
    ${costRow('Labor', bd.labor, '#157a52', '#0f6342', '#eaf4ef')}
    ${costRow('Materials', bd.materials, '#c79024', '#9a6c12', '#fdf4e3')}
    ${costRow('Out Source', bd.combined, '#8b6fc4', '#6b4fa8', '#f3eefb')}
    ${costRow('Indirect Cost', bd.overhead, '#7a5a48', '#7a5a48', '#f7f1ed')}
    ${directCost === 0 ? '<div style="font:400 13px Helvetica,Arial,sans-serif;color:#8a8c86;">Nothing has been spent on this project yet.</div>' : `
    <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid #dfe3df;padding-top:12px;">
      <div style="font:700 14.5px Helvetica,Arial,sans-serif;">Total Cost</div>
      <div style="font:700 18px Helvetica,Arial,sans-serif;font-variant-numeric:tabular-nums;">${round(directCost)}</div>
    </div>`}
  </div>

  <div style="font:400 11.5px Helvetica,Arial,sans-serif;color:#8a8c86;margin-top:18px;">
    ${branch ? 'This report lists what this branch has cost so far.' : 'This report summarizes the project&rsquo;s financial status based on available data for the selected period.'}
    All amounts are in Philippine Peso (PHP).
  </div>

  <div style="flex:1;min-height:14px;"></div>

  <div style="display:grid;grid-template-columns:1fr 1fr;gap:32px;border-top:1px solid #dfe3df;padding-top:14px;">
    <div>
      <img src="${sig}" alt="" style="height:36px;width:auto;object-fit:contain;display:block;margin-bottom:2px;" onerror="this.style.display='none'">
      <div style="border-top:1px solid #1f2420;padding-top:7px;font:700 13px Helvetica,Arial,sans-serif;">DACS System</div>
      <div style="font:400 11.5px Helvetica,Arial,sans-serif;color:#8a8c86;margin-top:3px;">Prepared by &middot; Finance Department</div>
    </div>
    <div>
      <div style="height:38px;"></div>
      <div style="border-top:1px solid #1f2420;padding-top:7px;font:700 13px Helvetica,Arial,sans-serif;">${branch ? 'Partner' : 'Client / Partner'}</div>
      <div style="font:400 11.5px Helvetica,Arial,sans-serif;color:#8a8c86;margin-top:3px;">Received by &middot; sign and date</div>
    </div>
  </div>

  <div style="display:flex;justify-content:space-between;margin-top:12px;font:400 10.5px Helvetica,Arial,sans-serif;color:#a9aba5;">
    <span>DAC&rsquo;s Building Design Services &middot; for the ${branch ? 'partner' : 'client and partner'} of this project</span>
    <span>Page 1 of 1</span>
  </div>

</div></div>
<script>
(function(){
  // Auto-shrink: if the content is taller than one printable page (long project
  // name, an extra cost row, a wide peso figure), scale it down just enough to
  // fit rather than letting the sign-off block fall onto a second page.
  // Measured against a 273mm probe — the element can't be measured against
  // itself, it just grows to whatever its content needs. CSS zoom reflows the
  // layout, so re-measure a few times until it clears; images load late and
  // change the height, and min-height is re-scaled so the sign-off block stays
  // pinned to the bottom of the page after a shrink.
  var Z = 1;
  function fitPage(){
    var el = document.getElementById('fit');
    var probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;top:0;left:-9999px;width:1px;height:273mm;';
    document.body.appendChild(probe);
    var avail = probe.getBoundingClientRect().height;
    probe.parentNode.removeChild(probe);
    for (var i = 0; i < 5; i++) {
      var h = el.getBoundingClientRect().height;
      if (h <= avail + 1) break;
      Z = Math.max(0.55, Z * (avail / h));
      el.style.zoom = Z;
      el.style.minHeight = (273 / Z) + 'mm';
    }
  }
  function go(){ fitPage(); setTimeout(function(){ fitPage(); window.print(); }, 150); }
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
})();
<\/script>
</body></html>`);
    w.document.close();
};

// "View" — open the Project costs sub-page (fresh: search cleared).
// `filter` is one of the categories the page filters by (all | labor |
// materials | both | overhead) — the Direct-cost breakdown rows pass their own
// category so clicking "Labor" lands on the Labor entries rather than on
// everything. No new filtering logic: this is the same state the category
// boxes set, so the page opens with that box already selected.
window.pmOvViewData = function(filter) {
    const KNOWN = ['all', 'labor', 'materials', 'both', 'overhead'];
    _pmDvFilter = KNOWN.indexOf(filter) >= 0 ? filter : 'all';
    _pmDvQuery  = '';
    // Re-render across the phone/desktop breakpoint when the window resizes.
    if (!_pmDvResizeBound) {
        _pmDvResizeBound = true;
        let t;
        window.addEventListener('resize', () => {
            clearTimeout(t);
            t = setTimeout(() => {
                const p = document.getElementById('ws-panel-dataview');
                if (p && p.classList.contains('active')) _pmDvRender();
            }, 160);
        });
    }
    _pmDvRender();
    document.querySelectorAll('.pm-ws-panel').forEach(p => p.classList.remove('active'));
    const panel = document.getElementById('ws-panel-dataview');
    if (panel) panel.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'auto' });
};

const PM_DV_SVG = (() => {
    const s = (w, inner) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
    return {
        back:   s(18, '<polyline points="15 18 9 12 15 6"/>'),
        caret:  s(18, '<polyline points="6 9 12 15 18 9"/>'),
        print:  s(18, '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>'),
        search: s(18, '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/>'),
        download: s(18, '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>'),
    };
})();

// Render/re-render the page for the current period + category + search.
// Under 560px wide it draws the phone layout: the categories as a list and the
// entries grouped under each date, so no amount is ever cut off.
// Styles: the .pmc-* rules in css/pm-admin.css.
function _pmDvRender() {
    const root = document.getElementById('pm-ov-dataview-root');
    if (!root) return;
    const isPhone = (window.innerWidth || 9999) <= 560;
    const sel  = document.getElementById('pm-ov-range');
    const mode = sel ? sel.value : 'all';
    const rangeLabel = _pmDvRangeLabel(mode);
    const m = _pmDvModel(_pmOvFilterBills(mode), _pmDvFilter, _pmDvQuery);
    _pmDvFilter = m.filter;
    const f = m.filter, q = _pmDvQuery.trim();
    const proj = _pmActiveProject || {};
    const project = proj.projectName || proj.clientName || '';
    const money = n => _esc(_fmt(n));

    // Period menu — the same choices as the Overview's range menu.
    const opts = [['all', 'All time', ''], ['month', 'This month', ''], ['latest', 'This week', ''], ['last4', 'Last 4 weeks', '']]
        .concat(_pmOvWeekGroups().map(ws => ['wk:' + ws, _pmWeekOfMonthLabel(ws), _pmWeekRangeLabel(ws)]));
    const menu = opts.map(([v, l, h]) =>
        `<button type="button" role="menuitemradio" aria-checked="${v === mode}" class="pmc-dd-opt" onclick="pmDvPickRange('${_esc(v)}')"><span>${_esc(l)}</span>${h ? `<span class="h">${_esc(h)}</span>` : ''}</button>`).join('');
    const dropdown = `<div class="pmc-dd" id="pm-dv-dd">
        <button type="button" class="pmc-btn" id="pm-dv-dd-btn" aria-haspopup="menu" aria-expanded="false" onclick="pmDvToggleRange(event)">Period: ${_esc(rangeLabel)}${PM_DV_SVG.caret}</button>
        <div class="pmc-dd-menu" id="pm-dv-dd-menu" role="menu" aria-label="Period">${menu}</div>
      </div>`;
    const downloadBtn = `<button type="button" class="pmc-btn" id="pm-dv-download" onclick="pmDvDownload()"${_pmDvBusy ? ' disabled aria-busy="true"' : ''}>${PM_DV_SVG.download}${_pmDvBusy ? 'Preparing…' : 'Download PDF'}</button>`;
    const printBtn = `<button type="button" class="pmc-btn pmc-btn--primary" onclick="pmDvPrint()">${PM_DV_SVG.print}${isPhone ? 'Print' : 'Print report'}</button>`;

    // The five category boxes ARE the filter (phone: one list of rows).
    const catAmt = k => k === 'all' ? m.grand : m.cats[k].amount;
    const cats = isPhone
        ? `<div class="pmc-catlist" role="group" aria-label="Choose a cost category">` + PM_DV_KEYS.map(k => {
            const v = catAmt(k);
            const pct = k === 'all' ? (m.grand > 0 ? '100%' : '0%') : _pmDvPct(v, m.grand);
            return `<button type="button" class="pmc-catrow" aria-pressed="${k === f}" onclick="pmDvSetFilter('${k}')"><span>${_esc(_pmDvCatName(k))}</span><span class="p">${pct}</span><span class="a">${money(v)}</span></button>`;
        }).join('') + `</div>`
        : `<div class="pmc-cats" role="group" aria-label="Choose a cost category">` + PM_DV_KEYS.map(k => {
            const v = catAmt(k);
            const sub = k === 'all' ? 'Everything spent' : _pmDvPct(v, m.grand) + ' of all costs';
            const w = k === 'all' ? (m.grand > 0 ? '100%' : '0%') : _pmDvBarW(v, m.grand);
            return `<button type="button" class="pmc-cat" aria-pressed="${k === f}" onclick="pmDvSetFilter('${k}')">
                <span class="pmc-cat-name">${_esc(_pmDvCatName(k))}</span>
                <span class="pmc-cat-amt">${money(v)}</span>
                <span class="pmc-cat-sub">${sub}</span>
                <span class="pmc-cat-bar" aria-hidden="true"><span style="width:${w}"></span></span>
              </button>`;
        }).join('') + `</div>`;

    // Receipt links: "View" (then "2", "3"…) in the table; "Receipt" on a phone.
    const receipts = (e, phone) => {
        const urls = (typeof _pmEntryReceiptList === 'function' ? _pmEntryReceiptList(e.entry) : [])
            .map(r => r.url || r.dataUrl)
            .filter(u => u && /^(https?:|data:image\/|blob:)/i.test(u));
        if (!urls.length) return phone ? '' : '<span class="pmc-none" aria-label="No receipt">—</span>';
        return urls.map((u, i) => {
            const label = phone ? (urls.length > 1 ? 'Receipt ' + (i + 1) : 'Receipt') : (i === 0 ? 'View' : String(i + 1));
            const aria = urls.length > 1 ? `Receipt ${i + 1} of ${urls.length}` : 'View receipt';
            return `<a href="${_esc(u)}" target="_blank" rel="noopener" aria-label="${aria}">${label}</a>`;
        }).join(phone ? ' ' : '<span class="pmc-sep" aria-hidden="true"> · </span>');
    };
    const tag = e => f === 'all' ? `<span class="pmc-tag">${_esc(_pmDvCatName(e.cat))}</span>` : '';

    const name = _pmDvCatName(f);
    const heading = f === 'all' ? 'All entries' : name + ' entries';
    const totalLabel = (f === 'all' ? 'All costs total' : name + ' total') + (q ? ', search results' : '');
    const sub = m.shownCount
        ? _pmDvCountText(m.shownCount, m.days.length) + (q ? (m.shownCount === 1 ? ' matches' : ' match') + ' your search' : ', newest first')
        : (q ? 'No matches' : 'Nothing recorded yet');
    const emptyMsg = q ? 'No entries match your search.' : 'No entries in this period yet.';

    let list;
    if (isPhone) {
        list = m.days.map(day => `<div class="pmc-pday">
            <div class="pmc-pday-head"><span class="pmc-date">${_esc(_pmDvDateLabel(day.date))}</span> ${_esc(_pmDvWeekday(day.date))}</div>
            ${day.entries.map(e => `<div class="pmc-prow"><div class="pmc-pdesc">${_esc(e.details || '—')} ${receipts(e, true)}${tag(e)}</div><div class="pmc-pamt">${money(e.amount)}</div></div>`).join('')}
            ${day.entries.length > 1 ? `<div class="pmc-pdaytot"><span>Day total</span><span>${money(day.total)}</span></div>` : ''}
          </div>`).join('')
            + `<div class="pmc-ptotal"><span>${_esc(totalLabel)}</span><span>${money(m.shownTotal)}</span></div>`;
    } else {
        let body = '';
        m.days.forEach(day => day.entries.forEach((e, i) => {
            const first = i === 0, last = i === day.entries.length - 1;
            const dateCell = first
                ? `<span class="pmc-date">${_esc(_pmDvDateLabel(day.date))}</span> <span class="pmc-wd">${_esc(_pmDvWeekday(day.date))}</span>` : '';
            body += `<tr${first ? ' class="pmc-ds"' : ''}><td>${dateCell}</td><td>${_esc(e.details || '—')}${tag(e)}</td>`
                + `<td class="pmc-rc">${receipts(e, false)}</td><td class="r">${money(e.amount)}</td>`
                + `<td class="r pmc-daytot">${last ? money(day.total) : ''}</td></tr>`;
        }));
        list = `<div class="pmc-tablewrap"><table class="pmc-ledger">
            <colgroup><col style="width:24%"><col style="width:32%"><col style="width:12%"><col style="width:16%"><col style="width:16%"></colgroup>
            <thead><tr><th scope="col">Date</th><th scope="col">Description</th><th scope="col">Receipt</th><th scope="col" class="r">Amount</th><th scope="col" class="r">Day total</th></tr></thead>
            <tbody>${body}</tbody>
            <tfoot><tr><td colspan="4">${_esc(totalLabel)}</td><td class="r pmc-grand">${money(m.shownTotal)}</td></tr></tfoot>
          </table></div>`;
    }

    const search = `<label class="pmc-search">${PM_DV_SVG.search}<input id="pm-dv-search" type="search" aria-label="Search entries" placeholder="Search a name or amount" value="${_esc(_pmDvQuery)}" oninput="pmDvSearch(this.value)">${q ? '<button type="button" class="pmc-clear" onclick="pmDvClearSearch()">Clear</button>' : ''}</label>`;

    root.innerHTML = `<div class="pmc${isPhone ? ' pmc--phone' : ''}">
      <div class="pmc-top">
        <div>
          <button type="button" class="pmc-back" onclick="pmOvCloseDataview()">${PM_DV_SVG.back}Back to overview</button>
          <h1 class="pmc-h1">Project costs</h1>
          ${project ? `<div class="pmc-project">${_esc(project)}</div>` : ''}
        </div>
        <div class="pmc-actions">${dropdown}${downloadBtn}${printBtn}</div>
      </div>
      ${cats}
      <section class="pmc-panel" aria-label="${_esc(heading)}">
        <div class="pmc-panel-head">
          <div><h2 class="pmc-h2">${_esc(heading)}</h2><div class="pmc-sub">${_esc(sub)}</div></div>
          ${search}
        </div>
        ${m.shownCount ? list : `<div class="pmc-empty">${emptyMsg}</div>`}
      </section>
    </div>`;
}

// Return from the Project costs sub-page to the overview without re-fetching it.
window.pmOvCloseDataview = function() {
    document.querySelectorAll('.pm-ws-panel').forEach(p => p.classList.remove('active'));
    const ov = document.getElementById('ws-panel-overview');
    if (ov) ov.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'auto' });
};

// Category boxes. The page is redrawn, so put the keyboard back on the box
// that was pressed.
window.pmDvSetFilter = function(key) {
    _pmDvFilter = PM_DV_KEYS.indexOf(key) >= 0 ? key : 'all';
    _pmDvRender();
    const root = document.getElementById('pm-ov-dataview-root');
    const on = root && root.querySelector('[aria-pressed="true"]');
    if (on) { try { on.focus({ preventScroll: true }); } catch (_) { on.focus(); } }
};

// Live search — re-render, then restore focus + caret to the search box.
window.pmDvSearch = function(v) {
    _pmDvQuery = v;
    _pmDvRender();
    const el = document.getElementById('pm-dv-search');
    if (el) { el.focus(); const n = el.value.length; try { el.setSelectionRange(n, n); } catch (_) {} }
};
window.pmDvClearSearch = function() {
    _pmDvQuery = '';
    _pmDvRender();
    const el = document.getElementById('pm-dv-search');
    if (el) el.focus();
};

// What Print report and Download PDF both show: the page as it is now
// (period, category and search) and the words around it.
function _pmDvReportNow() {
    const menu = document.getElementById('pm-dv-dd-menu');
    if (menu) menu.style.display = 'none';
    const sel  = document.getElementById('pm-ov-range');
    const mode = sel ? sel.value : 'all';
    const proj = _pmActiveProject || {};
    return {
        m: _pmDvModel(_pmOvFilterBills(mode), _pmDvFilter, _pmDvQuery),
        ctx: {
            project:    proj.projectName || proj.clientName || '',
            branch:     CompanyBranch.is(proj),
            rangeLabel: _pmDvRangeLabel(mode),
            isAllTime:  mode === 'all',
            printed:    new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' }),
            logo:       window.location.origin + '/assets/images/DACS-TRANSPARENT.png',
        },
    };
}

// Print report — the formal A4 report in its own window. Nothing on the page
// itself is printed.
window.pmDvPrint = function() {
    const r = _pmDvReportNow();
    const w = window.open('', '_blank', 'width=900,height=1180');
    if (!w) { _pmToast('Please allow pop-ups to print the report.', true); return; }
    w.document.write(_pmDvReportHtml(r.m, r.ctx));
    w.document.close();
};

// Download PDF — the same report saved as a PDF file, no print dialog. Drawn in
// a hidden same-origin frame so the office's own styles never touch it, laid
// out on A4 sheets by _pmDvPaginate, and each sheet turned into one PDF page by
// html2pdf.js (the library and URL the petty cash and receipt PDFs use). One
// canvas per sheet: one tall picture of a long report passes the browser's
// canvas limit on a phone and comes out blank. Nothing is saved or sent.
const PM_DV_HTML2PDF = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
function _pmDvWithin(p, ms) {
    let timer;
    return Promise.race([
        Promise.resolve(p).finally(() => clearTimeout(timer)),
        new Promise((ok, no) => { timer = setTimeout(() => no(new Error('PDF_TIMEOUT')), ms); }),
    ]);
}
function _pmDvSetBusy(on) {
    _pmDvBusy = on;
    const b = document.getElementById('pm-dv-download');
    if (!b) return;
    b.disabled = on;
    if (on) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy');
    b.innerHTML = PM_DV_SVG.download + (on ? 'Preparing…' : 'Download PDF');
}
window.pmDvDownload = async function() {
    if (_pmDvBusy) return;
    const r = _pmDvReportNow();
    const p = _pmDvReportParts(r.m, r.ctx);
    const name = _pmDvFileName(r.m, r.ctx.project, _pmDateStr(new Date()));
    _pmDvSetBusy(true);
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('tabindex', '-1');
    frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${PM_DV_PDF_W}px;height:${PM_DV_PDF_H}px;border:0`;
    const loaded = new Promise(ok => frame.addEventListener('load', ok, { once: true }));
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${PM_DV_REPORT_FONT}">`
        + `<style>${PM_DV_REPORT_CSS}${PM_DV_PDF_CSS}</style></head><body><div class="pdf-measure"></div><div class="pdf-out"></div></body></html>`;
    document.body.appendChild(frame);
    try {
        await _pmDvWithin(loaded, 15000);
        const win = frame.contentWindow, doc = frame.contentDocument;

        // Measured and drawn in the same font: IBM Plex Sans once loaded (with
        // the peso sign); if it does not load in time, Helvetica for both, so
        // no row is cut off.
        const weights = ['400', '500', '600', '700'];
        let fontOk = false;
        try {
            await _pmDvWithin(Promise.all(weights.map(w => doc.fonts.load(w + " 14px 'IBM Plex Sans'", 'Aa₱'))), 8000);
            fontOk = weights.every(w => doc.fonts.check(w + " 14px 'IBM Plex Sans'", 'Aa₱'));
        } catch (_) { fontOk = false; }
        if (!fontOk) doc.body.classList.add('nofont');

        // Measure every piece at the sheet's content width.
        const measure = doc.querySelector('.pdf-measure');
        const rows = p.days ? r.m.days.map((d, i) => p.dayHtml(i)).join('') : p.empty;
        measure.innerHTML = `<div class="mh">${p.head}</div>${p.tableOpen}${rows}${p.total}</table><div class="mc">${p.close}</div>`;
        const imgs = [].slice.call(measure.querySelectorAll('img'));
        await _pmDvWithin(Promise.all(imgs.map(im => im.complete ? 0 : new Promise(ok => { im.onload = im.onerror = ok; }))), 8000).catch(() => {});
        const hOf = el => (el ? Math.ceil(el.getBoundingClientRect().height) : 0);
        const tot = hOf(measure.querySelector('tbody.tot')) + (p.days ? 0 : hOf(measure.querySelector('tbody:not(.tot):not(.day)')));
        const heights = {
            head:  hOf(measure.querySelector('.mh')),
            thead: hOf(measure.querySelector('thead')),
            total: tot,
            close: hOf(measure.querySelector('.mc')) + 44,     // the spacer's least height
            rows:  [].slice.call(measure.querySelectorAll('tbody.day')).map(tb => [].slice.call(tb.rows).map(hOf)),
        };
        const sheets = _pmDvPaginate(heights, PM_DV_PDF_USABLE);
        measure.remove();
        const out = doc.querySelector('.pdf-out');
        out.innerHTML = sheets.map((s, n) => _pmDvSheetHtml(p, s, n + 1, sheets.length)).join('');

        if (!win.html2pdf) {
            await _pmDvWithin(new Promise((ok, no) => {
                const s = doc.createElement('script');
                s.src = PM_DV_HTML2PDF;
                s.onload = () => (win.html2pdf ? ok() : no(new Error('PDF_LIBRARY')));
                s.onerror = () => no(new Error('PDF_LIBRARY'));
                doc.head.appendChild(s);
            }), 30000);
        }
        const els = [].slice.call(out.querySelectorAll('.pdf-sheet'));
        let worker = win.html2pdf().set({
            margin: 0,
            filename: name,
            image: { type: 'jpeg', quality: 0.95 },
            html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
            pagebreak: { mode: [], before: [], after: [], avoid: [] },
        }).from(els[0]).toPdf();
        els.slice(1).forEach(el => {
            worker = worker.get('pdf').then(pdf => { pdf.addPage(); }).from(el).toContainer().toCanvas().toPdf();
        });
        const blob = await worker.outputPdf('blob');

        // Saved from this page (not the frame), so the browser treats it as a
        // normal download.
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
        console.error('Project costs PDF', e);
        _pmToast('Could not make the PDF. Check the internet connection and try again.', true);
    } finally {
        frame.remove();
        _pmDvSetBusy(false);
    }
};

// Open/close the Period menu (Escape or a click outside closes it).
window.pmDvToggleRange = function(ev) {
    if (ev) ev.stopPropagation();
    const dd   = document.getElementById('pm-dv-dd');
    const menu = document.getElementById('pm-dv-dd-menu');
    const btn  = document.getElementById('pm-dv-dd-btn');
    if (!dd || !menu) return;
    function close() {
        menu.style.display = 'none';
        if (btn) btn.setAttribute('aria-expanded', 'false');
        document.removeEventListener('click', onDoc);
        document.removeEventListener('keydown', onKey);
    }
    function onDoc(e) { if (!dd.contains(e.target)) close(); }
    function onKey(e) { if (e.key === 'Escape') { close(); if (btn) btn.focus(); } }
    if (menu.style.display === 'block') { close(); return; }
    menu.style.display = 'block';
    if (btn) btn.setAttribute('aria-expanded', 'true');
    const cur = menu.querySelector('[aria-checked="true"]') || menu.querySelector('button');
    if (cur) cur.focus();
    setTimeout(() => { document.addEventListener('click', onDoc); document.addEventListener('keydown', onKey); }, 0);
};

// Pick a period: update the shared input, keep the overview in sync, re-render.
window.pmDvPickRange = function(val) {
    const input = document.getElementById('pm-ov-range');
    if (input) input.value = val;
    const ovLbl = document.getElementById('pm-ov-dd-label');
    if (ovLbl) ovLbl.textContent = _pmDvRangeLabel(val);
    if (typeof pmOvApplyRange === 'function') pmOvApplyRange();
    _pmDvRender();
};

// ══════════════════════════════════════════════════════════
// 0. CONSTRUCTION PROJECTS (CRUD)
// ══════════════════════════════════════════════════════════

// The DAC'S loading screen (js/dacs-loader.js — WorkMate's "the house builds"
// start-up screen) while the cards load. It never delays the cards: they replace
// it the moment they are ready. Plain text if the loader script did not load.
// Returns { stop() }. Spec: docs/superpowers/specs/2026-12-11-pm-dacs-loader-design.md
function _pmShowGridLoader(grid) {
    if (window.DacsLoader && typeof window.DacsLoader.mount === 'function') {
        return window.DacsLoader.mount(grid, { title: 'Project Management', status: 'Loading projects…' });
    }
    grid.innerHTML = '<div class="pm-cards-empty">Loading projects…</div>';
    return { stop() {} };
}

async function _pmLoadProjectsList() {
    const grid = document.getElementById('pm-cards-grid');
    if (!grid) return;
    const loader = _pmShowGridLoader(grid);
    try {
        const snap = await db.collection('constructionProjects').orderBy('clientName').get();
        _pmProjects = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        // Pending Expense-Inbox receipts per project → the "to encode" mark on
        // each card. One batched read; never let it block or break the grid.
        const inboxCounts = (async () => {
            try {
                const inboxSnap = await db.collection('expenseInbox')
                    .where('system', '==', 'pm').where('status', '==', 'pending').get();
                const counts = {};
                inboxSnap.docs.forEach(d => {
                    const pid = (d.data() || {}).pmProjectId;
                    if (pid) counts[pid] = (counts[pid] || 0) + 1;
                });
                _pmProjects.forEach(p => { p._inboxPending = counts[p.id] || 0; });
            } catch (e) {
                console.warn('PM: inbox counts failed', e.message || e);
            }
        })();
        // Every card's partner account in ONE read (see _pmPartnerProfiles).
        const partners = _pmPartnerProfiles(_pmProjects);
        // Each project's last work day (the grid's order and groups), one read.
        const lastWork = _pmLastWorkDays().then(days => { _pmLastBillDays = days; });
        // What our own branches cost so far (js/company-branch.js), one read for all of them.
        const branchSpent = _pmBranchSpent(_pmProjects).then(spent => { _pmBranchSpentBy = spent; });
        // The inbox counts, the partner accounts, the bill dates and each card's
        // progress are independent: run them side by side, never one after another.
        await Promise.all([inboxCounts, lastWork, branchSpent, ..._pmProjects.map(p => _pmComputeProjectMetrics(p, partners))]);
        _pmRenderProjectCards(_pmProjects);
        _pmWatchInboxCounts();   // keep the "to encode" marks live from here on
    } catch(e) {
        grid.innerHTML = `<div class="pm-cards-empty">Error loading projects: ${_esc(e.message)}</div>`;
    } finally {
        loader.stop();
    }
}

// The partner accounts for many project cards, in ONE read. Resolves to a
// function: project → that project's account rows.
//
// Current flow: the partner signs ONE Partnership Agreement at first login
// (profiles.partner_agreement_*); the per-project partnerAgreements row is the
// legacy flow. Each card used to look its partner up on its own — but projects
// usually share one partner email, and the browser runs identical requests one
// after another: 12 cards = 12 queued lookups, ~2.5 s on every open (measured
// 11 Dec 2026). Matching is unchanged: the exact (trimmed) email first, its
// lowercase only when no exact row exists. A failed read gives no rows, so the
// cards say "Partner: pending" and the grid still shows. Never rejects.
const _pmPartnerEmail = p => ((p.partnerEmail || p.clientEmail) || '').trim();
async function _pmPartnerProfiles(projects) {
    const emails = new Set();
    (projects || []).forEach(p => {
        const e = _pmPartnerEmail(p);
        if (e) { emails.add(e); emails.add(e.toLowerCase()); }
    });
    let rows = [];
    if (emails.size) {
        try {
            const s = await db.collection('constructionClientUsers').where('email', 'in', [...emails]).get();
            rows = (s.docs || []).map(d => d.data());
        } catch (e) {
            console.warn('PM: partner accounts read failed', e.message || e);
        }
    }
    return p => {
        const e = _pmPartnerEmail(p);
        if (!e) return [];
        let found = rows.filter(r => r.email === e);
        if (!found.length && e !== e.toLowerCase()) found = rows.filter(r => r.email === e.toLowerCase());
        return found;
    };
}

// Compute card metrics (progress %) from the project's milestones. Mutates the
// project object with `_m`. (Balance due, This Friday and the On track / Overdue
// badge measured the weekly Friday request, removed on 18 Nov 2026.)
// `partners` is the grid's shared _pmPartnerProfiles() read; a card on its own
// looks up just its partner.
// Any failure falls back to safe zeros so one bad project never blanks the grid.
async function _pmComputeProjectMetrics(p, partners) {
    const m = { progressPct: 0 };
    p._m = m;
    try {
        const [msSnap, paSnap, ppRows] = await Promise.all([
            db.collection('constructionProjects').doc(p.id).collection('milestones').get(),
            db.collection('constructionProjects').doc(p.id).collection('partnerAgreements').get()
                .catch(() => ({ docs: [] })),   // never break the card if this read fails
            (partners || _pmPartnerProfiles([p])).then(partnerOf => partnerOf(p)).catch(() => [])
        ]);

        // Partner agreement — legacy per-project row (old flow)…
        const paDocs = (paSnap.docs || []).map(d => ({ id: d.id, ...d.data() }));
        p._partner = paDocs.length
            ? paDocs.sort((a, b) => (_pmTsMs(b.acceptedAt) - _pmTsMs(a.acceptedAt)))[0]
            : null;
        // …and the current profile-level Partnership Agreement.
        p._partnerProfile = (ppRows || []).find(x => x.partnerAgreementAccepted === true) || null;

        // Progress: weighted by `percentage` of completed milestones; fall back to count.
        const ms = msSnap.docs.map(d => d.data());
        if (ms.length) {
            const hasPct = ms.some(x => x.percentage != null && x.percentage !== '' && !isNaN(x.percentage));
            if (hasPct) {
                m.progressPct = ms.filter(x => x.status === 'completed')
                    .reduce((s, x) => s + (Number(x.percentage) || 0), 0);
            } else {
                const done = ms.filter(x => x.status === 'completed').length;
                m.progressPct = Math.round(done / ms.length * 100);
            }
            m.progressPct = Math.max(0, Math.min(100, Math.round(m.progressPct)));
        }
    } catch(e) {
        console.warn('PM: metrics failed for', p.id, e.message);
    }
    return p;
}

// ── Expense-Inbox "to encode" mark on the project cards ──────────────
// The badge is ALWAYS rendered (hidden while the count is 0) so the realtime
// watcher below can update it in place — re-rendering the whole grid on every
// inbox change would fight with whatever the user is doing on the page.
// Styling is the shared .rm Receipt Mark component in admin-renovation.css
// ("Mark Features.dc.html" → 1a). The inbox glyph replaces the old 📥 emoji so
// it renders identically on every OS; the count lives in its own text node so
// the updater can rewrite it with textContent and never touch the markup.
const _PM_INBOX_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>';

function _pmInboxBadgeHtml(n) {
    const c  = Number(n) || 0;
    const tip = c > 0 ? `${c} receipt${c === 1 ? '' : 's'} waiting in the Expense Inbox` : '';
    return `<span class="rm rm-label" data-pm-inbox title="${_esc(tip)}"${c > 0 ? '' : ' hidden'}>`
         + _PM_INBOX_ICON
         + `<span data-pm-inbox-n>${c} to encode</span></span>`;
}

function _pmApplyInboxCounts(counts) {
    (_pmProjects || []).forEach(p => { p._inboxPending = counts[p.id] || 0; });
    const grid = document.getElementById('pm-cards-grid');
    if (!grid) return;
    grid.querySelectorAll('[data-pm-id]').forEach(card => {
        const n = counts[card.getAttribute('data-pm-id')] || 0;
        const b = card.querySelector('[data-pm-inbox]');
        if (!b) return;
        const was  = Number(b.getAttribute('data-pm-inbox-was')) || 0;
        const seen = b.hasAttribute('data-pm-inbox-was');
        const t = b.querySelector('[data-pm-inbox-n]');
        if (t) t.textContent = `${n} to encode`;
        b.title = n > 0 ? `${n} receipt${n === 1 ? '' : 's'} waiting in the Expense Inbox` : '';
        b.hidden = n === 0;
        // Pulse only on a real increase, never on the first paint after render.
        if (seen && n > was) {
            b.classList.remove('rm-new');
            void b.offsetWidth;
            b.classList.add('rm-new');
        } else if (n === 0) {
            b.classList.remove('rm-new');
        }
        b.setAttribute('data-pm-inbox-was', n);
    });
    _pmApplyFilterInboxCounts(grid, counts);
}

// Live pending counts. Subscribed once per page; the snapshot fires immediately
// with current data and again on every share / mark-done, so the card marks stay
// in step with the panels without a reload.
let _pmInboxUnsub = null;
function _pmWatchInboxCounts() {
    if (_pmInboxUnsub || typeof db === 'undefined') return;
    try {
        _pmInboxUnsub = db.collection('expenseInbox')
            .where('system', '==', 'pm').where('status', '==', 'pending')
            .onSnapshot(snap => {
                const counts = {};
                snap.docs.forEach(d => {
                    const pid = (d.data() || {}).pmProjectId;
                    if (pid) counts[pid] = (counts[pid] || 0) + 1;
                });
                _pmApplyInboxCounts(counts);
            }, e => console.warn('PM: inbox watch', e.message || e));
    } catch (e) {
        console.warn('PM: inbox watch', e.message || e);
    }
}

// ── Last work day & groups ───────────────────────────────────────────
// Spec: docs/superpowers/specs/2026-12-11-pm-projects-active-groups-design.md
// The grid shows the projects being worked on now first. A project's LAST WORK
// DAY is its latest daily bill date (weekly_bills.week_ending_date, one row per
// day); with no bills yet, the day it was created. When a bill was typed in,
// payments and receipts do not count: a late entry never revives an idle job.
//   Active      not closed out, last work day within PM_IDLE_DAYS
//   Not active  not closed out, older than that
//   Completed   status completed or terminated
// The owner approved a redesign the same day (canvas "Construction Projects
// redesign"): filter buttons and a search box replace the two folded bars, and
// the page opens on Active. Every card is always in the page; a filter or a
// search only hides cards, so the live "to encode" marks reach every card.
// DISPLAY ONLY: nothing here writes a project, its status or anything else.
const PM_IDLE_DAYS  = 30;
const PM_QUIET_DAYS = 14;   // Active, but no work for longer than this → "Quiet"
let _pmLastBillDays = {};   // { projectId: 'YYYY-MM-DD' } from the last grid load
let _pmGridView = { filter: 'active', q: '' };   // this page visit only

// Local 'YYYY-MM-DD' — built from local parts (PH is UTC+8; a UTC slice rolls
// the day back).
function _pmDayKey(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    if (isNaN(d)) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function _pmDayUtc(key) {
    const [y, m, d] = String(key).split('-').map(Number);
    return Date.UTC(y, m - 1, d);
}
function _pmDaysBetween(fromKey, toKey) {
    return Math.round((_pmDayUtc(toKey) - _pmDayUtc(fromKey)) / 86400000);
}
// 'Dec 10' (year added when it is not this year), from a day key.
function _pmDayShort(key) {
    const [y, m, d] = String(key).split('-').map(Number);
    return _pmTsDateShort(new Date(y, m - 1, d));
}

// Every project's latest daily bill date, in one narrow read: two columns,
// paged so a long history is never cut at the server's 1,000-row page.
// Never rejects: a failed read gives {} and every card falls back to the day
// it was created.
async function _pmLastWorkDays() {
    const sb = window.sbClient;
    const days = {};
    if (!sb || typeof sb.from !== 'function') return days;
    const PAGE = 1000;
    try {
        for (let from = 0; ; from += PAGE) {
            const { data, error } = await sb.from('weekly_bills')
                .select('project_id, week_ending_date')
                .order('id', { ascending: true })
                .range(from, from + PAGE - 1);
            if (error) throw new Error(error.message || 'read failed');
            const rows = data || [];
            rows.forEach(r => {
                const day = String(r.week_ending_date || '').slice(0, 10);
                if (!r.project_id || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
                if (!days[r.project_id] || day > days[r.project_id]) days[r.project_id] = day;
            });
            if (rows.length < PAGE) break;
        }
    } catch (e) {
        console.warn('PM: last work days read failed', e.message || e);
        return {};
    }
    return days;
}

// What each company branch cost so far, by the shared cost rule (PMShare.directCost):
// { projectId: pesos }. ONE read for all branches together, paged like the read above;
// none at all without a branch, and none for staff, who are not shown the figure.
// Never rejects: null means it could not be read, and the card says "Not available".
let _pmBranchSpentBy = {};
async function _pmBranchSpent(projects) {
    const ids = CompanyBranch.branches(projects).map(p => p.id);
    if (!ids.length || window.currentUserRole === 'staff') return {};
    const bills = {};
    ids.forEach(id => { bills[id] = []; });
    const PAGE = 1000;
    try {
        for (let from = 0; ; from += PAGE) {
            const { data, error } = await window.sbClient.from('weekly_bills')
                .select('project_id, labor, materials, management_fee, grand_total, direct_cost_total')
                .in('project_id', ids)
                .order('id', { ascending: true })
                .range(from, from + PAGE - 1);
            if (error) throw new Error(error.message || 'read failed');
            const rows = data || [];
            rows.forEach(r => {
                if (bills[r.project_id]) bills[r.project_id].push({
                    labor: r.labor, materials: r.materials, managementFee: r.management_fee,
                    grandTotal: r.grand_total, directCostTotal: r.direct_cost_total });
            });
            if (rows.length < PAGE) break;
        }
    } catch (e) {
        console.warn('PM: branch costs read failed', e.message || e);
        return null;
    }
    return Object.fromEntries(ids.map(id => [id, window.PMShare.directCost(bills[id])]));
}
// The mark on every screen that shows a branch.
const _pmBranchTag = () => '<span class="pm-branch-tag">Company branch</span>';

// Sort the projects into the three groups. Sets p._lastWork = { day, fromBills }
// for the card line; changes nothing else.
function _pmGroupProjects(projects, todayKey, lastBillDays) {
    const bills = lastBillDays || {};
    const active = [], idle = [], done = [];
    (projects || []).forEach(p => {
        const billDay = bills[p.id] || '';
        const day = billDay || _pmDayKey(_pmTsMs(p.createdAt));
        p._lastWork = { day, fromBills: !!billDay };
        if (p.status === 'completed' || p.status === 'terminated') done.push(p);
        else if (day && _pmDaysBetween(day, todayKey) > PM_IDLE_DAYS) idle.push(p);
        else active.push(p);
    });
    const byName = (a, b) => (a.clientName || '').localeCompare(b.clientName || '')
                          || (a.projectName || '').localeCompare(b.projectName || '');
    // Newest day first; a project with no day at all goes last.
    const byDay = (a, b) => (b._lastWork.day || '').localeCompare(a._lastWork.day || '') || byName(a, b);
    active.sort(byDay);
    idle.sort(byDay);
    done.sort((a, b) => (_pmTsMs(b.terminatedAt) - _pmTsMs(a.terminatedAt)) || byDay(a, b));
    return { active, idle, done };
}

// ── Filters and search ──
// Search looks through ALL projects, whatever filter is picked: someone typing
// a name expects to find it even if the job is finished.
function _pmFilterDefs() {
    return [
        { key: 'active', label: 'Active' },
        { key: 'idle',   label: `No work in ${PM_IDLE_DAYS} days` },
        { key: 'done',   label: 'Completed' },
        { key: 'branch', label: 'Branches' },     // whatever their status
        { key: 'all',    label: 'All' },
    ];
}
function _pmSearchText(p) {
    return [p.projectName, p.clientName, p.address].filter(Boolean).join(' ').toLowerCase();
}
function _pmGridQuery(view) {
    return String((view || _pmGridView).q || '').trim().toLowerCase();
}
function _pmCardShown(group, text, view, branch) {
    const v = view || _pmGridView;
    const q = _pmGridQuery(v);
    if (q) return String(text || '').includes(q);
    if (group === 'other') return false;   // in another year: only a search finds it
    return v.filter === 'all' || (v.filter === 'branch' ? !!branch : v.filter === group);
}
function _pmGridResultText(n, view) {
    const v = view || _pmGridView;
    const word = n === 1 ? 'project' : 'projects';
    const q = String(v.q || '').trim();
    if (q) return `${n} ${word} found for “${q}” in all projects`;
    switch (v.filter) {
        case 'idle': return `Showing ${n} ${word} with no work in the last ${PM_IDLE_DAYS} days`;
        case 'done': return `Showing ${n} completed ${word} · most recently closed first`;
        case 'branch': return `Showing ${n} company ${n === 1 ? 'branch' : 'branches'}`;
        case 'all':  return `Showing all ${n} ${word}`;
        default:     return `Showing ${n} active ${word} · most recent work first`;
    }
}
// What the empty box says when nothing is shown.
function _pmGridEmpty(view) {
    const q = String((view || _pmGridView).q || '').trim();
    if (q) return { title: `No project matches “${q}”`, sub: 'Check the spelling, or clear the search.', clear: true };
    return { title: 'No active projects', sub: `None has had work in the last ${PM_IDLE_DAYS} days. Pick another button above to see the rest.`, clear: false };
}
// Show / hide the cards for the current filter and search, and keep the
// buttons, the result line and the empty box in step. No re-render, so the
// search box keeps its focus while typing.
function _pmApplyGridView(grid) {
    if (!grid) return;
    const view = _pmGridView;
    const searching = !!_pmGridQuery(view);
    let n = 0;
    grid.querySelectorAll('[data-pm-card]').forEach(c => {
        const show = _pmCardShown(c.getAttribute('data-pm-group'), c.getAttribute('data-pm-text') || '', view, c.getAttribute('data-pm-branch') === '1');
        c.hidden = !show;
        if (show) n++;
    });
    grid.querySelectorAll('[data-pm-filter]').forEach(b => {
        const on = !searching && b.getAttribute('data-pm-filter') === view.filter;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', String(on));
    });
    const res = grid.querySelector('[data-pm-result]');
    if (res) res.textContent = _pmGridResultText(n, view);
    const box = grid.querySelector('[data-pm-empty]');
    if (box) {
        const e = _pmGridEmpty(view);
        box.hidden = n > 0;
        const t = box.querySelector('[data-pm-empty-title]');
        const s = box.querySelector('[data-pm-empty-sub]');
        const c = box.querySelector('[data-pm-clear-search]');
        if (t) t.textContent = e.title;
        if (s) s.textContent = e.sub;
        if (c) c.hidden = !e.clear;
    }
}
// The receipts waiting in a group the page is not showing, on its filter
// button, so a hidden card's to-do still shows (kept live with the cards).
function _pmFilterInboxHtml(group, n) {
    const c = Number(n) || 0;
    const tip = c > 0 ? `${c} receipt${c === 1 ? '' : 's'} waiting in the Expense Inbox` : '';
    return `<span class="rm rm-label" data-pm-filter-inbox="${group}" title="${_esc(tip)}"${c > 0 ? '' : ' hidden'}>`
         + _PM_INBOX_ICON
         + `<span data-pm-filter-inbox-n>${c} to encode</span></span>`;
}
function _pmApplyFilterInboxCounts(grid, counts) {
    grid.querySelectorAll('[data-pm-filter-inbox]').forEach(b => {
        const group = b.getAttribute('data-pm-filter-inbox');
        let n = 0;
        grid.querySelectorAll(`[data-pm-card][data-pm-group="${group}"]`).forEach(c => { n += counts[c.getAttribute('data-pm-id')] || 0; });
        const t = b.querySelector('[data-pm-filter-inbox-n]');
        if (t) t.textContent = `${n} to encode`;
        b.title  = n > 0 ? `${n} receipt${n === 1 ? '' : 's'} waiting in the Expense Inbox` : '';
        b.hidden = n === 0;
    });
}

// ── What each card and the summary say ──
// The status line, in plain words, from the last work day.
function _pmCardStatus(p, group, todayKey) {
    const lw = p._lastWork || {};
    if (group === 'done') {
        const when = _pmTsMs(p.terminatedAt) ? ' · closed ' + _pmTsDateShort(p.terminatedAt) : '';
        return p.status === 'terminated'
            ? { tone: 'gray', text: 'Terminated' + when }
            : { tone: 'done', text: 'Completed' + when };
    }
    if (!lw.day) return { tone: 'gray', text: 'No work recorded yet' };
    if (!lw.fromBills) return { tone: 'gray', text: 'Not started · added ' + _pmDayShort(lw.day) };
    if (group === 'idle') return { tone: 'gray', text: 'No work since ' + _pmDayShort(lw.day) };
    const n = Math.max(0, _pmDaysBetween(lw.day, todayKey));
    const ago = n === 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago';
    return n > PM_QUIET_DAYS
        ? { tone: 'quiet', text: 'Quiet · last work ' + ago }
        : { tone: 'working', text: 'Working · last work ' + ago };
}
// Monday of the week holding todayKey, as a day key (local parts).
function _pmWeekMonday(todayKey) {
    const [y, m, d] = String(todayKey).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
    return _pmDayKey(dt.getTime());
}
function _pmInitials(name) {
    const w = String(name || '').replace(/[^\p{L}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return '?';
    return ((w[0][0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}
// ₱845,000 for a whole amount; centavos only when there are some.
function _pmPesoWhole(n) {
    const v = Number(n) || 0;
    return Number.isInteger(v) ? '₱' + v.toLocaleString('en-PH') : _fmt(v);
}
// "Things that need a look" — only about Active projects. Each row may carry
// one button: an action the card already has (edit / open).
function _pmNeedsALook(groups, todayKey) {
    const counts = {};
    groups.active.forEach(p => { const k = p.projectName || p.clientName || ''; counts[k] = (counts[k] || 0) + 1; });
    const name = p => {
        const n = p.projectName || p.clientName || 'A project';
        return counts[n] > 1 && p.clientName && p.projectName ? `${n} (${p.clientName})` : n;
    };
    const rows = [];
    groups.active.forEach(p => {
        if (!(Number(p.budget) > 0) && !CompanyBranch.is(p)) rows.push({ id: p.id, html: `<b>${_esc(name(p))}</b> has no budget yet.`, action: 'edit', label: 'Add budget' });
    });
    groups.active.forEach(p => {
        const lw = p._lastWork || {};
        if (lw.day && !lw.fromBills) rows.push({ id: p.id, html: `<b>${_esc(name(p))}</b> has no work recorded since it was added on ${_esc(_pmDayShort(lw.day))}.`, action: 'open', label: 'Open project' });
    });
    const quiet = groups.active.filter(p => p._lastWork && p._lastWork.fromBills && _pmDaysBetween(p._lastWork.day, todayKey) > PM_QUIET_DAYS);
    if (quiet.length === 1) rows.push({ id: quiet[0].id, html: `<b>${_esc(name(quiet[0]))}</b> had no work in the last 2 weeks.`, action: 'open', label: 'Open project' });
    else if (quiet.length > 1) rows.push({ html: `<b>${quiet.length} projects</b> had no work in the last 2 weeks: ${quiet.map(p => _esc(name(p))).join(', ')}.` });
    return rows;
}
// ── end Last work day & groups ───────────────────────────────────────

// Small stroke icons for the cards (inline, so they never wait on lucide).
const _pmIco = (body, extra) => `<svg class="pmg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra || ''}>${body}</svg>`;
const _PMG_ICON = {
    pin:    _pmIco('<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
    user:   _pmIco('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>'),
    dots:   '<svg class="pmg-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
    pencil: _pmIco('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>'),
    trash:  _pmIco('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
    check:  _pmIco('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
    clock:  _pmIco('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    arrow:  _pmIco('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    alert:  _pmIco('<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17v.01"/>'),
    search: _pmIco('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
    chevron: _pmIco('<path d="m6 9 6 6 6-6"/>', ' data-chev'),
};

// Open or close a card's ⋯ menu (Edit / Delete). One open at a time.
function _pmCloseCardMenus(root, except) {
    (root || document).querySelectorAll('.pmg-menu-wrap.is-open').forEach(w => {
        if (w === except) return;
        w.classList.remove('is-open');
        const m = w.querySelector('.pmg-menu');
        const b = w.querySelector('[data-pm-action="menu"]');
        if (m) m.hidden = true;
        if (b) b.setAttribute('aria-expanded', 'false');
    });
}
function _pmToggleCardMenu(btn) {
    const wrap = btn.closest('.pmg-menu-wrap');
    if (!wrap) return;
    const open = !wrap.classList.contains('is-open');
    _pmCloseCardMenus(document, wrap);
    wrap.classList.toggle('is-open', open);
    const menu = wrap.querySelector('.pmg-menu');
    if (menu) menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open && menu) { const first = menu.querySelector('button'); if (first) first.focus(); }
}

function _pmYearStart(p) { return window.YearView.earliest(p.startDate, p.createdAt); }
function _pmYearEnd(p) { return p.status === 'completed' || p.status === 'terminated' ? p.terminatedAt : null; }
function _pmRenderProjectCards(allProjects) {
    const grid = document.getElementById('pm-cards-grid');
    if (!grid) return;
    // The year switch (js/year-view.js): the counts and groups are of the year picked;
    // the rest are drawn hidden so the search still looks through every year.
    const yv = window.YearView;
    const inYear = yv ? yv.split(allProjects, _pmYearStart, _pmYearEnd) : { shown: allProjects, hidden: [] };
    const projects = inYear.shown;
    const todayEl = document.getElementById('pmProjectsToday');
    if (todayEl) todayEl.textContent = new Date().toLocaleDateString('en-PH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    if (!allProjects.length) {
        grid.innerHTML = '<div class="pmg-empty"><p class="pmg-empty-title">No projects yet</p><p class="pmg-empty-sub">Press <strong>New project</strong> above to add your first one.</p></div>';
        return;
    }
    const todayKey = _pmDayKey(Date.now());
    const groups = _pmGroupProjects(projects, todayKey, _pmLastBillDays);
    const branchCount = CompanyBranch.branches(projects).length;
    if (_pmGridView.filter === 'branch' && !branchCount) _pmGridView = { ..._pmGridView, filter: 'active' };   // its button is gone
    const view = _pmGridView;
    const staff = window.currentUserRole === 'staff';
    // Render uses data-pm-id on the card + data-pm-action on each button.
    // The previous version interpolated JSON.stringify(p) into inline onclick
    // handlers — that escaped " but NOT ' or backticks, so a client name like
    // "O'Brien" or a malicious "'); alert(1); //" would break out. Now the
    // full project object is fetched from _pmProjects at click-time via the
    // delegated handler below (attached once via _handlerAttached flag).
    // A closed-out project's card is dimmed so a finished job reads as finished.
    let shownCount = 0;
    const card = (p, group, otherYear) => {
        const m      = p._m || { progressPct: 0 };
        const pct    = Math.max(0, Math.min(100, Number(m.progressPct) || 0));
        const budget = Number(p.budget) || 0;
        const closed = group === 'done' ? (p.status === 'terminated' ? 'terminated' : 'completed') : null;
        const st     = _pmCardStatus(p, group, todayKey);
        const lw     = p._lastWork || {};
        const tip    = closed ? '' : lw.fromBills ? `Latest daily bill: ${_pmDayShort(lw.day)}` : lw.day ? 'No daily bills yet: counted from the day the project was added' : '';
        const text   = _pmSearchText(p);
        const branch = CompanyBranch.is(p);
        const shown  = _pmCardShown(otherYear ? 'other' : group, text, view, branch);
        const from   = yv ? yv.fromTag(_pmYearStart(p)) : '';
        if (shown) shownCount++;
        const title  = p.projectName || p.clientName || 'Unnamed project';
        const signed = p._partner || p._partnerProfile;
        let agree;
        if (signed) {
            const at  = p._partner ? p._partner.acceptedAt : p._partnerProfile.partnerAgreementAcceptedAt;
            const sig = p._partner ? p._partner.signature  : (p._partnerProfile.partnerAgreementSignature || '');
            agree = `<span class="pmg-agree-ok" title="Partner signed on ${_esc(_pmTsDateStr(at))}${sig ? ' — ' + _esc(sig) : ''}">${_PMG_ICON.check}Agreement signed ${_esc(_pmTsDateShort(at))}</span>
              <button type="button" class="pmg-link" data-pm-action="partner-agreement">View agreement</button>`;
        } else {
            agree = `<span class="pmg-agree-wait" title="The partner has not signed the Partnership Agreement yet">${_PMG_ICON.clock}Agreement not signed yet</span>`;
        }
        const spent = branch ? (_pmBranchSpentBy || {})[p.id] : null;
        const budgetHtml = branch
            ? (spent == null ? '<span class="pmg-budget-none">Not available</span>' : `<span class="pmg-budget-value num">${_esc(_pmPesoWhole(spent))}</span>`)
            : budget > 0
            ? `<span class="pmg-budget-value num">${_esc(_pmPesoWhole(budget))}</span>`
            : closed ? '<span class="pmg-budget-none">Not set</span>'
                     : '<button type="button" class="pmg-link" data-pm-action="edit">+ Add budget</button>';
        return `<article class="pmg-card${closed ? ' pmg-card--closed' : ''}" data-pm-id="${_esc(p.id)}" data-pm-card data-pm-group="${otherYear ? 'other' : group}" data-pm-text="${_esc(text)}"${branch ? ' data-pm-branch="1"' : ''}${shown ? '' : ' hidden'}>
          <div class="pmg-card-head">
            <div class="pmg-avatar" aria-hidden="true">${_esc(_pmInitials(p.clientName || title))}</div>
            <div class="pmg-names">
              <h3 class="pmg-title">${_esc(title)}</h3>
              ${p.address ? `<p class="pmg-meta">${_PMG_ICON.pin}<span>${_esc(p.address)}</span></p>` : ''}
              ${p.projectName ? `<p class="pmg-meta">${_PMG_ICON.user}<span>${_esc(p.clientName || (branch ? 'Unnamed' : 'Unnamed client'))}</span></p>` : ''}
            </div>
            <div class="pmg-menu-wrap">
              <button type="button" class="pmg-more" data-pm-action="menu" aria-expanded="false" aria-label="More options for ${_esc(title)}">${_PMG_ICON.dots}</button>
              <div class="pmg-menu" hidden>
                <button type="button" data-pm-action="edit">${_PMG_ICON.pencil}Edit details</button>
                <button type="button" class="pmg-menu-del" data-pm-action="delete">${_PMG_ICON.trash}Delete project…</button>
                <p class="pmg-menu-note">Delete always asks you to confirm first.</p>
              </div>
            </div>
          </div>
          <div class="pmg-status-row">
            <span class="pmg-pill pmg-pill--${st.tone}"${tip ? ` title="${_esc(tip)}"` : ''}><span class="pmg-dot" aria-hidden="true"></span>${_esc(st.text)}</span>${branch ? '\n            ' + _pmBranchTag() : ''}
            ${from ? `<span class="pmg-pill pmg-pill--gray">${_esc(from)}</span>` : ''}
            ${_pmInboxBadgeHtml(p._inboxPending)}
          </div>
          ${branch && staff ? '' : `<div class="pmg-budget"><span class="pmg-budget-label">${branch ? 'Spent so far' : 'Project budget'}</span>${budgetHtml}</div>`}
          <div class="pmg-progress">
            <div class="pmg-progress-top"><span>Progress</span><strong>${pct}% done</strong></div>
            <div class="pmg-bar" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div class="pmg-bar-fill" style="width:${pct}%"></div></div>
          </div>
          <div class="pmg-agree">${branch ? '' : agree}</div>
          <button type="button" class="pmg-open" data-pm-action="open">Open project${_PMG_ICON.arrow}</button>
        </article>`;
    };

    // Summary row — Active projects only.
    const active  = groups.active;
    const monday  = _pmWeekMonday(todayKey);
    const week    = active.filter(p => p._lastWork && p._lastWork.fromBills && p._lastWork.day >= monday).length;
    const billed  = CompanyBranch.clientJobs(active);          // our own branches have no budget
    const budgets = billed.filter(p => Number(p.budget) > 0);
    const total   = budgets.reduce((s, p) => s + Number(p.budget), 0);
    const looks   = _pmNeedsALook(groups, todayKey);
    const stat = (label, value, note, cls) => `<div class="pmg-stat${cls ? ' ' + cls : ''}"><span class="pmg-stat-label">${label}</span><span class="pmg-stat-value num">${value}</span><span class="pmg-stat-note">${note}</span></div>`;
    const summary = `<div class="pmg-stats">
        ${stat('Active projects', active.length, `Had work in the last ${PM_IDLE_DAYS} days`)}
        ${stat('Worked on this week', week, `Since Monday, ${_esc(_pmDayShort(monday))}`)}
        ${staff ? '' : stat('Budget of active projects', _esc(_pmPesoWhole(total)), `${budgets.length} of ${billed.length} have a budget set`)}
        ${looks.length ? stat('Need a look', looks.length, 'Open the list below', 'pmg-stat--warn') : stat('Need a look', 0, 'All clear')}
      </div>`;

    // Starts closed (owner, 11 Dec 2026): one line with the count; tap to open.
    const lookLabel = looks.length === 1 ? '1 thing needs a look' : `${looks.length} things need a look`;
    const look = !looks.length ? '' : `<details class="pmg-look">
        <summary class="pmg-look-title">${_PMG_ICON.alert}<span>${lookLabel}</span><span class="pmg-look-hint" aria-hidden="true"></span>${_PMG_ICON.chevron}</summary>
        <ul class="pmg-look-list">${looks.map(r => `<li class="pmg-look-row"${r.id ? ` data-pm-id="${_esc(r.id)}"` : ''}><span>${r.html}</span>${r.action ? `<button type="button" class="pmg-link" data-pm-action="${r.action}">${r.label}</button>` : ''}</li>`).join('')}</ul>
      </details>`;

    // Cards: Active (newest work first), then Not active, then Completed.
    const others = _pmGroupProjects(inYear.hidden, todayKey, _pmLastBillDays);
    const cards = groups.active.map(p => card(p, 'active'))
        .concat(groups.idle.map(p => card(p, 'idle')), groups.done.map(p => card(p, 'done')),
                ...['active', 'idle', 'done'].map(g => others[g].map(p => card(p, g, true)))).join('');

    // Filter buttons — only when something is not Active or is our own branch; a
    // group with nothing in it gets no button.
    const counts    = { active: groups.active.length, idle: groups.idle.length, done: groups.done.length, branch: branchCount, all: projects.length };
    const searching = !!_pmGridQuery(view);
    const waiting   = list => list.reduce((s, p) => s + (Number(p._inboxPending) || 0), 0);
    const filters = (counts.idle + counts.done + counts.branch) === 0 ? '' : `<div class="pmg-filters" role="group" aria-label="Which projects to show">${
        _pmFilterDefs().filter(f => f.key === 'active' || f.key === 'all' || counts[f.key] > 0).map(f => {
            const on = !searching && view.filter === f.key;
            const mark = (f.key === 'idle' || f.key === 'done') ? _pmFilterInboxHtml(f.key, waiting(groups[f.key])) : '';
            return `<button type="button" class="pmg-filter${on ? ' is-on' : ''}" data-pm-filter="${f.key}" aria-pressed="${on}">${f.label}<span class="pmg-filter-count">${counts[f.key]}</span>${mark}</button>`;
        }).join('')}</div>`;
    const toolbar = `<div class="pmg-toolbar">${filters}
        <label class="pmg-search">${_PMG_ICON.search}<input type="search" data-pm-search placeholder="Search a project, client or place" aria-label="Search projects" autocomplete="off" value="${_esc(view.q)}"></label>
      </div>`;

    const e = _pmGridEmpty(view);
    grid.innerHTML = summary + look + toolbar
        + `<p class="pmg-result" data-pm-result aria-live="polite">${_esc(_pmGridResultText(shownCount, view))}</p>`
        + `<div class="pmg-cards">${cards}</div>`
        + `<div class="pmg-empty" data-pm-empty${shownCount ? ' hidden' : ''}>
             <p class="pmg-empty-title" data-pm-empty-title>${_esc(e.title)}</p>
             <p class="pmg-empty-sub" data-pm-empty-sub>${_esc(e.sub)}</p>
             <button type="button" class="pmg-btn" data-pm-clear-search${e.clear ? '' : ' hidden'}>Clear search</button>
           </div>${yv ? yv.note(inYear, 'project', 'projects') : ''}`;

    if (!grid._handlerAttached) {
        grid._handlerAttached = true;
        grid.addEventListener('click', ev => {
            const f = ev.target.closest('[data-pm-filter]');
            if (f) {
                _pmGridView = { filter: f.getAttribute('data-pm-filter'), q: '' };
                const input = grid.querySelector('[data-pm-search]');
                if (input) input.value = '';
                _pmCloseCardMenus(grid);
                _pmApplyGridView(grid);
                return;
            }
            if (ev.target.closest('[data-pm-clear-search]')) {
                _pmGridView = { ..._pmGridView, q: '' };
                const input = grid.querySelector('[data-pm-search]');
                if (input) { input.value = ''; input.focus(); }
                _pmApplyGridView(grid);
                return;
            }
            const btn  = ev.target.closest('[data-pm-action]');
            if (!btn) return;
            const action = btn.getAttribute('data-pm-action');
            if (action === 'menu') { _pmToggleCardMenu(btn); return; }
            _pmCloseCardMenus(grid);
            const card = btn.closest('[data-pm-id]');
            if (!card) return;
            const id   = card.getAttribute('data-pm-id');
            const p    = _pmProjects.find(x => x.id === id);
            if (!p) return;
            switch (action) {
                case 'edit':   pmEditProject(p);     break;
                case 'delete': pmDeleteProject(p.id); break;
                case 'open':   pmOpenProject(p);     break;
                case 'partner-agreement': _pmViewPartnerAgreement(p); break;
            }
        });
        grid.addEventListener('input', ev => {
            if (!ev.target.matches || !ev.target.matches('[data-pm-search]')) return;
            _pmGridView = { ..._pmGridView, q: ev.target.value };
            _pmCloseCardMenus(grid);
            _pmApplyGridView(grid);
        });
        // Escape closes an open ⋯ menu and puts focus back on its button.
        grid.addEventListener('keydown', ev => {
            if (ev.key !== 'Escape') return;
            const wrap = ev.target.closest && ev.target.closest('.pmg-menu-wrap.is-open');
            if (!wrap) return;
            _pmCloseCardMenus(grid);
            const b = wrap.querySelector('[data-pm-action="menu"]');
            if (b) b.focus();
        });
        // A click anywhere else closes an open ⋯ menu.
        document.addEventListener('click', ev => {
            if (ev.target.closest && ev.target.closest('.pmg-menu-wrap')) return;
            _pmCloseCardMenus(grid);
        });
    }
}

// Fresh Daily Expenses draft for a newly opened project. Shared by opening a
// project from the grid and by the header's project switcher, so a new piece
// of per-project draft state only has to be reset here.
function _pmResetWeekDraft() {
    _pmWeekDate = null; _pmWeekBills = []; _pmWeekEntries = []; _pmWeekEditingId = null; _pmWeekCat = 'labor'; _pmWeekStagedReceipts = []; _pmWeekEditEntryId = null; _pmWeekViewFilter = 'all'; _pmWeekViewDay = null;
    _pmWeekLoadedSig = null; _pmWeekRemoved = null;
}

window.pmOpenProject = function(p) {
    _pmActiveProject = _pmProjects.find(pr => pr.id === p.id) || p;
    localStorage.setItem('pm_selected_project', p.id);
    _pmResetWeekDraft();
    // Reset workspace to weekly tab
    document.querySelectorAll('.pm-ws-tab').forEach((t,i)  => t.classList.toggle('active', i===0));
    document.querySelectorAll('.pm-ws-panel').forEach((pn,i) => pn.classList.toggle('active', i===0));
    switchView('pmWorkspace');
};

// Deep-link target (from a push notification): open a project by id, then a tab.
window.pmOpenProjectById = async function(id, tab) {
    if (!id) return false;
    try {
        await _pmLoadProjects();   // idempotent — ensures _pmProjects is populated
        const p = (_pmProjects || []).find(pr => pr.id === id);
        if (!p) return false;
        pmOpenProject(p);          // opens the workspace (overview tab)
        if (tab && tab !== 'overview') setTimeout(() => { try { pmWsTab(tab); } catch (_) {} }, 90);
        return true;
    } catch (_) { return false; }
};

// ── Project switcher (workspace header, 14 Dec 2026) ─────────────────
// The project name in the workspace header is a dropdown of every Project
// Management project, grouped like the Projects page (Active / No work in
// 30 days / Completed) with a search box. Picking one opens that project on
// the SAME tab and, on Daily Expenses, the same day, so one day's costs can be
// entered job after job without going back to the grid.
// DISPLAY AND NAVIGATION ONLY: nothing here writes a project, a bill or
// anything else. Unsaved Daily Expenses lines are never dropped silently.
let _pmSwitchQ = '';
let _pmSwitchDaysRead = false;     // last-work-day read done (grouping), once per page
let _pmSwitchWired = false;        // outside-click listener added

function _pmSwitchEls() {
    return {
        wrap: document.getElementById('pm-ws-switch'),
        btn:  document.getElementById('pm-ws-switch-btn'),
        menu: document.getElementById('pm-ws-switch-menu'),
    };
}

window.pmWsSwitchToggle = function() {
    const { menu } = _pmSwitchEls();
    if (!menu) return;
    if (menu.hidden) _pmSwitchOpen(); else _pmSwitchClose(true);
};

async function _pmSwitchOpen() {
    const { wrap, btn, menu } = _pmSwitchEls();
    if (!menu) return;
    if (!_pmSwitchWired) {
        _pmSwitchWired = true;
        document.addEventListener('click', ev => {
            const els = _pmSwitchEls();
            if (!els.menu || els.menu.hidden) return;
            if (els.wrap && els.wrap.contains(ev.target)) return;
            _pmSwitchClose(false);
        });
    }
    _pmSwitchQ = '';
    menu.innerHTML =
        '<div class="pm-ws-switch-search"><i data-lucide="search"></i>' +
        '<input type="search" id="pm-ws-switch-q" placeholder="Search client, project or place…" autocomplete="off" aria-label="Search projects"></div>' +
        '<div class="pm-ws-switch-list" id="pm-ws-switch-list" role="listbox" aria-label="Projects">' +
        '<div class="pm-ws-switch-empty">Loading projects…</div></div>';
    menu.hidden = false;
    if (wrap) wrap.classList.add('is-open');
    if (btn) btn.setAttribute('aria-expanded', 'true');
    if (window.lucide) lucide.createIcons();

    const q = document.getElementById('pm-ws-switch-q');
    const list = document.getElementById('pm-ws-switch-list');
    q.addEventListener('input', () => { _pmSwitchQ = q.value; _pmSwitchRender(); });
    menu.onkeydown = _pmSwitchKey;
    list.onclick = ev => {
        const b = ev.target.closest && ev.target.closest('.pm-ws-switch-item');
        if (b) pmWsSwitchTo(b.dataset.id);
    };
    // On a phone, focusing the box pops the keyboard over the list.
    if (window.innerWidth > 700) q.focus();

    await _pmLoadProjects();
    // The grouping needs each project's last work day. The grid reads it; when
    // the page was opened straight into a project, read it once here.
    if (!_pmSwitchDaysRead && !Object.keys(_pmLastBillDays || {}).length) {
        _pmLastBillDays = await _pmLastWorkDays();   // never rejects ({} on failure)
    }
    _pmSwitchDaysRead = true;
    if (!menu.hidden) _pmSwitchRender();
}

function _pmSwitchClose(refocus) {
    const { wrap, btn, menu } = _pmSwitchEls();
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    menu.innerHTML = '';
    if (wrap) wrap.classList.remove('is-open');
    if (btn) {
        btn.setAttribute('aria-expanded', 'false');
        if (refocus) btn.focus();
    }
}

function _pmSwitchRender() {
    const list = document.getElementById('pm-ws-switch-list');
    if (!list) return;
    const curId = _pmActiveProject ? _pmActiveProject.id : null;
    const g = _pmGroupProjects(_pmProjects, _pmDayKey(Date.now()), _pmLastBillDays);
    const q = _pmSwitchQ.trim().toLowerCase();
    const hit = p => !q || [p.clientName, p.projectName, p.address]
        .some(s => String(s || '').toLowerCase().includes(q));
    const groups = [
        ['Active', g.active],
        [`No work in ${PM_IDLE_DAYS} days`, g.idle],
        ['Completed', g.done],
    ].map(([label, ps]) => [label, ps.filter(hit)]).filter(([, ps]) => ps.length);

    if (!groups.length) {
        list.innerHTML = `<div class="pm-ws-switch-empty">${q
            ? `No project matches “${_esc(_pmSwitchQ.trim())}”.`
            : 'No projects yet.'}</div>`;
        return;
    }
    const item = p => {
        const cur = p.id === curId;
        const sub = [p.projectName, p.address].map(s => String(s || '').trim()).filter(Boolean).join(' · ');
        return `<button type="button" class="pm-ws-switch-item${cur ? ' is-current' : ''}" role="option" aria-selected="${cur}" data-id="${_esc(p.id)}">` +
            `<span class="pm-ws-switch-text"><span class="pm-ws-switch-name">${_esc(p.clientName || p.projectName || 'Untitled project')}</span>` +
            (CompanyBranch.is(p) ? _pmBranchTag() : '') +
            (sub ? `<span class="pm-ws-switch-sub">${_esc(sub)}</span>` : '') + '</span>' +
            (cur ? '<i data-lucide="check" class="pm-ws-switch-check"></i>' : '') +
            '</button>';
    };
    list.innerHTML = groups.map(([label, ps]) =>
        `<div class="pm-ws-switch-group" role="presentation"><span>${_esc(label)}</span><span>${ps.length}</span></div>` +
        ps.map(item).join('')
    ).join('');
    if (window.lucide) lucide.createIcons();
}

// Esc closes; in the search box ↑ / ↓ move through the list and Enter opens
// the highlighted project (the first one when nothing is highlighted).
function _pmSwitchKey(ev) {
    if (ev.key === 'Escape') { ev.preventDefault(); _pmSwitchClose(true); return; }
    if (!ev.target || ev.target.id !== 'pm-ws-switch-q') return;
    const items = [...document.querySelectorAll('#pm-ws-switch-list .pm-ws-switch-item')];
    if (!items.length) return;
    let i = items.findIndex(b => b.classList.contains('is-hl'));
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        i = ev.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
        items.forEach((b, k) => b.classList.toggle('is-hl', k === i));
        items[i].scrollIntoView({ block: 'nearest' });
    } else if (ev.key === 'Enter') {
        ev.preventDefault();
        pmWsSwitchTo((items[i] || items[0]).dataset.id);
    }
}

window.pmWsSwitchTo = function(id) {
    const next = (_pmProjects || []).find(p => p.id === id);
    if (!next) return;
    if (_pmActiveProject && next.id === _pmActiveProject.id) { _pmSwitchClose(true); return; }
    if (_pmWeekSaving) { _pmToast(_pmWeekW().waitSaving, true); return; }
    if (_pmWeekHasUnsaved()) {
        const name = next.clientName || next.projectName || 'the other project';
        const ok = confirm(`This project has Daily Expenses entries for ${_pmFriLabel(_pmWeekDate)} that are not saved yet.\n\n` +
                           `Switch to ${name} anyway? The unsaved entries will be lost.`);
        if (!ok) return;
    }
    _pmSwitchClose(false);
    // Stay on the open tab (the data sub-page belongs to Overview).
    const activeTab = document.querySelector('.pm-ws-tab.active');
    const tab = _pmWsTabFor(activeTab ? activeTab.id.replace('pm-ws-tab-', '') : 'overview', next);
    const keepDay = _pmWeekDate;
    pmWeekCancelEdit();                       // clears a half-typed line and its receipt
    _pmActiveProject = next;
    localStorage.setItem('pm_selected_project', next.id);
    _pmResetWeekDraft();
    _pmWeekDate = keepDay;                    // same day on the next project
    _pmWsShowTab(tab);
    switchView('pmWorkspace');                // same path as opening it from the grid
};

// True when the Daily Expenses builder holds lines (or a half-typed line) that
// differ from the saved bill for the selected day.
let _pmWeekLoadedSig = null;
let _pmWeekLoadedFor = null;     // project whose saved bills loaded OK; null = not loaded / failed
function _pmWeekSig(entries) {
    return JSON.stringify((entries || []).map(e => [
        e.type, e.details || '', Number(e.amount) || 0, Number(e.days) || 0, Number(e.qty) || 0,
        e.unit || '', e.category || '', e.contractId || '',
        // WHICH photos, not how many: a photo swapped for another one is a change.
        (e.receipts || []).map(r => (typeof r === 'string' ? r : r.url) || 'new'),
    ]));
}
function _pmWeekHasTypedLine() {
    return _pmWeekStagedReceipts.length > 0 || ['pm-week-details', 'pm-week-amount'].some(id => {
        const el = document.getElementById(id);
        return el && String(el.value || '').trim() !== '';
    });
}
function _pmWeekHasUnsaved() {
    const panel = document.getElementById('ws-panel-week');
    // (A past bill opened read-only keeps the draft underneath, so it counts too.)
    if (!panel || !panel.classList.contains('active')) return false;
    if (_pmWeekHasTypedLine()) return true;
    return _pmWeekLoadedSig !== null && _pmWeekSig(_pmWeekEntries) !== _pmWeekLoadedSig;
}

// Costs on the open day's bill that the client has not got (a line loaded back
// into the form counts: what was changed there is not on the bill yet).
function _pmWeekLinesUnsent() {
    return !!_pmWeekEditEntryId || (_pmWeekLoadedSig !== null && _pmWeekSig(_pmWeekEntries) !== _pmWeekLoadedSig);
}
// Asked by the day arrows and the project's tabs: both reload the day, which
// drops costs that were never sent. True = go ahead.
function _pmWeekLeaveOk() {
    const panel = document.getElementById('ws-panel-week');
    if (!panel || !panel.classList.contains('active')) return true;
    if (_pmWeekSaving) { _pmToast(_pmWeekW().waitSaving, true); return false; }
    if (!_pmWeekLinesUnsent()) return true;
    return confirm(_pmWeekW().leave(_pmFriLabel(_pmWeekDate)));
}
let _pmWeekSaving = false;       // a bill is on its way: nothing on it may move
let _pmWeekLoadFailed = false;   // the saved bills could not be read
let _pmWeekRemoved = null;       // { entry, at } — the cost the Undo bar can put back
// draft = no bill saved for this day · changed = saved, but the client has another
// version · total = same costs, but the client's total is another one (the fee was
// changed since) · sent = the client has exactly this.
function _pmWeekBillState() {
    if (!_pmActiveProject) return 'none';
    if (_pmWeekLoadFailed) return 'failed';
    if (_pmWeekLoadedFor !== _pmActiveProject.id) return 'loading';
    const bill = _pmWeekEditingId ? _pmWeekBills.find(b => b.id === _pmWeekEditingId) : null;
    if (!bill) return 'draft';
    if (_pmWeekSig(_pmWeekEntries) !== _pmWeekLoadedSig) return 'changed';
    // A branch has no fee: a day still carrying one from before the switch is simply saved.
    if (CompanyBranch.is(_pmActiveProject)) return 'sent';
    return Math.abs(_pmWeekTotals().grand - (Number(bill.grandTotal) || 0)) < 0.5 ? 'sent' : 'total';
}
// Says why the bill can't be changed right now. False = it can.
function _pmWeekMustWait() {
    const st = _pmWeekBillState(), w = _pmWeekW();
    const why = _pmWeekSaving ? w.waitSaving
        : st === 'none' ? 'Open a project first.'
        : st === 'loading' ? w.waitLoading
        : st === 'failed' ? w.waitFailed : '';
    if (why) _pmToast(why, true);
    return !!why;
}

// ── Terms & Conditions PDF (per-project) ─────────────────────────
// Reflect the current PDF state (newly picked / existing / none) in the modal.
function _pmRenderTermsPdfState() {
    const nameEl = document.getElementById('pmProjectTermsPdfName');
    const rmEl   = document.getElementById('pmProjectTermsPdfRemove');
    if (!nameEl) return;
    if (_pmTermsPdfFile) {
        nameEl.textContent = _pmTermsPdfFile.name + ' (new — will upload on save)';
        nameEl.style.color = '#111827';
        if (rmEl) rmEl.style.display = '';
    } else if (_pmTermsPdfUrl) {
        nameEl.textContent = _pmTermsPdfName || 'Attached PDF';
        nameEl.style.color = '#111827';
        if (rmEl) rmEl.style.display = '';
    } else {
        nameEl.textContent = 'No PDF attached.';
        nameEl.style.color = '#6b7280';
        if (rmEl) rmEl.style.display = 'none';
    }
}

window.pmOnTermsPdfPick = function(input) {
    const f = input && input.files && input.files[0];
    if (!f) return;
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) {
        alert('Please choose a PDF file.');
        input.value = '';
        return;
    }
    _pmTermsPdfFile = f;
    _pmRenderTermsPdfState();
};

// Upload a Terms PDF for a project → { url, name }. Path is namespaced by project.
async function _pmUploadTermsPdf(projectId, file) {
    if (typeof storage === 'undefined') throw new Error('Storage unavailable');
    const safe = String(file.name || 'terms.pdf').replace(/[^\w.\-]+/g, '_');
    const path = `projectTerms/${projectId}/${Date.now()}_${safe}`;
    const ref  = storage.ref(path);
    await ref.put(file);
    const url = await ref.getDownloadURL();
    return { url, name: file.name || 'Terms & Conditions.pdf' };
}

window.pmRemoveTermsPdf = function() {
    _pmTermsPdfFile = null;
    _pmTermsPdfUrl  = '';
    _pmTermsPdfName = '';
    const input = document.getElementById('pmProjectTermsPdfInput');
    if (input) input.value = '';
    _pmRenderTermsPdfState();
};

// Project Control folders, for the "link this PM project to a folder" picker.
// Reuses the Expenses module's already-loaded list when available; falls back
// to a one-off fetch so the picker still works if Expenses hasn't loaded yet.
async function _pmFoldersForPicker() {
    if (typeof expFolders !== 'undefined' && expFolders.length) return expFolders;
    try {
        const snap = await db.collection('folders').where('userId', '==', firebase.auth().currentUser.uid).get();
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) { console.warn('PM: folder picker load failed', e.message); return []; }
}
async function _pmPopulateFolderPicker(selectedId) {
    const sel = document.getElementById('pmProjectFolderId');
    if (!sel) return;
    const folders = (await _pmFoldersForPicker()).slice()
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    sel.innerHTML = '<option value="">— Not linked —</option>'
        + folders.map(f => '<option value="' + f.id + '">' + _esc(f.name || 'Untitled folder') + '</option>').join('');
    sel.value = selectedId || '';
}

// ── Financial agreement on the project form (profit sharing) ─────────
// Owner-role accounts see it; only the main owner may edit (the server
// decides — can_edit comes from pm_sharing_read). Staff never get it.
let _pmShareForm = null;      // { projectId, partnerPct, version, canEdit, isNew }
let _pmShareFormSeq = 0;      // drops a slow read for a modal that has moved on

window.pmShareLink = function(which) {
    const o = document.getElementById('pmShareOwnerPct');
    const p = document.getElementById('pmSharePartnerPct');
    if (!o || !p) return;
    const src = which === 'owner' ? o : p;
    const dst = which === 'owner' ? p : o;
    const r = window.PMShare.parsePct(src.value);
    if (r.ok) { dst.value = window.PMShare.fmtPct(100 - r.value); _pmClearErr('err-pmSharePct'); }
    _pmShareSyncReason();
};

function _pmShareSyncReason() {
    const wrap = document.getElementById('pmShareReasonWrap');
    if (!wrap || !_pmShareForm) return;
    const r = window.PMShare.parsePct(document.getElementById('pmSharePartnerPct').value);
    wrap.style.display = (!_pmShareForm.isNew && r.ok && r.value !== _pmShareForm.partnerPct) ? 'block' : 'none';
}

function _pmShareHistoryHtml(history) {
    if (!history || !history.length) return '<div style="font-size:12px;color:#9ca3af;">No changes recorded — split is the original setting.</div>';
    const P = window.PMShare;
    return '<div style="font-size:12px;font-weight:600;color:#374151;margin-bottom:4px;">Change history</div>'
        + history.map(h => '<div style="font-size:12px;color:#4b5563;padding:3px 0;border-top:1px solid #f0f0f0;">'
            + _esc(new Date(h.changed_at).toLocaleString('en-PH')) + ' · ' + _esc(h.actor_email || '')
            + ' · partner ' + _esc(P.fmtPct(h.old_pct)) + '% → ' + _esc(P.fmtPct(h.new_pct)) + '%'
            + (h.old_was_default ? ' (from the 50/50 default)' : '') + ' · ' + _esc(h.reason) + '</div>').join('');
}

async function _pmShareOpenForm(projectId) {
    const sec = document.getElementById('pmShareSection');
    if (!sec) return;
    _pmShareForm = null;
    if (!_pmCanSeeShare()) { sec.remove(); return; }
    const seq = ++_pmShareFormSeq;
    const o = document.getElementById('pmShareOwnerPct'), p = document.getElementById('pmSharePartnerPct');
    const status = document.getElementById('pmShareStatus'), hist = document.getElementById('pmShareHistory');
    sec.style.display = 'block';
    o.value = '50'; p.value = '50'; o.disabled = true; p.disabled = true;
    document.getElementById('pmShareReason').value = '';
    document.getElementById('pmShareReasonWrap').style.display = 'none';
    _pmClearErr('err-pmSharePct');
    status.textContent = 'Loading split…'; hist.innerHTML = '';
    try {
        const read = await window.PMShare.load(projectId ? [projectId] : []);
        if (seq !== _pmShareFormSeq) return;
        const row = projectId ? (read.projects || []).find(x => x.project_id === projectId) : null;
        if (projectId && !row) { status.textContent = window.PMShare.errorText('PROJECT_UNMAPPED'); return; }
        const partnerPct = row ? Number(row.partner_pct) : 50;
        _pmShareForm = { projectId: projectId || null, partnerPct, version: row ? row.version : 0,
                         canEdit: !!read.can_edit, isNew: !projectId };
        p.value = window.PMShare.fmtPct(partnerPct); o.value = window.PMShare.fmtPct(100 - partnerPct);
        o.disabled = p.disabled = !_pmShareForm.canEdit;
        status.textContent = _pmShareForm.canEdit ? (row && row.is_default ? 'Using the 50/50 default.' : '')
                                                  : 'View only — only the main owner can change the split.';
        hist.innerHTML = projectId ? _pmShareHistoryHtml((read.history || []).filter(h => h.project_id === projectId)) : '';
    } catch (e) {
        if (seq !== _pmShareFormSeq) return;
        status.textContent = 'Could not load the sharing split: ' + window.PMShare.errorText(e.message);
    }
}

// ── Company branch (0152): the switch at the top of the project form ──
// Owner accounts only, and only while the job is open; the database refuses
// anything else (cproj_branch_guard). The form only HIDES the billing boxes, so
// switching back off shows what is on file.
let _pmFormBranch = { saved: false, closed: false, statusWas: '' };

function _pmFormIsBranch() {
    const box = document.getElementById('pmProjectIsBranch');
    if (window.currentUserRole !== 'owner' || !box || _pmFormBranch.closed) return _pmFormBranch.saved;
    return !!box.checked;
}
function _pmFormShowBranch(on) {
    const modal = document.getElementById('pmProjectModal');
    if (modal) modal.classList.toggle('is-branch', !!on);
    _pmSet('pmProjectNameLabel', on ? 'Branch owner' : 'Client Name');
    // Nobody signs an agreement for our own branch.
    const pending = document.getElementById('pmProjectStatusPending');
    if (pending) { pending.hidden = !!on; pending.disabled = !!on; }
    const status = document.getElementById('pmProjectStatus');
    if (on && status.value === 'pending_agreement') { _pmFormBranch.statusWas = status.value; status.value = 'active'; }
    else if (!on && _pmFormBranch.statusWas) { status.value = _pmFormBranch.statusWas; _pmFormBranch.statusWas = ''; }
}
function _pmFormOpenBranch(p) {
    _pmFormBranch = { saved: CompanyBranch.is(p), closed: !!p && (p.status === 'completed' || p.status === 'terminated'), statusWas: '' };
    const row = document.getElementById('pmBranchRow');
    if (row && window.currentUserRole !== 'owner') row.remove();
    const box = document.getElementById('pmProjectIsBranch');
    if (box) { box.checked = _pmFormBranch.saved; box.disabled = _pmFormBranch.closed; }
    const locked = document.getElementById('pmBranchLocked');
    if (locked) locked.hidden = !_pmFormBranch.closed;
    _pmFormShowBranch(_pmFormBranch.saved);
}
window.pmFormBranchChanged = function() { _pmFormShowBranch(_pmFormIsBranch()); };

window.pmOpenProjectModal = function() {
    document.getElementById('pmProjectModalTitle').textContent = 'Add Construction Project';
    document.getElementById('pmProjectId').value        = '';
    document.getElementById('pmProjectClientName').value = '';
    document.getElementById('pmProjectName').value       = '';
    document.getElementById('pmProjectEmail').value      = '';
    const _npe = document.getElementById('pmProjectPartnerEmail'); if (_npe) _npe.value = '';
    _pmPopulateFolderPicker('');
    document.getElementById('pmProjectStatus').value     = 'pending_agreement';
    document.getElementById('pmProjectStartDate').value  = '';
    document.getElementById('pmProjectAddress').value    = '';
    if (document.getElementById('pmProjectPartnerTerms')) document.getElementById('pmProjectPartnerTerms').value = '';
    _pmTermsPdfFile = null; _pmTermsPdfUrl = ''; _pmTermsPdfName = '';
    const _tpi = document.getElementById('pmProjectTermsPdfInput'); if (_tpi) _tpi.value = '';
    _pmRenderTermsPdfState();
    document.getElementById('pmProjectBudget').value     = '';
    document.getElementById('pmProjectEndDate').value    = '';
    document.getElementById('pmProjectFeePct').value     = '15';
    ['err-pmProjectClientName','err-pmProjectName'].forEach(_pmClearErr);
    _pmFormOpenBranch(null);
    _pmShareOpenForm(null);
    _pmInputtedBy('pmProjectModalTitle', null);   // 0147
    document.getElementById('pmProjectModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

window.pmEditProject = function(p) {
    document.getElementById('pmProjectModalTitle').textContent = 'Edit Construction Project';
    document.getElementById('pmProjectId').value        = p.id;
    document.getElementById('pmProjectClientName').value = p.clientName  || '';
    document.getElementById('pmProjectName').value       = p.projectName || '';
    document.getElementById('pmProjectEmail').value      = p.clientEmail || '';
    const _epe = document.getElementById('pmProjectPartnerEmail'); if (_epe) _epe.value = p.partnerEmail || '';
    _pmPopulateFolderPicker(p.folderId || '');
    document.getElementById('pmProjectStatus').value     = p.status      || 'active';
    document.getElementById('pmProjectStartDate').value  = p.startDate   || '';
    document.getElementById('pmProjectAddress').value    = p.address     || '';
    document.getElementById('pmProjectBudget').value     = (p.budget != null ? p.budget : '');
    document.getElementById('pmProjectEndDate').value    = p.plannedEndDate || '';
    document.getElementById('pmProjectFeePct').value     = (p.managementFeePct != null ? p.managementFeePct : 15);
    if (document.getElementById('pmProjectPartnerTerms')) document.getElementById('pmProjectPartnerTerms').value = p.partnerTerms || '';
    _pmTermsPdfFile = null;
    _pmTermsPdfUrl  = p.partnerTermsPdfUrl  || '';
    _pmTermsPdfName = p.partnerTermsPdfName || (p.partnerTermsPdfUrl ? 'Attached PDF' : '');
    const _tpiE = document.getElementById('pmProjectTermsPdfInput'); if (_tpiE) _tpiE.value = '';
    _pmRenderTermsPdfState();
    ['err-pmProjectClientName','err-pmProjectName'].forEach(_pmClearErr);
    _pmFormOpenBranch(p);
    _pmShareOpenForm(p.id);
    _pmInputtedBy('pmProjectModalTitle', p);   // 0147
    document.getElementById('pmProjectModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

// Saves the split after the project row is saved. Returns '' or the
// partial-save message — the project itself is already saved either way.
async function _pmShareSaveAfter(projectId, shareReq) {
    if (!shareReq || !projectId) return '';
    try {
        await window.PMShare.save(projectId, shareReq.value, shareReq.version, shareReq.reason);
        _pmRptState.share = null;
        return '';
    } catch (e) {
        const P = window.PMShare;
        return 'Project saved; sharing not saved — still ' + P.fmtPct(100 - shareReq.before) + '/' + P.fmtPct(shareReq.before)
             + '. ' + P.errorText(e.message);
    }
}

// Turning the switch on for a job with payments on file: they stay, but stop being
// counted, so say how much first. Payments that cannot be read stop the save.
async function _pmBranchPaymentsOk(projectId) {
    let paid;
    try {
        const snap = await db.collection('paymentRequests').where('constructionProjectId', '==', projectId).get();
        paid = window.PMShare.paid(snap.docs.map(d => d.data()));
    } catch (e) {
        throw new Error('Could not check this project’s payments. Nothing was saved. Please try again.');
    }
    return !(paid > 0) || confirm(`This project has ${_pmPesoWhole(paid)} of payments on record. They stay on file but will not be counted while this is a company branch.`);
}

window.pmSaveProject = async function() {
    const projectId  = document.getElementById('pmProjectId').value;
    const clientName = document.getElementById('pmProjectClientName').value.trim();
    const projectName= document.getElementById('pmProjectName').value.trim();
    // Lowercase so the project↔account link matches the lowercased login email.
    const clientEmail= document.getElementById('pmProjectEmail').value.trim().toLowerCase();
    const partnerEmail = (document.getElementById('pmProjectPartnerEmail')?.value || '').trim().toLowerCase();
    const folderId   = document.getElementById('pmProjectFolderId')?.value || null;
    const status     = document.getElementById('pmProjectStatus').value;
    const startDate  = document.getElementById('pmProjectStartDate').value;
    const address    = document.getElementById('pmProjectAddress').value.trim();
    const budgetRaw  = document.getElementById('pmProjectBudget').value.trim();
    const budget     = budgetRaw === '' ? 0 : Number(budgetRaw);
    const plannedEndDate = document.getElementById('pmProjectEndDate').value || null;
    const feePctRaw  = document.getElementById('pmProjectFeePct').value.trim();
    let   managementFeePct = feePctRaw === '' ? 15 : Number(feePctRaw);
    if (isNaN(managementFeePct) || managementFeePct < 0) managementFeePct = 15;
    if (managementFeePct > 100) managementFeePct = 100;
    const partnerTermsEl = document.getElementById('pmProjectPartnerTerms');
    const partnerTerms   = partnerTermsEl ? partnerTermsEl.value.trim() : '';
    const isBranch   = _pmFormIsBranch();
    const branchChanged = isBranch !== _pmFormBranch.saved;
    if (isBranch) managementFeePct = 0;            // no client, so no fee

    let valid = true;
    if (!clientName)  { _pmShowErr('err-pmProjectClientName', isBranch ? 'Branch owner is required.' : 'Client name is required.'); valid = false; }
    if (!projectName) { _pmShowErr('err-pmProjectName','Project name is required.');      valid = false; }
    // Sharing split — validated BEFORE anything is saved, saved AFTER the
    // project (it needs the id). Never part of `data`: the split lives in its
    // own private table, and changing it never re-bills (spec §6.1).
    let shareReq = null;
    if (!isBranch && _pmShareForm && _pmShareForm.canEdit) {
        _pmClearErr('err-pmSharePct');
        const ro = window.PMShare.parsePct(document.getElementById('pmShareOwnerPct').value);
        const r = window.PMShare.parsePct(document.getElementById('pmSharePartnerPct').value);
        if (!ro.ok) { _pmShowErr('err-pmSharePct', ro.error); valid = false; }
        else if (!r.ok) { _pmShowErr('err-pmSharePct', r.error); valid = false; }
        else if (Math.round(ro.value * 100) + Math.round(r.value * 100) !== 10000) {
            _pmShowErr('err-pmSharePct', 'Your share and partner share must total 100%.'); valid = false;
        }
        else if (r.value !== _pmShareForm.partnerPct) {
            const reason = _pmShareForm.isNew ? 'Set when the project was created'
                         : (document.getElementById('pmShareReason').value || '').trim();
            if (!reason) { _pmShowErr('err-pmSharePct', 'Give a reason for changing the split.'); valid = false; }
            else shareReq = { value: r.value, version: _pmShareForm.version, reason, before: _pmShareForm.partnerPct };
        }
    }
    if (!valid) return;

    const data = { clientName, projectName, clientEmail, partnerEmail, folderId, status, startDate, address, budget, plannedEndDate, managementFeePct,
                   partnerTerms,
                   updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
    // The switch goes out only when it was changed, and only from an owner account
    // (_pmFormIsBranch), so any other save of a job is never refused because of it.
    if (branchChanged) data.isBranch = isBranch;

    if (isBranch) {
        if (data.status === 'pending_agreement') data.status = 'active';
        // The hidden boxes: what is on file stays on file. A new branch starts without them,
        // whatever was typed before the switch was turned on.
        if (projectId) { delete data.budget; delete data.clientEmail; delete data.partnerTerms; }
        else { data.budget = 0; data.clientEmail = ''; data.partnerTerms = ''; }
        _pmTermsPdfFile = null;
    } else
    // Terms PDF: if the admin removed it (no new file + no kept url), clear the
    // fields; otherwise keep the existing url (a newly-picked file is uploaded
    // after we know the project id, then written below).
    if (!_pmTermsPdfFile && !_pmTermsPdfUrl) {
        data.partnerTermsPdfUrl  = '';
        data.partnerTermsPdfName = '';
    } else if (!_pmTermsPdfFile && _pmTermsPdfUrl) {
        data.partnerTermsPdfUrl  = _pmTermsPdfUrl;
        data.partnerTermsPdfName = _pmTermsPdfName || 'Attached PDF';
    }

    // Detect a fee-rate change so we can re-bill unpaid weeks at the new rate.
    const existing  = projectId ? _pmProjects.find(p => p.id === projectId) : null;
    const oldFeePct = existing ? (existing.managementFeePct != null ? Number(existing.managementFeePct) : 15) : null;
    const feeChanged = projectId && oldFeePct !== managementFeePct;

    const btn = document.querySelector('#pmProjectModal .pm-btn-primary');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
        if (projectId && isBranch && branchChanged && !(await _pmBranchPaymentsOk(projectId))) return;
        if (projectId) {
            await db.collection('constructionProjects').doc(projectId).update(data);
            // A newly-picked Terms PDF is uploaded now that we have the project id.
            if (_pmTermsPdfFile) {
                btn.textContent = 'Uploading PDF…';
                const up = await _pmUploadTermsPdf(projectId, _pmTermsPdfFile);
                await db.collection('constructionProjects').doc(projectId)
                    .update({ partnerTermsPdfUrl: up.url, partnerTermsPdfName: up.name });
            }
            // Keep the active-project copy in sync so This Week uses the new rate.
            if (_pmActiveProject && _pmActiveProject.id === projectId) {
                _pmActiveProject.managementFeePct = managementFeePct;
                _pmActiveProject.isBranch = isBranch;
            }
            let reBilled = 0;
            if (feeChanged) {
                try { reBilled = await _pmRecomputeUnpaidBills(projectId, managementFeePct); }
                catch(e) { console.warn('PM: re-bill unpaid weeks failed', e.message); }
            }
            const shareMsg = await _pmShareSaveAfter(projectId, shareReq);
            if (shareMsg) _pmToast(shareMsg, true);
            else if (isBranch && branchChanged) _pmToast('Saved as a company branch');
            else if (feeChanged && reBilled > 0) _pmToast(`Fee set to ${managementFeePct}% · re-billed ${reBilled} unpaid week${reBilled > 1 ? 's' : ''}`);
            else _pmToast('Project saved');
            if (_pmActiveProject && _pmActiveProject.id === projectId && document.getElementById('pm-ov-root')
                && typeof _pmLoadOverview === 'function' && !shareMsg && shareReq) _pmLoadOverview();
        } else {
            data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
            const ref = await db.collection('constructionProjects').add(data);
            // Upload the Terms PDF against the brand-new project id, then link it.
            if (_pmTermsPdfFile && ref && ref.id) {
                btn.textContent = 'Uploading PDF…';
                const up = await _pmUploadTermsPdf(ref.id, _pmTermsPdfFile);
                await db.collection('constructionProjects').doc(ref.id)
                    .update({ partnerTermsPdfUrl: up.url, partnerTermsPdfName: up.name });
            }
            const shareMsg = await _pmShareSaveAfter(ref && ref.id, shareReq);
            _pmToast(shareMsg || 'Project created', !!shareMsg);
        }
        _pmProjects = [];
        pmCloseModal('pmProjectModal');
        _pmLoadProjectsList();
    } catch(e) {
        _pmToast('Save failed: ' + (CompanyBranch.refusal(e.message) || (window.PMShare ? window.PMShare.errorText(e.message) : e.message)), true);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="save" style="width:14px;height:14px;"></i> Save Project';
        if (window.lucide) lucide.createIcons();
    }
};

// Re-bill a project's UNPAID weekly bills at a new management-fee rate.
// Skips anything already paid or partially paid (status Paid / Partial) so money
// already collected is never altered. Only writes columns that exist on weekly_bills
// (management_fee, grand_total). Returns the number of bills updated.
// The fee and grand total one saved bill carries at a new rate — the SAME rule
// _pmWeekTotals applies when the bill is first saved: direct = labor + materials
// + overhead, fee on all of it. Pure, so tests/money-math.test.js §V runs it.
//
// Overhead used to be missing here (found 2026-09-27): changing a project's fee
// re-billed every unpaid overhead bill at labor + materials only, so the fee on
// the overhead vanished and grandTotal stopped equalling directCostTotal + fee.
// `materials` already includes `combined` (see _pmWeekTotals), so it is not
// added again.
function _pmRebillAmounts(b, ratePct) {
    const rate   = (Number(ratePct) || 0) / 100;
    const direct = (Number(b.labor) || 0) + (Number(b.materials) || 0) + (Number(b.overhead) || 0);
    const fee    = direct * rate;
    return { direct, fee, grand: direct + fee };
}

async function _pmRecomputeUnpaidBills(projectId, ratePct) {
    const col  = db.collection('constructionProjects').doc(projectId).collection('weeklyBills');
    const snap = await col.get();
    const writes = [];
    snap.docs.forEach(d => {
        const b = d.data();
        if (b.status === 'Paid' || b.status === 'Partial') return;   // leave settled money alone
        const { fee, grand } = _pmRebillAmounts(b, ratePct);
        if (Math.round(b.managementFee || 0) === Math.round(fee) &&
            Math.round(b.grandTotal   || 0) === Math.round(grand)) return;   // already current
        writes.push(col.doc(d.id).update({
            managementFee: fee,
            grandTotal:    grand,
            updatedAt:     firebase.firestore.FieldValue.serverTimestamp()
        }));
    });
    await Promise.all(writes);
    return writes.length;
}

// Subcollections that live under constructionProjects/{id} — deleted in full
// when the project is deleted, so nothing orphaned is left behind to pollute
// Reports/Overhead totals with an "Unknown Project" line.
const PM_PROJECT_SUBCOLLECTIONS = ['weeklyBills', 'procurementList', 'milestones', 'accomplishmentReports', 'revolvingFundRequests', 'laborContracts'];

async function _pmDeleteProjectCascade(id) {
    for (const name of PM_PROJECT_SUBCOLLECTIONS) {
        const snap = await db.collection('constructionProjects').doc(id).collection(name).get();
        for (const d of snap.docs) await d.ref.delete();
    }
    // Top-level collections that reference the project by id instead of
    // living under it as a subcollection.
    const paymentReqs = await db.collection('paymentRequests').where('constructionProjectId', '==', id).get();
    for (const d of paymentReqs.docs) await d.ref.delete();
    // NOTE: no overheadExpenses sweep here. overheadExpenses.folderId points at a
    // `folders` row (Project Control), never at a constructionProjects id — the two
    // are different id spaces, so a query by this id could only ever match nothing.
    // PM overhead is not stored there at all: it's an entry type inside weeklyBills,
    // which this cascade already deletes.

    await db.collection('constructionProjects').doc(id).delete();
}

window.pmDeleteProject = async function(id) {
    const ok = await showDeleteConfirm(
        'This permanently deletes the project AND all of its saved data — weekly bills, procurement records, labor contracts, milestones, accomplishment reports, and payment requests. Nothing will be left behind to show up in reports. This can’t be undone.'
    );
    if (!ok) return;
    try {
        await _pmDeleteProjectCascade(id);
        if (_pmActiveProject?.id === id) {
            _pmActiveProject = null;
            localStorage.removeItem('pm_selected_project');
        }
        _pmProjects = [];
        _pmLoadProjectsList();
    } catch(e) { alert('Delete failed: ' + e.message); }
};

// ══════════════════════════════════════════════════════════
// 1. WEEKLY SUMMARY
// ══════════════════════════════════════════════════════════

async function _pmLoadWeeklyEntries() {
    const tbody = document.getElementById('pm-weekly-tbody');
    if (!tbody) return;
    if (!_pmActiveProject) {
        tbody.innerHTML = '<tr><td colspan="7" class="pm-empty-row">Select a client project above.</td></tr>';
        _pmWeeklyUpdateKPIs([]);
        return;
    }
    tbody.innerHTML = '<tr><td colspan="7" class="pm-empty-row" style="color:#9ca3af;">Loading…</td></tr>';
    try {
        const snap = await db.collection('constructionProjects')
            .doc(_pmActiveProject.id)
            .collection('weeklyBills')
            .orderBy('weekEndingDate', 'desc')
            .get();
        _pmWeeklyEntries = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        _pmWeeklyRenderTable(_pmWeeklyEntries);
        _pmWeeklyUpdateKPIs(_pmWeeklyEntries);
    } catch(e) {
        tbody.innerHTML = `<tr><td colspan="7" class="pm-empty-row">Error: ${_esc(e.message)}</td></tr>`;
    }
}

function _pmWeeklyUpdateKPIs(entries) {
    const labor     = entries.reduce((s,e) => s + (e.labor     || 0), 0);
    const materials = entries.reduce((s,e) => s + (e.materials || 0), 0);
    const fee       = entries.reduce((s,e) => s + (e.managementFee || 0), 0);
    const grand     = entries.reduce((s,e) => s + (e.grandTotal    || 0), 0);
    _pmSet('pm-kpi-labor',     _fmt(labor));
    _pmSet('pm-kpi-materials', _fmt(materials));
    _pmSet('pm-kpi-fee',       _fmt(fee));
    _pmSet('pm-kpi-grand',     _fmt(grand));
}

function _pmWeeklyRenderTable(entries) {
    const tbody = document.getElementById('pm-weekly-tbody');
    if (!tbody) return;
    if (!entries.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="pm-empty-row">No weekly entries yet. Click "New Entry" to add one.</td></tr>';
        return;
    }
    tbody.innerHTML = entries.map(e => {
        const dateStr = e.weekEndingDate ? new Date(e.weekEndingDate+'T00:00:00').toLocaleDateString('en-PH',{month:'short',day:'numeric',year:'numeric'}) : '—';
        const statusBadge = e.status === 'Paid'
            ? '<span class="pm-badge pm-badge-paid">Paid</span>'
            : e.status === 'Partial'
            ? '<span class="pm-badge pm-badge-partial">Partial</span>'
            : '<span class="pm-badge pm-badge-unpaid">Submitted</span>';
        return `<tr data-pm-id="${_esc(e.id)}">
            <td><strong>${_esc(dateStr)}</strong></td>
            <td>${_fmt(e.labor)}</td>
            <td>${_fmt(e.materials)}</td>
            <td>${_fmt(e.managementFee)}</td>
            <td><strong>${_fmt(e.grandTotal)}</strong></td>
            <td>${statusBadge}</td>
            <td>
              <button class="pm-tbl-btn pm-tbl-btn-invoice" data-pm-action="invoice"><i data-lucide="file-text" style="width:12px;height:12px;"></i> Invoice</button>
            </td>
            <td>
              <button class="pm-tbl-btn pm-tbl-btn-edit" data-pm-action="edit"><i data-lucide="pencil" style="width:12px;height:12px;"></i> Edit</button>
              <button class="pm-tbl-btn pm-tbl-btn-delete" data-pm-action="delete"><i data-lucide="trash-2" style="width:12px;height:12px;"></i></button>
            </td>
        </tr>`;
    }).join('');
    if (!tbody._handlerAttached) {
        tbody._handlerAttached = true;
        tbody.addEventListener('click', ev => {
            const btn = ev.target.closest('[data-pm-action]');
            if (!btn) return;
            const tr  = btn.closest('[data-pm-id]');
            if (!tr) return;
            const id  = tr.getAttribute('data-pm-id');
            const entry = _pmWeeklyEntries.find(x => x.id === id);
            if (!entry) return;
            if (btn.getAttribute('data-pm-action') === 'edit')    pmEditWeeklyEntry(entry);
            if (btn.getAttribute('data-pm-action') === 'delete')  pmDeleteWeeklyEntry(entry.id);
            if (btn.getAttribute('data-pm-action') === 'invoice') _pmOpenLaborInvoiceForEntry(entry);
        });
    }
    if (window.lucide) lucide.createIcons();
}

function _pmOpenLaborInvoiceForEntry(entry) {
    if (typeof switchView !== 'function' || typeof initLaborInvoiceModule !== 'function') {
        alert('Labor Invoice module is not available.');
        return;
    }
    switchView('laborInvoices');
    // Wait for the module to initialise then open a pre-filled new form
    setTimeout(async function () {
        const proj = _pmActiveProject;
        if (!proj) return;
        // Pre-load weekly entries for this project inside the labor invoice module
        if (typeof window._labInvPreFill === 'function') {
            window._labInvPreFill(proj, entry);
        }
    }, 300);
}

window.pmOpenWeeklyModal = function() {
    if (!_pmActiveProject) { alert('Please select a client project first.'); return; }
    document.getElementById('pmWeeklyModalTitle').textContent = 'New Weekly Entry';
    document.getElementById('pmWeeklyEntryId').value = '';
    document.getElementById('pmWeeklyDate').value     = _nextFriday();
    document.getElementById('pmWeeklyLabor').value    = '';
    document.getElementById('pmWeeklyMaterials').value = '';
    document.getElementById('pmWeeklyNotes').value    = '';
    document.getElementById('pm-calc-fee').textContent   = '₱0.00';
    document.getElementById('pm-calc-total').textContent = '₱0.00';
    ['err-pmWeeklyDate','err-pmWeeklyLabor','err-pmWeeklyMaterials'].forEach(_pmClearErr);
    _pmInputtedBy('pmWeeklyModalTitle', null);   // 0147
    document.getElementById('pmWeeklyModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

window.pmEditWeeklyEntry = function(entry) {
    document.getElementById('pmWeeklyModalTitle').textContent = 'Edit Weekly Entry';
    document.getElementById('pmWeeklyEntryId').value       = entry.id;
    document.getElementById('pmWeeklyDate').value          = entry.weekEndingDate || '';
    document.getElementById('pmWeeklyLabor').value         = entry.labor    || '';
    document.getElementById('pmWeeklyMaterials').value     = entry.materials || '';
    document.getElementById('pmWeeklyNotes').value         = entry.notes   || '';
    pmWeeklyCompute();
    ['err-pmWeeklyDate','err-pmWeeklyLabor','err-pmWeeklyMaterials'].forEach(_pmClearErr);
    _pmInputtedBy('pmWeeklyModalTitle', entry);   // 0147
    document.getElementById('pmWeeklyModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

window.pmWeeklyCompute = function() {
    const labor     = parseFloat(document.getElementById('pmWeeklyLabor')?.value)     || 0;
    const materials = parseFloat(document.getElementById('pmWeeklyMaterials')?.value) || 0;
    const fee   = (labor + materials) * (_pmFeePct()/100);
    const total = labor + materials + fee;
    const feeLabel = document.getElementById('pm-calc-fee-label');
    if (feeLabel) feeLabel.textContent = `Management Fee (${_pmFeePct()}%)`;
    document.getElementById('pm-calc-fee').textContent   = '₱' + fee.toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
    document.getElementById('pm-calc-total').textContent = '₱' + total.toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
};

window.pmSaveWeeklyEntry = async function() {
    const entryId   = document.getElementById('pmWeeklyEntryId').value;
    const weekEndingDate = document.getElementById('pmWeeklyDate').value;
    const labor     = parseFloat(document.getElementById('pmWeeklyLabor').value)     || 0;
    const materials = parseFloat(document.getElementById('pmWeeklyMaterials').value) || 0;
    const notes     = document.getElementById('pmWeeklyNotes').value.trim();

    let valid = true;
    if (!weekEndingDate) { _pmShowErr('err-pmWeeklyDate','Please select the week date.'); valid = false; }
    if (labor <= 0 && materials <= 0) { _pmShowErr('err-pmWeeklyLabor','Enter labor or materials amount.'); valid = false; }
    if (!valid) return;

    const managementFee = (labor + materials) * (_pmFeePct()/100);
    const grandTotal    = labor + materials + managementFee;
    const data = { weekEndingDate, labor, materials, managementFee, grandTotal, notes,
                   updatedAt: firebase.firestore.FieldValue.serverTimestamp() };

    const btn = document.querySelector('#pmWeeklyModal .pm-btn-primary');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
        const col = db.collection('constructionProjects').doc(_pmActiveProject.id).collection('weeklyBills');
        if (entryId) {
            await col.doc(entryId).update(data);
        } else {
            data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
            data.status = 'Submitted';
            await col.add(data);
        }
        pmCloseModal('pmWeeklyModal');
        _pmLoadWeeklyEntries();
    } catch(e) {
        alert('Save failed: ' + e.message);
    } finally {
        btn.disabled = false; btn.innerHTML = '<i data-lucide="save" style="width:14px;height:14px;"></i> Save Entry';
        if (window.lucide) lucide.createIcons();
    }
};

window.pmDeleteWeeklyEntry = async function(id) {
    if (!confirm('Delete this weekly entry? This cannot be undone.')) return;
    try {
        await db.collection('constructionProjects').doc(_pmActiveProject.id).collection('weeklyBills').doc(id).delete();
        _pmLoadWeekBuilder();
    } catch(e) { alert('Delete failed: ' + e.message); }
};

// ══════════════════════════════════════════════════════════
// 1b. THIS WEEK — inline bill builder
//   Builds one weeklyBills doc per Friday from labor/materials
//   line entries. Sums into the existing labor/materials/fee/
//   grandTotal schema (+ a new `entries` array) so the partner
//   portal KPIs, Money tab and labor-invoice prefill keep
//   reading exactly what they read before.
// ══════════════════════════════════════════════════════════
const PM_FEE_PCT = 15;   // management fee — default; editable per project

// Active project's management fee %, falling back to the 15% default.
function _pmFeePct() {
    if (CompanyBranch.is(_pmActiveProject)) return 0;   // our own branch: never a fee
    const v = _pmActiveProject && _pmActiveProject.managementFeePct;
    return (v == null || v === '' || isNaN(v)) ? PM_FEE_PCT : Number(v);
}

function _pmPeso(n) { return '₱' + Math.round(Number(n) || 0).toLocaleString('en-US'); }
function _pmFriLabel(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d)) return '—';
    return d.toLocaleDateString('en-PH', { weekday:'short', month:'short', day:'numeric' });
}
function _pmShortDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d)) return '—';
    return d.toLocaleDateString('en-PH', { month:'short', day:'numeric' });
}
function _pmDateStr(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}
function _pmToday() {
    return _pmDateStr(new Date());
}
function _pmShiftDateStr(dateStr, days) {
    const d = new Date((dateStr || _pmToday()) + 'T00:00:00');
    d.setDate(d.getDate() + days);
    return _pmDateStr(d);
}

// ── The words of this page ──────────────────────────────────────────
// A client job makes a bill and sends it to the client. Our own branch
// (js/company-branch.js) only saves the day's costs: same table, same fields,
// same status, other words. `page` = the fixed words of admin.html, by id.
const _PMW_TIP = (add, last) => `1) Pick the day with the arrows.
2) Choose what you paid for: Labor, Materials, Out Source or Overhead.
3) Answer the questions, and add a photo of the receipt if you have one.
4) ${add}
5) ${last}`;
const _PMW_WORDS = {
    client: {
        page: {
            'pmd-page-sub': 'Write down what you paid today, then send the bill to the client.',
            'pmd-bar-label': 'Bill so far:', 'pmd-bar-link': 'See bill',
            'pmd-bill-word': 'Bill for', 'pmd-pays-label': 'Client pays',
            'pmd-past-title': 'Past bills', 'pmd-past-help': 'See what you sent on other days', 'pmd-month-label': 'Sent this month',
            'pmd-soa-in-labor': 'in all bills', 'pmd-soa-in-materials': 'in all bills', 'pmd-soa-in-both': 'in all bills',
            'pmd-add-text': 'Add to the bill',
        },
        tip: _PMW_TIP("Press 'Add to the bill'. The cost shows on the bill and the total updates by itself.",
            "When every cost of the day is on the bill, press 'Send bill to client'."),
        addAmount: a => `Add ${a} to the bill`,
        added: name => name + ' is on the bill',
        empty: 'Nothing on this bill yet. Each cost you add shows here.',
        count: n => n + ' bill' + (n === 1 ? '' : 's'), noPast: 'No bills sent yet.',
        // [mark, button, note]; `was` = the total saved now
        state: {
            none:    () => ['No project', 'Send bill to client', ''],
            loading: () => ['Loading…', 'Send bill to client', ''],
            failed:  () => ['Not loaded', 'Send bill to client', 'The saved bills did not load.'],
            draft:   (was, any) => ['Not sent yet', any ? 'Send bill to client' : 'Send a bill with no costs', 'The client sees this bill only after you send it.'],
            changed: was => ['Change not sent', 'Send the change to client', 'The client still sees the old bill, ' + was + ', until you send this.'],
            total:   was => ['Different total', 'Send the new total', 'The client’s bill is ' + was + ', from when the fee was different. Send this only if the client should pay the new total.'],
            sent:    () => ['Sent to client', 'Sent', 'The client can see this bill now. You can still change it and send it again.'],
        },
        saving: 'Sending…', savingPhotos: 'Sending photos…',
        waitSaving: 'The bill is still being sent. Please wait a moment.',
        waitLoading: 'The bills are still loading. Please wait a moment.',
        waitFailed: 'The saved bills did not load. Press "Try again" first.',
        leave: day => `Some costs for ${day} are not sent yet.\n\nLeave anyway? They will be lost.`,
        typing: 'The cost you are typing is not on the bill yet.\n\nLeave it out and change this one?',
        notLoaded: 'The saved bills have not loaded yet. Please refresh the page and try again.',
        typedOnly: 'You typed a cost that is not on the bill yet. Press "Add to the bill" first, or clear it to send a bill with no costs.',
        typedToo: 'The cost in the form is not on the bill yet.\n\nSend the bill without it?',
        saved: 'Bill sent to client', changeSaved: 'Change sent to client', savedBut: 'Bill sent', notSaved: 'The bill was not sent: ',
        pastTitle: 'Bill for', pastHelp: 'Already sent. To change it, press Back, then go to this day with the arrows.', pastPrint: 'Print this bill',
        daily: 'Daily bill',
        soa: { title: 'Statement of Account', of: kind => kind + ' Statement of Account', code: 'SOA', who: 'Client', all: 'All bills', across: 'across all daily bills' },
    },
    branch: {
        page: {
            'pmd-page-sub': "Write down what you paid today, then save the day's costs.",
            'pmd-bar-label': 'Total so far:', 'pmd-bar-link': 'See the day',
            'pmd-bill-word': 'Costs for', 'pmd-pays-label': 'Total for the day',
            'pmd-past-title': 'Past days', 'pmd-past-help': 'See what you saved on other days', 'pmd-month-label': 'Saved this month',
            'pmd-soa-in-labor': 'in all days', 'pmd-soa-in-materials': 'in all days', 'pmd-soa-in-both': 'in all days',
            'pmd-add-text': 'Add to the day',
        },
        tip: _PMW_TIP("Press 'Add to the day'. The cost shows in the list and the total updates by itself.",
            "When every cost of the day is in the list, press 'Save the day's costs'."),
        addAmount: a => `Add ${a} to the day`,
        added: name => name + ' is added',
        empty: 'No costs on this day yet. Each cost you add shows here.',
        count: n => n + ' day' + (n === 1 ? '' : 's'), noPast: 'No days saved yet.',
        state: {
            none:    () => ['No project', "Save the day's costs", ''],
            loading: () => ['Loading…', "Save the day's costs", ''],
            failed:  () => ['Not loaded', "Save the day's costs", 'The saved days did not load.'],
            draft:   (was, any) => any ? ['Not saved yet', "Save the day's costs", 'These costs are not saved yet.']
                                       : ['Not saved yet', 'Save a day with no costs', 'Nothing is saved for this day yet.'],
            changed: was => ['Change not saved', 'Save the change', 'The saved total is still ' + was + ' until you save this.'],
            sent:    () => ['Saved', 'Saved', 'These costs are saved. You can still change them and save again.'],
        },
        saving: 'Saving…', savingPhotos: 'Saving photos…',
        waitSaving: 'The day is still being saved. Please wait a moment.',
        waitLoading: 'The saved days are still loading. Please wait a moment.',
        waitFailed: 'The saved days did not load. Press "Try again" first.',
        leave: day => `Some costs for ${day} are not saved yet.\n\nLeave anyway? They will be lost.`,
        typing: 'The cost you are typing is not added yet.\n\nLeave it out and change this one?',
        notLoaded: 'The saved days have not loaded yet. Please refresh the page and try again.',
        typedOnly: 'You typed a cost that is not added yet. Press "Add to the day" first, or clear it to save a day with no costs.',
        typedToo: 'The cost in the form is not added yet.\n\nSave the day without it?',
        saved: 'Costs saved', changeSaved: 'Change saved', savedBut: 'Costs saved', notSaved: 'The costs were not saved: ',
        pastTitle: 'Costs for', pastHelp: 'Already saved. To change it, press Back, then go to this day with the arrows.', pastPrint: 'Print this day',
        daily: 'Costs of',
        soa: { title: 'Cost statement', of: kind => kind + ' cost statement', code: 'COST', who: 'Branch owner', all: 'All days', across: 'across all days' },
    },
};
function _pmWeekWords(p) { return _PMW_WORDS[CompanyBranch.is(p) ? 'branch' : 'client']; }
const _pmWeekW = () => _pmWeekWords(_pmActiveProject);

// Put the open project's words on the page. Runs whenever the tab loads a project.
function _pmWeekPageWords() {
    const w = _pmWeekW();
    Object.keys(w.page).forEach(id => _pmSet(id, w.page[id]));
    const tip = document.getElementById('pmd-help-tip');
    if (tip) tip.setAttribute('data-tip', w.tip);
}
// What a saved day adds up to: the client's bill, or for a branch its costs (a day
// marked paid before the switch keeps its old fee on file; the fee is never shown).
function _pmWeekDayTotal(bill) {
    return CompanyBranch.is(_pmActiveProject) ? window.PMShare.directCost([bill]) : Number(bill.grandTotal) || 0;
}

async function _pmLoadWeekBuilder() {
    _pmWeekPageWords();
    _pmStatementShow(false);   // re-entering the tab always shows the builder, not a stale statement
    if (!_pmActiveProject) {
        _pmWeekBills = []; _pmWeekEntries = []; _pmWeekEditingId = null;
        _pmSet('pm-week-date', '—');
        _pmWeekRecompute();
        const hist = document.getElementById('pm-week-history');
        if (hist) hist.innerHTML = '<div class="pmw-empty">Select a project first.</div>';
        _pmWeekShowBuilder(true);
        _pmWeekApplyCat();
        return;
    }
    _pmWeekViewDay = null;            // always land on the editable builder
    const loadingFor = _pmActiveProject.id;
    _pmWeekLoadedFor = null; _pmWeekLoadFailed = false;
    if (!_pmWeekDate) _pmWeekDate = _pmToday();
    _pmWeekSyncBill();                // "Loading…" until the saved bills are here
    try {
        const snap = await db.collection('constructionProjects')
            .doc(_pmActiveProject.id)
            .collection('weeklyBills')
            .orderBy('weekEndingDate', 'desc')
            .get();
        // Another project was opened while this answer was on its way.
        if (!_pmActiveProject || _pmActiveProject.id !== loadingFor) return;
        _pmWeekBills = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        _pmWeekLoadedFor = loadingFor;
    } catch(e) {
        console.warn('PM week load:', e.message);
        if (!_pmActiveProject || _pmActiveProject.id !== loadingFor) return;
        _pmWeekBills = []; _pmWeekLoadFailed = true;
    }
    _pmWeekSyncDraft();
    _pmWeekRenderHistory();
    _pmWeekApplyCat();
    _pmWeekShowBuilder(true);
    _pmLoadLaborContracts();     // labor contracts picker (drawdown reads _pmWeekBills)
    _pmLoadOutsourceContracts(); // out source contracts picker (same _pmWeekBills)
}

// Load the saved bill for the selected Friday into the draft (or start empty).
function _pmWeekSyncDraft() {
    // Switching the loaded bill cancels any in-progress line edit. A cost only
    // typed, not added yet, stays in the form with its photos.
    if (_pmWeekEditEntryId) pmWeekCancelEdit();
    _pmWeekRemoved = null;
    _pmWeekAmountError(false);
    _pmWeekSyncAddBtn();
    const bill = _pmWeekBills.find(b => b.weekEndingDate === _pmWeekDate);
    if (bill) {
        _pmWeekEditingId = bill.id;
        if (Array.isArray(bill.entries) && bill.entries.length) {
            _pmWeekEntries = bill.entries.map(e => ({
                id: _pmUid('we_'),
                type: _pmEntryType(e.type),
                details: e.details || '',
                amount: Number(e.amount) || 0,
                days: Number(e.days) || 0,
                qty: Number(e.qty) || 0,
                unit: e.unit || '',
                category: e.category || '',                              // materials category survives a reopen
                ...(e.contractId ? { contractId: e.contractId } : {}),   // keep the pakyaw/contract link on reload
                // Kept too, or sending the day again would save a split payment as separate ones.
                ...(e.splitTotal > 1 ? { splitGroup: e.splitGroup, splitIndex: e.splitIndex, splitTotal: e.splitTotal } : {}),
                receipts: _pmEntryReceiptList(e)
            }));
        } else {
            // Legacy doc with only labor/materials totals — synthesize two lines.
            _pmWeekEntries = [];
            if (bill.labor)     _pmWeekEntries.push({ id:_pmUid('we_'), type:'labor',     details:'Labor total',     amount:Number(bill.labor)     });
            if (bill.materials) _pmWeekEntries.push({ id:_pmUid('we_'), type:'materials', details:'Materials total', amount:Number(bill.materials) });
        }
    } else {
        _pmWeekEditingId = null;
        _pmWeekEntries = [];
    }
    _pmWeekLoadedSig = _pmWeekSig(_pmWeekEntries);   // "unsaved" = differs from this
    // 0147: who entered this day's bill (none for a day not saved yet).
    if (window.InputtedBy) InputtedBy.mark(document.querySelector('#ws-panel-week .pmw-pagehead-sub'), bill || null);
    _pmSet('pm-week-date', _pmFriLabel(_pmWeekDate));
    _pmSet('pmd-bill-day', _pmFriLabel(_pmWeekDate));
    _pmWeekRenderEntries();
    _pmWeekRecompute();
}

window.pmWeekShift = function(delta) {
    if (!_pmWeekLeaveOk()) return;
    _pmWeekViewDay = null;               // day nav returns to the editable builder
    _pmWeekShowBuilder(true);
    _pmWeekDate = _pmShiftDateStr(_pmWeekDate, delta);
    _pmWeekSyncDraft();
    _pmWeekRenderHistory();
};

// Toggle between the editable builder and the read-only past-bill view.
function _pmWeekShowBuilder(show) {
    const b = document.getElementById('pmw-build');
    const r = document.getElementById('pmw-readonly');
    // The rail's grand total + Save belong to the editable draft; a past bill
    // renders its own totals in the read-only view, so hide the rail action then.
    const action = document.getElementById('pmw-rail-action');
    const bar = document.getElementById('pmd-bar');
    if (b) b.style.display = show ? '' : 'none';
    if (r) r.style.display = show ? 'none' : '';
    if (action) action.style.display = show ? '' : 'none';
    if (bar) bar.style.display = show ? '' : 'none';
}
// One column (phone, small window): the bill is below the form, not beside it.
function _pmWeekOneColumn() { return window.innerWidth <= 1000; }
window.pmWeekSeeBill = function() {
    const el = document.getElementById('pmw-rail-action');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
};
window.pmWeekRetry = function() { return _pmLoadWeekBuilder(); };

// Open / close one of the two rows under the bill ('bills' or 'soa').
window.pmRailToggle = function(which) {
    const body = document.getElementById('pmw-rail-' + which + '-body');
    const chev = document.getElementById('pmw-rail-' + which + '-chev');
    const btn  = document.getElementById('pmw-rail-' + which + '-btn');
    if (!body) return;
    const open = body.style.display !== 'none';
    body.style.display = open ? 'none' : '';
    if (btn) btn.setAttribute('aria-expanded', String(!open));
    if (chev) chev.classList.toggle('open', !open);
};

// Open a past saved bill read-only (from Past bills).
window.pmWeekViewBill = function(id) {
    const bill = _pmWeekBills.find(b => b.id === id);
    if (!bill) return;
    _pmWeekViewDay = id;
    _pmWeekViewFilter = 'all';          // open a past bill showing everything
    _pmWeekShowBuilder(false);
    _pmWeekRenderReadonly(bill);
    _pmWeekRenderHistory();
    // One column: the bill opens above the row that was tapped, out of sight.
    if (_pmWeekOneColumn()) document.getElementById('pmw-readonly').scrollIntoView({ block: 'start' });
};

window.pmWeekBackToToday = function() {
    _pmWeekViewDay = null;
    _pmWeekViewFilter = 'all';
    _pmWeekShowBuilder(true);
    _pmWeekRenderEntries();
    _pmWeekRenderHistory();
};

// Open a receipt stored on a past (read-only) bill entry.
window.pmWeekViewPastReceipt = function(billId, idx) {
    const bill = _pmWeekBills.find(b => b.id === billId);
    if (!bill || !Array.isArray(bill.entries)) return;
    const e = bill.entries[idx];
    if (!e) return;
    const srcs = _pmEntryReceiptList(e).map(r => r.url || r.dataUrl).filter(Boolean);
    if (srcs.length) pmViewReceiptList(srcs, e.details);
};

window.pmWeekAddEntry = function() {
    const detEl  = document.getElementById('pm-week-details');
    const amtEl  = document.getElementById('pm-week-amount');
    const daysEl = document.getElementById('pm-week-days');
    const qtyEl  = document.getElementById('pm-week-qty');
    const unitEl = document.getElementById('pm-week-unit');
    const type   = _pmEntryType(_pmWeekCat);   // from the segmented control
    const details= (detEl ? detEl.value : '').trim();
    const amount = amtEl ? (parseInt(String(amtEl.value).replace(/[^0-9]/g,''), 10) || 0) : 0;
    // Days is Labor-only; quantity + unit is Materials-only. Both are purely
    // informational and don't affect the amount/totals.
    const days   = (type === 'labor' && daysEl) ? (parseInt(String(daysEl.value).replace(/[^0-9]/g,''), 10) || 0) : 0;
    const qty    = (type === 'materials' && qtyEl) ? (parseInt(String(qtyEl.value).replace(/[^0-9]/g,''), 10) || 0) : 0;
    const unit   = (type === 'materials' && unitEl) ? unitEl.value : '';
    if (_pmWeekMustWait()) return;
    if (amount <= 0) { _pmWeekAmountError(true); if (amtEl) amtEl.focus(); return; }
    const fallbackDetails = type === 'labor' ? 'Labor cost' : type === 'both' ? 'Materials & labor'
        : type === 'overhead' ? 'Overhead' : 'Materials';
    const receipts = _receiptsFromStaged(_pmWeekStagedReceipts);
    // Labor lines draw down a labor contract; Out Source ('both') lines draw down an
    // outsource contract. Materials have no contract.
    // Labor can be ticked against SEVERAL jobs at once (same as Project
    // Control's payroll picker): one amount, split pro-rata by what each job
    // still owes, and each leg saved as its OWN entry — the drawdown
    // (_pmContractPaid) sums entries by contractId, so a single entry could
    // only ever credit one job. Out Source stays a single pick.
    const contractIds = (type === 'labor') ? _pmCheckedContractIds() : [];
    const contractId = (type === 'both') ? ((document.getElementById('pm-week-outsource') || {}).value || '') : '';
    // Materials only -- read even when the field is hidden would pick up a
    // value left over from a previous Materials line and stamp it on a Labor
    // one, so the type check is what keeps the two apart.
    let category = (type === 'materials')
        ? String((document.getElementById('pm-week-matcat') || {}).value || '').trim()
        : '';
    // Belt and braces: the "+ Add new category…" row reverts itself, but if
    // it ever survived to here it would be stored as a literal category name.
    if (category === _PM_MATCAT_NEW) category = '';
    // One line per job charged. A single pick (or none) is one entry exactly as
    // before; two or more ticks become one entry each, carrying their share.
    const legs = (contractIds.length > 1)
        ? _pmAllocateAcrossContracts(contractIds, amount)
        : [{ contractId: (type === 'labor' ? (contractIds[0] || '') : contractId), amount }];
    const split = legs.length > 1;
    const group = split ? _pmUid('sp_') : '';
    const mkEntry = (leg, i) => ({
        id: _pmUid('we_'), type,
        details: details || fallbackDetails,
        amount: leg.amount,
        // Days describe the WHOLE payment, so repeating them on every leg would
        // read as N times the work done. Project Control zeroes them on a split
        // for the same reason; the un-split case is untouched.
        days: split ? 0 : days,
        qty, unit,
        // One photo of one payment: it rides on the first leg only, rather than
        // being duplicated into every job's record.
        receipts: i === 0 ? receipts : [],
        contractId: leg.contractId, category,
        ...(split ? { splitGroup: group, splitIndex: i + 1, splitTotal: legs.length } : {})
    });
    let addedId = '';
    if (_pmWeekEditEntryId) {
        // Replace the edited line in place. A line edited onto several jobs
        // becomes several lines, which is why this splices rather than mutates.
        const idx = _pmWeekEntries.findIndex(e => e.id === _pmWeekEditEntryId);
        if (idx >= 0) {
            const rebuilt = legs.map(mkEntry);
            rebuilt[0].id = _pmWeekEditEntryId;   // keep its identity so the list doesn't jump
            // Changing one part of a split payment leaves it a part of that payment.
            const was = _pmWeekEntries[idx];
            if (!split && was.splitTotal > 1 && rebuilt[0].contractId) {
                Object.assign(rebuilt[0], { splitGroup: was.splitGroup, splitIndex: was.splitIndex, splitTotal: was.splitTotal });
            }
            _pmWeekEntries.splice(idx, 1, ...rebuilt);
        }
        _pmWeekEditEntryId = null;
    } else {
        const added = legs.map(mkEntry);
        added.forEach(e => _pmWeekEntries.push(e));
        addedId = added[0].id;
    }
    _pmWeekRemoved = null;
    _pmWeekClearForm();
    _pmWeekRenderEntries();
    _pmWeekRecompute();
    if (addedId) _pmWeekShowRow(addedId);
    // One column: the bill is out of sight, so say that the cost went in.
    if (addedId && _pmWeekOneColumn()) _pmToast(_pmWeekW().added(details || fallbackDetails));
    if (detEl) detEl.focus();
};

// Bring a cost into view inside the bill's own scrolling list (never the page).
function _pmWeekShowRow(id) {
    const host = document.getElementById('pm-week-entries');
    const row = host && host.querySelector('[data-pmd-row="' + id + '"]');
    if (row && host.scrollHeight > host.clientHeight) host.scrollTop = Math.max(0, row.offsetTop - 60);
}

window.pmWeekRemoveEntry = function(id) {
    if (_pmWeekMustWait()) return;
    const at = _pmWeekEntries.findIndex(e => e.id === id);
    if (at < 0) return;
    if (id === _pmWeekEditEntryId) pmWeekCancelEdit();  // abort edit if we're deleting that line
    _pmWeekRemoved = { entry: _pmWeekEntries[at], at };
    _pmWeekEntries = _pmWeekEntries.filter(e => e.id !== id);
    _pmWeekRenderEntries();
    _pmWeekRecompute();
};

// Put the cost removed last back where it was. Offered until the next cost is
// added or changed, the bill is sent, or another day is opened.
window.pmWeekUndoRemove = function() {
    if (!_pmWeekRemoved || _pmWeekMustWait()) return;
    _pmWeekEntries.splice(_pmWeekRemoved.at, 0, _pmWeekRemoved.entry);
    const id = _pmWeekRemoved.entry.id;
    _pmWeekRemoved = null;
    _pmWeekRenderEntries();
    _pmWeekRecompute();
    _pmWeekShowRow(id);
};

// The job a cost was paid against, by its work ("Kitchen tiles"). Blank when it
// has none, or when the contract is no longer there.
function _pmWeekJobName(e) {
    if (!e.contractId) return '';
    const c = (e.type === 'both' ? _pmOutsourceContracts : _pmLaborContracts).find(x => x.id === e.contractId);
    return c ? String(c.scope || c.workerName || '').trim() : '';
}

// The small line under a cost: "6 days, for Kitchen tiles" (labor) or
// "50 bags, for Kitchen (Ana)" (materials). The bill being made and a past bill
// both read it from here.
function _pmWeekMeta(e) {
    const out = [];
    if (e.type === 'labor') {
        if (e.days) out.push(e.days + (Number(e.days) === 1 ? ' day' : ' days'));
        // A split leg says so, or three lines from one payment read as three
        // separate payments.
        if (e.splitTotal > 1) out.push('part ' + e.splitIndex + ' of ' + e.splitTotal);
    } else if (e.qty) {
        out.push(e.qty + (e.unit ? ' ' + e.unit : ''));
    }
    // Materials only -- nothing else carries a category.
    const forWhat = e.type === 'materials' ? String(e.category || '').trim() : _pmWeekJobName(e);
    if (forWhat) out.push('for ' + forWhat);
    return out.join(', ');
}

// Choose what was paid for (Labor / Materials / Out Source / Overhead).
window.pmWeekSetCat = function(cat) {
    _pmWeekCat = _pmEntryType(cat);
    _pmWeekApplyCat();
    const det = document.getElementById('pm-week-details');
    if (det) det.focus();
};

// Each kind of cost asks its own question.
const _PMW_ASK = {
    labor:     ['Who did you pay?',  'Name of the worker or crew'],
    materials: ['What did you buy?', 'Cement'],
    both:      ['What was the job?', 'Aluminum windows'],
    overhead:  ['What was it for?',  'Site office rent'],
};

// Reflect _pmWeekCat in the form (chosen box, question, the fields it needs).
function _pmWeekApplyCat() {
    const cat = _pmWeekCat;
    [['labor', 'pmw-seg-labor'], ['materials', 'pmw-seg-materials'], ['both', 'pmw-seg-both'], ['overhead', 'pmw-seg-overhead']].forEach(([c, id]) => {
        const el = document.getElementById(id);
        if (el) el.setAttribute('aria-pressed', String(cat === c));
    });
    _pmSet('pmd-q-details', _PMW_ASK[cat][0]);
    const det = document.getElementById('pm-week-details');
    if (det) det.placeholder = _PMW_ASK[cat][1];
    // Days is Labor-only; quantity + unit is Materials-only; Mat + Labor has neither.
    const daysWrap = document.getElementById('pm-week-days-wrap');
    if (daysWrap) daysWrap.style.display = cat === 'labor' ? '' : 'none';
    const qtyWrap = document.getElementById('pm-week-qty-wrap');
    if (qtyWrap) qtyWrap.style.display = cat === 'materials' ? '' : 'none';
    // Category is Materials-only, mirroring Project Control. Repopulated on
    // every switch because a labor contract added since the page loaded should
    // be offered without a refresh.
    const matCatWrap = document.getElementById('pm-week-matcat-wrap');
    if (matCatWrap) matCatWrap.style.display = cat === 'materials' ? '' : 'none';
    if (cat === 'materials') _pmPopulateMatCatPicker();
    // "Pay against contract" picker is Labor-only; the Out Source one is 'both'-only.
    const contractWrap = document.getElementById('pm-week-contract-wrap');
    if (contractWrap) contractWrap.style.display = cat === 'labor' ? '' : 'none';
    if (cat === 'labor') _pmPopulateContractPicker();
    if (typeof pmWeekContractHint === 'function') pmWeekContractHint();
    const outsourceWrap = document.getElementById('pm-week-outsource-wrap');
    if (outsourceWrap) outsourceWrap.style.display = cat === 'both' ? '' : 'none';
    if (typeof pmWeekOutsourceHint === 'function') pmWeekOutsourceHint();
    _pmWeekRenderEntries();
    _pmWeekRenderAttach();
}

// Show one kind of cost on the past bill that is open.
window.pmWeekViewFilter = function(f) {
    _pmWeekViewFilter = PM_ENTRY_TYPES.indexOf(f) >= 0 ? f : 'all';
    const bill = _pmWeekBills.find(b => b.id === _pmWeekViewDay);
    if (bill) _pmWeekRenderReadonly(bill);
};

// ── per-line receipt image (Labor / Materials / Mat + Labor all support it) ──

// Stage the chosen image(s) in the add-row; they get attached to the next line added.
// Multiple files can be picked at once, and picking again appends rather than replaces.
window.pmWeekStageReceipt = function(input) {
    const files = input.files ? Array.from(input.files) : [];
    if (!files.length) return;
    let skipped = 0, pending = 0;
    files.forEach(file => {
        if (!file.type.startsWith('image/')) { skipped++; return; }
        pending++;
        const reader = new FileReader();
        reader.onload = e => {
            _pmWeekStagedReceipts.push({ file, dataUrl: e.target.result, url: '' });
            _pmWeekRenderAttach();
        };
        reader.readAsDataURL(file);
    });
    if (skipped) _pmToast(`${skipped} file${skipped === 1 ? '' : 's'} skipped — receipts must be images.`, true);
    input.value = '';   // allow re-picking the same file later
    if (!pending) _pmWeekRenderAttach();
};

// Remove one staged receipt by index.
window.pmWeekRemoveStagedReceipt = function(idx) {
    _pmWeekStagedReceipts.splice(idx, 1);
    _pmWeekRenderAttach();
};

window.pmWeekClearReceipt = function() {
    _pmWeekStagedReceipts = [];
    const input = document.getElementById('pm-week-receipt-input');
    if (input) input.value = '';
    _pmWeekRenderAttach();
};

function _pmWeekRenderAttach() {
    const btn   = document.getElementById('pm-week-attach-btn');
    const label = document.getElementById('pmw-receipt-label');
    const thumb = document.getElementById('pm-week-attach-thumb');
    const n = _pmWeekStagedReceipts.length;
    if (btn) btn.classList.toggle('attached', n > 0);
    if (label) label.textContent = n > 0 ? 'Add another photo' : 'Add photo of receipt';
    _pmSet('pmd-photo-help', n > 0 ? (n === 1 ? '1 photo added' : n + ' photos added') : 'Optional. You can add more than one.');
    if (thumb) {
        if (n > 0) {
            thumb.style.display = 'flex';
            thumb.innerHTML = _pmWeekStagedReceipts.map((r, i) =>
                `<span class="pmw-attach-thumb-item"><img src="${_esc(r.dataUrl || r.url)}" alt="receipt"><button type="button" class="pmw-attach-x" title="Remove this photo" aria-label="Remove this photo" onclick="pmWeekRemoveStagedReceipt(${i})">×</button></span>`
            ).join('');
        } else {
            thumb.style.display = 'none';
            thumb.innerHTML = '';
        }
    }
}

// View an entry's receipts (works for both not-yet-saved data URLs and saved URLs).
window.pmWeekViewEntryReceipt = function(id) {
    const e = _pmWeekEntries.find(x => x.id === id);
    if (!e) return;
    const srcs = _pmEntryReceiptList(e).map(r => r.dataUrl || r.url).filter(Boolean);
    if (srcs.length) pmViewReceiptList(srcs, e.details);
};

// Normalize an entry's receipts into [{ file, dataUrl, url }], tolerating both the
// new receipts[] shape (array of url strings or objects) and the legacy single
// receiptUrl/receiptDataUrl/receiptFile fields on older bills.
function _pmEntryReceiptList(e) {
    if (Array.isArray(e.receipts) && e.receipts.length) {
        return e.receipts.map(r => typeof r === 'string'
            ? { file: null, dataUrl: '', url: r }
            : { file: r.file || null, dataUrl: r.dataUrl || '', url: r.url || '' });
    }
    if (e.receiptUrl || e.receiptDataUrl || e.receiptFile) {
        return [{ file: e.receiptFile || null, dataUrl: e.receiptDataUrl || '', url: e.receiptUrl || '' }];
    }
    return [];
}

// Copy the staged add-row receipts into an entry's receipts[] (fresh array).
function _receiptsFromStaged(arr) {
    return (arr || []).map(s => ({ file: s.file || null, dataUrl: s.dataUrl || '', url: s.url || '' }));
}

function _pmWeekTypedAmount() {
    const el = document.getElementById('pm-week-amount');
    return parseInt(String(el ? el.value : '').replace(/[^0-9]/g, ''), 10) || 0;
}
// "Type how much you paid first." under the amount box.
function _pmWeekAmountError(show) {
    const box = document.getElementById('pmd-amount-box'), msg = document.getElementById('pmd-amount-err');
    const el = document.getElementById('pm-week-amount');
    if (box) box.classList.toggle('is-bad', show);
    if (msg) msg.style.display = show ? '' : 'none';
    if (el) el.setAttribute('aria-invalid', String(show));
}
// The form's title, its main button (it repeats the amount) and Cancel.
function _pmWeekSyncAddBtn() {
    const editing = !!_pmWeekEditEntryId, amount = _pmWeekTypedAmount();
    const cancel = document.getElementById('pm-week-cancel-btn');
    _pmSet('pmd-form-title', editing ? 'Change this cost' : 'Add a cost');
    _pmSet('pmd-add-text', editing ? 'Save this change' : amount ? _pmWeekW().addAmount(_pmPeso(amount)) : _pmWeekW().page['pmd-add-text']);
    if (cancel) cancel.style.display = editing ? '' : 'none';
    const build = document.getElementById('pmw-build');
    if (build) build.classList.toggle('is-editing', editing);
}

// Load an existing line back into the add-row for editing.
window.pmWeekEditEntry = function(id) {
    const en = _pmWeekEntries.find(e => e.id === id);
    if (!en || _pmWeekMustWait()) return;
    if (!_pmWeekEditEntryId && _pmWeekHasTypedLine()
        && !confirm(_pmWeekW().typing)) return;
    _pmWeekEditEntryId = id;
    _pmWeekAmountError(false);
    _pmWeekCat = _pmEntryType(en.type);
    _pmWeekStagedReceipts = _pmEntryReceiptList(en).map(r => ({ file: r.file || null, dataUrl: r.dataUrl || '', url: r.url || '' }));
    _pmWeekApplyCat();   // tab highlight, field visibility, list, attach thumb
    const detEl  = document.getElementById('pm-week-details'); if (detEl)  detEl.value  = en.details || '';
    // Formatted on the way in too — editing an entry must show the same
    // separated number typing it does, not a bare 22222.
    const amtEl  = document.getElementById('pm-week-amount');
    if (amtEl) { amtEl.value = en.amount || ''; _pmFmtAmountInput(amtEl); }
    const daysEl = document.getElementById('pm-week-days');    if (daysEl) daysEl.value = en.days || '';
    const qtyEl  = document.getElementById('pm-week-qty');     if (qtyEl)  qtyEl.value  = en.qty || '';
    const unitEl = document.getElementById('pm-week-unit');    if (unitEl && en.unit) unitEl.value = en.unit;
    // Through the picker rather than a bare .value, so a category recorded
    // before its contract was renamed is re-rendered as an option instead of
    // falling back to blank and being saved away on the next Add.
    if (en.type === 'materials') _pmPopulateMatCatPicker(en.category || '');
    _pmSetContractPicks(en.type === 'labor' && en.contractId ? [en.contractId] : []);
    const oSel = document.getElementById('pm-week-outsource'); if (oSel) oSel.value = (en.type === 'both' ? (en.contractId || '') : '');
    if (typeof pmWeekOutsourceHint === 'function') pmWeekOutsourceHint();
    _pmWeekSyncAddBtn();
    if (detEl) { detEl.focus(); detEl.scrollIntoView({ block: 'nearest' }); }
};

window.pmWeekCancelEdit = function() {
    _pmWeekClearForm();
    _pmWeekRenderEntries();   // the line is no longer marked as being changed
};

// Empty the form: every box, tick and photo.
function _pmWeekClearForm() {
    _pmWeekEditEntryId = null;
    ['pm-week-details', 'pm-week-amount', 'pm-week-days', 'pm-week-qty', 'pm-week-matcat', 'pm-week-outsource'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
    });
    _pmMatCatLastValue = '';
    _pmResetContractPicks();
    if (typeof pmWeekOutsourceHint === 'function') pmWeekOutsourceHint();
    pmWeekClearReceipt();   // clears staged + re-renders the attach control
    _pmWeekAmountError(false);
    _pmWeekSyncAddBtn();
}

// Name and icon of each kind of cost, on the bill and on a past bill.
const _PMW_KIND = {
    labor:     { name: 'Labor',      icon: 'users',   color: '#157a52' },
    materials: { name: 'Materials',  icon: 'package', color: '#4a5a6d' },
    both:      { name: 'Out Source', icon: 'truck',   color: '#6a4ba8' },
    overhead:  { name: 'Overhead',   icon: 'house',   color: '#8a5a3f' },
};

// Drives which groups the entry list and the per-category statements render.
// 'overhead' MUST be here or overhead lines are saved but never shown.
const _PMW_GROUP_TYPES = ['labor', 'materials', 'both', 'overhead'];

// One cost: its name and amount, then the small line with its buttons.
function _pmWeekRowHtml(e, buttons, cls, id) {
    return `<li class="pmd-item${cls || ''}"${id ? ` data-pmd-row="${id}"` : ''}>
        <div class="pmd-item-top"><span class="pmd-item-name">${_esc(e.details)}</span><span class="num">${_pmPeso(e.amount)}</span></div>
        <div class="pmd-item-sub"><span>${_esc(_pmWeekMeta(e))}</span>${buttons}</div>
      </li>`;
}
function _pmWeekPhotoBtn(n, onclick) {
    if (!n) return '';
    const say = n === 1 ? 'See the receipt photo' : 'See the ' + n + ' receipt photos';
    return `<button type="button" class="pmd-ico is-photo" title="${say}" aria-label="${say}" onclick="${onclick}"><i data-lucide="image"></i>${n > 1 ? '<b>' + n + '</b>' : ''}</button>`;
}
function _pmWeekEntryRow(e) {
    return _pmWeekRowHtml(e,
        _pmWeekPhotoBtn(_pmEntryReceiptList(e).length, `pmWeekViewEntryReceipt('${e.id}')`)
        + `<button type="button" class="pmd-ico" title="Change" aria-label="Change this cost" onclick="pmWeekEditEntry('${e.id}')"><i data-lucide="pencil"></i></button>`
        + `<button type="button" class="pmd-ico" title="Remove" aria-label="Remove this cost" onclick="pmWeekRemoveEntry('${e.id}')"><i data-lucide="trash-2"></i></button>`,
        e.id === _pmWeekEditEntryId ? ' is-editing' : '', e.id);
}

// One kind of cost with its total: "Labor ₱2,500", then its rows.
function _pmWeekGroupHtml(type, sum, rows, search) {
    const k = _PMW_KIND[type];
    return `<section class="pmd-group">
        <div class="pmd-group-head"><i data-lucide="${k.icon}" style="color:${k.color};"></i><b>${k.name}</b><span class="num">${_pmPeso(sum)}</span></div>
        ${search || ''}<ul data-pmw-grp="${type}">${rows}</ul>
      </section>`;
}

function _pmWeekRenderEntries() {
    const undo = document.getElementById('pmd-undo');
    if (undo) undo.style.display = _pmWeekRemoved ? '' : 'none';
    _pmSet('pmd-undo-text', _pmWeekRemoved ? 'Removed ' + _pmWeekRemoved.entry.details : '');
    const host = document.getElementById('pm-week-entries');
    if (!host) return;
    const top = host.scrollTop;
    host.innerHTML = _PMW_GROUP_TYPES.map(type => {
        const list = _pmWeekEntries.filter(e => e.type === type);
        if (!list.length) return '';
        // A search box only when there is enough to search.
        return _pmWeekGroupHtml(type, list.reduce((s, e) => s + e.amount, 0), list.map(_pmWeekEntryRow).join(''),
            list.length > 5 ? _pmWeekGroupSearch(type) : '');
    }).join('') || `<p class="pmd-empty">${_pmWeekW().empty}</p>`;
    host.scrollTop = top || 0;
    _pmWeekWireGroupSearch(host);
    if (window.lucide) lucide.createIcons();
}

// Search box under a group's name. `data-pmw-search` says which group it filters.
function _pmWeekGroupSearch(type) {
    const noun = _PMW_KIND[type].name;
    return `<div class="pmw-grp-search">
        <svg class="pmw-grp-search-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" class="pmw-grp-search-input" data-pmw-search="${type}" placeholder="Search ${_esc(noun)}…" aria-label="Search ${_esc(noun)} entries" autocomplete="off">
      </div>`;
}

// Wire each per-category search box to filter its group's rows by name/details.
function _pmWeekWireGroupSearch(host) {
    host.querySelectorAll('.pmw-grp-search-input').forEach(input => {
        const type = input.getAttribute('data-pmw-search');
        const card = host.querySelector(`ul[data-pmw-grp="${type}"]`);
        if (!card) return;
        const rows = [...card.querySelectorAll('.pmd-item')];
        input.addEventListener('input', () => {
            const q = input.value.trim().toLowerCase();
            let shown = 0;
            rows.forEach(row => {
                const name = (row.querySelector('.pmd-item-name')?.textContent || '').toLowerCase();
                const hit = !q || name.includes(q);
                row.style.display = hit ? '' : 'none';
                if (hit) shown++;
            });
            let empty = card.querySelector('.pmw-grp-noresult');
            if (shown === 0) {
                if (!empty) {
                    empty = document.createElement('li');
                    empty.className = 'pmw-grp-noresult';
                    empty.textContent = 'Nothing here with that name.';
                    card.appendChild(empty);
                }
                empty.style.display = '';
            } else if (empty) {
                empty.style.display = 'none';
            }
        });
    });
}

function _pmWeekTotals() {
    const labor    = _pmWeekEntries.filter(e=>e.type==='labor').reduce((s,e)=>s+e.amount,0);
    const matsPure = _pmWeekEntries.filter(e=>e.type==='materials').reduce((s,e)=>s+e.amount,0);
    const combined = _pmWeekEntries.filter(e=>e.type==='both').reduce((s,e)=>s+e.amount,0);
    // Overhead (site rent, utilities, fuel, permits) is a BILLABLE direct cost here:
    // it joins `direct`, so the management fee is charged on it like labor and
    // materials. Kept in its own field as well so the breakdowns can show it as a
    // separate line — the same pattern `combined` follows.
    const overhead = _pmWeekEntries.filter(e=>e.type==='overhead').reduce((s,e)=>s+e.amount,0);
    // `mats` is the client-facing materials figure and folds in combined (supply &
    // install) so all client/billing code stays correct. The admin overview reads
    // the separate `combined` field to report pure materials vs combined.
    const mats   = matsPure + combined;
    const direct = labor + mats + overhead;
    const fee = direct * (_pmFeePct()/100);
    return { labor, matsPure, combined, overhead, mats, direct, fee, grand: direct + fee };
}

function _pmWeekRecompute() {
    const t = _pmWeekTotals();
    _pmSet('pm-week-direct',  _pmPeso(t.direct));
    _pmSet('pm-week-fee-amt', _pmPeso(t.fee));
    _pmSet('pm-week-grand',   _pmPeso(t.grand));
    _pmSet('pm-week-fee-pct', _pmFeePct());
    _pmSet('pmd-bar-total',   _pmPeso(t.grand));
    _pmWeekSyncBill();
}

// The mark beside the bill's title, the Send button and the line under it.
function _pmWeekSyncBill() {
    const st = _pmWeekBillState();
    const bill = _pmWeekBills.find(b => b.id === _pmWeekEditingId);
    // the total saved now (what the client has)
    const [mark, send, note] = _pmWeekW().state[st](_pmPeso(bill ? _pmWeekDayTotal(bill) : 0), _pmWeekEntries.length > 0);
    const badge = document.getElementById('pmw-status-badge');
    if (badge) {
        badge.textContent = mark;
        badge.classList.toggle('is-sent', st === 'sent');
        badge.classList.toggle('is-bad', st === 'failed');
    }
    const btn = document.getElementById('pm-week-save-btn');
    if (btn) {
        btn.disabled = _pmWeekSaving || !['draft', 'changed', 'total'].includes(st);
        btn.classList.toggle('is-sent', st === 'sent' && !_pmWeekSaving);
    }
    if (!_pmWeekSaving) _pmSet('pmd-send-text', send);
    _pmSet('pmd-send-note', note);
    const retry = document.getElementById('pmd-retry');
    if (retry) retry.style.display = st === 'failed' ? '' : 'none';
}

function _pmWeekStatusMeta(status) {
    if (CompanyBranch.is(_pmActiveProject)) return { label: 'Saved', bg: '#f6f3ec', color: '#7c6a45', border: '#e6ddcb', dot: '#9a8a6b' };
    if (status === 'Paid')    return { label: 'Paid',    bg: '#eaf4ef', color: '#0f6342', border: '#c6e6d5', dot: '#157a52' };
    if (status === 'Partial') return { label: 'Partly paid', bg: '#f8ecea', color: '#8f352c', border: '#f0cdc8', dot: '#b4453a' };
    return { label: 'Sent', bg: '#f6f3ec', color: '#7c6a45', border: '#e6ddcb', dot: '#9a8a6b' };
}

function _pmWeekRenderHistory() {
    const host = document.getElementById('pm-week-history');
    const countEl = document.getElementById('pmw-hist-count');
    const monthEl = document.getElementById('pmw-month-total');
    if (!host) return;
    const bills = _pmWeekBills.slice().sort((a, b) => (b.weekEndingDate || '').localeCompare(a.weekEndingDate || ''));
    if (countEl) countEl.textContent = _pmWeekW().count(bills.length);
    // This month only, by the bill's own day. It used to add up every bill ever sent.
    const month = _pmToday().slice(0, 7);
    if (monthEl) monthEl.textContent = _pmPeso(bills.filter(b => String(b.weekEndingDate || '').slice(0, 7) === month)
        .reduce((s, b) => s + _pmWeekDayTotal(b), 0));
    _pmWeekRenderSOATotals();
    if (!bills.length) { host.innerHTML = `<div class="pmw-empty">${_pmWeekW().noPast}</div>`; return; }
    host.innerHTML = bills.map(b => {
        const m = _pmWeekStatusMeta(b.status);
        const n = Array.isArray(b.entries) ? b.entries.length : 0;
        const active = _pmWeekViewDay === b.id;
        return `<button class="pmw-hist-row${active ? ' active' : ''}" onclick="pmWeekViewBill('${_esc(b.id)}')">
            <div class="pmw-hist-main">
              <div class="pmw-hist-date">${_esc(_pmFriLabel(b.weekEndingDate))}</div>
              <div class="pmw-hist-sub num">${_pmPeso(_pmWeekDayTotal(b))}, ${n} cost${n === 1 ? '' : 's'}</div>
            </div>
            <span class="pmw-hist-pill" style="background:${m.bg};color:${m.color};border-color:${m.border};"><span class="pmw-hist-dot" style="background:${m.dot};"></span>${m.label}</span>
            <span class="pmw-hist-chev">›</span>
          </button>`;
    }).join('');
}

// Per-category all-bills totals shown beside each Statement of Account row.
function _pmWeekRenderSOATotals() {
    [['labor', 'pmw-soa-labor'], ['materials', 'pmw-soa-materials'], ['both', 'pmw-soa-both']].forEach(([t, id]) => {
        const total = _pmCatRows(t).reduce((s, r) => s + (Number(r.amount) || 0), 0);
        _pmSet(id, _pmPeso(total));
    });
}

// Read-only render of a past, already-sent bill.
function _pmWeekRoRow(e, billId, idx) {
    return _pmWeekRowHtml(e, _pmWeekPhotoBtn(_pmEntryReceiptList(e).length, `pmWeekViewPastReceipt('${_esc(billId)}',${idx})`));
}

function _pmWeekRenderReadonly(bill) {
    const host = document.getElementById('pmw-readonly');
    if (!host) return;
    const entries = Array.isArray(bill.entries) ? bill.entries : [];
    const entriesSum = entries.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const fee = Number(bill.managementFee) || 0;
    const direct = Number(bill.directCostTotal) || entriesSum || ((Number(bill.grandTotal) || 0) - fee);
    const grand = Number(bill.grandTotal) || (direct + fee);
    const feePct = direct > 0 ? Math.round(fee / direct * 100) : _pmFeePct();
    const m = _pmWeekStatusMeta(bill.status);
    const w = _pmWeekW(), branch = CompanyBranch.is(_pmActiveProject);
    const kinds = _PMW_GROUP_TYPES.filter(type => entries.some(e => _pmEntryType(e.type) === type));
    let html = `<div class="pmd-ro-head">
        <button type="button" class="pmd-btn2" onclick="pmWeekBackToToday()"><i data-lucide="chevron-left"></i>Back</button>
        <div><h3 class="pmd-title">${w.pastTitle} ${_esc(_pmFriLabel(bill.weekEndingDate))}</h3>
          <div class="pmd-help">${w.pastHelp}</div></div>
        <span class="pmd-pill" style="background:${m.bg};color:${m.color};">${m.label}</span>
      </div>`;
    // One kind at a time, only when the bill has more than one.
    if (kinds.length > 1) {
        html += '<div class="pmd-show" role="group" aria-label="Show">' + ['all'].concat(kinds).map(f =>
            `<button type="button" aria-pressed="${_pmWeekViewFilter === f}" onclick="pmWeekViewFilter('${f}')">${f === 'all' ? 'All' : _PMW_KIND[f].name}</button>`).join('') + '</div>';
    }
    kinds.filter(type => _pmWeekViewFilter === 'all' || _pmWeekViewFilter === type).forEach(type => {
        const list = entries.map((e, i) => ({ e, i })).filter(x => _pmEntryType(x.e.type) === type);
        html += _pmWeekGroupHtml(type, list.reduce((s, x) => s + (Number(x.e.amount) || 0), 0),
            list.map(x => _pmWeekRoRow(x.e, bill.id, x.i)).join(''));
    });
    if (!entries.length) {  // legacy bill without an entries[] array, or a day with no expenses
        const old = [['labor', 'Labor total', bill.labor], ['materials', 'Materials total', bill.materials]].filter(x => Number(x[2]));
        html += old.map(([type, details, amount]) => _pmWeekGroupHtml(type, Number(amount), _pmWeekRowHtml({ type, details, amount }, ''))).join('')
            || '<p class="pmd-empty">No costs on this day.</p>';
    }
    html += `<div class="pmd-totals">
        ${branch ? '' : `<div class="pmd-line"><span>Costs</span><span class="num">${_pmPeso(direct)}</span></div>
        <div class="pmd-line"><span>Management fee (${feePct}%)</span><span class="num">${_pmPeso(fee)}</span></div>
        `}<div class="pmd-line pmd-pays"><span>${w.page['pmd-pays-label']}</span><span class="num">${_pmPeso(branch ? direct : grand)}</span></div>
      </div>
      <button type="button" class="pmd-btn2 pmd-print" onclick="window.print()"><i data-lucide="printer"></i>${w.pastPrint}</button>`;
    host.innerHTML = html;
    if (window.lucide) lucide.createIcons();
}

// ── Per-category Statement of Account (project-wide) ──────────────────
// Gathers every entry of one category across all the project's bills.
function _pmCatRows(type) {
    const rows = [];
    (_pmWeekBills || []).slice()
        .sort((a, b) => (a.weekEndingDate || '').localeCompare(b.weekEndingDate || ''))
        .forEach(b => {
            if (Array.isArray(b.entries) && b.entries.length) {
                b.entries.filter(e => e.type === type).forEach(e => rows.push({
                    date: b.weekEndingDate, details: e.details, amount: Number(e.amount) || 0,
                    days: Number(e.days) || 0, qty: Number(e.qty) || 0, unit: e.unit || '',
                    category: e.category || ''
                }));
            } else {
                // Legacy bill without an entries[] array — synthesize from totals.
                if (type === 'labor' && b.labor)         rows.push({ date: b.weekEndingDate, details: 'Labor total',     amount: Number(b.labor) || 0 });
                else if (type === 'materials' && b.materials) rows.push({ date: b.weekEndingDate, details: 'Materials total', amount: Number(b.materials) || 0 });
                else if (type === 'both' && b.combined)  rows.push({ date: b.weekEndingDate, details: 'Materials & labor', amount: Number(b.combined) || 0 });
            }
        });
    return rows;
}

// View every entry that makes up a category's Statement-of-Account total.
// Opens a modal listing each Labor / Materials / Mat+Labor entry across all the
// project's daily bills (date · details · qty/days · amount), with a shortcut to
// still generate the PDF. Triggered by clicking a Statement-of-account row.
// Toggle the full-page statement view against the Daily Expenses builder.
function _pmStatementShow(show) {
    const panel = document.getElementById('ws-panel-week');
    if (!panel) return;
    const head = panel.querySelector('.pmw-pagehead');
    const grid = panel.querySelector('.pmw-grid');
    const stmt = document.getElementById('pmw-statement');
    if (head) head.style.display = show ? 'none' : '';
    if (grid) grid.style.display = show ? 'none' : '';
    if (stmt) stmt.style.display = show ? '' : 'none';
}
window.pmCatViewClose = function() {
    _pmStatementShow(false);
    if (window.innerWidth <= 700) window.scrollTo({ top: 0, behavior: 'auto' });
};

window.pmCatView = function(type) {
    if (!_pmActiveProject) { alert('Select a project first.'); return; }
    const host = document.getElementById('pmw-statement');
    if (!host) return;
    const t      = _pmEntryType(type);
    const label  = t === 'both' ? 'Out Source' : t === 'materials' ? 'Materials' : 'Labor';
    const accent = t === 'both' ? '#7a5bb5' : t === 'materials' ? '#5b6b7e' : '#157a52';
    const code   = t === 'both' ? 'MLB' : t === 'materials' ? 'MAT' : 'LAB';
    const rows   = _pmCatRows(t);
    const total  = rows.reduce((s, r) => s + r.amount, 0);

    // Period (earliest–latest entry date) for the summary band.
    const dates  = rows.map(r => r.date).filter(Boolean).slice().sort();
    const period = dates.length
        ? (dates[0] === dates[dates.length - 1]
            ? _pmShortDate(dates[0])
            : _pmShortDate(dates[0]) + ' – ' + _pmShortDate(dates[dates.length - 1]))
        : '—';

    // Split a YYYY-MM-DD date into a day-number + month badge.
    const badge = (d) => {
        const dt = d ? new Date(d + 'T00:00:00') : null;
        if (!dt || isNaN(dt.getTime())) return { day: '–', mon: '' };
        return { day: dt.getDate(), mon: dt.toLocaleDateString('en-US', { month: 'short' }) };
    };

    const list = rows.length ? rows.map(r => {
        const b = badge(r.date);
        const base = r.days ? `${r.days} day${r.days === 1 ? '' : 's'}`
                   : (r.qty ? `${r.qty}${r.unit ? ' ' + _esc(r.unit) : ''}`
                   : `${_pmWeekW().daily} · ${_esc(_pmShortDate(r.date))}`);
        // Category leads the sub-line here too, matching the entries list.
        const cat  = String(r.category || '').trim();
        const meta = cat ? _esc(cat) + ' · ' + base : base;
        // Searchable by category as well -- "show me everything bought for
        // Tiling" is the question this modal exists to answer.
        const search = `${r.details || ''} ${cat} ${_pmShortDate(r.date)}`.toLowerCase();
        return `<div class="pmcv-row" data-pmcv-search="${_esc(search)}">
            <div class="pmcv-date"><div class="pmcv-date-day">${b.day}</div><div class="pmcv-date-mon">${_esc(b.mon)}</div></div>
            <div class="pmcv-main"><div class="pmcv-title">${_esc(r.details || '—')}</div><div class="pmcv-sub">${meta}</div></div>
            <div class="pmcv-amt num">${_pmPeso(r.amount)}</div>
        </div>`;
    }).join('') : `<div class="pmcv-empty">No ${label.toLowerCase()} entries recorded yet.</div>`;

    const noun = t === 'both' ? 'out source' : t === 'materials' ? 'materials' : 'labor';

    const _pdfIcon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 18 15 15"/></svg>';

    host.innerHTML = `
      <div class="pmst-card">
        <div class="pmst-head">
          <div class="pmst-head-left">
            <button class="pmst-back" type="button" onclick="pmCatViewClose()"><span class="pmst-back-ico">‹</span><span class="pmst-back-txt">Back to Daily Expenses</span></button>
            <div class="pmst-head-title"><span class="pmst-dot" style="background:${accent};"></span><span>${label} — all entries</span></div>
          </div>
          <button class="pmst-pdf" type="button" onclick="pmCatSOA('${t}')">${_pdfIcon} Generate PDF</button>
        </div>
        <!-- desktop summary: 4 tiles -->
        <div class="pmst-summary">
          <div class="pmst-tile"><div class="pmst-tile-label">Total · ${label}</div><div class="pmst-tile-val num" style="color:${accent};">${_pmPeso(total)}</div></div>
          <div class="pmst-tile"><div class="pmst-tile-label">Entries</div><div class="pmst-tile-val num">${rows.length}</div></div>
          <div class="pmst-tile"><div class="pmst-tile-label">Period</div><div class="pmst-tile-val2">${_esc(period)}</div></div>
          <div class="pmst-tile"><div class="pmst-tile-label">Reference</div><div class="pmst-tile-val2">${_pmWeekW().soa.code}-${code}</div></div>
        </div>
        <!-- mobile summary: total leads + pills -->
        <div class="pmst-summary-m">
          <div class="pmst-m-label">Total · ${label}</div>
          <div class="pmst-m-val num" style="color:${accent};">${_pmPeso(total)}</div>
          <div class="pmst-m-pills">
            <span class="pmst-pill">${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}</span>
            <span class="pmst-pill">${_esc(period)}</span>
            <span class="pmst-pill">${_pmWeekW().soa.code}-${code}</span>
          </div>
        </div>
        ${rows.length > 1 ? `<div class="pmst-search">
          <svg class="pmst-search-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input type="text" id="pmcv-search" class="pmst-search-input" placeholder="Search ${_esc(noun)} entries…" aria-label="Search ${_esc(noun)} entries" autocomplete="off">
        </div>` : ''}
        <div class="pmst-list">
          <div class="pmst-listhead"><span class="pmst-c-date">Date</span><span class="pmst-c-details">Details</span><span class="pmst-c-amt">Amount</span></div>
          ${list}
          <div class="pmcv-noresult" style="display:none;">No matching entries.</div>
        </div>
        <div class="pmst-total"><span>Total · ${label}</span><span class="num" style="color:${accent};">${_pmPeso(total)}</span></div>
      </div>
      <button class="pmst-foot-pdf" type="button" onclick="pmCatSOA('${t}')">${_pdfIcon} Generate PDF</button>`;

    // Live search: filter the entry rows by name / date.
    const search = host.querySelector('#pmcv-search');
    if (search) {
        const rowEls = [...host.querySelectorAll('.pmcv-row')];
        const noRes  = host.querySelector('.pmcv-noresult');
        search.addEventListener('input', () => {
            const q = search.value.trim().toLowerCase();
            let shown = 0;
            rowEls.forEach(row => {
                const hit = !q || (row.getAttribute('data-pmcv-search') || '').includes(q);
                row.style.display = hit ? '' : 'none';
                if (hit) shown++;
            });
            if (noRes) noRes.style.display = (q && shown === 0) ? '' : 'none';
        });
    }

    _pmStatementShow(true);
    if (window.innerWidth <= 700) window.scrollTo({ top: 0, behavior: 'auto' });
};

// Normalize a labor name for fuzzy comparison: lowercase, trim, collapse inner
// whitespace, drop punctuation. 'Francis ' / 'francis' / 'Francis.' all match.
function _pmNameKey(name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Levenshtein edit distance — used to catch typo variants like Franics/Francis.
function _pmEditDistance(a, b) {
    a = a || ''; b = b || '';
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        let cur = [i];
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        }
        prev = cur;
    }
    return prev[b.length];
}

// Two names are "the same person" when their normalized keys are within a small
// edit distance (scaled to length) — merges typos like Franics ≈ Francis while
// keeping clearly different names (Francis vs Danilo) apart.
function _pmNamesSimilar(a, b) {
    const ka = _pmNameKey(a), kb = _pmNameKey(b);
    if (!ka || !kb) return ka === kb;
    if (ka === kb) return true;
    const d = _pmEditDistance(ka, kb);
    const maxLen = Math.max(ka.length, kb.length);
    // Allow 1 typo for short names, ~15% of length for longer ones; require a
    // shared first letter so unrelated short names don't collapse together.
    const threshold = maxLen <= 5 ? 1 : Math.max(2, Math.round(maxLen * 0.15));
    return d <= threshold && ka[0] === kb[0];
}

// Group a project's labor rows into one entry per person, merging fuzzy name
// variants. Returns [{ canonical, variants:[names], total, count }] where
// `canonical` is the most-used (then longest) spelling — the display + filter key.
function _pmLaborNameGroups(rows) {
    // First, exact aggregate per raw name (preserves per-spelling totals/counts).
    const exact = new Map();
    rows.forEach(r => {
        const name = (r.details || '').trim() || 'Labor cost';
        const cur = exact.get(name) || { name, total: 0, count: 0 };
        cur.total += Number(r.amount) || 0; cur.count += 1;
        exact.set(name, cur);
    });

    // Then cluster those raw names by fuzzy similarity.
    const groups = [];
    [...exact.values()].forEach(item => {
        const g = groups.find(grp => grp.variants.some(v => _pmNamesSimilar(v.name, item.name)));
        if (g) { g.variants.push(item); g.total += item.total; g.count += item.count; }
        else   { groups.push({ variants: [item], total: item.total, count: item.count }); }
    });

    // Canonical spelling = highest count, tie-break by longest string.
    groups.forEach(g => {
        const best = g.variants.slice().sort((a, b) =>
            (b.count - a.count) || (b.name.length - a.name.length))[0];
        g.canonical = best.name;
        g.names = g.variants.map(v => v.name);
    });
    return groups;
}

// Group rows by EXACT label (case/space-insensitive) — used for materials,
// where similar names (Pipe 1in vs Pipe 2in) are genuinely different items.
// Same return shape as _pmLaborNameGroups so the picker can use either.
function _pmExactNameGroups(rows, blankLabel) {
    const map = new Map();
    rows.forEach(r => {
        const name = (r.details || '').trim() || blankLabel;
        const k = _pmNameKey(name);
        const cur = map.get(k) || { canonical: name, names: [name], total: 0, count: 0 };
        // Keep the most-used spelling as canonical; collect any case variants.
        if (!cur.names.includes(name)) cur.names.push(name);
        cur.total += Number(r.amount) || 0; cur.count += 1;
        map.set(k, cur);
    });
    return [...map.values()];
}

// Per-type config for the SOA picker.
function _pmSOAPickCfg(type) {
    if (type === 'materials')
        return { title: _pmWeekW().soa.of('Materials'), desc: 'Choose a material label to print, or all labels.',
            aria: 'Choose material label for statement', allLabel: 'All labels', blank: 'Materials', noun: 'material',
            groupsOf: rows => _pmExactNameGroups(rows, 'Materials') };
    if (type === 'both')
        return { title: _pmWeekW().soa.of('Out Source'), desc: 'Choose an out source label to print, or all labels.',
            aria: 'Choose out source label for statement', allLabel: 'All labels', blank: 'Materials & labor', noun: 'out source',
            groupsOf: rows => _pmExactNameGroups(rows, 'Materials & labor') };
    return { title: _pmWeekW().soa.of('Labor'), desc: 'Choose a worker / crew name to print, or all names.',
        aria: 'Choose worker for Labor statement', allLabel: 'All names', blank: 'Labor cost', noun: 'labor',
        groupsOf: rows => _pmLaborNameGroups(rows) };
}

// Name/label-picker overlay for the Labor or Materials SOA. Lists one entry per
// distinct name (labor: fuzzy-merged; materials: exact) with the combined total,
// plus an "All" option. Picking one calls pmCatSOA(type, canonicalName).
function _pmSOAPicker(type) {
    const t = (type === 'materials' || type === 'both') ? type : 'labor';
    const cfg = _pmSOAPickCfg(t);
    const rows = _pmCatRows(t);
    if (!rows.length) { alert(`No ${cfg.noun} entries recorded yet.`); return; }

    const groups = cfg.groupsOf(rows);
    const grandTotal = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);

    // Only one name on this project — skip the picker and print it directly.
    if (groups.length === 1) { pmCatSOA(t, groups[0].canonical); return; }

    // Remove any stale picker first.
    const old = document.getElementById('pmLaborSOAPicker');
    if (old) old.remove();

    // data-soa-search holds the lowercased canonical + any merged spellings, so
    // typing a typo variant still surfaces the row.
    const optBtn = (val, title, sub, search) => `
        <button type="button" class="pm-soa-pick-opt" data-soa-name="${_esc(val)}" data-soa-search="${_esc(search || '')}">
          <span class="pm-soa-pick-name">${_esc(title)}</span>
          <span class="pm-soa-pick-sub">${sub}</span>
        </button>`;

    const allOpt = optBtn('__all__', cfg.allLabel,
        `${rows.length} entr${rows.length === 1 ? 'y' : 'ies'} · ${_pmPeso(grandTotal)}`, '');
    const nameOpts = groups.map(g => {
        // Note any merged alternate spellings so the merge is transparent.
        const alts = (g.names || []).filter(n => n !== g.canonical);
        const altNote = alts.length ? ` · incl. ${_esc(alts.join(', '))}` : '';
        const search = (g.names || [g.canonical]).join(' ').toLowerCase();
        return optBtn(g.canonical, g.canonical,
            `${g.count} entr${g.count === 1 ? 'y' : 'ies'} · ${_pmPeso(g.total)}${altNote}`, search);
    }).join('');

    const ov = document.createElement('div');
    ov.id = 'pmLaborSOAPicker';
    ov.className = 'pm-soa-pick-overlay';
    ov.innerHTML = `
      <div class="pm-soa-pick-card" role="dialog" aria-modal="true" aria-label="${_esc(cfg.aria)}">
        <div class="pm-soa-pick-head">
          <div>
            <div class="pm-soa-pick-title">${_esc(cfg.title)}</div>
            <div class="pm-soa-pick-desc">${_esc(cfg.desc)}</div>
          </div>
          <button type="button" class="pm-soa-pick-x" aria-label="Close">×</button>
        </div>
        <div class="pm-soa-pick-search">
          <svg class="pm-soa-pick-search-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input type="text" class="pm-soa-pick-input" placeholder="Search ${_esc(cfg.noun)}…" aria-label="Search ${_esc(cfg.noun)}" autocomplete="off">
        </div>
        <div class="pm-soa-pick-list">
          ${allOpt}
          ${nameOpts}
          <div class="pm-soa-pick-empty" style="display:none;">No matches.</div>
        </div>
      </div>`;
    document.body.appendChild(ov);

    const close = () => ov.remove();
    ov.addEventListener('click', e => {
        if (e.target === ov) { close(); return; }                 // click backdrop
        if (e.target.closest('.pm-soa-pick-x')) { close(); return; }
        const opt = e.target.closest('.pm-soa-pick-opt');
        if (!opt) return;
        const name = opt.getAttribute('data-soa-name');
        close();
        pmCatSOA(t, name);
    });

    // Live search: filter the named options; the "All" row always stays.
    const input = ov.querySelector('.pm-soa-pick-input');
    const emptyEl = ov.querySelector('.pm-soa-pick-empty');
    const nameBtns = [...ov.querySelectorAll('.pm-soa-pick-opt[data-soa-name]:not([data-soa-name="__all__"])')];
    if (input) {
        input.addEventListener('input', () => {
            const q = input.value.trim().toLowerCase();
            let shown = 0;
            nameBtns.forEach(btn => {
                const hit = !q || (btn.getAttribute('data-soa-search') || '').includes(q);
                btn.style.display = hit ? '' : 'none';
                if (hit) shown++;
            });
            if (emptyEl) emptyEl.style.display = (q && shown === 0) ? '' : 'none';
        });
        // Focus the search as the picker opens.
        setTimeout(() => input.focus(), 0);
    }

    document.addEventListener('keydown', function esc(e) {
        if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); }
    });
}
// Back-compat alias.
function _pmLaborSOAPicker() { return _pmSOAPicker('labor'); }

// Labor, Materials & Out Source SOAs get a name/label-picker first: choose one
// worker / material / out-source label (or all) before printing.
window.pmCatSOA = function(type, nameFilter) {
    if (!_pmActiveProject) { alert('Select a project first.'); return; }
    const t = (type === 'materials' || type === 'both') ? type : 'labor';
    if (nameFilter === undefined) { _pmSOAPicker(t); return; }
    const label = t === 'both' ? 'Out Source' : t === 'materials' ? 'Materials' : 'Labor';
    const code  = t === 'both' ? 'MLB' : t === 'materials' ? 'MAT' : 'LAB';
    const soa   = _pmWeekW().soa;   // "Statement of Account" / Client, or "Cost statement" / Branch owner
    const blank = t === 'both' ? 'Materials & labor' : t === 'materials' ? 'Materials' : 'Labor cost';
    let rows = _pmCatRows(t);
    // A specific name/label was chosen — keep its entries. For labor this merges
    // fuzzy spelling variants (Franics ≈ Francis); for materials / out source it's
    // exact label. Blank details normalize to the picker's fallback label.
    const picked = (nameFilter && nameFilter !== '__all__') ? String(nameFilter) : '';
    if (picked) {
        const grp = (t === 'labor') ? _pmLaborNameGroups(rows).find(g => g.canonical === picked || g.names.includes(picked))
                                    : _pmExactNameGroups(rows, blank).find(g => g.canonical === picked || g.names.includes(picked));
        const variants = grp ? grp.names : [picked];
        rows = rows.filter(r => variants.includes((r.details || '').trim() || blank));
    }
    const total = rows.reduce((s, r) => s + r.amount, 0);
    const client  = _pmActiveProject.clientName || _pmActiveProject.projectName || '—';
    const project = _pmActiveProject.projectName || '—';
    const location = _pmActiveProject.location || _pmActiveProject.address || '';
    const today = new Date().toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });
    const fmtDate = d => { try { return new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }); } catch (e) { return d || '—'; } };
    const metaOf = r => t === 'labor' ? (r.days ? r.days + (r.days === 1 ? ' day' : ' days') : '')
        : t === 'materials' ? (r.qty ? r.qty + ' ' + (r.unit || 'pcs') : '')
        : 'supply & install';
    // When a single worker is printed, show the canonical name on every row so
    // merged spellings (Franics/Francis) all read the same on the statement.
    const nameOf = r => picked ? picked : (r.details || '—');
    const descOf = r => nameOf(r) + (metaOf(r) ? ' · ' + metaOf(r) : '');
    const fmtN = n => Math.round(Number(n) || 0).toLocaleString('en-US');
    const dates = rows.map(r => r.date).filter(Boolean).sort();
    const period = dates.length
        ? new Date(dates[0] + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }) + ' – ' +
          new Date(dates[dates.length - 1] + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
        : soa.all;
    const ref = soa.code + '-' + code + '-' + String(rows.length).padStart(3, '0');
    // Subject of the statement: the chosen worker name, or project-wide.
    const subject = picked || 'project-wide';

    const rowsHtml = rows.length
        ? rows.map((r, i) => `<tr style="background:${i % 2 ? '#f4f8f5' : '#fff'};">
            <td class="d">${_esc(fmtDate(r.date))}</td>
            <td class="desc">${_esc(descOf(r))}</td>
            <td class="amt">${fmtN(r.amount)}</td>
          </tr>`).join('')
        : `<tr><td colspan="3" style="text-align:center;color:#9aa8a0;padding:26px;">No ${label.toLowerCase()} entries yet.</td></tr>`;

    const pdfData = {
        label, client, project, location, today, period, ref, subject,
        body: rows.map(r => [fmtDate(r.date), descOf(r), fmtN(r.amount)]),
        total: fmtN(total),
        ack: t === 'labor',
        ackName: picked || '',
        fname: `${ref}-${(picked ? String(picked).replace(/[^A-Za-z0-9]+/g, '') + '-' : '')}${(String(project).replace(/[^A-Za-z0-9]+/g, '') || 'project')}.pdf`
    };
    const pdfJson = JSON.stringify(pdfData).replace(/</g, '\\u003c');

    const w = window.open('', '_blank');
    if (!w) { alert('Please allow pop-ups to open the statement.'); return; }
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${_esc(ref)} — ${_esc(label)} — ${_esc(client)}</title>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"><\/script>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js"><\/script>
    <style>
      *{box-sizing:border-box;margin:0;padding:0;}
      body{font-family:Arial,Helvetica,sans-serif;color:#1a2620;background:#e9ece9;padding:32px;}
      .sheet{max-width:720px;margin:0 auto;background:#fff;border-radius:8px;box-shadow:0 20px 60px -20px rgba(0,0,0,.3);overflow:hidden;}
      .body{padding:34px 44px;}
      .head{text-align:center;border-bottom:2px solid #14532d;padding-bottom:18px;}
      .company{font-size:21px;font-weight:800;color:#15803d;letter-spacing:.01em;}
      .subtitle{font-size:11px;color:#7b8a82;margin-top:4px;letter-spacing:.04em;}
      .doctitle{font-size:15px;font-weight:700;color:#14532d;letter-spacing:.1em;margin-top:18px;}
      .docsub{font-size:12px;color:#7b8a82;margin-top:3px;}
      .meta{display:flex;flex-wrap:wrap;padding:18px 0;border-bottom:1px solid #e6ece8;}
      .meta>div{width:50%;margin-bottom:14px;}
      .meta-l{font-size:9px;letter-spacing:.1em;text-transform:uppercase;color:#a3b0a8;}
      .meta-v{font-size:13px;font-weight:700;color:#1a2620;margin-top:3px;}
      .meta-v.mono{font-family:'Courier New',monospace;}
      table{width:100%;border-collapse:collapse;margin-top:18px;}
      thead th{background:#14532d;color:#fff;font-size:10px;letter-spacing:.06em;text-transform:uppercase;padding:11px 8px;text-align:left;}
      thead th.r{text-align:right;padding-right:16px;} thead th:first-child{padding-left:16px;}
      tbody td{font-size:12.5px;color:#26342c;padding:11px 8px;border-bottom:1px solid #eef3f0;}
      td.d{width:90px;padding-left:16px;color:#5b6b62;font-family:'Courier New',monospace;}
      td.amt{width:130px;text-align:right;padding-right:16px;font-family:'Courier New',monospace;font-weight:700;}
      tfoot td{background:#14532d;color:#fff;font-weight:700;}
      tfoot .lbl{padding:14px 8px 14px 16px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;}
      tfoot .tot{text-align:right;padding:14px 16px;font-family:'Courier New',monospace;font-size:17px;}
      .note{padding:16px 0 0;font-size:10px;color:#a3b0a8;line-height:1.6;}
      .ack{margin-top:24px;padding:18px 20px;border:1px solid #d7e3db;border-radius:8px;background:#f9fbfa;}
      .ack-title{font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#14532d;margin-bottom:8px;}
      .ack-text{font-size:12px;color:#3a4a41;line-height:1.7;}
      .sig-row{display:flex;gap:28px;margin-top:34px;}
      .sig-block{flex:1;text-align:center;}
      .sig-space{height:30px;}
      .sig-line{border-top:1px solid #6b7b72;padding-top:5px;font-size:10px;color:#5b6b62;letter-spacing:.04em;}
      .sig-name{font-size:11px;font-weight:700;color:#1a2620;margin-top:3px;}
      .foot{border-top:1px solid #e6ece8;background:#f6f8f7;padding:14px 44px;display:flex;justify-content:flex-end;gap:12px;}
      .btn-print{background:#fff;color:#14532d;border:1.5px solid #14532d;border-radius:11px;padding:12px 22px;font:700 13px Arial;cursor:pointer;}
      .btn-pdf{background:#15803d;color:#fff;border:none;border-radius:11px;padding:12px 26px;font:700 13px Arial;cursor:pointer;}
      @media print{body{background:#fff;padding:0;}.sheet{box-shadow:none;border-radius:0;max-width:none;}.foot{display:none;}}
    </style></head><body>
      <div class="sheet">
        <div class="body">
          <div class="head">
            <div class="company">DAC'S BUILDING DESIGN SERVICES</div>
            <div class="subtitle">Building Design &middot; Construction Management${location ? ' &middot; ' + _esc(location) : ''}</div>
            <div class="doctitle">${soa.title.toUpperCase()}</div>
            <div class="docsub">${_esc(label)} &middot; ${_esc(subject)}</div>
          </div>
          <div class="meta">
            <div><div class="meta-l">Project</div><div class="meta-v">${_esc(project)}</div></div>
            <div><div class="meta-l">${soa.who}</div><div class="meta-v">${_esc(client)}</div></div>
            ${picked ? `<div><div class="meta-l">${t === 'both' ? 'Out Source' : t === 'materials' ? 'Material' : 'Worker / Crew'}</div><div class="meta-v">${_esc(picked)}</div></div>` : ''}
            <div><div class="meta-l">Period</div><div class="meta-v">${_esc(period)}</div></div>
            <div><div class="meta-l">Ref no.</div><div class="meta-v mono">${_esc(ref)}</div></div>
          </div>
          <table>
            <thead><tr><th>Date</th><th>Description</th><th class="r">Amount</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
            <tfoot><tr><td class="lbl" colspan="2">Total (PHP)</td><td class="tot">${fmtN(total)}</td></tr></tfoot>
          </table>
          ${t === 'labor' ? `<div class="ack">
            <div class="ack-title">Acknowledgment</div>
            <div class="ack-text">I, <strong>${_esc(picked || 'the undersigned')}</strong>, hereby acknowledge receipt of the amount of <strong>PHP ${fmtN(total)}</strong> as full payment for labor rendered on the above project.</div>
            <div class="sig-row">
              <div class="sig-block"><div class="sig-space"></div><div class="sig-line">Worker's Signature</div><div class="sig-name">${_esc(picked || '—')}</div></div>
              <div class="sig-block"><div class="sig-space"></div><div class="sig-line">Prepared by</div></div>
              <div class="sig-block"><div class="sig-space"></div><div class="sig-line">Approved by</div></div>
            </div>
          </div>` : ''}
          <div class="note">Amounts in PHP. This statement lists every ${_esc(label)} entry ${soa.across} for the period. Generated ${_esc(today)} &middot; DAC'S admin portal.</div>
        </div>
        <div class="foot">
          <button class="btn-print" onclick="window.print()">Print</button>
          <button class="btn-pdf" onclick="downloadPDF()">Download PDF</button>
        </div>
      </div>
      <script>
        var D = ${pdfJson};
        function downloadPDF(){
          if(!window.jspdf || !window.jspdf.jsPDF){ alert('PDF library still loading — try again in a moment.'); return; }
          var doc = new window.jspdf.jsPDF({ orientation:'portrait', unit:'mm', format:'a4' });
          var pw = doc.internal.pageSize.getWidth();
          doc.setFont('helvetica','bold'); doc.setFontSize(16); doc.setTextColor(21,128,61);
          doc.text("DAC'S BUILDING DESIGN SERVICES", pw/2, 18, {align:'center'});
          doc.setFont('helvetica','normal'); doc.setFontSize(8.5); doc.setTextColor(123,138,130);
          doc.text("Building Design - Construction Management" + (D.location ? " - " + D.location : ""), pw/2, 24, {align:'center'});
          doc.setFont('helvetica','bold'); doc.setFontSize(12); doc.setTextColor(20,83,45);
          doc.text("${soa.title.toUpperCase()}", pw/2, 33, {align:'center'});
          doc.setFont('helvetica','normal'); doc.setFontSize(9); doc.setTextColor(123,138,130);
          doc.text(D.label + " - " + (D.subject || "project-wide"), pw/2, 38, {align:'center'});
          doc.setFontSize(7.5); doc.setTextColor(150,160,152);
          doc.text("PROJECT", 14, 50); doc.text("${soa.who.toUpperCase()}", pw/2, 50);
          doc.text("PERIOD", 14, 63); doc.text("REF NO.", pw/2, 63);
          doc.setFont('helvetica','bold'); doc.setFontSize(11); doc.setTextColor(26,38,32);
          doc.text(String(D.project), 14, 56); doc.text(String(D.client), pw/2, 56);
          doc.text(String(D.period), 14, 69); doc.text(String(D.ref), pw/2, 69);
          doc.autoTable({
            startY: 76,
            head: [['DATE','DESCRIPTION','AMOUNT']],
            body: D.body,
            foot: [[ {content:'TOTAL (PHP)', colSpan:2, styles:{halign:'left'}}, {content:D.total, styles:{halign:'right'}} ]],
            theme:'grid',
            headStyles:{ fillColor:[20,83,45], textColor:255, fontStyle:'bold', fontSize:8.5 },
            footStyles:{ fillColor:[20,83,45], textColor:255, fontStyle:'bold', fontSize:11 },
            styles:{ fontSize:9, cellPadding:2.6, textColor:[38,52,44], lineColor:[238,243,240], lineWidth:0.1 },
            alternateRowStyles:{ fillColor:[244,248,245] },
            columnStyles:{ 0:{cellWidth:28}, 2:{halign:'right',cellWidth:36,fontStyle:'bold'} }
          });
          var fy = doc.lastAutoTable.finalY + 8;
          if (D.ack) {
            var ackName = D.ackName || 'the undersigned';
            doc.setDrawColor(215,227,219); doc.setFillColor(249,251,250);
            doc.roundedRect(14, fy, pw - 28, 50, 2, 2, 'FD');
            doc.setFont('helvetica','bold'); doc.setFontSize(9); doc.setTextColor(20,83,45);
            doc.text("ACKNOWLEDGMENT", 20, fy + 9);
            doc.setFont('helvetica','normal'); doc.setFontSize(8.5); doc.setTextColor(58,74,65);
            doc.text(doc.splitTextToSize("I, " + ackName + ", hereby acknowledge receipt of the amount of PHP " + D.total + " as full payment for labor rendered on the above project.", pw - 40), 20, fy + 16);
            var sy = fy + 42, colW = (pw - 28) / 3;
            doc.setDrawColor(107,123,114);
            [["Worker's Signature", D.ackName || ''], ["Prepared by", ""], ["Approved by", ""]].forEach(function(c, i){
              var cx = 14 + colW * i + 8, cw = colW - 16;
              doc.line(cx, sy, cx + cw, sy);
              doc.setFontSize(7.5); doc.setTextColor(91,107,98);
              doc.text(c[0], cx + cw / 2, sy + 4, {align:'center'});
              if (c[1]) { doc.setFont('helvetica','bold'); doc.setFontSize(8); doc.setTextColor(26,38,32); doc.text(c[1], cx + cw / 2, sy + 8, {align:'center'}); doc.setFont('helvetica','normal'); }
            });
            fy += 58;
          }
          doc.setFont('helvetica','normal'); doc.setFontSize(8); doc.setTextColor(150,160,152);
          doc.text(doc.splitTextToSize("Amounts in PHP. This statement lists every " + D.label + " entry ${soa.across} for the period. Generated " + D.today + " - DAC'S admin portal.", pw - 28), 14, fy);
          doc.save(D.fname);
        }
      <\/script>
    </body></html>`);
    w.document.close();
};

window.pmWeekSave = async function() {
    if (!_pmActiveProject) { alert('Please select a client project first.'); return; }
    const w = _pmWeekW();   // the words of the project being saved
    // A day with no expenses is a valid ₱0 bill. Only two things stop an empty save:
    if (!_pmWeekEntries.length) {
        // bills not loaded: the day may already have one, and this would add a second.
        if (_pmWeekLoadedFor !== _pmActiveProject.id) {
            alert(w.notLoaded); return;
        }
        // a typed line that was never added would be lost.
        if (_pmWeekHasTypedLine()) {
            alert(w.typedOnly); return;
        }
    } else if (_pmWeekHasTypedLine()) {
        if (!confirm(w.typedToo)) return;
        // A saved line loaded back for changing goes back to what it was. Left in
        // the form, it would be added a second time.
        if (_pmWeekEditEntryId) pmWeekCancelEdit();
    }
    const btn = document.getElementById('pm-week-save-btn');
    const btnText = document.getElementById('pmd-send-text');
    _pmWeekRemoved = null;
    // Normalize every entry to a receipts[] of { file, dataUrl, url } so old and new
    // lines share one upload path.
    _pmWeekEntries.forEach(e => { e.receipts = _pmEntryReceiptList(e); });
    // The bill as it was when Send was pressed: photos take a while, and another
    // project can be opened from the Projects page before they are up.
    const pid = _pmActiveProject.id, day = _pmWeekDate, lines = _pmWeekEntries, billId = _pmWeekEditingId, t = _pmWeekTotals();
    const pending = lines.reduce((n, e) => n + e.receipts.filter(r => r.file && !r.url).length, 0);
    _pmWeekSaving = true;   // until the saved bill is read back, nothing on this one may move
    if (btn) btn.disabled = true;
    if (btnText) btnText.textContent = pending ? w.savingPhotos : w.saving;
    let rcptFails = 0;
    try {
        // Upload any newly-attached receipt images to storage, fill in their URLs.
        // A failed upload must NOT abort the save — the bill (line data) is what
        // matters most, so we skip the failed image and warn afterward.
        if (pending && typeof storage !== 'undefined') {
            for (let i = 0; i < lines.length; i++) {
                const en = lines[i];
                for (let j = 0; j < en.receipts.length; j++) {
                    const r = en.receipts[j];
                    if (r.file && !r.url) {
                        try {
                            const ext = (r.file.name.split('.').pop() || 'jpg').toLowerCase();
                            const path = `weeklyBillReceipts/${pid}/${day}_${i}_${j}_${Date.now()}.${ext}`;
                            const ref = storage.ref(path);
                            await ref.put(r.file);
                            r.url = await ref.getDownloadURL();
                        } catch (upErr) {
                            console.warn('Receipt upload failed for line', i, 'receipt', j, '—', upErr.message);
                            rcptFails++;
                        }
                    }
                }
            }
        }
        const data = {
            weekEndingDate: day,
            labor: t.labor,
            materials: t.mats,              // client-facing, includes combined
            combined: t.combined,          // supply & install portion (admin breakdown)
            overhead: t.overhead,          // site running costs — billable, already inside directCostTotal
            directCostTotal: t.direct,     // labor + materials + overhead; client prefers this field
            managementFee: t.fee,
            grandTotal: t.grand,
            entries: lines.map(e => {
                const urls = (e.receipts || []).map(r => r.url).filter(Boolean);
                return { type:e.type, details:e.details, amount:e.amount,
                    ...(e.days ? { days:e.days } : {}),
                    ...(e.qty  ? { qty:e.qty, unit:e.unit || 'pcs' } : {}),
                    ...(e.category ? { category: e.category } : {}),         // materials only; what it was bought for
                    ...(e.contractId ? { contractId: e.contractId } : {}),   // pakyaw/contract drawdown link
                    // Which legs came from ONE payment. Kept so a split still
                    // reads as a split after a reload; entries is free-form
                    // jsonb (0020), so this needs no migration — but a key that
                    // is not listed here is silently dropped on save.
                    ...(e.splitTotal > 1 ? { splitGroup: e.splitGroup, splitIndex: e.splitIndex, splitTotal: e.splitTotal } : {}),
                    ...(urls.length ? { receipts: urls, receiptUrl: urls[0] } : {}) };  // receiptUrl kept for legacy readers
            }),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        };
        const col = db.collection('constructionProjects').doc(pid).collection('weeklyBills');
        if (billId) {
            await col.doc(billId).update(data);
        } else {
            data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
            data.status = 'Submitted';
            await col.add(data);
        }
        _pmWeekSaving = false;
        if (_pmActiveProject && _pmActiveProject.id === pid) await _pmLoadWeekBuilder();
        if (rcptFails) {
            _pmToast(`${w.savedBut}, but ${rcptFails} photo${rcptFails === 1 ? '' : 's'} did not upload. The costs are safe. Add the photo${rcptFails === 1 ? '' : 's'} again.`, true);
        } else {
            _pmToast(billId ? w.changeSaved : w.saved);
        }
    } catch(e) {
        _pmToast(w.notSaved + e.message, true);
    } finally {
        _pmWeekSaving = false;
        _pmWeekSyncBill();      // the button's words again, sent or not
    }
};

// Minimalist toast — white card, thin accent, soft shadow (matches the PM design).
function _pmToast(msg, isError = false) {
    const color = isError ? 'var(--pm-danger, #b4453a)' : 'var(--pm-green, #157a52)';
    const t = document.createElement('div');
    t.className = 'pm-toast';
    t.innerHTML = `<span style="color:${color};font-weight:700;">${isError ? '✕' : '✓'}</span><span>${_esc(msg)}</span>`;
    t.style.borderLeftColor = isError ? '#b4453a' : '#157a52';
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 220); }, 2400);
}

// ══════════════════════════════════════════════════════════
// 2. MATERIALS PROCUREMENT LIST
// ══════════════════════════════════════════════════════════

async function _pmLoadProcItems() {
    const tbody = document.getElementById('pm-proc-tbody');
    if (!tbody) return;
    if (!_pmActiveProject) {
        tbody.innerHTML = '<tr><td colspan="8" class="pm-empty-row">Select a client project above.</td></tr>';
        _pmProcUpdateStats([]);
        return;
    }
    tbody.innerHTML = '<tr><td colspan="8" class="pm-empty-row" style="color:#9ca3af;">Loading…</td></tr>';
    try {
        const snap = await db.collection('constructionProjects')
            .doc(_pmActiveProject.id)
            .collection('procurementList')
            .orderBy('createdAt','desc')
            .get();
        _pmProcItems = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        _pmProcApplyFilters();
        _pmProcUpdateStats(_pmProcItems);
    } catch(e) {
        tbody.innerHTML = `<tr><td colspan="8" class="pm-empty-row">Error: ${_esc(e.message)}</td></tr>`;
    }
}

function _pmProcUpdateStats(items) {
    const unresolved = items.filter(i => ['Pending','Assigned to Client','Assigned to Admin'].includes(i.status)).length;
    _pmSet('pm-proc-total',   items.length);
    _pmSet('pm-proc-pending', unresolved);
    _pmSet('pm-proc-company', items.filter(i => i.boughtBy === 'company').length);
    _pmSet('pm-proc-client',  items.filter(i => i.boughtBy === 'client').length);
    const badge = document.getElementById('pm-proc-badge');
    if (badge) { badge.textContent = unresolved; badge.style.display = unresolved ? '' : 'none'; }
}

function _pmProcRenderTable(items) {
    const tbody = document.getElementById('pm-proc-tbody');
    if (!tbody) return;
    if (!items.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="pm-empty-row">No items yet. Click "Add Item" to create the procurement list.</td></tr>';
        return;
    }
    const rowClass = {
        'Pending'           : 'pm-row-pending',
        'Assigned to Client': 'pm-row-pending',
        'Assigned to Admin' : 'pm-row-pending',
        'Bought by Company' : 'pm-row-company',
        'Bought by Client'  : 'pm-row-client'
    };
    const badgeClass = {
        'Pending'           : 'pm-badge pm-badge-pending',
        'Assigned to Client': 'pm-badge pm-badge-partial',
        'Assigned to Admin' : 'pm-badge pm-badge-partial',
        'Bought by Company' : 'pm-badge pm-badge-company',
        'Bought by Client'  : 'pm-badge pm-badge-client'
    };

    tbody.innerHTML = items.map(it => {
        const rc  = rowClass[it.status]  || '';
        const bc  = badgeClass[it.status] || 'pm-badge';
        const est = it.estPrice    ? _fmt(it.estPrice)    : '—';
        const act = it.actualAmount ? _fmt(it.actualAmount) : '—';
        const buyer = it.boughtBy === 'client'         ? 'Client'
                    : it.boughtBy === 'company'        ? 'Company (Admin)'
                    : it.status === 'Assigned to Client' ? 'Client (pending)'
                    : it.status === 'Assigned to Admin'  ? 'Admin (pending)'
                    : '—';

        const receiptBtn = it.receiptUrl
            ? `<button class="pm-tbl-btn pm-tbl-btn-view" data-pm-action="receipt"><i data-lucide="eye" style="width:12px;height:12px;"></i> View</button>`
            : '<span style="color:#d1d5db;font-size:12px;">—</span>';

        const isUnresolved = ['Pending','Assigned to Client','Assigned to Admin'].includes(it.status);
        const actionBtn = isUnresolved
            ? `<button class="pm-tbl-btn pm-tbl-btn-buy" data-pm-action="buy"><i data-lucide="check" style="width:12px;height:12px;"></i> Mark Bought</button>
               <button class="pm-tbl-btn pm-tbl-btn-edit" data-pm-action="edit"><i data-lucide="pencil" style="width:12px;height:12px;"></i></button>
               <button class="pm-tbl-btn pm-tbl-btn-delete" data-pm-action="delete"><i data-lucide="trash-2" style="width:12px;height:12px;"></i></button>`
            : `<span style="color:#9ca3af;font-size:12px;font-style:italic;">Done</span>`;

        return `<tr class="${rc}" data-pm-id="${_esc(it.id)}">
            <td><strong>${_esc(it.item||'—')}</strong>${it.notes ? `<div style="font-size:11.5px;color:#6b7280;margin-top:2px;">${_esc(it.notes)}</div>`:''}</td>
            <td style="color:#6b7280;">${_esc(it.qty||'—')}</td>
            <td>${est}</td>
            <td><span class="${bc}">${_esc(it.status||'—')}</span></td>
            <td style="font-weight:600;">${act}</td>
            <td>${_esc(buyer)}</td>
            <td>${receiptBtn}</td>
            <td>${actionBtn}</td>
        </tr>`;
    }).join('');
    if (!tbody._handlerAttached) {
        tbody._handlerAttached = true;
        tbody.addEventListener('click', ev => {
            const btn = ev.target.closest('[data-pm-action]');
            if (!btn) return;
            const tr  = btn.closest('[data-pm-id]');
            if (!tr) return;
            const it  = _pmProcItems.find(x => x.id === tr.getAttribute('data-pm-id'));
            if (!it) return;
            switch (btn.getAttribute('data-pm-action')) {
                case 'receipt': pmViewReceipt(it.receiptUrl, it.item); break;
                case 'buy':     pmOpenCompanyBuyModal(it); break;
                case 'edit':    pmEditProcItem(it); break;
                case 'delete':  pmDeleteProcItem(it.id); break;
            }
        });
    }
    if (window.lucide) lucide.createIcons();
}

// Combine the status pill (all/pending/bought) with the free-text search.
function _pmProcApplyFilters() {
    const q = (document.getElementById('pm-proc-search')?.value || '').toLowerCase();
    const pendingSet = ['Pending','Assigned to Client','Assigned to Admin'];
    const boughtSet  = ['Bought by Company','Bought by Client'];
    const rows = _pmProcItems.filter(it => {
        if (_pmProcFilter === 'pending' && !pendingSet.includes(it.status)) return false;
        if (_pmProcFilter === 'bought'  && !boughtSet.includes(it.status))  return false;
        return (it.item || '').toLowerCase().includes(q);
    });
    _pmProcRenderTable(rows);
}
window.pmProcFilter = function() { _pmProcApplyFilters(); };
window.pmProcSetFilter = function(f, btn) {
    _pmProcFilter = f;
    document.querySelectorAll('#ws-panel-materials .pm-filter-pill').forEach(p => p.classList.remove('active'));
    if (btn) btn.classList.add('active');
    _pmProcApplyFilters();
};

window.pmOpenAddItemModal = function() {
    if (!_pmActiveProject) { alert('Please select a client project first.'); return; }
    document.getElementById('pmAddItemTitle').textContent = 'Add Procurement Item';
    document.getElementById('pmAddItemId').value    = '';
    document.getElementById('pmAddItemName').value  = '';
    document.getElementById('pmAddItemQty').value   = '';
    document.getElementById('pmAddItemEst').value   = '';
    document.getElementById('pmAddItemNotes').value = '';
    ['err-pmAddItemName','err-pmAddItemQty'].forEach(_pmClearErr);
    _pmInputtedBy('pmAddItemTitle', null);   // 0147
    document.getElementById('pmAddItemModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

window.pmEditProcItem = function(item) {
    document.getElementById('pmAddItemTitle').textContent   = 'Edit Item';
    document.getElementById('pmAddItemId').value    = item.id;
    document.getElementById('pmAddItemName').value  = item.item  || '';
    document.getElementById('pmAddItemQty').value   = item.qty   || '';
    document.getElementById('pmAddItemEst').value   = item.estPrice || '';
    document.getElementById('pmAddItemNotes').value = item.notes || '';
    ['err-pmAddItemName','err-pmAddItemQty'].forEach(_pmClearErr);
    _pmInputtedBy('pmAddItemTitle', item);   // 0147
    document.getElementById('pmAddItemModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

window.pmSaveProcItem = async function() {
    const itemId = document.getElementById('pmAddItemId').value;
    const name   = document.getElementById('pmAddItemName').value.trim();
    const qty    = document.getElementById('pmAddItemQty').value.trim();
    const est    = parseFloat(document.getElementById('pmAddItemEst').value) || null;
    const notes  = document.getElementById('pmAddItemNotes').value.trim();

    let valid = true;
    if (!name) { _pmShowErr('err-pmAddItemName','Item name is required.'); valid = false; }
    if (!qty)  { _pmShowErr('err-pmAddItemQty','Quantity is required.'); valid = false; }
    if (!valid) return;

    const data = { item: name, qty, estPrice: est, notes,
                   updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
    const btn = document.querySelector('#pmAddItemModal .pm-btn-primary');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
        const col = db.collection('constructionProjects').doc(_pmActiveProject.id).collection('procurementList');
        if (itemId) {
            await col.doc(itemId).update(data);
        } else {
            data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
            data.status    = 'Pending';
            data.boughtBy  = null;
            data.actualAmount = null;
            data.receiptUrl   = null;
            await col.add(data);
        }
        pmCloseModal('pmAddItemModal');
        _pmLoadProcItems();
    } catch(e) {
        alert('Save failed: ' + e.message);
    } finally {
        btn.disabled = false; btn.innerHTML = '<i data-lucide="save" style="width:14px;height:14px;"></i> Save Item';
        if (window.lucide) lucide.createIcons();
    }
};

window.pmDeleteProcItem = async function(id) {
    if (!confirm('Delete this procurement item?')) return;
    try {
        await db.collection('constructionProjects').doc(_pmActiveProject.id).collection('procurementList').doc(id).delete();
        _pmLoadProcItems();
    } catch(e) { alert('Delete failed: ' + e.message); }
};

// ── Company Buy Modal ─────────────────────────────────────
window.pmOpenCompanyBuyModal = function(item) {
    _pmCompanyBuyItemData = item;
    _pmCompanyReceiptFile = null;
    document.getElementById('pmCompanyBuyItemId').value        = item.id;
    document.getElementById('pmCompanyBuyItemName').textContent = item.item || '—';
    document.getElementById('pmCompanyBuyItemQty').textContent  = item.qty  || '—';
    document.getElementById('pmCompanyBuyItemEst').textContent  = item.estPrice ? _fmt(item.estPrice) : '—';
    document.getElementById('pmCompanyBuyAmount').value         = '';
    document.getElementById('pmCompanyBuyNotes').value          = '';
    document.getElementById('pmCompanyReceiptFile').value       = '';
    document.getElementById('pmCompanyReceiptPreview').style.display = 'none';
    document.getElementById('pmCompanyReceiptPreview').innerHTML = '';
    ['err-pmCompanyBuyAmount','err-pmCompanyReceipt'].forEach(_pmClearErr);
    document.getElementById('pmCompanyBuyModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

window.pmCompanyHandleDrop = function(e) {
    e.preventDefault();
    document.getElementById('pmCompanyUploadZone').classList.remove('dragover');
    const file = e.dataTransfer.files[0];
    if (file) { _pmCompanyReceiptFile = file; _pmCompanyPreviewFile_direct(file); }
};

window.pmCompanyPreviewFile = function(input) {
    if (input.files[0]) { _pmCompanyReceiptFile = input.files[0]; _pmCompanyPreviewFile_direct(input.files[0]); }
};

function _pmCompanyPreviewFile_direct(file) {
    const preview = document.getElementById('pmCompanyReceiptPreview');
    preview.style.display = 'block';
    if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = e => { preview.innerHTML = `<img src="${e.target.result}" class="pm-receipt-preview-img" alt="receipt">`; };
        reader.readAsDataURL(file);
    } else {
        preview.innerHTML = `<div class="pm-file-chip"><i data-lucide="file-text" style="width:16px;height:16px;"></i> ${_esc(file.name)}</div>`;
        if (window.lucide) lucide.createIcons();
    }
}

window.pmSubmitCompanyBuy = async function() {
    const amount = parseFloat(document.getElementById('pmCompanyBuyAmount').value) || 0;
    const notes  = document.getElementById('pmCompanyBuyNotes').value.trim();
    const itemId = document.getElementById('pmCompanyBuyItemId').value;

    let valid = true;
    if (amount <= 0) { _pmShowErr('err-pmCompanyBuyAmount','Enter the actual amount paid.'); valid = false; }
    if (!_pmCompanyReceiptFile) { _pmShowErr('err-pmCompanyReceipt','Please upload a proof of receipt.'); valid = false; }
    if (!valid) return;

    const btn = document.getElementById('pmCompanyBuySubmitBtn');
    btn.disabled = true; btn.textContent = 'Uploading…';

    try {
        let receiptUrl = null;
        if (_pmCompanyReceiptFile && typeof storage !== 'undefined') {
            const ext = _pmCompanyReceiptFile.name.split('.').pop();
            const path = `procurementReceipts/${_pmActiveProject.id}/${itemId}_company_${Date.now()}.${ext}`;
            const ref = storage.ref(path);
            await ref.put(_pmCompanyReceiptFile);
            receiptUrl = await ref.getDownloadURL();
        }

        await db.collection('constructionProjects')
            .doc(_pmActiveProject.id)
            .collection('procurementList')
            .doc(itemId)
            .update({
                status: 'Bought by Company',
                boughtBy: 'company',
                actualAmount: amount,
                receiptUrl: receiptUrl,
                notes: notes,
                boughtAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            });

        pmCloseModal('pmCompanyBuyModal');
        _pmLoadProcItems();
    } catch(e) {
        alert('Error: ' + e.message);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="check" style="width:14px;height:14px;"></i> Confirm Purchase';
        if (window.lucide) lucide.createIcons();
    }
};

// ── Receipt Viewer ────────────────────────────────────────
window.pmViewReceipt = function(url, itemName) {
    document.getElementById('pmReceiptViewTitle').textContent = (itemName || 'Receipt') + ' — Receipt';
    const content = document.getElementById('pmReceiptViewContent');
    const dl = document.getElementById('pmReceiptDownloadLink');
    dl.href = url;
    if (/\.(jpg|jpeg|png|gif|webp)(\?|$)/i.test(url) || url.includes('image')) {
        content.innerHTML = `<img src="${_esc(url)}" class="pm-receipt-preview-img" style="max-height:400px;" alt="receipt">`;
    } else {
        content.innerHTML = `<div class="pm-file-chip" style="display:inline-flex;"><i data-lucide="file-text" style="width:18px;height:18px;"></i> PDF Receipt — use "Open in New Tab" to view</div>`;
    }
    document.getElementById('pmReceiptViewModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

// Show one or more receipts in the viewer (stacked). Falls back to the single
// viewer for a lone receipt so the download link still points at it.
window.pmViewReceiptList = function(srcs, itemName) {
    srcs = (srcs || []).filter(Boolean);
    if (!srcs.length) return;
    if (srcs.length === 1) return pmViewReceipt(srcs[0], itemName);
    document.getElementById('pmReceiptViewTitle').textContent = (itemName || 'Receipt') + ` — Receipts (${srcs.length})`;
    const content = document.getElementById('pmReceiptViewContent');
    const dl = document.getElementById('pmReceiptDownloadLink');
    dl.href = srcs[0];
    content.innerHTML = `<div style="display:flex;flex-direction:column;gap:10px;max-height:60vh;overflow:auto;">${
        srcs.map((s, i) => (/\.(jpg|jpeg|png|gif|webp)(\?|$)/i.test(s) || s.includes('image'))
            ? `<img src="${_esc(s)}" class="pm-receipt-preview-img" style="max-height:340px;" alt="receipt ${i + 1}">`
            : `<a href="${_esc(s)}" target="_blank" rel="noopener" class="pm-file-chip" style="display:inline-flex;"><i data-lucide="file-text" style="width:18px;height:18px;"></i> Receipt ${i + 1} — open in new tab</a>`
        ).join('')
    }</div>`;
    document.getElementById('pmReceiptViewModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

// ══════════════════════════════════════════════════════════
// 2b. MILESTONES
//   Writes constructionProjects/{id}/milestones — the exact
//   subcollection the partner portal reads for its Project
//   Completion KPI (status==='completed' ÷ total).
// ══════════════════════════════════════════════════════════

async function _pmLoadMilestones() {
    const tbody = document.getElementById('pm-ms-tbody');
    if (!tbody) return;
    if (!_pmActiveProject) {
        tbody.innerHTML = '<tr><td colspan="6" class="pm-empty-row">Select a client project above.</td></tr>';
        _pmMsUpdateStats([]);
        return;
    }
    tbody.innerHTML = '<tr><td colspan="6" class="pm-empty-row" style="color:#9ca3af;">Loading…</td></tr>';
    try {
        const snap = await db.collection('constructionProjects')
            .doc(_pmActiveProject.id)
            .collection('milestones')
            .orderBy('order','asc')
            .get();
        _pmMilestones = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        _pmMsRenderTable(_pmMilestones);
        _pmMsUpdateStats(_pmMilestones);
    } catch(e) {
        tbody.innerHTML = `<tr><td colspan="6" class="pm-empty-row">Error: ${_esc(e.message)}</td></tr>`;
    }
}

function _pmMsUpdateStats(items) {
    _pmSet('pm-ms-completed', items.filter(m => m.status === 'completed').length);
    _pmSet('pm-ms-progress',  items.filter(m => m.status === 'in_progress').length);
    _pmSet('pm-ms-pending',   items.filter(m => !m.status || m.status === 'pending').length);
    _pmSet('pm-ms-total',     items.length);
}

function _pmMsRenderTable(items) {
    const tbody = document.getElementById('pm-ms-tbody');
    if (!tbody) return;
    if (!items.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="pm-empty-row">No milestones yet. Click "Add Milestone" to define the project phases.</td></tr>';
        return;
    }
    const badgeClass = {
        completed:   'pm-badge pm-badge-paid',
        in_progress: 'pm-badge pm-badge-partial',
        pending:     'pm-badge pm-badge-pending'
    };
    const statusLabel = { completed:'Completed', in_progress:'In Progress', pending:'Pending' };

    tbody.innerHTML = items.map(m => {
        const st = m.status || 'pending';
        const bc = badgeClass[st] || 'pm-badge pm-badge-pending';
        const completeBtn = st !== 'completed'
            ? `<button class="pm-tbl-btn pm-tbl-btn-buy" data-pm-action="complete"><i data-lucide="check" style="width:12px;height:12px;"></i> Mark Done</button>`
            : '';
        return `<tr data-pm-id="${_esc(m.id)}">
            <td style="color:#6b7280;white-space:nowrap;">Phase ${_esc(String(m.order || '—'))}</td>
            <td><strong>${_esc(m.name||'—')}</strong>${m.description ? `<div style="font-size:11.5px;color:#6b7280;margin-top:2px;">${_esc(m.description)}</div>`:''}</td>
            <td style="color:#374151;white-space:nowrap;">${_esc(m.plannedDate||'—')}</td>
            <td style="font-weight:600;">${m.percentage != null && m.percentage !== '' ? _esc(String(m.percentage)) + '%' : '—'}</td>
            <td><span class="${bc}">${_esc(statusLabel[st]||'Pending')}</span></td>
            <td>
                ${completeBtn}
                <button class="pm-tbl-btn pm-tbl-btn-edit" data-pm-action="edit"><i data-lucide="pencil" style="width:12px;height:12px;"></i></button>
                <button class="pm-tbl-btn pm-tbl-btn-delete" data-pm-action="delete"><i data-lucide="trash-2" style="width:12px;height:12px;"></i></button>
            </td>
        </tr>`;
    }).join('');
    if (!tbody._handlerAttached) {
        tbody._handlerAttached = true;
        tbody.addEventListener('click', ev => {
            const btn = ev.target.closest('[data-pm-action]');
            if (!btn) return;
            const tr  = btn.closest('[data-pm-id]');
            if (!tr) return;
            const m   = _pmMilestones.find(x => x.id === tr.getAttribute('data-pm-id'));
            if (!m) return;
            switch (btn.getAttribute('data-pm-action')) {
                case 'complete': pmCompleteMilestone(m.id); break;
                case 'edit':     pmEditMilestone(m); break;
                case 'delete':   pmDeleteMilestone(m.id); break;
            }
        });
    }
    if (window.lucide) lucide.createIcons();
}

window.pmOpenMilestoneModal = function() {
    if (!_pmActiveProject) { alert('Please select a client project first.'); return; }
    document.getElementById('pmMilestoneTitle').textContent = 'Add Milestone';
    document.getElementById('pmMilestoneId').value     = '';
    document.getElementById('pmMilestoneName').value   = '';
    document.getElementById('pmMilestoneOrder').value  = (_pmMilestones.length + 1);
    document.getElementById('pmMilestonePct').value    = '';
    document.getElementById('pmMilestoneStatus').value = 'pending';
    document.getElementById('pmMilestoneDate').value   = '';
    document.getElementById('pmMilestoneDesc').value   = '';
    ['err-pmMilestoneName','err-pmMilestoneOrder'].forEach(_pmClearErr);
    _pmInputtedBy('pmMilestoneTitle', null);   // 0147
    document.getElementById('pmMilestoneModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

window.pmEditMilestone = function(m) {
    document.getElementById('pmMilestoneTitle').textContent = 'Edit Milestone';
    document.getElementById('pmMilestoneId').value     = m.id;
    document.getElementById('pmMilestoneName').value   = m.name || '';
    document.getElementById('pmMilestoneOrder').value  = (m.order != null ? m.order : '');
    document.getElementById('pmMilestonePct').value    = (m.percentage != null ? m.percentage : '');
    document.getElementById('pmMilestoneStatus').value = m.status || 'pending';
    document.getElementById('pmMilestoneDate').value   = m.plannedDate || '';
    document.getElementById('pmMilestoneDesc').value   = m.description || '';
    ['err-pmMilestoneName','err-pmMilestoneOrder'].forEach(_pmClearErr);
    _pmInputtedBy('pmMilestoneTitle', m);   // 0147
    document.getElementById('pmMilestoneModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

window.pmSaveMilestone = async function() {
    const id     = document.getElementById('pmMilestoneId').value;
    const name   = document.getElementById('pmMilestoneName').value.trim();
    const orderV = document.getElementById('pmMilestoneOrder').value.trim();
    const pctRaw = document.getElementById('pmMilestonePct').value.trim();
    const status = document.getElementById('pmMilestoneStatus').value;
    const date   = document.getElementById('pmMilestoneDate').value;
    const desc   = document.getElementById('pmMilestoneDesc').value.trim();

    let valid = true;
    if (!name)   { _pmShowErr('err-pmMilestoneName','Milestone name is required.'); valid = false; }
    if (!orderV) { _pmShowErr('err-pmMilestoneOrder','Phase / order is required.'); valid = false; }
    if (!valid) return;

    const data = {
        name,
        order: Number(orderV),
        percentage: pctRaw === '' ? 0 : Number(pctRaw),
        status,
        plannedDate: date || null,
        description: desc,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    const btn = document.querySelector('#pmMilestoneModal .pm-btn-primary');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
        const col = db.collection('constructionProjects').doc(_pmActiveProject.id).collection('milestones');
        if (id) {
            await col.doc(id).update(data);
        } else {
            data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
            await col.add(data);
        }
        pmCloseModal('pmMilestoneModal');
        _pmLoadMilestones();
    } catch(e) {
        alert('Save failed: ' + e.message);
    } finally {
        btn.disabled = false; btn.innerHTML = '<i data-lucide="save" style="width:14px;height:14px;"></i> Save Milestone';
        if (window.lucide) lucide.createIcons();
    }
};

window.pmCompleteMilestone = async function(id) {
    if (!_pmActiveProject) return;
    try {
        await db.collection('constructionProjects').doc(_pmActiveProject.id)
            .collection('milestones').doc(id)
            .update({ status: 'completed', updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
        _pmLoadMilestones();
    } catch(e) { alert('Update failed: ' + e.message); }
};

window.pmDeleteMilestone = async function(id) {
    if (!confirm('Delete this milestone?')) return;
    try {
        await db.collection('constructionProjects').doc(_pmActiveProject.id)
            .collection('milestones').doc(id).delete();
        _pmLoadMilestones();
    } catch(e) { alert('Delete failed: ' + e.message); }
};

// ══════════════════════════════════════════════════════════
// 2c. ACCOMPLISHMENT REPORTS — self-contained BOQ-style builder
//   A copy of the BOQ's design + workflow (cost items → sub-items
//   → line items, each with % completion + live totals), but its
//   own feature with its own data stored under the construction
//   project (constructionProjects/{id}/accomplishmentReports).
//   A report's overall % (accomplishment ÷ grand total) feeds the
//   partner portal's Schedule Performance KPI.
// ══════════════════════════════════════════════════════════

let _pmRpDoc = null;   // the report currently open in the builder

// ==== RP MATH ENGINE START ====
// Accomplishment-report money + progress.
//
// A line carries ONE client-facing rate (unitPrice), like a quotation line,
// plus a state. Reports written before that used the BOQ's material/labor
// split, so unitPrice falls back to materialRate + laborRate and every saved
// report keeps computing exactly what it always did.
//
// A section is priced one of two ways:
//   rated  — its groups add up from their lines (the ordinary case)
//   lump   — it IS one LOT amount; the group amounts are working figures that
//            do NOT add to the total, they only say how the LOT is split
//
// Progress in a lump section is therefore weighted by those group figures:
// there are no line amounts to weight by. With no figures entered the groups
// weigh equally, so a half-filled section still reports something sane.
//
// THIS BLOCK IS DUPLICATED, VERBATIM, in js/pm-admin.js (the admin editor)
// and js/client-management-app.js (the client/partner portal) — the only
// two files that read accomplishment_reports, and there is no module system
// to share it. §J of tests/quotation-pdf-import.test.js runs both copies
// over the same fixtures and fails if one drifts. Edit them together.
//
// NOT to be copied into js/client-app.js or js/portal-app.compiled.js: those
// render boqDocuments, a different feature that keeps the material/labor split.
function _pmRpNum(v) { return Number(String(v == null ? '' : v).replace(/,/g, '')) || 0; }

// The rate a line charges. unitPrice wins; legacy rows fall back to the old
// split, honouring the BOQ's "by owner"/"N/A" overrides that zero a rate.
function _pmRpLiRate(li) {
    if (li.unitPrice !== undefined && li.unitPrice !== null && li.unitPrice !== '') return _pmRpNum(li.unitPrice);
    var mat = li.materialOverride ? 0 : _pmRpNum(li.materialRate);
    var lab = li.laborOverride    ? 0 : _pmRpNum(li.laborRate);
    return mat + lab;
}
// optional / waived / removed contribute nothing, exactly as a quotation totals them.
function _pmRpLiTotal(li) {
    if (li.state && li.state !== 'normal') return 0;
    return _pmRpNum(li.qty) * _pmRpLiRate(li);
}
function _pmRpLiAcc(li) { return _pmRpLiTotal(li) * (_pmRpNum(li.percentCompletion) / 100); }

function _pmRpIsLump(ci) { return ci && ci.pricing === 'lump'; }

// What a group contributes to its section's total.
function _pmRpGroupTotal(si) {
    return (si.lineItems || []).reduce(function (s, li) { return s + _pmRpLiTotal(li); }, 0);
}
function _pmRpGroupAmount(ci, si) {
    return _pmRpIsLump(ci) ? _pmRpNum(si.lumpAmount) : _pmRpGroupTotal(si);
}
// How far along a group is, 0..1.
function _pmRpGroupPct(ci, si) {
    var lines = (si.lineItems || []).filter(function (li) { return !li.state || li.state === 'normal'; });
    if (!lines.length) return 0;
    if (_pmRpIsLump(ci)) {
        // Scope-only lines: no amounts to weight by, so they weigh equally.
        var sum = lines.reduce(function (s, li) { return s + _pmRpNum(li.percentCompletion); }, 0);
        return sum / lines.length / 100;
    }
    var total = _pmRpGroupTotal(si);
    if (total <= 0) {
        var s2 = lines.reduce(function (s, li) { return s + _pmRpNum(li.percentCompletion); }, 0);
        return s2 / lines.length / 100;
    }
    return lines.reduce(function (s, li) { return s + _pmRpLiAcc(li); }, 0) / total;
}

// A section's own money. A lump section's own LOT amount WINS; its groups are a
// display breakdown and must not re-add.
function _pmRpCiSub(ci) {
    var groups = ci.subItems || [];
    if (_pmRpIsLump(ci)) {
        if (ci.lumpAmount !== undefined && ci.lumpAmount !== null && ci.lumpAmount !== '') return _pmRpNum(ci.lumpAmount);
        return groups.reduce(function (s, si) { return s + _pmRpNum(si.lumpAmount); }, 0);
    }
    return groups.reduce(function (s, si) { return s + _pmRpGroupTotal(si); }, 0);
}
// A group with no lines yet has nothing to report on. It must be left OUT of
// the weighting entirely rather than scored 0% — counting it as "not started"
// drags a section down for the crime of having an empty placeholder in it.
function _pmRpGroupHasScope(si) {
    return (si.lineItems || []).some(function (li) { return !li.state || li.state === 'normal'; });
}

function _pmRpCiAcc(ci) {
    var groups = ci.subItems || [];
    if (!_pmRpIsLump(ci)) {
        return groups.reduce(function (s, si) {
            return s + (si.lineItems || []).reduce(function (s2, li) { return s2 + _pmRpLiAcc(li); }, 0);
        }, 0);
    }
    var total = _pmRpCiSub(ci);
    if (total <= 0) return 0;

    var scoped = groups.filter(_pmRpGroupHasScope);
    if (!scoped.length) return 0;

    // Weight by the group amounts ONLY when every scoped group has one. A blank
    // box means "not weighted yet", not "worth nothing": weighting by the ones
    // that happen to be filled silently drops the rest, and then a half-finished
    // section reports the progress of its priced groups across the WHOLE LOT.
    // One rule, no edge cases — all filled: use them; any blank: weigh equally.
    var allPriced = scoped.every(function (si) { return _pmRpNum(si.lumpAmount) > 0; });
    if (allPriced) {
        var weight = scoped.reduce(function (s, si) { return s + _pmRpNum(si.lumpAmount); }, 0);
        var done = scoped.reduce(function (s, si) { return s + _pmRpNum(si.lumpAmount) * _pmRpGroupPct(ci, si); }, 0);
        return total * (done / weight);
    }
    var avg = scoped.reduce(function (s, si) { return s + _pmRpGroupPct(ci, si); }, 0) / scoped.length;
    return total * avg;
}

function _pmRpGrand(costItems) {
    return (costItems || []).reduce(function (s, ci) { return s + _pmRpCiSub(ci); }, 0);
}
function _pmRpAcc(costItems) {
    return (costItems || []).reduce(function (s, ci) { return s + _pmRpCiAcc(ci); }, 0);
}
function _pmRpPct(doc) {
    var grand = _pmRpGrand(doc.costItems);
    if (grand <= 0) return 0;
    return Math.round((_pmRpAcc(doc.costItems) / grand) * 100);
}
// ==== RP MATH ENGINE END ====

// The names the rest of js/pm-admin.js already calls.
const _pmNum = _pmRpNum;
const _pmLiTotal = _pmRpLiTotal;
const _pmLiAcc = _pmRpLiAcc;
const _pmBoqGrand = _pmRpGrand;
const _pmBoqAcc = _pmRpAcc;
const _pmBoqPct = _pmRpPct;
const _pmCiSub = _pmRpCiSub;
const _pmCiAcc = _pmRpCiAcc;

// The printed sheet (js/pm-report-print.js) reads its numbers from here rather
// than re-implementing them. There are already three copies of this BOQ math in
// the codebase (boq-module, client-management-app, and the block above); a
// fourth living in the print file could silently disagree with the screen it is
// supposed to be printing.
window.pmRpMath = {
    num: _pmRpNum, liRate: _pmRpLiRate, liTotal: _pmRpLiTotal, liAcc: _pmRpLiAcc,
    isLump: _pmRpIsLump, groupTotal: _pmRpGroupTotal, groupAmount: _pmRpGroupAmount,
    groupPct: _pmRpGroupPct, grand: _pmRpGrand, acc: _pmRpAcc, pct: _pmRpPct,
    ciSub: _pmRpCiSub, ciAcc: _pmRpCiAcc, who: () => _pmRpWho()
};
// The report currently open in the builder, with the form's latest keystrokes
// folded in — so Print reflects what is on screen, not the last save.
window.pmRpCurrentDoc = function() {
    if (!_pmRpDoc) return null;
    _pmRpSyncHeaderFromDom();
    return _pmRpDoc;
};

function _pmTsMs(ts) {
    const ms = ts && ts.toMillis ? ts.toMillis() : (ts ? new Date(ts).getTime() : 0);
    return (!ms || isNaN(ms)) ? 0 : ms;
}
// Print/download the signed PER-PROJECT partner agreement (admin view) —
// styled as a formal, letterhead-style agreement document with the DAC's logo.
function _pmViewPartnerAgreement(p) {
    const pa = p && p._partner;
    if (!pa) {
        // No legacy per-project row — print the profile-level Partnership Agreement
        // (the current flow: signed once at first login in the Dacs Partnership portal).
        const pp = p && p._partnerProfile;
        if (pp && pp.partnerAgreementAccepted) { _pmPrintProfilePartnerAgreement(p, pp); return; }
        alert('The partner has not signed the Partnership Agreement yet.');
        return;
    }
    if (typeof window.dacsAgreementPdf !== 'function') { alert('Print utility not loaded.'); return; }
    const at = _pmTsMs(pa.acceptedAt);
    const dateStr = at ? new Date(at).toLocaleString('en-PH', { year:'numeric', month:'long', day:'numeric', hour:'2-digit', minute:'2-digit' }) : '';
    const dayStr  = at ? new Date(at).toLocaleDateString('en-PH', { year:'numeric', month:'long', day:'numeric' }) : '';
    const partner = pa.signature || pa.partnerEmail || 'the Partner';
    const contract = p.budget != null ? '₱' + Number(p.budget).toLocaleString('en-PH', {minimumFractionDigits:2,maximumFractionDigits:2}) : '—';
    const ref = 'PA-' + String(p.id || '').slice(0, 6).toUpperCase();
    const terms = (p.partnerTerms && p.partnerTerms.trim())
        ? p.partnerTerms
        : 'By viewing this project the Partner agrees to keep its information strictly confidential, to use it only for the purposes of this partnership, and to abide by DAC’s Building Design Services’ standard Cost-Plus terms and policies. Prices may vary with market conditions; all figures reflect actual recorded costs.';
    window.dacsAgreementPdf({
        title: 'Project Partnership Agreement',
        subtitle: 'Cost-Plus Terms & Conditions',
        ref,
        preamble: 'This Agreement is entered into on ' + (dayStr || '____________') + ' between DAC’s Building Design Services (the “Manager”) and ' + partner + ' (the “Partner”), in connection with the project identified below. By electronically signing this Agreement, the Partner acknowledges having read, understood, and voluntarily accepted all terms and conditions herein prior to accessing the project’s information.',
        parties: [
            { label: 'Project', value: p.projectName || '—' },
            { label: 'Client', value: p.clientName || '—' },
            { label: 'Partner', value: pa.partnerEmail || partner },
            { label: 'Contract Value', value: contract },
            { label: 'Reference No.', value: ref },
            { label: 'Date Executed', value: dayStr || '—' }
        ],
        sections: [{ heading: 'Terms & Conditions', body: terms }],
        signature: pa.signature || '',
        signatureImage: pa.signatureImage || '',
        dateStr,
        signerLabel: 'Partner',
        ip: pa.ip || ''
    });
}
// Print the profile-level Partnership Agreement (current flow) — the same
// canonical document + signature the partner signed at first login, exactly
// as User Navigator's ccViewAgreementPdf renders it.
async function _pmPrintProfilePartnerAgreement(p, c) {
    if (typeof window.dacsAgreementPdf !== 'function' || typeof window.dacsPartnerAgreementDoc !== 'function') {
        alert('Print utility not loaded.'); return;
    }
    // Reprint the VERSION the partner signed, not the current template.
    try { if (window.dacsLoadAgreementTemplates) await window.dacsLoadAgreementTemplates(); } catch (_) {}
    const name  = [c.firstName, c.lastName].filter(Boolean).join(' ').trim() || c.email || '—';
    // Uploaded-PDF version → signature certificate + button to open the document.
    const verDocP = (typeof window.dacsAgrVersionDoc === 'function')
        ? window.dacsAgrVersionDoc('partner', c.partnerAgreementDocVersion) : null;
    if (verDocP && verDocP.mode === 'pdf' && verDocP.pdfUrl) {
        const atRawP = c.partnerAgreementAcceptedAt;
        const atP = atRawP ? (atRawP.toDate ? atRawP.toDate() : new Date(atRawP)) : null;
        const okP = atP && !isNaN(atP);
        window.dacsAgreementPdf({
            title   : 'DAC’s Partnership Agreement',
            subtitle: 'Signature Certificate',
            preamble: 'This certificate is attached to the agreement document “' + (verDocP.pdfName || 'Agreement.pdf') + '” (version ' + (verDocP.version || '—') + ') — the preceding pages of this file — electronically signed by ' + name + '.',
            parties : [
                { label: 'Partner', value: name },
                { label: 'Document', value: verDocP.pdfName || 'Agreement.pdf' },
                { label: 'Version',  value: 'v' + (verDocP.version || '—') },
                ...(p && p.projectName ? [{ label: 'Project', value: p.projectName }] : [])
            ],
            sections: [],
            signature: c.partnerAgreementSignature || name,
            signatureImage: c.partnerAgreementSignatureImage || '',
            dateStr: okP ? atP.toLocaleString('en-PH', { year:'numeric', month:'long', day:'numeric', hour:'2-digit', minute:'2-digit' }) : '',
            signerLabel: 'Partner',
            ip: c.partnerAgreementIp || '',
            pdfEmbedUrl: verDocP.pdfUrl,
            fillFields: [
                { label: 'Partner',        value: name },
                { label: 'Project',        value: (p && p.projectName) || '' },
                { label: 'Start Date',     value: (p && p.startDate) || '' },
                { label: 'Contract Value', value: (p && p.budget != null) ? 'PHP ' + Number(p.budget).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '' }
            ]
        });
        return;
    }
    const atRaw = c.partnerAgreementAcceptedAt;
    const at    = atRaw ? (atRaw.toDate ? atRaw.toDate() : new Date(atRaw)) : null;
    const ok    = at && !isNaN(at);
    const dateStr = ok ? at.toLocaleString('en-PH', { year:'numeric', month:'long', day:'numeric', hour:'2-digit', minute:'2-digit' }) : '';
    const dayStr  = ok ? at.toLocaleDateString('en-PH', { year:'numeric', month:'long', day:'numeric' }) : '';
    window.dacsAgreementPdf({
        ...window.dacsPartnerAgreementDoc(name, p, dayStr,
            (typeof window.dacsAgrVersionSections === 'function')
                ? window.dacsAgrVersionSections('partner', c.partnerAgreementDocVersion) : null),
        subtitle: 'Partner Agreement',
        signature: c.partnerAgreementSignature || name,
        signatureImage: c.partnerAgreementSignatureImage || '',
        dateStr,
        ip: c.partnerAgreementIp || ''
    });
}
function _pmTsDateStr(ts) {
    const ms = _pmTsMs(ts);
    if (!ms) return '—';
    return new Date(ms).toLocaleDateString('en-PH', { month:'short', day:'numeric', year:'numeric' });
}
// Compact date for the project-card chips. Drops the year when it is the
// current one ("Jul 2" not "Jul 2, 2026") so the signed chip fits on the chip
// row instead of wrapping "View" onto a second line. The full date — and the
// signature — still live in the chip's tooltip, so nothing is lost.
function _pmTsDateShort(ts) {
    const ms = _pmTsMs(ts);
    if (!ms) return '—';
    const d = new Date(ms);
    const opts = (d.getFullYear() === new Date().getFullYear())
        ? { month: 'short', day: 'numeric' }
        : { month: 'short', day: 'numeric', year: 'numeric' };
    return d.toLocaleDateString('en-PH', opts);
}
function _pmUid(p) { return p + Math.random().toString(36).slice(2, 9); }

// ── List view ──────────────────────────────────────────────
function _pmRpShowList()    { const l=document.getElementById('pm-rp-list'), b=document.getElementById('pm-rp-builder'); if(l)l.style.display=''; if(b){b.style.display='none'; b.innerHTML='';} }
function _pmRpShowBuilder() { const l=document.getElementById('pm-rp-list'), b=document.getElementById('pm-rp-builder'); if(l)l.style.display='none'; if(b)b.style.display=''; }

async function _pmLoadReports() {
    _pmRpShowList();
    const wrap = document.getElementById('pm-rp-cards');
    if (!wrap) return;
    if (!_pmActiveProject) {
        wrap.innerHTML = '<div class="pm-empty-row" style="color:#9ca3af;">Select a client project above.</div>';
        _pmSet('pm-rp-count', 0); _pmSet('pm-rp-latest', '0%');
        return;
    }
    wrap.innerHTML = '<div class="pm-empty-row" style="color:#9ca3af;">Loading…</div>';
    try {
        const snap = await db.collection('constructionProjects').doc(_pmActiveProject.id)
            .collection('accomplishmentReports').orderBy('updatedAt','desc').get();
        _pmReports = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        _pmRpRenderCards(_pmReports);
        _pmRpStats(_pmReports);
    } catch(e) {
        wrap.innerHTML = `<div class="pm-empty-row">Error: ${_esc(e.message)}</div>`;
    }
}

function _pmRpStats(items) {
    _pmSet('pm-rp-count', items.length);
    _pmSet('pm-rp-approved', items.filter(r => r.status === 'approved').length);
    const latest = items[0]; // newest-first
    _pmSet('pm-rp-latest', (latest ? _pmBoqPct(latest) : 0) + '%');
    _pmSet('pm-rp-cost',   _fmt(latest ? _pmBoqGrand(latest.costItems) : 0));
}

function _pmRpRenderCards(items) {
    const wrap = document.getElementById('pm-rp-cards');
    if (!wrap) return;
    if (!items.length) {
        wrap.innerHTML = '<div class="pm-empty-row" style="grid-column:1/-1;text-align:center;color:#9ca3af;">No accomplishment report yet. Click "New Report" to create one.</div>';
        return;
    }
    wrap.innerHTML = items.map(d => {
        const grand = _pmBoqGrand(d.costItems);
        const acc   = _pmBoqAcc(d.costItems);
        const pct   = _pmBoqPct(d);
        const subject = d.subject || d.projectName || 'Accomplishment Report';
        const statusBadge = d.status === 'approved'
            ? '<span class="boq-status-badge boq-status-saved">Approved</span>'
            : '<span class="boq-status-badge boq-status-new">Draft</span>';
        return `
        <div class="ov-folder-card boq-proj-card" data-pm-id="${_esc(d.id)}" style="cursor:pointer;">
            <div class="ov-folder-card__title-row">
                <div class="ov-folder-card__name">${_esc(subject)}</div>
                ${statusBadge}
            </div>
            <div class="ov-folder-card__desc">${_esc(d.date || '')}</div>
            <div class="ov-folder-card__stat-list" style="margin-top:0.9rem;">
                <div class="ov-folder-card__stat-row"><span class="ov-folder-card__stat-label">Total Project Cost</span><span class="ov-folder-card__stat-value">${_fmt(grand)}</span></div>
                <div class="ov-folder-card__stat-row"><span class="ov-folder-card__stat-label">Total Accomplishment</span><span class="ov-folder-card__stat-value ov-folder-card__stat-value--positive">${_fmt(acc)}</span></div>
                <div class="ov-folder-card__stat-row"><span class="ov-folder-card__stat-label">Progress</span><span class="ov-folder-card__stat-value">${pct}%</span></div>
                <div class="ov-folder-card__stat-row"><span class="ov-folder-card__stat-label">Last Updated</span><span class="ov-folder-card__stat-value">${_pmTsDateStr(d.updatedAt)}</span></div>
            </div>
            <div style="display:flex;gap:8px;margin-top:1.1rem;">
                <button class="ov-folder-card__view-btn" data-pm-action="open" style="flex:1;">Open Report &rarr;</button>
                <button class="pm-tbl-btn pm-tbl-btn-delete" data-pm-action="delete" title="Delete"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>
            </div>
        </div>`;
    }).join('');
    if (!wrap._handlerAttached) {
        wrap._handlerAttached = true;
        wrap.addEventListener('click', ev => {
            const btn  = ev.target.closest('[data-pm-action]');
            const card = ev.target.closest('[data-pm-id]');
            if (!card) return;
            const id = card.getAttribute('data-pm-id');
            const action = btn ? btn.getAttribute('data-pm-action') : 'open';
            if (action === 'delete') pmRpDelete(id);
            else pmRpOpen(id);
        });
    }
    if (window.lucide) lucide.createIcons();
}

window.pmRpDelete = async function(id) {
    if (!confirm('Delete this accomplishment report?')) return;
    try {
        await db.collection('constructionProjects').doc(_pmActiveProject.id)
            .collection('accomplishmentReports').doc(id).delete();
        _pmLoadReports();
    } catch(e) { alert('Delete failed: ' + e.message); }
};

// Every free-text header field, in one place: the edit form renders from it,
// _pmRpSyncHeaderFromDom reads it back, and pmRpSave persists it. Add a field
// here and all three follow.
//
// accomplishment_reports is a jsonbData collection (supabase-config.js REG) —
// everything but id / project_id / timestamps lives in one `data` jsonb column,
// so a new field here needs NO migration. That is the exception to CLAUDE.md's
// "a new data field needs a real DB column", not a licence to skip it elsewhere.
const _RP_TEXT_FIELDS = ['date', 'projectName', 'area', 'ownerName', 'location', 'subject',
                         'status', 'clientAddress', 'clientEmail', 'scopeNote',
                         'reportNo', 'asOfDate', 'preparedBy', 'submittedBy'];
// Printed-sheet switches. All default ON, so `!== false` is the test everywhere.
const _RP_SWITCHES = ['showLogo', 'showSignPrepared', 'showSignSubmitted', 'showAmounts'];

function _pmRpBlank() {
    return {
        id: null, date: '', projectName: '', area: '', ownerName: '', location: '',
        subject: 'Accomplishment Report', status: 'draft',
        clientAddress: '', clientEmail: '', scopeNote: '',
        reportNo: '', asOfDate: '', preparedBy: '', submittedBy: '',
        showLogo: true, showSignPrepared: true, showSignSubmitted: true, showAmounts: true,
        images: [], costItems: []
    };
}

// A branch has no client: the client email still on file from before is not copied in.
const _pmReportEmail = p => CompanyBranch.is(p) ? '' : (p.clientEmail || '');

// ── Builder ────────────────────────────────────────────────
window.pmRpNew = function() {
    if (!_pmActiveProject) { alert('Please select a client project first.'); return; }
    _pmRpDoc = Object.assign(_pmRpBlank(), {
        date: _pmToday(),
        projectName: _pmActiveProject.projectName || '',
        ownerName: _pmActiveProject.clientName || '',
        clientEmail: _pmReportEmail(_pmActiveProject),
        clientAddress: _pmActiveProject.address || '',
        location: _pmActiveProject.location || _pmActiveProject.address || ''
    });
    _pmRpRenderBuilder();
};

window.pmRpOpen = function(id) {
    const d = _pmReports.find(r => r.id === id);
    if (!d) return;
    // Deep clone so edits aren't applied to the list copy until saved.
    // Merge over a blank so a report saved before a field existed still opens
    // with every control present rather than a scatter of undefineds.
    // An import from the previous build stored the LOT figure as `quotedAmount`
    // on the cost item. It is a lump-sum price; say so properly.
    (d.costItems || []).forEach(ci => {
        if (ci.quotedAmount && !ci.lumpAmount) {
            ci.pricing = 'lump';
            ci.lumpAmount = ci.quotedAmount;
        }
        delete ci.quotedAmount;
    });
    const blank = _pmRpBlank();
    _pmRpDoc = JSON.parse(JSON.stringify(Object.assign(blank, {
        id: d.id,
        costItems: d.costItems || [],
        images: d.images || []
    }, _RP_TEXT_FIELDS.reduce((o, k) => {
        if (d[k] !== undefined && d[k] !== null) o[k] = d[k];
        return o;
    }, {}), _RP_SWITCHES.reduce((o, k) => {
        if (d[k] !== undefined && d[k] !== null) o[k] = d[k];
        return o;
    }, {}))));
    _pmRpRenderBuilder();
};

// ── Document-info chrome ───────────────────────────────
// Reuses the Quotation editor's own classes (css/quotation-module.css, already
// loaded by admin.html) rather than restating them, exactly as the work-item
// tree reuses the BOQ's. One house style, one place to change it.
function _pmRpBand(title, note) {
    return `<div class="qt-band"><h2>${title}</h2>` +
           `<span class="qt-band-note">${note}</span><span class="qt-band-rule"></span></div>`;
}

// One labelled input, wired to `rp-<key>` so _pmRpSyncHeaderFromDom finds it.
function _pmRpField(d, label, key, type, extra, opts) {
    const o = opts || {};
    const v = d[key];
    return `<div class="qt-form-group${o.span ? ' qt-span-2' : ''}">
                <label>${label}${o.hint ? ` <span class="qt-field-hint">${o.hint}</span>` : ''}</label>
                <input class="qt-input" type="${type || 'text'}" id="rp-${key}"
                       value="${_esc(v === null || v === undefined ? '' : v)}" ${extra || ''}>
            </div>`;
}

// ── Printed-sheet switches ─────────────────────────────
// Each card says what the switch is doing RIGHT NOW, not what it would do if
// you flipped it — the same choice the quotation editor made.
function _pmRpOptOn(key) {
    const d = _pmRpDoc || {};
    return d[{ logo: 'showLogo', amounts: 'showAmounts',
               prepared: 'showSignPrepared', submitted: 'showSignSubmitted' }[key]] !== false;
}
function _pmRpOptSub(key) {
    const on = _pmRpOptOn(key), d = _pmRpDoc || {};
    const live = id => { const el = document.getElementById(id); return (el ? el.value : (d[id.slice(3)] || '')).trim(); };
    if (key === 'logo')    return on ? 'On — the printed sheet and PDF carry the mark.'
                                     : 'Off — for pre-printed letterhead that already shows it.';
    if (key === 'amounts') return on ? `On — the ${CompanyBranch.is(_pmActiveProject) ? 'partner' : 'client'} sees every rate and amount.`
                                     : 'Off — progress only, no money columns.';
    if (key === 'submitted') {
        if (!on) return 'Off — no name, no signature line.';
        const who = live('rp-submittedBy') || live('rp-preparedBy');
        return who ? `On — prints ${who}.` : 'On — falls back to the company name.';
    }
    if (key === 'prepared') {
        if (!on) return 'Off — the name stays an internal record.';
        const who = live('rp-preparedBy');
        return who ? `On — prints ${who}.` : 'On — no name filled in yet.';
    }
    return '';
}
function _pmRpOptCard(key, label) {
    return `<label class="qt-opt${_pmRpOptOn(key) ? ' qt-opt-on' : ''}" data-opt-card="${key}">
        <input type="checkbox" ${_pmRpOptOn(key) ? 'checked' : ''} onchange="pmRpSetOpt('${key}', this.checked)">
        <span class="qt-opt-body">
            <span class="qt-opt-title">${label}</span>
            <span class="qt-opt-sub" data-opt-sub="${key}">${_esc(_pmRpOptSub(key))}</span>
        </span>
    </label>`;
}
function _pmRpRenderPrintOptions() {
    const host = document.getElementById('rp-printopts');
    if (!host || !_pmRpDoc) return;
    if (window.currentUserRole === 'staff') { host.innerHTML = ''; return; }
    host.innerHTML = `
    <div class="qt-panel qt-panel-sm">
        <div class="qt-section-title">Printed sheet options</div>
        <div class="qt-opt-list">
            ${_pmRpOptCard('logo', 'Company logo')}
            ${_pmRpOptCard('submitted', '&ldquo;Submitted by&rdquo; signature column')}
            ${_pmRpOptCard('prepared', '&ldquo;Prepared by&rdquo; signature column')}
            ${_pmRpOptCard('amounts', 'Rates &amp; line amounts')}
        </div>
        <p class="qt-print-hint qt-warn-hint" id="rp-sign-dup" style="margin:0.75rem 0 0;display:none;">
            <strong>The same name will print twice.</strong> Both columns are on but
            <em>Submitted by</em> is empty, so it falls back to <em>Prepared by</em>.
        </p>
    </div>`;
    _pmRpSyncSignHints();
    if (window.lucide) lucide.createIcons();
}
// Repaint every switch's live sub-line, plus the one warning worth being loud.
function _pmRpSyncSignHints() {
    const root = document.getElementById('pm-rp-builder');
    if (!root) return;
    root.querySelectorAll('[data-opt-card]').forEach(el =>
        el.classList.toggle('qt-opt-on', _pmRpOptOn(el.dataset.optCard)));
    root.querySelectorAll('[data-opt-sub]').forEach(el => { el.textContent = _pmRpOptSub(el.dataset.optSub); });
    const warn = document.getElementById('rp-sign-dup');
    const sub  = document.getElementById('rp-submittedBy');
    if (warn) warn.style.display = (_pmRpOptOn('submitted') && _pmRpOptOn('prepared')
                                    && !(sub && sub.value.trim())) ? '' : 'none';
}
window.pmRpSetOpt = function(key, on) {
    if (!_pmRpDoc) return;
    _pmRpDoc[{ logo: 'showLogo', amounts: 'showAmounts',
               prepared: 'showSignPrepared', submitted: 'showSignSubmitted' }[key]] = !!on;
    _pmRpSyncSignHints();
};

// ── Reference images ──────────────────────────────────
const RP_MAX_IMAGES = 4, RP_MAX_IMG_MB = 8;
function _pmRpImages() { if (!_pmRpDoc.images) _pmRpDoc.images = []; return _pmRpDoc.images; }
function _pmRpRenderImages() {
    const host = document.getElementById('rp-images');
    if (!host || !_pmRpDoc) return;
    const imgs = _pmRpImages(), full = imgs.length >= RP_MAX_IMAGES;
    host.innerHTML = `
    <div class="qt-panel qt-panel-sm">
        <div class="qt-section-title">Reference images
            <span class="qt-section-note">${imgs.length} / ${RP_MAX_IMAGES}</span>
        </div>
        ${imgs.length ? `<div class="qt-imgs-mini">
            ${imgs.map((im, i) => `
            <div class="qt-image-card">
                <img src="${_esc(im.url)}" alt="${_esc(im.name || '')}">
                <input class="qt-image-caption" placeholder="Caption" value="${_esc(im.caption || '')}"
                       oninput="pmRpSetImageCaption(${i}, this.value)">
                <div class="qt-image-actions">
                    <button class="qt-icon-btn" title="Move left"  onclick="pmRpMoveImage(${i},-1)"><i data-lucide="chevron-left"></i></button>
                    <button class="qt-icon-btn" title="Move right" onclick="pmRpMoveImage(${i},1)"><i data-lucide="chevron-right"></i></button>
                    <button class="qt-icon-btn qt-icon-btn-del" title="Remove" onclick="pmRpRemoveImage(${i})"><i data-lucide="trash-2"></i></button>
                </div>
            </div>`).join('')}
        </div>` : '<span class="qt-images-hint">No images yet. Site photos of the work done go here.</span>'}
        <div style="margin-top:0.75rem;">
            ${full ? `<span class="qt-images-hint">Maximum of ${RP_MAX_IMAGES} reached — remove one to add another.</span>`
                   : `<label class="qt-upload-label">
                        <i data-lucide="image-plus"></i> Upload image
                        <input type="file" accept="image/*" multiple hidden
                               onchange="pmRpUploadImages(this.files); this.value='';">
                      </label>`}
        </div>
        <p class="qt-total-note">Printed once, above the work items. Max ${RP_MAX_IMG_MB}MB each.</p>
    </div>`;
    if (window.lucide) lucide.createIcons();
}
window.pmRpUploadImages = async function(fileList) {
    if (!_pmRpDoc) return;
    const imgs = _pmRpImages();
    for (const f of Array.from(fileList || [])) {
        if (imgs.length >= RP_MAX_IMAGES) { alert(`Maximum ${RP_MAX_IMAGES} images — remove one first.`); break; }
        if (!/^image\//.test(f.type)) { alert(`${f.name} is not an image.`); continue; }
        if (f.size > RP_MAX_IMG_MB * 1024 * 1024) { alert(`${f.name} is over ${RP_MAX_IMG_MB}MB.`); continue; }
        try {
            const path = `accomplishmentReports/${_pmActiveProject.id}/${Date.now()}-${f.name.replace(/[^\w.\-]/g, '_')}`;
            const ref = storage.ref(path);
            await ref.put(f);
            imgs.push({ url: await ref.getDownloadURL(), name: f.name, caption: '' });
        } catch (e) {
            // One bad file must never cost the admin the rest of the report.
            console.error('[RP] image upload failed:', e);
            alert(`Upload failed for ${f.name}: ${e.message || e}`);
        }
    }
    _pmRpRenderImages();
};
window.pmRpSetImageCaption = function(i, v) { const im = _pmRpImages()[i]; if (im) im.caption = v; };
window.pmRpMoveImage = function(i, dir) {
    if (_pmRpSwap(_pmRpImages(), i, dir)) _pmRpRenderImages();
};
window.pmRpRemoveImage = function(i) {
    if (!confirm('Remove this image from the report?')) return;
    // Drops the reference only — the stored file stays in the bucket so a
    // saved report still pointing at it keeps rendering.
    _pmRpImages().splice(i, 1);
    _pmRpRenderImages();
};

// ── Fill from project ─────────────────────────────────
// The quotation has saved client presets; a report does not need them, because
// it already lives inside a construction project that knows its client. (It
// could not reuse them anyway — quotation_presets is owned by the quotation
// module alone, migration 0045.)
window.pmRpFillFromProject = function() {
    const p = _pmActiveProject;
    if (!p || !_pmRpDoc) return;
    _pmRpSyncHeaderFromDom();
    const from = {
        ownerName: p.clientName || '',
        clientEmail: _pmReportEmail(p),
        clientAddress: p.address || '',
        projectName: p.projectName || '',
        location: p.location || p.address || ''
    };
    const filled = [];
    Object.keys(from).forEach(k => {
        if (!from[k]) return;
        _pmRpDoc[k] = from[k];
        const el = document.getElementById('rp-' + k);
        if (el) el.value = from[k];
        filled.push(k);
    });
    _pmRpSyncSignHints();
    if (!filled.length) alert(`This project has no ${_pmRpWho().toLowerCase()} details saved yet.`);
};

// Who the report is for, in its own words: "Client", or "Branch owner" on our own branch.
const _pmRpWho = () => CompanyBranch.who(_pmActiveProject);
function _pmRpRenderBuilder() {
    const root = document.getElementById('pm-rp-builder');
    if (!root || !_pmRpDoc) return;
    _pmRpShowBuilder();
    const d = _pmRpDoc;
    const isSaved = !!d.id;
    root.innerHTML = `
    <div class="boq-builder">
      <div class="boq-toolbar">
        <div class="boq-toolbar-left">
          <button class="boq-back-btn" onclick="pmRpBack()"><i data-lucide="arrow-left"></i> Reports</button>
          <span class="boq-breadcrumb-sep">/</span>
          <h3 class="boq-project-title">${_esc(d.projectName || 'Accomplishment Report')}</h3>
          <span class="boq-badge ${isSaved ? 'boq-badge-saved' : 'boq-badge-new'}">${isSaved ? 'Saved' : 'New'}</span>
        </div>
        <div class="boq-toolbar-right">
          <label style="display:flex;align-items:center;gap:6px;font-size:13px;color:#374151;">
            Status
            <select id="rp-status" class="pm-select" style="width:auto;">
              <option value="draft" ${d.status!=='approved'?'selected':''}>Draft</option>
              <option value="approved" ${d.status==='approved'?'selected':''}>Approved (visible to partner)</option>
            </select>
          </label>
          <button class="pm-btn pm-btn-secondary" onclick="pmRpImportPdf()"><i data-lucide="file-up" style="width:14px;height:14px;"></i> Import PDF</button>
          <button class="pm-btn pm-btn-secondary" onclick="pmRpPrintSheet()"><i data-lucide="printer" style="width:14px;height:14px;"></i> Print</button>
          <button class="pm-btn pm-btn-secondary" onclick="pmRpExportPDF()"><i data-lucide="file-down" style="width:14px;height:14px;"></i> Export PDF</button>
          <button class="pm-btn pm-btn-primary" onclick="pmRpSave()"><i data-lucide="save" style="width:14px;height:14px;"></i> Save Report</button>
        </div>
      </div>

      ${_pmRpBand('Document info', _pmRpWho() + ', project, and everything that prints in the sheet header')}
      <div class="qt-split">
        <div class="qt-stack">
          <div class="qt-panel">
            <div class="qt-section-title">${_pmRpWho()}
              <span class="qt-title-checks">
                <button class="qt-btn qt-btn-outline qt-btn-sm" onclick="pmRpFillFromProject()"
                        title="Copy the ${_pmRpWho().toLowerCase()} and project details off this construction project">
                  <i data-lucide="download"></i> Fill from project
                </button>
              </span>
            </div>
            <div class="qt-form-grid-wide">
              ${_pmRpField(d, CompanyBranch.is(_pmActiveProject) ? 'Branch owner' : 'Client name', 'ownerName')}
              ${_pmRpField(d, 'Address', 'clientAddress', 'text', 'placeholder="Street, barangay, city"')}
              ${_pmRpField(d, 'Email', 'clientEmail', 'email', 'placeholder="name@email.com"')}
            </div>
          </div>

          <div class="qt-panel">
            <div class="qt-section-title">Project</div>
            <div class="qt-form-grid-wide">
              ${_pmRpField(d, 'Project name', 'projectName')}
              ${_pmRpField(d, 'Location', 'location')}
              ${_pmRpField(d, 'Area', 'area', 'text', 'placeholder="e.g. 120 SQM"', { hint: 'prints in the sheet header' })}
              ${_pmRpField(d, 'Subject', 'subject', 'text', '', { span: true, hint: "prints as the sheet's subject line" })}
              <div class="qt-form-group qt-span-2">
                <label>Scope note</label>
                <textarea class="qt-textarea" rows="3" id="rp-scopeNote"
                          placeholder="One short paragraph describing what this report covers.">${_esc(d.scopeNote || '')}</textarea>
              </div>
            </div>
          </div>

          <div class="qt-panel">
            <div class="qt-section-title">Document &amp; signatories</div>
            <div class="qt-form-grid-3">
              ${_pmRpField(d, 'Report no.', 'reportNo', 'text', 'placeholder="e.g. AR-2026-001"')}
              ${_pmRpField(d, 'Report date', 'date', 'date')}
              ${_pmRpField(d, 'Period covered', 'asOfDate', 'date', '', { hint: 'work as of' })}
              ${_pmRpField(d, 'Prepared by', 'preparedBy', 'text', '', { hint: 'who built it' })}
              ${_pmRpField(d, 'Submitted by', 'submittedBy', 'text',
                           'placeholder="' + _esc(d.preparedBy || "DAC'S CONSTRUCTION") + '"', { hint: 'who signs it out' })}
              <p class="qt-field-foot">Leave <strong>Submitted by</strong> blank and that column
                 falls back to Prepared by, then to the company name.</p>
            </div>
          </div>
        </div>

        <div class="qt-rail">
          <div id="rp-printopts"></div>
          <div id="rp-images"></div>
        </div>
      </div>

      ${_pmRpBand('Work items', 'Cost items, sub-items and lines \u2014 with the running summary below')}
      <div id="rp-costitems">${_pmRpCostItemsHtml(d)}</div>

      <div class="boq-totals-card"${window.currentUserRole === 'staff' ? ' style="display:none"' : ''}>
        <div class="boq-section-title">Summary</div>
        <div class="boq-totals-grid">
          <div class="boq-total-row">
            <span class="boq-total-label">Total Project Cost:</span>
            <span class="boq-total-value" id="rp-grand">₱0.00</span>
          </div>
          <div class="boq-total-row">
            <span class="boq-total-label">Total Accomplishment:</span>
            <span class="boq-total-value" id="rp-acc">₱0.00</span>
          </div>
          <div class="boq-total-row boq-total-row-final">
            <span class="boq-total-label">Overall Progress:</span>
            <span class="boq-total-value" id="rp-pct">0%</span>
          </div>
        </div>
      </div>
    </div>`;
    _pmRpRenderPrintOptions();
    _pmRpRenderImages();
    ['preparedBy', 'submittedBy'].forEach(k => {
        const el = document.getElementById('rp-' + k);
        if (el) el.addEventListener('input', () => { _pmRpDoc[k] = el.value; _pmRpSyncSignHints(); });
    });
    _pmRpRefreshTotals();
    if (window.lucide) lucide.createIcons();
}

// Roman for cost items, letters for sub-items — the same numbering the BOQ,
// the quotation and the printed report use, so "III. A. 4" means the same thing
// on screen, on paper and in conversation.
const _RP_ROMAN = ['I','II','III','IV','V','VI','VII','VIII','IX','X',
                   'XI','XII','XIII','XIV','XV','XVI','XVII','XVIII','XIX','XX'];
function _pmRpRoman(n) { return _RP_ROMAN[n] || String(n + 1); }
function _pmRpAlpha(n) { return n < 26 ? String.fromCharCode(65 + n) : String(n + 1); }

const RP_STATES = ['normal', 'optional', 'waived', 'removed'];

// The work-item tree: ONE table, the quotation's line model plus the column a
// quotation has no use for.
//
//   Item No. | Descriptions | QTY | Unit | Unit Price | Amount | % Complete | State | Actions
//
// Colours and classes are the shared BOQ ones (css/boq-module.css) — yellow
// head, red cost-item band, grey sub-item band, striped lines, pale-yellow
// subtotal — the same palette the printed sheet and the quotation use.
//
// Always editable, deliberately, rather than the BOQ's double-click-to-edit:
// after a PDF import there can be sixty rates to key in.
function _pmRpCostItemsHtml(d) {
    const staff = window.currentUserRole === 'staff';   // never show peso amounts
    const M = window.pmRpMath;
    const money = (v) => staff ? '—' : _fmt(v);

    const body = !d.costItems.length
        ? `<tr class="boq-empty-row"><td colspan="9">No items yet. Click “Add Cost Item” to start building the report, or “Import PDF” to pull the scope in from a quotation.</td></tr>`
        : d.costItems.map((ci, ciIdx) => {
        const ciNo = _pmRpRoman(ciIdx);
        const lump = M.isLump(ci);
        let html = `
            <tr class="boq-row-l1">
                <td class="boq-col-no boq-l1-no">${ciNo}.</td>
                <td class="boq-col-desc boq-l1-label">
                    <input type="text" class="boq-label-input" placeholder="Cost item name (e.g. GENERAL REQUIREMENTS)"
                           value="${_esc(ci.name || '')}" oninput="pmRpSet('ci','${ci.id}','name',this.value)">
                </td>
                <td colspan="2" class="boq-col-unit">
                    <select class="boq-cell-select" onchange="pmRpSetPricing('${ci.id}', this.value)"
                            title="How this cost item is priced">
                        <option value="rated" ${lump ? '' : 'selected'}>Rated (per line)</option>
                        <option value="lump"  ${lump ? 'selected' : ''}>Lump sum (LOT)</option>
                    </select>
                </td>
                <td class="boq-col-rate">${lump && !staff
                    ? `<input type="number" class="boq-cell-input" min="0" step="any" placeholder="LOT amount"
                              value="${_esc(ci.lumpAmount != null ? ci.lumpAmount : '')}"
                              oninput="pmRpSet('ci','${ci.id}','lumpAmount',this.value)">`
                    : ''}</td>
                <td class="boq-col-amount boq-cell-calc" id="rp-ci-sub-${ci.id}">${money(0)}</td>
                <td class="boq-col-pct" id="rp-ci-pct-${ci.id}">0%</td>
                <td class="boq-col-state"></td>
                <td class="boq-col-actions boq-l1-actions">
                    <button class="boq-icon-btn boq-icon-btn-add" title="Add sub-item" onclick="pmRpAddSub('${ci.id}')"><i data-lucide="plus"></i></button>
                    <button class="boq-icon-btn" title="Move up"   onclick="pmRpMoveCost('${ci.id}',-1)"><i data-lucide="chevron-up"></i></button>
                    <button class="boq-icon-btn" title="Move down" onclick="pmRpMoveCost('${ci.id}',1)"><i data-lucide="chevron-down"></i></button>
                    <button class="boq-icon-btn boq-icon-btn-del" title="Delete cost item" onclick="pmRpDelCost('${ci.id}')"><i data-lucide="trash-2"></i></button>
                </td>
            </tr>`;

        // The LOT explainer. Worth saying in full: the group amounts below look
        // like money that adds up, and they deliberately do not.
        if (lump) {
            html += `
            <tr class="rp-lot-note"><td colspan="9">
                This cost item is priced as <strong>one LOT</strong>. The group amounts below are
                working figures only — they do <strong>not</strong> add to the total, and they are
                <strong>not printed</strong> on the ${_pmRpWho().toLowerCase()}’s sheet. They decide how the LOT’s
                <em>progress</em> is weighted: fill in <strong>every</strong> group to weight by
                them, or leave any blank and the groups weigh <strong>equally</strong>.
                <strong>Clear the LOT amount above</strong> to make the groups the breakdown
                instead: the cost item then adds up from them.
            </td></tr>`;
        }

        (ci.subItems || []).forEach((si, siIdx) => {
            html += `
            <tr class="boq-row-l2">
                <td class="boq-col-no boq-l2-no">${_pmRpAlpha(siIdx)}.</td>
                <td class="boq-col-desc boq-l2-label">
                    <input type="text" class="boq-label-input" placeholder="Sub-item name (e.g. Earthworks)"
                           value="${_esc(si.name || '')}" oninput="pmRpSet('si','${si.id}','name',this.value)">
                </td>
                <td class="boq-col-qty boq-cell-muted">—</td>
                <td class="boq-col-unit boq-cell-muted">—</td>
                <td class="boq-col-rate">${lump && !staff
                    ? `<input type="number" class="boq-cell-input" min="0" step="any" placeholder="Amount"
                              value="${_esc(si.lumpAmount != null ? si.lumpAmount : '')}"
                              oninput="pmRpSet('si','${si.id}','lumpAmount',this.value)">`
                    : ''}</td>
                <td class="boq-col-amount boq-cell-calc" id="rp-si-amt-${si.id}">${money(0)}</td>
                <td class="boq-col-pct" id="rp-si-pct-${si.id}">0%</td>
                <td class="boq-col-state"></td>
                <td class="boq-col-actions">
                    <button class="boq-icon-btn boq-icon-btn-add" title="Add line" onclick="pmRpAddLine('${ci.id}','${si.id}')"><i data-lucide="plus"></i></button>
                    <button class="boq-icon-btn" title="Move up"   onclick="pmRpMoveSub('${ci.id}','${si.id}',-1)"><i data-lucide="chevron-up"></i></button>
                    <button class="boq-icon-btn" title="Move down" onclick="pmRpMoveSub('${ci.id}','${si.id}',1)"><i data-lucide="chevron-down"></i></button>
                    <button class="boq-icon-btn boq-icon-btn-del" title="Delete sub-item" onclick="pmRpDelSub('${ci.id}','${si.id}')"><i data-lucide="trash-2"></i></button>
                </td>
            </tr>`;

            (si.lineItems || []).forEach((li, liIdx) => {
                const st = li.state || 'normal';
                html += `
            <tr class="boq-row-l3${st !== 'normal' ? ' boq-row-optional' : ''}">
                <td class="boq-col-no boq-l3-no">${liIdx + 1}</td>
                <td class="boq-col-desc"><input type="text" class="boq-cell-input" value="${_esc(li.description || '')}" placeholder="Description" title="${_esc(li.description || '')}" oninput="pmRpSet('li','${li.id}','description',this.value)"></td>
                <td class="boq-col-qty"><input type="number" class="boq-cell-input" value="${_esc(li.qty != null ? li.qty : '')}" min="0" step="any" oninput="pmRpSet('li','${li.id}','qty',this.value)"></td>
                <td class="boq-col-unit"><input type="text" class="boq-cell-input" value="${_esc(li.unit || '')}" placeholder="unit" oninput="pmRpSet('li','${li.id}','unit',this.value)"></td>
                <td class="boq-col-rate">${
                    lump ? '<span class="boq-cell-muted">scope only</span>'
                    : staff ? '<span class="boq-cell-muted">—</span>'
                    : `<input type="number" class="boq-cell-input" value="${_esc(_pmRpUnitPrice(li))}" min="0" step="any" placeholder="Unit price" oninput="pmRpSet('li','${li.id}','unitPrice',this.value)">`}</td>
                <td class="boq-col-amount boq-cell-calc" id="rp-li-total-${li.id}">${lump ? '' : money(0)}</td>
                <td class="boq-col-pct"><input type="number" class="boq-cell-input" value="${_esc(li.percentCompletion != null ? li.percentCompletion : '')}" min="0" max="100" step="any" oninput="pmRpSet('li','${li.id}','percentCompletion',this.value)"></td>
                <td class="boq-col-state">
                    <select class="boq-cell-select" onchange="pmRpSet('li','${li.id}','state',this.value)"
                            title="A line that is not normal counts as zero, exactly as a quotation totals it">
                        ${RP_STATES.map(s => `<option value="${s}" ${st === s ? 'selected' : ''}>${s}</option>`).join('')}
                    </select>
                </td>
                <td class="boq-col-actions">
                    <button class="boq-icon-btn" title="Move up"   onclick="pmRpMoveLine('${ci.id}','${si.id}','${li.id}',-1)"><i data-lucide="chevron-up"></i></button>
                    <button class="boq-icon-btn" title="Move down" onclick="pmRpMoveLine('${ci.id}','${si.id}','${li.id}',1)"><i data-lucide="chevron-down"></i></button>
                    <button class="boq-icon-btn boq-icon-btn-del" title="Delete line" onclick="pmRpDelLine('${ci.id}','${si.id}','${li.id}')"><i data-lucide="trash-2"></i></button>
                </td>
            </tr>`;
            });
        });

        html += `
            <tr class="boq-row-subtotal">
                <td colspan="5" class="boq-subtotal-label">Subtotal — ${ciNo}. ${_esc(ci.name || '')}</td>
                <td class="boq-col-amount boq-subtotal-val" id="rp-ci-sub2-${ci.id}">${money(0)}</td>
                <td class="boq-col-pct" id="rp-ci-pct2-${ci.id}">0%</td>
                <td class="boq-col-state boq-cell-muted" style="text-align:right;">accomplished</td>
                <td class="boq-col-amount boq-subtotal-val" id="rp-ci-acc-${ci.id}">${money(0)}</td>
            </tr>`;
        return html;
    }).join('');

    return `
      <div class="boq-table-wrapper">
        <div class="boq-section-title">Work Items</div>
        <div class="boq-table-scroll">
          <table class="boq-table rp-table">
            <thead>
              <tr class="boq-thead-row">
                <th class="boq-col-no">Item No.</th>
                <th class="boq-col-desc">Descriptions</th>
                <th class="boq-col-qty">QTY</th>
                <th class="boq-col-unit">Unit</th>
                <th class="boq-col-rate">Unit Price</th>
                <th class="boq-col-amount">Amount</th>
                <th class="boq-col-pct">% Complete</th>
                <th class="boq-col-state">State</th>
                <th class="boq-col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>
        <div class="boq-add-item-row">
          <button class="boq-btn-add-cost" onclick="pmRpAddCost()"><i data-lucide="plus-circle"></i> Add Cost Item</button>
        </div>
      </div>`;
}

// What to show in the Unit Price box. A report written before unitPrice existed
// carries the BOQ's material + labor split; show their sum so the figure the
// admin sees is the one the maths actually uses.
function _pmRpUnitPrice(li) {
    if (li.unitPrice !== undefined && li.unitPrice !== null && li.unitPrice !== '') return li.unitPrice;
    const legacy = window.pmRpMath.liRate(li);
    return legacy ? String(legacy) : '';
}

// ── Model lookups + mutations ──────────────────────────────
function _pmRpFindCost(id) { return _pmRpDoc.costItems.find(ci => ci.id === id); }
function _pmRpFindSub(id)  { for (const ci of _pmRpDoc.costItems) { const si = (ci.subItems||[]).find(s => s.id === id); if (si) return si; } return null; }
function _pmRpFindLine(id) { for (const ci of _pmRpDoc.costItems) for (const si of (ci.subItems||[])) { const li = (si.lineItems||[]).find(l => l.id === id); if (li) return li; } return null; }

window.pmRpSet = function(kind, id, field, value) {
    const obj = kind === 'ci' ? _pmRpFindCost(id) : kind === 'si' ? _pmRpFindSub(id) : _pmRpFindLine(id);
    if (!obj) return;
    obj[field] = value;
    // Numeric fields affect totals — refresh without re-rendering (keeps focus).
    // Numeric and state fields move the totals; repaint without re-rendering
    // so the cell being typed into keeps focus.
    if (kind === 'li' && ['qty','unitPrice','materialRate','laborRate','percentCompletion','state'].includes(field)) _pmRpRefreshTotals();
    if (field === 'lumpAmount') _pmRpRefreshTotals();
};

// Rated <-> LOT changes which cells the row even has, so this re-renders
// rather than just refreshing the numbers.
window.pmRpSetPricing = function(ciId, mode) {
    const ci = _pmRpFindCost(ciId);
    if (!ci) return;
    ci.pricing = (mode === 'lump') ? 'lump' : 'rated';
    _pmRpRerenderItems();
};

window.pmRpAddCost = function() { _pmRpDoc.costItems.push({ id: _pmUid('ci_'), name: '', subItems: [] }); _pmRpRerenderItems(); };
window.pmRpDelCost = function(id) { _pmRpDoc.costItems = _pmRpDoc.costItems.filter(ci => ci.id !== id); _pmRpRerenderItems(); };
window.pmRpAddSub = function(ciId) { const ci = _pmRpFindCost(ciId); if (!ci) return; (ci.subItems = ci.subItems || []).push({ id: _pmUid('si_'), name: '', lineItems: [] }); _pmRpRerenderItems(); };
window.pmRpDelSub = function(ciId, siId) { const ci = _pmRpFindCost(ciId); if (!ci) return; ci.subItems = (ci.subItems||[]).filter(si => si.id !== siId); _pmRpRerenderItems(); };
window.pmRpAddLine = function(ciId, siId) { const si = _pmRpFindSub(siId); if (!si) return; (si.lineItems = si.lineItems || []).push({ id: _pmUid('li_'), description: '', unit: '', qty: '', unitPrice: '', state: 'normal', percentCompletion: '' }); _pmRpRerenderItems(); };
window.pmRpDelLine = function(ciId, siId, liId) { const si = _pmRpFindSub(siId); if (!si) return; si.lineItems = (si.lineItems||[]).filter(li => li.id !== liId); _pmRpRerenderItems(); };

// Reorder. Swapping in place keeps every id stable, so nothing that refers to a
// row by id (the live total cells) goes stale — only the numbering shifts.
function _pmRpSwap(arr, idx, dir) {
    const to = idx + dir;
    if (idx < 0 || to < 0 || to >= arr.length) return false;
    const t = arr[idx]; arr[idx] = arr[to]; arr[to] = t;
    return true;
}
window.pmRpMoveCost = function(id, dir) {
    if (_pmRpSwap(_pmRpDoc.costItems, _pmRpDoc.costItems.findIndex(ci => ci.id === id), dir)) _pmRpRerenderItems();
};
window.pmRpMoveSub = function(ciId, siId, dir) {
    const ci = _pmRpFindCost(ciId); if (!ci) return;
    if (_pmRpSwap(ci.subItems || [], (ci.subItems || []).findIndex(si => si.id === siId), dir)) _pmRpRerenderItems();
};
window.pmRpMoveLine = function(ciId, siId, liId, dir) {
    const si = _pmRpFindSub(siId); if (!si) return;
    if (_pmRpSwap(si.lineItems || [], (si.lineItems || []).findIndex(li => li.id === liId), dir)) _pmRpRerenderItems();
};

// Re-render just the cost-items area (preserves header input values in the DOM).
function _pmRpRerenderItems() {
    _pmRpSyncHeaderFromDom();
    const host = document.getElementById('rp-costitems');
    if (host) host.innerHTML = _pmRpCostItemsHtml(_pmRpDoc);
    _pmRpRefreshTotals();
    if (window.lucide) lucide.createIcons();
}

function _pmRpRefreshTotals() {
    const d = _pmRpDoc;
    if (!d) return;
    const M = window.pmRpMath;
    const staff = window.currentUserRole === 'staff';
    const money = (v) => staff ? '\u2014' : _fmt(v);
    const pct = (frac) => Math.round((frac || 0) * 100) + '%';

    d.costItems.forEach(ci => {
        const lump = M.isLump(ci);
        (ci.subItems || []).forEach(si => {
            (si.lineItems || []).forEach(li => {
                // A LOT line is scope only \u2014 it has no amount of its own.
                _pmSet('rp-li-total-' + li.id, lump ? '' : money(M.liTotal(li)));
            });
            _pmSet('rp-si-amt-' + si.id, money(M.groupAmount(ci, si)));
            _pmSet('rp-si-pct-' + si.id, pct(M.groupPct(ci, si)));
        });
        const sub = money(M.ciSub(ci));
        const cp  = M.ciSub(ci) > 0 ? pct(M.ciAcc(ci) / M.ciSub(ci)) : '0%';
        _pmSet('rp-ci-sub-'  + ci.id, sub);
        _pmSet('rp-ci-sub2-' + ci.id, sub);
        _pmSet('rp-ci-pct-'  + ci.id, cp);
        _pmSet('rp-ci-pct2-' + ci.id, cp);
        _pmSet('rp-ci-acc-'  + ci.id, money(M.ciAcc(ci)));
    });

    _pmSet('rp-grand', money(M.grand(d.costItems)));
    _pmSet('rp-acc',   money(M.acc(d.costItems)));
    _pmSet('rp-pct',   M.pct(d) + '%');
}

function _pmRpSyncHeaderFromDom() {
    if (!_pmRpDoc) return;
    _RP_TEXT_FIELDS.forEach(k => {
        const el = document.getElementById('rp-' + k);
        if (el) _pmRpDoc[k] = el.value;
    });
}

window.pmRpBack = function() {
    if (_pmRpDoc) { _pmRpSyncHeaderFromDom(); }
    _pmRpDoc = null;
    _pmLoadReports();
};

window.pmRpSave = async function() {
    if (!_pmActiveProject || !_pmRpDoc) return;
    _pmRpSyncHeaderFromDom();
    const d = _pmRpDoc;
    const adminEmail = (firebase.auth().currentUser && firebase.auth().currentUser.email) || 'DACS Admin';
    const payload = {
        costItems: d.costItems || [],
        images: d.images || [],
        // Cached overall progress so the partner KPI / list don't have to recompute.
        progressPercentage: _pmBoqPct(d),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    _RP_TEXT_FIELDS.forEach(k => { payload[k] = d[k] || ''; });
    _RP_SWITCHES.forEach(k => { payload[k] = d[k] !== false; });
    if (!payload.subject) payload.subject = 'Accomplishment Report';
    if (!payload.status)  payload.status  = 'draft';
    if (d.status === 'approved') { payload.approvedBy = adminEmail; payload.approvedAt = firebase.firestore.FieldValue.serverTimestamp(); }

    const btn = document.querySelector('#pm-rp-builder .pm-btn-primary');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    try {
        const col = db.collection('constructionProjects').doc(_pmActiveProject.id).collection('accomplishmentReports');
        if (d.id) {
            await col.doc(d.id).update(payload);
        } else {
            payload.createdAt = firebase.firestore.FieldValue.serverTimestamp();
            const ref = await col.add(payload);
            d.id = ref.id;
        }
        _pmRpDoc = null;
        _pmLoadReports();
    } catch(e) {
        alert('Save failed: ' + e.message);
        if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="save" style="width:14px;height:14px;"></i> Save Report'; if (window.lucide) lucide.createIcons(); }
    }
};

// ── Import from a quotation PDF ────────────────────────────
// Building a report meant retyping the whole scope: once into the quotation,
// again here. The two have the SAME three-level shape (section → group → line
// vs cost item → sub-item → line item), so a quotation PDF this app exported
// can be read straight back in.
//
// It reads a FILE the admin picks, never the `quotations` tables. Migration
// 0045's isolation contract (and CLAUDE.md) reserve those for
// quotation-module.js / quotation-print.js and require that turning a quote
// into project work be a manual admin action — picking the file IS that act.
// Do not replace this with a quotation picker that queries the table.
//
// The parser lives in js/print-utils.js (window.dacsParseQuotationPdf); this
// half only maps its neutral tree onto report rows and drives the preview.
// NOTHING here writes to the database — the admin still presses Save Report.

let _pmRpImport = null;   // the parsed + mapped import awaiting confirmation

// ==== RP IMPORT MAP START ====
// Quotation tree -> report costItems. The two carry the same three levels and,
// since the report moved to the quotation's line model, the same line shape —
// so this is now close to a straight copy.
//
//   percentCompletion 0 on every line. A quotation is the SCOPE, not the
//   progress; the admin reports what is actually done. That is what keeps the
//   saved progressPercentage (and the partner's Schedule Performance KPI)
//   honest on a freshly imported report.
//
//   A LOT-priced section comes across AS a LOT: pricing 'lump' plus the section
//   total the PDF printed. Its lines carry no rates because the quotation never
//   printed any (quotation-print.js:825) — they are scope, and the LOT amount
//   is the money.
//
// Values stay STRINGS, matching what pmRpAddLine creates and what the inputs
// write back, so an imported row and a typed row are indistinguishable.
function _pmRpImportMap(parsed) {
    return ((parsed && parsed.sections) || []).map(sec => ({
        id: _pmUid('ci_'),
        name: sec.label || '',
        pricing: sec.lump ? 'lump' : 'rated',
        lumpAmount: (sec.lump && sec.amount > 0) ? String(sec.amount) : '',
        subItems: (sec.groups || []).map(g => ({
            id: _pmUid('si_'),
            name: g.label || '',
            lumpAmount: '',
            lineItems: (g.lines || []).map(l => ({
                id: _pmUid('li_'),
                description: l.description || '',
                unit: String(l.unit == null ? '' : l.unit),
                qty: (l.qty == null || l.qty === '') ? '' : String(l.qty),
                unitPrice: (l.unitPrice == null || l.unitPrice === '' || !l.unitPrice) ? '' : String(l.unitPrice),
                state: 'normal',
                percentCompletion: 0
            }))
        }))
    }));
}
// ==== RP IMPORT MAP END ====

window.pmRpImportPdf = function() {
    if (!_pmRpDoc) return;
    if (typeof window.dacsParseQuotationPdf !== 'function') { alert('PDF reader not loaded.'); return; }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,.pdf';
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        input.remove();
        if (!file) return;
        const btn = document.querySelector('#pm-rp-builder .boq-toolbar-right .pm-btn-secondary');
        const restore = btn ? btn.innerHTML : '';
        // pdf.js is fetched from the CDN on first use — say so rather than freeze.
        if (btn) { btn.disabled = true; btn.textContent = 'Reading…'; }
        try {
            const parsed = await window.dacsParseQuotationPdf(await file.arrayBuffer());
            _pmRpImportPreview(parsed, file.name);
        } catch (e) {
            alert(e && e.message ? e.message : 'Could not read that PDF.');
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = restore; if (window.lucide) lucide.createIcons(); }
        }
    });
    input.click();
};

// Which header fields the quotation can fill — only ones left BLANK, so an
// import never overwrites something the admin already typed.
function _pmRpImportHeaderFills(h) {
    const d = _pmRpDoc || {};
    const map = [
        ['projectName', 'Project Name', h.projectName],
        ['ownerName',   'Owner Name',   h.clientName],
        ['location',    'Location',     h.location],
        ['area',        'Area (sqm)',   h.area]
    ];
    return map.filter(([field, , value]) => value && !String(d[field] || '').trim())
              .map(([field, label, value]) => ({ field, label, value }));
}

function _pmRpImportPreview(parsed, fileName) {
    // Pull the form into the model FIRST: "is this field blank?" has to be
    // asked of what the admin can see, not of a stale model.
    _pmRpSyncHeaderFromDom();
    const items = _pmRpImportMap(parsed);
    const fills = _pmRpImportHeaderFills(parsed.header || {});
    _pmRpImport = { items, header: parsed.header || {} };

    const st = parsed.stats || {};
    // _pmBoqGrand already totals a LOT-priced cost item from its own amount, so
    // a lump-sum quotation checks out against the printed total with no special
    // case here.
    const computed = _pmBoqGrand(items);
    const effective = computed;
    const lotTotal = items.reduce((sum, ci) =>
        sum + (ci.pricing === 'lump' ? _pmNum(ci.lumpAmount) : 0), 0);
    const printed  = parsed.printedTotal;
    // Checksum against the figure the PDF itself prints — the same guard the
    // one-off tools/boq-import scripts use. A gap is legitimate when the quote
    // carried a discount or VAT, so warn, never block.
    const diff = (printed == null) ? null : Math.abs(printed - effective);
    const matches = diff != null && diff < 0.5;

    const tree = items.map(ci => {
        const subs = (ci.subItems || []).map(si => {
            const lines = (si.lineItems || []);
            const shown = lines.slice(0, 3).map(li =>
                `<div style="margin-left:26px;color:#6b7280;">${_esc(li.description || '(no description)')}`
                + `<span style="color:#9ca3af;"> · ${_esc(li.qty || '0')} ${_esc(li.unit || '')} × ${_fmt(_pmNum(li.materialRate))}</span></div>`).join('');
            const more = lines.length > 3
                ? `<div style="margin-left:26px;color:#9ca3af;font-style:italic;">+ ${lines.length - 3} more…</div>` : '';
            return `<div style="margin-left:13px;font-weight:600;color:#374151;">${_esc(si.name || '(unnamed sub-item)')}</div>${shown}${more}`;
        }).join('');
        const q = ci.pricing === 'lump' ? _pmNum(ci.lumpAmount) : 0;
        const qTag = q > 0
            ? `<span style="font-weight:600;color:#a16207;"> — LOT ${_fmt(q)}</span>` : '';
        return `<div style="margin-top:8px;font-weight:700;color:#111827;">${_esc(ci.name || '(unnamed cost item)')}${qTag}</div>${subs}`;
    }).join('');

    const warnHtml = (parsed.warnings || []).map(w =>
        `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:#fffbeb;border:1px solid #fde68a;color:#92400e;font-size:12px;">${_esc(w)}</div>`).join('');

    const fillHtml = fills.length
        ? `<div style="margin-top:10px;font-size:12px;color:#374151;">Will also fill these blank header fields: `
          + fills.map(f => `<strong>${_esc(f.label)}</strong> = ${_esc(f.value)}`).join(' · ') + `</div>`
        : '';

    const hasItems = !!(_pmRpDoc && _pmRpDoc.costItems && _pmRpDoc.costItems.length);

    const ov = document.createElement('div');
    ov.id = 'pmRpImportModal';
    ov.className = 'pm-modal-overlay';
    ov.style.display = 'flex';
    ov.innerHTML = `
      <div class="pm-modal-box" role="dialog" aria-modal="true" aria-label="Import quotation PDF" style="max-width:640px;">
        <div class="pm-modal-header">
          <h3>Import from quotation PDF</h3>
          <button class="pm-modal-close" aria-label="Close" data-rp-import="cancel">&times;</button>
        </div>
        <div class="pm-modal-body">
          <div style="font-size:12px;color:#6b7280;">${_esc(fileName || 'Quotation.pdf')}</div>
          <div style="margin-top:8px;font-size:13px;color:#374151;">
            Found <strong>${st.sections || 0}</strong> cost item${st.sections === 1 ? '' : 's'} ·
            <strong>${st.groups || 0}</strong> sub-item${st.groups === 1 ? '' : 's'} ·
            <strong>${st.lines || 0}</strong> line item${st.lines === 1 ? '' : 's'}${
              st.skippedRemoved ? ` · <span style="color:#9ca3af;">${st.skippedRemoved} removed line${st.skippedRemoved === 1 ? '' : 's'} skipped</span>` : ''}
          </div>
          <div style="margin-top:10px;padding:10px;border-radius:8px;font-size:12.5px;${
            matches ? 'background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;'
                    : 'background:#fffbeb;border:1px solid #fde68a;color:#92400e;'}">
            ${lotTotal > 0
              ? `<div style="margin-bottom:6px;">This quotation prices <strong>${_fmt(lotTotal)}</strong> by LOT.
                 Those cost items come in as <strong>lump sum (LOT)</strong>, exactly as the quotation
                 prices them — their lines are scope, and progress is weighted by the group
                 amounts you enter.</div>` : ''}
            Total from the imported rows: <strong>${_fmt(effective)}</strong>${
              printed == null ? ' <em>(the PDF printed no total to check against)</em>'
              : matches ? ' — matches the PDF’s printed total.'
              : ` — the PDF prints <strong>${_fmt(printed)}</strong>, a difference of <strong>${_fmt(diff)}</strong>. That is normal if the quotation had a discount or VAT; check the rows before inserting.`}
          </div>
          ${warnHtml}
          ${fillHtml}
          <div style="margin-top:12px;max-height:240px;overflow:auto;border:1px solid #e5e7eb;border-radius:8px;padding:10px;font-size:12px;">${tree || '<em style="color:#9ca3af;">Nothing to show.</em>'}</div>
          <div style="margin-top:10px;font-size:12px;color:#6b7280;">
            Every line comes in at <strong>0% done</strong>, with the quotation’s rate as the
            <strong>Material Rate</strong> and Labor Rate blank. Nothing is saved until you press
            <strong>Save Report</strong>.
          </div>
        </div>
        <div class="pm-modal-footer">
          <button class="pm-btn pm-btn-secondary" data-rp-import="cancel">Cancel</button>
          ${hasItems ? '<button class="pm-btn pm-btn-secondary" data-rp-import="append">Append</button>' : ''}
          <button class="pm-btn pm-btn-primary" data-rp-import="replace">${hasItems ? 'Replace all items' : 'Insert ' + (st.lines || 0) + ' rows'}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);

    ov.addEventListener('click', e => {
        if (e.target === ov) { _pmRpImportClose(); return; }
        const btn = e.target.closest('[data-rp-import]');
        if (!btn) return;
        const act = btn.getAttribute('data-rp-import');
        if (act === 'cancel') _pmRpImportClose();
        else window.pmRpImportApply(act);
    });
}

function _pmRpImportClose() {
    const ov = document.getElementById('pmRpImportModal');
    if (ov) ov.remove();
    _pmRpImport = null;
}

window.pmRpImportApply = function(mode) {
    if (!_pmRpDoc || !_pmRpImport) { _pmRpImportClose(); return; }
    // Keep anything typed into the header before the import ran, then decide
    // what is still blank against THAT — never against the preview's snapshot.
    _pmRpSyncHeaderFromDom();
    const items = _pmRpImport.items;
    const fills = _pmRpImportHeaderFills(_pmRpImport.header);
    _pmRpDoc.costItems = (mode === 'append')
        ? (_pmRpDoc.costItems || []).concat(items)
        : items;
    fills.forEach(f => {
        _pmRpDoc[f.field] = f.value;
        const el = document.getElementById('rp-' + f.field);
        if (el) el.value = f.value;
    });
    _pmRpImportClose();
    _pmRpRerenderItems();
};

// ══════════════════════════════════════════════════════════
// 3. REVOLVING FUND
// ══════════════════════════════════════════════════════════

// ── Revolving Fund — weekly fund the admin collects from the partner ───────
// Each entry is one week: an amount to collect, plus a received flag. Stored in
// constructionProjects/{id}/revolvingFundRequests/{id} (keyed by `weekStart`,
// the week's Sunday). No expense/spend tracking — it's a collection checklist.
async function _pmLoadRevolving() {
    if (!_pmActiveProject) {
        _pmFundRequests = [];
        _pmFundBills = [];
        _pmRevUpdateKPIs();
        _pmRevRenderTable([]);
        return;
    }
    // Weekly bills (best-effort — used only for the fund-vs-spent compare).
    try {
        const billSnap = await db.collection('constructionProjects').doc(_pmActiveProject.id)
            .collection('weeklyBills').get();
        _pmFundBills = billSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch(e) {
        _pmFundBills = [];
    }
    // Fund entries — render even if this fails so the panel never hangs on "Loading…".
    try {
        const reqSnap = await db.collection('constructionProjects').doc(_pmActiveProject.id)
            .collection('revolvingFundRequests').get();
        _pmFundRequests = reqSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.weekStart || '').localeCompare(a.weekStart || ''));   // newest first
        _pmRevUpdateKPIs();
        _pmRevRenderTable(_pmFundRequests);
    } catch(e) {
        console.warn('PM revolving load:', e.message);
        _pmFundRequests = [];
        _pmRevUpdateKPIs();
        const tbody = document.getElementById('pm-rev-tbody');
        if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="pm-empty-row" style="color:#9ca3af;">Couldn’t load the weekly fund — the database table may not be set up yet.</td></tr>';
    }
}

// Direct cost (labor + materials + out-source) of the bills that fall inside a
// fund week's Sun–Sat range. Mirrors the overview's direct-cost formula.
function _pmWeekDirectCost(weekStart) {
    if (!weekStart) return 0;
    const end = new Date(weekStart + 'T00:00:00'); end.setDate(end.getDate() + 6);
    const pad = n => String(n).padStart(2, '0');
    const endStr = end.getFullYear() + '-' + pad(end.getMonth() + 1) + '-' + pad(end.getDate());
    return _pmFundBills
        .filter(b => b.weekEndingDate && b.weekEndingDate >= weekStart && b.weekEndingDate <= endStr)
        .reduce((s, b) => {
            const dct = Number(b.directCostTotal) || 0;
            if (dct) return s + dct;
            const lm = (Number(b.labor) || 0) + (Number(b.materials) || 0);
            if (lm) return s + lm;
            return s + ((Number(b.grandTotal) || 0) - (Number(b.managementFee) || 0));
        }, 0);
}

function _pmRevUpdateKPIs() {
    const total    = _pmFundRequests.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const received = _pmFundRequests.filter(r => r.received).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const spent    = _pmFundRequests.reduce((s, r) => s + _pmWeekDirectCost(r.weekStart), 0);
    const net      = total - spent;
    _pmSet('pm-rev-total',    _fmt(total));
    _pmSet('pm-rev-received', _fmt(received));
    _pmSet('pm-rev-spent',    _fmt(spent));
    _pmSet('pm-rev-net',      (net < 0 ? '−' : '') + _fmt(Math.abs(net)));
    const netEl = document.getElementById('pm-rev-net');
    if (netEl) netEl.style.color = net < 0 ? '#dc2626' : '#15803d';
}

function _pmRevRenderTable(items) {
    const tbody = document.getElementById('pm-rev-tbody');
    if (!tbody) return;
    if (!items.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="pm-empty-row">No weekly fund set yet.</td></tr>';
        return;
    }
    // Running balance: walk oldest→newest, carry (fund − spent) forward like a
    // wallet, and remember the cumulative total at each week.
    const balById = {};
    let run = 0;
    items.slice().sort((a, b) => (a.weekStart || '').localeCompare(b.weekStart || ''))
        .forEach(r => { run += (Number(r.amount) || 0) - _pmWeekDirectCost(r.weekStart); balById[r.id] = run; });

    tbody.innerHTML = items.map(r => {
        const week  = r.weekStart ? _pmWeekOfMonthLabel(r.weekStart) : '—';
        const range = r.weekStart ? _pmWeekRangeLabel(r.weekStart) : '—';
        const fund  = Number(r.amount) || 0;
        const spent = _pmWeekDirectCost(r.weekStart);
        const diff  = fund - spent;
        const bal   = balById[r.id] || 0;
        const balHtml = `<span style="font-weight:700;color:${bal < 0 ? '#dc2626' : '#15803d'};">${bal < 0 ? '−' : ''}${_fmt(Math.abs(bal))}</span>`;
        // Difference: green surplus / red shortfall, with a plain-words hint.
        const diffHtml = spent === 0
            ? '<span style="color:#9ca3af;">—</span>'
            : `<span style="font-weight:700;color:${diff < 0 ? '#dc2626' : '#15803d'};">${diff < 0 ? '−' : '+'}${_fmt(Math.abs(diff))}</span>`
              + `<div style="font-size:11px;color:#9ca3af;margin-top:1px;">${diff < 0 ? 'short' : 'left over'}</div>`;
        const got   = !!r.received;
        const badge = got
            ? '<span class="pm-badge" style="background:#dcfce7;color:#15803d;">Received</span>'
            : '<span class="pm-badge" style="background:#fef3c7;color:#b45309;">Pending</span>';
        const markBtn = got
            ? `<button class="pm-tbl-btn" title="Mark as not received" onclick="pmToggleFundReceived('${_esc(r.id)}')"><i data-lucide="rotate-ccw" style="width:12px;height:12px;"></i></button>`
            : `<button class="pm-tbl-btn" title="Mark as received" style="color:#15803d;" onclick="pmToggleFundReceived('${_esc(r.id)}')"><i data-lucide="check" style="width:12px;height:12px;"></i> Received</button>`;
        return `<tr>
            <td><strong>${_esc(week)}</strong><div style="font-size:11.5px;color:#9ca3af;margin-top:2px;">${_esc(range)}</div>${r.notes ? `<div style="font-size:11.5px;color:#6b7280;margin-top:2px;">${_esc(r.notes)}</div>` : ''}</td>
            <td style="font-weight:600;">${_fmt(fund)}</td>
            <td style="color:#6b7280;">${spent === 0 ? '<span style="color:#9ca3af;">—</span>' : _fmt(spent)}</td>
            <td>${diffHtml}</td>
            <td>${balHtml}</td>
            <td>${badge}</td>
            <td style="display:flex;gap:6px;align-items:center;">
              ${markBtn}
              <button class="pm-tbl-btn pm-tbl-btn-delete" onclick="pmDeleteFundRequest('${_esc(r.id)}')"><i data-lucide="trash-2" style="width:12px;height:12px;"></i></button>
            </td>
        </tr>`;
    }).join('');
    if (window.lucide) lucide.createIcons();
}

// Build the week <select> options: a few weeks back through several ahead, each
// labelled "Nth week of <Month> (date range)". Value is the week's Sunday.
function _pmFundWeekOptions(selected) {
    const pad = n => String(n).padStart(2, '0');
    const fmt = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const sun = new Date();
    sun.setHours(0, 0, 0, 0);
    sun.setDate(sun.getDate() - sun.getDay());   // this week's Sunday
    const opts = [];
    for (let i = -4; i <= 20; i++) {
        const d = new Date(sun); d.setDate(d.getDate() + i * 7);
        const ws = fmt(d);
        const label = _pmWeekOfMonthLabel(ws) + ' (' + _pmWeekRangeLabel(ws) + ')';
        opts.push(`<option value="${ws}"${ws === selected ? ' selected' : ''}>${_esc(label)}</option>`);
    }
    return opts.join('');
}

window.pmOpenFundRequestModal = function() {
    if (!_pmActiveProject) { alert('Select a project first.'); return; }
    // Default to this week's Sunday.
    const now = new Date(); now.setHours(0, 0, 0, 0); now.setDate(now.getDate() - now.getDay());
    const pad = n => String(n).padStart(2, '0');
    const thisWeek = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    document.getElementById('pmFundWeek').innerHTML = _pmFundWeekOptions(thisWeek);
    document.getElementById('pmFundAmount').value = '';
    document.getElementById('pmFundNotes').value  = '';
    ['err-pmFundWeek', 'err-pmFundAmount'].forEach(_pmClearErr);
    document.getElementById('pmFundRequestModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

window.pmSaveFundRequest = async function() {
    const weekStart = document.getElementById('pmFundWeek').value;
    const amount    = parseFloat(document.getElementById('pmFundAmount').value) || 0;
    const notes     = document.getElementById('pmFundNotes').value.trim();
    let valid = true;
    if (!weekStart) { _pmShowErr('err-pmFundWeek', 'Pick a week.'); valid = false; }
    if (amount <= 0) { _pmShowErr('err-pmFundAmount', 'Enter an amount.'); valid = false; }
    if (!valid) return;
    // One entry per week — if the week already exists, update its amount/notes.
    const existing = _pmFundRequests.find(r => r.weekStart === weekStart);
    try {
        const col = db.collection('constructionProjects').doc(_pmActiveProject.id).collection('revolvingFundRequests');
        if (existing) {
            await col.doc(existing.id).set({ amount, notes, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
        } else {
            await col.add({ weekStart, amount, notes, received: false, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
        }
        pmCloseModal('pmFundRequestModal');
        _pmLoadRevolving();
    } catch(e) { alert('Error: ' + e.message); }
};

window.pmToggleFundReceived = async function(id) {
    const item = _pmFundRequests.find(r => r.id === id);
    if (!item) return;
    const next = !item.received;
    try {
        await db.collection('constructionProjects').doc(_pmActiveProject.id)
          .collection('revolvingFundRequests').doc(id)
          .set({ received: next, receivedAt: next ? firebase.firestore.FieldValue.serverTimestamp() : null }, { merge: true });
        _pmLoadRevolving();
    } catch(e) { alert('Error: ' + e.message); }
};

window.pmDeleteFundRequest = async function(id) {
    if (!confirm('Delete this weekly fund entry?')) return;
    try {
        await db.collection('constructionProjects').doc(_pmActiveProject.id)
          .collection('revolvingFundRequests').doc(id).delete();
        _pmLoadRevolving();
    } catch(e) { alert('Delete failed: ' + e.message); }
};

// ══════════════════════════════════════════════════════════
// 4. PAYMENT
// ══════════════════════════════════════════════════════════

async function _pmLoadPayments() {
    const tbody = document.getElementById('pm-pay-tbody');
    if (!tbody) return;
    // Billing Request (0116): owner accounts only. js/pm-billing-docs.js checks the role again.
    const brBtn = document.getElementById('pm-pay-billing-request');
    if (brBtn) brBtn.style.display = window.currentUserRole === 'owner' ? '' : 'none';
    if (!_pmActiveProject) {
        tbody.innerHTML = '<tr><td colspan="4" class="pm-empty-row">Select a client project above.</td></tr>';
        _pmPayUpdateKPIs([]);
        return;
    }
    tbody.innerHTML = '<tr><td colspan="4" class="pm-empty-row" style="color:#9ca3af;">Loading…</td></tr>';
    try {
        const snap = await db.collection('paymentRequests')
            .where('constructionProjectId', '==', _pmActiveProject.id)
            .orderBy('weekEndingDate','desc')
            .get();
        _pmPayRequests = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        _pmPayRenderTable(_pmPayRequests);
        _pmPayUpdateKPIs(_pmPayRequests);
    } catch(e) {
        tbody.innerHTML = `<tr><td colspan="4" class="pm-empty-row">Error: ${_esc(e.message)}</td></tr>`;
    }
}

// Total cash receipt: the shared paid rule (PMShare.paid), the figure the Overview shows.
// The Friday payment request and its Outstanding / Next due / Strict figures were
// removed on 18 Nov 2026 (owner): payments are recorded, never requested weekly.
function _pmPayUpdateKPIs(reqs) {
    _pmSet('pm-pay-total-paid', _fmt(_pmOvPaid(reqs)));
}

function _pmPayRenderTable(reqs) {
    const tbody = document.getElementById('pm-pay-tbody');
    if (!tbody) return;
    if (!reqs.length) {
        tbody.innerHTML = '<tr><td colspan="4" class="pm-empty-row">No payments yet.</td></tr>';
        return;
    }
    const statusBadge = {
        paid:     '<span class="pm-badge pm-badge-paid">Paid</span>',
        verified: '<span class="pm-badge pm-badge-paid">Paid</span>',
        partial:  '<span class="pm-badge pm-badge-partial">Partial</span>',
        unpaid:   '<span class="pm-badge pm-badge-unpaid">Unpaid</span>',
        submitted:'<span class="pm-badge pm-badge-partial">Pending review</span>',
        rejected: '<span class="pm-badge pm-badge-unpaid">Rejected</span>',
    };
    // Acknowledgement Receipt (0116): owner accounts only, on payments the client has paid.
    const docs = window.currentUserRole === 'owner' ? window.PMBillingDocs : null;
    tbody.innerHTML = reqs.map(r => {
        // Paid through the website (self_payment) or paid offline and recorded
        // here by the office (manual_payment).
        const paidNote = [r.source === 'self_payment' ? 'Self payment' : (r.source === 'manual_payment' ? 'Recorded by admin' : ''),
                          _pmPayMethodLabel(r.paymentMethod)].filter(Boolean).join(' · ');
        const dateStr = r.weekEndingDate ? new Date(r.weekEndingDate+'T00:00:00').toLocaleDateString('en-PH',{month:'short',day:'numeric',year:'numeric'}) : '—';
        const total   = _fmt(r.totalAmount || ((r.amount||0)+(r.carryover||0)));
        const badge   = statusBadge[r.status] || `<span class="pm-badge pm-badge-unpaid">${_esc(r.status||'—')}</span>`;
        const receipt = docs && docs.isPaidRow(r)
            ? `<button class="pm-tbl-btn pm-tbl-btn-edit" data-pm-action="ack-receipt"><i data-lucide="file-check-2" style="width:12px;height:12px;"></i> Acknowledgement Receipt</button>`
            : '';
        return `<tr data-pm-id="${_esc(r.id)}">
            <td><strong>${_esc(dateStr)}</strong>${paidNote ? '<div style="font-size:11px;color:#6b7280;">' + _esc(paidNote) + '</div>' : ''}</td>
            <td><strong>${total}</strong></td>
            <td>${badge}</td>
            <td><div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="pm-tbl-btn pm-tbl-btn-edit" data-pm-action="review"><i data-lucide="receipt" style="width:12px;height:12px;"></i> ${r.status === 'submitted' ? 'Review' : 'View'}</button>
              ${receipt}
            </div></td>
        </tr>`;
    }).join('');
    if (!tbody._handlerAttached) {
        tbody._handlerAttached = true;
        tbody.addEventListener('click', ev => {
            const btn = ev.target.closest('[data-pm-action]');
            if (!btn) return;
            const tr  = btn.closest('[data-pm-id]');
            if (!tr) return;
            const r   = _pmPayRequests.find(x => x.id === tr.getAttribute('data-pm-id'));
            if (r) _pmPayAction(btn.getAttribute('data-pm-action'), r);
        });
    }
    if (window.lucide) lucide.createIcons();
}

// What a Payment row's buttons do.
function _pmPayAction(action, r) {
    if (action === 'review') pmReviewSelfPay(r);
    if (action === 'ack-receipt' && _pmActiveProject && window.PMBillingDocs) {
        window.PMBillingDocs.openReceipt(_pmActiveProject.id, r.id);
    }
}

// Billing Request (0116): a percentage of the Project Budget, every payment
// received and Total Received. Owner accounts only; a printout, never saved.
window.pmOpenBillingRequest = function() {
    if (window.currentUserRole !== 'owner' || !_pmActiveProject || !window.PMBillingDocs) return;
    window.PMBillingDocs.openBillingRequest(_pmActiveProject.id);
};

// ── Payment photos (0116) ──────────────────────────────────────────────────
// A photo of the client's payment (deposit slip, transfer screenshot), filed in
// the private bucket under paymentReceipts/<account>/<yyyy-mm>/<uuid>.jpg, which
// every office account (owner / staff) can open, as it can the payment rows. The row keeps the public-format
// URL in proofUrl; supabase-config.js §11b signs it when the page shows it.
let _pmAddPayPhotoFile = null;

async function _pmUploadPaymentPhoto(file) {
    const R = window.DacsReceipts;
    const blob = await R.compressToBlob(file);
    const path = R.receiptPath('payment', window.currentDataUserId);
    const store = window.sbClient.storage.from('uploads');
    const { error } = await store.upload(path, blob, { upsert: false, contentType: 'image/jpeg' });
    if (error) throw new Error('Couldn\'t upload the photo: ' + (error.message || error));
    return store.getPublicUrl(path).data.publicUrl;
}

window.pmAddPayPhotoChanged = function(input) {
    const file = (input && input.files && input.files[0]) || null;
    _pmAddPayPhotoFile = file;
    _pmClearErr('err-pmAddPayPhoto');
    const prev = document.getElementById('pmAddPayPhotoPreview');
    if (prev) {
        if (prev._url && window.URL && URL.revokeObjectURL) URL.revokeObjectURL(prev._url);
        prev._url = file && window.URL && URL.createObjectURL ? URL.createObjectURL(file) : '';
        prev.src = prev._url || '';
        prev.style.display = file ? '' : 'none';
    }
    const clear = document.getElementById('pmAddPayPhotoClear');
    if (clear) clear.style.display = file ? '' : 'none';
};

window.pmAddPayPhotoClear = function() {
    const input = document.getElementById('pmAddPayPhoto');
    if (input) input.value = '';
    pmAddPayPhotoChanged(null);
};

// 0141 (owner, 19 Dec 2026): how the client paid, saved on the payment and printed
// by its Acknowledgement Receipt. The tags are the server's fixed Paid via list; the
// column refuses anything else.
const PM_PAY_METHODS = [['bdo', 'BDO'], ['gcash', 'GCash'], ['cash', 'Cash'], ['cheque', 'Cheque']];
function _pmPayMethodLabel(tag) {
    const m = PM_PAY_METHODS.find(x => x[0] === tag);
    return m ? m[1] : '';
}
function _pmAddPayPickedMethod() {
    const m = PM_PAY_METHODS.find(([k]) => { const e = document.getElementById('pmAddPayMethod-' + k); return !!(e && e.checked); });
    return m ? m[0] : '';
}

// ── Record a client payment made directly (BDO, GCash, cash, cheque) ───────
// It lands as a verified, client-paid row (source 'manual_payment'), with an
// optional photo. Nothing is issued to the client and nothing waits.
window.pmOpenAddPaymentModal = function() {
    if (!_pmActiveProject) { alert('Select a project first.'); return; }
    document.getElementById('pmAddPayDate').value   = _pmToday();   // local date, not UTC
    document.getElementById('pmAddPayAmount').value = '';
    document.getElementById('pmAddPayRef').value    = '';
    document.getElementById('pmAddPayNotes').value  = '';
    PM_PAY_METHODS.forEach(([k]) => { const e = document.getElementById('pmAddPayMethod-' + k); if (e) e.checked = false; });
    pmAddPayPhotoClear();
    ['err-pmAddPayDate','err-pmAddPayAmount','err-pmAddPayMethod','err-pmAddPayPhoto'].forEach(_pmClearErr);
    document.getElementById('pmAddPaymentModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

window.pmSaveManualPayment = async function() {
    const weekEndingDate = document.getElementById('pmAddPayDate').value;
    const amount = parseFloat(document.getElementById('pmAddPayAmount').value) || 0;
    const ref    = document.getElementById('pmAddPayRef').value.trim();
    const notes  = document.getElementById('pmAddPayNotes').value.trim();
    const paymentMethod = _pmAddPayPickedMethod();
    let valid = true;
    if (!weekEndingDate) { _pmShowErr('err-pmAddPayDate','Select the payment date.'); valid = false; }
    if (amount <= 0)     { _pmShowErr('err-pmAddPayAmount','Enter the amount received.'); valid = false; }
    if (!paymentMethod)  { _pmShowErr('err-pmAddPayMethod','Choose how the client paid.'); valid = false; }
    else _pmClearErr('err-pmAddPayMethod');
    if (!valid) return;

    const btn = document.querySelector('#pmAddPaymentModal .pm-btn-primary');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
        // The photo first: if it cannot be stored, nothing is saved.
        let proofUrl = null;
        if (_pmAddPayPhotoFile) {
            try { proofUrl = await _pmUploadPaymentPhoto(_pmAddPayPhotoFile); }
            catch (e) { _pmShowErr('err-pmAddPayPhoto', e.message); return; }
        }
        const data = {
            kind:        'construction',
            source:      'manual_payment',
            status:      'verified',            // already paid — no review needed
            weekEndingDate,
            billingPeriod: 'Week of ' + weekEndingDate,
            amount, totalAmount: amount, amountPaid: amount, paidAmount: amount,
            carryover: 0,
            referenceNumber: ref,
            paymentMethod,
            notes,
            clientEmail: _pmActiveProject.clientEmail || '',
            clientName:  _pmActiveProject.clientName  || '',
            projectName: _pmActiveProject.projectName || '',
            constructionProjectId: _pmActiveProject.id,
            verifiedBy: (auth.currentUser && auth.currentUser.email) || 'admin',
            verifiedAt: firebase.firestore.FieldValue.serverTimestamp(),
            createdAt:  firebase.firestore.FieldValue.serverTimestamp(),
            updatedAt:  firebase.firestore.FieldValue.serverTimestamp(),
        };
        if (proofUrl) data.proofUrl = proofUrl;
        await db.collection('paymentRequests').add(data);
        pmAddPayPhotoClear();
        pmCloseModal('pmAddPaymentModal');
        _pmLoadPayments();
    } catch(e) {
        alert('Save failed: ' + e.message);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="check" style="width:14px;height:14px;"></i> Add Payment';
        if (window.lucide) lucide.createIcons();
    }
};

// ── Client self-payment review (receipt verify) ───────────────────────────
let _pmReviewReq = null;

window.pmReviewSelfPay = function(r) {
    _pmReviewReq = r;
    const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    setTxt('pmSelfPayClient', r.clientName || r.clientEmail || '—');
    setTxt('pmSelfPayAmount', _fmt(r.paidAmount || r.amount || r.totalAmount || 0));
    setTxt('pmSelfPayRef',    r.referenceNumber || '—');
    setTxt('pmSelfPayPeriod', r.billingPeriod || '—');
    const dt = r.submittedAt?.toDate?.() || (r.weekEndingDate ? new Date(r.weekEndingDate + 'T00:00:00') : null);
    setTxt('pmSelfPayDate', dt ? dt.toLocaleDateString('en-PH', { month:'short', day:'numeric', year:'numeric' }) : '—');

    // The office's photo (0116, proofUrl) first, else the one the client sent with a website payment.
    _pmPayShowPhoto(r.proofUrl || r.proofBase64 || '');
    _pmPaySetPhotoRow(r);

    const pending = r.status === 'submitted';
    const actions = document.getElementById('pmSelfPayActions');
    if (actions) actions.style.display = pending ? 'flex' : 'none';
    const note = document.getElementById('pmSelfPayStatusNote');
    if (note) {
        if (pending) { note.style.display = 'none'; }
        else {
            note.style.display = 'block';
            note.textContent = r.status === 'verified'
                ? '✓ Approved — recorded as paid.'
                : (r.status === 'rejected'
                    ? ('✕ Rejected' + (r.rejectedReason ? ': ' + r.rejectedReason : ''))
                    : '');
            note.style.color = r.status === 'verified' ? '#15803d' : '#dc2626';
        }
    }
    const rw = document.getElementById('pmSelfPayRejectWrap'); if (rw) rw.style.display = 'none';
    const rt = document.getElementById('pmSelfPayRejectReason'); if (rt) rt.value = '';

    document.getElementById('pmSelfPayReviewModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

function _pmPayShowPhoto(src) {
    const img = document.getElementById('pmSelfPayImg');
    if (img) { img.src = src || ''; img.style.display = src ? 'block' : 'none'; }
    const noImg = document.getElementById('pmSelfPayNoImg');
    if (noImg) noImg.style.display = src ? 'none' : 'block';
}

// Add / Replace photo (0116): payments recorded by hand only. A website payment
// keeps the photo the client sent. A photo can be replaced, never removed.
function _pmPaySetPhotoRow(r) {
    const manual = !!r && r.source === 'manual_payment';
    const row = document.getElementById('pmPayPhotoRow');
    if (row) row.style.display = manual ? '' : 'none';
    const btn = document.getElementById('pmPayPhotoBtn');
    if (btn) { btn.disabled = false; btn.textContent = r && r.proofUrl ? 'Replace photo' : 'Add photo'; }
    _pmClearErr('pmPayPhotoErr');
}

window.pmPickPaymentPhoto = function() {
    const input = document.getElementById('pmPayPhotoInput');
    if (input) input.click();
};

// Changes only the photo (proofUrl) and updatedAt of that payment.
window.pmSavePaymentPhoto = async function(input) {
    const r = _pmReviewReq;
    const file = (input && input.files && input.files[0]) || null;
    if (input) input.value = '';
    if (!r || r.source !== 'manual_payment' || !file) return;
    const btn = document.getElementById('pmPayPhotoBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    _pmClearErr('pmPayPhotoErr');
    try {
        const proofUrl = await _pmUploadPaymentPhoto(file);
        await db.collection('paymentRequests').doc(r.id).update({
            proofUrl, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
        r.proofUrl = proofUrl;
        _pmPayShowPhoto(proofUrl);
        _pmLoadPayments();
    } catch (e) {
        _pmShowErr('pmPayPhotoErr', e.message);
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = r.proofUrl ? 'Replace photo' : 'Add photo'; }
    }
};

window.pmApproveSelfPay = async function() {
    if (!_pmReviewReq) return;
    const r = _pmReviewReq;
    const btn = document.getElementById('pmSelfPayApproveBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Approving…'; }
    try {
        const amt = r.paidAmount || r.amount || r.totalAmount || 0;
        await db.collection('paymentRequests').doc(r.id).update({
            status:      'verified',
            amountPaid:  amt,
            totalAmount: r.totalAmount || amt,
            verifiedAt:  firebase.firestore.FieldValue.serverTimestamp(),
            verifiedBy:  (firebase.auth().currentUser && firebase.auth().currentUser.email) || '',
            updatedAt:   firebase.firestore.FieldValue.serverTimestamp()
        });
        _pmNotifyClientSelfPay(r, true, '');
        pmCloseModal('pmSelfPayReviewModal');
        _pmLoadPayments();
    } catch(e) { alert('Approve failed: ' + e.message); }
    finally { if (btn) { btn.disabled = false; btn.textContent = 'Approve & Mark Paid'; } }
};

window.pmShowRejectSelfPay = function() {
    const w = document.getElementById('pmSelfPayRejectWrap');
    if (w) w.style.display = 'block';
    document.getElementById('pmSelfPayRejectReason')?.focus();
};

window.pmRejectSelfPay = async function() {
    if (!_pmReviewReq) return;
    const r = _pmReviewReq;
    const reason = (document.getElementById('pmSelfPayRejectReason')?.value || '').trim();
    if (!reason) { alert('Please enter a reason for rejection.'); return; }
    const btn = document.getElementById('pmSelfPayRejectConfirmBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Rejecting…'; }
    try {
        await db.collection('paymentRequests').doc(r.id).update({
            status:         'rejected',
            rejectedReason: reason,
            rejectedAt:     firebase.firestore.FieldValue.serverTimestamp(),
            updatedAt:      firebase.firestore.FieldValue.serverTimestamp()
        });
        _pmNotifyClientSelfPay(r, false, reason);
        pmCloseModal('pmSelfPayReviewModal');
        _pmLoadPayments();
    } catch(e) { alert('Reject failed: ' + e.message); }
    finally { if (btn) { btn.disabled = false; btn.textContent = 'Confirm Reject'; } }
};

async function _pmNotifyClientSelfPay(r, approved, reason) {
    try {
        if (!r.clientUid) return;
        const amt = (r.paidAmount || r.amount || 0).toLocaleString('en-PH');
        await db.collection('notifications').doc(r.clientUid).collection('items').add({
            type:      approved ? 'payment_verified' : 'payment_rejected',
            message:   approved
                ? `Your payment${r.billingPeriod ? ' for "' + r.billingPeriod + '"' : ''} of ₱${amt} has been verified.`
                : `Your payment${r.billingPeriod ? ' for "' + r.billingPeriod + '"' : ''} was rejected${reason ? ': ' + reason : ''}.`,
            isRead:    false,
            relatedId: r.id || '',
            createdAt: firebase.firestore.Timestamp.fromDate(new Date())
        });
    } catch(e) { console.warn('PM: client notify failed', e); }
}

// ══════════════════════════════════════════════════════════
// Utilities
// ══════════════════════════════════════════════════════════
// 0147 "Inputted By": who entered the record (stamped by the database), first line of the
// pop-up's body, or under the heading of a two-column pop-up. null (a New form) removes it.
function _pmInputtedBy(titleId, doc) {
    const t = document.getElementById(titleId);
    const wide = t && t.closest('.apx-hd');
    if (wide) { if (window.InputtedBy) InputtedBy.mark(wide.querySelector('.apx-hd-sub'), doc || null); return; }
    const head = t && t.closest('.pm-modal-header');
    const body = head && head.nextElementSibling;
    if (body && window.InputtedBy) InputtedBy.mark(body, doc || null, 'prepend');
}

window.pmCloseModal = function(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
};

function _pmSet(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
}
function _pmShowErr(id, msg) {
    const el = document.getElementById(id);
    if (el) { el.textContent = msg; el.classList.add('visible'); el.style.display = 'block'; }
}
function _pmClearErr(id) {
    const el = document.getElementById(id);
    if (el) { el.textContent = ''; el.classList.remove('visible'); el.style.display = 'none'; }
}
function _esc(str) {
    return String(str||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function _fmt(val) {
    if (val == null || val === '') return '—';
    return '₱' + Number(val).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
}
function _nextFriday() {
    const d = new Date();
    const day = d.getDay(); // 0=Sun,5=Fri
    const diff = (5 - day + 7) % 7 || 7;
    d.setDate(d.getDate() + diff);
    return _pmDateStr(d);   // local parts — toISOString could land on Thursday (UTC lag)
}

// ══════════════════════════════════════════════════════════
// LABOR CONTRACTS (PAKYAW / IN-HOUSE CAPPED PAY) — Project Management
// Project-scoped capped agreements in constructionProjects/{id}/laborContracts.
// Drawdown = saved Daily Expenses "Labor" lines (weeklyBills.entries, type 'labor')
// tagged with the contract id. Collapsible panel inside the Daily Expenses tab.
// Admin-only. Mirrors the Project-Control feature against the PM data model.
// ══════════════════════════════════════════════════════════
let _pmLaborContracts = [];

function _pmLcCol() {
    return db.collection('constructionProjects').doc(_pmActiveProject.id).collection('laborContracts');
}
// Labor Contracts now live in their OWN tab (the management home). Opening the tab
// reloads the project's weekly bills first, so "paid-to-date" (summed from the daily
// Labor lines tagged to each contract) is always current. The Daily Expenses tab keeps
// only the "Is this part of a job?" dropdown, populated from the same _pmLaborContracts.
async function _pmLoadLaborTab() {
    if (!_pmActiveProject) { _pmLaborContracts = []; _pmWeekBills = []; _pmRenderContracts(); return; }
    try {
        const snap = await db.collection('constructionProjects')
            .doc(_pmActiveProject.id)
            .collection('weeklyBills')
            .orderBy('weekEndingDate', 'desc')
            .get();
        _pmWeekBills = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) { console.warn('PM labor tab bills:', e.message); }
    await _pmLoadLaborContracts();
}
async function _pmLoadLaborContracts() {
    if (!_pmActiveProject) { _pmLaborContracts = []; _pmRenderContracts(); return; }
    try {
        const snap = await _pmLcCol().get();
        _pmLaborContracts = snap.docs.map(d => ({ id: d.id, ...d.data() }))
            .filter(c => c.category !== 'outsource')   // shared table; labor tab excludes outsource
            .sort((a, b) => (a.workerName || '').localeCompare(b.workerName || '')
                         || (a.scope || '').localeCompare(b.scope || ''));
    } catch (e) { console.warn('PM labor contracts load:', e.message); _pmLaborContracts = []; }
    _pmRenderContracts();
    _pmPopulateContractPicker();
    _pmWeekRenderEntries();      // costs on a job can now name it
    // Not awaited: the contract-derived half of the material categories is
    // ready now, and the custom list repaints the picker when it lands.
    _pmLoadMatCategories();
    if (typeof _pmRenderContractsTab === 'function') _pmRenderContractsTab();   // refresh merged Contracts tab
}

// Paid-to-date = every saved Daily Expenses labor line tagged to this contract.
function _pmContractPaid(contractId) {
    if (!contractId) return 0;
    let sum = 0;
    (_pmWeekBills || []).forEach(b => {
        (Array.isArray(b.entries) ? b.entries : []).forEach(e => {
            if (e.type === 'labor' && e.contractId === contractId) sum += (Number(e.amount) || 0);
        });
    });
    return sum;
}
// How MANY daily entries were tagged to this contract. The Contracts tab's job
// cards lead with "3 payments · …" the way Project Control's do, and a count is
// not derivable from _pmContractPaid's total (three ₱0 entries and none both
// sum to 0). `entryType` is 'labor' for a labor contract, 'both' for Out Source
// — the same discriminator _pmContractPaid / _pmOcPaid use.
function _pmContractPayCount(contractId, entryType) {
    if (!contractId) return 0;
    let n = 0;
    (_pmWeekBills || []).forEach(b => {
        (Array.isArray(b.entries) ? b.entries : []).forEach(e => {
            if (e.type === entryType && e.contractId === contractId) n++;
        });
    });
    return n;
}
function _pmContractStats(c) {
    const paid = _pmContractPaid(c.id);
    // DAILY (migration 0063): no ceiling exists, so there is nothing to be
    // remaining OF and nothing to be a percentage OF. Reporting 0 here would be
    // a claim ("nothing left to pay"), not an absence — so `remaining` and
    // `pct` are 0 only as inert placeholders and `daily` tells every reader to
    // ignore them. Status stays Ongoing: a daily hire is never "Completed" by
    // arithmetic, only by the owner closing it.
    if (_pmIsDaily(c)) return { agreed: 0, paid, remaining: 0, pct: 0, status: 'Ongoing', daily: true };
    const agreed = Number(c.agreedAmount) || 0;
    const remaining = agreed - paid;
    const pct = agreed > 0 ? (paid / agreed) * 100 : 0;
    let status = 'Ongoing';
    if (agreed > 0 && paid >= agreed) status = paid > agreed ? 'Over' : 'Completed';
    return { agreed, paid, remaining, pct, status, daily: false };
}

// ── Labor add-row picker ───────────────────────────────────
// ── Labor contract picker: TICK BOXES, not one dropdown ───────────────
// One day's labor payment often covers several of a worker's capped jobs at
// once, so this is a multi-select exactly like Project Control's payroll picker
// (lcPopulatePayrollPicker in expenses-module.js). Nothing is ticked = regular
// labor, drawing down no contract at all.
//
// `keep` re-ticks what the user had chosen: the picker is rebuilt whenever the
// contract list refreshes, which can happen mid-entry, and a silent un-tick
// would send the payment to the wrong place.
function _pmPopulateContractPicker() {
    const list = document.getElementById('pm-week-contract-list');
    if (list) {
        const keep = new Set(_pmCheckedContractIds());
        list.innerHTML = _pmLaborContracts.length
            ? _pmLaborContracts.map(c => {
                const st = _pmContractStats(c);
                const on = keep.has(c.id);
                // A DAILY job has no cap, so it can state what it has been paid
                // but never what is "left". `data-daily` is what the tick
                // handler reads to enforce the tags-alone rule below.
                return '<label class="pmw-cpick-item' + (on ? ' is-checked' : '') + (st.daily ? ' is-daily' : '') + '">'
                    + '<input type="checkbox" name="pmWeekContractPick" value="' + _esc(c.id) + '"'
                    + ' data-daily="' + (st.daily ? '1' : '0') + '"'
                    + (on ? ' checked' : '') + ' onchange="pmWeekContractCheckChanged(this)">'
                    + '<span class="pmw-cpick-lbl">' + _esc(c.workerName || 'Worker')
                    + ' · ' + _esc(c.scope || 'job') + '</span>'
                    + (st.daily
                        ? '<span class="pmw-cpick-rem is-daily">' + _fmt(st.paid) + ' paid so far</span>'
                        : '<span class="pmw-cpick-rem' + (st.remaining <= 0 ? ' is-settled' : '') + '">'
                          + _fmt(st.remaining) + ' left</span>')
                    + '</label>';
            }).join('')
            : '<div class="pmw-cpick-empty">No contract jobs yet. You can add one in the Contracts tab.</div>';
        // The list was just rebuilt, so every disabled state went with it.
        _pmApplyDailyPickLock();
    }
    const dl = document.getElementById('pmLcWorkerNames');
    if (dl) dl.innerHTML = [...new Set(_pmLaborContracts.map(c => (c.workerName || '').trim()).filter(Boolean))]
        .map(n => '<option value="' + _esc(n) + '">').join('');
}

function _pmCheckedContractIds() {
    return Array.from(document.querySelectorAll('input[name="pmWeekContractPick"]:checked')).map(cb => cb.value);
}

function _pmResetContractPicks() {
    document.querySelectorAll('input[name="pmWeekContractPick"]').forEach(cb => {
        cb.checked = false;
        const item = cb.closest('.pmw-cpick-item'); if (item) item.classList.remove('is-checked');
    });
    _pmApplyDailyPickLock();
    if (typeof pmWeekContractHint === 'function') pmWeekContractHint();
}

function _pmSetContractPicks(ids) {
    const want = new Set((ids || []).filter(Boolean));
    document.querySelectorAll('input[name="pmWeekContractPick"]').forEach(cb => {
        cb.checked = want.has(cb.value);
        const item = cb.closest('.pmw-cpick-item'); if (item) item.classList.toggle('is-checked', cb.checked);
    });
    _pmApplyDailyPickLock();
    if (typeof pmWeekContractHint === 'function') pmWeekContractHint();
}

// Thousand separators as the user types, so ₱22222 reads as ₱22,222 in the
// field rather than only in the saved list. The PM twin of fmtBudgetInput
// (expenses-module.js), but INTEGER-ONLY on purpose: every reader of this field
// parses it with parseInt(...replace(/[^0-9]/g,'')), so a typed "1234.50" would
// have silently saved as 123450. Dropping the decimal point here makes the
// field show exactly what will be stored instead of hiding the mismatch.
// `inputmode="numeric"` on the input already advertises whole pesos.
function _pmFmtAmountInput(el) {
    if (!el) return;
    const pos = el.selectionStart;
    const raw = String(el.value).replace(/[^0-9]/g, '');
    const fmt = raw.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    if (fmt === el.value) return;                  // nothing moved — leave the caret alone
    const diff = fmt.length - el.value.length;
    el.value = fmt;
    // Keep the caret where the user was typing; without this it jumps to the end
    // every time a comma is inserted, which makes mid-number edits unusable.
    try { el.setSelectionRange(pos + diff, pos + diff); } catch (_) {}
}
window.pmWeekAmountChanged = function() {
    _pmFmtAmountInput(document.getElementById('pm-week-amount'));
    if (_pmWeekTypedAmount()) _pmWeekAmountError(false);
    _pmWeekSyncAddBtn();
    _pmUpdateContractSplitPreview();
};

// A DAILY job is TAGGED ALONE (owner's call, 2026-09-05). The pro-rata splitter
// weights each job by what it still owes, and an uncapped job owes an undefined
// amount — mixing the two would hand it either nothing or the whole remainder
// depending on tick order. Rather than invent a weight, the pairing is blocked:
// ticking a daily job unticks and disables every other, and ticking any capped
// job disables the daily ones. Untick to get the rest back.
function _pmApplyDailyPickLock() {
    const boxes = Array.from(document.querySelectorAll('input[name="pmWeekContractPick"]'));
    const isDaily = cb => cb.dataset.daily === '1';
    const dailyOn  = boxes.some(cb => cb.checked && isDaily(cb));
    const cappedOn = boxes.some(cb => cb.checked && !isDaily(cb));
    boxes.forEach(cb => {
        const block = cb.checked ? false : (dailyOn || (cappedOn && isDaily(cb)));
        cb.disabled = block;
        const item = cb.closest('.pmw-cpick-item');
        if (item) item.classList.toggle('is-locked', block);
    });
}

window.pmWeekContractCheckChanged = function(cb) {
    const item = cb.closest('.pmw-cpick-item');
    if (item) item.classList.toggle('is-checked', cb.checked);
    // Ticking a daily job clears every other pick outright — disabling alone
    // would leave already-ticked capped jobs silently in the split.
    if (cb.checked && cb.dataset.daily === '1') {
        document.querySelectorAll('input[name="pmWeekContractPick"]').forEach(o => {
            if (o === cb || !o.checked) return;
            o.checked = false;
            const oi = o.closest('.pmw-cpick-item'); if (oi) oi.classList.remove('is-checked');
        });
    }
    _pmApplyDailyPickLock();
    pmWeekContractHint();
};

// Split ONE payment across the ticked jobs, pro-rata by what is still owed on
// each: ₱13,000 against ₱130,000 of remaining work gives every job its 10%.
// Jobs already settled carry no weight, so an all-settled pick falls back to an
// even split rather than silently dropping the payment. The last leg absorbs
// the rounding, so the legs always re-add to the exact amount entered.
// Ported from lcAllocateAcrossContracts (expenses-module.js) — the two must
// agree, or the same payment would land differently in the two modules.
function _pmAllocateAcrossContracts(ids, total) {
    const picked = (ids || []).map(id => _pmLaborContracts.find(c => c.id === id)).filter(Boolean);
    if (!picked.length || !(total > 0)) return [];
    const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
    // A DAILY job is tagged alone (see _pmApplyDailyPickLock). The picker
    // enforces that, but a programmatic pick could still slip one in — and
    // weighting an uncapped job by "what it still owes" is meaningless, so it
    // would silently take 0 or the whole remainder by tick order. Belt and
    // braces: the daily job takes the payment whole, and nothing is split.
    const dailyPick = picked.find(c => _pmIsDaily(c));
    if (dailyPick) return [{ contract: dailyPick, contractId: dailyPick.id, amount: r2(total) }];
    const weights = picked.map(c => Math.max(0, _pmContractStats(c).remaining));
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

// What each ticked job will be charged, shown BEFORE the line is added — a
// wrong tick is caught here rather than after it has become entries.
function _pmUpdateContractSplitPreview() {
    const box = document.getElementById('pm-week-contract-split');
    if (!box) return;
    const ids = _pmCheckedContractIds();
    const amtEl = document.getElementById('pm-week-amount');
    const total = amtEl ? (parseInt(String(amtEl.value).replace(/[^0-9]/g, ''), 10) || 0) : 0;
    const alloc = ids.length > 1 ? _pmAllocateAcrossContracts(ids, total) : [];
    if (!alloc.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
    box.style.display = '';
    box.innerHTML = '<div class="pmw-split-head">How ' + _fmt(total) + ' is split</div>'
        + alloc.map(a => '<div class="pmw-split-row"><span>' + _esc(a.contract.scope || a.contract.workerName || 'Job')
            + '</span><span class="pmw-split-amt num">' + _fmt(a.amount) + '</span></div>').join('')
        + '<div class="pmw-split-tot"><span>Total</span><span class="num">' + _fmt(total) + '</span></div>';
}

window.pmWeekContractHint = function() {
    const hint = document.getElementById('pm-week-contract-remaining');
    if (!hint) return;
    const picked = _pmCheckedContractIds().map(id => _pmLaborContracts.find(x => x.id === id)).filter(Boolean);
    if (!picked.length) {
        hint.style.display = 'none'; hint.innerHTML = '';
        _pmUpdateContractSplitPreview();
        return;
    }
    hint.style.display = '';
    if (picked.length === 1) {
        const st = _pmContractStats(picked[0]);
        // DAILY (0063): no agreed price, so nothing is "left" of it.
        hint.innerHTML = st.daily
            ? '<strong>' + _fmt(st.paid) + ' paid so far</strong>, paid by the day'
            : st.remaining < 0
            ? '<strong class="pm-lc-neg">' + _fmt(Math.abs(st.remaining)) + ' over</strong> the ' + _fmt(st.agreed) + ' agreed'
            : '<strong>' + _fmt(st.remaining) + ' left</strong> of ' + _fmt(st.agreed) + ' agreed';
    } else {
        const rem = picked.reduce((s, c) => s + _pmContractStats(c).remaining, 0);
        hint.innerHTML = 'Split over <strong>' + picked.length + ' jobs</strong>, <strong'
            + (rem < 0 ? ' class="pm-lc-neg"' : '') + '>' + _fmt(rem) + '</strong> left in all';
    }
    _pmUpdateContractSplitPreview();
};

// ── Materials category picker ──────────────────────────────
//
// Two sources, both belonging to Project Management:
//
//   1. This project's LABOR contracts, as "scope (worker)" -- a material is
//      tagged with the JOB it was bought for. Out Source contracts are
//      already excluded from _pmLaborContracts.
//   2. `pmCategories` (migration 0060) -- PM's OWN hand-managed list.
//
// Source 2 was briefly Project Control's `categories` table. That was wrong:
// the two modules are parallel systems with separate id spaces and separate
// audiences, and PC's list carries PC's habits -- payment methods, one-off
// items, worker names, logistics lines. Serving it here put another module's
// vocabulary in front of a PM admin, and made one team's cleanup break the
// other team's dropdown. Do not re-point this at `categories`.
//
// The category is stored on the entry as the LABEL, not a row id. An id would
// go stale the moment a contract is renamed or a category deleted, and the
// string is what the eye reads on a saved bill.
let _pmMatCategories = [];   // [{ id, name }] from pmCategories, name-sorted

// Sentinel value for the "+ Add new category…" row. Not a legal category
// name (a real one is trimmed and non-empty), so it can never collide.
const _PM_MATCAT_NEW = '__pm_new_cat__';

// The last REAL value the picker held. Picking the sentinel reverts to this,
// so cancelling the prompt leaves the field exactly as it was.
let _pmMatCatLastValue = '';

async function _pmLoadMatCategories() {
    const uid = (firebase.auth().currentUser || {}).uid;
    if (!uid) { _pmMatCategories = []; return; }
    try {
        const snap = await db.collection('pmCategories').where('userId', '==', uid).get();
        _pmMatCategories = snap.docs
            .map(d => ({ id: d.id, name: String((d.data() || {}).name || '').trim() }))
            .filter(c => c.name)
            .sort((a, b) => a.name.localeCompare(b.name));
    } catch (e) {
        // Not fatal: the contract-derived group still populates, and the
        // field is optional. A dead dropdown is better than a dead tab.
        // This is also what you see if migration 0060 has not been applied.
        console.warn('PM material categories load:', e.message);
        _pmMatCategories = [];
    }
    _pmPopulateMatCatPicker();
    _pmRenderMatCatManager();
}

/**
 * Add a category from the inline "+ Add new category…" row.
 *
 * `prevValue` is what the dropdown was showing before the sentinel was
 * picked. Every early return restores it -- leaving the select sitting on
 * the sentinel would save the literal string "__pm_new_cat__" as a category
 * on the next Add entry.
 */
window.pmMatCatPicked = async function(sel) {
    if (!sel || sel.value !== _PM_MATCAT_NEW) return;
    const prevValue = _pmMatCatLastValue || '';
    sel.value = prevValue;

    const raw = window.prompt('New name for this list');
    if (raw === null) return;                       // cancelled
    const name = String(raw).trim();
    if (!name) return;

    const clash = _pmMatCategories.find(c => c.name.toLowerCase() === name.toLowerCase());
    if (clash) {
        // Not an error worth a toast -- just select what they already have.
        _pmPopulateMatCatPicker(clash.name);
        _pmMatCatLastValue = clash.name;
        return;
    }
    const uid = (firebase.auth().currentUser || {}).uid;
    if (!uid) { _pmToast('Not signed in.', true); return; }
    try {
        const ref = await db.collection('pmCategories').add({
            userId: uid, name,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        _pmMatCategories.push({ id: ref.id, name });
        _pmMatCategories.sort((a, b) => a.name.localeCompare(b.name));
        _pmPopulateMatCatPicker(name);              // saved AND selected
        _pmMatCatLastValue = name;
        _pmRenderMatCatManager();
        _pmToast('"' + name + '" is on the list');
    } catch (e) {
        _pmToast('The name was not added: ' + (e.message || e), true);
        _pmPopulateMatCatPicker(prevValue);
    }
};

window.pmMatCatChanged = function(sel) {
    if (!sel) return;
    if (sel.value === _PM_MATCAT_NEW) { pmMatCatPicked(sel); return; }
    _pmMatCatLastValue = sel.value || '';
};

// ── ⚙ manage panel (remove only; adding happens inline) ────
window.pmMatCatToggleManager = function() {
    const panel = document.getElementById('pm-week-matcat-manager');
    if (!panel) return;
    const open = panel.style.display !== 'none';
    panel.style.display = open ? 'none' : 'block';
    if (!open) _pmRenderMatCatManager();
};

function _pmRenderMatCatManager() {
    const host = document.getElementById('pm-week-matcat-chips');
    if (!host) return;
    if (!_pmMatCategories.length) {
        host.innerHTML = '<span class="pmw-matcat-none">You have not added any names yet.</span>';
        return;
    }
    host.innerHTML = _pmMatCategories.map(c =>
        '<span class="pmw-matcat-chip">' + _esc(c.name) +
        '<button type="button" title="Delete" aria-label="Delete ' + _esc(c.name) + '"' +
        ' onclick="pmMatCatDelete(\'' + _esc(c.id) + '\')">&times;</button></span>').join('');
}

window.pmMatCatDelete = async function(id) {
    const cat = _pmMatCategories.find(c => c.id === id);
    if (!cat) return;
    // Deleting the NAME does not touch entries already saved with it --
    // the entry stores the string, and the picker's "Currently set" group
    // keeps rendering it. Say so, so nobody expects history to change.
    if (!window.confirm('Remove "' + cat.name + '" from the list?\n\nCosts already saved with this name keep it.')) return;
    try {
        await db.collection('pmCategories').doc(id).delete();
        _pmMatCategories = _pmMatCategories.filter(c => c.id !== id);
        _pmPopulateMatCatPicker();
        _pmRenderMatCatManager();
        _pmToast('Removed from the list');
    } catch (e) {
        _pmToast('The name was not removed: ' + (e.message || e), true);
    }
};

/** Contract-derived labels, in Project Control's "scope (worker)" format. */
function _pmMatCatContractLabels() {
    const set = new Set();
    (_pmLaborContracts || []).forEach(c => {
        const name  = (c && c.workerName != null ? String(c.workerName) : '').trim();
        const scope = (c && c.scope      != null ? String(c.scope)      : '').trim();
        // A LUMPSUM contract (migration 0062) covers several works under one cap,
        // so each work is its own category and the container is kept alongside
        // them — otherwise merging a worker's jobs would silently collapse the
        // material categories those jobs used to offer. Same rule as Project
        // Control's _expContractLabels; the two must not drift.
        //
        // LABELLING only: categories are free text on the entry, never a contract
        // tag, so nothing here draws down the lumpsum's single cap.
        const parts = _pmWorksList(c).slice();
        if (scope) parts.push(scope);
        parts.forEach(p => {
            // Say it once when both halves say the same thing.
            const label = (p && name && p !== name) ? p + ' (' + name + ')' : (p || name);
            if (label) set.add(label);
        });
        if (!parts.length && name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/**
 * Rebuild the option list, keeping whatever is already selected.
 *
 * `keep` forces a value to be rendered even when it belongs to neither
 * group -- the safeguard borrowed from Project Control. The save path reads
 * .value straight back, so an option that isn't in the list would be written
 * as "" and silently blank the category of an entry recorded before a
 * contract was renamed or a category deleted. Never drop this.
 */
function _pmPopulateMatCatPicker(keep) {
    const sel = document.getElementById('pm-week-matcat');
    if (!sel) return;
    let cur = String(keep != null ? keep : (sel.value || '')).trim();
    // The sentinel is a control, never a value -- if it somehow survives to
    // here (a repaint mid-prompt), treat it as "nothing selected".
    if (cur === _PM_MATCAT_NEW) cur = '';
    const contracts = _pmMatCatContractLabels();
    const seen = new Set(contracts);
    const custom = _pmMatCategories
        .map(c => c.name)
        .filter(n => !seen.has(n) && (seen.add(n), true))
        .sort((a, b) => a.localeCompare(b));

    const opt = n => '<option value="' + _esc(n) + '">' + _esc(n) + '</option>';
    let html = '<option value="">Not sure, leave blank</option>';
    if (contracts.length) html += '<optgroup label="Jobs on this project">' + contracts.map(opt).join('') + '</optgroup>';
    if (custom.length)    html += '<optgroup label="Names you added">'      + custom.map(opt).join('')    + '</optgroup>';
    if (cur && contracts.indexOf(cur) === -1 && custom.indexOf(cur) === -1) {
        html += '<optgroup label="Chosen before">' + opt(cur) + '</optgroup>';
    }
    // Last, so it reads as an action under the list rather than a category.
    html += '<option value="' + _PM_MATCAT_NEW + '">+ Add a new name to this list</option>';
    sel.innerHTML = html;
    sel.value = cur;
    _pmMatCatLastValue = cur;   // what the sentinel reverts to
}

// ── Worker Tracker panel (collapsible, in Daily Expenses) ──
window.pmContractsToggle = function() {
    const body = document.getElementById('pm-contracts-body');
    const chev = document.getElementById('pm-contracts-chev');
    if (!body) return;
    const open = body.style.display !== 'none';
    body.style.display = open ? 'none' : '';
    if (chev) chev.style.transform = open ? '' : 'rotate(180deg)';
    // Header summary is for the COLLAPSED state only — when expanded the green
    // banner inside the body already says it, so hide the header copy to avoid repeats.
    const sumEl = document.getElementById('pm-contracts-summary');
    if (sumEl) sumEl.style.display = open ? '' : 'none';
};
// Plain-language statement view for one contract (the "bank statement row").
// Returns the friendly sentence, the right-side amount-left + its label/colour,
// and the progress bar style — shared by the panel rows and the ledger banner.
function _pmLcView(st) {
    const peso = n => '' + _fmt(Math.abs(Math.round(n)));
    let sentence, sentOver = false, rAmt, rLbl, rCls, amtCls, barCls,
        barPct = Math.min(100, Math.max(0, st.pct));
    // DAILY (migration 0063): uncapped. The bar is emptied rather than filled to
    // some fraction of a cap that does not exist, and the figure on the right is
    // what has been PAID, not what is left — there is no "left".
    if (st.daily) {
        sentence = 'Paid ' + peso(st.paid) + ' so far — <b>no agreed total</b>, billed per day';
        rAmt = peso(st.paid); rLbl = 'Daily basis';
        rCls = 'pm-lc-stat-on'; amtCls = ''; barCls = 'pm-lc-bar-ok'; barPct = 0;
        return { sentence, sentOver, rAmt, rLbl, rCls, amtCls, barCls, barPct, done: false, daily: true };
    }
    if (st.status === 'Over') {
        const over = st.paid - st.agreed;
        sentence = 'Paid ' + peso(st.paid) + ' — <b>' + peso(over) + ' more</b> than the ' + peso(st.agreed) + ' agreed';
        sentOver = true; rAmt = '+' + peso(over); rLbl = '⚠ Over agreed';
        rCls = 'pm-lc-stat-over'; amtCls = 'pm-lc-amt-over'; barCls = 'pm-lc-bar-over'; barPct = 100;
    } else if (st.status === 'Completed') {
        sentence = 'Paid ' + peso(st.paid) + ' of ' + peso(st.agreed) + ' — nothing left';
        rAmt = '₱0'; rLbl = '✓ Fully paid';
        rCls = 'pm-lc-stat-done'; amtCls = 'pm-lc-amt-done'; barCls = 'pm-lc-bar-done'; barPct = 100;
        // Row card view collapses all of the above down to a single word — see
        // the `v.done` flag consumed by the row templates below.
    } else {
        sentence = 'Paid ' + peso(st.paid) + ' of ' + peso(st.agreed) + ' — <b>' + peso(st.remaining) + ' to go</b>';
        rAmt = peso(st.remaining); rLbl = 'In progress · ' + st.pct.toFixed(0) + '%';
        rCls = 'pm-lc-stat-on'; amtCls = ''; barCls = 'pm-lc-bar-ok';
    }
    return { sentence, sentOver, rAmt, rLbl, rCls, amtCls, barCls, barPct, done: st.status === 'Completed', daily: false };
}

function _pmRenderContracts() {
    const sumEl = document.getElementById('pm-contracts-summary');
    const body  = document.getElementById('pm-contracts-body');
    if (!body) return;
    const n = _pmLaborContracts.length;
    // DAILY jobs (migration 0063) are uncapped: their payments must not be
    // subtracted from a cap they were never drawn against, or "still to pay"
    // reads as a debt the owner does not have. Same split the Contracts tab uses.
    let totAgreed = 0, totPaidCap = 0, totPaidDay = 0;
    _pmLaborContracts.forEach(c => {
        const s = _pmContractStats(c);
        if (s.daily) { totPaidDay += s.paid; return; }
        totAgreed += s.agreed; totPaidCap += s.paid;
    });
    const totPaid = totPaidCap + totPaidDay;
    const totRem = totAgreed - totPaidCap;
    if (sumEl) sumEl.textContent = n
        ? (n + ' job' + (n === 1 ? '' : 's') + ' · ' + _fmt(totRem) + ' still to pay')
        : 'No contracts yet';
    if (!n) { body.innerHTML = '<div class="pm-lc-empty">No labor contracts yet. Click "＋ New Contract" to cap a worker’s job (pakyaw or in-house). Then tag a Labor entry to it when you log the day.</div>'; return; }

    // group by worker (avatar sections), count jobs/workers for the banner
    const byW = {};
    _pmLaborContracts.forEach(c => { const w = (c.workerName || '—').trim() || '—'; (byW[w] = byW[w] || []).push(c); });
    const workerNames = Object.keys(byW).sort((a, b) => a.localeCompare(b));
    const totPct = totAgreed > 0 ? Math.min(100, (totPaidCap / totAgreed) * 100) : 0;

    // ① summary banner — "Across N workers and M jobs, you still owe …"
    const banner = '<div class="pm-lc-summary">'
        + '<div class="pm-lc-sum-left">'
        + '<div class="pm-lc-sum-cap">Across <b>' + workerNames.length + ' worker' + (workerNames.length === 1 ? '' : 's')
        + '</b> and <b>' + n + ' job' + (n === 1 ? '' : 's') + '</b>, you still owe</div>'
        + '<div class="pm-lc-sum-big num">' + _fmt(totRem) + ' <span>of ' + _fmt(totAgreed) + ' agreed</span></div>'
        + '</div>'
        + '<div class="pm-lc-sum-right">'
        + '<div class="pm-lc-sum-bar"><div style="width:' + totPct.toFixed(0) + '%"></div></div>'
        + '<div class="pm-lc-sum-pct">' + totPct.toFixed(0) + '% paid so far</div>'
        + '</div></div>';

    // ② worker sections of statement rows — tap a whole row to open its ledger
    const sections = workerNames.map(w => {
        const cs = byW[w].slice().sort((a, b) => (a.scope || '').localeCompare(b.scope || ''));
        const initial = (w.replace(/[^A-Za-z0-9]/g, '')[0] || '—').toUpperCase();
        const rows = cs.map(c => {
            const st = _pmContractStats(c);
            const v = _pmLcView(st);
            const typeLbl = c.payType === 'inhouse' ? 'In-house' : 'Pakyaw';
            const typeCls = c.payType === 'inhouse' ? 'pm-lc-type-inh' : 'pm-lc-type-pak';
            const overRow = st.status === 'Over' ? ' pm-lc-row-over' : '';
            return '<div class="pm-lc-row' + overRow + '" onclick="pmLcOpenLedger(\'' + c.id + '\')">'
                + '<div class="pm-lc-rmain">'
                + '<div class="pm-lc-rtitle"><span class="pm-lc-rscope">' + _esc(c.scope || 'Untitled job')
                + '</span><span class="pm-lc-type ' + typeCls + '">' + typeLbl + '</span></div>'
                + (v.done ? '' :
                    '<div class="pm-lc-rsent num' + (v.sentOver ? ' pm-lc-rsent-over' : '') + '">' + v.sentence + '</div>'
                    + '<div class="pm-lc-rbar"><div class="pm-lc-rbar-fill ' + v.barCls + '" style="width:' + v.barPct.toFixed(1) + '%"></div></div>')
                + '</div>'
                + (v.done
                    ? '<div class="pm-lc-rright"><div class="pm-lc-rstat ' + v.rCls + '">Completed</div></div>'
                    : '<div class="pm-lc-rright"><div class="pm-lc-ramt num ' + v.amtCls + '">' + v.rAmt + '</div>'
                    + '<div class="pm-lc-rstat ' + v.rCls + '">' + v.rLbl + '</div></div>')
                + '<svg class="pm-lc-rchev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>'
                + '</div>';
        }).join('');
        return '<div class="pm-lc-wsec">'
            + '<div class="pm-lc-whead2"><span class="pm-lc-avatar">' + _esc(initial) + '</span>'
            + '<span class="pm-lc-wname2">' + _esc(w) + '</span>'
            + '<span class="pm-lc-wjobs">· ' + cs.length + ' job' + (cs.length === 1 ? '' : 's') + '</span></div>'
            + rows + '</div>';
    }).join('');

    body.innerHTML = banner + sections;
}

// ── Create / edit / raise cap / delete ─────────────────────
// ── Worker Agreement — per-contract signed PDF (mirrors Project Control) ──
// Upload the signed agreement PDF against a pakyaw/in-house contract. Stored in
// the `workerAgreements/` bucket path; the row keeps the URL + filename + a
// signed flag. The Supabase shim resolves the private URL to a signed link on use.
let _pmLcAgrFile = null, _pmLcAgrUrl = '', _pmLcAgrName = '';
function _pmLcAgrRenderState() {
    const nameEl = document.getElementById('pmLcAgrPdfName');
    const rmEl   = document.getElementById('pmLcAgrPdfRemoveBtn');
    const link   = document.getElementById('pmLcAgrPdfLink');
    if (link) { if (_pmLcAgrUrl && !_pmLcAgrFile) { link.href = _pmLcAgrUrl; link.style.display = ''; } else link.style.display = 'none'; }
    if (!nameEl) return;
    nameEl.textContent = _pmLcAgrFile ? _pmLcAgrFile.name : _pmLcAgrUrl ? (_pmLcAgrName || 'Signed copy added') : 'Add the signed PDF';
    if (rmEl) rmEl.style.display = _pmLcAgrFile || _pmLcAgrUrl ? '' : 'none';
    if (window.LaborContractUI) LaborContractUI.pmLc.refresh();
}
window.pmLcAgrPdfPick = function(input) {
    const f = input && input.files && input.files[0];
    if (!f) return;
    if (f.type && f.type.indexOf('pdf') === -1 && !/\.pdf$/i.test(f.name)) { _pmToast('Please choose a PDF file.', true); input.value = ''; return; }
    _pmLcAgrFile = f; _pmLcAgrRenderState();
};
window.pmLcAgrPdfRemove = function() {
    _pmLcAgrFile = null; _pmLcAgrUrl = ''; _pmLcAgrName = '';
    const input = document.getElementById('pmLcAgrPdfInput'); if (input) input.value = '';
    _pmLcAgrRenderState();
};
window.pmLcAgrSyncWorkerName = function() {
    const wn = document.getElementById('pmLcAgrWorkerName'), src = document.getElementById('pmLcWorker');
    if (wn && src) wn.textContent = src.value.trim() || '—';
};
// Fill the agreement section for a new (contract = null) or existing contract.
function _pmLcAgrPopulate(contract) {
    _pmLcAgrFile = null;
    _pmLcAgrUrl  = (contract && (contract.agreementPdfUrl || '')) || '';
    _pmLcAgrName = (contract && (contract.agreementPdfName || '')) || '';
    const input = document.getElementById('pmLcAgrPdfInput'); if (input) input.value = '';
    const wn = document.getElementById('pmLcAgrWorkerName');
    if (wn) wn.textContent = (contract && contract.workerName) || '—';
    _pmLcAgrRenderState();
}

// ── Out Source signed-agreement upload ─────────────────────────────────
// The vendor twin of the labor block above. Kept as its own set of state and
// element ids rather than shared with it: both modals can be built in the same
// session, and one shared `_pmLcAgrFile` would let a vendor's picked PDF ride
// into the next worker save. Same DB columns, DIFFERENT storage folder.
let _pmOcAgrFile = null, _pmOcAgrUrl = '', _pmOcAgrName = '';
function _pmOcAgrRenderState() {
    const nameEl = document.getElementById('pmOcAgrPdfName');
    const rmEl   = document.getElementById('pmOcAgrPdfRemoveBtn');
    const link   = document.getElementById('pmOcAgrPdfLink');
    if (link) { if (_pmOcAgrUrl && !_pmOcAgrFile) { link.href = _pmOcAgrUrl; link.style.display = ''; } else link.style.display = 'none'; }
    if (!nameEl) return;
    nameEl.textContent = _pmOcAgrFile ? _pmOcAgrFile.name : _pmOcAgrUrl ? (_pmOcAgrName || 'Signed copy added') : 'Add the signed PDF';
    if (rmEl) rmEl.style.display = _pmOcAgrFile || _pmOcAgrUrl ? '' : 'none';
    if (window.LaborContractUI) LaborContractUI.pmOc.refresh();
}
window.pmOcAgrPdfPick = function(input) {
    const f = input && input.files && input.files[0];
    if (!f) return;
    if (f.type && f.type.indexOf('pdf') === -1 && !/\.pdf$/i.test(f.name)) { _pmToast('Please choose a PDF file.', true); input.value = ''; return; }
    _pmOcAgrFile = f; _pmOcAgrRenderState();
};
window.pmOcAgrPdfRemove = function() {
    _pmOcAgrFile = null; _pmOcAgrUrl = ''; _pmOcAgrName = '';
    const input = document.getElementById('pmOcAgrPdfInput'); if (input) input.value = '';
    _pmOcAgrRenderState();
};
// The printed-name preview follows the Vendor / crew field as it is typed, so
// the signature block below the upload always shows who is about to sign.
window.pmOcAgrSyncVendorName = function() {
    const wn = document.getElementById('pmOcAgrWorkerName'), src = document.getElementById('pmOcWorker');
    if (wn && src) wn.textContent = src.value.trim() || '—';
};
// Fill the agreement section for a new (contract = null) or existing contract.
function _pmOcAgrPopulate(contract) {
    _pmOcAgrFile = null;
    _pmOcAgrUrl  = (contract && (contract.agreementPdfUrl || '')) || '';
    _pmOcAgrName = (contract && (contract.agreementPdfName || '')) || '';
    const input = document.getElementById('pmOcAgrPdfInput'); if (input) input.value = '';
    const wn = document.getElementById('pmOcAgrWorkerName');
    if (wn) wn.textContent = (contract && contract.workerName) || '—';
    _pmOcAgrRenderState();
}

// ── Merge a worker's jobs into ONE lumpsum contract ────────────────────
// The PM twin of lcMergeToLumpsum (expenses-module.js). Same three steps and the
// SAME order, but the repoint is a different, heavier job: Project Control tags
// a payment with a `payroll.contract_id` COLUMN, whereas PM tags it inside the
// `weeklyBills.entries[]` JSON blob. So repointing here means rewriting whole
// entry arrays across every weekly bill that mentions a merged contract.
//
//   1. UPDATE THE KEEPER first — title, summed cap, works. The migration-0062
//      guard: if `works` is missing this throws before any bill is rewritten.
//   2. REWRITE the bills, swapping the losers' contractId for the keeper's.
//      Every other field of every entry is copied through untouched — the blob
//      holds amounts, receipts and days, and this must only re-tag.
//   3. DELETE the emptied contracts.
//
// PM has no foreign key, so a delete leaves orphaned tags rather than nulling
// them (harmless, and re-running the merge sweeps them up). The order still
// matters: deleting first would leave the entries pointing at a contract that no
// longer exists, and the keeper reading 0 paid until the repoint caught up.
//
// The money does not move. The new cap is the SUM of the old caps and not one
// entry amount is touched, so agreed / paid / remaining read exactly as before.
async function _pmMergeToLumpsum(workerName, title, seg) {
    if (!_pmActiveProject) { _pmToast('Open a project first.', true); return; }
    const isLabor = seg !== 'outsource';
    const pool    = isLabor ? (_pmLaborContracts || []) : (_pmOutsourceContracts || []);
    const key     = String(workerName || '').trim();
    const cs      = pool.filter(c => String(c.workerName || '').trim() === key)
                        .sort((a, b) => String(a.scope || '').localeCompare(String(b.scope || '')));
    if (cs.length < 2) { _pmToast('Nothing to merge — only one contract.', true); return; }

    // A contract already carrying works contributes THOSE works, not its
    // container title, so merging a lumpsum with more jobs stays flat.
    const works = cs.reduce((a, c) => {
        const w = _pmWorksList(c);
        return a.concat(w.length ? w : [c.scope || 'Untitled job']);
    }, []);
    const total  = cs.reduce((s, c) => s + (Number(c.agreedAmount) || 0), 0);
    // The keeper carries the signed agreement if one of them does — the sheet is
    // per worker, so losing the PDF to a delete would lose the whole agreement.
    const keeper = cs.find(c => c.agreementPdfUrl && String(c.agreementPdfUrl).trim()) || cs[0];
    const lose   = new Set(cs.filter(c => c.id !== keeper.id).map(c => c.id));

    const hist = Array.isArray(keeper.capHistory) ? keeper.capHistory.slice() : [];
    if ((Number(keeper.agreedAmount) || 0) !== total) {
        hist.push({ amount: total, at: new Date().toISOString(),
                    note: 'Merged ' + cs.length + ' jobs into one lumpsum' });
    }

    const col = isLabor ? _pmLcCol() : _pmOcCol();
    try {
        // 1. Keeper first — nothing else has been touched if this throws.
        await col.doc(keeper.id).update({
            scope: String(title || '').trim() || 'General Works Package',
            agreedAmount: total,
            works: works,
            capHistory: hist,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        // 2. Re-tag the daily entries, bill by bill. Only bills that actually
        //    mention a merged contract are written, and only the contractId
        //    changes — every other field is spread through as it was.
        const bills = db.collection('constructionProjects').doc(_pmActiveProject.id).collection('weeklyBills');
        for (const b of (_pmWeekBills || [])) {
            const entries = Array.isArray(b.entries) ? b.entries : [];
            if (!entries.some(e => e && lose.has(e.contractId))) continue;
            await bills.doc(b.id).update({
                entries: entries.map(e => (e && lose.has(e.contractId))
                    ? { ...e, contractId: keeper.id } : e),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
        }

        // 3. Only now are the leftovers empty.
        for (const id of lose) await col.doc(id).delete();

        _pmToast('Merged ' + cs.length + ' jobs into one lumpsum');
        await (isLabor ? _pmLoadLaborTab() : _pmLoadOutsourceTab());
        if (typeof _pmRenderContractsTab === 'function') _pmRenderContractsTab();
    } catch (err) {
        _pmToast(/works|column/i.test(err.message || '')
            ? 'Merge stopped: migration 0062 is not applied. Nothing was changed.'
            : 'Merge failed: ' + err.message + ' — re-run it to finish.', true);
    }
}
// Confirm-and-name dialog. The title becomes the contract's visible name for
// good, so it is asked for once here rather than defaulted silently. This dialog
// IS the confirmation — _pmMergeToLumpsum deliberately has no second prompt.
window.pmOpenMerge = function(workerName, seg) {
    const isLabor = seg !== 'outsource';
    const pool = isLabor ? (_pmLaborContracts || []) : (_pmOutsourceContracts || []);
    const key  = String(workerName || '').trim();
    const cs   = pool.filter(c => String(c.workerName || '').trim() === key)
                     .sort((a, b) => String(a.scope || '').localeCompare(String(b.scope || '')));
    if (cs.length < 2) return;
    const total = cs.reduce((s, c) => s + (Number(c.agreedAmount) || 0), 0);
    const jobs  = cs.reduce((a, c) => {
        const w = _pmWorksList(c);
        return a.concat(w.length ? w : [c.scope || 'Untitled job']);
    }, []);

    const old = document.getElementById('pmMergeOverlay');
    if (old) old.remove();
    const ov = document.createElement('div');
    ov.id = 'pmMergeOverlay';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(20,20,18,.45);display:flex;align-items:center;'
        + 'justify-content:center;z-index:12000;padding:20px;';
    ov.onclick = e => { if (e.target === ov) ov.remove(); };
    ov.innerHTML = `
      <div style="background:#fff;border-radius:16px;max-width:470px;width:100%;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.22);font-family:'IBM Plex Sans',sans-serif;">
        <div style="padding:20px 24px 14px;border-bottom:1px solid #f0efec;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;">
          <div>
            <div style="font-size:17px;font-weight:700;color:#1c1c1a;">Merge into one lumpsum</div>
            <div style="font-size:12.5px;color:#8a8983;margin-top:3px;">${_esc(key)} · ${cs.length} jobs</div>
          </div>
          <button type="button" data-merge-close style="background:none;border:none;font-size:22px;line-height:1;color:#b0afa9;cursor:pointer;font-family:inherit;">&times;</button>
        </div>
        <div style="padding:20px 24px;overflow:auto;">
          <div style="font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#9b9a94;margin-bottom:8px;">Contract title</div>
          <input id="pmMergeTitle" type="text" value="General Works Package"
            style="width:100%;border:1.5px solid #157a52;border-radius:10px;padding:11px 14px;font-size:15px;font-family:inherit;color:#1c1c1a;outline:none;box-shadow:0 0 0 3px rgba(21,122,82,.12);">
          <div style="font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#9b9a94;margin:20px 0 6px;">Works it will cover — ${jobs.length}</div>
          <div style="max-height:200px;overflow:auto;">
            ${jobs.map((j, i) => `<div style="display:flex;align-items:center;gap:9px;padding:6px 0;border-top:1px solid #f2f1ee;font-size:13px;color:#3a3a36;">
                 <span style="flex:none;width:19px;height:19px;border-radius:5px;background:#ecebe6;color:#8a8983;font-size:10.5px;font-weight:700;display:flex;align-items:center;justify-content:center;">${i + 1}</span>
                 ${_esc(j)}</div>`).join('')}
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-top:18px;padding:12px 14px;background:#faf9f6;border:1px solid #ecebe6;border-radius:10px;">
            <span style="font-size:12.5px;font-weight:600;color:#6c6c70;">One agreed cap</span>
            <span style="font-size:18px;font-weight:700;color:#1c1c1a;font-variant-numeric:tabular-nums;">${_fmt(total)}</span>
          </div>
          <div style="margin-top:12px;font-size:12px;color:#8a8983;line-height:1.55;">
            Every daily entry stays exactly where it is — it is only re-tagged onto the one
            contract, so paid and remaining do not change. The ${cs.length - 1} extra contracts
            are then deleted. <b>This cannot be undone.</b>
          </div>
        </div>
        <div style="padding:14px 24px 20px;display:flex;gap:10px;justify-content:flex-end;border-top:1px solid #f0efec;">
          <button type="button" data-merge-close style="background:#fff;color:#3a3a36;border:1.5px solid #d8d7d0;border-radius:9px;padding:10px 18px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">Cancel</button>
          <button type="button" id="pmMergeGo" style="background:#157a52;color:#fff;border:none;border-radius:9px;padding:10px 18px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;">Merge into lumpsum</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelectorAll('[data-merge-close]').forEach(b => b.onclick = () => ov.remove());
    const go = ov.querySelector('#pmMergeGo');
    if (go) go.onclick = async () => {
        const t = (ov.querySelector('#pmMergeTitle') || {}).value || '';
        ov.remove();
        await _pmMergeToLumpsum(key, t, seg);
    };
};

// ── Lumpsum works editor (migration 0062) ─────────────────────────────
// The PM twin of lcWorksRow / lcWorksCollect in expenses-module.js. Same plain
// DOM approach: the inputs ARE the truth, read back at save time, so there is no
// second copy to drift out of sync with what is on screen.
function _pmWorksRow(value) {
    const list = document.getElementById('pmLcWorksList');
    if (!list) return;
    const row = document.createElement('div');
    row.className = 'lc-work-row';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'lc-work-input';
    input.placeholder = 'e.g. Plumbing';
    input.autocomplete = 'off';
    input.value = value || '';
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); _pmWorksRow(''); _pmWorksFocusLast(); }
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'lc-work-del';
    del.title = 'Remove this job';
    del.textContent = '×';
    del.onclick = () => { row.remove(); _pmWorksRenumber(); };
    row.appendChild(input); row.appendChild(del);
    list.appendChild(row);
    _pmWorksRenumber();
}
function _pmWorksFocusLast() {
    const rows = document.querySelectorAll('#pmLcWorksList .lc-work-input');
    if (rows.length) rows[rows.length - 1].focus();
}
function _pmWorksRenumber() {
    const rows = [...document.querySelectorAll('#pmLcWorksList .lc-work-row')];
    rows.forEach((r, i) => {
        r.style.setProperty('--n', JSON.stringify(String(i + 1)));
        r.querySelector('.lc-work-input').setAttribute('aria-label', 'Job ' + (i + 1));
        r.querySelector('.lc-work-del').setAttribute('aria-label', 'Remove job ' + (i + 1));
    });
}
function _pmIsLumpsumMode() {
    const r = document.querySelector('input[name="pmLcShape"]:checked');
    return !!r && r.value === 'lumpsum';
}
function _pmIsDailyMode() {
    const r = document.querySelector('input[name="pmLcShape"]:checked');
    return !!r && r.value === 'daily';
}
function _pmWorksCollect() {
    // An empty array is what makes a contract NOT a lumpsum (see _pmIsLumpsum),
    // so Single-job mode collecting nothing IS the whole switch at save time.
    if (!_pmIsLumpsumMode()) return [];
    return [...document.querySelectorAll('#pmLcWorksList .lc-work-input')]
        .map(i => i.value.trim()).filter(Boolean);
}
// Shows and hides. The words that change with it: words() in js/labor-contract-ui.js.
window.pmLcApplyShape = function() {
    const lump  = _pmIsLumpsumMode();
    const daily = _pmIsDailyMode();
    const box = document.getElementById('pmLcWorksBox');
    if (box) box.style.display = lump ? '' : 'none';
    // DAILY (migration 0063) has no cap, so the whole price question
    // is hidden rather than left showing a box that means nothing. Hiding
    // it — instead of disabling it — is deliberate: a greyed field still reads
    // as a number someone forgot to fill in.
    const amtStep = document.getElementById('pmLcAmountStep');
    if (amtStep) amtStep.style.display = daily ? 'none' : '';
    const dailyNote = document.getElementById('pmLcDailyNote');
    if (dailyNote) dailyNote.style.display = daily ? '' : 'none';
    if (lump && !document.querySelectorAll('#pmLcWorksList .lc-work-row').length) _pmWorksRow('');
};
window.pmLcWorksAdd = function() { _pmWorksRow(''); _pmWorksFocusLast(); };
// Load a contract's works into the editor (or reset it for a new one).
function _pmWorksPopulate(c) {
    const list = document.getElementById('pmLcWorksList');
    if (list) list.innerHTML = '';
    const works = _pmWorksList(c);
    // The three shapes are mutually exclusive. Lumpsum is checked first because
    // `works` is the older, stronger discriminator — a row that somehow carries
    // both must not read as uncapped when it has a cap and a works list.
    const shape = works.length ? 'lumpsum' : (_pmIsDaily(c) ? 'daily' : 'single');
    const r = document.querySelector('input[name="pmLcShape"][value="' + shape + '"]');
    if (r) r.checked = true;
    works.forEach(w => _pmWorksRow(w));
    window.pmLcApplyShape();
    _pmWorksRenumber();
}

window.pmLcOpenNew = function() {
    if (!_pmActiveProject) { _pmToast('Open a project first.', true); return; }
    document.getElementById('pmLcId').value = '';
    document.getElementById('pmLcWorker').value = '';
    document.getElementById('pmLcScope').value = '';
    document.getElementById('pmLcAmount').value = '';
    document.getElementById('pmLcNotes').value = '';
    const pk = document.querySelector('input[name="pmLcPayType"][value="pakyaw"]'); if (pk) pk.checked = true;
    const t = document.getElementById('pmLcModalTitle'); if (t) t.textContent = 'New labor contract';
    _pmWorksPopulate(null);                // resets to Single job, empty works
    _pmLcAgrPopulate(null);
    _pmPopulateContractPicker();
    _pmInputtedBy('pmLcModalTitle', null);   // 0147
    document.getElementById('pmLaborContractModal').style.display = 'flex';
    if (window.LaborContractUI) LaborContractUI.pmLc.opened(null);
};
window.pmLcOpenEdit = function(id) {
    const c = _pmLaborContracts.find(x => x.id === id); if (!c) return;
    document.getElementById('pmLcId').value = c.id;
    document.getElementById('pmLcWorker').value = c.workerName || '';
    document.getElementById('pmLcScope').value = c.scope || '';
    document.getElementById('pmLcAmount').value = c.agreedAmount ? Number(c.agreedAmount).toLocaleString('en-PH') : '';
    document.getElementById('pmLcNotes').value = c.notes || '';
    const r = document.querySelector('input[name="pmLcPayType"][value="' + (c.payType === 'inhouse' ? 'inhouse' : 'pakyaw') + '"]'); if (r) r.checked = true;
    const t = document.getElementById('pmLcModalTitle');
    if (t) t.textContent = 'Edit labor contract';
    _pmWorksPopulate(c);                   // opens in whichever shape it was saved as
    _pmLcAgrPopulate(c);
    _pmPopulateContractPicker();
    _pmInputtedBy('pmLcModalTitle', c);   // 0147
    document.getElementById('pmLaborContractModal').style.display = 'flex';
    if (window.LaborContractUI) LaborContractUI.pmLc.opened(c);
};
window.pmLcSave = async function(e) {
    if (e) e.preventDefault();
    if (!_pmActiveProject) { _pmToast('No project selected.', true); return; }
    // Says what is missing, under its own question. The checks below stay as the last guard.
    if (window.LaborContractUI && !LaborContractUI.pmLc.ready()) return;
    const id = document.getElementById('pmLcId').value;
    const workerName = document.getElementById('pmLcWorker').value.trim();
    const typedScope = document.getElementById('pmLcScope').value.trim();
    // Lumpsum works (migration 0062) — names only, never amounts. Single-job mode
    // collects none, so an ordinary contract saves an empty array and is unchanged.
    const works = _pmWorksCollect();
    // A new contract for many jobs with no short name is named after its jobs. On Edit a blank stays a blank.
    const scope = typedScope || (id ? '' : works.join(', '));
    // DAILY BASIS (migration 0063): uncapped. The amount box is hidden in this
    // mode, so whatever it still holds is stale — the cap is forced to 0 rather
    // than read, or reopening a daily contract that used to be capped would
    // quietly restore its old ceiling.
    const daily = _pmIsDailyMode();
    const payBasis = daily ? 'daily' : 'fixed';
    const agreedAmount = daily ? 0
        : (parseFloat((document.getElementById('pmLcAmount').value || '').replace(/,/g, '')) || 0);
    const notes = document.getElementById('pmLcNotes').value.trim();
    const payType = (document.querySelector('input[name="pmLcPayType"]:checked') || {}).value || 'pakyaw';
    if (!workerName) { _pmToast('Enter the worker name.', true); return; }
    // The cap is required for every shape EXCEPT daily, which has none by
    // definition — the old unconditional guard is what made this impossible.
    if (!daily && agreedAmount <= 0) { _pmToast('Enter the total agreed price.', true); return; }
    showExpLoading('pmLcSaveBtn', true);   // a second press while the PDF uploads would save it twice
    try {
        // Worker Agreement: upload a newly-picked PDF; keep an existing one; clear
        // when removed. IMPORTANT: only write the agreement columns when there is an
        // actual agreement action — a plain contract with no PDF leaves them
        // untouched, so basic contract saving still works even before migration 0036
        // has been applied (the new columns won't exist until then).
        let agrFields = null;
        if (_pmLcAgrFile) {
            const safe = String(_pmLcAgrFile.name || 'agreement.pdf').replace(/[^\w.\-]+/g, '_');
            const ref  = storage.ref('workerAgreements/pm_' + _pmActiveProject.id + '_' + Date.now() + '_' + safe);
            await ref.put(_pmLcAgrFile);
            const url = await ref.getDownloadURL();
            agrFields = {
                agreementSigned    : true,
                agreementSignedAt  : new Date(),
                agreementSignature : workerName,
                agreementPdfUrl    : url,
                agreementPdfName   : _pmLcAgrFile.name || 'Worker Agreement.pdf'
            };
        } else if (id) {
            // Editing: only clear if this contract actually HAD an agreement and the
            // user removed it. A no-op edit never touches the agreement columns.
            const exAgr = _pmLaborContracts.find(x => x.id === id);
            if (exAgr && (exAgr.agreementPdfUrl || exAgr.agreementSigned) && !_pmLcAgrUrl) {
                agrFields = { agreementSigned: false, agreementPdfUrl: '', agreementPdfName: '', agreementSignedAt: null };
            }
        }
        if (id) {
            const ex = _pmLaborContracts.find(x => x.id === id);
            const upd = { workerName, scope, agreedAmount, payType, notes, works, payBasis, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
            if (ex && (Number(ex.agreedAmount) || 0) !== agreedAmount) {
                const h = Array.isArray(ex.capHistory) ? ex.capHistory.slice() : [];
                h.push({ amount: agreedAmount, at: new Date().toISOString(), note: 'Edited cap' });
                upd.capHistory = h;
            }
            if (agrFields) Object.assign(upd, agrFields);
            await _pmLcCol().doc(id).update(upd);
        } else {
            await _pmLcCol().add({ workerName, scope, agreedAmount, payType, notes, works, payBasis, status: 'ongoing', category: 'labor',
                capHistory: [{ amount: agreedAmount, at: new Date().toISOString(), note: 'Initial cap' }],
                ...(agrFields || {}),
                createdAt: firebase.firestore.FieldValue.serverTimestamp() });
        }
        pmCloseModal('pmLaborContractModal');
        _pmToast('Contract saved');
        await _pmLoadLaborContracts();
    } catch (err) { _pmToast('Error: ' + err.message, true); }
    finally { showExpLoading('pmLcSaveBtn', false); }
};
window.pmLcRaiseCap = async function(id) {
    const c = _pmLaborContracts.find(x => x.id === id); if (!c) return;
    const cur = Number(c.agreedAmount) || 0;
    const input = prompt('Raise cap for ' + (c.workerName || 'worker') + ' — ' + (c.scope || 'job')
        + '\nCurrent agreed: ' + _fmt(cur) + '\n\nEnter the NEW agreed amount:', cur);
    if (input === null) return;
    const next = parseFloat(String(input).replace(/,/g, '')) || 0;
    if (next <= 0) { _pmToast('Enter a valid amount.', true); return; }
    try {
        const h = Array.isArray(c.capHistory) ? c.capHistory.slice() : [];
        h.push({ amount: next, at: new Date().toISOString(), note: next >= cur ? 'Raised cap' : 'Lowered cap' });
        await _pmLcCol().doc(id).update({ agreedAmount: next, capHistory: h, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
        _pmToast('Cap updated');
        await _pmLoadLaborContracts();
    } catch (err) { _pmToast('Error: ' + err.message, true); }
};
window.pmLcDelete = async function(id) {
    const paid = _pmContractPaid(id);
    const msg = paid > 0
        ? 'This contract has ' + _fmt(paid) + ' in linked labor lines. Deleting it leaves those lines but un-caps them. Continue?'
        : 'Delete this labor contract?';
    if (!confirm(msg)) return;
    try {
        await _pmLcCol().doc(id).delete();
        _pmToast('Contract deleted');
        await _pmLoadLaborContracts();
    } catch (err) { _pmToast('Error: ' + err.message, true); }
};

// ── Per-contract ledger (the labor lines that drew it down) ─
let _pmLcLedgerId = null;
window.pmLcOpenLedger = function(id) {
    const c = _pmLaborContracts.find(x => x.id === id); if (!c) return;
    _pmLcLedgerId = id;
    const st = _pmContractStats(c);
    const v  = _pmLcView(st);
    const rows = [];
    (_pmWeekBills || []).forEach(b => (Array.isArray(b.entries) ? b.entries : []).forEach(e => {
        if (e.type === 'labor' && e.contractId === id) rows.push({ date: b.weekEndingDate, details: e.details || 'Labor payment', amount: Number(e.amount) || 0 });
    }));
    rows.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

    const initial = ((c.workerName || '—').replace(/[^A-Za-z0-9]/g, '')[0] || '—').toUpperCase();
    const typeLbl = c.payType === 'inhouse' ? 'In-house' : 'Pakyaw';
    const titleEl = document.getElementById('pmLcLedgerTitle');
    if (titleEl) titleEl.innerHTML =
        '<span class="pm-lc-led-avatar">' + _esc(initial) + '</span>'
        + '<span class="pm-lc-led-htext"><span class="pm-lc-led-hname">' + _esc(c.workerName || 'Worker') + ' — ' + _esc(c.scope || 'Contract')
        + '</span><span class="pm-lc-led-hsub">' + typeLbl + ' · payment history</span></span>';

    const fmtD = d => { try { return new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }); } catch (e) { return d || '—'; } };

    // green banner — amount left is the focus
    // A lumpsum covers several works, so "this job" would misname it.
    let bigLbl = _pmIsLumpsum(c) ? 'Still to pay on this contract' : 'Still to pay on this job',
        bigVal = v.rAmt, subLine;
    if (st.status === 'Over')      { bigLbl = 'Over the agreed amount'; subLine = '' + _fmt(st.paid) + ' paid · ' + _fmt(st.paid - st.agreed) + ' more than ' + _fmt(st.agreed) + ' agreed'; }
    else if (st.status === 'Completed') { bigLbl = 'Fully paid — nothing left'; subLine = '' + _fmt(st.paid) + ' paid of ' + _fmt(st.agreed) + ' agreed · 100%'; }
    else { subLine = '' + _fmt(st.paid) + ' paid of ' + _fmt(st.agreed) + ' agreed · ' + st.pct.toFixed(0) + '%'; }
    const overCls = st.status === 'Over' ? ' pm-lc-led-banner-over' : '';

    // timeline of payments with running "left after"
    let running = st.agreed;
    const items = rows.map((r, i) => {
        running -= r.amount;
        const last = i === rows.length - 1;
        return '<div class="pm-lc-tl-item">'
            + '<span class="pm-lc-tl-dot' + (last ? ' pm-lc-tl-dot-on' : '') + '"></span>'
            + '<div class="pm-lc-tl-row"><span class="pm-lc-tl-name">' + _esc(r.details) + '</span>'
            + '<span class="pm-lc-tl-amt num">' + _fmt(r.amount) + '</span></div>'
            + '<div class="pm-lc-tl-meta num' + (running < 0 ? ' pm-lc-neg' : (last ? ' pm-lc-tl-meta-on' : '')) + '">'
            + fmtD(r.date) + ' · ' + _fmt(running) + ' left after</div></div>';
    }).join('');
    const listHtml = rows.length
        ? '<div class="pm-lc-led-cnt">' + rows.length + ' payment' + (rows.length === 1 ? '' : 's') + '</div><div class="pm-lc-timeline">' + items + '</div>'
        : '<div class="pm-lc-empty">No payments yet. Tag a daily Labor entry to this job to start counting it down.</div>';

    // A LUMPSUM contract's works, listed above the payment timeline. NO amount per
    // line, deliberately: the contract has ONE agreed total and one payment
    // stream, so a peso figure per work would invent a balance nobody agreed to.
    const ledWorks = _pmWorksList(c);
    const worksHtml = ledWorks.length
        ? '<div class="pm-lc-works"><div class="pm-lc-works-lbl">Works covered by this one contract — '
            + ledWorks.length + '</div><div class="pm-lc-works-list">'
            + ledWorks.map((wk, wi) => '<div class="pm-lc-work"><span class="pm-lc-work-n">' + (wi + 1)
                + '</span>' + _esc(wk) + '</div>').join('')
            + '</div></div>'
        : '';

    const body = document.getElementById('pmLcLedgerBody');
    if (body) body.innerHTML =
        '<div class="pm-lc-led-banner' + overCls + '">'
        + '<div class="pm-lc-led-lbl">' + bigLbl + '</div>'
        + '<div class="pm-lc-led-big num">' + bigVal + '</div>'
        + '<div class="pm-lc-led-pbar"><div class="' + v.barCls + '" style="width:' + v.barPct.toFixed(0) + '%"></div></div>'
        + '<div class="pm-lc-led-sub num">' + subLine + '</div></div>'
        + worksHtml
        + '<div class="pm-lc-led-list">' + listHtml + '</div>';
    // The agreement is per WORKER, not per job (see _pmOpenWorkerAgreement), so
    // the button shows when ANY of this worker’s jobs carries the PDF — opening
    // job 3 of 5 must still reach the one sheet that covers all five.
    const agrBtn = document.getElementById('pmLcLedgerAgrBtn');
    if (agrBtn) agrBtn.style.display = _pmWorkerContracts(c)
        .some(x => x.agreementPdfUrl && String(x.agreementPdfUrl).trim()) ? '' : 'none';
    document.getElementById('pmLaborLedgerModal').style.display = 'flex';
    if (window.lucide) lucide.createIcons();
};

// In-ledger actions (rows themselves have no buttons — tap row → ledger → manage)
window.pmLcLedgerEdit  = function() { const id = _pmLcLedgerId; if (!id) return; pmCloseModal('pmLaborLedgerModal'); pmLcOpenEdit(id); };
window.pmLcLedgerRaise = function() { if (_pmLcLedgerId) pmLcRaiseCap(_pmLcLedgerId); };
window.pmLcLedgerDelete = async function() { const id = _pmLcLedgerId; if (!id) return; await pmLcDelete(id); if (!_pmLaborContracts.some(c => c.id === id)) pmCloseModal('pmLaborLedgerModal'); };
window.pmLcLedgerViewFiles = function() {
    if (!_pmLcLedgerId) return;
    const c = _pmLaborContracts.find(x => x.id === _pmLcLedgerId);
    if (!c) return;
    _pmContractFilesViewer(c, 'labor', _pmLcLedgerId);
};
// ── ONE agreement per WORKER, not per job ─────────────────────────────
// A worker hired for five capped jobs signs ONE pakyaw contract, not five
// sheets: the form's "SAKLAW NG TRABAHO / SCOPE OF WORK" lists every job under
// that name and "NAPAGKASUNDUANG HALAGA / AGREED CONTRACT AMOUNT" is the SUM of
// their caps. Nothing about the money model changes — the per-job caps still
// draw down separately in the ledger; only the printed agreement is combined.
// The name is matched on the TRIMMED name exactly — the same key the Contracts
// tab groups its worker cards by — so the sheet and the card can never disagree
// about which jobs belong to whom. Deliberately case-SENSITIVE: a job typed
// "francis febra" renders as its own second worker card, and a sheet that
// silently swept it in would contradict the screen it was printed from. A blank
// name groups with nothing — nameless contracts are not all the same person.
// Is this contract a VENDOR subcontract? The PM twin of lcIsOutsource: one
// table, split by `category` (migration 0016), loaded into two pools.
function _pmIsOutsource(c) { return !!c && c.category === 'outsource'; }

function _pmWorkerContracts(c) {
    const key = String((c && c.workerName) || '').trim();
    if (!key) return c ? [c] : [];
    // A vendor's jobs come from the OUT SOURCE pool, a worker's from the labor
    // pool. Matching Project Control's rule (lcWorkerContracts): the two kinds
    // never share a sheet, so a supplier that happens to carry a worker's name
    // cannot pull an employee's jobs onto a vendor subcontract, or the reverse.
    const os   = _pmIsOutsource(c);
    const pool = os ? (_pmOutsourceContracts || []) : (_pmLaborContracts || []);
    const cs = pool
        .filter(x => String(x.workerName || '').trim() === key && _pmIsOutsource(x) === os)
        .sort((a, b) => String(a.scope || '').localeCompare(String(b.scope || '')));
    return cs.length ? cs : [c];
}

// ── Lumpsum contracts (migration 0062) ────────────────────────────────
// The PM twin of lcWorksList / lcIsLumpsum in expenses-module.js — same rules,
// same column, so the two modules can never disagree about what a lumpsum is.
// A LUMPSUM contract is ONE capped agreement covering SEVERAL works: one row at
// the full amount that LISTS its works, paid by a single entry stream instead of
// one tagged entry per job.
//
// It is NOT a third `category` (that stays 'labor' | 'outsource', migration
// 0016) — a NON-EMPTY `works` array is the whole discriminator, so every list
// filter and id lookup in this file keeps working untouched. `works` holds
// NAMES, never pesos: the drawdown still runs through _pmContractPaid over the
// daily entries, so no money figure can move. An unapplied migration reads as
// undefined → an empty list → the old single-job behaviour.
function _pmWorksList(c) {
    const raw = c && c.works;
    if (!Array.isArray(raw)) return [];
    return raw.map(w => String(typeof w === 'string' ? w : ((w && w.name) || '')).trim()).filter(Boolean);
}
function _pmIsLumpsum(c) { return _pmWorksList(c).length > 0; }
// DAILY BASIS (migration 0063) — an UNCAPPED contract. `agreedAmount` is
// meaningless on one of these, so nothing may report a remaining, a percentage
// or an "over agreed": paid-to-date is the only honest figure. A missing column
// (migration not applied) reads as 'fixed', i.e. the old capped behaviour.
function _pmIsDaily(c) { return !!c && c.payBasis === 'daily'; }

// The manual's page 4 — "10% DOWNPAYMENT / UNANG BAYAD" — states the worker's
// FIRST payment. The PM twin of lcFirstPayment (expenses-module.js): same rule,
// different drawdown path. PC reads `payroll` rows; PM reads the labor lines
// inside `weeklyBills.entries[]`, which is what draws a PM contract down.
//
// Two things the PM sheet CANNOT state, because the data does not exist here:
//   PARAAN — a weekly-bill entry has no payment method (PC's payroll rows do),
//     so the mode line always prints blank and is filled by hand.
//   the exact day — an entry carries no date of its own; the bill's
//     weekEndingDate is the closest truth, so the sheet states the week ending.
//
// Outside the money model for the same reason as the PC twin: it restates ONE
// recorded payment as a fact and totals nothing (that is _pmContractPaid's job).
function _pmFirstPayment(cs) {
    const ids = new Set((cs || []).map(c => c && c.id).filter(Boolean));
    if (!ids.size) return null;
    // Which daily-entry type draws this kind of contract down: labor jobs are
    // paid by 'labor' lines, vendor subcontracts by 'both' (supply & install)
    // lines. Same discriminator _pmContractPaid / _pmOcPaid use — read it wrong
    // and a vendor's block prints blank while their payments sit in the ledger.
    const want = _pmIsOutsource((cs || [])[0]) ? 'both' : 'labor';
    const rows = [];
    (_pmWeekBills || []).forEach(b => {
        (Array.isArray(b.entries) ? b.entries : []).forEach(e => {
            if (e && e.type === want && ids.has(e.contractId)) {
                rows.push({ date: b.weekEndingDate || '', amount: Number(e.amount) || 0, splitGroup: e.splitGroup || '' });
            }
        });
    });
    if (!rows.length) return null;
    const first = rows.slice().sort((a, b) => {
        if (!a.date !== !b.date) return a.date ? -1 : 1;   // undated goes last, never first
        return a.date.localeCompare(b.date);
    })[0];
    // One payment split across several of the worker's jobs is saved as one
    // entry per job sharing a splitGroup. The manual states the PAYMENT, so the
    // legs are re-added — it recovers one payment, it never adds separate ones.
    const legs = first.splitGroup ? rows.filter(r => r.splitGroup === first.splitGroup) : [first];
    const amount = legs.reduce((s, r) => s + r.amount, 0);
    return {
        amount: amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        date  : _pmPayDateLabel(first.date),
        mode  : ''
    };
}

// A weekEndingDate ('YYYY-MM-DD') as it prints on the manual. Parsed from LOCAL
// parts via the T00:00:00 suffix, never bare — PH is UTC+8, and a bare
// 'YYYY-MM-DD' parses as UTC midnight, which can render as the day before.
function _pmPayDateLabel(s) {
    if (!s) return '';
    const t = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T00:00:00' : s);
    return isNaN(t) ? String(s) : t.toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
}

// Details for the combined sheet. `cs` is one worker's whole job list.
function _pmWorkerAgreementDetails(cs) {
    const first = cs[0] || {};
    const total = cs.reduce((s, c) => s + (Number(c.agreedAmount) || 0), 0);
    // What the sheet's SCOPE OF WORK lists. A LUMPSUM contract expands to its own
    // works — the container title is not what the worker agreed to, the works
    // inside it are. A plain job contributes its scope, exactly as before.
    const parts = cs.reduce((a, c) => {
        const works = _pmWorksList(c);
        return a.concat(works.length ? works : [c.scope || 'Untitled job']);
    }, []);
    // Numbered when there is more than one work, so the scope line reads as the
    // list of works it is rather than one run-on job title.
    const scope = parts.map((s, i) => (parts.length > 1 ? (i + 1) + ') ' : '') + s).join('  ');
    // Pay type only belongs on the sheet when every job agrees — same rule the
    // worker card header follows; otherwise it would state one job's terms as
    // if they covered all of them.
    const types = [...new Set(cs.map(c => c.payType === 'inhouse' ? 'In-house' : 'Pakyaw'))];
    const dp = _pmFirstPayment(cs) || {};
    return {
        // PM ids live in their own space (see CLAUDE.md), so the ref carries a
        // PM- prefix rather than Project Control's LC-. It is the FIRST job's
        // id, so the same worker always prints the same reference.
        ref     : 'PM-' + String(first.id || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase(),
        project : (_pmActiveProject && (_pmActiveProject.projectName || _pmActiveProject.clientName)) || '',
        worker  : first.workerName || '',
        scope   : scope,
        trade   : first.trade || '',
        // The manual is handed over on the day it is printed. LOCAL date parts,
        // never toISOString() — PH is UTC+8 and a morning print would roll back.
        orientationDate: new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' }),
        // Today, for the cover's PETSA NG BISA and every PETSA over a signature
        // line. Its own field rather than a reuse of orientationDate — see the
        // PC twin (lcWorkerAgreementDetails) for why the two must not be welded.
        printDate: new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' }),
        payType : types.length === 1 ? types[0] : 'Mixed',
        amount  : total.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        printedName: first.workerName || '',
        // Which kind of agreement this is — read from the CONTRACT, never from
        // whichever tab is on screen. Matches Project Control's field name.
        isOutsource: _pmIsOutsource(first),
        // Page 4's UNANG BAYAD block. Blank when the worker has not been paid
        // yet — the lines then print empty, to be filled by hand. `dpMode` is
        // always blank here; see _pmFirstPayment for why.
        dpAmount: dp.amount || '',
        dpDate  : dp.date   || '',
        dpMode  : dp.mode   || ''
    };
}

// Open the worker's ONE agreement with their combined details stamped onto its
// "Detalye ng Pakyaw Labor Contract" page — the same route Project Control uses
// (lcViewAgreement in expenses-module.js). Opening the stored URL raw is what
// made the form print blank: the uploaded file is the empty manual, and nothing
// fills it in. dacsWorkerAgreementView (print-utils.js, loaded before this file
// in admin.html) resolves the private URL, stamps the fields and opens one PDF
// tab; it falls back to the raw template on its own if the stamping fails.
// Signature lines stay blank by design — the worker signs the printed copy.
// The base PDF is whichever of the worker's jobs carries an uploaded manual —
// they all stamp from the same blank template, so any one of them serves the
// combined sheet.
async function _pmOpenWorkerAgreement(c) {
    if (!c) return;
    const cs  = _pmWorkerContracts(c);
    const os  = _pmIsOutsource(c);
    const src = (c.agreementPdfUrl && String(c.agreementPdfUrl).trim())
        ? c
        : cs.find(x => x.agreementPdfUrl && String(x.agreementPdfUrl).trim());
    // An attached signed PDF wins; otherwise fall back to the GLOBAL blank
    // template — the same two documents Project Control stamps
    // (settings/workerAgreement | settings/outsourceAgreement), read through
    // the loader expenses-module.js exports so the two modules can never drift
    // onto different templates. Without this fallback PM refused to print at
    // all unless somebody had already attached a per-contract PDF.
    let url = src && String(src.agreementPdfUrl).trim();
    if (!url && typeof window.lcLoadAgrTemplate === 'function') {
        try { url = ((await window.lcLoadAgrTemplate(os ? 'outsource' : 'labor')) || {}).pdfUrl || ''; }
        catch (_) { url = ''; }
    }
    if (!url) {
        _pmToast(os
            ? 'No Out Source agreement PDF — attach one to the contract, or upload the blank template in Project Control.'
            : 'No agreement PDF — attach one to a job, or upload the blank template in Project Control.', true);
        return;
    }
    if (typeof window.dacsWorkerAgreementView !== 'function') { window.open(url, '_blank'); return; }
    await window.dacsWorkerAgreementView(url, _pmWorkerAgreementDetails(cs));
}

window.pmLcLedgerViewAgreement = async function() {
    if (!_pmLcLedgerId) return;
    await _pmOpenWorkerAgreement(_pmLaborContracts.find(x => x.id === _pmLcLedgerId));
};

// Worker/vendor-card header button. Takes any one of that party's contract ids
// and prints the combined sheet for all of them. BOTH pools are searched: the
// Contracts tab renders labor and Out Source through the same card template, so
// one handler serves both and _pmOpenWorkerAgreement picks the right template
// off the contract it finds.
window.pmLcxWorkerAgreement = async function(id) {
    const c = (_pmLaborContracts || []).find(x => x.id === id)
           || (_pmOutsourceContracts || []).find(x => x.id === id);
    await _pmOpenWorkerAgreement(c);
};

// Per-worker/vendor Statement of Account — same document design as the
// Project Control SOA (printWorkerLaborSOA in invoice-module.js), but sourced
// from THIS contract's own weeklyBills entries, since PM keeps its own
// separate payment ledger (see pmPrintAllContracts above for why).
function _pmPrintContractSOA(c, entryType) {
    if (!c) return;
    const rows = [];
    (_pmWeekBills || []).forEach(b => (Array.isArray(b.entries) ? b.entries : []).forEach(e => {
        if (e.type === entryType && e.contractId === c.id) rows.push({ date: b.weekEndingDate, details: e.details || 'Payment', amount: Number(e.amount) || 0 });
    }));
    rows.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (!rows.length) { _pmToast('No payments recorded for this contract yet.', true); return; }

    const esc = _esc;
    const fmt = n => '&#8369;&nbsp;' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const fmtDate = d => { if (!d) return '—'; const t = new Date(d + 'T00:00:00'); return isNaN(t) ? (d || '—') : t.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }); };

    let itemRows = '', rowNum = 0, grandTotal = 0;
    rows.forEach(r => {
        rowNum++;
        grandTotal += r.amount;
        itemRows += `<tr>
            <td class="ws-muted">${rowNum}</td>
            <td>${fmtDate(r.date)}</td>
            <td>${esc(r.details)}</td>
            <td class="ws-amt">${fmt(r.amount)}</td>
        </tr>`;
    });

    // Contract position → the band + the status pill, both built by the SHARED
    // helper in print-utils.js so this statement and Project Control's state a
    // worker's position identically (they are one document over two ledgers).
    //
    // DAILY (migration 0063) is uncapped: `dacsContractStat` returns no
    // remaining and no percentage, and the band drops the bar. Before this, a
    // daily contract printed "Napagkasunduan ₱0.00" with "Lampas / Over cap
    // ₱2,000.00" beneath it — an over-cap claim against no cap at all.
    const isDaily   = _pmIsDaily(c);
    const cStat     = window.dacsContractStat({ jobs: 1, agreed: Number(c.agreedAmount) || 0, paid: grandTotal, daily: isDaily });
    const agreed    = cStat.agreed;
    const remaining = cStat.remaining;
    const stLabel   = cStat.label;
    const contractBand = window.dacsContractBand({ jobs: 1, agreed: Number(c.agreedAmount) || 0, paid: grandTotal, daily: isDaily });
    const stPill = stLabel
        ? `<div class="${window.dacsStatusPillClass(stLabel)}">${esc(stLabel)}</div>`
        : '<div class="ws-band-v sm">—</div>';

    const isVendor   = entryType === 'both';
    const typeLbl    = c.payType === 'inhouse' ? 'In-house' : 'Pakyaw';
    const projectLbl = (_pmActiveProject && (_pmActiveProject.projectName || _pmActiveProject.clientName)) || 'Project';
    const bizName    = "DAC's Building Design Services";
    const bizAddr    = (_pmActiveProject && _pmActiveProject.address) || '';
    const today      = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
    const firstDate  = fmtDate(rows[0].date), lastDate = fmtDate(rows[rows.length - 1].date);
    const periodLbl  = firstDate === lastDate ? firstDate : (firstDate + ' – ' + lastDate);
    const docRef     = window.dacsStatementRef(isVendor ? 'OSA' : 'LSA', (c.workerName || '') + (c.scope || ''));

    const w = window.open('', '_blank', 'width=870,height=1100');
    if (!w) { alert('Please allow pop-ups to print the statement.'); return; }
    w.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Statement of Account — ${esc(c.workerName || 'Worker')}</title>
<style>${window.dacsStatementCSS()}</style>
</head>
<body>
<div class="page">
${window.dacsStatementHead({
    title: 'Statement<br>of Account',
    kicker: (isVendor ? 'Out Source' : 'Labor') + ' & Payroll',
    bizName, bizAddr,
    meta: [{ k: 'SOA No.', v: docRef }, { k: 'Petsa / Date', v: today }, { k: 'Panahon / Period', v: periodLbl }]
})}
  <div class="ws-band" style="grid-template-columns:1.6fr 1.4fr 1fr;">
    <div>
      <div class="ws-lbl">${isVendor ? 'Kontratista / Vendor' : 'Manggagawa / Worker'}</div>
      <div class="ws-band-v">${esc(c.workerName || 'Worker')}</div>
      <div class="ws-band-s">${esc(typeLbl)} · ${esc(c.scope || 'Untitled job')}</div>
    </div>
    <div>
      <div class="ws-lbl">Proyekto / Project</div>
      <div class="ws-band-v sm">${esc(projectLbl)}</div>
    </div>
    <div>
      <div class="ws-lbl">Kalagayan / Status</div>
      ${stPill}
    </div>
  </div>
${contractBand}
  <div class="ws-body">
    <div class="ws-lbl ws-sec">Mga Naibayad / Payments made</div>
    <table class="ws-tbl">
      <thead>
        <tr>
          <th style="width:28px;">#</th>
          <th style="width:100px;">Petsa</th>
          <th>Detalye / Details</th>
          <th style="width:126px;" class="ws-r">Halaga</th>
        </tr>
      </thead>
      <tbody>${itemRows}</tbody>
    </table>
    <div class="ws-tot-wrap">
      <div class="ws-tot">
        <!-- DAILY (0063) has no cap: printing "Napagkasunduan ₱0.00" states a
             ceiling of zero, and the Remaining row below it would then read
             "Lampas / Over cap" for every peso paid. Both are replaced by a
             plain statement that no total was agreed. -->
        <div class="ws-tot-row"><span>Napagkasunduan / Agreed amount</span><b>${isDaily ? 'Walang takda / None' : fmt(agreed)}</b></div>
        <div class="ws-tot-row"><span>Bilang ng entry / Entries</span><b>${rows.length}</b></div>
        <div class="ws-tot-row rule"><span>${isDaily ? 'Batayan / Basis' : (remaining < 0 ? 'Lampas / Over cap' : 'Natitira / Remaining')}</span><b>${isDaily ? 'Arawan / Daily' : fmt(Math.abs(remaining))}</b></div>
        <div class="ws-grand"><span class="l">Kabuuang Bayad / Total paid</span><span class="v">${fmt(grandTotal)}</span></div>
      </div>
    </div>
  </div>
${window.dacsStatementSigns([
    { label: 'Inihanda ni / Prepared by' },
    { label: 'Tinanggap ni / Received by', name: c.workerName || '' },
    { label: 'Inaprubahan ni / Approved by' }
])}
${window.dacsStatementFoot([bizName, bizAddr].filter(Boolean).join(' · '), docRef + ' · Pahina 1 / 1')}
</div>
${window.dacsStatementPrintScript()}
</body>
</html>`);
    w.document.close();
}

window.pmLcPrintSOA = function() {
    const c = _pmLaborContracts.find(x => x.id === _pmLcLedgerId);
    _pmPrintContractSOA(c, 'labor');
};

window.pmLcLedgerUpload = async function(input) {
    const file = input && input.files && input.files[0];
    if (!file || !_pmLcLedgerId) return;
    input.value = '';
    try {
        const ext  = (file.name.split('.').pop() || 'jpg').toLowerCase();
        const path = `laborContractFiles/${_pmActiveProject.id}/${_pmLcLedgerId}_${Date.now()}.${ext}`;
        const ref  = storage.ref(path);
        await ref.put(file);
        const url  = await ref.getDownloadURL();
        const snap = await _pmLcCol().doc(_pmLcLedgerId).get();
        const c = snap.data() || {};
        const h = Array.isArray(c.capHistory) ? c.capHistory.slice() : [];
        h.push({ fileUrl: url, fileName: file.name, at: new Date().toISOString(), note: 'File uploaded' });
        await _pmLcCol().doc(_pmLcLedgerId).update({ capHistory: h, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
        const lc = _pmLaborContracts.find(x => x.id === _pmLcLedgerId);
        if (lc) lc.capHistory = h;
        _pmToast('File uploaded');
        pmLcOpenLedger(_pmLcLedgerId);
    } catch(e) { _pmToast('Upload failed: ' + e.message, true); }
};

// ══════════════════════════════════════════════════════════
//  OUTSOURCE CONTRACTS (Out Source = entry type 'both')
//  Parallel of the Labor Contracts feature: same capped-contract
//  workflow, but the cap is paid down by the Daily Expenses
//  "Out Source" lines instead of the "Labor" lines. Stored in the
//  SAME `pm_labor_contracts` table (collection `laborContracts`)
//  with category:'outsource'. Reuses _pmLcView + the .pm-lc-* CSS.
// ══════════════════════════════════════════════════════════
let _pmOutsourceContracts = [];

// Same collection as labor — rows are split by `category`.
function _pmOcCol() { return _pmLcCol(); }

async function _pmLoadOutsourceTab() {
    if (!_pmActiveProject) { _pmOutsourceContracts = []; _pmWeekBills = []; _pmRenderOutsource(); return; }
    try {
        const snap = await db.collection('constructionProjects')
            .doc(_pmActiveProject.id)
            .collection('weeklyBills')
            .orderBy('weekEndingDate', 'desc')
            .get();
        _pmWeekBills = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) { console.warn('PM outsource tab bills:', e.message); }
    await _pmLoadOutsourceContracts();
}
async function _pmLoadOutsourceContracts() {
    if (!_pmActiveProject) { _pmOutsourceContracts = []; _pmRenderOutsource(); return; }
    try {
        const snap = await _pmOcCol().get();
        _pmOutsourceContracts = snap.docs.map(d => ({ id: d.id, ...d.data() }))
            .filter(c => c.category === 'outsource')   // shared table; outsource tab only
            .sort((a, b) => (a.workerName || '').localeCompare(b.workerName || '')
                         || (a.scope || '').localeCompare(b.scope || ''));
    } catch (e) { console.warn('PM outsource contracts load:', e.message); _pmOutsourceContracts = []; }
    _pmRenderOutsource();
    _pmPopulateOutsourcePicker();
    _pmWeekRenderEntries();      // costs on a job can now name it
    if (typeof _pmRenderContractsTab === 'function') _pmRenderContractsTab();   // refresh merged Contracts tab
}

// Paid-to-date = every saved Daily Expenses Out Source ('both') line tagged here.
function _pmOcPaid(contractId) {
    if (!contractId) return 0;
    let sum = 0;
    (_pmWeekBills || []).forEach(b => {
        (Array.isArray(b.entries) ? b.entries : []).forEach(e => {
            if (e.type === 'both' && e.contractId === contractId) sum += (Number(e.amount) || 0);
        });
    });
    return sum;
}
function _pmOcStats(c) {
    const paid = _pmOcPaid(c.id);
    // DAILY (migration 0063): a vendor CAN be hired by the day — own crew, own
    // pace, no total agreed up front. Identical rule to _pmContractStats: with
    // no ceiling there is nothing to be remaining OF and nothing to be a
    // percentage OF, so those are inert zeros and `daily` tells every reader to
    // ignore them. Status stays Ongoing — an uncapped job is never "Completed"
    // by arithmetic, only by the owner closing it.
    if (_pmIsDaily(c)) return { agreed: 0, paid, remaining: 0, pct: 0, status: 'Ongoing', daily: true };
    const agreed = Number(c.agreedAmount) || 0;
    const remaining = agreed - paid;
    const pct = agreed > 0 ? (paid / agreed) * 100 : 0;
    let status = 'Ongoing';
    if (agreed > 0 && paid >= agreed) status = paid > agreed ? 'Over' : 'Completed';
    return { agreed, paid, remaining, pct, status, daily: false };
}

// ── Out Source add-row picker (shown for the 'both' category) ──
function _pmPopulateOutsourcePicker() {
    const sel = document.getElementById('pm-week-outsource');
    if (sel) {
        const cur = sel.value;
        sel.innerHTML = '<option value="">No, regular pay</option>'
            + _pmOutsourceContracts.map(c => {
                const st = _pmOcStats(c);
                // A daily job has no cap to be "left" of, so it states what it
                // has been paid instead — never a remainder against nothing.
                const tail = _fmt(st.daily ? st.paid : st.remaining) + (st.daily ? ' paid so far' : ' left');
                return '<option value="' + c.id + '">' + _esc(c.workerName || 'Vendor') + ' · ' + _esc(c.scope || 'job')
                    + ' (' + tail + ')</option>';
            }).join('');
        if (cur && _pmOutsourceContracts.some(c => c.id === cur)) sel.value = cur;
    }
    const dl = document.getElementById('pmOcWorkerNames');
    if (dl) dl.innerHTML = [...new Set(_pmOutsourceContracts.map(c => (c.workerName || '').trim()).filter(Boolean))]
        .map(n => '<option value="' + _esc(n) + '">').join('');
}
window.pmWeekOutsourceHint = function() {
    const sel = document.getElementById('pm-week-outsource');
    const hint = document.getElementById('pm-week-outsource-remaining');
    if (!sel || !hint) return;
    const c = _pmOutsourceContracts.find(x => x.id === sel.value);
    if (!c) { hint.style.display = 'none'; hint.innerHTML = ''; return; }
    const st = _pmOcStats(c);
    hint.style.display = '';
    // DAILY (0063): no cap, so no "left" and no over-cap warning — the honest
    // figure is what this vendor has been paid so far.
    if (st.daily) {
        hint.innerHTML = '<strong>' + _fmt(st.paid) + ' paid so far</strong>, paid by the day';
        return;
    }
    hint.innerHTML = st.remaining < 0
        ? '<strong class="pm-lc-neg">' + _fmt(Math.abs(st.remaining)) + ' over</strong> the ' + _fmt(st.agreed) + ' agreed'
        : '<strong>' + _fmt(st.remaining) + ' left</strong> of ' + _fmt(st.agreed) + ' agreed';
};

function _pmRenderOutsource() {
    const sumEl = document.getElementById('pm-outsource-summary');
    const body  = document.getElementById('pm-outsource-body');
    if (!body) return;
    const n = _pmOutsourceContracts.length;
    // DAILY jobs (migration 0063) are uncapped: their payments must not be
    // subtracted from a cap they were never drawn against, or "still to pay"
    // reads as a debt the owner does not have. Same split _pmRenderContracts
    // and the Contracts tab use.
    let totAgreed = 0, totPaidCap = 0, totPaidDay = 0;
    _pmOutsourceContracts.forEach(c => {
        const s = _pmOcStats(c);
        if (s.daily) { totPaidDay += s.paid; return; }
        totAgreed += s.agreed; totPaidCap += s.paid;
    });
    const totPaid = totPaidCap + totPaidDay;
    const totRem = totAgreed - totPaidCap;
    if (sumEl) sumEl.textContent = n
        ? (n + ' job' + (n === 1 ? '' : 's') + ' · ' + _fmt(totRem) + ' still to pay')
        : 'No contracts yet';
    if (!n) { body.innerHTML = '<div class="pm-lc-empty">No out source contracts yet. Click "＋ New Contract" to cap a subcontractor / supplier’s job. Then tag an Out Source entry to it when you log the day.</div>'; return; }

    const byW = {};
    _pmOutsourceContracts.forEach(c => { const w = (c.workerName || '—').trim() || '—'; (byW[w] = byW[w] || []).push(c); });
    const workerNames = Object.keys(byW).sort((a, b) => a.localeCompare(b));
    const totPct = totAgreed > 0 ? Math.min(100, (totPaidCap / totAgreed) * 100) : 0;

    const banner = '<div class="pm-lc-summary">'
        + '<div class="pm-lc-sum-left">'
        + '<div class="pm-lc-sum-cap">Across <b>' + workerNames.length + ' vendor' + (workerNames.length === 1 ? '' : 's')
        + '</b> and <b>' + n + ' job' + (n === 1 ? '' : 's') + '</b>, you still owe</div>'
        + '<div class="pm-lc-sum-big num">' + _fmt(totRem) + ' <span>of ' + _fmt(totAgreed) + ' agreed</span></div>'
        + '</div>'
        + '<div class="pm-lc-sum-right">'
        + '<div class="pm-lc-sum-bar"><div style="width:' + totPct.toFixed(0) + '%"></div></div>'
        + '<div class="pm-lc-sum-pct">' + totPct.toFixed(0) + '% paid so far</div>'
        + '</div></div>';

    const sections = workerNames.map(w => {
        const cs = byW[w].slice().sort((a, b) => (a.scope || '').localeCompare(b.scope || ''));
        const initial = (w.replace(/[^A-Za-z0-9]/g, '')[0] || '—').toUpperCase();
        const rows = cs.map(c => {
            const st = _pmOcStats(c);
            const v = _pmLcView(st);
            const typeLbl = c.payType === 'inhouse' ? 'In-house' : 'Pakyaw';
            const typeCls = c.payType === 'inhouse' ? 'pm-lc-type-inh' : 'pm-lc-type-pak';
            const overRow = st.status === 'Over' ? ' pm-lc-row-over' : '';
            return '<div class="pm-lc-row' + overRow + '" onclick="pmOcOpenLedger(\'' + c.id + '\')">'
                + '<div class="pm-lc-rmain">'
                + '<div class="pm-lc-rtitle"><span class="pm-lc-rscope">' + _esc(c.scope || 'Untitled job')
                + '</span><span class="pm-lc-type ' + typeCls + '">' + typeLbl + '</span></div>'
                + (v.done ? '' :
                    '<div class="pm-lc-rsent num' + (v.sentOver ? ' pm-lc-rsent-over' : '') + '">' + v.sentence + '</div>'
                    + '<div class="pm-lc-rbar"><div class="pm-lc-rbar-fill ' + v.barCls + '" style="width:' + v.barPct.toFixed(1) + '%"></div></div>')
                + '</div>'
                + (v.done
                    ? '<div class="pm-lc-rright"><div class="pm-lc-rstat ' + v.rCls + '">Completed</div></div>'
                    : '<div class="pm-lc-rright"><div class="pm-lc-ramt num ' + v.amtCls + '">' + v.rAmt + '</div>'
                    + '<div class="pm-lc-rstat ' + v.rCls + '">' + v.rLbl + '</div></div>')
                + '<svg class="pm-lc-rchev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>'
                + '</div>';
        }).join('');
        return '<div class="pm-lc-wsec">'
            + '<div class="pm-lc-whead2"><span class="pm-lc-avatar">' + _esc(initial) + '</span>'
            + '<span class="pm-lc-wname2">' + _esc(w) + '</span>'
            + '<span class="pm-lc-wjobs">· ' + cs.length + ' job' + (cs.length === 1 ? '' : 's') + '</span></div>'
            + rows + '</div>';
    }).join('');

    body.innerHTML = banner + sections;
}

// ── Contract shape (migration 0063) ────────────────────────
// The Out Source twin of _pmIsDailyMode / pmLcApplyShape. Two shapes only —
// Agreed total and Daily basis: an Out Source LUMPSUM exists (pmOpenMerge
// builds one), but it is never typed from scratch, so the modal offers what it
// can actually create and leaves a merged contract's `works` untouched.
function _pmOcIsDailyMode() {
    const r = document.querySelector('input[name="pmOcShape"]:checked');
    return !!r && r.value === 'daily';
}
window.pmOcApplyShape = function() {
    const daily = _pmOcIsDailyMode();
    // Hidden rather than disabled: a greyed cap field still reads as a number
    // somebody forgot to fill in. pmOcSave forces 0 rather than reading it.
    const amtStep = document.getElementById('pmOcAmountStep');
    if (amtStep) amtStep.style.display = daily ? 'none' : '';
    const note = document.getElementById('pmOcDailyNote');
    if (note) note.style.display = daily ? '' : 'none';
};
// Open the modal in whichever shape the contract was saved as (new = capped).
function _pmOcShapePopulate(c) {
    const shape = _pmIsDaily(c) ? 'daily' : 'fixed';
    const r = document.querySelector('input[name="pmOcShape"][value="' + shape + '"]');
    if (r) r.checked = true;
    window.pmOcApplyShape();
}

// ── Create / edit / raise cap / delete ─────────────────────
window.pmOcOpenNew = function() {
    if (!_pmActiveProject) { _pmToast('Open a project first.', true); return; }
    document.getElementById('pmOcId').value = '';
    document.getElementById('pmOcWorker').value = '';
    document.getElementById('pmOcScope').value = '';
    document.getElementById('pmOcAmount').value = '';
    document.getElementById('pmOcNotes').value = '';
    const pk = document.querySelector('input[name="pmOcPayType"][value="pakyaw"]'); if (pk) pk.checked = true;
    const t = document.getElementById('pmOcModalTitle'); if (t) t.textContent = 'New Out Source contract';
    _pmOcShapePopulate(null);          // resets to Agreed total, cap box shown
    _pmOcAgrPopulate(null);            // clear any PDF left picked by the last open
    _pmPopulateOutsourcePicker();
    _pmInputtedBy('pmOcModalTitle', null);   // 0147
    document.getElementById('pmOutsourceContractModal').style.display = 'flex';
    if (window.LaborContractUI) LaborContractUI.pmOc.opened(null);
};
window.pmOcOpenEdit = function(id) {
    const c = _pmOutsourceContracts.find(x => x.id === id); if (!c) return;
    document.getElementById('pmOcId').value = c.id;
    document.getElementById('pmOcWorker').value = c.workerName || '';
    document.getElementById('pmOcScope').value = c.scope || '';
    document.getElementById('pmOcAmount').value = c.agreedAmount ? Number(c.agreedAmount).toLocaleString('en-PH') : '';
    document.getElementById('pmOcNotes').value = c.notes || '';
    const r = document.querySelector('input[name="pmOcPayType"][value="' + (c.payType === 'inhouse' ? 'inhouse' : 'pakyaw') + '"]'); if (r) r.checked = true;
    const t = document.getElementById('pmOcModalTitle'); if (t) t.textContent = 'Edit Out Source contract';
    _pmOcShapePopulate(c);             // opens in whichever shape it was saved as
    _pmOcAgrPopulate(c);               // show the signed PDF this vendor already has
    _pmPopulateOutsourcePicker();
    _pmInputtedBy('pmOcModalTitle', c);   // 0147
    document.getElementById('pmOutsourceContractModal').style.display = 'flex';
    if (window.LaborContractUI) LaborContractUI.pmOc.opened(c);
};
window.pmOcSave = async function(e) {
    if (e) e.preventDefault();
    if (!_pmActiveProject) { _pmToast('No project selected.', true); return; }
    // Says what is missing, under its own question. The checks below stay as the last guard.
    if (window.LaborContractUI && !LaborContractUI.pmOc.ready()) return;
    const id = document.getElementById('pmOcId').value;
    const workerName = document.getElementById('pmOcWorker').value.trim();
    const scope = document.getElementById('pmOcScope').value.trim();
    // DAILY BASIS (migration 0063): uncapped. The amount box is hidden in this
    // mode, so whatever it still holds is stale — the cap is forced to 0 rather
    // than read, or switching a capped vendor to daily would quietly keep its
    // old ceiling.
    const daily = _pmOcIsDailyMode();
    const payBasis = daily ? 'daily' : 'fixed';
    const agreedAmount = daily ? 0
        : (parseFloat((document.getElementById('pmOcAmount').value || '').replace(/,/g, '')) || 0);
    const notes = document.getElementById('pmOcNotes').value.trim();
    const payType = (document.querySelector('input[name="pmOcPayType"]:checked') || {}).value || 'pakyaw';
    if (!workerName) { _pmToast('Enter the vendor / crew name.', true); return; }
    // The cap is required for every shape EXCEPT daily, which has none by
    // definition — the old unconditional guard is what made this impossible.
    if (!daily && agreedAmount <= 0) { _pmToast('Enter the total agreed price.', true); return; }
    showExpLoading('pmOcSaveBtn', true);   // a second press while the PDF uploads would save it twice
    try {
        // Out Source Agreement: upload a newly-picked PDF; keep an existing one;
        // clear when removed. Written ONLY when there is an actual agreement
        // action, exactly as the labor twin does — a plain contract save must not
        // touch the agreement columns, so saving still works on a database where
        // migration 0036 has not been applied.
        //
        // outsourceAgreements/ — NOT workerAgreements/. Same folder split
        // Project Control uses (LC_AGR_TPL in expenses-module.js): a vendor
        // subcontract must never be filed among the employee records.
        let agrFields = null;
        if (_pmOcAgrFile) {
            const safe = String(_pmOcAgrFile.name || 'agreement.pdf').replace(/[^\w.\-]+/g, '_');
            const ref  = storage.ref('outsourceAgreements/pm_' + _pmActiveProject.id + '_' + Date.now() + '_' + safe);
            await ref.put(_pmOcAgrFile);
            const url = await ref.getDownloadURL();
            agrFields = {
                agreementSigned    : true,
                agreementSignedAt  : new Date(),
                agreementSignature : workerName,
                agreementPdfUrl    : url,
                agreementPdfName   : _pmOcAgrFile.name || 'Vendor Subcontract.pdf'
            };
        } else if (id) {
            // Editing: only clear if this contract actually HAD an agreement and
            // the user removed it. A no-op edit never touches those columns.
            const exAgr = _pmOutsourceContracts.find(x => x.id === id);
            if (exAgr && (exAgr.agreementPdfUrl || exAgr.agreementSigned) && !_pmOcAgrUrl) {
                agrFields = { agreementSigned: false, agreementPdfUrl: '', agreementPdfName: '', agreementSignedAt: null };
            }
        }
        if (id) {
            const ex = _pmOutsourceContracts.find(x => x.id === id);
            const upd = { workerName, scope, agreedAmount, payType, notes, payBasis, category: 'outsource', updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
            if (ex && (Number(ex.agreedAmount) || 0) !== agreedAmount) {
                const h = Array.isArray(ex.capHistory) ? ex.capHistory.slice() : [];
                // Switching a capped job to daily drops the cap to 0 — recorded
                // as what it is, not as an "edited cap" of zero pesos.
                h.push({ amount: agreedAmount, at: new Date().toISOString(),
                         note: daily ? 'Switched to daily basis — no cap' : 'Edited cap' });
                upd.capHistory = h;
            }
            if (agrFields) Object.assign(upd, agrFields);
            await _pmOcCol().doc(id).update(upd);
        } else {
            await _pmOcCol().add({ workerName, scope, agreedAmount, payType, notes, payBasis, status: 'ongoing', category: 'outsource',
                capHistory: [{ amount: agreedAmount, at: new Date().toISOString(),
                               note: daily ? 'Daily basis — no cap' : 'Initial cap' }],
                ...(agrFields || {}),
                createdAt: firebase.firestore.FieldValue.serverTimestamp() });
        }
        pmCloseModal('pmOutsourceContractModal');
        _pmToast('Contract saved');
        await _pmLoadOutsourceContracts();
    } catch (err) { _pmToast('Error: ' + err.message, true); }
    finally { showExpLoading('pmOcSaveBtn', false); }
};
window.pmOcRaiseCap = async function(id) {
    const c = _pmOutsourceContracts.find(x => x.id === id); if (!c) return;
    // A daily job has no ceiling to raise. Writing one here would silently turn
    // it back into a capped contract while `payBasis` still said 'daily'.
    if (_pmIsDaily(c)) { _pmToast('This is a daily-basis job — there is no cap to raise. Edit it to set an agreed total.', true); return; }
    const cur = Number(c.agreedAmount) || 0;
    const input = prompt('Raise cap for ' + (c.workerName || 'vendor') + ' — ' + (c.scope || 'job')
        + '\nCurrent agreed: ' + _fmt(cur) + '\n\nEnter the NEW agreed amount:', cur);
    if (input === null) return;
    const next = parseFloat(String(input).replace(/,/g, '')) || 0;
    if (next <= 0) { _pmToast('Enter a valid amount.', true); return; }
    try {
        const h = Array.isArray(c.capHistory) ? c.capHistory.slice() : [];
        h.push({ amount: next, at: new Date().toISOString(), note: next >= cur ? 'Raised cap' : 'Lowered cap' });
        await _pmOcCol().doc(id).update({ agreedAmount: next, capHistory: h, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
        _pmToast('Cap updated');
        await _pmLoadOutsourceContracts();
    } catch (err) { _pmToast('Error: ' + err.message, true); }
};
window.pmOcDelete = async function(id) {
    const paid = _pmOcPaid(id);
    const msg = paid > 0
        ? 'This contract has ' + _fmt(paid) + ' in linked out source lines. Deleting it leaves those lines but un-caps them. Continue?'
        : 'Delete this out source contract?';
    if (!confirm(msg)) return;
    try {
        await _pmOcCol().doc(id).delete();
        _pmToast('Contract deleted');
        await _pmLoadOutsourceContracts();
    } catch (err) { _pmToast('Error: ' + err.message, true); }
};

// ── Per-contract ledger (the out source lines that drew it down) ─
let _pmOcLedgerId = null;
window.pmOcOpenLedger = function(id) {
    const c = _pmOutsourceContracts.find(x => x.id === id); if (!c) return;
    _pmOcLedgerId = id;
    const st = _pmOcStats(c);
    const v  = _pmLcView(st);
    const rows = [];
    (_pmWeekBills || []).forEach(b => (Array.isArray(b.entries) ? b.entries : []).forEach(e => {
        if (e.type === 'both' && e.contractId === id) rows.push({ date: b.weekEndingDate, details: e.details || 'Out source payment', amount: Number(e.amount) || 0 });
    }));
    rows.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

    const initial = ((c.workerName || '—').replace(/[^A-Za-z0-9]/g, '')[0] || '—').toUpperCase();
    const typeLbl = c.payType === 'inhouse' ? 'In-house' : 'Pakyaw';
    const titleEl = document.getElementById('pmOcLedgerTitle');
    if (titleEl) titleEl.innerHTML =
        '<span class="pm-lc-led-avatar">' + _esc(initial) + '</span>'
        + '<span class="pm-lc-led-htext"><span class="pm-lc-led-hname">' + _esc(c.workerName || 'Vendor') + ' — ' + _esc(c.scope || 'Contract')
        + '</span><span class="pm-lc-led-hsub">' + typeLbl + ' · payment history</span></span>';

    const fmtD = d => { try { return new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }); } catch (e) { return d || '—'; } };

    // DAILY (migration 0063): there is no cap, so the banner states paid-to-date
    // instead of a balance, and no "over agreed" can be claimed against nothing.
    let bigLbl = 'Still to pay on this job', bigVal = v.rAmt, subLine;
    if (st.daily)                  { bigLbl = 'Paid so far on this job'; subLine = 'Daily basis · no agreed total'; }
    else if (st.status === 'Over') { bigLbl = 'Over the agreed amount'; subLine = '' + _fmt(st.paid) + ' paid · ' + _fmt(st.paid - st.agreed) + ' more than ' + _fmt(st.agreed) + ' agreed'; }
    else if (st.status === 'Completed') { bigLbl = 'Fully paid — nothing left'; subLine = '' + _fmt(st.paid) + ' paid of ' + _fmt(st.agreed) + ' agreed · 100%'; }
    else { subLine = '' + _fmt(st.paid) + ' paid of ' + _fmt(st.agreed) + ' agreed · ' + st.pct.toFixed(0) + '%'; }
    const overCls = st.status === 'Over' ? ' pm-lc-led-banner-over' : '';

    // A capped job counts DOWN from its cap; a daily one counts UP, because
    // "left after" against a cap of zero would read as a growing debt.
    let running = st.daily ? 0 : st.agreed;
    const items = rows.map((r, i) => {
        running += st.daily ? r.amount : -r.amount;
        const last = i === rows.length - 1;
        return '<div class="pm-lc-tl-item">'
            + '<span class="pm-lc-tl-dot' + (last ? ' pm-lc-tl-dot-on' : '') + '"></span>'
            + '<div class="pm-lc-tl-row"><span class="pm-lc-tl-name">' + _esc(r.details) + '</span>'
            + '<span class="pm-lc-tl-amt num">' + _fmt(r.amount) + '</span></div>'
            + '<div class="pm-lc-tl-meta num' + (!st.daily && running < 0 ? ' pm-lc-neg' : (last ? ' pm-lc-tl-meta-on' : '')) + '">'
            + fmtD(r.date) + ' · ' + _fmt(running) + (st.daily ? ' paid to date' : ' left after') + '</div></div>';
    }).join('');
    const listHtml = rows.length
        ? '<div class="pm-lc-led-cnt">' + rows.length + ' payment' + (rows.length === 1 ? '' : 's') + '</div><div class="pm-lc-timeline">' + items + '</div>'
        : '<div class="pm-lc-empty">No payments yet. Tag a daily Out Source entry to this job to start counting it down.</div>';

    const body = document.getElementById('pmOcLedgerBody');
    if (body) body.innerHTML =
        '<div class="pm-lc-led-banner' + overCls + '">'
        + '<div class="pm-lc-led-lbl">' + bigLbl + '</div>'
        + '<div class="pm-lc-led-big num">' + bigVal + '</div>'
        + '<div class="pm-lc-led-pbar"><div class="' + v.barCls + '" style="width:' + v.barPct.toFixed(0) + '%"></div></div>'
        + '<div class="pm-lc-led-sub num">' + subLine + '</div></div>'
        + '<div class="pm-lc-led-list">' + listHtml + '</div>';
    document.getElementById('pmOutsourceLedgerModal').style.display = 'flex';
};
window.pmOcLedgerEdit  = function() { const id = _pmOcLedgerId; if (!id) return; pmCloseModal('pmOutsourceLedgerModal'); pmOcOpenEdit(id); };
window.pmOcLedgerRaise = function() { if (_pmOcLedgerId) pmOcRaiseCap(_pmOcLedgerId); };
window.pmOcLedgerDelete = async function() { const id = _pmOcLedgerId; if (!id) return; await pmOcDelete(id); if (!_pmOutsourceContracts.some(c => c.id === id)) pmCloseModal('pmOutsourceLedgerModal'); };
window.pmOcLedgerViewFiles = function() {
    if (!_pmOcLedgerId) return;
    const c = _pmOutsourceContracts.find(x => x.id === _pmOcLedgerId);
    if (!c) return;
    _pmContractFilesViewer(c, 'outsource', _pmOcLedgerId);
};

window.pmOcPrintSOA = function() {
    const c = _pmOutsourceContracts.find(x => x.id === _pmOcLedgerId);
    _pmPrintContractSOA(c, 'both');
};

window._pmAddFileMenu = function(btn, type) {
    const existing = document.getElementById('_pmAddFileDropdown');
    if (existing) { existing.remove(); return; }
    const uploadFn = type === 'lc' ? 'pmLcLedgerUpload' : 'pmOcLedgerUpload';
    const menu = document.createElement('div');
    menu.id = '_pmAddFileDropdown';
    menu.style.cssText = 'position:fixed;z-index:4000;background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,0.15);overflow:hidden;min-width:170px;';
    menu.innerHTML = `
        <label style="display:flex;align-items:center;gap:10px;padding:11px 16px;cursor:pointer;font:500 13px 'IBM Plex Sans';color:#111827;" onmouseover="this.style.background='#f3f4f6'" onmouseout="this.style.background=''">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            Upload from gallery
            <input type="file" accept="image/*,.pdf" style="display:none" onchange="menu.remove();${uploadFn}(this)">
        </label>
        <label style="display:flex;align-items:center;gap:10px;padding:11px 16px;cursor:pointer;font:500 13px 'IBM Plex Sans';color:#111827;border-top:1px solid #f3f4f6;" onmouseover="this.style.background='#f3f4f6'" onmouseout="this.style.background=''">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
            Take a photo
            <input type="file" accept="image/*" capture="environment" style="display:none" onchange="menu.remove();${uploadFn}(this)">
        </label>`;
    document.body.appendChild(menu);
    const r = btn.getBoundingClientRect();
    menu.style.top = (r.bottom + 6) + 'px';
    menu.style.left = r.left + 'px';
    const dismiss = e => { if (!menu.contains(e.target) && e.target !== btn) { menu.remove(); document.removeEventListener('click', dismiss, true); } };
    setTimeout(() => document.addEventListener('click', dismiss, true), 0);
};

function _pmContractFilesViewer(contract, type, contractId) {
    const files = (Array.isArray(contract.capHistory) ? contract.capHistory : []).filter(h => h.fileUrl);
    const col = type === 'labor' ? _pmLcCol() : _pmOcCol();
    const contracts = type === 'labor' ? _pmLaborContracts : _pmOutsourceContracts;
    const title = (contract.workerName || 'Contract') + ' — Uploaded Files';

    const isImg = url => /\.(jpg|jpeg|png|gif|webp)(\?|$)/i.test(url) || url.includes('image');

    function render() {
        const currentFiles = (Array.isArray(contract.capHistory) ? contract.capHistory : []).filter(h => h.fileUrl);
        const existing = document.getElementById('pmContractFilesModal');
        if (existing) existing.remove();

        const ov = document.createElement('div');
        ov.id = 'pmContractFilesModal';
        ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:2000;display:flex;align-items:center;justify-content:center;padding:16px;';
        ov.onclick = e => { if (e.target === ov) ov.remove(); };

        const noFiles = !currentFiles.length;
        const itemsHtml = noFiles
            ? '<div style="padding:32px;text-align:center;color:#9b9a94;font:400 13px \'IBM Plex Sans\';">No files uploaded yet.</div>'
            : currentFiles.map((h, i) => {
                const url = h.fileUrl;
                const name = h.fileName || ('File ' + (i + 1));
                const img = isImg(url);
                return `<div style="display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid #f0efec;">
                    ${ img
                        ? `<a href="${_esc(url)}" target="_blank" rel="noopener" title="Click to open full size" style="flex:none;display:block;cursor:pointer;">
                             <img src="${_esc(url)}" alt="${_esc(name)}" style="width:64px;height:64px;object-fit:cover;border-radius:8px;border:2px solid #e7e6e2;transition:border-color .15s;" onmouseover="this.style.borderColor='#157a52'" onmouseout="this.style.borderColor='#e7e6e2'">
                           </a>`
                        : `<a href="${_esc(url)}" target="_blank" rel="noopener" style="flex:none;width:64px;height:64px;border-radius:8px;border:1px solid #e7e6e2;background:#f9fafb;display:flex;align-items:center;justify-content:center;">
                             <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#6b7280" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                           </a>`
                    }
                    <div style="flex:1;min-width:0;">
                        <div style="font:600 13px 'IBM Plex Sans';color:#1c1c1a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${_esc(name)}</div>
                        <div style="font:400 11px 'IBM Plex Sans';color:#9b9a94;margin-top:2px;">${h.at ? new Date(h.at).toLocaleDateString('en-PH',{month:'short',day:'numeric',year:'numeric'}) : ''}</div>
                        ${ img ? '<div style="font:500 11px \'IBM Plex Sans\';color:#157a52;margin-top:2px;">Click image to open full size</div>' : '' }
                    </div>
                    <a href="${_esc(url)}" target="_blank" rel="noopener" style="flex:none;padding:6px 12px;border-radius:7px;border:1px solid #e7e6e2;background:#f9fafb;font:600 12px 'IBM Plex Sans';color:#374151;text-decoration:none;">Open</a>
                    <button data-url="${_esc(url)}" onclick="_pmContractFileRename('${_esc(contractId)}',this.dataset.url,'${type}')" style="flex:none;padding:6px 12px;border-radius:7px;border:1px solid #d1d5db;background:#f9fafb;font:600 12px 'IBM Plex Sans';color:#374151;cursor:pointer;">Edit</button>
                    <button data-url="${_esc(url)}" onclick="_pmContractFileDelete('${_esc(contractId)}',this.dataset.url,'${type}')" style="flex:none;padding:6px 12px;border-radius:7px;border:1px solid #fecaca;background:#fef2f2;font:600 12px 'IBM Plex Sans';color:#dc2626;cursor:pointer;">Delete</button>
                </div>`;
            }).join('');

        ov.innerHTML = `
            <div style="background:#fff;border-radius:16px;width:100%;max-width:520px;max-height:90vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,0.25);overflow:hidden;">
                <div style="display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid #e5e7eb;">
                    <div style="font:700 15px 'IBM Plex Sans';color:#111827;">${_esc(title)}</div>
                    <button onclick="document.getElementById('pmContractFilesModal').remove()" style="background:none;border:none;font-size:1.4rem;color:#9ca3af;cursor:pointer;line-height:1;">&times;</button>
                </div>
                <div style="overflow-y:auto;flex:1;">${itemsHtml}</div>
                <div style="padding:12px 16px;border-top:1px solid #e5e7eb;display:flex;justify-content:flex-end;">
                    <button onclick="document.getElementById('pmContractFilesModal').remove()" style="padding:8px 18px;border-radius:8px;border:1px solid #d1d5db;background:#f9fafb;color:#374151;font:600 13px 'IBM Plex Sans';cursor:pointer;">Close</button>
                </div>
            </div>`;
        document.body.appendChild(ov);
    }

    window._pmContractFileRename = function(cId, url, cType) {
        const arr = cType === 'labor' ? _pmLaborContracts : _pmOutsourceContracts;
        const obj = arr.find(x => x.id === cId);
        const entry = obj && Array.isArray(obj.capHistory) && obj.capHistory.find(h => h.fileUrl === url);
        const currentName = entry ? (entry.fileName || '') : '';
        const ren = document.createElement('div');
        ren.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.4);z-index:3000;display:flex;align-items:center;justify-content:center;padding:16px;';
        ren.innerHTML = `
            <div style="background:#fff;border-radius:14px;width:100%;max-width:340px;box-shadow:0 12px 40px rgba(0,0,0,0.2);overflow:hidden;">
                <div style="padding:20px 20px 8px;">
                    <div style="font:700 15px 'IBM Plex Sans';color:#111827;margin-bottom:6px;">Rename file</div>
                    <input id="pmCfRenameInput" value="${_esc(currentName)}" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #d1d5db;border-radius:8px;font:400 13px 'IBM Plex Sans';color:#111827;outline:none;">
                </div>
                <div style="display:flex;gap:8px;padding:16px 20px;justify-content:flex-end;">
                    <button id="pmCfRenCancel" style="padding:8px 18px;border-radius:8px;border:1px solid #d1d5db;background:#f9fafb;color:#374151;font:600 13px 'IBM Plex Sans';cursor:pointer;">Cancel</button>
                    <button id="pmCfRenSave" style="padding:8px 18px;border-radius:8px;border:none;background:#157a52;color:#fff;font:600 13px 'IBM Plex Sans';cursor:pointer;">Save</button>
                </div>
            </div>`;
        document.body.appendChild(ren);
        const input = ren.querySelector('#pmCfRenameInput');
        input.focus(); input.select();
        ren.querySelector('#pmCfRenCancel').onclick = () => ren.remove();
        ren.querySelector('#pmCfRenSave').onclick = async () => {
            const newName = input.value.trim();
            if (!newName) return;
            ren.remove();
            try {
                const c2 = cType === 'labor' ? _pmLcCol() : _pmOcCol();
                const snap = await c2.doc(cId).get();
                const data = snap.data() || {};
                const h = (Array.isArray(data.capHistory) ? data.capHistory : []).map(x => x.fileUrl === url ? { ...x, fileName: newName } : x);
                await c2.doc(cId).update({ capHistory: h, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
                const obj2 = arr.find(x => x.id === cId);
                if (obj2) obj2.capHistory = h;
                contract.capHistory = h;
                _pmToast('File renamed');
                render();
            } catch(e) { _pmToast('Rename failed: ' + e.message, true); }
        };
    };

    window._pmContractFileDelete = function(cId, url, cType) {
        const confirmEl = document.createElement('div');
        confirmEl.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.4);z-index:3000;display:flex;align-items:center;justify-content:center;padding:16px;';
        confirmEl.innerHTML = `
            <div style="background:#fff;border-radius:14px;width:100%;max-width:340px;box-shadow:0 12px 40px rgba(0,0,0,0.2);overflow:hidden;">
                <div style="padding:20px 20px 8px;">
                    <div style="font:700 15px 'IBM Plex Sans';color:#111827;margin-bottom:6px;">Delete file?</div>
                    <div style="font:400 13px 'IBM Plex Sans';color:#6b7280;">This cannot be undone.</div>
                </div>
                <div style="display:flex;gap:8px;padding:16px 20px;justify-content:flex-end;">
                    <button id="pmCfCancel" style="padding:8px 18px;border-radius:8px;border:1px solid #d1d5db;background:#f9fafb;color:#374151;font:600 13px 'IBM Plex Sans';cursor:pointer;">Cancel</button>
                    <button id="pmCfConfirm" style="padding:8px 18px;border-radius:8px;border:none;background:#dc2626;color:#fff;font:600 13px 'IBM Plex Sans';cursor:pointer;">Delete</button>
                </div>
            </div>`;
        document.body.appendChild(confirmEl);
        confirmEl.querySelector('#pmCfCancel').onclick = () => confirmEl.remove();
        confirmEl.querySelector('#pmCfConfirm').onclick = async () => {
            confirmEl.remove();
            try {
            const snap = await col.doc(cId).get();
            const data = snap.data() || {};
            const h = (Array.isArray(data.capHistory) ? data.capHistory : []).filter(x => x.fileUrl !== url);
            await col.doc(cId).update({ capHistory: h, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
            const arr = cType === 'labor' ? _pmLaborContracts : _pmOutsourceContracts;
            const obj = arr.find(x => x.id === cId);
            if (obj) obj.capHistory = h;
            contract.capHistory = h;
            _pmToast('File deleted');
            render();
        } catch(e) { _pmToast('Delete failed: ' + e.message, true); }
        };
    };

    render();
}

window.pmOcLedgerUpload = async function(input) {
    const file = input && input.files && input.files[0];
    if (!file || !_pmOcLedgerId) return;
    input.value = '';
    try {
        const ext  = (file.name.split('.').pop() || 'jpg').toLowerCase();
        const path = `outsourceContractFiles/${_pmActiveProject.id}/${_pmOcLedgerId}_${Date.now()}.${ext}`;
        const ref  = storage.ref(path);
        await ref.put(file);
        const url  = await ref.getDownloadURL();
        const snap = await _pmOcCol().doc(_pmOcLedgerId).get();
        const c = snap.data() || {};
        const h = Array.isArray(c.capHistory) ? c.capHistory.slice() : [];
        h.push({ fileUrl: url, fileName: file.name, at: new Date().toISOString(), note: 'File uploaded' });
        await _pmOcCol().doc(_pmOcLedgerId).update({ capHistory: h, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
        const oc = _pmOutsourceContracts.find(x => x.id === _pmOcLedgerId);
        if (oc) oc.capHistory = h;
        _pmToast('File uploaded');
        pmOcOpenLedger(_pmOcLedgerId);
    } catch(e) { _pmToast('Upload failed: ' + e.message, true); }
};

// ══════════════════════════════════════════════════════════
//  CONTRACTS TAB (merged Labor + Out Source, in-tab switch)
//  One "Contracts" tab with a Labor / Out Source segmented
//  toggle (green / purple themed). Rendered as a single HTML
//  string into #pm-contracts-root. Ported from the claude_design
//  project "Minimalist design enhancement" → Contracts Tab.dc.html.
// ══════════════════════════════════════════════════════════
let _pmContractSeg = 'labor';   // 'labor' | 'outsource'

async function _pmLoadContractsTab() {
    if (!_pmActiveProject) { _pmLaborContracts = []; _pmOutsourceContracts = []; _pmWeekBills = []; _pmRenderContractsTab(); return; }
    try {
        const snap = await db.collection('constructionProjects')
            .doc(_pmActiveProject.id)
            .collection('weeklyBills')
            .orderBy('weekEndingDate', 'desc')
            .get();
        _pmWeekBills = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) { console.warn('PM contracts tab bills:', e.message); }
    // Load both contract sets (each also repopulates its Daily Expenses picker).
    await _pmLoadLaborContracts();
    await _pmLoadOutsourceContracts();
    _pmRenderContractsTab();
}

window.pmContractSeg = function(seg) {
    _pmContractSeg = (seg === 'outsource') ? 'outsource' : 'labor';
    _pmRenderContractsTab();
};

function _pmRenderContractsTab() {
    const root = document.getElementById('pm-contracts-root');
    if (!root) return;
    const isLabor = _pmContractSeg !== 'outsource';
    const list    = isLabor ? _pmLaborContracts : _pmOutsourceContracts;
    const statOf  = isLabor ? _pmContractStats : _pmOcStats;
    const laborN  = _pmLaborContracts.length, outN = _pmOutsourceContracts.length;

    // total count badge on the Contracts tab button (design shows it)
    const tabBtn = document.getElementById('pm-ws-tab-contracts');
    if (tabBtn) tabBtn.innerHTML = 'Contracts' + ((laborN + outN) > 0
        ? ' <span style="font-size:10.5px;font-weight:700;color:#157a52;background:#eaf4ef;border-radius:20px;padding:1px 7px;">' + (laborN + outN) + '</span>' : '');

    const t = isLabor
        ? { accent: '#157a52', accentDark: '#0f6342', soft: '#eaf4ef', bannerBg: '#f4f9f6', bannerBorder: '#d8ebe1', barTrack: '#e3efe8' }
        : { accent: '#7a5bb5', accentDark: '#5b3f96', soft: '#efeaf8', bannerBg: '#f7f3fc', bannerBorder: '#e4dbf3', barTrack: '#ece4f6' };

    // group by worker / vendor
    const byW = {};
    list.forEach(c => { const w = (c.workerName || '—').trim() || '—'; (byW[w] = byW[w] || []).push(c); });
    const names = Object.keys(byW).sort((a, b) => a.localeCompare(b));

    // Same rule as the worker cards below: DAILY jobs (migration 0063) are
    // uncapped, so their payments must not be subtracted from a cap they were
    // never drawn against. "You still owe" is the CAPPED balance; daily spend is
    // reported beside it, never inside it.
    let totAgreed = 0, totPaidCap = 0, totPaidDay = 0;
    list.forEach(c => {
        const s = statOf(c);
        if (s.daily) { totPaidDay += s.paid; return; }
        totAgreed += s.agreed; totPaidCap += s.paid;
    });
    const totPaid = totPaidCap + totPaidDay;
    const totRem = totAgreed - totPaidCap;
    const totPct = totAgreed > 0 ? Math.round((totPaidCap / totAgreed) * 100) : 0;

    const newFn      = isLabor ? 'pmLcOpenNew()' : 'pmOcOpenNew()';
    const ledgerFn   = isLabor ? 'pmLcOpenLedger' : 'pmOcOpenLedger';
    const newBtnLbl  = isLabor ? 'New Labor contract' : 'New Out Source contract';
    const workersLbl = names.length + ' ' + (isLabor ? 'worker' : 'vendor') + (names.length === 1 ? '' : 's');
    const jobsLbl    = list.length + ' job' + (list.length === 1 ? '' : 's');

    // segmented switch styling
    const segOn  = (active, theme) => active
        ? ('background:' + theme.soft + ';border:1.5px solid ' + theme.accent + ';color:' + theme.accentDark + ';')
        : ('background:transparent;border:1.5px solid transparent;color:#7c7b75;');
    const lab = segOn(isLabor, { soft:'#eaf4ef', accent:'#157a52', accentDark:'#0f6342' });
    const out = segOn(!isLabor, { soft:'#efeaf8', accent:'#7a5bb5', accentDark:'#5b3f96' });

    // ── Worker card + numbered job cards ──────────────────────────────
    // Layout ported from Project Control's Unified Worker Ledger (the .lc2-*
    // block in portal-app.compiled.js): each worker/vendor is one collapsible
    // card carrying their combined balance, and every job under them is its own
    // numbered card. BEHAVIOUR IS UNCHANGED — Project Control expands a job
    // inline to a payments table, whereas here a job still opens PM's own
    // Contract Ledger modal, which is where all of this module's actions live.
    const entryType = isLabor ? 'labor' : 'both';
    const chev = (cls) => '<svg class="' + cls + '" width="16" height="16" viewBox="0 0 24 24" fill="none"'
        + ' stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';

    // One badge convention for both the worker header and the job cards, so a
    // card and the rows inside it can never disagree about what "done" means.
    const badgeOf = (st, ongoingLbl) => {
        // DAILY (0063) has no cap, so it has no percentage OF anything — the
        // badge said "0% · In progress", which reads as no progress rather than
        // no ceiling. Every other figure on these cards already branches on the
        // flag; this was the one left stating arithmetic on nothing.
        if (st.daily)                  return { cls: 'pm-lcx-badge-on', lbl: 'Daily basis' };
        if (st.status === 'Over')      return { cls: 'pm-lcx-badge-over', lbl: 'Over cap' };
        if (st.status === 'Completed') return { cls: 'pm-lcx-badge-done', lbl: 'Completed' };
        return { cls: 'pm-lcx-badge-on', lbl: st.pct.toFixed(0) + '% · ' + ongoingLbl };
    };

    const jobHtml = (c, i) => {
        const st  = statOf(c);
        const bdg = badgeOf(st, 'In progress');
        const nPay = _pmContractPayCount(c.id, entryType);
        const over = st.remaining < 0;
        // A LUMPSUM contract (migration 0062) is ONE row standing for several
        // works. The count leads the caption because that is what makes this card
        // different from the ones beside it; the works themselves are listed in
        // the Contract Ledger this row opens.
        const works = _pmWorksList(c);
        const wLead = works.length ? works.length + ' work' + (works.length === 1 ? '' : 's') + ' · ' : '';
        // Closed, this line IS the balance — same caption Project Control uses.
        // DAILY (0063) is uncapped: "paid of <cap>" would state a ceiling that
        // does not exist, and "Still to pay" would claim a balance nobody agreed.
        const sub = wLead + nPay + ' payment' + (nPay === 1 ? '' : 's')
            + ' · ' + (st.daily ? _fmt(st.paid) + ' paid · no agreed total'
                                 : _fmt(st.paid) + ' paid of ' + _fmt(st.agreed));
        return '<div class="pm-lcx-job" onclick="' + ledgerFn + '(\'' + c.id + '\')">'
            + '<span class="pm-lcx-num">' + (i + 1) + '</span>'
            + '<div class="pm-lcx-job-id">'
            + '<div class="pm-lcx-job-name"><span class="pm-lcx-job-t">' + _esc(c.scope || 'Untitled job') + '</span>'
            + (works.length ? '<span class="pm-lcx-lump" title="One capped agreement covering '
                + works.length + ' works — paid as a single stream">Lumpsum</span>' : '')
            + (st.daily ? '<span class="pm-lcx-lump pm-lcx-daily" title="No agreed total — paid per day, '
                + 'tagged on its own">Daily</span>' : '')
            + '</div>'
            + '<div class="pm-lcx-job-sub num">' + sub + '</div>'
            + '</div>'
            + '<div class="pm-lcx-job-rem">'
            + '<div class="pm-lcx-rem-lbl">' + (st.daily ? 'Paid so far' : (over ? 'Over by' : 'Still to pay')) + '</div>'
            + '<div class="pm-lcx-job-rem-val num' + (over && !st.daily ? ' neg' : '') + '">'
            + _fmt(st.daily ? st.paid : Math.abs(st.remaining)) + '</div>'
            + '</div>'
            + '<span class="pm-lcx-badge ' + bdg.cls + '">' + bdg.lbl + '</span>'
            + chev('pm-lcx-job-chev')
            + '</div>';
    };

    const sectionsHtml = names.length ? names.map(name => {
        const cs = byW[name].slice().sort((a, b) => (a.scope || '').localeCompare(b.scope || ''));
        const initial = (name.replace(/[^A-Za-z0-9]/g, '')[0] || '—').toUpperCase();
        // The worker's own roll-up is the SUM of their jobs — never re-derived
        // from the entries, so a card and its rows always agree.
        //
        // CAPPED and DAILY jobs are summed APART (migration 0063). A daily job
        // contributes an agreed of 0 but a real paid, so folding it into one
        // total would subtract its payments from a cap they were never drawn
        // against — a worker on one 50,000 pakyaw job plus a daily hire paid
        // 20,000 would read as "Over by 20,000" against a cap they had not
        // touched. The balance is therefore the CAPPED jobs' balance, and the
        // daily spend is stated beside it rather than inside it.
        const capped   = cs.filter(c => !statOf(c).daily);
        const dailies  = cs.filter(c =>  statOf(c).daily);
        const wAgreed  = capped.reduce((s, c) => s + statOf(c).agreed, 0);
        const wPaidCap = capped.reduce((s, c) => s + statOf(c).paid, 0);
        const wPaidDay = dailies.reduce((s, c) => s + statOf(c).paid, 0);
        const wPaid    = wPaidCap + wPaidDay;          // what the worker got, all in
        const allDaily = capped.length === 0 && dailies.length > 0;
        const wRem     = wAgreed - wPaidCap;
        const wPct     = wAgreed > 0 ? (wPaidCap / wAgreed) * 100 : 0;
        // `daily` only when EVERY job under this worker is uncapped — a mixed
        // card still has a real cap to report a percentage of.
        const wSt      = { pct: wPct, daily: allDaily,
                           status: wAgreed > 0 && wPaidCap >= wAgreed ? (wPaidCap > wAgreed ? 'Over' : 'Completed') : 'Ongoing' };
        const bdg      = badgeOf(wSt, 'Ongoing');
        const over     = !allDaily && wRem < 0;
        // Pay type is a per-job field; it only belongs on the header when every
        // job under this worker agrees, otherwise the header would state one
        // job's terms as if they covered all of them.
        const types   = [...new Set(cs.map(c => c.payType === 'inhouse' ? 'In-house' : 'Pakyaw'))];
        const typeLbl = types.length === 1 ? types[0] : 'Mixed';
        // First name only, matching Project Control's "Jobs agreed with Francis".
        const first   = String(name).trim().split(/\s+/)[0] || name;
        // ONE agreement per worker/vendor, covering every job in this card: the
        // scope lists them all and the agreed amount is this header’s total.
        // BOTH kinds get one (owner's call, 2026-09-05) — a vendor's is the Out
        // Source agreement, a worker's the employee manual.
        //
        // The button no longer waits for an ATTACHED PDF: _pmOpenWorkerAgreement
        // falls back to the global blank template, so a card with no signed copy
        // yet still prints a sheet to sign. A job carrying an attached PDF is
        // still preferred as the base, which is why it is looked up first.
        const agrJob  = cs.find(c => c.agreementPdfUrl && String(c.agreementPdfUrl).trim()) || cs[0] || null;
        return '<div class="pm-lcx-acc open">'
            + '<div class="pm-lcx-head" onclick="pmLcxToggle(this)">'
            + '<span class="pm-lcx-av">' + _esc(initial) + '</span>'
            + '<div class="pm-lcx-id">'
            + '<div class="pm-lcx-name">' + _esc(name) + '</div>'
            + '<div class="pm-lcx-role">— <span class="pm-lcx-type">' + _esc(typeLbl) + '</span></div>'
            + '</div>'
            + '<div class="pm-lcx-mid">'
            + '<div class="pm-lcx-bar"><div class="pm-lcx-bar-fill" style="width:'
            + (allDaily ? '0.0' : Math.min(100, Math.max(0, wPct)).toFixed(1)) + '%"></div></div>'
            + '<div class="pm-lcx-cap num">'
            + (allDaily
                ? _fmt(wPaid) + ' paid · no agreed total'
                : _fmt(wPaidCap) + ' paid of ' + _fmt(wAgreed)
                  // Mixed card: the daily spend is named, never folded into the cap.
                  + (wPaidDay > 0 ? ' · +' + _fmt(wPaidDay) + ' daily' : ''))
            + ' · ' + cs.length + ' job' + (cs.length === 1 ? '' : 's') + '</div>'
            + '</div>'
            + '<div class="pm-lcx-rem">'
            + '<div class="pm-lcx-rem-lbl">' + (allDaily ? 'Paid so far' : (over ? 'Over by' : 'Still to pay')) + '</div>'
            + '<div class="pm-lcx-rem-val num' + (over ? ' neg' : '') + '">'
            + _fmt(allDaily ? wPaid : Math.abs(wRem)) + '</div>'
            + '</div>'
            + '<span class="pm-lcx-badge ' + bdg.cls + '">' + bdg.lbl + '</span>'
            // PM is paid through the daily entries, so "Pay" hands the user to
            // the Daily Expenses tab rather than opening a modal of its own.
            + (agrJob ? '<button type="button" class="pm-lcx-agr" onclick="event.stopPropagation();pmLcxWorkerAgreement(' + "'" + agrJob.id + "'" + ');" title="Open ' + _esc(name) + '’s ' + (isLabor ? 'work agreement' : 'Out Source agreement') + ' — all ' + cs.length + ' job' + (cs.length === 1 ? '' : 's') + ', ' + _fmt(wAgreed) + ' total">Agreement</button>' : '')
            // Collapse this worker's separate jobs into ONE lumpsum contract
            // (migration 0062). Only where it means something — two or more jobs.
            // The worker name rides in a DATA ATTRIBUTE, never interpolated into
            // the onclick as a JS string literal. _esc turns an apostrophe into
            // &#39;, and the browser decodes entities BEFORE the JS engine parses
            // the handler — so "O'Brien" spliced into a quoted argument becomes
            // pmOpenMerge('O'Brien', …), a syntax error that silently kills the
            // button, and a crafted name would run as code. Reading it back with
            // this.dataset keeps the value data the whole way. Every other inline
            // handler here passes a contract UUID, which has no such hazard.
            + (cs.length > 1 ? '<button type="button" class="pm-lcx-merge"'
                + ' data-worker="' + _esc(name) + '" data-seg="' + (isLabor ? 'labor' : 'outsource') + '"'
                + ' onclick="event.stopPropagation();pmOpenMerge(this.dataset.worker,this.dataset.seg);"'
                + ' title="Combine ' + _esc(name) + '’s ' + cs.length + ' jobs into one lumpsum contract — '
                + _fmt(wAgreed) + ' under a single cap, paid once instead of split ' + cs.length + ' ways">Merge</button>' : '')
            + '<button type="button" class="pm-lcx-pay" onclick="event.stopPropagation();pmWsTab(\'week\');" title="Record a payment as a daily entry">＋ Pay</button>'
            + chev('pm-lcx-chev')
            + '</div>'
            + '<div class="pm-lcx-body">'
            + '<div class="pm-lcx-jobs-head">'
            + '<div class="pm-lcx-jobs-lbl">Jobs agreed with ' + _esc(first) + ' — ' + cs.length + '</div>'
            + (cs.length > 1 ? '<div class="pm-lcx-jobs-hint">Tap a job to open it</div>' : '')
            + '</div>'
            + cs.map(jobHtml).join('')
            + '</div></div>';
    }).join('') : ('<div style="padding:34px 6px;text-align:center;color:#9b9a94;font-size:13.5px;">No ' + (isLabor ? 'labor' : 'out source') + ' contracts yet. Click “＋ ' + newBtnLbl + '” to cap a ' + (isLabor ? 'worker’s' : 'vendor’s') + ' job — then tag a daily ' + (isLabor ? 'Labor' : 'Out Source') + ' entry to it.</div>');

    root.innerHTML =
        '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:18px;">'
        + '<div><div style="font-size:22px;font-weight:700;color:#1c1c1a;letter-spacing:-0.01em;">Contracts</div>'
        + '<div style="font-size:13px;color:#8a8983;margin-top:3px;">In-house labor and outsourced jobs — both capped agreements, paid through your daily entries.</div></div>'
        + '<div style="display:flex;gap:10px;flex:none;">'
        + '<button type="button" onclick="pmPrintAllContracts()" style="flex:none;background:#fff;color:#3a3a36;border:1.5px solid #d8d7d0;border-radius:9px;padding:10px 16px;font-size:12.5px;font-weight:700;cursor:pointer;white-space:nowrap;font-family:inherit;display:inline-flex;align-items:center;gap:7px;" title="Print every Labor and Out Source contract">'
        + '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>'
        + ' Print all contracts</button>'
        + '<button type="button" onclick="' + newFn + '" style="flex:none;background:' + t.accent + ';color:#fff;border:none;border-radius:9px;padding:10px 16px;font-size:12.5px;font-weight:700;cursor:pointer;white-space:nowrap;font-family:inherit;transition:filter .15s;" onmouseover="this.style.filter=\'brightness(1.08)\'" onmouseout="this.style.filter=\'\'">＋ ' + newBtnLbl + '</button>'
        + '</div>'
        + '</div>'
        // segmented switch
        + '<div style="display:flex;gap:8px;background:#f6f5f2;border:1px solid #ecebe6;border-radius:13px;padding:5px;margin-bottom:6px;max-width:480px;">'
        + '<button type="button" onclick="pmContractSeg(\'labor\')" style="flex:1;display:flex;align-items:center;justify-content:center;gap:8px;border-radius:10px;padding:11px;cursor:pointer;font-size:13.5px;font-weight:700;font-family:inherit;transition:all .15s;' + lab + '">'
        + '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/></svg>'
        + 'Labor <span style="font-size:11px;font-weight:700;opacity:.85;background:rgba(0,0,0,.06);border-radius:20px;padding:1px 7px;">' + laborN + '</span></button>'
        + '<button type="button" onclick="pmContractSeg(\'outsource\')" style="flex:1;display:flex;align-items:center;justify-content:center;gap:8px;border-radius:10px;padding:11px;cursor:pointer;font-size:13.5px;font-weight:700;font-family:inherit;transition:all .15s;' + out + '">'
        + '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/></svg>'
        + 'Out Source <span style="font-size:11px;font-weight:700;opacity:.85;background:rgba(0,0,0,.06);border-radius:20px;padding:1px 7px;">' + outN + '</span></button>'
        + '</div>'
        // summary banner
        + '<div style="margin:16px 0 4px;background:' + t.bannerBg + ';border:1px solid ' + t.bannerBorder + ';border-radius:12px;padding:15px 18px;display:flex;align-items:center;gap:20px;flex-wrap:wrap;">'
        + '<div style="flex:1;min-width:220px;">'
        + '<div style="font-size:13px;color:#3a3a36;">Across <b style="color:#1c1c1a;">' + workersLbl + '</b> and <b style="color:#1c1c1a;">' + jobsLbl + '</b>, you still owe</div>'
        + '<div style="font-size:26px;font-weight:700;color:' + t.accentDark + ';margin-top:2px;">' + _fmt(totRem) + ' <span style="font-size:13px;font-weight:500;color:#8a8983;">of ' + _fmt(totAgreed) + ' agreed</span></div>'
        + '</div>'
        + '<div style="flex:none;width:180px;">'
        + '<div style="height:10px;background:' + t.barTrack + ';border-radius:6px;overflow:hidden;"><div style="height:100%;border-radius:6px;background:' + t.accent + ';width:' + totPct + '%;"></div></div>'
        + '<div style="font-size:11.5px;font-weight:600;color:' + t.accentDark + ';margin-top:6px;text-align:right;">' + totPct + '% paid so far</div>'
        + '</div></div>'
        // Worker cards. The segment's accent rides in as CSS variables so the
        // one .pm-lcx-* stylesheet serves both Labor (green) and Out Source
        // (purple) without a duplicate themed copy of every rule.
        + '<div class="pm-lcx-wrap" style="--lcx-accent:' + t.accent + ';--lcx-accent-dark:' + t.accentDark
        + ';--lcx-soft:' + t.soft + ';--lcx-track:' + t.barTrack + ';">'
        + sectionsHtml
        + '</div>';
}

// Collapse / expand one worker card. Presentation only — the jobs inside keep
// opening the Contract Ledger modal exactly as before.
window.pmLcxToggle = function(headEl) {
    const acc = headEl && headEl.closest('.pm-lcx-acc');
    if (acc) acc.classList.toggle('open');
};

// Print every Labor AND Out Source contract together (both sections, all
// workers/vendors) — the "Contracts" tab only ever shows one segment at a
// time on screen, but the printed record should be the whole picture.
// Same document design as the Worker Statement of Account (printWorkerLaborSOA
// in invoice-module.js): navy header + title block, bill-row, black-underline
// items table, right-aligned totals box — this is that same family of document.
window.pmPrintAllContracts = function() {
    if (!_pmActiveProject) { _pmToast('Open a project first.', true); return; }
    const esc = _esc;
    const fmt = n => '&#8369;&nbsp;' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const rowsFor = (list, statOf) => {
        const byW = {};
        list.forEach(c => { const w = (c.workerName || '—').trim() || '—'; (byW[w] = byW[w] || []).push(c); });
        const names = Object.keys(byW).sort((a, b) => a.localeCompare(b));
        let n = 0;
        return names.map(name => byW[name].slice().sort((a, b) => (a.scope || '').localeCompare(b.scope || '')).map(c => {
            n++;
            const st = statOf(c);
            const typeLbl = c.payType === 'inhouse' ? 'In-house' : 'Pakyaw';
            // DAILY (migration 0063) has no cap: printing ₱0.00 agreed with
            // ₱0.00 remaining beside it states a ceiling nobody agreed to, and
            // "0% paid" against it is arithmetic on nothing.
            const statusLbl = st.daily ? 'Daily basis'
                : st.status === 'Over' ? 'Over cap' : st.status === 'Completed' ? 'Completed' : st.pct.toFixed(0) + '% paid';
            // A lumpsum row stands for several works, so the Job cell names them
            // underneath the title. One row, one agreed amount — the works get NO
            // figures of their own, because the contract has only the one cap.
            const works = _pmWorksList(c);
            const jobCell = esc(c.scope || 'Untitled job') + (works.length
                ? '<div style="font-size:9.5px;color:#6b7280;margin-top:3px;line-height:1.55;">'
                    + works.map((wk, wi) => (wi + 1) + ') ' + esc(wk)).join('<br>') + '</div>'
                : '');
            return `<tr>
                <td style="text-align:center;">${n}</td>
                <td>${esc(name)}</td>
                <td>${jobCell}</td>
                <td>${esc(typeLbl)}</td>
                <td style="text-align:right;">${st.daily ? '—' : fmt(st.agreed)}</td>
                <td style="text-align:right;">${fmt(st.paid)}</td>
                <td style="text-align:right;font-weight:600;">${st.daily ? '—' : (st.remaining < 0 ? '−' : '') + fmt(Math.abs(st.remaining))}</td>
                <td>${esc(statusLbl)}</td>
            </tr>`;
        }).join('')).join('');
    };

    const laborRows     = rowsFor(_pmLaborContracts, _pmContractStats);
    const outsourceRows = rowsFor(_pmOutsourceContracts, _pmOcStats);
    const allContracts  = [..._pmLaborContracts.map(c => ({ c, s: _pmContractStats(c) })), ..._pmOutsourceContracts.map(c => ({ c, s: _pmOcStats(c) }))];
    const grandAgreed = allContracts.reduce((s, x) => s + x.s.agreed, 0);
    const grandPaid   = allContracts.reduce((s, x) => s + x.s.paid, 0);

    const sectionTable = (title, rows, count) => !count ? '' : `
      <div class="lc-sec-title">${esc(title)} <span>${count} job${count === 1 ? '' : 's'}</span></div>
      <table class="items">
        <thead><tr>
          <th style="width:26px;">#</th>
          <th>Worker / Vendor</th>
          <th>Job</th>
          <th style="width:80px;">Type</th>
          <th style="width:110px;text-align:right;">Agreed</th>
          <th style="width:110px;text-align:right;">Paid</th>
          <th style="width:110px;text-align:right;">Remaining</th>
          <th style="width:100px;">Status</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>`;

    const body = sectionTable('Labor', laborRows, _pmLaborContracts.length)
               + sectionTable('Out Source', outsourceRows, _pmOutsourceContracts.length);

    const projectLbl = _pmActiveProject.projectName || _pmActiveProject.clientName || 'Project';
    const today = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
    const bizName = "DAC's Building Design Services";
    const bizAddr = _pmActiveProject.address || '';

    const w = window.open('', '_blank', 'width=900,height=1100');
    if (!w) { alert('Please allow pop-ups to print the contracts list.'); return; }
    w.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Contracts — ${esc(projectLbl)}</title>
<style>
* { box-sizing:border-box; margin:0; padding:0; }
body { font-family:Arial,Helvetica,sans-serif; font-size:13px; color:#1a1a1a; background:#f5f5f5; -webkit-font-smoothing:antialiased; }
.page { width:210mm; min-height:297mm; margin:24px auto; padding:24mm 22mm 20mm; background:#fff; box-shadow:0 2px 16px rgba(0,0,0,.10); }
.inv-header { display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:44px; padding-bottom:26px; border-bottom:3px solid #1e3a5f; }
.inv-logo { display:block; height:72px; width:auto; max-width:180px; object-fit:contain; margin-bottom:16px; mix-blend-mode:multiply; }
.inv-biz h1 { font-size:21px; font-weight:800; color:#1a1a2e; letter-spacing:.3px; line-height:1.3; }
.inv-biz p  { font-size:12px; color:#666; margin-top:11px; line-height:1.8; letter-spacing:.2px; }
.inv-title-block { text-align:right; }
.inv-title-block h2 { font-size:23px; font-weight:800; color:#1e3a5f; letter-spacing:3px; line-height:1.2; }
.inv-title-block .inv-sub { font-size:12px; font-weight:600; color:#7c3aed; margin-top:8px; letter-spacing:1px; }
.inv-meta { margin-top:14px; font-size:12px; color:#555; line-height:2.1; letter-spacing:.3px; }
.inv-meta strong { color:#1a1a1a; }
.bill-row { display:flex; gap:48px; margin-bottom:34px; padding:6px 0 24px; border-bottom:1px solid #e5e7eb; }
.bill-to h4 { font-size:9.5px; font-weight:700; color:#9ca3af; letter-spacing:2.5px; text-transform:uppercase; margin-bottom:10px; }
.bill-to .name { font-size:16px; font-weight:700; color:#1a1a2e; margin-bottom:6px; letter-spacing:.2px; }
.bill-to p { font-size:12px; color:#666; line-height:1.6; letter-spacing:.3px; }
.lc-sec-title { font-size:11px; font-weight:700; color:#1e3a5f; letter-spacing:1.5px; text-transform:uppercase; margin:26px 0 10px; }
.lc-sec-title span { font-size:11px; font-weight:500; color:#9ca3af; letter-spacing:.3px; text-transform:none; }
table.items { width:100%; border-collapse:collapse; margin-bottom:8px; }
table.items thead tr { background:#fff; color:#1a1a1a; border-bottom:2px solid #1a1a1a; }
table.items thead th { padding:11px 10px; font-size:10px; font-weight:700; text-align:left; letter-spacing:1px; text-transform:uppercase; color:#555; }
table.items tbody tr { border-bottom:1px solid #eef0f2; }
table.items tbody td { padding:12px 10px; vertical-align:middle; font-size:12px; letter-spacing:.2px; }
.totals-wrap { display:flex; justify-content:flex-end; margin:22px 0 32px; }
table.totals { width:340px; border-collapse:collapse; font-size:13px; }
table.totals td { padding:10px 14px; letter-spacing:.3px; }
table.totals td:first-child { color:#666; }
table.totals td:last-child { text-align:right; font-weight:600; color:#1a1a1a; }
table.totals tr.grand td { font-size:16px; font-weight:800; color:#1a1a1a; background:#fff; border-top:2px solid #1a1a1a; border-bottom:2px solid #1a1a1a; padding:15px 14px; letter-spacing:.6px; }
.sig-row { display:flex; justify-content:space-between; margin-top:60px; }
.sig-block { text-align:center; width:190px; }
.sig-line { border-top:1px solid #374151; padding-top:9px; font-size:11px; color:#666; letter-spacing:.3px; }
.footer { text-align:center; margin-top:44px; font-size:9.5px; color:#b0b4bb; border-top:1px solid #eef0f2; padding-top:14px; letter-spacing:.5px; }
@media print { body{background:#fff;} .page{margin:0;box-shadow:none;padding:16mm 14mm;width:100%;} @page{size:A4 landscape;margin:8mm;} }
</style>
</head>
<body>
<div class="page">
  <div class="inv-header">
    <div class="inv-biz">
      <img class="inv-logo" src="${window.location.origin}/assets/images/DACS-TRANSPARENT.png" alt="DAC's Logo" onerror="this.style.display='none'">
      <h1>${esc(bizName)}</h1>
      <p>${esc(bizAddr)}</p>
    </div>
    <div class="inv-title-block">
      <h2>CONTRACTS</h2>
      <div class="inv-sub">Labor &amp; Out Source</div>
      <div class="inv-meta">
        Date: <strong>${esc(today)}</strong>
      </div>
    </div>
  </div>
  <div class="bill-row">
    <div class="bill-to">
      <h4>Project</h4>
      <div class="name">${esc(projectLbl)}</div>
      <p>${esc(_pmActiveProject.clientName || '')}</p>
    </div>
  </div>
  ${body || '<div style="padding:30px 0;color:#9ca3af;">No contracts yet.</div>'}
  <div class="totals-wrap">
    <table class="totals">
      <tr><td>Total Jobs</td><td>${allContracts.length}</td></tr>
      <tr><td>Total Paid</td><td>${fmt(grandPaid)}</td></tr>
      <tr class="grand"><td>TOTAL AGREED</td><td>${fmt(grandAgreed)}</td></tr>
    </table>
  </div>
  <div class="sig-row">
    <div class="sig-block"><div class="sig-line">Prepared by</div></div>
    <div class="sig-block"><div class="sig-line">Reviewed by</div></div>
    <div class="sig-block"><div class="sig-line">Approved by</div></div>
  </div>
  <div class="footer">${esc(bizName)} &bull; ${esc(bizAddr)}</div>
</div>
${window.dacsStatementPrintScript()}
</body>
</html>`);
    w.document.close();
};

// ══════════════════════════════════════════════════════════
// PROJECT MANAGEMENT — REPORTS DASHBOARD
// Mirrors Project Control's Reports (expenses-module.js:
// initReportsDashboard/loadRptData/renderReportsDashboard) but reads
// PM's own data: constructionProjects/{id}/weeklyBills entries and
// laborContracts — NOT Project Control's expenses/payroll collections.
// ══════════════════════════════════════════════════════════
const _PM_RPT_MONTHS = ['January','February','March','April','May','June',
                        'July','August','September','October','November','December'];
const _PM_RPT_MON3   = _PM_RPT_MONTHS.map(m => m.substring(0, 3));

let _pmRptState = {
    projectId: '',
    year: new Date().getFullYear(),
    period: 'monthly',
    loading: false,
    bills: [],        // weeklyBills docs (across selected project or all projects)
    contracts: [],    // laborContracts docs (for worker-name resolution)
    projects: [],      // the PM project(s) currently in scope — client jobs only, or the one branch picked
    oneBranch: false,  // the one project picked is a company branch
    branches: [],      // company branches, under All Projects only
    branchBills: [],   // their weeklyBills docs, with the fee taken off
    branchError: false, // those could not be read
    share: null,       // { read, reserves, error } — owner-role only; never derived from a failed fetch
    fetchError: false, // bills/payments fetch failed — sharing figures must not render
    payReqs: [],       // paymentRequests docs (across selected project or all projects) — cash-receipt section, always all-time
};

const _pmRptCharts = {};

function _pmRptCol(projectId) {
    return db.collection('constructionProjects').doc(projectId).collection('weeklyBills');
}
function _pmRptLcCol(projectId) {
    return db.collection('constructionProjects').doc(projectId).collection('laborContracts');
}

window.initPMReportsDashboard = async function () {
    // Reports can be opened directly (nav pill next to Termination Requests)
    // without ever visiting Projects/Workspace first — _pmProjects would still
    // be empty in that case, since only PM_VIEWS (pmProjects/pmWorkspace)
    // trigger _pmLoadProjects() from switchView. Load it here too so a direct
    // nav-in doesn't show a false "No Projects Yet" empty state.
    if (!(_pmProjects || []).length) await _pmLoadProjects();

    // The year comes from the year button at the top (js/year-view.js).
    _pmRptState.year = window.YearView ? window.YearView.year() : new Date().getFullYear();

    // Project selector — reuse the already-loaded PM project list.
    const projSel = document.getElementById('pmRptProjectSel');
    if (projSel) {
        const prevId = projSel.value || _pmRptState.projectId;
        const all = _pmProjects || [], branches = CompanyBranch.branches(all);
        const keep = all.some(p => p.id === prevId) ? prevId : '';
        const opts = list => list.map(p => `<option value="${_esc(p.id)}"${p.id === keep ? ' selected' : ''}>${_esc(_pmRptName(p))}</option>`).join('');
        projSel.innerHTML = '<option value="">All Projects</option>' + opts(CompanyBranch.clientJobs(all))
            + (branches.length ? `<optgroup label="Company branches">${opts(branches)}</optgroup>` : '');
        projSel.value = keep;
        _pmRptState.projectId = keep;
    }

    document.querySelectorAll('#pmRptPeriodTabs .rpt-tab').forEach(t =>
        t.classList.toggle('active', t.dataset.period === _pmRptState.period)
    );
    if (typeof lucide !== 'undefined') lucide.createIcons();
    _pmRptUpdateAxisHint(_pmRptState.period);

    if (!(_pmProjects || []).length) {
        _pmRptShowNoProjects();
        return;
    }
    loadPMRptData();
};

window.onPmRptProjectChange = function () {
    _pmRptState.projectId = document.getElementById('pmRptProjectSel')?.value || '';
    loadPMRptData();
};

window.setPmRptPeriod = function (period) {
    _pmRptState.period = period;
    document.querySelectorAll('#pmRptPeriodTabs .rpt-tab').forEach(t =>
        t.classList.toggle('active', t.dataset.period === period)
    );
    _pmRptUpdateAxisHint(period);
    renderPMReportsDashboard();
};

function _pmRptUpdateAxisHint(period) {
    const el = document.getElementById('pmRptAxisHintText');
    if (!el) return;
    const hints = {
        weekly:    'X-axis: <strong>W1, W2, W3…</strong> — W = Week number, based on each Daily Expenses week-ending date.',
        monthly:   'X-axis: <strong>Jan, Feb, Mar…</strong> — Each bar represents one calendar month.',
        quarterly: 'X-axis: <strong>Q1 – Q4</strong> — Q = Quarter. Q1=Jan–Mar · Q2=Apr–Jun · Q3=Jul–Sep · Q4=Oct–Dec',
        semi:      'X-axis: <strong>H1, H2</strong> — H = Half-year. H1=Jan–Jun (first 6 months) · H2=Jul–Dec (last 6 months)',
        annual:    'X-axis: <strong>Full Year</strong> — One combined bar showing total spending for the entire year.'
    };
    el.innerHTML = hints[period] || '';
}

function _pmRptShowNoProjects() {
    const empty = document.getElementById('pmRptEmptyState');
    const content = document.getElementById('pmRptContent');
    if (empty) empty.style.display = 'flex';
    if (content) content.style.display = 'none';
}

function _pmRptShowLoading() {
    const row = document.getElementById('pmRptKpiRow');
    if (row) row.innerHTML = '<div class="rpt-loading"><span class="rpt-spinner"></span>Loading report data…</div>';
    const branches = document.getElementById('pmRptBranchBlock');
    if (branches) { branches.innerHTML = ''; branches.style.display = 'none'; }
}

// ── Company branches (js/company-branch.js) ─────────────────────────
// Our own jobs are kept out of every client figure on this page: projects / bills /
// contracts / payReqs hold client jobs only. The branches sit in `branches` and
// `branchBills` (as _pmRptBranchBill counts them) and are drawn in a block of their own, for
// the same year. One branch picked = the page shows that branch's costs only.
const _pmRptBranches = () => _pmRptState.branches || [];
const _pmRptName = p => p.projectName || p.clientName || 'Untitled Project';
const _pmRptSpent = groups => groups.reduce((s, g) => s + g.totalSpent, 0);
// One day of a branch as this page counts it, so it costs the same here as on its card and in
// every "View by": the day's whole cost by the shared rule (PMShare.directCost), what its lines do
// not cover included.
function _pmRptBranchBill(b) {
    const entries = _pmBillEntries(b).slice();
    const rest = Math.round((window.PMShare.directCost([b]) - entries.reduce((s, e) => s + (Number(e.amount) || 0), 0)) * 100) / 100;
    if (rest) entries.push({ type: 'materials', details: 'Other cost of the day', amount: rest });
    return { ...b, entries, managementFee: 0 };
}
const _pmRptClientNote = () => _pmRptBranches().length ? ' <span class="pm-rpt-only">Client projects only</span>' : '';

// null = nothing to show (no branches, or one project picked). total and together are
// null when the costs behind them could not be read. Whole-year figures: "View by" never moves them.
function _pmRptBranchModel() {
    const s = _pmRptState, list = _pmRptBranches();
    if (!list.length || s.projectId) return null;
    if (s.branchError) return { total: null, rows: [], together: null };
    const cost = (projects, bills) => _pmRptSpent(_pmRptComputePeriodGroups('annual', s.year, projects, bills));
    const rows = list.map(p => ({ id: p.id, name: _pmRptName(p), spent: cost([p], s.branchBills.filter(b => b.projectId === p.id)) }))
        .sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name));
    const total = rows.reduce((sum, r) => sum + r.spent, 0);
    return { total, rows, together: s.fetchError || !s.projects.length ? null : cost(s.projects, s.bills) + total };
}
const _PM_RPT_BRANCH_FAILED = 'The costs of the company branches could not be loaded. Refresh the page to try again.';

function _pmRptRenderBranches() {
    const box = document.getElementById('pmRptBranchBlock');
    if (!box) return;
    const m = window.currentUserRole === 'staff' ? null : _pmRptBranchModel();
    box.style.display = m ? '' : 'none';
    if (!m) { box.innerHTML = ''; return; }
    const line = (name, amount, cls) => `<div class="pm-rpt-branch-row${cls || ''}"><span>${name}</span><b>&#8369;${formatNum(amount)}</b></div>`;
    box.innerHTML = '<div class="rpt-group"><span class="rpt-group-title">Company branches</span><span class="rpt-group-rule"></span></div>'
        + '<div class="pm-rpt-branch">'
        + (m.total === null ? `<p class="pm-rpt-branch-note">${_PM_RPT_BRANCH_FAILED}</p>`
            : line('Total cost &middot; ' + _pmRptState.year, m.total, ' is-total')
              + m.rows.map(r => line(_esc(r.name), r.spent)).join('')
              + (m.together === null ? '' : line('Client projects and branches together', m.together, ' is-together'))
              + '<p class="pm-rpt-branch-note">Our own branches: costs only. They are not in the client figures above.</p>')
        + '</div>';
}

// Which cards this page shows, and their small print. A client project, or All
// Projects with no branches, reads exactly as the page is written in admin.html.
const _PM_RPT_TEXT = {
    client: {
        bva: 'Cumulative spend-to-date vs. total project budget', trend: 'Labor vs Materials vs Outsource per period', cat: 'By entry type',
        trendTip: 'This chart shows how much was spent each period on Labor, Materials, and Outsource — from Daily Expenses entries. See the Budget vs Actual chart above for how this compares to the project\'s total budget.',
        catTip: 'This donut chart shows how total spending is split across Labor, Materials, Outsource, and Management Fee — based on each Daily Expenses entry\'s type.',
    },
    branch: {
        bva: '', trend: 'Labor vs Materials vs Outsource per period', cat: 'By entry type',
        trendTip: 'This chart shows how much was spent each period on Labor, Materials, and Outsource — from Daily Expenses entries.',
        catTip: 'This donut chart shows how total spending is split across Labor, Materials and Outsource — based on each Daily Expenses entry\'s type.',
    },
};
function _pmRptShowCards() {
    const one = !!_pmRptState.oneBranch, none = !_pmRptState.projects.length;   // none = only branches exist
    const t = _PM_RPT_TEXT[one ? 'branch' : 'client'], only = _pmRptBranches().length ? ' · Client projects only' : '';
    const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? '' : 'none'; };
    show('pmRptBvaCard', !one && !none); show('pmRptTrendCard', !none); show('pmRptCatCard', !none);
    if (window.currentUserRole !== 'staff') show('pmRptKpiRow', !none);
    setText('pmRptBvaSub', t.bva + only); setText('pmRptTrendSubtitle', t.trend + only); setText('pmRptCatSub', t.cat + only);
    [['pmRptTrendTip', t.trendTip], ['pmRptCatTip', t.catTip]].forEach(([id, text]) => {
        const el = document.getElementById(id);
        if (el) el.setAttribute('data-tip', text);
    });
}

let _pmRptLoads = 0;
async function loadPMRptData() {
    const load = ++_pmRptLoads, replaced = () => load !== _pmRptLoads;   // a newer pick is loading: leave it alone
    const empty = document.getElementById('pmRptEmptyState');
    const content = document.getElementById('pmRptContent');
    if (empty) empty.style.display = 'none';
    if (content) content.style.display = 'block';

    _pmRptState.loading = true;
    _pmRptShowLoading();

    const picked = _pmRptState.projectId ? (_pmProjects || []).filter(p => p.id === _pmRptState.projectId) : null;
    const scopeProjects = picked || CompanyBranch.clientJobs(_pmProjects);
    const branches = picked ? [] : CompanyBranch.branches(_pmProjects);
    const oneBranch = !!picked && CompanyBranch.is(picked[0]);
    Object.assign(_pmRptState, { projects: scopeProjects, oneBranch, branches, branchBills: [], branchError: false });

    // Scope reads as a chip (COMPANY-WIDE / the project name); the count sits
    // beside it as quiet meta text.
    const label = _pmRptState.projectId
        ? (scopeProjects[0]?.projectName || scopeProjects[0]?.clientName || 'Project')
        : 'Company-Wide';
    setText('pmRptScopeChip', label.toUpperCase());
    setText('pmRptCompanySub', _pmRptCountText());

    if (!scopeProjects.length && !branches.length) {
        _pmRptState.bills = [];
        _pmRptState.contracts = [];
        _pmRptState.payReqs = [];
        _pmRptState.loading = false;
        renderPMReportsDashboard();
        return;
    }

    try {
        const results = await Promise.all(scopeProjects.map(async (p) => {
            // paymentRequests fetched alongside bills/contracts — same query
            // Overview uses (_pmLoadOverview) — powers the Cash Receipt section
            // below, which mirrors Overview's Remaining cash receipt / Warranty
            // retention / sharing balance (per-project split) so nothing on Overview is Reports-invisible.
            const [billsSnap, lcSnap, payReqSnap] = await Promise.all([
                _pmRptCol(p.id).get(),
                _pmRptLcCol(p.id).get(),
                oneBranch ? { docs: [] } : db.collection('paymentRequests').where('constructionProjectId', '==', p.id).get(),
            ]);
            const bills = billsSnap.docs.map(d => ({ id: d.id, projectId: p.id, ...d.data() })).map(b => oneBranch ? _pmRptBranchBill(b) : b);
            const contracts = lcSnap.docs.map(d => ({ id: d.id, projectId: p.id, ...d.data() }));
            const payReqs = payReqSnap.docs.map(d => ({ id: d.id, projectId: p.id, ...d.data() }));
            return { bills, contracts, payReqs };
        }));
        if (replaced()) return;
        _pmRptState.bills = results.flatMap(r => r.bills);
        _pmRptState.contracts = results.flatMap(r => r.contracts);
        _pmRptState.payReqs = results.flatMap(r => r.payReqs);
        _pmRptState.fetchError = false;
    } catch (err) {
        console.error('PM Reports fetch error:', err);
        if (replaced()) return;
        _pmRptState.bills = [];
        _pmRptState.contracts = [];
        _pmRptState.payReqs = [];
        _pmRptState.fetchError = true;
    }
    // The branches' costs, on their own: a failure here leaves the client figures alone.
    try {
        const snaps = await Promise.all(branches.map(p => _pmRptCol(p.id).get()));
        if (replaced()) return;
        _pmRptState.branchBills = snaps.flatMap((snap, i) =>
            snap.docs.map(d => _pmRptBranchBill({ id: d.id, projectId: branches[i].id, ...d.data() })));
    } catch (err) {
        console.error('PM Reports, company branches:', err);
        if (replaced()) return;
        _pmRptState.branchError = true;
    }
    // Sharing split + recorded reserves for the projects in scope (owner-role
    // only). Kept separate from the cost fetch so a failure here shows as an
    // error card instead of ₱0 figures (plan D7).
    _pmRptState.share = null;
    if (_pmCanSeeShare() && scopeProjects.length && !oneBranch) {
        const ids = scopeProjects.map(p => p.id);
        try {
            const [read, reserves] = await Promise.all([window.PMShare.load(ids), window.WF.reserveFor(ids)]);
            if (replaced()) return;
            _pmRptState.share = { read, reserves, error: null };
        } catch (e) {
            if (replaced()) return;
            _pmRptState.share = { error: e.message || 'failed' };
        }
    }
    _pmRptState.loading = false;
    renderPMReportsDashboard();
}

// "3 projects", or with branches "3 client projects · 2 company branches".
function _pmRptCountText() {
    const n = _pmRptState.projects.length, m = _pmRptBranches().length;
    if (_pmRptState.oneBranch) return 'Company branch';
    if (!m) return `${n} project${n !== 1 ? 's' : ''}`;
    return `${n} client project${n !== 1 ? 's' : ''} · ${m} company branch${m !== 1 ? 'es' : ''}`;
}

// ── Period grouping engine — keyed off each weeklyBills doc's weekEndingDate ──
function _pmRptStatus(pct) {
    if (pct > 100) return 'danger';
    if (pct > 85)  return 'warning';
    if (pct > 60)  return 'ontrack';
    return 'healthy';
}

function _pmRptEntrySums(entries) {
    let labor = 0, materials = 0, outsource = 0;
    (entries || []).forEach(e => {
        const amt = Number(e.amount) || 0;
        if (e.type === 'labor') labor += amt;
        else if (e.type === 'both') outsource += amt;
        else materials += amt;
    });
    return { labor, materials, outsource };
}

function _pmRptBudgetForProjects(projects) {
    return projects.reduce((s, p) => s + (Number(p.budget) || 0), 0);
}

function _pmRptComputePeriodGroups(period, year, projects, bills) {
    const budgetTotal = _pmRptBudgetForProjects(projects);

    function _sumRange(inRange) {
        let labor = 0, materials = 0, outsource = 0, managementFee = 0, tx = 0;
        bills.forEach(b => {
            const d = b.weekEndingDate ? new Date(b.weekEndingDate) : null;
            if (!d || !inRange(d)) return;
            const sums = _pmRptEntrySums(b.entries);
            labor += sums.labor; materials += sums.materials; outsource += sums.outsource;
            managementFee += Number(b.managementFee) || 0;
            tx += (b.entries || []).length;
        });
        const totalSpent = labor + materials + outsource + managementFee;
        return { labor, materials, outsource, managementFee, totalSpent, txCount: tx };
    }

    // Construction spend is lumpy (mobilization, procurement waves, milestone
    // labor surges) — a PM project has one lump `budget`, not a per-period
    // budget the way Project Control's billing periods do. Evenly prorating
    // that budget across calendar time would flag normal slow months as
    // "over budget" and normal heavy months as falsely "healthy". Instead:
    // `budget` on every group is the SAME flat total project budget (a
    // constant reference line, not a per-period allocation), and `cumSpent`
    // is the running total spent from the start of the year through the end
    // of this period — that's what Budget vs Actual actually compares.
    let running = 0;
    function _finish(label, shortLabel, d) {
        running += d.totalSpent;
        const remaining = budgetTotal - running;
        const usedPct = budgetTotal > 0 ? (running / budgetTotal) * 100 : 0;
        return { label, shortLabel, budget: budgetTotal, cumSpent: running, remaining, usedPct, status: _pmRptStatus(usedPct), ...d };
    }

    switch (period) {
        case 'annual': {
            const d = _sumRange(dt => dt.getFullYear() === year);
            return [_finish(`FY ${year}`, `${year}`, d)];
        }
        case 'semi':
            return [
                _finish(`H1 ${year}`, 'H1', _sumRange(dt => dt.getFullYear() === year && dt.getMonth() < 6)),
                _finish(`H2 ${year}`, 'H2', _sumRange(dt => dt.getFullYear() === year && dt.getMonth() >= 6)),
            ];
        case 'quarterly':
            return [[0,1,2],[3,4,5],[6,7,8],[9,10,11]].map((idxs, i) =>
                _finish(`Q${i+1} ${year}`, `Q${i+1}`, _sumRange(dt => dt.getFullYear() === year && idxs.includes(dt.getMonth()))));
        case 'monthly':
            return _PM_RPT_MONTHS.map((mo, i) =>
                _finish(`${mo} ${year}`, _PM_RPT_MON3[i], _sumRange(dt => dt.getFullYear() === year && dt.getMonth() === i)));
        case 'weekly': {
            // A bill's date reads as 8 AM here and wk.end is the last day's midnight, so the test is
            // "before the next day": with <= wk.end every Sunday and 31 December fell out.
            return _pmRptWeeksInYear(year).map(wk => {
                const next = new Date(wk.end); next.setDate(next.getDate() + 1);
                return _finish(`Wk ${wk.num} · ${_pmRptFmtDateShort(wk.start)}`, `W${wk.num}`,
                    _sumRange(dt => dt >= wk.start && dt < next));
            }).filter(w => w.totalSpent > 0 || w.cumSpent > 0);
        }
        default: return [];
    }
}

// Monday to Sunday weeks, cut at 1 January and 31 December, so every day of the year is in one.
function _pmRptWeeksInYear(year) {
    const weeks = [];
    let d = new Date(year, 0, 4);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    let num = 1;
    while (true) {
        const start = new Date(d);
        const end = new Date(d); end.setDate(end.getDate() + 6);
        if (start.getFullYear() > year) break;
        if (end.getFullYear() >= year && start.getFullYear() <= year) {
            const cs = start.getFullYear() < year ? new Date(year, 0, 1) : start;
            const ce = end.getFullYear() > year ? new Date(year, 11, 31) : end;
            weeks.push({ num, start: cs, end: ce });
        }
        d.setDate(d.getDate() + 7); num++;
        if (num > 55) break;
    }
    // Days before the first Monday (1 to 3 January 2027) are the end of last year's last week.
    const jan1 = new Date(year, 0, 1);
    if (weeks[0].start > jan1) {
        const end = new Date(weeks[0].start); end.setDate(end.getDate() - 1);
        weeks.unshift({ num: _pmRptWeeksInYear(year - 1).pop().num, start: jan1, end });
    }
    return weeks;
}

function _pmRptFmtDateShort(d) {
    return new Date(d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
}

function renderPMReportsDashboard() {
    if (_pmRptState.loading) return;   // the load in progress draws the page when it has its figures
    if (!_pmRptState.projects.length && !_pmRptBranches().length) {
        _pmRptShowNoProjects();
        return;
    }
    let groups = _pmRptComputePeriodGroups(_pmRptState.period, _pmRptState.year, _pmRptState.projects, _pmRptState.bills);

    _pmRptShowCards();
    _pmRptRenderKPIs(groups);
    _pmRptRenderBranches();
    _pmRptRenderTrendChart(groups);
    _pmRptRenderCategoryChart(groups);
    if (!_pmRptState.oneBranch) _pmRptRenderBvaChart(groups);
    _pmRptRenderDetailTables();
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// Totals for the current scope, summed straight from `groups` (already scoped
// to the selected period tab + year) so the KPI row, the charts and the export
// always agree — never re-read the unfiltered all-time `_pmRptState.bills`.
function _pmRptTotals(groups) {
    const budget = _pmRptBudgetForProjects(_pmRptState.projects);
    const labor = groups.reduce((s, g) => s + g.labor, 0);
    const materials = groups.reduce((s, g) => s + g.materials, 0);
    const outsource = groups.reduce((s, g) => s + g.outsource, 0);
    const fee = groups.reduce((s, g) => s + g.managementFee, 0);
    const spent = labor + materials + outsource + fee;
    const remaining = budget - spent;
    return {
        budget, labor, materials, outsource, fee, spent, remaining,
        usedPct: budget > 0 ? (spent / budget) * 100 : 0,
        remPct:  budget > 0 ? (remaining / budget) * 100 : 0,
        pctOfSpend: v => spent > 0 ? (v / spent) * 100 : 0,
    };
}

function _pmRptRenderKPIs(groups) {
    const row = document.getElementById('pmRptKpiRow');
    if (!row) return;
    if (window.currentUserRole === 'staff') { row.style.display = 'none'; return; }

    const t = _pmRptTotals(groups);
    const projLabel = _pmRptState.projectId
        ? (_pmRptState.projects[0]?.projectName || _pmRptState.projects[0]?.clientName || 'Project')
        : _pmRptBranches().length ? 'Client projects only' : 'All Projects';

    // Section heading: a small caption + hairline, so the strip reads as three
    // stories (what the job is worth / where it went / what's left) instead of
    // 7 undifferentiated tiles.
    const _group = (title) =>
        '<div class="rpt-group"><span class="rpt-group-title">' + title + '</span><span class="rpt-group-rule"></span></div>';
    const _bar = (pct, color, track) =>
        '<div class="rpt-kpi-bar" style="background:' + track + '"><div class="rpt-kpi-bar-fill" style="width:'
        + Math.max(Math.min(Math.abs(pct), 100), 2).toFixed(1) + '%;background:' + color + '"></div></div>';
    // Compact card with a colour dot matching this bucket's series in the charts.
    const _cardDot = (label, amount, dot, track) => {
        const pct  = t.pctOfSpend(amount);
        const zero = amount <= 0;
        return '<div class="rpt-kpi-card rpt-kpi-card--sm' + (zero ? ' rpt-kpi-card--muted' : '') + '">'
            + '<div class="rpt-kpi-dotrow">'
            +   '<span class="rpt-kpi-dot" style="background:' + (zero ? '#c7c6c0' : dot) + '"></span>'
            +   '<span class="rpt-kpi-label">' + label + '</span>'
            +   '<span class="rpt-kpi-flag">' + pct.toFixed(1) + '%</span>'
            + '</div>'
            + '<div class="rpt-kpi-val">&#8369;' + formatNum(amount) + '</div>'
            + _bar(pct, zero ? '#c7c6c0' : dot, track)
            + '<div class="rpt-kpi-sub">' + (zero ? 'none recorded' : 'of total spend') + '</div>'
            + '</div>';
    };

    let html = '';

    // ── One company branch: what it cost, and on what. Nothing else. ──
    if (_pmRptState.oneBranch) {
        if (_pmRptState.fetchError) {
            row.innerHTML = '<div class="pm-rpt-branch"><p class="pm-rpt-branch-note">The costs of this branch could not be loaded. Refresh the page to try again.</p></div>';
            return;
        }
        row.innerHTML = _group('Total Cost')
            + '<div class="rpt-grid"><div class="rpt-kpi-card rpt-kpi-card--lg">'
            +   '<div class="rpt-kpi-ico"><i data-lucide="trending-down"></i></div>'
            +   '<div class="rpt-kpi-label">Total Cost</div>'
            +   '<div class="rpt-kpi-val">&#8369;' + formatNum(t.spent) + '</div>'
            +   '<div class="rpt-kpi-sub">' + _esc(projLabel) + ' &middot; ' + _pmRptState.year + '</div>'
            + '</div></div>'
            + _group('Spend Breakdown')
            + '<div class="rpt-grid rpt-grid-3">'
            + _cardDot('Materials', t.materials, '#157a52', '#eef2ec')
            + _cardDot('Labor',     t.labor,     '#7f9cb0', '#eef1f4')
            + _cardDot('Outsource', t.outsource, '#c8a45a', '#f4efe4')
            + '</div>';
        if (typeof lucide !== 'undefined') lucide.createIcons();
        return;
    }

    // ── Contract Budget: what the job is worth ──
    html += _group('Contract Budget' + _pmRptClientNote());
    html += '<div class="rpt-grid">'
        + '<div class="rpt-kpi-card rpt-kpi-card--lg">'
        +   '<div class="rpt-kpi-ico"><i data-lucide="wallet"></i></div>'
        +   '<div class="rpt-kpi-label">Project Budget</div>'
        +   '<div class="rpt-kpi-val">&#8369;' + formatNum(t.budget) + '</div>'
        +   '<div class="rpt-kpi-sub">' + _esc(projLabel) + ' &middot; ' + _pmRptState.year
        +     ' &middot; <strong>' + t.usedPct.toFixed(1) + '%</strong> utilized</div>'
        + '</div>'
        + '</div>';

    // ── Spend Breakdown: the four cost buckets ──
    html += _group('Spend Breakdown' + _pmRptClientNote());
    html += '<div class="rpt-grid rpt-grid-4">'
        + _cardDot('Materials',      t.materials, '#157a52', '#eef2ec')
        + _cardDot('Labor',          t.labor,     '#7f9cb0', '#eef1f4')
        + _cardDot('Outsource',      t.outsource, '#c8a45a', '#f4efe4')
        + _cardDot('Management Fee', t.fee,       '#b0907f', '#f2ece9')
        + '</div>';

    // ── Totals & Balance: the two numbers the owner actually acts on ──
    const overspent = t.remaining < 0;
    html += _group('Totals &amp; Balance' + _pmRptClientNote());
    html += '<div class="rpt-grid rpt-grid-2">'
        // Total spent — utilisation against the flat project budget
        + '<div class="rpt-kpi-card rpt-kpi-card--dark">'
        +   '<div class="rpt-kpi-dotrow">'
        +     '<span class="rpt-kpi-ico rpt-kpi-ico--dark"><i data-lucide="trending-down"></i></span>'
        +     '<span class="rpt-kpi-label">Total Spent</span>'
        +   '</div>'
        +   '<div class="rpt-kpi-val">&#8369;' + formatNum(t.spent) + '</div>'
        +   _bar(t.usedPct, '#157a52', '#dcebe3')
        +   '<div class="rpt-kpi-sub">Materials + Labor + Outsource + Fee &middot; <strong>'
        +     t.usedPct.toFixed(1) + '%</strong> of budget</div>'
        + '</div>'
        // Remaining budget — green, red once it goes negative
        + '<div class="rpt-kpi-card rpt-kpi-card--avail' + (overspent ? ' rpt-kpi-card--over' : '') + '">'
        +   '<div class="rpt-kpi-dotrow">'
        +     '<span class="rpt-kpi-label">' + (overspent ? 'Over Budget' : 'Remaining Budget') + '</span>'
        +     (t.budget > 0 ? '<span class="rpt-kpi-pill">' + Math.abs(t.remPct).toFixed(1) + '% of budget</span>' : '')
        +   '</div>'
        +   '<div class="rpt-kpi-cap">Budget &minus; Total Spent</div>'
        +   '<div class="rpt-kpi-val">' + (overspent ? '&minus;' : '') + '&#8369;' + formatNum(Math.abs(t.remaining)) + '</div>'
        +   _bar(t.remPct, overspent ? '#b4453a' : '#157a52', overspent ? '#f3ddd9' : '#dcebe3')
        +   '<div class="rpt-kpi-sub">' + (overspent ? 'spent beyond the budget' : 'available to spend') + '</div>'
        + '</div>'
        + '</div>';

    // ── Cash Receipt: what the client has actually paid, mirrored from
    // Overview (Remaining cash receipt / Warranty retention / sharing balance, per-project split)
    // so nothing visible there is invisible here. ALWAYS all-time — these
    // read straight off _pmRptState.payReqs, not the period-filtered `groups`,
    // same as Overview (which has no period filter at all). Sums across every
    // project in scope, so "All Projects" gets a genuine company-wide figure.
    const cr = _pmRptCashReceipt();
    const crOver = cr.netCash < 0;
    html += _group('Cash Receipt <span class="rpt-group-note">(all-time)</span>' + _pmRptClientNote());
    html += '<div class="rpt-grid rpt-grid-2">'
        + '<div class="rpt-kpi-card">'
        +   '<div class="rpt-kpi-dotrow">'
        +     '<span class="rpt-kpi-ico--dark"><i data-lucide="wallet"></i></span>'
        +     '<span class="rpt-kpi-label">Total Paid</span>'
        +   '</div>'
        +   '<div class="rpt-kpi-val">&#8369;' + formatNum(cr.paid) + '</div>'
        +   '<div class="rpt-kpi-sub">collected to date</div>'
        + '</div>'
        // No "Outstanding" card: it measured only the weekly Friday request,
        // removed on 18 Nov 2026 (owner), so it could only ever read ₱0.
        + '<div class="rpt-kpi-card' + (crOver ? ' rpt-kpi-card--over' : '') + '">'
        +   '<div class="rpt-kpi-dotrow"><span class="rpt-kpi-label">Remaining Cash Receipt</span></div>'
        +   '<div class="rpt-kpi-val">' + (crOver ? '&minus;' : '+') + '&#8369;' + formatNum(Math.abs(cr.netCash)) + '</div>'
        +   '<div class="rpt-kpi-sub">Paid &minus; Direct Cost</div>'
        + '</div>'
        + '</div>';
    const sc = _pmRptShareCards(cr);
    html += '<div class="rpt-grid rpt-grid-2" style="margin-top:12px;">'
        + (sc.error
            ? '<div class="rpt-kpi-card rpt-kpi-card--over" style="grid-column:span 2;">'
              + '<div class="rpt-kpi-dotrow"><span class="rpt-kpi-label">Sharing unavailable</span></div>'
              + '<div class="rpt-kpi-sub">' + _esc(sc.error) + '</div></div>'
            : '<div class="rpt-kpi-card">'
              + '<div class="rpt-kpi-dotrow"><span class="rpt-kpi-label">Warranty Reserve</span></div>'
              + '<div class="rpt-kpi-val">' + sc.reserveValue + '</div>'
              + '<div class="rpt-kpi-sub">' + sc.reserveSub + '</div>'
              + '</div>'
              + '<div class="rpt-kpi-card">'
              + '<div class="rpt-kpi-dotrow"><span class="rpt-kpi-label">' + sc.balanceLabel + '</span></div>'
              + '<div class="rpt-kpi-val">' + sc.balanceValue + '</div>'
              + '<div class="rpt-kpi-sub">' + sc.splitLine + '<br>' + sc.caption
              +   (sc.notes.length ? '<br>' + sc.notes.join('<br>') : '') + '</div>'
              + '</div>')
        + '</div>';

    row.innerHTML = html;
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// Cash-receipt figures for the current Reports scope (one project or "All
// Projects"), always all-time. Paid / cost use the shared PM rules. The
// sharing split is computed PER PROJECT first (its own %, its own reserve)
// and only then combined — never 5% / 50% of a pooled balance.
function _pmRptCashReceipt() {
    const P = window.PMShare;
    const reqs = _pmRptState.payReqs || [];
    const bills = _pmRptState.bills || [];
    const paid = P.paid(reqs);
    const directCost = P.directCost(bills);
    const out = { paid, directCost, netCash: paid - directCost, share: null, shareError: null };
    if (!_pmCanSeeShare()) return out;
    const sh = _pmRptState.share;
    if (_pmRptState.fetchError) { out.shareError = 'Report data failed to load'; return out; }
    if (!sh || sh.error) { out.shareError = sh && sh.error ? P.errorText(sh.error) : 'Sharing data not loaded'; return out; }
    const rows = {};
    (sh.read.projects || []).forEach(r => { rows[r.project_id] = r; });
    const scope = _pmRptState.projects || [];
    const results = scope.filter(p => rows[p.id]).map(p => P.project({
        id: p.id, name: p.projectName, clientName: p.clientName, partnerEmail: p.partnerEmail,
        status: p.status, terminatedAt: p.terminatedAt,
        bills: bills.filter(b => b.projectId === p.id), reqs: reqs.filter(r => r.projectId === p.id),
        reserveRow: (sh.reserves || {})[p.id] || null, partnerPct: Number(rows[p.id].partner_pct),
        items: (sh.read.items || []).filter(i => i.project_id === p.id),
    }));
    const c = P.combine(results);
    out.share = { results, totals: c.totals, review: c.review, unmapped: scope.length - results.length };
    return out;
}

// Card text for the Reports sharing section (screen + print share it).
function _pmRptShareCards(cr) {
    if (cr.shareError || !cr.share) return { error: cr.shareError || 'Sharing data not loaded' };
    const P = window.PMShare, t = cr.share.totals;
    const notes = [];
    if (t.estimateCount) notes.push('Includes estimates for ' + t.estimateCount + ' project' + (t.estimateCount > 1 ? 's' : '') + ' not yet completed');
    if (t.reviewCount) notes.push(t.reviewCount + ' project' + (t.reviewCount > 1 ? 's' : '') + ' not counted yet (reserve not recorded)');
    if (cr.share.unmapped) notes.push(cr.share.unmapped + ' project' + (cr.share.unmapped > 1 ? 's' : '') + ' not linked to a company (sharing locked)');
    return {
        reserveValue: P.pesos(t.reserveCents),
        reserveSub: 'Recorded at closeout for completed projects; 5% estimate otherwise',
        balanceLabel: t.netCents < 0 ? 'Loss to split' : 'Sharing Balance',
        balanceValue: P.pesos(t.netCents),
        splitLine: 'You ' + P.pesos(t.ownerAfterCents) + (t.ownerItemsCents ? ' (after ' + P.pesos(t.ownerItemsCents) + ' items)' : '')
                 + ' · Partner ' + P.pesos(t.partnerAfterCents) + (t.partnerItemsCents ? ' (after ' + P.pesos(t.partnerItemsCents) + ' items)' : ''),
        caption: 'Internal allocation — not a payout.',
        notes,
    };
}

function _pmRptRenderTrendChart(groups) {
    const ctx = document.getElementById('pmRptTrendChart');
    if (!ctx || typeof Chart === 'undefined') return;
    const labels = groups.map(g => g.shortLabel);
    const laborData = groups.map(g => g.labor);
    const materialsData = groups.map(g => g.materials);
    const outsourceData = groups.map(g => g.outsource);

    const titleMap = { weekly: 'Weekly Spending Trend', monthly: 'Monthly Spending Trend',
        quarterly: 'Quarterly Spending Trend', semi: 'Semi-Annual Spending Trend', annual: 'Annual Overview' };
    setText('pmRptTrendTitle', titleMap[_pmRptState.period] || 'Spending Trend');

    // No per-period budget line here — PM has one flat project-wide budget,
    // not a per-period allocation, so pacing against it belongs on the
    // dedicated Budget vs Actual chart (cumulative spend vs. that flat
    // total) rather than implying each bar has its own target.
    if (_pmRptCharts.trend) _pmRptCharts.trend.destroy();
    _pmRptCharts.trend = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [
                { label: 'Labor', data: laborData, backgroundColor: '#7f9cb0', borderWidth: 0, borderRadius: 5, stack: 'spend' },
                { label: 'Materials', data: materialsData, backgroundColor: '#157a52', borderWidth: 0, borderRadius: 5, stack: 'spend' },
                { label: 'Outsource', data: outsourceData, backgroundColor: '#c8a45a', borderWidth: 0, borderRadius: 5, stack: 'spend' }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            font: { family: "'IBM Plex Sans', system-ui, sans-serif" },
            plugins: {
                legend: { position: 'bottom', labels: { font: { size: 11 }, padding: 12, usePointStyle: true, pointStyle: 'rectRounded' } },
                tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ₱${formatNum(c.parsed.y)}` } }
            },
            scales: {
                x: { stacked: true, grid: { display: false }, ticks: { font: { size: 11 }, color: '#9b9a94' } },
                y: { stacked: false, beginAtZero: true,
                    ticks: { callback: v => '₱' + formatNum(v), font: { size: 10 }, color: '#9b9a94' },
                    grid: { color: 'rgba(0,0,0,0.04)' }, border: { display: false } }
            }
        }
    });
}

function _pmRptRenderCategoryChart(groups) {
    const ctx = document.getElementById('pmRptCategoryChart');
    if (!ctx || typeof Chart === 'undefined') return;
    // Same rule as the KPI row: sum from `groups` (period + year filtered),
    // not the unfiltered all-time `_pmRptState.bills`, so the donut always
    // matches the selected Year / period tab.
    const labor = groups.reduce((s, g) => s + g.labor, 0);
    const materials = groups.reduce((s, g) => s + g.materials, 0);
    const outsource = groups.reduce((s, g) => s + g.outsource, 0);
    const fee = groups.reduce((s, g) => s + g.managementFee, 0);
    const cats = { Labor: labor, Materials: materials, Outsource: outsource, 'Management Fee': fee };
    const labels = Object.keys(cats).filter(k => cats[k] > 0);
    const data = labels.map(k => cats[k]);
    const RPT_DONUT = { Labor: '#7f9cb0', Materials: '#157a52', Outsource: '#c8a45a', 'Management Fee': '#b0907f' };
    const colors = labels.map(k => RPT_DONUT[k] || '#a8a79f');

    if (_pmRptCharts.cat) _pmRptCharts.cat.destroy();
    _pmRptCharts.cat = new Chart(ctx, {
        type: 'doughnut',
        data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 3, borderColor: '#fff' }] },
        options: {
            responsive: true, maintainAspectRatio: false, cutout: '64%',
            font: { family: "'IBM Plex Sans', system-ui, sans-serif" },
            plugins: {
                legend: { position: 'bottom', labels: { font: { size: 11 }, padding: 12, usePointStyle: true, pointStyle: 'rectRounded' } },
                tooltip: { callbacks: { label: c => ` ₱${formatNum(c.parsed)} (${((c.parsed / c.chart.getDatasetMeta(0).total) * 100).toFixed(1)}%)` } }
            }
        }
    });
}

function _pmRptRenderBvaChart(groups) {
    const ctx = document.getElementById('pmRptBvaChart');
    if (!ctx || typeof Chart === 'undefined') return;
    // Line chart, not bars: `budget` is one flat project-wide total (not a
    // per-period allocation PM doesn't have), so it's plotted as a constant
    // reference line against the running CUMULATIVE spend-to-date — this
    // shows real budget pacing without fabricating a per-period budget.
    const filtered = groups.filter(g => g.budget > 0 || g.cumSpent > 0);
    if (_pmRptCharts.bva) _pmRptCharts.bva.destroy();
    _pmRptCharts.bva = new Chart(ctx, {
        type: 'line',
        data: {
            labels: filtered.map(g => g.shortLabel),
            datasets: [
                { label: 'Total Budget', data: filtered.map(g => g.budget),
                  borderColor: '#8aa08e', backgroundColor: 'transparent', borderWidth: 2, borderDash: [6,4],
                  pointRadius: 0, tension: 0 },
                { label: 'Cumulative Spend', data: filtered.map(g => g.cumSpent),
                  borderColor: '#157a52', backgroundColor: 'rgba(21,122,82,0.08)', fill: true, borderWidth: 2,
                  pointBackgroundColor: filtered.map(g => g.cumSpent > g.budget ? '#c0564a' : '#157a52'),
                  pointRadius: 3, tension: 0.25 }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            font: { family: "'IBM Plex Sans', system-ui, sans-serif" },
            plugins: {
                legend: { position: 'bottom', labels: { font: { size: 11 }, padding: 12, usePointStyle: true, pointStyle: 'rectRounded' } },
                tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ₱${formatNum(c.parsed.y)}` } }
            },
            scales: {
                x: { grid: { display: false }, ticks: { font: { size: 11 }, color: '#9b9a94' } },
                y: { beginAtZero: true, ticks: { callback: v => '₱' + formatNum(v), font: { size: 10 }, color: '#9b9a94' },
                    grid: { color: 'rgba(0,0,0,0.04)' }, border: { display: false } }
            }
        }
    });
}

function _pmRptWorkerName(entry, contracts) {
    if (entry.contractId) {
        const c = contracts.find(x => x.id === entry.contractId);
        if (c && c.workerName) return c.workerName;
    }
    // No linked contract — this is a freeform daily labor line. `details` is
    // admin-typed free text (often the worker's name), but the "Labor cost"
    // fallback (used when that field was left blank) is not a worker
    // identity — label it as such instead of presenting it as one.
    if (entry.details && entry.details !== 'Labor cost') return _esc(entry.details);
    return '<span style="color:#9ca3af;font-style:italic;">Uncapped (no name entered)</span>';
}

function _pmRptRenderDetailTables() {
    const expCard = document.getElementById('pmRptExpDetailCard');
    const laborCard = document.getElementById('pmRptLaborDetailCard');
    const expTbody = document.getElementById('pmRptExpDetailTbody');
    const laborTbody = document.getElementById('pmRptLaborDetailTbody');
    const expSub = document.getElementById('pmRptExpDetailSub');
    const laborSub = document.getElementById('pmRptLaborDetailSub');

    const show = !!_pmRptState.projectId;
    if (expCard) expCard.style.display = show ? '' : 'none';
    if (laborCard) laborCard.style.display = show ? '' : 'none';
    if (!show) return;

    const contracts = _pmRptState.contracts;
    const expRows = [];
    const laborRows = [];
    // Respect the selected Year here too — otherwise these tables would keep
    // listing every entry ever recorded regardless of the Year dropdown.
    [..._pmRptState.bills]
        .filter(b => b.weekEndingDate && new Date(b.weekEndingDate).getFullYear() === _pmRptState.year)
        .sort((a, b) => new Date(b.weekEndingDate || 0) - new Date(a.weekEndingDate || 0))
        .forEach(b => {
            (b.entries || []).forEach(e => {
                if (e.type === 'labor') {
                    laborRows.push({ date: b.weekEndingDate, worker: _pmRptWorkerName(e, contracts), days: e.days || '', amount: Number(e.amount) || 0 });
                } else {
                    expRows.push({ date: b.weekEndingDate, details: _esc(e.details || (e.type === 'both' ? 'Outsource' : 'Material')),
                        type: e.type === 'both' ? 'Outsource' : 'Materials', qty: e.qty || 1, amount: Number(e.amount) || 0 });
                }
            });
        });

    if (expSub) expSub.textContent = `${expRows.length} entr${expRows.length !== 1 ? 'ies' : 'y'} · ${_pmRptState.year}`;
    if (!expRows.length) {
        if (expTbody) expTbody.innerHTML = `<tr><td colspan="5" class="exp-empty-row">No materials/outsource entries found for ${_pmRptState.year}.</td></tr>`;
    } else if (expTbody) {
        const total = expRows.reduce((s, r) => s + r.amount, 0);
        let html = expRows.map(r => `<tr>
            <td>${formatDate ? formatDate(r.date) : (r.date || '—')}</td>
            <td>${r.details}</td>
            <td>${r.type}</td>
            <td>${_esc(r.qty)}</td>
            <td>₱${formatNum(r.amount)}</td>
        </tr>`).join('');
        html += `<tr class="exp-total-row"><td colspan="3"></td><td class="exp-total-label">TOTAL</td><td class="exp-total-value">₱${formatNum(total)}</td></tr>`;
        expTbody.innerHTML = html;
    }

    if (laborSub) laborSub.textContent = `${laborRows.length} entr${laborRows.length !== 1 ? 'ies' : 'y'} · ${_pmRptState.year}`;
    if (!laborRows.length) {
        if (laborTbody) laborTbody.innerHTML = `<tr><td colspan="4" class="exp-empty-row">No labor entries found for ${_pmRptState.year}.</td></tr>`;
    } else if (laborTbody) {
        const total = laborRows.reduce((s, r) => s + r.amount, 0);
        let html = laborRows.map(r => `<tr>
            <td>${formatDate ? formatDate(r.date) : (r.date || '—')}</td>
            <td>${_esc(r.worker)}</td>
            <td>${_esc(r.days)}</td>
            <td>₱${formatNum(r.amount)}</td>
        </tr>`).join('');
        html += `<tr class="exp-total-row"><td colspan="2"></td><td class="exp-total-label">TOTAL</td><td class="exp-total-value">₱${formatNum(total)}</td></tr>`;
        laborTbody.innerHTML = html;
    }
}

// ══════════════════════════════════════════════════════════
// PM REPORTS — EXPORT (print view)
// Prints exactly what's on screen: the same `groups` the KPI row and charts
// are built from, so the paper copy can't drift from the dashboard.
// ══════════════════════════════════════════════════════════
window.printPMReportsDashboard = function () {
    // Staff never see peso amounts — and a print view is all peso amounts.
    if (window.currentUserRole === 'staff') return;
    if (_pmRptState.loading) { alert('The report is still loading. Try again in a moment.'); return; }
    const branches = _pmRptBranchModel(), one = !!_pmRptState.oneBranch, clients = _pmRptState.projects.length > 0;
    if (!clients && !branches) { alert('No report data to export.'); return; }
    if (one && _pmRptState.fetchError) { alert('The costs of this branch could not be loaded. Refresh the page, then export again.'); return; }

    const groups = _pmRptComputePeriodGroups(_pmRptState.period, _pmRptState.year,
        _pmRptState.projects, _pmRptState.bills);
    const t = _pmRptTotals(groups);
    const cr = _pmRptCashReceipt();   // all-time — same figures as the on-screen Cash Receipt section

    const periodLabels = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly',
        semi: 'Semi-Annual', annual: 'Annual' };
    const scopeLabel = _pmRptState.projectId
        ? (_pmRptState.projects[0]?.projectName || _pmRptState.projects[0]?.clientName || 'Project')
        : 'Company-Wide Report';
    const clientScope = _pmRptBranches().length ? 'Client projects only' : scopeLabel;
    const peso = v => '₱' + formatNum(v);

    const kpi = (label, val, sub) =>
        `<div class="kpi"><div class="kpi-l">${label}</div><div class="kpi-v">${val}</div><div class="kpi-s">${sub}</div></div>`;

    const periodRows = groups.map(g => `<tr>
        <td>${_esc(g.label)}</td>
        <td class="n">${peso(g.materials)}</td>
        <td class="n">${peso(g.labor)}</td>
        <td class="n">${peso(g.outsource)}</td>
        ${one ? '' : `<td class="n">${peso(g.managementFee)}</td>`}
        <td class="n b">${peso(g.totalSpent)}</td>
        <td class="n">${peso(g.cumSpent)}</td>
        ${one ? '' : `<td class="c">${g.usedPct.toFixed(1)}%</td>`}
    </tr>`).join('') || '<tr><td colspan="8" class="c muted">No spending recorded for this period.</td></tr>';

    const cats = [
        ['Materials', t.materials], ['Labor', t.labor],
        ['Outsource', t.outsource], ...(one ? [] : [['Management Fee', t.fee]]),
    ];
    const catRows = cats.map(([name, amt]) => `<tr>
        <td>${name}</td>
        <td class="n">${peso(amt)}</td>
        <td class="c">${t.pctOfSpend(amt).toFixed(1)}%</td>
    </tr>`).join('');

    // The branches' own table: the same figures as the block on the screen.
    const branchHtml = !branches ? '' : `
  <div class="section-title">Company branches</div>
  ${branches.total === null ? `<p>${_PM_RPT_BRANCH_FAILED}</p>` : `<table>
    <thead><tr><th>Branch</th><th class="n">Total cost</th></tr></thead>
    <tbody>${branches.rows.map(r => `<tr><td>${_esc(r.name)}</td><td class="n">${peso(r.spent)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td>TOTAL OF THE BRANCHES</td><td class="n">${peso(branches.total)}</td></tr>
    ${branches.together === null ? '' : `<tr><td>Client projects and branches together</td><td class="n">${peso(branches.together)}</td></tr>`}</tfoot>
  </table>`}`;

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Project Management Report — ${_esc(scopeLabel)} ${_pmRptState.year}</title>
<style>
  @page { size: A4 landscape; margin: 14mm; }
  * { box-sizing: border-box; }
  body { margin:0; font-family:'IBM Plex Sans',system-ui,sans-serif; color:#1c1c1a; font-size:12px; }
  .head { display:flex; justify-content:space-between; align-items:flex-start;
          border-bottom:2px solid #157a52; padding-bottom:10px; margin-bottom:16px; }
  .head h1 { margin:0 0 4px; font-size:19px; color:#157a52; }
  .head .meta { font-size:11px; color:#6b7280; line-height:1.6; }
  .head .right { text-align:right; font-size:11px; color:#6b7280; }
  .kpis { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-bottom:18px; }
  .kpi { border:1px solid #e7e6e2; border-radius:8px; padding:10px 12px; }
  .kpi-l { font-size:9px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:#8a8983; }
  .kpi-v { font-size:16px; font-weight:700; margin:3px 0 2px; }
  .kpi-s { font-size:10px; color:#8a8983; }
  .kpi.hi { background:#f3faf6; border-color:#cfe5da; }
  .kpi.hi .kpi-l, .kpi.hi .kpi-v { color:#157a52; }
  .kpi.over { background:#fdf5f3; border-color:#f0d3cf; }
  .kpi.over .kpi-l, .kpi.over .kpi-v { color:#b4453a; }
  .section-title { font-size:12px; font-weight:700; letter-spacing:.05em; text-transform:uppercase;
                   color:#157a52; margin:0 0 8px; }
  table { width:100%; border-collapse:collapse; margin-bottom:20px; }
  th { background:#f3faf6; color:#157a52; font-size:10px; letter-spacing:.04em; text-transform:uppercase;
       text-align:left; padding:7px 8px; border-bottom:1px solid #cfe5da; }
  td { padding:6px 8px; border-bottom:1px solid #f0efec; }
  td.n, th.n { text-align:right; }
  td.c, th.c { text-align:center; }
  td.b { font-weight:700; }
  td.muted { color:#9ca3af; }
  tfoot td { font-weight:700; border-top:2px solid #157a52; border-bottom:none; background:#fbfbfa; }
  .footer { margin-top:8px; padding-top:8px; border-top:1px solid #e7e6e2;
            display:flex; justify-content:space-between; font-size:10px; color:#9ca3af; }
  tr { page-break-inside:avoid; }
</style></head>
<body>
  <div class="head">
    <div>
      <h1>Project Management Report</h1>
      <div class="meta">
        <strong>${_esc(scopeLabel)}</strong><br>
        ${periodLabels[_pmRptState.period] || _pmRptState.period} view &middot; ${_pmRptState.year}
        &middot; ${_pmRptCountText()}
      </div>
    </div>
    <div class="right">
      DAC's Building Design Services<br>
      Generated ${new Date().toLocaleString('en-PH')}
    </div>
  </div>

  ${!clients ? branchHtml : `${one ? `<div class="kpis">
    ${kpi('Total Cost', peso(t.spent), `${_esc(scopeLabel)} · ${_pmRptState.year}`)}
    ${kpi('Materials / Labor / Outsource', `${peso(t.materials)} · ${peso(t.labor)} · ${peso(t.outsource)}`, 'spend by bucket')}
  </div>` : `<div class="kpis">
    ${kpi('Project Budget', peso(t.budget), `${_esc(clientScope)} · ${_pmRptState.year}`)}
    ${kpi('Total Spent', peso(t.spent), `${t.usedPct.toFixed(1)}% of budget`)}
    <div class="kpi ${t.remaining < 0 ? 'over' : 'hi'}">
      <div class="kpi-l">${t.remaining < 0 ? 'Over Budget' : 'Remaining Budget'}</div>
      <div class="kpi-v">${t.remaining < 0 ? '−' : ''}${peso(Math.abs(t.remaining))}</div>
      <div class="kpi-s">${Math.abs(t.remPct).toFixed(1)}% of budget</div>
    </div>
    ${kpi('Materials / Labor / Outsource', `${peso(t.materials)} · ${peso(t.labor)} · ${peso(t.outsource)}`, 'spend by bucket')}
  </div>`}

  <div class="section-title">${periodLabels[_pmRptState.period] || ''} Breakdown</div>
  <table>
    <thead><tr>
      <th>Period</th><th class="n">Materials</th><th class="n">Labor</th><th class="n">Outsource</th>
      ${one ? '' : '<th class="n">Mgmt Fee</th>'}<th class="n">Total Spent</th><th class="n">Cumulative</th>${one ? '' : '<th class="c">% of Budget</th>'}
    </tr></thead>
    <tbody>${periodRows}</tbody>
    <tfoot><tr>
      <td>TOTAL</td>
      <td class="n">${peso(t.materials)}</td>
      <td class="n">${peso(t.labor)}</td>
      <td class="n">${peso(t.outsource)}</td>
      ${one ? '' : `<td class="n">${peso(t.fee)}</td>`}
      <td class="n">${peso(t.spent)}</td>
      <td class="n">—</td>
      ${one ? '' : `<td class="c">${t.usedPct.toFixed(1)}%</td>`}
    </tr></tfoot>
  </table>

  <div class="section-title">Category Breakdown</div>
  <table>
    <thead><tr><th>Category</th><th class="n">Amount</th><th class="c">% of Total Spend</th></tr></thead>
    <tbody>${catRows}</tbody>
  </table>
  ${branchHtml}
  ${one ? '' : `
  <div class="section-title">Cash Receipt (All-Time)</div>
  <div class="kpis">
    ${kpi('Total Paid', peso(cr.paid), 'collected to date')}
    <div class="kpi ${cr.netCash < 0 ? 'over' : 'hi'}">
      <div class="kpi-l">Remaining Cash Receipt</div>
      <div class="kpi-v">${cr.netCash < 0 ? '−' : '+'}${peso(Math.abs(cr.netCash))}</div>
      <div class="kpi-s">Paid − Direct Cost</div>
    </div>
  </div>
  <div class="kpis" style="grid-template-columns:repeat(2,1fr);">
    ${(() => { const sc = _pmRptShareCards(cr); return sc.error
        ? kpi('Sharing unavailable', '—', _esc(sc.error))
        : kpi('Warranty Reserve', sc.reserveValue, sc.reserveSub)
          + kpi(sc.balanceLabel, sc.balanceValue, sc.splitLine + ' · ' + sc.caption + (sc.notes.length ? ' · ' + sc.notes.join(' · ') : '')); })()}
  </div>`}`}

  <div class="footer">
    <span>Official report generated by the DAC's Admin System. For internal use only.</span>
    <span>DAC's Building Design Services</span>
  </div>
</body></html>`;

    const win = window.open('', '_blank', 'width=1100,height=900');
    if (!win) { alert('Pop-up blocked. Please allow pop-ups for this site to export.'); return; }
    win.document.write(html);
    win.document.close();
    win.focus();
    win.onload = function () { win.print(); win.onafterprint = function () { win.close(); }; };
};
