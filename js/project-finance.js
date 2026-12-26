// ════════════════════════════════════════════════════════════════════
// PROJECT FINANCE — the shared labelling layer for profit and allocation
// figures (Financial MVP Phase 1, spec docs/superpowers/specs/
// 2026-11-14-financial-management-mvp-design.md).
//
// Pure functions: no database, no roles, no DOM. Every screen, print and AI
// payload reads its figures from here so they cannot drift apart. Money is
// handled in integer centavos (half away from zero); dates are Asia/Manila
// calendar days built from parts.
//
// The ARITHMETIC of Spent / Earned / Profit stays where it always was
// (_projSpent / _projMargin in portal-app.compiled.js). This module only
// takes those totals and says what they are: a BOQ-based profit estimate,
// never "earned" or "recognized" profit. Loaded by admin.html right after
// billing-allocation.js; require()d directly by the tests.
// ════════════════════════════════════════════════════════════════════
(function (root) {
  'use strict';

  // The allocation policy validator lives in billing-allocation.js: a global in
  // the browser (loaded first), a module under Node.
  const A = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./billing-allocation.js') : root;

  // Initial warning threshold (owner decision, 14 Nov 2026). One constant.
  const PF_BOQ_STALE_DAYS = 30;

  const PF_LABELS = Object.freeze({
    boqEstimate: 'BOQ-based profit estimate',
    projected: 'Projected final profit',
    recognized: 'Recognized Project Profit',
    unavailable: 'Unavailable',
    notConfirmed: 'Profit not confirmed',
    contractLessCost: 'Contract value minus costs',
    contractLessAllocated: 'Contract less allocated funds',
    operatingRemaining: 'Operating allocation remaining',
    totalRemaining: 'Total Allocation Remaining',
    fundBalance: 'Fund balance',
    companyFronted: 'Company-fronted cost',
    notCharged: 'Not charged to a billing period',
    boqSaved: 'BOQ last saved',
    boqDateUnavailable: 'BOQ date unavailable',
    boqSaveNote: "Saving a BOQ refreshes this date even when progress hasn't changed.",
    allTimeOnly: 'All Time only',
    noBoqProgress: 'No BOQ progress recorded',
    byDateRemaining: 'Allocated less cost (by date)',
    byDateCaption: 'Costs by date',
    incomplete: 'Incomplete'
  });

  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'];
  const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;   // UTC+8, no daylight saving
  const DAY_MS = 24 * 60 * 60 * 1000;
  const pad2 = n => (n < 10 ? '0' : '') + n;

  // Half away from zero, safe against binary float noise (2.675 × 100 is
  // 267.49999…; toPrecision(15) restores the decimal the user typed).
  function roundHalfAway(x) {
    const r = Math.round(Number(Math.abs(x).toPrecision(15)));
    return r === 0 ? 0 : (x < 0 ? -r : r);
  }

  function pfCents(value) {
    const n = Number(value);
    if (value === null || value === '' || !Number.isFinite(n)) return 0;
    return roundHalfAway(n * 100);
  }

  function pfPeso(cents) {
    const c = Math.trunc(Number(cents) || 0);
    const abs = Math.abs(c);
    const pesos = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (c < 0 ? '−' : '') + '₱ ' + pesos + '.' + pad2(abs % 100);
  }

  function pfPct(percent) {
    if (percent === null || percent === undefined || !Number.isFinite(Number(percent))) return '—';
    return (roundHalfAway(Number(percent) * 100) / 100).toFixed(2) + '%';
  }

  // Accepts a Date, an ISO string, or a shim Timestamp ({ toDate() }).
  function toDateOrNull(value) {
    if (!value) return null;
    let d = null;
    if (typeof value.toDate === 'function') d = value.toDate();
    else if (typeof value.getTime === 'function') d = value;
    else if (typeof value === 'string') d = new Date(value);
    return d && typeof d.getTime === 'function' && !isNaN(d.getTime()) ? d : null;
  }

  function pfManilaDayKey(value) {
    const d = toDateOrNull(value);
    if (!d) return null;
    const m = new Date(d.getTime() + MANILA_OFFSET_MS);
    return m.getUTCFullYear() + '-' + pad2(m.getUTCMonth() + 1) + '-' + pad2(m.getUTCDate());
  }

  const dayNumber = key => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / DAY_MS;
  };

  // What the BOQ-based estimate rests on: % complete, when the BOQ was last
  // saved, and whether it is Draft / For review / Stale / undated. `completion`
  // is _folderCompletion's result ({ hasData, pct, status?, savedAt? }).
  function pfBoqBasis(completion, today) {
    const c = completion || {};
    const hasProgress = !!c.hasData;
    const status = c.status === 'submitted' || c.status === 'approved' ? c.status : 'draft';
    const saved = toDateOrNull(c.savedAt);
    const savedDayKey = pfManilaDayKey(saved);
    const todayKey = pfManilaDayKey(today || new Date());
    const ageDays = savedDayKey && todayKey ? dayNumber(todayKey) - dayNumber(savedDayKey) : null;
    const isDraft = status === 'draft';
    const isForReview = status === 'submitted';
    const isUndated = !savedDayKey;
    const isStale = ageDays !== null && ageDays > PF_BOQ_STALE_DAYS;
    const badges = [];
    if (isDraft) badges.push('Draft');
    else if (isForReview) badges.push('For review');
    if (isStale) badges.push('Stale · ' + ageDays + ' days');
    if (isUndated) badges.push(PF_LABELS.boqDateUnavailable);
    let savedText = PF_LABELS.boqDateUnavailable;
    if (savedDayKey) {
      const [y, m, d] = savedDayKey.split('-').map(Number);
      savedText = PF_LABELS.boqSaved + ' ' + d + ' ' + MON3[m - 1] + ' ' + y;
    }
    const pct = Math.max(0, Math.min(1, Number(c.pct) || 0));
    return {
      hasProgress,
      completePct: hasProgress ? pct * 100 : null,
      status,
      savedAt: saved ? saved.toISOString() : null,
      savedDayKey,
      ageDays,
      isDraft,
      isForReview,
      isUndated,
      isStale,
      current: hasProgress && status === 'approved' && !isUndated && !isStale,
      savedText,
      badges
    };
  }

  // The profit figures DAC can show, labelled for what they are (spec §3.2).
  //   forecast: undefined → forecasting not enabled here (Phase 1): no line.
  //             null      → enabled, none approved: "Forecast pending".
  function pfProfitView({ contract, spent, completion, today, period, forecast } = {}) {
    const allTime = period === undefined || period === null || period === 'All Time';
    const basis = pfBoqBasis(completion, today);
    const pct = Math.max(0, Math.min(1, Number((completion || {}).pct) || 0));
    let earnedCents = null, profitCents = null, marginPct = null;
    if (basis.hasProgress && allTime) {
      earnedCents = pfCents((Number(contract) || 0) * pct);
      profitCents = earnedCents - pfCents(spent);
      marginPct = earnedCents > 0 ? profitCents / earnedCents * 100 : null;
    }
    const projected = forecast === null ? { label: PF_LABELS.projected, text: 'Forecast pending' } : null;
    let headline;
    if (!allTime) {
      headline = { kind: 'allTimeOnly', label: PF_LABELS.allTimeOnly, cents: null,
        reasons: ['Profit figures are cumulative — choose All Time to see them'] };
    } else if (basis.hasProgress && basis.current) {
      headline = { kind: 'boq', label: PF_LABELS.boqEstimate, cents: profitCents, reasons: [] };
    } else {
      const reasons = [];
      if (!basis.hasProgress) reasons.push(PF_LABELS.noBoqProgress);
      else {
        if (basis.isDraft) reasons.push('BOQ is Draft');
        if (basis.isForReview) reasons.push('BOQ is For review');
        if (basis.isStale) reasons.push('BOQ last saved ' + basis.ageDays + ' days ago');
        if (basis.isUndated) reasons.push(PF_LABELS.boqDateUnavailable);
      }
      if (forecast === null) reasons.push('No approved forecast');
      headline = { kind: 'notConfirmed', label: PF_LABELS.notConfirmed, cents: null, reasons };
    }
    return {
      allTime,
      headline,
      boq: { available: basis.hasProgress, label: PF_LABELS.boqEstimate, earnedCents, profitCents, marginPct, basis },
      projected,
      recognized: { label: PF_LABELS.recognized, text: PF_LABELS.unavailable, note: 'No verified accounting source' },
      contractLessCost: { label: PF_LABELS.contractLessCost,
        cents: allTime ? pfCents(contract) - pfCents(spent) : null }
    };
  }

  // ── Allocation (0073) in centavos — planning, never profit ─────────
  // direct and indirect round half away from zero; the reserve takes the
  // residual, so the three always add back to the base. A negative base (an
  // exact reversal) negates every bucket.
  function pfPeriodBuckets(baseCents, policy) {
    if (!policy || !A.pcValidateAllocationPolicy(policy).valid) return null;
    const base = Math.trunc(Number(baseCents) || 0);
    const directCents = roundHalfAway(base * Number(policy.directPct) / 100);
    const indirectCents = roundHalfAway(base * Number(policy.indirectPct) / 100);
    return { directCents, indirectCents, reserveCents: base - directCents - indirectCents };
  }

  const isCover = p => p && p.fundingType === 'president';

  // Total Allocation Remaining = client Fund Allocated − Spent.
  // Operating allocation remaining = direct + indirect − Spent, and Incomplete
  // (null) while a FUNDED client period has no snapshot. Both are cumulative
  // balances: null unless the view is All Time.
  function pfAllocationRemaining({ periods, allocationMap, spentCents, allTime } = {}) {
    let clientBaseCents = 0, directCents = 0, indirectCents = 0, reserveCents = 0, missing = 0;
    (periods || []).forEach(p => {
      if (isCover(p)) return;
      const base = pfCents(p.monthlyBudget);
      clientBaseCents += base;
      const buckets = pfPeriodBuckets(base, (allocationMap || {})[p.id]);
      if (buckets) {
        directCents += buckets.directCents;
        indirectCents += buckets.indirectCents;
        reserveCents += buckets.reserveCents;
      } else if (base > 0) missing++;
    });
    const whole = allTime !== false;
    const spent = Math.trunc(Number(spentCents) || 0);
    return {
      totalCents: whole ? clientBaseCents - spent : null,
      operatingCents: whole && missing === 0 ? directCents + indirectCents - spent : null,
      directCents, indirectCents, reserveCents, clientBaseCents,
      missing,
      incomplete: missing > 0
    };
  }

  // Each billing period's fund balance from the cost CHARGED to it, matched by
  // period id (never by number or month: two periods can share a number). Cover
  // periods report company-fronted cost instead of a balance. Costs with no
  // billing period — expenses tied only to the project, and project overhead
  // attached to no period of these folders — are "not charged", and still Spent.
  // Every sum is signed: a credit or a reversed cost move reduces it.
  function pfFundBalances({ periods, payroll, expenses, overhead, folderIds } = {}) {
    const list = periods || [];
    // Duck-typed: a Set made in another realm (a test vm) fails instanceof.
    const folders = folderIds && typeof folderIds.has === 'function' ? folderIds : new Set(list.map(p => p.folderId));
    const byId = new Map(list.map(p => [p.id, p]));
    const charged = new Map(list.map(p => [p.id, 0]));
    const charge = (id, cents) => charged.set(id, charged.get(id) + cents);
    let notChargedCents = 0;
    const notChargedRows = { expenses: 0, overhead: 0 };
    // The same costs by kind, for the billing table (pfBillingTable): Cover purchases apart from the others.
    const notChargedBy = { overhead: { rows: 0, cents: 0 }, cover: { rows: 0, cents: 0 }, purchases: { rows: 0, cents: 0 } };
    const loose = (kind, cents) => { notChargedCents += cents; notChargedBy[kind].rows++; notChargedBy[kind].cents += cents; };
    (payroll || []).forEach(row => {
      if (byId.has(row.projectId)) charge(row.projectId, pfCents(row.amount !== undefined && row.amount !== null ? row.amount : row.totalSalary));
    });
    (expenses || []).forEach(row => {
      if (row.projectId) { if (byId.has(row.projectId)) charge(row.projectId, pfCents(row.amount)); }
      else if (folders.has(row.folderId)) { loose(row.coverExpense ? 'cover' : 'purchases', pfCents(row.amount)); notChargedRows.expenses++; }
    });
    (overhead || []).forEach(row => {
      if (row.deletedAt || row.scope === 'company' || !folders.has(row.folderId)) return;
      const p = byId.get(row.billingPeriodId);
      if (p && p.folderId === row.folderId) charge(p.id, pfCents(row.amount));
      else { loose('overhead', pfCents(row.amount)); notChargedRows.overhead++; }
    });
    let clientBaseCents = 0, chargedTotal = 0;
    const rows = list.map(p => {
      const cover = isCover(p);
      const baseCents = cover ? 0 : pfCents(p.monthlyBudget);
      const chargedCents = charged.get(p.id);
      clientBaseCents += baseCents;
      chargedTotal += chargedCents;
      return { id: p.id, folderId: p.folderId, fundingType: p.fundingType || '', billingNumber: p.billingNumber,
        month: p.month || '', year: p.year || '', cover, baseCents, chargedCents,
        balanceCents: cover ? null : baseCents - chargedCents,
        companyFrontedCents: cover ? chargedCents : null };
    });
    const spentCents = chargedTotal + notChargedCents;
    return { rows, notChargedCents, notChargedRows, notChargedBy, spentCents, clientBaseCents,
      totalRemainingCents: clientBaseCents - spentCents };
  }

  // "Budget of each billing" on a project's first page (spec 2026-12-24): every peso spent is in exactly one row, so
  // spentCents equals Actual Cost. Client billings come oldest first; then what sits in no client billing — overhead,
  // Cover billings, purchases — and the Additional Works, which keep their own budgets. budgetCents = Direct + Indirect,
  // null when there is none to compare with: no split, or a date filter (part of the cost against the whole budget).
  // `missing` = client billings that have money but no split, Additional Works included — pfAllocationRemaining's rule.
  // Owner accounts only: the caller builds it for no one else.
  const TYPE_ORDER = ['mobilization', 'downpayment', 'progress', 'final'];
  function pfBillingTable({ periods, payroll, expenses, overhead, allocationMap, folderId, childFolderIds, allTime } = {}) {
    const whole = allTime !== false, map = allocationMap || {}, kids = new Set(childFolderIds || []);
    const own = (periods || []).filter(p => p.folderId === folderId);
    const extra = (periods || []).filter(p => kids.has(p.folderId));
    const costs = { payroll, expenses, overhead };
    const mine = pfFundBalances({ ...costs, periods: own, folderIds: new Set([folderId]) });
    const theirs = pfFundBalances({ ...costs, periods: extra, folderIds: kids });
    const charged = new Map(mine.rows.map(r => [r.id, r.chargedCents]));
    const sum = (list, value) => list.reduce((s, x) => s + value(x), 0);
    const splitOf = p => A.pcValidateAllocationPolicy(map[p.id]).valid
      ? { directPct: Number(map[p.id].directPct), indirectPct: Number(map[p.id].indirectPct), targetMarginPct: Number(map[p.id].targetMarginPct) } : null;
    const budgetOf = p => {
      const b = pfPeriodBuckets(pfCents(p.monthlyBudget), splitOf(p));
      return b ? b.directCents + b.indirectCents : null;
    };
    // status: pcAllocationStatus's bands, or 'none' (no budget), 'needs' (a billing), 'company' (paid), '' (nothing to say)
    const row = (key, kind, count, spentCents, budget, status, more) => {
      const budgetCents = whole ? budget : null;
      const band = budgetCents > 0 ? A.pcAllocationStatus(spentCents, budgetCents) : null;
      return { key, kind, period: null, count, split: null, budgetCents, spentCents,
        leftCents: band ? budgetCents - spentCents : null, pct: band ? band.pct : null,
        status: band ? band.key : status, ...more };
    };

    const month = p => { const m = MONTHS.indexOf(p.month); return m < 0 ? 12 : m; };
    const kind = p => { const k = TYPE_ORDER.indexOf(p.fundingType); return k < 0 ? TYPE_ORDER.length : k; };
    const rank = p => [Number(p.year) || 0, month(p), kind(p), Number(p.billingNumber) || 0, Number(p.partialNo) || 0];
    const clients = own.filter(p => !isCover(p)).sort((a, b) => {
      const x = rank(a), y = rank(b), i = x.findIndex((v, n) => v !== y[n]);
      return i < 0 ? String(a.id).localeCompare(String(b.id)) : x[i] - y[i];
    });
    const covers = own.filter(isCover);
    const loose = mine.notChargedBy;
    const rows = clients.map(p => row(p.id, 'billing', 1, charged.get(p.id), budgetOf(p), whole ? 'none' : '', { period: p, split: splitOf(p) }));
    rows.push(row('overhead', 'overhead', loose.overhead.rows, loose.overhead.cents, null, 'needs'),
      row('cover', 'cover', covers.length, sum(covers, p => charged.get(p.id)), null, 'company'),
      row('coverPurchases', 'coverPurchases', loose.cover.rows, loose.cover.cents, null, 'company'),
      row('purchases', 'purchases', loose.purchases.rows, loose.purchases.cents, null, 'needs'));
    const extraClients = extra.filter(p => !isCover(p));
    const extraMissing = extraClients.some(p => pfCents(p.monthlyBudget) > 0 && !splitOf(p));
    const extraBudget = extraMissing ? 0 : sum(extraClients, budgetOf);
    rows.push(row('additionalWorks', 'additionalWorks', kids.size, theirs.spentCents, extraBudget > 0 ? extraBudget : null, ''));

    const plan = pfAllocationRemaining({ periods: own.concat(extra), allocationMap: map, spentCents: 0, allTime: whole });
    const splits = clients.map(splitOf);
    const same = splits.length > 0 && splits.every(s => s && JSON.stringify(s) === JSON.stringify(splits[0]));
    const hasSplit = splits.some(Boolean);
    return {
      rows: rows.filter(r => r.kind === 'billing' || r.spentCents !== 0 || r.budgetCents > 0),
      billings: clients.length, hasBillings: own.length > 0, hasSplit, split: same ? splits[0] : null, missing: plan.missing,
      directCents: plan.directCents, indirectCents: plan.indirectCents, reserveCents: plan.reserveCents,
      overhead: { rows: loose.overhead.rows, cents: loose.overhead.cents },
      budgetCents: whole && hasSplit && !plan.missing ? plan.directCents + plan.indirectCents : null,
      spentCents: mine.spentCents + theirs.spentCents, allTime: whole
    };
  }

  // Client billing periods of one project that share a billing number > 0.
  // Flagged for reconciliation only — nothing renumbers on its own; the owner fixes one with the
  // Billing # box in Edit billing period (pfPlaceProgressBilling).
  function pfDuplicateBillingNumbers(periods) {
    const groups = new Map();
    (periods || []).forEach(p => {
      const n = Number(p.billingNumber);
      if (isCover(p) || !(n > 0)) return;
      const key = (p.folderId || '') + '|' + n;
      if (!groups.has(key)) groups.set(key, { folderId: p.folderId, number: n, periods: [] });
      groups.get(key).periods.push({ id: p.id, month: p.month || '', year: p.year || '' });
    });
    const order = q => {
      const m = MONTHS.indexOf(q.month);
      return (Number(q.year) || 0) * 100 + (m < 0 ? 12 : m);
    };
    return [...groups.values()].filter(g => g.periods.length > 1)
      .map(g => ({ ...g, periods: g.periods.slice().sort((x, y) => order(x) - order(y) || String(x.id).localeCompare(String(y.id))) }))
      .sort((x, y) => String(x.folderId).localeCompare(String(y.folderId)) || x.number - y.number);
  }

  function pfDuplicateText(group) {
    const when = group.periods.map(p => [p.month, p.year].filter(Boolean).join(' ')).join(', ');
    return 'Billing #' + group.number + ' is used by ' + group.periods.length + ' periods (' + when + ') — check and renumber';
  }

  // A project's first downpayment is "Downpayment"; each one after it is "Partial Downpayment 1", 2, …
  // (owner, 20 Dec 2026). In date order: billing month, then when it was added, then id, except that the one
  // the owner chose as the Downpayment (downpaymentFirstAt, 0145; the newest choice) comes first.
  // Migration 0145's bar_period_name keeps the same order for receipts. Sets partialNo (0 = the first, or not a downpayment)
  // on each row and returns the list. Worked out, never stored, and never the billing number.
  function pfNumberDownpayments(periods) {
    const list = periods || [], folders = new Map();
    list.forEach(p => {
      p.partialNo = 0;
      if (p.fundingType !== 'downpayment' || !p.folderId) return;
      if (!folders.has(p.folderId)) folders.set(p.folderId, []);
      folders.get(p.folderId).push(p);
    });
    const time = (c, none) => {
      const ms = !c ? NaN : typeof c.toMillis === 'function' ? c.toMillis() : c.seconds != null ? c.seconds * 1000 : new Date(c).getTime();
      return Number.isFinite(ms) ? ms : none;
    };
    // Not saved yet = the newest.
    const key = p => [Number(p.year) || 0, MONTHS.indexOf(p.month) + 1, time(p.createdAt, Infinity), String(p.id || '')];
    const chosen = p => time(p.downpaymentFirstAt, 0);
    const compare = (a, b) => {
      const x = key(a), y = key(b), i = x.findIndex((v, n) => v !== y[n]);
      return i < 0 ? 0 : x[i] < y[i] ? -1 : 1;
    };
    folders.forEach(group => {
      group.sort(compare);
      const first = group.reduce((best, p) => chosen(p) > chosen(best) ? p : best);
      [first, ...group.filter(p => p !== first)].forEach((p, i) => { p.partialNo = i; });
    });
    return list;
  }
  function pfDownpaymentName(period) {
    const n = Number((period || {}).partialNo) || 0;
    return n > 0 ? 'Partial Downpayment ' + n : 'Downpayment';
  }

  // A progress billing's number, chosen in Add / Edit billing period (owner, 21 Dec 2026), for a payment entered
  // out of the order it was paid. The ones in the way move by one toward the free place — later ones up for a new
  // or earlier number, earlier ones down for a later number — and stop at the first free number, so nothing else
  // moves. A gap or a shared number elsewhere is left as it is (pfDuplicateBillingNumbers flags those). Blank keeps
  // the billing's own number (Edit) or takes the next one (Add). The number is a name and the order same-month
  // billings fund purchases in (0096); never an amount. Returns { number, next, upper, changes, error }.
  function pfPlaceProgressBilling(periods, folderId, selfId, wanted) {
    const list = periods || [], folder = folderId || null;
    const self = selfId ? list.find(p => p.id === selfId) : null;
    const others = list.filter(p => p !== self && (p.folderId || null) === folder && p.fundingType === 'progress');
    const num = p => Number(p.billingNumber) > 0 ? Number(p.billingNumber) : 0;
    const old = self && self.fundingType === 'progress' ? num(self) : 0;
    const top = others.reduce((m, p) => Math.max(m, num(p)), 0), total = others.length + 1;
    const next = old || Math.max(top + 1, total);
    const upper = old ? Math.max(top, old, total) : next;
    const typed = String(wanted == null ? '' : wanted).trim();
    const number = typed === '' ? next : Number(typed);
    if (!Number.isInteger(number) || number < 1 || number > upper) {
      return { number: null, next, upper, changes: [], error: 'Choose a billing number from 1 to ' + upper + '.' };
    }
    const changes = [], step = old && number > old ? -1 : 1;
    for (let at = number; at !== old; at += step) {
      const inWay = others.filter(p => num(p) === at);
      if (!inWay.length) break;
      inWay.forEach(p => changes.push({ id: p.id, month: p.month || '', year: p.year || '', from: at, to: at + step }));
    }
    changes.sort((a, b) => a.from - b.from || String(a.id).localeCompare(String(b.id)));
    return { number, next, upper, changes, error: '' };
  }

  const api = {
    PF_LABELS,
    PF_BOQ_STALE_DAYS,
    pfCents,
    pfPeso,
    pfPct,
    pfManilaDayKey,
    pfBoqBasis,
    pfProfitView,
    pfPeriodBuckets,
    pfAllocationRemaining,
    pfFundBalances,
    pfBillingTable,
    pfDuplicateBillingNumbers,
    pfDuplicateText,
    pfNumberDownpayments,
    pfDownpaymentName,
    pfPlaceProgressBilling
  };
  Object.keys(api).forEach(key => { root[key] = api[key]; });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
